import './guide-fit.css';
import { configRead, configAddChangeListener } from './config.js';

/**
 * Fit Page Beside Menu: while the guide (left menu) is open, the page is
 * shrunk to fit beside it instead of being pushed off the right edge of the
 * screen (guide-fit.css). Measured, not hard-coded, so a YouTube update that
 * changes the guide's width still fits.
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

/**
 * The shift and scale (origin top left) that put the page's content, which
 * starts `contentInset` px from its left edge, `gap` px past the guide's
 * right edge, while its right edge stays on the screen.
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
  // Off: nothing is measured, so the check every 2 s forces no layout.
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

// The guide appears after start-up and can be re-created; keep watching,
// and re-check now and then in case a navigation reset the page's state.
function watch() {
  if (watched && !watched.isConnected) {
    // A removed guide: measured once more as closed (the page is let out
    // now), then let go, observer and all.
    observer.disconnect();
    observer = null;
    update(watched);
    watched = null;
  }
  const guide = document.querySelector('ytlr-guide-response');
  if (guide && guide !== watched) {
    // A re-created guide: the old one's observer goes with it, or each one
    // YouTube made would keep measuring a guide no longer on the page.
    if (observer) observer.disconnect();
    watched = guide;
    observer = new ResizeObserver(() => update(guide));
    observer.observe(guide);
  }
  if (watched) update(watched);
}

/**
 * Whether the feature can run here. It needs ResizeObserver (Chrome 64), which
 * webOS 3 and 4 do not have: there nothing is watched, and the settings panel
 * leaves the switch out (ui.js).
 */
export const GUIDE_FIT_SUPPORTED = typeof ResizeObserver === 'function' && typeof document !== 'undefined';

if (GUIDE_FIT_SUPPORTED) {
  watch();
  setInterval(watch, 2000);
  configAddChangeListener('fitPageBesideGuide', watch);
}
