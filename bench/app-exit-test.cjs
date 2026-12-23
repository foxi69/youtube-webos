/**
 * Leaving the app on webOS 26 (app-exit.js): YouTube's page puts Cast's
 * window.close in place, a message nobody in this app listens to, so Back on
 * "Who's watching?" and YouTube's exit 20 minutes into a pause did nothing.
 * The browser's own close, taken from a frame, closes the app.
 *
 *   node bench/app-exit-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, flavorFromArgs, bootPage } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const { t, run } = createReporter();
const n = (s) => `${modern ? 'modern' : 'legacy'}: ${s}`;

// As YouTube's page had it on the TV (2026-12-22).
const CASTS_CLOSE = '(function () { window.close = function () { cast.__platform__.PortConnector.bind("windowCloser").postMessage("close"); }; }).call(this);';

function boot({ early } = {}) {
  const said = [];
  const closed = [];
  let own;
  const { win, errors } = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_ACCOUNT_SELECTOR',
    ignoreNavigation: true,
    consoleErrors: false,
    config: { enableAutoLogin: false, enableSponsorBlock: false, keepAppOpenWhenPaused: false },
    fetch: 'pending',
    setup: (w) => {
      own = w.close;
      w.cast = { __platform__: { PortConnector: { bind: (port) => ({ postMessage: (text) => { said.push(port + ' ' + text); } }) } } };
      // The frame's window, with the browser's close: it closes the window it is called on.
      Object.defineProperty(w.HTMLIFrameElement.prototype, 'contentWindow', {
        configurable: true,
        get() { return this.isConnected ? { close() { closed.push(this === w ? 'the app' : 'another window'); } } : null; }
      });
      if (early) w.eval(CASTS_CLOSE);
    }
  });
  return { win, errors, said, closed, own, end: () => own.call(win) };
}

run(async () => {
  {
    const env = boot();
    const { win, said, closed } = env;
    t(n('the browser\'s own close stays as it is'), win.close === env.own);
    win.eval(CASTS_CLOSE);
    win.close();
    t(n('Cast\'s close put in its place: the app closes'), closed.join() === 'the app' && said.length === 0, `${closed} | ${said}`);
    const mine = function mine() { };
    win.close = mine;
    t(n('...any other one is taken as it is'), win.close === mine);
    t(n('no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.end();
  }
  {
    const env = boot({ early: true });
    env.win.close();
    t(n('Cast\'s close there before the app: the app closes too'), env.closed.join() === 'the app' && env.said.length === 0, `${env.closed} | ${env.said}`);
    env.end();
  }
});
