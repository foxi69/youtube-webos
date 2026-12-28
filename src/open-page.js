import { ResolveCommandRegistry } from './app_api/index';
import { showNotification } from './notifications.js';
import { isSearchOverVideo } from './search-over-video.js';
import { isGuestMode, isShortsPage, isWatchPage } from './utils.js';

/**
 * The actions that open a page: Subscriptions, History, Watch later. YouTube
 * keeps the video such a page is opened over, paused where it was, but its Back
 * goes to the left menu and then to Home, where the video ends. From a page
 * opened here Back is YouTube's own command for a page back, and the video goes
 * on (youtube.com/tv, 2026-12-28).
 */
const PAGES = {
  open_subscriptions: { browseId: 'FEsubscriptions' },
  open_history: { browseId: 'FEhistory' },
  // YouTube's own name for it: the page of the library with this in the address.
  open_watch_later: { browseId: 'FEmy_youtube', params: 'cAc%3D' }
};
// A guest has no history: YouTube refuses the page, and asked again it goes to
// its account picker. The library offers to sign in, as the other two do.
const GUEST_HISTORY = { browseId: 'FElibrary' };

// The pages opened here since the video below them; none once that is left.
let overVideo = [];
const pageOf = (hash) => (/^#\/browse\?(?:.*&)?c=([\w-]+)/.exec(hash) || [])[1];

window.addEventListener('hashchange', () => {
  const page = pageOf(location.hash);
  // A channel or a list opened from such a page leads back to it.
  if (!page || (overVideo.indexOf(page) === -1 && !/^(?:UC|VL)/.test(page))) overVideo = [];
});

export function openPage(action) {
  const page = isGuestMode() && action === 'open_history' ? GUEST_HISTORY : PAGES[action];
  ResolveCommandRegistry.getInstance().then((registry) => {
    if (isWatchPage() || isShortsPage() || isSearchOverVideo() || overVideo.length) overVideo.push(page.browseId);
    registry.dispatchCommand({ browseEndpoint: page });
  }).catch((err) => {
    console.warn('[OpenPage] Could not open the page:', err);
    showNotification('The page cannot be opened');
  });
}

/** Back on a page opened here over a video: to the video. False: the key is YouTube's. */
export function backToVideo() {
  const focused = document.activeElement;
  // With a menu of YouTube's on top Back closes that.
  if (overVideo.indexOf(pageOf(location.hash)) === -1 || !focused || !focused.closest('ytlr-surface-page, ytlr-guide-response')) return false;
  ResolveCommandRegistry.getInstance()
    .then((registry) => registry.dispatchCommand({ signalAction: { signal: 'HISTORY_BACK' } }))
    .catch((err) => console.warn('[OpenPage] Could not go back to the video:', err));
  return true;
}
