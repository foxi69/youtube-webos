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

export class AudioEngine {
  constructor({
    win,
    speed,
    leadS = 0.4,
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
        new WsolaStretcher({
          sampleRate,
          channels,
          searchStep: 2,
          corrStep: 2
        }));

    this.ctx = new win.AudioContext();
    this.gain = this.ctx.createGain();
    this.gain.connect(this.ctx.destination);

    this.chunks = [];
    this.pcm = [];

    this.video = null;
    this.decoder = null;
    this.cfg = null;
    this.decodeGen = 0;
    this.sentToDecoder = new Set();
    this.failed = false;

    this.stretcher = null;
    this.stretcherRate = null;
    this.stretcherChannels = null;
    // Made with each stretcher (tick()).
    this.resampler = null;

    this.nextWhen = 0;
    this.inPos = 0;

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
      this.anchorPending = false;
    };
    this.onWaiting = () => {
      this.stopFuture();
      this.stretcher = null;
      this.anchorPending = true;
    };
    this.onSeeking = () => {
      this.stopFuture();
      this.stretcher = null;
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

  configure(cfg) {
    if (this.cfg && this.isSameCfg(this.cfg, cfg)) {
      return;
    }
    this.cfg = cfg;
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.decoder = null;
    this.codecs.AudioDecoder.isConfigSupported(cfg)
      .then((res) => {
        // A newer configure() may have arrived while this check was pending:
        // only the latest configuration gets a decoder.
        if (this.cfg !== cfg || this.destroyed) return;
        if (!res.supported) {
          this.reportError(
            Object.assign(new Error('Not supported'), {
              name: 'NotSupportedError'
            })
          );
          return;
        }
        this.startDecoder();
        this.decodeGen++;
        this.sentToDecoder.clear();
        this.pumpDecoder();
      })
      // A check that fails late for a replaced configuration (or after
      // destroy) is not this decoder's error, as above.
      .catch((e) => {
        if (this.cfg === cfg && !this.destroyed) this.reportError(e);
      });
  }

  /** A new decoder for the configuration; what an earlier one still gives is dropped. */
  startDecoder() {
    const decoder = new this.codecs.AudioDecoder({
      output: (data) => {
        if (decoder === this.decoder) this.onAudioData(data);
        else data.close();
      },
      error: (e) => {
        if (decoder === this.decoder) this.reportError(e);
      }
    });
    this.decoder = decoder;
    decoder.configure(this.cfg);
  }

  /**
   * Drops all the decoder was given (a seek, a reset). The stand-in tells its
   * own old output apart (legacy-decoder.js); WebCodecs' cannot be told from the
   * new by its decoder, so a new decoder takes over (startDecoder()).
   */
  restartDecoder() {
    const old = this.decoder;
    if (!old || old.state !== 'configured') return;
    if (typeof old.discard === 'function') {
      old.reset();
      old.configure(this.cfg);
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
    if (this.failed) return;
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
      const entry = { pts: ptsUs, chunk: eac, dur: durUs };
      const i = this.lowerBound(ptsUs);
      const old = this.chunks[i];
      if (old && old.pts === ptsUs) {
        // Other audio for a time already sent: decoded again, in its place.
        // The same audio again is not: a frame decoded out of turn can click.
        if (this.sentToDecoder.has(this.keyOf(old)) && !this.sameAudio(old.chunk, eac)) {
          if (this.forgetSent(old)) late = true;
          // Its middle only: rounded, its ends can touch the frames beside it.
          const mid = ptsUs + old.dur / 2;
          if (this.decoder && typeof this.decoder.discard === 'function') this.decoder.discard(mid, mid + 1);
        }
        this.chunks[i] = entry;
      } else this.chunks.splice(i, 0, entry);
    }
    if (late) this.dropLateOutput();
    this.pumpDecoder();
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

  /**
   * The decoder still has audio that must not be heard any more. The stand-in
   * leaves it out itself (its discard()); WebCodecs cannot take one frame back,
   * so a new decoder takes over. The other frames the old one had not given yet
   * go to the new one, in order, at the next pumpDecoder().
   */
  dropLateOutput() {
    const old = this.decoder;
    if (!old || old.state !== 'configured' || typeof old.discard === 'function') return;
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
    // Audio still being decoded must not bring the range back (legacy-decoder.js).
    if (this.decoder && typeof this.decoder.discard === 'function') this.decoder.discard(aUs, bUs);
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

  reset() {
    this.stopFuture();
    this.stretcher = null;
    this.anchorPending = !!this.video && !this.video.paused;
    this.chunks = [];
    this.pcm = [];
    this.sentToDecoder.clear();
    this.decodeGen++;
    this.restartDecoder();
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
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    // What it still gives, audio or an error, is no longer this engine's (startDecoder()).
    this.decoder = null;
    if (this.ctx.state !== 'closed') this.ctx.close();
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
    if (!this.decoder || this.decoder.state !== 'configured' || this.failed)
      return;
    if (!this.video) return;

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
      if (!this.sentToDecoder.has(key)) {
        this.sentToDecoder.add(key);
        // What is left there of the audio it replaces would be held twice.
        this.cutPcm(c.pts / 1e6, (c.pts + c.dur) / 1e6);
        this.decoder.decode(c.chunk);
      }
    }
  }

  stopFuture() {
    const nowCtx = this.ctx.currentTime;
    for (const s of this.sources) {
      try {
        s.node.stop(nowCtx);
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear();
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

    if (this.anchorPending && moving) {
      this.anchorPending = false;
      // A new start (a seek, a pause, a stall): what was heard before it no longer counts.
      this.lastHeard = null;
      this.nextWhen = nowCtx + 0.03;
      this.outContent = seenT + (this.nextWhen - nowCtx) * this.speed;
      this.inPos = this.outContent;
      this.stretcher = null;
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
    this.drifts = this.drifts || [];
    this.drifts.push(drift);
    if (this.drifts.length > DRIFT_WINDOW) this.drifts.shift();
    const last2 = this.drifts.slice(-2);
    const jumped =
      Math.abs(drift) > 0.5 ||
      (last2.length === 2 &&
        last2.every((d) => Math.abs(d) > 0.25) &&
        last2[0] * last2[1] > 0);

    if (jumped || starving) {
      // Heard so far: where the sources that have started are, from the
      // content each one starts at. Not from nextWhen or outContent, which a
      // soft correction moves on (a silence, or content skipped) without
      // touching the sources already queued. None started (the ones played
      // gone at their end, a silence playing): the next one's start, where the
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
      this.drifts = [];
      this.lastSoftFix = nowCtx;
    } else if (
      this.stretcher &&
      this.drifts.length >= DRIFT_WINDOW &&
      nowCtx - (this.lastSoftFix || 0) >= 1.5
    ) {
      const mean = this.drifts.reduce((a, b) => a + b, 0) / this.drifts.length;
      if (Math.abs(mean) > 0.045) {
        this.softCorrect(0.7 * mean);
        this.lastSoftFix = nowCtx;
        this.drifts = [];
      }
    }

    while (this.nextWhen < nowCtx + this.leadS) {
      if (!this.stretcher) {
        let blockIdx = this.pcm.findIndex(
          (p) =>
            p.t <= this.inPos + 0.002 && p.t + p.n / p.rate > this.inPos - 0.002
        );
        if (blockIdx === -1) {
          blockIdx = this.pcm.findIndex((p) => p.t > this.inPos);
          if (blockIdx === -1) break;
          const p = this.pcm[blockIdx];
          if (p.t - this.inPos > 0.1) break;
          this.inPos = p.t;
        }
        const b = this.pcm[blockIdx];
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

      const pcmToPush = this.extractPcm(this.inPos, this.chunkS * this.speed);
      if (!pcmToPush || pcmToPush.ch[0].length === 0) {
        break;
      }

      this.stretcher.push(pcmToPush.ch);
      this.inPos += pcmToPush.ch[0].length / this.stretcherRate;

      const avail = this.stretcher.available();
      if (avail > 0) {
        const toPull = Math.min(
          avail,
          Math.floor(this.chunkS * this.stretcherRate)
        );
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
          node.connect(this.gain);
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
          this.outContent += (len / outRate) * this.speed;
        }
      }
    }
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

  softCorrect(drift) {
    if (drift > 0) {
      this.nextWhen += drift / this.speed;
      return;
    }
    const want = Math.round((-drift / this.speed) * this.stretcherRate);
    const n = Math.min(want, this.stretcher.available());
    if (n > 0) {
      this.stretcher.pull(n);
      this.outContent += (n / this.stretcherRate) * this.speed;
    }
    // Not enough output ready yet: skip the rest in the input instead.
    const rest = ((want - n) / this.stretcherRate) * this.speed;
    if (rest > 0) {
      this.inPos += rest;
      this.outContent += rest;
    }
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
      const pEndT = p.t + p.n / p.rate;
      if (pEndT < currT - 0.002) continue;
      if (p.t > currT + 0.002) {
        break;
      }
      const startIdx = Math.max(0, Math.round((currT - p.t) * p.rate));
      const rem = requiredLen - written;
      const toWrite = Math.min(rem, p.n - startIdx);
      if (toWrite <= 0) continue;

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
