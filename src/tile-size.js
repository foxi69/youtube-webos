/**
 * Thumbnail Size: smaller tiles on the browse pages and on Search, so that more
 * of them fit in a row. Ported from stanbrown's NicholasBly/youtube-webos#218.
 *
 * YouTube's rows are virtual lists: each draws the tiles that fit in its
 * `props.size` and places them with transforms, both in rem. CSS `zoom` on the
 * page's vertical list shrinks the tiles and those offsets, and each row gets a
 * size divided by the scale, so that it draws the tiles that now fit. Thumbnail
 * Text Size: Full Size undoes the zoom on the tiles' text, and the rows get
 * taller by what it grows.
 *
 * These are YouTube's own components (`__instance`, minified method names),
 * which an update can rename: each name is checked first, and with one missing
 * that part does nothing.
 */
import { configRead, configAddChangeListener } from './config.js';
import { isShortsPage, isWatchPage } from './utils.js';
import './tile-size.css';

const resized = new WeakMap(); // list instance -> { original, applied, pad, thumb } or, vertical, { original, applied, extra }
const hooked = new WeakSet();
let thumb = 1;
let broken = false;
// The height of a tile's text box in rem, as YouTube sizes it.
const TEXT_REM = 7.125;
let textExtra = 0; // rem a row grows by with Full Size text
let textBroken = false;
let failures = new WeakMap(); // list instance -> redraws refused in a row, since the last sync()
const MAX_FAILURES = 10;
// The page's vertical list refuses for longer: back from a video it first draws
// the rows further down.
const MAX_PAGE_FAILURES = 300;
let frame = 0;
const observer = new MutationObserver(() => schedule());

// Chrome before 128 (webOS 22 to 25) measures what is inside a zoomed element as
// if it had no zoom, so YouTube places a preview's player too big and beside its
// small tile. Each time, it is put right.
const measuresWithoutZoom = !('currentCSSZoom' in Element.prototype);
const playerObserver = new MutationObserver(() => realignSoon());
// Between previews the player is hidden and has no size to go by: one placed
// before it is shown is put right as it gets its size.
let playerSize = null;
let watchedPlayer = null;

function zoomOf(el) {
  let zoom = 1;
  for (let e = el; e; e = e.parentElement) zoom *= parseFloat(getComputedStyle(e).zoom) || 1;
  return zoom;
}

function watchPlayer() {
  const player = measuresWithoutZoom && thumb !== 1 ? document.querySelector('ytlr-player#player-container') : null;
  if (player === watchedPlayer) return;
  playerObserver.disconnect();
  if (playerSize) playerSize.disconnect();
  watchedPlayer = player;
  if (!player) return;
  playerObserver.observe(player, { attributes: true, attributeFilter: ['style'] });
  if (!window.ResizeObserver) return;
  if (!playerSize) playerSize = new ResizeObserver(() => realignSoon());
  playerSize.observe(player);
}

/** The virtual list's redraw: `A` in YouTube's minified code. */
function listRedraw(instance) {
  return typeof instance?.A === 'function' ? () => instance.A() : null;
}

// A search cluster is none: its text sits beside small pictures and stays scaled.
const isRow = (item) => !!item?.shelfRenderer?.content?.horizontalListRenderer;

/** A vertical list's props with its rows taller by `textExtra`. */
function withTallerRows(props) {
  const extra = textExtra;
  const { getSize } = props;
  return {
    ...props,
    getSize(item, ...rest) {
      const size = getSize.call(this, item, ...rest);
      return size > 0 && isRow(item) ? size + extra : size;
    }
  };
}

/** Keeps a list at what was set here when YouTube gives it new props. */
function hookProps(instance) {
  if (hooked.has(instance)) return;
  const desc = Object.getOwnPropertyDescriptor(instance, 'props');
  if (!desc || !desc.configurable || !desc.writable) return;
  let current = instance.props;
  Object.defineProperty(instance, 'props', {
    configurable: true,
    enumerable: desc.enumerable,
    get: () => current,
    set: (next) => {
      const prev = resized.get(instance);
      if (textExtra && next !== prev?.applied && next?.layout === 'vertical' && typeof next.getSize === 'function') {
        current = withTallerRows(next);
        resized.set(instance, { original: next, applied: current, extra: textExtra });
        return;
      }
      if (thumb === 1 || next === prev?.applied || !Number.isFinite(next?.size) || next.layout !== 'horizontal') {
        current = next;
        return;
      }
      const pad = prev?.pad || 0;
      current = { ...next, size: next.size / thumb - pad };
      // Its padding is not known yet (a new row, or its redraw was refused):
      // the next frame reads it and draws the row again.
      const pending = prev?.thumb !== thumb || !!prev.pending;
      resized.set(instance, { original: next, applied: current, pad, thumb, pending });
    }
  });
  hooked.add(instance);
}

const insetRules = new Set();
let insetSheet = null;

/** The rem a row starts its first tile at, read while the row is at its start. */
function measureInset(list) {
  if (list.__instance?.props?.selectedIndex !== 0) return NaN;
  const track = list.firstElementChild;
  let inset = Infinity;
  for (const item of track ? track.children : []) {
    const m = /translateX\(([\d.]+)rem\)/.exec(item.style.transform);
    if (m) inset = Math.min(inset, Number(m[1]));
  }
  // Signed out, the tiles have no transform: the track's margin is the start.
  if (inset === Infinity && track) inset = Number(/^([\d.]+)rem$/.exec(track.style.marginLeft)?.[1]);
  return Number.isFinite(inset) ? inset : NaN;
}

/**
 * Marks a row's shelf with its inset, the rem its first tile starts at (6.5
 * beside the guide, 4 on a channel page), for tile-size.css. A row YouTube
 * brings back scrolled takes the inset of another row, as a page starts all its
 * rows at the same place. An attribute, as YouTube rewrites the class when the
 * focus moves. `known`: the inset each section's rows gave in this pass. True
 * when the mark changed.
 */
function markInset(list, known) {
  const shelf = list.closest('ytlr-shelf-renderer, ytlr-cluster-shelf-renderer') || list.parentElement;
  if (!shelf) return false;
  let inset = measureInset(list);
  // A row away from its start asks its page's other rows: what it has can be
  // from another page, as YouTube uses its element again. With none, it keeps that.
  if (Number.isNaN(inset)) {
    const section = list.closest('ytlr-section-list-renderer');
    if (known.has(section)) inset = known.get(section);
    else {
      for (const other of section ? section.querySelectorAll('yt-virtual-list') : []) {
        if (other.__instance?.props?.layout !== 'horizontal') continue;
        inset = measureInset(other);
        if (!Number.isNaN(inset)) break;
      }
      known.set(section, inset);
    }
    if (Number.isNaN(inset)) return false;
  }
  if (shelf.getAttribute('data-foxtended-inset') === String(inset)) return false;
  if (!insetRules.has(inset)) {
    insetRules.add(inset);
    if (!insetSheet) {
      insetSheet = document.createElement('style');
      document.head.appendChild(insetSheet);
    }
    insetSheet.textContent += `[data-foxtended-inset="${inset}"]{--foxtended-inset:${inset}rem}`;
  }
  shelf.setAttribute('data-foxtended-inset', String(inset));
  return true;
}

function remPx() {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

/**
 * Gives a list its props and redraws it. YouTube refuses an update while the
 * list's last one still runs: then its own props are put back and the next
 * frame tries again, up to `limit` times running; then `stuck` is called. The
 * way back to YouTube's own props is not tried again after that.
 */
function redrawWith(instance, entry, redraw, limit, stuck) {
  resized.set(instance, entry);
  instance.props = entry.applied;
  try {
    redraw();
    failures.delete(instance);
  } catch (err) {
    const count = (failures.get(instance) || 0) + 1;
    failures.set(instance, count);
    const last = count >= limit;
    const pending = !last || entry.applied !== entry.original;
    resized.set(instance, { original: entry.original, applied: entry.original, pad: 0, extra: 0, pending });
    instance.props = entry.original;
    if (last) stuck(err);
    else schedule();
  }
}

/** Thumbnail Text Size: the rows of the page's vertical list, as tall as their text needs. */
function stretchRows(instance, props, redraw) {
  const prev = resized.get(instance);
  const ours = prev?.applied === props;
  if (ours && !prev.pending ? prev.extra === textExtra : !textExtra && !prev?.pending) return;
  if (!redraw || typeof props.getSize !== 'function') {
    if (textExtra) giveUpText('the page list has no redraw method or row height');
    return;
  }
  hookProps(instance);
  const original = ours ? prev.original : props;
  redrawWith(instance, { original, applied: textExtra ? withTallerRows(original) : original, extra: textExtra }, redraw, MAX_PAGE_FAILURES, (err) => {
    if (textExtra) giveUpText('a page list redraw keeps failing', err);
    else console.warn('[tile-size] a page list redraw back to YouTube\'s row height keeps failing', err);
  });
}

function resizeLists() {
  frame = 0;
  watchPlayer();
  // On <body>. Only these pages have such rows: any other, as while a video
  // plays, would be searched for them at each of its changes.
  const page = document.body.classList;
  if (!page.contains('WEB_PAGE_TYPE_BROWSE') && !page.contains('WEB_PAGE_TYPE_SEARCH')) return;
  const lists = document.querySelectorAll(
    '.WEB_PAGE_TYPE_BROWSE ytlr-section-list-renderer yt-virtual-list, ' +
    '.WEB_PAGE_TYPE_SEARCH ytlr-search-results ytlr-section-list-renderer yt-virtual-list'
  );
  const rows = [];
  const insets = new Map();
  for (const list of lists) {
    const instance = list.__instance;
    const props = instance?.props;
    const redraw = listRedraw(instance);
    if (props?.layout === 'vertical') stretchRows(instance, props, redraw);
    if (props?.layout !== 'horizontal') continue;
    if (!redraw || !Number.isFinite(props.size)) {
      if (thumb !== 1) giveUp(redraw ? 'a row has no size' : 'a row has no redraw method');
      continue;
    }
    hookProps(instance);
    const insetChanged = thumb !== 1 && markInset(list, insets);
    const prev = resized.get(instance);
    // A row already drawn at this scale, with the props it was given and the
    // same inset, needs nothing.
    if (prev && prev.applied === props && prev.thumb === thumb && !prev.pending && !insetChanged) continue;
    rows.push({ list, instance, redraw, pad: 0 });
  }
  // tile-size.css pads a row on the left. The row's size leaves that room out,
  // or a row scrolled to its end would put its last tile past the screen's
  // right edge. Read with every row marked and none redrawn yet: a read between
  // two marks would have the browser style tiles twice.
  if (thumb !== 1 && rows.length) {
    const rem = remPx();
    for (const row of rows) row.pad = (parseFloat(getComputedStyle(row.list).paddingLeft) || 0) / rem;
  }
  for (const row of rows) {
    const { list, instance, redraw } = row;
    // As YouTube has it by now: it draws at once, so the redraw of one row can
    // give the next one new props, or take it away.
    const props = list.__instance === instance ? instance.props : null;
    if (props?.layout !== 'horizontal' || !Number.isFinite(props.size)) continue;
    const prev = resized.get(instance);
    const original = prev?.applied === props ? prev.original : props;
    const pad = thumb === 1 ? 0 : row.pad;
    const size = original.size / thumb - pad;
    // pending: a redraw back to YouTube's size was refused, the props already
    // match and the row still draws the old count.
    if (size === props.size && !prev?.pending) continue;
    const applied = thumb === 1 ? original : { ...original, size };
    redrawWith(instance, { original, applied, pad, thumb }, redraw, MAX_FAILURES, (err) => {
      // A row refused ten times running turns the setting off (at 100%, it
      // stops trying).
      if (thumb !== 1) giveUp('a row redraw keeps failing', err);
      else console.warn('[tile-size] a row redraw back to YouTube\'s size keeps failing', err);
    });
  }
}

function schedule() {
  if (!frame) frame = window.requestAnimationFrame(resizeLists);
}

/**
 * Turns the whole setting off until the app restarts and gives every row
 * YouTube's size back: a row that cannot be resized (a YouTube update renamed
 * its redraw method or its size) would go on drawing its old number of tiles,
 * zoomed small.
 */
function giveUp(reason, err) {
  if (broken) return;
  broken = true;
  console.warn(`[tile-size] ${reason}: Thumbnail Size is off until the app restarts`, err || '');
  sync();
}

/** Only the text goes back with the thumbnails: the smaller tiles still work. */
function giveUpText(reason, err) {
  if (textBroken) return;
  textBroken = true;
  console.warn(`[tile-size] ${reason}: Thumbnail Text Size is off until the app restarts`, err || '');
  sync();
}

/**
 * Puts a preview's player on the focused tile's thumbnail: it sits outside the
 * zoomed list, and YouTube places it only once, as the preview starts. At scale
 * 1 the player fills the screen: no preview. True once a tile has the focus.
 */
function realignPreview() {
  const tile = document.activeElement?.closest('ytlr-tile-renderer, yt-lockup-view-model');
  if (!tile) return false;
  const player = document.querySelector('ytlr-player#player-container');
  const pic = tile.querySelector('ytlr-thumbnail-details, thumbnail');
  if (player && pic && /scaleX\((?!1\))/.test(player.style.transform) && player.offsetWidth && player.offsetHeight) {
    const r = pic.getBoundingClientRect();
    const zoom = measuresWithoutZoom ? zoomOf(pic) : 1;
    player.style.transform = `translateX(${r.left * zoom}px) translateY(${r.top * zoom}px) ` +
      `scaleX(${r.width * zoom / player.offsetWidth}) scaleY(${r.height * zoom / player.offsetHeight})`;
    playerObserver.takeRecords(); // our own change
  }
  return true;
}

// Back from a video that plays on in its tile, the player is placed before the
// tile has the focus again (webOS 23). Until then it is shrunk with the page,
// which puts it in its place.
function realignSoon() {
  if (realignPreview()) return;
  document.addEventListener('focusin', onFocusBack);
  // Back from a video the focus is still on its page, back from a playlist's page nowhere.
  const focus = document.activeElement;
  if (isWatchPage() || isShortsPage() || (focus && focus !== document.body && !focus.closest('ytlr-watch-default'))) return;
  const placed = watchedPlayer ? watchedPlayer.style.transform : '';
  if (/scaleX\((?!1\))/.test(placed) && !/^scale\(/.test(placed)) {
    watchedPlayer.style.transform = `scale(${thumb}) ${placed}`;
    playerObserver.takeRecords(); // our own change
  }
}

function onFocusBack() {
  if (realignPreview()) document.removeEventListener('focusin', onFocusBack);
}

function sync() {
  const was = thumb;
  failures = new WeakMap(); // a new size gets its own round of tries
  thumb = broken ? 1 : Number(configRead('thumbnailSize')) / 100 || 1;
  if (thumb !== was) document.addEventListener('focusin', onFocusBack);
  textExtra = thumb !== 1 && !textBroken && configRead('thumbnailTextSize') === 'full' ? TEXT_REM * (1 / thumb - 1) : 0;
  const root = document.documentElement;
  root.classList.toggle('foxtended-tile-size', thumb !== 1);
  root.classList.toggle('foxtended-tile-text-full', textExtra > 0);
  root.style.setProperty('--foxtended-thumb-scale', String(thumb));
  observer.disconnect();
  if (thumb !== 1) observer.observe(document.body, { childList: true, subtree: true });
  schedule();
}

/**
 * Needs CSS variables for the scale (Chrome 49 and newer, so not webOS 3) and a
 * `zoom` that also scales sizes in rem (not on webOS 4 and 5). Without them the
 * tiles are left alone, and the panel does not offer the setting.
 */
export const tileSizeSupported = !!(window.CSS && CSS.supports && CSS.supports('--foxtended-x', '0')) && zoomScalesRem();

/** Not in Chrome 53 and 68, but in Chrome 79 and newer. */
function zoomScalesRem() {
  const box = document.createElement('div');
  const inner = box.appendChild(document.createElement('div'));
  box.style.cssText = 'position:absolute;visibility:hidden';
  inner.style.cssText = 'zoom:.5;width:10rem';
  document.documentElement.appendChild(box);
  const zoomed = box.offsetWidth;
  inner.style.zoom = '1';
  const full = box.offsetWidth;
  document.documentElement.removeChild(box);
  return !full || zoomed < full;
}

/** For the Chromium smoke test. */
export const _test = { resizeLists, sync };

if (tileSizeSupported) {
  configAddChangeListener('thumbnailSize', sync);
  configAddChangeListener('thumbnailTextSize', sync);
  if (document.body) sync();
  else document.addEventListener('DOMContentLoaded', sync, { once: true });
}
