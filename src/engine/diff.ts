import { formatMicroseconds, formatTimecode } from './linter';
import type {
  ItemDelta,
  LumierTimelineDocument,
  RevisionDiff,
  TimelineItem,
  TimelineTransition,
  TransitionDelta,
} from './types';

function formatTransitionSummary(tr: TimelineTransition): string {
  return `${tr.type} (${formatMicroseconds(tr.duration)}, ${tr.alignment}) at ${formatTimecode(tr.cutTime)} [${tr.fromItemId} → ${tr.toItemId}]`;
}

function compareItems(
  before: TimelineItem,
  after: TimelineItem,
): {
  changes: Array<{ field: string; before: string; after: string }>;
  moved: boolean;
  trimmed: boolean;
  unlinked: boolean;
  audioChanged: boolean;
  textChanged: boolean;
} {
  const changes: Array<{ field: string; before: string; after: string }> = [];
  let moved = false;
  let trimmed = false;
  let unlinked = false;
  let audioChanged = false;
  let textChanged = false;

  if (before.trackId !== after.trackId) {
    changes.push({ field: 'trackId', before: before.trackId, after: after.trackId });
    moved = true;
  }
  if (before.timelineStart !== after.timelineStart) {
    changes.push({
      field: 'timelineStart',
      before: formatTimecode(before.timelineStart),
      after: formatTimecode(after.timelineStart),
    });
    moved = true;
  }
  if (before.timelineDuration !== after.timelineDuration) {
    changes.push({
      field: 'timelineDuration',
      before: formatMicroseconds(before.timelineDuration),
      after: formatMicroseconds(after.timelineDuration),
    });
    trimmed = true;
  }
  if (before.enabled !== after.enabled) {
    changes.push({
      field: 'enabled',
      before: String(before.enabled),
      after: String(after.enabled),
    });
  }
  if ((before.linkedGroupId ?? '') !== (after.linkedGroupId ?? '')) {
    changes.push({
      field: 'linkedGroupId',
      before: before.linkedGroupId ?? 'none',
      after: after.linkedGroupId ?? 'none',
    });
    if (before.linkedGroupId && !after.linkedGroupId) {
      unlinked = true;
    }
  }

  if (
    (before.type === 'video' || before.type === 'audio') &&
    (after.type === 'video' || after.type === 'audio')
  ) {
    if (before.sourceIn !== after.sourceIn) {
      changes.push({
        field: 'sourceIn',
        before: formatMicroseconds(before.sourceIn),
        after: formatMicroseconds(after.sourceIn),
      });
      trimmed = true;
    }
    if (before.sourceDuration !== after.sourceDuration) {
      changes.push({
        field: 'sourceDuration',
        before: formatMicroseconds(before.sourceDuration),
        after: formatMicroseconds(after.sourceDuration),
      });
      trimmed = true;
    }
  }

  if (before.type === 'video' && after.type === 'video') {
    const bFadeIn = before.fadeIn ?? 0;
    const aFadeIn = after.fadeIn ?? 0;
    if (bFadeIn !== aFadeIn) {
      changes.push({
        field: 'fadeIn',
        before: formatMicroseconds(bFadeIn),
        after: formatMicroseconds(aFadeIn),
      });
    }
    const bFadeOut = before.fadeOut ?? 0;
    const aFadeOut = after.fadeOut ?? 0;
    if (bFadeOut !== aFadeOut) {
      changes.push({
        field: 'fadeOut',
        before: formatMicroseconds(bFadeOut),
        after: formatMicroseconds(aFadeOut),
      });
    }
    if (before.transform.position.y.default !== after.transform.position.y.default) {
      changes.push({
        field: 'transform.position.y',
        before: `${before.transform.position.y.default}px`,
        after: `${after.transform.position.y.default}px`,
      });
    }
  }

  if (before.type === 'audio' && after.type === 'audio') {
    if (before.audio.gainDb.default !== after.audio.gainDb.default) {
      changes.push({
        field: 'audio.gainDb',
        before: `${before.audio.gainDb.default} dB`,
        after: `${after.audio.gainDb.default} dB`,
      });
      audioChanged = true;
    }
    if (before.audio.gainDb.keyframes.length !== after.audio.gainDb.keyframes.length) {
      changes.push({
        field: 'audio.gainDb.keyframes',
        before: `${before.audio.gainDb.keyframes.length} kf`,
        after: `${after.audio.gainDb.keyframes.length} kf`,
      });
      audioChanged = true;
    }
    if (before.audio.fadeIn !== after.audio.fadeIn) {
      changes.push({
        field: 'audio.fadeIn',
        before: formatMicroseconds(before.audio.fadeIn),
        after: formatMicroseconds(after.audio.fadeIn),
      });
      audioChanged = true;
    }
    if (before.audio.fadeOut !== after.audio.fadeOut) {
      changes.push({
        field: 'audio.fadeOut',
        before: formatMicroseconds(before.audio.fadeOut),
        after: formatMicroseconds(after.audio.fadeOut),
      });
      audioChanged = true;
    }
  }

  if (before.type === 'text' && after.type === 'text') {
    if (before.transform.position.y.default !== after.transform.position.y.default) {
      changes.push({
        field: 'transform.position.y',
        before: `${before.transform.position.y.default}px`,
        after: `${after.transform.position.y.default}px`,
      });
      textChanged = true;
    }
    if (before.transform.position.x.default !== after.transform.position.x.default) {
      changes.push({
        field: 'transform.position.x',
        before: `${before.transform.position.x.default}px`,
        after: `${after.transform.position.x.default}px`,
      });
      textChanged = true;
    }
    if (before.text.content !== after.text.content) {
      changes.push({
        field: 'text.content',
        before: JSON.stringify(before.text.content),
        after: JSON.stringify(after.text.content),
      });
      textChanged = true;
    }
  }

  return { changes, moved, trimmed, unlinked, audioChanged, textChanged };
}

export function diffRevisions(
  fromDoc: LumierTimelineDocument,
  toDoc: LumierTimelineDocument,
  fromLabel: string,
  toLabel: string,
): RevisionDiff {
  const fromTrackIds = new Set(Object.keys(fromDoc.tracks));
  const toTrackIds = new Set(Object.keys(toDoc.tracks));

  const tracksAdded = [...toTrackIds].filter((id) => !fromTrackIds.has(id)).sort();
  const tracksRemoved = [...fromTrackIds].filter((id) => !toTrackIds.has(id)).sort();

  const itemDeltas: ItemDelta[] = [];
  const allItemIds = new Set([
    ...Object.keys(fromDoc.items),
    ...Object.keys(toDoc.items),
  ]);

  const stats = {
    added: 0,
    removed: 0,
    modified: 0,
    moved: 0,
    trimmed: 0,
    unlinked: 0,
    audioChanged: 0,
    textChanged: 0,
  };

  for (const itemId of [...allItemIds].sort()) {
    const before = fromDoc.items[itemId];
    const after = toDoc.items[itemId];

    if (!before && after) {
      stats.added += 1;
      itemDeltas.push({
        itemId,
        name: after.name,
        trackId: after.trackId,
        type: after.type,
        kind: 'added',
        changes: [
          {
            field: 'span',
            before: '—',
            after: `${after.trackId} @ ${formatTimecode(after.timelineStart)} (${formatMicroseconds(after.timelineDuration)})`,
          },
        ],
      });
      continue;
    }

    if (before && !after) {
      stats.removed += 1;
      itemDeltas.push({
        itemId,
        name: before.name,
        trackId: before.trackId,
        type: before.type,
        kind: 'removed',
        changes: [
          {
            field: 'span',
            before: `${before.trackId} @ ${formatTimecode(before.timelineStart)} (${formatMicroseconds(before.timelineDuration)})`,
            after: 'removed',
          },
        ],
      });
      continue;
    }

    if (before && after) {
      const cmp = compareItems(before, after);
      if (cmp.changes.length > 0) {
        stats.modified += 1;
        if (cmp.moved) stats.moved += 1;
        if (cmp.trimmed) stats.trimmed += 1;
        if (cmp.unlinked) stats.unlinked += 1;
        if (cmp.audioChanged) stats.audioChanged += 1;
        if (cmp.textChanged) stats.textChanged += 1;

        itemDeltas.push({
          itemId,
          name: after.name,
          trackId: after.trackId,
          type: after.type,
          kind: 'modified',
          changes: cmp.changes,
        });
      }
    }
  }

  const transitionDeltas: TransitionDelta[] = [];
  const fromTrMap = new Map((fromDoc.transitions ?? []).map((t) => [t.id, t]));
  const toTrMap = new Map((toDoc.transitions ?? []).map((t) => [t.id, t]));
  const allTrIds = new Set([...fromTrMap.keys(), ...toTrMap.keys()]);

  for (const trId of [...allTrIds].sort()) {
    const before = fromTrMap.get(trId);
    const after = toTrMap.get(trId);

    if (!before && after) {
      transitionDeltas.push({
        transitionId: trId,
        kind: 'added',
        detail: formatTransitionSummary(after),
      });
    } else if (before && !after) {
      transitionDeltas.push({
        transitionId: trId,
        kind: 'removed',
        detail: formatTransitionSummary(before),
      });
    } else if (before && after) {
      const diffs: string[] = [];
      if (before.type !== after.type) diffs.push(`type ${before.type} → ${after.type}`);
      if (before.cutTime !== after.cutTime) {
        diffs.push(
          `cutTime ${formatTimecode(before.cutTime)} → ${formatTimecode(after.cutTime)}`,
        );
      }
      if (before.duration !== after.duration) {
        diffs.push(
          `duration ${formatMicroseconds(before.duration)} → ${formatMicroseconds(after.duration)}`,
        );
      }
      if (before.alignment !== after.alignment) {
        diffs.push(`alignment ${before.alignment} → ${after.alignment}`);
      }
      if (before.fromItemId !== after.fromItemId || before.toItemId !== after.toItemId) {
        diffs.push(
          `clips ${before.fromItemId}→${before.toItemId} changed to ${after.fromItemId}→${after.toItemId}`,
        );
      }

      if (diffs.length > 0) {
        transitionDeltas.push({
          transitionId: trId,
          kind: 'modified',
          detail: diffs.join('; '),
        });
      }
    }
  }

  return {
    fromLabel,
    toLabel,
    durationDeltaUs: toDoc.sequence.settings.duration - fromDoc.sequence.settings.duration,
    tracksAdded,
    tracksRemoved,
    itemDeltas,
    transitionDeltas,
    stats,
  };
}
