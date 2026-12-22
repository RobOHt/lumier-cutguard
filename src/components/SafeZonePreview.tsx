import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  Bookmark,
  CheckCircle2,
  Eye,
  EyeOff,
  Heart,
  MessageCircle,
  Music2,
  Share2,
  Smartphone,
} from 'lucide-react';
import {
  formatTimecode,
  type AudioTimelineItem,
  type LintReport,
  type LumierTimelineDocument,
  type TextTimelineItem,
  type VideoTimelineItem,
} from '../engine';

export interface SafeZonePreviewProps {
  doc: LumierTimelineDocument;
  report: LintReport;
  playheadUs: number;
}

type Animatable = VideoTimelineItem['transform']['opacity'];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function evaluateAnimatable(anim: Animatable, localTimeUs: number): number {
  const kfs = anim.keyframes;
  if (!kfs || kfs.length === 0) return anim.default;
  const sorted = [...kfs].sort((a, b) => a.time - b.time);
  if (localTimeUs <= sorted[0].time) return sorted[0].value;
  if (localTimeUs >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1].value;

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localTimeUs >= a.time && localTimeUs <= b.time) {
      const span = b.time - a.time;
      if (span <= 0) return b.value;
      const u = clamp((localTimeUs - a.time) / span, 0, 1);
      let eased = u;
      if (b.easing === 'easeIn') eased = u * u;
      else if (b.easing === 'easeOut') eased = 1 - (1 - u) * (1 - u);
      else if (b.easing === 'easeInOut') {
        eased = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      }
      return a.value + (b.value - a.value) * eased;
    }
  }
  return anim.default;
}

function computeVideoFadeOpacity(item: VideoTimelineItem, playheadUs: number): number {
  const localUs = playheadUs - item.timelineStart;
  let alpha = evaluateAnimatable(item.transform.opacity, localUs);
  if (item.fadeIn && item.fadeIn > 0 && localUs < item.fadeIn) {
    alpha *= clamp(localUs / item.fadeIn, 0, 1);
  }
  if (item.fadeOut && item.fadeOut > 0 && localUs > item.timelineDuration - item.fadeOut) {
    const rem = item.timelineDuration - localUs;
    alpha *= clamp(rem / item.fadeOut, 0, 1);
  }
  return clamp(alpha, 0, 1);
}

function computeLiveAudioGainDb(item: AudioTimelineItem, playheadUs: number): number {
  const localUs = playheadUs - item.timelineStart;
  let db = evaluateAnimatable(item.audio.gainDb, localUs);
  if (item.audio.fadeIn > 0 && localUs < item.audio.fadeIn) {
    const amp = clamp(localUs / item.audio.fadeIn, 0.001, 1);
    db += 20 * Math.log10(amp);
  }
  if (item.audio.fadeOut > 0 && localUs > item.timelineDuration - item.audio.fadeOut) {
    const rem = item.timelineDuration - localUs;
    const amp = clamp(rem / item.audio.fadeOut, 0.001, 1);
    db += 20 * Math.log10(amp);
  }
  return clamp(db, -60, 12);
}

type SceneKind = 'espresso' | 'counter' | 'custom';

function detectSceneKind(item: VideoTimelineItem): SceneKind {
  const hay = `${item.name} ${item.assetId}`.toLowerCase();
  if (/espresso|pull|crema|coffee|roast/.test(hay)) return 'espresso';
  if (/morning|counter|brick|cafe|barista|shop/.test(hay)) return 'counter';
  return 'custom';
}

const SceneBackdrop: React.FC<{ item: VideoTimelineItem; opacity: number }> = ({
  item,
  opacity,
}) => {
  const kind = detectSceneKind(item);

  if (kind === 'espresso') {
    return (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity,
          background:
            'radial-gradient(circle at 50% 44%, #6a3d1c 0%, #2d170a 38%, #130905 74%, #090503 100%)',
        }}
      >
        {/* Warm espresso crema pour stream */}
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '16%',
            width: 14,
            height: '33%',
            transform: 'translateX(-50%)',
            borderRadius: 999,
            background:
              'linear-gradient(180deg, rgba(235,168,88,0.85) 0%, rgba(188,104,42,0.95) 55%, rgba(112,56,20,0.4) 100%)',
            filter: 'blur(2.5px)',
          }}
        />
        {/* Portafilter spout silhouette */}
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '9%',
            width: 96,
            height: 26,
            transform: 'translateX(-50%)',
            borderRadius: '0 0 18px 18px',
            background: 'linear-gradient(180deg, #27272e, #121216)',
            border: '1px solid rgba(255,255,255,0.08)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.65)',
          }}
        />
        {/* Crema pool glow & demitasse rim */}
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '48%',
            width: 158,
            height: 62,
            transform: 'translate(-50%, -50%)',
            borderRadius: '50%',
            background:
              'radial-gradient(ellipse at 50% 50%, #e09c4d 0%, #9b5220 48%, #3c1b09 84%, transparent 100%)',
            boxShadow: '0 0 42px rgba(217, 134, 56, 0.35)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '56%',
            width: 162,
            height: 112,
            transform: 'translateX(-50%)',
            borderRadius: '10px 10px 68px 68px',
            background: 'linear-gradient(180deg, #1d1a18 0%, #0d0b0a 100%)',
            borderTop: '2px solid rgba(236, 179, 108, 0.4)',
            boxShadow: 'inset 0 14px 28px rgba(0,0,0,0.75)',
          }}
        />
        {/* Subtle shot chip */}
        <div
          className="mono"
          style={{
            position: 'absolute',
            top: 8,
            left: 8,
            fontSize: 9,
            padding: '2px 5px',
            borderRadius: 4,
            background: 'rgba(9,9,11,0.55)',
            color: 'rgba(253, 230, 198, 0.72)',
          }}
        >
          V1 · {item.name}
        </div>
      </div>
    );
  }

  if (kind === 'counter') {
    return (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity,
          background:
            'linear-gradient(160deg, #3c2618 0%, #241812 42%, #130f0d 78%, #0a0909 100%)',
        }}
      >
        {/* Golden morning sunbeam */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'linear-gradient(125deg, rgba(251, 191, 36, 0.28) 0%, rgba(245, 158, 11, 0.08) 38%, transparent 65%)',
          }}
        />
        {/* Subtle exposed brick texture wall */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            height: '58%',
            opacity: 0.22,
            backgroundImage:
              'repeating-linear-gradient(0deg, rgba(217,119,6,0.22) 0px, rgba(217,119,6,0.22) 1px, transparent 1px, transparent 16px), repeating-linear-gradient(90deg, rgba(180,83,9,0.22) 0px, rgba(180,83,9,0.22) 1px, transparent 1px, transparent 34px)',
          }}
        />
        {/* Bokeh morning light orbs */}
        <div
          style={{
            position: 'absolute',
            left: '22%',
            top: '28%',
            width: 56,
            height: 56,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(253,224,71,0.28), transparent 70%)',
            filter: 'blur(4px)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            right: '18%',
            top: '36%',
            width: 72,
            height: 72,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(251,146,60,0.22), transparent 70%)',
            filter: 'blur(6px)',
          }}
        />
        {/* Cafe counter slab */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: '42%',
            background: 'linear-gradient(180deg, #33251c 0%, #1b130e 24%, #0f0b09 100%)',
            borderTop: '2px solid rgba(245, 188, 120, 0.35)',
          }}
        />
        <div
          className="mono"
          style={{
            position: 'absolute',
            top: 8,
            left: 8,
            fontSize: 9,
            padding: '2px 5px',
            borderRadius: 4,
            background: 'rgba(9,9,11,0.55)',
            color: 'rgba(253, 230, 198, 0.72)',
          }}
        >
          V1 · {item.name}
        </div>
      </div>
    );
  }

  // Tasteful studio fallback for custom imported clips
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        opacity,
        background:
          'radial-gradient(circle at 50% 34%, #2e294e 0%, #171625 48%, #0b0b10 100%)',
      }}
    >
      <div
        className="mono"
        style={{
          position: 'absolute',
          top: 8,
          left: 8,
          fontSize: 9,
          padding: '2px 5px',
          borderRadius: 4,
          background: 'rgba(9,9,11,0.65)',
          color: 'var(--text-1)',
        }}
      >
        V1 · {item.name}
      </div>
    </div>
  );
};

export const SafeZonePreview: React.FC<SafeZonePreviewProps> = ({
  doc,
  report,
  playheadUs,
}) => {
  const [showSafeZones, setShowSafeZones] = useState(true);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [frameWidth, setFrameWidth] = useState(248);

  useEffect(() => {
    const el = frameRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 0) setFrameWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { width: seqW, height: seqH } = doc.sequence.settings;
  const aspectRatio = `${seqW} / ${seqH}`;

  // Identify safe-zone colliding caption IDs from report
  const safeZoneCollisionIds = useMemo(() => {
    const set = new Set<string>();
    for (const f of report.findings) {
      if (f.ruleId === 'SAFE_ZONE_CAPTION_COLLISION') {
        for (const id of f.itemIds) set.add(id);
      }
    }
    return set;
  }, [report.findings]);

  // Identify underflowing transitions
  const underflowTransitionIds = useMemo(() => {
    const set = new Set<string>();
    for (const f of report.findings) {
      if (f.ruleId === 'TRANSITION_HANDLE_UNDERFLOW' && f.transitionId) {
        set.add(f.transitionId);
      }
    }
    return set;
  }, [report.findings]);

  // Compute active video layers (including crossDissolve blending!)
  const videoEval = useMemo(() => {
    const allItems = Object.values(doc.items);
    const videoItems = allItems.filter(
      (i): i is VideoTimelineItem => i.type === 'video' && i.enabled
    );

    // Check if playhead lies inside any crossDissolve transition
    for (const tr of doc.transitions) {
      const startUs =
        tr.alignment === 'center'
          ? tr.cutTime - tr.duration / 2
          : tr.alignment === 'end'
            ? tr.cutTime - tr.duration
            : tr.cutTime;
      const endUs = startUs + tr.duration;
      if (playheadUs >= startUs && playheadUs <= endUs && tr.duration > 0) {
        const fromItem = doc.items[tr.fromItemId];
        const toItem = doc.items[tr.toItemId];
        if (fromItem?.type === 'video' && toItem?.type === 'video') {
          const progress = clamp((playheadUs - startUs) / tr.duration, 0, 1);
          const isUnderflow = underflowTransitionIds.has(tr.id);
          const inHeadUnderflowWindow = isUnderflow && playheadUs < tr.cutTime;
          return {
            layers: [
              {
                item: fromItem,
                opacity: computeVideoFadeOpacity(fromItem, playheadUs) * (1 - progress),
              },
              {
                item: toItem,
                opacity: computeVideoFadeOpacity(toItem, playheadUs) * progress,
              },
            ],
            activeTransition: {
              id: tr.id,
              isUnderflow,
              inHeadUnderflowWindow,
              progress,
            },
          };
        }
      }
    }

    const active = videoItems.filter(
      (v) => playheadUs >= v.timelineStart && playheadUs < v.timelineStart + v.timelineDuration
    );
    return {
      layers: active.map((v) => ({
        item: v,
        opacity: computeVideoFadeOpacity(v, playheadUs),
      })),
      activeTransition: null,
    };
  }, [doc, playheadUs, underflowTransitionIds]);

  // Active text captions
  const activeTexts = useMemo(() => {
    return Object.values(doc.items).filter(
      (i): i is TextTimelineItem =>
        i.type === 'text' &&
        i.enabled &&
        playheadUs >= i.timelineStart &&
        playheadUs < i.timelineStart + i.timelineDuration
    );
  }, [doc.items, playheadUs]);

  // Live audio track telemetry (A1, A2, A3...)
  const audioMeters = useMemo(() => {
    const audioTracks = doc.sequence.trackOrder
      .map((id) => doc.tracks[id])
      .filter((t) => t && t.type === 'audio');

    return audioTracks.map((track) => {
      const activeAudio = track.itemIds
        .map((id) => doc.items[id])
        .filter(
          (i): i is AudioTimelineItem =>
            Boolean(i) &&
            i.type === 'audio' &&
            i.enabled &&
            !track.muted &&
            playheadUs >= i.timelineStart &&
            playheadUs < i.timelineStart + i.timelineDuration
        );

      if (activeAudio.length === 0) {
        return {
          trackId: track.id,
          active: false,
          db: -60,
          clipName: null as string | null,
          hasKeyframes: false,
        };
      }
      // Sum power if multiple clips overlap, otherwise single clip
      let maxDb = -60;
      let hasKfs = false;
      for (const clip of activeAudio) {
        const db = computeLiveAudioGainDb(clip, playheadUs);
        if (db > maxDb) maxDb = db;
        if ((clip.audio.gainDb.keyframes?.length ?? 0) > 0) hasKfs = true;
      }
      return {
        trackId: track.id,
        active: true,
        db: maxDb,
        clipName: activeAudio[0].name,
        hasKeyframes: hasKfs,
      };
    });
  }, [doc, playheadUs]);

  const cutHasAnyUnderflow = underflowTransitionIds.size > 0;
  const hasTransitions = doc.transitions.length > 0;
  const scaleFactor = frameWidth / Math.max(seqW, 1);

  return (
    <section className="card" aria-label="9:16 Safe Zone and Playhead Preview">
      <div className="card-header">
        <div className="card-title">
          <Smartphone size={14} color="var(--text-1)" />
          <span>Safe-Zone Preview</span>
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-2)' }}>
            {formatTimecode(playheadUs)}
          </span>
        </div>
        <button
          type="button"
          className={`btn btn-sm ${showSafeZones ? 'btn-green' : ''}`}
          onClick={() => setShowSafeZones((v) => !v)}
          title="Toggle TikTok / Reels / Shorts UI safe-zone dead zones"
        >
          {showSafeZones ? <Eye size={12} /> : <EyeOff size={12} />}
          <span>Safe Zones</span>
        </button>
      </div>

      <div className="studio-dot-grid phone-stage">
        {/* Live vertical phone frame */}
        <div
          ref={frameRef}
          className="phone-frame"
          style={{
            aspectRatio,
            width: seqW > seqH ? 308 : 248,
          }}
        >
          {/* Active video scene layers */}
          {videoEval.layers.length > 0 ? (
            videoEval.layers.map(({ item, opacity }) => (
              <SceneBackdrop key={item.id} item={item} opacity={opacity} />
            ))
          ) : (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'grid',
                placeItems: 'center',
                color: 'var(--text-2)',
                fontSize: 11,
              }}
              className="mono"
            >
              BLACK / NO VIDEO
            </div>
          )}

          {/* Handle underflow visual alert when scrubbing through defective dissolve head */}
          {videoEval.activeTransition?.inHeadUnderflowWindow && (
            <div
              className="mono"
              style={{
                position: 'absolute',
                top: '13%',
                left: 8,
                right: 8,
                zIndex: 25,
                padding: '4px 6px',
                borderRadius: 6,
                background: 'rgba(127, 29, 29, 0.9)',
                border: '1px solid #f87171',
                color: '#fecaca',
                fontSize: 9.5,
                fontWeight: 700,
                textAlign: 'center',
              }}
            >
              HEAD UNDERFLOW · FREEZE-FRAME RISK
            </div>
          )}

          {/* Platform Safe-Zone Overlay (TikTok / Reels / Shorts) */}
          {showSafeZones && (
            <div
              aria-label="TikTok Reels Shorts safe zone overlay"
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                zIndex: 10,
              }}
            >
              {/* Top 12% header dead zone */}
              <div
                className="phone-hatch"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: '12%',
                  borderBottom: '1px dashed rgba(248, 113, 113, 0.72)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  padding: '6px 8px 3px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'center',
                    gap: 10,
                    fontSize: 9,
                    fontWeight: 600,
                    color: 'rgba(255,255,255,0.42)',
                  }}
                >
                  <span>Following</span>
                  <span style={{ color: 'rgba(255,255,255,0.75)' }}>For You</span>
                </div>
                <span
                  className="mono"
                  style={{ fontSize: 8, color: '#fca5a5', letterSpacing: '0.03em' }}
                >
                  TOP 12% DEAD ZONE
                </span>
              </div>

              {/* Right 14% social engagement rail */}
              <div
                className="phone-hatch"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: '44%',
                  height: '34%',
                  width: '14%',
                  borderLeft: '1px dashed rgba(248, 113, 113, 0.7)',
                  borderTop: '1px dashed rgba(248, 113, 113, 0.5)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'space-evenly',
                  color: 'rgba(255,255,255,0.58)',
                }}
              >
                <Heart size={13} />
                <MessageCircle size={13} />
                <Bookmark size={13} />
                <Share2 size={13} />
              </div>

              {/* Bottom 22% caption / CTA dead zone */}
              <div
                className="phone-hatch"
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: 0,
                  height: '22%',
                  borderTop: '1.5px dashed rgba(248, 113, 113, 0.85)',
                  padding: '5px 10px 8px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                }}
              >
                <div
                  className="mono"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 8,
                    color: '#fca5a5',
                    fontWeight: 600,
                  }}
                >
                  <span>78% SAFE LINE</span>
                  <span>BOTTOM 22% CTA</span>
                </div>

                {/* Simulated TikTok / Reels handle & caption */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: 'rgba(255,255,255,0.86)' }}>
                    @steamandbrick
                  </div>
                  <div
                    style={{
                      fontSize: 9,
                      lineHeight: 1.25,
                      color: 'rgba(255,255,255,0.68)',
                      maxWidth: '84%',
                    }}
                  >
                    Morning roast pulled fresh in Toronto #espresso #cafe
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: 8.5,
                      color: 'rgba(255,255,255,0.65)',
                      marginTop: 1,
                    }}
                  >
                    <Music2 size={9} />
                    <span>Lo-Fi Background Music · Original Audio</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Active F1 text captions at EXACT proportional (x/width, y/height) */}
          {activeTexts.map((txt) => {
            const localUs = playheadUs - txt.timelineStart;
            const posX = evaluateAnimatable(txt.transform.position.x, localUs);
            const posY = evaluateAnimatable(txt.transform.position.y, localUs);
            const scaleX = evaluateAnimatable(txt.transform.scale.x, localUs);
            const scaleY = evaluateAnimatable(txt.transform.scale.y, localUs);
            const opacity = evaluateAnimatable(txt.transform.opacity, localUs);
            const rotation = evaluateAnimatable(txt.transform.rotation, localUs);

            const xPct = (posX / Math.max(seqW, 1)) * 100;
            const yPct = (posY / Math.max(seqH, 1)) * 100;
            const fontSizePx = Math.max(10, txt.text.fontSize * scaleFactor);
            const hasDropShadow = txt.effects.some(
              (fx) => fx.type === 'dropShadow' && fx.enabled
            );
            const isColliding =
              safeZoneCollisionIds.has(txt.id) || yPct > 78 || yPct < 12;

            return (
              <div
                key={txt.id}
                style={{
                  position: 'absolute',
                  left: `${xPct}%`,
                  top: `${yPct}%`,
                  transform: `translate(${-txt.transform.anchor.x * 100}%, ${-txt.transform.anchor.y * 100}%) scale(${scaleX}, ${scaleY}) rotate(${rotation}deg)`,
                  zIndex: 20,
                  maxWidth: '90%',
                  textAlign: txt.text.alignment,
                  fontFamily: txt.text.fontFamily || 'Inter, sans-serif',
                  fontSize: `${fontSizePx.toFixed(1)}px`,
                  fontWeight: txt.text.fontWeight || 500,
                  lineHeight: txt.text.lineHeight || 1.15,
                  letterSpacing: `${(txt.text.letterSpacing * scaleFactor).toFixed(2)}px`,
                  color: txt.text.color || '#f5f3ef',
                  backgroundColor: txt.text.backgroundColor ?? 'transparent',
                  whiteSpace: 'pre-line',
                  opacity,
                  padding: showSafeZones && isColliding ? '2px 5px' : '0 2px',
                  borderRadius: 4,
                  border:
                    showSafeZones && isColliding
                      ? '1px dashed #f87171'
                      : '1px solid transparent',
                  background:
                    showSafeZones && isColliding
                      ? 'rgba(239, 68, 68, 0.16)'
                      : txt.text.backgroundColor ?? 'transparent',
                  textShadow: hasDropShadow
                    ? '0 2px 10px rgba(0,0,0,0.88), 0 1px 2px rgba(0,0,0,0.95)'
                    : '0 1px 4px rgba(0,0,0,0.75)',
                  pointerEvents: 'none',
                }}
              >
                {txt.text.content}
                {showSafeZones && isColliding && (
                  <div
                    className="mono"
                    style={{
                      position: 'absolute',
                      top: -15,
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: '#7f1d1d',
                      color: '#fecaca',
                      border: '1px solid #f87171',
                      borderRadius: 3,
                      padding: '0 4px',
                      fontSize: 8,
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    y={Math.round(yPct)}% COLLISION
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Compact bottom telemetry strip */}
        <div className="phone-telemetry">
          {/* Active clips & transition health */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              {videoEval.layers.map(({ item }) => (
                <span key={item.id} className="badge badge-neutral" style={{ fontSize: 10 }}>
                  V1: {item.name.replace(/^Shot \d+:\s*/, '')}
                </span>
              ))}
              {activeTexts.map((t) => (
                <span key={t.id} className="badge badge-purple" style={{ fontSize: 10 }}>
                  F1: {t.text.content.split('\n')[0]}
                </span>
              ))}
            </div>

            {hasTransitions && (
              <span
                className={`badge ${cutHasAnyUnderflow ? 'badge-error' : 'badge-ok'}`}
                style={{ fontSize: 10 }}
              >
                {cutHasAnyUnderflow ? (
                  <>
                    <AlertOctagon size={10} /> HEAD UNDERFLOW
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={10} /> HANDLES OK
                  </>
                )}
              </span>
            )}
          </div>

          {/* Live interpolated audio track dB mix */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {audioMeters.map((m) => {
              // Map -36 dB .. 0 dB into 0..100% bar fill
              const fillPct = m.active ? clamp(((m.db + 36) / 36) * 100, 3, 100) : 0;
              const barColor =
                m.db > -2 ? '#f87171' : m.hasKeyframes ? '#6ee7b7' : '#34d399';
              return (
                <div key={m.trackId} className="db-meter-row">
                  <span className="mono" style={{ color: 'var(--text-1)', fontWeight: 600 }}>
                    {m.trackId}
                  </span>
                  <div className="db-meter-track" title={m.clipName ?? 'Silent'}>
                    <div
                      className="db-meter-fill"
                      style={{ width: `${fillPct.toFixed(1)}%`, background: barColor }}
                    />
                  </div>
                  <span
                    className="mono"
                    style={{
                      textAlign: 'right',
                      color: m.active ? 'var(--text-0)' : 'var(--text-2)',
                      fontSize: 10.5,
                    }}
                  >
                    {m.active ? `${m.db.toFixed(1)} dB` : '−∞ dB'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
