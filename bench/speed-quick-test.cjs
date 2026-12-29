/**
 * Quick speed change (src/speed/in-place.js, silence.js and changeSpeed in mse-hook.js): the
 * speed of a video changes in the stream it plays, on a stand-in for the TV's MediaSource that
 * reads the media it is given, with a small player that loads pieces as YouTube's does
 * (fake-mse.cjs). The controller's side is in speed-quick-player-test.cjs.
 *
 * Usage: node bench/speed-quick-test.cjs
 */
const path = require('path');
const { pathToFileURL } = require('url');
const { createReporter } = require('./harness.cjs');
const { createTv, flush, play: load, round, FORMATS, LENGTH, AAC_RATE, aacEntry, ASC } = require('./fake-mse.cjs');
const { mp4Init, mp4Fragment, webmInit, OPUS_HEAD } = require('./speed-fixtures.cjs');

require('./ts-resolve.cjs');

const source = (file) => pathToFileURL(path.resolve(__dirname, '../src/speed', file)).href;

const { t, run } = createReporter();
const same = (name, got, want) => t(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
const near = (name, got, want) => t(name, Math.abs(got - want) < 1e-6, `got ${got}, not ${want}`);

const list = (ranges) => Array.from({ length: ranges.length }, (_, i) => [round(ranges.start(i)), round(ranges.end(i))]);
const held = (sb) => sb._held.map((r) => r.map(round));

/** The hook on a stand-in TV; `opts.quick` and `opts.refuses` are its options. */
async function setup({ speed = 1, quick = true, refuses, oldDuration, silentClose } = {}) {
  const { installMseHook } = await import(source('mse-hook.js'));
  const tv = createTv({ oldDuration, silentClose });
  const env = { tv, win: tv.win, sinks: [], errors: [], lost: [], closed: 0, native: 0, speed };
  env.hook = installMseHook(tv.win, {
    getSpeed: () => env.speed,
    createAudioSink: ({ speed: at, element }) => {
      const sink = {
        speed: at, video: element, configs: [], pushed: [],
        configure(cfg) { sink.configs.push(cfg); },
        push(frames) { sink.pushed.push(...frames); },
        discard() { }
      };
      env.sinks.push(sink);
      return sink;
    },
    onRateRequest: () => { },
    onError: (e) => env.errors.push(e),
    onNativeAudio: () => env.native++,
    onSinkClosed: () => env.closed++,
    canChange: () => quick,
    refuses,
    onChangeLost: (el, e) => env.lost.push([el, e])
  });
  return env;
}

/** The small player on this TV, with the change of speed. */
function play(env, videoFormat, audioFormat) {
  const { tv } = env;
  const yt = load(tv, videoFormat, audioFormat);
  const { el } = yt;
  /** The change, up to its end; its result or its error. */
  yt.change = async (speed) => {
    const change = env.hook.changeSpeed(el, speed, yt.seek);
    if (!change) return null;
    const result = change.then(() => 'done', (e) => e);
    await tv.settle();
    return result;
  };
  return yt;
}

const PAIRS = [['avc', 'opus'], ['vp9', 'aac']];

run(async () => {
  const { silenceFor } = await import(source('silence.js'));
  const { UpdateGate, SilentTrack, watchChange } = await import(source('in-place.js'));
  const containers = await import(source('containers.js'));

  // --- Silence -------------------------------------------------------------
  {
    const init = webmInit();
    const silence = silenceFor(init, false);
    same('a frame of Opus silence is 20 ms', silence.seconds, 0.02);
    const { frames } = containers.demuxClusters(silence.make(150, 3), { timecodeScale: 1000000, trackNumber: 1 });
    same('its frames follow each other from the one asked for', frames.map((f) => round(f.pts)), [3, 3.02, 3.04]);
    same('each is a silent stereo frame', frames.map((f) => Array.from(f.data)), [[0xfc, 0xff, 0xfe], [0xfc, 0xff, 0xfe], [0xfc, 0xff, 0xfe]]);
    const long = containers.demuxClusters(silence.make(0, 3000), { timecodeScale: 1000000, trackNumber: 1 }).frames;
    same('a minute of it is whole', [long.length, round(long[1638].pts), round(long[1639].pts), round(long[2999].pts)], [3000, 32.76, 32.78, 59.98]);

    const mono = init.slice();
    // The Channels element: its id, its size, the number.
    mono[Buffer.from(init).indexOf(Buffer.from([0x9f, 0x81, 2])) + 2] = 1;
    same('mono Opus gets the mono frame', Array.from(silenceFor(mono, false).make(0, 1).slice(-3)), [0xf8, 0xff, 0xfe]);
    const mapped = init.slice();
    mapped[Buffer.from(init).indexOf(Buffer.from(OPUS_HEAD)) + 18] = 1;
    same('Opus with a channel mapping gets none', silenceFor(mapped, false), null);
  }
  {
    const aac = (asc, channels = 2) => silenceFor(mp4Init({ entry: aacEntry(channels, asc) }), true);
    const silence = aac(ASC.stereo);
    near('a frame of AAC silence is 1024 samples', silence.seconds, 1024 / AAC_RATE);
    const init = containers.parseInitInfo(mp4Init({ entry: aacEntry(2, ASC.stereo) }));
    const { samples } = containers.demuxFragments(silence.make(1000, 3), init);
    same('its frames follow each other from the one asked for', samples.map((s) => Math.round(s.pts * AAC_RATE)), [1024000, 1025024, 1026048]);
    same('each is a silent stereo frame', samples.map((s) => Array.from(s.data)), new Array(3).fill([0x21, 0x10, 0x04, 0x60, 0x8c, 0x1c]));
    same('mono AAC gets the mono frame', Array.from(aac(ASC.mono, 1).make(0, 1).slice(-4)), [0x01, 0x18, 0x20, 0x07]);
    same('AAC with short frames, HE-AAC and a rate of its own get none', [aac(ASC.short), aac(ASC.he), aac(ASC.ownRate)], [null, null, null]);
  }

  // --- The gate ------------------------------------------------------------
  /** A SourceBuffer that plays Opus, behind a gate. */
  const gated = async (opts) => {
    const tv = createTv(opts);
    const ms = new tv.win.MediaSource();
    const el = new tv.win.HTMLVideoElement();
    el.src = tv.win.URL.createObjectURL(ms);
    const sb = ms.addSourceBuffer(FORMATS.opus.mime);
    const gate = new UpdateGate(tv.win, sb);
    const heard = [];
    ['updatestart', 'update', 'updateend', 'abort', 'error'].forEach((type) => { sb.addEventListener(type, () => heard.push(type)); });
    ms.duration = LENGTH;
    sb.appendBuffer(FORMATS.opus.init());
    await tv.settle();
    return { tv, ms, sb, gate, heard };
  };
  {
    const g = await gated();
    same('YouTube hears an update of its own', g.heard, ['updatestart', 'update', 'updateend']);
    g.heard.length = 0;
    g.gate.shut = true;
    const done = g.gate.run('appendBuffer', FORMATS.opus.piece(0));
    t('the gate is busy during an update', g.gate.busy());
    await g.tv.settle();
    await done;
    same('and nothing of one behind the shut gate', g.heard, []);
    same('which has done its work', held(g.sb), [[0, 10]]);
    same('YouTube is told that it is updating while the gate is shut', [g.gate.busy(), g.gate.updating()], [false, true]);
    const first = g.gate.run('appendBuffer', FORMATS.opus.piece(1));
    // Already updating here: the second waits for the first.
    const second = first.then(() => { g.sb.remove(0, 5); return g.gate.run('remove', 15, 20); });
    await g.tv.settle();
    await second;
    same('an update waits for one that runs', [held(g.sb), g.sb.removes], [[[5, 15]], [[0, 5], [15, 20]]]);
    g.sb.refuse = true;
    const refused = g.gate.run('appendBuffer', FORMATS.opus.piece(2)).then(() => 'taken', (e) => e.message);
    await g.tv.settle();
    same('one the TV refuses ends in an error', await refused, 'the TV refused the data');
    g.gate.shut = false;
    g.gate.pass();
    t('a piece that is left out takes its time', g.gate.updating());
    await flush();
    same('and YouTube hears it end', [g.heard, g.gate.updating()], [['updatestart', 'update', 'updateend'], false]);
  }
  for (const during of ['appendBuffer', 'remove', 'nothing']) {
    const g = await gated();
    g.sb.appendBuffer(FORMATS.opus.piece(0));
    await g.tv.settle();
    if (during === 'appendBuffer') g.sb.appendBuffer(FORMATS.opus.piece(1));
    if (during === 'remove') g.sb.remove(0, 2);
    if (during === 'nothing') g.ms.endOfStream();
    g.heard.length = 0;
    g.gate.shut = true;
    const emptied = g.gate.empty(g.ms);
    await g.tv.settle();
    await emptied;
    same(`all is taken out (${during === 'nothing' ? 'the stream was over' : `during ${during}`})`, [held(g.sb), g.heard, g.ms.readyState, g.sb.updating], [[], [], 'open', false]);
  }

  // --- The silent track ----------------------------------------------------
  const silent = async (opts) => {
    const g = await gated(opts);
    g.gate.shut = true;
    g.sb.appends.length = 0;
    g.errors = [];
    g.track = new SilentTrack(g.gate, silenceFor(webmInit(), false), { isOver: () => g.ms.readyState === 'ended', onError: (e) => g.errors.push(e.message) });
    return g;
  };
  {
    const g = await silent();
    g.track.cover([[2, 4]]);
    await g.tv.settle();
    same('silence is laid under the picture', held(g.sb), [[2, 4]]);
    g.track.cover([[2, 4]]);
    await g.tv.settle();
    same('and not a second time', g.sb.appends.length, 1);
    g.track.cover([[2, 7.01], [20, 21]]);
    await g.tv.settle();
    same('more only where it is missing', held(g.sb), [[2, 7.02], [20, 21]]);
    same('each piece once', g.sb.appends.length, 3);
    g.track.cover([[0, 21]]);
    await g.tv.settle();
    same('the gaps before and between are filled', [held(g.sb), g.sb.appends.length], [[[0, 21]], 5]);
    g.track.cover([[40, 42]]);
    await g.tv.settle();
    same('far from the picture it is taken out', [held(g.sb), g.sb.removes], [[[40, 42]], [[0, 21]]]);
    g.track.cover([[38, 42]]);
    g.track.cover([[31, 42]]);
    await g.tv.settle();
    same('what is laid beside a removal is whole', held(g.sb), [[31, 42]]);
    g.track.cover([[45, 50]]);
    await g.tv.settle();
    same('silence near the picture stays', [held(g.sb), g.sb.removes.length], [[[31, 42], [45, 50]], 1]);
    g.track.cover([[55, 59]]);
    await g.tv.settle();
    same('more than 10 s from it goes', held(g.sb), [[45, 50], [55, 59]]);
    const removes = g.sb.removes.length;
    g.track.cover([[20, 59]]);
    await g.tv.settle();
    g.ms.endOfStream();
    g.track.cover([[55, 59]]);
    await g.tv.settle();
    same('nothing is taken out of a stream that is over', [g.sb.removes.length, g.ms.readyState], [removes, 'ended']);
    g.ms._state = 'open';
    g.track.cover([[55, 59]]);
    await g.tv.settle();
    same('but once it goes on', [g.sb.removes.length, held(g.sb)], [removes + 1, [[45, 59]]]);
  }
  {
    const g = await silent();
    g.track.cover([[0, LENGTH]]);
    g.track.cover([[0, 59]]);
    await g.tv.settle();
    same('a long picture gets it in pieces of at most a minute', [held(g.sb), g.sb.appends.length], [[[0, 60]], 1]);
    const order = [];
    g.track.afterwards(() => order.push('at once'));
    same('with nothing left to do, what waits for it runs at once', order, ['at once']);
    const h = await silent();
    h.track.cover([[0, 10]]);
    h.track.afterwards(() => order.push(held(h.sb)));
    same('otherwise not', order.length, 1);
    await h.tv.settle();
    same('but once the silence is laid', order[1], [[0, 10]]);
  }
  {
    // A shorter duration has older Chromium remove what is after it.
    const g = await silent({ oldDuration: true });
    g.ms.duration = 30;
    t('the TV updates by itself (precondition)', g.gate.busy());
    let after = null;
    g.track.cover([[0, 5]]);
    g.track.afterwards(() => { after = [held(g.sb), g.gate.busy()]; });
    await g.tv.settle();
    same('the silent track waits for that', [g.errors, after], [[], [[[0, 5]], false]]);
    g.ms.duration = 25;
    let alone = null;
    g.track.afterwards(() => { alone = g.gate.busy(); });
    same('with nothing to lay either', alone, null);
    await g.tv.settle();
    same('until the TV is done', alone, false);
    g.track.afterwards(() => { g.ms.duration = 20; });
    let second = null;
    g.track.afterwards(() => { second = g.gate.busy(); });
    same('and what waits for it, for an update the one before started', second, null);
    await g.tv.settle();
    same('until that is over', second, false);
  }
  {
    const g = await silent();
    g.sb.refuse = true;
    let after = false;
    g.track.cover([[0, 5]]);
    g.track.afterwards(() => { after = true; });
    await g.tv.settle();
    same('silence the TV refuses ends the track', [g.errors, g.track.closed, after], [['the TV refused the data'], true, false]);
    const h = await silent();
    h.track.cover([[0, 5]]);
    h.track.close();
    h.sb.refuse = true;
    await h.tv.settle();
    same('of a track that was closed, no error is told', [h.errors, h.sb.appends.length], [[], 1]);
    h.sb.refuse = false;
    h.track.cover([[0, 9]]);
    await h.tv.settle();
    same('and nothing more is laid', h.sb.appends.length, 1);
  }

  // --- The watch after a change --------------------------------------------
  {
    const watch = (video) => {
      const w = { stuck: 0, timer: null };
      const win = { setInterval: (fn, ms) => { w.timer = { fn, ms }; return w.timer; }, clearInterval: (timer) => { if (timer === w.timer) w.timer = null; } };
      w.end = watchChange(win, video, () => w.stuck++);
      /** The looks it takes until `done`, `each` before every one. */
      w.looks = (limit, each = () => { }) => {
        let n = 0;
        while (w.timer && n < limit) { each(n); n++; w.timer.fn(); }
        return n;
      };
      return w;
    };
    const video = (props) => ({ currentTime: 7, duration: 60, paused: false, ended: false, buffered: { length: 1, start: () => 5, end: () => 20 }, ...props });
    const plays = video();
    const w1 = watch(plays);
    same('it looks twice a second', w1.timer.ms, 500);
    same('the watch ends once the video has played on for a second', [w1.looks(50, () => { plays.currentTime += 0.4; }), w1.stuck], [3, 0]);
    const stands = watch(video());
    same('a video that stands with data is told after 2.5 s', [stands.looks(50), stands.stuck], [5, 1]);
    const waits = watch(video({ buffered: { length: 0 } }));
    same('one that has none after 8 s', [waits.looks(50), waits.stuck], [16, 1]);
    const paused = watch(video({ paused: true }));
    same('a paused one is not, and the watch ends after a minute', [paused.looks(500), paused.stuck], [120, 0]);
    const ended = watch(video({ ended: true }));
    same('at the end of the video it is over', [ended.looks(50), ended.stuck], [1, 0]);
    const last = watch(video({ currentTime: 59.5, buffered: { length: 1, start: () => 50, end: () => 59.95 } }));
    same('the end of the data at the end of the video is no lack of it', [last.looks(50), last.stuck], [5, 1]);
    const jumps = video();
    const w2 = watch(jumps);
    same('a jump is not playing on', [w2.looks(2, () => { jumps.currentTime += 30; }), !!w2.timer], [2, true]);
    w2.end();
    same('it can be ended', w2.timer, null);
  }

  // --- A change of speed ---------------------------------------------------
  for (const oldDuration of [false, true]) {
    for (const [videoName, audioName] of PAIRS) {
      const label = `${videoName} and ${audioName}, ${oldDuration ? 'old' : 'new'} Chromium`;
      const env = await setup({ oldDuration });
      const yt = play(env, FORMATS[videoName], FORMATS[audioName]);
      const { ms, el, tvVideo, tvAudio } = yt;
      const audioEnd = round(2 * FORMATS[audioName].seconds);
      await yt.start();
      same(`${label}: at 1x both play as they come`, [held(tvVideo), held(tvAudio)], [[[0, 20]], [[0, audioEnd]]]);
      same(`${label}: with no engine`, [env.sinks.length, env.native], [0, 1]);
      el._time = 7;
      yt.heard.length = 0;
      const own = [tvVideo.appends.length, tvAudio.appends.length];

      const change = env.hook.changeSpeed(el, 1.5, yt.seek).then(() => 'done', (e) => e.message);
      same(`${label}: during the change YouTube sees a video that updates, at the same place`,
        [yt.video.sb.updating, yt.audio.sb.updating, el.currentTime, ms.duration, el.duration, el.playbackRate], [true, true, 7, LENGTH, LENGTH, 1]);
      let refused = null;
      try { yt.video.sb.appendBuffer(FORMATS[videoName].piece(3)); } catch (e) { refused = e.name; }
      same(`${label}: an append in it is refused`, refused, 'InvalidStateError');
      same(`${label}: a second change too`, env.hook.changeSpeed(el, 2, yt.seek), null);
      await env.tv.settle();
      same(`${label}: the change is made`, await change, 'done');

      near(`${label}: the video goes on from its place in the TV's time`, el._time, 7 / 1.5);
      near(`${label}: YouTube reads the place it was at`, el.currentTime, 7);
      near(`${label}: the TV has a shorter video`, ms._dur, LENGTH / 1.5);
      same(`${label}: YouTube one of the same length`, [round(ms.duration), round(el.duration)], [LENGTH, LENGTH]);
      same(`${label}: YouTube jumps away and back`, yt.seeks, [54, 7]);
      same(`${label}: all that was buffered is gone but the first silence`, [held(tvVideo), tvAudio._held.length], [[], 1]);
      same(`${label}: YouTube heard the end of an update on each, once`, yt.heard, ['video updateend', 'audio updateend']);
      same(`${label}: both are the same SourceBuffers`, [ms.sourceBuffers.length, ms.sourceBuffers[0] === yt.video.sb, ms.sourceBuffers[1] === yt.audio.sb], [2, true, true]);
      same(`${label}: one engine, at the new speed`, [env.sinks.length, env.sinks[0].speed, env.sinks[0].video === el, env.sinks[0].configs.length], [1, 1.5, true, 1]);

      await yt.load();
      same(`${label}: the pieces come in from there`, held(tvVideo), [[3.333, 10]]);
      same(`${label}: YouTube sees them in its own time`, list(yt.video.sb.buffered), [[5, 15]]);
      same(`${label}: the engine has the sound`, [round(env.sinks[0].pushed[0].pts), list(yt.audio.sb.buffered)], [0, [[0, audioEnd]]]);
      const [silentFrom, silentTo] = tvAudio._held[0];
      t(`${label}: silence covers the picture`, tvAudio._held.length === 1 && silentFrom <= 3.334 && silentTo >= 9.999 && silentTo < 10.05, JSON.stringify(tvAudio._held));
      const half = Math.floor((own[0] - 1) / 2);
      same(`${label}: YouTube's own appends went through unchanged before`, half, 4);
      same(`${label}: no error`, [env.errors, env.lost], [[], []]);

      el._time = 9 / 1.5;
      yt.seeks.length = 0;
      same(`${label}: from 1.5x to 1.75x`, await yt.change(1.75), 'done');
      near(`${label}: it goes on from its place`, el._time, 9 / 1.75);
      near(`${label}: with the length for that speed`, ms._dur, LENGTH / 1.75);
      same(`${label}: with a new engine`, [env.sinks.length, env.sinks[1].speed], [2, 1.75]);
      await yt.load();
      same(`${label}: and pieces at that speed`, [held(tvVideo), list(yt.video.sb.buffered)], [[[2.857, 8.571]], [[5, 15]]]);

      const natives = env.native;
      el._time = 11 / 1.75;
      same(`${label}: back at 1x`, await yt.change(1), 'done');
      await yt.load();
      same(`${label}: YouTube's own sound plays again`, [env.native - natives, round(tvAudio._held[0][0]), round(tvAudio._held[0][1])],
        [1, round(FORMATS[audioName].seconds), round(3 * FORMATS[audioName].seconds)]);
      same(`${label}: the picture at its own speed`, [held(tvVideo), ms._dur, el._time, el.currentTime], [[[10, 20]], LENGTH, 11, 11]);
      const engine = env.sinks[1].pushed.length;
      await yt.load();
      same(`${label}: and nothing goes to the engine any more`, [env.sinks.length, env.sinks[1].pushed.length], [2, engine]);
      el.playbackRate = 1.25;
      same(`${label}: nor does the app hold the rate`, el._rate, 1.25);
      same(`${label}: no error to the end`, [env.errors, env.lost], [[], []]);
    }
  }

  // --- What is special in a change -----------------------------------------
  const { avc, opus, aac, vp9 } = FORMATS;
  const begin = async (opts, video = avc, audio = opus) => {
    const env = await setup(opts);
    const yt = play(env, video, audio);
    await yt.start();
    return { env, yt, ...yt, tv: env.tv, video: yt.video, audio: yt.audio };
  };
  {
    const { yt, el, tvVideo } = await begin();
    // Inside the piece YouTube sent last.
    el._time = 17;
    await yt.change(1.5);
    await yt.load();
    same('a place in the piece that was sent last is loaded again too', [yt.seeks, held(tvVideo)], [[54, 17], [[10, 16.667]]]);
    const late = await begin();
    late.el._time = 40;
    await late.yt.change(1.5);
    same('late in the video the jump away is to its start', late.yt.seeks, [0, 40]);
  }
  for (const oldDuration of [false, true]) {
    const chromium = oldDuration ? 'old' : 'new';
    const { env, yt, ms, el, video, audio, tvVideo, tvAudio } = await begin({ oldDuration });
    video.load(6);
    audio.load(3);
    await env.tv.settle();
    same(`nearly all is loaded (${chromium} Chromium, precondition)`, [held(tvVideo), held(tvAudio)], [[[0, 50]], [[0, 50]]]);
    el._time = 7;
    await yt.change(1.5);
    await yt.load();
    same(`the video gets no longer by the old data (${chromium} Chromium)`, [ms._dur, round(ms.duration)], [40, LENGTH]);
    same(`that was put right after the piece that made it so (${chromium} Chromium)`, ms.durations.filter((d) => d === 40).length > 1, true);
    yt.seek(56);
    // A last piece that reaches farther than the video was said to be.
    video.parts.push({ data: Uint8Array.from(mp4Fragment([[1], [2], [3], [4], [5]], 58 * 1024, 11)) });
    video.feed();
    await env.tv.settle();
    same(`but it is where there is more of it (${chromium} Chromium)`, round(ms.duration), 63);
    ms.duration = 64.5;
    await env.tv.settle();
    same(`and YouTube can still set it (${chromium} Chromium)`, [round(ms.duration), round(ms._dur)], [64.5, 43]);
    same(`with no error (${chromium} Chromium)`, [env.errors, env.lost], [[], []]);
  }
  for (const oldDuration of [false, true]) {
    const chromium = oldDuration ? 'old' : 'new';
    const { env, yt, ms, el, video, audio, tvAudio } = await begin({ oldDuration });
    video.load(12);
    audio.load(6);
    await env.tv.settle();
    ms.endOfStream();
    same(`the stream is over (${chromium} Chromium, precondition)`, [ms.readyState, ms.ends], ['ended', 1]);
    el._time = 32;
    const change = yt.change(1.5);
    ms.endOfStream();
    same(`a change in it (${chromium} Chromium)`, await change, 'done');
    same(`that YouTube cannot end (${chromium} Chromium)`, [ms.readyState, ms.ends], ['open', 1]);
    video.load(5);
    audio.load(6);
    await env.tv.settle();
    video.sb.appendBuffer(FORMATS.avc.piece(11));
    await env.tv.settle(3);
    // Silence is still being laid.
    const early = env.tv.waiting();
    ms.endOfStream();
    await env.tv.settle();
    same(`the end YouTube tells after it waits for the silence (${chromium} Chromium)`, [early > 0, ms.readyState, ms.ends], [true, 'ended', 2]);
    t(`which reaches the end of the picture (${chromium} Chromium)`, tvAudio._held[tvAudio._held.length - 1][1] >= 40, JSON.stringify(tvAudio._held));
    same(`and the video ends where it should (${chromium} Chromium)`, [round(ms.duration) >= LENGTH, round(ms.duration) < LENGTH + 0.1], [true, true]);
  }
  {
    const { env, yt, ms, el } = await begin();
    el._time = 7;
    const change = yt.change(1.5);
    el.currentTime = 31;
    same('a jump during the change is kept', el.currentTime, 31);
    ms.duration = 59;
    same('and a length set in it', ms.duration, 59);
    await change;
    same('the video goes on there', [yt.seeks[yt.seeks.length - 1], round(el._time), round(ms.duration), round(ms._dur)], [31, 20.667, 59, 39.333]);
    same('with no error', [env.errors, env.lost], [[], []]);
  }
  {
    const { env, yt, el, video, audio, tvVideo, tvAudio, heard } = await begin();
    el._time = 7;
    await yt.change(1.5);
    const before = [tvVideo.appends.length, env.sinks[0].pushed.length];
    heard.length = 0;
    // The second half of a piece whose first half came before the change.
    video.sb.appendBuffer(Uint8Array.from([9, 9, 9, 9, 9, 9, 9, 9, 9]));
    audio.sb.appendBuffer(Uint8Array.from([9, 9, 9, 9, 9, 9, 9, 9, 9]));
    same('the rest of an old piece takes its time', [video.sb.updating, audio.sb.updating], [true, true]);
    await env.tv.settle();
    same('and is left out', [tvVideo.appends.length, env.sinks[0].pushed.length], before);
    same('YouTube hears both end', heard, ['video updatestart', 'audio updatestart', 'video update', 'video updateend', 'audio update', 'audio updateend']);
    await yt.load();
    same('the next piece plays', [held(tvVideo), env.sinks[0].pushed.length], [[[3.333, 10]], 1000]);
    await yt.change(1);
    const at1x = tvAudio.appends.length;
    audio.sb.appendBuffer(Uint8Array.from([9, 9, 9, 9, 9, 9, 9, 9, 9]));
    await env.tv.settle();
    same('back at 1x as well', tvAudio.appends.length, at1x);
    await yt.load();
    same('where the next plays too', held(tvAudio), [[0, 20]]);
  }
  for (const oldDuration of [false, true]) {
    const { env, yt, el, video, audio, tvVideo, tvAudio } = await begin({ oldDuration });
    // Nearly all is loaded: the first silence makes the video longer, and that is put right at once.
    video.load(6);
    audio.load(3);
    await env.tv.settle();
    video.sb.timestampOffset = 3;
    video.sb.appendWindowEnd = 45;
    video.sb.appendWindowStart = 6;
    audio.sb.timestampOffset = 3;
    audio.sb.appendWindowEnd = 45;
    el._time = 7;
    await yt.change(1.5);
    const places = (sb) => [sb.timestampOffset, sb.appendWindowStart, sb.appendWindowEnd].map(round);
    same('where the pieces go is as it was for YouTube', [places(video.sb), places(audio.sb)], [[3, 6, 45], [3, 0, 45]]);
    same('and right for the TV', [places(tvVideo).length, round(tvVideo._offset), round(tvVideo._start), round(tvVideo._end)], [3, 2, 4, 30]);
    same('the silence has none of it', [tvAudio._offset, tvAudio._end], [0, Infinity]);
    video.sb.timestampOffset = 0;
    audio.sb.timestampOffset = 0;
    await yt.change(1);
    same('back at 1x too', [places(video.sb), places(audio.sb), round(tvAudio._end)], [[0, 6, 45], [0, 0, 45], 45]);
    same('no error', [env.errors, env.lost], [[], []]);
  }
  {
    const { env, yt, el, audio, tvAudio } = await begin();
    el._time = 7;
    await yt.change(1.5);
    audio.sb.changeType(aac.mime);
    audio.format = aac;
    audio.parts.push({ data: aac.init() });
    audio.feed();
    await env.tv.settle();
    same('sound in another format off 1x does not reach the TV', [tvAudio.types, env.sinks[0].configs.length, env.sinks[0].configs[1].codec], [[], 2, 'mp4a.40.2']);
    await yt.load();
    same('another change', await yt.change(1.75), 'done');
    same('goes on with silence in the format the TV has', [tvAudio.types, env.sinks[1].configs[0].codec], [[], 'mp4a.40.2']);
    const clock = tvAudio._clock;
    same('back at 1x', await yt.change(1), 'done');
    await env.tv.settle();
    same('the TV gets the format YouTube sends now', [tvAudio.types, clock, tvAudio._clock], [[aac.mime], 1000000, AAC_RATE]);
    audio.next = 0;
    audio.last = null;
    await yt.load();
    same('and plays it', held(tvAudio), [[0, round(2 * aac.seconds)]]);
    el._time = 7;
    same('from which the speed can change again', [await yt.change(2), tvAudio._clock], ['done', AAC_RATE]);
  }
  {
    // A video that began at another speed: YouTube's audio SourceBuffer is the app's own.
    const { env, yt, ms, el, tvVideo, heard } = await begin({ speed: 1.5 });
    same('a video begun at 1.5x has no audio of the TV (precondition)', [ms._sbs.length, env.sinks.length], [1, 1]);
    el._time = 4;
    heard.length = 0;
    same('its speed changes in place', await yt.change(1.25), 'done');
    same('YouTube hears both SourceBuffers', heard, ['video updateend', 'audio updateend']);
    await yt.load();
    same('it plays on at the new one', [round(el.currentTime), held(tvVideo), env.sinks[1].speed, env.sinks[1].pushed.length], [6, [[4, 12]], 1.25, 1000]);
    same('but not to 1x: that takes the audio of the TV', env.hook.changeSpeed(el, 1, yt.seek), null);
    same('no error', [env.errors, env.lost], [[], []]);
  }

  // --- What YouTube is left with ----------------------------------------------
  {
    // A speed picked in YouTube's menu at 1x: its player sets the rate of the <video> itself.
    const { yt, el } = await begin();
    el.playbackRate = 1.5;
    same('a rate YouTube has set is off the TV with the change', [el._rate, await yt.change(1.5), el._rate, el.playbackRate], [1.5, 'done', 1, 1.5]);
    same('and still is back at 1x', [await yt.change(1), el._rate, el.playbackRate], ['done', 1, 1]);
  }
  for (const oldDuration of [false, true]) {
    const chromium = oldDuration ? 'old' : 'new';
    const { env, yt, el, ms, video, audio, tvVideo } = await begin({ oldDuration });
    // All of it was there: each piece after the change makes it as long as it was, and so does the silence.
    video.load(8);
    audio.load(4);
    await env.tv.settle();
    el._time = 7;
    const { heard } = yt;
    const update = ['video updatestart', 'video update', 'video updateend'];
    for (const [speed, pieces, cuts] of [[1.5, 2, 2], [0.5, 10, 0], [1, 2, 2]]) {
      await yt.change(speed);
      heard.length = 0;
      const removed = tvVideo.removes.length;
      video.load(pieces);
      await env.tv.settle();
      const forVideo = heard.filter((event) => event.indexOf('video') === 0);
      same(`YouTube hears its own updates only (${speed}x, ${chromium} Chromium)`, forVideo, [].concat(...new Array(2 * pieces).fill(update)));
      same(`while the length is put right after each piece (${speed}x, ${chromium} Chromium)`, [round(ms._dur), tvVideo.removes.length - removed], [round(LENGTH / speed), oldDuration ? cuts : 0]);
      same(`which its sound waits for too when it plays that (${speed}x, ${chromium} Chromium)`, heard.filter((event) => forVideo.indexOf(event) === -1), oldDuration && speed === 1 ? ['audio updateend', 'audio updateend'] : []);
      el._time = 12 / speed;
    }
    same(`no error (${chromium} Chromium)`, [env.errors, env.lost], [[], []]);
  }
  {
    // What YouTube asks for while the app shortens the video.
    const g = await gated({ oldDuration: true });
    g.sb.appendBuffer(FORMATS.opus.piece(1));
    await g.tv.settle();
    g.heard.length = 0;
    g.ms.duration = 15;
    g.gate.claim();
    same('a removal of the app\'s own is an update for YouTube', [g.gate.busy(), g.gate.updating()], [true, true]);
    g.gate.abort(() => g.sb.abort());
    same('an abort in it waits', [g.sb.aborts, g.heard], [0, []]);
    await g.tv.settle();
    same('until it is over, which YouTube hears', [g.sb.aborts, g.heard, g.gate.updating(), held(g.sb)], [1, ['updateend'], false, [[10, 15]]]);
    g.gate.claim();
    g.heard.length = 0;
    g.sb.appendBuffer(FORMATS.opus.piece(0));
    await g.tv.settle();
    same('with nothing removed nothing is held back', g.heard, ['updatestart', 'update', 'updateend']);
    g.heard.length = 0;
    g.sb.appendBuffer(FORMATS.opus.piece(0));
    await g.tv.settle(1);
    g.sb.abort();
    g.ms.duration = 13;
    g.gate.claim();
    await g.tv.settle(1);
    same('the late end of an update cut short before it is not the end of it', [g.gate.updating(), g.heard], [true, ['updatestart']]);
    await g.tv.settle();
    same('which comes once, with no other abort', [g.gate.updating(), g.heard, g.sb.aborts], [false, ['updatestart', 'updateend'], 2]);
    g.ms.duration = 12;
    g.gate.claim();
    g.gate.shut = true;
    g.heard.length = 0;
    const idle = g.gate.idle();
    await g.tv.settle();
    await idle;
    g.gate.shut = false;
    same('a change that starts in it waits for it', [g.heard, g.gate.updating(), held(g.sb)], [[], false, [[0, 12]]]);
    g.sb.appendBuffer(FORMATS.opus.piece(0));
    await g.tv.settle();
    same('and YouTube hears its next update whole', g.heard, ['updatestart', 'update', 'updateend']);
  }
  {
    // A last piece that goes on a little past the length YouTube set.
    const { env, yt, el, ms, video } = await begin();
    ms.duration = 59.9;
    video.load(7);
    await env.tv.settle();
    el._time = 48;
    await yt.change(1.5);
    video.load(1);
    await env.tv.settle();
    same('the length is right before the last piece', round(ms.duration), 59.9);
    video.load(3);
    await env.tv.settle();
    same('and with it no longer than that piece', [round(ms._dur), round(ms.duration)], [40, 60]);
    // YouTube tells the end before it has seen that the pieces are gone.
    await yt.change(1.75);
    ms.endOfStream();
    await env.tv.settle();
    same('the end is told right after a change (precondition)', [ms.readyState, ms.ends], ['ended', 1]);
    video.load(1);
    await env.tv.settle();
    same('the length stays when loading goes on after that', [ms.readyState, round(ms.duration)], ['open', 60]);
  }
  for (const oldDuration of [false, true]) {
    // Silence that is laid once the video has its last update.
    const chromium = oldDuration ? 'old' : 'new';
    const { env, yt, el, ms, video, audio, tvAudio } = await begin({ oldDuration });
    audio.load(4);
    await env.tv.settle();
    el._time = 7;
    await yt.change(1.5);
    const laid = tvAudio.appends.length;
    video.sb.appendBuffer(avc.piece(2));
    await env.tv.settle();
    same(`silence that comes after the picture leaves the length right too (${chromium} Chromium)`, [tvAudio.appends.length - laid, round(ms.duration)], [1, 60]);
    same(`and YouTube free to go on (${chromium} Chromium)`, [video.sb.updating, yt.heard[yt.heard.length - 1]], [false, 'video updateend']);
  }
  {
    // Chromium up to 86 goes to the new end first, and says that the video has ended.
    const { env, yt, el } = await begin({ oldDuration: true });
    el._time = 50;
    const seen = [];
    const change = env.hook.changeSpeed(el, 1.5, yt.seek);
    let native = false;
    for (let i = 0; i < 30; i++) {
      seen.push(el.ended);
      native = native || el._time >= el._ms._dur;
      await env.tv.settle(1);
    }
    await change;
    same('late in the video its end is not told during the change', [native, seen.includes(true), el.ended, el.currentTime], [true, false, false, 50]);
  }
  {
    const { env, yt, el, video, audio } = await begin();
    for (const speed of [1.5, 1.75]) {
      for (const tr of [video, audio]) { tr.sb.appendWindowEnd = 45; tr.sb.appendWindowStart = 6; }
      const change = env.hook.changeSpeed(el, speed, yt.seek);
      for (const tr of [video, audio]) tr.sb.abort();
      await env.tv.settle();
      await change;
      same(`an abort during the change opens the append windows, as any does (to ${speed}x)`, [video, audio].map((tr) => [tr.sb.appendWindowStart, tr.sb.appendWindowEnd]), [[0, Infinity], [0, Infinity]]);
    }
  }
  {
    // A player that loads in the very jump.
    const { env, el, video, audio, ...rest } = await begin();
    const seek = (time) => {
      rest.yt.seek(time);
      if (time !== 7) return;
      video.sb.appendBuffer(avc.piece(1));
      audio.sb.appendBuffer(opus.piece(0));
    };
    el._time = 7;
    rest.yt.heard.length = 0;
    const change = env.hook.changeSpeed(el, 1.5, seek);
    await env.tv.settle();
    await change;
    const heard = ['updatestart', 'update', 'updateend'];
    for (const kind of ['video', 'audio']) {
      same(`what YouTube sends in the jump ends once (${kind})`, rest.yt.heard.filter((e) => e.indexOf(kind) === 0), heard.map((e) => `${kind} ${e}`));
    }
  }
  {
    // YouTube's calls that wait for the silence.
    const warned = [];
    const unheard = [];
    const { warn } = console;
    console.warn = (text, e) => { warned.push(e.message); };
    const onUnheard = (e) => { unheard.push(e.message); };
    process.on('unhandledRejection', onUnheard);
    const laying = async (from = 7) => {
      const b = await begin();
      b.audio.load(4);
      await b.env.tv.settle();
      b.el._time = from;
      await b.yt.change(1.5);
      b.video.load(1);
      if (from === 5) {
        // There is silence for that one from the change: what comes after it goes on from there.
        await b.env.tv.settle();
        b.video.load(1);
      }
      for (let i = 0; i < 20 && !(b.tvAudio._run && !b.tvVideo._run); i++) await b.env.tv.settle(1);
      t('silence is laid while the video is not updated (precondition)', !!b.tvAudio._run && !b.tvVideo._run);
      return b;
    };
    const twice = await laying();
    twice.ms.endOfStream();
    twice.ms.endOfStream();
    await twice.env.tv.settle();
    same('the end told twice meanwhile is one end', [twice.ms.readyState, twice.ms.ends, warned.splice(0)], ['ended', 1, []]);
    const loads = await laying(5);
    loads.video.sb.appendBuffer(FORMATS.avc.piece(3));
    await loads.env.tv.settle();
    same('silence that ends while the video loads on leaves the length to that', [round(loads.ms.duration), loads.env.lost, unheard.splice(0)], [60, [], []]);
    const short = await laying();
    short.ms.duration = 5;
    await short.env.tv.settle();
    same('a length the TV refuses then is logged', [round(short.ms.duration), warned.splice(0)], [60, ['InvalidStateError: a frame starts after it']]);
    await short.yt.load();
    same('and silence is laid on', [short.env.lost, round(short.tvAudio._held[short.tvAudio._held.length - 1][1])], [[], 13.34]);
    const longer = await laying();
    longer.ms.duration = 57;
    longer.video.sb.appendBuffer(FORMATS.avc.piece(5));
    await longer.env.tv.settle();
    same('a length set meanwhile is there after a piece that came in between', [round(longer.ms.duration), round(longer.ms._dur)], [57, 38]);
    const plain = await begin();
    plain.video.sb.appendBuffer(FORMATS.avc.piece(4));
    let refused = null;
    try { plain.ms.endOfStream(); } catch (e) { refused = e.name; }
    same('with no silence the TV answers itself', refused, 'InvalidStateError');
    await plain.env.tv.settle();
    console.warn = warn;
    process.removeListener('unhandledRejection', onUnheard);
  }

  // --- When it takes a reload ----------------------------------------------
  {
    const { env, yt, el } = await begin({ quick: false });
    same('without the setting there is no change in place', env.hook.changeSpeed(el, 1.5, yt.seek), null);
    same('and YouTube has the plain SourceBuffers', [Object.keys(yt.tvVideo).includes('appendBuffer'), Object.keys(yt.tvAudio).includes('appendBuffer'), Object.keys(yt.ms).includes('endOfStream')], [false, false, false]);
  }
  {
    const refused = [];
    const { env, yt, ms, el } = await begin({ refuses: (audio, video, speed) => { refused.push([audio, video, speed]); return speed === 2; } });
    const none = (speed) => env.hook.changeSpeed(el, speed, yt.seek) === null;
    same('nor for formats that are not for the speed', [none(2), refused], [true, [[opus.mime, avc.mime, 2]]]);
    same('nor to the speed it has', none(1), true);
    el._time = LENGTH;
    same('nor at the end of the video', none(1.5), true);
    el._time = 7;
    el.error = { code: 3 };
    same('nor after an error', none(1.5), true);
    el.error = null;
    ms._dur = Infinity;
    same('nor in a live stream', none(1.5), true);
    ms._dur = LENGTH;
    ms.duration = LENGTH;
    yt.video.sb.changeType(FORMATS.vp9.mime);
    same('nor in another format before its init has come', none(1.5), true);
    yt.video.sb.changeType(avc.mime);
    yt.video.sb.appendBuffer(avc.init());
    await env.tv.settle();
    yt.audio.sb.changeType(FORMATS.aac.mime);
    same('of the sound either', none(1.5), true);
    yt.audio.sb.changeType(opus.mime);
    yt.audio.sb.appendBuffer(opus.init());
    await env.tv.settle();
    const off = await begin();
    await off.yt.change(1.5);
    off.audio.sb.changeType(FORMATS.aac.mime);
    same('nor off 1x', off.env.hook.changeSpeed(off.el, 2, off.yt.seek), null);
    same('nor for a <video> with no such stream', env.hook.changeSpeed(new env.win.HTMLVideoElement(), 1.5, yt.seek), null);
    same('otherwise there is (control)', await yt.change(1.5), 'done');
    const fresh = await setup();
    const early = play(fresh, avc, opus);
    early.ms.duration = LENGTH;
    same('nor before the video has begun to load', fresh.hook.changeSpeed(early.el, 1.5, early.seek), null);
    const surround = await setup();
    const other = play(surround, avc, { ...aac, init: () => mp4Init({ entry: aacEntry(6, [0x12, 0x30]) }) });
    await other.start();
    same('nor for sound there is no silence for', surround.hook.changeSpeed(other.el, 1.5, other.seek), null);
  }

  // --- When it fails -------------------------------------------------------
  {
    const { env, yt, el, tvVideo, tvAudio } = await begin();
    tvVideo.refuse = true;
    const failed = await yt.change(1.5);
    same('a TV that refuses the init', [failed.message, failed.gone], ['the TV refused the data', false]);
    same('leaves it to a reload', [env.sinks.length, env.lost.length, env.hook.changeSpeed(el, 1.75, yt.seek)], [0, 0, null]);
    same('and gets nothing more', [tvAudio.appends.length > 0, env.tv.waiting()], [true, 0]);
  }
  {
    const { env, yt, el, video, tvAudio } = await begin();
    el._time = 7;
    await yt.change(1.5);
    tvAudio.refuse = true;
    video.load(2);
    await env.tv.settle();
    same('silence that is refused later is told once', env.lost.map(([video2, e]) => [video2 === el, e.message]), [[true, 'the TV refused the data']]);
    same('and no more changes are made', env.hook.changeSpeed(el, 1.75, yt.seek), null);
  }
  {
    const { env, yt, el, video, tvVideo } = await begin();
    const change = env.hook.changeSpeed(el, 1.5, yt.seek);
    const result = change.then(() => 'done', (e) => [e.message, e.gone]);
    await env.tv.settle(1);
    change.giveUp();
    await env.tv.settle();
    same('a change that is given up ends', await result, ['given up', false]);
    same('before anything is at the new speed', [env.sinks.length, yt.seeks, tvVideo.appends.length, video.sb.updating], [0, [], 9, true]);
  }
  for (const steps of [0, 1, 3, 5, 7, 0.5, 1.5, 3.5]) {
    const { env, yt, el } = await begin({ silentClose: steps % 1 > 0 });
    const change = env.hook.changeSpeed(el, 1.5, yt.seek).then(() => 'done', (e) => e.gone);
    await env.tv.settle(Math.floor(steps));
    const next = play(env, vp9, aac);
    el.src = next.el.src;
    await env.tv.settle();
    same(`another video during the change ends it (after ${Math.floor(steps)} steps${steps % 1 ? ', nothing more heard' : ''})`, [await change, env.lost], [true, []]);
    same(`with the old one closed (after ${Math.floor(steps)} steps${steps % 1 ? ', nothing more heard' : ''})`, [yt.ms.readyState, yt.seeks], ['closed', []]);
  }
  {
    // At every step of the change, on an old Chromium too, where putting the length right takes updates.
    const wrong = [];
    let ended = 0;
    for (const how of ['another video', 'given up']) {
      for (let steps = 0; steps < 30; steps++) {
        const { env, yt, el, video, audio } = await begin({ oldDuration: true });
        video.load(8);
        audio.load(4);
        await env.tv.settle();
        el._time = 7;
        const change = env.hook.changeSpeed(el, 1.5, yt.seek);
        const result = change.then(() => 'done', (e) => e.message);
        await env.tv.settle(steps);
        if (env.sinks.length) break;
        ended++;
        if (how === 'given up') change.giveUp();
        else el.src = play(env, vp9, aac).el.src;
        await env.tv.settle();
        if (await result === 'done' || env.sinks.length || yt.seeks.length || env.lost.length) wrong.push([how, steps, env.sinks.length, yt.seeks]);
      }
    }
    same('a change that is left does nothing more, wherever it was', [ended > 20, wrong], [true, []]);
  }
  {
    // At every step while silence is laid, with some to take out next.
    const lost = [];
    for (let steps = 1; steps < 40; steps++) {
      const { env, yt, el, video, audio, tvVideo } = await begin();
      el._time = 7;
      await yt.change(1.5);
      video.load(8);
      audio.load(4);
      await env.tv.settle();
      tvVideo._held = [[24, tvVideo._held[0][1]]];
      video.load(2);
      await env.tv.settle(steps);
      el.src = play(env, vp9, aac).el.src;
      await env.tv.settle();
      if (env.lost.length) lost.push(steps);
    }
    same('nor is a video that is left then a failure', lost, []);
  }
  {
    const { env, yt, el } = await begin();
    el._time = 7;
    await yt.change(1.5);
    await yt.load();
    yt.video.load(2);
    el.src = '';
    await env.tv.settle();
    same('a video left with silence under way is no failure', [env.lost, env.errors, env.closed], [[], [], 1]);
  }
});
