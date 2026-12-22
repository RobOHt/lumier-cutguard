import capturedRevisions from './captured-revisions.json';
import type {
  FixturePreset,
  LumierRevisionEnvelope,
  LumierTimelineDocument,
  StudioBugRepro,
} from './types';

function createMcpStressEnvelope(): LumierRevisionEnvelope {
  const defaultTransform = {
    anchor: { x: 0.5, y: 0.5 },
    opacity: { default: 1, keyframes: [] },
    position: {
      x: { default: 540, keyframes: [] },
      y: { default: 960, keyframes: [] },
    },
    rotation: { default: 0, keyframes: [] },
    scale: {
      x: { default: 1, keyframes: [] },
      y: { default: 1, keyframes: [] },
    },
  };

  const doc: LumierTimelineDocument = {
    schemaVersion: 4,
    projectId: 'mcp-stress-steam-and-brick-0001',
    sequence: {
      id: 'sequence_main',
      name: 'MCP Stress Sequence',
      settings: {
        fps: { numerator: 24, denominator: 1 },
        width: 1080,
        height: 1920,
        // Intentionally drifted vs actual item ends (triggers SEQUENCE_BOUNDS_DRIFT + PLAYER_DURATION_TRUNCATION)
        duration: 10_250_000,
        timebase: 1_000_000,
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
        // Includes dangling ghost item reference -> SEQUENCE_BOUNDS_DRIFT
        itemIds: ['m301', 'm302', 'm999_ghost'],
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
        itemIds: ['m101', 'm103', 'm105'],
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
        itemIds: ['m102', 'm104', 'm106'],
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
        itemIds: ['m201', 'm202'],
      },
    },
    items: {
      m101: {
        id: 'm101',
        name: 'Shot 1: Espresso Grind',
        type: 'video',
        trackId: 'V1',
        assetId: 'asset-mcp-shot-1',
        timelineStart: 0,
        timelineDuration: 3_000_000,
        sourceIn: 0,
        sourceDuration: 3_000_000,
        playbackRate: { numerator: 100000, denominator: 100000 },
        enabled: true,
        effects: [],
        linkedGroupId: 'lg-m1',
        fadeIn: 300_000,
        transform: structuredClone(defaultTransform),
        editor: { sourceDur: 5.0 },
      },
      m102: {
        id: 'm102',
        name: 'Shot 1: Espresso Grind · Audio',
        type: 'audio',
        trackId: 'A1',
        assetId: 'asset-mcp-shot-1',
        timelineStart: 0,
        timelineDuration: 3_000_000,
        sourceIn: 0,
        sourceDuration: 3_000_000,
        playbackRate: { numerator: 100000, denominator: 100000 },
        enabled: true,
        effects: [],
        linkedGroupId: 'lg-m1',
        audio: {
          // 0 dB vs -5 dB music -> AUDIO_HEADROOM_CLASH; fadeOut=0 -> DISSOLVE_AUDIO_HARD_CUT
          gainDb: { default: 0, keyframes: [] },
          pan: { default: 0, keyframes: [] },
          fadeIn: 0,
          fadeOut: 0,
        },
        editor: { sourceDur: 5.0 },
      },
      m103: {
        id: 'm103',
        name: 'Shot 2: Milk Steam Microfoam',
        type: 'video',
        trackId: 'V1',
        assetId: 'asset-mcp-shot-2',
        timelineStart: 3_000_000,
        timelineDuration: 3_000_000,
        // sourceIn=0 -> TRANSITION_HANDLE_UNDERFLOW on m101__m103 (needs 250ms head)
        sourceIn: 0,
        sourceDuration: 3_000_000,
        playbackRate: { numerator: 100000, denominator: 100000 },
        enabled: true,
        effects: [],
        // Unlinked from m104 -> UNLINKED_AV_SYNC_HAZARD
        transform: structuredClone(defaultTransform),
        editor: { sourceDur: 5.0 },
      },
      m104: {
        id: 'm104',
        name: 'Shot 2: Milk Steam Microfoam · Audio',
        type: 'audio',
        trackId: 'A1',
        assetId: 'asset-mcp-shot-2',
        timelineStart: 3_000_000,
        timelineDuration: 3_000_000,
        sourceIn: 0,
        sourceDuration: 3_000_000,
        playbackRate: { numerator: 100000, denominator: 100000 },
        enabled: true,
        effects: [],
        audio: {
          gainDb: { default: -14, keyframes: [] },
          pan: { default: 0, keyframes: [] },
          // Hard edges across both dissolves -> DISSOLVE_AUDIO_HARD_CUT
          fadeIn: 0,
          fadeOut: 0,
        },
        editor: { sourceDur: 5.0 },
      },
      m105: {
        id: 'm105',
        name: 'Shot 3: Latte Art Pour',
        type: 'video',
        trackId: 'V1',
        assetId: 'asset-mcp-shot-3',
        timelineStart: 6_000_000,
        timelineDuration: 3_750_000,
        // 250ms + 3750ms = 4000ms > sourceDur 3.70s -> SOURCE_TRIM_OVERFLOW (clamps to 3.45s, end 9.45s)
        sourceIn: 250_000,
        sourceDuration: 3_750_000,
        playbackRate: { numerator: 100000, denominator: 100000 },
        enabled: true,
        effects: [],
        // Unlinked from m106 -> UNLINKED_AV_SYNC_HAZARD
        transform: structuredClone(defaultTransform),
        editor: { sourceDur: 3.7 },
      },
      m106: {
        id: 'm106',
        name: 'Shot 3: Latte Art Pour · Audio',
        type: 'audio',
        trackId: 'A1',
        assetId: 'asset-mcp-shot-3',
        timelineStart: 6_000_000,
        timelineDuration: 3_450_000,
        sourceIn: 250_000,
        sourceDuration: 3_450_000,
        playbackRate: { numerator: 100000, denominator: 100000 },
        enabled: true,
        effects: [],
        audio: {
          gainDb: { default: -14, keyframes: [] },
          pan: { default: 0, keyframes: [] },
          fadeIn: 0,
          fadeOut: 400_000,
        },
        editor: { sourceDur: 3.7 },
      },
      m201: {
        id: 'm201',
        name: 'Lo-Fi Café Bed',
        type: 'audio',
        trackId: 'A2',
        assetId: 'asset-mcp-music',
        timelineStart: 0,
        timelineDuration: 6_000_000,
        sourceIn: 0,
        sourceDuration: 6_000_000,
        playbackRate: { numerator: 100000, denominator: 100000 },
        enabled: true,
        effects: [],
        audio: {
          gainDb: { default: -5, keyframes: [] },
          pan: { default: 0, keyframes: [] },
          fadeIn: 400_000,
          // Step-duck cliff into m202 -> AUDIO_STEP_DUCK_CLIFF
          fadeOut: 0,
        },
        editor: { sourceDur: 12.0 },
      },
      m202: {
        id: 'm202',
        name: 'Lo-Fi Café Bed',
        type: 'audio',
        trackId: 'A2',
        assetId: 'asset-mcp-music',
        timelineStart: 6_000_000,
        timelineDuration: 3_450_000,
        sourceIn: 6_000_000,
        sourceDuration: 3_450_000,
        playbackRate: { numerator: 100000, denominator: 100000 },
        enabled: true,
        effects: [],
        audio: {
          gainDb: { default: -14, keyframes: [] },
          pan: { default: 0, keyframes: [] },
          fadeIn: 0,
          fadeOut: 800_000,
        },
        editor: { sourceDur: 12.0 },
      },
      m301: {
        id: 'm301',
        name: 'SMALL-BATCH ROAST',
        type: 'text',
        trackId: 'F1',
        // Ends at 3.15s, bleeding into 2.75..3.25s dissolve -> CAPTION_TRANSITION_BLEED
        timelineStart: 400_000,
        timelineDuration: 2_750_000,
        enabled: true,
        effects: [],
        text: {
          content: 'SMALL-BATCH ROAST',
          fontFamily: 'Inter',
          fontSize: 92,
          fontWeight: 600,
          color: '#f5f3ef',
          alignment: 'center',
          lineHeight: 1.15,
          letterSpacing: 0,
          backgroundColor: null,
        },
        transform: {
          ...structuredClone(defaultTransform),
          position: {
            x: { default: 540, keyframes: [] },
            // 89.1% height -> SAFE_ZONE_CAPTION_COLLISION (bottom)
            y: { default: 1710, keyframes: [] },
          },
        },
      },
      m302: {
        id: 'm302',
        name: 'POURED DAILY · TORONTO',
        type: 'text',
        trackId: 'F1',
        // Starts at 5.90s, bleeding into 5.75..6.25s dissolve -> CAPTION_TRANSITION_BLEED
        timelineStart: 5_900_000,
        timelineDuration: 3_100_000,
        enabled: true,
        effects: [],
        text: {
          content: 'POURED DAILY\nTORONTO',
          fontFamily: 'Inter',
          fontSize: 82,
          fontWeight: 500,
          color: '#f5f3ef',
          alignment: 'center',
          lineHeight: 1.15,
          letterSpacing: 0,
          backgroundColor: null,
        },
        transform: {
          ...structuredClone(defaultTransform),
          position: {
            x: { default: 540, keyframes: [] },
            // 7.3% height -> SAFE_ZONE_CAPTION_COLLISION (top)
            y: { default: 140, keyframes: [] },
          },
        },
      },
    },
    transitions: [
      {
        id: 'm101__m103',
        type: 'crossDissolve',
        trackId: 'V1',
        cutTime: 3_000_000,
        duration: 500_000,
        alignment: 'center',
        fromItemId: 'm101',
        toItemId: 'm103',
      },
      {
        id: 'm103__m105',
        type: 'crossDissolve',
        trackId: 'V1',
        cutTime: 6_000_000,
        duration: 500_000,
        alignment: 'center',
        fromItemId: 'm103',
        toItemId: 'm105',
      },
    ],
    assetRefs: ['asset-mcp-shot-1', 'asset-mcp-shot-2', 'asset-mcp-shot-3', 'asset-mcp-music'],
    markers: [],
    compositions: {},
    metadata: {
      createdAt: '2026-12-22T19:35:00.000Z',
      updatedAt: '2026-12-22T19:35:12.000Z',
    },
  };

  return {
    revision_number: 4,
    schema_version: 4,
    document_hash: 'mcp-stress-synthetic-v4-demo',
    source: 'mcp',
    created_at: '2026-12-22T19:35:12.000Z',
    document: doc,
  };
}

export const FIXTURE_PRESETS: FixturePreset[] = [
  {
    id: 'steam-v1',
    label: 'Initial Lumi Assembly — 10.00s',
    shortLabel: 'v1 · Assembly',
    revisionNumber: 1,
    prompt:
      'Assemble these clips on the timeline. (Project prompt: Make a 10-second vertical 9:16 teaser for an indie Toronto espresso bar called Steam & Brick. Two shots: close-up of espresso pulling into a glass cup, then a warm morning counter shot with steam rising. Add brief punchy captions and calm lo-fi background music.)',
    lumiClaim:
      'Assembled your 10-second vertical cut on the timeline with Shot 1: Espresso Pull and Shot 2: Morning Counter joined by a 0.4s Dissolve, the Lo-Fi Background Music track faded in and out underneath, and two punchy on-screen captions (FRESHLY PULLED and STEAM & BRICK / TORONTO).',
    lumierPillSummary: 'Edited 1 title, 2 effects +3 more',
    capturedLive: true,
    envelope: capturedRevisions.r1 as unknown as LumierRevisionEnvelope,
    intentAssertions: [
      {
        id: 'v1-dur',
        label: '10.00s requested duration',
        kind: 'total_duration_us',
        targetNumber: 10_000_000,
      },
      {
        id: 'v1-shot1',
        label: 'Opens with Espresso Pull',
        kind: 'first_video_contains',
        targetText: 'Espresso Pull',
      },
      {
        id: 'v1-shot2',
        label: 'Second shot is Morning Counter',
        kind: 'second_video_contains',
        targetText: 'Morning Counter',
      },
      {
        id: 'v1-safezone',
        label: 'Captions clear 9:16 social UI safe zone',
        kind: 'captions_above_safe_zone',
      },
      {
        id: 'v1-handles',
        label: 'Cross-dissolve has valid source handles',
        kind: 'valid_transition_handles',
      },
    ],
  },
  {
    id: 'steam-v2',
    label: 'Trim, Safe Zone & Fade-In — 7.50s',
    shortLabel: 'v2 · Polish',
    revisionNumber: 2,
    prompt:
      'Trim Shot 1 to 3.5 seconds, shorten Shot 2 to 4 seconds so the total cut is 7.5 seconds, move both captions higher so they sit safely above the TikTok/Reels bottom UI overlay, lower Shot 1 and Shot 2 embedded audio to -14 dB so the lo-fi music leads cleanly, and add a 0.3s fade-in on Shot 1.',
    lumiClaim:
      "Trimmed Shot 1: Espresso Pull to 3.5s with a 0.3s fade-in, shortened Shot 2: Morning Counter to 4s (bringing the total cut and lo-fi track to 7.5s), moved both captions up to 70% height above the bottom UI safe zone, and lowered both shots' embedded audio to -14 dB.",
    lumierPillSummary: 'Edited 2 titles +4 more',
    capturedLive: true,
    envelope: capturedRevisions.r2 as unknown as LumierRevisionEnvelope,
    intentAssertions: [
      {
        id: 'v2-dur',
        label: '7.50s tightened duration',
        kind: 'total_duration_us',
        targetNumber: 7_500_000,
      },
      {
        id: 'v2-shot1',
        label: 'Opens with Espresso Pull',
        kind: 'first_video_contains',
        targetText: 'Espresso Pull',
      },
      {
        id: 'v2-fadein',
        label: '0.3s Dip to Black opening fade-in',
        kind: 'has_video_fade_in_us',
        targetNumber: 300_000,
      },
      {
        id: 'v2-safezone',
        label: 'Captions clear 9:16 social UI safe zone',
        kind: 'captions_above_safe_zone',
      },
      {
        id: 'v2-handles',
        label: 'Cross-dissolve has valid source handles',
        kind: 'valid_transition_handles',
      },
    ],
  },
  {
    id: 'steam-v3',
    label: 'Shot Swap, L-Cut & Music Duck — 7.50s',
    shortLabel: 'v3 · L-Cut',
    revisionNumber: 3,
    prompt:
      "Swap Shot 1 and Shot 2 so Morning Counter plays first (4s) and Espresso Pull plays second (3.5s), keep each caption matched to its own shot, make an L-cut so Morning Counter's audio lingers 0.6 seconds into Espresso Pull, and duck the lo-fi music to -12 dB during the second shot.",
    lumiClaim:
      "Swapped the shots so Shot 2: Morning Counter plays first (0–4s) and Shot 1: Espresso Pull plays second (4–7.5s), matched each caption to its shot, added an L-cut so Morning Counter's audio lingers 0.6s into Espresso Pull (fading out cleanly on its own track), and ducked Lo-Fi Background Music to -12 dB during the second shot.",
    lumierPillSummary: 'Unlinked clips, added a track +5 more',
    capturedLive: true,
    envelope: capturedRevisions.r3 as unknown as LumierRevisionEnvelope,
    intentAssertions: [
      {
        id: 'v3-dur',
        label: '7.50s sequence duration preserved',
        kind: 'total_duration_us',
        targetNumber: 7_500_000,
      },
      {
        id: 'v3-shot1',
        label: 'Morning Counter opens first',
        kind: 'first_video_contains',
        targetText: 'Morning Counter',
      },
      {
        id: 'v3-shot2',
        label: 'Espresso Pull closes second',
        kind: 'second_video_contains',
        targetText: 'Espresso Pull',
      },
      {
        id: 'v3-lcut',
        label: '0.6s L-cut ambience overhang past cut',
        kind: 'l_cut_overhang_us',
        targetNumber: 600_000,
      },
      {
        id: 'v3-duck',
        label: 'Smooth keyframed music ducking (no step cliff)',
        kind: 'smooth_music_ducking',
      },
      {
        id: 'v3-handles',
        label: 'Cross-dissolve has valid source handles',
        kind: 'valid_transition_handles',
      },
    ],
  },
  {
    id: 'mcp-stress',
    label: 'MCP Chaos Cut — Multi-Failure Stress Test',
    shortLabel: 'MCP · Stress',
    revisionNumber: 4,
    prompt:
      'Synthetic MCP agent batch edit: assemble a 3-shot 9:16 coffee promo (9.45s) with two 0.5s cross-dissolves, promo titles, and ducked music bed.',
    lumiClaim:
      'Synthetic stress fixture exercising all 10 CutGuard rules (source trim overflow, handle underflow, step-duck cliff, top and bottom safe-zone collisions, caption dissolve bleed, dangling track ref, sequence bounds drift, audio headroom clash, unlinked A/V).',
    lumierPillSummary: 'MCP batch: 11 mutations applied',
    capturedLive: false,
    envelope: createMcpStressEnvelope(),
    intentAssertions: [
      {
        id: 'mcp-shot1',
        label: 'Opens with Espresso Grind',
        kind: 'first_video_contains',
        targetText: 'Espresso Grind',
      },
      {
        id: 'mcp-fadein',
        label: '0.3s opening fade-in',
        kind: 'has_video_fade_in_us',
        targetNumber: 300_000,
      },
      {
        id: 'mcp-safezone',
        label: 'All captions inside 9:16 safe zone',
        kind: 'captions_above_safe_zone',
      },
      {
        id: 'mcp-duck',
        label: 'Smooth keyframed music ducking',
        kind: 'smooth_music_ducking',
      },
      {
        id: 'mcp-handles',
        label: 'All dissolves backed by valid handles',
        kind: 'valid_transition_handles',
      },
    ],
  },
];

export const STUDIO_BUG_REPROS: StudioBugRepro[] = [
  {
    id: 'explore-422',
    number: 1,
    title: 'Explore Crashes on Load with HTTP 422 Sort Enum Mismatch',
    surface: 'app.lumier.ai/public · GET /api/v1/gallery/posts',
    severity: 'high',
    screenshotCaption:
      'Observed live (2026-12-21 & 2026-12-22, both logged out and logged in): landing on /public shows "Explore didn\'t load — Check your connection and try again."',
    observed:
      'Opening https://app.lumier.ai/public defaults to the Featured tab and requests GET /api/v1/gallery/posts?sort=featured&limit=30. Clicking Latest sends sort=latest. Both fail immediately with HTTP 422 validation errors while the UI displays a misleading network error.',
    rootCause:
      'The NestJS validator only accepts sort values "trending" and "new" (error: "sort must be one of the following values: trending, new"), while the frontend passes "featured" and "latest" and maps any non-2xx failure to a generic connection screen.',
    impact:
      'Every visitor landing on Lumier Explore hits a dead error page on first paint until manually switching to the Trending tab.',
    beforeSnippet: `// Frontend sends UI tab ids directly as API sort params
const sort = activeTab; // 'featured' | 'trending' | 'latest'
const res = await fetch(\`/api/v1/gallery/posts?sort=\${sort}&limit=30\`);
// featured & latest -> HTTP 422 invalid_request
if (!res.ok) showError("Explore didn't load — Check your connection");`,
    afterSnippet: `// Map UI tabs to validated API enum values & surface 4xx distinctly
const SORT_MAP = {
  featured: 'trending',
  trending: 'trending',
  latest: 'new',
} as const satisfies Record<ExploreTab, 'trending' | 'new'>;

const sort = SORT_MAP[activeTab];
const res = await fetch(\`/api/v1/gallery/posts?sort=\${sort}&limit=30\`);`,
    interactiveKind: 'explore-422',
  },
  {
    id: 'composer-hijack',
    number: 2,
    title: 'Collapsed Video Composer Hijacks Lumi "Assemble on timeline" Chip (35 cr)',
    surface: 'app.lumier.ai/projects/:id/overview?editor=true · Plan Card -> Split Editor',
    severity: 'high',
    screenshotCaption:
      'Observed live (2026-12-22): clicking Lumi\'s free "Assemble on timeline" chip popped "Credits to Generate: 35 credits — Available: 24 CR — You need 11 more credits."',
    observed:
      'Clicking the pencil icon on a generation.plan item loads that shot into the bottom composer in Video mode (35 credits). Clicking Generate (76 credits) then opens ?editor=true and collapses the composer without resetting mode to Chat. When generation completes, clicking Lumi\'s free "Assemble on timeline" suggestion chip triggers the hidden Video generator instead of sending a chat message.',
    rootCause:
      'The suggestion chip dispatches through the composer submit path (or leaves activeComposerMode === "video" sticky across the split-editor transition), so the collapsed input silently invokes paid video generation instead of POST /lumi/exchanges.',
    impact:
      'On an account with 35+ remaining credits, clicking a free "Assemble on timeline" chip would silently charge 35 credits to regenerate Shot 1 instead of assembling the cut.',
    beforeSnippet: `// Plan pencil leaves composer in video mode; ?editor=true hides tabs
function onSuggestionChipClick(promptText: string) {
  composerStore.setDraft(promptText);
  composerStore.submitActiveMode(); // Still 'video' (35 credits)!
}`,
    afterSnippet: `// Reset composer mode on editor entry & route chat chips directly to Lumi
function enterSplitEditor() {
  composerStore.setMode('chat');
  composerStore.clearGenerationDraft();
}

function onSuggestionChipClick(promptText: string) {
  composerStore.setMode('chat');
  return lumiClient.sendChatMessage(projectId, promptText);
}`,
    interactiveKind: 'composer-hijack',
  },
  {
    id: 'poll-timeout',
    number: 3,
    title: 'Transient 10s Poll Abort Hides Already-Completed Lumi Plan & Brief',
    surface: 'app.lumier.ai/projects/:id/overview · GET /lumi/exchanges/:id & /lumi/brief',
    severity: 'medium',
    screenshotCaption:
      'Observed live (2026-12-22): chat displayed "We couldn\'t reach the Lumier service" while GET /lumi/exchanges/:id had already reached status: "done" with a 76-credit generation.plan.',
    observed:
      'During the initial Steam & Brick prompt, repeated polls to /lumi/exchanges/:id and /lumi/brief hit a 10,005ms client abort (status 0). Chat switched to "We couldn\'t reach the Lumier service — it may be temporarily offline" with a Try again button and an empty Plan sidebar, even though the backend had finished and reloading immediately showed the complete generation.plan card.',
    rootCause:
      'A single aborted poll flips the exchange UI into a terminal offline error state without backoff retry or reconciling the exchange status and brief from the server.',
    impact:
      'Creators assume the prompt failed and click Try again, creating duplicate exchanges or extra work when the plan was already ready.',
    beforeSnippet: `// Single 10s AbortError marks the turn offline even if backend finished
try {
  const ex = await fetchWithTimeout(exchangeUrl, 10_000);
  renderExchange(ex);
} catch {
  setBanner("We couldn't reach the Lumier service"); // Hides completed plan!
}`,
    afterSnippet: `// Retry transient aborts with backoff & reconcile exchange + brief state
for (let attempt = 0; attempt < 4; attempt++) {
  try {
    const [ex, brief] = await Promise.all([
      fetchWithTimeout(exchangeUrl, 15_000),
      fetchWithTimeout(briefUrl, 15_000),
    ]);
    hydrateBrief(brief);
    if (ex.data.status === 'done') return renderExchange(ex);
  } catch (err) {
    if (attempt === 3) showReconnectHint(exchangeUrl);
    await sleep(1000 * 2 ** attempt);
  }
}`,
    interactiveKind: 'poll-timeout',
  },
];

export type ParseLumierResult =
  | { ok: true; doc: LumierTimelineDocument; envelope?: LumierRevisionEnvelope }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseLumierJson(raw: string): ParseLumierResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Input JSON is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Root JSON value must be an object.' };
  }

  let envelope: LumierRevisionEnvelope | undefined;
  let candidateDoc: unknown;

  // Wrapper 1: API response { data: { document: ... } }
  if (isRecord(parsed.data) && isRecord(parsed.data.document)) {
    envelope = parsed.data as unknown as LumierRevisionEnvelope;
    candidateDoc = parsed.data.document;
  }
  // Wrapper 2: LumierRevisionEnvelope { document: ... }
  else if (isRecord(parsed.document)) {
    envelope = parsed as unknown as LumierRevisionEnvelope;
    candidateDoc = parsed.document;
  }
  // Wrapper 3: Raw LumierTimelineDocument
  else {
    candidateDoc = parsed;
  }

  if (!isRecord(candidateDoc)) {
    return { ok: false, error: 'Could not locate timeline document object.' };
  }

  if (typeof candidateDoc.schemaVersion !== 'number') {
    return {
      ok: false,
      error: 'Missing numeric "schemaVersion" field (expected Lumier schemaVersion 4 document).',
    };
  }

  if (!isRecord(candidateDoc.sequence) || !isRecord(candidateDoc.sequence.settings)) {
    return { ok: false, error: 'Missing "sequence.settings" object.' };
  }

  if (typeof candidateDoc.sequence.settings.duration !== 'number') {
    return { ok: false, error: 'Missing numeric "sequence.settings.duration".' };
  }

  if (!isRecord(candidateDoc.tracks)) {
    return { ok: false, error: 'Missing "tracks" record object.' };
  }

  if (!isRecord(candidateDoc.items)) {
    return { ok: false, error: 'Missing "items" record object.' };
  }

  const normalized: LumierTimelineDocument = {
    ...(candidateDoc as unknown as LumierTimelineDocument),
    transitions: Array.isArray(candidateDoc.transitions)
      ? (candidateDoc.transitions as LumierTimelineDocument['transitions'])
      : [],
    assetRefs: Array.isArray(candidateDoc.assetRefs)
      ? (candidateDoc.assetRefs as string[])
      : [],
    markers: Array.isArray(candidateDoc.markers) ? candidateDoc.markers : [],
    compositions: isRecord(candidateDoc.compositions) ? candidateDoc.compositions : {},
  };

  return { ok: true, doc: normalized, envelope };
}
