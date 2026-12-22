import { describe, expect, it } from 'vitest';
import { FIXTURE_PRESETS, evaluateIntent, repairTimeline } from '../src/engine/index';
import type { FixturePreset } from '../src/engine/index';

function getPreset(id: string): FixturePreset {
  const preset = FIXTURE_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`Missing preset ${id}`);
  return preset;
}

describe('evaluateIntent', () => {
  it('flags safe-zone and transition handle failures on raw steam-v1 and passes them after repair', () => {
    const preset = getPreset('steam-v1');
    const raw = evaluateIntent(preset.envelope.document, preset);
    const byId = Object.fromEntries(raw.map((a) => [a.id, a]));

    expect(byId['v1-dur'].passed).toBe(true);
    expect(byId['v1-shot1'].passed).toBe(true);
    expect(byId['v1-shot2'].passed).toBe(true);
    expect(byId['v1-safezone'].passed).toBe(false);
    expect(byId['v1-handles'].passed).toBe(false);

    const { repaired } = repairTimeline(preset.envelope.document);
    const fixed = evaluateIntent(repaired, preset);
    const fixedById = Object.fromEntries(fixed.map((a) => [a.id, a]));
    expect(fixedById['v1-safezone'].passed).toBe(true);
    expect(fixedById['v1-handles'].passed).toBe(true);
  });

  it('passes all 5 assertions on steam-v2 after CutGuard auto-repair', () => {
    const preset = getPreset('steam-v2');
    const raw = evaluateIntent(preset.envelope.document, preset);
    expect(raw.find((a) => a.id === 'v2-handles')?.passed).toBe(false);
    expect(raw.find((a) => a.id === 'v2-fadein')?.passed).toBe(true);
    expect(raw.find((a) => a.id === 'v2-safezone')?.passed).toBe(true);

    const { repaired } = repairTimeline(preset.envelope.document);
    const fixed = evaluateIntent(repaired, preset);
    expect(fixed.every((a) => a.passed)).toBe(true);
  });

  it('catches failed smooth_music_ducking and transition handles on raw steam-v3 and passes all 6 assertions after repair', () => {
    const preset = getPreset('steam-v3');
    const raw = evaluateIntent(preset.envelope.document, preset);
    const rawById = Object.fromEntries(raw.map((a) => [a.id, a]));

    expect(rawById['v3-dur'].passed).toBe(true);
    expect(rawById['v3-shot1'].passed).toBe(true);
    expect(rawById['v3-shot2'].passed).toBe(true);
    expect(rawById['v3-lcut'].passed).toBe(true);
    expect(rawById['v3-duck'].passed).toBe(false);
    expect(rawById['v3-handles'].passed).toBe(false);

    const { repaired } = repairTimeline(preset.envelope.document);
    const fixed = evaluateIntent(repaired, preset);
    const fixedById = Object.fromEntries(fixed.map((a) => [a.id, a]));

    expect(fixedById['v3-duck'].passed).toBe(true);
    expect(fixedById['v3-duck'].actual).toContain('4 keyframes');
    expect(fixedById['v3-handles'].passed).toBe(true);
    expect(fixedById['v3-lcut'].passed).toBe(true);
    expect(fixed.every((a) => a.passed)).toBe(true);
  });

  it('turns all failing intent assertions green on mcp-stress after auto-repair', () => {
    const preset = getPreset('mcp-stress');
    const raw = evaluateIntent(preset.envelope.document, preset);
    expect(raw.filter((a) => !a.passed).length).toBe(3);

    const { repaired } = repairTimeline(preset.envelope.document);
    const fixed = evaluateIntent(repaired, preset);
    expect(fixed.every((a) => a.passed)).toBe(true);
  });
});
