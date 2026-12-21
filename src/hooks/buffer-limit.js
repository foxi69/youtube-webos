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

var mediaSources = [];
var trimming = '__foxtendedTrimming';

function log() {
  if (!DEBUG) return;
  var args = Array.prototype.slice.call(arguments);
  args.unshift('[BufferLimit]');
  console.info.apply(console, args);
}

/** Find the currentTime of the <video> driving this MediaSource. */
function currentTimeFor(ms) {
  var videos = document.getElementsByTagName('video');
  for (var i = 0; i < videos.length; i++) {
    var v = videos[i];
    if (v.srcObject === ms) return v.currentTime;
    if (ms.__foxtendedObjectUrl && v.currentSrc === ms.__foxtendedObjectUrl) {
      return v.currentTime;
    }
  }
  // Single-video fallback: the TV app only ever has one real player.
  if (videos.length === 1 && videos[0].currentTime > 0) {
    return videos[0].currentTime;
  }
  return -1;
}

function trimSourceBuffer(sb, now) {
  // JS is single-threaded, so checking `updating` and calling `remove()` in the
  // same synchronous block means the player cannot slip an append in between.
  if (sb.updating) return;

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

  try {
    sb[trimming] = true;
    sb.remove(start, safeEnd);
    log('trimmed', start.toFixed(1), '->', safeEnd.toFixed(1));
  } catch (e) {
    sb[trimming] = false;
    log('remove failed', e && e.message);
  }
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
var patchedProtos = [];

/** The first SourceBuffer of `ms` that is updating: ours only (a trim), or any. */
function busyBuffer(ms, any) {
  var buffers = ms.sourceBuffers || [];
  for (var i = 0; i < buffers.length; i++) {
    var sb = buffers[i];
    if (sb && sb.updating && (any || sb[trimming])) return sb;
  }
  return null;
}

/** `sb` itself while it is updating: for a trim of ours only, or for anything. */
function busySelf(sb, any) {
  return sb.updating && (any || sb[trimming]) ? sb : null;
}

/**
 * A property whose write throws InvalidStateError while a buffer is updating
 * (a SourceBuffer's timestampOffset and append window, a MediaSource's
 * duration): written while a trim of ours runs it is kept, read back as
 * written, and set once nothing updates any more. That is before an append
 * held back after it, whose listener is the later one.
 * Chromium 38 (webOS 3) has these on the instances, where they cannot be
 * replaced: there such a write still throws.
 */
function patchSetter(proto, prop, busy) {
  var desc = Object.getOwnPropertyDescriptor(proto, prop);
  if (!desc || !desc.get || !desc.set || !desc.configurable) return;
  var held = '__foxtendedHeld_' + prop;
  Object.defineProperty(proto, prop, {
    configurable: true,
    enumerable: desc.enumerable,
    get: function () {
      return Object.prototype.hasOwnProperty.call(this, held) ? this[held] : desc.get.call(this);
    },
    set: function (value) {
      var self = this;
      var waiting = Object.prototype.hasOwnProperty.call(self, held);
      if (!waiting && !busy(self, false)) {
        desc.set.call(self, value);
        return;
      }
      self[held] = value; // the last one written wins
      if (waiting) return;
      var retry = function () {
        var sb = busy(self, true);
        if (sb) {
          var onDone = function () {
            sb.removeEventListener('updateend', onDone);
            retry();
          };
          sb.addEventListener('updateend', onDone);
          return;
        }
        var last = self[held];
        delete self[held];
        try {
          desc.set.call(self, last);
        } catch (e) {
          log('deferred ' + prop + ' failed', e && e.message);
        }
      };
      retry();
    }
  });
}

function patchAppend(sb) {
  var proto = Object.getPrototypeOf ? Object.getPrototypeOf(sb) : sb.__proto__;
  if (!proto || typeof proto.appendBuffer !== 'function') {
    log('could not resolve SourceBuffer prototype; append deferral disabled');
    return;
  }
  if (patchedProtos.indexOf(proto) !== -1) return;

  patchedProtos.push(proto);
  patchSetter(proto, 'timestampOffset', busySelf);
  patchSetter(proto, 'appendWindowStart', busySelf);
  patchSetter(proto, 'appendWindowEnd', busySelf);
  var origAppend = proto.appendBuffer;

  proto.appendBuffer = function (data) {
    var self = this;
    if (self.updating && self[trimming]) {
      var onDone = function () {
        // The player's own updateend listener runs first and may append: then
        // ours waits for that one to finish, instead of throwing
        // InvalidStateError and dropping the data (from #129).
        // ponytail: the held-back piece then goes in after the player's newer
        // one(s), and only once the player leaves an updateend without an
        // append; lost outright before. Re-queue it ahead of the player's if
        // an old TV shows gaps.
        if (self.updating) return;
        self.removeEventListener('updateend', onDone); // no {once:true} on CR38
        self[trimming] = false;
        try {
          origAppend.call(self, data);
        } catch (e) {
          log('deferred append failed', e && e.message);
        }
      };
      self.addEventListener('updateend', onDone);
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
      if (self.updating && self[trimming]) {
        var onDone = function () {
          if (self.updating) return;
          self.removeEventListener('updateend', onDone);
          try {
            origRemove.call(self, start, end);
          } catch (e) {
            log('deferred remove failed', e && e.message);
          }
        };
        self.addEventListener('updateend', onDone);
        return;
      }
      return origRemove.call(self, start, end);
    };
  }

  log('appendBuffer patched via instance prototype');
}

/**
 * endOfStream() throws InvalidStateError while any SourceBuffer is updating:
 * called while our remove() runs (the last piece is in, the trim is under way)
 * it waits for that remove. So does a duration written then (patchSetter).
 */
function patchEndOfStream() {
  patchSetter(MediaSource.prototype, 'duration', busyBuffer);
  var origEnd = MediaSource.prototype.endOfStream;
  if (typeof origEnd !== 'function') return;
  MediaSource.prototype.endOfStream = function () {
    var ms = this;
    var args = arguments;
    // Held back only for a trim of ours: without one the call is the player's
    // own business, an InvalidStateError included.
    if (!busyBuffer(ms, false)) return origEnd.apply(ms, args);
    // Once held back it waits for every buffer: the one the player appends to
    // meanwhile too, or the call would throw with nobody to hear it.
    var retry = function () {
      if (ms.readyState !== 'open') return; // closed meanwhile: nothing to end
      var sb = busyBuffer(ms, true);
      if (!sb) {
        try {
          origEnd.apply(ms, args);
        } catch (e) {
          log('deferred endOfStream failed', e && e.message);
        }
        return;
      }
      var onDone = function () {
        sb.removeEventListener('updateend', onDone);
        retry();
      };
      sb.addEventListener('updateend', onDone);
    };
    retry();
  };
}

function tick() {
  for (var i = mediaSources.length - 1; i >= 0; i--) {
    var ms = mediaSources[i];

    if (ms.readyState === 'closed') {
      mediaSources.splice(i, 1); // player tore this one down
      continue;
    }
    if (ms.readyState !== 'open') continue;

    var now = currentTimeFor(ms);
    if (now <= RETAIN_BEHIND_SECS) continue;

    var buffers = ms.sourceBuffers;
    for (var j = 0; j < buffers.length; j++) {
      trimSourceBuffer(buffers[j], now);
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
    if (mediaSources.indexOf(this) === -1) mediaSources.push(this);
    patchAppend(sb);
    return sb;
  };

  // On-device verification: run __foxtendedBufferStats() in the console while a
  // video plays. `behind` should hold near RETAIN_BEHIND_SECS instead of
  // climbing with playback position.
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
          ahead: +(b.end(b.length - 1) - now).toFixed(1)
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