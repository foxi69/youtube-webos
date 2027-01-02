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
// picture (nextTempo()): a part of the speed, below 1x a part of 1x. So small a
// change of tempo is not noticed.
const MAX_BEND = 0.04;
// After a start a TV may play the picture at another pace than the speed: one on webOS 26
// does so for 1 to 3 s at the speeds between 1x and 2x, H.264 at 1x, and some videos in VP9
// and AV1 in between. The sound goes at the picture's own pace then (followPace()): once
// the picture is PACE_OFF_S (content) from where it should be twice in a row, its pace is
// taken from the last PACE_WINDOW_S. One nearer to the last than PACE_SAME, a part of the
// speed, is the same, and one that near to 1x is 1x. At another pace, PACE_BACK_S towards
// the speed within that window is enough, and is taken for the speed: until the sound
// follows, it is off the picture. Where it took longer, the pace was a little wrong, and is
// put right once it was watched for PACE_KNOWN_S.
const PACE_OFF_S = 0.1;
const PACE_BACK_S = 0.05;
const PACE_WINDOW_S = 0.4;
const PACE_KNOWN_S = 1;
const PACE_SAME = 0.08;
// The picture changes its pace as long after each start. From the second one on the sound does
// so with it: planned TURN_AHEAD_S before, and looked at again TURN_OVER_S after. One that is
// seen to go back within TURN_BACK_S did not come (noteTurn()).
const TURN_AHEAD_S = 0.2;
const TURN_OVER_S = 0.1;
const TURN_BACK_S = 0.3;
// The queue is made anew from this long after now (s) on: what comes sooner may play already.
const REQUEUE_AFTER_S = 0.15;
// The old sound goes down to nothing over this (s), as the new comes up in its first
// half window (wsola.js).
const REQUEUE_FADE_S = 0.023;
// The sound is further off by then, so its tempo may bend by this part of the pace.
const PACE_BEND = 0.4;
// At the speed for this long (s), the picture is no longer watched.
const SETTLED_S = 3;
// The audio clock (AudioContext.currentTime), in ticks on one value: from
// CTX_STEP_TICKS on it stands. It is set going (holdForClock()) after
// CTX_STALL_TICKS, or at once in a context that says it does not run. A try each
// second, and after CTX_TRIES of them the speed is given up: 1x with its sound
// beats a faster picture without any.
const CTX_STEP_TICKS = 5;
const CTX_STALL_TICKS = 20;
const CTX_TRIES = 10;
// How often the browser may take the decoder back with no sound from it in between (decoderReclaimed()).
const RECLAIM_TRIES = 5;
// How far the decoder's own count of time may be off (us, checkCount()): late, more than WebM's
// whole milliseconds explain; early, until the sound is seen to come before the picture.
const COUNT_LATE_US = 2000;
const COUNT_EARLY_US = 45000;
// Sound stopped in the middle goes down to nothing over this (s): a wave cut off is a click.
const FADE_S = 0.005;
// A context stays open this long (s) after such a stop: closed, it drops what its output
// has not played yet, and the fade with it.
const CLOSE_AFTER_S = 0.5;

// The longest hole in the sound (s) that is waited through. Behind a longer one the sound
// starts anew, once the picture is there.
const MAX_HOLE_S = 0.1;

// Sound queued ahead (s), so that it lasts while the page's thread is busy. A/V
// sync goes by the scheduled times, and a pause or a seek stops the queue at once.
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
    // The queued sound plays into this node, which fades it out when it is stopped
    // (stopFuture()). The next sound then gets a new one.
    this.bus = null;
    this.fadedAt = -Infinity;

    this.chunks = [];
    this.pcm = [];
    // cutPcm() has cut since the last sort: what it left of two blocks may be out of order.
    this.pcmCut = false;

    this.video = null;
    // The configuration of what is sent now, all there were, and those of them the TV has
    // said it plays (configure()).
    this.cfg = null;
    this.cfgs = [];
    this.playable = new Set();
    // The decoder with the configuration it is for, and the ones before it that only
    // finish what they were given (changeDecoder()).
    this.decoder = null;
    this.decoderCfg = null;
    this.reclaims = 0;
    this.leaving = [];
    // A frame given to the decoder bears this number (`sent`). A seek adds one to it, so no
    // frame counts as given any more. There is none before `sentFrom` (us).
    this.decodeGen = 0;
    this.sentFrom = Infinity;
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
    // Arrays used again each time: for a piece of sound (extractPcm()), and for
    // taking mixed channels apart (onAudioData()).
    this.piece = [];
    this.mixed = new Float32Array(0);

    this.nextWhen = 0;
    this.inPos = 0;
    // Seconds of content the sound is ahead of the picture (below 0: behind it)
    // that its tempo has still to make good (nextTempo()).
    this.owed = 0;
    // The tempo of the last piece (tick()).
    this.tempo = speed;
    // How fast the picture plays, and by what part of that the tempo may bend (nextTempo()).
    this.pace = speed;
    // After each kind of start (startAnew()), when the picture changed its pace: { at, pace },
    // `at` s after it. And of this start: its kind, when it was, how many of its changes are
    // behind, and until when nothing is read from the video's clock (followPace()).
    this.turns = {};
    this.startKind = '';
    this.startedAt = 0;
    this.turned = 0;
    this.blindUntil = 0;
    this.bend = MAX_BEND;
    // While the picture is watched after a start (followPace()): where it was of late ({ t, now },
    // `now` by the page's clock), since where at this pace, and how far off that it was at the
    // last look. `places` is null once it is no longer watched.
    this.places = null;
    this.paceFrom = null;
    this.paceOff = 0;

    this.sources = new Set();

    this.volume = 1;
    this.muted = false;

    this.lastVideoTime = -1;
    this.anchorPending = false;
    // The video's clock as last seen to change: its time, the audio clock then,
    // and the ticks since (tick()). The ticks between its changes tell its
    // normal steps from a stall.
    this.clockT = 0;
    this.clockAt = 0;
    this.clockTicks = 0;
    this.clockGaps = [];
    this.gapFromHere = false;
    // The audio clock as last seen: its time, the ticks it has stood there, and
    // whether the sound waits for it. Of its wakes (holdForClock()): the tick of
    // the next try, the tries so far, the clock's time at the last, the silence
    // playing for it, and how many there were.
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
      // An error here would repeat every 50 ms with no sound: passed on, it
      // brings the speed back to 1x.
      try {
        this.tick();
      } catch (e) {
        this.reportError(e);
      }
    }, 50);

    this.onPause = () => {
      // Silent at once, the buffer that is playing included. The sound starts
      // anew with the picture's next movement.
      this.stopFuture();
      this.stretcher = null;
      this.startAnew('pause');
    };
    this.onWaiting = () => {
      this.stopFuture();
      this.stretcher = null;
      // The picture stands here: what it moved since the last tick is no new start (tick()).
      this.lastVideoTime = this.video.currentTime;
      this.startAnew('stall');
    };
    this.onSeeking = () => {
      this.stopFuture();
      this.stretcher = null;
      // Nor is the jump itself, when it is a short one.
      this.lastVideoTime = this.video.currentTime;
      // The browser sends `waiting` only for the first of two quick jumps.
      this.startAnew('jump');
      this.decodeGen++;
      // Decoded again around the new position anyway: kept, the blocks would
      // pile up with every seek back.
      this.pcm = [];
      this.restartDecoder();
    };
    this.onPlaying = () => {
      // Told late, on a busy page: a tick has started the sound already, and
      // anchored anew it would be heard twice.
      if (this.sources.size) return;
      this.lastVideoTime = this.video.currentTime;
      this.startAnew('stall');
    };
  }

  /** The sound starts anew with the picture's next movement. `kind`: what stopped it, as the picture starts otherwise after each. */
  startAnew(kind) {
    if (!this.anchorPending || kind === 'jump') this.startKind = kind;
    this.anchorPending = true;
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
    if (!this.video.paused) this.startAnew('load');
  }

  setVolume(v, muted) {
    this.volume = v;
    this.muted = muted;
    this.gain.gain.value = muted ? 0 : v;
  }

  /**
   * The configuration of what push() brings from now on. What came before keeps its own:
   * much of the old sound may still be to come.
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
        // Asked for again, it is checked again.
        this.cfgs = this.cfgs.filter((c) => c !== cfg);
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
        if (!isOurs()) return;
        if (e && e.name === 'QuotaExceededError' && this.reclaims < RECLAIM_TRIES) this.decoderReclaimed();
        else this.reportError(e);
      }
    });
    this.decoder = decoder;
    this.sentEnd = null;
    this.countEarly = 0;
    decoder.configure(this.decoderCfg);
  }

  /**
   * A decoder for frames of another configuration. The one before still gives what it was
   * sent, up to the change, and is closed then.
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

  /**
   * The browser takes the decoder back once another input or app is in front. What it still
   * had goes to a new one, which the next pump starts (pumpDecoder()).
   */
  decoderReclaimed() {
    this.reclaims++;
    this.closeLeaving();
    this.chunks.forEach((c) => {
      if (this.isDecoding(c)) c.sent = -1;
    });
    const old = this.decoder;
    this.decoder = null;
    this.decoderCfg = null;
    if (old && old.state !== 'closed') old.close();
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
   * Drops all the decoders were given (a seek). The stand-in
   * (legacy-decoder.js) leaves out its old output itself; with WebCodecs the
   * old cannot be told from the new, so a new decoder takes over
   * (startDecoder()).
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
      // Put in its place by a binary search: there can be minutes of audio, and
      // this runs at every append.
      const entry = { pts: ptsUs, chunk: eac, dur: durUs, cfg: this.cfg, sent: -1 };
      const i = this.lowerBound(ptsUs);
      const old = this.chunks[i];
      if (old && old.pts === ptsUs) {
        // Other audio for a time already sent is decoded again, in its place.
        // The same audio is not: a frame decoded out of turn can click.
        if (old.sent === this.decodeGen && !this.sameAudio(old.chunk, eac)) {
          if (this.forgetSent(old)) late = true;
          // Its middle only: rounded, its ends can touch the frames beside it.
          const mid = ptsUs + old.dur / 2;
          this.leaveOut(mid, mid + 1);
        }
        entry.sent = old.sent;
        this.chunks[i] = entry;
      } else this.chunks.splice(i, 0, entry);
    }
    if (late) this.dropLateOutput();
    this.pumpDecoder();
  }

  /**
   * The player may send a part again in another configuration. Its frames have other times
   * then and take no old one's place, so the old ones that start among them go, as in a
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

  /**
   * Whether the chunk was sent and its audio has not come out yet. Sending it
   * clears its time in the PCM (pumpDecoder()), so audio there is its own.
   */
  isDecoding(c) {
    if (c.sent !== this.decodeGen) return false;
    const mid = (c.pts + c.dur / 2) / 1e6;
    return !this.pcm.some((p) => p.t <= mid && p.t + p.n / p.rate > mid);
  }

  /** Lets the chunk's time be decoded again; true when its old audio is still to come out. */
  forgetSent(c) {
    const decoding = this.isDecoding(c);
    c.sent = -1;
    return decoding;
  }

  /** The stand-in's decoders leave [aUs, bUs) out of what they still give (legacy-decoder.js). */
  leaveOut(aUs, bUs) {
    this.leaving.concat(this.decoder || []).forEach((d) => {
      if (typeof d.discard === 'function') d.discard(aUs, bUs);
    });
  }

  /**
   * Drops audio the decoder still has that must not be heard any more. The
   * stand-in leaves it out itself (leaveOut()); WebCodecs cannot take one frame
   * back, so a new decoder takes over and is given the other frames again
   * (pumpDecoder()).
   */
  dropLateOutput() {
    const old = this.decoder;
    if (!old || old.state !== 'configured' || typeof old.discard === 'function') return;
    this.closeLeaving();
    this.chunks.forEach((c) => {
      if (this.isDecoding(c)) c.sent = -1;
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
    // The queued sound may hold the discarded part: it is stopped and starts
    // anew, past the hole.
    if (this.stretcher && !this.anchorPending) {
      const nowCtx = this.ctx.currentTime;
      let queuedFrom = this.outContent;
      // Each piece at its own tempo: together they may be well off the pace (PACE_BEND).
      this.sources.forEach((s) => {
        if (s.when + s.dur > nowCtx) queuedFrom = Math.min(queuedFrom, s.content + Math.max(0, nowCtx - s.when) * s.tempo);
      });
      if (a < this.outContent && b > queuedFrom) {
        this.stopFuture();
        this.stretcher = null;
        this.startAnew('sound');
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
    this.pcmCut = true;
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
    // Frees the audio even when something still holds the engine.
    this.chunks = [];
    this.pcm = [];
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
    this.reclaims = 0;
    const t = data.timestamp / 1e6;
    const rate = data.sampleRate;
    const n = data.numberOfFrames;
    const count = data.numberOfChannels;
    const chs = [];
    // Chromium 94 (webOS 23) cannot convert in copyTo(): it throws for Opus, which it
    // decodes with the channels interleaved. Those are taken apart here.
    if (data.format === 'f32' && this.mixed.length < n * count) this.mixed = new Float32Array(n * count);
    const mixed = data.format === 'f32' ? this.mixed : null;
    if (mixed) data.copyTo(mixed, { planeIndex: 0 });
    for (let i = 0; i < count; i++) {
      const buf = new Float32Array(n);
      if (mixed) for (let j = 0; j < n; j++) buf[j] = mixed[j * count + i];
      else data.copyTo(buf, { planeIndex: i, format: 'f32-planar' });
      chs.push(buf);
    }
    data.close();

    // In order of time. A block nearly always goes at the end, so they are sorted only when
    // it does not.
    const last = this.pcm[this.pcm.length - 1];
    this.pcm.push({ t, n, rate, ch: chs });
    if (this.pcmCut || (last && last.t > t)) this.pcm.sort((a, b) => a.t - b.t);
    this.pcmCut = false;
  }

  pumpDecoder() {
    if (this.failed || !this.video) return;
    // A new decoder in the background would be taken back too.
    if (!this.decoder && this.reclaims && this.win.document.hidden) return;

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
      if (c.sent === this.decodeGen) continue;
      // Not answered for yet (configure()): it waits, and what follows it, to keep their order.
      if (!this.playable.has(c.cfg)) break;
      if (this.decoderCfg !== c.cfg) this.changeDecoder(c.cfg);
      if (this.decoder.state !== 'configured') break;
      c.sent = this.decodeGen;
      if (c.pts < this.sentFrom) this.sentFrom = c.pts;
      // What is left there of the audio it replaces would be held twice.
      this.cutPcm(c.pts / 1e6, (c.pts + c.dur) / 1e6);
      this.checkCount(c);
      this.decoder.decode(c.chunk);
    }
  }

  /**
   * WebCodecs does not keep the frames' times: it counts on from the first frame it got.
   * Where a frame does not follow the last one (another video joined on, a hole, a part
   * sent again) that count goes wrong, and the sound leaves the picture or is cut away. So
   * the decoder is emptied there, and counts anew from this frame's time. The stand-in
   * keeps the frames' own times (legacy-decoder.js).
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
   * Stops all that is queued, what plays with a fade. No fade while the audio clock
   * stands: it would be a blip once the clock goes on. What requeue() fades out at that
   * moment may end by its own fade, REQUEUE_FADE_S at most.
   */
  stopFuture() {
    const nowCtx = this.ctx.currentTime;
    const fade = this.ctxFrozenTicks < CTX_STEP_TICKS ? FADE_S : 0;
    // They play into two nodes where the queue was just made anew (requeue()).
    while (this.sources.size) {
      const [{ bus }] = this.sources;
      this.stopSources(Array.from(this.sources).filter((s) => s.bus === bus), nowCtx, fade);
    }
  }

  /** Stops these sources, which all play into one node, at `at`, with a fade from there on. */
  stopSources(list, at, fade) {
    const { bus } = list[0];
    if (fade) {
      // Before the stops: what the browser renders until it is there goes on in full.
      bus.gain.cancelScheduledValues(at);
      bus.gain.setValueAtTime(1, at);
      bus.gain.linearRampToValueAtTime(0, at + fade);
    }
    list.forEach((s) => {
      try {
        s.node.stop(at + fade);
      } catch {
        /* already stopped */
      }
      this.sources.delete(s);
    });
    if (this.bus === bus) this.bus = null;
    if (!fade) {
      // With what requeue() left in it.
      bus.disconnect();
      return;
    }
    list[list.length - 1].node.onended = () => bus.disconnect();
    this.fadedAt = at;
  }

  /** A new start: the picture is taken to play at the speed, and to change its pace as after the last one of its kind. */
  watchPace() {
    this.turns[this.startKind] = this.turns[this.startKind] || [];
    this.pace = this.speed;
    this.startedAt = this.win.performance.now() / 1000;
    this.turned = 0;
    this.blindUntil = 0;
    this.bend = MAX_BEND;
    this.clearPlaces();
  }

  /** The picture was seen to change its pace, `at` s after the start: kept for the next one. */
  noteTurn(at, pace) {
    const turns = this.turns[this.startKind];
    if (this.turned && at < turns[this.turned - 1].at + TURN_BACK_S) turns.splice(--this.turned, 1);
    if (pace !== (this.turned ? turns[this.turned - 1].pace : this.speed)) turns.splice(this.turned++, 0, { at, pace });
    // The same one, planned for later.
    if (turns[this.turned] && turns[this.turned].pace === pace) turns.splice(this.turned, 1);
  }

  clearPlaces() {
    this.places = [];
    this.paceFrom = null;
    this.paceOff = 0;
  }

  /**
   * Watches how fast the picture plays after a start. By the page's clock: the audio's may
   * move in steps. Where that is not the pace the sound was queued for, it is queued anew at
   * the picture's own, and its tempo makes good what it is off by then. A resync would be a
   * short silence, again and again until the picture plays at its speed. That goes for a leap
   * of the video's clock right after the start as well: a slow start may begin with one.
   */
  followPace(moving) {
    const { places, speed } = this;
    const here = { t: this.clockT, now: this.win.performance.now() / 1000 };
    // A jump tells no pace: it starts anew from there, at the same one.
    if (!moving || here.now < this.blindUntil) {
      this.clearPlaces();
      return;
    }
    if (this.blindUntil) {
      this.blindUntil = 0;
      this.requeue();
    }
    const next = this.turns[this.startKind][this.turned];
    if (next && here.now > this.startedAt + next.at - TURN_AHEAD_S) {
      // Until then the picture goes on as it does.
      this.requeue();
      this.pace = next.pace;
      this.turned++;
      this.blindUntil = this.startedAt + next.at + TURN_OVER_S;
      this.clearPlaces();
      return;
    }
    if (!this.paceFrom) this.paceFrom = here;
    places.push(here);
    // Three at least, as a clock that moves in steps gives few.
    while (places.length > 3 && here.now - places[0].now > PACE_WINDOW_S) places.shift();
    const since = here.now - this.paceFrom.now;
    if (this.pace === speed && since > SETTLED_S) {
      this.places = null;
      this.bend = MAX_BEND;
      return;
    }

    const last = this.paceOff;
    this.paceOff = here.t - this.paceFrom.t - since * this.pace;
    const back = (speed - this.pace) * this.paceOff > 0;
    if (Math.min(Math.abs(last), Math.abs(this.paceOff)) < (back ? PACE_BACK_S : PACE_OFF_S) || last * this.paceOff < 0) return;
    // Seen for too short a time yet to tell its pace.
    const [first] = places;
    if (places.length < 3 || here.now - first.now < PACE_WINDOW_S / 2) return;
    const soon = Math.abs(here.t - first.t - (here.now - first.now) * this.pace) >= PACE_BACK_S;
    const pace = back && soon ? speed : this.seenPace();
    const same = Math.abs(pace - this.pace) < PACE_SAME * speed;
    // For the sound still to come: what is queued stays. At the speed, it only stood for a moment.
    if (same && this.pace !== speed) {
      if (since < PACE_KNOWN_S) return;
      const known = this.limitPace(this.pace + this.paceOff / since);
      this.pace = Math.abs(known - speed) < PACE_SAME * speed ? speed : known;
      this.makeGood();
    }
    const off = this.paceOff;
    this.paceFrom = here;
    this.paceOff = 0;
    if (same) return;
    const was = this.pace;
    this.pace = pace !== speed && Math.abs(pace - 1) < PACE_SAME ? 1 : pace;
    if (this.pace !== was) this.noteTurn(Math.max(0, here.now - this.startedAt - off / (this.pace - was)), this.pace);
    this.requeue();
  }

  /**
   * The pace between every two places, and the middle one of them: a moment the picture
   * stood in between does not count.
   */
  seenPace() {
    const paces = [];
    this.places.forEach((a, i) => {
      this.places.slice(i + 1).forEach((b) => { paces.push((b.t - a.t) / (b.now - a.now)); });
    });
    return this.limitPace(paces.sort((a, b) => a - b)[paces.length >> 1]);
  }

  /** One that can be listened to: not below half of 1x or of the speed, nor far above them. */
  limitPace(pace) {
    return Math.min(1.25 * Math.max(1, this.speed), Math.max(0.5 * Math.min(1, this.speed), pace));
  }

  /** Queues the sound anew at the picture's pace, from a little after now on, where the old fades out. */
  requeue() {
    const soon = this.ctx.currentTime + REQUEUE_AFTER_S;
    // In the order they play.
    const old = Array.from(this.sources).filter((s) => s.when >= soon);
    // Nothing that far ahead: what comes next is at the new pace anyway.
    if (!old.length) return;
    const [from] = old;
    // Where all that plays into its node is still to come, as in a wait for the picture or just
    // after the last time, there is nothing to fade, and a pause would not find the fading part.
    const plays = Array.from(this.sources).some((s) => s.when < soon && s.bus === from.bus);
    this.stopSources(old, from.when, plays ? REQUEUE_FADE_S : 0);
    this.bend = PACE_BEND;
    this.nextWhen = from.when;
    this.outContent = from.content;
    this.inPos = from.content;
    this.stretcher = null;
    this.makeGood();
  }

  /** The tempo makes good all that the next piece is off the picture. */
  makeGood() {
    this.owed = this.outContent - (this.clockT + (this.nextWhen - this.clockAt) * this.pace);
    this.drifts = [];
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
   * Whether the sound waits for the audio clock this tick. A TV may stop that clock
   * once nothing has played for a while, and it goes on only when a source starts
   * at or before the time it stands at, which this engine's own never do. So the
   * queue is stopped, and the clock is set going by a silence started at once, or
   * by resume() where the context says that it does not run. The sound then starts
   * at the picture's next movement, as after a seek.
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
    this.startAnew('sound');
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
   * Starts a silence at once, as long as the engine's queue, so that it plays
   * until the sound's own sources follow. It is not one of `sources`, as
   * nothing is heard of it.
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
    // Only a small step forward is the picture moving: a large jump is a seek.
    // A clock that moves in steps (below) moves as far as the time since its
    // last step, up to a second of it.
    const moving =
      delta > 0 &&
      delta < 0.5 * Math.max(1, this.speed) + Math.min(nowCtx - this.clockAt, 1) * this.speed;

    // webOS 4-6 update currentTime in steps: it stays the same while the
    // picture plays on, then jumps ahead. So the video's position is where
    // currentTime last changed to, moved on by the audio clock since.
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
    let seenT = this.clockT + (nowCtx - this.clockAt) * this.pace;

    if (this.holdForClock(delta)) {
      this.lastVideoTime = currT;
      return;
    }

    if (this.anchorPending && moving) {
      this.anchorPending = false;
      // A new start (a seek, a pause, a stall): what was heard before it no longer counts.
      this.lastHeard = null;
      this.watchPace();
      this.nextWhen = nowCtx + 0.03;
      this.outContent = seenT + (this.nextWhen - nowCtx) * this.pace;
      this.inPos = this.outContent;
      this.stretcher = null;
      this.owed = 0;
      this.drifts = [];
    }
    this.lastVideoTime = currT;

    if (this.anchorPending) return;

    // The video's clock stands longer than it normally does (buffering, with no
    // 'pause'): the queued sound is stopped, and starts anew once the picture
    // moves.
    if (this.clockTicks >= this.stallTicks()) {
      this.stopFuture();
      this.stretcher = null;
      this.startAnew('stall');
      this.drifts = [];
      return;
    }

    // Between two steps of the video's clock there is nothing to see.
    if (this.places && delta !== 0) {
      this.followPace(moving);
      seenT = this.clockT + (nowCtx - this.clockAt) * this.pace;
    }

    const predictedT = seenT + (this.nextWhen - nowCtx) * this.pace;
    const drift = this.outContent - predictedT;
    const starving = this.nextWhen <= nowCtx;

    // The TV's audio clock moves in steps, so a single reading of the drift is noisy even
    // when sound and picture are aligned:
    // - a real jump (a seek without events, a stall) is one reading beyond 500 ms, or two in
    //   a row beyond 250 ms on the same side: a hard resync;
    // - otherwise only the mean of about 1.5 s of readings counts, with at most one soft
    //   correction every 1.5 s, of 70% of it.
    // A reading is kept without what an earlier correction still has to make good. A clock
    // that stands tells no drift.
    const standing = this.ctxFrozenTicks >= CTX_STEP_TICKS;
    this.drifts = this.drifts || [];
    if (!standing) this.drifts.push(drift - this.owed);
    if (this.drifts.length > DRIFT_WINDOW) this.drifts.shift();
    // What the tempo has yet to make good after a change of pace (requeue()) is no jump.
    const known = this.bend === PACE_BEND ? this.owed : 0;
    const last2 = this.drifts.slice(-2).map((d) => d + this.owed - known);
    const jumped =
      !standing &&
      (Math.abs(drift - known) > 0.5 ||
        (last2.length === 2 &&
          last2.every((d) => Math.abs(d) > 0.25) &&
          last2[0] * last2[1] > 0));

    if (jumped || starving) {
      // Heard so far, from the sources that have started: the queue may hold a
      // silence or a hole, so nextWhen and outContent do not tell. None started: the
      // start of the next one. Nothing queued: all of it was heard.
      let heard = null;
      let next = null;
      for (const s of this.sources) {
        if (s.when > nowCtx) {
          if (next === null || s.content < next) next = s.content;
          continue;
        }
        const at = s.content + Math.min(nowCtx - s.when, s.dur) * s.tempo;
        if (heard === null || at > heard) heard = at;
      }
      // Still waiting after the last resync, its sources not started: what was
      // heard then.
      if (heard === null && this.lastHeard && nowCtx < this.lastHeard.until) heard = this.lastHeard.content;
      if (heard === null) heard = next !== null ? next : this.outContent;
      const ahead = heard - seenT;
      this.stopFuture();
      this.sources.clear();
      // Up to MAX_WAIT_S ahead of a picture that plays slower for a while
      // (after a reload), the sound goes on from what was heard once the
      // picture is there: a short silence, not the last words twice. Further
      // ahead, the video went back (a jump without an event), and the sound
      // goes there.
      const wait = !starving && ahead > 0 && ahead <= MAX_WAIT_S ? ahead / this.pace : 0;
      this.nextWhen = nowCtx + 0.03 + wait;
      this.lastHeard = { content: heard, until: this.nextWhen };
      this.outContent = seenT + (this.nextWhen - nowCtx) * this.pace;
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
          // After a hole the sound waits until the picture is there: at once, it would stay
          // that much early, and no drift shows it.
          const hole = b.t - this.inPos;
          if (hole > MAX_HOLE_S) break;
          this.nextWhen += hole / this.pace;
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
        // Brings the stretcher's output to the context's rate, in one stream
        // that starts and ends with the stretcher.
        this.resampler = new StreamResampler({
          inRate: b.rate,
          outRate: this.ctx.sampleRate,
          channels: b.ch.length
        });
      }

      const tempo = this.nextTempo();
      // At exactly 1 the stretcher hands the sound on as it is, and drops what it still holds.
      this.stretcher.setSpeed(tempo === 1 ? 1.000001 : tempo);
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
        // At the context's rate: the browser would resample each buffer on its
        // own, and every boundary would hiss.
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

          // Each part of it at the tempo it was made at: the whole at this one's would
          // be a little wrong at every change of tempo, which adds up, and no drift
          // shows it.
          const old = left / toPull;
          const srcInfo = {
            node,
            bus: this.bus,
            when: this.nextWhen,
            dur: len / outRate,
            // The content it starts at, and how fast it goes on: where a resync reads what was heard.
            content: this.outContent,
            tempo: old * this.tempo + (1 - old) * tempo
          };
          this.sources.add(srcInfo);
          node.onended = () => this.sources.delete(srcInfo);

          this.nextWhen += len / outRate;
          this.outContent += (len / outRate) * srcInfo.tempo;
          this.owed -= (len / outRate) * (this.pace - tempo);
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
   * With nothing for this stretcher at inPos: whether it has had all of its sound. So it has
   * where audio of another rate or number of channels follows, and at a short hole that no
   * frame fills any more.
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
   * How many ticks the video's clock may stay on one value before that counts as
   * a stall: 3 times its usual step, from 0.2 to 2 s; a second until a few steps
   * are seen.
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
    for (let i = this.lowerBound(this.sentFrom); i < this.chunks.length && this.chunks[i].pts < cut; i++) this.chunks[i].sent = -1;
    this.sentFrom = Math.max(this.sentFrom, cut);
  }

  /**
   * The tempo of the next piece: the picture's pace, or off it (`bend`) while the sound has
   * to come back to the picture. A silence or a piece left out would do that at once, but
   * each is a click.
   */
  nextTempo() {
    // At most half the pace: at 0.25x a picture may play so slowly that the tempo got to nothing.
    const most = Math.min(this.bend * Math.max(1, this.pace), this.pace / 2);
    return this.pace - Math.max(-most, Math.min(most, this.owed / this.chunkS));
  }

  /** The decoded audio from startT on, `duration` or as much as there is, or null: views, good until the next call. */
  extractPcm(startT, duration) {
    const { piece } = this;
    const requiredLen = Math.floor(duration * this.stretcherRate);
    for (let c = 0; c < this.stretcherChannels; c++) {
      // A little more than asked for: the tempo bends (nextTempo()).
      if (!piece[c] || piece[c].length < requiredLen) piece[c] = new Float32Array(Math.ceil(requiredLen * 1.1));
    }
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
        piece[c].set(
          p.ch[c].subarray(startIdx, startIdx + toWrite),
          written
        );
      }
      written += toWrite;
      currT += toWrite / p.rate;
    }

    if (written === 0) return null;
    return { ch: piece.slice(0, this.stretcherChannels).map((samples) => samples.subarray(0, written)) };
  }
}
