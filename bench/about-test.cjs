/**
 * The update check and the About tab (src/about.js), in the bundle: the release
 * listing from GitHub, the "Update available" window (buttons, keys, release
 * notes, install through the Homebrew Channel), what the About tab says for a
 * newer, the same or no release, and What's New's own notes.
 *
 *   node bench/about-test.cjs <bundle> [legacy|modern]
 *
 * GitHub (XMLHttpRequest) and the webOS services (PalmServiceBridge) are fakes:
 * the installer answers only when the test makes it. The page's timers and
 * performance.now() run 50 times faster.
 */
const fs = require('fs');
const { ROOT, createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait: sleep, stepTime, until: waitFor, setting, settingRows, settingsOpen } = require('./harness.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();
const code = readBundle();
const INSTALLED = JSON.parse(fs.readFileSync(ROOT + '/package.json', 'utf8')).version;

const RAW = 'https://raw.githubusercontent.com/foxi69/youtube-webos/main/';
const LISTING_URL = RAW + 'repo.json';
const CHANGELOG_URL = RAW + 'CHANGELOG.md';
const IPK = 'https://example.com/youtube-webos_99.0.0.ipk';
const NEXT_IPK = 'https://example.com/youtube-webos_99.0.1.ipk';
const SHA = 'ab'.repeat(32);
const RELEASE_PAGE = 'github.com/foxi69/youtube-webos/releases/latest';
const HB_INFO = 'luna://com.webos.applicationManager/getAppInfo';
const INSTALL = 'luna://org.webosbrew.hbchannel.service/install';
const LAUNCH = 'luna://com.webos.applicationManager/launch';
const KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 461, GREEN: 404 };
const SCALE = 50;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const { t, run } = createReporter();
stepTime();

const listing = (version, manifest = {}) => JSON.stringify({
  packages: [{ id: 'io.github.foxi69.foxtended', manifest: Object.assign({ version, ipkUrl: IPK, ipkHash: { sha256: SHA } }, manifest) }]
});

// Newest first, as CHANGELOG.md has them.
const CHANGELOG = [
  '# Changelog', '', '## [Unreleased]', '',
  '## [100.0.0] - 2027-02-01', '', '+ After the listed release.', '',
  '## [99.0.0] - 2027-01-01', '', '### Added', '',
  '+ **Bold** news with `code` and a [link](https://example.com/x), for *Search history* (*Settings, App*), 2 * 3 * 4.',
  '  carried on the next line', '',
  'A paragraph', 'over two lines.', '',
  '## [98.0.0] - 2026-12-01', '', '- One point zero.', '',
  `## [${INSTALLED}] - 2026-11-01`, '', '+ The installed one.', '',
  '## [0.9.1] - 2026-10-01', '', '+ An old one.', ''
].join('\n');

/**
 * The bundle on a page. opts: cfg, storage, bodyClass, listing and changelog
 * (the body, or { status }), homebrew ('yes', 'no', 'denied', or 'none' for no
 * service bridge), throwOn (services whose call throws), holdHomebrew (the
 * Homebrew Channel's app info waits for answerHomebrew()), scale (how many
 * times faster the page's timers run), full (no room in the storage for what
 * the last check found), holdFrames (nothing is drawn until draw()), holdListing
 * (each read of the listing waits in listingReads for its answer(route)).
 */
function boot(opts = {}) {
  const scale = opts.scale || SCALE;
  const routes = { [LISTING_URL]: 'listing' in opts ? opts.listing : listing('99.0.0'), [CHANGELOG_URL]: opts.changelog || CHANGELOG };
  const requests = [];
  const listingReads = [];
  const GitHub = class {
    open(method, url) { this.url = String(url); }
    send() {
      requests.push(this.url);
      if (!(this.url in routes)) return; // anything else: never answers
      const answer = (route) => {
        if (route && route.network) { if (this.onerror) this.onerror(); return; }
        if (route && route.timeout) { if (this.ontimeout) this.ontimeout(); return; }
        this.status = route && route.status ? route.status : 200;
        this.responseText = typeof route === 'string' ? route : '';
        if (this.onload) this.onload();
      };
      if (opts.holdListing && this.url === LISTING_URL) {
        listingReads.push({ answer });
        return;
      }
      const route = routes[this.url];
      setTimeout(() => answer(route), 5);
    }
    setRequestHeader() { } getResponseHeader() { return null; } getAllResponseHeaders() { return ''; }
    addEventListener() { } abort() { }
  };
  let realTimeout;
  let held = opts.holdFrames ? [] : null;
  const frame = (cb) => realTimeout(() => cb(Date.now()), 0);
  const draw = () => { const due = held; held = null; due.forEach(frame); };

  // The webOS services: HB_INFO is answered at once, the others by answer().
  const calls = [];
  const homebrew = opts.homebrew || 'yes';
  const homebrewAnswer = (kind) => (kind === 'yes' ? { returnValue: true, appInfo: { id: 'org.webosbrew.hbchannel' } }
    : kind === 'denied' ? { returnValue: false, errorText: 'Permission denied' }
      : { returnValue: false, errorText: 'Cannot find application info' });
  // The held app info calls answered now, as the Homebrew Channel `kind` would.
  const answerHomebrew = (kind) => {
    for (const c of calls) if (c.uri === HB_INFO && !c.answered) { c.answered = true; c.answer(homebrewAnswer(kind)); }
  };
  function PalmServiceBridge() {
    this.call = (uri, payload) => {
      if ((opts.throwOn || []).indexOf(uri) !== -1) throw new Error('refused: ' + uri);
      const call = { uri, params: JSON.parse(payload), answer: (res) => this.onservicecallback(JSON.stringify(res)) };
      calls.push(call);
      this.cancel = () => { call.cancelled = true; };
      if (uri !== HB_INFO || opts.holdHomebrew) return;
      call.answered = true;
      realTimeout(() => call.answer(homebrewAnswer(homebrew)), 5);
    };
  }
  // Keys the page itself (YouTube) would get.
  const pageKeys = [];
  const { win, doc, errors } = bootPage({
    code,
    bodyClass: opts.bodyClass || 'WEB_PAGE_TYPE_BROWSE',
    xhr: GitHub,
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      enableDeArrow: false, thumbnailQuality: 'off', enableAutoLogin: false, showWhatsNew: false
    }, opts.cfg),
    storage: Object.assign({ 'foxtended-seen-version': INSTALLED }, opts.storage),
    setup(win) {
      // Set before the environment, which takes it away again in a legacy run.
      win.fetch = () => new Promise(() => { });
      realTimeout = win.setTimeout.bind(win);
      win.setTimeout = (fn, ms, ...args) => realTimeout(fn, (ms || 0) / scale, ...args);
      const clock = win.performance.now;
      win.performance.now = () => clock() * scale;
      win.requestAnimationFrame = (cb) => (held ? held.push(cb) : frame(cb));
      win.cancelAnimationFrame = () => { };
      if (homebrew !== 'none') win.PalmServiceBridge = PalmServiceBridge;
    },
    beforeEval(win) {
      if (opts.full) {
        // Refused by setItem and by plain assignment alike.
        const store = (kept, key, value) => {
          if (key === 'foxtended-update-check') throw new Error('QuotaExceededError');
          kept.setItem(key, value);
          return true;
        };
        const storage = new Proxy(win.localStorage, {
          get(kept, key) {
            if (key === 'setItem') return (name, value) => { store(kept, name, value); };
            const value = Reflect.get(kept, key);
            return typeof value === 'function' ? value.bind(kept) : value;
          },
          set: store
        });
        Object.defineProperty(win, 'localStorage', { configurable: true, get: () => storage });
      }
      win.document.addEventListener('keydown', (e) => pageKeys.push('down ' + e.keyCode));
      win.document.addEventListener('keyup', (e) => pageKeys.push('up ' + e.keyCode));
    }
  });

  const press = (code, type = 'keydown', init) => {
    trustedKey(win, code, doc.body, type, init);
  };
  const tap = (code) => { press(code, 'keydown'); press(code, 'keyup'); };
  // The remote's repeat of a key that is held.
  const hold = (code) => press(code, 'keydown', { repeat: true });
  // Another app on the screen, or this one again.
  const show = (on) => {
    Object.defineProperty(doc, 'hidden', { value: !on, configurable: true });
    doc.dispatchEvent(new win.Event('visibilitychange'));
  };
  // Away and back at once; the clock moved on, as over a night away.
  const comeBack = () => { show(false); show(true); };
  const later = (ms) => { const now = win.Date.now; win.Date.now = () => now() + ms; };
  const dialogs = () => [...doc.querySelectorAll('.foxtended-dialog')];
  const text = (sel, root = doc) => { const n = root.querySelector(sel); return n ? n.textContent : null; };
  const buttons = () => [...doc.querySelectorAll('.foxtended-dialog-btn')].map((b) => b.textContent);
  const focused = () => text('.foxtended-dialog-focused');
  const versions = () => [...doc.querySelectorAll('.foxtended-dialog-reader .foxtended-cl-version')].map((v) => v.firstChild.textContent);
  const reader = () => doc.querySelector('.foxtended-dialog-reader');
  const note = () => doc.querySelector('.foxtended-dialog-note');
  const status = () => doc.querySelector('.foxtended-dialog-status');
  const listings = () => requests.filter((u) => /repo(?:-webos22)?\.json$/.test(u));
  const changelogs = () => requests.filter((u) => u === CHANGELOG_URL);
  const toasts = () => text('.foxtended-notification-container') || '';
  const stored = () => JSON.parse(win.localStorage.getItem('foxtended-update-check'));
  // The App version row of the settings: its value is what OK does, its text the version, the last answer
  // and how to install from a computer. Async: the screen asks the TV about the Homebrew Channel as it is
  // made. The row is drawn a timer later, so a check of the drawing waits for what it shows.
  const about = async () => {
    // A window left open would take the keys.
    if (dialogs().length) press(KEY.BACK);
    const row = setting(win, '@update');
    const first = !doc.querySelector('.foxtended-ui-container');
    if (row.exists && first) await sleep(50);
    return row;
  };
  return {
    win, doc, errors, requests, calls, routes, pageKeys, press, tap, hold, show, comeBack, later, dialogs, text, buttons, focused, versions,
    reader, note, status, listings, listingReads, changelogs, toasts, stored, about, answerHomebrew, draw
  };
}

// Waits for the launch check (0.3 s) and the window it may open, with the first 0.7 s of that, in which it takes no OK.
const settle = async (env, cond) => { if (cond) { await waitFor(cond); await sleep(20); } else await sleep(500); };
const callsTo = (env, uri) => env.calls.filter((c) => c.uri === uri);
const visible = (n) => !!n && n.style.display !== 'none';

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  // ---- A newer release, the Homebrew Channel installed ----
  {
    const env = boot();
    await sleep(100);
    t(n('nothing is asked right after the start'), env.listings().length === 0, env.requests.join(' '));
    await settle(env, () => env.dialogs().length === 1 && env.versions().length > 0);
    t(n('the listing of this build is read'), env.listings().length === 1 && env.listings()[0] === LISTING_URL,
      env.listings().join(' '));
    const s = env.stored() || {};
    t(n('the check is stored with the package'), s.latest === '99.0.0' && Date.now() - s.at < 5000 &&
      s.ipk && s.ipk.url === IPK && s.ipk.sha256 === SHA, JSON.stringify(s));
    t(n('an Update available window opens'), env.text('.foxtended-dialog-title') === 'Update available' &&
      env.text('.foxtended-dialog-subtitle') === `Version 99.0.0  ·  Current ${INSTALLED}`, env.text('.foxtended-dialog-subtitle'));
    t(n('...with Update and Skip, Update focused'), env.buttons().join() === 'Update,Skip' && env.focused() === 'Update',
      env.buttons().join() + ' / ' + env.focused());
    t(n('...and no install-from-a-computer note'), !visible(env.note()));
    t(n('the notes are those since the installed version, up to the listed one'),
      env.versions().join() === '99.0.0,98.0.0', env.versions().join());
    const tags = [...env.doc.querySelectorAll('.foxtended-dialog-reader .foxtended-cl-tag')].map((x) => x.textContent);
    t(n('...each tagged newer'), tags.join() === 'newer,newer', tags.join());
    const entry = env.doc.querySelector('.foxtended-dialog-reader .foxtended-cl-entry');
    const item = entry.querySelector('.foxtended-cl-item');
    t(n('...a heading, a point and a paragraph'), env.text('.foxtended-cl-heading', entry) === 'Added' &&
      env.text('.foxtended-cl-text', entry) === 'A paragraph over two lines.', entry.textContent);
    t(n('...bold, code and a link as its text'), !!item && env.text('b', item) === 'Bold' && env.text('code', item) === 'code' &&
      item.textContent === 'Bold news with code and a link, for Search history (Settings, App), 2 * 3 * 4. carried on the next line', item && item.innerHTML);
    t(n('...a setting\'s name in italics'), !!item && [...item.querySelectorAll('i')].map((x) => x.textContent).join('|') === 'Search history|Settings, App',
      item && item.innerHTML);
    const looks = (sel, prop) => env.win.getComputedStyle(env.doc.querySelector('.foxtended-dialog ' + sel))[prop];
    const colours = [looks('.foxtended-cl-version', 'color'), looks('.foxtended-cl-tag', 'backgroundColor'), looks('.foxtended-reader', 'borderTopColor')];
    t(n('...in the colours of the Fox theme'), colours.join(' ') === 'rgb(255, 122, 26) rgb(255, 122, 26) rgba(255, 122, 26, 0.5)', colours.join(' '));
    t(n('...with the date'), env.text('.foxtended-cl-date', entry) === '  2027-01-01');

    env.pageKeys.length = 0;
    env.press(KEY.RIGHT);
    const afterRight = env.focused();
    env.press(KEY.RIGHT);
    const wrapped = env.focused();
    env.press(KEY.LEFT);
    t(n('Left and Right move between the buttons'), afterRight === 'Skip' && wrapped === 'Update' && env.focused() === 'Skip',
      [afterRight, wrapped, env.focused()].join());
    env.press(KEY.RIGHT);
    env.press(KEY.DOWN);
    env.press(KEY.DOWN);
    const down = env.reader().scrollTop;
    env.press(KEY.UP);
    t(n('Down and Up scroll the notes'), down === 80 && env.reader().scrollTop === 40, `${down} ${env.reader().scrollTop}`);
    t(n('the keys do not reach the page'), env.pageKeys.length === 0, env.pageKeys.join());

    env.tap(KEY.ENTER);
    const install = callsTo(env, INSTALL);
    t(n('OK on Update hands the package to the installer'), install.length === 1 &&
      JSON.stringify(install[0].params) === JSON.stringify({ ipkUrl: IPK, subscribe: true, ipkHash: SHA }),
    JSON.stringify(install.map((c) => c.params)));
    t(n('...and the window stays open'), env.dialogs().length === 1 && /Starting the download/.test(env.status().textContent));
    t(n('...its OK not reaching the page, down or up'), env.pageKeys.length === 0, env.pageKeys.join());
    install[0].answer({ returnValue: true, statusText: 'Downloading', progress: 42.4 });
    t(n('...with the progress shown'), env.status().textContent === 'Downloading 42%', env.status().textContent);
    env.press(KEY.ENTER);
    t(n('...Update again while it installs starts nothing'), callsTo(env, INSTALL).length === 1);
    install[0].answer({ returnValue: true, finished: true });
    t(n('...then that it is installed'), /^Installed\. The app closes now/.test(env.status().textContent), env.status().textContent);

    env.pageKeys.length = 0;
    // Held: the first press closes the window, the repeats come after it.
    env.press(KEY.BACK);
    trustedKey(env.win, KEY.BACK, env.doc.body, 'keydown', { repeat: true });
    trustedKey(env.win, KEY.BACK, env.doc.body, 'keydown', { repeat: true });
    env.press(KEY.BACK, 'keyup');
    t(n('Back closes the window'), env.dialogs().length === 0);
    t(n('...and its repeats and its key up do not reach the page'), env.pageKeys.length === 0, env.pageKeys.join());
    env.tap(KEY.BACK);
    t(n('...the next Back is the page\'s again'), env.pageKeys.join() === `down ${KEY.BACK},up ${KEY.BACK}`, env.pageKeys.join());
    t(n('the offer is remembered for this version'), env.stored().notified === '99.0.0', JSON.stringify(env.stored()));

    const a = await env.about();
    t(n('App version: the version of this build'), a.text.indexOf('You have ' + INSTALLED) === 0, a.text);
    t(n('App version: that the window installed the update'), / Installed\. The app closes now; start it again\.$/.test(a.text), a.text);
    t(n('newer release: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- Once a day, and once a day per version ----
  {
    const recent = { at: Date.now() - HOUR, latest: '99.0.0', ipk: { url: IPK }, notified: '99.0.0', notifiedAt: Date.now() - HOUR };
    const env = boot({ storage: { 'foxtended-update-check': JSON.stringify(recent) } });
    await settle(env);
    t(n('a check an hour old: the listing is not read again'), env.listings().length === 0, env.listings().join());
    t(n('...and the version already offered today is not offered again'), env.dialogs().length === 0);
    const a = await env.about();
    t(n('...while the settings still name it, with no install-from-a-computer note'), / Version 99\.0\.0 is available\.$/.test(a.text), a.text);
    t(n('App version: OK installs it'), a.value === 'Install 99.0.0', a.value);
  }
  {
    const old = { at: Date.now() - 21 * HOUR, latest: '99.0.0', notified: '99.0.0', notifiedAt: Date.now() - 21 * HOUR };
    const env = boot({ storage: { 'foxtended-update-check': JSON.stringify(old) } });
    await settle(env, () => env.dialogs().length === 1);
    t(n('a check 21 hours old: the listing is read again'), env.listings().length === 1);
    t(n('...and the version is offered again'), env.dialogs().length === 1);
  }
  for (const broken of ['5', '{"at":']) {
    const env = boot({ storage: { 'foxtended-update-check': broken } });
    await settle(env, () => env.dialogs().length === 1);
    t(n(`a stored check that is ${broken}: read as none`), env.listings().length === 1 && env.dialogs().length === 1 && env.stored().notified === '99.0.0', JSON.stringify(env.stored()));
  }
  {
    // Else it would count as just made for as long.
    const ahead = Date.now() + 1000 * HOUR;
    const env = boot({ storage: { 'foxtended-update-check': JSON.stringify({ at: ahead, latest: '99.0.0', ipk: { url: IPK }, notified: '99.0.0', notifiedAt: ahead }) } });
    await settle(env, () => env.dialogs().length === 1);
    t(n('a check and an offer ahead of the clock, the TV\'s date wrong then: both made again'), env.listings().length === 1 && env.dialogs().length === 1 &&
      Math.abs(Date.now() - env.stored().at) < MINUTE && Math.abs(Date.now() - env.stored().notifiedAt) < MINUTE, `${env.listings().length} listings, ${env.dialogs().length} windows`);
  }

  // ---- The same release, or none to be had ----
  {
    const env = boot({ listing: listing(INSTALLED) });
    await settle(env);
    t(n('the installed version listed: no window'), env.listings().length === 1 && env.dialogs().length === 0);
    const a = await env.about();
    const says = (text) => a.text.slice(-text.length - 1) === ' ' + text;
    t(n('App version: up to date, OK checks'), says(`Up to date (latest release: ${INSTALLED}).`) && a.value === 'Check now', a.value + ' ' + a.text);

    // Check now, with other listings.
    const check = async (body, text) => {
      env.routes[LISTING_URL] = body;
      a.click();
      const during = a.text;
      await waitFor(() => a.text !== during);
      return / Checking for updates\.\.\.$/.test(during) && says(text);
    };
    t(n(`${INSTALLED}.0 is the same version`), await check(listing(INSTALLED + '.0'), `Up to date (latest release: ${INSTALLED}.0).`), a.text);
    // From 0.10 on, 0.9.1 sorts after the installed version as text.
    t(n('an older release is not offered (0.9.1: numbers, not text)'), await check(listing('0.9.1'), 'Up to date (latest release: 0.9.1).'), a.text);
    const ERR = 'Could not check for updates (no connection to GitHub).';
    t(n('a server error: could not check'), await check({ status: 500 }, ERR) && a.value === 'Check now', a.text);
    t(n('no connection: could not check'), await check({ network: true }, ERR), a.text);
    t(n('no answer in time: could not check'), await check({ timeout: true }, ERR), a.text);
    t(n('a version that is not numbers: could not check'), await check(listing('1.0-beta'), ERR), a.text);
    t(n('a listing that is not JSON: could not check'), await check('<html>portal</html>', ERR), a.text);
    t(n('a listing without packages: could not check'), await check('{}', ERR), a.text);
    t(n('the last good check stays stored'), env.stored().latest === '0.9.1', JSON.stringify(env.stored()));
    t(n('Check now opens no window'), env.dialogs().length === 0);
    // A patch number with one digit more than the installed one's.
    const [major, minor, patch] = INSTALLED.split('.').map(Number);
    const NEWER = `${major}.${minor}.${patch + 10}`;
    t(n(`${NEWER} is newer than ${INSTALLED}, and offered`), await check(listing(NEWER), `Version ${NEWER} is available.`) &&
      a.value === 'Install ' + NEWER, a.value + ' ' + a.text);
  }

  // ---- The update check switched off ----
  {
    const env = boot({ cfg: { checkForUpdates: false } });
    await settle(env);
    const a = await env.about();
    t(n('check off: the listing is not read'), env.listings().length === 0);
    t(n('App version: the check is off'), / Update check is off\.$/.test(a.text), a.text);
    const box = setting(env.win, 'checkForUpdates').set(true);
    await waitFor(() => /available/.test(a.text));
    t(n('switched on: checked at once'), env.listings().length === 1 && / Version 99\.0\.0 is available\.$/.test(a.text), a.text);
    box.set(false);
    t(n('switched off again: off'), / Update check is off\.$/.test(a.text), a.text);
  }

  // ---- Two reads of the listing at once, or the check switched off during one ----
  for (const [route, how] of [[{ timeout: true }, 'no answer'], [listing('98.0.0'), 'an older answer']]) {
    const env = boot({ holdListing: true });
    await settle(env, () => env.listingReads.length === 1);
    const a = await env.about();
    a.click();
    env.listingReads[1].answer(listing('99.0.0'));
    await waitFor(() => a.value === 'Install 99.0.0');
    env.listingReads[0].answer(route);
    await sleep(100);
    t(n(`Check now during the day's check, which gets ${how} after it: what Check now found stays`),
      env.listingReads.length === 2 && a.value === 'Install 99.0.0' && / Version 99\.0\.0 is available\.$/.test(a.text), `${env.listingReads.length} ${a.value} ${a.text}`);
  }
  for (const off of [false, true]) {
    const env = boot({ holdListing: true });
    await settle(env, () => env.listingReads.length === 1);
    const a = await env.about();
    if (off) setting(env.win, 'checkForUpdates').set(false);
    env.listingReads[0].answer(listing('99.0.0'));
    await sleep(100);
    const text = a.text;
    env.win.foxtended_showOptionsPanel(false);
    await sleep(500);
    t(n(`${off ? 'switched off during a check: its answer is not shown' : '...left on (control): its answer is shown'} and ${off ? 'no' : 'the'} window opens`),
      env.dialogs().length === (off ? 0 : 1) && (off ? / Update check is off\.$/ : / Version 99\.0\.0 is available\.$/).test(text), `${env.dialogs().length} windows, ${text}`);
  }
  {
    // Switched off with a window waiting, then Check now: only the settings tell of it.
    const env = boot({ bodyClass: 'WEB_PAGE_TYPE_WATCH' });
    await settle(env, () => env.listings().length === 1);
    const a = await env.about();
    setting(env.win, 'checkForUpdates').set(false);
    a.click();
    const found = await waitFor(() => a.value === 'Install 99.0.0');
    env.win.foxtended_showOptionsPanel(false);
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await sleep(500);
    t(n('switched off while its window waits, then Check now: no window'), found && env.dialogs().length === 0, `${found} ${env.dialogs().length}`);
  }
  {
    // The same before the TV told of the Homebrew Channel, so that no window waits yet.
    const env = boot({ holdHomebrew: true });
    await settle(env, () => callsTo(env, HB_INFO).length === 1);
    const a = await env.about();
    setting(env.win, 'checkForUpdates').set(false);
    a.click();
    const found = await waitFor(() => / Version 99\.0\.0 is available\.$/.test(a.text));
    env.win.foxtended_showOptionsPanel(false);
    env.answerHomebrew('yes');
    await sleep(500);
    t(n('...nor as the Homebrew Channel answers later'), found && env.dialogs().length === 0, `${found} ${env.dialogs().length}`);
  }
  {
    // An install reads an old listing again first.
    const env = boot({ holdListing: true, storage: { 'foxtended-update-check': JSON.stringify({ at: Date.now() - HOUR, latest: '99.0.0', ipk: { url: IPK, sha256: SHA } }) } });
    await settle(env, () => env.dialogs().length === 1);
    const a = await env.about();
    a.click();
    const asked = env.listingReads.length === 1 && callsTo(env, INSTALL).length === 0;
    setting(env.win, 'checkForUpdates').set(false);
    env.listingReads[0].answer(listing('99.0.0'));
    await sleep(50);
    t(n('switched off as an install begins: it goes on'), asked && callsTo(env, INSTALL).length === 1, `${asked} ${callsTo(env, INSTALL).length} installs, ${a.text}`);
  }

  // ---- The app back on the screen ----
  const HALF_MINUTE = 30 * 1000 / SCALE;
  const readBefore = (ago, latest) => ({ 'foxtended-update-check': JSON.stringify({ at: Date.now() - ago, latest, ipk: { url: IPK, sha256: SHA } }) });
  {
    const env = boot({ storage: readBefore(HOUR, INSTALLED) });
    await settle(env);
    env.comeBack();
    await sleep(HALF_MINUTE * 1.5);
    t(n('back on the screen the same day: the listing is not read again'), env.listings().length === 0);
    env.later(20 * HOUR);
    env.comeBack();
    env.show(false);
    await sleep(HALF_MINUTE * 1.5);
    const away = env.listings().length;
    env.comeBack();
    env.comeBack();
    await sleep(HALF_MINUTE * 0.9);
    const early = env.listings().length;
    await settle(env, () => env.dialogs().length === 1);
    t(n('...a day later: read once, half a minute after it is back'), away === 0 && early === 0 && env.listings().length === 1, `${away}, ${early}, ${env.listings().length} listings`);
    t(n('...and what is new offered'), env.text('.foxtended-dialog-subtitle') === `Version 99.0.0  ·  Current ${INSTALLED}`, env.text('.foxtended-dialog-subtitle'));

    // The window left open over the night.
    const closed = async () => { env.press(KEY.BACK); const gone = env.dialogs().length === 0; await sleep(6000 / SCALE); return gone && env.dialogs().length === 0; };
    env.later(21 * HOUR);
    env.comeBack();
    await waitFor(() => env.listings().length === 2);
    await sleep(50);
    t(n('left open over the night, the window does not come back as it is closed'), env.dialogs().length === 1 && await closed(), env.dialogs().length + ' windows');
    env.later(2 * HOUR);
    env.comeBack();
    await sleep(HALF_MINUTE * 1.5);
    t(n('...nor two hours later'), env.dialogs().length === 0 && env.listings().length === 2, `${env.dialogs().length} windows, ${env.listings().length} listings`);
    env.later(19 * HOUR);
    env.comeBack();
    await waitFor(() => env.dialogs().length === 1);
    t(n('...but the next day'), env.dialogs().length === 1 && env.listings().length === 3, `${env.dialogs().length} windows, ${env.listings().length} listings`);
    env.routes[LISTING_URL] = { network: true };
    env.later(21 * HOUR);
    env.comeBack();
    await waitFor(() => env.listings().length === 4);
    await sleep(20);
    const a = await env.about();
    t(n('...a look that finds no network takes nothing known away'), env.listings().length === 4 && a.value === 'Install 99.0.0', `${env.listings().length} listings, ${a.value} ${a.text}`);
    t(n('back on the screen: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // One offer waits through a video, however often the app came back: each looks at the page every 2 s.
    const env = boot({ bodyClass: 'WEB_PAGE_TYPE_WATCH', storage: readBefore(HOUR, '99.0.0') });
    let looks = 0;
    const find = env.doc.querySelector;
    env.doc.querySelector = function (selector) {
      if (selector === '.foxtended-ui-container') looks++;
      return find.apply(this, arguments);
    };
    const inAMinute = async () => { looks = 0; await sleep(60 * 1000 / SCALE); return looks; };
    await settle(env);
    const first = await inAMinute();
    for (let i = 0; i < 3; i++) {
      env.comeBack();
      await sleep(HALF_MINUTE * 1.2);
    }
    const last = await inAMinute();
    t(n('the app away and back during a video: still one offer waits'), first === 30 && last === 30 && callsTo(env, HB_INFO).length === 4, `${first}, ${last} looks`);
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await settle(env, () => env.dialogs().length === 1);
    const opened = env.dialogs().length;
    env.press(KEY.BACK);
    await sleep(6000 / SCALE);
    t(n('...and one window opens'), opened === 1 && env.dialogs().length === 0, `${opened}, ${env.dialogs().length} windows`);
  }
  {
    const env = boot({ bodyClass: 'WEB_PAGE_TYPE_WATCH' });
    await settle(env, () => env.listings().length === 1);
    // After a failed install the listing is read again.
    (await env.about()).click();
    callsTo(env, INSTALL)[0].answer({ returnValue: false, errorText: 'Not found' });
    env.win.foxtended_showOptionsPanel(false);
    env.routes[LISTING_URL] = listing(INSTALLED);
    env.comeBack();
    await waitFor(() => env.listings().length === 2);
    await sleep(20);
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await sleep(500);
    t(n('a release taken back while its window waits is not offered'), env.listings().length === 2 && env.dialogs().length === 0, `${env.listings().length} listings, ${env.dialogs().length} windows`);
  }
  {
    const env = boot({ full: true });
    await settle(env, () => env.dialogs().length === 1);
    env.press(KEY.BACK);
    env.comeBack();
    await sleep(HALF_MINUTE * 1.5);
    t(n('no room in the storage: back on the screen the same day, neither read nor offered again'), env.stored() === null &&
      env.listings().length === 1 && env.dialogs().length === 0, `${env.listings().length} listings, ${env.dialogs().length} windows`);
  }
  {
    const env = boot();
    await settle(env, () => env.dialogs().length === 1);
    env.press(KEY.ENTER);
    callsTo(env, INSTALL)[0].answer({ returnValue: false, errorText: 'Bad hash' });
    env.press(KEY.BACK);
    env.comeBack();
    await waitFor(() => env.listings().length === 2);
    const a = await env.about();
    t(n('back on the screen after a failed install: the listing read again, how it ended still told'), env.listings().length === 2 && env.dialogs().length === 0 &&
      a.value === 'Install 99.0.0' && / Could not install: Bad hash\. /.test(a.text), `${env.listings().length} listings, ${a.value} ${a.text}`);
  }
  for (const [when, hours, version, found] of [['the next day', 21, '99.0.0'], ['a newer version an hour later', 1, '99.0.1'], ['a newer version found before it failed', 21, '99.0.1', true]]) {
    const env = boot();
    await settle(env, () => env.dialogs().length === 1);
    env.press(KEY.ENTER);
    const fail = () => callsTo(env, INSTALL)[0].answer({ returnValue: false, errorText: 'Bad hash' });
    if (!found) fail();
    env.press(KEY.BACK);
    env.routes[LISTING_URL] = listing(version);
    env.later(hours * HOUR);
    env.doc.body.className = 'WEB_PAGE_TYPE_WATCH';
    env.comeBack();
    await waitFor(() => env.listings().length === 2);
    await sleep(20);
    if (found) fail();
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await settle(env, () => env.dialogs().length === 1);
    t(n(`a failed install, then the window of ${when}: not about that try`), env.text('.foxtended-dialog-subtitle') === `Version ${version}  ·  Current ${INSTALLED}` &&
      !visible(env.status()) && !visible(env.note()), `${env.text('.foxtended-dialog-subtitle')}, ${env.status() && env.status().textContent}`);
    const a = await env.about();
    t(n('...nor are the settings then'), a.value === 'Install ' + version && a.text.endsWith(`. Version ${version} is available.`), `${a.value} ${a.text}`);
  }
  {
    const env = boot({ cfg: { checkForUpdates: false } });
    await settle(env);
    const a = await env.about();
    a.click();
    await waitFor(() => a.value === 'Install 99.0.0');
    env.comeBack();
    await sleep(HALF_MINUTE * 1.5);
    t(n('back on the screen with the check off: not read, and what Check now found stays'), env.listings().length === 1 && env.dialogs().length === 0 &&
      a.value === 'Install 99.0.0', `${env.listings().length} listings, ${a.value}`);
  }

  // ---- Not over a video ----
  {
    const env = boot({ bodyClass: 'WEB_PAGE_TYPE_WATCH' });
    await settle(env, () => env.listings().length === 1);
    await sleep(300);
    t(n('on a video the window waits'), env.dialogs().length === 0);
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    t(n('...and opens on the browse page'), await waitFor(() => env.dialogs().length === 1));
  }

  // ---- What the settings do while the window waits ----
  for (const [act, windows, installs] of [['installed from there', 0, 1], ['that failed to install from there', 1, 1], ['the check switched off there', 0, 0], ['only looked at there (control)', 1, 0]]) {
    const env = boot({ bodyClass: 'WEB_PAGE_TYPE_WATCH' });
    await settle(env, () => env.listings().length === 1);
    const a = await env.about();
    if (installs) a.click();
    else if (!windows) setting(env.win, 'checkForUpdates').set(false);
    if (installs && windows) callsTo(env, INSTALL)[0].answer({ returnValue: false, errorText: 'Bad hash' });
    env.win.foxtended_showOptionsPanel(false);
    const ready = !settingsOpen(env.win) && env.dialogs().length === 0;
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await sleep(300);
    t(n(`the update ${act} while its window waits: ${windows ? 'it' : 'none'} opens`), ready && env.dialogs().length === windows && callsTo(env, INSTALL).length === installs,
      `${ready ? '' : 'not ready, '}${env.dialogs().length} windows, ${callsTo(env, INSTALL).length} installs`);
    if (installs && windows) t(n('...and tells how that ended'), /^Could not install: Bad hash\. /.test(env.status().textContent), env.status().textContent);
  }

  // ---- A window that comes while the remote is in use ----
  {
    // OK held on a tile (its long press opens the tile's menu) as the offer comes.
    const env = boot({ scale: 1 });
    const installs = () => callsTo(env, INSTALL).length;
    await sleep(14500);
    env.press(KEY.ENTER);
    await sleep(500);
    env.hold(KEY.ENTER);
    await sleep(500);
    env.hold(KEY.ENTER);
    const last = Date.now();
    await sleep(1900);
    t(n('a key held as the offer comes: the window waits'), env.listings().length === 1 && callsTo(env, HB_INFO).length > 0 && env.dialogs().length === 0,
      `${env.listings().length} listings, ${env.dialogs().length} windows`);
    await waitFor(() => env.dialogs().length === 1, 3000, 1);
    const after = Date.now() - last;
    t(n('...and opens 2 s after its last repeat'), env.dialogs().length === 1 && after >= 2000 && after <= 2010, after + ' ms');
    await sleep(1000);
    env.pageKeys.length = 0;
    env.hold(KEY.ENTER);
    env.hold(KEY.ENTER);
    t(n('...a repeat of the held OK starts no install'), installs() === 0 && env.dialogs().length === 1, installs() + ' installs');
    t(n('...nor is it YouTube\'s'), env.pageKeys.length === 0, env.pageKeys.join());
    env.press(KEY.ENTER, 'keyup');
    t(n('...its release is: YouTube saw it go down'), env.pageKeys.join() === 'up ' + KEY.ENTER, env.pageKeys.join());
    env.pageKeys.length = 0;
    env.hold(KEY.BACK);
    t(n('...a repeat of Back closes nothing'), env.dialogs().length === 1);
    env.press(KEY.DOWN);
    env.hold(KEY.DOWN);
    env.hold(KEY.DOWN);
    const scrolled = env.reader() && env.reader().scrollTop;
    t(n('...the repeats of Down scroll'), scrolled === 120, scrolled);
    env.tap(KEY.ENTER);
    t(n('...a new OK installs'), installs() === 1, installs() + ' installs');
    env.press(KEY.BACK);
    env.press(KEY.DOWN, 'keyup');
    t(n('...what went down on the window comes up unseen by YouTube, the window closed too'), env.dialogs().length === 0 && env.pageKeys.length === 0,
      env.pageKeys.join());
    // Its release was missed.
    env.press(KEY.BACK);
    t(n('...a Back pressed anew is YouTube\'s'), env.pageKeys.join() === 'down ' + KEY.BACK, env.pageKeys.join());
  }
  {
    // OK pressed the moment it opens.
    const env = boot({ scale: 1 });
    const installs = () => callsTo(env, INSTALL).length;
    await waitFor(() => env.dialogs().length === 1, 20000, 1);
    const update = env.doc.querySelector('.foxtended-dialog-btn');
    env.tap(KEY.ENTER);
    update.click();
    await sleep(690);
    env.tap(KEY.ENTER);
    update.click();
    t(n('OK and the pointer in the first 0.7 s of the window: no install'), env.dialogs().length === 1 && installs() === 0, installs() + ' installs');
    t(n('...nor is the OK YouTube\'s'), env.pageKeys.length === 0, env.pageKeys.join());
    await sleep(15);
    update.click();
    t(n('...after that the pointer installs'), installs() === 1, installs() + ' installs');
  }
  {
    // A TV busy for a second as the window comes: until its first frame there is nothing to see.
    const env = boot({ scale: 1, holdFrames: true });
    const installs = () => callsTo(env, INSTALL).length;
    await waitFor(() => env.dialogs().length === 1, 20000, 1);
    await sleep(1000);
    env.tap(KEY.ENTER);
    env.draw();
    await sleep(690);
    env.tap(KEY.ENTER);
    t(n('OK in the 0.7 s after the window is first drawn: no install'), env.dialogs().length === 1 && installs() === 0, installs() + ' installs');
    await sleep(15);
    env.tap(KEY.ENTER);
    t(n('...after that OK installs'), installs() === 1, installs() + ' installs');
  }
  {
    // The Magic Remote's OK, and the one that brought the app back, which another app got.
    const env = boot({ scale: 1 });
    await sleep(14500);
    env.doc.body.dispatchEvent(new env.win.MouseEvent('mousedown', { bubbles: true }));
    await sleep(1900);
    t(n('a press of the pointer: the window waits'), env.listings().length === 1 && env.dialogs().length === 0, env.dialogs().length + ' windows');
    env.show(false);
    await sleep(10000);
    t(n('another app on the screen: it waits'), env.dialogs().length === 0, env.dialogs().length + ' windows');
    env.show(true);
    const back = Date.now();
    await waitFor(() => env.dialogs().length === 1, 5000, 1);
    const after = Date.now() - back;
    t(n('...and opens 2 s after the app is back'), env.dialogs().length === 1 && after >= 2000 && after <= 2010, after + ' ms');
  }
  {
    // The pointer in motion and the wheel are the remote in use. The app's own keys and the pointer going away by itself are not.
    const env = boot({ scale: 1 });
    const { win, doc } = env;
    const move = () => doc.body.dispatchEvent(new win.MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 7 }));
    await sleep(14500);
    move();
    await sleep(1900);
    t(n('the pointer moved: the window waits'), env.listings().length === 1 && env.dialogs().length === 0, env.dialogs().length + ' windows');
    doc.body.dispatchEvent(new win.WheelEvent('wheel', { bubbles: true, deltaY: 1 }));
    const last = Date.now();
    await sleep(1900);
    t(n('the wheel turned: it waits on'), env.dialogs().length === 0, env.dialogs().length + ' windows');
    move();
    env.press(38, 'keydown', { props: { __foxtendedSynthetic: true } });
    env.press(1537);
    await waitFor(() => env.dialogs().length === 1, 5000, 1);
    const after = Date.now() - last;
    t(n('...and opens 2 s after the wheel: a pointer at rest, one that goes away and the app\'s own key do not hold it up'), env.dialogs().length === 1 && after >= 2000 && after <= 2010, after + ' ms');
    env.press(KEY.DOWN);
    env.press(KEY.BACK);
    t(n('...no page errors'), env.dialogs().length === 0 && env.errors.length === 0, env.errors.join(' | '));
  }

  {
    // Menus go darker: a window over the dark page keeps its keys from the page, and they bring the light all the same.
    const env = boot({ scale: 1, cfg: { dimIdleMenus: '15' } });
    const layer = () => { const el = env.doc.getElementById('foxtended-dim-overlay'); return el ? el.style.display : 'none'; };
    await sleep(17500);
    const dark = layer();
    env.press(KEY.DOWN);
    t(n('a key that a window over the dark page keeps brings the light'), env.dialogs().length === 1 && dark === 'block' && layer() === 'none' && env.pageKeys.length === 0,
      `${env.dialogs().length} windows, ${dark}, ${layer()}, ${env.pageKeys.join()}`);
  }

  // ---- Without the Homebrew Channel ----
  {
    const env = boot({ homebrew: 'no' });
    await settle(env, () => env.dialogs().length === 1);
    t(n('no Homebrew Channel: OK alone'), env.buttons().join() === 'OK', env.buttons().join());
    const txt = env.note() ? env.note().textContent : '';
    t(n('...and a note to install from a computer'), visible(env.note()) &&
      txt.indexOf('The Homebrew Channel is not installed on this TV, so the app cannot install 99.0.0 itself') === 0 &&
      txt.indexOf(RELEASE_PAGE) !== -1, txt);
    env.press(KEY.ENTER);
    t(n('...OK closes it'), env.dialogs().length === 0 && callsTo(env, INSTALL).length === 0);
    const a = await env.about();
    await waitFor(() => a.value === 'Check now');
    t(n('App version: nothing to install, the note instead'), a.value === 'Check now' && a.text.slice(-txt.length) === txt, a.text);
  }
  {
    const env = boot({ homebrew: 'denied' });
    await settle(env, () => env.dialogs().length === 1);
    t(n('the TV will not say: Update offered, with the note'), env.buttons().join() === 'Update,Skip' &&
      visible(env.note()) && /^Without the Homebrew Channel, install 99\.0\.0 from a computer/.test(env.note().textContent),
    env.buttons().join() + ' / ' + (env.note() && env.note().textContent));
    env.press(KEY.RIGHT);
    env.press(KEY.ENTER);
    t(n('...Skip closes it'), env.dialogs().length === 0 && callsTo(env, INSTALL).length === 0);
  }
  {
    const env = boot({ homebrew: 'none' });
    await settle(env, () => env.dialogs().length === 1);
    t(n('no service bridge: OK alone, and why'), env.buttons().join() === 'OK' &&
      /^This TV does not let the app install updates/.test(env.note().textContent), env.note() && env.note().textContent);
    env.press(KEY.ENTER);
    t(n('without a bridge: no Open in browser'), settingRows(env.win).filter((r) => r.value === 'Scan the code').length === 2 &&
      !settingRows(env.win).some((r) => r.value === 'Open in browser'));
    t(n('no bridge: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- The About tab before the TV says whether the Homebrew Channel is there ----
  // A newer release is known, the app info call waits for the test's answer: until
  // then the tab must not say how to install without the Homebrew Channel.
  for (const kind of ['yes', 'no']) {
    const now = Date.now();
    const env = boot({
      holdHomebrew: true,
      storage: { 'foxtended-update-check': JSON.stringify({ at: now, latest: '99.0.0', ipk: { url: IPK, sha256: SHA }, notified: '99.0.0', notifiedAt: now }) }
    });
    await sleep(500);
    const a = await env.about();
    const asked = callsTo(env, HB_INFO).length > 0;
    t(n(`App version, the Homebrew Channel not answered yet (${kind}): the release is shown, no install-from-a-computer note yet`), asked &&
      / Version 99\.0\.0 is available\.$/.test(a.text), a.text);
    env.answerHomebrew(kind);
    if (kind === 'yes') {
      env.win.foxtended_showOptionsPanel(false); // it shows the same as before: opened again, it is drawn with the answer
      t(n('...answered yes: OK installs it, no note'), a.value === 'Install 99.0.0' && / Version 99\.0\.0 is available\.$/.test(a.text), a.value + ' ' + a.text);
    } else {
      await waitFor(() => a.value === 'Check now');
      t(n('...answered no: the note that it is not installed, nothing to install'), a.value === 'Check now' &&
        /is available\. The Homebrew Channel is not installed on this TV/.test(a.text), a.value + ' ' + a.text);
    }
    t(n(`...no page errors (${kind})`), env.errors.length === 0, env.errors.join(' | '));
  }

  {
    // The install fails before the TV answers: the error has the general note.
    const now = Date.now();
    const env = boot({
      holdHomebrew: true,
      storage: { 'foxtended-update-check': JSON.stringify({ at: now, latest: '99.0.0', ipk: { url: IPK, sha256: SHA }, notified: '99.0.0', notifiedAt: now }) }
    });
    await sleep(500);
    const a = await env.about();
    t(n('App version, not answered yet: the install is offered, no note'), a.value === 'Install 99.0.0' && / is available\.$/.test(a.text), a.value + ' ' + a.text);
    a.click();
    const call = callsTo(env, INSTALL)[0];
    if (call) call.answer({ returnValue: false, errorText: 'Bad hash' });
    await waitFor(() => /Could not install/.test(a.text));
    t(n('...the install fails: why, and the note'), !!call &&
      /Could not install: Bad hash\..* Without the Homebrew Channel, install 99\.0\.0/.test(a.text), a.text);
    env.answerHomebrew('no');
    await waitFor(() => /is not installed on this TV/.test(a.text));
    t(n('...answered no afterwards: the note that it is not installed'), /The Homebrew Channel is not installed on this TV/.test(a.text), a.text);
  }

  // ---- A package that is not https ----
  {
    const env = boot({ listing: listing('99.0.0', { ipkUrl: 'http://example.com/a.ipk' }) });
    await settle(env, () => env.dialogs().length === 1);
    t(n('a package not on https is not installed: OK alone'), env.buttons().join() === 'OK' && env.stored().ipk === null,
      env.buttons().join() + ' ' + JSON.stringify(env.stored()));
    t(n('...with the note shown'), visible(env.note()));
  }

  // ---- The installer refusing, and one installation for the window and the settings ----
  {
    const env = boot();
    const installs = () => callsTo(env, INSTALL);
    await settle(env, () => env.dialogs().length === 1);
    env.press(KEY.ENTER);
    installs()[0].answer({ returnValue: false, errorText: 'Bad hash' });
    t(n('a refused install says why'), env.status().textContent ===
      'Could not install: Bad hash. Install it from a computer instead.', env.status().textContent);
    t(n('...and shows the note'), visible(env.note()));

    // The fault may be in the listing: another package under the same version, or a newer version by now.
    env.routes[LISTING_URL] = listing('99.0.1', { ipkUrl: NEXT_IPK });
    env.press(KEY.ENTER);
    env.press(KEY.ENTER);
    t(n('...Update pressed again: the listing is read again first'), installs().length === 1 && env.listings().length === 2 &&
      env.status().textContent === 'Starting the download...', `${installs().length} installs, ${env.listings().length} listings, ${env.status().textContent}`);
    await waitFor(() => installs().length > 1);
    await sleep(20);
    t(n('...then what it names now is installed, once'), installs().length === 2 && installs()[1].params.ipkUrl === NEXT_IPK,
      JSON.stringify(installs().map((c) => c.params.ipkUrl)));
    t(n('...and the window names it'), env.text('.foxtended-dialog-subtitle') === `Version 99.0.1  ·  Current ${INSTALLED}`, env.text('.foxtended-dialog-subtitle'));

    // The window closed, the download goes on.
    installs()[1].answer({ returnValue: true, statusText: 'Downloading', progress: 10 });
    env.press(KEY.BACK);
    const a = await env.about();
    t(n('App version: the progress of what the window started'), / Downloading 10%$/.test(a.text), a.text);
    a.click();
    await sleep(50);
    t(n('App version: OK meanwhile starts no second one'), installs().length === 2, installs().length + ' installs');
    installs()[1].answer({ returnValue: true, progress: 60 });
    await waitFor(() => /Installing 60%/.test(a.text));
    t(n('App version: ...and the progress goes on'), / Installing 60%$/.test(a.text), a.text);
    for (const on of [false, true]) setting(env.win, 'checkForUpdates').set(on);
    const offers = a.value;
    a.click();
    await sleep(20);
    t(n('App version: ...also over checks meanwhile'), offers === 'Check now' && env.listings().length === 4 && / Installing 60%$/.test(a.text), `${offers}, ${env.listings().length} listings, ${a.text}`);
    installs()[1].answer({ returnValue: false });
    await waitFor(() => /Could not install/.test(a.text));
    t(n('App version: a refusal, and the note'), /Could not install: the Homebrew Channel refused the request.*install 99\.0\.1 from a computer/.test(a.text), a.text);
    a.click().click();
    await waitFor(() => installs().length > 2);
    await sleep(20);
    t(n('App version: it can be tried again, pressed twice and installed once'), installs().length === 3 && installs()[2].params.ipkUrl === NEXT_IPK &&
      env.listings().length === 5, `${installs().length} installs, ${env.listings().length} listings`);
    t(n('one installation: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- The Homebrew Channel falling silent ----
  {
    const env = boot();
    const installs = () => callsTo(env, INSTALL);
    const SILENT = 'Could not install: the Homebrew Channel stopped answering. Try again, or install it from a computer instead.';
    await settle(env, () => env.dialogs().length === 1);
    env.press(KEY.ENTER);
    const first = installs()[0];
    await sleep(115 * 1000 / SCALE);
    first.answer({ returnValue: true, statusText: 'Downloading', progress: 40 });
    await sleep(115 * 1000 / SCALE);
    t(n('a word from the installer every 115 s: the install goes on'), env.status().textContent === 'Downloading 40%' && !first.cancelled, env.status().textContent);
    await waitFor(() => env.status().textContent !== 'Downloading 40%', 20 * 1000 / SCALE);
    t(n('...two minutes without one: it has stopped, and the note'), env.status().textContent === SILENT && visible(env.note()), env.status().textContent);
    t(n('...and the call is given up'), first.cancelled === true);
    first.answer({ returnValue: true, statusText: 'Downloading', progress: 50 });
    t(n('...what it still says is not heard'), env.status().textContent === SILENT, env.status().textContent);
    env.press(KEY.ENTER);
    await waitFor(() => installs().length > 1);
    t(n('...Update starts anew'), installs().length === 2 && installs()[1].params.ipkUrl === IPK, installs().length + ' installs');
    first.answer({ returnValue: false, errorText: 'late' });
    t(n('...the first one\'s end not taken for its own'), env.status().textContent === 'Starting the download...', env.status().textContent);
    if (installs()[1]) installs()[1].answer({ returnValue: true, finished: true });
    await sleep(140 * 1000 / SCALE);
    t(n('...and once it is installed, silence is no fault'), /^Installed\./.test(env.status().textContent), env.status().textContent);
  }

  // ---- An install from a listing read earlier ----
  {
    const read = (ago) => ({ 'foxtended-update-check': JSON.stringify({ at: Date.now() - ago, latest: '99.0.0', ipk: { url: IPK, sha256: SHA } }) });
    const now = listing('99.0.1', { ipkUrl: NEXT_IPK });
    const STARTS = 'Starting the download...';
    // [what, how long ago, the listing now, listings read, the package installed, what the window says, the version it names, what OK does in the settings then]
    for (const [what, ago, answer, asked, package_, says, named, value] of [
      ['9 minutes ago: not read again', 9 * MINUTE, now, 0, IPK, STARTS, '99.0.0', 'Install 99.0.0'],
      ['11 minutes ago: read again, the newer one installed', 11 * MINUTE, now, 1, NEXT_IPK, STARTS, '99.0.1', 'Install 99.0.1'],
      ['11 minutes ago, no answer now: the one known', 11 * MINUTE, { network: true }, 1, IPK, STARTS, '99.0.0', 'Install 99.0.0'],
      ['11 minutes ago, no package in it now: none', 11 * MINUTE, listing('99.0.1', { ipkUrl: undefined }), 1, undefined, 'No package to install in the listing.', '99.0.1', 'Check now'],
      ['11 minutes ago, nothing newer by now: none', 11 * MINUTE, listing(INSTALLED), 1, undefined, `Up to date (latest release: ${INSTALLED}).`, '99.0.0', 'Check now']
    ]) {
      const env = boot({ storage: read(ago), listing: answer });
      await settle(env, () => env.dialogs().length === 1);
      const before = env.listings().length;
      env.press(KEY.ENTER);
      await sleep(30);
      const packages = callsTo(env, INSTALL).map((c) => c.params.ipkUrl);
      t(n('a listing read ' + what), before === 0 && env.listings().length === asked && packages.length === (package_ ? 1 : 0) && packages[0] === package_ &&
        env.status().textContent === says, `${before} then ${env.listings().length} listings, ${packages.join()}, ${env.status().textContent}`);
      const title = env.text('.foxtended-dialog-subtitle');
      const a = await env.about();
      t(n(`...the window names ${named}, OK in the settings: ${value}`), title === `Version ${named}  ·  Current ${INSTALLED}` && a.value === value, `${title}, ${a.value}`);
      if (package_) continue;
      env.routes[LISTING_URL] = listing('99.0.2');
      a.click();
      await waitFor(() => a.value === 'Install 99.0.2');
      t(n('...which finds the next one'), / Version 99\.0\.2 is available\.$/.test(a.text), a.text);
    }
  }

  // ---- The pages opened in the browser ----
  {
    const env = boot({ listing: listing(INSTALLED) });
    await settle(env);
    const open = ['@kofi', '@github'].map((key) => setting(env.win, key));
    t(n('both pages can be opened in the browser'), open.every((row) => row.value === 'Open in browser'));
    open[0].click();
    const launch = callsTo(env, LAUNCH);
    t(n('Open in Browser starts the browser at the Ko-fi page'), launch.length === 1 &&
      JSON.stringify(launch[0].params) === JSON.stringify({ id: 'com.webos.app.browser', params: { target: 'https://ko-fi.com/foxi69' } }),
    JSON.stringify(launch.map((c) => c.params)));
    launch[0].answer({ returnValue: false });
    t(n('...and says so when it cannot'), /Could not open the browser on this TV/.test(env.toasts()), env.toasts());
    open[1].click();
    t(n('the project page too'), callsTo(env, LAUNCH)[1].params.params.target === 'https://github.com/foxi69/youtube-webos');
  }

  // ---- A firmware that refuses the service calls ----
  {
    const env = boot({ throwOn: [INSTALL, LAUNCH] });
    await settle(env, () => env.dialogs().length === 1);
    env.press(KEY.ENTER);
    t(n('the installer call refused: install from a computer'), /^This TV does not let the app reach the Homebrew Channel installer/
      .test(env.status().textContent) && visible(env.note()), env.status().textContent);
    env.press(KEY.RIGHT);
    env.press(KEY.ENTER);
    await env.about();
    setting(env.win, '@kofi').click();
    t(n('the browser call refused: a toast'), /Could not open the browser on this TV/.test(env.toasts()), env.toasts());
    t(n('refused calls: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- Release notes that cannot be had, then can ----
  {
    const env = boot({
      cfg: { showWhatsNew: true }, changelog: { status: 500 },
      storage: { 'foxtended-seen-version': '0.9.1' }
    });
    await settle(env, () => env.dialogs().length === 1 && !/Loading/.test(env.reader().textContent));
    t(n('What\'s New first, its notes failing'), /^What's new in /.test(env.text('.foxtended-dialog-title')) &&
      env.reader().textContent === 'The release notes could not be loaded (no connection to GitHub).', env.reader().textContent);
    // The update offer comes while What's New is open: it waits.
    await waitFor(() => env.listings().length === 1);
    await sleep(150);
    t(n('...the Update window waiting for it to close'), env.dialogs().length === 1 &&
      /^What's new in /.test(env.text('.foxtended-dialog-title')));
    env.routes[CHANGELOG_URL] = CHANGELOG;
    env.press(KEY.ENTER);
    await waitFor(() => env.dialogs().length === 1 && env.versions().length > 0);
    t(n('the Update window after it reads the notes again'), env.text('.foxtended-dialog-title') === 'Update available' &&
      env.changelogs().length === 2 && env.versions().join() === '99.0.0,98.0.0', env.changelogs().length + ' ' + env.versions().join());
  }
  {
    const env = boot({ changelog: '<html>a captive portal</html>' });
    await settle(env, () => env.dialogs().length === 1 && !/Loading/.test(env.reader().textContent));
    t(n('notes that are not a changelog: could not be loaded'),
      env.reader().textContent === 'The release notes could not be loaded (no connection to GitHub).', env.reader().textContent);
  }
  {
    const env = boot({ changelog: `## [${INSTALLED}]\n\n+ Only this.\n` });
    await settle(env, () => env.dialogs().length === 1 && !/Loading/.test(env.reader().textContent));
    t(n('no notes for the new version yet'), env.reader().textContent === 'No release notes for 99.0.0 yet.', env.reader().textContent);
  }

  // ---- What's New: the installed version's notes ----
  {
    const env = boot({ cfg: { showWhatsNew: true }, listing: listing(INSTALLED), storage: { 'foxtended-seen-version': '0.9.1' } });
    await settle(env, () => env.dialogs().length === 1 && env.versions().length > 0);
    t(n('What\'s New: title and the version updated from'), env.text('.foxtended-dialog-title') === `What's new in ${INSTALLED}` &&
      env.text('.foxtended-dialog-subtitle') === 'Updated from 0.9.1', env.text('.foxtended-dialog-subtitle'));
    t(n('What\'s New: the installed version\'s notes only, tagged installed'), env.versions().join() === INSTALLED &&
      !!env.doc.querySelector('.foxtended-dialog-reader .foxtended-cl-entry.foxtended-cl-installed') &&
      env.text('.foxtended-dialog-reader .foxtended-cl-tag') === 'installed', env.versions().join());
    t(n('What\'s New: OK alone'), env.buttons().join() === 'OK');
    env.pageKeys.length = 0;
    env.tap(KEY.ENTER);
    t(n('What\'s New: OK closes it, its key up kept from the page'), env.dialogs().length === 0 && env.pageKeys.length === 0,
      env.pageKeys.join());
  }
  {
    // Settings of its own but no seen version: an update from before 0.9.
    const env = boot({
      cfg: { showWhatsNew: true }, listing: listing(INSTALLED), changelog: '## [0.0.1]\n\n+ x\n',
      storage: { 'foxtended-seen-version': '' }
    });
    await settle(env, () => env.dialogs().length === 1 && !/Loading/.test(env.reader().textContent));
    t(n('What\'s New: no version updated from'), env.dialogs().length === 1 && !env.doc.querySelector('.foxtended-dialog-subtitle'));
    t(n('What\'s New: no notes for this version'), env.reader().textContent === `No release notes for ${INSTALLED}.`,
      env.reader().textContent);
  }
});
