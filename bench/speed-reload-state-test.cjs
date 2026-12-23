/**
 * A speed change against the built bundle: the controller reloads the video
 * (loadVideoById) on a fake player whose reload turns the video's default
 * subtitles back on, as YouTube does. The subtitles in use before stay
 * (off stays off, on stays on), and the quality the viewer picked in YouTube's
 * menu (the yt-player-quality record) is kept: a pick below 1080p above 1x,
 * and the pick again, not Auto, back at 1x.
 *
 * Usage: node bench/speed-reload-state-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, readBundle, bootPage, failingXHR, dispatchTrusted, trustedKey, setting } = require('./harness.cjs');

// With `modern`, bootPage runs the bundle in a
// Chrome 87 environment with a webOS 23 user agent, instead of a Chrome 38
// one.
const bundle = readBundle();

const { t, run } = createReporter();

// The time of every page booted here. It moves only in sleep() and until(), so
// a slow machine changes nothing, and no wait takes real time.
let now = Date.now();
let lastTimer = 0;
const timers = new Map();

function useClock(win) {
  const setter = (repeats) => (fn, ms, ...args) => {
    const delay = Math.max(Number(ms) || 0, repeats ? 1 : 0);
    timers.set(++lastTimer, { win, at: now + delay, every: repeats ? delay : 0, fire: () => fn(...args) });
    return lastTimer;
  };
  const clear = (id) => { timers.delete(id); };
  Object.assign(win, { setTimeout: setter(false), setInterval: setter(true), clearTimeout: clear, clearInterval: clear });
  const start = now;
  win.Date.now = () => now;
  win.performance.now = () => now - start;
  const close = win.close.bind(win);
  win.close = () => {
    for (const [id, timer] of timers) if (timer.win === win) timers.delete(id);
    close();
  };
}

// Lets the promises a timer or a test step started run on.
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Moves the clock on by `ms`, firing each timer due on the way at its own time. */
async function sleep(ms) {
  const end = now + ms;
  await settle();
  for (; ;) {
    let due = null;
    for (const [id, timer] of timers) {
      if (timer.at <= end && (!due || timer.at < due.timer.at)) due = { id, timer };
    }
    if (!due) break;
    const { id, timer } = due;
    now = timer.at;
    timers.delete(id);
    if (timer.every) timers.set(id, { ...timer, at: now + timer.every });
    timer.fire();
    await settle();
  }
  now = end;
}

/** Moves the clock on until cond() holds, `timeout` ms at most. */
async function until(cond, timeout) {
  for (const end = now + timeout; ;) {
    const value = cond();
    if (value || now >= end) return value;
    await sleep(10);
  }
}

const EN = { languageCode: 'en', vss_id: '.en', kind: '' };

// What YouTube writes to yt-player-quality on every quality range call (seen on a TV).
const HEIGHTS = { highres: 4320, hd2160: 2160, hd1440: 1440, hd1080: 1080, hd720: 720, large: 480 };
const writeQuality = (win, height, previous) => win.localStorage.setItem('yt-player-quality', JSON.stringify({
  data: JSON.stringify({ quality: height, previousQuality: previous }),
  creation: win.Date.now(), expiration: win.Date.now() + 1e9
}));

// A press of some key (keyCode 0): the viewer's, for the subtitle and quality checks.
const pressKey = (win) => trustedKey(win, 0);

// force: Force Max Quality on (Max), or the mode itself ('up1080').
// lateRecord: the record follows each range call by 50 ms (true) or that many ms.
// reloadTrack: the subtitles YouTube's reload turns on (else it toggles them).
// oldRecord: a height already recorded a minute before the app started: the
// viewer's pick of an earlier session, or with oldOwn the speed cap that
// session asked for (stored by the controller) half a second, or that many ms,
// before.
// search: Search over the video is on, and the video plays, 10 s in.
function boot(pickHeight, { force = false, manualPlayback = false, lateRecord = false, reloadTrack, oldRecord, oldOwn = false, search = false } = {}) {
  const { win, frames, errors } = bootPage({
    code: bundle,
    // The whole page: no doctype and no <ytlr-app>.
    html: '<body class="WEB_PAGE_TYPE_WATCH"><div id="ytlr-player__player-container-player"><video></video></div></body>',
    url: 'https://www.youtube.com/tv#/watch?v=abcdefghijk',
    // Nothing the page logs or throws is collected or checked here.
    consoleErrors: false,
    xhr: failingXHR(),
    raf: 'manual',
    frameTime: 0,
    config: {
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      thumbnailQuality: 'off', enableAutoLogin: false, forceQuality: typeof force === 'string' ? force : force ? 'max' : 'off',
      searchOverVideo: search
    },
    fetch: () => Promise.reject(new Error('offline')),
    beforeEval(win) {
      useClock(win);
      // What the speed feature needs to install (playback-speed.js).
      win.AudioDecoder = class { };
      win.AudioContext = class { };
      win.MediaSource = class { addSourceBuffer() { } };
      if (search) {
        win.localStorage.setItem('yt.leanback.default::inline-playback-enabled', '{"data":true,"creation":1}');
        Object.defineProperties(win.HTMLMediaElement.prototype, {
          paused: { configurable: true, get: () => false },
          currentTime: { configurable: true, get: () => 10, set() { } },
          play: { configurable: true, value: () => win.Promise.resolve() }
        });
      }
      // Written here, not as `storage`: the times are read just before the bundle runs.
      if (oldRecord) {
        win.localStorage.setItem('yt-player-quality', JSON.stringify({
          data: JSON.stringify({ quality: oldRecord, previousQuality: 2160 }),
          creation: now - 60000, expiration: now + 1e9
        }));
        if (oldOwn) {
          const at = now - 60000 - (oldOwn === true ? 500 : oldOwn);
          win.localStorage.setItem('foxtended-speed-own-range', JSON.stringify({ level: 'hd' + oldRecord, from: at, last: at }));
        }
      }
    }
  });
  const pump = frames.pump;
  // The viewer's pick in YouTube's menu, made after the app started (Force Max
  // Quality writes its own record at start).
  if (pickHeight) writeQuality(win, pickHeight, 2160);

  const p = win.document.getElementById('ytlr-player__player-container-player');
  const log = { ranges: [], reloads: 0, sets: [], loads: [] };
  let state = 1;
  let quality = 'hd720';
  let onStateChange = null;
  const addEventListener = p.addEventListener.bind(p);
  Object.assign(p, {
    track: {},
    reloadTrack,
    videoId: 'abcdefghijk',
    addEventListener(type, callback, ...args) {
      if (type === 'onStateChange') onStateChange = callback;
      else addEventListener(type, callback, ...args);
    },
    getOption(module, name) { return name === 'track' ? this.track : []; },
    setOption(module, name, value) { log.sets.push(value); this.track = value; },
    loadModule() { },
    setPlaybackQualityRange(a) {
      log.ranges.push(a);
      quality = a === 'highres' ? 'hd2160' : a === 'auto' ? 'hd720' : a;
      const write = () => {
        try { if (HEIGHTS[a]) writeQuality(win, HEIGHTS[a], 2160); } catch { /* storage denied */ }
      };
      // On a TV the record follows the call a moment later.
      if (lateRecord) win.setTimeout(write, lateRecord === true ? 50 : lateRecord); else write();
    },
    getPlaybackQuality: () => quality,
    getAvailableQualityLevels: () => ['hd2160', 'hd1080', 'hd720', 'auto'],
    getVideoData: () => ({ video_id: p.videoId }),
    getCurrentTime: () => 50,
    getPlayerState: () => state,
    seekTo() { },
    loadVideoById(videoId, at) {
      log.reloads++;
      log.loads.push(videoId + '@' + at);
      // YouTube starts the reloaded video with its own subtitles choice.
      state = 3;
      if (this.reloadTrack !== undefined) this.track = this.reloadTrack;
      else this.track = EN === this.track ? {} : EN;
      if (!manualPlayback) win.setTimeout(() => { state = 1; }, 300);
    }
  });
  return {
    win, p, log, errors, speed: win.foxtendedSpeed, pump,
    emit(next) { state = next; if (onStateChange) onStateChange(next); },
    // To another page; true when the search lies over the video there.
    async go(page, hash) {
      win.history.replaceState(null, '', hash);
      win.document.body.className = 'WEB_PAGE_TYPE_' + page;
      await sleep(30);
      return win.document.documentElement.classList.contains('foxtended-search-over-video');
    },
    // YouTube's own choice, with no record written (no range call).
    setQuality(q) { quality = q; }
  };
}

run(async () => {
  for (const busy of [false, true]) {
    // A speed key waits 800 ms for more presses while the video plays on: the
    // reload goes on from where it is then, not from the key press (on a
    // webOS 25 TV the last 0.8 s, 1.2 s at 1.5x, was heard twice). A player
    // that cannot say where it is then: the time at the key press.
    const name = 'reload after the key wait' + (busy ? ' (player busy)' : '');
    const { win, p, log, speed } = boot(720);
    t(name + ': precondition: the speed feature is installed', !!speed);
    if (speed) {
      let now = 50;
      p.getCurrentTime = () => now;
      speed.setSpeed(1.5);
      await sleep(100);
      t(name + ': precondition: no reload before the wait is over', log.reloads === 0, String(log.reloads));
      now = 50.8;
      if (busy) p.getCurrentTime = () => { throw new Error('buffering'); };
      const reloaded = await until(() => log.reloads === 1, 2000);
      t(name + ': loaded again from ' + (busy ? 'the key press (50 s)' : 'where it plays (50.8 s)'),
        reloaded && log.loads[0] === 'abcdefghijk@' + (busy ? 50 : 50.8), log.loads.join());
    }
    win.close();
  }
  {
    // Subtitles off, a 720p pick; to 1.5x.
    const { win, p, log, speed } = boot(720);
    t('the speed controller is installed', !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      t('the video was reloaded', log.reloads === 1, log.reloads);
      t('subtitles turned off stay off after the reload', !p.track.languageCode, JSON.stringify(p.track));
      t('above 1x a 720p pick stays 720p, not 1080p', log.ranges.length > 0 && log.ranges.every((r) => r === 'hd720'),
        log.ranges.join());
      // Subtitles on by hand, then back to 1x: the reload drops them.
      p.track = EN;
      log.ranges.length = 0;
      speed.setSpeed(1, { immediate: true });
      await sleep(900);
      t('returning to 1x reloads the video before checking restored subtitles', log.reloads === 2, log.reloads);
      t('subtitles turned on stay on after the reload', p.track === EN, JSON.stringify(p.track));
      t('back at 1x the pick returns, not Auto', log.ranges.join() === 'hd720', log.ranges.join());
    }
    win.close();
  }
  {
    // No pick: the 1080p cap and Auto as before.
    const { win, log, speed } = boot(0);
    t('precondition: the speed feature is installed', !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      t('without a pick, above 1x is capped at 1080p', log.ranges.length > 0 && log.ranges.every((r) => r === 'hd1080'),
        log.ranges.join());
      log.ranges.length = 0;
      speed.setSpeed(1, { immediate: true });
      await sleep(900);
      t('without a pick, back at 1x is Auto', log.ranges.join() === 'auto', log.ranges.join());
    }
    win.close();
  }
  {
    // Force Max Quality on, 480p picked in the menu: the pick wins back at 1x (seen on a TV going to 2160p).
    const { win, log, speed } = boot(480, { force: true });
    t('precondition: the speed feature is installed', !!speed);
    if (speed) {
      speed.setSpeed(1.25, { immediate: true });
      await sleep(900);
      t('Force Max Quality on, a 480p pick stays 480p above 1x', log.ranges.length > 0 && log.ranges.every((r) => r === 'large'),
        log.ranges.join());
      log.ranges.length = 0;
      speed.setSpeed(1, { immediate: true });
      await sleep(900);
      t('Force Max Quality on, back at 1x the 480p pick wins over Max', log.ranges.join() === 'large', log.ranges.join());
    }
    win.close();
  }
  {
    // At 1.5x the cap's range call throws (a player between two videos); the
    // viewer then picks 480p with a key: that record is theirs, not taken for
    // the cap's, which never went through.
    const { win, p, log, speed } = boot(0, { force: 'up480' });
    t('precondition: the speed feature is installed', !!speed);
    if (speed) {
      const setRange = p.setPlaybackQualityRange;
      let threw = 0;
      p.setPlaybackQualityRange = function () { threw++; throw new Error('between two videos'); };
      try { speed.setSpeed(1.5, { immediate: true }); } catch { /* the reload's own failure */ }
      await sleep(300);
      p.setPlaybackQualityRange = setRange;
      t('failed range: precondition: the range call threw', threw > 0, String(threw));
      pressKey(win);
      await sleep(20);
      writeQuality(win, 480, 720);
      await sleep(50);
      // The next speed reload reads it: kept as the viewer's pick.
      speed.setSpeed(1.75, { immediate: true });
      await sleep(900);
      t('failed range: the 480p picked with a key just after is the viewer’s', speed.keepsQuality(p) === true, log.ranges.join());
    }
    win.close();
  }
  for (const [mode, want] of [['up480', 'large'], ['max', 'highres']]) {
    // The player lists only auto (its list being rebuilt): back at 1x, Up to
    // 480p asks for its own level, not highres (Max); Max is the control.
    const { win, p, log, speed } = boot(0, { force: mode });
    t('precondition: the speed feature is installed', !!speed);
    if (speed) {
      p.getAvailableQualityLevels = () => ['auto'];
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      log.ranges.length = 0;
      speed.setSpeed(1, { immediate: true });
      await sleep(900);
      t(`only auto listed, ${mode}: back at 1x the range is ${want}`, log.ranges[log.ranges.length - 1] === want, log.ranges.join());
    }
    win.close();
  }
  {
    // Force Max Quality on, no pick: Max back at 1x, even after the 1080p cap was recorded.
    const { win, log, speed } = boot(0, { force: true });
    t('precondition: the speed feature is installed', !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      log.ranges.length = 0;
      speed.setSpeed(1, { immediate: true });
      await sleep(900);
      t('Force Max Quality on, no pick: back at 1x is Max, not the recorded 1080p cap', log.ranges.join() === 'hd2160',
        log.ranges.join());
    }
    win.close();
  }
  {
    // Force Max Quality Up to 1080p, no pick: back at 1x the reset asks for
    // the best level up to 1080p (as video-quality.js does), not Max.
    const { win, log, speed } = boot(0, { force: 'up1080' });
    // The fixture gives the speed feature what it needs: none is a failure, not a skip.
    t('Up to 1080p reset: precondition: the speed feature is installed', !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      t('Up to 1080p: precondition: capped at 1080p above 1x', log.ranges.length > 0 && log.ranges.every((r) => r === 'hd1080'),
        log.ranges.join());
      log.ranges.length = 0;
      speed.setSpeed(1, { immediate: true });
      await sleep(900);
      t('Up to 1080p, no pick: back at 1x is the best up to 1080p, not Max', log.ranges.join() === 'hd1080', log.ranges.join());
    }
    win.close();
  }
  {
    // Up to 480p: its limit holds above 1x too, below the speed's 1080p cap.
    const { win, log, speed } = boot(0, { force: 'up480' });
    // The fixture gives the speed feature what it needs: none is a failure, not a skip.
    t('Up to 480p cap: precondition: the speed feature is installed', !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      t('Up to 480p: above 1x the cap is 480p, not 1080p', log.ranges.length > 0 && log.ranges.every((r) => r === 'large'),
        log.ranges.join());
    }
    win.close();
  }
  {
    // Up to 720p puts the video at 720p at 1x, and YouTube records 720p for
    // it: that record is Force Max Quality's, not a pick of the viewer's. So
    // after 1.5x and back, Up to 1080p chosen at 1x still applies (on a TV the
    // video stayed at 480p: the record read as a pick held Force back).
    const { win, p, log, speed, emit, setQuality, pump } = boot(0, { force: 'up720' });
    // The fixture gives the speed feature what it needs: none is a failure, not a skip.
    t('Force’s own record: precondition: the speed feature is installed', !!speed);
    if (speed) {
      // A new video, starting at 2160p as YouTube picks: Up to 720p takes it down.
      win.dispatchEvent(new win.CustomEvent('yt-navigate-finish', { detail: { pageType: 'watch' } }));
      await sleep(300);
      p.videoId = 'upto720vid1';
      setQuality('hd2160');
      emit(-1); emit(3); emit(1); pump(); pump();
      const forced = await until(() => log.ranges.includes('hd720'), 3000);
      t('Force’s own record: precondition: Up to 720p set 720p at 1x', forced, log.ranges.join());
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      t('Force’s own record: at 1.5x it is no viewer’s pick', speed.keepsQuality(win.document.getElementById('ytlr-player__player-container-player')) === false);
      speed.setSpeed(1, { immediate: true });
      await sleep(900);
      log.ranges.length = 0;
      const force = setting(win, 'forceQuality');
      t('Force’s own record: precondition: Up to 1080p chosen at 1x', force.stepTo('Up to 1080p', -1) === 'Up to 1080p', force.value);
      const raised = await until(() => log.ranges.includes('hd1080'), 3000);
      t('Force’s own record: Up to 1080p applies to the video playing', raised, log.ranges.join());
    }
    win.close();
  }
  for (const how of ['key', 'pointer']) {
    // Force Max Quality sets 720p, and the viewer picks 480p in YouTube's menu
    // right after (a key, then the record, well within a second): that record
    // is the viewer's pick, kept at 1.5x. A Magic Remote pointer press sends
    // no key: it counts the same.
    const n = (name) => how === 'key' ? name : name.replace('pick right after Force', 'pointer pick right after Force');
    const press = how === 'key' ? pressKey : (w) => dispatchTrusted(w.document.body, new w.MouseEvent('mousedown', { bubbles: true }));
    const { win, p, log, speed, emit, setQuality, pump } = boot(0, { force: 'up720' });
    t(n('pick right after Force: precondition: the speed feature is installed'), !!speed);
    if (speed) {
      win.dispatchEvent(new win.CustomEvent('yt-navigate-finish', { detail: { pageType: 'watch' } }));
      await sleep(300);
      p.videoId = 'pickafter01';
      setQuality('hd2160');
      emit(-1); emit(3); emit(1); pump(); pump();
      t(n('pick right after Force: precondition: Force set 720p'), await until(() => log.ranges.includes('hd720'), 3000), log.ranges.join());
      // A few ms apart, so the key comes after Force's range and before the
      // record (the times are whole ms): the order is what is tested.
      await sleep(20);
      press(win);
      await sleep(20);
      writeQuality(win, 480, 720);
      setQuality('large');
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      t(n('pick right after Force: the 480p pick is the viewer\u2019s, kept above 1x'),
        speed.keepsQuality(p) === true && log.ranges[log.ranges.length - 1] === 'large', log.ranges.join());
    }
    win.close();
  }
  // A level picked on one video at 1x, then 1.5x: the next video is capped there, and that record is no
  // pick made on it. Opened again at 1x it is raised; the video with the pick is not.
  for (const [pick, cap] of [[2160, 'hd1080'], [720, 'hd720']]) {
    const n = (text) => `${pick}p picked, then 1.5x for the next video: ${text}`;
    const { win, p, log, speed, emit, setQuality, pump } = boot(0, { force: 'max' });
    t(n('precondition: the speed feature is installed'), !!speed);
    if (speed) {
      win.dispatchEvent(new win.CustomEvent('yt-navigate-finish', { detail: { pageType: 'watch' } }));
      await sleep(300);
      // A few ms apart: the times are whole ms, and the order is what is tested.
      const open = async (id, quality) => {
        await sleep(5);
        p.videoId = id;
        setQuality(quality);
        log.ranges.length = 0;
        emit(-1);
        await sleep(5);
        emit(3); emit(1); pump(); pump();
      };
      await open('pickedvid01', 'hd2160');
      pressKey(win);
      await sleep(5);
      writeQuality(win, pick, 1080);
      setQuality('hd' + pick);
      speed.setSpeed(1.5, { immediate: true });
      await open('cappedvid01', 'hd2160');
      t(n('precondition: the next video is capped'), log.ranges.join() === cap, log.ranges.join());
      await open('thirdvideo1', 'hd2160');
      speed.setSpeed(1, { immediate: true });
      await open('cappedvid01', 'hd720');
      t(n('...opened again at 1x it is raised'), log.ranges[0] === 'hd2160', log.ranges.join());
      await open('pickedvid01', 'hd720');
      t(n('...the one with the pick is left alone'), log.ranges.length === 0, log.ranges.join());
    }
    win.close();
  }
  // Best quality, moved one step at a time to `to` (back is towards a higher limit).
  const moveForce = (win, to, by) => setting(win, 'forceQuality').stepTo(to, by);
  {
    // At 1.5x the row stepped from Max to Up to 720p, and a new video plays at
    // 2160p before the row has settled (600 ms): that play caps at Max's 1080p,
    // not the step on the way; once settled, 720p applies.
    const { win, p, log, speed, emit, setQuality, pump } = boot(0, { force: 'max' });
    t('precondition: the speed feature is installed', !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      t('unsettled row: precondition: Up to 720p reached', moveForce(win, 'Up to 720p', 1) === 'Up to 720p');
      log.ranges.length = 0;
      p.videoId = 'unsettled01';
      setQuality('hd2160');
      emit(1); pump(); pump();
      await sleep(50);
      t('unsettled row: the play before it settles caps at 1080p, not the step', log.ranges.join() === 'hd1080', log.ranges.join());
      await sleep(800);
      t('unsettled row: settled, Up to 720p applies', log.ranges[log.ranges.length - 1] === 'hd720', log.ranges.join());
    }
    win.close();
  }
  {
    // A 480p pick at 1x, with no speed reload: Up to 1080p chosen leaves it.
    const { win, p, log, speed, emit, setQuality, pump } = boot(0, { force: 'up720' });
    t('pick at 1x, limit moved: precondition: the speed feature is installed', !!speed);
    if (speed) {
      win.dispatchEvent(new win.CustomEvent('yt-navigate-finish', { detail: { pageType: 'watch' } }));
      await sleep(300);
      p.videoId = 'pickat1x001';
      setQuality('hd2160');
      emit(-1); emit(3); emit(1); pump(); pump();
      t('pick at 1x, limit moved: precondition: Force set 720p', await until(() => log.ranges.includes('hd720'), 3000), log.ranges.join());
      await sleep(20);
      pressKey(win);
      await sleep(20);
      writeQuality(win, 480, 720);
      setQuality('large');
      log.ranges.length = 0;
      t('pick at 1x, limit moved: precondition: Up to 1080p chosen', moveForce(win, 'Up to 1080p', -1) === 'Up to 1080p');
      // Past the 600 ms after which a change is applied.
      await sleep(900);
      emit(3); emit(1); pump(); pump();
      await sleep(100);
      t('pick at 1x, limit moved: the 480p pick stays', log.ranges.length === 0, log.ranges.join());
    }
    win.close();
  }
  {
    // Its control: the same steps with no pick of the viewer's: the new limit applies.
    const { win, p, log, speed, emit, setQuality, pump } = boot(0, { force: 'up720' });
    t('precondition: the speed feature is installed', !!speed);
    if (speed) {
      win.dispatchEvent(new win.CustomEvent('yt-navigate-finish', { detail: { pageType: 'watch' } }));
      await sleep(300);
      p.videoId = 'nopick00001';
      setQuality('hd2160');
      emit(-1); emit(3); emit(1); pump(); pump();
      t('no pick, limit moved: precondition: Force set 720p', await until(() => log.ranges.includes('hd720'), 3000), log.ranges.join());
      // A key in the same millisecond as Force's record counts as a pick after it
      // (keyAt === at, the failure seen on CI): no viewer presses that fast. As
      // the pick test above, the keys come a moment after the range.
      await sleep(20);
      log.ranges.length = 0;
      t('no pick, limit moved: precondition: Up to 1080p chosen', moveForce(win, 'Up to 1080p', -1) === 'Up to 1080p');
      await sleep(900);
      emit(3); emit(1); pump(); pump();
      // Polled: on a slow run (coverage) the change is applied later than 1 s.
      // On a failure, what the pick test reads (the detail is the evidence).
      const state = () => JSON.stringify({
        ranges: log.ranges, now: win.Date.now(),
        quality: win.localStorage.getItem('yt-player-quality'), forced: win.localStorage.getItem('foxtended-force-record'),
        speedRange: win.localStorage.getItem('foxtended-speed-own-range'), force: JSON.parse(win.localStorage.getItem('foxtended-configuration') || '{}').forceQuality
      });
      t('no pick, limit moved: the new limit applies', await until(() => log.ranges.includes('hd1080'), 3000), state());
    }
    win.close();
  }
  {
    // The speed reload's own record is no pick: with it the newest record, past
    // Force's window, a new limit still applies.
    const { win, p, log, speed, emit, setQuality, pump } = boot(0, { force: 'up1080' });
    t('speed’s record, limit moved: precondition: the speed feature is installed', !!speed);
    if (speed) {
      win.dispatchEvent(new win.CustomEvent('yt-navigate-finish', { detail: { pageType: 'watch' } }));
      await sleep(300);
      p.videoId = 'speedrec001';
      setQuality('hd2160');
      emit(-1); emit(3); emit(1); pump(); pump();
      t('speed’s record, limit moved: precondition: Force set 1080p', await until(() => log.ranges.includes('hd1080'), 3000), log.ranges.join());
      // The page's clock past Force's 5 s, so the reloads' records are outside its window.
      const realNow = win.Date.now.bind(win.Date);
      const forcedBy = realNow();
      win.Date.now = () => realNow() + 6000;
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      speed.setSpeed(1, { immediate: true });
      await sleep(900);
      const recordAt = JSON.parse(win.localStorage.getItem('yt-player-quality')).creation;
      t('speed’s record, limit moved: precondition: the record is past Force’s 5 s', recordAt > forcedBy + 5000,
        String(recordAt - forcedBy));
      log.ranges.length = 0;
      t('speed’s record, limit moved: precondition: Up to 720p chosen', moveForce(win, 'Up to 720p', 1) === 'Up to 720p');
      t('speed’s record, limit moved: the new limit applies', await until(() => log.ranges.includes('hd720'), 3000), log.ranges.join());
    }
    win.close();
  }
  {
    // A 480p pick on one video, then Force's record on the next: the pick is
    // not the next video's, and its speed reload keeps Force's limit.
    const { win, p, log, speed, emit, setQuality, pump } = boot(0, { force: 'up720' });
    t('pick, then Force on the next video: precondition: the speed feature is installed', !!speed);
    if (speed) {
      win.dispatchEvent(new win.CustomEvent('yt-navigate-finish', { detail: { pageType: 'watch' } }));
      await sleep(300);
      p.videoId = 'pickvideoa1';
      setQuality('hd2160');
      emit(-1); emit(3); emit(1); pump(); pump();
      t('pick, then Force on the next video: precondition: Force set 720p on the first',
        await until(() => log.ranges.includes('hd720'), 3000), log.ranges.join());
      await sleep(20);
      pressKey(win);
      await sleep(20);
      writeQuality(win, 480, 720);
      setQuality('large');
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      t('pick, then Force on the next video: precondition: the first video’s reload kept the pick',
        log.ranges[log.ranges.length - 1] === 'large', log.ranges.join());
      speed.setSpeed(1, { immediate: true });
      await sleep(900);
      log.ranges.length = 0;
      p.videoId = 'pickvideob2';
      setQuality('hd2160');
      emit(-1); emit(3); emit(1); pump(); pump();
      t('pick, then Force on the next video: precondition: Force set 720p on the second',
        await until(() => log.ranges.includes('hd720'), 3000), log.ranges.join());
      log.ranges.length = 0;
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      t('pick, then Force on the next video: its reload is at Force’s limit, not the old pick',
        log.ranges.length > 0 && !log.ranges.includes('large') && log.ranges[log.ranges.length - 1] === 'hd720', log.ranges.join());
    }
    win.close();
  }
  // The reset from 1.5x with a player that fails on the quality: the reload is
  // still made (the audio sink is gone by then), at the limit's own level.
  for (const [name, breakIt, range] of [
    ['the level list throws', (p) => { p.getAvailableQualityLevels = () => { throw new Error('no levels'); }; }, 'hd720'],
    ['no level list', (p) => { p.getAvailableQualityLevels = undefined; }, 'hd720'],
    ['the level list is empty', (p) => { p.getAvailableQualityLevels = () => []; }, 'hd720'],
    ['the range setter throws', (p) => { p.setPlaybackQualityRange = () => { throw new Error('no range'); }; }, null]
  ]) {
    const { win, p, log, speed } = boot(0, { force: 'up720' });
    t(`reset, ${name}: precondition: the speed feature is installed`, !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      t(`reset, ${name}: precondition: reloaded at 1.5x`, log.reloads === 1, String(log.reloads));
      breakIt(p);
      log.ranges.length = 0;
      speed.setSpeed(1, { immediate: true });
      await sleep(900);
      t(`reset, ${name}: the video is still reloaded`, log.reloads === 2, String(log.reloads));
      if (range) t(`reset, ${name}: at the limit’s level`, log.ranges.join() === range, log.ranges.join());
    }
    win.close();
  }
  {
    // A replacement player with no setPlaybackQualityRange: Up to 480p chosen
    // at 1.5x does nothing to it and throws nothing (a page error would show).
    const { win, p, log, errors, speed } = boot(0, { force: true });
    t('no range setter: precondition: the speed feature is installed', !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      const errorsBefore = errors.length;
      // A range never set must not be remembered as the controller's own.
      const ownBefore = win.localStorage.getItem('foxtended-speed-own-range');
      t('no range setter: precondition: the 1080p cap is noted as its own',
        !!ownBefore && JSON.parse(ownBefore).level === 'hd1080', String(ownBefore));
      p.setPlaybackQualityRange = undefined;
      log.ranges.length = 0;
      const force = setting(win, 'forceQuality');
      t('no range setter: precondition: Up to 480p chosen at 1.5x', force.stepTo('Up to 480p') === 'Up to 480p', force.value);
      // Past the 600 ms settle timer.
      await sleep(900);
      t('no range setter: no page error, no range', errors.length === errorsBefore && log.ranges.length === 0,
        errors.slice(errorsBefore).join(' | ') + ' ' + log.ranges.join());
      t('no range setter: its own range note is unchanged', win.localStorage.getItem('foxtended-speed-own-range') === ownBefore,
        String(win.localStorage.getItem('foxtended-speed-own-range')));
    }
    win.close();
  }
  {
    // A video read under a lower limit (its bigger formats left out), then a
    // higher one chosen in the panel: it is loaded again where it is, through
    // the speed's reload (subtitles and position kept), at 1x and at 1.5x.
    const formats = () => [
      { itag: 401, mimeType: 'video/webm; codecs="vp9"', width: 3840, height: 2160, qualityLabel: '2160p' },
      { itag: 399, mimeType: 'video/webm; codecs="vp9"', width: 1920, height: 1080, qualityLabel: '1080p' },
      { itag: 398, mimeType: 'video/webm; codecs="vp9"', width: 1280, height: 720, qualityLabel: '720p' },
      { itag: 397, mimeType: 'video/webm; codecs="vp9"', width: 854, height: 480, qualityLabel: '480p' },
      { itag: 251, mimeType: 'audio/webm; codecs="opus"' }
    ];
    // key: a key pressed (the OK that opened the video, say) before the
    // record YouTube writes for the limit's level: still the limit's, not a
    // pick of the viewer's (seen on a webOS 25 TV at 1.5x). paused: chosen
    // while paused, loaded again only once it plays on.
    for (const [at, variant] of [[1, ''], [1.5, ''], [1.5, 'key'], [1, 'paused'], [1.5, 'paused'], [1.5, 'busy'], [1.5, 'nodata'], [1.5, 'paused, no video data']]) {
      const { win, p, log, speed, emit, pump } = boot(0, { force: at === 1 ? 'up720' : 'up480' });
      const name = 'raise at ' + at + 'x' + (variant ? ' (' + variant + ')' : '');
      t(name + ': precondition: the speed feature is installed', !!speed);
      if (!speed) { win.close(); continue; }
      let paused = false;
      Object.defineProperty(p.querySelector('video'), 'paused', { configurable: true, get: () => paused });
      win.dispatchEvent(new win.CustomEvent('yt-navigate-finish', { detail: { pageType: 'watch' } }));
      await sleep(300);
      const r = win.JSON.parse(win.JSON.stringify({
        responseContext: { _pad: 'z'.repeat(600) },
        videoDetails: { videoId: p.videoId }, streamingData: { adaptiveFormats: formats() }
      }));
      const kept = r.streamingData.adaptiveFormats.map((x) => x.itag).join();
      t(name + ': precondition: the read left the bigger formats out', kept === (at === 1 ? '398,397,251' : '397,251'), kept);
      if (at > 1) {
        speed.setSpeed(at, { immediate: true });
        await sleep(900);
      } else {
        emit(-1); emit(3); emit(1); pump(); pump();
        await sleep(300);
      }
      if (variant === 'key') {
        // Written more than a second after the range, as YouTube did on the TV.
        await sleep(1200);
        pressKey(win);
        await sleep(20);
        writeQuality(win, HEIGHTS.large, 2160);
        t(name + ': precondition: the 480p record counts as a pick so far', speed.viewerPick() === 'large', String(speed.viewerPick()));
      }
      if (variant.startsWith('paused')) paused = true;
      // busy: the player cannot say where it is (buffering) when the raise
      // comes, so it cannot be loaded again there: tried when it plays.
      if (variant === 'busy') p.getCurrentTime = () => { throw new Error('buffering'); };
      // nodata: the player cannot say which video it plays when the raise
      // comes (getVideoData throws): the whole limit is applied at the next play.
      const getVideoData = p.getVideoData;
      if (variant === 'nodata') p.getVideoData = () => { throw new Error('between two videos'); };
      // The viewer turns the subtitles on: the reload turns them off (the mock), they come back.
      pressKey(win);
      p.track = EN;
      const before = log.reloads;
      log.ranges.length = 0;
      log.loads.length = 0;
      const force = setting(win, 'forceQuality');
      const want = at === 1 ? 'Up to 1080p' : 'Up to 720p';
      t(name + ': precondition: ' + want + ' chosen', force.stepTo(want, -1) === want, force.value);
      if (variant.startsWith('paused')) {
        await sleep(1500);
        t(name + ': not loaded while paused (a load would start it)', log.reloads === before, String(log.reloads - before));
        paused = false;
        if (variant === 'paused, no video data') {
          // Played on while the player cannot say which video it plays: the
          // raise waits for a play that can.
          p.getVideoData = () => { throw new Error('between two videos'); };
          p.querySelector('video').dispatchEvent(new win.Event('playing'));
          await sleep(300);
          t(name + ': not loaded while the player cannot say which video it plays', log.reloads === before, String(log.reloads - before));
          p.getVideoData = getVideoData;
        }
        p.querySelector('video').dispatchEvent(new win.Event('playing'));
      }
      if (variant === 'busy') {
        await sleep(1500);
        t(name + ': not loaded while the player cannot say where it is', log.reloads === before, String(log.reloads - before));
        p.getCurrentTime = () => 50;
        p.querySelector('video').dispatchEvent(new win.Event('playing'));
      }
      if (variant === 'nodata') {
        await sleep(1500);
        t(name + ': not loaded while the player cannot say which video it plays', log.reloads === before, String(log.reloads - before));
        p.getVideoData = getVideoData;
        emit(1);
      }
      const reloaded = await until(() => log.reloads > before, 3000);
      const level = at === 1 ? 'hd1080' : 'hd720';
      t(name + ': loaded again where it is, at ' + level, reloaded && log.reloads === before + 1 && log.ranges.includes(level),
        log.reloads - before + ' ' + log.ranges.join());
      t(name + ': the same video, at its position', log.loads.join() === 'abcdefghijk@50', log.loads.join());
      await sleep(900);
      t(name + ': the subtitles come back', p.track === EN, JSON.stringify(p.track));
      if (at === 1 && !variant) {
        const note = JSON.parse(win.localStorage.getItem('foxtended-force-record') || 'null');
        t(name + ': the record of this range is noted as Force\'s', !!note && note.level === level, JSON.stringify(note));
      }
      win.close();
    }
  }
  {
    // Two raises before the first reload plays (the row moved on while it
    // loaded): the second keeps the first one's subtitle snapshot, not the
    // track the player shows meanwhile.
    const { win, p, log, speed, emit } = boot(0, { manualPlayback: true });
    t('raise twice: precondition: the speed feature is installed', !!speed);
    if (speed) {
      p.track = EN;
      speed.reloadInPlace('hd720');
      t('raise twice: precondition: the reload turned the subtitles off', !p.track.languageCode, JSON.stringify(p.track));
      speed.reloadInPlace('hd1080');
      emit(1);
      await sleep(900);
      t('raise twice: both reloads ran', log.reloads === 2, String(log.reloads));
      t('raise twice: the subtitles chosen before the first come back', p.track === EN, JSON.stringify(p.track));
    }
    win.close();
  }
  {
    // A player that throws on the quality range: above 1x the audio sink is
    // gone already, so the reload still runs.
    const { win, p, log, speed } = boot(0);
    t('raise, range throws: precondition: the speed feature is installed', !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      const reloads = log.reloads;
      // Subtitles on; the range keeps failing when the reloaded video plays.
      p.track = EN;
      p.setPlaybackQualityRange = () => { throw new Error('range refused'); };
      let ok;
      try { ok = speed.reloadInPlace('hd720'); } catch { ok = 'threw'; }
      t('raise, range throws: the video is loaded again all the same', ok === true && log.reloads === reloads + 1,
        String(ok) + ' ' + (log.reloads - reloads));
      await sleep(900);
      t('raise, range throws: its subtitles come back once it plays, the cap failing again', p.track === EN, JSON.stringify(p.track));
    }
    win.close();
  }
  const tAll = t;
  for (const nodata of [false, true]) {
    // Max at 1.5x (capped at 1080p), then Up to 480p chosen in the panel: the
    // video playing goes down to 480p once the row stops. Also when the
    // player cannot say which video it plays then (getVideoData throws): a
    // lower limit needs no video, only the quality playing.
    const t = (name, ...rest) => tAll(nodata ? name + ' (no video data)' : name, ...rest);
    const { win, p, log, speed } = boot(0, { force: true });
    // The fixture gives the speed feature what it needs: none is a failure, not a skip.
    t('Max to Up to 480p: precondition: the speed feature is installed', !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      t('Max to Up to 480p at 1.5x: precondition: capped at 1080p', log.ranges.length > 0 && log.ranges.every((r) => r === 'hd1080'),
        log.ranges.join());
      log.ranges.length = 0;
      const force = setting(win, 'forceQuality');
      force.open();
      // The page's 600 ms timers (the limit's settle timer) are held from here
      // and run by hand: no timing decides what was applied when.
      const held = [];
      const realSet = win.setTimeout;
      const realClear = win.clearTimeout;
      win.setTimeout = (fn, ms, ...args) => {
        if (ms !== 600) return realSet.call(win, fn, ms, ...args);
        const h = { id: -500 - held.length, fn, cleared: false };
        held.push(h);
        return h.id;
      };
      win.clearTimeout = (id) => {
        const h = held.find((x) => x.id === id);
        if (h) h.cleared = true; else realClear.call(win, id);
      };
      t('Max to Up to 480p at 1.5x: precondition: Up to 480p chosen', force.stepTo('Up to 480p') === 'Up to 480p', force.value);
      const live = held.filter((h) => !h.cleared);
      // Two listeners wait on the row: this one and video-quality.js.
      t('Max to Up to 480p at 1.5x: precondition: each step set the settle timers again, one left for each listener',
        held.length > 2 && live.length === 2, held.length + ' set, ' + live.length + ' left');
      await sleep(50);
      t('Max to Up to 480p at 1.5x: nothing before the settle timer runs', log.ranges.length === 0, log.ranges.join());
      if (nodata) p.getVideoData = () => { throw new Error('between two videos'); };
      for (const h of live) h.fn();
      win.setTimeout = realSet;
      win.clearTimeout = realClear;
      const lowered = await until(() => log.ranges.includes('large'), 2000);
      t('Max to Up to 480p at 1.5x: once it runs, the video playing goes to 480p', lowered && log.ranges.join() === 'large',
        log.ranges.join());
    }
    win.close();
  }
  for (const how of ['throws', 'no range call', 'throws again']) {
    // The same, with the player between two videos when the limit is applied
    // (its range call throws, or it has none yet): the next play applies it,
    // once. Thrown again at that play, the one after applies it.
    const n = (name) => how === 'throws' ? name : name.replace('missed limit at 1.5x', 'missed limit at 1.5x (' + how + ')');
    const { win, p, log, errors, speed, emit } = boot(0, { force: true });
    t('precondition: the speed feature is installed', !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      await sleep(900);
      log.ranges.length = 0;
      const force = setting(win, 'forceQuality');
      force.open();
      const held = [];
      const realSet = win.setTimeout;
      const realClear = win.clearTimeout;
      win.setTimeout = (fn, ms, ...args) => {
        if (ms !== 600) return realSet.call(win, fn, ms, ...args);
        const h = { id: -600 - held.length, fn, cleared: false };
        held.push(h);
        return h.id;
      };
      win.clearTimeout = (id) => {
        const h = held.find((x) => x.id === id);
        if (h) h.cleared = true; else realClear.call(win, id);
      };
      force.stepTo('Up to 480p');
      const setRange = p.setPlaybackQualityRange;
      let threw = 0;
      if (how === 'no range call') { delete p.setPlaybackQualityRange; threw++; }
      else p.setPlaybackQualityRange = function () { threw++; throw new Error('between two videos'); };
      for (const h of held.filter((x) => !x.cleared)) h.fn();
      p.setPlaybackQualityRange = setRange;
      win.setTimeout = realSet;
      win.clearTimeout = realClear;
      t(n('missed limit at 1.5x: precondition: the limit’s range call threw'), threw > 0 && log.ranges.length === 0,
        `${threw} ${log.ranges.join()}`);
      if (how === 'throws again') {
        p.setPlaybackQualityRange = function () { threw++; throw new Error('still between two videos'); };
        const errorsBefore = errors.length;
        const threwBefore = threw;
        emit(1);
        await sleep(50);
        p.setPlaybackQualityRange = setRange;
        t(n('missed limit at 1.5x: a play whose range call throws again breaks nothing'), threw > threwBefore && errors.length === errorsBefore && log.ranges.length === 0,
          `${threw - threwBefore} ${errors.slice(errorsBefore).join()} ${log.ranges.join()}`);
      }
      emit(1);
      const lowered = await until(() => log.ranges.includes('large'), 2000);
      t(n('missed limit at 1.5x: the next play applies it'), lowered, log.ranges.join());
      // Once: a later play, the limit already applied, sets it no more.
      emit(1);
      await sleep(300);
      t(n('missed limit at 1.5x: ...once, not again at the next play'), log.ranges.filter((r) => r === 'large').length === 1,
        log.ranges.join());
    }
    win.close();
  }
  // The search open over a video at 1.5x: it plays on, and so does all the speed keeps for it.
  for (const when of ['before', 'during']) {
    // Up to 480p chosen during the search, or before it while the player could not take it.
    const n = (name) => `limit chosen ${when} the search at 1.5x: ${name}`;
    const { win, p, log, speed, emit, go } = boot(0, { force: true, search: true });
    t(n('precondition: the speed feature is installed'), !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      // Set before and after the load for the speed, and again once the video plays.
      t(n('precondition: capped at 1080p'), await until(() => log.ranges.join() === 'hd1080,hd1080,hd1080', 2000), log.ranges.join());
      log.ranges.length = 0;
      const search = () => go('SEARCH', '#/search');
      if (when === 'during') t(n('precondition: the search lies over the video'), await search());
      // The row's settle timers (600 ms), run by hand.
      const held = new Map();
      const { setTimeout: realSet, clearTimeout: realClear } = win;
      win.setTimeout = (fn, ms, ...args) => {
        if (ms !== 600) return realSet.call(win, fn, ms, ...args);
        held.set(-1 - held.size, fn);
        return -held.size;
      };
      win.clearTimeout = (id) => { if (held.has(id)) held.set(id, null); else realClear.call(win, id); };
      t(n('precondition: Up to 480p chosen'), setting(win, 'forceQuality').stepTo('Up to 480p') === 'Up to 480p');
      Object.assign(win, { setTimeout: realSet, clearTimeout: realClear });
      const setRange = p.setPlaybackQualityRange;
      let threw = 0;
      if (when === 'before') p.setPlaybackQualityRange = () => { threw++; throw new Error('between two videos'); };
      for (const fn of held.values()) if (fn) fn();
      p.setPlaybackQualityRange = setRange;
      if (when === 'before') {
        t(n('precondition: the player did not take it'), threw === 1 && log.ranges.length === 0, `${threw} ${log.ranges.join()}`);
        t(n('precondition: the search lies over the video'), await search());
        emit(1);
      }
      await go('WATCH', '#/watch?v=abcdefghijk');
      emit(1);
      t(n('it applies, once'), log.ranges.join() === 'large', log.ranges.join());
    }
    win.close();
  }
  {
    // Back to 1x, and the search opened before the key wait (800 ms) is over: loaded again behind it.
    // Without that the video goes on with no sound: the engine's is let go by then.
    const { win, log, speed, go } = boot(0, { search: true });
    t('speed key, then the search: precondition: the speed feature is installed', !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      log.loads.length = 0;
      speed.setSpeed(1);
      t('speed key, then the search: precondition: open over the video, no reload yet', await go('SEARCH', '#/search') && log.loads.length === 0, log.loads.join());
      t('speed key, then the search: loaded again at the new speed', await until(() => log.loads.length === 1, 2000), log.loads.join());
    }
    win.close();
  }
  {
    // 480p picked on one video holds on the next one, at 1.5x and back at 1x; a search over it changes nothing.
    const { win, p, log, speed, emit, setQuality, pump, go } = boot(480, { force: true, search: true });
    t('pick held, then the search: precondition: the speed feature is installed', !!speed);
    if (speed) {
      speed.setSpeed(1.5, { immediate: true });
      await sleep(5);
      p.videoId = 'heldvideo01';
      setQuality('hd2160');
      emit(-1); emit(3); emit(1);
      speed.setSpeed(1, { immediate: true });
      emit(1); pump(); pump();
      t('pick held, then the search: precondition: held at 480p at 1x', speed.keepsQuality(p) && log.ranges[log.ranges.length - 1] === 'large', log.ranges.join());
      log.ranges.length = 0;
      t('pick held, then the search: precondition: the search lies over the video', await go('SEARCH', '#/search'));
      await go('WATCH', '#/watch?v=heldvideo01');
      emit(1); pump(); pump();
      t('pick held, then the search: still held', speed.keepsQuality(p) && log.ranges.length === 0, log.ranges.join());
      // Its control: left for Home and opened again, it is raised as any other.
      await go('BROWSE', '#/');
      await go('WATCH', '#/watch?v=heldvideo01');
      const raised = await until(() => { emit(1); pump(); pump(); return log.ranges.length > 0; }, 2000);
      t('pick held: ...left and opened again, it is raised', raised && log.ranges[0] === 'hd2160', log.ranges.join());
    }
    win.close();
  }
  {
    const { win, p, speed, emit } = boot(720, { manualPlayback: true });
    speed.setSpeed(1.5, { immediate: true });
    // A real key during buffering changes the viewer's choice before PLAYING.
    trustedKey(win, 0);
    p.track = EN;
    emit(1);
    await sleep(600);
    t('the reload controller preserves a subtitle choice made during buffering', p.track === EN);
    win.close();
  }
  {
    const { win, speed, log } = boot(720);
    speed.setSpeed(1.5, { immediate: true });
    Object.defineProperty(win, 'localStorage', { configurable: true, get() { throw new Error('storage denied'); } });
    let error = null;
    try { speed.setSpeed(1, { immediate: true }); } catch (err) { error = err; }
    t('denied storage does not prevent a second reload using the remembered quality',
      !error && log.reloads === 2 && log.ranges[log.ranges.length - 1] === 'hd720', String(error));
    win.close();
  }
  {
    const { win, speed, log } = boot(720);
    speed.setSpeed(1.5, { immediate: true });
    win.Storage.prototype.getItem = () => { throw new Error('storage method denied'); };
    speed.setSpeed(1, { immediate: true });
    t('a denied storage method retains the last known quality on return to 1x',
      log.reloads === 2 && log.ranges[log.ranges.length - 1] === 'hd720', log.ranges.join());
    win.close();
  }
  {
    // The player between two videos: the live check reads its metadata, and the
    // reload's own read then throws.
    const { win, p, speed, log } = boot(720);
    let reads = 0;
    p.getVideoData = () => {
      if (++reads > 1) throw new Error('no video data');
      return { video_id: p.videoId };
    };
    let error = null;
    try { speed.setSpeed(1.5, { immediate: true }); } catch (err) { error = err; }
    t('a throwing getVideoData skips the reload instead of breaking the speed change',
      !error && reads >= 2 && log.ranges.join() === 'hd720' && log.reloads === 0,
      `${error} reads=${reads} ranges=${log.ranges.join()} reloads=${log.reloads}`);
    win.close();
  }
  {
    const { win, p, speed, log, emit } = boot(720, { manualPlayback: true });
    speed.setSpeed(1.5, { immediate: true });
    // YouTube writes the new manual choice within the old heuristic's 1s window.
    p.setPlaybackQualityRange('large');
    log.ranges.length = 0;
    emit(1);
    await sleep(650);
    t('a new 480p choice during buffering is not overwritten by the old 720p cap',
      p.getPlaybackQuality() === 'large' && log.ranges.includes('large') && !log.ranges.includes('hd720'),
      log.ranges.join());
    speed.setSpeed(1, { immediate: true });
    t('the newer buffering-time choice is also restored at 1x',
      log.ranges[log.ranges.length - 1] === 'large', log.ranges.join());
    win.close();
  }
  {
    // A 2160p pick; YouTube writes each range call's record a moment after it.
    // The cap set again when the reload plays is then still unrecorded: the
    // first cap's record is the controller's too, not a 1080p pick.
    const { win, speed, log } = boot(2160, { lateRecord: true });
    speed.setSpeed(1.5, { immediate: true });
    await sleep(900);
    t('the cap is set again once the reload plays', log.ranges.join() === 'hd1080,hd1080,hd1080', log.ranges.join());
    log.ranges.length = 0;
    speed.setSpeed(1, { immediate: true });
    t('back at 1x a 2160p pick returns, not the cap recorded late', log.ranges.join() === 'hd2160', log.ranges.join());
    win.close();
  }
  {
    const { win, p, speed, log, emit, pump } = boot(480, { force: true });
    speed.setSpeed(1.5, { immediate: true });
    // Attach Force Max Quality while speed still suppresses it.
    win.dispatchEvent(new win.CustomEvent('yt-navigate-finish', { detail: { pageType: 'watch' } }));
    await sleep(300);
    speed.setSpeed(1, { immediate: true });
    log.ranges.length = 0;
    emit(-1); emit(3); emit(1); pump(); pump();
    p.querySelector('video').dispatchEvent(new win.Event('resize', { bubbles: true }));
    t('Force Max Quality state and resize handlers leave the restored manual choice alone',
      p.getPlaybackQuality() === 'large' && log.ranges.length === 0, log.ranges.join());
    p.videoId = 'nextvideo01';
    emit(-1); emit(3); emit(1); pump(); pump();
    t('the next video is not held back by the previous video quality override',
      log.ranges.includes('hd2160'), log.ranges.join());
    const flip = (on) => setting(win, 'forceQuality').pick(on ? 'Max' : 'Off');
    // Capture a fresh retained choice on this video, then explicitly override it.
    writeQuality(win, 480, 2160);
    speed.setSpeed(1.5, { immediate: true });
    speed.setSpeed(1, { immediate: true });
    log.ranges.length = 0;
    flip(false); flip(true);
    emit(3); pump(); pump();
    // A state event while the row's settle timer is pending forces nothing;
    // the timer then applies Max to the video playing.
    t('...precondition: nothing forced while the row may still move', !log.ranges.includes('hd2160'), log.ranges.join());
    t('explicitly enabling Force Max Quality releases the retained manual choice',
      await until(() => log.ranges.includes('hd2160'), 2000), log.ranges.join());
    win.close();
  }
  {
    // Subtitles off; YouTube's reload turns its default ones on. A second
    // speed key while the first reload still buffers: once the video plays,
    // the subtitles from before the first reload are put back.
    const { win, p, speed, emit } = boot(0, { manualPlayback: true, reloadTrack: EN });
    pressKey(win);
    speed.setSpeed(1.5, { immediate: true });
    pressKey(win);
    speed.setSpeed(2, { immediate: true });
    emit(1);
    await sleep(600);
    t('a second speed change while the first reload buffers still keeps the subtitles off',
      !p.track.languageCode, JSON.stringify(p.track));
    win.close();
  }
  {
    // A reload that never played: another video was opened while it buffered.
    // Back on the first video the viewer turns subtitles on, and the next speed
    // change keeps them on, not the off state from before that reload.
    const { win, p, speed, emit } = boot(0, { manualPlayback: true, reloadTrack: EN });
    pressKey(win);
    speed.setSpeed(1.5, { immediate: true });
    p.videoId = 'othervideo1';
    await sleep(400);
    p.videoId = 'abcdefghijk';
    emit(1);
    pressKey(win);
    p.track = EN;
    // This time YouTube's reload drops them.
    p.reloadTrack = {};
    pressKey(win);
    speed.setSpeed(2, { immediate: true });
    emit(1);
    await sleep(600);
    t('a reload that never played does not hand its subtitles to a later speed change',
      p.track === EN, JSON.stringify(p.track));
    win.close();
  }
  {
    // The same, but the next video starts below the cap: capNext replaces the
    // reload's watch at once, which ends it without its onEnd.
    const { win, p, speed, emit, pump, setQuality } = boot(0, { manualPlayback: true, reloadTrack: EN });
    pressKey(win);
    speed.setSpeed(1.5, { immediate: true });
    p.videoId = 'othervideo1';
    setQuality('large');
    emit(-1); emit(3); emit(1); pump(); pump();
    // Called here too, not left to the play event alone: the reload's own
    // watch notices the other video on its next tick (250 ms) and would drop
    // the subtitles itself, so the replacement has to happen before that.
    speed.capNext(p);
    await sleep(400);
    p.videoId = 'abcdefghijk';
    emit(1);
    pressKey(win);
    p.track = EN;
    p.reloadTrack = {};
    pressKey(win);
    speed.setSpeed(2, { immediate: true });
    emit(1);
    await sleep(600);
    t('a reload replaced by the next video\'s cap check does not hand its subtitles on either',
      p.track === EN, JSON.stringify(p.track));
    win.close();
  }
  {
    // The last session ended at 1.5x: its 1080p cap is still recorded when the
    // app starts. No pick of the viewer's: back at 1x is Auto.
    const { win, log, speed } = boot(0, { oldRecord: 1080, oldOwn: true });
    speed.setSpeed(1.5, { immediate: true });
    await sleep(900);
    log.ranges.length = 0;
    speed.setSpeed(1, { immediate: true });
    t('the own cap of the last session is no pick: back at 1x is Auto', log.ranges.join() === 'auto',
      log.ranges.join());
    win.close();
  }
  {
    // 720p picked in an earlier session: YouTube still plays it at 1x after a
    // restart (webOS 25), so it is the viewer's pick.
    const { win, log, speed } = boot(0, { oldRecord: 720 });
    speed.setSpeed(1.5, { immediate: true });
    await sleep(900);
    t('720p picked in an earlier session: the cap above 1x is 720p', log.ranges.join() === 'hd720,hd720,hd720',
      log.ranges.join());
    t('the kept 720p is not stored as the speed\'s own cap for the next run',
      !/hd720/.test(win.localStorage.getItem('foxtended-speed-own-range') || ''), win.localStorage.getItem('foxtended-speed-own-range'));
    log.ranges.length = 0;
    speed.setSpeed(1, { immediate: true });
    t('and back at 1x it is kept', log.ranges.join() === 'hd720', log.ranges.join());
    win.close();
  }
  {
    // 1080p picked in an earlier session, not the speed's own record.
    const { win, log, speed } = boot(0, { oldRecord: 1080 });
    speed.setSpeed(1.5, { immediate: true });
    await sleep(900);
    log.ranges.length = 0;
    speed.setSpeed(1, { immediate: true });
    t('1080p picked in an earlier session is kept back at 1x', log.ranges.join() === 'hd1080', log.ranges.join());
    win.close();
  }
  {
    // That session capped at 1080p, and two minutes later the viewer picked 1080p.
    const { win, log, speed } = boot(0, { oldRecord: 1080, oldOwn: 120000 });
    speed.setSpeed(1.5, { immediate: true });
    await sleep(900);
    log.ranges.length = 0;
    speed.setSpeed(1, { immediate: true });
    t('a record long after the cap of the last session is a pick: kept back at 1x', log.ranges.join() === 'hd1080',
      log.ranges.join());
    win.close();
  }
  {
    // YouTube records the cap more than a second after the call.
    const { win, log, speed } = boot(0, { lateRecord: 1200 });
    speed.setSpeed(1.5, { immediate: true });
    await sleep(2200);
    log.ranges.length = 0;
    pressKey(win);
    speed.setSpeed(1, { immediate: true });
    t('the cap recorded over a second late is no pick: back at 1x is Auto', log.ranges.join() === 'auto',
      log.ranges.join());
    win.close();
  }
  {
    // Force Max Quality on, the cap recorded late: Max back at 1x, and the
    // next playing state is not held back for this video.
    const { win, log, speed } = boot(0, { lateRecord: 1200, force: true });
    speed.setSpeed(1.5, { immediate: true });
    await sleep(2200);
    log.ranges.length = 0;
    pressKey(win);
    speed.setSpeed(1, { immediate: true });
    t('Force Max Quality on, the cap recorded late: back at 1x is Max', log.ranges.join() === 'hd2160',
      log.ranges.join());
    win.close();
  }
  {
    // The viewer picks 1080p in the menu (keys pressed) after the cap: that is a pick.
    const { win, log, speed } = boot(0, { lateRecord: 1200 });
    speed.setSpeed(1.5, { immediate: true });
    await sleep(2200);
    pressKey(win);
    writeQuality(win, 1080, 2160);
    await sleep(10);
    log.ranges.length = 0;
    speed.setSpeed(1, { immediate: true });
    t('1080p picked by the viewer after the cap is kept back at 1x', log.ranges.join() === 'hd1080',
      log.ranges.join());
    win.close();
  }
  {
    // The position check runs every 250 ms for 25 s after a reload: while the
    // picture is at the cap, the stored record is not read on every tick.
    const { win, p, log, speed } = boot(0);
    let reads = 0;
    const getItem = win.Storage.prototype.getItem;
    win.Storage.prototype.getItem = function (key) {
      if (key === 'yt-player-quality') reads++;
      return getItem.call(this, key);
    };
    speed.setSpeed(1.5, { immediate: true });
    await sleep(800);
    reads = 0;
    await sleep(1500);
    t('at the cap, the position check does not read the quality record', reads === 0, `${reads} reads`);
    // YouTube falls to 720p: the cap is set again (after 2 s of it).
    log.ranges.length = 0;
    p.getPlaybackQuality = () => 'hd720';
    await sleep(2600);
    t('fallen below the cap, the cap is set again', log.ranges.join() === 'hd1080', log.ranges.join());
    win.close();
  }
  {
    // A 480p pick kept by a speed change holds Force Max Quality off for that
    // video while it plays. Left for Home and opened again later, the video is
    // forced as any other.
    const { win, log, speed, emit, pump } = boot(480, { force: true });
    speed.setSpeed(1.5, { immediate: true });
    speed.setSpeed(1, { immediate: true });
    await sleep(900);
    win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await sleep(50);
    win.document.body.className = 'WEB_PAGE_TYPE_WATCH';
    await sleep(50);
    log.ranges.length = 0;
    emit(-1); emit(3); emit(1); pump(); pump();
    t('the same video opened again after leaving it gets Force Max Quality', log.ranges.includes('hd2160'),
      log.ranges.join());
    win.close();
  }
  {
    // A 720p pick at 1.5x; on a TV the next video then started at 480p, though YouTube holds 720p at 1x.
    const { win, p, speed, log, emit, pump, setQuality } = boot(720);
    speed.setSpeed(1.5, { immediate: true });
    await sleep(900);
    p.videoId = 'nextvideo01';
    setQuality('large');
    log.ranges.length = 0;
    emit(-1); emit(3); emit(1); pump(); pump();
    // Raised as it started, the <video> stayed at 0 on a TV: only once it has played.
    t('a next video below the pick is not raised as it starts', log.ranges.length === 0, log.ranges.join());
    // The watch raises it after 2 s of play (8 ticks of 250 ms), not sooner.
    await sleep(1500);
    t('nor after 1.5 s of play', log.ranges.length === 0, log.ranges.join());
    await sleep(1100);
    t('a next video that plays below the 720p pick above 1x gets the pick',
      log.ranges.join() === 'hd720' && p.getPlaybackQuality() === 'hd720', log.ranges.join());
    // The viewer picks 480p on that video: it is theirs.
    await sleep(1100);
    writeQuality(win, 480, 2160);
    setQuality('large');
    log.ranges.length = 0;
    emit(2); emit(1); pump(); pump();
    await sleep(2600);
    t('a 480p pick made on the next video is left alone', log.ranges.length === 0, log.ranges.join());
    win.close();
  }
  {
    // A next video raised once; when its watch is over (25 s) it falls again
    // (a slow line) and a pause and play follow: left alone, not raised and
    // so loaded again at every play.
    const { p, speed, log, emit, pump, setQuality } = boot(0);
    speed.setSpeed(1.5, { immediate: true });
    await sleep(900);
    p.videoId = 'nextvideo02';
    setQuality('large');
    log.ranges.length = 0;
    emit(-1); emit(3); emit(1); pump(); pump();
    for (let i = 0; i < 80 && !log.ranges.length; i++) await sleep(50);
    t('a next video below the cap is raised once it has played', log.ranges.join() === 'hd1080', log.ranges.join());
    await sleep(25500);
    setQuality('large');
    log.ranges.length = 0;
    emit(2); emit(1); pump(); pump();
    await sleep(2800);
    t('fallen again after its watch, a later play does not raise it once more', log.ranges.length === 0, log.ranges.join());
    // Another video gets its own turn.
    p.videoId = 'nextvideo03';
    setQuality('large');
    emit(-1); emit(3); emit(1); pump(); pump();
    for (let i = 0; i < 80 && !log.ranges.length; i++) await sleep(50);
    t('the video after it is raised in its turn', log.ranges.join() === 'hd1080', log.ranges.join());
    // Once a playback, not once an id: opened again after another video, the
    // first one gets its turn again.
    p.videoId = 'nextvideo02';
    setQuality('large');
    log.ranges.length = 0;
    emit(-1); emit(3); emit(1); pump(); pump();
    for (let i = 0; i < 80 && !log.ranges.length; i++) await sleep(50);
    t('a video opened again after another one is raised again', log.ranges.join() === 'hd1080', log.ranges.join());
    // Also when the one in between started above the cap (never below it).
    p.videoId = 'nextvideo04';
    setQuality('hd1440');
    emit(-1); emit(3); emit(1); pump(); pump();
    await sleep(300);
    p.videoId = 'nextvideo02';
    setQuality('large');
    log.ranges.length = 0;
    emit(-1); emit(3); emit(1); pump(); pump();
    for (let i = 0; i < 80 && !log.ranges.length; i++) await sleep(50);
    t('a video opened again after one above the cap is raised again', log.ranges.join() === 'hd1080', log.ranges.join());
  }
  // The raise's reload starts the video over (webOS 25: raised at 3.0 s, on
  // from 0.0). viewer(p, win) runs as the cap is set: the viewer's own doing.
  const raiseRun = async (at, viewer, { shorts = false } = {}) => {
    const { win, p, speed, log, emit, pump, setQuality } = boot(0);
    speed.setSpeed(1.5, { immediate: true });
    await sleep(900);
    let time = at;
    const seeks = [];
    p.getCurrentTime = () => time;
    p.seekTo = (to) => { seeks.push(to); time = to; };
    const setRange = p.setPlaybackQualityRange;
    p.setPlaybackQualityRange = function (a) {
      setRange.call(this, a);
      if (viewer) time = viewer(win);
      // The reload: back to 0, buffering, then playing.
      win.setTimeout(() => { if (!viewer) time = 0; emit(3); }, 50);
      win.setTimeout(() => { emit(1); }, 700);
    };
    if (shorts) win.document.body.className = 'WEB_PAGE_TYPE_SHORTS';
    p.videoId = 'raisevideo1';
    setQuality('large');
    log.ranges.length = 0;
    emit(-1); emit(3); emit(1); pump(); pump();
    for (let i = 0; i < 80 && !log.ranges.length; i++) await sleep(50);
    await sleep(1500);
    win.close();
    return { ranges: log.ranges.join(), seeks: seeks.join() };
  };
  {
    const r = await raiseRun(3);
    t('a raise whose reload starts the video over: raised once', r.ranges === 'hd1080', r.ranges);
    t('and put back where it was raised (3 s), not left at 0', r.seeks === '3', r.seeks);
  }
  {
    const r = await raiseRun(1.5);
    t('raised 1.5 s in: back to 1.5 s, no repeat from 0', r.seeks === '1.5', r.seeks);
  }
  {
    // The viewer skips 30 s ahead (a key) as the cap is set; the reload then
    // reports 0 for a moment: their seek stands.
    const r = await raiseRun(3, (win) => { pressKey(win); return 0; });
    t('a key of the viewer\'s during the raise: not moved back', r.seeks === '', r.seeks);
  }
  {
    // Without a key, a seek of theirs elsewhere (33 s) is not a start over.
    const r = await raiseRun(3, () => 33);
    t('a seek of the viewer\'s ahead during the raise stays', r.seeks === '', r.seeks);
  }
  {
    // On Shorts (they loop by themselves) a start over is never moved on.
    const r = await raiseRun(3, null, { shorts: true });
    t('on Shorts the raise still comes', r.ranges === 'hd1080', r.ranges);
    t('on Shorts a start over after the raise is not moved on', r.seeks === '', r.seeks);
  }
  {
    // A 720p pick; the reloaded video plays, then falls to 480p while its watch runs.
    const { win, speed, log, setQuality } = boot(720);
    speed.setSpeed(1.5, { immediate: true });
    // The reload's own caps first (before and after the load, then as it plays),
    // so the hd720 after the fall can only come from the watch.
    for (let i = 0; i < 40 && log.ranges.length < 3; i++) await sleep(50);
    t('the reload is capped at the 720p pick as it plays', log.ranges.join() === 'hd720,hd720,hd720', log.ranges.join());
    log.ranges.length = 0;
    setQuality('large');
    await sleep(2600);
    t('a reload fallen below the 720p pick gets the pick again', log.ranges.join() === 'hd720', log.ranges.join());
    win.close();
    // A level list that is not a list: no throw while it plays, the cap falls back to the pick.
    const b = boot(720);
    b.p.getAvailableQualityLevels = () => ({});
    const errors = [];
    b.win.addEventListener('error', (e) => errors.push(e.message));
    b.speed.setSpeed(1.5, { immediate: true });
    await sleep(900);
    t('a level list that is not an array: capped at the pick, nothing thrown', b.log.ranges.join() === 'hd720,hd720,hd720' && !errors.length,
      `${b.log.ranges.join()} ${errors.join()}`);
    b.win.close();
  }
  {
    // No pick: a 60 fps video started at 1.5x came at 480p30 on a TV, where 1080p60 played 1.5x at 60 fps.
    const { win, p, speed, log, emit, pump, setQuality } = boot(0);
    speed.setSpeed(1.5, { immediate: true });
    await sleep(900);
    p.videoId = 'nextvideo01';
    setQuality('large');
    log.ranges.length = 0;
    emit(-1); emit(3); emit(1); pump(); pump();
    await sleep(2600);
    t('without a pick a next video at 480p above 1x gets the 1080p cap',
      log.ranges.join() === 'hd1080' && p.getPlaybackQuality() === 'hd1080', log.ranges.join());
    // Raised, the check runs on for the rest of its 25 s: the stored record is not read on every tick.
    let reads = 0;
    const getItem = win.Storage.prototype.getItem;
    win.Storage.prototype.getItem = function (key) {
      if (key === 'yt-player-quality') reads++;
      return getItem.call(this, key);
    };
    await sleep(1500);
    win.Storage.prototype.getItem = getItem;
    t('at the cap, the next video\'s check does not read the quality record', reads === 0, `${reads} reads`);
    // A video whose top is 720p gets that, not a 1080p it does not have.
    p.videoId = 'nextvideo02';
    p.getAvailableQualityLevels = () => ['hd720', 'large', 'auto'];
    setQuality('large');
    log.ranges.length = 0;
    emit(-1); emit(3); emit(1); pump(); pump();
    await sleep(2600);
    t('a next video with 720p at most gets 720p', log.ranges.join() === 'hd720', log.ranges.join());
    win.close();
  }
  {
    // A raise can still leave the <video> at 0 while the player buffers at its position.
    const { win, p, speed, emit, pump, setQuality } = boot(0);
    speed.setSpeed(1.5, { immediate: true });
    await sleep(900);
    const seeks = [];
    p.seekTo = (s) => { seeks.push(s); };
    p.videoId = 'nextvideo01';
    setQuality('large');
    emit(-1); emit(3); emit(1); pump(); pump();
    await sleep(2600);
    emit(3);
    await sleep(3600);
    t('a next video left at 0 after the raise is moved to just before the player position', seeks.join() === '49.5', seeks.join());
    win.close();
  }
  {
    // The speed reload's own first play below the cap: its watch (subtitles back) is not cut short.
    const { p, win, speed, emit, pump, setQuality } = boot(0);
    p.track = EN;
    speed.setSpeed(1.5, { immediate: true });
    setQuality('large');
    emit(1); pump(); pump();
    await sleep(900);
    t('a raise on the reloaded video keeps the reload restoring the subtitles', p.track === EN, JSON.stringify(p.track));
    win.close();
  }
  // On a TV a load forgets the range asked before it: the player starts at a level of its own (1440p, with 1080p
  // recorded), and the cap asked once it plays then loads the video a second time (webOS 26, a 4K video). Asked
  // before the player has picked a format, the cap holds from the start: one load.
  const countStreams = ({ win, p, setQuality }) => {
    const streams = [];
    let range = null;
    let plays = null;
    const start = (level) => { plays = level; streams.push(level); setQuality(level); };
    const setRange = p.setPlaybackQualityRange;
    p.setPlaybackQualityRange = function (level) {
      setRange.call(this, level);
      range = level;
      if (plays && plays !== level) start(level);
    };
    const load = p.loadVideoById;
    p.loadVideoById = function (...args) {
      range = plays = null;
      load.apply(this, args);
      win.setTimeout(() => start(range || 'hd1440'), 100);
    };
    return streams;
  };
  for (const [name, pick, force, level] of [
    ['no pick', 0, false, 'hd1080'], ['Max', 0, true, 'hd1080'], ['a 720p pick', 720, false, 'hd720'], ['Up to 480p', 0, 'up480', 'large']
  ]) {
    const b = boot(pick, { force });
    const streams = countStreams(b);
    // The subtitles are put back right after the cap asked as it plays: by then a second load would have begun.
    const played = async () => { b.log.sets.length = 0; return until(() => b.log.sets.length > 0, 3000); };
    b.speed.setSpeed(1.5, { immediate: true });
    t(`to 1.5x, ${name}: precondition: the reloaded video has played`, await played() && b.log.reloads === 1, String(b.log.reloads));
    t(`to 1.5x, ${name}: loaded once, at ${level}`, streams.join() === level, streams.join());
    // As a limit raised at 1.5x loads it (Best quality).
    streams.length = 0;
    b.speed.reloadInPlace(level);
    t(`loaded again at 1.5x, ${name}: precondition: it has played`, await played() && b.log.reloads === 2, String(b.log.reloads));
    t(`loaded again at 1.5x, ${name}: once too, at ${level}`, streams.join() === level, streams.join());
    b.win.close();
  }
  // The player reports a state while the range call still runs, its record
  // written: that record is the app's own at once, or it reads as the viewer's
  // pick, and a change of Best quality does nothing (seen on a TV, 2026-12-23).
  // A pick of the viewer's before the call stays theirs.
  for (const pick of [false, true]) {
    const n = (text) => `a state event during the range call, ${pick ? 'a 480p pick' : 'no pick'}: ${text}`;
    const { win, p, log, speed, emit, setQuality, pump } = boot(0, { force: 'up1080' });
    t(n('precondition: Up to 1080p set first'), await until(() => { pump(); return log.ranges.join() === 'hd1080'; }, 2000), log.ranges.join());
    pump();
    speed.setSpeed(1.5, { immediate: true });
    t(n('precondition: Max chosen at 1.5x'), setting(win, 'forceQuality').stepTo('Max', -1) === 'Max');
    await sleep(900);
    if (pick) {
      pressKey(win);
      await sleep(20);
      writeQuality(win, 480, 1080);
      setQuality('large');
    }
    // The key that changes the speed.
    await sleep(20);
    pressKey(win);
    await sleep(20);
    const setRange = p.setPlaybackQualityRange;
    let during = 0;
    p.setPlaybackQualityRange = function (level) { setRange.call(this, level); during++; emit(3); };
    log.ranges.length = 0;
    speed.setSpeed(1, { immediate: true });
    const back = pick ? 'large' : 'hd2160';
    t(n('precondition: back at 1x the range is asked, the event inside it'), during > 0 && log.ranges[0] === back, during + ' ' + log.ranges.join());
    t(n(pick ? 'the pick is still known' : 'the record is no pick'), speed.viewerPick() === (pick ? 'large' : null), String(speed.viewerPick()));
    log.ranges.length = 0;
    t(n('precondition: Up to 720p chosen'), setting(win, 'forceQuality').stepTo('Up to 720p', 1) === 'Up to 720p');
    await sleep(800);
    t(n(pick ? 'the pick stays' : 'Up to 720p applies'), log.ranges.join() === (pick ? '' : 'hd720'), log.ranges.join());
    win.close();
  }
});
