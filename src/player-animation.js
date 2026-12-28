import { configRead, configAddChangeListener } from './config.js';

/**
 * YouTube's own switches (tectonicConfig.featureSwitches) that its server
 * leaves off for LG TVs: two for the player, each turned on by a setting here,
 * and one for its answers.
 *
 * Open Playing Previews Without Reloading, second half: the player resize
 * animation (supportsPlayerResizeAnimation). With it on, a preview that OK
 * hands over grows from the tile to full screen, and on a webOS 25 TV OK
 * handed the preview over far more often: 10 of 17 tries against 2 of 9 with
 * the flag cleared alone (adblock.js, fixPreviewCommands). (From Zucchiniii's
 * fork, player-animation.ts, fork watch #139.)
 *
 * Shrink the Video Beside Menus: "squeezeback" (isSqueezebackCapable). YouTube
 * then plays the video small beside an open side menu, as it does on some
 * other TVs and consoles, and full screen again once it closes.
 *
 * Always on: answers without line breaks and indents
 * (disablePrettyPrintInnertubeResponses), which YouTube's server sends
 * otherwise. The watch page's is 311,000 characters then, not 787,000, and
 * each is read more than once here (the parse, the passes of adblock.js).
 *
 * YouTube reads a switch each time it lays out the player or asks for
 * something, so the live config is patched. The accessors keep it so when
 * YouTube replaces it, or only the switches in it: its own start, which may
 * come after this, and its server's settings a little later each write a new
 * object there, a copy of the old one with their values over it.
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
