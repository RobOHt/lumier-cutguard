import { describe, expect, it } from 'vitest';
import { FIXTURE_PRESETS, diffRevisions, repairTimeline } from '../src/engine/index';
import type { LumierTimelineDocument } from '../src/engine/index';

function getPresetDoc(id: string): LumierTimelineDocument {
  const preset = FIXTURE_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`Missing preset ${id}`);
  return structuredClone(preset.envelope.document);
}

describe('diffRevisions', () => {
  it('captures trim, safe-zone lift, fade-in, and audio ducking between steam-v1 and steam-v2', () => {
    const v1 = getPresetDoc('steam-v1');
    const v2 = getPresetDoc('steam-v2');

    const diff = diffRevisions(v1, v2, 'Rev 1', 'Rev 2');
    expect(diff.durationDeltaUs).toBe(-2_500_000);
    expect(diff.tracksAdded).toEqual([]);
    expect(diff.tracksRemoved).toEqual([]);
    expect(diff.stats.unlinked).toBe(0);
    expect(diff.stats.audioChanged).toBeGreaterThanOrEqual(2);
    expect(diff.stats.textChanged).toBe(2);

    const c101Delta = diff.itemDeltas.find((d) => d.itemId === 'c101');
    expect(c101Delta?.changes.some((c) => c.field === 'fadeIn' && c.after === '300ms')).toBe(true);

    const c106Delta = diff.itemDeltas.find((d) => d.itemId === 'c106');
    expect(
      c106Delta?.changes.some((c) => c.field === 'transform.position.y' && c.after === '1344px'),
    ).toBe(true);

    expect(diff.transitionDeltas).toHaveLength(1);
    expect(diff.transitionDeltas[0].kind).toBe('modified');
    expect(diff.transitionDeltas[0].detail).toContain('00:05.00 → 00:03.50');
  });

  it('exposes silent track creation, clip split, L-cut overhang, and 4 unlinked items between steam-v2 and steam-v3', () => {
    const v2 = getPresetDoc('steam-v2');
    const v3 = getPresetDoc('steam-v3');

    const diff = diffRevisions(v2, v3, 'Rev 2', 'Rev 3');
    expect(diff.durationDeltaUs).toBe(0);
    expect(diff.tracksAdded).toEqual(['A3']);
    expect(diff.tracksRemoved).toEqual([]);
    expect(diff.stats.added).toBe(1);
    expect(diff.stats.unlinked).toBe(4);

    const c108Delta = diff.itemDeltas.find((d) => d.itemId === 'c108');
    expect(c108Delta?.kind).toBe('added');
    expect(c108Delta?.trackId).toBe('A2');

    const c102Delta = diff.itemDeltas.find((d) => d.itemId === 'c102');
    expect(c102Delta?.changes.some((c) => c.field === 'trackId' && c.after === 'A3')).toBe(true);
    expect(c102Delta?.changes.some((c) => c.field === 'linkedGroupId' && c.after === 'none')).toBe(
      true,
    );

    const c104Delta = diff.itemDeltas.find((d) => d.itemId === 'c104');
    expect(
      c104Delta?.changes.some((c) => c.field === 'timelineDuration' && c.after === '4.60s'),
    ).toBe(true);
    expect(
      c104Delta?.changes.some((c) => c.field === 'audio.fadeOut' && c.after === '600ms'),
    ).toBe(true);

    expect(diff.transitionDeltas.map((t) => `${t.transitionId}:${t.kind}`).sort()).toEqual([
      'c101__c103:removed',
      'c103__c101:added',
    ]);
  });

  it('diffs raw steam-v3 against repaired steam-v3 accurately without counting re-linking as unlinking', () => {
    const v3 = getPresetDoc('steam-v3');
    const { repaired } = repairTimeline(v3);

    const diff = diffRevisions(v3, repaired, 'Rev 3 Raw', 'Rev 3 Repaired');
    expect(diff.durationDeltaUs).toBe(0);
    expect(diff.stats.removed).toBe(1); // c108 merged away
    expect(diff.stats.unlinked).toBe(0); // re-linking is not unlinking

    const c105Delta = diff.itemDeltas.find((d) => d.itemId === 'c105');
    expect(
      c105Delta?.changes.some(
        (c) => c.field === 'audio.gainDb.keyframes' && c.before === '0 kf' && c.after === '4 kf',
      ),
    ).toBe(true);
  });

  it('returns an empty diff when comparing identical revisions', () => {
    const v3 = getPresetDoc('steam-v3');
    const diff = diffRevisions(v3, structuredClone(v3), 'A', 'B');
    expect(diff.durationDeltaUs).toBe(0);
    expect(diff.itemDeltas).toHaveLength(0);
    expect(diff.transitionDeltas).toHaveLength(0);
    expect(diff.stats.modified).toBe(0);
  });
});
