// The search for the place where the next frame joins best (_bestStart()) goes over
// the first channel thinned to about COARSE_HZ, then over the samples themselves
// around the best place found, FINE_HZ of them a second. It was a comparison of every
// second sample at every second place, ten times the work for frames that joined no
// better: such a search takes about a fifth of the page's one thread on a TV of 2017
// (measured by the author of Bolli YouTube, whose player searches in two steps too).
const COARSE_HZ = 6000;
const FINE_HZ = 12000;

/**
 * Moves the samples from `from` to `to` to the start of the array. Not by
 * copyWithin(): Chromium 53 (webOS 4) copies there one by one in script, which
 * took longer than all the rest of the stretching.
 */
function moveToStart(samples, from, to) {
  samples.set(samples.subarray(from, to));
}

/**
 * Changes how long audio lasts without changing its pitch (WSOLA: waveform
 * similarity overlap-add). It cuts the sound into short overlapping windows
 * and joins them closer together or further apart, each time where the two
 * waves fit best. Why: see mse-hook.js.
 */
export class WsolaStretcher {
  constructor({
    sampleRate,
    channels,
    frameMs = 46,
    searchMs = 12
  }) {
    this.sampleRate = sampleRate;
    this.channels = channels;
    this.speed = 1;

    // Ensure W is even for exact 50% overlap
    this.W = Math.round((frameMs * sampleRate) / 1000);
    if (this.W % 2 !== 0) this.W++;

    this.Hs = this.W / 2;
    this.S = Math.round((searchMs * sampleRate) / 1000);

    // The samples in one of the thinned sound, and how far apart the ones compared
    // in the second step are. The thinned sounds are kept: a frame comes 43 times a second.
    this.thin = Math.max(1, Math.round(sampleRate / COARSE_HZ));
    this.fineStep = Math.max(1, Math.round(sampleRate / FINE_HZ));
    this.thinTarget = new Float32Array(Math.floor(this.Hs / this.thin));
    this.thinPlaces = new Float32Array(this.thinTarget.length + Math.floor(this.S / this.thin));

    this.window = new Float32Array(this.W);
    for (let i = 0; i < this.W; i++) {
      this.window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (this.W - 1)));
    }

    this.inBuffer = Array.from(
      { length: channels },
      () => new Float32Array(this.W * 4)
    );
    this.inLen = 0; // Number of valid samples in inBuffer

    this.outBuffer = Array.from(
      { length: channels },
      () => new Float32Array(this.W * 4)
    );
    // Where the next frame is written. A frame covers W samples from here and
    // moves it on by Hs: the samples before outLen have had both overlapping
    // halves added and are final; the Hs after it hold the newest frame's
    // second half, waiting for the next frame's first.
    this.outLen = 0;

    // How many of the final samples have been pulled.
    this.outReadPos = 0;

    this.idealInputPos = 0;

    this.lastChosenStart = 0; // t_{k-1}
    this.isFirstFrame = true;
  }

  setSpeed(s) {
    this.speed = s;
  }

  _ensureInCapacity(required) {
    if (this.inBuffer[0].length >= required) return;
    let newCap = this.inBuffer[0].length;
    while (newCap < required) newCap *= 2;
    for (let c = 0; c < this.channels; c++) {
      const nb = new Float32Array(newCap);
      nb.set(this.inBuffer[c]);
      this.inBuffer[c] = nb;
    }
  }

  _ensureOutCapacity(required) {
    if (this.outBuffer[0].length >= required) return;
    let newCap = this.outBuffer[0].length;
    while (newCap < required) newCap *= 2;
    for (let c = 0; c < this.channels; c++) {
      const nb = new Float32Array(newCap);
      nb.set(this.outBuffer[c]);
      this.outBuffer[c] = nb;
    }
  }

  push(channelArrays) {
    const len = channelArrays[0].length;
    this._ensureInCapacity(this.inLen + len);
    for (let c = 0; c < this.channels; c++) {
      this.inBuffer[c].set(channelArrays[c], this.inLen);
    }
    this.inLen += len;

    if (this.speed === 1) {
      this._ensureOutCapacity(this.outLen + len);
      for (let c = 0; c < this.channels; c++) {
        this.outBuffer[c].set(channelArrays[c], this.outLen);
      }
      this.outLen += len;

      this.inLen = 0;
      this.idealInputPos = 0;
      this.lastChosenStart = 0;
      this.isFirstFrame = true;
      return;
    }

    this._process();
  }

  _process() {
    if (this.speed === 1) return; // Handled in push/bypass

    while (true) {
      const minRequired =
        Math.floor(this.idealInputPos) + Math.floor(this.S / 2) + this.W;
      if (this.inLen < minRequired) break;

      // A frame writes W samples from outLen: typed arrays silently drop writes
      // past their end, so the capacity must cover the whole frame, not Hs.
      this._ensureOutCapacity(this.outLen + this.W);

      if (this.isFirstFrame) {
        const start = Math.floor(this.idealInputPos);
        // Nothing before it to overlap with: its first half only fades in.
        for (let c = 0; c < this.channels; c++) this.outBuffer[c].fill(0, this.outLen, this.outLen + this.W);
        this._addFrame(start);
        this.lastChosenStart = start;
        this.outLen += this.Hs;
        this.idealInputPos += this.Hs * this.speed;
        this.isFirstFrame = false;
        continue;
      }

      const target = this.lastChosenStart + this.Hs;
      const searchCenter = Math.floor(this.idealInputPos);
      let searchStart = searchCenter - Math.floor(this.S / 2);
      let searchEnd = searchCenter + Math.floor(this.S / 2);

      if (searchStart < 0) searchStart = 0;
      if (searchEnd + this.W > this.inLen) searchEnd = this.inLen - this.W;

      const bestOffset = this._bestStart(target, searchStart, searchEnd);
      this.lastChosenStart = bestOffset;

      this._addFrame(bestOffset);

      this.outLen += this.Hs;
      this.idealInputPos += this.Hs * this.speed;

      // Shift inBuffer if we have processed far enough
      const maxKeepStart = Math.min(
        this.lastChosenStart,
        Math.floor(this.idealInputPos - this.S / 2)
      );
      if (maxKeepStart > this.W) {
        const shift = maxKeepStart - this.W;
        for (let c = 0; c < this.channels; c++) {
          moveToStart(this.inBuffer[c], shift, this.inLen);
        }
        this.inLen -= shift;
        this.idealInputPos -= shift;
        this.lastChosenStart -= shift;
      }
    }
  }

  /** Adds the frame that starts at `start` in the input to the output, faded in and out. */
  _addFrame(start) {
    const { W, outLen, window } = this;
    for (let c = 0; c < this.channels; c++) {
      const x = this.inBuffer[c];
      const out = this.outBuffer[c];
      for (let i = 0; i < W; i++) out[outLen + i] += x[start + i] * window[i];
    }
  }

  /**
   * The place in the input, from `from` to `to`, whose sound is most like the one at
   * `target` (what followed the last frame), over half a frame. By its shape, whatever
   * its loudness. By the first channel: the others are cut at the same places.
   */
  _bestStart(target, from, to) {
    const x = this.inBuffer[0];
    const { Hs, thin, fineStep, thinTarget, thinPlaces } = this;
    const n = thinTarget.length;
    const steps = Math.floor((to - from) / thin);
    this._thinned(target, thinTarget, n);
    this._thinned(from, thinPlaces, n + steps);

    let best = 0;
    let top = -Infinity;
    // The energy of the n thinned samples at the place looked at, kept up from place to place.
    let energy = 0;
    for (let i = 0; i < n; i++) energy += thinPlaces[i] * thinPlaces[i];
    for (let place = 0; place <= steps; place++) {
      let like = 0;
      for (let i = 0; i < n; i++) like += thinTarget[i] * thinPlaces[place + i];
      like /= Math.sqrt(Math.max(energy, 1e-9));
      if (like > top) {
        top = like;
        best = place;
      }
      const gone = thinPlaces[place];
      const come = place < steps ? thinPlaces[place + n] : 0;
      energy += come * come - gone * gone;
    }

    const near = from + best * thin;
    const reach = Math.ceil(thin / 2);
    const last = Math.min(to, near + reach);
    let start = near;
    top = -Infinity;
    for (let place = Math.max(from, near - reach); place <= last; place++) {
      let like = 0;
      let sum = 1e-9;
      for (let i = 0; i < Hs; i += fineStep) {
        const v = x[place + i];
        like += x[target + i] * v;
        sum += v * v;
      }
      like /= Math.sqrt(sum);
      if (like > top) {
        top = like;
        start = place;
      }
    }
    return start;
  }

  /** The first channel from `at` on, thinned into `out`: `n` sums of `thin` samples each. */
  _thinned(at, out, n) {
    const x = this.inBuffer[0];
    const { thin } = this;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let j = 0; j < thin; j++) sum += x[at++];
      out[i] = sum;
    }
  }

  available() {
    // Every sample before outLen is final (at 1x outLen is simply the end of
    // the copied input). The Hs after it still wait for the next frame.
    return Math.max(0, this.outLen - this.outReadPos);
  }

  pull(n) {
    if (n <= 0) {
      return Array.from({ length: this.channels }, () => new Float32Array(0));
    }
    const avail = this.available();
    const toPull = Math.min(n, avail);
    const out = [];
    for (let c = 0; c < this.channels; c++) {
      out.push(
        this.outBuffer[c].slice(this.outReadPos, this.outReadPos + toPull)
      );
    }
    this.outReadPos += toPull;

    // Shift outBuffer if outReadPos is large. The Hs samples after outLen hold
    // the pending half of the last frame (still waiting for its overlap-add), so
    // they move too; everything after them must be zeroed, or the next frames
    // would be overlap-added onto stale samples.
    if (this.outReadPos > this.W * 4) {
      const shift = this.outReadPos;
      const validEnd = Math.min(
        this.outLen + this.Hs,
        this.outBuffer[0].length
      );
      for (let c = 0; c < this.channels; c++) {
        moveToStart(this.outBuffer[c], shift, validEnd);
        this.outBuffer[c].fill(0, validEnd - shift);
      }
      this.outLen -= shift;
      this.outReadPos = 0;
    }

    return out;
  }

  flush() {
    if (this.speed === 1) return;

    // Pad with zeros so every real input sample goes through a full overlap-add;
    // the tail therefore ends with a short stretch of silence.
    const padLen = this.S + this.W;
    this.push(
      Array.from({ length: this.channels }, () => new Float32Array(padLen))
    );
  }

  reset() {
    this.inLen = 0;
    this.outLen = 0;
    this.outReadPos = 0;
    this.idealInputPos = 0;
    this.lastChosenStart = 0;
    this.isFirstFrame = true;
  }
}
