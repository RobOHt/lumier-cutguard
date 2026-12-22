import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Copy,
  Download,
  FileCode2,
  GitCompare,
  Layers,
  MessageSquareCode,
  MinusCircle,
  PencilLine,
  PlusCircle,
} from 'lucide-react';
import {
  diffRevisions,
  formatMicroseconds,
  formatTimecode,
  generateLumiPatchPrompt,
  type FixturePreset,
  type LumierTimelineDocument,
  type RepairResult,
  type RevisionDiff,
} from '../engine';

export interface RevisionDiffViewProps {
  presets: FixturePreset[];
  activePresetId: string;
  activeOriginalDoc: LumierTimelineDocument;
  activePresetLabel: string;
  activeRepairResult: RepairResult;
  customPreset: FixturePreset | null;
}

interface DiffOption {
  id: string;
  label: string;
  doc: LumierTimelineDocument;
  lumierPillSummary: string;
}

type DeltaFilter = 'all' | 'added' | 'modified' | 'removed';

export const RevisionDiffView: React.FC<RevisionDiffViewProps> = ({
  presets,
  activePresetId,
  activeOriginalDoc,
  activePresetLabel,
  activeRepairResult,
  customPreset,
}) => {
  const options: DiffOption[] = useMemo(() => {
    const list: DiffOption[] = presets.map((p) => ({
      id: p.id,
      label: `${p.shortLabel} — ${p.label}`,
      doc: p.envelope.document,
      lumierPillSummary: p.lumierPillSummary,
    }));

    if (customPreset) {
      list.push({
        id: customPreset.id,
        label: `Custom — ${customPreset.label}`,
        doc: customPreset.envelope.document,
        lumierPillSummary: customPreset.lumierPillSummary,
      });
    }

    list.push({
      id: '__active_repaired__',
      label: `Active Cut (Repaired · ${activePresetLabel})`,
      doc: activeRepairResult.repaired,
      lumierPillSummary: `CutGuard deterministic patch (${activeRepairResult.changes.length} invariant repairs applied)`,
    });

    return list;
  }, [presets, customPreset, activePresetLabel, activeRepairResult]);

  // Default to comparing v2 -> v3 if available (exposes the real collapsed Lumier chat pill!)
  const defaultFrom = options.find((o) => o.id === 'steam-v2')?.id ?? options[0]?.id ?? '';
  const defaultTo =
    options.find((o) => o.id === 'steam-v3')?.id ??
    options[options.length - 1]?.id ??
    '';

  const [fromId, setFromId] = useState<string>(defaultFrom);
  const [toId, setToId] = useState<string>(defaultTo);
  const [filter, setFilter] = useState<DeltaFilter>('all');
  const [copiedKey, setCopiedKey] = useState<'json' | 'prompt' | null>(null);
  const [showPromptPreview, setShowPromptPreview] = useState(false);

  const fromOption = options.find((o) => o.id === fromId) ?? options[0];
  const toOption = options.find((o) => o.id === toId) ?? options[options.length - 1];

  const diff: RevisionDiff | null = useMemo(() => {
    if (!fromOption || !toOption) return null;
    return diffRevisions(fromOption.doc, toOption.doc, fromOption.label, toOption.label);
  }, [fromOption, toOption]);

  const lumiPatchPrompt = useMemo(
    () => generateLumiPatchPrompt(activeRepairResult.beforeReport, activeRepairResult.changes),
    [activeRepairResult]
  );

  const filteredDeltas = useMemo(() => {
    if (!diff) return [];
    if (filter === 'all') return diff.itemDeltas;
    return diff.itemDeltas.filter((d) => d.kind === filter);
  }, [diff, filter]);

  const copyText = async (text: string, key: 'json' | 'prompt') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Fallback for restricted clipboard contexts
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    }
  };

  const handleDownloadJson = () => {
    const jsonStr = JSON.stringify(activeRepairResult.repaired, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lumier-cutguard-repaired-${activeOriginalDoc.projectId.slice(0, 8)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const setQuickCompare = (aId: string, bId: string) => {
    const foundA = options.find((o) => o.id === aId);
    const foundB = options.find((o) => o.id === bId);
    if (foundA && foundB) {
      setFromId(foundA.id);
      setToId(foundB.id);
    }
  };

  if (!diff || !fromOption || !toOption) return null;

  const fromDur = fromOption.doc.sequence.settings.duration;
  const toDur = toOption.doc.sequence.settings.duration;
  const durDeltaSign = diff.durationDeltaUs > 0 ? '+' : diff.durationDeltaUs < 0 ? '-' : '';
  const durDeltaFormatted =
    diff.durationDeltaUs === 0
      ? '0.00s'
      : `${durDeltaSign}${(Math.abs(diff.durationDeltaUs) / 1_000_000).toFixed(2)}s`;

  const grouped: Record<'added' | 'modified' | 'removed', RevisionDiff['itemDeltas']> = {
    added: filteredDeltas.filter((d) => d.kind === 'added'),
    modified: filteredDeltas.filter((d) => d.kind === 'modified'),
    removed: filteredDeltas.filter((d) => d.kind === 'removed'),
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Revision Picker + Export Toolbar */}
      <section className="card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="card-title">
            <GitCompare size={15} color="#a78bfa" />
            <span>Visual Revision Diff</span>
            <span className="badge badge-neutral" style={{ fontSize: 10.5 }}>
              schemaVersion 4 AST
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setQuickCompare('steam-v1', 'steam-v2')}
            >
              v1 → v2
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setQuickCompare('steam-v2', 'steam-v3')}
            >
              v2 → v3
            </button>
            <button
              type="button"
              className="btn btn-sm btn-green"
              onClick={() => setQuickCompare(activePresetId, '__active_repaired__')}
            >
              {activePresetLabel} → Repaired
            </button>
          </div>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Selector controls */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
              gap: 10,
              alignItems: 'end',
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span className="kpi-label">Base Revision (From)</span>
              <select
                className="form-select"
                value={fromOption.id}
                onChange={(e) => setFromId(e.target.value)}
              >
                {options.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              className="btn"
              onClick={() => {
                setFromId(toOption.id);
                setToId(fromOption.id);
              }}
              title="Swap base and target revisions"
              style={{ height: 34 }}
            >
              <ArrowLeftRight size={14} />
            </button>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span className="kpi-label">Target Revision (To)</span>
              <select
                className="form-select"
                value={toOption.id}
                onChange={(e) => setToId(e.target.value)}
              >
                {options.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Contrast: Lumier Collapsed Chat Pill vs CutGuard Structural Diff */}
          <div className="diff-grid">
            <div
              style={{
                padding: 12,
                borderRadius: 10,
                background: '#09090b',
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="kpi-label">Lumier Collapsed Chat Pill</span>
                <span className="badge badge-neutral" style={{ fontSize: 10 }}>
                  Opaque summary
                </span>
              </div>
              <div
                style={{
                  display: 'inline-flex',
                  alignSelf: 'flex-start',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 11px',
                  borderRadius: 999,
                  background: '#1c1c24',
                  border: '1px solid #30303d',
                  color: '#c4c4d0',
                  fontSize: 12.5,
                  fontWeight: 500,
                }}
              >
                {toOption.lumierPillSummary}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-2)', lineHeight: 1.45 }}>
                Collapsed edit pills hide handle underflows, dropped{' '}
                <code className="mono" style={{ color: 'var(--text-1)' }}>linkedGroupId</code> pairs,
                clip-split ducking cliffs, and microsecond timing shifts.
              </div>
            </div>

            <div
              style={{
                padding: 12,
                borderRadius: 10,
                background: 'rgba(139, 124, 246, 0.06)',
                border: '1px solid rgba(139, 124, 246, 0.28)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="kpi-label" style={{ color: '#c4b5fd' }}>
                  CutGuard Structural Multi-Track Diff
                </span>
                <span className="badge badge-purple" style={{ fontSize: 10 }}>
                  Exact field deltas
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span className="badge badge-neutral">
                  Duration: {formatTimecode(fromDur)} → {formatTimecode(toDur)} ({durDeltaFormatted})
                </span>
                {diff.tracksAdded.map((t) => (
                  <span key={`add-${t}`} className="badge badge-ok">
                    + Track {t}
                  </span>
                ))}
                {diff.tracksRemoved.map((t) => (
                  <span key={`rem-${t}`} className="badge badge-error">
                    - Track {t}
                  </span>
                ))}
              </div>
              <div
                className="mono"
                style={{
                  display: 'flex',
                  gap: 10,
                  flexWrap: 'wrap',
                  fontSize: 11,
                  color: 'var(--text-1)',
                }}
              >
                <span>+{diff.stats.added} added</span>
                <span>~{diff.stats.modified} modified</span>
                <span>-{diff.stats.removed} removed</span>
                {diff.stats.moved > 0 && <span>· {diff.stats.moved} moved</span>}
                {diff.stats.trimmed > 0 && <span>· {diff.stats.trimmed} trimmed</span>}
                {diff.stats.unlinked > 0 && (
                  <span style={{ color: '#fbbf24' }}>· {diff.stats.unlinked} unlinked</span>
                )}
                {diff.stats.audioChanged > 0 && <span>· {diff.stats.audioChanged} audio</span>}
                {diff.stats.textChanged > 0 && <span>· {diff.stats.textChanged} text</span>}
                <span style={{ color: 'var(--text-2)' }}>
                  (Δ {formatMicroseconds(diff.durationDeltaUs)})
                </span>
              </div>
            </div>
          </div>

          {/* Export Toolbar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              paddingTop: 10,
              borderTop: '1px solid var(--border)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() =>
                  copyText(JSON.stringify(activeRepairResult.repaired, null, 2), 'json')
                }
              >
                {copiedKey === 'json' ? <Check size={12} /> : <Copy size={12} />}
                {copiedKey === 'json' ? 'Copied JSON!' : 'Copy Repaired schemaVersion 4 JSON'}
              </button>

              <button type="button" className="btn btn-sm" onClick={handleDownloadJson}>
                <Download size={12} />
                Download JSON
              </button>

              <button
                type="button"
                className="btn btn-sm btn-green"
                onClick={() => copyText(lumiPatchPrompt, 'prompt')}
              >
                {copiedKey === 'prompt' ? <Check size={12} /> : <MessageSquareCode size={12} />}
                {copiedKey === 'prompt'
                  ? 'Copied Prompt!'
                  : 'Copy Lumi / MCP Repair Prompt'}
              </button>
            </div>

            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setShowPromptPreview((v) => !v)}
            >
              <FileCode2 size={12} />
              {showPromptPreview ? 'Hide Prompt Preview' : 'Preview Lumi / MCP Prompt'}
            </button>
          </div>

          {showPromptPreview && (
            <pre className="code-block" style={{ whiteSpace: 'pre-wrap' }}>
              {lumiPatchPrompt}
            </pre>
          )}
        </div>
      </section>

      {/* Per-Item & Transition Deltas */}
      <section className="card">
        <div className="card-header" style={{ flexWrap: 'wrap' }}>
          <div className="card-title">
            <Layers size={14} color="var(--text-1)" />
            <span>Per-Item Timeline Deltas</span>
            <span className="badge badge-neutral">{diff.itemDeltas.length} items</span>
          </div>

          <div className="segmented">
            {(['all', 'added', 'modified', 'removed'] as const).map((tab) => {
              const count =
                tab === 'all'
                  ? diff.itemDeltas.length
                  : diff.itemDeltas.filter((d) => d.kind === tab).length;
              return (
                <button
                  key={tab}
                  type="button"
                  className={`segmented-btn ${filter === tab ? 'active' : ''}`}
                  onClick={() => setFilter(tab)}
                >
                  {tab[0].toUpperCase() + tab.slice(1)} ({count})
                </button>
              );
            })}
          </div>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {filteredDeltas.length === 0 ? (
            <div style={{ padding: '20px 8px', textAlign: 'center', color: 'var(--text-2)', fontSize: 12.5 }}>
              No item differences match this filter between these two revisions.
            </div>
          ) : (
            (['added', 'modified', 'removed'] as const).map((groupKind) => {
              const items = grouped[groupKind];
              if (items.length === 0) return null;

              const headingMeta =
                groupKind === 'added'
                  ? { label: 'Added Items', color: '#34d399', icon: <PlusCircle size={13} /> }
                  : groupKind === 'modified'
                    ? { label: 'Modified Items', color: '#fbbf24', icon: <PencilLine size={13} /> }
                    : { label: 'Removed Items', color: '#f87171', icon: <MinusCircle size={13} /> };

              return (
                <div key={groupKind} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12,
                      fontWeight: 600,
                      color: headingMeta.color,
                    }}
                  >
                    {headingMeta.icon}
                    <span>
                      {headingMeta.label} ({items.length})
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {items.map((delta) => (
                      <div
                        key={`${delta.kind}-${delta.itemId}`}
                        style={{
                          border: '1px solid var(--border)',
                          borderRadius: 9,
                          padding: 11,
                          background: 'var(--bg-2)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                            <span
                              className={`badge ${
                                delta.kind === 'added'
                                  ? 'badge-ok'
                                  : delta.kind === 'removed'
                                    ? 'badge-error'
                                    : 'badge-warning'
                              }`}
                              style={{ fontSize: 10 }}
                            >
                              {delta.kind.toUpperCase()}
                            </span>
                            <span className="badge badge-neutral" style={{ fontSize: 10 }}>
                              {delta.trackId}
                            </span>
                            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-0)' }}>
                              {delta.name}
                            </span>
                            <span className="mono" style={{ fontSize: 11, color: 'var(--text-2)' }}>
                              {delta.itemId} · {delta.type}
                            </span>
                          </div>
                        </div>

                        {delta.changes.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {delta.changes.map((c, idx) => (
                              <div key={`${c.field}-${idx}`} className="diff-field-row">
                                <span className="mono" style={{ color: 'var(--text-1)', fontWeight: 500 }}>
                                  {c.field}
                                </span>
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 6,
                                    flexWrap: 'wrap',
                                  }}
                                >
                                  <span className="diff-before">{c.before}</span>
                                  <ArrowRight size={11} color="var(--text-2)" />
                                  <span className="diff-after">{c.after}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}

          {/* Transition Deltas */}
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-0)', marginBottom: 8 }}>
              Transition Deltas ({diff.transitionDeltas.length})
            </div>
            {diff.transitionDeltas.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-2)' }}>
                No transition structure changes between selected revisions.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {diff.transitionDeltas.map((td) => (
                  <div
                    key={`${td.kind}-${td.transitionId}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                      padding: '7px 10px',
                      borderRadius: 7,
                      background: '#09090b',
                      border: '1px solid var(--border)',
                      fontSize: 12,
                    }}
                  >
                    <span
                      className={`badge ${
                        td.kind === 'added'
                          ? 'badge-ok'
                          : td.kind === 'removed'
                            ? 'badge-error'
                            : 'badge-warning'
                      }`}
                      style={{ fontSize: 10 }}
                    >
                      {td.kind.toUpperCase()}
                    </span>
                    <span className="mono" style={{ color: 'var(--text-0)', fontWeight: 600 }}>
                      {td.transitionId}
                    </span>
                    <span className="mono" style={{ color: 'var(--text-1)', fontSize: 11.5 }}>
                      {td.detail}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
