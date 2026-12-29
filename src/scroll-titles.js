/**
 * Scroll Long Titles: when a tile stays focused for 2 seconds and YouTube has
 * cut its title to two lines, the title scrolls up inside its box, line by
 * line, then starts again.
 *
 * Only the focused tile's title box is touched: it loses YouTube's line clamp
 * but keeps its height, its own text is hidden, and an ::after with the same
 * text (from a data attribute) moves up with a transform, which stays smooth
 * while the page's main thread is busy. The box is never scrolled, as YouTube
 * resets the scrollTop of anything that scrolls.
 *
 * A title with emoji images in it (emoji-font.js, webOS 3-4) is moved itself,
 * by an empty ::before with a negative margin, as a copy of its text would lose
 * the images. A title whose text changes while it scrolls starts again with the
 * new text.
 */
import { configRead, configAddChangeListener } from './config.js';

const TILE = 'ytlr-tile-renderer, yt-lockup-view-model';
// The title, as in dearrow/constants.js: the clamp is on its parent on the
// older tiles and on the title itself on the lockups.
const TITLE = 'ytlr-tile-metadata-renderer yt-formatted-string, yt-lockup-metadata-view-model > yt-core-attributed-string';
const CLASS = 'foxtended-title-scroll';
const ATTR = 'data-foxtended-title';
const COPY = CLASS + '-copy'; // the moving ::after copy; without it the live text moves
const DELAY_MS = 2000; // focused this long before it starts, and the pause at each end
const SECS_PER_PX = 2 / 48; // 2 seconds a line, at YouTube's 48px line

const base = document.createElement('style');
base.textContent =
  `.${CLASS}{-webkit-line-clamp:unset!important;display:block!important;overflow:hidden!important;text-overflow:clip!important}` +
  `.${CLASS}::before{content:"";display:block}` +
  `.${CLASS}.${COPY}{position:relative!important;visibility:hidden!important}` +
  `.${CLASS}.${COPY}::after{content:attr(${ATTR});visibility:visible;position:absolute;top:0;left:0;right:0;padding:inherit;will-change:transform}`;
const anim = document.createElement('style');

let timer = 0;
let box = null;
// Restarts the scroll when the title's text changes under it.
const watch = window.MutationObserver ? new MutationObserver(() => onFocus()) : null;

function clamped(el) {
  const c = el && window.getComputedStyle(el).webkitLineClamp;
  return !!c && c !== 'none';
}

function stop() {
  clearTimeout(timer);
  anim.textContent = '';
  if (watch) watch.disconnect();
  if (box) {
    box.style.height = '';
    box.classList.remove(CLASS, COPY);
    box.removeAttribute(ATTR);
    box = null;
  }
}

function start(tile) {
  const title = tile.querySelector(TITLE);
  if (!title) return;
  const el = clamped(title) ? title : clamped(title.parentElement) ? title.parentElement : null;
  if (!el) return;
  if (!base.parentNode) document.head.appendChild(base);
  if (!anim.parentNode) document.head.appendChild(anim);
  const h = el.clientHeight;
  el.style.height = h + 'px';
  el.classList.add(CLASS);
  box = el;
  const d = el.scrollHeight - h;
  if (d <= 2) {
    stop();
    return;
  }
  const copy = !el.querySelector('.twemoji-injected');
  if (copy) {
    el.setAttribute(ATTR, el.textContent.trim());
    el.classList.add(COPY);
    // Lays the copy out at its start before the transform is set, or the first
    // pass jumps to the end.
    void el.offsetHeight;
  }
  if (watch) watch.observe(el, { childList: true, characterData: true, subtree: true });
  const secs = Math.max(2, d * SECS_PER_PX);
  const cycle = () => {
    if (!box || !document.body.contains(box)) {
      stop();
      return;
    }
    // Chromium 53 (webOS 4) never starts a transform transition of a pseudo-element
    // alone: one of a real element, begun in the same frame, starts both.
    anim.textContent = copy
      ? `.${CLASS}{opacity:.999;transition:opacity .05s linear}` +
      `.${CLASS}::after{transform:translateY(-${d}px);transition:transform ${secs}s linear}`
      : `.${CLASS}::before{margin-top:-${d}px;transition:margin-top ${secs}s linear}`;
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
  // The title and its style wait for the timer: at a key press YouTube is still at work.
  if (tile) timer = setTimeout(() => start(tile), DELAY_MS);
}

document.addEventListener('focusin', onFocus, true);
// Focus that leaves with nothing taking it brings no focusin.
document.addEventListener('focusout', (evt) => {
  if (!evt.relatedTarget) stop();
}, true);
configAddChangeListener('scrollLongTitles', onFocus);
// A tile focused before this module loaded.
onFocus();
