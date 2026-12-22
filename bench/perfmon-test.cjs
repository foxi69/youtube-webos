/**
 * Verifies the --env perf bundle:
 *   1. loads without "require is not defined" (the reported crash)
 *   2. installs __PERF
 *   3. toggles on 0-0-0 within the window, and NOT on fewer/slower presses
 *   4. does NOT toggle on YELLOW (real or synthetic) - YouTube owns that key
 *   5. lets presses 1 and 2 reach ui.js, so a user shortcut bound to 0 survives
 *   6. charges YouTube's own timers to YouTube, not to the mod
 *   7. reads an account's own settings with Separate Settings for Each Account on
 *   8. counts past 64/s, and lists critical findings first
 *
 *   node bench/perfmon-test.cjs <perf bundle> [legacy|modern]
 *
 * `modern` runs the bundle in jsdom's own environment, with nothing taken
 * away; `legacy` in the Chrome 38 one, the storage filled after it is applied.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createReporter, bootPage, flavorFromArgs, wait } = require('./harness.cjs');

const { modern } = flavorFromArgs();

// Separate Settings for Each Account on, and an account whose own SponsorBlock
// setting is off while the shared one is on. The account's key is worked out
// with config.js's own functions, so perf_mon's copy of them must agree.
const configSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'config.js'), 'utf8').replace(/\r\n/g, '\n');
// From `from` up to and including `to`.
const take = (from, to) => {
  const at = configSrc.indexOf(from);
  const end = configSrc.indexOf(to, at);
  if (at === -1 || end === -1) throw new Error('config.js has no ' + from);
  return configSrc.slice(at, end + to.length);
};
const profileOf = new Function('data', [
  take('const VOLATILE_FIELD_RE', '\n'),
  take('function collectIdFields', '\n}\n'),
  take('function hashString', '\n}\n'),
  "const parts = []; collectIdFields(data, /id$/i, '', parts, 0); parts.sort(); return hashString(parts.join('|'));"
].join('\n'));
const identity = { id: 'test-account-1' };

const { win, dom, errors, threw } = bootPage({
  inner: '<div id="ytlr-player__player-container"><video></video></div>',
  // The Chrome 38 environment for the legacy run only.
  environment: !modern,
  restoreRemove: false,
  consoleErrors: false,
  errorStacks: true,
  catchThrow: true,
  beforeEval(win) {
    win.localStorage.setItem('yt.leanback.default::last-identity-used', JSON.stringify({ data: identity }));
    win.localStorage.setItem('foxtended-configuration', JSON.stringify({ perAccountSettings: true, enableSponsorBlock: true, thumbnailQuality: 'safe' }));
    win.localStorage.setItem('foxtended-configuration::' + profileOf(identity), JSON.stringify({ enableSponsorBlock: false }));
  }
});

// A timer set by YouTube's own script, which is not ours.
vm.runInContext('setTimeout(function ytTick() {}, 0);', dom.getInternalVMContext(),
  { filename: 'https://www.youtube.com/s/_/kabuki/base.js' });

// YouTube's code run inside one of our callbacks (a key we send, a player
// call) sets its own timer and its own interval there.
vm.runInContext('window.ytInsideOurs = function () { setTimeout(function ytInner() {}, 0); window.ytLoop = setInterval(function ytLoop() {}, 100); };',
  dom.getInternalVMContext(), { filename: 'https://www.youtube.com/s/_/kabuki/base.js' });
vm.runInContext('setTimeout(function oursTick() { window.ytInsideOurs(); }, 0);', dom.getInternalVMContext(),
  { filename: 'file:///media/developer/apps/usr/palm/applications/io.github.foxi69.foxtended/webOSUserScripts/userScript.js' });

const { t, done, run } = createReporter();

// jsdom (correctly, per spec) makes isTrusted an unforgeable own property on
// every Event, so a harness can never simulate a real remote press. perf_mon
// exposes OPTIONS.requireTrustedKeys for exactly this; the SYNTHETIC_KEY_FLAG
// guard that actually matters stays active and is asserted separately below.
function key(code, synthetic = false) {
  const evt = new win.KeyboardEvent('keydown', { bubbles: true, cancelable: true });
  Object.defineProperty(evt, 'keyCode', { get: () => code, configurable: true });
  Object.defineProperty(evt, 'which', { get: () => code, configurable: true });
  if (synthetic) evt.__foxtendedSynthetic = true;
  win.document.body.dispatchEvent(evt);
  return evt;
}
// The cluster root is created once and shown/hidden via style.display, so
// look at that rather than counting body children.
function findRoot() {
  const kids = win.document.body.children;
  for (let i = 0; i < kids.length; i++) {
    const el = kids[i];
    if (el.tagName === 'YTLR-APP') continue;
    if (el.style && el.style.zIndex && +el.style.zIndex > 1000) return el;
    if (el.textContent && el.textContent.indexOf('tab') !== -1) return el;
  }
  return null;
}
const visible = () => { const r = findRoot(); return !!r && r.style.display !== 'none'; };

run(async () => {
  const startedAt = Date.now();
  await wait(600);
  t('bundle loads without throwing', !threw, threw && String(threw.message));
  t('no "require is not defined"', !(threw && /require is not defined/.test(String(threw.message))),
    threw && String(threw.message));
  t('no jsdomError during load', errors.length === 0, errors[0]);
  t('__PERF installed', !!win.__PERF);
  if (!win.__PERF) return done();
  win.__PERF.options.requireTrustedKeys = false;

  const entries = Object.keys(win.__PERF.ledger).map((k) => win.__PERF.ledger[k]);
  const yt = entries.filter((e) => e.origin.fn === 'ytTick');
  t('YouTube\'s own timer is charged to YouTube', yt.length > 0 && yt.every((e) => !e.origin.ours),
    JSON.stringify(yt.map((e) => e.origin)));
  t('the mod\'s own callbacks are still ours', entries.some((e) => e.origin.ours));
  const inner = entries.filter((e) => e.origin.fn === 'ytInner');
  t('...precondition: our callback ran, and YouTube\'s timer set inside it', entries.some((e) => e.origin.fn === 'oursTick' && e.origin.ours) && inner.length > 0,
    JSON.stringify(entries.filter((e) => /Tick|Inner/.test(e.origin.fn)).map((e) => e.origin)));
  t('a timer YouTube sets inside one of our callbacks is YouTube\'s', inner.every((e) => !e.origin.ours), JSON.stringify(inner.map((e) => e.origin)));
  const loop = win.__PERF.stats.timers.active[win.ytLoop];
  t('...and so is its interval', !!loop && !loop.origin.ours, JSON.stringify(loop && loop.origin));
  win.clearInterval(win.ytLoop);

  // The key router's lamp counts the keys the monitor itself sees.
  const lampOf = (label) => win.__PERF.features().filter((f) => f.label === label)[0];
  const keysBefore = lampOf('Shortcut Key Router');
  key(39);
  const keysAfter = lampOf('Shortcut Key Router');
  t('the key router is armed before a key and firing after one', !!keysBefore && keysBefore.state === 'armed' && keysAfter.state === 'firing',
    `${keysBefore && keysBefore.state} ${keysAfter && keysAfter.state}`);

  // calibrate() parses through the hook itself: the live rate it reports is the one from before.
  {
    const said = [];
    const log = win.console.log;
    win.console.log = (...a) => { said.push(a.join(' ')); };
    win.console.table = () => { };
    win.__PERF.calibrate([JSON.stringify({ a: 'x'.repeat(2000) })], 500);
    win.console.log = log;
    t('calibrate() does not count its own parses in the live rate', said.length > 0 && !said.some((line) => /at the current/.test(line)), said.join(' | '));
  }

  t('an account\'s own settings are read', win.__PERF.config().enableSponsorBlock === false,
    'enableSponsorBlock=' + win.__PERF.config().enableSponsorBlock);

  // 1000 layout reads at once: 500/s over 2 s, past the critical line (400/s).
  // A DOM size in the warning band gives a second, lower finding.
  for (let i = 0; i < 1000; i++) win.__PERF.stats.layout.rect.hit();
  win.__PERF.stats.domNodes = 7000;
  const found = win.__PERF.bottlenecks().map((b) => b.id + ':' + b.severity);
  t('a layout-read storm is found', found.indexOf('layout-read-storm:critical') !== -1, found.join(', '));
  t('critical findings come first', found[0] === 'layout-read-storm:critical', found.join(', '));
  // A window longer than the 6.4 s the slots keep is cut to 6.4 s.
  const longRate = win.__PERF.stats.layout.rect.rate(30000);
  t('a long window is cut to what is kept', Math.round(longRate) === 156, 'rate(30000)=' + longRate);
  win.__PERF.stats.domNodes = 0;

  // The worst long task of the window, not of the whole session.
  const stats = win.__PERF.stats;
  const blocked = () => win.__PERF.bottlenecks().some((b) => b.id === 'main-thread-blocked');
  stats.longTasks.push({ duration: 5000, at: Date.now() - 60000 });
  stats.longTaskMeter.add(60);
  stats.recentLongTasks.push({ at: Date.now() - 60000, duration: 5000 }, { at: Date.now(), duration: 60 });
  t('an old long task raises no alarm now', !blocked());
  stats.recentLongTasks.push({ at: Date.now(), duration: 5000 });
  t('...a new one does', blocked());
  stats.longTasks.length = 0;
  stats.recentLongTasks.length = 0;

  // An interval cleared with clearTimeout, which clears either kind.
  const interval = win.setInterval(() => { }, 100000);
  const listed = !!stats.timers.active[interval];
  win.clearTimeout(interval);
  t('an interval cleared with clearTimeout is off the list', listed && !stats.timers.active[interval]);

  // A window with what the one above goes without, as a webOS 5 does.
  let longTasks = null;
  const probed = bootPage({
    environment: !modern,
    restoreRemove: false,
    consoleErrors: false,
    beforeEval(w) {
      w.IntersectionObserver = class { observe() { } unobserve() { } disconnect() { } };
      w.PerformanceObserver = class {
        constructor(callback) { this.callback = callback; }
        observe(options) { if (options.type === 'longtask') longTasks = (entries) => this.callback({ getEntries: () => entries }); }
        disconnect() { }
      };
    }
  }).win;
  const watching = () => !!longTasks;
  for (let i = 0; !watching() && i < 100; i++) await wait(50);

  // The buffer brings tasks from before the observer was there.
  {
    const stats = probed.__PERF.stats;
    const at = probed.performance.now();
    const before = stats.longTaskMeter.count;
    const recent = stats.recentLongTasks.length;
    longTasks([{ startTime: at - 11000, duration: 1000 }, { startTime: at - 2100, duration: 100 }]);
    const last = stats.recentLongTasks[stats.recentLongTasks.length - 1];
    t('a buffered long task of ten seconds ago is not a recent one', stats.longTaskMeter.count === before + 1 && stats.recentLongTasks.length === recent + 1 && last.duration === 100,
      `${stats.longTaskMeter.count - before} ${stats.recentLongTasks.length - recent}`);
    t('...and a newer one keeps its age', Date.now() - last.at >= 2000, String(Date.now() - last.at));
  }

  {
    const io = new probed.IntersectionObserver(() => { });
    const { body, head } = probed.document;
    const live = () => io.__perfRec.connected;
    io.observe(body); io.observe(body); io.observe(head);
    io.unobserve(body);
    const one = live();
    io.unobserve(head);
    t('an IntersectionObserver is live until its last target goes', one && !live(), `${one} ${live()}`);
    io.observe(body);
    const again = live();
    io.disconnect();
    t('...or until disconnect()', again && !live(), `${again} ${live()}`);
  }

  // Observers let go make room; one still observing stays.
  const kept = new win.MutationObserver(() => { });
  kept.observe(win.document.body, { childList: true });
  for (let i = 0; i < 1200; i++) new win.MutationObserver(() => { });
  t('the list of observers stays bounded, with the live ones in it',
    stats.observers.length <= 500 && stats.observers.indexOf(kept.__perfRec) !== -1, String(stats.observers.length));
  kept.disconnect();
  for (let i = 0; i < 600; i++) new win.MutationObserver(() => { });
  const dropped = stats.observers.indexOf(kept.__perfRec) === -1;
  let refused = false;
  try { kept.observe(win.document.body, {}); } catch { refused = true; }
  t('...one whose observe() fails is not listed', refused && stats.observers.indexOf(kept.__perfRec) === -1 && !kept.__perfRec.connected);
  kept.observe(win.document.body, { childList: true });
  kept.observe(win.document.head, { childList: true });
  t('...one that made room and observes again is listed again, once',
    dropped && stats.observers.filter((rec) => rec === kept.__perfRec).length === 1, 'dropped=' + dropped);
  const many = [];
  for (let i = 0; i < 510; i++) {
    many.push(new win.MutationObserver(() => { }));
    many[i].observe(win.document.body, { childList: true });
  }
  many[0].disconnect();
  many[1].disconnect();
  const full = stats.observers.length;
  new win.MutationObserver(() => { });
  t('...two let go beside each other both make room', stats.observers.length === full - 1, `${full} ${stats.observers.length}`);
  many.forEach((mo) => { mo.disconnect(); });
  kept.disconnect();

  // Max Thumbnail Quality: the module rewrites the URLs in the responses, so
  // an upgraded tile is a plain url() of a larger size.
  ['maxresdefault.jpg', 'hq720.jpg', 'hqdefault.jpg'].forEach((name, i) => {
    const tile = win.document.createElement('ytlr-thumbnail-details');
    tile.style.backgroundImage = `url("https://i.ytimg.com/vi/video${i}abcd/${name}")`;
    win.document.body.appendChild(tile);
  });
  const thumbs = win.__PERF.features().filter((f) => f.key === 'thumbnailQuality')[0];
  t('Max Thumbnail Quality counts the tiles above hqdefault', !!thumbs && thumbs.state === 'firing' && /^2 of 3 tiles/.test(thumbs.detail),
    thumbs && thumbs.state + ': ' + thumbs.detail);

  // The cluster starts hidden.

  // 1 press: must NOT toggle
  key(48);
  t('single 0 press does not open cluster', visible() === false);

  // 2 presses: must NOT toggle
  key(48);
  t('two 0 presses do not open cluster', visible() === false);

  // 3rd press within the window: MUST toggle
  key(48);
  t('three 0 presses open the cluster', visible() === true,
    'root=' + (findRoot() ? findRoot().tagName + ' display=' + findRoot().style.display : 'not found') +
    ' bodyKids=' + win.document.body.children.length);

  // 3 more closes it
  key(48); key(48); key(48);
  t('three more 0 presses close the cluster', visible() === false);

  // Synthetic (untrusted) presses must be ignored entirely
  key(48, true); key(48, true); key(48, true);
  t('mod-synthesised 0 presses ignored', visible() === false);

  // YELLOW must never toggle - YouTube owns it, and screensaver-fix fakes it
  key(405); key(405); key(405);
  key(170); key(170, true);
  t('YELLOW never opens the cluster', visible() === false);

  // Presses 1 and 2 must reach a downstream capture listener (ui.js does this)
  let seen = 0;
  win.document.addEventListener('keydown', (e) => { if (e.keyCode === 48) seen++; }, true);
  key(48); key(48);
  t('presses 1-2 propagate to other handlers', seen === 2, 'saw ' + seen);
  key(48); // third consumed
  t('third press is consumed', seen === 2, 'saw ' + seen);

  // Timing out the window resets the counter
  key(48); key(48);
  const st = Date.now();
  while (Date.now() - st < 1600) { /* let the 1.5s window lapse */ }
  const beforeSlow = visible();
  key(48);
  t('presses outside the 1.5s window do not toggle', visible() === beforeSlow);

  // The monitor's own load is counted with the cluster closed too. Last, as
  // it waits: counted from past every boot sweep (1.2s, 3s, 6s after boot,
  // which came before startedAt); nothing navigates meanwhile, so only the tick adds to it.
  win.__PERF.hide(); // the presses above opened it
  await wait(Math.max(0, 6500 - (Date.now() - startedAt)));
  const selfBefore = win.__PERF.stats.selfMeter.count;
  await wait(1200);
  t('the tick counts in the monitor\'s own load while the cluster is closed', !visible() && win.__PERF.stats.selfMeter.count > selfBefore,
    `${selfBefore} -> ${win.__PERF.stats.selfMeter.count}`);
});
