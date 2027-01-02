// DeArrow (https://dearrow.ajay.app): crowdsourced titles and thumbnails in
// place of clickbait ones, on the tiles and in the title over the player.
//
// applyDeArrow() runs in the JSON.parse hook (adblock.js): it writes what is
// decided into every tile of a response and queues new videos for a lookup
// (lookup.js). When a lookup lands, the tiles on screen are patched (sweep.js);
// as YouTube rebuilds tiles, the sweep also follows every parse and key press.
//
// What is shown follows the extension: the top title or thumbnail, unless it is
// the original or voted below zero (a locked one always wins).
//
// Ported from magicsk's PR (NicholasBly/youtube-webos #200); the first version,
// for titles only, came from MickLesk's fork.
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
 * slides. The videos with a tile on screen are then looked up first, the other
 * rendered ones decided under old settings in the background.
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
 * Too many videos or thumbnails remembered: puts the originals back on screen
 * and in the stored responses, and drops the queue and the thumbnails. Of too
 * many videos, the older ones neither drawn nor open are kept only as YouTube
 * sent them, up to FORGOTTEN_LIMIT; the others are decided again when shown.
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
 * The parse hook's step (adblock.js) for an InnerTube response: its video tiles
 * get what is decided, new videos are queued for a lookup, and the rendered
 * tiles are swept a moment later. Player responses carry no tiles.
 */
export function applyDeArrow(data, responseType) {
  if (!data || typeof data !== 'object' || responseType === 'PLAYER') return;
  // Before any patching: a wipe midway would free blobs this response just got.
  const full = videos.size >= CACHE_LIMIT || thumbsFull();
  if (full) wipe();
  const found = patchResponseTiles(data, wantsLookup);
  if (found.wanted.length) queueLookups(found.wanted);
  // Live chat and comments are continuations too: one without a tile needs no
  // sweep. Any other response can come with a page YouTube kept and draws again.
  if (found.any || full || responseType !== 'CONTINUATION') scheduleSweep();
}

// The settings changed since the last refresh: switching accounts changes
// several at once (config.js).
const changedKeys = new Set();
let refreshTimer = null;

function onSettingsChange({ detail }) {
  changedKeys.add(detail.key);
  if (!refreshTimer) refreshTimer = setTimeout(refresh, 0);
}

/**
 * Switched off: puts YouTube's titles and thumbnails back and frees the
 * thumbnail copies, which would stay in memory otherwise. The answers stay, so
 * switching DeArrow back on decides the videos again at once. From
 * NicholasBly's 0.8.5 build 3.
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
 * The settings changed. Turned off, YouTube's own come back everywhere
 * (switchOff). Only the badge: the decided videos get or lose it. Otherwise
 * every video is decided again from the answers already fetched: the one open
 * and those with a tile drawn at once (by the sweep), the others when shown.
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
  // The original titles alone (DeArrow off): the thumbnails go back to
  // YouTube's now, before the copies are freed, as the sweep knows DeArrow's by
  // shownThumb. The titles stay on screen until decided again.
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

// A video is decided: the tiles of the stored responses get it now, the ones on
// screen with the sweep.
setChangeHandler((video) => {
  applyToVideo(video);
  scheduleSweep();
});
DEARROW_CONFIG_KEYS.forEach((key) => {
  configAddChangeListener(key, onSettingsChange);
});
// Off from the start: a guest's settings end with the app, so no switch was seen.
if (!deArrowOn()) dropKept();

// YouTube builds tiles as the viewer moves: a key press asks for a sweep.
document.addEventListener(
  'keydown',
  () => {
    if (videos.size) scheduleSweep();
  },
  true
);
