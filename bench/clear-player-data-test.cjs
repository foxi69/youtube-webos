/**
 * Clear YouTube's Player Data (About tab): two presses mark the data and
 * reload; the next start removes YouTube's player and device keys and keeps
 * this app's settings and the signed-in accounts.
 *
 *   node bench/clear-player-data-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, bootPage, trustedKey, wait: sleep, UA } = require('./harness.cjs');

const GREEN = 404;
const LABEL = 'Clear YouTube\'s Player Data';
const PENDING = 'ytaf-clear-player-data';
const CLEARED = [
  'yt-player-bandwidth',
  'yt-player-performance-cap-active-set',
  'yt-player-bandaid-host',
  'yt-player-quality',
  'yt.leanback.default::sandboxed-visitor-id',
  'yt.leanback.default::last-ip-validation-result',
  'yt.leanback.default::client-last-user-agent'
];
const KEPT = [
  'yt.leanback.default::available-identities',
  'yt.leanback.default::cached-access-tokens',
  'yt.leanback.default::last-identity-used',
  'yt.leanback.default::migrated-mdx-paired-devices'
];
// yt-player-caption-display-settings is not listed: caption-style.js renews it at every start.

// A value of its own per key, so an overwrite shows as well as a removal.
const valueOf = (key) => JSON.stringify({ data: 'value of ' + key });

function storageWith(extra) {
  const storage = Object.assign({}, extra);
  for (const key of CLEARED.concat(KEPT)) storage[key] = valueOf(key);
  return storage;
}

// jsdom reports a reload as a navigation it does not implement: that report is the reload request.
const RELOAD = /Not implemented: navigation/;
const reloads = (errors) => errors.filter((e) => RELOAD.test(e)).length;
const otherErrors = (errors) => errors.filter((e) => !RELOAD.test(e));

function boot(storage) {
  const { win, errors } = bootPage({
    userAgent: UA.webos23,
    consoleErrors: false,
    config: { enableAdBlock: false, seekStep: '10' },
    storage,
    raf: 'none',
    fetch: () => Promise.reject(new Error('offline')),
    restoreRemove: false
  });
  return { win, errors };
}

const { t, run } = createReporter();

run(async () => {
  // ---- The button: two presses mark the data, nothing is removed yet ----
  {
    const { win, errors } = boot(storageWith({}));
    trustedKey(win, GREEN);
    const tabs = win.document.querySelectorAll('.ytaf-tab-btn');
    tabs[tabs.length - 1].click();
    const button = [...win.document.querySelectorAll('#ytaf-page-about button')].find((b) => b.textContent === LABEL);
    t('the button is on the About tab', !!button);
    button.click();
    t('one press asks for a second', /press again/i.test(button.textContent), button.textContent);
    t('...and marks nothing', win.localStorage.getItem(PENDING) === null);
    t('...and does not reload', reloads(errors) === 0, String(reloads(errors)));
    button.click();
    await sleep(50);
    t('the second press marks the data for the next start', win.localStorage.getItem(PENDING) === '1');
    t('...and reloads the app once', reloads(errors) === 1, String(reloads(errors)));
    t('...and removes nothing while YouTube runs', CLEARED.every((k) => win.localStorage.getItem(k) !== null));
    t('no page errors', otherErrors(errors).length === 0, otherErrors(errors).join(' | '));
  }

  // ---- The next start: the player and device keys go, the rest stays ----
  {
    const { win, errors } = boot(storageWith({ [PENDING]: '1' }));
    await sleep(50);
    const left = CLEARED.filter((k) => win.localStorage.getItem(k) !== null);
    t('the player and device keys are gone', left.length === 0, left.join(', '));
    const changed = KEPT.filter((k) => win.localStorage.getItem(k) !== valueOf(k));
    t('accounts and paired devices stay as they were', changed.length === 0, changed.join(', '));
    const cfg = JSON.parse(win.localStorage.getItem('ytaf-configuration') || '{}');
    t('this app\'s settings stay', cfg.enableAdBlock === false && cfg.seekStep === '10', JSON.stringify(cfg).slice(0, 80));
    t('the mark is gone', win.localStorage.getItem(PENDING) === null);
    t('no page errors', errors.length === 0, errors.join(' | '));
  }

  // ---- Without the mark nothing is removed ----
  {
    const { win } = boot(storageWith({}));
    await sleep(50);
    t('without the mark every key stays as it was', CLEARED.concat(KEPT).every((k) => win.localStorage.getItem(k) === valueOf(k)));
  }
});
