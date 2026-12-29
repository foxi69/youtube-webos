/**
 * Two shortcut actions for the end of the video playing now. Repeat Video starts
 * it again from its beginning; Stop after this video pauses it on its last
 * picture, once. One turned on turns the other off, and another video, or
 * leaving this one for good, ends them; a page opened over it does not.
 *
 * YouTube's player goes on by itself at the video's end, so a timer sends the
 * video back, or pauses it, just before it gets there.
 */
import { getVideo, isLiveStream, openVideoId, playerVideoId, SELECTORS } from './utils.js';
import { isSearchOverVideo } from './search-over-video.js';
import { onVideoLeft } from './video-left.js';
import { showNotification } from './notifications.js';

// How often the timer looks, and how close to the end, in seconds of playback at 1x,
// the video goes back to the start or is paused. The window grows with the playback
// rate and is at most a quarter of the video.
const CHECK_MS = 100;
const END_MARGIN_S = 0.6;
// A seek this close to the end while it plays is sent to the start, as YouTube
// moves on soon after it. At most a quarter of the video.
const END_SNAP_S = 1.2;
const snapWindow = (duration) => Math.min(END_SNAP_S, duration / 4);
// With Stop after this video: this far before the end, to play on to the stop.
const STOP_LEAD_S = 1.5;
const beforeStop = (video) => Math.max(0, video.duration - STOP_LEAD_S);

// The id of the video one of the two is on for, or null, and which it is.
let endId = null;
let stops = false;
// The last look paused it at its end.
let stopped = false;
let timer = null;
// A page lies over the video: what plays there, in the same <video>, is a tile's preview.
let covered = false;

// A page with no video open is not another video: the search can lie over the one
// playing (search-over-video.js).
const isOtherVideo = (id) => id !== null && id !== endId;
const isOn = (stop) => endId !== null && stops === stop && !isOtherVideo(openVideoId());

/**
 * Turns one of the two on for the open video. Returns why not (a page with no
 * video id, such as Shorts, a live stream or a very short video), or ''.
 */
function turnOn(stop) {
  const id = openVideoId();
  if (id === null) return `no video to ${stop ? 'stop' : 'repeat'} here`;
  const video = getVideo();
  if (video && isLiveStream(document.getElementById(SELECTORS.PLAYER_ID), video) === true) return 'not on a live stream';
  if (video && video.duration <= END_MARGIN_S * 2) return 'the video is too short';
  endId = id;
  stops = stop;
  stopped = false;
  if (timer === null) timer = setInterval(check, CHECK_MS);
  return '';
}

/** One press of its key: on, or off. Returns the message for it. */
function toggle(stop) {
  const name = stop ? 'Stop After Video' : 'Repeat Video';
  if (isOn(stop)) {
    endId = null;
    return `${name} Off`;
  }
  const refusal = turnOn(stop);
  return refusal ? `${name}: ${refusal}` : `${name} On`;
}
export const toggleRepeat = () => toggle(false);
export const toggleStop = () => toggle(true);

/** Whether the video open now is to stop at its end. */
export const stopsAtEnd = () => isOn(true);
/** The furthest place in it that a skip of SponsorBlock's goes to. */
export const lastJumpPlace = (video) => (stopsAtEnd() ? beforeStop(video) : Infinity);

/** Stop after this video, for the sleep timer, whose last step it is; not for one that repeats. Returns whether it is on now. */
export function setStop(on) {
  if (on && !isOn(false) && !turnOn(true)) return true;
  if (stops) endId = null;
  return false;
}

/** From its end, or on a jump to it: back to the start, or to where it plays on to the stop. */
function sendBack(video) {
  if (stops) {
    video.currentTime = beforeStop(video);
    return;
  }
  video.currentTime = 0;
  // Where SponsorBlock skips again what it skipped in the round before.
  if (window.sponsorblock) window.sponsorblock.startOver();
}

/**
 * Pauses it by YouTube's own player, so that it knows of the pause: near the
 * end it otherwise takes a time told twice for the end, and plays the next.
 */
function pauseByPlayer(player, video) {
  try {
    player.pauseVideo?.();
  } catch { /* by the video itself, then */ }
  if (!video.paused) video.pause();
}

function check() {
  if (endId !== null && isOtherVideo(openVideoId())) endId = null;
  if (endId === null) {
    clearInterval(timer);
    timer = null;
    return;
  }
  const video = getVideo();
  if (!video || covered) return;
  // Stopped, and still so a look later: over. Until then it is on, so that
  // SponsorBlock, told the time once more by the pause, does not skip on.
  if (stopped && video.paused) {
    endId = null;
    return;
  }
  stopped = false;
  const duration = video.duration;
  // No end (Infinity) or a very short video: left alone.
  if (!isFinite(duration) || duration <= END_MARGIN_S * 2) return;
  // A seek to the very end while it plays (SponsorBlock's auto-skip of an outro
  // goes there) or an ended video goes back too, as the player moves on from
  // there. Paused or seeking near the end, it stays where the viewer put it.
  const atEnd = video.ended || (!video.paused && video.seeking && video.currentTime >= duration - snapWindow(duration));
  if (!atEnd && (video.paused || video.seeking)) return;
  // At most a quarter of the video, so a short one at 2x still plays through.
  const margin = Math.min(END_MARGIN_S * Math.max(1, video.playbackRate || 1), duration / 4);
  if (!atEnd && video.currentTime < duration - margin) return;
  // A live stream plays at its end all along, and its duration is not always
  // Infinity, so the player is asked; when it cannot say, nothing is done.
  const player = document.getElementById(SELECTORS.PLAYER_ID);
  if (isLiveStream(player, video) !== false) return;
  // Back from a page over the video, the preview played there is still in the player for a moment.
  if (isOtherVideo(playerVideoId())) return;
  if (stops && !atEnd) {
    stopped = true;
    pauseByPlayer(player, video);
    showNotification('Stopped at the end of the video');
    return;
  }
  sendBack(video);
  // An ended video stays paused there without this.
  if (video.paused) {
    const played = video.play();
    if (played && typeof played.catch === 'function') played.catch(() => { });
  }
}

// A seek to the end while it plays (SponsorBlock's auto-skip of an outro, or
// the viewer's) ends the video, and the player moves on before the timer looks:
// it is sent back while it begins. A paused video stays where the viewer put
// it. Media events do not bubble: caught on the way down.
document.addEventListener('seeking', (evt) => {
  const video = evt.target;
  if (endId === null || isOtherVideo(openVideoId()) || video !== getVideo() || video.paused) return;
  const duration = video.duration;
  if (!isFinite(duration) || duration <= END_MARGIN_S * 2) return;
  if (video.currentTime < duration - snapWindow(duration)) return;
  if (isLiveStream(document.getElementById(SELECTORS.PLAYER_ID), video) !== false) return;
  sendBack(video);
}, true);

window.addEventListener('foxtended-page-update', ({ detail }) => {
  covered = !detail.isWatch && !isSearchOverVideo();
  if (detail.isShorts) endId = null;
});
onVideoLeft(() => { endId = null; });
// Another video ends it for good. The event's own newURL is read, not location:
// after A -> B -> A in quick turns, both events would find A there.
window.addEventListener('hashchange', (evt) => {
  const url = evt.newURL || location.href;
  const hash = url.indexOf('#') < 0 ? '' : url.slice(url.indexOf('#'));
  if (endId !== null && isOtherVideo(openVideoId(hash))) endId = null;
});
