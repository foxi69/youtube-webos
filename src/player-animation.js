import { configRead, configAddChangeListener } from './config.js';

/**
 * YouTube's own switches (tectonicConfig.featureSwitches) that its server
 * leaves off for LG TVs:
 *
 * - supportsPlayerResizeAnimation (Open Playing Previews Without Reloading): a
 *   preview that OK hands over grows from the tile to full screen, and is
 *   handed over more often. From Zucchiniii's fork (player-animation.ts).
 * - isSqueezebackCapable (Shrink the Video Beside Menus): the video plays small
 *   beside an open side menu.
 * - disablePrettyPrintInnertubeResponses (always on): answers come without line
 *   breaks and indents, so there is less to read.
 *
 * YouTube reads a switch each time it needs it, so the live config is patched,
 * and watched: YouTube's start and its server's settings each write a new
 * object there.
 */
const SWITCHES = [
  ['continuePreviews', 'supportsPlayerResizeAnimation'],
  ['shrinkVideoBesideMenus', 'isSqueezebackCapable'],
  // No setting.
  [null, 'disablePrettyPrintInnertubeResponses']
];

let config;
// YouTube's own values, by switch, to give them back when the setting goes off.
let theirs = {};
const isEnumerable = Object.prototype.propertyIsEnumerable;

function apply() {
  const switches = config && config.featureSwitches;
  if (!switches || typeof switches !== 'object') return;
  try {
    for (const [setting, name] of SWITCHES) {
      // Ours are not enumerable, so YouTube's copies leave them out: a value
      // that is enumerable is its own.
      const own = isEnumerable.call(switches, name);
      if (own) theirs[name] = switches[name];
      if (!setting || configRead(setting)) {
        Object.defineProperty(switches, name, { configurable: true, enumerable: false, writable: true, value: true });
      } else if (!own) {
        delete switches[name];
        if (name in theirs) switches[name] = theirs[name];
      }
    }
  } catch (err) {
    // Not thrown on: it would end YouTube's start, in the middle of its write.
    console.warn('[PlayerSwitches] The switches cannot be set:', err);
  }
}

const objectOf = (value) => (value && typeof value === 'object' ? value : {});

function takeConfig(value) {
  if (value === config) return;
  config = value;
  theirs = {};
  if (!value || typeof value !== 'object') return;
  let switches = objectOf(value.featureSwitches);
  watch(value, 'featureSwitches', () => switches, (next) => {
    switches = objectOf(next);
    apply();
  });
  apply();
}

function watch(object, key, get, set) {
  try {
    Object.defineProperty(object, key, { configurable: true, enumerable: true, get, set });
  } catch (err) {
    console.warn(`[PlayerSwitches] ${key} cannot be watched:`, err);
  }
}

takeConfig(window.tectonicConfig);
watch(window, 'tectonicConfig', () => config, takeConfig);
for (const [setting] of SWITCHES) configAddChangeListener(setting, apply);
