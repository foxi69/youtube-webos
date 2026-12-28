import { extractLaunchParams, handleLaunch } from './launch.js';
import { whenOnline } from './wait-for-network.js';

function main() {
  let params = extractLaunchParams();
  // A relaunch while waiting for the network (a deep link, a voice search) wins. A plain one (the app icon) asks for
  // nothing: what the app was started with stays.
  document.addEventListener('webOSRelaunch', (evt) => {
    const detail = evt.detail;
    if (detail && typeof detail === 'object' && (detail.target || detail.contentTarget)) params = detail;
  }, true);
  whenOnline(() => handleLaunch(params));
}

main();
