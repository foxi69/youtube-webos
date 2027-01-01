// DeArrow's thumbnails, downloaded once and drawn as a 16:9 copy as wide as
// Max Thumbnail Quality makes the tiles around them (COPY_WIDTHS), as a blob
// URL (a data URL on webOS 3 and 4, where canvas has no toBlob), remembered
// with the video it belongs to. YouTube's own frames (hq1 to hq3, for Start,
// Middle and End) are used as they are, like the hqdefault YouTube's tiles
// already show: drawing them took up to 2 s while a TV started the app.
import { configRead } from '../config.js';
import { navPauseLeft } from '../thumbnail-quality.js';
import { currentGeneration } from './state.js';
import {
  COPY_WIDTHS,
  DATA_URL_WIDTH,
  BLOB_BUDGET,
  DATA_URL_BUDGET,
  CACHE_LIMIT,
  IMAGE_TIMEOUT_MS,
  MAX_DRAWS,
  SLIDE_WAIT_MAX_MS,
  dataUrlFor
} from './constants.js';

// copy width + ' ' + source URL -> the copy's URL
const copies = new Map();
// copy's URL -> the video it shows
const thumbOwners = new Map();
// The same key -> the download in flight, so a settings change meanwhile does
// not make a second copy of the same image (only one would ever be revoked).
const loadingThumbs = new Map();
// What the kept copies weigh: blob bytes, or data URL characters.
let keptWeight = 0;
// Copies being drawn, and the ones waiting for their turn (MAX_DRAWS), each
// with the generation (state.js) that last asked for it.
let drawing = 0;
const waitingDraws = [];
const visibleVideos = new Set();
// Bumped by forgetThumbs: a copy drawn for before it is not kept.
let epoch = 0;

/** Resolves a waiting draw with no copy, without drawing it. */
function dropDraw(task) {
  if (loadingThumbs.get(task.key) === task.promise) loadingThumbs.delete(task.key);
  task.resolve(null);
}

/**
 * The next free slot takes a visible video before any queued background work.
 * A draw nobody asked for since the settings changed (an older generation) is
 * dropped: its output would be thrown away.
 */
function pumpDraws() {
  const gen = currentGeneration();
  for (let i = waitingDraws.length - 1; i >= 0; i--) {
    if (waitingDraws[i].gen !== gen) dropDraw(waitingDraws.splice(i, 1)[0]);
  }
  while (drawing < MAX_DRAWS && waitingDraws.length) {
    let at = waitingDraws.findIndex((task) => visibleVideos.has(task.videoId));
    if (at === -1) at = 0;
    const task = waitingDraws[at];
    waitingDraws.splice(at, 1);
    drawing++;
    task.start();
  }
}

/** Refreshes priority for pending copies, including videos already looked up. */
export function prioritizeThumbs(ids) {
  visibleVideos.clear();
  ids.forEach((id) => { visibleVideos.add(id); });
}

/** Runs `draw` (the copy under `key`) within the shared bound, with priority decided when its slot opens. */
function whenDrawSlot(key, videoId, draw) {
  const task = { key, videoId, gen: currentGeneration(), start: null, resolve: null, promise: null };
  task.promise = new Promise((resolve) => {
    task.resolve = resolve;
    task.start = () => {
      const finish = (copy) => {
        drawing--;
        resolve(copy);
        pumpDraws();
      };
      draw().then(finish, () => finish(null));
    };
  });
  waitingDraws.push(task);
  // Set by the caller after this returns: pumpDraws runs once it is.
  return task;
}

/** How long (ms) what would stall a slide of the rows still waits, `waited` ms after it was due; 0 or less: not at all. */
export const slidePause = (waited) => Math.min(navPauseLeft(), SLIDE_WAIT_MAX_MS - waited);

/** Whether canvas can make blobs here (Chrome 50+); webOS 3 and 4 make data URLs. */
const canBlob = () =>
  typeof HTMLCanvasElement !== 'undefined' && !!HTMLCanvasElement.prototype.toBlob;

/** The video a copy shows, or undefined for any other URL (YouTube's frames name theirs in the path). */
export const thumbOwner = (url) => thumbOwners.get(url);

/** Whether `url` is one of YouTube's own frames, shown as it is. */
const isYouTubeFrame = (url) => url.indexOf('https://i.ytimg.com/') === 0;

/**
 * Whether the kept copies are at their limit: CACHE_LIMIT of them, or their
 * weight at BLOB_BUDGET (DATA_URL_BUDGET for data URLs, on webOS 3 and 4).
 */
export const thumbsFull = () =>
  copies.size >= CACHE_LIMIT || keptWeight >= (canBlob() ? BLOB_BUDGET : DATA_URL_BUDGET);

/**
 * How wide copies are drawn now: as wide as Max Thumbnail Quality
 * makes YouTube's tiles (COPY_WIDTHS), DATA_URL_WIDTH for data URLs.
 */
function copyWidth() {
  if (!canBlob()) return DATA_URL_WIDTH;
  return COPY_WIDTHS[configRead('thumbnailQuality')] || COPY_WIDTHS.off;
}

/**
 * Downloads `url` and resolves with a copy `width` wide (never wider than the
 * source), cropped to 16:9; null when the image does not load (the thumbnail
 * server answers 204 for a frame it has not rendered yet), takes longer than
 * IMAGE_TIMEOUT_MS, or cannot be drawn.
 */
function drawCopy(url, videoId, width, key) {
  const drawnFor = epoch;
  return new Promise((resolve) => {
    let settled = false;
    const img = new Image();
    /** Resolves once: the image's own outcome or the timeout, whichever comes first. */
    const done = (copy) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = img.onerror = null;
      resolve(copy);
    };
    const timer = setTimeout(() => done(null), IMAGE_TIMEOUT_MS);
    img.crossOrigin = 'anonymous';
    /** Not loaded (204 for a frame not rendered yet, a network error): no copy. */
    img.onerror = () => done(null);
    /** Loaded, `waited` ms ago: draws the copy once no row slides. */
    const draw = (waited) => {
      const pause = slidePause(waited);
      if (pause > 0) {
        setTimeout(draw, pause, waited + pause);
        return;
      }
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      if (!w || !h) {
        done(null);
        return;
      }
      /** Remembers the copy and its weight, if there is one, and resolves with it. */
      const finish = (copy, weight) => {
        if (settled || !configRead('enableDeArrow') || drawnFor !== epoch) {
          // Timed out during a slide or while toBlob ran, or DeArrow switched off
          // or every copy dropped meanwhile: nobody takes this copy, and it is not kept.
          if (copy && copy.indexOf('blob:') === 0) URL.revokeObjectURL(copy);
          if (!settled) done(null);
          return;
        }
        if (copy) {
          copies.set(key, copy);
          thumbOwners.set(copy, videoId);
          keptWeight += weight;
        }
        done(copy);
      };
      try {
        const cropW = Math.min(w, (h * 16) / 9);
        const cropH = (cropW * 9) / 16;
        const outW = Math.round(Math.min(width, cropW));
        const outH = Math.round((outW * 9) / 16);
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        canvas
          .getContext('2d')
          .drawImage(img, (w - cropW) / 2, (h - cropH) / 2, cropW, cropH, 0, 0, outW, outH);
        if (canvas.toBlob) {
          canvas.toBlob(
            (blob) => finish(blob ? URL.createObjectURL(blob) : null, blob ? blob.size : 0),
            'image/jpeg',
            0.85
          );
        } else {
          // toBlob is Chrome 50+. Two videos with the same frame would share a
          // data URL, so the copy carries its video (dataUrlFor).
          const copy = dataUrlFor(canvas.toDataURL('image/jpeg', 0.85), videoId);
          finish(copy, copy.length);
        }
      } catch {
        // A tainted canvas or no memory: YouTube's thumbnail stays.
        finish(null, 0);
      }
    };
    img.onload = () => draw(0);
    img.src = url;
  });
}

/**
 * Resolves with YouTube's frame `url` itself once it is known to exist, kept
 * under `key`; null when it does not load or is YouTube's grey 120 x 90
 * placeholder (the 404 body for a frame a live stream or a new upload does
 * not have, which an image loads like any other picture).
 */
function checkFrame(url, videoId, key) {
  const checkedFor = epoch;
  return new Promise((resolve) => {
    let img = null;
    let timer = null;
    /** Resolves once: the image's own outcome or the timeout, whichever comes first. */
    const done = (frame) => {
      clearTimeout(timer);
      if (img) img.onload = img.onerror = null;
      if (frame && checkedFor === epoch) copies.set(key, frame);
      resolve(frame);
    };
    try {
      img = new Image();
      timer = setTimeout(() => done(null), IMAGE_TIMEOUT_MS);
      img.onerror = () => done(null);
      img.onload = () => {
        const placeholder = img.naturalWidth === 120 && img.naturalHeight === 90;
        done(img.naturalWidth && !placeholder ? url : null);
      };
      img.src = url;
    } catch {
      // The image could not even be asked for: no frame, as for an error.
      done(null);
    }
  });
}

/**
 * The thumbnail for `url` (`videoId`'s): YouTube's frame itself, or a copy at
 * the current width; the one kept, the download in flight, or a new one.
 */
export function loadThumb(url, videoId) {
  const frame = isYouTubeFrame(url);
  const width = copyWidth();
  const key = frame ? url : width + ' ' + url;
  const cached = copies.get(key);
  if (cached) return Promise.resolve(cached);
  const loading = loadingThumbs.get(key);
  if (loading) {
    // Asked for again: wanted in this generation too, if it still waits.
    const task = waitingDraws.find((waiting) => waiting.promise === loading);
    if (task) task.gen = currentGeneration();
    return loading;
  }
  const task = frame ? null : whenDrawSlot(key, videoId, () => drawCopy(url, videoId, width, key));
  const started = task ? task.promise : checkFrame(url, videoId, key);
  loadingThumbs.set(key, started);
  const settle = () => {
    if (loadingThumbs.get(key) === started) loadingThumbs.delete(key);
  };
  started.then(settle, settle);
  if (task) pumpDraws();
  return started;
}

/**
 * Drops every copy, freeing the blobs, and the draws still waiting for a slot;
 * a copy being drawn now is freed when it is done.
 */
/** Changes when the thumbnails are forgotten (DeArrow or its thumbnails off, a wipe): a draw from before was dropped. */
export const thumbsEpoch = () => epoch;

export function forgetThumbs() {
  epoch++;
  waitingDraws.splice(0).forEach(dropDraw);
  loadingThumbs.clear();
  copies.forEach((copy) => {
    if (copy.indexOf('blob:') === 0) URL.revokeObjectURL(copy);
  });
  copies.clear();
  thumbOwners.clear();
  keptWeight = 0;
}
