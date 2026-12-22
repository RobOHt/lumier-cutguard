import {
  FIXTURE_PRESETS,
  diffRevisions,
  evaluateIntent,
  formatMicroseconds,
  lintTimeline,
  repairTimeline,
} from '../engine/index';

function pad(str: string, width: number): string {
  return str.length >= width ? str.slice(0, width) : str + ' '.repeat(width - str.length);
}

function main(): void {
  console.log('\n╔══════════════════════════════════════════════════════════════════════════════╗');
  console.log('║  Lumier CutGuard — Deterministic Schema v4 Verifier & Auto-Repair Check     ║');
  console.log('╚══════════════════════════════════════════════════════════════════════════════╝\n');

  const header = [
    pad('Preset', 14),
    pad('Duration', 10),
    pad('Before (Score / E / W / I)', 28),
    pad('After (Score / E / W / I)', 27),
    pad('Fixes', 7),
    pad('Idempotent', 11),
  ].join(' │ ');

  console.log(header);
  console.log('─'.repeat(header.length));

  let allPassed = true;

  for (const preset of FIXTURE_PRESETS) {
    const doc = preset.envelope.document;
    const before = lintTimeline(doc);
    const repair1 = repairTimeline(doc);
    const repair2 = repairTimeline(repair1.repaired);

    const zeroErrWarn = repair1.afterReport.errors === 0 && repair1.afterReport.warnings === 0;
    const idempotent = repair2.changes.length === 0;
    const ok = zeroErrWarn && idempotent;

    if (!ok) {
      allPassed = false;
    }

    const beforeStr = `${String(before.score).padStart(3)} / ${before.errors}E / ${before.warnings}W / ${before.infos}I`;
    const afterStr = `${String(repair1.afterReport.score).padStart(3)} / ${repair1.afterReport.errors}E / ${repair1.afterReport.warnings}W / ${repair1.afterReport.infos}I`;

    console.log(
      [
        pad(preset.id, 14),
        pad(formatMicroseconds(doc.sequence.settings.duration), 10),
        pad(beforeStr, 28),
        pad(afterStr, 27),
        pad(String(repair1.changes.length), 7),
        pad(idempotent ? 'PASS (0 Δ)' : `FAIL (${repair2.changes.length} Δ)`, 11),
      ].join(' │ '),
    );
  }

  console.log('\nDetailed Findings & Intent Check:');
  for (const preset of FIXTURE_PRESETS) {
    const doc = preset.envelope.document;
    const before = lintTimeline(doc);
    const { repaired, changes, afterReport } = repairTimeline(doc);
    const intentBefore = evaluateIntent(doc, preset);
    const intentAfter = evaluateIntent(repaired, preset);

    const passBefore = intentBefore.filter((a) => a.passed).length;
    const passAfter = intentAfter.filter((a) => a.passed).length;

    console.log(
      `\n• ${preset.id} (${preset.label}) — Intent ${passBefore}/${intentBefore.length} → ${passAfter}/${intentAfter.length}`,
    );
    for (const f of before.findings) {
      console.log(`    [${f.severity.toUpperCase().padEnd(7)}] ${f.ruleId}: ${f.summary}`);
    }
    console.log(
      `    → Applied ${changes.length} auto-repairs → Post-repair: score=${afterReport.score}, ${afterReport.errors}E / ${afterReport.warnings}W / ${afterReport.infos}I`,
    );
  }

  // Highlight v2 -> v3 Lumi mutation diff
  const v2 = FIXTURE_PRESETS.find((p) => p.id === 'steam-v2');
  const v3 = FIXTURE_PRESETS.find((p) => p.id === 'steam-v3');
  if (v2 && v3) {
    const diff = diffRevisions(
      v2.envelope.document,
      v3.envelope.document,
      v2.shortLabel,
      v3.shortLabel,
    );
    console.log(
      `\nDiff (${diff.fromLabel} → ${diff.toLabel}): +${diff.tracksAdded.length} track(s) [${diff.tracksAdded.join(', ')}], ${diff.stats.added} added, ${diff.stats.modified} modified, ${diff.stats.unlinked} unlinked items, ${diff.transitionDeltas.length} transition deltas.`,
    );
  }

  console.log('');
  if (allPassed) {
    console.log('✓ All CutGuard invariants passed (0 post-repair errors/warnings, 100% idempotent).\n');
    process.exit(0);
  } else {
    console.error('✗ One or more CutGuard post-repair invariants failed.\n');
    process.exit(1);
  }
}

main();
