/**
 * Behaviour test for What's New (src/about.js): the seen version is stored only
 * when the window opens, so an update whose window never got its browse page
 * (a long stay on "Who's watching") still shows it on the next start.
 *
 * Usage: node bench/whats-new-test.cjs [bundle] [legacy|modern]
 */
const fs = require('fs');
const { createReporter, bootPage, trustedKey, wait: sleep, stepTime, until } = require('./harness.cjs');

const INSTALLED = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
const SEEN = 'foxtended-seen-version';
// Polls until cond() holds or the time runs out; returns whether it held.
const waitFor = (cond) => until(cond, 5000, 25);

function boot(bodyClass, storage, setup) {
  return bootPage({
    bodyClass,
    storage,
    // The legacy environment has no Element#remove here.
    restoreRemove: false,
    raf: 'timer',
    setup
  }).win;
}

const open = (win) => !!win.document.querySelector('.foxtended-dialog');
const seen = (win) => win.localStorage.getItem(SEEN);
const CONFIG = JSON.stringify({ enableAdBlock: true });

const { t, run } = createReporter();
stepTime();

run(async () => {
  // An update, still on "Who's watching".
  const picker = boot('WEB_PAGE_TYPE_ACCOUNT_SELECTOR', { 'foxtended-configuration': CONFIG, [SEEN]: '0.1.0' });
  await sleep(3600);
  t('no window on the account picker', !open(picker));
  t('the seen version waits for the window', seen(picker) === '0.1.0', seen(picker));
  picker.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
  await sleep(2500);
  t('the window opens on the browse page', open(picker));
  t('and the version counts as seen then', seen(picker) === INSTALLED, seen(picker));
  // Held since before it came: the picker's OK, or Back.
  trustedKey(picker, 13, undefined, 'keydown', { repeat: true });
  trustedKey(picker, 461, undefined, 'keydown', { repeat: true });
  t('a held OK or Back does not close it unread', open(picker));
  // YouTube adds an OK of its own to a press with the pointer (webOS 26); the chosen button is not what was pressed.
  trustedKey(picker, 13, picker.document.querySelector('.foxtended-dialog-title'), 'keydown', { isTrusted: false });
  t('OK with the pointer beside the buttons presses none', open(picker));
  trustedKey(picker, 13, picker.document.querySelector('.foxtended-dialog-title'), 'keydown', { isTrusted: undefined });
  t('...nor on Chrome 38, which has no isTrusted', open(picker));
  trustedKey(picker, 13, picker.document.activeElement, 'keydown', { isTrusted: undefined });
  t('OK of the remote presses the chosen one', !open(picker));

  // No update: nothing to show.
  const same = boot('WEB_PAGE_TYPE_BROWSE', { 'foxtended-configuration': CONFIG, [SEEN]: INSTALLED });
  await sleep(3600);
  t('same version: no window', !open(same));

  // A first install shows nothing and starts counting from here.
  const fresh = boot('WEB_PAGE_TYPE_BROWSE', {});
  await sleep(3600);
  t('first install: no window', !open(fresh));
  t('first install: the version is stored', seen(fresh) === INSTALLED, seen(fresh));

  // The option off: not shown, and not owed later.
  const off = boot('WEB_PAGE_TYPE_BROWSE', { 'foxtended-configuration': JSON.stringify({ showWhatsNew: false }), [SEEN]: '0.1.0' });
  await sleep(3600);
  t('option off: no window', !open(off));
  t('option off: the version is stored', seen(off) === INSTALLED, seen(off));

  // An update offered while What's New is owed, both waiting on "Who's
  // watching": the Update window waits its turn instead of opening over What's
  // New. Timers run ten times faster here, What's New's own start on another
  // beat, so the update offer is the first to see the browse page.
  {
    const bridgeErrors = [];
    let hbAnswered = false;
    const update = boot('WEB_PAGE_TYPE_ACCOUNT_SELECTOR', {
      'foxtended-configuration': CONFIG, [SEEN]: '0.1.0',
      'foxtended-update-check': JSON.stringify({ at: Date.now(), latest: '99.0.0', ipk: { url: 'https://example.com/a.ipk' } })
    }, (win) => {
      const realTimeout = win.setTimeout.bind(win);
      win.setTimeout = (fn, ms, ...args) => realTimeout(fn, ms === 3000 ? 350 : (ms || 0) / 10, ...args);
      const clock = win.performance.now;
      win.performance.now = () => clock() * 10;
      win.PalmServiceBridge = function () {
        this.call = (uri) => {
          const hb = /getAppInfo/.test(uri);
          const answer = hb ? JSON.stringify({ returnValue: true, appInfo: { id: 'hb' } }) : 'null';
          // The Homebrew Channel answers a little late; the installer with
          // something that is not an object.
          setTimeout(() => {
            try { this.onservicecallback(answer); } catch (e) { bridgeErrors.push(e.message); }
            if (hb) hbAnswered = true;
          }, hb ? 400 : 10);
        };
      };
    });
    await sleep(1600);
    update.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
    const titles = () => Array.from(update.document.querySelectorAll('.foxtended-dialog-title')).map((n) => n.textContent);
    // Both windows must have had their chance: What's New is open and the
    // Homebrew Channel has answered the update offer. Only then does "one
    // window" say the Update window waited, whatever the timing on CI.
    const whatsNewOpen = await waitFor(() => titles().some((x) => /What's new/.test(x)));
    const hbDone = await waitFor(() => hbAnswered);
    // The answer's window, had it not waited, opens on the next turns.
    await sleep(300);
    t('update offered during What\'s New: one window at a time',
      whatsNewOpen && hbDone && titles().length === 1 && /What's new/.test(titles()[0]),
      JSON.stringify({ whatsNewOpen, hbDone, titles: titles() }));
    update.dispatchEvent(new update.KeyboardEvent('keydown', { keyCode: 27, bubbles: true }));
    const updateOpen = await waitFor(() => titles().some((x) => /Update/.test(x)));
    t('and the Update window comes once What\'s New closes',
      updateOpen && titles().length === 1 && /Update/.test(titles()[0]), JSON.stringify(titles()));
    const button = Array.from(update.document.querySelectorAll('.foxtended-dialog-btn')).find((b) => b.textContent === 'Update');
    await sleep(100); // its first 0.7 s take no press
    if (button) button.click();
    await sleep(100);
    t('an installer answer that is not an object throws nothing', !!button && bridgeErrors.length === 0, button ? bridgeErrors.join(' | ') : 'no Update button');
  }
});
