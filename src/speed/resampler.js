/**
 * A streaming resampler: the stretcher's output at the decoded audio's rate
 * (44.1 kHz for YouTube's AAC) to the AudioContext's rate (48 kHz on most
 * TVs), before it becomes AudioBuffers.
 *
 * Why (#97): the engine plays its audio as ~100 ms AudioBuffers queued back to
 * back. A buffer whose rate is not the context's is resampled by the browser,
 * each buffer on its own, with nothing carried over from the one before. Every
 * buffer boundary, ten a second, then gets an interpolation step: heard as a
 * constant soft hiss with a light crackle under it, like an old vinyl record,
 * at every speed but 1x (where the engine is off). Resampled here, in one
 * stream that keeps its place and its last samples from push to push, every
 * buffer is already at the context's rate and the boundaries are sample-exact.
 *
 * new AudioContext({ sampleRate }) would avoid it, but that option came in
 * Chromium 74 and webOS 5 has 68; and on a TV with WebCodecs one session can
 * have Opus at 48 kHz and AAC at 44.1 kHz.
 *
 * The interpolation is a 4-point cubic Hermite (Catmull-Rom): measured as
 * clean as audio at 48 kHz to begin with, which linear interpolation is not
 * above 4 kHz. The place in the input is kept as whole numbers (output
 * samples so far, times the input rate, over the output rate), so the output
 * is the same, sample for sample, however the input is cut into pushes: that
 * is what keeps the boundaries clean.
 */
export class StreamResampler {
  constructor({ inRate, outRate, channels }) {
    this.inRate = inRate;
    this.outRate = outRate;
    this.channels = channels;
    // The same rate: push() hands its input back as it is.
    this.passthrough = inRate === outRate;
    this.reset();
  }

  reset() {
    // Output samples given so far; output sample n is at input sample
    // n * inRate / outRate.
    this.n = 0;
    // The input kept from the last push (the samples the next output still
    // needs), and the index in the whole input of its first sample.
    this.base = 0;
    this.tail = Array.from({ length: this.channels }, () => new Float32Array(0));
  }

  /**
   * `input`: one Float32Array per channel, all the same length, at inRate.
   * Returns one Float32Array per channel at outRate: every output sample whose
   * neighbours (one before, two after) have arrived. The rest waits for the
   * next push; that holds back two input samples at most.
   */
  push(input) {
    if (this.passthrough) return input;

    const inLen = input[0].length;
    const tailLen = this.tail[0].length;
    const x = input.map((c, ch) => {
      if (!tailLen) return c;
      const all = new Float32Array(tailLen + inLen);
      all.set(this.tail[ch]);
      all.set(c, tailLen);
      return all;
    });
    // Index in the whole input one past the last sample there is now.
    const end = this.base + tailLen + inLen;

    const { inRate, outRate } = this;
    const room = Math.ceil(((tailLen + inLen) * outRate) / inRate) + 2;
    const out = x.map(() => new Float32Array(room));
    let count = 0;
    for (; ;) {
      // Whole numbers, so the place is exact however long the stream gets
      // (an hour at 48 kHz is 8e12 here, well inside a double's 2^53).
      const num = this.n * inRate;
      const i = Math.floor(num / outRate);
      if (i + 2 >= end) break;
      const f = (num - i * outRate) / outRate;
      const li = i - this.base;
      for (let ch = 0; ch < x.length; ch++) {
        const s = x[ch];
        const x0 = s[li];
        // Before the first sample of the stream: the first sample itself.
        const xm1 = li > 0 ? s[li - 1] : x0;
        const x1 = s[li + 1];
        const x2 = s[li + 2];
        const c1 = 0.5 * (x1 - xm1);
        const c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2;
        const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
        out[ch][count] = ((c3 * f + c2) * f + c1) * f + x0;
      }
      count++;
      this.n++;
    }

    // Keep what the next output sample needs: from the one before its place.
    const next = Math.floor((this.n * inRate) / outRate);
    const keep = Math.max(this.base, next - 1);
    this.tail = x.map((s) => s.slice(keep - this.base));
    this.base = keep;

    return out.map((c) => c.subarray(0, count));
  }
}
