/**
 * Quick speed change in the built bundle (changeQuickly in src/playback-speed.js): when the speed
 * changes with no reload, what happens to a key pressed meanwhile, and when the video is loaded
 * again after all. YouTube's player is a stand-in that loads pieces into a stand-in for the TV's
 * MediaSource (fake-mse.cjs); the change itself is in speed-quick-test.cjs.
 *
 * Usage: node bench/speed-quick-player-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, readBundle, bootPage, failingXHR, wait, stepTime, flavorFromArgs, UA, setting } = require('./harness.cjs');
const { createTv, play, round, FORMATS } = require('./fake-mse.cjs');

const bundle = readBundle();
const { modern } = flavorFromArgs();
const { t, run } = createReporter();
const same = (name, got, want) => t(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
stepTime();

const LEVELS = ['hd2160', 'hd1080', 'hd720', 'auto'];

/** A watch page whose video plays at 1x, 7 s in. */
async function boot({ config = {}, levels = LEVELS.slice(1), quality = 'hd1080', live = false, userAgent, video = 'avc' } = {}) {
  let tv;
  const { win, errors, evaluate } = bootPage({
    code: bundle,
    bodyClass: 'WEB_PAGE_TYPE_WATCH',
    inner: '<div id="ytlr-player__player-container-player"><video></video></div>',
    url: 'https://www.youtube.com/tv#/watch?v=abcdefghijk',
    consoleErrors: false,
    xhr: failingXHR(),
    raf: 'manual',
    config: { enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false, thumbnailQuality: 'off', enableAutoLogin: false, quickSpeedChange: true, ...config },
    fetch: () => Promise.reject(new Error('offline')),
    setup(w) { tv = createTv({ EventTarget: w.EventTarget, Event: w.Event, oldDuration: true }); },
    evaluate: false,
    userAgent
  });
  const el = win.document.querySelector('video');
  // The page's own <video>, playing from the stand-in's MediaSource.
  for (const prop of ['_ms', 'src', 'currentTime', 'ended', 'playbackRate', 'duration', 'buffered', 'seekable']) {
    const desc = Object.getOwnPropertyDescriptor(tv.win.HTMLMediaElement.prototype, prop);
    Object.defineProperty(win.HTMLMediaElement.prototype, prop, { ...desc, configurable: true });
  }
  const own = (name, value) => Object.defineProperty(el, name, { configurable: true, writable: true, value });
  Object.entries({ _src: '', _time: 0, _rate: 1, jumps: [], paused: false, error: null, readyState: 4 }).forEach(([k, v]) => { own(k, v); });
  win.MediaSource = tv.win.MediaSource;
  Object.assign(win.URL, tv.win.URL);
  tv.win = win;
  // Decodes at once, to silence.
  win.AudioDecoder = class {
    static isConfigSupported() { return Promise.resolve({ supported: true }); }
    constructor({ output }) { this.output = output; this.state = 'unconfigured'; this.decodeQueueSize = 0; }
    configure() { this.state = 'configured'; }
    decode({ timestamp }) {
      this.output({ timestamp, sampleRate: 48000, numberOfFrames: 960, numberOfChannels: 2, format: 'f32-planar', copyTo() { }, close() { } });
    }
    reset() { this.state = 'unconfigured'; }
    flush() { return Promise.resolve(); }
    close() { this.state = 'closed'; }
  };
  win.EncodedAudioChunk = class { constructor(init) { Object.assign(this, init); } };
  const gain = () => ({ gain: { value: 1, setValueAtTime() { }, linearRampToValueAtTime() { }, cancelScheduledValues() { } }, connect() { }, disconnect() { } });
  win.AudioContext = class {
    constructor() { this.begun = Date.now(); this.destination = {}; this.state = 'running'; this.sampleRate = 48000; }
    get currentTime() { return (Date.now() - this.begun) / 1000; }
    createGain() { return gain(); }
    createBuffer(channels, length) { return { length, duration: length / 48000, getChannelData: () => new Float32Array(length), copyToChannel() { } }; }
    createBufferSource() { return { connect() { }, disconnect() { }, start() { }, stop() { } }; }
    addEventListener() { }
    removeEventListener() { }
    resume() { return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
  };

  const p = win.document.getElementById('ytlr-player__player-container-player');
  const s = { win, tv, p, el, loads: [], ranges: [], rates: [], errors, warnings: [], yt: null, state: 1, quality };
  win.console.warn = (...args) => { s.warnings.push(args.map((a) => (a && a.message) || String(a)).join(' ')); };
  s.load = async (at) => {
    s.yt = play(tv, FORMATS[video], FORMATS.opus, el);
    s.stream = s.yt.ms;
    await s.yt.start();
    if (at) s.yt.seek(at);
    s.yt.seeks.length = 0;
  };
  let rate = 1;
  Object.assign(p, {
    videoId: 'abcdefghijk',
    getVideoData() { return { video_id: this.videoId, isLive: live }; },
    getCurrentTime: () => el.currentTime,
    getPlayerState: () => s.state,
    seekTo(at) { s.yt.seek(at); },
    getOption() { return {}; },
    setOption() { },
    loadVideoById(id, at) { s.loads.push(`${id}@${round(at)}`); s.state = 3; },
    setPlaybackQualityRange(a) { s.ranges.push(a); },
    getPlaybackQuality: () => s.quality,
    getAvailableQualityLevels: () => levels,
    setPlaybackRate(r) { s.rates.push(r); rate = r; },
    getPlaybackRate: () => rate
  });
  win._yttv = {};
  evaluate();
  s.speed = win.foxtendedSpeed;
  /** YouTube's player loads the video its loadVideoById asked for. */
  s.reloaded = async () => {
    await s.load(7);
    s.state = 1;
    el.dispatchEvent(new win.Event('playing'));
    await wait(300);
  };
  /** The video plays on for `ms`, with updates running. */
  s.goOn = async (ms) => {
    for (let gone = 0; gone < ms; gone += 100) {
      await wait(100);
      if (!el.paused && s.state === 1) el._time += 0.1;
      await tv.settle();
    }
  };
  s.set = (speed) => s.speed.setSpeed(speed, { immediate: true });
  await s.load();
  el._time = 7;
  el.dispatchEvent(new win.Event('playing'));
  await wait(1200);
  return s;
}

/** What a change in place leaves: no reload, this MediaSource, at this speed. */
const inPlace = (s, speed) => [s.loads, s.yt.ms === s.stream, round(60 / s.yt.ms._dur)].concat(speed ? [s.speed.getSpeed()] : []);

run(async () => {
  if (!modern) {
    const s = await boot();
    t('the speed is there (precondition)', !!s.speed);
    s.set(1.5);
    await s.tv.settle();
    same('on webOS 3 and 4 the setting changes nothing: the video is loaded again', s.loads, ['abcdefghijk@7']);
    s.win.close();
    return;
  }

  {
    const s = await boot();
    t('the speed is there', !!s.speed && s.speed.isSupported());
    s.set(1.5);
    same('no reload at a change', s.loads, []);
    await s.tv.settle();
    same('the video is at the new speed in the stream it plays', inPlace(s), [[], true, 1.5]);
    same('from its place', [s.yt.seeks, round(s.el.currentTime)], [[54, 7], 7]);
    same('at 1080p at most', s.ranges, ['hd1080']);
    same('YouTube\'s menu is told', s.rates, [1.5]);
    await s.goOn(5000);
    s.set(1.75);
    await s.tv.settle();
    await s.goOn(5000);
    same('the next change as well', inPlace(s), [[], true, 1.75]);
    s.set(1);
    await s.tv.settle();
    await s.goOn(5000);
    same('and back at 1x', inPlace(s), [[], true, 1]);
    same('with the quality let go', s.ranges, ['hd1080', 'auto']);
    same('no warning', [s.warnings.filter((w) => /PlaybackSpeed/.test(w)), s.errors], [[], []]);
    s.win.close();
  }
  {
    const s = await boot({ config: { quickSpeedChange: false } });
    s.set(1.5);
    await s.tv.settle();
    same('without the setting the video is loaded again (control)', s.loads, ['abcdefghijk@7']);
    s.win.close();
  }
  {
    const s = await boot({ levels: LEVELS, quality: 'hd2160' });
    s.set(1.5);
    await s.tv.settle();
    same('from 2160p to 1080p it takes a reload', [s.loads, Array.from(new Set(s.ranges))], [['abcdefghijk@7'], ['hd1080']]);
    s.quality = 'hd1080';
    await s.reloaded();
    await s.goOn(1000);
    s.set(1.75);
    await s.tv.settle();
    same('between two speeds at 1080p it does not', [s.loads.length, round(60 / s.yt.ms._dur)], [1, 1.75]);
    await s.goOn(3000);
    s.set(1);
    await s.tv.settle();
    same('back to 2160p it does', s.loads.length, 2);
    s.win.close();
  }
  {
    const s = await boot({ levels: LEVELS, quality: 'hd1080', config: { forceQuality: 'up1080' } });
    s.set(1.5);
    await s.tv.settle();
    await s.goOn(3000);
    s.set(1);
    await s.tv.settle();
    same('Force Max Quality up to 1080p: neither way', [s.loads, s.ranges.slice(-1)], [[], ['hd1080']]);
    s.win.close();
  }
  {
    // YouTube plays less than it could, as on a slow line.
    const s = await boot({ quality: 'hd720' });
    s.set(1.5);
    await s.tv.settle();
    same('below the best there is, the cap takes a reload', s.loads.length, 1);
    await s.reloaded();
    await s.goOn(1000);
    s.set(1.75);
    await s.tv.settle();
    same('where the cap is on already, none', [s.loads.length, round(60 / s.yt.ms._dur)], [1, 1.75]);
    s.win.close();
  }
  {
    const s = await boot({ levels: [], quality: 'hd1080' });
    s.set(1.5);
    await s.tv.settle();
    same('a player that lists no quality is loaded again', s.loads.length, 1);
    s.win.close();
  }

  // ---- Keys meanwhile ----
  {
    const s = await boot();
    s.set(1.5);
    await s.tv.settle(1);
    s.set(1.75);
    s.set(2);
    same('changes during a change wait for it', [s.loads, s.yt.seeks], [[], []]);
    await s.tv.settle();
    same('the speed set last is there after it', inPlace(s, true), [[], true, 2, 2]);
    s.set(1.5);
    await s.tv.settle(1);
    s.set(2);
    await s.tv.settle();
    same('set back to where it was as well', inPlace(s, true), [[], true, 2, 2]);
    s.win.close();
  }
  {
    const s = await boot();
    s.set(1.5);
    await s.tv.settle(1);
    s.speed.setSpeed(1.25);
    await s.tv.settle();
    same('a key that still waits for more presses waits on', inPlace(s), [[], true, 1.5]);
    await s.goOn(1000);
    same('and then changes the speed', inPlace(s), [[], true, 1.25]);
    s.win.close();
  }
  {
    const s = await boot();
    s.set(1.5);
    await s.tv.settle(1);
    s.el.dispatchEvent(new s.win.Event('playing'));
    await wait(1500);
    same('a video that starts during the change is not taken for one at 1x', s.loads, []);
    await s.tv.settle();
    same('the change goes on', inPlace(s), [[], true, 1.5]);
    s.win.close();
  }
  {
    const s = await boot();
    s.set(1.5);
    await s.tv.settle();
    await s.goOn(2000);
    setting(s.win, 'enablePlaybackSpeed').set(false);
    await s.tv.settle();
    await s.goOn(1500);
    same('the speed menu turned off: 1x in place', inPlace(s), [[], true, 1]);
    s.win.close();
  }

  // ---- When it takes a reload ----
  for (const [name, state] of [['not started', -1], ['cued', 5], ['at its end', 0]]) {
    const s = await boot();
    s.state = state;
    s.set(1.5);
    await s.tv.settle();
    same(`a video ${name} is loaded again`, s.loads.length, 1);
    s.win.close();
  }
  for (const [name, state] of [['paused', 2], ['that buffers', 3]]) {
    const s = await boot();
    s.state = state;
    s.el.paused = state === 2;
    s.set(1.5);
    await s.tv.settle();
    same(`a video ${name} is not`, inPlace(s), [[], true, 1.5]);
    s.win.close();
  }
  {
    const s = await boot({ levels: LEVELS, quality: 'hd2160' });
    s.set(1.5);
    await s.tv.settle();
    s.quality = 'hd1080';
    await s.load(7);
    s.set(1.75);
    await s.tv.settle();
    same('while a reload has not landed the next change is one too', s.loads.length, 2);
    s.win.close();
  }
  {
    const s = await boot({ live: true });
    s.set(1.5);
    await s.tv.settle();
    same('a live stream is left alone', [inPlace(s), s.yt.seeks], [[[], true, 1], []]);
    s.win.close();
  }

  // ---- When it goes wrong ----
  {
    const s = await boot();
    s.set(1.5);
    await wait(2900);
    same('a change may take 3 s', s.loads, []);
    await wait(200);
    same('one that takes longer is given up: loaded again', s.loads, ['abcdefghijk@7']);
    t('which is logged', s.warnings.some((w) => /it took too long/.test(w)), s.warnings.join('\n'));
    await s.tv.settle();
    same('and it does nothing after that', [s.loads.length, s.yt.seeks], [1, []]);
    await s.reloaded();
    await s.goOn(1000);
    s.set(1.75);
    await s.tv.settle();
    same('from then on every change is a reload', s.loads.length, 2);
    s.win.close();
  }
  {
    const s = await boot();
    s.yt.tvVideo.refuse = true;
    s.set(1.5);
    await s.tv.settle();
    same('data the TV refuses: loaded again, once', s.loads, ['abcdefghijk@7']);
    s.win.close();
  }
  {
    const s = await boot();
    s.set(1.5);
    await s.tv.settle();
    s.state = 3;
    await s.goOn(7900);
    same('a video that stands after a change has 8 s', s.loads, []);
    await s.goOn(200);
    same('then it is loaded again', s.loads, ['abcdefghijk@7']);
    s.win.close();
  }
  {
    const s = await boot();
    s.set(1.5);
    await s.tv.settle();
    s.state = 3;
    await s.goOn(4000);
    s.set(1.75);
    await s.tv.settle();
    await s.goOn(7000);
    same('another change starts that anew', s.loads, []);
    await s.goOn(1500);
    same('and it ends the same', s.loads.length, 1);
    s.win.close();
  }
  {
    const s = await boot();
    s.set(1.5);
    await s.tv.settle(2);
    // The next video, in the same <video>.
    s.p.videoId = 'bbbbbbbbbbb';
    await s.load();
    await s.tv.settle();
    await wait(4000);
    same('another video during the change: no reload', [s.loads, s.warnings.filter((w) => /PlaybackSpeed/.test(w))], [[], []]);
    same('it has the speed from its start', [s.yt.ms._sbs.length, round(60 / s.yt.ms._dur)], [1, 1.5]);
    s.el._time = 4;
    s.set(1.75);
    await s.tv.settle();
    same('and its speed can change', inPlace(s), [[], true, 1.75]);
    s.win.close();
  }
  {
    const s = await boot();
    s.set(1.5);
    await s.tv.settle();
    s.yt.tvAudio.refuse = true;
    s.yt.video.load(1);
    await s.tv.settle();
    same('silence that is refused later: loaded again', s.loads.length, 1);
    s.win.close();
  }

  // ---- The quality, and the next video ----
  for (const how of ['fails', 'fails at a key that waits', 'is cut short by the next video', 'is over in the next video']) {
    const s = await boot();
    s.set(1.5);
    await s.tv.settle(2);
    same(`a change that ${how}: the quality is limited with it (precondition)`, s.ranges, ['hd1080']);
    if (how === 'fails at a key that waits') s.speed.setSpeed(1);
    else s.set(1);
    if (how === 'is cut short by the next video') {
      s.p.videoId = 'bbbbbbbbbbb';
      await s.load();
    } else if (how === 'is over in the next video') {
      s.p.videoId = 'bbbbbbbbbbb';
      await s.tv.settle();
    } else {
      s.yt.tvVideo.refuse = true;
    }
    await s.tv.settle();
    await wait(4000);
    same('...and let go when 1x was pressed in it', [s.speed.getSpeed(), s.ranges.slice(1)], [1, ['auto']]);
    same('...with a reload only where it failed', s.loads.length, how.indexOf('fails') === 0 ? 1 : 0);
    s.win.close();
  }
  for (const audioOnlyStream of [true, false]) {
    const s = await boot({ config: { audioOnlyStream } });
    s.win.document.documentElement.classList.add('foxtended-audio-only');
    s.set(1.5);
    await s.tv.settle();
    await s.goOn(2000);
    same('with the picture hidden the speed changes in place (precondition)', inPlace(s), [[], true, 1.5]);
    s.set(1);
    await s.tv.settle();
    same(audioOnlyStream ? 'back at 1x the video is loaded again, as sound alone' : 'where only the picture is hidden it is not (control)', s.loads.length, audioOnlyStream ? 1 : 0);
    s.win.close();
  }
  for (const next of [false, true]) {
    const s = await boot();
    s.state = 2;
    s.el.paused = true;
    s.set(1.5);
    await s.tv.settle();
    await s.goOn(3000);
    same('a paused video at the new speed (precondition)', inPlace(s), [[], true, 1.5]);
    if (next) s.p.videoId = 'bbbbbbbbbbb';
    s.el.paused = false;
    s.state = 3;
    await s.goOn(9000);
    same(next ? 'the next video may take longer to begin' : 'this one may not take longer to go on (control)', s.loads.length, next ? 0 : 1);
    s.win.close();
  }
  {
    // YouTube's own menu: at 1x its player sets the rate of the <video> as well.
    const s = await boot();
    s.el.playbackRate = 1.5;
    s.set(1.5);
    await s.tv.settle();
    await s.goOn(2000);
    same('a speed from the menu of YouTube is not there twice', [inPlace(s), s.el._rate, s.el.playbackRate], [[[], true, 1.5], 1, 1.5]);
    s.win.close();
  }

  // ---- webOS 5 and 6 ----
  {
    const old = UA.webos23.replace('webOS.TV-2023', 'webOS.TV-2020');
    t('a webOS 5 user agent (precondition)', old !== UA.webos23, old);
    const s = await boot({ userAgent: old });
    s.set(1.5);
    await s.tv.settle();
    same('webOS 5 has it', inPlace(s), [[], true, 1.5]);
    s.win.close();
    for (const [name, userAgent, loads] of [['up to webOS 6 takes a reload, for a video in another format', old, 1], ['later does not', undefined, 0]]) {
      const av1 = await boot({ userAgent, video: 'av1' });
      av1.set(1.5);
      await av1.tv.settle();
      same(`AV1 above 1x on a TV ${name}`, av1.loads.length, loads);
      av1.win.close();
    }
  }
});
