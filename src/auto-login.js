import { configRead, configAddChangeListener, noteSelectorPick } from './config.js';
import { SELECTORS, REMOTE_KEYS, isGuestMode, sendKey } from './utils';
import { ResolveCommandRegistry } from './app_api/index';
import { hasCastParams } from './block-webos-cast';
import './auto-login.css';

const STORAGE_KEY = 'yt.leanback.default::recurring_actions';
const TARGET_ACTIONS = [
  'startup-screen-account-selector-with-guest',
  'whos_watching_fullscreen_zero_accounts',
  'startup-screen-signed-out-welcome-back'
];

const BYPASS_BODY_CLASS = 'foxtended-bypassing-login';
// The selector is bypassed only this long after a start or a relaunch; later,
// opening it is the viewer's choice.
const BYPASS_WINDOW_MS = 15000;
// Until when that is: closed by the bypass itself, so it happens once.
let bypassUntil = Date.now() + BYPASS_WINDOW_MS;
let pageObserverAttached = false;

const WHOS_WATCHING_SHIFT_MS = 7 * 24 * 60 * 60 * 1000;
const ALWAYS_ASK_REFRESH_MS = 60 * 1000;
let alwaysAskTimer = null;

/**
 * Disables "Who's watching" by pushing the lastFired date 7 days into the future.
 * Credit: reisxd || https://github.com/reisxd/TizenTube/
 */
function disableWhosWatching(enable = true) {
  const targetDate = enable ? Date.now() + WHOS_WATCHING_SHIFT_MS : Date.now();
  if (setWhosWatchingLastFired(targetDate)) {
    console.info(`Auto login: "Who's watching" screens ${enable ? 'disabled' : 'enabled'}`);
  }
}

/**
 * Makes "Who's watching" show on every launch by dating lastFired 7 days back.
 * YouTube stamps it anew when the screen shows, so it is dated back again every
 * minute.
 * Same approach as TizenTube's "Permanently enable Who's Watching" option.
 */
function setAlwaysAskWhosWatching(enable, keepAccount = false) {
  if (alwaysAskTimer) {
    clearInterval(alwaysAskTimer);
    alwaysAskTimer = null;
  }
  if (!enable) return;

  const apply = () => setWhosWatchingLastFired(Date.now() - WHOS_WATCHING_SHIFT_MS);
  if (keepAccount) {
    // Dated now, as if the screen had just been shown: not due on this page.
    // The timer below dates it back for the next launch.
    setWhosWatchingLastFired(Date.now());
    console.info('[Auto Login] Account chosen earlier in this session: kept');
  } else if (apply()) console.info('[Auto Login] "Who\'s watching" will be shown on every launch');
  alwaysAskTimer = setInterval(apply, ALWAYS_ASK_REFRESH_MS);
}

// Returns true if any of the account selector records were updated.
function setWhosWatchingLastFired(targetDate) {
  try {
    const storedData = localStorage.getItem(STORAGE_KEY);
    if (!storedData) {
      console.warn('Auto login: No recurring actions found');
      return false;
    }

    const json = JSON.parse(storedData);
    const actions = json.data?.data;

    if (!actions) return false;

    let isModified = false;

    for (const key of TARGET_ACTIONS) {
      if (actions[key]) {
        actions[key].lastFired = targetDate;
        isModified = true;
      }
    }

    if (isModified) localStorage.setItem(STORAGE_KEY, JSON.stringify(json));
    return isModified;
  } catch (error) {
    console.error('Auto login: Failed to update settings:', error);
    return false;
  }
}

/**
 * Keeps the Premium / Premium Lite promo page away. YouTube stores when it last
 * showed the promo and how many times, and checks both before it shows it
 * again: the time is dated ahead and the count raised, so YouTube itself
 * decides not to.
 */
const PROMO_SUFFIXES = ['promo-coupon-shown-timestamp', 'promo-coupon-shown-times'];
const LEANBACK_PREFIX = 'yt.leanback.default::';
// Long, as the promo can come mid-session and a TV app can stay open for weeks.
const PROMO_SUPPRESS_MS = 365 * 24 * 60 * 60 * 1000;
const PROMO_SHOWN_TIMES = 99;
// About the lifetime YouTube gives these records. Renewed with each write: an
// expired record counts as absent, and the promo would come back.
const PROMO_ENVELOPE_TTL_MS = 360 * 24 * 60 * 60 * 1000;

function promoValueFor(suffix) {
  return suffix === 'promo-coupon-shown-times'
    ? PROMO_SHOWN_TIMES
    : Date.now() + PROMO_SUPPRESS_MS;
}

function disablePromoUpsell(enable = true) {
  try {
    const targets = new Set();

    // Matched by the suffix: the namespace before it is not always `default`.
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      for (const suffix of PROMO_SUFFIXES) {
        if (key.slice(-suffix.length) === suffix) targets.add(key);
      }
    }

    // On a fresh install neither record exists yet: the default ones are made.
    for (const suffix of PROMO_SUFFIXES) targets.add(LEANBACK_PREFIX + suffix);

    let count = 0;
    for (const key of targets) {
      let suffix = null;
      for (const candidate of PROMO_SUFFIXES) {
        if (key.slice(-candidate.length) === candidate) suffix = candidate;
      }
      if (!suffix) continue;

      let envelope = null;
      const existing = localStorage.getItem(key);
      if (existing) {
        try {
          envelope = JSON.parse(existing);
        } catch {
          envelope = null;
        }
      }
      if (!envelope || typeof envelope !== 'object') {
        envelope = { data: 0, creation: Date.now() };
      }

      // Only `data` and the expiry change; the rest of the record stays as
      // YouTube wrote it.
      envelope.data = enable ? promoValueFor(suffix) : 0;
      envelope.expiration = Date.now() + PROMO_ENVELOPE_TTL_MS;
      localStorage.setItem(key, JSON.stringify(envelope));
      count++;
    }

    if (count) console.info(`[Auto Login] Premium upsell ${enable ? 'suppressed' : 'restored'} (${count} records)`);
  } catch (error) {
    console.error('[Auto Login] Failed to update promo settings:', error);
  }
}

const INLINE_PLAYBACK_KEY = 'yt.leanback.default::inline-playback-enabled';
// YouTube's own record from before Video Previews first forced it ({ value: the
// raw record, or null for none}), put back on Default.
const INLINE_PLAYBACK_SAVED_KEY = 'foxtended-inline-playback-saved';

// The record as last forced here. Another one in its place is YouTube's own,
// newer than the saved one.
let forcedRecord = null;

function youTubeWroteSince() {
  const record = localStorage.getItem(INLINE_PLAYBACK_KEY);
  return forcedRecord !== null && record !== null && record !== forcedRecord;
}

function restoreInlinePlayback() {
  try {
    const saved = localStorage.getItem(INLINE_PLAYBACK_SAVED_KEY);
    if (saved === null) return;
    if (youTubeWroteSince()) {
      localStorage.removeItem(INLINE_PLAYBACK_SAVED_KEY);
      forcedRecord = null;
      return;
    }
    let value = null;
    try {
      value = JSON.parse(saved).value;
    } catch {
      value = null;
    }
    if (typeof value === 'string') localStorage.setItem(INLINE_PLAYBACK_KEY, value);
    else localStorage.removeItem(INLINE_PLAYBACK_KEY);
    // Removed last: a refused write above keeps the backup for the next
    // Default.
    localStorage.removeItem(INLINE_PLAYBACK_SAVED_KEY);
    forcedRecord = null;
    console.info('[Auto Login] Inline playback (previews) given back to YouTube\'s own setting');
  } catch (error) {
    console.error('[Auto Login] Failed to restore inline playback setting:', error);
  }
}

// Search Over the Video keeps previews off, whatever Video Previews is set to meanwhile.
let previewsHeldOff = false;

/** Previews off until let go; then Video Previews as it is set by then. False when they could not be turned off. */
export function holdPreviewsOff(held) {
  previewsHeldOff = held;
  setInlinePlayback(configRead('videoPreviews'));
  try {
    return !held || localStorage.getItem(INLINE_PLAYBACK_KEY) === JSON.stringify({ data: false });
  } catch {
    return false;
  }
}

/** Video Previews' part in YouTube's own setting: Off forces it off, Without and With sound on. */
function setInlinePlayback(mode) {
  if (previewsHeldOff) mode = 'off';
  if (mode === 'default') {
    restoreInlinePlayback();
    return;
  }

  const isEnabled = mode !== 'off';
  try {
    if (localStorage.getItem(INLINE_PLAYBACK_SAVED_KEY) === null || youTubeWroteSince()) {
      localStorage.setItem(INLINE_PLAYBACK_SAVED_KEY, JSON.stringify({ value: localStorage.getItem(INLINE_PLAYBACK_KEY) }));
    }
    const record = JSON.stringify({ data: isEnabled });
    localStorage.setItem(INLINE_PLAYBACK_KEY, record);
    forcedRecord = record;
    console.info(`[Auto Login] Inline playback (previews) forced to: ${isEnabled}`);
  } catch (error) {
    console.error('[Auto Login] Failed to update inline playback setting:', error);
  }
}

export function initPreviews() {
  // Applied late, as YouTube overrides the record while it loads. Default too:
  // a record forced earlier is given back to YouTube.
  setTimeout(() => {
    setInlinePlayback(configRead('videoPreviews'));
  }, 2500);
}

// The rules that hide the selector are in auto-login.css, under this class.
function injectBypassCSS() {
  if (document.body) document.body.classList.add(BYPASS_BODY_CLASS);
}

function finalizeBypass() {
  console.info('[Auto Login] Bypass: Done. Cleaning up...');
  setTimeout(() => {
    if (document.body) document.body.classList.remove(BYPASS_BODY_CLASS);
  }, 2000);
}

function shouldAutoSelectAccount() {
  return configRead('enableAutoLogin') && configRead('autoSelectAccount');
}

// Whether the selector is gone (a forced bypass never asks). If so, the bypass
// is given up and the page shown again.
function selectorLeft(force) {
  if (force || (document.body && document.body.classList.contains(SELECTORS.ACCOUNT_SELECTOR))) return false;
  if (document.body) document.body.classList.remove(BYPASS_BODY_CLASS);
  return true;
}

// "Always ask" asks until an account is chosen; later pages of the same session
// keep it for an hour after the last page load or pick, as LG's search and an
// account switch load the page again. A cast still asks: someone else may be
// casting.
const SESSION_KEY = 'foxtended-account-chosen';
const CHOSEN_FOR_MS = 60 * 60 * 1000;
// A video the app was started with before an account was chosen: held back, so
// it does not play behind the selector, and opened after the pick.
const PENDING_VIDEO_KEY = 'foxtended-pending-video';

function chosenWithinHour() {
  try {
    const at = Number(sessionStorage.getItem(SESSION_KEY));
    return !!at && Date.now() - at <= CHOSEN_FOR_MS;
  } catch {
    return false;
  }
}

function accountChosenInSession() {
  try {
    if (!chosenWithinHour() || hasCastParams(window.location.search)) return false;
    sessionStorage.setItem(SESSION_KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

// Read once, as the page starts: initAccountSelection and the selector's hook use it.
const keepSessionAccount = configRead('enableAutoLogin') && accountChosenInSession();

function openPendingVideo() {
  let href = null;
  try {
    href = sessionStorage.getItem(PENDING_VIDEO_KEY);
    sessionStorage.removeItem(PENDING_VIDEO_KEY);
  } catch { /* no storage */ }
  if (!href) return;
  console.info('[Auto Login] Account chosen: opening the video held back');
  // The address first, then a reload: a hash route alone would not reload.
  window.history.replaceState(null, '', href);
  window.location.reload();
}

function holdVideoUntilChosen() {
  if (!configRead('enableAutoLogin') || configRead('autoSelectAccount')) return;
  try {
    const url = new URL(window.location.href);
    if (hasCastParams(url.search)) {
      // A cast supersedes a video still held back: not opened over it later.
      sessionStorage.removeItem(PENDING_VIDEO_KEY);
      return;
    }
    // YouTube may have turned ?v= into its own route before this runs.
    const route = /^#\/watch\?/.test(url.hash) ? new URLSearchParams(url.hash.slice(url.hash.indexOf('?') + 1)) : null;
    // A playlist alone (a link from another app) plays its first video.
    const plays = (params) => params.get('v') || params.get('list');
    if (!plays(url.searchParams) && !(route && plays(route))) return;
    // Kept whole (start time, playlist); Home is the address without the video.
    sessionStorage.setItem(PENDING_VIDEO_KEY, url.href);
    const later = new URL(url.href);
    for (const key of ['v', 't', 'list', 'index']) later.searchParams.delete(key);
    later.hash = '#/';
    const home = later.href;
    if (plays(url.searchParams)) window.history.replaceState(window.history.state, '', home);
    // Only the route changes (no reload): YouTube shows Home under the selector.
    if (route) window.location.replace('#/');
    // Stops the player already started on the route, which would play on unseen.
    // Media events do not bubble, but reach a capture listener.
    const stop = (video) => {
      try {
        if (sessionStorage.getItem(PENDING_VIDEO_KEY) && video && typeof video.pause === 'function' && !video.paused) video.pause();
      } catch { /* no storage */ }
    };
    document.addEventListener('playing', (evt) => stop(evt.target), true);
    // Indexed: webOS 3 has no NodeList iterator.
    const videos = document.querySelectorAll('video');
    for (let i = 0; i < videos.length; i++) stop(videos[i]);
    console.info('[Auto Login] No account chosen yet: the video waits for the selector');
  } catch { /* no storage or history */ }
}

// "Always ask" also when the app comes back from the background: with Quick
// Start+ the TV keeps it running while off, so there is no new start to ask at.
// LG's voice search only blurs the app, so it does not count.
let wasHidden = false;

function askAfterBackground() {
  if (document.hidden) {
    wasHidden = true;
    return;
  }
  if (!wasHidden) return;
  wasHidden = false;
  if (configRead('autoSelectAccount')) return;
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch { /* no storage */ }
  console.info('[Auto Login] Back from the background: asking who is watching');
  // Home, as on a new start: the page dates the selector back as it loads.
  const url = new URL(window.location.href);
  for (const key of ['v', 't', 'list', 'index']) url.searchParams.delete(key);
  url.hash = '#/';
  window.history.replaceState(null, '', url.href);
  window.location.reload();
}

/** A relaunch that brings a video: asked on the page it loads, which holds the video back. With `restarts`, as at every start. */
export function askOnNextPage(restarts) {
  if (!wasHidden && !restarts) return;
  wasHidden = false;
  if (restarts) {
    // The start page is asked for, not the video held back.
    try { sessionStorage.removeItem(PENDING_VIDEO_KEY); } catch { /* no storage */ }
  }
  if (configRead('autoSelectAccount')) return;
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch { /* no storage */ }
}

document.addEventListener('visibilitychange', askAfterBackground);

// An account switch reloads the page: the video held back opens on this one.
if (keepSessionAccount) openPendingVideo();
else holdVideoUntilChosen();

// A pick on the selector (an account or the guest) is YouTube's
// onIdentityChanged command: passed on, and noted for the session. A video held
// back opens after it, as a pick of the same account does not reload the page.
function noteAccountChosen(resolveCommand, payload, extra) {
  try {
    sessionStorage.setItem(SESSION_KEY, String(Date.now()));
  } catch { /* no storage */ }
  // Not the app's own pick, which carries on with whoever was watching.
  if (!document.body || !document.body.classList.contains(BYPASS_BODY_CLASS)) noteSelectorPick();
  const result = resolveCommand(payload, extra);
  setTimeout(openPendingVideo, 1000);
  return result;
}

/**
 * Answers "Who's watching?" before it is shown: YouTube opens the selector with
 * a startAccountSelectorCommand, and what a pick of the current account gives
 * (onIdentityChanged, isSameIdentity) is run in its place. The key presses
 * below are for a selector that comes up all the same.
 *
 * As Bolli YouTube does it (github.com/aktiwers/bolli-youtube, GPL-3.0,
 * player/tv-page.ts).
 */
function answerAccountSelector(resolveCommand, payload, extra) {
  const command = payload.startAccountSelectorCommand;
  // Once after a start or a relaunch: later, opening the selector is the
  // viewer's choice. With "always ask" a later page of the session keeps its
  // account too; the hour is checked again, as a relaunch may come late on the
  // same page.
  const keep = configRead('enableAutoLogin') &&
    (configRead('autoSelectAccount') || (keepSessionAccount && chosenWithinHour()));
  if (!keep || !command || typeof command !== 'object' || Date.now() > bypassUntil) {
    return resolveCommand(payload, extra);
  }
  bypassUntil = 0;
  console.info('[Auto Login] Account selector answered with the current account');
  return resolveCommand({
    onIdentityChanged: {
      identityActionContext: {
        nextEndpoint: command.nextEndpoint,
        eventTrigger: 'ACCOUNT_EVENT_TRIGGER_WHOS_WATCHING',
        reloadRequired: undefined
      },
      isSameIdentity: true
    },
    commandMetadata: { webCommandMetadata: { clientAction: true } }
  });
}

ResolveCommandRegistry.setHooks({ startAccountSelectorCommand: answerAccountSelector, onIdentityChanged: noteAccountChosen })
  .catch((err) => console.warn('[Auto Login] No command hook for the account selector:', err && err.message));

export function attemptActiveBypass(force = false) {
  if (!shouldAutoSelectAccount()) return;
  const isSelector = document.body && document.body.classList.contains(SELECTORS.ACCOUNT_SELECTOR);

  // On every load, not only one with launch parameters.
  if (!isSelector && !force) return;
  if (!force && Date.now() > bypassUntil) return;

  console.info('[Auto Login] Active Bypass: Selector Detected! Executing sequence...');
  bypassUntil = 0;
  injectBypassCSS();

  setTimeout(() => {
    // The option may have been turned off during the delay; stop and unhide the selector
    if (!shouldAutoSelectAccount()) {
      bypassUntil = Date.now() + BYPASS_WINDOW_MS;
      if (document.body) document.body.classList.remove(BYPASS_BODY_CLASS);
      return;
    }
    // The viewer left the selector meanwhile: the keys would go to the page on
    // screen now.
    if (selectorLeft(force)) return;
    if (isGuestMode()) {
      sendKey(REMOTE_KEYS.DOWN);
      setTimeout(() => {
        // ...also between the guest's Down and Enter.
        if (selectorLeft(force)) return;
        sendKey(REMOTE_KEYS.ENTER);
        finalizeBypass();
      }, 200);
    } else {
      sendKey(REMOTE_KEYS.ENTER);
      finalizeBypass();
    }
  }, 500);
}

/** A relaunch: the window opens again, from now. */
export function resetActiveBypass() {
  bypassUntil = Date.now() + BYPASS_WINDOW_MS;
}

function setupActiveBypassListener() {
  if (pageObserverAttached) return;
  window.addEventListener('foxtended-page-update', (evt) => {
    if (evt.detail && evt.detail.isAccountSelector) {
      attemptActiveBypass();
    }
  });
  pageObserverAttached = true;
  // utils.js reports the first page state before this listener is in, so a
  // selector already on screen is looked for here.
  if (document.body && document.body.classList.contains(SELECTORS.ACCOUNT_SELECTOR)) attemptActiveBypass();
}

function initAutoLogin() {
  if (configRead('enableAutoLogin')) {
    console.info('[Auto Login] Initializing...');
    if (configRead('autoSelectAccount')) disableWhosWatching();
    disablePromoUpsell();
    setupActiveBypassListener();
  }
}

function initAccountSelection() {
  if (!configRead('autoSelectAccount')) setAlwaysAskWhosWatching(true, keepSessionAccount);
}

// At once too: drawn with previews on, Home's first tile would play one all the
// same.
if (configRead('videoPreviews') === 'off') setInlinePlayback('off');

document.readyState === 'loading'
  ? document.addEventListener('DOMContentLoaded', () => { initAutoLogin(); initAccountSelection(); initPreviews(); })
  : (initAutoLogin(), initAccountSelection(), initPreviews());

configAddChangeListener('enableAutoLogin', ({ detail }) => {
  if (detail.newValue) {
    console.info('Auto login setting enabled');
    initAutoLogin();
  } else {
    console.info('Auto login disabled');
    // Reset local storage time value, unless "always ask" is keeping it in the past
    if (configRead('autoSelectAccount')) disableWhosWatching(false);
    disablePromoUpsell(false);
  }
});

configAddChangeListener('autoSelectAccount', ({ detail }) => {
  setAlwaysAskWhosWatching(!detail.newValue);
  // Turning auto-select back on restores the 7 day suppression if auto login is on
  if (detail.newValue && configRead('enableAutoLogin')) disableWhosWatching(true);
});

configAddChangeListener('videoPreviews', ({ detail }) => {
  setInlinePlayback(detail.newValue);
});
