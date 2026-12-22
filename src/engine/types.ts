export interface Keyframe {
  time: number; // microseconds relative to clip start
  value: number;
  easing?: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut';
}

export interface AnimatableNumber {
  default: number;
  keyframes: Keyframe[];
}

export interface Transform {
  anchor: { x: number; y: number };
  position: { x: AnimatableNumber; y: AnimatableNumber };
  scale: { x: AnimatableNumber; y: AnimatableNumber };
  rotation: AnimatableNumber;
  opacity: AnimatableNumber;
}

export interface Effect {
  id: string;
  type: string;
  enabled: boolean;
  version: number;
  parameters: Record<string, unknown>;
}

export interface PlaybackRate {
  numerator: number;
  denominator: number;
}

export interface AudioProps {
  gainDb: AnimatableNumber;
  pan: AnimatableNumber;
  fadeIn: number; // microseconds
  fadeOut: number; // microseconds
}

export interface TextProps {
  content: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  color: string;
  alignment: 'left' | 'center' | 'right';
  lineHeight: number;
  letterSpacing: number;
  backgroundColor: string | null;
}

export interface BaseTimelineItem {
  id: string;
  name: string;
  type: 'video' | 'audio' | 'text';
  trackId: string;
  timelineStart: number; // microseconds
  timelineDuration: number; // microseconds
  enabled: boolean;
  effects: Effect[];
  linkedGroupId?: string;
  editor?: Record<string, unknown> & {
    sourceDur?: number; // seconds
    transKind?: { in?: string; out?: string };
    text?: Record<string, unknown>;
  };
}

export interface VideoTimelineItem extends BaseTimelineItem {
  type: 'video';
  assetId: string;
  sourceIn: number; // microseconds
  sourceDuration: number; // microseconds
  playbackRate: PlaybackRate;
  transform: Transform;
  fadeIn?: number; // microseconds
  fadeOut?: number; // microseconds
}

export interface AudioTimelineItem extends BaseTimelineItem {
  type: 'audio';
  assetId: string;
  sourceIn: number; // microseconds
  sourceDuration: number; // microseconds
  playbackRate: PlaybackRate;
  audio: AudioProps;
}

export interface TextTimelineItem extends BaseTimelineItem {
  type: 'text';
  text: TextProps;
  transform: Transform;
}

export type TimelineItem = VideoTimelineItem | AudioTimelineItem | TextTimelineItem;

export interface TimelineTrack {
  id: string;
  name: string;
  type: 'video' | 'audio';
  enabled: boolean;
  muted: boolean;
  solo: boolean;
  locked: boolean;
  hidden: boolean;
  itemIds: string[];
  editor?: { kind?: 'fx' | string };
}

export interface TimelineTransition {
  id: string;
  type: 'crossDissolve' | string;
  trackId: string;
  cutTime: number; // microseconds
  duration: number; // microseconds
  alignment: 'center' | 'start' | 'end';
  fromItemId: string;
  toItemId: string;
}

export interface SequenceSettings {
  fps: { numerator: number; denominator: number };
  width: number;
  height: number;
  duration: number; // microseconds
  timebase: number; // microseconds per second (1_000_000)
  colorSpace: string;
  sampleRate: number;
  backgroundColor: string;
}

export interface LumierTimelineDocument {
  schemaVersion: number;
  projectId: string;
  sequence: {
    id: string;
    name: string;
    settings: SequenceSettings;
    trackOrder: string[];
  };
  tracks: Record<string, TimelineTrack>;
  items: Record<string, TimelineItem>;
  transitions: TimelineTransition[];
  assetRefs: string[];
  markers: unknown[];
  compositions: Record<string, unknown>;
  metadata: {
    createdAt: string;
    updatedAt: string;
  };
}

export interface LumierRevisionEnvelope {
  revision_number: number;
  schema_version: number;
  document_hash: string;
  source: 'lumi' | 'manual' | 'mcp' | 'cutguard-repair' | string;
  created_at: string;
  document: LumierTimelineDocument;
}

export type FindingSeverity = 'error' | 'warning' | 'info';

export type RuleId =
  | 'TRANSITION_HANDLE_UNDERFLOW'
  | 'AUDIO_STEP_DUCK_CLIFF'
  | 'SAFE_ZONE_CAPTION_COLLISION'
  | 'DISSOLVE_AUDIO_HARD_CUT'
  | 'UNLINKED_AV_SYNC_HAZARD'
  | 'CAPTION_TRANSITION_BLEED'
  | 'SEQUENCE_BOUNDS_DRIFT'
  | 'AUDIO_HEADROOM_CLASH'
  | 'SOURCE_TRIM_OVERFLOW'
  | 'PLAYER_DURATION_TRUNCATION';

export interface TimelineFinding {
  id: string;
  ruleId: RuleId;
  severity: FindingSeverity;
  title: string;
  summary: string;
  technicalDetail: string;
  trackId?: string;
  itemIds: string[];
  transitionId?: string;
  timeUs: number; // exact timeline point to jump playhead to
  spanEndUs?: number;
  autoFixable: boolean;
  suggestedFix: string;
  observedInLumier: boolean;
}

export interface LintReport {
  score: number; // 0..100
  errors: number;
  warnings: number;
  infos: number;
  passedRules: number;
  totalRules: number;
  findings: TimelineFinding[];
  metrics: {
    durationUs: number;
    trackCount: number;
    itemCount: number;
    transitionCount: number;
    unlinkedAvPairs: number;
    keyframeCount: number;
  };
}

export interface RepairChange {
  ruleId: RuleId;
  description: string;
  affectedIds: string[];
  before: string;
  after: string;
}

export interface RepairResult {
  repaired: LumierTimelineDocument;
  changes: RepairChange[];
  beforeReport: LintReport;
  afterReport: LintReport;
}

export interface ItemDelta {
  itemId: string;
  name: string;
  trackId: string;
  type: TimelineItem['type'];
  kind: 'added' | 'removed' | 'modified';
  changes: Array<{ field: string; before: string; after: string }>;
}

export interface TransitionDelta {
  transitionId: string;
  kind: 'added' | 'removed' | 'modified';
  detail: string;
}

export interface RevisionDiff {
  fromLabel: string;
  toLabel: string;
  durationDeltaUs: number;
  tracksAdded: string[];
  tracksRemoved: string[];
  itemDeltas: ItemDelta[];
  transitionDeltas: TransitionDelta[];
  stats: {
    added: number;
    removed: number;
    modified: number;
    moved: number;
    trimmed: number;
    unlinked: number;
    audioChanged: number;
    textChanged: number;
  };
}

export interface IntentAssertion {
  id: string;
  label: string;
  expected: string;
  actual: string;
  passed: boolean;
  severity: 'error' | 'warning';
  timeUs?: number;
}

export interface FixturePreset {
  id: string;
  label: string;
  shortLabel: string;
  revisionNumber: number;
  prompt: string;
  lumiClaim: string;
  lumierPillSummary: string;
  capturedLive: boolean;
  envelope: LumierRevisionEnvelope;
  intentAssertions?: Array<{
    id: string;
    label: string;
    kind:
      | 'total_duration_us'
      | 'first_video_contains'
      | 'second_video_contains'
      | 'has_video_fade_in_us'
      | 'captions_above_safe_zone'
      | 'smooth_music_ducking'
      | 'l_cut_overhang_us'
      | 'valid_transition_handles';
    targetNumber?: number;
    targetText?: string;
  }>;
}

export interface StudioBugRepro {
  id: string;
  number: number;
  title: string;
  surface: string;
  severity: 'high' | 'medium';
  screenshotCaption: string;
  observed: string;
  rootCause: string;
  impact: string;
  beforeSnippet: string;
  afterSnippet: string;
  interactiveKind: 'explore-422' | 'composer-hijack' | 'poll-timeout';
}
