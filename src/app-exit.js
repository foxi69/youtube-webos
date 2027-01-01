/**
 * Makes window.close close the app again on webOS 26, where a Cast script in
 * YouTube's page replaces it with a message to a Cast runtime this app is not
 * in (Back on "Who's watching?", YouTube's exit after a long pause). The
 * browser's own close is taken from a new frame, which has it even when the
 * script came first.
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
