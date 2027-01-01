import { isWatchPage, isShortsPage, getVideo } from './utils.js';
import { isSearchOverVideo } from './search-over-video.js';

/**
 * Watch time: how long videos have played since the app started, for the clock
 * in the corner ("14:05 · 1h 05m watched"). Counted is the time a <video> plays
 * on the watch or Shorts page, or behind the search (search-over-video.js),
 * from its 'playing' event to the pause, the end or a stall. Kept in memory
 * only. Idea from NicholasBly/youtube-webos#203.
 */

let totalMs = 0;
// The <video> being counted, and since when.
let playingVideo = null;
let playingSince = 0;

const isVideoOpen = () => isWatchPage() || isShortsPage() || isSearchOverVideo();

function start(video) {
  if (playingVideo === video) return;
  stop();
  playingVideo = video;
  playingSince = Date.now();
}

function stop() {
  if (!playingVideo) return;
  totalMs += Math.max(0, Date.now() - playingSince);
  playingVideo = null;
}

function onPlaying(evt) {
  const video = evt.target;
  if (!(video instanceof HTMLVideoElement)) return;
  if (isVideoOpen() && !document.hidden) start(video);
}

function onStopped(evt) {
  if (evt.target === playingVideo) stop();
}

/** Milliseconds of playback this session, the running stretch included. */
export function watchTimeMs() {
  return totalMs + (playingVideo ? Math.max(0, Date.now() - playingSince) : 0);
}

/** "42m", or "1h 05m" from an hour on. */
export function formatWatchTime(ms) {
  const minutes = Math.floor(Math.max(0, ms) / 60000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return `${h}h ${m < 10 ? '0' : ''}${m}m`;
}

// Media events do not bubble; capturing on document covers every <video>.
document.addEventListener('playing', onPlaying, true);
['pause', 'ended', 'waiting', 'emptied', 'abort', 'error'].forEach((type) => {
  document.addEventListener(type, onStopped, true);
});
// HAVE_FUTURE_DATA: below it a video that is not paused waits for data.
const CAN_PLAY = 3;

/** Starts a stretch for a video already playing, which sends no new 'playing'; not one that buffers. */
function resumeIfPlaying() {
  if (document.hidden || !isVideoOpen()) return;
  const video = getVideo();
  if (video && !video.paused && !video.ended && video.readyState >= CAN_PLAY) start(video);
}

// Leaving the player, or the app going to the background, ends a stretch;
// the next 'playing' starts one, or coming back to a video that plays on.
window.addEventListener('foxtended-page-update', () => {
  if (!isVideoOpen()) {
    stop();
    return;
  }
  // A video that started a moment before the page type changed.
  resumeIfPlaying();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop();
  // A video that played on meanwhile sends no 'playing', so its stretch starts
  // here.
  else resumeIfPlaying();
});
