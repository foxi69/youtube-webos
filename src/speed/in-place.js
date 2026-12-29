/**
 * Quick speed change: the speed of the video that plays is changed in the
 * stream it has, with no reload. While that goes on, and while a silent track
 * runs, the app updates SourceBuffers that are YouTube's: what is needed for
 * that is here. mse-hook.js (changeSpeed) makes the change.
 */

const UPDATE_EVENTS = ['updatestart', 'update', 'updateend', 'abort', 'error'];

export function invalidState() {
  const err = new Error('InvalidStateError');
  err.name = 'InvalidStateError';
  return err;
}

/** The accessor `prop` of `from` or its prototype chain; null when there is none. */
export function findAccessor(from, prop) {
  for (let o = from; o; o = Object.getPrototypeOf(o)) {
    const desc = Object.getOwnPropertyDescriptor(o, prop);
    if (desc) return desc.get ? desc : null;
  }
  return null;
}

/**
 * A real SourceBuffer whose updates the app can take over. While the gate is
 * shut YouTube hears no event of it. To be made before YouTube has the
 * SourceBuffer, so that this listener is the first.
 */
export class UpdateGate {
  constructor(win, sb) {
    this.win = win;
    this.sb = sb;
    this.shut = false;
    // Called after each update of YouTube's own, before YouTube hears of its end.
    this.onUpdate = null;
    // An update of the app's own runs with the gate open; YouTube's abort in it, for after it.
    this.claimed = false;
    this.aborted = null;
    this.telling = false;
    this.passing = false;
    this.waits = null;
    this.proto = Object.getPrototypeOf(sb);
    const listen = (event) => this.hear(event);
    for (const type of UPDATE_EVENTS) sb.addEventListener(type, listen);
  }

  /** Whether the SourceBuffer itself is updating. */
  busy() {
    return !!findAccessor(this.proto, 'updating').get.call(this.sb);
  }

  /** What YouTube is told of that. */
  updating() {
    return this.shut || this.passing || this.busy();
  }

  hear(event) {
    if (this.telling) return;
    if (!this.shut) {
      this.hearOpen(event);
      return;
    }
    this.claimed = false;
    event.stopImmediatePropagation();
    const waits = this.waits;
    // The events of an update that was cut short come late: the next one runs by then.
    if (!waits || (event.type !== 'error' && (event.type !== 'updateend' || this.busy()))) return;
    this.waits = null;
    if (event.type === 'error') waits.reject(new Error('the TV refused the data'));
    else waits.resolve();
  }

  /** With the gate open YouTube hears its own updates: the end of one once those of the app's own after it are over. */
  hearOpen(event) {
    const own = this.claimed;
    if (own) {
      event.stopImmediatePropagation();
      if (event.type !== 'updateend' || this.busy()) return;
      this.claimed = false;
      if (this.aborted) this.aborted();
      this.aborted = null;
    }
    if (event.type !== 'updateend') return;
    if (this.onUpdate) this.onUpdate();
    if (this.claimed) event.stopImmediatePropagation();
    else if (own) this.tell('updateend');
  }

  /** What runs now, if anything, was started by the app: YouTube sees an update, and hears its end only. */
  claim() {
    if (!this.shut && this.busy()) this.claimed = true;
  }

  /** YouTube's abort, by `act`. The TV refuses one while a removal runs: with one of the app's own it waits. */
  abort(act) {
    if (this.claimed) this.aborted = act;
    else act();
  }

  /** An event for YouTube's listeners. */
  tell(type) {
    this.telling = true;
    try {
      this.sb.dispatchEvent(new this.win.Event(type));
    } finally {
      this.telling = false;
    }
  }

  /** An append of YouTube's that is left out: it runs its course, with nothing added. */
  pass() {
    this.passing = true;
    this.tell('updatestart');
    Promise.resolve().then(() => {
      this.passing = false;
      this.tell('update');
      this.tell('updateend');
    });
  }

  /** Resolves when no update runs. Only while the gate is shut, one wait at a time. */
  idle() {
    return new Promise((resolve, reject) => {
      if (this.busy()) this.waits = { resolve, reject };
      else resolve();
    });
  }

  /** Calls the SourceBuffer's own `method`, after what runs; resolves when that update is over. */
  run(method, ...args) {
    if (this.busy()) return this.idle().then(() => this.run(method, ...args));
    this.waits = null;
    this.proto[method].apply(this.sb, args);
    return this.idle();
  }

  /** Stops what runs and takes everything out. */
  async empty(ms) {
    // Refused while a removal runs, and once the stream is over.
    try { this.proto.abort.call(this.sb); } catch { await this.idle(); }
    await this.run('remove', 0, Infinity);
    // The removal has opened the stream again: whatever piece was half in is forgotten now.
    if (ms.readyState === 'open') this.proto.abort.call(this.sb);
  }
}

// watchChange: how often it looks, and for how long at most.
const WATCH_MS = 500;
const WATCH_TICKS = 120;
// The video has played on after this much.
const PLAYED_S = 1;
// It stands: with the data for the next second there, and without.
const STUCK_TICKS = 5;
const NO_DATA_TICKS = 16;
// Between two looks the video plays on by less than this; more is a jump.
const STEP_S = 4;

/**
 * Watches the video after a change until it has played on. When it stands
 * instead though it is not paused, `onStuck` is called once. Returns what ends
 * the watch.
 */
export function watchChange(win, video, onStuck) {
  let last = video.currentTime;
  let played = 0;
  let stood = 0;
  let ticks = 0;
  const hasData = (now) => {
    const { buffered } = video;
    for (let i = 0; i < buffered.length; i++) {
      if (buffered.start(i) <= now + 0.1 && buffered.end(i) > Math.min(now + 1, video.duration - 0.1)) return true;
    }
    return false;
  };
  const timer = win.setInterval(() => {
    const now = video.currentTime;
    const step = now - last;
    last = now;
    if (step > 0 && step < STEP_S) played += step;
    stood = step || video.paused ? 0 : stood + 1;
    if (played >= PLAYED_S || video.ended || ++ticks >= WATCH_TICKS) {
      win.clearInterval(timer);
    } else if (stood >= (hasData(now) ? STUCK_TICKS : NO_DATA_TICKS)) {
      win.clearInterval(timer);
      onStuck();
    }
  }, WATCH_MS);
  return () => win.clearInterval(timer);
}

// One append of silence has at most this many frames (about a minute).
const MAX_FRAMES = 3000;
// Silence farther than this from the picture is taken out again, that much at a time.
const KEEP_S = 10;
// Part of a frame: a range that ends this close to a frame's edge ends there.
const EDGE = 0.01;

/**
 * Silence in the TV's own audio track, wherever there is picture, while the
 * app's engine plays the sound. All times are the TV's, in frames from 0.
 */
export class SilentTrack {
  /**
   * @param {UpdateGate} gate the audio SourceBuffer's, shut
   * @param {{seconds: number, make: (first: number, count: number) => Uint8Array}} silence from silenceFor()
   * @param {{isOver: () => boolean, onError: (e: Error) => void}} ways isOver: whether the stream was ended
   */
  constructor(gate, silence, { isOver, onError }) {
    this.gate = gate;
    this.silence = silence;
    this.isOver = isOver;
    this.onError = onError;
    this.laid = []; // [first, after the last], in order, with gaps between them
    this.wanted = [];
    this.working = false;
    this.closed = false;
    this.later = [];
  }

  /** The picture is at these times now ([start, end] in seconds). */
  cover(ranges) {
    const { seconds } = this.silence;
    this.wanted = ranges
      .map(([start, end]) => [Math.floor(start / seconds + EDGE), Math.ceil(end / seconds - EDGE)])
      .filter(([first, after]) => after > first);
    this.work();
  }

  /** Calls `act` when nothing is left to do: at once when that is now. One that returns false waits for the next time. */
  afterwards(act) {
    this.later.push(act);
    this.work();
  }

  close() {
    this.closed = true;
    this.later = [];
  }

  work() {
    if (this.working || this.closed) return;
    // A shorter duration has older Chromium remove what is after it: that is waited for.
    let step = this.gate.busy() ? () => this.gate.idle() : this.missing() || this.leftOver();
    while (!step && this.later.length) {
      if (this.later[0]() === false) break;
      this.later.shift();
      if (this.gate.busy()) step = () => this.gate.idle();
    }
    if (!step) return;
    this.working = true;
    Promise.resolve().then(step).then(() => {
      this.working = false;
      this.work();
    }, (e) => {
      this.working = false;
      if (this.closed) return;
      this.close();
      this.onError(e);
    });
  }

  /** The next piece to lay, or null. */
  missing() {
    for (const [start, end] of this.wanted) {
      const under = this.laid.find((l) => l[0] <= start && l[1] > start);
      const first = under ? under[1] : start;
      if (first >= end) continue;
      const next = this.laid.find((l) => l[0] > first);
      const after = Math.min(end, next ? next[0] : end, first + MAX_FRAMES);
      return () => this.gate.run('appendBuffer', this.silence.make(first, after - first)).then(() => this.add(first, after));
    }
    return null;
  }

  /** Frames that are in the track now. */
  add(first, after) {
    const all = this.laid.concat([[first, after]]).sort((a, b) => a[0] - b[0]);
    this.laid = [];
    all.forEach((l) => {
      const last = this.laid[this.laid.length - 1];
      if (last && l[0] <= last[1]) last[1] = Math.max(last[1], l[1]);
      else this.laid.push(l.slice());
    });
  }

  /** The next piece to take out, or null. A removal would open a stream that was ended. */
  leftOver() {
    if (!this.wanted.length || this.isOver()) return null;
    const { seconds } = this.silence;
    const keep = Math.ceil(KEEP_S / seconds);
    let from = 0;
    const gaps = this.wanted.slice().sort((a, b) => a[0] - b[0]).map(([first, after]) => {
      const gap = [from, first - keep];
      from = Math.max(from, after + keep);
      return gap;
    });
    gaps.push([from, Infinity]);
    for (const [gapFirst, gapAfter] of gaps) {
      for (const [laidFirst, laidAfter] of this.laid) {
        const first = Math.max(laidFirst, gapFirst);
        const after = Math.min(laidAfter, gapAfter);
        if (after <= first || (after - first < keep && (first > laidFirst || after < laidAfter))) continue;
        return () => this.gate.run('remove', first * seconds, after * seconds).then(() => this.take(first, after));
      }
    }
    return null;
  }

  /** The frames beside a removal may have gone with it: they do not count as laid any more. */
  take(first, after) {
    const left = [];
    this.laid.forEach(([a, b]) => {
      if (b <= first || a >= after) {
        left.push([a, b]);
        return;
      }
      if (a < first - 1) left.push([a, first - 1]);
      if (b > after + 1) left.push([after + 1, b]);
    });
    this.laid = left;
  }
}
