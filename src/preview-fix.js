import { configRead, configAddChangeListener } from './config.js';
import { isWatchPage, isShortsPage } from './utils.js';
import { isLegacyWebOS } from './webos-utils.js';
import { isSearchOverVideo } from './search-over-video.js';

/**
 * Fix Black Tile Previews. A tile preview is YouTube's one full-screen player
 * scaled down onto the tile, under the browse page, and on webOS the video is a
 * hole punched through the page: anything drawn over it covers the picture while
 * the sound plays. So the elements over the middle of a playing preview that
 * draw anything of their own (a background, a shadow, an image) lose it until
 * the preview stops or the page changes.
 *
 * They are looked up every second on webOS 3 to 6. On webOS 22 and newer it is
 * when the preview starts, when the layout changes, once the focus has rested
 * and every RESCAN_MS, and a shadow stays, as it can be the focus ring. A timed
 * re-check looks nothing up while the page and the video's place are unchanged.
 *
 * The part for webOS 22 and newer is from valentinBoch's PR
 * (NicholasBly/youtube-webos #229).
 */

const CLEAR_CLASS = 'foxtended-pfix-cleared';
// The app's own layers on <body>, as src/ui.js names them.
const OWN_UI = '.foxtended-ui-container, .foxtended-dialog-backdrop, .foxtended-notification-container';
const ON_CLASS = 'foxtended-pfix-clear';
const TICK_MS = 1000;
const RESCAN_MS = 5000;
// webOS 22 and newer: a focus move is looked up once the focus has rested this
// long, so a held key costs one lookup, and a preview the move stops costs
// none.
const FOCUS_SETTLE_MS = 200;
// With nothing changed, one timed re-check in this many looks the stack up
// anyway.
const FULL_EVERY = 5;
// How much of the video an element must cover to be cleared: a layer over the
// preview covers it all, another row's thumbnail only a small part.
const MIN_COVER = 0.5;
// On webOS 22 and newer: the shadow is not cleared (yt-fixes.css).
const MODERN_CLASS = 'foxtended-pfix-modern';

let legacy = false;
let timer = null;
let frame = null;
let settle = null;
// Since the last lookup: YouTube's page changed (pageWatch saw it), and the
// video's place then; the timed re-checks skipped since.
let pageChanged = true;
let pageWatch = null;
let lastRect = '';
let quiet = 0;
let cleared = [];

const isPreviewPage = () => !isWatchPage() && !isShortsPage() && !isSearchOverVideo();
// OLED-Care Mode paints the browse page black (ui.js), over the preview too:
// with it the fix is always on.
const enabled = () => !!configRead('fixBlackPreviews') || !!configRead('enableOledCareMode');

/** The first video on the page that plays, a preview too, or null. */
export function playingVideo() {
  const videos = document.querySelectorAll('video');
  for (let i = 0; i < videos.length; i++) {
    // A media error leaves paused and ended false: a failed video is not playing.
    if (!videos[i].paused && !videos[i].ended && !videos[i].error) return videos[i];
  }
  return null;
}

/** Whether an element draws anything of its own that can cover the video. */
function paints(el) {
  const tag = el.tagName.toUpperCase();
  if (tag === 'IMG' || tag === 'CANVAS' || tag === 'SVG') return true;
  const cs = window.getComputedStyle(el);
  const bg = cs.backgroundColor;
  if (bg && bg !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(bg)) return true;
  if (cs.backgroundImage && cs.backgroundImage !== 'none') return true;
  return !!(cs.boxShadow && cs.boxShadow !== 'none');
}

/** How much of the rectangle `r` (its area) the element covers, 0 to 1. */
function coveredShare(el, r) {
  const e = el.getBoundingClientRect();
  const w = Math.min(r.right, e.right) - Math.max(r.left, e.left);
  const h = Math.min(r.bottom, e.bottom) - Math.max(r.top, e.top);
  return w > 0 && h > 0 ? (w * h) / (r.width * r.height) : 0;
}

/**
 * What is hit at the middle of the video (`r` its rectangle), topmost first. An
 * element with pointer-events: none is not hit, so those over at least MIN_COVER
 * of the video, or around it, take the pointer for the moment, unless a rule with
 * !important keeps it from them. webOS 3 has no elementsFromPoint: there the
 * surface pages that cover the point are taken.
 */
function stackOver(video, r, app) {
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  if (typeof document.elementsFromPoint === 'function') {
    // coverOf() stops at the video: where YouTube's root does not hold it, the whole
    // page is asked, or what lies under the video would be cleared too.
    const root = app && app.contains(video) ? app : document.documentElement;
    const all = Array.prototype.slice.call(root.getElementsByTagName('*'));
    for (let el = root; el; el = el.parentElement) all.unshift(el);
    const lent = [];
    try {
      // From the outside in, so what only inherits its none gets the pointer with the
      // one above and keeps its style attribute: the player's is watched
      // (tile-size.js). What lies in an element with display: none cannot be hit, and
      // asking for its style is slow.
      let hidden = null;
      all.forEach((el) => {
        if (hidden && hidden.contains(el)) return;
        const cs = window.getComputedStyle(el);
        hidden = cs.display === 'none' ? el : null;
        if (hidden || cs.pointerEvents !== 'none') return;
        if (!el.contains(video) && coveredShare(el, r) < MIN_COVER) return;
        if (!el.style || el.style.getPropertyPriority('pointer-events')) return;
        lent.push({ el, own: el.hasAttribute('style') ? el.style.pointerEvents : null });
        el.style.pointerEvents = 'auto';
      });
      return Array.prototype.slice.call(document.elementsFromPoint(x, y));
    } finally {
      lent.forEach(({ el, own }) => {
        el.style.pointerEvents = own || '';
        // Read first: from Chromium 68 on a style attribute not read since it changed stays, empty.
        if (own === null && !el.getAttribute('style')) el.removeAttribute('style');
      });
    }
  }
  const out = [];
  const pages = document.querySelectorAll('ytlr-surface-page');
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i].getBoundingClientRect();
    if (x >= p.left && x <= p.right && y >= p.top && y <= p.bottom) out.push(pages[i]);
  }
  return out;
}

/**
 * The painting elements drawn over the middle of the video, each covering at
 * least MIN_COVER of it: another row's thumbnail can lie there too, and stays.
 */
function coverOf(video) {
  const r = video.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return [];
  // Only YouTube's own page is cleared: the app's layers (the settings panel,
  // dialogs, notifications) sit outside it on <body> and keep their look.
  // Without YouTube's root they are left alone by name. From
  // NicholasBly/youtube-webos 4f7d787.
  const app = document.querySelector('ytlr-app');
  const stack = stackOver(video, r, app);
  const out = [];
  for (let i = 0; i < stack.length; i++) {
    const el = stack[i];
    if (el === video || el.contains(video)) break;
    if (app ? !app.contains(el) : el.closest && el.closest(OWN_UI)) continue;
    if (!(el.classList.contains(CLEAR_CLASS) || paints(el))) continue;
    if (coveredShare(el, r) >= MIN_COVER) out.push(el);
  }
  return out;
}

function unclear() {
  for (let i = 0; i < cleared.length; i++) cleared[i].classList.remove(CLEAR_CLASS);
  cleared = [];
}

const rectKey = (video) => {
  const r = video.getBoundingClientRect();
  return r.left + ',' + r.top + ',' + r.width + ',' + r.height;
};

// The first change to YouTube's page since the last lookup: noted, and the
// watch stops there (one callback, however busy the page is).
function onPageChange() {
  pageChanged = true;
  pageWatch.disconnect();
}

/** Watches YouTube's page from now on: called after a lookup, its own class changes made. */
function watchPage() {
  if (typeof MutationObserver !== 'function') return;
  if (!pageWatch) pageWatch = new MutationObserver(onPageChange);
  pageWatch.disconnect();
  pageWatch.observe(document.querySelector('ytlr-app') || document.body,
    { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  pageChanged = false;
}

function tick() {
  const video = enabled() && isPreviewPage() ? playingVideo() : null;
  if (!video) {
    stop();
    return;
  }
  const cover = coverOf(video);
  for (let i = 0; i < cleared.length; i++) {
    if (cover.indexOf(cleared[i]) === -1) cleared[i].classList.remove(CLEAR_CLASS);
  }
  for (let i = 0; i < cover.length; i++) cover[i].classList.add(CLEAR_CLASS);
  cleared = cover;
  lastRect = rectKey(video);
  quiet = 0;
  watchPage();
}

// A timed re-check: the stack is looked up again only if the page changed or
// the video moved since the last lookup, or every FULL_EVERY re-checks.
function recheck() {
  const video = enabled() && isPreviewPage() ? playingVideo() : null;
  if (video && !pageChanged && ++quiet < FULL_EVERY && rectKey(video) === lastRect) return;
  tick();
}

function stop() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  if (frame !== null) {
    cancelAnimationFrame(frame);
    frame = null;
  }
  if (settle !== null) {
    clearTimeout(settle);
    settle = null;
  }
  if (pageWatch) pageWatch.disconnect();
  pageChanged = true;
  unclear();
}

// Clear at once, then keep up with YouTube's re-renders.
function start() {
  tick();
  if (!timer) timer = setInterval(recheck, legacy ? TICK_MS : RESCAN_MS);
}

// webOS 22 and newer: looks the stack up again in the next frame, once however
// many events came.
function queueTick() {
  if (!timer || frame !== null) return;
  frame = requestAnimationFrame(() => {
    frame = null;
    if (timer) tick();
  });
}

// webOS 22 and newer: the stack is looked up once the focus has rested for
// FOCUS_SETTLE_MS. Each move starts the wait again, and a preview that stops
// ends it.
function onFocusIn() {
  if (!timer) return;
  if (settle !== null) clearTimeout(settle);
  settle = setTimeout(() => {
    settle = null;
    queueTick();
  }, FOCUS_SETTLE_MS);
}

// Only a transition around the playing video moves it (the player scaled onto
// the tile). From NicholasBly/youtube-webos 4f7d787.
function onTransitionEnd(evt) {
  if (!timer) return;
  const video = playingVideo();
  if (video && evt.target && evt.target.contains && evt.target.contains(video)) queueTick();
}

// A preview starting.
function onPlaying(evt) {
  if (!(evt.target instanceof HTMLVideoElement) || !enabled() || !isPreviewPage()) return;
  start();
}

// A preview stopped: what was cleared gets its look back at once, or the
// stopped video's hole would show through it.
function onStopped(evt) {
  if (!timer || !(evt.target instanceof HTMLVideoElement)) return;
  tick();
}

// The setting switched, or another page: a preview already playing is fixed at
// once. After Back a video plays on in its tile with no new 'playing' event,
// and OLED-Care turned on paints the page black.
function sync() {
  document.documentElement.classList.toggle(ON_CLASS, enabled());
  if (!enabled() || !isPreviewPage()) stop();
  else if (playingVideo()) start();
}

export function initPreviewFix() {
  legacy = isLegacyWebOS();
  if (!legacy) {
    document.documentElement.classList.add(MODERN_CLASS);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('transitionend', onTransitionEnd, true);
    window.addEventListener('resize', queueTick);
  }
  document.addEventListener('playing', onPlaying, true);
  document.addEventListener('pause', onStopped, true);
  document.addEventListener('ended', onStopped, true);
  // Its source taken away (a tile recycled) or failed: stopped too.
  document.addEventListener('emptied', onStopped, true);
  document.addEventListener('error', onStopped, true);
  window.addEventListener('foxtended-page-update', sync);
  configAddChangeListener('fixBlackPreviews', sync);
  configAddChangeListener('enableOledCareMode', sync);
  sync();
}
