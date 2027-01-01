import { configGetAll, configAddChangeListener, forceQualityLines, forceQualityOn } from './config';
import { streamsAudioOnly, makeAudioOnly } from './audio-only.js';
import { isShortsPage, isSearchPage } from './utils';
import { getWebOSVersion } from './webos-utils';
import { noteFormatsCut } from './speed/player-state.js';
import { FetchRegistry } from './hooks/fetch';
import { emptyUrl } from './hooks/empty-url.js';
import { isSearchFiltered } from './hooks/json-stringify';
import { upgradeResponseThumbnails } from './thumbnail-quality.js';
import { raiseRowsAhead } from './rows-ahead.js';
import { textOf, shownTitle, itemChannel, itemDurationSeconds, itemWatchedPercent, itemAgeDays, itemHandle, namedPage, pageChannel, isSameChannel, isLiveGame, keepsWatchedVideos, playingPlaylistId, isMixId, isMixItem } from './feed-filters.js';
import { extendLongPressMenu, queueShelf } from './long-press-menu.js';
import { noteQueuePlayability } from './video-queue.js';
import { noteLiveStart } from './live-start.js';
import { applyDeArrow } from './dearrow/index.js';
import { extractAiVideoId } from './ai-video-id.js';
import { isAiVideoStored } from './ai-video-store.js';
import { applySidebar, sidebarHookRequired } from './sidebar.js';

const DEBUG = false;
const EMOJI_DEBUG = false;

let isFetchHooked = false;
let isXHRHooked = false;
let originalXHROpen = null;
let originalXHRSend = null;
const cachedWebOSVersion = getWebOSVersion();

// --- CONSTANTS & CONFIGURATION ---

// TELEMETRY_REGEX is derived from this list. '/api/stats/watchtime' and
// '/api/stats/playback' are deliberately absent: they register the view against
// the creator and leak nothing the player has not already sent.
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

// The shelves removed by their title, on any page. The TV sends the title in
// the account's language (NicholasBly/youtube-webos#101); English and Hungarian
// are confirmed. Compared trimmed and lower-cased. In any language, the Most
// relevant one is told by its place on Subscriptions (leadShelfOf), the live
// games by their tiles on Home and Gaming (isLiveGamesShelf).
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
  MAX_AGE: 'maxVideoAge',
  SEARCH_DATE: 'searchUploadDate',
  DUPLICATES: 'hideDuplicateVideos',
  BLOCKED_CHANNELS: 'blockedChannels',
  BLOCKED_KEYWORDS: 'blockedKeywords',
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
  KEEP_ROW_SIZE: 'keepFocusedRowSize'
};

// A video counts as watched from this much of its red progress bar.
const WATCHED_PERCENT = 90;

// Search, Uploaded: how many days old a video is too old for the choice. One is
// "1 hour ago" until it is 2 hours old, "7 days ago" until 8.
const SEARCH_TOO_OLD = new Map([['hour', 2 / 24], ['today', 1], ['week', 8], ['month', 30], ['year', 365]]);

// One emoji character: the symbols below in the BMP, or any astral character
// (a surrogate pair).
const EMOJI_CHAR_RE = /[©®‼⁉™ℹ↔-↙↩↪⌚⌛⌨⏏⏩-⏳⏸-⏺Ⓜ▪▫▶◀◻-◾☀-☄☎☑☔☕☘☝☠☢☣☦☪☮☯☸-☺♀♂♈-♓♟♠♣♥♦♨♻♾♿⚒-⚗⚙⚛⚜⚠⚡⚪⚫⚰⚱⚽⚾⛄⛅⛎⛏⛑⛓⛔⛩⛪⛰-⛵⛷-⛺⛽✂✅✈-✍✏✒✔✖✝✡✨✳✴❄❇❌❎❓-❕❗❣❤➕-➗➡➰➿⤴⤵⬅-⬇⬛⬜⭐⭕〰〽㊗㊙]|[\uD83C-\uDBFF][\uDC00-\uDFFF]/;
// What may follow one: the emoji presentation selector, a skin tone, a tag
// character (the subdivision flags).
const EMOJI_MODIFIER = '(?:\\uFE0F|\\uD83C[\\uDFFB-\\uDFFF]|\\uDB40[\\uDC20-\\uDC7F])';
const EMOJI_CHAR = `(?:${EMOJI_CHAR_RE.source})`;
// One emoji as twemoji draws it, the unit that is wrapped: a flag (two
// regional indicators), a keycap, or a character with its modifiers and the
// characters zero-width-joined to it. Wrapped one code point at a time, a
// thumbs-up and its skin tone, or a family, came apart into several images,
// and a keycap (#️⃣) was not wrapped at all. (From mirijanristic's fork.)
const EMOJI_RE = new RegExp(
  '\\uD83C[\\uDDE6-\\uDDFF]\\uD83C[\\uDDE6-\\uDDFF]|[#*0-9]\\uFE0F?\\u20E3|' +
  `${EMOJI_CHAR}${EMOJI_MODIFIER}*(?:\\u200D${EMOJI_CHAR}${EMOJI_MODIFIER}*)*`
);
const EMOJI_RE_CAP = new RegExp(`(${EMOJI_RE.source})`, 'g');
const EMOJI_RE_GLOBAL = new RegExp(EMOJI_RE.source, 'g');
// Includes our own sentinels: a title that ships \u200B/\u200C verbatim could
// otherwise forge an "already wrapped" region that emoji-font.js then treats
// as its own output. Stripping first also makes processEmojiString idempotent.
const CLEAN_TEXT_RE = /[\u200B\u200C\u2060\uFEFF]/g;
// Single-scan gate for "does this string need any emoji work at all" - most
// YouTube titles are plain text and reject here. Every emoji holds an emoji
// character or the keycap mark.
// The class and the surrogate pair of EMOJI_CHAR_RE, then the rest: built
// from its source, so the alternatives cannot be one class.
// eslint-disable-next-line regexp/prefer-character-class
const NEEDS_TEXT_WORK_RE = new RegExp(EMOJI_CHAR_RE.source + '|\\u20E3|[\\u200B\\u200C\\u2060\\uFEFF]');
// A sentinel to strip or an emoji to wrap, in one scan (wrapAttributedContent).
const ATTRIBUTED_WORK_RE = new RegExp(`[\\u200B\\u200C\\u2060\\uFEFF]|(${EMOJI_RE.source})`, 'g');
// An emoji or a sentinel written as a JSON escape (😀): the code
// points of EMOJI_CHAR_RE and CLEAN_TEXT_RE and the keycap mark (U+00A9,
// U+00AE, U+2000 to U+32FF, the surrogates, U+FEFF), loosely. An escaped
// ASCII character (& in a URL) does not match.
const ESCAPED_EMOJI_RE = /\\u(?:00[aA][9eE]|2[0-9a-fA-F]{3}|3[0-2][0-9a-fA-F]{2}|[dD][89abAB][0-9a-fA-F]{2}|[fF][eE][fF][fF])/;

// Asked of a whole response before NEEDS_TEXT_WORK_RE, a quarter of its time:
// (c), (R) and all from U+2000 on, but for the dashes, quotes, bullet and
// ellipsis that most responses hold.
const MAYBE_EMOJI_RE = /[\u00A9\u00AE\u2000-\u2012\u2015-\u2017\u201A\u201B\u201E-\u2021\u2023-\u2025\u2027-\uFFFF]/;

/**
 * Whether the JSON text can hold anything the emoji walk would change: one
 * native scan of the text, so the walk over every item of a response (the
 * most expensive pass on webOS 3 and 4) is skipped for the ones without.
 */
function mayNeedEmojiWork(text) {
  return (MAYBE_EMOJI_RE.test(text) && NEEDS_TEXT_WORK_RE.test(text)) ||
    (text.indexOf('\\u') !== -1 && ESCAPED_EMOJI_RE.test(text));
}

// A trackingParams value is an opaque token without quotes or escapes; one
// with a backslash in it is not matched and stays as sent. The leading quote
// keeps clickTrackingParams out of it: stripping that breaks clicking endcards.
// A key inside a string value cannot match: its quotes are escaped there.
const TRACKING_PARAMS_KEY = '"trackingParams"';
const TRACKING_PARAMS_RE = /"trackingParams"\s*:\s*"[^"\\]*"/g;
const TRACKING_PARAMS_EMPTY = '"trackingParams":""';

// Each Subscriptions channel tab arrives as a small tvSurfaceContentRenderer
// placeholder (a reload continuation and its trackingParams), and the
// tvSurfaceContentContinuation that later fills it carries the same
// trackingParams: that is how the TV matches the answer to its tab. Blanked,
// every tab shares '', so an answer arriving after the focus moved on lands in
// the focused tab, which keeps the wrong channel's videos until a restart.
// These two keep their own value; whatever is nested in them is blanked as
// before. (anilkusaksiz's fix, NicholasBly/youtube-webos PR #196, fork watch
// #51.)
const KEEP_TRACKING_HINT = '"tvSurfaceContent';
const KEEP_TRACKING_RE = /"tvSurfaceContent(Renderer|Continuation)"\s*:\s*\{/g;
// A JSON string (escapes included) or a bracket, so the scan below counts
// depth with native regex steps instead of a loop over every character.
const JSON_TOKEN_RE = /"[^"\\]*(?:\\.[^"\\]*)*"|[[\]{}]/g;
// A placeholder is a handful of tokens. The page's own tvSurfaceContentRenderer
// holds the whole page and is no placeholder, so the scan gives up on it
// after these instead of walking a home screen on every browse response.
const PLACEHOLDER_TOKENS = 64;

/**
 * Where the "trackingParams" key of the object whose body starts at `from`
 * sits, at that object's own level (not in what it holds), or -1: also when
 * it is not found within `maxTokens` tokens.
 */
function ownTrackingParamsAt(text, from, maxTokens) {
  JSON_TOKEN_RE.lastIndex = from;
  let depth = 1;
  let left = maxTokens;
  let m;
  while (left-- > 0 && (m = JSON_TOKEN_RE.exec(text)) !== null) {
    const tok = m[0];
    if (tok.length > 1) {
      if (depth === 1 && tok === TRACKING_PARAMS_KEY) return m.index;
    } else if (tok === '{' || tok === '[') {
      depth++;
    } else if (--depth === 0) {
      return -1;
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
    // The continuation fills one tab, so it is scanned whole.
    const maxTokens = m[1] === 'Renderer' ? PLACEHOLDER_TOKENS : Infinity;
    const at = ownTrackingParamsAt(text, KEEP_TRACKING_RE.lastIndex, maxTokens);
    if (at !== -1) (keep || (keep = {}))[at] = true;
  }
  return keep;
}

/**
 * The JSON text with every string trackingParams blanked, at any depth: one
 * native pass over the text before the parse, where the walk of the parsed
 * tree stopped at depth 15 and cost more than the parse itself on a browse
 * response. The same string comes back when the key does not occur. (From
 * mirijanristic's fork.) The Subscriptions tab keys above are kept.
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
// The filters that need a setting on; the rows ahead, the left menu and the
// preview fix run before them.
let anyResponseFilterEnabled = false;
// The filters the fallback walk of an unrecognized response serves: all but
// the player-format ones (dropUpscaled, maxVideoLines) and the live chat's,
// which act on the player's and the watch page's response only.
let fallbackFiltersEnabled = false;
let cfgEmojiFixEffective = false;

// Singleton passed to the filters, refreshed by recomputeFilterFlags() rather
// than re-allocated on every JSON.parse.
const cfgFlags = {
  enableAdBlock: false,
  enableTrackingBlock: false,
  removeGlobalShorts: false,
  removeLiveVideos: false,
  removeUpcomingVideos: false,
  removeMembersOnly: false,
  // BADGE_* bits of the three above, so an item's badges are read once.
  badgeMask: 0,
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
  maxAgeDays: 0,
  // Search, Uploaded: from SEARCH_TOO_OLD.
  searchTooOldDays: 0,
  hideDuplicates: false,
  blockedChannels: null,
  blockedKeywords: null,
  forceOriginalAudio: false,
  // Skip AI-Upscaled Qualities, Max Video Quality (filterVideoFormats).
  dropUpscaled: false,
  maxVideoLines: 0,
  // The per-tile rewrites of the items that stay (decorateItem).
  decorateItems: false,
  extendLongPress: false,
  // DeArrow's titles and thumbnails (dearrow/), after the filters.
  deArrow: false,
  // Hide Left Menu Entries (sidebar.js): an entry hidden, or none learnt yet.
  sidebar: false,
  // Open Playing Previews Without Reloading (fixPreviewCommands).
  continuePreviews: false,
  // Previews on Playlist Rows off: the rows' preview commands go.
  dropPlaylistPreviews: true,
  // Previews Open the Video off: the timer goes. The seamless flag goes then,
  // and with Force Max Quality on too (fixPreviewCommands).
  stopAutoOpen: true,
  stopSeamless: true,
  // Keep the Focused Row's Size: the rows' enlarge effect goes (fixPreviewCommands).
  keepRowSize: false
};

// Set per response by filterResponse(): the pages that list videos because
// they were watched keep them (keepsWatchedVideos).
let hideWatchedHere = false;
// Set per response too: the playlist the video under the player plays from,
// whose row the filters leave whole (processSectionListOptimized).
let playlistHere = null;
// Also per response: the age and repeat filters leave those pages and search
// alone.
let listsFilterHere = false;
// And per response: the first list of the Subscriptions page is still to come (leadShelfOf).
let leadShelfHere = false;
// And per response: the channel whose own page it is of, if any. Blocked Channels leaves that one's videos there.
let ownChannelHere;
// And per response: whether its videos are a playlist's own, on its page (in both its layouts) or in
// its row under the player. Blocked Channels leaves those.
let inPlaylistHere = false;
// And per response: its row of live games is to go (isLiveGamesShelf).
let liveGamesHere = false;
// The repeats are counted within one answer, on Home and its topics over every
// part the page comes in: its further rows are answers of their own, also when
// YouTube shows it again from its own store (webOS 26, 2026-12-22). Another page
// can hold more than one list (Subscriptions one for each channel, a video the
// playlist it plays from), and a part does not say whose it is.
const HOME_PAGES = /^FE(?:topics|what_to_watch)/;
// Page -> its videos and parts, each with the number of the answer that brought it.
const seenOn = new Map();
let seenVideos = new Map(); // those before this answer, and its own
let answerNo = 0;
const firstItems = new WeakSet(); // the items that showed a video first
// Per response as well: the results of a search sent with an upload date.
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

// cfgFlags with the legacy emoji fix off: what the filters get for a response
// whose text holds nothing the fix would change (hookedParse).
const cfgFlagsNoEmoji = Object.assign({}, cfgFlags);
// Every filter off and only the legacy emoji fix left: for the responses the
// Shorts player must get unfiltered, whose text still needs its emoji wrapped.
const cfgFlagsEmojiOnly = Object.assign({}, cfgFlags);

function recomputeFilterFlags() {
  cfgEmojiFixEffective = !!cfgSnapshot[CONFIG_KEYS.EMOJI_FIX] && cachedWebOSVersion <= 4;

  const adBlock = !!cfgSnapshot[CONFIG_KEYS.ADBLOCK];
  cfgFlags.enableAdBlock = adBlock;
  // Tracking Block, the Shorts, Live, Top live games and Most relevant filters
  // and the guest-prompt filter are Ad Blocking's own: the panel greys them out
  // while Ad Blocking is off, so they must genuinely do nothing then.
  cfgFlags.enableTrackingBlock = adBlock && !!cfgSnapshot[CONFIG_KEYS.TRACKING];
  cfgFlags.removeGlobalShorts = adBlock && !!cfgSnapshot[CONFIG_KEYS.SHORTS];
  cfgFlags.removeLiveVideos = adBlock && !!cfgSnapshot[CONFIG_KEYS.LIVE];
  cfgFlags.removeUpcomingVideos = adBlock && !!cfgSnapshot[CONFIG_KEYS.UPCOMING];
  cfgFlags.removeMembersOnly = adBlock && !!cfgSnapshot[CONFIG_KEYS.MEMBERS];
  cfgFlags.removeAiVideos = adBlock && cfgSnapshot[CONFIG_KEYS.AI] === 'remove';
  cfgFlags.badgeMask = (cfgFlags.removeLiveVideos ? BADGE_LIVE : 0) |
    (cfgFlags.removeUpcomingVideos ? BADGE_UPCOMING : 0) |
    (cfgFlags.removeMembersOnly ? BADGE_MEMBERS : 0);
  cfgFlags.removeTopLiveGames = adBlock && !!cfgSnapshot[CONFIG_KEYS.LIVE_GAMES];
  cfgFlags.removeMixes = adBlock && !!cfgSnapshot[CONFIG_KEYS.MIXES];
  cfgFlags.removeMostRelevant = adBlock && !!cfgSnapshot[CONFIG_KEYS.MOST_RELEVANT];
  cfgFlags.hideRecommended = adBlock && !!cfgSnapshot[CONFIG_KEYS.RECOMMENDED];
  // Independent switches on the same hook.
  cfgFlags.enableLegacyEmojiFix = cfgEmojiFixEffective;
  cfgFlags.hideEndcards = !!cfgSnapshot[CONFIG_KEYS.ENDCARDS];
  cfgFlags.hidePromoButtons = !!cfgSnapshot[CONFIG_KEYS.PROMO_BUTTONS];
  cfgFlags.hideLiveChat = !!cfgSnapshot[CONFIG_KEYS.LIVE_CHAT];
  cfgFlags.upgradeThumbnails = (cfgSnapshot[CONFIG_KEYS.THUMBNAILS] || 'off') !== 'off';
  cfgFlags.removeYouThere = !!cfgSnapshot[CONFIG_KEYS.NAG_SCREENS];
  // Translated as well: only the translated subtitles, never YouTube's own
  // first. Not without a language to translate to: that would leave none.
  // Off. Translated is subtitle-translate.js's: it gives the opened video
  // its own default track.
  cfgFlags.disableAutoCaptions = cfgSnapshot[CONFIG_KEYS.AUTO_CAPTIONS] === 'off';
  cfgFlags.forceOriginalAudio = !!cfgSnapshot[CONFIG_KEYS.ORIGINAL_AUDIO];
  cfgFlags.dropUpscaled = !!cfgSnapshot[CONFIG_KEYS.UPSCALED];
  // Force Max Quality's Up to: the formats above it go (Off and Max: none).
  cfgFlags.maxVideoLines = forceQualityLines(cfgSnapshot[CONFIG_KEYS.FORCE_QUALITY]);
  // The feed filters are Ad Blocking's, like the other item filters.
  cfgFlags.hideWatched = adBlock && !!cfgSnapshot[CONFIG_KEYS.HIDE_WATCHED];
  cfgFlags.minLengthSeconds = adBlock ? (Number(cfgSnapshot[CONFIG_KEYS.MIN_LENGTH]) || 0) * 60 : 0;
  cfgFlags.maxAgeDays = adBlock ? Number(cfgSnapshot[CONFIG_KEYS.MAX_AGE]) || 0 : 0;
  // The search's own setting, not Ad Blocking's.
  cfgFlags.searchTooOldDays = SEARCH_TOO_OLD.get(cfgSnapshot[CONFIG_KEYS.SEARCH_DATE]) || 0;
  cfgFlags.hideDuplicates = adBlock && !!cfgSnapshot[CONFIG_KEYS.DUPLICATES];
  const channels = adBlock ? lowerCasedList(cfgSnapshot[CONFIG_KEYS.BLOCKED_CHANNELS]) : [];
  const keywords = adBlock ? lowerCasedList(cfgSnapshot[CONFIG_KEYS.BLOCKED_KEYWORDS]) : [];
  cfgFlags.blockedChannels = channels.length ? channels : null;
  cfgFlags.blockedKeywords = keywords.length ? keywords : null;
  cfgFlags.feedFilters = !!(cfgFlags.hideWatched || cfgFlags.minLengthSeconds ||
    cfgFlags.blockedChannels || cfgFlags.blockedKeywords || cfgFlags.maxAgeDays || cfgFlags.hideDuplicates);
  cfgFlags.extendLongPress = !!cfgSnapshot[CONFIG_KEYS.LONG_PRESS];
  // Show Original Titles works through DeArrow's tile code, with DeArrow off too.
  cfgFlags.deArrow = !!cfgSnapshot[CONFIG_KEYS.DEARROW] || !!cfgSnapshot[CONFIG_KEYS.ORIGINAL_TITLES];
  cfgFlags.decorateItems = cfgFlags.extendLongPress;
  // A UI setting, not a filter: on with Ad Blocking off too.
  cfgFlags.sidebar = sidebarHookRequired();
  cfgFlags.continuePreviews = !!cfgSnapshot[CONFIG_KEYS.PREVIEW_HANDOVER];
  cfgFlags.dropPlaylistPreviews = !cfgSnapshot[CONFIG_KEYS.PLAYLIST_PREVIEWS];
  cfgFlags.stopAutoOpen = !cfgSnapshot[CONFIG_KEYS.PREVIEW_AUTO_OPEN];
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

  Object.assign(cfgFlagsNoEmoji, cfgFlags);
  cfgFlagsNoEmoji.enableLegacyEmojiFix = false;
  for (const k in cfgFlagsEmojiOnly) cfgFlagsEmojiOnly[k] = false;
  cfgFlagsEmojiOnly.badgeMask = 0;
  cfgFlagsEmojiOnly.minLengthSeconds = 0;
  cfgFlagsEmojiOnly.maxAgeDays = 0;
  cfgFlagsEmojiOnly.searchTooOldDays = 0;
  cfgFlagsEmojiOnly.maxVideoLines = 0;
  cfgFlagsEmojiOnly.blockedChannels = null;
  cfgFlagsEmojiOnly.blockedKeywords = null;
  cfgFlagsEmojiOnly.enableLegacyEmojiFix = cfgFlags.enableLegacyEmojiFix;
}

recomputeFilterFlags();
for (const k of Object.values(CONFIG_KEYS)) {
  configAddChangeListener(k, recomputeFilterFlags);
}

// The flags that change only a video, the player or the left menu.
const NOT_FOR_LISTS = ['enableTrackingBlock', 'hideEndcards', 'hidePromoButtons', 'hideLiveChat', 'removeYouThere', 'disableAutoCaptions',
  'forceOriginalAudio', 'dropUpscaled', 'maxVideoLines', 'sidebar'];

/** What the settings make of a page that lists videos, as text: another one, and the pages YouTube keeps are out of date. */
export function listSettings() {
  return JSON.stringify(cfgFlags, (key, value) => (NOT_FOR_LISTS.indexOf(key) === -1 ? value : undefined)) +
    [CONFIG_KEYS.THUMBNAILS, CONFIG_KEYS.SEARCH_DATE, 'searchDuration', 'searchType', 'searchFeature'].map((key) => cfgSnapshot[key]);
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

// Idempotent by construction: the sentinels are stripped first, then re-wrapped
// from the cleaned text. That also stops a title shipping \u200B/\u200C verbatim
// from forging an "already wrapped" region.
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
 * An attributed string's `content` wrapped, and the offsets of its runs
 * (UTF-16 units of `content`) moved with the characters they name: a run
 * starting at an emoji starts at its opening sentinel, one ending with it
 * ends after the closing one. Without this a mention, link or timestamp after
 * an emoji pointed two characters early per emoji. (From mirijanristic's fork.)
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

// Non-recursive: the emoji/text fields of a single node, in place.
// walkAndProcess guarantees obj is a non-null object.
function processTextFieldsInPlace(obj) {
  // Set when the runs array below came from simpleText in this same call;
  // re-splitting it would be work for an identical result.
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
    // Lazily allocated: a runs array only needs rebuilding if a run actually
    // splits, which is rare.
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

// Depth-limited walk doing the emoji text processing. trackingParams go in
// the text, before the parse (stripTrackingParams).
function walkAndProcess(obj, maxDepth, currentDepth = 0) {
  if (!obj || typeof obj !== 'object' || currentDepth > maxDepth) return;

  processTextFieldsInPlace(obj);

  const nextDepth = currentDepth + 1;

  if (Array.isArray(obj)) {
    for (let i = 0, len = obj.length; i < len; i++) {
      const v = obj[i];
      if (v && typeof v === 'object') walkAndProcess(v, maxDepth, nextDepth);
    }
  } else {
    // for-in, not Object.keys(): identical visited set for JSON.parse output,
    // without allocating an array at every node of the response tree.
    for (const k in obj) {
      const v = obj[k];
      // A list of pictures holds addresses and sizes only.
      if (v && typeof v === 'object' && k !== 'thumbnails') walkAndProcess(v, maxDepth, nextDepth);
    }
  }
}

// Per-item entry point for the filter functions.
function findAndProcessText(obj, maxDepth = 20) {
  walkAndProcess(obj, maxDepth);
}

const telemetryFetchHandler = (evt) => {
  const { url } = evt.detail;
  // .pathname avoids the .href getter rebuilding the whole URL string, and all
  // BLOCKED_TELEMETRY_PATHS are path-only.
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
      // The path alone, as the fetch side tests it: a blocked path named in a
      // query parameter (a redirect or a next= URL) must not block the request.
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

// Four functions on purpose. hookedParse runs on every JSON.parse the app
// makes and holds only the cheap guards; the try/catch sits alone in
// filterSafely, since the engine of webOS 3 (V8 3.28) does not optimise a
// function that contains one; filterResponse is the work itself. (From
// mirijanristic's fork.)

function hookedParse(text, reviver) {
  // Guards ordered cheapest-first. YouTube parses thousands of small blobs
  // (localStorage reads, config, per-tile metadata) and none of them can be a
  // filterable response, so those calls must cost as close to nothing as
  // possible on top of the native parse. The limit is this low because answers
  // come without indents (player-animation.js): the one that says a video
  // cannot play is only a few hundred characters long.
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
 * The Queue row, first under the player in a watch-next response, after the
 * filters (Hide Recommended Videos leaves it), whatever is on.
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
 * Filters an InnerTube response that was parsed before the hook was in place,
 * in place, as if it had come through JSON.parse (early-browse.js). Only the
 * trackingParams blanking is left out: that is done on the text, before the
 * parse. Returns whether the response was filtered.
 */
export function filterParsedResponse(data) {
  if (!isHooked || !data || typeof data !== 'object') return false;
  if (data.responseContext === undefined && data.continuationContents === undefined) return false;
  if (data.botguardData) return false;
  // Its text is gone. Making it again takes several times what the checks on it
  // save, and that while the page starts: they take null for "can be".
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
  }
  const responseType = detectResponseType(data);
  // Before the Shorts guard below: a browse response parsed while a Short
  // plays still wants its rows ahead. Always on: the same rows, asked for sooner.
  raiseRowsAhead(data, responseType);
  // The left menu, whatever else is on.
  if (cfgFlags.sidebar) applySidebar(data);
  // One native search of the text per switch that wants the walk: only a
  // response with previews, or with rows that grow, has these. A playlist page is walked whatever its
  // preview commands hold.
  if ((cfgFlags.stopSeamless && canHold(text, AUTOTRANSITION_KEY)) ||
    (cfgFlags.stopAutoOpen && canHold(text, INLINE_PLAYBACK_KEY)) ||
    (cfgFlags.dropPlaylistPreviews && canHold(text, PLAYLIST_LIST_KEY)) ||
    (cfgFlags.keepRowSize && canHold(text, ENLARGE_KEY)) ||
    (cfgFlags.continuePreviews && (text === null || BLOCK_ADOPTION_RE.test(text))))
    fixPreviewCommands(data, cfgFlags);
  // Audio-Only Mode streaming the sound alone, whatever else is on.
  if (streamsAudioOnly()) makeAudioOnly(data);
  if (!anyResponseFilterEnabled) return;

  // The legacy emoji fix walks every item it filters; a text without an
  // emoji in it is filtered with the fix left out (one native scan of the
  // text instead). (From mirijanristic's fork.)
  const flags = cfgFlags.enableLegacyEmojiFix && text !== null && !mayNeedEmojiWork(text) ? cfgFlagsNoEmoji : cfgFlags;
  hideWatchedHere = flags.hideWatched && !keepsWatchedVideos(data);
  listsFilterHere = (flags.maxAgeDays || flags.hideDuplicates) && responseType !== 'SEARCH' &&
    !isSearchPage() && !keepsWatchedVideos(data);
  playlistHere = playingPlaylistId(data);
  leadShelfHere = flags.removeMostRelevant && !!data.contents && namedPage(data) === 'FEsubscriptions';
  // Whatever is blocked: a channel can be blocked later, on its page.
  ownChannelHere = pageChannel(data);
  inPlaylistHere = namedPage(data).indexOf('VL') === 0;
  // A long playlist's row comes in parts (seen as a guest, 2026-12-28): 20 videos
  // around the one playing, the others as the viewer goes along it.
  if (playlistHere !== null && playsFrom(data.continuationContents?.horizontalListContinuation?.items, playlistHere)) leavePlaylistWhole();
  liveGamesHere = flags.removeTopLiveGames && LIVE_GAMES_PAGES.test(namedPage(data));
  // A part that names a page is a late one of the page before the search.
  searchDateHere = flags.searchTooOldDays && isSearchFiltered() &&
    (responseType === 'SEARCH' || (responseType === 'CONTINUATION' && isSearchPage() && !namedPage(data)));
  if (flags.hideDuplicates && listsFilterHere) countRepeatsIn(data, text);

  if (isShortsPage() && responseType && IGNORE_ON_SHORTS.has(responseType)) {
    // The Shorts player gets these unfiltered. A dubbed Short still plays in
    // the language of its own where that is asked for.
    if (flags.forceOriginalAudio && responseType === 'PLAYER') {
      keepOriginalAudio(data);
      keepOriginalAudio(data.playerResponse);
    }
    // Their titles, comments and descriptions still need the emoji wrapped on
    // webOS 3 and 4, or they render as boxes there (NicholasBly/youtube-webos#74).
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
    // The guide arrives in its own small response, which matches no content
    // schema and can be under the fallback's size threshold - so without this
    // it was never looked at. removeBlockedNavEntries() early-returns when the
    // settings are off, and its search is depth-bounded.
    removeBlockedNavEntries(data, flags.removeGlobalShorts, flags.removeLiveVideos);
  }

  // Thumbnail rewriting runs after filtering, so shelves and ad slots that
  // were just removed are never rewritten, and it reuses the responseType
  // already resolved above instead of detecting the shape a second time.
  if (cfgFlags.upgradeThumbnails) upgradeResponseThumbnails(data, responseType);
  // After the thumbnail upgrade, so a DeArrow thumbnail is the one that sticks;
  // and after the filters, so only the tiles that stay are looked up.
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
  // Only a page has tabs, and the left menu comes in an answer of its own: of no
  // type (filterResponse), or an ACTION should it bring actions, as any can. The
  // search would go through all others for nothing.
  if (responseType === 'BROWSE_TABS' || responseType === 'HOME_BROWSE' || responseType === 'ACTION') {
    removeBlockedNavEntries(data, config.removeGlobalShorts, config.removeLiveVideos);
  }
  const schema = SCHEMA_REGISTRY.paths[responseType];
  switch (responseType) {
    case 'SHORTS_SEQUENCE':
      // Not gated on Ad Blocking: filterItemsOptimized checks each of its
      // settings itself, and the emoji fix needs these entries too.
      if (schema?.listPath) {
        const entries = getByPath(data, schema.listPath);
        if (Array.isArray(entries)) {
          const oldLen = entries.length;
          // The player goes on to a Short it has, and asks for more after
          // that: where all of them would go, the first stays.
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
          decoratePlaylistRows(columns?.rightColumn?.playlistVideoListRenderer, config);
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
        // Only the watch page's answer has one, and videos beside the player: a
        // player answer is searched for neither.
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
      // The videos beside and under the player go through the item filters
      // and rewrites too: every filter shouldDropItem() applies, each on its
      // own (AI Videos: Remove, Remove Shorts and the Live / Upcoming /
      // Members-only badges were missing, so they did nothing there unless a
      // feed filter was on as well).
      if (responseType === 'NEXT' && (config.enableAdBlock || config.feedFilters || config.decorateItems ||
        config.removeAiVideos || config.removeGlobalShorts || config.removeMixes || config.badgeMask)) {
        let pivotContents = getByPath(data, schema?.pivotPath);
        if (!pivotContents) {
          pivotContents = findObjects(data, ['pivot'], 8).pivot?.sectionListRenderer?.contents;
          if (DEBUG && pivotContents) debugLog(`${responseType}: Found pivot via fallback search`);
        }
        if (Array.isArray(pivotContents)) processSectionListOptimized(pivotContents, config, `${responseType} (Pivot)`);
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
      break;
  }

  // A response is typed by its main content, but can carry a continuation or
  // received actions beside it (a browse or watch-next page with its first
  // continuation inlined); those get their filters too, or their ads and
  // Shorts got through.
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
  // The whole continuation is walked for emoji at the end, once, so the
  // filters below skip their own per-item walk.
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
  // YouTube takes a part with no item for the end of its row and asks for no
  // more (build of 2026-12). One the filters emptied gets an item of YouTube's
  // own that draws nothing and takes no focus: the row then asks for the next
  // part, three times running at most.
  if (had && !row.items.length && row.continuations?.some((c) => c?.nextContinuationData)) {
    row.items.push({ counterfactualRenderer: {} });
    if (searchRow) rows[0] = searchRow;
  }
  decoratePlaylistRows(data.continuationContents?.playlistVideoListContinuation, config);
  if (walksAfter && data.continuationContents) findAndProcessText(data.continuationContents, 20);
}

function decoratePlaylistRows(list, config) {
  if (!config.decorateItems || !Array.isArray(list?.contents)) return;
  for (let i = 0; i < list.contents.length; i++) decorateItem(list.contents[i], config);
}

// The received actions and the received endpoints: a body can carry both, and
// only the first of the two used to be looked at.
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
 * Remove blocked entries (Shorts, Live) from the left-hand guide.
 *
 * Identified by endpoint first - browseId FEshorts / a reelWatchEndpoint for Shorts,
 * or FEtopics_live for Live - and only then by title text.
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
 * Does this item carry one of the wanted badges (BADGE_* bits): a live stream,
 * an upcoming stream or premiere, a members-only video?
 *
 * The live badge lives at, from an item in a shelf's item list:
 *   lockupViewModel.contentImage.thumbnailViewModel
 *     .overlays[].thumbnailBottomOverlayViewModel
 *     .badges[].thumbnailBadgeViewModel.badgeStyle
 *
 * Both arrays are searched rather than indexed at [0]: a thumbnail carries
 * several overlays (duration, progress, badges) and their order is not
 * guaranteed, so hardcoding the first entry would miss the badge whenever
 * anything else is attached to the thumbnail.
 *
 * The older tileRenderer shape is kept as a fallback so this keeps working if
 * the viewModel schema is swapped out again: its time-status overlay says
 * LIVE or UPCOMING, and its metadata lines carry the badges (members only,
 * upcoming) as metadataBadgeRenderer styles. Only the style enums are read,
 * never the badge text, so this works in every language, and a video without
 * one of them is never touched.
 */
function hasWantedBadge(item, want) {
  if (!want || !item) return false;

  const lockup = item.lockupViewModel;
  if (lockup) {
    const overlays = lockup.contentImage?.thumbnailViewModel?.overlays;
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
 * Whether an item (a tile, a lockup, a nudge) goes under the flags: the one
 * rule for items in a shelf, in a grid or continuation, and bare in a section
 * list. Before it was shared, a bare Shorts tile or live lockup in search
 * results was only checked for ad renderers and got through.
 */
function shouldDropItem(item, config) {
  if (!item || typeof item !== 'object') return false;
  if (config.enableAdBlock && (hasAdRenderer(item) || isReelAd(item))) return true;
  if (config.removeGlobalShorts && (isShortsItem(item) || isShortsPageTile(item))) return true;
  if (config.removeMixes && isMixItem(item)) return true;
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
  // On a page it kept, YouTube asks for some parts again. What such a part
  // brought before is not on the page now, and would all go as seen.
  const part = 'part ' + items.map((item) => extractAiVideoId(item)).join();
  const again = seenVideos.get(part);
  if (again) seenVideos.forEach((no, key) => { if (no === again) seenVideos.delete(key); });
  seenVideos.set(part, answerNo);
}

/**
 * Hide Repeated Videos: whether a video already showed on this page, in
 * another item. The same item asked twice is not a repeat.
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
  if (!text) return false;
  const lower = text.toLowerCase();
  for (let i = 0; i < needles.length; i++) {
    if (lower.indexOf(needles[i]) !== -1) return true;
  }
  return false;
}

/**
 * Hide Watched Videos, Hide Videos Shorter Than, Blocked Channels and Hide
 * Videos Whose Title Contains (feed-filters.js reads the fields). A field the
 * item does not have never drops it.
 */
function dropsByFeedFilters(item, config) {
  if (config.blockedKeywords && containsAny(shownTitle(item), config.blockedKeywords)) return true;
  if (config.blockedChannels && !inPlaylistHere) {
    const channel = (itemChannel(item, isShortsItem(item)) || '').toLowerCase();
    if (channel && config.blockedChannels.indexOf(channel) !== -1 && !isSameChannel(ownChannelHere, channel, itemHandle(item))) return true;
  }
  if (config.minLengthSeconds) {
    const seconds = itemDurationSeconds(item);
    if (seconds !== null && seconds < config.minLengthSeconds) return true;
  }
  if (config.maxAgeDays && listsFilterHere) {
    const days = itemAgeDays(item);
    // "1 year ago" is shown up to 2 years: it counts as a year old.
    if (days !== null && days >= config.maxAgeDays) return true;
  }
  return !!(config.hideWatched && hideWatchedHere && itemWatchedPercent(item) >= WATCHED_PERCENT);
}

/** The rewrites of an item that stays: its long-press menu. */
function decorateItem(item, config) {
  if (!item || typeof item !== 'object') return;
  if (item.clusterShelfRenderer) decorateClusterShelf(item.clusterShelfRenderer, config);
  else if (config.extendLongPress) extendLongPressMenu(item, inPlaylistHere);
}

/**
 * A search result's row of a channel's videos (a cluster shelf) holds its
 * videos twice, by cluster and as plain contents; each copy gets the rewrites.
 * ponytail: rewrites only. The feed filters do not drop videos from it: an
 * emptied cluster is not known to go away cleanly.
 */
function decorateClusterShelf(shelf, config) {
  const lists = [];
  if (Array.isArray(shelf.clusters)) {
    for (let i = 0; i < shelf.clusters.length; i++) lists.push(shelf.clusters[i]?.clusterRenderer?.items);
  }
  if (Array.isArray(shelf.contents)) {
    for (let i = 0; i < shelf.contents.length; i++) lists.push(shelf.contents[i]?.contents);
  }
  for (let i = 0; i < lists.length; i++) {
    if (!Array.isArray(lists[i])) continue;
    for (let j = 0; j < lists[i].length; j++) decorateItem(lists[i][j], config);
  }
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
 * The row of the playlist being played is the playlist: the age, repeat, watched
 * and channel filters leave it whole, as the playlist's own page does (the others
 * still apply). A Mix is YouTube's own pick: a blocked channel goes from its row.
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
 * Hide Recommended Videos Under the Player (NicholasBly/youtube-webos#207):
 * the rows under a playing video go. The row of the playlist the video plays
 * from stays, as does autoplay (its own part of the response). Rows are
 * dropped, never emptied (an empty shelf is drawn as grey tiles forever), with
 * the continuation that would load more of them; with no row left the whole
 * section goes.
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
 * The row of live games on Home and Gaming, whatever its language: every tile
 * is one. A game's own page has a row of its maker's other games. That page is
 * left alone, and most of those games nobody streams.
 */
function isLiveGamesShelf(shelf) {
  const items = shelf.content?.horizontalListRenderer?.items;
  return Array.isArray(items) && items.length > 0 && items.every(isLiveGame);
}

/** Whether a whole shelf goes: the Shorts shelf by type or title, the live games by their tiles, the titled shelves. */
function shouldDropShelf(shelf, config) {
  const { removeGlobalShorts, removeTopLiveGames, removeMostRelevant } = config;
  if (removeGlobalShorts && shelf.tvhtml5ShelfRendererType === YT_CONSTANTS.SHELF_TYPE_SHORTS) return true;
  if (!removeGlobalShorts && !removeTopLiveGames && !removeMostRelevant) return false;
  if (liveGamesHere && isLiveGamesShelf(shelf)) return true;
  const title = getShelfTitleOptimized(shelf);
  if (removeGlobalShorts && title === UI_STRINGS.SHORTS_TITLE) return true;
  if (!title || (!removeTopLiveGames && !removeMostRelevant)) return false;
  // Once per shelf, and only with one of the two filters on.
  const key = title.toLowerCase();
  return (removeTopLiveGames && SHELF_TITLES.TOP_LIVE_GAMES.has(key)) ||
    (removeMostRelevant && SHELF_TITLES.MOST_RELEVANT.has(key));
}

// Counts carried through one section's item lists: the items they had and the
// items left once filtered. Reused across calls rather than allocated per shelf.
const listTally = { had: 0, left: 0 };

/**
 * Filters every item list of a section in place and returns how many lists it
 * had: a shelf's horizontal list, grid and expanded list
 * (expandedShelfContentsRenderer, never filtered before), or the grid or
 * horizontal list a section list carries bare (search results). The emoji
 * walk is left to the caller, which walks the whole section.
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
  // With nothing to check and no emoji to wrap the pass would walk every
  // shelf only to keep everything.
  if (!enableLegacyEmojiFix && !anyItemCheck(config)) return;
  const initialCount = contents.length;
  let writeIdx = 0;
  const leadShelf = leadShelfHere ? leadShelfOf(contents) : null;
  leadShelfHere = false;

  // Hide Repeated Videos: the playlist's row stays whole, but its videos are
  // on the page first, wherever the row sits, so a recommendation of one of
  // them is the repeat.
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
      if (shelf === leadShelf || shouldDropShelf(shelf, config)) keepItem = false;
      // A shelf we emptied has to go with its items. Left in place it still
      // has a title and a content box, so the app renders the header plus a
      // <ytlr-ghost-surface> of skeleton tiles and waits forever for content
      // that was already removed - the "Live now" row of grey boxes.
      // Only a shelf the filter emptied: one whose content uses some other
      // renderer was never filtered here, and one that arrived with an empty
      // list (filled later by its own continuation) was not emptied here.
      else if (filterSectionItemLists(item, config) > 0 && listTally.had > 0 && listTally.left === 0) {
        keepItem = false;
        if (DEBUG) debugLog(`${contextName ? contextName + ': ' : ''}Dropped emptied shelf "${getShelfTitleOptimized(shelf)}"`);
      }
      listsFilterHere = listsFilter;
      hideWatchedHere = hideWatched;
      inPlaylistHere = inPlaylist;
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

// Whether any per-item or per-shelf check or rewrite is on at all. Every
// check but the search's upload date counts only with Ad Blocking on
// (recomputeFilterFlags); the rewrites have switches of their own.
function anyItemCheck(config) {
  return config.enableAdBlock || config.decorateItems || config.searchTooOldDays;
}

// skipEmoji: set when the caller is about to run its own findAndProcessText
// over an ancestor of these items. Without it every tile in a shelf was walked
// twice - once here and once again as part of the shelf's own walk - which on a
// 150 KB browse response meant ~10k redundant node visits per parse.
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

// YOUCHAT is the Ask button. All three seen in YouTube's TV responses (2026-12-15).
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
 * Live chat, Hidden: a live stream's page as YouTube sends it for one whose
 * owner has the chat off, with neither the chat nor its button. YouTube then
 * does not ask for the messages, which it does every few seconds otherwise.
 */
function removeLiveChat(data) {
  const page = data.contents.singleColumnWatchNextResults;
  if (page.conversationBar?.liveChatRenderer) {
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
 * "Are you still watching?": the player and watch-next responses carry it as a
 * youThereRenderer in their messages, and the app pauses the video to show it
 * after a while without key presses. Without the message it never asks.
 * (From MickLesk's fork; webosbrew/youtube-webos#86, #250.)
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
 * The "Includes paid promotion" banner over the start of a video, which YouTube
 * takes from the player's answer or from the overlay in the watch page's. The
 * shopping and merch QR codes are timelyActionRenderers, removed with the overlay
 * above. (From MickLesk's fork; webosbrew/youtube-webos#340.)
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
 * Subtitles that start on by themselves: the player response names a default
 * track and an initial state per audio track. Without the default and with the
 * state set to off, a video starts without subtitles; turning them on by hand
 * still works. Used by Subtitles When a Video Starts: Off (Translated sets its
 * own default in subtitle-translate.js).
 * (From MickLesk's fork; webosbrew/youtube-webos#57.)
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
 * The audio track Prefer Original Audio over Dubbed leaves to play, by the rule
 * keepOriginalAudio below follows: the one the xtags call original, else the
 * one marked audioIsDefault. Null when no format names its track (one sound).
 * Also right on formats keepOriginalAudio has already filtered.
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
 * Prefer Original Audio over Dubbed: a video with dubbed tracks (uploaded or
 * auto-dubbed) lists the formats of every track in adaptiveFormats, each with
 * its audioTrack. Only the original track's are kept, so the player has
 * nothing else to pick. The original is the track the xtags call original;
 * where no format says, the one marked audioIsDefault. With neither, or with a
 * single track, nothing changes. (From MickLesk's fork.)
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
 * Whether a format is one of YouTube's AI-upscaled ("Super resolution")
 * renditions: its xtags, a base64url protobuf of key/value pairs, hold the
 * pair sr=1 (field 1 "sr", field 2 "1"). VacuumTube compares the whole string
 * (CgcKAnNyEgEx); the pair is looked for instead, so other tags beside it do
 * not hide it.
 */
const SUPER_RESOLUTION_PAIR = '\n\x02sr\x12\x011';
function isUpscaledFormat(format) {
  return typeof format.xtags === 'string' && decodeBase64Url(format.xtags).indexOf(SUPER_RESOLUTION_PAIR) !== -1;
}

/**
 * A video format's size in lines, or 0: the number in YouTube's own label for
 * it ("1080p60", a 360° video's "2160s"), which need not be a side of the
 * picture: an upright 608x1080 is 480p. One without a label goes by its size: a
 * landscape one by its 16:9 height (a 21:9 2560x1072 is 1440p, a 4:3 1440x1080
 * is 1080p), a vertical one by its short side (1080x1920 and 1080x2400 are
 * 1080p). A label or size of another shape counts as not known (0), not an error
 * that would stop the response's other filters.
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
 * Skip AI-Upscaled Qualities and Max Video Quality, on a player response's
 * adaptiveFormats: the video formats YouTube upscaled with AI, and those above
 * the chosen number of lines, are dropped, so neither the adaptive stream nor
 * Force Max Quality (which asks for the best level left) can pick them. Audio
 * formats are left alone. A video with nothing the TV can play left after a
 * step keeps its formats for that step: a picture the setting did not want
 * beats no picture. Both on, the limit wins: when the only formats that fit
 * it are upscaled ones, they stay (and the bigger native ones go); with none
 * that fits, the upscaled ones go as before.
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
 * Whether the TV can play a format, by MSE's own probe (as the player asks it,
 * so narrowed by Force Video Codec too). No probe to ask: assumed yes; a probe
 * that throws: no, so the formats are kept.
 */
function canPlayFormat(format) {
  const ms = typeof window !== 'undefined' ? window.MediaSource : null;
  if (!ms || typeof ms.isTypeSupported !== 'function') return true;
  try { return !!ms.isTypeSupported(format.mimeType); }
  catch { return false; }
}

// A step drops its formats only when one the TV can play is left: an AV1
// format kept on a TV without AV1 is no picture either. `fits`: which of
// the formats left count as that one (all of them by default). True when it
// dropped any.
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

// Previews Open the Video, off by default. Each preview's command
// (startInlinePlaybackCommand) carries autotransitionDelayMs, 39000 on a webOS
// 25 TV: that long after the tile is focused YouTube opens the video, and
// forceSeamlessAutotransition lets the preview carry on as it. Off, the delay
// becomes -1, YouTube's own "no timer", and the preview fades out and stops at
// its durationMs (40 s). On, the timer stays; with Force Max Quality on the
// seamless flag still goes. A preview carried on keeps its quality, as Force
// Max Quality leaves it alone (video-quality.js), and YouTube raises it only
// about 25 s in (NicholasBly#236). Without the flag YouTube's code takes the
// TV's blockAdoption as it is (a snapshot of 2026-11-14: Orb returns
// blockAdoption unless the open is the timer's and the flag is set), so the
// timer opens the video by loading it again, which Force Max Quality forces.
// Not with Open Playing Previews Without Reloading on: blockAdoption is
// cleared then, and the preview is carried on all the same.
// On a webOS 26 TV (2026-12-06) 4 of 5 opens without the flag loaded the
// video again and played 2160p within 13 s; 2 of 2 with it carried the
// preview on at its 1080p or 1440p.
// Without the flag YouTube also fades the preview out over the last 6 s before
// its durationMs (0.7 times the volume every 0.5 s), which ends after the
// timer: the sound dropped from 0.45 to 0.07 in the last 5 s before the open
// and came back with the video (webOS 26 TV, 2026-12-10; NicholasBly#220). The
// fade takes fadeoutDurationMs when the command has one, so 1 ms leaves one
// step at the very end, after the open; a preview that is not opened stops
// there without the fade.
// Searched by name through the whole response: where it sits is not in any
// schema here.
//
// Open Playing Previews Without Reloading. YouTube can hand a tile preview
// that is playing over to the watch page: the same playback carries on, full
// screen ("adoption"). It does so only where the preview's data does not say
// blockAdoption, and the server says it to TVs, so OK on a playing preview
// stops it and loads the video again. The flag is cleared wherever the
// response has it, however deep, but in a long-press menu: where it sits is
// not in any schema here.
// (From Zucchiniii's fork, fork watch #139.)
//
// Previews on Playlist Rows, off by default. A playlist page (Watch Later and
// every other VL... list) gets a preview command on each of its rows too. On
// a webOS 25 TV the app does not put the player on the row there: it plays
// full screen behind the page, unseen, while the row's time counts down
// (heard, with Video Previews With sound). A webOS 26 TV shows it
// (NicholasBly#220, #226). Off, the rows' preview command is dropped, and
// their focus command with it when that was all it held (as on a webOS 25
// TV, 2026-11-19).
const AUTOTRANSITION_KEY = '"autotransitionDelayMs"';
// Previews Open the Video, off: a button's focus preview (a channel page's
// header, its focused Play button) opens its video 8 s in, whatever the
// command says: YouTube's button renderer gives its preview a fixed 8000 ms
// (ytlr-button-renderer, uz: 8E3, webOS 26 TV, 2026-12-06), and the command
// has no autotransitionDelayMs. Off, such a button gets no preview; pressed,
// it does what it did.
const INLINE_PLAYBACK_KEY = '"startInlinePlaybackCommand"';
// playlistVideoListRenderer and playlistVideoListContinuation.
const PLAYLIST_LIST_KEY = '"playlistVideoList';
// Keep the Focused Row's Size, on: YouTube draws the focused row of Home bigger
// (720x405 tiles instead of 528x297 at 1080p) when the row's shelf asks for it,
// in tvhtml5Style.effects.enlarge (webOS 26 TV, 2026-12-09).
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

function fixPreviewCommands(data, flags) {
  // A flat stack, [obj, depth, obj, depth, ...]. An object still comes before
  // what is in it, so a command dropped from a renderer is not gone through.
  const stack = [data, 0];
  while (stack.length) {
    const depth = stack.pop();
    const obj = stack.pop();
    const playlist = flags.dropPlaylistPreviews && (obj.playlistVideoListRenderer || obj.playlistVideoListContinuation);
    if (playlist && Array.isArray(playlist.contents)) {
      for (const row of playlist.contents) dropFocusPreview(row && row.tileRenderer);
    }
    if (flags.stopAutoOpen && obj.buttonRenderer) dropFocusPreview(obj.buttonRenderer);
    if (flags.continuePreviews && obj.blockAdoption === true) obj.blockAdoption = false;
    if (flags.keepRowSize && obj.tvhtml5Style?.effects?.enlarge) obj.tvhtml5Style.effects.enlarge = false;
    if (obj.autotransitionDelayMs !== undefined) {
      if (flags.stopAutoOpen) obj.autotransitionDelayMs = -1;
      if (flags.stopSeamless && obj.forceSeamlessAutotransition) {
        obj.forceSeamlessAutotransition = false;
        if (!flags.stopAutoOpen && obj.autotransitionDelayMs > 0) obj.fadeoutDurationMs = 1;
      }
    }
    if (depth >= PREVIEW_MAX_DEPTH) continue;
    // for...in on a list is several times slower in new engines.
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        if (obj[i] && typeof obj[i] === 'object') stack.push(obj[i], depth + 1);
      }
      continue;
    }
    for (const k in obj) {
      const val = obj[k];
      // A long-press menu (a tile's, a lockup's) holds no preview, and the menus
      // of a search's answer hold nearly half of its objects.
      if (val && typeof val === 'object' && k !== 'onLongPressCommand' && k !== 'onLongPress') stack.push(val, depth + 1);
    }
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
      // The first value that is there is kept, and counted once: a null is
      // passed over, so it neither ends the search early nor hides a real
      // value met further down (a flat guide `items` after an `items: null`).
      // Own properties only: a list's inherited entries() is no `entries`.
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
 * good: besides the filters it keeps tile previews from opening by
 * themselves (fixPreviewCommands), whose switches are off by default, and
 * every setting it reads is looked up on each response (cfgFlags).
 */
function initAdblock() {
  if (DEBUG) console.info('[AdBlock] Initializing hybrid hook (Debug Mode: ' + DEBUG + ')');

  isHooked = true;
  origParse = JSON.parse;
  // Assigned directly rather than wrapped in a forwarding closure: that
  // wrapper added a call frame to every JSON.parse in the app.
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
