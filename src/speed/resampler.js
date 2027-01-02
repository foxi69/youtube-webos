/**
 * Brings the stretcher's output from the decoded audio's rate (44.1 kHz for
 * YouTube's AAC) to the AudioContext's rate (48 kHz on most TVs), before it
 * becomes AudioBuffers.
 *
 * The browser would resample each of the queued buffers on its own, with
 * nothing carried over from the one before, and every boundary would hiss. Here
 * it is one stream, which keeps its place and its last samples from push to
 * push. new AudioContext({ sampleRate }) is no way around it: only Chromium 74
 * and newer take it (webOS 5 has 68), and one session can have sound at both
 * rates.
 *
 * The interpolation is a 4-point cubic Hermite (Catmull-Rom). The place in the
 * input is kept as whole numbers, so the output is the same however the input
 * is cut into pushes.
 */
export class StreamResampler {
  constructor({ inRate, outRate, channels }) {
    this.inRate = inRate;
    this.outRate = outRate;
    this.channels = channels;
    // The same rate: push() hands its input back as it is.
    this.passthrough = inRate === outRate;
    // The arrays every push works in: its input behind the samples kept from the last one, and
    // its output.
    this.joined = Array.from({ length: channels }, () => new Float32Array(0));
    this.out = this.joined.slice();
    this.reset();
  }

  reset() {
    // Output samples given so far; output sample n is at input sample
    // n * inRate / outRate.
    this.n = 0;
    // How many samples are kept from the last push (the ones the next output still
    // needs), and the index in the whole input of the first of them.
    this.kept = 0;
    this.base = 0;
  }

  /**
   * `input`: one Float32Array per channel, all the same length, at inRate.
   * Returns one per channel at outRate, views that are good until the next
   * push: every output sample whose neighbours (one before, two after) have
   * arrived. The rest waits for that push.
   */
  push(input) {
    if (this.passthrough) return input;

    const { inRate, outRate, joined, out } = this;
    const have = this.kept + input[0].length;
    // Whole numbers, so the place stays exact however long the stream gets.
    const num = this.n * inRate;
    const i = Math.floor(num / outRate);
    const part = num - i * outRate;
    const room = Math.ceil((have * outRate) / inRate) + 2;
    let count = 0;
    for (let ch = 0; ch < input.length; ch++) {
      joined[ch] = withRoom(joined[ch], have);
      out[ch] = withRoom(out[ch], room);
      joined[ch].set(input[ch], this.kept);
      count = interpolate(joined[ch], have, i - this.base, part, inRate, outRate, out[ch]);
    }
    this.n += count;

    // Keep what the next output sample needs: from the one before its place.
    const next = Math.floor((this.n * inRate) / outRate);
    const keep = Math.max(this.base, next - 1);
    const from = keep - this.base;
    this.kept = Math.max(0, have - from);
    for (let ch = 0; ch < input.length; ch++) {
      for (let k = 0; k < this.kept; k++) joined[ch][k] = joined[ch][from + k];
    }
    this.base = keep;

    return out.map((c) => c.subarray(0, count));
  }
}

/** `samples`, or where they are fewer than `n` a longer array that starts with them. */
function withRoom(samples, n) {
  if (samples.length >= n) return samples;
  const more = new Float32Array(n);
  more.set(samples);
  return more;
}

/**
 * One channel of a push: writes the output samples whose neighbours are among the `have`
 * samples of `s` into `out`, and returns how many. The first one's place is sample `i` and
 * `part` / `outRate` of the way to the next. The place is counted on and the four samples
 * around it move along: looking them up anew for each output sample is slow.
 */
function interpolate(s, have, i, part, inRate, outRate, out) {
  if (i + 2 >= have) return 0;
  let x0 = s[i];
  // Before the first sample of the stream: the first sample itself.
  let xm1 = i > 0 ? s[i - 1] : x0;
  let x1 = s[i + 1];
  let x2 = s[i + 2];
  let count = 0;
  for (; ;) {
    const f = part / outRate;
    const c1 = 0.5 * (x1 - xm1);
    const c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2;
    const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
    out[count++] = ((c3 * f + c2) * f + c1) * f + x0;
    part += inRate;
    while (part >= outRate) {
      part -= outRate;
      i++;
      if (i + 2 >= have) return count;
      xm1 = x0;
      x0 = x1;
      x1 = x2;
      x2 = s[i + 2];
    }
  }
}
