/**
 * The actions that open a page: Subscriptions, History and Watch later, with
 * the way back to the video they were opened over (src/open-page.js), and the
 * video left last (src/continue-video.js).
 *
 *   node bench/open-page-test.cjs <bundle> [legacy|modern]
 *
 * The TV app is a stand-in that does what YouTube does: a page opened over a
 * video leaves it loaded, paused where it was; any other way to leave a video
 * unloads it before the address changes. Back on a page with the left menu goes
 * to the menu and from there to Home (held, no farther than the menu), on any
 * other page a page back, and with a menu on top it closes that.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, setting, settingsOpen, wait, stepTime, until } = require('./harness.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();
const code = readBundle();

const KEY = { SUBSCRIPTIONS: 49, HISTORY: 50, LATER: 51, CONTINUE: 52, QUEUE: 53, BLUE: 406, RED: 403, BACK: 461, ESCAPE: 27 };
const STORE = 'foxtended-last-videos';
const IDENTITY = 'yt.leanback.default::last-identity-used';
const account = (id) => ({ [IDENTITY]: JSON.stringify({ data: { identityType: 'SIGNED_IN', obfuscatedGaiaId: id } }) });
const GUEST = { [IDENTITY]: JSON.stringify({ data: { identityType: 'UNAUTHENTICATED_IDENTITY_TYPE_GUEST' } }) };
const SUBSCRIPTIONS = '#/browse?c=FEsubscriptions';
const A = 'videoAAAAAA', B = 'videoBBBBBB', C = 'videoCCCCCC';

const { t, run } = createReporter();
stepTime();

/**
 * The bundle on YouTube's Home, with `storage` in localStorage. `refuse(call, key)`:
 * whether localStorage throws at this call. `noCommands`: YouTube's command
 * resolver never comes.
 */
async function boot({ storage = {}, config = {}, refuse = null, noCommands = false } = {}) {
  // What the TV app has open: its history, and its player with the video's place.
  const tv = { history: ['#/'], id: null, at: 0, length: 600, paused: true, live: false, places: {} };
  const sent = [];
  const stored = [];
  let win = null, doc = null, video = null, disk = null;
  const fire = (type) => video.dispatchEvent(new win.Event(type));
  const isWatch = (hash) => /^#\/watch/.test(hash);

  const show = (type) => {
    const hash = tv.history[tv.history.length - 1];
    win.location.hash = hash;
    doc.body.className = 'WEB_PAGE_TYPE_' + (type || (isWatch(hash) ? 'WATCH' : /^#\/search/.test(hash) ? 'SEARCH' : 'BROWSE'));
    doc.querySelector(isWatch(hash) || type ? 'ytlr-watch-default' : 'ytlr-surface-page').focus();
  };
  const unload = () => {
    if (tv.id) tv.places[tv.id] = tv.at;
    tv.at = 0;
    tv.paused = true;
    fire('emptied');
    // The place it lost is a change of time too.
    fire('timeupdate');
  };
  const play = () => { tv.paused = false; fire('play'); fire('playing'); };
  const load = (id, at) => {
    unload();
    Object.assign(tv, { id, live: /LIVE/.test(id), length: /LIVE/.test(id) ? Infinity : 600 });
    win.setTimeout(() => { tv.at = at; fire('loadedmetadata'); play(); }, 60);
  };
  const back = () => {
    const from = tv.history.pop();
    if (!tv.history.length) tv.history.push('#/');
    const to = tv.history[tv.history.length - 1];
    const id = (/v=([\w-]+)/.exec(to) || [])[1];
    if (id && id === tv.id) { show(); play(); return; }
    if (isWatch(from)) unload();
    show();
    if (id) load(id, tv.places[id] || 0);
  };
  const resolveCommand = (cmd) => {
    sent.push(cmd);
    if (cmd.browseEndpoint) {
      const { browseId, params } = cmd.browseEndpoint;
      tv.history.push('#/browse?c=' + browseId + (params ? '&params=' + encodeURIComponent(params) : ''));
      show();
      if (!tv.paused) { tv.paused = true; fire('pause'); }
    } else if (cmd.watchEndpoint) {
      const { videoId, playlistId, startTimeSeconds } = cmd.watchEndpoint;
      if (isWatch(tv.history[tv.history.length - 1])) tv.history.pop();
      tv.history.push(`#/watch?v=${videoId}${playlistId ? '&list=' + playlistId : ''}`);
      load(videoId, startTimeSeconds || 0);
      show();
    } else if (cmd.signalAction && cmd.signalAction.signal === 'HISTORY_BACK') back();
    return true;
  };

  const page = bootPage({
    code,
    html: `<!doctype html><html><head></head><body class="WEB_PAGE_TYPE_BROWSE"><ytlr-app>
      <div id="ytlr-player__player-container-player"><video></video></div>
      <ytlr-surface-page tabindex="-1"></ytlr-surface-page><ytlr-guide-response tabindex="-1"></ytlr-guide-response>
      <ytlr-watch-default tabindex="-1"></ytlr-watch-default><ytlr-search-results tabindex="-1"></ytlr-search-results>
      <yt-unified-overlay-stage tabindex="-1"></yt-unified-overlay-stage></ytlr-app></body></html>`,
    url: 'https://www.youtube.com/tv#/',
    ignoreNavigation: true,
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableDeArrow: false,
      thumbnailQuality: 'off', enableAutoLogin: false, checkForUpdates: false, showWhatsNew: false,
      shortcut_key_1: 'open_subscriptions', shortcut_key_2: 'open_history', shortcut_key_3: 'open_watch_later',
      shortcut_key_4: 'continue_video', shortcut_key_blue: 'continue_video', shortcut_key_5: 'queue_list'
    }, config),
    storage,
    fetch: 'pending',
    setup: (w) => {
      win = w;
      doc = w.document;
      if (!noCommands) w._yttv = { resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand } }) };
      doc.getElementById('ytlr-player__player-container-player').getVideoData = () => ({ video_id: tv.id, isLive: tv.live });
      video = doc.querySelector('video');
      Object.defineProperties(video, {
        currentTime: { configurable: true, get: () => tv.at, set: (at) => { tv.at = at; } },
        duration: { configurable: true, get: () => tv.length },
        paused: { configurable: true, get: () => tv.paused },
        ended: { configurable: true, get: () => tv.at >= tv.length },
        play: { configurable: true, value: () => { tv.paused = false; return w.Promise ? w.Promise.resolve() : undefined; } },
        pause: { configurable: true, value: () => { tv.paused = true; } }
      });
      disk = w.localStorage;
      const before = (call, key, value) => {
        if (call === 'setItem' && key === STORE) stored.push(value);
        if (refuse && refuse(call, key)) throw new Error('refused');
      };
      const proxy = new Proxy(disk, {
        get(target, prop) {
          const value = Reflect.get(target, prop);
          if (typeof value !== 'function') return value;
          return (...args) => { before(prop, args[0], args[1]); return value.apply(target, args); };
        },
        set(target, prop, value) { before('setItem', prop, value); target.setItem(prop, String(value)); return true; }
      });
      Object.defineProperty(w, 'localStorage', { configurable: true, get: () => proxy });
    }
  });
  doc.querySelector('ytlr-surface-page').focus();

  // YouTube's own keys, on window behind the app's.
  const keys = [];
  for (const type of ['keydown', 'keyup']) {
    win.addEventListener(type, (e) => {
      if (!e.isTrusted) return;
      keys.push(`${type} ${e.keyCode}`);
      if (type !== 'keydown' || e.keyCode !== KEY.BACK) return;
      const at = doc.activeElement.tagName.toLowerCase();
      if (at === 'yt-unified-overlay-stage') show();
      else if (at === 'ytlr-guide-response') { if (!e.repeat) { tv.history = ['#/']; show(); } }
      else if (/c=(?:FEsubscriptions|FElibrary)$/.test(win.location.hash)) doc.querySelector('ytlr-guide-response').focus();
      else back();
    }, true);
  }
  // The settings do not close in the half second after they were made.
  win.foxtended_showOptionsPanel(true);
  await wait(600);
  win.foxtended_showOptionsPanel(false);

  const notices = () => doc.querySelector('.foxtended-notification-container');
  const env = Object.assign(page, {
    tv, sent, stored, keys, video,
    address: () => win.location.hash,
    toast: () => (notices() || {}).textContent || '',
    // One press; `repeats`: how often the held key comes again. What YouTube got of it is in `keys`.
    press: async (keyCode, repeats = 0) => {
      sent.length = 0;
      keys.length = 0;
      while (notices() && notices().firstChild) notices().removeChild(notices().firstChild);
      trustedKey(win, keyCode, doc.activeElement);
      for (let i = 0; i < repeats; i++) {
        await wait(i ? 120 : 450);
        trustedKey(win, keyCode, doc.activeElement, 'keydown', { repeat: true });
      }
      await wait(30);
      trustedKey(win, keyCode, doc.activeElement, 'keyup');
      await wait(170);
    },
    // The viewer opens a video, or a page, with OK or the left menu.
    watch: async (videoId, more = {}) => { resolveCommand({ watchEndpoint: Object.assign({ videoId }, more) }); await wait(150); },
    open: async (browseId) => { resolveCommand({ browseEndpoint: { browseId } }); await wait(50); },
    home: async () => { if (isWatch(tv.history[tv.history.length - 1])) unload(); tv.history = ['#/']; show(); await wait(50); },
    short: async () => { unload(); tv.id = 'shortSSSSSS'; tv.history.push('#/'); show('SHORTS'); play(); tv.at = 7; fire('timeupdate'); await wait(50); },
    // It plays on to `at`; the last second as the browser tells it, four times a second.
    playTo: async (at) => { for (let left = 3; left >= 0; left--) { tv.at = Math.max(0.01, at - left / 4); fire('timeupdate'); await wait(10); } if (at >= tv.length) { tv.paused = true; fire('ended'); await wait(10); } },
    hide: async (hidden) => { Object.defineProperty(doc, 'hidden', { configurable: true, get: () => hidden }); doc.dispatchEvent(new win.Event('visibilitychange')); await wait(10); },
    record: () => disk.getItem(STORE),
    // The videos in it, as they are written.
    kept: () => JSON.stringify((JSON.parse(disk.getItem(STORE)) || {}).videos)
  });
  return env;
}

const browse = (page) => JSON.stringify([{ browseEndpoint: page }]);
const PAGES = {
  SUBSCRIPTIONS: { browseId: 'FEsubscriptions' }, HISTORY: { browseId: 'FEhistory' }, LATER: { browseId: 'FEmy_youtube', params: 'cAc%3D' }
};
const BACK = JSON.stringify([{ signalAction: { signal: 'HISTORY_BACK' } }]);
// `undefined` told apart from a value that is not there: YouTube gets the object itself.
const said = (env) => JSON.stringify(env.sent, (key, value) => (value === undefined ? 'undefined' : value));

run(async () => {
  const n = (s) => `${modern ? 'modern' : 'legacy'}: ${s}`;

  // ---- Subscriptions, History, Watch later ----
  for (const [key, address, name] of [
    ['SUBSCRIPTIONS', SUBSCRIPTIONS, 'Open Subscriptions'], ['HISTORY', '#/browse?c=FEhistory', 'Open History'],
    ['LATER', '#/browse?c=FEmy_youtube&params=cAc%253D', 'Open Watch later']
  ]) {
    const env = await boot({ storage: account('1') });
    await env.press(KEY[key]);
    t(n(`${name}: the page is asked for, once`), said(env) === browse(PAGES[key]) && env.address() === address, `${said(env)} ${env.address()}`);
    t(n('...and the key is not YouTube\'s'), env.keys.join() === `keyup ${KEY[key]}`, env.keys.join());
    t(n('...it has this name in the settings'), setting(env.win, 'shortcut_key_' + (KEY[key] - 48)).value === name, setting(env.win, 'shortcut_key_' + (KEY[key] - 48)).value);
    await env.press(KEY.BACK);
    t(n('...opened from Home, Back stays YouTube\'s own'), said(env) === '[]' && env.keys.join() === `keydown ${KEY.BACK},keyup ${KEY.BACK}`, `${said(env)} ${env.keys.join()}`);

    // Over a video: YouTube's own Back would go to the left menu, and on to Home.
    await env.home();
    await env.watch(A);
    await env.playTo(125.7);
    await env.press(KEY[key]);
    t(n('...over a video too'), said(env) === browse(PAGES[key]) && env.address() === address && env.tv.paused, `${said(env)} ${env.address()}`);
    await env.press(KEY.BACK, 3);
    t(n('...one Back, and the video plays on where it was'), said(env) === BACK && env.address() === '#/watch?v=' + A && env.tv.at === 125.7 && !env.tv.paused,
      `${said(env)} ${env.address()} ${env.tv.at}`);
    t(n('...nothing of a held Back goes on to YouTube, which would leave the video again'), env.keys.length === 0, env.keys.join());
    t(n('...no errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // YouTube refuses a guest's history: the library opens instead, as it has the button to sign in.
  {
    const env = await boot({ storage: GUEST });
    const got = [];
    for (const key of ['SUBSCRIPTIONS', 'HISTORY', 'LATER']) { await env.press(KEY[key]); got.push(said(env)); }
    t(n('a guest: the library in place of the history'), got.join(' ') === [browse(PAGES.SUBSCRIPTIONS), browse({ browseId: 'FElibrary' }), browse(PAGES.LATER)].join(' '), got.join(' '));
    await env.home();
    await env.watch(A);
    await env.press(KEY.HISTORY);
    await env.press(KEY.BACK);
    t(n('...Back leads from there to the video as well'), said(env) === BACK && env.address() === '#/watch?v=' + A, `${said(env)} ${env.address()}`);
  }

  // Which Back is the way to the video, and which is YouTube's own.
  {
    const env = await boot({ storage: account('1') });
    const over = async () => { await env.home(); await env.watch(A); await env.playTo(40); await env.press(KEY.SUBSCRIPTIONS); };
    const focus = (name) => env.doc.querySelector(name).focus();
    await over();
    focus('ytlr-guide-response');
    await env.press(KEY.BACK);
    t(n('from the left menu beside the page Back leads to the video'), said(env) === BACK && env.address() === '#/watch?v=' + A, `${said(env)} ${env.address()}`);

    await over();
    await env.press(KEY.ESCAPE);
    t(n('...and so does Escape on a keyboard'), said(env) === BACK && env.address() === '#/watch?v=' + A, `${said(env)} ${env.address()}`);

    await over();
    focus('yt-unified-overlay-stage');
    await env.press(KEY.BACK);
    t(n('with a menu of YouTube\'s on top Back closes the menu'), said(env) === '[]' && env.address() === SUBSCRIPTIONS, `${said(env)} ${env.address()}`);
    await env.press(KEY.BACK);
    t(n('...and the next one leads to the video'), said(env) === BACK && env.address() === '#/watch?v=' + A, `${said(env)} ${env.address()}`);

    await over();
    await env.open('UCchannelchannelchannel0');
    await env.press(KEY.BACK, 3);
    t(n('a channel opened from the page: Back is YouTube\'s, to the page, and held it goes no farther'), said(env) === '[]' && env.address() === SUBSCRIPTIONS, `${said(env)} ${env.address()}`);
    await env.press(KEY.BACK);
    t(n('...and from there it still leads to the video'), said(env) === BACK && env.address() === '#/watch?v=' + A, `${said(env)} ${env.address()}`);

    await over();
    await env.press(KEY.HISTORY);
    await env.press(KEY.BACK);
    t(n('one page opened from the other: Back to the first'), said(env) === BACK && env.address() === SUBSCRIPTIONS, `${said(env)} ${env.address()}`);
    await env.press(KEY.BACK);
    t(n('...and then to the video'), said(env) === BACK && env.address() === '#/watch?v=' + A, `${said(env)} ${env.address()}`);

    for (const [what, go] of [['Home', () => env.home()], ['another page of the left menu', () => env.open('FEtopics_gaming')], ['another video', () => env.watch(B)]]) {
      await over();
      await go();
      await env.open('FEsubscriptions');
      await env.press(KEY.BACK);
      t(n(`after ${what} the page no longer lies over the video: YouTube's own Back`), said(env) === '[]' && env.keys.join() === `keydown ${KEY.BACK},keyup ${KEY.BACK}`, `${said(env)} ${env.keys.join()}`);
    }

    await over();
    env.win._yttv.resolver.instance.resolveCommand({ playlistEditEndpoint: { foxtendedAction: { action: 'addToQueue', params: { videoId: B, title: 'Title' } } } });
    await env.press(KEY.QUEUE);
    const list = () => !!env.doc.querySelector('.foxtended-chapter-list');
    const listed = list();
    await env.press(KEY.BACK);
    t(n('with the queue on the screen Back closes that'), listed && !list() && said(env) === '[]' && env.address() === SUBSCRIPTIONS, `${listed} ${list()} ${said(env)} ${env.address()}`);

    env.win.foxtended_showOptionsPanel(true);
    const opened = settingsOpen(env.win);
    await env.press(KEY.BACK, 2);
    t(n('with the settings open Back closes them, held down too'), opened && !settingsOpen(env.win) && said(env) === '[]' && env.address() === SUBSCRIPTIONS,
      `${opened} ${settingsOpen(env.win)} ${said(env)} ${env.address()}`);
    await env.press(KEY.BACK);
    t(n('...and the next one leads to the video'), said(env) === BACK && env.address() === '#/watch?v=' + A, `${said(env)} ${env.address()}`);

    await env.home();
    await env.short();
    await env.press(KEY.SUBSCRIPTIONS);
    await env.press(KEY.BACK);
    t(n('over a Short Back leads to the Short'), said(env) === BACK && env.address() === '#/', `${said(env)} ${env.address()}`);
    t(n('...no errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // On YouTube's account picker no account is chosen yet: both kinds of action wait for one.
  {
    const env = await boot({ storage: account('1') });
    await env.watch(A);
    await env.playTo(40);
    await env.home();
    env.doc.body.className = 'WEB_PAGE_TYPE_ACCOUNT_SELECTOR';
    await wait(50);
    for (const key of ['SUBSCRIPTIONS', 'CONTINUE']) {
      await env.press(KEY[key]);
      t(n(`on the account picker (${key}): a message, no command`), env.toast() === 'Choose an account first' && said(env) === '[]', `${env.toast()} ${said(env)}`);
    }
    await env.home();
    await env.press(KEY.SUBSCRIPTIONS);
    t(n('...with one chosen the page opens (control)'), said(env) === browse(PAGES.SUBSCRIPTIONS), said(env));
  }

  // YouTube's commands cannot be reached.
  {
    const env = await boot({ noCommands: true });
    await env.press(KEY.SUBSCRIPTIONS);
    const told = await until(() => env.toast().includes('The page cannot be opened'), 61000);
    t(n('YouTube\'s commands not there: it says so'), !!told && env.address() === '#/', env.toast());
  }

  // ---- Continue the last video ----
  const continued = (id, seconds, playlistId) => {
    const watchEndpoint = { videoId: id };
    if (playlistId) watchEndpoint.playlistId = playlistId;
    if (seconds !== null) watchEndpoint.startTimeSeconds = seconds;
    return JSON.stringify([{ watchEndpoint }]);
  };
  const NONE = 'No video to continue';

  {
    const env = await boot({ storage: account('1') });
    await env.press(KEY.CONTINUE);
    t(n('nothing watched yet: a message, no command'), env.toast() === NONE && said(env) === '[]' && env.keys.join() === `keyup ${KEY.CONTINUE}`, `${env.toast()} ${said(env)} ${env.keys.join()}`);
    t(n('...it has this name in the settings'), setting(env.win, 'shortcut_key_4').value === 'Continue the last video', setting(env.win, 'shortcut_key_4').value);

    await env.watch(A);
    await env.playTo(125.7);
    t(n('nothing is stored while a video plays'), env.stored.length === 0, env.stored.join());
    await env.home();
    t(n('left, it is stored once with its place'), env.stored.length === 1 && env.kept() === `[{"id":"${A}","at":125}]`, env.stored.join());
    await env.open('FEtopics_gaming');
    await env.home();
    t(n('...and not again on the pages after it'), env.stored.length === 1, env.stored.join());
    await env.press(KEY.CONTINUE);
    t(n('the key opens it where it was left'), said(env) === continued(A, 125) && env.address() === '#/watch?v=' + A, `${said(env)} ${env.address()}`);

    // While one is open: the one before it.
    await env.press(KEY.CONTINUE);
    t(n('pressed on that video: none before it'), env.toast() === NONE && said(env) === '[]', `${env.toast()} ${said(env)}`);
    await env.playTo(200.2);
    await env.watch(B);
    await env.playTo(33.9);
    await env.press(KEY.CONTINUE);
    t(n('while a video is open, the one before it opens'), said(env) === continued(A, 200), said(env));
    await wait(100);
    await env.press(KEY.CONTINUE);
    t(n('...and pressed again it leads back'), said(env) === continued(B, 33), said(env));
    await env.watch(C);
    await env.playTo(5);
    await env.home();
    t(n('two are kept, the last one first'), env.kept() === `[{"id":"${C}","at":5},{"id":"${B}","at":33}]`, env.kept());
    t(n('...no errors'), env.errors.length === 0, env.errors.join(' | '));

    // The app starts again.
    const again = await boot({ storage: Object.assign(account('1'), { [STORE]: env.record() || '' }) });
    await again.press(KEY.CONTINUE);
    t(n('after a restart of the app: the last one'), said(again) === continued(C, 5), said(again));
    await again.press(KEY.CONTINUE);
    t(n('...and from it the one before'), said(again) === continued(B, 33), said(again));
  }

  // Closed, or sent to the background, with a video open.
  for (const [what, end] of [['in the background', (env) => env.hide(true)], ['closed', async (env) => { env.win.dispatchEvent(new env.win.Event('pagehide')); }]]) {
    const env = await boot({ storage: account('1') });
    await env.watch(A);
    await env.playTo(301);
    await end(env);
    t(n(`the app ${what}: the video open is stored`), env.stored.length === 1 && env.kept() === `[{"id":"${A}","at":301}]`, env.stored.join());
    await end(env);
    t(n('...once, while it stands still'), env.stored.length === 1, env.stored.join());
    await env.hide(false);
    await env.playTo(350);
    await env.home();
    t(n('...back on the screen it goes on from its new place'), env.kept() === `[{"id":"${A}","at":350}]`, env.kept());
  }

  // Refused once by the storage, in the background: asked again as the app closes, with the video still at its place.
  {
    let full = true;
    const env = await boot({ storage: account('1'), refuse: (call, key) => full && call === 'setItem' && key === STORE });
    await env.watch(A);
    await env.playTo(301);
    await env.hide(true);
    const before = env.kept();
    full = false;
    env.win.dispatchEvent(new env.win.Event('pagehide'));
    t(n('a place the storage refused is stored at the next chance'), before === undefined && env.kept() === `[{"id":"${A}","at":301}]`, `${before} ${env.kept()}`);
  }

  // Seen to its end.
  {
    const env = await boot({ storage: account('1') });
    await env.watch(A);
    await env.playTo(60);
    await env.watch(B);
    await env.playTo(600);
    await env.home();
    await env.press(KEY.CONTINUE);
    t(n('a video seen to its end is not continued: the one before it is'), said(env) === continued(A, 60), said(env));
    await env.playTo(591);
    await env.home();
    await env.press(KEY.CONTINUE);
    t(n('...nor one left in its last seconds, though it was kept before'), env.toast() === NONE && said(env) === '[]', `${env.toast()} ${said(env)}`);
    await env.watch(A);
    await env.playTo(589.5);
    await env.home();
    await env.press(KEY.CONTINUE);
    t(n('...left before them it is'), said(env) === continued(A, 589), said(env));
    env.tv.length = 20;
    await env.playTo(14);
    await env.home();
    await env.press(KEY.CONTINUE);
    t(n('...a short one until its last quarter'), said(env) === continued(A, 14), said(env));
    env.tv.length = 20;
    await env.playTo(16);
    await env.home();
    await env.press(KEY.CONTINUE);
    t(n('...not after that'), env.toast() === NONE && said(env) === '[]', `${env.toast()} ${said(env)}`);
  }

  // Playlists, live streams, Shorts, previews.
  {
    const env = await boot({ storage: account('1') });
    await env.watch(A, { playlistId: 'PLlist-01_x' });
    await env.playTo(80);
    await env.home();
    await env.press(KEY.CONTINUE);
    t(n('a playlist goes on with its video'), said(env) === continued(A, 80, 'PLlist-01_x'), said(env));
    await env.home();
    // A playlist's address can name no video: the player knows it.
    env.tv.history.push('#/watch?list=PLlist-02');
    env.tv.id = B;
    env.win.location.hash = '#/watch?list=PLlist-02';
    env.doc.body.className = 'WEB_PAGE_TYPE_WATCH';
    await env.playTo(42);
    await env.home();
    await env.press(KEY.CONTINUE);
    t(n('...also the one an address without a video began with'), said(env) === continued(B, 42, 'PLlist-02'), said(env));

    await env.watch('streamLIVE1');
    await env.playTo(9000);
    await env.home();
    await env.press(KEY.CONTINUE);
    t(n('a live stream opens live'), said(env) === continued('streamLIVE1', null), said(env));
    await env.home();

    const before = env.record();
    await env.short();
    await env.home();
    t(n('a Short is not kept'), before && env.record() === before, env.record());
    // A preview plays on Home in the same player.
    env.tv.id = C;
    await env.playTo(12);
    await env.open('FEtopics_gaming');
    t(n('...nor a preview'), before && env.record() === before, env.record());
    await env.watch(A);
    await env.playTo(77);
    await env.home();
    t(n('...the video after them is (control)'), (env.kept() || '').startsWith(`[{"id":"${A}","at":77},`), env.kept());

    // Back from a page whose preview is still in the player as the video's address is there again.
    await env.watch(A);
    await env.playTo(125.7);
    await env.open('UCchannelchannelchannel0');
    env.video.dispatchEvent(new env.win.Event('emptied'));
    env.tv.id = C;
    await env.playTo(12);
    env.win.location.hash = '#/watch?v=' + A;
    env.doc.body.className = 'WEB_PAGE_TYPE_WATCH';
    await wait(20);
    await env.playTo(13);
    await env.hide(true);
    t(n('...nor its place taken for the video\'s'), (env.kept() || '').startsWith(`[{"id":"${A}","at":125},`), env.kept());
    await env.hide(false);
    // Another player on the page (a sound of YouTube's own).
    await env.watch(A);
    await env.playTo(130);
    const other = env.doc.createElement('video');
    env.doc.querySelector('ytlr-app').appendChild(other);
    Object.defineProperty(other, 'currentTime', { value: 500 });
    other.dispatchEvent(new env.win.Event('timeupdate'));
    await env.home();
    t(n('...nor that of another player on the page'), (env.kept() || '').startsWith(`[{"id":"${A}","at":130},`), env.kept());
    t(n('...no errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // The search over the video: it plays on there, and is the one that is open.
  {
    const env = await boot({ storage: account('1'), config: { searchOverVideo: true, shortcut_key_red: 'open_subscriptions' } });
    const search = async () => {
      env.tv.history.push('#/search?q=x');
      env.win.location.hash = '#/search?q=x';
      env.doc.body.className = 'WEB_PAGE_TYPE_SEARCH';
      env.doc.querySelector('ytlr-search-results').focus();
      await wait(50);
      return env.doc.documentElement.classList.contains('foxtended-search-over-video');
    };
    await env.watch(A);
    await env.playTo(50);
    await env.watch(B);
    await env.playTo(100);
    const first = await search();
    await env.press(KEY.RED);
    const opened = `${said(env)} ${env.address()}`;
    await env.press(KEY.BACK);
    t(n('a page opened from the search over a video: Back is a page back too'), opened === `${browse(PAGES.SUBSCRIPTIONS)} ${SUBSCRIPTIONS}` && said(env) === BACK, `${opened} ${said(env)}`);
    await env.home();
    await env.watch(B);
    await env.playTo(100);
    t(n('...the search lay over the video, and does again (precondition)'), first && await search(), String(first));
    await env.playTo(160);
    await env.press(KEY.BLUE);
    t(n('from the search over a video the one before it opens'), said(env) === continued(A, 50), said(env));
    await env.home();
    t(n('...and the place it reached behind the search is kept'), (env.kept() || '').includes(`{"id":"${B}","at":160}`), env.kept());
  }

  // Whose video it was.
  {
    const env = await boot({ storage: account('1') });
    await env.watch(A);
    await env.playTo(90);
    await env.home();
    const kept = env.record() || '';
    t(n('the record names no account'), !/"1"|Gaia/.test(kept) && /^\{"account":"[0-9a-f]{16}",/.test(kept), kept);
    const other = await boot({ storage: Object.assign(account('2'), { [STORE]: kept }) });
    await other.press(KEY.CONTINUE);
    t(n('another account is not offered it'), other.toast() === NONE && said(other) === '[]', `${other.toast()} ${said(other)}`);
    other.win.localStorage.setItem(IDENTITY, account('1')[IDENTITY]);
    await other.press(KEY.CONTINUE);
    t(n('...its own is, once it is chosen'), said(other) === continued(A, 90), said(other));
    await other.home();
    other.win.localStorage.setItem(IDENTITY, GUEST[IDENTITY]);
    await other.watch(B);
    await other.playTo(20);
    await other.home();
    t(n('...a guest\'s takes its place'), other.record() === `{"account":"guest","videos":[{"id":"${B}","at":20}]}`, other.record());
  }

  // Reset takes it away.
  {
    const env = await boot({ storage: account('1') });
    await env.watch(A);
    await env.playTo(90);
    await env.home();
    // Left open: closed, they no longer wait for the second OK.
    env.win.foxtended_showOptionsPanel(true);
    const button = setting(env.win, '@reset');
    button.click();
    t(n('one press of Reset leaves the record'), env.record() !== null && button.value === 'Press OK again', `${button.value} ${env.record()}`);
    button.click();
    t(n('...the reset takes it away'), env.record() === null && button.value === 'Done', `${button.value} ${env.record()}`);
    env.win.foxtended_showOptionsPanel(false);
    setting(env.win, 'shortcut_key_4').pick('Continue the last video');
    await env.press(KEY.CONTINUE);
    // The reset has YouTube load its lists again: other commands.
    t(n('...and there is none to continue'), env.toast() === NONE && !said(env).includes('watchEndpoint'), `${env.toast()} ${said(env)}`);
  }

  // Reset with the video still open: left after it, where it stood, it is one to continue again.
  {
    const env = await boot({ storage: account('1') });
    await env.watch(A);
    await env.playTo(90);
    await env.hide(true);
    await env.hide(false);
    const before = env.record();
    env.win.foxtended_showOptionsPanel(true);
    setting(env.win, '@reset').click().click();
    env.win.foxtended_showOptionsPanel(false);
    const after = env.record();
    await env.home();
    t(n('a reset over the open video: gone, and kept again once the video is left'), !!before && after === null && env.record() === before, `${before} ${after} ${env.record()}`);
  }

  // A record that is broken, of another shape, or cannot be read or written.
  const mine = await boot({ storage: account('1') });
  await mine.watch(A);
  await mine.playTo(9);
  await mine.home();
  const name = (/"account":"(\w+)"/.exec(mine.record()) || [])[1];
  const whole = (videos) => JSON.stringify({ account: name, videos });
  for (const [what, text] of [
    ['not JSON', '{"account'], ['null', 'null'], ['a number', '7'], ['a list', '[]'], ['no videos', JSON.stringify({ account: name })],
    ['videos that are none', whole([null, 5, 'x', {}, { id: 7, at: 1 }, { id: 'short', at: 1 }, { id: A, at: 'x' }, { id: A, at: null }, { id: B }])]
  ]) {
    const env = await boot({ storage: Object.assign(account('1'), { [STORE]: text }) });
    await env.press(KEY.CONTINUE);
    const none = env.toast() === NONE && said(env) === '[]';
    await env.watch(C);
    await env.playTo(15);
    await env.home();
    t(n(`a record with ${what}: nothing to continue, and the next one is kept`), none && env.kept() === `[{"id":"${C}","at":15}]` && !env.errors.length,
      `${none} ${env.kept()} ${env.errors.join(' | ')}`);
  }
  {
    const env = await boot({ storage: Object.assign(account('1'), { [STORE]: whole([{ id: 'x' }, { id: B, at: 61 }]) }) });
    await env.press(KEY.CONTINUE);
    t(n('...the whole one beside a broken one is continued'), said(env) === continued(B, 61), said(env));
  }
  {
    const refused = [];
    const env = await boot({ storage: account('1'), refuse: (call, key) => { if (key !== STORE) return false; refused.push(call); return true; } });
    await env.watch(A);
    await env.playTo(70);
    await env.watch(B);
    await env.playTo(30);
    await env.home();
    await env.press(KEY.CONTINUE);
    const one = said(env);
    await env.press(KEY.CONTINUE);
    t(n('a storage that refuses: the videos of this run are continued'), one === continued(B, 30) && said(env) === continued(A, 70), `${one} ${said(env)}`);
    await env.home();
    env.win.foxtended_showOptionsPanel(true);
    setting(env.win, '@reset').click().click();
    env.win.foxtended_showOptionsPanel(false);
    setting(env.win, 'shortcut_key_4').pick('Continue the last video');
    await env.press(KEY.CONTINUE);
    t(n('...and Reset takes them away'), env.toast() === NONE && !said(env).includes('watchEndpoint'), `${env.toast()} ${said(env)}`);
    t(n('...it was asked for each (precondition)'), refused.includes('getItem') && refused.includes('setItem') && refused.includes('removeItem'), refused.join());
    t(n('...no errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    const env = await boot({ noCommands: true, storage: Object.assign(account('1'), { [STORE]: whole([{ id: A, at: 5 }]) }) });
    await env.press(KEY.CONTINUE);
    const told = await until(() => env.toast().includes('The video cannot be opened'), 61000);
    t(n('YouTube\'s commands not there: it says so, for a video too'), !!told && env.address() === '#/', env.toast());
  }
});
