import { SYNTHETIC_KEY_FLAG } from './utils.js';

/**
 * The viewer's presses: a key of the remote, or a click of the Magic Remote's
 * pointer, which sends none. Imported by ui.js, so that it hears of a key before
 * the handler there keeps it from what comes after.
 */
let count = 0;
let at = 0;
const note = (evt) => {
  if (evt[SYNTHETIC_KEY_FLAG]) return;
  count++;
  at = Date.now();
};
window.addEventListener('keydown', note, true);
window.addEventListener('mousedown', note, true);

/** One that ui.js knows of alone: a notch of the wheel that moves the video. */
export const countPress = () => { count++; };
export const viewerPresses = () => count;
export const lastPressAt = () => at;
