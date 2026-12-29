import { extractLaunchParams, handleLaunch } from './launch.js';
import { whenOnline } from './wait-for-network.js';

function main() {
  let params = extractLaunchParams();
  // A relaunch with a target (a deep link, a voice search) wins while the app waits for the network; a plain
  // one (the app icon) changes nothing.
  document.addEventListener('webOSRelaunch', (evt) => {
    const detail = evt.detail;
    if (detail && typeof detail === 'object' && (detail.target || detail.contentTarget)) params = detail;
  }, true);
  whenOnline(() => handleLaunch(params));
}

main();
