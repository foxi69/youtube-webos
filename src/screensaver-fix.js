/**
 * On webOS, when a video element doesn't perfectly fill
 * the entire screen, the screensaver can kick in.
 *
 * Also asks the TV itself, through its power service, not to start the
 * screensaver while a video plays, a live stream is about to start or the Black
 * screen is on (best effort; see registerScreenSaverRequest), and unfreezes a
 * video that a screensaver started during a pause left without its decoder (see
 * onPlaying).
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

      // NOTE: never log the element itself here. console.log(msg, node) makes
      // the console retain a strong reference to a DOM node that may since
      // have been removed — a slow leak firing every 30s for the whole
      // Shorts session on a runtime with no way to drain the buffer.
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
    // The page may still be the watch page with a new <video>: look again.
    // (foxtended-page-update fires on a page-type change only.)
    setTimeout(updateState, 0);
    return;
  }

  // Coalesce bursts of style mutations into one rAF — Chrome 38 on webOS 3
  // pays a heavy reflow cost per write, so we read window dimensions and
  // diff against current style.* only once per frame.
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
      // Some webOS versions fire a mutation even when assignment is a no-op,
      // causing an infinite loop — only write when the value actually differs.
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
// YouTube's CastLifecycleService closes the app once a video has been paused
// or has ended for 20 minutes (2 hours with no display): "Exiting app due to
// playback idleness". A paused video always ends up under the TV's
// screensaver, so the app was gone when the screensaver ended. That one timer
// still runs, so YouTube can clear it as before, but the option is read when
// it fires: on, it does nothing. A switch during a pause counts too. The TV's
// own power settings still turn it off. Off by default: the exit also clears
// whatever state was left.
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
// The Yellow-key keep-alive above is ignored by some TVs, so longer Shorts
// still ended in the screensaver (NicholasBly/youtube-webos#46). The TV's
// power service announces each screensaver it is about to start to the
// clients registered for it, and a client answering ack:false holds it off.
// Best effort: PalmServiceBridge (the webOS service bridge) may be missing or
// the call refused on a given firmware; the keep-alive stays as the fallback.
const TVPOWER_URI = 'luna://com.webos.service.tvpower/power/';
// Another name at each start: a TV may keep the registration of an app that
// ended without its beforeunload (for its memory, say), and refuse the name then.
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
    // The first answer only confirms the subscription; each screensaver the
    // TV is about to start comes with a timestamp to answer.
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

// waitForChildAdd cancels through an AbortSignal-like object; AbortController
// is missing on webOS 3 (Chromium 38), so this is the minimal stand-in.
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

// The pending wait for a <video> on the watch page, cancelled on a page change
// so its observer does not outlive the page.
let videoWait = null;

function unbindVideo() {
  playerCtrlObs.disconnect();
  currentVideoElement = null;
}

// The watch page's <video>, waited for when it has not mounted yet; null when
// it never does (left the page, or the 30s wait ran out).
async function findWatchVideo() {
  const playerContainer = document.getElementById(SELECTORS.PLAYER_CONTAINER);
  // If container exists, search inside it. If not, fallback to body.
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
    // Watch to watch: bind a remounted <video>, or one that mounted after the
    // wait for it ran out; a wait still running is left to find it.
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
// A video screensaver (Aerial, for example) takes the hardware decoder from
// the paused <video> without telling the page. On play the element fires
// 'playing' and reports readyState 4, yet no frame decodes and currentTime
// stands still until YouTube's own stall watchdog rebuilds the player about
// 20s later. A seek makes the stale pipeline fail at once, and YouTube
// rebuilds it right away (about 4s in all on a webOS 8 TV, with a seek in
// place). (From magicsk's fix, NicholasBly/youtube-webos PR #198, fork watch
// #51.) It goes a little on: one to the very same time may do nothing
// (speed/position-watch.js met that on webOS 25).
const NUDGE_S = 0.1;
const STALL_CHECK_MS = 2000;
// A screensaver only starts after a long pause, so first plays, seeks,
// rebuffers and short pauses are left alone: a slow but healthy start must
// not be seeked, nor use up the cooldown meant for a real stall.
const MIN_PAUSE_MS = 30000;
// One nudge per this long, so a nudge that did not help does not loop.
const STALL_COOLDOWN_MS = 10000;
let lastStallNudge = 0;

// Each pause and play of a <video> starts a new generation; a check scheduled
// for an older one is dropped, so it cannot seek after a later pause or play.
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
  // Real buffering lowers readyState and fires 'waiting'; this is "ready,
  // playing, yet the clock never moved".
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
