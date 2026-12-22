import { useCallback, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  FileJson,
  FlaskConical,
  GitCompare,
  Github,
  Layers,
  ShieldCheck,
  Wand2,
} from 'lucide-react';
import {
  FIXTURE_PRESETS,
  STUDIO_BUG_REPROS,
  formatTimecode,
  lintTimeline,
  repairTimeline,
  type FixturePreset,
  type LumierRevisionEnvelope,
  type LumierTimelineDocument,
  type RepairChange,
  type RuleId,
  type TimelineFinding,
} from './engine';
import { TimelineCanvas } from './components/TimelineCanvas';
import { SafeZonePreview } from './components/SafeZonePreview';
import { FindingsPanel } from './components/FindingsPanel';
import { RevisionDiffView } from './components/RevisionDiffView';
import { StudioReproLab } from './components/StudioReproLab';
import { JsonImporterModal } from './components/JsonImporterModal';

type WorkspaceView = 'workbench' | 'diff' | 'repros';

function getInitialPlayheadForPreset(presetId: string, durationUs: number): number {
  if (presetId === 'steam-v3') return Math.min(3_900_000, durationUs);
  if (presetId === 'steam-v1' || presetId === 'steam-v2') return Math.min(1_200_000, durationUs);
  return Math.min(1_000_000, durationUs);
}

function formatFlooredSeconds(us: number): string {
  const sec = Math.floor(Math.max(0, us) / 1_000_000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function App() {
  const defaultPreset =
    FIXTURE_PRESETS.find((p) => p.id === 'steam-v3') ?? FIXTURE_PRESETS[0];

  const [activeView, setActiveView] = useState<WorkspaceView>('workbench');
  const [customPreset, setCustomPreset] = useState<FixturePreset | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(defaultPreset.id);

  // When workingDoc is null, we are inspecting the original preset doc.
  // When non-null, we are inspecting a deterministically repaired cut.
  const [workingDoc, setWorkingDoc] = useState<LumierTimelineDocument | null>(null);
  const [appliedChanges, setAppliedChanges] = useState<RepairChange[]>([]);

  const [playheadUs, setPlayheadUs] = useState<number>(() =>
    getInitialPlayheadForPreset(
      defaultPreset.id,
      defaultPreset.envelope.document.sequence.settings.duration
    )
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [importerOpen, setImporterOpen] = useState(false);
  const [jsonInspectorOpen, setJsonInspectorOpen] = useState(false);
  const [copiedRawJson, setCopiedRawJson] = useState(false);

  const allPresets = useMemo(
    () => (customPreset ? [...FIXTURE_PRESETS, customPreset] : FIXTURE_PRESETS),
    [customPreset]
  );

  const selectedPreset = useMemo(
    () => allPresets.find((p) => p.id === selectedPresetId) ?? defaultPreset,
    [allPresets, selectedPresetId, defaultPreset]
  );

  // Precompute original lint summaries for every preset pill badge
  const presetReports = useMemo(() => {
    const map = new Map<string, ReturnType<typeof lintTimeline>>();
    for (const p of allPresets) {
      map.set(p.id, lintTimeline(p.envelope.document));
    }
    return map;
  }, [allPresets]);

  const originalDoc = selectedPreset.envelope.document;
  const activeDoc = workingDoc ?? originalDoc;
  const isRepairedView = workingDoc !== null;

  const originalReport = useMemo(
    () => presetReports.get(selectedPreset.id) ?? lintTimeline(originalDoc),
    [presetReports, selectedPreset.id, originalDoc]
  );

  const activeReport = useMemo(
    () => (workingDoc ? lintTimeline(workingDoc) : originalReport),
    [workingDoc, originalReport]
  );

  // Full deterministic repair result for the selected preset (used by Diff & toggle)
  const fullRepairResult = useMemo(() => repairTimeline(originalDoc), [originalDoc]);

  const handleSelectPreset = useCallback(
    (preset: FixturePreset) => {
      setSelectedPresetId(preset.id);
      setWorkingDoc(null);
      setAppliedChanges([]);
      setIsPlaying(false);
      setSelectedFindingId(null);
      setSelectedItemId(null);
      setPlayheadUs(
        getInitialPlayheadForPreset(
          preset.id,
          preset.envelope.document.sequence.settings.duration
        )
      );
    },
    []
  );

  const handleAutoRepairAll = useCallback(() => {
    const res = repairTimeline(originalDoc);
    setWorkingDoc(res.repaired);
    setAppliedChanges(res.changes);
    setSelectedFindingId(null);
  }, [originalDoc]);

  const handleRevertOriginal = useCallback(() => {
    setWorkingDoc(null);
    setAppliedChanges([]);
    setSelectedFindingId(null);
  }, []);

  const handleFixSingleRule = useCallback(
    (ruleId: RuleId) => {
      const base = workingDoc ?? originalDoc;
      const res = repairTimeline(base, [ruleId]);
      if (res.changes.length === 0) return;
      setWorkingDoc(res.repaired);
      setAppliedChanges((prev) => [...prev, ...res.changes]);
      setSelectedFindingId(null);
    },
    [workingDoc, originalDoc]
  );

  const handleJumpToTime = useCallback((us: number, finding?: TimelineFinding) => {
    setIsPlaying(false);
    setPlayheadUs(us);
    if (finding) {
      setSelectedFindingId(finding.id);
      if (finding.itemIds.length > 0) {
        setSelectedItemId(finding.itemIds[0]);
      }
    }
  }, []);

  const handleSelectFinding = useCallback((finding: TimelineFinding) => {
    setSelectedFindingId(finding.id);
    if (finding.itemIds.length > 0) {
      setSelectedItemId(finding.itemIds[0]);
    }
  }, []);

  const handleImportJson = useCallback(
    (doc: LumierTimelineDocument, label: string, envelope?: LumierRevisionEnvelope) => {
      const imported: FixturePreset = {
        id: 'custom-imported',
        label,
        shortLabel: 'Custom',
        revisionNumber: envelope?.revision_number ?? 0,
        prompt: 'Imported external Lumier schemaVersion 4 timeline document.',
        lumiClaim: 'Imported via Paste Lumier JSON.',
        lumierPillSummary: envelope
          ? `Imported revision #${envelope.revision_number} (${envelope.source})`
          : 'Imported raw schemaVersion 4 document',
        capturedLive: false,
        envelope: envelope ?? {
          revision_number: 0,
          schema_version: doc.schemaVersion,
          document_hash: 'imported-local',
          source: 'manual',
          created_at: doc.metadata.updatedAt,
          document: doc,
        },
      };
      setCustomPreset(imported);
      setSelectedPresetId(imported.id);
      setWorkingDoc(null);
      setAppliedChanges([]);
      setIsPlaying(false);
      setSelectedFindingId(null);
      setSelectedItemId(null);
      setPlayheadUs(Math.min(1_000_000, doc.sequence.settings.duration));
      setActiveView('workbench');
    },
    []
  );

  const rawJsonText = useMemo(
    () => (jsonInspectorOpen ? JSON.stringify(activeDoc, null, 2) : ''),
    [jsonInspectorOpen, activeDoc]
  );

  const handleCopyRawJson = async () => {
    const text = JSON.stringify(activeDoc, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRawJson(true);
      window.setTimeout(() => setCopiedRawJson(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const scoreColor =
    activeReport.score >= 90
      ? 'var(--green)'
      : activeReport.score >= 65
        ? 'var(--amber)'
        : 'var(--red)';
  const scoreDelta = activeReport.score - originalReport.score;
  const hasSubsecondDuration = activeReport.metrics.durationUs % 1_000_000 !== 0;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Top Bar */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden>
            <ShieldCheck size={16} strokeWidth={2.4} />
          </div>
          <div>
            <div className="brand-title">Lumier CutGuard</div>
            <div className="brand-sub">schemaVersion 4 · Deterministic Verifier &amp; Repair</div>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="Primary workspace views">
          <button
            type="button"
            className={`nav-tab ${activeView === 'workbench' ? 'active' : ''}`}
            onClick={() => setActiveView('workbench')}
          >
            <Layers size={14} />
            <span>Workbench</span>
          </button>

          <button
            type="button"
            className={`nav-tab ${activeView === 'diff' ? 'active' : ''}`}
            onClick={() => {
              setIsPlaying(false);
              setActiveView('diff');
            }}
          >
            <GitCompare size={14} />
            <span>Visual Diff</span>
          </button>

          <button
            type="button"
            className={`nav-tab ${activeView === 'repros' ? 'active' : ''}`}
            onClick={() => {
              setIsPlaying(false);
              setActiveView('repros');
            }}
          >
            <FlaskConical size={14} />
            <span>Studio Repro Lab</span>
            <span className="badge badge-purple" style={{ fontSize: 10, padding: '1px 6px' }}>
              {STUDIO_BUG_REPROS.length}
            </span>
          </button>
        </nav>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setImporterOpen(true)}
          >
            <FileJson size={13} />
            <span>Paste Lumier JSON</span>
          </button>
          <a
            href="https://github.com/RobOHt/lumier-cutguard"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm"
            style={{ textDecoration: 'none' }}
          >
            <Github size={13} />
            <span>GitHub</span>
          </a>
        </div>
      </header>

      {/* Preset Switcher Bar */}
      {activeView !== 'repros' && (
        <div className="preset-bar">
          <div className="preset-pills" role="group" aria-label="Revision presets">
            {allPresets.map((preset) => {
              const r = presetReports.get(preset.id);
              const isSelected = preset.id === selectedPreset.id;
              return (
                  <button
                  key={preset.id}
                  type="button"
                  className={`preset-pill ${isSelected ? 'active' : ''}`}
                  onClick={() => handleSelectPreset(preset)}
                  title={preset.label}
                >
                  <span style={{ fontWeight: 600 }}>{preset.shortLabel}</span>
                  {r && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {r.errors > 0 && (
                        <span className="badge badge-error" style={{ fontSize: 10, padding: '1px 5px' }}>
                          {r.errors}E
                        </span>
                      )}
                      {r.warnings > 0 && (
                        <span className="badge badge-warning" style={{ fontSize: 10, padding: '1px 5px' }}>
                          {r.warnings}W
                        </span>
                      )}
                      {r.errors === 0 && r.warnings === 0 && (
                        <span className="badge badge-ok" style={{ fontSize: 10, padding: '1px 5px' }}>
                          OK
                        </span>
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Original vs Auto-Repaired segmented toggle */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="segmented" role="group" aria-label="Original or Auto-Repaired cut view">
              <button
                type="button"
                className={`segmented-btn ${!isRepairedView ? 'active' : ''}`}
                onClick={handleRevertOriginal}
              >
                Original
              </button>
              <button
                type="button"
                className={`segmented-btn ${isRepairedView ? 'active-green' : ''}`}
                onClick={handleAutoRepairAll}
                disabled={fullRepairResult.changes.length === 0 && !isRepairedView}
              >
                <Wand2 size={11} />
                <span>Auto-Repaired</span>
                {fullRepairResult.changes.length > 0 && (
                  <span className="mono" style={{ fontSize: 10, opacity: 0.9 }}>
                    ({fullRepairResult.changes.length})
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Container */}
      <main className="workbench">
        {/* KPI Summary Strip (Workbench & Diff) */}
        {activeView === 'workbench' && (
          <>
            <section className="kpi-strip" aria-label="Timeline verification KPIs">
              <div className="kpi-tile">
                <span className="kpi-label">Cut Health Score</span>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                  <span className="kpi-value" style={{ color: scoreColor }}>
                    {activeReport.score}
                  </span>
                  <span className="mono" style={{ fontSize: 12, color: 'var(--text-2)' }}>
                    / 100
                  </span>
                  {isRepairedView && scoreDelta > 0 && (
                    <span className="badge badge-ok" style={{ fontSize: 10 }}>
                      +{scoreDelta} repaired
                    </span>
                  )}
                </div>
                <span className="kpi-sub">
                  {activeReport.passedRules} of {activeReport.totalRules} invariants passing
                </span>
              </div>

              <div className="kpi-tile">
                <span className="kpi-label">Blocking Errors</span>
                <span
                  className="kpi-value"
                  style={{ color: activeReport.errors > 0 ? 'var(--red)' : 'var(--green)' }}
                >
                  {activeReport.errors}
                </span>
                <span className="kpi-sub">
                  {activeReport.errors > 0
                    ? 'Handle underflow / step cliff / collision'
                    : 'Zero blocking render defects'}
                </span>
              </div>

              <div className="kpi-tile">
                <span className="kpi-label">Warnings</span>
                <span
                  className="kpi-value"
                  style={{ color: activeReport.warnings > 0 ? 'var(--amber)' : 'var(--text-0)' }}
                >
                  {activeReport.warnings}
                </span>
                <span className="kpi-sub">
                  {activeReport.infos} info · {activeReport.metrics.unlinkedAvPairs} unlinked A/V
                </span>
              </div>

              <div className="kpi-tile">
                <span className="kpi-label">Exact Duration</span>
                <span className="kpi-value">
                  {formatTimecode(activeReport.metrics.durationUs)}
                </span>
                <span className="kpi-sub mono" style={{ fontSize: 11 }}>
                  {activeReport.metrics.durationUs.toLocaleString()} µs
                  {hasSubsecondDuration
                    ? ` · Player: ${formatFlooredSeconds(activeReport.metrics.durationUs)}`
                    : ''}
                </span>
              </div>

              <div className="kpi-tile">
                <span className="kpi-label">Tracks / Items / Keyframes</span>
                <span className="kpi-value">
                  {activeReport.metrics.trackCount} / {activeReport.metrics.itemCount} /{' '}
                  {activeReport.metrics.keyframeCount}
                </span>
                <span className="kpi-sub">
                  {activeReport.metrics.transitionCount}{' '}
                  {activeReport.metrics.transitionCount === 1 ? 'transition' : 'transitions'} ·{' '}
                  {isRepairedView ? 'Repaired view' : `Rev #${selectedPreset.revisionNumber}`}
                </span>
              </div>
            </section>

            {/* Top 2-Column Layout: SafeZonePreview (left) + FindingsPanel (right) */}
            <div className="top-grid">
              <SafeZonePreview
                doc={activeDoc}
                report={activeReport}
                playheadUs={playheadUs}
              />

              <FindingsPanel
                report={activeReport}
                originalReport={originalReport}
                activeDoc={activeDoc}
                activePreset={selectedPreset.id === 'custom-imported' ? null : selectedPreset}
                isRepairedView={isRepairedView}
                appliedChanges={appliedChanges}
                selectedFindingId={selectedFindingId}
                onAutoRepairAll={handleAutoRepairAll}
                onRevertOriginal={handleRevertOriginal}
                onFixRule={handleFixSingleRule}
                onJumpToTime={handleJumpToTime}
              />
            </div>

            {/* Full-Width Interactive Multi-Track Timeline Canvas */}
            <TimelineCanvas
              doc={activeDoc}
              report={activeReport}
              playheadUs={playheadUs}
              isPlaying={isPlaying}
              selectedFindingId={selectedFindingId}
              selectedItemId={selectedItemId}
              onPlayheadChange={setPlayheadUs}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onSelectFinding={handleSelectFinding}
              onSelectItem={setSelectedItemId}
            />

            {/* Collapsible Raw schemaVersion 4 JSON Inspector */}
            <section className="card">
              <div
                className="card-header"
                style={{ cursor: 'pointer', userSelect: 'none' }}
                onClick={() => setJsonInspectorOpen((v) => !v)}
              >
                <div className="card-title">
                  {jsonInspectorOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <Code2 size={14} color="var(--text-1)" />
                  <span>Raw schemaVersion 4 JSON Inspector</span>
                  <span className="badge badge-neutral" style={{ fontSize: 10 }}>
                    {isRepairedView ? 'Repaired Cut' : selectedPreset.shortLabel}
                  </span>
                </div>

                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCopyRawJson();
                  }}
                >
                  {copiedRawJson ? <Check size={12} /> : <Copy size={12} />}
                  {copiedRawJson ? 'Copied!' : 'Copy JSON'}
                </button>
              </div>

              {jsonInspectorOpen && (
                <div className="card-body">
                  <pre className="code-block" style={{ maxHeight: 360, overflowY: 'auto' }}>
                    {rawJsonText}
                  </pre>
                </div>
              )}
            </section>
          </>
        )}

        {/* Visual Revision Diff View */}
        {activeView === 'diff' && (
          <RevisionDiffView
            presets={FIXTURE_PRESETS}
            activePresetId={selectedPreset.id}
            activeOriginalDoc={originalDoc}
            activePresetLabel={selectedPreset.shortLabel}
            activeRepairResult={fullRepairResult}
            customPreset={customPreset}
          />
        )}

        {/* Studio Bug Repro Lab View */}
        {activeView === 'repros' && <StudioReproLab repros={STUDIO_BUG_REPROS} />}
      </main>

      {/* JSON Importer Modal */}
      <JsonImporterModal
        isOpen={importerOpen}
        onClose={() => setImporterOpen(false)}
        onImport={handleImportJson}
      />
    </div>
  );
}

export default App;
