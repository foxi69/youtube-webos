import { configRead, segmentTypes } from './config.js';
import './sponsorblock-labels.css';

/**
 * Two small SponsorBlock readouts in YouTube's own page: the Full Video Label,
 * a coloured pill before the title when the whole video is a sponsorship, a
 * self-promotion or the like, and the duration without what will be skipped, in
 * brackets after the duration under the seek bar.
 *
 * This module never touches the DOM, as YouTube's renderer deletes nodes it did
 * not make. It writes one stylesheet that gives YouTube's own elements a
 * ::before and an ::after with `content`; sponsorblock-labels.css styles them
 * and sets none. The browser applies it whenever a matching element appears.
 *
 * The label's colour is in the rule itself: custom properties need Chrome 49.
 */

const DEBUG = false;

/**
 * Where each readout goes. The label only on the watch page's own titles, as
 * others use the same idomkey; the time on the duration span, as its time-label
 * parent would put it at the far edge of the seek bar.
 */
const BADGE_SELECTOR =
  'ytlr-watch-metadata [idomkey="title-text"]::before,' +
  'ytlr-video-title-tray [idomkey="title-text"]::before';

const TIME_SELECTOR = '[idomkey="time-label"] [idomkey="duration"]::after';

/**
 * Categories that can carry a full-video label but are not in segmentTypes,
 * which would give them a colour picker and a skip mode: exclusive_access is
 * never skipped.
 */
const EXTRA_FULL_CATEGORIES = {
  exclusive_access: { color: '#008a5c' }
};

const FULL_LABELS = {
  sponsor: 'Sponsor',
  selfpromo: 'Self Promo',
  exclusive_access: 'Exclusive Access'
};

/** Category -> its skip-mode config key. Mirrors CONFIG_MAPPING in sponsorblock.js. */
const SEGMENT_MODE_KEYS = {
  sponsor: 'sbMode_sponsor',
  intro: 'sbMode_intro',
  outro: 'sbMode_outro',
  interaction: 'sbMode_interaction',
  selfpromo: 'sbMode_selfpromo',
  musicofftopic: 'sbMode_musicofftopic',
  preview: 'sbMode_preview',
  filler: 'sbMode_filler',
  hook: 'sbMode_hook'
};

function debugLog(...args) {
  if (DEBUG) console.info('[SB-Labels]', ...args);
}

/* --------------------------------------------------------------- helpers --- */

/** mm:ss, or h:mm:ss past an hour. */
export function formatTime(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => (n < 10 ? `0${n}` : `${n}`);
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** A quoted CSS string. Everything here is generated, but it lands in a stylesheet. */
export function cssString(value) {
  const escaped = String(value)
    .replace(/[\\"]/g, '\\$&')
    .replace(/[\n\r]/g, ' ');
  return `"${escaped}"`;
}

/** #rgb / #rrggbb only. Anything else is refused rather than written into CSS. */
export function safeColor(value, fallback) {
  const str = String(value).trim();
  return /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(str) ? str : fallback;
}

/**
 * Black or white, whichever has more contrast on the background `hex`, as
 * segment colours are the viewer's to choose. By the relative luminance, as
 * WCAG counts it: black has the higher ratio above 0.179.
 */
export function contrastColor(hex) {
  const m = /^#?([\da-f]{6})$/i.exec(String(hex).trim());
  if (!m) return '#fff';
  const n = parseInt(m[1], 16);
  const light = (channel) => {
    const v = (channel & 255) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * light(n >> 16) + 0.7152 * light(n >> 8) + 0.0722 * light(n) > 0.179 ? '#000' : '#fff';
}

export function categoryColor(category) {
  // Only segmentTypes have a colour key, and configRead() throws on any other.
  // Own keys only: an inherited name ("constructor") has none either.
  const own = (map) => Object.prototype.hasOwnProperty.call(map, category);
  if (own(segmentTypes)) {
    const configured = configRead(`${category}Color`);
    if (configured) return safeColor(configured, '#00d400');
    return safeColor(segmentTypes[category].color, '#00d400');
  }
  if (own(EXTRA_FULL_CATEGORIES)) return EXTRA_FULL_CATEGORIES[category].color;
  return '#00d400';
}

/**
 * Ignore Segments Shorter Than: whether [start, end] is shorter than `min`
 * seconds (0: off), with a millisecond to spare for rounding (8.2 - 3.2 is
 * 4.999999999999999).
 */
export function shorterThan(start, end, min) {
  return min > 0 && end - start < min - 0.001;
}

/** A segment the API returned as a whole-video label. */
export function isFullVideoSegment(segment) {
  return !!segment && segment.actionType === 'full';
}

/**
 * Total seconds removed by skipping, with overlaps counted once: SponsorBlock
 * often returns several segments for one stretch. Every category not switched
 * off counts, Show in Seek Bar too; a disabled one plays in full.
 */
export function skippableSeconds(segments, duration) {
  if (!segments || segments.length === 0) return 0;

  const ranges = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg || !seg.segment) continue;

    // Only what takes playback time away: not a muted segment, a highlight, a
    // chapter or a full-video label.
    if (seg.actionType && seg.actionType !== 'skip') continue;
    if (seg.category === 'poi_highlight' || seg.category === 'chapter') continue;

    const modeKey = SEGMENT_MODE_KEYS[seg.category];
    if (modeKey && configRead(modeKey) === 'disable') continue;

    let start = Number(seg.segment[0]);
    let end = Number(seg.segment[1]);
    if (isNaN(start) || isNaN(end) || end <= start) continue;
    // Ignore Segments Shorter Than: these play in full.
    if (shorterThan(start, end, Number(configRead('sbMinSegmentLength')) || 0)) continue;

    if (duration > 0) {
      start = Math.max(0, Math.min(start, duration));
      end = Math.max(0, Math.min(end, duration));
      if (end <= start) continue;
    }
    ranges.push([start, end]);
  }

  if (ranges.length === 0) return 0;
  ranges.sort((a, b) => a[0] - b[0]);

  let total = 0;
  let curStart = ranges[0][0];
  let curEnd = ranges[0][1];
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i][0] <= curEnd) {
      if (ranges[i][1] > curEnd) curEnd = ranges[i][1];
    } else {
      total += curEnd - curStart;
      curStart = ranges[i][0];
      curEnd = ranges[i][1];
    }
  }
  return total + (curEnd - curStart);
}

/** Which label shows when a video has several: the strongest claim first. */
const FULL_PRIORITY = ['sponsor', 'selfpromo', 'exclusive_access'];

export function pickFullLabel(segments) {
  if (!segments || segments.length === 0) return null;

  const present = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!isFullVideoSegment(seg)) continue;

    // Not a category the viewer switched off.
    const modeKey = SEGMENT_MODE_KEYS[seg.category];
    if (modeKey && configRead(modeKey) === 'disable') continue;

    present.push(seg.category);
  }
  if (present.length === 0) return null;

  for (let i = 0; i < FULL_PRIORITY.length; i++) {
    if (present.indexOf(FULL_PRIORITY[i]) !== -1) return FULL_PRIORITY[i];
  }
  return present[0];
}

/* ------------------------------------------------------------ the sheet --- */

/** The rules for the current state; '' when there is nothing to show. */
// noSkips: nothing is skipped on this video (Never Skip on These Channels), so
// no time is taken off.
export function buildCss(segments, duration, noSkips = false) {
  let css = '';

  if (configRead('sbFullVideoLabel')) {
    const category = pickFullLabel(segments);
    if (category) {
      const background = categoryColor(category);
      const foreground = contrastColor(background);
      const label = FULL_LABELS[category] || category;
      css += `${BADGE_SELECTOR}{content:${cssString(label)};` +
        `background-color:${background};color:${foreground};}`;
    }
  }

  if (configRead('sbShowTimeWithSkips') && !noSkips && duration > 0 && isFinite(duration)) {
    const skipped = skippableSeconds(segments, duration);
    // Less than a second: the figure would only repeat the duration beside it.
    if (skipped >= 1) {
      const remaining = formatTime(Math.max(0, duration - skipped));
      css += `${TIME_SELECTOR}{content:${cssString(`(${remaining})`)};}`;
    }
  }

  return css;
}

class SponsorBlockLabels {
  constructor() {
    this.styleEl = null;
    this.css = '';
  }

  write(css) {
    if (css === this.css && this.styleEl && this.styleEl.isConnected) return;
    this.css = css;

    if (!css) {
      if (this.styleEl) this.styleEl.textContent = '';
      return;
    }

    if (!this.styleEl || !this.styleEl.isConnected) {
      this.styleEl = document.createElement('style');
      this.styleEl.id = 'sb-labels';
      (document.head || document.documentElement).appendChild(this.styleEl);
    }
    this.styleEl.textContent = css;
    debugLog('wrote', css);
  }

  /**
   * Writes both readouts anew: after the fetch, on durationchange, and when a
   * SponsorBlock setting changes.
   */
  update(segments, duration, { noSkips = false } = {}) {
    this.write(buildCss(segments, duration, noSkips));
  }

  clear() {
    this.write('');
  }
}

export default new SponsorBlockLabels();
