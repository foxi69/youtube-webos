import './polyfills.js';

export const SELECTORS = {
  PLAYER_ID: 'ytlr-player__player-container-player',
  PLAYER_CONTAINER: 'ytlr-player__player-container',
  WATCH_PAGE_CLASS: 'WEB_PAGE_TYPE_WATCH',
  SHORTS_PAGE_CLASS: 'WEB_PAGE_TYPE_SHORTS',
  ACCOUNT_SELECTOR: 'WEB_PAGE_TYPE_ACCOUNT_SELECTOR',
  SEARCH_PAGE_CLASS: 'WEB_PAGE_TYPE_SEARCH',
  // On <html> while the search lies over the video (search-over-video.js).
  SEARCH_OVER_VIDEO: 'foxtended-search-over-video'
};

export const REMOTE_KEYS = {
  ENTER: { code: 13, key: 'Enter' },
  BACK: { code: 461, key: 'Back' },
  LEFT: { code: 37, key: 'ArrowLeft' },
  UP: { code: 38, key: 'ArrowUp' },
  RIGHT: { code: 39, key: 'ArrowRight' },
  DOWN: { code: 40, key: 'ArrowDown' },
  RED: { code: 403, key: 'Red', alt: [166] },
  GREEN: { code: 404, key: 'Green', alt: [172] },
  YELLOW: { code: 405, key: 'Yellow', alt: [170] },
  // Secondary yellow keycode emitted by some webOS remotes alongside 405.
  // Used by screensaver-fix.js to send both halves of the keep-alive burst.
  YELLOW_ALT: { code: 170, key: 'Yellow', charCode: 170 },
  BLUE: { code: 406, key: 'Blue', alt: [167, 191] }
};

// Numeric keys 0-9 are mechanical: keyCode 48 + n.
for (let i = 0; i <= 9; i++) REMOTE_KEYS[i] = { code: 48 + i, key: String(i) };

// Single source of truth for color-key codes, including the alternate codes
// emitted by some webOS remotes. ui.js consumes this instead of maintaining a
// parallel table.
export const COLOR_CODE_MAP = new Map();
for (const name of ['RED', 'GREEN', 'YELLOW', 'BLUE']) {
  const def = REMOTE_KEYS[name];
  const lower = name.toLowerCase();
  COLOR_CODE_MAP.set(def.code, lower);
  if (def.alt) def.alt.forEach((code) => { COLOR_CODE_MAP.set(code, lower); });
}

let _isWatchPage = false;
let _isShortsPage = false;
let _isAccountSelectorPage = false;
let _isSearchPage = false;

// Cache document.body to avoid DOM lookup overhead if used frequently
let _body = typeof document !== 'undefined' ? document.body : null;

function updatePageState() {
  if (!_body) {
    _body = document.body;
    if (!_body) return;
  }

  const cl = _body.classList;
  const newWatch = cl.contains(SELECTORS.WATCH_PAGE_CLASS);
  const newShorts = cl.contains(SELECTORS.SHORTS_PAGE_CLASS);
  const newAccountSelector = cl.contains(SELECTORS.ACCOUNT_SELECTOR);
  const newSearch = cl.contains(SELECTORS.SEARCH_PAGE_CLASS);

  if (newWatch === _isWatchPage &&
    newShorts === _isShortsPage &&
    newAccountSelector === _isAccountSelectorPage &&
    newSearch === _isSearchPage) return;

  _isWatchPage = newWatch;
  _isShortsPage = newShorts;
  _isAccountSelectorPage = newAccountSelector;
  _isSearchPage = newSearch;
  announcePage();
}

/** Tells every module what page is open: as it changes, or again when what they kept for it is over. */
export function announcePage() {
  window.dispatchEvent(new CustomEvent('foxtended-page-update', {
    detail: {
      isWatch: _isWatchPage,
      isShorts: _isShortsPage,
      isAccountSelector: _isAccountSelectorPage,
      isSearch: _isSearchPage
    }
  }));
}

if (typeof document !== 'undefined') {
  const initObserver = () => {
    _body = document.body;
    const pageObserver = new MutationObserver((mutations) => {
      for (let m of mutations) {
        // Cheap pre-filter: only care if a WEB_PAGE_TYPE_ class actually changed.
        // Body classes flip constantly for focus/animation state.
        const oldV = m.oldValue || '';
        const newV = m.target.className || '';
        if (newV === oldV) continue;
        if (oldV.indexOf('WEB_PAGE_TYPE_') === -1 && newV.indexOf('WEB_PAGE_TYPE_') === -1) continue;
        updatePageState();
        break;
      }
    });
    pageObserver.observe(_body, {
      attributes: true,
      attributeFilter: ['class'],
      attributeOldValue: true
    });
    updatePageState();
  };

  if (document.body) {
    initObserver();
  } else {
    document.addEventListener('DOMContentLoaded', initObserver);
  }
}

// YouTube's UI language (its own setting, not the TV's), lower case.
export function uiLang() {
  try {
    const hl = window.ytcfg && typeof window.ytcfg.get === 'function' && window.ytcfg.get('HL');
    if (hl) return String(hl).toLowerCase();
  } catch { /* fall back below */ }
  return String(navigator.language || 'en').toLowerCase();
}

const HOUR_CYCLES = { '12h': 'h12', '24h': 'h23' };
const timeFormats = {};

/**
 * Writes a time (ms) on the TV's clock, in its locale's format. Chromium 38
 * and 53 (webOS 3-4) format local times by a time zone table of their own,
 * from 2014 and 2016: a country that has changed its time since got it an hour
 * off. Date asks the TV, so its time is what is formatted, as UTC, which needs
 * no table. `hours` is clockHours: '12h', '24h', or else as the locale has them.
 * One formatter is made for each of these and each `options`.
 */
export function localTimeFormat(options, hours) {
  const key = hours + JSON.stringify(options);
  if (!timeFormats[key]) {
    const cycle = HOUR_CYCLES[hours];
    // webOS 3 to 5 (Chromium up to 68) know neither hourCycle nor Intl.Locale;
    // hour12 gives the right hours there. Newer ones (seen in 87 to 120) write
    // 24:05 for it in English, and in Hungarian 0:05 in the afternoon for 12:05.
    const how = cycle && (Intl.Locale ? { hourCycle: cycle } : { hour12: hours === '12h' });
    const format = new Intl.DateTimeFormat(navigator.language, Object.assign({ timeZone: 'UTC' }, options, how));
    timeFormats[key] = (ms) => format.format(new Date(ms - new Date(ms).getTimezoneOffset() * 60000));
  }
  return timeFormats[key];
}

export const isWatchPage = () => _isWatchPage;
export const isShortsPage = () => _isShortsPage;
export const isSearchPage = () => _isSearchPage;

/**
 * The chapters' start times in seconds, from the bar renderer's data
 * (chapters[].start); empty when it has none. With `drawnOnly`, without the
 * chapters the bar does not draw: the renderer gives those a width of 0.
 */
export function rendererChapterStarts(drawnOnly = false) {
  return rendererChapters(drawnOnly).map((chapter) => chapter.start);
}

/**
 * The chapters of rendererChapterStarts() with their names
 * (chapters[].title.simpleText, or its runs): [{ start, name }], the name ''
 * when there is none.
 */
export function rendererChapters(drawnOnly = false) {
  const host = document.querySelector('ytlr-multi-markers-player-bar-renderer');
  const props = host && host.__instance && host.__instance.props;
  const own = props && props.data && Array.isArray(props.data.chapters) ? props.data.chapters : [];
  const listed = drawnOnly ? own.filter((chapter) => !chapter || chapter.width !== 0) : own;
  const out = [];
  for (const chapter of listed) {
    // A number only: Number(null) is 0, a chapter at the start that is not there.
    if (!chapter || typeof chapter.start !== 'number' || !isFinite(chapter.start)) continue;
    const title = chapter.title;
    let name = '';
    if (title && typeof title.simpleText === 'string') name = title.simpleText;
    else if (title && Array.isArray(title.runs)) name = title.runs.map((run) => (run && run.text) || '').join('');
    out.push({ start: chapter.start, name: name.trim() });
  }
  return out;
}

/** The id of the video the player has, or null when it cannot say. */
export function playerVideoId() {
  try { return document.getElementById(SELECTORS.PLAYER_ID).getVideoData().video_id || null; } catch { return null; }
}

export const isWatchAddress = (hash) => /^#\/watch\b/.test(hash);

/** The video id in an address of YouTube's (#/watch?v=ID), or null. */
export function videoIdOf(hash) {
  const m = /[?&]v=([\w-]{11})/.exec(hash);
  return m ? m[1] : null;
}

/**
 * The id of the video open on the watch page, or null on another page's address.
 * A playlist's address can name none (#/watch?list=ID, youtube.com/tv,
 * 2026-12-22): then the player says, for a moment still with the video before.
 */
export function openVideoId(hash = location.hash) {
  return videoIdOf(hash) || (isWatchAddress(hash) ? playerVideoId() : null);
}

// Cached <video> lookup. Several shortcut handlers re-query
// document.querySelector('video') per keypress; cache it for the lifetime of
// a watch/shorts session and invalidate when the page state changes.
let _cachedVideo = null;
export function getVideo() {
  if (_cachedVideo && _cachedVideo.isConnected) return _cachedVideo;
  _cachedVideo = document.querySelector('video');
  return _cachedVideo;
}
if (typeof window !== 'undefined') {
  window.addEventListener('foxtended-page-update', (e) => {
    // Drop the cache whenever we leave a video page; the next getVideo() call
    // will re-query on demand.
    if (!e.detail.isWatch && !e.detail.isShorts) _cachedVideo = null;
  });
}

export function debounce(func, wait) {
  let timeout;
  return function (...args) {
    const context = this;
    clearTimeout(timeout);
    timeout = setTimeout(() => func.apply(context, args), wait);
  };
}

/** Whether a guest watches. Read each time: another account can be picked while the app runs. */
export function isGuestMode() {
  try {
    const lastIdentity = window.localStorage.getItem('yt.leanback.default::last-identity-used');
    if (lastIdentity) {
      return JSON.parse(lastIdentity)?.data?.identityType === 'UNAUTHENTICATED_IDENTITY_TYPE_GUEST';
    }

    const autoNav = window.localStorage.getItem('yt.leanback.default::AUTONAV_FOR_LIVING_ROOM');
    return !!autoNav && JSON.parse(autoNav)?.data?.guest === true;
  } catch {
    return false;
  }
}

// Whether the video playing is a live stream (Jump to Live, Repeat Video, Stop
// after this video): true for a <video> with no end, else the player's own word
// for it (on the TV a video on demand has isLive: false). null when the player
// does not say (no player, no getVideoData, it threw, no boolean isLive): not
// known.
export function isLiveStream(player, video) {
  if (video.duration === Infinity) return true;
  try {
    const data = player && typeof player.getVideoData === 'function' ? player.getVideoData() : null;
    if (data && typeof data.isLive === 'boolean') return data.isLive;
  } catch { /* not the player API we know */ }
  return null;
}

/**
 * Whether YouTube's "Autoplay next video" is on for the account in use. The
 * TV app keeps it by account in AUTONAV_FOR_LIVING_ROOM ({gaia id: bool}),
 * the guest's in AUTONAV_FOR_SIGN_OUT. Not known (no record, no account):
 * on, YouTube's default.
 */
export function isAutoplayOn() {
  try {
    const read = (key) => JSON.parse(window.localStorage.getItem('yt.leanback.default::' + key) || 'null');
    const identity = read('last-identity-used');
    const id = identity && identity.data && identity.data.effectiveObfuscatedGaiaId;
    const record = isGuestMode() ? read('AUTONAV_FOR_SIGN_OUT') : read('AUTONAV_FOR_LIVING_ROOM');
    // A record of any other shape ({data: false}) is not known either: on.
    const data = (record && record.data) || {};
    return data[isGuestMode() ? 'guest' : id] !== false;
  } catch {
    return true;
  }
}

// Define Property Descriptor factory to reduce object allocation
const createDescriptor = (val) => ({ get: () => val });

// Feature Detect once at startup
let createEventStrategy;

try {
  // Check if modern constructor works
  new KeyboardEvent('keydown');
  createEventStrategy = (type, opts) => new KeyboardEvent(type, opts);
} catch {
  // Fallback for webOS 3.0 / Legacy
  createEventStrategy = (type, opts) => {
    const evt = document.createEvent('KeyboardEvent');
    if (evt.initKeyboardEvent) {
      evt.initKeyboardEvent(type, true, false, window, opts.key, 0, '', false);
    } else {
      evt.initEvent(type, true, true);
    }
    return evt;
  };
}

// Property stamped onto every KeyboardEvent this module dispatches. Read by
// perf_mon.js (and anything else that needs "was this a real remote press?").
export const SYNTHETIC_KEY_FLAG = '__foxtendedSynthetic';

// YouTube TV sends a colour key this module dispatches back a moment later,
// unflagged, as the colour's other keycode (Yellow 405 -> 170; measured on
// webOS 25: 1-24 ms later). A Chrome with isTrusted marks that echo untrusted
// and a press trusted; Chrome 38 has no isTrusted, so there the colour and time
// of the last one sent tell the echo from a press.
const ECHO_WINDOW_MS = 100;
let lastSentColor = null;
let lastSentAt = 0;

/** Whether `evt` is YouTube's echo of a colour key this module just sent. */
export function isSyntheticKeyEcho(evt) {
  if (!lastSentColor || evt[SYNTHETIC_KEY_FLAG] || evt.isTrusted === true) return false;
  return Date.now() - lastSentAt < ECHO_WINDOW_MS && COLOR_CODE_MAP.get(evt.keyCode || evt.charCode) === lastSentColor;
}

/**
 * Whether `evt` is the OK that YouTube sends to what is under the pointer when
 * the remote is pressed there, right after the mousedown (webOS 26). The click
 * still comes and does the work. Chrome 38 has no isTrusted: a press of the
 * remote goes to what has the focus there.
 */
export function isPointerOk(evt) {
  if (evt.keyCode !== REMOTE_KEYS.ENTER.code) return false;
  return evt.isTrusted === undefined ? evt.target !== document.activeElement : !evt.isTrusted;
}

export function sendKey(keyDef, target = document.body) {
  if (!keyDef?.code) {
    if (process.env.NODE_ENV !== 'production') console.warn('[Utils] Invalid key definition');
    return;
  }

  const eventOpts = {
    bubbles: true, cancelable: false, composed: true, view: window,
    key: keyDef.key, code: keyDef.key, keyCode: keyDef.code, which: keyDef.code, charCode: keyDef.charCode || 0
  };

  const keyDownEvt = createEventStrategy('keydown', eventOpts);
  const keyUpEvt = createEventStrategy('keyup', eventOpts);

  // Explicitly mark keys this mod synthesises. Listeners that must only react
  // to a real remote press (perf_mon's hotkey, for one) cannot rely on
  // `evt.isTrusted === false` alone: on Chromium 38 events built via
  // document.createEvent('KeyboardEvent') can report isTrusted as undefined,
  // and `undefined === false` is false — so the guard would fail open and
  // treat screensaver-fix's 30s keep-alive burst as a user pressing a button.
  keyDownEvt[SYNTHETIC_KEY_FLAG] = true;
  keyUpEvt[SYNTHETIC_KEY_FLAG] = true;

  const codeDesc = createDescriptor(keyDef.code);
  const charDesc = createDescriptor(keyDef.charCode || 0);

  Object.defineProperties(keyDownEvt, { keyCode: codeDesc, which: codeDesc, charCode: charDesc });
  Object.defineProperties(keyUpEvt, { keyCode: codeDesc, which: codeDesc, charCode: charDesc });

  const color = COLOR_CODE_MAP.get(keyDef.code) || null;
  // A key that is no colour (UP from another keep-alive) leaves the record:
  // the echo of a colour sent just before still comes.
  if (color) {
    lastSentColor = color;
    lastSentAt = Date.now();
  }
  target.dispatchEvent(keyDownEvt);
  if (color) lastSentAt = Date.now();
  target.dispatchEvent(keyUpEvt);
  if (color) lastSentAt = Date.now();
}

export async function waitForChildAdd(parent, predicate, observeAttributes, abortSignal, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    let timer = null;

    const obs = new MutationObserver((mutations) => {
      for (let i = 0; i < mutations.length; i++) {
        const mut = mutations[i];

        if (mut.type === 'attributes') {
          if (predicate(mut.target)) {
            cleanup();
            resolve(mut.target);
            return;
          }
        } else if (mut.type === 'childList') {
          const addedNodes = mut.addedNodes;
          for (let j = 0; j < addedNodes.length; j++) {
            const node = addedNodes[j];
            if (node.nodeType !== 1) continue;

            if (predicate(node)) {
              cleanup();
              resolve(node);
              return;
            }
          }
        }
      }
    });

    const cleanup = () => {
      obs.disconnect();
      if (timer) clearTimeout(timer);
      if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      cleanup();
      reject(new Error('aborted'));
    };

    if (abortSignal) abortSignal.addEventListener('abort', onAbort);

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        cleanup();
        reject(new Error('waitForChildAdd timed out'));
      }, timeoutMs);
    }

    obs.observe(parent, {
      subtree: true,
      attributes: observeAttributes,
      childList: true
    });
  });
}
