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
window.addEventListener('ytaf-page-update', (evt) => {
  if (!evt.detail.isShorts || !configRead('enableAdBlock') || !configRead('removeGlobalShorts')) return;
  ResolveCommandRegistry.getInstance().then((registry) => {
    registry.dispatchCommand({ signalAction: { signal: 'HISTORY_BACK' } });
    showNotification('Short closed: Shorts are hidden in the settings');
  }, (err) => console.warn('[Shorts] the Short stays open:', err));
});
