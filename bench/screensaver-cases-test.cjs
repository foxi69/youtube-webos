/**
 * screensaver-fix.js beyond the frozen-picture nudge (bench/screensaver-test):
 * the screensaver request it registers with the TV's power service, the
 * full-screen size it keeps on the watch page's <video>, and the Shorts
 * keep-alive. Until this test nothing answered a screensaver the TV was about
 * to start (isVideoPlaying), and nothing resized the player (isPlayerHidden).
 *
 *   node bench/screensaver-cases-test.cjs <bundle> [legacy|modern]
 *
 * PalmServiceBridge (the webOS service bridge) is a stand-in that records
 * each luna call; the test answers the subscription as the TV would, with a
 * timestamp for each screensaver it is about to start, and reads the ack the
 * bundle sends back (ack: false holds the screensaver off). The 30 s Shorts
 * keep-alive runs every 0.3 s here.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait, stepTime, until } = require('./harness.cjs');

// `modern`: the bundle, in a Chrome 87 environment
// with a webOS 23 user agent, instead of a Chrome 38 one.
const { modern } = flavorFromArgs();
const code = readBundle();

const TVPOWER = 'luna://com.webos.service.tvpower/power/';
const RED = 403;
const YELLOW = 405;
const YELLOW_ALT = 170;

const { t, run } = createReporter();
stepTime();

/**
 * The bundle on the browse page, the player mounted. `bridge: false` leaves
 * PalmServiceBridge out, as on a firmware without it. `tv`: a Set of names,
 * the clients the TV knows from the app's starts so far; it answers a
 * registration itself, and refuses a name it knows. `clock`: the page's
 * Date.now is clock.now, set by the test (held, it does not move on its own).
 */
function boot(opts = {}) {
  const { win, doc, errors, evaluate } = bootPage({
    code,
    inner: '\n    <div id="ytlr-player__player-container"><div id="ytlr-player__player-container-player"></div></div>\n    ',
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      enableDeArrow: false, thumbnailQuality: 'off', enableAutoLogin: false,
      checkForUpdates: false, showWhatsNew: false
    }, opts.config),
    fetch: 'pending',
    evaluate: false
  });

  // Every luna call the page makes: its uri, its params, whether it was cancelled.
  const calls = [];
  if (opts.bridge !== false) {
    win.PalmServiceBridge = function PalmServiceBridge() {
      const call = { bridge: this, uri: null, params: null, cancelled: false };
      this.call = (uri, payload) => {
        call.uri = uri;
        call.params = JSON.parse(payload);
        calls.push(call);
        if (!opts.tv || uri !== TVPOWER + 'registerScreenSaverRequest') return;
        call.taken = !opts.tv.has(call.params.clientName);
        opts.tv.add(call.params.clientName);
        setTimeout(() => call.answer(call.taken ? { returnValue: true, subscribed: true } : { returnValue: false }), 5);
      };
      this.cancel = () => { call.cancelled = true; };
      call.answer = (res) => this.onservicecallback(JSON.stringify(res));
    };
  }
  // The Shorts keep-alive's 30 s, as 0.3 s.
  const realInterval = win.setInterval;
  win.setInterval = function (fn, ms, ...rest) { return realInterval.call(win, fn, ms === 30000 ? 300 : ms, ...rest); };

  const player = doc.getElementById('ytlr-player__player-container-player');
  const state = { playerState: 1 };
  player.getPlayerState = () => state.playerState;
  // The synthetic key presses the page receives.
  const keys = [];
  doc.addEventListener('keydown', (e) => { if (e.__foxtendedSynthetic) keys.push(e.keyCode); }, true);

  if (opts.clock) {
    opts.clock.now = win.Date.now();
    win.Date.now = () => opts.clock.now;
  }
  evaluate();

  const env = {
    win, doc, errors, calls, state, keys, player,
    // A <video> in the player whose play state the test sets.
    addVideo(parent = player) {
      const v = doc.createElement('video');
      const vs = { paused: false, ended: false };
      Object.defineProperty(v, 'paused', { configurable: true, get: () => vs.paused });
      Object.defineProperty(v, 'ended', { configurable: true, get: () => vs.ended });
      v.vs = vs;
      parent.appendChild(v);
      return v;
    },
    async page(type) { doc.body.className = 'WEB_PAGE_TYPE_' + type; await wait(30); },
    register: () => calls.find((c) => c.uri === TVPOWER + 'registerScreenSaverRequest'),
    responses: () => calls.filter((c) => c.uri === TVPOWER + 'responseScreenSaverRequest'),
    // The TV about to start a screensaver: the ack the page answers it with
    // (undefined when it does not answer).
    screensaver(stamp) {
      const before = env.responses().length;
      env.register().answer({ returnValue: true, timestamp: stamp });
      const res = env.responses().slice(before);
      if (res.length !== 1) return res.length ? 'answered ' + res.length + ' times' : undefined;
      const p = res[0].params;
      return p.timestamp === stamp && p.clientName === env.register().params.clientName ? p.ack : 'wrong answer ' + JSON.stringify(p);
    },
    // YouTube writing the player's size and place, as it does when it shrinks it.
    async writeStyle(v, css) { Object.assign(v.style, css); await wait(60); },
    size: (v) => [v.style.width, v.style.height, v.style.left, v.style.top].join(' ')
  };
  return env;
}

const FULL = '1024px 768px 0px 0px'; // jsdom's window: 1024 x 768
const SMALL = { width: '640px', height: '360px', left: '100px', top: '50px' };

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  // ---- The screensaver request ----
  {
    const env = boot();
    await wait(50);
    const reg = env.register();
    t(n('at start the page registers with the TV\'s power service for its screensavers'), !!reg &&
      reg.params.subscribe === true && /^foxtended\.[\da-z]+$/.test(reg.params.clientName), JSON.stringify(reg && reg.params));
    reg.answer({ returnValue: true, subscribed: true });
    t(n('the first answer only confirms the subscription: nothing sent back'), env.responses().length === 0);

    const video = env.addVideo();
    t(n('browse page, a preview playing: the screensaver is allowed'), env.screensaver('s1') === true);
    await env.page('WATCH');
    const ack = env.screensaver('s2');
    t(n('watch page, the video playing: the screensaver is held off (ack false)'), ack === false, String(ack));
    video.vs.paused = true;
    t(n('watch page, the video paused: allowed'), env.screensaver('s3') === true);
    video.vs.paused = false;
    // At its end, with paused left false: ended alone counts.
    video.vs.ended = true;
    t(n('watch page, the video ended: allowed'), env.screensaver('s4') === true);
    video.vs.ended = false;
    t(n('watch page, playing again: held off again'), env.screensaver('s5') === false);
    await env.page('SHORTS');
    t(n('Shorts, playing: held off'), env.screensaver('s6') === false);
    video.vs.paused = true;
    t(n('Shorts, paused: allowed'), env.screensaver('s7') === true);
    video.vs.paused = false;
    await env.page('WATCH');
    video.remove();
    t(n('watch page with no video: allowed'), env.screensaver('s8') === true);
    t(n('the subscription is kept: every screensaver got its one answer'),
      env.responses().length === 8 && !reg.cancelled, env.responses().length);
    t(n('...each a single call, not a subscription'), env.responses().every((c) => !c.params.subscribe));

    env.win.dispatchEvent(new env.win.Event('beforeunload'));
    t(n('the page unloading cancels the subscription'), reg.cancelled === true);
    t(n('screensaver request: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }
  {
    // The Black screen (Red) is wanted black: LG's moving pictures stay away
    // from it also with the video paused (the sleep timer), over or on Home.
    const env = boot();
    let hidden = false;
    Object.defineProperty(env.doc, 'hidden', { configurable: true, get: () => hidden });
    const red = async () => {
      for (const type of ['keydown', 'keyup']) trustedKey(env.win, RED, env.doc.body, type);
      await wait(150); // past the shortcut's debounce
    };
    await wait(50);
    const video = env.addVideo();
    await env.page('WATCH');
    video.vs.paused = true;
    t(n('black screen: precondition: a paused video lets the screensaver in'), env.screensaver('b1') === true);
    await red();
    t(n('black screen on, the video paused: held off'), env.screensaver('b2') === false);
    video.remove();
    await env.page('BROWSE');
    t(n('black screen on, no video: held off'), env.screensaver('b3') === false);
    await red();
    t(n('black screen off again: allowed'), env.screensaver('b4') === true);
    await red();
    t(n('black screen on again: precondition: held off'), env.screensaver('b5') === false);
    hidden = true;
    env.doc.dispatchEvent(new env.win.Event('visibilitychange'));
    t(n('the app left with the black screen on: allowed'), env.screensaver('b6') === true);
    t(n('black screen: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }
  {
    // YouTube starts a live stream or a premiere by itself, and a screensaver
    // stays until a key: from 2 minutes before the planned start to 10 minutes
    // after it none comes over the page that waits for it.
    const clock = {};
    const env = boot({ clock });
    const ID = 'livestream1';
    const OTHER = 'othervideo1';
    const MIN = 60000;
    // An answer as YouTube reads it: to the player's question for the video
    // (`details`: with the video's own data), or to its heartbeat, which has none.
    const answer = ({ status = 'LIVE_STREAM_OFFLINE', at, details, live = {} }) => env.win.JSON.parse(JSON.stringify({
      responseContext: { visitorData: 'v'.repeat(500) },
      playabilityStatus: {
        status,
        liveStreamability: live && {
          liveStreamabilityRenderer: Object.assign({
            broadcastId: '1',
            pollDelayMs: '15000',
            offlineSlate: status === 'OK' ? undefined : {
              liveStreamOfflineSlateRenderer: {
                scheduledStartTime: at && String(at / 1000),
                mainText: { simpleText: 'Live soon' },
                canShowCountdown: true
              }
            }
          }, live)
        }
      },
      videoDetails: details && { videoId: details, title: 'A live stream', isUpcoming: status !== 'OK' }
    }));
    const open = async (id, type = 'WATCH') => {
      env.win.location.hash = id ? '#/watch?v=' + id : '#/browse?c=FEtopics';
      await env.page(type);
    };
    // Whether the TV starts its screensaver, asked `ms` after `at`.
    let stamp = 0;
    const comes = (at, ms) => { clock.now = at + ms; return env.screensaver('l' + ++stamp); };
    const seen = (at, list) => list.map((ms) => comes(at, ms)).join();

    await wait(50);
    // On the TV the player has its <video> while it waits, with nothing in it.
    env.addVideo().vs.paused = true;
    await open(ID);
    // In whole seconds, as YouTube gives it.
    const start = Math.ceil(clock.now / 1000) * 1000 + 30 * MIN;
    t(n('live soon: precondition: with no start known the screensaver comes'), comes(start, 0) === true);
    answer({ at: start, details: ID });
    let got = seen(start, [-2 * MIN - 1, -2 * MIN, 0, 10 * MIN, 10 * MIN + 1]);
    t(n('live soon: held off from 2 minutes before the start to 10 minutes after it'), got === 'true,false,false,false,true', got);
    await open(OTHER);
    t(n('live soon: ...not on the page of another video'), comes(start, 0) === true);
    await open(null, 'BROWSE');
    t(n('live soon: ...nor on Home'), comes(start, 0) === true);
    await open(ID);
    t(n('live soon: back on its page: held off again'), comes(start, 0) === false);

    // The heartbeat brings a start that was put off, or moved forward.
    const later = start + 30 * MIN;
    answer({ at: later, live: { videoId: ID } });
    got = seen(later, [-30 * MIN, -MIN, MIN]);
    t(n('live soon: put off by half an hour: held off around the new time only'), got === 'true,false,false', got);
    answer({ at: start, live: { videoId: ID } });
    got = seen(start, [0, 30 * MIN]);
    t(n('live soon: moved forward again: around that one only'), got === 'false,true', got);
    answer({ live: { videoId: ID } });
    t(n('live soon: an answer with no time leaves the one known'), comes(start, 0) === false);
    answer({ live: null });
    t(n('live soon: ...and one with the status alone'), comes(start, 0) === false);
    answer({ status: 'OK', live: null, details: OTHER });
    t(n('live soon: ...and that of another video, a preview\'s'), comes(start, 0) === false);
    answer({ at: later, live: {} });
    got = seen(later, [-30 * MIN, 0]);
    t(n('live soon: a heartbeat that names no video is that of the one open'), got === 'true,false', got);

    // Started: it plays, and paused by the viewer it is a paused video.
    answer({ status: 'OK', live: { videoId: ID } });
    t(n('live soon: started, and paused: the screensaver comes'), comes(later, MIN) === true);
    answer({ at: later, details: ID });
    t(n('live soon: control: opened again before it starts: held off'), comes(later, MIN) === false);
    answer({ status: 'UNPLAYABLE', live: null });
    t(n('live soon: called off: the screensaver comes'), comes(later, MIN) === true);
    t(n('live soon: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }
  // The search opened over a playing video (Search over the video): the video
  // plays on behind it, so both guards go on. With the option off the search
  // is a page like any other.
  for (const over of [true, false]) {
    const m = (s) => n(`search ${over ? 'over the video' : 'with the option off'}: ${s}`);
    const env = boot({ config: { searchOverVideo: over } });
    env.win.localStorage.setItem('yt.leanback.default::inline-playback-enabled', '{"data":true,"creation":1}');
    env.player.getVideoData = () => ({ video_id: 'abcdefghijk' });
    await wait(50);
    const video = env.addVideo();
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => 10 });
    video.play = () => env.win.Promise.resolve();
    video.pause = () => { };
    await env.page('WATCH');
    t(m('precondition: held off on the watch page'), env.screensaver('q1') === false);
    await env.page('SEARCH');
    t(m('precondition: the search lies over the video or not'),
      env.doc.documentElement.classList.contains('foxtended-search-over-video') === over);
    const ack = env.screensaver('q2');
    t(m(over ? 'the screensaver is held off' : 'the screensaver is allowed'), ack === !over, String(ack));
    await env.writeStyle(video, SMALL);
    t(m(over ? 'the video is kept full screen' : 'the video\'s size is left alone'),
      env.size(video) === (over ? FULL : '640px 360px 100px 50px'), env.size(video));
    await env.page('BROWSE');
    t(m('left for Home: allowed'), env.screensaver('q3') === true);
    await env.writeStyle(video, SMALL);
    t(m('left for Home: the size is left alone'), env.size(video) === '640px 360px 100px 50px', env.size(video));
    t(m('no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }
  {
    // The TV ends the app (for its memory, say): no beforeunload, so the
    // client stays registered. The next start is another client for the TV,
    // and its answers carry its own name.
    const tv = new Set();
    for (const start of ['first', 'next']) {
      const env = boot({ tv });
      await wait(50);
      env.addVideo();
      await env.page('WATCH');
      const { params, taken } = env.register();
      t(n(`${start} start: the TV takes the registration`), taken === true, JSON.stringify(params));
      // It asks only the clients it took.
      t(n(`${start} start: ...and the screensaver is held off a playing video`), taken && env.screensaver('n1') === false);
    }
    t(n('two starts, two clients'), tv.size === 2, Array.from(tv).join());
  }
  {
    // The TV refuses the subscription: the call is over, nothing is left to cancel.
    const env = boot();
    await wait(50);
    const reg = env.register();
    reg.answer({ returnValue: false, errorText: 'denied' });
    env.win.dispatchEvent(new env.win.Event('beforeunload'));
    t(n('a refused subscription is not held: nothing cancelled at unload'), reg.cancelled === false);
    env.win.close();
  }
  {
    const env = boot();
    await wait(50);
    env.addVideo();
    await env.page('WATCH');
    env.register().answer({ returnValue: false, errorText: 'Unknown method', timestamp: 'x' });
    t(n('the TV refusing the request: nothing is sent back'), env.responses().length === 0);
    t(n('refused: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }
  {
    const env = boot({ bridge: false });
    await wait(50);
    const video = env.addVideo();
    await env.page('WATCH');
    await env.writeStyle(video, SMALL);
    t(n('no service bridge: no luna call, and the rest still works'), env.calls.length === 0 &&
      env.size(video) === FULL, env.size(video));
    t(n('no service bridge: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }

  // ---- The watch page's player kept full screen ----
  {
    const env = boot();
    await wait(50);
    const video = env.addVideo();
    await env.writeStyle(video, SMALL);
    t(n('browse page: a preview\'s size is left alone'), env.size(video) === '640px 360px 100px 50px', env.size(video));
    await env.page('WATCH');
    await env.writeStyle(video, { width: '480px', height: '270px' });
    t(n('watch page: the player YouTube shrinks is put back full screen'), env.size(video) === FULL, env.size(video));
    await env.writeStyle(video, { display: 'none', width: '640px', left: '100px' });
    t(n('a hidden player (display: none) is left alone'), env.size(video) === '640px 768px 100px 0px', env.size(video));
    await env.writeStyle(video, { display: '', top: '-1080px', width: '320px' });
    t(n('a player moved off the screen (negative top) is left alone'), env.size(video) === '320px 768px 100px -1080px',
      env.size(video));
    await env.writeStyle(video, { top: '20px' });
    t(n('shown again: full screen again'), env.size(video) === FULL, env.size(video));

    // A video-to-video navigation with a new <video>.
    video.remove();
    const next = env.addVideo();
    env.win.dispatchEvent(new env.win.HashChangeEvent('hashchange'));
    await wait(30);
    await env.writeStyle(next, SMALL);
    t(n('a new <video> on the next watch page is kept full screen too'), env.size(next) === FULL, env.size(next));

    await env.page('BROWSE');
    await env.writeStyle(next, SMALL);
    t(n('back on the browse page: left alone again'), env.size(next) === '640px 360px 100px 50px', env.size(next));

    // The watch page opening before its <video> is mounted.
    next.remove();
    await env.page('WATCH');
    const late = env.addVideo();
    await wait(30);
    await env.writeStyle(late, SMALL);
    t(n('a <video> mounted after the watch page opened: kept full screen'), env.size(late) === FULL, env.size(late));
    t(n('player size: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }

  // ---- The Shorts keep-alive ----
  {
    const env = boot();
    await wait(50);
    env.addVideo();
    await wait(700);
    t(n('browse page: no keep-alive keys'), env.keys.length === 0, env.keys.join(','));
    await env.page('SHORTS');
    // The pair: Yellow, then its second keycode 250 ms later.
    const pairEnd = Date.now() + 3000;
    while (env.keys.length < 2 && Date.now() < pairEnd) await wait(20);
    const k = env.keys.slice();
    t(n('Shorts playing: the keep-alive sends Yellow, then its second keycode'),
      k.length >= 2 && k[0] === YELLOW && k[1] === YELLOW_ALT, k.join(','));
    env.state.playerState = 2;
    await wait(300); // a Yellow already sent has its second keycode to come
    env.keys.length = 0;
    await wait(700);
    t(n('Shorts paused: no keys'), env.keys.length === 0, env.keys.join(','));
    env.state.playerState = 1;
    await wait(700);
    t(n('playing again: keys again'), env.keys.indexOf(YELLOW) !== -1, env.keys.join(','));
    await env.page('WATCH');
    await wait(300);
    env.keys.length = 0;
    await wait(700);
    t(n('watch page: the keep-alive stops'), env.keys.length === 0, env.keys.join(','));
    t(n('keep-alive: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }

  // ---- YouTube's echo of the keep-alive's Yellow is no press ----
  {
    // YouTube TV sends each Yellow the mod dispatches back a moment later,
    // unflagged, as keycode 170 (measured on webOS 25: 1-24 ms later). Here
    // the echo has no isTrusted, as on Chrome 38, so only the mod's own
    // record of what it sent can tell it from a press.
    // The clock held: however late the timers run, the key comes inside the echo window.
    const clock = {};
    const env = boot({ config: { shortcut_key_yellow: 'config_menu' }, clock });
    const echoes = [];
    env.doc.addEventListener('keydown', (e) => {
      if (!e.__foxtendedSynthetic) return;
      setTimeout(() => {
        echoes.push(e.keyCode);
        trustedKey(env.win, YELLOW_ALT, env.doc.body, 'keydown', { isTrusted: undefined });
        trustedKey(env.win, YELLOW_ALT, env.doc.body, 'keyup', { isTrusted: undefined });
      }, 5);
    }, true);
    const panelOpen = () => {
      const c = env.doc.querySelector('.foxtended-ui-container');
      return !!c && env.win.getComputedStyle(c).display !== 'none';
    };
    await wait(50);
    env.addVideo();
    await env.page('SHORTS');
    const echoed = await until(() => echoes.length >= 2, 3000);
    await wait(50);
    t(n('echo: precondition: both keep-alive keys were echoed'), echoed && echoes[0] === YELLOW && echoes[1] === YELLOW_ALT,
      echoes.join(','));
    t(n('echo: the echoed Yellow does not run the Yellow binding'), !panelOpen());
    // Away from the keep-alive (paused: it sends nothing). Chrome 38: a press
    // has no isTrusted either; once the echo window is over it is a press again.
    env.state.playerState = 2;
    await wait(400);
    clock.now += 1000;
    trustedKey(env.win, YELLOW, env.doc.body, 'keydown', { isTrusted: undefined });
    trustedKey(env.win, YELLOW, env.doc.body, 'keyup', { isTrusted: undefined });
    t(n('echo: with no isTrusted, after the window, a Yellow runs its binding'), await until(panelOpen, 1000));
    // Closed again as the other panel tests do, past its guard against a
    // close right after it opened (600 ms of real time).
    await wait(700);
    clock.now += 1000;
    env.win.foxtended_showOptionsPanel(false);
    t(n('echo: precondition: the panel is closed again'), await until(() => !panelOpen(), 1000));
    clock.now += 1000;
    trustedKey(env.win, YELLOW, env.doc.body, 'keydown');
    trustedKey(env.win, YELLOW, env.doc.body, 'keyup');
    t(n('echo: control: a real Yellow press runs it'), await until(panelOpen, 1000));
    t(n('echo: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }

  // ---- A real Yellow just after the keep-alive's is a press ----
  {
    // A Chrome with isTrusted marks the remote's press trusted: one that
    // comes inside the echo's window still runs its binding.
    // The clock held: however late the timers run, the key comes inside the echo window.
    const env = boot({ config: { shortcut_key_yellow: 'config_menu' }, clock: {} });
    let pressed = false;
    env.doc.addEventListener('keydown', (e) => {
      if (!e.__foxtendedSynthetic || pressed) return;
      pressed = e.keyCode;
      setTimeout(() => {
        trustedKey(env.win, YELLOW, env.doc.body, 'keydown');
        trustedKey(env.win, YELLOW, env.doc.body, 'keyup');
      }, 5);
    }, true);
    await wait(50);
    env.addVideo();
    await env.page('SHORTS');
    t(n('echo window: precondition: the keep-alive sent Yellow'), await until(() => pressed === YELLOW, 3000), String(pressed));
    t(n('echo window: a trusted Yellow inside it runs the Yellow binding'), await until(() => {
      const c = env.doc.querySelector('.foxtended-ui-container');
      return !!c && env.win.getComputedStyle(c).display !== 'none';
    }, 1000));
    env.win.close();
  }
});
