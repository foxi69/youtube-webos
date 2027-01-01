/**
 * Keeps the TV's Chromecast service asleep by blocking YouTube's request to
 * wake it, except after a cast launch or with the setting off.
 */

import { configRead } from './config';
import { FetchRegistry } from './hooks/fetch';

// `dialLaunch`/`pairingCode` mark a DIAL launch, `cc2` a Cast Connect one.
const CAST_LAUNCH_PARAMS = ['dialLaunch', 'pairingCode', 'cc2'];

export function hasCastParams(query: string) {
  try {
    const params = new URLSearchParams(query);
    return CAST_LAUNCH_PARAMS.some((key) => params.has(key));
  } catch {
    return false;
  }
}

function isCastLaunch(params: any) {
  const { target, contentTarget = target } = params ?? {};
  if (typeof contentTarget !== 'string') return false;

  const queryStart = contentTarget.indexOf('?');

  return hasCastParams(
    queryStart === -1 ? contentTarget : contentTarget.slice(queryStart + 1)
  );
}

export function initBlockWebOSCast() {
  // Printed here, not at the top level of the bundle: for a console line newer
  // engines parse the function around it once more, and there that is the whole
  // bundle.
  console.info('[Main] Enabling webOS Google Cast Block');
  console.info('[Block WebOS Cast] Initialized');

  // handleLaunch() folds the launch params into the YouTube URL.
  let castLaunch = hasCastParams(window.location.search);

  document.addEventListener(
    'webOSRelaunch',
    (evt: any) => {
      if (isCastLaunch(evt.detail)) castLaunch = true;
    },
    true
  );

  FetchRegistry.getInstance().addEventListener('request', (evt) => {
    const { url } = evt.detail;
    if (url.pathname !== '/wake_cast_core') return;
    if (castLaunch || !configRead('blockWebosCast')) return;
    evt.preventDefault();
  });
}
