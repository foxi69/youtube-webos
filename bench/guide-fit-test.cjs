/**
 * Fit Page Beside Menu (src/guide-fit.js): off, nothing looks at the guide; on,
 * an open guide fits the page, and one YouTube makes again takes the old one's
 * observer with it; turned off with the guide open, the page is let out.
 * Without ResizeObserver (webOS 3 and 4) the settings leave the switch out.
 *
 * Usage: node bench/guide-fit-test.cjs [bundle] [legacy|modern]
 */
const { createReporter, flavorFromArgs, bootPage, wait, stepTime, UA, setting } = require('./harness.cjs');

// `modern`: Chrome 87; legacy: no environment (see boot). webOS 23 on both.
const { modern } = flavorFromArgs();

const { t, run } = createReporter();
stepTime();

function guideEl(win, width) {
  const g = win.document.createElement('ytlr-guide-response');
  g.measured = 0;
  g.getBoundingClientRect = () => {
    g.measured++;
    // Out of the page, an element measures 0, as in a browser.
    const w = g.isConnected ? width : 0;
    return { top: 0, left: 0, right: w, bottom: w ? 1080 : 0, width: w, height: w ? 1080 : 0, x: 0, y: 0 };
  };
  return g;
}

function boot(cfg, width, resizeObserver = true) {
  const observers = [];
  // The timers running every 2 s, and how often the page was asked for the guide.
  const timers = new Set();
  let looks = 0;
  let guide;
  const { win, errors } = bootPage({
    userAgent: UA.webos23,
    // No Chrome 38 environment in a legacy run: it takes ResizeObserver away.
    environment: modern,
    consoleErrors: false,
    fetch: 'pending',
    config: Object.assign({
      enableAdBlock: false, checkForUpdates: false, showWhatsNew: false
    }, cfg),
    beforeEval(win) {
      const realInterval = win.setInterval.bind(win), realClear = win.clearInterval.bind(win);
      win.setInterval = (fn, ms, ...args) => {
        const id = realInterval(fn, ms, ...args);
        if (ms === 2000) timers.add(id);
        return id;
      };
      win.clearInterval = (id) => { timers.delete(id); realClear(id); };
      const realQuery = win.document.querySelector.bind(win.document);
      win.document.querySelector = (selector) => {
        if (selector === 'ytlr-guide-response') looks++;
        return realQuery(selector);
      };
      // jsdom has none: left out, the page is a webOS 3 or 4 one in this.
      if (resizeObserver) win.ResizeObserver = class {
        constructor(cb) { this.cb = cb; this.live = false; observers.push(this); }
        observe() { this.live = true; }
        disconnect() { this.live = false; }
      };
      guide = guideEl(win, width);
      win.document.querySelector('ytlr-app').appendChild(guide);
    }
  });
  // What runs now, as one line: the timers, the observers, the looks since the last call.
  const running = () => {
    const line = `${timers.size} timers, ${observers.filter((o) => o.live).length} observers, ${looks} looks`;
    looks = 0;
    return line;
  };
  return { win, guide, observers, running, errors };
}
const fits = (win) => win.document.documentElement.hasAttribute('data-foxtended-guide-open');

run(async () => {
  {
    const { win, guide, observers, running } = boot({ fitPageBesideGuide: false }, 400);
    await wait(5000);
    const line = running();
    t('off: nothing looks at the guide', line === '0 timers, 0 observers, 0 looks' && observers.length === 0, `${line}, ${observers.length} observers made`);
    t('off: the guide is never measured', guide.measured === 0, guide.measured + ' measurements');
    t('off: the page is left alone', !fits(win));
  }
  {
    const { win, guide, observers, running, errors } = boot({ fitPageBesideGuide: true }, 400);
    await wait(5000);
    t('on: an open guide fits the page beside it', fits(win));
    let line = running();
    t('on: looked at as the app starts and every 2 s', line === '1 timers, 1 observers, 3 looks', line);
    // YouTube makes the guide again.
    guide.parentNode.removeChild(guide);
    win.document.querySelector('ytlr-app').appendChild(guideEl(win, 400));
    await wait(2000);
    line = running();
    t('a guide made again: only its own observer is left', observers.length === 2 && line === '1 timers, 1 observers, 1 looks', `${line}, ${observers.length} observers made`);
    // Turned off and on again with the guide open.
    let resized = 0;
    win.addEventListener('resize', () => resized++);
    const fit = setting(win, 'fitPageBesideGuide');
    t('(the page is fitted to the new guide)', fits(win));
    fit.set(false);
    t('turned off: the page is let out at once, one resize', !fits(win) && resized === 1, `${resized} resizes`);
    running();
    await wait(5000);
    line = running();
    t('turned off: nothing looks at the guide any more', line === '0 timers, 0 observers, 0 looks', line);
    fit.set(true);
    t('turned on again: the page is fitted at once, one resize', fits(win) && resized === 2, `${resized} resizes`);
    running();
    await wait(5000);
    line = running();
    t('turned on again: looked at every 2 s', line === '1 timers, 1 observers, 2 looks', line);
    t('no jsdomError', errors.length === 0, errors[0]);
  }
  {
    // On, the open guide removed with no new one: let go, the page let out.
    const { win, guide, observers, errors } = boot({ fitPageBesideGuide: true }, 400);
    await wait(300);
    let resized = 0;
    win.addEventListener('resize', () => resized++);
    guide.parentNode.removeChild(guide);
    await wait(2000);
    const n = guide.measured;
    await wait(4000);
    t('a removed guide: its observer is disconnected', observers.every((o) => !o.live), observers.map((o) => o.live).join());
    t('a removed guide: the page is let out, one resize', !fits(win) && resized === 1, String(resized));
    t('a removed guide: no longer measured', guide.measured === n, `${n} -> ${guide.measured}`);
    // The checks every 2 s after it ran without an error (one that threw would measure nothing either).
    t('a removed guide: no page error on the checks after it', errors.length === 0, errors[0]);
  }
  // ---- The switch in the settings ----
  for (const supported of [true, false]) {
    const { win, guide, errors } = boot({ fitPageBesideGuide: true }, 400, supported);
    await wait(300);
    const shown = setting(win, 'fitPageBesideGuide').exists;
    const name = supported ? 'with ResizeObserver' : 'without ResizeObserver';
    t(name + ': the settings are there', setting(win, 'removeLowMemoryStyle').exists);
    if (supported) {
      t(name + ': the switch is in the settings', shown);
    } else {
      t(name + ': the switch is left out of the settings', !shown);
      t(name + ': the guide is never measured, the page is left alone', guide.measured === 0 &&
        !win.document.documentElement.hasAttribute('data-foxtended-guide-open'), guide.measured + ' measurements');
    }
    t(name + ': no page error', errors.length === 0, errors[0]);
  }
});
