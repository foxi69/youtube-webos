/**
 * Plays the sound at every speed but 1x: decodes the frames the hook took
 * out of the stream, stretches them (wsola.js), and schedules them on Web
 * Audio, following the video's clock. Why: see mse-hook.js.
 */
import { StreamResampler } from './resampler.js';
import { WsolaStretcher } from './wsola.js';

const DRIFT_WINDOW = 30;
// The last steps of the video's clock that tell its usual step (stallTicks()).
const CLOCK_GAPS = 9;
// Seconds of content the audio may be ahead of the picture and wait for it
// (a short silence) instead of going back over what was heard (tick()).
const MAX_WAIT_S = 0.6;
// How much faster or slower than the speed the sound may play to come back to the
// picture (nextTempo()), as a part of the speed, and below 1x as a part of 1x: a
// sound that is off by some content is off for four times as long at 0.25x. Its pitch
// stays, and so small a change of tempo is not noticed.
const MAX_BEND = 0.04;
// The audio clock (AudioContext.currentTime), in ticks on one value: longer than
// its longest normal step (0.2 s, measured on webOS 24) it stands; after a second
// of it, or at once in a context that says it does not run, it is set going
// (holdForClock()). A try each second, and after CTX_TRIES of them the speed is
// given up: 1x with its sound beats a faster picture without any.
const CTX_STEP_TICKS = 5;
const CTX_STALL_TICKS = 20;
const CTX_TRIES = 10;
// How far the decoder's own count of time may be off (us, checkCount()): late, more than WebM's
// whole milliseconds explain; early, until the sound is seen to come before the picture.
const COUNT_LATE_US = 2000;
const COUNT_EARLY_US = 45000;
// Sound stopped in the middle goes down to nothing over this (s): a wave cut off is a click.
const FADE_S = 0.005;
// A context stays open this long (s) after such a stop: closed, it drops what its output
// has not played yet, and that is where the fade is (up to 0.4 s of it on a slow output).
const CLOSE_AFTER_S = 0.5;

// The longest hole in the sound (s) that is waited through: the sound goes on behind it by
// itself. Behind a longer one it starts anew, once the picture is there.
const MAX_HOLE_S = 0.1;

// Sound queued ahead (s). The page's thread can stay busy past 0.4 s (about every
// 5 s on a webOS 5 TV, #97), and the queue then ran out: each time a hole of 0.13 s
// in Chromium 94 to 132, held up for 0.5 s. A/V sync reads the scheduled times, not
// the queue's length; a pause or a seek stops the queued sound at once. Small drift
// corrections are heard later.
const LEAD_S = 1;

export class AudioEngine {
  constructor({
    win,
    speed,
    leadS = LEAD_S,
    chunkS = 0.1,
    extraDelayMs = 0,
    onError,
    createStretcher,
    codecs
  }) {
    this.win = win;
    // WebCodecs, or what stands in for it on a TV without (legacy-decoder.js).
    this.codecs = codecs || {
      AudioDecoder: win.AudioDecoder,
      EncodedAudioChunk: win.EncodedAudioChunk
    };
    this.speed = speed;
    this.leadS = leadS;
    this.chunkS = chunkS;
    this.extraDelayMs = extraDelayMs;
    this.onError = onError;
    this.createStretcher =
      createStretcher ||
      (({ sampleRate, channels, speed: _speed }) =>
        new WsolaStretcher({ sampleRate, channels }));

    this.ctx = new win.AudioContext();
    this.gain = this.ctx.createGain();
    this.gain.connect(this.ctx.destination);
    // All that is queued plays into this one, which fades it out when it is stopped
    // (stopFuture()): the next sound then has a new one, made with its first piece.
    this.bus = null;
    this.fadedAt = -Infinity;

    this.chunks = [];
    this.pcm = [];

    this.video = null;
    // The configuration of what is sent now, all there were, and those of them the TV has
    // said it plays (configure()).
    this.cfg = null;
    this.cfgs = [];
    this.playable = new Set();
    // The decoder, and the configuration it is for; and those that only end what they were
    // given (changeDecoder()).
    this.decoder = null;
    this.decoderCfg = null;
    this.leaving = [];
    this.decodeGen = 0;
    this.sentToDecoder = new Set();
    // Where the last frame the decoder was given ends (null: none yet), and how early its
    // count of time is (checkCount()), both in us.
    this.sentEnd = null;
    this.countEarly = 0;
    this.failed = false;

    this.stretcher = null;
    this.stretcherRate = null;
    this.stretcherChannels = null;
    // Made with each stretcher (tick()).
    this.resampler = null;

    this.nextWhen = 0;
    this.inPos = 0;
    // Seconds of content the sound is ahead of the picture (below 0: behind it)
    // that its tempo has still to make good (nextTempo()).
    this.owed = 0;
    // The tempo of the last piece (tick()).
    this.tempo = speed;

    this.sources = new Set();

    this.volume = 1;
    this.muted = false;

    this.lastVideoTime = -1;
    this.anchorPending = false;
    // The video's clock as last seen to change: its time, the audio clock then,
    // and the ticks since (see tick()). The ticks between its changes are kept
    // to tell its normal steps from a stall.
    this.clockT = 0;
    this.clockAt = 0;
    this.clockTicks = 0;
    this.clockGaps = [];
    this.gapFromHere = false;
    // The audio clock as last seen: its time, the ticks it has stood there, and
    // whether the sound waits for it. Of its wakes (holdForClock()): the tick of
    // the next try, the tries so far, the clock's time at the last, the silence
    // playing for it, and how many there were (for a look from DevTools).
    this.ctxSeen = -1;
    this.ctxFrozenTicks = 0;
    this.ctxHeld = false;
    this.ctxRetryAt = 0;
    this.ctxTries = 0;
    this.ctxTriedAt = 0;
    this.wakeNode = null;
    this.clockWakes = 0;
    this.clockResumes = 0;

    this.tickInterval = this.win.setInterval(() => {
      // An error here would otherwise repeat every 50 ms with silent audio;
      // reporting it falls back to 1x.
      try {
        this.tick();
      } catch (e) {
        this.reportError(e);
      }
    }, 50);

    this.onPause = () => {
      // Pause must be silent at once: stop everything, including the buffer
      // that is playing right now, and re-anchor on the next real movement.
      this.stopFuture();
      this.stretcher = null;
      this.anchorPending = true;
    };
    this.onWaiting = () => {
      this.stopFuture();
      this.stretcher = null;
      // The picture stands here: what it moved since the last tick is no new start (tick()).
      this.lastVideoTime = this.video.currentTime;
      this.anchorPending = true;
    };
    this.onSeeking = () => {
      this.stopFuture();
      this.stretcher = null;
      // Nor is the jump itself, when it is a short one.
      this.lastVideoTime = this.video.currentTime;
      // The browser sends `waiting` only for the first of two quick jumps.
      this.anchorPending = true;
      this.decodeGen++;
      this.sentToDecoder.clear();
      // Decoded again around the new position anyway: kept, the blocks ahead
      // of the playhead pile up with every seek back.
      this.pcm = [];
      this.restartDecoder();
    };
    this.onPlaying = () => {
      // Told late, on a busy page: the picture moved after a seek, and a tick has
      // started the sound with it. Anchored anew, it would be heard twice.
      if (this.sources.size) return;
      this.lastVideoTime = this.video.currentTime;
      this.anchorPending = true;
    };
  }

  attachVideo(el) {
    this.video = el;
    this.video.addEventListener('pause', this.onPause);
    this.video.addEventListener('waiting', this.onWaiting);
    this.video.addEventListener('seeking', this.onSeeking);
    this.video.addEventListener('playing', this.onPlaying);
    this.lastVideoTime = this.video.currentTime;
    this.clockT = this.video.currentTime;
    this.clockAt = this.ctx.currentTime;
    if (!this.video.paused) this.anchorPending = true;
  }

  setVolume(v, muted) {
    this.volume = v;
    this.muted = muted;
    this.gain.gain.value = muted ? 0 : v;
  }

  /**
   * The configuration of what push() brings from now on. What came before keeps its own:
   * the player may change the container with a minute of the old sound still to be heard.
   */
  configure(cfg) {
    const known = this.cfgs.find((c) => this.isSameCfg(c, cfg));
    this.cfg = known || cfg;
    if (known) return;
    this.cfgs.push(cfg);
    this.codecs.AudioDecoder.isConfigSupported(cfg)
      .then((res) => {
        if (!res.supported) throw Object.assign(new Error('Not supported'), { name: 'NotSupportedError' });
        this.playable.add(cfg);
        this.pumpDecoder();
      })
      // One that was replaced with nothing sent in it is no error, nor is one told after destroy().
      .catch((e) => {
        if (!this.destroyed && (this.cfg === cfg || this.chunks.some((c) => c.cfg === cfg))) this.reportError(e);
      });
  }

  /** A new decoder for `decoderCfg`; what an earlier one still gives is dropped, but for `leaving`. */
  startDecoder() {
    const isOurs = () => decoder === this.decoder || this.leaving.indexOf(decoder) !== -1;
    const decoder = new this.codecs.AudioDecoder({
      output: (data) => {
        if (isOurs()) this.onAudioData(data);
        else data.close();
      },
      error: (e) => {
        if (isOurs()) this.reportError(e);
      }
    });
    this.decoder = decoder;
    this.sentEnd = null;
    this.countEarly = 0;
    decoder.configure(this.decoderCfg);
  }

  /**
   * A decoder for frames of another configuration. The one before first gives what it was
   * sent, the sound up to the change, and is closed then.
   */
  changeDecoder(cfg) {
    const old = this.decoder;
    this.decoderCfg = cfg;
    this.startDecoder();
    if (!old || old.state !== 'configured') return;
    this.leaving.push(old);
    const end = () => {
      this.leaving = this.leaving.filter((d) => d !== old);
      if (old.state !== 'closed') old.close();
    };
    old.flush().then(end, end);
  }

  /** Nothing more from the decoders before this one. */
  closeLeaving() {
    const old = this.leaving;
    this.leaving = [];
    old.forEach((d) => {
      if (d.state !== 'closed') d.close();
    });
  }

  /**
   * Drops all the decoders were given (a seek). The stand-in tells its own old
   * output apart (legacy-decoder.js); WebCodecs' cannot be told from the new by
   * its decoder, so a new decoder takes over (startDecoder()).
   */
  restartDecoder() {
    this.closeLeaving();
    const old = this.decoder;
    if (!old || old.state !== 'configured') return;
    if (typeof old.discard === 'function') {
      old.reset();
      old.configure(this.decoderCfg);
      return;
    }
    this.startDecoder();
    old.close();
  }

  isSameCfg(c1, c2) {
    if (!c1 || !c2) return false;
    if (
      c1.codec !== c2.codec ||
      c1.sampleRate !== c2.sampleRate ||
      c1.numberOfChannels !== c2.numberOfChannels
    )
      return false;
    if (
      (c1.description && !c2.description) ||
      (!c1.description && c2.description)
    )
      return false;
    if (c1.description) {
      if (c1.description.byteLength !== c2.description.byteLength) return false;
      for (let i = 0; i < c1.description.byteLength; i++) {
        if (c1.description[i] !== c2.description[i]) return false;
      }
    }
    return true;
  }

  push(chunks) {
    if (this.failed || this.destroyed) return;
    this.makeRoom(chunks);
    let late = false;
    for (const c of chunks) {
      const ptsUs = Math.round(c.pts * 1e6);
      const durUs = Math.round(c.duration * 1e6);
      const eac = new this.codecs.EncodedAudioChunk({
        type: c.key ? 'key' : 'delta',
        timestamp: ptsUs,
        duration: durUs,
        data: c.data
      });
      // Sorted insert with binary search: YouTube keeps minutes of audio in the
      // archive, and a linear search + full sort per append grows quadratically.
      const entry = { pts: ptsUs, chunk: eac, dur: durUs, cfg: this.cfg };
      const i = this.lowerBound(ptsUs);
      const old = this.chunks[i];
      if (old && old.pts === ptsUs) {
        // Other audio for a time already sent: decoded again, in its place.
        // The same audio again is not: a frame decoded out of turn can click.
        if (this.sentToDecoder.has(this.keyOf(old)) && !this.sameAudio(old.chunk, eac)) {
          if (this.forgetSent(old)) late = true;
          // Its middle only: rounded, its ends can touch the frames beside it.
          const mid = ptsUs + old.dur / 2;
          this.leaveOut(mid, mid + 1);
        }
        this.chunks[i] = entry;
      } else this.chunks.splice(i, 0, entry);
    }
    if (late) this.dropLateOutput();
    this.pumpDecoder();
  }

  /**
   * The player may send a part again in another configuration. Its frames have other times
   * then, so they take no old one's place: those that start among them go, as they do in a
   * real buffer.
   */
  makeRoom(chunks) {
    if (this.cfgs.length < 2 || !chunks.length) return;
    const last = chunks[chunks.length - 1];
    const end = last.pts + last.duration;
    for (let i = this.lowerBound(Math.round(chunks[0].pts * 1e6)); i < this.chunks.length && this.chunks[i].pts < Math.round(end * 1e6); i++) {
      const c = this.chunks[i];
      if (c.cfg === this.cfg) continue;
      // From its middle: rounded, its start can touch the frame before it.
      this.discard((c.pts + c.dur / 2) / 1e6, end);
      return;
    }
  }

  /** Whether two encoded chunks hold the same bytes. */
  sameAudio(a, b) {
    if (a.byteLength !== b.byteLength) return false;
    const [x, y] = [a, b].map((chunk) => {
      // legacy-decoder.js's chunks show their bytes, WebCodecs' copy them out.
      if (chunk.data) return chunk.data;
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      return bytes;
    });
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  }

  keyOf(c) {
    return `${this.decodeGen}:${c.pts}`;
  }

  /**
   * Whether the chunk was sent and its audio has not come out yet. Sending it
   * clears its time in the PCM (pumpDecoder()), so audio there is its own.
   */
  isDecoding(c) {
    if (!this.sentToDecoder.has(this.keyOf(c))) return false;
    const mid = (c.pts + c.dur / 2) / 1e6;
    return !this.pcm.some((p) => p.t <= mid && p.t + p.n / p.rate > mid);
  }

  /** Lets the chunk's time be decoded again; true when its old audio is still to come out. */
  forgetSent(c) {
    const decoding = this.isDecoding(c);
    this.sentToDecoder.delete(this.keyOf(c));
    return decoding;
  }

  /** The stand-in's decoders leave [aUs, bUs) out of what they still give (legacy-decoder.js). */
  leaveOut(aUs, bUs) {
    this.leaving.concat(this.decoder || []).forEach((d) => {
      if (typeof d.discard === 'function') d.discard(aUs, bUs);
    });
  }

  /**
   * The decoder still has audio that must not be heard any more. The stand-in
   * leaves it out itself (leaveOut()); WebCodecs cannot take one frame back,
   * so a new decoder takes over. The other frames the old one had not given yet
   * go to the new one, in order, at the next pumpDecoder().
   */
  dropLateOutput() {
    const old = this.decoder;
    if (!old || old.state !== 'configured' || typeof old.discard === 'function') return;
    this.closeLeaving();
    this.chunks.forEach((c) => {
      if (this.isDecoding(c)) this.sentToDecoder.delete(this.keyOf(c));
    });
    this.startDecoder();
    old.close();
  }

  lowerBound(ptsUs) {
    let lo = 0;
    let hi = this.chunks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.chunks[mid].pts < ptsUs) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  discard(a, b) {
    // Audio already queued for WebAudio may carry the discarded content: stop it
    // and re-anchor, the anchor then skips the hole.
    if (this.stretcher && !this.anchorPending) {
      const queuedFrom =
        this.outContent -
        Math.max(0, this.nextWhen - this.ctx.currentTime) * this.speed;
      if (a < this.outContent && b > queuedFrom) {
        this.stopFuture();
        this.stretcher = null;
        this.anchorPending = true;
      }
    }
    const aUs = Math.round(a * 1e6);
    const bUs = Math.round(b * 1e6);
    // Audio still being decoded must not bring the range back.
    this.leaveOut(aUs, bUs);
    let late = false;
    this.chunks = this.chunks.filter((c) => {
      const cEnd = c.pts + c.dur;
      if (!(cEnd > aUs && c.pts < bUs)) return true;
      // The same time may be sent again, with other audio.
      if (this.forgetSent(c)) late = true;
      return false;
    });
    this.cutPcm(a, b);
    if (late) this.dropLateOutput();
  }

  /** Takes [a, b) out of the decoded audio. */
  cutPcm(a, b) {
    // Times are rounded to the microsecond: under a sample is no overlap.
    const clear = (p) => p.t >= b - 1 / p.rate || p.t + p.n / p.rate <= a + 1 / p.rate;
    if (this.pcm.every(clear)) return;
    // A loop rather than flatMap, which Chromium 53-68 (webOS 4 and 5) lack.
    const kept = [];
    this.pcm.forEach((p) => {
      const pEnd = p.t + p.n / p.rate;
      if (clear(p)) {
        kept.push(p);
        return;
      }
      if (p.t < a) {
        const nBefore = Math.floor((a - p.t) * p.rate);
        if (nBefore > 0) {
          const chBefore = p.ch.map((c) => c.slice(0, nBefore));
          kept.push({ t: p.t, n: nBefore, rate: p.rate, ch: chBefore });
        }
      }
      if (pEnd > b) {
        const nAfter = Math.floor((pEnd - b) * p.rate);
        const startIdx = p.n - nAfter;
        if (nAfter > 0) {
          const chAfter = p.ch.map((c) => c.slice(startIdx));
          kept.push({
            t: p.t + startIdx / p.rate,
            n: nAfter,
            rate: p.rate,
            ch: chAfter
          });
        }
      }
    });
    this.pcm = kept;
  }

  destroy() {
    this.destroyed = true;
    this.win.clearInterval(this.tickInterval);
    if (this.video) {
      this.video.removeEventListener('pause', this.onPause);
      this.video.removeEventListener('waiting', this.onWaiting);
      this.video.removeEventListener('seeking', this.onSeeking);
      this.video.removeEventListener('playing', this.onPlaying);
    }
    this.stopFuture();
    this.stopWake();
    this.closeLeaving();
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    // What it still gives, audio or an error, is no longer this engine's (startDecoder()).
    this.decoder = null;
    const { ctx } = this;
    const close = () => {
      if (ctx.state !== 'closed') ctx.close();
    };
    if (ctx.currentTime - this.fadedAt < CLOSE_AFTER_S) this.win.setTimeout(close, CLOSE_AFTER_S * 1000);
    else close();
    // Free the compressed and decoded audio even if something still
    // references the engine.
    this.chunks = [];
    this.pcm = [];
    this.sentToDecoder.clear();
  }

  reportError(e) {
    if (this.failed) return;
    this.failed = true;
    if (this.onError) {
      this.onError(e);
    }
  }

  onAudioData(data) {
    if (this.failed) {
      data.close();
      return;
    }
    const t = data.timestamp / 1e6;
    const rate = data.sampleRate;
    const n = data.numberOfFrames;
    const count = data.numberOfChannels;
    const chs = [];
    // Chromium 94 (webOS 23) cannot convert in copyTo(): it throws for Opus, which it
    // decodes with the channels interleaved. Those are taken apart here.
    const mixed = data.format === 'f32' ? new Float32Array(n * count) : null;
    if (mixed) data.copyTo(mixed, { planeIndex: 0 });
    for (let i = 0; i < count; i++) {
      const buf = new Float32Array(n);
      if (mixed) for (let j = 0; j < n; j++) buf[j] = mixed[j * count + i];
      else data.copyTo(buf, { planeIndex: i, format: 'f32-planar' });
      chs.push(buf);
    }
    data.close();

    this.pcm.push({ t, n, rate, ch: chs });
    this.pcm.sort((a, b) => a.t - b.t);
  }

  pumpDecoder() {
    if (this.failed || !this.video) return;

    const currT = this.video.currentTime;
    const endT = currT + 3;

    const currUs = Math.round(currT * 1e6);
    const endUs = Math.round(endT * 1e6);

    for (
      let i = this.lowerBound(currUs - 100000);
      i < this.chunks.length;
      i++
    ) {
      const c = this.chunks[i];
      if (c.pts > endUs) break;
      const key = this.keyOf(c);
      if (this.sentToDecoder.has(key)) continue;
      // Not answered for yet (configure()): it waits, and what follows it, to keep their order.
      if (!this.playable.has(c.cfg)) break;
      if (this.decoderCfg !== c.cfg) this.changeDecoder(c.cfg);
      if (this.decoder.state !== 'configured') break;
      this.sentToDecoder.add(key);
      // What is left there of the audio it replaces would be held twice.
      this.cutPcm(c.pts / 1e6, (c.pts + c.dur) / 1e6);
      this.checkCount(c);
      this.decoder.decode(c.chunk);
    }
  }

  /**
   * WebCodecs does not keep the frames' times: its audio has the time of the first frame it
   * got, counted on from there (Chromium 94 to 132). Where this frame does not follow the
   * last one (another video joined on, a hole, a part sent again) that count goes wrong.
   * Early, the sound leaves the picture; late, each frame cuts the end of the one before it
   * (pumpDecoder()), and nothing is heard any more. Emptied, the decoder counts anew, from
   * this frame's time. The stand-in keeps the frames' own times (legacy-decoder.js).
   */
  checkCount(c) {
    if (typeof this.decoder.discard === 'function') return;
    const step = this.sentEnd === null ? 0 : c.pts - this.sentEnd;
    this.sentEnd = c.pts + c.dur;
    if (Math.abs(step) <= COUNT_LATE_US) return;
    this.countEarly += step;
    // A small hole is left: a new start is heard, as a cut.
    if (this.countEarly >= -COUNT_LATE_US && this.countEarly <= COUNT_EARLY_US) return;
    this.countEarly = 0;
    // Refused when the decoder is closed before it is through: a new one has taken over.
    this.decoder.flush().catch(() => { });
  }

  /**
   * Stops all that is queued, what plays with a fade. Not while the audio clock stands:
   * nothing plays then, and the fade would be a blip once it goes on.
   */
  stopFuture() {
    if (!this.sources.size) return;
    const { bus } = this;
    const nowCtx = this.ctx.currentTime;
    const fades = this.ctxFrozenTicks < CTX_STEP_TICKS;
    const end = fades ? nowCtx + FADE_S : nowCtx;
    if (fades) {
      // Before the stops: what the browser renders until it is there goes on in full.
      bus.gain.setValueAtTime(1, nowCtx);
      bus.gain.linearRampToValueAtTime(0, end);
    }
    let last = null;
    for (const s of this.sources) {
      try {
        s.node.stop(end);
      } catch {
        /* already stopped */
      }
      last = s.node;
    }
    this.sources.clear();
    if (!fades) return;
    last.onended = () => bus.disconnect();
    this.bus = null;
    this.fadedAt = nowCtx;
  }

  /** Counts the ticks the audio clock stands, in a pause too: played on, it is woken at once. */
  watchCtxClock(nowCtx) {
    if (nowCtx === this.ctxSeen) {
      this.ctxFrozenTicks++;
      return;
    }
    this.ctxSeen = nowCtx;
    this.ctxFrozenTicks = 0;
    this.ctxHeld = false;
    this.ctxRetryAt = 0;
    // Going for a second: the tries worked. One that only twitches at each has not.
    if (nowCtx - this.ctxTriedAt > 1) this.ctxTries = 0;
  }

  /**
   * Whether the sound waits for the audio clock this tick. A TV may stop that
   * clock once nothing has played for a while (1 to 3 s on a 2017 one), and it
   * then goes on only when a source starts at or before the time it stands at:
   * those of this engine start 30 ms ahead at the soonest, and never would. So
   * what is queued is stopped (none of it is heard while the clock stands), the
   * decoded audio stays, and the clock is set going: by a silence started at
   * once, or by resume() where the context itself says that it does not run.
   * Once it goes, the sound starts at the picture's next movement, as after a seek.
   */
  holdForClock(delta) {
    // Nothing to wait for without a picture that moves.
    if (!(delta > 0) || this.video.seeking) return false;
    const { state } = this.ctx;
    if (state === 'closed') {
      this.reportError(new Error('The audio context was closed'));
      return true;
    }
    const stopped = state === 'suspended' || state === 'interrupted';
    if (!this.ctxHeld && this.ctxFrozenTicks < (stopped ? CTX_STEP_TICKS : CTX_STALL_TICKS)) return false;
    this.ctxHeld = true;
    this.stopFuture();
    this.stretcher = null;
    this.drifts = [];
    this.anchorPending = true;
    if (this.ctxFrozenTicks < this.ctxRetryAt) return true;
    if (this.ctxTries >= CTX_TRIES) {
      this.reportError(new Error('The audio clock stands'));
      return true;
    }
    this.ctxTries++;
    this.ctxTriedAt = this.ctxSeen;
    this.ctxRetryAt = this.ctxFrozenTicks + CTX_STALL_TICKS;
    if (stopped) this.resumeCtx();
    else this.startWake();
    return true;
  }

  /** Whether it worked shows in the clock alone (watchCtxClock()), so its answer changes nothing. */
  resumeCtx() {
    this.clockResumes++;
    try {
      const answer = this.ctx.resume();
      if (answer && typeof answer.catch === 'function') answer.catch(() => { });
    } catch {
      /* tried again in a second, a bounded number of times (holdForClock()) */
    }
  }

  /**
   * A silence started at once, as long as the queue the engine keeps: it plays
   * until the sound's own sources follow. Not one of `sources`: nothing was
   * heard of it, and it goes past the volume.
   */
  startWake() {
    this.stopWake();
    this.clockWakes++;
    const { ctx } = this;
    const node = ctx.createBufferSource();
    node.buffer = ctx.createBuffer(1, Math.ceil(this.leadS * ctx.sampleRate), ctx.sampleRate);
    node.connect(ctx.destination);
    // An earlier one's end comes as the clock goes on, and is not this one's.
    node.onended = () => {
      if (this.wakeNode === node) this.stopWake();
    };
    this.wakeNode = node;
    node.start(0);
  }

  stopWake() {
    const node = this.wakeNode;
    if (!node) return;
    this.wakeNode = null;
    try {
      node.stop();
    } catch {
      /* already stopped */
    }
    node.disconnect();
  }

  tick() {
    if (this.failed || !this.video) return;
    this.prunePcm(
      Math.min(this.video.currentTime, this.stretcher ? this.inPos : Infinity) -
      2
    );
    this.pumpDecoder();

    const nowCtx = this.ctx.currentTime;
    const currT = this.video.currentTime;
    this.watchCtxClock(nowCtx);

    if (this.video.paused) {
      this.lastVideoTime = currT;
      this.clockT = currT;
      this.clockAt = nowCtx;
      this.clockTicks = 0;
      // The time paused is no step of the clock.
      this.gapFromHere = false;
      return;
    }

    const delta = currT - this.lastVideoTime;
    // Only treat small forward advances as real frame movement; a large jump
    // (0 -> 120s during loadVideoById seek) is a seek, not frames moving yet.
    // A clock that moves in steps (below) moves as far as the time since its
    // last step, up to a second of it.
    const moving =
      delta > 0 &&
      delta < 0.5 * Math.max(1, this.speed) + Math.min(nowCtx - this.clockAt, 1) * this.speed;

    // webOS 4-6 (#97) update currentTime in steps: it stays the same for
    // 0.2-0.5 s while the picture plays on, then jumps ahead. Read as it is,
    // that was a stall, then a jump, and the audio was cut every second or two.
    // So the video's position is where currentTime last changed to, moved on
    // by the audio clock since; on a TV whose currentTime moves every tick
    // that is currentTime itself.
    if (delta !== 0) {
      if (this.gapFromHere && delta > 0) {
        this.clockGaps.push(this.clockTicks + 1);
        if (this.clockGaps.length > CLOCK_GAPS) this.clockGaps.shift();
      }
      this.gapFromHere = true;
      this.clockT = currT;
      this.clockAt = nowCtx;
      this.clockTicks = 0;
    } else {
      this.clockTicks++;
    }
    const seenT = this.clockT + (nowCtx - this.clockAt) * this.speed;

    if (this.holdForClock(delta)) {
      this.lastVideoTime = currT;
      return;
    }

    if (this.anchorPending && moving) {
      this.anchorPending = false;
      // A new start (a seek, a pause, a stall): what was heard before it no longer counts.
      this.lastHeard = null;
      this.nextWhen = nowCtx + 0.03;
      this.outContent = seenT + (this.nextWhen - nowCtx) * this.speed;
      this.inPos = this.outContent;
      this.stretcher = null;
      this.owed = 0;
      this.drifts = [];
    }
    this.lastVideoTime = currT;

    if (this.anchorPending) return;

    // If the video clock is frozen (buffering/stalled without firing 'pause'),
    // stop queued audio and re-anchor once frames move again instead of letting
    // drift exceed 0.5s and looping the same ~0.5s audio snippet over and over.
    // Frozen means longer than this TV's clock normally stays on one value.
    if (this.clockTicks >= this.stallTicks()) {
      this.stopFuture();
      this.stretcher = null;
      this.anchorPending = true;
      this.drifts = [];
      return;
    }

    const predictedT = seenT + (this.nextWhen - nowCtx) * this.speed;
    const drift = this.outContent - predictedT;
    const starving = this.nextWhen <= nowCtx;

    // The TV's audio clock advances in steps (measured on an LG OLED C4, webOS 24): a single
    // drift reading saw-tooths by ±60 ms (period ~200 ms, mean ~0) even when
    // audio and video are aligned. Reacting to single readings stopped and
    // restarted all queued audio about every 200 ms, and a short median still
    // made soft corrections chase the noise (+34/-34 ms back and forth). So:
    // - a real jump (seek without events, stall) is one reading beyond 500 ms, or
    //   two in a row beyond 250 ms on the same side (the noise stays under ~90 ms):
    //   hard resync;
    // - otherwise only the MEAN of ~1.5 s of readings counts, at most one soft
    //   correction every 1.5 s, and only 70% of it (damped, never oscillating).
    // A reading is kept without what an earlier correction still has to make good:
    // counted again, that would be corrected twice.
    // A clock that stands tells no drift: read against it the picture runs away,
    // and each resync would queue the sound anew for a time that does not come.
    const standing = this.ctxFrozenTicks >= CTX_STEP_TICKS;
    this.drifts = this.drifts || [];
    if (!standing) this.drifts.push(drift - this.owed);
    if (this.drifts.length > DRIFT_WINDOW) this.drifts.shift();
    const last2 = this.drifts.slice(-2).map((d) => d + this.owed);
    const jumped =
      !standing &&
      (Math.abs(drift) > 0.5 ||
        (last2.length === 2 &&
          last2.every((d) => Math.abs(d) > 0.25) &&
          last2[0] * last2[1] > 0));

    if (jumped || starving) {
      // Heard so far: where the sources that have started are, from the
      // content each one starts at. Not from nextWhen or outContent: the queue
      // may hold a silence (a wait, below) or a hole. None started (the ones
      // played gone at their end, a silence playing): the next one's start, where the
      // audio stands. Nothing queued: all that was queued was heard.
      let heard = null;
      let next = null;
      for (const s of this.sources) {
        if (s.when > nowCtx) {
          if (next === null || s.content < next) next = s.content;
          continue;
        }
        const at = s.content + Math.min(nowCtx - s.when, s.dur) * this.speed;
        if (heard === null || at > heard) heard = at;
      }
      // Still waiting after the last resync, its sources not started: what was
      // heard then (their start is that plus the 30 ms lead).
      if (heard === null && this.lastHeard && nowCtx < this.lastHeard.until) heard = this.lastHeard.content;
      if (heard === null) heard = next !== null ? next : this.outContent;
      const ahead = heard - seenT;
      this.stopFuture();
      this.sources.clear();
      // Ahead of a picture that plays slower for a while (after a reload at
      // 1.5x a webOS 25 TV plays it at about 1.2x for 2 s): going back to it
      // played the last words twice. Up to MAX_WAIT_S ahead it goes on from
      // what was heard, once the picture is there: a short silence instead.
      // Further ahead the video went back (a jump without an event): there.
      const wait = !starving && ahead > 0 && ahead <= MAX_WAIT_S ? ahead / this.speed : 0;
      this.nextWhen = nowCtx + 0.03 + wait;
      this.lastHeard = { content: heard, until: this.nextWhen };
      this.outContent = seenT + (this.nextWhen - nowCtx) * this.speed;
      this.inPos = this.outContent;
      this.stretcher = null;
      this.owed = 0;
      this.drifts = [];
      this.lastSoftFix = nowCtx;
    } else if (
      this.stretcher &&
      this.drifts.length >= DRIFT_WINDOW &&
      nowCtx - (this.lastSoftFix || 0) >= 1.5
    ) {
      const mean = this.drifts.reduce((a, b) => a + b, 0) / this.drifts.length;
      if (Math.abs(mean) > 0.045) {
        this.owed += 0.7 * mean;
        this.lastSoftFix = nowCtx;
        this.drifts = [];
      }
    }

    while (this.nextWhen < nowCtx + this.leadS) {
      const isNew = !this.stretcher;
      if (isNew) {
        let b = this.blockAt(this.inPos);
        if (!b) {
          b = this.pcm.find((p) => p.t > this.inPos);
          if (!b) break;
          // After a hole the sound waits as long as the picture still has to go there: at once,
          // it would stay that much early, and no drift shows it.
          const hole = b.t - this.inPos;
          if (hole > MAX_HOLE_S) break;
          this.nextWhen += hole / this.speed;
          this.outContent += hole;
          this.inPos = b.t;
        }
        this.stretcherRate = b.rate;
        this.stretcherChannels = b.ch.length;
        this.stretcher = this.createStretcher({
          sampleRate: b.rate,
          channels: b.ch.length,
          speed: this.speed
        });
        this.stretcher.setSpeed(this.speed);
        // The stretcher's output goes to the context's rate here, in one
        // stream, not buffer by buffer in the browser (resampler.js, #97). It
        // starts and ends with the stretcher: every re-anchor, stall and
        // resync drops the stretcher, and so a new one starts here, at a new
        // place in the content.
        this.resampler = new StreamResampler({
          inRate: b.rate,
          outRate: this.ctx.sampleRate,
          channels: b.ch.length
        });
      }

      const tempo = this.nextTempo();
      this.stretcher.setSpeed(tempo);
      const pcmToPush = this.extractPcm(this.inPos, this.chunkS * tempo);
      const ends = !pcmToPush;
      // A new one has the block it was made for: never round again with nothing done.
      if (ends && (isNew || !this.endsHere())) break;

      // Still in the stretcher from the last piece, and made at the tempo of that one.
      const left = this.stretcher.available();
      let most = Math.floor(this.chunkS * this.stretcherRate);
      if (ends) {
        // All it holds yet, without the silence that brings it out.
        this.stretcher.flush();
        most = Math.round(((this.inPos - this.outContent) / tempo) * this.stretcherRate);
      } else {
        this.stretcher.push(pcmToPush.ch);
        this.inPos += pcmToPush.ch[0].length / this.stretcherRate;
      }

      const toPull = Math.min(this.stretcher.available(), most);
      if (toPull > 0) {
        const pulled = this.stretcher.pull(toPull);
        // At the context's rate: a buffer at any other rate is resampled by
        // the browser on its own, and each boundary then hisses (#97).
        const out =
          pulled && pulled[0] && pulled[0].length > 0
            ? this.resampler.push(pulled)
            : null;
        if (out && out[0].length > 0) {
          const outRate = this.resampler.outRate;
          const len = out[0].length;
          const buf = this.ctx.createBuffer(
            this.stretcherChannels,
            len,
            outRate
          );
          for (let c = 0; c < this.stretcherChannels; c++) {
            buf.copyToChannel(out[c], c);
          }

          const node = this.ctx.createBufferSource();
          node.buffer = buf;
          if (!this.bus) {
            this.bus = this.ctx.createGain();
            this.bus.connect(this.gain);
          }
          node.connect(this.bus);
          node.start(this.nextWhen);

          const srcInfo = {
            node,
            when: this.nextWhen,
            dur: len / outRate,
            // The content it starts at: where a resync reads what was heard.
            content: this.outContent
          };
          this.sources.add(srcInfo);
          node.onended = () => this.sources.delete(srcInfo);

          this.nextWhen += len / outRate;
          // Each part of it at the tempo it was made at. The whole of it at this one's
          // is a little wrong at every change of tempo, and that adds up (12 ms in ten
          // minutes, two clocks 0.1% apart): the sound slips off the picture, and no
          // drift shows it.
          const old = left / toPull;
          this.outContent += (len / outRate) * (old * this.tempo + (1 - old) * tempo);
          this.owed -= (len / outRate) * (this.speed - tempo);
        }
      }
      this.tempo = tempo;
      if (ends) {
        this.stretcher = null;
        this.outContent = this.inPos;
      }
    }
  }

  /** The decoded audio that holds the sound of a time, if there is any. */
  blockAt(t) {
    return this.pcm.find((p) => p.t <= t + 0.002 && Math.round((t - p.t) * p.rate) < p.n);
  }

  /**
   * Nothing for this stretcher at inPos: whether it has had all of its sound. So it is where
   * other audio follows (extractPcm() gives it that of one rate and number of channels), and
   * at a short hole that no frame fills any more.
   */
  endsHere() {
    if (this.blockAt(this.inPos)) return true;
    const next = this.pcm.find((p) => p.t > this.inPos);
    if (!next || next.t - this.inPos > MAX_HOLE_S) return false;
    // What the player took out it may send again: there is time while enough is queued.
    if (this.nextWhen - this.ctx.currentTime > this.leadS / 2) return false;
    const from = this.inPos * 1e6 + 2000;
    const to = next.t * 1e6 - 2000;
    for (let i = this.lowerBound(from - MAX_HOLE_S * 1e6); i < this.chunks.length && this.chunks[i].pts < to; i++) {
      const c = this.chunks[i];
      if (c.pts + c.dur > from && this.isDecoding(c)) return false;
    }
    return true;
  }

  /**
   * Ticks the video's clock may stay on one value before that counts as a
   * stall: 4 (0.2 s) where it moves every tick, 3 times its usual step where
   * it moves in steps, never more than 2 s. A second until a few steps are seen.
   */
  stallTicks() {
    const g = this.clockGaps;
    if (g.length < 3) return 20;
    const median = g.slice().sort((a, b) => a - b)[g.length >> 1];
    return Math.min(40, Math.max(4, 3 * median));
  }

  prunePcm(beforeT) {
    if (
      !this.pcm.length ||
      this.pcm[0].t + this.pcm[0].n / this.pcm[0].rate >= beforeT
    )
      return;
    this.pcm = this.pcm.filter((p) => p.t + p.n / p.rate >= beforeT);
    // Chunks whose audio was dropped must be decodable again if we come back.
    const cut = Math.round(beforeT * 1e6);
    for (const key of this.sentToDecoder) {
      const pts = Number(key.slice(key.indexOf(':') + 1));
      if (pts < cut) this.sentToDecoder.delete(key);
    }
  }

  /**
   * The tempo of the next piece: the speed, or a little off it while the sound has
   * to come back to the picture. A silence (ahead) or a piece left out (behind)
   * would be there at once, but each is a click, and on a TV whose audio and video
   * clocks differ one comes every few seconds.
   */
  nextTempo() {
    const most = MAX_BEND * Math.max(1, this.speed);
    return this.speed - Math.max(-most, Math.min(most, this.owed / this.chunkS));
  }

  extractPcm(startT, duration) {
    let requiredLen = Math.floor(duration * this.stretcherRate);
    let extracted = Array.from(
      { length: this.stretcherChannels },
      () => new Float32Array(requiredLen)
    );
    let written = 0;

    let currT = startT;
    for (const p of this.pcm) {
      if (written >= requiredLen) break;
      if (p.t > currT + 0.002) break;
      // As in blockAt(), so that a new stretcher always gets the block it was made for.
      const startIdx = Math.max(0, Math.round((currT - p.t) * p.rate));
      if (startIdx >= p.n) continue;
      if (p.rate !== this.stretcherRate || p.ch.length !== this.stretcherChannels) break;
      const toWrite = Math.min(requiredLen - written, p.n - startIdx);

      for (let c = 0; c < this.stretcherChannels; c++) {
        extracted[c].set(
          p.ch[c].subarray(startIdx, startIdx + toWrite),
          written
        );
      }
      written += toWrite;
      currT += toWrite / p.rate;
    }

    if (written === 0) return null;
    if (written < requiredLen) {
      for (let c = 0; c < this.stretcherChannels; c++) {
        extracted[c] = extracted[c].subarray(0, written);
      }
    }
    return { ch: extracted };
  }
}
