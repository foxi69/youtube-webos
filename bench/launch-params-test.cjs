/**
 * Launch parameters in the userscript (src/launch.js): where a relaunch with a
 * target sends the app (a video, a same-origin address, a link of another app,
 * a voice search, the kids theme), how the parameters the app started with are
 * read, and a relaunch in the launcher page (dist/index.js) while the TV is
 * offline, as webOS runs the userscript there too.
 *
 *   node bench/launch-params-test.cjs <bundle> [legacy|modern]
 *
 * jsdom's Location does not navigate: the address of each relaunch is recorded.
 */
const fs = require('fs');
const path = require('path');
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, setting, settingRows, stepTime, wait: sleep } = require('./harness.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();
const code = readBundle();

// jsdom's wrapper -> implementation map (its path differs by version), and the
// URL serializer of the whatwg-url copy jsdom uses.
function jsdomUtils() {
  for (const p of ['jsdom/lib/generated/idl/utils.js', 'jsdom/lib/jsdom/living/generated/utils.js']) {
    try { return require(p); } catch { /* the next layout */ }
  }
  throw new Error('jsdom internals not found');
}
const { serializeURL } = require(require.resolve('whatwg-url', { paths: [path.dirname(require.resolve('jsdom/package.json'))] }));

const { t, run } = createReporter();
stepTime();

const ENV = ['env_forceFullAnimation', 'env_enableWebSpeech', 'env_enableVoice'];

/**
 * The bundle started with `launchParams` (a string, or undefined for none), or
 * the scripts of `launcher` in the launcher page, the TV `onLine` or not, at
 * `url`, and `again`: on a page that was loaded again.
 */
function boot(launchParams, cfg = {}, { launcher, onLine = true, url, again } = {}) {
  const logs = [];
  // Objects as JSON, so a value inside a logged object shows in the privacy check.
  const asText = (v) => {
    if (v === null || typeof v !== 'object') return String(v);
    try { return JSON.stringify(v); } catch { return String(v); }
  };
  const keep = (level) => (...a) => logs.push(level + ' ' + a.map(asText).join(' '));
  const navigations = [];
  const { win, errors } = bootPage({
    code: launcher || code,
    url: launcher ? 'file:///media/developer/apps/usr/palm/applications/io.github.foxi69.foxtended/index.html' : url,
    console: { info: keep('info'), log: keep('log'), warn: keep('warn') },
    launchParams: launchParams === undefined ? null : launchParams,
    raf: 'timer',
    // jsdom gives a file: page no storage.
    config: launcher ? null : Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableDeArrow: false,
      thumbnailQuality: 'off', enableAutoLogin: false, checkForUpdates: false, showWhatsNew: false
    }, cfg),
    setup(win) {
      // Set before the environment, which takes it away again in a legacy run.
      win.fetch = () => new Promise(() => { });
      jsdomUtils().implForWrapper(win.location)._locationObjectSetterNavigate = (url) => { navigations.push(serializeURL(url)); };
      Object.defineProperty(win.navigator, 'onLine', { get: () => onLine, configurable: true });
      win.performance.navigation = { type: again ? 1 : 0 };
    }
  });
  const goOnline = () => { onLine = true; win.dispatchEvent(new win.Event('online')); };

  // A relaunch: the address it navigated to, or null for none.
  const relaunch = (detail) => {
    const before = navigations.length;
    win.document.dispatchEvent(new win.CustomEvent('webOSRelaunch', { detail }));
    return navigations.length > before ? new URL(navigations[navigations.length - 1]) : null;
  };
  return { win, errors, logs, navigations, relaunch, goOnline };
}

// The parameters of a URL as "k=v" in order.
const params = (url) => (url ? [...url.searchParams].map(([k, v]) => `${k}=${v}`) : []);
const yt = (url) => !!url && url.origin === 'https://www.youtube.com' && url.pathname === '/tv' && url.hash === '#/';
const envFlags = () => ENV.map((k) => `${k}=1`);

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  const env = boot('{}');
  await sleep(200);
  const go = env.relaunch;

  {
    const url = go({ contentTarget: 'v=dQw4w9WgXcQ' });
    t(n('a video: YouTube TV with the video, after the app\'s own flags'), yt(url) &&
      params(url).join('&') === envFlags().concat('v=dQw4w9WgXcQ').join('&'), url && url.href);
  }
  {
    const url = go({ contentTarget: 'v=v=dQw4w9WgXcQ' });
    t(n('"v=v=" from some launchers: one v'), yt(url) && url.searchParams.getAll('v').join() === 'dQw4w9WgXcQ', url && url.href);
  }
  {
    const url = go({ contentTarget: 'v=abc&list=PL1&t=30' });
    t(n('a video in a playlist at a time: all three kept'), yt(url) &&
      params(url).slice(3).join('&') === 'v=abc&list=PL1&t=30', url && url.href);
  }
  {
    const url = go({ target: 'v=fromTarget' });
    t(n('target alone counts as the content target'), yt(url) && url.searchParams.get('v') === 'fromTarget', url && url.href);
  }
  {
    const url = go({ target: 'v=a', contentTarget: 'v=b' });
    t(n('contentTarget wins over target'), yt(url) && url.searchParams.getAll('v').join() === 'b', url && url.href);
  }
  {
    const url = go({ contentTarget: 'https://www.youtube.com/tv?v=abc&t=5#/watch' });
    t(n('a YouTube address: its own parameters and hash, then the app flags'), !!url &&
      url.href === 'https://www.youtube.com/tv?v=abc&t=5&' + envFlags().join('&') + '#/watch', url && url.href);
  }
  {
    // LG's voice search on webOS 26: deeplinkingParams with $CONTENTID = "v=<id>".
    const url = go({ contentTarget: 'https://www.youtube.com/tv?v=v=PEEOWZvXock' });
    t(n('"v=v=" inside a YouTube address: one v, and the voice flags'), !!url &&
      url.searchParams.getAll('v').join() === 'PEEOWZvXock' && ENV.every((k) => url.searchParams.get(k) === '1'), url && url.href);
  }
  {
    // Only the first v is fixed, a second one stays.
    const bare = go({ contentTarget: 'v=v=abc&v=def' });
    const addr = go({ contentTarget: 'https://www.youtube.com/tv?v=v=abc&v=def&t=5#/watch' });
    t(n('"v=v=" with a second v: both kept, the first fixed'), !!bare && !!addr &&
      bare.searchParams.getAll('v').join() === 'abc,def' && addr.searchParams.getAll('v').join() === 'abc,def', (bare && bare.href) + ' ' + (addr && addr.href));
    // A later change of the query (theme=k) must see the fix.
    const kids = go({ contentTarget: 'v=v=abc&theme=k' });
    t(n('"v=v=" with the kids theme: fixed, the flags removed'), !!kids && kids.searchParams.getAll('v').join() === 'abc' &&
      !kids.searchParams.has('env_enableVoice'), kids && kids.href);
    t(n('...the address keeps its order and hash'), !!addr && addr.href.indexOf('/tv?v=abc&v=def&t=5&') !== -1 && addr.hash === '#/watch', addr && addr.href);
  }
  {
    const url = go({ contentTarget: 'https://www.youtube.com/tv?env_enableVoice=0' });
    t(n('a flag the YouTube address sets itself is kept'), !!url && url.searchParams.getAll('env_enableVoice').join() === '0', url && url.href);
  }
  {
    const url = go({ contentTarget: 'https://evil.example/tv?v=abc' });
    t(n('an address elsewhere: not followed, YouTube TV opens'), yt(url) && url.hostname === 'www.youtube.com' &&
      ENV.every((k) => url.searchParams.get(k) === '1'), url && url.href);
  }
  {
    // Links of phones and other apps. FLAGS: the app's own three.
    const ID = 'dQw4w9WgXcQ';
    const FLAGS = envFlags().join('&');
    const opens = (target) => { const url = go({ contentTarget: target }); return url && url.href; };
    const wrong = (cases) => cases.map(([target, address]) => [target, opens(target), address]).filter(([, is, address]) => is !== address).map(([target, is]) => `${target} -> ${is}`);
    const video = (rest = '') => `https://www.youtube.com/tv?${FLAGS}&v=${ID}${rest}#/`;
    const links = [
      ['https://youtu.be/' + ID, video()],
      ['https://youtu.be/' + ID + '?t=90', video('&t=90')],
      ['Https://youtu.be/' + ID + '?si=AbC-1&t=1m30s', video('&t=1m30s')],
      ['youtu.be/' + ID + '\n', video()],
      ['https://www.youtube.com/watch?v=' + ID + '&t=90s', video('&t=90s')],
      ['https://www.youtube.com/watch?v=' + ID + '#t=1h2m3s', video('&t=1h2m3s')],
      ['https://www.youtube.com/watch?app=desktop&v=' + ID + '&t=', video()],
      ['https://www.youtube.com/watch?list=PLa-b_c&v=' + ID + '&index=3', video('&list=PLa-b_c')],
      ['https://youtu.be/' + ID + '?list=PLa-b_c&t=5', video('&list=PLa-b_c&t=5')],
      ['http://m.youtube.com/watch/?v=' + ID, video()],
      ['https://youtube.com/watch?v=' + ID, video()],
      ['https://music.youtube.com/watch?v=' + ID, video()],
      ['https://www.youtube.com/shorts/' + ID + '?feature=share', video()],
      ['https://www.youtube.com/live/' + ID, video()],
      ['https://www.youtube.com/embed/' + ID + '?start=30', video('&t=30')],
      ['https://www.youtube.com/v/' + ID, video()],
      ['vnd.youtube:' + ID, video()],
      ['vnd.youtube://' + ID + '?t=5', video('&t=5')],
      ['vnd.youtube.launch:' + ID, video()],
      // The first list and time count, and a sign written as a code is no part of a list's name.
      ['https://www.youtube.com/watch?v=' + ID + '&list=PL1&list=PL2&t=5&t=9', video('&list=PL1&t=5')],
      ['https://youtu.be/' + ID + '?list=PL1%26x%3D1&t=5', video('&list=PL1&t=5')],
      ['https://youtu.be/' + ID + '?t=abc&list=', video()]
    ];
    t(n('a video\'s link from another app opens the video, in its list and at its time'), links.length === 22 && wrong(links).length === 0, wrong(links).join('\n     '));
    const own = [
      ['http://www.youtube.com/tv?v=' + ID, `https://www.youtube.com/tv?v=${ID}&${FLAGS}`],
      ['https://youtube.com/tv?v=' + ID + '&t=5', `https://www.youtube.com/tv?v=${ID}&t=5&${FLAGS}`],
      ['www.youtube.com/tv#/watch?v=' + ID, `https://www.youtube.com/tv?${FLAGS}#/watch?v=${ID}`]
    ];
    t(n('the TV app\'s address without https or www: the same page'), wrong(own).length === 0, wrong(own).join('\n     '));
    // Not such links: these stay as they were.
    const kept = [
      ['v=' + ID, video()],
      ['v=v=' + ID, video()],
      ['v=abc&list=PL1&t=30', `https://www.youtube.com/tv?${FLAGS}&v=abc&list=PL1&t=30#/`],
      ['https://www.youtube.com/tv', `https://www.youtube.com/tv?${FLAGS}`],
      ['https://www.youtube.com/tv?v=' + ID, `https://www.youtube.com/tv?v=${ID}&${FLAGS}`],
      ['https://www.youtube.com/tv?v=v=' + ID, `https://www.youtube.com/tv?v=${ID}&${FLAGS}`],
      ['https://www.youtube.com/tv#/watch?v=' + ID, `https://www.youtube.com/tv?${FLAGS}#/watch?v=${ID}`],
      ['pairingCode=abc-12&theme=cl&v=' + ID + '&t=30', `https://www.youtube.com/tv?${FLAGS}&pairingCode=abc-12&theme=cl&v=${ID}&t=30#/`],
      ['https://www.youtube.com/tv?pairingCode=abc-12&theme=cl&v=' + ID + '&t=30', `https://www.youtube.com/tv?pairingCode=abc-12&theme=cl&v=${ID}&t=30&${FLAGS}`],
      ['q=https://youtu.be/' + ID, `https://www.youtube.com/tv?${FLAGS}&q=https%3A%2F%2Fyoutu.be%2F${ID}#/`],
      ['https://www.youtube.com/', `https://www.youtube.com/?${FLAGS}`],
      ['https://www.youtube.com/tvshows?v=' + ID, `https://www.youtube.com/tvshows?v=${ID}&${FLAGS}`],
      ['https://youtube.com/tvshows', `https://www.youtube.com/tv?${FLAGS}&https%3A%2F%2Fyoutube.com%2Ftvshows=#/`],
      ['https://www.youtube.com/playlist?list=PLabc', `https://www.youtube.com/playlist?list=PLabc&${FLAGS}`],
      ['https://www.youtube.com/@handle', `https://www.youtube.com/@handle?${FLAGS}`],
      ['https://www.youtube.com/channel/UCabc', `https://www.youtube.com/channel/UCabc?${FLAGS}`],
      ['https://www.youtube.com/embed/videoseries?list=PLabc', `https://www.youtube.com/embed/videoseries?list=PLabc&${FLAGS}`],
      ['https://www.youtube.com/embed/live_stream?channel=UCabc', `https://www.youtube.com/embed/live_stream?channel=UCabc&${FLAGS}`],
      // An id has 11 characters.
      ['https://www.youtube.com/watch?v=abc', `https://www.youtube.com/watch?v=abc&${FLAGS}`],
      ['https://www.youtube.com/watch?v=' + ID + 'Q&t=5', `https://www.youtube.com/watch?v=${ID}Q&t=5&${FLAGS}`],
      ['https://youtu.be/' + ID + '-', `https://www.youtube.com/tv?${FLAGS}&https%3A%2F%2Fyoutu.be%2F${ID}-=#/`],
      ['https://youtu.be/' + ID.slice(1), `https://www.youtube.com/tv?${FLAGS}&https%3A%2F%2Fyoutu.be%2F${ID.slice(1)}=#/`],
      // Other sites.
      ['https://example.com/watch?v=' + ID, `https://www.youtube.com/tv?${FLAGS}&https%3A%2F%2Fexample.com%2Fwatch%3Fv=${ID}#/`],
      ['https://notyoutube.com/watch?v=' + ID, `https://www.youtube.com/tv?${FLAGS}&https%3A%2F%2Fnotyoutube.com%2Fwatch%3Fv=${ID}#/`],
      ['https://youtu.be.example.com/' + ID, `https://www.youtube.com/tv?${FLAGS}&https%3A%2F%2Fyoutu.be.example.com%2F${ID}=#/`],
      ['https://www.youtube.com.example.com/tv?v=' + ID, `https://www.youtube.com/tv?${FLAGS}&https%3A%2F%2Fwww.youtube.com.example.com%2Ftv%3Fv=${ID}#/`],
      ['https://www.youtube.com@example.com/tv?v=' + ID, `https://www.youtube.com/tv?${FLAGS}&https%3A%2F%2Fwww.youtube.com%40example.com%2Ftv%3Fv=${ID}#/`],
      // No whole id.
      ['vnd.youtube:', `https://www.youtube.com/tv?${FLAGS}&vnd.youtube%3A=#/`],
      ['vnd.youtube://abc', `https://www.youtube.com/tv?${FLAGS}&vnd.youtube%3A%2F%2Fabc=#/`],
      ['https://www.youtube.com/watch%3Fv%3D' + ID, `https://www.youtube.com/watch%3Fv%3D${ID}?${FLAGS}`]
    ];
    t(n('what LG, casting and other launches bring opens the very address it did'), kept.length === 30 && wrong(kept).length === 0, wrong(kept).join('\n     '));
  }
  {
    const url = go({ contentTarget: { intent: 'PlayContent', intentParam: 'lofi beats' } });
    t(n('a voice "play": inApp, vs, va=play, launch=voice and the query'), yt(url) &&
      params(url).slice(3).join('&') === 'inApp=true&vs=9&va=play&launch=voice&vq=lofi beats', url && url.href);
  }
  {
    const url = go({ contentTarget: { intent: 'SearchContent', intentParam: 'cats' } });
    t(n('a voice search: launch=voice and launch=search'), yt(url) && url.searchParams.get('va') === 'search' &&
      url.searchParams.getAll('launch').join() === 'voice,search' && url.searchParams.get('vq') === 'cats', url && url.href);
  }
  {
    const url = go({ contentTarget: { intent: 'PlayContent' } });
    t(n('a voice launch without a query: no vq'), yt(url) && !url.searchParams.has('vq') &&
      url.searchParams.get('va') === 'play', url && url.href);
  }
  {
    const url = go({ contentTarget: { intent: 'Play', intentParam: 'x' } });
    t(n('an intent not ending in Content: no va'), yt(url) && !url.searchParams.has('va') &&
      url.searchParams.getAll('launch').join() === 'voice' && url.searchParams.get('vq') === 'x', url && url.href);
  }
  {
    const url = go({ contentTarget: { intent: 42, intentParam: 'y' } });
    t(n('an intent that is not text: no va, the launch still voice'), yt(url) && !url.searchParams.has('va') &&
      url.searchParams.get('launch') === 'voice', url && url.href);
  }
  {
    const url = go({ contentTarget: 'theme=k&v=kid' });
    t(n('the kids theme: without the app\'s flags'), yt(url) && params(url).join('&') === 'theme=k&v=kid', url && url.href);
  }
  {
    const url = go({ contentTarget: 'theme=dark&v=x' });
    t(n('another theme keeps the flags'), yt(url) && ENV.every((k) => url.searchParams.get(k) === '1'), url && url.href);
  }
  t(n('a plain relaunch does not navigate'), go({ displayAffinity: 0 }) === null);
  t(n('a relaunch without detail does not navigate'), go(null) === null && go('v=abc') === null);
  t(n('an empty content target does not navigate'), go({ contentTarget: '' }) === null);

  {
    env.logs.length = 0;
    go({ contentTarget: { intent: 'SearchContent', intentParam: 'my secret search' } });
    const logged = env.logs.join('\n');
    t(n('the log names the parameters, not their values'), /handleLaunch/.test(logged) && /contentTarget/.test(logged) &&
      !/secret/.test(logged), logged);
  }
  t(n('relaunches: no page errors'), env.errors.length === 0, env.errors.join(' | '));

  // The same address again (the same voice search twice): the browser would only change the hash, so it is loaded again.
  for (const same of [true, false]) {
    const e = boot('{}');
    await sleep(200);
    const target = { contentTarget: { intent: 'SearchContent', intentParam: 'cats' } };
    const url = e.relaunch(target);
    e.win.history.replaceState(null, '', url.href.replace('cats', same ? 'cats' : 'dogs').replace('#/', '#/watch?v=abc'));
    const before = e.errors.length;
    const again = e.relaunch(target);
    const reloads = e.errors.slice(before).filter((x) => /Not implemented: navigation/.test(x)).length;
    t(n(same ? 'the same address again: loaded again' : '...another address (control): no second load'),
      !!again && again.href === url.href && reloads === (same ? 1 : 0), `${again && again.href} ${reloads}`);
  }

  // ---- A relaunch while the launcher page waits for a network ----
  // Both scripts in one page, whichever webOS runs first.
  const index = fs.readFileSync(path.join(path.dirname(flavorFromArgs().bundlePath), '..', 'index.js'), 'utf8');
  for (const [order, launcher] of [['the launcher page first', index + '\n' + code], ['the userscript first', code + '\n' + index]]) {
    const start = (onLine, launchParams) => {
      const e = boot(launchParams, {}, { launcher, onLine });
      e.waits = () => /Waiting for an internet connection/.test(e.win.document.documentElement.textContent);
      e.opened = () => e.navigations.map((u) => new URL(u).searchParams.get('v'));
      return e;
    };
    const e = start(false, '{"contentTarget":"v=first"}');
    await sleep(50);
    e.relaunch({ contentTarget: 'v=second' });
    t(n(`offline, ${order}: a relaunch stays with the waiting page`), e.waits() && e.navigations.length === 0, `waits ${e.waits()}, ${e.navigations.join(' ')}`);
    e.goOnline();
    t(n('...which opens it once the TV is online'), !e.waits() && e.opened().join() === 'second', e.navigations.join(' '));
    e.relaunch({ contentTarget: 'v=third' });
    t(n('...and one after that is answered too'), e.opened().join() === 'second,third', e.navigations.join(' '));

    const ok = start(false, '{}');
    await sleep(50);
    trustedKey(ok.win, 13, ok.win.document.documentElement, 'keydown');
    ok.relaunch({ contentTarget: 'v=second' });
    t(n(`offline, OK pressed, ${order}: a relaunch is answered`), ok.opened().join() === ',second', ok.navigations.join(' '));

    const plain = start(false, '{"contentTarget":"v=first"}');
    await sleep(50);
    plain.relaunch({ displayAffinity: 0 });
    t(n(`offline, ${order}: a plain relaunch (the app icon) stays with the waiting page`), plain.waits() && plain.navigations.length === 0, plain.navigations.join(' '));
    plain.goOnline();
    t(n('...which opens the video the app was started with'), plain.opened().join() === 'first', plain.navigations.join(' '));

    const on = start(true, '{"contentTarget":"v=first"}');
    await sleep(50);
    on.relaunch({ contentTarget: 'v=second' });
    t(n(`online, ${order}: a relaunch is answered`), on.opened().join() === 'first,second', on.navigations.join(' '));
  }

  // ---- The launch parameters the app started with (Start Page reads them) ----
  const startPage = { startPage: 'subscriptions' };
  const opened = (e) => e.navigations.some((u) => /#\/browse\?c=FEsubscriptions$/.test(u));
  {
    const e = boot(undefined, startPage);
    await sleep(200);
    t(n('no launch parameters: Start Page opens Subscriptions'), opened(e), e.navigations.join(' '));
  }
  {
    const e = boot('{}', startPage);
    await sleep(200);
    t(n('empty launch parameters: Start Page opens Subscriptions'), opened(e), e.navigations.join(' '));
  }
  {
    const e = boot(JSON.stringify({ contentTarget: 'v=abc' }), startPage);
    await sleep(200);
    t(n('launched into a video: Start Page leaves it'), !opened(e), e.navigations.join(' '));
  }
  {
    const e = boot(JSON.stringify({ target: 'v=abc' }), startPage);
    await sleep(200);
    t(n('launched with a target: Start Page leaves it'), !opened(e), e.navigations.join(' '));
  }
  {
    const e = boot('{"contentTarget": "v=abc"', startPage);
    await sleep(200);
    t(n('broken launch parameters: a warning'), e.logs.some((l) => /^warn Failed to parse launchParams/.test(l)),
      e.logs.filter((l) => /^warn/.test(l)).join(' | '));
    t(n('...read as none: Start Page opens'), opened(e), e.navigations.join(' '));
    t(n('...and no errors'), e.errors.length === 0, e.errors.join(' | '));
    const warnings = e.logs.filter((l) => /Failed to parse launchParams/.test(l)).length;
    t(n('...warned once, not on every read'), warnings === 1, String(warnings));
  }
  {
    const e = boot(JSON.stringify({ contentTarget: 'v=abc' }), startPage, { again: true });
    await sleep(200);
    t(n('launched into a video, and the page loaded again on Home: Start Page opens'), opened(e), e.navigations.join(' '));
  }
  {
    const e = boot(JSON.stringify({ contentTarget: 'v=abc' }), startPage, { again: true, url: 'https://www.youtube.com/tv?v=abcdefghijk#/' });
    await sleep(200);
    t(n('...loaded again with a video in its address: Start Page leaves it'), !opened(e), e.navigations.join(' '));
  }

  // ---- Restart the app, in the settings ----
  const reloads = (e) => e.errors.filter((x) => /Not implemented: navigation/.test(x)).length;
  const CHOSEN = 'foxtended-account-chosen';
  // The video that waits for an account.
  const HELD = 'foxtended-pending-video';
  for (const signsIn of [true, false]) {
    const started = 'https://www.youtube.com/tv?env_enableVoice=1&v=abcdefghijk&list=PL1&t=30&launch=voice&vq=cats#/watch?v=abcdefghijk&t=30';
    const e = boot(JSON.stringify({ contentTarget: 'v=abcdefghijk' }), { enableAutoLogin: true, autoSelectAccount: signsIn }, { url: started });
    await sleep(200);
    e.win.history.replaceState(null, '', started);
    e.win.sessionStorage.setItem(CHOSEN, '1');
    e.win.sessionStorage.setItem(HELD, started);
    const row = setting(e.win, '@restart');
    const before = reloads(e);
    row.click();
    t(n('Restart the app: the first OK asks for a second, and nothing else'), row.value === 'Press OK again' && e.win.location.href === started && reloads(e) === before && e.win.sessionStorage.getItem(CHOSEN) === '1',
      `${row.value} ${e.win.location.href} ${reloads(e) - before}`);
    row.click();
    t(n("...the second loads the app again, on the address of its icon without this start's video, playlist and search"),
      e.win.location.href === `https://www.youtube.com/tv?${envFlags().join('&')}#/` && reloads(e) === before + 1, `${e.win.location.href} ${reloads(e) - before}`);
    t(n(`...with Sign in by itself ${signsIn ? 'on: the account chosen stays' : 'off: the next page asks who is watching'}`),
      e.win.sessionStorage.getItem(CHOSEN) === (signsIn ? '1' : null), String(e.win.sessionStorage.getItem(CHOSEN)));
    t(n('...and a video held back is not opened there'), e.win.sessionStorage.getItem(HELD) === null, String(e.win.sessionStorage.getItem(HELD)));
  }
  {
    const rows = settingRows(env.win);
    const says = (words) => rows.map((row) => row.key).filter((key) => setting(env.win, key).text.indexOf(words) !== -1).join();
    const { topic, name } = rows.find((row) => row.key === '@restart') || {};
    t(n('the settings that wait for the next start say where the row is'), says(` Applies from the next start (${topic}, ${name}).`) === 'startPage,hiddenSidebarEntries,enableAutoLogin,autoSelectAccount', `${topic}, ${name}`);
    const video = setting(env.win, 'hidePromoButtons').text;
    t(n('...one that waits for the next video does not'), / Applies from the next video\.$/.test(video), video);
  }
});
