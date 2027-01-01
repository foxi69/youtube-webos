/**
 * Caps the memory of the player's SourceBuffers by removing what has already
 * been played. YouTube leaves a long stretch of it there, and Chromium itself
 * clears it only at a far higher limit: on webOS 3 and 4 TVs with 1 GB of
 * memory, webOS closes the app before that.
 *
 * Written in ES5 style, as webOS 3 is Chromium 38.
 */

var DEBUG = false;

// Seconds of already-played media to retain. Seeking back further re-buffers.
var RETAIN_BEHIND_SECS = 30;

// Don't bother removing slivers; each remove() costs an async round trip.
var MIN_TRIM_SECS = 10;

var TRIM_INTERVAL_MS = 5000;

// How long a trim waits at most for the end of a seek, or of a segment that is
// only partly in: a seek that never ends must not let the buffer grow without a
// limit.
var MAX_SEEK_WAIT_MS = 30000;

var mediaSources = [];
var trimming = '__foxtendedTrimming';
var seekSince = '__foxtendedSeekSince'; // on a MediaSource: when its seek was first seen
var skippedTrims = '__foxtendedSkippedTrims'; // on a SourceBuffer: trims left out for a seek
// On a SourceBuffer: when a trim began to wait for the end of a segment, and how
// many did.
var segmentSince = '__foxtendedSegmentSince';
var segmentWaits = '__foxtendedSegmentWaits';

function log() {
  if (!DEBUG) return;
  var args = Array.prototype.slice.call(arguments);
  args.unshift('[BufferLimit]');
  console.info.apply(console, args);
}

/** Find the <video> driving this MediaSource, or null. */
function videoFor(ms) {
  var videos = document.getElementsByTagName('video');
  for (var i = 0; i < videos.length; i++) {
    var v = videos[i];
    if (v.srcObject === ms) return v;
    if (ms.__foxtendedObjectUrl && v.currentSrc === ms.__foxtendedObjectUrl) {
      return v;
    }
  }
  // Single-video fallback: the TV app only ever has one real player.
  if (videos.length === 1 && videos[0].currentTime > 0) {
    return videos[0];
  }
  return null;
}

/** Find the currentTime of the <video> driving this MediaSource. */
function currentTimeFor(ms) {
  var video = videoFor(ms);
  return video ? video.currentTime : -1;
}

function isSeeking(ms) {
  var video = videoFor(ms);
  return !!(video && video.seeking);
}

/**
 * Whether the trims of `ms` are left out now, for a seek of its video. The wait
 * counts from when the seek was first seen, and seeks that follow each other
 * count as one, so it always ends. performance.now(), as the TV's date can be
 * set back meanwhile.
 */
function waitsForSeek(ms) {
  if (!isSeeking(ms)) {
    ms[seekSince] = null;
    return false;
  }
  var t = performance.now();
  if (typeof ms[seekSince] !== 'number') {
    ms[seekSince] = t;
    return true;
  }
  // Up to the round nearest to the limit, as the rounds come a little early or
  // late.
  return t - ms[seekSince] < MAX_SEEK_WAIT_MS - TRIM_INTERVAL_MS / 2;
}

/**
 * Whether only a part of a segment is in: the player sends some in pieces, and
 * Chromium 38 (webOS 3) loses the rest of one when a remove() comes in between.
 * The browser refuses a new timestampOffset just then, so the same value is
 * written back to find out. Not in 'sequence' mode, where that value says when the
 * next segment goes in.
 */
function isMidSegment(sb) {
  if (sb.mode === 'sequence') return false;
  try {
    var offset = sb.timestampOffset;
    sb.timestampOffset = offset;
    return false;
  } catch (e) {
    return !!e && e.name === 'InvalidStateError';
  }
}

function trimSourceBuffer(sb, now, seekWait) {
  // Not while the buffer is busy, nor while calls of the player's are held back: our
  // remove() would queue up behind them and run later as if it were the player's.
  if (sb.updating || sb[queued]) return;

  // Set again below while the wait goes on.
  var since = sb[segmentSince];
  sb[segmentSince] = null;

  var buffered;
  try {
    buffered = sb.buffered;
  } catch {
    return; // buffer was detached mid-iteration
  }
  if (!buffered || buffered.length === 0) return;

  var start = buffered.start(0);
  var safeEnd = now - RETAIN_BEHIND_SECS;

  if (safeEnd - start < MIN_TRIM_SECS) return;

  if (seekWait) {
    sb[skippedTrims] = (sb[skippedTrims] || 0) + 1;
    return;
  }

  // The end of the segment runs the trim (initBufferLimit()), not the next round:
  // on a slow network nearly every round finds one half in.
  if (isMidSegment(sb)) {
    var t = performance.now();
    if (typeof since !== 'number') {
      since = t;
      sb[segmentWaits] = (sb[segmentWaits] || 0) + 1;
    }
    if (t - since < MAX_SEEK_WAIT_MS - TRIM_INTERVAL_MS / 2) {
      sb[segmentSince] = since;
      return;
    }
  }

  try {
    sb[trimming] = true;
    sb.remove(start, safeEnd);
    log('trimmed', start.toFixed(1), '->', safeEnd.toFixed(1));
  } catch (e) {
    sb[trimming] = false;
    log('remove failed', e && e.message);
  }
}

var patchedProtos = [];
var queued = '__foxtendedQueued';
var afterDrain = '__foxtendedAfterDrain';
// On a SourceBuffer: the held-back append the browser had no room for, as
// { error, retry } (waitForRoom()), and how many there were.
var refused = '__foxtendedRefused';
var refusals = '__foxtendedRefusals';

/** The bytes of what appendBuffer was given, in memory of their own. */
function copyOf(data) {
  return ArrayBuffer.isView(data)
    ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
    : data.slice(0);
}

/**
 * Keeps a held-back append that the browser refused because its buffer is full.
 * The player took it for done, so a dropped one would leave a hole in the video:
 * it stays first in the queue and is tried again at the player's next append
 * (refused with the same error while this one waits), after its remove(), and in
 * each round.
 */
function waitForRoom(sb, queue, append, error, retry) {
  if (!append.refused) {
    append.refused = true;
    sb[refusals] = (sb[refusals] || 0) + 1;
  }
  queue.unshift(append);
  sb[refused] = { error: error, retry: retry };
  // A remove() asked behind it goes now: it may make the room. At its end the append
  // is tried again.
  var i = 1;
  while (i < queue.length && !sb.updating) {
    if (!queue[i].frees) {
      i++;
      continue;
    }
    try {
      queue.splice(i, 1)[0]();
    } catch (e) {
      log('held-back call failed', e && e.message);
    }
  }
}

/**
 * abort() while calls of the player's are held back. The player gives up what it was
 * sending (a seek, a new start), and its next piece starts anew: the appends held back,
 * maybe the middle of a segment, go. The writes and removes among them are done, as asked.
 */
function dropHeldAppends(sb, queue, drain) {
  var abort = Object.getPrototypeOf(sb).abort;
  // Ends what runs, a trim too. Refused, it changes nothing here either.
  abort.call(sb);
  for (var i = queue.length - 1; i >= 0; i--) if (queue[i].isAppend) queue.splice(i, 1);
  sb[refused] = null;
  // The source's calls wait for the second abort(), which a source that has ended refuses.
  var after = sb[afterDrain];
  sb[afterDrain] = null;
  drain();
  abort.call(sb);
  if (after) for (i = 0; i < after.length; i++) after[i]();
}

/**
 * Keeps what the player asks of a SourceBuffer while a trim of ours runs (an
 * append, a remove, a timestampOffset...), as it would throw InvalidStateError
 * there, and does it in order once the buffer is idle. While anything is kept,
 * what the player asks next goes behind it, so nothing overtakes. True when
 * `op` was kept, false when the caller is to do it now.
 */
function holdOnBuffer(sb, op) {
  var queue = sb[queued];
  if (!queue) {
    if (!(sb.updating && sb[trimming])) return false;
    queue = sb[queued] = [];
    var drain = function () {
      sb[trimming] = false;
      while (queue.length && !sb.updating) {
        var waited = sb[refused];
        sb[refused] = null;
        var call = queue.shift();
        try {
          call();
          // In at last, at a time the player does not know of: what it asks
          // meanwhile is held back as during a trim.
          if (waited) sb[trimming] = sb.updating;
        } catch (e) {
          if (call.isAppend && e && e.name === 'QuotaExceededError') {
            waitForRoom(sb, queue, call, e, drain);
            break;
          }
          // Any other error the player hears by itself, at its next call.
          log('held-back call failed', e && e.message);
        }
      }
      if (!queue.length) {
        sb.removeEventListener('updateend', drain); // no {once:true} on CR38
        sb[queued] = null;
        delete sb.abort;
      }
      // Then the source's calls held behind these: a write starts no update, so
      // no updateend would run them.
      var after = sb[afterDrain];
      sb[afterDrain] = null;
      if (after) for (var i = 0; i < after.length; i++) after[i]();
    };
    sb.addEventListener('updateend', drain);
    sb.abort = function () { return dropHeldAppends(sb, queue, drain); };
  }
  queue.push(op);
  return true;
}

/**
 * The first SourceBuffer of `ms` that is updating (for a trim of ours, or with
 * `any` for whatever reason), or that still holds back calls of the player's.
 */
function busyBuffer(ms, any) {
  var buffers = ms.sourceBuffers || [];
  for (var i = 0; i < buffers.length; i++) {
    var sb = buffers[i];
    if (sb && ((sb.updating && (any || sb[trimming])) || (sb[queued] && sb[queued].length))) return sb;
  }
  return null;
}

/**
 * The same for a MediaSource, whose endOfStream() and duration throw while any
 * of its buffers is updating: kept when a trim of ours is the reason, and then
 * until every buffer is idle.
 */
function holdOnSource(ms, op) {
  var queue = ms['__foxtendedQueued'];
  // Behind the calls already waiting, so that they go in as they were asked.
  if (queue) {
    queue.push(op);
    return true;
  }
  if (!busyBuffer(ms, false)) return false;
  queue = ms['__foxtendedQueued'] = [op];
  var drain = function () {
    while (queue.length) {
      // Ended or closed meanwhile: the call is dropped, and told so.
      var dropped = ms.readyState !== 'open';
      var sb = dropped ? null : busyBuffer(ms, true);
      if (sb) {
        waitFor(sb);
        return;
      }
      try {
        queue.shift()(dropped);
      } catch (e) {
        log('held-back call failed', e && e.message);
      }
    }
    ms['__foxtendedQueued'] = null;
  };
  var waitFor = function (sb) {
    var fired = false;
    var onDone = function () {
      if (fired) return;
      fired = true;
      sb.removeEventListener('updateend', onDone);
      ms.removeEventListener('sourceclose', onDone);
      drain();
    };
    // An idle buffer with calls still held: its drain runs them in this
    // updateend, which a listener added now would not hear.
    if (sb.updating) sb.addEventListener('updateend', onDone);
    else (sb[afterDrain] || (sb[afterDrain] = [])).push(onDone);
    // A source taken off its video ends no update: the calls are dropped then.
    ms.addEventListener('sourceclose', onDone);
  };
  drain();
  return true;
}

/**
 * Lets a write that throws InvalidStateError while a buffer is updating (a
 * SourceBuffer's timestampOffset and append window, a MediaSource's duration)
 * wait like a call, by `hold`; it reads back as written meanwhile. Not on
 * Chromium 38 (webOS 3), which has these on the instances, where they cannot be
 * replaced.
 */
function patchSetter(proto, prop, hold) {
  var desc = Object.getOwnPropertyDescriptor(proto, prop);
  if (!desc || !desc.get || !desc.set || !desc.configurable) return;
  var held = '__foxtendedHeld_' + prop; // [the last value written, writes kept]
  Object.defineProperty(proto, prop, {
    configurable: true,
    enumerable: desc.enumerable,
    get: function () {
      return this[held] ? this[held][0] : desc.get.call(this);
    },
    set: function (value) {
      var self = this;
      var kept = hold(self, function (dropped) {
        if (--self[held][1] === 0) self[held] = null;
        if (!dropped) desc.set.call(self, value);
      });
      if (!kept) desc.set.call(self, value);
      else self[held] = [value, (self[held] ? self[held][1] : 0) + 1];
    }
  });
}

/**
 * Patches the calls and writes of a SourceBuffer, so that one landing while our
 * remove() runs waits instead of throwing. The prototype is taken from the
 * instance, as Chromium 38 (webOS 3) has no global `SourceBuffer`. Every
 * prototype once, not only the first: off 1x the audio buffer is a stand-in of
 * the playback speed's (speed/mse-hook.js).
 */
function patchAppend(sb) {
  var proto = Object.getPrototypeOf ? Object.getPrototypeOf(sb) : sb.__proto__;
  if (!proto || typeof proto.appendBuffer !== 'function') {
    log('could not resolve SourceBuffer prototype; append deferral disabled');
    return;
  }
  if (patchedProtos.indexOf(proto) !== -1) return;

  patchedProtos.push(proto);
  patchSetter(proto, 'timestampOffset', holdOnBuffer);
  patchSetter(proto, 'appendWindowStart', holdOnBuffer);
  patchSetter(proto, 'appendWindowEnd', holdOnBuffer);

  var origAppend = proto.appendBuffer;
  proto.appendBuffer = function (data) {
    var self = this;
    if (self[refused] && !self.updating) self[refused].retry();
    if (self[refused]) throw self[refused].error;
    var append = function () { origAppend.call(self, data); };
    append.isAppend = true;
    if (holdOnBuffer(self, append)) {
      // The player may use its memory again once this returns.
      data = copyOf(data);
      return;
    }
    self[trimming] = false;
    return origAppend.call(self, data);
  };

  // The player's own remove() while ours runs waits for it the same way.
  var origRemove = proto.remove;
  if (typeof origRemove === 'function') {
    proto.remove = function (start, end) {
      var self = this;
      var remove = function () { return origRemove.call(self, start, end); };
      remove.frees = true;
      // Not behind an append that waits for room: this may be what makes it.
      if (!self[refused] && holdOnBuffer(self, remove)) return;
      return remove();
    };
  }

  log('appendBuffer patched via instance prototype');
}

/**
 * endOfStream(), or a duration written, waits for the end of our remove() when
 * it comes while that runs.
 */
function patchEndOfStream() {
  patchSetter(MediaSource.prototype, 'duration', holdOnSource);
  var origEnd = MediaSource.prototype.endOfStream;
  if (typeof origEnd !== 'function') return;
  MediaSource.prototype.endOfStream = function () {
    var ms = this;
    var args = arguments;
    if (holdOnSource(ms, function (dropped) { if (!dropped) origEnd.apply(ms, args); })) return;
    return origEnd.apply(ms, args);
  };
}

function tick() {
  for (var i = mediaSources.length - 1; i >= 0; i--) {
    var ms = mediaSources[i];

    if (ms.readyState === 'closed') {
      mediaSources.splice(i, 1); // player tore this one down
      continue;
    }
    // In every round, also one with nothing to trim, so that the end of a seek
    // is not missed.
    var seekWait = waitsForSeek(ms);
    if (ms.readyState !== 'open') continue;

    var now = currentTimeFor(ms);
    var buffers = ms.sourceBuffers;
    for (var j = 0; j < buffers.length; j++) {
      var waiting = buffers[j][refused];
      if (waiting && !buffers[j].updating) waiting.retry();
      if (now > RETAIN_BEHIND_SECS) trimSourceBuffer(buffers[j], now, seekWait);
    }
  }
}

export function initBufferLimit(options) {
  if (typeof MediaSource === 'undefined' || !MediaSource.prototype.addSourceBuffer) {
    return;
  }

  options = options || {};
  if (options.retainBehindSecs) RETAIN_BEHIND_SECS = options.retainBehindSecs;
  if (options.minTrimSecs) MIN_TRIM_SECS = options.minTrimSecs;
  if (options.trimIntervalMs) TRIM_INTERVAL_MS = options.trimIntervalMs;

  patchEndOfStream();

  // Track MediaSources so we can reach their SourceBuffers later.
  var origAdd = MediaSource.prototype.addSourceBuffer;
  MediaSource.prototype.addSourceBuffer = function (mime) {
    var sb = origAdd.call(this, mime);
    var ms = this;
    if (mediaSources.indexOf(ms) === -1) mediaSources.push(ms);
    patchAppend(sb);
    // Runs a trim that waits for the end of a segment. Added before the player has
    // the buffer, so that it comes before the player's own updateend listener, which
    // sends the next segment. Not on a source that has ended meanwhile: a trim would
    // open it again. Guarded, as an error here would leave the player no buffer.
    if (typeof sb.addEventListener === 'function') {
      sb.addEventListener('updateend', function () {
        if (typeof sb[segmentSince] !== 'number' || ms.readyState !== 'open') return;
        trimSourceBuffer(sb, currentTimeFor(ms), waitsForSeek(ms));
      });
    }
    return sb;
  };

  // For the console: __foxtendedBufferStats() shows the buffers while a video
  // plays. `behind` stays near RETAIN_BEHIND_SECS; `skippedTrims` counts the trims
  // left out for a seek, `segmentWaits` those that waited for the end of a
  // segment, `refusals` the held-back appends there was no room for at first.
  window.__foxtendedBufferStats = function () {
    var out = [];
    for (var i = 0; i < mediaSources.length; i++) {
      var ms = mediaSources[i];
      var now = currentTimeFor(ms);
      for (var j = 0; j < ms.sourceBuffers.length; j++) {
        var sb = ms.sourceBuffers[j];
        var b = sb.buffered;
        if (!b || !b.length) continue;
        out.push({
          state: ms.readyState,
          currentTime: +now.toFixed(1),
          start: +b.start(0).toFixed(1),
          end: +b.end(b.length - 1).toFixed(1),
          behind: +(now - b.start(0)).toFixed(1),
          ahead: +(b.end(b.length - 1) - now).toFixed(1),
          seeking: isSeeking(ms),
          skippedTrims: sb[skippedTrims] || 0,
          segmentWaits: sb[segmentWaits] || 0,
          refusals: sb[refusals] || 0
        });
      }
    }
    return { appendPatched: patchedProtos.length > 0, buffers: out };
  };

  // Remember the blob URL so we can match a MediaSource to its <video>.
  if (typeof URL !== 'undefined' && URL.createObjectURL) {
    var origCreate = URL.createObjectURL;
    URL.createObjectURL = function (obj) {
      var url = origCreate.call(URL, obj);
      if (typeof MediaSource !== 'undefined' && obj instanceof MediaSource) {
        obj.__foxtendedObjectUrl = url;
      }
      return url;
    };
  }

  setInterval(tick, TRIM_INTERVAL_MS);
  log('installed, retaining', RETAIN_BEHIND_SECS, 'sec behind');
}
