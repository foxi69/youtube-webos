/**
 * Loads the bundle as on webOS 23, in a Chrome 87 environment, for the code that runs only on a modern
 * engine: it must load without an error, and the settings panel must open.
 */
const { createReporter, readBundle, bootPage, trustedKey, settingsOpen } = require('./harness.cjs');

// webOS 23 (the modern code paths) in Chrome 87, webOS 22's engine.
const { win, errors, threw } = bootPage({
  modern: true,
  inner: '\n     <div id="ytlr-player__player-container"><video></video></div>\n   ',
  errorStacks: true,
  webOS: true,
  catchThrow: true
});

const { t, done } = createReporter();

setTimeout(() => {
  t('the bundle loads without throwing on a newer TV', !threw,
    threw && (threw.message + ' | ' + (threw.stack || '').split('\n')[1]));
  t('no "not extensible" error', !(threw && /not extensible/.test(threw.message)), threw && threw.message);
  t('no jsdomError during load', errors.length === 0, errors[0]);
  t('JSON.parse hooked', win.JSON.parse.toString().indexOf('native code') === -1);
  t('JSON.stringify hooked', win.JSON.stringify.toString().indexOf('native code') === -1);
  t('no spatial-navigation shim shipped', !win.__spatialNavigation__);

  // The green key opens the settings panel, which moves focus by itself.
  let keyThrew = null;
  try { trustedKey(win, 404); } catch (e) { keyThrew = e; }
  t('green key opens the settings panel without throwing',
    !keyThrew && settingsOpen(win), keyThrew && keyThrew.message);
  t('no error while opening the panel', errors.length === 0, errors[0]);

  const src = readBundle();
  t('no bare require() in the bundle', !/(?:^|[^.\w$])require\s*\(/.test(src));

  done();
}, 600);
