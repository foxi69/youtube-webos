/**
 * The SourceBuffer memory cap (src/hooks/buffer-limit.js), on a fake
 * MediaSource, SourceBuffer and <video>, alone and under the playback speed's
 * MediaSource hook (src/speed/mse-hook.js) as on webOS 4-6.
 *
 * Played media more than 30 s behind is removed every 5 s, and an append
 * that lands while that remove runs waits for it (a real SourceBuffer would
 * throw InvalidStateError, and playback would stall). With the speed hook,
 * that wait must also cover the first video, and a stand-in audio
 * SourceBuffer added first must not keep the real ones unguarded.
 *
 * An update ends in two steps: `updating` is false first, updateend comes
 * later. A round that falls between the two leaves the buffer alone while
 * calls of the player's still wait there.
 *
 * While the video seeks nothing is removed, for 30 s at most. The time is the
 * test's own (`clock`), and the rounds are run by hand. Nor while only a part of
 * a segment is in (`partial`), as the player sends some in pieces: a browser says
 * so by refusing a new timestampOffset then, as this one does.
 *
 * Usage: node bench/buffer-limit-test.cjs
 */
const path = require('path');
const { pathToFileURL } = require('url');
const { createReporter } = require('./harness.cjs');

// mse-hook.js imports '../custom-event-target' (a .ts file) without its extension.
require('./ts-resolve.cjs');

const LIMIT = pathToFileURL(path.resolve(__dirname, '../src/hooks/buffer-limit.js')).href;
const MSE = pathToFileURL(path.resolve(__dirname, '../src/speed/mse-hook.js')).href;

const { t, run } = createReporter();

let clock = 1000;
Object.defineProperty(performance, 'now', { configurable: true, value: () => clock });

const ranges = (list) => ({ length: list.length, start: (i) => list[i][0], end: (i) => list[i][1] });

/**
 * Fake MSE in the globals buffer-limit.js reads. A SourceBuffer is updating
 * from remove() until finish() is called, and throws on an append meanwhile,
 * as a real one does.
 */
function installGlobals() {
  class SourceBuffer extends EventTarget {
    constructor(mime) {
      super();
      this.mime = mime;
      this.updating = false;
      this._buf = [[0, 120]];
      this.appended = [];
      this.removed = [];
    }
    get buffered() { return ranges(this._buf); }
    appendBuffer(data) {
      if (this.updating) {
        const e = new Error('InvalidStateError');
        e.name = 'InvalidStateError';
        throw e;
      }
      this.appended.push(data);
      // A real append runs until its updateend; off by default here.
      if (this.appendUpdates) this.updating = true;
    }
    /** What a real one does to its source, if that has ended, at a remove() and at a new timestampOffset. */
    _reopen() {
      if (this._source && this._source.readyState === 'ended') this._source.readyState = 'open';
    }
    remove(start, end) {
      if (!(end > start)) throw new TypeError('The end value provided must be greater than the start value provided.');
      this._reopen();
      this.removed.push([start, end]);
      this.updating = true;
      this._removing = true;
    }
    // As a real one: ends a running append or remove at once, its updateend comes later (announce()). A closed source refuses it.
    abort() {
      if (this._source && this._source.readyState === 'closed') throw Object.assign(new Error('InvalidStateError'), { name: 'InvalidStateError' });
      this.aborts = (this.aborts || 0) + 1;
      if (this.updating) this.settle();
    }
    // As in a browser: a listener added while an event is dispatched does not
    // hear that event (Node's EventTarget calls it).
    addEventListener(type, fn, options) {
      if (this._dispatching) this._late.push([type, fn, options]);
      else super.addEventListener(type, fn, options);
    }
    removeEventListener(type, fn, options) {
      if (this._late) this._late = this._late.filter((l) => !(l[0] === type && l[1] === fn));
      super.removeEventListener(type, fn, options);
    }
    finish() {
      this.settle();
      this.announce();
    }
    // The two halves of finish(), as a browser does them: `updating` is false
    // first, and updateend comes in a task of its own. A timer can run between.
    settle() {
      this.updating = false;
      this._removing = false;
    }
    announce() {
      this._dispatching = true;
      this._late = [];
      this.dispatchEvent(new Event('updateend'));
      this._dispatching = false;
      const late = this._late;
      this._late = null;
      for (const l of late) super.addEventListener(l[0], l[1], l[2]);
    }
  }
  for (const prop of ['timestampOffset', 'appendWindowStart', 'appendWindowEnd']) {
    Object.defineProperty(SourceBuffer.prototype, prop, {
      configurable: true,
      get() { return this['_' + prop] || 0; },
      // As a real one: not while the buffer is updating.
      set(v) {
        if (this.updating || (prop === 'timestampOffset' && this.partial)) {
          throw Object.assign(new Error('InvalidStateError'), { name: 'InvalidStateError' });
        }
        // The append window's start stays under its end, as in a browser.
        if (prop === 'appendWindowStart' && v >= (this._appendWindowEnd || Infinity)) throw new TypeError('appendWindowStart');
        // An ended source is open again after this one, as in a browser.
        if (prop === 'timestampOffset') this._reopen();
        // In 'sequence' mode it says where the next segment goes, as in a browser.
        if (prop === 'timestampOffset' && this.mode === 'sequence') this._groupStart = v;
        this['_' + prop] = v;
      }
    });
  }
  class MediaSource extends EventTarget {
    constructor() { super(); this.readyState = 'open'; this._sbs = []; this._duration = 0; }
    get duration() { return this._duration; }
    set duration(v) {
      if (this._sbs.some((b) => b.updating)) throw Object.assign(new Error('InvalidStateError'), { name: 'InvalidStateError' });
      this._duration = v;
    }
    addSourceBuffer(mime) {
      const sb = new SourceBuffer(mime);
      sb._source = this;
      this._sbs.push(sb);
      return sb;
    }
    get sourceBuffers() {
      const list = { length: this._sbs.length, item: (i) => this._sbs[i] };
      this._sbs.forEach((sb, i) => { list[i] = sb; });
      return list;
    }
  }
  let n = 0;
  const videos = [];
  let tick = null;
  Object.assign(globalThis, {
    MediaSource,
    window: globalThis,
    document: { getElementsByTagName: (tag) => (tag === 'video' ? videos : []) },
    setInterval: (fn) => { tick = fn; return 1; }
  });
  globalThis.URL = { createObjectURL: () => `blob:${++n}`, revokeObjectURL: () => { } };
  const video = (ct, src = '') => {
    const v = { currentTime: ct, currentSrc: src, srcObject: null, seeking: false };
    videos.push(v);
    return v;
  };
  // The next round, `ms` after the last one.
  const round = (ms = 5000) => { clock += ms; tick(); };
  return { SourceBuffer, MediaSource, videos, video, tick: () => tick(), round };
}

let fresh = 0;
/** A new instance of buffer-limit.js (its state is per module). */
const loadLimit = () => import(`${LIMIT}?${++fresh}`);

run(async () => {
  // ---- Trimming ----
  {
    const g = installGlobals();
    const { initBufferLimit } = await loadLimit();
    initBufferLimit();
    const ms = new globalThis.MediaSource();
    const url = URL.createObjectURL(ms);
    g.video(100, url);
    const sb = ms.addSourceBuffer('video/mp4');
    g.tick();
    t('trim: what is over 30 s behind the playhead is removed', sb.removed.length === 1 &&
      sb.removed[0][0] === 0 && sb.removed[0][1] === 70, JSON.stringify(sb.removed));
    g.tick();
    t('trim: not while the remove still runs', sb.removed.length === 1);

    // An append while the remove runs waits for it, then goes in once.
    let threw = null;
    try { sb.appendBuffer('a1'); } catch (e) { threw = e.name; }
    t('trim: an append during the remove waits instead of throwing', threw === null && sb.appended.length === 0, threw);
    sb.finish();
    t('trim: then it is appended, once', sb.appended.join() === 'a1');
    sb.finish();
    t('trim: and only once', sb.appended.join() === 'a1');
    sb.appendBuffer('a2');
    t('trim: later appends go straight in', sb.appended.join() === 'a1,a2');

    sb._buf = [[65, 120]];
    g.tick();
    t('trim: no remove for less than 10 s', sb.removed.length === 1);
    g.videos[0].currentTime = 20;
    sb._buf = [[0, 60]];
    g.tick();
    t('trim: nothing in the first 30 s of a video', sb.removed.length === 1);

    // Two videos: the MediaSource's own <video> decides, not the other one.
    g.videos[0].currentTime = 200;
    g.videos.unshift({ currentTime: 50, currentSrc: 'blob:other', srcObject: null });
    sb._buf = [[0, 220]];
    g.tick();
    t('trim: the MediaSource\'s own <video> by its object URL', sb.removed.length === 2 && sb.removed[1][1] === 170,
      JSON.stringify(sb.removed));
    sb.finish();

    ms.readyState = 'closed';
    const stats = globalThis.__foxtendedBufferStats();
    g.tick();
    t('trim: a closed globalThis.MediaSource is let go', globalThis.__foxtendedBufferStats().buffers.length === 0 && stats.buffers.length === 1 &&
      stats.appendPatched === true, JSON.stringify(stats));
  }

  // ---- No trim while the video seeks, for 30 s at most ----
  {
    const g = installGlobals();
    const { initBufferLimit } = await loadLimit();
    initBufferLimit();
    const ms = new globalThis.MediaSource();
    const v = g.video(100, URL.createObjectURL(ms));
    const sb = ms.addSourceBuffer('video/mp4');
    const stat = () => globalThis.__foxtendedBufferStats().buffers[0];
    const removes = () => JSON.stringify(sb.removed);

    v.seeking = true;
    g.round();
    g.round();
    t('seek: nothing is removed while the video seeks', sb.removed.length === 0, removes());
    t('seek: the stats show the seek and the trims left out', stat().seeking === true && stat().skippedTrims === 2, JSON.stringify(stat()));
    v.seeking = false;
    g.round();
    t('seek: the round after its end trims again, as far as ever', removes() === '[[0,70]]', removes());
    t('seek: the stats show its end, the count stays', stat().seeking === false && stat().skippedTrims === 2, JSON.stringify(stat()));
    sb.finish();

    // A seek with nothing to trim: no trim was left out.
    sb._buf = [[65, 120]];
    v.seeking = true;
    g.round();
    t('seek: a round with nothing to trim is not counted as left out', stat().skippedTrims === 2 && sb.removed.length === 1, JSON.stringify(stat()));
    v.seeking = false;
    g.round();

    // A seek that never ends: held in the rounds at 0 to 25 s, trimmed at 30 s.
    sb._buf = [[0, 120]];
    v.seeking = true;
    for (let i = 0; i < 6; i++) g.round();
    t('seek: 25 s after it was first seen still nothing is removed', sb.removed.length === 1 && stat().skippedTrims === 8,
      `${removes()} ${stat().skippedTrims}`);
    g.round();
    t('seek: after 30 s the trim runs although the video still seeks', sb.removed.length === 2 && sb.removed[1].join() === '0,70' &&
      stat().seeking === true && stat().skippedTrims === 8, removes());
    sb.finish();
    g.round();
    t('seek: ...and in the rounds after that too', sb.removed.length === 3, removes());
    sb.finish();

    // The next seek has 30 s of its own, also when the end of the last one was
    // seen only in a round that trims nothing (the start of the video, or an
    // ended stream).
    v.seeking = false;
    v.currentTime = 10;
    g.round();
    v.currentTime = 100;
    v.seeking = true;
    g.round();
    t('seek: the next seek is waited for again', sb.removed.length === 3, removes());
    for (let i = 0; i < 6; i++) g.round();
    t('seek: ...for 30 s again', sb.removed.length === 4, removes());
    sb.finish();
    v.seeking = false;
    ms.readyState = 'ended';
    g.round();
    ms.readyState = 'open';
    v.seeking = true;
    g.round();
    t('seek: ...also when the last one ended while the stream was ended', sb.removed.length === 4, removes());

    // Timers are not exact: the round at 30 s can be a few ms early.
    for (let i = 0; i < 5; i++) g.round();
    const before = sb.removed.length;
    g.round(4990);
    t('seek: a round just short of 30 s does not wait for the one at 35 s', before === 4 && sb.removed.length === 5, `${before} ${removes()}`);
    sb.finish();
    ms.readyState = 'closed';
  }

  // ---- No trim while only a part of a segment is in ----
  // On Chromium 38 (webOS 3) the rest of that segment was lost, up to its next
  // keyframe, and the picture stood at the hole (seen in Chromium 38 itself; 53 and
  // newer keep it).
  {
    const g = installGlobals();
    const { initBufferLimit } = await loadLimit();
    initBufferLimit();
    const ms = new globalThis.MediaSource();
    const video = g.video(100, URL.createObjectURL(ms));
    const sb = ms.addSourceBuffer('video/webm');
    // The player: at the end of each update it sends its next piece, if it has one.
    const next = [];
    sb.addEventListener('updateend', () => { if (next.length) sb.appendBuffer(next.shift()); });
    sb.appendUpdates = true;
    sb.timestampOffset = 7;
    sb.appendBuffer('a1');
    sb.finish();
    t('segment: a whole one is in: nothing is trimmed between the rounds', sb.removed.length === 0);
    sb.appendBuffer('b1');
    sb.partial = true;
    sb.finish();
    g.round();
    t('segment: half in, the round trims nothing', sb.removed.length === 0 && !sb.updating && sb.timestampOffset === 7,
      JSON.stringify(sb.removed));
    sb.appendBuffer('b2');
    sb.finish();
    t('segment: nor does the end of a piece from its middle', sb.removed.length === 0);
    next.push('c1');
    sb.appendBuffer('b3');
    sb.settle();
    sb.partial = false;
    sb.announce();
    t('segment: its last piece in, the trim runs at once, before the player\'s next piece', sb.removed.length === 1 &&
      sb.removed[0].join() === '0,70' && sb.appended.join() === 'a1,b1,b2,b3', `${JSON.stringify(sb.removed)} ${sb.appended}`);
    sb._buf = [[70, 140]];
    sb.finish();
    t('segment: and that piece goes in after it', sb.appended.join() === 'a1,b1,b2,b3,c1' && sb.updating, String(sb.appended));
    sb.finish();
    t('segment: the stats count the wait', globalThis.__foxtendedBufferStats().buffers[0].segmentWaits === 1);

    // A segment that never ends (a live stream's cluster of unknown length) waits
    // for 30 s from its own first round, not from an earlier wait's (rounds come a
    // few ms early).
    sb._buf = [[0, 140]];
    sb.partial = true;
    const at = [];
    for (let i = 0; i <= 7 && sb.removed.length < 2; i++) {
      g.round(4999);
      at.push(sb.removed.length);
    }
    t('segment: one that never ends is waited for, for 30 s', at.join() === '1,1,1,1,1,1,2', at.join());
    sb.finish();

    // The end of the segment comes while the video seeks: the seek is waited for too.
    sb._buf = [[0, 140]];
    g.round();
    t('segment: waited for anew after that', sb.removed.length === 2);
    video.seeking = true;
    sb.appendBuffer('d2');
    sb.settle();
    sb.partial = false;
    sb.announce();
    t('segment: its end during a seek trims nothing', sb.removed.length === 2);
    video.seeking = false;
    g.round();
    t('segment: the round after the seek does', sb.removed.length === 3 && sb.removed[2].join() === '0,70', JSON.stringify(sb.removed));
    sb.finish();

    // The player removes what was to be trimmed, and the wait is over with it.
    sb._buf = [[0, 140]];
    sb.partial = true;
    g.round();
    sb._buf = [[95, 140]];
    g.round();
    sb._buf = [[0, 140]];
    clock += 60000;
    g.round();
    t('segment: a wait with nothing left to trim ends; a later one is counted from its own start', sb.removed.length === 3,
      JSON.stringify(sb.removed));
    sb.partial = false;

    // The player ends the stream between the end of its last piece and that
    // piece's updateend: the source stays ended, as a trim or the look at the
    // segment would open it again.
    sb.partial = true;
    g.round();
    sb.appendBuffer('e2');
    sb.settle();
    sb.partial = false;
    ms.readyState = 'ended';
    sb.announce();
    t('segment: a stream that ends with it stays ended, and nothing is trimmed', ms.readyState === 'ended' && sb.removed.length === 3,
      `${ms.readyState} ${JSON.stringify(sb.removed)}`);
    ms.readyState = 'open';

    // In 'sequence' mode the segments follow each other, and an offset written back
    // would put the next one over the last: it is not asked there.
    sb.mode = 'sequence';
    g.round();
    t('segment: in sequence mode the trim runs, and the next segment stays where it goes', sb.removed.length === 4 && sb._groupStart === undefined,
      `${sb.removed.length} ${sb._groupStart}`);
    sb.finish();
    // The control: an offset written there does move it.
    sb.timestampOffset = 7;
    t('segment: (an offset written in that mode moves it)', sb._groupStart === 7);
    sb.mode = 'segments';

    // Refused for another reason: no sign of a segment half in.
    Object.defineProperty(sb, 'timestampOffset', { configurable: true, get: () => undefined, set() { throw new TypeError('not a number'); } });
    g.round();
    t('segment: a timestampOffset that fails otherwise stops no trim', sb.removed.length === 5, JSON.stringify(sb.removed));
  }

  // A seek that never ends, and every round finds a segment half in. Its end comes in the
  // seek too: were the wait given up there, the next round would begin it anew, for ever.
  // A seek is waited for no longer than 30 s, and the first end of a segment after that trims.
  {
    const g = installGlobals();
    const { initBufferLimit } = await loadLimit();
    initBufferLimit();
    const ms = new globalThis.MediaSource();
    const video = g.video(100, URL.createObjectURL(ms));
    const sb = ms.addSourceBuffer('video/webm');
    sb.appendUpdates = true;
    video.seeking = true;
    const at = [];
    for (let i = 0; i < 8; i++) {
      sb.appendBuffer('first half');
      sb.partial = true;
      sb.finish();
      g.round(4999);
      sb.appendBuffer('second half');
      sb.settle();
      sb.partial = false;
      sb.announce();
      at.push(sb.removed.length);
      if (sb.updating) sb.finish();
    }
    t('segment: in a seek that never ends, trimmed at the end of one all the same, after 30 s', at.join() === '0,0,0,0,0,0,1,2', at.join());
  }

  // ---- A buffer that takes no listener: an error out of addSourceBuffer() leaves the player without any ----
  {
    const g = installGlobals();
    const removed = [];
    const bare = {
      updating: false, partial: true,
      buffered: { length: 1, start: () => 0, end: () => 130 },
      get timestampOffset() { return 0; },
      set timestampOffset(v) { if (this.partial) throw Object.assign(new Error('InvalidStateError'), { name: 'InvalidStateError' }); },
      remove(start, end) { removed.push([start, end]); }
    };
    globalThis.MediaSource.prototype.addSourceBuffer = function () { this._sbs.push(bare); return bare; };
    const { initBufferLimit } = await loadLimit();
    initBufferLimit();
    const ms = new globalThis.MediaSource();
    g.video(100, URL.createObjectURL(ms));
    t('no listeners: the buffer is handed over', ms.addSourceBuffer('video/mp4') === bare);
    g.round();
    t('no listeners: a segment half in is waited for', removed.length === 0, JSON.stringify(removed));
    bare.partial = false;
    g.round();
    t('no listeners: the round after its end trims', removed.length === 1 && removed[0].join() === '0,70', JSON.stringify(removed));
  }

  // ---- A seek that starts during a trim, and seeks that follow each other ----
  {
    const g = installGlobals();
    const { initBufferLimit } = await loadLimit();
    initBufferLimit();
    const ms = new globalThis.MediaSource();
    const v = g.video(100, URL.createObjectURL(ms));
    const sb = ms.addSourceBuffer('video/mp4');
    const stat = () => globalThis.__foxtendedBufferStats().buffers[0];
    const seen = () => `${JSON.stringify(sb.removed)} ${sb.updating} ${stat().skippedTrims} ${sb.appended.join()}`;

    g.round();
    v.seeking = true;
    g.round(); // the first to see the seek
    t('seek during a trim: that trim runs on, none is counted as left out', seen() === '[[0,70]] true 0 ', seen());
    sb.appendBuffer('new');
    sb.finish();
    t('seek during a trim: the append for the new place waits for it, then goes in', seen() === '[[0,70]] false 0 new', seen());
    g.round();

    // Each seek ends and the next one starts between two rounds: no round sees
    // the end, so the 30 s run on from the first one.
    for (let i = 0; i < 4; i++) {
      v.seeking = false;
      v.currentTime += 1;
      v.seeking = true;
      g.round();
    }
    t('seeks in a row: nothing is removed up to 25 s', seen() === '[[0,70]] false 5 new', seen());
    g.round();
    t('seeks in a row: after 30 s in all the trim runs, up to the new place', seen() === '[[0,70],[0,74]] true 5 new', seen());
    ms.readyState = 'closed';
  }

  // ---- A seek holds back the trims of its own MediaSource only ----
  {
    const g = installGlobals();
    const { initBufferLimit } = await loadLimit();
    initBufferLimit();
    const make = () => {
      const ms = new globalThis.MediaSource();
      const v = g.video(100, URL.createObjectURL(ms));
      return { v, sb: ms.addSourceBuffer('video/mp4') };
    };
    const a = make();
    const b = make();
    const seen = () => `${a.sb.removed.length} ${b.sb.removed.length}`;
    a.v.seeking = true;
    g.round(); // a's first
    t('two sources: only the seeking one is not trimmed', seen() === '0 1' && b.sb.removed[0].join() === '0,70', seen());
    const flags = globalThis.__foxtendedBufferStats().buffers.map((x) => `${x.seeking} ${x.skippedTrims}`).join();
    t('two sources: the stats tell them apart', flags === 'true 1,false 0', flags);
    b.sb.finish();
    b.v.seeking = true;
    g.round(20000); // b's first, 20 s into a's
    g.round(10000); // a: 30 s, b: 10 s
    t('two sources: each has its own 30 s', seen() === '1 1', seen());
    a.sb.finish();
    a.v.seeking = false;
    a.sb._buf = [[70, 120]];
    g.round(20000); // b: 30 s
    t('two sources: ...and the second one\'s end as well', seen() === '1 2', seen());
  }

  // ---- The <video> is found as before: srcObject, or the only one there is ----
  for (const how of ['srcObject', 'the only video']) {
    const g = installGlobals();
    const { initBufferLimit } = await loadLimit();
    initBufferLimit();
    const ms = new globalThis.MediaSource();
    const v = g.video(100);
    if (how === 'srcObject') {
      v.srcObject = ms;
      g.video(300); // another one, not seeking
    }
    const sb = ms.addSourceBuffer('video/mp4');
    v.seeking = true;
    g.round();
    const during = sb.removed.length;
    v.seeking = false;
    g.round();
    t(`seek: the video found by ${how}`, during === 0 && JSON.stringify(sb.removed) === '[[0,70]]', `${during} ${JSON.stringify(sb.removed)}`);
  }

  // ---- The player's abort() is left alone ----
  {
    const g = installGlobals();
    const abort = g.SourceBuffer.prototype.abort;
    const { initBufferLimit } = await loadLimit();
    initBufferLimit();
    const ms = new globalThis.MediaSource();
    const v = g.video(100, URL.createObjectURL(ms));
    const sb = ms.addSourceBuffer('video/mp4');
    t('abort: not wrapped', sb.abort === abort);
    sb.appendUpdates = true;
    v.seeking = true;
    sb.appendBuffer('old');
    g.round();
    sb.abort();
    t('abort: during a seek it ends the running append at once', sb.aborts === 1 && !sb.updating && sb.removed.length === 0,
      `${sb.aborts} ${sb.updating} ${sb.removed.length}`);
    g.round();
    let threw = null;
    try { sb.abort(); } catch (e) { threw = e.name; }
    t('abort: a round during the seek leaves no remove for it to fail on', threw === null && sb.aborts === 2, threw);
    sb.announce();
    v.seeking = false;
    g.round();
    t('abort: still the browser\'s own during a trim nothing waits for', sb.removed.length === 1 && sb.updating && sb.abort === abort);
    sb.abort();
    t('abort: ...it ends the trim at once', !sb.updating && sb.aborts === 3, `${sb.updating} ${sb.aborts}`);
  }

  // ---- abort() with the player's calls held back behind a trim: its old pieces go, what it wrote stays ----
  {
    const setup = async () => {
      const g = installGlobals();
      const abort = g.SourceBuffer.prototype.abort;
      const { initBufferLimit } = await loadLimit();
      initBufferLimit();
      const ms = new globalThis.MediaSource();
      g.video(100, URL.createObjectURL(ms));
      const sb = ms.addSourceBuffer('video/mp4');
      sb.appendUpdates = true;
      g.round();
      sb.appendBuffer('old 1');
      sb.timestampOffset = 7;
      sb.appendBuffer('old 2');
      return { g, ms, sb, abort, seen: () => `${sb.appended.join()} @${sb._timestampOffset || 0} updating ${sb.updating}` };
    };
    {
      const { g, sb, abort, seen } = await setup();
      t('abort with pieces held back: they wait for the trim (precondition)', seen() === ' @0 updating true' && sb.removed.length === 1, seen());
      sb.abort();
      t('...the trim ends, the write among them is done', seen() === ' @7 updating false', seen());
      t('...and it is the browser\'s own again', sb.abort === abort);
      sb.appendBuffer('new');
      sb.announce(); // the trim's updateend, late
      sb.finish();
      g.round();
      sb.finish();
      t('...the old pieces never go in, the next one does', seen() === 'new @7 updating false', seen());
    }
    {
      // A remove held back as well: abort() ends it, as it would one that runs.
      const { sb, seen } = await setup();
      sb.remove(100, 120);
      sb.abort();
      t('abort with a remove held back: it is begun, and ended with the rest', JSON.stringify(sb.removed) === '[[0,70],[100,120]]' && seen() === ' @7 updating false', `${JSON.stringify(sb.removed)} ${seen()}`);
      sb.announce();
      sb.appendBuffer('new');
      t('...the next piece goes in', seen() === 'new @7 updating true', seen());
    }
    {
      const { ms, sb, abort, seen } = await setup();
      ms.readyState = 'closed';
      let threw = null;
      try { sb.abort(); } catch (e) { threw = e.name; }
      t('an abort() the browser refuses is refused to the player', threw === 'InvalidStateError' && seen() === ' @0 updating true', `${threw} ${seen()}`);
      ms.readyState = 'open';
      sb.finish();
      sb.finish();
      sb.finish();
      t('...and changes nothing: what was held back goes in, in its order', seen() === 'old 1,old 2 @7 updating false' && sb.abort === abort, seen());
    }
  }

  // ---- The player's own remove() and endOfStream() during the trim wait for it too ----
  {
    const g = installGlobals();
    let ended = 0;
    globalThis.MediaSource.prototype.endOfStream = function () {
      if (this._sbs.some((b) => b.updating)) {
        const e = new Error('InvalidStateError');
        e.name = 'InvalidStateError';
        throw e;
      }
      ended++;
    };
    const realRemove = g.SourceBuffer.prototype.remove;
    g.SourceBuffer.prototype.remove = function (start, end) {
      if (this.updating) {
        const e = new Error('InvalidStateError');
        e.name = 'InvalidStateError';
        throw e;
      }
      return realRemove.call(this, start, end);
    };
    const { initBufferLimit } = await loadLimit();
    initBufferLimit();
    const ms = new globalThis.MediaSource();
    g.video(100, URL.createObjectURL(ms));
    const sb = ms.addSourceBuffer('video/mp4');
    g.tick();
    let threw = null;
    try { sb.remove(100, 120); ms.endOfStream(); } catch (e) { threw = e.name; }
    t('trim: the player\'s remove and endOfStream during the trim wait instead of throwing',
      threw === null && sb.removed.length === 1 && ended === 0, `${threw} ${JSON.stringify(sb.removed)} ${ended}`);
    sb.finish();
    t('trim: ...the remove goes in when the trim is done, endOfStream after it',
      sb.removed.length === 2 && sb.removed[1].join() === '100,120' && ended === 0, `${JSON.stringify(sb.removed)} ${ended}`);
    sb.finish();
    t('trim: ...and the stream is ended once nothing updates', ended === 1, String(ended));
    ms.endOfStream();
    t('trim: endOfStream with no trim running goes straight through', ended === 2, String(ended));

    // Two buffers: the audio one still takes an append when the video one's
    // trim is done. The held-back endOfStream waits for that one too.
    const audio = ms.addSourceBuffer('audio/mp4');
    audio.appendUpdates = true;
    audio._buf = [[265, 320]]; // too little behind to be trimmed
    sb._buf = [[0, 320]];
    g.videos[0].currentTime = 300;
    g.tick();
    audio.appendBuffer('piece');
    ms.endOfStream();
    sb.finish();
    t('trim: a held-back endOfStream waits for another buffer\'s append as well', ended === 2 && audio.updating, String(ended));
    audio.finish();
    t('trim: ...and ends the stream once that is done', ended === 3, String(ended));

    // A remove asked during the trim, and endOfStream from the player's own
    // updateend listener (it runs before ours, when the buffer is idle but the
    // remove still held back): the stream ends after that remove, not before.
    const endsAfter = () => { sb.removeEventListener('updateend', endsAfter); ms.endOfStream(); };
    sb.addEventListener('updateend', endsAfter);
    sb._buf = [[0, 320]];
    g.tick();
    sb.remove(280, 290);
    let endThrew = null;
    try { sb.finish(); } catch (e) { endThrew = e.name; }
    t('trim: endOfStream as the trim ends waits for the remove still held back',
      endThrew === null && ended === 3 && sb.updating && sb.removed[sb.removed.length - 1].join() === '280,290',
      `${endThrew} ${ended} ${sb.updating} ${JSON.stringify(sb.removed)}`);
    sb.finish();
    t('trim: ...and ends the stream once it is done', ended === 4, String(ended));

    // Only a write held back, which starts no update: no updateend follows it,
    // so the stream is ended as soon as the write is in.
    const endsAfterWrite = () => { sb.removeEventListener('updateend', endsAfterWrite); ms.endOfStream(); };
    sb.addEventListener('updateend', endsAfterWrite);
    sb._buf = [[0, 320]];
    g.tick();
    sb.timestampOffset = 9;
    sb.finish();
    t('trim: endOfStream as the trim ends, behind a held-back write only, ends the stream right after it',
      ended === 5 && sb._timestampOffset === 9 && !sb.updating, `${ended} ${sb._timestampOffset} ${sb.updating}`);

    // A timestampOffset and a duration written while the trim runs wait for it
    // as well, and the offset is in before the append held back after it.
    sb._buf = [[0, 320]];
    g.tick();
    let wrote = null;
    const order = [];
    const realAppend = sb.appended.push.bind(sb.appended);
    sb.appended.push = (data) => { order.push(`append@${sb._timestampOffset}`); return realAppend(data); };
    try { sb.timestampOffset = 42; ms.duration = 500; sb.appendBuffer('late'); } catch (e) { wrote = e.name; }
    t('trim: a timestampOffset and a duration written during the remove do not throw', wrote === null && sb.updating, wrote);
    t('trim: ...and read back as written meanwhile', sb.timestampOffset === 42 && ms.duration === 500 && sb._timestampOffset !== 42,
      `${sb.timestampOffset} ${ms.duration}`);
    sb.finish();
    t('trim: ...then they are set, the offset before the held-back append', sb._timestampOffset === 42 && ms._duration === 500 &&
      order.join() === 'append@42', `${sb._timestampOffset} ${ms._duration} ${order.join()}`);
    sb.timestampOffset = 7;
    t('trim: a later write goes straight in', sb._timestampOffset === 7 && sb.timestampOffset === 7);

    // The stream ended while a duration waited: that write is dropped, and
    // the next one must not read back as the dropped value.
    sb._buf = [[0, 320]];
    g.tick();
    const durationWas = ms._duration;
    ms.duration = 600;
    ms.readyState = 'ended';
    sb.finish();
    t('trim: a duration that waited when the stream ended is dropped, not set and not read back',
      ms._duration === durationWas && ms.duration === durationWas, `${ms._duration} ${ms.duration}`);
    ms.readyState = 'open';
    ms.duration = 700;
    t('trim: a duration dropped because the stream ended does not shadow the next write',
      ms._duration === 700 && ms.duration === 700, `${ms._duration} ${ms.duration}`);

    // The source is taken off its video during the trim: no updateend comes,
    // and the waiting duration must not wait for ever.
    sb._buf = [[0, 320]];
    g.tick();
    ms.duration = 800;
    ms.readyState = 'closed';
    ms.dispatchEvent(new Event('sourceclose'));
    ms.readyState = 'open';
    sb.finish();
    const afterClose = ms._duration;
    ms.duration = 900;
    t('trim: a source closed during the trim drops what waited, and the next write goes straight in',
      afterClose !== 800 && ms._duration === 900 && ms.duration === 900, `${afterClose} ${ms._duration} ${ms.duration}`);

    // A duration written from the player's own updateend listener, which runs
    // before ours: it stays behind the one still waiting, and is the last one in.
    const late = () => { sb.removeEventListener('updateend', late); ms.duration = 200; };
    sb.addEventListener('updateend', late);
    sb._buf = [[0, 320]];
    g.tick();
    ms.duration = 100;
    sb.finish();
    t('trim: a duration written as the trim ends does not go in before the one that waited',
      ms._duration === 200 && ms.duration === 200, `${ms._duration} ${ms.duration}`);

    // In the order they were asked: an offset written between two appends is
    // in for the second only; append window bounds are set in their order
    // (start 15 before end 20 would be refused: the window is 0 to 10).
    sb.appendUpdates = true;
    sb._appendWindowEnd = 10;
    sb._buf = [[0, 320]];
    g.videos[0].currentTime = 320;
    order.length = 0;
    g.tick();
    sb.appendBuffer('first');
    sb.timestampOffset = 10;
    sb.appendBuffer('second');
    sb.appendWindowStart = 5; sb.appendWindowEnd = 20; sb.appendWindowStart = 15;
    const readBack = `${sb.timestampOffset} ${sb.appendWindowStart} ${sb.appendWindowEnd}`;
    sb.finish(); // the trim ends: the first append starts
    const mid = `${order.join()} ${sb._timestampOffset}`;
    sb.finish(); // the first ends: the offset, then the second
    sb.finish();
    t('trim: held-back appends and writes are done in the order they were asked', readBack === '10 15 20' && mid === 'append@7 7' &&
      order.join() === 'append@7,append@10' && sb._appendWindowStart === 15 && sb._appendWindowEnd === 20,
    `${readBack} | ${mid} | ${order.join()} | ${sb._appendWindowStart}-${sb._appendWindowEnd}`);
    sb.appendUpdates = false;
    ms.readyState = 'closed';
  }

  // ---- The player's own append comes first when the trim ends ----
  // Its updateend listener (added before the held-back append's) runs first
  // and appends its next piece: the held-back one then waits for that append
  // instead of throwing InvalidStateError and being lost (from #129).
  {
    const g = installGlobals();
    const { initBufferLimit } = await loadLimit();
    initBufferLimit();
    const ms = new globalThis.MediaSource();
    g.video(100, URL.createObjectURL(ms));
    const sb = ms.addSourceBuffer('video/mp4');
    sb.appendUpdates = true;
    let playerTurn = true;
    sb.addEventListener('updateend', () => { if (playerTurn) { playerTurn = false; sb.appendBuffer('B'); } });
    g.tick();
    let threw = null;
    try { sb.appendBuffer('A'); } catch (e) { threw = e.name; }
    sb.finish(); // the trim ends: the player's listener asks for B, behind A
    const first = sb.appended.join();
    sb.finish(); // A ends: B goes in
    t('trim: a held-back append goes in before what the player appends when the trim ends, and neither is lost',
      sb.removed.length === 1 && threw === null && first === 'A' && sb.appended.join() === 'A,B',
      threw || `${sb.removed.length} removes, appended ${sb.appended.join()}`);
  }

  // ---- A round between the end of an update and its updateend ----
  // The calls held back during a trim go in one by one, each at the updateend
  // of the one before. `updating` is false a moment earlier: a trim asked for
  // then went behind the calls still waiting, ran later as if it were the
  // player's own remove, and the player's next call threw InvalidStateError.
  {
    // One buffer, every native call in `log`, the ones a browser refuses in
    // `refused`: the queue swallows what throws in there.
    const setup = async () => {
      const g = installGlobals();
      const log = [];
      const refused = [];
      const native = (updating, name) => {
        if (updating) {
          refused.push(name);
          throw Object.assign(new Error('InvalidStateError'), { name: 'InvalidStateError' });
        }
        log.push(name);
      };
      const sbProto = g.SourceBuffer.prototype;
      const msProto = g.MediaSource.prototype;
      const { appendBuffer, remove } = sbProto;
      sbProto.appendBuffer = function (data) { native(this.updating, `append ${data}`); appendBuffer.call(this, data); };
      sbProto.remove = function (start, end) { native(this.updating, `remove ${start}-${end}`); remove.call(this, start, end); };
      const busy = (ms) => ms._sbs.some((b) => b.updating);
      Object.defineProperty(msProto, 'duration', {
        configurable: true,
        get() { return this._duration; },
        set(v) { native(busy(this), `duration ${v}`); this._duration = v; }
      });
      msProto.endOfStream = function () { native(busy(this), 'end'); };
      const { initBufferLimit } = await loadLimit();
      initBufferLimit();
      const ms = new globalThis.MediaSource();
      const v = g.video(100, URL.createObjectURL(ms));
      const sb = ms.addSourceBuffer('video/mp4');
      sb.appendUpdates = true;
      const seen = () => `${log.join(', ')} | refused: ${refused.join(', ')}`;
      const is = (...calls) => seen() === `${calls.join(', ')} | refused: `;
      // What a call of the player's throws, or ''.
      const ask = (call) => { try { call(); return ''; } catch (e) { return e.name; } };
      const step = () => { sb.settle(); sb.announce(); };
      // A trim is done, and A of the held-back A and B has ended: its updateend is still to come.
      const between = () => {
        g.round();
        sb.appendBuffer('A');
        sb.appendBuffer('B');
        step();
        sb.settle();
      };
      return { g, ms, v, sb, seen, is, ask, step, between };
    };
    const TRIM = 'remove 0-70';

    {
      const { g, sb, seen, is, ask, step, between } = await setup();
      between();
      t('late updateend: the first held-back append has ended, its updateend not yet come', is(TRIM, 'append A') && !sb.updating, seen());
      g.round();
      t('late updateend: a round then starts no trim', is(TRIM, 'append A') && !sb.updating, seen());
      sb.announce();
      t('late updateend: the next held-back append goes in', is(TRIM, 'append A', 'append B') && sb.updating, seen());
      step();
      t('late updateend: no trim comes behind the held-back appends', is(TRIM, 'append A', 'append B') && !sb.updating, seen());
      g.round();
      t('late updateend: the round after that trims again', is(TRIM, 'append A', 'append B', TRIM) && sb.updating, seen());
      const threw = ask(() => sb.appendBuffer('C'));
      t('late updateend: ...and an append during that trim waits', threw === '' && is(TRIM, 'append A', 'append B', TRIM), `${threw} ${seen()}`);
      step();
      t('late updateend: ...then goes in', is(TRIM, 'append A', 'append B', TRIM, 'append C') && sb.updating, seen());
    }

    // Whatever the player asks for next, once its held-back calls are in.
    for (const [name, call] of [
      ['append C', ({ sb }) => sb.appendBuffer('C')],
      ['remove 100-110', ({ sb }) => sb.remove(100, 110)],
      ['duration 500', ({ ms }) => { ms.duration = 500; }],
      ['end', ({ ms }) => ms.endOfStream()]
    ]) {
      const r = await setup();
      r.between();
      r.g.round();
      r.sb.announce();
      r.step();
      const threw = r.ask(() => call(r));
      t(`late updateend: the player's next call goes straight in (${name})`, threw === '' &&
        r.is(TRIM, 'append A', 'append B', name), `${threw} ${r.seen()}`);
    }

    // The source's calls, made in that moment: not before the append still
    // held back has ended.
    {
      const { g, ms, sb, seen, is, ask, between } = await setup();
      between();
      g.round();
      const threw = ask(() => { ms.duration = 500; ms.endOfStream(); });
      t('late updateend: a duration and endOfStream wait for the append still held back', threw === '' && is(TRIM, 'append A'), `${threw} ${seen()}`);
      sb.announce();
      t('late updateend: ...also while it runs', is(TRIM, 'append A', 'append B') && sb.updating, seen());
      sb.settle();
      t('late updateend: ...and until its updateend', is(TRIM, 'append A', 'append B'), seen());
      sb.announce();
      t('late updateend: ...then go in, in their order', is(TRIM, 'append A', 'append B', 'duration 500', 'end'), seen());
    }

    // Removes among the appends keep their place, with a round at every such
    // moment but the last, when nothing waits any more.
    {
      const { g, sb, seen, is, ask, step } = await setup();
      g.round();
      const threw = ask(() => {
        sb.remove(100, 105);
        sb.appendBuffer('A');
        sb.remove(105, 110);
        sb.appendBuffer('B');
      });
      const calls = [TRIM, 'remove 100-105', 'append A', 'remove 105-110', 'append B'];
      let inOrder = threw === '' && is(TRIM);
      for (let i = 2; i <= calls.length; i++) {
        sb.settle();
        g.round();
        inOrder = inOrder && is(...calls.slice(0, i - 1));
        sb.announce();
        inOrder = inOrder && is(...calls.slice(0, i)) && sb.updating;
      }
      step();
      t('late updateend: held-back removes and appends go in one at a time, in the order they were asked',
        inOrder && is(...calls) && !sb.updating, `${threw} ${seen()}`);
      g.round();
      t('late updateend: ...and the next round trims', is(...calls, TRIM), seen());
    }

    // Nothing waits any more, only the updateend is late: the trim starts, and
    // that updateend, heard during it, is not taken for its end.
    {
      const { g, ms, sb, seen, is, ask, step } = await setup();
      g.round();
      sb.appendBuffer('A');
      step();
      sb.settle();
      t('late updateend, nothing held back: the append has ended', is(TRIM, 'append A') && !sb.updating, seen());
      g.round();
      t('late updateend, nothing held back: a round trims', is(TRIM, 'append A', TRIM) && sb.updating, seen());
      const threw = ask(() => { sb.appendBuffer('B'); ms.duration = 500; });
      sb.announce();
      const later = ask(() => sb.appendBuffer('C'));
      t('late updateend, nothing held back: what the player asks during the trim waits for its own end',
        threw === '' && later === '' && is(TRIM, 'append A', TRIM) && sb.updating, `${threw} ${later} ${seen()}`);
      step();
      step();
      step();
      t('late updateend, nothing held back: ...then goes in, the source\'s after the buffer\'s',
        is(TRIM, 'append A', TRIM, 'append B', 'append C', 'duration 500') && !sb.updating, seen());
    }

    // A trim worked out before a seek back must not run after it: it would
    // take out what the video is about to play.
    {
      const { g, v, sb, seen, is, step, between } = await setup();
      between();
      g.round();
      v.currentTime = 20;
      v.seeking = true;
      sb.appendBuffer('N');
      sb.announce();
      step();
      step();
      t('late updateend, then a seek back: no trim from before it runs after it', is(TRIM, 'append A', 'append B', 'append N') &&
        !sb.updating, seen());
      v.seeking = false;
      g.round();
      t('late updateend, then a seek back: nothing to trim at the new place', is(TRIM, 'append A', 'append B', 'append N'), seen());
      v.currentTime = 110;
      g.round();
      t('late updateend, then a seek back: trimmed again further on, up to the place then',
        is(TRIM, 'append A', 'append B', 'append N', 'remove 0-80'), seen());
    }

    // A player that always has its next piece ready, asked for as the last one
    // ends: something waits all the time, and no round trims. The first one
    // after a pause does.
    {
      const { g, sb, seen, is, step } = await setup();
      let left = 20;
      const pieces = [];
      const next = () => { if (left > 0) { left--; pieces.push(`append ${left}`); sb.appendBuffer(String(left)); } };
      sb.addEventListener('updateend', next);
      g.round();
      next();
      step();
      while (pieces.length < 20) {
        sb.settle();
        g.round();
        sb.announce();
      }
      t('appends without a pause: no trim among them, none of them lost or out of order', pieces.length === 20 &&
        is(TRIM, ...pieces.slice(0, 19)), seen());
      step();
      step();
      g.round();
      t('appends without a pause: the first round after them trims', is(TRIM, ...pieces, TRIM), seen());
    }
  }

  // ---- The TV's buffer is full when a held-back append goes in ----
  // The browser refuses it with a QuotaExceededError. The player had been told
  // that its piece went in: swallowed, the piece was lost and the picture stood
  // at the hole (seen in Chromium 53 to 159, webOS 4 has 53).
  {
    // As a real buffer: an append is refused while it is `full`, `tries` counts
    // them all, and `inside` holds what went in and at which offset.
    const setup = async ({ held = ['K'] } = {}) => {
      const g = installGlobals();
      const inside = [];
      const { appendBuffer } = g.SourceBuffer.prototype;
      g.SourceBuffer.prototype.appendBuffer = function (data) {
        if (this.updating) return appendBuffer.call(this, data);
        this.tries = (this.tries || 0) + 1;
        this.given = data;
        if (this.full) {
          this.lastError = Object.assign(new Error('The SourceBuffer is full'), { name: 'QuotaExceededError', code: 22 });
          throw this.lastError;
        }
        inside.push(`${typeof data === 'string' ? data : Array.from(new Uint8Array(data.buffer || data)).join('.')}@${this._timestampOffset || 0}`);
        return appendBuffer.call(this, data);
      };
      let ended = 0;
      g.MediaSource.prototype.endOfStream = () => { ended++; };
      const protoAbort = g.SourceBuffer.prototype.abort;
      const { initBufferLimit } = await loadLimit();
      initBufferLimit();
      const ms = new globalThis.MediaSource();
      const v = g.video(100, URL.createObjectURL(ms));
      const sb = ms.addSourceBuffer('video/mp4');
      sb.appendUpdates = true;
      // What a call of the player's throws, or null.
      const ask = (call) => { try { call(); return null; } catch (e) { return e; } };
      const seen = () => `${inside.join(' ')} | ${sb.tries} tries | updating ${sb.updating}`;
      g.round();
      const toldAtCall = ask(() => { for (const d of held) if (typeof d === 'function') d(sb); else sb.appendBuffer(d); });
      sb.full = true;
      sb._buf = [[70, 120]];
      sb.finish(); // the trim ends, and the browser refuses the first piece
      return { g, ms, v, sb, inside, ask, seen, toldAtCall, protoAbort, ended: () => ended };
    };

    {
      const { sb, inside, ask, seen, toldAtCall } = await setup();
      t('full: the piece held back during the trim is refused as it goes in', toldAtCall === null && sb.removed.length === 1 &&
        inside.length === 0 && sb.tries === 1 && !sb.updating, seen());
      const told = ask(() => sb.appendBuffer('next'));
      t('full: the player hears it at its next append, as the browser\'s own error', told !== null && told === sb.lastError &&
        told.name === 'QuotaExceededError', String(told));
      t('full: ...after one more try with the piece that waits, not with the next one', inside.length === 0 && sb.tries === 2, seen());
      sb.full = false;
      const again = ask(() => sb.appendBuffer('next'));
      t('full: once there is room, the piece that waited goes in first', again === null && inside.join() === 'K@0' && sb.updating,
        `${again} ${seen()}`);
      sb.finish();
      t('full: ...then the player\'s', inside.join() === 'K@0,next@0' && sb.updating, seen());
      sb.finish();
      const later = ask(() => sb.appendBuffer('later'));
      t('full: ...and the next ones go straight in, each once', later === null && inside.join() === 'K@0,next@0,later@0' && sb.tries === 5,
        `${later} ${seen()}`);
    }

    // The player asks for nothing: the rounds try, also at a place where they trim nothing.
    {
      const { g, v, sb, inside, ask, seen } = await setup({ held: ['K', 'L'] });
      v.currentTime = 12;
      g.round();
      g.round();
      t('full: each round tries the piece once more', inside.length === 0 && sb.tries === 3 && sb.removed.length === 1, seen());
      sb.full = false;
      g.round();
      t('full: ...and it goes in as soon as there is room', inside.join() === 'K@0' && sb.tries === 4, seen());
      const during = ask(() => sb.appendBuffer('M'));
      t('full: what the player appends while it goes in waits for it', during === null && inside.join() === 'K@0', `${during} ${seen()}`);
      sb.finish();
      const duringL = ask(() => sb.appendBuffer('N'));
      t('full: ...and so while the next one held back goes in', duringL === null && inside.join() === 'K@0,L@0', `${duringL} ${seen()}`);
      sb.finish();
      const duringM = ask(() => sb.appendBuffer('O'));
      sb.finish();
      const duringN = ask(() => sb.appendBuffer('P'));
      sb.finish();
      sb.finish();
      t('full: ...to the last of them, in the order they were asked', duringM === null && duringN === null &&
        inside.join() === 'K@0,L@0,M@0,N@0,O@0,P@0', `${duringM} ${duringN} ${seen()}`);
      sb.finish();
      t('full: ...then the player\'s own is its own again', ask(() => { sb.appendBuffer('Q'); sb.appendBuffer('R'); }).name === 'InvalidStateError' &&
        inside.length === 7, seen());
      sb.finish();
      t('full: the stats count the refused piece once', globalThis.__foxtendedBufferStats().buffers[0].refusals === 1,
        String(globalThis.__foxtendedBufferStats().buffers[0].refusals));
      v.currentTime = 110;
      sb._buf = [[0, 120]];
      g.round();
      t('full: later rounds trim again', sb.removed.length === 2 && sb.removed[1].join() === '0,80' && sb.tries === 10, `${JSON.stringify(sb.removed)} ${seen()}`);
    }

    // Making room is what a remove does: it must not wait for the piece that waits for room.
    {
      const { sb, inside, ask, seen } = await setup();
      const threw = ask(() => sb.remove(70, 90));
      t('full: the player\'s remove goes before the piece that waits', threw === null && sb.removed.length === 2 &&
        sb.removed[1].join() === '70,90' && sb.updating, `${threw} ${JSON.stringify(sb.removed)}`);
      const busy = ask(() => sb.appendBuffer('early'));
      t('full: ...an append meanwhile is refused, and tries nothing', busy !== null && busy.name === 'QuotaExceededError' && sb.tries === 1,
        `${busy} ${seen()}`);
      sb.full = false;
      sb.finish();
      t('full: ...and the piece goes in as the remove ends', inside.join() === 'K@0' && sb.updating, seen());
    }

    // The same for a remove asked before the piece was refused, behind it in the queue.
    {
      // The first of them the browser takes no better than without a trim: it holds up nothing.
      const { sb, inside, ask, seen } = await setup({ held: ['K', (b) => b.remove(80, 80), (b) => b.remove(70, 90), 'L', (b) => b.remove(90, 100)] });
      t('full: a remove asked during the trim, behind the piece, goes first', sb.tries === 1 && sb.removed.length === 2 &&
        sb.removed[1].join() === '70,90' && sb.updating, `${JSON.stringify(sb.removed)} ${seen()}`);
      sb.finish();
      t('full: ...at its end the piece is tried again, then the next remove goes', sb.tries === 2 && inside.length === 0 && sb.removed.length === 3 &&
        sb.removed[2].join() === '90,100' && sb.updating, `${JSON.stringify(sb.removed)} ${seen()}`);
      sb.finish();
      const told = ask(() => sb.appendBuffer('M'));
      t('full: ...with no remove left it waits as ever', sb.tries === 4 && !sb.updating && told !== null && told.name === 'QuotaExceededError', `${told} ${seen()}`);
      sb.full = false;
      sb.appendBuffer('M');
      sb.finish();
      sb.finish();
      t('full: ...and what was asked behind it goes in after it', inside.join() === 'K@0,L@0,M@0' && sb.removed.length === 3, seen());
    }

    // A seek or a new start: the player ends what it was sending, and its
    // next piece begins a segment. The old one may be half of another.
    {
      const { g, sb, inside, ask, seen, protoAbort } = await setup({ held: ['K', 'L', 'M'] });
      const told = [];
      sb.timestampOffset = 5;
      t('full: a write waits behind the piece, and reads back as written', sb.timestampOffset === 5 && !sb._timestampOffset, String(sb._timestampOffset));
      sb.abort();
      t('full: abort() drops the piece and those behind it, and lets the write in', sb.aborts > 0 && sb.tries === 1 && sb._timestampOffset === 5 && sb.timestampOffset === 5,
        `${sb.aborts} ${sb._timestampOffset}`);
      t('full: ...and is the browser\'s own again', sb.abort === protoAbort);
      sb.full = false;
      told.push(ask(() => sb.appendBuffer('fresh')));
      sb.finish();
      g.round();
      t('full: ...the old pieces never go in', told[0] === null && inside.join() === 'fresh@5' && sb.tries === 2, `${told} ${seen()}`);
      const before = sb.aborts;
      sb.abort();
      t('full: a later abort() goes straight through', sb.aborts === before + 1);
    }
    {
      // The remove the player made room with is still running.
      const { sb, inside, ask, seen } = await setup();
      sb.remove(70, 90);
      const threw = ask(() => sb.abort());
      sb.full = false;
      sb.announce();
      sb.appendBuffer('fresh');
      sb.finish();
      t('full: abort() while the player\'s own remove runs drops the piece too', threw === null && sb.tries === 2 && inside.join() === 'fresh@0' && !sb.updating, `${threw} ${seen()}`);
    }
    {
      const { ms, sb, inside, ask, seen, protoAbort } = await setup();
      sb.remove(70, 90);
      ms.readyState = 'closed';
      const threw = ask(() => sb.abort());
      ms.readyState = 'open';
      sb.full = false;
      sb.finish();
      t('full: an abort() the browser refuses leaves the piece waiting', threw !== null && threw.name === 'InvalidStateError' &&
        !sb.aborts && inside.join() === 'K@0', `${threw} ${seen()}`);
      t('full: ...and once the piece is in, abort() is the browser\'s own again', sb.abort === protoAbort);
    }

    // What was asked after the piece stays behind it.
    {
      const { ms, sb, inside, seen, ended } = await setup();
      sb.timestampOffset = 40;
      ms.endOfStream();
      t('full: the end of the stream waits for the piece too', ended() === 0, String(ended()));
      sb.full = false;
      sb.appendBuffer('next');
      sb.finish();
      sb.finish();
      t('full: an offset written after the piece is not in for it, only for the next one', inside.join() === 'K@0,next@40', seen());
      t('full: ...then the stream ends', ended() === 1, String(ended()));
    }

    // The player may use its memory again once appendBuffer() returned.
    for (const [name, make] of [
      ['an ArrayBuffer', (b) => b],
      ['a part of a larger buffer', (b) => new Uint8Array(b, 1, 2)],
      ['a DataView', (b) => new DataView(b, 1, 2)]
    ]) {
      const memory = new Uint8Array([9, 1, 2, 9]).buffer;
      const { sb, inside, seen } = await setup({ held: [make(memory)] });
      new Uint8Array(memory).fill(0);
      sb.full = false;
      sb.appendBuffer('next');
      t(`full: the piece waits with its own bytes (${name})`, inside.join() === (name === 'an ArrayBuffer' ? '9.1.2.9@0' : '1.2@0'), seen());
    }

    // Those behind it wait as long. One that is refused itself later is counted then.
    {
      const first = new Uint8Array([1, 1]);
      const second = new Uint8Array([2, 2]);
      const { g, sb, inside, seen } = await setup({ held: [first, second] });
      first.fill(0);
      second.fill(0);
      g.round();
      const copy = sb.given;
      g.round();
      t('full: a piece that waits is copied once, not at every try', sb.tries === 3 && copy !== first && sb.given === copy, seen());
      sb.full = false;
      g.round();
      sb.full = true;
      sb.finish();
      const { refusals } = globalThis.__foxtendedBufferStats().buffers[0];
      sb.full = false;
      g.round();
      t('full: the pieces behind it wait with their own bytes too', inside.join() === '1.1@0,2.2@0', seen());
      t('full: the stats count each refused piece once', refusals === 2, String(refusals));
    }

    // Any other error would come again: the player hears that one by itself.
    {
      const g = installGlobals();
      const { initBufferLimit } = await loadLimit();
      const { appendBuffer } = g.SourceBuffer.prototype;
      let tries = 0;
      g.SourceBuffer.prototype.appendBuffer = function (data) {
        if (!this.updating) tries++;
        if (data === 'bad') throw Object.assign(new Error('gone'), { name: 'InvalidStateError' });
        return appendBuffer.call(this, data);
      };
      initBufferLimit();
      const ms = new globalThis.MediaSource();
      g.video(100, URL.createObjectURL(ms));
      const sb = ms.addSourceBuffer('video/mp4');
      g.round();
      sb.appendBuffer('bad');
      sb.finish();
      sb._buf = [[70, 120]];
      g.round();
      let threw = null;
      try { sb.appendBuffer('good'); } catch (e) { threw = e.name; }
      t('full: a held-back append refused for another reason is not kept', tries === 2 && threw === null && sb.appended.join() === 'good',
        `${tries} ${threw} ${sb.appended.join()}`);
    }

    // With no trim running the error goes to the player at once, as ever, and nothing is kept.
    {
      const { sb, inside, ask, seen } = await setup({ held: [] });
      const threw = ask(() => sb.appendBuffer('direct'));
      sb.full = false;
      const next = ask(() => sb.appendBuffer('direct'));
      t('full: an append of the player\'s own that is refused is the player\'s to send again', threw !== null && threw === sb.lastError &&
        next === null && inside.join() === 'direct@0' && sb.tries === 2, `${threw} ${next} ${seen()}`);
    }
  }

  // ---- A stand-in SourceBuffer added first leaves the real ones guarded ----
  {
    const g = installGlobals();
    const { initBufferLimit } = await loadLimit();
    // A globalThis.MediaSource whose first SourceBuffer is not a real one (as the speed
    // hook's audio stand-in is).
    class StandIn extends EventTarget {
      constructor() { super(); this.updating = false; }
      get buffered() { return ranges([]); }
      appendBuffer() { }
      remove() { }
    }
    const realAdd = globalThis.MediaSource.prototype.addSourceBuffer;
    globalThis.MediaSource.prototype.addSourceBuffer = function (mime) {
      return mime.startsWith('audio/') ? new StandIn() : realAdd.call(this, mime);
    };
    initBufferLimit();
    const ms = new globalThis.MediaSource();
    g.video(100, URL.createObjectURL(ms));
    ms.addSourceBuffer('audio/mp4');
    const sb = ms.addSourceBuffer('video/mp4');
    g.tick();
    let threw = null;
    try { sb.appendBuffer('v1'); } catch (e) { threw = e.name; }
    sb.finish();
    t('stand-in first: an append during the real SourceBuffer\'s trim still waits', sb.removed.length === 1 &&
      threw === null && sb.appended.join() === 'v1', threw || sb.appended.join());
  }

  // ---- Under the speed hook (webOS 4-6): the first video is guarded too ----
  {
    const g = installGlobals();
    const { installMseHook } = await import(MSE);
    const { initBufferLimit } = await loadLimit();
    // A <video> element type for the speed hook's src handling.
    class HTMLMediaElement { }
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      configurable: true,
      get() { return this._src; },
      set(v) { this._src = v; }
    });
    const win = { MediaSource: globalThis.MediaSource, URL, HTMLMediaElement, EventTarget, Event };
    // The speed hook first, then the buffer limit around it, as the app does.
    const hook = installMseHook(win, {
      getSpeed: () => 1.5,
      createAudioSink: () => ({ configure() { }, push() { }, discard() { }, reset() { }, video: null }),
      onRateRequest: () => { },
      onError: (e) => { throw e; },
      onNativeAudio: () => { }
    });
    initBufferLimit();
    const ms = new globalThis.MediaSource();
    g.video(100, URL.createObjectURL(ms));
    // YouTube's first SourceBuffers after the app starts.
    ms.addSourceBuffer('audio/mp4; codecs="mp4a.40.2"');
    const sb = ms.addSourceBuffer('video/mp4; codecs="avc1.640028"');
    // The speed hook reports buffered in content time: 120 s of element time is 180 s.
    g.videos[0].currentTime = 150;
    g.tick();
    const media = new Uint8Array([0, 0, 0, 8, 0x6d, 0x64, 0x61, 0x74]);
    let threw = null;
    try { sb.appendBuffer(media); } catch (e) { threw = e.name; }
    sb.finish();
    t('speed hook: the first video\'s append during a trim waits for it', sb.removed.length === 1 && threw === null &&
      sb.appended.length === 1, threw || `${sb.removed.length} removes, ${sb.appended.length} appends`);
    t('speed hook: the trim is in element time (content 120 s is 80 s)', sb.removed.length === 1 &&
      sb.removed[0][1] === 80, JSON.stringify(sb.removed));
    // The first video's remove and timestampOffset during a trim wait for it
    // too: the speed hook calls the prototype's, which the limit wraps.
    sb._buf = [[0, 120]];
    g.tick();
    let held = null;
    try { sb.timestampOffset = 30; sb.remove(150, 165); } catch (e) { held = e.name; }
    const whileTrim = sb.removed.length;
    sb.finish();
    t('speed hook: the first video\'s remove and offset during a trim wait for it, in element time', held === null && whileTrim === 2 &&
      sb.removed.length === 3 && sb.removed[2].join() === '100,110' && sb._timestampOffset === 20,
    `${held} ${whileTrim} ${JSON.stringify(sb.removed)} ${sb._timestampOffset}`);
    // A seek at 1.5x: no trim meanwhile, then one in element time as above.
    sb.finish();
    sb._buf = [[0, 120]];
    g.videos[0].seeking = true;
    g.round();
    const stat = globalThis.__foxtendedBufferStats().buffers[0];
    t('speed hook: no trim during a seek, the stats in content time', sb.removed.length === 3 && stat.seeking === true &&
      stat.skippedTrims === 1 && stat.currentTime === 150 && stat.end === 180, `${sb.removed.length} ${JSON.stringify(stat)}`);
    g.videos[0].seeking = false;
    g.round();
    t('speed hook: after the seek the trim is in element time again', sb.removed.length === 4 && sb.removed[3].join() === '0,80',
      JSON.stringify(sb.removed));
    // The buffer is full as a held-back piece goes in: the player is told through
    // the hook as well, and the hook (its onError throws here) keeps the speed.
    sb.finish();
    const native = g.SourceBuffer.prototype;
    t('speed hook, full: nothing runs before it', !sb.updating && sb.appended.length === 1);
    sb._buf = [[0, 120]];
    sb.appended.push = () => { throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); };
    g.round();
    sb.appendBuffer(media);
    sb._buf = [[80, 120]];
    sb.finish();
    let told = null;
    try { sb.appendBuffer(media); } catch (e) { told = e.name; }
    delete sb.appended.push;
    sb.appendBuffer(media);
    t('speed hook, full: the player is told at its next append, and the piece goes in later', told === 'QuotaExceededError' &&
      sb.appended.length === 3 && native.abort === sb.abort, `${told} ${sb.appended.length}`);
    hook.uninstall();

    // A SourceBuffer without one of the properties the hook converts: left
    // as it is, not an exception out of addSourceBuffer (no video at all).
    delete g.SourceBuffer.prototype.appendWindowStart;
    const hook2 = installMseHook(win, {
      getSpeed: () => 1.5,
      createAudioSink: () => ({ configure() { }, push() { }, discard() { }, reset() { }, video: null }),
      onRateRequest: () => { },
      onError: () => { },
      onNativeAudio: () => { }
    });
    let err = null;
    try { new globalThis.MediaSource().addSourceBuffer('video/mp4; codecs="avc1.640028"'); } catch (e) { err = e; }
    t('speed hook: a SourceBuffer lacking appendWindowStart still gets made', err === null, err && err.message);
    hook2.uninstall();
  }
});
