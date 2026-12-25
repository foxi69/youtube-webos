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
 * While the video seeks nothing is removed, for 30 s at most. The time is the
 * test's own (`clock`), and the rounds are run by hand.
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
    remove(start, end) {
      this.removed.push([start, end]);
      this.updating = true;
      this._removing = true;
    }
    // As a real one: refused while a remove runs, ends a running append.
    abort() {
      if (this._removing) throw Object.assign(new Error('InvalidStateError'), { name: 'InvalidStateError' });
      this.aborts = (this.aborts || 0) + 1;
      if (this.updating) this.finish();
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
      this.updating = false;
      this._removing = false;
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
        if (this.updating) throw Object.assign(new Error('InvalidStateError'), { name: 'InvalidStateError' });
        // The append window's start stays under its end, as in a browser.
        if (prop === 'appendWindowStart' && v >= (this._appendWindowEnd || Infinity)) throw new TypeError('appendWindowStart');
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
    v.seeking = false;
    g.round();
    try { sb.abort(); } catch (e) { threw = e.name; }
    t('abort: during a trim it is refused by the browser, as before', sb.removed.length === 1 && threw === 'InvalidStateError' &&
      sb.aborts === 2, `${sb.removed.length} ${threw} ${sb.aborts}`);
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
