import { configAddChangeListener, configRead, configWrite, otherKeys, outsideActions, shortcutActions } from './config.js';
import './ui.css';
import './auto-login.js';
import './return-dislike.js';
import { initVideoQuality } from './video-quality.js';
import { initLogoStyle } from './logo-style.js';
import { initMathLetters } from './math-letters.js';
import { initPlaybackSpeed, stepSpeed, resetSpeed, toggleSpeed, toggleFixedSpeed, moveReload } from './playback-speed.js';
import { toggleChannelWhitelist, titleTrayChannel } from './sponsorblock-extras.js';
import { formatTime } from './sponsorblock-labels.js';
import { toggleAudioOnly } from './audio-only.js';
import { sendKey, isPointerOk, REMOTE_KEYS, COLOR_CODE_MAP, isWatchPage, isShortsPage, isSearchPage, SELECTORS, getVideo, SYNTHETIC_KEY_FLAG, isSyntheticKeyEcho, isAutoplayOn, isGuestMode, isLiveStream, openVideoId, rendererChapterStarts, rendererChapters } from './utils.js';
import { initTrackingBlock, destroyTrackingBlock, isChatHidden, listSettings } from './adblock.js';
import { dropKeptPages } from './page-store.js';
import logoOrangeUrl from './icons/logo-orange.png';
import logoBlueUrl from './icons/logo-blue.png';
import logoRedUrl from './icons/logo-red.png';
import logoDarkUrl from './icons/logo-dark.png';
import { pickTrack, currentTarget, listedCode } from './subtitle-translate.js';
import { originalInstead } from './translated-tracks.js';
import { noteCaptionsPicked } from './speed/player-state.js';
import { showNotification, setNotificationOled, setNotificationTheme } from './notifications.js';
import { addFocusedToQueue, openFocusedLongPressMenu } from './long-press-menu.js';
import { createSettingsPanel } from './settings-panel.js';
import { clearQueue, nextFromQueue, playNextInQueue, playQueued, queuedVideos } from './video-queue.js';
import { setStop, stopsAtEnd, toggleRepeat, toggleStop } from './repeat-video.js';
import { onWebClientRefused } from './web-client.js';
import { ResolveCommandRegistry } from './app_api/index';
import { closeSearchOverVideo } from './search-over-video.js';
import { backToVideo, openPage } from './open-page.js';
import { continueVideo } from './continue-video.js';
import { countPress, lastPressAt } from './viewer-presses.js';

// YouTube puts every element that scrolls back to its top (a capture "scroll"
// listener on window), which pinned the settings pages there: the remote moved
// the focus below the panel's edge and the page never followed. Registered
// at load, this stops the event before YouTube's sees the panel's own
// scrolling, or a list's (Show chapters, Show the queue), when it comes first.
const OWN_SCROLLERS = '.foxtended-ui-container, .foxtended-dialog-backdrop, .foxtended-chapter-list';
window.addEventListener('scroll', (evt) => {
  const target = evt.target;
  if (target instanceof Element && target.closest(OWN_SCROLLERS)) evt.stopImmediatePropagation();
}, true);
// YouTube's listener can be registered first (a fresh install's first start),
// and then it runs before ours. So its reset is dropped too: a write to an own
// scroller's scrollTop or scrollLeft while that scroller's own scroll event is
// being dispatched. The panel scrolls from key and wheel handlers, never there.
// Chrome before 43 keeps these on each element, not on the prototype: there
// only the listener above holds.
['scrollTop', 'scrollLeft'].forEach((prop) => {
  const desc = Object.getOwnPropertyDescriptor(Element.prototype, prop);
  if (!desc || !desc.set || !desc.configurable) return;
  Object.defineProperty(Element.prototype, prop, {
    configurable: true,
    enumerable: desc.enumerable,
    get: desc.get,
    set(value) {
      const evt = window.event;
      if (evt && evt.type === 'scroll' && evt.target === this && this.closest(OWN_SCROLLERS)) return;
      desc.set.call(this, value);
    }
  });
});

// The Magic Remote wheel over the settings rolls their list. YouTube turns each
// notch into an Up or Down key (a wheel listener on document), so the event
// ends here, on window, before YouTube's.
window.addEventListener('wheel', (evt) => {
  const target = evt.target;
  if (!(target instanceof Element) || !target.closest('.foxtended-ui-container')) return;
  evt.stopImmediatePropagation();
  if (optionsPanel) optionsPanel.roll(evt);
}, true);

let lastSafeFocus = null;
let panelReturnFocus = null;
let oledKeepAliveTimer = null;
// The black screen, while it is on.
let blackScreen = null;

let lastShortcutTime = 0;
let lastShortcutKey = -1;
// The code it came with, and whether that key came up again since.
let lastShortcutCode = 0;
let lastShortcutReleased = false;
let shortcutDebounceTime = 100;
// Burst actions opt out of the debounce so seeks can be repeated quickly, but
// they still have to swallow the duplicate one physical press produces: the
// colour buttons emit two codes that both map to the same name (red 403/166,
// green 404/172, yellow 405/170, blue 406/167/191) in the same tick. No remote
// repeats inside 50ms; a held seek key's repeats go through, so holding it
// keeps seeking.
const BURST_DUPLICATE_MS = 50;
// Where two quick taps mean two. A switch, or Skip, tapped again on a TV that does
// not answer is meant once: twice would undo it, or go on to the highlight.
const STEP_ACTIONS = ['seek_15_fwd', 'seek_15_back', 'chapter_skip', 'chapter_skip_prev', 'speed_up', 'speed_down', 'sleep_timer'];

// Seek Burst Variables
let seekAccumulator = 0;
let pendingSeekOffset = 0;
let seekResetTimer = null;
let seekApplyTimer = null;
// Where the last of these jumps went: a video still on its way there says so.
let seekedTo = NaN;
// When the last jump of the run of presses was made, and when SponsorBlock first
// skipped on from one of them; 0 before that.
let seekedAt = 0;
let skippedOnAt = 0;
// How long a jump waits for another seek to land, and for a video that opens.
const SEEK_WAIT_MS = 5000;
const OPENING_WAIT_MS = 25000;
// How long the viewer takes to see where SponsorBlock took the video: presses
// closer behind it belong to those before it.
const SEEN_MS = 500;
let activeSeekNotification = null;

let activePlayPauseNotification = null;
// The message of Repeat Video and Stop after this video, only one of which is
// on: updated, or shown again, by the next press of either.
let endNotification = null;
let playPauseNotificationTimer = null;

// Lazy load variable
let optionsPanel = null;
// The Magic Remote settings button (see showPointerButton). Declared up here
// because applyTheme() runs at load, before that section.
let pointerButton = null;
let optionsPanelVisible = false;
// What the pages with videos were made for as the settings opened (page-store.js).
let listSettingsBefore = '';
let panelInitBlock = false;

const shortcutCache = {};
// What each colour key does when it is held, 'none' for nothing.
const holdCache = {};
// ...and outside a video, 'same' for what it does in one.
const outsideCache = {};
// Define keys including colors. One of these has to open the settings: otherKeys may not reach the app.
const shortcutKeys = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'red', 'green', 'yellow', 'blue'];

const cachedSelectors = {
  comments: null,
  description: null,
  save: null
};

// Candidate lists hoisted to module scope so they aren't rebuilt per keypress.
const COMMENT_SELECTORS = [
  'yt-button-container[aria-label="Comments"]',
  'yt-icon.qHxFAf.ieYpu.nGYLgf',
  'yt-icon.qHxFAf.ieYpu.wFZPnb',
  'ytlr-button-renderer[idomkey="item-1"] ytlr-button',
  '[idomkey="TRANSPORT_CONTROLS_BUTTON_TYPE_COMMENTS"] ytlr-button',
  'ytlr-redux-connect-ytlr-like-button-renderer + ytlr-button-renderer ytlr-button',
  'ytlr-button-renderer[idomkey="1"] yt-button-container'
];
const SAVE_SELECTORS = [
  'yt-button-container[aria-label="Save"]',
  'yt-icon.p9sZp'
];
const DESCRIPTION_FALLBACK_SELECTOR = 'ytlr-button-renderer yt-formatted-string.XGffTd.OqGroe';

// "Try the cached selector, else walk the candidate list, else cache the
// winner" — was hand-rolled three times with subtly different fallback
// behaviour. If a cached selector stops matching we now always fall through to
// the full walk instead of returning null.
function resolveCached(cacheKey, selectors) {
  const cached = cachedSelectors[cacheKey];
  if (cached) {
    const hit = document.querySelector(cached);
    if (hit) return hit;
  }
  for (let i = 0; i < selectors.length; i++) {
    const el = document.querySelector(selectors[i]);
    if (el) {
      cachedSelectors[cacheKey] = selectors[i];
      return el;
    }
  }
  return null;
}

// A player button found by what it does (its icon or the panel it opens), not
// by its label or class: those change with the UI language and YouTube's
// builds. On webOS 25 in Hungarian the comments button is "Megjegyzések" with a
// new icon class, so no selector above matched it.
const panelTargetOf = (d) => d.command && d.command.changeEngagementPanelVisibilityAction && d.command.changeEngagementPanelVisibilityAction.targetId;
const iconTypeOf = (d) => (d.icon && d.icon.iconType) || '';
const isCommentsButton = (d) => iconTypeOf(d) === 'COMMENT' || panelTargetOf(d) === 'comment-item-section';
const isDescriptionButton = (d) => panelTargetOf(d) === 'video-description-ep-identifier';
const isSaveButton = (d) => iconTypeOf(d).indexOf('BOOKMARK') === 0;

function findPlayerButton(match) {
  const renderers = document.querySelectorAll('ytlr-player-actions-container ytlr-button-renderer');
  for (let i = 0; i < renderers.length; i++) {
    const inst = renderers[i].__instance;
    const data = inst && inst.props && inst.props.data;
    if (data && match(data)) return renderers[i].querySelector('yt-button-container, ytlr-button');
  }
  return null;
}

window.addEventListener('foxtended-page-update', (e) => {
  if (e.detail.isWatch) {
    cachedSelectors.comments = null;
    cachedSelectors.description = null;
    cachedSelectors.save = null;
  }
});

const ACTION_SCOPES = {
  config_menu: 'GLOBAL',
  oled_toggle: 'GLOBAL',
  sleep_timer: 'GLOBAL',
  refresh_page: 'NON_VIDEO',
  chapter_skip: 'VIDEO',
  chapter_skip_prev: 'VIDEO',
  chapter_list: 'VIDEO',
  seek_15_fwd: 'VIDEO',
  seek_15_back: 'VIDEO',
  play_pause: 'VIDEO',
  toggle_subs: 'VIDEO',
  toggle_comments: 'VIDEO',
  toggle_description: 'VIDEO',
  save_to_playlist: 'VIDEO',
  sb_skip_prev: 'VIDEO',
  sb_manual_skip: 'VIDEO',
  audio_only: 'VIDEO',
  video_zoom: 'VIDEO',
  repeat_video: 'VIDEO',
  stop_after_video: 'VIDEO',
  jump_to_live: 'VIDEO',
  next_video: 'VIDEO',
  toggle_stats: 'VIDEO',
  speed_up: 'VIDEO',
  speed_down: 'VIDEO',
  speed_reset: 'VIDEO',
  speed_toggle: 'VIDEO',
  speed_1_25: 'VIDEO',
  speed_1_5: 'VIDEO',
  speed_1_75: 'VIDEO',
  speed_2: 'VIDEO',
  like_video: 'VIDEO',
  sb_whitelist_channel: 'VIDEO',
  // From any page: the queue is filled on Home, and can be started there.
  queue_add: 'GLOBAL',
  queue_list: 'GLOBAL',
  queue_next: 'GLOBAL',
  queue_clear: 'GLOBAL',
  // Tiles are on the browse pages and below the player too.
  long_press_menu: 'GLOBAL',
  open_subscriptions: 'GLOBAL',
  open_history: 'GLOBAL',
  open_watch_later: 'GLOBAL',
  continue_video: 'GLOBAL'
};

function updateShortcutCache(key) {
  shortcutCache[key] = configRead(`shortcut_key_${key}`);
}

// Initialize cache and listeners
shortcutKeys.concat(Object.keys(otherKeys)).forEach(key => {
  updateShortcutCache(key);
  configAddChangeListener(`shortcut_key_${key}`, () => updateShortcutCache(key));
});
for (const color of ['red', 'green', 'yellow', 'blue']) {
  for (const [cache, row] of [[holdCache, 'hold'], [outsideCache, 'outside']]) {
    const update = () => { cache[color] = configRead(`shortcut_${row}_${color}`); };
    update();
    configAddChangeListener(`shortcut_${row}_${color}`, update);
  }
}

const isVideoPage = () => isWatchPage() || isShortsPage();
/** Most actions are for the player. An unknown one counts as such. */
const needsVideo = (action) => (ACTION_SCOPES[action] || 'VIDEO') === 'VIDEO';
/** Whether the page shown can run this action. */
const canRunHere = (action) => !needsVideo(action) || isVideoPage();

// The choices for outside a video (config.js).
for (const action of Object.keys(shortcutActions)) {
  if (action === 'none' || !needsVideo(action)) outsideActions[action] = shortcutActions[action];
}

/** What one press of a key does outside a video. */
const pressOutside = (name) => (!outsideCache[name] || outsideCache[name] === 'same' ? shortcutCache[name] : outsideCache[name]);
/** What one press of a key does on the page shown. */
const pressHere = (name) => (isVideoPage() ? shortcutCache[name] : pressOutside(name));

// --- Helpers ---
// Element#matches / Element#closest polyfills now live in polyfills.js,
// imported via utils.js so every module gets them regardless of import order.

const simulateBack = () => { sendKey(REMOTE_KEYS.BACK); };

// Engagement panel detection. The two renderers are alternative shells YouTube
// uses depending on the panel type (comments/description vs. title-header
// panels); we query both and return whichever exists. Centralized here because
// the same chain was inlined in three shortcut handlers.
const ENGAGEMENT_PANEL_SELECTOR =
  'ytlr-engagement-panel-section-list-renderer, ytlr-engagement-panel-title-header-renderer';
const getEngagementPanel = () => document.querySelector(ENGAGEMENT_PANEL_SELECTOR);
const isEngagementPanelVisible = () => {
  const panel = getEngagementPanel();
  return !!(panel && window.getComputedStyle(panel).display !== 'none');
};

const ARROW_KEY_CODE = {
  [REMOTE_KEYS.LEFT.code]: 'left',
  [REMOTE_KEYS.UP.code]: 'up',
  [REMOTE_KEYS.RIGHT.code]: 'right',
  [REMOTE_KEYS.DOWN.code]: 'down'
};

// Built from REMOTE_KEYS in utils.js — one source of truth for color codes
// and their per-remote alternates.
const getKeyColor = (charCode) => COLOR_CODE_MAP.get(charCode) || null;
/** A key by its name: the codes of one colour are one key, a digit is the digit, any other its code. */
const keyOf = (code) => getKeyColor(code) || (code >= 48 && code <= 57 ? String(code - 48) : code);

// --- DOM Utility Functions ---

const createElement = (tag, props = {}, ...children) => {
  const el = document.createElement(tag);

  for (const [key, val] of Object.entries(props)) {
    if (key === 'style' && typeof val === 'object') {
      for (const [styleKey, styleVal] of Object.entries(val)) {
        el.style[styleKey] = styleVal;
      }
    }
    else if (key === 'events' && typeof val === 'object') {
      for (const [evt, handler] of Object.entries(val)) {
        el.addEventListener(evt, handler);
      }
    }
    else if (key === 'text') el.textContent = val;
    else el[key] = val;
  }

  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
};

// --- Settings screen ---

// The channel of the video being watched, as the player names it, or ''.
// webOS 25 leaves the player's author empty, so the first item of the
// title tray's metadata line (the channel) is the fallback.
function currentVideoChannel() {
  if (!isWatchPage()) return '';
  const player = document.getElementById(SELECTORS.PLAYER_ID);
  let author = '';
  try {
    const data = player && typeof player.getVideoData === 'function' ? player.getVideoData() : null;
    if (data && typeof data.author === 'string') author = data.author.trim();
  } catch { /* the tray below */ }
  return author || titleTrayChannel();
}

/** Ends the OLED blackout, if it is on. */
function endOledBlackout() {
  if (!blackScreen) return;
  blackScreen.remove();
  blackScreen = null;
  document.documentElement.classList.remove('foxtended-oled-blackout');
  if (oledKeepAliveTimer) { clearInterval(oledKeepAliveTimer); oledKeepAliveTimer = null; }
}

function blackScreenOff() {
  endOledBlackout();
  showNotification('Black screen off');
}

// Left on, the app would come back black: with Quick Start+ it keeps running
// while the TV is off, or behind another app. LG's voice search only blurs it.
document.addEventListener('visibilitychange', () => { if (document.hidden) endOledBlackout(); });

function showOptionsPanel(visible) {
  if (panelInitBlock) {
    return;
  }
  if (visible === undefined || visible === null) visible = true;

  // With per-account settings, the account selector still has the previous
  // account's settings loaded: a change there would land in that account's,
  // not in the one chosen next. Opened once an account (or guest) is chosen.
  if (visible && !optionsPanelVisible && configRead('perAccountSettings') &&
    document.body && document.body.classList.contains(SELECTORS.ACCOUNT_SELECTOR)) {
    showNotification('Choose an account first: settings are kept per account');
    return;
  }

  if (visible && !optionsPanelVisible) {
    panelReturnFocus = document.activeElement;
    // Left open, it would take the settings' arrows, OK and Back.
    closeList();
    // The blackout sits above the panel, which would open unseen.
    endOledBlackout();

    // Lazy Initialization
    if (!optionsPanel) {
      panelInitBlock = true;
      setTimeout(() => { panelInitBlock = false; }, 500);
      optionsPanel = createSettingsPanel({
        // Its own X and Back work at once; the half second is for the key that opened it.
        close: () => { panelInitBlock = false; showOptionsPanel(false); },
        videoChannel: currentVideoChannel,
        logo: () => LOGO_URLS[currentLogoVariant()],
        // The first coloured one, also when a number opens them too.
        menuKey: () => {
          const colours = { red: '#e5383b', green: '#2fae4e', yellow: '#f5c518', blue: '#2f6fe0' };
          return colours[shortcutKeys.find((k) => colours[k] && (shortcutCache[k] === 'config_menu' || outsideCache[k] === 'config_menu'))] || '';
        }
      });
      document.body.appendChild(optionsPanel);
    }

    console.info('Showing and focusing options panel!');
    hidePointerButton();
    optionsPanel.show(true);
    lastSafeFocus = optionsPanel;
    optionsPanelVisible = true;
    listSettingsBefore = listSettings();
  } else if (!visible && optionsPanelVisible && optionsPanel) {
    console.info('Hiding options panel!');
    optionsPanel.show(false);
    optionsPanel.blur();
    optionsPanelVisible = false;
    lastSafeFocus = null;
    const returnFocus = panelReturnFocus;
    panelReturnFocus = null;
    // Release the trap before restoring the page's focus. YouTube may have
    // replaced the original tile while the panel was open.
    if (returnFocus && returnFocus.isConnected && !optionsPanel.contains(returnFocus)) {
      returnFocus.focus();
    }
    // Also when that focus() did nothing (the page disabled the element): the
    // hidden panel must not keep the focus.
    if (optionsPanel.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    // A held Back (or whichever key closed the panel) must not go on to
    // YouTube as a page back.
    swallowHeldKey();
    // The binding may have changed while the panel was open: if no key opens
    // it any more, Green does again.
    ensureMenuKey(true);
    if (listSettings() !== listSettingsBefore) {
      dropKeptPages(document.body.classList.contains('WEB_PAGE_TYPE_BROWSE') || isSearchPage());
    }
  }
}

// Trap focus inside options panel when visible
document.addEventListener('focus', (e) => {
  if (!optionsPanelVisible || !optionsPanel) return;
  const target = e.target;
  if (optionsPanel.contains(target)) lastSafeFocus = target;
  else {
    e.stopPropagation();
    e.preventDefault();
    (lastSafeFocus && lastSafeFocus.isConnected ? lastSafeFocus : optionsPanel).focus();
  }
}, true);

window.foxtended_showOptionsPanel = showOptionsPanel;

// --- Video Control Logic ---

// Delayed remote actions belong to one playback context. YouTube reuses the
// <video> across navigation, so neither the element nor its src alone is enough.
let playbackActionGeneration = 0;
let seekContext = null;

function playbackVideoId() {
  try {
    const player = document.getElementById(SELECTORS.PLAYER_ID);
    const data = player && typeof player.getVideoData === 'function' ? player.getVideoData() : null;
    // Anything but a string is unreadable: a fresh object on each call would
    // never compare equal.
    return data && typeof data.video_id === 'string' ? data.video_id : '';
  } catch { return ''; }
}

function capturePlaybackContext(video) {
  const generation = playbackActionGeneration;
  const route = window.location.hash;
  const sourceOf = () => (video.readyState ? video.currentSrc || video.src : '');
  // A video that opens, or loads again, is empty first: its source, still to come, says nothing.
  const src = sourceOf();
  let id = playbackVideoId();
  // An id the player cannot give (now or then) is no change: the route, the
  // element and its source still decide. The first id read is kept, so a
  // later different one is a change even when the capture could not read it.
  const sameId = (now) => {
    if (!now) return true;
    if (!id) id = now;
    return now === id;
  };
  return () => generation === playbackActionGeneration && video.isConnected &&
    (isWatchPage() || isShortsPage()) && getVideo() === video &&
    window.location.hash === route && (!src || !sourceOf() || sourceOf() === src) && sameId(playbackVideoId());
}

function resetPendingSeek() {
  clearTimeout(seekApplyTimer);
  clearTimeout(seekResetTimer);
  seekApplyTimer = seekResetTimer = null;
  seekAccumulator = pendingSeekOffset = seekedAt = skippedOnAt = 0;
  seekContext = null;
  if (activeSeekNotification) activeSeekNotification.remove();
  activeSeekNotification = null;
}

function cancelDelayedPlaybackActions() {
  playbackActionGeneration++;
  resetPendingSeek();
  closeList();
  // A chapter lookup waiting for the old playback lets go: a press on the new
  // one is taken, and may send its own Enter.
  if (chapterLoad.loading) {
    chapterLoad.loading = null;
    chapterLoad.hasForced = false;
  }
}
window.addEventListener('hashchange', cancelDelayedPlaybackActions);
window.addEventListener('foxtended-page-update', cancelDelayedPlaybackActions);

/**
 * The chapters' start times in seconds. The bar renderer's data has them
 * (chapters[].start); the widths of the bar's chapter elements are the
 * fallback: whole pixels, so a few seconds off on a short video, and on a
 * long one the bar draws only some of the chapters (50 of 71 on a 4.7-hour
 * video, read on the TV), which put the skip minutes off.
 */
function chapterStarts(chapterEls, duration) {
  const starts = rendererChapterStarts();
  if (starts.length) return starts;
  const widths = [];
  let total = 0;
  for (let i = 0; i < chapterEls.length; i++) {
    if (chapterEls[i].getAttribute('idomkey')?.startsWith('chapter-')) {
      const width = parseFloat(chapterEls[i].style.width || '0');
      widths.push(width);
      total += width;
    }
  }
  if (!total) return [];
  let at = 0;
  return widths.map((width) => {
    const start = (at / total) * duration;
    at += width;
    return start;
  });
}

/**
 * Skip to Next/Previous Chapter on a video with no chapters of its own: the
 * community's chapters from SponsorBlock (sponsorblock.js communityChapters),
 * with Use Community Chapters on. Their starts and ends are the stops; the
 * chapter's name comes with the notice. False when there are none.
 */
/** The community's chapters (sponsorblock.js communityChapters) with Use Community Chapters on; [] otherwise. */
function communityChapterList() {
  if (!configRead('sbCommunityChapters') || !window.sponsorblock ||
    typeof window.sponsorblock.communityChapters !== 'function') return [];
  return window.sponsorblock.communityChapters();
}

function skipCommunityChapter(video, direction) {
  const chapters = communityChapterList();
  if (!chapters.length) return false;
  const stops = [0];
  for (const chapter of chapters) stops.push(chapter.start, chapter.end);
  const sorted = stops.filter((at, i, all) => at < video.duration && all.indexOf(at) === i).sort((a, b) => a - b);
  const now = video.currentTime;
  let target = -1;
  if (direction === 'next') {
    target = sorted.find((at) => at > now + 1);
    if (target === undefined) target = -1;
  } else {
    let current = 0;
    let previous = 0;
    for (const at of sorted) {
      if (at > now) break;
      previous = current;
      current = at;
    }
    target = now - current > 3 ? current : previous;
  }
  if (target === -1) {
    showNotification(direction === 'next' ? 'No next chapter' : 'Start of video');
    return true;
  }
  video.currentTime = target;
  const chapter = chapters.find((c) => c.start === target);
  const label = direction === 'next' ? 'Next Chapter' : 'Previous Chapter';
  showNotification(chapter && chapter.name ? `${label}: ${chapter.name}` : label);
  return true;
}

// The chapter lookup's state, shared by Skip to Next/Previous Chapter and
// Show Chapters: the Enter that makes the player load its chapter bar is
// sent once per video.
const chapterLoad = { loading: null, hasForced: false, lastBase: null, lastId: null };

/**
 * The video and its chapter bar's elements, for the chapter actions. With no
 * bar on the page yet, the first call for a video sends an Enter (the player's
 * controls load it) and waits for it. Null when there is nothing to do: no
 * video, Shorts, a lookup already waiting, or another playback by its end.
 * `closeForcedControls` puts the controls that Enter opened away again.
 */
async function loadChapters() {
  if (isShortsPage()) return null;
  // A press during the wait below would find no chapters yet.
  if (chapterLoad.loading) return null;
  const video = getVideo();
  if (!video || !video.duration) return null;

  // Another video: another address or source, or another readable id. An id
  // the player cannot give now is no change (the last readable one stays).
  const base = `${window.location.href}|${video.currentSrc || video.src}`;
  const id = playbackVideoId();
  const isCurrent = capturePlaybackContext(video);
  const closeForcedControls = () => {
    setTimeout(() => { if (isCurrent() && !optionsPanelVisible) simulateBack(); }, 250);
  };
  let wasForcedNow = false;

  if (chapterLoad.lastBase !== base || (id && chapterLoad.lastId && id !== chapterLoad.lastId)) {
    chapterLoad.lastBase = base;
    chapterLoad.lastId = id;
    chapterLoad.hasForced = false;
  } else if (id) chapterLoad.lastId = id;

  const getChapterEls = () => {
    const bar = document.querySelector('ytlr-multi-markers-player-bar-renderer [idomkey="progress-bar"]');
    if (!bar) return [];
    // Avoid creating an array copy if possible, but structure might require it.
    // Using bar.children directly in loop below.
    return bar.children;
  };

  let chapterEls = getChapterEls();

  // Hack: Force UI to load chapters if they aren't in DOM
  // Not with a panel open (comments, description), the controls up already or the
  // video over: the Enter would be OK on what has the focus there (Like, Subscribe).
  if (chapterEls.length === 0 && !chapterLoad.hasForced && !isEngagementPanelVisible() && !playerControlsShown(false) && !video.ended) {
    chapterLoad.hasForced = true;
    wasForcedNow = true;
    showNotification('Loading chapters...');
    sendKey(REMOTE_KEYS.ENTER);
    const lookup = {};
    chapterLoad.loading = lookup;
    await new Promise(resolve => setTimeout(resolve, 500));
    // Released by a navigation: a newer lookup may own the state by now.
    if (chapterLoad.loading !== lookup) return null;
    chapterLoad.loading = null;
    // Another playback by now (A -> B -> A included): the Enter loaded nothing
    // for this one, so the next press may send it again.
    if (!isCurrent()) {
      chapterLoad.hasForced = false;
      return null;
    }
    chapterEls = getChapterEls();
  }
  return { video, chapterEls, wasForcedNow, closeForcedControls };
}

async function skipChapter(direction = 'next') {
  const loaded = await loadChapters();
  if (!loaded) return;
  const { video, chapterEls, wasForcedNow, closeForcedControls } = loaded;

  const currentTime = video.currentTime;
  // The renderer's own start times count even with no marker elements mounted.
  const starts = chapterStarts(chapterEls, video.duration);

  // No chapters of its own.
  if (starts.length === 0) {
    if (!skipCommunityChapter(video, direction)) showNotification('No chapters found');
    if (wasForcedNow) closeForcedControls();
    return;
  }

  let targetTime = -1;
  let currentChapterStart = 0;
  let prevChapterStart = 0;

  for (let i = 0; i < starts.length; i++) {
    const startTimestamp = starts[i];

    if (direction === 'next') {
      if (startTimestamp > currentTime + 1) {
        targetTime = startTimestamp;
        break;
      }
    } else if (currentTime >= startTimestamp) {
      // Prev logic
      prevChapterStart = currentChapterStart;
      currentChapterStart = startTimestamp;
    } else {
      // Passed current time
      break;
    }
  }

  // Finalize Previous Target
  if (direction !== 'next') {
    if (currentTime - currentChapterStart > 3) targetTime = currentChapterStart;
    else targetTime = prevChapterStart;
  }

  if (targetTime !== -1 && targetTime < video.duration) {
    video.currentTime = targetTime;
    // Named from the bar's data, as Show Chapters does; none from the widths.
    const chapter = rendererChapters().find((c) => c.start === targetTime);
    const label = direction === 'next' ? 'Next Chapter' : 'Previous Chapter';
    showNotification(chapter && chapter.name ? `${label}: ${chapter.name}` : label);
    if (wasForcedNow) closeForcedControls();
  } else {
    showNotification(direction === 'next' ? 'No next chapter' : 'Start of video');
    if (wasForcedNow) closeForcedControls();
  }
}

// --- The list pop-up: Show chapters, Show the queue ---
// The open list: { box, rows, index, pick, closed }, or null.
let listPopup = null;

function selectListRow(index) {
  const { box, rows } = listPopup;
  if (rows[listPopup.index]) rows[listPopup.index].classList.remove('selected');
  listPopup.index = index;
  const row = rows[index];
  row.classList.add('selected');
  // Scrolled by hand: scrollIntoView takes no options before Chrome 61. From
  // the boxes, not offsetTop: rows are fractions of a pixel high, and whole
  // pixels left every fifth row's bottom a pixel or two out of sight.
  const list = box.querySelector('.foxtended-chapter-rows');
  const listBox = list.getBoundingClientRect();
  const rowBox = row.getBoundingClientRect();
  if (rowBox.top < listBox.top) list.scrollTop -= Math.ceil(listBox.top - rowBox.top);
  else if (rowBox.bottom > listBox.bottom) list.scrollTop += Math.ceil(rowBox.bottom - listBox.bottom);
}

function closeList() {
  if (!listPopup) return;
  const { box, closed } = listPopup;
  listPopup = null;
  box.remove();
  if (closed) closed();
}

function pickListRow(index) {
  const { pick } = listPopup;
  closeList();
  pick(index);
}

/**
 * Opens a list with a row for each of `items` ({ mark, text }), the one at
 * `selected` chosen first. pick(index) runs for the row taken, once the list
 * has closed; closed() whenever it closes. Returns the rows.
 */
function showList({ title, className, items, selected, pick, closed }) {
  const theme = configRead('uiTheme');
  const rows = items.map((item, i) => createElement('div', {
    className: 'foxtended-chapter-row',
    events: { click: () => { if (listPopup) pickListRow(i); } }
  }, createElement('span', { className: 'foxtended-chapter-time', text: item.mark }),
  createElement('span', { className: 'foxtended-chapter-name', text: item.text })));
  const box = createElement('div', {
    className: `foxtended-chapter-list ${className}` +
      (configRead('enableOledCareMode') ? ' oled-care' : '') +
      (theme === 'classic-red' || theme === 'fox' ? ` theme-${theme}` : '')
  }, createElement('div', { className: 'foxtended-chapter-title', text: title }),
  createElement('div', { className: 'foxtended-chapter-rows' }, ...rows));
  document.body.appendChild(box);
  listPopup = { box, rows, index: -1, pick, closed };
  selectListRow(selected);
  return rows;
}

/** Show the queue: its videos, next first; OK plays one. The same key again closes it. */
function showQueueList() {
  swallowHeldKey();
  if (listPopup) { closeList(); return; }
  const videos = queuedVideos();
  if (!videos.length) { showNotification('The queue is empty'); return; }
  showList({
    title: `Queue (${videos.length})`,
    className: 'foxtended-queue-list',
    items: videos.map((video, i) => ({ mark: String(i + 1), text: video.title })),
    selected: 0,
    pick: (index) => playQueued(videos[index].videoId)
  });
}

// --- Show chapters ---
/**
 * What Show Chapters lists: the video's own chapters (named from the bar's
 * data; from the bar's widths, unnamed, when the data has no start times),
 * or with none the community's (Use Community Chapters on). In order.
 */
function chapterListItems(video, chapterEls) {
  const own = rendererChapters();
  if (own.length) return own;
  const starts = chapterStarts(chapterEls, video.duration);
  if (starts.length) return starts.map((start) => ({ start, name: '' }));
  return communityChapterList();
}

/** The chapter playing at `now`: the last one started, unless it has ended (a community chapter's end). -1 for none. */
function currentChapterIndex(items, now) {
  let current = -1;
  for (let i = 0; i < items.length; i++) {
    if (items[i].start > now) break;
    current = typeof items[i].end === 'number' && now >= items[i].end ? -1 : i;
  }
  return current;
}

function openChapterList(video, items) {
  const current = currentChapterIndex(items, video.currentTime);
  // The mark follows the playback while the list is open; the selection stays.
  let marked = -1;
  let rows = [];
  const follow = () => {
    const now = currentChapterIndex(items, video.currentTime);
    if (now === marked) return;
    if (rows[marked]) rows[marked].classList.remove('current');
    if (rows[now]) rows[now].classList.add('current');
    marked = now;
  };
  rows = showList({
    title: 'Chapters',
    className: '',
    items: items.map((item, i) => ({ mark: formatTime(item.start), text: item.name || `Chapter ${i + 1}` })),
    selected: current === -1 ? 0 : current,
    pick: (index) => { if (video.isConnected) video.currentTime = items[index].start; },
    closed: () => video.removeEventListener('timeupdate', follow)
  });
  follow();
  video.addEventListener('timeupdate', follow);
}

/** Show Chapters: opens the list, or closes it when open (the same key again). */
async function showChapterList() {
  // Its key is held back until released, opening or closing (as Back's is):
  // its repeats and its keyup never reach YouTube.
  swallowHeldKey();
  if (listPopup) { closeList(); return; }
  const loaded = await loadChapters();
  if (!loaded) return;
  const { video, chapterEls, wasForcedNow, closeForcedControls } = loaded;
  const items = chapterListItems(video, chapterEls);
  // Its Back is the mod's own: the list lets it through to the player.
  if (wasForcedNow) closeForcedControls();
  if (!items.length) { showNotification('No chapters found'); return; }
  // The settings panel opened during the lookup: it keeps the keys.
  if (optionsPanelVisible) return;
  openChapterList(video, items);
}

/**
 * A list's keys, ahead of YouTube's: Up/Down move, OK takes the selected row,
 * Back closes. Left/Right do nothing (they would seek). The key that closed
 * the list is held back until released, as the settings panel's is. Keys the
 * mod sends itself pass. Other keys go on, a bound one still runs its action.
 */
function handleListKey(evt) {
  if (!listPopup || isSyntheticKey(evt)) return;
  const code = evt.keyCode;
  const k = REMOTE_KEYS;
  const handled = code === k.UP.code || code === k.DOWN.code || code === k.LEFT.code || code === k.RIGHT.code ||
    code === k.ENTER.code || code === k.BACK.code || code === 27;
  if (!handled) return;
  evt.preventDefault();
  evt.stopImmediatePropagation();
  // The pointer's OK is not for the selected row: the click takes the one pressed.
  if (evt.type !== 'keydown' || isPointerOk(evt)) return;
  const last = listPopup.rows.length - 1;
  if (code === k.UP.code) selectListRow(Math.max(0, listPopup.index - 1));
  else if (code === k.DOWN.code) selectListRow(Math.min(last, listPopup.index + 1));
  else if (code === k.ENTER.code) { pickListRow(listPopup.index); swallowHeldKey(); }
  else if (code === k.BACK.code || code === 27) { closeList(); swallowHeldKey(); }
}

/**
 * The Magic Remote's wheel while a list is open: a notch down selects the
 * next row, up the one before. Taken from YouTube and from Scroll Wheel
 * Seeks (registered below, after this), so it never seeks behind the list.
 */
function handleListWheel(evt) {
  if (!listPopup || !evt.deltaY) return;
  evt.preventDefault();
  evt.stopImmediatePropagation();
  const last = listPopup.rows.length - 1;
  selectListRow(Math.max(0, Math.min(last, listPopup.index + (evt.deltaY > 0 ? 1 : -1))));
}
window.addEventListener('wheel', handleListWheel, { passive: false, capture: true });

/** The run of presses is over: the next one jumps at once, and counts from zero. */
function endSeekRun() {
  clearTimeout(seekResetTimer);
  seekResetTimer = null;
  // The jump still waits for another seek: it ends the run once it is made.
  if (seekApplyTimer) return;
  seekAccumulator = seekedAt = skippedOnAt = 0;
  seekContext = null;
}

/** The skip SponsorBlock made since the run's last jump, which led into a segment: { from, to, at }, or null. */
function skipSinceJump() {
  const skip = seekedAt && window.sponsorblock ? window.sponsorblock.standingSkip() : null;
  return skip && skip.at >= seekedAt ? skip : null;
}

/**
 * Where the run of presses counts on from: where the video is, or, skipped on
 * from the run's last jump, where that led. Counted from the segment's end a
 * viewer who goes back never gets to before it, and one who goes on loses what
 * comes after it.
 */
function seekBase(video) {
  const skip = skipSinceJump();
  return skip ? skip.from : video.currentTime;
}

/**
 * Where a video that opens, or loads again, starts: its <video> is empty and
 * says 0 meanwhile. YouTube's player names the place once it has the answer
 * for the video, and says 0 before that. Null when the <video> has a time.
 */
function startingPlace(video) {
  if (video.readyState) return null;
  try { return Number(document.getElementById(SELECTORS.PLAYER_ID).getCurrentTime()) || 0; }
  catch { return null; }
}

/** Has it start at `place` instead. A cued one (Sound only, while paused) waits for Play, which a seek would be. */
function startFrom(place) {
  const player = document.getElementById(SELECTORS.PLAYER_ID);
  if (player.getPlayerState() === 5) player.cueVideoById({ videoId: playbackVideoId(), startSeconds: place });
  else player.seekTo(place, true);
}

/**
 * Where a jump leads, as the seek bar writes it: ' · 12:40'. Nothing for a
 * live stream, or a video whose length, or start, is not known yet. One that
 * loads again goes on from `reloadTo`: until it plays, its own time says
 * something else.
 */
function seekPlace(video, reloadTo) {
  if (reloadTo !== null) return ` · ${formatTime(Math.floor(reloadTo))}`;
  const start = startingPlace(video);
  if (start === null ? !isFinite(video.duration) : !start) return '';
  if (isLiveStream(document.getElementById(SELECTORS.PLAYER_ID), video)) return '';
  const place = start === null ? Math.min(video.duration, seekBase(video) + pendingSeekOffset) : start + pendingSeekOffset;
  return ` · ${formatTime(Math.floor(place))}`;
}

/** Moves the video by what the presses have added up to, unless it is another one by now. */
function applyPendingSeek(video, seekUntil, openUntil) {
  seekApplyTimer = null;
  // Loading again for another speed since the press: it goes on from there once it plays.
  if (pendingSeekOffset !== 0 && moveReload(pendingSeekOffset) !== null) pendingSeekOffset = 0;
  if (pendingSeekOffset === 0) {
    if (!seekResetTimer) endSeekRun();
    return;
  }
  if (!seekContext || !seekContext()) { resetPendingSeek(); return; }
  const start = startingPlace(video);
  // Asked before it has the answer, YouTube's player starts the video at 0:00;
  // from a time set on the empty <video> it starts there, wherever it was left.
  if (start === 0) {
    if (Date.now() >= openUntil) resetPendingSeek();
    else seekApplyTimer = setTimeout(() => applyPendingSeek(video, Date.now() + SEEK_WAIT_MS, openUntil), 100);
    return;
  }
  // YouTube's player does not notice a jump made while a seek of its own is open
  // (to where the video was left, as it starts): 3 s later it goes back there. So
  // the jump waits for that one to land. One of these jumps, or SponsorBlock's on
  // from it, it follows.
  if (video.seeking && video.currentTime !== seekedTo && !skipSinceJump() && Date.now() < seekUntil) {
    seekApplyTimer = setTimeout(() => applyPendingSeek(video, seekUntil, openUntil), 100);
    return;
  }
  // Apply the total calculated seek in one single operation
  if (start === null) {
    video.currentTime = seekBase(video) + pendingSeekOffset;
    seekedTo = video.currentTime;
  } else startFrom(Math.max(0, start + pendingSeekOffset));
  pendingSeekOffset = 0;
  seekedAt = Date.now();
  if (!seekResetTimer) endSeekRun();
}

function performBurstSeek(seconds, video) {
  if (!video) video = getVideo();
  if (!video) return;
  if (seekContext && !seekContext()) resetPendingSeek();
  // Forward after a look at where SponsorBlock took the video: on from there, a run of its own.
  const skip = seconds > 0 && skipSinceJump();
  if (skip) {
    skippedOnAt = skippedOnAt || skip.at;
    if (Date.now() - skippedOnAt > SEEN_MS) endSeekRun();
  }
  const isFirst = !seekContext;
  if (isFirst) seekContext = capturePlaybackContext(video);

  // Reset accumulators if direction changes (e.g. going from +15 to -15)
  if ((seekAccumulator > 0 && seconds < 0) || (seekAccumulator < 0 && seconds > 0)) {
    // Only the toast's running total restarts; the part not applied to
    // the video yet still counts (+5, +5, -5 must move +5, not -5).
    seekAccumulator = 0;
  }

  seekAccumulator += seconds;
  // Add to the queue, don't apply to video yet. One that loads again for
  // another speed has no time to add to: it goes on from there once it plays.
  const reloadTo = moveReload(seconds);
  if (reloadTo === null) pendingSeekOffset += seconds;

  // Reset the "UI Fade Out" timer
  if (seekResetTimer) clearTimeout(seekResetTimer);
  seekResetTimer = setTimeout(endSeekRun, 1200);

  // Update UI immediately (lightweight operation)
  const directionSymbol = seekAccumulator > 0 ? '+' : '';
  const msg = `Skipped ${directionSymbol}${seekAccumulator}s${seekPlace(video, reloadTo)}`;

  // One at a time: also the next run's takes the place of one still on the screen.
  if (activeSeekNotification && activeSeekNotification.isShown()) {
    activeSeekNotification.update(msg);
  } else {
    activeSeekNotification = showNotification(msg);
  }

  // The first press jumps at once. Those that follow are gathered, for 200 ms
  // after the last: rapid presses, or a held key, are then one heavy seek.
  if (seekApplyTimer) clearTimeout(seekApplyTimer);
  const now = Date.now();
  const apply = () => applyPendingSeek(video, now + SEEK_WAIT_MS, now + OPENING_WAIT_MS);
  if (isFirst) apply();
  else seekApplyTimer = setTimeout(apply, 200);
}

// --- Magic Remote scroll-wheel seeking ---
// While the progress bar has focus, each wheel notch seeks: up is forward,
// down is back. Anywhere else the wheel keeps scrolling as before. Ported from
// jesvijonathan's fork, onto the burst-seek path so rapid notches coalesce
// into one seek and one notification.
const SCROLL_SEEK_STEP_S = 10;
// webOS 25 marks the focused bar with zylon-focus only.
const isProgressBarFocused = () => !!document.querySelector('ytlr-progress-bar.ytLrProgressBarFocused, ytlr-progress-bar[focused], ytlr-progress-bar.zylon-focus');

function handleScrollSeek(evt) {
  if (!configRead('enableScrollSeek') || optionsPanelVisible) return;
  if (!isWatchPage() || !evt.deltaY || !isProgressBarFocused()) return;
  const video = getVideo();
  if (!video || !video.duration) return;
  evt.preventDefault();
  evt.stopPropagation();
  countPress();
  performBurstSeek(evt.deltaY > 0 ? -SCROLL_SEEK_STEP_S : SCROLL_SEEK_STEP_S, video);
}

window.addEventListener('wheel', handleScrollSeek, { passive: false, capture: true });

// --- A held key's repeats ---
// Whether the keydown being read is one, and when the page read the one before it.
let keyRepeats = false;
let keyReadAt = 0;
// A held key repeats sooner than this.
const RELEASE_LOST_MS = 1000;

/**
 * Not by evt.repeat alone: Chromium 38 leaves it off one repeat in every 2 s. One
 * that follows another repeat of the same key soon, with no release between, is one.
 */
function noteRepeat(evt) {
  if (isSyntheticKey(evt)) return;
  keyRepeats = evt.repeat || (keyRepeats && keyOf(evt.keyCode) === heldKey && Date.now() - keyReadAt < RELEASE_LOST_MS);
  keyReadAt = Date.now();
}

// --- Black screen: any button only brings the picture back ---
// The Magic Remote's pointer coming and going. No keys, though they are sent as such.
const POINTER_CODES = [1536, 1537];

/** Takes the press away from the app and from YouTube. Before every other key listener of this file. */
function handleBlackScreenKey(evt) {
  // A repeat is of a key pressed before.
  if (!blackScreen || keyRepeats || isSyntheticKey(evt) || POINTER_CODES.includes(evt.keyCode)) return;
  const key = keyOf(evt.keyCode);
  // The press that turned it on: a colour's second code, or a second tap on a busy TV.
  if (isSamePress(key, evt.keyCode, 'oled_toggle', shortcutDebounceTime)) return;
  evt.preventDefault();
  evt.stopImmediatePropagation();
  blackScreenOff();
  // Tapped twice on a busy TV, it does not go black again.
  lastShortcutTime = Date.now();
  lastShortcutKey = key;
  heldKey = key;
  swallowHeldKey();
}

// YouTube makes an OK of the pointer's mousedown, so none of a click goes on to it.
// The focus stays where it is without the mousedown's default.
function handleBlackScreenClick(evt) {
  if (!blackScreen) return;
  evt.preventDefault();
  evt.stopImmediatePropagation();
  if (evt.type === 'click') blackScreenOff();
}

window.addEventListener('keydown', noteRepeat, true);
window.addEventListener('keydown', handleBlackScreenKey, true);
['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((type) => {
  window.addEventListener(type, handleBlackScreenClick, true);
});

// --- Left/Right Seek Step ---
// While the player controls are hidden, Left and Right seek by the chosen step
// instead of YouTube's own, on the burst-seek path, so quick presses add up to
// one seek. With the controls on screen they move along the controls as
// before. (From MickLesk's fork.)
let seekStepKeyCode = null;

// Taken as shown unless the controls are found and neither active nor holding
// the focus: wrongly taking Left and Right from the controls is worse than
// leaving them to YouTube. `notFound` is the answer when they are not found.
function playerControlsShown(notFound = true) {
  const controls = document.querySelector('yt-focus-container[idomkey="controls"]');
  if (!controls) return notFound;
  return controls.classList.contains('zylon-focus') || controls.contains(document.activeElement);
}

function handleSeekStepKey(evt) {
  // A list open: Left and Right are its own (it ignores them), never a seek
  // behind it. This listener runs before the list's, and before the one that
  // swallows what is left of a press.
  const code = evt.keyCode;
  if (isSyntheticKey(evt) || listPopup || keyOf(code) === swallowedKey) return;
  if (code !== REMOTE_KEYS.LEFT.code && code !== REMOTE_KEYS.RIGHT.code) return;
  if (evt.type === 'keyup') {
    // The keyup of a press we seeked with is ours too.
    if (code === seekStepKeyCode) {
      seekStepKeyCode = null;
      evt.preventDefault();
      evt.stopImmediatePropagation();
    }
    return;
  }
  // A press that is not taken below is YouTube's, and so is its keyup: a
  // keyup we never got (the panel opened meanwhile) must not leave the next
  // one of this key swallowed.
  seekStepKeyCode = null;
  const step = Number(configRead('seekStep')) || 0;
  if (!step || optionsPanelVisible || !isWatchPage() || isShortsPage()) return;
  if (isTextBox(document.activeElement) || playerControlsShown() || isEngagementPanelVisible()) return;
  const video = getVideo();
  if (!video || !video.duration) return;
  evt.preventDefault();
  evt.stopImmediatePropagation();
  seekStepKeyCode = code;
  performBurstSeek(code === REMOTE_KEYS.RIGHT.code ? step : -step, video);
}

window.addEventListener('keydown', handleSeekStepKey, true);
window.addEventListener('keyup', handleSeekStepKey, true);

function triggerInternal(element, name) {
  if (!element) return false;
  let success = false;
  try { element.click(); success = true; }
  catch (e) { console.warn(`[Shortcut] Standard click failed for ${name}:`, e); }

  // Try to access internal React/Polymer instance for robust clicking
  const instance = element.__instance;
  if (instance && typeof instance.onSelect === 'function') {
    try {
      const mockEvent = { type: 'click', stopPropagation: () => { }, preventDefault: () => { }, target: element, currentTarget: element, bubbles: true, cancelable: true };
      instance.onSelect(mockEvent);
      success = true;
    } catch (e) { console.warn(`[Shortcut] Internal call failed for ${name}:`, e); }
  }
  return success;
}

// --- Shortcut Helper Functions (Static Logic) ---
// Extracted to prevent object allocation inside handlers

// A name's text: a string, { simpleText } or { runs }, as YouTube gives it
// (subtitle-translate.js's own tracks too); '' when it has none.
function nameText(name) {
  if (typeof name === 'string') return name;
  if (name && typeof name.simpleText === 'string') return name.simpleText;
  if (name && Array.isArray(name.runs)) return name.runs.map((run) => (run && typeof run.text === 'string' ? run.text : '')).join('');
  return '';
}

// The notice for a track switched on: its first name with text, else its
// language code, else no name at all.
function subtitlesOnNotice(track) {
  const names = [track.languageName, track.name, track.trackName, track.languageCode];
  for (let i = 0; i < names.length; i++) {
    const text = nameText(names[i]);
    if (text) return `Subtitles: ON (${text})`;
  }
  return 'Subtitles: ON';
}

// A list entry that can be switched on as it is: a track that names itself
// (a language code or a vss id), not a translation entry (as pickTrack takes
// them). An empty object is what switches the subtitles off.
function usableTrack(track) {
  if (!track || typeof track !== 'object' || Array.isArray(track) || track.translationLanguage) return false;
  const ids = [track.languageCode, track.vssId, track.vss_id];
  return ids.some((id) => typeof id === 'string' && id !== '');
}

// The video's own caption tracks that can be switched on (the player's list
// can lack one, such as the auto-translated copy subtitle-translate.js adds).
function videoCaptionTracks(player) {
  // A player still starting can throw here: no tracks then, and the
  // player's own choice (toggleSubtitlesOn) is still tried.
  let videoData = null;
  try { videoData = typeof player.getVideoData === 'function' ? player.getVideoData() : null; } catch { /* not ready */ }
  return videoData && Array.isArray(videoData.captionTracks) ? videoData.captionTracks.filter(usableTrack) : [];
}

// The tracks to choose from, only those that can be switched on: the
// player's list, else the video's caption tracks (the captions API can answer
// before it has a list, or one with no track in it that can be switched on).
function captionTracks(player, trackList) {
  if (Array.isArray(trackList) && trackList.some(usableTrack)) return trackList.filter(usableTrack);
  return videoCaptionTracks(player);
}

// A track to switch on when the player cannot choose one itself: in the TV's
// language, picked as Subtitles When a Video Starts picks (pickTrack: its own
// words before speech recognition), its region first, then its script, then
// any (zh-TW, zh-Hant, zh); else the video's default; else the first. No
// translation entry in any of the three. The first alone is no choice: the
// list is in alphabetical order (Afrikaans first on a TED talk with many
// translations, measured on the TV).
function pickCaptionTrack(tracks) {
  if (!tracks || !tracks.length) return null;
  const tag = String((typeof navigator !== 'undefined' && navigator.language) || '').toLowerCase();
  const base = tag.split('-')[0];
  const inTvLanguage = tag ? pickTrack(tracks, tag) || pickTrack(tracks, listedCode(tag)) || pickTrack(tracks, base) : null;
  if (inTvLanguage) return inTvLanguage;
  for (let i = 0; i < tracks.length; i++) if (usableTrack(tracks[i]) && (tracks[i].is_default || tracks[i].isDefault)) return tracks[i];
  for (let i = 0; i < tracks.length; i++) if (usableTrack(tracks[i])) return tracks[i];
  return null;
}

// The track in the viewer's subtitle language (Auto-Translate Subtitles), or
// null: the same language and the same pick as Subtitles When a Video Starts
// (currentTarget, pickTrack), so both turn on the same one: its own words,
// else speech recognition, else the auto-translated copy subtitle-translate.js
// adds to a video with no track in that language.
function preferredCaptionTrack(tracks) {
  const lang = currentTarget();
  return lang ? pickTrack(tracks, lang) : null;
}

function toggleSubtitlesLogic(player) {
  let toggledViaApi = false;
  if (player) {
    // Try API first
    if (typeof player.loadModule === 'function') player.loadModule('captions');
    if (typeof player.getOption === 'function' && typeof player.setOption === 'function') {
      try {
        const currentTrack = player.getOption('captions', 'track');
        // The player's own track objects name it vss_id, ours vssId.
        const isOn = (track) => !!track && !!(track.languageCode || track.vssId || track.vss_id);
        if (isOn(currentTrack)) { player.setOption('captions', 'track', {}); showNotification('Subtitles: OFF'); toggledViaApi = true; }
        else {
          const list = player.getOption('captions', 'tracklist');
          const tracks = captionTracks(player, list);
          const switchOn = (track) => {
            player.setOption('captions', 'track', track);
            showNotification(subtitlesOnNotice(track));
            toggledViaApi = true;
          };
          // The viewer's subtitle language, when one is set.
          // Also among the video's own tracks, before the player's choice:
          // the list can lack the one in that language.
          // While YouTube refuses to translate, what it is made from.
          const preferred = originalInstead(player, preferredCaptionTrack(tracks) || preferredCaptionTrack(videoCaptionTracks(player)));
          if (preferred) switchOn(preferred);
          // Else the player's own choice, as its captions button makes it:
          // the viewer's last language, else the video's (English on that
          // TED talk, webOS 25). It only switches on, and has set the track
          // when it returns (measured on the TV).
          if (!toggledViaApi && typeof player.toggleSubtitlesOn === 'function') {
            // A player still starting can throw here: the track is read
            // again (it may have been set), else the list below is tried.
            try { player.toggleSubtitlesOn(); } catch { /* not ready */ }
            const chosen = player.getOption('captions', 'track');
            if (isOn(chosen)) {
              showNotification(subtitlesOnNotice(chosen));
              toggledViaApi = true;
            }
          }
          // Else from the tracks (captionTracks already gave the video's
          // own when the list had none to use).
          if (!toggledViaApi) {
            const target = pickCaptionTrack(tracks);
            if (target) switchOn(target);
          }
        }
      } catch (e) { console.warn('[Shortcut] Subtitle API Error:', e); }
    }
  }
  if (toggledViaApi) noteCaptionsPicked();
  // Fallback to UI clicking
  else {
    const capsBtn = document.querySelector('ytlr-captions-button yt-button-container') || document.querySelector('ytlr-captions-button ytlr-button');
    if (capsBtn) {
      if (triggerInternal(capsBtn, 'Captions')) {
        setTimeout(() => {
          const isPressed = capsBtn.getAttribute('aria-pressed') === 'true';
          showNotification(isPressed ? 'Subtitles: ON' : 'Subtitles: OFF');
        }, 250);
        return;
      }
    }
    showNotification('Subtitles unavailable');
  }
}

// YouTube's own CC button. A line of its list of subtitles comes with other commands: long-press-menu.js.
ResolveCommandRegistry.setHooks({
  selectSubtitlesTrackCommand: (resolveCommand, payload, extra) => {
    noteCaptionsPicked();
    return resolveCommand(payload, extra);
  }
}).catch((err) => {
  console.warn('[Shortcut] resolveCommand hook not installed:', err);
});

function toggleCommentsLogic() {
  const chatTarget = document.querySelector('ytlr-live-chat-toggle-button yt-button-container, yt-button-container[aria-label="Live chat"]');
  let target = findPlayerButton(isCommentsButton);
  if (!target && !chatTarget && isChatHidden(openVideoId())) {
    // The chat's button is gone from the row: the places in COMMENT_SELECTORS are another one's.
    target = document.querySelector(END_COMMENT_SELECTORS);
    if (!target) {
      showNotification(configRead('hideLiveChat') ? 'Live chat is hidden in the settings' : 'Live chat comes with the next video');
      return;
    }
  }
  if (!target) target = resolveCached('comments', COMMENT_SELECTORS);
  let commBtn = target ? target.closest('yt-button-container, ytlr-button') : null;
  let isLiveChat = false;

  if (!commBtn && chatTarget) {
    commBtn = chatTarget;
    isLiveChat = true;
  }

  const isBtnActive = commBtn && (commBtn.getAttribute('aria-pressed') === 'true' || commBtn.getAttribute('aria-selected') === 'true');
  const isPanelVisible = isEngagementPanelVisible();

  if ((isBtnActive || isPanelVisible) && !isLiveChat) simulateBack();
  else if (triggerInternal(commBtn, isLiveChat ? 'Live Chat' : 'Comments')) {
    if (isLiveChat) {
      setTimeout(() => {
        const pressed = commBtn.getAttribute('aria-pressed') === 'true';
        showNotification(pressed ? 'Live Chat: ON' : 'Live Chat: OFF');
      }, 250);
    }
  }
  else {
    showNotification(isLiveChat ? 'Live Chat Unavailable' : 'Comments Unavailable');
  }
}

// Open Comments at the End of a Video. With autoplay on, opening the panel
// stops the countdown to the next video for good (webOS 25), so it opens only
// with autoplay off. Not when the viewer pressed a key just before the end
// (leaving, most likely), and once a video: closed, it stays closed.
const END_KEY_WINDOW_MS = 3000;
const END_OPEN_DELAY_MS = 1000;
const END_COMMENT_SELECTORS = 'yt-button-container[aria-label="Comments"], ' +
  '[idomkey="TRANSPORT_CONTROLS_BUTTON_TYPE_COMMENTS"] ytlr-button';
let commentsOpenedFor = null;
let endTimer = null;
window.addEventListener('yt-player-state-change', ({ detail }) => {
  if (!detail) return;
  const videoId = detail.videoId;
  if (detail.state !== 0) {
    // Left the end within the delay (replayed, or the next video): not
    // opened over a video that plays. Any state counts: replayed with the
    // pointer on the TV it went -1, 5, 3, and played only after the delay.
    clearTimeout(endTimer);
    endTimer = null;
  }
  if (detail.state === 1 && videoId !== commentsOpenedFor) commentsOpenedFor = null;
  if (detail.state !== 0 || !configRead('openCommentsAtEnd') || !videoId) return;
  const endedAt = Date.now();
  clearTimeout(endTimer);
  endTimer = setTimeout(() => {
    endTimer = null;
    // Read again: switched off with the pointer during the delay, no key counted.
    if (!configRead('openCommentsAtEnd') || lastPressAt() > endedAt - END_KEY_WINDOW_MS) return;
    if (!isWatchPage() || isShortsPage() || openVideoId() !== videoId) return;
    if (commentsOpenedFor === videoId || isEngagementPanelVisible() || isAutoplayOn()) return;
    // No button (comments turned off, or none): nothing, and no toast.
    // Pressed with no key, so only a button known to be the comments one:
    // the positional selectors of COMMENT_SELECTORS (and one cached by the
    // Toggle Comments key) could hit another button there, a dislike say.
    const target = findPlayerButton((d) => isCommentsButton(d) && !d.isDisabled) ||
      document.querySelector(END_COMMENT_SELECTORS);
    const button = target && target.closest('yt-button-container, ytlr-button');
    if (!button) return;
    commentsOpenedFor = videoId;
    triggerInternal(button, 'Comments at the end');
  }, END_OPEN_DELAY_MS);
});

function toggleDescriptionLogic() {
  let target = findPlayerButton(isDescriptionButton);

  if (!target && cachedSelectors.description) {
    const cachedEl = document.querySelector(cachedSelectors.description);
    target = cachedEl ? cachedEl.closest('yt-button-container') : null;
  }

  // Text-matching pass can't be expressed as a selector, so it stays bespoke.
  // The querySelectorAll result is iterated directly rather than materialised
  // into an array first.
  if (!target) {
    const candidates = document.querySelectorAll('yt-formatted-string.XGffTd.OqGroe');
    for (let i = 0; i < candidates.length; i++) {
      if (candidates[i].textContent.trim() === 'Description') {
        target = candidates[i].closest('yt-button-container');
        break;
      }
    }
  }

  if (!target) {
    const genericTextBtn = document.querySelector(DESCRIPTION_FALLBACK_SELECTOR);
    if (genericTextBtn) {
      target = genericTextBtn.closest('yt-button-container');
      cachedSelectors.description = DESCRIPTION_FALLBACK_SELECTOR;
    }
  }

  const isDescActive = target && (target.getAttribute('aria-pressed') === 'true' || target.getAttribute('aria-selected') === 'true');
  const isPanelVisible = isEngagementPanelVisible();

  if (isDescActive || isPanelVisible) simulateBack();
  else if (triggerInternal(target, 'Description')) {
    setTimeout(() => {
      if (window.returnYouTubeDislike) {
        window.returnYouTubeDislike.observeBodyForPanel();
      }
    }, 350);
  }
  else showNotification('Description Unavailable');
}

function saveToPlaylistLogic() {
  const el = findPlayerButton(isSaveButton) || resolveCached('save', SAVE_SELECTORS);
  // Structural check rather than comparing against the selector string, so
  // this keeps working if the selector text ever changes.
  const target = el && el.tagName === 'YT-ICON' ? el.closest('yt-button-container') : el;

  const panel = document.querySelector('.AmQJbe');

  if (panel) simulateBack();
  else if (!triggerInternal(target, 'Save/Watch Later')) {
    showNotification('Save Button Unavailable');
  }
}

// The thumbs-up under the player: the first of the like/dislike pair, its
// aria-pressed true while liked (webOS 25, 2026-11-29).
const LIKE_BUTTON_SELECTOR = 'ytlr-like-button-renderer yt-icon-button:first-of-type yt-button-container';

function likeVideoLogic() {
  const button = document.querySelector(LIKE_BUTTON_SELECTOR);
  const wasLiked = !!button && button.getAttribute('aria-pressed') === 'true';
  if (!triggerInternal(button, 'Like')) {
    showNotification('Like Unavailable');
    return;
  }
  // A guest cannot like: YouTube asks for an account instead.
  if (!isGuestMode()) showNotification(wasLiked ? 'Like Removed' : 'Liked');
}

function playPauseLogic(video) {
  const notify = (msg) => {
    if (activePlayPauseNotification) {
      activePlayPauseNotification.update(msg);
    } else {
      activePlayPauseNotification = showNotification(msg);
    }

    if (playPauseNotificationTimer) clearTimeout(playPauseNotificationTimer);
    playPauseNotificationTimer = setTimeout(() => {
      activePlayPauseNotification = null;
      playPauseNotificationTimer = null;
    }, 3000);
  };

  if (video.paused) {
    video.play();
    notify('Playing');
  } else {
    video.pause();
    notify('Paused');

    const controls = document.querySelector('yt-focus-container[idomkey="controls"]');
    const isControlsVisible = controls && controls.classList.contains('zylon-focus');

    // Only run hiding logic if the controls are not already visible
    if (!isControlsVisible) {
      const watchOverlay = document.querySelector('.webOs-watch');

      document.body.classList.add('foxtended-hide-controls');
      if (watchOverlay) watchOverlay.style.opacity = '0';

      // We only process the dismissal timers if we aren't on a Shorts page
      if (!isShortsPage()) {
        // Lazy-check the engagement panel visibility
        if (!isEngagementPanelVisible()) {
          shortcutDebounceTime = 650;

          if (document.activeElement && typeof document.activeElement.blur === 'function') {
            document.activeElement.blur();
          }

          setTimeout(() => {
            const currentControls = document.querySelector('yt-focus-container[idomkey="controls"]');
            if (currentControls && currentControls.classList.contains('zylon-focus')) {
              sendKey(REMOTE_KEYS.BACK, document.activeElement);
            }
          }, 250);
        }
      }

      // Cleanup CSS and overlay (on Shorts too, or the controls and the
      // clock stay hidden after leaving them)
      setTimeout(() => {
        document.body.classList.remove('foxtended-hide-controls');
        if (watchOverlay) watchOverlay.style.opacity = '';
      }, 750);
    }
  }
}

// --- Next video ---
// The command of YouTube's own Next button: the next one of the playlist, or
// the one autoplay would go on with. The player's nextVideo() does nothing
// outside a playlist.
function nextVideoLogic(video) {
  // The lookup can take a while: another video opened meanwhile is not skipped.
  const isCurrent = capturePlaybackContext(video);
  ResolveCommandRegistry.getInstance()
    .then((registry) => {
      if (isCurrent() && !nextFromQueue()) registry.dispatchCommand({ signalAction: { signal: 'PLAYER_PLAY_NEXT' } });
    })
    .catch((err) => {
      console.warn('[Shortcut] Next video failed:', err);
      showNotification('Next video not available');
    });
}

// --- Stats for nerds ---
function toggleStatsLogic() {
  const player = document.getElementById(SELECTORS.PLAYER_ID);
  try {
    if (player.isVideoInfoVisible()) player.hideVideoInfo();
    else player.showVideoInfo();
  } catch (err) {
    console.warn('[Shortcut] Stats for nerds failed:', err);
    showNotification('Stats for nerds not available');
  }
}

// --- Jump to Live ---
// On a live stream that was paused or rewound, back to the live edge
// (NicholasBly/youtube-webos#148). The player's own seekToLiveHead keeps its
// live state right; the <video>'s seekable range is the fallback.
function jumpToLiveLogic(video) {
  const player = document.getElementById(SELECTORS.PLAYER_ID);
  if (!isLiveStream(player, video)) {
    showNotification('Not a live stream');
    return;
  }
  try {
    if (player && typeof player.seekToLiveHead === 'function') {
      player.seekToLiveHead();
    } else {
      const ranges = video.seekable;
      if (!ranges || !ranges.length) { showNotification('Live edge not available'); return; }
      video.currentTime = Math.max(0, ranges.end(ranges.length - 1) - 1);
    }
    if (video.paused) video.play();
    showNotification('Jumped to Live');
  } catch (e) {
    console.warn('[Shortcut] Jump to live failed:', e);
    showNotification('Live edge not available');
  }
}

// --- Sleep Timer ---
// Each press steps to the next duration; past the last one it is Stop after this
// video, where there is one to end, and then it switches off.
// When it runs out the video is paused, so the TV's own idle timer and
// screensaver take over as if the viewer had stopped watching (the screensaver
// not over the Black screen: screensaver-fix.js).
const SLEEP_TIMER_STEPS_MIN = [15, 30, 60, 90, 120];
let sleepTimerStep = -1;
let sleepTimerId = null;
let sleepTimerEndsAt = 0;

function clearSleepTimer() {
  if (sleepTimerId) { clearTimeout(sleepTimerId); sleepTimerId = null; }
  sleepTimerStep = -1;
}

// The timer ran out between two videos: the next one is paused as it starts,
// unless the viewer has pressed a key by then, and again for a few seconds:
// Force Max Quality plays it after its switch. Later it is the viewer's, also
// with no key here (a paired phone).
function pauseNextVideo() {
  const ranOutAt = Date.now();
  let endsAt = ranOutAt + 60000;
  const onPlaying = (evt) => {
    const now = Date.now();
    if (lastPressAt() >= ranOutAt || now > endsAt) document.removeEventListener('playing', onPlaying, true);
    else if (evt.target === getVideo()) {
      evt.target.pause();
      endsAt = Math.min(endsAt, now + 5000);
    }
  };
  document.addEventListener('playing', onPlaying, true);
}

function endSleepTimer() {
  clearSleepTimer();
  // The TV slept and did not report the app hidden: last night's timer.
  if (Date.now() > sleepTimerEndsAt + 60000) return;
  const video = getVideo();
  if (video && !video.paused) video.pause();
  if (isWatchPage() && (!video || video.ended || !video.played || !video.played.length)) pauseNextVideo();
  showNotification('Sleep timer: playback paused');
}

// Timers may stand still while the TV sleeps or the app is hidden: back on the
// screen, the rest goes by the clock. One whose time went by meanwhile is
// over: last night's would pause a video of the next day.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !sleepTimerId) return;
  clearTimeout(sleepTimerId);
  const left = sleepTimerEndsAt - Date.now();
  if (left > 0) sleepTimerId = setTimeout(endSleepTimer, left);
  else clearSleepTimer();
});

function cycleSleepTimer() {
  const last = SLEEP_TIMER_STEPS_MIN.length;
  // With no time set, Stop after this video is the step it is at, also when that was turned on by its own key.
  const next = (sleepTimerStep < 0 && stopsAtEnd() ? last : sleepTimerStep) + 1;
  clearSleepTimer();
  if (next >= last) {
    showNotification(setStop(next === last) ? 'Sleep timer: end of this video' : 'Sleep timer off');
    return;
  }
  sleepTimerStep = next;
  const minutes = SLEEP_TIMER_STEPS_MIN[next];
  sleepTimerEndsAt = Date.now() + minutes * 60000;
  sleepTimerId = setTimeout(endSleepTimer, minutes * 60000);
  showNotification(`Sleep timer: ${minutes} min`);
}

function handleShortcutAction(action) {
  // Global Actions - Do not require Video
  if (action === 'config_menu') {
    showOptionsPanel(!optionsPanelVisible);
    return;
  }

  if (action === 'oled_toggle') {
    if (blackScreen) {
      blackScreenOff();
    } else {
      // Above SponsorBlock's popup (9999) and Skip button (1200), both on
      // the body, so the screen stays black (its seek-bar marks stay in
      // the watch page's own layer, z-index 2); below the notification
      // container (10001), so the toasts - this feature's own included -
      // are read. The clock (1199) is hidden by the class instead, so it
      // does not burn in on a black screen.
      blackScreen = createElement('div', { id: 'oled-black-overlay', style: { position: 'fixed', top: 0, left: 0, width: '100%', height: '100%', background: '#000', zIndex: 10000 } });
      document.body.appendChild(blackScreen);
      document.documentElement.classList.add('foxtended-oled-blackout');

      // Two presses of Up every 30 minutes keep YouTube's own last-activity
      // time (window._lact, from its key listeners) fresh, so "Are you
      // still watching?" does not pause the video under the overlay with
      // Bypass Nag Screens off (an untrusted key moves it: measured on
      // webOS 25). They do not reset the TV's idle timer; the screensaver
      // is held off by screensaver-fix.js.
      oledKeepAliveTimer = setInterval(() => {
        sendKey(REMOTE_KEYS.UP);
        setTimeout(() => sendKey(REMOTE_KEYS.UP), 250);
      }, 30 * 60 * 1000);
      showNotification('Black screen on');
    }
    return;
  }
  if (action === 'sleep_timer') {
    cycleSleepTimer();
    return;
  }
  if (action === 'queue_add') {
    addFocusedToQueue();
    return;
  }
  if (action === 'queue_list') {
    showQueueList();
    return;
  }
  if (action === 'queue_clear') {
    clearQueue();
    return;
  }
  if (action === 'queue_next') {
    playNextInQueue();
    return;
  }
  if (action === 'long_press_menu') {
    openFocusedLongPressMenu();
    return;
  }
  if (action === 'continue_video' || action.indexOf('open_') === 0) {
    // YouTube would leave its account picker for it, with the account used last.
    if (document.body.classList.contains(SELECTORS.ACCOUNT_SELECTOR)) showNotification('Choose an account first');
    else if (action === 'continue_video') continueVideo();
    else openPage(action);
    return;
  }
  if (action === 'refresh_page') {
    if (isWatchPage() || isShortsPage()) {
      showNotification('Cannot refresh on player pages');
      return;
    }
    dropKeptPages(true);
    return;
  }

  // Player Actions - Require Video/Context
  // Player actions only make sense on a watch or Shorts page.
  if (!isWatchPage() && !isShortsPage()) return;

  // Before the <video> is asked for: on Shorts it may not be there yet, and
  // the key still says there is no video to repeat. One message, updated, so
  // On and Off are not both on the screen after two quick presses.
  if (action === 'repeat_video' || action === 'stop_after_video') {
    const msg = action === 'repeat_video' ? toggleRepeat() : toggleStop();
    // Notifications off: none is shown, and none kept (it would be a no-op).
    if (configRead('disableNotifications')) return;
    if (endNotification) endNotification.update(msg);
    else endNotification = showNotification(msg);
    return;
  }

  const video = getVideo();
  if (!video) return;

  switch (action) {
    case 'chapter_skip':
      skipChapter('next');
      break;
    case 'chapter_skip_prev':
      skipChapter('prev');
      break;
    case 'chapter_list':
      showChapterList();
      break;
    case 'seek_15_fwd':
      performBurstSeek(5, video);
      break;
    case 'seek_15_back':
      performBurstSeek(-5, video);
      break;
    case 'play_pause':
      playPauseLogic(video);
      break;
    case 'jump_to_live':
      jumpToLiveLogic(video);
      break;
    case 'next_video':
      nextVideoLogic(video);
      break;
    case 'toggle_stats':
      toggleStatsLogic();
      break;

    case 'speed_up':
      stepSpeed(1);
      break;

    case 'speed_down':
      stepSpeed(-1);
      break;

    case 'speed_reset':
      resetSpeed();
      break;

    case 'speed_toggle':
      toggleSpeed();
      break;

    case 'speed_1_25':
      toggleFixedSpeed(1.25);
      break;
    case 'speed_1_5':
      toggleFixedSpeed(1.5);
      break;
    case 'speed_1_75':
      toggleFixedSpeed(1.75);
      break;
    case 'speed_2':
      toggleFixedSpeed(2);
      break;

    case 'like_video':
      likeVideoLogic();
      break;

    case 'sb_whitelist_channel':
      toggleChannelWhitelist();
      break;
    case 'toggle_subs':
      // Resolved here rather than above the switch: only this one action
      // needs it, and the .html5-video-player fallback is a full-document
      // class-selector walk that was being paid on every shortcut keypress.
      toggleSubtitlesLogic(
        document.getElementById(SELECTORS.PLAYER_ID) || document.querySelector('.html5-video-player')
      );
      break;
    case 'toggle_comments':
      toggleCommentsLogic();
      break;
    case 'toggle_description':
      toggleDescriptionLogic();
      break;
    case 'save_to_playlist':
      saveToPlaylistLogic();
      break;
    case 'sb_skip_prev':
      if (window.sponsorblock) {
        const success = window.sponsorblock.skipToPreviousSegment();
        if (!success) showNotification('No previous segment found');
      } else {
        showNotification('SponsorBlock not loaded');
      }
      break;
    case 'audio_only':
      toggleAudioOnly();
      break;
    case 'video_zoom': {
      const fill = configRead('videoZoom') !== 'fill';
      configWrite('videoZoom', fill ? 'fill' : 'fit');
      showNotification('Zoom: ' + (fill ? 'Fill' : 'Fit'));
      break;
    }
    case 'sb_manual_skip':
      try {
        if (window.sponsorblock) {
          const handled = window.sponsorblock.handleBlueButton(); // Keep naming convention even if not blue button
          if (!handled) showNotification('No action available');
        } else showNotification('SponsorBlock not loaded');
      } catch (e) { showNotification('Error: ' + e.message); }
      break;
    default:
      console.warn(`[Shortcut] Unknown action: ${action}`);
  }
}

// --- Global Input Handler ---

// Whether `el` takes typed text: a textarea, or an input other than a checkbox
// or a colour. A digit with one of the panel's checkboxes focused is still a
// shortcut (a digit bound to the menu must close the panel from there too).
function isTextBox(el) {
  if (!el) return false;
  if (el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && el.type !== 'checkbox' && el.type !== 'color';
}

const isSyntheticKey = (evt) => !!evt[SYNTHETIC_KEY_FLAG] || evt.isTrusted === false || isSyntheticKeyEcho(evt);

// The key that closed the settings panel (Back, Escape, an Enter, the menu
// key) is swallowed until it is released: a held Back keeps repeating, and
// once the panel's own handler is gone the repeats would reach YouTube as a
// page back. heldKey is the trusted key currently down (by keyOf()), so
// showOptionsPanel(false) knows which one closed it. Keys this mod sends
// itself pass (play/pause sends Back).
let heldKey = null;
let swallowedKey = null;
let swallowTimer = null;

function releaseSwallowedKey() {
  swallowedKey = null;
  if (swallowTimer) { clearTimeout(swallowTimer); swallowTimer = null; }
}

function armSwallowTimer(ms) {
  if (swallowTimer) clearTimeout(swallowTimer);
  // A keyup the TV never delivers must not hold the key for good.
  swallowTimer = setTimeout(releaseSwallowedKey, ms);
}

function swallowHeldKey() {
  if (heldKey === null) return;
  swallowedKey = heldKey;
  armSwallowTimer(2000);
}

window.addEventListener('keydown', (evt) => {
  if (isSyntheticKey(evt)) return;
  const key = keyOf(evt.keyCode);
  if (key === swallowedKey) {
    // A held key keeps sliding the window; its keyup ends it.
    if (keyRepeats) armSwallowTimer(1000);
    evt.preventDefault();
    evt.stopImmediatePropagation();
    return;
  }
  heldKey = key;
}, true);

window.addEventListener('keyup', (evt) => {
  if (isSyntheticKey(evt)) return;
  if (evt.keyCode === lastShortcutCode) lastShortcutReleased = true;
  const key = keyOf(evt.keyCode);
  if (key === heldKey) heldKey = null;
  if (colourDown && key === colourDown.name) {
    evt.preventDefault();
    evt.stopImmediatePropagation();
    // A busy page reads the release before its own timer has run: the times the
    // remote sent the two tell how long the key was down. Chromium 38 gives the
    // dates the page read them, which say nothing of it: one press there.
    if (colourDown.timer && evt.timeStamp < 1e12 && evt.timeStamp - colourDown.at >= HOLD_MS) colourHeld();
    colourUp();
  }
  if (key === swallowedKey) {
    releaseSwallowedKey();
    evt.preventDefault();
    evt.stopImmediatePropagation();
  }
}, true);

// --- A colour key held for a second action ---
// With one set (shortcut_hold_*), what one press does waits for the release.
// { name, code, at, last, timer } from the press to the release, `last` when the
// page last read it going down; no timer once the second action has run. Null
// with no such key down.
let colourDown = null;
const HOLD_MS = 2000;
const HOLD_LATE_MS = 100;

/** Runs the second action once its time is up, unless the key is let go before. */
function waitForHold() {
  const due = Date.now() + HOLD_MS;
  colourDown.timer = setTimeout(() => {
    // Late, the page was busy, and a release may wait to be read: it goes
    // first. Once is enough, however busy the page still is.
    if (Date.now() - due > HOLD_LATE_MS) colourDown.timer = setTimeout(colourHeld, HOLD_LATE_MS);
    else colourHeld();
  }, HOLD_MS);
}

function runColour(action) {
  shortcutDebounceTime = 100;
  lastShortcutTime = Date.now();
  lastShortcutKey = colourDown.name;
  lastShortcutCode = colourDown.code;
  lastShortcutReleased = false;
  handleShortcutAction(action);
}

function colourHeld() {
  clearTimeout(colourDown.timer);
  colourDown.timer = null;
  const action = holdCache[colourDown.name];
  // The settings can be open by now (the pointer), and the page another.
  if (!optionsPanelVisible && canRunHere(action)) runColour(action);
}

/** The key is let go: one press, unless it was held. */
function colourUp() {
  const { name, timer } = colourDown;
  clearTimeout(timer);
  if (timer && !optionsPanelVisible) {
    const action = pressHere(name);
    if (action !== 'none' && canRunHere(action)) {
      runColour(action);
      lastShortcutReleased = true;
    } else if (name !== 'yellow' || action !== 'none' || (!closeSearchOverVideo(false) && !leaveSearchResults(false))) {
      sendKey(REMOTE_KEYS[name.toUpperCase()]);
    }
  }
  colourDown = null;
}

// A key's release never comes when a panel of the TV opens over the app, or
// the app is left, while it is down.
function forgetKeysDown() {
  heldKey = null;
  if (colourDown) clearTimeout(colourDown.timer);
  colourDown = null;
}
window.addEventListener('blur', forgetKeysDown);
document.addEventListener('visibilitychange', () => { if (document.hidden) forgetKeysDown(); });

// Yellow bound to nothing goes from the search results back to the search bar,
// where YouTube would open its voice search. When it last did, and whether the
// key has been down since.
let leftResultsAt = 0;
let leftResultsHeld = false;
// The press's second code comes in the same tick, but on a slow TV only after
// the page has moved the focus.
const YELLOW_PRESS_MS = 500;

function leaveSearchResults(repeat) {
  if (repeat ? leftResultsHeld : Date.now() - leftResultsAt < YELLOW_PRESS_MS) return true;
  const focused = document.activeElement;
  leftResultsHeld = !repeat && isSearchPage() && !!focused && !!focused.closest('ytlr-search-results');
  if (!leftResultsHeld) return false;
  simulateBack();
  leftResultsAt = Date.now();
  return true;
}

/** Whether this key belongs to the last press that ran an action, less than `ms` ago. */
function isSamePress(keyName, code, action, ms) {
  // The time is when the page reads the key: after a busy moment two quick taps
  // come together. The same code after its keyup is a tap of its own, the key's
  // other code is not. abs(): the TV can set its clock back.
  const isNewTap = lastShortcutReleased && code === lastShortcutCode && STEP_ACTIONS.indexOf(action) !== -1;
  return Math.abs(Date.now() - lastShortcutTime) < ms && lastShortcutKey === keyName && !isNewTap;
}

const eventHandler = (evt) => {
  // Keys this mod synthesises (screensaver keep-alive sends Yellow, play/pause
  // sends Back) must never trigger a binding.
  if (isSyntheticKey(evt)) return true;

  const code = evt.keyCode || evt.charCode;
  const keyColor = getKeyColor(code);

  // FAST FAIL: If typing in a native text box, let standard characters (like 0-9) pass through instantly
  if (!keyColor && isTextBox(evt.target)) {
    return true;
  }

  // Identify Key (Name)
  let keyName = keyColor;
  const isNumberKey = evt.type === 'keydown' && evt.keyCode >= 48 && evt.keyCode <= 57;

  if (isNumberKey) {
    if (isSearchPage() && !optionsPanelVisible) return true;
    keyName = String(evt.keyCode - 48);
  }

  // With no action these are left alone, with the settings open too.
  if (otherKeys[code] && shortcutCache[code] !== 'none') keyName = code;

  if (!keyName) {
    // Not a managed key, unless Back leads from the page to the video below it.
    if ((code !== REMOTE_KEYS.BACK.code && code !== 27) || keyRepeats || !backToVideo()) return true;
    // Held, its repeats would leave the video again.
    swallowHeldKey();
    evt.preventDefault();
    evt.stopImmediatePropagation();
    return false;
  }

  // A held colour key goes on: its repeats, or its second code. Down anew after
  // a pause, its release was lost: another press.
  if (colourDown && colourDown.name === keyName) {
    const lost = !keyRepeats && Date.now() - colourDown.last > RELEASE_LOST_MS;
    colourDown.last = Date.now();
    if (!lost) {
      evt.preventDefault();
      evt.stopImmediatePropagation();
      return false;
    }
    clearTimeout(colourDown.timer);
    colourDown = null;
  }

  // Get Action
  const held = holdCache[keyName] || 'none';
  // A key that opens the settings when held, or on other pages than this one, closes them with one press.
  const closes = optionsPanelVisible && [shortcutCache, outsideCache, holdCache].some((cache) => cache[keyName] === 'config_menu');
  const action = closes ? 'config_menu' : pressHere(keyName);
  // With the settings open the only shortcut is the key that closes them; Red
  // puts the chosen setting back to its default.
  if (optionsPanelVisible && action !== 'config_menu') {
    if (keyName === 'red' && !keyRepeats) {
      // The second code of the same press would confirm the reset of a list, and
      // so would a second tap read with the first, before the question is seen.
      const pressed = Date.now();
      if (lastShortcutKey !== 'red' || pressed - lastShortcutTime >= BURST_DUPLICATE_MS) {
        lastShortcutTime = pressed;
        lastShortcutKey = 'red';
        optionsPanel.toDefault();
      }
    }
    evt.preventDefault();
    evt.stopImmediatePropagation();
    return false;
  }
  if (held !== 'none' && !optionsPanelVisible && canRunHere(held)) {
    evt.preventDefault();
    evt.stopImmediatePropagation();
    // A repeat with no press before it: the app was left with the key down.
    if (!keyRepeats && !isSamePress(keyName, code, action, shortcutDebounceTime)) {
      // The release of another one was lost: its time ends here.
      if (colourDown) clearTimeout(colourDown.timer);
      colourDown = { name: keyName, code, at: evt.timeStamp, last: Date.now(), timer: null };
      waitForHold();
    }
    return false;
  }
  if (!action || action === 'none') {
    if (keyName !== 'yellow' || (!closeSearchOverVideo(keyRepeats) && !leaveSearchResults(keyRepeats))) return true;
    evt.preventDefault();
    evt.stopImmediatePropagation();
    return false;
  }

  // Release the key instantly if the action's required scope doesn't match the page
  if (!canRunHere(action)) return true;

  // A bound key, from here on the mod's, reaches no other listener on window
  // either: YouTube's sits there too, after this one, and stopPropagation()
  // in the branches below does not keep it from a listener on the same
  // target. Held, pressed again within the debounce or with the settings
  // panel open, alike.
  evt.stopImmediatePropagation();

  // --- Proceed to Debounce and Execution ---

  const isBurstAction = action === 'seek_15_fwd' || action === 'seek_15_back';

  // A held bound key: its repeats are one press and never reach YouTube (a
  // held digit would jump the video to a percentage). The seeks batch their
  // presses, repeats included, so a held seek key keeps seeking.
  if (keyRepeats && !isBurstAction) {
    evt.preventDefault();
    evt.stopPropagation();
    return false;
  }

  if (isSamePress(keyName, code, action, isBurstAction ? BURST_DUPLICATE_MS : shortcutDebounceTime)) {
    evt.preventDefault();
    evt.stopPropagation();
    return false;
  }

  shortcutDebounceTime = 100;
  lastShortcutTime = Date.now();
  lastShortcutKey = keyName;
  lastShortcutCode = code;
  lastShortcutReleased = false;

  evt.preventDefault();
  evt.stopPropagation();
  handleShortcutAction(action);

  return false;
};

// window, not document, and in the capture phase. YouTube's own key handler
// sits on window capture and calls stopPropagation for the colour keys it
// claims - yellow routes to search - so a document-capture listener never saw
// a trusted yellow keydown at all. The userScript runs before YouTube's app
// code, so registering here first resolves our binding before theirs. Keys
// with no binding return without preventDefault and propagate as before.
// A list's keys: after the held-key tracking above (a key that closes the
// list is held back with it), before the shortcuts and YouTube.
window.addEventListener('keydown', handleListKey, true);
window.addEventListener('keyup', handleListKey, true);
window.addEventListener('keydown', eventHandler, true);

// --- Initialization & CSS Injection ---

// YouTube TV's minified CSS (2026-12) leaves some backdrops grey in OLED-Care.
// Keep the original direction, stops and fallback order, with the grey stops
// replaced by black. A stop is [position, black alpha or literal CSS colour].
// An empty position uses the gradient's implicit stop position.
function oledGradientCss() {
  const directions = {
    'to right': ['left', 'left top,right top'],
    'to bottom': ['top', 'left top,left bottom'],
    '180deg': ['top', 'left top,left bottom'],
    'to left': ['right', 'right top,left top'],
    '270deg': ['right', 'right top,left top'],
    'to top': ['bottom', 'left bottom,left top'],
    '0deg': ['bottom', 'left bottom,left top']
  };
  const stopColor = (color) => /^[.\d]+$/.test(color) ? `rgba(0,0,0,${color})` : color;
  const cssStops = (stops) => stops.map(([position, color]) =>
    position ? `${stopColor(color)} ${position}` : stopColor(color)).join(',');

  function linear(direction, stops) {
    const [side, points] = directions[direction];
    const webkitStops = stops.map(([position, value], i) => {
      const color = stopColor(value);
      if (i === 0 && (position === '0' || !position)) return `from(${color})`;
      if (i === stops.length - 1 && (position === '100%' || !position)) return `to(${color})`;
      return position ? `color-stop(${position},${color})` : `color-stop(${color})`;
    }).join(',');
    const values = cssStops(stops);
    return {
      legacy: `-webkit-gradient(linear,${points},${webkitStops})`,
      prefixed: `-webkit-linear-gradient(${side},${values})`,
      standard: `linear-gradient(${direction},${values})`
    };
  }

  function radial(size, position, stops) {
    const values = cssStops(stops);
    const standard = `radial-gradient(${size} at ${position},${values})`;
    return {
      legacy: standard,
      prefixed: `-webkit-radial-gradient(${position},${size},${values})`,
      standard
    };
  }

  const transparentToBlack = [['', 'transparent'], ['', '#000']];
  const steepBannerFade = [
    ['38.64%', '0'], ['39.5%', '.0290826'], ['40.2%', '.0597672'],
    ['40.8%', '.0929231'], ['41.34%', '.12942'], ['41.84%', '.170126'],
    ['42.34%', '.215912'], ['42.9%', '.267647'], ['43.54%', '.326199'],
    ['44.3%', '.39244'], ['45.23%', '.467236'], ['46.36%', '.551459'],
    ['47.73%', '.645978'], ['49.37%', '.751661'], ['51.33%', '.869379'],
    ['53.65%', '1']
  ];
  const bannerCornerFade = [
    ['28.92%', '0'], ['30.53%', '.0290826'], ['31.86%', '.0597672'],
    ['32.99%', '.0929231'], ['33.99%', '.12942'], ['34.93%', '.170126'],
    ['35.89%', '.215912'], ['36.93%', '.267647'], ['38.13%', '.326199'],
    ['39.57%', '.39244'], ['41.31%', '.467236'], ['43.43%', '.551459'],
    ['46%', '.645978'], ['49.1%', '.751661'], ['52.78%', '.869379'],
    ['57.14%', '1']
  ];
  const fullBannerFade = [
    ['.15%', '0'], ['8.21%', '.00552296'], ['15.67%', '.0217837'],
    ['22.61%', '.04832'], ['29.15%', '.0846696'], ['35.36%', '.13037'],
    ['41.34%', '.18496'], ['47.18%', '.247976'], ['52.97%', '.318957'],
    ['58.82%', '.39744'], ['64.79%', '.482963'], ['71%', '.575064'],
    ['77.54%', '.67328'], ['84.49%', '.77715'], ['91.94%', '.88621'],
    ['100%', '1']
  ];
  const wideBannerCornerFade = [
    ['42.91%', '0'], ['43.89%', '.0208296'], ['44.77%', '.0439704'],
    ['45.59%', '.0704'], ['46.37%', '.101096'], ['47.17%', '.137037'],
    ['48.01%', '.1792'], ['48.94%', '.228563'], ['49.98%', '.286104'],
    ['51.19%', '.3528'], ['52.59%', '.42963'], ['54.22%', '.51757'],
    ['56.12%', '.6176'], ['58.33%', '.730696'], ['60.88%', '.857837'],
    ['63.81%', '1']
  ];
  const extendedBannerFade = [
    ['-11.85%', '0'], ['-3.79%', '.00552296'], ['3.67%', '.0217837'],
    ['10.61%', '.04832'], ['17.15%', '.0846696'], ['23.36%', '.13037'],
    ['29.34%', '.18496'], ['35.18%', '.247976'], ['40.97%', '.318957'],
    ['46.82%', '.39744'], ['52.79%', '.482963'], ['59%', '.575064'],
    ['65.54%', '.67328'], ['72.49%', '.77715'], ['79.94%', '.88621'],
    ['88%', '1']
  ];
  const lowerBannerFade = [
    ['33.23%', '0'], ['34.29%', '.01'], ['35.17%', '.03'],
    ['35.9%', '.06'], ['36.51%', '.11'], ['37.02%', '.16'],
    ['37.48%', '.22'], ['37.91%', '.29'], ['38.33%', '.37'],
    ['38.78%', '.45'], ['39.3%', '.54'], ['39.9%', '.63'],
    ['40.62%', '.72'], ['41.49%', '.82'], ['42.54%', '.91'],
    ['43.8%', '1']
  ];
  const bannerSideFade = [
    ['77.48%', '0'], ['78.54%', '.01'], ['79.42%', '.03'],
    ['80.15%', '.06'], ['80.76%', '.11'], ['81.28%', '.16'],
    ['81.73%', '.22'], ['82.16%', '.29'], ['82.58%', '.37'],
    ['83.03%', '.45'], ['83.55%', '.54'], ['84.15%', '.63'],
    ['84.87%', '.72'], ['85.74%', '.82'], ['86.79%', '.91'],
    ['88.05%', '1']
  ];
  const lowerBannerCornerFade = [
    ['47.73%', '0'], ['48.36%', '.01'], ['48.89%', '.02'],
    ['49.35%', '.05'], ['49.76%', '.09'], ['50.12%', '.14'],
    ['50.46%', '.19'], ['50.79%', '.26'], ['51.14%', '.33'],
    ['51.52%', '.41'], ['51.94%', '.49'], ['52.43%', '.59'],
    ['53%', '.68'], ['53.67%', '.78'], ['54.45%', '.89'],
    ['55.37%', '1']
  ];
  const bottomBannerFade = [['87.02%', '#000'], ['100%', '0']];
  const narrowBannerCornerFade = [
    ['28.92%', '0'], ['30.53%', '.03'], ['31.86%', '.06'],
    ['32.99%', '.09'], ['33.99%', '.13'], ['34.93%', '.17'],
    ['35.89%', '.22'], ['36.93%', '.27'], ['38.14%', '.33'],
    ['39.57%', '.39'], ['41.31%', '.47'], ['43.43%', '.55'],
    ['46%', '.65'], ['49.1%', '.75'], ['52.78%', '.87'],
    ['57.14%', '1']
  ];
  const translucentBannerFade = [['59.02%', '1'], ['72.55%', '.5'], ['100%', '.1']];
  const spotlightFade = [['0', '0'], ['100%', '#000']];

  // Keep the prefixed and standard forms where YouTube omitted -webkit-gradient.
  // Entries may have several layers that need the corresponding syntax together.
  const gradients = [
    [['.md0WFc:before'], [linear('to right', transparentToBlack)]],
    [
      ['.Vdm04.awrNff:before', '.Vdm04.Xo9vGf:before', '.Vdm04.ZQBeUc:before'],
      [
        linear('180deg', steepBannerFade),
        radial('180.27% 129.81%', '110% -6.48%', bannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.awrNff:after', '.Vdm04.Xo9vGf:after', '.Vdm04.IFZMkd:after', '.Vdm04.izle0c:after'],
      [
        linear('180deg', [
          ['0', '1'], ['4.7%', '.97917'], ['8.9%', '.95603'],
          ['12.8%', '.9296'], ['16.56%', '.898904'], ['20.37%', '.862963'],
          ['24.4%', '.8208'], ['28.83%', '.771437'], ['33.84%', '.713896'],
          ['39.6%', '.6472'], ['46.3%', '.57037'], ['54.1%', '.48243'],
          ['63.2%', '.3824'], ['73.76%', '.269304'], ['85.97%', '.142163'],
          ['100%', '0']
        ])
      ]
    ],
    [
      ['.Vdm04.ZQBeUc.dhkBlb:before'],
      [
        linear('180deg', steepBannerFade),
        radial('180.27% 129.81%', '-10% -6.48%', bannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.CGTfzb:before'],
      [
        linear('180deg', fullBannerFade),
        radial('149.96% 473.95%', '102% 0', wideBannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.CGTfzb.dhkBlb:before'],
      [
        linear('180deg', fullBannerFade),
        radial('149.96% 473.95%', '-2% 0', wideBannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.aHsoBd:before'],
      [
        linear('180deg', extendedBannerFade),
        radial('149.96% 473.95%', '108% 0', wideBannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.aHsoBd.dhkBlb:before'],
      [
        linear('180deg', extendedBannerFade),
        radial('149.96% 473.95%', '-8% 0', wideBannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.z279Wd:before'],
      [
        linear('180deg', lowerBannerFade),
        linear('270deg', bannerSideFade),
        radial('180.27% 129.81%', '100% -6.48%', lowerBannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.z279Wd.dhkBlb:before'],
      [
        linear('180deg', lowerBannerFade),
        linear('270deg', bannerSideFade),
        radial('180.27% 129.81%', '0 -6.48%', lowerBannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.Yg7Od:before'],
      [
        linear('0deg', bottomBannerFade),
        radial('151.8% 129.81%', '100% -6.48%', narrowBannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.Yg7Od.dhkBlb:before'],
      [
        linear('0deg', bottomBannerFade),
        radial('151.8% 129.81%', '0 -6.48%', narrowBannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.Ry3Ro:before'],
      [
        linear('0deg', translucentBannerFade),
        radial('151.8% 129.81%', '100% -6.48%', narrowBannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.Ry3Ro.dhkBlb:before'],
      [
        linear('0deg', translucentBannerFade),
        radial('151.8% 129.81%', '0 -6.48%', narrowBannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.KECKYc:before', '.eUm39d'],
      [
        linear('180deg', [
          ['77.28%', '.6'], ['79%', '.6116'], ['80.4%', '.6239'],
          ['81.6%', '.6372'], ['82.68%', '.6518'], ['83.68%', '.6681'],
          ['84.68%', '.6864'], ['85.8%', '.7071'], ['87.08%', '.7305'],
          ['88.6%', '.757'], ['90.46%', '.7869'], ['92.72%', '.8206'],
          ['95.46%', '.8584'], ['98.74%', '.9007'], ['100%', '.9158']
        ]),
        radial('180.27% 259.62%', '100% -12.96%', bannerCornerFade)
      ]
    ],
    [['.Vdm04.KWY3Me:before'], [radial('67.97% 120.83%', '22.81% 33.89%', spotlightFade)], false],
    [['.Vdm04.KWY3Me.dhkBlb:before'], [radial('67.97% 120.83%', '77.19% 33.89%', spotlightFade)], false],
    [
      [
        '.Vdm04.IFZMkd:before',
        '.Vdm04.izle0c:before',
        '.Vdm04.jxtlY:before',
        '.Vdm04.RHayA:before',
        '.Vdm04.fB5tAb:before'
      ],
      [
        linear('180deg', steepBannerFade),
        radial('180.27% 129.81%', '100% -6.48%', bannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.qjAaSb:before'],
      [
        linear('180deg', fullBannerFade),
        radial('149.96% 473.95%', '100% 0', wideBannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.qjAaSb.dhkBlb:before'],
      [
        linear('180deg', fullBannerFade),
        radial('149.96% 473.95%', '0 0', wideBannerCornerFade)
      ]
    ],
    [
      ['.Vdm04.RHayA.dhkBlb:before', '.Vdm04.fB5tAb.dhkBlb:before'],
      [
        linear('180deg', steepBannerFade),
        radial('180.27% 129.81%', '0 -6.48%', bannerCornerFade)
      ]
    ],
    [
      ['.leUgff'],
      [
        linear('180deg', [['76.16%', 'transparent'], ['100%', '#000']]),
        linear('270deg', [
          ['38.14%', 'transparent'], ['53.75%', '#030303'], ['90%', '#000'],
          ['100%', '#000']
        ])
      ]
    ],
    [['.YHA8m', '.hsdF6b', '.RYo6Fb .hsdF6b'], [linear('to left', transparentToBlack)]],
    [['.IVkfVe'], [linear('to bottom', [['', '#212121'], ['', '#000']])], false],
    [['.Cy4KMb'], [linear('to right', [['', 'transparent'], ['50%', '#000'], ['', 'transparent']])]],
    [
      ['.mEwOgb .YagQS.G9vpyc .iBziif', '.mEwOgb .uhVihf .k9yTyc'],
      [
        linear('180deg', [['10.18%', '0'], ['36.79%', '.8'], ['74.7%', '#000']])
      ]
    ],
    [
      ['.iX9MIc'],
      [
        linear('to bottom', [['42%', 'transparent'], ['94%', '#000']]),
        linear('to left', [['44%', 'transparent'], ['96%', '#000']])
      ]
    ],
    [
      ['.rG1Nic:after'],
      [
        linear('to bottom', [
          ['0', '#0b0b0b'], ['30%', '#0b0b0b'], ['65%', '#010101'],
          ['75%', '#000'], ['100%', '#000']
        ])
      ], false
    ],
    [['.app-quality-root .uEOtr'], [linear('to top', [['12.75rem', '#000'], ['12.75rem', 'transparent']])]],
    [
      ['.VfrfUd:before'],
      [
        linear('0deg', [
          ['0', '1'], ['11.87%', '.869037'], ['21.53%', '.756106'],
          ['29.34%', '.659165'], ['35.61%', '.576173'], ['40.7%', '.505087'],
          ['44.93%', '.443868'], ['48.65%', '.390473'], ['52.18%', '.34286'],
          ['55.86%', '.298989'], ['60.03%', '.256817'], ['65.03%', '.214304'],
          ['71.19%', '.169407'], ['78.85%', '.120085'], ['88.34%', '.0642963'],
          ['100%', '0']
        ])
      ]
    ],
    [['.gxbkCd:before', '.taUyAc:before'], [linear('180deg', [['50%', '0'], ['75%', '.6'], ['', '#000']])]],
    [['.QlX6kb:before'], [linear('to right', [['', 'transparent'], ['90%', '#000']])]]
  ];

  const underOledCare = (selectors) => selectors.map((sel) => `html.oled-theme-active ${sel}`).join(',\n');
  const rules = [];
  for (const [selectors, layers, includeLegacy = true] of gradients) {
    const under = underOledCare(selectors);
    const variants = includeLegacy ? ['legacy', 'prefixed', 'standard'] : ['prefixed', 'standard'];
    for (const variant of variants) {
      const images = layers.map((layer) => layer[variant]).join(',');
      rules.push(`${under} { background-image: ${images} !important; }`);
    }
  }

  // Shorts tile fade and opaque fills under scrolled channel rows and posts.
  rules.push(`${underOledCare(['.bel0Db'])} { background-image: linear-gradient(to bottom,transparent 50%,#000 100%) !important; }`);
  const fills = [
    '.Vdm04.IFZMkd:before',
    '.Vdm04.KECKYc:before',
    '.Vdm04.KWY3Me:before',
    '.Vdm04.KWY3Me.dhkBlb:before',
    '.Vdm04.RHayA:before',
    '.Vdm04.RHayA.dhkBlb:before',
    '.Vdm04.ZQBeUc:before',
    '.Vdm04.ZQBeUc.dhkBlb:before',
    '.Vdm04.awrNff:before',
    '.Vdm04.fB5tAb:before',
    '.Vdm04.fB5tAb.dhkBlb:before',
    '.Vdm04.jxtlY:before',
    '.IF1t9e',
    // Any page with a thumbnail URL. Placeholders and loading skeletons keep their grey.
    'ytlr-thumbnail-details[style*="url("]:not(.foxtended-pfix-cleared)'
  ];
  rules.push(`${underOledCare(fills)} { background-color: #000 !important; }`);
  return rules.join('\n');
}

function initGlobalStyles() {
  // Static stylesheet — written once, never rebuilt. Toggling a class on the
  // <html> element activates/deactivates each section. We use documentElement
  // rather than body because YouTube's leanback app rewrites body.className
  // on tab navigation (Home → Gaming, etc.) and would wipe our toggles.
  // .foxtended-hide-controls stays on body because it's owned by play/pause logic,
  // not config — YouTube never touches it.
  const style = createElement('style');
  style.textContent = `
        html.foxtended-oled-blackout .webOs-watch { display: none !important; }
        html.foxtended-audio-only video { visibility: hidden !important; }

        html.foxtended-hide-logo ytlr-redux-connect-ytlr-logo-entity,
        html.foxtended-hide-logo ytlr-logo-entity { visibility: hidden !important; }

        body.foxtended-hide-controls .GLc3cc,
        body.foxtended-hide-controls .webOs-watch,
        body.foxtended-hide-controls .ytLrWatchDefaultShadow,
        body.foxtended-hide-controls [idomkey='shadow'],
        body.foxtended-hide-controls .ytLrWatchDefault2025Shadow { opacity: 0 !important; }

        /* OLED-care mode — written once, toggled by html.oled-theme-active.
           Gated on <html> rather than <body> because YouTube's leanback app
           rewrites body.className on tab navigation and panel dialogs, which
           would wipe a body-class gate and silently disable these rules.
           Same reason foxtended-hide-logo / foxtended-remove-borders
           already live on documentElement.

           The shelf backdrop's opacity is a rule of its own in
           <style id="foxtended-oled-opacity"> (syncOledShelfOpacity), so a
           videoShelfOpacity slider tick never rebuilds this block; the
           conditional rules sit under html.oled-transparent-shelf. */
        html.oled-theme-active #container,
        html.oled-theme-active .ytLrGuideResponseMask,
        html.oled-theme-active .geClSe,
        html.oled-theme-active .hsdF6b,
        html.oled-theme-active .ytLrAnimatedOverlayContainer,
        html.oled-theme-active .ZghAqf,
        html.oled-theme-active .RAE3Re .AmQJbe,
        html.oled-theme-active .tVp1L,
        html.oled-theme-active .DnwJH,
        html.oled-theme-active .qRdzpd.stQChb .TYE3Ed,
        html.oled-theme-active .k82tDb { background-color: #000 !important; }
        html.oled-theme-active .ytLrGuideResponseGradient { display: none; }
        html.oled-theme-active .iha0pc { color: #000 !important; }
        html.oled-theme-active .p0DeOc { background-color: #000 !important; background-image: none !important; }
        html.oled-theme-active ytlr-player-focus-ring { border: 0.375rem solid rgb(200, 200, 200) !important; }
        html.oled-theme-active ytlr-surface-page { background-image: none !important; background-color: #000 !important; }
        html.oled-theme-active.oled-transparent-shelf .UGcxnc .dxLAmd,
        html.oled-theme-active.oled-transparent-shelf .UGcxnc .Dc2Zic .JkDfAc { background-color: rgba(0, 0, 0, 0) !important; }

        /* OLED-Care gradients and fills from YouTube TV */
        ${oledGradientCss()}

        /* The .app-quality-root rules below restyle YouTube's low-memory
           black boxes. With Remove Black Text Boxes on (app-quality-fix.js)
           the class is off <body> and the boxes are gone, so they apply only
           with it off. */
        /* Titles over more than one line: less space around each line in
           those boxes. Always on, no setting (it was Fix Multiline Titles). */
        .app-quality-root .SK1srf .WVWtef,
        .app-quality-root .SK1srf .niS3yd {
            padding-bottom: 0.37vh !important;
            padding-top: 0.37vh !important;
        }

        html.foxtended-remove-borders yt-formatted-string,
        html.foxtended-remove-borders .style-scope.ytd-rich-grid-media,
        html.foxtended-remove-borders #video-title,
        html.foxtended-remove-borders #metadata-line,
        html.foxtended-remove-borders .ytd-video-meta-block {
            background-color: transparent !important;
            background: none !important;
            box-shadow: none !important;
        }
        html.foxtended-remove-borders #details.ytd-rich-grid-media {
            background-color: transparent !important;
            margin-top: 4px !important;
        }
        html.foxtended-remove-borders ytd-thumbnail,
        html.foxtended-remove-borders .ytd-searchbox,
        html.foxtended-remove-borders .ytp-videowall-still-info-bg {
            background-color: transparent !important;
        }
        html.foxtended-remove-borders .app-quality-root .boSXqb .QFqCxd:before,
        html.foxtended-remove-borders .app-quality-root .V7jTHe,
        html.foxtended-remove-borders .app-quality-root .g6XRz,
        html.foxtended-remove-borders .app-quality-root .UGcxnc .sjENQb {
            background-color: transparent !important;
        }
        html.foxtended-remove-borders .ltewod.BZ345e { background-color: #f1f1f1 !important; }
        /* The player's left (channel, description, subscribe) and middle (previous,
           next) buttons: YouTube draws them itself, solid in memory saving and
           faintly white without it. A focused one turns into .lu66D.zylon-focus,
           its white highlight, and is left alone. (#158) */
        html.foxtended-remove-borders ytlr-player-actions-container yt-button-container.CgA6bd.UMztjd:not(.zylon-focus),
        html.foxtended-remove-borders .MIiKQd.CgA6bd,
        html.foxtended-remove-borders .clJQEe,
        html.foxtended-remove-borders .dySudf,
        html.foxtended-remove-borders .ltewod {
            background-color: rgba(45, 45, 45, 0.45) !important;
            background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.12) 0%, rgba(255, 255, 255, 0) 100%) !important;
            box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3) !important;
        }

        body .ytLrWatchDefaultShadow,
        body [idomkey='shadow'] {
            display: block !important;
            height: 100% !important;
            width: 100% !important;
            pointer-events: none !important;
            position: absolute !important;
            background-image: linear-gradient(to bottom, rgba(0, 0, 0, 0) 0, rgba(0, 0, 0, 0.8) 90%) !important;
            background-color: rgba(0, 0, 0, 0.3) !important;
        }
        body .ytLrWatchDefault2025Shadow { background-color: rgba(11, 11, 11, 0.5) !important; }

        /* Disable Animations. Scoped to YouTube's own app root, so the settings
           panel, notifications and the clock (all on <body>) keep theirs.
           Near-zero durations rather than "none": a transitionend or
           animationend that YouTube waits for still fires, just at once.
           Chrome 38 (webOS 3) only knows the -webkit- animation properties. */
        html.foxtended-no-animations ytlr-app,
        html.foxtended-no-animations ytlr-app *,
        html.foxtended-no-animations ytlr-app *:before,
        html.foxtended-no-animations ytlr-app *:after {
            -webkit-transition-duration: 0.01ms !important;
            transition-duration: 0.01ms !important;
            -webkit-transition-delay: 0s !important;
            transition-delay: 0s !important;
            -webkit-animation-duration: 0.01ms !important;
            animation-duration: 0.01ms !important;
            -webkit-animation-delay: 0s !important;
            animation-delay: 0s !important;
            -webkit-animation-iteration-count: 1 !important;
            animation-iteration-count: 1 !important;
            scroll-behavior: auto !important;
        }

        /* Hide Recommended Videos (adblock.js): with the rows gone the pivot
           under the player keeps its grey skeleton tiles up for good. */
        html.foxtended-hide-recommended ytlr-pivot ytlr-ghost-surface { display: none !important; }
    `;
  document.head.appendChild(style);

  const syncClass = (cls, key) => document.documentElement.classList.toggle(cls, !!configRead(key));
  const CLASS_KEYS = {
    'foxtended-remove-borders': 'removeBlackBorders',
    'foxtended-no-animations': 'disableAnimations',
    'foxtended-hide-recommended': 'hideRecommendedVideos'
  };
  for (const [cls, key] of Object.entries(CLASS_KEYS)) {
    syncClass(cls, key);
    configAddChangeListener(key, () => syncClass(cls, key));
  }
}

const LOGO_URLS = {
  'logo-orange': logoOrangeUrl,
  'logo-blue': logoBlueUrl,
  'logo-red': logoRedUrl,
  'logo-dark': logoDarkUrl
};

/** The logo variant for the current theme: one of the LOGO_URLS keys. */
function currentLogoVariant() {
  const theme = configRead('uiTheme');
  return configRead('enableOledCareMode') ? 'logo-dark'
    : theme === 'classic-red' ? 'logo-red'
      : theme === 'fox' ? 'logo-orange'
        : 'logo-blue';
}

// The shelf backdrop's opacity, written as a rule of its own rather than a CSS
// custom property: Chromium 38 (webOS 3) has no var() and dropped the whole
// declaration, leaving the shelf un-blacked. From mirijanristic's fork.
function syncOledShelfOpacity() {
  const opacityVal = configRead('videoShelfOpacity');
  let style = document.getElementById('foxtended-oled-opacity');
  if (!style) {
    style = document.createElement('style');
    style.id = 'foxtended-oled-opacity';
    (document.head || document.documentElement).appendChild(style);
  }
  style.textContent = `html.oled-theme-active .Jx9xPc { background-color: rgba(0, 0, 0, ${opacityVal / 100}) !important; }`;
  document.documentElement.classList.toggle('oled-transparent-shelf', opacityVal > 50);
}

function applyOledMode(enabled) {
  // All the OLED rules now live in initGlobalStyles() as static CSS gated by
  // html.oled-theme-active. We toggle on documentElement (not body) because
  // YouTube rewrites body.className on navigation/panel transitions — a body
  // gate would silently drop OLED whenever YT touched the class string.
  setNotificationOled(enabled);

  document.documentElement.classList.toggle('oled-theme-active', !!enabled);
  if (enabled) syncOledShelfOpacity();
  else document.documentElement.classList.remove('oled-transparent-shelf');

  syncPointerButtonTheme();
}

function applyTheme(theme) {
  setNotificationTheme(theme);
  syncPointerButtonTheme();
}

// The key that opens the settings panel, one that does so on Home first. With
// none bound (the viewer gave the menu key another action), Green opens it
// again; `announce` says so in a toast. Runs at start and whenever the panel
// closes, so a binding changed in the panel takes effect without a restart.
function ensureMenuKey(announce) {
  const key = shortcutKeys.find(k => pressOutside(k) === 'config_menu') || shortcutKeys.find(k => shortcutCache[k] === 'config_menu');
  if (key) return key;
  console.warn('[UI] No menu keybind found. Forcing Green button to Open Settings.');
  configWrite('shortcut_key_green', 'config_menu');
  if (announce) showNotification(menuKeyHint('green'));
  return 'green';
}

const menuKeyHint = (key) => `Press [${key.toUpperCase()}] ${pressOutside(key) === 'config_menu' ? '' : 'in a video '}to open the settings`;

const startupMenuKey = ensureMenuKey(false);

// --- Start-up ---
initGlobalStyles();
initVideoQuality();
initLogoStyle();
initMathLetters();
initPlaybackSpeed();

// Initial apply (will skip UI elements if they don't exist yet, but handle global styles)
applyOledMode(configRead('enableOledCareMode'));
configAddChangeListener('enableOledCareMode', (evt) => applyOledMode(evt.detail.newValue));

// The Fox theme is this app's default. An install that already stored the
// old default (blue) is moved to it once; after that the choice is the
// viewer's.
if (!configRead('foxThemeApplied')) {
  configWrite('foxThemeApplied', true);
  if (configRead('uiTheme') === 'blue-force-field') configWrite('uiTheme', 'fox');
}

applyTheme(configRead('uiTheme'));
configAddChangeListener('uiTheme', (evt) => applyTheme(evt.detail.newValue));

// Tracking Block is gated on Ad Blocking, so its network hooks follow it.
configAddChangeListener('enableAdBlock', () => syncTrackingBlock());

function syncTrackingBlock() {
  // Greyed out in the panel while Ad Blocking is off, so off then as well.
  if (configRead('enableAdBlock') && configRead('enableTrackingBlock')) initTrackingBlock();
  else destroyTrackingBlock();
}

configAddChangeListener('enableTrackingBlock', syncTrackingBlock);

configAddChangeListener('videoShelfOpacity', () => {
  // Cheap update — rewrites the one-rule opacity <style> and toggles the
  // transparent-shelf class. No rebuild of the global stylesheet.
  if (configRead('enableOledCareMode')) syncOledShelfOpacity();
});

// --- UI Brightness ---
//
// A dark layer over the browse UI (home, search, channels...), never over the
// watch page or Shorts, so the video itself is not dimmed. It lets every
// pointer event through, and it sits under the settings panel, notifications,
// the clock and the pointer button (ui.css), so only YouTube's own UI dims.
let dimOverlay = null;
function syncUiBrightness() {
  const brightness = Number(configRead('uiBrightness')) || 100;
  const on = brightness < 100 && !isWatchPage() && !isShortsPage();
  if (!on) {
    if (dimOverlay) dimOverlay.style.display = 'none';
    return;
  }
  if (!dimOverlay) {
    if (!document.body) return;
    dimOverlay = createElement('div', { id: 'foxtended-dim-overlay' });
    document.body.appendChild(dimOverlay);
  }
  dimOverlay.style.opacity = String((100 - Math.max(0, brightness)) / 100);
  dimOverlay.style.display = 'block';
}
configAddChangeListener('uiBrightness', syncUiBrightness);
window.addEventListener('foxtended-page-update', syncUiBrightness);

// --- Settings button for the Magic Remote pointer ---
//
// Remotes with no colour buttons (the LG MR26, NicholasBly/youtube-webos#189)
// had no way into the panel. A fox button in the top-right corner (the logo
// and colours of the current theme, see syncPointerButtonTheme) shows while
// the pointer is in use - on a real move, never on its own - and fades a few
// seconds after the last one, or as soon as webOS hides the pointer. A click
// opens the settings. It is a plain <div> with no tabindex (tabIndex
// -1) and takes no focus on click, so neither D-pad navigation nor YouTube's
// focus model can ever land on it.
const POINTER_BUTTON_HIDE_MS = 4000;
let pointerButtonTimer = 0;
let lastPointerX = -1;
let lastPointerY = -1;

function hidePointerButton() {
  clearTimeout(pointerButtonTimer);
  if (pointerButton) pointerButton.classList.remove('foxtended-visible');
}

function createPointerButton() {
  const swallow = (evt) => { evt.preventDefault(); evt.stopPropagation(); };
  const btn = createElement('div', {
    id: 'foxtended-pointer-btn',
    title: 'YouTube Foxtended settings',
    events: {
      // preventDefault keeps focus where it is (no blur of the panel's row).
      mousedown: swallow,
      mouseup: swallow,
      click: (evt) => {
        swallow(evt);
        showOptionsPanel(true);
      }
    }
  }, createElement('img', { src: logoOrangeUrl, alt: '' }));
  btn.setAttribute('role', 'button');
  document.body.appendChild(btn);
  pointerButton = btn;
  syncPointerButtonTheme();
  return btn;
}

// The button follows the panel's theme: the same logo variant as the panel
// heading, and a class per variant for the ring and hover colours in ui.css.
function syncPointerButtonTheme() {
  if (!pointerButton) return;
  const variant = currentLogoVariant();
  for (const key of Object.keys(LOGO_URLS)) pointerButton.classList.toggle(`foxtended-${key}`, key === variant);
  const img = pointerButton.firstChild;
  if (img && img.getAttribute('src') !== LOGO_URLS[variant]) img.setAttribute('src', LOGO_URLS[variant]);
}

function showPointerButton() {
  // Not over the settings, which have a Close button there.
  if (!configRead('pointerSettingsButton') || !document.body || optionsPanelVisible) return;
  if (!pointerButton) pointerButton = createPointerButton();
  pointerButton.classList.toggle('foxtended-below-clock', configRead('clockMode') !== 'off');
  pointerButton.classList.add('foxtended-visible');
  clearTimeout(pointerButtonTimer);
  pointerButtonTimer = setTimeout(hidePointerButton, POINTER_BUTTON_HIDE_MS);
}

document.addEventListener('mousemove', (evt) => {
  // Chrome sends a synthetic mousemove with unchanged coordinates when the
  // page scrolls under a resting pointer; only a real move counts.
  if (evt.clientX === lastPointerX && evt.clientY === lastPointerY) return;
  lastPointerX = evt.clientX;
  lastPointerY = evt.clientY;
  showPointerButton();
}, true);
// webOS reports the pointer appearing and disappearing (it hides on a D-pad
// press or after a few idle seconds).
document.addEventListener('cursorStateChange', (evt) => {
  if (evt.detail && evt.detail.visibility === false) hidePointerButton();
});
window.addEventListener('keydown', (evt) => {
  if (evt.keyCode in ARROW_KEY_CODE) hidePointerButton();
}, true);
// Picking a video with the pointer must not leave the button over it.
window.addEventListener('foxtended-page-update', (evt) => {
  if (evt.detail.isWatch || evt.detail.isShorts) hidePointerButton();
});
configAddChangeListener('pointerSettingsButton', (evt) => { if (!evt.detail.newValue) hidePointerButton(); });

// The AI label and Most Replayed lookups ask as YouTube's web client, whose
// version YouTube may stop taking (web-client.js).
onWebClientRefused(() => showNotification('YouTube refused the AI label and Most Replayed lookups: the app needs an update', 8000));

// Apply initial states on boot
syncUiBrightness();
syncTrackingBlock();

// Startup hint. It used to fire a fixed 2s after the script loaded and stay
// 3s, so on a TV still showing the splash or the account picker it came and
// went unseen. Wait instead until YouTube shows a real page (a
// WEB_PAGE_TYPE_* class on <body> that is not the account selector), then
// show it a little longer. Gives up waiting after 30s and shows it anyway.
(function showStartupHint() {
  const startedAt = Date.now();
  const pageReady = () => {
    const cls = (document.body && document.body.className) || '';
    return cls.indexOf('WEB_PAGE_TYPE_') !== -1 && cls.indexOf(SELECTORS.ACCOUNT_SELECTOR) === -1;
  };
  const check = () => {
    if (pageReady() || Date.now() - startedAt > 30000) {
      // The key bound at start (a viewer may have moved the menu off Green).
      const hint = menuKeyHint(startupMenuKey);
      setTimeout(() => showNotification(hint, 6000), 1000);
      return;
    }
    setTimeout(check, 500);
  };
  setTimeout(check, 1000);
})();
