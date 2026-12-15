import { configRead, configAddChangeListener } from './config.js';

/**
 * YouTube's own player switches (tectonicConfig.featureSwitches) that its
 * server leaves off for LG TVs, each turned on by a setting here.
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
 * YouTube reads a switch each time it lays out the player, so the live
 * config is patched; the accessor keeps it so when YouTube replaces it.
 */
const SWITCHES = [
  ['continuePreviews', 'supportsPlayerResizeAnimation'],
  ['shrinkVideoBesideMenus', 'isSqueezebackCapable']
];

let current = window.tectonicConfig;
// What YouTube had, by switch, to give it back when the setting goes off.
let originals = {};

function apply() {
  const config = current;
  if (!config || typeof config !== 'object') return;
  if (!config.featureSwitches || typeof config.featureSwitches !== 'object') config.featureSwitches = {};
  const switches = config.featureSwitches;
  for (const [setting, name] of SWITCHES) {
    if (configRead(setting)) {
      if (!originals[name]) originals[name] = { had: name in switches, value: switches[name] };
      switches[name] = true;
    } else if (originals[name]) {
      if (originals[name].had) switches[name] = originals[name].value;
      else delete switches[name];
      delete originals[name];
    }
  }
}

apply();
try {
  Object.defineProperty(window, 'tectonicConfig', {
    configurable: true,
    enumerable: true,
    get: () => current,
    set: (value) => {
      // The same object given back still holds the patched switches: what
      // YouTube had is kept, or turning a setting off would leave it on.
      if (value !== current) {
        current = value;
        originals = {};
      }
      apply();
    }
  });
} catch (err) {
  console.warn('[PlayerSwitches] tectonicConfig cannot be watched:', err);
}
for (const [setting] of SWITCHES) configAddChangeListener(setting, apply);
