import { configGetAll, configAddChangeListener, forceQualityLines, forceQualityOn, hiddenOnSubscriptions, subscriptionsKinds } from './config';
import { makeAudioOnly } from './audio-only.js';
import { isShortsPage, isSearchPage } from './utils';
import { getWebOSVersion } from './webos-utils';
import { noteFormatsCut } from './speed/player-state.js';
import { FetchRegistry } from './hooks/fetch';
import { emptyUrl } from './hooks/empty-url.js';
import { isSearchFiltered } from './hooks/json-stringify';
import { upgradeResponseThumbnails } from './thumbnail-quality.js';
import { raiseRowsAhead } from './rows-ahead.js';
import { textOf, shownTitle, itemChannel, itemDurationSeconds, itemWatchedPercent, itemAgeDays, itemHandle, namedPage, pageChannel, isSameChannel, isLiveGame, keepsWatchedVideos, browseIdOf, playingPlaylistId, isMixId, isMixItem, isFilmToBuy, showsHidden, setShowsHidden } from './feed-filters.js';
import { extendLongPressMenu, queueShelf } from './long-press-menu.js';
import { noteQueuePlayability } from './video-queue.js';
import { notePlayability } from './refused-video.js';
import { noteLiveStart } from './live-start.js';
import { applyDeArrow } from './dearrow/index.js';
import { extractAiVideoId } from './ai-video-id.js';
import { isAiVideoStored } from './ai-video-store.js';
import { applySidebar } from './sidebar.js';
import { applyNextShort } from './next-short.js';
import { keepTiles } from './watched-bar.js';

const DEBUG = false;
const EMOJI_DEBUG = false;

let isFetchHooked = false;
let isXHRHooked = false;
let originalXHROpen = null;
let originalXHRSend = null;
const cachedWebOSVersion = getWebOSVersion();

// --- CONSTANTS & CONFIGURATION ---

// The request paths that are blocked (TELEMETRY_REGEX). '/api/stats/watchtime'
// and '/api/stats/playback' are left out on purpose: they count the view for
// the creator.
const BLOCKED_TELEMETRY_PATHS = [
  '/youtubei/v1/log_event',
  '/ptracking',
  '/api/stats/atr',
  '/api/stats/qoe',
  '/pagead/',
  '/eligibility_check'
];

const TELEMETRY_REGEX = new RegExp(
  BLOCKED_TELEMETRY_PATHS.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
);

const UI_STRINGS = {
  SHORTS_TITLE: 'Shorts'
};

// The shelves removed by their title, compared trimmed and lower-cased; the TV
// sends it in the account's language. In any language, Most relevant is told by
// its place on Subscriptions (leadShelfOf) and the live games by their tiles on
// Home and Gaming (isLiveGamesShelf).
const SHELF_TITLES = {
  TOP_LIVE_GAMES: new Set(['top live games', 'népszerű élő játékok']),
  MOST_RELEVANT: new Set(['most relevant', 'legrelevánsabb'])
};

// Home, Gaming, and the channel YouTube has for Gaming.
const LIVE_GAMES_PAGES = /^(?:FEtopics(?:_gaming)?|FEwhat_to_watch|UCOpNcN46UbXVtpKMrmU4Abg)$/;

const YT_CONSTANTS = {
  SHELF_TYPE_SHORTS: 'TVHTML5_SHELF_RENDERER_TYPE_SHORTS',
  TILE_STYLE_SHORTS: 'TILE_STYLE_YTLR_SHORTS',
  BADGE_STYLE_LIVE: 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE',
  BADGE_STYLE_UPCOMING: 'THUMBNAIL_OVERLAY_BADGE_STYLE_UPCOMING',
  CONTENT_TYPE_LIVE: 'TILE_CONTENT_TYPE_LIVE',
  CONTENT_TYPE_SHORTS: 'TILE_CONTENT_TYPE_SHORTS',
  CONTENT_TYPE_VIDEO_AD: 'TILE_CONTENT_TYPE_VIDEO_AD',
  LOCKUP_TYPE_SHORT: 'LOCKUP_CONTENT_TYPE_SHORT',
  VIDEO_TYPE_REEL_AD: 'REEL_VIDEO_TYPE_AD'
};

const CONFIG_KEYS = {
  ADBLOCK: 'enableAdBlock',
  TRACKING: 'enableTrackingBlock',
  SHORTS: 'removeGlobalShorts',
  LIVE: 'removeLiveVideos',
  UPCOMING: 'removeUpcomingVideos',
  MEMBERS: 'removeMembersOnly',
  FILMS: 'removeFilmsToBuy',
  AI: 'aiVideos',
  LIVE_GAMES: 'removeTopLiveGames',
  MIXES: 'removeMixes',
  MOST_RELEVANT: 'removeMostRelevant',
  RECOMMENDED: 'hideRecommendedVideos',
  EMOJI_FIX: 'enableLegacyEmojiFix',
  ENDCARDS: 'hideEndcards',
  PROMO_BUTTONS: 'hidePromoButtons',
  LIVE_CHAT: 'hideLiveChat',
  THUMBNAILS: 'thumbnailQuality',
  // "Are you still watching?" is one of the nag screens this switch bypasses.
  NAG_SCREENS: 'enableAutoLogin',
  AUTO_CAPTIONS: 'subtitlesAtStart',
  HIDE_WATCHED: 'hideWatchedVideos',
  MIN_LENGTH: 'minVideoLength',
  MAX_LENGTH: 'maxVideoLength',
  MAX_AGE: 'maxVideoAge',
  SEARCH_DATE: 'searchUploadDate',
  DUPLICATES: 'hideDuplicateVideos',
  SUBSCRIPTIONS: 'subscriptionsFilters',
  BLOCKED_CHANNELS: 'blockedChannels',
  BLOCKED_KEYWORDS: 'blockedKeywords',
  WORDS_IN_NAMES: 'blockedWordsInNames',
  HIDDEN_ROWS: 'hiddenRows',
  ORIGINAL_AUDIO: 'forceOriginalAudio',
  UPSCALED: 'removeUpscaledFormats',
  FORCE_QUALITY: 'forceQuality',
  LONG_PRESS: 'extendLongPressMenu',
  DEARROW: 'enableDeArrow',
  ORIGINAL_TITLES: 'dearrowUntranslatedTitles',
  HIDDEN_SIDEBAR: 'hiddenSidebarEntries',
  PREVIEW_HANDOVER: 'continuePreviews',
  PLAYLIST_PREVIEWS: 'playlistPreviews',
  PREVIEW_AUTO_OPEN: 'previewsOpenVideo',
  KEEP_ROW_SIZE: 'keepFocusedRowSize',
  PLAYLIST_NUMBERS: 'playlistNumbers'
};

// A video counts as watched from this much of its red progress bar.
const WATCHED_PERCENT = 90;

// Search, Uploaded: the age in days that is too old for the choice ("1 hour
// ago" lasts until 2 hours, "7 days ago" until 8 days).
const SEARCH_TOO_OLD = new Map([['hour', 2 / 24], ['today', 1], ['week', 8], ['month', 30], ['year', 365]]);

// One emoji character: the symbols below in the BMP, or any astral character
// (a surrogate pair).
const EMOJI_CHAR_RE = /[©®‼⁉™ℹ↔-↙↩↪⌚⌛⌨⏏⏩-⏳⏸-⏺Ⓜ▪▫▶◀◻-◾☀-☄☎☑☔☕☘☝☠☢☣☦☪☮☯☸-☺♀♂♈-♓♟♠♣♥♦♨♻♾♿⚒-⚗⚙⚛⚜⚠⚡⚪⚫⚰⚱⚽⚾⛄⛅⛎⛏⛑⛓⛔⛩⛪⛰-⛵⛷-⛺⛽✂✅✈-✍✏✒✔✖✝✡✨✳✴❄❇❌❎❓-❕❗❣❤➕-➗➡➰➿⤴⤵⬅-⬇⬛⬜⭐⭕〰〽㊗㊙]|[\uD83C-\uDBFF][\uDC00-\uDFFF]/;
// What may follow one: the emoji presentation selector, a skin tone, a tag
// character (the subdivision flags).
const EMOJI_MODIFIER = '(?:\\uFE0F|\\uD83C[\\uDFFB-\\uDFFF]|\\uDB40[\\uDC20-\\uDC7F])';
const EMOJI_CHAR = `(?:${EMOJI_CHAR_RE.source})`;
// One emoji as twemoji draws it, wrapped as a whole: a flag (two regional
// indicators), a keycap, or a character with its modifiers and the characters
// zero-width-joined to it. From mirijanristic's fork.
const EMOJI_RE = new RegExp(
  '\\uD83C[\\uDDE6-\\uDDFF]\\uD83C[\\uDDE6-\\uDDFF]|[#*0-9]\\uFE0F?\\u20E3|' +
  `${EMOJI_CHAR}${EMOJI_MODIFIER}*(?:\\u200D${EMOJI_CHAR}${EMOJI_MODIFIER}*)*`
);
const EMOJI_RE_CAP = new RegExp(`(${EMOJI_RE.source})`, 'g');
const EMOJI_RE_GLOBAL = new RegExp(EMOJI_RE.source, 'g');
// Stripped from a text first. \u200B and \u200C are the app's own marks around
// an emoji: a title that comes with them would look wrapped to emoji-font.js.
const CLEAN_TEXT_RE = /[\u200B\u200C\u2060\uFEFF]/g;
// Whether a text needs any emoji work, in one scan: most titles are plain text.
// Built from the source of EMOJI_CHAR_RE, so the alternatives cannot be one
// class.
// eslint-disable-next-line regexp/prefer-character-class
const NEEDS_TEXT_WORK_RE = new RegExp(EMOJI_CHAR_RE.source + '|\\u20E3|[\\u200B\\u200C\\u2060\\uFEFF]');
// A sentinel to strip or an emoji to wrap, in one scan (wrapAttributedContent).
const ATTRIBUTED_WORK_RE = new RegExp(`[\\u200B\\u200C\\u2060\\uFEFF]|(${EMOJI_RE.source})`, 'g');
// An emoji or a sentinel written as a JSON escape (\ud83d\ude00), in loose
// ranges. An escaped ASCII character (\u0026 in a URL) does not match.
const ESCAPED_EMOJI_RE = /\\u(?:00[aA][9eE]|2[0-9a-fA-F]{3}|3[0-2][0-9a-fA-F]{2}|[dD][89abAB][0-9a-fA-F]{2}|[fF][eE][fF][fF])/;

// A quick look for the first emoji of a response, before NEEDS_TEXT_WORK_RE: all that
// one can begin with, in few ranges, but none of the characters responses are full of
// (quotes, dashes, the euro sign, YouTube's marks around a name, the letters of China,
// Japan and Korea).
const MAYBE_EMOJI_RE = /[\u20E3\u00A9\u00AE\u200B\u200C\u203C-\u2060\u2122-\u2B55\u3030\u303D\u3297\u3299\uD83C-\uDBFF\uFEFF]/;

/**
 * Whether the JSON text can hold anything the emoji walk would change: one scan
 * of the text saves the walk over every item of a response.
 */
function mayNeedEmojiWork(text) {
  const first = text.search(MAYBE_EMOJI_RE);
  return (first !== -1 && NEEDS_TEXT_WORK_RE.test(text.slice(first))) ||
    (text.indexOf('\\u') !== -1 && ESCAPED_EMOJI_RE.test(text));
}

// The leading quote keeps clickTrackingParams out: stripping that breaks
// clicking endcards. A key inside a string value cannot match, as its quotes
// are escaped there.
const TRACKING_PARAMS_KEY = '"trackingParams"';
const TRACKING_PARAMS_RE = /"trackingParams"\s*:\s*"[^"\\]*"/g;
const TRACKING_PARAMS_EMPTY = '"trackingParams":""';

// YouTube matches a Subscriptions channel tab (a small tvSurfaceContentRenderer
// placeholder) and the tvSurfaceContentContinuation that later fills it by
// their trackingParams. These two keep their own value: blanked, the answer
// would land in whichever tab has the focus. What is nested in them is blanked.
// From anilkusaksiz's fix (NicholasBly/youtube-webos PR #196).
const KEEP_TRACKING_HINT = '"tvSurfaceContent';
const KEEP_TRACKING_RE = /"tvSurfaceContent(Renderer|Continuation)"\s*:\s*\{/g;
// A JSON string (escapes included) or a bracket: the steps in which the scan
// below counts the depth.
const JSON_TOKEN_RE = /"[^"\\]*(?:\\.[^"\\]*)*"|[[\]{}]/g;
// ...or all up to the next bracket, the strings on the way included. It always
// matches, if only nothing, so a text cut short is not tried again from each of
// its characters.
const UP_TO_BRACKET_RE = /[^"[\]{}]*(?:"[^"\\]*(?:\\.[^"\\]*)*"[^"[\]{}]*)*/g;
// The scan gives up after this many tokens: a placeholder has a handful, while
// the page's own tvSurfaceContentRenderer holds the whole page.
const PLACEHOLDER_TOKENS = 64;

/**
 * Where the object whose body starts at `from` has its own "trackingParams" key
 * (not one in what it holds), or -1 if there is none within `maxTokens` tokens.
 * Without a limit, what the object holds is passed from bracket to bracket, as
 * it can be a whole page.
 */
function ownTrackingParamsAt(text, from, maxTokens) {
  let depth = 1;
  let at = from;
  for (let left = maxTokens; left > 0; left--) {
    const skip = depth > 1 && maxTokens === Infinity;
    const re = skip ? UP_TO_BRACKET_RE : JSON_TOKEN_RE;
    re.lastIndex = at;
    if (!re.test(text)) return -1;
    at = skip ? re.lastIndex + 1 : re.lastIndex;
    const last = text.charAt(at - 1);
    if (last === '{' || last === '[') {
      depth++;
    } else if (last === '}' || last === ']') {
      if (--depth === 0) return -1;
    } else if (depth === 1) {
      const start = at - TRACKING_PARAMS_KEY.length;
      // After a backslash it is the end of a longer string.
      if (text.slice(start, at) === TRACKING_PARAMS_KEY && text.charAt(start - 1) !== '\\') return start;
    }
  }
  return -1;
}

/** The offsets of the trackingParams keys to keep, or null for none. */
function keptTrackingParams(text) {
  let keep = null;
  let m;
  KEEP_TRACKING_RE.lastIndex = 0;
  while ((m = KEEP_TRACKING_RE.exec(text)) !== null) {
    // The continuation fills one tab, so it is searched to its end.
    const maxTokens = m[1] === 'Renderer' ? PLACEHOLDER_TOKENS : Infinity;
    const at = ownTrackingParamsAt(text, KEEP_TRACKING_RE.lastIndex, maxTokens);
    if (at !== -1) (keep || (keep = {}))[at] = true;
  }
  return keep;
}

/**
 * The JSON text with every string trackingParams blanked, at any depth, but for
 * the Subscriptions tab keys above. From mirijanristic's fork.
 */
function stripTrackingParams(text) {
  if (text.indexOf(TRACKING_PARAMS_KEY) === -1) return text;
  const keep = text.indexOf(KEEP_TRACKING_HINT) === -1 ? null : keptTrackingParams(text);
  if (!keep) return text.replace(TRACKING_PARAMS_RE, TRACKING_PARAMS_EMPTY);
  return text.replace(TRACKING_PARAMS_RE, (match, offset) =>
    keep[offset] ? match : TRACKING_PARAMS_EMPTY
  );
}

const IGNORE_ON_SHORTS = new Set(['SEARCH', 'PLAYER', 'ACTION']);

// The badges an item is removed for (hasWantedBadge), as bits of cfgFlags.badgeMask.
const BADGE_LIVE = 1;
const BADGE_UPCOMING = 2;
const BADGE_MEMBERS = 4;

// configGetAll() returns the live reference, so this binds once at load.
const cfgSnapshot = configGetAll();
// Whether a filter is on. The rows ahead, the left menu and the preview fix run
// before this is asked.
let anyResponseFilterEnabled = false;
// Whether a filter is on that the fallback walk of an unrecognized response
// serves: all but the player formats' (dropUpscaled, maxVideoLines) and the
// live chat's.
let fallbackFiltersEnabled = false;
let cfgEmojiFixEffective = false;

// The flags passed to the filters: one object, refreshed by
// recomputeFilterFlags().
const cfgFlags = {
  enableAdBlock: false,
  enableTrackingBlock: false,
  removeGlobalShorts: false,
  removeLiveVideos: false,
  removeUpcomingVideos: false,
  removeMembersOnly: false,
  // BADGE_* bits of the three above, so an item's badges are read once.
  badgeMask: 0,
  removeFilmsToBuy: false,
  removeAiVideos: false,
  removeTopLiveGames: false,
  removeMixes: false,
  removeMostRelevant: false,
  hideRecommended: false,
  enableLegacyEmojiFix: false,
  hideEndcards: false,
  hidePromoButtons: false,
  hideLiveChat: false,
  upgradeThumbnails: false,
  removeYouThere: false,
  disableAutoCaptions: false,
  // Feed filters: whether any is on, then each one. The lists are lower-cased.
  feedFilters: false,
  hideWatched: false,
  minLengthSeconds: 0,
  maxLengthSeconds: 0,
  maxAgeDays: 0,
  // Search, Uploaded: from SEARCH_TOO_OLD.
  searchTooOldDays: 0,
  hideDuplicates: false,
  blockedChannels: null,
  blockedKeywords: null,
  // The same words, where they count in the names of channels and rows too.
  blockedNameWords: null,
  hiddenRows: null,
  forceOriginalAudio: false,
  // Skip AI-Upscaled Qualities, Max Video Quality (filterVideoFormats).
  dropUpscaled: false,
  maxVideoLines: 0,
  // The per-tile rewrites of the items that stay (decorateItem).
  decorateItems: false,
  extendLongPress: false,
  playlistNumbers: false,
  // DeArrow's titles and thumbnails (dearrow/), after the filters.
  deArrow: false,
  // Open Playing Previews Without Reloading (fixPreviewCommands).
  continuePreviews: false,
  // Previews on Playlist Rows off: the rows' preview commands go.
  dropPlaylistPreviews: true,
  // Previews Open the Video off: the timer goes. The seamless flag goes then,
  // and with Force Max Quality on too (fixPreviewCommands).
  stopAutoOpen: true,
  stopSeamless: true,
  // On: the time chosen, in ms. 0: YouTube's own.
  previewOpenMs: 0,
  // Keep the Focused Row's Size: the rows' enlarge effect goes (fixPreviewCommands).
  keepRowSize: false
};

// Set per response by filterResponse(); each ...Here variable below is per
// response too. Watched videos go, but not from the pages that list them
// because they were watched (keepsWatchedVideos).
let hideWatchedHere = false;
// The playlist the video under the player plays from: the filters leave its row
// whole (processSectionListOptimized).
let playlistHere = null;
// The age and repeat filters act here: not on the pages that keep watched
// videos (keepsWatchedVideos), nor in a search.
let listsFilterHere = false;
// The first list of the Subscriptions page is still to come (leadShelfOf).
let leadShelfHere = false;
// The channel whose own page it is, if any. Blocked Channels leaves that one's videos there.
let ownChannelHere;
// Whether its videos are a playlist's own: on its page, or in its row under the player. Blocked
// Channels leaves those.
let inPlaylistHere = false;
// It is no page of films, nor one that keeps what is on it.
let filmsGoHere = false;
// It has the rows of Home or of one of its topics.
let homeRowsHere = false;
// The name of the row the items are in, where it can be hidden by that.
let rowNameHere = '';
// Its row of live games is to go (isLiveGamesShelf).
let liveGamesHere = false;
// The rows under the player, whose texts the filters see to: the emoji walk of the watch page
// leaves them out.
let rowsSeenHere = null;
// Repeats are counted within one answer, but on Home and its topics over every
// part the page comes in, as its further rows are answers of their own. Another
// page can hold more than one list, and a part does not say whose it is.
const HOME_PAGES = /^FE(?:topics|what_to_watch)/;
// Page -> its videos and parts, each with the number of the answer that brought it.
const seenOn = new Map();
let seenVideos = new Map(); // those before this answer, and its own
let answerNo = 0;
const firstItems = new WeakSet(); // the items that showed a video first
// The results of a search sent with an upload date.
let searchDateHere = false;

function lowerCasedList(value) {
  const out = [];
  if (!Array.isArray(value)) return out;
  for (let i = 0; i < value.length; i++) {
    const entry = typeof value[i] === 'string' ? value[i].trim().toLowerCase() : '';
    if (entry) out.push(entry);
  }
  return out;
}

// cfgFlags with the legacy emoji fix off: for a response whose text holds
// nothing the fix would change.
const cfgFlagsNoEmoji = Object.assign({}, cfgFlags);
// Both once more for the answers of Subscriptions, which can hide other kinds (hiddenOnSubscriptions).
const subscriptionsFlags = Object.assign({}, cfgFlags);
const subscriptionsFlagsNoEmoji = Object.assign({}, cfgFlags);
// The kinds whose flag has another name than their setting.
const FLAG_OF = { [CONFIG_KEYS.HIDE_WATCHED]: 'hideWatched', [CONFIG_KEYS.DUPLICATES]: 'hideDuplicates' };
// Only the legacy emoji fix on: for the responses the Shorts player must get
// unfiltered.
const cfgFlagsEmojiOnly = Object.assign({}, cfgFlags);

/** The flags that sum up several others. */
function combineFlags(flags) {
  flags.badgeMask = (flags.removeLiveVideos ? BADGE_LIVE : 0) |
    (flags.removeUpcomingVideos ? BADGE_UPCOMING : 0) |
    (flags.removeMembersOnly ? BADGE_MEMBERS : 0);
  flags.feedFilters = !!(flags.hideWatched || flags.minLengthSeconds || flags.maxLengthSeconds ||
    flags.blockedChannels || flags.blockedKeywords || flags.maxAgeDays || flags.hideDuplicates);
}

function recomputeFilterFlags() {
  cfgEmojiFixEffective = !!cfgSnapshot[CONFIG_KEYS.EMOJI_FIX] && cachedWebOSVersion <= 4;

  const adBlock = !!cfgSnapshot[CONFIG_KEYS.ADBLOCK];
  cfgFlags.enableAdBlock = adBlock;
  // What hides videos: all of it needs Ad Blocking, and none of it acts while the hidden ones are shown.
  const filters = adBlock && !showsHidden();
  // These are Ad Blocking's own: the panel greys them out while it is off, so
  // they must do nothing then.
  cfgFlags.enableTrackingBlock = adBlock && !!cfgSnapshot[CONFIG_KEYS.TRACKING];
  cfgFlags.removeGlobalShorts = filters && !!cfgSnapshot[CONFIG_KEYS.SHORTS];
  cfgFlags.removeLiveVideos = filters && !!cfgSnapshot[CONFIG_KEYS.LIVE];
  cfgFlags.removeUpcomingVideos = filters && !!cfgSnapshot[CONFIG_KEYS.UPCOMING];
  cfgFlags.removeMembersOnly = filters && !!cfgSnapshot[CONFIG_KEYS.MEMBERS];
  cfgFlags.removeFilmsToBuy = filters && !!cfgSnapshot[CONFIG_KEYS.FILMS];
  cfgFlags.removeAiVideos = filters && cfgSnapshot[CONFIG_KEYS.AI] === 'remove';
  cfgFlags.removeTopLiveGames = filters && !!cfgSnapshot[CONFIG_KEYS.LIVE_GAMES];
  cfgFlags.removeMixes = filters && !!cfgSnapshot[CONFIG_KEYS.MIXES];
  cfgFlags.removeMostRelevant = filters && !!cfgSnapshot[CONFIG_KEYS.MOST_RELEVANT];
  cfgFlags.hideRecommended = filters && !!cfgSnapshot[CONFIG_KEYS.RECOMMENDED];
  // Independent switches on the same hook.
  cfgFlags.enableLegacyEmojiFix = cfgEmojiFixEffective;
  cfgFlags.hideEndcards = !!cfgSnapshot[CONFIG_KEYS.ENDCARDS];
  cfgFlags.hidePromoButtons = !!cfgSnapshot[CONFIG_KEYS.PROMO_BUTTONS];
  cfgFlags.hideLiveChat = !!cfgSnapshot[CONFIG_KEYS.LIVE_CHAT];
  cfgFlags.upgradeThumbnails = (cfgSnapshot[CONFIG_KEYS.THUMBNAILS] || 'off') !== 'off';
  cfgFlags.removeYouThere = !!cfgSnapshot[CONFIG_KEYS.NAG_SCREENS];
  // Off only: with Translated, subtitle-translate.js gives the opened video its
  // own default track.
  cfgFlags.disableAutoCaptions = cfgSnapshot[CONFIG_KEYS.AUTO_CAPTIONS] === 'off';
  cfgFlags.forceOriginalAudio = !!cfgSnapshot[CONFIG_KEYS.ORIGINAL_AUDIO];
  cfgFlags.dropUpscaled = !!cfgSnapshot[CONFIG_KEYS.UPSCALED];
  // Force Max Quality's Up to: the formats above it go (Off and Max: none).
  cfgFlags.maxVideoLines = forceQualityLines(cfgSnapshot[CONFIG_KEYS.FORCE_QUALITY]);
  // The feed filters are Ad Blocking's, like the other item filters.
  cfgFlags.hideWatched = filters && !!cfgSnapshot[CONFIG_KEYS.HIDE_WATCHED];
  cfgFlags.minLengthSeconds = filters ? (Number(cfgSnapshot[CONFIG_KEYS.MIN_LENGTH]) || 0) * 60 : 0;
  cfgFlags.maxLengthSeconds = filters ? (Number(cfgSnapshot[CONFIG_KEYS.MAX_LENGTH]) || 0) * 60 : 0;
  cfgFlags.maxAgeDays = filters ? Number(cfgSnapshot[CONFIG_KEYS.MAX_AGE]) || 0 : 0;
  // The search's own setting, not Ad Blocking's.
  cfgFlags.searchTooOldDays = SEARCH_TOO_OLD.get(cfgSnapshot[CONFIG_KEYS.SEARCH_DATE]) || 0;
  cfgFlags.hideDuplicates = filters && !!cfgSnapshot[CONFIG_KEYS.DUPLICATES];
  const channels = filters ? lowerCasedList(cfgSnapshot[CONFIG_KEYS.BLOCKED_CHANNELS]) : [];
  const keywords = filters ? lowerCasedList(cfgSnapshot[CONFIG_KEYS.BLOCKED_KEYWORDS]) : [];
  cfgFlags.blockedChannels = channels.length ? channels : null;
  cfgFlags.blockedKeywords = keywords.length ? keywords : null;
  cfgFlags.blockedNameWords = cfgSnapshot[CONFIG_KEYS.WORDS_IN_NAMES] ? cfgFlags.blockedKeywords : null;
  const rows = filters ? lowerCasedList(cfgSnapshot[CONFIG_KEYS.HIDDEN_ROWS]) : [];
  cfgFlags.hiddenRows = rows.length ? rows : null;
  combineFlags(cfgFlags);
  cfgFlags.extendLongPress = !!cfgSnapshot[CONFIG_KEYS.LONG_PRESS];
  // Show Original Titles works through DeArrow's tile code, with DeArrow off too.
  cfgFlags.deArrow = !!cfgSnapshot[CONFIG_KEYS.DEARROW] || !!cfgSnapshot[CONFIG_KEYS.ORIGINAL_TITLES];
  cfgFlags.playlistNumbers = !!cfgSnapshot[CONFIG_KEYS.PLAYLIST_NUMBERS];
  cfgFlags.decorateItems = cfgFlags.extendLongPress || cfgFlags.playlistNumbers;
  cfgFlags.continuePreviews = !!cfgSnapshot[CONFIG_KEYS.PREVIEW_HANDOVER];
  cfgFlags.dropPlaylistPreviews = !cfgSnapshot[CONFIG_KEYS.PLAYLIST_PREVIEWS];
  const open = cfgSnapshot[CONFIG_KEYS.PREVIEW_AUTO_OPEN];
  cfgFlags.stopAutoOpen = !open;
  cfgFlags.previewOpenMs = open === true ? 0 : Number(open) * 1000 || 0;
  cfgFlags.keepRowSize = !!cfgSnapshot[CONFIG_KEYS.KEEP_ROW_SIZE];
  cfgFlags.stopSeamless = cfgFlags.stopAutoOpen || forceQualityOn(cfgSnapshot[CONFIG_KEYS.FORCE_QUALITY]);

  fallbackFiltersEnabled = !!(
    cfgFlags.enableAdBlock ||
    cfgFlags.enableTrackingBlock ||
    cfgFlags.removeGlobalShorts ||
    cfgFlags.removeLiveVideos ||
    cfgFlags.removeUpcomingVideos ||
    cfgFlags.removeMembersOnly ||
    cfgFlags.removeAiVideos ||
    cfgFlags.removeTopLiveGames ||
    cfgFlags.removeMixes ||
    cfgFlags.removeMostRelevant ||
    cfgFlags.hideRecommended ||
    cfgFlags.searchTooOldDays ||
    cfgFlags.enableLegacyEmojiFix ||
    cfgFlags.hideEndcards ||
    cfgFlags.hidePromoButtons ||
    cfgFlags.upgradeThumbnails ||
    cfgFlags.removeYouThere ||
    cfgFlags.disableAutoCaptions ||
    cfgFlags.forceOriginalAudio ||
    cfgFlags.decorateItems ||
    cfgFlags.deArrow
  );
  anyResponseFilterEnabled = fallbackFiltersEnabled || cfgFlags.hideLiveChat || cfgFlags.dropUpscaled || cfgFlags.maxVideoLines > 0;

  Object.assign(subscriptionsFlags, cfgFlags);
  for (const key of subscriptionsKinds) subscriptionsFlags[FLAG_OF[key] || key] = filters && hiddenOnSubscriptions(key);
  combineFlags(subscriptionsFlags);

  Object.assign(cfgFlagsNoEmoji, cfgFlags, { enableLegacyEmojiFix: false });
  Object.assign(subscriptionsFlagsNoEmoji, subscriptionsFlags, { enableLegacyEmojiFix: false });
  for (const k in cfgFlagsEmojiOnly) cfgFlagsEmojiOnly[k] = false;
  cfgFlagsEmojiOnly.badgeMask = 0;
  cfgFlagsEmojiOnly.minLengthSeconds = 0;
  cfgFlagsEmojiOnly.maxLengthSeconds = 0;
  cfgFlagsEmojiOnly.maxAgeDays = 0;
  cfgFlagsEmojiOnly.searchTooOldDays = 0;
  cfgFlagsEmojiOnly.maxVideoLines = 0;
  cfgFlagsEmojiOnly.blockedChannels = null;
  cfgFlagsEmojiOnly.blockedKeywords = null;
  cfgFlagsEmojiOnly.blockedNameWords = null;
  cfgFlagsEmojiOnly.hiddenRows = null;
  cfgFlagsEmojiOnly.enableLegacyEmojiFix = cfgFlags.enableLegacyEmojiFix;
}

// Search's own filters, which go out with its request (hooks/json-stringify.ts).
const SEARCH_KEYS = [CONFIG_KEYS.SEARCH_DATE, 'searchDuration', 'searchType', 'searchFeature'];
// Every setting that hides something.
const FILTER_KEYS = SEARCH_KEYS.concat(subscriptionsKinds, CONFIG_KEYS.ADBLOCK, CONFIG_KEYS.FILMS, CONFIG_KEYS.AI, CONFIG_KEYS.LIVE_GAMES, CONFIG_KEYS.MOST_RELEVANT,
  CONFIG_KEYS.RECOMMENDED, CONFIG_KEYS.MIN_LENGTH, CONFIG_KEYS.MAX_LENGTH, CONFIG_KEYS.MAX_AGE, CONFIG_KEYS.SUBSCRIPTIONS, CONFIG_KEYS.BLOCKED_CHANNELS, CONFIG_KEYS.BLOCKED_KEYWORDS,
  CONFIG_KEYS.WORDS_IN_NAMES, CONFIG_KEYS.HIDDEN_ROWS);

/** Shows what the settings hide, or hides it again. Returns whether that changes anything: not with no filter on, and the first one switched on ends it. */
export function toggleHidden() {
  const before = listSettings();
  setShowsHidden(!showsHidden());
  recomputeFilterFlags();
  return listSettings() !== before;
}

recomputeFilterFlags();
// A filter changed while the hidden videos are shown would seem to do nothing: it ends that.
for (const k of FILTER_KEYS) {
  configAddChangeListener(k, () => {
    if (!showsHidden()) return;
    setShowsHidden(false);
    recomputeFilterFlags();
  });
}
for (const k of Object.values(CONFIG_KEYS)) {
  configAddChangeListener(k, recomputeFilterFlags);
}

// The flags that change only a video or the player.
const NOT_FOR_LISTS = ['enableTrackingBlock', 'hideEndcards', 'hidePromoButtons', 'hideLiveChat', 'removeYouThere', 'disableAutoCaptions',
  'forceOriginalAudio', 'dropUpscaled', 'maxVideoLines'];

/** What the settings make of a page that lists videos, as text: another one, and the pages YouTube keeps are out of date. */
export function listSettings() {
  return JSON.stringify([cfgFlags, subscriptionsFlags], (key, value) => (NOT_FOR_LISTS.indexOf(key) === -1 ? value : undefined)) +
    [cfgSnapshot[CONFIG_KEYS.THUMBNAILS]].concat(SEARCH_KEYS.map((key) => (showsHidden() ? 'any' : cfgSnapshot[key])));
}

const SCHEMA_REGISTRY = {
  typeSignatures: [
    { type: 'SHORTS_SEQUENCE', detectionPath: ['entries'], matchFn: (data) => Array.isArray(data.entries) },
    { type: 'PLAYER', detectionPath: ['streamingData'] },
    { type: 'NEXT', detectionPath: ['contents', 'singleColumnWatchNextResults'] },
    { type: 'HOME_BROWSE', detectionPath: ['contents', 'tvBrowseRenderer', 'content', 'tvSurfaceContentRenderer'] },
    { type: 'BROWSE_TABS', detectionPath: ['contents', 'tvBrowseRenderer', 'content', 'tvSecondaryNavRenderer'] },
    { type: 'SEARCH', detectionPath: ['contents', 'sectionListRenderer'], excludePath: ['contents', 'tvBrowseRenderer'] },
    { type: 'CONTINUATION', detectionPath: ['continuationContents'] },
    { type: 'ACTION', detectionPath: ['onResponseReceivedActions'] },
    { type: 'ACTION', detectionPath: ['onResponseReceivedEndpoints'] }
  ],
  paths: {
    PLAYER: { overlayPath: ['playerOverlays', 'playerOverlayRenderer'] },
    NEXT: { overlayPath: ['playerOverlays', 'playerOverlayRenderer'], pivotPath: ['contents', 'singleColumnWatchNextResults', 'pivot', 'sectionListRenderer', 'contents'] },
    SHORTS_SEQUENCE: { listPath: ['entries'] },
    HOME_BROWSE: { mainContent: ['contents', 'tvBrowseRenderer', 'content', 'tvSurfaceContentRenderer', 'content', 'sectionListRenderer', 'contents'] },
    BROWSE_TABS: { tabsPath: ['contents', 'tvBrowseRenderer', 'content', 'tvSecondaryNavRenderer', 'sections', '0', 'tvSecondaryNavSectionRenderer', 'tabs'] },
    SEARCH: { mainContent: ['contents', 'sectionListRenderer', 'contents'] },
    CONTINUATION: {
      sectionPath: ['continuationContents', 'sectionListContinuation', 'contents'],
      gridPath: ['continuationContents', 'gridContinuation', 'items'],
      horizontalPath: ['continuationContents', 'horizontalListContinuation', 'items'],
      tvSurfacePath: ['continuationContents', 'tvSurfaceContentContinuation', 'content', 'sectionListRenderer', 'contents'],
      tvSurfaceGridPath: ['continuationContents', 'tvSurfaceContentContinuation', 'content', 'gridRenderer', 'items']
    }
  }
};

let origParse = JSON.parse;
let isHooked = false;

// --- CORE FUNCTIONS ---

function debugLog(msg, ...args) {
  if (DEBUG) console.log(`[AdBlock] ${msg}`, ...args);
}

function processEmojiString(str) {
  if (typeof str !== 'string' || !str) return str;
  if (!NEEDS_TEXT_WORK_RE.test(str)) return str;
  let cleanedStr = str.replace(CLEAN_TEXT_RE, '');

  const replaced = cleanedStr.replace(EMOJI_RE_GLOBAL, '\u200B$&\u200C');
  if (EMOJI_DEBUG && replaced !== str) {
    console.log(`[AdBlock-Emoji] Wrapped emoji in string: "${str}"`);
  }
  return replaced;
}

/** A title the app writes itself (DeArrow): its emoji wrapped as a response's are, while the fix is on. */
export function emojiText(text) {
  return cfgFlags.enableLegacyEmojiFix ? processEmojiString(text) : text;
}

// The text as runs, each emoji in one of its own between the sentinels, or null
// when it has none. Sentinels already there are stripped first, so a text can be
// split twice.
function splitIntoRuns(text, originalRun = {}) {
  if (!NEEDS_TEXT_WORK_RE.test(text)) return null;

  const cleanText = text.replace(CLEAN_TEXT_RE, '');
  if (!EMOJI_RE.test(cleanText)) return null;

  const parts = cleanText.split(EMOJI_RE_CAP);
  const newRuns = [];

  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    if (i % 2 === 1) {
      newRuns.push(Object.assign({}, originalRun, { text: '\u200B' + parts[i] + '\u200C' }));
    } else {
      newRuns.push(Object.assign({}, originalRun, { text: parts[i] }));
    }
  }
  return newRuns;
}

/** Whether `obj` has offset runs (commandRuns, styleRuns...) over its `content`. */
function hasOffsetRuns(obj) {
  for (const key in obj) {
    if (key.slice(-4) === 'Runs' && Array.isArray(obj[key])) return true;
  }
  return false;
}

/**
 * Wraps the emoji in an attributed string's `content` and moves the offsets of
 * its runs (UTF-16 units of `content`) along: a run starting at an emoji starts
 * at its opening sentinel, one ending with it ends after the closing one. From
 * mirijanristic's fork.
 */
function wrapAttributedContent(obj) {
  const src = obj.content;
  // Each edit as three numbers: where it starts and ends in `src`, and +1 for
  // a wrapped emoji or -1 for a stripped sentinel.
  const edits = [];
  let out = '';
  let last = 0;
  ATTRIBUTED_WORK_RE.lastIndex = 0;
  let m = ATTRIBUTED_WORK_RE.exec(src);
  while (m !== null) {
    out += src.slice(last, m.index);
    if (m[1]) {
      out += '\u200B' + m[1] + '\u200C';
      edits.push(m.index, m.index + m[1].length, 1);
    } else {
      // An emoji this mark had split is whole only now. Under the player the walk that
      // follows wraps it.
      rowsSeenHere = null;
      edits.push(m.index, m.index + 1, -1);
    }
    last = m.index + m[0].length;
    m = ATTRIBUTED_WORK_RE.exec(src);
  }
  if (edits.length === 0) return;
  out += src.slice(last);

  // Where offset `p` of `src` lands in `out`.
  const moved = (p) => {
    let shift = 0;
    for (let i = 0; i < edits.length; i += 3) {
      if (edits[i + 2] === -1) {
        if (edits[i] < p) shift--;
      } else if (edits[i + 1] <= p) {
        shift += 2;
      } else if (edits[i] < p) {
        shift++;
      }
    }
    return p + shift;
  };
  for (const key in obj) {
    const runs = obj[key];
    if (key.slice(-4) !== 'Runs' || !Array.isArray(runs)) continue;
    for (let i = 0; i < runs.length; i++) {
      const run = runs[i];
      if (!run || typeof run !== 'object') continue;
      const start = typeof run.startIndex === 'number' ? run.startIndex : 0;
      const newStart = moved(start);
      if (typeof run.length === 'number') run.length = moved(start + run.length) - newStart;
      if (newStart !== start) run.startIndex = newStart;
    }
  }
  obj.content = out;
}

// Wraps the emoji in the text fields of one node, in place. walkAndProcess
// guarantees that obj is an object.
function processTextFieldsInPlace(obj) {
  // The runs below came from simpleText in this same call, so they are split
  // already.
  let justBuiltRuns = false;

  if (typeof obj.simpleText === 'string' && NEEDS_TEXT_WORK_RE.test(obj.simpleText)) {
    const runs = splitIntoRuns(obj.simpleText);
    if (runs) {
      obj.runs = runs;
      delete obj.simpleText;
      justBuiltRuns = true;
    } else {
      obj.simpleText = obj.simpleText.replace(CLEAN_TEXT_RE, '');
    }
  }

  if (typeof obj.sectionString === 'string') {
    obj.sectionString = processEmojiString(obj.sectionString);
  }

  if (typeof obj.content === 'string' && NEEDS_TEXT_WORK_RE.test(obj.content)) {
    if (hasOffsetRuns(obj)) wrapAttributedContent(obj);
    else obj.content = processEmojiString(obj.content);
  }

  if (!justBuiltRuns && Array.isArray(obj.runs)) {
    const src = obj.runs;
    // Made only when a run splits, which is rare.
    let newRuns = null;
    for (let i = 0, len = src.length; i < len; i++) {
      const run = src[i];
      if (!run || typeof run.text !== 'string') {
        if (newRuns) newRuns.push(run);
        continue;
      }
      if (!NEEDS_TEXT_WORK_RE.test(run.text)) {
        if (newRuns) newRuns.push(run);
        continue;
      }
      const split = splitIntoRuns(run.text, run);
      if (split) {
        if (!newRuns) newRuns = src.slice(0, i);
        for (let j = 0; j < split.length; j++) newRuns.push(split[j]);
      } else {
        run.text = run.text.replace(CLEAN_TEXT_RE, '');
        if (newRuns) newRuns.push(run);
      }
    }
    if (newRuns) obj.runs = newRuns;
  }
}

/**
 * Walks `depth` levels down and wraps the emoji in the texts it meets among the
 * keys of an object. The types are ruled out one by one for speed (see
 * fixPreviewCommands).
 */
function walkAndProcess(obj, depth) {
  if (depth < 0) return;
  if (Array.isArray(obj)) {
    if (obj === rowsSeenHere) return;
    for (let i = 0, len = obj.length; i < len; i++) {
      if (typeof obj[i] !== 'string') walkAndProcess(obj[i], depth - 1);
    }
    return;
  }
  let hasWork = false;
  // for-in, not Object.keys(), which would make an array for every node of the
  // response.
  for (const k in obj) {
    const val = obj[k];
    if (typeof val === 'string') {
      if ((k === 'simpleText' || k === 'content' || k === 'sectionString') && NEEDS_TEXT_WORK_RE.test(val)) hasWork = true;
    } else if (k === 'runs') {
      hasWork = true;
    } else if (typeof val !== 'number' && typeof val !== 'boolean' && k !== 'thumbnails') {
      // (A list of pictures holds addresses and sizes only.)
      walkAndProcess(val, depth - 1);
    }
  }
  if (!hasWork) return;
  // Not in the loop: it takes and adds keys. The runs it leaves may be new ones.
  processTextFieldsInPlace(obj);
  walkAndProcess(obj.runs, depth - 1);
}

// Per-item entry point for the filter functions.
function findAndProcessText(obj, maxDepth = 20) {
  walkAndProcess(obj, maxDepth);
}

const telemetryFetchHandler = (evt) => {
  const { url } = evt.detail;
  // All BLOCKED_TELEMETRY_PATHS are path-only, and .pathname is cheaper than
  // .href.
  if (TELEMETRY_REGEX.test(url.pathname)) {
    if (DEBUG) console.info('[AdBlock] Blocked telemetry Fetch request:', url.pathname);
    evt.preventDefault();
  }
};

export function initTrackingBlock() {
  if (isFetchHooked || isXHRHooked) return;

  // 1. Hook Fetch (Wrapped separately so webOS 3 EventTarget failures don't break XHR)
  try {
    if (typeof FetchRegistry !== 'undefined' && FetchRegistry.getInstance) {
      FetchRegistry.getInstance().addEventListener('request', telemetryFetchHandler);
      isFetchHooked = true; // set here — nothing between this and add() can throw
    }
  } catch (e) {
    console.warn('[AdBlock] Fetch hook failed (expected behavior on webOS 3):', e.message);
  }

  // 2. Hook XMLHttpRequest
  try {
    originalXHROpen = window.XMLHttpRequest.prototype.open;
    originalXHRSend = window.XMLHttpRequest.prototype.send;

    window.XMLHttpRequest.prototype.open = function (method, url) {
      // Fallback for older engines that might not support optional chaining properly
      const urlStr = typeof url === 'string' ? url : (url && url.toString ? url.toString() : '');
      // The path alone: a blocked path named in a query parameter (a redirect
      // or a next= URL) must not block the request.
      const query = urlStr.indexOf('?');
      const path = query === -1 ? urlStr : urlStr.slice(0, query);
      this.__adblockBlocked = !!path && TELEMETRY_REGEX.test(path);

      if (this.__adblockBlocked) {
        if (DEBUG) console.info('[AdBlock] Blocked telemetry XHR request:', urlStr);
        // Point the request at an empty answer instead of refusing to send.
        const isAsync = arguments.length > 2 ? arguments[2] : true;
        return originalXHROpen.call(this, 'GET', emptyUrl(), isAsync);
      }

      // Use standard 'arguments' instead of spread syntax (...args) for webOS 3 compatibility
      return originalXHROpen.apply(this, arguments);
    };

    window.XMLHttpRequest.prototype.send = function () {
      if (this.__adblockBlocked) {
        return originalXHRSend.call(this); // drop the telemetry body
      }
      return originalXHRSend.apply(this, arguments);
    };

    isXHRHooked = true;
    console.info('[AdBlock] Telemetry network hooks enabled (XHR)');
  } catch (e) {
    console.error('[AdBlock] Failed to initialize XHR telemetry blockers:', e);
  }
}

export function destroyTrackingBlock() {
  if (!isFetchHooked && !isXHRHooked) return;

  // 1. Unhook Fetch
  if (isFetchHooked) {
    try {
      if (typeof FetchRegistry !== 'undefined' && FetchRegistry.getInstance) {
        FetchRegistry.getInstance().removeEventListener('request', telemetryFetchHandler);
      }
    } catch (e) {
      console.warn('[AdBlock] Fetch unhook failed (expected on older engines):', e.message);
    } finally {
      isFetchHooked = false;
    }
  }

  // 2. Unhook XMLHttpRequest
  if (isXHRHooked) {
    try {
      if (originalXHROpen && originalXHRSend) {
        window.XMLHttpRequest.prototype.open = originalXHROpen;
        window.XMLHttpRequest.prototype.send = originalXHRSend;
        originalXHROpen = null;
        originalXHRSend = null;
      }
    } catch (e) {
      console.error('[AdBlock] Failed to remove XHR network blockers:', e);
    } finally {
      isXHRHooked = false;
      if (DEBUG) console.info('[AdBlock] Telemetry network hooks disabled');
    }
  }
}

function logSchemaMiss(data, textLength) {
  try {
    let info = '';
    const keys = Array.isArray(data) ? '[Array]' : Object.keys(data);
    if (textLength < 1000) {
      info = `Content: ${JSON.stringify(data)}`;
    } else {
      info = `Top-Level Keys: [${Array.isArray(keys) ? keys.join(', ') : 'Array'}]`;
    }
    debugLog(`MISS (Fallback used) | Size: ${textLength} | ${info}`);
  } catch {
    debugLog(`MISS (Fallback used) | Size: ${textLength} | Error analyzing structure`);
  }
}

// Four functions on purpose: hookedParse runs on every JSON.parse of the page
// and holds only the cheap guards, and the try/catch sits alone in
// filterSafely, as the engine of webOS 3 does not optimise a function that
// contains one. From mirijanristic's fork.

function hookedParse(text, reviver) {
  // YouTube parses thousands of small texts, none of them a response to filter.
  // The limit is this low because the answer that says a video cannot play is
  // only a few hundred characters long.
  if (typeof text !== 'string' || text.length < 200) {
    return origParse.call(this, text, reviver);
  }
  return parseAndFilter(this, text, reviver);
}

function parseAndFilter(self, text, reviver) {
  // Blanked in the text, in one native pass, before the parse.
  if (cfgFlags.enableTrackingBlock) text = stripTrackingParams(text);

  const data = origParse.call(self, text, reviver);
  if (!data || typeof data !== 'object') return data;
  if (
    data.responseContext === undefined &&
    data.playerResponse === undefined &&
    data.continuationContents === undefined
  )
    return data;
  if (data.botguardData) return data;

  filterSafely(data, text);
  return data;
}

function filterSafely(data, text) {
  try {
    filterResponse(data, text);
    keepTiles(data);
  } catch (e) {
    if (DEBUG) console.error('[AdBlock] Error during filtering:', e);
  }
  try {
    addQueueShelf(data);
  } catch (e) {
    if (DEBUG) console.error('[AdBlock] Queue row failed:', e);
  }
}

/**
 * Puts the Queue row first under the player in a watch-next response, after the
 * filters, so Hide Recommended Videos leaves it.
 */
function addQueueShelf(data) {
  const rows = data.contents && data.contents.singleColumnWatchNextResults &&
    data.contents.singleColumnWatchNextResults.pivot &&
    data.contents.singleColumnWatchNextResults.pivot.sectionListRenderer &&
    data.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents;
  if (!Array.isArray(rows)) return;
  const current = data.currentVideoEndpoint && data.currentVideoEndpoint.watchEndpoint &&
    data.currentVideoEndpoint.watchEndpoint.videoId;
  const shelf = queueShelf(typeof current === 'string' ? current : undefined);
  if (shelf) rows.unshift(shelf);
}

/**
 * Filters, in place, a response that was parsed before the hook was there
 * (early-browse.js). Its trackingParams stay, as those are blanked in the text.
 * Returns whether the response was filtered.
 */
export function filterParsedResponse(data) {
  if (!isHooked || !data || typeof data !== 'object') return false;
  if (data.responseContext === undefined && data.continuationContents === undefined) return false;
  if (data.botguardData) return false;
  // Its text is gone, and making it again costs more than the checks on it
  // save: they take null for "can be".
  filterSafely(data, null);
  return true;
}

/** Whether a response can hold a key: its text does, or it has none (filterParsedResponse). */
function canHold(text, key) {
  return text === null || text.indexOf(key) !== -1;
}

function filterResponse(data, text) {
  if (data.playabilityStatus) {
    noteQueuePlayability(data.playabilityStatus.status);
    noteLiveStart(data);
    notePlayability(data);
  }
  const responseType = detectResponseType(data);
  // Before the Shorts guard below: a browse response parsed while a Short plays
  // still wants its rows ahead.
  raiseRowsAhead(data, responseType);
  // The left menu, whatever else is on: also with nothing hidden, as the settings list what it has now.
  applySidebar(data);
  // Before the Shorts guard below, too.
  applyNextShort(data);
  // The walk is only for a text that holds what a switch in use looks for: previews, a playlist's
  // page, or rows that grow.
  if (((cfgFlags.stopSeamless || cfgFlags.previewOpenMs) && canHold(text, AUTOTRANSITION_KEY)) ||
    (cfgFlags.stopAutoOpen && canHold(text, INLINE_PLAYBACK_KEY)) ||
    (cfgFlags.dropPlaylistPreviews && canHold(text, PLAYLIST_LIST_KEY)) ||
    (cfgFlags.keepRowSize && canHold(text, ENLARGE_KEY)) ||
    (cfgFlags.continuePreviews && (text === null || BLOCK_ADOPTION_RE.test(text))))
    fixPreviewCommands(data, cfgFlags, 0);
  // Audio-Only Mode streaming the sound alone, whatever else is on.
  makeAudioOnly(data);
  if (!anyResponseFilterEnabled) return;

  // A text without an emoji is filtered with the legacy emoji fix left out,
  // which would walk every item. From mirijanristic's fork.
  const noEmoji = cfgFlags.enableLegacyEmojiFix && text !== null && !mayNeedEmojiWork(text);
  // The page by its name in the answer, not by the address: a late part comes when another page is open.
  const named = namedPage(data);
  const onSubscriptions = named === 'FEsubscriptions';
  const flags = onSubscriptions ? (noEmoji ? subscriptionsFlagsNoEmoji : subscriptionsFlags) : noEmoji ? cfgFlagsNoEmoji : cfgFlags;
  hideWatchedHere = flags.hideWatched && !keepsWatchedVideos(data);
  listsFilterHere = (flags.maxAgeDays || flags.hideDuplicates) && responseType !== 'SEARCH' &&
    !isSearchPage() && !keepsWatchedVideos(data);
  playlistHere = playingPlaylistId(data);
  leadShelfHere = flags.removeMostRelevant && !!data.contents && onSubscriptions;
  // Whatever is blocked: a channel can be blocked later, on its page.
  ownChannelHere = pageChannel(data);
  inPlaylistHere = named.indexOf('VL') === 0;
  // A long playlist's row comes in parts: 20 videos around the one playing, the
  // others as the viewer goes along it.
  if (playlistHere !== null && playsFrom(data.continuationContents?.horizontalListContinuation?.items, playlistHere)) leavePlaylistWhole();
  filmsGoHere = flags.removeFilmsToBuy && !keepsWatchedVideos(data) && !/^(?:FEstorefront|FEtopics_movies|MV)/.test(browseIdOf(data));
  homeRowsHere = HOME_PAGES.test(named);
  rowNameHere = '';
  liveGamesHere = flags.removeTopLiveGames && LIVE_GAMES_PAGES.test(named);
  // A part that names a page is a late one of the page before the search.
  searchDateHere = flags.searchTooOldDays && isSearchFiltered() &&
    (responseType === 'SEARCH' || (responseType === 'CONTINUATION' && isSearchPage() && !named));
  if (flags.hideDuplicates && listsFilterHere) countRepeatsIn(data, text);

  if (isShortsPage() && responseType && IGNORE_ON_SHORTS.has(responseType)) {
    // The Shorts player gets these unfiltered, but a dubbed Short still plays
    // in its own language where that is asked for.
    if (flags.forceOriginalAudio && responseType === 'PLAYER') {
      keepOriginalAudio(data);
      keepOriginalAudio(data.playerResponse);
    }
    // Their titles, comments and descriptions still need the emoji wrapped on
    // webOS 3 and 4, which draw them as boxes otherwise.
    if (flags.enableLegacyEmojiFix) {
      applySchemaFilters(data, responseType, cfgFlagsEmojiOnly);
      if (data.frameworkUpdates) walkAndProcess(data.frameworkUpdates, 20);
    }
    return;
  }

  if (responseType && SCHEMA_REGISTRY.paths[responseType]) {
    if (DEBUG) debugLog(`Schema Match: [${responseType}]`);
    applySchemaFilters(data, responseType, flags);
  } else if (responseType === 'ACTION' || responseType === 'PLAYER') {
    if (DEBUG) debugLog(`Schema Match: [${responseType}]`);
    applySchemaFilters(data, responseType, flags);
  } else if (fallbackFiltersEnabled && (text === null || text.length > 4000) && !Array.isArray(data)) {
    if (DEBUG) logSchemaMiss(data, text === null ? 'unknown' : text.length);
    applyFallbackFilters(data, flags);
  } else if ((flags.removeGlobalShorts || flags.removeLiveVideos) && !Array.isArray(data)) {
    // The left menu arrives in a small response of its own, which matches no
    // schema and can be too short for the fallback.
    removeBlockedNavEntries(data, flags.removeGlobalShorts, flags.removeLiveVideos);
  }

  // After the filters, so what they removed is not rewritten.
  if (cfgFlags.upgradeThumbnails) upgradeResponseThumbnails(data, responseType);
  // After the thumbnail upgrade, so a DeArrow thumbnail is the one that stays;
  // after the filters, so only the tiles that stay are looked up.
  if (cfgFlags.deArrow) applyDeArrow(data, responseType);

  // Emoji on frameworkUpdates as a small targeted walk at depth 20.
  if (flags.enableLegacyEmojiFix && data.frameworkUpdates) {
    walkAndProcess(data.frameworkUpdates, 20);
  }
}

function detectResponseType(data) {
  const signatures = SCHEMA_REGISTRY.typeSignatures;
  for (let i = 0; i < signatures.length; i++) {
    const sig = signatures[i];
    if (sig.excludePath && getByPath(data, sig.excludePath) !== undefined) continue;
    if (getByPath(data, sig.detectionPath) !== undefined) {
      if (sig.matchFn && !sig.matchFn(data)) continue;
      return sig.type;
    }
  }
  return null;
}

function applySchemaFilters(data, responseType, config) {
  // Only these can hold tabs or the left menu, which has no type of its own
  // (filterResponse) unless it brings actions.
  if (responseType === 'BROWSE_TABS' || responseType === 'HOME_BROWSE' || responseType === 'ACTION') {
    removeBlockedNavEntries(data, config.removeGlobalShorts, config.removeLiveVideos);
  }
  const schema = SCHEMA_REGISTRY.paths[responseType];
  switch (responseType) {
    case 'SHORTS_SEQUENCE':
      // Without Ad Blocking too: filterItemsOptimized checks each setting
      // itself, and the emoji fix needs these entries.
      if (schema?.listPath) {
        const entries = getByPath(data, schema.listPath);
        if (Array.isArray(entries)) {
          const oldLen = entries.length;
          // The player needs a Short to go on to before it asks for more: where
          // all of them would go, the first stays.
          const first = entries.find((entry) => entry?.command && !isReelAd(entry));
          filterItemsOptimized(entries, config);
          if (first && entries.length === 0) {
            entries.push(first);
            if (config.enableLegacyEmojiFix) findAndProcessText(first, 20);
          }
          if (DEBUG && entries.length !== oldLen) debugLog(`SHORTS_SEQUENCE: Removed ${oldLen - entries.length} items`);
        }
      }
      break;
    case 'HOME_BROWSE':
      if (schema?.mainContent) {
        let contents = getByPath(data, schema.mainContent);
        if (!contents) {
          contents = findObjects(data, ['sectionListRenderer'], 8).sectionListRenderer?.contents;
          if (DEBUG && contents) debugLog(`${responseType}: Using fallback search`);
        }
        if (Array.isArray(contents)) processSectionListOptimized(contents, config, responseType);
        else {
          const content = getByPath(data, ['contents', 'tvBrowseRenderer', 'content', 'tvSurfaceContentRenderer', 'content']);
          // History comes as a bare grid, with no section list.
          filterItemsOptimized(content?.gridRenderer?.items, config);
          // A playlist's page: rewritten, never filtered.
          const columns = content?.twoColumnRenderer;
          decoratePlaylistRows(columns?.rightColumn?.playlistVideoListRenderer, config, columns);
          if (columns && config.enableLegacyEmojiFix) findAndProcessText(columns, 20);
        }
      }
      break;
    case 'BROWSE_TABS':
      if (schema?.tabsPath) {
        const tabs = getByPath(data, schema.tabsPath);
        if (Array.isArray(tabs)) {
          for (let i = 0; i < tabs.length; i++) {
            // A null tab is passed over, so the tabs after it are still filtered.
            const tab = tabs[i]?.tabRenderer?.content;
            const surface = tab?.tvSurfaceContentRenderer?.content;
            const gridContents = tab?.sectionListRenderer?.contents || surface?.sectionListRenderer?.contents;
            if (Array.isArray(gridContents)) processSectionListOptimized(gridContents, config, 'BROWSE_TAB_GENERIC');
            // The Library's tabs come as a bare grid, as History does.
            else filterItemsOptimized(surface?.gridRenderer?.items, config);
          }
        }
      }
      break;
    case 'SEARCH':
      if (schema?.mainContent) {
        let contents = getByPath(data, schema.mainContent);
        if (!contents) {
          contents = findObjects(data, ['sectionListRenderer'], 8).sectionListRenderer?.contents;
          if (DEBUG && contents) debugLog(`${responseType}: Using fallback search`);
        }
        if (Array.isArray(contents)) processSectionListOptimized(contents, config, responseType);
      }
      break;
    case 'CONTINUATION':
      filterContinuation(data, config);
      break;
    case 'ACTION':
      filterActions(data, config);
      break;
    case 'PLAYER':
    case 'NEXT':
      if (config.enableAdBlock) {
        if (responseType === 'PLAYER') removePlayerAdsOptimized(data);
        let overlay = getByPath(data, schema?.overlayPath);
        // Only the watch page's answer has one, so a player answer is not
        // searched.
        if (!overlay && responseType === 'NEXT') {
          overlay = findObjects(data, ['playerOverlayRenderer'], 8).playerOverlayRenderer;
          if (DEBUG && overlay) debugLog(`${responseType}: Path failed, found overlay via fallback`);
        }
        removePaidPromotion(data, overlay);
        if (overlay?.timelyActionRenderers) {
          delete overlay.timelyActionRenderers;
          if (DEBUG) debugLog(`${responseType}: Removed timelyActionRenderers (QR Code)`);
        }
      }
      if (config.hideEndcards) {
        removeEndcardsOptimized(data);
      }
      if (config.hidePromoButtons) removePlayerButtons(data, PROMO_BUTTON_RE);
      if (config.hideLiveChat && responseType === 'NEXT') removeLiveChat(data);
      if (config.removeYouThere) removeYouThere(data);
      if (config.disableAutoCaptions && responseType === 'PLAYER') disableAutoCaptions(data);
      if (config.forceOriginalAudio) {
        keepOriginalAudio(data);
        keepOriginalAudio(data.playerResponse);
      }
      if (config.dropUpscaled || config.maxVideoLines > 0) {
        filterVideoFormats(data, config.dropUpscaled, config.maxVideoLines);
        filterVideoFormats(data.playerResponse, config.dropUpscaled, config.maxVideoLines);
      }
      if (config.hideRecommended && responseType === 'NEXT') hideRecommendedVideos(data, schema);
      // The videos beside and under the player go through the item filters and
      // rewrites too, with any filter of shouldDropItem() on.
      if (responseType === 'NEXT' && (config.enableAdBlock || config.feedFilters || config.decorateItems ||
        config.removeAiVideos || config.removeGlobalShorts || config.removeMixes || config.badgeMask)) {
        let pivotContents = getByPath(data, schema?.pivotPath);
        if (!pivotContents) {
          pivotContents = findObjects(data, ['pivot'], 8).pivot?.sectionListRenderer?.contents;
          if (DEBUG && pivotContents) debugLog(`${responseType}: Found pivot via fallback search`);
        }
        if (Array.isArray(pivotContents)) {
          rowsSeenHere = pivotContents;
          processSectionListOptimized(pivotContents, config, `${responseType} (Pivot)`);
        }
      }
      if (config.enableLegacyEmojiFix) {
        if (responseType === 'NEXT') {
          findAndProcessText(getByPath(data, ['contents', 'singleColumnWatchNextResults']));
          findAndProcessText(getByPath(data, ['playerOverlays']));
          findAndProcessText(getByPath(data, ['engagementPanels']), 20);
        } else if (responseType === 'PLAYER') {
          findAndProcessText(getByPath(data, ['videoDetails']));
        }
      }
      rowsSeenHere = null;
      break;
  }

  // A response is typed by its main content, but can carry a continuation or
  // received actions beside it: those get their filters too.
  if (responseType !== 'CONTINUATION' && data.continuationContents) {
    if (config.hideDuplicates && listsFilterHere) countRepeatsInPart(namedPage(data), data.continuationContents);
    filterContinuation(data, config);
  }
  if (responseType !== 'ACTION' && (data.onResponseReceivedActions || data.onResponseReceivedEndpoints)) {
    filterActions(data, config);
  }
}

function filterListLogged(items, config, label, skipEmoji) {
  if (!Array.isArray(items)) return;
  const oldLen = items.length;
  filterItemsOptimized(items, config, skipEmoji);
  if (DEBUG && oldLen !== items.length) debugLog(`${label}: Removed ${oldLen - items.length} items`);
}

function filterContinuation(data, config) {
  const schema = SCHEMA_REGISTRY.paths.CONTINUATION;
  // The whole continuation is walked for emoji once, at the end, so the filters
  // below skip that.
  const walksAfter = !!config.enableLegacyEmojiFix;
  const rows = getByPath(data, schema.sectionPath);
  // More of a search's row comes as a section list with that one shelf in it.
  const searchRow = rows?.length === 1 && isSearchPage() && !namedPage(data) ? rows[0] : null;
  const row = searchRow ? searchRow.shelfRenderer?.content?.horizontalListRenderer : data.continuationContents?.horizontalListContinuation;
  const had = row?.items?.length;
  processSectionListOptimized(rows, config, 'CONTINUATION (Section)', walksAfter);
  processSectionListOptimized(getByPath(data, schema.tvSurfacePath), config, 'CONTINUATION (TV Surface)', walksAfter);
  filterListLogged(getByPath(data, schema.tvSurfaceGridPath), config, 'CONTINUATION (TV Surface Grid)', walksAfter);
  filterListLogged(getByPath(data, schema.gridPath), config, 'CONTINUATION (Grid)', walksAfter);
  filterListLogged(getByPath(data, schema.horizontalPath), config, 'CONTINUATION (Horizontal)', walksAfter);
  // YouTube takes a part with no item for the end of its row. One the filters
  // emptied gets an item of YouTube's own that draws nothing and takes no
  // focus, so the row asks for the next part (three times running at most).
  if (had && !row.items.length && row.continuations?.some((c) => c?.nextContinuationData)) {
    row.items.push({ counterfactualRenderer: {} });
    if (searchRow) rows[0] = searchRow;
  }
  decoratePlaylistRows(data.continuationContents?.playlistVideoListContinuation, config);
  if (walksAfter && data.continuationContents) findAndProcessText(data.continuationContents, 20);
}

function decoratePlaylistRows(list, config, page) {
  if (!config.decorateItems || !Array.isArray(list?.contents)) return;
  const begins = config.playlistNumbers ? placeOfPart(list, page) : NaN;
  for (let i = 0; i < list.contents.length; i++) {
    if (config.playlistNumbers) addNumber(list.contents[i], begins + i);
    decorateItem(list.contents[i], config);
  }
}

// Playlist -> { starts, count }: the places its parts seen so far begin at, and how many videos it has.
const partsOf = new Map();
const PLAYLISTS_MAX = 50;

/**
 * The place in its playlist, from 0, a part begins at; the first one comes with its `page`. NaN where
 * nothing says it, and where videos are missing from the part: YouTube leaves out removed and private
 * ones without a word, and only the place the next part begins at counts them.
 */
function placeOfPart(list, page) {
  if (page) {
    partsOf.delete(list.playlistId);
    if (partsOf.size >= PLAYLISTS_MAX) partsOf.delete(partsOf.keys().next().value);
    partsOf.set(list.playlistId, { starts: [0], count: videoCount(page) });
  }
  const { starts, count } = partsOf.get(list.playlistId) || { starts: [] };
  const token = list.continuations?.[0]?.nextContinuationData?.continuation;
  const last = starts[starts.length - 1];
  const end = token ? placeInToken(token) : count;
  // Once: a part that comes again does not move the last place.
  if (token && starts.indexOf(end) === -1) starts.push(end);
  if (!(end >= 0)) return page || !token ? last : NaN;
  const begins = end - list.contents.length;
  return starts.indexOf(begins) === -1 ? NaN : begins;
}

/** How many videos the head of a playlist's page says it has: in any language a number that stands alone. NaN without one. */
function videoCount(page) {
  let count = NaN;
  page.leftColumn?.entityMetadataRenderer?.bylines?.forEach((line) => {
    line?.lineRenderer?.items?.forEach((item) => {
      item?.lineItemRenderer?.text?.runs?.forEach((run) => {
        if (/^\d[\d.,\s]*$/.test(run?.text)) count = Number(run.text.replace(/\D/g, ''));
      });
    });
  });
  return count;
}

/**
 * The place, from 0, that the token of a playlist's next part asks for: packed three times over,
 * at last as the number (7 bits a byte) after a first byte of 8. NaN in any other token.
 */
function placeInToken(token) {
  const unpack = (text) => decodeBase64Url(String(text).replace(/%3D/g, '='));
  const part = /VL[\w-]+\W[\s\S]{1,2}?([\w%-]{12,})/.exec(unpack(token));
  const packed = part && /PT:([\w-]+)/.exec(unpack(part[1]));
  const bytes = packed ? unpack(packed[1]) : '';
  let place = bytes.charCodeAt(0) === 8 ? 0 : NaN;
  for (let i = 1; ; i++) {
    const byte = bytes.charCodeAt(i);
    place += (byte & 127) * 128 ** (i - 1);
    if (!(byte > 127)) return place;
  }
}

const NUMBER_CORNER = 'THUMBNAIL_OVERLAY_BADGE_POSITION_TOP_START';

/**
 * Puts an item's number on its picture, as a badge of YouTube's own: its place in the playlist, from
 * 0, as it says itself (in what it opens, or in its menu), or else the one given. Behind the length,
 * as the preview countdown takes the first badge for that.
 */
function addNumber(item, given) {
  const header = item?.tileRenderer?.header?.tileHeaderRenderer;
  const picture = header || item?.lockupViewModel?.contentImage?.thumbnailViewModel;
  const menu = item?.tileRenderer?.onLongPressCommand?.showMenuCommand?.menu?.menuRenderer?.items;
  const place = itemWatchEndpoint(item)?.index ?? menu?.[0]?.menuNavigationItemRenderer?.navigationEndpoint?.watchEndpoint?.index ?? given;
  if (!picture || !(place >= 0)) return;
  const key = header ? 'thumbnailOverlays' : 'overlays';
  const overlays = picture[key] || (picture[key] = []);
  // An answer read again has it already.
  if (overlays.some((overlay) => overlay?.thumbnailOverlayBadgeViewModel?.position === NUMBER_CORNER)) return;
  overlays.push({
    thumbnailOverlayBadgeViewModel: {
      thumbnailBadges: [{ thumbnailBadgeViewModel: { text: String(place + 1), badgeStyle: 'THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT' } }],
      position: NUMBER_CORNER
    }
  });
}

// The received actions and the received endpoints: a body can carry both.
function filterActions(data, config) {
  const walksAfter = !!config.enableLegacyEmojiFix;
  const lists = [data.onResponseReceivedActions, data.onResponseReceivedEndpoints];
  for (let i = 0; i < lists.length; i++) {
    if (!Array.isArray(lists[i])) continue;
    processActions(lists[i], config, walksAfter);
    if (walksAfter) findAndProcessText(lists[i], 20);
  }
}

/**
 * Whether an entry of the left menu is a blocked one (Shorts, Live): by its endpoint
 * (browseId FEshorts or a reelWatchEndpoint for Shorts, FEtopics_live for Live), and
 * Shorts by its title too.
 */
function isNavEntryBlocked(entry, removeGlobalShorts, removeLiveVideos) {
  if (!entry || typeof entry !== 'object') return false;

  const renderer =
    entry.guideEntryRenderer ||
    entry.tabRenderer ||
    entry.pivotBarItemRenderer ||
    entry;

  const endpoint = renderer.navigationEndpoint || renderer.endpoint || renderer.onSelectCommand;
  if (endpoint) {
    if (removeGlobalShorts && endpoint.reelWatchEndpoint) return true;
    const browseId = endpoint.browseEndpoint?.browseId;
    if (removeGlobalShorts && (browseId === 'FEshorts' || browseId === 'FEshorts_tv')) return true;
    if (removeLiveVideos && browseId === 'FEtopics_live') return true;
  }

  if (removeGlobalShorts) {
    const title =
      renderer.title?.simpleText ||
      renderer.title?.runs?.[0]?.text ||
      renderer.tabIdentifier ||
      (typeof renderer.title === 'string' ? renderer.title : undefined);
    return title === UI_STRINGS.SHORTS_TITLE;
  }
  return false;
}

function removeBlockedNavEntries(data, removeGlobalShorts, removeLiveVideos) {
  if ((!removeGlobalShorts && !removeLiveVideos) || !data || typeof data !== 'object') return;

  const found = findObjects(
    data,
    ['tvSecondaryNavRenderer', 'guideRenderer', 'pivotBarRenderer', 'items', 'tabs', 'sections'],
    8
  );

  const lists = [
    found.tvSecondaryNavRenderer?.sections,
    found.guideRenderer?.items,
    found.pivotBarRenderer?.items,
    found.tabs,
    found.sections,
    found.items
  ];

  for (let i = 0; i < lists.length; i++) {
    const list = lists[i];
    if (!Array.isArray(list)) continue;

    for (let j = 0; j < list.length; j++) {
      const inner =
        list[j]?.tvSecondaryNavSectionRenderer?.tabs ||
        list[j]?.guideSectionRenderer?.items;
      if (Array.isArray(inner)) {
        const before = inner.length;
        let w = 0;
        for (let k = 0; k < inner.length; k++) {
          if (!isNavEntryBlocked(inner[k], removeGlobalShorts, removeLiveVideos)) inner[w++] = inner[k];
        }
        inner.length = w;
        if (DEBUG && before !== w) debugLog(`Guide: removed ${before - w} blocked entr(ies)`);
      }
    }

    const before = list.length;
    let w = 0;
    for (let j = 0; j < list.length; j++) {
      if (!isNavEntryBlocked(list[j], removeGlobalShorts, removeLiveVideos)) list[w++] = list[j];
    }
    list.length = w;
    if (DEBUG && before !== w) debugLog(`Guide: removed ${before - w} blocked entr(ies)`);
  }
}

function applyFallbackFilters(data, config) {
  removeBlockedNavEntries(data, config.removeGlobalShorts, config.removeLiveVideos);
  if (config.enableAdBlock) removePlayerAdsOptimized(data);
  if (config.hideEndcards) removeEndcardsOptimized(data);
  const needles = ['playerOverlayRenderer', 'pivot', 'sectionListRenderer', 'gridRenderer', 'gridContinuation', 'sectionListContinuation', 'entries'];
  const found = findObjects(data, needles, 10);

  if (config.enableAdBlock && found.playerOverlayRenderer?.timelyActionRenderers) {
    delete found.playerOverlayRenderer.timelyActionRenderers;
    if (DEBUG) debugLog('FALLBACK: Removed timelyActionRenderers');
  }
  if (Array.isArray(found.pivot?.sectionListRenderer?.contents)) processSectionListOptimized(found.pivot.sectionListRenderer.contents, config, 'Fallback Pivot');
  if (Array.isArray(found.sectionListRenderer?.contents)) processSectionListOptimized(found.sectionListRenderer.contents, config, 'Fallback sectionListRenderer');
  if (Array.isArray(found.sectionListContinuation?.contents)) processSectionListOptimized(found.sectionListContinuation.contents, config, 'Fallback sectionListContinuation');

  if (found.gridRenderer?.items) {
    const oldLen = found.gridRenderer.items.length;
    filterItemsOptimized(found.gridRenderer.items, config);
    if (DEBUG && oldLen !== found.gridRenderer.items.length) debugLog(`FALLBACK (Grid): Removed ${oldLen - found.gridRenderer.items.length} items`);
  }
  if (found.gridContinuation?.items) {
    const oldLen = found.gridContinuation.items.length;
    filterItemsOptimized(found.gridContinuation.items, config);
    if (DEBUG && oldLen !== found.gridContinuation.items.length) debugLog(`FALLBACK (Grid Continuation): Removed ${oldLen - found.gridContinuation.items.length} items`);
  }
  if (Array.isArray(found.entries)) {
    const oldLen = found.entries.length;
    filterItemsOptimized(found.entries, config);
    if (DEBUG && oldLen !== found.entries.length) debugLog(`FALLBACK (Entries): Removed ${oldLen - found.entries.length} items`);
  }

  processActions(data.onResponseReceivedActions, config);
  processActions(data.onResponseReceivedEndpoints, config);
}

// The items are single tiles or whole rows with tiles inside.
function processActions(actions, config, skipEmoji) {
  if (!Array.isArray(actions)) return;
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if (!action) continue;
    if (action.reloadContinuationItemsCommand?.continuationItems) {
      processSectionListOptimized(action.reloadContinuationItemsCommand.continuationItems, config, 'ACTION', skipEmoji);
    }
    if (action.appendContinuationItemsAction?.continuationItems) {
      processSectionListOptimized(action.appendContinuationItemsAction.continuationItems, config, 'ACTION', skipEmoji);
    }
  }
}

/** A shelf's title, or '': its own, its header's or its chips', as YouTube's app reads it, or the one in the header's avatar lockup. */
function getShelfTitleOptimized(shelf) {
  const header = shelf.headerRenderer?.shelfHeaderRenderer;
  return textOf(shelf.title) || textOf(header?.title) || textOf(shelf.headerRenderer?.chipCloudRenderer?.title) ||
    textOf(header?.avatarLockup?.avatarLockupRenderer?.title) || '';
}

/** Whether a shelf is a row of Shorts: by its type (a grid of them has one of its own), or its title. */
function isShortsShelf(shelf) {
  return String(shelf.tvhtml5ShelfRendererType).indexOf(YT_CONSTANTS.SHELF_TYPE_SHORTS) === 0 || getShelfTitleOptimized(shelf) === UI_STRINGS.SHORTS_TITLE;
}

/**
 * The "Most relevant" row in the first list of Subscriptions, whatever its
 * language, or null: the first row that is not Shorts, where it has a title and
 * the next has none (the newest videos come in rows without one).
 */
function leadShelfOf(contents) {
  const shelves = contents.map((entry) => entry && entry.shelfRenderer).filter((shelf) => shelf && !isShortsShelf(shelf));
  if (shelves.length < 2 || !shelves[0].content?.horizontalListRenderer) return null;
  // A lockup can have its title in parts, which are not read here.
  const titled = getShelfTitleOptimized(shelves[1]) || shelves[1].headerRenderer?.shelfHeaderRenderer?.avatarLockup;
  return getShelfTitleOptimized(shelves[0]) && !titled ? shelves[0] : null;
}

/**
 * Whether an item carries one of the wanted badges (BADGE_* bits): live,
 * upcoming or members only. A lockup has them on its thumbnail, an older tile
 * in its time status and its metadata lines. Every overlay is searched, as
 * their order is not fixed. Only the styles are read, never the text, so this
 * works in every language.
 */
function hasWantedBadge(item, want) {
  if (!want || !item) return false;

  const lockup = item.lockupViewModel;
  if (lockup) {
    const image = lockup.contentImage;
    // A radio station's picture is in a stack, as a playlist's.
    const overlays = (image?.thumbnailViewModel || image?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel)?.overlays;
    if (Array.isArray(overlays)) {
      for (let i = 0; i < overlays.length; i++) {
        const overlay = overlays[i];
        if (!overlay) continue;
        if (hasWantedThumbnailBadge(overlay.thumbnailBottomOverlayViewModel?.badges, want)) return true;
        if (hasWantedThumbnailBadge(overlay.thumbnailOverlayBadgeViewModel?.thumbnailBadges, want)) return true;
      }
    }
    if (want & BADGE_MEMBERS) {
      const rows = lockup.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows;
      if (Array.isArray(rows)) {
        for (let i = 0; i < rows.length; i++) {
          const badges = rows[i]?.badges;
          if (!Array.isArray(badges)) continue;
          for (let b = 0; b < badges.length; b++) {
            if (isMembersStyle(badges[b]?.badgeViewModel?.badgeStyle)) return true;
          }
        }
      }
    }
  }

  const tile = item.tileRenderer;
  if (tile) {
    if ((want & BADGE_LIVE) && tile.contentType === YT_CONSTANTS.CONTENT_TYPE_LIVE) return true;
    const timeStatus = tile.header?.tileHeaderRenderer?.thumbnailOverlays;
    if (Array.isArray(timeStatus)) {
      for (let i = 0; i < timeStatus.length; i++) {
        const style = timeStatus[i]?.thumbnailOverlayTimeStatusRenderer?.style;
        if (!style) continue;
        if ((want & BADGE_LIVE) && (style === 'LIVE' || style === 'THUMBNAIL_OVERLAY_TIME_STATUS_RENDERER_STYLE_LIVE')) return true;
        if ((want & BADGE_UPCOMING) && (style === 'UPCOMING' || style === 'THUMBNAIL_OVERLAY_TIME_STATUS_RENDERER_STYLE_UPCOMING')) return true;
      }
    }
    if (want & (BADGE_UPCOMING | BADGE_MEMBERS)) {
      const lines = tile.metadata?.tileMetadataRenderer?.lines;
      if (Array.isArray(lines)) {
        for (let i = 0; i < lines.length; i++) {
          const lineItems = lines[i]?.lineRenderer?.items;
          if (!Array.isArray(lineItems)) continue;
          for (let j = 0; j < lineItems.length; j++) {
            if (isWantedMetadataBadge(lineItems[j]?.lineItemRenderer?.badge?.metadataBadgeRenderer?.style, want)) return true;
          }
        }
      }
    }
    if ((want & BADGE_UPCOMING) && tile.upcomingEventData) return true;
  }

  // The video renderers some surfaces (watch-next, search) still send.
  const video = item.videoRenderer || item.gridVideoRenderer || item.compactVideoRenderer;
  if (video) {
    if ((want & BADGE_UPCOMING) && video.upcomingEventData) return true;
    const badges = video.badges;
    if ((want & (BADGE_UPCOMING | BADGE_MEMBERS)) && Array.isArray(badges)) {
      for (let b = 0; b < badges.length; b++) {
        if (isWantedMetadataBadge(badges[b]?.metadataBadgeRenderer?.style, want)) return true;
      }
    }
  }

  return false;
}

function hasWantedThumbnailBadge(badges, want) {
  if (!Array.isArray(badges)) return false;
  for (let b = 0; b < badges.length; b++) {
    const style = badges[b]?.thumbnailBadgeViewModel?.badgeStyle;
    if (!style) continue;
    if ((want & BADGE_LIVE) && style === YT_CONSTANTS.BADGE_STYLE_LIVE) return true;
    if ((want & BADGE_UPCOMING) && style === YT_CONSTANTS.BADGE_STYLE_UPCOMING) return true;
    if ((want & BADGE_MEMBERS) && isMembersStyle(style)) return true;
  }
  return false;
}

function isWantedMetadataBadge(style, want) {
  if (!style) return false;
  if ((want & BADGE_MEMBERS) && isMembersStyle(style)) return true;
  return !!(want & BADGE_UPCOMING) && style === 'UPCOMING';
}

// BADGE_STYLE_TYPE_MEMBERS_ONLY on a metadata badge, a *_MEMBERS_ONLY style
// on the view-model badges.
function isMembersStyle(style) {
  return typeof style === 'string' && style.indexOf('MEMBERS_ONLY') !== -1;
}

function isReelAd(item) {
  const endpoint = item.command?.reelWatchEndpoint;
  return endpoint?.adClientParams?.isAd === true || endpoint?.adClientParams?.isAd === 'true' || endpoint?.videoType === YT_CONSTANTS.VIDEO_TYPE_REEL_AD;
}

function hasAdRenderer(item) {
  return !!(item.adSlotRenderer || item.tvMastheadRenderer || item.promoShelfRenderer ||
    item.tileRenderer?.contentType === YT_CONSTANTS.CONTENT_TYPE_VIDEO_AD);
}

function isShortsItem(item) {
  const tile = item.tileRenderer;
  if (tile && (tile.style === YT_CONSTANTS.TILE_STYLE_SHORTS || tile.contentType === YT_CONSTANTS.CONTENT_TYPE_SHORTS || tile.onSelectCommand?.reelWatchEndpoint)) return true;
  // Search results send Shorts as lockups in an ordinary shelf.
  if (item.lockupViewModel?.contentType === YT_CONSTANTS.LOCKUP_TYPE_SHORT) return true;
  return !!(item.reelItemRenderer || item.contentType === YT_CONSTANTS.CONTENT_TYPE_SHORTS || item.onSelectCommand?.reelWatchEndpoint);
}

/** The tile at the foot of a channel that opens its Shorts, by its icon: its name is in the viewer's language. */
function isShortsPageTile(item) {
  const name = item.tileRenderer?.header?.tileHeaderRenderer?.thumbnailOverlays?.[0]?.tileMetadataRenderer;
  return !!name && String(name.lines?.[0]?.lineRenderer?.items?.[0]?.lineItemRenderer?.icon?.iconType).indexOf('SHORTS') !== -1;
}

/**
 * Whether an item (a tile, a lockup, a nudge) goes under the flags: one rule
 * for items in a shelf, in a grid or a continuation, and bare in a section
 * list.
 */
function shouldDropItem(item, config) {
  if (!item || typeof item !== 'object') return false;
  if (item.clusterShelfRenderer) {
    const lists = clusterLists(item.clusterShelfRenderer);
    return lists.some((list) => list.length) && lists.every((list) => list.every((one) => shouldDropItem(one, config)));
  }
  if (config.enableAdBlock && (hasAdRenderer(item) || isReelAd(item))) return true;
  if (config.removeGlobalShorts && (isShortsItem(item) || isShortsPageTile(item))) return true;
  if (config.removeMixes && isMixItem(item)) return true;
  if (config.removeFilmsToBuy && filmsGoHere && isFilmToBuy(item)) return true;
  // AI Videos: Remove: only videos ai-content-filter.js already found labelled "AI".
  if (config.removeAiVideos && isAiVideoStored(extractAiVideoId(item))) return true;
  if (config.feedFilters && dropsByFeedFilters(item, config)) return true;
  // No age (null) is never too old.
  if (searchDateHere && config.searchTooOldDays && itemAgeDays(item) >= config.searchTooOldDays) return true;
  if (hasWantedBadge(item, config.badgeMask)) return true;
  // Last, so the first time a video shows is one that stays.
  return !!(config.hideDuplicates && listsFilterHere && isRepeat(item));
}

/** Hide Repeated Videos: finds the videos already in the list this answer goes on with; none when it starts one. */
function countRepeatsIn(data, text) {
  seenVideos = new Map();
  // By the name in the answer alone: when one comes late, the address is another page's already.
  const page = namedPage(data);
  if (!HOME_PAGES.test(page)) return;
  const more = data.continuationContents || {};
  // Another tab of the page, or chips over a row, each with a list of its own:
  // a part after it can be of another list than the one shown.
  if (more.tvSurfaceContentContinuation || (text === null ? JSON.stringify(data) : text).indexOf('"chipCloudRenderer"') !== -1) {
    seenOn.delete(page);
    return;
  }
  if (data.contents) {
    seenOn.set(page, seenVideos);
    return;
  }
  countRepeatsInPart(page, more);
}

/** The same for a part of the page: `more` is its continuationContents. */
function countRepeatsInPart(page, more) {
  const rows = more.sectionListContinuation?.contents;
  // More of the page: of its grid, of a row, or whole rows.
  const items = [more.gridContinuation?.items, more.horizontalListContinuation?.items,
    Array.isArray(rows) && [].concat(...rows.map((row) => row?.shelfRenderer?.content?.horizontalListRenderer?.items || []))].find(Array.isArray);
  if (!items || !seenOn.has(page)) return;
  seenVideos = seenOn.get(page);
  answerNo++;
  // YouTube asks for some parts of a page it kept again: what such a part
  // brought before is not on the page now, so it does not count as seen.
  const part = 'part ' + items.map((item) => extractAiVideoId(item)).join();
  const again = seenVideos.get(part);
  if (again) seenVideos.forEach((no, key) => { if (no === again) seenVideos.delete(key); });
  seenVideos.set(part, answerNo);
}

/**
 * Hide Repeated Videos: whether another item on the page already showed this
 * video.
 */
function isRepeat(item) {
  const videoId = extractAiVideoId(item);
  if (!videoId || firstItems.has(item)) return false;
  if (seenVideos.has(videoId)) return true;
  seenVideos.set(videoId, answerNo);
  firstItems.add(item);
  return false;
}

function containsAny(text, needles) {
  if (!text || !needles) return false;
  const lower = text.toLowerCase();
  for (let i = 0; i < needles.length; i++) {
    if (lower.indexOf(needles[i]) !== -1) return true;
  }
  return false;
}

/**
 * Whether one of the feed filters drops an item (feed-filters.js reads its
 * fields). A field the item does not have never drops it.
 */
function dropsByFeedFilters(item, config) {
  if (config.blockedKeywords && containsAny(shownTitle(item), config.blockedKeywords)) return true;
  if ((config.blockedChannels || config.blockedNameWords) && !inPlaylistHere) {
    const channel = (itemChannel(item, isShortsItem(item)) || '').toLowerCase();
    if (channel && ((config.blockedChannels && config.blockedChannels.indexOf(channel) !== -1) || containsAny(channel, config.blockedNameWords)) &&
      !isSameChannel(ownChannelHere, channel, itemHandle(item))) return true;
  }
  if ((config.minLengthSeconds || config.maxLengthSeconds) && !inPlaylistHere) {
    const seconds = itemDurationSeconds(item);
    if (seconds !== null && (seconds < config.minLengthSeconds || (config.maxLengthSeconds && seconds > config.maxLengthSeconds))) return true;
  }
  if (config.maxAgeDays && listsFilterHere) {
    const days = itemAgeDays(item);
    // "1 year ago" is shown up to 2 years: it counts as a year old.
    if (days !== null && days >= config.maxAgeDays) return true;
  }
  return !!(config.hideWatched && hideWatchedHere && itemWatchedPercent(item) >= WATCHED_PERCENT);
}

/** The rewrites of an item that stays: its number in the playlist being played, its long-press menu. */
function decorateItem(item, config) {
  if (!item || typeof item !== 'object') return;
  if (config.playlistNumbers && inPlaylistHere) addNumber(item);
  if (item.clusterShelfRenderer) {
    for (const list of clusterLists(item.clusterShelfRenderer)) {
      for (const one of list) decorateItem(one, config);
    }
  } else if (config.extendLongPress) extendLongPressMenu(item, inPlaylistHere, rowNameHere);
}

/**
 * A search result's row of a channel's videos (a cluster shelf) holds its
 * videos twice, by cluster and as plain contents: each copy gets the rewrites.
 * The filters take the row whole, where nothing of it would stay
 * (shouldDropItem), or nothing: an emptied cluster is not known to go away
 * cleanly.
 */
function clusterLists(shelf) {
  const lists = [];
  if (Array.isArray(shelf.clusters)) {
    for (let i = 0; i < shelf.clusters.length; i++) lists.push(shelf.clusters[i]?.clusterRenderer?.items);
  }
  if (Array.isArray(shelf.contents)) {
    for (let i = 0; i < shelf.contents.length; i++) lists.push(shelf.contents[i]?.contents);
  }
  return lists.filter(Array.isArray);
}

/** The watch endpoint a tile or a lockup opens, or null. */
function itemWatchEndpoint(item) {
  if (!item || typeof item !== 'object') return null;
  if (item.tileRenderer) return item.tileRenderer.onSelectCommand?.watchEndpoint || null;
  if (item.lockupViewModel) {
    return item.lockupViewModel.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint || null;
  }
  return null;
}

/** Whether a row under the player lists the playlist the video plays from. */
function isPlaylistRow(entry, playlistId) {
  return playsFrom(entry?.shelfRenderer?.content?.horizontalListRenderer?.items, playlistId);
}

/**
 * The length, age, repeat, watched and channel filters leave the row of the
 * playlist being played whole. A Mix is YouTube's own pick: a blocked channel goes from
 * its row.
 */
function leavePlaylistWhole() {
  listsFilterHere = hideWatchedHere = false;
  inPlaylistHere = !isMixId(playlistHere);
}

function playsFrom(items, playlistId) {
  if (!Array.isArray(items)) return false;
  for (let i = 0; i < items.length; i++) {
    if (itemWatchEndpoint(items[i])?.playlistId === playlistId) return true;
  }
  return false;
}

/**
 * Hide Recommended Videos Under the Player: drops the rows under a playing
 * video, but for the row of the playlist it plays from, and the continuation
 * that would load more of them. Rows are dropped, never emptied: an empty shelf
 * is drawn as grey tiles. With no row left the whole section goes.
 */
function hideRecommendedVideos(data, schema) {
  const results = getByPath(data, ['contents', 'singleColumnWatchNextResults']);
  let list = results?.pivot?.sectionListRenderer;
  if (!list && schema?.pivotPath) list = getByPath(data, schema.pivotPath.slice(0, -1));
  if (!list || !Array.isArray(list.contents)) return;
  const { playlistId, videoId } = data.currentVideoEndpoint?.watchEndpoint || {};
  const kept = playlistId ? list.contents.filter((entry) => isPlaylistRow(entry, playlistId)) : [];
  if (DEBUG) debugLog(`NEXT: Hid ${list.contents.length - kept.length} recommended row(s)`);
  // Nothing left: the rows go, unless the Queue row comes (addQueueShelf).
  if (!kept.length && results && results.pivot && !queueShelf(videoId)) {
    delete results.pivot;
    return;
  }
  list.contents = kept;
  delete list.continuations;
}

/**
 * The row of live games on Home and Gaming, in any language: every tile is one.
 * A game's own page is left alone, as it has a row of its maker's other games.
 */
function isLiveGamesShelf(shelf) {
  const items = shelf.content?.horizontalListRenderer?.items;
  return Array.isArray(items) && items.length > 0 && items.every(isLiveGame);
}

/** Whether a whole shelf goes: the Shorts shelf by type or title, the live games by their tiles, the titled shelves. */
function shouldDropShelf(shelf, config) {
  const { removeGlobalShorts, removeTopLiveGames, removeMostRelevant } = config;
  const byName = homeRowsHere && (config.hiddenRows || config.blockedNameWords);
  if (removeGlobalShorts && shelf.tvhtml5ShelfRendererType === YT_CONSTANTS.SHELF_TYPE_SHORTS) return true;
  if (!removeGlobalShorts && !removeTopLiveGames && !removeMostRelevant && !byName) return false;
  if (liveGamesHere && isLiveGamesShelf(shelf)) return true;
  const title = getShelfTitleOptimized(shelf);
  if (removeGlobalShorts && title === UI_STRINGS.SHORTS_TITLE) return true;
  const key = title.toLowerCase();
  return (removeTopLiveGames && SHELF_TITLES.TOP_LIVE_GAMES.has(key)) ||
    (removeMostRelevant && SHELF_TITLES.MOST_RELEVANT.has(key)) || !!(byName && ((config.hiddenRows && config.hiddenRows.indexOf(key) !== -1) || containsAny(key, config.blockedNameWords)));
}

// The items one section's lists had and those left once filtered: one object for
// all calls.
const listTally = { had: 0, left: 0 };

/**
 * Filters every item list of a section in place and returns how many it had: a
 * shelf's horizontal list, grid and expanded list, or a grid or horizontal list
 * with no shelf around it (search results). The emoji are left to the caller,
 * which walks the whole section.
 */
function filterSectionItemLists(section, config) {
  listTally.had = 0;
  listTally.left = 0;
  let lists = 0;
  const shelf = section.shelfRenderer;
  if (shelf) {
    const content = shelf.content;
    if (!content) return 0;
    lists += filterTalliedList(content.horizontalListRenderer?.items, config);
    lists += filterTalliedList(content.gridRenderer?.items, config);
    lists += filterTalliedList(content.expandedShelfContentsRenderer?.items, config);
    return lists;
  }
  lists += filterTalliedList(section.gridRenderer?.items, config);
  lists += filterTalliedList(section.horizontalListRenderer?.items, config);
  return lists;
}

function filterTalliedList(items, config) {
  if (!Array.isArray(items)) return 0;
  listTally.had += items.length;
  filterItemsOptimized(items, config, true);
  listTally.left += items.length;
  return 1;
}

// skipEmoji: see filterItemsOptimized below.
function processSectionListOptimized(contents, config, contextName = '', skipEmoji = false) {
  if (!Array.isArray(contents) || contents.length === 0) return;
  const enableLegacyEmojiFix = skipEmoji ? false : config.enableLegacyEmojiFix;
  // Nothing to check and no emoji to wrap: everything stays.
  if (!enableLegacyEmojiFix && !anyItemCheck(config)) return;
  const initialCount = contents.length;
  let writeIdx = 0;
  const leadShelf = leadShelfHere ? leadShelfOf(contents) : null;
  leadShelfHere = false;

  // Hide Repeated Videos: the playlist's row counts first, wherever it sits, so
  // a recommendation of one of its videos is the repeat.
  if (config.hideDuplicates && listsFilterHere && playlistHere !== null) {
    for (let i = 0; i < contents.length; i++) {
      if (!isPlaylistRow(contents[i], playlistHere) || shouldDropShelf(contents[i].shelfRenderer, config)) continue;
      const rowItems = contents[i].shelfRenderer.content.horizontalListRenderer.items;
      for (let j = 0; j < rowItems.length; j++) isRepeat(rowItems[j]);
    }
  }

  for (let i = 0; i < contents.length; i++) {
    const item = contents[i];
    let keepItem = true;

    if (!item || typeof item !== 'object') {
      // Kept as sent.
    } else if (item.shelfRenderer) {
      const shelf = item.shelfRenderer;
      const wholeRow = playlistHere !== null && isPlaylistRow(item, playlistHere);
      const listsFilter = listsFilterHere;
      const hideWatched = hideWatchedHere;
      const inPlaylist = inPlaylistHere;
      if (wholeRow) leavePlaylistWhole();
      if (homeRowsHere && config.enableAdBlock && config.extendLongPress) rowNameHere = getShelfTitleOptimized(shelf);
      if (shelf === leadShelf || shouldDropShelf(shelf, config)) keepItem = false;
      // A shelf the filters emptied goes too: YouTube would draw its title over
      // grey tiles that wait for their content forever. One that came empty
      // stays, as its own continuation fills it later.
      else if (filterSectionItemLists(item, config) > 0 && listTally.had > 0 && listTally.left === 0) {
        keepItem = false;
        if (DEBUG) debugLog(`${contextName ? contextName + ': ' : ''}Dropped emptied shelf "${getShelfTitleOptimized(shelf)}"`);
      }
      listsFilterHere = listsFilter;
      hideWatchedHere = hideWatched;
      inPlaylistHere = inPlaylist;
      rowNameHere = '';
    } else if (filterSectionItemLists(item, config) === 0) {
      // A bare grid or horizontal list keeps its (filtered) place, and with
      // it its continuation; anything else is an item of its own.
      if (shouldDropItem(item, config)) keepItem = false;
      else if (config.decorateItems) decorateItem(item, config);
    }

    if (keepItem) {
      if (enableLegacyEmojiFix) findAndProcessText(item, 20);
      if (writeIdx !== i) contents[writeIdx] = item;
      writeIdx++;
    }
  }
  contents.length = writeIdx;

  if (DEBUG) {
    const removed = initialCount - writeIdx;
    if (removed > 0) debugLog(`${contextName ? contextName + ': ' : ''}Filtered ${removed} top-level items from ${initialCount}`);
  }
}

// Whether any check or rewrite of items is on. Every check but the search's
// upload date needs Ad Blocking (recomputeFilterFlags).
function anyItemCheck(config) {
  return config.enableAdBlock || config.decorateItems || config.searchTooOldDays;
}

// skipEmoji: the caller walks what holds these items for emoji itself, so they
// are not walked twice.
function filterItemsOptimized(items, config, skipEmoji) {
  if (!Array.isArray(items) || items.length === 0) return items;
  const enableLegacyEmojiFix = skipEmoji ? false : config.enableLegacyEmojiFix;
  const anyCheck = anyItemCheck(config);
  if (!anyCheck && !enableLegacyEmojiFix) return items;

  let writeIdx = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (anyCheck && shouldDropItem(item, config)) continue;
    if (config.decorateItems) decorateItem(item, config);
    if (enableLegacyEmojiFix) findAndProcessText(item, 20);
    if (writeIdx !== i) items[writeIdx] = item;
    writeIdx++;
  }
  items.length = writeIdx;
  return items;
}

function getByPath(obj, parts) {
  if (!parts) return undefined;
  let current = obj;
  for (let i = 0; i < parts.length; i++) {
    if (current == null) return undefined;
    current = current[parts[i]];
  }
  return current;
}

function clearArrayIfExists(obj, key) {
  if (obj[key]?.length) { obj[key].length = 0; return 1; }
  return 0;
}

// YOUCHAT is the Ask button.
const PROMO_BUTTON_RE = /^TRANSPORT_CONTROLS_BUTTON_TYPE_(?:YOUCHAT_BUTTON|SUPER_THANKS|SHOPPING)$/;

/** Takes the buttons whose type matches out of the player's button row. */
function removePlayerButtons(data, type) {
  const controls = (data.transportControls || data.playerOverlays?.playerOverlayRenderer?.transportControls)?.transportControlsRenderer;
  if (!controls) return;
  // Signed in they come in `engagementActions`, signed out in `buttons`, with all the rest.
  for (const key of Object.keys(controls)) {
    if (Array.isArray(controls[key])) controls[key] = controls[key].filter((action) => !type.test(action?.type));
  }
}

const CHAT_BUTTON_RE = /^TRANSPORT_CONTROLS_BUTTON_TYPE_LIVE_CHAT_BUTTON$/;
// The videos whose chat was taken out (isChatHidden).
const chatHiddenOn = new Set();
const CHAT_HIDDEN_MAX = 50;

/**
 * Live chat, Hidden: takes the chat and its button out of a live stream's page,
 * as YouTube sends it where the owner has the chat off. YouTube then does not
 * ask for the messages.
 */
function removeLiveChat(data) {
  const page = data.contents.singleColumnWatchNextResults;
  if (page?.conversationBar?.liveChatRenderer) {
    delete page.conversationBar;
    const videoId = data.currentVideoEndpoint?.watchEndpoint?.videoId;
    chatHiddenOn.delete(videoId);
    if (chatHiddenOn.size >= CHAT_HIDDEN_MAX) chatHiddenOn.delete(chatHiddenOn.values().next().value);
    chatHiddenOn.add(videoId);
  }
  removePlayerButtons(data, CHAT_BUTTON_RE);
}

/** Whether a video's page came with a live chat that was taken out of it. */
export function isChatHidden(videoId) {
  return chatHiddenOn.has(videoId);
}

function removeEndcardsOptimized(data) {
  let cleared = 0;
  if (data.endscreen) {
    delete data.endscreen;
    cleared++;
  }
  if (data.playerResponse && data.playerResponse.endscreen) {
    delete data.playerResponse.endscreen;
    cleared++;
  }
  if (DEBUG && cleared > 0) debugLog('Cleaned Player Endcards');
}

function removePlayerAdsOptimized(data) {
  let cleared = 0;
  cleared += clearArrayIfExists(data, 'adPlacements');
  cleared += clearArrayIfExists(data, 'playerAds');
  cleared += clearArrayIfExists(data, 'adSlots');

  // Strip attestation and telemetry mismatches
  if (data.attestation) {
    delete data.attestation;
    cleared++;
    if (DEBUG) debugLog('Cleaned Player Attestation Challenge');
  }
  if (data.adBreakHeartbeatParams) {
    delete data.adBreakHeartbeatParams;
    cleared++;
    if (DEBUG) debugLog('Cleaned Ad Break Heartbeat');
  }
  if (data.playerResponse) {
    cleared += clearArrayIfExists(data.playerResponse, 'adPlacements'); cleared += clearArrayIfExists(data.playerResponse, 'playerAds'); cleared += clearArrayIfExists(data.playerResponse, 'adSlots');
  }
  if (DEBUG && cleared > 0) debugLog('Cleaned Player Ads/Placements');
}

/**
 * "Are you still watching?": takes the youThereRenderer out of a response's
 * messages, without which YouTube never pauses the video to ask. From
 * MickLesk's fork.
 */
function dropYouThereMessages(holder) {
  const messages = holder && holder.messages;
  if (!Array.isArray(messages)) return;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i] && messages[i].youThereRenderer) messages.splice(i, 1);
  }
}

function removeYouThere(data) {
  dropYouThereMessages(data);
  dropYouThereMessages(data.playerResponse);
}

/**
 * Removes the "Includes paid promotion" banner over the start of a video, from
 * the player's answer and from the overlay in the watch page's. From MickLesk's
 * fork.
 */
function removePaidPromotion(data, overlay) {
  if (data.paidContentOverlay) delete data.paidContentOverlay;
  if (data.playerResponse && data.playerResponse.paidContentOverlay) delete data.playerResponse.paidContentOverlay;
  // YouTube's own notice for a video made with AI comes in the overlay as the
  // same kind, and stays: it opens the description at "How this was made".
  const notice = overlay?.playerDisclosure?.paidContentOverlayRenderer;
  const opens = notice?.navigationEndpoint?.showEngagementPanelEndpoint?.engagementPanelExtras
    ?.sectionListEngagementPanelExtras?.scrollToItemSectionIdentifier;
  if (notice && !/^how-this-was-made/.test(opens)) delete overlay.playerDisclosure;
}

/**
 * Subtitles When a Video Starts: Off. Takes each audio track's default
 * subtitles out of the player response and sets their initial state to off;
 * they can still be turned on by hand. From MickLesk's fork.
 */
function captionsOff(holder) {
  const renderer = holder && holder.captions && holder.captions.playerCaptionsTracklistRenderer;
  const tracks = renderer && renderer.audioTracks;
  if (!Array.isArray(tracks)) return;
  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i];
    if (!track || typeof track !== 'object') continue;
    delete track.defaultCaptionTrackIndex;
    track.captionsInitialState = 'CAPTIONS_INITIAL_STATE_OFF_RECOMMENDED';
  }
}

function disableAutoCaptions(data) {
  captionsOff(data);
  captionsOff(data.playerResponse);
}

/**
 * What a format's xtags say about its audio track: 'original', 'other' (a
 * dub, an audio description) or '' when they do not say. The xtags are a
 * base64url protobuf whose text holds "acont" and the kind of track.
 */
function audioContentOf(format) {
  if (typeof format.xtags !== 'string') return '';
  const text = decodeBase64Url(format.xtags);
  if (text.indexOf('acont') === -1) return '';
  return text.indexOf('original') !== -1 ? 'original' : 'other';
}

function decodeBase64Url(value) {
  let b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  try { return atob(b64); }
  catch { return ''; }
}

/**
 * The id of the audio track Prefer Original Audio over Dubbed leaves to play:
 * the one the xtags call original, else the one marked audioIsDefault, or null
 * when no format names its track. Also right on formats keepOriginalAudio has
 * already filtered.
 */
export function originalAudioTrackId(holder) {
  const formats = holder && holder.streamingData && holder.streamingData.adaptiveFormats;
  if (!Array.isArray(formats)) return null;
  let byDefault = null;
  for (const format of formats) {
    if (!format || !format.audioTrack || typeof format.audioTrack.id !== 'string') continue;
    if (audioContentOf(format) === 'original') return format.audioTrack.id;
    if (byDefault === null && format.audioTrack.audioIsDefault === true) byDefault = format.audioTrack.id;
  }
  return byDefault;
}

/**
 * Prefer Original Audio over Dubbed: keeps only the original track's formats in
 * adaptiveFormats, so the player has nothing else to pick. The original is the
 * track the xtags call original or, where no format says, the one marked
 * audioIsDefault. With neither, or with a single track, nothing changes. From
 * MickLesk's fork.
 */
function keepOriginalAudio(holder) {
  const formats = holder && holder.streamingData && holder.streamingData.adaptiveFormats;
  if (!Array.isArray(formats)) return;
  let byXtags = false;
  let hasDefault = false;
  let hasOther = false;
  for (let i = 0; i < formats.length; i++) {
    const format = formats[i];
    if (!format || !format.audioTrack) continue;
    const content = audioContentOf(format);
    if (content === 'original') byXtags = true;
    if (format.audioTrack.audioIsDefault === true) hasDefault = true;
    else hasOther = true;
  }
  if (!byXtags && !(hasDefault && hasOther)) return;

  // The tracks the xtags call original: a format of one of them stays even
  // when its own xtags say nothing (only some formats of a track carry them).
  const originalTracks = {};
  if (byXtags) {
    for (let i = 0; i < formats.length; i++) {
      const format = formats[i];
      if (format && format.audioTrack && audioContentOf(format) === 'original') originalTracks[format.audioTrack.id] = true;
    }
  }

  let w = 0;
  for (let i = 0; i < formats.length; i++) {
    const format = formats[i];
    let keep = !format || !format.audioTrack;
    if (!keep && byXtags) {
      const content = audioContentOf(format);
      keep = content === 'original' || (content === '' && originalTracks[format.audioTrack.id] === true);
    } else if (!keep) {
      keep = format.audioTrack.audioIsDefault === true;
    }
    if (keep) formats[w++] = format;
  }
  if (DEBUG && w !== formats.length) debugLog(`Original audio: dropped ${formats.length - w} dubbed format(s)`);
  formats.length = w;
}

/**
 * Whether a format is one YouTube upscaled with AI ("Super resolution"): its
 * xtags, a base64url protobuf of key/value pairs, hold the pair sr=1 (field 1
 * "sr", field 2 "1"). As in VacuumTube, but other tags may stand beside the
 * pair.
 */
const SUPER_RESOLUTION_PAIR = '\n\x02sr\x12\x011';
function isUpscaledFormat(format) {
  return typeof format.xtags === 'string' && decodeBase64Url(format.xtags).indexOf(SUPER_RESOLUTION_PAIR) !== -1;
}

/**
 * A video format's size in lines, or 0 when it is not known: the number in
 * YouTube's label for it ("1080p60", a 360° video's "2160s"). Without a label it
 * goes by the size: a landscape picture by its 16:9 height (2560x1072 is 1440p),
 * an upright one by its short side (1080x1920 is 1080p).
 */
const sizeOf = (v) => (typeof v === 'number' || typeof v === 'string' ? Number(v) || 0 : 0);
function formatLines(format) {
  const match = /(\d{3,4})[ps]/.exec(typeof format.qualityLabel === 'string' ? format.qualityLabel : '');
  if (match) return Number(match[1]);
  const w = sizeOf(format.width);
  const h = sizeOf(format.height);
  if (w > 0 && h > 0) return h > w ? w : Math.max(h, Math.round((w * 9) / 16));
  return 0;
}

const isVideoFormat = (format) => !!format && typeof format.mimeType === 'string' && format.mimeType.indexOf('video/') === 0;

/**
 * Skip AI-Upscaled Qualities and Max Video Quality: drops the video formats
 * YouTube upscaled with AI, and those above the chosen number of lines, from a
 * player response's adaptiveFormats. A step that would leave nothing the TV can
 * play drops nothing. With both on the limit wins: when the only formats that
 * fit it are upscaled ones, they stay.
 */
function filterVideoFormats(holder, dropUpscaled, maxLines) {
  const formats = holder && holder.streamingData && holder.streamingData.adaptiveFormats;
  if (!Array.isArray(formats)) return;
  // A format of no known size is kept, and is no reason to drop the others:
  // only one known to fit lets the bigger ones go.
  const fitsCap = (format) => formatLines(format) > 0 && formatLines(format) <= maxLines;
  const capFits = maxLines > 0 && formats.some((format) => isVideoFormat(format) && fitsCap(format) && canPlayFormat(format));
  if (dropUpscaled) dropFormats(formats, isUpscaledFormat, capFits ? fitsCap : undefined);
  const cut = maxLines > 0 && dropFormats(formats, (format) => formatLines(format) > maxLines, fitsCap);
  const videoId = holder.videoDetails && holder.videoDetails.videoId;
  // 0: read again with nothing left out (a reload under a higher limit).
  if (typeof videoId === 'string' && videoId) noteFormatsCut(videoId, cut ? maxLines : 0);
}

/**
 * Whether the TV can play a format: MSE is asked, as the player asks it, so
 * Force Video Codec counts too. With nothing to ask it is yes; when asking
 * throws it is no, so the formats are kept.
 */
function canPlayFormat(format) {
  const ms = typeof window !== 'undefined' ? window.MediaSource : null;
  if (!ms || typeof ms.isTypeSupported !== 'function') return true;
  try { return !!ms.isTypeSupported(format.mimeType); }
  catch { return false; }
}

// Drops the formats `shouldDrop` picks, but only when one the TV can play is
// left. `fits`: which of the formats left count as that one (all of them by
// default). Returns whether it dropped any.
function dropFormats(formats, shouldDrop, fits) {
  let kept = 0;
  let dropped = 0;
  for (let i = 0; i < formats.length; i++) {
    const format = formats[i];
    if (!isVideoFormat(format)) continue;
    if (shouldDrop(format)) dropped++;
    else if ((!fits || fits(format)) && canPlayFormat(format)) kept++;
  }
  if (!dropped || !kept) return false;
  let w = 0;
  for (let i = 0; i < formats.length; i++) {
    const format = formats[i];
    if (isVideoFormat(format) && shouldDrop(format)) continue;
    formats[w++] = format;
  }
  formats.length = w;
  if (DEBUG) debugLog(`Video formats: dropped ${dropped}`);
  return true;
}

// What the preview settings change in a response. The names are searched for in
// all of it, as where they sit is in no schema here.
// - Previews Open the Video, off: autotransitionDelayMs, after which YouTube
//   opens the video, becomes -1, its own "no timer".
// - The same with a time chosen: autotransitionDelayMs becomes that. YouTube
//   counts it from when the preview plays, not from the focus.
// - The same on, with Force Max Quality: forceSeamlessAutotransition goes, so
//   YouTube loads the video again (unless the next setting is on) and does not
//   carry on at the preview's quality. fadeoutDurationMs: 1 keeps the sound
//   from fading out before that.
// - Open Playing Previews Without Reloading: blockAdoption is cleared, so a
//   playing preview carries on as the video. From Zucchiniii's fork.
// - Previews on Playlist Rows, off: the rows lose their preview command, which
//   some TVs play unseen behind the page.
const AUTOTRANSITION_KEY = '"autotransitionDelayMs"';
// Previews Open the Video, off: a button's focus preview (a channel page's Play
// button) opens its video after 8 s, whatever its command says, so such a
// button gets no preview.
const INLINE_PLAYBACK_KEY = '"startInlinePlaybackCommand"';
// playlistVideoListRenderer and playlistVideoListContinuation.
const PLAYLIST_LIST_KEY = '"playlistVideoList';
// Keep the Focused Row's Size, on: YouTube draws the focused row of Home bigger
// when its shelf asks for it in tvhtml5Style.effects.enlarge.
const ENLARGE_KEY = '"enlarge"';
const BLOCK_ADOPTION_RE = /"blockAdoption"\s*:\s*true/;
const PREVIEW_MAX_DEPTH = 40;

// Takes the preview command out of a renderer's focus command, and the focus
// command with it when that was all it did (its logging fields aside).
const COMMAND_LOGGING = ['clickTrackingParams', 'commandMetadata'];
function dropFocusPreview(renderer) {
  const focus = renderer && renderer.onFocusCommand;
  if (!focus || !focus.startInlinePlaybackCommand) return;
  delete focus.startInlinePlaybackCommand;
  if (Object.keys(focus).every((k) => COMMAND_LOGGING.indexOf(k) !== -1)) delete renderer.onFocusCommand;
}

/**
 * What the switches ask of an object that has one of the names fixPreviewCommands()
 * looks for. Done twice, for an object with two of them, it changes nothing more.
 */
function fixPreview(obj, flags) {
  const playlist = flags.dropPlaylistPreviews && (obj.playlistVideoListRenderer || obj.playlistVideoListContinuation);
  if (playlist && Array.isArray(playlist.contents)) {
    for (const row of playlist.contents) dropFocusPreview(row && row.tileRenderer);
  }
  if (flags.stopAutoOpen && obj.buttonRenderer) dropFocusPreview(obj.buttonRenderer);
  if (flags.continuePreviews && obj.blockAdoption === true) obj.blockAdoption = false;
  if (flags.keepRowSize && obj.tvhtml5Style?.effects?.enlarge) obj.tvhtml5Style.effects.enlarge = false;
  if (obj.autotransitionDelayMs !== undefined) {
    if (flags.stopAutoOpen) obj.autotransitionDelayMs = -1;
    else if (flags.previewOpenMs && obj.autotransitionDelayMs > 0) obj.autotransitionDelayMs = flags.previewOpenMs;
    if (flags.stopSeamless && obj.forceSeamlessAutotransition) {
      obj.forceSeamlessAutotransition = false;
      if (!flags.stopAutoOpen && obj.autotransitionDelayMs > 0) obj.fadeoutDurationMs = 1;
    }
  }
}

/**
 * Goes through everything in a response, so it is written for speed: the names are met
 * among an object's own keys, not asked of each object, it calls itself rather than keep
 * a stack, and the types are ruled out one by one (Babel makes a call of `typeof x ===
 * 'object'`).
 */
function fixPreviewCommands(obj, flags, depth) {
  if (depth > PREVIEW_MAX_DEPTH) return;
  // for...in on a list is several times slower in new engines.
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      if (typeof obj[i] !== 'string') fixPreviewCommands(obj[i], flags, depth + 1);
    }
    return;
  }
  for (const k in obj) {
    const val = obj[k];
    // Most values are texts, and of those only a delay counts.
    if (typeof val === 'string' && k !== 'autotransitionDelayMs') continue;
    if (k === 'autotransitionDelayMs' || k === 'blockAdoption' || k === 'buttonRenderer' || k === 'tvhtml5Style' ||
      k === 'playlistVideoListRenderer' || k === 'playlistVideoListContinuation') fixPreview(obj, flags);
    // A long-press menu holds no preview, but many of a response's objects.
    if (typeof val !== 'string' && typeof val !== 'number' && typeof val !== 'boolean' &&
      k !== 'onLongPressCommand' && k !== 'onLongPress') fixPreviewCommands(val, flags, depth + 1);
  }
}

const hasOwn = Object.prototype.hasOwnProperty;

function findObjects(haystack, needlesArray, maxDepth = 10) {
  if (!haystack || typeof haystack !== 'object' || maxDepth <= 0 || !needlesArray.length) return {};
  const results = {};
  let foundCount = 0;
  const targetCount = needlesArray.length;
  // Flat queue to reduce GC pressure: [obj, depth, obj, depth, ...]
  const queue = [haystack, 0];
  let idx = 0;

  while (idx < queue.length && foundCount < targetCount) {
    const currentObj = queue[idx++];
    const currentDepth = queue[idx++];

    if (currentDepth > maxDepth) continue;

    for (let i = 0; i < targetCount; i++) {
      const needle = needlesArray[i];
      // The first value counts, and a null is passed over, so it does not hide
      // a real one further down. Own properties only: a list's inherited
      // entries() is no `entries`.
      if (results[needle] === undefined && currentObj[needle] != null && hasOwn.call(currentObj, needle)) {
        results[needle] = currentObj[needle];
        foundCount++;
      }
    }
    if (foundCount === targetCount) break;

    const nextDepth = currentDepth + 1;
    for (const k in currentObj) {
      const val = currentObj[k];
      if (val && typeof val === 'object') {
        queue.push(val, nextDepth);
      }
    }
  }
  return results;
}

/**
 * Installs the JSON.parse hook, once, when the module loads. It stays in for
 * good, as the settings are looked up on each response (cfgFlags).
 */
function initAdblock() {
  if (DEBUG) console.info('[AdBlock] Initializing hybrid hook (Debug Mode: ' + DEBUG + ')');

  isHooked = true;
  origParse = JSON.parse;
  // Assigned directly: a wrapper would add a call to every JSON.parse of the
  // page.
  JSON.parse = hookedParse;
}

initAdblock();

// Tracking Block is Ad Blocking's: its network hooks go in only with both on.
if (cfgFlags.enableTrackingBlock) {
  try {
    initTrackingBlock();
  } catch (e) {
    console.warn('[AdBlock] Early tracking block install failed:', e.message);
  }
}
