import React, { useEffect, useMemo, useRef } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Film,
  Info,
  Link2,
  Music,
  Pause,
  Play,
  SkipBack,
  Type,
  Unlink,
  Volume2,
} from 'lucide-react';
import {
  formatTimecode,
  type AudioTimelineItem,
  type LintReport,
  type LumierTimelineDocument,
  type TextTimelineItem,
  type TimelineFinding,
  type TimelineItem,
  type VideoTimelineItem,
} from '../engine';

export interface TimelineCanvasProps {
  doc: LumierTimelineDocument;
  report: LintReport;
  playheadUs: number;
  isPlaying: boolean;
  selectedFindingId: string | null;
  selectedItemId: string | null;
  onPlayheadChange: (us: number) => void;
  onTogglePlay: () => void;
  onSelectFinding: (finding: TimelineFinding) => void;
  onSelectItem: (itemId: string) => void;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function formatSecondsShort(us: number): string {
  return `${(us / 1_000_000).toFixed(2)}s`;
}

function formatFlooredPlayerTime(us: number): string {
  const totalSec = Math.floor(Math.max(0, us) / 1_000_000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function buildWaveformBars(seedKey: string, count: number): number[] {
  let state = hashSeed(seedKey) || 1;
  const bars: number[] = [];
  for (let i = 0; i < count; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const r = (state & 0xffff) / 0xffff;
    const envelope = 0.45 + 0.55 * Math.sin(((i + 0.5) / count) * Math.PI);
    bars.push(clamp(0.18 + r * 0.72 * envelope, 0.16, 0.94));
  }
  return bars;
}

/** Map gain dB (-24 dB .. +6 dB) into SVG Y coordinate [92 .. 12] */
function dbToSvgY(db: number): number {
  const clamped = clamp(db, -24, 6);
  const norm = (clamped - -24) / 30; // 0 at -24 dB, 1 at +6 dB
  return 92 - norm * 80;
}

interface GainEnvelopeGeometry {
  linePoints: string;
  areaPoints: string;
  keyframeDots: Array<{ x: number; y: number; db: number; timeUs: number }>;
  hasKeyframes: boolean;
  startDb: number;
  endDb: number;
}

function buildAudioGainGeometry(item: AudioTimelineItem): GainEnvelopeGeometry {
  const dur = Math.max(item.timelineDuration, 1);
  const rawKfs = item.audio.gainDb.keyframes ?? [];
  const sorted = [...rawKfs].sort((a, b) => a.time - b.time);

  if (sorted.length === 0) {
    const db = item.audio.gainDb.default;
    const y = dbToSvgY(db);
    return {
      linePoints: `0,${y.toFixed(1)} 100,${y.toFixed(1)}`,
      areaPoints: `0,100 0,${y.toFixed(1)} 100,${y.toFixed(1)} 100,100`,
      keyframeDots: [],
      hasKeyframes: false,
      startDb: db,
      endDb: db,
    };
  }

  const pts: Array<{ x: number; y: number }> = [];
  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  if (first.time > 0) {
    pts.push({ x: 0, y: dbToSvgY(first.value) });
  }
  const dots: Array<{ x: number; y: number; db: number; timeUs: number }> = [];
  for (const kf of sorted) {
    const x = clamp((kf.time / dur) * 100, 0, 100);
    const y = dbToSvgY(kf.value);
    pts.push({ x, y });
    dots.push({ x, y, db: kf.value, timeUs: kf.time });
  }
  if (last.time < dur) {
    pts.push({ x: 100, y: dbToSvgY(last.value) });
  }

  const linePoints = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPoints = `0,100 ${linePoints} 100,100`;

  return {
    linePoints,
    areaPoints,
    keyframeDots: dots,
    hasKeyframes: true,
    startDb: first.value,
    endDb: last.value,
  };
}

function getEffectiveDurationUs(doc: LumierTimelineDocument): number {
  let maxEnd = doc.sequence.settings.duration;
  for (const item of Object.values(doc.items)) {
    const end = item.timelineStart + item.timelineDuration;
    if (end > maxEnd) maxEnd = end;
  }
  return Math.max(maxEnd, 1_000_000);
}

function getTrackMeta(
  trackId: string,
  trackType: 'video' | 'audio',
  isFx?: boolean
): { icon: React.ReactNode; role: string } {
  if (isFx || trackId.startsWith('F')) {
    return { icon: <Type size={13} color="#a78bfa" />, role: 'Text / FX' };
  }
  if (trackType === 'video' || trackId.startsWith('V')) {
    return { icon: <Film size={13} color="#f59e0b" />, role: 'Video' };
  }
  if (trackId === 'A2') {
    return { icon: <Music size={13} color="#34d399" />, role: 'Music' };
  }
  return { icon: <Volume2 size={13} color="#34d399" />, role: 'Audio' };
}

export const TimelineCanvas: React.FC<TimelineCanvasProps> = ({
  doc,
  report,
  playheadUs,
  isPlaying,
  selectedFindingId,
  selectedItemId,
  onPlayheadChange,
  onTogglePlay,
  onSelectFinding,
  onSelectItem,
}) => {
  const lanesRef = useRef<HTMLDivElement | null>(null);
  const scrubbingRef = useRef<boolean>(false);
  const playheadRef = useRef<number>(playheadUs);
  playheadRef.current = playheadUs;

  const totalDurationUs = useMemo(() => getEffectiveDurationUs(doc), [doc]);
  const seqDurationUs = doc.sequence.settings.duration;
  const hasSubsecondTruncation = seqDurationUs % 1_000_000 !== 0;

  // Smooth requestAnimationFrame preview playback looping cleanly across the cut
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dtMs = Math.min(now - lastTs, 100);
      lastTs = now;
      const nextUs = playheadRef.current + dtMs * 1000;
      const wrapped = nextUs >= totalDurationUs ? nextUs % totalDurationUs : nextUs;
      playheadRef.current = wrapped;
      onPlayheadChange(Math.round(wrapped));
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDurationUs, onPlayheadChange]);

  // Index findings by itemId, transitionId, and trackId for quick overlays
  const findingIndex = useMemo(() => {
    const byItem = new Map<string, TimelineFinding[]>();
    const byTransition = new Map<string, TimelineFinding[]>();
    const stepCliffsByTrack = new Map<string, TimelineFinding[]>();
    const unlinkedItems = new Set<string>();
    const underflowToItems = new Set<string>();

    for (const f of report.findings) {
      for (const id of f.itemIds) {
        const list = byItem.get(id) ?? [];
        list.push(f);
        byItem.set(id, list);
        if (f.ruleId === 'UNLINKED_AV_SYNC_HAZARD') {
          unlinkedItems.add(id);
        }
        if (f.ruleId === 'TRANSITION_HANDLE_UNDERFLOW') {
          const tr = doc.transitions.find((t) => t.id === f.transitionId);
          if (tr) {
            const needHead =
              tr.alignment === 'center' ? tr.duration / 2 : tr.alignment === 'end' ? tr.duration : 0;
            const toItem = doc.items[tr.toItemId];
            if (toItem && toItem.type === 'video' && toItem.sourceIn < needHead) {
              underflowToItems.add(tr.toItemId);
            }
          } else {
            underflowToItems.add(id);
          }
        }
      }
      if (f.transitionId) {
        const list = byTransition.get(f.transitionId) ?? [];
        list.push(f);
        byTransition.set(f.transitionId, list);
      }
      if (f.ruleId === 'AUDIO_STEP_DUCK_CLIFF' && f.trackId) {
        const list = stepCliffsByTrack.get(f.trackId) ?? [];
        list.push(f);
        stepCliffsByTrack.set(f.trackId, list);
      }
    }
    return { byItem, byTransition, stepCliffsByTrack, unlinkedItems, underflowToItems };
  }, [report.findings]);

  // Set of video clip IDs that act as incoming clip (`toItemId`) for a transition
  const transitionToItemIds = useMemo(() => {
    const set = new Set<string>();
    for (const tr of doc.transitions) {
      set.add(tr.toItemId);
    }
    return set;
  }, [doc.transitions]);

  // Ruler ticks (0.5s for cuts <= 12s, 1.0s up to 24s, 2.0s beyond)
  const rulerTicks = useMemo(() => {
    const stepUs =
      totalDurationUs <= 12_000_000
        ? 500_000
        : totalDurationUs <= 24_000_000
          ? 1_000_000
          : 2_000_000;
    const ticks: Array<{ timeUs: number; pct: number; major: boolean; label: string }> = [];
    for (let t = 0; t <= totalDurationUs; t += stepUs) {
      const pct = (t / totalDurationUs) * 100;
      const major = t % 1_000_000 === 0;
      ticks.push({
        timeUs: t,
        pct,
        major,
        label: major ? `${(t / 1_000_000).toFixed(0)}s` : `${(t / 1_000_000).toFixed(1)}s`,
      });
    }
    return ticks;
  }, [totalDurationUs]);

  const scrubFromClientX = (clientX: number) => {
    const el = lanesRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    onPlayheadChange(Math.round(ratio * totalDurationUs));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Let clicks on clip blocks / diagnostic pins handle their own click first
    if ((e.target as HTMLElement).closest('[data-interactive="true"]')) return;
    scrubbingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    scrubFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!scrubbingRef.current) return;
    scrubbingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const playheadPct = clamp((playheadUs / totalDurationUs) * 100, 0, 100);

  const handleClipClick = (item: TimelineItem) => {
    onSelectItem(item.id);
    const related = findingIndex.byItem.get(item.id);
    if (related && related.length > 0) {
      const sorted = [...related].sort((a, b) => {
        const rank = { error: 0, warning: 1, info: 2 };
        return rank[a.severity] - rank[b.severity];
      });
      onSelectFinding(sorted[0]);
      onPlayheadChange(sorted[0].timeUs);
    } else {
      onPlayheadChange(item.timelineStart);
    }
  };

  const renderVideoClipContent = (item: VideoTimelineItem) => {
    const isTransitionTarget = transitionToItemIds.has(item.id);
    const isUnderflow = findingIndex.underflowToItems.has(item.id);
    const fadeInPct =
      item.fadeIn && item.timelineDuration > 0
        ? clamp((item.fadeIn / item.timelineDuration) * 100, 0, 45)
        : 0;
    const fadeOutPct =
      item.fadeOut && item.timelineDuration > 0
        ? clamp((item.fadeOut / item.timelineDuration) * 100, 0, 45)
        : 0;

    const sourceInClass = isUnderflow
      ? 'err'
      : isTransitionTarget || item.sourceIn > 0
        ? 'ok'
        : 'neutral';

    return (
      <>
        {/* Subtle filmstrip frame ticks */}
        <div
          aria-hidden
          style={{
            position: 'absolute',
            inset: 0,
            backgroundImage:
              'repeating-linear-gradient(90deg, transparent, transparent 22px, rgba(255,214,170,0.06) 22px, rgba(255,214,170,0.06) 23px)',
            pointerEvents: 'none',
          }}
        />
        {/* Fade-in corner ramp SVG */}
        {fadeInPct > 0 && (
          <svg
            aria-hidden
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: `${fadeInPct}%`,
              height: '100%',
              pointerEvents: 'none',
            }}
          >
            <polygon points="0,0 100,0 0,100" fill="rgba(0,0,0,0.68)" />
            <line
              x1="0"
              y1="100"
              x2="100"
              y2="0"
              stroke="rgba(251, 191, 36, 0.7)"
              strokeWidth="3"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}
        {/* Fade-out corner ramp SVG */}
        {fadeOutPct > 0 && (
          <svg
            aria-hidden
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            style={{
              position: 'absolute',
              right: 0,
              top: 0,
              width: `${fadeOutPct}%`,
              height: '100%',
              pointerEvents: 'none',
            }}
          >
            <polygon points="0,0 100,0 100,100" fill="rgba(0,0,0,0.68)" />
            <line
              x1="0"
              y1="0"
              x2="100"
              y2="100"
              stroke="rgba(251, 191, 36, 0.7)"
              strokeWidth="3"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        )}

        <div
          style={{
            position: 'relative',
            zIndex: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            width: '100%',
            minWidth: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
            {item.linkedGroupId ? (
              <span title={`Linked A/V group: ${item.linkedGroupId}`} style={{ display: 'inline-flex', color: '#fbbf24', flexShrink: 0 }}>
                <Link2 size={11} />
              </span>
            ) : findingIndex.unlinkedItems.has(item.id) ? (
              <span title="Unlinked A/V clip — sync hazard" style={{ display: 'inline-flex', color: '#f87171', flexShrink: 0 }}>
                <Unlink size={11} />
              </span>
            ) : null}
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontWeight: 600,
              }}
            >
              {item.name}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {item.fadeIn && item.fadeIn > 0 ? (
              <span className="clip-micro-pill neutral" title="Dip to black / fade-in">
                fade {formatSecondsShort(item.fadeIn)}
              </span>
            ) : null}
            <span
              className={`clip-micro-pill ${sourceInClass}`}
              title={
                isUnderflow
                  ? `Handle underflow: sourceIn is ${formatSecondsShort(item.sourceIn)} (needs >= 0.20s for centered 0.40s dissolve)`
                  : `Source head trim: in ${formatSecondsShort(item.sourceIn)}`
              }
            >
              in: {formatSecondsShort(item.sourceIn)}
            </span>
          </div>
        </div>
      </>
    );
  };

  const renderAudioClipContent = (item: AudioTimelineItem) => {
    const bars = buildWaveformBars(item.id, 36);
    const geom = buildAudioGainGeometry(item);
    const fadeInPct =
      item.audio.fadeIn > 0 && item.timelineDuration > 0
        ? clamp((item.audio.fadeIn / item.timelineDuration) * 100, 0, 45)
        : 0;
    const fadeOutPct =
      item.audio.fadeOut > 0 && item.timelineDuration > 0
        ? clamp((item.audio.fadeOut / item.timelineDuration) * 100, 0, 45)
        : 0;

    const gainLabel =
      geom.hasKeyframes && geom.startDb !== geom.endDb
        ? `${geom.startDb} → ${geom.endDb} dB`
        : `${item.audio.gainDb.default} dB`;

    return (
      <>
        {/* Emerald waveform bars */}
        <div
          aria-hidden
          style={{
            position: 'absolute',
            inset: '4px 2px 3px 2px',
            display: 'flex',
            alignItems: 'flex-end',
            gap: 2,
            opacity: 0.32,
            pointerEvents: 'none',
          }}
        >
          {bars.map((h, idx) => (
            <div
              key={idx}
              style={{
                flex: 1,
                height: `${Math.round(h * 100)}%`,
                borderRadius: 1,
                background: '#34d399',
              }}
            />
          ))}
        </div>

        {/* Live SVG gain curve & fade-in/fade-out envelope overlay */}
        <svg
          aria-hidden
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
          }}
        >
          {/* 0 dB hairline */}
          <line
            x1="0"
            y1={dbToSvgY(0)}
            x2="100"
            y2={dbToSvgY(0)}
            stroke="rgba(255,255,255,0.12)"
            strokeDasharray="2 2"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
          {/* Shaded area under gain curve */}
          <polygon
            points={geom.areaPoints}
            fill={geom.hasKeyframes ? 'rgba(52, 211, 153, 0.24)' : 'rgba(52, 211, 153, 0.14)'}
          />
          {/* Gain envelope line */}
          <polyline
            points={geom.linePoints}
            fill="none"
            stroke={geom.hasKeyframes ? '#6ee7b7' : '#34d399'}
            strokeWidth={geom.hasKeyframes ? '2.2' : '1.5'}
            vectorEffect="non-scaling-stroke"
          />
          {/* Fade-in corner envelope wedge */}
          {fadeInPct > 0 && (
            <>
              <polygon points={`0,0 ${fadeInPct},0 0,100`} fill="rgba(6, 18, 13, 0.55)" />
              <line
                x1="0"
                y1="100"
                x2={fadeInPct}
                y2="14"
                stroke="rgba(167, 243, 208, 0.65)"
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}
          {/* Fade-out corner envelope wedge */}
          {fadeOutPct > 0 && (
            <>
              <polygon
                points={`${100 - fadeOutPct},0 100,0 100,100`}
                fill="rgba(6, 18, 13, 0.55)"
              />
              <line
                x1={100 - fadeOutPct}
                y1="14"
                x2="100"
                y2="100"
                stroke="rgba(167, 243, 208, 0.65)"
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}
        </svg>

        {/* Crisp non-stretched keyframe dots positioned by percentage */}
        {geom.keyframeDots.map((dot, idx) => (
          <div
            key={idx}
            title={`Keyframe @ +${formatSecondsShort(dot.timeUs)}: ${dot.db} dB`}
            style={{
              position: 'absolute',
              left: `${dot.x}%`,
              top: `${dot.y}%`,
              width: 7,
              height: 7,
              borderRadius: 2,
              transform: 'translate(-50%, -50%) rotate(45deg)',
              background: '#6ee7b7',
              border: '1px solid #064e3b',
              boxShadow: '0 0 6px rgba(110, 231, 183, 0.85)',
              pointerEvents: 'none',
              zIndex: 3,
            }}
          />
        ))}

        {/* Foreground clip label & badges */}
        <div
          style={{
            position: 'relative',
            zIndex: 4,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            width: '100%',
            minWidth: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
            {item.linkedGroupId ? (
              <span title={`Linked A/V group: ${item.linkedGroupId}`} style={{ display: 'inline-flex', color: '#6ee7b7', flexShrink: 0 }}>
                <Link2 size={11} />
              </span>
            ) : findingIndex.unlinkedItems.has(item.id) ? (
              <span title="Unlinked audio clip — sync hazard" style={{ display: 'inline-flex', color: '#fbbf24', flexShrink: 0 }}>
                <Unlink size={11} />
              </span>
            ) : null}
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontWeight: 500,
                textShadow: '0 1px 2px rgba(0,0,0,0.85)',
              }}
            >
              {item.name}
            </span>
          </div>
          <span
            className={`clip-micro-pill ${geom.hasKeyframes ? 'ok' : 'neutral'}`}
            title={
              geom.hasKeyframes
                ? `Keyframed gain ramp (${item.audio.gainDb.keyframes.length} keyframes): ${gainLabel}`
                : `Static clip gain: ${gainLabel}`
            }
          >
            {geom.hasKeyframes ? '◆ ' : ''}
            {gainLabel}
          </span>
        </div>
      </>
    );
  };

  const renderTextClipContent = (item: TextTimelineItem) => {
    const preview = item.text.content.replace(/\s*\n+\s*/g, ' · ');
    const yPct = Math.round(
      (item.transform.position.y.default / Math.max(doc.sequence.settings.height, 1)) * 100
    );
    const hasSafeZoneIssue = (findingIndex.byItem.get(item.id) ?? []).some(
      (f) => f.ruleId === 'SAFE_ZONE_CAPTION_COLLISION'
    );

    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          width: '100%',
          minWidth: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
          <Type size={11} style={{ flexShrink: 0, opacity: 0.9 }} />
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontWeight: 600,
              letterSpacing: '0.01em',
            }}
          >
            {preview}
          </span>
        </div>
        <span
          className={`clip-micro-pill ${hasSafeZoneIssue ? 'err' : 'neutral'}`}
          title={`Vertical anchor position: y = ${item.transform.position.y.default}px (${yPct}% of ${doc.sequence.settings.height}px)`}
        >
          y:{yPct}%
        </span>
      </div>
    );
  };

  return (
    <section className="timeline-shell" aria-label="Multi-track Lumier schemaVersion 4 timeline">
      {/* Toolbar */}
      <div className="timeline-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause preview playback' : 'Play preview playback'}
          >
            {isPlaying ? <Pause size={13} /> : <Play size={13} />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onPlayheadChange(0)}
            title="Jump to 00:00.00"
          >
            <SkipBack size={13} />
          </button>
          <div
            className="mono"
            style={{
              fontSize: 13,
              fontWeight: 600,
              padding: '4px 10px',
              borderRadius: 6,
              background: '#09090b',
              border: '1px solid var(--border)',
              letterSpacing: '-0.01em',
            }}
          >
            <span style={{ color: '#f87171' }}>{formatTimecode(playheadUs)}</span>
            <span style={{ color: 'var(--text-2)', margin: '0 6px' }}>/</span>
            <span style={{ color: 'var(--text-0)' }}>{formatTimecode(seqDurationUs)}</span>
          </div>
          {hasSubsecondTruncation && (
            <span
              className="badge badge-info"
              title={`Sequence duration is ${formatTimecode(seqDurationUs)} (${seqDurationUs.toLocaleString()} µs). Lumier's web player floors display time to ${formatFlooredPlayerTime(seqDurationUs)}.`}
            >
              Player floors → {formatFlooredPlayerTime(seqDurationUs)}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5, color: 'var(--text-2)' }}>
          <span className="mono">
            {doc.sequence.settings.width}×{doc.sequence.settings.height} ·{' '}
            {doc.sequence.settings.fps.numerator / Math.max(doc.sequence.settings.fps.denominator, 1)} fps · schema v
            {doc.schemaVersion}
          </span>
          <span style={{ color: 'var(--text-1)' }}>Click or drag ruler to scrub</span>
        </div>
      </div>

      {/* Track Labels + Interactive Scrubbing Lanes */}
      <div className="timeline-grid">
        {/* Left label column */}
        <div className="track-label-col">
          <div
            style={{
              height: 30,
              padding: '0 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '1px solid var(--border)',
              fontSize: 10.5,
              color: 'var(--text-2)',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
            }}
          >
            <span>Tracks</span>
            <span className="mono">{doc.sequence.trackOrder.length}</span>
          </div>

          {doc.sequence.trackOrder.map((trackId) => {
            const track = doc.tracks[trackId];
            if (!track) return null;
            const meta = getTrackMeta(trackId, track.type, track.editor?.kind === 'fx');
            return (
              <div key={trackId} className="track-row-label">
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  {meta.icon}
                  <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15 }}>
                    <span className="mono" style={{ fontWeight: 700, color: 'var(--text-0)', fontSize: 12 }}>
                      {trackId}
                    </span>
                    <span style={{ fontSize: 10, color: 'var(--text-2)' }}>{meta.role}</span>
                  </div>
                </div>
                <span
                  className="mono"
                  style={{
                    fontSize: 10,
                    color: track.muted ? 'var(--red)' : 'var(--text-2)',
                  }}
                >
                  {track.muted ? 'M' : track.itemIds.length}
                </span>
              </div>
            );
          })}
        </div>

        {/* Right timeline viewport */}
        <div
          ref={lanesRef}
          className="timeline-lanes-area"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          {/* Ruler with ticks & diagnostic pins */}
          <div className="timeline-ruler">
            {rulerTicks.map((tick) => (
              <div
                key={tick.timeUs}
                style={{
                  position: 'absolute',
                  left: `${tick.pct}%`,
                  top: 0,
                  bottom: 0,
                  pointerEvents: 'none',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    bottom: 0,
                    left: 0,
                    width: 1,
                    height: tick.major ? 10 : 5,
                    background: tick.major ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.12)',
                  }}
                />
                {tick.pct < 96 && (
                  <span
                    className="mono"
                    style={{
                      position: 'absolute',
                      top: 4,
                      left: tick.pct === 0 ? 4 : 3,
                      fontSize: 10,
                      color: tick.major ? 'var(--text-1)' : 'var(--text-2)',
                    }}
                  >
                    {tick.label}
                  </span>
                )}
              </div>
            ))}

            {/* Diagnostic pins on ruler */}
            {report.findings.map((finding, idx) => {
              const pct = clamp((finding.timeUs / totalDurationUs) * 100, 1, 99);
              const isSelected = selectedFindingId === finding.id;
              const pinColor =
                finding.severity === 'error'
                  ? '#f87171'
                  : finding.severity === 'warning'
                    ? '#fbbf24'
                    : '#60a5fa';
              // Slight horizontal offset if multiple findings fall at the exact same timestamp
              const sameTimeBefore = report.findings
                .slice(0, idx)
                .filter((other) => Math.abs(other.timeUs - finding.timeUs) < 120_000).length;

              return (
                <button
                  key={finding.id}
                  type="button"
                  data-interactive="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectFinding(finding);
                    onPlayheadChange(finding.timeUs);
                  }}
                  title={`${finding.ruleId} @ ${formatTimecode(finding.timeUs)}: ${finding.title}`}
                  style={{
                    position: 'absolute',
                    left: `calc(${pct}% + ${sameTimeBefore * 14}px)`,
                    top: 4,
                    transform: 'translateX(-50%)',
                    zIndex: isSelected ? 28 : 22,
                    width: 18,
                    height: 18,
                    borderRadius: '50%',
                    border: isSelected ? '1.5px solid #ffffff' : `1px solid ${pinColor}`,
                    background: '#09090b',
                    color: pinColor,
                    display: 'grid',
                    placeItems: 'center',
                    cursor: 'pointer',
                    padding: 0,
                    boxShadow: isSelected ? `0 0 10px ${pinColor}` : '0 1px 4px rgba(0,0,0,0.7)',
                  }}
                >
                  {finding.severity === 'error' ? (
                    <AlertOctagon size={10} />
                  ) : finding.severity === 'warning' ? (
                    <AlertTriangle size={10} />
                  ) : (
                    <Info size={10} />
                  )}
                </button>
              );
            })}
          </div>

          {/* Track lanes */}
          {doc.sequence.trackOrder.map((trackId) => {
            const track = doc.tracks[trackId];
            if (!track) return null;
            const trackItems = track.itemIds
              .map((id) => doc.items[id])
              .filter((item): item is TimelineItem => Boolean(item));
            const trackTransitions = doc.transitions.filter((tr) => tr.trackId === trackId);
            const trackStepCliffs = findingIndex.stepCliffsByTrack.get(trackId) ?? [];

            return (
              <div key={trackId} className="track-lane-row">
                {/* Vertical subtle grid lines matching major ticks */}
                {rulerTicks
                  .filter((t) => t.major && t.timeUs > 0)
                  .map((t) => (
                    <div
                      key={t.timeUs}
                      aria-hidden
                      style={{
                        position: 'absolute',
                        left: `${t.pct}%`,
                        top: 0,
                        bottom: 0,
                        width: 1,
                        background: 'rgba(255,255,255,0.035)',
                        pointerEvents: 'none',
                      }}
                    />
                  ))}

                {/* Clip blocks */}
                {trackItems.map((item) => {
                  const leftPct = clamp((item.timelineStart / totalDurationUs) * 100, 0, 100);
                  const widthPct = clamp((item.timelineDuration / totalDurationUs) * 100, 1.5, 100 - leftPct);
                  const itemFindings = findingIndex.byItem.get(item.id) ?? [];
                  const hasError = itemFindings.some((f) => f.severity === 'error');
                  const hasWarning = !hasError && itemFindings.some((f) => f.severity === 'warning');
                  const isSelected = selectedItemId === item.id;

                  const classes = [
                    'clip-block',
                    `type-${item.type}`,
                    hasError ? 'has-error' : hasWarning ? 'has-warning' : '',
                    isSelected ? 'selected' : '',
                  ]
                    .filter(Boolean)
                    .join(' ');

                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      data-interactive="true"
                      className={classes}
                      style={{
                        left: `${leftPct}%`,
                        width: `calc(${widthPct}% - 2px)`,
                        opacity: item.enabled ? 1 : 0.45,
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleClipClick(item);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleClipClick(item);
                        }
                      }}
                      title={`${item.name} (${item.id}) · ${formatTimecode(item.timelineStart)} → ${formatTimecode(item.timelineStart + item.timelineDuration)}`}
                    >
                      {item.type === 'video' && renderVideoClipContent(item)}
                      {item.type === 'audio' && renderAudioClipContent(item)}
                      {item.type === 'text' && renderTextClipContent(item)}
                    </div>
                  );
                })}

                {/* Cross-dissolve span highlight + centered bow-tie badge */}
                {trackTransitions.map((tr) => {
                  const trFindings = findingIndex.byTransition.get(tr.id) ?? [];
                  const isUnderflow = trFindings.some(
                    (f) => f.ruleId === 'TRANSITION_HANDLE_UNDERFLOW'
                  );
                  const half = tr.alignment === 'center' ? tr.duration / 2 : 0;
                  const startUs =
                    tr.alignment === 'center'
                      ? tr.cutTime - half
                      : tr.alignment === 'end'
                        ? tr.cutTime - tr.duration
                        : tr.cutTime;
                  const spanLeftPct = clamp((startUs / totalDurationUs) * 100, 0, 100);
                  const spanWidthPct = clamp((tr.duration / totalDurationUs) * 100, 0.8, 100);
                  const cutPct = clamp((tr.cutTime / totalDurationUs) * 100, 0, 100);

                  return (
                    <React.Fragment key={tr.id}>
                      {/* Dissolve window tint */}
                      <div
                        aria-hidden
                        style={{
                          position: 'absolute',
                          left: `${spanLeftPct}%`,
                          width: `${spanWidthPct}%`,
                          top: 5,
                          bottom: 5,
                          borderRadius: 4,
                          background: isUnderflow
                            ? 'rgba(248, 113, 113, 0.22)'
                            : 'rgba(52, 211, 153, 0.2)',
                          border: isUnderflow
                            ? '1px dashed rgba(248, 113, 113, 0.7)'
                            : '1px dashed rgba(52, 211, 153, 0.65)',
                          pointerEvents: 'none',
                          zIndex: 15,
                        }}
                      />
                      {/* Centered bow-tie badge */}
                      <button
                        type="button"
                        data-interactive="true"
                        className={`dissolve-bowtie ${isUnderflow ? 'underflow' : 'healthy'}`}
                        style={{ left: `${cutPct}%` }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlayheadChange(tr.cutTime);
                          if (trFindings.length > 0) {
                            onSelectFinding(trFindings[0]);
                          } else {
                            onSelectItem(tr.toItemId);
                          }
                        }}
                        title={
                          isUnderflow
                            ? `crossDissolve (${formatSecondsShort(tr.duration)}) @ ${formatTimecode(tr.cutTime)} — HANDLE UNDERFLOW (click to inspect)`
                            : `crossDissolve (${formatSecondsShort(tr.duration)}) @ ${formatTimecode(tr.cutTime)} — Handles OK`
                        }
                      >
                        <svg width="15" height="11" viewBox="0 0 16 12" fill="none" aria-hidden>
                          <path
                            d="M1 1.5L8 6L1 10.5V1.5ZM15 1.5L8 6L15 10.5V1.5Z"
                            fill="currentColor"
                            fillOpacity="0.35"
                            stroke="currentColor"
                            strokeWidth="1.4"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                    </React.Fragment>
                  );
                })}

                {/* Audio hard step-duck cliff marker (e.g., c105 -6 dB -> c108 -12 dB at 4.00s) */}
                {trackStepCliffs.map((cliff) => {
                  const pct = clamp((cliff.timeUs / totalDurationUs) * 100, 1, 99);
                  return (
                    <button
                      key={cliff.id}
                      type="button"
                      data-interactive="true"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectFinding(cliff);
                        onPlayheadChange(cliff.timeUs);
                      }}
                      title={`${cliff.title} @ ${formatTimecode(cliff.timeUs)} — ${cliff.technicalDetail}`}
                      style={{
                        position: 'absolute',
                        left: `${pct}%`,
                        top: 1,
                        bottom: 3,
                        transform: 'translateX(-50%)',
                        zIndex: 21,
                        background: 'transparent',
                        border: 'none',
                        padding: 0,
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'flex-start',
                      }}
                    >
                      <div
                        style={{
                          width: 2.5,
                          height: '100%',
                          background: '#f87171',
                          boxShadow: '0 0 10px rgba(248, 113, 113, 0.9)',
                          borderRadius: 2,
                        }}
                      />
                      <span
                        className="mono"
                        style={{
                          position: 'absolute',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: '#381014',
                          color: '#fca5a5',
                          border: '1px solid #f87171',
                          borderRadius: 4,
                          padding: '1px 5px',
                          fontSize: 9.5,
                          fontWeight: 700,
                          whiteSpace: 'nowrap',
                          boxShadow: '0 2px 10px rgba(0,0,0,0.85)',
                        }}
                      >
                        STEP CLIFF
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}

          {/* Continuous vertical red hairline playhead */}
          <div className="timeline-playhead" style={{ left: `${playheadPct}%` }}>
            <div className="timeline-playhead-head" />
          </div>
        </div>
      </div>
    </section>
  );
};
