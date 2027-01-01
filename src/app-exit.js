/**
 * On webOS 26 YouTube's page brings a Cast script that puts its own
 * window.close in place: a message to a Cast runtime, which this app is not
 * in. So Back on "Who's watching?" and YouTube's exit 20 minutes into a pause
 * did nothing (2026-12-22). The browser's own close still closes the app; a
 * frame has it, also when the script was there first.
 */
const isCasts = (fn) => String(fn).indexOf('windowCloser') !== -1;

function closeApp() {
  const frame = document.createElement('iframe');
  document.documentElement.appendChild(frame);
  frame.contentWindow.close.call(window);
}

let current;
const take = (fn) => { current = isCasts(fn) ? closeApp : fn; };
take(window.close);

// The script comes with the page or later: whatever is put there passes through take().
try {
  Object.defineProperty(window, 'close', { configurable: true, enumerable: true, get: () => current, set: take });
} catch (err) {
  console.warn('[AppExit] window.close stays YouTube\'s:', err);
}
