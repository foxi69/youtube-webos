import { configRead, configAddChangeListener } from './config.js';

/**
 * Max Thumbnail Quality: rewrites the thumbnail URLs in the parsed InnerTube
 * response, inside the JSON.parse hook of adblock.js, so the app is handed the
 * better URL and never fetches the 320x180 one. Not every video has a
 * maxresdefault, so a URL not known to exist is checked in the background (a
 * probe) and put right afterwards.
 */

const DEBUG = false;

/**
 * How far above what is known to exist the module reaches, by the `thumbnailQuality`
 * setting ('off' disables; its wording is in thumbnailQualityModes, config.js):
 *
 * - 'safe': only a rung YouTube sent in this response or a probe confirmed, so no tile is
 *   ever grey.
 * - 'eager': straight to maxresdefault, the sharpest first picture. A video without one
 *   is corrected afterwards.
 * - 'sd': as 'eager' but with sddefault (640x480), which takes much less to decode. The
 *   rare video without one is corrected to hqdefault.
 */
// 'safe' while the setting is 'off': the feature is disabled then, see `enabled`.
const modeOf = (value) => (value && value !== 'off' ? value : 'safe');
let qualityMode = modeOf(configRead('thumbnailQuality'));

/**
 * WebP thumbnails, where the browser can decode them. Off: not every video has
 * them and no response says which do, so a miss would be a grey tile until the
 * probe is back.
 */
const USE_WEBP = false;

/** Patch already-rendered tiles when verification finds something better. */
const ENABLE_LIVE_PROMOTION = true;

// Limits of the probes. They start from an idle callback, never from the parse
// itself.
const MAX_CONCURRENT_PROBES = 3;
// Hard ceiling on how many *distinct* videos are ever probed in one session.
const PROBE_ATTEMPT_LIMIT = 4000;
// Probes wait this long after the last response. One comes with every scroll,
// so the network is left to the app while the user moves.
const PROBE_IDLE_DELAY = 1200;
// Probes each parse may start without that wait: its first videos, about one
// row, which are the ones on screen.
const PROBE_URGENT_BURST = 4;
// No probe or promotion runs for this long after an arrow key: moving across
// rows that are already loaded brings no response, and a new picture would have
// to be decoded in the middle of the row animation. Longer than the remote's
// key repeat.
const NAV_PAUSE_MS = 350;
const NAV_KEY_CODES = { 37: true, 38: true, 39: true, 40: true };
// Probes for tiles that are drawn now, which do not wait either: a grey tile on
// screen is put right first.
const PROBE_VISIBLE_BURST = 6;
// How long a list of the drawn tiles is used again: making one costs a selector
// match over the whole page.
const VISIBLE_SAMPLE_TTL = 250;
// Below this the queue drains in a round or two and ordering cannot matter.
const VISIBILITY_SORT_MIN_QUEUE = 6;
const PROBE_TIMEOUT = 5000;
// A missing derivative comes back 200 OK with a tiny grey placeholder body.
const PLACEHOLDER_MAX_BYTES = 5000;
// The same placeholder as an image: it decodes at 120x90.
const PLACEHOLDER_MAX_WIDTH = 120;

const PROMOTION_DEBOUNCE = 150;
// A correction whose tile is not on screen yet is retried rather than dropped.
const PROMOTION_RETRY_DELAY = 900;
const PROMOTION_MAX_ATTEMPTS = 5;
const CACHE_KEY = 'foxtended-thumb-quality';
// The ladder and the revision the stored answers belong to, e.g. "5r2".
const CACHE_CAP_KEY = 'foxtended-thumb-quality-cap';
// Answers stored by an older revision are dropped, as they can hold a timeout
// saved as a miss.
const CACHE_REVISION = 2;
const CACHE_LIMIT = 1200;
const CACHE_SAVE_DEBOUNCE = 4000;
const PENDING_LIMIT = 1500;

// Limits of the scan that runs when no known path matched. The depth has to
// reach a tile's thumbnail: 13 in a continuation, two more in a row of the
// watch page's playlist.
const SCAN_MAX_NODES = 6000;
const SCAN_MAX_DEPTH = 16;

// --- Quality ladder -------------------------------------------------------
// Ordered worst to best; the index is the rank stored in the cache.
//   hqdefault     480x360   4:3, letterboxed — exists for every video ever
//   sddefault     640x480   4:3, letterboxed
//   hq720        1280x720   16:9 native crop
//   maxresdefault 1280x720+ 16:9, only when the source was >= 720p
const QUALITY_NAMES = ['default', 'mqdefault', 'hqdefault', 'sddefault', 'hq720', 'maxresdefault'];
const RANK = { default: 0, mqdefault: 1, hqdefault: 2, sddefault: 3, hq720: 4, maxresdefault: 5 };

/** The rung that is always present. Nothing is ever emitted below this. */
const FLOOR_RANK = RANK.hqdefault;

/** Rungs generated for every video ever uploaded. Above this needs proof. */
const GUARANTEED_RANK = RANK.hqdefault;

/**
 * The best rung a mode draws or probes for. hq720 is not probed after a miss of
 * maxresdefault, as the two have the same size for nearly every video.
 */
function usefulRankFor(mode) {
  return mode === 'sd' ? RANK.sddefault : RANK.maxresdefault;
}

/**
 * Whether the mode draws its rung before it is known to exist and corrects a
 * miss afterwards.
 */
function drawsUnproven(mode) {
  return mode === 'sd' || mode === 'eager';
}

/** The best rung the current mode emits or probes for. */
let usefulRank = usefulRankFor(qualityMode);

// A probe that learned nothing: it ran out of time, or the network failed. A
// missing rung does get an answer, a 404 or a tiny grey placeholder.
const UNKNOWN = 'unknown';

// `\w+` takes any name: one the ladder does not know is left alone, and a test
// variant (hqdefault_custom_2) is ranked low (rankOf).
const THUMB_URL_RE = /^https?:\/\/i\.ytimg\.com\/vi(?:_webp)?\/([\w-]+)\/(\w+)\.(?:jpg|jpeg|webp|png)/;
const THUMB_IN_CSS_RE = /i\.ytimg\.com\/vi(?:_webp)?\/([\w-]+)\/(\w+)\.(?:jpg|jpeg|webp|png)/;

// A thumbnail test variant ("Test & Compare": hqdefault_custom_1 to _3) exists
// only at the small signed size the response names. It is ranked below the
// floor, so the video's own thumbnail replaces it.
const TEST_VARIANT_RE = /^([a-z\d]+)_custom_\d+$/;

/** The rank of a thumbnail basename; undefined for a name the ladder cannot map. */
function rankOf(name) {
  const rank = RANK[name];
  if (rank !== undefined) return rank;
  const variant = TEST_VARIANT_RE.exec(name);
  return variant && RANK[variant[1]] !== undefined ? RANK.mqdefault : undefined;
}

const DOM_SELECTOR = 'ytlr-thumbnail-details, ytlr-surface-page, thumbnail image';

// --- Runtime capability ---------------------------------------------------
// Synchronous, as the first response can arrive before an async check is done.
const webpSupported = (() => {
  if (!USE_WEBP) return false;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    return canvas.toDataURL('image/webp').indexOf('data:image/webp') === 0;
  } catch {
    return false;
  }
})();

// --- State ----------------------------------------------------------------
let enabled = (configRead('thumbnailQuality') || 'off') !== 'off';

/** videoId -> verified rank. Survives navigation and restarts. */
const qualityCache = new Map();
/**
 * Entries of the cache whose probe learned nothing ('safe' only): they hold for
 * this session and are not saved, so the next one asks again.
 */
const unconfirmed = new Set();
/** Insertion-ordered probe backlog of videoIds. */
const probeQueue = new Set();
// The videos the current parse queued; deferProbes() makes them the latest
// parse and empties it.
const queuedByParse = [];
// The videos the latest parse queued: only these may use its
// PROBE_URGENT_BURST.
const latestParse = new Set();
/**
 * Every videoId queued this session: one attempt each, answered or not. One the
 * cache drops is taken out, so it can be probed again.
 */
const probeAttempted = new Set();
const pendingPromotions = new Map();
const promotionAttempts = new Map();
/**
 * videoId -> the thumbnail entries an unverified URL was written into. They are
 * the very objects the app holds, and a tile reads its `url` only when it
 * scrolls into view, so a correction written into them reaches a tile before it
 * is ever drawn grey.
 */
const pendingEntries = new Map();
/** videoId -> highest rank already known good, so corrections cannot regress. */
const provenFloor = new Map();
/**
 * videoId -> the rank its entries were corrected to. settledThumbnailUrl() uses
 * it for the entries the correction did not reach.
 */
const settledRanks = new Map();

let activeProbes = 0;
let saveTimer = null;
let promoteTimer = null;
let probePump = null;
let probeTimer = null;
// On a clock that only goes forward: the TV can set its own back, which would
// make the waits longer.
let lastParseAt = -Infinity;
let lastNavAt = -Infinity;
// Goes up when the cache is reset (a mode with another rung), so a probe still
// out does not write its answer into the new one.
let probeGeneration = 0;
let urgentLeft = 0;
let visibleBudget = 0;
let visibleSample = null;
let visibleSampleAt = 0;

const now =
  window.performance && typeof window.performance.now === 'function'
    ? () => window.performance.now()
    : () => Date.now();

const idle =
  typeof window.requestIdleCallback === 'function'
    ? (cb) => window.requestIdleCallback(cb, { timeout: 500 })
    : (cb) => setTimeout(cb, 32);

function debugLog(...args) {
  if (DEBUG) console.info('[ThumbQuality]', ...args);
}

/** Sets `key`, dropping the oldest entry at `limit`; returns the dropped key, or null. */
function capSet(map, key, value, limit) {
  let evicted = null;
  // Only a new key makes room: overwriting one must not cost another video.
  if (map.size >= limit && !map.has(key)) {
    evicted = map.keys().next().value;
    map.delete(evicted);
  }
  map.set(key, value);
  return evicted;
}

// --- Persistent cache -----------------------------------------------------
// Stored as "id:rank,id:rank": quick to read at the start, and no use of
// JSON.stringify, which is hooked.

/** What CACHE_CAP_KEY holds for the current ladder and revision. */
function capMarker() {
  return usefulRank + 'r' + CACHE_REVISION;
}

/** Forgets the stored answers and records the current ladder and revision. */
function dropStoredCache() {
  try {
    window.localStorage.removeItem(CACHE_KEY);
    window.localStorage.setItem(CACHE_CAP_KEY, capMarker());
  } catch {
    // Storage refused: the answers are still forgotten for this session.
  }
}

function loadCache() {
  try {
    // The stored answers are good only for the ladder and the revision that
    // wrote them.
    if (window.localStorage.getItem(CACHE_CAP_KEY) !== capMarker()) {
      dropStoredCache();
      return;
    }
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return;
    const parts = raw.split(',');
    for (let i = 0; i < parts.length; i++) {
      const entry = parts[i];
      const sep = entry.lastIndexOf(':');
      if (sep < 1) continue;
      const rank = +entry.slice(sep + 1);
      if (rank >= 0 && rank < QUALITY_NAMES.length) qualityCache.set(entry.slice(0, sep), rank);
    }
    debugLog(`loaded ${qualityCache.size} cached qualities`);
  } catch {
    // Private mode / quota / storage disabled — the cache is an optimisation.
  }
}

function saveCache() {
  saveTimer = null;
  try {
    const out = [];
    // A Map keeps the order of insertion, so the oldest entries are left out.
    let skip = qualityCache.size - CACHE_LIMIT;
    qualityCache.forEach((rank, id) => {
      if (skip-- > 0) return;
      if (!unconfirmed.has(id)) out.push(id + ':' + rank);
    });
    window.localStorage.setItem(CACHE_KEY, out.join(','));
    window.localStorage.setItem(CACHE_CAP_KEY, capMarker());
  } catch {
    // Ignore.
  }
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(saveCache, CACHE_SAVE_DEBOUNCE);
}

// --- URL rewriting --------------------------------------------------------

/**
 * `forceJpeg`: every video has an hqdefault.jpg, not every one an
 * hqdefault.webp, so the fallback is always a JPEG.
 */
function buildUrl(videoId, name, forceJpeg) {
  return webpSupported && !forceJpeg
    ? 'https://i.ytimg.com/vi_webp/' + videoId + '/' + name + '.webp'
    : 'https://i.ytimg.com/vi/' + videoId + '/' + name + '.jpg';
}

/**
 * Puts one thumbnail URL on the best rung its video is known to have (`proven`
 * in this response, or an earlier probe), up to the mode's own. While that is
 * not known a probe is queued, and the modes that draw unproven rungs use
 * theirs at once. Width and height are left alone, as the app sizes its tiles
 * by them. Returns 1 when the URL changed.
 */
function upgradeEntry(entry, proven) {
  const url = entry.url;
  // Cheap rejection first: almost every string in a response is not a URL.
  if (typeof url !== 'string' || url.charCodeAt(0) !== 104 /* h */) return null;
  if (url.indexOf('i.ytimg.com/vi') === -1) return null;

  const match = THUMB_URL_RE.exec(url);
  if (!match) return null;

  const videoId = match[1];
  const currentRank = rankOf(match[2]);
  // A name the ladder does not know (a Shorts crop, a storyboard) is left as
  // sent.
  if (currentRank === undefined) return null;

  const verified = qualityCache.get(videoId);

  let ceiling = proven === undefined ? GUARANTEED_RANK : proven;
  const ceilingBeforeMode = verified !== undefined && verified > ceiling ? verified : ceiling;

  if (verified !== undefined) {
    // A probe's answer outranks the mode: unproven rungs are drawn only for a
    // video that is not known yet.
    ceiling = ceilingBeforeMode;
  } else if (drawsUnproven(qualityMode)) {
    ceiling = usefulRank;
  }

  // The modes differ in whether an unproven rung may be drawn meanwhile. Not
  // limited by the tile's width: nothing would then want more than what is
  // proven, and no probe would run.
  const useful = usefulRank;
  let target = useful > ceiling ? ceiling : useful;
  // Never hand back something worse than YouTube offered.
  if (target < currentRank) target = currentRank;

  // The probe's answer can still change this entry: up in 'safe' mode, down in
  // the modes that draw unproven rungs. So it is kept (trackPending) for the
  // answer to be written back.
  const unresolved = verified === undefined && (useful > ceiling || target > ceilingBeforeMode);
  if (unresolved) scheduleProbe(videoId);

  // At or below the guaranteed rung always the JPEG: only that is sure to
  // exist.
  const next = buildUrl(videoId, QUALITY_NAMES[target], target <= GUARANTEED_RANK);
  // Tracked even when the URL stays as sent: the probe's answer still has to
  // be written back into this entry.
  if (unresolved) trackPending(videoId, entry, ceilingBeforeMode);
  if (next === url) return 0;
  entry.url = next;
  return 1;
}

/**
 * Keeps an entry whose URL a probe can still change. Capped: one that is
 * dropped is still corrected on screen by the promotion sweep.
 */
function trackPending(videoId, entry, floor) {
  let entries = pendingEntries.get(videoId);
  if (!entries) {
    if (pendingEntries.size >= PENDING_LIMIT) {
      const oldest = pendingEntries.keys().next().value;
      pendingEntries.delete(oldest);
      provenFloor.delete(oldest);
    }
    entries = [];
    pendingEntries.set(videoId, entries);
  }
  // The best rung the video is known to have. A correction never goes below it,
  // so a missing maxresdefault does not cost an hq720 YouTube itself sent.
  const known = provenFloor.get(videoId);
  if (known === undefined || floor > known) provenFloor.set(videoId, floor);
  if (entries.length < 8) entries.push(entry);
}

/**
 * Rewrites every URL in a thumbnail container in place: `{ thumbnails: [...] }`
 * (tileRenderer and others) or `{ sources: [...] }` (the newer *ViewModel
 * schema).
 */
function upgradeContainer(container) {
  if (!container) return 0;
  const list = container.thumbnails || container.sources;
  if (!Array.isArray(list) || list.length === 0) return 0;

  // The highest rung YouTube put in this container: what it sent exists, so it
  // needs no probe.
  let proven = GUARANTEED_RANK;
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (!entry || typeof entry.url !== 'string') continue;
    const m = THUMB_URL_RE.exec(entry.url);
    const r = m ? rankOf(m[2]) : undefined;
    if (r !== undefined && r > proven) proven = r;
  }

  let changed = 0;
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (!entry) continue;
    if (typeof entry.url !== 'string') continue;
    changed += upgradeEntry(entry, proven);
  }
  return changed;
}

// --- Item-level paths -----------------------------------------------------
// The known shapes of an item, read directly with no search, and the older
// renderers.

function upgradeItem(item) {
  if (!item || typeof item !== 'object') return 0;
  let changed = 0;

  // A watch-page playlist row wraps the tile one level deeper.
  const tile = item.tileRenderer || item.playlistPanelVideoWrapperRenderer?.primaryRenderer?.tileRenderer;

  if (tile) {
    const header = tile.header?.tileHeaderRenderer;
    changed += upgradeContainer(header?.thumbnail);
    changed += upgradeContainer(header?.thumbnailViewModel?.image);
    // The long-press menu has its own copy of the URL. Rewritten too, so
    // opening the menu loads no second picture.
    changed += upgradeContainer(tile.onLongPressCommand?.showMenuCommand?.thumbnail);
    return changed;
  }

  changed += upgradeContainer(item.previewButtonRenderer?.thumbnail);
  changed += upgradeContainer(item.pivotVideoRenderer?.thumbnail);
  const lockup = item.lockupViewModel;
  const picture = lockup?.contentImage;
  changed += upgradeContainer(picture?.thumbnailViewModel?.image);
  // A playlist's, drawn as the top one of a stack.
  changed += upgradeContainer(picture?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel?.image);
  // Its long-press menu has a copy of its own, as a tile's.
  changed += upgradeContainer(lockup?.rendererContext?.commandContext?.onLongPress?.innertubeCommand?.showMenuCommand?.thumbnail);
  // Legacy renderers — not produced by current tvhtml5 builds, but free.
  changed += upgradeContainer(item.gridVideoRenderer?.thumbnail);
  changed += upgradeContainer(item.compactVideoRenderer?.thumbnail);
  changed += upgradeContainer(item.videoRenderer?.thumbnail);
  return changed;
}

function upgradeItems(items) {
  if (!Array.isArray(items)) return 0;
  let changed = 0;
  for (let i = 0; i < items.length; i++) changed += upgradeItem(items[i]);
  return changed;
}

function upgradeSectionList(contents) {
  if (!Array.isArray(contents)) return 0;
  let changed = 0;

  for (let i = 0; i < contents.length; i++) {
    const section = contents[i];
    if (!section) continue;

    const shelf = section.shelfRenderer;
    if (shelf) {
      const content = shelf.content;
      if (content) {
        changed += upgradeItems(content.horizontalListRenderer?.items);
        changed += upgradeItems(content.gridRenderer?.items);
        changed += upgradeItems(content.expandedShelfContentsRenderer?.items);
      }
      continue;
    }

    if (section.gridRenderer) {
      changed += upgradeItems(section.gridRenderer.items);
      continue;
    }
    if (section.horizontalListRenderer) {
      changed += upgradeItems(section.horizontalListRenderer.items);
      continue;
    }
    // Search interleaves bare items among the shelves.
    changed += upgradeItem(section);
  }
  return changed;
}

function getByPath(obj, parts) {
  let current = obj;
  for (let i = 0; i < parts.length; i++) {
    if (current == null) return undefined;
    current = current[parts[i]];
  }
  return current;
}

// --- Response-type dispatch ----------------------------------------------
// The same paths as SCHEMA_REGISTRY in adblock.js.

const P = {
  HOME: ['contents', 'tvBrowseRenderer', 'content', 'tvSurfaceContentRenderer', 'content', 'sectionListRenderer', 'contents'],
  TABS: ['contents', 'tvBrowseRenderer', 'content', 'tvSecondaryNavRenderer', 'sections'],
  SEARCH: ['contents', 'sectionListRenderer', 'contents'],
  CONT_SECTION: ['continuationContents', 'sectionListContinuation', 'contents'],
  CONT_TVSURFACE: ['continuationContents', 'tvSurfaceContentContinuation', 'content', 'sectionListRenderer', 'contents'],
  CONT_GRID: ['continuationContents', 'gridContinuation', 'items'],
  CONT_HORIZ: ['continuationContents', 'horizontalListContinuation', 'items'],
  PIVOT: ['contents', 'singleColumnWatchNextResults', 'pivot', 'sectionListRenderer', 'contents'],
  AUTOPLAY: ['contents', 'singleColumnWatchNextResults', 'autoplay', 'autoplay'],
  REPLAY_BG: ['playerOverlays', 'playerOverlayRenderer', 'replay', 'playerOverlayReplayRenderer', 'background'],
  CURRENT_THUMB: ['currentVideoThumbnail'],
  MICROFORMAT: ['microformat', 'playerMicroformatRenderer', 'thumbnail'],
  VIDEO_DETAILS: ['videoDetails', 'thumbnail']
};

function upgradeAutoplaySets(sets) {
  if (!Array.isArray(sets)) return 0;
  let changed = 0;
  for (let i = 0; i < sets.length; i++) {
    const item =
      sets[i]?.nextVideoRenderer?.autoplayVideoWrapperRenderer?.primaryEndpointRenderer?.autoplayEndpointRenderer?.item;
    if (item) changed += upgradeItem(item);
  }
  return changed;
}

function upgradeAutoplay(autoplay) {
  if (!autoplay) return 0;
  let changed = 0;
  changed += upgradeAutoplaySets(autoplay.sets);
  changed += upgradeAutoplaySets(autoplay.modifiedSets);
  changed += upgradeContainer(autoplay.replayVideoRenderer?.pivotVideoRenderer?.thumbnail);
  return changed;
}

function upgradeBrowseTabs(sections) {
  if (!Array.isArray(sections)) return 0;
  let changed = 0;
  for (let i = 0; i < sections.length; i++) {
    const tabs = sections[i]?.tvSecondaryNavSectionRenderer?.tabs;
    if (!Array.isArray(tabs)) continue;
    for (let j = 0; j < tabs.length; j++) {
      const content = tabs[j]?.tabRenderer?.content;
      if (!content) continue;
      changed += upgradeSectionList(content.sectionListRenderer?.contents);
      const surface = content.tvSurfaceContentRenderer?.content;
      changed += upgradeSectionList(surface?.sectionListRenderer?.contents);
      // The Library's tabs come as a bare grid, deeper than the scan below looks.
      changed += upgradeItems(surface?.gridRenderer?.items);
    }
  }
  return changed;
}

function upgradeActions(actions) {
  if (!Array.isArray(actions)) return 0;
  let changed = 0;
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if (!action) continue;
    changed += upgradeItems(action.reloadContinuationItemsCommand?.continuationItems);
    changed += upgradeItems(action.appendContinuationItemsAction?.continuationItems);
  }
  return changed;
}

/**
 * Continuation payloads, in all four shapes. Called for every response: a shelf
 * continuation under the playing video still carries
 * `contents.singleColumnWatchNextResults`, so it is typed NEXT, not
 * CONTINUATION.
 */
function upgradeContinuation(data) {
  let changed = 0;
  changed += upgradeSectionList(getByPath(data, P.CONT_SECTION));
  changed += upgradeSectionList(getByPath(data, P.CONT_TVSURFACE));
  changed += upgradeItems(getByPath(data, P.CONT_GRID));
  changed += upgradeItems(getByPath(data, P.CONT_HORIZ));
  return changed;
}

// Continuations without video thumbnails: live chat asks every few seconds, and
// a scan of each answer would find nothing.
const NO_THUMBNAIL_CONTINUATIONS = {
  liveChatContinuation: true,
  commentRepliesContinuation: true,
  commentSectionContinuation: true
};

/** Whether an item section holds comments: tiles come under the same name. */
function isCommentSection(key, section) {
  const first = key === 'itemSectionContinuation' && section && section.contents && section.contents[0];
  return !!first && !!(first.commentThreadRenderer || first.commentRenderer);
}

/** Whether every key of the continuation is one known to hold no thumbnails. */
function isThumbnailFreeContinuation(contents) {
  if (!contents || typeof contents !== 'object') return false;
  let any = false;
  for (const key in contents) {
    if (!NO_THUMBNAIL_CONTINUATIONS[key] && !isCommentSection(key, contents[key])) return false;
    any = true;
  }
  return any;
}

/**
 * Last resort when the known paths gave nothing: a limited walk through the
 * response, so the feature still works after YouTube moves things.
 */
function scanForThumbnails(root) {
  if (!root || typeof root !== 'object') return 0;
  const queue = [root, 0];
  let index = 0;
  let visited = 0;
  let changed = 0;

  while (index < queue.length) {
    if (++visited > SCAN_MAX_NODES) break;
    const node = queue[index++];
    const depth = queue[index++];
    if (!node || typeof node !== 'object' || depth > SCAN_MAX_DEPTH) continue;

    if (Array.isArray(node.thumbnails) || Array.isArray(node.sources)) changed += upgradeContainer(node);

    const nextDepth = depth + 1;
    for (const key in node) {
      const value = node[key];
      if (value && typeof value === 'object') queue.push(value, nextDepth);
    }
  }
  if (DEBUG && changed) debugLog(`fallback scan upgraded ${changed} (visited ${visited})`);
  return changed;
}

/**
 * Called from the JSON.parse hook of adblock.js, with the response type it has
 * already detected.
 */
export function upgradeResponseThumbnails(data, responseType) {
  if (!enabled || !data || typeof data !== 'object' || Array.isArray(data)) return 0;

  // On every parse, even one that changes nothing: each response means the user
  // is moving, and the probes wait for quiet.
  lastParseAt = now();

  // Before the switch: a response of any type can carry a continuation beside
  // its own contents.
  let changed = data.continuationContents ? upgradeContinuation(data) : 0;
  let scanned = false;

  switch (responseType) {
    case 'HOME_BROWSE':
      changed += upgradeSectionList(getByPath(data, P.HOME));
      break;
    case 'BROWSE_TABS':
      changed += upgradeBrowseTabs(getByPath(data, P.TABS));
      break;
    case 'SEARCH':
      changed += upgradeSectionList(getByPath(data, P.SEARCH));
      break;
    case 'CONTINUATION':
      // Read above already. A live chat or comment answer has no video
      // thumbnails and must not get the scan below.
      if (isThumbnailFreeContinuation(data.continuationContents)) return changed;
      break;
    case 'SHORTS_SEQUENCE':
      changed += upgradeItems(data.entries);
      break;
    case 'ACTION':
      // A body can carry both lists, and the second is not a fallback.
      changed += upgradeActions(data.onResponseReceivedActions);
      changed += upgradeActions(data.onResponseReceivedEndpoints);
      break;
    case 'NEXT':
      changed += upgradeSectionList(getByPath(data, P.PIVOT));
      changed += upgradeAutoplay(getByPath(data, P.AUTOPLAY));
      changed += upgradeContainer(getByPath(data, P.REPLAY_BG));
      changed += upgradeContainer(getByPath(data, P.CURRENT_THUMB));
      break;
    case 'PLAYER':
      changed += upgradeContainer(getByPath(data, P.VIDEO_DETAILS));
      changed += upgradeContainer(getByPath(data, P.MICROFORMAT));
      changed += upgradeContainer(getByPath(data, P.REPLAY_BG));
      break;
    default:
      changed += scanForThumbnails(data);
      scanned = true;
  }

  // A known response type that yielded nothing means the shape moved.
  if (changed === 0 && !scanned) changed += scanForThumbnails(data);

  if (DEBUG && changed) debugLog(`${responseType}: rewrote ${changed} thumbnail URLs`);
  // Even when nothing changed: a URL that is already at its rung can have
  // queued a probe.
  deferProbes();
  // A response comes with a scroll, which can have brought a tile that waits
  // for its correction on screen.
  if (pendingPromotions.size > 0 && !promoteTimer) {
    promoteTimer = setTimeout(runPromotionSweep, PROMOTION_DEBOUNCE);
  }
  return changed;
}

/**
 * `url` at the rung the video is now known to have, when it still stands at the
 * mode's unproven one; any other URL comes back as it is. For the entries the
 * correction did not reach (trackPending keeps eight per video).
 */
export function settledThumbnailUrl(url) {
  if (typeof url !== 'string') return url;
  const match = THUMB_URL_RE.exec(url);
  if (!match) return url;
  const settledHere = settledRanks.get(match[1]);
  const verified = settledHere !== undefined ? settledHere : qualityCache.get(match[1]);
  const rank = rankOf(match[2]);
  if (verified === undefined || rank !== usefulRank || verified >= rank) return url;
  const settled = verified < FLOOR_RANK ? FLOOR_RANK : verified;
  return buildUrl(match[1], QUALITY_NAMES[settled], settled <= GUARANTEED_RANK);
}

// --- Verification ---------------------------------------------------------

/**
 * Whether the URL exists, by a HEAD request: true, false (a 404 or the tiny
 * grey placeholder), UNKNOWN (a timeout), or null when the answer could not be
 * read: no Content-Length, or a request error, which a cross-origin 404 looks
 * like too. The caller loads the image then.
 */
function headExists(url) {
  return new Promise((resolve) => {
    let xhr;
    try {
      xhr = new XMLHttpRequest();
      xhr.open('HEAD', url, true);
    } catch {
      resolve(UNKNOWN);
      return;
    }
    xhr.timeout = PROBE_TIMEOUT;
    xhr.onload = () => {
      if (xhr.status === 404) return resolve(false);
      // Any other error (429, 503) says nothing about this image, so it is no
      // miss.
      if (xhr.status < 200 || xhr.status >= 300) return resolve(UNKNOWN);
      const length = parseInt(xhr.getResponseHeader('Content-Length'), 10);
      resolve(isNaN(length) ? null : length > PLACEHOLDER_MAX_BYTES);
    };
    xhr.onerror = () => resolve(null);
    xhr.ontimeout = () => resolve(UNKNOWN);
    xhr.onabort = () => resolve(UNKNOWN);
    try {
      xhr.send();
    } catch {
      resolve(UNKNOWN);
    }
  });
}

/**
 * Whether the URL exists, by loading the image: for tiles already drawn, where
 * it comes out of the browser's cache, and when a HEAD could not tell.
 */
function imageExists(url) {
  return new Promise((resolve) => {
    let img;
    try {
      img = new Image();
    } catch {
      resolve(UNKNOWN);
      return;
    }
    let settled = false;
    let timer = null;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };
    // A missing one loads as the grey placeholder, told by its width.
    img.onload = () => finish(img.naturalWidth > PLACEHOLDER_MAX_WIDTH);
    // An error is a load that got no answer, not a miss.
    img.onerror = () => finish(UNKNOWN);
    timer = setTimeout(() => finish(UNKNOWN), PROBE_TIMEOUT);
    img.src = url;
  });
}

function scheduleProbe(videoId) {
  if (!enabled) return;
  if (qualityCache.has(videoId)) return;
  // One attempt per video per session, whatever came of it, or the same tiles
  // would be asked for again on every scroll.
  if (probeAttempted.has(videoId)) return;
  if (probeAttempted.size >= PROBE_ATTEMPT_LIMIT) return;
  probeAttempted.add(videoId);
  probeQueue.add(videoId);
  queuedByParse.push(videoId);
}

/**
 * The useful rung if it exists, else the guaranteed floor; null when the probe
 * learned nothing (a timeout or a network error).
 */
async function resolveQuality(videoId, onScreen) {
  // On screen the browser has the image already. Off screen a HEAD, so no
  // picture is loaded that nobody looks at.
  const rank = usefulRank;
  const url = buildUrl(videoId, QUALITY_NAMES[rank]);
  let exists = await (onScreen ? imageExists : headExists)(url);
  // The HEAD could not tell: ask the image.
  if (exists === null) exists = await imageExists(url);
  if (exists === UNKNOWN) return null;
  return exists ? rank : FLOOR_RANK;
}

/** Rewrite the entries we gambled on now that the answer is known. */
function applyCorrection(videoId, rank) {
  const entries = pendingEntries.get(videoId);
  if (!entries) return;
  pendingEntries.delete(videoId);
  const url = buildUrl(videoId, QUALITY_NAMES[rank], rank <= GUARANTEED_RANK);
  for (let i = 0; i < entries.length; i++) {
    if (entries[i] && entries[i].url !== url) entries[i].url = url;
  }
}

/** Resolved rank clamped to what the video was already known to support. */
function settledRank(videoId, resolved) {
  const floor = provenFloor.get(videoId);
  provenFloor.delete(videoId);
  return floor !== undefined && floor > resolved ? floor : resolved;
}

function onProbeDone(videoId, rank, generation) {
  // The correction changes what is drawn, so the list of drawn tiles is made
  // anew at the next look. The old one stays to compare with, or a finished
  // probe would refill the on-screen budget as a new screen does.
  visibleSampleAt = 0;
  activeProbes--;

  // Answered for a ladder that no longer applies (the mode changed meanwhile):
  // dropped, and the video is probed again when a parse next brings it.
  if (generation !== probeGeneration) {
    drainProbes();
    return;
  }

  // Nothing learned: not saved, so the next session asks again, and not queued
  // again in this one (probeAttempted). The modes that draw unproven rungs keep
  // what they drew, while 'safe' holds the floor for this session.
  const unknown = typeof rank !== 'number';
  if (unknown && drawsUnproven(qualityMode)) {
    pendingEntries.delete(videoId);
    provenFloor.delete(videoId);
    drainProbes();
    return;
  }
  const resolved = unknown ? FLOOR_RANK : rank;
  // A video the cache no longer remembers can be probed again when it comes
  // back.
  const evicted = capSet(qualityCache, videoId, resolved, CACHE_LIMIT);
  if (evicted !== null) {
    probeAttempted.delete(evicted);
    unconfirmed.delete(evicted);
  }
  if (unknown) {
    unconfirmed.add(videoId);
  } else {
    unconfirmed.delete(videoId);
    scheduleSave();
  }

  // 1. Write the answer into the response objects the app still holds: a tile
  //    that has not scrolled into view yet reads its `url` only then.
  const settled = settledRank(videoId, resolved);
  capSet(settledRanks, videoId, settled, CACHE_LIMIT);
  applyCorrection(videoId, settled);

  // 2. Queue a DOM sweep for tiles that were already on screen.
  if (ENABLE_LIVE_PROMOTION) {
    pendingPromotions.set(videoId, settled);
    if (!promoteTimer) promoteTimer = setTimeout(runPromotionSweep, PROMOTION_DEBOUNCE);
  }

  drainProbes();
}

/**
 * Called from the parse. The first videos it queued, which are what the user is
 * looking at, are probed at once, the rest when the user has stopped moving.
 */
function deferProbes() {
  if (!enabled || probeQueue.size === 0) {
    queuedByParse.length = 0;
    return;
  }
  // A parse that queued nothing leaves the latest parse and its budget as they
  // are.
  if (queuedByParse.length > 0) {
    latestParse.clear();
    for (let i = 0; i < queuedByParse.length; i++) latestParse.add(queuedByParse[i]);
    queuedByParse.length = 0;
    urgentLeft = PROBE_URGENT_BURST;
  }
  visibleBudget = PROBE_VISIBLE_BURST;
  drainProbes();
  if (!probeTimer) probeTimer = setTimeout(drainProbes, PROBE_IDLE_DELAY);
}

/**
 * The ids of the videos whose thumbnails are drawn now, which are the ones on
 * or near the screen, as YouTube draws no others. Read from the inline style,
 * which needs no layout; the IntersectionObserver polyfill of webOS 3 would ask
 * for one again and again.
 */
function sampleRenderedIds() {
  const at = now();
  if (visibleSample && at - visibleSampleAt < VISIBLE_SAMPLE_TTL) return visibleSample;

  let nodes;
  try {
    nodes = document.querySelectorAll(DOM_SELECTOR);
  } catch {
    return null;
  }

  const ids = new Set();
  for (let i = 0; i < nodes.length; i++) {
    const background = nodes[i].style && nodes[i].style.backgroundImage;
    if (!background) continue;
    const match = THUMB_IN_CSS_RE.exec(background);
    if (match) ids.add(match[1]);
  }
  // New tiles on screen bring a new budget: a scroll through rows that are
  // already loaded brings no parse to do it.
  if (visibleSample === null || !sameIds(visibleSample, ids)) {
    visibleBudget = PROBE_VISIBLE_BURST;
  }

  visibleSample = ids;
  visibleSampleAt = at;
  return ids;
}

function sameIds(a, b) {
  if (a.size !== b.size) return false;
  const iterator = a.values();
  let step = iterator.next();
  while (!step.done) {
    if (!b.has(step.value)) return false;
    step = iterator.next();
  }
  return true;
}

/** Appends to `picked`, up to `limit`, the ids of `set` that are queued and not picked yet. */
function takeFrom(set, picked, limit) {
  const iterator = set.values();
  let step = iterator.next();
  while (!step.done && picked.length < limit) {
    const id = step.value;
    if (probeQueue.has(id) && picked.indexOf(id) === -1) picked.push(id);
    step = iterator.next();
  }
}

/**
 * Up to `limit` queued ids: the drawn tiles first, then the latest parse's in
 * its order, then the head of the queue. Each tier is first only for what its
 * budget lets go now (admitToTier), and is read from its own small set, not from
 * the whole queue.
 */
function pickProbeIds(rendered, limit) {
  const picked = [];
  if (limit <= 0) return picked;
  // Only as many as the tier's budget lets go now, so tiles that would have to
  // wait do not take the slots of the next tier.
  if (rendered && visibleBudget > 0) takeFrom(rendered, picked, Math.min(limit, visibleBudget));
  if (urgentLeft > 0 && picked.length < limit) takeFrom(latestParse, picked, Math.min(limit, picked.length + urgentLeft));
  // What is left waits for idle, in the same order.
  if (rendered && picked.length < limit) takeFrom(rendered, picked, limit);
  if (picked.length < limit) takeFrom(latestParse, picked, limit);
  if (picked.length < limit) takeFrom(probeQueue, picked, limit);
  return picked;
}

/**
 * Whether a picked video may go now, at the cost of its tier's budget: a drawn
 * tile first, then the head of the latest parse. Everything else waits until
 * the user has stopped moving. A tile one tier refuses can still go in a lower
 * one.
 */
function admitToTier(videoId, onScreen) {
  if (onScreen && visibleBudget > 0) {
    visibleBudget--;
    return true;
  }
  if (urgentLeft > 0 && latestParse.has(videoId)) {
    urgentLeft--;
    return true;
  }
  return now() - lastParseAt >= PROBE_IDLE_DELAY;
}

function startProbe(videoId, onScreen, generation) {
  probeQueue.delete(videoId);
  latestParse.delete(videoId);
  if (qualityCache.has(videoId)) return;
  activeProbes++;
  resolveQuality(videoId, onScreen).then(
    (rank) => onProbeDone(videoId, rank, generation),
    () => onProbeDone(videoId, null, generation)
  );
}

/** One round of the queue, from the idle callback: as many probes as the slots and tiers allow. */
function runProbeRound() {
  probePump = null;
  if (!enabled || document.hidden) return;

  // The idle callback can land after a key press that arrived in between.
  const paused = navPauseLeft();
  if (paused > 0) {
    // In place of the idle timer: the queue goes on as soon as the remote is
    // quiet.
    if (probeTimer) clearTimeout(probeTimer);
    probeTimer = setTimeout(drainProbes, paused);
    return;
  }

  // Every slot taken: the probe that lands next drains again.
  const limit = MAX_CONCURRENT_PROBES - activeProbes;
  if (limit <= 0) return;

  // After some scrolling the tiles on screen stand far back in the queue, so a
  // longer queue goes by what is drawn now.
  const rendered = probeQueue.size >= VISIBILITY_SORT_MIN_QUEUE ? sampleRenderedIds() : null;
  const generation = probeGeneration;
  const ids = pickProbeIds(rendered, limit);
  let heldByIdle = false;
  for (let i = 0; i < ids.length; i++) {
    const onScreen = rendered ? rendered.has(ids[i]) : false;
    if (!admitToTier(ids[i], onScreen)) {
      heldByIdle = true;
      continue;
    }
    startProbe(ids[i], onScreen, generation);
  }

  // What was held back goes once the user has stopped moving, after the rest of
  // the delay, not a whole new one.
  if (probeQueue.size > 0 && !probeTimer) {
    const delay = heldByIdle ? Math.max(50, PROBE_IDLE_DELAY - (now() - lastParseAt)) : PROBE_IDLE_DELAY;
    probeTimer = setTimeout(drainProbes, delay);
  }
}

function drainProbes() {
  if (probeTimer) {
    clearTimeout(probeTimer);
    probeTimer = null;
  }
  if (!enabled || probePump || probeQueue.size === 0) return;

  // While the remote is moving not even the drawn tiles are probed: an image
  // load would compete with the row animation.
  const paused = navPauseLeft();
  if (paused > 0) {
    probeTimer = setTimeout(drainProbes, paused);
    return;
  }
  probePump = idle(runProbeRound);
}

/** Arrow keydown, capture phase: just a timestamp, nothing else runs here. */
function onNavKey(e) {
  if (NAV_KEY_CODES[e.keyCode]) lastNavAt = now();
}

/** Milliseconds left on the navigation pause; 0 when the remote is quiet. DeArrow keeps it too. */
export function navPauseLeft() {
  const left = NAV_PAUSE_MS - (now() - lastNavAt);
  return left > 0 ? left : 0;
}

// --- Live promotion -------------------------------------------------------
// Puts the corrected picture on tiles that are already drawn. One sweep does
// all the corrections, so the page is searched once.

function runPromotionSweep() {
  promoteTimer = null;
  if (!enabled || pendingPromotions.size === 0) return;
  if (document.hidden) {
    pendingPromotions.clear();
    return;
  }

  // While the remote is moving it waits, as a new picture would be decoded in
  // the middle of the row animation. pendingPromotions keeps the corrections.
  const paused = navPauseLeft();
  if (paused > 0) {
    promoteTimer = setTimeout(runPromotionSweep, paused);
    return;
  }

  let nodes;
  try {
    nodes = document.querySelectorAll(DOM_SELECTOR);
  } catch {
    pendingPromotions.clear();
    return;
  }

  const applied = new Set();
  let patched = 0;
  for (let i = 0; i < nodes.length; i++) {
    const element = nodes[i];
    const background = element.style && element.style.backgroundImage;
    if (!background) continue;

    const match = THUMB_IN_CSS_RE.exec(background);
    // A frame (hq1-hq3) or a Shorts crop is no rung of this ladder, and DeArrow
    // may be showing one on purpose.
    if (!match || rankOf(match[2]) === undefined) continue;

    const rank = pendingPromotions.get(match[1]);
    if (rank === undefined) continue;

    const next = buildUrl(match[1], QUALITY_NAMES[rank], rank === FLOOR_RANK);
    if (background.indexOf(next) !== -1) continue;

    // On top of the current picture, not in its place: that one shows until the
    // new one is decoded.
    element.style.backgroundImage = 'url("' + next + '"), ' + background;
    applied.add(match[1]);
    patched++;
  }

  // A correction that found no tile stays for a few rounds, as its tile is
  // often not in the page yet.
  pendingPromotions.forEach((rank, videoId) => {
    const attempts = (promotionAttempts.get(videoId) || 0) + 1;
    if (attempts >= PROMOTION_MAX_ATTEMPTS || applied.has(videoId)) {
      pendingPromotions.delete(videoId);
      promotionAttempts.delete(videoId);
    } else {
      promotionAttempts.set(videoId, attempts);
    }
  });
  if (pendingPromotions.size > 0 && !promoteTimer) {
    promoteTimer = setTimeout(runPromotionSweep, PROMOTION_RETRY_DELAY);
  }
  if (DEBUG && patched) debugLog(`promotion sweep patched ${patched} tiles`);
}

// --- Lifecycle ------------------------------------------------------------

function handleVisibilityChange() {
  if (document.hidden) {
    // webOS does not always send pagehide when the app is closed, so going to
    // the background is the last sure moment to save.
    flushCache();
  } else {
    deferProbes();
  }
}

function flushCache() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveCache();
  }
}

/** Stops everything queued; `keepCache` false drops the pending save instead of writing it. */
export function cleanup(keepCache = true) {
  probeQueue.clear();
  visibleSample = null;
  visibleBudget = 0;
  pendingEntries.clear();
  provenFloor.clear();
  promotionAttempts.clear();
  queuedByParse.length = 0;
  latestParse.clear();
  urgentLeft = 0;
  probeAttempted.clear();
  if (probeTimer) {
    clearTimeout(probeTimer);
    probeTimer = null;
  }
  pendingPromotions.clear();
  if (promoteTimer) {
    clearTimeout(promoteTimer);
    promoteTimer = null;
  }
  if (keepCache) {
    flushCache();
  } else if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  // Probes still out are left to finish: after switching off their answers are
  // still worth keeping, and after resetVerification() their generation is old
  // and they are dropped.
}

/**
 * Forgets every known rank, as it is good only for the ladder it was found with:
 * 'sd' stores sddefault for a video, the other modes maxresdefault or the floor.
 * `keepStored` leaves the stored answers to loadCache(), which drops those of
 * another ladder.
 */
function resetVerification(keepStored) {
  probeGeneration++;
  cleanup(false);
  qualityCache.clear();
  settledRanks.clear();
  unconfirmed.clear();
  if (!keepStored) dropStoredCache();
}

if (enabled) loadCache();
document.addEventListener('visibilitychange', handleVisibilityChange);
window.addEventListener('pagehide', flushCache);
// Always on, as it only reads one property per key press.
document.addEventListener('keydown', onNavKey, { capture: true, passive: true });

configAddChangeListener('thumbnailQuality', (evt) => {
  const value = evt.detail.newValue;
  const next = (value || 'off') !== 'off';
  // Off keeps the mode it had, so switching back on keeps what was learned for
  // it. After a restart on Off that mode is not known, so the stored answers
  // are left to loadCache().
  if (next) {
    const previousUseful = usefulRank;
    qualityMode = value;
    usefulRank = usefulRankFor(qualityMode);
    if (usefulRank !== previousUseful) resetVerification(!enabled);
  }
  if (next === enabled) return;
  enabled = next;
  if (enabled) loadCache();
  else cleanup();
});
