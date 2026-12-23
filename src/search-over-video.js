import { configRead, configAddChangeListener } from './config.js';
import { announcePage, getVideo, isWatchAddress, isWatchPage, playerVideoId, SELECTORS, videoIdOf } from './utils.js';
import { holdPreviewsOff } from './auto-login.js';
import { ResolveCommandRegistry } from './app_api/index';
import './search-over-video.css';

/**
 * Search Over the Video (#349): Yellow on a playing video opens YouTube's
 * search, which pauses the video and hides the player. With this the video
 * plays on, seen behind the search page and its results. Back goes on with it
 * without a break, and so does Yellow again (YouTube's own second Yellow starts
 * the voice search); opening a result plays that one.
 *
 * Previews stay off meanwhile: YouTube plays them in the same player, and the
 * one of a focused result took the video's place (webOS 26, 2026-12-19).
 */
// YouTube pauses the video before the page changes, and stops the player after:
// on webOS 23 only 0.6 s after (#350). Longer ago, or later, it is the viewer's.
const OWN_PAUSE_MS = 3000;
// Both codes of one Yellow press come within this.
const PRESS_MS = 500;
// The keys YouTube pauses or stops the video on: Pause, Stop, Play/Pause.
const PAUSE_KEYS = [19, 178, 179];

let wasWatch = isWatchPage();
let pausedAt = 0; // 0: no pause since it last played
let pausedAtKey = false; // already paused as the last key or pointer button went down: by the viewer, not for the search
let startedAt = 0;
let active = false;
let searchedId = null; // the video left playing for the search
let watchAddress = ''; // of the watch page left last
let heldPlayer = null;
let watchPageGone = false; // Back would not lead to the video
let openedAgain = ''; // the video whose page is being opened again while it plays
let closedAt = 0;
let closeTurn = 0; // moved on by each search and each close: only the newest close counts
// The last Yellow press closed the search: its repeats are used up here.
let closedByPress = false;
// When YouTube was asked to go back: a second request before its page changes would go back twice.
let sentAt = 0;
const SENT_WAIT_MS = 3000;

/** Whether the video playing outside its own page is the one left for the search, not a preview. */
export const isSearchOverVideo = () => active;

/**
 * After the search: whether the page of the video it lay over is open again, not
 * that of a result. Null while the address is no watch page's.
 */
export function isSearchedVideoBack() {
  const hash = location.hash;
  if (!isWatchAddress(hash)) return null;
  const id = videoIdOf(hash);
  return id ? id === searchedId : hash === watchAddress;
}

function play(video) {
  const started = video.play();
  if (started && started.catch) started.catch(() => { /* paused again meanwhile */ });
}

/**
 * On a video opened from the search, YouTube stops the player as the next
 * search opens, which unloads the video: that one stop is left out. The watch
 * page is gone from YouTube's history then: closing the search opens the page
 * again, and the load of the video, which plays already, is left out too.
 */
function holdPlayer() {
  const yttv = window._yttv;
  for (const key in yttv) {
    let player;
    try { player = yttv[key]; } catch { continue; }
    if (!player || typeof player.stopVideo !== 'function') continue;
    if (player === heldPlayer) return;
    heldPlayer = player;
    const stopVideo = player.stopVideo;
    player.stopVideo = function (...args) {
      if (active && Date.now() - startedAt < OWN_PAUSE_MS) {
        watchPageGone = true;
        return undefined;
      }
      return stopVideo.apply(this, args);
    };
    const load = player.loadVideoByPlayerVars;
    if (typeof load !== 'function') return;
    player.loadVideoByPlayerVars = function (vars, ...rest) {
      const again = openedAgain && Date.now() - sentAt < SENT_WAIT_MS && vars && vars.video_id === openedAgain;
      openedAgain = '';
      const video = getVideo();
      if (!again || !video || !video.currentTime || video.ended || playerVideoId() !== vars.video_id) return load.call(this, vars, ...rest);
      // The new page's button learns only from a change that the video plays.
      if (!video.paused) video.pause();
      play(video);
      return undefined;
    };
    return;
  }
}

function start() {
  const video = getVideo();
  // Not started yet, or behind a sign-in screen: nothing to leave playing.
  if (!video || !video.currentTime || video.ended || pausedAtKey || (pausedAt && Date.now() - pausedAt > OWN_PAUSE_MS)) return;
  // A preview would take the video's place: then the search stays as in YouTube.
  if (!holdPreviewsOff(true)) {
    holdPreviewsOff(false);
    return;
  }
  active = true;
  searchedId = playerVideoId();
  startedAt = Date.now();
  closeTurn++;
  sentAt = 0;
  watchPageGone = false;
  openedAgain = '';
  holdPlayer();
  document.documentElement.classList.add(SELECTORS.SEARCH_OVER_VIDEO);
  play(video);
}

function stop() {
  if (!active) return;
  active = false;
  document.documentElement.classList.remove(SELECTORS.SEARCH_OVER_VIDEO);
  holdPreviewsOff(false);
}

/** Yellow during the search: back to the video. True when the press is used up here. */
export function closeSearchOverVideo(repeat) {
  const now = Date.now();
  if (repeat && closedByPress) return true;
  // The second code of the press that closed it: YouTube would open the search again.
  if (now - closedAt < PRESS_MS) return true;
  closedByPress = false;
  if (!active) return false;
  // Still the press that opened it: held, or its second code.
  if (repeat || now - startedAt < PRESS_MS) return true;
  closedByPress = true;
  if (now - sentAt < SENT_WAIT_MS) return true;
  closedAt = now;
  const turn = ++closeTurn;
  ResolveCommandRegistry.getInstance().then((registry) => {
    // Left meanwhile, also when another search is open by now, or pressed again.
    if (!active || turn !== closeTurn) return;
    // shortcut: a playlist is not carried along, add its id when someone misses it.
    const command = watchPageGone
      ? {
        watchEndpoint: {
          videoId: document.getElementById(SELECTORS.PLAYER_ID).getVideoData().video_id,
          startTimeSeconds: Math.floor(getVideo().currentTime)
        }
      }
      : { signalAction: { signal: 'HISTORY_BACK' } };
    sentAt = Date.now();
    openedAgain = watchPageGone ? command.watchEndpoint.videoId : '';
    registry.dispatchCommand(command);
  }).catch((err) => console.warn('[SearchOverVideo] Could not go back to the video:', err));
  return true;
}

// Left for a page without the player: paused, as YouTube had it.
function stopAndPause() {
  if (!active) return;
  stop();
  const video = getVideo();
  if (video) video.pause();
}

window.addEventListener('foxtended-page-update', ({ detail }) => {
  if (detail.isSearch) {
    if (wasWatch && configRead('searchOverVideo')) start();
  } else if (detail.isWatch || detail.isShorts) stop();
  else stopAndPause();
  wasWatch = detail.isWatch;
});

// Capture: media events do not bubble.
document.addEventListener('pause', (evt) => {
  const video = evt.target;
  if (video !== getVideo() || video.ended || !video.paused) return;
  pausedAt = Date.now();
  if (active && pausedAt - startedAt < OWN_PAUSE_MS) play(video);
}, true);
document.addEventListener('play', () => { pausedAt = 0; pausedAtKey = false; }, true);
function notePaused() {
  const video = getVideo();
  pausedAtKey = !!video && video.paused;
}
window.addEventListener('mousedown', notePaused, true);
window.addEventListener('keydown', (evt) => {
  // A held key repeats after YouTube's own pause.
  if (!evt.repeat) notePaused();
  // What stops the video from here on is the viewer's.
  if (PAUSE_KEYS.includes(evt.keyCode)) startedAt = 0;
}, true);
// Gone from the address by the time the page has changed.
window.addEventListener('hashchange', ({ oldURL = '' }) => {
  const hash = oldURL.slice(oldURL.indexOf('#'));
  if (isWatchAddress(hash)) watchAddress = hash;
});

// Over with the search still open: what the other modules kept for the video ends,
// unless Repeat Video has started it again by then (it looks every 100 ms).
// Unloaded by YouTube meanwhile, the video no longer says that it has ended, and
// one that plays can be the next of a playlist.
document.addEventListener('ended', (evt) => {
  if (evt.target !== getVideo()) return;
  setTimeout(() => {
    const video = getVideo();
    if (!active || (video && !video.paused && !video.ended && playerVideoId() === searchedId)) return;
    stop();
    announcePage();
  }, 300);
}, true);

configAddChangeListener('searchOverVideo', ({ detail }) => {
  if (detail.newValue || !active) return;
  stopAndPause();
  announcePage();
});
