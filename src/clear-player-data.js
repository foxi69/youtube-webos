/**
 * Clear YouTube's Player Data (About tab): what YouTube keeps on the TV about
 * its player and the device, for the periods when a TV gets only low
 * resolutions or buffers until the app is reinstalled (NicholasBly#138,
 * discussion 220). A reinstall clears all of it, the settings included; this
 * keeps every setting of this app and the signed-in accounts.
 *
 * The press only marks it and reloads: YouTube may write its bandwidth
 * estimate back as the page unloads. The keys go at the next start, here,
 * before YouTube's own scripts read them (imported early in userScript.js).
 * Cookies set by YouTube's servers (HttpOnly) and its IndexedDB databases are
 * left: a page cannot clear the first, and webOS 3 cannot list the second.
 */
const PENDING_KEY = 'foxtended-clear-player-data';

export const PLAYER_DATA_KEYS = [
  // The player's bandwidth estimate: a low one starts videos at a low quality.
  'yt-player-bandwidth',
  // A quality cap the player sets for itself after dropped frames.
  'yt-player-performance-cap-active-set',
  // The video server (CDN host) the player picked.
  'yt-player-bandaid-host',
  'yt-player-quality',
  // What YouTube recognises the TV by.
  'yt.leanback.default::sandboxed-visitor-id',
  'yt.leanback.default::last-ip-validation-result',
  'yt.leanback.default::client-last-user-agent'
];

function clearPending() {
  try {
    if (window.localStorage.getItem(PENDING_KEY) === null) return;
    for (const key of PLAYER_DATA_KEYS) window.localStorage.removeItem(key);
    window.localStorage.removeItem(PENDING_KEY);
    console.info('[ClearPlayerData] YouTube\'s player data cleared');
  } catch (error) {
    console.error('[ClearPlayerData] Failed:', error);
  }
}

/** Marks the data to clear and reloads the app; the keys go as it starts again. False if it could not be marked. */
export function clearPlayerData() {
  try {
    window.localStorage.setItem(PENDING_KEY, '1');
  } catch (error) {
    console.error('[ClearPlayerData] Could not mark the data:', error);
    return false;
  }
  window.location.reload();
  return true;
}

clearPending();
