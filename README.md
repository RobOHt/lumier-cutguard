# Lumier CutGuard

Deterministic timeline verifier, visual revision diff, and auto-repair workbench for **Lumier** (`schemaVersion: 4`) multi-track cuts and Lumi / MCP agent edits.

**Live demo:** https://roboht.github.io/lumier-cutguard/

![Lumier CutGuard workbench inspecting a real Lumier Studio revision](docs/uat/01-workbench-v3-original.png)

## Why I Built This

While testing Lumier Studio (`app.lumier.ai`) hands-on on December 21 and 22, 2026, I built a 3-revision vertical 9:16 video cut (**Steam & Brick**) end to end through Lumi chat planning, multi-model generation (`video.gemini-omni-flash` and `audio.eleven-music-v2-5`), timeline assembly (`v1`), polish and safe-zone moves (`v2`), shot swap with an L-cut and music ducking (`v3`), and 1080p MP4 export.

Inspecting the actual `schemaVersion: 4` JSON saved by `/projects/:id/revisions/:n` across `v1`, `v2`, and `v3` surfaced concrete post-production failure modes that no pre-commit guardrail currently catches before render:

1. **Centered cross-dissolve handle underflow (`v1`, `v2`, and `v3`):** Lumi placed a centered `0.4s` (`400,000 µs`) `crossDissolve` at every video cut while leaving the incoming clip at `sourceIn: 0` (`0 ms` pre-roll handle when `200 ms` is required), and in `v1` leaving the outgoing `5.000s` clip with only `34 ms` of tail handle (`sourceDur: 5.034s`).
2. **Instantaneous hard-cut audio ducking cliff (`v3`):** When asked to duck the lo-fi music track to `-12 dB` during Shot 2, Lumi split `Lo-Fi Background Music` at `4.000s` into two hard-butted clips (`c105` at `-6 dB`, `fadeOut: 0` into `c108` at `-12 dB`, `fadeIn: 0`) instead of writing a smooth `audio.gainDb.keyframes` ramp.
3. **Vertical 9:16 safe-zone caption collision (`v1`):** On a `1080 x 1920` sequence, Lumi initially placed both captions (`FRESHLY PULLED` and `STEAM & BRICK / TORONTO`) at `y = 1670.4` (`87.0%` from top), directly inside the TikTok, Instagram Reels, and YouTube Shorts bottom UI overlay.
4. **Unfaded audio across dissolves and unlinked A/V sync risk (`v1` to `v3`):** Embedded clip audio hard-cut (`fadeIn: 0` / `fadeOut: 0`) across video dissolves, and `v3` stripped `linkedGroupId` from all four A/V clips when creating the L-cut.
5. **Opaque revision diffing:** Lumi summarizes multi-track rewrites as a single pill (`Unlinked clips, added a track +5 more`) with no structural track diff or deterministic claim-vs-timeline verification.

## What CutGuard Does

- **Deterministic 10-Rule NLE Invariant Linter (`src/engine/linter.ts`):** Checks Lumier `schemaVersion: 4` microsecond timelines (`timebase: 1,000,000`) for transition handle underflow, hard-step audio ducking cliffs, 9:16 safe-zone caption collisions, dissolve audio hard cuts, unlinked A/V sync drift, caption-over-transition bleed, sequence bounds drift, audio headroom clashes, source trim overflow, and sub-second player duration truncation (`7.50s` floored to `00:07`).
- **One-Click Deterministic Auto-Repair (`src/engine/repair.ts`):** Produces a spec-compliant `schemaVersion: 4` revision without mutating the source document, merging hard-split ducked music clips into a single continuous track with a smooth `400 ms` `audio.gainDb.keyframes` ramp, slipping incoming `sourceIn` handles for centered dissolves (or ripple-trimming handles when full source clips have no spare head/tail), lifting captions into the 9:16 safe zone, adding micro-fades across dissolve audio splices, and restoring `linkedGroupId`. Verified idempotent (`lint(repair(doc)).errors === 0` and second pass produces `0` changes).
- **Interactive PRO Timeline + 9:16 Safe-Zone Simulator (`src/components/`):** Scrub through `F1`, `V1`, `A1`, `A2`, `A3` tracks with SVG `gainDb.keyframes` curves, click red diagnostic pins to jump directly to offending cuts, toggle TikTok/Reels/Shorts UI safe-zone masks, and compare `Original` vs `Auto-Repaired` live.
- **Structural Multi-Track Revision Diff & JSON / MCP Export:** Compare `v1 -> v2`, `v2 -> v3`, or `v3 -> v3 Repaired` field by field, paste any Lumier `/revisions/:n` JSON, download the repaired `schemaVersion: 4` JSON, or copy a targeted Lumi/MCP patch prompt.
- **Studio Repro Lab:** Interactive before/after state-machine reproductions and minimal TypeScript fixes for three additional bugs observed live in `app.lumier.ai`:
  1. `app.lumier.ai/public` Explore crashing immediately with HTTP `422` (`sort=featured` and `sort=latest` rejected against `trending | new`).
  2. Plan-card pencil switching the composer to `Video` (`35 credits`), then `?editor=true` collapsing it without resetting to `Chat` so Lumi's free `"Assemble on timeline"` chip triggers the hidden 35-credit video generator.
  3. Transient `10,005 ms` client poll abort hiding an already-completed `generation.plan` interrupt (`status: "done"`).

## Screenshots (Live UAT)

Before and after one-click auto-repair on the real captured `Steam & Brick` Revision 3 cut:

![Auto-repaired Revision 3 showing smooth gainDb keyframe ducking curve and valid transition handles](docs/uat/02-workbench-v3-repaired.png)

Visual multi-track diff (`v2 -> v3`) and Studio Repro Lab:

![Visual multi-track revision diff](docs/uat/03-visual-diff.png)
![Live Studio Repro Lab](docs/uat/04-studio-repro-lab.png)

## Local Development & Verification

```bash
npm install
npm test          # 31 Vitest unit, repair idempotency, diff, and intent-audit tests
npm run check     # CLI MCP-gate verifier across v1, v2, v3, and MCP stress fixtures
npm run build     # Strict TypeScript check + Vite production bundle
npm run dev       # Local dev server
```

## How It Was Tested

1. **Automated Unit & Invariant Suite (`npm test`):** 31 Vitest tests across `tests/linter.test.ts`, `tests/repair.test.ts`, `tests/diff.test.ts`, and `tests/intentEval.test.ts` validating all 10 rules, real captured Lumier `v1`/`v2`/`v3` fixtures, zero post-repair errors/warnings, repair idempotency, diff accuracy, and intent-claim auditing.
2. **CLI Gate Runner (`npm run check`):** Verifies every preset before and after deterministic auto-repair and exits non-zero if any post-repair error, warning, or non-idempotent diff remains.
3. **Live Browser UAT (`docs/uat/`):** Executed end to end against the live deployed GitHub Pages URL (`https://roboht.github.io/lumier-cutguard/`), testing preset switching (`v1`, `v2`, `v3`, `MCP Stress`), timeline playhead scrubbing and playback, 9:16 safe-zone collision inspection, one-click Auto-Repair and Revert, Intent Audit, Visual Revision Diff (`v2 -> v3` and `Active -> Repaired`), custom Lumier JSON import, and all three interactive Studio Repro Lab simulators with zero console or runtime errors.
