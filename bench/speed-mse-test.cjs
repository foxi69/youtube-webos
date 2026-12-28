/**
 * The playback speed's MediaSource hook (src/speed/mse-hook.js) on a fake
 * MediaSource, SourceBuffer and <video>.
 *
 * Off 1x the video SourceBuffer gets its init's time scale rewritten and
 * every time it is told converted, the audio goes to a stand-in SourceBuffer
 * that hands the frames to the engine, and the <video> reports content time.
 * Checked here: what reaches the real SourceBuffer, what the engine gets, the
 * stand-in's events and errors as a real SourceBuffer has them, and that the
 * element is left alone once another video starts.
 *
 * Usage: node bench/speed-mse-test.cjs
 */
const path = require('path');
const { pathToFileURL } = require('url');
const { createReporter } = require('./harness.cjs');
const {
  box, bytes, mp4Init, mp4Fragment, audioSampleEntry, esds, ASC, frameBytes, MP4_TIMESCALE, webmInit, cluster
} = require('./speed-fixtures.cjs');

// mse-hook.js imports '../custom-event-target' (a .ts file) without its extension.
require('./ts-resolve.cjs');

const MSE = pathToFileURL(path.resolve(__dirname, '../src/speed/mse-hook.js')).href;

const { t, run } = createReporter();

const ranges = (list) => ({ length: list.length, start: (i) => list[i][0], end: (i) => list[i][1] });
const accessor = (proto, prop, field) =>
  Object.defineProperty(proto, prop, {
    configurable: true,
    get() { return this[field]; },
    set(v) { this[field] = v; }
  });

/** A fake browser: MediaSource, SourceBuffer, <video> and object URLs, each recording what it is given. */
function makeWin() {
  class SourceBuffer {
    constructor(mime) {
      this.mime = mime;
      this.appends = [];
      this.given = []; // the very objects appendBuffer was called with
      this.removes = [];
      this._tso = 0;
      this._aws = 0;
      this._awe = Infinity;
      this._buf = [[0, 10]];
    }
    appendBuffer(data) {
      this.given.push(data);
      this.appends.push(new Uint8Array(data instanceof ArrayBuffer ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)));
    }
    remove(start, end) { this.removes.push([start, end]); }
  }
  accessor(SourceBuffer.prototype, 'timestampOffset', '_tso');
  accessor(SourceBuffer.prototype, 'appendWindowStart', '_aws');
  accessor(SourceBuffer.prototype, 'appendWindowEnd', '_awe');
  Object.defineProperty(SourceBuffer.prototype, 'buffered', { configurable: true, get() { return ranges(this._buf); } });

  class MediaSource {
    constructor() { this._sbs = []; this._dur = NaN; }
    addSourceBuffer(mime) {
      const sb = new SourceBuffer(mime);
      this._sbs.push(sb);
      return sb;
    }
  }
  accessor(MediaSource.prototype, 'duration', '_dur');
  Object.defineProperty(MediaSource.prototype, 'sourceBuffers', {
    configurable: true,
    get() {
      const list = { length: this._sbs.length, item: (i) => this._sbs[i] };
      this._sbs.forEach((sb, i) => { list[i] = sb; });
      return list;
    }
  });

  class HTMLMediaElement {
    constructor() {
      this._src = '';
      this._ct = 0;
      this._dur = NaN;
      this._rate = 1;
      this._buf = [[0, 20]];
    }
  }
  accessor(HTMLMediaElement.prototype, 'src', '_src');
  accessor(HTMLMediaElement.prototype, 'currentTime', '_ct');
  accessor(HTMLMediaElement.prototype, 'duration', '_dur');
  accessor(HTMLMediaElement.prototype, 'playbackRate', '_rate');
  Object.defineProperty(HTMLMediaElement.prototype, 'buffered', { configurable: true, get() { return ranges(this._buf); } });
  Object.defineProperty(HTMLMediaElement.prototype, 'seekable', { configurable: true, get() { return ranges([[0, 30]]); } });
  class HTMLVideoElement extends HTMLMediaElement { }

  let n = 0;
  const URL = {
    createObjectURL: () => `blob:${++n}`,
    revokeObjectURL: () => { }
  };
  return { MediaSource, HTMLMediaElement, HTMLVideoElement, SourceBuffer, URL, EventTarget, Event };
}

/** The hook on a fake browser, at `speed` (a function, to change it later). */
async function setup(speedFn) {
  const { installMseHook } = await import(MSE);
  const win = makeWin();
  const env = { win, sinks: [], errors: [], rates: [], native: 0 };
  env.hook = installMseHook(win, {
    getSpeed: speedFn,
    createAudioSink: ({ speed, element }) => {
      const sink = {
        speed, element, video: element, configs: [], pushed: [], discards: [],
        configure(cfg) { sink.configs.push(cfg); },
        push(samples) { sink.pushed.push(...samples); },
        discard(a, b) { sink.discards.push([a, b]); }
      };
      env.sinks.push(sink);
      return sink;
    },
    onRateRequest: (r) => env.rates.push(r),
    onError: (e) => env.errors.push(e),
    onNativeAudio: () => env.native++
  });
  /** A MediaSource attached to a new <video>, as YouTube does it. */
  env.open = () => {
    const ms = new win.MediaSource();
    const el = new win.HTMLVideoElement();
    el.src = win.URL.createObjectURL(ms);
    return { ms, el };
  };
  return env;
}

const flush = () => new Promise((r) => setImmediate(r));
const VIDEO_MP4 = 'video/mp4; codecs="avc1.640028"';
const AUDIO_MP4 = 'audio/mp4; codecs="mp4a.40.2"';
const AUDIO_WEBM = 'audio/webm; codecs="opus"';
const videoInit = (timescale = 90000) => mp4Init({ entry: box('avc1', new Array(78).fill(0)), timescale });
const aacInit = () => mp4Init({ entry: audioSampleEntry('mp4a', 2, MP4_TIMESCALE, esds(ASC)) });
const mdhdTimescale = (u8) => {
  for (let i = 0; i + 4 < u8.length; i++) {
    if (u8[i] === 0x6d && u8[i + 1] === 0x64 && u8[i + 2] === 0x68 && u8[i + 3] === 0x64) {
      const p = i + 4 + 4 + 8;
      return ((u8[p] << 24) | (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3]) >>> 0;
    }
  }
  return null;
};

run(async () => {
  const { SpeedTimeMap, isSupportedSpeed } = await import(MSE);

  // ---- The time map ----
  {
    const m = new SpeedTimeMap(1.5);
    t('time map: content and element time', m.toElement(30) === 20 && m.toContent(20) === 30);
    let threw = false;
    try { new SpeedTimeMap(3); } catch { threw = true; }
    t('time map: an unsupported speed is refused', threw && !isSupportedSpeed(3) && isSupportedSpeed(0.25));
    const r = m.mapRanges(ranges([[2, 4]]), 'toContent');
    let out = false;
    try { r.start(1); } catch (e) { out = e instanceof RangeError; }
    t('time map: ranges mapped, an index out of range throws', r.start(0) === 3 && r.end(0) === 6 && out);
  }

  // ---- 1x: everything native ----
  {
    const env = await setup(() => 1);
    const { ms } = env.open();
    const v = ms.addSourceBuffer(VIDEO_MP4);
    const a = ms.addSourceBuffer(AUDIO_MP4);
    t('1x: native SourceBuffers, no audio engine', v instanceof env.win.SourceBuffer && a instanceof env.win.SourceBuffer &&
      env.sinks.length === 0);
    t('1x: the previous engine is told to stop (native audio plays)', env.native === 1);
    env.hook.uninstall();
  }

  // ---- The speed is decided once per MediaSource ----
  {
    let speed = 1.5;
    const env = await setup(() => speed);
    const { ms } = env.open();
    ms.addSourceBuffer(VIDEO_MP4);
    speed = 1;
    const a = ms.addSourceBuffer(AUDIO_MP4);
    t('the speed is decided at the first SourceBuffer: the audio follows the video', !(a instanceof env.win.SourceBuffer) &&
      env.sinks.length === 1 && env.native === 0);
    const { ms: ms2 } = env.open();
    t('a new MediaSource reads the speed again', ms2.addSourceBuffer(AUDIO_MP4) instanceof env.win.SourceBuffer);
    env.hook.uninstall();
  }

  // ---- 1.5x: the video SourceBuffer ----
  {
    const env = await setup(() => 1.5);
    const { ms } = env.open();
    const v = ms.addSourceBuffer(VIDEO_MP4);
    const init = videoInit();
    v.appendBuffer(init.buffer);
    t('video: the init\'s timescale x 1.5', mdhdTimescale(v.appends[0]) === 135000 && v.appends[0].length === init.length,
      mdhdTimescale(v.appends[0]));
    const media = Uint8Array.from(mp4Fragment([frameBytes(0)], 0, 1));
    v.appendBuffer(media);
    t('video: media passes through unchanged', v.appends[1].length === media.length && v.appends[1].every((b, i) => b === media[i]));
    const webm = ms.addSourceBuffer('video/webm; codecs="vp9"');
    webm.appendBuffer(webmInit());
    const { findTimecodeScale } = await import(pathToFileURL(path.resolve(__dirname, '../src/speed/containers.js')).href);
    const scale = findTimecodeScale(webm.appends[0]);
    t('video WebM: the TimecodeScale / 1.5', scale && scale.value === Math.round(1000000 / 1.5) &&
      webm.appends[0].length === webmInit().length && env.errors.length === 0, scale && scale.value);
    // An init cut across two appends cannot be rewritten: reported (the speed
    // falls back to 1x), appended as it is. Cut after the ftyp, and inside the moov.
    v.appendBuffer(init.subarray(0, 20));
    v.appendBuffer(init.subarray(0, 30));
    t('video: an init split across appends is reported and appended unchanged',
      env.errors.length === 2 && /split/.test(env.errors[0].message) && /mdhd/.test(env.errors[1].message) &&
      v.appends[2].length === 20 && v.appends[3].length === 30, env.errors.map((e) => e.message).join(' | '));
    // webOS 5 (#97): a piece from the middle of a WebM cluster or an MP4
    // fragment, whose bytes read as an element or box too big for a number.
    // Media to append unchanged, not an error that drops the speed to 1x.
    env.errors.length = 0;
    const midWebm = Uint8Array.from([0x01, 0x40, 0, 0, 0, 0, 0, 0, 0x81, 1, 2, 3]);
    webm.appendBuffer(midWebm);
    const midMp4 = Uint8Array.from([0, 0, 0, 1, 0x6d, 0x64, 0x61, 0x74, 0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0, 9, 9]);
    v.appendBuffer(midMp4);
    t('video: a mid-segment piece is appended unchanged, with no error',
      env.errors.length === 0 && webm.appends[1].length === midWebm.length && webm.appends[1].every((b, i) => b === midWebm[i]) &&
      v.appends[4].length === midMp4.length && v.appends[4].every((b, i) => b === midMp4[i]),
      env.errors.map((e) => e.message).join(' | '));
    v.timestampOffset = 15;
    t('video: timestampOffset in content time (15 s is 10 s of element time)', v._tso === 10 && v.timestampOffset === 15);
    v.appendWindowEnd = Infinity;
    v.appendWindowStart = 3;
    t('video: append window converted too', v._aws === 2 && v.appendWindowStart === 3 && v.appendWindowEnd === Infinity);
    t('video: buffered in content time', v.buffered.end(0) === 15);
    v.remove(30, Infinity);
    t('video: remove() in content time', v.removes[0][0] === 20 && v.removes[0][1] === Infinity);
    ms.duration = 150;
    t('MediaSource: duration in content time', ms._dur === 100 && ms.duration === 150);
    env.hook.uninstall();
  }

  // ---- 1.5x: every form appendBuffer takes, the bytes in the middle of a larger buffer ----
  {
    const { findMdhdTimescale, findTimecodeScale } =
      await import(pathToFileURL(path.resolve(__dirname, '../src/speed/containers.js')).href);
    const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    const BEFORE = 6;
    const AFTER = 10;
    /** `content` with other bytes before and after it in its buffer. */
    const embed = (content) => {
      const all = new Uint8Array(BEFORE + content.length + AFTER).fill(0x55);
      all.set(content, BEFORE);
      return all.buffer;
    };
    const forms = {
      'ArrayBuffer': (c) => Uint8Array.from(c).buffer,
      'subarray': (c) => new Uint8Array(embed(c)).subarray(BEFORE, BEFORE + c.length),
      'DataView': (c) => new DataView(embed(c), BEFORE, c.length),
      'Uint16Array': (c) => new Uint16Array(embed(c), BEFORE, c.length / 2)
    };
    const whole = (data) => new Uint8Array(ArrayBuffer.isView(data) ? data.buffer : data);
    // A Uint16Array holds an even number of bytes: padded where it is odd.
    const evenWebm = webmInit().length % 2 ? webmInit({ infoPad: 1 }) : webmInit();
    const evenMedia = (make) => {
      const m = Uint8Array.from(make(4));
      return m.length % 2 ? Uint8Array.from(make(5)) : m;
    };
    const kinds = [
      { name: 'MP4', mime: VIDEO_MP4, init: videoInit(), scale: (u8) => findMdhdTimescale(u8).timescale, from: 90000, to: 135000,
        media: evenMedia((n) => mp4Fragment([frameBytes(0, n)], 0, 1)) },
      { name: 'WebM', mime: 'video/webm; codecs="vp9"', init: evenWebm, scale: (u8) => findTimecodeScale(u8).value, from: 1000000, to: 666667,
        media: evenMedia((n) => cluster(0, [{ rel: 0, data: frameBytes(0, n) }])) }
    ];
    for (const { name, mime, init, scale, from, to, media } of kinds) {
      t(`${name}: the init and media to append are an even number of bytes, the init at its own scale`,
        init.length % 2 === 0 && media.length % 2 === 0 && scale(init) === from, `${init.length} ${media.length} ${scale(init)}`);
      let plain = null;
      for (const form of Object.keys(forms)) {
        const env = await setup(() => 1.5);
        const sb = env.open().ms.addSourceBuffer(mime);

        const initData = forms[form](init);
        const initBefore = whole(initData).slice();
        const mediaData = forms[form](media);
        const mediaBefore = whole(mediaData).slice();
        // The bytes copied from one array to a new one, by the app's code.
        const RealUint8Array = Uint8Array;
        const copied = [0, 0];
        let step = 0;
        global.Uint8Array = new Proxy(RealUint8Array, {
          construct(target, args) {
            if (ArrayBuffer.isView(args[0])) copied[step] += args[0].byteLength;
            return Reflect.construct(target, args);
          }
        });
        try {
          sb.appendBuffer(initData);
          step = 1;
          sb.appendBuffer(mediaData);
        } finally {
          global.Uint8Array = RealUint8Array;
        }

        const out = sb.appends[0];
        if (!plain) plain = out;
        t(`${name} init as ${form}: its scale is ${to}, its length kept, the same bytes as from an ArrayBuffer`,
          env.errors.length === 0 && sb.appends.length === 2 && scale(out) === to && out.length === init.length && same(out, plain),
          `${scale(out)}, ${out.length} of ${init.length} bytes, ${env.errors.map((e) => e.message).join(' | ')}`);
        t(`${name} init as ${form}: copied once, the player's own bytes unchanged`,
          copied[0] === init.length && same(whole(initData), initBefore), `${copied[0]} of ${init.length} bytes copied`);
        t(`${name} media as ${form}: the very object goes on, its bytes unchanged and not copied`,
          sb.given[1] === mediaData && same(sb.appends[1], media) && same(whole(mediaData), mediaBefore) && copied[1] === 0,
          `${copied[1]} bytes copied`);
        env.hook.uninstall();
      }
    }
  }

  // ---- 1.5x: the same forms for the audio, which the app reads itself ----
  // A DataView read as empty and a Uint16Array as one byte per element: the sound's
  // init was not seen, and the video had none. A view was copied twice.
  {
    const BEFORE = 6;
    const embed = (content) => {
      const all = new Uint8Array(BEFORE + content.length + 10).fill(0x55);
      all.set(content, BEFORE);
      return all.buffer;
    };
    const forms = {
      'ArrayBuffer': (c) => Uint8Array.from(c).buffer,
      'subarray': (c) => new Uint8Array(embed(c)).subarray(BEFORE, BEFORE + c.length),
      'DataView': (c) => new DataView(embed(c), BEFORE, c.length),
      'Uint16Array': (c) => new Uint16Array(embed(c), BEFORE, c.length / 2)
    };
    const init = Uint8Array.from(aacInit());
    const frames = [frameBytes(1, 40), frameBytes(2, 40)];
    let media = Uint8Array.from(mp4Fragment(frames, 0, 1024));
    if (media.length % 2) media = Uint8Array.from(mp4Fragment([frameBytes(1, 40), frameBytes(2, 41)], 0, 1024));
    t('audio forms: the init and media to append are an even number of bytes', init.length % 2 === 0 && media.length % 2 === 0,
      `${init.length} ${media.length}`);
    for (const form of Object.keys(forms)) {
      const env = await setup(() => 1.5);
      const { ms } = env.open();
      const a = ms.addSourceBuffer(AUDIO_MP4);
      const given = [forms[form](init), forms[form](media)];
      const RealUint8Array = Uint8Array;
      let copied = 0;
      global.Uint8Array = new Proxy(RealUint8Array, {
        construct(target, args) {
          if (ArrayBuffer.isView(args[0])) copied += args[0].byteLength;
          return Reflect.construct(target, args);
        }
      });
      try {
        a.appendBuffer(given[0]);
        await flush();
        a.appendBuffer(given[1]);
        await flush();
      } finally {
        global.Uint8Array = RealUint8Array;
      }
      const sink = env.sinks[0];
      // The player may use its memory again: what the engine was given must not change with it.
      const bytes = (s) => Array.from(s.data).join();
      const was = sink.pushed.map(bytes);
      const view = given[1];
      new Uint8Array(ArrayBuffer.isView(view) ? view.buffer : view).fill(0);
      t(`audio as ${form}: the init configures the engine and both frames reach it`,
        env.errors.length === 0 && sink.configs.length === 1 && sink.pushed.length === 2 && was[0] === frames[0].join(),
        `${sink.configs.length} configured, ${sink.pushed.length} frames`);
      t(`audio as ${form}: in memory of the app's own, copied there once`, was.length === 2 && sink.pushed.map(bytes).join('|') === was.join('|') && copied === 0,
        `${copied} bytes copied before that`);
      env.hook.uninstall();
    }
  }

  // ---- 1.5x: the player changes the video's container in the same SourceBuffer ----
  // YouTube does so where the TV has changeType() (webOS 6 and newer), going from
  // a quality in WebM to one in MP4 and back. The hook read the new init as the
  // old container: not recognised, reported, and the speed fell back to 1x.
  {
    const { findMdhdTimescale, findTimecodeScale } =
      await import(pathToFileURL(path.resolve(__dirname, '../src/speed/containers.js')).href);
    const VIDEO_WEBM = 'video/webm; codecs="vp9"';
    const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    const kinds = {
      MP4: { mime: VIDEO_MP4, init: videoInit(), media: Uint8Array.from(mp4Fragment([frameBytes(0)], 0, 1)),
        scale: (u8) => findMdhdTimescale(u8).timescale, to: 135000 },
      WebM: { mime: VIDEO_WEBM, init: webmInit(), media: Uint8Array.from(cluster(0, [{ rel: 0, data: frameBytes(0) }])),
        scale: (u8) => findTimecodeScale(u8).value, to: 666667 }
    };
    /** A SourceBuffer whose changeType() is a browser's: it refuses what it cannot play. */
    const withChangeType = async () => {
      const env = await setup(() => 1.5);
      env.types = [];
      env.win.SourceBuffer.prototype.changeType = function (type) {
        env.types.push([this, type]);
        if (!type) throw new TypeError('changeType() needs a type');
        if (/hevc/.test(type)) throw Object.assign(new Error('no'), { name: 'NotSupportedError' });
        this.mime = type;
      };
      return env;
    };
    const errors = (env) => env.errors.map((e) => e.message).join(' | ');

    for (const [from, to] of [['MP4', 'WebM'], ['WebM', 'MP4']]) {
      const env = await withChangeType();
      const a = kinds[from];
      const b = kinds[to];
      const sb = env.open().ms.addSourceBuffer(a.mime);
      sb.appendBuffer(a.init);
      sb.changeType(b.mime);
      t(`${from} to ${to}: the browser's changeType() gets the type, once, on this SourceBuffer`,
        env.types.length === 1 && env.types[0][0] === sb && env.types[0][1] === b.mime && sb.mime === b.mime);
      sb.appendBuffer(b.init);
      t(`${from} to ${to}: the new container's init gets the speed too, nothing is reported`,
        a.scale(sb.appends[0]) === a.to && b.scale(sb.appends[1]) === b.to && env.errors.length === 0, errors(env));
      sb.appendBuffer(b.media);
      t(`${from} to ${to}: its media goes on unchanged`, sb.given[2] === b.media && same(sb.appends[2], b.media) && env.errors.length === 0, errors(env));
      sb.changeType(a.mime);
      sb.appendBuffer(a.init);
      t(`${from} to ${to} and back`, a.scale(sb.appends[3]) === a.to && env.errors.length === 0, errors(env));
      // Not what was announced: said, and left to the browser as it is.
      sb.appendBuffer(b.init);
      t(`${from} to ${to}: an init of the other container without a changeType() is reported and appended unchanged`,
        env.errors.length === 1 && same(sb.appends[4], b.init), errors(env));
      env.hook.uninstall();
    }

    {
      const env = await withChangeType();
      const sb = env.open().ms.addSourceBuffer(VIDEO_MP4);
      const refused = [];
      for (const type of ['', 'video/webm; codecs="hevc"']) {
        try { sb.changeType(type); } catch (e) { refused.push(e.name); }
      }
      t('a changeType() the browser refuses: the player gets its error', refused.join() === 'TypeError,NotSupportedError' && env.errors.length === 0,
        refused.join());
      sb.appendBuffer(kinds.MP4.init);
      t('...and the container is still the one before', kinds.MP4.scale(sb.appends[0]) === 135000 && env.errors.length === 0, errors(env));
      env.hook.uninstall();
    }

    // The player asks whether there is a changeType(): a TV without has none.
    {
      const env = await setup(() => 1.5);
      const sb = env.open().ms.addSourceBuffer(VIDEO_MP4);
      t('no changeType() on a TV that has none', !('changeType' in sb) && sb instanceof env.win.SourceBuffer);
      env.hook.uninstall();
    }
  }

  // ---- 1.5x: the audio stand-in ----
  {
    const env = await setup(() => 1.5);
    const { ms, el } = env.open();
    ms.addSourceBuffer(VIDEO_MP4);
    const a = ms.addSourceBuffer(AUDIO_MP4);
    const sink = env.sinks[0];
    t('audio: an engine at the speed, for this <video>', sink.speed === 1.5 && sink.element === el);
    t('audio: listed in sourceBuffers', ms.sourceBuffers.length === 2 && ms.sourceBuffers.item(1) === a && ms.sourceBuffers[1] === a);

    const events = [];
    for (const type of ['updatestart', 'update', 'updateend', 'abort']) {
      a.addEventListener(type, () => events.push(`${type}:${a.updating}`));
    }
    a.appendBuffer(aacInit().buffer);
    let refused = '';
    try { a.appendBuffer(new Uint8Array(4)); } catch (e) { refused = e.name; }
    t('audio: a second append while updating is refused', refused === 'InvalidStateError', refused);
    await flush();
    t('audio: updatestart, then update and updateend with updating already false', events.join(' ') ===
      'updatestart:true update:false updateend:false', events.join(' '));
    t('audio: the init configures the engine', sink.configs.length === 1 && sink.configs[0].codec === 'mp4a.40.2');

    a.timestampOffset = 100;
    const frag = Uint8Array.from(bytes(mp4Fragment([frameBytes(0), frameBytes(1)], 0, 1), mp4Fragment([frameBytes(2)], 2048, 2)));
    // In two pieces, the cut inside the first fragment.
    a.appendBuffer(frag.subarray(0, 40));
    await flush();
    a.appendBuffer(frag.subarray(40));
    await flush();
    const pts = sink.pushed.map((s) => +(s.pts - 100).toFixed(6));
    t('audio: every frame to the engine once, at its time plus timestampOffset',
      pts.join(',') === [0, 1024, 2048].map((x) => +(x / MP4_TIMESCALE).toFixed(6)).join(','), pts.join(','));
    t('audio: buffered covers what was appended', a.buffered.length === 1 && Math.abs(a.buffered.start(0) - 100) < 1e-9 &&
      Math.abs(a.buffered.end(0) - (100 + 3072 / MP4_TIMESCALE)) < 1e-9);

    // A fragment right after: buffered stays one range.
    a.appendBuffer(Uint8Array.from(mp4Fragment([frameBytes(4)], 3072, 3)));
    await flush();
    t('audio: buffered of appends one after the other is one range', a.buffered.length === 1 &&
      Math.abs(a.buffered.end(0) - (100 + 4096 / MP4_TIMESCALE)) < 1e-9, a.buffered.length);

    a.remove(100.01, 100.03);
    await flush();
    t('audio: remove() tells the engine and splits buffered', sink.discards.some(([x, y]) => x === 100.01 && y === 100.03) &&
      a.buffered.length === 2);

    // abort() during an update: abort and updateend at once; the late end does nothing.
    events.length = 0;
    a.appendBuffer(new Uint8Array(0));
    a.abort();
    await flush();
    t('audio: abort() ends the update at once; the late end is dropped', events.join(' ') ===
      'updatestart:true abort:false updateend:false', events.join(' '));

    // Behind the playhead: kept for 60 s, then dropped from the engine and from buffered.
    el._ct = 200 / 1.5;
    a.timestampOffset = 190;
    a.appendBuffer(Uint8Array.from(mp4Fragment([frameBytes(3)], 4096, 3)));
    await flush();
    t('audio: what is over 60 s behind the playhead is dropped', sink.discards.some(([x, y]) => x === 0 && Math.abs(y - 140) < 1e-9) &&
      a.buffered.length === 1 && a.buffered.start(0) > 140, JSON.stringify(sink.discards));

    // Another container: what there is stays, for the player and in the engine, as in a real SourceBuffer.
    const there = () => `${a.buffered.length} from ${a.buffered.start(0)} to ${a.buffered.end(0)}, ${sink.pushed.length} sent, ${sink.discards.length} removed, ${sink.configs.length} set up`;
    const wasThere = there();
    a.changeType(AUDIO_WEBM);
    t('audio: changeType() keeps what there is, and waits for a new init', there() === wasThere && a.initInfo === null, `${wasThere}; then ${there()}`);
    a.appendBuffer(webmInit());
    await flush();
    a.timestampOffset = 0;
    a.appendBuffer(Uint8Array.from(cluster(1000, [{ rel: 0, data: [1] }, { rel: 20, data: [2] }, { rel: 40, data: [3] }])));
    await flush();
    const opus = sink.pushed.slice(-3);
    t('audio WebM: Opus configured, frames with durations from the next frame (the last as the one before)',
      sink.configs[1].codec === 'opus' && opus.map((f) => f.pts).join() === '1,1.02,1.04' &&
      opus.every((f) => Math.abs(f.duration - 0.02) < 1e-9), opus.map((f) => `${f.pts}/${f.duration}`).join(' '));

    // Init and media in one append, as the first append can be.
    a.changeType(AUDIO_MP4);
    a.timestampOffset = 50;
    const before = sink.pushed.length;
    a.appendBuffer(Uint8Array.from(bytes(Array.from(aacInit()), mp4Fragment([frameBytes(5), frameBytes(6)], 0, 1))));
    await flush();
    const both = sink.pushed.slice(before);
    t('audio: init and media in one append: configured, and the frames at their time plus timestampOffset',
      sink.configs.length === 3 && both.length === 2 && both[0].pts === 50 &&
      Math.abs(both[1].pts - (50 + 1024 / MP4_TIMESCALE)) < 1e-9, both.map((f) => f.pts).join());

    // A video init on the audio SourceBuffer: not audio the engine can play.
    env.errors.length = 0;
    a.changeType(AUDIO_MP4);
    a.appendBuffer(videoInit());
    await flush();
    t('audio: an init without AAC or Opus is reported as not supported',
      env.errors.length === 1 && env.errors[0].name === 'NotSupportedError', env.errors.map((e) => e.name).join());

    // Bytes that never parse are not kept for ever.
    env.errors.length = 0;
    a.changeType(AUDIO_MP4);
    const junk = new Uint8Array(1024 * 1024).fill(7);
    for (let i = 0; i < 5; i++) {
      a.appendBuffer(junk);
      await flush();
    }
    t('audio: unparsable data is dropped past 4 MB, and said', a.rest.length <= 4 * 1024 * 1024 &&
      env.errors.some((e) => /unparsable/.test(e.message)), `${a.rest.length} kept`);
    env.hook.uninstall();
  }

  // ---- 1.5x: the audio stand-in's append window ----
  // As a real audio SourceBuffer has it (asked in Chromium 68, 79 and 132). YouTube's player sets
  // it to the video's own length, the encoder's lead-in moved before 0 by timestampOffset, and to
  // the times of each of two videos that share a MediaSource.
  {
    const open = async (mime) => {
      const env = await setup(() => 1.5);
      const a = env.open().ms.addSourceBuffer(mime);
      const append = async (...parts) => {
        for (const part of parts) {
          a.appendBuffer(Uint8Array.from(part));
          await flush();
        }
      };
      return { env, a, append, sink: env.sinks[0] };
    };
    const span = (a) => `${a.appendWindowStart}..${a.appendWindowEnd}`;
    const told = (a) => Array.from({ length: a.buffered.length }, (_, i) => `${+a.buffered.start(i).toFixed(6)}-${+a.buffered.end(i).toFixed(6)}`).join(' ') || 'none';
    /** `value` written to a window of 5 to 10: what came of it. */
    const write = (a, prop, value) => {
      a.appendWindowStart = 0;
      a.appendWindowEnd = 10;
      a.appendWindowStart = 5;
      let threw = 'ok';
      try { a[prop] = value; } catch (e) { threw = e.name; }
      return `${threw} ${span(a)}`;
    };
    {
      const { env, a, append } = await open(AUDIO_MP4);
      t('window: everything at first', span(a) === '0..Infinity', span(a));
      const start = [-1, NaN, undefined, Infinity, 10, 9.99, '6', null].map((v) => write(a, 'appendWindowStart', v));
      const no = 'TypeError 5..10';
      t('window: a start below 0, at the end or past it, or no number is refused, and changes nothing',
        start.join() === [no, no, no, no, no, 'ok 9.99..10', 'ok 6..10', 'ok 0..10'].join(), start.join());
      const end = [NaN, undefined, 0, -3, 5, null, Infinity, '7'].map((v) => write(a, 'appendWindowEnd', v));
      t('window: an end at the start or before it, or no number is refused, and changes nothing',
        end.join() === [no, no, no, no, no, no, 'ok 5..Infinity', 'ok 5..7'].join(), end.join());
      a.abort();
      const aborted = span(a);
      a.appendWindowEnd = 9;
      a.changeType(AUDIO_MP4);
      t('window: everything again after an abort(), kept by a changeType()', aborted === '0..Infinity' && span(a) === '0..9', `${aborted}, ${span(a)}`);
      a.appendBuffer(aacInit());
      const busy = ['appendWindowStart', 'appendWindowEnd'].map((prop) => {
        try { a[prop] = 3; } catch (e) { return e.name; }
        return 'ok';
      });
      t('window: not changed during an update', busy.join() === 'InvalidStateError,InvalidStateError' && span(a) === '0..9', `${busy.join()} ${span(a)}`);
      await flush();
      await append(mp4Fragment([frameBytes(1)], 0, 1));
      // As the player empties a buffer: aborted, then all of its window taken out.
      const held = told(a);
      a.abort();
      a.remove(a.appendWindowStart || 0, a.appendWindowEnd || 0);
      t('window: the player takes out all there is by it', held === '0-0.02322' && told(a) === 'none' &&
        env.sinks[0].discards.map((d) => d.join('..')).join() === '0..Infinity', `${held}, then ${told(a)}, ${env.sinks[0].discards.join(' ')}`);
      env.hook.uninstall();
    }

    // What reaches into the window is kept, and told as buffered up to its edges. Frames of 23.2 ms
    // (AAC) and 20 ms (Opus) from 0; the init and the media in one append and in two.
    const MP4 = 1024 / MP4_TIMESCALE;
    const kinds = [
      { name: 'MP4', mime: AUDIO_MP4, init: Array.from(aacInit()), step: MP4, media: (n) => mp4Fragment(Array.from({ length: n }, (_, i) => frameBytes(i)), 0, 1) },
      { name: 'WebM', mime: AUDIO_WEBM, init: Array.from(webmInit({ segmentSize: 'unknown' })), step: 0.02, media: (n) => cluster(0, Array.from({ length: n }, (_, i) => ({ rel: i * 20, data: [i] }))) }
    ];
    for (const { name, mime, init, step, media } of kinds) {
      for (const parts of [1, 2]) {
        /** The frames kept of `n` with this window and timestampOffset, by number, and what is told as buffered. */
        const kept = async (n, from, to, offset = 0) => {
          const { env, a, append, sink } = await open(mime);
          a.timestampOffset = offset;
          a.appendWindowEnd = to;
          a.appendWindowStart = from;
          await append(...(parts === 1 ? [bytes(init, media(n))] : [init, media(n)]));
          const frames = sink.pushed.map((f) => Math.round((f.pts - offset) / step));
          const out = `${frames[0]}-${frames[frames.length - 1]} of ${frames.length}, ${told(a)}${env.errors.map((e) => ` ${e.message}`).join('')}`;
          env.hook.uninstall();
          return out;
        };
        const label = `window, ${name} in ${parts === 1 ? 'one append' : 'two'}`;
        const whole = await kept(10, 0, Infinity);
        t(`${label}: control, all without one`, whole === `0-9 of 10, 0-${+(10 * step).toFixed(6)}`, whole);
        const inside = await kept(10, 0.03, 0.15);
        t(`${label}: the frames that reach into it, told from edge to edge`, inside === (name === 'MP4' ? '1-6 of 6, 0.03-0.15' : '1-7 of 7, 0.03-0.15'), inside);
        const none = await kept(10, 5, 6);
        t(`${label}: none in it, none kept or told`, none === 'undefined-undefined of 0, none', none);
        // Over an edge by half a microsecond is rounding.
        const touching = await kept(8, 0.1 + 2 * step - 5e-7, 0.1 + 5 * step + 5e-7, 0.1);
        t(`${label}: a frame that only touches it is not kept`, touching === `2-4 of 3, ${+(0.1 + 2 * step).toFixed(6)}-${+(0.1 + 5 * step).toFixed(6)}`, touching);
      }
    }
    {
      // A file with 2112 samples of lead-in, 0.4 s long. The player takes audio that ends over
      // 10 ms before the video's end, or does not hold the time it plays, for not all there.
      const { env, a, append, sink } = await open(AUDIO_MP4);
      a.appendWindowStart = 0;
      a.appendWindowEnd = 0.4;
      a.timestampOffset = -2112 / MP4_TIMESCALE;
      await append(kinds[0].init, kinds[0].media(22));
      const frames = sink.pushed.map((f) => Math.round((f.pts - a.timestampOffset) / MP4));
      t('window: a video without its lead-in and tail is told as buffered from 0 to its very end', told(a) === '0-0.4' &&
        frames[0] === 2 && frames[frames.length - 1] === 19, `${told(a)}, frames ${frames[0]} to ${frames[frames.length - 1]}`);
      // The next video in the same MediaSource, from 0.4 s on.
      const first = sink.pushed.length;
      a.appendWindowEnd = 0.8;
      a.appendWindowStart = 0.4;
      a.timestampOffset = 0.4 - 2112 / MP4_TIMESCALE;
      await append(kinds[0].media(22));
      const second = sink.pushed.slice(first);
      t('window: two videos in one MediaSource, each in its own time', told(a) === '0-0.8' && second.length === frames.length &&
        sink.pushed.slice(0, first).every((f) => f.pts < 0.4) && second.every((f) => f.pts + f.duration > 0.4) && env.errors.length === 0,
      `${told(a)}, ${first} and ${second.length} frames`);
      env.hook.uninstall();
    }
  }

  // ---- The <video> in content time, and let go for the next video ----
  {
    const env = await setup(() => 1.5);
    const { ms, el } = env.open();
    ms.addSourceBuffer(VIDEO_MP4);
    el._ct = 20;
    el._dur = 100;
    t('element: currentTime, duration, buffered and seekable in content time',
      el.currentTime === 30 && el.duration === 150 && el.buffered.end(0) === 30 && el.seekable.end(0) === 45);
    el.currentTime = 60;
    t('element: a seek in content time', el._ct === 40);
    el.playbackRate = 2;
    t('element: playbackRate says the speed and passes a request on', el.playbackRate === 1.5 && env.rates.join() === '2');
    el._dur = NaN;
    t('element: an unknown duration stays NaN', Number.isNaN(el.duration));
    // The same session attached again (src set again): no second shim on top.
    const sameUrl = el.src;
    el.src = sameUrl;
    el._ct = 20;
    t('element: attached once however often its src is set', el.currentTime === 30, el.currentTime);
    // Another video at 2x on the same element: its own shim, not one on top of the other.
    const ms2 = new env.win.MediaSource();
    el.src = env.win.URL.createObjectURL(ms2);
    t('element: a new src lets the old shim go', el.currentTime === 20, el.currentTime);
    env.hook.uninstall();
    const env2 = await setup(() => 2);
    const { ms: ms3, el: el3 } = env2.open();
    ms3.addSourceBuffer(VIDEO_MP4);
    const ms4 = new env2.win.MediaSource();
    el3.src = env2.win.URL.createObjectURL(ms4);
    ms4.addSourceBuffer(VIDEO_MP4);
    el3._ct = 10;
    t('element: the next MediaSource\'s shim replaces the old one (x2, not x4)', el3.currentTime === 20, el3.currentTime);
    env2.hook.uninstall();
  }

  // ---- The next video's MediaSource ready before its src is set ----
  {
    let speed = 1.5;
    const env = await setup(() => speed);
    const { ms, el } = env.open();
    ms.addSourceBuffer(VIDEO_MP4);
    speed = 2;
    const ms2 = new env.win.MediaSource();
    const url2 = env.win.URL.createObjectURL(ms2);
    ms2.addSourceBuffer(VIDEO_MP4);
    el.src = url2;
    el._ct = 10;
    t('element: a src whose MediaSource is already at 2x gets the 2x shim, the 1.5x one gone', el.currentTime === 20,
      el.currentTime);
    env.hook.uninstall();
  }

  // ---- revokeObjectURL and uninstall ----
  {
    const env = await setup(() => 1.5);
    const ms = new env.win.MediaSource();
    const el = new env.win.HTMLVideoElement();
    const url = env.win.URL.createObjectURL(ms);
    env.win.URL.revokeObjectURL(url);
    el.src = url;
    ms.addSourceBuffer(VIDEO_MP4);
    el._ct = 20;
    t('a revoked URL is forgotten: its element is not shimmed', el.currentTime === 20);
    const proto = env.win.MediaSource.prototype.addSourceBuffer;
    env.hook.uninstall();
    t('uninstall: the originals are back', env.win.MediaSource.prototype.addSourceBuffer !== proto &&
      Object.getOwnPropertyDescriptor(env.win.HTMLMediaElement.prototype, 'src').get.toString().includes('this[field]'));
  }
});
