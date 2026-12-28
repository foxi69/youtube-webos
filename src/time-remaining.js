import { configRead, configAddChangeListener } from './config.js';
import { isWatchPage, getVideo, localTimeFormat, SELECTORS } from './utils.js';
import { formatTime } from './sponsorblock-labels.js';
import './time-remaining.css';

/**
 * Show Remaining Time / End Time: "-41:58 · ends 21:45" in front of the
 * duration under the seek bar, the end time on the TV's clock and in its
 * locale's format. Either half can be shown alone ("-41:58", "ends 21:45").
 * (Idea from MickLesk's fork; the choice from NicholasBly/youtube-webos#195.)
 *
 * It is a ::before on the duration, its text from our data attribute on that
 * element (time-remaining.css: content: attr()): a node added to YouTube's
 * controls would be deleted by incremental-dom, which leaves an attribute it
 * did not set alone. The text changes every second, so it is not written into
 * a <style> (as the once-a-video SponsorBlock readouts are): each stylesheet
 * write restyles every [idomkey] element of the page (the whole page on webOS
 * 3), an attribute only the duration (9x less style work, measured in
 * Chromium on a page of 4000 elements).
 *
 * The text is refreshed once a second on the watch page, and only while the
 * seek bar is on screen: nobody sees it while the controls are hidden. A
 * duration rebuilt meanwhile gets the last text back at the next tick; and as
 * the controls come up on a key press, the text is looked at again 100 ms
 * after one, so a duration rebuilt as they come up is not left without it for
 * up to a second. A live stream has no end, so it shows nothing.
 *
 * At normal speed the time left is in whole seconds, as YouTube writes the
 * time played and the length beside it, and is made just after the video's own
 * second changes, so the two add up to the length.
 */

const DURATION_SELECTOR = '[idomkey="time-label"] [idomkey="duration"]';
const ATTR = 'data-foxtended-remaining';
const BAR_SELECTOR = 'ytlr-progress-bar, ytlr-multi-markers-player-bar-renderer';
const TICK_MS = 1000;
// YouTube writes the time played anew at a timeupdate, up to 250 ms into the second.
const INTO_SECOND_MS = 100;

let host = null; // the duration element carrying our attribute
let text = '';
let timer = null;
let seenAt = 0; // the video's time at the last tick
let formatEndTime = null;

/** Puts `next` on `el` (none: takes it off), and off any duration it was on before. */
function write(next, el) {
  text = next;
  if (host && host !== el) host.removeAttribute(ATTR);
  host = null;
  if (!el) return;
  if (!next) {
    if (el.hasAttribute(ATTR)) el.removeAttribute(ATTR);
    return;
  }
  if (el.getAttribute(ATTR) !== next) el.setAttribute(ATTR, next);
  host = el;
}

/** The controls are up: the time label exists and the seek bar is not hidden. */
function controlsVisible() {
  if (!document.querySelector('[idomkey="time-label"]')) return false;
  const bar = document.querySelector(BAR_SELECTOR);
  return !bar || !(bar.classList.contains('zylon-hidden') || bar.style.opacity === '0');
}

function formatEnd(ms) {
  if (!formatEndTime) formatEndTime = localTimeFormat({ hour: 'numeric', minute: 'numeric' }, configRead('clockHours'));
  return formatEndTime(ms);
}

/**
 * The text for the video's current position, or '' when there is nothing to
 * show. `mode` is 'remaining', 'end' or 'both' (timeRemainingModes).
 */
export function buildText(duration, currentTime, playbackRate, now, mode = 'both') {
  if (!(duration > 0) || !isFinite(duration) || isNaN(currentTime)) return '';
  const remaining = Math.max(0, duration - currentTime) / (playbackRate > 0 ? playbackRate : 1);
  const parts = [];
  if (mode !== 'end') parts.push(`-${formatTime(playbackRate === 1 ? Math.floor(duration) - Math.floor(currentTime) : remaining)}`);
  if (mode !== 'remaining') parts.push(`ends ${formatEnd(now + remaining * 1000)}`);
  return parts.join(' · ');
}

// webOS 25 gives a live stream a finite duration (its rewind window), so the
// player is asked as well.
function isLive() {
  try {
    return !!document.getElementById(SELECTORS.PLAYER_ID)?.getVideoData?.()?.isLive;
  } catch {
    return false;
  }
}

function tick() {
  const el = document.querySelector(DURATION_SELECTOR);
  if (!controlsVisible()) {
    // Hidden: nothing new is shown, but a duration YouTube rebuilt meanwhile
    // gets the last text, to come up with it.
    if (el && text && el !== host) write(text, el);
    return;
  }
  const video = getVideo();
  write(video && !isLive()
    ? buildText(video.duration, video.currentTime, video.playbackRate, Date.now(), configRead('timeRemainingMode'))
    : '', el);
}

/** A tick a second, each moved to just after the start of a second of a video at normal speed. */
function run() {
  const video = getVideo();
  const at = video && video.playbackRate === 1 ? video.currentTime : seenAt;
  // Not while it stands still (paused, waiting for data): the next second does not come.
  const late = Math.abs(at - seenAt) > 0 ? at % 1 * 1000 - INTO_SECOND_MS : 0;
  seenAt = at;
  timer = setTimeout(run, TICK_MS - late);
  tick();
}

function sync() {
  const on = configRead('timeRemainingMode') !== 'off' && isWatchPage() && !document.hidden;
  if (on && !timer) {
    run();
  } else if (!on && timer) {
    clearTimeout(timer);
    timer = null;
    write('');
  }
}

window.addEventListener('foxtended-page-update', sync);
// A backgrounded TV app needs no layout polling; resume immediately on return.
document.addEventListener('visibilitychange', sync);
// From one shown mode to another the timer keeps running: the text changes at once.
configAddChangeListener('timeRemainingMode', () => {
  sync();
  if (timer) tick();
});
configAddChangeListener('clockHours', () => {
  formatEndTime = null;
  if (timer) tick();
});
// A key brings the controls up, and YouTube may rebuild the duration as they
// come: look again just after, not up to a second later.
// Still on 100 ms later: the key may have been the one that turned it off.
document.addEventListener('keydown', () => {
  if (timer) setTimeout(() => { if (timer) tick(); }, 100);
}, true);
sync();
