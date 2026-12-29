/**
 * Reset All Settings (About tab): two presses put every setting back to its
 * default, in the storage and in the panel, and leave the accounts' setup
 * alone.
 *
 *   node bench/settings-reset-test.cjs <bundle> [legacy|modern]
 *
 * `modern`: Chrome 87 instead of Chrome 38; the user agent is webOS 23 on both.
 */
const { createReporter, bootPage, wait: sleep, stepTime, UA, setting } = require('./harness.cjs');

const PROFILE_PREFIX = 'foxtended-configuration::';
const IDENTITY = JSON.stringify({ data: { identityType: 'SIGNED_IN', obfuscatedGaiaId: '1111', accessToken: 'tok' } });

function boot(cfg, storage = {}) {
  const { win, errors } = bootPage({
    userAgent: UA.webos23,
    consoleErrors: false,
    config: cfg,
    storage,
    // No frame ever runs.
    raf: 'none',
    fetch: () => Promise.reject(new Error('offline'))
  });
  return { win, errors, button: setting(win, '@reset'), stored: () => JSON.parse(win.localStorage.getItem('foxtended-configuration')) };
}

const { t, run } = createReporter();
stepTime();

const CHANGED = {
  enableAdBlock: false, removeGlobalShorts: true, blockedChannels: ['Some Channel'], blockedKeywords: ['word'],
  logoStyle: 'premium', seekStep: '10', showWhatsNew: false, checkForUpdates: false,
  subscriptionsFilters: { removeMixes: true },
  foxThemeApplied: true
};

run(async () => {
  {
    const { win, errors, button, stored } = boot(CHANGED);
    t('the row is in the settings', button.value === 'Reset', button.value);
    button.click();
    await sleep(300);
    t('one press changes no setting', stored().enableAdBlock === false && stored().blockedChannels.length === 1,
      JSON.stringify(stored()).slice(0, 120));
    t('one press asks for a second', button.value === 'Press OK again', button.value);
    const leave = () => win.document.querySelector('.row[data-key="showWhatsNew"]').click();
    leave();
    t('leaving the row takes the first press back', button.value === 'Reset', button.value);
    button.click();
    leave();
    button.click();
    await sleep(300);
    t('a press after leaving counts as the first', stored().enableAdBlock === false, String(stored().enableAdBlock));
    win.dispatchEvent(new win.CustomEvent('foxtended-profile-change', { detail: {} }));
    button.click();
    await sleep(300);
    t('a press before another account came counts as the first', stored().enableAdBlock === false, String(stored().enableAdBlock));
    button.click();
    t('the row says so after the reset', button.value === 'Done', button.value);
    await sleep(300);
    const s = stored();
    t('a boolean is back at its default', s.enableAdBlock === true && s.removeGlobalShorts === false,
      `${s.enableAdBlock} ${s.removeGlobalShorts}`);
    t('the lists are empty', s.blockedChannels.length === 0 && s.blockedKeywords.length === 0);
    t('a multi-value setting is back at its default', s.logoStyle !== 'premium' && s.seekStep === '0', `${s.logoStyle} ${s.seekStep}`);
    t('the About tab\'s own switches are back on', s.showWhatsNew === true && s.checkForUpdates === true);
    t('the one-time theme flag stays', s.foxThemeApplied === true, String(s.foxThemeApplied));
    t('the settings show the defaults', setting(win, 'showWhatsNew').checked);
    // The stored value is the default itself now: a pick made next must not write into it.
    const own = setting(win, 'subscriptionsFilters');
    const were = own.value;
    own.pick('Shorts');
    await sleep(300);
    const picked = JSON.stringify(stored().subscriptionsFilters);
    button.click();
    button.click();
    await sleep(300);
    t('what was picked for Subscriptions goes, also what is picked after a reset, by the next one',
      were === 'Same as elsewhere' && picked === '{"removeGlobalShorts":true}' && own.value === were && JSON.stringify(stored().subscriptionsFilters) === '{}',
      `${were} ${picked} ${own.value} ${JSON.stringify(stored().subscriptionsFilters)}`);
    t('no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    // DeArrow's kept answers are no setting: they go as the reset switches it off.
    const { win, button, stored } = boot({ enableDeArrow: true }, { 'foxtended-dearrow-answers': '["titledvid01",500072,"Calm"]' });
    const kept = () => win.localStorage.getItem('foxtended-dearrow-answers');
    button.click();
    await sleep(300);
    t('DeArrow on: one press leaves its answers', stored().enableDeArrow === true && kept() === '["titledvid01",500072,"Calm"]', kept());
    button.click();
    await sleep(300);
    t('...the reset switches it off, and its answers are gone', stored().enableDeArrow === false && kept() === null, kept());
  }
  {
    const { button, stored } = boot(CHANGED);
    button.click();
    await sleep(6300);
    t('the first press runs out', button.value === 'Reset', button.value);
    button.click();
    await sleep(300);
    t('a press after that counts as the first', button.value === 'Press OK again' && stored().enableAdBlock === false,
      button.value + ' ' + stored().enableAdBlock);
  }
  {
    const other = PROFILE_PREFIX + 'other-account';
    const otherValues = JSON.stringify({ enableAdBlock: false, blockedChannels: ['Theirs'] });
    const { win, button, stored } = boot({ perAccountSettings: true, enableAdBlock: false, blockedChannels: ['Mine'], enableAutoLogin: false },
      { 'yt.leanback.default::last-identity-used': IDENTITY, [other]: otherValues });
    await sleep(300);
    const keys = Object.keys(win.localStorage).filter((k) => k.startsWith(PROFILE_PREFIX) && k !== other);
    t('the account has its own settings', keys.length === 1, keys.join());
    t('they start changed', JSON.parse(win.localStorage.getItem(keys[0])).enableAdBlock === false);
    button.click();
    button.click();
    await sleep(300);
    const own = JSON.parse(win.localStorage.getItem(keys[0]));
    t('this account\'s settings are back at their defaults', own.enableAdBlock === true && own.blockedChannels.length === 0,
      JSON.stringify(own).slice(0, 120));
    t('another account\'s settings are left alone', win.localStorage.getItem(other) === otherValues, win.localStorage.getItem(other));
    t('a setting the whole TV shares is back at its default', stored().enableAutoLogin === true, String(stored().enableAutoLogin));
    t('separate settings for each account stays on', stored().perAccountSettings === true, String(stored().perAccountSettings));
  }
});
