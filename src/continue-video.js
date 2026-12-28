import { ResolveCommandRegistry } from './app_api/index';
import { readAccountProfile } from './config.js';
import { showNotification } from './notifications.js';
import { isSearchOverVideo } from './search-over-video.js';
import { getVideo, isLiveStream, openVideoId, playerVideoId, SELECTORS } from './utils.js';

/**
 * Continue the last video: the one left last before its end, from where it was
 * left, also after a restart of the app. While a video is open it is the one
 * before, so two are kept. The place is only remembered while a video plays; it
 * is stored as the video is left, and as the app goes to the background or
 * closes (webOS does not always tell of the latter).
 */
const STORE_KEY = 'foxtended-last-videos';
// Left this close to its end a video counts as seen (a short one in its last quarter).
const END_S = 10;

// The videos left, newest first, of the account in use at the time (undefined: none read yet).
let account;
let videos = [];
let stored = '[]';
// The video on the watch page, as it last told its place.
let open = null;

const isWhole = (v) => !!v && /^[\w-]{11}$/.test(v.id) && (v.live === true || typeof v.at === 'number');

/** Another account's videos are not offered. */
function readFor(profile) {
  if (profile === account) return;
  account = profile;
  videos = [];
  try {
    const record = JSON.parse(window.localStorage.getItem(STORE_KEY));
    if (record.account === profile) videos = record.videos.filter(isWhole);
  } catch { /* none yet, a broken one, or no storage */ }
  stored = JSON.stringify(videos);
}

/** The open video goes to the front with its place, or out once it is seen to its end. */
function note() {
  if (!open) return;
  readFor(open.account);
  const { id, at, length, live, list } = open;
  videos = videos.filter((v) => v.id !== id);
  if (live) videos.unshift({ id, live, list });
  else if (length - at > Math.min(END_S, length / 4)) videos.unshift({ id, at: Math.floor(at), list });
  videos = videos.slice(0, 2);
}

function store() {
  note();
  const now = JSON.stringify(videos);
  if (now === stored) return;
  stored = now;
  try { window.localStorage.setItem(STORE_KEY, JSON.stringify({ account, videos })); } catch { /* kept until the app closes */ }
}

// Capture: media events do not bubble.
document.addEventListener('timeupdate', ({ target: video }) => {
  // Unloading a video sets its time to 0, which is told too.
  if (!video.currentTime || video !== getVideo()) return;
  if (!open) {
    // Not a Short, nor a preview on another page. The player can still name the video before.
    const id = openVideoId();
    if (!id || playerVideoId() !== id) return;
    const list = /[?&]list=([\w-]+)/.exec(location.hash);
    open = {
      id,
      account: readAccountProfile(),
      live: isLiveStream(document.getElementById(SELECTORS.PLAYER_ID), video) === true,
      list: list ? list[1] : undefined
    };
  }
  open.at = video.currentTime;
  open.length = video.duration;
}, true);
document.addEventListener('emptied', ({ target }) => {
  if (target !== getVideo()) return;
  note();
  open = null;
}, true);
window.addEventListener('hashchange', store);
window.addEventListener('pagehide', store);
document.addEventListener('visibilitychange', store);

export function continueVideo() {
  readFor(readAccountProfile());
  const id = isSearchOverVideo() ? playerVideoId() : openVideoId();
  const last = videos.find((v) => v.id !== id);
  if (!last) {
    showNotification('No video to continue');
    return;
  }
  const watchEndpoint = { videoId: last.id };
  if (last.list) watchEndpoint.playlistId = last.list;
  // A live stream has no place kept: it opens live.
  if (!last.live) watchEndpoint.startTimeSeconds = last.at;
  ResolveCommandRegistry.getInstance().then((registry) => registry.dispatchCommand({ watchEndpoint })).catch((err) => {
    console.warn('[ContinueVideo] Could not open the video:', err);
    showNotification('The video cannot be opened');
  });
}

/** With the settings' Reset. */
export function forgetVideos() {
  videos = [];
  stored = '[]';
  try { window.localStorage.removeItem(STORE_KEY); } catch { /* no storage */ }
}
