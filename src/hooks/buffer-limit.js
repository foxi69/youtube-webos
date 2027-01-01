/**
 * Caps MSE SourceBuffer memory by evicting already-played data.
 *
 * The YouTube TV player leaves a large read-behind window in the SourceBuffer.
 * On webOS 3/4 hardware (Chromium 38/53, ~1GB total RAM) that window plus the
 * read-ahead can push the web process past what LG's memory manager tolerates,
 * which kills the app with the "restarting to free memory" toast.
 *
 * Chromium only garbage-collects a SourceBuffer once it hits its own internal
 * ceiling (150MB video / 12MB audio on these builds). We trim well below that.
 *
 * Written ES5-style on purpose: no addEventListener option bags, no arrow
 * functions in hot paths -- webOS 3 is Chromium 38.
 */

var DEBUG = false;

// Seconds of already-played media to retain. Seeking back further re-buffers.
var RETAIN_BEHIND_SECS = 30;

// Don't bother removing slivers; each remove() costs an async round trip.
var MIN_TRIM_SECS = 10;

var TRIM_INTERVAL_MS = 5000;

// While its video seeks, a MediaSource is not trimmed, but for no longer than
// this: a seek that never ends must not let the buffer grow without a limit. The
// same for a SourceBuffer with only a part of a segment in it.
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
 * Whether the trims of `ms` are left out now, for a seek of its video. Asked in
 * each round, and where a segment ends that a trim waited for. The wait counts
 * from the first time that saw the seek, and seeks that follow each other with
 * no look in between count as one, so it always ends.
 * performance.now(), as the TV's date can be set back meanwhile.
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
  // Up to the round nearest to the limit: the rounds are a few ms early or
  // late, and one at 29.99 s would otherwise wait for the next, at 35 s.
  return t - ms[seekSince] < MAX_SEEK_WAIT_MS - TRIM_INTERVAL_MS / 2;
}

/**
 * Whether only a part of a segment is in: the player sends some in pieces.
 * Chromium 38 (webOS 3) loses the rest of it when a remove() comes in between, up
 * to the next keyframe, and the picture stands at that hole. A browser has no
 * property for it, but refuses a new timestampOffset just then: the same value is
 * written back, which changes nothing when it is taken. Not so in 'sequence' mode,
 * where it says at what time the next segment goes in: it is not asked there
 * (YouTube's player leaves the mode at 'segments').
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
  // JS is single-threaded, so checking `updating` and calling `remove()` in the
  // same synchronous block means the player cannot slip an append in between.
  // `updating` is false a moment before updateend: calls of the player's can
  // still be held back then, and our remove() would queue up behind them and run
  // later as if it were the player's. A player that keeps the queue filled
  // without a pause puts the trim off for that long; the first round after it trims.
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
 * A held-back append that the browser refused as its buffer is full. The player
 * took it for done when it asked, and only an error thrown at appendBuffer()
 * tells it otherwise (then it asks again later, and loads less ahead). Dropped,
 * the piece was missing for good and the picture stood at the hole. So it stays
 * first in the queue, and goes in once there is room: the browser makes some
 * itself, from what has been played. Tried again at the player's next append,
 * which is refused with the same error while this one waits, after its remove(),
 * and in each round.
 */
function waitForRoom(sb, queue, append, error, retry) {
  if (!append.refused) {
    append.refused = true;
    sb[refusals] = (sb[refusals] || 0) + 1;
  }
  queue.unshift(append);
  // With bytes of their own, it and those behind it, which wait as long: the player
  // may use its memory again by then.
  queue.forEach(function (call) { if (call.keep) call.keep(); });
  sb[refused] = { error: error, retry: retry };
  // A remove() asked behind it goes now, as one asked from here on does: it may be
  // what makes the room. At its end the piece is tried again, then the next one goes.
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
  for (var i = queue.length - 1; i >= 0; i--) if (queue[i].keep) queue.splice(i, 1);
  sb[refused] = null;
  drain();
  return abort.call(sb);
}

/**
 * What the player asks of a SourceBuffer while a trim of ours runs (an append,
 * a remove, a timestampOffset...) throws InvalidStateError there. It is kept
 * instead, and done in the order it was asked once the buffer is idle: an
 * append makes the buffer busy again, and the rest waits for its end.
 * While anything is kept, what the player asks in its own updateend listener
 * (which runs before ours) goes behind it, so nothing overtakes.
 * True when `op` was kept; false when the caller is to do it now.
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
          if (call.keep && e && e.name === 'QuotaExceededError') {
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
      // The source's calls held behind these go on: to the update one of them
      // started, or in now (a write starts none, so no updateend would say so).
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
 * The first SourceBuffer of `ms` that is updating (ours only, a trim, or any),
 * or that still holds back calls of the player's: those go in when its drain
 * runs, and the source's calls were asked after them.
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
 * The same for a MediaSource, whose endOfStream() and duration throw while
 * any of its buffers is updating: kept only for a trim of ours (without one
 * the call is the player's own business, an InvalidStateError included), and
 * then until every buffer is idle, the one the player appends to meanwhile
 * too, or the call would throw with nobody to hear it.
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
 * A property whose write throws InvalidStateError while a buffer is updating
 * (a SourceBuffer's timestampOffset and append window, a MediaSource's
 * duration): kept by `hold` like a call, and read back as written meanwhile.
 * Chromium 38 (webOS 3) has these on the instances, where they cannot be
 * replaced: there such a write still throws.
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
 * webOS 3 (Chromium 38) does not expose the `SourceBuffer` interface object as
 * a global, so we cannot touch `SourceBuffer.prototype` directly. Instances
 * exist regardless, so we lift the prototype off the first one we're handed.
 *
 * Without this, an append landing while our remove() is in flight throws
 * InvalidStateError and playback stalls.
 *
 * Every prototype is patched once, not only the first one seen: off 1x the
 * playback speed hands out a stand-in for the audio SourceBuffer
 * (speed/mse-hook.js), and when that came first the real ones stayed
 * unguarded.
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
    var own = false;
    append.keep = function () {
      if (!own) data = copyOf(data);
      own = true;
    };
    if (holdOnBuffer(self, append)) return;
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
 * endOfStream() called while our remove() runs (the last piece is in, the
 * trim is under way) waits for it; so does a duration written then.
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
    // In every round, also one with nothing to trim: the end of a seek seen
    // only there must not leave its start behind for the next one.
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
    // A trim that waits for the end of a segment. Added before the player has the
    // buffer, so that it runs before the player sends the next segment from its own
    // updateend listener; that one is held back then, as during any trim. Not on a
    // source that has ended meanwhile: a trim would open it again. Without a listener
    // it is left to the next round: an error here would leave the player no buffer.
    if (typeof sb.addEventListener === 'function') {
      sb.addEventListener('updateend', function () {
        if (typeof sb[segmentSince] !== 'number' || ms.readyState !== 'open') return;
        trimSourceBuffer(sb, currentTimeFor(ms), waitsForSeek(ms));
      });
    }
    return sb;
  };

  // On-device verification: run __foxtendedBufferStats() in the console while a
  // video plays. `behind` should hold near RETAIN_BEHIND_SECS instead of
  // climbing with playback position. `skippedTrims` counts the trims left out
  // because the video was seeking, `segmentWaits` those that waited for the end of
  // a segment, `refusals` the held-back appends the TV had no room for at first.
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
