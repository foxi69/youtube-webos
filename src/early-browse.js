import { filterParsedResponse } from './adblock.js';
import { ResolveCommandRegistry } from './app_api/index';

/**
 * The first home screen, filtered too (aktiwers' fix, webosbrew/youtube-webos
 * PR #488).
 *
 * YouTube's /tv page fetches the first home screen itself, from an inline
 * script that runs before webOS injects the userScript:
 * `window.pendingEarlyBrowse` is set about 0.5 s after the page starts and
 * resolves about 2.5 s in, parsed with the native JSON.parse. The userScript
 * comes about 3 s in, so the JSON.parse hook in adblock.js never sees that
 * response: its ad tiles ("Sponsored") lead the first shelf, Shorts and the
 * other feed filters are not applied, and its thumbnails stay low-res. The app
 * takes the response about 4 s in, so there is time to filter it in place,
 * with everything the hook does.
 *
 * Only a fresh start fetches it: a preloaded launch skips it, which is why the
 * ads came back only sometimes.
 *
 * Choosing another account loads the page again, from the cache: the app has
 * then taken the response and drawn it (1.1 s) before the userScript comes
 * (1.5 s, webOS 26, 2026-12-18). Home is asked for once more: SOFT_RELOAD_PAGE
 * sends a new browse request, whose answer goes through the hook (seen at 11 of
 * 11 switches on that TV, one of them with ads in the answer and none on Home).
 */
const pending = window.pendingEarlyBrowse;
if (pending && typeof pending.then === 'function') {
  pending.then(
    (early) => {
      if (early && filterParsedResponse(early.response)) console.info('[EarlyBrowse] Filtered the first home screen');
    },
    // The page handles its own failure.
    () => { }
  );
} else if (homeCameFirst()) {
  askAgain();
}

/** Whether a browse response was there before this script (only finished requests are listed). */
function homeCameFirst() {
  const { performance } = window;
  return !!(performance && performance.getEntriesByType) &&
    performance.getEntriesByType('resource').some((entry) => entry.name.indexOf('/youtubei/v1/browse') !== -1);
}

function askAgain() {
  ResolveCommandRegistry.getInstance().then((registry) => {
    const observer = new MutationObserver(check);
    function check() {
      const { className } = document.body;
      if (className.indexOf('WEB_PAGE_TYPE_') === -1) return; // no page is drawn yet
      observer.disconnect();
      // From another page YouTube asks for Home itself, and the hook is there by then.
      if (className.indexOf('WEB_PAGE_TYPE_BROWSE') === -1) return;
      console.info('[EarlyBrowse] Home was drawn before the filters: asking for it again');
      registry.dispatchCommand({ signalAction: { signal: 'SOFT_RELOAD_PAGE' } });
    }
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    check();
  }).catch((err) => console.warn('[EarlyBrowse] Home stays unfiltered:', err));
}
