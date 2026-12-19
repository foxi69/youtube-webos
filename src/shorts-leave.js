import { configRead } from './config.js';
import { ResolveCommandRegistry } from './app_api/index';
import { showNotification } from './notifications.js';

/**
 * Shorts, Hidden: a Short that opens all the same (from a list the filter does
 * not know) is left for the page before it. One opened by its address is an
 * ordinary video to YouTube (#/watch) and stays. Idea of
 * webosbrew/youtube-webos#515.
 *
 * YouTube's own back command: history.back() changes the address only, and the
 * Short plays on (youtube.com/tv, 2026-12-18).
 */
const hidden = () => configRead('enableAdBlock') && configRead('removeGlobalShorts');
let visit = 0;

window.addEventListener('foxtended-page-update', (evt) => {
  const mine = ++visit;
  if (!evt.detail.isShorts || !hidden()) return;
  ResolveCommandRegistry.getInstance().then((registry) => {
    // Early after the start YouTube's commands can come late: the Short may be left by then.
    if (mine !== visit || !hidden()) return;
    registry.dispatchCommand({ signalAction: { signal: 'HISTORY_BACK' } });
    showNotification('Short closed: Shorts are hidden in the settings');
  }, (err) => console.warn('[Shorts] the Short stays open:', err));
});
