#!/usr/bin/env node
/**
 * Search Over the Video (src/search-over-video.js): the video left for the
 * search plays on, whichever side of the page change YouTube's pause falls on,
 * with previews off until the search is left; a video the viewer paused stays so.
 *
 *   node bench/search-over-video-test.cjs <bundle> [legacy|modern]
 *
 * jsdom plays nothing: play() and pause() only set `paused`, and send the event
 * a moment later, as a browser does. The page's clock stands still unless a
 * case moves it, so a slow run changes nothing.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait, setting } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const code = readBundle();
const { t, run } = createReporter();
const CLASS = 'foxtended-search-over-video';
const PREVIEWS = 'yt.leanback.default::inline-playback-enabled';
const OWN = '{"data":true,"creation":1}';

async function boot(config = {}, lateResolver = false) {
  let clock = Date.now();
  const sent = [];
  const loads = [];
  const resolveCommand = (cmd) => { sent.push(cmd); return true; };
  const resolver = Object.assign(function Resolver() { }, { instance: { resolveCommand } });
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
      w.fetch = () => new Promise(() => { });
      w.Date.now = () => clock;
      // YouTube's player: a stop unloads the video.
      w._yttv = {
        Gn: { stopVideo() { const v = w.document.querySelector('video'); v.pause(); v.__at = 0; }, loadVideoByPlayerVars(vars) { loads.push(vars.video_id); } }
      };
      if (!lateResolver) w._yttv.resolver = resolver;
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
    win, doc, errors, video, page, sent,
    later: (ms) => { clock += ms; },
    // True once the app has found it: it looks at most a second apart.
    addResolver: async () => {
      win._yttv.resolver = resolver;
      for (let i = 0; i < 100 && resolver.instance.resolveCommand === resolveCommand; i++) await wait(30);
      await wait(30);
      return resolver.instance.resolveCommand !== resolveCommand;
    },
    // True when the press is left to YouTube.
    key: (keyCode, repeat = false) => !trustedKey(win, keyCode, video, 'keydown', { repeat }).defaultPrevented,
    stopVideo: () => win._yttv.Gn.stopVideo(),
    load: (id) => { win._yttv.Gn.loadVideoByPlayerVars({ video_id: id }); return loads.splice(0).join(); },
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
    await wait(30);
    env.later(3100);
    await env.page('SEARCH');
    t(n('a video the viewer had paused stays paused'), env.video.paused && !env.shown());
  }

  {
    const env = await boot();
    env.video.pause();
    env.later(200);
    env.key(405);
    await env.page('SEARCH');
    t(n('...also when Yellow comes right after the pause'), env.video.paused && !env.shown());
    env.video.play();
    await env.page('WATCH');
    env.key(405);
    env.video.pause();
    await env.page('SEARCH');
    t(n('played again: the next search leaves it playing'), !env.video.paused && env.shown());
  }

  {
    const env = await boot();
    env.key(405);
    await env.page('SEARCH');
    env.stopVideo();
    await wait(30);
    t(n('YouTube stops the player as the search opens: the video stays loaded and plays on'),
      !env.video.paused && env.video.currentTime === 10 && env.shown());
    env.later(3100);
    env.stopVideo();
    t(n('...a later stop goes through'), env.video.paused && env.video.currentTime === 0);
  }

  {
    const env = await boot();
    env.key(405);
    await env.page('SEARCH');
    env.key(19);
    env.video.pause();
    await wait(30);
    t(n('the pause key right after the search opens: stays paused, in view'), env.video.paused && env.shown());
  }

  {
    // A slow TV: a second from the pause to the page, and 0.6 s more to the stop.
    const env = await boot();
    env.key(405);
    env.video.pause();
    await wait(30);
    env.later(1000);
    await env.page('SEARCH');
    env.later(600);
    env.stopVideo();
    await wait(30);
    t(n('...also on a slow TV'), !env.video.paused && env.video.currentTime === 10 && env.shown());
    env.doc.getElementById('ytlr-player__player-container-player').getVideoData = () => ({ video_id: 'abc' });
    env.key(405);
    await wait(30);
    t(n('...and Yellow opens the video again, not the page before it'), !!env.sent[0] && !!env.sent[0].watchEndpoint, JSON.stringify(env.sent));
  }

  for (const gone of [false, true]) {
    const env = await boot();
    const opened = env.key(405);
    await env.page('SEARCH');
    if (gone) env.stopVideo();
    const second = env.key(170);
    const held = env.key(405, true);
    await wait(30);
    t(n('Yellow opens the search: its second code and its repeats do not close it'), opened && !second && !held && env.sent.length === 0, JSON.stringify(env.sent));
    env.doc.getElementById('ytlr-player__player-container-player').getVideoData = () => ({ video_id: 'abc' });
    env.later(600);
    const closing = [env.key(405), env.key(170)];
    await wait(30);
    const want = gone ? { watchEndpoint: { videoId: 'abc', startTimeSeconds: 10 } } : { signalAction: { signal: 'HISTORY_BACK' } };
    t(n(`Yellow again: ${gone ? 'the video opened from the search is opened where it is' : 'back to the video'}, once`),
      closing.join() === 'false,false' && JSON.stringify(env.sent) === JSON.stringify([want]), JSON.stringify(env.sent));
    env.later(600);
    const again = env.key(405);
    await wait(30);
    t(n('...pressed again before YouTube has changed the page: not sent twice'), !again && env.sent.length === 1, JSON.stringify(env.sent));
    await env.page('WATCH');
    if (gone) {
      const states = [];
      for (const type of ['pause', 'play']) env.video.addEventListener(type, () => states.push(type));
      t(n('...the page loads the video, which plays already: left out, it plays on'), env.load('abc') === '' && !env.video.paused && env.video.currentTime === 10);
      await wait(30);
      t(n('...and the page is told that it plays'), states.length > 0 && states[states.length - 1] === 'play', states.join());
      t(n('...the next load goes through'), env.load('abc') === 'abc');
    } else t(n('...a load goes through'), env.load('abc') === 'abc');
    env.later(600);
    t(n('...held on, it does not reach YouTube, which would open the search again'), !env.key(405, true) && env.sent.length === 1);
    t(n('...on the video Yellow is YouTube\'s again'), env.key(405) && env.sent.length === 1);
  }

  for (const how of [() => undefined, () => { throw new Error('not ready'); }]) {
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    player.getVideoData = () => ({ video_id: 'abc' });
    await env.page('SEARCH');
    env.stopVideo();
    env.later(600);
    env.key(405);
    await wait(30);
    player.getVideoData = how;
    await env.page('WATCH');
    let loaded;
    try { loaded = env.load('abc'); } catch (e) { loaded = String(e); }
    t(n(`YouTube does not say which video the player has (${how}): the page loads its own`), env.sent.length === 1 && loaded === 'abc', loaded);
  }

  {
    const env = await boot();
    const click = () => env.video.dispatchEvent(new env.win.MouseEvent('mousedown', { bubbles: true }));
    click();
    env.video.pause();
    env.later(1000);
    click();
    await env.page('SEARCH');
    t(n('paused with the pointer, then the search opened with it: stays paused'), env.video.paused && !env.shown());
  }

  {
    const env = await boot({}, true);
    await env.page('SEARCH');
    env.later(600);
    env.key(405);
    await env.page('WATCH');
    env.later(600);
    await env.page('SEARCH');
    const found = await env.addResolver();
    t(n('Yellow before YouTube\'s commands are found: a later search is not closed by it'), found && env.sent.length === 0 && env.shown(), JSON.stringify(env.sent));
    env.later(600);
    env.key(405);
    await wait(30);
    t(n('...its own Yellow closes it'), env.sent.length === 1, JSON.stringify(env.sent));
  }

  {
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    await env.page('SEARCH');
    env.stopVideo();
    player.getVideoData = () => { throw new Error('not ready'); };
    env.later(600);
    env.key(405);
    await wait(30);
    player.getVideoData = () => ({ video_id: 'abc' });
    env.later(600);
    env.key(405);
    await wait(30);
    t(n('the way back could not be put together: the next Yellow tries again at once'), env.sent.length === 1, JSON.stringify(env.sent));
  }

  for (const then of [19, 405]) {
    const env = await boot({}, true);
    await env.page('SEARCH');
    env.later(600);
    env.key(405);
    env.later(600);
    env.key(then);
    const found = await env.addResolver();
    t(n(`...and ${then === 19 ? 'the pause key' : 'Yellow again'} in the same search meanwhile: closed, once`), found && env.sent.length === 1, JSON.stringify(env.sent));
  }

  {
    const env = await boot();
    const proto = env.win.Storage.prototype;
    const { setItem } = proto;
    proto.setItem = function (key, value) { if (key === PREVIEWS) throw new Error('full'); return setItem.call(this, key, value); };
    env.video.pause();
    await env.page('SEARCH');
    t(n('previews cannot be turned off: the search as in YouTube'), env.video.paused && !env.shown() && env.previews() === OWN, env.previews());
    proto.setItem = setItem;
  }

  {
    const env = await boot({ searchOverVideo: false });
    await env.page('SEARCH');
    env.stopVideo();
    t(n('off: YouTube stops the player as it likes'), env.video.paused && env.video.currentTime === 0);
  }

  {
    const env = await boot();
    await env.page('SEARCH');
    setting(env.win, 'videoPreviews').pick('Without sound');
    t(n('Video previews changed during the search: still off'), env.previews() === '{"data":false}', env.previews());
    await env.page('WATCH');
    t(n('...and as set once the search is left'), env.previews() === '{"data":true}', env.previews());
  }

  {
    const env = await boot();
    await env.page('SEARCH');
    env.later(3100);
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
