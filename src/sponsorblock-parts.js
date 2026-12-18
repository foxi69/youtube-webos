/**
 * The marked parts of the video that is open, for the settings screen's list
 * (SponsorBlock > Parts in this video).
 */
import { configGetDesc, segmentTypes } from './config.js';
import { categoryColor, formatTime } from './sponsorblock-labels.js';

let parts = [];
const listeners = [];

/** Calls `fn` whenever the parts change. */
export function onMarkedParts(fn) {
  listeners.push(fn);
}

export function setMarkedParts(segments) {
  parts = segments.slice().sort((a, b) => a.segment[0] - b.segment[0]);
  // A listener that fails must not stop SponsorBlock's own start, stop or redraw.
  listeners.forEach((fn) => {
    try { fn(); } catch (e) { console.warn('[SponsorBlock] Parts list:', e); }
  });
}

function partName(category) {
  if (category === 'poi_highlight') return configGetDesc('sbMode_highlight');
  return Object.prototype.hasOwnProperty.call(segmentTypes, category) ? configGetDesc('sbMode_' + category)
    : category.charAt(0).toUpperCase() + category.slice(1);
}

/** The parts in order: [{ name, time, colour }]. A highlight is one moment, not a stretch. */
export function markedParts() {
  return parts.map(({ category, segment }) => ({
    name: partName(category),
    time: formatTime(segment[0]) + (category === 'poi_highlight' ? '' : ' to ' + formatTime(segment[1])),
    colour: categoryColor(category)
  }));
}
