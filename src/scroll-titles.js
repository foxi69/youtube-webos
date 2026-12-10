/**
 * Scroll Long Titles (UI Tweaks > Browsing, off by default): when a tile
 * stays focused for 2 seconds and YouTube has cut its title to two lines,
 * the title scrolls up inside its box, line by line, then starts again.
 *
 * Only the focused tile's title box is touched: it loses YouTube's line clamp
 * but keeps its height, and an empty ::before with a negative margin-top
 * moves the lines up. YouTube resets the scrollTop of anything that scrolls,
 * so the box is never scrolled; and the channel and views lines below it
 * stay where they are. Our class and inline height go when the focus moves.
 */
import { configRead, configAddChangeListener } from './config.js';

const TILE = 'ytlr-tile-renderer, yt-lockup-view-model';
// The title, as in dearrow/constants.js: the clamp is on its parent on the
// older tiles and on the title itself on the lockups.
const TITLE = 'ytlr-tile-metadata-renderer yt-formatted-string, yt-lockup-metadata-view-model > yt-core-attributed-string';
const CLASS = 'ytaf-title-scroll';
const DELAY_MS = 2000; // focused this long before it starts, and the pause at each end
const SECS_PER_PX = 2 / 48; // 2 seconds a line, at YouTube's 48px line

const base = document.createElement('style');
base.textContent =
  `.${CLASS}{-webkit-line-clamp:unset!important;display:block!important;overflow:hidden!important;text-overflow:clip!important}` +
  `.${CLASS}::before{content:"";display:block}`;
const anim = document.createElement('style');

let timer = 0;
let box = null;

function clamped(el) {
  const c = el && window.getComputedStyle(el).webkitLineClamp;
  return !!c && c !== 'none';
}

function stop() {
  clearTimeout(timer);
  anim.textContent = '';
  if (box) {
    box.style.height = '';
    box.classList.remove(CLASS);
    box = null;
  }
}

function start(el) {
  const h = el.clientHeight;
  el.style.height = h + 'px';
  el.classList.add(CLASS);
  box = el;
  const d = el.scrollHeight - h;
  if (d <= 2) {
    stop();
    return;
  }
  const secs = Math.max(2, d * SECS_PER_PX);
  const cycle = () => {
    if (!box || !document.body.contains(box)) {
      stop();
      return;
    }
    anim.textContent = `.${CLASS}::before{margin-top:-${d}px;transition:margin-top ${secs}s linear}`;
    timer = setTimeout(() => {
      anim.textContent = '';
      timer = setTimeout(cycle, DELAY_MS);
    }, secs * 1000 + DELAY_MS);
  };
  cycle();
}

function onFocus() {
  stop();
  if (!configRead('scrollLongTitles')) return;
  const el = document.activeElement;
  const tile = el && el.closest && el.closest(TILE);
  const title = tile && tile.querySelector(TITLE);
  if (!title) return;
  const target = clamped(title) ? title : clamped(title.parentElement) ? title.parentElement : null;
  if (!target) return;
  if (!base.parentNode) document.head.appendChild(base);
  if (!anim.parentNode) document.head.appendChild(anim);
  timer = setTimeout(() => start(target), DELAY_MS);
}

document.addEventListener('focusin', onFocus, true);
// Focus that leaves with nothing taking it brings no focusin.
document.addEventListener('focusout', (evt) => {
  if (!evt.relatedTarget) stop();
}, true);
configAddChangeListener('scrollLongTitles', onFocus);
// A tile focused before this module loaded.
onFocus();
