/**
 * Thumbnail Size (UI Tweaks > Browsing): smaller tiles on
 * the browse pages (Home, Subscriptions, a channel, a playlist...) and on
 * Search, so more of them fit in a row. Off (100%) by default.
 *
 * Ported from stanbrown's NicholasBly/youtube-webos#218.
 *
 * YouTube lays out its rows as virtual lists: a list draws the tiles that fit
 * in its `props.size` (in rem) and places them with transforms in rem. So:
 * - CSS `zoom` on the page's vertical list shrinks the tiles, and with them
 *   the rem offsets the focus and the scrolling move by;
 * - each horizontal list is given a size divided by the scale, so it draws
 *   the tiles that now fit, not only the three or four it drew before.
 *
 * This reaches into YouTube's own components (`__instance`, minified method
 * names), which a YouTube update can rename. Every such name is checked
 * first: when one is missing, that part does nothing, and the page stays as
 * YouTube draws it.
 */
import { configRead, configAddChangeListener } from './config.js';
import './tile-size.css';

const resized = new WeakMap(); // horizontal list instance -> { original, applied, pad, thumb }
const hooked = new WeakSet();
let thumb = 1;
let broken = false;
const failures = new WeakMap(); // horizontal list instance -> redraws refused in a row
const MAX_FAILURES = 10;
let frame = 0;
const observer = new MutationObserver(() => schedule());

/** The virtual list's redraw: `A` in YouTube's build of 2026-12. */
function listRedraw(instance) {
  return typeof instance?.A === 'function' ? () => instance.A() : null;
}

/** Keeps a horizontal list at the scaled size when YouTube gives it new props. */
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
      if (thumb === 1 || next === prev?.applied || !Number.isFinite(next?.size) || next.layout !== 'horizontal') {
        current = next;
        return;
      }
      const pad = prev?.pad || 0;
      current = { ...next, size: next.size / thumb - pad };
      resized.set(instance, { original: next, applied: current, pad, thumb });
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
 * Marks a row's shelf with the rem the row starts its first tile at (its
 * inset: 6.5 beside the guide, 4 on a channel page). tile-size.css pads,
 * clips and lines up the shelf's heading from it (--ytaf-inset, 6.5rem when
 * unknown). A row YouTube brings back scrolled (back from a video) takes the
 * inset of another row of its page that is at its start: a page starts all
 * its rows at the same place. An attribute: YouTube rewrites the class when
 * the focus moves, not this. True when the mark changed.
 */
function markInset(list) {
  const shelf = list.closest('ytlr-shelf-renderer, ytlr-cluster-shelf-renderer') || list.parentElement;
  if (!shelf) return false;
  let inset = measureInset(list);
  // A row away from its start keeps what it has; one with nothing yet asks
  // its page's other rows.
  if (Number.isNaN(inset)) {
    if (shelf.hasAttribute('data-ytaf-inset')) return false;
    const section = list.closest('ytlr-section-list-renderer');
    for (const other of section ? section.querySelectorAll('yt-virtual-list') : []) {
      if (other.__instance?.props?.layout !== 'horizontal') continue;
      inset = measureInset(other);
      if (!Number.isNaN(inset)) break;
    }
    if (Number.isNaN(inset)) return false;
  }
  if (shelf.getAttribute('data-ytaf-inset') === String(inset)) return false;
  if (!insetRules.has(inset)) {
    insetRules.add(inset);
    if (!insetSheet) {
      insetSheet = document.createElement('style');
      document.head.appendChild(insetSheet);
    }
    insetSheet.textContent += `[data-ytaf-inset="${inset}"]{--ytaf-inset:${inset}rem}`;
  }
  shelf.setAttribute('data-ytaf-inset', String(inset));
  return true;
}

function remPx() {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

function resizeLists() {
  frame = 0;
  const lists = document.querySelectorAll(
    '.WEB_PAGE_TYPE_BROWSE ytlr-section-list-renderer yt-virtual-list, ' +
    '.WEB_PAGE_TYPE_SEARCH ytlr-search-results ytlr-section-list-renderer yt-virtual-list'
  );
  for (const list of lists) {
    const instance = list.__instance;
    const props = instance?.props;
    const redraw = listRedraw(instance);
    if (props?.layout !== 'horizontal') continue;
    if (!redraw || !Number.isFinite(props.size)) {
      if (thumb !== 1) giveUp(redraw ? 'a row has no size' : 'a row has no redraw method');
      continue;
    }
    hookProps(instance);
    const insetChanged = thumb !== 1 && markInset(list);
    const prev = resized.get(instance);
    // A row already drawn at this scale, with the props it was given and
    // the same inset, needs nothing: no style read on every frame.
    if (prev && prev.applied === props && prev.thumb === thumb && !insetChanged) continue;
    const original = prev?.applied === props ? prev.original : props;
    // tile-size.css pads a row on the left to keep its first tile clear of
    // the guide; the row's size leaves that room out, or a row scrolled to its
    // end would line its last tile up past the screen's right edge and push
    // the rest under the guide.
    const pad = thumb === 1 ? 0 : (parseFloat(getComputedStyle(list).paddingLeft) || 0) / remPx();
    const size = original.size / thumb - pad;
    // pending: a redraw back to YouTube's size was refused, the props already
    // match and the row still draws the old count.
    if (size === props.size && !prev?.pending) continue;
    const applied = thumb === 1 ? original : { ...original, size };
    resized.set(instance, { original, applied, pad, thumb });
    instance.props = applied;
    try {
      redraw();
      failures.delete(instance);
    } catch (err) {
      resized.set(instance, { original, applied: original, pad: 0, pending: true });
      instance.props = original;
      // YouTube refuses an update while the row's last one still runs
      // (Error "ih" in its build of 2026-12, seen on the TV as Home loads):
      // tried again on the next frame. A row refused ten times running
      // turns the setting off (at 100%, it stops trying).
      const count = (failures.get(instance) || 0) + 1;
      failures.set(instance, count);
      if (count < MAX_FAILURES) schedule();
      else if (thumb !== 1) giveUp('a row redraw keeps failing', err);
      else console.warn('[tile-size] a row redraw back to YouTube\'s size keeps failing', err);
    }
  }
}

function schedule() {
  if (!frame) frame = window.requestAnimationFrame(resizeLists);
}

/**
 * A row that cannot be resized (a YouTube update renamed its redraw method
 * or its size, or its redraw keeps throwing) would keep drawing its old
 * number of tiles, zoomed small: the whole setting goes off until the app
 * restarts, and the rows already resized go back to YouTube's size.
 */
function giveUp(reason, err) {
  if (broken) return;
  broken = true;
  console.warn(`[tile-size] ${reason}: Thumbnail Size is off until the app restarts`, err || '');
  sync();
}

/**
 * A preview playing when the size changes stays where YouTube put it for the
 * old tile (its player sits outside the zoomed list, placed once as the
 * preview starts; seen on the TV bigger than the tile). When the focus comes
 * back to a tile (the panel closes), the player is put on its thumbnail.
 * True once a tile has the focus.
 */
function realignPreview() {
  const tile = document.activeElement?.closest('ytlr-tile-renderer, yt-lockup-view-model');
  if (!tile) return false;
  const player = document.querySelector('ytlr-player#player-container');
  const pic = tile.querySelector('ytlr-thumbnail-details, thumbnail');
  if (player && pic && /scale/.test(player.style.transform) && player.offsetWidth && player.offsetHeight) {
    const r = pic.getBoundingClientRect();
    player.style.transform = `translateX(${r.left}px) translateY(${r.top}px) ` +
      `scaleX(${r.width / player.offsetWidth}) scaleY(${r.height / player.offsetHeight})`;
  }
  return true;
}

function onFocusBack() {
  if (realignPreview()) document.removeEventListener('focusin', onFocusBack);
}

function sync() {
  const was = thumb;
  thumb = broken ? 1 : Number(configRead('thumbnailSize')) / 100 || 1;
  if (thumb !== was) document.addEventListener('focusin', onFocusBack);
  const root = document.documentElement;
  root.classList.toggle('ytaf-tile-size', thumb !== 1);
  root.style.setProperty('--ytaf-thumb-scale', String(thumb));
  observer.disconnect();
  if (thumb !== 1) observer.observe(document.body, { childList: true, subtree: true });
  schedule();
}

/**
 * CSS variables carry the scale (Chrome 49 and newer): without them the tiles
 * would keep their size while the rows draw more of them, so webOS 3 (Chrome
 * 38) leaves the tiles alone and the panel does not offer the setting. The
 * same on webOS 4 and 5: `zoom` leaves the tiles' rem sizes as they are there.
 */
export const tileSizeSupported = !!(window.CSS && CSS.supports && CSS.supports('--ytaf-x', '0')) && zoomScalesRem();

/** Not in Chrome 53 and 68, in Chrome 79 and newer (measured 2026-12-15). */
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
  if (document.body) sync();
  else document.addEventListener('DOMContentLoaded', sync, { once: true });
}
