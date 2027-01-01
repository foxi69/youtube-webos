// Regression checks for background polling and fetch cancellation/cleanup.
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { createReporter } = require('./harness.cjs');
const { t, run } = createReporter();
const source = (file) => fs.readFileSync(path.join(__dirname, '../src', file), 'utf8')
  .replace(/^import .*;\n/gm, '').replace(/^export /gm, '');
const transpile = (file) => ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText;
const flush = () => new Promise((resolve) => setImmediate(resolve));

// A promise that never settles would end node with status 0, the checks after
// it not run: that is a failure too.
let finished = false;
process.on('exit', () => {
  if (!finished) {
    console.log('FAIL lifecycle-audit: the checks did not run to the end (a promise never settled)');
    process.exitCode = 1;
  }
});

run(async () => {
  for (const modern of [false, true]) {
    // The exact timer handle and abort listener made must be the ones released.
    let calls = 0, next = 0;
    const timers = new Set(), listeners = new Set();
    let timersMade = 0, listenersAdded = 0;
    const signal = {
      aborted: true,
      addEventListener(type, cb) { listenersAdded++; listeners.add(cb); },
      removeEventListener(type, cb) { listeners.delete(cb); }
    };
    const ctx = {
      Promise, console, setTimeout() { timersMade++; timers.add(++next); return next; },
      clearTimeout(handle) { timers.delete(handle); },
      fetch() { calls++; throw new Error('sync network wrapper error'); }
    };
    if (modern) ctx.AbortController = AbortController;
    vm.runInNewContext(source('fetch-timeout.js') + '\nthis.fetchJSON = fetchJsonWithTimeout;', ctx);
    await assert.rejects(ctx.fetchJSON('/test', 100, { signal }), { name: 'AbortError' });
    t(`pre-aborted ${modern}: no request or resources`, calls === 0 && timersMade === 0 && listenersAdded === 0);
    signal.aborted = false;
    await assert.rejects(ctx.fetchJSON('/test', 100, { signal }), /sync network wrapper error/);
    t(`sync throw ${modern}: the timer and listener it made are the ones released`,
      calls === 1 && timersMade === 1 && listenersAdded === 1 && timers.size === 0 && listeners.size === 0,
      `made ${timersMade}/${listenersAdded}, left ${timers.size}/${listeners.size}`);
  }

  // A server, a clock and timers in the test's hands. `plan`: what each request meets, in order: a connection
  // found dead after so many ms, an answer, one whose text is cut short, an error status, or nothing at all.
  const server = (modern, plan, online = true) => {
    const env = { now: 1e12, next: 0, calls: 0, timers: new Map() };
    const later = (fn, ms) => { env.timers.set(++env.next, { fn, at: env.now + ms }); return env.next; };
    const ctx = {
      Promise, console, navigator: { onLine: online }, Date: { now: () => env.now },
      setTimeout: later, clearTimeout: (id) => { env.timers.delete(id); },
      fetch: (url, init) => new Promise((resolve, reject) => {
        const [what, ms] = plan[env.calls++];
        if (init && init.signal) init.signal.addEventListener('abort', () => { reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); });
        if (what === 'dead') later(() => { reject(new TypeError('Failed to fetch')); }, ms);
        if (what === 'answer') later(() => { resolve({ ok: true, status: 200, json: async () => ({ a: 1 }) }); }, ms);
        if (what === 'cut') later(() => { resolve({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected end of JSON input'); } }); }, ms);
        if (what === 'busy') later(() => { resolve({ ok: false, status: 503 }); }, ms);
      })
    };
    if (modern) ctx.AbortController = AbortController;
    vm.runInNewContext(source('fetch-timeout.js') + '\nthis.fetchJSON = fetchJsonWithTimeout;', ctx);
    env.advance = async (ms) => {
      const to = env.now + ms;
      await flush();
      for (; ;) {
        const due = [...env.timers].filter(([, job]) => job.at <= to).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        env.timers.delete(due[0]);
        env.now = due[1].at;
        due[1].fn();
        await flush();
      }
      env.now = to;
    };
    // What came of a request, as text: '-' while it is out.
    env.ask = (timeoutMs, opts) => {
      const asked = { text: '-' };
      ctx.fetchJSON('/test', timeoutMs, opts).then((res) => { asked.text = `${res.status} ${JSON.stringify(res.data)}`; }, (e) => { asked.text = e.name === 'AbortError' ? 'aborted' : e.message; });
      return asked;
    };
    return env;
  };
  for (const modern of [false, true]) {
    const which = modern ? 'with AbortController' : 'without AbortController';
    /** One request against `plan`: what came of it after `ms`, and how many went out. */
    const once = async (plan, timeoutMs, ms, online) => {
      const env = server(modern, plan, online);
      const asked = env.ask(timeoutMs);
      await env.advance(ms);
      const then = `${asked.text}, ${env.calls} sent`;
      await env.advance(60000);
      return env.timers.size === 0 && `${asked.text}, ${env.calls} sent` === then ? then : `${then}; later ${asked.text}, ${env.calls} sent, ${env.timers.size} timers`;
    };
    const is = (name, got, wanted) => t(`one resend, ${which}: ${name}`, got === wanted, got);
    is('a dead connection, then the answer', await once([['dead', 70], ['answer', 90]], 5000, 160), '200 {"a":1}, 2 sent');
    is('one that fails within the second', await once([['dead', 999], ['answer', 1]], 5000, 1000), '200 {"a":1}, 2 sent');
    is('not one that took longer', await once([['dead', 1000], ['answer', 1]], 5000, 1001), 'Failed to fetch, 1 sent');
    is('only one', await once([['dead', 5], ['dead', 5], ['answer', 5]], 5000, 15), 'Failed to fetch, 2 sent');
    is('not on an error status', await once([['busy', 5], ['answer', 5]], 5000, 10), '503 null, 1 sent');
    is('not on an answer cut short', await once([['cut', 5], ['answer', 5]], 5000, 10), 'Unexpected end of JSON input, 1 sent');
    is('not on a time-out', await once([['none'], ['answer', 5]], 500, 505), 'timeout, 1 sent');
    is('an answer after the time is up is left out', await once([['answer', 510]], 500, 515), 'timeout, 1 sent');
    is('not once the time is up', await once([['dead', 510], ['answer', 5]], 500, 515), 'timeout, 1 sent');
    is('under the deadline of the first', await once([['dead', 400], ['answer', 200]], 500, 500), 'timeout, 2 sent');
    is('not offline', await once([['dead', 5], ['answer', 5]], 5000, 10, false), 'Failed to fetch, 1 sent');
    {
      // Nothing is left behind by those that ran out: the next one is answered, and may be sent twice.
      const env = server(modern, [['none'], ['answer', 900], ['none'], ['dead', 5], ['answer', 5]]);
      const asked = [];
      for (const ms of [500, 500, 500, 10]) {
        asked.push(env.ask(500));
        await env.advance(ms);
      }
      await env.advance(60000);
      const all = asked.map((one) => one.text).join();
      t(`three time-outs in a row, then the answer, ${which}`, all === 'timeout,timeout,timeout,200 {"a":1}' && env.calls === 5 && env.timers.size === 0, `${all} ${env.calls} sent, ${env.timers.size} timers`);
    }

    // The network is gone though the TV does not say so: the callers' own retries are not doubled.
    const env = server(modern, Array.from({ length: 20 }, () => ['dead', 5]));
    const sent = [];
    for (const pause of [0, 1200, 2000, 4000, 2745, 1]) {
      await env.advance(pause);
      const before = env.calls;
      env.ask(5000);
      await env.advance(10);
      sent.push(env.calls - before);
    }
    // The first at 0, its second try failed at 10 ms; the others at 1210, 3220, 7230, 9985 and 9996 ms.
    t(`one resend, ${which}: none for ten seconds after one that failed too`, sent.join() === '2,1,1,1,1,1', sent.join());
    await env.advance(20);
    const before = env.calls;
    env.ask(5000);
    await env.advance(10);
    t(`...then again, ${which}`, env.calls - before === 2, String(env.calls - before));
    // The TV gets its time from the network, once there is one: an hour back.
    env.now -= 3600000;
    env.ask(5000);
    await env.advance(10);
    t(`...and with the clock set back since, ${which}`, env.calls - before === 4, String(env.calls - before));
  }
  {
    const env = server(true, [['none'], ['answer', 5]]);
    const controller = new AbortController();
    const asked = env.ask(5000, { signal: controller.signal });
    await env.advance(10);
    controller.abort();
    await env.advance(10);
    t('one resend: not when the caller gives up', asked.text === 'aborted' && env.calls === 1 && env.timers.size === 0, `${asked.text} ${env.calls} ${env.timers.size}`);
  }

  // The resolveCommand lookup, with a clock and timers in the test's hands.
  const resolver = () => {
    const env = { now: 0, next: 0, timers: new Map(), looks: [], scans: [] };
    const ctx = {
      exports: {}, window: {}, console: { debug() { }, warn() { } }, Date: { now: () => env.now },
      setTimeout(fn, ms = 0) { env.timers.set(++env.next, { fn, at: env.now + ms }); return env.next; }
    };
    vm.runInNewContext(transpile('app_api/index.ts'), ctx);
    env.ctx = ctx;
    env.Registry = ctx.exports.ResolveCommandRegistry;
    const scan = env.Registry.findHookTarget;
    env.Registry.findHookTarget = function () { env.scans.push(env.now); return scan.call(this); };
    // Moves the clock to `to`, running each timer due by then at its own time,
    // also one that a timer has set.
    env.advance = (to) => {
      for (; ;) {
        let id = null, at = Infinity;
        for (const [k, job] of env.timers) if (job.at <= to && job.at < at) { id = k; at = job.at; }
        if (id === null) break;
        const { fn } = env.timers.get(id);
        env.timers.delete(id);
        env.now = Math.max(env.now, at);
        env.looks.push(env.now);
        fn();
      }
      env.now = Math.max(env.now, to);
    };
    // Runs the timers set now (late, when the clock was moved past them).
    env.drain = () => env.advance(Math.max(env.now, ...[...env.timers.values()].map((job) => job.at)));
    env.ready = () => {
      ctx.window._yttv = { Ready: function () { } };
      ctx.window._yttv.Ready.instance = { resolveCommand(command) { return command.test; } };
    };
    return env;
  };
  for (const timeoutFirst of [false, true]) {
    const env = resolver();
    const { Registry } = env;
    // The module's eager call plus three startup consumers.
    const pending = [Registry.getInstance(), Registry.getInstance(), Registry.getInstance()];
    t(`resolver ${timeoutFirst}: startup consumers share one poll`, env.timers.size === 1);
    if (timeoutFirst) {
      const settled = Promise.allSettled(pending);
      let done = 0;
      pending.forEach((p) => { p.then(() => { done++; }, () => { done++; }); });
      // The polls before the deadline run: still looking, every caller waiting.
      const before = env.next;
      env.advance(29900);
      await flush(); await flush();
      t('resolver: before the deadline every consumer still waits, with one poll scheduled',
        done === 0 && env.timers.size === 1 && env.next - before > 20,
        `settled ${done}, timers ${env.timers.size}, polls ${env.next - before}`);
      // The deadline (30 s) plus at most one poll gap (1 s).
      env.advance(31000);
      t('resolver: timeout rejects every waiting consumer and leaves no poll',
        (await settled).every((r) => r.status === 'rejected') && env.timers.size === 0);
    }
    env.ready();
    let ready;
    if (timeoutFirst) ready = await Promise.all([Registry.getInstance(), Registry.getInstance()]);
    else { env.drain(); ready = await Promise.all(pending); }
    t(`resolver ${timeoutFirst}: all callers get the same working registry`,
      ready.every((r) => r === ready[0]) && ready[0].dispatchCommand({ test: 'ready' }) === 'ready');
    t(`resolver ${timeoutFirst}: a ready registry needs no new polling`,
      await Registry.getInstance() === ready[0] && env.timers.size === 0);
  }
  {
    // A scan that throws (a YouTube getter) ends the lookup for its callers.
    const env = resolver();
    const waiting = env.Registry.getInstance();
    let throwing = true;
    env.ctx.window._yttv = { get Broken() { if (throwing) throw new Error('getter failed'); return null; } };
    env.drain();
    const outcome = await Promise.race([
      waiting.then(() => 'resolved', (e) => 'rejected: ' + e.message),
      flush().then(flush).then(() => 'still pending')
    ]);
    t('resolver: a scan that throws rejects the lookup and leaves no poll',
      outcome === 'rejected: getter failed' && env.timers.size === 0, outcome);
    throwing = false;
    env.ready();
    const again = await env.Registry.getInstance();
    t('...and a later caller finds the registry', again.dispatchCommand({ test: 'again' }) === 'again');
  }
  {
    // A throwing candidate before the resolver: passed over, the resolver found.
    const env = resolver();
    env.ready();
    const Ready = env.ctx.window._yttv.Ready;
    env.ctx.window._yttv = { get Broken() { throw new Error('getter failed'); }, Ready };
    // The module's own startup lookup is waiting on its next poll.
    const finding = env.Registry.getInstance();
    env.drain();
    const found = await finding;
    t('resolver: a candidate that throws is passed over for the one after it', found.dispatchCommand({ test: 'next' }) === 'next');
  }
  {
    // A getter that throws a falsy value fails the scan at once all the same.
    const env = resolver();
    const waiting = env.Registry.getInstance();
    env.ctx.window._yttv = { get First() { throw false; }, get Second() { throw new Error('second'); } };
    env.drain();
    const outcome = await Promise.race([
      waiting.then(() => 'resolved', (e) => 'rejected: ' + e),
      flush().then(flush).then(() => 'still pending')
    ]);
    t('resolver: a scan whose first failure is a thrown false still fails, with no poll left',
      outcome === 'rejected: false' && env.timers.size === 0, outcome);
  }
  {
    // Hooks set during a lookup that runs out hold once a later one succeeds.
    const env = resolver();
    const setting = env.Registry.setHooks({ hooked: () => 'from the hook' }).then(() => 'resolved', () => 'rejected');
    env.now = 31000;
    env.drain();
    await flush();
    const startup = await setting;
    env.ready();
    const later = await env.Registry.getInstance();
    t('resolver: hooks set before a failed lookup are in place once a later one finds it',
      startup === 'rejected' && env.ctx.window._yttv.Ready.instance.resolveCommand({ hooked: 1 }) === 'from the hook' &&
      later.dispatchCommand({ test: 'plain' }) === 'plain', startup);
  }
  {
    // A hook that throws: before it hands the command on, YouTube's resolver
    // gets it once instead; after, the error is passed on and nothing runs twice.
    const env = resolver();
    env.ready();
    const ran = [];
    env.ctx.window._yttv.Ready.instance = {
      resolveCommand(command) {
        ran.push(command.test || Object.keys(command)[0]);
        if (command.boom) throw new Error('resolver failed');
        return 'ran';
      }
    };
    const setting = env.Registry.setHooks({
      early: () => { throw new Error('hook failed'); },
      late: (original) => { original({ test: 'part one' }); return original({ boom: 1 }); }
    });
    env.drain();
    await setting;
    const resolve = env.ctx.window._yttv.Ready.instance.resolveCommand;
    const early = resolve({ early: 1 });
    t('resolver: a hook that throws before handing on: the command goes to the resolver once',
      early === 'ran' && ran.join() === 'early', ran.join());
    ran.length = 0;
    let threw = null;
    try { resolve({ late: 1 }); } catch (e) { threw = e.message; }
    t('resolver: a throw after the hook handed on is passed on, and nothing runs again',
      threw === 'resolver failed' && ran.join() === 'part one,boom', `${threw} ${ran.join()}`);
  }
  {
    // A lookup runs out: its starter is told, a late joiner gets a fresh one.
    const env = resolver();
    const first = env.Registry.getInstance().then(() => 'resolved', () => 'rejected');
    env.now = 1000;
    const early = env.Registry.getInstance().then(() => 'resolved', () => 'rejected');
    env.now = 20000;
    const late = env.Registry.getInstance();
    env.now = 31000;
    env.drain();
    await flush(); await flush();
    t('resolver: the lookup runs out: its own caller and an early joiner are told, a late joiner starts one fresh lookup',
      await first === 'rejected' && await early === 'rejected' && env.timers.size === 1, `timers ${env.timers.size}`);
    env.ready();
    env.drain();
    const found = await late;
    t('...and the late joiner gets the registry once it appears', found.dispatchCommand({ test: 'late' }) === 'late');
  }

  // The resolver as YouTube makes it: its class comes with the base script, a
  // name among many, the instance a good while later, with no new name.
  const youtube = (env) => {
    const own = (command) => command.test;
    const Resolver = function () { };
    Resolver.prototype.resolveCommand = own;
    const names = {};
    const seen = { listed: 0, read: [] };
    env.ctx.window._yttv = new Proxy(names, {
      ownKeys(target) { seen.listed++; return Reflect.ownKeys(target); },
      get(target, name) { seen.read.push(name); return target[name]; }
    });
    return {
      names, seen, Resolver,
      make(Class = Resolver) { Class.instance = new Class(); },
      // The ms on the clock when the resolver is taken over, looked at each ms up to `to`; null if it is not.
      async takenOver(to, Class = Resolver) {
        for (let at = env.now; at <= to; at++) {
          env.advance(at);
          await flush();
          if (Class.instance && Class.instance.resolveCommand !== own) return at;
        }
        return null;
      }
    };
  };
  {
    // Looked at whole after 16, 48, 112, 240, 496, 1008, 2008 and 3008 ms; the instance made at 2400.
    const env = resolver();
    const finding = env.Registry.getInstance();
    env.advance(2100);
    const y = youtube(env);
    Object.assign(y.names, { text: 'x', Plain() { }, Resolver: y.Resolver, Other: { a: 1 } });
    env.advance(2400);
    y.make();
    const at = await y.takenOver(3100);
    t('resolver: an instance made between two looks at all names is taken over within 50 ms', at === 2408, String(at));
    t('...and works', (await finding).dispatchCommand({ test: 'soon' }) === 'soon' && env.timers.size === 0);
  }
  {
    // What the looks in between cost: YouTube has over 1,000 names there, too many to read 20 times a second.
    const env = resolver();
    env.Registry.getInstance();
    env.advance(2100);
    const y = youtube(env);
    Object.assign(y.names, { text: 'x', Plain() { }, Other: { a: 1 } });
    env.advance(2108);
    t('resolver: the look after the first names came reads each once', y.seen.listed === 1 && y.seen.read.join() === 'text,Plain,Other',
      JSON.stringify(y.seen));
    Object.assign(y.seen, { listed: 0, read: [] });
    env.advance(2358);
    t('...the five after it only count them', y.seen.listed === 5 && y.seen.read.length === 0, JSON.stringify(y.seen));
    Object.assign(y.seen, { listed: 0, read: [] });
    Object.assign(y.names, { More() { }, Resolver: y.Resolver });
    env.advance(2408);
    t('...new names are read, the old ones not again', y.seen.listed === 1 && y.seen.read.join() === 'More,Resolver,Resolver', JSON.stringify(y.seen));
    Object.assign(y.seen, { listed: 0, read: [] });
    env.advance(2658);
    t('...and with the class known the five after it ask only that one', y.seen.listed === 0 && y.seen.read.join() === 'Resolver,Resolver,Resolver,Resolver,Resolver',
      JSON.stringify(y.seen));
    y.make();
    const at = await y.takenOver(3100);
    t('...whose instance is then taken over', at === 2708, String(at));
  }
  {
    // A class with a resolveCommand() that never gets an instance, before the one that does: the look at all names finds it.
    const env = resolver();
    env.Registry.getInstance();
    env.advance(2100);
    const y = youtube(env);
    const Never = function () { };
    Never.prototype.resolveCommand = () => 'wrong';
    Object.assign(y.names, { Never, Resolver: y.Resolver });
    env.advance(2400);
    y.make();
    const at = await y.takenOver(3100);
    t('resolver: a class that never gets an instance does not hide the one that has it', at === 3008 && !Never.instance, String(at));
  }
  {
    // A resolver no class told of: at the next look at all names, as ever.
    const env = resolver();
    env.Registry.getInstance();
    env.advance(2100);
    env.ready();
    const { instance } = env.ctx.window._yttv.Ready;
    const own = instance.resolveCommand;
    env.advance(3007);
    await flush();
    const before = instance.resolveCommand === own;
    env.advance(3008);
    await flush();
    t('resolver: without such a class it is found at the next look at all names', before && instance.resolveCommand !== own, String(before));
  }
  {
    // A getter that throws is for the look at all names to tell.
    const env = resolver();
    let outcome = 'waiting';
    env.Registry.getInstance().catch((e) => { outcome = 'rejected: ' + e.message; });
    env.advance(2100);
    let read = 0;
    env.ctx.window._yttv = { get Broken() { read++; throw new Error('getter failed'); } };
    env.advance(3007);
    await flush(); await flush();
    const before = outcome;
    env.advance(3008);
    await flush(); await flush();
    t('resolver: a getter that throws in between does not end the lookup, the look at all names does', read > 1 && before === 'waiting' &&
      outcome === 'rejected: getter failed', `read ${read} times, ${before}, ${outcome}`);
  }
  {
    // Nothing ever comes: the looks of the whole 30 s.
    const env = resolver();
    env.Registry.getInstance().catch(() => { });
    env.advance(40000);
    const gaps = env.looks.map((at, i) => at - (i ? env.looks[i - 1] : 0));
    const first = gaps.filter((gap, i) => env.looks[i] <= 10000);
    const rest = gaps.filter((gap, i) => env.looks[i] > 11008);
    t('resolver: looked for every 50 ms at most in the first 10 s, then once a second',
      Math.max(...first) === 50 && first.length < 230 && rest.length === 19 && rest.every((gap) => gap === 1000),
      `${first.length} looks, ${Math.max(...first)} ms apart at most, then ${rest.join()}`);
    const whole = [16, 48, 112, 240, 496, 1008, 2008, 3008, 4008, 5008, 6008, 7008, 8008, 9008, 10008, 11008];
    const scans = env.scans.filter((at) => at && at <= 11008);
    t('...with the looks at all names where they were', scans.join() === whole.join(), scans.join());
  }
  {
    // The TV halts the app between two quick looks, past the 30 s; the resolver is one that only a look at all names finds.
    const env = resolver();
    let outcome = 'waiting';
    env.Registry.getInstance().then(() => { outcome = 'found'; }, (e) => { outcome = 'rejected: ' + e.message; });
    env.advance(2100);
    env.ready();
    env.now = 60000;
    env.advance(60000);
    await flush(); await flush();
    t('resolver: after a long halt the last look is at all names', outcome === 'found', outcome);
  }

  {
    // The viewer starts another video while the queue's command waits for the
    // resolver: it is not replaced, and the queued one plays at its end.
    const dispatched = [];
    let release = null;
    const win = new EventTarget();
    win.location = { hash: '#/watch?v=current0001' };
    const ctx = {
      window: win, console, setTimeout, clearTimeout, showNotification() { }, stopsAtEnd: () => false,
      configActiveProfile: () => null, configAddChangeListener() { },
      ResolveCommandRegistry: { setHooks: async () => { }, getInstance: () => new Promise((resolve) => { release = resolve; }) }
    };
    vm.runInNewContext(source('video-queue.js') + '\nthis.addToQueue = addToQueue;', ctx);
    const registry = { dispatchCommand: (command) => { dispatched.push(command.watchEndpoint.videoId); } };
    const state = (s, videoId) => win.dispatchEvent(Object.assign(new Event('yt-player-state-change'), { detail: { state: s, videoId } }));
    ctx.addToQueue('queued00001', 'Queued');
    state(1, 'current0001');
    state(0, 'current0001');
    win.location.hash = '#/watch?v=chosen00001';
    state(1, 'chosen00001');
    release(registry);
    await flush();
    t('queue: a video the viewer started while the resolver was looked for is not replaced', dispatched.length === 0, dispatched.join());
    state(0, 'chosen00001');
    release(registry);
    await flush();
    t('...and the queued video plays at the next end', dispatched.join() === 'queued00001', dispatched.join());
    // Control: nothing else starts meanwhile, and the late resolver plays it.
    ctx.addToQueue('queued00002', 'Second');
    state(1, 'queued00001');
    state(0, 'queued00001');
    release(registry);
    await flush();
    t('queue: with no other video meanwhile, the late resolver plays the queued one', dispatched.join() === 'queued00001,queued00002', dispatched.join());
  }
  {
    // The queue with every resolver lookup settled by the test, one by one.
    const queueEnv = () => {
      const env = { lookups: [], dispatched: [], notes: [], profile: null };
      const win = new EventTarget();
      win.location = { hash: '#/watch?v=current0001' };
      win.localStorage = { getItem: () => null, setItem: (key, text) => { env.stored = JSON.parse(text); } };
      env.ctx = {
        window: win, console: { warn() { } }, setTimeout, clearTimeout, stopsAtEnd: () => false,
        configActiveProfile: () => env.profile, configAddChangeListener() { },
        showNotification: (note) => { env.notes.push(note); },
        ResolveCommandRegistry: { setHooks: async () => { }, getInstance: () => new Promise((resolve, reject) => { env.lookups.push({ resolve, reject }); }) }
      };
      vm.runInNewContext(source('video-queue.js') +
        '\nthis.addToQueue = addToQueue; this.clearQueue = clearQueue; this.playNextInQueue = playNextInQueue;' +
        ' this.noteQueuePlayability = noteQueuePlayability; this.playQueued = playQueued; this.queuedVideos = queuedVideos; this.orderQueue = orderQueue;', env.ctx);
      env.queued = () => env.ctx.queuedVideos().map((video) => video.videoId).join();
      env.choose = (profile) => { env.profile = profile; win.dispatchEvent(new Event('foxtended-profile-change')); };
      env.registry = { dispatchCommand: (command) => { env.dispatched.push(command.watchEndpoint.videoId); } };
      env.state = (s, videoId) => win.dispatchEvent(Object.assign(new Event('yt-player-state-change'), { detail: { state: s, videoId } }));
      return env;
    };
    {
      // Next pressed again while the first command waits: nothing is lost.
      const env = queueEnv();
      env.ctx.addToQueue('aaaaaaaaaaa', 'A');
      env.ctx.addToQueue('bbbbbbbbbbb', 'B');
      env.ctx.playNextInQueue();
      env.ctx.playNextInQueue();
      t('queue: Next pressed again during the lookup says the video is on its way, with no new lookup',
        env.lookups.length === 1 && env.notes[env.notes.length - 1] === 'On its way: A', `lookups ${env.lookups.length} | ${env.notes.join(' / ')}`);
      env.lookups[0].resolve(env.registry);
      await flush();
      t('...the first video plays once, the second stays queued', env.dispatched.join() === 'aaaaaaaaaaa', env.dispatched.join());
      env.state(1, 'aaaaaaaaaaa');
      env.state(0, 'aaaaaaaaaaa');
      env.lookups[1].resolve(env.registry);
      await flush();
      t('...and the second plays at the end of the first', env.dispatched.join() === 'aaaaaaaaaaa,bbbbbbbbbbb', env.dispatched.join());
    }
    {
      // One chosen from the list while the first command waits plays instead.
      const env = queueEnv();
      for (const id of ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc']) env.ctx.addToQueue(id, id);
      env.ctx.playNextInQueue();
      env.ctx.playQueued('ccccccccccc');
      for (const lookup of env.lookups) lookup.resolve(env.registry);
      await flush();
      t('queue: one chosen from the list during the lookup plays, not the one that waits', env.dispatched.join() === 'ccccccccccc', env.dispatched.join());
      for (const id of ['ccccccccccc', 'aaaaaaaaaaa']) {
        env.ctx.window.location.hash = `#/watch?v=${id}`;
        env.state(1, id);
        env.state(0, id);
        env.lookups[env.lookups.length - 1].resolve(env.registry);
        await flush();
      }
      t('...and the others play after it, in their order', env.dispatched.join() === 'ccccccccccc,aaaaaaaaaaa,bbbbbbbbbbb', env.dispatched.join());
    }
    {
      // An older attempt for the same video fails after a newer one started.
      const env = queueEnv();
      env.ctx.addToQueue('aaaaaaaaaaa', 'A');
      env.state(1, 'current0001');
      env.state(0, 'current0001');
      env.ctx.window.location.hash = '#/watch?v=chosen00001';
      env.state(1, 'chosen00001');
      env.state(0, 'chosen00001');
      env.lookups[0].reject(new Error('timed out'));
      await flush();
      env.lookups[1].resolve(env.registry);
      await flush();
      t('queue: an earlier attempt failing late neither drops the newer one nor reports a failure',
        env.dispatched.join() === 'aaaaaaaaaaa' && !env.notes.some((note) => note.startsWith('Could not play')),
        `${env.dispatched.join()} | ${env.notes.join(' / ')}`);
    }
    {
      // YouTube's resolver is not found at one end, and is at the next.
      const env = queueEnv();
      for (const id of ['aaaaaaaaaaa', 'bbbbbbbbbbb']) env.ctx.addToQueue(id, id);
      env.state(1, 'current0001');
      env.state(0, 'current0001');
      env.lookups[0].reject(new Error('timed out'));
      await flush();
      const kept = env.stored.shared.map((video) => video.videoId).join();
      t('queue: a lookup that fails is told, and the video stays first, also in the queue stored', env.notes.pop() === 'Could not play: aaaaaaaaaaa' &&
        env.queued() === 'aaaaaaaaaaa,bbbbbbbbbbb' && kept === env.queued(), `${env.queued()} | ${kept}`);
      env.state(1, 'current0002');
      env.state(0, 'current0002');
      env.lookups[1].resolve(env.registry);
      await flush();
      t('...it plays at the next end', env.dispatched.join() === 'aaaaaaaaaaa' && env.queued() === 'bbbbbbbbbbb', `${env.dispatched.join()} | ${env.queued()}`);
    }
    {
      // Another video starts during the lookup, and the player names no id.
      const env = queueEnv();
      env.ctx.addToQueue('aaaaaaaaaaa', 'A');
      env.state(1, 'current0001');
      env.state(0, 'current0001');
      env.ctx.window.location.hash = '#/watch?v=chosen00001';
      env.state(1, null);
      env.lookups[0].resolve(env.registry);
      await flush();
      t('queue: a video playing with no id is not replaced', env.dispatched.length === 0, env.dispatched.join());
      env.state(0, null);
      env.lookups[1].resolve(env.registry);
      await flush();
      t('...and the queued video plays at its end', env.dispatched.join() === 'aaaaaaaaaaa', env.dispatched.join());
    }
    {
      // Another video chosen meanwhile, loading: only the address names it.
      const env = queueEnv();
      env.ctx.addToQueue('aaaaaaaaaaa', 'A');
      env.state(1, 'current0001');
      env.state(0, 'current0001');
      t('queue: the end starts one lookup (precondition)', env.lookups.length === 1, `lookups ${env.lookups.length}`);
      env.ctx.window.location.hash = '#/watch?v=chosen00001';
      env.state(3, 'chosen00001');
      env.lookups[0].resolve(env.registry);
      await flush();
      t('queue: a chosen video still loading when the resolver is found is not replaced', env.dispatched.length === 0, env.dispatched.join());
      env.ctx.playNextInQueue();
      t('...and the queued one is back in the queue, not "on its way": Next looks it up again',
        env.lookups.length === 2 && !env.notes.some((note) => note.startsWith('On its way')), `lookups ${env.lookups.length} | ${env.notes.join(' / ')}`);
      env.ctx.window.location.hash = '#/watch?v=aaaaaaaaaaa';
      env.lookups[1].resolve(env.registry);
      await flush();
      t('...and plays then', env.dispatched.join() === 'aaaaaaaaaaa', env.dispatched.join());
    }
    {
      // Another account is chosen while the command waits: the video stays in the queue it came from.
      const env = queueEnv();
      env.choose('one');
      env.ctx.addToQueue('aaaaaaaaaaa', 'A');
      env.ctx.addToQueue('bbbbbbbbbbb', 'B');
      env.ctx.playNextInQueue();
      t('queue: the command of the first waits (precondition)', env.lookups.length === 1 && env.queued() === 'bbbbbbbbbbb', `${env.lookups.length} ${env.queued()}`);
      env.choose('two');
      env.lookups[0].resolve(env.registry);
      await flush();
      t('queue: another account chosen during the lookup: nothing plays, and its own queue is empty', env.dispatched.length === 0 && env.queued() === '', `${env.dispatched.join()} | ${env.queued()}`);
      env.ctx.playNextInQueue();
      t('...both are stored for the first one', JSON.stringify(env.stored) === JSON.stringify({ one: [{ videoId: 'aaaaaaaaaaa', title: 'A' }, { videoId: 'bbbbbbbbbbb', title: 'B' }] }), JSON.stringify(env.stored));
      t('...nor is anything on its way there', env.notes[env.notes.length - 1] === 'The queue is empty', env.notes.join(' / '));
      env.choose('one');
      t('...back in the first one both are queued, in their order', env.queued() === 'aaaaaaaaaaa,bbbbbbbbbbb', env.queued());
      // The settings of the account in use come back from their copy: no other account.
      env.ctx.playNextInQueue();
      env.choose('one');
      env.lookups[1].resolve(env.registry);
      await flush();
      t('...and the same account told again during a lookup: the video plays', env.dispatched.join() === 'aaaaaaaaaaa' && env.queued() === 'bbbbbbbbbbb', `${env.dispatched.join()} | ${env.queued()}`);
    }
    for (const early of [false, true]) {
      // The list shows two videos and is put in another order; one that waited comes back in front, after that or before.
      const env = queueEnv();
      for (const c of 'abc') env.ctx.addToQueue(c.repeat(11), c);
      env.state(1, 'current0001');
      env.state(0, 'current0001');
      env.ctx.window.location.hash = '#/watch?v=chosen00001';
      const shown = ['ccccccccccc', 'bbbbbbbbbbb'];
      if (!early) env.ctx.orderQueue(shown);
      env.lookups[0].resolve(env.registry);
      await flush();
      if (early) env.ctx.orderQueue(shown);
      t(`queue: a video put back ${early ? 'before' : 'after'} the list is put in another order comes first, the others as in the list`,
        env.queued() === 'aaaaaaaaaaa,ccccccccccc,bbbbbbbbbbb' && env.dispatched.length === 0, env.queued());
    }
    {
      // The same, and the chosen video plays to its end: the queued one follows.
      const env = queueEnv();
      env.ctx.addToQueue('aaaaaaaaaaa', 'A');
      env.state(1, 'current0001');
      env.state(0, 'current0001');
      env.ctx.window.location.hash = '#/watch?v=chosen00001';
      env.lookups[0].resolve(env.registry);
      await flush();
      env.state(1, 'chosen00001');
      env.state(0, 'chosen00001');
      t('queue: put back at a late resolver, the queued video is looked up at the chosen one\'s end',
        env.dispatched.length === 0 && env.lookups.length === 2, `${env.dispatched.join()} | lookups ${env.lookups.length}`);
      env.lookups[1].resolve(env.registry);
      await flush();
      t('...and plays', env.dispatched.join() === 'aaaaaaaaaaa', env.dispatched.join());
    }
    {
      // Home between the two videos (YouTube steps back after an end): no other
      // video was chosen, so the queued one plays.
      const env = queueEnv();
      env.ctx.addToQueue('aaaaaaaaaaa', 'A');
      env.state(1, 'current0001');
      env.state(0, 'current0001');
      env.ctx.window.location.hash = '#/';
      env.lookups[0].resolve(env.registry);
      await flush();
      t('queue: off the watch page when the resolver is found, the queued video plays', env.dispatched.join() === 'aaaaaaaaaaa', env.dispatched.join());
    }
    {
      // Queue Next: the current video reports PLAYING again during the lookup.
      const env = queueEnv();
      env.ctx.addToQueue('aaaaaaaaaaa', 'A');
      env.state(1, 'current0001');
      env.ctx.playNextInQueue();
      env.state(3, 'current0001');
      env.state(1, 'current0001');
      env.state(1, null);
      env.lookups[0].resolve(env.registry);
      await flush();
      t('queue: the video that was on reporting PLAYING again during the lookup does not stop the switch',
        env.dispatched.join() === 'aaaaaaaaaaa' && env.lookups.length === 1, `${env.dispatched.join()} | lookups ${env.lookups.length}`);
    }
    {
      // The queue cleared during the lookup, then another video starts.
      const env = queueEnv();
      env.ctx.addToQueue('aaaaaaaaaaa', 'A');
      env.state(1, 'current0001');
      env.state(0, 'current0001');
      env.ctx.clearQueue();
      env.ctx.window.location.hash = '#/watch?v=other000001';
      env.state(1, 'other000001');
      env.lookups[0].resolve(env.registry);
      await flush();
      env.state(0, 'other000001');
      await flush();
      t('queue: a video cleared during its lookup is neither sent late nor put back',
        env.dispatched.length === 0 && env.lookups.length === 1, `${env.dispatched.join()} | lookups ${env.lookups.length}`);
    }
    // A refusal of the queued video on its way: A is sent at the current
    // video's end, then YouTube answers with `status`. `before` runs between
    // the two, `after` before the settle timer fires. Returns what was told and
    // sent at the settle time, and in `early` 1 ms before it.
    const refusal = async (status, { before = () => { }, after = () => { } } = {}) => {
      const env = queueEnv();
      let now = 0;
      const timers = new Map();
      let nextId = 0;
      env.ctx.setTimeout = (fn, ms = 0) => { timers.set(++nextId, { fn, at: now + ms }); return nextId; };
      env.ctx.clearTimeout = (id) => { timers.delete(id); };
      const advanceTo = (to) => {
        now = to;
        for (const [id, timer] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
          if (timer.at <= now && timers.has(id)) { timers.delete(id); timer.fn(); }
        }
      };
      env.ctx.addToQueue('aaaaaaaaaaa', 'A');
      env.ctx.addToQueue('bbbbbbbbbbb', 'B');
      env.state(1, 'current0001');
      env.state(0, 'current0001');
      env.lookups[0].resolve(env.registry);
      await flush();
      env.ctx.window.location.hash = '#/watch?v=aaaaaaaaaaa';
      before(env);
      env.ctx.noteQueuePlayability(status);
      after(env);
      advanceTo(1999);
      const early = { refused: env.notes.includes('Could not play: A'), lookups: env.lookups.length };
      advanceTo(2000);
      if (env.lookups[1]) env.lookups[1].resolve(env.registry);
      await flush();
      return { early, refused: env.notes.includes('Could not play: A'), sent: env.dispatched.join() };
    };
    {
      for (const status of ['ERROR', 'UNPLAYABLE']) {
        const r = await refusal(status);
        t(`queue: a queued video refused with ${status}: still waited for at 1999 ms (not reported, nothing next)`,
          !r.early.refused && r.early.lookups === 1, JSON.stringify(r.early));
        t(`queue: ...${status} at 2000 ms: reported, and the next one plays`,
          r.refused && r.sent === 'aaaaaaaaaaa,bbbbbbbbbbb', JSON.stringify(r));
      }
      const r = await refusal('LOGIN_REQUIRED');
      t('...not one the viewer can answer (LOGIN_REQUIRED)', !r.refused && r.sent === 'aaaaaaaaaaa', JSON.stringify(r));
    }
    {
      // The viewer left for another video while the answers settled.
      const r = await refusal('ERROR', { after: (env) => { env.ctx.window.location.hash = '#/watch?v=other000001'; } });
      t('queue: a refusal settling with another video on screen is not reported and moves nothing',
        !r.refused && r.sent === 'aaaaaaaaaaa', JSON.stringify(r));
    }
    {
      // The video that was on reports PLAYING once more before the refusal:
      // the queued one is still on its way. Control: the queued one playing.
      let r = await refusal('ERROR', { before: (env) => env.state(1, 'current0001') });
      t('queue: the previous video playing again does not count as the queued one opening',
        r.refused && r.sent === 'aaaaaaaaaaa,bbbbbbbbbbb', JSON.stringify(r));
      r = await refusal('ERROR', { before: (env) => env.state(1, 'aaaaaaaaaaa') });
      t('...the queued one playing does: a refusal after it moves nothing', !r.refused && r.sent === 'aaaaaaaaaaa', JSON.stringify(r));
    }
  }
  {
    // The legacy EventTarget stand-in (no constructible EventTarget, Chrome
    // before 64): once, and one registration per capture mode.
    const ctx = { exports: {}, console, Map, CustomEvent: class { } };
    vm.runInNewContext(transpile('custom-event-target.ts'), ctx);
    const target = new ctx.exports.CustomEventTarget();
    let once = 0, both = 0;
    target.addEventListener('x', () => { once++; }, { once: true });
    const cb = () => { both++; };
    target.addEventListener('y', cb, false);
    target.addEventListener('y', cb, { capture: true });
    // The same registration again: kept once, as by the browser.
    target.addEventListener('y', cb, { capture: true });
    target.removeEventListener('y', cb, false);
    target.dispatchEvent(new Event('x'));
    target.dispatchEvent(new Event('x'));
    target.dispatchEvent(new Event('y'));
    t('legacy EventTarget: a once listener runs once', once === 1, once);
    t('legacy EventTarget: removing the bubble registration keeps the capture one', both === 1, both);
    target.removeEventListener('y', cb, true);
    target.dispatchEvent(new Event('y'));
    t('...which goes with its own removal', both === 1, both);
    // A listener removed during the dispatch does not run, as in a browser.
    const ran = [];
    const second = () => { ran.push('second'); };
    target.addEventListener('z', () => { ran.push('first'); target.removeEventListener('z', second); });
    target.addEventListener('z', second);
    target.dispatchEvent(new Event('z'));
    t('legacy EventTarget: a listener removed during the dispatch does not run', ran.join() === 'first', ran.join());
    // A once listener that dispatches its own event: it is gone before it runs.
    let inner = 0;
    const reenter = () => { inner++; if (inner === 1) target.dispatchEvent(new Event('r')); };
    target.addEventListener('r', reenter, { once: true });
    target.dispatchEvent(new Event('r'));
    t('legacy EventTarget: a once listener dispatching its own event runs once', inner === 1, inner);
  }

  for (const file of ['most-replayed.js', 'time-remaining.js']) {
    // Timers by handle: clearing must stop the one that runs. One set by setTimeout is gone when it fires.
    const timers = new Map();
    let next = 0, reads = 0;
    const set = (repeats) => (fn) => { timers.set(++next, { fn, repeats }); return next; };
    const clear = (handle) => { timers.delete(handle); };
    const doc = new EventTarget();
    doc.hidden = false;
    doc.querySelector = () => { reads++; return null; };
    doc.getElementById = () => { reads++; return null; };
    let watch = true;
    const win = new EventTarget();
    const ctx = {
      document: doc, window: win, SELECTORS: { PLAYER_ID: 'player' },
      configRead: () => true, configAddChangeListener() { }, isWatchPage: () => watch,
      getVideo: () => null, setInterval: set(true), setTimeout: set(false), clearInterval: clear, clearTimeout: clear
    };
    vm.runInNewContext(source(file), ctx);
    t(`${file}: one visible timer`, timers.size === 1);
    const [[handle, { fn, repeats }]] = timers;
    if (!repeats) timers.delete(handle);
    fn();
    t(`${file}: still one after it has fired`, timers.size === 1);
    const before = reads;
    const made = next;
    doc.hidden = true; doc.dispatchEvent(new Event('visibilitychange'));
    t(`${file}: hidden, the running timer is the one cleared, with no page read`,
      timers.size === 0 && reads === before, `${timers.size} ${reads - before}`);
    doc.dispatchEvent(new Event('visibilitychange'));
    t(`${file}: repeated hidden event has no work`, reads === before && timers.size === 0);
    doc.hidden = false; doc.dispatchEvent(new Event('visibilitychange'));
    t(`${file}: resume immediately checks the page, with exactly one timer`, timers.size === 1 && reads > before);
    doc.dispatchEvent(new Event('visibilitychange'));
    t(`${file}: no duplicate visible timer`, timers.size === 1 && next === made + 1);
    watch = false; win.dispatchEvent(new Event('foxtended-page-update'));
    t(`${file}: leaving watch clears timer`, timers.size === 0);
    doc.dispatchEvent(new Event('visibilitychange'));
    t(`${file}: browse page stays idle`, timers.size === 0 && next === made + 1);
  }
  finished = true;
});
