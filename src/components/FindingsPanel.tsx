import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Crosshair,
  Info,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Wand2,
  XCircle,
} from 'lucide-react';
import {
  evaluateIntent,
  formatTimecode,
  type FixturePreset,
  type IntentAssertion,
  type LintReport,
  type LumierTimelineDocument,
  type RepairChange,
  type RuleId,
  type TimelineFinding,
} from '../engine';

export interface FindingsPanelProps {
  report: LintReport;
  originalReport: LintReport;
  activeDoc: LumierTimelineDocument;
  activePreset: FixturePreset | null;
  isRepairedView: boolean;
  appliedChanges: RepairChange[];
  selectedFindingId: string | null;
  onAutoRepairAll: () => void;
  onRevertOriginal: () => void;
  onFixRule: (ruleId: RuleId) => void;
  onJumpToTime: (us: number, finding?: TimelineFinding) => void;
}

const SEVERITY_ORDER: Record<TimelineFinding['severity'], number> = {
  error: 0,
  warning: 1,
  info: 2,
};

function getScoreBadgeClass(score: number): string {
  if (score >= 90) return 'badge-ok';
  if (score >= 65) return 'badge-warning';
  return 'badge-error';
}

export const FindingsPanel: React.FC<FindingsPanelProps> = ({
  report,
  originalReport,
  activeDoc,
  activePreset,
  isRepairedView,
  appliedChanges,
  selectedFindingId,
  onAutoRepairAll,
  onRevertOriginal,
  onFixRule,
  onJumpToTime,
}) => {
  const [activeTab, setActiveTab] = useState<'findings' | 'intent'>('findings');

  const sortedFindings = useMemo(() => {
    return [...report.findings].sort((a, b) => {
      const sev = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
      if (sev !== 0) return sev;
      return a.timeUs - b.timeUs;
    });
  }, [report.findings]);

  const intentAssertions: IntentAssertion[] = useMemo(() => {
    if (!activePreset) return [];
    return evaluateIntent(activeDoc, activePreset);
  }, [activeDoc, activePreset]);

  const passedIntents = useMemo(
    () => intentAssertions.filter((a) => a.passed).length,
    [intentAssertions]
  );

  const hasAutoFixable = useMemo(
    () => report.findings.some((f) => f.autoFixable),
    [report.findings]
  );

  return (
    <section className="card" aria-label="Invariant Findings and Intent Audit">
      {/* Top action bar */}
      <div className="card-header" style={{ flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className={`badge ${getScoreBadgeClass(report.score)}`} style={{ fontSize: 12 }}>
            Score {report.score}/100
          </span>
          <span className={`badge ${report.errors > 0 ? 'badge-error' : 'badge-ok'}`}>
            {report.errors} {report.errors === 1 ? 'Error' : 'Errors'}
          </span>
          <span className={`badge ${report.warnings > 0 ? 'badge-warning' : 'badge-neutral'}`}>
            {report.warnings} {report.warnings === 1 ? 'Warn' : 'Warns'}
          </span>
          {report.infos > 0 && (
            <span className="badge badge-info">{report.infos} Info</span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {isRepairedView && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={onRevertOriginal}
              title="Revert timeline back to original un-repaired revision"
            >
              <RotateCcw size={12} />
              Revert to Original
            </button>
          )}
          {hasAutoFixable && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={onAutoRepairAll}
              title="Apply all deterministic schemaVersion 4 timeline repairs"
            >
              <Wand2 size={12} />
              {isRepairedView ? 'Auto-Repair Remaining' : 'Auto-Repair All'}
            </button>
          )}
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="subtabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'findings'}
          className={`subtab ${activeTab === 'findings' ? 'active' : ''}`}
          onClick={() => setActiveTab('findings')}
        >
          <ShieldCheck size={13} />
          <span>Invariant Findings</span>
          <span className="badge badge-neutral" style={{ fontSize: 10 }}>
            {report.findings.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'intent'}
          className={`subtab ${activeTab === 'intent' ? 'active' : ''}`}
          onClick={() => setActiveTab('intent')}
        >
          <ClipboardCheck size={13} />
          <span>Intent Audit</span>
          {intentAssertions.length > 0 && (
            <span
              className={`badge ${
                passedIntents === intentAssertions.length ? 'badge-ok' : 'badge-error'
              }`}
              style={{ fontSize: 10 }}
            >
              {passedIntents}/{intentAssertions.length} passed
            </span>
          )}
        </button>
      </div>

      {/* Tab Body */}
      <div
        className="card-body"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          maxHeight: 540,
          overflowY: 'auto',
        }}
      >
        {/* Before -> After Repair Summary Banner */}
        {isRepairedView && appliedChanges.length > 0 && (
          <div className="repair-banner">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: '#6ee7b7' }}>
                <Sparkles size={14} />
                <span>
                  Deterministic Repair Summary ({appliedChanges.length}{' '}
                  {appliedChanges.length === 1 ? 'change' : 'changes'})
                </span>
              </div>
              <div className="mono" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                <span style={{ color: 'var(--text-2)' }}>Score</span>
                <span style={{ color: '#fca5a5' }}>{originalReport.score}</span>
                <ArrowRight size={11} color="var(--text-2)" />
                <span style={{ color: '#6ee7b7', fontWeight: 700 }}>{report.score}</span>
                <span style={{ color: 'var(--text-2)', marginLeft: 4 }}>Errors</span>
                <span style={{ color: '#fca5a5' }}>{originalReport.errors}</span>
                <ArrowRight size={11} color="var(--text-2)" />
                <span style={{ color: '#6ee7b7', fontWeight: 700 }}>{report.errors}</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {appliedChanges.map((ch, idx) => (
                <div key={`${ch.ruleId}-${idx}`} className="repair-change-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="mono" style={{ color: '#6ee7b7', fontWeight: 600, fontSize: 10.5 }}>
                      {ch.ruleId}
                    </span>
                    <span style={{ color: 'var(--text-0)' }}>{ch.description}</span>
                  </div>
                  <div
                    className="mono"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      flexWrap: 'wrap',
                      fontSize: 10.5,
                      color: 'var(--text-1)',
                    }}
                  >
                    <span className="diff-before">{ch.before}</span>
                    <ArrowRight size={10} color="var(--text-2)" />
                    <span className="diff-after">{ch.after}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'findings' ? (
          sortedFindings.length === 0 ? (
            <div
              style={{
                border: '1px solid rgba(52, 211, 153, 0.3)',
                background: 'rgba(52, 211, 153, 0.08)',
                borderRadius: 10,
                padding: '22px 16px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: 6,
              }}
            >
              <CheckCircle2 size={24} color="#34d399" />
              <div style={{ fontSize: 13.5, fontWeight: 600, color: '#d1fae5' }}>
                All {report.totalRules} timeline invariants passed
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-1)', maxWidth: 440 }}>
                Zero transition handle underflows, zero audio step cliffs, zero safe-zone caption
                collisions, and full A/V sync integrity verified on schemaVersion 4.
              </div>
            </div>
          ) : (
            sortedFindings.map((finding) => {
              const isSelected = selectedFindingId === finding.id;
              const sevClass =
                finding.severity === 'error'
                  ? 'badge-error'
                  : finding.severity === 'warning'
                    ? 'badge-warning'
                    : 'badge-info';

              return (
                <article
                  key={finding.id}
                  className={`finding-item sev-${finding.severity} ${isSelected ? 'selected' : ''}`}
                >
                  {/* Header line */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span className={`badge ${sevClass}`}>
                        {finding.severity === 'error' ? (
                          <AlertOctagon size={10} />
                        ) : finding.severity === 'warning' ? (
                          <AlertTriangle size={10} />
                        ) : (
                          <Info size={10} />
                        )}
                        {finding.severity.toUpperCase()}
                      </span>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--text-1)', fontWeight: 600 }}>
                        {finding.ruleId}
                      </span>
                      {finding.trackId && (
                        <span className="badge badge-neutral" style={{ fontSize: 10 }}>
                          {finding.trackId}
                        </span>
                      )}
                    </div>

                    {finding.observedInLumier && (
                      <span className="badge badge-purple" style={{ fontSize: 10 }}>
                        Observed live in Lumier
                      </span>
                    )}
                  </div>

                  {/* Title & explanation */}
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-0)', marginBottom: 3 }}>
                      {finding.title}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-1)', lineHeight: 1.48 }}>
                      {finding.summary}
                    </div>
                  </div>

                  {/* Technical detail */}
                  <div
                    className="mono"
                    style={{
                      fontSize: 11,
                      padding: '6px 8px',
                      borderRadius: 6,
                      background: '#09090b',
                      border: '1px solid var(--border)',
                      color: '#d4d4dc',
                      overflowX: 'auto',
                    }}
                  >
                    {finding.technicalDetail}
                  </div>

                  {/* Footer actions */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                      paddingTop: 2,
                    }}
                  >
                    <span style={{ fontSize: 11.5, color: 'var(--text-2)', flex: '1 1 200px' }}>
                      Fix: {finding.suggestedFix}
                    </span>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onJumpToTime(finding.timeUs, finding)}
                      >
                        <Crosshair size={11} />
                        Jump to {formatTimecode(finding.timeUs)}
                      </button>

                      {finding.autoFixable && (
                        <button
                          type="button"
                          className="btn btn-sm btn-green"
                          onClick={() => onFixRule(finding.ruleId)}
                        >
                          <Wand2 size={11} />
                          Fix this rule
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })
          )
        ) : (
          /* Intent Audit Tab */
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {activePreset ? (
              <>
                <div className="intent-prompt-box">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span
                      className="mono"
                      style={{
                        fontSize: 10.5,
                        color: 'var(--text-2)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                      }}
                    >
                      Revision #{activePreset.revisionNumber} · Prompt vs Lumi Claim
                    </span>
                    {activePreset.capturedLive && (
                      <span className="badge badge-purple" style={{ fontSize: 10 }}>
                        Captured live on app.lumier.ai
                      </span>
                    )}
                  </div>

                  <div>
                    <div style={{ fontSize: 11, color: 'var(--text-2)', marginBottom: 2 }}>
                      User Edit Prompt:
                    </div>
                    <div style={{ color: 'var(--text-0)', lineHeight: 1.45 }}>
                      “{activePreset.prompt}”
                    </div>
                  </div>

                  <div
                    style={{
                      borderTop: '1px solid var(--border)',
                      paddingTop: 7,
                    }}
                  >
                    <div style={{ fontSize: 11, color: 'var(--text-2)', marginBottom: 2 }}>
                      Lumi Response Claim:
                    </div>
                    <div style={{ color: '#c4b5fd', lineHeight: 1.45, fontStyle: 'italic' }}>
                      “{activePreset.lumiClaim}”
                    </div>
                  </div>
                </div>

                {intentAssertions.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-2)', padding: '12px 4px' }}>
                    No prompt intent assertions defined for this preset.
                  </div>
                ) : (
                  intentAssertions.map((assertion) => (
                    <div
                      key={assertion.id}
                      className={`intent-card ${
                        assertion.passed
                          ? 'passed'
                          : assertion.severity === 'error'
                            ? 'failed-error'
                            : 'failed-warning'
                      }`}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                          {assertion.passed ? (
                            <CheckCircle2 size={14} color="#34d399" />
                          ) : assertion.severity === 'error' ? (
                            <XCircle size={14} color="#f87171" />
                          ) : (
                            <AlertTriangle size={14} color="#fbbf24" />
                          )}
                          <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-0)' }}>
                            {assertion.label}
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span
                            className={`badge ${
                              assertion.passed
                                ? 'badge-ok'
                                : assertion.severity === 'error'
                                  ? 'badge-error'
                                  : 'badge-warning'
                            }`}
                            style={{ fontSize: 10 }}
                          >
                            {assertion.passed ? 'PASS' : 'FAIL'}
                          </span>
                          {assertion.timeUs !== undefined && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => onJumpToTime(assertion.timeUs!)}
                            >
                              {formatTimecode(assertion.timeUs)}
                            </button>
                          )}
                        </div>
                      </div>

                      <div
                        className="mono"
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                          gap: 8,
                          fontSize: 11,
                          paddingTop: 2,
                        }}
                      >
                        <div
                          style={{
                            padding: '5px 7px',
                            borderRadius: 5,
                            background: '#09090b',
                            border: '1px solid var(--border)',
                          }}
                        >
                          <div style={{ fontSize: 9.5, color: 'var(--text-2)', marginBottom: 2 }}>
                            EXPECTED
                          </div>
                          <div style={{ color: 'var(--text-1)' }}>{assertion.expected}</div>
                        </div>
                        <div
                          style={{
                            padding: '5px 7px',
                            borderRadius: 5,
                            background: '#09090b',
                            border: `1px solid ${
                              assertion.passed
                                ? 'rgba(52, 211, 153, 0.25)'
                                : 'rgba(248, 113, 113, 0.3)'
                            }`,
                          }}
                        >
                          <div style={{ fontSize: 9.5, color: 'var(--text-2)', marginBottom: 2 }}>
                            ACTUAL IN JSON
                          </div>
                          <div style={{ color: assertion.passed ? '#6ee7b7' : '#fca5a5' }}>
                            {assertion.actual}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </>
            ) : (
              <div
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 9,
                  padding: 16,
                  color: 'var(--text-1)',
                  fontSize: 12.5,
                  lineHeight: 1.5,
                }}
              >
                <div style={{ fontWeight: 600, color: 'var(--text-0)', marginBottom: 4 }}>
                  Custom Imported Revision
                </div>
                Intent Audit verifies deterministic assertions paired with Lumi edit prompts. Your
                custom schemaVersion 4 document is being verified against all {report.totalRules}{' '}
                structural timeline invariants in the Findings tab.
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
