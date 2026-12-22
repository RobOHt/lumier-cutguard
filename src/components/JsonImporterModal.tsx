import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  FileJson,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  formatTimecode,
  parseLumierJson,
  type LumierRevisionEnvelope,
  type LumierTimelineDocument,
} from '../engine';

export interface JsonImporterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (
    doc: LumierTimelineDocument,
    label: string,
    envelope?: LumierRevisionEnvelope
  ) => void;
}

const SAMPLE_SNIPPET = JSON.stringify(
  {
    revision_number: 4,
    schema_version: 4,
    document_hash: 'sample-paste-demo',
    source: 'mcp',
    created_at: '2026-12-22T20:00:00.000Z',
    document: {
      schemaVersion: 4,
      projectId: 'custom-paste-demo',
      sequence: {
        id: 'sequence_main',
        name: 'Custom Cut Sample',
        settings: {
          fps: { numerator: 24, denominator: 1 },
          width: 1080,
          height: 1920,
          duration: 6500000,
          timebase: 1000000,
          colorSpace: 'rec709',
          sampleRate: 48000,
          backgroundColor: '#000000',
        },
        trackOrder: ['F1', 'V1', 'A1', 'A2'],
      },
      tracks: {
        F1: {
          id: 'F1',
          name: '1',
          type: 'video',
          enabled: true,
          muted: false,
          solo: false,
          locked: false,
          hidden: false,
          itemIds: ['t1'],
          editor: { kind: 'fx' },
        },
        V1: {
          id: 'V1',
          name: '1',
          type: 'video',
          enabled: true,
          muted: false,
          solo: false,
          locked: false,
          hidden: false,
          itemIds: ['v1', 'v2'],
        },
        A1: {
          id: 'A1',
          name: '1',
          type: 'audio',
          enabled: true,
          muted: false,
          solo: false,
          locked: false,
          hidden: false,
          itemIds: ['a1'],
        },
        A2: {
          id: 'A2',
          name: '2',
          type: 'audio',
          enabled: true,
          muted: false,
          solo: false,
          locked: false,
          hidden: false,
          itemIds: ['m1', 'm2'],
        },
      },
      items: {
        v1: {
          id: 'v1',
          name: 'Shot 1: Espresso Pull',
          type: 'video',
          trackId: 'V1',
          assetId: 'sample-v1',
          timelineStart: 0,
          timelineDuration: 3000000,
          sourceIn: 0,
          sourceDuration: 3000000,
          playbackRate: { numerator: 100000, denominator: 100000 },
          enabled: true,
          fadeIn: 300000,
          effects: [],
          editor: { sourceDur: 5.0 },
          transform: {
            anchor: { x: 0.5, y: 0.5 },
            position: { x: { default: 540, keyframes: [] }, y: { default: 960, keyframes: [] } },
            scale: { x: { default: 1, keyframes: [] }, y: { default: 1, keyframes: [] } },
            rotation: { default: 0, keyframes: [] },
            opacity: { default: 1, keyframes: [] },
          },
        },
        v2: {
          id: 'v2',
          name: 'Shot 2: Morning Counter',
          type: 'video',
          trackId: 'V1',
          assetId: 'sample-v2',
          timelineStart: 3000000,
          timelineDuration: 3500000,
          sourceIn: 0,
          sourceDuration: 3500000,
          playbackRate: { numerator: 100000, denominator: 100000 },
          enabled: true,
          effects: [],
          editor: { sourceDur: 5.0 },
          transform: {
            anchor: { x: 0.5, y: 0.5 },
            position: { x: { default: 540, keyframes: [] }, y: { default: 960, keyframes: [] } },
            scale: { x: { default: 1, keyframes: [] }, y: { default: 1, keyframes: [] } },
            rotation: { default: 0, keyframes: [] },
            opacity: { default: 1, keyframes: [] },
          },
        },
        a1: {
          id: 'a1',
          name: 'Shot 1: Espresso Pull · Audio',
          type: 'audio',
          trackId: 'A1',
          assetId: 'sample-v1',
          timelineStart: 0,
          timelineDuration: 3000000,
          sourceIn: 0,
          sourceDuration: 3000000,
          playbackRate: { numerator: 100000, denominator: 100000 },
          enabled: true,
          effects: [],
          editor: { sourceDur: 5.0 },
          audio: {
            gainDb: { default: -14, keyframes: [] },
            pan: { default: 0, keyframes: [] },
            fadeIn: 0,
            fadeOut: 0,
          },
        },
        m1: {
          id: 'm1',
          name: 'Lo-Fi Background Music',
          type: 'audio',
          trackId: 'A2',
          assetId: 'sample-music',
          timelineStart: 0,
          timelineDuration: 3000000,
          sourceIn: 0,
          sourceDuration: 3000000,
          playbackRate: { numerator: 100000, denominator: 100000 },
          enabled: true,
          effects: [],
          editor: { sourceDur: 10.0 },
          audio: {
            gainDb: { default: -6, keyframes: [] },
            pan: { default: 0, keyframes: [] },
            fadeIn: 400000,
            fadeOut: 0,
          },
        },
        m2: {
          id: 'm2',
          name: 'Lo-Fi Background Music',
          type: 'audio',
          trackId: 'A2',
          assetId: 'sample-music',
          timelineStart: 3000000,
          timelineDuration: 3500000,
          sourceIn: 3000000,
          sourceDuration: 3500000,
          playbackRate: { numerator: 100000, denominator: 100000 },
          enabled: true,
          effects: [],
          editor: { sourceDur: 10.0 },
          audio: {
            gainDb: { default: -13, keyframes: [] },
            pan: { default: 0, keyframes: [] },
            fadeIn: 0,
            fadeOut: 800000,
          },
        },
        t1: {
          id: 't1',
          name: 'ROASTED IN SMALL BATCHES',
          type: 'text',
          trackId: 'F1',
          timelineStart: 250000,
          timelineDuration: 5500000,
          enabled: true,
          effects: [],
          text: {
            content: 'ROASTED IN\nSMALL BATCHES',
            fontFamily: 'Inter',
            fontSize: 84,
            fontWeight: 600,
            color: '#f5f3ef',
            alignment: 'center',
            lineHeight: 1.15,
            letterSpacing: 0,
            backgroundColor: null,
          },
          transform: {
            anchor: { x: 0.5, y: 0.5 },
            position: { x: { default: 540, keyframes: [] }, y: { default: 1680, keyframes: [] } },
            scale: { x: { default: 1, keyframes: [] }, y: { default: 1, keyframes: [] } },
            rotation: { default: 0, keyframes: [] },
            opacity: { default: 1, keyframes: [] },
          },
        },
      },
      transitions: [
        {
          id: 'v1__v2',
          type: 'crossDissolve',
          trackId: 'V1',
          cutTime: 3000000,
          duration: 400000,
          alignment: 'center',
          fromItemId: 'v1',
          toItemId: 'v2',
        },
      ],
      assetRefs: ['sample-v1', 'sample-v2', 'sample-music'],
      markers: [],
      compositions: {},
      metadata: {
        createdAt: '2026-12-22T20:00:00.000Z',
        updatedAt: '2026-12-22T20:00:00.000Z',
      },
    },
  },
  null,
  2
);

export const JsonImporterModal: React.FC<JsonImporterModalProps> = ({
  isOpen,
  onClose,
  onImport,
}) => {
  const [rawJson, setRawJson] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const parsed = useMemo(() => {
    if (!rawJson.trim()) return null;
    return parseLumierJson(rawJson);
  }, [rawJson]);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setRawJson(content);
      if (!customLabel.trim()) {
        setCustomLabel(file.name.replace(/\.json$/i, ''));
      }
    };
    reader.onerror = () => {
      setFileError('Could not read the selected JSON file.');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleLoadSample = () => {
    setFileError(null);
    setRawJson(SAMPLE_SNIPPET);
    setCustomLabel('Sample MCP Cut (Rev #4)');
  };

  const handleSubmit = () => {
    if (!parsed || !parsed.ok) return;
    const derivedLabel =
      customLabel.trim() ||
      (parsed.envelope
        ? `Imported Rev #${parsed.envelope.revision_number}`
        : parsed.doc.sequence.name || 'Custom Pasted Cut');
    onImport(parsed.doc, derivedLabel, parsed.envelope);
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="json-importer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div className="card-header">
          <div className="card-title" id="json-importer-title">
            <FileJson size={15} color="#a78bfa" />
            <span>Import Lumier Revision or schemaVersion 4 Document</span>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Close modal">
            <X size={14} />
          </button>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 12, color: 'var(--text-1)', lineHeight: 1.5 }}>
            Paste any response from{' '}
            <code className="mono" style={{ color: 'var(--text-0)' }}>
              /api/v1/workspaces/:ws/projects/:proj/revisions/:n
            </code>{' '}
            or a raw <code className="mono" style={{ color: 'var(--text-0)' }}>schemaVersion: 4</code>{' '}
            timeline document. CutGuard parses it locally in your browser with zero network uploads.
          </div>

          {/* Quick actions */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={handleFileChange}
              />
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={12} />
                Upload .json file
              </button>
              <button type="button" className="btn btn-sm" onClick={handleLoadSample}>
                <Sparkles size={12} />
                Load Sample Snippet
              </button>
            </div>

            <input
              type="text"
              className="form-input"
              placeholder="Cut label (optional)"
              value={customLabel}
              onChange={(e) => setCustomLabel(e.target.value)}
              style={{ width: 220, padding: '5px 9px', fontSize: 12 }}
            />
          </div>

          <textarea
            className="form-textarea"
            rows={13}
            value={rawJson}
            onChange={(e) => {
              setFileError(null);
              setRawJson(e.target.value);
            }}
            placeholder='{"revision_number": 3, "schema_version": 4, "document": { ... }}'
            spellCheck={false}
          />

          {/* Live parse validation status */}
          {fileError && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '9px 11px',
                borderRadius: 8,
                background: 'var(--red-dim)',
                border: '1px solid rgba(248, 113, 113, 0.35)',
                color: '#fecaca',
                fontSize: 12,
              }}
            >
              <AlertOctagon size={14} />
              <span>{fileError}</span>
            </div>
          )}

          {parsed && !parsed.ok && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                padding: '9px 11px',
                borderRadius: 8,
                background: 'var(--red-dim)',
                border: '1px solid rgba(248, 113, 113, 0.35)',
                color: '#fecaca',
                fontSize: 12,
              }}
            >
              <AlertOctagon size={14} style={{ marginTop: 1, flexShrink: 0 }} />
              <span className="mono">{parsed.error}</span>
            </div>
          )}

          {parsed && parsed.ok && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                padding: '9px 11px',
                borderRadius: 8,
                background: 'var(--green-dim)',
                border: '1px solid rgba(52, 211, 153, 0.35)',
                color: '#d1fae5',
                fontSize: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <CheckCircle2 size={14} color="#34d399" />
                <span>
                  Valid Lumier <strong className="mono">schemaVersion: {parsed.doc.schemaVersion}</strong>{' '}
                  {parsed.envelope ? `(Revision #${parsed.envelope.revision_number})` : '(Raw Document)'}
                </span>
              </div>
              <span className="mono" style={{ fontSize: 11, color: '#a7f3d0' }}>
                {parsed.doc.sequence.trackOrder.length} tracks ·{' '}
                {Object.keys(parsed.doc.items).length} items ·{' '}
                {formatTimecode(parsed.doc.sequence.settings.duration)}
              </span>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: 8,
              paddingTop: 4,
            }}
          >
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!parsed || !parsed.ok}
              onClick={handleSubmit}
            >
              Load into Workbench &amp; Diff
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
