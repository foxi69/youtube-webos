/**
 * SponsorBlock's extras: Ignore Segments Shorter Than, Never Skip on These
 * Channels (and its shortcut action), the undo of an auto skip with Blue, the
 * time saved, and Count My Skips on SponsorBlock.
 *
 *   node bench/sponsorblock-extras-test.cjs <bundle> [legacy|modern]
 *
 * The page and the API are sponsorblock-fixtures.cjs's.
 */
const { createReporter, flavorFromArgs, trustedKey, wait, stepTime, until, setting } = require('./harness.cjs');
const { VIDEO_ID, BAR_MULTI, seg, fakeVideo, bootSponsorBlock } = require('./sponsorblock-fixtures.cjs');

const { modern } = flavorFromArgs();

const { t, run } = createReporter();
stepTime();

// The bundle on a watch page with `segments` from the API (sponsorblock-fixtures.cjs).
// The same `opts` object, so a test can change opts.author afterwards.
const boot = (cfg, segments, opts = {}) => {
  if (opts.consoleErrors === undefined) opts.consoleErrors = false;
  if (!('author' in opts)) opts.author = 'Some Channel';
  // opts.refuse: keys localStorage refuses to store (quota), by setItem and by assignment
  // alike, as the app writes both ways; opts.refused counts the refusals.
  if (opts.refuse) {
    const before = opts.beforeEval;
    opts.beforeEval = (win) => {
      const real = win.localStorage;
      const refuse = (key) => {
        if (opts.refuse.indexOf(key) !== -1) { opts.refused = (opts.refused || 0) + 1; throw new Error('QuotaExceededError'); }
      };
      const proxy = new Proxy(real, {
        get(target, prop) {
          if (prop === 'setItem') return (key, value) => { refuse(key); target.setItem(key, value); };
          const value = Reflect.get(target, prop);
          return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, prop, value) { refuse(prop); target.setItem(prop, String(value)); return true; }
      });
      Object.defineProperty(win, 'localStorage', { configurable: true, get: () => proxy });
      if (before) before(win);
    };
  }
  // opts.beforeEvaluate(win): set up the page (hold a timer, say) before the bundle runs.
  if (opts.beforeEvaluate) {
    const earlier = opts.beforeEval;
    const setUp = opts.beforeEvaluate;
    opts.beforeEval = (win) => { if (earlier) earlier(win); setUp(win); };
  }
  return bootSponsorBlock(cfg, segments, opts);
};

const { savedCopy, hashString } = require('./fake-indexeddb.cjs');
const stored = (win) => JSON.parse(win.localStorage.getItem('foxtended-configuration') || '{}');
const BLUE = 406;
const press = async (win, code) => {
  trustedKey(win, code, win.document.body, 'keydown');
  trustedKey(win, code, win.document.body, 'keyup');
  await wait(200);
};

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  // ---- Ignore Segments Shorter Than ----
  {
    const env = await boot({ sbMinSegmentLength: '5' }, [seg('sponsor', 30, 33), seg('selfpromo', 100, 120)]);
    await env.playTo(30.2);
    t(n('min length: a 3 s segment is not skipped'), env.state.time === 30.2 && env.state.seeks.length === 0, String(env.state.time));
    await env.playTo(100.2);
    t(n('min length: a 20 s one still is'), env.state.time === 120, String(env.state.time));
    t(n('min length: no page error'), env.errors.length === 0, env.errors[0]);
  }
  {
    // Not skipped, but marked on the bar: the backward shortcut still goes to it.
    const env = await boot({ sbMinSegmentLength: '5' }, [seg('sponsor', 30, 33)]);
    await env.playTo(70);
    const ok = env.sb().skipToPreviousSegment();
    await wait(40);
    t(n('min length: the backward shortcut goes back to a 3 s segment'), ok === true && env.state.time === 30, String(env.state.time));
  }
  {
    const env = await boot({ sbMinSegmentLength: '5', enableMutedSegments: true },
      [seg('sponsor', 30, 33, 'mute'), seg('selfpromo', 100, 120, 'mute')]);
    await env.playTo(30.2);
    t(n('min length: a 3 s muted segment is not muted'), env.state.muted === false && env.state.seeks.length === 0,
      `${env.state.muted} ${env.state.seeks.join()}`);
    await env.playTo(100.2);
    t(n('min length: a 20 s one still is'), env.state.muted === true && env.state.time === 100.2,
      `${env.state.muted} ${env.state.time}`);
  }

  {
    // At the boundary: 3.2 to 8.2 is 5 s (8.2 - 3.2 is 4.999999999999999 in
    // JavaScript) and is skipped; 13.2 to 18.1 is shorter and plays.
    const env = await boot({ sbMinSegmentLength: '5' }, [seg('sponsor', 3.2, 8.2), seg('selfpromo', 13.2, 18.1)]);
    await env.playTo(3.4);
    t(n('min length: a segment of exactly the minimum, in fractions, is skipped'), env.state.time === 8.2, String(env.state.time));
    await env.playTo(13.4);
    t(n('min length: one a tenth shorter plays'), env.state.time === 13.4, String(env.state.time));
  }
  {
    const env = await boot({ sbMinSegmentLength: '5', enableMutedSegments: true }, [seg('sponsor', 3.2, 8.2, 'mute')]);
    await env.playTo(3.4);
    t(n('min length: a muted segment of exactly the minimum, in fractions, is muted'), env.state.muted === true, String(env.state.muted));
  }

  // ---- Never Skip on These Channels ----
  {
    const env = await boot({ sbWhitelistChannels: ['some channel'] }, [seg('sponsor', 30, 60)]);
    await env.playTo(30.2);
    t(n('whitelist: nothing is skipped on a listed channel (no case)'), env.state.time === 30.2 && env.state.seeks.length === 0);
    await env.playTo(70);
    const ok = env.sb().skipToPreviousSegment();
    await wait(40);
    t(n('whitelist: the backward shortcut still goes to a segment marked on the bar'), ok === true && env.state.time === 30,
      String(env.state.time));
  }
  {
    const env = await boot({ sbWhitelistChannels: ['Other Channel'] }, [seg('sponsor', 30, 60)]);
    await env.playTo(30.2);
    t(n('whitelist: another channel is skipped as before'), env.state.time === 60, String(env.state.time));
  }
  {
    const env = await boot({ shortcut_key_8: 'sb_whitelist_channel' }, [seg('sponsor', 30, 60)]);
    await press(env.win, 56);
    t(n('whitelist action: the channel playing goes on the list'),
      JSON.stringify(stored(env.win).sbWhitelistChannels) === '["Some Channel"]', JSON.stringify(stored(env.win).sbWhitelistChannels));
    await env.playTo(30.2);
    t(n('whitelist action: ...and its segment is not skipped'), env.state.time === 30.2, String(env.state.time));
    await press(env.win, 56);
    t(n('whitelist action: pressed again, it comes off'), JSON.stringify(stored(env.win).sbWhitelistChannels) === '[]');
  }
  {
    // The player still reports the video before: the action waits for this one.
    const opts = { videoId: 'zzzzzzzzzzz', author: 'Old Channel' };
    const env = await boot({ shortcut_key_8: 'sb_whitelist_channel' }, [seg('sponsor', 30, 60)], opts);
    await press(env.win, 56);
    t(n('whitelist action, the video before reported: its channel is not added'),
      JSON.stringify(stored(env.win).sbWhitelistChannels || []) === '[]' && /not known yet/.test(env.toasts()),
      `${JSON.stringify(stored(env.win).sbWhitelistChannels)} ${env.toasts()}`);
    opts.videoId = VIDEO_ID;
    opts.author = 'New Channel';
    await press(env.win, 56);
    t(n('whitelist action: once this video is reported, its channel is added'),
      JSON.stringify(stored(env.win).sbWhitelistChannels) === '["New Channel"]', JSON.stringify(stored(env.win).sbWhitelistChannels));
  }
  {
    // No video in the address (a Short without v=): the player's channel,
    // perhaps still the video before's, is not added.
    const env = await boot({ shortcut_key_8: 'sb_whitelist_channel' }, [seg('sponsor', 30, 60)]);
    env.win.location.hash = '#/shorts';
    await wait(50);
    await press(env.win, 56);
    // ...and no "try again": with no video to check by, it would not help.
    t(n('whitelist action, no video in the address: no channel is added, and none to add is said'),
      JSON.stringify(stored(env.win).sbWhitelistChannels || []) === '[]' && /No channel to add/.test(env.toasts()) &&
      !/not known yet/.test(env.toasts()),
      `${JSON.stringify(stored(env.win).sbWhitelistChannels)} ${env.toasts()}`);
  }
  {
    // A playlist's address can name no video: the player's is the one open, once it is no longer the one before.
    const opts = {};
    const env = await boot({ shortcut_key_8: 'sb_whitelist_channel' }, [seg('sponsor', 30, 60)], opts);
    env.win.location.hash = '#/watch?list=PL0123456789A';
    await wait(50);
    await press(env.win, 56);
    t(n('whitelist action, a playlist with no video in its address, the video before reported: its channel is not added'),
      JSON.stringify(stored(env.win).sbWhitelistChannels || []) === '[]' && /not known yet/.test(env.toasts()),
      `${JSON.stringify(stored(env.win).sbWhitelistChannels)} ${env.toasts()}`);
    opts.videoId = 'zzzzzzzzzzz';
    opts.author = 'List Channel';
    await press(env.win, 56);
    t(n('...once its own video is reported: that channel goes on the list'),
      JSON.stringify(stored(env.win).sbWhitelistChannels) === '["List Channel"]', JSON.stringify(stored(env.win).sbWhitelistChannels));
  }
  {
    // It can begin with the video that was open before, and take long to load.
    const clock = {};
    const env = await boot({ shortcut_key_8: 'sb_whitelist_channel' }, [seg('sponsor', 30, 60)], { clock });
    const says = (state) => env.win.dispatchEvent(new env.win.CustomEvent('yt-player-state-change', { detail: { state, videoId: VIDEO_ID } }));
    env.win.location.hash = '#/watch?list=PL0123456789A';
    await wait(50);
    clock.now += 60000;
    says(3);
    await press(env.win, 56);
    const early = JSON.stringify(stored(env.win).sbWhitelistChannels || []);
    t(n('...a minute later too, as long as the playlist has not played'), early === '[]' && /not known yet/.test(env.toasts()), `${early} ${env.toasts()}`);
    says(1);
    clock.now += 1000;
    await press(env.win, 56);
    t(n('...and once it plays with the same video: the playlist began with it'),
      JSON.stringify(stored(env.win).sbWhitelistChannels) === '["Some Channel"]', JSON.stringify(stored(env.win).sbWhitelistChannels));
  }
  {
    // webOS 25: the player has no author, the title tray names the channel.
    const tray = '<ytlr-video-title-tray><ytlr-video-metadata-line><yt-formatted-string>Tray Channel' +
      '</yt-formatted-string></ytlr-video-metadata-line></ytlr-video-title-tray>';
    const env = await boot({ shortcut_key_8: 'sb_whitelist_channel' }, [seg('sponsor', 30, 60)], { author: '' });
    env.win.document.body.insertAdjacentHTML('beforeend', tray);
    await press(env.win, 56);
    t(n('whitelist action, no author: the title tray names the channel'),
      JSON.stringify(stored(env.win).sbWhitelistChannels) === '["Tray Channel"]', JSON.stringify(stored(env.win).sbWhitelistChannels));
    // The tray has no video identity: with the player on another video it is not read.
    const other = await boot({ shortcut_key_8: 'sb_whitelist_channel' }, [seg('sponsor', 30, 60)], { author: '', videoId: 'zzzzzzzzzzz' });
    other.win.document.body.insertAdjacentHTML('beforeend', tray);
    await press(other.win, 56);
    t(n('whitelist action, no author, the video before reported: the tray is not taken for this one'),
      JSON.stringify(stored(other.win).sbWhitelistChannels || []) === '[]', JSON.stringify(stored(other.win).sbWhitelistChannels));
  }

  {
    // 1.0.1 listed a joint video on webOS 25 by all its channels' names; now it is its uploader's.
    const JOINT = 'DESH and Young Fly';
    const bootJoint = async (author) => {
      const env = await boot({ shortcut_key_8: 'sb_whitelist_channel', sbWhitelistChannels: [JOINT, 'Other Channel'] }, [seg('sponsor', 30, 60)], { author, beforeEval: page });
      await wait(3000);
      await env.playTo(30.2);
      return env;
    };
    // There before the app looks for the channel, as the title of the video before is.
    const page = ({ document }) => {
      document.body.insertAdjacentHTML('beforeend', '<ytlr-watch-page></ytlr-watch-page><ytlr-video-title-tray><ytlr-video-metadata-line>' +
        `<yt-formatted-string>${JOINT}</yt-formatted-string></ytlr-video-metadata-line></ytlr-video-title-tray>`);
      const owner = { videoOwnerRenderer: { title: { runs: [{ text: 'DESH' }, { text: ' and ' }, { text: 'Young Fly' }] } } };
      document.querySelector('ytlr-watch-page').__instance = { props: { data: { contents: { singleColumnWatchNextResults: { results: { results: {
        contents: [{ itemSectionRenderer: { contents: [{ videoMetadataRenderer: { owner } }] } }] } } } } } } };
    };
    const env = await bootJoint('');
    t(n('a joint video on the list by all its channels: nothing is skipped'), env.state.time === 30.2, env.state.time);
    await press(env.win, 56);
    t(n('...and the action takes it off'), JSON.stringify(stored(env.win).sbWhitelistChannels) === '["Other Channel"]' && /skips on DESH again/.test(env.toasts()),
      `${JSON.stringify(stored(env.win).sbWhitelistChannels)} ${env.toasts()}`);
    const next = await bootJoint('Next One');
    t(n('...another channel\'s video, the title still of that one: skipped'), next.state.time === 60, next.state.time);
    const prefix = await bootJoint('DES');
    t(n('...also when its name is the beginning of that one\'s'), prefix.state.time === 60, prefix.state.time);
    const capitals = await bootJoint('desh');
    t(n('...the uploader in other capitals: nothing is skipped'), capitals.state.time === 30.2, capitals.state.time);
  }

  // ---- Undo with Blue, the time saved ----
  // The page's clock stands still unless moved, so the 8 s window cannot run out by itself.
  {
    const clock = {};
    // Earlier runs saved 100 s in 4 skips: this one's is added to them.
    const env = await boot({ sbTimeSaved: 100, sbSkipCount: 4 }, [seg('sponsor', 30, 60)], { clock });
    await env.playTo(30.2);
    t(n('undo: the segment was skipped'), env.state.time === 60);
    await wait(300);
    t(n('stats: the time saved is added to the total so far'),
      stored(env.win).sbTimeSaved === 100 + (60 - 30.2) && stored(env.win).sbSkipCount === 5,
      JSON.stringify([stored(env.win).sbTimeSaved, stored(env.win).sbSkipCount]));
    await press(env.win, BLUE);
    t(n('undo: Blue just after goes back to where the skip started'), Math.abs(env.state.time - 30.2) < 0.01, String(env.state.time));
    await env.playTo(31);
    t(n('undo: ...and the segment plays'), env.state.time === 31, String(env.state.time));
    t(n('undo: "Skip undone" is shown'), env.toasts().indexOf('Skip undone') !== -1, env.toasts());
    await wait(300);
    t(n('stats: the undone skip is taken off again, the earlier ones stay'),
      Math.abs(stored(env.win).sbTimeSaved - 100) < 1e-9 && stored(env.win).sbSkipCount === 4,
      JSON.stringify([stored(env.win).sbTimeSaved, stored(env.win).sbSkipCount]));
    t(n('report off: nothing is sent'), env.reported.length === 0, env.reported.join());
  }
  // The settings open over a video that plays on: what a skip changes is seen in them.
  {
    const env = await boot({ sbTimeSaved: 100, sbSkipCount: 4 }, [seg('sponsor', 30, 60)]);
    env.win.foxtended_showOptionsPanel(true);
    const row = () => env.win.document.querySelector('.row[data-key="@saved"] .tip');
    for (const topic of env.win.document.querySelectorAll('.cat')) if (!row()) topic.click();
    const main = env.win.document.querySelector('.main');
    let drawings = 0;
    const settle = async (act) => {
      await act();
      await wait(50);
      const said = `${row().textContent} after ${drawings}`;
      drawings = 0;
      return said;
    };
    Object.defineProperty(main, 'className', { configurable: true, get: () => 'main', set: () => { drawings++; } });
    const first = await settle(() => { });
    const then = await settle(() => env.playTo(30.2));
    t(n('the time saved in the open settings follows a skip, in one drawing'), first === '1 min 40 s after 0' && then === '2 min 10 s after 1', `${first}, ${then}`);
  }
  // Pressed twice because the TV did not answer, both read together: done once.
  // The second would go on to the highlight, as a press a moment later does.
  for (const [label, cfg, at] of [['a segment offered to skip', { sbMode_sponsor: 'manual_skip' }, 60], ['a skip taken back', {}, 30.2]]) {
    const env = await boot(cfg, [seg('sponsor', 30, 60), seg('poi_highlight', 400, 400, 'poi')]);
    await env.playTo(30.2);
    for (let i = 0; i < 2; i++) {
      for (const [code, type] of [[BLUE, 'keydown'], [167, 'keydown'], [BLUE, 'keyup'], [167, 'keyup']]) {
        trustedKey(env.win, code, env.win.document.body, type);
      }
    }
    await wait(200);
    t(n(`${label}, Blue pressed twice on a busy TV: once, to ${at} s`), env.state.time === at, String(env.state.time));
    await press(env.win, BLUE);
    t(n(`${label}: ...the next Blue goes to the highlight`), env.state.time === 400, String(env.state.time));
  }
  for (const [label, seekAway, swallowed] of [
    ['undo after a seek', 70, false],
    ['undo after a seek close by', 61, false],
    ['undo after a seek, the skip’s own seeked lost', 70, true],
    ['undo after playing on', null, false]
  ]) {
    // Skipped from 30.2 to 60, five seconds on: a seek of the viewer's ends the
    // undo, though each target is within what playing could have reached.
    const clock = {};
    const env = await boot({ sbTimeSaved: 100, sbSkipCount: 4 }, [seg('sponsor', 30, 60)], { clock });
    // The skip's own seek sends no 'seeked': the undo is armed all the same,
    // not landed.
    if (swallowed) env.state.dropSeeked = 1;
    await env.playTo(30.2);
    t(n(label + ': precondition: the segment was skipped'), env.state.time === 60, String(env.state.time));
    await wait(30);
    t(n(label + ': precondition: the skip can be undone'), !!env.sb().lastAutoSkip && !!env.sb().lastAutoSkip.landed === !swallowed,
      JSON.stringify(env.sb().lastAutoSkip));
    clock.now += 5000;
    if (seekAway) {
      env.video.currentTime = seekAway;
      await wait(30);
    } else {
      await env.playTo(70);
    }
    await press(env.win, BLUE);
    if (seekAway) {
      t(n(label + ': Blue stays where the viewer went'), env.state.time === seekAway, String(env.state.time));
      t(n(label + ': "Skip undone" is not shown'), env.toasts().indexOf('Skip undone') === -1, env.toasts());
    } else {
      t(n(label + ': Blue still goes back'), Math.abs(env.state.time - 30.2) < 0.01, String(env.state.time));
    }
  }
  {
    // localStorage emptied: a skip before the copy of the settings is read
    // adds to the copy's totals, and its undo after the read takes it off them.
    const clock = {};
    let release;
    const gate = new Promise((r) => { release = r; });
    const copy = savedCopy([['foxtended-configuration', JSON.stringify({ sbTimeSaved: 100, sbSkipCount: 4, foxThemeApplied: true })]]);
    const env = await boot({}, [seg('sponsor', 30, 60)], { clock, copy, idb: { gate } });
    await env.playTo(30.2);
    t(n('stats before the read: precondition: the segment was skipped'), env.state.time === 60, String(env.state.time));
    release();
    await wait(400);
    t(n('stats before the read: the skip is added to the restored totals'),
      Math.abs(stored(env.win).sbTimeSaved - (100 + 60 - 30.2)) < 1e-9 && stored(env.win).sbSkipCount === 5,
      JSON.stringify([stored(env.win).sbTimeSaved, stored(env.win).sbSkipCount]));
    await press(env.win, BLUE);
    await wait(300);
    t(n('stats before the read: its undo after the read leaves the restored totals'),
      Math.abs(stored(env.win).sbTimeSaved - 100) < 1e-9 && stored(env.win).sbSkipCount === 4,
      JSON.stringify([stored(env.win).sbTimeSaved, stored(env.win).sbSkipCount]));
  }
  {
    // A skip before the read, and localStorage refusing the shared record: the
    // skip stays in the journal, and the next start adds it to the copy's totals.
    const clock = {};
    let release;
    const gate = new Promise((r) => { release = r; });
    const copy = savedCopy([['foxtended-configuration', JSON.stringify({ sbTimeSaved: 100, sbSkipCount: 4, foxThemeApplied: true })]]);
    const opts = { clock, copy, idb: { gate }, refuse: ['foxtended-configuration'] };
    const env = await boot({}, [seg('sponsor', 30, 60)], opts);
    await env.playTo(30.2);
    t(n('refused shared record: precondition: the segment was skipped'), env.state.time === 60, String(env.state.time));
    // Refused before the read too: the restore's own refusal is one more.
    const refusedBefore = opts.refused || 0;
    release();
    // The restore is over once its journal has the account's counts taken out
    // (they are in the account's copy): before that, the check below would pass
    // with no restore at all.
    const journal = () => { try { return JSON.parse(env.win.localStorage.getItem('foxtended-settings-changed')); } catch { return null; } };
    const settled = await until(() => {
      const j = journal();
      return !!j && !!j.own && !!j.own[''] && Object.keys(j.own[''].counted || {}).length === 0;
    }, 3000);
    t(n('refused shared record: precondition: the restore ran'), settled && opts.refused > refusedBefore,
      JSON.stringify(journal()) + ' ' + refusedBefore + '->' + opts.refused);
    t(n('refused shared record: precondition: localStorage refused it'), opts.refused > 0, String(opts.refused));
    const left = {};
    for (let i = 0; i < env.win.localStorage.length; i++) {
      const k = env.win.localStorage.key(i);
      left[k] = env.win.localStorage.getItem(k);
    }
    const next = await boot({}, [seg('sponsor', 30, 60)], { copy, storage: left });
    await wait(400);
    t(n('refused shared record: the next start has the totals of the copy with the skip'),
      Math.abs(stored(next.win).sbTimeSaved - (100 + 60 - 30.2)) < 1e-9 && stored(next.win).sbSkipCount === 5,
      JSON.stringify([stored(next.win).sbTimeSaved, stored(next.win).sbSkipCount]));
  }
  {
    // Separate settings on in the copy and a skip before the read; localStorage
    // refuses both records and the copy aborts its writes: the skip stays in
    // the journal, and the next start adds it once.
    const clock = {};
    let release;
    const gate = new Promise((r) => { release = r; });
    const PROFILE = 'foxtended-configuration::' + hashString('accountId=abc');
    const copy = savedCopy([
      ['foxtended-configuration', JSON.stringify({ perAccountSettings: true, foxThemeApplied: true })],
      [PROFILE, JSON.stringify({ sbTimeSaved: 100, sbSkipCount: 4 })]
    ]);
    const storage = { 'yt.leanback.default::last-identity-used': JSON.stringify({ data: { accountId: 'abc' } }) };
    const idb = { gate, abortWrites: true, txIds: [] };
    const opts = { clock, copy, storage, idb, refuse: ['foxtended-configuration', PROFILE] };
    const env = await boot({}, [seg('sponsor', 30, 60)], opts);
    await env.playTo(30.2);
    t(n('both refused, copy aborts: precondition: the segment was skipped'), env.state.time === 60, String(env.state.time));
    release();
    const tried = await until(() => idb.txIds.some(([note]) => note === 'put ' + PROFILE), 3000);
    t(n('both refused, copy aborts: precondition: the account\u2019s record was tried in the copy, and aborted'),
      tried && copy.get(PROFILE) === JSON.stringify({ sbTimeSaved: 100, sbSkipCount: 4 }), JSON.stringify(idb.txIds));
    await wait(50);
    const journal = JSON.parse(env.win.localStorage.getItem('foxtended-settings-changed') || 'null');
    t(n('both refused, copy aborts: the skip stays in the journal'),
      !!journal && !!journal.own && !!journal.own[''] && !!journal.own[''].counted.sbSkipCount, JSON.stringify(journal));
    const left = {};
    for (let i = 0; i < env.win.localStorage.length; i++) {
      const k = env.win.localStorage.key(i);
      left[k] = env.win.localStorage.getItem(k);
    }
    const next = await boot({}, [seg('sponsor', 30, 60)], { copy, storage: left });
    const own = () => JSON.parse(next.win.localStorage.getItem(PROFILE) || '{}');
    await until(() => own().sbSkipCount !== undefined, 3000);
    t(n('both refused, copy aborts: the next start has the account\u2019s totals with the skip, once'),
      Math.abs(own().sbTimeSaved - (100 + 60 - 30.2)) < 1e-9 && own().sbSkipCount === 5, JSON.stringify(own()));
  }
  {
    // Two owners of one account: a skip with no account loaded, then Separate
    // Settings switched on and a skip in the account, both before the read. The
    // first merge into the account's record is refused, the second (with both
    // skips) stored; the shared record and the copy refuse theirs. The next
    // start has each skip once.
    const clock = {};
    let release;
    const gate = new Promise((r) => { release = r; });
    const PROFILE = 'foxtended-configuration::' + hashString('accountId=abc');
    const copy = savedCopy([
      ['foxtended-configuration', JSON.stringify({ perAccountSettings: true, foxThemeApplied: true })],
      [PROFILE, JSON.stringify({ sbTimeSaved: 100, sbSkipCount: 4 })]
    ]);
    const storage = { 'yt.leanback.default::last-identity-used': JSON.stringify({ data: { accountId: 'abc' } }) };
    const idb = { gate, abortWrites: true };
    // After the release the account's record is written twice: back from the
    // copy, then with the first owner's merge (the copy's 4 skips and its 1).
    // The merge is the one refused, known by what it holds, not by its place
    // among the writes.
    const ctl = { armed: false, refusedProfile: 0 };
    const firstMerge = (value) => { try { return JSON.parse(value).sbSkipCount === 5; } catch { return false; } };
    const beforeEvaluate = (w) => {
      const real = w.localStorage;
      const check = (key, value) => {
        if (key === 'foxtended-configuration') throw new Error('QuotaExceededError');
        if (key === PROFILE && ctl.armed && firstMerge(value)) { ctl.refusedProfile++; throw new Error('QuotaExceededError'); }
      };
      const proxy = new Proxy(real, {
        get(target, prop) {
          if (prop === 'setItem') return (key, value) => { check(key, value); target.setItem(key, value); };
          const value = Reflect.get(target, prop);
          return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, prop, value) { check(prop, String(value)); target.setItem(prop, String(value)); return true; }
      });
      Object.defineProperty(w, 'localStorage', { configurable: true, get: () => proxy });
    };
    const env = await boot({}, [seg('sponsor', 30, 60), seg('sponsor', 70, 80)], { clock, copy, storage, idb, beforeEvaluate });
    await env.playTo(30.2);
    t(n('two owners: precondition: the first segment was skipped with no account loaded'), env.state.time === 60, String(env.state.time));
    const separate = setting(env.win, 'perAccountSettings').click();
    t(n('two owners: precondition: Separate settings switched on before the read'), separate.checked);
    await wait(100);
    await env.playTo(70.2);
    t(n('two owners: precondition: the second segment was skipped in the account'), env.state.time === 80, String(env.state.time));
    await wait(300);
    ctl.armed = true;
    release();
    const merged = await until(() => { try { return JSON.parse(env.win.localStorage.getItem(PROFILE)).sbSkipCount === 6; } catch { return false; } }, 3000);
    t(n('two owners: precondition: the first write was refused, the second stored both skips'),
      merged && ctl.refusedProfile === 1, `${ctl.refusedProfile} ${env.win.localStorage.getItem(PROFILE)}`);
    await wait(100);
    const left = {};
    for (let i = 0; i < env.win.localStorage.length; i++) {
      const k = env.win.localStorage.key(i);
      left[k] = env.win.localStorage.getItem(k);
    }
    const next = await boot({}, [seg('sponsor', 30, 60)], { copy, storage: left });
    const own = () => JSON.parse(next.win.localStorage.getItem(PROFILE) || '{}');
    const recovered = await until(() => next.win.localStorage.getItem('foxtended-settings-recovering') === null, 3000);
    t(n('two owners: precondition: the next start recovered (the mark left, then cleared)'),
      left['foxtended-settings-recovering'] === '1' && recovered, String(left['foxtended-settings-recovering']));
    await wait(100);
    t(n('two owners: the next start has each skip once'),
      own().sbSkipCount === 6 && Math.abs(own().sbTimeSaved - (100 + (60 - 30.2) + (80 - 70.2))) < 1e-9, JSON.stringify(own()));
  }
  {
    // Its control: the copy stores the account's merged record, so the journal
    // lets the skip go and the next start (the copy's 129.8 s) does not add it
    // again.
    const clock = {};
    let release;
    const gate = new Promise((r) => { release = r; });
    const PROFILE = 'foxtended-configuration::' + hashString('accountId=abc');
    const copy = savedCopy([
      ['foxtended-configuration', JSON.stringify({ perAccountSettings: true, foxThemeApplied: true })],
      [PROFILE, JSON.stringify({ sbTimeSaved: 100, sbSkipCount: 4 })]
    ]);
    const storage = { 'yt.leanback.default::last-identity-used': JSON.stringify({ data: { accountId: 'abc' } }) };
    const opts = { clock, copy, storage, idb: { gate }, refuse: ['foxtended-configuration', PROFILE] };
    const env = await boot({}, [seg('sponsor', 30, 60)], opts);
    await env.playTo(30.2);
    release();
    const stored = await until(() => { try { return JSON.parse(copy.get(PROFILE)).sbSkipCount === 5; } catch { return false; } }, 3000);
    t(n('both refused, copy stores: precondition: the copy has the account\u2019s merged totals'), stored, copy.get(PROFILE));
    const cleared = await until(() => {
      const j = JSON.parse(env.win.localStorage.getItem('foxtended-settings-changed') || 'null');
      return !!j && !!j.own && !!j.own[''] && Object.keys(j.own[''].counted || {}).length === 0;
    }, 2000);
    t(n('both refused, copy stores: the journal lets the skip go'), cleared, env.win.localStorage.getItem('foxtended-settings-changed'));
    const left = {};
    for (let i = 0; i < env.win.localStorage.length; i++) {
      const k = env.win.localStorage.key(i);
      left[k] = env.win.localStorage.getItem(k);
    }
    const next = await boot({}, [seg('sponsor', 30, 60)], { copy, storage: left });
    const own = () => JSON.parse(next.win.localStorage.getItem(PROFILE) || '{}');
    await until(() => own().sbSkipCount !== undefined, 3000);
    t(n('both refused, copy stores: the next start counts the skip once'),
      Math.abs(own().sbTimeSaved - (100 + 60 - 30.2)) < 1e-9 && own().sbSkipCount === 5, JSON.stringify(own()));
  }
  for (const laterWrite of [false, true]) {
    // The account's record in localStorage refuses the merge and the copy takes
    // it (129.8 s): the next start takes the copy's, not the 100 s left behind.
    // With a later write stored locally and refused by the copy, the local
    // record is the newest.
    const name = laterWrite ? 'stale record, written later' : 'stale record';
    const clock = {};
    let release;
    const gate = new Promise((r) => { release = r; });
    const PROFILE = 'foxtended-configuration::' + hashString('accountId=abc');
    const old = JSON.stringify({ sbTimeSaved: 100, sbSkipCount: 4 });
    const copy = savedCopy([
      ['foxtended-configuration', JSON.stringify({ perAccountSettings: true, foxThemeApplied: true })],
      [PROFILE, old]
    ]);
    const storage = { 'yt.leanback.default::last-identity-used': JSON.stringify({ data: { accountId: 'abc' } }), [PROFILE]: old };
    const idb = { gate };
    const opts = { clock, copy, storage, idb, refuse: ['foxtended-configuration', PROFILE] };
    const env = await boot({}, [seg('sponsor', 30, 60), seg('sponsor', 70, 80)], opts);
    await env.playTo(30.2);
    t(n(name + ': precondition: the segment was skipped'), env.state.time === 60, String(env.state.time));
    release();
    const inCopy = await until(() => { try { return JSON.parse(copy.get(PROFILE)).sbSkipCount === 5; } catch { return false; } }, 3000);
    t(n(name + ': precondition: the copy has the merged totals'), inCopy, copy.get(PROFILE));
    t(n(name + ': precondition: localStorage still has the older record'), env.win.localStorage.getItem(PROFILE) === old,
      env.win.localStorage.getItem(PROFILE));
    t(n(name + ': the record is marked as older than the copy'),
      await until(() => (env.win.localStorage.getItem('foxtended-settings-seeded') || '').indexOf(PROFILE) !== -1, 2000),
      String(env.win.localStorage.getItem('foxtended-settings-seeded')));
    if (laterWrite) {
      idb.abortWrites = true;
      opts.refuse.splice(opts.refuse.indexOf(PROFILE), 1);
      await env.playTo(70.2);
      t(n(name + ': precondition: the second segment was skipped'), env.state.time === 80, String(env.state.time));
      const local = await until(() => { try { return JSON.parse(env.win.localStorage.getItem(PROFILE)).sbSkipCount === 6; } catch { return false; } }, 2000);
      t(n(name + ': precondition: the later write is in localStorage only'),
        local && JSON.parse(copy.get(PROFILE)).sbSkipCount === 5, String(env.win.localStorage.getItem(PROFILE)));
      t(n(name + ': the mark goes with it'),
        (env.win.localStorage.getItem('foxtended-settings-seeded') || '').indexOf(PROFILE) === -1,
        String(env.win.localStorage.getItem('foxtended-settings-seeded')));
    }
    await wait(50);
    const left = {};
    for (let i = 0; i < env.win.localStorage.length; i++) {
      const k = env.win.localStorage.key(i);
      left[k] = env.win.localStorage.getItem(k);
    }
    const next = await boot({}, [seg('sponsor', 30, 60)], { copy, storage: left });
    const want = laterWrite ? 6 : 5;
    const own = () => JSON.parse(next.win.localStorage.getItem(PROFILE) || '{}');
    // Waited for the restore to finish (its mark gone), not for the totals:
    // localStorage may hold the wanted count before the copy is read.
    const finished = await until(() => next.win.localStorage.getItem('foxtended-settings-recovering') === null, 3000);
    t(n(name + ': precondition: the next start finished its restore'), finished);
    await wait(100);
    const saved = 100 + (60 - 30.2) + (laterWrite ? 80 - 70.2 : 0);
    t(n(name + ': the next start has the newest totals, each skip once'),
      own().sbSkipCount === want && Math.abs(own().sbTimeSaved - saved) < 1e-9, JSON.stringify(own()));
  }
  {
    // An earlier run marked the account's record as older than the copy. This
    // one skips before the read and stores the merge in localStorage, while the
    // shared record is refused and the copy's write aborts: the mark goes, and
    // the next start keeps the local record, not the copy's older one.
    const clock = {};
    let release;
    const gate = new Promise((r) => { release = r; });
    const PROFILE = 'foxtended-configuration::' + hashString('accountId=abc');
    const old = JSON.stringify({ sbTimeSaved: 100, sbSkipCount: 4 });
    const copy = savedCopy([
      ['foxtended-configuration', JSON.stringify({ perAccountSettings: true, foxThemeApplied: true })],
      [PROFILE, old]
    ]);
    const storage = {
      'yt.leanback.default::last-identity-used': JSON.stringify({ data: { accountId: 'abc' } }),
      [PROFILE]: JSON.stringify({ sbTimeSaved: 0, sbSkipCount: 0 }),
      'foxtended-settings-recovering': '1',
      'foxtended-settings-seeded': JSON.stringify([PROFILE])
    };
    const opts = { clock, copy, storage, idb: { gate, abortWrites: true }, refuse: ['foxtended-configuration'] };
    const env = await boot({}, [seg('sponsor', 30, 60)], opts);
    await env.playTo(30.2);
    t(n('marked, merge stored: precondition: the segment was skipped'), env.state.time === 60, String(env.state.time));
    release();
    const merged = await until(() => { try { return JSON.parse(env.win.localStorage.getItem(PROFILE)).sbSkipCount === 5; } catch { return false; } }, 3000);
    t(n('marked, merge stored: precondition: localStorage has the merge, the copy its older record, the shared record refused'),
      merged && copy.get(PROFILE) === old && opts.refused > 0 && env.win.localStorage.getItem('foxtended-settings-recovering') === '1',
      `${env.win.localStorage.getItem(PROFILE)} ${copy.get(PROFILE)} ${opts.refused}`);
    t(n('marked, merge stored: the mark goes'),
      (env.win.localStorage.getItem('foxtended-settings-seeded') || '').indexOf(PROFILE) === -1,
      String(env.win.localStorage.getItem('foxtended-settings-seeded')));
    await wait(50);
    const left = {};
    for (let i = 0; i < env.win.localStorage.length; i++) {
      const k = env.win.localStorage.key(i);
      left[k] = env.win.localStorage.getItem(k);
    }
    const next = await boot({}, [seg('sponsor', 30, 60)], { copy, storage: left });
    const own = () => JSON.parse(next.win.localStorage.getItem(PROFILE) || '{}');
    const recovered = await until(() => next.win.localStorage.getItem('foxtended-settings-recovering') === null, 3000);
    t(n('marked, merge stored: precondition: the next start recovered (the mark left, then cleared)'),
      left['foxtended-settings-recovering'] === '1' && recovered, String(left['foxtended-settings-recovering']));
    await wait(100);
    t(n('marked, merge stored: the next start keeps the merge, the skip once'),
      own().sbSkipCount === 5 && Math.abs(own().sbTimeSaved - (100 + 60 - 30.2)) < 1e-9, JSON.stringify(own()));
  }
  {
    // The same with Separate Settings for Each Account: the counters are the
    // account's, and the skip before the read adds to the account's totals.
    const clock = {};
    let release;
    const gate = new Promise((r) => { release = r; });
    const PROFILE = 'foxtended-configuration::' + hashString('accountId=abc');
    const copy = savedCopy([
      ['foxtended-configuration', JSON.stringify({ perAccountSettings: true, foxThemeApplied: true })],
      [PROFILE, JSON.stringify({ sbTimeSaved: 100, sbSkipCount: 4 })]
    ]);
    const storage = { 'yt.leanback.default::last-identity-used': JSON.stringify({ data: { accountId: 'abc' } }) };
    const env = await boot({}, [seg('sponsor', 30, 60)], { clock, copy, storage, idb: { gate } });
    await env.playTo(30.2);
    release();
    await wait(400);
    const own = () => JSON.parse(env.win.localStorage.getItem(PROFILE) || '{}');
    t(n('stats before the read, per account: the skip is added to the account’s totals'),
      Math.abs(own().sbTimeSaved - (100 + 60 - 30.2)) < 1e-9 && own().sbSkipCount === 5, JSON.stringify(own()));
    await press(env.win, BLUE);
    await wait(300);
    t(n('stats before the read, per account: its undo leaves the account’s totals'),
      Math.abs(own().sbTimeSaved - 100) < 1e-9 && own().sbSkipCount === 4, JSON.stringify(own()));
  }
  {
    // A skip in one account, then a switch to another within the 8 s: Blue
    // takes nothing back, so neither account's totals change for it.
    const clock = {};
    const A = 'foxtended-configuration::' + hashString('accountId=abc');
    const B = 'foxtended-configuration::' + hashString('accountId=xyz');
    const storage = {
      'yt.leanback.default::last-identity-used': JSON.stringify({ data: { accountId: 'abc' } }),
      [A]: JSON.stringify({ sbTimeSaved: 100, sbSkipCount: 4 }),
      [B]: JSON.stringify({ sbTimeSaved: 7, sbSkipCount: 1 })
    };
    const env = await boot({ perAccountSettings: true }, [seg('sponsor', 30, 60)], { clock, storage });
    const rec = (key) => JSON.parse(env.win.localStorage.getItem(key) || '{}');
    await env.playTo(30.2);
    t(n('switch after a skip: precondition: the segment was skipped'), env.state.time === 60, String(env.state.time));
    t(n('switch after a skip: precondition: the skip is in the first account’s totals'),
      await until(() => rec(A).sbSkipCount === 5, 2000), JSON.stringify(rec(A)));
    const changes = [];
    env.win.addEventListener('foxtended-profile-change', (e) => changes.push(e.detail));
    env.win.localStorage.setItem('yt.leanback.default::last-identity-used', JSON.stringify({ data: { accountId: 'xyz' } }));
    env.win.dispatchEvent(new env.win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: true } }));
    env.win.dispatchEvent(new env.win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: false } }));
    t(n('switch after a skip: precondition: switched from the first account to the other'),
      changes.length === 1 && changes[0].from === hashString('accountId=abc') && changes[0].to === hashString('accountId=xyz'),
      JSON.stringify(changes));
    await press(env.win, BLUE);
    t(n('switch after a skip: Blue does not go back'), env.state.time === 60, String(env.state.time));
    t(n('switch after a skip: no "Skip undone"'), env.toasts().indexOf('Skip undone') === -1, env.toasts());
    await wait(300);
    t(n('switch after a skip: the other account’s totals are untouched'),
      rec(B).sbTimeSaved === 7 && rec(B).sbSkipCount === 1, JSON.stringify(rec(B)));
    t(n('switch after a skip: the first account keeps the skip'),
      Math.abs(rec(A).sbTimeSaved - (100 + 60 - 30.2)) < 1e-9 && rec(A).sbSkipCount === 5, JSON.stringify(rec(A)));
  }
  {
    // The same while the copy is read: separate settings switched on in abc, a
    // skip there, then a switch to xyz that waits for the read. Blue takes
    // nothing back from xyz.
    const clock = {};
    let release;
    const gate = new Promise((r) => { release = r; });
    const A = 'foxtended-configuration::' + hashString('accountId=abc');
    const B = 'foxtended-configuration::' + hashString('accountId=xyz');
    const copy = savedCopy([
      ['foxtended-configuration', JSON.stringify({ perAccountSettings: false, foxThemeApplied: true, enableSponsorBlock: true })],
      [A, JSON.stringify({ sbTimeSaved: 100, sbSkipCount: 4 })],
      [B, JSON.stringify({ sbTimeSaved: 7, sbSkipCount: 1 })]
    ]);
    const storage = { 'yt.leanback.default::last-identity-used': JSON.stringify({ data: { accountId: 'abc' } }) };
    const env = await boot({}, [seg('sponsor', 30, 60)], { clock, copy, storage, idb: { gate } });
    const rec = (key) => JSON.parse(env.win.localStorage.getItem(key) || '{}');
    const box = setting(env.win, 'perAccountSettings');
    t(n('switch during the read: precondition: separate settings off before the read'), !box.checked);
    box.click();
    t(n('switch during the read: precondition: on now'), box.checked === true);
    await env.playTo(30.2);
    t(n('switch during the read: precondition: the segment was skipped'), env.state.time === 60, String(env.state.time));
    const changes = [];
    env.win.addEventListener('foxtended-profile-change', (e) => changes.push(e.detail));
    env.win.localStorage.setItem('yt.leanback.default::last-identity-used', JSON.stringify({ data: { accountId: 'xyz' } }));
    env.win.dispatchEvent(new env.win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: true } }));
    env.win.dispatchEvent(new env.win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: false } }));
    t(n('switch during the read: precondition: the switch waits for the read'), changes.length === 0, JSON.stringify(changes));
    release();
    const loaded = await until(() => changes.length > 0, 3000);
    t(n('switch during the read: precondition: the read loads xyz, from none'), loaded && changes[0].from === null &&
      changes[0].to === hashString('accountId=xyz'), JSON.stringify(changes));
    t(n('switch during the read: precondition: the skip went to abc’s totals'),
      await until(() => rec(A).sbSkipCount === 5, 2000), JSON.stringify(rec(A)));
    // The panel stays open and keeps Blue from the player, so the undo is asked
    // for directly.
    t(n('switch during the read: precondition: the skip can still be taken back by time and place'),
      !!env.sb() && !!env.sb().lastAutoSkip, JSON.stringify(env.sb() && env.sb().lastAutoSkip));
    const undone = env.sb().undoLastSkip();
    t(n('switch during the read: the undo takes nothing back'), undone === false && env.state.time === 60,
      undone + ' ' + env.state.time);
    await wait(300);
    t(n('switch during the read: xyz’s totals are untouched'), rec(B).sbTimeSaved === 7 && rec(B).sbSkipCount === 1,
      JSON.stringify(rec(B)));
    t(n('switch during the read: abc keeps the skip'),
      Math.abs(rec(A).sbTimeSaved - (100 + 60 - 30.2)) < 1e-9 && rec(A).sbSkipCount === 5, JSON.stringify(rec(A)));
  } {
    // A skip before the read with no account loaded: the read puts it in
    // abc's totals and loads abc. A switch to xyz after that ends the undo.
    const clock = {};
    let release;
    const gate = new Promise((r) => { release = r; });
    const A = 'foxtended-configuration::' + hashString('accountId=abc');
    const B = 'foxtended-configuration::' + hashString('accountId=xyz');
    const copy = savedCopy([
      ['foxtended-configuration', JSON.stringify({ perAccountSettings: true, foxThemeApplied: true })],
      [A, JSON.stringify({ sbTimeSaved: 100, sbSkipCount: 4 })],
      [B, JSON.stringify({ sbTimeSaved: 7, sbSkipCount: 1 })]
    ]);
    const storage = { 'yt.leanback.default::last-identity-used': JSON.stringify({ data: { accountId: 'abc' } }) };
    const env = await boot({}, [seg('sponsor', 30, 60)], { clock, copy, storage, idb: { gate } });
    const rec = (key) => JSON.parse(env.win.localStorage.getItem(key) || '{}');
    await env.playTo(30.2);
    t(n('switch after the read: precondition: skipped before the read'), env.state.time === 60, String(env.state.time));
    const changes = [];
    env.win.addEventListener('foxtended-profile-change', (e) => changes.push(e.detail));
    release();
    t(n('switch after the read: precondition: the read put the skip in abc’s totals'),
      await until(() => rec(A).sbSkipCount === 5, 3000), JSON.stringify(rec(A)));
    env.win.localStorage.setItem('yt.leanback.default::last-identity-used', JSON.stringify({ data: { accountId: 'xyz' } }));
    env.win.dispatchEvent(new env.win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: true } }));
    env.win.dispatchEvent(new env.win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: false } }));
    t(n('switch after the read: precondition: abc loaded from none, then xyz from abc'), changes.length === 2 &&
      changes[0].from === null && changes[1].from === hashString('accountId=abc') && changes[1].to === hashString('accountId=xyz'),
    JSON.stringify(changes));
    await press(env.win, BLUE);
    t(n('switch after the read: Blue does not go back'), env.state.time === 60, String(env.state.time));
    await wait(300);
    t(n('switch after the read: xyz’s totals are untouched'), rec(B).sbTimeSaved === 7 && rec(B).sbSkipCount === 1,
      JSON.stringify(rec(B)));
  }

  {
    // Separate settings on, no account readable at the start: the skip goes to
    // the shared totals. An account with a record of its own then loads: Blue
    // must not take the skip off its totals.
    const A = 'foxtended-configuration::' + hashString('accountId=abc');
    const clock = {};
    const storage = { [A]: JSON.stringify({ sbTimeSaved: 100, sbSkipCount: 4 }) };
    const env = await boot({ perAccountSettings: true }, [seg('sponsor', 30, 60)], { clock, storage });
    const rec = (key) => JSON.parse(env.win.localStorage.getItem(key) || '{}');
    await env.playTo(30.2);
    t(n('account loaded after a skip: precondition: skipped with no account loaded'), env.state.time === 60, String(env.state.time));
    const changes = [];
    env.win.addEventListener('foxtended-profile-change', (e) => changes.push(e.detail));
    env.win.localStorage.setItem('yt.leanback.default::last-identity-used', JSON.stringify({ data: { accountId: 'abc' } }));
    env.win.dispatchEvent(new env.win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: true } }));
    env.win.dispatchEvent(new env.win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: false } }));
    await wait(50);
    t(n('account loaded after a skip: precondition: abc loaded from none, not by a restore'),
      changes.length === 1 && changes[0].from === null && !changes[0].restored, JSON.stringify(changes));
    await press(env.win, BLUE);
    t(n('account loaded after a skip: Blue does not go back'), env.state.time === 60, String(env.state.time));
    await wait(300);
    t(n('account loaded after a skip: abc’s totals are untouched'), rec(A).sbTimeSaved === 100 && rec(A).sbSkipCount === 4,
      JSON.stringify(rec(A)));
  }
  {
    // The same, but the account has no record yet: it starts from the shared
    // settings, the skip's counters included, so Blue still takes it back there.
    const A = 'foxtended-configuration::' + hashString('accountId=new');
    const clock = {};
    const env = await boot({ perAccountSettings: true, sbTimeSaved: 100, sbSkipCount: 4 }, [seg('sponsor', 30, 60)], { clock });
    const rec = (key) => JSON.parse(env.win.localStorage.getItem(key) || '{}');
    await env.playTo(30.2);
    t(n('new account after a skip: precondition: skipped with no account loaded'), env.state.time === 60, String(env.state.time));
    const changes = [];
    env.win.addEventListener('foxtended-profile-change', (e) => changes.push(e.detail));
    env.win.localStorage.setItem('yt.leanback.default::last-identity-used', JSON.stringify({ data: { accountId: 'new' } }));
    env.win.dispatchEvent(new env.win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: true } }));
    env.win.dispatchEvent(new env.win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: false } }));
    await wait(50);
    t(n('new account after a skip: precondition: started from the shared settings, from none'),
      changes.length === 1 && changes[0].from === null && changes[0].seeded === true, JSON.stringify(changes));
    clock.now += 500;
    await press(env.win, BLUE);
    t(n('new account after a skip: Blue takes the skip back'), Math.abs(env.state.time - 30.2) < 0.01, String(env.state.time));
    await wait(300);
    t(n('new account after a skip: its totals lose the skip they started with'), rec(A).sbSkipCount === 4 && Math.abs(rec(A).sbTimeSaved - 100) < 1e-9,
      JSON.stringify([rec(A).sbTimeSaved, rec(A).sbSkipCount]));
  }
  {
    // Per-account settings in the copy, but no record of this account: it
    // starts from the restored shared totals, which hold the early skip once.
    let release;
    const gate = new Promise((r) => { release = r; });
    const PROFILE = 'foxtended-configuration::' + hashString('accountId=abc');
    const copy = savedCopy([['foxtended-configuration', JSON.stringify({ perAccountSettings: true, foxThemeApplied: true, sbTimeSaved: 100, sbSkipCount: 4 })]]);
    const storage = { 'yt.leanback.default::last-identity-used': JSON.stringify({ data: { accountId: 'abc' } }) };
    const env = await boot({}, [seg('sponsor', 30, 60)], { copy, storage, idb: { gate } });
    await env.playTo(30.2);
    t(n('stats before the read, new account: precondition: the segment was skipped'), env.state.time === 60, String(env.state.time));
    release();
    await wait(400);
    const own = JSON.parse(env.win.localStorage.getItem(PROFILE) || '{}');
    t(n('stats before the read, new account: the skip is counted once'),
      Math.abs(own.sbTimeSaved - (100 + 60 - 30.2)) < 1e-9 && own.sbSkipCount === 5, JSON.stringify(own));
  }
  {
    const env = await boot({ sbReportSkips: true }, [seg('sponsor', 30, 60)]);
    await env.playTo(30.2);
    await wait(50);
    t(n('report on: the skipped segment is reported viewed, by its UUID'),
      env.reported.length === 1 && env.reported[0] === 'POST https://sponsor.ajay.app/api/viewedVideoSponsorTime?UUID=sponsor-30-skip',
      env.reported.join());
  }
  {
    // A jump from the start over a sponsor with a self-promo inside it: both reported.
    const env = await boot({ sbReportSkips: true }, [seg('sponsor', 0, 60), seg('selfpromo', 10, 20)]);
    await wait(50);
    const uuids = env.reported.map((r) => r.split('UUID=')[1]).sort().join();
    t(n('report on: a segment nested in a chain skip is reported too'),
      env.state.seeks.join() === '60' && uuids === 'selfpromo-10-skip,sponsor-0-skip', `${env.state.seeks.join()} ${uuids}`);
  }
  {
    // The jump from the start made at 0.4 s: a segment nested at 0.1 to 0.25 s
    // is behind the playhead, so it is not reported.
    const env = await boot({ sbReportSkips: true }, [seg('sponsor', 0, 60), seg('selfpromo', 0.1, 0.25)], { startAt: 0.4 });
    await wait(50);
    const uuids = env.reported.map((r) => r.split('UUID=')[1]).sort().join();
    t(n('report on: precondition: the jump from the start was made at 0.4 s'), env.state.seeks.join() === '60',
      env.state.seeks.join());
    t(n('report on: a start jump from 0.4 s does not report a segment already behind it'), uuids === 'sponsor-0-skip', uuids);
  }
  for (const [from, want] of [[0.4, 'selfpromo-0.3-skip'], [0, 'selfpromo-0.3-skip,sponsor-0-skip']]) {
    // A chain of 0 to 0.2 and 0.3 to 60: its first segment is crossed only by a jump made before 0.2 s.
    const env = await boot({ sbReportSkips: true }, [seg('sponsor', 0, 0.2), seg('selfpromo', 0.3, 60)], { startAt: from });
    await wait(50);
    const uuids = env.reported.map((r) => r.split('UUID=')[1]).sort().join();
    t(n(`report on: chain from ${from} s: precondition: it jumped to 60`), env.state.seeks.join() === '60', env.state.seeks.join());
    t(n(`report on: chain from ${from} s: reports what the jump crossed`), uuids === want, uuids);
  }
  {
    // 30 to 40 and 40.1 to 60 chain, and the jump lands at the start of a
    // manual segment, which then offers its own skip: Blue within the 8 s takes
    // the auto skip back (to 31 s), not the manual skip to 70 s.
    const clock = {};
    const env = await boot({ sbMode_outro: 'manual_skip' },
      [seg('sponsor', 30, 40), seg('selfpromo', 40.1, 60), seg('outro', 40.1, 70)], { clock });
    await env.playTo(31);
    await wait(50);
    t(n('auto skip onto a manual segment: precondition: the jump stopped at 40.1'), env.state.time === 40.1, String(env.state.time));
    await env.playTo(40.3);
    t(n('auto skip onto a manual segment: precondition: the manual segment is offered'), !!env.sb().currentManualSegment);
    clock.now += 500;
    await press(env.win, BLUE);
    t(n('auto skip onto a manual segment: Blue takes the auto skip back, to 31 s'), Math.abs(env.state.time - 31) < 0.01,
      String(env.state.time));
  }
  {
    // The same with the Skip button clicked (the Magic Remote pointer): it says
    // Skip, so it skips the manual segment, to 70 s.
    const clock = {};
    const env = await boot({ sbMode_outro: 'manual_skip' },
      [seg('sponsor', 30, 40), seg('selfpromo', 40.1, 60), seg('outro', 40.1, 70)], { clock });
    await env.playTo(31);
    await wait(50);
    await env.playTo(40.3);
    const button = env.win.document.querySelector('.foxtended-sb-skip-button');
    t(n('auto skip onto a manual segment, Skip button: precondition: offered'), !!button && !!env.sb().currentManualSegment);
    clock.now += 500;
    if (button) button.click();
    await wait(50);
    t(n('auto skip onto a manual segment, Skip button: skips the manual segment, to 70 s'), Math.abs(env.state.time - 70) < 0.01,
      String(env.state.time));
  }
  {
    // 30 to 40 and 40.1 to 60 chain, and a manual segment at 40.1 cuts the
    // jump at its start: 40.1 to 60 is not crossed, so not reported.
    const env = await boot({ sbReportSkips: true, sbMode_outro: 'manual_skip' },
      [seg('sponsor', 30, 40), seg('selfpromo', 40.1, 60), seg('outro', 40.1, 70)]);
    await env.playTo(31);
    await wait(50);
    const uuids = env.reported.map((r) => r.split('UUID=')[1]).sort().join();
    t(n('report on, cut at a chained start: precondition: the jump stopped at 40.1'), env.state.seeks[0] === 40.1,
      env.state.seeks.join());
    t(n('report on, cut at a chained start: only the segment crossed is reported'), uuids === 'sponsor-30-skip', uuids);
  }
  {
    // A manual segment at 40 cuts the jump inside both auto segments: both
    // were skipped up to there, so both are reported, and it stops at 40.
    const env = await boot({ sbReportSkips: true, sbMode_outro: 'manual_skip' },
      [seg('sponsor', 0, 60), seg('selfpromo', 10, 50), seg('outro', 40, 70)]);
    await wait(50);
    const uuids = env.reported.map((r) => r.split('UUID=')[1]).sort().join();
    t(n('report on: a manual segment cuts the chain: the jump stops at its start'), env.state.seeks[0] === 40, env.state.seeks.join());
    t(n('report on: a manual segment cuts the chain: the auto segments it crossed are reported, the manual one is not'),
      uuids === 'selfpromo-10-skip,sponsor-0-skip', uuids);
  }
  {
    // A segment nested in the one skipped, already behind the playhead: not
    // crossed by the jump, so not reported.
    const env = await boot({ sbReportSkips: true }, [seg('sponsor', 30, 100), seg('selfpromo', 35, 40)]);
    await env.playTo(80);
    await wait(50);
    t(n('report on: precondition: the skip from 80 s'), env.state.time === 100, String(env.state.time));
    t(n('report on: a nested segment behind the playhead is not reported'),
      env.reported.length === 1 && env.reported[0].indexOf('UUID=sponsor-30') !== -1 && env.reported[0].indexOf('selfpromo') === -1,
      env.reported.join());
  }
  {
    // After a seek elsewhere, Blue is no undo (the clock held, so only the distance decides).
    const clock = {};
    const env = await boot({}, [seg('sponsor', 30, 60)], { clock });
    await env.playTo(30.2);
    await env.playTo(300);
    await press(env.win, BLUE);
    t(n('undo: not after the viewer went somewhere else'), env.state.time === 300, String(env.state.time));
    await wait(300);
    t(n('stats: a Blue that undoes nothing leaves the skip counted'),
      Math.abs(stored(env.win).sbTimeSaved - (60 - 30.2)) < 1e-9 && stored(env.win).sbSkipCount === 1,
      JSON.stringify([stored(env.win).sbTimeSaved, stored(env.win).sbSkipCount]));
  }
  {
    // More than 8 s later, where playback would be by then: no undo.
    const clock = {};
    const env = await boot({}, [seg('sponsor', 30, 60)], { clock });
    await env.playTo(30.2);
    t(n('undo after 8 s: precondition: skipped, with an undo armed'), env.state.time === 60 && !!env.sb().lastAutoSkip,
      String(env.state.time));
    clock.now += 9000;
    await env.playTo(69);
    await press(env.win, BLUE);
    t(n('undo: not after its 8 s'), env.state.time === 69, String(env.state.time));
  }
  {
    // Two segments back to back, skipped in one jump: both play after the undo.
    const clock = {};
    const env = await boot({}, [seg('sponsor', 30, 40), seg('selfpromo', 40, 60)], { clock });
    await env.playTo(30.2);
    t(n('undo, two segments: skipped in one jump'), env.state.time === 60, String(env.state.time));
    await press(env.win, BLUE);
    await env.playTo(35);
    await env.playTo(40.1);
    t(n('undo, two segments: the second one plays too'), env.state.time === 40.1, String(env.state.time));
    t(n('undo, two segments: the exemption lasts while playback is inside them'), !!env.sb().undone);
    await env.playTo(62);
    t(n('undo, two segments: passing them ends it'), env.sb().undone === null);
  }
  {
    // Two undos, each ending at its own landing point: A (30 to 60), then B (25
    // to 30). Past 30 B's ends while A's goes on: from 25 again B is skipped
    // and A still plays.
    const clock = {};
    const env = await boot({}, [seg('sponsor', 30, 60), seg('selfpromo', 25, 30)], { clock });
    await env.playTo(30.2);
    t(n('two undos: precondition: A skipped'), env.state.time === 60, String(env.state.time));
    await press(env.win, BLUE);
    env.video.currentTime = 20;
    await wait(30);
    await env.playTo(25.2);
    t(n('two undos: precondition: B skipped, stopped at the undone A'), env.state.time === 30, String(env.state.time));
    // A second Blue at the same instant is a repeat: the clock moves on a little.
    clock.now += 500;
    await press(env.win, BLUE);
    t(n('two undos: precondition: B undone'), env.state.time === 25.2, String(env.state.time));
    await env.playTo(28);
    await env.playTo(36);
    env.video.currentTime = 20;
    await wait(30);
    await env.playTo(25.2);
    t(n('two undos: past B’s end, B is skipped again'), env.state.time === 30, String(env.state.time));
    await env.playTo(30.5);
    t(n('two undos: ...and A, still undone, plays'), env.state.time === 30.5, String(env.state.time));
  }
  {
    // A refresh puts a segment before it: the undo still frees the skipped one.
    const clock = {};
    const env = await boot({}, [seg('sponsor', 30, 60)], { clock });
    await env.playTo(30.2);
    env.sb().applyRefreshedSegments([seg('selfpromo', 5, 10), seg('sponsor', 30, 60)], 'refreshed');
    await wait(50);
    await press(env.win, BLUE);
    t(n('undo after a refresh: Blue goes back'), Math.abs(env.state.time - 30.2) < 0.01, String(env.state.time));
    await env.playTo(31);
    t(n('undo after a refresh: the segment it skipped plays'), env.state.time === 31, String(env.state.time));
  }

  {
    // A refresh puts a segment that overlaps the undone one before it: no
    // jump through the undone one from there.
    const clock = {};
    const env = await boot({}, [seg('sponsor', 30, 60)], { clock });
    await env.playTo(30.2);
    await press(env.win, BLUE);
    t(n('undo, then an overlapping segment: Blue went back'), Math.abs(env.state.time - 30.2) < 0.01, String(env.state.time));
    env.sb().applyRefreshedSegments([seg('selfpromo', 20, 35), seg('sponsor', 30, 60)], 'overlap');
    await wait(50);
    await env.playTo(30.5);
    await env.playTo(31);
    t(n('undo, then an overlapping segment: the undone one still plays'), env.state.time === 31, String(env.state.time));
    // Back in the new segment before the undone one: its skip stops at the undone one's start.
    await env.playTo(25);
    t(n('undo, then an overlapping segment: a skip from before it stops at its start'), env.state.time === 30, String(env.state.time));
    // That skip undone too: the first undone segment still plays, its exemption kept.
    // (The clock moved on a little: a second Blue at the same instant is a repeat.)
    clock.now += 500;
    await press(env.win, BLUE);
    t(n('two undos: precondition: Blue took the second skip back'), Math.abs(env.state.time - 25) < 0.01, String(env.state.time));
    // Past the second undone segment (20-35), inside only the first (30-60).
    await env.playTo(30.5);
    await env.playTo(36);
    t(n('two undos: the first undone segment still plays'), env.state.time === 36, String(env.state.time));
  }
  {
    // A combined skip undone, then a refresh puts a longer segment around its
    // first one: past that first one the new segment is skipped.
    const clock = {};
    const env = await boot({}, [seg('sponsor', 30, 35), seg('selfpromo', 35.1, 60)], { clock });
    await env.playTo(30.2);
    t(n('undone, ended segment: precondition: skipped in one jump'), env.state.time === 60, String(env.state.time));
    await press(env.win, BLUE);
    t(n('undone, ended segment: precondition: Blue went back'), Math.abs(env.state.time - 30.2) < 0.01, String(env.state.time));
    // By start, as a refresh hands them over.
    env.sb().applyRefreshedSegments([seg('selfpromo', 20, 55), seg('sponsor', 30, 35)], 'refreshed');
    await wait(50);
    await env.playTo(36);
    t(n('undone, ended segment: the new segment around it is skipped to its end'), env.state.time === 55, String(env.state.time));
  }
  {
    // A chain skip at the start undone, then a refresh puts a segment around
    // the undone one: the chain is not taken again over it.
    const clock = {};
    const env = await boot({}, [seg('sponsor', 0.2, 20)], { clock });
    await wait(100);
    t(n('undone chain: precondition: the chain skip at the start'), env.state.time === 20, String(env.state.time));
    await press(env.win, BLUE);
    t(n('undone chain: precondition: Blue went back to the start'), env.state.time < 0.5, String(env.state.time));
    env.sb().applyRefreshedSegments([seg('selfpromo', 0, 60), seg('sponsor', 0.2, 20)], 'around');
    await wait(50);
    env.sb().hasPerformedChainSkip = false;
    const jumped = env.sb().executeChainSkip(env.video);
    t(n('undone chain: no chain skip across the undone segment nested in the new one'), !jumped && env.state.time < 20,
      `${jumped} ${env.state.time}`);
  }
  {
    // Its control: the same refreshed segments with no undo in force: the
    // chain skip from the start does go over both, to 60 s.
    const env = await boot({}, [seg('sponsor', 0.2, 20)]);
    await wait(100);
    env.sb().applyRefreshedSegments([seg('selfpromo', 0, 60), seg('sponsor', 0.2, 20)], 'around');
    await wait(50);
    // Back at the start with no event (a seek's seeked could skip by itself),
    // and the chain skip asked before anything else runs.
    env.state.time = 0;
    env.sb().hasPerformedChainSkip = false;
    const jumped = env.sb().executeChainSkip(env.video);
    t(n('undone chain: control: with no undo, the same segments are skipped to 60 s'), jumped === true && env.state.time === 60,
      `${jumped} ${env.state.time}`);
  }

  // ---- Never Skip on These Channels and the highlight ----
  {
    const env = await boot({ sbWhitelistChannels: ['Some Channel'], sbMode_highlight: 'auto_skip' },
      [seg('poi_highlight', 90, 91, 'poi')]);
    await wait(200);
    // The highlight loaded on this very video: its jump was decided, not missing.
    t(n('whitelist: precondition: the listed video has its highlight'),
      !!env.sb().highlightSegment && env.sb().highlightSegment.segment[0] === 90);
    t(n('whitelist: no jump to the highlight on a listed channel'), env.state.seeks.length === 0, env.state.seeks.join());
    // ...and asked for, it still jumps there.
    const jumped = env.sb().jumpToNextHighlight();
    t(n('whitelist: the highlight shortcut still jumps there on a listed channel'), jumped === true && env.state.time === 90,
      String(env.state.time));
  }
  {
    const env = await boot({ sbWhitelistChannels: ['Other Channel'], sbMode_highlight: 'auto_skip' },
      [seg('poi_highlight', 90, 91, 'poi')]);
    await wait(200);
    t(n('whitelist: another channel jumps to the highlight as before'), env.state.seeks[0] === 90, env.state.seeks.join());
  }
  {
    const opts = { author: '' };
    const env = await boot({ sbWhitelistChannels: ['Other Channel'], sbMode_highlight: 'auto_skip' },
      [seg('poi_highlight', 90, 91, 'poi')], opts);
    await wait(200);
    t(n('whitelist, channel unknown: the highlight jump waits'), env.state.seeks.length === 0, env.state.seeks.join());
    opts.author = 'Some Channel';
    await wait(1300);
    t(n('whitelist, channel known and not listed: the jump comes then'), env.state.seeks[0] === 90, env.state.seeks.join());
  }

  {
    // The channel not known yet and the list emptied while the jump waits: the
    // change of the list itself makes the jump (the channel's 1 s retry is
    // held).
    const held = [];
    const opts = {
      author: '',
      beforeEvaluate: (w) => {
        const realSet = w.setTimeout.bind(w);
        const realClear = w.clearTimeout.bind(w);
        w.setTimeout = (fn, ms, ...args) => {
          if (ms !== 1000) return realSet(fn, ms, ...args);
          held.push({ id: -700 - held.length, fn });
          return held[held.length - 1].id;
        };
        w.clearTimeout = (id) => { if (!held.some((h) => h.id === id)) realClear(id); };
      }
    };
    const env = await boot({ sbWhitelistChannels: ['Other Channel'], sbMode_highlight: 'auto_skip' },
      [seg('poi_highlight', 90, 91, 'poi')], opts);
    await wait(200);
    t(n('whitelist emptied while the jump waits: it waits first'), env.state.seeks.length === 0, env.state.seeks.join());
    t(n('whitelist emptied while the jump waits: precondition: the channel retry is set, and held'),
      !!env.sb() && held.some((h) => h.id === env.sb().channelRetryTimer), String(env.sb() && env.sb().channelRetryTimer));
    const left = setting(env.win, 'sbWhitelistChannels').pick('Other Channel');
    const jumped = await until(() => env.state.seeks[0] === 90, 1500);
    t(n('whitelist emptied while the jump waits: the jump comes, with the retry still held'), left === 'None' && jumped,
      env.state.seeks.join());
  }

  // ---- The channel known only after its ten retries ----
  for (const known of [true, false]) {
    // The channel's 1 s retries are held and run by hand; after the tenth the
    // channel counts as not listed. Known at the next play (a listed one): its
    // segment plays; still unknown (the control): it is skipped.
    const held = [];
    const opts = {
      author: '',
      beforeEvaluate: (w) => {
        const realSet = w.setTimeout.bind(w);
        w.setTimeout = (fn, ms, ...args) => {
          if (ms !== 1000) return realSet(fn, ms, ...args);
          held.push(fn);
          return -900 - held.length;
        };
      }
    };
    const env = await boot({ sbWhitelistChannels: ['Some Channel'] }, [seg('sponsor', 30, 60)], opts);
    const name = 'channel after its retries (' + (known ? 'known then' : 'still unknown') + ')';
    for (let i = 0; i < 40 && env.sb() && (env.sb().channelRetries || 0) < 10; i++) {
      if (held.length) held.shift()();
      await wait(10);
    }
    t(n(name + ': precondition: its ten retries ran'), !!env.sb() && env.sb().channelRetries === 10, String(env.sb() && env.sb().channelRetries));
    if (known) opts.author = 'Some Channel';
    // Built again only once the channel is known, not on every play before that.
    const handler = env.sb();
    const rebuild = handler.rebuildSkipSegments;
    let rebuilds = 0;
    handler.rebuildSkipSegments = function () { rebuilds++; return rebuild.apply(this, arguments); };
    env.win.dispatchEvent(new env.win.CustomEvent('yt-player-state-change', { detail: { state: 1 } }));
    t(n(name + ': the play builds the segments again ' + (known ? 'once' : 'not at all')), rebuilds === (known ? 1 : 0), String(rebuilds));
    await env.playTo(30.2);
    if (known) t(n(name + ': known at the next play, listed: nothing is skipped'), env.state.time === 30.2, String(env.state.time));
    else t(n(name + ': control: counted as not listed, skipped'), env.state.time === 60, String(env.state.time));
  }

  // ---- The channel not known yet ----
  {
    const opts = { author: '' };
    const env = await boot({ sbWhitelistChannels: ['Some Channel'] }, [seg('sponsor', 30, 60)], opts);
    await env.playTo(30.2);
    t(n('whitelist, channel unknown: nothing skipped yet'), env.state.time === 30.2, String(env.state.time));
    opts.author = 'Other Channel';
    await wait(1300);
    await env.playTo(30.5);
    t(n('whitelist, channel known and not listed: skipped'), env.state.time === 60, String(env.state.time));
  }
  // ---- The player still reports the video before ----
  {
    // The one before is on the list, this one is not: its segment is skipped once the player reports it.
    const opts = { videoId: 'zzzzzzzzzzz', author: 'Old Channel' };
    const env = await boot({ sbWhitelistChannels: ['Old Channel'] }, [seg('sponsor', 30, 60)], opts);
    await env.playTo(30.2);
    t(n('whitelist, the video before reported: its listed channel is not taken for this one'),
      env.state.time === 30.2 && env.state.seeks.length === 0, String(env.state.time));
    opts.videoId = VIDEO_ID;
    opts.author = 'New Channel';
    await wait(1300);
    await env.playTo(30.5);
    t(n('whitelist, the video before reported: once this one is, its segment is skipped'), env.state.time === 60, String(env.state.time));
  }
  {
    // The one before is not on the list, this one is: nothing is skipped, also once the player reports it.
    // The retry's 1 s timer is held, and run by hand once the player's data has changed.
    const held = [];
    const opts = {
      videoId: 'zzzzzzzzzzz', author: 'Old Channel',
      beforeEvaluate: (w) => {
        const realSet = w.setTimeout.bind(w);
        const realClear = w.clearTimeout.bind(w);
        w.setTimeout = (fn, ms, ...args) => {
          if (ms !== 1000) return realSet(fn, ms, ...args);
          held.push({ id: -800 - held.length, fn, cleared: false });
          return held[held.length - 1].id;
        };
        w.clearTimeout = (id) => {
          const h = held.find((x) => x.id === id);
          if (h) h.cleared = true;
          else realClear(id);
        };
      }
    };
    const env = await boot({ sbWhitelistChannels: ['New Channel'] }, [seg('sponsor', 30, 60)], opts);
    await env.playTo(30.2);
    t(n('whitelist, the video before reported: its unlisted channel does not make this one skip'),
      env.state.time === 30.2 && env.state.seeks.length === 0, String(env.state.time));
    const sb = env.sb();
    const retry = held.find((h) => h.id === sb.channelRetryTimer);
    t(n('whitelist, the video before reported: precondition: the retry is waiting, held'), !!retry && !retry.cleared,
      String(sb.channelRetryTimer));
    opts.videoId = VIDEO_ID;
    opts.author = 'New Channel';
    let rebuilt = 0;
    const rebuild = sb.rebuildSkipSegments;
    sb.rebuildSkipSegments = function counted() {
      rebuilt++;
      return rebuild.apply(this, arguments);
    };
    retry.fn();
    t(n('whitelist, the video before reported: the retry sees this video and builds the list again, with nothing to skip'),
      rebuilt === 1 && sb.channelRetryTimer === null && sb.skipSegments.length === 0,
      `${rebuilt} ${sb.channelRetryTimer} ${sb.skipSegments.length}`);
    await env.playTo(30.5);
    t(n('whitelist, the video before reported: once this one is, still not skipped'),
      env.state.time === 30.5 && env.state.seeks.length === 0, String(env.state.time));
  }
  {
    // Data with no video ID: its channel name is taken as it is (known, not listed: skipped at once).
    const env = await boot({ sbWhitelistChannels: ['Other Channel'] }, [seg('sponsor', 30, 60)], { videoId: undefined });
    await env.playTo(30.2);
    t(n('whitelist, no video ID in the data: its channel counts as known'), env.state.time === 60, String(env.state.time));
  }
  // ---- Community chapters ----
  {
    const chapter = (start, end, name) => Object.assign(seg('chapter', start, end, 'chapter'), { description: name });
    const segments = [chapter(30, 60, 'Intro'), chapter(100, 200, 'Main part'), seg('sponsor', 300, 330)];
    // With the seek bar, so the sponsor segment's mark is drawn and the chapters' are not.
    const env = await boot({ shortcut_key_4: 'chapter_skip_prev' }, segments, { bar: BAR_MULTI });
    const KEY_5 = 53;
    const chapterKey = async () => { await press(env.win, KEY_5); await wait(700); };
    // The API sends chapters only when asked for by their action type.
    const actionTypes = env.asked.map((u) => new URL(u).searchParams.get('actionTypes'));
    t(n('chapters: the request asks for the chapter action type'),
      JSON.stringify(actionTypes) === JSON.stringify(['["skip","mute","full","chapter"]']), JSON.stringify(actionTypes));
    // The list of the parts has the sponsor segment (it does list), but not the chapters.
    const listed = env.rows().map((part) => part.time);
    t(n('chapters: the list of the parts has only the sponsor segment'), listed.join() === '5:00 to 5:30', JSON.stringify(listed));
    // The settings take the number keys while they are open, and cannot be closed in their first 500 ms.
    await wait(600);
    env.win.foxtended_showOptionsPanel(false);
    await env.playTo(30.2);
    t(n('chapters: a chapter is not skipped'), env.state.time === 30.2, String(env.state.time));
    t(n('chapters: and has no mark on the bar'), env.marks().length === 1, String(env.marks().length));
    await env.playTo(10);
    await chapterKey();
    t(n('chapters: Next Chapter goes to the first chapter, with its name'),
      env.state.time === 30 && env.toasts().indexOf('Next Chapter: Intro') !== -1, `${env.state.time} ${env.toasts()}`);
    await chapterKey();
    t(n('chapters: ...then to its end'), env.state.time === 60, String(env.state.time));
    await chapterKey();
    t(n('chapters: ...then to the next one'), env.state.time === 100 && env.toasts().indexOf('Main part') !== -1, String(env.state.time));
    env.state.time = 101.5;
    await press(env.win, 52);
    await wait(700);
    t(n('chapters: Previous Chapter just after a start goes to the stop before it'), env.state.time === 60, String(env.state.time));
  }
  {
    const env = await boot({ sbCommunityChapters: false },
      [Object.assign(seg('chapter', 30, 60, 'chapter'), { description: 'Intro' })]);
    await env.playTo(10);
    await press(env.win, 53);
    await wait(700);
    t(n('chapters off: no chapters found'), env.state.time === 10 && env.toasts().indexOf('No chapters found') !== -1, env.toasts());
  }
  {
    // The video's own chapter times, with no marker elements mounted: they win over the community's.
    const env = await boot({}, [Object.assign(seg('chapter', 30, 60, 'chapter'), { description: 'Intro' })], { bar: BAR_MULTI });
    env.win.document.querySelector('ytlr-multi-markers-player-bar-renderer').__instance =
      { props: { data: { chapters: [{ start: 0 }, { start: 120 }] } } };
    await env.playTo(10);
    await press(env.win, 53);
    await wait(700);
    t(n('chapters: native start times without markers win over community chapters'), env.state.time === 120, String(env.state.time));
  }
  // ---- Show Chapters (the chapter_list action) ----
  {
    const KEY_4 = 52, UP = 38, DOWN = 40, LEFT = 37, ENTER = 13, BACK = 461;
    // The video's own chapters, named as the bar's data names them (simpleText or runs; the last has none),
    // beside community chapters, which they win over.
    const env = await boot({ shortcut_key_4: 'chapter_list' },
      [Object.assign(seg('chapter', 30, 60, 'chapter'), { description: 'Community intro' })], { bar: BAR_MULTI });
    env.win.document.querySelector('ytlr-multi-markers-player-bar-renderer').__instance = {
      props: {
        data: {
          chapters: [
            { start: 0, title: { simpleText: 'Intro' } }, { start: 60, title: { runs: [{ text: 'Main ' }, { text: 'part' }] } }, { start: 3700 }
          ]
        }
      }
    };
    // The keys that get past the list to the page, the mod's own included. On window in the capture phase,
    // where YouTube's handler sits, so a key only stopPropagation()'d would still be counted.
    const passed = [];
    const record = (e) => passed.push(`${e.type}:${e.keyCode}`);
    env.win.addEventListener('keydown', record, true);
    env.win.addEventListener('keyup', record, true);
    const list = () => env.win.document.querySelector('.foxtended-chapter-list');
    const rows = () => Array.prototype.map.call(env.win.document.querySelectorAll('.foxtended-chapter-row'),
      (r) => r.textContent + (r.classList.contains('current') ? ' [current]' : '') + (r.classList.contains('selected') ? ' [selected]' : ''));
    await env.playTo(70);
    // The first press on a bar with no chapter pieces sends the Enter that loads it, and the Back that
    // puts the controls away once the list is open: neither closes it.
    await press(env.win, KEY_4);
    await wait(900);
    t(n('show chapters: the list opens with names and starts, the playing one marked and selected'),
      JSON.stringify(rows()) === JSON.stringify(['0:00Intro', '1:00Main part [current] [selected]', '1:01:40Chapter 3']),
      JSON.stringify(rows()));
    t(n('show chapters: the Back that closes the controls opened for the lookup passes, the list stays'),
      !!list() && passed.indexOf('keydown:461') !== -1, passed.join(' '));
    passed.length = 0;
    await press(env.win, DOWN);
    await press(env.win, DOWN);
    await press(env.win, LEFT);
    t(n('show chapters: Down moves down and stops at the last; Left does not seek; none reaches the page'),
      rows()[2].indexOf('[selected]') !== -1 && env.state.time === 70 && passed.length === 0,
      `${JSON.stringify(rows())} ${env.state.time} ${passed.join(' ')}`);
    await press(env.win, UP);
    await press(env.win, UP);
    await press(env.win, UP);
    await press(env.win, ENTER);
    t(n('show chapters: OK jumps to the selected chapter and closes the list; its Enter does not reach the page'),
      env.state.time === 0 && !list() && passed.length === 0, `${env.state.time} ${!!list()} ${passed.join(' ')}`);
    passed.length = 0;
    // One held press: keydown, two repeats while held, then the release.
    trustedKey(env.win, KEY_4, env.win.document.body, 'keydown');
    await wait(50);
    trustedKey(env.win, KEY_4, env.win.document.body, 'keydown', { repeat: true });
    trustedKey(env.win, KEY_4, env.win.document.body, 'keydown', { repeat: true });
    await wait(50);
    trustedKey(env.win, KEY_4, env.win.document.body, 'keyup');
    await wait(200);
    t(n('show chapters: opening it with a held press, neither the press, its repeats nor its release reach the page'),
      !!list() && passed.length === 0, `${!!list()} ${passed.join(' ')}`);
    t(n('show chapters: the next press opens it at once, the chapter playing now marked'),
      !!list() && rows()[0].indexOf('[current]') !== -1, JSON.stringify(rows()));
    passed.length = 0;
    await press(env.win, BACK);
    t(n('show chapters: Back closes the list, its keydown and keyup kept from the page'),
      !list() && env.state.time === 0 && passed.length === 0, `${!!list()} ${passed.join(' ')}`);
    await press(env.win, KEY_4);
    passed.length = 0;
    await press(env.win, KEY_4);
    t(n('show chapters: the key again closes it, its keydown and keyup kept from the page'),
      !list() && passed.length === 0, passed.join(' '));
    await press(env.win, KEY_4);
    env.win.dispatchEvent(new env.win.HashChangeEvent('hashchange'));
    await wait(50);
    t(n('show chapters: another page closes it'), !list());
    passed.length = 0;
    await press(env.win, DOWN);
    t(n('show chapters: closed, the keys reach the page again'), passed.join(' ') === 'keydown:40 keyup:40', passed.join(' '));
    // OK held: a chapter is not moved, it is taken at the press.
    await press(env.win, KEY_4);
    passed.length = 0;
    const words = Array.prototype.map.call(env.win.document.querySelector('.foxtended-chapter-title').children, (el) => el.textContent).join('|');
    await press(env.win, DOWN);
    trustedKey(env.win, ENTER, env.win.document.body, 'keydown');
    const taken = !list() && env.state.time === 60;
    await wait(600);
    trustedKey(env.win, ENTER, env.win.document.body, 'keydown', { repeat: true });
    trustedKey(env.win, ENTER, env.win.document.body, 'keyup');
    t(n('show chapters: OK acts at the press, held it moves nothing, and the list does not speak of it'),
      words === 'Chapters|' && taken && env.state.time === 60 && passed.length === 0, `${words} ${taken} ${env.state.time} ${passed.join(' ')}`);
    // Open while playing: the mark follows a chapter change, the selection stays where it was.
    await env.playTo(30);
    await press(env.win, KEY_4);
    await env.playTo(65);
    t(n('show chapters: the mark follows the playback into the next chapter, the selection stays'),
      JSON.stringify(rows()) === JSON.stringify(['0:00Intro [selected]', '1:00Main part [current]', '1:01:40Chapter 3']),
      JSON.stringify(rows()));
    // The Magic Remote's wheel: a notch down selects the next chapter, up the one before; none reaches the page.
    const wheels = [];
    env.win.addEventListener('wheel', () => wheels.push(1), true);
    const notch = (dy) => env.win.document.querySelector('.foxtended-chapter-rows')
      .dispatchEvent(new env.win.WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true }));
    notch(120); notch(120); notch(120); notch(-120);
    t(n('show chapters: wheel notches move the selection (down, down, down stops at the last, up), none reaches the page'),
      rows()[1].indexOf('[selected]') !== -1 && wheels.length === 0, `${JSON.stringify(rows())} ${wheels.length}`);
    notch(-120);
    if (!modern) {
      // webOS 3: a pointer press sends OK to the row under it first. The click picks that row, not the selected one.
      const pressed = env.win.document.querySelectorAll('.foxtended-chapter-row')[1];
      trustedKey(env.win, ENTER, pressed, 'keydown', { isTrusted: undefined });
      t(n('show chapters: the pointer\'s OK jumps nowhere by itself'), !!list() && env.state.time === 65, `${!!list()} ${env.state.time}`);
      pressed.click();
      t(n('show chapters: its click jumps to the row pressed'), !list() && env.state.time === 60, `${!!list()} ${env.state.time}`);
      await press(env.win, KEY_4);
    }
    // YouTube puts every element that scrolls back to its top (a capture listener on window): the list's
    // scrolling never reaches it.
    const scrolled = [];
    env.win.addEventListener('scroll', (e) => scrolled.push(e.target.className), true);
    env.win.document.querySelector('.foxtended-chapter-rows').dispatchEvent(new env.win.Event('scroll'));
    t(n('show chapters: the list\'s scrolling is kept from YouTube\'s scroll reset'), scrolled.length === 0, scrolled.join(' '));
    await press(env.win, BACK);
  }
  {
    // Left/Right Seek Step with the player's controls hidden: no seek behind the open list; once it is closed, Right
    // seeks by the step again.
    const env = await boot({ shortcut_key_4: 'chapter_list', seekStep: '10' }, [], { bar: BAR_MULTI });
    env.win.document.querySelector('ytlr-multi-markers-player-bar-renderer').__instance =
      { props: { data: { chapters: [{ start: 0, title: { simpleText: 'Intro' } }, { start: 60, title: { simpleText: 'Main' } }] } } };
    const controls = env.win.document.createElement('yt-focus-container');
    controls.setAttribute('idomkey', 'controls');
    env.win.document.body.appendChild(controls);
    await env.playTo(70);
    await press(env.win, 52);
    await wait(900);
    await press(env.win, 39);
    await wait(1200);
    t(n('show chapters, seek step: Right with the list open does not seek behind it'),
      !!env.win.document.querySelector('.foxtended-chapter-list') && env.state.time === 70, String(env.state.time));
    await press(env.win, 461);
    await press(env.win, 39);
    await wait(1200);
    t(n('show chapters, seek step: closed, Right seeks by the step again'), env.state.time === 80, String(env.state.time));
  }
  {
    // The settings panel opened while the chapters load: the list does not open over it.
    const env = await boot({ shortcut_key_4: 'chapter_list' }, [], { bar: BAR_MULTI });
    env.win.document.querySelector('ytlr-multi-markers-player-bar-renderer').__instance =
      { props: { data: { chapters: [{ start: 0, title: { simpleText: 'Intro' } }, { start: 60, title: { simpleText: 'Main' } }] } } };
    await env.playTo(70);
    trustedKey(env.win, 52, env.win.document.body, 'keydown');
    trustedKey(env.win, 52, env.win.document.body, 'keyup');
    await wait(100);
    trustedKey(env.win, 404, env.win.document.body, 'keydown');
    trustedKey(env.win, 404, env.win.document.body, 'keyup');
    await wait(900);
    const panel = env.win.document.querySelector('.foxtended-ui-container');
    t(n('show chapters: the settings opened during the lookup keep the screen, no list over them'),
      !!panel && panel.style.display === 'block' && !env.win.document.querySelector('.foxtended-chapter-list'),
      `${panel && panel.style.display} ${!!env.win.document.querySelector('.foxtended-chapter-list')}`);
  }
  {
    // The queue opened while they load: one list, the queue, which its key closes.
    const env = await boot({ shortcut_key_4: 'chapter_list', shortcut_key_5: 'queue_list' }, [], { bar: BAR_MULTI,
      storage: { 'foxtended-queue': JSON.stringify({ shared: [{ videoId: 'aaaaaaaaaaa', title: 'Queued' }] }) } });
    env.win.document.querySelector('ytlr-multi-markers-player-bar-renderer').__instance =
      { props: { data: { chapters: [{ start: 0, title: { simpleText: 'Intro' } }, { start: 60, title: { simpleText: 'Main' } }] } } };
    await env.playTo(70);
    const press = (code) => { for (const type of ['keydown', 'keyup']) trustedKey(env.win, code, env.win.document.body, type); };
    const lists = () => Array.from(env.win.document.querySelectorAll('.foxtended-chapter-list'), (el) => (el.classList.contains('foxtended-queue-list') ? 'queue' : 'chapters')).join();
    press(52);
    await wait(100);
    press(53);
    await wait(900);
    const open = lists();
    press(53);
    await wait(900);
    t(n('show chapters: the queue opened during the lookup stays the only list, and closes'), open === 'queue' && lists() === '', `${open} / ${lists()}`);
  }
  {
    // No chapters of its own: the community's, with their names; between two of them none is playing.
    const chapter = (start, end, name) => Object.assign(seg('chapter', start, end, 'chapter'), { description: name });
    const env = await boot({ shortcut_key_4: 'chapter_list' }, [chapter(30, 60, 'Intro'), chapter(100, 200, 'Main part')],
      { bar: BAR_MULTI });
    await env.playTo(70);
    await press(env.win, 52);
    await wait(900);
    const rows = Array.prototype.map.call(env.win.document.querySelectorAll('.foxtended-chapter-row'),
      (r) => r.textContent + (r.classList.contains('current') ? ' [current]' : '') + (r.classList.contains('selected') ? ' [selected]' : ''));
    t(n('show chapters, community: listed with their names, none current after one ended, the first selected'),
      JSON.stringify(rows) === JSON.stringify(['0:30Intro [selected]', '1:40Main part']), JSON.stringify(rows));
    await press(env.win, 13);
    t(n('show chapters, community: OK jumps to its start'), env.state.time === 30, String(env.state.time));
    // Green with the list open: the settings take its place, and their keys are theirs.
    await press(env.win, 52);
    await wait(900);
    const list = () => env.win.document.querySelector('.foxtended-chapter-list');
    const before = !!list();
    await press(env.win, 404);
    t(n('show chapters: the settings opening over it close the list'), before && !list() &&
      !!env.win.document.querySelector('.foxtended-ui-container'), `${before} ${!!list()}`);
  }
  {
    const env = await boot({ shortcut_key_4: 'chapter_list', sbCommunityChapters: false },
      [Object.assign(seg('chapter', 30, 60, 'chapter'), { description: 'Intro' })], { bar: BAR_MULTI });
    await env.playTo(10);
    await press(env.win, 52);
    await wait(900);
    t(n('show chapters, community chapters off: no list, "No chapters found"'),
      !env.win.document.querySelector('.foxtended-chapter-list') && env.toasts().indexOf('No chapters found') !== -1, env.toasts());
  }
  // ---- The Skip button of a Manual Skip segment ----
  {
    const env = await boot({ sbMode_sponsor: 'manual_skip' }, [seg('sponsor', 30, 60)]);
    // The player at the left two thirds of a 1920x1080 screen (a side panel open beside it).
    const box = { left: 0, top: 0, right: 1280, bottom: 720, width: 1280, height: 720 };
    env.player.getBoundingClientRect = () => box;
    Object.defineProperty(env.win, 'innerWidth', { configurable: true, value: 1920 });
    Object.defineProperty(env.win, 'innerHeight', { configurable: true, value: 1080 });
    await env.playTo(30.2);
    const button = () => env.win.document.querySelector('.foxtended-sb-skip-button');
    t(n('skip button: shown in a Manual Skip segment, naming it and its key'), !!button() &&
      button().textContent === 'Skip SponsoredBlue', button() ? button().textContent : 'none');
    t(n('skip button: in the player\'s bottom right, above its controls'),
      !!button() && button().style.right === '672px' && button().style.bottom === '504px' && button().style.display === '',
      button() && `${button().style.right} ${button().style.bottom}`);
    box.width = 0; box.height = 0;
    await wait(600);
    t(n('skip button: hidden while the player is not on screen'), button().style.display === 'none');
    // Its full size, moved past the right edge of the screen.
    Object.assign(box, { left: 1920, right: 3200, width: 1280, height: 720 });
    await wait(600);
    t(n('skip button: hidden while the player is off the screen at its full size'), button().style.display === 'none',
      button().style.display);
    box.left = 0;
    box.width = 1920; box.height = 1080; box.right = 1920; box.bottom = 1080;
    await wait(600);
    t(n('skip button: follows the player back to full screen'), button().style.display === '' &&
      button().style.right === '48px' && button().style.bottom === '216px', `${button().style.right} ${button().style.bottom}`);
    // The player holds still: the twice-a-second look writes no style (each
    // write counted, also one of the same value).
    const writes = [];
    const style = button().style;
    for (const prop of ['display', 'right', 'bottom']) {
      const value = style[prop];
      Object.defineProperty(style, prop, { configurable: true, get: () => value, set: (v) => { writes.push(prop + '=' + v); } });
    }
    await wait(1100);
    for (const prop of ['display', 'right', 'bottom']) delete style[prop];
    t(n('skip button: the player not moving, its style is not written again'), writes.length === 0, writes.join(' '));
    button().click();
    await wait(60);
    t(n('skip button: a click (the Magic Remote pointer) skips the segment'), env.state.time === 60, String(env.state.time));
    t(n('skip button: and it goes'), !button());
  }
  {
    // The player's own element can be 0 px high (webOS 25): YouTube's
    // <ytlr-player> around it has the player's size.
    const env = await boot({ sbMode_sponsor: 'manual_skip' }, [seg('sponsor', 30, 60)]);
    env.player.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1920, bottom: 0, width: 1920, height: 0 });
    const outer = env.win.document.createElement('ytlr-player');
    outer.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1920, bottom: 1080, width: 1920, height: 1080 });
    env.win.document.body.appendChild(outer);
    Object.defineProperty(env.win, 'innerWidth', { configurable: true, value: 1920 });
    Object.defineProperty(env.win, 'innerHeight', { configurable: true, value: 1080 });
    await env.playTo(30.2);
    const button = env.win.document.querySelector('.foxtended-sb-skip-button');
    t(n('skip button: a player element with no height is passed over for <ytlr-player>'),
      !!button && button.style.display === '' && button.style.right === '48px' && button.style.bottom === '216px',
      button ? `${button.style.display}|${button.style.right} ${button.style.bottom}` : 'none');
  }
  {
    const env = await boot({ sbMode_sponsor: 'manual_skip', shortcut_key_blue: 'none', shortcut_key_red: 'sb_manual_skip' },
      [seg('sponsor', 30, 60)]);
    await env.playTo(30.2);
    const key = env.win.document.querySelector('.foxtended-sb-skip-key');
    t(n('skip button: names the key Manual Skip is set to'), !!key && key.textContent === 'Red', key ? key.textContent : 'none');
    await env.playTo(61);
    t(n('skip button: gone once the segment is behind'), !env.win.document.querySelector('.foxtended-sb-skip-button'));
  }
  for (const [what, cfg, name] of [['a number', { shortcut_key_4: 'sb_manual_skip', shortcut_key_457: 'sb_manual_skip' }, '4'], ['Info', { shortcut_key_457: 'sb_manual_skip' }, 'Info'], ['none', {}, 'none']]) {
    const env = await boot(Object.assign({ sbMode_sponsor: 'manual_skip', shortcut_key_blue: 'none' }, cfg), [seg('sponsor', 30, 60)]);
    await env.playTo(30.2);
    const key = env.win.document.querySelector('.foxtended-sb-skip-key');
    t(n(`skip button: names the key, ${what}`), !!env.win.document.querySelector('.foxtended-sb-skip-button') && (key ? key.textContent : 'none') === name, key ? key.textContent : 'none');
  }

  // ---- Undo, the highlight's guard and a new <video> ----
  {
    // Auto Skip to Start jumped to the highlight at 90; a skip from 93 is
    // undone while the highlight's guard still holds: the undo stays.
    const clock = {};
    const env = await boot({ sbMode_highlight: 'auto_skip' }, [seg('poi_highlight', 90, 90, 'poi'), seg('sponsor', 93, 120)], { clock });
    await wait(100);
    t(n('undo and highlight: jumped to the highlight first'), env.state.seeks[0] === 90, env.state.seeks.join());
    // The guard's own 4 s timer is held: only the undo can end the guard, not a slow machine.
    const guard = env.sb()._highlightGuard;
    t(n('undo and highlight: precondition: the highlight guard is on'), !!guard && !!guard.timer);
    if (guard) env.win.clearTimeout(guard.timer);
    await env.playTo(93.2);
    t(n('undo and highlight: the segment was skipped'), env.state.time === 120, String(env.state.time));
    await press(env.win, BLUE);
    await wait(100);
    t(n('undo and highlight: the undo is not taken back to the highlight'), Math.abs(env.state.time - 93.2) < 0.01, env.state.seeks.join());
    t(n('undo and highlight: ...with the guard still on after the undo seek'), !!guard && env.sb()._highlightGuard === guard);
    env.video.currentTime = 40;
    await wait(100);
    t(n("undo and highlight: ...so YouTube's own seek after it is still answered"), env.state.time === 90, env.state.seeks.join());
  }
  {
    // The highlight's guard holds, then the channel goes on Never Skip on
    // These Channels: a seek before the highlight is not taken back to it.
    const clock = {};
    const env = await boot({ sbMode_highlight: 'auto_skip', shortcut_key_8: 'sb_whitelist_channel' },
      [seg('poi_highlight', 90, 90, 'poi')], { clock });
    await wait(100);
    const guard = env.sb()._highlightGuard;
    t(n('highlight guard, channel listed: precondition: jumped, guard on'), env.state.seeks[0] === 90 && !!guard, env.state.seeks.join());
    if (guard) env.win.clearTimeout(guard.timer);
    await press(env.win, 56);
    t(n('highlight guard, channel listed: precondition: listed'),
      JSON.stringify(stored(env.win).sbWhitelistChannels) === '["Some Channel"]', JSON.stringify(stored(env.win).sbWhitelistChannels));
    env.video.currentTime = 85;
    await wait(100);
    t(n('highlight guard, channel listed: a seek before the highlight stays'), env.state.time === 85, env.state.seeks.join());
  }
  for (const listed of [true, false]) {
    // The same with no press at all: the channel counted as not listed, its name
    // being unknown after ten retries (held, run by hand), and is known now.
    const held = [];
    const opts = {
      author: '',
      beforeEvaluate: (w) => {
        const realSet = w.setTimeout.bind(w);
        w.setTimeout = (fn, ms, ...args) => {
          if (ms !== 1000) return realSet(fn, ms, ...args);
          held.push(fn);
          return -900 - held.length;
        };
      }
    };
    const env = await boot({ sbMode_highlight: 'auto_skip', sbWhitelistChannels: ['Some Channel'] }, [seg('poi_highlight', 90, 90, 'poi')], opts);
    const name = `highlight guard, a channel known later (${listed ? 'listed' : 'not listed'})`;
    for (let i = 0; i < 40 && !env.state.seeks.length; i++) {
      if (held.length) held.shift()();
      await wait(10);
    }
    const guard = env.sb()._highlightGuard;
    t(n(name + ': precondition: jumped after the retries, guard on'), env.state.seeks.join() === '90' && !!guard && env.sb().channelRetries === 10,
      `${env.state.seeks.join()} ${env.sb().channelRetries}`);
    if (guard) env.win.clearTimeout(guard.timer);
    opts.author = listed ? 'Some Channel' : 'Other Channel';
    env.video.currentTime = 40;
    await wait(100);
    t(n(name + (listed ? ": YouTube's own seek stays" : ": YouTube's own seek is answered")), env.state.time === (listed ? 40 : 90), env.state.seeks.join());
  }
  {
    const clock = {};
    const env = await boot({}, [seg('sponsor', 30, 60)], { clock });
    await env.playTo(30.2);
    await press(env.win, BLUE);
    t(n('undo, new <video>: undone on the first one'), !!env.sb().undone);
    // YouTube puts another <video> in the player.
    const box = env.win.document.getElementById('ytlr-player__player-container-player');
    const old = box.querySelector('video');
    const el = env.win.document.createElement('video');
    fakeVideo(env.win, el, 600);
    box.removeChild(old);
    box.appendChild(el);
    await wait(600);
    t(n('undo, new <video>: the exemption goes with the old one'), env.sb().video === el && !env.sb().undone,
      `${env.sb().video === el} ${!!env.sb().undone}`);
  }
});
