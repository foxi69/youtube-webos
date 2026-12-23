/**
 * Load the built userScript.js in a jsdom page that has been downgraded to a
 * Chrome 38 feature set, with a fake YouTube-TV DOM, and report:
 *   - any exception thrown during evaluation
 *   - whether the app's expected side effects are present
 *
 *   node bench/smoke.cjs <bundle> [legacy|modern]
 *
 * `modern`: the bundle, in a Chrome 87 environment with a webOS 23
 * user agent. The page comes from the harness; the checks are listed and
 * printed here ("PASS  name", "N/N checks passed"), as they always were.
 */
const { flavorFromArgs, bootPage, failingXHR, readBundle } = require('./harness.cjs');

const legacyMode = !flavorFromArgs().modern;

const HTML = `<!doctype html><html><head><title>YouTube</title></head>
<body class="WEB_PAGE_TYPE_BROWSE">
<ytlr-app>
  <ytlr-tv-surface-content>
    <ytlr-thumbnail-details style="background-image:url('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')"></ytlr-thumbnail-details>
    <ytlr-thumbnail-details style="background-image:url('https://i.ytimg.com/vi/aQw4w9WgXcQ/mqdefault.jpg')"></ytlr-thumbnail-details>
    <div id="ytlr-player__player-container">
      <video id="v1"></video>
    </div>
    <span>plain text \u200B\uD83D\uDE00\u200C emoji</span>
  </ytlr-tv-surface-content>
</ytlr-app>
</body></html>`;

// Minimal webOS/YT host surface the script pokes at: launchParams, a small
// webOS object and requests that fail at once. The legacy page stays without
// Element#remove, as before this test moved to the harness.
const page = bootPage({
  html: HTML,
  webOS: true,
  xhr: failingXHR(),
  errorStacks: true,
  setup(win) { win.__foxtended_debug__ = false; },
  restoreRemove: false,
  catchThrow: true,
  evaluate: false
});
const { win, errors } = page;
if (legacyMode) console.log(`[env] downgraded ${page.removed.length} APIs to Chrome 38 baseline`);
const threw = page.evaluate().threw;

// Let deferred work (rAF/timers/microtasks) run.
const done = () => {
  const checks = [];
  const push = (name, ok, extra) => checks.push({ name, ok, extra });

  push('no exception during evaluation', !threw, threw && (threw.stack || String(threw)).split('\n').slice(0, 4).join(' | '));
  // Fine in ES5, but webosbrew's package check takes the word for an ES2015 class
  // and fails the app on webOS 3.
  push('no property named class', !/[{,]class:/.test(readBundle()));
  // Without the parentheses V8 reads the whole bundle once more before it runs
  // (webpack.config.js). The coverage build starts with a comment and is not minified.
  const bundle = readBundle();
  if (bundle[0] !== '/') {
    push('both wrapper functions stand in parentheses',
      bundle.startsWith('(function(') && bundle.includes(',(function(){"use strict"'), bundle.slice(0, 40));
  }
  push('JSON.parse was hooked', win.JSON.parse.toString().indexOf('native code') === -1);
  push('JSON.stringify was hooked', win.JSON.stringify.toString().indexOf('native code') === -1);
  // The bundle's stylesheets (src/styles.js) in one <style>: the app's own
  // (ui.css), SponsorBlock's and the clock's (watch.css) rules together.
  const styleTags = Array.prototype.slice.call(win.document.querySelectorAll('style'));
  const bundleSheets = styleTags.filter((s) => s.textContent.indexOf('.foxtended-notification-container') !== -1 ||
    s.textContent.indexOf('#previewbar') !== -1 || s.textContent.indexOf('.webOs-watch{') !== -1);
  push('CSS injected as one <style>', bundleSheets.length === 1 &&
    bundleSheets[0].textContent.indexOf('.foxtended-notification-container') !== -1 &&
    bundleSheets[0].textContent.indexOf('#previewbar') !== -1 &&
    bundleSheets[0].textContent.indexOf('.webOs-watch{') !== -1,
  'style tags holding bundle CSS: ' + bundleSheets.length);
  push('Element#matches polyfilled', typeof win.Element.prototype.matches === 'function');
  push('Node#isConnected polyfilled', 'isConnected' in win.Node.prototype);
  // The panel navigates by itself since 0.8.6; the polyfill is no longer shipped.
  push('no spatial-navigation polyfill shipped', !win.__spatialNavigation__);

  // Exercise the hooked JSON.parse with a realistic YouTube payload.
  let parseOk, parseErr = '';
  try {
    const payload = JSON.stringify({
      responseContext: { visitorData: 'x', serviceTrackingParams: [{ service: 'GFEEDBACK' }] },
      contents: {
        tvBrowseRenderer: {
          content: {
            tvSurfaceContentRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    { shelfRenderer: { title: { runs: [{ text: 'Shorts' }] }, tvhtml5ShelfRendererType: 'TVHTML5_SHELF_RENDERER_TYPE_SHORTS', content: { horizontalListRenderer: { items: [{ tileRenderer: { style: 'TILE_STYLE_YTLR_SHORTS' } }] } } } },
                    { adSlotRenderer: { x: 1 } },
                    { shelfRenderer: { title: { runs: [{ text: 'Recommended \uD83D\uDE00' }] }, content: { gridRenderer: { items: Array.from ? [] : [] } } } }
                  ]
                }
              }
            }
          }
        }
      },
      trackingParams: 'abc'.repeat ? 'abcabcabc' : 'abc',
      padding: 'y'.length ? new Array(600).join('y') : ''
    });
    const out = win.JSON.parse(payload);
    parseOk = !!out && !!out.contents;
  } catch (e) { parseOk = false; parseErr = String(e); }
  push('hooked JSON.parse handles a browse payload', parseOk, parseErr);

  let strOk, strErr = '';
  try {
    const body = { context: { client: {} }, videoId: 'abc', playbackContext: { contentPlaybackContext: { html5Preference: 'HTML5_PREF_WANTS' } } };
    const s = win.JSON.stringify(body);
    strOk = s.indexOf('isInlinePlaybackNoAd') !== -1 && body.playbackContext.contentPlaybackContext.isInlinePlaybackNoAd === undefined;
  } catch (e) { strOk = false; strErr = String(e); }
  push('hooked JSON.stringify injects+restores flag', strOk, strErr);

  // A relaunch navigates only when it brings something to open; jsdom reports
  // each navigation as "Not implemented: navigation".
  const relaunch = (detail) => {
    const before = errors.length;
    win.document.dispatchEvent(new win.CustomEvent('webOSRelaunch', { detail }));
    const navigated = errors.slice(before).some((e) => /navigation/.test(e));
    errors.length = before;
    return navigated;
  };
  push('plain relaunch stays on the page', !relaunch({ displayAffinity: 0 }));
  push('relaunch with a video navigates', relaunch({ contentTarget: 'v=dQw4w9WgXcQ' }));

  push('no console.error / jsdomError', errors.length === 0, errors.slice(0, 3).join(' || '));

  let fail = 0;
  for (const c of checks) {
    if (!c.ok) fail++;
    console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok || !c.extra ? '' : '\n        -> ' + c.extra}`);
  }
  console.log(`\n${checks.length - fail}/${checks.length} checks passed`);
  process.exit(fail ? 1 : 0);
};

setTimeout(done, 700);
