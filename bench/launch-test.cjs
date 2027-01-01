/**
 * Verifies dist/index.js (the launcher page) still builds the same YouTube URL
 * after the launch.js split, under a simulated Chromium 38.
 *
 * Usage: node bench/launch-test.cjs (after a build; it reads dist/index.js)
 *
 * The page is this test's own (the launcher's, not YouTube's, with a
 * stand-in for window.location); from the harness it takes the reporter.
 */
const fs = require('fs');
const { JSDOM } = require('jsdom');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const { applyChrome38Downgrade } = require('./chrome38-env.cjs');
const { createReporter } = require('./harness.cjs');

// The summary line is this test's own.
const { t, done } = createReporter({
  summary: (pass, fail) => (fail ? `${fail} failed` : `all ${cases.length + 1} launch cases passed`)
});

const cases = [
  [{}, ['env_forceFullAnimation=1', 'env_enableWebSpeech=1', 'env_enableVoice=1']],
  [{ contentTarget: 'v=dQw4w9WgXcQ' }, ['v=dQw4w9WgXcQ']],
  [{ contentTarget: 'v=v=dQw4w9WgXcQ' }, ['v=dQw4w9WgXcQ']],
  [{ contentTarget: 'https://www.youtube.com/tv?v=abc&t=5' }, ['v=abc', 't=5']],
  [{ contentTarget: 'https://www.youtube.com/tv?v=v=abc' }, ['v=abc&', 'env_enableVoice=1'], 'v=v'],
  [{ contentTarget: 'https://youtu.be/dQw4w9WgXcQ?si=x&t=90' }, ['&v=dQw4w9WgXcQ&t=90'], 'youtu.be'],
  [{ target: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1' }, ['.com/tv?', '&v=dQw4w9WgXcQ&list=PL1'], 'watch'],
  [{ contentTarget: 'http://youtube.com/tv?v=abc' }, ['https://www.youtube.com/tv?v=abc&'], 'http%3A'],
  [{ contentTarget: { intent: 'PlayContent', intentParam: 'lofi beats' } },
    ['inApp=true', 'vs=9', 'va=play', 'launch=voice', 'vq=lofi+beats']],
  [{ contentTarget: { intent: 'SearchContent', intentParam: 'cats' } },
    ['va=search', 'launch=voice', 'launch=search', 'vq=cats']],
  [{ contentTarget: { intent: 'PlayContent' } }, ['launch=voice'], 'vq='],
  [{ contentTarget: 'theme=k' }, ['theme=k']],
  // CodeRabbit on #263: the legacy polyfill must see the fix before theme=k is handled.
  [{ contentTarget: 'v=v=abc&theme=k' }, ['v=abc&theme=k'], 'v%3D']
];

for (const [params, expects, forbidden] of cases) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://example.com/', runScripts: 'outside-only'
  });
  const w = dom.window;
  w.launchParams = JSON.stringify(params);

  // jsdom's window.location is non-configurable, so shadow `window` inside the
  // bundle with a proxy that forwards everything except location.
  w.eval(`
    var __href = null;
    var __fakeLocation = { get href() { return 'https://example.com/'; },
                           set href(v) { __href = v; } };
    var __fakeWindow = new Proxy(window, {
      get: function (t, k) {
        if (k === 'location') return __fakeLocation;
        var v = t[k];
        // URL unbound: polyfills.js patches URL.prototype.
        return typeof v === 'function' && k !== 'URL' ? v.bind(t) : v;
      },
      set: function (t, k, v) { t[k] = v; return true; }
    });
    function __getHref() { return __href; }
  `);

  // Downgrade only after the Proxy shim is built (Proxy itself is Chrome 49).
  // Without url.searchParams too: polyfills.js adds its own.
  applyChrome38Downgrade(w);

  try {
    // The newline ends a trailing //# sourceMappingURL comment (coverage builds).
    w.eval('(function(window){' + fs.readFileSync(ROOT + '/dist/index.js', 'utf8') + '\n})(__fakeWindow)');
  } catch (e) { t('threw: ' + e.message, false); continue; }
  const href = w.eval('__getHref()');

  const missing = expects.filter((e) => !href || href.indexOf(e) === -1);
  if (forbidden && href && href.indexOf(forbidden) !== -1) missing.push('no ' + forbidden);
  const noTheme = params.contentTarget === 'theme=k'
    ? href.indexOf('env_forceFullAnimation') !== -1 : false;
  // A case that passes is named by the start of its parameters, one that
  // fails by all of them.
  const ok = !(missing.length || noTheme);
  t(ok ? JSON.stringify(params).slice(0, 58) : JSON.stringify(params), ok,
    `href    ${href}\n     missing ${missing.join(', ')}${noTheme ? ' | env_* not stripped for theme=k' : ''}`);
}
// Offline at launch: no redirect, a note; the 'online' event redirects.
{
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://example.com/', runScripts: 'outside-only'
  });
  const w = dom.window;
  w.launchParams = '{}';
  let online = false;
  Object.defineProperty(w.navigator, 'onLine', { get: () => online, configurable: true });
  w.eval(`
    var __href = null;
    var __fakeLocation = { get href() { return 'https://example.com/'; }, set href(v) { __href = v; } };
    var __fakeWindow = new Proxy(window, {
      get: function (t, k) { if (k === 'location') return __fakeLocation; var v = t[k]; return typeof v === 'function' && k !== 'URL' ? v.bind(t) : v; },
      set: function (t, k, v) { t[k] = v; return true; }
    });
  `);
  applyChrome38Downgrade(w);
  w.eval('(function(window){' + fs.readFileSync(ROOT + '/dist/index.js', 'utf8') + '\n})(__fakeWindow)');
  const waited = w.eval('__href') === null && /Waiting for an internet connection/.test(w.document.documentElement.textContent);
  online = true;
  w.dispatchEvent(new w.Event('online'));
  const href = w.eval('__href') || '';
  const ok = waited && href.indexOf('https://www.youtube.com/tv') === 0 && !/Waiting/.test(w.document.documentElement.textContent);
  t('offline launch waits for the online event', ok, `waited ${waited} href ${href}`);
}
done();
