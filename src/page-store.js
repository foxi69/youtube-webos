/**
 * YouTube keeps every page it loads for 20 minutes and shows it again without
 * asking (webOS 26, 2026-12-22). The app's filters and rewrites work on its
 * answers, so a setting changed meanwhile did nothing on the pages kept: they
 * are dropped when one changes, and the page on screen is loaded again.
 */
import { ResolveCommandRegistry } from './app_api/index';
import { isSearchPage, isShortsPage, isWatchPage } from './utils.js';

/** Drops the pages YouTube keeps, and with `reload` loads the open one again. */
export function dropKeptPages(reload) {
  ResolveCommandRegistry.getInstance().then((registry) => {
    for (const kind of ['clearAllBrowseIds', 'clearAllSearchIds', 'clearAllWatchNextIds']) {
      registry.dispatchCommand({ clearPersistentCacheAction: { [kind]: true } });
    }
    // A video can have opened before YouTube was ready for this: it plays on.
    if (!reload || isWatchPage() || isShortsPage()) return;
    // YouTube's reload does nothing on a search: that is made again.
    const query = isSearchPage() && /[?&]q=([^&]+)/.exec(location.hash);
    registry.dispatchCommand(query ? { searchEndpoint: { query: decodeURIComponent(query[1]) } } : { signalAction: { signal: 'SOFT_RELOAD_PAGE' } });
  }).catch((err) => {
    console.warn('[PageStore] The pages already loaded keep the old settings:', err);
  });
}
