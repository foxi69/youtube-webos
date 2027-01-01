/**
 * Keeps the TV's screensaver off. On webOS it can start when the <video> does
 * not fill the whole screen, so the watch page's is kept at full size; on
 * Shorts a key press is sent now and then. The TV's power service is also asked
 * not to start it while a video plays, a live stream is about to start or the
 * Black screen is on (registerScreenSaverRequest).
 *
 * Also unfreezes a video a screensaver left without its decoder (onPlaying).
 */

import { waitForChildAdd, sendKey, SELECTORS, REMOTE_KEYS, isWatchPage, isShortsPage, getVideo } from './utils';
import { lunaCall } from './webos-utils.js';
import { configRead } from './config.js';
import { isSearchOverVideo } from './search-over-video.js';
import { isLiveStartNear } from './live-start.js';

// Set to true when debugging the keep-alive / player-sizing logic.
const DEBUG = false;

function isPlayerHidden(video) {
  return video.style.display == 'none' || (video.style.top && video.style.top.indexOf('-') === 0);
}

// Cached Page State
let lastPageType = null;
let shortsKeepAliveTimer = null;
let shortsBufferTimer = null;
const STATE_PLAYING = 1;

function setShortsKeepAlive(enable) {
  if (enable) {
    if (shortsKeepAliveTimer) return;
    DEBUG && console.info('[ScreensaverFix] Shorts detected: Starting keep-alive (Yellow Key / 30s)');
    shortsKeepAliveTimer = window.setInterval(() => {
      // Check player state to ensure we only keep awake if actually playing
      const player = document.getElementById(SELECTORS.PLAYER_ID);
      const isPlaying = player && typeof player.getPlayerState === 'function' && player.getPlayerState() === STATE_PLAYING;
      if (!isPlaying) return;

      // Never log the element itself here: the console keeps a reference to it,
      // so a removed node would leak on every tick.
      DEBUG && console.log('[ScreensaverFix] keep-alive tick');

      // activeElement is document.body when nothing else has focus, null only pre-load.
      const target = document.activeElement || document.body;

      sendKey(REMOTE_KEYS.YELLOW, target);

      if (shortsBufferTimer) clearTimeout(shortsBufferTimer);
      shortsBufferTimer = window.setTimeout(() => {
        sendKey(REMOTE_KEYS.YELLOW_ALT, target);
        shortsBufferTimer = null;
      }, 250);
    }, 30000);
  } else {
    if (shortsKeepAliveTimer) {
      DEBUG && console.info('[ScreensaverFix] Stopping Shorts keep-alive');
      clearInterval(shortsKeepAliveTimer);
      shortsKeepAliveTimer = null;
    }
    if (shortsBufferTimer) {
      clearTimeout(shortsBufferTimer);
      shortsBufferTimer = null;
    }
  }
}

let rafPending = false;
let rafTargetVideo = null;

const playerCtrlObs = new MutationObserver((mutations) => {
  // Only watch page has a full-screen player fix logic.
  if (lastPageType !== 'WATCH') {
    playerCtrlObs.disconnect();
    return;
  }

  const video = mutations[0]?.target;
  // Both of these are normal during navigation teardown, not error conditions.
  if (!video || !(video instanceof HTMLVideoElement) || !video.isConnected) {
    DEBUG && console.warn('[ScreensaverFix] Video element gone, disconnecting observer');
    playerCtrlObs.disconnect();
    // The watch page may have a new <video>, which fires no page update.
    setTimeout(updateState, 0);
    return;
  }

  // A burst of style mutations is handled once per frame: each write costs a
  // reflow, slow on webOS 3.
  rafTargetVideo = video;
  if (rafPending) return;
  rafPending = true;

  requestAnimationFrame(() => {
    rafPending = false;
    const v = rafTargetVideo;
    rafTargetVideo = null;
    if (!v || !v.isConnected || lastPageType !== 'WATCH') return;
    if (isPlayerHidden(v)) return;

    const style = v.style;
    const tw = `${window.innerWidth}px`;
    const th = `${window.innerHeight}px`;
    try {
      // Only a value that differs is written: some webOS versions fire a
      // mutation for a write that changes nothing, which would loop for ever.
      if (style.width !== tw) style.width = tw;
      if (style.height !== th) style.height = th;
      if (style.left !== '0px') style.left = '0px';
      if (style.top !== '0px') style.top = '0px';
    } catch (e) {
      console.warn('[ScreensaverFix] Error updating video styles:', e);
      playerCtrlObs.disconnect();
    }
  });
});

// --- Keep App Open When Paused ---
// YouTube's CastLifecycleService closes the app once a video has been paused or
// over for 20 minutes (2 hours with no display): "Exiting app due to playback
// idleness". With the option on, that timer does nothing when it fires. Off by
// default: the exit also clears whatever state was left.
const IDLE_EXIT_DELAYS = { 1200000: true, 7200000: true };
const nativeSetTimeout = window.setTimeout;
function isIdleExit(fn) {
  try {
    return String(fn).indexOf('playback idleness') !== -1;
  } catch {
    return false;
  }
}
window.setTimeout = function (fn, delay) {
  if (!IDLE_EXIT_DELAYS[delay] || typeof fn !== 'function' || !isIdleExit(fn)) {
    return nativeSetTimeout.apply(window, arguments);
  }
  const args = Array.prototype.slice.call(arguments);
  args[0] = function () {
    if (!configRead('keepAppOpenWhenPaused')) return fn.apply(this, arguments);
  };
  return nativeSetTimeout.apply(window, args);
};

// --- webOS screensaver request ---
// Some TVs ignore the Yellow-key keep-alive above. The TV's power service
// announces each screensaver it is about to start to the clients registered for
// it, and one that answers ack:false holds it off. Where the service bridge is
// missing or refuses the call, the keep-alive stays as the fallback.
const TVPOWER_URI = 'luna://com.webos.service.tvpower/power/';
// Another name at each start: a TV may keep the registration of an app that ended
// without its beforeunload, and refuse the name then.
const SCREENSAVER_CLIENT = 'foxtended.' + Date.now().toString(36);

function isVideoPlaying() {
  if (lastPageType !== 'WATCH' && lastPageType !== 'SHORTS') return false;
  const video = getVideo();
  return !!(video && !video.paused && !video.ended);
}

// The Black screen (ui.js) is wanted black, also with the video paused or over.
const isBlackScreen = () => !!document.getElementById('oled-black-overlay');

// Held for the session: the subscription lasts as long as its bridge.
let screenSaverSubscription = null;

function registerScreenSaverRequest() {
  screenSaverSubscription = lunaCall(TVPOWER_URI + 'registerScreenSaverRequest', { subscribe: true, clientName: SCREENSAVER_CLIENT }, (res) => {
    if (res.returnValue === false) {
      DEBUG && console.info('[ScreensaverFix] Screensaver request refused:', res);
      // No subscription: the call is over (lunaCall let it go).
      screenSaverSubscription = null;
      return;
    }
    // The first answer only confirms the subscription; each screensaver about
    // to start comes with a timestamp to answer.
    if (res.timestamp === undefined) return;
    const refuse = isVideoPlaying() || isBlackScreen() || isLiveStartNear();
    DEBUG && console.info(`[ScreensaverFix] Screensaver request: ${refuse ? 'blocked (video playing, about to start or Black screen)' : 'allowed'}`);
    lunaCall(TVPOWER_URI + 'responseScreenSaverRequest', { clientName: SCREENSAVER_CLIENT, ack: !refuse, timestamp: res.timestamp });
  }, (res) => res.returnValue !== false);
}

registerScreenSaverRequest();

let currentVideoElement = null;

// The <video> itself, or a player subtree mounted with it inside.
const holdsVideo = (node) =>
  node instanceof HTMLVideoElement || !!(node.querySelector && node.querySelector('video'));

// A minimal stand-in for AbortController, which webOS 3 does not have:
// waitForChildAdd cancels through it.
function createWaitCanceller() {
  let onAbort = null;
  return {
    addEventListener(type, fn) { if (type === 'abort') onAbort = fn; },
    removeEventListener(type, fn) { if (onAbort === fn) onAbort = null; },
    cancel() {
      const fn = onAbort;
      onAbort = null;
      if (fn) fn();
    }
  };
}

// The pending wait for the watch page's <video>, cancelled on a page change.
let videoWait = null;

function unbindVideo() {
  playerCtrlObs.disconnect();
  currentVideoElement = null;
}

// The watch page's <video>, waited for if need be; null when it never mounts.
async function findWatchVideo() {
  const playerContainer = document.getElementById(SELECTORS.PLAYER_CONTAINER);
  const searchRoot = playerContainer || document.body;

  // Shared cached lookup (isConnected-guarded, invalidated on page change).
  const found = getVideo() || searchRoot.querySelector('video');
  if (found) return found;

  const wait = createWaitCanceller();
  videoWait = wait;
  try {
    const node = await waitForChildAdd(searchRoot, holdsVideo, false, wait);
    // The added node can be a player subtree with the <video> inside.
    return node instanceof HTMLVideoElement ? node : node.querySelector('video');
  } catch (e) {
    DEBUG && console.info('[ScreensaverFix] No video element to attach to:', e.message);
    return null;
  } finally {
    if (videoWait === wait) videoWait = null;
  }
}

async function bindWatchVideo() {
  try {
    const video = await findWatchVideo();

    // Double check we are still on Watch page after await
    if (!video || lastPageType !== 'WATCH' || video === currentVideoElement) return;

    if (currentVideoElement) playerCtrlObs.disconnect();
    currentVideoElement = video;

    if (video.isConnected) {
      playerCtrlObs.observe(video, {
        attributes: true,
        attributeFilter: ['style']
      });
    }
  } catch (e) {
    console.warn('[ScreensaverFix] Error attaching to video element:', e);
  }
}

const updateState = async () => {
  // The video plays on behind the search: its page's guards go on.
  const isWatch = isWatchPage() || isSearchOverVideo();
  const isShorts = isShortsPage();

  const newPageType = isWatch ? 'WATCH' : (isShorts ? 'SHORTS' : 'OTHER');

  if (newPageType === lastPageType) {
    // Watch to watch: bind a new <video>, unless a wait for it still runs.
    if (newPageType !== 'WATCH') return;
    if (currentVideoElement ? currentVideoElement.isConnected : videoWait) return;
    unbindVideo();
  }
  lastPageType = newPageType;

  if (videoWait) {
    videoWait.cancel();
    videoWait = null;
  }

  // Shorts: the keep-alive; any other page switches it off.
  setShortsKeepAlive(newPageType === 'SHORTS');

  if (newPageType === 'WATCH') await bindWatchVideo();
  else unbindVideo();
};

window.addEventListener('foxtended-page-update', updateState);
// A video-to-video navigation keeps the page type and may replace the <video>.
window.addEventListener('hashchange', updateState);

// --- Frozen picture after a video screensaver ---
// A video screensaver (Aerial, for example) takes the hardware decoder from the
// paused <video> without telling the page: the element then says it plays, yet
// no frame decodes and currentTime stands still until YouTube rebuilds the
// player about 20 s later. A seek makes the stale pipeline fail at once, so
// YouTube rebuilds it right away. It goes a little on, as one to the very same
// time may do nothing. From magicsk's fix (NicholasBly/youtube-webos PR #198).
const NUDGE_S = 0.1;
const STALL_CHECK_MS = 2000;
// A screensaver only starts after a long pause: after a shorter one, a slow but
// healthy start is left alone.
const MIN_PAUSE_MS = 30000;
// One nudge per this long, so a nudge that did not help does not loop.
const STALL_COOLDOWN_MS = 10000;
let lastStallNudge = 0;

// Each pause and play of a <video> starts a new generation; a check scheduled
// for an older one is dropped.
function nextStallGeneration(video) {
  video._foxtendedStallGen = (video._foxtendedStallGen || 0) + 1;
  return video._foxtendedStallGen;
}

function onPause(evt) {
  const video = evt.target;
  if (!(video instanceof HTMLVideoElement)) return;
  video._foxtendedPausedAt = Date.now();
  nextStallGeneration(video);
}

function checkStall(video, generation, startTime) {
  if (video._foxtendedStallGen !== generation || !video.isConnected) return;
  // Real buffering lowers readyState; frozen, it is ready but its clock stands.
  if (video.paused || video.seeking || video.readyState < 3) return;
  if (video.currentTime !== startTime) return;
  const wait = lastStallNudge + STALL_COOLDOWN_MS - Date.now();
  if (wait > 0) {
    // Another video was nudged a moment ago: look again once that is over.
    setTimeout(() => checkStall(video, generation, startTime), wait);
    return;
  }
  lastStallNudge = Date.now();
  DEBUG && console.info('[ScreensaverFix] Playback frozen after a long pause, seeking at', startTime);
  // Not to its end, which would end it. A length not known (NaN) stops nothing.
  const to = startTime + NUDGE_S;
  video.currentTime = to >= video.duration ? startTime : to;
}

function onPlaying(evt) {
  const video = evt.target;
  if (!(video instanceof HTMLVideoElement)) return;
  const pausedAt = video._foxtendedPausedAt;
  video._foxtendedPausedAt = 0;
  const generation = nextStallGeneration(video);
  if (!pausedAt || Date.now() - pausedAt < MIN_PAUSE_MS) return;
  const startTime = video.currentTime;
  setTimeout(() => checkStall(video, generation, startTime), STALL_CHECK_MS);
}

// Media events do not bubble; capturing on document covers every <video>.
document.addEventListener('pause', onPause, true);
document.addEventListener('playing', onPlaying, true);

// Initial Check
if (document.body) updateState();
else document.addEventListener('DOMContentLoaded', updateState);

window.addEventListener('beforeunload', () => {
  playerCtrlObs.disconnect();
  window.removeEventListener('foxtended-page-update', updateState);
  window.removeEventListener('hashchange', updateState);
  document.removeEventListener('pause', onPause, true);
  document.removeEventListener('playing', onPlaying, true);
  if (videoWait) videoWait.cancel();
  if (screenSaverSubscription) {
    try { screenSaverSubscription.cancel(); } catch { /* ignore */ }
    screenSaverSubscription = null;
  }
  currentVideoElement = null;
  setShortsKeepAlive(false);
});
