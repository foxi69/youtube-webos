/**
 * A mutation sweep: does a test fail when the logic it covers breaks? Each mutant is one small
 * change to a source file (a guard dropped, a condition turned round). The file is changed,
 * the bundle built, and the tests CI runs on it run side by side until one fails; then the
 * file is put back, also when the run is stopped.
 *
 *   node bench/mutation-sweep.cjs [mutants.json] [--only id,id] [--jobs n] [--timeout seconds]
 *
 * mutants.json (bench/mutants.json by default): [{ id, file, from, to, why }], `from` found
 * exactly once in `file`. One with `equivalent` (why no test can tell it from the original) is
 * listed and not run. A test still running after --timeout (600 s by default) counts as
 * failed. Exits 1 when a mutant survived, 2 when the run itself broke.
 */
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { runAll } = require('./mutation-sweep-run.cjs');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i === -1 ? null : args.splice(i, 2)[1]; };
const only = flag('--only');
const jobsArg = flag('--jobs');
const jobs = jobsArg === null ? Math.max(2, require('os').cpus().length - 2) : Number(jobsArg);
if (!Number.isInteger(jobs) || jobs < 1) {
  console.error(`--jobs takes a whole number from 1 up, not "${jobsArg}"`);
  process.exit(2);
}
const timeoutArg = flag('--timeout');
const deadlineMs = (timeoutArg === null ? 600 : Number(timeoutArg)) * 1000;
if (!(deadlineMs >= 1000)) {
  console.error(`--timeout takes a number of seconds from 1 up, not "${timeoutArg}"`);
  process.exit(2);
}
const listFile = path.resolve(args[0] || path.join(__dirname, 'mutants.json'));
let mutants = JSON.parse(fs.readFileSync(listFile, 'utf8'));
if (only) { const ids = only.split(','); mutants = mutants.filter((m) => ids.includes(m.id)); }

const BUNDLE = 'dist/webOSUserScripts/userScript.js';

// Every test bench/ci.sh runs, as it runs them: as a newer TV (the loop and
// each `run <test> "$M"`), as webOS 3 (`run <test> "$B"`), and with no bundle
// (`run <test>`, `node bench/<test>.cjs`), which see the mutant too, as dist/
// is built from it. Left out: the perf build's test, and mutation-sweep-test,
// whose check that each `from` is in place fails for every mutant.
const ci = fs.readFileSync(path.join(__dirname, 'ci.sh'), 'utf8').replace(/\\\n/g, ' ');
const tests = [];
const add = (name, argv) => { if (name !== 'mutation-sweep-test' && !tests.some((t) => t.name === name && t.argv.join() === argv.join())) tests.push({ name, argv }); };
const words = (text) => text.trim().split(/\s+/).filter(Boolean);
const loop = /for t in (.*?); do\s*run "\$t" "\$M" modern/s.exec(ci);
if (!loop) throw new Error('bench/ci.sh: the modern test loop was not found');
for (const t of words(loop[1])) add(t, [BUNDLE, 'modern']);
for (const m of ci.matchAll(/^\s*run ([\w-]+) "\$M"(.*)$/gm)) add(m[1], [BUNDLE, ...words(m[2])]);
for (const m of ci.matchAll(/^\s*run ([\w-]+)\s*$/gm)) add(m[1], []);
for (const m of ci.matchAll(/^\s*node bench\/([\w-]+)\.cjs\s*$/gm)) add(m[1], []);
for (const m of ci.matchAll(/^\s*run ([\w-]+) "\$B"(.*)$/gm)) {
  if (m[1] !== 'perfmon-test') add(m[1], [BUNDLE, ...words(m[2])]);
}

// dist/: the launcher and the bundle.
function build() {
  const r = spawnSync('npx webpack --mode=production --stats errors-only',
    { cwd: ROOT, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  // Stopped (a signal) or not run at all: no answer about the mutant.
  if (r.error || r.signal) throw new Error(`the build did not finish: ${r.error ? r.error.message : r.signal}`);
  if (r.status === 0) return null;
  // A failed build is always a message, also one that printed nothing.
  return ((r.stdout + r.stderr).trim().split('\n').slice(-3).join(' | ') || `exit ${r.status}`);
}

const FAIL_LINE = /^FAIL|^\s*\w*Error\b/;

// A test's name, with the TV it was run as.
const label = (t) => [t.name, ...t.argv.slice(1)].join(' ');

// Runs the tests `jobs` at a time, without those in `skip`: gives the first
// failure or null, and rejects when a test cannot be started
// (mutation-sweep-run.cjs). `active` is the run in progress, for a signal to
// cancel.
let active = null;
function runTests(skip = []) {
  active = runAll(tests.filter((t) => !skip.includes(t)), jobs,
    (t) => spawn(process.execPath, [path.join('bench', t.name + '.cjs'), ...t.argv], { cwd: ROOT }), FAIL_LINE, deadlineMs);
  return active;
}

// Runs a failed test again alone: the FAIL line it gives then, or null when it
// passes (it failed only side by side with others). Past the deadline alone too
// is a failure; a run that did not end by itself throws.
function confirm(t) {
  const r = spawnSync(process.execPath, [path.join('bench', t.name + '.cjs'), ...t.argv],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: deadlineMs, killSignal: 'SIGKILL' });
  if (r.error && r.error.code === 'ETIMEDOUT') return `did not finish in ${deadlineMs / 1000} s`;
  // Not started, stopped by spawnSync, or ended by a signal (Ctrl-C, the OOM
  // killer): no result, never a kill.
  if (r.error || r.signal) {
    throw new Error(`${t.name}, run again alone, did not finish: ${r.error ? r.error.message : 'stopped by ' + r.signal}`);
  }
  if (r.status === 0) return null;
  return ((r.stdout + r.stderr).split('\n').find((l) => FAIL_LINE.test(l)) || 'exit ' + r.status).trim().slice(0, 140);
}

// dist/ holds a mutant's build (from the mutant's build until it is built again from the sources).
let distFromMutant = false;
let original = null;
let originalFile = null;
const restore = () => { if (originalFile !== null) { fs.writeFileSync(originalFile, original); originalFile = null; } };
// A signal to the sweep alone does not reach the tests it started: they are
// stopped and waited for before it exits. A second signal exits at once.
let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    restore();
    if (stopping) process.exit(130);
    stopping = true;
    console.error('Stopped: dist/ may hold a mutant\'s build; build it again before using it.');
    const exit = () => process.exit(130);
    if (!active) exit();
    active.cancel();
    active.then(exit, exit);
  });
}

// A run stopped hard (no signal handler) leaves a mutant in place: refuse to
// start on a tree with changed sources, or it would become the baseline.
const changed = spawnSync('git', ['status', '--porcelain', '--', 'src', 'tools'], { cwd: ROOT, encoding: 'utf8' });
if (changed.status !== 0 || changed.stdout.trim()) {
  console.error('src/ or tools/ has changes (a mutant left by a stopped run?); put them back first:\n' + (changed.stdout || changed.stderr));
  process.exit(2);
}

(async () => {
  const startBuild = build();
  if (startBuild) throw new Error('the unchanged sources do not build: ' + startBuild);
  const base = await runTests();
  if (base) throw new Error(`the unchanged sources fail ${label(base.t)}: ${base.line}`);
  console.log(`baseline: ${tests.length} tests pass; ${mutants.length} mutants, ${jobs} at a time`);

  const survived = [];
  // Not run: equivalent, `from` not found once, or not building.
  const notRun = [];
  let killedCount = 0;
  for (const m of mutants) {
    if (m.equivalent) { notRun.push(m.id); console.log(`EQUIV ${m.id}: ${m.equivalent}`); continue; }
    const file = path.join(ROOT, m.file);
    const src = fs.readFileSync(file, 'utf8');
    const n = src.split(m.from).length - 1;
    if (n !== 1) { notRun.push(m.id); console.log(`SKIP ${m.id}: "from" found ${n} times in ${m.file}`); continue; }
    original = src;
    originalFile = file;
    fs.writeFileSync(file, src.replace(m.from, () => m.to));
    const t0 = Date.now();
    try {
      distFromMutant = true;
      const err = build();
      const secs = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
      if (err) { notRun.push(m.id); console.log(`BUILD ${m.id} (${secs()}): does not build: ${err}`); continue; }
      // Killed only by a failure that holds when its test runs again alone. A
      // test that passes alone is noted and left out of the next round, until a
      // round runs through without a failure: then the mutant survived.
      let killed = null;
      const flaky = [];
      while (!killed) {
        const failed = await runTests(flaky);
        if (!failed) break;
        const line = confirm(failed.t);
        if (line) killed = { test: label(failed.t), line };
        else flaky.push(failed.t);
      }
      const note = flaky.length ? ` [failed only under load: ${flaky.map(label).join(', ')}]` : '';
      if (killed) { killedCount++; console.log(`killed ${m.id} (${secs()}) by ${killed.test}: ${killed.line}${note}`); }
      else { survived.push(m); console.log(`SURVIVED ${m.id} (${secs()}): ${m.why}${note}`); }
    } finally {
      restore();
    }
  }
  // dist/ holds the last mutant's build: built from the sources again.
  const clean = build();
  // Not built again: the run is broken (exit 2); the catch below tries once more.
  if (clean) throw new Error('dist/ could not be built again from the sources: ' + clean);
  distFromMutant = false;
  console.log(`\n${killedCount} of ${killedCount + survived.length} killed; survived: ${survived.map((m) => m.id).join(', ') || 'none'}` +
    (notRun.length ? `; not run: ${notRun.join(', ')}` : ''));
  process.exit(survived.length ? 1 : 0);
})().catch((e) => {
  restore();
  // Stopped by a signal: its handler has told it and exits.
  if (stopping) return;
  console.error(e.message);
  // A run that broke after a mutant's build: dist/ is built again from the
  // sources, or a message says that it could not be.
  if (distFromMutant) {
    let clean;
    try { clean = build(); } catch (err) { clean = err.message; }
    if (clean) console.error('dist/ may hold a build of a mutant and could not be built again: ' + clean);
  }
  process.exit(2);
});
