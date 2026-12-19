import { configRead, configAddChangeListener } from './config.js';
import { getVideo } from './utils.js';
import { setInlinePlayback } from './auto-login.js';
import './search-over-video.css';

/**
 * Search Over the Video (#349): Yellow on a playing video opens YouTube's
 * search, which pauses the video and hides the player. With this the video
 * plays on, seen behind the search page and its results. Back goes on with it
 * without a break; opening a result plays that one.
 *
 * Previews stay off meanwhile: YouTube plays them in the same player, and the
 * one of a focused result took the video's place (webOS 26, 2026-12-19).
 */
const ACTIVE_CLASS = 'foxtended-search-over-video';
// YouTube pauses the video just before the page changes, and the event of it comes
// after; a pause longer ago, or later, is the viewer's.
const OWN_PAUSE_MS = 1500;

let wasWatch = false;
let pausedAt = 0; // 0: no pause since it last played
let startedAt = 0;
let active = false;

/** Whether the video playing outside its own page is the one left for the search, not a preview. */
export const isSearchOverVideo = () => active;

function play(video) {
  const started = video.play();
  if (started && started.catch) started.catch(() => { /* paused again meanwhile */ });
}

function start() {
  const video = getVideo();
  // Not started yet, or behind a sign-in screen: nothing to leave playing.
  if (!video || !video.currentTime || video.ended || (pausedAt && Date.now() - pausedAt > OWN_PAUSE_MS)) return;
  active = true;
  startedAt = Date.now();
  setInlinePlayback('off');
  document.documentElement.classList.add(ACTIVE_CLASS);
  play(video);
}

function stop() {
  if (!active) return;
  active = false;
  document.documentElement.classList.remove(ACTIVE_CLASS);
  setInlinePlayback(configRead('videoPreviews'));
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
document.addEventListener('play', () => { pausedAt = 0; }, true);
document.addEventListener('ended', stop, true);

configAddChangeListener('searchOverVideo', ({ detail }) => { if (!detail.newValue) stopAndPause(); });
