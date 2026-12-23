/**
 * The update check and the About tab (src/about.js), end to end in the
 * bundle: the release listing read from GitHub, the version compared with the
 * installed one, the "Update available" window (its buttons, keys, release
 * notes and install through the Homebrew Channel), what the About tab says
 * for a newer, the same or no release, and What's New's own notes.
 *
 *   node bench/about-test.cjs <bundle> [legacy|modern]
 *
 * whats-new-test covers when What's New opens; until this test nothing read
 * a listing, opened the Update window with notes in it or installed from it.
 * GitHub (XMLHttpRequest) and the webOS services (PalmServiceBridge) are
 * fakes: the installer answers only when the test makes it. The page's timers
 * run 50 times faster, so the 15 s wait after the start is 0.3 s.
 */
const fs = require('fs');
const { ROOT, createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait: sleep, stepTime, until: waitFor, setting, settingRows } = require('./harness.cjs');

// `modern`: the bundle, in a Chrome 87 environment
// with a webOS 23 user agent, instead of a Chrome 38 one.
const { modern } = flavorFromArgs();
const code = readBundle();
const INSTALLED = JSON.parse(fs.readFileSync(ROOT + '/package.json', 'utf8')).version;

const RAW = 'https://raw.githubusercontent.com/foxi69/youtube-webos/main/';
const LISTING_URL = RAW + 'repo.json';
const CHANGELOG_URL = RAW + 'CHANGELOG.md';
const IPK = 'https://example.com/youtube-webos_99.0.0.ipk';
const SHA = 'ab'.repeat(32);
const RELEASE_PAGE = 'github.com/foxi69/youtube-webos/releases/latest';
const HB_INFO = 'luna://com.webos.applicationManager/getAppInfo';
const INSTALL = 'luna://org.webosbrew.hbchannel.service/install';
const LAUNCH = 'luna://com.webos.applicationManager/launch';
const KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 461, GREEN: 404 };
const SCALE = 50;
const HOUR = 3600 * 1000;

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
 * The bundle on a page. opts: cfg, storage, bodyClass, listing (the body, or
 * { status }), changelog (likewise), homebrew ('yes', 'no', 'denied', or
 * 'none' for no service bridge at all), throwOn (services whose call throws),
 * holdHomebrew (the Homebrew Channel's app info is answered only when the
 * test calls answerHomebrew()).
 */
function boot(opts = {}) {
  const routes = { [LISTING_URL]: 'listing' in opts ? opts.listing : listing('99.0.0'), [CHANGELOG_URL]: opts.changelog || CHANGELOG };
  const requests = [];
  const GitHub = class {
    open(method, url) { this.url = String(url); }
    send() {
      requests.push(this.url);
      if (!(this.url in routes)) return; // anything else: never answers
      const route = routes[this.url];
      setTimeout(() => {
        if (route && route.network) { if (this.onerror) this.onerror(); return; }
        if (route && route.timeout) { if (this.ontimeout) this.ontimeout(); return; }
        this.status = route && route.status ? route.status : 200;
        this.responseText = typeof route === 'string' ? route : '';
        if (this.onload) this.onload();
      }, 5);
    }
    setRequestHeader() { } getResponseHeader() { return null; } getAllResponseHeaders() { return ''; }
    addEventListener() { } abort() { }
  };
  let realTimeout;

  // The webOS services: every call is kept; the Homebrew Channel's app info
  // is answered at once, the others when the test calls answer().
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
      win.setTimeout = (fn, ms, ...args) => realTimeout(fn, (ms || 0) / SCALE, ...args);
      win.requestAnimationFrame = (cb) => realTimeout(() => cb(Date.now()), 0);
      win.cancelAnimationFrame = () => { };
      if (homebrew !== 'none') win.PalmServiceBridge = PalmServiceBridge;
    },
    beforeEval(win) {
      win.document.addEventListener('keydown', (e) => pageKeys.push('down ' + e.keyCode));
      win.document.addEventListener('keyup', (e) => pageKeys.push('up ' + e.keyCode));
    }
  });

  const press = (code, type = 'keydown') => {
    trustedKey(win, code, doc.body, type);
  };
  const tap = (code) => { press(code, 'keydown'); press(code, 'keyup'); };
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
  // and how to install from a computer. The screen asks the TV about the Homebrew Channel as it is made:
  // async, so the answer is in before the row is read. It is drawn a timer later, which a busy machine runs
  // after any wait of so many ms: a check that needs the drawing waits for what it shows.
  const about = async () => {
    // A window left open would take the keys.
    if (dialogs().length) press(KEY.BACK);
    const row = setting(win, '@update');
    const first = !doc.querySelector('.foxtended-ui-container');
    if (row.exists && first) await sleep(50);
    return row;
  };
  return {
    win, doc, errors, requests, calls, routes, pageKeys, press, tap, dialogs, text, buttons, focused, versions,
    reader, note, status, listings, changelogs, toasts, stored, about, answerHomebrew
  };
}

// Waits for the launch check (0.3 s) and the window it may open.
const settle = async (env, cond) => { if (cond) await waitFor(cond); else await sleep(500); };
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
    t(n('App version: the newer version is named, with no install-from-a-computer note'), / Version 99\.0\.0 is available\.$/.test(a.text), a.text);
    t(n('App version: OK installs it'), a.value === 'Install 99.0.0', a.value);
    t(n('App version: the version of this build'), a.text.indexOf('You have ' + INSTALLED) === 0, a.text);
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
    t(n('...while the settings still name it'), / Version 99\.0\.0 is available\.$/.test(a.text), a.text);
  }
  {
    const old = { at: Date.now() - 21 * HOUR, latest: '99.0.0', notified: '99.0.0', notifiedAt: Date.now() - 21 * HOUR };
    const env = boot({ storage: { 'foxtended-update-check': JSON.stringify(old) } });
    await settle(env, () => env.dialogs().length === 1);
    t(n('a check 21 hours old: the listing is read again'), env.listings().length === 1);
    t(n('...and the version is offered again'), env.dialogs().length === 1);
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

  // ---- Not over a video ----
  {
    const env = boot({ bodyClass: 'WEB_PAGE_TYPE_WATCH' });
    await settle(env, () => env.listings().length === 1);
    await sleep(300);
    t(n('on a video the window waits'), env.dialogs().length === 0);
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    t(n('...and opens on the browse page'), await waitFor(() => env.dialogs().length === 1));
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
  // A newer release already known (checked and offered earlier today), so the
  // tab has the release at once; the app info call is held until the test
  // answers it. Until then the tab must not tell a TV that has the Homebrew
  // Channel to install the update without it.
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
    // The install fails before the TV answers: the note the error points to
    // is there, the general one until the answer.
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

  // ---- The installer refusing, and installing from the settings ----
  {
    const env = boot();
    await settle(env, () => env.dialogs().length === 1);
    env.press(KEY.ENTER);
    callsTo(env, INSTALL)[0].answer({ returnValue: false, errorText: 'Bad hash' });
    t(n('a refused install says why'), env.status().textContent ===
      'Could not install: Bad hash. Install it from a computer instead.', env.status().textContent);
    t(n('...and shows the note'), visible(env.note()));
    env.press(KEY.ENTER);
    t(n('...Update can be pressed again'), callsTo(env, INSTALL).length === 2);
    env.press(KEY.BACK);

    const a = await env.about();
    a.click().click();
    const call = callsTo(env, INSTALL)[2];
    t(n('App version: pressed twice, installed once'), callsTo(env, INSTALL).length === 3);
    t(n('App version: the package is handed over'), !!call && call.params.ipkUrl === IPK);
    call.answer({ returnValue: true, progress: 10 });
    await waitFor(() => /Installing 10%/.test(a.text));
    t(n('App version: its progress'), / Installing 10%$/.test(a.text), a.text);
    call.answer({ returnValue: false });
    await waitFor(() => /Could not install/.test(a.text));
    t(n('App version: a refusal, and the note'), /Could not install: the Homebrew Channel refused the request.*install 99\.0\.0 from a computer/.test(a.text), a.text);
    a.click();
    t(n('App version: it can be tried again'), callsTo(env, INSTALL).length === 4);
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
