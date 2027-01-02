import { configAddChangeListener, configRead, configWrite, otherKeys, outsideActions, shortcutActions } from './config.js';
import './ui.css';
import './auto-login.js';
import './return-dislike.js';
import { initVideoQuality } from './video-quality.js';
import { initLogoStyle } from './logo-style.js';
import { initMathLetters } from './math-letters.js';
import { initPlaybackSpeed, stepSpeed, resetSpeed, toggleSpeed, toggleFixedSpeed, moveReload } from './playback-speed.js';
import { toggleChannelWhitelist, titleTrayChannel, jointName } from './sponsorblock-extras.js';
import { formatTime } from './sponsorblock-labels.js';
import { toggleAudioOnly } from './audio-only.js';
import { sendKey, isPointerOk, isWindowOpen, REMOTE_KEYS, COLOR_CODE_MAP, isWatchPage, isShortsPage, isSearchPage, SELECTORS, getVideo, SYNTHETIC_KEY_FLAG, isSyntheticKeyEcho, isAutoplayOn, isGuestMode, isLiveStream, openVideoId, rendererChapterStarts, rendererChapters } from './utils.js';
import { initTrackingBlock, destroyTrackingBlock, isChatHidden, listSettings, toggleHidden } from './adblock.js';
import { showsHidden } from './feed-filters.js';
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
import { clearQueue, nextFromQueue, orderQueue, playNextInQueue, playQueued, queuedVideos } from './video-queue.js';
import { setStop, stopsAtEnd, toggleRepeat, toggleStop } from './repeat-video.js';
import { onWebClientRefused } from './web-client.js';
import { ResolveCommandRegistry } from './app_api/index';
import { closeSearchOverVideo } from './search-over-video.js';
import { backToVideo, openPage } from './open-page.js';
import { continueVideo } from './continue-video.js';
import { countPress, lastPressAt, noteUse, POINTER_CODES, whenLeftAlone } from './viewer-presses.js';
import { playingVideo } from './preview-fix.js';
import { holdNextShort } from './next-short.js';
import { endPreview } from './mute-previews.js';

// YouTube puts every element that scrolls back to its top (a capture "scroll"
// listener on window). For the app's own windows and lists the event is stopped
// here before YouTube's listener sees it, when this one comes first.
const OWN_SCROLLERS = '.foxtended-ui-container, .foxtended-dialog-backdrop, .foxtended-chapter-list';
window.addEventListener('scroll', (evt) => {
  const target = evt.target;
  if (target instanceof Element && target.closest(OWN_SCROLLERS)) evt.stopImmediatePropagation();
}, true);
// YouTube's listener can also be registered first (a fresh install's first
// start). So a write to an own scroller's scrollTop or scrollLeft during that
// scroller's own scroll event is dropped too; the app itself never scrolls
// there. Chrome before 43 has these on each element, not on the prototype:
// there only the listener above holds.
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

// The Magic Remote's wheel over the settings rolls their list. The event ends
// here, on window, before YouTube's listener on document turns each notch into
// an Up or Down key.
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
// Burst actions skip the debounce, so that seeks can be repeated quickly, but
// not the second code that one press of a colour button sends in the same tick
// (red 403/166, green 404/172, yellow 405/170, blue 406/167/191). No remote
// repeats inside 50 ms, so a held seek key keeps seeking.
const BURST_DUPLICATE_MS = 50;
// Where two quick taps mean two. A switch, or Skip, tapped again because the TV
// did not answer is meant once: twice would undo it, or go on to the highlight.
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

// Made when the settings are first opened.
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
// The number and colour keys. One of these has to open the settings: otherKeys may not reach the app.
const shortcutKeys = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'red', 'green', 'yellow', 'blue'];

const cachedSelectors = {
  comments: null,
  description: null,
  save: null
};

// The selectors to try for a button, in this order.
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

// The first of `selectors` that finds something. It is kept, and tried first
// the next time.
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

// A player button found by what it does (its icon or the panel it opens), as
// its label and class change with the UI language and YouTube's builds.
const panelTargetOf = (d) => d.command && d.command.changeEngagementPanelVisibilityAction && d.command.changeEngagementPanelVisibilityAction.targetId;
const iconTypeOf = (d) => (d.icon && d.icon.iconType) || d.iconName || '';
const isCommentsButton = (d) => iconTypeOf(d) === 'COMMENT' || panelTargetOf(d) === 'comment-item-section';
const isDescriptionButton = (d) => panelTargetOf(d) === 'video-description-ep-identifier';
const isSaveButton = (d) => iconTypeOf(d).indexOf('BOOKMARK') === 0;

function findPlayerButton(match) {
  // A Short has a row of its own, of YouTube's newer buttons.
  const renderers = document.querySelectorAll('ytlr-player-actions-container ytlr-button-renderer, ytlr-reel-action-bar-view-model ytlr-button-view-model');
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
  show_hidden: 'GLOBAL',
  chapter_skip: 'VIDEO',
  chapter_skip_prev: 'VIDEO',
  chapter_list: 'VIDEO',
  seek_15_fwd: 'VIDEO',
  seek_15_back: 'VIDEO',
  start_over: 'VIDEO',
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

const simulateBack = () => { sendKey(REMOTE_KEYS.BACK); };

// YouTube's engagement panel (comments, description and the like) comes in one
// of two shells, depending on its type.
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

// The colour of a key code, whichever of its codes the remote sends
// (REMOTE_KEYS in utils.js).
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

// The channel of the video being watched, as the player names it, or ''. webOS
// 25 leaves the player's author empty: then the first item of the title tray's
// metadata line.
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

// Left on, the app would come back black: it keeps running behind another app
// and, with Quick Start+, while the TV is off. LG's voice search only blurs it.
document.addEventListener('visibilitychange', () => { if (document.hidden) endOledBlackout(); });

function showOptionsPanel(visible) {
  if (panelInitBlock) {
    return;
  }
  if (visible === undefined || visible === null) visible = true;

  // On the account selector the previous account's settings are still loaded:
  // with per-account settings a change there would land in that account's, not
  // in the one chosen next.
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
        jointName,
        logo: () => LOGO_URLS[currentLogoVariant()],
        repeats: () => keyRepeats,
        // The first coloured one, also when a number opens them too.
        menuKey: () => {
          const colours = { red: '#e5383b', green: '#2fae4e', yellow: '#f5c518', blue: '#2f6fe0' };
          return colours[shortcutKeys.find((k) => colours[k] && (shortcutCache[k] === 'config_menu' || outsideCache[k] === 'config_menu'))] || '';
        }
      });
      document.body.appendChild(optionsPanel);
    }

    hidePointerButton();
    optionsPanel.show(true);
    lastSafeFocus = optionsPanel;
    optionsPanelVisible = true;
    holdNextShort(true);
    endPreview();
    listSettingsBefore = listSettings();
  } else if (!visible && optionsPanelVisible && optionsPanel) {
    optionsPanel.show(false);
    optionsPanel.blur();
    optionsPanelVisible = false;
    holdNextShort(false);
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
    if (listSettings() !== listSettingsBefore) reloadLists();
  }
}

/** Drops the pages YouTube keeps, and loads the open one again if it lists videos. */
const reloadLists = () => dropKeptPages(document.body.classList.contains('WEB_PAGE_TYPE_BROWSE') || isSearchPage());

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
  // element and its source still decide. The first id read is kept, so that a
  // later different one is a change.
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
// The queue in it is the account's before: a row being moved has no place in the new one's.
window.addEventListener('foxtended-profile-change', () => {
  if (listPopup) listPopup.from = -1;
  closeList();
});

/**
 * The chapters' start times in seconds, from the bar renderer's data
 * (chapters[].start). Fallback: the widths of the bar's chapter elements. They
 * are whole pixels, so a few seconds off on a short video, and on a long one
 * the bar draws only some of the chapters.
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
 * The community's chapters (sponsorblock.js communityChapters) with Use Community Chapters on; [] otherwise.
 * On a video with no chapters of its own, their starts and ends are what Skip to Next/Previous Chapter stops
 * at.
 */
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

// Shared by Skip to Next/Previous Chapter and Show Chapters: the Enter that
// makes the player load its chapter bar is sent once per video.
const chapterLoad = { loading: null, hasForced: false, lastBase: null, lastId: null };

/**
 * The video and its chapter bar's elements. With no bar on the page, the first
 * call for a video sends an Enter, as the player's controls load it, and waits;
 * `closeForcedControls` puts those controls away again. Null when there is
 * nothing to do: no video, Shorts, a lookup already waiting, or another
 * playback by its end.
 */
async function loadChapters() {
  if (isShortsPage()) return null;
  // A press during the wait below would find no chapters yet.
  if (chapterLoad.loading) return null;
  const video = getVideo();
  if (!video || !video.duration) return null;

  // Another video: another address or source, or another id. One the player
  // cannot give now is no change (the last one stays).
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
    return bar.children;
  };

  let chapterEls = getChapterEls();

  // An Enter has the player load the chapters. Not with a panel open (comments,
  // description), the controls up already or the video over: there it would be OK on
  // what has the focus (Like, Subscribe).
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
      prevChapterStart = currentChapterStart;
      currentChapterStart = startTimestamp;
    } else {
      // Passed current time
      break;
    }
  }

  // Back to the start of the chapter playing; within its first 3 s, to the one before.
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
// The open list: { box, hint, rows, index, pick, moved, from, closed, ask, asked }, or null.
// `from` is where the row that is being moved was picked up, -1 with none.
let listPopup = null;
// OK pressed on a row that can be moved, until it is let go: { at, last, timer }
// as for a colour key (waitForHold), no timer once the press does nothing more.
// It outlasts the list: closed with OK down, the rest of the press is held back.
let okDown = null;
// As long as YouTube's own long press on a tile.
const LIST_HOLD_MS = 500;

function selectListRow(index) {
  const { box, rows } = listPopup;
  if (rows[listPopup.index]) rows[listPopup.index].classList.remove('selected');
  listPopup.index = index;
  const row = rows[index];
  row.classList.add('selected');
  if (index) askFirstRow(false);
  showListHint();
  // Scrolled by hand, as scrollIntoView takes no options before Chrome 61. From
  // the boxes, not offsetTop: rows are fractions of a pixel high, and whole
  // pixels would leave a row's bottom out of sight.
  const list = box.querySelector('.foxtended-chapter-rows');
  const listBox = list.getBoundingClientRect();
  const rowBox = row.getBoundingClientRect();
  if (rowBox.top < listBox.top) list.scrollTop -= Math.ceil(listBox.top - rowBox.top);
  else if (rowBox.bottom > listBox.bottom) list.scrollTop += Math.ceil(rowBox.bottom - listBox.bottom);
}

/** An OK still down does nothing more, held on or let go. */
function endListOk() {
  if (!okDown) return;
  clearTimeout(okDown.timer);
  okDown.timer = null;
}

/** Closes the list. A row being moved stays where it is by then. */
function closeList() {
  if (!listPopup) return;
  if (listPopup.from !== -1) putListRowDown();
  endListOk();
  const { box, closed } = listPopup;
  listPopup = null;
  box.remove();
  if (closed) closed();
}

/** The first row of a list with `ask` asks for a second OK, until another row is chosen. */
function askFirstRow(on) {
  if (!listPopup.ask || !!listPopup.asked === on) return;
  listPopup.asked = on;
  listPopup.rows[0].lastChild.textContent = on ? listPopup.ask.again : listPopup.ask.text;
}

function pickListRow(index) {
  const { pick, ask, asked } = listPopup;
  if (ask && !index && !asked) {
    if (listPopup.index) selectListRow(0);
    askFirstRow(true);
    return;
  }
  closeList();
  pick(index);
}

// --- Its rows moved: OK held picks one up, Up and Down move it, OK puts it down ---
/** Whether the list's rows can be moved: all but the first one, and only where there are two of them. */
const canMoveRows = () => !!listPopup.moved && listPopup.rows.length > 2;

/** How to move the selected row. Not on the first one, which stays where it is. */
function showListHint() {
  const { hint, from, index } = listPopup;
  if (canMoveRows()) hint.textContent = from !== -1 ? 'Up, Down: move. OK: done' : index ? 'Hold OK to move' : '';
}

/** OK has been down for its time: the selected row is picked up. */
function pickListRowUp() {
  endListOk();
  listPopup.from = listPopup.index;
  listPopup.rows[listPopup.index].classList.add('moving');
  showListHint();
}

/** Moves the picked-up row to `index`; the numbers stay in their order. */
function moveListRow(index) {
  const { rows } = listPopup;
  const row = rows.splice(listPopup.index, 1)[0];
  rows.splice(index, 0, row);
  row.parentNode.insertBefore(row, rows[index + 1] || null);
  for (let i = 1; i < rows.length; i++) rows[i].firstChild.textContent = String(i);
  selectListRow(index);
}

function putListRowDown() {
  const { rows, index, from, moved } = listPopup;
  listPopup.from = -1;
  rows[index].classList.remove('moving');
  showListHint();
  moved(from, index);
}

/** Up, Down or a notch of the wheel: the next row is selected, or the one picked up goes there. */
function stepList(step) {
  endListOk();
  const moving = listPopup.from !== -1;
  const index = listPopup.index + step;
  if (index < (moving ? 1 : 0) || index >= listPopup.rows.length) return;
  if (moving) moveListRow(index); else selectListRow(index);
}

/** A click on a row: with one picked up, that is put down instead. */
function takeListRow(index) {
  if (listPopup.from !== -1) putListRowDown(); else pickListRow(index);
}

function listOkDown(evt) {
  if (okDown && isStillDown(okDown)) return;
  okDown = null;
  // Down since before the list opened.
  if (keyRepeats) return;
  if (listPopup.from === -1 && (!canMoveRows() || !listPopup.index)) {
    pickListRow(listPopup.index);
    swallowHeldKey();
    return;
  }
  okDown = { at: evt.timeStamp, last: Date.now(), timer: null };
  if (listPopup.from !== -1) putListRowDown();
  else waitForHold(okDown, LIST_HOLD_MS, pickListRowUp);
}

function listOkUp(evt) {
  if (!okDown) return;
  if (wasHeld(okDown, evt, LIST_HOLD_MS)) pickListRowUp();
  const { timer } = okDown;
  clearTimeout(timer);
  okDown = null;
  if (timer) pickListRow(listPopup.index);
}

/** With the list closed: whether this is the rest of an OK that was down on it, which is not for the tile below. */
function isRestOfOk(evt) {
  if (!okDown || evt.keyCode !== REMOTE_KEYS.ENTER.code) return false;
  const isUp = evt.type === 'keyup';
  if (!isUp && isStillDown(okDown)) return true;
  okDown = null;
  return isUp;
}

/**
 * Opens a list with a row for each of `items` ({ mark, text }), the one at
 * `selected` chosen first. pick(index) runs for the row taken, once the list
 * has closed; closed() whenever it closes. With moved(from, to) the rows after
 * the first can be moved, and it runs when one is put down. With `again`, what
 * the first row says then, that row is taken at the second OK. Returns the rows.
 */
function showList({ title, className, items, selected, pick, moved, closed, again }) {
  const theme = configRead('uiTheme');
  const rows = items.map((item) => createElement('div', {
    className: 'foxtended-chapter-row',
    events: { click: (evt) => { if (listPopup) takeListRow(listPopup.rows.indexOf(evt.currentTarget)); } }
  }, createElement('span', { className: 'foxtended-chapter-time', text: item.mark }),
  createElement('span', { className: 'foxtended-chapter-name', text: item.text })));
  const hint = createElement('span', { className: 'foxtended-chapter-hint' });
  const box = createElement('div', {
    className: `foxtended-chapter-list ${className}` +
      (configRead('enableOledCareMode') ? ' oled-care' : '') +
      (theme === 'classic-red' || theme === 'fox' ? ` theme-${theme}` : '')
  }, createElement('div', { className: 'foxtended-chapter-title' }, createElement('span', { text: title }), hint),
  createElement('div', { className: 'foxtended-chapter-rows' }, ...rows));
  document.body.appendChild(box);
  endPreview();
  listPopup = { box, hint, rows, index: -1, pick, moved, from: -1, closed, ask: again && { text: items[0].text, again } };
  selectListRow(selected);
  return rows;
}

/** Show the queue: Clear queue, then its videos, next first; OK plays one, held it moves it. The same key again closes it. */
function showQueueList() {
  swallowHeldKey();
  if (listPopup) { closeList(); return; }
  const videos = queuedVideos();
  if (!videos.length) { showNotification('The queue is empty'); return; }
  showList({
    title: `Queue (${videos.length})`,
    className: 'foxtended-queue-list',
    items: [{ mark: '', text: 'Clear queue' }].concat(videos.map((video, i) => ({ mark: String(i + 1), text: video.title }))),
    // The first video, so a quick OK clears nothing.
    selected: 1,
    again: 'Clear queue: press OK again',
    pick: (index) => { if (index) playQueued(videos[index - 1].videoId); else clearQueue(); },
    moved: (from, to) => {
      videos.splice(to - 1, 0, videos.splice(from - 1, 1)[0]);
      orderQueue(videos.map((video) => video.videoId));
    }
  });
}

// --- Show chapters ---
/**
 * What Show Chapters lists, in order: the video's own chapters (from the bar's
 * widths, unnamed, when its data has no start times), or with none the
 * community's.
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
  // Its key is held back until released: its repeats and its keyup never reach
  // YouTube.
  swallowHeldKey();
  if (listPopup) { closeList(); return; }
  const loaded = await loadChapters();
  if (!loaded) return;
  const { video, chapterEls, wasForcedNow, closeForcedControls } = loaded;
  const items = chapterListItems(video, chapterEls);
  // Its Back is the mod's own: the list lets it through to the player.
  if (wasForcedNow) closeForcedControls();
  if (!items.length) { showNotification('No chapters found'); return; }
  // The settings panel or the queue opened during the lookup: it keeps the keys.
  if (optionsPanelVisible || listPopup) return;
  openChapterList(video, items);
}

/**
 * A list's keys, ahead of YouTube's: Up/Down move, OK takes the selected row,
 * or held picks it up, Back closes or puts a picked-up row back where it was,
 * Left/Right do nothing (they would seek). The key that closed the list is held
 * back until released. Keys the app sends itself pass, and so do all others: a
 * bound one still runs its action.
 */
function handleListKey(evt) {
  if (isSyntheticKey(evt)) return;
  if (!listPopup) {
    if (isRestOfOk(evt)) {
      evt.preventDefault();
      evt.stopImmediatePropagation();
    }
    return;
  }
  const code = evt.keyCode;
  const k = REMOTE_KEYS;
  const handled = code === k.UP.code || code === k.DOWN.code || code === k.LEFT.code || code === k.RIGHT.code ||
    code === k.ENTER.code || code === k.BACK.code || code === 27;
  if (!handled) return;
  evt.preventDefault();
  evt.stopImmediatePropagation();
  // The pointer's OK is not for the selected row: the click takes the one pressed.
  if (isPointerOk(evt)) return;
  if (evt.type !== 'keydown') {
    if (code === k.ENTER.code) listOkUp(evt);
    return;
  }
  if (code === k.UP.code) stepList(-1);
  else if (code === k.DOWN.code) stepList(1);
  else if (code === k.ENTER.code) listOkDown(evt);
  else if (code === k.BACK.code || code === 27) {
    if (listPopup.from === -1) closeList();
    else { moveListRow(listPopup.from); putListRowDown(); }
    swallowHeldKey();
  }
}

/**
 * The Magic Remote's wheel while a list is open: a notch down is a Down, up an
 * Up. It ends here, before YouTube and Scroll Wheel Seeks
 * (registered below, after this), so it never seeks behind the list.
 */
function handleListWheel(evt) {
  if (!listPopup || !evt.deltaY) return;
  evt.preventDefault();
  evt.stopImmediatePropagation();
  stepList(evt.deltaY > 0 ? 1 : -1);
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
 * Where the run of presses counts on from: where the video is, or, when
 * SponsorBlock skipped on from the run's last jump, where that jump led.
 * Counted from the segment's end, going back would never get to before the
 * segment, and going on would miss what comes after it.
 */
function seekBase(video) {
  const skip = skipSinceJump();
  return skip ? skip.from : video.currentTime;
}

// Of the video in this run of presses: its length (0: a live stream, or not known), and
// the last place a jump forward goes to.
let seekLength = 0;
let seekEnd = Infinity;
// Seconds left to play there. YouTube's player takes the last second for the end, and a
// press in the last 3 s keeps the comments closed (Comments at the end).
const LEFT_TO_SEE_S = 5;

/**
 * The last place for jumps forward from `from`: LEFT_TO_SEE_S before the end, or before
 * what SponsorBlock skips up to the end. None from behind it: those go past the end.
 */
function lastPlace(video, from, length = seekLength) {
  if (!length) return Infinity;
  const left = LEFT_TO_SEE_S * Math.max(1, video.playbackRate || 1);
  const place = window.sponsorblock ? window.sponsorblock.placeBeforeEnd(left, length) : length - left;
  return from + 1 > place ? Infinity : place;
}

/** Where the presses lead: not past the last place either as the video plays on, nor back from behind it. */
function seekTarget(video) {
  const base = seekBase(video);
  const to = base + pendingSeekOffset;
  return pendingSeekOffset > 0 ? Math.max(base, Math.min(seekEnd, to)) : to;
}

// Since when a key is held, and when its last repeat came.
let heldSince = 0;
let heldAt = 0;
// A held key's pace: a step for each repeat in the first second, then so many steps a
// second, twice as many each second, up to this part of the video a second.
const HOLD_EVEN_MS = 1000;
const HOLD_STEPS_PER_S = 8;
const HOLD_SHARE = 8;
// The most that counts between two repeats: a page that was busy does not leap.
const HOLD_GAP_MS = 300;

/**
 * What a press adds: its step, or for a held key more and more, by how long it is held,
 * as TVs repeat a key at different rates. Always its step without a known length, or
 * with no message to steer by.
 */
function heldSeconds(seconds, held) {
  const now = Date.now();
  const gap = Math.min(now - heldAt, HOLD_GAP_MS);
  heldAt = now;
  if (!held) heldSince = now;
  const since = now - heldSince;
  if (since <= HOLD_EVEN_MS || configRead('disableNotifications')) return seconds;
  const step = Math.abs(seconds);
  const pace = Math.min(step * HOLD_STEPS_PER_S * 2 ** (since / 1000 - 1), seekLength / HOLD_SHARE);
  // In whole 5 s, as every step is.
  return seconds / step * Math.max(step, 5 * Math.round(pace * gap / 5000));
}

/**
 * Where a video that opens, or loads again, starts. Its <video> is empty and
 * says 0 meanwhile; YouTube's player names the place once it has the answer for
 * the video, and says 0 before that. Null when the <video> has a time.
 */
function startingPlace(video) {
  if (video.readyState) return null;
  try { return Number(document.getElementById(SELECTORS.PLAYER_ID).getCurrentTime()) || 0; }
  catch { return null; }
}

/** The length of a video that loads, from YouTube's player: 0 for a live stream, or before it has the answer. */
function loadingLength(video) {
  const player = document.getElementById(SELECTORS.PLAYER_ID);
  try { return isLiveStream(player, video) === false ? Number(player.getDuration()) || 0 : 0; }
  catch { return 0; }
}

/** Where the presses lead on one that loads and would start at `start`. */
function loadingTarget(video, start) {
  // The TV can know the length of one that loads as well: what is missing is the last place.
  if (seekEnd === Infinity) {
    seekLength = loadingLength(video);
    seekEnd = lastPlace(video, start);
  }
  // As on one that plays, a press the other way counts from the last place, or from 0:00.
  pendingSeekOffset = Math.max(-start, Math.min(seekEnd - start, pendingSeekOffset));
  return start + pendingSeekOffset;
}

/** Moves the place a video that loads again for another speed goes on from; null when none does. */
const moveLoading = (video, seconds, newRun) => moveReload(seconds, (from) => lastPlace(video, from, loadingLength(video)), newRun);

/** Has it start at `place` instead. A cued one (Sound only, while paused) waits for Play, which a seek would be. */
function startFrom(place) {
  const player = document.getElementById(SELECTORS.PLAYER_ID);
  if (player.getPlayerState() === 5) player.cueVideoById({ videoId: playbackVideoId(), startSeconds: place });
  else player.seekTo(place, true);
}

/**
 * Where a jump leads, as the seek bar writes it: ' · 12:40'. Nothing for a live
 * stream, or while the video's length or start is not known. One that loads
 * again goes on from `reloadTo`, as its own time says something else until it
 * plays.
 */
function seekPlace(video, reloadTo) {
  if (reloadTo !== null) return ` · ${formatTime(Math.floor(reloadTo))}`;
  const start = startingPlace(video);
  if (start === null ? !isFinite(video.duration) : !start) return '';
  if (isLiveStream(document.getElementById(SELECTORS.PLAYER_ID), video)) return '';
  const place = start === null ? Math.min(video.duration, seekTarget(video)) : loadingTarget(video, start);
  return ` · ${formatTime(Math.floor(place))}`;
}

/** Moves the video by what the presses have added up to, unless it is another one by now. */
function applyPendingSeek(video, seekUntil, openUntil) {
  seekApplyTimer = null;
  // Loading again for another speed since the press: it goes on from there once it plays.
  if (pendingSeekOffset !== 0 && moveLoading(video, pendingSeekOffset) !== null) pendingSeekOffset = 0;
  if (pendingSeekOffset === 0) {
    if (!seekResetTimer) endSeekRun();
    return;
  }
  if (!seekContext || !seekContext()) { resetPendingSeek(); return; }
  const start = startingPlace(video);
  // Wait for the player to have the answer: a seek before that starts the video
  // at 0:00, and a time set on the empty <video> starts it there, wherever it
  // was left.
  if (start === 0) {
    if (Date.now() >= openUntil) resetPendingSeek();
    else seekApplyTimer = setTimeout(() => applyPendingSeek(video, Date.now() + SEEK_WAIT_MS, openUntil), 100);
    return;
  }
  // YouTube's player does not notice a jump made while a seek of its own is open
  // (to where the video was left, as it starts), and goes back there 3 s later:
  // so the jump waits for that one to land. A jump made here, or SponsorBlock's
  // on from it, is not waited for: the player follows those.
  if (video.seeking && video.currentTime !== seekedTo && !skipSinceJump() && Date.now() < seekUntil) {
    seekApplyTimer = setTimeout(() => applyPendingSeek(video, seekUntil, openUntil), 100);
    return;
  }
  // Apply the total calculated seek in one single operation
  if (start === null) {
    video.currentTime = seekTarget(video);
    seekedTo = video.currentTime;
  } else startFrom(loadingTarget(video, start));
  pendingSeekOffset = 0;
  seekedAt = Date.now();
  if (!seekResetTimer) endSeekRun();
}

/** `held`: a held key's repeat. */
function performBurstSeek(seconds, video, held) {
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
  if (isFirst) {
    seekContext = capturePlaybackContext(video);
    const player = document.getElementById(SELECTORS.PLAYER_ID);
    seekLength = isFinite(video.duration) && isLiveStream(player, video) === false ? video.duration : 0;
    // Not the last video's: a live stream has none.
    seekEnd = Infinity;
  }
  seconds = heldSeconds(seconds, held && !isFirst);
  if (seekLength && startingPlace(video) === null) {
    const base = seekBase(video);
    // What is gathered leads no further than 0:00 and the last place, so that a press the
    // other way counts from there.
    pendingSeekOffset = Math.max(-base, Math.min(pendingSeekOffset, Math.max(0, seekEnd - base)));
    const at = base + pendingSeekOffset;
    if (held) seconds = Math.max(seconds, -at);
    if (isFirst || seconds < 0) seekEnd = lastPlace(video, at + Math.min(0, seconds));
    const room = seekEnd - at;
    if (seconds > room) seconds = room < 1 ? 0 : room;
  }

  if ((seekAccumulator > 0 && seconds < 0) || (seekAccumulator < 0 && seconds > 0)) {
    // The other direction: only the message's total restarts. The part not
    // applied to the video yet still counts (+5, +5, -5 must move +5, not -5).
    seekAccumulator = 0;
  }

  // Only added up here. A video that loads again for another speed has no time
  // to add to: it goes on from there once it plays.
  const before = moveLoading(video, 0) ?? pendingSeekOffset;
  const reloadTo = moveLoading(video, seconds, isFirst);
  if (reloadTo === null) {
    pendingSeekOffset += seconds;
    const start = startingPlace(video);
    if (start) loadingTarget(video, start);
  }
  // The message counts no further forward than the last place on one that loads either.
  seekAccumulator += seconds > 0 ? (reloadTo ?? pendingSeekOffset) - before : seconds;

  // The run is over 1.2 s after its last press.
  if (seekResetTimer) clearTimeout(seekResetTimer);
  seekResetTimer = setTimeout(endSeekRun, 1200);

  const directionSymbol = seekAccumulator > 0 ? '+' : '';
  const msg = `Skipped ${directionSymbol}${Math.round(seekAccumulator)}s${seekPlace(video, reloadTo)}`;

  // One at a time: also the next run's takes the place of one still on the screen.
  if (activeSeekNotification && activeSeekNotification.isShown()) {
    activeSeekNotification.update(msg);
  } else {
    activeSeekNotification = showNotification(msg);
  }

  // The first press jumps at once. Those that follow are gathered until 200 ms
  // after the last (300 ms for a held key, whose repeats can be 200 ms apart), so
  // that quick presses, or a held key, are one seek.
  if (seekApplyTimer) clearTimeout(seekApplyTimer);
  const now = Date.now();
  const apply = () => applyPendingSeek(video, now + SEEK_WAIT_MS, now + OPENING_WAIT_MS);
  if (isFirst) apply();
  else seekApplyTimer = setTimeout(apply, held ? 300 : 200);
}

// --- Magic Remote scroll-wheel seeking ---
// While the progress bar has the focus, each wheel notch seeks: up is forward,
// down is back. Quick notches add up to one seek and one message. From
// jesvijonathan's fork.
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
 * Not by evt.repeat alone, as Chromium 38 leaves it off a repeat now and then: a
 * keydown soon after another repeat of the same key, with no release between, is one
 * too.
 */
function noteRepeat(evt) {
  if (isSyntheticKey(evt)) return;
  keyRepeats = evt.repeat || (keyRepeats && keyOf(evt.keyCode) === heldKey && Date.now() - keyReadAt < RELEASE_LOST_MS);
  keyReadAt = Date.now();
}

// --- Black screen: any button only brings the picture back ---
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
// instead of YouTube's own, and quick presses add up to one seek. From
// MickLesk's fork.
let seekStepKeyCode = null;

// Taken as shown unless the controls are found and neither active nor holding
// the focus: taking Left and Right from them is worse than leaving a seek to
// YouTube. `notFound` is the answer when they are not found.
function playerControlsShown(notFound = true) {
  const controls = document.querySelector('yt-focus-container[idomkey="controls"]');
  if (!controls) return notFound;
  return controls.classList.contains('zylon-focus') || controls.contains(document.activeElement);
}

function handleSeekStepKey(evt) {
  // With a list open, Left and Right are its own, never a seek behind it. This
  // listener runs before the list's, and before the one that swallows what is
  // left of a press.
  const code = evt.keyCode;
  if (isSyntheticKey(evt) || listPopup || keyOf(code) === swallowedKey) return;
  if (code !== REMOTE_KEYS.LEFT.code && code !== REMOTE_KEYS.RIGHT.code) return;
  if (evt.type === 'keyup') {
    // The keyup of a press we seeked with is ours too.
    if (code === seekStepKeyCode) {
      seekStepKeyCode = null;
      if (heldKey === keyOf(code)) heldKey = null;
      evt.preventDefault();
      evt.stopImmediatePropagation();
    }
    return;
  }
  // A press not taken below is YouTube's, and so is its keyup, also when the
  // keyup of the last one taken never came (the panel opened meanwhile).
  seekStepKeyCode = null;
  const step = Number(configRead('seekStep')) || 0;
  if (!step || optionsPanelVisible || !isWatchPage() || isShortsPage()) return;
  if (isTextBox(document.activeElement) || playerControlsShown() || isEngagementPanelVisible()) return;
  const video = getVideo();
  if (!video || !video.duration) return;
  evt.preventDefault();
  evt.stopImmediatePropagation();
  seekStepKeyCode = code;
  // For noteRepeat(): no later listener gets this key.
  heldKey = keyOf(code);
  performBurstSeek(code === REMOTE_KEYS.RIGHT.code ? step : -step, video, keyRepeats);
}

window.addEventListener('keydown', handleSeekStepKey, true);
window.addEventListener('keyup', handleSeekStepKey, true);

function triggerInternal(element, name) {
  if (!element) return false;
  let success = false;
  try { element.click(); success = true; }
  catch (e) { console.warn(`[Shortcut] Standard click failed for ${name}:`, e); }

  // Also through YouTube's own component behind the element, as a click alone may not do it.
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

// --- Shortcut helper functions ---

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

// A track that can be switched on as it is: one with a language code or a vss
// id, and not a translation entry. An empty object would switch the subtitles
// off.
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

// The tracks to choose from: those of the player's list that can be switched
// on, or with none the video's own, as the captions API can answer before it
// has a list.
function captionTracks(player, trackList) {
  if (Array.isArray(trackList) && trackList.some(usableTrack)) return trackList.filter(usableTrack);
  return videoCaptionTracks(player);
}

// A track to switch on when the player cannot choose one itself: in the TV's
// language (its region first, then its script, then any: zh-TW, zh-Hant, zh),
// else the video's default, else the first. Never a translation entry. The
// first is the last resort, as the list is in alphabetical order.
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
// null. Picked as Subtitles When a Video Starts does (currentTarget,
// pickTrack), so that both turn on the same one.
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
          // The viewer's subtitle language, when one is set: also among the
          // video's own tracks, as the list can lack it. While YouTube refuses
          // to translate, the track it is made from.
          const preferred = originalInstead(player, preferredCaptionTrack(tracks) || preferredCaptionTrack(videoCaptionTracks(player)));
          if (preferred) switchOn(preferred);
          // Else the player's own choice, as its captions button makes it: the
          // viewer's last language, else the video's. It only switches on, and
          // has set the track when it returns.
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
          // Else from the tracks (the video's own, when the list had none to
          // use).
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

// Open Comments at the End of a Video. Not when the viewer pressed a key just
// before the end, not on the black screen or under the settings, and once a
// video: closed, it stays closed. Opening the panel stops YouTube's countdown to
// the next video for good: with autoplay on, that one is started here once the
// panel is closed, after a countdown as long as YouTube's.
const END_KEY_WINDOW_MS = 3000;
const END_OPEN_DELAY_MS = 1000;
const END_COMMENT_SELECTORS = 'yt-button-container[aria-label="Comments"], ' +
  '[idomkey="TRANSPORT_CONTROLS_BUTTON_TYPE_COMMENTS"] ytlr-button';
let commentsOpenedFor = null;
let endTimer = null;
let closeWatch = null;
const CLOSE_LOOK_MS = 250;
// For how many looks in a row the panel is gone before the next video starts (5 s;
// another panel can take its place), and when it did not open at all.
const CLOSED_LOOKS = 20;
const UNOPENED_LOOKS = 40;

/** Starts the next video 5 s after the side panel opened at the end of `videoId` is closed, unless a key is pressed in them or the app is left. */
function playNextOnceClosed(videoId) {
  let opened = false;
  let gone = 0;
  let closedBy = 0;
  clearInterval(closeWatch);
  closeWatch = setInterval(() => {
    const open = isEngagementPanelVisible();
    opened = opened || open;
    gone = open ? 0 : gone + 1;
    if (gone === 1) closedBy = lastPressAt();
    const pressed = opened && !open && lastPressAt() !== closedBy;
    if (!pressed && gone < (opened ? CLOSED_LOOKS : UNOPENED_LOOKS)) return;
    clearInterval(closeWatch);
    // A window opened right after the panel, between two looks, is such a key too.
    if (opened && !pressed && !isWindowOpen() && !document.hidden && openVideoId() === videoId) nextVideoLogic(getVideo(), true);
  }, CLOSE_LOOK_MS);
}

window.addEventListener('yt-player-state-change', ({ detail }) => {
  if (!detail) return;
  const videoId = detail.videoId;
  if (detail.state !== 0) {
    // The end was left within the delay (replayed, or the next video): not
    // opened over a video that plays. Any state counts, as some come before it
    // plays again.
    clearTimeout(endTimer);
    clearInterval(closeWatch);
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
    if (blackScreen || optionsPanelVisible) return;
    if (!isWatchPage() || isShortsPage() || openVideoId() !== videoId) return;
    if (commentsOpenedFor === videoId || isEngagementPanelVisible()) return;
    // No button (comments turned off, or none): nothing, and no message. Only a
    // button known to be the comments one: the places in COMMENT_SELECTORS can
    // hold another one, such as Dislike.
    const target = findPlayerButton((d) => isCommentsButton(d) && !d.isDisabled) ||
      document.querySelector(END_COMMENT_SELECTORS);
    const button = target && target.closest('yt-button-container, ytlr-button');
    if (!button) return;
    commentsOpenedFor = videoId;
    triggerInternal(button, 'Comments at the end');
    if (isAutoplayOn()) playNextOnceClosed(videoId);
  }, END_OPEN_DELAY_MS);
});

function toggleDescriptionLogic() {
  let target = findPlayerButton(isDescriptionButton);

  if (!target && cachedSelectors.description) {
    const cachedEl = document.querySelector(cachedSelectors.description);
    target = cachedEl ? cachedEl.closest('yt-button-container') : null;
  }

  // By its text, which a selector cannot look for.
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
  // Where the selector found the icon: the button around it.
  const target = el && el.tagName === 'YT-ICON' ? el.closest('yt-button-container') : el;

  const panel = document.querySelector('.AmQJbe');

  if (panel) simulateBack();
  else if (!triggerInternal(target, 'Save/Watch Later')) {
    showNotification('Save Button Unavailable');
  }
}

// The thumbs-up under the player: the first of the like/dislike pair, its
// aria-pressed true while liked.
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

    // The pause brings the player's controls up: they are kept off the screen and closed again, unless they
    // were up already.
    if (!isControlsVisible) {
      const watchOverlay = document.querySelector('.webOs-watch');

      document.body.classList.add('foxtended-hide-controls');
      if (watchOverlay) watchOverlay.style.opacity = '0';

      if (!isShortsPage()) {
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

      // On Shorts too, or the controls and the clock would stay hidden after
      // leaving them.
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
/** `byItself`: no press asked for it, so none is told that there is no next video. */
function nextVideoLogic(video, byItself) {
  // The lookup can take a while: another video opened meanwhile is not skipped.
  const isCurrent = capturePlaybackContext(video);
  ResolveCommandRegistry.getInstance()
    .then((registry) => {
      if (isCurrent() && !nextFromQueue()) registry.dispatchCommand({ signalAction: { signal: 'PLAYER_PLAY_NEXT' } });
      else return;
      if (byItself) return;
      // YouTube sends some guests no next video, without its own Next button: the
      // command does nothing then. Another one takes over in well under a second.
      setTimeout(() => { if (isCurrent()) showNotification('YouTube has no next video here'); }, 2000);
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

// --- Start the video over ---
// By YouTube's player, as its own Previous does: a seek of the player's own, still
// open to where the video was left, would undo a time set on the <video>. In a live
// stream it goes to the oldest place there is.
function startOverLogic(video) {
  const player = document.getElementById(SELECTORS.PLAYER_ID);
  try {
    const live = isLiveStream(player, video) && player.getProgressState();
    if (live && !live.allowSeeking) {
      showNotification('This live stream cannot go back');
      return;
    }
    // Presses of Fast forward still on their way, and a load for another speed, lead to other places.
    resetPendingSeek();
    moveReload(-Infinity);
    // 0 is no place in a live stream: some go to live then.
    player.seekTo(live ? Math.max(live.seekableStart || 0, 0.1) : 0, true);
    player.playVideo();
    showNotification('Started over');
  } catch (err) {
    console.warn('[Shortcut] Start over failed:', err);
    showNotification('Start over not available');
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
// video, where there is one to end, and then it switches off. When the time is
// up the video is paused, so that the TV's own idle timer and screensaver take
// over (the screensaver not over the Black screen: screensaver-fix.js).
const SLEEP_TIMER_STEPS_MIN = [15, 30, 60, 90, 120];
let sleepTimerStep = -1;
let sleepTimerId = null;
let sleepTimerEndsAt = 0;

function clearSleepTimer() {
  if (sleepTimerId) { clearTimeout(sleepTimerId); sleepTimerId = null; }
  sleepTimerStep = -1;
}

// YouTube takes no key but Back for a Short paused as it starts: it plays for a moment first.
function pauseForSleep(video) {
  const now = Date.now();
  if (isShortsPage() && video.currentTime < 1) setTimeout(() => { if (lastPressAt() < now) video.pause(); }, 2000);
  else video.pause();
}

// The timer ran out between two videos: the next one is paused as it starts,
// unless the viewer has pressed a key by then, and again for a few seconds, as
// Force Max Quality plays it after its switch. Later it is the viewer's, also
// with no key here (a paired phone).
function pauseNextVideo() {
  const ranOutAt = Date.now();
  let endsAt = ranOutAt + 60000;
  const onPlaying = (evt) => {
    const now = Date.now();
    if (lastPressAt() >= ranOutAt || now > endsAt) document.removeEventListener('playing', onPlaying, true);
    else if (evt.target === getVideo()) {
      pauseForSleep(evt.target);
      endsAt = Math.min(endsAt, now + 5000);
    }
  };
  document.addEventListener('playing', onPlaying, true);
}

function endSleepTimer() {
  clearSleepTimer();
  clearInterval(closeWatch);
  // The TV slept and did not report the app hidden: last night's timer.
  if (Date.now() > sleepTimerEndsAt + 60000) return;
  const video = getVideo();
  if (video && !video.paused) pauseForSleep(video);
  if ((isWatchPage() || isShortsPage()) && (!video || video.ended || !video.played || !video.played.length)) pauseNextVideo();
  showNotification('Sleep timer: playback paused');
}

// Timers may stand still while the TV sleeps or the app is hidden: back on the
// screen, the rest goes by the clock. One whose time went by meanwhile is over,
// or it would pause a video of the next day.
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

/** `held`: a held key's repeat (Fast forward, Rewind). */
function handleShortcutAction(action, held) {
  // Global Actions - Do not require Video
  if (action === 'config_menu') {
    showOptionsPanel(!optionsPanelVisible);
    return;
  }

  if (action === 'oled_toggle') {
    if (blackScreen) {
      blackScreenOff();
    } else {
      // Above SponsorBlock's popup (9999) and Skip button (1200), so that the
      // screen stays black, but below the notifications (10001). The clock
      // (1199) is hidden by the class, so that it does not burn in.
      blackScreen = createElement('div', { id: 'oled-black-overlay', style: { position: 'fixed', top: 0, left: 0, width: '100%', height: '100%', background: '#000', zIndex: 10000 } });
      document.body.appendChild(blackScreen);
      document.documentElement.classList.add('foxtended-oled-blackout');

      // Two presses of Up every 30 minutes keep YouTube's last-activity time
      // (window._lact) fresh, so that "Are you still watching?" does not pause
      // the video under the overlay with Bypass Nag Screens off. They do not
      // reset the TV's idle timer: screensaver-fix.js holds the screensaver
      // off. Not on Shorts, where that is never asked and an Up goes back a Short.
      oledKeepAliveTimer = setInterval(() => {
        if (isShortsPage()) return;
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
    closeList();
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

  if (action === 'show_hidden') {
    if (!toggleHidden()) {
      showNotification('Nothing to show: no filter is on');
      return;
    }
    reloadLists();
    showNotification(showsHidden() ? 'Hidden videos are shown until you press this again' : 'Hidden videos are hidden again');
    return;
  }

  // Player actions: only on a watch or Shorts page.
  if (!isWatchPage() && !isShortsPage()) return;

  // Before the <video> is asked for: on Shorts it may not be there yet, and the
  // key still says there is no video to repeat. One message, updated, so that
  // On and Off are not both on the screen.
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
      performBurstSeek(5, video, held);
      break;
    case 'seek_15_back':
      performBurstSeek(-5, video, held);
      break;
    case 'start_over':
      startOverLogic(video);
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
      // Looked up here, as only this action needs it and the fallback searches
      // the whole page.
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
          const handled = window.sponsorblock.handleBlueButton(); // whichever button it is on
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
// or a colour. With one of those focused a digit is still a shortcut.
function isTextBox(el) {
  if (!el) return false;
  if (el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && el.type !== 'checkbox' && el.type !== 'color';
}

const isSyntheticKey = (evt) => !!evt[SYNTHETIC_KEY_FLAG] || evt.isTrusted === false || isSyntheticKeyEcho(evt);

// The key that closed the settings panel is swallowed until it is released: a
// held Back repeats, and with the panel's own handler gone YouTube would take
// the repeats as a page back. heldKey is the trusted key that is down (by
// keyOf()), so showOptionsPanel(false) knows which one it was. Keys the app
// sends itself pass (play/pause sends Back).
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
    if (wasHeld(colourDown, evt, HOLD_MS)) colourHeld();
    colourUp();
  }
  if (key === swallowedKey) {
    releaseSwallowedKey();
    evt.preventDefault();
    evt.stopImmediatePropagation();
  }
}, true);

// --- How long a key is down ---
// A press that is waited on is { at, last, timer }: the keydown's timeStamp,
// when the page last read the key going down, and the timer of its hold.
const HOLD_LATE_MS = 100;

/** Runs held() once `press` has been down for `ms`, unless its timer is cleared before. */
function waitForHold(press, ms, held) {
  const due = Date.now() + ms;
  press.timer = setTimeout(() => {
    // Late, the page was busy, and a release may wait to be read: it goes
    // first. Once is enough, however busy the page still is.
    if (Date.now() - due > HOLD_LATE_MS) press.timer = setTimeout(held, HOLD_LATE_MS);
    else held();
  }, ms);
}

/**
 * Whether the keydown being read is still of `press`: a repeat, or the key's
 * second code. Down anew after a pause, its release was lost: another press.
 */
function isStillDown(press) {
  const lost = !keyRepeats && Date.now() - press.last > RELEASE_LOST_MS;
  press.last = Date.now();
  if (lost) clearTimeout(press.timer);
  return !lost;
}

/**
 * Whether a release says that `press` was held, though its timer has not run
 * yet: a busy page reads the release first, and the times the remote sent the
 * two tell how long the key was down. Chromium 38 gives the dates the page read
 * them, which say nothing of it: one press there.
 */
const wasHeld = (press, evt, ms) => !!press.timer && evt.timeStamp < 1e12 && evt.timeStamp - press.at >= ms;

// --- A colour key held for a second action ---
// With one set (shortcut_hold_*), what one press does waits for the release.
// { name, code, at, last, timer } from the press to the release; no timer once
// the second action has run. Null with no such key down.
let colourDown = null;
const HOLD_MS = 2000;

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
  if (okDown) clearTimeout(okDown.timer);
  okDown = null;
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

/** Whether the focus is on the search results: not on the bar, its keyboard or the suggestions. */
function onSearchResults() {
  const focused = document.activeElement;
  return isSearchPage() && !!focused && !!focused.closest('ytlr-search-results');
}

function leaveSearchResults(repeat) {
  if (repeat ? leftResultsHeld : Date.now() - leftResultsAt < YELLOW_PRESS_MS) return true;
  leftResultsHeld = !repeat && onSearchResults();
  if (!leftResultsHeld) return false;
  simulateBack();
  leftResultsAt = Date.now();
  return true;
}

// When a letter was typed, or a digit soon after one; 0 after an arrow.
let typedAt = 0;
const TYPING_MS = 3000;

/** Whether a number on the search page is text: beside the results always, on them only within what a keyboard types. */
function isTypedNumber() {
  const typing = Date.now() - typedAt < TYPING_MS;
  if (typing) typedAt = Date.now();
  return typing || !onSearchResults();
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

  // What is typed into a text box goes to it, the digits too.
  if (!keyColor && isTextBox(evt.target)) {
    return true;
  }

  let keyName = keyColor;
  const isNumberKey = evt.type === 'keydown' && evt.keyCode >= 48 && evt.keyCode <= 57;

  if (isNumberKey) {
    if (isSearchPage() && !optionsPanelVisible && isTypedNumber()) return true;
    keyName = String(evt.keyCode - 48);
  }

  // With no action these are left alone, with the settings open too.
  if (otherKeys[code] && shortcutCache[code] !== 'none') keyName = code;

  if (!keyName) {
    // Other keys can be in a text too (a sign, Shift, Backspace); an arrow is not.
    if (code === 32 || (code >= 65 && code <= 90)) typedAt = Date.now();
    else if (code >= 37 && code <= 40) typedAt = 0;
    // Not a managed key, unless Back leads from the page to the video below it.
    if ((code !== REMOTE_KEYS.BACK.code && code !== 27) || keyRepeats || !backToVideo()) return true;
    // Held, its repeats would leave the video again.
    swallowHeldKey();
    evt.preventDefault();
    evt.stopImmediatePropagation();
    return false;
  }

  // A held colour key goes on.
  if (colourDown && colourDown.name === keyName) {
    if (isStillDown(colourDown)) {
      evt.preventDefault();
      evt.stopImmediatePropagation();
      return false;
    }
    colourDown = null;
  }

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
      waitForHold(colourDown, HOLD_MS, colourHeld);
    }
    return false;
  }
  if (!action || action === 'none') {
    if (keyName !== 'yellow' || (!closeSearchOverVideo(keyRepeats) && !leaveSearchResults(keyRepeats))) return true;
    evt.preventDefault();
    evt.stopImmediatePropagation();
    return false;
  }

  // An action that does not work on this page leaves the key to YouTube.
  if (!canRunHere(action)) return true;

  // From here on the key is the app's and reaches no other listener on window:
  // YouTube's is there too, after this one, and stopPropagation() in the
  // branches below does not keep it from a listener on the same target.
  evt.stopImmediatePropagation();

  // --- Proceed to Debounce and Execution ---

  const isBurstAction = action === 'seek_15_fwd' || action === 'seek_15_back';

  // A held bound key: its repeats are one press and never reach YouTube (a held
  // digit would jump the video to a percentage). The seeks add their presses
  // up, so a held seek key keeps seeking.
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
  handleShortcutAction(action, keyRepeats);

  return false;
};

// On window and in the capture phase, not on document: YouTube's key handler
// sits on window's capture and stops the colour keys it claims (Yellow opens
// the search). This script runs before YouTube's, so its bindings come first; a
// key with no binding goes on. A list's keys come after the held-key tracking
// above, as the key that closes the list is held back by it, and before the
// shortcuts.
window.addEventListener('keydown', handleListKey, true);
window.addEventListener('keyup', handleListKey, true);
window.addEventListener('keydown', eventHandler, true);

// --- Initialization & CSS Injection ---

// YouTube's own CSS leaves some backdrops grey in OLED care: here are its
// gradients with the grey stops made black. Its -webkit- forms are left out, as
// every engine from Chromium 38 on takes the standard one. A stop is [position,
// black's alpha or a CSS colour]; with an empty position it is where the
// gradient puts it.
function oledGradientCss() {
  const stopColor = (color) => /^[.\d]+$/.test(color) ? `rgba(0,0,0,${color})` : color;
  const cssStops = (stops) => stops.map(([position, color]) =>
    position ? `${stopColor(color)} ${position}` : stopColor(color)).join(',');
  const linear = (direction, stops) => `linear-gradient(${direction},${cssStops(stops)})`;
  const radial = (size, position, stops) => `radial-gradient(${size} at ${position},${cssStops(stops)})`;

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

  // [selectors, the layers of their background].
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
    [['.Vdm04.KWY3Me:before'], [radial('67.97% 120.83%', '22.81% 33.89%', spotlightFade)]],
    [['.Vdm04.KWY3Me.dhkBlb:before'], [radial('67.97% 120.83%', '77.19% 33.89%', spotlightFade)]],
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
      ]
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
  for (const [selectors, layers] of gradients) {
    rules.push(`${underOledCare(selectors)} { background-image: ${layers.join(',')} !important; }`);
  }

  // Shorts tile fade and opaque fills under scrolled channel rows and posts.
  rules.push(`${underOledCare(['.bel0Db'])} { background-image: linear-gradient(to bottom,transparent 50%,#000 100%) !important; }`);
  const picture = 'ytlr-thumbnail-details[style*="url("]:not(.foxtended-pfix-cleared)';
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
    picture
  ];
  rules.push(`${underOledCare(fills)} { background-color: #000 !important; }`);
  // A Short's picture lies over its video. While the video plays YouTube fades it out, but where it saves
  // memory (app-quality-root) it only takes the picture out of the element: a black fill would then hide
  // the whole Short.
  rules.push(`${underOledCare([`.app-quality-root ytlr-shorts-page ${picture}`])} { background-color: transparent !important; }`);
  return rules.join('\n');
}

let globalStyle = null;
let oledStyle = null;

/**
 * OLED care's rules, put in the page the first time the mode is on. Switched by
 * html.oled-theme-active, not by a class on <body>, as YouTube rewrites
 * body.className. The shelf backdrop's opacity is a rule of its own
 * (syncOledShelfOpacity), so that a change of it does not rebuild these.
 */
function addOledStyles() {
  if (oledStyle) return;
  oledStyle = createElement('style');
  oledStyle.textContent = `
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
        html.foxtended-frame-out ytlr-player-focus-ring { visibility: hidden !important; }
        html.oled-theme-active ytlr-surface-page { background-image: none !important; background-color: #000 !important; }
        /* The page YouTube shows in place of the video of an album song. Behind the cover lies a large square in its colour.
           The cover is dimmed by a shadow over it, as its opacity is YouTube's fade. */
        html.oled-theme-active ytlr-audio-player-overlay { background-image: none !important; background-color: #000 !important; }
        html.oled-theme-active ytlr-audio-player-overlay > div { background-image: none !important; background-color: transparent !important; }
        html.oled-theme-active ytlr-audio-player-overlay ytlr-thumbnail-details { box-shadow: inset 0 0 0 12rem rgba(0, 0, 0, .4) !important; }
        html.oled-theme-active.oled-transparent-shelf .UGcxnc .dxLAmd,
        html.oled-theme-active.oled-transparent-shelf .UGcxnc .Dc2Zic .JkDfAc { background-color: rgba(0, 0, 0, 0) !important; }

        /* OLED-Care gradients and fills from YouTube TV */
        ${oledGradientCss()}
    `;
  // Before the global rules, not at the end: of two equal rules the later one
  // counts, and Remove Black Text Boxes has some for the same elements.
  globalStyle.insertAdjacentElement('beforebegin', oledStyle);
}

function initGlobalStyles() {
  // Written once: a class on <html> switches each section on. Not on <body>, as
  // YouTube rewrites body.className; only .foxtended-hide-controls, which
  // play/pause sets for a moment, is there.
  globalStyle = createElement('style');
  globalStyle.textContent = `
        html.foxtended-oled-blackout .webOs-watch { display: none !important; }
        html.foxtended-audio-only video { visibility: hidden !important; }

        html.foxtended-hide-logo ytlr-redux-connect-ytlr-logo-entity,
        html.foxtended-hide-logo ytlr-logo-entity { visibility: hidden !important; }

        body.foxtended-hide-controls .GLc3cc,
        body.foxtended-hide-controls .webOs-watch,
        body.foxtended-hide-controls .ytLrWatchDefaultShadow,
        body.foxtended-hide-controls [idomkey='shadow'],
        body.foxtended-hide-controls .ytLrWatchDefault2025Shadow { opacity: 0 !important; }

        /* YouTube's low-memory black boxes. With Remove Black Text Boxes on,
           app-quality-fix.js takes .app-quality-root off <body>, so the
           rules for it apply only with it off. */
        /* Titles over more than one line: less space around each line in
           those boxes. */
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
        /* The player's left (channel, description, subscribe) and middle
           (previous, next) buttons, which YouTube draws itself. A focused one
           has its white highlight (.zylon-focus) and is left alone. */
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

        /* Disable Animations. Only inside YouTube's own app root: the
           settings panel, notifications and the clock (all on <body>) keep
           theirs. Near-zero durations rather than "none", so that a
           transitionend or animationend YouTube waits for still fires.
           Only what YouTube itself moves, nothing inherited: visibility would
           reach the inside of a panel level by level, and YouTube's focus() on
           an item that is still hidden is lost.
           Chrome 38 (webOS 3) only knows the -webkit- animation properties. */
        html.foxtended-no-animations ytlr-app,
        html.foxtended-no-animations ytlr-app *,
        html.foxtended-no-animations ytlr-app *:before,
        html.foxtended-no-animations ytlr-app *:after {
            transition-property: opacity, transform, max-width !important;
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
  document.head.appendChild(globalStyle);

  const syncClass = (cls, key) => document.documentElement.classList.toggle(cls, !!configRead(key));
  const CLASS_KEYS = {
    'foxtended-remove-borders': 'removeBlackBorders',
    'foxtended-no-animations': 'disableAnimations',
    'foxtended-hide-recommended': 'hideRecommendedVideos',
    'foxtended-playlist-numbers': 'playlistNumbers'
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

// The shelf backdrop's opacity, written as a rule of its own: Chromium 38
// (webOS 3) has no var() for a CSS custom property. From mirijanristic's fork.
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

// The white frame round a Short stands still on the screen: with OLED care it goes out once the remote
// was left alone, and is back with the next key. By a class on <html>, as YouTube rewrites the frame's own.
const FRAME_OUT_MS = 4000;
let endFrameWait = null;
const setFrameOut = (out) => document.documentElement.classList.toggle('foxtended-frame-out', out);

function syncShortsFrame() {
  if (endFrameWait) {
    endFrameWait();
    endFrameWait = null;
    setFrameOut(false);
  }
  if (!isShortsPage() || !configRead('enableOledCareMode')) return;
  endFrameWait = whenLeftAlone(FRAME_OUT_MS, () => setFrameOut(true), () => setFrameOut(false));
}
window.addEventListener('foxtended-page-update', syncShortsFrame);

function applyOledMode(enabled) {
  // The OLED rules (addOledStyles) hang on a class on <html>, not on <body>:
  // YouTube rewrites body.className as pages and panels change.
  setNotificationOled(enabled);
  if (enabled) addOledStyles();

  document.documentElement.classList.toggle('oled-theme-active', !!enabled);
  if (enabled) syncOledShelfOpacity();
  else document.documentElement.classList.remove('oled-transparent-shelf');

  syncPointerButtonTheme();
  syncShortsFrame();
}

function applyTheme(theme) {
  setNotificationTheme(theme);
  syncPointerButtonTheme();
}

// The key that opens the settings panel, one that does so on Home first. With
// none bound Green opens it again, and `announce` says so in a message. Runs at
// the start and whenever the panel closes.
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

applyOledMode(configRead('enableOledCareMode'));
configAddChangeListener('enableOledCareMode', (evt) => applyOledMode(evt.detail.newValue));

// The Fox theme is the default. An install that has the old default (blue)
// stored is moved to it once; after that the choice is the viewer's.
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
  // Only the opacity's own rule and its class: the other OLED rules stay.
  if (configRead('enableOledCareMode')) syncOledShelfOpacity();
});

// --- Menu brightness and Menus go darker ---
//
// A dark layer over the browse UI (home, search, channels...), never over the
// watch page or Shorts, so that the video is not dimmed. It lets every pointer
// event through. For Menu brightness it sits under the settings panel, the
// clock and the pointer button (ui.css). Once the remote was left alone it is
// darker and lies over them too, under the Black screen and the messages.
const IDLE_DIM = 0.8; // leaves 3% of the light: the focus can still be made out
let dimOverlay = null;
let idleDim = false;
let endIdleWait = null;

function drawDim() {
  const menuDim = (100 - (Number(configRead('uiBrightness')) || 100)) / 100;
  const dim = isWatchPage() || isShortsPage() ? 0 : idleDim ? IDLE_DIM : menuDim;
  if (!dimOverlay) {
    if (!dim || !document.body) return;
    dimOverlay = createElement('div', { id: 'foxtended-dim-overlay' });
    document.body.appendChild(dimOverlay);
  }
  dimOverlay.style.opacity = String(dim);
  dimOverlay.style.zIndex = idleDim ? '9998' : '';
  dimOverlay.style.display = dim ? 'block' : 'none';
}

function setIdleDim(on) {
  idleDim = on;
  drawDim();
}

let firstPageSeen = false;

/** Whether YouTube shows a page of any kind. The time the remote is left alone counts from the first one. */
function hasPage() {
  const shown = !!document.body && document.body.className.indexOf('WEB_PAGE_TYPE_') !== -1;
  if (shown && !firstPageSeen) {
    firstPageSeen = true;
    noteUse();
  }
  return shown;
}

// YouTube's code for signing in, and any QR code: read or scanned with a phone in the hand, not the remote.
const PHONE_CODES = 'ytlr-url-sign-in-renderer, ytlr-qr-code-renderer';
const phoneCodeShown = () => !!document.querySelector(PHONE_CODES) || (optionsPanelVisible && !!document.querySelector('.foxtended-qr'));

function canDim() {
  const begun = firstPageSeen;
  return hasPage() && begun && !playingVideo() && !phoneCodeShown();
}

/** Draws the layer as the settings and the page want it, and begins the wait for Menus go darker anew. */
function syncUiBrightness() {
  if (endIdleWait) endIdleWait();
  const seconds = isWatchPage() || isShortsPage() ? 0 : Number(configRead('dimIdleMenus'));
  endIdleWait = seconds ? whenLeftAlone(seconds * 1000, () => canDim() && setIdleDim(true), () => setIdleDim(false)) : null;
  setIdleDim(false);
}
configAddChangeListener('uiBrightness', syncUiBrightness);
configAddChangeListener('dimIdleMenus', syncUiBrightness);
window.addEventListener('foxtended-page-update', syncUiBrightness);
// Something new without a key: a preview that starts late, or a page opened by voice. Between two pages of a kind only the address changes.
document.addEventListener('playing', () => { if (idleDim) syncUiBrightness(); }, true);
window.addEventListener('hashchange', () => { if (endIdleWait) syncUiBrightness(); });

// --- Settings button for the Magic Remote pointer ---
//
// A way into the settings for remotes with no colour buttons (the LG MR26): a
// button in the top-right corner, shown while the pointer moves and a few
// seconds after. It has no tabindex and takes no focus on a click, so the
// arrows and YouTube's focus never land on it.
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

// The button follows the theme: its logo, and a class per variant for the ring
// and hover colours in ui.css.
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
  pointerButton.classList.toggle('foxtended-below-clock', configRead('clockMode') !== 'off' && configRead('clockCorner') === 'topRight');
  pointerButton.classList.toggle('foxtended-below-face', configRead('clockFace') !== 'digits');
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
  noteUse();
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

// The hint at the start, which key opens the settings. It waits until YouTube
// shows a real page (a WEB_PAGE_TYPE_* class on <body> that is not the account
// selector), but no longer than 30 s.
(function showStartupHint() {
  const startedAt = Date.now();
  const pageReady = () => hasPage() && document.body.className.indexOf(SELECTORS.ACCOUNT_SELECTOR) === -1;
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
