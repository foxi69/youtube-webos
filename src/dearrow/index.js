// DeArrow (https://dearrow.ajay.app): crowdsourced titles and thumbnails in
// place of clickbait ones, on the tiles of shelves and grids, and the title
// over the player. Off by default; its own section on the UI Tweaks page.
// Ported from NicholasBly/youtube-webos #200 (by @magicsk), which replaced the
// titles-only version from MickLesk's fork.
//
// A branding lookup takes a request, which the JSON.parse hook cannot wait
// for, so it works in two halves:
//   1. applyDeArrow() runs in the parse hook (adblock.js) and writes what is
//      already decided into every tile of the response, so those render
//      right the first time; videos not seen before are queued for a lookup
//      (lookup.js).
//   2. When a lookup lands, the tiles already on screen are patched
//      (sweep.js). Tiles are rebuilt as the user moves around, so the sweep
//      also follows every parse and key press.
// What is shown follows the extension: the top title or thumbnail unless it
// is the original or voted below zero (a locked one always wins), with the
// extension's own title formatter (src/vendor/dearrow).
import { configAddChangeListener } from '../config.js';
import { CACHE_LIMIT, DEARROW_CONFIG_KEYS, FORGOTTEN_LIMIT, SWEEP_DELAY } from './constants.js';
import { videos, forgotten, nextGeneration, deArrowOn, titlesActive } from './state.js';
import { forgetThumbs, thumbsFull, prioritizeThumbs, slidePause } from './thumbs.js';
import { patchResponseTiles, unpatchResponses, applyToVideo, newVideo } from './tiles.js';
import { sweepTiles } from './sweep.js';
import { queueLookups, lookUpOnScreen, clearQueue, setChangeHandler, wantsLookup } from './lookup.js';
import { dropKept } from './store.js';

export { titleFormatChoices } from './titles.js';

let sweepTimer = null;

/** Drops the sweep waiting for its moment. */
function cancelSweep() {
  clearTimeout(sweepTimer);
  sweepTimer = null;
}

/**
 * Sweeps the rendered tiles, `waited` ms after it was asked for, once no row
 * slides. The videos with a tile on screen are then looked up ahead of the
 * rest; the other rendered ones decided under old settings in the background.
 */
function sweep(waited) {
  const pause = slidePause(waited);
  if (pause > 0) {
    sweepTimer = setTimeout(sweep, pause, waited + pause);
    return;
  }
  sweepTimer = null;
  const found = sweepTiles(false);
  prioritizeThumbs(found.onScreen);
  lookUpOnScreen(found.onScreen);
  if (found.stale.length) queueLookups(found.stale);
  // Waited long enough, but a row still slides: once more for the tiles it brings.
  if (slidePause(0) > 0) scheduleSweep();
}

/** A sweep SWEEP_DELAY from now, one however often it is asked for. */
function scheduleSweep() {
  if (sweepTimer || !titlesActive()) return;
  sweepTimer = setTimeout(sweep, SWEEP_DELAY, SWEEP_DELAY);
}

/** Puts YouTube's own titles and thumbnails back on screen; a pending sweep would undo it. */
function restoreTiles() {
  cancelSweep();
  return sweepTiles(true).rendered;
}

/**
 * Too many videos or thumbnails remembered: originals back on screen and in the
 * stored responses while they are still known, then the queue and the
 * thumbnails go, and of too many videos the older ones with no tile drawn, but
 * the one open, are kept only as YouTube sent them.
 * The rest are decided again when a tile shows them (the sweep), as after a
 * change of the settings: no later response names a cached page's videos again.
 */
function wipe() {
  const rendered = restoreTiles();
  unpatchResponses();
  nextGeneration();
  clearQueue();
  dropThumbs();
  let excess = videos.size < CACHE_LIMIT ? 0 : videos.size - CACHE_LIMIT / 2;
  videos.forEach((video, id) => {
    video.stale = true;
    if (excess > 0 && rendered.indexOf(video) === -1) {
      videos.delete(id);
      const own = newVideo(id, video);
      own.stale = true;
      forgotten.set(id, own);
      excess--;
    }
  });
  const longest = forgotten.keys();
  while (forgotten.size > FORGOTTEN_LIMIT) forgotten.delete(longest.next().value);
}

/**
 * The parse hook's step (adblock.js) for an InnerTube response, after its
 * filters: its video tiles get what is decided, new videos are queued for a
 * lookup, and the rendered tiles are swept a moment later. Player responses
 * carry no tiles and are skipped.
 */
export function applyDeArrow(data, responseType) {
  if (!data || typeof data !== 'object' || responseType === 'PLAYER') return;
  // Before any patching: a wipe in the middle of a response would free blobs
  // this same response was just given.
  const full = videos.size >= CACHE_LIMIT || thumbsFull();
  if (full) wipe();
  const found = patchResponseTiles(data, wantsLookup);
  if (found.wanted.length) queueLookups(found.wanted);
  // Live chat and comments are continuations too, the chat's one every few
  // seconds while a stream plays: with no tile in it, one changes none on the
  // page. Another kind of answer can come with a page YouTube kept and draws again.
  if (found.any || full || responseType !== 'CONTINUATION') scheduleSweep();
}

// The settings changed since the last refresh: switching accounts changes
// several at once (config.js), which is one refresh.
const changedKeys = new Set();
let refreshTimer = null;

function onSettingsChange({ detail }) {
  changedKeys.add(detail.key);
  if (!refreshTimer) refreshTimer = setTimeout(refresh, 0);
}

/**
 * Switched off: YouTube's titles and thumbnails back everywhere, then the
 * thumbnail copies freed, with what pointed at them: they would otherwise
 * stay in memory, up to the thumbnail budget, for the rest of the session
 * (NicholasBly's 0.8.5 build 3, fork watch #107). The videos and their
 * answers stay, a few strings each, so switching DeArrow back on decides
 * them again at once, the tiles on screen included.
 */
function switchOff() {
  restoreTiles();
  dropThumbs();
}

/** The thumbnail copies freed, and what pointed at them. */
function dropThumbs() {
  videos.forEach((video) => {
    video.thumb = null;
    video.crowdThumb = false;
    video.shownThumb = null;
  });
  forgetThumbs();
}

/**
 * The settings changed: turned off, YouTube's own come back everywhere
 * (switchOff). Only the badge: the decided videos get or lose it, nothing is
 * decided again. Otherwise every video is decided again, at once only the one
 * open and the ones with a tile drawn now (the sweep finds them, in or out of
 * view); the others when a tile shows them again, from answers already fetched.
 */
function refresh() {
  refreshTimer = null;
  const badgeOnly = changedKeys.size === 1 && changedKeys.has('dearrowShowBadge');
  changedKeys.clear();
  if (deArrowOn() && badgeOnly) {
    videos.forEach((video) => {
      if (video.resolved && !video.stale) applyToVideo(video);
    });
    scheduleSweep();
    return;
  }
  nextGeneration();
  // Stored responses get the new output when a tile shows the video again.
  unpatchResponses();
  clearQueue();
  if (!deArrowOn()) dropKept();
  if (!titlesActive()) {
    switchOff();
    return;
  }
  // The original titles alone (DeArrow off): the titles stay on screen until
  // decided again, the thumbnails go back to YouTube's now. Put back before
  // they are freed: the sweep knows DeArrow's on a tile by shownThumb.
  if (!deArrowOn()) {
    videos.forEach((video) => {
      video.thumb = null;
      video.crowdThumb = false;
    });
    cancelSweep();
    sweepTiles(false);
    dropThumbs();
  }
  videos.forEach((video) => {
    video.stale = true;
    video.untranslatedRetryAt = 0; // switched on again: asked at once
    // Seen with DeArrow off, so never asked: DeArrow on now, it is asked.
    if (video.brandingSkipped && deArrowOn()) {
      video.brandingSkipped = false;
      video.fetched = false;
      video.retryAt = 0;
    }
  });
  cancelSweep();
  scheduleSweep();
}

// A video decided: the tiles of the stored responses get it now, for the next
// time YouTube draws them, and the ones on screen with the sweep.
setChangeHandler((video) => {
  applyToVideo(video);
  scheduleSweep();
});
DEARROW_CONFIG_KEYS.forEach((key) => {
  configAddChangeListener(key, onSettingsChange);
});
// Off from the start: a guest's settings end with the app, so no switch was seen.
if (!deArrowOn()) dropKept();

// Moving around is what makes the app build new tiles, so a key press is the
// cheapest sign that tiles may need patching again.
document.addEventListener(
  'keydown',
  () => {
    if (videos.size) scheduleSweep();
  },
  true
);
