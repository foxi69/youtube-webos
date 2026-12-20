import { configRead, configAddChangeListener } from './config.js';
import { isWatchPage, isShortsPage } from './utils.js';
import { isLegacyWebOS } from './webos-utils.js';
import { isSearchOverVideo } from './search-over-video.js';

/**
 * Fix Black Tile Previews (#67), on by default on every webOS.
 *
 * A tile preview does not play inside the tile: YouTube's one full-screen
 * player is scaled down onto it, under the browse page. On webOS the video is
 * a hole punched through the page down to a hardware plane, so anything drawn
 * over that hole covers the picture, while the sound plays. On an OLED C9
 * (webOS 4.10) the browse page's ytlr-surface-page, full screen, drew a black
 * background over the player: YouTube leaves it transparent where previews
 * work, by a rule the old engine apparently cannot read.
 *
 * While a preview plays, the elements stacked over the middle of its video
 * that draw anything of their own (a background colour or image, a shadow, an
 * image) lose it; when it stops or the page changes, they get it back. On the
 * C9 that is the one surface page; nothing else on the tile changes.
 *
 * On webOS 22 and newer most TVs show previews with their picture (a webOS 25
 * TV), but some play the sound over a black tile (NicholasBly/youtube-webos#221,
 * a webOS 26 C4 and others); the same clearing shows it there
 * (NicholasBly/youtube-webos#229, by valentinBoch, tested on such a TV). There
 * the stack is looked up when the preview starts, when the layout changes
 * (once per frame, however many events), when the focus has stayed put for
 * FOCUS_SETTLE_MS and every RESCAN_MS, not every second, as each lookup
 * restyles the whole page twice (stackAt: about 10 ms on a desktop for 4000
 * elements, several times that on a TV); and a shadow stays (the focus ring
 * can be one). A focus move is waited out, not looked up in its own frame:
 * moving off the playing tile stops the preview, and then there is nothing
 * to look up, so a press of the remote no longer pays for a lookup. webOS
 * 3-6 keep the 1 s re-check and the shadow cleared, as tested on the C9. On
 * a TV that shows the picture anyway the clearing changes nothing visible (a
 * webOS 25 TV, 2026-11-24: same focus ring, no flash, same scroll time).
 *
 * The timed re-checks (every second on webOS 3-6, every RESCAN_MS from 22)
 * look the stack up again only when something may have changed since the
 * last lookup: YouTube's page changed (a node added or removed, a class or
 * style set, as a MutationObserver sees it) or the video moved; and every
 * FULL_EVERY re-checks anyway. A preview playing on a page that holds still
 * then costs no restyle a second, which on a webOS 4-6 TV (the C9) was two
 * of the whole page.
 */

const CLEAR_CLASS = 'foxtended-pfix-cleared';
// The app's own layers on <body>, as src/ui.js names them.
const OWN_UI = '.foxtended-ui-container, .foxtended-dialog-backdrop, .foxtended-notification-container';
const ON_CLASS = 'foxtended-pfix-clear';
const TICK_MS = 1000;
const RESCAN_MS = 5000;
// webOS 22 and newer: a focus move is looked up once the focus has stayed
// this long, so a preview it stops (the focus left its tile) costs no lookup,
// and a held key one lookup, not one a step.
const FOCUS_SETTLE_MS = 200;
// A timed re-check with nothing changed looks the stack up anyway every this
// many times: 5 s on webOS 3-6, 25 s from 22.
const FULL_EVERY = 5;
// How much of the video an element must cover to be cleared: a layer over the
// preview (the page, the tile's own picture) covers it all; another row's
// thumbnail that only lies under its middle does not.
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
// OLED-Care Mode paints the browse page black (ui.js), over the preview on
// every TV (NicholasBly/youtube-webos#231): with it the fix is always on.
const enabled = () => !!configRead('fixBlackPreviews') || !!configRead('enableOledCareMode');

function playingVideo() {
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

/**
 * Every element hit at (x, y), topmost first, pointer-events: none ones too.
 * webOS 3 (Chrome 38) has no elementsFromPoint: there the surface pages that
 * cover the point are taken instead.
 */
function stackAt(x, y) {
  if (typeof document.elementsFromPoint === 'function') {
    const tmp = document.createElement('style');
    tmp.textContent = '*{pointer-events:auto!important}';
    (document.head || document.documentElement).appendChild(tmp);
    try {
      return Array.prototype.slice.call(document.elementsFromPoint(x, y));
    } finally {
      tmp.parentNode.removeChild(tmp);
    }
  }
  const out = [];
  const pages = document.querySelectorAll('ytlr-surface-page');
  for (let i = 0; i < pages.length; i++) {
    const r = pages[i].getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) out.push(pages[i]);
  }
  return out;
}

/** How much of the rectangle `r` (its area) the element covers, 0 to 1. */
function coveredShare(el, r) {
  const e = el.getBoundingClientRect();
  const w = Math.min(r.right, e.right) - Math.max(r.left, e.left);
  const h = Math.min(r.bottom, e.bottom) - Math.max(r.top, e.top);
  return w > 0 && h > 0 ? (w * h) / (r.width * r.height) : 0;
}

/**
 * The painting elements drawn over the middle of the video, each covering at
 * least MIN_COVER of it. On a webOS 26 TV a playlist page's preview (Previews
 * on Playlist Rows) left the thumbnail of the second row below the focused one
 * blank: the middle of the video's rectangle lay on that row's thumbnail,
 * which covers only a small part of it (NicholasBly discussion 220,
 * 2026-12-10). Reproduced on another webOS 26 TV (an LG QNED): there the
 * preview filled the screen (1920x1080 or 1552x1080) and the row thumbnail at
 * its middle, 288x162 (about 2-3% of it), was cleared; with MIN_COVER only the
 * surface page is. The reporter's TV not measured.
 */
function coverOf(video) {
  const r = video.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return [];
  const stack = stackAt(r.left + r.width / 2, r.top + r.height / 2);
  // Only YouTube's own page is cleared. The app's own layers (the settings
  // panel, What's New and the other dialogs, notifications) sit on <body>
  // outside it and keep their look over a playing preview
  // (NicholasBly/youtube-webos 4f7d787 for the panel). Without YouTube's
  // root, the panel and the dialogs are still left alone by name.
  const app = document.querySelector('ytlr-app');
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

// webOS 22 and newer: the layout changed while a preview plays: looked up
// again in the next frame, once however many events came.
function queueTick() {
  if (!timer || frame !== null) return;
  frame = requestAnimationFrame(() => {
    frame = null;
    if (timer) tick();
  });
}

// webOS 22 and newer: the focus moved while a preview plays: looked up once
// it has stayed put for FOCUS_SETTLE_MS. Each move starts the wait again; a
// preview stopped meanwhile (the focus left its tile) stops the wait too.
function onFocusIn() {
  if (!timer) return;
  if (settle !== null) clearTimeout(settle);
  settle = setTimeout(() => {
    settle = null;
    queueTick();
  }, FOCUS_SETTLE_MS);
}

// A transition ended: only one around the playing video moves it (the
// player scaled onto the tile); the page's other transitions (each focus
// move has some) look nothing up (NicholasBly/youtube-webos 4f7d787).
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

// A preview stopping: what was cleared gets its look back at once, not at the
// next re-check up to a second later (until then the stopped video's hole
// shows through it).
function onStopped(evt) {
  if (!timer || !(evt.target instanceof HTMLVideoElement)) return;
  tick();
}

// The setting switched, or another page. A preview already playing is fixed
// now rather than from the next one: the setting turned on meanwhile, or Back
// from a video, which plays on in its tile with no new 'playing' event. Also
// while it is already being fixed: OLED-Care turned on paints the page black,
// looked up again at once (start() keeps a running timer).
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
