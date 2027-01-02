import { configRead, hiddenOnSubscriptions } from './config.js';
import { ResolveCommandRegistry } from './app_api/index';
import { browseIdOf, showsHidden } from './feed-filters.js';
import { showNotification } from './notifications.js';
import { isShortsPage } from './utils.js';

/**
 * Shorts, Hidden: a Short that opens all the same (from a list the filter does
 * not know) is left for the page before it. One opened by its address is an
 * ordinary video to YouTube (#/watch) and stays. Idea of
 * webosbrew/youtube-webos#515.
 *
 * YouTube's own back command, as history.back() changes the address only and
 * the Short plays on.
 */
// The page a Short is opened from, noted before it opens: the address of a Short is Home's (#/).
let page = browseIdOf(null);
const notePage = () => { if (!isShortsPage()) page = browseIdOf(null); };
const hidden = () => configRead('enableAdBlock') && !showsHidden() &&
  (page === 'FEsubscriptions' ? hiddenOnSubscriptions('removeGlobalShorts') : configRead('removeGlobalShorts'));
let visit = 0;

window.addEventListener('hashchange', notePage);

window.addEventListener('foxtended-page-update', (evt) => {
  const mine = ++visit;
  notePage(); // from a Short to Home the address stays, and no hashchange comes
  if (!evt.detail.isShorts || !hidden()) return;
  ResolveCommandRegistry.getInstance().then((registry) => {
    // Early after the start YouTube's commands can come late: the Short may be left by then.
    if (mine !== visit || !hidden()) return;
    registry.dispatchCommand({ signalAction: { signal: 'HISTORY_BACK' } });
    showNotification('Short closed: Shorts are hidden in the settings');
  }, (err) => console.warn('[Shorts] the Short stays open:', err));
});
