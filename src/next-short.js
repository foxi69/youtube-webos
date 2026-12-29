import { configRead } from './config.js';
import { ResolveCommandRegistry } from './app_api/index';
import { isShortsPage } from './utils.js';
import { leftAloneFor } from './viewer-presses.js';

/**
 * Next Short by itself. YouTube's Shorts page asks an entry of its store (the
 * name is "autonav_for_reels") at the end of each Short whether to go on, and
 * leaves it at that while one of its panels is open or the list is over.
 */
const KEY = 'EhFhdXRvbmF2X2Zvcl9yZWVscyCzAigB';
const switched = (value) => ({ entityKey: KEY, type: 'ENTITY_MUTATION_TYPE_REPLACE', payload: { booleanEntity: { key: KEY, value } } });
// YouTube never asks here whether anybody is watching, and each Short goes into the history.
const ALONE_MS = 60 * 60 * 1000;
let settingsOpen = false;

/** A Short's answer takes the entry out: ours goes in after that. */
export function applyNextShort(data) {
  if (!data.overlay || !data.overlay.reelPlayerOverlayRenderer || settingsOpen || !configRead('nextShortAtEnd') || leftAloneFor() >= ALONE_MS) return;
  const list = data.frameworkUpdates?.entityBatchUpdate?.mutations;
  if (Array.isArray(list)) list.push(switched(true));
}

/** The settings are opened, or closed again: the Short under them repeats meanwhile. */
export function holdNextShort(open) {
  settingsOpen = open;
  if (!isShortsPage() || !configRead('nextShortAtEnd')) return;
  ResolveCommandRegistry.getInstance()
    .then((registry) => registry.dispatchCommand({ entityUpdateCommand: { entityBatchUpdate: { mutations: [switched(!open)] } } }))
    .catch((err) => console.warn('[Shorts] not told whether to go on:', err));
}
