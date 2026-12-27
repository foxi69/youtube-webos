/**
 * The playback speed's audio engine (src/speed/audio-engine.js) on a fake
 * TV: a WebAudio clock moved by hand, a decoder that answers at once, and a
 * <video> whose clock runs `speed` times as fast as the audio's.
 *
 * Every decoded sample carries its own content time (the video position it
 * belongs to), and the stretch keeps sample values, so what the engine
 * queued can be checked against the picture: a queued sample played at
 * audio time T must hold the content the video shows at T. The queue must
 * also have no gaps or overlaps, stop at once on a pause, a stall or a seek,
 * start again in step, hold a slowly drifting clock in step, and keep only a
 * few seconds of decoded audio.
 *
 * Audio the player removes and sends again must be heard from the new data:
 * there the frames carry a version (push()'s third argument), which their
 * right channel plays, so old and new audio of the same time can be told apart.
 *
 * Usage: node bench/speed-engine-test.cjs
 */
const path = require('path');
const { pathToFileURL } = require('url');
const { createReporter } = require('./harness.cjs');

const ENGINE = pathToFileURL(path.resolve(__dirname, '../src/speed/audio-engine.js')).href;

const { t, run: runTest } = createReporter();

const RATE = 48000;
const FRAME = 1024;
const TICK_S = 0.05;
const CFG = { codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, description: new Uint8Array([0x11, 0x90]) };

/** A fake TV around one engine. */
function setup(AudioEngine, { speed = 1.5, start = 0, videoRate = 1, errors = [], ctxRate = RATE, pcmRate = RATE, interleaved = false } = {}) {
  const frameS = FRAME / pcmRate;
  const ctx = {
    currentTime: 10,
    sampleRate: ctxRate,
    state: 'running',
    destination: {},
    sources: [],
    createGain: () => ({ gain: { value: 1 }, connect() { } }),
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { length, sampleRate, numberOfChannels: channels, data, copyToChannel(src, c) { data[c].set(src); } };
    },
    createBufferSource() {
      const node = {
        buffer: null,
        connect() { },
        start(when) { node.when = when; },
        stop(at) { node.stoppedAt = at; },
        onended: null
      };
      ctx.sources.push(node);
      return node;
    },
    close() { ctx.state = 'closed'; }
  };
  let tickFn = null;
  let cleared = false;
  const win = {
    AudioContext: function AudioContext() { return ctx; },
    setInterval: (fn) => { tickFn = fn; return 1; },
    clearInterval: () => { cleared = true; }
  };

  // Decodes at once: frame k of the stream holds its own content time. With
  // hold.on the outputs wait, in order, for release(), as a real decoder's
  // come later; reset() and close() drop those still waiting, as WebCodecs does,
  // but with hold.leaky they come out all the same.
  const decoded = [];
  const inputs = [];
  const decoders = [];
  const hold = { on: false, leaky: false, waiting: [] };
  const release = (n = hold.waiting.length) => hold.waiting.splice(0, n).forEach((w) => {
    if (hold.leaky || w.epoch === w.decoder.epoch) w.decoder.output(w.data);
  });
  class Decoder {
    static isConfigSupported(cfg) { return Promise.resolve({ supported: cfg.codec !== 'ac-3' }); }
    constructor({ output, error }) {
      this.output = output;
      this.error = error;
      this.state = 'unconfigured';
      this.epoch = 0;
      decoders.push(this);
    }
    configure(cfg) {
      this.state = 'configured';
      this.cfg = cfg;
    }
    reset() { this.state = 'unconfigured'; this.epoch++; }
    close() { this.state = 'closed'; this.epoch++; }
    decode(chunk) {
      const version = chunk.bytes[0];
      decoded.push(chunk.timestamp);
      inputs.push({ ts: chunk.timestamp, version, decoder: this });
      const t0 = chunk.timestamp / 1e6;
      const data = {
        timestamp: chunk.timestamp,
        sampleRate: pcmRate,
        numberOfFrames: FRAME,
        numberOfChannels: 2,
        format: interleaved ? 'f32' : 'f32-planar',
        copyTo(buf, { planeIndex }) {
          if (interleaved) {
            // As Chromium 94: no conversion, whatever format is asked for.
            if (buf.length < FRAME * 2) throw new Error('destination is not large enough');
            for (let i = 0; i < FRAME * 2; i++) buf[i] = (t0 + (i >> 1) / pcmRate) * (i & 1 ? -1 : 1);
            return;
          }
          if (planeIndex && version) buf.fill(version);
          else for (let i = 0; i < FRAME; i++) buf[i] = (t0 + i / pcmRate) * (planeIndex ? -1 : 1);
        },
        closed: 0,
        close() { data.closed++; }
      };
      if (hold.on) hold.waiting.push({ decoder: this, epoch: this.epoch, data });
      else this.output(data);
    }
  }
  // As EncodedAudioChunk: its bytes only by copyTo(), no `data`.
  class Chunk {
    constructor({ type, timestamp, duration, data }) {
      Object.assign(this, { type, timestamp, duration, bytes: data.slice(), byteLength: data.byteLength });
    }
    copyTo(dest) { dest.set(this.bytes); }
  }

  const listeners = {};
  const video = {
    currentTime: start,
    paused: false,
    addEventListener: (type, fn) => { listeners[type] = fn; },
    removeEventListener: (type) => { delete listeners[type]; },
    fire: (type) => listeners[type] && listeners[type]()
  };

  const engine = new AudioEngine({
    win,
    speed,
    onError: (e) => errors.push(e),
    codecs: { AudioDecoder: Decoder, EncodedAudioChunk: Chunk }
  });
  engine.attachVideo(video);

  /** The video's frames for `from` to `to` seconds of content, as the SourceBuffer hands them over. */
  const push = (from, to, version = 0) => {
    const chunks = [];
    for (let k = Math.round(from / frameS); k * frameS < to; k++) {
      chunks.push({ pts: k * frameS, duration: frameS, data: new Uint8Array([version, 0, 0, 0]), key: true });
    }
    engine.push(chunks);
  };

  /** `seconds` of audio clock: the video moves `speed * videoRate` times as far, unless paused or frozen. */
  const run = (seconds, { frozen = false } = {}) => {
    const n = Math.round(seconds / TICK_S);
    for (let i = 0; i < n; i++) {
      ctx.currentTime += TICK_S;
      if (!video.paused && !frozen) video.currentTime += TICK_S * speed * videoRate;
      tickFn();
    }
  };

  /**
   * Like run(), but currentTime shows the video's position only every few
   * ticks (`steps`, used in turn), as on webOS 4-6 (#97): in between it stays
   * on the last value while the picture plays on. Start it on a fresh setup.
   */
  let trueT = start;
  let sinceShown = 0;
  let step = 0;
  const runSteps = (seconds, steps, { frozen = false } = {}) => {
    const n = Math.round(seconds / TICK_S);
    for (let i = 0; i < n; i++) {
      ctx.currentTime += TICK_S;
      if (!video.paused && !frozen) trueT += TICK_S * speed;
      if (++sinceShown >= steps[step % steps.length]) {
        video.currentTime = trueT;
        sinceShown = 0;
        step++;
      }
      tickFn();
    }
  };

  return { engine, ctx, video, push, run, runSteps, trueTime: () => trueT, decoded, inputs, hold, release, decoders, errors, win, cleared: () => cleared };
}

/** The live queue: sources not stopped, by start time. */
// A source told to stop later still plays until then.
const live = (ctx) => ctx.sources.filter((s) => s.stoppedAt === undefined || s.stoppedAt > ctx.currentTime)
  .sort((a, b) => a.when - b.when);
/** Every source stopped, now: a stop put off to later would still be heard. */
const stoppedNow = (ctx) => ctx.sources.every((s) => s.stoppedAt !== undefined && s.stoppedAt <= ctx.currentTime);

/**
 * How far the queued content is from the picture: for each queued sample,
 * |its content time - the video's time when it plays|, skipping `skip` s
 * after each restart (the stretch fades its first frame in from silence).
 * The video time at audio time T is `video(T)`.
 */
function offsets(sources, video, { skip = 0.06 } = {}) {
  const out = [];
  let prevEnd = null;
  let restart = null;
  for (const s of sources) {
    if (prevEnd === null || Math.abs(s.when - prevEnd) > 1e-6) restart = s.when;
    const ch = s.buffer.data[0];
    for (let i = 0; i < ch.length; i += 64) {
      const at = s.when + i / s.buffer.sampleRate;
      if (at - restart < skip) continue;
      out.push(Math.abs(ch[i] - video(at)));
    }
    prevEnd = s.when + s.buffer.length / s.buffer.sampleRate;
  }
  return out;
}

const max = (a) => a.reduce((m, v) => Math.max(m, v), 0);
/** Every offset under `limit`, and at least one measured (none would prove nothing). */
const within = (off, limit) => off.length > 0 && max(off) < limit;

/** What was seen, each thing once, in order: '1' is version 1 all the way. */
const seen = (keys) => [...new Set(keys)].join(' ');

/**
 * The decoded audio the engine holds for [from, to), sample by sample: '-'
 * none, '2' version 2 once, '1+2' both on top of each other, '?' a sample of
 * another time than its block says.
 */
function pcmIn(engine, from, to, rate) {
  const keys = [];
  for (let i = Math.round(from * rate); i < Math.round(to * rate); i++) {
    const here = [];
    for (const p of engine.pcm) {
      const at = i - Math.round(p.t * p.rate);
      if (at < 0 || at >= p.n) continue;
      here.push(Math.abs(p.ch[0][at] - i / rate) < 1e-4 ? p.ch[1][at] : '?');
    }
    keys.push(here.join('+') || '-');
  }
  return seen(keys);
}

/**
 * What is heard while the picture shows [from, to), every 10 ms: '-' silence,
 * '2' version 2 in step with the picture (within 60 ms), 'off' another time,
 * 'mix' two versions blended. `at(c)` is the audio time the picture shows c.
 */
function heardIn(ctx, from, to, at) {
  const keys = [];
  for (let i = 0; from + i * 0.01 < to; i++) {
    const c = from + i * 0.01;
    const T = at(c);
    const s = ctx.sources.find((x) => x.when <= T && T < x.when + x.buffer.length / x.buffer.sampleRate &&
      (x.stoppedAt === undefined || x.stoppedAt > T));
    if (!s) {
      keys.push('-');
      continue;
    }
    const n = Math.floor((T - s.when) * s.buffer.sampleRate);
    const version = s.buffer.data[1][n];
    if (Math.abs(s.buffer.data[0][n] - c) > 0.06) keys.push('off');
    else keys.push(Math.abs(version - Math.round(version)) < 0.02 ? Math.round(version) : 'mix');
  }
  return seen(keys);
}

runTest(async () => {
  const { AudioEngine } = await import(ENGINE);
  const tick = () => new Promise((r) => setImmediate(r));

  // ---- Steady playback, at each speed ----
  // Opus comes out of the decoder with its channels interleaved.
  for (const [speed, interleaved] of [[0.5], [1.25], [2], [1.5, true]]) {
    const env = setup(AudioEngine, { speed, interleaved });
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    const c0 = env.ctx.currentTime;
    const v0 = env.video.currentTime;
    env.run(6);
    const q = env.ctx.sources;
    t(`${speed}x${interleaved ? ' interleaved' : ''}: audio is queued`, q.length > 20, q.length);
    let gaps = 0;
    for (let i = 1; i < q.length; i++) {
      if (Math.abs(q[i].when - (q[i - 1].when + q[i - 1].buffer.length / RATE)) > 1e-6) gaps++;
    }
    t(`${speed}x${interleaved ? ' interleaved' : ''}: the buffers follow each other with no gap or overlap`, gaps === 0, `${gaps} gaps`);
    const ahead = q[q.length - 1].when + q[q.length - 1].buffer.length / RATE - env.ctx.currentTime;
    t(`${speed}x${interleaved ? ' interleaved' : ''}: about 0.4 s queued ahead, no more`, ahead > 0.3 && ahead < 0.6, ahead.toFixed(3));
    // The video at audio time T: where it was at c0, plus speed x the time since.
    const off = offsets(q, (T) => v0 + (T - c0) * speed);
    t(`${speed}x${interleaved ? ' interleaved' : ''}: every queued sample is the content the picture shows then (within 60 ms)`,
      off.length > 1000 && within(off, 0.06), `max ${max(off).toFixed(3)} s over ${off.length}`);
    t(`${speed}x${interleaved ? ' interleaved' : ''}: both channels`, q.every((s) => s.buffer.data[1].every((v, i) => v === -s.buffer.data[0][i])));
    t(`${speed}x${interleaved ? ' interleaved' : ''}: no error`, env.errors.length === 0, env.errors.map(String).join());
    env.engine.destroy();
  }

  // ---- Decoded audio at another rate than the AudioContext's (#97) ----
  // webOS 4-6 decode YouTube's AAC at 44.1 kHz while the context runs at
  // 48 kHz. Buffers at 44.1 kHz were resampled by the browser one by one, and
  // every boundary hissed: the engine must hand over buffers at the context's
  // rate, still back to back and in step with the picture.
  for (const [pcmRate, ctxRate] of [[44100, 48000], [48000, 44100]]) {
    const env = setup(AudioEngine, { speed: 1.25, pcmRate, ctxRate });
    env.engine.configure({ ...CFG, sampleRate: pcmRate });
    await tick();
    env.push(0, 30);
    const c0 = env.ctx.currentTime;
    const v0 = env.video.currentTime;
    env.run(4);
    const q = env.ctx.sources;
    const rates = new Set(q.map((s) => s.buffer.sampleRate));
    t(`${pcmRate} Hz audio, ${ctxRate} Hz context: every buffer is at the context's rate`,
      q.length > 20 && rates.size === 1 && rates.has(ctxRate), `${q.length} buffers at ${[...rates].join(', ')} Hz`);
    let gaps = 0;
    for (let i = 1; i < q.length; i++) {
      if (Math.abs(q[i].when - (q[i - 1].when + q[i - 1].buffer.length / ctxRate)) > 1e-6) gaps++;
    }
    t(`${pcmRate} Hz audio, ${ctxRate} Hz context: the buffers follow each other with no gap or overlap`, gaps === 0, `${gaps} gaps`);
    const off = offsets(q, (T) => v0 + (T - c0) * 1.25);
    t(`${pcmRate} Hz audio, ${ctxRate} Hz context: every queued sample is the content the picture shows then (within 60 ms)`,
      off.length > 1000 && within(off, 0.06), `max ${max(off).toFixed(3)} s over ${off.length}`);
    t(`${pcmRate} Hz audio, ${ctxRate} Hz context: no error`, env.errors.length === 0, env.errors.map(String).join());
    env.engine.destroy();
  }

  // ---- Pause, then play on ----
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(2);
    env.video.paused = true;
    env.video.fire('pause');
    const stopped = stoppedNow(env.ctx);
    const count = env.ctx.sources.length;
    env.run(1);
    t('pause: everything queued stops at once, nothing new while paused', stopped && env.ctx.sources.length === count,
      `${env.ctx.sources.filter((s) => s.stoppedAt === undefined).length} still on, ${env.ctx.sources.length - count} new`);
    env.video.paused = false;
    env.video.fire('playing');
    const c0 = env.ctx.currentTime;
    const v0 = env.video.currentTime;
    env.run(2);
    const q = live(env.ctx).filter((s) => s.when >= c0);
    const off = offsets(q, (T) => v0 + (T - c0) * 1.5);
    t('play on: the audio starts again in step', q.length > 5 && within(off, 0.08), `max ${max(off).toFixed(3)} s`);
    env.engine.destroy();
  }

  // ---- A seek ----
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 10);
    env.run(2);
    env.video.fire('seeking');
    const stopped = stoppedNow(env.ctx);
    env.video.currentTime = 60;
    env.push(55, 75);
    env.video.fire('playing');
    const c0 = env.ctx.currentTime;
    env.run(2);
    const q = live(env.ctx).filter((s) => s.when >= c0);
    // The anchor waits for the first real movement, one tick after c0.
    const off = offsets(q, (T) => 60 + (T - c0) * 1.5);
    t('seek: the old audio stops at once', stopped);
    t('seek: the audio picks up at the new position', q.length > 5 && within(off, 0.12), `max ${max(off).toFixed(3)} s`);
    t('seek: the new position is decoded, not the whole archive',
      env.decoded.some((us) => us / 1e6 > 59) && !env.decoded.some((us) => us / 1e6 > 66), `${env.decoded.length} decoded`);
    env.engine.destroy();
  }

  // ---- Two jumps in quick succession ----
  // The browser sends 'waiting' for the first only: the picture still stands
  // on the new position, waiting for data, when 'seeking' comes again.
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 90);
    env.run(2);
    env.video.currentTime = 40;
    env.video.fire('seeking');
    env.video.fire('waiting');
    env.run(0.1, { frozen: true });
    env.video.currentTime = 60;
    env.video.fire('seeking');
    const count = env.ctx.sources.length;
    env.run(0.5, { frozen: true });
    t('two quick jumps: nothing is played before the picture moves', env.ctx.sources.length === count, String(env.ctx.sources.length - count));
    const c0 = env.ctx.currentTime;
    env.run(2);
    const q = live(env.ctx).filter((s) => s.when >= c0);
    const off = offsets(q, (T) => 60 + (T - c0) * 1.5);
    t('two quick jumps: the audio starts in step with the picture', q.length > 5 && within(off, 0.12), `max ${max(off).toFixed(3)} s`);
    env.engine.destroy();
  }

  // ---- A stall without a pause event ----
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(2);
    env.run(0.3, { frozen: true });
    const stopped = stoppedNow(env.ctx);
    const c0 = env.ctx.currentTime;
    const v0 = env.video.currentTime;
    env.run(2);
    const q = live(env.ctx).filter((s) => s.when >= c0);
    const off = offsets(q, (T) => v0 + (T - c0) * 1.5);
    t('stall: the queue stops instead of running ahead of a frozen picture', stopped);
    t('stall: the audio comes back in step when the picture moves', q.length > 5 && within(off, 0.12),
      `max ${max(off).toFixed(3)} s`);
    env.engine.destroy();
  }

  // ---- A video clock that moves in steps (webOS 4-6, #97) ----
  // currentTime changes every 4 to 9 ticks (0.2-0.45 s), as photographed on a
  // webOS 4 TV: that is no stall and no jump, the audio must play on.
  const STEPS = [4, 7, 5, 9, 6, 8];
  for (const speed of [1.25, 1.5]) {
    const env = setup(AudioEngine, { speed });
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    const c0 = env.ctx.currentTime;
    const v0 = env.trueTime();
    env.runSteps(10, STEPS);
    const q = env.ctx.sources;
    const stops = q.filter((s) => s.stoppedAt !== undefined).length;
    t(`steps ${speed}x: the engine saw the clock's steps`, env.engine.clockGaps.length > 0 &&
      env.engine.clockGaps.every((g) => STEPS.includes(g)), env.engine.clockGaps.join());
    t(`steps ${speed}x: audio is queued`, q.length > 50, q.length);
    t(`steps ${speed}x: nothing is cut`, stops === 0, `${stops} buffers stopped`);
    const off = offsets(q, (T) => v0 + (T - c0) * speed);
    t(`steps ${speed}x: every queued sample is the content the picture shows then (within 60 ms)`,
      off.length > 1000 && within(off, 0.06), `max ${max(off).toFixed(3)} s over ${off.length}`);
    env.engine.destroy();
  }
  {
    // How long a frozen clock may last: from the median of its last steps.
    const env = setup(AudioEngine);
    const limit = (gaps) => {
      env.engine.clockGaps = gaps;
      return env.engine.stallTicks();
    };
    t('stall limit: 20 ticks (1 s) until 3 steps are seen', limit([]) === 20 && limit([1, 1]) === 20, limit([1, 1]));
    t('stall limit: 4 ticks (0.2 s) on a clock that moves every tick', limit([1, 1, 1]) === 4 && limit([1, 2, 1]) === 4,
      limit([1, 2, 1]));
    t('stall limit: 3 times the median step', limit([6, 7, 30]) === 21 && limit([4, 9, 5, 9, 6]) === 18,
      `${limit([6, 7, 30])} ${limit([4, 9, 5, 9, 6])}`);
    t('stall limit: never more than 40 ticks (2 s)', limit([14, 14, 30]) === 40 && limit([13, 13, 30]) === 39,
      `${limit([14, 14, 30])} ${limit([13, 13, 30])}`);
    env.engine.destroy();
  }
  {
    // The control: on that clock a real stall still stops the audio, later.
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.runSteps(4, STEPS);
    const before = env.ctx.sources.filter((s) => s.stoppedAt !== undefined).length;
    env.runSteps(0.5, STEPS, { frozen: true });
    const early = stoppedNow(env.ctx);
    env.runSteps(1.5, STEPS, { frozen: true });
    const stopped = stoppedNow(env.ctx);
    const c0 = env.ctx.currentTime;
    const v0 = env.trueTime();
    env.runSteps(3, STEPS);
    const q = live(env.ctx).filter((s) => s.when >= c0);
    const off = offsets(q, (T) => v0 + (T - c0) * 1.5);
    t('steps stall: playing in steps cut nothing before it', before === 0, `${before} stopped`);
    t('steps stall: a freeze as long as a few steps is not cut yet', !early);
    t('steps stall: a freeze of 2 s is', stopped);
    t('steps stall: the audio comes back in step', q.length > 5 && within(off, 0.12), `max ${max(off).toFixed(3)} s`);
    env.engine.destroy();
  }

  // ---- The video clock runs 3% fast or slow: soft corrections keep it in step ----
  for (const videoRate of [1.03, 0.97]) {
    const env = setup(AudioEngine, { videoRate });
    env.engine.configure(CFG);
    await tick();
    env.push(0, 60);
    const c0 = env.ctx.currentTime;
    const v0 = env.video.currentTime;
    env.run(20);
    const stops = env.ctx.sources.filter((s) => s.stoppedAt !== undefined).length;
    // Over the last 5 s of audio clock.
    const q = env.ctx.sources.filter((s) => s.stoppedAt === undefined || s.stoppedAt > s.when)
      .filter((s) => s.when > env.ctx.currentTime - 5 && s.when < env.ctx.currentTime);
    const off = offsets(q, (T) => v0 + (T - c0) * 1.5 * videoRate);
    const how = videoRate > 1 ? 'fast' : 'slow';
    t(`drift: the audio stays in step with a clock 3% ${how} (within 0.25 s)`, q.length > 10 && within(off, 0.25),
      `max ${max(off).toFixed(3)} s`);
    t(`drift (${how}): by soft corrections, not by stopping the audio again and again`, stops <= 2,
      `${stops} buffers stopped`);
    env.engine.destroy();
  }

  // ---- Memory: only a few seconds of decoded audio are kept ----
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 40);
    env.run(16);
    const oldest = env.engine.pcm.length ? env.engine.pcm[0].t : Infinity;
    const kept = env.engine.pcm.reduce((s, p) => s + p.n / p.rate, 0);
    t('memory: decoded audio more than 2 s behind is dropped', oldest > env.video.currentTime - 2.2,
      `oldest ${oldest.toFixed(2)} at ${env.video.currentTime.toFixed(2)}`);
    t('memory: and no more than about 3 s ahead is decoded', kept < 6, `${kept.toFixed(2)} s kept`);
    env.engine.destroy();
  }

  // ---- discard(): queued audio of a removed range stops ----
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(2);
    const now = env.video.currentTime;
    env.engine.discard(now, now + 1);
    t('discard: the queued audio of the range stops', live(env.ctx).length === 0);
    t('discard: its decoded audio is dropped',
      !env.engine.pcm.some((p) => p.t < now + 1 && p.t + p.n / p.rate > now));
    env.engine.destroy();
  }

  // ---- Configuration and errors ----
  {
    const errors = [];
    const env = setup(AudioEngine, { errors });
    env.engine.configure({ ...CFG, codec: 'ac-3' });
    await tick();
    t('configure: an unsupported codec is reported once, as NotSupportedError',
      errors.length === 1 && errors[0].name === 'NotSupportedError');
    env.push(0, 1);
    t('after an error: nothing more is decoded', env.decoded.length === 0);
    env.engine.destroy();
  }
  {
    const env = setup(AudioEngine);
    env.engine.configure({ ...CFG, sampleRate: 44100 });
    env.engine.configure(CFG);
    await tick();
    t('configure twice before the check answers: only the latest gets a decoder',
      env.decoders.length === 1 && env.engine.decoder === env.decoders[0] && env.engine.cfg.sampleRate === RATE,
      `${env.decoders.length} decoders`);
    const before = env.engine.decoder;
    env.engine.configure({ ...CFG, description: new Uint8Array([0x11, 0x90]) });
    await tick();
    t('configure with the same settings: the decoder stays', env.engine.decoder === before);
    env.engine.destroy();
  }
  {
    // A check that fails late for a configuration since replaced is not this
    // engine's error; one that fails for the configuration in use is.
    const errors = [];
    const env = setup(AudioEngine, { errors });
    const Decoder = env.engine.codecs.AudioDecoder;
    const supported = Decoder.isConfigSupported;
    const pending = [];
    Decoder.isConfigSupported = (cfg) => new Promise((resolve, reject) => pending.push({ cfg, resolve, reject }));
    env.engine.configure({ ...CFG, sampleRate: 44100 });
    env.engine.configure(CFG);
    pending[1].resolve({ supported: true });
    await tick();
    pending[0].reject(new Error('check failed'));
    await tick();
    t("configure: a replaced configuration's check failing late is not reported, the decoder stays",
      errors.length === 0 && env.decoders.length === 1 && env.engine.decoder === env.decoders[0],
      errors.map(String).join());
    env.engine.configure({ ...CFG, numberOfChannels: 1 });
    pending[2].reject(new Error('check failed'));
    await tick();
    t('configure: the configuration in use failing its check is reported', errors.length === 1, String(errors.length));
    Decoder.isConfigSupported = supported;
  }
  {
    // Nor is a check that fails after destroy. A new engine: one that has
    // reported an error reports no second one, whatever the check does.
    const errors = [];
    const env = setup(AudioEngine, { errors });
    const Decoder = env.engine.codecs.AudioDecoder;
    const supported = Decoder.isConfigSupported;
    let fail;
    Decoder.isConfigSupported = () => new Promise((resolve, reject) => { fail = reject; });
    env.engine.configure(CFG);
    env.engine.destroy();
    fail(new Error('check failed'));
    await tick();
    t('configure: a check failing after destroy is not reported', errors.length === 0, errors.map(String).join());
    Decoder.isConfigSupported = supported;
  }
  {
    const errors = [];
    const env = setup(AudioEngine, { errors });
    env.engine.configure(CFG);
    await tick();
    env.push(0, 1);
    const before = env.decoded.length;
    env.decoders[0].error(new Error('decode failed'));
    env.push(1, 3);
    env.run(0.5);
    t('a decoder error: reported once, then nothing more is decoded or queued',
      errors.length === 1 && env.decoded.length === before && env.ctx.sources.length === 0,
      `${errors.length} errors, ${env.decoded.length - before} more decoded, ${env.ctx.sources.length} queued`);
    env.engine.destroy();
  }
  {
    const errors = [];
    const env = setup(AudioEngine, { errors });
    env.engine.configure(CFG);
    await tick();
    env.push(0, 5);
    env.engine.extractPcm = () => { throw new Error('boom'); };
    env.run(0.5);
    t('an error in a tick is reported once (the speed falls back to 1x)', errors.length === 1 && errors[0].message === 'boom',
      errors.length);
    env.engine.destroy();
    t('destroy: the timer and the audio context are closed', env.cleared() && env.ctx.state === 'closed');
  }

  // ---- A jump without a seek event ----
  // The video is somewhere else from one reading to the next, with no
  // 'seeking' (a reload, a skip YouTube makes itself): one reading beyond
  // 0.5 s, or two in a row beyond 0.25 s on the same side, stops the queue and
  // starts the audio again at the new position. A soft correction would take
  // seconds to get there.
  for (const jump of [3, 0.35]) {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(2);
    // What is still to be heard when the video jumps.
    const jumpAt = env.ctx.currentTime;
    const queued = env.ctx.sources.filter((s) => s.when + s.buffer.length / RATE > jumpAt);
    env.video.currentTime += jump;
    env.run(0.1); // two readings
    const late = queued.filter((s) => s.stoppedAt === undefined || s.stoppedAt > env.ctx.currentTime);
    const c0 = env.ctx.currentTime;
    const v0 = env.video.currentTime;
    env.run(2);
    const fresh = env.ctx.sources.filter((s) => !queued.includes(s) && s.when >= jumpAt);
    const firstAt = fresh.length ? Math.min(...fresh.map((s) => s.when)) - jumpAt : Infinity;
    const q = live(env.ctx).filter((s) => s.when >= c0);
    const off = offsets(q, (T) => v0 + (T - c0) * 1.5);
    t(`a ${jump} s jump without an event: all the queued audio has stopped by the second reading`,
      queued.length > 0 && late.length === 0, `${late.length} of ${queued.length} still on`);
    // Two readings (0.1 s) and the engine's 30 ms lead.
    t(`a ${jump} s jump without an event: new audio starts within 0.15 s`, firstAt <= 0.15, firstAt.toFixed(3));
    t(`a ${jump} s jump without an event: the audio is back in step at once`, q.length > 5 && within(off, 0.06),
      `max ${max(off).toFixed(3)} s`);
    t(`a ${jump} s jump without an event: no error`, env.errors.length === 0, env.errors.map(String).join());
    env.engine.destroy();
  }

  // ---- A picture slower than the speed for a while ----
  // After a reload at 1.5x a webOS 25 TV plays the picture at about 1.2x for
  // its first 2 s: the audio runs ahead of it. Caught up, it must not go back
  // over what was heard (the words played twice): it waits for the picture.
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(1);
    for (let i = 0; i < 40; i++) { // 2 s at 1.2x
      env.video.currentTime += TICK_S * 1.2;
      env.run(TICK_S, { frozen: true });
    }
    const c0 = env.ctx.currentTime;
    env.run(3);
    // What is heard, in order: each source from its start until it ends or is stopped.
    const heard = env.ctx.sources.slice().sort((a, b) => a.when - b.when);
    let last = -Infinity;
    let replayed = 0;
    for (const s of heard) {
      const end = Math.min(s.when + s.buffer.length / RATE, s.stoppedAt === undefined ? Infinity : s.stoppedAt);
      if (end <= s.when) continue;
      // A restart fades in from silence (the samples scaled down): the last
      // sample heard (never faded) and the time heard tell where it starts.
      const ch = s.buffer.data[0];
      const upTo = Math.min(ch.length, Math.floor((end - s.when) * RATE));
      if (upTo <= 0) continue;
      replayed = Math.max(replayed, last - (ch[upTo - 1] - ((upTo - 1) / RATE) * 1.5));
      last = ch[upTo - 1];
    }
    t('a picture slower for a while: nothing heard is played again', replayed < 0.02, `${replayed.toFixed(3)} s played twice`);
    const v0 = env.video.currentTime - (env.ctx.currentTime - c0) * 1.5;
    const q = live(env.ctx).filter((s) => s.when >= c0 + 1);
    const off = offsets(q, (T) => v0 + (T - c0) * 1.5);
    t('a picture slower for a while: the audio is back in step after it', q.length > 5 && within(off, 0.12),
      `max ${max(off).toFixed(3)} s`);
    env.engine.destroy();
  }

  // ---- A wait after a soft correction's silence ----
  // A soft correction of audio ahead puts a silence in the queue (nextWhen
  // on, the content not). A jump back while that silence is still to come
  // must count only the queued audio as not heard yet, or it goes back over
  // what was heard by the silence's length.
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(2);
    env.engine.softCorrect(0.225); // a 0.15 s silence at the end of the queue
    env.video.currentTime -= 0.55; // the picture back 0.55 s, no event
    env.run(3);
    const heard = env.ctx.sources.slice().sort((a, b) => a.when - b.when);
    let last = -Infinity;
    let replayed = 0;
    for (const s of heard) {
      const end = Math.min(s.when + s.buffer.length / RATE, s.stoppedAt === undefined ? Infinity : s.stoppedAt);
      if (end <= s.when) continue;
      const ch = s.buffer.data[0];
      const upTo = Math.min(ch.length, Math.floor((end - s.when) * RATE));
      if (upTo <= 0) continue;
      replayed = Math.max(replayed, last - (ch[upTo - 1] - ((upTo - 1) / RATE) * 1.5));
      last = ch[upTo - 1];
    }
    t('a silence from a soft correction, then a jump back: nothing heard is played again', replayed < 0.02,
      `${replayed.toFixed(3)} s played twice`);
    env.engine.destroy();
  }

  // ---- A wait after a soft correction's skip ----
  // A soft correction of audio behind skips content (outContent on, the
  // queued sources as they were). A jump back 0.52 s while those sources still
  // play is within MAX_WAIT_S: it must wait, not count the skip as heard (0.66 s,
  // past the limit) and go back over what was heard.
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(2);
    env.engine.softCorrect(-0.14); // 0.14 s of content skipped
    env.video.currentTime -= 0.52; // the picture back 0.52 s, no event
    env.run(3);
    const heard = env.ctx.sources.slice().sort((a, b) => a.when - b.when);
    let last = -Infinity;
    let replayed = 0;
    for (const s of heard) {
      const end = Math.min(s.when + s.buffer.length / RATE, s.stoppedAt === undefined ? Infinity : s.stoppedAt);
      if (end <= s.when) continue;
      const ch = s.buffer.data[0];
      const upTo = Math.min(ch.length, Math.floor((end - s.when) * RATE));
      if (upTo <= 0) continue;
      replayed = Math.max(replayed, last - (ch[upTo - 1] - ((upTo - 1) / RATE) * 1.5));
      last = ch[upTo - 1];
    }
    t('a skip from a soft correction, then a jump back: nothing heard is played again', replayed < 0.02,
      `${replayed.toFixed(3)} s played twice`);
    env.engine.destroy();
  }

  // ---- The same, the silence playing ----
  // On a TV a source leaves the queue when it ends: while the silence plays
  // no source has started. The audio stands at the next one's start.
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(2);
    env.engine.softCorrect(0.225); // a 0.15 s silence at the end of the queue
    env.run(0.45); // the silence playing
    for (const q of [...env.engine.sources]) if (q.when + q.dur <= env.ctx.currentTime) env.engine.sources.delete(q);
    env.video.currentTime -= 0.55; // the picture back 0.55 s, no event
    env.run(3);
    const heard = env.ctx.sources.slice().sort((a, b) => a.when - b.when);
    let last = -Infinity;
    let replayed = 0;
    for (const s of heard) {
      const end = Math.min(s.when + s.buffer.length / RATE, s.stoppedAt === undefined ? Infinity : s.stoppedAt);
      if (end <= s.when) continue;
      const ch = s.buffer.data[0];
      const upTo = Math.min(ch.length, Math.floor((end - s.when) * RATE));
      if (upTo <= 0) continue;
      replayed = Math.max(replayed, last - (ch[upTo - 1] - ((upTo - 1) / RATE) * 1.5));
      last = ch[upTo - 1];
    }
    t('a jump back while the silence of a soft correction plays: nothing heard is played again', replayed < 0.02,
      `${replayed.toFixed(3)} s played twice`);
    env.engine.destroy();
  }

  // ---- A second resync during the wait ----
  // A resync that waits for the picture queues its sources from what was
  // heard plus its 30 ms lead. A second jump before they start (the audio
  // 0.57 s ahead in all) must count what was heard, not that start 0.045 s
  // on, which is past MAX_WAIT_S: it would go back over what was heard.
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(2);
    env.video.currentTime -= 0.3; // the picture back 0.3 s: a resync that waits 0.2 s
    env.run(0.1);
    env.video.currentTime -= 0.42; // back 0.42 s more before its sources start
    env.run(3);
    const heard = env.ctx.sources.slice().sort((a, b) => a.when - b.when);
    let last = -Infinity;
    let replayed = 0;
    for (const s of heard) {
      const end = Math.min(s.when + s.buffer.length / RATE, s.stoppedAt === undefined ? Infinity : s.stoppedAt);
      if (end <= s.when) continue;
      const ch = s.buffer.data[0];
      const upTo = Math.min(ch.length, Math.floor((end - s.when) * RATE));
      if (upTo <= 0) continue;
      replayed = Math.max(replayed, last - (ch[upTo - 1] - ((upTo - 1) / RATE) * 1.5));
      last = ch[upTo - 1];
    }
    t('a second resync during the wait: nothing heard is played again', replayed < 0.02,
      `${replayed.toFixed(3)} s played twice`);
    env.engine.destroy();
  }

  // ---- Audio removed and sent again ----
  // YouTube may remove() a range that is decoded already and append the same
  // times again. At 32 kHz a frame is 32 ms exactly, so the ranges below
  // start and end on a frame: 4 s is frame 125.
  const R = 32000;
  const CFG32 = { ...CFG, sampleRate: R };
  const frames = (from, to) => Array.from({ length: to - from }, (_, i) => from + i).join();
  /** The frames of `version` sent to the decoder since `mark`. */
  const sent = (env, mark, version) => env.inputs.slice(mark).filter((x) => x.version === version)
    .map((x) => Math.round(((x.ts / 1e6) * R) / FRAME)).join();
  /** Version 1 up to `to` playing at 1.5x, the picture at 3 s. */
  const playing = async (to) => {
    const env = setup(AudioEngine, { pcmRate: R, ctxRate: R });
    env.engine.configure(CFG32);
    await tick();
    env.push(0, to, 1);
    env.run(2);
    const c0 = env.ctx.currentTime;
    const v0 = env.video.currentTime;
    env.pcm = (from, end) => pcmIn(env.engine, from, end, R);
    env.heard = (from, end) => heardIn(env.ctx, from, end, (c) => c0 + (c - v0) / 1.5);
    return env;
  };

  // The controls: no removal, or nothing sent again, or a new decoder state.
  {
    const env = await playing(30);
    t('decode once: every frame up to 3 s ahead is decoded once, in order', sent(env, 0, 1) === frames(0, 188), sent(env, 0, 1));
    t('decode once: each sample is held once', env.pcm(1.2, 6) === '1', env.pcm(1.2, 6));
    env.video.paused = true;
    env.run(1);
    t('decode once: ticks on a paused video decode nothing again', env.inputs.length === 188 && env.pcm(1.2, 6) === '1',
      `${env.inputs.length} decoded, ${env.pcm(1.2, 6)}`);
    env.video.paused = false;
    env.run(1);
    t('decode once: playing on decodes only what comes next', sent(env, 0, 1) === frames(0, 235), sent(env, 188, 1));
    env.engine.destroy();
  }
  {
    const env = await playing(30);
    const mark = env.inputs.length;
    const before = env.pcm(4, 4.96);
    env.engine.discard(4, 4.96);
    env.run(3);
    t('removed, not sent again: silent there, heard before and after it',
      before === '1' && env.heard(3.1, 3.85) === '1' && env.heard(4.15, 4.81) === '-' && env.heard(5.3, 7) === '1',
      `held ${before}; heard ${env.heard(3.1, 3.85)} | ${env.heard(4.15, 4.81)} | ${env.heard(5.3, 7)}`);
    t('removed, not sent again: only the frames that come next are decoded', sent(env, mark, 1) === frames(188, 329),
      sent(env, mark, 1));
    env.engine.destroy();
  }
  {
    const env = await playing(30);
    const mark = env.inputs.length;
    env.engine.reset();
    env.push(0, 30, 2);
    // From 0.1 s behind the picture to 3 s ahead.
    t('reset, then the same times: each frame is decoded again, once',
      sent(env, mark, 2) === frames(91, 188) && sent(env, mark, 1) === '', `${sent(env, mark, 2)} / ${sent(env, mark, 1)}`);
    t('reset, then the same times: only the new audio is held', env.pcm(2.912, 6) === '2', env.pcm(2.912, 6));
    env.run(2);
    t('reset, then the same times: the new audio is heard', env.heard(3.3, 5.5) === '2', env.heard(3.3, 5.5));
    env.engine.destroy();
  }
  {
    // As changeType() and the init after it do (mse-hook.js).
    const env = await playing(30);
    const mark = env.inputs.length;
    env.engine.reset();
    env.engine.configure({ ...CFG32, description: new Uint8Array([0x12, 0x90]) });
    env.push(0, 30, 2);
    await tick();
    t('another configuration: its decoder gets each frame once, none of the old audio',
      // The reset's decoder, then the configuration's.
      env.decoders.length === 3 && sent(env, mark, 2) === frames(91, 188) && sent(env, mark, 1) === '' &&
      env.inputs.slice(mark).every((x) => x.decoder === env.decoders[2]),
      `${env.decoders.length} decoders, ${sent(env, mark, 2)} / ${sent(env, mark, 1)}`);
    env.run(2);
    t('another configuration: only its audio is held and heard', env.pcm(4.1, 9) === '2' && env.heard(3.3, 5.5) === '2',
      `held ${env.pcm(4.1, 9)}, heard ${env.heard(3.3, 5.5)}`);
    env.engine.destroy();
  }

  // The range is decoded, removed, and sent again with new audio.
  {
    const env = await playing(30);
    const mark = env.inputs.length;
    const before = env.pcm(4, 4.96);
    env.engine.discard(4, 4.96);
    t('sent again: the range was decoded, and is gone once removed', before === '1' && env.pcm(4, 4.96) === '-',
      `${before}, then ${env.pcm(4, 4.96)}`);
    env.push(4, 4.96, 2);
    env.run(0.1);
    t('sent again: the decoder gets each new frame once', sent(env, mark, 2) === frames(125, 155),
      `new frames decoded: ${sent(env, mark, 2) || 'none'}`);
    t('sent again: the range holds the new audio, once', env.pcm(4, 4.96) === '2', env.pcm(4, 4.96));
    env.run(2.9);
    t('sent again: the new audio is heard in the range, in step', env.heard(4.15, 4.81) === '2', env.heard(4.15, 4.81));
    env.engine.destroy();
  }

  // Only the middle of what is decoded is removed: the rest stays as it is.
  {
    const env = await playing(30);
    const mark = env.inputs.length;
    const held = () => `${env.pcm(1.2, 4)} | ${env.pcm(4, 4.48)} | ${env.pcm(4.48, 6)}`;
    env.engine.discard(4, 4.48);
    t('a middle part removed: gone, the audio around it untouched', held() === '1 | - | 1', held());
    env.push(4, 4.48, 2);
    t('a middle part sent again: its frames are decoded, once', sent(env, mark, 2) === frames(125, 140),
      `new frames decoded: ${sent(env, mark, 2) || 'none'}`);
    t('a middle part sent again: nothing around it is decoded again', sent(env, mark, 1) === '', sent(env, mark, 1));
    t('a middle part sent again: every sample is held once, at its time', held() === '1 | 2 | 1', held());
    env.run(2.5);
    const q = env.ctx.sources;
    let gaps = 0;
    for (let i = 1; i < q.length; i++) {
      if (Math.abs(q[i].when - (q[i - 1].when + q[i - 1].buffer.length / R)) > 1e-6) gaps++;
    }
    const cut = q.filter((s) => s.stoppedAt !== undefined).length;
    t('a middle part sent again: the audio goes on with no gap, overlap or cut', q.length > 40 && gaps === 0 && cut === 0,
      `${q.length} buffers, ${gaps} gaps, ${cut} stopped`);
    const heard = `${env.heard(3.1, 3.85)} | ${env.heard(4.15, 4.33)} | ${env.heard(4.63, 6.5)}`;
    t('a middle part sent again: old, new and old audio are heard in turn, in step', heard === '1 | 2 | 1', heard);
    env.engine.destroy();
  }

  // The decoder's output comes only after its range was removed and sent again.
  {
    const env = await playing(4);
    env.hold.on = true;
    env.push(4, 6, 1);
    const old = env.hold.waiting.length;
    t('late output: the old frames are with the decoder, nothing has come out', old === 63 && env.pcm(4, 6) === '-',
      `${old} waiting, ${env.pcm(4, 6)}`);
    env.engine.discard(4, 4.96);
    const mark = env.inputs.length;
    env.push(4, 4.96, 2);
    env.release(old);
    t('late output: the old audio does not come back into the removed range', env.pcm(4, 4.96) === '-', env.pcm(4, 4.96));
    env.hold.on = false;
    env.release();
    t('late output: the new frames are decoded, once', sent(env, mark, 2) === frames(125, 155),
      `new frames decoded: ${sent(env, mark, 2) || 'none'}`);
    t('late output: the audio after the range is held once', env.pcm(4.96, 6) === '1', env.pcm(4.96, 6));
    env.run(2);
    t('late output: the new audio is heard in the range, in step', env.heard(4.15, 4.81) === '2', env.heard(4.15, 4.81));
    env.engine.destroy();
  }

  // The range starts and ends in the middle of a frame (125 and 140).
  {
    const env = await playing(30);
    const mark = env.inputs.length;
    env.engine.discard(4.016, 4.496);
    const cut = `${env.pcm(1.2, 4.016)} | ${env.pcm(4.016, 4.496)} | ${env.pcm(4.496, 6)}`;
    t('mid-frame ends: only the range itself is gone', cut === '1 | - | 1', cut);
    env.push(4, 4.512, 2);
    t('mid-frame ends: the frames the range touches are decoded, once, and no other',
      sent(env, mark, 2) === frames(125, 141) && sent(env, mark, 1) === '', `${sent(env, mark, 2)} / ${sent(env, mark, 1)}`);
    const held = `${env.pcm(1.2, 4)} | ${env.pcm(4, 4.512)} | ${env.pcm(4.512, 6)}`;
    t('mid-frame ends: what was left of those frames is not held twice', held === '1 | 2 | 1', held);
    t('nothing being decoded: the decoder stays', env.decoders.length === 1, env.decoders.length);
    env.engine.destroy();
  }

  // Removed and sent again twice, the second time while the first is being
  // decoded and the start of its first frame is still held from before. The
  // old outputs come last, backwards, and closing their decoder stops none.
  {
    const env = await playing(30);
    env.hold.on = true;
    env.hold.leaky = true;
    env.engine.discard(4.024, 4.96);
    env.push(4, 4.96, 2);
    const first = env.hold.waiting.splice(0);
    const mark = env.inputs.length;
    env.engine.discard(4, 4.48);
    env.push(4, 4.48, 3);
    t('removed twice: the frames still to come out go to a new decoder, in order, the removed ones do not',
      first.length === 30 && env.decoders.length === 2 && sent(env, mark, 3) === frames(125, 140) &&
      sent(env, mark, 2) === frames(140, 155) && sent(env, mark, 1) === '' &&
      env.inputs.slice(mark).every((x, i) => x.decoder === env.decoders[1] && Math.round(((x.ts / 1e6) * R) / FRAME) === 125 + i),
      `${first.length} waiting, ${env.decoders.length} decoders, ${sent(env, mark, 3)} / ${sent(env, mark, 2)}`);
    env.release();
    const held = () => `${env.pcm(1.2, 4)} | ${env.pcm(4, 4.48)} | ${env.pcm(4.48, 4.96)} | ${env.pcm(4.96, 6)}`;
    t('removed twice: the new decoder\'s audio is held, once', held() === '1 | 3 | 2 | 1', held());
    env.hold.waiting.push(...first.reverse());
    env.release();
    t('removed twice: old audio after it, in any order, changes nothing', held() === '1 | 3 | 2 | 1', held());
    env.decoders[0].error(new Error('late'));
    t('removed twice: nor does an error of the old decoder', env.errors.length === 0, env.errors.map(String).join());
    env.hold.on = false;
    env.run(2.5);
    t('removed twice: the last audio sent is heard', env.heard(4.15, 4.33) === '3' && env.heard(4.63, 4.81) === '2',
      `${env.heard(4.15, 4.33)} | ${env.heard(4.63, 4.81)}`);
    env.engine.destroy();
  }

  // Other audio for the same times with no removal: a SourceBuffer replaces it.
  {
    const env = await playing(30);
    const mark = env.inputs.length;
    env.push(4, 4.96, 1);
    t('the same audio again: nothing is decoded again', env.inputs.length === mark, sent(env, mark, 1));
    env.push(4, 4.96, 2);
    const held = () => `${env.pcm(1.2, 4)} | ${env.pcm(4, 4.96)} | ${env.pcm(4.96, 6)}`;
    t('replaced: the new frames are decoded, once, and no other', sent(env, mark, 2) === frames(125, 155) && sent(env, mark, 1) === '',
      `${sent(env, mark, 2) || 'none'} / ${sent(env, mark, 1)}`);
    t('replaced: only the new audio is held there', held() === '1 | 2 | 1', held());
    env.hold.on = true;
    env.hold.leaky = true;
    env.push(4, 4.96, 3);
    const late = env.hold.waiting.splice(0);
    env.push(4, 4.96, 4);
    env.release();
    env.hold.waiting.push(...late);
    env.release();
    t('replaced while being decoded: the old audio does not come back', late.length === 30 && held() === '1 | 4 | 1', held());
    env.hold.on = false;
    env.run(2.9);
    t('replaced: the new audio is heard', env.heard(4.15, 4.81) === '4', env.heard(4.15, 4.81));
    env.engine.destroy();
  }

  // A removal, then a configuration, the old audio still being decoded.
  for (const same of [true, false]) {
    const name = `removed, then ${same ? 'the same' : 'another'} configuration`;
    const env = await playing(4);
    env.hold.on = true;
    env.hold.leaky = true;
    env.push(4, 6, 1);
    const late = env.hold.waiting.splice(0);
    env.engine.discard(4, 6);
    env.engine.configure({ ...CFG32, description: new Uint8Array(same ? CFG32.description : [0x12, 0x90]) });
    const old = late.splice(0, 30);
    env.hold.waiting.push(...old);
    env.release();
    t(`${name}: old audio before the new decoder is ready is dropped`, old.length === 30 && env.pcm(4, 6) === '-', env.pcm(4, 6));
    await tick();
    env.push(4, 6, 2);
    env.release();
    env.hold.waiting.push(...late);
    env.release();
    t(`${name}: only the new audio is held, once`, late.length === 33 && env.pcm(4, 6) === '2' && env.pcm(2.912, 4) === '1',
      `${env.pcm(2.912, 4)} | ${env.pcm(4, 6)}`);
    t(`${name}: ${same ? 'one new decoder, for the removal' : 'the last decoder is for it'}`,
      env.decoders.length === (same ? 2 : 3) && env.engine.decoder === env.decoders[env.decoders.length - 1] &&
      env.errors.length === 0, `${env.decoders.length} decoders`);
    env.engine.destroy();
  }

  // ---- Old audio after a seek or a reset ----
  // The decoder's callbacks are called by hand after its reset() or close():
  // whatever a browser still sends then must not reach the engine.
  /** Hands the outputs to the callbacks of the decoders they came from. */
  const feed = (env, outputs) => {
    env.hold.waiting.push(...outputs);
    env.release();
  };
  const closedOnce = (outputs) => outputs.every((w) => w.data.closed === 1);
  /** Version 1 playing, the picture at 3 s, frames 125 to 187 (4 to 6 s) still being decoded. */
  const decoding = async () => {
    const env = await playing(4);
    env.hold.on = true;
    env.hold.leaky = true;
    env.push(4, 6, 1);
    env.late = env.hold.waiting.splice(0);
    return env;
  };
  const seekTo = (env, to) => {
    env.video.currentTime = to;
    env.video.fire('seeking');
  };
  for (const [route, at, from, end] of [['reset', 3, 91, 188], ['seek', 4, 122, 219]]) {
    for (const order of ['new audio first', 'old audio first']) {
      const name = `${route}, ${order}`;
      const env = await decoding();
      const { late } = env;
      const [old] = env.decoders;
      t(`${name}: the old frames are being decoded`, late.length === 63 && late.every((w) => w.decoder === old) &&
        env.engine.decoder === old && env.pcm(4, 6) === '-', `${late.length} waiting, ${env.pcm(4, 6)}`);
      if (route === 'reset') env.engine.reset();
      else seekTo(env, at);
      const now = env.engine.decoder;
      t(`${name}: a new decoder with the same configuration, the old one closed`,
        env.decoders.length === 2 && now === env.decoders[1] && now.state === 'configured' && now.cfg === old.cfg &&
        old.state === 'closed', `${env.decoders.length} decoders, the old one ${old.state}`);
      const mark = env.inputs.length;
      env.push(2.88, 9.6, 2);
      const fresh = env.hold.waiting.splice(0);
      t(`${name}: the new decoder gets the new frames, once`, sent(env, mark, 2) === frames(from, end) &&
        sent(env, mark, 1) === '' && fresh.every((w) => w.decoder === now), `${sent(env, mark, 2)} / ${sent(env, mark, 1)}`);
      if (order === 'new audio first') {
        feed(env, fresh);
        feed(env, late);
      } else {
        feed(env, late);
        t(`${name}: the old audio alone leaves nothing`, env.engine.pcm.length === 0, env.engine.pcm.length);
        feed(env, fresh);
      }
      t(`${name}: only the new audio is held, once`, env.engine.pcm.length === fresh.length && env.pcm(4, 6) === '2',
        `${env.engine.pcm.length} blocks, ${env.pcm(4, 6)}`);
      t(`${name}: every output is closed, once`, closedOnce(late) && closedOnce(fresh));
      old.error(new Error('late'));
      t(`${name}: an error of the old decoder is not reported`, env.errors.length === 0, env.errors.map(String).join());
      env.hold.on = false;
      env.video.fire('playing');
      const c0 = env.ctx.currentTime;
      env.run(2);
      const heard = heardIn(env.ctx, at + 0.3, at + 2.5, (c) => c0 + (c - at) / 1.5);
      t(`${name}: only the new audio is heard, in step`, heard === '2', heard);
      env.engine.destroy();
    }
  }

  // A seek keeps the frames it has: those being decoded go to the new decoder.
  {
    const env = await decoding();
    const mark = env.inputs.length;
    seekTo(env, 4);
    env.run(TICK_S);
    const again = env.hold.waiting.splice(0);
    t('seek, nothing sent again: the frames being decoded go to the new decoder, once',
      sent(env, mark, 1) === frames(125, 188) &&again.every((w) => w.decoder === env.decoders[1]),
      sent(env, mark, 1));
    feed(env, again);
    feed(env, env.late);
    t('seek, nothing sent again: their audio is held once', env.pcm(4, 6) === '1', env.pcm(4, 6));
    env.engine.destroy();
  }

  // Two resets, each with audio still being decoded: only the last decoder's counts.
  for (const order of [[2, 0, 1], [0, 1, 2], [1, 2, 0]]) {
    const name = `two resets, outputs of decoders ${order.map((i) => i + 1).join(', ')}`;
    const env = await decoding();
    const outputs = [env.late];
    for (const version of [2, 3]) {
      env.engine.reset();
      env.push(2.88, 6, version);
      outputs.push(env.hold.waiting.splice(0));
    }
    t(`${name}: three decoders, the last in use, the others closed`, env.decoders.length === 3 &&
      env.engine.decoder === env.decoders[2] && env.decoders.map((d) => d.state).join() === 'closed,closed,configured' &&
      outputs.every((list, i) => list.length > 0 && list.every((w) => w.decoder === env.decoders[i])),
    `${env.decoders.map((d) => d.state).join()}, ${outputs.map((o) => o.length).join()} waiting`);
    order.forEach((i) => { feed(env, outputs[i]); });
    t(`${name}: only the third's audio is held, once`, env.engine.pcm.length === outputs[2].length && env.pcm(4, 6) === '3',
      `${env.engine.pcm.length} blocks, ${env.pcm(4, 6)}`);
    env.decoders[0].error(new Error('late'));
    env.decoders[1].error(new Error('late'));
    const before = env.errors.length;
    env.decoders[2].error(new Error('now'));
    t(`${name}: only the third's error is reported`, before === 0 && env.errors.map((e) => e.message).join() === 'now',
      `${before}, then ${env.errors.map(String).join()}`);
    env.engine.destroy();
  }

  // ---- Callbacks after destroy() ----
  // The speed falls back to 1x and the video reloads only through onError
  // (playback-speed.js). The control: the same callbacks with no destroy() act.
  for (const destroyed of [false, true]) {
    const env = await decoding();
    const { late } = env;
    const [old] = env.decoders;
    const queued = env.ctx.sources.length;
    if (destroyed) env.engine.destroy();
    const held = env.engine.pcm.length;
    feed(env, late);
    old.error(new Error('late'));
    const got = `${env.engine.pcm.length - held} blocks, ${env.errors.length} errors`;
    if (!destroyed) {
      t('not destroyed: the late audio is held and the error reported', got === '63 blocks, 1 errors', got);
      env.engine.destroy();
      continue;
    }
    t('destroy: the decoder is closed and let go', old.state === 'closed' && env.engine.decoder === null, old.state);
    t('destroy: late audio is not held, its outputs closed once', late.length === 63 && env.engine.pcm.length === 0 && closedOnce(late), got);
    t('destroy: a late error is not reported, so no reload and no change of speed',
      env.errors.length === 0 && !env.engine.failed && env.engine.speed === 1.5, got);
    t('destroy: no new decoder, nothing queued', env.decoders.length === 1 && env.ctx.sources.length === queued,
      `${env.decoders.length} decoders, ${env.ctx.sources.length - queued} queued`);
  }
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    env.engine.destroy();
    await tick();
    t('destroy while the configuration is checked: no decoder is made', env.decoders.length === 0 && env.engine.decoder === null,
      `${env.decoders.length} decoders`);
  }
});
