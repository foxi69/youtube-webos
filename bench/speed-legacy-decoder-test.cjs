/**
 * The decoder that stands in for WebCodecs on webOS 4-6 and 22
 * (src/speed/legacy-decoder.js), with a fake decodeAudioData.
 *
 * As on those TVs, a frame's samples are right only with a frame before it and
 * one after it in the same file, except at the very start and end of the
 * stream. The samples of frame i are i * 1024 + k, so the joined output must be
 * one unbroken ramp: a click (a piece decoded without its neighbours) shows as
 * -1 or -2, a lost or doubled piece as a jump. The right channel is the left
 * one negated, plus a million times the frame's version (frame()'s second
 * argument), which tells audio sent again from the old.
 *
 * Usage: node bench/speed-legacy-decoder-test.cjs
 */
const path = require('path');
const { pathToFileURL } = require('url');
const { createReporter } = require('./harness.cjs');

const MODULE = pathToFileURL(path.resolve(__dirname, '../src/speed/legacy-decoder.js')).href;
const CONTAINERS = pathToFileURL(path.resolve(__dirname, '../src/speed/containers.js')).href;
const ENGINE = pathToFileURL(path.resolve(__dirname, '../src/speed/audio-engine.js')).href;

const { t, run } = createReporter();

const RATE = 44100;
const DUR = Math.round((1024 / RATE) * 1e6);
// AudioSpecificConfig: AAC LC (2), 44.1 kHz (index 4), stereo.
const ASC = new Uint8Array([0x12, 0x10]);
const CFG = { codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, description: ASC };

/**
 * A fake TV: timers run by hand, decodeAudioData as described above. With
 * `hold`, a decode finishes only when the test calls release().
 */
function setup(total, { hold = false } = {}) {
  const timers = new Map();
  let id = 0;
  const calls = [];
  const held = [];
  const contexts = [];
  class FakeOAC {
    constructor(channels, length, rate) {
      this.rate = rate;
      contexts.push([channels, length, rate].join());
    }
    decodeAudioData(buffer, ok, err) {
      const u8 = new Uint8Array(buffer);
      const idx = [];
      const versions = [];
      for (let p = 0; p < u8.length;) {
        if (u8[p] !== 0xff || (u8[p + 1] & 0xf0) !== 0xf0) {
          Promise.resolve().then(() => err(new Error('bad ADTS')));
          return undefined;
        }
        const len = ((u8[p + 3] & 3) << 11) | (u8[p + 4] << 3) | (u8[p + 5] >> 5);
        idx.push(new DataView(u8.buffer, p + 7, 4).getUint32(0));
        versions.push(u8[p + 11]);
        p += len;
      }
      calls.push(idx);
      const n = idx.length * 1024;
      const ch = [new Float32Array(n), new Float32Array(n)];
      idx.forEach((f, j) => {
        let v = null;
        if (j === 0 && f !== 0) v = -1;
        else if (j === idx.length - 1 && f !== total - 1) v = -2;
        for (let k = 0; k < 1024; k++) {
          const s = v === null ? f * 1024 + k : v;
          ch[0][j * 1024 + k] = s;
          ch[1][j * 1024 + k] = versions[j] * 1e6 - s;
        }
      });
      const audio = { length: n, sampleRate: this.rate, numberOfChannels: 2, getChannelData: (c) => ch[c] };
      if (hold) held.push(() => ok(audio));
      else Promise.resolve().then(() => ok(audio));
      return undefined;
    }
  }
  const win = {
    OfflineAudioContext: FakeOAC,
    Float32Array,
    setTimeout: (fn, ms) => {
      timers.set(++id, { fn, ms });
      return id;
    },
    clearTimeout: (i) => timers.delete(i)
  };
  /** Fires the pending timers of at most `ms`, in order. */
  const fire = (ms) => {
    const due = [...timers.entries()].filter(([, v]) => v.ms <= ms).sort((x, y) => x[1].ms - y[1].ms);
    due.forEach(([k, v]) => {
      timers.delete(k);
      v.fn();
    });
  };
  const release = () => held.splice(0).forEach((f) => { f(); });
  return { win, calls, contexts, fire, timers, held, release };
}

const frame = (i, version = 0) => {
  const data = new Uint8Array(6);
  new DataView(data.buffer).setUint32(0, i);
  data[4] = version;
  return { type: 'key', timestamp: i * DUR, duration: DUR, data };
};

const settle = async () => {
  for (let i = 0; i < 200; i++) await Promise.resolve();
};

function decoder(mod, env) {
  const { AudioDecoder, EncodedAudioChunk } = mod.legacyAudioCodecs(env.win);
  const out = [];
  const errors = [];
  const dec = new AudioDecoder({
    output: (d) => {
      const a = new Float32Array(d.numberOfFrames);
      const b = new Float32Array(d.numberOfFrames);
      d.copyTo(a, { planeIndex: 0, format: 'f32-planar' });
      d.copyTo(b, { planeIndex: 1, format: 'f32-planar' });
      out.push({ ts: d.timestamp, rate: d.sampleRate, a, b });
      d.close();
    },
    error: (e) => errors.push(e)
  });
  const send = (from, to) => {
    for (let i = from; i < to; i++) dec.decode(new EncodedAudioChunk(frame(i)));
  };
  return { dec, out, errors, send };
}

/** Whether the outputs join into the ramp from frame `first` to frame `end`. */
function ramp(out, first, end) {
  let expect = first * 1024;
  for (const o of out) {
    if (o.ts !== Math.round((expect / 1024) * DUR) && Math.abs(o.ts - (expect / RATE) * 1e6) > 30) {
      return `piece at ${o.ts} us, expected sample ${expect}`;
    }
    for (let k = 0; k < o.a.length; k++) {
      if (o.a[k] !== expect + k || o.b[k] !== -(expect + k)) return `sample ${expect + k} is ${o.a[k]}`;
    }
    expect += o.a.length;
  }
  return expect === end * 1024 ? true : `ends at sample ${expect}, expected ${end * 1024}`;
}

/** What was seen, each thing once, in order: '1' is version 1 all the way. */
const seen = (keys) => [...new Set(keys)].join(' ');

/**
 * The speed engine at 1.5x on the real stand-in decoder, its clocks moved by
 * hand; the ranges below are in frames.
 */
async function engineOn(mod, env) {
  const { AudioEngine } = await import(ENGINE);
  const sources = [];
  let tickFn = null;
  // The page's own clock (ms).
  let pageTime = 5000;
  // The audio clock standing: it goes on once a source starts at or before the
  // time it stands at, if `wakes`.
  const clock = { stands: false, wakes: true };
  const ctx = {
    currentTime: 10,
    sampleRate: RATE,
    state: 'running',
    destination: {},
    // Its fades are looked at in speed-engine-test.cjs.
    createGain: () => ({ gain: { value: 1, setValueAtTime() { }, linearRampToValueAtTime() { }, cancelScheduledValues() { } }, connect() { }, disconnect() { } }),
    createBuffer(channels, length) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { length, data, copyToChannel(src, c) { data[c].set(src); } };
    },
    createBufferSource() {
      const node = {
        connect(to) { node.to = node.wentTo = to; },
        disconnect() { node.to = null; },
        start(when) {
          node.when = when;
          if (clock.stands && clock.wakes && when <= ctx.currentTime) clock.stands = false;
        },
        stop(at) { node.stoppedAt = at === undefined ? ctx.currentTime : at; }
      };
      sources.push(node);
      return node;
    },
    close() { ctx.state = 'closed'; }
  };
  const win = Object.assign({}, env.win, {
    AudioContext: function AudioContext() { return ctx; },
    performance: { now: () => pageTime },
    setInterval: (fn) => { tickFn = fn; return 1; },
    clearInterval: () => { }
  });
  const codecs = mod.legacyAudioCodecs(win);
  const inputs = [];
  const { decode } = codecs.AudioDecoder.prototype;
  codecs.AudioDecoder.prototype.decode = function (chunk) {
    inputs.push({ frame: Math.round(chunk.timestamp / DUR), version: chunk.data[4] });
    return decode.call(this, chunk);
  };
  const errors = [];
  const engine = new AudioEngine({ win, speed: 1.5, onError: (e) => errors.push(e), codecs });
  const video = { currentTime: 0, paused: false, addEventListener() { }, removeEventListener() { } };
  engine.attachVideo(video);
  engine.configure(CFG);
  await settle();

  const push = (from, to, version) => {
    const chunks = [];
    for (let i = from; i < to; i++) {
      const f = frame(i, version);
      chunks.push({ pts: f.timestamp / 1e6, duration: DUR / 1e6, key: true, data: f.data });
    }
    engine.push(chunks);
  };
  /** Ticks of 50 ms, every decode started finishing in its tick. */
  const play = async (ticks) => {
    for (let i = 0; i < ticks; i++) {
      if (!clock.stands) ctx.currentTime += 0.05;
      video.currentTime += 0.05 * 1.5;
      pageTime += 50;
      tickFn();
      await settle();
      env.release();
      await settle();
    }
  };
  const discard = (from, to) => engine.discard((from * DUR) / 1e6, (to * DUR) / 1e6);
  const sent = (mark, version) => inputs.slice(mark).filter((x) => x.version === version).map((x) => x.frame).join();
  /**
   * The decoded audio held for the frames: '-' none, '2' version 2 once, '1+2'
   * both, '?' a click or another time. A cut may be a sample off (discard()
   * rounds down), so a frame's first and last samples are not looked at.
   */
  const held = (from, to) => {
    const keys = [];
    for (let f = from; f < to; f++) {
      for (const k of [8, 512, 1015]) {
        const s = f * 1024 + k;
        const here = [];
        for (const p of engine.pcm) {
          const at = s - Math.round(p.t * RATE);
          if (at < 0 || at >= p.n) continue;
          here.push(Math.abs(p.ch[0][at] - s) < 1.5 ? (p.ch[0][at] + p.ch[1][at]) / 1e6 : '?');
        }
        keys.push(here.join('+') || '-');
      }
    }
    return seen(keys);
  };
  /**
   * What is heard while the picture shows the frames, but 0.15 s at each end:
   * '-' silence, '2' version 2 within 60 ms of the picture, 'off' another
   * time, 'mix' two versions blended. The clocks have moved evenly from 10 and 0,
   * or since `at`.
   */
  const heard = (from, to, at = { ctx: 10, video: 0 }) => {
    const keys = [];
    for (let c = (from * DUR) / 1e6 + 0.15; c < (to * DUR) / 1e6 - 0.15; c += 0.01) {
      const T = at.ctx + (c - at.video) / 1.5;
      const s = sources.find((x) => x.wentTo !== ctx.destination && x.when <= T && T < x.when + x.buffer.length / RATE &&
        (x.stoppedAt === undefined || x.stoppedAt > T));
      if (!s) {
        keys.push('-');
        continue;
      }
      const n = Math.floor((T - s.when) * RATE);
      const left = s.buffer.data[0][n];
      const version = (left + s.buffer.data[1][n]) / 1e6;
      if (Math.abs(left / RATE - c) > 0.06) keys.push('off');
      else keys.push(Math.abs(version - Math.round(version)) < 0.02 ? Math.round(version) : 'mix');
    }
    return seen(keys);
  };
  return { engine, ctx, clock, video, sources, errors, inputs, push, play, discard, sent, held, heard };
}

const frames = (from, to) => Array.from({ length: to - from }, (_, i) => from + i).join();

run(async () => {
  const mod = await import(MODULE);

  // ---- What it takes ----
  {
    const { AudioDecoder } = mod.legacyAudioCodecs(setup(1).win);
    const ok = async (cfg) => (await AudioDecoder.isConfigSupported(cfg)).supported;
    t('AAC LC is decodable', await ok(CFG));
    t('Opus is not (decodeAudioData on Chromium 53 cannot)', !(await ok({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, description: new Uint8Array(19) })));
    t('HE-AAC is not (ADTS cannot carry it)', !(await ok({ codec: 'mp4a.40.5', sampleRate: 44100, numberOfChannels: 2, description: new Uint8Array([0x2b, 0x92, 0x08, 0x00]) })));
    t('an AAC LC label over another object type is not', !(await ok({ codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, description: new Uint8Array([0x2a, 0x10]) })));
    t('no description: not', !(await ok({ codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2 })));
    const noSlice = setup(1).win;
    noSlice.Float32Array = function () { };
    t('webOS 3 (Chromium 38: no typed array slice): off', mod.legacyAudioCodecs(noSlice) === null);
    t('no OfflineAudioContext: off', mod.legacyAudioCodecs({ Float32Array }) === null);
  }

  // ---- The ADTS header ----
  {
    const file = mod.muxAdts([new Uint8Array(10), new Uint8Array(3)], { aot: 2, srIndex: 4, channels: 2 });
    const len = ((file[3] & 3) << 11) | (file[4] << 3) | (file[5] >> 5);
    t('ADTS: 7-byte headers, the frame length in them', file.length === 27 && len === 17 && file[0] === 0xff && file[1] === 0xf1);
    t('ADTS: LC, 44.1 kHz, stereo', file[2] >> 6 === 1 && ((file[2] >> 2) & 15) === 4 && (((file[2] & 1) << 2) | (file[3] >> 6)) === 2);
  }

  // ---- A whole video, sent at once ----
  {
    const env = setup(130);
    const { dec, out, errors, send } = decoder(mod, env);
    dec.configure(CFG);
    send(0, 130);
    // The engine copies what it is given: a second of sound cut out by slice() is copied twice.
    const { slice } = Float32Array.prototype;
    let copies = 0;
    Float32Array.prototype.slice = function (...args) {
      copies++;
      return slice.apply(this, args);
    };
    try {
      await settle();
    } finally {
      Float32Array.prototype.slice = slice;
    }
    t('the sound is handed over as it came, without a copy', out.length === 2 && copies === 0, `${out.length} pieces, ${copies} copies`);
    t('whole pieces go as soon as the frames after them are there', out.length === 2 && env.calls[1][0] === 39 && env.calls[1][env.calls[1].length - 1] === 89,
      JSON.stringify(env.calls.map((c) => [c[0], c[c.length - 1]])));
    env.fire(400);
    await settle();
    // The last 4 frames wait for ones that never come: alone they would click.
    t('the joined audio is the whole ramp but the last 4 frames, no click, no gap', ramp(out, 0, 126) === true, ramp(out, 0, 126));
    env.fire(60000);
    await settle();
    t('and nothing is ever decoded without its frames after it', ramp(out, 0, 126) === true && env.timers.size === 0, ramp(out, 0, 126));
    t('at the stream rate', out.every((o) => o.rate === RATE));
    t('no error', errors.length === 0, errors[0]);
  }

  // ---- A decoder for each video ----
  // Chromium 53 keeps every OfflineAudioContext for good, with two threads of its own.
  {
    const env = setup(130);
    const codecs = mod.legacyAudioCodecs(env.win);
    const rates = [];
    const video = async (cfg) => {
      const dec = new codecs.AudioDecoder({ output: (d) => rates.push(d.sampleRate), error: (e) => rates.push(e) });
      dec.configure(cfg);
      for (let i = 0; i < 60; i++) dec.decode(new codecs.EncodedAudioChunk(frame(i)));
      await settle();
      dec.close();
    };
    await video(CFG);
    await video(CFG);
    await video({ ...CFG, sampleRate: 48000, description: new Uint8Array([0x11, 0x90]) });
    await video(CFG);
    await video({ ...CFG, numberOfChannels: 1, description: new Uint8Array([0x12, 0x08]) });
    t('five videos: each decodes, at its own rate', rates.join() === '44100,44100,48000,44100,44100', rates.join());
    t('five videos: one context for a rate and a channel count, which holds no sound', env.contexts.join(' ') === '2,1,44100 2,1,48000 1,1,44100', env.contexts.join(' '));
  }

  // ---- A pause: the engine stops sending, then goes on ----
  {
    const env = setup(130);
    const { dec, out, send } = decoder(mod, env);
    dec.configure(CFG);
    send(0, 60);
    await settle();
    env.fire(400);
    await settle();
    const before = out.reduce((n, o) => n + o.a.length, 0) / 1024;
    t('on a pause, all but the last frames are decoded', before === 56, before);
    env.fire(60000);
    await settle();
    t('however long the pause, the last frames wait', out.reduce((n, o) => n + o.a.length, 0) / 1024 === 56);
    send(60, 130);
    await settle();
    env.fire(400);
    await settle();
    t('and it joins on without a click', ramp(out, 0, 126) === true, ramp(out, 0, 126));
  }

  // ---- Frames sent again, out of order ----
  {
    const env = setup(130);
    const { dec, out, send } = decoder(mod, env);
    dec.configure(CFG);
    send(0, 100);
    await settle();
    const n = out.length;
    // The engine dropped this audio and sends it again.
    send(43, 86);
    await settle();
    t('frames sent again are decoded again, with their neighbours', out.length > n && ramp(out.slice(n, n + 1), 43, 86) === true,
      ramp(out.slice(n, n + 1), 43, 86));
  }

  // ---- reset() and close() ----
  {
    const env = setup(130, { hold: true });
    const { dec, out, send } = decoder(mod, env);
    dec.configure(CFG);
    send(0, 50);
    await settle();
    t('a piece is being decoded', env.held.length === 1 && out.length === 0);
    // reset() before it is done; then it finishes.
    dec.reset();
    env.release();
    await settle();
    t('reset(): a piece that finishes after it gives nothing', out.length === 0 && dec.state === 'unconfigured');
    dec.configure(CFG);
    send(0, 50);
    await settle();
    env.release();
    await settle();
    t('configured again, it decodes again', out.length === 1 && ramp(out, 0, 43) === true, ramp(out, 0, 43));
    dec.close();
    send(50, 60);
    t('close(): the flush timer is cleared', env.timers.size === 0, env.timers.size);
    env.fire(60000);
    await settle();
    env.release();
    await settle();
    t('close(): nothing more', out.length === 1 && dec.state === 'closed');
  }

  // ---- flush() ----
  // Nothing follows: the last frames, which wait for those after them, come out too.
  {
    const env = setup(50, { hold: true });
    const { dec, out, send } = decoder(mod, env);
    dec.configure(CFG);
    send(0, 50);
    let done = 0;
    dec.flush().then(() => done++);
    await settle();
    const early = done;
    env.release();
    await settle();
    t('flush(): not done while a piece is being decoded', early === 0 && done === 0 && env.held.length === 1, `${early}, ${done}, ${env.held.length}`);
    env.release();
    await settle();
    t('flush(): all there is comes out at once, the last frames too', ramp(out, 0, 50) === true && done === 1 && env.timers.size === 0,
      `${ramp(out, 0, 50)}, ${done} done, ${env.timers.size} timers`);
    dec.flush().then(() => done++);
    await settle();
    t('flush() with nothing left: done', done === 2, done);
    send(50, 60);
    dec.flush().then(() => done++);
    dec.close();
    await settle();
    env.release();
    await settle();
    t('close() ends a flush(), and nothing more comes out', done === 3 && ramp(out, 0, 50) === true, `${done} done`);
  }

  // ---- discard() while a piece is being decoded ----
  {
    const env = setup(130, { hold: true });
    const { dec, out, send } = decoder(mod, env);
    dec.configure(CFG);
    send(0, 50);
    await settle();
    // The player removes frames 10-19 from its buffer meanwhile.
    dec.discard(10 * DUR, 20 * DUR);
    env.release();
    await settle();
    const runs = out.map((o) => `${Math.round(o.ts / DUR)}+${o.a.length / 1024}`).join(',');
    t('discard(): a piece being decoded leaves the removed frames out', runs === '0+10,20+23' &&
      ramp(out.slice(0, 1), 0, 10) === true && ramp(out.slice(1), 20, 43) === true, runs);
  }

  // ---- 960-sample frames ----
  {
    const { AudioDecoder } = mod.legacyAudioCodecs(setup(1).win);
    t('AAC LC with 960-sample frames is not (ADTS cannot say so)',
      !(await AudioDecoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, description: new Uint8Array([0x12, 0x14]) })).supported);
  }

  // ---- A configuration it cannot take ----
  {
    const env = setup(1);
    const { dec, errors } = decoder(mod, env);
    dec.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, description: new Uint8Array(19) });
    t('configure() with Opus: an error, the engine falls back to 1x', errors.length === 1 && errors[0].name === 'NotSupportedError' && dec.state === 'closed');
  }

  // ---- In the speed engine ----
  {
    const { AudioEngine } = await import(ENGINE);
    const env = setup(130);
    const win = Object.assign({}, env.win, {
      AudioContext: class {
        constructor() { this.currentTime = 0; this.destination = {}; this.state = 'running'; }
        createGain() { return { gain: { value: 1 }, connect() { } }; }
        close() { this.state = 'closed'; }
      },
      setInterval: () => 1,
      clearInterval: () => { }
    });
    const errors = [];
    const engine = new AudioEngine({ win, speed: 1.5, onError: (e) => errors.push(e), codecs: mod.legacyAudioCodecs(win) });
    engine.attachVideo({ currentTime: 0, paused: true, addEventListener() { }, removeEventListener() { } });
    engine.configure(CFG);
    await settle();
    const chunks = [];
    for (let i = 0; i < 130; i++) {
      const f = frame(i);
      chunks.push({ pts: f.timestamp / 1e6, duration: DUR / 1e6, key: true, data: f.data });
    }
    engine.push(chunks);
    await settle();
    const got = engine.pcm.reduce((n, p) => n + p.n, 0);
    // Two whole pieces; the third waits for the frames after it.
    t('the engine decodes through it: whole pieces, in order, at their times',
      errors.length === 0 && got === 86 * 1024 &&
      engine.pcm[0].t === 0 && engine.pcm[1].t === (43 * DUR) / 1e6 && engine.pcm[0].ch[0][1025] === 1025,
      `${errors[0] || ''} ${got / 1024} frames, starts ${engine.pcm.map((p) => p.t).join(',')}`);
    engine.destroy();
  }

  // ---- The engine's discard() reaches a piece being decoded ----
  {
    const { AudioEngine } = await import(ENGINE);
    const env = setup(130, { hold: true });
    const win = Object.assign({}, env.win, {
      AudioContext: class {
        constructor() { this.currentTime = 0; this.destination = {}; this.state = 'running'; }
        createGain() { return { gain: { value: 1 }, connect() { } }; }
        close() { this.state = 'closed'; }
      },
      setInterval: () => 1,
      clearInterval: () => { }
    });
    const engine = new AudioEngine({ win, speed: 1.5, onError: () => { }, codecs: mod.legacyAudioCodecs(win) });
    engine.attachVideo({ currentTime: 0, paused: true, addEventListener() { }, removeEventListener() { } });
    engine.configure(CFG);
    await settle();
    const chunks = [];
    for (let i = 0; i < 130; i++) {
      const f = frame(i);
      chunks.push({ pts: f.timestamp / 1e6, duration: DUR / 1e6, key: true, data: f.data });
    }
    engine.push(chunks);
    await settle();
    const decoding = env.held.length > 0 && engine.pcm.length === 0;
    engine.discard(0.2, 0.4);
    env.release();
    await settle();
    env.release();
    await settle();
    const overlap = engine.pcm.filter((p) => p.t < 0.4 && p.t + p.n / p.rate > 0.2);
    t('engine.discard(): a piece being decoded does not bring the range back',
      decoding && engine.pcm.length > 0 && overlap.length === 0,
      `decoding ${decoding}, ${engine.pcm.length} blocks, overlapping ${overlap.map((p) => `${p.t}+${p.n / p.rate}`).join(',')}`);
    engine.destroy();
  }

  // ---- In the engine: audio decoded, removed and sent again ----
  // The controls first: no removal, then one with nothing sent again.
  {
    const e = await engineOn(mod, setup(400));
    e.push(0, 390, 1);
    await e.play(12);
    // The picture at 0.9 s: sent up to 3.9 s, three whole pieces decoded.
    t('engine, decode once: every frame is sent once, in order', e.sent(0, 1) === frames(0, 168), e.sent(0, 1));
    t('engine, decode once: each sample is held once', e.held(0, 129) === '1', e.held(0, 129));
    const mark = e.inputs.length;
    // Past what is queued to be heard (to 2.55 s, frame 110), which a removal stops.
    e.discard(112, 126);
    await e.play(40);
    const heard = `${e.heard(10, 112)} | ${e.heard(112, 126)} | ${e.heard(136, 160)}`;
    t('engine, removed, not sent again: silent there, heard before and after it', heard === '1 | - | 1', heard);
    t('engine, removed, not sent again: only the frames that come next are sent', e.sent(mark, 1) === frames(168, 298), e.sent(mark, 1));
    t('engine, removed, not sent again: no error', e.errors.length === 0, e.errors.map(String).join());
    e.engine.destroy();
  }
  {
    const env = setup(400);
    const e = await engineOn(mod, env);
    e.push(0, 390, 1);
    await e.play(12);
    const mark = e.inputs.length;
    const decodes = env.calls.length;
    const before = e.held(80, 110);
    e.discard(80, 110);
    const around = () => `${e.held(20, 80)} | ${e.held(80, 110)} | ${e.held(110, 129)}`;
    t('engine, sent again: the range was decoded, and only it is gone once removed', before === '1' && around() === '1 | - | 1',
      `${before}, then ${around()}`);
    e.push(80, 110, 2);
    await settle();
    t('engine, sent again: the decoder gets each new frame once', e.sent(mark, 2) === frames(80, 110),
      `new frames sent: ${e.sent(mark, 2) || 'none'}`);
    // With the 4 frames before and after them, which are not kept twice.
    t('engine, sent again: they are decoded in one piece, with their neighbours',
      env.calls.length === decodes + 1 && env.calls[decodes].join() === frames(76, 114),
      `${env.calls.length - decodes} more decodes`);
    t('engine, sent again: the range holds the new audio, the rest is untouched', around() === '1 | 2 | 1', around());
    await e.play(40);
    t('engine, sent again: nothing around it is sent again', e.sent(mark, 1) === frames(168, 298), e.sent(mark, 1));
    t('engine, sent again: the new audio is heard in the range, in step', e.heard(80, 110) === '2', e.heard(80, 110));
    e.engine.destroy();
  }

  // ---- The same, the old audio still being decoded ----
  {
    const env = setup(400, { hold: true });
    const e = await engineOn(mod, env);
    e.push(0, 67, 1);
    await e.play(4);
    e.push(67, 390, 1);
    await settle();
    const last = env.calls[env.calls.length - 1];
    t('engine, late output: the piece with the range is being decoded', env.held.length === 1 && last.join() === frames(39, 90) &&
      e.held(43, 86) === '-', `${env.held.length} held, ${last.join()}, ${e.held(43, 86)}`);
    e.discard(50, 80);
    const mark = e.inputs.length;
    e.push(50, 80, 2);
    env.release();
    const around = () => `${e.held(43, 50)} | ${e.held(50, 80)} | ${e.held(80, 86)}`;
    t('engine, late output: the old audio does not come back into the removed range', around() === '1 | - | 1', around());
    await settle();
    env.release();
    await settle();
    t('engine, late output: the new frames are sent, once', e.sent(mark, 2) === frames(50, 80),
      `new frames sent: ${e.sent(mark, 2) || 'none'}`);
    t('engine, late output: the range holds the new audio', around() === '1 | 2 | 1', around());
    await e.play(40);
    t('engine, late output: the new audio is heard in the range, in step', e.heard(50, 80) === '2', e.heard(50, 80));
    t('engine, late output: no error', e.errors.length === 0, e.errors.map(String).join());
    e.engine.destroy();
  }

  // ---- The same times sent again with no removal ----
  {
    const env = setup(400, { hold: true });
    const e = await engineOn(mod, env);
    e.push(0, 67, 1);
    await e.play(4);
    e.push(67, 390, 1);
    await settle();
    const mark = e.inputs.length;
    e.push(50, 60, 1);
    t('engine, the same audio again: nothing is sent again', e.inputs.length === mark, e.sent(mark, 1));
    // Frames 43 to 85 are being decoded.
    e.push(50, 80, 2);
    env.release();
    const around = () => `${e.held(20, 50)} | ${e.held(50, 80)} | ${e.held(80, 86)}`;
    t('engine, replaced while being decoded: the old audio is left out, the rest is kept', around() === '1 | - | 1', around());
    await settle();
    env.release();
    await settle();
    t('engine, replaced: the new frames are sent, once, and only they', e.sent(mark, 2) === frames(50, 80) && e.sent(mark, 1) === '',
      `${e.sent(mark, 2) || 'none'} / ${e.sent(mark, 1)}`);
    t('engine, replaced: the new audio is held, once', around() === '1 | 2 | 1', around());
    // Decoded this time; the decoder is at the next piece, one at a time.
    const next = env.calls[env.calls.length - 1];
    t('engine, replaced once decoded: the next piece is being decoded', env.held.length === 1 && next.join() === frames(82, 133),
      `${env.held.length} held, ${next.join()}`);
    e.push(50, 80, 3);
    for (let i = 0; i < 2; i++) {
      await settle();
      env.release();
    }
    await settle();
    t('engine, replaced once decoded: the newest audio is held, once', around() === '1 | 3 | 1', around());
    await e.play(40);
    t('engine, replaced: the newest audio is heard, in step', e.heard(50, 80) === '3', e.heard(50, 80));
    e.engine.destroy();
  }

  // ---- A seek while a piece is being decoded ----
  // The stand-in drops its old piece itself: the engine keeps the decoder.
  {
    const env = setup(400, { hold: true });
    const e = await engineOn(mod, env);
    e.push(0, 130, 1);
    await settle();
    const { decoder: dec } = e.engine;
    const { gen } = dec;
    const old = env.held.splice(0);
    t('engine, seek: a piece is being decoded', old.length === 1 && e.held(0, 43) === '-', `${old.length} held, ${e.held(0, 43)}`);
    e.engine.onSeeking();
    t('engine, seek: the same decoder goes on, in a new generation', e.engine.decoder === dec && dec.state === 'configured' &&
      dec.gen > gen, `${dec.state}, ${gen} to ${dec.gen}`);
    e.push(0, 130, 2);
    await settle();
    old.forEach((f) => { f(); });
    t('engine, seek: the old piece gives nothing', e.engine.pcm.length === 0, e.engine.pcm.length);
    for (let i = 0; i < 3; i++) {
      env.release();
      await settle();
    }
    t('engine, seek: the new audio is held, once', e.held(0, 86) === '2', e.held(0, 86));
    t('engine, seek: no error', e.errors.length === 0, e.errors.map(String).join());
    e.engine.destroy();
  }

  // ---- Another configuration on the way ----
  // Its decoder takes over; the one before gives all it was sent, the last frames too, and is closed.
  {
    const env = setup(400);
    const e = await engineOn(mod, env);
    e.push(0, 100, 1);
    await e.play(12);
    const { decoder: first } = e.engine;
    e.engine.configure({ ...CFG, description: new Uint8Array([0x12, 0x10, 0x56, 0xe5, 0]) });
    await settle();
    e.push(100, 390, 2);
    await e.play(12);
    const second = e.engine.decoder;
    t('engine, another configuration: a decoder of its own, the first one closed', second !== first && first.state === 'closed' && second.state === 'configured',
      `${first.state}, ${second.state}`);
    // The very last frame has none after it to be decoded with.
    const held = `${e.held(20, 99)} | ${e.held(101, 140)}`;
    t('engine, another configuration: all of the first is held, and the second after it', held === '1 | 2', held);
    await e.play(60);
    const heard = `${e.heard(20, 96)} | ${e.heard(106, 200)}`;
    t('engine, another configuration: heard one after the other, in step', heard === '1 | 2' && e.errors.length === 0, heard);
    e.engine.destroy();
  }
  {
    // A range removed as the first one still works leaves its frames out as well.
    const env = setup(400, { hold: true });
    const e = await engineOn(mod, env);
    e.push(0, 100, 1);
    await settle();
    e.engine.configure({ ...CFG, description: new Uint8Array([0x12, 0x10, 0x56, 0xe5, 0]) });
    await settle();
    e.push(100, 390, 2);
    await settle();
    e.discard(20, 30);
    for (let i = 0; i < 8; i++) {
      env.release();
      await settle();
      env.fire(400); // the second one's frames are no whole piece yet
      await settle();
    }
    const held = `${e.held(1, 20)} | ${e.held(20, 30)} | ${e.held(30, 99)} | ${e.held(101, 120)}`;
    t('engine, removed as both decode: neither brings it back', held === '1 | - | 1 | 2', held);
    e.engine.destroy();
  }

  // ---- The audio clock stands ----
  // As in speed-engine-test.cjs, on the stand-in.
  {
    const env = setup(900);
    const e = await engineOn(mod, env);
    e.push(0, 890, 1);
    await e.play(12);
    const dec = e.engine.decoder;
    const { gen } = dec;
    const { decodeGen } = e.engine;
    const queued = e.sources.length;
    e.clock.stands = true;
    e.clock.wakes = false;
    await e.play(19);
    t('engine, clock stands: 19 ticks are no stall yet', e.sources.length === queued, `${e.sources.length - queued} new`);
    await e.play(41);
    const wakes = () => e.sources.filter((s) => s.wentTo === e.ctx.destination);
    t('engine, clock stands: a silence a second (3 in 3 s), as long as the queue, one at a time, and nothing else',
      wakes().length === 3 && e.sources.length === queued + 3 && wakes().filter((s) => s.to).length === 1 &&
      wakes().every((s) => s.when === 0 && s.buffer.length === RATE && s.buffer.data.length === 1 && s.buffer.data[0].every((v) => v === 0)),
      `${wakes().length} silences, ${e.sources.length - queued} new`);
    t('engine, clock stands: the decoder stays, in its generation, and is fed on with no frame twice',
      e.engine.decoder === dec && dec.gen === gen && e.engine.decodeGen === decodeGen && dec.state === 'configured' &&
      e.sent(0, 1) === frames(0, e.inputs.length) && e.inputs.length > 300, `${e.inputs.length} sent`);
    e.clock.wakes = true;
    await e.play(20);
    const at = { ctx: e.ctx.currentTime, video: e.video.currentTime };
    await e.play(40);
    const from = Math.ceil((at.video * 1e6) / DUR);
    t('engine, clock stands: once it goes, the sound is heard in step', e.heard(from, from + 120, at) === '1', e.heard(from, from + 120, at));
    t('engine, clock stands: no error', e.errors.length === 0, e.errors.map(String).join());
    e.engine.destroy();
    t('engine, clock stands: destroy lets the silences go', wakes().every((s) => s.to === null));
  }
  {
    // A seek while it stands, a piece from before it still being decoded.
    const env = setup(900, { hold: true });
    const e = await engineOn(mod, env);
    e.push(0, 300, 1);
    await e.play(12);
    const dec = e.engine.decoder;
    const old = env.held.splice(0);
    e.clock.stands = true;
    e.clock.wakes = false;
    await e.play(25);
    e.engine.onSeeking();
    e.push(0, 890, 2);
    await settle();
    old.forEach((f) => { f(); });
    await e.play(5);
    const now = Math.ceil((e.video.currentTime * 1e6) / DUR);
    t('engine, a seek while the clock stands: the same decoder goes on, its old piece gives nothing',
      e.engine.decoder === dec && dec.state === 'configured' && e.held(now, now + 60) === '2', e.held(now, now + 60));
    e.clock.wakes = true;
    await e.play(20);
    const at = { ctx: e.ctx.currentTime, video: e.video.currentTime };
    await e.play(40);
    const from = Math.ceil((at.video * 1e6) / DUR);
    t('engine, a seek while the clock stands: only the new audio is heard, in step', e.heard(from, from + 120, at) === '2', e.heard(from, from + 120, at));
    t('engine, a seek while the clock stands: no error', e.errors.length === 0, e.errors.map(String).join());
    e.engine.destroy();
  }

  // ---- The player's offer without WebCodecs ----
  {
    const { keepStretchableAudio, LEGACY_STRETCHABLE_AUDIO_RE } = await import(CONTAINERS);
    const sd = {
      adaptiveFormats: [
        { mimeType: 'video/mp4; codecs="avc1.640028"' },
        { mimeType: 'audio/mp4; codecs="mp4a.40.2"' },
        { mimeType: 'audio/mp4; codecs="mp4a.40.5"' },
        { mimeType: 'audio/webm; codecs="opus"' },
        { mimeType: 'audio/mp4; codecs="ac-3"' }
      ]
    };
    keepStretchableAudio(sd, LEGACY_STRETCHABLE_AUDIO_RE);
    const mimes = sd.adaptiveFormats.map((f) => f.mimeType);
    t('off 1x the offer keeps AAC LC only, and the video',
      mimes.length === 2 && mimes[0].indexOf('avc1') !== -1 && mimes[1].indexOf('mp4a.40.2') !== -1, JSON.stringify(mimes));
    const opusOnly = { adaptiveFormats: [{ mimeType: 'audio/webm; codecs="opus"' }] };
    t('a video with no AAC keeps its offer (and plays at 1x)', keepStretchableAudio(opusOnly, LEGACY_STRETCHABLE_AUDIO_RE) === 0 && opusOnly.adaptiveFormats.length === 1);
  }
});
