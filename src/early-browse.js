import { filterParsedResponse } from './adblock.js';
import { ResolveCommandRegistry } from './app_api/index';

/**
 * Filters the first home screen too: YouTube's /tv page fetches it from an
 * inline script (`window.pendingEarlyBrowse`), before the userScript and its
 * JSON.parse hook (adblock.js) are there, so the response is filtered in place
 * here. aktiwers' fix (webosbrew/youtube-webos PR #488).
 *
 * After a switch of account the page comes from the cache and has drawn Home by
 * then: Home is asked for once more (SOFT_RELOAD_PAGE), and that answer goes
 * through the hook.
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
