import { configRead, configAddChangeListener } from './config.js';

/**
 * Remove Black Text Boxes (UI Tweaks, on by default).
 *
 * When YouTube's server sends the TV `force_memory_saving_mode`
 * (window.environment.flags), YouTube puts `app-quality-root` on <body>, and its
 * stylesheet draws black boxes behind the player's title, channel line and
 * timestamps. This takes the class off, and again each time YouTube rewrites
 * body.className. Only the look changes; turned off, the class goes back if YouTube
 * had put it there.
 *
 * Without the class YouTube's near-black layer would lie over a playlist page's
 * background: <html> gets STRIPPED_CLASS meanwhile, and yt-fixes.css takes that
 * layer off.
 *
 * From NicholasBly/youtube-webos#215; webosbrew's ui.js did the same before
 * (applyUIFixes, after TizenTube).
 */

const QUALITY_CLASS = 'app-quality-root';
const CONFIG_KEY = 'removeLowMemoryStyle';
const STRIPPED_CLASS = 'foxtended-quality-stripped';
// How long to wait for <body> at most: 300 x 100 ms.
const BODY_WAIT_MS = 100;
const BODY_WAIT_TRIES = 300;

let observer = null;
let waitTimer = null;
// Whether YouTube had put the class there, so that turning the setting off
// gives it back.
let stripped = false;

/** Takes the class off <body> if YouTube has put it there. */
function strip() {
  const body = document.body;
  if (!body || !body.classList.contains(QUALITY_CLASS)) return;
  body.classList.remove(QUALITY_CLASS);
  document.documentElement.classList.add(STRIPPED_CLASS);
  stripped = true;
}

/** Strips the class and watches <body> for it; false while there is no <body> yet. */
function start() {
  if (!document.body) return false;
  if (observer) return true;
  strip();
  observer = new MutationObserver(strip);
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  return true;
}

function stopWaiting() {
  if (!waitTimer) return;
  clearInterval(waitTimer);
  waitTimer = null;
}

/** Stops watching and gives YouTube its class back if it had it. */
function stop() {
  stopWaiting();
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (stripped && document.body) document.body.classList.add(QUALITY_CLASS);
  document.documentElement.classList.remove(STRIPPED_CLASS);
  stripped = false;
}

/** Follows the setting: on starts the watch (waiting for <body> if needed), off stops it. */
function sync() {
  if (!configRead(CONFIG_KEY)) {
    stop();
    return;
  }
  if (start() || waitTimer) return;
  let tries = 0;
  waitTimer = setInterval(() => {
    if (start() || ++tries >= BODY_WAIT_TRIES) stopWaiting();
  }, BODY_WAIT_MS);
}

sync();
configAddChangeListener(CONFIG_KEY, sync);
