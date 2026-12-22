import { formatMicroseconds, formatTimecode, lintTimeline } from './linter';
import type {
  AudioTimelineItem,
  FixturePreset,
  IntentAssertion,
  LumierTimelineDocument,
  TextTimelineItem,
  VideoTimelineItem,
} from './types';

function getPrimaryVideos(doc: LumierTimelineDocument): VideoTimelineItem[] {
  const allVideos = Object.values(doc.items).filter(
    (i): i is VideoTimelineItem => i.type === 'video' && i.enabled,
  );
  const v1Videos = allVideos.filter((v) => v.trackId === 'V1');
  const pool = v1Videos.length > 0 ? v1Videos : allVideos;
  return pool.sort((a, b) => a.timelineStart - b.timelineStart);
}

export function evaluateIntent(
  doc: LumierTimelineDocument,
  preset: FixturePreset,
): IntentAssertion[] {
  const specs = preset.intentAssertions ?? [];
  if (specs.length === 0) return [];

  const report = lintTimeline(doc);
  const videos = getPrimaryVideos(doc);
  const audios = Object.values(doc.items).filter(
    (i): i is AudioTimelineItem => i.type === 'audio' && i.enabled,
  );
  const texts = Object.values(doc.items).filter(
    (i): i is TextTimelineItem => i.type === 'text' && i.enabled,
  );

  const videoAssetIds = new Set(videos.map((v) => v.assetId));

  return specs.map((spec): IntentAssertion => {
    switch (spec.kind) {
      case 'total_duration_us': {
        const target = spec.targetNumber ?? 0;
        const actualDur = doc.sequence.settings.duration;
        const passed = Math.abs(actualDur - target) <= 50_000;
        return {
          id: spec.id,
          label: spec.label,
          expected: formatMicroseconds(target),
          actual: formatMicroseconds(actualDur),
          passed,
          severity: 'error',
          timeUs: actualDur,
        };
      }

      case 'first_video_contains': {
        const needle = spec.targetText ?? '';
        const first = videos[0];
        const passed = Boolean(
          first && first.name.toLowerCase().includes(needle.toLowerCase()),
        );
        return {
          id: spec.id,
          label: spec.label,
          expected: `Opening shot contains "${needle}"`,
          actual: first ? `"${first.name}" (${first.id} @ ${formatTimecode(first.timelineStart)})` : 'No video clip on V1',
          passed,
          severity: 'error',
          timeUs: first?.timelineStart ?? 0,
        };
      }

      case 'second_video_contains': {
        const needle = spec.targetText ?? '';
        const second = videos[1];
        const passed = Boolean(
          second && second.name.toLowerCase().includes(needle.toLowerCase()),
        );
        return {
          id: spec.id,
          label: spec.label,
          expected: `Second shot contains "${needle}"`,
          actual: second ? `"${second.name}" (${second.id} @ ${formatTimecode(second.timelineStart)})` : 'No second video clip on V1',
          passed,
          severity: 'error',
          timeUs: second?.timelineStart ?? 0,
        };
      }

      case 'has_video_fade_in_us': {
        const target = spec.targetNumber ?? 300_000;
        const first = videos[0];
        const actualFade = first?.fadeIn ?? 0;
        const passed = Boolean(first && actualFade >= target - 50_000);
        return {
          id: spec.id,
          label: spec.label,
          expected: `Opening fade-in ≥ ${formatMicroseconds(target)}`,
          actual: first
            ? `${first.id} fadeIn = ${formatMicroseconds(actualFade)}`
            : 'No video clip on V1',
          passed,
          severity: 'warning',
          timeUs: first?.timelineStart ?? 0,
        };
      }

      case 'captions_above_safe_zone': {
        const { width, height } = doc.sequence.settings;
        if (height <= width || texts.length === 0) {
          return {
            id: spec.id,
            label: spec.label,
            expected: 'Captions inside 9:16 safe zone (12%–78% H)',
            actual: texts.length === 0 ? 'No active captions' : 'Non-vertical aspect ratio',
            passed: true,
            severity: 'error',
            timeUs: 0,
          };
        }

        const offenders = texts.filter((t) => {
          const r = t.transform.position.y.default / height;
          return r > 0.78 || r < 0.12;
        });
        const maxPct = Math.max(...texts.map((t) => (t.transform.position.y.default / height) * 100));

        return {
          id: spec.id,
          label: spec.label,
          expected: 'All 9:16 captions within 12%–78% vertical safe zone',
          actual:
            offenders.length === 0
              ? `${texts.length}/${texts.length} captions safe (max y = ${maxPct.toFixed(1)}%)`
              : `${offenders.length}/${texts.length} in UI danger zone (${offenders
                  .map((o) => `${o.id}@${((o.transform.position.y.default / height) * 100).toFixed(1)}%`)
                  .join(', ')})`,
          passed: offenders.length === 0,
          severity: 'error',
          timeUs: offenders[0]?.timelineStart ?? texts[0]?.timelineStart ?? 0,
        };
      }

      case 'smooth_music_ducking': {
        const cliffFindings = report.findings.filter((f) => f.ruleId === 'AUDIO_STEP_DUCK_CLIFF');
        const musicClips = audios.filter(
          (a) => !videoAssetIds.has(a.assetId) || a.name.toLowerCase().includes('music'),
        );

        const keyframedMusic = musicClips.find((m) => {
          const kfs = m.audio.gainDb.keyframes;
          if (kfs.length < 2) return false;
          const values = kfs.map((k) => k.value);
          return Math.max(...values) - Math.min(...values) >= 3;
        });

        const passed = cliffFindings.length === 0 && Boolean(keyframedMusic);
        let actual: string;
        if (cliffFindings.length > 0) {
          actual = `Hard-cut step cliff detected (${cliffFindings[0].summary})`;
        } else if (keyframedMusic) {
          const vals = keyframedMusic.audio.gainDb.keyframes.map((k) => k.value);
          actual = `Smooth keyframed envelope on ${keyframedMusic.id} (${keyframedMusic.audio.gainDb.keyframes.length} keyframes, ${Math.max(...vals)} dB → ${Math.min(...vals)} dB)`;
        } else {
          actual = 'No keyframed music ducking envelope found';
        }

        return {
          id: spec.id,
          label: spec.label,
          expected: 'Continuous music bed with smooth keyframed gain ducking (no step cliff)',
          actual,
          passed,
          severity: 'error',
          timeUs: cliffFindings[0]?.timeUs ?? keyframedMusic?.audio.gainDb.keyframes[1]?.time ?? 0,
        };
      }

      case 'l_cut_overhang_us': {
        const target = spec.targetNumber ?? 400_000;
        const firstVideo = videos[0];
        if (!firstVideo) {
          return {
            id: spec.id,
            label: spec.label,
            expected: `Audio overhang ≥ ${formatMicroseconds(target)} past first video cut`,
            actual: 'No opening video clip found',
            passed: false,
            severity: 'warning',
            timeUs: 0,
          };
        }

        const cutUs = firstVideo.timelineStart + firstVideo.timelineDuration;
        const matchingAudio = audios.find((a) => a.assetId === firstVideo.assetId);
        const overhangUs = matchingAudio
          ? matchingAudio.timelineStart + matchingAudio.timelineDuration - cutUs
          : 0;
        const passed = overhangUs >= target - 50_000;

        return {
          id: spec.id,
          label: spec.label,
          expected: `Opening clip audio overhangs video cut by ≥ ${formatMicroseconds(target)}`,
          actual: matchingAudio
            ? `${matchingAudio.id} overhangs ${firstVideo.id} cut (${formatTimecode(cutUs)}) by ${formatMicroseconds(overhangUs)}`
            : `No paired audio found for ${firstVideo.id}`,
          passed,
          severity: 'warning',
          timeUs: cutUs,
        };
      }

      case 'valid_transition_handles': {
        const underflows = report.findings.filter(
          (f) => f.ruleId === 'TRANSITION_HANDLE_UNDERFLOW',
        );
        const totalTr = (doc.transitions ?? []).length;
        const passed = underflows.length === 0;
        return {
          id: spec.id,
          label: spec.label,
          expected: 'All transitions backed by valid source pre/post-roll handles',
          actual: passed
            ? `${totalTr}/${totalTr} transitions have valid handles`
            : `${underflows.length} handle underflow(s): ${underflows[0].summary}`,
          passed,
          severity: 'error',
          timeUs: underflows[0]?.timeUs ?? doc.transitions?.[0]?.cutTime ?? 0,
        };
      }
    }
  });
}
