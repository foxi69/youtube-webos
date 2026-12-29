import './guide-fit.css';
import { configRead, configAddChangeListener } from './config.js';

/**
 * Fit Page Beside Menu: shrinks the page to fit beside the open guide (left
 * menu), instead of letting it slide off the screen (guide-fit.css). The
 * guide's width is read from the page, so a YouTube update that changes it
 * still fits.
 *
 * Ported from Dazzyelv/youtube-webos-trends (src/guide-fit).
 */

const GAP = 12;
const MIN_SCALE = 0.5;
// On <html>, as an attribute: YouTube rewrites body.className on every navigation.
const OPEN_ATTRIBUTE = 'data-foxtended-guide-open';

// The measured fit, in a style element of ours: YouTube rewrites html's style attribute.
const fitStyle = document.createElement('style');

// The collapsed guide is as wide as the page's left inset; 156 on webOS.
let collapsedWidth = 156;
let wasOpen = false;
let watched = null;
let observer = null;
let timer = null;

/**
 * The shift and scale (origin top left) that put the page's content `gap` px
 * past the guide's right edge, with its own right edge still on the screen.
 * `contentInset`: where the content starts in the page.
 */
function fitBesideGuide(viewWidth, contentInset, guideEdge, gap) {
  const start = guideEdge + gap;
  if (start <= contentInset) return { shift: 0, scale: 1 };
  const scale = Math.max(MIN_SCALE, (viewWidth - start) / (viewWidth - contentInset));
  return { shift: viewWidth * (1 - scale), scale };
}

// The guide's background reaches past its own box; take the widest child.
function rightEdge(guide) {
  let right = guide.getBoundingClientRect().right;
  for (const child of Array.from(guide.children)) {
    right = Math.max(right, child.getBoundingClientRect().right);
  }
  return right;
}

function update(guide) {
  const root = document.documentElement;
  // Off: the last look, which lets the page out and measures nothing.
  const on = !!configRead('fitPageBesideGuide');
  const width = on ? guide.getBoundingClientRect().width : 0;
  const open = on && width > collapsedWidth * 1.5;
  if (open) {
    const { shift, scale } = fitBesideGuide(window.innerWidth, collapsedWidth, rightEdge(guide), GAP);
    const vars = `html { --foxtended-guide-shift: ${shift}px; --foxtended-guide-scale: ${scale}; }`;
    if (fitStyle.textContent !== vars) fitStyle.textContent = vars;
    if (!fitStyle.isConnected) document.head.appendChild(fitStyle);
    root.setAttribute(OPEN_ATTRIBUTE, '');
  } else {
    if (width > 0 && width <= collapsedWidth * 1.5) collapsedWidth = width;
    if (root.hasAttribute(OPEN_ATTRIBUTE)) root.removeAttribute(OPEN_ATTRIBUTE);
  }
  if (open !== wasOpen) {
    wasOpen = open;
    // Lets YouTube's lists re-measure, so the rows fill the taller page.
    window.dispatchEvent(new Event('resize'));
  }
}

// Finds the guide, which comes after the start and can be made anew, and fits
// the page again in case a navigation reset it.
function watch() {
  if (watched && !watched.isConnected) {
    // A removed guide: looked at once more, which lets the page out, then let
    // go.
    observer.disconnect();
    observer = null;
    update(watched);
    watched = null;
  }
  const guide = document.querySelector('ytlr-guide-response');
  if (guide && guide !== watched) {
    // A new guide: the old one's observer goes, or it would keep measuring a
    // guide no longer on the page.
    if (observer) observer.disconnect();
    watched = guide;
    observer = new ResizeObserver(() => update(guide));
    observer.observe(guide);
  }
  if (watched) update(watched);
}

/** Off, as it is by default, no timer and no observer runs. */
function sync() {
  watch();
  clearInterval(timer);
  if (configRead('fitPageBesideGuide')) {
    timer = setInterval(watch, 2000);
  } else if (observer) {
    observer.disconnect();
    observer = watched = null;
  }
}

/**
 * Whether the feature can run here: webOS 3 and 4 have no ResizeObserver
 * (Chrome 64), and the settings panel leaves the switch out there (ui.js).
 */
export const GUIDE_FIT_SUPPORTED = typeof ResizeObserver === 'function' && typeof document !== 'undefined';

if (GUIDE_FIT_SUPPORTED) {
  if (configRead('fitPageBesideGuide')) sync();
  configAddChangeListener('fitPageBesideGuide', sync);
}
