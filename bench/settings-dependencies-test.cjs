/**
 * Settings that only act while another is on (needOf in src/settings-data.js):
 * while it is off they are greyed out, say what to do first and cannot be
 * changed, and they keep their own value. Every setting the app keeps has a
 * row, or is one of those known to have none.
 *
 *   node bench/settings-dependencies-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, wait, stepTime, setting, settingRows } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const code = readBundle();
const { t, run } = createReporter();
stepTime();

// [the setting the others wait for, what they say, some of them]
const NEEDS = [
  ['enableAdBlock', 'Set Ads to Hidden first.', ['removeGlobalShorts', 'subscriptionsFilters', 'blockedKeywords', 'hideRecommendedVideos', 'enableTrackingBlock']],
  ['enableSponsorBlock', 'Turn on SponsorBlock first.', ['sbMode_sponsor', 'sbMode_highlight', 'sbWhitelistChannels', 'sbReportSkips']],
  ['enableDeArrow', 'Turn on DeArrow first.', ['dearrowShowBadge', 'dearrowCrowdTitles', 'dearrowCleanEmojis']],
  ['dearrowCrowdThumbnails', 'Turn on Better pictures first.', ['dearrowThumbnailFallback']],
  ['enablePlaybackSpeed', 'Turn on the speed menu first.', ['rememberPlaybackSpeed', 'quickSpeedChange']],
  ['enableOledCareMode', 'Turn on OLED care first.', ['videoShelfOpacity']]
];
// The rows that need what webOS 3 has not (playback-speed.js).
const SPEED = ['enablePlaybackSpeed', 'rememberPlaybackSpeed', 'quickSpeedChange'];
// Never waiting for Ads or SponsorBlock, though they stand beside rows that do.
const FREE = ['enableAdBlock', 'aiVideos', 'enableSponsorBlock', '@saved', '@segments', 'enableDeArrow'];
// Kept by the app itself, with no row: marks and counters, the speed last picked, the emoji fix of old
// TVs, the seek bar colours (under their part's row), and what this TV cannot do.
const NO_ROW = ['foxThemeApplied', 'captionStyleBackup', 'enableLegacyEmojiFix', 'savedPlaybackSpeed', 'toggleSpeed', 'sbTimeSaved', 'sbSkipCount'];
const NOT_HERE = ['blockWebosCast', 'keyboardSearch', 'fitPageBesideGuide', 'thumbnailSize', 'thumbnailTextSize'];

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;
  const { win, errors } = bootPage({
    code,
    bodyClass: 'WEB_PAGE_TYPE_BROWSE',
    config: {
      enableAdBlock: true, enableSponsorBlock: true, enableReturnYouTubeDislike: false,
      enableDeArrow: true, dearrowCrowdThumbnails: true, enablePlaybackSpeed: true, thumbnailQuality: 'off', enableAutoLogin: true,
      enableOledCareMode: true, checkForUpdates: false, showWhatsNew: false, enableLegacyEmojiFix: false
    },
    fetch: 'pending',
    // Web Audio and MSE on both; WebCodecs from webOS 23 on, and before Chromium 45 no
    // slice() and fill() of a Float32Array, which decoding without WebCodecs needs.
    setup(w) {
      Object.assign(w, { AudioContext: class { }, OfflineAudioContext: class { }, MediaSource: class { addSourceBuffer() { } } });
      if (modern) w.AudioDecoder = class { };
      else for (const name of ['slice', 'fill']) delete Object.getPrototypeOf(w.Float32Array.prototype)[name];
    }
  });
  await wait(20);
  win.foxtended_showOptionsPanel(true);

  t(n('precondition: the speed control is there on webOS 23, not on webOS 3'), !!win.foxtendedSpeed === modern);
  const speed = SPEED.map((key) => setting(win, key));
  if (modern) t(n('it runs: the speed menu can be changed'), !speed[0].dead);
  else {
    t(n('it does not: all three rows are greyed out and say so'), speed.every((s) => s.dead && s.text.indexOf('Not on this TV.') === 0),
      speed.map((s) => s.dead + ' ' + s.text).join(' | '));
    const values = speed.map((s) => s.value).join();
    for (const row of speed) row.click();
    t(n('...and OK on them changes nothing'), speed.map((s) => s.value).join() === values, speed.map((s) => s.value).join());
  }

  for (const [first, says, keys] of NEEDS) {
    if (SPEED.includes(first) && !modern) continue;
    const parent = setting(win, first);
    const values = keys.map((key) => setting(win, key).value);
    t(n(`${first} on: ${keys.join(', ')} can be changed`), parent.checked && keys.every((key) => !setting(win, key).dead));
    parent.set(false);
    const off = keys.map((key) => setting(win, key)).filter((s) => !(s.dead && s.text.indexOf(says) === 0));
    t(n(`${first} off: greyed out, and "${says}"`), off.length === 0, off.map((s) => s.text).join(' | '));
    // Looked at after each: the next setting looked up would leave a list that opened.
    const opened = keys.filter((key) => { setting(win, key).click(); return !!win.document.querySelector('.opt'); });
    t(n('...OK on them does nothing, their own values stay'),
      JSON.stringify(keys.map((key) => setting(win, key).value)) === JSON.stringify(values) && opened.length === 0, opened.join());
    parent.set(true);
    t(n('...and back on: they can be changed again'), keys.every((key) => !setting(win, key).dead));
  }
  // Next Short by itself needs Shorts on some page: Subscriptions can show them alone, and with Ads shown none are hidden.
  const next = () => { const row = setting(win, 'nextShortAtEnd'); return `${row.dead} ${row.text.indexOf('Set Shorts to Shown first.') === 0}`; };
  const own = (name) => setting(win, 'subscriptionsFilters').pick(name);
  const seen = [next()];
  setting(win, 'removeGlobalShorts').set(true);
  seen.push(next());
  own('Shorts');
  seen.push(next());
  own('Shorts');
  seen.push(next());
  setting(win, 'enableAdBlock').set(false);
  seen.push(next());
  setting(win, 'enableAdBlock').set(true);
  setting(win, 'removeGlobalShorts').set(false);
  own('Shorts'); // hidden there alone
  seen.push(next());
  own('Shorts');
  t(n('Next Short by itself waits for Shorts only when they are hidden everywhere'), seen.join() === 'false false,true true,false false,true true,false false,false false', seen.join());

  setting(win, 'enableAdBlock').set(false);
  setting(win, 'enableSponsorBlock').set(false);
  setting(win, 'enableDeArrow').set(false);
  t(n('the first rows, AI videos, the time saved and the parts wait for nothing'), FREE.every((key) => !setting(win, key).dead));
  // Its Off (ask who is watching on every start) acts without Skip the questions too.
  setting(win, 'enableAutoLogin').set(false);
  t(n('Skip the questions off: Sign in by itself can still be changed'), !setting(win, 'autoSelectAccount').dead);
  setting(win, 'enableAutoLogin').set(true);

  // The clock's rows, and the one that OLED care keeps on.
  const clock = ['clockFace', 'clockCorner', 'clockDuringPlayback', 'clockHiddenInMenus', 'clockOnlyAfterKey', 'clockEndTime', 'showWatchTime', 'clockBackground'];
  setting(win, 'clockMode').pick('Off');
  t(n('the clock off: its rows wait for it'), clock.every((key) => /Turn on the clock first/.test(setting(win, key).text)));
  setting(win, 'clockMode').pick('Time');
  t(n('the clock on: they can be changed'), clock.every((key) => !setting(win, key).dead));
  // In a lower corner the clock is seen with a video only by Also during a video.
  const waits = [];
  for (const [corner, during] of [['Bottom left', false], ['Bottom left', true], ['Top left', false]]) {
    setting(win, 'clockCorner').pick(corner);
    setting(win, 'clockDuringPlayback').set(during);
    waits.push(/Turn on Also during a video first\./.test(setting(win, 'clockEndTime').text), setting(win, 'clockEndTime').dead);
  }
  setting(win, 'clockCorner').pick('Top right');
  t(n('When the video ends waits for Also during a video with the clock at the bottom'), waits.join() === 'true,true,false,false,false,false', waits.join());
  // At the bottom, not in the menus and not during a video the clock would be nowhere: the third of these cannot be picked.
  const nowhere = [];
  const state = (corner, during, menus) => {
    setting(win, 'clockHiddenInMenus').set(false);
    setting(win, 'clockDuringPlayback').set(during);
    setting(win, 'clockCorner').pick(corner);
    if (menus) setting(win, 'clockHiddenInMenus').set(true);
  };
  const waiting = (key, words) => { const row = setting(win, key); return `${row.dead} ${row.text.indexOf(words) === 0}`; };
  state('Bottom left', false, false);
  nowhere.push(waiting('clockHiddenInMenus', 'Turn on Also during a video first.'));
  state('Bottom left', true, true);
  nowhere.push(waiting('clockHiddenInMenus', 'Turn on'), waiting('clockDuringPlayback', 'Turn off Not in the menus first.'));
  state('Top left', false, true);
  nowhere.push(waiting('clockHiddenInMenus', 'Turn on'), waiting('clockDuringPlayback', 'Turn off'));
  setting(win, 'clockCorner').pick('Bottom right');
  nowhere.push(setting(win, 'clockCorner').value);
  setting(win, 'clockCorner').pick('Top right');
  nowhere.push(setting(win, 'clockCorner').value);
  setting(win, 'clockDuringPlayback').set(true);
  setting(win, 'clockCorner').pick('Bottom right');
  nowhere.push(setting(win, 'clockCorner').value);
  state('Top right', false, false);
  t(n('the clock cannot be set to be nowhere'), nowhere.join() === 'true true,false false,true true,false false,false false,Top left,Top right,Bottom right', nowhere.join());
  // 12 or 24 hours is for the clock and for the time a video ends.
  for (const [mode, left, waits] of [['Time', 'Off', false], ['Off', 'Off', true], ['Off', 'Time left', true], ['Off', 'Ends at', false], ['Off', 'Both', false]]) {
    setting(win, 'clockMode').pick(mode);
    setting(win, 'timeRemainingMode').pick(left);
    const hours = setting(win, 'clockHours');
    t(n(`Clock ${mode}, Time left ${left}: 12 or 24 hours ${waits ? 'waits for one of them' : 'can be changed'}`),
      hours.dead === waits && /^Turn on the clock first, or Ends at under Player\./.test(hours.text) === waits, hours.text);
  }
  setting(win, 'timeRemainingMode').pick('Off');
  setting(win, 'clockMode').pick('Time');
  const previews = setting(win, 'fixBlackPreviews');
  t(n('OLED care on: Fix black previews is on, and says why it stays so'), previews.checked && previews.dead && /Always on with OLED care/.test(previews.text), previews.text);

  // Every setting the app keeps.
  setting(win, 'removeMixes').click();
  await wait(300);
  const rows = settingRows(win).map((r) => r.key);
  const kept = Object.keys(JSON.parse(win.localStorage.getItem('foxtended-configuration')));
  const missing = kept.filter((key) => rows.indexOf(key) === -1 && NO_ROW.indexOf(key) === -1 && NOT_HERE.indexOf(key) === -1 && !/Color$/.test(key) || key === 'subtitleTextColor' && rows.indexOf(key) === -1);
  t(n('every setting has a row, or is known to have none'), kept.length > 100 && missing.length === 0, kept.length + ' kept, without a row: ' + missing.join(', '));
  const twice = rows.filter((key, i) => rows.indexOf(key) !== i);
  t(n('only the rows of Overview are there twice'), twice.slice().sort().join() === rows.slice(0, 6).sort().join(), twice.join());
  for (const key of ['enableAdBlock', 'enableSponsorBlock', 'enableDeArrow']) setting(win, key).set(true);
  const mute = settingRows(win).filter((r) => !r.name || r.name === r.key || !setting(win, r.key).text.trim());
  t(n('each row has a name and an explanation'), mute.length === 0, mute.map((r) => r.key).join());

  t(n('no page errors'), errors.length === 0, errors.join(' | '));
});
