import { SYNTHETIC_KEY_FLAG, isSyntheticKeyEcho } from './utils.js';

/**
 * The viewer's presses: a key of the remote, or a click of the Magic Remote's
 * pointer, which sends none. And how long the remote has been left alone. Imported by
 * ui.js and about.js, so that it hears of a key before their handlers stop it.
 */
// The pointer coming and going: sent as keys, and the going comes by itself.
export const POINTER_CODES = [1536, 1537];

let count = 0;
let at = 0;
// On the page's clock: the TV's date can be set while the app runs.
let usedAt = 0;
// The waits that are over, each as what brings its thing back.
let waitedOut = [];

/** The remote is in use: a press, a notch of the wheel, a move of the pointer (ui.js). What went out comes back at once. */
export const noteUse = () => {
  usedAt = performance.now();
  if (!waitedOut.length) return;
  const list = waitedOut;
  waitedOut = [];
  list.forEach((wake) => { wake(); });
};

const note = (evt) => {
  if (evt[SYNTHETIC_KEY_FLAG] || isSyntheticKeyEcho(evt) || POINTER_CODES.includes(evt.keyCode)) return;
  count++;
  at = Date.now();
  noteUse();
};
window.addEventListener('keydown', note, true);
window.addEventListener('mousedown', note, true);
window.addEventListener('wheel', noteUse, true);
// Letters of the TV's own keyboard come without a key.
window.addEventListener('input', noteUse, true);
// The key that brought the app back went to another app.
document.addEventListener('visibilitychange', noteUse, true);

/** One that ui.js knows of alone: a notch of the wheel that moves the video. */
export const countPress = () => {
  count++;
  at = Date.now();
};
export const viewerPresses = () => count;
export const lastPressAt = () => at;
/** Milliseconds since the remote was last used, or since the start. */
export const leftAloneFor = () => performance.now() - usedAt;

/**
 * Calls `out` once the remote has been left alone for `ms`, counted from this call on, and
 * `back` as soon as it is used again; and so on. An `out` that returns false is asked again
 * after `ms`. A press sets no timer: the one that runs looks how long ago the last one was.
 * Returns what ends the wait, which calls neither. A `back` must not end another wait.
 */
export const whenLeftAlone = (ms, out, back) => {
  let timer;
  const look = () => {
    const rest = ms - leftAloneFor();
    if (rest > 0) timer = setTimeout(look, rest);
    else if (out() === false) timer = setTimeout(look, ms);
    else waitedOut.push(wake);
  };
  const wake = () => {
    look();
    back();
  };
  timer = setTimeout(look, ms);
  return () => {
    clearTimeout(timer);
    waitedOut = waitedOut.filter((w) => w !== wake);
  };
};
