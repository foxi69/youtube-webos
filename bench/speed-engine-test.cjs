/**
 * The playback speed's audio engine (src/speed/audio-engine.js) on a fake TV: a
 * WebAudio clock moved by hand, a decoder that answers at once, and a <video>
 * whose clock runs `speed` times as fast as the audio's.
 *
 * Every decoded sample carries its own content time (its position in the video),
 * which the stretch keeps: a sample played at audio time T must hold the content
 * the video shows at T. The queue has no gaps or overlaps, stops at once on a
 * pause, a stall or a seek, starts again in step, and keeps only a few seconds of
 * decoded audio.
 *
 * Audio sent again carries a version (push()'s third argument) in its right
 * channel, which tells it from the old.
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

/** A fake TV around one engine. `even`: the first channel holds nothing but 1. */
function setup(AudioEngine, { speed = 1.5, start = 0, videoRate = 1, errors = [], ctxRate = RATE, pcmRate = RATE, interleaved = false, even = false } = {}) {
  // The audio clock standing (the end of this file), as a TV's does a little
  // after the last sound: it goes on only once a source starts at or before the
  // time it stands at (`wakes`: whether a source can do that). `resume` is what
  // the context's resume() does.
  const clock = { stands: false, wakes: true, resume: () => Promise.resolve(), resumes: 0 };
  // A gain as the browser's: scheduled changes move it, a ramp from the change before it (with
  // none, it jumps at the ramp's end), and what plays into it is cut once it is disconnected.
  const createGain = () => {
    const changes = [];
    const node = {
      gain: {
        value: 1,
        setValueAtTime(to, at) { changes.push({ to, at }); },
        linearRampToValueAtTime(to, at) { changes.push({ to, at, ramp: true }); },
        cancelScheduledValues(at) { changes.splice(0, changes.length, ...changes.filter((x) => x.at < at)); }
      },
      connect(to) { node.to = node.wentTo = to; },
      disconnect() {
        node.to = null;
        node.cutAt = ctx.currentTime;
      },
      at(T) {
        if (T >= node.cutAt) return 0;
        // In the order of their times, whenever they were asked for.
        const inOrder = changes.slice().sort((a, b) => a.at - b.at);
        const past = inOrder.filter((x) => x.at <= T).pop();
        const next = inOrder.find((x) => x.at > T);
        if (!past) return node.gain.value;
        return next && next.ramp ? past.to + (next.to - past.to) * (T - past.at) / (next.at - past.at) : past.to;
      }
    };
    ctx.gains.push(node);
    return node;
  };
  const ctx = {
    currentTime: 10,
    sampleRate: ctxRate,
    state: 'running',
    destination: {},
    sources: [],
    gains: [],
    createGain,
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { length, sampleRate, numberOfChannels: channels, data, copyToChannel(src, c) { data[c].set(src); } };
    },
    createBufferSource() {
      const node = {
        buffer: null,
        to: null,
        connect(to) { node.to = node.wentTo = to; },
        disconnect() { node.to = null; },
        start(when) {
          node.when = when;
          if (clock.stands && clock.wakes && when <= ctx.currentTime) clock.stands = false;
        },
        stop(at) {
          node.stoppedAt = at === undefined ? ctx.currentTime : at;
          node.toldAt = ctx.currentTime;
        },
        onended: null
      };
      ctx.sources.push(node);
      return node;
    },
    resume() {
      clock.resumes++;
      return clock.resume();
    },
    close() {
      clock.atClose = ctx.sources.filter((s) => s.to === ctx.destination).length;
      clock.closes = (clock.closes || 0) + 1;
      ctx.state = 'closed';
    }
  };
  let tickFn = null;
  // The page's own clock (ms): a tick is due every TICK_S of it.
  let pageTime = 5000;
  let cleared = false;
  // The timeouts the engine set, run by hand: { fn, ms }.
  const timeouts = [];
  const win = {
    AudioContext: function AudioContext() { return ctx; },
    performance: { now: () => pageTime },
    setInterval: (fn) => {
      tickFn = () => {
        pageTime += TICK_S * 1000;
        fn();
      };
      return 1;
    },
    clearInterval: () => { cleared = true; },
    setTimeout: (fn, ms) => timeouts.push({ fn, ms })
  };

  // Decodes at once: frame k holds its own content time. With hold.on the outputs
  // wait, in order, for release(); reset() and close() drop those still waiting, as
  // WebCodecs does, unless hold.leaky. As in Chromium, the audio's time is that of
  // the first frame since configure() or flush(), counted on by samples, whatever
  // time the later frames have.
  const decoded = [];
  const inputs = [];
  const decoders = [];
  const hold = { on: false, leaky: false, waiting: [] };
  const release = (n = hold.waiting.length) => {
    hold.waiting.splice(0, n).forEach((w) => {
      if (hold.leaky || w.epoch === w.decoder.epoch) w.decoder.output(w.data);
    });
    decoders.forEach((d) => { d.flushed(); });
  };
  class Decoder {
    static isConfigSupported(cfg) { return Promise.resolve({ supported: cfg.codec !== 'ac-3' }); }
    constructor({ output, error }) {
      this.output = output;
      this.error = error;
      this.state = 'unconfigured';
      this.epoch = 0;
      this.flushes = [];
      // How many frames there had been at each flush(): the place of the one that came next.
      this.emptied = [];
      decoders.push(this);
    }
    configure(cfg) {
      this.state = 'configured';
      this.cfg = cfg;
      this.first = null;
    }
    reset() { this.stop('unconfigured'); }
    close() { this.stop('closed'); }
    stop(state) {
      this.state = state;
      this.epoch++;
      this.flushes.splice(0).forEach((f) => { f.reject(new Error('AbortError')); });
    }
    /** Done once all it was given has come out, refused where the decoder is closed before that. */
    flush() {
      if (this.state !== 'configured') return Promise.reject(new Error('InvalidStateError'));
      this.first = null;
      this.emptied.push(decoded.length);
      const done = new Promise((resolve, reject) => this.flushes.push({ resolve, reject }));
      this.flushed();
      return done;
    }
    flushed() {
      if (hold.waiting.some((w) => w.decoder === this && w.epoch === this.epoch)) return;
      this.flushes.splice(0).forEach((f) => { f.resolve(); });
    }
    decode(chunk) {
      if (this.state !== 'configured') throw new Error('InvalidStateError');
      const version = chunk.bytes[0];
      decoded.push(chunk.timestamp);
      inputs.push({ ts: chunk.timestamp, version, decoder: this, cfg: this.cfg });
      const t0 = chunk.timestamp / 1e6;
      const pcmRate = this.cfg.sampleRate;
      if (this.first === null) {
        this.first = chunk.timestamp;
        this.given = 0;
      }
      const data = {
        timestamp: Math.floor(this.first + this.given++ * FRAME / pcmRate * 1e6),
        sampleRate: pcmRate,
        numberOfFrames: FRAME,
        numberOfChannels: this.cfg.numberOfChannels,
        format: interleaved ? 'f32' : 'f32-planar',
        copyTo(buf, { planeIndex }) {
          if (interleaved) {
            // As Chromium 94: no conversion, whatever format is asked for.
            if (buf.length < FRAME * 2) throw new Error('destination is not large enough');
            for (let i = 0; i < FRAME * 2; i++) buf[i] = (t0 + (i >> 1) / pcmRate) * (i & 1 ? -1 : 1);
            return;
          }
          if (even ? !planeIndex : planeIndex && version) buf.fill(even ? 1 : version);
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
  // `late`: how much later each of them comes than it would.
  const push = (from, to, version = 0, rate = pcmRate, late = 0) => {
    const chunks = [];
    const frameS = FRAME / rate;
    for (let k = Math.round(from / frameS); k * frameS < to - 1e-9; k++) {
      chunks.push({ pts: k * frameS + late, duration: frameS, data: new Uint8Array([version, 0, 0, 0]), key: true });
    }
    engine.push(chunks);
  };

  /** `seconds` of audio clock: the video moves `speed * videoRate` times as far, unless paused or frozen. */
  const run = (seconds, { frozen = false } = {}) => {
    const n = Math.round(seconds / TICK_S);
    for (let i = 0; i < n; i++) {
      if (!clock.stands && ctx.state === 'running') ctx.currentTime += TICK_S;
      if (!video.paused && !frozen) video.currentTime += TICK_S * speed * videoRate;
      tickFn();
    }
  };

  /**
   * Like run(), but currentTime shows the video's position only every few ticks
   * (`steps`, used in turn), as on webOS 4 to 6: in between it stays on the
   * last value while the picture plays on. Start it on a fresh setup.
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

  /** One tick that comes `seconds` after the last, on a busy page. */
  const late = (seconds) => {
    ctx.currentTime += seconds;
    pageTime += (seconds - TICK_S) * 1000;
    tickFn();
  };

  return { engine, ctx, clock, video, push, run, runSteps, late, trueTime: () => trueT, decoded, inputs, hold, release, decoders, errors, win, timeouts, cleared: () => cleared };
}

// What is stopped in the middle fades out over this.
const FADE_S = 0.005;
/** The live queue: sources not stopped, by start time. */
// A source told to stop later than the fade takes still plays until then.
const live = (ctx) => ctx.sources.filter((s) => s.stoppedAt === undefined || s.stoppedAt > ctx.currentTime + FADE_S + 1e-9)
  .sort((a, b) => a.when - b.when);
/** Every source stopped, now: a stop put off to later would still be heard. */
const stoppedNow = (ctx) => ctx.sources.every((s) => s.stoppedAt !== undefined) && live(ctx).length === 0;

/**
 * What leaves the output from `from` to `to` (audio time), sample by sample: every source's first
 * channel at its time, through the gains it plays into. `raw`: as if those did nothing.
 */
function wave(ctx, from, to, { raw = false } = {}) {
  const rate = ctx.sampleRate;
  const out = new Float64Array(Math.round((to - from) * rate));
  for (const s of ctx.sources) {
    const [samples] = s.buffer.data;
    const end = s.stoppedAt === undefined ? Infinity : s.stoppedAt;
    for (let i = Math.max(0, Math.ceil((s.when - from) * rate - 1e-6)); i < out.length; i++) {
      const T = from + i / rate;
      const n = Math.floor((T - s.when) * rate + 1e-6);
      if (n >= samples.length || T >= end - 1e-9) break;
      let level = 1;
      for (let into = raw ? null : s.wentTo; into && into !== ctx.destination; into = into.wentTo) level *= into.at(T + 1e-9);
      out[i] += samples[n] * level;
    }
  }
  return out;
}
/** The largest step between two samples that follow each other. */
const steepest = (w) => w.reduce((most, x, i) => (i ? Math.max(most, Math.abs(x - w[i - 1])) : 0), 0);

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

/** The times (s) of the frames before which each decoder was emptied. */
const emptied = (env) => env.decoders.map((d) => d.emptied.map((k) => env.decoded[k] / 1e6).join(' ')).join(' | ');

runTest(async () => {
  const { AudioEngine } = await import(ENGINE);
  const tick = () => new Promise((r) => setImmediate(r));
  // What is refused and not caught is an error on the page.
  let unhandled = 0;
  process.on('unhandledRejection', () => { unhandled++; });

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
    t(`${speed}x${interleaved ? ' interleaved' : ''}: about 1 s queued ahead, no more`, ahead > 0.9 && ahead < 1.2, ahead.toFixed(3));
    // The video at audio time T: where it was at c0, plus speed x the time since.
    const off = offsets(q, (T) => v0 + (T - c0) * speed);
    t(`${speed}x${interleaved ? ' interleaved' : ''}: every queued sample is the content the picture shows then (within 60 ms)`,
      off.length > 1000 && within(off, 0.06), `max ${max(off).toFixed(3)} s over ${off.length}`);
    t(`${speed}x${interleaved ? ' interleaved' : ''}: both channels`, q.every((s) => s.buffer.data[1].every((v, i) => v === -s.buffer.data[0][i])));
    t(`${speed}x${interleaved ? ' interleaved' : ''}: no error`, env.errors.length === 0, env.errors.map(String).join());
    t(`${speed}x${interleaved ? ' interleaved' : ''}: the one decoder is never emptied`, env.decoders.length === 1 && emptied(env) === '', emptied(env));
    env.engine.destroy();
  }

  // ---- Decoded audio at another rate than the AudioContext's ----
  // webOS 4 to 6 decode YouTube's AAC at 44.1 kHz while the context runs at 48
  // kHz. The browser would resample the buffers one by one and every boundary
  // would hiss, so the engine hands them over at the context's rate, back to
  // back and in step with the picture.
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

  // A short pause (0.15 s), played on with a tick before the page is told `playing`: the end of the old queue is still
  // to come then. Gone on from there, the sound would be ahead of the picture by the pause.
  for (const again of [false, true]) {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 20);
    env.run(2);
    env.video.paused = true;
    env.video.fire('pause');
    if (again) {
      env.engine.discard(0, 30);
      env.push(0, 20);
    }
    env.run(0.15);
    env.video.paused = false;
    const before = env.ctx.sources.length;
    const c0 = env.ctx.currentTime;
    const v0 = env.video.currentTime;
    env.run(TICK_S);
    env.video.fire('playing');
    env.run(1.5);
    const q = env.ctx.sources.slice(before);
    const off = offsets(q, (T) => v0 + (T - c0) * 1.5);
    t(`a short pause${again ? ', all of it taken out and sent again in it' : ''}, a tick before playing: the audio starts again in step`, q.length > 5 && within(off, 0.08), `${q.length} pieces, max ${max(off).toFixed(3)} s`);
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

  // The picture goes on for a moment after the engine's last tick, then stops ('waiting', 'seeking'): what it
  // moved since that tick is no start, or the sound would begin over the standing picture and stay ahead of
  // it.
  for (const [how, moved, type] of [['a short stall', 0.06, 'waiting'], ['a jump of half a second', 0.5, 'seeking']]) {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(2);
    const playing = live(env.ctx).length;
    env.video.currentTime += moved;
    env.video.fire(type);
    const count = env.ctx.sources.length;
    env.run(0.15, { frozen: true });
    t(`${how}: nothing is played before the picture moves`, playing > 5 && env.ctx.sources.length === count, `${playing} before, ${env.ctx.sources.length - count} new`);
    env.video.fire('playing');
    const c0 = env.ctx.currentTime;
    const v0 = env.video.currentTime;
    env.run(2);
    const q = env.ctx.sources.slice(count);
    const off = offsets(q, (T) => v0 + (T - c0) * 1.5);
    t(`${how}: then the audio starts in step with it`, q.length > 5 && within(off, 0.08), `${q.length} pieces, max ${max(off).toFixed(3)} s`);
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

  // ---- A video clock that moves in steps (webOS 4 to 6) ----
  // currentTime changes every 4 to 9 ticks (0.2 to 0.45 s): that is no stall
  // and no jump, the audio must play on.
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

  // ---- A sound a little off the picture: made good in its tempo ----
  // Not by a silence (ahead) or a piece left out (behind): each of those is a
  // click, and on a TV whose two clocks differ one would come every few
  // seconds.
  /** The queue as it is heard: its breaks (gaps or overlaps), and the largest step of the content between two samples. */
  const heardAs = (ctx, from) => {
    const q = ctx.sources.filter((s) => s.when >= from && s.when < ctx.currentTime);
    let breaks = 0;
    let step = 0;
    let end = null;
    let last = null;
    for (const s of q) {
      if (end !== null && Math.abs(s.when - end) > 1e-6) breaks++;
      end = s.when + s.buffer.length / s.buffer.sampleRate;
      for (const x of s.buffer.data[0]) {
        if (last !== null) step = Math.max(step, Math.abs(x - last));
        last = x;
      }
    }
    return { pieces: q.length, breaks, step };
  };
  /** Every tempo the stretch is given from now on, the ones of a stretch made later too. */
  const tempos = (engine) => {
    const seen = [];
    const watch = (stretcher) => {
      const { setSpeed } = stretcher;
      stretcher.setSpeed = function (x) {
        seen.push(x);
        return setSpeed.call(this, x);
      };
      return stretcher;
    };
    watch(engine.stretcher);
    const make = engine.createStretcher;
    engine.createStretcher = (options) => watch(make(options));
    return seen;
  };
  for (const speed of [0.5, 1.5, 2]) {
    for (const videoRate of [1.01, 0.99]) {
      const how = `${speed}x, the picture 1% ${videoRate > 1 ? 'fast' : 'slow'}`;
      const env = setup(AudioEngine, { speed, videoRate });
      env.engine.configure(CFG);
      await tick();
      env.push(0, 70);
      const c0 = env.ctx.currentTime;
      env.run(1);
      const seen = tempos(env.engine);
      env.run(29);
      const h = heardAs(env.ctx, c0 + 1);
      const q = env.ctx.sources.filter((s) => s.when > env.ctx.currentTime - 5 && s.when < env.ctx.currentTime);
      const off = offsets(q, (T) => (T - c0) * speed * videoRate);
      t(`tempo (${how}): the sound has no gap and no overlap`, h.pieces > 280 && h.breaks === 0, `${h.breaks} in ${h.pieces} pieces`);
      t(`tempo (${how}): nothing of it is left out`, h.step < 0.001, `a step of ${(h.step * 1000).toFixed(1)} ms`);
      // Left alone it would be 0.15 s off at 0.5x, 0.45 s at 1.5x and 0.6 s at 2x by now.
      t(`tempo (${how}): and it stays with the picture`, q.length > 40 && within(off, 0.08 * Math.max(1, speed)), `max ${max(off).toFixed(3)} s`);
      const most = 0.04 * Math.max(1, speed) + 1e-9;
      t(`tempo (${how}): bent by 4% at most (below 1x by 0.04), towards the picture`,
        seen.length > 280 && seen.every((x) => Math.abs(x - speed) <= most && (x - speed) * (videoRate - 1) >= -1e-9) &&
        seen.some((x) => Math.abs(x - speed) > 0.01 * speed),
        `${Math.min(...seen).toFixed(3)} to ${Math.max(...seen).toFixed(3)}`);
      env.engine.destroy();
    }
  }

  // Off once, by 0.1 s: once the mean of 30 readings passes 45 ms, 70% of it (0.0327 s) is
  // made good, then 70% of the 0.0673 s left (0.0471 s); the last 0.02 s are not worth a
  // correction. Within 1 ms, as a piece begins with up to 23 ms made at the tempo before
  // it. At a quarter speed a piece makes 0.004 s good: 4% of that speed would be too slow.
  for (const [speed, pieces, how2] of [[1.5, 14, '0.006 s a piece at most: 6 pieces and then 8'], [0.25, 21, '0.004 s a piece at most: 9 pieces and then 12']]) {
    for (const by of [0.1, -0.1]) {
      const how = `${speed}x, ${by > 0 ? 'behind' : 'ahead'}`;
      const env = setup(AudioEngine, { speed, start: 5 });
      env.engine.configure(CFG);
      await tick();
      env.push(0, 40);
      env.run(2);
      const seen = tempos(env.engine);
      env.video.currentTime += by;
      env.run(5);
      const paid = seen.reduce((sum, x) => sum + (x - speed) * 0.1, 0);
      const bent = seen.filter((x) => Math.abs(x - speed) > 1e-6).length;
      t(`tempo (${how}): a sound 0.1 s off is moved by 0.0798 s, within 1 ms`, Math.abs(paid - 0.798 * by) < 0.001, `${paid.toFixed(4)} s`);
      t(`tempo (${how}): ...at ${how2}`, bent === pieces, `${bent} pieces`);
      t(`tempo (${how}): ...and then it is the speed to the digit`, seen.slice(-10).every((x) => x === speed), seen.slice(-3).join());
      env.engine.destroy();
    }
  }

  // A seek while some of it is still owed: the new place owes nothing.
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 40);
    env.run(2);
    const seen = tempos(env.engine);
    env.video.currentTime -= 0.2;
    for (let i = 0; i < 60 && !seen.some((x) => x !== 1.5); i++) env.run(TICK_S);
    t('tempo: a sound 0.2 s ahead is being made good', seen[seen.length - 1] === 1.44, String(seen[seen.length - 1]));
    env.video.fire('seeking');
    env.video.currentTime = 20;
    env.push(18, 40);
    const c1 = env.ctx.currentTime;
    const upToHere = seen.length;
    env.run(3);
    const after = seen.slice(upToHere);
    const q = live(env.ctx).filter((s) => s.when >= c1);
    const off = offsets(q, (T) => 20 + (T - c1) * 1.5);
    t('tempo: a seek in the middle of it: the new place is played at the speed', after.length > 25 && after.every((x) => x === 1.5),
      `${Math.min(...after)} to ${Math.max(...after)}`);
    t('tempo: ...in step from the start', q.length > 20 && within(off, 0.1), `max ${max(off).toFixed(3)} s`);
    env.engine.destroy();
  }

  // A jump while some of it is still owed is a jump: two readings beyond 0.25 s start
  // the sound anew, and what is owed is no part of them.
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 40);
    env.run(2);
    env.video.currentTime -= 0.2;
    const seen = tempos(env.engine);
    env.run(2.2); // the second correction, of 0.117 s, has begun
    const bent = seen[seen.length - 1];
    const stopped = () => env.ctx.sources.filter((s) => s.stoppedAt !== undefined).length;
    const before = stopped();
    env.video.currentTime -= 0.14; // about 0.3 s ahead in all, 0.1 s of it owed
    env.run(0.1);
    t('tempo: some of 0.2 s is still being made good, by no stop', bent === 1.44 && before === 0, `${bent}, ${before} stopped`);
    t('tempo: a jump to 0.3 s in the middle of it starts the sound anew', stopped() > 0, `${stopped()} stopped`);
    env.engine.destroy();
  }

  // What the engine takes the sound to be (`content`) must stay true over many changes of
  // tempo, or the sound slips off the picture with no drift to show it: ten minutes, the two
  // clocks a little apart. The first channel is even, so the stretch, which joins its frames
  // where that channel fits best, takes each from the same place.
  for (const [speed, videoRate, often] of [[1.5, 0.999, 20], [1.75, 0.99, 280]]) {
    const how = `${speed}x, the picture ${videoRate === 0.99 ? 1 : 0.1}% slow`;
    const env = setup(AudioEngine, { speed, videoRate, pcmRate: 8000, ctxRate: 8000, even: true });
    env.engine.configure({ ...CFG, sampleRate: 8000 });
    await tick();
    env.push(0, 1080);
    env.run(0.1);
    // Piece by piece: what its middle holds, less what the engine takes it to be there.
    const off = [];
    const { sources } = env.engine;
    const { add } = sources;
    sources.add = function (s) {
      const [one, content] = s.node.buffer.data; // `one` takes the ripple of the stretch's window out
      off.push(content.reduce((sum, x, i) => sum - x / one[i], 0) / content.length - (s.content + (s.dur / 2) * speed));
      env.ctx.sources.length = 0;
      return add.call(this, s);
    };
    const seen = tempos(env.engine);
    env.run(600);
    const bends = seen.filter((x, i) => i && x !== speed && seen[i - 1] === speed).length;
    const mean = (a) => a.reduce((sum, x) => sum + x, 0) / a.length;
    const slip = mean(off.slice(-100)) - mean(off.slice(0, 100));
    t(`tempo (${how}): bent again and again in ten minutes`, bends > often && off.length > 5900, `${bends} times, ${off.length} pieces`);
    t(`tempo (${how}): the sound is still where the engine takes it to be, within 0.5 ms`, Math.abs(slip) < 0.0005,
      `${(slip * 1000).toFixed(2)} ms off`);
    env.engine.destroy();
  }

  // The sound so far ahead that it waits for the picture for longer than the queue is long
  // (1 s): nothing is made until then, and what the old sound owed goes with it, or it
  // would bend the new one away from the picture.
  {
    const env = setup(AudioEngine, { speed: 0.25, start: 5 });
    env.engine.configure(CFG);
    await tick();
    env.push(0, 40);
    env.run(2);
    env.video.currentTime -= 0.2;
    const seen = tempos(env.engine);
    env.run(2.2); // the second correction, of 0.117 s, has begun
    const bent = seen[seen.length - 1];
    env.video.currentTime -= 0.2; // about 0.35 s ahead in all: 1.4 s of waiting at 0.25x
    env.run(0.1);
    const upToHere = seen.length;
    const c1 = env.ctx.currentTime;
    const v1 = env.video.currentTime;
    env.run(0.25);
    const meanwhile = seen.length - upToHere;
    env.run(6);
    const after = seen.slice(upToHere);
    const q = live(env.ctx).filter((s) => s.when >= c1);
    const off = offsets(q, (T) => v1 + (T - c1) * 0.25);
    t('tempo: the sound waits for longer than the queue, some of 0.2 s still owed', bent === 0.21 && meanwhile === 0, `${bent}, ${meanwhile} pieces`);
    t('tempo: after the wait it is played at the speed', after.length > 40 && after.every((x) => x === 0.25), `${Math.min(...after)} to ${Math.max(...after)}`);
    t('tempo: ...and in step from the start', q.length > 40 && within(off, 0.03), `max ${max(off).toFixed(3)} s`);
    env.engine.destroy();
  }

  // In step: nothing to make good, at any speed.
  for (const speed of [0.25, 1.5, 2]) {
    const env = setup(AudioEngine, { speed });
    env.engine.configure(CFG);
    await tick();
    env.push(0, 50);
    env.run(1);
    const seen = tempos(env.engine);
    env.run(20);
    t(`tempo (${speed}x, in step): never bent`, seen.length > 190 && seen.every((x) => x === speed), `${seen.length} pieces`);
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

  // ---- A piece is made in the same arrays every time ----
  // So that it leaves no garbage. Opus comes with its channels mixed and is taken apart
  // first, in one array for all frames.
  for (const interleaved of [false, true]) {
    const env = setup(AudioEngine, { pcmRate: 44100, interleaved });
    env.engine.configure({ ...CFG, sampleRate: 44100 });
    await tick();
    env.push(0, 40);
    env.run(2);
    const F32 = global.Float32Array;
    const { slice } = F32.prototype;
    const made = {};
    // The line of src/speed that made one; the stand-ins' own do not count.
    const count = () => {
      const by = /src\/speed\/([\w-]+)\.js/.exec(new Error().stack.split('\n')[3]);
      if (by) made[by[1]] = (made[by[1]] || 0) + 1;
    };
    global.Float32Array = new Proxy(F32, {
      construct(target, args) {
        count();
        return new target(...args);
      }
    });
    F32.prototype.slice = function (...args) {
      count();
      return slice.apply(this, args);
    };
    const pieces = env.ctx.sources.length;
    const frames = env.inputs.length;
    try {
      env.run(5);
    } finally {
      global.Float32Array = F32;
      F32.prototype.slice = slice;
    }
    const queued = env.ctx.sources.length - pieces;
    const own = 2 * (env.inputs.length - frames);
    t(`${interleaved ? 'interleaved: ' : ''}no array is made for a piece, only those each decoded frame is kept in`, queued === 50 && own > 600 && JSON.stringify(made) === `{"audio-engine":${own}}`,
      `${queued} pieces, ${JSON.stringify(made)} for ${own}`);
    env.engine.destroy();
  }

  // The first Opus frame of a stream is shorter than the rest, by what the encoder says to leave out.
  {
    const env = setup(AudioEngine);
    const opus = (timestamp, n) => ({
      timestamp, sampleRate: RATE, numberOfFrames: n, numberOfChannels: 2, format: 'f32', close() { },
      copyTo(buf) {
        if (buf.length < n * 2) throw new RangeError('destination is not large enough');
        for (let i = 0; i < n; i++) buf.set([n + i, -n - i], i * 2);
      }
    });
    env.engine.onAudioData(opus(0, 648));
    env.engine.onAudioData(opus(13500, 960));
    env.engine.onAudioData(opus(33500, 480));
    const count = (n) => Array.from({ length: n }, (_, i) => n + i).join();
    t('interleaved: frames of 648, 960 and 480 samples are each taken apart whole',
      env.engine.pcm.map((p) => p.n).join() === '648,960,480' && env.engine.pcm.every((p) => p.ch.length === 2 && p.ch[0].join() === count(p.n) && p.ch[1].length === p.n && p.ch[1].every((v, i) => v === -p.ch[0][i])),
      env.engine.pcm.map((p) => `${p.n}: ${p.ch.map((c) => `${c.length} from ${c[0]}`).join()}`).join(' | '));
    env.engine.destroy();
  }

  // ---- The decoded audio is held in order of time ----
  // Sorted only where it is not: there are some 200 blocks of it, and one more many times a second.
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 40);
    env.run(2);
    const { sort } = Array.prototype;
    const sorts = (fn) => {
      let n = 0;
      Array.prototype.sort = function (by) {
        if (this === env.engine.pcm) n++;
        return sort.call(this, by);
      };
      try {
        fn();
      } finally {
        Array.prototype.sort = sort;
      }
      return n;
    };
    const inOrder = () => env.engine.pcm.every((p, i, all) => !i || all[i - 1].t <= p.t);
    const mark = env.inputs.length;
    const straight = sorts(() => env.run(5));
    const came = env.inputs.length - mark;
    t('decoded frame by frame: nothing is sorted', straight === 0 && came === 351 && inOrder(), `${straight} sorts for ${came} frames`);
    const at = env.video.currentTime + 1;
    const again = sorts(() => {
      env.engine.discard(at, at + 0.5);
      env.push(at, at + 0.5);
      env.run(0.1);
    });
    t('a part sent again: goes where it belongs', again === 24 && inOrder(), `${again} sorts`);
    // Two blocks half a sample apart, cut in the middle: what is left of the first starts after what is left of the second.
    const block = (timestamp) => ({ timestamp, sampleRate: RATE, numberOfFrames: FRAME, numberOfChannels: 2, format: 'f32-planar', copyTo() { }, close() { } });
    env.engine.pcm = [];
    env.engine.onAudioData(block(101000000));
    env.engine.onAudioData(block(101000010));
    env.engine.discard(100, 101.01011);
    const turned = env.engine.pcm.length === 2 && !inOrder();
    env.engine.onAudioData(block(101030000));
    t('what a cut leaves the wrong way round is put right with the next frame', turned && env.engine.pcm.length === 3 && inOrder(), JSON.stringify(env.engine.pcm.map((p) => p.t)));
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
    env.push(0, 1);
    await tick();
    t('configure twice before the check answers: only the latest gets a decoder',
      env.decoders.length === 1 && env.engine.decoder === env.decoders[0] && env.decoders[0].cfg.sampleRate === RATE,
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
    env.push(0, 1);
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
    env.engine.configure({ ...CFG, sampleRate: 44100 });
    t('configure: the replaced one that failed is checked anew when it comes back', pending.length === 4 && pending[3].cfg.sampleRate === 44100, String(pending.length));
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
  // A reload or a skip of YouTube's own sends no 'seeking': one reading beyond
  // 0.5 s, or two in a row beyond 0.25 s on the same side, stops the queue and
  // starts the audio again at the new position.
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
    const late = live(env.ctx).filter((s) => queued.includes(s));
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
  // After a reload a TV can play the picture more slowly for its first 2 s, so
  // the audio runs ahead of it. It must not go back over what was heard: it
  // waits for the picture.
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(4); // Long enough for the picture's pace not to be watched any more.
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

  // ---- A start at another pace than the speed ----
  // For about 2 s after a start some TVs play the picture at 1x, whatever the speed. The
  // sound goes at the picture's pace then, with no silence and nothing left out or played twice.
  /**
   * A jump to `to` s, of a new engine or of `env`, and what is heard in the `seconds` after it: `env`, and for every 10 ms the
   * level, the content, and how far that is ahead of the picture. `pace(T)`: how fast the
   * picture plays T s after the jump. `steps`: the audio clock shows its time only every so
   * often (s), `videoSteps`: the video's every so many ticks, `frame`: and whole pictures of
   * that length (s) only. `hole`: from where to where (s) there is no sound. `paused`: in a pause,
   * without a jump where `to` is null.
   */
  const afterJump = async ({ env, to = 20, speed = 1.5, pace, seconds = 7, steps = 0, videoSteps = 1, frame = 0, hole = null, paused = false }) => {
    if (!env) {
      env = setup(AudioEngine, { speed, even: true });
      env.engine.configure(CFG);
      await tick();
      env.push(0, hole ? hole[0] : 50);
      if (hole) env.push(hole[1], 50);
      env.runSteps(2, [videoSteps]);
    }
    if (paused) {
      env.video.paused = true;
      env.video.fire('pause');
      env.run(0.5, { frozen: true });
    }
    if (to === null) to = env.video.currentTime;
    else {
      env.video.fire('seeking');
      env.video.currentTime = to;
    }
    env.video.paused = false;
    env.video.fire('playing');
    const before = new Set(env.ctx.sources);
    const t0 = env.ctx.currentTime;
    const shown = [to];
    let pos = to;
    for (let i = 1; i * TICK_S < seconds + 1e-9; i++) {
      pos += TICK_S * pace((i - 1) * TICK_S + 1e-9);
      shown.push(pos);
      if (i % videoSteps === 0) env.video.currentTime = frame ? Math.floor(pos / frame + 1e-6) * frame : pos;
      const T = t0 + i * TICK_S;
      env.ctx.currentTime = (steps ? t0 + Math.floor((T - t0) / steps + 1e-6) * steps : T) - TICK_S;
      env.run(TICK_S, { frozen: true });
    }
    const picture = (T) => {
      const i = Math.min(shown.length - 2, Math.floor(T / TICK_S + 1e-9));
      return shown[i] + (shown[i + 1] - shown[i]) * (T / TICK_S - i);
    };
    const mine = env.ctx.sources.filter((s) => !before.has(s));
    const heard = [];
    // From the first step of the video's clock on: before it nobody knows that the picture plays.
    for (let T = videoSteps * TICK_S + 0.1; T < seconds - 0.1; T += 0.01) {
      let level = 0;
      let top = 0;
      let content = null;
      for (const s of mine) {
        const n = Math.floor((t0 + T - s.when) * RATE + 1e-6);
        if (n < 0 || n >= s.buffer.length || t0 + T >= (s.stoppedAt === undefined ? Infinity : s.stoppedAt)) continue;
        const [one, minus] = s.buffer.data;
        const part = one[n] * s.wentTo.at(t0 + T);
        level += part;
        if (part <= top) continue;
        top = part;
        content = -minus[n] / one[n];
      }
      heard.push({ T, level, content, ahead: content - picture(T) });
    }
    const stopped = mine.filter((s) => s.stoppedAt !== undefined);
    return { env, mine, heard, t0, requeued: stopped.length, times: new Set(stopped.map((s) => s.toldAt)).size };
  };
  /** The largest part of `heard`, from `from` to `to` s after the jump, that `of` gives. */
  const most = (heard, from, to, of) => heard.filter((h) => h.T >= from && h.T < to).reduce((m, h) => Math.max(m, of(h)), 0);
  /** How far the content heard is from going on smoothly, at most: what is left out or played twice (s). */
  const torn = (heard, speed) => heard.reduce((m, h, i) => (i ? Math.max(m, Math.abs(h.content - heard[i - 1].content - 0.01 * speed)) : m), 0);

  const slowFor = (speed, first, seconds) => (T) => (T < seconds ? first : speed);
  /** As `pace`, but `at` s after the jump the picture is at once `by` s further on, without an event. */
  const hop = (at, by, pace) => (T) => pace(T) + (T >= at && T < at + TICK_S ? by / TICK_S : 0);
  for (const [name, opts, ahead] of [
    ['1.5x, the picture at 1x for 2 s', { pace: slowFor(1.5, 1, 2) }, 0.29],
    ['1.5x, the picture at 1.2x for 2 s', { pace: slowFor(1.5, 1.2, 2) }, 0.24],
    ['1.25x, the picture at 1x for 2 s', { speed: 1.25, pace: slowFor(1.25, 1, 2) }, 0.22],
    ['2x, the picture at 1x for 2 s', { speed: 2, pace: slowFor(2, 1, 2) }, 0.45],
    ['0.5x, the picture at 1x for 2 s', { speed: 0.5, pace: slowFor(0.5, 1, 2) }, 0.3],
    ['0.25x, the picture at 1x for 2 s', { speed: 0.25, pace: slowFor(0.25, 1, 2) }, 0.45],
    ['1.5x, the picture at 1x for 2 s, the audio clock in steps', { pace: slowFor(1.5, 1, 2), steps: 0.1 }, 0.35],
    ['1.5x, the picture at 1x for 2 s, the video clock in steps', { pace: slowFor(1.5, 1, 2), videoSteps: 5 }, 0.42],
    ['2x, the picture at 1x for 2 s, the video clock in steps', { speed: 2, pace: slowFor(2, 1, 2), videoSteps: 4 }, 0.75],
    ['0.25x, the picture at 1x for 2 s, the video clock in steps', { speed: 0.25, pace: slowFor(0.25, 1, 2), videoSteps: 4, seconds: 10 }, 0.5],
    ['1.5x, the picture ever faster for 2 s', { pace: (T) => Math.min(1.5, 1 + T / 4) }, 0.24],
    ['1.5x, the picture at 1x for 5 s', { pace: slowFor(1.5, 1, 5), seconds: 10 }, 0.29],
    ['1.5x, the picture at 1x only 2 s later', { pace: slowFor(1, 1.5, 2) }, 0.29]
  ]) {
    const { env, mine, heard, requeued } = await afterJump(opts);
    const { speed = 1.5 } = opts;
    t(`a start at another pace, ${name}: the sound is queued anew`, requeued > 0, requeued);
    // The audio clock may be a little further than it shows.
    const soonest = mine.filter((s) => s.stoppedAt !== undefined).reduce((m, s) => Math.min(m, s.when - s.toldAt), Infinity);
    t(`a start at another pace, ${name}: what may play already is left alone`, soonest >= 0.15 - 1e-9, `${soonest.toFixed(3)} s ahead`);
    const quietest = Math.min(...heard.map((h) => h.level));
    t(`a start at another pace, ${name}: no silence`, quietest > 0.7, quietest.toFixed(2));
    t(`a start at another pace, ${name}: nothing is left out or played twice`, torn(heard, speed) < 0.05, `${torn(heard, speed).toFixed(3)} s`);
    const off = most(heard, 0, 7, (h) => Math.abs(h.ahead));
    t(`a start at another pace, ${name}: never further from the picture than ${ahead} s`, off < ahead, `${off.toFixed(3)} s`);
    if (ahead < 0.3 && opts.pace(0) !== speed) {
      const soon = most(heard, 1.7, 2, (h) => Math.abs(h.ahead));
      t(`a start at another pace, ${name}: in step with it within 1.7 s`, soon < 0.15, `${soon.toFixed(3)} s`);
    }
    const end = most(heard, (opts.seconds || 7) - 2, 10, (h) => Math.abs(h.ahead));
    t(`a start at another pace, ${name}: in step once it is over`, end < 0.1, `${end.toFixed(3)} s`);
    env.engine.destroy();
  }

  // As the picture gets to the speed the sound is behind it, which is what a viewer sees: hardly, and not for long.
  for (const [speed, atMost, forMs] of [[1.5, 0.2, 450], [2, 0.4, 600]]) {
    const { env, heard } = await afterJump({ speed, pace: slowFor(speed, 1, 1.7) });
    const late = heard.filter((h) => h.ahead < -0.1).length * 10;
    const off = most(heard, 1.7, 7, (h) => -h.ahead);
    t(`${speed}x, the picture at 1x for 1.7 s: the sound is never more than ${atMost} s behind it`, off < atMost, `${off.toFixed(3)} s`);
    t(`${speed}x, the picture at 1x for 1.7 s: more than 0.1 s behind it for ${forMs} ms at most`, late < forMs, `${late} ms`);
    env.engine.destroy();
  }

  // The speed never comes: the sound stays at the picture's pace.
  {
    const { env, heard } = await afterJump({ pace: () => 1.2, seconds: 9 });
    const quietest = Math.min(...heard.map((h) => h.level));
    const off = most(heard, 2.5, 9, (h) => Math.abs(h.ahead));
    t('a picture that never gets to the speed: no silence', quietest > 0.7, quietest.toFixed(2));
    t('a picture that never gets to the speed: in step with it', off < 0.05, `${off.toFixed(3)} s`);
    env.engine.destroy();
  }

  // A clock that shows whole pictures only tells a pace a little wrong. The sound is not made
  // anew for that again and again: once for the slower picture, and once as it gets to the speed.
  // (At 1.08x, which is taken for 1x at first, it may be a few times.)
  for (const fps of [24, 25, 30]) {
    for (const pace of [1, 1.02, 1.04, 1.14, 1.22, 1.24, 1.28, 1.34]) {
      const { env, heard, times } = await afterJump({ pace: () => pace, frame: 1 / fps, seconds: 6 });
      t(`a picture that stays at ${pace}x, a clock of ${fps} pictures a second: the sound is queued anew once`, times === 1, times);
      const off = most(heard, 3, 6, (h) => Math.abs(h.ahead));
      t(`a picture that stays at ${pace}x, a clock of ${fps} pictures a second: the sound stays with it`, off < 0.15, `${off.toFixed(3)} s`);
      env.engine.destroy();
    }
  }
  for (const fps of [24, 25]) {
    const { env, heard, times } = await afterJump({ pace: slowFor(1.5, 1, 1.7), frame: 1 / fps });
    t(`1.5x, the picture at 1x for 1.7 s, a clock of ${fps} pictures a second: the sound is queued anew twice`, times === 2, times);
    const late = most(heard, 1.7, 7, (h) => -h.ahead);
    t(`1.5x, the picture at 1x for 1.7 s, a clock of ${fps} pictures a second: the sound is never more than 0.25 s behind it`, late < 0.25, `${late.toFixed(3)} s`);
    const off = most(heard, 4, 7, (h) => Math.abs(h.ahead));
    t(`1.5x, the picture at 1x for 1.7 s, a clock of ${fps} pictures a second: in step once it is over`, off < 0.1, `${off.toFixed(3)} s`);
    env.engine.destroy();
  }

  // While the picture plays at 1x it goes back a little without an event: the sound waits at its pace, and goes on where it was.
  {
    const { env, heard } = await afterJump({ speed: 2, pace: hop(1.5, -0.3, () => 1), seconds: 5 });
    const silent = heard.filter((h) => h.content === null);
    const last = heard.filter((h) => h.content !== null && h.T < 1.7).pop();
    const next = heard.find((h) => h.content !== null && h.T > silent[0].T);
    t('2x, the picture at 1x goes back 0.3 s: a silence of about that long', Math.abs(silent.length * 0.01 - 0.3) < 0.05, `${silent.length * 10} ms`);
    t('2x, the picture at 1x goes back 0.3 s: nothing is played twice after it', Math.abs(next.content - last.content) < 0.05, `${(next.content - last.content).toFixed(3)} s`);
    const off = most(heard, next.T, 5, (h) => Math.abs(h.ahead));
    t('2x, the picture at 1x goes back 0.3 s: in step from there on', off < 0.03, `${off.toFixed(3)} s`);
    env.engine.destroy();
  }
  // A hole in the sound, met while the picture plays at 1x.
  {
    const { env, heard } = await afterJump({ speed: 2, pace: () => 1, seconds: 5, hole: [22, 22.5] });
    const after = heard.filter((h) => h.content > 22.4);
    const off = most(after, 0, 5, (h) => Math.abs(h.ahead));
    t('2x, the picture at 1x, a hole in the sound: in step from its end on', after.length > 100 && off < 0.03, `${off.toFixed(3)} s`);
    env.engine.destroy();
  }

  // Only what a change of pace left is made good that fast: later, and after a new start, a small offset is by 4% at most.
  {
    /** The fastest and the slowest the sound goes from `from` s on, over 0.2 s each. */
    const tempos = (heard, from) => {
      const all = heard.slice(20).map((h, i) => ({ T: heard[i].T, tempo: (h.content - heard[i].content) / 0.2 })).filter((h) => h.T >= from).map((h) => h.tempo);
      return [Math.min(...all), Math.max(...all)];
    };
    const later = await afterJump({ pace: hop(7.5, 0.07, slowFor(1.5, 1, 2)), seconds: 10 });
    const [, most4] = tempos(later.heard, 8);
    t('a start at another pace, long over: a small offset is made good by 4% at most', most4 > 1.53 && most4 < 1.59, most4.toFixed(3));
    later.env.engine.destroy();
    const first = await afterJump({ pace: () => 1, seconds: 2 });
    await afterJump({ env: first.env, to: 30, pace: () => 1.5, seconds: 2 });
    const second = await afterJump({ env: first.env, to: 10, pace: hop(0.6, -0.07, () => 1.5), seconds: 4 });
    const [least4] = tempos(second.heard, 1);
    t('a new start soon after one at another pace: a small offset is made good by 4% at most', first.requeued > 0 && second.requeued === 0 && least4 > 1.41 && least4 < 1.47, `${least4.toFixed(3)}, ${first.requeued}, ${second.requeued}`);
    second.env.engine.destroy();
  }

  // One reading of the video's clock that is a little further on is not yet the way back to the speed.
  {
    const odd = (T) => (T >= 1.5 && T < 1.5 + TICK_S ? 2.3 : T >= 1.5 + TICK_S && T < 1.5 + 2 * TICK_S ? 0.1 : 1.2);
    const even = await afterJump({ pace: () => 1.2, seconds: 3 });
    const once = await afterJump({ pace: odd, seconds: 3 });
    t('a picture at another pace, one odd reading: the sound is not queued anew for it', even.requeued > 0 && once.requeued === even.requeued, `${once.requeued}, without it ${even.requeued}`);
    even.env.engine.destroy();
    once.env.engine.destroy();
  }

  // At the speed from the start there is nothing to do, whatever the clocks show.
  for (const [name, opts] of [
    ['', {}],
    [', the audio clock in steps', { steps: 0.1 }],
    [', the video clock in steps', { videoSteps: 5 }],
    [', 3% slow', { pace: () => 1.455 }],
    [', the picture 0.15 s further on with its second step', { pace: (T) => (T >= TICK_S && T < 2 * TICK_S ? 4.5 : 1.5) }]
  ]) {
    const { env, mine, requeued } = await afterJump({ pace: () => 1.5, ...opts });
    t(`a start at the speed${name}: nothing is queued anew`, mine.length > 60 && requeued === 0, `${requeued} of ${mine.length}`);
    env.engine.destroy();
  }

  // A picture that hardly moves or races is not followed all the way, nor once the pace was put
  // right (PACE_KNOWN_S).
  for (const [name, first, low, high, from, seconds] of [
    ['hardly moves', 0.2, 0.35, 0.75, 0.5, 1.2],
    ['races', 4, 1.6, 2.4, 0.5, 1.2],
    ['hardly moves for long', 0.2, 0.35, 0.75, 2.5, 4],
    ['races for long', 4, 1.6, 2.4, 2.5, 4]
  ]) {
    const { env, mine, t0 } = await afterJump({ pace: () => first, seconds });
    // How fast the content goes on in the sound queued from then on, by what each piece holds.
    const tempos = mine.filter((s) => s.when > t0 + from).map(({ buffer: { data: [one, minus], length } }) => {
      const at = (n) => -minus[n] / one[n];
      return (at(length - 1) - at(1200)) / ((length - 1201) / RATE);
    });
    const mean = tempos.reduce((a, b) => a + b, 0) / tempos.length;
    t(`a picture that ${name} after a start: the sound stays at a pace that can be listened to`, tempos.length > 3 && mean > low && mean < high, `${mean.toFixed(2)}x over ${tempos.length}`);
    env.engine.destroy();
  }

  // A video that started slowly once mostly does so at the next start too: the sound begins at
  // that pace. Where the picture then plays at the speed, it follows, and the next start is at the speed.
  {
    const starts = [
      ['the first', 20, slowFor(1.5, 1, 1.7), 2, 0.3],
      ['the next', 30, slowFor(1.5, 1, 1.7), 3, 0.05],
      ['one at the speed at once', 5, () => 1.5, 2, 0.35],
      ['the one after that', 35, () => 1.5, 0, 0.06]
    ];
    let env;
    for (const [name, to, pace, queuedAnew, furthest] of starts) {
      const r = await afterJump({ env, to, pace, seconds: 5 });
      ({ env } = r);
      t(`starts of a slow video, ${name}: the times the sound is queued anew: ${queuedAnew}`, r.times === queuedAnew, r.times);
      const off = most(r.heard, 0, 5, (h) => Math.abs(h.ahead));
      t(`starts of a slow video, ${name}: never further from the picture than ${furthest} s`, off < furthest, `${off.toFixed(3)} s`);
      const quietest = Math.min(...r.heard.map((h) => h.level));
      t(`starts of a slow video, ${name}: no silence`, quietest > 0.7, quietest.toFixed(2));
    }
    const early = await afterJump({ env, to: 10, pace: slowFor(1.5, 1, 1.7), seconds: 5 });
    const again = await afterJump({ env, to: 25, pace: slowFor(1.5, 1, 1.7), seconds: 5 });
    const ahead = (r) => r.heard.filter((h) => h.ahead > 0.05).length * 10;
    t('starts of a slow video: the sound runs ahead of the picture at the first only', ahead(early) > 300 && ahead(again) === 0, `${ahead(early)} and ${ahead(again)} ms`);
    env.engine.destroy();
  }

  // Paused just after the sound was queued anew: the old one, which goes on for a moment, stops too.
  {
    const { env, mine, requeued } = await afterJump({ pace: () => 1, seconds: 0.35 });
    const now = env.ctx.currentTime;
    const old = mine.filter((s) => s.when <= now && s.when + s.buffer.length / RATE > now + FADE_S);
    t('paused just after the sound was queued anew: the old one still plays', requeued > 0 && old.length === 1 && old[0].stoppedAt === undefined, `${requeued}, ${old.length}`);
    env.video.paused = true;
    env.video.fire('pause');
    const level = max(Array.from(wave(env.ctx, now + FADE_S, now + 1)));
    t('paused just after the sound was queued anew: silence', level === 0, level);
    env.engine.destroy();
  }

  // The audio clock stands just after that: the old one, planned for a moment more, is gone as the clock goes on.
  {
    const { env, mine } = await afterJump({ pace: () => 1, seconds: 0.35 });
    const now = env.ctx.currentTime;
    const old = mine.filter((s) => s.when > now && s.stoppedAt > now);
    const planned = max(Array.from(wave(env.ctx, now + 0.1, now + 0.25)));
    Object.assign(env.clock, { stands: true, wakes: false });
    for (let i = 1; i <= 30; i++) {
      env.video.currentTime += TICK_S;
      env.run(TICK_S, { frozen: true });
    }
    t('the audio clock stands just after the sound was queued anew: the old one was still to play', old.length > 0 && planned > 0.9 && env.ctx.currentTime === now, `${old.length}, ${planned.toFixed(2)}`);
    const level = max(Array.from(wave(env.ctx, now, now + 1)));
    t('the audio clock stands just after the sound was queued anew: nothing of the old one is left', level === 0, level.toFixed(2));
    env.engine.destroy();
  }

  // The same while the sound waits for a picture that jumped back without an event: all of the old one is still to come.
  {
    const { env, mine } = await afterJump({ speed: 0.5, pace: (T) => (T < 0.5 ? 0.5 : T < 0.5 + TICK_S ? -0.55 / TICK_S : 1), seconds: 0.9 });
    const now = env.ctx.currentTime;
    const next = Math.min(...mine.filter((s) => s.stoppedAt > now).map((s) => s.when));
    t('queued anew while the sound waits for the picture: all of the old one is still to come', next > now + 0.1 && next < Infinity, `${(next - now).toFixed(2)} s`);
    env.video.paused = true;
    env.video.fire('pause');
    const level = max(Array.from(wave(env.ctx, now, now + 1.5)));
    t('queued anew while the sound waits for the picture, then paused: silence', level === 0, level);
    env.engine.destroy();
  }

  // Queued anew twice in a row, by a late tick, and then a pause.
  {
    const pace = slowFor(1.5, 1, 1.7);
    const { env } = await afterJump({ pace, seconds: 5 });
    const { mine } = await afterJump({ env, to: 30, pace, seconds: 1.4 });
    const told = () => new Set(mine.concat(env.ctx.sources).filter((s) => s.stoppedAt !== undefined).map((s) => s.toldAt)).size;
    const before = told();
    env.video.currentTime = 31.725;
    env.late(0.35);
    env.video.currentTime = 31.8;
    env.run(TICK_S, { frozen: true });
    t('a late tick at the change of pace: the sound is queued anew twice in a row', told() === before + 2, told() - before);
    const now = env.ctx.currentTime;
    env.video.paused = true;
    env.video.fire('pause');
    const level = max(Array.from(wave(env.ctx, now + FADE_S, now + 1.5)));
    t('queued anew twice in a row, then paused: silence', level === 0, level.toFixed(2));
    env.engine.destroy();
  }

  // From the second slow start on the sound changes its pace with the picture, as long after the
  // start as the last time; where that is wrong, it is put right. After a pause it is another time.
  {
    const leap = (turn) => (T) => (T < 0.25 || T >= turn ? 1.5 : 1);
    let env;
    for (const [name, to, turn, furthest, paused] of [
      ['the first', 20, 1.7, 0.3],
      ['the next', 30, 1.7, 0.15],
      ['one that turns sooner', 5, 1.3, 0.3],
      ['one that turns as late as the first', 35, 1.7, 0.3],
      ['the one after that', 10, 1.7, 0.15],
      ['the first after a pause', null, 0.9, 0.3, true],
      ['the next after a pause', null, 0.9, 0.15, true],
      ['a jump again', 30, 1.7, 0.15],
      ['a jump in a pause', 15, 1.7, 0.15, true]
    ]) {
      const r = await afterJump({ env, to, paused, pace: leap(turn), seconds: 5 });
      ({ env } = r);
      const off = most(r.heard, 0, 5, (h) => Math.abs(h.ahead));
      t(`slow starts with a leap, ${name}: never further from the picture than ${furthest} s`, off < furthest, `${off.toFixed(3)} s`);
      const end = most(r.heard, 3.5, 5, (h) => Math.abs(h.ahead));
      t(`slow starts with a leap, ${name}: in step once it is over, with no silence`, end < 0.06 && Math.min(...r.heard.map((h) => h.level)) > 0.7, `${end.toFixed(3)} s`);
    }
    env.engine.destroy();
  }

  // At 0.25x a picture at half of that: the tempo that makes good what the sound is ahead stays above nothing.
  {
    const { env, heard, requeued } = await afterJump({ speed: 0.25, pace: () => 0.125, seconds: 6 });
    // Over a quarter of a second: from one 10 ms to the next, sound this slow always goes back a little.
    const least = heard.reduce((m, h, i) => (i < 25 ? m : Math.min(m, h.content - heard[i - 25].content)), Infinity);
    t('a start at half of 0.25x: the sound is queued anew', requeued > 0, requeued);
    t('a start at half of 0.25x: no silence, and the sound always goes on', Math.min(...heard.map((h) => h.level)) > 0.7 && least > 0, `${least.toFixed(4)} s in 0.25 s`);
    env.engine.destroy();
  }

  // What the player takes out just ahead of the sound heard, while that catches up with a faster picture.
  {
    const { env } = await afterJump({ speed: 0.5, pace: () => 1, seconds: 0.7 });
    const now = env.ctx.currentTime;
    const playing = live(env.ctx).find((s) => s.when <= now && s.when + s.buffer.length / RATE > now);
    const [one, minus] = playing.buffer.data;
    const n = Math.floor((now - playing.when) * RATE);
    const at = -minus[n] / one[n];
    env.engine.discard(at + 0.05, at + 0.1);
    t('discard just ahead of a sound that catches up: it stops', live(env.ctx).length === 0, `${live(env.ctx).length} left`);
    env.engine.destroy();
  }

  // ---- A jump back with a silence in the queue ----
  // A wait for the picture leaves a silence in the queue (nextWhen on, the
  // content not). A jump back while it is still to come counts only the queued
  // audio as not heard yet, or it would go back over what was heard.
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(2);
    env.engine.nextWhen += 0.15; // a 0.15 s silence at the end of the queue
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
    t('a silence in the queue, then a jump back: nothing heard is played again', replayed < 0.02,
      `${replayed.toFixed(3)} s played twice`);
    env.engine.destroy();
  }

  // ---- A jump back with content skipped at the end of the queue ----
  // As after a hole in the audio (outContent on, the queued sources as they
  // were). A jump back of 0.52 s is within MAX_WAIT_S: it must wait, not count
  // the skip as heard (0.66 s, past the limit).
  {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(2);
    env.engine.inPos += 0.14; // 0.14 s of content skipped
    env.engine.outContent += 0.14;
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
    t('content skipped, then a jump back: nothing heard is played again', replayed < 0.02,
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
    env.engine.nextWhen += 0.15; // a 0.15 s silence at the end of the queue
    const over = env.engine.nextWhen;
    while (env.ctx.currentTime <= over - 0.15) env.run(TICK_S); // the silence playing
    for (const q of [...env.engine.sources]) if (q.when + q.dur <= env.ctx.currentTime) env.engine.sources.delete(q);
    t('a silence plays: what is queued starts after it', env.engine.sources.size > 0 && [...env.engine.sources].every((q) => q.when >= over - 1e-9) &&
      env.ctx.currentTime + 2 * TICK_S < over, `${env.engine.sources.size} queued, the clock at ${(env.ctx.currentTime - over).toFixed(3)} s`);
    // The picture back 0.55 s, no event. Two ticks tell it, and the silence still plays then.
    env.video.currentTime -= 0.55;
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
    t('a jump back while a silence plays: nothing heard is played again', replayed < 0.02,
      `${replayed.toFixed(3)} s played twice`);
    env.engine.destroy();
  }

  // ---- A second resync during the wait ----
  // A resync that waits for the picture queues its sources from what was heard
  // plus its 30 ms lead. A second jump before they start must count what was
  // heard, not that start, which is past MAX_WAIT_S.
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
    let at = (c) => c0 + (c - v0) / 1.5;
    env.heard = (from, end) => heardIn(env.ctx, from, end, at);
    env.jump = (to) => {
      env.video.currentTime = to;
      env.video.fire('seeking');
      const now = env.ctx.currentTime;
      at = (c) => now + (c - to) / 1.5;
    };
    // How far what is heard is from the picture that shows [from, end), every 10 ms; a silence is Infinity.
    env.offAt = (from, end) => Array.from({ length: Math.round((end - from) * 100) }, (_, i) => {
      const c = from + i * 0.01;
      const T = at(c);
      const s = env.ctx.sources.find((x) => x.when <= T && T < x.when + x.buffer.length / R && (x.stoppedAt === undefined || x.stoppedAt > T));
      return s ? Math.abs(s.buffer.data[0][Math.floor((T - s.when) * R)] - c) : Infinity;
    });
    return env;
  };

  /** How often `fn` asks a Set whether it holds something. */
  const lookups = (fn) => {
    const { has } = Set.prototype;
    let n = 0;
    Set.prototype.has = function (x) {
      n++;
      return has.call(this, x);
    };
    try {
      fn();
    } finally {
      Set.prototype.has = has;
    }
    return n;
  };

  // The controls: no removal, or nothing sent again, or a new decoder state.
  {
    const env = await playing(30);
    t('decode once: every frame up to 3 s ahead is decoded once, in order', sent(env, 0, 1) === frames(0, 188), sent(env, 0, 1));
    t('decode once: each sample is held once', env.pcm(1.2, 6) === '1', env.pcm(1.2, 6));
    env.video.paused = true;
    const paused = lookups(() => env.run(1));
    t('decode once: ticks on a paused video decode nothing again', env.inputs.length === 188 && env.pcm(1.2, 6) === '1',
      `${env.inputs.length} decoded, ${env.pcm(1.2, 6)}`);
    env.video.paused = false;
    const playingOn = lookups(() => env.run(1));
    t('decode once: playing on decodes only what comes next', sent(env, 0, 1) === frames(0, 235), sent(env, 188, 1));
    // Twenty ticks a second walk over the 100 or so frames of the next 3 s: what was sent is told by the frame itself.
    t('decode once: a tick looks nothing up for a frame already sent, and once for each it sends', paused === 0 && playingOn === 47,
      `${paused} lookups in a second paused, ${playingOn} in the next one playing`);
    env.engine.destroy();
  }
  {
    const env = await playing(30);
    const mark = env.inputs.length;
    // Past what is queued to be heard (to 4.5 s), which a removal stops.
    const before = env.pcm(4.8, 5.76);
    env.engine.discard(4.8, 5.76);
    env.run(3);
    t('removed, not sent again: silent there, heard before and after it',
      before === '1' && env.heard(3.1, 4.65) === '1' && env.heard(4.95, 5.61) === '-' && env.heard(6.1, 7.5) === '1',
      `held ${before}; heard ${env.heard(3.1, 4.65)} | ${env.heard(4.95, 5.61)} | ${env.heard(6.1, 7.5)}`);
    t('removed, not sent again: only the frames that come next are decoded', sent(env, mark, 1) === frames(188, 329),
      sent(env, mark, 1));
    env.engine.destroy();
  }
  // The sound goes on where it comes back, wherever between two ticks that is, and stays there:
  // the engine must know where it is, or it corrects a drift that is none.
  for (const [from, to] of [[4, 4.96], [4.4, 5.36], [4.8, 5.728], [4.8, 5.76]]) {
    const env = await playing(30);
    env.engine.discard(from, to);
    env.run(7);
    const off = env.offAt(to + 0.15, to + 6);
    t(`after a hole up to ${to} s: the sound is the content the picture shows then (within 35 ms), and later on too`,
      off.length > 500 && within(off, 0.035), `max ${max(off).toFixed(3)} s over ${off.length}`);
    env.engine.destroy();
  }
  {
    const env = await playing(30);
    const mark = env.inputs.length;
    env.engine.discard(0, 30);
    env.push(0, 30, 2);
    // From 0.1 s behind the picture to 3 s ahead.
    t('all removed, then the same times: each frame is decoded again, once',
      sent(env, mark, 2) === frames(91, 188) && sent(env, mark, 1) === '', `${sent(env, mark, 2)} / ${sent(env, mark, 1)}`);
    t('all removed, then the same times: only the new audio is held', env.pcm(2.912, 6) === '2', env.pcm(2.912, 6));
    env.run(2);
    t('all removed, then the same times: the new audio is heard', env.heard(3.3, 5.5) === '2', env.heard(3.3, 5.5));
    env.engine.destroy();
  }
  {
    const env = await playing(30);
    const mark = env.inputs.length;
    env.engine.discard(0, 30);
    env.engine.configure({ ...CFG32, description: new Uint8Array([0x12, 0x90]) });
    env.push(0, 30, 2);
    await tick();
    t('another configuration: its decoder gets each frame once, none of the old audio',
      env.decoders.length === 2 && sent(env, mark, 2) === frames(91, 188) && sent(env, mark, 1) === '' &&
      env.inputs.slice(mark).every((x) => x.decoder === env.decoders[1]),
      `${env.decoders.length} decoders, ${sent(env, mark, 2)} / ${sent(env, mark, 1)}`);
    env.run(2);
    t('another configuration: only its audio is held and heard', env.pcm(4.1, 9) === '2' && env.heard(3.3, 5.5) === '2',
      `held ${env.pcm(4.1, 9)}, heard ${env.heard(3.3, 5.5)}`);
    env.engine.destroy();
  }

  // ---- Another configuration on the way ----
  // The player may go on in another container (changeType(), then an init) with a minute of
  // the old sound still to come. What it sent before keeps its configuration, and is heard.
  // Frame 300 is at 9.6 s.
  const OTHER32 = { ...CFG32, description: new Uint8Array([0x12, 0x90]) };
  /** Version 1 up to 9.6 s, then version 2 in another configuration; the picture at 3 s. */
  const changing = async (cfg = OTHER32) => {
    const env = await playing(9.6);
    env.engine.configure(cfg);
    env.push(9.6, 24, 2, cfg.sampleRate);
    await tick();
    return env;
  };
  /** Whether each frame went to a decoder of its own configuration. */
  const own = (env, other = OTHER32) => env.inputs.every((x) => x.cfg === (x.version === 2 ? other : CFG32));
  /** Pieces that do not start where the one before ended, and pieces stopped. */
  const breaks = (env) => {
    const q = env.ctx.sources;
    const gaps = q.filter((s, i) => i && Math.abs(s.when - (q[i - 1].when + q[i - 1].buffer.length / env.ctx.sampleRate)) > 1e-6);
    return `${gaps.length} gaps, ${q.filter((s) => s.stoppedAt !== undefined).length} stopped`;
  };
  {
    const env = await changing();
    t('configured anew on the way: the old sound still ahead stays', env.engine.chunks.length === 750 && env.pcm(3, 5.9) === '1',
      `${env.engine.chunks.length} frames, ${env.pcm(3, 5.9)}`);
    env.run(8);
    t('configured anew on the way: each frame is decoded once, in its own configuration',
      sent(env, 0, 1) === frames(0, 300) && sent(env, 0, 2) === frames(300, 563) && own(env),
      `${sent(env, 0, 1)} / ${sent(env, 0, 2)}, own: ${own(env)}`);
    const heard = `${env.heard(3.1, 9.5)} | ${env.heard(9.7, 14.8)}`;
    t('configured anew on the way: the old sound to its end, then the new, in step', heard === '1 | 2', heard);
    t('configured anew on the way: with no gap and no cut', breaks(env) === '0 gaps, 0 stopped', breaks(env));
    await tick();
    t('configured anew on the way: one decoder more, and the old one closed when it had given all',
      env.decoders.map((d) => d.state).join() === 'closed,configured' && env.errors.length === 0,
      `${env.decoders.map((d) => d.state).join()}, ${env.errors.map(String).join()}`);
    env.engine.destroy();
  }
  // Another rate, or another number of channels: the stretcher is made for one of them.
  for (const [what, cfg] of [['another rate', { ...OTHER32, sampleRate: 48000 }], ['one channel', { ...OTHER32, numberOfChannels: 1 }]]) {
    const env = await changing(cfg);
    env.run(3);
    // A slow TV lives off what is queued while it makes the new stretcher.
    let least = Infinity;
    for (let i = 0; i < 40; i++) {
      env.run(TICK_S);
      least = Math.min(least, env.engine.nextWhen - env.ctx.currentTime);
    }
    t(`${what} on the way: as much is queued as before`, env.engine.outContent > 9.6 && least > 0.85, `${env.engine.outContent.toFixed(2)} s, least ${least.toFixed(3)} s`);
    env.run(3);
    const q = live(env.ctx).filter((s) => s.when > env.ctx.currentTime - 8);
    const v = env.video.currentTime;
    const T = env.ctx.currentTime;
    const off = offsets(q, (at) => v + (at - T) * 1.5);
    t(`${what} on the way: no gap, no cut, no error`, breaks(env) === '0 gaps, 0 stopped' && env.errors.length === 0,
      `${breaks(env)}, ${env.errors.map(String).join()}`);
    // The last piece of the old sound fades out and the first of the new one in.
    const near = offsets(q.filter((s) => s.when > T - 8 && Math.abs(v + (s.when - T) * 1.5 - 9.6) > 0.25), (at) => v + (at - T) * 1.5);
    t(`${what} on the way: in step before and after it`, off.length > 4000 && within(near, 0.05), `${off.length} samples, max ${max(near).toFixed(3)} s`);
    const kinds = seen(q.map((s) => s.buffer.numberOfChannels));
    t(`${what} on the way: played as it is`, kinds === (cfg.numberOfChannels === 1 ? '2 1' : '2') && own(env, cfg), kinds);
    env.engine.destroy();
  }
  {
    // The decoder is slow: the old sound is still with it as the first new frame is sent.
    const env = await playing(9.6);
    env.run(2); // the picture at 6 s, all but the last 0.6 s decoded
    env.hold.on = true;
    env.engine.configure(OTHER32);
    env.push(9.6, 24, 2);
    await tick();
    env.run(0.5);
    const old = env.hold.waiting.filter((w) => w.decoder === env.decoders[0]).length;
    t('configured anew, a slow decoder: both have work', old > 10 && env.hold.waiting.length > old, `${old} of ${env.hold.waiting.length}`);
    env.hold.on = false;
    env.release();
    await tick();
    t('configured anew, a slow decoder: what the old one gives late is taken', env.pcm(8, 9.6) === '1' && env.pcm(9.6, 9.7) === '2',
      `${env.pcm(8, 9.6)} | ${env.pcm(9.6, 9.7)}`);
    env.engine.destroy();
  }
  {
    // The player sends again, in the other configuration, what it had already: frames that lie half a frame off the old ones.
    const env = await playing(24);
    env.engine.configure(OTHER32);
    env.push(9.6, 24, 2, R, 0.016);
    await tick();
    const mark = env.inputs.length;
    env.run(8);
    const after = env.inputs.slice(mark).filter((x) => x.version === 1 && x.ts > 9.62e6).length;
    // 301 old ones: the last of them starts before the first new one.
    t('sent again in another configuration: the old frames there are gone', env.engine.chunks.length === 751 && after === 0 && own(env), `${env.engine.chunks.length} frames, ${after} old ones decoded`);
    const heard = `${env.heard(3.1, 9.5)} | ${env.heard(9.75, 14.8)}`;
    t('sent again in another configuration: the old sound up to there, then the new, two decoders in all', heard === '1 | 2' && env.decoders.length === 2 &&
      breaks(env) === '0 gaps, 0 stopped', `${heard}, ${env.decoders.length} decoders, ${breaks(env)}`);
    env.engine.destroy();
  }
  {
    // Back over the place where it changed, and on over it again.
    const env = await changing();
    env.run(8);
    env.jump(5);
    env.run(5);
    const heard = `${env.heard(5.3, 9.5)} | ${env.heard(9.7, 12)}`;
    t('a jump back over the change: the old sound again, then the new', heard === '1 | 2' && own(env) && env.errors.length === 0,
      `${heard}, ${env.errors.map(String).join()}`);
    env.engine.destroy();
  }
  {
    // A jump while the old decoder still gives: its sound does not come in after it.
    const env = await playing(9.6);
    env.run(2);
    env.hold.on = true;
    env.hold.leaky = true;
    env.engine.configure(OTHER32);
    env.push(9.6, 24, 2);
    await tick();
    env.run(0.5);
    const late = env.hold.waiting.splice(0);
    env.jump(15);
    env.hold.waiting.push(...late);
    env.release();
    t('a jump as both decoders work: neither gives anything any more', late.length > 20 && env.engine.pcm.length === 0 &&
      late.every((w) => w.data.closed === 1), `${late.length} late, ${env.engine.pcm.length} held`);
    env.engine.destroy();
  }
  {
    // The player sends a part again in the other container: it takes the place of what was there.
    const env = await playing(24);
    env.engine.configure(OTHER32);
    env.push(9.6, 16, 2);
    await tick();
    env.run(10);
    const heard = `${env.heard(3.1, 9.5)} | ${env.heard(9.7, 15.9)} | ${env.heard(16.1, 17.8)}`;
    t('a part in another configuration: old, new and old sound in turn', heard === '1 | 2 | 1' && own(env), heard);
    t('a part in another configuration: a decoder for each turn, not for each frame', env.decoders.length === 3 && env.errors.length === 0,
      `${env.decoders.length} decoders`);
    env.engine.destroy();
  }
  // The two seldom meet: the new sound starts a little after the end of the old, or before it.
  // The first is a hole, and the sound waits there as long as the picture takes. (One decoder
  // leaves a hole under 45 ms: "small holes", below.)
  for (const [what, late, cfg] of [['a hole of 40 ms', 0.04, OTHER32], ['a hole of 60 ms', 0.06, null], ['16 ms of both', -0.016, OTHER32],
    ['16 ms of both', -0.016, null]]) {
    const name = `${what} ${cfg ? 'where the configuration changes' : 'within one configuration'}`;
    const env = await playing(9.6);
    if (cfg) env.engine.configure(cfg);
    env.push(9.6, 24, 2, R, late);
    await tick();
    env.run(3.4); // the picture at 8.1 s
    const held = `${env.pcm(8, 9.58)} | ${env.pcm(9.6 + Math.min(late, 0), 9.6 + Math.max(late, 0))} | ${env.pcm(9.67, 11)}`;
    t(`${name}: each held once`, held === (late > 0 ? '1 | - | 2' : '1 | 2 | 2'), held);
    env.run(4.6);
    const gaps = late > 0 ? 1 : 0;
    t(`${name}: ${gaps ? 'one gap' : 'no gap'}, nothing stopped`, breaks(env) === `${gaps} gaps, 0 stopped`, breaks(env));
    const off = env.offAt(9.75, 14.8);
    t(`${name}: the new sound in step`, off.length > 400 && within(off, 0.035) && env.heard(3.1, 9.5) === '1' && env.heard(9.75, 14.8) === '2',
      `max ${max(off).toFixed(3)} s, ${env.heard(3.1, 9.5)} | ${env.heard(9.75, 14.8)}`);
    env.engine.destroy();
  }
  {
    // A hole whose frame is only late is none: it is waited for, and heard.
    const env = await playing(9.6);
    env.run(2.5); // the picture at 6.75 s, all of it decoded
    env.hold.on = true;
    env.push(9.6, 9.664, 1); // two frames, 64 ms
    env.hold.on = false;
    env.push(9.664, 24, 1);
    env.run(1.4); // less than half a second is queued
    const ahead = env.engine.inPos;
    env.release();
    env.run(4);
    t('a frame still being decoded is no hole', Math.abs(ahead - 9.6) < 0.001 && breaks(env) === '0 gaps, 0 stopped' &&
      env.heard(9.5, 12) === '1', `${ahead.toFixed(3)}, ${breaks(env)}, ${env.heard(9.5, 12)}`);
    env.engine.destroy();
  }
  {
    // Taken out by the player, and sent again a moment later: the engine is there already.
    const env = await playing(24);
    env.engine.discard(5.76, 5.824);
    env.run(1);
    const ahead = env.engine.inPos;
    env.push(5.76, 5.824, 2);
    const held = env.pcm(5.76, 5.824);
    env.run(4);
    const heard = env.heard(5.6, 8);
    t('a short part removed and sent again within a moment: no hole', Math.abs(ahead - 5.76) < 0.001 && held === '2' &&
      breaks(env) === '0 gaps, 0 stopped' && !/-|off/.test(heard), `${ahead.toFixed(3)}, ${held}, ${breaks(env)}, ${heard}`);
    env.engine.destroy();
  }
  {
    // Removed while both decoders work: what they had not given yet goes to new ones, in turn.
    const env = await playing(9.6);
    env.run(2);
    env.hold.on = true;
    env.hold.leaky = true;
    env.engine.configure(OTHER32);
    env.push(9.6, 24, 2);
    await tick();
    env.run(0.5);
    const late = env.hold.waiting.splice(0);
    const mark = env.inputs.length;
    env.engine.discard(9.6, 9.76);
    env.run(TICK_S);
    env.hold.on = false;
    await tick();
    const states = env.decoders.map((d) => d.state).join();
    env.hold.waiting.push(...late);
    env.release();
    const [first] = late.map((w) => Math.round(((w.data.timestamp / 1e6) * R) / FRAME));
    const from = Math.min(...env.inputs.slice(mark).map((x) => Math.round(((x.ts / 1e6) * R) / FRAME)));
    t('removed as both decoders work: the frames not given yet are decoded again, each in its own', late.length > 20 && first === from &&
      sent(env, mark, 1) === frames(first, 300) && sent(env, mark, 2).indexOf('300') === -1 && own(env), `${sent(env, mark, 1)} / ${sent(env, mark, 2)}`);
    t('removed as both decoders work: the ones before are closed, and give nothing more', states === 'closed,closed,closed,configured,configured' &&
      env.pcm(8, 9.6) === '1' && env.pcm(9.6, 9.7) === '-', `${states}; ${env.pcm(8, 9.6)} | ${env.pcm(9.6, 9.7)}`);
    env.engine.destroy();
    t('destroy() closes the one that only ends its work too', env.decoders.every((d) => d.state === 'closed'), env.decoders.map((d) => d.state).join());
  }
  {
    // The one that only ends its work fails.
    const env = await playing(9.6);
    env.run(2);
    env.hold.on = true;
    env.engine.configure(OTHER32);
    env.push(9.6, 24, 2);
    await tick();
    env.run(0.5);
    env.decoders[0].error(new Error('decode'));
    t('an error of the old decoder, with the old sound still to come: reported', env.errors.map((e) => e.message).join() === 'decode',
      env.errors.map(String).join());
    env.engine.destroy();
  }
  {
    // The same part again in the same configuration, after a change: as if it had not come.
    const env = await changing();
    env.run(3);
    const mark = env.inputs.length;
    env.push(9.6, 16, 2);
    t('sent again in the configuration it had: nothing is decoded again', env.inputs.length === mark && mark > 300, `${env.inputs.length - mark} of ${mark}`);
    env.run(4);
    t('sent again in the configuration it had: the sound goes on', breaks(env) === '0 gaps, 0 stopped' && env.decoders.length === 2, breaks(env));
    env.engine.destroy();
  }
  {
    // The new sound before the TV has said that it plays it.
    const env = await playing(3.2);
    const Decoder = env.engine.codecs.AudioDecoder;
    const supported = Decoder.isConfigSupported;
    let say;
    Decoder.isConfigSupported = () => new Promise((resolve) => { say = resolve; });
    env.engine.configure(OTHER32);
    env.push(3.2, 24, 2);
    env.run(0.1);
    t('a configuration not answered for yet: its frames wait', sent(env, 0, 2) === '' && env.decoders.length === 1, sent(env, 0, 2));
    say({ supported: true });
    await tick();
    t('answered for: they are decoded at once', sent(env, 0, 2) === frames(100, 193) && own(env), sent(env, 0, 2));
    Decoder.isConfigSupported = supported;
    env.engine.destroy();
  }
  {
    // One the TV does not play, with the old sound still ahead.
    const env = await playing(9.6);
    env.engine.configure({ ...CFG32, codec: 'ac-3' });
    await tick();
    t('a configuration the TV does not play, on the way: reported', env.errors.length === 1 && env.errors[0].name === 'NotSupportedError',
      env.errors.map(String).join());
    env.engine.destroy();
  }
  {
    // One it does not play, that nothing was sent in: no error. Sent in, it is one, replaced or not.
    for (const [what, sentIn, count] of [['nothing', false, 0], ['something', true, 1]]) {
      const env = await playing(9.6);
      env.engine.configure({ ...CFG32, codec: 'ac-3' });
      if (sentIn) env.push(9.6, 12, 2);
      env.engine.configure(CFG32);
      await tick();
      t(`a configuration the TV does not play, replaced, ${what} sent in it: ${count} error`, env.errors.length === count, env.errors.map(String).join());
      env.engine.destroy();
      env.push(3, 5, 1);
      env.engine.pumpDecoder();
      t('after destroy(): nothing is kept, and no decoder made', env.decoders.length === 1 && env.engine.chunks.length === 0,
        `${env.decoders.length} decoders, ${env.engine.chunks.length} frames`);
    }
  }
  {
    // There and back: the configuration known already needs no question, and no other decoder.
    const env = await playing(3.2);
    const Decoder = env.engine.codecs.AudioDecoder;
    const supported = Decoder.isConfigSupported;
    let asked = 0;
    Decoder.isConfigSupported = (cfg) => {
      asked++;
      return supported(cfg);
    };
    env.engine.configure(OTHER32);
    env.engine.configure({ ...CFG32, description: new Uint8Array(CFG32.description) });
    env.push(3.2, 24, 1);
    await tick();
    env.run(2);
    t('there and back with nothing between: the same decoder goes on', asked === 1 && env.decoders.length === 1 && env.heard(3.1, 5.8) === '1',
      `${asked} asked, ${env.decoders.length} decoders, ${env.heard(3.1, 5.8)}`);
    Decoder.isConfigSupported = supported;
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
    const held = () => `${env.pcm(1.2, 4.8)} | ${env.pcm(4.8, 5.28)} | ${env.pcm(5.28, 6)}`;
    env.engine.discard(4.8, 5.28);
    t('a middle part removed: gone, the audio around it untouched', held() === '1 | - | 1', held());
    env.push(4.8, 5.28, 2);
    t('a middle part sent again: its frames are decoded, once', sent(env, mark, 2) === frames(150, 165),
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
    const heard = `${env.heard(3.1, 4.65)} | ${env.heard(4.95, 5.13)} | ${env.heard(5.43, 6.5)}`;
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
    env.push(4.8, 5.76, 1);
    t('the same audio again: nothing is decoded again', env.inputs.length === mark, sent(env, mark, 1));
    env.push(4.8, 5.76, 2);
    const held = () => `${env.pcm(1.2, 4.8)} | ${env.pcm(4.8, 5.76)} | ${env.pcm(5.76, 6)}`;
    t('replaced: the new frames are decoded, once, and no other', sent(env, mark, 2) === frames(150, 180) && sent(env, mark, 1) === '',
      `${sent(env, mark, 2) || 'none'} / ${sent(env, mark, 1)}`);
    t('replaced: only the new audio is held there', held() === '1 | 2 | 1', held());
    env.hold.on = true;
    env.hold.leaky = true;
    env.push(4.8, 5.76, 3);
    const late = env.hold.waiting.splice(0);
    env.push(4.8, 5.76, 4);
    env.release();
    env.hold.waiting.push(...late);
    env.release();
    t('replaced while being decoded: the old audio does not come back', late.length === 30 && held() === '1 | 4 | 1', held());
    env.hold.on = false;
    env.run(2.9);
    t('replaced: the new audio is heard', env.heard(4.95, 5.61) === '4', env.heard(4.95, 5.61));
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

  // ---- Frames that do not follow each other ----
  // The decoder counts its time on from the first frame it got: where the frames' own
  // time jumps, it is emptied, and counts anew.
  /** Frames one after the other from `from` s on, wherever that is. */
  const pushFrom = (env, from, count, version) => env.engine.push(Array.from({ length: count },
    (_, k) => ({ pts: from + k * 0.032, duration: 0.032, data: new Uint8Array([version, 0, 0, 0]), key: true })));
  {
    // Another video joined on in the middle of a frame (the last of the first one ends at 7.04 s).
    const env = await playing(7.04);
    pushFrom(env, 7.02, 200, 2);
    t('joined on: nothing of it is decoded yet', env.decoded.length === 188 && emptied(env) === '', `${env.decoded.length} ${emptied(env)}`);
    env.run(1.5);
    // A cut rounds down: the last sample before it may be gone.
    const held = `${env.pcm(5.8, 7.02 - 1 / R)} | ${env.pcm(7.02, 8.2)}`;
    t('joined on: each video is held up to the join and from it on, once, at its time', held === '1 | 2', held);
    env.run(4);
    const heard = [env.heard(6.5, 6.9), env.heard(7.15, 11)].join(' | ');
    t('joined on: the second one is heard after it, for good', heard === '1 | 2', heard);
    t('joined on: no silence at the join', !env.heard(6.5, 7.5).includes('-'), env.heard(6.5, 7.5));
    t('joined on: the decoder is emptied once, before the first frame of the second', emptied(env) === '7.02', emptied(env));
    env.engine.destroy();
  }
  {
    // The video left before the decoder has given all it had: the browser refuses the flush().
    const env = await playing(7.04);
    env.hold.on = true;
    pushFrom(env, 7.02, 200, 2);
    env.run(1.5);
    const [d] = env.decoders;
    t('joined on, then left: the decoder is not empty yet', emptied(env) === '7.02' && d.flushes.length === 1 && env.hold.waiting.length > 0,
      `${emptied(env)}, ${d.flushes.length} open, ${env.hold.waiting.length} waiting`);
    env.engine.destroy();
    await tick();
    t('joined on, then left: the decoder closed before it is empty is no error', d.state === 'closed' && !d.flushes.length && unhandled === 0 && env.errors.length === 0,
      `${unhandled} unhandled, ${env.errors.length} errors`);
  }
  {
    // Half a second missing (frames 218 to 233).
    const env = await playing(6.976);
    env.push(7.488, 14, 1);
    env.run(1.5);
    const held = [env.pcm(5.8, 6.976), env.pcm(6.976, 7.488), env.pcm(7.488, 8.2)].join(' | ');
    t('a hole: the sound after it is held at its time', held === '1 | - | 1', held);
    env.run(4);
    const heard = [env.heard(6.5, 6.9), env.heard(7.1, 7.4), env.heard(7.7, 11)].join(' | ');
    t('a hole: silent there, and in step after it', heard === '1 | - | 1', heard);
    t('a hole: the decoder is emptied once, after it', emptied(env) === '7.488', emptied(env));
    env.engine.destroy();
  }
  for (const speed of [0.25, 0.5, 1.25]) {
    // The next sound is up to 0.1 s on when it is found: it waits for the picture, or it would be that much
    // early for good.
    const env = setup(AudioEngine, { speed, pcmRate: R, ctxRate: R });
    env.engine.configure(CFG32);
    await tick();
    env.push(0, 1.984, 1);
    env.push(2.496, 8, 1);
    const c0 = env.ctx.currentTime;
    env.run(4 / speed);
    const off = (from, to) => offsets(env.ctx.sources.filter((s) => s.when > c0 + from / speed && s.when < c0 + to / speed), (at) => (at - c0) * speed);
    const before = off(0.5, 1.8);
    const after = off(2.3, 4);
    t(`a hole at ${speed}x: the sound after it is as close to the picture as before it (within 5 ms)`, before.length > 0 && within(after, max(before) + 0.005),
      `max ${max(before).toFixed(3)} s before, ${max(after).toFixed(3)} s after`);
    env.engine.destroy();
  }
  {
    // Six holes of 10 ms: a new start of the decoder is a cut, so it comes only once they add up to over 45 ms.
    const env = await playing(6.4);
    for (let i = 0; i < 6; i++) pushFrom(env, 6.41 + i * 0.33, 10, 1);
    env.run(1);
    t('small holes: four of them are left', env.decoded.length === 234 && emptied(env) === '', `${env.decoded.length} ${emptied(env)}`);
    env.run(2);
    t('small holes: with the fifth the decoder is emptied, and not again', emptied(env) === '7.73', emptied(env));
    t('small holes: nothing is cut before that', !env.heard(4.6, 7.6).includes('-'), env.heard(4.6, 7.6));
    // Decoded again from 5.9 s on: the new decoder's count is right, whatever the old one's was.
    env.video.currentTime = 6;
    env.video.fire('seeking');
    env.run(0.1);
    t('small holes: after a seek they count anew', emptied(env) === '7.73 | 7.73', emptied(env));
    env.engine.destroy();
  }
  {
    // Two of them, then an overlap of 10 ms: the count is still early, and nothing is cut.
    const env = await playing(6.4);
    for (const from of [6.41, 6.74, 7.05]) pushFrom(env, from, 10, 1);
    env.run(1.5);
    t('two small holes, then an overlap of one: the decoder goes on', env.decoded.length === 230 && emptied(env) === '', `${env.decoded.length} ${emptied(env)}`);
    env.engine.destroy();
  }
  {
    // WebM tells its times in whole ms: frames of 21 1/3 ms, twelve in each append, whose last is taken to be as long as the
    // one before it (mse-hook.js). That is 1 ms too long, every time.
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    const at = (k) => Math.round(k * 64 / 3) / 1000;
    for (let k = 0; k < 480; k += 12) {
      env.engine.push(Array.from({ length: 12 }, (_, i) => ({
        pts: at(k + i), duration: i < 11 ? at(k + i + 1) - at(k + i) : at(k + 11) - at(k + 10), data: new Uint8Array(4), key: true
      })));
    }
    env.run(5);
    t('whole milliseconds: the decoder is never emptied', env.decoded.length > 480 * 0.9 && emptied(env) === '', `${env.decoded.length} ${emptied(env)}`);
    t('whole milliseconds: nothing is cut', env.ctx.sources.every((s) => s.stoppedAt === undefined), `${env.ctx.sources.filter((s) => s.stoppedAt !== undefined).length} stopped`);
    env.engine.destroy();
  }

  // ---- Old audio after a seek, or once all is removed ----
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
  for (const [route, at, from, end] of [['all removed', 3, 91, 188], ['seek', 4, 122, 219]]) {
    for (const order of ['new audio first', 'old audio first']) {
      const name = `${route}, ${order}`;
      const env = await decoding();
      const { late } = env;
      const [old] = env.decoders;
      t(`${name}: the old frames are being decoded`, late.length === 63 && late.every((w) => w.decoder === old) &&
        env.engine.decoder === old && env.pcm(4, 6) === '-', `${late.length} waiting, ${env.pcm(4, 6)}`);
      if (route === 'all removed') env.engine.discard(0, 30);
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

  // All removed twice, each time with audio still being decoded: only the last decoder's counts.
  for (const order of [[2, 0, 1], [0, 1, 2], [1, 2, 0]]) {
    const name = `all removed twice, outputs of decoders ${order.map((i) => i + 1).join(', ')}`;
    const env = await decoding();
    const outputs = [env.late];
    for (const version of [2, 3]) {
      env.engine.discard(0, 30);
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

  // ---- The audio clock stands ----
  // The context's time stops (nothing played for a while, the TV took the
  // output away) while the picture plays on. A source for a later time then never
  // starts: the engine must see it, keep still, and set the clock going.
  const STALL = 20; // ticks: 1 s
  const NOT_RUNNING = 5; // ticks, for a context that says so itself
  const wakeNodes = (ctx) => ctx.sources.filter((s) => s.wentTo === ctx.destination);
  const soundNodes = (ctx) => ctx.sources.filter((s) => s.wentTo !== ctx.destination);
  const liveWakes = (ctx) => wakeNodes(ctx).filter((s) => s.to === ctx.destination && s.stoppedAt === undefined);
  /** Playing for 2 s at 1.5x, everything sent; then the clock stands. */
  const standing = async (options = {}, clock = {}) => {
    const env = setup(AudioEngine, options);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 60);
    env.run(2);
    env.before = { sources: env.ctx.sources.length, decoded: env.decoded.length };
    env.clock.stands = true;
    Object.assign(env.clock, clock);
    return env;
  };
  const ticks = (env, n) => env.run(n * TICK_S);
  /** From now on: how far what is queued is from the picture, which moves on evenly. */
  const inStep = (env, seconds = 2) => {
    const c0 = env.ctx.currentTime;
    const v0 = env.video.currentTime;
    env.run(seconds);
    const q = live(env.ctx).filter((s) => s.wentTo !== env.ctx.destination && s.when >= c0 && s.when < c0 + seconds);
    return { q, off: offsets(q, (T) => v0 + (T - c0) * env.engine.speed) };
  };

  // A clock that moves in steps is none that stands (100, 200 and 250 ms; every tick).
  for (const every of [1, 2, 4, 5]) {
    const env = setup(AudioEngine);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    let shown = 10;
    let real = 10;
    for (let i = 1; i <= 200; i++) {
      real += TICK_S;
      if (i % every === 0) shown = real;
      env.ctx.currentTime = shown - TICK_S; // run() moves it on by one tick
      env.run(TICK_S);
    }
    t(`an audio clock in steps of ${every * 50} ms: played on, nothing cut, no wake`,
      soundNodes(env.ctx).length > 90 && env.ctx.sources.every((s) => s.stoppedAt === undefined) &&
      wakeNodes(env.ctx).length === 0 && env.clock.resumes === 0,
      `${soundNodes(env.ctx).length} queued, ${env.ctx.sources.filter((s) => s.stoppedAt !== undefined).length} stopped, ${wakeNodes(env.ctx).length} wakes`);
    env.engine.destroy();
  }

  // The threshold, to the tick; then the wake, and the sound in step again.
  {
    const env = await standing();
    ticks(env, STALL - 1);
    t('clock stands: 19 ticks are no stall yet, nothing is stopped or woken',
      env.ctx.sources.length === env.before.sources && env.ctx.sources.every((s) => s.stoppedAt === undefined),
      `${env.ctx.sources.length - env.before.sources} new, ${env.ctx.sources.filter((s) => s.stoppedAt !== undefined).length} stopped`);
    ticks(env, 1);
    const [wake] = wakeNodes(env.ctx);
    t('clock stands: the 20th wakes it, once, and stops what waits for a time that never comes',
      wakeNodes(env.ctx).length === 1 && env.ctx.sources.length === env.before.sources + 1 &&
      soundNodes(env.ctx).every((s) => s.stoppedAt === undefined ? s.when + s.buffer.length / RATE <= env.ctx.currentTime : s.stoppedAt <= env.ctx.currentTime) &&
      soundNodes(env.ctx).some((s) => s.stoppedAt !== undefined),
      `${wakeNodes(env.ctx).length} wakes, ${env.ctx.sources.length - env.before.sources} new`);
    t('clock stands: the wake is silence, as long as the queue, started at once, past the volume',
      !!wake && wake.when === 0 && wake.to === env.ctx.destination && wake.buffer.numberOfChannels === 1 &&
      wake.buffer.length === RATE && wake.buffer.sampleRate === RATE && wake.buffer.data[0].every((v) => v === 0),
      wake && `when ${wake.when}, ${wake.buffer.length} samples`);
    t('clock stands: the wake is not among the sound\'s sources', !!wake && env.engine.sources.size === 0 && env.engine.wakeNode === wake);
    const { q, off } = inStep(env);
    t('clock stands: once it goes, the sound is back in step with the picture', q.length > 10 && within(off, 0.06),
      `${q.length} buffers, max ${max(off).toFixed(3)} s`);
    t('clock stands: no second wake, nothing cut again', wakeNodes(env.ctx).length === 1 && live(env.ctx).length >= q.length &&
      q.every((s) => s.stoppedAt === undefined), `${wakeNodes(env.ctx).length} wakes`);
    // Decoded on through it, and nothing twice.
    t('clock stands: no frame is decoded twice', env.decoded.length > env.before.decoded && new Set(env.decoded).size === env.decoded.length,
      `${env.decoded.length} decoded, ${new Set(env.decoded).size} different`);
    t('clock stands: no error', env.errors.length === 0, env.errors.map(String).join());
    env.engine.destroy();
  }

  // It goes on by itself before that: ahead by all it stood (it was only read
  // late: nothing to do), or from where it stood (one resync).
  for (const [stood, caughtUp] of [[7, true], [15, false]]) {
    const name = `clock stands ${stood * 50} ms, then goes on ${caughtUp ? 'as if it had not' : 'from there'}`;
    const env = await standing();
    ticks(env, stood);
    const during = env.ctx.sources.length - env.before.sources;
    env.clock.stands = false;
    if (caughtUp) env.ctx.currentTime += stood * TICK_S;
    const { q, off } = inStep(env);
    // Stopped with some of it still to be heard.
    const cut = env.ctx.sources.filter((s) => s.stoppedAt < s.when + s.buffer.length / RATE).length;
    t(`${name}: nothing queued meanwhile, no wake`, during === 0 && wakeNodes(env.ctx).length === 0, `${during} new`);
    if (caughtUp) t(`${name}: nothing is cut`, cut === 0, `${cut} stopped`);
    else t(`${name}: what waited is stopped, once`, cut > 0 && cut <= 12, `${cut} stopped`);
    t(`${name}: the sound is in step`, q.length > 5 && within(off, 0.12), `max ${max(off).toFixed(3)} s`);
    env.engine.destroy();
  }

  // Nothing wakes it: one try a second, one node at a time, nothing queued, the
  // decoder fed on; after 10 tries the speed is given up, and only once.
  {
    const env = await standing({}, { wakes: false });
    let most = 0;
    for (let i = 0; i < 100; i++) {
      ticks(env, 1);
      most = Math.max(most, liveWakes(env.ctx).length);
    }
    t('clock never goes: a try each second (5 in 5 s), one silence at a time',
      wakeNodes(env.ctx).length === 5 && most === 1, `${wakeNodes(env.ctx).length} tries, ${most} at a time`);
    t('clock never goes: nothing else is made', soundNodes(env.ctx).length === env.before.sources,
      `${soundNodes(env.ctx).length - env.before.sources} new`);
    t('clock never goes: the decoder is fed on, 3 s ahead of the picture',
      Math.max(...env.decoded) / 1e6 > env.video.currentTime + 2.9 && new Set(env.decoded).size === env.decoded.length,
      `${(Math.max(...env.decoded) / 1e6).toFixed(2)} at ${env.video.currentTime.toFixed(2)}`);
    ticks(env, 119);
    t('clock never goes: 10 tries, no error yet', wakeNodes(env.ctx).length === 10 && env.errors.length === 0,
      `${wakeNodes(env.ctx).length} tries, ${env.errors.length} errors`);
    ticks(env, 1);
    t('clock never goes: then the speed is given up', env.errors.length === 1, env.errors.length);
    ticks(env, 100);
    t('clock never goes: once, with no more tries', env.errors.length === 1 && wakeNodes(env.ctx).length === 10,
      `${env.errors.length} errors, ${wakeNodes(env.ctx).length} tries`);
    env.engine.destroy();
  }
  {
    // The late 'ended' of an earlier silence, as the clock goes on: the newest stays known.
    const env = await standing({}, { wakes: false });
    ticks(env, STALL * 2);
    const [old, now] = wakeNodes(env.ctx);
    t('two tries: the first silence is stopped and let go', !!now && old.stoppedAt !== undefined && old.to === null && now.to === env.ctx.destination);
    if (old && old.onended) old.onended();
    t('two tries, the first ending late: the second plays on', !!now && now.stoppedAt === undefined && now.to === env.ctx.destination);
    env.engine.destroy();
    t('two tries, the first ending late: destroy still stops the second', !!now && now.stoppedAt !== undefined && now.to === null);
    t('destroy: no silence is left on the output when the context closes', env.clock.atClose === 0 && env.ctx.state === 'closed', env.clock.atClose);
  }
  {
    // Tries that each got it going count no more: a TV may stop it again and again.
    const env = await standing();
    for (let i = 0; i < 12; i++) {
      env.clock.stands = true;
      ticks(env, STALL);
      env.run(1.5);
    }
    t('clock stopped 12 times, going 1.5 s in between: woken each time, no error',
      wakeNodes(env.ctx).length === 12 && env.errors.length === 0, `${wakeNodes(env.ctx).length} wakes, ${env.errors.length} errors`);
    env.engine.destroy();
  }
  {
    // But one that only twitches at each try is not going.
    const env = await standing({}, { wakes: false });
    for (let i = 0; i < 260; i++) {
      const tries = wakeNodes(env.ctx).length;
      ticks(env, 1);
      if (wakeNodes(env.ctx).length > tries) env.ctx.currentTime += 0.003;
    }
    t('a clock that only twitches at each try: given up after 10', wakeNodes(env.ctx).length === 10 && env.errors.length === 1,
      `${wakeNodes(env.ctx).length} tries, ${env.errors.length} errors`);
    env.engine.destroy();
  }

  // The context says itself that it does not run.
  for (const state of ['suspended', 'interrupted']) {
    const env = await standing();
    env.ctx.state = state;
    ticks(env, NOT_RUNNING - 1);
    const early = env.clock.resumes;
    ticks(env, 1);
    t(`${state}: resume() on the 5th tick, once, and the queue stops`, early === 0 && env.clock.resumes === 1 &&
      soundNodes(env.ctx).some((s) => s.stoppedAt !== undefined) && env.engine.sources.size === 0, `${early}, then ${env.clock.resumes}`);
    await tick(); // resume() has resolved, and yet the clock stands
    ticks(env, 4);
    t(`${state}: resume() resolved alone starts nothing`, env.ctx.sources.length === env.before.sources && env.clock.resumes === 1,
      `${env.ctx.sources.length - env.before.sources} new, ${env.clock.resumes} calls`);
    env.ctx.state = 'running';
    env.clock.stands = false;
    const { q, off } = inStep(env);
    t(`${state}: running again, the sound is in step`, q.length > 10 && within(off, 0.06), `max ${max(off).toFixed(3)} s`);
    t(`${state}: no silence, no error`, wakeNodes(env.ctx).length === 0 && env.errors.length === 0);
    env.engine.destroy();
  }
  for (const [how, resume] of [
    ['refused', () => Promise.reject(new Error('not allowed'))],
    ['throwing', () => { throw new Error('not allowed'); }],
    ['never answering', () => new Promise(() => { })]
  ]) {
    const env = await standing({}, { resume });
    env.ctx.state = 'suspended';
    ticks(env, 100);
    await tick();
    t(`suspended, resume() ${how}: called once a second, nothing queued, no error`,
      env.clock.resumes === 5 && env.ctx.sources.length === env.before.sources && env.errors.length === 0 && unhandled === 0,
      `${env.clock.resumes} calls, ${env.ctx.sources.length - env.before.sources} new, ${env.errors.length} errors, ${unhandled} unhandled`);
    env.engine.destroy();
  }
  {
    // Running again by its state, the clock still where it was: held on, and woken.
    const env = await standing();
    env.ctx.state = 'suspended';
    ticks(env, NOT_RUNNING);
    env.ctx.state = 'running';
    ticks(env, STALL - 1);
    const early = env.ctx.sources.length - env.before.sources;
    ticks(env, 1);
    t('running again but the clock stands: nothing is queued for it, then it is woken', early === 0 && wakeNodes(env.ctx).length === 1,
      `${early} new, ${wakeNodes(env.ctx).length} wakes`);
    env.engine.destroy();
  }
  {
    // resume() answers only after destroy().
    let answer = null;
    const env = await standing({}, { resume: () => new Promise((resolve) => { answer = resolve; }) });
    env.ctx.state = 'suspended';
    ticks(env, NOT_RUNNING);
    env.engine.destroy();
    const count = env.ctx.sources.length;
    const asked = typeof answer === 'function';
    if (asked) answer();
    await tick();
    t('resume() answering after destroy() changes nothing', asked && env.ctx.state === 'closed' && env.ctx.sources.length === count &&
      env.clock.resumes === 1 && env.errors.length === 0 && env.engine.wakeNode === null);
  }
  // Closed under the engine: no sound will come of it. Chromium 53 and 68 read 0
  // for the time of a closed context, later ones the time it closed at.
  for (const time of [0, null]) {
    const env = await standing();
    env.ctx.state = 'closed';
    if (time !== null) env.ctx.currentTime = time;
    ticks(env, 1);
    const first = env.errors.length;
    ticks(env, 60);
    t(`closed (its time ${time === null ? 'kept' : 'at 0'}): the speed is given up at once, and once`, first === 1 && env.errors.length === 1 &&
      env.ctx.sources.length === env.before.sources && env.clock.resumes === 0, `${first}, then ${env.errors.length} errors`);
    env.engine.destroy();
  }

  // A pause: the clock may stand as long as it likes, and is woken when it plays on.
  for (const state of ['running', 'suspended']) {
    const env = await standing();
    env.ctx.state = state;
    env.video.paused = true;
    env.video.fire('pause');
    ticks(env, 100);
    t(`paused, the clock standing (${state}): it is left alone`, env.ctx.sources.length === env.before.sources && env.clock.resumes === 0,
      `${env.ctx.sources.length - env.before.sources} new, ${env.clock.resumes} resumes`);
    env.video.paused = false;
    env.video.fire('playing');
    ticks(env, 1);
    t(`played on (${state}): the first movement sets it going, no second of silence first`,
      state === 'running' ? wakeNodes(env.ctx).length === 1 : env.clock.resumes === 1,
      `${wakeNodes(env.ctx).length} wakes, ${env.clock.resumes} resumes`);
    env.ctx.state = 'running';
    env.clock.stands = false;
    const { q, off } = inStep(env);
    t(`played on (${state}): the sound is in step`, q.length > 10 && within(off, 0.06), `max ${max(off).toFixed(3)} s`);
    env.engine.destroy();
  }

  // Seeks while it stands: the wake waits for the picture; one silence at a time;
  // audio of before the seek stays out (each decoder's own output, above).
  {
    const env = await standing({}, { wakes: false });
    ticks(env, STALL);
    const one = wakeNodes(env.ctx).length;
    env.video.seeking = true;
    for (const to of [20, 30, 40]) {
      env.video.currentTime = to;
      env.video.fire('seeking');
      ticks(env, STALL); // its time moves on already
    }
    t('seeks while the clock stands: not woken before the picture is there', one === 1 && wakeNodes(env.ctx).length === 1,
      `${one}, then ${wakeNodes(env.ctx).length} wakes`);
    env.video.seeking = false;
    env.video.fire('playing');
    env.clock.wakes = true;
    ticks(env, 1);
    t('seeks while the clock stands: then at once, with one silence', wakeNodes(env.ctx).length === 2 && liveWakes(env.ctx).length === 1,
      `${wakeNodes(env.ctx).length} wakes, ${liveWakes(env.ctx).length} live`);
    const { q, off } = inStep(env);
    t('seeks while the clock stands: the sound is in step at the last position', q.length > 10 && within(off, 0.06),
      `max ${max(off).toFixed(3)} s`);
    env.engine.destroy();
  }
  {
    // A video clock in steps of 0.5 s at 1.5x: with the audio clock standing a step
    // must count as movement (0.75 s of content in no time), or the sound never
    // comes back.
    const env = await standing();
    env.video.fire('seeking');
    env.video.currentTime = 30;
    env.video.fire('playing');
    const from = env.ctx.sources.length;
    let real = 30;
    let c1 = null;
    for (let i = 1; i <= 120; i++) {
      real += TICK_S * 1.5;
      if (i % 10 === 0) env.video.currentTime = real;
      env.run(TICK_S, { frozen: true });
      if (i === 60) c1 = { ctx: env.ctx.currentTime, real };
    }
    const q = live(env.ctx).filter((s) => s.wentTo !== env.ctx.destination && s.when >= c1.ctx);
    const off = offsets(q, (T) => c1.real + (T - c1.ctx) * 1.5);
    t('a video clock in 0.5 s steps after a seek, the audio clock standing: the sound comes back, in step',
      env.ctx.sources.length > from + 20 && q.length > 10 && within(off, 0.12), `${q.length} buffers, max ${max(off).toFixed(3)} s`);
    env.engine.destroy();
  }
  {
    // The old decoder's late audio, the clock standing at the seek: never held or heard.
    const env = await decoding();
    env.clock.stands = true;
    env.clock.wakes = false;
    ticks(env, STALL + 5);
    const held = wakeNodes(env.ctx).length;
    seekTo(env, 4);
    env.hold.on = false;
    env.push(2.88, 12, 2);
    feed(env, env.late);
    env.decoders[0].error(new Error('late'));
    ticks(env, 5);
    t('a seek while the clock stands: the old decoder\'s audio and error change nothing', held === 1 && env.pcm(4.1, 6) === '2' &&
      env.errors.length === 0 && env.engine.decoder === env.decoders[1], `${held} wakes, ${env.pcm(4.1, 6)}`);
    env.clock.wakes = true;
    ticks(env, STALL);
    const c0 = env.ctx.currentTime;
    const v0 = env.video.currentTime;
    env.run(2);
    const heard = heardIn(env.ctx, v0 + 0.3, v0 + 2.5, (c) => c0 + (c - v0) / 1.5);
    t('a seek while the clock stands: only the new audio is heard, in step', heard === '2', heard);
    env.engine.destroy();
  }
  t('no promise of resume() was left unheard', unhandled === 0, unhandled);

  // ---- Sound stopped in the middle ----
  // A wave cut off is a click: at every stop, what plays goes down to nothing over 5 ms. The
  // first channel holds nothing but 1 here, so what leaves the output is the level itself.
  const VOLUME = 0.5;
  // One sample of the fade is 0.42% of the level; the stretch keeps an even one to 0.1%.
  const SLACK = VOLUME * 0.006;
  const sounding = async () => {
    const env = setup(AudioEngine, { even: true });
    env.engine.setVolume(VOLUME, false);
    env.engine.configure(CFG);
    await tick();
    env.push(0, 30);
    env.run(2);
    return env;
  };
  /** The browser's `ended`: each source whose time is over says so, once. */
  const endOver = (ctx) => ctx.sources.forEach((s) => {
    const end = Math.min(s.when + s.buffer.length / RATE, s.stoppedAt === undefined ? Infinity : s.stoppedAt);
    if (s.over || end > ctx.currentTime) return;
    s.over = true;
    if (s.onended) s.onended();
  });
  const pause = (env) => {
    env.video.paused = true;
    env.video.fire('pause');
  };
  const playOn = (env) => {
    env.video.paused = false;
    env.video.fire('playing');
  };
  for (const [name, stop] of [
    ['pause', pause],
    ['waiting', (env) => env.video.fire('waiting')],
    ['a seek', (env) => env.video.fire('seeking')],
    ['a stall', (env) => env.run(4 * TICK_S, { frozen: true })],
    ['a jump', (env) => {
      env.video.currentTime += 3;
      env.run(TICK_S);
    }],
    ['audio removed', (env) => env.engine.discard(env.video.currentTime, env.video.currentTime + 1)],
    ['destroy', (env) => env.engine.destroy()]
  ]) {
    const env = await sounding();
    stop(env);
    const at = env.ctx.currentTime;
    // From 10 ms before the stop to 20 ms after it: a new sound comes 30 ms after it at the soonest.
    const heard = wave(env.ctx, at - 0.01, at + 0.02);
    const wrong = heard.reduce((n, v, i) => {
      const faded = Math.max(0, i / RATE - 0.01) / FADE_S;
      return n + (Math.abs(v - VOLUME * Math.max(0, 1 - faded)) > SLACK);
    }, 0);
    t(`${name}: the sound goes from the volume to nothing in 5 ms, evenly`, wrong === 0 && steepest(heard) <= SLACK,
      `${wrong} samples off, a step of ${steepest(heard).toFixed(4)}`);
    const cut = steepest(wave(env.ctx, at - 0.01, at + 0.02, { raw: true }));
    t(`${name}: control, its wave ends in the middle`, cut > 0.99, cut);
    if (name !== 'destroy') env.engine.destroy();
  }
  {
    const env = await sounding();
    const { ctx, engine } = env;
    t('playing: one gain for the volume, one for all that is queued', ctx.sources.length > 15 && ctx.gains.length === 2, ctx.gains.length);
    const [volume, first] = ctx.gains;
    pause(env);
    endOver(ctx);
    const kept = first && first.to === volume;
    ctx.currentTime += 0.01;
    endOver(ctx);
    t('its gain goes once the last of it has ended, not before', kept && first.to === null, `${kept}`);
    env.video.fire('seeking');
    env.video.fire('waiting');
    playOn(env);
    env.run(1);
    t('played on: one new gain, whatever stopped in between', ctx.gains.length === 3 && ctx.gains[2].to === volume, ctx.gains.length);
    const level = (from) => [...new Set(wave(ctx, from, from + 0.1).map((v) => +v.toFixed(2)))].join();
    const now = level(ctx.currentTime);
    engine.setVolume(0.8, false);
    t('played on: at the volume, and at the next one set', now === '0.5' && level(ctx.currentTime) === '0.8', `${now}, then ${level(ctx.currentTime)}`);
    engine.destroy();
  }
  {
    // After a jump on a busy page the picture moves, and the sound with it, before the page is told `playing`.
    const env = await sounding();
    const { ctx } = env;
    env.video.fire('seeking');
    env.video.fire('waiting');
    env.run(0.5);
    const told = ctx.currentTime;
    const queued = live(ctx).length;
    env.video.fire('playing');
    env.run(1);
    const heard = wave(ctx, told - 0.2, told + 1);
    const range = `${heard.reduce((a, b) => Math.min(a, b)).toFixed(2)} to ${heard.reduce((a, b) => Math.max(a, b)).toFixed(2)}`;
    t('`playing` once the sound is under way: it goes on, and no second one starts on top of it', queued > 3 && range === '0.50 to 0.50',
      `${queued} queued, a level of ${range}`);
    env.engine.destroy();
  }
  {
    // The clock stands: nothing plays, and what is left of the sound would be a blip once it goes on.
    const env = await standing({ even: true });
    ticks(env, NOT_RUNNING + 1);
    env.video.fire('seeking');
    const at = env.ctx.currentTime;
    const left = steepest(wave(env.ctx, at, at + 0.02)) + wave(env.ctx, at, at + 0.02)[0];
    t('a seek while the clock stands: nothing of the old sound is left for when it goes on',
      env.ctx.sources.some((s) => s.stoppedAt === at) && left === 0, left);
    env.clock.stands = false;
    env.video.fire('playing');
    env.run(1);
    const [level] = wave(env.ctx, env.ctx.currentTime, env.ctx.currentTime + 0.01);
    t('a seek while the clock stands: the next sound is there in full', level > 0.99, level);
    env.engine.destroy();
  }
  // Closed, a context drops what its output has not played yet: the fade, and the sound before it.
  for (const [name, before, at] of [
    ['playing', () => { }, 500],
    ['0.2 s after a pause', (env) => { pause(env); env.run(0.2); }, 500],
    ['1 s after a pause', (env) => { pause(env); env.run(1); }, 0]
  ]) {
    const env = await sounding();
    before(env);
    env.engine.destroy();
    const { ctx, clock, timeouts } = env;
    const got = `${ctx.state}, ${timeouts.map((x) => x.ms).join() || 'no timeout'}`;
    t(`destroy ${name}: the context closes ${at ? 'half a second later' : 'at once'}`,
      got === (at ? 'running, 500' : 'closed, no timeout'), got);
    // Twice: a context closed meanwhile is left alone.
    [...timeouts, ...timeouts].forEach((x) => { x.fn(); });
    t(`destroy ${name}: it closes once`, ctx.state === 'closed' && clock.closes === 1, `${ctx.state}, ${clock.closes} times`);
  }
  // ---- The decoder taken back by the browser (another input or app in front) ----
  const RECLAIMED = Object.assign(new Error('Codec reclaimed due to inactivity.'), { name: 'QuotaExceededError' });
  const takeBack = (env) => {
    const decoder = env.decoders[env.decoders.length - 1];
    decoder.state = 'closed';
    decoder.error(RECLAIMED);
  };
  {
    const env = await sounding();
    env.win.document = { hidden: true };
    // Before YouTube pauses the video too.
    takeBack(env);
    env.run(1);
    env.video.paused = true;
    env.run(1);
    t('taken back in the background: no error, so the speed stays, and no new decoder there',
      env.errors.length === 0 && env.engine.speed === 1.5 && env.decoders.length === 1, `${env.errors.length} errors, ${env.decoders.length} decoders`);
    env.win.document.hidden = false;
    env.video.paused = false;
    env.video.fire('playing');
    env.run(6);
    const [level] = wave(env.ctx, env.ctx.currentTime, env.ctx.currentTime + 0.01);
    t('...in front again: one new decoder, and the sound goes on past what was decoded before',
      env.errors.length === 0 && env.decoders.length === 2 && level > 0.99 * VOLUME, `${env.errors.length} errors, ${env.decoders.length} decoders, level ${level}`);
    env.engine.destroy();
  }
  {
    // Frames it had been given, but not answered for.
    const env = await sounding();
    env.win.document = { hidden: false };
    env.hold.on = true;
    env.run(1);
    const [old] = env.decoders;
    const owed = env.hold.waiting.map((w) => w.data.timestamp);
    takeBack(env);
    env.hold.on = false;
    env.run(0.1);
    const again = env.inputs.filter((x) => x.decoder !== old).map((x) => x.ts);
    t('taken back with frames in it: the new one gets those again', owed.length > 0 && owed.every((ts) => again.some((x) => Math.abs(x - ts) < 50)),
      `${owed.length} owed, ${again.length} given`);
    env.engine.destroy();
  }
  {
    // Taken back every time: the error is told in the end, not tried for ever.
    const env = await sounding();
    env.win.document = { hidden: false };
    env.hold.on = true;
    for (let i = 0; i < 20 && !env.errors.length; i++) {
      env.run(0.5);
      takeBack(env);
    }
    t('taken back every time with no sound in between: the sixth is an error', env.errors.length === 1 && env.decoders.length === 6,
      `${env.errors.length} errors, ${env.decoders.length} decoders`);
    env.engine.destroy();
  }
  {
    // Each change of input counts for itself once there is sound again.
    const env = await sounding();
    env.win.document = { hidden: false };
    for (let i = 0; i < 8; i++) {
      takeBack(env);
      env.run(1);
    }
    t('taken back eight times with sound in between: no error', env.errors.length === 0 && env.decoders.length === 9,
      `${env.errors.length} errors, ${env.decoders.length} decoders`);
    env.engine.destroy();
  }
});
