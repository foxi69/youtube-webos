/**
 * A stand-in for a browser's MediaSource, SourceBuffer and <video> that reads the media it is
 * given: `buffered` is in the times of the init and the fragments appended, so a rewritten clock
 * shows. Updates run one at a time when the test says so (settle), an append during an update is
 * refused, and an abort's events come late.
 *
 * const tv = createTv({ oldDuration }); tv.win has the classes; await tv.settle() lets all updates
 * run their course.
 *
 * play(tv, video, audio) is a small player on it, for two of the FORMATS.
 *
 * oldDuration: up to Chromium 132 a shorter duration has every SourceBuffer remove what is after
 * it; newer ones refuse it while a frame starts there, and keep the end of the last one.
 * silentClose: a SourceBuffer whose <video> took another source tells nothing more; otherwise the
 * end of its last update still comes.
 */
const {
  box, mp4Init, mp4Fragment, audioSampleEntry, esds, webmInit, cluster
} = require('./speed-fixtures.cjs');

const invalidState = (what) => Object.assign(new Error(`InvalidStateError: ${what}`), { name: 'InvalidStateError' });
const flush = () => new Promise((r) => setImmediate(r));
const timeRanges = (list) => ({ length: list.length, start: (i) => list[i][0], end: (i) => list[i][1] });

// --- Reading what is appended --------------------------------------------

const u32At = (b, p) => b[p] * 0x1000000 + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3];

function boxesOf(b, from, to) {
  const out = [];
  for (let p = from; p + 8 <= to;) {
    const size = u32At(b, p);
    out.push({ type: String.fromCharCode(...b.slice(p + 4, p + 8)), at: p + 8, end: p + size });
    p += size;
  }
  return out;
}

function findBox(b, from, to, names) {
  const [name, ...rest] = names;
  const found = boxesOf(b, from, to).find((x) => x.type === name);
  return !found || !rest.length ? found : findBox(b, found.at, found.end, rest);
}

/** The clock of an MP4 init, and the times of each fragment in seconds: start, end, a frame. */
function readMp4(b, clock) {
  const times = [];
  for (const top of boxesOf(b, 0, b.length)) {
    if (top.type === 'moov') {
      const mdhd = findBox(b, top.at, top.end, ['trak', 'mdia', 'mdhd']);
      clock = u32At(b, mdhd.at + 12);
    } else if (top.type === 'moof') {
      const tfhd = findBox(b, top.at, top.end, ['traf', 'tfhd']);
      const tfdt = findBox(b, top.at, top.end, ['traf', 'tfdt']);
      const trun = findBox(b, top.at, top.end, ['traf', 'trun']);
      const start = u32At(b, tfdt.at + 4) * 0x100000000 + u32At(b, tfdt.at + 8);
      const count = u32At(b, trun.at + 4);
      // A duration for each sample, or the one in tfhd.
      const each = (b[trun.at + 2] & 1) ? u32At(b, trun.at + 12) : u32At(b, tfhd.at + 8);
      times.push([start / clock, (start + count * each) / clock, each / clock]);
    }
  }
  return { clock, times };
}

function elementsOf(b, from, to) {
  const out = [];
  for (let p = from; p < to;) {
    const idSize = b[p] >= 0x80 ? 1 : b[p] >= 0x40 ? 2 : b[p] >= 0x20 ? 3 : 4;
    let id = 0;
    for (let i = 0; i < idSize; i++) id = id * 256 + b[p + i];
    let q = p + idSize;
    let size = 1;
    while (!(b[q] & (0x80 >> (size - 1)))) size++;
    let value = b[q] & (0xff >> size);
    for (let i = 1; i < size; i++) value = value * 256 + b[q + i];
    q += size;
    out.push({ id, at: q, end: Math.min(q + value, to) });
    p = q + value;
  }
  return out;
}

const number = (b, e) => b.slice(e.at, e.end).reduce((v, x) => v * 256 + x, 0);

/** The clock of a WebM init (nanoseconds in a tick), and the times of each cluster's blocks of `track`. */
function readWebm(b, clock, track) {
  const times = [];
  const read = (from, to) => {
    for (const e of elementsOf(b, from, to)) {
      if (e.id === 0x18538067) read(e.at, e.end);
      if (e.id === 0x1549a966) clock = number(b, elementsOf(b, e.at, e.end).find((x) => x.id === 0x2ad7b1));
      if (e.id !== 0x1f43b675) continue;
      const inside = elementsOf(b, e.at, e.end);
      const base = number(b, inside.find((x) => x.id === 0xe7));
      const at = inside.filter((x) => x.id === 0xa3 && b[x.at] === (0x80 | track)).map((x) => base + (b[x.at + 1] << 8) + b[x.at + 2]);
      const last = at[at.length - 1];
      const each = at.length > 1 ? last - at[at.length - 2] : 0;
      times.push([at[0] * clock / 1e9, (last + each) * clock / 1e9, each * clock / 1e9]);
    }
  };
  read(0, b.length);
  return { clock, times };
}

const NEAR = 0.002;
function add(ranges, [start, end]) {
  const out = [];
  for (const r of ranges.concat([[start, end]]).sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + NEAR) last[1] = Math.max(last[1], r[1]);
    else out.push(r.slice());
  }
  return out;
}

function cut(ranges, start, end) {
  return ranges.flatMap(([a, b]) => [[a, Math.min(b, start)], [Math.max(a, end), b]]).filter(([a, b]) => b > a);
}

const both = (a, b) => a.flatMap(([s, e]) => b.map(([s2, e2]) => [Math.max(s, s2), Math.min(e, e2)])).filter(([s, e]) => e > s);

function createTv({ oldDuration = false, silentClose = false, EventTarget = globalThis.EventTarget, Event = globalThis.Event } = {}) {
  const tasks = [];
  const later = (task) => tasks.push(task);
  const tv = {
    /** Lets updates and events run their course; `count` of them, or all. */
    async settle(count = Infinity) {
      await flush();
      while (count-- > 0 && tasks.length) {
        tasks.shift()();
        await flush();
      }
    },
    waiting: () => tasks.length
  };

  class SourceBuffer extends EventTarget {
    constructor(ms, mime) {
      super();
      this.ms = ms;
      this.mime = mime;
      this.appends = [];
      this.removes = [];
      this.types = [];
      this.aborts = 0;
      this.refuse = false; // the next append ends in an error
      this._held = [];
      this._frame = 0; // the length of the frame that came last
      this._clock = null;
      this._offset = 0;
      this._start = 0;
      this._end = Infinity;
      this._run = null;
      // The end of what came last, until an abort, and of all since the last jump between two pieces.
      this._last = null;
      this._group = 0;
    }

    _free() {
      if (this.ms._sbs.indexOf(this) === -1) throw invalidState('removed');
      if (this._run) throw invalidState('still updating');
    }

    _update(kind, work) {
      const run = { kind };
      this._run = run;
      later(() => { if (this._run === run) this.dispatchEvent(new Event('updatestart')); });
      later(() => {
        if (this._run !== run) return;
        const failed = work();
        this._run = null;
        this.dispatchEvent(new Event(failed ? 'error' : 'update'));
        this.dispatchEvent(new Event('updateend'));
      });
    }

    _reopen() {
      if (this.ms._state === 'ended') this.ms._state = 'open';
    }

    appendBuffer(data) {
      this._free();
      this._reopen();
      const u8 = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)) : new Uint8Array(data.slice(0));
      this.appends.push(u8);
      this._update('append', () => {
        if (this.refuse) return true;
        // The rest of a piece, or half an init: nothing to see in it.
        const isMp4 = this.mime.includes('mp4');
        const known = isMp4 ? ['ftyp', 'moov', 'moof'].includes(String.fromCharCode(...u8.slice(4, 8))) : u8[0] === 0x1a || u8[0] === 0x1f;
        if (!known) return false;
        const { clock, times } = isMp4 ? readMp4(u8, this._clock) : readWebm(u8, this._clock, this.mime.startsWith('audio') ? 1 : 2);
        this._clock = clock;
        for (const [a, b, frame] of times) {
          const start = Math.max(a + this._offset, this._start);
          const end = Math.min(b + this._offset, this._end);
          if (end <= start) continue;
          this._held = add(this._held, [start, end]);
          this._frame = frame;
          // Each piece makes the video at least as long as all that came before it was, removed or not.
          if (this._last !== null && Math.abs(start - this._last) > 1) this._group = start;
          this._last = end;
          this._group = Math.max(this._group, end);
          this.ms._dur = Math.max(this.ms._dur, this._group);
        }
        return false;
      });
    }

    remove(start, end) {
      this._free();
      this._reopen();
      this.removes.push([start, end]);
      this._update('remove', () => {
        this._held = cut(this._held, start, end);
        return false;
      });
    }

    abort() {
      if (this.ms._sbs.indexOf(this) === -1 || this.ms._state !== 'open') throw invalidState('not open');
      if (this._run && this._run.kind === 'remove') throw invalidState('a removal runs');
      this.aborts++;
      if (this._run) {
        this._run = null;
        later(() => { this.dispatchEvent(new Event('abort')); this.dispatchEvent(new Event('updateend')); });
      }
      this._start = 0;
      this._end = Infinity;
      this._last = null;
    }

    changeType(type) {
      this._free();
      this.mime = type;
      this.types.push(type);
    }

    get updating() { return !!this._run; }
    get buffered() {
      if (this.ms._sbs.indexOf(this) === -1) throw invalidState('removed');
      return timeRanges(this._held);
    }
    get timestampOffset() { return this._offset; }
    set timestampOffset(v) { this._free(); this._offset = v; }
    get appendWindowStart() { return this._start; }
    set appendWindowStart(v) { this._free(); this._start = v; }
    get appendWindowEnd() { return this._end; }
    set appendWindowEnd(v) { this._free(); this._end = v; }
  }

  class MediaSource extends EventTarget {
    constructor() {
      super();
      this._sbs = [];
      this._dur = NaN;
      this._state = 'closed';
      this.durations = [];
      this.ends = 0;
    }
    get readyState() { return this._state; }
    get sourceBuffers() {
      const list = { length: this._sbs.length, item: (i) => this._sbs[i] };
      this._sbs.forEach((sb, i) => { list[i] = sb; });
      return list;
    }
    addSourceBuffer(mime) {
      const sb = new SourceBuffer(this, mime);
      this._sbs.push(sb);
      return sb;
    }
    get duration() { return this._dur; }
    set duration(v) {
      if (this._state !== 'open' || this._sbs.some((sb) => sb._run)) throw invalidState('duration');
      if (v === this._dur) return;
      const before = this._dur;
      const heldTo = (frames) => Math.max(0, ...this._sbs.flatMap((sb) => sb._held.map((r) => r[1] - frames * sb._frame)));
      if (!oldDuration) {
        if (v < heldTo(1) - 1e-6) throw invalidState('a frame starts after it');
        v = Math.max(v, heldTo(0));
      }
      this._dur = v;
      this.durations.push(v);
      // The video is not left past its end.
      if (this._el && this._el._time > v) this._el._time = v;
      // The first SourceBuffer is not the first one done.
      if (oldDuration && v < before) for (const sb of this._sbs.slice().reverse()) SourceBuffer.prototype.remove.call(sb, v, before);
    }
    endOfStream() {
      if (this._state !== 'open' || this._sbs.some((sb) => sb._run)) throw invalidState('endOfStream');
      this._state = 'ended';
      this.ends++;
      this._dur = Math.max(0, ...this._sbs.flatMap((sb) => sb._held.map((r) => r[1])));
    }
    /** The <video> took another source. */
    close() {
      if (this._state === 'closed') return;
      this._state = 'closed';
      if (silentClose) for (const sb of this._sbs) sb._run = null;
      this._sbs = [];
      later(() => this.dispatchEvent(new Event('sourceclose')));
    }
  }

  const urls = new Map();
  let n = 0;
  const URL = {
    createObjectURL: (ms) => { urls.set(`blob:${++n}`, ms); return `blob:${n}`; },
    revokeObjectURL: () => { }
  };

  class HTMLMediaElement extends EventTarget {
    constructor() {
      super();
      this._src = '';
      this._time = 0;
      this._rate = 1;
      this.jumps = [];
      this.paused = false;
      this.error = null;
      this.readyState = 4;
    }
    get _ms() { return urls.get(this._src); }
    get src() { return this._src; }
    set src(v) {
      if (this._ms) this._ms.close();
      this._src = v;
      this._time = 0;
      if (this._ms) Object.assign(this._ms, { _state: 'open', _el: this });
    }
    get currentTime() { return this._time; }
    set currentTime(v) { this._time = v; this.jumps.push(v); }
    get ended() { return !!this._ms && this._time >= this._ms._dur; }
    get playbackRate() { return this._rate; }
    set playbackRate(v) { this._rate = v; }
    get duration() { return this._ms ? this._ms._dur : NaN; }
    get buffered() { return timeRanges(this._ms ? this._ms._sbs.map((sb) => sb._held).reduce(both, [[0, Infinity]]) : []); }
    get seekable() { return timeRanges([[0, this.duration]]); }
  }
  class HTMLVideoElement extends HTMLMediaElement { }

  tv.win = { MediaSource, SourceBuffer, HTMLMediaElement, HTMLVideoElement, URL, EventTarget, Event };
  return tv;
}

// --- What plays on it ------------------------------------------------------

const LENGTH = 60;
const AAC_RATE = 44100;
const aacEntry = (channels, asc) => audioSampleEntry('mp4a', channels, AAC_RATE, esds(asc));
// AudioSpecificConfig at 44.1 kHz: AAC LC mono and stereo, stereo with 960 samples in a frame, HE-AAC, a rate of its own.
const ASC = { mono: [0x12, 0x08], stereo: [0x12, 0x10], short: [0x12, 0x14], he: [0x2a, 0x10], ownRate: [0x17, 0x80, 0x56, 0x22, 0x10] };

const FREE_BOX = [0, 0, 0, 9, 0x66, 0x72, 0x65, 0x65, 0];
const VOID = [0xec, 0x81, 0];

// The formats YouTube sends: `piece(i)` is the i-th piece of `seconds`.
const FORMATS = {
  avc: {
    kind: 'video', mime: 'video/mp4; codecs="avc1.640028"', seconds: 5, rest: FREE_BOX,
    init: () => mp4Init({ entry: box('avc1', new Array(78).fill(0)), timescale: 1024 }),
    piece: (i) => Uint8Array.from(mp4Fragment([[1], [2], [3], [4], [5]], i * 5 * 1024, i))
  },
  av1: {
    kind: 'video', mime: 'video/mp4; codecs="av01.0.08M.08"', seconds: 5, rest: FREE_BOX,
    init: () => mp4Init({ entry: box('av01', new Array(78).fill(0)), timescale: 1024 }),
    piece: (i) => FORMATS.avc.piece(i)
  },
  vp9: {
    kind: 'video', mime: 'video/webm; codecs="vp9"', seconds: 5, rest: VOID,
    init: () => webmInit(),
    piece: (i) => Uint8Array.from(cluster(i * 5000, [0, 1, 2, 3, 4].map((s) => ({ rel: s * 1000, data: [s] })), { track: 2 }))
  },
  opus: {
    kind: 'audio', mime: 'audio/webm; codecs="opus"', seconds: 10, rest: VOID,
    init: () => webmInit(),
    piece: (i) => Uint8Array.from(cluster(i * 10000, Array.from({ length: 500 }, (_, f) => ({ rel: f * 20, data: [f & 255] }))))
  },
  aac: {
    kind: 'audio', mime: 'audio/mp4; codecs="mp4a.40.2"', seconds: 430 * 1024 / AAC_RATE, rest: FREE_BOX,
    init: () => mp4Init({ entry: aacEntry(2, ASC.stereo) }),
    piece: (i) => Uint8Array.from(mp4Fragment(Array.from({ length: 430 }, (_, f) => [f & 255]), i * 430 * 1024, i))
  }
};

const round = (v) => Math.round(v * 1000) / 1000;

/**
 * A player that loads as YouTube's does: a piece at a time, in two parts, the next once the
 * SourceBuffer is done with the one before. A jump into the piece it sent last loads nothing.
 */
function play(tv, videoFormat, audioFormat, el = new tv.win.HTMLVideoElement()) {
  const { win } = tv;
  const ms = new win.MediaSource();
  el.src = win.URL.createObjectURL(ms);
  const heard = [];
  const track = (format) => {
    const sb = ms.addSourceBuffer(format.mime);
    const tr = { sb, format, parts: [], next: 0, last: null };
    tr.feed = () => {
      if (ms.readyState === 'closed' || sb.updating || !tr.parts.length) return;
      const part = tr.parts.shift();
      if (part.index !== undefined) tr.last = part.index;
      sb.appendBuffer(part.data);
    };
    tr.load = (count) => {
      for (let i = 0; i < count && tr.next * tr.format.seconds < LENGTH; i++, tr.next++) {
        const data = tr.format.piece(tr.next);
        // The first part is a whole piece of its own; what follows is not (nothing to play).
        tr.parts.push({ data, index: tr.next }, { data: Uint8Array.from(tr.format.rest) });
      }
      tr.feed();
    };
    for (const type of ['updatestart', 'update', 'updateend', 'abort', 'error']) {
      sb.addEventListener(type, () => heard.push(`${format.kind} ${type}${type === 'updateend' && sb.updating ? ' too soon' : ''}`));
    }
    sb.addEventListener('updateend', tr.feed);
    return tr;
  };
  const yt = { ms, el, heard, video: track(videoFormat), audio: track(audioFormat), seeks: [] };
  // The SourceBuffers themselves, whatever the hook shows of them.
  yt.tvVideo = ms._sbs[0];
  yt.tvAudio = ms._sbs[1];
  const tracks = [yt.video, yt.audio];
  yt.start = async () => {
    ms.duration = LENGTH;
    for (const tr of tracks) tr.parts.push({ data: tr.format.init() });
    for (const tr of tracks) tr.load(tr.format.kind === 'video' ? 4 : 2);
    await tv.settle();
  };
  yt.seek = (time) => {
    yt.seeks.push(round(time));
    for (const tr of tracks) {
      const at = Math.floor(time / tr.format.seconds);
      if (tr.last === at) continue;
      tr.parts = [];
      tr.next = at;
      tr.last = null;
    }
    el.currentTime = time;
  };
  yt.load = async () => {
    for (const tr of tracks) tr.load(2);
    await tv.settle();
  };
  return yt;
}

module.exports = { createTv, flush, play, round, FORMATS, LENGTH, AAC_RATE, aacEntry, ASC };
