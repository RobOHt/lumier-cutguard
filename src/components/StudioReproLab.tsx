import React, { useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  Bug,
  Check,
  CheckCircle2,
  Copy,
  FlaskConical,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Terminal,
  WifiOff,
} from 'lucide-react';
import { type StudioBugRepro } from '../engine';

export interface StudioReproLabProps {
  repros: StudioBugRepro[];
}

type SimMode = 'buggy' | 'fixed';

/* -------------------------------------------------------------------------- */
/* Repro 1: Explore ?sort=featured -> 422 invalid_request                     */
/* -------------------------------------------------------------------------- */
const Explore422Simulator: React.FC = () => {
  const [mode, setMode] = useState<SimMode>('buggy');
  const [activeTab, setActiveTab] = useState<'featured' | 'trending' | 'latest'>('featured');

  const isBuggyInvalid = mode === 'buggy' && (activeTab === 'featured' || activeTab === 'latest');
  const fixedSort = activeTab === 'latest' ? 'new' : 'trending';
  const requestUrl =
    mode === 'buggy'
      ? `/api/v1/gallery/posts?sort=${activeTab}&limit=30`
      : `/api/v1/gallery/posts?sort=${fixedSort}&limit=30`;

  const statusCode = isBuggyInvalid ? 422 : 200;
  const responseJson = isBuggyInvalid
    ? JSON.stringify(
        {
          error: {
            code: 'invalid_request',
            message: 'Request validation failed',
            details: {
              fields: ['sort must be one of the following values: trending, new'],
            },
          },
        },
        null,
        2
      )
    : JSON.stringify(
        {
          data: [
            { id: 'post_91a', title: 'Steam & Brick Espresso Reel', durationSec: 7.5 },
            { id: 'post_44c', title: 'Midnight Ramen Neon Cut', durationSec: 12.0 },
          ],
          page: { next_cursor: null },
        },
        null,
        2
      );

  return (
    <div className="repro-sim-box">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
          <Terminal size={13} color="#a78bfa" />
          <span>Interactive Explore API Simulator</span>
        </div>

        <div className="segmented">
          <button
            type="button"
            className={`segmented-btn ${mode === 'buggy' ? 'active-red' : ''}`}
            onClick={() => setMode('buggy')}
          >
            Buggy (Live)
          </button>
          <button
            type="button"
            className={`segmented-btn ${mode === 'fixed' ? 'active-green' : ''}`}
            onClick={() => setMode('fixed')}
          >
            Fixed
          </button>
        </div>
      </div>

      {/* Simulated Explore Tab Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div className="nav-tabs" role="tablist" aria-label="Simulated Explore sort tabs">
          {(['featured', 'trending', 'latest'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              className={`nav-tab ${activeTab === tab ? 'active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab[0].toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>

        <div className="mono" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
          <span style={{ color: 'var(--text-2)' }}>GET</span>
          <span
            style={{
              padding: '3px 7px',
              borderRadius: 5,
              background: '#121218',
              border: '1px solid var(--border)',
              color: isBuggyInvalid ? '#fca5a5' : '#6ee7b7',
            }}
          >
            {requestUrl}
          </span>
          <span className={`badge ${statusCode === 200 ? 'badge-ok' : 'badge-error'}`}>
            {statusCode} {statusCode === 200 ? 'OK' : 'invalid_request'}
          </span>
        </div>
      </div>

      {/* Simulated UI outcome + JSON response */}
      <div className="repro-snippet-grid">
        <div
          style={{
            borderRadius: 8,
            padding: 12,
            border: `1px solid ${isBuggyInvalid ? 'rgba(248,113,113,0.35)' : 'rgba(52,211,153,0.3)'}`,
            background: isBuggyInvalid ? 'rgba(248,113,113,0.06)' : 'rgba(52,211,153,0.05)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 6,
          }}
        >
          <span className="kpi-label">Simulated Explore Feed UI</span>
          {isBuggyInvalid ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#fecaca', fontSize: 12.5 }}>
              <AlertOctagon size={15} color="#f87171" />
              <span>
                Explore didn&apos;t load — Check your connection and try again. (HTTP 422 on sort={activeTab})
              </span>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#d1fae5', fontSize: 12.5 }}>
                <CheckCircle2 size={14} color="#34d399" />
                <span>Community gallery loaded cleanly via sort={fixedSort}.</span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <span className="badge badge-neutral" style={{ fontSize: 10 }}>
                  Steam &amp; Brick · 7.5s
                </span>
                <span className="badge badge-neutral" style={{ fontSize: 10 }}>
                  Midnight Ramen · 12.0s
                </span>
              </div>
            </div>
          )}
        </div>

        <pre className="code-block" style={{ fontSize: 11 }}>
          {responseJson}
        </pre>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Repro 2: Stale Video Composer Hijacks Lumi Suggestion Chip (35 cr)         */
/* -------------------------------------------------------------------------- */
const ComposerHijackSimulator: React.FC = () => {
  const [mode, setMode] = useState<SimMode>('buggy');
  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);

  const handleModeSwitch = (nextMode: SimMode) => {
    setMode(nextMode);
  };

  const composerMode =
    step === 0
      ? 'chat (0 cr)'
      : step === 1
        ? 'video_edit (35 cr)'
        : mode === 'buggy'
          ? 'video_edit (35 cr) — STALE!'
          : 'chat (0 cr) — RESET';

  const routePath = step >= 2 ? '/projects/511bf71f?editor=true' : '/projects/511bf71f';
  const composerCollapsed = step >= 2;

  return (
    <div className="repro-sim-box">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
          <Terminal size={13} color="#a78bfa" />
          <span>Interactive 3-Step Composer State-Machine Simulator</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setStep(0)}
            title="Reset simulator to initial state"
          >
            <RotateCcw size={11} />
            Reset
          </button>
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn ${mode === 'buggy' ? 'active-red' : ''}`}
              onClick={() => handleModeSwitch('buggy')}
            >
              Buggy (Live)
            </button>
            <button
              type="button"
              className={`segmented-btn ${mode === 'fixed' ? 'active-green' : ''}`}
              onClick={() => handleModeSwitch('fixed')}
            >
              Fixed
            </button>
          </div>
        </div>
      </div>

      {/* 3 Click-through Step Buttons */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: 8,
        }}
      >
        <button
          type="button"
          className={`btn btn-sm ${step >= 1 ? 'btn-primary' : ''}`}
          style={{ justifyContent: 'flex-start', padding: '8px 10px', whiteSpace: 'normal', textAlign: 'left' }}
          onClick={() => setStep(1)}
        >
          <Pencil size={12} style={{ flexShrink: 0 }} />
          <span>1. Click pencil on Shot 1 → Video (35 cr)</span>
        </button>

        <button
          type="button"
          className={`btn btn-sm ${step >= 2 ? 'btn-primary' : ''}`}
          style={{ justifyContent: 'flex-start', padding: '8px 10px', whiteSpace: 'normal', textAlign: 'left' }}
          onClick={() => setStep(2)}
        >
          <Sparkles size={12} style={{ flexShrink: 0 }} />
          <span>2. Click Generate (76 cr) → ?editor=true</span>
        </button>

        <button
          type="button"
          className={`btn btn-sm ${
            step === 3 ? (mode === 'buggy' ? '' : 'btn-green') : ''
          }`}
          style={{
            justifyContent: 'flex-start',
            padding: '8px 10px',
            whiteSpace: 'normal',
            textAlign: 'left',
            borderColor: step === 3 && mode === 'buggy' ? '#f87171' : undefined,
            background: step === 3 && mode === 'buggy' ? 'rgba(248,113,113,0.16)' : undefined,
            color: step === 3 && mode === 'buggy' ? '#fecaca' : undefined,
          }}
          onClick={() => setStep(3)}
        >
          <Send size={12} style={{ flexShrink: 0 }} />
          <span>3. Click “Assemble on timeline” chip</span>
        </button>
      </div>

      {/* State telemetry readout */}
      <div
        className="mono"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: 8,
          fontSize: 11,
        }}
      >
        <div style={{ padding: '7px 9px', borderRadius: 7, background: '#111116', border: '1px solid var(--border)' }}>
          <div style={{ fontSize: 9.5, color: 'var(--text-2)' }}>ROUTE</div>
          <div style={{ color: 'var(--text-0)', marginTop: 2 }}>{routePath}</div>
        </div>
        <div style={{ padding: '7px 9px', borderRadius: 7, background: '#111116', border: '1px solid var(--border)' }}>
          <div style={{ fontSize: 9.5, color: 'var(--text-2)' }}>COMPOSER PANEL</div>
          <div style={{ color: 'var(--text-0)', marginTop: 2 }}>
            {composerCollapsed ? 'collapsed (hidden behind editor)' : 'expanded'}
          </div>
        </div>
        <div
          style={{
            padding: '7px 9px',
            borderRadius: 7,
            background: '#111116',
            border: `1px solid ${
              step >= 2 && mode === 'buggy' ? 'rgba(248,113,113,0.45)' : 'var(--border)'
            }`,
          }}
        >
          <div style={{ fontSize: 9.5, color: 'var(--text-2)' }}>ACTIVE COMPOSER MODE</div>
          <div
            style={{
              color:
                step >= 2 && mode === 'buggy'
                  ? '#fca5a5'
                  : step >= 2 && mode === 'fixed'
                    ? '#6ee7b7'
                    : 'var(--text-0)',
              marginTop: 2,
              fontWeight: 600,
            }}
          >
            {composerMode}
          </div>
        </div>
      </div>

      {/* Outcome Banner */}
      <div
        style={{
          padding: '10px 12px',
          borderRadius: 8,
          fontSize: 12,
          border: `1px solid ${
            step === 3
              ? mode === 'buggy'
                ? 'rgba(248,113,113,0.45)'
                : 'rgba(52,211,153,0.4)'
              : 'var(--border)'
          }`,
          background:
            step === 3
              ? mode === 'buggy'
                ? 'rgba(248,113,113,0.1)'
                : 'rgba(52,211,153,0.08)'
              : '#101014',
        }}
      >
        {step === 0 && (
          <span style={{ color: 'var(--text-1)' }}>
            Click steps <strong>1 → 2 → 3</strong> to reproduce how a stale Video generation mode hijacks Lumi suggestion chips.
          </span>
        )}
        {step === 1 && (
          <span style={{ color: 'var(--text-1)' }}>
            Composer switched to <strong className="mono">video_edit (35 cr)</strong> to edit Shot 1. Now click <strong>Step 2</strong>.
          </span>
        )}
        {step === 2 && mode === 'buggy' && (
          <span style={{ color: '#fde68a' }}>
            Editor opened (<code className="mono">?editor=true</code>) and collapsed the composer — but{' '}
            <code className="mono">composerMode</code> stayed stuck on <strong>video_edit (35 cr)</strong>! Now click <strong>Step 3</strong>.
          </span>
        )}
        {step === 2 && mode === 'fixed' && (
          <span style={{ color: '#a7f3d0' }}>
            Editor opened (<code className="mono">?editor=true</code>). Route transition automatically reset{' '}
            <code className="mono">composerMode → &quot;chat&quot;</code>. Now click <strong>Step 3</strong>.
          </span>
        )}
        {step === 3 && mode === 'buggy' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#fecaca' }}>
            <AlertOctagon size={15} color="#f87171" style={{ flexShrink: 0 }} />
            <span>
              <strong>HIJACKED (35 cr paywall / unintended video regen):</strong> Suggestion chip
              routed through hidden <code className="mono">video_edit</code> composer → fired{' '}
              <code className="mono">POST /generations/video (35 cr)</code> instead of Lumi timeline assembly!
            </span>
          </div>
        )}
        {step === 3 && mode === 'fixed' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#d1fae5' }}>
            <CheckCircle2 size={15} color="#34d399" style={{ flexShrink: 0 }} />
            <span>
              <strong>CLEAN DISPATCH (0 cr):</strong> Suggestion chip bypassed composer mode and
              called <code className="mono">sendLumiMessage(&quot;Assemble on timeline&quot;)</code>{' '}
              directly — Lumi assembled v1 timeline without touching credits.
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Repro 3: Transient 10s Poll Timeout Strands Completed generation.plan      */
/* -------------------------------------------------------------------------- */
const PollTimeoutSimulator: React.FC = () => {
  const [mode, setMode] = useState<SimMode>('buggy');
  // Start at final tick (4) so the contrast is immediately visible, with Replay button
  const [tick, setTick] = useState<number>(4);
  const [running, setRunning] = useState<boolean>(false);
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  };

  useEffect(() => () => clearTimers(), []);

  const replay = () => {
    clearTimers();
    setRunning(true);
    setTick(1);
    const t2 = window.setTimeout(() => setTick(2), 450);
    const t3 = window.setTimeout(() => setTick(3), 950);
    const t4 = window.setTimeout(() => {
      setTick(4);
      setRunning(false);
    }, 1500);
    timersRef.current = [t2, t3, t4];
  };

  const clientEvents: Array<{ t: string; text: string; tone: 'muted' | 'warn' | 'err' | 'ok' }> = [
    { t: '00.0s', text: 'GET /exchanges/ex_8f2 → 200 { status: "queued" }', tone: 'muted' },
  ];
  if (tick >= 2) {
    clientEvents.push({
      t: '03.0s',
      text: 'GET /exchanges/ex_8f2 → 200 { status: "running" }',
      tone: 'muted',
    });
  }
  if (tick >= 3) {
    clientEvents.push({
      t: '10.0s',
      text: 'GET /exchanges/ex_8f2 → AbortError (10,005ms transient timeout)',
      tone: mode === 'buggy' ? 'err' : 'warn',
    });
  }
  if (tick >= 4) {
    if (mode === 'buggy') {
      clientEvents.push({
        t: '10.1s',
        text: 'FATAL UI STATE: "Lumier service offline" — poller terminated!',
        tone: 'err',
      });
    } else {
      clientEvents.push({
        t: '11.0s',
        text: 'Backoff retry #1 (1000ms) → GET /exchanges/ex_8f2 → 200 { status: "done", plan }',
        tone: 'ok',
      });
    }
  }

  const backendDone = tick >= 3;

  return (
    <div className="repro-sim-box">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
          <Terminal size={13} color="#a78bfa" />
          <span>Interactive Exchange Poller Simulator</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button type="button" className="btn btn-sm" onClick={replay} disabled={running}>
            {running ? <RefreshCw size={11} /> : <Play size={11} />}
            {running ? 'Simulating…' : 'Replay 10s Timeout'}
          </button>
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn ${mode === 'buggy' ? 'active-red' : ''}`}
              onClick={() => setMode('buggy')}
            >
              Buggy (Live)
            </button>
            <button
              type="button"
              className={`segmented-btn ${mode === 'fixed' ? 'active-green' : ''}`}
              onClick={() => setMode('fixed')}
            >
              Fixed
            </button>
          </div>
        </div>
      </div>

      <div className="repro-snippet-grid">
        {/* Client Poller Log */}
        <div
          style={{
            borderRadius: 8,
            padding: 10,
            background: '#0d0d12',
            border: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <span className="kpi-label">Client Poller &amp; UI Banner</span>
          <div className="mono" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
            {clientEvents.map((ev, i) => (
              <div
                key={i}
                style={{
                  color:
                    ev.tone === 'err'
                      ? '#fca5a5'
                      : ev.tone === 'warn'
                        ? '#fde68a'
                        : ev.tone === 'ok'
                          ? '#6ee7b7'
                          : 'var(--text-1)',
                }}
              >
                <span style={{ color: 'var(--text-2)', marginRight: 6 }}>[{ev.t}]</span>
                {ev.text}
              </div>
            ))}
          </div>

          {tick >= 4 && mode === 'buggy' && (
            <div
              style={{
                marginTop: 4,
                padding: '7px 9px',
                borderRadius: 6,
                background: 'rgba(248,113,113,0.14)',
                border: '1px solid rgba(248,113,113,0.4)',
                color: '#fecaca',
                fontSize: 11.5,
                display: 'flex',
                alignItems: 'center',
                gap: 7,
              }}
            >
              <WifiOff size={13} color="#f87171" />
              <span>UI locked on “Lumier service offline” — user retries &amp; duplicates turn.</span>
            </div>
          )}

          {tick >= 4 && mode === 'fixed' && (
            <div
              style={{
                marginTop: 4,
                padding: '7px 9px',
                borderRadius: 6,
                background: 'rgba(52,211,153,0.12)',
                border: '1px solid rgba(52,211,153,0.35)',
                color: '#d1fae5',
                fontSize: 11.5,
                display: 'flex',
                alignItems: 'center',
                gap: 7,
              }}
            >
              <CheckCircle2 size={13} color="#34d399" />
              <span>Reconciled completed generation.plan card cleanly — zero duplicate turns.</span>
            </div>
          )}
        </div>

        {/* Backend Truth Panel */}
        <div
          style={{
            borderRadius: 8,
            padding: 10,
            background: '#0d0d12',
            border: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="kpi-label">Actual Backend Exchange Record</span>
            <span className={`badge ${backendDone ? 'badge-ok' : 'badge-neutral'}`} style={{ fontSize: 10 }}>
              {backendDone ? 'status: "done"' : 'status: "running"'}
            </span>
          </div>
          <pre className="code-block" style={{ fontSize: 10.5, padding: 8 }}>
            {JSON.stringify(
              {
                exchange_id: 'ex_8f2',
                status: backendDone ? 'done' : 'running',
                generation_plan: backendDone
                  ? { shots: 2, musicTracks: 1, estimatedCredits: 76, readyForConfirm: true }
                  : null,
                client_mounted_card: tick >= 4 && mode === 'fixed',
              },
              null,
              2
            )}
          </pre>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Main StudioReproLab View                                                   */
/* -------------------------------------------------------------------------- */
export const StudioReproLab: React.FC<StudioReproLabProps> = ({ repros }) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyAfter = async (repro: StudioBugRepro) => {
    try {
      await navigator.clipboard.writeText(repro.afterSnippet);
      setCopiedId(repro.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === repro.id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Constructive Engineer-to-Engineer Header */}
      <section className="card">
        <div className="card-body" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                background: 'var(--purple-dim)',
                border: '1px solid rgba(139,124,246,0.35)',
                color: '#c4b5fd',
                display: 'grid',
                placeItems: 'center',
                flexShrink: 0,
              }}
            >
              <FlaskConical size={16} />
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-0)' }}>
                app.lumier.ai Studio Bug Repro Lab ({repros.length} Live Captures)
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-1)', lineHeight: 1.5, marginTop: 2 }}>
                Minimal deterministic state-machine repros captured during hands-on studio testing
                on <code className="mono">app.lumier.ai</code>. Toggle between{' '}
                <strong>Buggy (Live)</strong> and <strong>Fixed</strong> inside each card to
                experience the exact edge case and inspect the proposed TypeScript patch.
              </div>
            </div>
          </div>
          <span className="badge badge-purple">Constructive Repro · Zero Live Side Effects</span>
        </div>
      </section>

      {/* Repro Cards */}
      <div className="studio-repro-grid">
        {repros.map((repro) => (
          <article key={repro.id} className="card">
            <div className="card-header" style={{ flexWrap: 'wrap' }}>
              <div className="card-title">
                <span className="badge badge-neutral">#{repro.number}</span>
                <Bug size={14} color={repro.severity === 'high' ? '#f87171' : '#fbbf24'} />
                <span>{repro.title}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="badge badge-neutral">{repro.surface}</span>
                <span
                  className={`badge ${repro.severity === 'high' ? 'badge-error' : 'badge-warning'}`}
                >
                  {repro.severity.toUpperCase()}
                </span>
              </div>
            </div>

            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Engineer breakdown */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 10,
                }}
              >
                <div
                  style={{
                    padding: '10px 11px',
                    borderRadius: 8,
                    background: 'var(--bg-2)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div className="kpi-label" style={{ marginBottom: 4 }}>
                    Observed Behavior
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-0)', lineHeight: 1.48 }}>
                    {repro.observed}
                  </div>
                </div>
                <div
                  style={{
                    padding: '10px 11px',
                    borderRadius: 8,
                    background: 'var(--bg-2)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div className="kpi-label" style={{ marginBottom: 4 }}>
                    Root Cause
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-1)', lineHeight: 1.48 }}>
                    {repro.rootCause}
                  </div>
                </div>
                <div
                  style={{
                    padding: '10px 11px',
                    borderRadius: 8,
                    background: 'var(--bg-2)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div className="kpi-label" style={{ marginBottom: 4 }}>
                    Creator Impact
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-1)', lineHeight: 1.48 }}>
                    {repro.impact}
                  </div>
                </div>
              </div>

              {/* Interactive Live State-Machine Simulator */}
              {repro.interactiveKind === 'explore-422' && <Explore422Simulator />}
              {repro.interactiveKind === 'composer-hijack' && <ComposerHijackSimulator />}
              {repro.interactiveKind === 'poll-timeout' && <PollTimeoutSimulator />}

              {/* Side-by-side Before / After TypeScript Snippets */}
              <div className="repro-snippet-grid">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span className="badge badge-error" style={{ fontSize: 10 }}>
                      Before (Current Bug)
                    </span>
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-2)' }}>
                      {repro.screenshotCaption}
                    </span>
                  </div>
                  <pre className="code-block">{repro.beforeSnippet}</pre>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span className="badge badge-ok" style={{ fontSize: 10 }}>
                      After (Proposed TypeScript Fix)
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      style={{ padding: '2px 7px', fontSize: 11 }}
                      onClick={() => handleCopyAfter(repro)}
                    >
                      {copiedId === repro.id ? <Check size={11} /> : <Copy size={11} />}
                      {copiedId === repro.id ? 'Copied' : 'Copy Patch'}
                    </button>
                  </div>
                  <pre className="code-block">{repro.afterSnippet}</pre>
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};
