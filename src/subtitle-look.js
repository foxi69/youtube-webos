/**
 * Subtitle look (Player): text colour, outline, background and
 * opacity, over the style picked in YouTube's own subtitle settings.
 *
 * TEXT COLOUR
 *   White, Light Grey, Grey, Dark Grey, Yellow, Orange, Red or Light Red,
 *   or YouTube's Default.
 *
 * OUTLINE
 *   Outline (soft) is a soft ring: 8 shadows at ±2.25 px at 1080p, blurred
 *   2.25 px in #222222.
 *   Outline (sharp) is a crisp edge: the letter grown by a 2 px disk at
 *   1080p, with no blur; each whole-pixel offset in the disk gets coverage
 *   r + 1 - distance, so the corners stay round. The edge is #000000.
 *   On a 720p window the soft and sharp outlines are 2/3 as thick.
 *   Outline (bold) uses 8 black shadows at 92% opacity with no blur. Their
 *   offset is one sixteenth of the text size, with a 2 px minimum on engines
 *   that support max() in text-shadow.
 *
 * BACKGROUND
 *   None (no box behind the lines, nor behind the caption window), Black 50%,
 *   75% or 100%, or YouTube's Default.
 *
 * OPACITY
 *   100% down to 5% in 5% steps: the whole line (text, outline and its
 *   background) dimmed.
 *
 * The player styles each caption line (span.ytp-caption-segment) inline, so
 * the rules use !important. Classes on <html>, read by rules in one <style>,
 * so a caption YouTube draws again keeps the look.
 */
import { configRead, configAddChangeListener } from './config.js';

export const TEXT_COLORS = {
  white: '#ffffff',
  lightGrey: '#d9d9d9',
  grey: '#b3b3b3',
  darkGrey: '#8c8c8c',
  yellow: '#ffde30',
  orange: '#ffa500',
  red: '#ff5050',
  lightRed: '#ff6b6b'
};

export const BACKGROUNDS = {
  none: 'transparent',
  black50: 'rgba(0, 0, 0, 0.5)',
  black75: 'rgba(0, 0, 0, 0.75)',
  black100: '#000000'
};

const SEGMENT = '.ytp-caption-segment';
const CAPTION_AREA = '.ytp-caption-window-container';
const WINDOW = `${CAPTION_AREA} .caption-window`;
const STYLE_ID = 'foxtended-subtitle-look';
const SCALE_720 = 2 / 3;
const OUTLINE_STYLES = ['soft', 'sharp', 'bold'];
const BOLD_MIN = 2;
const BOLD_DIVISOR = 16;
const BOLD_EM = `${1 / BOLD_DIVISOR}em`;
const BOLD_OFFSET = `max(${BOLD_MIN}px, ${BOLD_EM})`;
const BOLD_NEGATIVE_OFFSET = `calc(-1 * ${BOLD_OFFSET})`;
const supportsBoldOffset = typeof window !== 'undefined' && window.CSS &&
  typeof window.CSS.supports === 'function' &&
  window.CSS.supports('text-shadow', `${BOLD_OFFSET} ${BOLD_NEGATIVE_OFFSET} 0 #000`);

function rgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  const rgb = `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  return alpha >= 1 ? `rgb(${rgb})` : `rgba(${rgb}, ${alpha})`;
}

function px(v) {
  return `${Math.round(v * 100) / 100}px`;
}

/** Outline (sharp): copies at each whole-pixel offset of a disk, no blur. */
export function sharpShadow(color, scale = 1) {
  const r = 2 * scale;
  const reach = Math.ceil(r) + 1;
  const parts = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      if (!dx && !dy) continue;
      const weight = Math.min(1, r + 1 - Math.sqrt(dx * dx + dy * dy));
      if (weight <= 0.1) continue;
      parts.push(`${dx}px ${dy}px 0 ${rgba(color, Math.round(weight * 100) / 100)}`);
    }
  }
  return parts.join(', ');
}

/** Outline (soft): 8 shadows ±2.25 px at 1080p, blurred 2.25 px. */
export function softShadow(color, scale = 1) {
  const o = 2.25 * scale;
  const parts = [];
  for (const dy of [-1, 0, 1]) {
    for (const dx of [-1, 0, 1]) {
      if (!dx && !dy) continue;
      parts.push(`${px(dx * o)} ${px(dy * o)} ${px(o)} ${rgba(color, 1)}`);
    }
  }
  return parts.join(', ');
}

function boldShadow(offset, negative = `-${offset}`) {
  const ink = 'rgba(0, 0, 0, 0.92)';
  const offsets = [negative, '0', offset];
  const parts = [];
  for (const y of offsets) {
    for (const x of offsets) {
      if (x === '0' && y === '0') continue;
      parts.push(`${x} ${y} 0 ${ink}`);
    }
  }
  return parts.join(', ');
}

/** Subtitle Opacity: 95% to 5% in 5% steps (100% adds nothing). */
export const OPACITIES = {};
for (let pct = 95; pct >= 5; pct -= 5) OPACITIES[`p${pct}`] = pct / 100;

export function subtitleLookCss() {
  const lines = [];
  for (const [key, hex] of Object.entries(TEXT_COLORS)) {
    lines.push(`html.foxtended-subs-color-${key} ${SEGMENT} { color: ${hex} !important; }`);
  }
  for (const [style, shadow, color] of [
    ['soft', softShadow, '#222222'],
    ['sharp', sharpShadow, '#000000']
  ]) {
    const cls = `foxtended-subs-edge-${style}`;
    lines.push(`html.${cls} ${SEGMENT} { text-shadow: ${shadow(color)} !important; }`);
    lines.push(`html.foxtended-vp-720.${cls} ${SEGMENT} { text-shadow: ${shadow(color, SCALE_720)} !important; }`);
  }
  const bold = supportsBoldOffset ? boldShadow(BOLD_OFFSET, BOLD_NEGATIVE_OFFSET) : boldShadow(BOLD_EM);
  lines.push(`html.foxtended-subs-edge-bold ${SEGMENT} { text-shadow: ${bold} !important; }`);
  for (const [key, value] of Object.entries(BACKGROUNDS)) {
    lines.push(`html.foxtended-subs-bg-${key} ${SEGMENT} { background-color: ${value} !important; }`);
  }
  lines.push(`html.foxtended-subs-bg-none ${WINDOW} { background-color: transparent !important; }`);
  for (const [key, value] of Object.entries(OPACITIES)) {
    lines.push(`html.foxtended-subs-opacity-${key} ${SEGMENT} { opacity: ${value} !important; }`);
  }
  return lines.join('\n');
}

// A stored value is used as a key only when it is one of the map's own: an
// edited or foreign record (an object, say) would otherwise throw here, at
// module load, and stop the modules imported after this one.
const isModeKey = (map, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(map, key);

/** The <html> classes for the configured overrides. */
export function subtitleLookClasses(settings) {
  const s = settings || {};
  const out = [];
  if (isModeKey(TEXT_COLORS, s.textColor)) out.push(`foxtended-subs-color-${s.textColor}`);
  if (OUTLINE_STYLES.includes(s.outline)) out.push(`foxtended-subs-edge-${s.outline}`);
  if (isModeKey(BACKGROUNDS, s.background)) out.push(`foxtended-subs-bg-${s.background}`);
  if (isModeKey(OPACITIES, s.opacity)) out.push(`foxtended-subs-opacity-${s.opacity}`);
  return out;
}

/** Every class subtitleLookClasses can give. */
export function allSubtitleLookClasses() {
  const out = [];
  for (const key of Object.keys(TEXT_COLORS)) out.push(`foxtended-subs-color-${key}`);
  for (const style of OUTLINE_STYLES) out.push(`foxtended-subs-edge-${style}`);
  for (const key of Object.keys(BACKGROUNDS)) out.push(`foxtended-subs-bg-${key}`);
  for (const key of Object.keys(OPACITIES)) out.push(`foxtended-subs-opacity-${key}`);
  return out;
}

function injectStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = subtitleLookCss();
  (document.head || document.documentElement).appendChild(style);
}

function syncSubtitleViewport() {
  const height = window.innerHeight;
  document.documentElement.classList.toggle('foxtended-vp-720', height > 0 && height <= 800);
}

function applySubtitleLook() {
  const root = document.documentElement;
  if (!root || !root.classList) return;
  const wanted = subtitleLookClasses({
    textColor: configRead('subtitleTextColor'),
    outline: configRead('subtitleOutline'),
    background: configRead('subtitleBackground'),
    opacity: configRead('subtitleOpacity')
  });
  if (wanted.length > 0) injectStyle();
  for (const cls of allSubtitleLookClasses()) {
    if (wanted.indexOf(cls) === -1) root.classList.remove(cls);
  }
  for (const cls of wanted) root.classList.add(cls);
}

if (typeof window !== 'undefined') {
  syncSubtitleViewport();
  applySubtitleLook();
  window.addEventListener('resize', syncSubtitleViewport);
  for (const key of ['subtitleTextColor', 'subtitleOutline', 'subtitleBackground', 'subtitleOpacity']) {
    configAddChangeListener(key, applySubtitleLook);
  }
}
