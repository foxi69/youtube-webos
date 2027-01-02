'use strict';
// Integration tests of bench/fox-clock-diag.js. They run the real file, unchanged, in a vm context whose
// clock and interval timer are stepped by hand. Nothing here waits for real time.
//
//   node bench/fox-clock-diag-test.cjs
//
// Exit code: 0 when every test passes, 1 otherwise.

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIAG = path.join(__dirname, 'fox-clock-diag.js');
const SOURCE = fs.readFileSync(DIAG, 'utf8');
const sha256 = () => crypto.createHash('sha256').update(fs.readFileSync(DIAG)).digest('hex');
const HASH_BEFORE = sha256();

const COLUMNS = ['t_ms', 'ctx_id', 'ctx_state', 'ctx_time', 'rate', 'frozen_ms', 'timely', 'stall', 'stopped',
  'late_total', 'late_resets', 'unreliable_ms', 'checked_pct', 'quality', 'play', 'video_t', 'ready', 'buf_ahead',
  'speed', 'dec', 'pcm', 'src', 'lead', 'anchor', 'ticks', 'failed', 'mark', 'event'];

const START_MS = 5000; // performance.now() when the script is pasted
const SPEED = 1.5;

// ---------------------------------------------------------------------------------------- harness

// Reports a read of a field the stand-in does not have, so a missing field cannot go unnoticed.
function strict(name, target, unknown) {
  return new Proxy(target, {
    get(obj, key) {
      if (typeof key === 'string' && !(key in obj)) unknown.push(name + '.' + key);
      return obj[key];
    }
  });
}

function createSim() {
  const unknown = [];
  const logs = [];
  const cleared = [];
  const timers = new Map();
  let nextTimer = 1;

  const sim = {
    nowMs: START_MS,
    ctxMs: 10000, // whole milliseconds, so that the audio clock has no rounding drift
    videoMs: 100000,
    clockRuns: true,
    videoRuns: true,
    unknown, logs, cleared, timers
  };

  const ctx = strict('ctx', {
    state: 'running',
    sampleRate: 48000,
    get currentTime() { return sim.ctxMs / 1000; }
  }, unknown);
  const video = strict('video', {
    paused: false,
    ended: false,
    seeking: false,
    readyState: 4,
    get currentTime() { return sim.videoMs / 1000; },
    get buffered() {
      return strict('buffered', { length: 1, start: () => 0, end: () => sim.videoMs / 1000 + 20 }, unknown);
    }
  }, unknown);
  const engine = strict('engine', {
    ctx,
    video,
    speed: SPEED,
    decoder: strict('decoder', { state: 'configured' }, unknown),
    pcm: [{}, {}, {}],
    sources: new Set([1, 2]),
    get nextWhen() { return sim.ctxMs / 1000 + 0.25; },
    anchorPending: false,
    clockTicks: 7,
    failed: false
  }, unknown);
  sim.ctx = ctx;
  sim.video = video;
  sim.engine = engine;

  const log = (level) => (...args) => { logs.push(level + ' ' + args.join(' ')); };
  const win = {
    performance: { now: () => sim.nowMs },
    Date: { now() { throw new Error('Date.now() must not be used: performance.now() is there'); } },
    console: { log: log('log'), warn: log('warn') },
    setInterval(fn, ms) {
      const id = nextTimer++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearInterval(id) {
      cleared.push(id);
      timers.delete(id);
    },
    foxtendedSpeed: { activeEngine: () => sim.engine }
  };
  win.window = win;
  vm.createContext(win);

  // Moves the clocks without firing anything, as a blocked main thread would.
  sim.advance = (ms) => {
    sim.nowMs += ms;
    if (sim.clockRuns) sim.ctxMs += ms;
    if (sim.videoRuns) sim.videoMs += ms * SPEED;
  };
  // Every live interval fires once.
  sim.fire = () => {
    for (const t of [...timers.values()]) t.fn();
  };
  sim.step = (ms, times = 1) => {
    for (let i = 0; i < times; i++) {
      sim.advance(ms);
      sim.fire();
    }
  };
  sim.load = () => {
    vm.runInContext(SOURCE, win, { filename: DIAG });
    sim.diag = win.__foxClockDiag;
    return sim;
  };
  // A plain object of this realm.
  sim.status = () => Object.assign({}, sim.diag.status());
  sim.lines = () => sim.diag.csv().split('\n');
  sim.rows = () => sim.lines().slice(1).map((line) => {
    const cells = line.split(',');
    assert.strictEqual(cells.length, COLUMNS.length, 'columns of the row: ' + line);
    return Object.fromEntries(COLUMNS.map((name, i) => [name, cells[i]]));
  });
  sim.events = () => sim.rows().filter((r) => r.event !== '').map((r) => r.t_ms + ' ' + r.event);
  // The stand-in had every field the script read, and no sample threw.
  sim.assertHealthy = () => {
    assert.deepStrictEqual(unknown, [], 'fields read but missing from the stand-in');
    assert.strictEqual(sim.status().sampleFailures, 0, 'sampleFailures');
  };
  return sim;
}

const start = () => createSim().load();
const startFrozen = () => {
  const sim = createSim();
  sim.clockRuns = false;
  return sim.load();
};
const pick = (obj, ...keys) => Object.fromEntries(keys.map((k) => [k, obj[k]]));

const CONTEXT_EVENT = 'CONTEXT #1 state=running sampleRate=48000 time=10.000 speed=1.5';

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ------------------------------------------------------------------------------------ 0. the file

test('0.1 the script parses as ES5', () => {
  const acorn = require('acorn');
  acorn.parse(SOURCE, { ecmaVersion: 5, sourceType: 'script' });
  assert.throws(() => acorn.parse('const a = () => 1;', { ecmaVersion: 5 }), SyntaxError, 'control: ES6 is refused');
});

// --------------------------------------------------------------------------------- 1. normal clock

test('1.1 normal clock, 3 s at 100 ms: rows', () => {
  const sim = start();
  assert.deepStrictEqual([...sim.timers.values()].map((t) => t.ms), [100], 'one interval, of 100 ms');
  sim.step(100, 30);
  const rows = sim.rows();
  assert.deepStrictEqual(rows.map((r) => [r.t_ms, r.ctx_time, r.rate, r.checked_pct, r.quality, r.event]), [
    ['0', '10.000', '', '0', 'low', CONTEXT_EVENT],
    ['1000', '11.000', '1.000', '10', 'low', ''],
    ['2000', '12.000', '1.000', '55', 'low', ''],
    ['3000', '13.000', '1.000', '70', 'low', '']
  ]);
  assert.deepStrictEqual(rows[3], {
    t_ms: '3000', ctx_id: '1', ctx_state: 'running', ctx_time: '13.000', rate: '1.000', frozen_ms: '0', timely: '0',
    stall: '0', stopped: '0', late_total: '0', late_resets: '0', unreliable_ms: '0', checked_pct: '70',
    quality: 'low', play: '1', video_t: '104.500', ready: '4', buf_ahead: '20.0', speed: '1.5', dec: 'configured',
    pcm: '3', src: '2', lead: '0.250', anchor: '0', ticks: '7', failed: '0', mark: '', event: ''
  });
  sim.assertHealthy();
});

test('1.2 normal clock, 3 s at 100 ms: counters and verdict', () => {
  const sim = start();
  sim.step(100, 30);
  const { avgRate, ...rest } = sim.status();
  assert.ok(Math.abs(avgRate - 1) < 1e-9, 'avgRate is ' + avgRate);
  // The first 9 intervals only fill the 1000 ms window: 900 ms warm-up, 2100 ms checked.
  assert.deepStrictEqual(rest, {
    verdict: 'INCONCLUSIVE (70% of 3000 ms checked, 0 ms unreliable, 0 late window resets): ' +
      'this does NOT show that there was no stall',
    measurementOk: false, running: true, ctxId: 1, contextsSeen: 1, ctxState: 'running', ctxTime: 13,
    stallOpen: false, clockStopOpen: false, stalls: 0, playbackStalls: 0, clockStops: 0,
    checkedPct: 70, checkedMs: 2100, warmupMs: 900, unreliableMs: 0, notRunningMs: 0,
    lateCallbacks: 0, lateMaxMs: 0, lateWindowResets: 0, sampleFailures: 0, rows: 4, rowsDropped: 0
  });
  sim.assertHealthy();
});

test('1.3 normal clock at 4.4 s: 3500/4400 is still inconclusive', () => {
  const sim = start();
  sim.step(100, 44);
  assert.deepStrictEqual(pick(sim.status(), 'verdict', 'measurementOk', 'checkedPct', 'checkedMs', 'warmupMs'), {
    verdict: 'INCONCLUSIVE (79% of 4400 ms checked, 0 ms unreliable, 0 late window resets): ' +
      'this does NOT show that there was no stall',
    measurementOk: false, checkedPct: 79, checkedMs: 3500, warmupMs: 900
  });
  sim.assertHealthy();
});

test('1.4 normal clock at 4.5 s: 3600/4500 reaches the 80% limit', () => {
  const sim = start();
  sim.step(100, 45);
  assert.deepStrictEqual(pick(sim.status(), 'verdict', 'measurementOk', 'checkedPct', 'checkedMs', 'warmupMs'), {
    verdict: 'NO STALL CONFIRMED in the checked part (80% of 4500 ms checked, 0 ms unreliable, ' +
      '0 late window resets); nothing is known about the rest',
    measurementOk: true, checkedPct: 80, checkedMs: 3600, warmupMs: 900
  });
  sim.assertHealthy();
});

// ------------------------------------------------------------------- 2. stopped clock, moving video

test('2.1 a stall is confirmed at 1000 ms of frozen time, not at 999 ms', () => {
  const sim = startFrozen();
  sim.step(100, 9);
  sim.step(99);
  assert.deepStrictEqual(pick(sim.status(), 'stalls', 'stallOpen'), { stalls: 0, stallOpen: false }, 'at 999 ms');
  sim.step(1);
  assert.deepStrictEqual(pick(sim.status(), 'stalls', 'stallOpen'), { stalls: 1, stallOpen: true }, 'at 1000 ms');
  sim.assertHealthy();
});

test('2.2 a stall needs 6 timely samples, even after 1000 ms', () => {
  const sim = startFrozen();
  sim.step(200, 5);
  assert.strictEqual(sim.status().stalls, 0, '5 samples, 1000 ms');
  sim.step(200);
  assert.strictEqual(sim.status().stalls, 1, '6 samples, 1200 ms');
  sim.assertHealthy();
});

test('2.3 clock stops while the video plays: STALL, PLAYBACK STALL, then STALL END', () => {
  const sim = start();
  sim.step(100, 20);
  sim.clockRuns = false;
  sim.step(100, 9);
  assert.deepStrictEqual(pick(sim.status(), 'stalls', 'playbackStalls'), { stalls: 0, playbackStalls: 0 });
  sim.step(100);
  assert.deepStrictEqual(pick(sim.status(), 'stalls', 'playbackStalls', 'clockStops', 'stallOpen', 'clockStopOpen'),
    { stalls: 1, playbackStalls: 1, clockStops: 0, stallOpen: true, clockStopOpen: false });
  sim.step(100, 5);
  sim.clockRuns = true;
  sim.step(100);
  assert.deepStrictEqual(sim.events(), [
    '0 ' + CONTEXT_EVENT,
    '3000 STALL CONFIRMED ctx=#1 state=running at=12.000 reliable=1000ms late=0ms playing=1000ms video+1.35s',
    '3000 STALL DURING PLAYBACK ctx=#1 state=running reliable=1000ms late=0ms playing=1000ms video+1.35s',
    '3600 STALL END ctx=#1 reason=clock advanced step=0.100s lastgap=100ms reliable=1500ms late=0ms ' +
      'playing=1500ms video+2.10s'
  ]);
  assert.deepStrictEqual(sim.rows().filter((r) => Number(r.t_ms) >= 3000).map((r) => [r.t_ms, r.frozen_ms, r.stall]), [
    ['3000', '1000', '1'], ['3000', '1000', '2'], ['3000', '1000', '2'], ['3600', '1500', '2']
  ]);
  const s = sim.status();
  assert.deepStrictEqual(pick(s, 'stalls', 'playbackStalls', 'stallOpen'),
    { stalls: 1, playbackStalls: 1, stallOpen: false }, 'after the end');
  assert.ok(s.verdict.startsWith('STALL CONFIRMED (75% of 3600 ms checked, 0 ms unreliable'), s.verdict);
  sim.step(100, 4);
  assert.deepStrictEqual(pick(sim.rows().pop(), 't_ms', 'frozen_ms', 'timely', 'stall'),
    { t_ms: '4000', frozen_ms: '0', timely: '0', stall: '0' });
  sim.assertHealthy();
});

test('2.4 control: with a paused video the stall is confirmed, but not as a playback stall', () => {
  const sim = startFrozen();
  sim.video.paused = true;
  sim.videoRuns = false;
  sim.step(100, 30);
  assert.deepStrictEqual(pick(sim.status(), 'stalls', 'playbackStalls'), { stalls: 1, playbackStalls: 0 });
  sim.assertHealthy();
});

// --------------------------------------------------------------------------------- 3. late callback

test('3.1 250 ms gap is timely: it counts, and the window goes on', () => {
  const sim = startFrozen();
  sim.step(100, 5);
  sim.advance(250);
  assert.strictEqual(sim.status().unreliableMs, 0, 'before the callback');
  sim.fire();
  assert.deepStrictEqual(
    pick(sim.status(), 'lateCallbacks', 'lateMaxMs', 'lateWindowResets', 'unreliableMs', 'warmupMs', 'checkedMs'),
    { lateCallbacks: 0, lateMaxMs: 0, lateWindowResets: 0, unreliableMs: 0, warmupMs: 750, checkedMs: 0 });
  sim.step(100, 2);
  assert.strictEqual(sim.status().stalls, 0, 'at 950 ms');
  sim.step(100);
  assert.deepStrictEqual(pick(sim.status(), 'stalls', 'warmupMs', 'checkedMs', 'checkedPct'),
    { stalls: 1, warmupMs: 950, checkedMs: 100, checkedPct: 9 }, 'at 1050 ms');
  assert.deepStrictEqual(pick(sim.rows().pop(), 't_ms', 'frozen_ms', 'timely', 'late_total', 'unreliable_ms'),
    { t_ms: '1050', frozen_ms: '1050', timely: '9', late_total: '0', unreliable_ms: '0' });
  sim.assertHealthy();
});

test('3.2 251 ms gap is late: it is unreliable, and the window starts again', () => {
  const sim = startFrozen();
  sim.step(100, 5);
  sim.advance(251);
  assert.strictEqual(sim.status().unreliableMs, 251, 'before the callback: the open gap counts already');
  sim.fire();
  assert.deepStrictEqual(
    pick(sim.status(), 'lateCallbacks', 'lateMaxMs', 'lateWindowResets', 'unreliableMs', 'warmupMs', 'checkedMs'),
    { lateCallbacks: 1, lateMaxMs: 251, lateWindowResets: 1, unreliableMs: 251, warmupMs: 500, checkedMs: 0 });
  sim.step(100, 3);
  assert.deepStrictEqual(
    pick(sim.rows().pop(), 't_ms', 'frozen_ms', 'timely', 'late_total', 'late_resets', 'unreliable_ms'),
    { t_ms: '1051', frozen_ms: '300', timely: '3', late_total: '1', late_resets: '1', unreliable_ms: '251' });
  sim.step(100, 6);
  assert.strictEqual(sim.status().stalls, 0, '900 ms after the late sample');
  sim.step(100);
  assert.deepStrictEqual(pick(sim.status(), 'stalls', 'warmupMs', 'checkedMs', 'unreliableMs', 'checkedPct'),
    { stalls: 1, warmupMs: 1400, checkedMs: 100, unreliableMs: 251, checkedPct: 5 }, '1000 ms after it');
  sim.assertHealthy();
});

test('3.3 251 ms gap with a running clock: quality drops and has to warm up again', () => {
  const sim = start();
  sim.step(100, 45);
  assert.strictEqual(sim.status().measurementOk, true, 'before the gap');
  sim.step(251);
  sim.step(100, 9);
  // No frozen window was open, so there is none to reset.
  assert.deepStrictEqual(
    pick(sim.status(), 'measurementOk', 'checkedMs', 'warmupMs', 'unreliableMs', 'lateCallbacks', 'lateWindowResets'),
    { measurementOk: false, checkedMs: 3600, warmupMs: 1800, unreliableMs: 251, lateCallbacks: 1, lateWindowResets: 0 });
  sim.step(100);
  assert.strictEqual(sim.status().checkedMs, 3700, 'checked again after 1000 timely ms');
  sim.assertHealthy();
});

for (const how of ['goes away', 'is replaced']) {
  test(`3.4 300 ms gap in which the context ${how}: late as well`, () => {
    const sim = start();
    sim.step(100, 60);
    const engine = sim.engine;
    sim.engine = how === 'goes away' ? null : Object.assign({}, engine, { ctx: Object.assign({}, sim.ctx) });
    sim.step(300);
    assert.deepStrictEqual(pick(sim.status(), 'lateCallbacks', 'lateMaxMs', 'unreliableMs'),
      { lateCallbacks: 1, lateMaxMs: 300, unreliableMs: 300 });
    sim.engine = engine;
    sim.assertHealthy();
  });
}

// ------------------------------------------------------------------------------------------ 4. CSV

test('4.1 the header and every row have 28 columns, in every state', () => {
  const sim = createSim();
  const engine = sim.engine;
  sim.engine = null;
  sim.load();
  sim.engine = engine;
  sim.step(100, 12);
  assert.strictEqual(sim.diag.mark('a,b\r\n"c"'), 'marked a b c ');
  sim.clockRuns = false;
  sim.step(100, 12);
  sim.clockRuns = true;
  sim.step(300);
  sim.ctx.state = 'suspended';
  sim.step(100, 12);
  sim.engine = null;
  sim.step(100);
  const lines = sim.lines();
  assert.strictEqual(COLUMNS.length, 28);
  assert.deepStrictEqual(lines[0].split(','), COLUMNS);
  lines.forEach((line, i) => { assert.strictEqual(line.split(',').length, 28, 'line ' + i + ': ' + line); });
  // Control: the run did go through these states.
  const events = sim.events().join('\n');
  for (const text of ['NO ENGINE', 'CONTEXT #1 state', 'MARK a b c', 'STALL CONFIRMED', 'STALL END',
    'CONTEXT STATE', 'CONTEXT #1 GONE']) {
    assert.ok(events.includes(text), text + ' is missing from:\n' + events);
  }
  // t_ms is a whole number that never goes back. Equal values are fine: events share a sample's time.
  const times = sim.rows().map((r) => r.t_ms);
  times.forEach((t, i) => {
    assert.match(t, /^\d+$/);
    assert.ok(i === 0 || Number(t) >= Number(times[i - 1]), 't_ms went back at row ' + i);
  });
  sim.assertHealthy();
});

test('4.2 the 7201st row pushes out the oldest one', () => {
  const sim = start();
  sim.step(100, 7199 * 10);
  let lines = sim.lines();
  assert.strictEqual(lines.length, 7201, 'header + 7200 rows');
  assert.ok(lines[1].endsWith(',' + CONTEXT_EVENT), 'the first row is still there');
  assert.deepStrictEqual(pick(sim.status(), 'rows', 'rowsDropped'), { rows: 7200, rowsDropped: 0 });
  const second = lines[2];

  sim.step(100, 10);
  lines = sim.lines();
  assert.strictEqual(lines.length, 7201, 'header + 7200 rows');
  assert.strictEqual(lines[0], COLUMNS.join(','), 'the header stays');
  assert.strictEqual(lines[1], second, 'the second row is the oldest now');
  assert.ok(lines[1].startsWith('1000,'), lines[1]);
  assert.ok(lines[7200].startsWith('7200000,'), lines[7200]);
  assert.deepStrictEqual(pick(sim.status(), 'rows', 'rowsDropped'), { rows: 7200, rowsDropped: 1 });
  lines.forEach((line) => { assert.strictEqual(line.split(',').length, 28, line); });
  sim.assertHealthy();
});

// --------------------------------------------------------------------------------------- 5. stop()

test('5.1 stop() clears only its own timer and freezes rows and status()', () => {
  const sim = createSim();
  let foreign = 0;
  const win = vm.runInContext; // the page's own timers, set before and after the script's
  const page = sim.timers;
  page.set(901, { fn: () => { foreign++; }, ms: 50 });
  sim.load();
  page.set(902, { fn: () => { foreign++; }, ms: 100 });
  assert.strictEqual(typeof win, 'function');
  const own = [...page.keys()].filter((id) => id !== 901 && id !== 902);
  assert.strictEqual(own.length, 1, 'the script has one timer');

  sim.step(100, 20);
  assert.strictEqual(foreign, 40);
  const live = sim.status();
  assert.strictEqual(live.running, true);
  const csv = sim.diag.csv();

  assert.strictEqual(sim.diag.stop(), 'stopped');
  assert.deepStrictEqual(sim.cleared, own, 'cleared timers');
  assert.deepStrictEqual([...page.keys()], [901, 902], 'timers left');
  const stopped = sim.status();
  assert.deepStrictEqual(stopped, { ...live, running: false });

  sim.step(100, 50);
  assert.strictEqual(foreign, 140, 'control: the other timers still fire');
  assert.strictEqual(sim.diag.csv(), csv, 'no new row');
  assert.deepStrictEqual(sim.status(), stopped, 'status() 5 s later');
  assert.strictEqual(sim.diag.mark('x'), 'stopped: mark not recorded');
  assert.strictEqual(sim.diag.csv(), csv, 'no row from mark() either');
  sim.assertHealthy();
});

test('5.2 a second stop() answers "already stopped" and changes nothing', () => {
  const sim = start();
  sim.step(100, 20);
  assert.strictEqual(sim.diag.stop(), 'stopped');
  const status = sim.status();
  const logs = sim.logs.length;
  sim.advance(1000);
  assert.strictEqual(sim.diag.stop(), 'already stopped');
  assert.strictEqual(sim.cleared.length, 1, 'clearInterval calls');
  assert.strictEqual(sim.logs.length, logs, 'no new log line');
  assert.deepStrictEqual(sim.status(), status);
  sim.assertHealthy();
});

test('5.3 stop() inside a late gap: that gap is counted up to stop(), and no further', () => {
  const sim = start();
  sim.step(100, 20);
  sim.advance(300);
  sim.diag.stop();
  assert.strictEqual(sim.status().unreliableMs, 300);
  sim.advance(5000);
  assert.strictEqual(sim.status().unreliableMs, 300, '5 s later');
  sim.assertHealthy();
});

// ----------------------------------------------------------- 6. double counting in the STALL END row

// 6000 ms of a frozen clock in timely samples, then one sample after lastGap that sees the clock move.
//
// Expected with lastGap = 300, from the script's own rules: 900 ms warm-up (the window reaches 1000 ms
// at the 10th sample), 5100 ms checked, and one late gap of 300 ms, which is unreliable once.
//   5100 / (5100 + 900 + 300) = 80.95% -> 80, ok
// Counted twice it would be 5100 / (5100 + 900 + 600) = 77.27% -> 77, low.
function stallEnd(lastGap) {
  const sim = startFrozen();
  sim.step(100, 60);
  assert.strictEqual(sim.status().stallOpen, true, 'the stall is open');
  assert.deepStrictEqual(pick(sim.status(), 'checkedMs', 'warmupMs', 'unreliableMs'),
    { checkedMs: 5100, warmupMs: 900, unreliableMs: 0 }, 'before the last gap');
  sim.clockRuns = true;
  sim.step(lastGap);
  const ends = sim.rows().filter((r) => r.event.startsWith('STALL END'));
  assert.strictEqual(ends.length, 1, 'STALL END rows');
  assert.strictEqual(ends[0].t_ms, String(6000 + lastGap));
  sim.assertHealthy();
  return { sim, row: ends[0] };
}

test('6.1 control: STALL END after a timely 250 ms gap has nothing unreliable', () => {
  const { row } = stallEnd(250);
  assert.deepStrictEqual(pick(row, 'late_total', 'unreliable_ms', 'checked_pct', 'quality'),
    { late_total: '0', unreliable_ms: '0', checked_pct: '85', quality: 'ok' });
});

test('6.2 control: after the 300 ms late STALL END, status() and the next row count the gap once', () => {
  const { sim, row } = stallEnd(300);
  assert.strictEqual(row.late_total, '1');
  assert.ok(row.event.includes('lastgap=300ms (late: end time uncertain)'), row.event);
  assert.deepStrictEqual(pick(sim.status(), 'unreliableMs', 'checkedPct', 'measurementOk', 'checkedMs', 'warmupMs'),
    { unreliableMs: 300, checkedPct: 80, measurementOk: true, checkedMs: 5100, warmupMs: 900 });
  sim.step(100, 7);
  assert.deepStrictEqual(pick(sim.rows().pop(), 't_ms', 'unreliable_ms', 'event'),
    { t_ms: '7000', unreliable_ms: '300', event: '' });
});

test('6.3 STALL END row after a 300 ms late sample: unreliable_ms', () => {
  assert.strictEqual(stallEnd(300).row.unreliable_ms, '300');
});

test('6.4 STALL END row after a 300 ms late sample: checked_pct', () => {
  assert.strictEqual(stallEnd(300).row.checked_pct, '80');
});

test('6.5 STALL END row after a 300 ms late sample: quality', () => {
  assert.strictEqual(stallEnd(300).row.quality, 'ok');
});

// --------------------------------------------------------- 7. double counting in the other event rows

// Every test starts with 6000 ms of a running clock in timely samples: 900 ms warm-up, 5100 ms checked.
// Then one sample after a gap of 300 ms sees the event. Counted once the gap gives
// 5100 / (5100 + 900 + 300) = 80.95% -> 80, ok; counted twice it would be 77, low.
const GAP_ONCE = { late_total: '1', unreliable_ms: '300', checked_pct: '80', quality: 'ok' };
const NOTHING_LATE = { late_total: '0', unreliable_ms: '0', checked_pct: '85', quality: 'ok' };

function runningFor6s() {
  const sim = start();
  sim.step(100, 60);
  assert.deepStrictEqual(pick(sim.status(), 'checkedMs', 'warmupMs', 'unreliableMs', 'lateCallbacks'),
    { checkedMs: 5100, warmupMs: 900, unreliableMs: 0, lateCallbacks: 0 }, 'before the event');
  return sim;
}

// Fires one sample after gap ms. Returns the rows it wrote, which must be exactly these events.
function eventRows(sim, gap, starts) {
  const before = sim.rows().length;
  sim.step(gap);
  const rows = sim.rows().slice(before).filter((r) => r.event !== '');
  assert.strictEqual(rows.length, starts.length, 'events: ' + rows.map((r) => r.event).join(' | '));
  rows.forEach((r, i) => { assert.ok(r.event.startsWith(starts[i]), r.event); });
  return rows;
}

const quality = (row) => pick(row, 'late_total', 'unreliable_ms', 'checked_pct', 'quality');
const statusQuality = (sim) => pick(sim.status(), 'lateCallbacks', 'unreliableMs', 'checkedPct', 'measurementOk',
  'checkedMs', 'warmupMs', 'notRunningMs');
// The next periodic row, written at atMs.
function nextRow(sim, steps, atMs) {
  sim.step(100, steps);
  const row = sim.rows().pop();
  assert.deepStrictEqual(pick(row, 't_ms', 'event'), { t_ms: String(atMs), event: '' }, 'the next periodic row');
  return row;
}

test('7.1 CONTEXT STATE: a 300 ms late gap is counted once in the row, status() and the next row', () => {
  const suspend = (gap) => {
    const sim = runningFor6s();
    sim.advance(gap);
    sim.ctx.state = 'suspended';
    sim.clockRuns = false;
    const [row] = eventRows(sim, 0, ['CONTEXT STATE ctx=#1 running->suspended']);
    return { sim, row };
  };
  const timely = suspend(250);
  assert.deepStrictEqual(quality(timely.row), NOTHING_LATE, 'control: a timely gap');

  const { sim, row } = suspend(300);
  assert.strictEqual(row.t_ms, '6300');
  assert.deepStrictEqual(quality(row), GAP_ONCE, 'CONTEXT STATE row');
  assert.deepStrictEqual(statusQuality(sim), { lateCallbacks: 1, unreliableMs: 300, checkedPct: 80,
    measurementOk: true, checkedMs: 5100, warmupMs: 900, notRunningMs: 0 });
  assert.deepStrictEqual(quality(nextRow(sim, 7, 7000)), GAP_ONCE, 'next row');
  sim.assertHealthy();
});

// A clock that has been confirmed as stopped in a suspended context, at 7100 ms.
function clockStopped() {
  const sim = runningFor6s();
  sim.ctx.state = 'suspended';
  sim.clockRuns = false;
  sim.step(100, 11);
  assert.deepStrictEqual(pick(sim.status(), 'clockStops', 'clockStopOpen', 'stalls', 'unreliableMs', 'notRunningMs'),
    { clockStops: 1, clockStopOpen: true, stalls: 0, unreliableMs: 0, notRunningMs: 1100 }, 'the clock stop is open');
  return sim;
}

test('7.2 CLOCK STOP END, clock advanced: a 300 ms late gap is counted once everywhere', () => {
  const move = (gap) => {
    const sim = clockStopped();
    sim.clockRuns = true;
    const [row] = eventRows(sim, gap, ['CLOCK STOP END ctx=#1 reason=clock advanced']);
    return { sim, row };
  };
  const timely = move(250);
  assert.deepStrictEqual(quality(timely.row), NOTHING_LATE, 'control: a timely gap');

  const { sim, row } = move(300);
  assert.strictEqual(row.t_ms, '7400');
  assert.deepStrictEqual(quality(row), GAP_ONCE, 'CLOCK STOP END row');
  assert.deepStrictEqual(statusQuality(sim), { lateCallbacks: 1, unreliableMs: 300, checkedPct: 80,
    measurementOk: true, checkedMs: 5100, warmupMs: 900, notRunningMs: 1100 });
  assert.deepStrictEqual(quality(nextRow(sim, 6, 8000)), GAP_ONCE, 'next row');
  sim.assertHealthy();
});

test('7.3 CLOCK STOP END and CONTEXT STATE of one sample: both rows count the 300 ms gap once', () => {
  const sim = clockStopped();
  sim.ctx.state = 'running';
  sim.clockRuns = true;
  const rows = eventRows(sim, 300,
    ['CLOCK STOP END ctx=#1 reason=state suspended->running', 'CONTEXT STATE ctx=#1 suspended->running']);
  assert.deepStrictEqual(rows.map(quality), [GAP_ONCE, GAP_ONCE]);
  assert.deepStrictEqual(statusQuality(sim), { lateCallbacks: 1, unreliableMs: 300, checkedPct: 80,
    measurementOk: true, checkedMs: 5100, warmupMs: 900, notRunningMs: 1100 });
  // The context runs again: 600 ms of new warm-up, 5100 / 6900 = 73.9%.
  assert.deepStrictEqual(quality(nextRow(sim, 6, 8000)),
    { late_total: '1', unreliable_ms: '300', checked_pct: '73', quality: 'low' }, 'next row');
  sim.assertHealthy();
});

test('7.4 CLOCK WENT BACK: a 300 ms late gap is counted once in the row, status() and the next row', () => {
  const goBack = (gap) => {
    const sim = runningFor6s();
    sim.ctxMs -= 800;
    const [row] = eventRows(sim, gap, ['CLOCK WENT BACK ctx=#1 step=-0.' + (800 - gap) + 's']);
    return { sim, row };
  };
  // The clock still runs, so a timely gap is checked time: 5350 / 6250 = 85.6%.
  const timely = goBack(250);
  assert.deepStrictEqual(quality(timely.row), NOTHING_LATE, 'control: a timely gap');

  const { sim, row } = goBack(300);
  assert.strictEqual(row.t_ms, '6300');
  assert.deepStrictEqual(quality(row), GAP_ONCE, 'CLOCK WENT BACK row');
  assert.deepStrictEqual(statusQuality(sim), { lateCallbacks: 1, unreliableMs: 300, checkedPct: 80,
    measurementOk: true, checkedMs: 5100, warmupMs: 900, notRunningMs: 0 });
  // 700 ms of new warm-up: 5100 / 7000 = 72.9%.
  assert.deepStrictEqual(quality(nextRow(sim, 7, 7000)),
    { late_total: '1', unreliable_ms: '300', checked_pct: '72', quality: 'low' }, 'next row');
  sim.assertHealthy();
});

// ----------------------------------------------------------------------- 8. the engine is only read

// Passes reads on and records every write, and every method other than those named in reads.
function watched(root, reads, touched) {
  const seen = new WeakMap();
  const wrap = (value, name) => {
    if (value === null || typeof value !== 'object') return value;
    if (!seen.has(value)) {
      const note = (kind) => (obj, key, ...rest) => {
        touched.push(kind + ' ' + name + '.' + String(key));
        return Reflect[kind](obj, key, ...rest.slice(0, 1));
      };
      seen.set(value, new Proxy(value, {
        get(obj, key) {
          const got = Reflect.get(obj, key, obj);
          if (typeof got !== 'function') return wrap(got, name + '.' + String(key));
          if (!reads.includes(key)) touched.push('method ' + name + '.' + String(key));
          return got.bind(obj);
        },
        set: note('set'),
        defineProperty: note('defineProperty'),
        deleteProperty: note('deleteProperty')
      }));
    }
    return seen.get(value);
  };
  return wrap(root, 'engine');
}

test('8.1 the script writes nothing to the engine, its context, video or decoder, and calls none of their methods', () => {
  const sim = createSim();
  const touched = [];
  sim.engine = watched(sim.engine, ['start', 'end'], touched);
  sim.load();
  sim.step(100, 20);
  sim.clockRuns = false;
  sim.step(100, 12);
  sim.clockRuns = true;
  sim.step(300);
  sim.ctx.state = 'suspended';
  sim.clockRuns = false;
  sim.step(100, 12);
  sim.clockRuns = true;
  sim.step(300);
  sim.ctxMs -= 800;
  sim.step(300);
  sim.diag.mark('m');
  sim.diag.stop();
  const events = sim.events().join('\n');
  for (const text of ['STALL DURING PLAYBACK', 'STALL END', 'CONTEXT STATE', 'CLOCK STOP END', 'CLOCK WENT BACK', 'MARK']) {
    assert.ok(events.includes(text), text + ' is missing from:\n' + events);
  }
  sim.assertHealthy();
  assert.deepStrictEqual(touched, []);

  // Control: the watcher does see a write, a delete and a method call.
  sim.engine.speed = 1;
  delete sim.engine.video.ended;
  sim.engine.pcm.push({});
  assert.deepStrictEqual(touched.slice(0, 3),
    ['set engine.speed', 'deleteProperty engine.video.ended', 'method engine.pcm.push']);
});

// ----------------------------------------------------------------------------------------- runner

const show = (value) => (typeof value === 'string' ? JSON.stringify(value) : require('util').inspect(value));
let failed = 0;
console.log('node ' + process.version);
console.log('script ' + DIAG);
console.log('sha256 before ' + HASH_BEFORE);
for (const { name, fn } of tests) {
  try {
    fn();
    console.log('PASS ' + name);
  } catch (err) {
    failed++;
    console.log('FAIL ' + name);
    if (err instanceof assert.AssertionError) {
      console.log('     actual:   ' + show(err.actual));
      console.log('     expected: ' + show(err.expected));
      if (!err.generatedMessage) console.log('     ' + err.message);
    } else {
      console.log('     ' + err.stack);
    }
  }
}
const hashAfter = sha256();
console.log('sha256 after  ' + hashAfter);
if (hashAfter !== HASH_BEFORE) {
  failed++;
  console.log('FAIL the script changed during the run');
}
console.log((tests.length - Math.min(failed, tests.length)) + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
