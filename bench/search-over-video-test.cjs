#!/usr/bin/env node
/**
 * Search Over the Video (src/search-over-video.js): the video left for the
 * search plays on, whichever side of the page change YouTube's pause falls on,
 * with previews off until the search is left; a video the viewer paused stays so.
 *
 *   node bench/search-over-video-test.cjs <bundle> [legacy|modern]
 *
 * jsdom plays nothing: play() and pause() only set `paused`, and send the event
 * a moment later, as a browser does.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, wait, setting } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const code = readBundle();
const { t, run } = createReporter();
const CLASS = 'foxtended-search-over-video';
const PREVIEWS = 'yt.leanback.default::inline-playback-enabled';
const OWN = '{"data":true,"creation":1}';

async function boot(config = {}) {
  const { win, doc, errors } = bootPage({
    code,
    html: `<!doctype html><html><head></head><body class="WEB_PAGE_TYPE_BROWSE"><ytlr-app><ytlr-player>
      <div id="ytlr-player__player-container"><div id="ytlr-player__player-container-player"><video></video></div></div>
      </ytlr-player><ytlr-search-container></ytlr-search-container></ytlr-app></body></html>`,
    config: Object.assign({
      searchOverVideo: true, enableAutoLogin: false, enableDeArrow: false, enableSponsorBlock: false,
      checkForUpdates: false, showWhatsNew: false
    }, config),
    setup(w) {
      w.fetch = () => new Promise(() => {});
      w.localStorage.setItem(PREVIEWS, OWN);
      const M = w.HTMLMediaElement.prototype;
      const state = new WeakMap();
      const set = (v, paused) => {
        if (v.paused === paused) return;
        state.set(v, paused);
        w.setTimeout(() => v.dispatchEvent(new w.Event(paused ? 'pause' : 'play')), 0);
      };
      Object.defineProperty(M, 'paused', { configurable: true, get() { return state.get(this) !== false; } });
      Object.defineProperty(M, 'currentTime', { configurable: true, get() { return this.__at === undefined ? 10 : this.__at; } });
      Object.defineProperty(M, 'ended', { configurable: true, get() { return !!this.__ended; } });
      M.play = function () { set(this, false); return w.Promise ? w.Promise.resolve() : undefined; };
      M.pause = function () { set(this, true); };
    }
  });
  await wait(50);
  const video = doc.querySelector('video');
  const page = async (name) => { doc.body.className = 'WEB_PAGE_TYPE_' + name; await wait(30); };
  await page('WATCH');
  video.play();
  await wait(30);
  return {
    win, doc, errors, video, page,
    shown: () => doc.documentElement.classList.contains(CLASS),
    previews: () => win.localStorage.getItem(PREVIEWS)
  };
}

run(async () => {
  const n = (s) => `${modern ? 'modern' : 'legacy'}: ${s}`;

  for (const before of [true, false]) {
    const env = await boot();
    if (before) env.video.pause();
    await env.page('SEARCH');
    if (!before) env.video.pause();
    await wait(30);
    t(n(`YouTube's pause ${before ? 'before' : 'after'} the search opens: the video plays on, in view`), !env.video.paused && env.shown());
    t(n('...with previews off'), env.previews() === '{"data":false}', env.previews());
    await env.page('WATCH');
    t(n('...Back: it still plays, and previews are as they were'), !env.video.paused && !env.shown() && env.previews() === OWN, env.previews());
    t(n('...no errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  {
    const env = await boot();
    await env.page('SEARCH');
    await env.page('BROWSE');
    t(n('on to Home: paused, previews back'), env.video.paused && !env.shown() && env.previews() === OWN, env.previews());
    env.video.play();
    await env.page('SEARCH');
    t(n('search opened from Home: nothing done'), !env.shown() && env.previews() === OWN);
  }

  {
    const env = await boot();
    env.video.pause();
    await wait(1600);
    await env.page('SEARCH');
    t(n('a video the viewer had paused stays paused'), env.video.paused && !env.shown());
  }

  {
    const env = await boot();
    await env.page('SEARCH');
    await wait(1600);
    env.video.pause();
    await wait(30);
    t(n('paused by the viewer during the search: stays paused, in view'), env.video.paused && env.shown());
    env.video.__ended = true;
    env.video.dispatchEvent(new env.win.Event('ended'));
    t(n('the video over: the search page as YouTube draws it, previews back'), !env.shown() && env.previews() === OWN);
  }

  {
    const env = await boot();
    env.video.__at = 0;
    await env.page('SEARCH');
    t(n('a video that has not started: the search as in YouTube'), !env.shown() && env.previews() === OWN);
  }

  for (const videoPreviews of ['off', 'muted']) {
    const env = await boot({ videoPreviews });
    await env.page('SEARCH');
    t(n(`Video previews ${videoPreviews}: the video is no preview, plays on with sound`), !env.video.paused && !env.video.muted && env.shown());
  }

  {
    const env = await boot();
    await env.page('SEARCH');
    setting(env.win, 'searchOverVideo').set(false);
    t(n('switched off meanwhile: paused and hidden'), env.video.paused && !env.shown());
    await env.page('WATCH');
    env.video.play();
    await env.page('SEARCH');
    t(n('off: the search as in YouTube'), !env.shown() && env.previews() === OWN);
  }
});
