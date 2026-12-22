import { describe, expect, it } from 'vitest';
import {
  FIXTURE_PRESETS,
  STUDIO_BUG_REPROS,
  formatMicroseconds,
  formatTimecode,
  lintTimeline,
  parseLumierJson,
} from '../src/engine/index';
import type { LumierTimelineDocument, RuleId } from '../src/engine/index';

function getPresetDoc(id: string): LumierTimelineDocument {
  const preset = FIXTURE_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`Missing preset ${id}`);
  return structuredClone(preset.envelope.document);
}

describe('timecode & microsecond formatters', () => {
  it('formats exact MM:SS.cc timecodes', () => {
    expect(formatTimecode(0)).toBe('00:00.00');
    expect(formatTimecode(7_500_000)).toBe('00:07.50');
    expect(formatTimecode(10_000_000)).toBe('00:10.00');
    expect(formatTimecode(65_120_000)).toBe('01:05.12');
    expect(formatTimecode(-2_500_000)).toBe('-00:02.50');
  });

  it('formats microseconds cleanly across units', () => {
    expect(formatMicroseconds(0)).toBe('0ms');
    expect(formatMicroseconds(500)).toBe('500µs');
    expect(formatMicroseconds(34_000)).toBe('34ms');
    expect(formatMicroseconds(400_000)).toBe('400ms');
    expect(formatMicroseconds(7_500_000)).toBe('7.50s');
  });
});

describe('lintTimeline on live captured Lumier revisions', () => {
  it('catches handle underflow (both tail & head), 9:16 safe-zone collisions, dissolve hard cuts, and audio headroom clash on steam-v1', () => {
    const doc = getPresetDoc('steam-v1');
    const report = lintTimeline(doc);

    const rules = new Set(report.findings.map((f) => f.ruleId));
    expect(rules.has('TRANSITION_HANDLE_UNDERFLOW')).toBe(true);
    expect(rules.has('SAFE_ZONE_CAPTION_COLLISION')).toBe(true);
    expect(rules.has('DISSOLVE_AUDIO_HARD_CUT')).toBe(true);
    expect(rules.has('AUDIO_HEADROOM_CLASH')).toBe(true);
    expect(rules.has('AUDIO_STEP_DUCK_CLIFF')).toBe(false);
    expect(rules.has('UNLINKED_AV_SYNC_HAZARD')).toBe(false);
    expect(rules.has('PLAYER_DURATION_TRUNCATION')).toBe(false);

    const handleFinding = report.findings.find(
      (f) => f.ruleId === 'TRANSITION_HANDLE_UNDERFLOW',
    );
    expect(handleFinding?.transitionId).toBe('c101__c103');
    expect(handleFinding?.summary).toContain('34ms');
    expect(handleFinding?.summary).toContain('0ms');
    expect(handleFinding?.observedInLumier).toBe(true);

    const safeZoneFindings = report.findings.filter(
      (f) => f.ruleId === 'SAFE_ZONE_CAPTION_COLLISION',
    );
    expect(safeZoneFindings).toHaveLength(2);
    expect(safeZoneFindings.flatMap((f) => f.itemIds).sort()).toEqual(['c106', 'c107']);

    const expectedScore = Math.max(
      0,
      Math.min(100, 100 - 22 * report.errors - 8 * report.warnings - 2 * report.infos),
    );
    expect(report.score).toBe(expectedScore);
    expect(report.metrics.durationUs).toBe(10_000_000);
    expect(report.metrics.unlinkedAvPairs).toBe(0);
  });

  it('catches head handle underflow, dissolve audio hard cut, and sub-second player truncation on steam-v2', () => {
    const doc = getPresetDoc('steam-v2');
    const report = lintTimeline(doc);

    const rules = new Set(report.findings.map((f) => f.ruleId));
    expect(rules.has('TRANSITION_HANDLE_UNDERFLOW')).toBe(true);
    expect(rules.has('DISSOLVE_AUDIO_HARD_CUT')).toBe(true);
    expect(rules.has('PLAYER_DURATION_TRUNCATION')).toBe(true);
    expect(rules.has('SAFE_ZONE_CAPTION_COLLISION')).toBe(false);
    expect(rules.has('AUDIO_HEADROOM_CLASH')).toBe(false);

    const handleFinding = report.findings.find(
      (f) => f.ruleId === 'TRANSITION_HANDLE_UNDERFLOW',
    );
    expect(handleFinding?.summary).toContain('c103 head handle 0ms < 200ms');
    expect(handleFinding?.summary).not.toContain('c101 tail');

    const truncFinding = report.findings.find(
      (f) => f.ruleId === 'PLAYER_DURATION_TRUNCATION',
    );
    expect(truncFinding?.severity).toBe('info');
    expect(truncFinding?.autoFixable).toBe(false);
    expect(truncFinding?.summary).toContain('500ms');

    expect(report.errors).toBe(1);
    expect(report.warnings).toBe(1);
    expect(report.infos).toBe(1);
    expect(report.score).toBe(68);
  });

  it('catches step-duck cliff on A2, head handle underflow, unlinked A/V pairs, and hard A3 splice on steam-v3', () => {
    const doc = getPresetDoc('steam-v3');
    const report = lintTimeline(doc);

    const byRule = (ruleId: RuleId) => report.findings.filter((f) => f.ruleId === ruleId);

    expect(byRule('TRANSITION_HANDLE_UNDERFLOW')).toHaveLength(1);
    expect(byRule('TRANSITION_HANDLE_UNDERFLOW')[0].transitionId).toBe('c103__c101');

    const cliffs = byRule('AUDIO_STEP_DUCK_CLIFF');
    expect(cliffs).toHaveLength(1);
    expect(cliffs[0].trackId).toBe('A2');
    expect(cliffs[0].itemIds).toEqual(['c105', 'c108']);
    expect(cliffs[0].timeUs).toBe(4_000_000);

    const hardCuts = byRule('DISSOLVE_AUDIO_HARD_CUT');
    expect(hardCuts).toHaveLength(1);
    expect(hardCuts[0].itemIds).toEqual(['c102']); // c104 has 600ms L-cut overhang & fadeOut

    const unlinked = byRule('UNLINKED_AV_SYNC_HAZARD');
    expect(unlinked).toHaveLength(2);
    expect(report.metrics.unlinkedAvPairs).toBe(2);

    expect(byRule('PLAYER_DURATION_TRUNCATION')).toHaveLength(1);
    expect(report.errors).toBe(2);
    expect(report.warnings).toBe(3);
    expect(report.infos).toBe(1);
    expect(report.score).toBe(30);
  });

  it('triggers all 10 rules simultaneously on the mcp-stress fixture', () => {
    const doc = getPresetDoc('mcp-stress');
    const report = lintTimeline(doc);

    const triggered = new Set(report.findings.map((f) => f.ruleId));
    const expectedAllRules: RuleId[] = [
      'TRANSITION_HANDLE_UNDERFLOW',
      'AUDIO_STEP_DUCK_CLIFF',
      'SAFE_ZONE_CAPTION_COLLISION',
      'DISSOLVE_AUDIO_HARD_CUT',
      'UNLINKED_AV_SYNC_HAZARD',
      'CAPTION_TRANSITION_BLEED',
      'SEQUENCE_BOUNDS_DRIFT',
      'AUDIO_HEADROOM_CLASH',
      'SOURCE_TRIM_OVERFLOW',
      'PLAYER_DURATION_TRUNCATION',
    ];

    for (const ruleId of expectedAllRules) {
      expect(triggered.has(ruleId), `Expected rule ${ruleId} to trigger`).toBe(true);
    }
    expect(report.passedRules).toBe(0);
    expect(report.totalRules).toBe(10);
  });

  it('respects start and end transition alignments accurately', () => {
    const doc = getPresetDoc('steam-v2');
    // c101 has 1.534s spare tail; c103 has 0ms head.
    // Switching alignment to "start" needs 400ms tail and 0ms head -> should PASS handle check!
    doc.transitions[0].alignment = 'start';
    const startReport = lintTimeline(doc);
    expect(
      startReport.findings.some((f) => f.ruleId === 'TRANSITION_HANDLE_UNDERFLOW'),
    ).toBe(false);

    // Switching alignment to "end" needs 0ms tail and 400ms head -> should FAIL with 400ms needed
    doc.transitions[0].alignment = 'end';
    const endReport = lintTimeline(doc);
    const endFinding = endReport.findings.find(
      (f) => f.ruleId === 'TRANSITION_HANDLE_UNDERFLOW',
    );
    expect(endFinding).toBeDefined();
    expect(endFinding?.summary).toContain('400ms');
  });

  it('catches negative sourceIn, orphan trackId, and unindexed track items', () => {
    const doc = getPresetDoc('steam-v2');
    (doc.items.c101 as { sourceIn: number }).sourceIn = -120_000;
    doc.tracks.F1.itemIds = ['c106']; // c107 becomes unindexed
    doc.items.c107.trackId = 'F99'; // c107 becomes orphan track ref

    const report = lintTimeline(doc);
    expect(report.findings.some((f) => f.ruleId === 'SOURCE_TRIM_OVERFLOW')).toBe(true);
    expect(
      report.findings.filter((f) => f.ruleId === 'SEQUENCE_BOUNDS_DRIFT').length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('ignores muted audio tracks and disabled items when linting audio/text rules', () => {
    const doc = getPresetDoc('steam-v1');
    doc.tracks.A1.muted = true;
    doc.items.c106.enabled = false;
    doc.items.c107.enabled = false;

    const report = lintTimeline(doc);
    expect(report.findings.some((f) => f.ruleId === 'AUDIO_HEADROOM_CLASH')).toBe(false);
    expect(report.findings.some((f) => f.ruleId === 'DISSOLVE_AUDIO_HARD_CUT')).toBe(false);
    expect(report.findings.some((f) => f.ruleId === 'SAFE_ZONE_CAPTION_COLLISION')).toBe(false);
  });
});

describe('parseLumierJson & STUDIO_BUG_REPROS', () => {
  it('parses raw documents, revision envelopes, and /revisions/:n API wrappers', () => {
    const preset = FIXTURE_PRESETS[2];
    const rawDocRes = parseLumierJson(JSON.stringify(preset.envelope.document));
    expect(rawDocRes.ok).toBe(true);
    if (rawDocRes.ok) {
      expect(rawDocRes.doc.schemaVersion).toBe(4);
      expect(rawDocRes.envelope).toBeUndefined();
    }

    const envRes = parseLumierJson(JSON.stringify(preset.envelope));
    expect(envRes.ok).toBe(true);
    if (envRes.ok) {
      expect(envRes.envelope?.revision_number).toBe(3);
      expect(envRes.doc.sequence.settings.duration).toBe(7_500_000);
    }

    const apiRes = parseLumierJson(JSON.stringify({ data: preset.envelope }));
    expect(apiRes.ok).toBe(true);
    if (apiRes.ok) {
      expect(apiRes.envelope?.document_hash).toBe(preset.envelope.document_hash);
    }
  });

  it('rejects malformed JSON and incomplete payloads with clear error messages', () => {
    expect(parseLumierJson('').ok).toBe(false);
    expect(parseLumierJson('{bad json').ok).toBe(false);
    expect(parseLumierJson('[]').ok).toBe(false);
    expect(parseLumierJson(JSON.stringify({ schemaVersion: 4 })).ok).toBe(false);
  });

  it('exposes all 3 live Lumier Studio bug repros', () => {
    expect(STUDIO_BUG_REPROS).toHaveLength(3);
    expect(STUDIO_BUG_REPROS.map((b) => b.interactiveKind)).toEqual([
      'explore-422',
      'composer-hijack',
      'poll-timeout',
    ]);
  });
});
