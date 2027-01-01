#!/usr/bin/env node
/**
 * Search Over the Video (src/search-over-video.js): the video left for the search
 * plays on, whichever side of the page change YouTube's pause falls on, with
 * previews off until the search is left; a video the viewer paused stays so.
 *
 *   node bench/search-over-video-test.cjs <bundle> [legacy|modern]
 *
 * jsdom plays nothing: play() and pause() only set `paused`, and send the event a
 * moment later, as a browser does. The page's clock stands still unless a case
 * moves it.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait, stepTime, setting } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const code = readBundle();
const { t, run } = createReporter();
stepTime();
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
    // Yellow let go: a remote always says so, for both codes, before the key can be pressed again.
    release: () => { for (const code of [405, 170]) trustedKey(win, code, video, 'keyup'); },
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

  // What belongs to the video plays on with it: Sound only and Repeat Video end only where the video does.
  {
    const env = await boot({ shortcut_key_4: 'audio_only', shortcut_key_6: 'repeat_video' });
    env.win.history.replaceState(null, '', '#/watch?v=abcdefghijk');
    const audioOnly = () => env.doc.documentElement.classList.contains('foxtended-audio-only');
    const notice = () => Array.from(env.doc.querySelectorAll('.foxtended-notification-container .message')).map((m) => m.textContent).join(' | ');
    const press = async (code) => { env.key(code); trustedKey(env.win, code, env.video, 'keyup'); await wait(30); };
    Object.defineProperty(env.video, 'duration', { configurable: true, value: 200 });
    env.doc.getElementById('ytlr-player__player-container-player').getVideoData = () => ({ video_id: 'abcdefghijk', isLive: false });
    await press(52);
    await press(54);
    t(n('Sound only and Repeat Video on (precondition)'), audioOnly() && /Repeat.*on/i.test(notice()), notice());
    await env.page('SEARCH');
    env.win.history.replaceState(null, '', '#/search');
    env.win.dispatchEvent(new env.win.HashChangeEvent('hashchange', { newURL: 'https://www.youtube.com/tv#/search' }));
    t(n('Sound only stays on behind the search'), env.shown() && audioOnly());
    // At its end the video goes back to the start.
    env.video.__at = 199.8;
    let sought = null;
    Object.defineProperty(env.video, 'currentTime', { configurable: true, get: () => env.video.__at, set: (v) => { sought = v; env.video.__at = v; } });
    await wait(300);
    t(n('...and the video still repeats'), sought === 0, String(sought));
    // Past the last moment to go back (a slow TV drawing the results): it ended first.
    Object.defineProperty(env.video, 'ended', { configurable: true, get: () => env.video.__at >= 200 });
    for (const at of [200, 199.8]) {
      sought = null;
      env.video.__at = at;
      if (at === 200) env.video.dispatchEvent(new env.win.Event('ended'));
      await wait(450);
      t(n(`...${at === 200 ? 'also once it has ended' : 'and again after that'}`), sought === 0 && env.shown(), String(sought));
    }
    await env.page('BROWSE');
    sought = null;
    env.video.play();
    env.video.__at = 199.8;
    await wait(300);
    t(n('...on Home both have ended'), !audioOnly() && sought === null, `${audioOnly()} ${sought}`);
  }

  // Stop after this video stops it behind the search too, which stays as it is.
  {
    const env = await boot({ shortcut_key_6: 'stop_after_video' });
    env.win.history.replaceState(null, '', '#/watch?v=abcdefghijk');
    Object.defineProperty(env.video, 'duration', { configurable: true, value: 200 });
    env.doc.getElementById('ytlr-player__player-container-player').getVideoData = () => ({ video_id: 'abcdefghijk', isLive: false });
    for (const type of ['keydown', 'keyup']) trustedKey(env.win, 54, env.video, type);
    await env.page('SEARCH');
    env.win.history.replaceState(null, '', '#/search');
    env.win.dispatchEvent(new env.win.HashChangeEvent('hashchange', { newURL: 'https://www.youtube.com/tv#/search' }));
    env.later(3100);
    env.video.__at = 199;
    await wait(300);
    t(n('Stop after this video, behind the search: it plays on (precondition)'), env.shown() && !env.video.paused);
    env.video.__at = 199.5;
    await wait(300);
    t(n('...and is stopped at its end, with the search still over it'), env.shown() && env.video.paused && env.video.__at === 199.5, `${env.shown()} ${env.video.paused} ${env.video.__at}`);
  }

  // YouTube's address changes with its page, and the event comes after both.
  const goTo = async (env, hash, name) => {
    const oldURL = env.win.location.href;
    env.win.history.replaceState(null, '', hash);
    if (name) await env.page(name);
    env.win.dispatchEvent(new env.win.HashChangeEvent('hashchange', { oldURL, newURL: env.win.location.href }));
  };
  // A playlist's address names no video.
  const LIST = '#/watch?list=PL0123456789';
  const OTHER_LIST = '#/watch?list=PL9876543210';

  // Where the video is left from the search, Sound only ends: the next picture must show.
  for (const [how, ends, to, from = '#/watch?v=abcdefghijk'] of [
    ['back', false, '#/watch?v=abcdefghijk'], ['back to a playlist', false, LIST, LIST],
    ['back to a playlist, the address after the page', false, LIST, LIST],
    ['a result', true, '#/watch?v=zyxwvutsrqp'], ['a playlist', true, LIST], ['another playlist', true, OTHER_LIST, LIST],
    ['unknown', true, '#/watch?v=zyxwvutsrqp'], ['a short', true, '#/shorts'], ['over', true], ['off', true]
  ]) {
    const env = await boot({ shortcut_key_4: 'audio_only' });
    const audioOnly = () => env.doc.documentElement.classList.contains('foxtended-audio-only');
    await goTo(env, from);
    env.doc.getElementById('ytlr-player__player-container-player').getVideoData = () => (how === 'unknown' ? null : { video_id: 'abcdefghijk', isLive: false });
    env.key(52);
    await wait(30);
    await goTo(env, '#/search', 'SEARCH');
    t(n(`Sound only on, behind the search, then ${how} (precondition)`), audioOnly() === (how !== 'unknown') && env.shown());
    if (how === 'over') {
      env.video.__ended = true;
      env.video.dispatchEvent(new env.win.Event('ended'));
    } else if (how === 'off') setting(env.win, 'searchOverVideo').set(false);
    else {
      if (/after the page/.test(how)) await env.page('WATCH');
      await goTo(env, to, how === 'a short' ? 'SHORTS' : 'WATCH');
    }
    for (let i = 0; i < 100 && audioOnly() === ends; i++) await wait(30);
    t(n(`...Sound only ${ends ? 'has ended' : 'is still on'}`), audioOnly() === !ends);
  }

  // An album track, which YouTube shows as its cover alone, comes as sound alone: also from the search over
  // another video, whose previews keep their picture, and after another track.
  {
    const env = await boot({ audioOnlyStream: true });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const alone = (id, type) => {
      const videoDetails = type ? { videoId: id, musicVideoType: `MUSIC_VIDEO_TYPE_${type}` } : { videoId: id };
      const text = JSON.stringify({ responseContext: { pad: 'z'.repeat(600) }, streamingData: { adaptiveFormats: [] }, videoDetails });
      const { playerConfig } = env.win.JSON.parse(text);
      return !!playerConfig && playerConfig.audioConfig.playAudioOnly === true;
    };
    const open = async (id) => {
      await goTo(env, `#/watch?v=${id}`, 'WATCH');
      player.getVideoData = () => ({ video_id: id });
    };
    await open('trackAAAAAA');
    const first = alone('trackAAAAAA', 'ATV');
    await open('trackBBBBBB');
    t(n('an album track and the next one are sound alone'), first && alone('trackBBBBBB', 'ATV'), String(first));
    await goTo(env, '#/search', 'SEARCH');
    t(n('...behind the search too (precondition)'), env.shown());
    t(n('...a preview of one there has its picture'), !alone('trackCCCCCC', 'ATV'));
    await goTo(env, '#/watch?v=trackBBBBBB', 'WATCH');
    t(n('...back from it, loaded again, it is sound alone'), !env.shown() && alone('trackBBBBBB', 'ATV'));
    await goTo(env, '#/search', 'SEARCH');
    await goTo(env, '#/watch?v=trackCCCCCC', 'WATCH');
    t(n('...and so is another one opened from it'), !env.shown() && alone('trackCCCCCC', 'ATV'));
    await open('videoDDDDDD');
    t(n('...while a video after them has its picture'), !alone('videoDDDDDD'));
    await open('trackAAAAAA');
    t(n('...and a track after that is sound alone again'), alone('trackAAAAAA', 'ATV'));
  }

  // Over, and the next one of its playlist plays at once; or unloaded by YouTube at once: it says no more that it has ended.
  {
    const env = await boot();
    let playing = 'abcdefghijk';
    env.doc.getElementById('ytlr-player__player-container-player').getVideoData = () => ({ video_id: playing });
    await env.page('SEARCH');
    env.later(3100);
    env.video.pause();
    await wait(30);
    // The look 0.3 s after an end runs at once.
    const looks = [];
    const realSetTimeout = env.win.setTimeout;
    env.win.setTimeout = (cb, ms, ...rest) => (ms === 300 ? looks.push(cb) : realSetTimeout.call(env.win, cb, ms, ...rest));
    const over = (media) => {
      media.dispatchEvent(new env.win.Event('ended'));
      for (const look of looks.splice(0)) look();
    };
    over(env.doc.body.appendChild(env.doc.createElement('audio')));
    t(n('another sound over while the viewer has the video paused: the search stays over it'),
      env.video.paused && env.shown() && env.previews() !== OWN, env.previews());
    over(env.video);
    t(n('the video over and unloaded: the search page as YouTube draws it, previews back'), !env.shown() && env.previews() === OWN, env.previews());
    await env.page('WATCH');
    env.video.play();
    await wait(30);
    await env.page('SEARCH');
    over(env.video);
    t(n('over, and playing again by then (Repeat Video): the search stays over it'), env.shown() && env.previews() !== OWN, env.previews());
    playing = 'zyxwvutsrqp';
    over(env.video);
    t(n('...another video by then: the search page as YouTube draws it, previews back'), !env.shown() && env.previews() === OWN, env.previews());
  }

  // The player is let go on Home, not for the search; back from it, the video is no preview carried over:
  // Force Max Quality turned on then raises it.
  {
    const env = await boot({ forceQuality: 'off' });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const calls = [];
    let onState = null;
    const go = (name, hash) => goTo(env, hash, name);
    env.win.history.replaceState(null, '', '#/watch?v=abcdefghijk');
    Object.assign(player, {
      getVideoData: () => ({ video_id: 'abcdefghijk', isLive: false }), getPlayerState: () => 1, isInline: () => false,
      getAvailableQualityLevels: () => ['hd1080', 'hd720', 'auto'], getPlaybackQuality: () => 'hd720', getPlaybackQualityLabel: () => '720p',
      setPlaybackQualityRange: (q) => calls.push('range:' + q), setPlaybackQuality() { }, pauseVideo() { }, playVideo() { },
      addEventListener: (type, fn) => { if (type === 'onStateChange') { calls.push('attach'); onState = fn; } },
      removeEventListener: (type) => { if (type === 'onStateChange') calls.push('detach'); }
    });
    Object.defineProperty(env.video, 'currentSrc', { configurable: true, value: 'blob:video' });
    for (let i = 0; i < 100 && !calls.length; i++) await wait(30);
    t(n('the player is attached (precondition)'), calls.join() === 'attach', calls.join());
    await env.page('SEARCH');
    env.video.dispatchEvent(new env.win.Event('playing'));
    await env.page('WATCH');
    t(n('...and stays so through a search over the video'), calls.join() === 'attach', calls.join());
    setting(env.win, 'forceQuality').pick('Max');
    for (let i = 0; i < 100 && calls.length < 2; i++) await wait(30);
    t(n('...Force Max Quality turned on after it raises the video'), calls.includes('range:hd1080'), calls.join());
    // Another video, opened from the search and not raised yet: not while the search is over it, as a
    // raise can load it again.
    player.getVideoData = () => ({ video_id: 'zyxwvutsrqp', isLive: false });
    calls.length = 0;
    await go('SEARCH', '#/search');
    onState(1);
    await wait(100);
    t(n('...nothing is raised during the search'), calls.length === 0, calls.join());
    // No state event tells of it: the video plays on. Should the address change after the page:
    await env.page('WATCH');
    env.win.history.replaceState(null, '', '#/watch?v=zyxwvutsrqp');
    env.win.dispatchEvent(new env.win.HashChangeEvent('hashchange'));
    for (let i = 0; i < 100 && !calls.length; i++) await wait(30);
    t(n('...back from it, it is'), calls.join() === 'range:hd1080', calls.join());
    // Still at 720p (a slow line): once more after the next search, then no more, each one would reload it.
    for (const [label, count] of [['next', 1], ['one after', 0]]) {
      calls.length = 0;
      await go('SEARCH', '#/search');
      await go('WATCH', '#/watch?v=zyxwvutsrqp');
      await wait(50);
      t(n(`...still low after the ${label} search: raised ${count} times`), calls.length === count, calls.join());
    }
    // The search opened in the one frame between the pause and the raise.
    player.getVideoData = () => ({ video_id: 'heldframe01', isLive: false });
    await go('WATCH', '#/watch?v=heldframe01');
    calls.length = 0;
    const realFrame = env.win.requestAnimationFrame;
    const frames = [];
    env.win.requestAnimationFrame = (fn) => frames.push(fn);
    onState(1);
    const held = frames.length;
    await go('SEARCH', '#/search');
    while (frames.length) frames.shift()(0);
    env.win.requestAnimationFrame = realFrame;
    const during = calls.join();
    await go('WATCH', '#/watch?v=heldframe01');
    for (let i = 0; i < 100 && !calls.length; i++) await wait(30);
    t(n('a raise begun just before the search waits until it is over'), held > 0 && during === '' && calls.join() === 'range:hd1080', `${held} | ${during} | ${calls.join()}`);
    // A result opened while the player still has the video before it: that one is left alone.
    player.getVideoData = () => ({ video_id: 'thirdvideo1', isLive: false });
    calls.length = 0;
    await go('SEARCH', '#/search');
    onState(1);
    await go('WATCH', '#/watch?v=fourthvideo');
    await wait(50);
    t(n('...a result opened: nothing is done to the video before it'), calls.length === 0, calls.join());
    // The same from a playlist's page, whose address names no video.
    for (const [to, count] of [[LIST, 1], [OTHER_LIST, 0]]) {
      await go('WATCH', LIST);
      player.getVideoData = () => ({ video_id: 'listvideo0' + count, isLive: false });
      calls.length = 0;
      await go('SEARCH', '#/search');
      onState(1);
      t(n(`a playlist's video, not raised yet: nothing during the search (${count})`), calls.length === 0, calls.join());
      await go('WATCH', to);
      for (let i = 0; i < 10 && calls.length < count; i++) await wait(30);
      t(n(`...${count ? 'back from it, it is' : 'another playlist opened: nothing is done to the video before it'}`), calls.length === count, calls.join());
    }
    await env.page('BROWSE');
    t(n('...on Home it is let go'), calls.includes('detach'), calls.join());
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
    env.release();
    await wait(30);
    t(n('Yellow opens the search: its second code and its repeats do not close it'), opened && !second && !held && env.sent.length === 0, JSON.stringify(env.sent));
    env.doc.getElementById('ytlr-player__player-container-player').getVideoData = () => ({ video_id: 'abc' });
    env.later(600);
    const closing = [env.key(405), env.key(170)];
    env.release();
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
    env.release();
    t(n('...on the video Yellow is YouTube\'s again'), env.key(405) && env.sent.length === 1);
  }

  {
    // With a second action for a held Yellow, one press is told only as it is let go.
    const env = await boot({ shortcut_hold_yellow: 'sleep_timer' });
    await env.page('SEARCH');
    env.later(600);
    env.key(405);
    await wait(30);
    t(n('Yellow with a second action, over the video: it waits for the release'), env.shown() && env.sent.length === 0, JSON.stringify(env.sent));
    const passed = trustedKey(env.win, 405, env.video, 'keyup');
    await wait(30);
    t(n('...and one press goes back to the video as well'), passed.defaultPrevented && JSON.stringify(env.sent) === '[{"signalAction":{"signal":"HISTORY_BACK"}}]', JSON.stringify(env.sent));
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
    for (let i = 0; i < 100 && env.shown(); i++) await wait(30);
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
