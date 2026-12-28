// DeArrow's answers kept on the TV from one start of the app to the next: Home
// shows much the same videos each time, and each would otherwise wait for the
// server with YouTube's title on it. The latest KEPT_LIMIT, only while DeArrow
// is on.
//
// One localStorage key with a line per video, oldest first, each a short JSON
// array without its empty end:
//   [id, hour, title, frame, random, casual]
//     hour     when DeArrow is asked again (askAgainAt), in hours since 1970
//     title    the title viewers voted for, 0 for none
//     frame    the time of the frame they voted for, -1 for none, -2 for
//              YouTube's own thumbnail
//     random   the time of the random frame, -1 while not known
//     casual   the titles casual voters found fine, "" for any
// Lines, not one JSON text: most are never needed, and a line is read only
// when its video is seen (0.14 ms for all of them on Chromium 38, not 1.2).
import { deArrowOn } from './state.js';
import { isTrusted, keepsOriginal } from './titles.js';
import { BELIEVED_MS } from './constants.js';

const STORE_KEY = 'foxtended-dearrow-answers';
const KEPT_LIMIT = 1000;
// Written this long after the last answer came or a page or video was opened.
const SAVE_AFTER_MS = 30000;
const HOUR_MS = 60 * 60 * 1000;
// What a line says when there is nothing to say; the id and the hour always stay.
const EMPTY = [null, null, 0, -1, -1, 0];

// id -> its line, oldest first; null until the first is needed.
let lines = null;
let saveTimer = null;

/** Reads what is kept, once: with the first video that needs it. */
function load() {
  if (lines) return;
  lines = new Map();
  let text = null;
  try {
    text = window.localStorage.getItem(STORE_KEY);
  } catch { /* Storage refused: known until the app closes. */ }
  if (typeof text !== 'string') return;
  const all = text.split('\n');
  for (let i = Math.max(0, all.length - KEPT_LIMIT); i < all.length; i++) {
    // ["dQw4w9WgXcQ",...
    if (all[i].charAt(13) === '"') lines.set(all[i].substring(2, 13), all[i]);
  }
}

/** The line kept for a video as an array, or null (none, or not one this wrote). */
function lineOf(id) {
  load();
  if (!lines.has(id)) return null;
  try {
    const line = JSON.parse(lines.get(id));
    return Array.isArray(line) && line[1] > 0 ? line : null;
  } catch {
    return null;
  }
}

/** Gives `video` the answer kept for it, if there is one, as if DeArrow had just given it. */
export function takeKept(id, video) {
  const line = lineOf(id);
  if (!line) return;
  const [, hour, title, frame, random, casual] = line;
  video.raw = {
    titles: [{ title, votes: 0 }],
    thumbnails: frame === -2 ? [{ original: true, votes: 0 }] : frame >= 0 ? [{ timestamp: frame, votes: 0 }] : [],
    casualVotes: Array.isArray(casual) ? casual.map((own) => ({ title: own, count: 1 })) : []
  };
  if (random >= 0) video.randomInfo = { randomTime: random, videoDuration: 1 };
  video.fetched = true;
  // Later than any answer is believed: the TV's clock was ahead when it came. Asked again now.
  const due = hour * HOUR_MS;
  video.askAgainAt = due > Date.now() + BELIEVED_MS + HOUR_MS ? Date.now() : due;
}

/** The first of a list in an answer, or null. */
const topOf = (list) => (Array.isArray(list) && list[0]) || null;

/**
 * Keeps the answer `video` was given last; `random`: the time of its random
 * frame, null when this answer does not say (one known from before stays).
 */
export function keepAnswer(id, video, random) {
  // Switched off while it was on its way, or never answered (its own request
  // failed, the random frame's did not).
  if (!deArrowOn() || !video.askAgainAt) return;
  const raw = video.raw || {};
  const title = topOf(raw.titles);
  const frame = topOf(raw.thumbnails);
  const before = random === null ? lineOf(id) : null;
  const line = [
    id,
    Math.ceil(video.askAgainAt / HOUR_MS),
    isTrusted(title) && typeof title.title === 'string' ? title.title : 0,
    keepsOriginal(frame) ? -2 : isTrusted(frame) && typeof frame.timestamp === 'number' ? frame.timestamp : -1,
    random !== null ? random : before && before[4] >= 0 ? before[4] : -1,
    0
  ];
  // Only ever set against the title viewers voted for.
  if (line[2] && Array.isArray(raw.casualVotes)) {
    const casual = raw.casualVotes.filter((vote) => vote && Number(vote.count) >= 1).map((vote) => vote.title || '');
    if (casual.length) line[5] = casual;
  }
  while (line[line.length - 1] === EMPTY[line.length - 1]) line.pop();
  load();
  lines.delete(id);
  lines.set(id, JSON.stringify(line));
  if (lines.size > KEPT_LIMIT) lines.delete(lines.keys().next().value);
  saveSoon();
}

/** Writes in SAVE_AFTER_MS from now, however long ago the last answer came. */
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, SAVE_AFTER_MS);
}

/** Writes all lines now. */
function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const all = [];
  lines.forEach((line) => { all.push(line); });
  try {
    window.localStorage.setItem(STORE_KEY, all.join('\n'));
  } catch {
    // Full: the settings and YouTube need the room more.
    remove();
  }
}

/** Takes the key off the TV. */
function remove() {
  try {
    window.localStorage.removeItem(STORE_KEY);
  } catch { /* Storage refused: there is nothing in it. */ }
}

/** DeArrow switched off: nothing of it stays on the TV. */
export function dropKept() {
  clearTimeout(saveTimer);
  saveTimer = null;
  lines = null;
  remove();
}

// The last moment before the TV may suspend the app or close it.
const saveNow = () => { if (saveTimer) save(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
window.addEventListener('pagehide', saveNow);
// Not while a page or a video opens.
window.addEventListener('hashchange', () => { if (saveTimer) saveSoon(); });
