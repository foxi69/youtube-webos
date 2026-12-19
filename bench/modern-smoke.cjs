/**
 * Loads the bundle in a webOS 23-shaped window and asserts it survives
 * evaluation and the settings panel opens.
 *
 * This exists because the suite only ever smoke-tested it as webOS 3, and a
 * modern-only crash shipped once ("Cannot add property trackFocus, object is
 * not extensible", from the spatial-navigation shim that 0.8.6 removed).
 *
 * No Chromium 38 downgrade here - the point is to exercise the code paths that
 * ONLY run on a modern engine (no polyfills, emoji font or buffer limit). It runs in a Chrome 87 environment, webOS 22's engine.
 */
const { createReporter, readBundle, bootPage, trustedKey } = require('./harness.cjs');

// webOS 23 (the modern code paths) in Chrome 87, webOS 22's engine.
const { win, errors, threw } = bootPage({
  modern: true,
  inner: '\n     <div id="ytlr-player__player-container"><video></video></div>\n   ',
  errorStacks: true,
  webOS: true,
  restoreRemove: false,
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
    !keyThrew && !!win.document.querySelector('.foxtended-ui-container'), keyThrew && keyThrew.message);
  t('no error while opening the panel', errors.length === 0, errors[0]);

  const src = readBundle();
  t('no bare require() in the bundle', !/(?:^|[^.\w$])require\s*\(/.test(src));

  done();
}, 600);
