import { isSearchOverVideo } from './search-over-video.js';
import { playerVideoId, SELECTORS } from './utils.js';

/**
 * Tells when a video is left for good. A page opened over it (a channel,
 * Subscriptions by its key) keeps it in YouTube's player, paused, and Back goes on
 * with it. When it is left for good, YouTube stops the player just before the page
 * changes or a little after. The previews on such a page play in the same player,
 * under ids of their own, and from Home nothing leads back.
 */
const STOPPED = 5;

const told = [];
/** Calls `fn` each time a video is left for good. */
export const onVideoLeft = (fn) => { told.push(fn); };

// The id of the video a page lies over.
let below = null;

function leave() {
  if (below === null) return;
  below = null;
  for (const fn of told) fn();
}

function leaveIfStopped() {
  if (below === null) return;
  let state;
  try { state = document.getElementById(SELECTORS.PLAYER_ID).getPlayerState(); } catch { leave(); return; } // no player: nothing is kept
  if (state === STOPPED && (!below || playerVideoId() === below)) leave();
}

window.addEventListener('foxtended-page-update', ({ detail }) => {
  if (detail.isWatch || detail.isShorts) below = null;
  else if (below === null) {
    below = playerVideoId() || '';
    if (!isSearchOverVideo()) leaveIfStopped();
  }
});
window.addEventListener('hashchange', () => { if (location.hash === '#/') leave(); });
// Capture: media events do not bubble.
document.addEventListener('emptied', leaveIfStopped, true);
