/**
 * src/viewer-presses.js: what counts as a press of the viewer's, how long the remote has
 * been left alone, and the waits that hang on it (whenLeftAlone): each is over at its own
 * time, one key brings back all that went out, before the page sees the key, and a wait
 * whose `out` says no asks again.
 *
 * The module is imported straight from src/ into a jsdom page, fresh for each case, with
 * a clock that only wait() moves.
 *
 * Usage: node bench/viewer-presses-test.cjs
 */
const path = require('path');
const { pathToFileURL } = require('url');
const { createReporter, bootPage, trustedKey, stepTime, wait } = require('./harness.cjs');

const SRC = pathToFileURL(path.resolve(__dirname, '..', 'src')).href;
const OWN = { props: { __foxtendedSynthetic: true } };

const { t, run } = createReporter();
stepTime();

const nodeTimeout = setTimeout;
let fresh = 0;
/** A page with the module loaded anew; `timers` counts those it sets from then on. */
async function load() {
  const { win, doc } = bootPage({ evaluate: false, modern: true, environment: false });
  // The page's own clock goes on when a case sets the date.
  const { now } = Date;
  const start = now();
  win.performance.now = () => now() - start;
  for (const name of ['document', 'KeyboardEvent', 'CustomEvent', 'MutationObserver', 'location', 'performance']) {
    Object.defineProperty(globalThis, name, { value: win[name], configurable: true, writable: true });
  }
  globalThis.window = win;
  const env = { win, doc, timers: 0 };
  globalThis.setTimeout = (...args) => { env.timers++; return nodeTimeout(...args); };
  const mod = await import(`${SRC}/viewer-presses.js?case=${++fresh}`);
  const { sendKey, REMOTE_KEYS } = await import(`${SRC}/utils.js`);
  const fire = (type, Kind = win.Event, init) => doc.body.dispatchEvent(new Kind(type, Object.assign({ bubbles: true }, init)));
  return Object.assign(env, mod, { sendKey, KEYS: REMOTE_KEYS, fire, key: (code = 40, init) => trustedKey(win, code, undefined, 'keydown', init) });
}

run(async () => {
  // ---- What counts as a press ----
  {
    const env = await load();
    const seen = (fn) => { const before = env.viewerPresses(); fn(); return env.viewerPresses() - before; };
    await wait(5000);
    t('no key since the start: left alone since then', env.leftAloneFor() === 5000 && env.lastPressAt() === 0, `${env.leftAloneFor()}, ${env.lastPressAt()}`);
    t('a key counts, at its time', seen(() => env.key()) === 1 && env.leftAloneFor() === 0 && env.lastPressAt() === Date.now());
    const uses = {
      'a click': [() => env.fire('mousedown', env.win.MouseEvent), 1],
      'a phone\'s Down, not trusted': [() => env.key(40, { isTrusted: false }), 1],
      'Yellow pressed on the remote': [() => env.key(170), 1],
      'a notch of the wheel': [() => env.fire('wheel', env.win.WheelEvent, { deltaY: 1 }), 0],
      'a letter of the TV\'s own keyboard': [() => env.fire('input'), 0],
      'the app back on the screen': [() => env.doc.dispatchEvent(new env.win.Event('visibilitychange')), 0],
      'a move of the pointer (ui.js)': [() => env.noteUse(), 0]
    };
    for (const name of Object.keys(uses)) {
      await wait(1000);
      const alone = env.leftAloneFor();
      const presses = seen(uses[name][0]);
      t(`${name}: the remote is in use, ${uses[name][1]} press`, alone === 1000 && env.leftAloneFor() === 0 && presses === uses[name][1], `${alone}, ${env.leftAloneFor()}, ${presses}`);
    }
    await wait(1000);
    const at = env.lastPressAt();
    const left = [seen(() => env.key(38, OWN)), seen(() => env.key(1536)), seen(() => env.key(1537))];
    // YouTube sends the app's Yellow back at once, without the mark and as the colour's other code.
    let echoes = 0;
    const echo = (evt) => {
      if (evt.keyCode !== 405) return;
      echoes++;
      env.key(170, { isTrusted: false });
    };
    env.doc.addEventListener('keydown', echo);
    left.push(seen(() => env.sendKey(env.KEYS.YELLOW)));
    t('the app\'s own key, the pointer coming and going, and YouTube\'s copy of the app\'s Yellow: no use', echoes === 1 && left.join() === '0,0,0,0' &&
      env.leftAloneFor() === 1000 && env.lastPressAt() === at, `${echoes} copies, ${left.join()}, ${env.leftAloneFor()}`);
    env.countPress();
    t('a press ui.js tells of counts, at its time, and is no use of its own', env.viewerPresses() === 5 && env.lastPressAt() === Date.now() && env.leftAloneFor() === 1000, `${env.viewerPresses()}, ${env.leftAloneFor()}`);
  }

  // ---- One wait ----
  {
    const env = await load();
    const log = [];
    const told = () => log.splice(0).join();
    const end = env.whenLeftAlone(4000, () => { log.push('out'); }, () => log.push('back'));
    env.win.addEventListener('keydown', () => log.push('page'), true);
    await wait(3999);
    const early = told();
    await wait(1);
    t('nothing pressed: out after 4,000 ms', early === '' && told() === 'out');
    await wait(60000);
    t('...once', told() === '');
    env.key();
    t('...a key brings it back, before the page has the key', told() === 'back,page');
    env.key();
    await wait(1000);
    env.key();
    const timers = env.timers;
    for (let i = 0; i < 30; i++) { await wait(100); env.key(); }
    told();
    await wait(3999);
    const held = told();
    await wait(1);
    t('...and it goes out 4,000 ms after the last of many keys', held === '' && told() === 'out');
    t('...which set no timer each: one look, and one more', env.timers - timers === 2, env.timers - timers);
    env.key(38, OWN);
    env.key(1537);
    t('...the app\'s own key and the pointer going leave it out', told() === 'page,page');
    env.fire('wheel', env.win.WheelEvent, { deltaY: 1 });
    t('...the wheel brings it back', told() === 'back');
    await wait(2000);
    end();
    await wait(10000);
    env.key();
    t('a wait that was ended calls neither', told() === 'page');
  }
  {
    const env = await load();
    const log = [];
    const end = env.whenLeftAlone(4000, () => { log.push('out'); }, () => log.push('back'));
    await wait(4000);
    end();
    env.key();
    await wait(10000);
    t('ended while it is out: it calls neither from then on', log.join() === 'out', log.join());
    log.length = 0;
    env.key();
    await wait(3000);
    env.whenLeftAlone(4000, () => { log.push('out'); }, () => log.push('back'));
    await wait(3999);
    const early = log.join();
    await wait(1);
    t('a wait begun 3 s after the last key counts from its own start', early === '' && log.join() === 'out', `${early} / ${log.join()}`);
  }

  // ---- The TV's clock set meanwhile ----
  for (const by of [2, -2]) {
    const env = await load();
    let out = 0, back = 0;
    env.whenLeftAlone(4000, () => { out++; }, () => { back++; });
    env.key();
    await wait(1000);
    const now = Date.now;
    Date.now = () => now() + by * 3600000;
    const alone = env.leftAloneFor();
    await wait(2999);
    const early = out;
    await wait(1);
    const due = out;
    env.key();
    const at = env.lastPressAt() - now();
    await wait(3999);
    const again = out;
    await wait(1);
    Date.now = now;
    t(`the TV's date put ${by > 0 ? 'ahead' : 'back'} by 2 hours: the wait and the count go on as before`,
      alone === 1000 && early === 0 && due === 1 && back === 1 && again === 1 && out === 2 && at === by * 3600000, [alone, early, due, back, again, out, at].join());
  }

  // ---- Several waits ----
  {
    const env = await load();
    const log = [];
    const told = () => log.splice(0).join();
    let no = 0;
    const ends = [4, 10, 15].map((s) => env.whenLeftAlone(s * 1000, () => { log.push('out ' + s); }, () => log.push('back ' + s)));
    const times = [];
    const goes = async (total) => {
      times.length = 0;
      for (let ms = 0; ms < total; ms += 500) {
        await wait(500);
        for (const line of log.splice(0)) times.push(`${line} at ${ms + 500}`);
      }
      return times.join();
    };
    const each = 'out 4 at 4000,out 10 at 10000,out 15 at 15000';
    t('three waits: each goes out at its own time', await goes(20000) === each, times.join());
    const timers = env.timers;
    await wait(60000);
    t('...while all are out no timer runs', env.timers === timers);
    env.key();
    t('...one key brings all three back', told() === 'back 4,back 10,back 15');
    t('...and each goes out at its own time again', await goes(20000) === each, times.join());

    env.key();
    told();
    await wait(4000);
    env.key();
    t('one out, two still waiting: only that one comes back', told() === 'out 4,back 4');
    t('...and all count from that key', await goes(20000) === each, times.join());

    env.key();
    told();
    ends[1]();
    t('one of them ended: the others go on', await goes(20000) === 'out 4 at 4000,out 15 at 15000', times.join());

    env.key();
    told();
    // One that says no, beside the two.
    let refuse = true;
    env.whenLeftAlone(6000, () => { no++; log.push('asked'); return !refuse; }, () => log.push('back 6'));
    t('an out that says no is asked again after its time', await goes(14000) === 'out 4 at 4000,asked at 6000,asked at 12000' && no === 2, times.join());
    env.key();
    t('...it never went out, so a key does not call its back', told() === 'back 4');
    refuse = false;
    t('...and it goes out by the last key, once it says yes', await goes(7000) === 'out 4 at 4000,asked at 6000', times.join());
    env.key();
    t('...then a key brings it back too', told() === 'back 4,back 6');
  }
});
