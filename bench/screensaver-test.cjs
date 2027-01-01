/**
 * The frozen-picture nudge in screensaver-fix.js: only a resume after a long
 * pause (when a video screensaver can have taken the decoder) whose clock
 * stands still gets a seek, 0.1 s on. First plays, short pauses and a resume
 * paused again before the check are left alone, and a stall met during
 * another video's cooldown is nudged once the cooldown is over.
 *
 * Usage: node bench/screensaver-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, bootPage, wait, stepTime } = require('./harness.cjs');

const { t, run } = createReporter();
stepTime();

// The page's clock: real time plus an offset the cases move forward.
let offset = 0;

// The run the command line names, with no network.
const { win } = bootPage({
  html: '<!doctype html><html><body><ytlr-app></ytlr-app></body></html>',
  consoleErrors: false,
  restoreRemove: false,
  fetch: () => Promise.reject(new Error('offline')),
  beforeEval(w) {
    const realNow = w.Date.now.bind(w.Date);
    w.Date.now = () => realNow() + offset;
  }
});

// A <video> that reports playing and ready, with a clock that never moves
// from 5: what the element looks like once a screensaver took its decoder.
// `seeks`: the times it was sent to; one that is no number throws, as in a browser.
function frozenVideo(duration = 100) {
  const v = win.document.createElement('video');
  win.document.body.appendChild(v);
  v.seeks = [];
  Object.defineProperty(v, 'paused', { get: () => false });
  Object.defineProperty(v, 'seeking', { get: () => false });
  Object.defineProperty(v, 'readyState', { get: () => 4 });
  Object.defineProperty(v, 'duration', { get: () => duration });
  Object.defineProperty(v, 'currentTime', { get: () => 5, set: (to) => {
    if (!isFinite(to)) throw new TypeError('the time is not finite');
    v.seeks.push(to);
  } });
  return v;
}
const fire = (v, type) => v.dispatchEvent(new win.Event(type));
const pauseFor = (v, ms) => { fire(v, 'pause'); offset += ms; };
// Past the 10s cooldown a previous case's nudge started.
const clearCooldown = () => { offset += 20000; };

run(async () => {
  {
    const v = frozenVideo();
    fire(v, 'playing');
    await wait(2300);
    t('first play: left alone', v.seeks.length === 0, 'seeks ' + v.seeks);
  }
  {
    const v = frozenVideo();
    pauseFor(v, 5000);
    fire(v, 'playing');
    await wait(2300);
    t('resume after a short pause: left alone', v.seeks.length === 0, 'seeks ' + v.seeks);
  }
  {
    const v = frozenVideo();
    pauseFor(v, 120000);
    fire(v, 'playing');
    await wait(2300);
    t('resume after a long pause, clock stuck: one seek, 0.1 s on', v.seeks.join() === '5.1', 'seeks ' + v.seeks);
    clearCooldown();
  }
  // Never to the end, which would end the video, and never back: in place there.
  for (const [what, duration, to] of [['a live stream', Infinity, 5.1], ['its length not known', NaN, 5.1],
    ['0.125 s from the end', 5.125, 5.1], ['0.1 s from the end', 5.1, 5], ['at the end', 5, 5], ['past its length', 4.5, 5]]) {
    const v = frozenVideo(duration);
    pauseFor(v, 120000);
    fire(v, 'playing');
    await wait(2300);
    t(`resume after a long pause, clock stuck, ${what}: one seek, to ${to}`, v.seeks.join() === String(to), 'seeks ' + v.seeks);
    clearCooldown();
  }
  {
    const v = frozenVideo();
    pauseFor(v, 120000);
    fire(v, 'playing');
    await wait(500);
    fire(v, 'pause');
    await wait(1800);
    t('paused again before the check: the check is dropped', v.seeks.length === 0, 'seeks ' + v.seeks);
    clearCooldown();
  }
  {
    // Two stalls 300ms apart: the first is nudged and starts the cooldown;
    // the second, checked while it runs, waits it out instead of giving up.
    const a = frozenVideo();
    const b = frozenVideo();
    fire(a, 'pause');
    pauseFor(b, 120000);
    fire(a, 'playing');
    await wait(300);
    fire(b, 'playing');
    await wait(1850);
    t('first of two stalls: nudged', a.seeks.length === 1, 'seeks ' + a.seeks);
    // 150ms after the first nudge; let all but ~50ms of its cooldown pass.
    offset += 9800;
    await wait(500);
    t('second stall during the cooldown: nudged once the cooldown is over', b.seeks.length === 1, 'seeks ' + b.seeks);
  }
});
