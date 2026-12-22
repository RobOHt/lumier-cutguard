import {
  formatMicroseconds,
  formatTimecode,
  getTransitionHandleNeeds,
  getTransitionWindow,
  lintTimeline,
} from './linter';
import type {
  AudioTimelineItem,
  LintReport,
  LumierTimelineDocument,
  RepairChange,
  RepairResult,
  RuleId,
  TextTimelineItem,
  TimelineItem,
  VideoTimelineItem,
} from './types';

const CONTIGUOUS_TOLERANCE_US = 50_000;
const BOUNDS_TOLERANCE_US = 50_000;
const OVERFLOW_TOLERANCE_US = 50_000;
const SYNC_PAIR_TOLERANCE_US = 1_000_000;
const MICRO_FADE_US = 150_000;
const CAPTION_MARGIN_US = 100_000;
const RAMP_HALF_US = 200_000;

function deepClone<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function isMediaItem(item: TimelineItem): item is VideoTimelineItem | AudioTimelineItem {
  return item.type === 'video' || item.type === 'audio';
}

function getAllItems(doc: LumierTimelineDocument): TimelineItem[] {
  return Object.values(doc.items);
}

function computeMaxEnd(doc: LumierTimelineDocument): number {
  return getAllItems(doc).reduce(
    (max, item) => Math.max(max, item.timelineStart + item.timelineDuration),
    0,
  );
}

function findPairedAudioForVideo(
  doc: LumierTimelineDocument,
  video: VideoTimelineItem,
): AudioTimelineItem[] {
  return getAllItems(doc).filter(
    (item): item is AudioTimelineItem =>
      item.type === 'audio' &&
      item.assetId === video.assetId &&
      ((Boolean(video.linkedGroupId) && item.linkedGroupId === video.linkedGroupId) ||
        Math.abs(item.timelineStart - video.timelineStart) <= SYNC_PAIR_TOLERANCE_US),
  );
}

function repairTrackIndexes(doc: LumierTimelineDocument, changes: RepairChange[]): void {
  // 1. Prune dangling references from tracks
  for (const track of Object.values(doc.tracks)) {
    const dangling = track.itemIds.filter((id) => !doc.items[id]);
    if (dangling.length > 0) {
      const before = `[${track.itemIds.join(', ')}]`;
      track.itemIds = track.itemIds.filter((id) => Boolean(doc.items[id]));
      changes.push({
        ruleId: 'SEQUENCE_BOUNDS_DRIFT',
        description: `Pruned dangling item reference(s) ${dangling.join(', ')} from track ${track.id}.`,
        affectedIds: [track.id, ...dangling],
        before,
        after: `[${track.itemIds.join(', ')}]`,
      });
    }
  }

  // 2. Ensure every item has an existing track and is listed in track.itemIds
  for (const item of getAllItems(doc)) {
    let track = doc.tracks[item.trackId];
    if (!track) {
      const desiredType = item.type === 'audio' ? 'audio' : 'video';
      const fallback = Object.values(doc.tracks).find((t) => t.type === desiredType);
      if (fallback) {
        const oldTrackId = item.trackId;
        item.trackId = fallback.id;
        track = fallback;
        changes.push({
          ruleId: 'SEQUENCE_BOUNDS_DRIFT',
          description: `Reassigned orphan item ${item.id} from missing track ${oldTrackId} to ${fallback.id}.`,
          affectedIds: [item.id],
          before: oldTrackId,
          after: fallback.id,
        });
      }
    }
    if (track && !track.itemIds.includes(item.id)) {
      track.itemIds.push(item.id);
      track.itemIds.sort((a, b) => {
        const ia = doc.items[a];
        const ib = doc.items[b];
        return (ia?.timelineStart ?? 0) - (ib?.timelineStart ?? 0);
      });
      changes.push({
        ruleId: 'SEQUENCE_BOUNDS_DRIFT',
        description: `Indexed item ${item.id} into track ${track.id}.itemIds.`,
        affectedIds: [track.id, item.id],
        before: 'missing from track.itemIds',
        after: `included in ${track.id}.itemIds`,
      });
    }
  }
}

function repairSequenceDuration(doc: LumierTimelineDocument, changes: RepairChange[]): void {
  const maxEnd = computeMaxEnd(doc);
  const currentDur = doc.sequence.settings.duration;
  if (Math.abs(currentDur - maxEnd) > BOUNDS_TOLERANCE_US) {
    doc.sequence.settings.duration = maxEnd;
    changes.push({
      ruleId: 'SEQUENCE_BOUNDS_DRIFT',
      description: `Synced sequence duration to furthest timeline item end (${formatMicroseconds(maxEnd)}).`,
      affectedIds: [doc.sequence.id],
      before: formatMicroseconds(currentDur),
      after: formatMicroseconds(maxEnd),
    });
  }
}

function repairSourceTrimOverflow(
  doc: LumierTimelineDocument,
  timebase: number,
  changes: RepairChange[],
): void {
  for (const item of getAllItems(doc)) {
    if (!isMediaItem(item)) continue;
    const sourceDurSec = item.editor?.sourceDur;
    const maxSourceUs =
      typeof sourceDurSec === 'number' ? Math.round(sourceDurSec * timebase) : Infinity;

    const origIn = item.sourceIn;
    const origDur = item.sourceDuration;
    let mutated = false;

    if (item.sourceIn < 0) {
      item.sourceIn = 0;
      mutated = true;
    }
    if (Number.isFinite(maxSourceUs) && item.sourceIn + item.sourceDuration > maxSourceUs + OVERFLOW_TOLERANCE_US) {
      const clampedDur = Math.max(100_000, maxSourceUs - item.sourceIn);
      item.sourceDuration = clampedDur;
      if (item.timelineDuration > clampedDur) {
        item.timelineDuration = clampedDur;
      }
      mutated = true;
    }

    if (mutated) {
      changes.push({
        ruleId: 'SOURCE_TRIM_OVERFLOW',
        description: `Clamped ${item.id} source bounds within ${Number.isFinite(maxSourceUs) ? formatMicroseconds(maxSourceUs) : 'source media'}.`,
        affectedIds: [item.id],
        before: `in=${formatMicroseconds(origIn)}, dur=${formatMicroseconds(origDur)}`,
        after: `in=${formatMicroseconds(item.sourceIn)}, dur=${formatMicroseconds(item.sourceDuration)}`,
      });
    }
  }
}

function repairTransitionHandles(
  doc: LumierTimelineDocument,
  timebase: number,
  changes: RepairChange[],
): void {
  const transitions = doc.transitions ?? [];

  for (const tr of transitions) {
    const fromItem = doc.items[tr.fromItemId];
    const toItem = doc.items[tr.toItemId];
    if (!fromItem || !toItem || !isMediaItem(fromItem) || !isMediaItem(toItem)) {
      continue;
    }

    const { needTail, needHead } = getTransitionHandleNeeds(tr);
    const fromSourceDurUs =
      typeof fromItem.editor?.sourceDur === 'number'
        ? Math.round(fromItem.editor.sourceDur * timebase)
        : Infinity;
    const toSourceDurUs =
      typeof toItem.editor?.sourceDur === 'number'
        ? Math.round(toItem.editor.sourceDur * timebase)
        : Infinity;

    const availTail = fromSourceDurUs - (fromItem.sourceIn + fromItem.sourceDuration);
    const availHead = toItem.sourceIn;

    if (availTail >= needTail && availHead >= needHead) {
      continue;
    }

    const toTailSpare = toSourceDurUs - (toItem.sourceIn + toItem.sourceDuration);
    const headDeficit = Math.max(0, needHead - availHead);

    // Fast path (e.g., Lumier v2 & v3): outgoing tail is fine, incoming has spare media to slip sourceIn.
    if (availTail >= needTail && headDeficit > 0 && toTailSpare >= headDeficit) {
      const oldSourceIn = toItem.sourceIn;
      toItem.sourceIn += headDeficit;
      const affected = [toItem.id];

      if (toItem.type === 'video') {
        for (const pairedAudio of findPairedAudioForVideo(doc, toItem)) {
          const audioSourceDur =
            typeof pairedAudio.editor?.sourceDur === 'number'
              ? Math.round(pairedAudio.editor.sourceDur * timebase)
              : Infinity;
          const audioSpare = audioSourceDur - (pairedAudio.sourceIn + pairedAudio.sourceDuration);
          if (pairedAudio.sourceIn === oldSourceIn && audioSpare >= headDeficit) {
            pairedAudio.sourceIn += headDeficit;
            affected.push(pairedAudio.id);
          }
        }
      }

      changes.push({
        ruleId: 'TRANSITION_HANDLE_UNDERFLOW',
        description: `Slipped ${toItem.id} sourceIn by +${formatMicroseconds(headDeficit)} to provide clean ${formatMicroseconds(needHead)} head handle for ${tr.id}.`,
        affectedIds: affected,
        before: `${toItem.id}.sourceIn=${formatMicroseconds(oldSourceIn)}`,
        after: `${toItem.id}.sourceIn=${formatMicroseconds(toItem.sourceIn)}`,
      });
      continue;
    }

    // Ripple-trim handle recovery path (e.g., Lumier v1 where both 5.00s clips come from 5.034s media)
    const oldCutTime = tr.cutTime;
    const oldSeqEnd = computeMaxEnd(doc);
    const beforeDesc: string[] = [];
    const afterDesc: string[] = [];
    const affected = new Set<string>([fromItem.id, toItem.id, tr.id]);

    // 1. Establish tail handle on fromItem if needed
    let tailTrim = 0;
    if (availTail < needTail) {
      const rawTailDeficit = needTail - availTail;
      const desiredTailTrim = availTail < 50_000 ? needTail : rawTailDeficit;
      const maxTrim = Math.max(0, fromItem.timelineDuration - (needTail + 200_000));
      tailTrim = Math.min(desiredTailTrim, maxTrim);

      if (tailTrim > 0) {
        beforeDesc.push(
          `${fromItem.id} dur=${formatMicroseconds(fromItem.timelineDuration)} (tail=${formatMicroseconds(Math.max(0, availTail))})`,
        );
        fromItem.timelineDuration -= tailTrim;
        fromItem.sourceDuration -= tailTrim;
        tr.cutTime -= tailTrim;

        // Shorten paired outgoing audio ending at oldCutTime
        if (fromItem.type === 'video') {
          for (const pairedAudio of findPairedAudioForVideo(doc, fromItem)) {
            if (
              Math.abs(pairedAudio.timelineStart + pairedAudio.timelineDuration - oldCutTime) <=
              CONTIGUOUS_TOLERANCE_US
            ) {
              pairedAudio.timelineDuration -= tailTrim;
              pairedAudio.sourceDuration -= tailTrim;
              affected.add(pairedAudio.id);
            }
          }
        }

        // Shift downstream items starting at/after oldCutTime earlier by tailTrim
        for (const item of getAllItems(doc)) {
          if (item.id === fromItem.id) continue;
          if (item.timelineStart >= oldCutTime - CONTIGUOUS_TOLERANCE_US) {
            item.timelineStart = Math.max(0, item.timelineStart - tailTrim);
            affected.add(item.id);
          } else if (
            item.type === 'text' &&
            item.timelineStart + item.timelineDuration > tr.cutTime - needTail - CAPTION_MARGIN_US &&
            item.timelineStart + item.timelineDuration <= oldCutTime
          ) {
            // Preserve caption margin before the shifted dissolve window
            const targetEnd = Math.max(
              item.timelineStart + 200_000,
              tr.cutTime - needTail - CAPTION_MARGIN_US,
            );
            item.timelineDuration = targetEnd - item.timelineStart;
            affected.add(item.id);
          }
        }

        // Shift any downstream transitions
        for (const otherTr of transitions) {
          if (otherTr.id !== tr.id && otherTr.cutTime > oldCutTime) {
            otherTr.cutTime = Math.max(0, otherTr.cutTime - tailTrim);
          }
        }

        const newTail = fromSourceDurUs - (fromItem.sourceIn + fromItem.sourceDuration);
        afterDesc.push(
          `${fromItem.id} dur=${formatMicroseconds(fromItem.timelineDuration)} (tail=${formatMicroseconds(newTail)})`,
        );
      }
    }

    // 2. Establish head handle on toItem if needed
    let headTrim = 0;
    const toOldEnd = toItem.timelineStart + toItem.timelineDuration;
    if (toItem.sourceIn < needHead) {
      const deficit = needHead - toItem.sourceIn;
      const spareNow = toSourceDurUs - (toItem.sourceIn + toItem.sourceDuration);
      beforeDesc.push(
        `${toItem.id} in=${formatMicroseconds(toItem.sourceIn)} dur=${formatMicroseconds(toItem.timelineDuration)}`,
      );

      if (spareNow >= deficit) {
        const oldIn = toItem.sourceIn;
        toItem.sourceIn += deficit;
        if (toItem.type === 'video') {
          for (const pairedAudio of findPairedAudioForVideo(doc, toItem)) {
            if (pairedAudio.sourceIn === oldIn) {
              pairedAudio.sourceIn += deficit;
              affected.add(pairedAudio.id);
            }
          }
        }
      } else {
        const desiredHeadTrim = spareNow < 50_000 ? deficit : deficit - spareNow;
        const maxHeadTrim = Math.max(0, toItem.timelineDuration - 200_000);
        headTrim = Math.min(desiredHeadTrim, maxHeadTrim);
        const actualAdvance = Math.min(deficit, Math.max(0, spareNow) + headTrim);
        const oldIn = toItem.sourceIn;
        toItem.sourceIn += actualAdvance;
        toItem.sourceDuration -= headTrim;
        toItem.timelineDuration -= headTrim;

        if (toItem.type === 'video' && (actualAdvance > 0 || headTrim > 0)) {
          for (const pairedAudio of findPairedAudioForVideo(doc, toItem)) {
            if (pairedAudio.sourceIn === oldIn) {
              pairedAudio.sourceIn += actualAdvance;
              pairedAudio.sourceDuration -= headTrim;
              pairedAudio.timelineDuration -= headTrim;
              affected.add(pairedAudio.id);
            }
          }
        }

        // Ripple any items starting after toItem's old end earlier by headTrim
        if (headTrim > 0) {
          for (const item of getAllItems(doc)) {
            if (item.timelineStart >= toOldEnd - CONTIGUOUS_TOLERANCE_US) {
              item.timelineStart = Math.max(0, item.timelineStart - headTrim);
              affected.add(item.id);
            }
          }
        }
      }

      afterDesc.push(
        `${toItem.id} in=${formatMicroseconds(toItem.sourceIn)} dur=${formatMicroseconds(toItem.timelineDuration)}`,
      );
    }

    // 3. Keep full-span music beds and trailing captions aligned with shortened video end
    const totalTrim = tailTrim + headTrim;
    if (totalTrim > 0) {
      const newVideoEnd = getAllItems(doc)
        .filter((i) => i.type === 'video')
        .reduce((max, i) => Math.max(max, i.timelineStart + i.timelineDuration), 0);

      for (const item of getAllItems(doc)) {
        if (
          item.type === 'audio' &&
          item.timelineStart === 0 &&
          Math.abs(item.timelineDuration - oldSeqEnd) <= CONTIGUOUS_TOLERANCE_US &&
          newVideoEnd > 0 &&
          item.timelineDuration > newVideoEnd
        ) {
          item.timelineDuration = newVideoEnd;
          item.sourceDuration = Math.min(item.sourceDuration, newVideoEnd);
          affected.add(item.id);
        } else if (
          item.type === 'text' &&
          newVideoEnd > 0 &&
          item.timelineStart + item.timelineDuration > newVideoEnd - 100_000
        ) {
          const targetEnd = Math.max(item.timelineStart + 200_000, newVideoEnd - 300_000);
          item.timelineDuration = Math.min(item.timelineDuration, targetEnd - item.timelineStart);
          affected.add(item.id);
        }
      }

      const newMaxEnd = computeMaxEnd(doc);
      if (Math.abs(doc.sequence.settings.duration - newMaxEnd) > BOUNDS_TOLERANCE_US) {
        doc.sequence.settings.duration = newMaxEnd;
      }
    }

    // 4. Safety fallback: if handles are STILL short on ultra-short clips, clamp transition duration
    const finalTail = fromSourceDurUs - (fromItem.sourceIn + fromItem.sourceDuration);
    const finalHead = toItem.sourceIn;
    if (finalTail < needTail || finalHead < needHead) {
      const oldDur = tr.duration;
      if (tr.alignment === 'start') {
        tr.duration = Math.max(0, Math.floor(finalTail));
      } else if (tr.alignment === 'end') {
        tr.duration = Math.max(0, Math.floor(finalHead));
      } else {
        tr.duration = Math.max(0, Math.floor(2 * Math.min(finalTail, finalHead)));
      }
      beforeDesc.push(`transition.duration=${formatMicroseconds(oldDur)}`);
      afterDesc.push(`transition.duration=${formatMicroseconds(tr.duration)}`);
    }

    changes.push({
      ruleId: 'TRANSITION_HANDLE_UNDERFLOW',
      description: `Recovered pre/post-roll handles for ${tr.id} at ${formatTimecode(tr.cutTime)} (ripple-trimmed ${formatMicroseconds(totalTrim)}).`,
      affectedIds: [...affected],
      before: beforeDesc.join('; '),
      after: afterDesc.join('; '),
    });
  }
}

function repairAudioStepDuckCliffs(
  doc: LumierTimelineDocument,
  changes: RepairChange[],
): void {
  for (const track of Object.values(doc.tracks)) {
    if (track.type !== 'audio' || !track.enabled || track.muted) continue;

    let mergedAny = true;
    while (mergedAny) {
      mergedAny = false;
      const trackAudio = getAllItems(doc)
        .filter((i): i is AudioTimelineItem => i.type === 'audio' && i.trackId === track.id && i.enabled)
        .sort((a, b) => a.timelineStart - b.timelineStart);

      for (let i = 0; i < trackAudio.length - 1; i++) {
        const a = trackAudio[i];
        const b = trackAudio[i + 1];
        const boundaryGap = Math.abs(a.timelineStart + a.timelineDuration - b.timelineStart);
        if (boundaryGap > CONTIGUOUS_TOLERANCE_US) continue;
        if (a.assetId !== b.assetId) continue;

        const gainDelta = Math.abs(a.audio.gainDb.default - b.audio.gainDb.default);
        if (gainDelta < 3) continue;
        if (a.audio.fadeOut !== 0 || b.audio.fadeIn !== 0) continue;
        if (a.audio.gainDb.keyframes.length >= 2 && b.audio.gainDb.keyframes.length >= 2) {
          continue;
        }

        const splitOffset = a.timelineDuration;
        const totalTimelineDur = a.timelineDuration + b.timelineDuration;
        const totalSourceDur = a.sourceDuration + b.sourceDuration;
        const startGain =
          a.audio.gainDb.keyframes.length > 0
            ? a.audio.gainDb.keyframes[a.audio.gainDb.keyframes.length - 1].value
            : a.audio.gainDb.default;
        const endGain = b.audio.gainDb.default;
        const halfRamp = Math.min(
          RAMP_HALF_US,
          Math.floor(splitOffset / 2),
          Math.floor(b.timelineDuration / 2),
        );

        const existingPrefix =
          a.audio.gainDb.keyframes.length > 0
            ? a.audio.gainDb.keyframes.filter((kf) => kf.time < splitOffset - halfRamp)
            : [{ time: 0, value: startGain, easing: 'linear' as const }];

        a.timelineDuration = totalTimelineDur;
        a.sourceDuration = totalSourceDur;
        a.audio.fadeOut = b.audio.fadeOut;
        a.audio.gainDb.keyframes = [
          ...existingPrefix,
          { time: splitOffset - halfRamp, value: startGain, easing: 'linear' },
          { time: splitOffset + halfRamp, value: endGain, easing: 'linear' },
          { time: totalTimelineDur, value: endGain, easing: 'linear' },
        ];

        delete doc.items[b.id];
        track.itemIds = track.itemIds.filter((id) => id !== b.id);

        changes.push({
          ruleId: 'AUDIO_STEP_DUCK_CLIFF',
          description: `Merged split music clips ${a.id} + ${b.id} on ${track.id} with a ${formatMicroseconds(halfRamp * 2)} smooth keyframed gain ramp (${startGain} dB → ${endGain} dB).`,
          affectedIds: [a.id, b.id],
          before: `${a.id} (${startGain} dB) | ${b.id} (${endGain} dB), 0 keyframes`,
          after: `${a.id} (${formatMicroseconds(totalTimelineDur)}), ${a.audio.gainDb.keyframes.length} linear gainDb keyframes`,
        });

        mergedAny = true;
        break;
      }
    }
  }
}

function repairSafeZoneCaptions(
  doc: LumierTimelineDocument,
  changes: RepairChange[],
): void {
  const { width, height } = doc.sequence.settings;
  if (height <= width) return;

  for (const item of getAllItems(doc)) {
    if (item.type !== 'text' || !item.enabled) continue;
    const track = doc.tracks[item.trackId];
    if (!track || !track.enabled || track.hidden) continue;

    const oldY = item.transform.position.y.default;
    const oldX = item.transform.position.x.default;
    const yRatio = oldY / height;
    const xRatio = oldX / width;

    let newY = oldY;
    let newX = oldX;
    if (yRatio > 0.78) {
      newY = Math.round(height * 0.72);
    } else if (yRatio < 0.12) {
      newY = Math.round(height * 0.16);
    }
    if (xRatio < 0.08 || xRatio > 0.92) {
      newX = Math.round(width * 0.5);
    }

    if (newY !== oldY || newX !== oldX) {
      item.transform.position.y.default = newY;
      item.transform.position.x.default = newX;
      changes.push({
        ruleId: 'SAFE_ZONE_CAPTION_COLLISION',
        description: `Moved 9:16 caption "${item.name}" (${item.id}) into social safe zone.`,
        affectedIds: [item.id],
        before: `(${oldX}, ${oldY}) [${((oldY / height) * 100).toFixed(1)}% H]`,
        after: `(${newX}, ${newY}) [${((newY / height) * 100).toFixed(1)}% H]`,
      });
    }
  }
}

function repairCaptionTransitionBleed(
  doc: LumierTimelineDocument,
  changes: RepairChange[],
): void {
  const transitions = doc.transitions ?? [];
  const textItems = getAllItems(doc).filter((i): i is TextTimelineItem => i.type === 'text');

  for (const tr of transitions) {
    const trTrack = doc.tracks[tr.trackId];
    if (trTrack && trTrack.type !== 'video') continue;
    const { startUs: winStart, endUs: winEnd } = getTransitionWindow(tr);

    for (const item of textItems) {
      if (!item.enabled) continue;
      const tStart = item.timelineStart;
      const tEnd = item.timelineStart + item.timelineDuration;
      if (!(tStart < winEnd && tEnd > winStart)) continue;

      const midpoint = (tStart + tEnd) / 2;
      const beforeSpan = `${formatTimecode(tStart)}–${formatTimecode(tEnd)}`;

      if (midpoint < tr.cutTime && winStart - CAPTION_MARGIN_US > tStart + 200_000) {
        const newEnd = winStart - CAPTION_MARGIN_US;
        item.timelineDuration = newEnd - tStart;
      } else {
        const newStart = winEnd + CAPTION_MARGIN_US;
        const newEnd = Math.max(newStart + 200_000, tEnd);
        item.timelineStart = newStart;
        item.timelineDuration = newEnd - newStart;
      }

      const afterSpan = `${formatTimecode(item.timelineStart)}–${formatTimecode(item.timelineStart + item.timelineDuration)}`;
      changes.push({
        ruleId: 'CAPTION_TRANSITION_BLEED',
        description: `Trimmed caption "${item.name}" (${item.id}) outside ${tr.id} dissolve window with 100ms margin.`,
        affectedIds: [item.id, tr.id],
        before: beforeSpan,
        after: afterSpan,
      });
    }
  }
}

function repairDissolveAudioHardCuts(
  doc: LumierTimelineDocument,
  changes: RepairChange[],
): void {
  const transitions = doc.transitions ?? [];
  const audioItems = getAllItems(doc).filter((i): i is AudioTimelineItem => i.type === 'audio');

  for (const tr of transitions) {
    const fromItem = doc.items[tr.fromItemId];
    const toItem = doc.items[tr.toItemId];
    if (!fromItem || !toItem || fromItem.type !== 'video' || toItem.type !== 'video') {
      continue;
    }

    for (const a of audioItems) {
      const track = doc.tracks[a.trackId];
      if (!a.enabled || !track || !track.enabled || track.muted) continue;

      const safeFade = Math.min(MICRO_FADE_US, Math.floor(a.timelineDuration / 3));

      if (
        a.assetId === fromItem.assetId &&
        Math.abs(a.timelineStart + a.timelineDuration - tr.cutTime) <= CONTIGUOUS_TOLERANCE_US &&
        a.audio.fadeOut === 0
      ) {
        a.audio.fadeOut = safeFade;
        changes.push({
          ruleId: 'DISSOLVE_AUDIO_HARD_CUT',
          description: `Added ${formatMicroseconds(safeFade)} fadeOut to outgoing audio ${a.id} (${a.trackId}) at ${formatTimecode(tr.cutTime)}.`,
          affectedIds: [a.id],
          before: `${a.id}.audio.fadeOut=0ms`,
          after: `${a.id}.audio.fadeOut=${formatMicroseconds(safeFade)}`,
        });
      }

      if (
        a.assetId === toItem.assetId &&
        Math.abs(a.timelineStart - tr.cutTime) <= CONTIGUOUS_TOLERANCE_US &&
        a.audio.fadeIn === 0
      ) {
        a.audio.fadeIn = safeFade;
        changes.push({
          ruleId: 'DISSOLVE_AUDIO_HARD_CUT',
          description: `Added ${formatMicroseconds(safeFade)} fadeIn to incoming audio ${a.id} (${a.trackId}) at ${formatTimecode(tr.cutTime)}.`,
          affectedIds: [a.id],
          before: `${a.id}.audio.fadeIn=0ms`,
          after: `${a.id}.audio.fadeIn=${formatMicroseconds(safeFade)}`,
        });
      }
    }
  }
}

function repairUnlinkedAvPairs(
  doc: LumierTimelineDocument,
  changes: RepairChange[],
): void {
  const videos = getAllItems(doc)
    .filter((i): i is VideoTimelineItem => i.type === 'video' && i.enabled)
    .sort((a, b) => a.timelineStart - b.timelineStart || a.id.localeCompare(b.id));
  const audios = getAllItems(doc)
    .filter((i): i is AudioTimelineItem => i.type === 'audio' && i.enabled)
    .sort((a, b) => a.timelineStart - b.timelineStart || a.id.localeCompare(b.id));

  let syncIndex = 1;
  const usedIds = new Set<string>(
    getAllItems(doc)
      .map((i) => i.linkedGroupId)
      .filter((id): id is string => Boolean(id)),
  );

  for (const v of videos) {
    for (const a of audios) {
      if (v.assetId !== a.assetId) continue;
      if (Math.abs(v.timelineStart - a.timelineStart) > SYNC_PAIR_TOLERANCE_US) continue;
      if (v.linkedGroupId && a.linkedGroupId && v.linkedGroupId === a.linkedGroupId) {
        continue;
      }

      let groupId = v.linkedGroupId ?? a.linkedGroupId;
      if (!groupId) {
        while (usedIds.has(`lg-sync-${syncIndex}`)) {
          syncIndex += 1;
        }
        groupId = `lg-sync-${syncIndex}`;
        usedIds.add(groupId);
        syncIndex += 1;
      }

      const before = `${v.id}=${v.linkedGroupId ?? 'none'}, ${a.id}=${a.linkedGroupId ?? 'none'}`;
      v.linkedGroupId = groupId;
      a.linkedGroupId = groupId;

      changes.push({
        ruleId: 'UNLINKED_AV_SYNC_HAZARD',
        description: `Re-linked A/V pair ${v.id} (${v.trackId}) and ${a.id} (${a.trackId}) under group "${groupId}".`,
        affectedIds: [v.id, a.id],
        before,
        after: `linkedGroupId="${groupId}"`,
      });
    }
  }
}

function repairAudioHeadroomClashes(
  doc: LumierTimelineDocument,
  timebase: number,
  changes: RepairChange[],
): void {
  const videoAssets = new Set(
    getAllItems(doc)
      .filter((i): i is VideoTimelineItem => i.type === 'video')
      .map((v) => v.assetId),
  );

  const audibleAudio = getAllItems(doc)
    .filter((i): i is AudioTimelineItem => {
      if (i.type !== 'audio' || !i.enabled) return false;
      const track = doc.tracks[i.trackId];
      return Boolean(track && track.enabled && !track.muted);
    })
    .sort((a, b) => a.timelineStart - b.timelineStart || a.trackId.localeCompare(b.trackId));

  for (let i = 0; i < audibleAudio.length; i++) {
    for (let j = i + 1; j < audibleAudio.length; j++) {
      const a = audibleAudio[i];
      const b = audibleAudio[j];
      if (a.trackId === b.trackId) continue;

      const ovStart = Math.max(a.timelineStart, b.timelineStart);
      const ovEnd = Math.min(
        a.timelineStart + a.timelineDuration,
        b.timelineStart + b.timelineDuration,
      );
      if (ovEnd - ovStart < timebase) continue;

      const gainA = a.audio.gainDb.default;
      const gainB = b.audio.gainDb.default;
      const maxGain = Math.max(gainA, gainB);
      const minGain = Math.min(gainA, gainB);
      const combinedRmsDb =
        10 * Math.log10(Math.pow(10, gainA / 10) + Math.pow(10, gainB / 10));

      const isClash =
        (maxGain >= -3 && minGain >= -8) || (minGain >= -10 && combinedRmsDb > -3);
      if (!isClash) continue;

      // Prefer attenuating embedded clip audio (asset shared with a video clip, e.g. A1)
      const aEmbedded = videoAssets.has(a.assetId);
      const bEmbedded = videoAssets.has(b.assetId);
      const target =
        aEmbedded && !bEmbedded
          ? a
          : bEmbedded && !aEmbedded
            ? b
            : gainA >= gainB
              ? a
              : b;
      const other = target === a ? b : a;

      const oldGain = target.audio.gainDb.default;
      const otherGain = other.audio.gainDb.default;

      // Check if attenuating target to -12 dB resolves the clash cleanly
      let newGain = -12;
      const testRms =
        10 * Math.log10(Math.pow(10, newGain / 10) + Math.pow(10, otherGain / 10));
      if (testRms > -3 && otherGain > -4) {
        // Music/bed track itself is extremely hot (> -4 dB); duck bed to -6 dB too
        const oldOtherGain = other.audio.gainDb.default;
        other.audio.gainDb.default = -6;
        if (other.audio.gainDb.keyframes.length > 0) {
          const shift = -6 - oldOtherGain;
          other.audio.gainDb.keyframes = other.audio.gainDb.keyframes.map((kf) => ({
            ...kf,
            value: Math.min(-6, kf.value + shift),
          }));
        }
        changes.push({
          ruleId: 'AUDIO_HEADROOM_CLASH',
          description: `Attenuated hot audio bed ${other.id} (${other.trackId}) to -6 dB to restore headroom.`,
          affectedIds: [other.id],
          before: `${oldOtherGain} dB`,
          after: `-6 dB`,
        });
      } else if (testRms > -3) {
        newGain = -14;
      }

      target.audio.gainDb.default = newGain;
      if (target.audio.gainDb.keyframes.length > 0) {
        const shift = newGain - oldGain;
        target.audio.gainDb.keyframes = target.audio.gainDb.keyframes.map((kf) => ({
          ...kf,
          value: kf.value + shift,
        }));
      }

      changes.push({
        ruleId: 'AUDIO_HEADROOM_CLASH',
        description: `Attenuated competing clip audio ${target.id} (${target.trackId}) to ${newGain} dB against ${other.id} (${other.trackId}).`,
        affectedIds: [target.id, other.id],
        before: `${target.id}=${oldGain} dB`,
        after: `${target.id}=${newGain} dB`,
      });
    }
  }
}

export function repairTimeline(
  doc: LumierTimelineDocument,
  onlyRuleIds?: RuleId[],
): RepairResult {
  const beforeReport = lintTimeline(doc);
  const repaired = deepClone(doc);
  const changes: RepairChange[] = [];
  const timebase = repaired.sequence.settings.timebase || 1_000_000;

  const allowed = (ruleId: RuleId): boolean =>
    !onlyRuleIds || onlyRuleIds.length === 0 || onlyRuleIds.includes(ruleId);

  if (allowed('SEQUENCE_BOUNDS_DRIFT')) {
    repairTrackIndexes(repaired, changes);
  }
  if (allowed('SOURCE_TRIM_OVERFLOW')) {
    repairSourceTrimOverflow(repaired, timebase, changes);
  }
  if (allowed('TRANSITION_HANDLE_UNDERFLOW')) {
    repairTransitionHandles(repaired, timebase, changes);
  }
  if (allowed('AUDIO_STEP_DUCK_CLIFF')) {
    repairAudioStepDuckCliffs(repaired, changes);
  }
  if (allowed('SAFE_ZONE_CAPTION_COLLISION')) {
    repairSafeZoneCaptions(repaired, changes);
  }
  if (allowed('CAPTION_TRANSITION_BLEED')) {
    repairCaptionTransitionBleed(repaired, changes);
  }
  if (allowed('DISSOLVE_AUDIO_HARD_CUT')) {
    repairDissolveAudioHardCuts(repaired, changes);
  }
  if (allowed('UNLINKED_AV_SYNC_HAZARD')) {
    repairUnlinkedAvPairs(repaired, changes);
  }
  if (allowed('AUDIO_HEADROOM_CLASH')) {
    repairAudioHeadroomClashes(repaired, timebase, changes);
  }
  if (allowed('SEQUENCE_BOUNDS_DRIFT')) {
    repairSequenceDuration(repaired, changes);
  }

  const afterReport = lintTimeline(repaired);

  return {
    repaired,
    changes,
    beforeReport,
    afterReport,
  };
}

export function generateLumiPatchPrompt(
  report: LintReport,
  changes: RepairChange[],
): string {
  if (changes.length === 0 && report.findings.length === 0) {
    return 'Timeline passed all 10 CutGuard deterministic checks (score 100/100). No Lumi patch needed.';
  }

  const lines: string[] = [
    'Apply the following deterministic timeline repairs without altering shot pacing or creative intent:',
  ];

  if (changes.length > 0) {
    changes.forEach((change, idx) => {
      lines.push(
        `${idx + 1}. [${change.ruleId}] ${change.description} (${change.before} → ${change.after})`,
      );
    });
  } else {
    report.findings.forEach((finding, idx) => {
      lines.push(
        `${idx + 1}. [${finding.ruleId} @ ${formatTimecode(finding.timeUs)}] ${finding.suggestedFix}`,
      );
    });
  }

  lines.push(
    'Preserve existing clip linkage, keyframed gain envelopes, and sequence bounds after applying.',
  );

  return lines.join('\n');
}
