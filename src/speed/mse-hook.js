/**
 * Playback speed on webOS. There video.playbackRate does nothing for a video
 * fed through MediaSource, as YouTube's are: the hardware player always runs at
 * 1x. So the speed is put into the media itself, before the TV gets it:
 *
 * - Video: the clock in the file's header is rewritten, so the same pictures
 *   last a shorter or longer time (containers.js).
 * - Time: currentTime, duration, buffered and seekable are converted back to
 *   the video's own time, so YouTube's player, the seek bar and SponsorBlock
 *   notice nothing (attachElementShim below).
 * - Audio: it is taken out of the stream, decoded, stretched with its pitch
 *   kept, and played through Web Audio in step with the picture
 *   (audio-engine.js, wsola.js; legacy-decoder.js on TVs without WebCodecs).
 *
 * At 1x the stream passes through untouched. src/playback-speed.js sets the
 * speed. With Quick speed change on, the speed of the video that plays can be
 * changed in the stream it has (changeSpeed below, in-place.js).
 */
import {
  classifyMp4,
  rewriteInitTimescale,
  parseInitInfo,
  audioConfigFromInit,
  demuxFragments,
  parseBoxes,
  classifyWebm,
  rewriteTimecodeScale,
  findTimecodeScale,
  audioConfigFromWebmInit,
  demuxClusters,
  parseElements,
  onlyInit,
  startsSegment
} from './containers.js';
import { UpdateGate, SilentTrack, findAccessor, invalidState } from './in-place.js';
import { silenceFor } from './silence.js';
import { CustomEventTarget } from '../custom-event-target';

export const SUPPORTED_SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export function isSupportedSpeed(speed) {
  return SUPPORTED_SPEEDS.includes(speed);
}

export class SpeedTimeMap {
  constructor(speed) {
    this._speed = 1;
    this.speed = speed;
    // While the speed changes in place: what the element says meanwhile (attachElementShim).
    this.frozen = null;
  }

  get speed() {
    return this._speed;
  }

  set speed(value) {
    if (!isSupportedSpeed(value)) {
      throw new TypeError(`Unsupported speed: ${value}`);
    }
    this._speed = value;
  }

  toElement(t) {
    return t / this._speed;
  }

  toContent(t) {
    return t * this._speed;
  }

  mapRanges(ranges, direction) {
    const mapFn =
      direction === 'toContent'
        ? (t) => this.toContent(t)
        : (t) => this.toElement(t);
    return {
      length: ranges.length,
      start(i) {
        if (i < 0 || i >= this.length)
          throw new RangeError('Index out of bounds');
        return mapFn(ranges.start(i));
      },
      end(i) {
        if (i < 0 || i >= this.length)
          throw new RangeError('Index out of bounds');
        return mapFn(ranges.end(i));
      }
    };
  }
}

function attachElementShim(el, timeMap, { onRateRequest }) {
  const originals = {};

  const defineProp = (prop, get, set) => {
    let proto = el;
    let desc;
    while (proto && !(desc = Object.getOwnPropertyDescriptor(proto, prop))) {
      proto = Object.getPrototypeOf(proto);
    }
    if (desc) {
      originals[prop] = desc;
      const newDesc = {
        configurable: true,
        enumerable: true,
        get: get
          ? function () {
            return get.call(this, desc.get);
          }
          : function () {
            return desc.get.call(this);
          }
      };
      if (set) {
        newDesc.set = function (val) {
          set.call(this, val, desc.set);
        };
      }
      Object.defineProperty(el, prop, newDesc);
    }
  };

  const mapRanges = (ranges) => ({
    length: ranges.length,
    start: (i) => timeMap.toContent(ranges.start(i)),
    end: (i) => timeMap.toContent(ranges.end(i))
  });

  // While the speed changes the element stands at `frozen.at`, and a jump only
  // moves that. Once the new speed is in (`ready`) the jump is made.
  defineProp(
    'currentTime',
    function (origGet) {
      return timeMap.frozen ? timeMap.frozen.at : timeMap.toContent(origGet.call(this));
    },
    function (val, origSet) {
      const { frozen } = timeMap;
      if (frozen) {
        frozen.at = Number(val);
        if (!frozen.ready) return;
        frozen.moved = true;
      }
      origSet.call(this, timeMap.toElement(val));
    }
  );

  defineProp('duration', function (origGet) {
    if (timeMap.frozen) return timeMap.frozen.length;
    const d = origGet.call(this);
    return isNaN(d) ? d : timeMap.toContent(d);
  });

  defineProp('buffered', function (origGet) {
    return mapRanges(origGet.call(this));
  });

  // Chromium up to 86 goes to the end of the shorter video first, late in one.
  defineProp('ended', function (origGet) {
    return !timeMap.frozen && origGet.call(this);
  });

  defineProp('seekable', function (origGet) {
    return mapRanges(origGet.call(this));
  });

  defineProp(
    'playbackRate',
    function () {
      return timeMap.speed;
    },
    function (val, _origSet) {
      if (onRateRequest) onRateRequest(val);
    }
  );

  const initialSrc = el.src;

  defineProp('src', null, function (val, origSet) {
    origSet.call(this, val);
    if (val !== initialSrc) {
      detach();
    }
  });

  let detached = false;
  function detach() {
    if (detached) return;
    detached = true;
    for (const prop of Object.keys(originals)) {
      // Without the own property the prototype's is back.
      delete el[prop];
    }
  }

  return { detach, isAttached: () => !detached };
}

/**
 * canChange: whether the playback being set up is to be one whose speed can be
 * changed in place; refuses(audioType, videoType, speed): the formats that are
 * not for that speed; onChangeLost: that playback cannot go on after a change.
 */
export function installMseHook(
  win,
  {
    getSpeed, createAudioSink, onRateRequest, onError, onNativeAudio, onSinkClosed,
    canChange = () => false, refuses = () => false, onChangeLost = () => { }
  }
) {
  const origAddSourceBuffer = win.MediaSource.prototype.addSourceBuffer;
  const origCreateObjectURL = win.URL.createObjectURL;
  const origRevokeObjectURL = win.URL.revokeObjectURL;
  const origSrcDesc = Object.getOwnPropertyDescriptor(
    win.HTMLMediaElement.prototype,
    'src'
  );

  const sessions = new WeakMap();
  const urlToMs = new Map();
  const msToEl = new WeakMap();
  const elToMs = new WeakMap();
  const elToShim = new WeakMap();
  // The speed of each MediaSource, decided at its first addSourceBuffer and
  // kept even when it is 1: a later change must not turn half of its
  // SourceBuffers into fakes.
  const decided = new WeakMap();

  // Two shims on one element would apply the speed twice: a live one of the
  // same session stays, one of another session is replaced.
  function attach(el, session) {
    const cur = elToShim.get(el);
    if (cur && cur.session === session && cur.shim.isAttached()) return;
    if (cur && cur.shim.isAttached()) cur.shim.detach();
    const shim = attachElementShim(el, session.timeMap, { onRateRequest });
    elToShim.set(el, { shim, session });
  }

  win.URL.createObjectURL = function (obj) {
    const url = origCreateObjectURL.call(this, obj);
    if (obj instanceof win.MediaSource) {
      urlToMs.set(url, obj);
    }
    return url;
  };

  // Don't keep every MediaSource (and its audio engine) alive for the session.
  win.URL.revokeObjectURL = function (url) {
    urlToMs.delete(url);
    return origRevokeObjectURL.call(this, url);
  };

  if (origSrcDesc) {
    Object.defineProperty(win.HTMLMediaElement.prototype, 'src', {
      get() {
        return origSrcDesc.get.call(this);
      },
      set(val) {
        const ms = urlToMs.get(val);
        elToMs.delete(this);
        if (ms) {
          msToEl.set(ms, this);
          elToMs.set(this, ms);
          const session = sessions.get(ms);
          if (session && session.speed !== 1) attach(this, session);
        }
        origSrcDesc.set.call(this, val);
      }
    });
  }

  win.MediaSource.prototype.addSourceBuffer = function (mime) {
    if (!decided.has(this)) {
      decided.set(this, getSpeed());
      // At 1x the native audio plays: the engine of the MediaSource before must
      // stop now, or both are heard.
      if (decided.get(this) === 1.0 && onNativeAudio) onNativeAudio();
    }
    const speed = decided.get(this);
    let session = sessions.get(this);
    if (speed === 1.0 && !session && !canChange()) {
      return origAddSourceBuffer.call(this, mime);
    }

    const isVideo = mime.startsWith('video/');
    const isAudio = mime.startsWith('audio/');

    if (!session) {
      session = {
        ms: this,
        speed,
        audio: null,
        video: null,
        sink: null,
        timeMap: new SpeedTimeMap(speed),
        // For a change in place only (changeSpeed).
        quick: canChange(),
        changing: false,
        // Ends the change that runs with an error.
        drop: null,
        // The length of the video (its own seconds) that a change has to keep (keepLength).
        length: null,
        // Where YouTube's pieces go after the change that runs (placesOf).
        places: null,
        // The audio SourceBuffer of the TV, when the playback began at 1x, its type and
        // init, the gates of both, and the silence in the audio's.
        native: null,
        nativeType: null,
        nativeInit: null,
        nativeGate: null,
        videoGate: null,
        silent: null,
        // What YouTube sent last.
        videoType: null,
        videoInit: null,
        audioType: null,
        audioInit: null
      };
      sessions.set(this, session);
      patchMediaSource(this, session);
      // The player let the video go: its engine ends too. Not at a page change,
      // as the video can play on behind another page.
      if (onSinkClosed || session.quick) {
        const ended = session;
        this.addEventListener('sourceclose', () => {
          if (ended.silent) ended.silent.close();
          if (ended.drop) ended.drop(new Error('the playback ended'));
          if (ended.sink && onSinkClosed) onSinkClosed(ended.sink);
        });
      }

      const el = msToEl.get(this);
      if (el && speed !== 1) attach(el, session);
    }

    if (isVideo) {
      const realSb = origAddSourceBuffer.call(this, mime);
      if (session.quick) session.videoGate = new UpdateGate(win, realSb);
      patchVideoSourceBuffer(realSb, mime, session, onError);
      session.video = realSb;
      session.videoType = mime;
      return realSb;
    } else if (isAudio) {
      session.audioType = mime;
      if (speed === 1.0) {
        const realSb = origAddSourceBuffer.call(this, mime);
        session.native = realSb;
        session.nativeType = mime;
        session.nativeGate = new UpdateGate(win, realSb);
        patchNativeAudio(realSb, session);
        return realSb;
      }
      const sink = createAudioSink({
        speed,
        element: msToEl.get(this) || null
      });
      session.sink = sink;
      session.audio = new FakeAudioSourceBuffer(win, mime, speed, sink, onError, session);
      return session.audio;
    } else {
      return origAddSourceBuffer.call(this, mime);
    }
  };

  // The TV's own duration of this MediaSource.
  let durationOf = null;

  function patchMediaSource(ms, session) {
    let origDurationDesc = Object.getOwnPropertyDescriptor(ms, 'duration');
    if (!origDurationDesc) {
      origDurationDesc = Object.getOwnPropertyDescriptor(
        win.MediaSource.prototype,
        'duration'
      );
    }
    if (origDurationDesc) {
      durationOf = origDurationDesc;
      Object.defineProperty(ms, 'duration', {
        get() {
          if (session.changing) return session.timeMap.frozen.length;
          const val = origDurationDesc.get.call(this);
          return isNaN(val) ? val : val * session.speed;
        },
        set(val) {
          if (session.changing) {
            session.timeMap.frozen.length = val;
            return;
          }
          session.length = null;
          afterSilence(session, () => { origDurationDesc.set.call(this, val / session.speed); });
        }
      });
    }
    if (session.quick && typeof ms.endOfStream === 'function') {
      ms.endOfStream = function (...args) {
        // The jump after a change has YouTube look at its buffers again.
        if (session.changing) return;
        const { endOfStream } = win.MediaSource.prototype;
        afterSilence(session, () => { endOfStream.apply(this, args); });
      };
    }

    let origSourceBuffersDesc = Object.getOwnPropertyDescriptor(
      ms,
      'sourceBuffers'
    );
    if (!origSourceBuffersDesc) {
      origSourceBuffersDesc = Object.getOwnPropertyDescriptor(
        win.MediaSource.prototype,
        'sourceBuffers'
      );
    }
    if (origSourceBuffersDesc) {
      Object.defineProperty(ms, 'sourceBuffers', {
        get() {
          const realSbList = origSourceBuffersDesc.get.call(this);
          // With a SourceBuffer of the TV for the audio too, that is the one YouTube has.
          const fake = session.native ? null : session.audio;
          const list = {
            length: realSbList.length + (fake ? 1 : 0),
            item(idx) {
              if (idx < realSbList.length) return realSbList.item(idx);
              if (idx === realSbList.length && fake)
                return fake;
              return undefined;
            }
          };
          for (let i = 0; i < realSbList.length; i++) {
            list[i] = realSbList[i];
          }
          if (fake) {
            list[realSbList.length] = fake;
          }
          return list;
        }
      });
    }
  }

  /**
   * Does what the TV refuses while a SourceBuffer updates, once the silent track is not. It then
   * waits for the video too: YouTube may have gone on with that meanwhile.
   */
  function afterSilence(session, act) {
    if (!session.silent) {
      act();
      return;
    }
    session.silent.afterwards(() => {
      if (session.videoGate.busy()) return false;
      // Told twice, the end is there already.
      if (session.ms.readyState !== 'open') return true;
      try {
        act();
      } catch (e) {
        console.warn('[PlaybackSpeed] What YouTube asked for was refused:', e);
      }
      return true;
    });
  }

  function looksLikeInitStart(u8) {
    if (
      u8.length >= 4 &&
      u8[0] === 0x1a &&
      u8[1] === 0x45 &&
      u8[2] === 0xdf &&
      u8[3] === 0xa3
    )
      return true;
    if (u8.length >= 8) {
      const t = String.fromCharCode(u8[4], u8[5], u8[6], u8[7]);
      return t === 'ftyp' || t === 'moov';
    }
    return false;
  }

  /**
   * The bytes appendBuffer was given, to read and not to write: a view on the
   * caller's own memory. new Uint8Array(view) would copy every piece of video,
   * and misreads a DataView or a Uint16Array.
   */
  function bytesOf(data) {
    return ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
  }

  function patchVideoSourceBuffer(sb, mime, session, onError) {
    const gate = session.videoGate;
    // The prototype's appendBuffer, looked up at each call: the buffer limit
    // (hooks/buffer-limit.js) patches it only once it is handed this
    // SourceBuffer, and its wait during a trim must apply here too.
    const proto = Object.getPrototypeOf(sb);
    const kept = sb.appendBuffer;
    const origAppendBuffer = function (data) {
      const own = proto && proto.appendBuffer;
      return (typeof own === 'function' ? own : kept).call(this, data);
    };
    // remove and the converted properties too: the limit holds them back as well.
    const keptRemove = sb.remove;
    const origRemove = function (start, end) {
      const own = proto && proto.remove;
      return (typeof own === 'function' ? own : keptRemove).call(this, start, end);
    };

    let isMp4 = mime.includes('mp4');
    let isWebm = mime.includes('webm');

    // The player goes from WebM to MP4 and back in one SourceBuffer where the TV
    // has this method (webOS 6 and newer). The next init is then the other
    // container's. A type that is refused changes nothing.
    if (typeof sb.changeType === 'function') {
      const origChangeType = sb.changeType;
      sb.changeType = function (type) {
        if (gate && gate.shut) throw invalidState();
        origChangeType.call(this, type);
        isMp4 = type.includes('mp4');
        isWebm = type.includes('webm');
        session.videoType = type;
        session.videoInit = null;
      };
    }

    if (gate) {
      Object.defineProperty(sb, 'updating', { configurable: true, get: () => gate.updating() });
      const origAbort = sb.abort;
      sb.abort = function () {
        if (gate.shut) openWindow(session, 'video');
        else gate.abort(() => origAbort.call(this));
      };
      gate.onUpdate = () => afterUpdate(session);
    }

    sb.appendBuffer = function (data) {
      if (gate && gate.updating()) throw invalidState();
      const { speed } = session;
      const u8 = bytesOf(data);
      if (session.videoCut) {
        // The rest of a piece from before the change.
        if (!startsSegment(u8, isMp4)) {
          gate.pass();
          return;
        }
        session.videoCut = false;
      }
      let appended = false;
      try {
        let isInit = false;
        if (isMp4) {
          const type = classifyMp4(u8);
          if (type === 'init' || type === 'init+media') isInit = true;
        } else if (isWebm) {
          const type = classifyWebm(u8);
          if (type === 'init' || type === 'init+media') isInit = true;
        }

        if (isInit && gate) session.videoInit = onlyInit(u8, isMp4);
        if (isInit && speed !== 1) {
          // A copy of its own; the caller's bytes stay as they are.
          const modified = atSpeed(u8, isMp4, speed);
          appended = true;
          origAppendBuffer.call(this, modified.buffer);
        } else {
          if (speed !== 1 && looksLikeInitStart(u8)) {
            // An init that is not whole cannot be rewritten: the video would play
            // at 1x while the audio is stretched. This error brings the speed back
            // to 1x.
            throw new Error('init segment split across appends');
          }
          appended = true;
          origAppendBuffer.call(this, data);
        }
      } catch (e) {
        // Errors of the native append itself are YouTube's to handle (a
        // QuotaExceededError by evicting): no reason to drop the speed or to
        // append a second time.
        if (appended) throw e;
        if (onError) onError(e);
        origAppendBuffer.call(this, data);
      }
    };

    sb.remove = function (start, end) {
      if (gate && gate.updating()) throw invalidState();
      origRemove.call(this, start / session.speed, end / session.speed);
    };

    // A property this SourceBuffer lacks is left alone: an error here would
    // come out of addSourceBuffer, and no video would play.
    const defineAccessor = (prop) => {
      const first = findAccessor(sb, prop);
      if (!first || !first.set) return;
      // From the prototype at each use (not sb, where this one is), as appendBuffer.
      const current = () => {
        const desc = proto && findAccessor(proto, prop);
        return desc && desc.set ? desc : first;
      };
      Object.defineProperty(sb, prop, {
        get() {
          const val = current().get.call(this);
          return val * session.speed;
        },
        set(val) {
          if (gate && gate.shut) throw invalidState();
          current().set.call(this, val / session.speed);
        }
      });
    };

    defineAccessor('timestampOffset');

    // An appendWindowEnd of Infinity stays Infinity both ways, so the same
    // accessor does for both ends.
    defineAccessor('appendWindowStart');
    defineAccessor('appendWindowEnd');

    const descBuf = findAccessor(sb, 'buffered');
    if (descBuf) {
      Object.defineProperty(sb, 'buffered', {
        get() {
          const origBuf = descBuf.get.call(this);
          return {
            length: origBuf.length,
            start: (i) => origBuf.start(i) * session.speed,
            end: (i) => origBuf.end(i) * session.speed
          };
        }
      });
    }
  }

  /** A copy of this init with its clock at `speed`. */
  function atSpeed(init, isMp4, speed) {
    if (speed === 1) return init;
    return isMp4 ? rewriteInitTimescale(init, speed).data : rewriteTimecodeScale(init, speed).data;
  }

  /**
   * The TV's audio SourceBuffer in a playback whose speed can change: YouTube
   * keeps it, and off 1x what it asks of it goes to the stand-in
   * (FakeAudioSourceBuffer), while silence plays here.
   */
  function patchNativeAudio(sb, session) {
    const proto = Object.getPrototypeOf(sb);
    const gate = session.nativeGate;
    gate.onUpdate = () => keepLength(session);
    const free = () => {
      if (gate.updating()) throw invalidState();
    };
    const define = (name, act) => {
      if (typeof sb[name] !== 'function') return;
      sb[name] = function (...args) {
        if (session.audio) session.audio[name](...args);
        else act(...args);
      };
    };

    define('appendBuffer', (data) => {
      free();
      const u8 = bytesOf(data);
      const isMp4 = session.audioType.includes('mp4');
      if (session.audioCut) {
        if (!startsSegment(u8, isMp4)) {
          gate.pass();
          return;
        }
        session.audioCut = false;
      }
      if (looksLikeInitStart(u8)) {
        session.audioInit = session.nativeInit = onlyInit(u8, isMp4);
        session.nativeType = session.audioType;
      }
      proto.appendBuffer.call(sb, data);
    });
    define('remove', (start, end) => {
      free();
      proto.remove.call(sb, start, end);
    });
    define('abort', () => {
      if (gate.shut) openWindow(session, 'audio');
      else gate.abort(() => proto.abort.call(sb));
    });
    define('changeType', (type) => {
      free();
      proto.changeType.call(sb, type);
      session.audioType = type;
      session.audioInit = null;
    });

    ['timestampOffset', 'appendWindowStart', 'appendWindowEnd', 'buffered', 'updating'].forEach((name) => {
      const desc = findAccessor(sb, name);
      if (!desc) return;
      Object.defineProperty(sb, name, {
        configurable: true,
        get() {
          if (session.audio) return session.audio[name];
          return name === 'updating' ? gate.updating() : desc.get.call(this);
        },
        set(val) {
          if (session.audio) {
            session.audio[name] = val;
          } else if (desc.set) {
            free();
            desc.set.call(this, val);
          }
        }
      });
    });
  }

  /** What a SourceBuffer of the TV holds, in the TV's own time: [start, end] in seconds. */
  function heldBy(sb) {
    const ranges = [];
    let buffered;
    // Not told of one that was removed: its last events come after that.
    try { buffered = findAccessor(Object.getPrototypeOf(sb), 'buffered').get.call(sb); } catch { return ranges; }
    for (let i = 0; i < buffered.length; i++) ranges.push([buffered.start(i), buffered.end(i)]);
    return ranges;
  }

  /**
   * After a change Chromium takes what is appended to go as far as what was
   * removed before it, and makes the video longer with it: put right, down to
   * the end of what the video really holds.
   */
  function keepLength(session) {
    const { ms } = session;
    const gates = [session.videoGate, session.nativeGate].filter(Boolean);
    if (!session.length || session.changing || ms.readyState !== 'open' || gates.some((gate) => gate.busy())) return;
    const ends = [].concat(...gates.map((gate) => heldBy(gate.sb))).map((range) => range[1]);
    const right = Math.max(session.length / session.speed, ...ends);
    if (durationOf.get.call(ms) <= right + MICROSECOND) return;
    durationOf.set.call(ms, right);
    gates.forEach((gate) => { gate.claim(); });
  }

  /** After each update of the video: its length, and silence under the picture there is now, off 1x. */
  function afterUpdate(session) {
    keepLength(session);
    const { silent } = session;
    if (!silent || session.changing) return;
    silent.cover(heldBy(session.video));
    silent.afterwards(() => { keepLength(session); });
  }

  /** Where the pieces YouTube sends go on its timeline, to be put back after the change. */
  function placesOf(sb) {
    return { offset: sb.timestampOffset, start: sb.appendWindowStart, end: sb.appendWindowEnd };
  }

  /** YouTube's abort during a change: it opens the append window, as any does. */
  function openWindow(session, kind) {
    if (session.places) Object.assign(session.places[kind], { start: 0, end: Infinity });
  }

  function putPlaces(sb, { offset, start, end }) {
    if (offset !== undefined && sb.timestampOffset !== offset) sb.timestampOffset = offset;
    // Both are at their defaults, where the end is Infinity: the start is not past it.
    if (start) sb.appendWindowStart = start;
    if (end !== undefined && end !== Infinity) sb.appendWindowEnd = end;
  }

  /**
   * Changes the speed of the video that plays in `el` in place: what is
   * buffered goes, the same init comes again with its clock at the new speed,
   * and `seek(time)` has YouTube fetch from where the video stands. Null when
   * this playback cannot do it (a reload then has to); otherwise a promise,
   * rejected when the change failed: the video must be loaded again, unless
   * the error is `gone` (another playback is there by then). Its `giveUp` ends a
   * change that takes too long.
   */
  function changeSpeed(el, speed, seek) {
    const ms = elToMs.get(el);
    const session = ms && sessions.get(ms);
    if (!session || !session.quick || session.changing || session.lost || session.speed === speed) return null;
    const { native } = session;
    if (!session.videoInit || !session.audioInit || (speed === 1 && !native)) return null;
    if (ms.readyState === 'closed' || el.error || el.ended || !isFinite(ms.duration)) return null;
    if (refuses(session.audioType, session.videoType, speed)) return null;
    let silence = null;
    if (native && speed !== 1) {
      silence = session.nativeInit && silenceFor(session.nativeInit, session.nativeType.includes('mp4'));
      if (!silence) return null;
    }

    const lose = (e) => {
      session.lost = true;
      if (session.silent) session.silent.close();
      // The playback itself has ended, if that is why.
      const gone = ms.readyState === 'closed' || elToMs.get(el) !== ms;
      throw Object.assign(new Error(e.message), { gone });
    };
    const dropped = new Promise((resolve, reject) => { session.drop = reject; });
    const change = Promise.race([makeChange(session, el, speed, silence, seek), dropped]).catch(lose);
    change.giveUp = () => { session.lost = true; };
    return change;
  }

  async function makeChange(session, el, speed, silence, seek) {
    const { ms, video, native, videoGate, nativeGate, timeMap } = session;
    const isMp4 = session.videoType.includes('mp4');
    const frozen = { at: el.currentTime, length: ms.duration, ready: false, moved: false };
    const places = { video: placesOf(video), audio: placesOf(native || session.audio) };
    session.places = places;
    attach(el, session);
    timeMap.frozen = frozen;
    session.changing = true;
    videoGate.shut = true;
    if (session.audio) session.audio.hold();
    if (session.silent) session.silent.close();
    session.silent = null;
    if (native) nativeGate.shut = true;
    const { length } = frozen;
    const gone = () => ms.readyState === 'closed' || elToMs.get(el) !== ms;
    const check = () => {
      if (session.lost || gone()) throw new Error('given up');
    };

    await videoGate.empty(ms);
    if (native) await nativeGate.empty(ms);
    check();
    durationOf.set.call(ms, length / speed);
    await videoGate.run('appendBuffer', atSpeed(session.videoInit, isMp4, speed));
    check();
    let laid = null;
    if (silence) {
      // Some at once, so that the picture need not wait for it.
      const offset = findAccessor(nativeGate.proto, 'timestampOffset');
      if (offset && offset.get.call(native)) offset.set.call(native, 0);
      const first = Math.floor(frozen.at / speed / silence.seconds);
      const count = Math.min(Math.ceil(SILENCE_AHEAD_S / silence.seconds), Math.ceil(length / speed / silence.seconds) - first);
      await nativeGate.run('appendBuffer', silence.make(first, Math.max(1, count)));
      check();
      laid = [first, first + Math.max(1, count)];
      if (durationOf.get.call(ms) > length / speed) durationOf.set.call(ms, length / speed);
      await videoGate.idle();
      await nativeGate.idle();
      check();
    }
    if (native && speed === 1) {
      // YouTube's own audio plays again: in the format it sends now.
      if (session.nativeType !== session.audioType) nativeGate.proto.changeType.call(native, session.audioType);
      session.nativeType = session.audioType;
      session.nativeInit = session.audioInit;
      await nativeGate.run('appendBuffer', session.audioInit);
      check();
    }

    // From here on in one go: YouTube sees the old speed before it and the new one after.
    session.speed = speed;
    timeMap.speed = speed;
    decided.set(ms, speed);
    // A speed picked in YouTube's menu at 1x: its player has set that rate itself.
    const rate = findAccessor(Object.getPrototypeOf(el), 'playbackRate');
    if (rate && rate.get.call(el) !== 1) rate.set.call(el, 1);
    if (silence) {
      session.silent = new SilentTrack(nativeGate, silence, {
        isOver: () => ms.readyState === 'ended',
        onError: (e) => {
          // The video was left with silence under way.
          if (gone()) return;
          session.lost = true;
          onChangeLost(el, e);
        }
      });
      session.silent.add(laid[0], laid[1]);
    }
    if (speed === 1) {
      session.audio = null;
      session.sink = null;
      if (onNativeAudio) onNativeAudio();
      nativeGate.shut = false;
      session.audioCut = true;
      putPlaces(native, places.audio);
    } else {
      const sink = createAudioSink({ speed, element: el });
      session.sink = sink;
      const audio = session.audio || new FakeAudioSourceBuffer(win, session.audioType, speed, sink, onError, session);
      audio.restart(speed, sink, session.audioInit);
      session.audio = audio;
      putPlaces(audio, places.audio);
    }
    videoGate.shut = false;
    session.videoCut = true;
    putPlaces(video, places.video);
    session.places = null;
    session.changing = false;
    if (frozen.length === length) session.length = length;
    else ms.duration = frozen.length;
    const { at } = frozen;
    try {
      // YouTube's player takes the piece it sent last for loaded, and does not
      // look whether it is still there. A jump away from it first has it
      // fetched again.
      seek(at > length / 2 ? 0 : length * 0.9);
      frozen.at = at;
      frozen.ready = true;
      seek(at);
    } finally {
      frozen.ready = true;
      if (!frozen.moved) el.currentTime = at;
      timeMap.frozen = null;
      if (speed === 1) elToShim.get(el).shim.detach();
    }
    // YouTube may wait for an update that the change cut short, if it has not begun one in the jump.
    if (!video.updating) videoGate.tell('updateend');
    const audio = session.audio || native;
    if (!audio.updating) (session.audio || nativeGate).tell('updateend');
  }

  function uninstall() {
    win.MediaSource.prototype.addSourceBuffer = origAddSourceBuffer;
    win.URL.createObjectURL = origCreateObjectURL;
    win.URL.revokeObjectURL = origRevokeObjectURL;
    if (origSrcDesc) {
      Object.defineProperty(win.HTMLMediaElement.prototype, 'src', origSrcDesc);
    }
  }

  // Silence laid at once after a change, so that the picture need not wait for it.
  const SILENCE_AHEAD_S = 5;
  const MAX_REST = 4 * 1024 * 1024;
  // Audio kept behind the playhead: a real SourceBuffer evicts by itself on
  // append, and YouTube never calls remove() here.
  const BACK_BUFFER_S = 60;
  // A browser counts media times in microseconds: less than one over an edge is rounding.
  const MICROSECOND = 1e-6;

  // new EventTarget() throws before Chromium 64 (webOS 4 and 5): then the
  // stand-in from custom-event-target.ts is used.
  let EventTargetBase = win.EventTarget;
  try {
    new EventTargetBase();
  } catch {
    EventTargetBase = CustomEventTarget;
  }

  class FakeAudioSourceBuffer extends EventTargetBase {
    constructor(win, mime, speed, sink, onError, session) {
      super();
      this.win = win;
      // The playback it is in, and the gate of the SourceBuffer YouTube has when it stands in for one.
      this.session = session;
      this.gate = session.nativeGate;
      this.held = false;
      this.cut = false;
      this.mime = mime;
      this.speed = speed;
      this.sink = sink;
      this.onError = onError;

      this.isMp4 = mime.includes('mp4');
      this.isWebm = mime.includes('webm');
      this.updating = false;
      this._timestampOffset = 0;
      this._windowStart = 0;
      this._windowEnd = Infinity;
      this.rest = new Uint8Array(0);
      this.initInfo = null;
      this.bufferedRanges = [];

      this.onupdateend = null;
      this.onerror = null;
      this._gen = 0;
    }

    get timestampOffset() {
      return this._timestampOffset;
    }
    set timestampOffset(val) {
      this._timestampOffset = val;
    }

    // The append window, with a real SourceBuffer's checks. The player also empties a
    // SourceBuffer by it: all from its start to its end is removed.
    get appendWindowStart() {
      return this._windowStart;
    }
    set appendWindowStart(val) {
      this._refuseUpdating();
      const start = Number(val);
      if (!(start >= 0 && start < this._windowEnd)) throw new TypeError(`appendWindowStart cannot be ${val}`);
      this._windowStart = start;
    }

    get appendWindowEnd() {
      return this._windowEnd;
    }
    set appendWindowEnd(val) {
      this._refuseUpdating();
      const end = Number(val);
      if (!(end > this._windowStart)) throw new TypeError(`appendWindowEnd cannot be ${val}`);
      this._windowEnd = end;
    }

    _refuseUpdating() {
      if (this.updating) throw invalidState();
    }

    /** An event for YouTube's listeners. */
    tell(type) {
      if (this.gate) {
        this.gate.tell(type);
        return;
      }
      const event = new win.Event(type);
      this.dispatchEvent(event);
      if (this[`on${type}`]) this[`on${type}`](event);
    }

    /** The speed changes: busy until restart(), with no event. */
    hold() {
      this.held = true;
      this.updating = true;
      this._gen++;
    }

    /** Empty, at a new speed, with the init known already. */
    restart(speed, sink, init) {
      this.speed = speed;
      this.sink = sink;
      this.held = false;
      this.updating = false;
      this.cut = true;
      this.rest = new Uint8Array(0);
      this.bufferedRanges = [];
      this._windowStart = 0;
      this._windowEnd = Infinity;
      this._takeInit(init);
    }

    _takeInit(u8) {
      const cfg = this.isMp4 ? audioConfigFromInit(u8) : audioConfigFromWebmInit(u8);
      if (cfg.unsupported) {
        const err = new Error('Unsupported audio');
        err.name = 'NotSupportedError';
        throw err;
      }
      this.sink.configure(cfg);
      if (this.isMp4) {
        this.initInfo = parseInitInfo(u8);
      } else {
        const tcScaleObj = findTimecodeScale(u8);
        this.initInfo = {
          timecodeScale: tcScaleObj ? tcScaleObj.value : 1000000,
          trackNumber: cfg.trackNumber
        };
      }
      if (this.session.quick) this.session.audioInit = onlyInit(u8, this.isMp4);
    }

    get buffered() {
      if (this.bufferedRanges.length === 0) {
        return { length: 0, start: () => 0, end: () => 0 };
      }
      return {
        length: this.bufferedRanges.length,
        start: (i) => {
          if (i < 0 || i >= this.bufferedRanges.length)
            throw new RangeError('Index out of bounds');
          return this.bufferedRanges[i].start;
        },
        end: (i) => {
          if (i < 0 || i >= this.bufferedRanges.length)
            throw new RangeError('Index out of bounds');
          return this.bufferedRanges[i].end;
        }
      };
    }

    _addRange(start, end) {
      this.bufferedRanges.push({ start, end });
      this.bufferedRanges.sort((a, b) => a.start - b.start);
      const merged = [];
      for (const r of this.bufferedRanges) {
        if (merged.length === 0) {
          merged.push(r);
        } else {
          const last = merged[merged.length - 1];
          if (r.start <= last.end + 0.001) {
            last.end = Math.max(last.end, r.end);
          } else {
            merged.push(r);
          }
        }
      }
      this.bufferedRanges = merged;
    }

    /**
     * Hands the engine the frames that reach into the append window, at their times on the
     * player's timeline. Only their part inside the window counts as buffered, as in Chromium 79
     * and newer, which cut a frame at the edge: with that frame left out, the player would take
     * the end of the audio for missing.
     */
    _take(frames) {
      const kept = [];
      for (const f of frames) {
        f.pts += this._timestampOffset;
        if (f.pts + f.duration > this._windowStart + MICROSECOND && f.pts < this._windowEnd - MICROSECOND) kept.push(f);
      }
      if (!kept.length) return;
      this.sink.push(kept);
      const last = kept[kept.length - 1];
      this._addRange(Math.max(kept[0].pts, this._windowStart), Math.min(last.pts + last.duration, this._windowEnd));
    }

    appendBuffer(data) {
      this._refuseUpdating();
      this.updating = true;
      this.tell('updatestart');

      const chunk = bytesOf(data);
      if (this.cut) {
        // The rest of a piece from before the change of speed.
        if (!startsSegment(chunk, this.isMp4)) {
          this._finishLater();
          return;
        }
        this.cut = false;
      }
      const u8 = new Uint8Array(this.rest.length + chunk.length);
      u8.set(this.rest, 0);
      u8.set(chunk, this.rest.length);

      try {
        if (this.isMp4) {
          const type = classifyMp4(u8);
          const moov = parseBoxes(u8, 0, u8.length).find(
            (b) => b.type === 'moov'
          );
          if (moov && moov.truncated) {
            this.rest = u8; // the init continues in the next append
          } else if (type === 'init' || type === 'init+media') {
            this._takeInit(u8);
            if (type === 'init+media') {
              const res = demuxFragments(u8, this.initInfo);
              this.rest = res.rest;
              this._take(res.samples);
            } else {
              let nextBoxOffset = 0;
              const boxes = parseBoxes(u8, 0, u8.length);
              if (boxes.length > 0) {
                nextBoxOffset = boxes[boxes.length - 1].end;
              }
              if (boxes[boxes.length - 1].truncated) {
                this.rest = u8.subarray(boxes[boxes.length - 1].start);
              } else {
                this.rest = u8.subarray(nextBoxOffset);
              }
            }
          } else if (type === 'media' && this.initInfo) {
            const res = demuxFragments(u8, this.initInfo);
            this.rest = res.rest;
            this._take(res.samples);
          } else {
            this.rest = u8;
          }
        } else if (this.isWebm) {
          const type = classifyWebm(u8);
          if (type === 'init' || type === 'init+media') {
            this._takeInit(u8);
            if (type === 'init+media') {
              const res = demuxClusters(u8, this.initInfo);
              this.rest = res.rest;
              if (res.frames && res.frames.length > 0) {
                for (let i = 0; i < res.frames.length; i++) {
                  if (i < res.frames.length - 1) {
                    res.frames[i].duration =
                      res.frames[i + 1].pts - res.frames[i].pts;
                  } else {
                    res.frames[i].duration =
                      i > 0 && res.frames[i - 1].duration > 0
                        ? res.frames[i - 1].duration
                        : 0.02;
                  }
                }
                this._take(res.frames);
              }
            } else {
              let nextOffset = 0;
              const elements = parseElements(u8, 0, u8.length);
              if (elements.length > 0) {
                nextOffset = elements[elements.length - 1].end;
                if (elements[elements.length - 1].truncated) {
                  this.rest = u8.subarray(elements[elements.length - 1].start);
                } else {
                  this.rest = u8.subarray(nextOffset);
                }
              } else {
                this.rest = new Uint8Array(0);
              }
            }
          } else if (type === 'media' && this.initInfo) {
            const res = demuxClusters(u8, this.initInfo);
            this.rest = res.rest;
            if (res.frames && res.frames.length > 0) {
              for (let i = 0; i < res.frames.length; i++) {
                if (i < res.frames.length - 1) {
                  res.frames[i].duration =
                    res.frames[i + 1].pts - res.frames[i].pts;
                } else {
                  res.frames[i].duration =
                    i > 0 && res.frames[i - 1].duration > 0
                      ? res.frames[i - 1].duration
                      : 0.02;
                }
              }
              this._take(res.frames);
            }
          } else {
            this.rest = u8;
          }
        }
      } catch (e) {
        this.rest = new Uint8Array(0);
        if (this.onError) this.onError(e);
      }
      if (this.rest.length > MAX_REST) {
        // Never grow without bound on data we cannot parse.
        this.rest = new Uint8Array(0);
        if (this.onError) this.onError(new Error('unparsable audio data'));
      }

      this._evictBehind();
      this._finishLater();
    }

    _evictBehind() {
      const video = this.sink.video;
      if (!video || !this.bufferedRanges.length) return;
      const cut = video.currentTime - BACK_BUFFER_S;
      if (!(cut > this.bufferedRanges[0].start)) return;
      this.sink.discard(0, cut);
      // YouTube must see it gone, or a seek back finds no audio to fetch.
      this.bufferedRanges = this.bufferedRanges
        .filter((r) => r.end > cut)
        .map((r) => (r.start < cut ? { start: cut, end: r.end } : r));
    }

    _finishLater() {
      // Real SourceBuffers end an update asynchronously; an abort() in between
      // ends it right away, and this late callback must then do nothing.
      const gen = ++this._gen;
      Promise.resolve().then(() => {
        if (gen !== this._gen || !this.updating) return;
        // False before 'update' fires, as a real SourceBuffer has it: a
        // listener that appends from 'update' would otherwise be refused.
        this.updating = false;
        this.tell('update');
        this.tell('updateend');
      });
    }

    remove(start, end) {
      this._refuseUpdating();
      this.updating = true;
      this.tell('updatestart');

      this.sink.discard(start, end);

      const result = [];
      for (const r of this.bufferedRanges) {
        if (r.end <= start || r.start >= end) {
          result.push(r);
        } else {
          if (r.start < start) {
            result.push({ start: r.start, end: start });
          }
          if (r.end > end) {
            result.push({ start: end, end: r.end });
          }
        }
      }
      this.bufferedRanges = result;
      this._finishLater();
    }

    abort() {
      if (this.held) {
        openWindow(this.session, 'audio');
        return;
      }
      this.rest = new Uint8Array(0);
      this._windowStart = 0;
      this._windowEnd = Infinity;
      if (this.updating) {
        this._gen++;
        this.updating = false;
        this.tell('abort');
        this.tell('updateend');
      }
    }

    /** Another container from the next append on, which brings its init. What there is stays, as in a real one. */
    changeType(type) {
      if (this.held) throw invalidState();
      this.mime = type;
      this.session.audioType = type;
      this.session.audioInit = null;
      this.isMp4 = type.includes('mp4');
      this.isWebm = type.includes('webm');
      this.rest = new Uint8Array(0);
      this.initInfo = null;
    }
  }
  return { uninstall, changeSpeed };
}
