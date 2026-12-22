import type {
  AudioTimelineItem,
  LintReport,
  LumierTimelineDocument,
  RuleId,
  TextTimelineItem,
  TimelineFinding,
  TimelineItem,
  TimelineTransition,
  VideoTimelineItem,
} from './types';

export const TOTAL_RULES = 10;

const CONTIGUOUS_TOLERANCE_US = 50_000;
const BOUNDS_TOLERANCE_US = 50_000;
const OVERFLOW_TOLERANCE_US = 50_000;
const SYNC_PAIR_TOLERANCE_US = 1_000_000;
const SAFE_ZONE_BOTTOM_RATIO = 0.78;
const SAFE_ZONE_TOP_RATIO = 0.12;
const SAFE_ZONE_LEFT_RATIO = 0.08;
const SAFE_ZONE_RIGHT_RATIO = 0.92;

export function formatTimecode(us: number): string {
  const sign = us < 0 ? '-' : '';
  const abs = Math.abs(us);
  const totalCentis = Math.round(abs / 10_000);
  const minutes = Math.floor(totalCentis / 6000);
  const seconds = Math.floor((totalCentis % 6000) / 100);
  const centis = totalCentis % 100;
  return `${sign}${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export function formatMicroseconds(us: number): string {
  if (us === 0) return '0ms';
  const abs = Math.abs(us);
  if (abs >= 1_000_000) {
    return `${(us / 1_000_000).toFixed(2)}s`;
  }
  if (abs >= 1_000) {
    return `${Math.round(us / 1_000)}ms`;
  }
  return `${Math.round(us)}µs`;
}

export function getTransitionHandleNeeds(tr: TimelineTransition): {
  needTail: number;
  needHead: number;
} {
  if (tr.alignment === 'start') {
    return { needTail: tr.duration, needHead: 0 };
  }
  if (tr.alignment === 'end') {
    return { needTail: 0, needHead: tr.duration };
  }
  const half = Math.round(tr.duration / 2);
  return { needTail: half, needHead: tr.duration - half };
}

export function getTransitionWindow(tr: TimelineTransition): {
  startUs: number;
  endUs: number;
} {
  const { needTail, needHead } = getTransitionHandleNeeds(tr);
  return {
    startUs: tr.cutTime - needTail,
    endUs: tr.cutTime + needHead,
  };
}

function isTrackAudible(doc: LumierTimelineDocument, trackId: string): boolean {
  const track = doc.tracks[trackId];
  if (!track) return false;
  return track.enabled && !track.muted;
}

function isTrackVisible(doc: LumierTimelineDocument, trackId: string): boolean {
  const track = doc.tracks[trackId];
  if (!track) return false;
  return track.enabled && !track.hidden;
}

function isMediaItem(item: TimelineItem): item is VideoTimelineItem | AudioTimelineItem {
  return item.type === 'video' || item.type === 'audio';
}

function countItemKeyframes(item: TimelineItem): number {
  if (item.type === 'audio') {
    return item.audio.gainDb.keyframes.length + item.audio.pan.keyframes.length;
  }
  const t = item.transform;
  return (
    t.position.x.keyframes.length +
    t.position.y.keyframes.length +
    t.scale.x.keyframes.length +
    t.scale.y.keyframes.length +
    t.rotation.keyframes.length +
    t.opacity.keyframes.length
  );
}

function hasBoundaryGainRamp(
  outgoing: AudioTimelineItem,
  incoming: AudioTimelineItem,
): boolean {
  const outGain = outgoing.audio.gainDb.default;
  const inGain = incoming.audio.gainDb.default;
  const outKfs = outgoing.audio.gainDb.keyframes;
  const inKfs = incoming.audio.gainDb.keyframes;

  const outRamps =
    outKfs.length >= 2 &&
    outKfs.some(
      (kf) =>
        kf.time >= outgoing.timelineDuration - 500_000 &&
        Math.abs(kf.value - inGain) < Math.abs(outGain - inGain) * 0.5,
    );

  const inRamps =
    inKfs.length >= 2 &&
    inKfs.some(
      (kf) =>
        kf.time <= 500_000 &&
        Math.abs(kf.value - outGain) < Math.abs(outGain - inGain) * 0.5,
    );

  return outRamps || inRamps;
}

function getEffectiveGainDuringOverlap(
  item: AudioTimelineItem,
  overlapStartUs: number,
  overlapEndUs: number,
): number {
  const kfs = item.audio.gainDb.keyframes;
  if (kfs.length === 0) {
    return item.audio.gainDb.default;
  }
  const relStart = Math.max(0, overlapStartUs - item.timelineStart);
  const relEnd = Math.min(item.timelineDuration, overlapEndUs - item.timelineStart);
  const sorted = [...kfs].sort((a, b) => a.time - b.time);

  const sampleAt = (t: number): number => {
    if (t <= sorted[0].time) return sorted[0].value;
    if (t >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1].value;
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      if (t >= a.time && t <= b.time) {
        if (b.time === a.time) return b.value;
        const frac = (t - a.time) / (b.time - a.time);
        return a.value + frac * (b.value - a.value);
      }
    }
    return item.audio.gainDb.default;
  };

  let peak = Math.max(sampleAt(relStart), sampleAt(relEnd));
  for (const kf of sorted) {
    if (kf.time >= relStart && kf.time <= relEnd) {
      peak = Math.max(peak, kf.value);
    }
  }
  return peak;
}

export function lintTimeline(doc: LumierTimelineDocument): LintReport {
  const findings: TimelineFinding[] = [];
  const timebase = doc.sequence.settings.timebase || 1_000_000;
  const seqWidth = doc.sequence.settings.width;
  const seqHeight = doc.sequence.settings.height;
  const seqDuration = doc.sequence.settings.duration;

  const allItems = Object.values(doc.items);
  const videoItems = allItems.filter((i): i is VideoTimelineItem => i.type === 'video');
  const audioItems = allItems.filter((i): i is AudioTimelineItem => i.type === 'audio');
  const textItems = allItems.filter((i): i is TextTimelineItem => i.type === 'text');
  const transitions = doc.transitions ?? [];

  let findingCounter = 0;
  const pushFinding = (f: Omit<TimelineFinding, 'id'>) => {
    findingCounter += 1;
    findings.push({
      id: `${f.ruleId.toLowerCase()}-${findingCounter}`,
      ...f,
    });
  };

  // Rule 1: TRANSITION_HANDLE_UNDERFLOW
  for (const tr of transitions) {
    const fromItem = doc.items[tr.fromItemId];
    const toItem = doc.items[tr.toItemId];
    if (!fromItem || !toItem || !isMediaItem(fromItem) || !isMediaItem(toItem)) {
      continue;
    }

    const { needTail, needHead } = getTransitionHandleNeeds(tr);
    const availHead = toItem.sourceIn;
    const availTail =
      typeof fromItem.editor?.sourceDur === 'number'
        ? Math.round(fromItem.editor.sourceDur * timebase) -
          (fromItem.sourceIn + fromItem.sourceDuration)
        : Infinity;

    const headShort = availHead < needHead;
    const tailShort = availTail < needTail;

    if (headShort || tailShort) {
      const parts: string[] = [];
      if (tailShort) {
        parts.push(
          `${fromItem.id} tail handle ${formatMicroseconds(Math.max(0, availTail))} < ${formatMicroseconds(needTail)}`,
        );
      }
      if (headShort) {
        parts.push(
          `${toItem.id} head handle ${formatMicroseconds(Math.max(0, availHead))} < ${formatMicroseconds(needHead)}`,
        );
      }

      pushFinding({
        ruleId: 'TRANSITION_HANDLE_UNDERFLOW',
        severity: 'error',
        title: `Transition handle underflow on ${tr.type} (${tr.id})`,
        summary: `${parts.join('; ')} at ${formatTimecode(tr.cutTime)}.`,
        technicalDetail: `A ${formatMicroseconds(tr.duration)} ${tr.alignment}-aligned ${tr.type} requires ${formatMicroseconds(needTail)} tail media after ${fromItem.id} out-point and ${formatMicroseconds(needHead)} head media before ${toItem.id} in-point. Insufficient handles cause frozen/repeated frames during export.`,
        trackId: tr.trackId,
        itemIds: [fromItem.id, toItem.id],
        transitionId: tr.id,
        timeUs: tr.cutTime,
        spanEndUs: tr.cutTime + needHead,
        autoFixable: true,
        suggestedFix:
          'Advance incoming clip sourceIn into spare media (or ripple-trim both clips) to establish clean pre/post-roll handles.',
        observedInLumier: true,
      });
    }
  }

  // Rule 2: AUDIO_STEP_DUCK_CLIFF
  for (const track of Object.values(doc.tracks)) {
    if (track.type !== 'audio' || !track.enabled || track.muted) continue;
    const trackAudio = audioItems
      .filter((item) => item.trackId === track.id && item.enabled)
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
      if (hasBoundaryGainRamp(a, b)) continue;

      pushFinding({
        ruleId: 'AUDIO_STEP_DUCK_CLIFF',
        severity: 'error',
        title: `Abrupt audio step-duck cliff on ${track.id} (${a.audio.gainDb.default} dB → ${b.audio.gainDb.default} dB)`,
        summary: `Split clips ${a.id} and ${b.id} jump ${gainDelta.toFixed(1)} dB in a single sample at ${formatTimecode(b.timelineStart)} with 0ms fades and 0 gain keyframes.`,
        technicalDetail: `Contiguous segments of asset ${a.assetId} on track ${track.id} change gain from ${a.audio.gainDb.default} dB to ${b.audio.gainDb.default} dB with fadeOut=${a.audio.fadeOut}µs, fadeIn=${b.audio.fadeIn}µs, and no gainDb keyframe ramp—producing an audible click/step drop.`,
        trackId: track.id,
        itemIds: [a.id, b.id],
        timeUs: b.timelineStart,
        spanEndUs: b.timelineStart + 400_000,
        autoFixable: true,
        suggestedFix: `Merge ${a.id} and ${b.id} back into one continuous audio clip with a 400ms linear gainDb keyframe ramp across ${formatTimecode(b.timelineStart)}.`,
        observedInLumier: true,
      });
    }
  }

  // Rule 3: SAFE_ZONE_CAPTION_COLLISION
  if (seqHeight > seqWidth) {
    for (const item of textItems) {
      if (!item.enabled || !isTrackVisible(doc, item.trackId)) continue;
      const y = item.transform.position.y.default;
      const x = item.transform.position.x.default;
      const yRatio = y / seqHeight;
      const xRatio = x / seqWidth;

      const hitsBottom = yRatio > SAFE_ZONE_BOTTOM_RATIO;
      const hitsTop = yRatio < SAFE_ZONE_TOP_RATIO;
      const hitsSide = xRatio < SAFE_ZONE_LEFT_RATIO || xRatio > SAFE_ZONE_RIGHT_RATIO;

      if (hitsBottom || hitsTop || hitsSide) {
        const pctY = (yRatio * 100).toFixed(1);
        const zoneDesc = hitsBottom
          ? `bottom 22% social UI overlay zone (y = ${y}px / ${pctY}% > 78%)`
          : hitsTop
            ? `top 12% status/header zone (y = ${y}px / ${pctY}% < 12%)`
            : `horizontal edge margin (x = ${x}px / ${(xRatio * 100).toFixed(1)}%)`;

        pushFinding({
          ruleId: 'SAFE_ZONE_CAPTION_COLLISION',
          severity: 'error',
          title: `9:16 safe-zone caption collision ("${item.name}")`,
          summary: `Caption ${item.id} sits inside the ${zoneDesc}.`,
          technicalDetail: `On ${seqWidth}×${seqHeight} vertical video, TikTok/Reels/Shorts chrome obscures the bottom 22% (y > ${Math.round(seqHeight * SAFE_ZONE_BOTTOM_RATIO)}px) and top 12% (y < ${Math.round(seqHeight * SAFE_ZONE_TOP_RATIO)}px).`,
          trackId: item.trackId,
          itemIds: [item.id],
          timeUs: item.timelineStart,
          spanEndUs: item.timelineStart + item.timelineDuration,
          autoFixable: true,
          suggestedFix: hitsBottom
            ? `Lift ${item.id} transform.position.y to ${Math.round(seqHeight * 0.72)}px (72% height).`
            : hitsTop
              ? `Lower ${item.id} transform.position.y to ${Math.round(seqHeight * 0.16)}px (16% height).`
              : `Center ${item.id} transform.position.x within the horizontal safe zone.`,
          observedInLumier: true,
        });
      }
    }
  }

  // Rule 4: DISSOLVE_AUDIO_HARD_CUT
  for (const tr of transitions) {
    const fromItem = doc.items[tr.fromItemId];
    const toItem = doc.items[tr.toItemId];
    if (!fromItem || !toItem || fromItem.type !== 'video' || toItem.type !== 'video') {
      continue;
    }

    const hardOutgoing = audioItems.filter(
      (a) =>
        a.enabled &&
        isTrackAudible(doc, a.trackId) &&
        a.assetId === fromItem.assetId &&
        Math.abs(a.timelineStart + a.timelineDuration - tr.cutTime) <= CONTIGUOUS_TOLERANCE_US &&
        a.audio.fadeOut === 0,
    );

    const hardIncoming = audioItems.filter(
      (a) =>
        a.enabled &&
        isTrackAudible(doc, a.trackId) &&
        a.assetId === toItem.assetId &&
        Math.abs(a.timelineStart - tr.cutTime) <= CONTIGUOUS_TOLERANCE_US &&
        a.audio.fadeIn === 0,
    );

    if (hardOutgoing.length > 0 || hardIncoming.length > 0) {
      const affected = [...hardOutgoing, ...hardIncoming];
      const details: string[] = [];
      for (const outClip of hardOutgoing) {
        details.push(`${outClip.id} (${outClip.trackId}) ends hard with fadeOut=0ms`);
      }
      for (const inClip of hardIncoming) {
        details.push(`${inClip.id} (${inClip.trackId}) starts hard with fadeIn=0ms`);
      }

      pushFinding({
        ruleId: 'DISSOLVE_AUDIO_HARD_CUT',
        severity: 'warning',
        title: `Hard audio splice across visual ${tr.type} at ${formatTimecode(tr.cutTime)}`,
        summary: `${details.join('; ')} while video dissolves over ${formatMicroseconds(tr.duration)}.`,
        technicalDetail: `Video items ${fromItem.id} → ${toItem.id} blend smoothly via ${tr.type} (${tr.id}), but paired audio edges have zero crossfade/micro-fade at ${formatTimecode(tr.cutTime)}, causing an abrupt ambient pop.`,
        trackId: affected[0].trackId,
        itemIds: affected.map((a) => a.id),
        transitionId: tr.id,
        timeUs: tr.cutTime,
        spanEndUs: tr.cutTime + Math.round(tr.duration / 2),
        autoFixable: true,
        suggestedFix:
          'Apply 150ms micro-fades (fadeOut/fadeIn) on hard audio boundaries aligned with the video dissolve.',
        observedInLumier: true,
      });
    }
  }

  // Rule 5: UNLINKED_AV_SYNC_HAZARD
  let unlinkedAvPairs = 0;
  const sortedVideos = [...videoItems].sort((a, b) => a.timelineStart - b.timelineStart);
  const sortedAudios = [...audioItems].sort((a, b) => a.timelineStart - b.timelineStart);

  for (const v of sortedVideos) {
    if (!v.enabled) continue;
    for (const a of sortedAudios) {
      if (!a.enabled) continue;
      if (v.assetId !== a.assetId) continue;
      if (Math.abs(v.timelineStart - a.timelineStart) > SYNC_PAIR_TOLERANCE_US) continue;

      const isLinked =
        Boolean(v.linkedGroupId) &&
        Boolean(a.linkedGroupId) &&
        v.linkedGroupId === a.linkedGroupId;

      if (!isLinked) {
        unlinkedAvPairs += 1;
        pushFinding({
          ruleId: 'UNLINKED_AV_SYNC_HAZARD',
          severity: 'warning',
          title: `Unlinked A/V sync pair (${v.id} / ${a.id})`,
          summary: `Video ${v.id} (${v.trackId}) and audio ${a.id} (${a.trackId}) share asset ${v.assetId.slice(0, 8)}… at ${formatTimecode(v.timelineStart)} without a shared linkedGroupId.`,
          technicalDetail: `v.linkedGroupId=${v.linkedGroupId ?? 'undefined'}, a.linkedGroupId=${a.linkedGroupId ?? 'undefined'}. Subsequent drags or ripple edits on ${v.trackId} will silently drift ${a.id} out of sync.`,
          trackId: v.trackId,
          itemIds: [v.id, a.id],
          timeUs: v.timelineStart,
          spanEndUs: Math.max(
            v.timelineStart + v.timelineDuration,
            a.timelineStart + a.timelineDuration,
          ),
          autoFixable: true,
          suggestedFix: `Restore a shared linkedGroupId across ${v.id} and ${a.id} so L-cuts and clip edits preserve sync.`,
          observedInLumier: true,
        });
      }
    }
  }

  // Rule 6: CAPTION_TRANSITION_BLEED
  for (const tr of transitions) {
    const trTrack = doc.tracks[tr.trackId];
    if (trTrack && trTrack.type !== 'video') continue;
    const { startUs: winStart, endUs: winEnd } = getTransitionWindow(tr);

    for (const item of textItems) {
      if (!item.enabled || !isTrackVisible(doc, item.trackId)) continue;
      const tStart = item.timelineStart;
      const tEnd = item.timelineStart + item.timelineDuration;

      if (tStart < winEnd && tEnd > winStart) {
        const overlapStart = Math.max(tStart, winStart);
        const overlapEnd = Math.min(tEnd, winEnd);
        pushFinding({
          ruleId: 'CAPTION_TRANSITION_BLEED',
          severity: 'warning',
          title: `Caption bleeds into ${tr.type} window ("${item.name}")`,
          summary: `Caption ${item.id} (${formatTimecode(tStart)}–${formatTimecode(tEnd)}) overlaps transition ${tr.id} (${formatTimecode(winStart)}–${formatTimecode(winEnd)}) by ${formatMicroseconds(overlapEnd - overlapStart)}.`,
          technicalDetail: `Text overlay ${item.id} remains visible across the ${tr.type} cut zone on ${tr.trackId}, causing ghosted lettering over blended frames.`,
          trackId: item.trackId,
          itemIds: [item.id],
          transitionId: tr.id,
          timeUs: overlapStart,
          spanEndUs: overlapEnd,
          autoFixable: true,
          suggestedFix: `Trim ${item.id} to clear the dissolve window with a 100ms safety margin.`,
          observedInLumier: false,
        });
      }
    }
  }

  // Rule 7: SEQUENCE_BOUNDS_DRIFT
  const maxItemEnd = allItems.reduce(
    (max, item) => Math.max(max, item.timelineStart + item.timelineDuration),
    0,
  );
  if (Math.abs(seqDuration - maxItemEnd) > BOUNDS_TOLERANCE_US) {
    pushFinding({
      ruleId: 'SEQUENCE_BOUNDS_DRIFT',
      severity: 'error',
      title: `Sequence duration drift (${formatMicroseconds(seqDuration)} vs ${formatMicroseconds(maxItemEnd)} content)`,
      summary: `sequence.settings.duration is ${formatMicroseconds(seqDuration)} while actual furthest item ends at ${formatMicroseconds(maxItemEnd)}.`,
      technicalDetail: `A ${formatMicroseconds(Math.abs(seqDuration - maxItemEnd))} discrepancy causes either trailing black frames on export or truncated tail playback.`,
      itemIds: [],
      timeUs: Math.min(seqDuration, maxItemEnd),
      spanEndUs: Math.max(seqDuration, maxItemEnd),
      autoFixable: true,
      suggestedFix: `Sync sequence.settings.duration to ${formatMicroseconds(maxItemEnd)} (${maxItemEnd}µs).`,
      observedInLumier: false,
    });
  }

  for (const track of Object.values(doc.tracks)) {
    const danglingIds = track.itemIds.filter((id) => !doc.items[id]);
    if (danglingIds.length > 0) {
      pushFinding({
        ruleId: 'SEQUENCE_BOUNDS_DRIFT',
        severity: 'error',
        title: `Dangling item references on track ${track.id}`,
        summary: `Track ${track.id}.itemIds references missing item(s): ${danglingIds.join(', ')}.`,
        technicalDetail: `Stale track itemIds pointers desynchronize Lumier's track index from doc.items and can crash timeline renderers.`,
        trackId: track.id,
        itemIds: danglingIds,
        timeUs: 0,
        autoFixable: true,
        suggestedFix: `Prune missing IDs (${danglingIds.join(', ')}) from tracks.${track.id}.itemIds.`,
        observedInLumier: false,
      });
    }
  }

  for (const item of allItems) {
    const track = doc.tracks[item.trackId];
    if (!track) {
      pushFinding({
        ruleId: 'SEQUENCE_BOUNDS_DRIFT',
        severity: 'error',
        title: `Orphan item references missing track (${item.id} → ${item.trackId})`,
        summary: `Item ${item.id} points to trackId "${item.trackId}" which does not exist in doc.tracks.`,
        technicalDetail: `Every item.trackId must resolve to an existing track entry in doc.tracks.`,
        itemIds: [item.id],
        timeUs: item.timelineStart,
        autoFixable: true,
        suggestedFix: `Reassign ${item.id} to a valid track of matching type or recreate track ${item.trackId}.`,
        observedInLumier: false,
      });
    } else if (!track.itemIds.includes(item.id)) {
      pushFinding({
        ruleId: 'SEQUENCE_BOUNDS_DRIFT',
        severity: 'error',
        title: `Unindexed item ${item.id} missing from ${track.id}.itemIds`,
        summary: `Item ${item.id} declares trackId "${track.id}" but is absent from tracks.${track.id}.itemIds.`,
        technicalDetail: `Track membership arrays must mirror item.trackId links for deterministic timeline rendering.`,
        trackId: track.id,
        itemIds: [item.id],
        timeUs: item.timelineStart,
        autoFixable: true,
        suggestedFix: `Insert ${item.id} into tracks.${track.id}.itemIds in chronological order.`,
        observedInLumier: false,
      });
    }
  }

  // Rule 8: AUDIO_HEADROOM_CLASH
  const audibleAudio = audioItems
    .filter((a) => a.enabled && isTrackAudible(doc, a.trackId))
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
      const overlapUs = ovEnd - ovStart;
      if (overlapUs < timebase) continue;

      const gainA = getEffectiveGainDuringOverlap(a, ovStart, ovEnd);
      const gainB = getEffectiveGainDuringOverlap(b, ovStart, ovEnd);
      const maxGain = Math.max(gainA, gainB);
      const minGain = Math.min(gainA, gainB);
      const combinedRmsDb =
        10 * Math.log10(Math.pow(10, gainA / 10) + Math.pow(10, gainB / 10));

      const isClash =
        (maxGain >= -3 && minGain >= -8) || (minGain >= -10 && combinedRmsDb > -3);

      if (isClash) {
        pushFinding({
          ruleId: 'AUDIO_HEADROOM_CLASH',
          severity: 'warning',
          title: `Audio headroom clash between ${a.trackId} (${gainA.toFixed(1)} dB) & ${b.trackId} (${gainB.toFixed(1)} dB)`,
          summary: `${a.id} and ${b.id} overlap for ${formatMicroseconds(overlapUs)} at ${formatTimecode(ovStart)} with combined un-ducked level ${combinedRmsDb >= 0 ? '+' : ''}${combinedRmsDb.toFixed(1)} dB.`,
          technicalDetail: `Concurrent tracks ${a.trackId} (${gainA.toFixed(1)} dB) and ${b.trackId} (${gainB.toFixed(1)} dB) compete above -3 dB combined RMS headroom without attenuation or ducking.`,
          trackId: a.trackId,
          itemIds: [a.id, b.id],
          timeUs: ovStart,
          spanEndUs: ovEnd,
          autoFixable: true,
          suggestedFix: `Attenuate competing embedded clip audio to -12 dB so music and ambience sit cleanly below -3 dB combined headroom.`,
          observedInLumier: true,
        });
      }
    }
  }

  // Rule 9: SOURCE_TRIM_OVERFLOW
  for (const item of allItems) {
    if (!isMediaItem(item)) continue;
    const sourceDurSec = item.editor?.sourceDur;
    const maxSourceUs =
      typeof sourceDurSec === 'number' ? Math.round(sourceDurSec * timebase) : Infinity;

    const negSourceIn = item.sourceIn < 0;
    const pastSourceEnd =
      Number.isFinite(maxSourceUs) &&
      item.sourceIn + item.sourceDuration > maxSourceUs + OVERFLOW_TOLERANCE_US;

    if (negSourceIn || pastSourceEnd) {
      const detailParts: string[] = [];
      if (negSourceIn) {
        detailParts.push(`sourceIn=${formatMicroseconds(item.sourceIn)} < 0`);
      }
      if (pastSourceEnd) {
        detailParts.push(
          `sourceIn + sourceDuration (${formatMicroseconds(item.sourceIn + item.sourceDuration)}) > sourceDur (${formatMicroseconds(maxSourceUs)})`,
        );
      }

      pushFinding({
        ruleId: 'SOURCE_TRIM_OVERFLOW',
        severity: 'error',
        title: `Source media trim overflow on ${item.id} ("${item.name}")`,
        summary: `${detailParts.join('; ')} on track ${item.trackId}.`,
        technicalDetail: `Requested source range [${formatMicroseconds(item.sourceIn)}, ${formatMicroseconds(item.sourceIn + item.sourceDuration)}] exceeds underlying asset bounds [0, ${Number.isFinite(maxSourceUs) ? formatMicroseconds(maxSourceUs) : '∞'}].`,
        trackId: item.trackId,
        itemIds: [item.id],
        timeUs: item.timelineStart,
        spanEndUs: item.timelineStart + item.timelineDuration,
        autoFixable: true,
        suggestedFix: `Clamp ${item.id} sourceIn ≥ 0 and sourceDuration/timelineDuration within ${Number.isFinite(maxSourceUs) ? formatMicroseconds(maxSourceUs) : 'source bounds'}.`,
        observedInLumier: false,
      });
    }
  }

  // Rule 10: PLAYER_DURATION_TRUNCATION
  if (seqDuration % timebase !== 0) {
    const wholeSec = Math.floor(seqDuration / timebase);
    const hiddenMs = Math.round((seqDuration % timebase) / 1000);
    const flooredTc = `${String(Math.floor(wholeSec / 60)).padStart(2, '0')}:${String(wholeSec % 60).padStart(2, '0')}`;

    pushFinding({
      ruleId: 'PLAYER_DURATION_TRUNCATION',
      severity: 'info',
      title: `Lumier player truncates sub-second duration (${formatTimecode(seqDuration)} → ${flooredTc})`,
      summary: `Sequence duration is ${formatMicroseconds(seqDuration)}, but Lumier's player & Export modal floor to whole seconds (${flooredTc}), hiding ${hiddenMs}ms.`,
      technicalDetail: `sequence.settings.duration=${seqDuration}µs is not an integer multiple of timebase=${timebase}µs. UI displays Math.floor(duration / timebase) = ${wholeSec}s, concealing the final ${hiddenMs}ms during review.`,
      itemIds: [],
      timeUs: seqDuration,
      autoFixable: false,
      suggestedFix: `Verify final ${hiddenMs}ms in CutGuard or trim/pad to an exact whole second if platform distribution requires integer duration.`,
      observedInLumier: true,
    });
  }

  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.filter((f) => f.severity === 'warning').length;
  const infos = findings.filter((f) => f.severity === 'info').length;
  const score = Math.max(0, Math.min(100, 100 - 22 * errors - 8 * warnings - 2 * infos));

  const triggeredRules = new Set<RuleId>(findings.map((f) => f.ruleId));
  const keyframeCount = allItems.reduce((sum, item) => sum + countItemKeyframes(item), 0);

  return {
    score,
    errors,
    warnings,
    infos,
    passedRules: TOTAL_RULES - triggeredRules.size,
    totalRules: TOTAL_RULES,
    findings,
    metrics: {
      durationUs: seqDuration,
      trackCount: Object.keys(doc.tracks).length,
      itemCount: allItems.length,
      transitionCount: transitions.length,
      unlinkedAvPairs,
      keyframeCount,
    },
  };
}
