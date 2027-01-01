/**
 * Two shortcut actions for the end of the video playing now, instead of YouTube
 * going on to the next video or to its end screen. Repeat Video: it starts
 * again from its beginning. Stop after this video: it is paused on its last
 * picture, once; played on from there, YouTube's own end comes. Pressed again,
 * each is off, and one turned on turns the other off. They belong to the video
 * they were turned on for: another one, or leaving it for good, ends them, while
 * a page opened over it does not: Back goes on with the video.
 *
 * YouTube's player goes on by itself at the video's end: on the TV (webOS 25)
 * it went on to the queued video even with 'ended' stopped before it, when no
 * 'timeupdate' came in the last 2 s. So the video is sent back to the start, or
 * paused, just before it gets there, from a timer of its own that runs while
 * one of the two is on, not from the media events.
 */
import { getVideo, isLiveStream, openVideoId, playerVideoId, SELECTORS } from './utils.js';
import { isSearchOverVideo } from './search-over-video.js';
import { onVideoLeft } from './video-left.js';
import { showNotification } from './notifications.js';

// How often the timer looks, and how close to the end, in seconds of playback
// at 1x, the video goes back to the start or is paused. The window grows with
// the playback rate and is at most a quarter of the video; for the shortest
// video taken (over 1.2 s) that is over 0.3 s, more than the 0.2 s a look moves at 2x.
const CHECK_MS = 100;
const END_MARGIN_S = 0.6;
// A seek this close to the end while it plays is sent to the start: on the TV
// (webOS 25) YouTube moved on about 0.5 s after a seek into the last 0.5, 0.8
// or 1.0 s, with repeat on or not, and not after one to 1.3 s or more before
// the end. At most a quarter of the video.
const END_SNAP_S = 1.2;
const snapWindow = (duration) => Math.min(END_SNAP_S, duration / 4);
// With Stop after this video it is sent this far before the end instead, and
// plays on to the stop.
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
// playing (search-over-video.js), and the page update below knows whether it does.
const isOtherVideo = (id) => id !== null && id !== endId;
const isOn = (stop) => endId !== null && stops === stop && !isOtherVideo(openVideoId());

/**
 * Turns one of the two on for the video open now. Returns why it cannot be, or
 * ''. Not on a page with no video id (Shorts, which loop anyway), a live stream
 * or a very short video; a video whose length is not known yet is taken.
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
/** The furthest place in it that a jump goes to. */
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
 * Pauses it by YouTube's own player, which then knows of it before the browser
 * tells the time once more, as it does for every pause. While it plays, in the
 * last 1.1 s, a time told twice is the end for that player: it went on to the
 * next video 5 s after one in ten of the pauses it did not know of.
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
  // A seek to the very end while it plays (on newer TVs SponsorBlock's
  // auto-skip of an outro goes there) or an ended video goes back too: the
  // player moves on from there. Otherwise, paused or seeking: a viewer who put
  // it near the end keeps it there.
  const atEnd = video.ended || (!video.paused && video.seeking && video.currentTime >= duration - snapWindow(duration));
  if (!atEnd && (video.paused || video.seeking)) return;
  // At most a quarter of the video, so a short one at 2x still plays through.
  const margin = Math.min(END_MARGIN_S * Math.max(1, video.playbackRate || 1), duration / 4);
  if (!atEnd && video.currentTime < duration - margin) return;
  // A live stream's end is its live edge, where it plays all along; its
  // duration is not always Infinity, so the player is asked. Only a video it
  // says is not live goes back; when it cannot say, the video is left alone.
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

// A seek to the end while it plays (on newer TVs SponsorBlock's auto-skip
// of an outro goes there, or the viewer seeks into the last second) ends the
// video, and the player or the queue moves on before the timer looks (seen on
// the TV). The seek is sent back while it begins. A paused video is the
// viewer's: left where it was put. Media events do not bubble: caught on the
// way down.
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
// Another video ends it at once, whether or not that video ever played: back
// on the first one, both stay off. The event's own newURL is read, not
// location: after A -> B -> A in quick turns, both events would find A there.
window.addEventListener('hashchange', (evt) => {
  const url = evt.newURL || location.href;
  const hash = url.indexOf('#') < 0 ? '' : url.slice(url.indexOf('#'));
  if (endId !== null && isOtherVideo(openVideoId(hash))) endId = null;
});
