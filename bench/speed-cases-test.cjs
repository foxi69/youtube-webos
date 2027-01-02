/**
 * Playback speed (src/playback-speed.js) in the built bundle, case by case: the
 * speed's steps and the one reload a burst of them makes, the notices, the
 * switch turned off mid-video, the stretched audio following the TV's volume,
 * the speed button and menu YouTube is made to show, YouTube's own rate changes
 * taken as the viewer's speed, the audio offer off 1x, and the 1080p cap on the
 * next video.
 *
 * Web Audio, WebCodecs and MSE are faked, and YouTube's player is a stand-in
 * that records its calls. The reload's subtitles and quality are in
 * speed-reload-state-test, the previews' speed in speed-preview-test, a TV
 * without WebCodecs in speed-legacy-install-test.
 *
 * Usage: node bench/speed-cases-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, readBundle, bootPage, failingXHR, trustedKey, wait, stepTime, flavorFromArgs, UA, setting } = require('./harness.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const bundle = readBundle();
const { modern } = flavorFromArgs();

// RELOAD_DELAY_MS in playback-speed.js, with room.
const AFTER_DELAY_MS = 800 + 150;
// NOTICE_SHOWN_MS there: the longest a key that names its speed waits for its notice.
const NOTICE_MS = 250;

const { t, run } = createReporter();
stepTime();
// One remote press, keydown then keyup of each code (a colour button sends
// two); returns whether the page kept the key from YouTube.
const press = async (win, ...codes) => {
  let held = false;
  for (const type of ['keydown', 'keyup']) {
    for (const keyCode of codes) {
      const e = trustedKey(win, keyCode, win.document.activeElement || win.document.body, type);
      held = held || e.defaultPrevented;
    }
  }
  await wait(450);
  return held;
};
// Every boot's jsdomErrors (a script error on the page), checked at the end.
const allErrors = [];

function boot(cfg = {}, { live = false, page = 'WEB_PAGE_TYPE_WATCH', userAgent } = {}) {
  const { win, errors, evaluate, frames } = bootPage({
    code: bundle,
    bodyClass: page,
    inner: '<div id="ytlr-player__player-container-player"><video></video></div>',
    url: 'https://www.youtube.com/tv#/watch?v=abcdefghijk',
    consoleErrors: false,
    onError: (text) => allErrors.push(text),
    xhr: failingXHR(),
    raf: 'manual',
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      thumbnailQuality: 'off', enableAutoLogin: false
    }, cfg),
    fetch: () => Promise.reject(new Error('offline')),
    evaluate: false,
    userAgent
  });
  // What the speed feature needs to install.
  win.AudioDecoder = class { };
  win.AudioContext = class {
    constructor() { this.currentTime = 0; this.destination = {}; this.state = 'running'; this.sampleRate = 48000; }
    createGain() { return { gain: { value: 1 }, connect() { } }; }
    close() { this.state = 'closed'; }
  };
  win.MediaSource = class { addSourceBuffer() { } };

  // YouTube's player, before the bundle: the speed binds its rate a second in.
  const p = win.document.getElementById('ytlr-player__player-container-player');
  const log = { loads: [], ranges: [], rates: [] };
  let quality = 'hd2160';
  Object.assign(p, {
    live,
    videoId: 'abcdefghijk',
    time: 42,
    rate: 1,
    getVideoData() { return { video_id: this.videoId, isLive: this.live }; },
    getCurrentTime() { return this.time; },
    getPlayerState: () => 1,
    seekTo() { },
    getOption() { return {}; },
    setOption() { },
    loadVideoById(id, at) { log.loads.push(id + '@' + at); },
    setPlaybackQualityRange(a) { log.ranges.push(a); quality = a === 'highres' || a === 'auto' ? 'hd2160' : a; },
    getPlaybackQuality: () => quality,
    getAvailableQualityLevels: () => ['hd2160', 'hd1080', 'hd720', 'auto'],
    setPlaybackRate(r) { log.rates.push(r); this.rate = r; },
    getPlaybackRate() { return this.rate; }
  });
  // YouTube's commands: the CC button sends its own alone; a line of the subtitle list is a list of
  // them, which YouTube resolves inside, not through the instance.
  const resolve = (command) => {
    if (command.commandExecutorCommand) command.commandExecutorCommand.commands.forEach(resolve);
    else if (command.selectSubtitlesTrackCommand) p.setOption('captions', 'track', command.selectSubtitlesTrackCommand.subtitlesTrackMetadata || {});
  };
  const resolver = { resolveCommand: resolve };
  win._yttv = { resolver: Object.assign(function Resolver() { }, { instance: resolver }) };
  evaluate();
  const toasts = () => Array.from(win.document.querySelectorAll('.foxtended-notification-container .message')).map((m) => m.textContent);
  const parse = (obj) => win.JSON.parse(win.JSON.stringify(obj));
  const toggle = (on) => setting(win, 'enablePlaybackSpeed').set(on);
  // OK on a line of YouTube's list of subtitles, or on its CC button.
  const pickSubtitles = (track, button = false) => {
    trustedKey(win, 13);
    const select = { selectSubtitlesTrackCommand: track ? { subtitlesTrackMetadata: track } : {} };
    resolver.resolveCommand(button ? select :
      { commandExecutorCommand: { commands: [select, { openClientOverlayAction: { type: 'CLIENT_OVERLAY_TYPE_CAPTIONS_LANGUAGE', updateAction: true } }] } });
  };
  return { win, p, log, errors, frames, speed: win.foxtendedSpeed, toasts, parse, toggle, pickSubtitles, quality: (q) => { quality = q; } };
}

run(async () => {
  // ---- The speed keys ----
  {
    const { win, speed, log, toasts, errors } = boot();
    t('the speed controller is installed', !!speed && speed.isSupported());
    speed.cycle();
    speed.cycle();
    t('a key press steps the speed at once, with a notice', speed.getSpeed() === 1.5 &&
      toasts().includes('Playback speed 1.25×') && toasts().includes('Playback speed 1.5×'), toasts().join(' | '));
    t('the video is not reloaded on every press', log.loads.length === 0, log.loads.join());
    await wait(AFTER_DELAY_MS);
    t('one reload for the burst, at the position it started from', log.loads.join() === 'abcdefghijk@42', log.loads.join());
    t('above 1x the reload is capped at 1080p', log.ranges[0] === 'hd1080', log.ranges.join());
    speed.cycle(); speed.cycle(); speed.cycle();
    t('cycling past 2x comes back to 1x', speed.getSpeed() === 1, String(speed.getSpeed()));
    await wait(AFTER_DELAY_MS);
    t('back at 1x a reload, with the quality range back to Auto',
      log.loads.length === 2 && log.ranges[log.ranges.length - 1] === 'auto', `${log.loads.join()} / ${log.ranges.join()}`);

    speed.step(1);
    speed.step(1);
    speed.step(-1);
    t('step: up twice and down once is 1.25x', speed.getSpeed() === 1.25, String(speed.getSpeed()));
    speed.reset();
    await wait(AFTER_DELAY_MS);
    t('back where the burst started: no reload', log.loads.length === 2, log.loads.join());
    for (let i = 0; i < 10; i++) speed.step(-1);
    t('step down stops at 0.25x', speed.getSpeed() === 0.25, String(speed.getSpeed()));
    for (let i = 0; i < 10; i++) speed.step(1);
    t('step up stops at 2x', speed.getSpeed() === 2, String(speed.getSpeed()));
    speed.setSpeed(3);
    t('a speed it cannot play is ignored', speed.getSpeed() === 2, String(speed.getSpeed()));
    await wait(AFTER_DELAY_MS);
    t('no jsdomError (keys)', errors.length === 0, errors[0]);
    win.close();
  }

  // ---- Switched off, a live stream, an error ----
  {
    const { win, speed, log, toasts } = boot({ enablePlaybackSpeed: false });
    speed.setSpeed(1.5);
    await wait(AFTER_DELAY_MS);
    t('switched off: a speed key only says so', toasts().includes('Playback speed is disabled in Foxtended settings') &&
      speed.getSpeed() === 1 && log.loads.length === 0, toasts().join(' | '));
    t('switched off: YouTube\'s speed menu is not offered', win.eval('({}).enableSpeedOptions') === false);
    win.close();
  }
  {
    const { win, speed, log, toggle } = boot();
    speed.setSpeed(1.5, { immediate: true });
    t('a speed set at once reloads at once', log.loads.length === 1, log.loads.join());
    toggle(false);
    t('switched off mid-video: back to 1x at once', log.loads.length === 2 && speed.getSpeed() === 1, log.loads.join());
    toggle(true);
    toggle(false);
    t('switched off at 1x: nothing to reload', log.loads.length === 2, log.loads.join());
    win.close();
  }
  {
    const { win, p, speed, log, toasts } = boot({}, { live: true });
    speed.setSpeed(1.5);
    t('a live stream: the speed is refused with a notice', toasts().includes('Playback speed is not available on a live stream') &&
      speed.getSpeed() === 1, toasts().join(' | '));
    // YouTube's own rate change on the live stream (its player API object).
    const api = win.eval('({})');
    const calls = [];
    api.setPlaybackRate = function (r) { calls.push(r); };
    api.setPlaybackRate(1.5);
    api.setPlaybackRate(1.03);
    t('YouTube\'s rate change to a speed plays 1x on a live stream; a catch-up rate passes', calls.join() === '1,1.03',
      calls.join());
    // Refused, not kept for later: the next video, not live, plays at 1x.
    p.live = false;
    p.videoId = 'notlive0001';
    await wait(AFTER_DELAY_MS);
    t('a speed refused on a live stream is not taken up by the next video', speed.getSpeed() === 1 && log.loads.length === 0,
      `${speed.getSpeed()} ${log.loads.join()}`);
    win.close();
  }
  {
    const { win, speed, log, toasts } = boot();
    speed.setSpeed(1.5, { immediate: true });
    speed.onError(new Error('decoder failed'));
    t('an engine error: a notice, and back to 1x', toasts().includes('Playback speed not available for this video') &&
      speed.getSpeed() === 1, toasts().join(' | '));
    await wait(AFTER_DELAY_MS);
    t('and the video reloaded at 1x', log.loads.length === 2, log.loads.join());
    speed.onError(new Error('again'));
    t('an error at 1x changes nothing', log.loads.length === 2 && toasts().filter((x) => /not available for this/.test(x)).length === 1);
    win.close();
  }
  {
    const { win, speed, log } = boot();
    speed.setSpeed(1.5, { immediate: true });
    speed.onError(new Error('decoder failed'));
    // Within the wait for the error's reload: the dead engine must not stay.
    speed.setSpeed(1.5);
    await wait(AFTER_DELAY_MS);
    t('the same speed picked again right after an engine error still reloads', log.loads.length === 2 && speed.getSpeed() === 1.5,
      `${speed.getSpeed()} ${log.loads.join()}`);
    win.close();
  }
  {
    // The next video starts at 1x within the wait, and then the speed is picked
    // again: the reload is still done, on that video.
    const { win, p, speed, log } = boot();
    speed.setSpeed(1.5, { immediate: true });
    speed.onError(new Error('decoder failed'));
    p.videoId = 'nextvideo01';
    p.time = 0;
    speed.setSpeed(1.5);
    await wait(AFTER_DELAY_MS);
    t('an engine error\'s reload, the next video started meanwhile at 1x, reloads that one at the speed picked, from its own start',
      log.loads.join() === 'abcdefghijk@42,nextvideo01@0' && speed.getSpeed() === 1.5, `${speed.getSpeed()} ${log.loads.join()}`);
    win.close();
  }
  {
    const { win, p, speed, log } = boot();
    speed.setSpeed(1.5, { immediate: true });
    // The next video is a live stream: it plays at 1x, the speed is only remembered.
    p.live = true;
    p.videoId = 'live0000001';
    speed.reset();
    await wait(AFTER_DELAY_MS);
    t('a live stream is not reloaded for going back to 1x', log.loads.length === 1, log.loads.join());
    win.close();
  }

  // ---- The next video opened within the wait ----
  {
    // Next (or autoplay) after a speed key: the video opens at that speed, not loaded again.
    const { win, p, speed, log } = boot();
    const next = () => { p.videoId = 'nextvideo01'; p.time = 0; };
    speed.step(1);
    await wait(300);
    next();
    await wait(AFTER_DELAY_MS);
    t('a speed key, then the next video: not loaded again', log.loads.length === 0 && speed.getSpeed() === 1.25, log.loads.join());
    p.time = 3;
    speed.step(1);
    await wait(AFTER_DELAY_MS);
    t('control, a key on that video: loaded again', log.loads.join() === 'nextvideo01@3' && speed.getSpeed() === 1.5, log.loads.join());
    win.close();
  }
  for (const [name, dir, speedThen, loads] of [
    ['no further key: it stays as it is', 0, 1.25, ''],
    ['faster again: loaded again', 1, 1.5, 'nextvideo01@0.6'],
    ['back at 1x: loaded again', -1, 1, 'nextvideo01@0.6']
  ]) {
    // The next video's sound was made between the two keys, at 1.25x (createAudioSink, as its MediaSource asks for it).
    const { win, p, speed, log } = boot();
    speed.step(1);
    await wait(300);
    p.videoId = 'nextvideo01';
    p.time = 0.6;
    speed.createAudioSink({ speed: speed.getSpeed(), element: win.document.querySelector('video') });
    const engine = speed.activeEngine();
    if (dir) speed.step(dir);
    await wait(AFTER_DELAY_MS);
    t('a speed key, the next video made at 1.25x, ' + name, log.loads.join() === loads && speed.getSpeed() === speedThen &&
      (speed.activeEngine() === engine && engine.ctx.state === 'running') === !dir, `${speed.getSpeed()} ${log.loads.join()} ${engine.ctx.state}`);
    win.close();
  }
  for (const playing of [true, false]) {
    // A Short loaded ahead was made before the key, at 1x: it still needs the speed.
    const name = `a speed key, then a video made before it at 1x, ${playing ? 'playing' : 'not playing yet'} as the wait ends: `;
    const { win, p, speed, log } = boot();
    const video = win.document.querySelector('video');
    let plays = playing;
    Object.defineProperties(video, { paused: { get: () => !plays }, readyState: { get: () => (plays ? 4 : 1) } });
    speed.step(1);
    await wait(300);
    p.videoId = 'nextvideo01';
    p.time = 0.5;
    await wait(AFTER_DELAY_MS);
    t(name + (playing ? 'loaded again, at its own time' : 'left alone'), log.loads.join() === (playing ? 'nextvideo01@0.5' : ''), log.loads.join());
    plays = true;
    video.dispatchEvent(new win.Event('playing'));
    t(name + 'loaded once', log.loads.join() === 'nextvideo01@0.5', log.loads.join());
    win.close();
  }
  for (const [force, dir, speedThen, ranges, what] of [
    ['off', -1, 1, 'auto', 'the cap taken back'],
    ['off', 1, 1.5, '', 'the cap stays'],
    ['max', -1, 1, '', 'no range set here']
  ]) {
    // Back to 1x and on to the next video: YouTube's own record of the quality still says 1080p, the
    // cap of the speed left. Best quality sets its level on each video itself.
    const { win, p, speed, log } = boot({ forceQuality: force });
    speed.setSpeed(1.25, { immediate: true });
    speed.step(dir);
    await wait(300);
    log.ranges.length = 0;
    p.videoId = 'nextvideo01';
    p.time = 0;
    await wait(AFTER_DELAY_MS);
    t(`from 1.25x to ${speedThen}x, then the next video (Best quality ${force}): not loaded again, ${what}`,
      log.loads.length === 1 && speed.getSpeed() === speedThen && log.ranges.join() === ranges, `${log.loads.join()} ${log.ranges.join()}`);
    win.close();
  }
  for (const [name, from, keys, made, loads] of [
    ['1.25x, up, made at 1.5x, down', 1.25, [1, -1], true, 'abcdefghijk@42'],
    ['1x, up, made at 1.25x, down', 1, [1, -1], true, 'abcdefghijk@42'],
    ['control, 1.25x, up, down, nothing made between', 1.25, [1, -1], false, '']
  ]) {
    // The video was still loading at the first key, so its sound is made at that key's speed: back at the
    // speed the keys began at, that is the wrong one.
    const { win, speed, log } = boot();
    const element = win.document.querySelector('video');
    const make = () => speed.createAudioSink({ speed: speed.getSpeed(), element });
    if (from !== 1) {
      speed.setSpeed(from, { immediate: true });
      make();
    }
    log.loads.length = 0;
    speed.step(keys[0]);
    await wait(300);
    if (made) make();
    const engine = speed.activeEngine();
    speed.step(keys[1]);
    await wait(AFTER_DELAY_MS);
    t(`${name}: ${loads ? 'loaded again' : 'left as it is'}`, log.loads.join() === loads && speed.getSpeed() === from &&
      engine.ctx.state === (loads ? 'closed' : 'running'), `${speed.getSpeed()} ${log.loads.join()} ${engine.ctx.state}`);
    win.close();
  }
  for (const playing of [true, false]) {
    // The same, made at 1x between the keys: no engine tells of it.
    const { win, speed, log } = boot();
    const video = win.document.querySelector('video');
    let plays = playing;
    Object.defineProperties(video, { paused: { get: () => !plays }, readyState: { get: () => (plays ? 4 : 1) } });
    speed.setSpeed(1.25, { immediate: true });
    log.loads.length = 0;
    speed.step(-1);
    await wait(300);
    speed.releaseAudioSink();
    speed.step(1);
    await wait(AFTER_DELAY_MS);
    const name = `1.25x, down, made at 1x, up, ${playing ? 'playing' : 'not playing yet'} as the wait ends: `;
    t(name + (playing ? 'loaded again' : 'left alone'), log.loads.join() === (playing ? 'abcdefghijk@42' : ''), log.loads.join());
    plays = true;
    video.dispatchEvent(new win.Event('playing'));
    t(name + 'loaded once', log.loads.join() === 'abcdefghijk@42' && speed.getSpeed() === 1.25, log.loads.join());
    win.close();
  }
  {
    // A player that names no video (between two of them) at the key press, or at the end.
    const { win, p, speed, log } = boot();
    const names = p.getVideoData;
    p.getVideoData = () => { throw new Error('between two videos'); };
    speed.step(1);
    p.getVideoData = names;
    await wait(AFTER_DELAY_MS);
    t('a video not named at the key press: loaded again as before', log.loads.join() === 'abcdefghijk@42', log.loads.join());
    speed.step(1);
    p.getVideoData = () => { throw new Error('between two videos'); };
    await wait(AFTER_DELAY_MS);
    t('none named at the end: nothing to load', log.loads.length === 1, log.loads.join());
    win.close();
  }

  // ---- The remote's keys mapped to the speed ----
  {
    const { win, speed, toasts } = boot({ shortcut_key_1: 'speed_up', shortcut_key_2: 'speed_down', shortcut_key_3: 'speed_reset' });
    await wait(600);
    await press(win, 49);
    await press(win, 49);
    t('Playback Speed + twice: 1.5x', speed.getSpeed() === 1.5, `${speed.getSpeed()} ${toasts().join(' | ')}`);
    await press(win, 50);
    t('Playback Speed -: 1.25x', speed.getSpeed() === 1.25, String(speed.getSpeed()));
    await press(win, 51);
    t('Playback Speed Reset: 1x', speed.getSpeed() === 1, String(speed.getSpeed()));
    speed.setSpeed(2, { immediate: true });
    await press(win, 49);
    t('Playback Speed + at 2x: stays 2x', speed.getSpeed() === 2, String(speed.getSpeed()));
    speed.setSpeed(0.25, { immediate: true });
    await press(win, 50);
    t('Playback Speed - at 0.25x: stays 0.25x', speed.getSpeed() === 0.25, String(speed.getSpeed()));
    win.close();
  }
  {
    // Two taps that a busy page reads together: two steps, both ways.
    const { win, speed } = boot({ shortcut_key_1: 'speed_up', shortcut_key_2: 'speed_down' });
    await wait(600);
    press(win, 49);
    await press(win, 49);
    t('Playback Speed +, two taps read together: 1.5x', speed.getSpeed() === 1.5, String(speed.getSpeed()));
    press(win, 50);
    await press(win, 50);
    t('Playback Speed -, two taps read together: back to 1x', speed.getSpeed() === 1, String(speed.getSpeed()));
    win.close();
  }
  {
    // Fixed speed keys: to that speed, pressed again at it back to 1x.
    const { win, speed } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_2: 'speed_2' });
    await wait(600);
    await press(win, 49);
    t('Playback Speed 1.5x: 1.5x', speed.getSpeed() === 1.5, String(speed.getSpeed()));
    await press(win, 50);
    t('Playback Speed 2x at 1.5x: 2x', speed.getSpeed() === 2, String(speed.getSpeed()));
    await press(win, 50);
    t('Playback Speed 2x again: back to 1x', speed.getSpeed() === 1, String(speed.getSpeed()));
    win.close();
  }
  // A key that names its speed goes at once, as soon as its notice is on the screen: letting the
  // old playback go holds the page for a while. One of up and down waits for the next press.
  for (const [action, name, from, to] of [
    ['speed_1_5', 'Speed 1.5x', 1, 1.5],
    ['speed_toggle', 'Speed 1x or last', 1, 1.5],
    ['speed_toggle', 'Speed 1x or last', 1.5, 1],
    ['speed_reset', 'Speed back to 1x', 1.5, 1]
  ]) {
    const { win, speed, log, frames } = boot({ shortcut_key_1: action });
    await wait(600);
    if (from !== 1) speed.setSpeed(from, { immediate: true });
    log.loads.length = 0;
    frames.pump(); frames.pump();
    const shown = () => Array.from(win.document.querySelectorAll('.message:not(.message-hidden)'))
      .some((m) => m.textContent === `Playback speed ${to}×`);
    trustedKey(win, 49);
    const before = [shown(), log.loads.length];
    frames.pump();
    await wait(5);
    const oneFrame = [shown(), log.loads.length];
    frames.pump();
    const twoFrames = [shown(), log.loads.length];
    await wait(1);
    t(`${name}, ${from}x to ${to}x: loaded again right after the frame that shows its notice`,
      before.join() === 'false,0' && oneFrame.join() === 'false,0' && twoFrames.join() === 'true,0' && log.loads.join() === 'abcdefghijk@42' && speed.getSpeed() === to,
      `${[before, oneFrame, twoFrames].join(' | ')} | ${log.loads.join()} ${speed.getSpeed()}`);
    await wait(AFTER_DELAY_MS);
    t(`${name}, ${from}x to ${to}x: once`, log.loads.length === 1, log.loads.join());
    win.close();
  }
  {
    // The page draws no frame (hidden behind the TV's own menu): not left waiting for one.
    const { win, log, frames } = boot({ shortcut_key_1: 'speed_1_5' });
    await wait(600);
    trustedKey(win, 49);
    await wait(NOTICE_MS - 1);
    const early = log.loads.length;
    await wait(1);
    t(`Speed 1.5x with no frame drawn: loaded again after ${NOTICE_MS} ms`, early === 0 && log.loads.length === 1, `${early} ${log.loads.join()}`);
    frames.pump(); frames.pump();
    await wait(AFTER_DELAY_MS);
    t('and not again when the frames come', log.loads.length === 1, log.loads.join());
    win.close();
  }
  {
    const { win, speed, log, frames } = boot({ shortcut_key_1: 'speed_up', shortcut_key_2: 'speed_down', shortcut_key_3: 'speed_1_5' });
    const drawn = async (ms) => { for (let i = 0; i < 3; i++) { frames.pump(); await wait(1); } await wait(ms - 3); };
    await wait(600);
    trustedKey(win, 49);
    await drawn(799);
    const early = log.loads.length;
    await wait(1);
    t('Speed up waits 0.8 s for the next press, its notice drawn or not', early === 0 && log.loads.length === 1, `${early} ${log.loads.join()}`);
    trustedKey(win, 50);
    await drawn(799);
    t('Speed down as well', log.loads.length === 1, log.loads.join());
    await wait(1);
    t('and goes then', log.loads.length === 2 && speed.getSpeed() === 1, `${log.loads.join()} ${speed.getSpeed()}`);
    // The reload waiting from up is this key's then.
    trustedKey(win, 49);
    await drawn(300);
    trustedKey(win, 51);
    await drawn(5);
    t('Speed up, then Speed 1.5x: one reload for both, without the wait', log.loads.length === 3 && speed.getSpeed() === 1.5, `${log.loads.join()} ${speed.getSpeed()}`);
    await wait(AFTER_DELAY_MS);
    t('and none after it', log.loads.length === 3, log.loads.join());
    win.close();
  }
  {
    // The frames Speed 1.5x asked for come after the next key, which waits for one more.
    const { win, speed, log, frames } = boot({ shortcut_key_1: 'speed_up', shortcut_key_3: 'speed_1_5' });
    await wait(600);
    trustedKey(win, 51);
    trustedKey(win, 49);
    frames.pump(); frames.pump();
    await wait(790);
    const early = log.loads.length;
    await wait(AFTER_DELAY_MS);
    t('Speed 1.5x, then Speed up before a frame: one reload, after the wait', early === 0 && log.loads.length === 1 && speed.getSpeed() === 1.75, `${early} ${log.loads.join()} ${speed.getSpeed()}`);
    win.close();
  }
  for (const [gap, loads] of [[300, 'abcdefghijk@42,abcdefghijk@42'], [0, 'abcdefghijk@42']]) {
    // Two of them after each other: the last one holds. The player says 0 until the reloaded
    // video is there, so the second goes on from where the first was to.
    const { win, p, speed, log, frames } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_2: 'speed_2' });
    const load = p.loadVideoById;
    p.loadVideoById = function (...args) { load.apply(this, args); this.time = 0; };
    p.getPlayerState = function () { return this.time ? 1 : 3; };
    await wait(600);
    for (const code of [49, 50]) {
      trustedKey(win, code);
      if (!gap) continue;
      frames.pump(); frames.pump();
      await wait(gap);
    }
    frames.pump(); frames.pump();
    await wait(AFTER_DELAY_MS);
    t(`Speed 1.5x and Speed 2x ${gap ? gap + ' ms apart: two reloads' : 'before a frame: one reload'}, at 2x, from where it was`,
      log.loads.join() === loads && speed.getSpeed() === 2, `${speed.getSpeed()} ${log.loads.join()}`);
    win.close();
  }
  {
    // Moved on by the viewer while the first one still loads: the ones after it go on from there.
    const { win, p, speed, log } = boot();
    const load = p.loadVideoById;
    p.loadVideoById = function (...args) { load.apply(this, args); this.time = 0; };
    p.getPlayerState = () => 3;
    speed.setSpeed(1.5, { immediate: true });
    p.time = 100;
    speed.setSpeed(2, { immediate: true });
    speed.setSpeed(1.25, { immediate: true });
    t('three reloads before any has loaded, a seek after the first: the last from where that went',
      log.loads.join() === 'abcdefghijk@42,abcdefghijk@100,abcdefghijk@100', log.loads.join());
    win.close();
  }
  // What else happens between two loads.
  const plays = ({ win, p }) => { p.getPlayerState = () => 1; p.querySelector('video').dispatchEvent(new win.Event('playing')); };
  const meanwhile = {
    'it plays': plays,
    'the viewer goes back to its start': () => {},
    'it plays, and the viewer goes back to its start': plays,
    'left before it plays, and opened again later': () => wait(25000),
    'the next video is opened': ({ p }) => { p.videoId = 'lmnopqrstuv'; },
    // It names the place that load asked for, not the one the viewer went on to since.
    'right after the answer': ({ p }) => { p.time = 42; },
    'a higher Best quality': ({ speed }) => speed.reloadInPlace('hd1080')
  };
  for (const [steps, loads] of [[[55, 49], '@42,@42'], [[55, 55], '@42,@42'], [[49, 49], '@42,@42'], [[55, 49, 50], '@42,@42,@42'], [[55, 'a higher Best quality'], '@42,@42'],
    [[55, 'it plays, and the viewer goes back to its start', 49], '@42,@0'], [[55, 'left before it plays, and opened again later', 49], '@42,@0'],
    // Back at 1x the sound alone comes in a load again.
    [[55, 49, 49, 56, 55], '@42,@42,@42,@47'], [[55, 49, 49, 56, 'right after the answer', 55], '@42,@42,@42,@47'],
    [[55, 'the next video is opened', 49], '@42,lmnopqrstuv@0'], [[49, 'it plays', 56, 'the viewer goes back to its start', 50], '@42,@0']]) {
    // YouTube's player says 0 until it has the answer to a load: the next load must not start the video over.
    const env = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_2: 'speed_2', shortcut_key_7: 'audio_only', shortcut_key_8: 'seek_15_fwd', audioOnlyStream: true });
    const { win, p, log, frames } = env;
    const load = p.loadVideoById;
    p.loadVideoById = function (...args) { load.apply(this, args); this.time = 0; };
    p.getPlayerState = () => 3;
    await wait(600);
    for (const step of steps) {
      if (meanwhile[step]) await meanwhile[step](env);
      else {
        trustedKey(win, step);
        trustedKey(win, step, win.document.body, 'keyup');
      }
      frames.pump(); frames.pump();
      if (step !== 'right after the answer') await wait(300);
    }
    await wait(AFTER_DELAY_MS);
    const names = { 49: 'Speed 1.5x or back', 50: 'Speed 2x', 55: 'Sound only', 56: 'Fast forward' };
    t(`${steps.map((step) => names[step] || step).join(', ')}, 0.3 s apart: loaded at ${loads}`, log.loads.join().replace(/abcdefghijk/g, '') === loads, log.loads.join());
    win.close();
  }
  for (const [name, opens, loads, again] of [
    ['the answer 0.3 s after the key', 300, '@0,@60.8', false], ['a slow one', 2000, '@0,@0', false], ['a slow one, and another speed', 2000, '@0,@0,@60', true]
  ]) {
    // A video opened where the viewer left it: the player says 0 for it as well until the answer is there.
    const { win, p, log, frames } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_2: 'speed_2' });
    let state = 3;
    p.getPlayerState = () => state;
    const seeks = [];
    p.seekTo = (to) => { seeks.push(to); };
    p.loadVideoById('abcdefghijk', 0);
    p.time = 0;
    await wait(600);
    trustedKey(win, 49);
    trustedKey(win, 49, win.document.body, 'keyup');
    frames.pump(); frames.pump();
    await wait(opens);
    t(`a half-watched video still opening, ${name}: precondition: the speed is set`, win.foxtendedSpeed.getSpeed() === 1.5);
    p.time = 60;
    if (again) {
      trustedKey(win, 50);
      trustedKey(win, 50, win.document.body, 'keyup');
      frames.pump(); frames.pump();
      await wait(300);
    }
    state = 1;
    await wait(300);
    p.time = 60.8;
    await wait(AFTER_DELAY_MS);
    // Loaded again from 0, YouTube goes on where the viewer left it: that stays.
    t('...it goes on where the viewer left it', log.loads.join().replace(/abcdefghijk/g, '') === loads && seeks.length === 0,
      `${log.loads.join()} ${seeks.join()}`);
    win.close();
  }
  for (const over of [false, true]) {
    // Loaded again for another speed, the video is put where it was once it plays: at 0:00 after Start the video over.
    const { win, p, log, frames } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_2: 'start_over' });
    let state = 3;
    p.getPlayerState = () => state;
    const seeks = [];
    p.seekTo = (to) => { seeks.push(to); };
    p.playVideo = () => {};
    const load = p.loadVideoById;
    p.loadVideoById = function (...args) { load.apply(this, args); this.time = 0; };
    await wait(600);
    trustedKey(win, 49);
    trustedKey(win, 49, win.document.body, 'keyup');
    frames.pump(); frames.pump();
    await wait(300);
    if (over) trustedKey(win, 50);
    state = 1;
    p.time = 1;
    await wait(AFTER_DELAY_MS);
    t(over ? '...and Start the video over while it loads: it stays at the start' : 'Speed 1.5x, loaded again from its start: back to where it was',
      log.loads.join() === 'abcdefghijk@42' && seeks.join() === (over ? '0' : '42'), `${log.loads.join()} ${seeks.join()}`);
    win.close();
  }
  // The subtitles over a load. YouTube takes its subtitle module away with the old video (no track to read then) and puts on
  // what it likes once the new one plays: a load of the app's in between, or right after, has no "off" to bring back.
  const SUBS = {
    hu: { languageCode: 'hu', vss_id: 't.en.hu' }, en: { languageCode: 'en', vss_id: '.en' }, de: { languageCode: 'de', vss_id: '.de' }, off: {}, 'no module': undefined
  };
  for (const [name, { from = 'hu', opens = false, first = false, keys, puts = 'en' }, want] of [
    ['Sound only, then Speed 1.5x while it still loads', { keys: [55, 49] }, 'hu'],
    ['Speed 1.5x, played for a second, then Speed 2x', { keys: [49, 'plays', 50] }, 'hu'],
    ['Speed 1.5x, played for a second without the module, then Speed 2x', { keys: [49, 'plays', 50], puts: 'no module' }, 'hu'],
    ['subtitles off, Sound only, then Speed 1.5x while it still loads', { from: 'off', keys: [55, 49] }, 'off'],
    ['a video still opening, Speed 1.5x', { opens: true, keys: [49] }, 'en'],
    ['a video still opening, Sound only', { opens: true, keys: [55] }, 'en'],
    ['a video opened a second ago, YouTube has not put them on yet, Speed 1.5x', { opens: true, puts: 'off', keys: ['plays', 49] }, 'en'],
    ['a video opened a second ago, YouTube has put them on, Speed 1.5x', { opens: true, puts: 'hu', keys: ['plays', 49] }, 'hu'],
    ['subtitles off for long, Speed 1.5x', { from: 'off', keys: [49] }, 'off'],
    ['a video opened three seconds ago, subtitles off, Speed 1.5x', { opens: true, puts: 'off', keys: ['plays', 'for two more', 49] }, 'off'],
    ['subtitles off, Speed 1.5x, turned on, another video, and back: still opening, Speed 2x', { from: 'off', keys: [49, 'plays', 'off and back', 50] }, 'en'],
    ["the app's first video, still opening, Speed 1.5x", { first: true, keys: [49] }, 'en'],
    ["the app's first video, still opening, Sound only", { first: true, keys: [55] }, 'en'],
    ["the app's first video, opened a second ago, YouTube has not put them on yet, Speed 1.5x", { first: true, puts: 'off', keys: ['plays', 49] }, 'en'],
    // Changed by hand: that stays, however soon the next speed follows.
    ["Speed 1.5x, played for a second, off in YouTube's menu, Speed 2x", { keys: [49, 'plays', 'menu: off', 50] }, 'off'],
    ["subtitles off, Speed 1.5x, played for a second, on in YouTube's menu, Speed 2x", { from: 'off', puts: 'off', keys: [49, 'plays', 'menu: hu', 50] }, 'hu'],
    ['Speed 1.5x, played for a second, off with the Subtitles button, Speed 2x', { keys: [49, 'plays', 'Subtitles', 50] }, 'off'],
    ["Speed 1.5x, played for a second, off with YouTube's CC button, Speed 2x", { keys: [49, 'plays', 'CC: off', 50] }, 'off'],
    ["Speed 1.5x, off in YouTube's menu before it plays, Speed 2x", { keys: [49, 'there', 'menu: off', 50] }, 'off'],
    ["Speed 1.5x, on in another language in YouTube's menu before it plays", { keys: [49, 'there', 'menu: de'] }, 'de'],
    ["Speed 1.5x, off in YouTube's menu before it plays, a higher Best quality", { keys: [49, 'there', 'menu: off', 'raise'] }, 'off'],
    ['a video opened a second ago, off with the Subtitles button, Speed 1.5x', { opens: true, puts: 'hu', keys: ['plays', 'Subtitles', 49] }, 'off'],
    ["on in YouTube's menu, then another video, still opening, Speed 1.5x", { from: 'off', keys: ['menu: hu', 'another', 49] }, 'en'],
    // Another button is no change of them.
    ['Speed 1.5x, played for a second without the module, Fast forward, Speed 2x', { keys: [49, 'plays', 'Fast forward', 50], puts: 'no module' }, 'hu'],
    ['Speed 1.5x, Fast forward before it plays', { keys: [49, 'Fast forward'] }, 'hu'],
    ['subtitles off, Speed 1.5x, Fast forward before it plays', { from: 'off', keys: [49, 'Fast forward'] }, 'off'],
    ['a higher Best quality, Fast forward before it plays', { keys: [49, 'plays', 'raise', 'Fast forward'] }, 'hu'],
    ['Sound only, Fast forward before it plays', { keys: [55, 'Fast forward'] }, 'hu'],
    ["off in YouTube's menu, then Sound only", { keys: ['menu: off', 55] }, 'off'],
    ["Sound only, played for a second, another language in YouTube's menu, Speed 1.5x", { keys: [55, 'plays', 'menu: de', 49, 'plays'] }, 'de'],
    ["Sound only, off in YouTube's menu before it plays", { keys: [55, 'there', 'menu: off'] }, 'off']
  ]) {
    const { win, p, log, frames, pickSubtitles } = boot({
      shortcut_key_1: 'speed_1_5', shortcut_key_2: 'speed_2', shortcut_key_7: 'audio_only', audioOnlyStream: true,
      shortcut_key_4: 'toggle_subs', shortcut_key_8: 'seek_15_fwd'
    });
    const video = p.querySelector('video');
    const load = p.loadVideoById;
    let state = 1;
    let track = SUBS[from];
    p.getPlayerState = () => state;
    p.getOption = (module, option) => (option === 'track' ? track : []);
    // What the app puts on since the last load.
    let put = [];
    const idOf = (value) => Object.keys(SUBS).find((id) => value && SUBS[id] && SUBS[id].vss_id === value.vss_id);
    p.setOption = (module, option, value) => { if (option === 'track' && track) { track = value; put.push(idOf(value)); } };
    p.loadVideoById = function (...args) {
      load.apply(this, args);
      this.time = 0;
      state = 3;
      track = undefined;
      put = [];
      win.setTimeout(() => video.dispatchEvent(new win.Event('emptied')), 0);
    };
    // YouTube puts on what it likes, unless the viewer has picked (its menu tells it).
    let picked = null;
    const plays = async (on) => {
      p.time = 42;
      state = 1;
      track = picked || SUBS[on];
      video.dispatchEvent(new win.Event('playing'));
      await wait(1000);
    };
    if (first) { state = 3; p.time = 0; track = undefined; } else video.dispatchEvent(new win.Event('playing'));
    await wait(3000);
    if (opens) { p.loadVideoById('lmnopqrstuv', 0); p.videoId = 'lmnopqrstuv'; await wait(300); }
    const before = log.loads.length;
    for (const key of keys) {
      if (key === 'plays') { await plays(puts); continue; }
      if (key === 'for two more') { await wait(2000); continue; }
      if (key === 'there') { track = SUBS.en; await wait(300); continue; }
      if (key === 'raise') { win.foxtendedSpeed.reloadInPlace('hd1080'); await wait(300); continue; }
      if (key === 'another') { p.loadVideoById('lmnopqrstuv', 0); p.videoId = 'lmnopqrstuv'; log.loads.length = before; await wait(300); continue; }
      if (/^(?:menu|CC)/.test(key)) { picked = SUBS[key.split(': ')[1]]; pickSubtitles(picked, key[0] === 'C'); await wait(300); continue; }
      if (key === 'Subtitles' || key === 'Fast forward') {
        const code = key === 'Subtitles' ? 52 : 56;
        trustedKey(win, code);
        trustedKey(win, code, win.document.body, 'keyup');
        await wait(300);
        continue;
      }
      if (key === 'off and back') {
        for (const id of ['lmnopqrstuv', 'abcdefghijk']) {
          p.loadVideoById(id, 0);
          p.videoId = id;
          await wait(300);
          if (id === 'lmnopqrstuv') await plays('en');
        }
        log.loads.length = before + 1;
        continue;
      }
      trustedKey(win, key);
      trustedKey(win, key, win.document.body, 'keyup');
      frames.pump(); frames.pump();
      await wait(300);
    }
    await wait(AFTER_DELAY_MS);
    t(`${name}: precondition: each key loads the video again`, log.loads.length - before === keys.filter((key) => key > 0 || key === 'raise').length, log.loads.join());
    // YouTube's own subtitles come on with the picture, and once more a second later. A new video's are not the ones picked before.
    if (!/^(?:menu|CC)/.test(keys[keys.length - 1])) picked = null;
    await plays('en');
    await wait(6000);
    t(`...the subtitles are ${want}${want === 'en' ? ", YouTube's own" : ' as before'}`, idOf(track) === want, String(idOf(track)));
    t('...and the app puts on no others meanwhile', put.every((id) => id === want), put.join());
    win.close();
  }
  // Until YouTube has the answer to a load its player says 0, then the place asked for.
  for (const [button, code, moved, seek, answered] of [
    ['Fast forward', 56, 'Skipped +5s · 0:47', 47, false], ['Rewind', 57, 'Skipped -5s · 0:37', 37, false],
    ['Fast forward', 56, 'Skipped +5s · 0:47', 47, true], ['Rewind', 57, 'Skipped -5s · 0:37', 37, true]
  ]) {
    // Pressed while the video loads again for the speed: it goes on from there, and so does the next load.
    const name = `${button}${answered ? ', YouTube has the answer,' : ''}`;
    const { win, p, log, frames, toasts } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_2: 'speed_2', shortcut_key_8: 'seek_15_fwd', shortcut_key_9: 'seek_15_back' });
    const seeks = [];
    // Told where to go once it has the answer, it starts there.
    p.seekTo = (to) => { seeks.push(to); p.time = to; };
    const load = p.loadVideoById;
    p.loadVideoById = function (...args) { load.apply(this, args); this.time = answered ? args[1] : 0; };
    let state = 3;
    p.getPlayerState = () => state;
    await wait(600);
    const pressed = async (key) => {
      trustedKey(win, key);
      trustedKey(win, key, win.document.body, 'keyup');
      frames.pump(); frames.pump();
      await wait(300);
    };
    await pressed(49);
    await pressed(code);
    t(`${name} while the video loads again for a speed: precondition: it says so`, log.loads.join() === 'abcdefghijk@42' && toasts().includes(moved),
      `${log.loads.join()} ${toasts().join(' | ')}`);
    await pressed(50);
    t(`${name} while the video loads again for a speed: another speed goes on from there`, log.loads[1] === 'abcdefghijk@' + seek, log.loads.join());
    await pressed(code);
    const then = 2 * seek - 42;
    const told = seeks.join();
    // Not told, it plays where the load was asked for.
    if (!answered) p.time = seek;
    state = 1;
    await wait(500);
    t(`...and once more: it goes there ${answered ? 'at once' : 'once it plays'}`, log.loads.length === 2 && told === (answered ? `${seek},${then}` : '') && seeks.join() === (answered ? told : String(then)),
      `${log.loads.join()} ${told} | ${seeks.join()}`);
    win.close();
  }
  for (const [name, start, live, said, to] of [
    ['12 s before the end', 588, false, '+5s 593,+7s 595,+7s 595', 595],
    ['from the last seconds', 596, false, '+5s 601,+10s 606,+15s 611', 611],
    ['a live stream', 588, true, '+5s 593,+10s 598,+15s 603', 603]
  ]) {
    // The <video> has no length while it loads: YouTube's player has.
    const { win, p, log, frames, toasts } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_8: 'seek_15_fwd' });
    p.time = start;
    const seeks = [];
    p.seekTo = (to) => { seeks.push(to); p.time = to; };
    p.getDuration = () => 600;
    p.getPlayerState = () => 3;
    await wait(600);
    const places = [];
    const presses = async (key) => {
      trustedKey(win, key);
      trustedKey(win, key, win.document.body, 'keyup');
      frames.pump(); frames.pump();
      await wait(300);
      if (key === 56) places.push((toasts().filter((text) => /^Skipped/.test(text)).pop() || '').replace(/^Skipped (\S+) · (\d+):(\d+)$/, (all, by, min, s) => by + ' ' + (min * 60 + +s)));
      else p.live = live;
    };
    for (const key of [49, 56, 56, 56]) await presses(key);
    t(`Fast forward three times while the video loads again for a speed, ${name}: ${to === 595 ? 'to 5 s before the end' : 'with no limit'}`,
      log.loads.join() === 'abcdefghijk@' + start && places.join() === said && seeks[seeks.length - 1] === to, `${log.loads.join()} | ${places.join()} | ${seeks.join()}`);
    await wait(1300);
    await presses(56);
    t('...a press after a while goes on from there, also past that place', places[3] === `+5s ${to + 5}` && seeks[seeks.length - 1] === to + 5, `${places.join()} | ${seeks.join()}`);
    win.close();
  }
  {
    // Noted by the check of the load, a jump leaves nothing to wait for: the run of presses is over 1.2 s after it.
    const { win, p, log, frames, toasts } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_8: 'seek_15_fwd' });
    const load = p.loadVideoById;
    p.loadVideoById = function (...args) { load.apply(this, args); this.time = 0; };
    p.getPlayerState = () => 3;
    const said = () => toasts().filter((text) => /^Skipped/.test(text)).pop();
    await wait(600);
    const messages = [];
    for (const [key, ms] of [[49, 300], [56, 300], [56, 1500], [56, 100]]) {
      trustedKey(win, key);
      trustedKey(win, key, win.document.body, 'keyup');
      frames.pump(); frames.pump();
      messages.push(said());
      await wait(ms);
    }
    t('Fast forward twice while the video loads again for a speed, and once more 1.5 s later: that one counts from zero',
      log.loads.join() === 'abcdefghijk@42' && messages.slice(1).join() === 'Skipped +5s · 0:47,Skipped +10s · 0:52,Skipped +5s · 0:57', messages.join());
    win.close();
  }
  {
    // The second of two quick presses is gathered for 200 ms: the video may play by then.
    const { win, p, log, frames } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_8: 'seek_15_fwd' });
    const video = win.document.querySelector('video');
    const seeks = [];
    let at = 0;
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => at, set: (to) => { at = to; seeks.push(`video ${to}`); } });
    p.seekTo = (to) => { at = to; seeks.push(`player ${to}`); };
    const load = p.loadVideoById;
    p.loadVideoById = function (...args) { load.apply(this, args); this.time = 0; };
    let state = 3;
    p.getPlayerState = () => state;
    const press = (key) => {
      trustedKey(win, key);
      trustedKey(win, key, win.document.body, 'keyup');
      frames.pump(); frames.pump();
    };
    await wait(600);
    press(49);
    await wait(300);
    press(56);
    await wait(120);
    press(56);
    await wait(50);
    t('Fast forward twice while the video loads again: precondition: nothing has moved yet', log.loads.join() === 'abcdefghijk@42' && seeks.length === 0, `${log.loads.join()} ${seeks.join()}`);
    at = p.time = 42;
    state = 1;
    await wait(600);
    t('...it plays right then: 10 s further, once', seeks.join() === 'player 52', seeks.join());
    win.close();
  }
  {
    // The second of two quick presses is gathered for 200 ms: the speed's load may come before.
    const { win, p, log, frames, toasts } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_8: 'seek_15_fwd' });
    const video = win.document.querySelector('video');
    const seeks = [];
    let source = 'blob:one';
    let state = 1;
    Object.defineProperties(video, {
      currentTime: { configurable: true, get: () => p.time, set: (to) => { p.time = to; seeks.push(`video ${to}`); } },
      currentSrc: { configurable: true, get: () => source }, readyState: { configurable: true, get: () => (state === 1 ? 4 : 0) }
    });
    p.seekTo = (to) => { p.time = to; seeks.push(`player ${to}`); };
    p.getPlayerState = () => state;
    const load = p.loadVideoById;
    p.loadVideoById = function (...args) { load.apply(this, args); this.time = 0; state = 3; source = 'blob:two'; };
    const press = (key) => {
      trustedKey(win, key);
      trustedKey(win, key, win.document.body, 'keyup');
      frames.pump(); frames.pump();
    };
    await wait(600);
    press(56);
    await wait(170);
    press(56);
    await wait(100);
    press(49);
    await wait(20);
    t('Fast forward twice, then a speed right away: precondition: loaded again before the second jump is made', log.loads.join() === 'abcdefghijk@47' && seeks.join() === 'video 47',
      `${log.loads.join()} ${seeks.join()}`);
    await wait(500);
    const shown = Array.from(win.document.querySelectorAll('.foxtended-notification-container .message:not(.message-hidden)'), (m) => m.textContent);
    t('...its message stays', shown.some((text) => /^Skipped \+10s/.test(text)), `${shown.join(' | ')} of ${toasts().join(' | ')}`);
    p.time = 47;
    state = 1;
    await wait(500);
    t('...it goes there once it plays', log.loads.length === 1 && seeks.join() === 'video 47,player 52', `${log.loads.join()} ${seeks.join()}`);
    win.close();
  }
  {
    // Paused while it loads again (the player says -1 until it has played): Play may come long after the 25 s in which the place is watched.
    const { win, p, log, frames } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_8: 'seek_15_fwd' });
    const seeks = [];
    p.seekTo = (to) => { p.time = to; seeks.push(to); };
    let state = 3;
    p.getPlayerState = () => state;
    const press = async (key) => {
      trustedKey(win, key);
      trustedKey(win, key, win.document.body, 'keyup');
      frames.pump(); frames.pump();
      await wait(300);
    };
    await wait(600);
    await press(49);
    state = -1;
    await wait(1000);
    t('paused while it loads again for a speed: precondition: loaded where it was, nothing moved', log.loads.join() === 'abcdefghijk@42' && seeks.length === 0, `${log.loads.join()} ${seeks.join()}`);
    await press(56);
    t('...Fast forward: the player is told at once', seeks.join() === '47' && p.time === 47, seeks.join());
    await wait(30000);
    state = 1;
    await wait(1000);
    t('...and Play half a minute later goes on from there', seeks.join() === '47' && p.time === 47 && log.loads.length === 1, `${log.loads.join()} ${seeks.join()}`);
    win.close();
  }
  for (const [name, keys, shows, time, loads] of [
    ['it starts at 27, and right then Speed 2x', [50], 'plays', 27, '@42,@42'], ['Fast forward, it starts at 27, and right then Speed 2x', [56, 50], 'plays', 27, '@42,@47'],
    ['it starts there, and right then Speed 2x', [50], 'plays', 42.1, '@42,@42.1'], ['its picture is there, at 27, and right then Speed 2x', [50], 'picture', 27, '@42,@42'],
    ["still loading, back to 0:27 on YouTube's seek bar, Speed 2x", [50], '', 27, '@42,@27']
  ]) {
    // webOS 25 starts a load up to 25 s early, and the video is moved back once it is seen playing, up to 250 ms later: the key comes in between.
    const { win, p, log, frames } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_2: 'speed_2', shortcut_key_8: 'seek_15_fwd' });
    const load = p.loadVideoById;
    let state = 1;
    p.loadVideoById = function (id, at) { load.call(this, id, at); this.time = at; state = 3; };
    p.getPlayerState = () => state;
    const press = (key) => {
      trustedKey(win, key);
      trustedKey(win, key, win.document.body, 'keyup');
      frames.pump(); frames.pump();
    };
    await wait(600);
    press(49);
    await wait(300);
    const last = keys.pop();
    for (const key of keys) press(key);
    p.time = time;
    const video = win.document.querySelector('video');
    Object.defineProperty(video, 'readyState', { configurable: true, get: () => (shows ? 4 : 0) });
    if (shows === 'plays') {
      state = 1;
      video.dispatchEvent(new win.Event('playing'));
    }
    press(last);
    await wait(100);
    t(`Speed 1.5x at 0:42, ${name}: loaded at ${loads}`, log.loads.join().replace(/abcdefghijk/g, '') === loads, log.loads.join());
    win.close();
  }
  for (const [name, soundOnly, place, loads, to] of [['a half-watched video still opening', false, 60, '@0', 65], ['a video Sound only loads again', true, 42, '@42,@42', 47]]) {
    // Fast forward waits for YouTube's answer, and before that comes another speed: its load takes the jump along where it has a place itself.
    const { win, p, log, frames, toasts } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_7: 'audio_only', shortcut_key_8: 'seek_15_fwd', audioOnlyStream: true });
    const video = win.document.querySelector('video');
    let [state, picture] = [1, true];
    const seeks = [];
    Object.defineProperties(video, {
      readyState: { configurable: true, get: () => (picture ? 4 : 0) },
      currentTime: { configurable: true, get: () => (picture ? p.time : 0), set: (at) => { p.time = at; seeks.push(`video ${at}`); } }
    });
    p.seekTo = (at) => { p.time = at; seeks.push(`player ${at}`); };
    p.getPlayerState = () => state;
    const opens = () => { [state, picture] = [3, false]; p.time = 0; video.dispatchEvent(new win.Event('emptied')); };
    const load = p.loadVideoById;
    p.loadVideoById = function (...args) { load.apply(this, args); opens(); };
    const press = (key) => {
      trustedKey(win, key);
      trustedKey(win, key, win.document.body, 'keyup');
      frames.pump(); frames.pump();
    };
    await wait(600);
    if (soundOnly) press(55);
    else opens();
    await wait(300);
    press(56);
    await wait(2000);
    t(`Fast forward on ${name}: precondition: it waits`, !picture && seeks.length === 0 && toasts().includes('Skipped +5s'), `${seeks.join()} ${toasts().join(' | ')}`);
    press(49);
    await wait(1300);
    p.time = place;
    state = -1;
    await wait(300);
    t(`...Speed 1.5x before the answer: loaded at ${loads}, and it starts at ${to}`, log.loads.join().replace(/abcdefghijk/g, '') === loads && seeks.join() === `player ${to}`, `${log.loads.join()} ${seeks.join()}`);
    [state, picture] = [1, true];
    video.dispatchEvent(new win.Event('playing'));
    await wait(3000);
    press(56);
    t('...the next press jumps at once, and counts from zero', seeks.join() === `player ${to},video ${to + 5}` && toasts().filter((text) => /^Skipped/.test(text)).pop() === 'Skipped +5s',
      `${seeks.join()} ${toasts().join(' | ')}`);
    win.close();
  }
  for (const paused of [false, true]) {
    // Back at 1x, and Sound only while that loads: its load is the one that counts from then on.
    const { win, p, log, frames } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_7: 'audio_only', shortcut_key_8: 'seek_15_fwd', audioOnlyStream: true });
    const video = win.document.querySelector('video');
    let [state, picture] = [1, true];
    const seeks = [];
    Object.defineProperties(video, {
      readyState: { configurable: true, get: () => (picture ? 4 : 0) },
      currentTime: { configurable: true, get: () => (picture ? p.time : 0), set: (at) => { p.time = at; seeks.push(`video ${at}`); } }
    });
    p.seekTo = (at) => { p.time = at; seeks.push(`player ${at}`); };
    p.getPlayerState = () => state;
    const opens = (next) => { [state, picture] = [next, false]; p.time = 0; video.dispatchEvent(new win.Event('emptied')); };
    const load = p.loadVideoById;
    p.loadVideoById = function (...args) { load.apply(this, args); opens(3); };
    p.cueVideoById = ({ videoId, startSeconds }) => { log.loads.push(`cue ${videoId}@${startSeconds}`); opens(5); p.time = startSeconds; };
    const plays = () => { [state, picture] = [1, true]; video.dispatchEvent(new win.Event('playing')); };
    const press = (key) => {
      trustedKey(win, key);
      trustedKey(win, key, win.document.body, 'keyup');
      frames.pump(); frames.pump();
    };
    await wait(600);
    press(49);
    await wait(300);
    p.time = 42;
    plays();
    await wait(3000);
    log.loads.length = 0;
    press(49);
    await wait(300);
    if (paused) {
      state = 2;
      press(55);
      await wait(300);
      press(56);
      await wait(1500);
      t('Speed 1x and Sound only on a paused video, then Fast forward: it starts from there', log.loads.join().replace(/abcdefghijk/g, '') === '@42,cue @42,cue @47', log.loads.join());
    } else {
      // Gone to 0:20 on YouTube's seek bar.
      p.time = 20;
      press(55);
      await wait(300);
      p.time = 20;
      plays();
      await wait(3000);
      t("Speed 1x, back on YouTube's seek bar, Sound only: it plays on from there", log.loads.join().replace(/abcdefghijk/g, '') === '@42,@20' && seeks.length === 0, `${log.loads.join()} ${seeks.join()}`);
    }
    win.close();
  }
  {
    // Pressed twice before a frame: back where it was, nothing to load.
    const { win, speed, log, frames } = boot({ shortcut_key_1: 'speed_1_5', shortcut_key_2: 'speed_toggle' });
    await wait(600);
    trustedKey(win, 49);
    trustedKey(win, 50);
    frames.pump(); frames.pump();
    await wait(AFTER_DELAY_MS);
    t('Speed 1.5x and Speed 1x or last before a frame: at 1x, no reload', log.loads.length === 0 && speed.getSpeed() === 1, `${speed.getSpeed()} ${log.loads.join()}`);
    win.close();
  }
  {
    const { win, speed, toasts } = boot({ shortcut_key_1: 'speed_1_5' }, { live: true });
    await wait(600);
    await press(win, 49);
    t('Playback Speed 1.5x on a live stream: refused, 1x', speed.getSpeed() === 1 &&
      toasts().includes('Playback speed is not available on a live stream'), `${speed.getSpeed()} ${toasts().join(' | ')}`);
    win.close();
  }
  {
    // Red sends 403 and 166 for one press: one step, not two.
    const { win, speed } = boot({ shortcut_key_red: 'speed_up' });
    await wait(600);
    await press(win, 403, 166);
    t('Red mapped to Playback Speed +: one press, one step (1.25x)', speed.getSpeed() === 1.25, String(speed.getSpeed()));
    win.close();
  }
  {
    // The speed keys are VIDEO scope: on a browse page they change nothing.
    const { win, speed } = boot({ shortcut_key_1: 'speed_up' }, { page: 'WEB_PAGE_TYPE_BROWSE' });
    await wait(600);
    const held = await press(win, 49);
    t('Playback Speed + on a browse page: still 1x', speed.getSpeed() === 1, String(speed.getSpeed()));
    t('and the key goes on to YouTube', !held);
    win.close();
  }

  // ---- The stretched audio follows the TV's volume ----
  {
    const { win, speed } = boot();
    const video = win.document.querySelector('video');
    speed.createAudioSink({ speed: 1.5, element: video });
    const engine = speed.activeEngine();
    video.volume = 0.3;
    video.dispatchEvent(new win.Event('volumechange'));
    t('the engine\'s volume follows the video\'s', !!engine && engine.gain.gain.value === 0.3, engine && engine.gain.gain.value);
    video.muted = true;
    video.dispatchEvent(new win.Event('volumechange'));
    t('muted: silent', engine.gain.gain.value === 0, engine.gain.gain.value);
    speed.releaseAudioSink();
    video.muted = false;
    video.dispatchEvent(new win.Event('volumechange'));
    t('released: closed, and no longer told the volume', speed.activeEngine() === null && engine.ctx.state === 'closed' &&
      engine.gain.gain.value === 0, `${engine.ctx.state} ${engine.gain.gain.value}`);
    const bare = speed.createAudioSink({ speed: 1.25 });
    t('an engine without a video element', !!bare && speed.activeEngine() === bare);
    speed.releaseAudioSink();
    win.close();
  }

  // ---- What YouTube is made to show ----
  {
    const { win, parse } = boot();
    const button = () => ({ type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_SPEED_BUTTON', button: { buttonRenderer: { isDisabled: true } } });
    const overlays = parse({
      playerOverlays: {
        playerOverlayRenderer: {
          transportControls: {
            transportControlsRenderer: {
              bottomActions: [button(), { type: 'OTHER', button: { buttonRenderer: { isDisabled: true } } }], label: 'x'
            }
          }
        }
      }
    });
    const actions = overlays.playerOverlays.playerOverlayRenderer.transportControls.transportControlsRenderer.bottomActions;
    t('the speed button is enabled and opens the speed menu',
      actions[0].button.buttonRenderer.isDisabled === false &&
      actions[0].button.buttonRenderer.command.openClientOverlayAction.type === 'CLIENT_OVERLAY_TYPE_VIDEO_PLAYBACK_SPEED' &&
      actions[1].button.buttonRenderer.isDisabled === true, JSON.stringify(actions));
    const bare = parse({ transportControls: { transportControlsRenderer: { actions: [button()] } } });
    t('also where the controls come on their own',
      bare.transportControls.transportControlsRenderer.actions[0].button.buttonRenderer.isDisabled === false);
    const theirs = parse({
      transportControls: {
        transportControlsRenderer: {
          actions: [{
            type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_SPEED_BUTTON',
            button: { buttonRenderer: { isDisabled: true, command: { showUnavailableMessageCommand: { text: 'Not available' } } } }
          }]
        }
      }
    });
    const theirsButton = theirs.transportControls.transportControlsRenderer.actions[0].button.buttonRenderer;
    t('a button sent with a "not available" command opens the speed menu instead',
      theirsButton.isDisabled === false &&
      JSON.stringify(theirsButton.command) === '{"openClientOverlayAction":{"type":"CLIENT_OVERLAY_TYPE_VIDEO_PLAYBACK_SPEED"}}',
      JSON.stringify(theirsButton));
    t('YouTube\'s speed menu is offered', win.eval('({}).enableSpeedOptions') === true);
    const own = win.eval('(function () { const o = {}; o.enableSpeedOptions = false; return o.enableSpeedOptions; })()');
    t('an object that sets its own value keeps it', own === false);
    win.close();
  }
  {
    const { win, parse } = boot({ enablePlaybackSpeed: false });
    const off = parse({
      transportControls: {
        transportControlsRenderer: {
          actions: [
            { type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_SPEED_BUTTON', button: { buttonRenderer: { isDisabled: true } } }]
        }
      }
    });
    t('switched off: the speed button stays as YouTube sent it',
      off.transportControls.transportControlsRenderer.actions[0].button.buttonRenderer.isDisabled === true);
    win.close();
  }

  // ---- YouTube's own rate changes ----
  {
    const { win, p, speed, log } = boot();
    // The player element's own setPlaybackRate is bound a second in.
    await wait(1100);
    t('the player\'s setPlaybackRate is bound', p.__foxtendedSpeedBound === true && typeof p.__foxtendedOriginalSetPlaybackRate === 'function');
    // A player API object YouTube builds: the rate it is told is the viewer's pick in the menu.
    const api = win.eval('({})');
    const calls = [];
    api.setPlaybackRate = function (r) { calls.push(r); };
    api.setPlaybackRate(1.75);
    t('a rate picked in YouTube\'s menu becomes the speed', speed.getSpeed() === 1.75 && calls.join() === '1.75' &&
      log.loads.length === 1, `${speed.getSpeed()} ${calls.join()} ${log.loads.join()}`);
    api.setPlaybackRate(1.25);
    t('within 3 s of a reload YouTube\'s own rate calls are not taken as a pick', speed.getSpeed() === 1.75,
      String(speed.getSpeed()));
    // A class instance's setPlaybackRate is its own business.
    const inst = win.eval('(function () { class Player {} const x = new Player(); x.setPlaybackRate = function (r) { this.r = r; }; return x; })()');
    inst.setPlaybackRate(1.5);
    t('a class instance\'s setPlaybackRate is left alone', inst.r === 1.5 && speed.getSpeed() === 1.75);

    // After the reload YouTube's menu is told the real speed.
    log.rates.length = 0;
    p.rate = 1;
    await wait(2600);
    t('once the reloaded video started, the menu shows the speed', log.rates.join() === '1.75', log.rates.join());
    await wait(500);
    p.setPlaybackRate(2);
    t('a rate picked on the player (3 s after the reload) becomes the speed', speed.getSpeed() === 2 && log.rates.includes(2),
      `${speed.getSpeed()} ${log.rates.join()}`);
    win.close();
  }
  {
    // A bound player is not looked for again. One YouTube builds anew is bound as it plays,
    // or at a key, before the OK that picks in the speed menu gets there.
    const { win, p, speed, log } = boot();
    const doc = win.document;
    const byId = doc.getElementById;
    let looks = 0;
    doc.getElementById = function (id) { if (id === p.id) looks++; return byId.call(this, id); };
    // The element can be there before what it is told by.
    const { setPlaybackRate } = p;
    delete p.setPlaybackRate;
    await wait(3000);
    p.setPlaybackRate = setPlaybackRate;
    await wait(1100);
    t('the player is looked for until its rate can be bound', looks >= 4 && p.__foxtendedSpeedBound === true, String(looks));
    looks = 0;
    await wait(10000);
    t('once bound, nothing looks for it at rest', looks === 0, `${looks} times in 10 s`);
    trustedKey(win, 38);
    t('a key looks for it (control)', looks > 0, String(looks));

    let last = p;
    const rebuild = () => {
      const next = doc.createElement('div');
      next.id = p.id;
      next.innerHTML = '<video></video>';
      ['getVideoData', 'getCurrentTime', 'getPlayerState', 'loadVideoById', 'getPlaybackRate', 'getPlaybackQuality',
        'getAvailableQualityLevels', 'setPlaybackQualityRange'].forEach((k) => { next[k] = p[k]; });
      Object.assign(next, { videoId: p.videoId, time: 42, rate: 1 });
      next.setPlaybackRate = function (r) { log.rates.push(r); };
      last.replaceWith(next);
      return (last = next);
    };
    const second = rebuild();
    await wait(3000);
    t('a player built again is not bound while nothing goes on', !second.__foxtendedSpeedBound);
    second.querySelector('video').dispatchEvent(new win.Event('playing'));
    t('it is as it plays', second.__foxtendedSpeedBound === true);
    const third = rebuild();
    // The menu's own listener, on the way of the same key.
    doc.addEventListener('keydown', () => third.setPlaybackRate(1.5), { once: true });
    trustedKey(win, 13);
    t('one not played yet is at the key: the speed picked with it counts', third.__foxtendedSpeedBound === true &&
      speed.getSpeed() === 1.5, String(speed.getSpeed()));
    const fourth = rebuild();
    const click = new win.Event('mousedown', { bubbles: true });
    fourth.dispatchEvent(click);
    t('or at a click of the pointer', fourth.__foxtendedSpeedBound === true);

    // Built again between a speed key and its reload: the reload puts the new player's menu in
    // line too, and the check on the player that is gone ends as usual.
    await wait(5500);
    speed.setSpeed(2, { immediate: true });
    await wait(1000);
    trustedKey(win, 38);
    speed.step(-1);
    rebuild().setPlaybackRate = (r) => { log.rates.push('new ' + r); };
    log.rates.length = 0;
    await wait(AFTER_DELAY_MS + 2500);
    t('one built between a speed key and its reload: its menu is put in line, the gone one\'s is not',
      log.rates.join() === 'new 1.75', log.rates.join());
    win.close();
  }
  {
    // A player whose setPlaybackRate cannot be replaced: the plays and keys it is looked for at still count.
    const { win, p, speed, log, errors } = boot({ rememberPlaybackSpeed: true, savedPlaybackSpeed: 1.5 });
    Object.defineProperty(p, 'setPlaybackRate', { value: p.setPlaybackRate, writable: false });
    const video = win.document.querySelector('video');
    Object.defineProperties(video, { paused: { get: () => false }, readyState: { get: () => 4 } });
    video.dispatchEvent(new win.Event('playing'));
    t('a player that cannot be bound: playing at 1x, it is loaded again at the speed all the same', !p.__foxtendedSpeedBound &&
      log.loads.join() === 'abcdefghijk@42', `${speed.getSpeed()} ${log.loads.join()}`);
    // The cap that reload asked for, picked in the menu a moment later: only the key tells it from ours.
    const record = () => win.localStorage.setItem('yt-player-quality', JSON.stringify({
      data: JSON.stringify({ quality: 1080, previousQuality: 0 }), creation: win.Date.now(), expiration: win.Date.now() + 1e9
    }));
    await wait(1500);
    record();
    const before = speed.viewerPick();
    await wait(1500);
    trustedKey(win, 13);
    await wait(100);
    record();
    t('and a key pressed there is known: the quality picked with it is the viewer\'s', before === null && speed.viewerPick() === 'hd1080',
      `${before} ${speed.viewerPick()}`);
    t('no error on the page', errors.length === 0, errors[0]);
    win.close();
  }

  // ---- The audio offer off 1x, the cap on the next video ----
  {
    const { win, p, speed, log, parse, quality } = boot();
    const offer = () => ({
      streamingData: {
        adaptiveFormats: [
          { mimeType: 'video/mp4; codecs="avc1.640028"' },
          { mimeType: 'audio/mp4; codecs="mp4a.40.2"' },
          { mimeType: 'audio/mp4; codecs="ac-3"' }
        ]
      }
    });
    const mimes = (r) => r.streamingData.adaptiveFormats.map((f) => f.mimeType).join(' | ');
    t('at 1x the audio offer is left as it is', /ac-3/.test(mimes(parse(offer()))), mimes(parse(offer())));
    const av1Offer = () => ({
      streamingData: {
        adaptiveFormats: [
          { mimeType: 'video/mp4; codecs="av01.0.08M.08"' }, { mimeType: 'video/webm; codecs="vp9"' },
          { mimeType: 'audio/mp4; codecs="mp4a.40.2"' }]
      }
    });
    t('at 1x AV1 is kept on every TV', /av01/.test(mimes(parse(av1Offer()))), mimes(parse(av1Offer())));
    speed.setSpeed(1.5, { immediate: true });
    const fast = parse(offer());
    t('off 1x the audio the engine cannot stretch is left out, the video and the other audio kept',
      mimes(fast) === 'video/mp4; codecs="avc1.640028" | audio/mp4; codecs="mp4a.40.2"', mimes(fast));
    // AV1 off 1x: left out on webOS 6 and older (the legacy run is webOS 3), kept on newer TVs.
    const av1 = parse(av1Offer());
    t(modern ? 'webOS 23 off 1x: AV1 kept' : 'webOS 3 off 1x: AV1 left out, VP9 kept',
      /av01/.test(mimes(av1)) === !!modern && /vp9/.test(mimes(av1)), mimes(av1));
    // The next video starts at 2160p: capped once it plays.
    p.videoId = 'nextvideo01';
    quality('hd2160');
    log.ranges.length = 0;
    win.dispatchEvent(new win.CustomEvent('yt-player-state-change', { detail: { state: 1, videoId: 'nextvideo01' } }));
    t('the next video at 2160p is capped at 1080p once it plays', log.ranges.join() === 'hd1080', log.ranges.join());
    win.dispatchEvent(new win.CustomEvent('yt-player-state-change', { detail: { state: 1 } }));
    t('at 1080p it is left alone', log.ranges.join() === 'hd1080', log.ranges.join());
    win.close();
  }

  // webOS 6 above 1x, in either build: AV1 left out, VP9 kept.
  {
    const { win, speed, parse } = boot({}, { userAgent: UA.webos23.replace('webOS.TV-2023', 'webOS.TV-2021') });
    const mimes = (r) => r.streamingData.adaptiveFormats.map((f) => f.mimeType).join(' | ');
    const offer = () => ({
      streamingData: {
        adaptiveFormats: [
          { mimeType: 'video/mp4; codecs="av01.0.08M.08"' }, { mimeType: 'video/webm; codecs="vp9"' },
          { mimeType: 'audio/mp4; codecs="mp4a.40.2"' }]
      }
    });
    t('webOS 6 at 1x: AV1 kept', /av01/.test(mimes(parse(offer()))), mimes(parse(offer())));
    // Below 1x the decoder shows fewer frames a second: AV1 stays.
    speed.setSpeed(0.5, { immediate: true });
    t('webOS 6 at 0.5x: AV1 kept', /av01/.test(mimes(parse(offer()))), mimes(parse(offer())));
    speed.setSpeed(1.5, { immediate: true });
    const fast = parse(offer());
    t('webOS 6 above 1x: AV1 left out, VP9 kept', !/av01/.test(mimes(fast)) && /vp9/.test(mimes(fast)), mimes(fast));
    // The TV's own answer (MediaSource.isTypeSupported) decides whether VP9 can take over.
    const asked = [];
    win.MediaSource.isTypeSupported = (mime) => { asked.push(mime); return true; };
    const yes = parse(offer());
    t('webOS 6 above 1x, the TV plays VP9: AV1 left out, the TV asked about VP9',
      !/av01/.test(mimes(yes)) && asked.some((m) => /vp9/.test(m)), mimes(yes) + ' asked: ' + asked.join(', '));
    win.MediaSource.isTypeSupported = (mime) => !/vp9/.test(mime);
    const no = parse(offer());
    t('webOS 6 above 1x, the TV refuses VP9: AV1 kept', /av01/.test(mimes(no)) && /vp9/.test(mimes(no)), mimes(no));
    win.MediaSource.isTypeSupported = () => { throw new Error('no answer'); };
    const thrown = parse(offer());
    t('webOS 6 above 1x, the check throws: AV1 kept', /av01/.test(mimes(thrown)) && /vp9/.test(mimes(thrown)), mimes(thrown));
    win.close();
  }

  t('no jsdomError in any case', allErrors.length === 0, allErrors[0]);
});
