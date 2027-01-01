/**
 * Remember Playback Speed and Toggle Speed (1x / Last), playback-speed.js:
 * the speed set is stored; with Remember Playback Speed on, the next start
 * opens videos at it (a live stream still at 1x), off it starts at 1x. Toggle
 * Speed goes from 1x to the last other speed (1.5x before any) and back.
 *
 * Usage: node bench/speed-remember-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, bootPage, trustedKey, wait, stepTime, until, setting } = require('./harness.cjs');
const { hashString } = require('./fake-indexeddb.cjs');

const { t, run } = createReporter();
stepTime();

function boot(config, opts = {}) {
  // opts.live, opts.id: whether the video playing is live, and its id; read on each call, so a test can change them.
  if (opts.live === undefined) opts.live = false;
  if (opts.id === undefined) opts.id = 'aaaaaaaaaaa';
  const page = bootPage({
    bodyClass: opts.bodyClass || 'WEB_PAGE_TYPE_WATCH',
    url: 'https://www.youtube.com/tv#/watch?v=aaaaaaaaaaa',
    consoleErrors: false,
    storage: opts.storage,
    // opts.idb: an IndexedDB with the settings' copy, and no settings in
    // localStorage (as after YouTube emptied it), so the copy is restored.
    config: opts.idb ? undefined : Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      thumbnailQuality: 'off', enableAutoLogin: false, checkForUpdates: false, showWhatsNew: false
    }, config),
    fetch: 'pending',
    beforeEval(win) {
      if (opts.idb) win.indexedDB = opts.idb;
      win.requestAnimationFrame = (cb) => setTimeout(cb, 0);
      win.cancelAnimationFrame = () => { };
      win.AudioDecoder = class { configure() { } decode() { } flush() { return Promise.resolve(); } close() { } };
      win.AudioDecoder.isConfigSupported = () => Promise.resolve({ supported: true });
      win.AudioContext = class {
        constructor() { this.currentTime = 0; this.destination = {}; this.state = 'running'; this.sampleRate = 48000; }
        createGain() { return { gain: { value: 1 }, connect() { } }; }
        close() { this.state = 'closed'; }
      };
      win.MediaSource = class {
        constructor() { this.readyState = 'open'; }
        addSourceBuffer() { return { updating: false, appendBuffer() { }, remove() { }, abort() { }, buffered: { length: 0 } }; }
        get sourceBuffers() { return { length: 0, item: () => undefined }; }
      };
      win.MediaSource.isTypeSupported = () => true;
      win.URL.createObjectURL = () => 'blob:fake';
      win.URL.revokeObjectURL = () => { };
      const el = win.document.createElement('div');
      el.id = 'ytlr-player__player-container-player';
      el.getVideoData = () => ({ video_id: opts.id, isLive: opts.live });
      el.getCurrentTime = () => 12;
      el.getPlayerState = () => 1;
      el.getPlaybackQuality = () => 'hd1080';
      el.getAvailableQualityLevels = () => ['hd1080', 'auto'];
      // opts.reloads: each reload's arguments, for a test that counts them.
      el.loadVideoById = (...args) => { if (opts.reloads) opts.reloads.push(args); };
      el.setPlaybackQualityRange = () => { };
      el.appendChild(win.document.createElement('video'));
      win.document.body.appendChild(el);
    }
  });
  return page;
}

const stored = (win) => JSON.parse(win.localStorage.getItem('foxtended-configuration') || '{}');

run(async () => {
  // ---- A speed set is stored ----
  {
    const { win, errors } = boot({});
    const speed = win.foxtendedSpeed;
    t('the speed feature is installed', !!speed);
    if (!speed) return;
    speed.setSpeed(1.75, { immediate: true });
    // Stored once the write (debounced) has run.
    await until(() => stored(win).savedPlaybackSpeed === 1.75 && stored(win).toggleSpeed === 1.75, 3000);
    t('a speed set is stored, and as the toggle speed', stored(win).savedPlaybackSpeed === 1.75 && stored(win).toggleSpeed === 1.75,
      JSON.stringify([stored(win).savedPlaybackSpeed, stored(win).toggleSpeed]));
    speed.setSpeed(1, { immediate: true });
    await until(() => stored(win).savedPlaybackSpeed === 1, 3000);
    t('1x is stored too, the toggle speed stays', stored(win).savedPlaybackSpeed === 1 && stored(win).toggleSpeed === 1.75);
    t('no page error', errors.length === 0, errors[0]);
  }

  // ---- Separate settings for each account: each account's own remembered speed ----
  {
    const KEY = 'foxtended-configuration';
    const identity = (id) => JSON.stringify({ data: { accountId: id } });
    const storage = {
      'yt.leanback.default::last-identity-used': identity('abc'),
      [KEY + '::' + hashString('accountId=abc')]: JSON.stringify({ rememberPlaybackSpeed: true, savedPlaybackSpeed: 2 }),
      [KEY + '::' + hashString('accountId=xyz')]: JSON.stringify({ rememberPlaybackSpeed: false, savedPlaybackSpeed: 1.5 })
    };
    const { win } = boot({ perAccountSettings: true }, { storage });
    t('per account: precondition: the account at the start plays at its remembered 2x', win.foxtendedSpeed.getSpeed() === 2,
      win.foxtendedSpeed.getSpeed());
    // Who's watching: another account picked, then back on a watch page.
    const pick = async (id) => {
      win.document.body.className = 'WEB_PAGE_TYPE_ACCOUNT_SELECTOR';
      win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: true } }));
      win.localStorage.setItem('yt.leanback.default::last-identity-used', identity(id));
      win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: false } }));
      await wait(200);
      win.document.body.className = 'WEB_PAGE_TYPE_WATCH';
    };
    await pick('xyz');
    t('per account: an account with Remember off plays at 1x, not the speed of the first', win.foxtendedSpeed.getSpeed() === 1,
      win.foxtendedSpeed.getSpeed());
    await pick('abc');
    t('per account: back to the first account, its remembered speed again', win.foxtendedSpeed.getSpeed() === 2, win.foxtendedSpeed.getSpeed());
    // The account changes while a video plays (the watch page stays): the
    // video keeps its speed; the account's own comes with the next pick.
    let changes = 0;
    win.addEventListener('foxtended-profile-change', () => { changes++; });
    win.document.body.className = 'WEB_PAGE_TYPE_WATCH';
    win.localStorage.setItem('yt.leanback.default::last-identity-used', identity('xyz'));
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: true } }));
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: false } }));
    await wait(200);
    t('per account: precondition: the account in use changed', changes > 0, String(changes));
    t('per account: a change of account while a video plays leaves its speed alone', win.foxtendedSpeed.getSpeed() === 2,
      win.foxtendedSpeed.getSpeed());
    // That video left, with no other change of account: the next video
    // plays at the account's own speed (xyz remembers none: 1x).
    win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isWatch: false } }));
    await wait(50);
    win.document.body.className = 'WEB_PAGE_TYPE_WATCH';
    t('per account: the video left, the next one plays at the account’s own speed', win.foxtendedSpeed.getSpeed() === 1,
      win.foxtendedSpeed.getSpeed());
    // Again while a video plays, to the 2x account, and the viewer then sets
    // 1.25x on that video: leaving it keeps the viewer's speed, not the 2x
    // that was waiting for the next video.
    const changesBefore = changes;
    win.localStorage.setItem('yt.leanback.default::last-identity-used', identity('abc'));
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: true } }));
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: false } }));
    await wait(200);
    t('per account: precondition: the 2x account loaded mid-video, the video keeps 1x',
      changes > changesBefore && win.foxtendedSpeed.getSpeed() === 1, `${changes - changesBefore} ${win.foxtendedSpeed.getSpeed()}`);
    win.foxtendedSpeed.setSpeed(1.25, { immediate: true });
    win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isWatch: false } }));
    await wait(50);
    win.document.body.className = 'WEB_PAGE_TYPE_WATCH';
    t('per account: a speed the viewer set after the change stays when the video is left', win.foxtendedSpeed.getSpeed() === 1.25,
      win.foxtendedSpeed.getSpeed());
  }
  {
    // The same, but the viewer sets 1x, the speed the video already plays at
    // (a reset): no reload, yet that choice wins over the 2x waiting.
    const KEY = 'foxtended-configuration';
    const identity = (id) => JSON.stringify({ data: { accountId: id } });
    const storage = {
      'yt.leanback.default::last-identity-used': identity('xyz'),
      [KEY + '::' + hashString('accountId=abc')]: JSON.stringify({ rememberPlaybackSpeed: true, savedPlaybackSpeed: 2 }),
      [KEY + '::' + hashString('accountId=xyz')]: JSON.stringify({ rememberPlaybackSpeed: false, savedPlaybackSpeed: 1.5 })
    };
    const { win } = boot({ perAccountSettings: true }, { storage });
    let changes = 0;
    win.addEventListener('foxtended-profile-change', () => { changes++; });
    win.localStorage.setItem('yt.leanback.default::last-identity-used', identity('abc'));
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: true } }));
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: false } }));
    await wait(200);
    t('reset at 1x: precondition: the 2x account loaded mid-video, the video keeps 1x', changes > 0 && win.foxtendedSpeed.getSpeed() === 1,
      `${changes} ${win.foxtendedSpeed.getSpeed()}`);
    win.foxtendedSpeed.setSpeed(1, { immediate: true });
    win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isWatch: false } }));
    await wait(50);
    win.document.body.className = 'WEB_PAGE_TYPE_WATCH';
    t('reset at 1x: the next video plays at the 1x the viewer chose, not the waiting 2x', win.foxtendedSpeed.getSpeed() === 1,
      win.foxtendedSpeed.getSpeed());
  }

  // ---- Another account's speed, and the next video opened with the watch page never left ----
  for (const how of ['by itself', 'from the search over the video']) {
    const n = (name) => `next video opened ${how}: ${name}`;
    const search = how !== 'by itself';
    const KEY = 'foxtended-configuration';
    const identity = (id) => JSON.stringify({ data: { accountId: id } });
    const settings = (speed) => JSON.stringify({ rememberPlaybackSpeed: true, savedPlaybackSpeed: speed, searchOverVideo: search });
    const opts = {
      storage: {
        'yt.leanback.default::inline-playback-enabled': '{"data":true,"creation":1}',
        'yt.leanback.default::last-identity-used': identity('abc'),
        [KEY + '::' + hashString('accountId=abc')]: settings(2),
        [KEY + '::' + hashString('accountId=pqr')]: settings(1.75)
      }
    };
    const { win } = boot({ perAccountSettings: true }, opts);
    const go = (hash, page) => {
      win.history.replaceState(null, '', hash);
      win.document.body.className = 'WEB_PAGE_TYPE_' + page;
    };
    let changes = 0;
    win.addEventListener('foxtended-profile-change', () => { changes++; });
    // The account picker over the video, which plays on: with the video's address, or its own.
    if (search) go('#/accounts', 'WATCH');
    win.localStorage.setItem('yt.leanback.default::last-identity-used', identity('pqr'));
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isWatch: true, isAccountSelector: true } }));
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isWatch: true, isAccountSelector: false } }));
    await wait(100);
    go('#/watch?v=aaaaaaaaaaa', 'WATCH');
    t(n('precondition: the 1.75x account loaded, the video keeps its 2x'), changes > 0 && win.foxtendedSpeed.getSpeed() === 2,
      `${changes} ${win.foxtendedSpeed.getSpeed()}`);
    if (search) {
      Object.defineProperties(win.document.querySelector('video'), {
        paused: { get: () => false }, currentTime: { get: () => 12, set() { } }, play: { value: () => win.Promise.resolve() }
      });
      go('#/search', 'SEARCH');
      await wait(50);
      t(n('precondition: the search lies over the video, still at 2x'), win.foxtendedSpeed.getSpeed() === 2 &&
        win.document.documentElement.classList.contains('foxtended-search-over-video'), win.foxtendedSpeed.getSpeed());
    }
    go('#/watch?v=bbbbbbbbbbb', 'WATCH');
    await wait(50);
    t(n('at the account’s own 1.75x'), win.foxtendedSpeed.getSpeed() === 1.75, win.foxtendedSpeed.getSpeed());
  }

  // ---- Another account's speed while a reload still waits ----
  {
    // The viewer sets 1.5x (its reload waits 800 ms), another account (1.75x)
    // is loaded, and the video is left before the reload: the next video
    // plays at that account's speed, not the 1.5x of the reload left behind.
    const KEY = 'foxtended-configuration';
    const identity = (id) => JSON.stringify({ data: { accountId: id } });
    const storage = {
      'yt.leanback.default::last-identity-used': identity('abc'),
      [KEY + '::' + hashString('accountId=abc')]: JSON.stringify({ rememberPlaybackSpeed: true, savedPlaybackSpeed: 2 }),
      [KEY + '::' + hashString('accountId=pqr')]: JSON.stringify({ rememberPlaybackSpeed: true, savedPlaybackSpeed: 1.75 })
    };
    const opts = { storage, reloads: [] };
    const { win } = boot({ perAccountSettings: true }, opts);
    let changes = 0;
    win.addEventListener('foxtended-profile-change', () => { changes++; });
    win.foxtendedSpeed.setSpeed(1.5);
    win.localStorage.setItem('yt.leanback.default::last-identity-used', identity('pqr'));
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: true } }));
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isAccountSelector: false } }));
    await wait(100);
    t('reload waiting: precondition: the 1.75x account loaded, the video still at the 1.5x set', changes > 0 && win.foxtendedSpeed.getSpeed() === 1.5,
      `${changes} ${win.foxtendedSpeed.getSpeed()}`);
    win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
    win.dispatchEvent(new win.CustomEvent('foxtended-page-update', { detail: { isWatch: false } }));
    await wait(50);
    win.document.body.className = 'WEB_PAGE_TYPE_WATCH';
    t('reload waiting: the next video plays at the account’s 1.75x', win.foxtendedSpeed.getSpeed() === 1.75, win.foxtendedSpeed.getSpeed());
    // The next video, and past the 800 ms the left one's reload waited: it never comes.
    opts.id = 'bbbbbbbbbbb';
    await wait(1000);
    t('reload waiting: the left video’s reload is dropped, not made on the next one', opts.reloads.length === 0, JSON.stringify(opts.reloads));
  }

  // ---- Remember Playback Speed, back from the copy of the settings ----
  {
    // localStorage emptied: the app starts at 1x, then the copy brings
    // Remember on at 1.5x; the next video plays at 1.5x.
    const { fakeIndexedDB, savedCopy } = require('./fake-indexeddb.cjs');
    const copy = savedCopy([['foxtended-configuration', JSON.stringify({ rememberPlaybackSpeed: true, savedPlaybackSpeed: 1.5, foxThemeApplied: true })]]);
    const { win } = boot({}, { idb: fakeIndexedDB(copy, []), bodyClass: 'WEB_PAGE_TYPE_BROWSE' });
    const back = await until(() => stored(win).rememberPlaybackSpeed === true && stored(win).savedPlaybackSpeed === 1.5, 3000);
    t('restored: precondition: the copy brought Remember on at 1.5x', back, JSON.stringify(stored(win)));
    win.document.body.className = 'WEB_PAGE_TYPE_WATCH';
    t('restored: the next video plays at the remembered 1.5x', win.foxtendedSpeed.getSpeed() === 1.5, win.foxtendedSpeed.getSpeed());
  }

  // ---- Remember Playback Speed ----
  {
    const { win } = boot({ rememberPlaybackSpeed: true, savedPlaybackSpeed: 1.5 });
    t('on: the next start plays at the stored speed', win.foxtendedSpeed.getSpeed() === 1.5, win.foxtendedSpeed.getSpeed());
  }
  {
    const { win } = boot({ rememberPlaybackSpeed: false, savedPlaybackSpeed: 1.5 });
    t('off: the next start plays at 1x', win.foxtendedSpeed.getSpeed() === 1, win.foxtendedSpeed.getSpeed());
  }
  {
    const { win } = boot({ rememberPlaybackSpeed: true, savedPlaybackSpeed: 1.5 }, { live: true });
    t('on: a live stream still plays at 1x', win.foxtendedSpeed.getSpeed() === 1, win.foxtendedSpeed.getSpeed());
  }
  {
    const { win } = boot({ rememberPlaybackSpeed: true, savedPlaybackSpeed: 1.5, enablePlaybackSpeed: false });
    t('on, with Playback Speed Control off: 1x', win.foxtendedSpeed.getSpeed() === 1, win.foxtendedSpeed.getSpeed());
  }
  // ---- The settings: Remember the speed follows Speed menu ----
  {
    const { win, errors } = boot({ rememberPlaybackSpeed: true, savedPlaybackSpeed: 1.5, enablePlaybackSpeed: false });
    const remember = setting(win, 'rememberPlaybackSpeed');
    t('the speed menu off: Remember the speed waits for it', remember.dead && /Turn on the speed menu first/.test(remember.text), remember.text);
    setting(win, 'enablePlaybackSpeed').set(true);
    t('...turned on in the settings: it can be used', !remember.dead);
    // The start ran with it off: the stored speed was not set then, so it is
    // not taken up now either.
    t('...the video still plays at 1x, not the speed stored for the start', win.foxtendedSpeed.getSpeed() === 1, win.foxtendedSpeed.getSpeed());
    win.foxtendedSpeed.setSpeed(2, { immediate: true });
    t('...while a speed set now applies', win.foxtendedSpeed.getSpeed() === 2, win.foxtendedSpeed.getSpeed());
    t('...with no page error', errors.length === 0, errors[0]);
  }
  {
    const { win } = boot({ rememberPlaybackSpeed: true, savedPlaybackSpeed: 7 });
    t('on: a stored speed the app does not offer is not used', win.foxtendedSpeed.getSpeed() === 1, win.foxtendedSpeed.getSpeed());
  }

  // ---- Toggle Speed (1x / Last), on a key ----
  {
    const { win } = boot({ shortcut_key_7: 'speed_toggle' });
    const press = () => { trustedKey(win, 55, win.document.body, 'keydown'); trustedKey(win, 55, win.document.body, 'keyup'); };
    press();
    await wait(200);
    t('toggle from 1x with no speed set yet: 1.5x', win.foxtendedSpeed.getSpeed() === 1.5, win.foxtendedSpeed.getSpeed());
    press();
    await wait(200);
    t('toggle again: 1x', win.foxtendedSpeed.getSpeed() === 1, win.foxtendedSpeed.getSpeed());
    win.foxtendedSpeed.setSpeed(2, { immediate: true });
    win.foxtendedSpeed.setSpeed(1, { immediate: true });
    await wait(300);
    press();
    await wait(200);
    t('toggle from 1x goes to the last other speed (2x)', win.foxtendedSpeed.getSpeed() === 2, win.foxtendedSpeed.getSpeed());
  }
  // ---- Toggle Speed on a live stream ----
  {
    const opts = { live: true };
    const { win } = boot({ shortcut_key_7: 'speed_toggle', rememberPlaybackSpeed: true, savedPlaybackSpeed: 1.75, toggleSpeed: 2 }, opts);
    await wait(300);
    const before = stored(win).savedPlaybackSpeed;
    trustedKey(win, 55, win.document.body, 'keydown');
    trustedKey(win, 55, win.document.body, 'keyup');
    await wait(400);
    t('toggle on a live stream: the speed kept for the next video stays', stored(win).savedPlaybackSpeed === before && before === 1.75 && stored(win).toggleSpeed === 2,
      JSON.stringify([before, stored(win).savedPlaybackSpeed]));
    t('...and it still plays at 1x', win.foxtendedSpeed.getSpeed() === 1);
    t('...with the notice that there is no speed on a live stream',
      (win.document.querySelector('.foxtended-notification-container') || {}).textContent.indexOf('live stream') !== -1);
    // The next video, another one and not live: it plays at the speed kept.
    opts.live = false;
    opts.id = 'bbbbbbbbbbb';
    t('...and the next video that is not live plays at it', win.foxtendedSpeed.getSpeed() === 1.75, win.foxtendedSpeed.getSpeed());
  }
});
