import { describe, expect, it } from 'vitest';
import {
  FIXTURE_PRESETS,
  generateLumiPatchPrompt,
  lintTimeline,
  repairTimeline,
} from '../src/engine/index';
import type {
  AudioTimelineItem,
  LumierTimelineDocument,
  TextTimelineItem,
  VideoTimelineItem,
} from '../src/engine/index';

function getPresetDoc(id: string): LumierTimelineDocument {
  const preset = FIXTURE_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`Missing preset ${id}`);
  return structuredClone(preset.envelope.document);
}

describe('repairTimeline invariants across all presets', () => {
  it.each(['steam-v1', 'steam-v2', 'steam-v3', 'mcp-stress'])(
    'repairs %s to 0 errors, 0 warnings, does not mutate input, and is idempotent',
    (presetId) => {
      const original = getPresetDoc(presetId);
      const originalSnapshot = JSON.stringify(original);

      const first = repairTimeline(original);
      expect(JSON.stringify(original)).toBe(originalSnapshot);
      expect(first.changes.length).toBeGreaterThan(0);
      expect(first.afterReport.errors).toBe(0);
      expect(first.afterReport.warnings).toBe(0);
      expect(first.afterReport.score).toBeGreaterThan(first.beforeReport.score);

      const second = repairTimeline(first.repaired);
      expect(second.changes).toHaveLength(0);
      expect(second.afterReport.errors).toBe(0);
      expect(second.afterReport.warnings).toBe(0);
    },
  );

  it('repairs steam-v1 handles via clean ripple-trim, lifts captions to safe zone, and attenuates A1 clash', () => {
    const v1 = getPresetDoc('steam-v1');
    const { repaired, afterReport } = repairTimeline(v1);

    expect(afterReport.errors).toBe(0);
    expect(afterReport.warnings).toBe(0);

    const c101 = repaired.items.c101 as VideoTimelineItem;
    const c103 = repaired.items.c103 as VideoTimelineItem;
    expect(c101.timelineDuration).toBe(4_800_000);
    expect(c103.sourceIn).toBe(200_000);
    expect(c103.timelineStart).toBe(4_800_000);
    expect(repaired.transitions[0].cutTime).toBe(4_800_000);
    expect(repaired.transitions[0].duration).toBe(400_000);
    expect(repaired.sequence.settings.duration).toBe(9_600_000);

    const c106 = repaired.items.c106 as TextTimelineItem;
    const c107 = repaired.items.c107 as TextTimelineItem;
    expect(c106.transform.position.y.default / 1920).toBeLessThanOrEqual(0.78);
    expect(c107.transform.position.y.default / 1920).toBeLessThanOrEqual(0.78);

    const c102 = repaired.items.c102 as AudioTimelineItem;
    const c104 = repaired.items.c104 as AudioTimelineItem;
    expect(c102.audio.gainDb.default).toBe(-12);
    expect(c104.audio.gainDb.default).toBe(-12);
    expect(c102.audio.fadeOut).toBe(150_000);
    expect(c104.audio.fadeIn).toBe(150_000);
  });

  it('repairs steam-v2 in-place without altering 7.50s sequence duration', () => {
    const v2 = getPresetDoc('steam-v2');
    const { repaired, afterReport } = repairTimeline(v2);

    expect(repaired.sequence.settings.duration).toBe(7_500_000);
    expect((repaired.items.c103 as VideoTimelineItem).sourceIn).toBe(200_000);
    expect((repaired.items.c104 as AudioTimelineItem).sourceIn).toBe(200_000);
    expect(afterReport.score).toBe(98); // Only non-fixable PLAYER_DURATION_TRUNCATION info remains
  });

  it('repairs steam-v3 by merging c105+c108 with 4 smooth keyframes, relinking A/V, and preserving the 600ms L-cut', () => {
    const v3 = getPresetDoc('steam-v3');
    const { repaired, afterReport } = repairTimeline(v3);

    expect(afterReport.errors).toBe(0);
    expect(afterReport.warnings).toBe(0);
    expect(afterReport.score).toBe(98);
    expect(repaired.sequence.settings.duration).toBe(7_500_000);

    // c108 merged into c105
    expect(repaired.items.c108).toBeUndefined();
    expect(repaired.tracks.A2.itemIds).toEqual(['c105']);
    const c105 = repaired.items.c105 as AudioTimelineItem;
    expect(c105.timelineDuration).toBe(7_500_000);
    expect(c105.audio.fadeIn).toBe(500_000);
    expect(c105.audio.fadeOut).toBe(1_000_000);
    expect(c105.audio.gainDb.keyframes).toEqual([
      { time: 0, value: -6, easing: 'linear' },
      { time: 3_800_000, value: -6, easing: 'linear' },
      { time: 4_200_000, value: -12, easing: 'linear' },
      { time: 7_500_000, value: -12, easing: 'linear' },
    ]);
    expect(afterReport.metrics.keyframeCount).toBe(4);

    // L-cut preserved & A/V pairs re-linked
    const c103 = repaired.items.c103 as VideoTimelineItem;
    const c104 = repaired.items.c104 as AudioTimelineItem;
    const c101 = repaired.items.c101 as VideoTimelineItem;
    const c102 = repaired.items.c102 as AudioTimelineItem;
    expect(c104.timelineDuration).toBe(4_600_000);
    expect(c103.linkedGroupId).toBeTruthy();
    expect(c103.linkedGroupId).toBe(c104.linkedGroupId);
    expect(c101.linkedGroupId).toBeTruthy();
    expect(c101.linkedGroupId).toBe(c102.linkedGroupId);
    expect(c101.sourceIn).toBe(200_000);
    expect(c102.audio.fadeIn).toBe(150_000);
  });

  it('supports selective rule repair via onlyRuleIds', () => {
    const v3 = getPresetDoc('steam-v3');
    const partial = repairTimeline(v3, ['AUDIO_STEP_DUCK_CLIFF']);

    expect(partial.changes).toHaveLength(1);
    expect(partial.changes[0].ruleId).toBe('AUDIO_STEP_DUCK_CLIFF');
    expect(partial.repaired.items.c108).toBeUndefined();

    // Unselected rules remain untouched
    expect(
      partial.afterReport.findings.some((f) => f.ruleId === 'TRANSITION_HANDLE_UNDERFLOW'),
    ).toBe(true);
    expect(
      partial.afterReport.findings.some((f) => f.ruleId === 'UNLINKED_AV_SYNC_HAZARD'),
    ).toBe(true);
  });

  it('generates actionable Lumi patch prompts and spotless confirmation messages', () => {
    const v3 = getPresetDoc('steam-v3');
    const res = repairTimeline(v3);
    const prompt = generateLumiPatchPrompt(res.beforeReport, res.changes);
    expect(prompt).toContain('AUDIO_STEP_DUCK_CLIFF');
    expect(prompt).toContain('TRANSITION_HANDLE_UNDERFLOW');
    expect(prompt).toContain('UNLINKED_AV_SYNC_HAZARD');

    // Clean whole-second doc with zero findings
    const clean = structuredClone(res.repaired);
    clean.sequence.settings.duration = 8_000_000;
    const spotlessReport = { ...lintTimeline(clean), findings: [], errors: 0, warnings: 0, infos: 0 };
    expect(generateLumiPatchPrompt(spotlessReport, [])).toContain('No Lumi patch needed');
  });

  it('repairs negative sourceIn, orphan trackId, and extreme 0 dB + 0 dB headroom clashes cleanly', () => {
    const doc = getPresetDoc('steam-v1');
    (doc.items.c101 as VideoTimelineItem).sourceIn = -50_000;
    (doc.items.c105 as AudioTimelineItem).audio.gainDb.default = 0; // extreme 0 dB music + 0 dB A1
    doc.items.c107.trackId = 'MISSING_FX';
    doc.tracks.F1.itemIds = ['c106'];

    const res = repairTimeline(doc);
    expect(res.afterReport.errors).toBe(0);
    expect(res.afterReport.warnings).toBe(0);
    expect((res.repaired.items.c101 as VideoTimelineItem).sourceIn).toBeGreaterThanOrEqual(0);
    expect(res.repaired.tracks[res.repaired.items.c107.trackId]).toBeDefined();

    const second = repairTimeline(res.repaired);
    expect(second.changes).toHaveLength(0);
  });

  it('clamps transition duration as fallback when ultra-short clips cannot provide full handles', () => {
    const doc = getPresetDoc('steam-v2');
    const c101 = doc.items.c101 as VideoTimelineItem;
    const c103 = doc.items.c103 as VideoTimelineItem;
    c101.editor = { sourceDur: 0.3 };
    c101.sourceIn = 0;
    c101.sourceDuration = 300_000;
    c101.timelineDuration = 300_000;
    c103.editor = { sourceDur: 0.3 };
    c103.sourceIn = 0;
    c103.sourceDuration = 300_000;
    c103.timelineStart = 300_000;
    c103.timelineDuration = 300_000;
    doc.transitions[0].cutTime = 300_000;
    doc.transitions[0].duration = 800_000;

    const res = repairTimeline(doc);
    expect(res.afterReport.errors).toBe(0);
    expect(res.repaired.transitions[0].duration).toBeLessThan(800_000);
  });
});
