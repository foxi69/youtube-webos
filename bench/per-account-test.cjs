/**
 * Per-account settings (perAccountSettings): each account's own settings live in
 * `foxtended-configuration::<profile>`, the device settings stay in `foxtended-configuration`.
 * A new account starts from the shared settings, a token refresh keeps the profile, switching
 * account on the selector swaps the settings live, an unrecognised identity gets the shared
 * settings and reports only field names, and with the option off only the shared store is
 * written.
 *
 * Usage: node bench/per-account-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage, trustedKey: key, wait, stepTime, setting } = require('./harness.cjs');

const GREEN = 404;
const CONFIG_KEY = 'foxtended-configuration';
const IDENTITY_KEY = 'yt.leanback.default::last-identity-used';

function boot(shared, identity, extraStorage = {}) {
  let NS;
  // With `holdRechecks.on`, the account rechecks the selector schedules after
  // a choice (at 1500 and 5000 ms, config.js) are held here for the test to run.
  const holdRechecks = { on: false, held: [] };
  const Resolver = function Resolver() { };
  Resolver.instance = { resolveCommand: () => 'app' };
  const { win, errors, frames } = bootPage({
    raf: 'manual',
    consoleErrors: false,
    // Before the environment is applied: a legacy run takes this fetch away,
    // and the bundle's polyfill runs.
    setup: (w) => {
      w.fetch = () => Promise.reject(new Error('offline'));
      // YouTube's command resolver, which a pick on the selector goes through.
      w._yttv = { resolver: Resolver };
      const realSetTimeout = w.setTimeout;
      w.setTimeout = function (fn, ms, ...rest) {
        if (holdRechecks.on && (ms === 1500 || ms === 5000)) {
          holdRechecks.held.push({ fn, ms });
          return 0;
        }
        return realSetTimeout.call(this, fn, ms, ...rest);
      };
      NS = w.JSON.stringify;
      // A string is stored as it is (a broken set); null stores nothing (a first start).
      if (shared !== null) w.localStorage.setItem(CONFIG_KEY, typeof shared === 'string' ? shared : NS(Object.assign({
        enableAdBlock: true, enableLegacyEmojiFix: false, enableSponsorBlock: false,
        enableReturnYouTubeDislike: false, thumbnailQuality: 'off', enableAutoLogin: false
      }, shared)));
      if (identity) w.localStorage.setItem(IDENTITY_KEY, NS({ data: identity }));
      for (const [k, v] of Object.entries(extraStorage)) w.localStorage.setItem(k, NS(v));
    }
  });
  const pump = () => { for (let i = 0; i < 10; i++) frames.pump(); };
  return { win, NS, errors, pump, holdRechecks, resolve: (command) => Resolver.instance.resolveCommand(command) };
}

const dislikes = (win) => setting(win, 'enableReturnYouTubeDislike');
/** What the settings say about whose settings are in use. */
const status = (win) => setting(win, 'perAccountSettings').text;

const profileKeys = (win) => {
  const out = [];
  for (let i = 0; i < win.localStorage.length; i++) {
    const k = win.localStorage.key(i);
    if (k.indexOf(CONFIG_KEY + '::') === 0) out.push(k);
  }
  return out.sort();
};
const read = (win, k) => JSON.parse(win.localStorage.getItem(k));

// resolve: the pick itself is sent too, as YouTube does; without it the selector is only left (Back).
async function chooseAccount(win, identity, resolve) {
  win.document.body.className = 'WEB_PAGE_TYPE_ACCOUNT_SELECTOR';
  await wait(20);
  if (resolve) resolve({ onIdentityChanged: { isSameIdentity: true } });
  win.localStorage.setItem(IDENTITY_KEY, JSON.stringify({ data: identity }));
  win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
  await wait(20);
}

const { t, run } = createReporter();
stepTime();

const ACCOUNT_A = { identityType: 'SIGNED_IN', obfuscatedGaiaId: '1111', accessToken: 'tok-a1' };
const ACCOUNT_B = { identityType: 'SIGNED_IN', obfuscatedGaiaId: '2222', accessToken: 'tok-b1' };

run(async () => {
  // ---- Option off: one shared store, as before ----
  {
    const { win, errors } = boot({ perAccountSettings: false }, ACCOUNT_A);
    key(win, GREEN);
    dislikes(win).click();
    await wait(300);
    t('off: no profile store is written', profileKeys(win).length === 0, profileKeys(win).join());
    t('off: change lands in the shared store', read(win, CONFIG_KEY).enableReturnYouTubeDislike === true);
    t('off: no errors', errors.length === 0, errors.join(' | '));
  }

  // ---- Option on: new account seeded from the shared settings ----
  {
    const { win, errors, pump } = boot({ perAccountSettings: true, enableReturnYouTubeDislike: true }, ACCOUNT_A);
    await wait(300);
    const keys = profileKeys(win);
    t('on: a profile store is created for the account', keys.length === 1, keys.join());
    const profileA = keys[0];
    t('on: profile name carries no account id or token',
      profileA && profileA.indexOf('1111') === -1 && win.localStorage.getItem(profileA).indexOf('tok-') === -1);
    const storedA = read(win, profileA);
    t('on: new profile starts from the shared settings', storedA.enableReturnYouTubeDislike === true);
    t('on: device settings stay out of the profile',
      !('enableAutoLogin' in storedA) && !('perAccountSettings' in storedA) && !('forceVideoCodec' in storedA));

    key(win, GREEN);
    pump();
    t('on: the settings say the account has its own', /This account's own settings are in use\.$/.test(status(win)), status(win));

    // Account B picks its own value.
    await chooseAccount(win, ACCOUNT_B);
    t('switch: B starts from the shared settings', dislikes(win).checked === true);
    dislikes(win).click();
    await wait(300);
    const keys2 = profileKeys(win);
    t('switch: B gets a store of its own', keys2.length === 2, keys2.join());
    const profileB = keys2.find((k) => k !== profileA);
    t('switch: B\'s change lands in B\'s store', read(win, profileB).enableReturnYouTubeDislike === false);
    t('switch: A\'s store is untouched', read(win, profileA).enableReturnYouTubeDislike === true);
    t('switch: shared store keeps its own value', read(win, CONFIG_KEY).enableReturnYouTubeDislike === true);

    // Back to A, with a refreshed token: same profile, A's value back live.
    await chooseAccount(win, Object.assign({}, ACCOUNT_A, { accessToken: 'tok-a2' }));
    t('switch back: A\'s value is applied live', dislikes(win).checked === true);
    t('token refresh: no third profile', profileKeys(win).length === 2, profileKeys(win).join());

    await chooseAccount(win, ACCOUNT_B);
    t('switch: B\'s value is applied live', dislikes(win).checked === false);

    // What was picked for Subscriptions is each account's own too.
    const own = setting(win, 'subscriptionsFilters');
    own.pick('Mixes');
    await wait(300);
    await chooseAccount(win, ACCOUNT_A);
    const inA = own.value;
    await chooseAccount(win, ACCOUNT_B);
    t('switch: what Subscriptions hides is the account\'s own', inA === 'Same as elsewhere' && own.value === '1 different' &&
      JSON.stringify(read(win, profileB).subscriptionsFilters) === '{"removeMixes":true}' && !read(win, CONFIG_KEY).subscriptionsFilters?.removeMixes, `${inA} / ${own.value}`);
    t('on: no errors', errors.length === 0, errors.join(' | '));
  }

  // ---- Existing profile wins over the shared settings at startup ----
  {
    const first = boot({ perAccountSettings: true }, ACCOUNT_A);
    await wait(300);
    const profileA = profileKeys(first.win)[0];
    const { win } = boot({ perAccountSettings: true, enableReturnYouTubeDislike: false }, ACCOUNT_A,
      { [profileA]: { enableReturnYouTubeDislike: true } });
    key(win, GREEN);
    t('startup: the account\'s stored value is loaded', dislikes(win).checked === true);
  }

  // ---- Identity with no id: shared settings, field names reported ----
  {
    const { win, errors, pump } = boot({ perAccountSettings: true }, { identityType: 'SIGNED_IN', accessToken: 'secret-token' });
    await wait(300);
    t('unknown: no profile store', profileKeys(win).length === 0, profileKeys(win).join());
    key(win, GREEN);
    pump();
    const text = status(win);
    t('unknown: the settings report the field names', /not recognised/.test(text) && /identityType, accessToken/.test(text), text);
    t('unknown: the settings show no field values', text.indexOf('secret-token') === -1);
    t('unknown: no errors', errors.length === 0, errors.join(' | '));
  }

  // ---- Guest mode: a profile of its own that is never stored ----
  {
    const { win } = boot({ perAccountSettings: false, enableReturnYouTubeDislike: true },
      { identityType: 'UNAUTHENTICATED_IDENTITY_TYPE_GUEST' });
    key(win, GREEN);
    setting(win, 'perAccountSettings').set(true);
    await wait(300);
    t('turn on as guest: no guest profile stored', profileKeys(win).length === 0, profileKeys(win).join());
    t('turn on: the shared values stay', read(win, CONFIG_KEY).enableReturnYouTubeDislike === true);
    t('turn on: flag saved in the shared store', read(win, CONFIG_KEY).perAccountSettings === true);
  }
  {
    // What an earlier build stored for the guest goes. The session starts from
    // the defaults and the TV's device settings, not from the shared settings
    // (some account's), and its changes are not kept.
    const GUEST = { identityType: 'UNAUTHENTICATED_IDENTITY_TYPE_GUEST' };
    const { win, errors, pump, holdRechecks, resolve } = boot({ perAccountSettings: true, enableReturnYouTubeDislike: true, keyboardSearch: false },
      GUEST, { [CONFIG_KEY + '::guest']: { enableReturnYouTubeDislike: false } });
    await wait(300);
    t('guest: an old guest profile is removed', win.localStorage.getItem(CONFIG_KEY + '::guest') === null);
    key(win, GREEN);
    pump();
    const GUEST_TEXT = 'Guest: starts from the defaults each time, changes are not kept.';
    const OWN_TEXT = 'This account\'s own settings are in use.';
    const says = (text) => status(win).slice(-text.length) === text;
    t('guest: the settings say the guest\'s changes are not kept', says(GUEST_TEXT), status(win));
    const ryd = dislikes(win);
    t('guest: starts from the defaults, not the shared settings', ryd.checked === false, ryd.value);
    const typing = setting(win, 'keyboardSearch');
    t('guest: the device settings of the TV still apply', typing.checked === false, typing.value);
    ryd.click();
    await wait(300);
    t('guest: a change is not stored', profileKeys(win).length === 0 && read(win, CONFIG_KEY).enableReturnYouTubeDislike === true,
      profileKeys(win).join() + ' shared=' + read(win, CONFIG_KEY).enableReturnYouTubeDislike);

    // The selector left with nothing chosen (Back): the session goes on with
    // its change, and no profile change is told, not even by the selector's two
    // rechecks (1500 and 5000 ms), which the test runs itself.
    const runRechecks = () => {
      const held = holdRechecks.held.splice(0);
      for (const h of held) h.fn();
      return held.map((h) => h.ms).sort((a, b) => a - b).join();
    };
    let profileChanges = 0;
    win.addEventListener('foxtended-profile-change', () => { profileChanges++; });
    holdRechecks.on = true;
    await chooseAccount(win, GUEST);
    t('selector left as guest: at once, the session keeps its change and no profile change is told',
      ryd.checked === true && profileChanges === 0, 'checked=' + ryd.checked + ' profile changes=' + profileChanges);
    const guestRechecks = runRechecks();
    t('selector left as guest: the session keeps its change, also after the selector\'s two rechecks',
      guestRechecks === '1500,5000' && ryd.checked === true && profileChanges === 0,
      'rechecks=' + guestRechecks + ' checked=' + ryd.checked + ' profile changes=' + profileChanges);
    // The app picking the guest by itself (its skip of the selector) is no new guest either.
    win.document.body.className = 'WEB_PAGE_TYPE_ACCOUNT_SELECTOR foxtended-bypassing-login';
    await wait(20);
    resolve({ onIdentityChanged: { isSameIdentity: true } });
    win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await wait(20);
    runRechecks();
    t('guest picked by the app itself: the session keeps its change', ryd.checked === true && profileChanges === 0,
      'checked=' + ryd.checked + ' profile changes=' + profileChanges);
    // "Guest" picked on the selector: someone new, from the defaults, the TV's
    // device settings kept. Once: the rechecks leave what the new guest changes.
    await chooseAccount(win, GUEST, resolve);
    t('guest picked again: the defaults again, told once', ryd.checked === false && typing.checked === false && profileChanges === 1 && says(GUEST_TEXT),
      'checked=' + ryd.checked + ' typing=' + typing.checked + ' profile changes=' + profileChanges);
    ryd.click();
    const pickRechecks = runRechecks();
    t('guest picked again: the two rechecks leave the new guest\'s change', pickRechecks === '1500,5000' && ryd.checked === true && profileChanges === 1,
      'rechecks=' + pickRechecks + ' checked=' + ryd.checked + ' profile changes=' + profileChanges);
    await chooseAccount(win, GUEST);
    runRechecks();
    t('guest picked again: a later Back from the selector is no pick', ryd.checked === true && profileChanges === 1,
      'checked=' + ryd.checked + ' profile changes=' + profileChanges);
    profileChanges = 0;
    // The guest's change back to the default, so the account's value shows.
    ryd.click();
    await wait(50);
    // Then an account: the switch does happen, from the shared settings.
    await chooseAccount(win, ACCOUNT_A);
    // At once, as the selector is left: before any recheck has run.
    t('...an account chosen next: its settings are applied live at once, with one profile change',
      ryd.checked === true && profileChanges === 1 && says(OWN_TEXT),
      'checked=' + ryd.checked + ' profile changes=' + profileChanges + ' ' + status(win));
    const accountRechecks = runRechecks();
    holdRechecks.on = false;
    t('...and still one profile change once its two rechecks ran',
      accountRechecks === '1500,5000' && ryd.checked === true && profileChanges === 1 &&
      says(OWN_TEXT),
      'rechecks=' + accountRechecks + ' checked=' + ryd.checked + ' profile changes=' + profileChanges + ' ' + status(win));
    // Back to guest from the account: a new guest session, from the defaults
    // again, not from the account's settings or the shared ones.
    await chooseAccount(win, GUEST);
    await wait(50);
    t('...guest chosen after the account: the defaults again', ryd.checked === false && says(GUEST_TEXT),
      'checked=' + ryd.checked + ' ' + status(win));
    t('...and the device settings stay those of the TV', typing.checked === false);
    t('guest: no errors', errors.length === 0, errors.join(' | '));
  }

  // ---- A stored set that is not JSON ----
  {
    // Cut off mid-write: the app starts on the defaults, and the next change
    // writes the whole set a first start would write for it.
    const fresh = boot(null, ACCOUNT_A);
    key(fresh.win, GREEN);
    dislikes(fresh.win).click();
    await wait(300);
    const want = read(fresh.win, CONFIG_KEY);
    const { win, errors } = boot('{"enableAdBlock":true,"enableSponsor', ACCOUNT_A);
    key(win, GREEN);
    const shownDefault = dislikes(win).checked === false;
    dislikes(win).click();
    await wait(300);
    let saved;
    try { saved = read(win, CONFIG_KEY); } catch { saved = null; }
    const keys = (o) => Object.keys(o).sort().join();
    t('broken stored set: the panel opens on the defaults', shownDefault);
    t('precondition: a first start writes a whole set with the change', !!want && want.enableReturnYouTubeDislike === true &&
      Object.keys(want).length > 50, want && Object.keys(want).length);
    t('broken stored set: the next change writes the whole set a first start writes',
      !!saved && keys(saved) === keys(want) && Object.keys(want).every((k) => JSON.stringify(saved[k]) === JSON.stringify(want[k])),
      win.localStorage.getItem(CONFIG_KEY));
    t('broken stored set: no errors', errors.length === 0, errors.join(' | '));
  }

  {
    // Storage that refuses the read (SecurityError): the settings load as defaults, the rest of the app runs.
    const { win, errors } = bootPage({
      raf: 'manual',
      consoleErrors: false,
      setup: (w) => {
        w.fetch = () => Promise.reject(new Error('offline'));
        const getItem = w.Storage.prototype.getItem;
        Object.defineProperty(w.Storage.prototype, 'getItem', {
          configurable: true, value: function (k) {
            if (String(k).indexOf(CONFIG_KEY) === 0) { const e = new Error('Storage denied'); e.name = 'SecurityError'; throw e; }
            return getItem.call(this, k);
          }
        });
      }
    });
    await wait(100);
    key(win, GREEN);
    await wait(100);
    t('storage that refuses the read: the settings open', dislikes(win).exists);
    t('...with no errors', errors.length === 0, errors.join(' | '));
  }

  // ---- The account selector: the previous account's settings are loaded
  // there, so with per-account settings the panel waits for the choice ----
  for (const perAccount of [true, false]) {
    const name = 'selector (per-account ' + (perAccount ? 'on' : 'off') + ')';
    const { win, errors, pump } = boot({ perAccountSettings: perAccount }, ACCOUNT_A);
    await wait(100);
    win.document.body.className = 'WEB_PAGE_TYPE_ACCOUNT_SELECTOR';
    await wait(20);
    key(win, GREEN);
    await wait(50);
    // The notice is revealed two frames after it is added (notifications.js).
    pump();
    const panel = () => win.document.querySelector('.foxtended-ui-container');
    const shown = () => !!panel() && win.getComputedStyle(panel()).display !== 'none';
    const notice = Array.from(win.document.querySelectorAll('.foxtended-notification-container .message'))
      .find((m) => /Choose an account first/.test(m.textContent));
    if (perAccount) {
      t(name + ': Green opens no panel', !shown());
      t(name + ': ...and says to choose an account first, shown', !!notice && !notice.classList.contains('message-hidden'),
        notice ? notice.className : 'no notice');
      win.localStorage.setItem(IDENTITY_KEY, JSON.stringify({ data: ACCOUNT_B }));
      win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
      // Past the 100 ms in which a second press of the same key is dropped
      // (shortcutDebounceTime, ui.js).
      await wait(150);
      key(win, GREEN);
      await wait(50);
      t(name + ': an account chosen, Green opens the panel', shown());
    } else {
      t(name + ': Green opens the panel (shared settings everywhere)', shown());
    }
    t(name + ': no errors', errors.length === 0, errors.join(' | '));
  }
});
