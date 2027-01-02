/**
 * Open Comments at the End of a Video, in the bundle: at the player's end
 * (state 0) the comments button is pressed, once a video, and not on Shorts.
 * With YouTube's autoplay on for the account in use, the next video starts 5
 * seconds after the comments are closed, unless a key is pressed meanwhile.
 *
 *   node bench/comments-at-end-test.cjs <bundle> [legacy|modern]
 *
 * The comments button is a stand-in with the TV app's shape: a
 * ytlr-button-renderer whose __instance carries its data. A press opens the
 * comments panel. YouTube's resolver is one too: it keeps the commands it is sent.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait, stepTime, setting } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const code = readBundle();
const { t, run } = createReporter();
stepTime();

const VIDEO_ID = 'abcdefghijk';
const GAIA = '115436911888583517051';
// The wait after the end before it opens (END_OPEN_DELAY_MS), and some.
const SETTLE_MS = 1400;
// Past END_KEY_WINDOW_MS: a key pressed this long before the end does not hold it back.
const KEY_WINDOW_PAST_MS = 3200;
const RED = 403, GREEN = 404, LEFT = 37, DOWN = 40, BACK = 461;
// The wait between the comments closed and the next video, and some.
const NEXT_MS = 5100;
// Every page booted, so a handler that threw is not read as one that held back.
const envs = [];

async function boot(cfg = {}, opts = {}) {
  const page = opts.page || 'WEB_PAGE_TYPE_WATCH';
  const { win, errors, evaluate } = bootPage({
    code,
    bodyClass: page,
    inner: '\n    <div id="ytlr-player__player-container-player"><video></video></div>',
    url: page === 'WEB_PAGE_TYPE_SHORTS' ? `https://www.youtube.com/tv#/shorts/${VIDEO_ID}` : `https://www.youtube.com/tv#/watch?v=${VIDEO_ID}`,
    ignoreNavigation: true,
    consoleErrors: false,
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      enableDeArrow: false, thumbnailQuality: 'off', enableAutoLogin: false,
      checkForUpdates: false, showWhatsNew: false, openCommentsAtEnd: true
    }, cfg),
    storage: {
      'yt.leanback.default::last-identity-used': JSON.stringify({ data: { identityType: 'CORE_ID', effectiveObfuscatedGaiaId: GAIA } }),
      'yt.leanback.default::AUTONAV_FOR_LIVING_ROOM': JSON.stringify(
        'autonav' in opts ? opts.autonav : { data: { [GAIA]: opts.autoplay === true, 999: true } })
    },
    evaluate: false
  });
  const commands = [];
  win._yttv = { resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand: (command) => { commands.push(command); return true; } } }) };
  evaluate();
  await wait(300);
  const doc = win.document;
  // The panel at the side: the comments, or with `tag` another one.
  const panel = (open, tag = 'ytlr-engagement-panel-section-list-renderer') => {
    const shown = doc.querySelector('ytlr-engagement-panel-section-list-renderer, ytlr-engagement-panel-title-header-renderer');
    if (shown) shown.remove();
    if (open) doc.querySelector('ytlr-app').appendChild(doc.createElement(tag));
  };
  // What starts another video: YouTube's Next, or a video by its id.
  const next = () => commands.map((c) => (c.signalAction ? c.signalAction.signal : c.watchEndpoint && c.watchEndpoint.videoId)).filter(Boolean).join();
  const clicks = [];
  const actions = doc.createElement('ytlr-player-actions-container');
  const renderer = doc.createElement('ytlr-button-renderer');
  if (opts.noComments) {
    // Comments off: another button where the positional selectors look.
    renderer.setAttribute('idomkey', 'item-1');
    renderer.__instance = { props: { data: { icon: { iconType: 'DISLIKE' } } } };
    const other = doc.createElement('ytlr-button');
    other.addEventListener('click', () => clicks.push('dislike'));
    renderer.appendChild(other);
  } else {
    renderer.__instance = { props: { data: { icon: { iconType: 'COMMENT' } } } };
    const button = doc.createElement('yt-button-container');
    button.addEventListener('click', () => { clicks.push('comments'); if (!opts.noPanel) panel(true); });
    renderer.appendChild(button);
  }
  actions.appendChild(renderer);
  doc.querySelector('ytlr-app').appendChild(actions);
  const state = (s, id = VIDEO_ID) =>
    win.dispatchEvent(new win.CustomEvent('yt-player-state-change', { detail: { state: s, videoId: id } }));
  const toasts = () => (doc.querySelector('.foxtended-notification-container') || {}).textContent || '';
  const env = { win, doc, errors, clicks, state, toasts, panel, next };
  envs.push(env);
  return env;
}

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  {
    const env = await boot();
    env.state(1);
    env.state(0);
    await wait(SETTLE_MS);
    t(n('the end of a video, autoplay off: the comments button is pressed'), env.clicks.length === 1, env.clicks.join());
    t(n('...with no toast'), env.toasts() === '', env.toasts());
    env.state(0);
    await wait(SETTLE_MS);
    t(n('...not twice for the same video'), env.clicks.length === 1, env.clicks.join());
    t(n('no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // A playlist's address can name no video: the player's is the one open.
    const env = await boot();
    env.win.document.getElementById('ytlr-player__player-container-player').getVideoData = () => ({ video_id: VIDEO_ID });
    env.win.location.hash = '#/watch?list=PL0123456789A';
    env.state(1);
    env.state(0);
    await wait(SETTLE_MS);
    t(n('a playlist with no video in its address, over: the comments button is pressed'), env.clicks.length === 1, env.clicks.join());
  }
  {
    const env = await boot({ openCommentsAtEnd: false });
    env.state(1);
    env.state(0);
    await wait(SETTLE_MS);
    t(n('setting off: not opened'), env.clicks.length === 0, env.clicks.join());
  }
  {
    const env = await boot({}, { page: 'WEB_PAGE_TYPE_SHORTS' });
    env.state(1);
    env.state(0);
    await wait(SETTLE_MS);
    t(n('a Short: not opened'), env.clicks.length === 0, env.clicks.join());
  }
  // ---- Closed again: with autoplay on the next video starts, once ----
  const opened = async (opts, cfg) => {
    const env = await boot(cfg, opts);
    env.state(1);
    env.state(0);
    await wait(SETTLE_MS);
    return env;
  };
  // An autoplay record of another shape is not known, and counts as on.
  for (const [name, opts, after] of [
    ['autoplay on for this account', { autoplay: true }, 'PLAYER_PLAY_NEXT'], ['an autoplay record {data: false}', { autonav: { data: false } }, 'PLAYER_PLAY_NEXT'],
    ['autoplay off', { autoplay: false }, '']
  ]) {
    const env = await opened(opts);
    await wait(60000);
    t(n(`${name}: the comments open, and nothing else starts while they are`), env.clicks.join() === 'comments' && env.next() === '', `${env.clicks.join()} ${env.next()}`);
    trustedKey(env.win, BACK);
    env.panel(false);
    await wait(4600);
    const early = env.next();
    await wait(500);
    const first = env.next();
    await wait(20000);
    t(n(`...closed with Back: ${after ? 'the next video starts 5 s later, once' : 'the video stays at its end'}`), early === '' && first === after && env.next() === after, `${early} | ${first} | ${env.next()}`);
    t(n('...with no toast'), env.toasts() === '', env.toasts());
  }
  {
    // Put into the queue meanwhile (from a paired phone).
    const env = await opened({ autoplay: true });
    env.win._yttv.resolver.instance.resolveCommand({ playlistEditEndpoint: { foxtendedAction: { action: 'addToQueue', params: { videoId: 'queuedvid01', title: 'Queued' } } } });
    env.panel(false);
    await wait(NEXT_MS);
    t(n('closed, with a video in the queue: that one starts'), env.next() === 'queuedvid01', env.next());
  }
  {
    const env = await opened({ autoplay: true });
    env.panel(false);
    await wait(4000);
    env.panel(true, 'ytlr-engagement-panel-title-header-renderer');
    await wait(8000);
    t(n('another panel in the place of the comments: not closed yet'), env.next() === '', env.next());
    env.panel(false);
    await wait(4000);
    const early = env.next();
    await wait(NEXT_MS - 4000);
    t(n('...and the 5 s start anew with that one closed'), early === '', early);
    t(n('...that one closed: the next video starts'), env.next() === 'PLAYER_PLAY_NEXT', env.next());
  }
  // A key pressed in those 5 s: the viewer is there, and starts what they want themselves.
  for (const [name, press, after] of [
    ['Left', (env) => trustedKey(env.win, LEFT), ''],
    ['a click of the pointer', (env) => env.doc.body.dispatchEvent(new env.win.MouseEvent('mousedown', { bubbles: true })), ''],
    ['no key', () => { }, 'PLAYER_PLAY_NEXT']
  ]) {
    const env = await opened({ autoplay: true });
    trustedKey(env.win, DOWN);
    await wait(3000);
    env.panel(false);
    await wait(3000);
    press(env);
    await wait(20000);
    t(n(`closed, and ${name} within the 5 s: ${after ? 'the next video starts' : 'it does not start by itself'}`), env.next() === after, env.next());
  }
  {
    // Back and Green so close to each other that the panel is looked at after both.
    const env = await opened({ autoplay: true });
    await wait(3000);
    trustedKey(env.win, BACK);
    env.panel(false);
    trustedKey(env.win, GREEN);
    await wait(20000);
    const box = env.doc.querySelector('.foxtended-ui-container');
    t(n('closed, and the settings opened right after: no next video behind them'), !!box && box.style.display !== 'none' && env.next() === '', env.next());
  }
  for (const [name, hidden, after] of [['the app left', true, ''], ['the app left and back', false, 'PLAYER_PLAY_NEXT']]) {
    const env = await opened({ autoplay: true });
    trustedKey(env.win, DOWN);
    await wait(3000);
    env.panel(false);
    let away = true;
    Object.defineProperty(env.doc, 'hidden', { configurable: true, get: () => away });
    await wait(3000);
    away = hidden;
    await wait(5000);
    const said = env.toasts();
    await wait(15000);
    t(n(`closed, and ${name} within the 5 s: ${after ? 'the next video starts' : 'none starts in the background'}`), env.next() === after, env.next());
    t(n('...and nothing is said, also when YouTube has no next video'), !/no next video/.test(said), said);
  }
  for (const [name, happens] of [
    ['the video plays again under them', (env) => env.state(1)],
    ['the video is sought back, and paused there', (env) => env.state(2)],
    ['the video is left for Home', (env) => { env.win.location.hash = '#/'; env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE'; }],
    ['another video is open', (env) => { env.win.location.hash = '#/watch?v=lmnopqrstuv'; }]
  ]) {
    const env = await opened({ autoplay: true });
    happens(env);
    env.panel(false);
    await wait(20000);
    t(n(`${name}, then they close: no next video`), env.clicks.join() === 'comments' && env.next() === '', env.next());
  }
  {
    // The sleep timer runs out while they are open: it has paused, and closing them does not play on.
    const env = await boot({ shortcut_key_7: 'sleep_timer' }, { autoplay: true });
    trustedKey(env.win, 55);
    trustedKey(env.win, 55, env.doc.body, 'keyup');
    await wait(KEY_WINDOW_PAST_MS);
    env.state(1);
    env.state(0);
    await wait(15 * 60000);
    t(n('precondition: the comments are open, the sleep timer has run out'), env.clicks.join() === 'comments' && /playback paused/.test(env.toasts()), `${env.clicks.join()} ${env.toasts()}`);
    env.panel(false);
    await wait(20000);
    t(n('the sleep timer ran out, then they close: no next video'), env.next() === '', env.next());
  }
  {
    // The panel is there 2 s after the press.
    const env = await opened({ autoplay: true, noPanel: true });
    await wait(2000);
    env.panel(true);
    await wait(2000);
    env.panel(false);
    await wait(NEXT_MS);
    t(n('comments that take 2 s to open, then closed: the next video starts'), env.next() === 'PLAYER_PLAY_NEXT', env.next());
  }
  {
    // The press opened nothing: a panel of the viewer's own, much later, is not the comments at the end.
    const env = await opened({ autoplay: true, noPanel: true });
    await wait(12000);
    env.panel(true);
    await wait(2000);
    env.panel(false);
    await wait(20000);
    t(n('comments that did not open: another panel closed later starts nothing'), env.clicks.join() === 'comments' && env.next() === '', env.next());
  }
  // The black screen would go for the press on the button, and the settings lie over the page.
  for (const [name, key, there] of [
    ['the black screen is on', RED, (env) => !!env.doc.getElementById('oled-black-overlay')],
    ['the settings are open', GREEN, (env) => { const box = env.doc.querySelector('.foxtended-ui-container'); return !!box && box.style.display !== 'none'; }]
  ]) {
    const env = await boot();
    const seen = [];
    for (let i = 0; i < 2; i++) {
      trustedKey(env.win, key);
      trustedKey(env.win, key, env.doc.body, 'keyup');
      await wait(KEY_WINDOW_PAST_MS);
      env.state(1);
      env.state(0);
      await wait(SETTLE_MS);
      seen.push(`${there(env)} ${env.clicks.join()}`);
    }
    t(n(`${name} at the end: the comments do not open; gone, they do at the next end`), seen.join() === 'true ,false comments', seen.join());
  }
  {
    const env = await boot();
    env.state(1);
    trustedKey(env.win, 13);
    env.state(0);
    await wait(SETTLE_MS);
    t(n('a key pressed just before the end: not opened'), env.clicks.length === 0, env.clicks.join());
  }
  {
    // Played again within the delay, with no key: opened at its next end only.
    const env = await boot();
    env.state(1);
    env.state(0);
    await wait(200);
    env.state(1);
    await wait(SETTLE_MS);
    t(n('played again before the delay ran out: not opened'), env.clicks.length === 0, env.clicks.join());
    env.state(0);
    await wait(SETTLE_MS);
    t(n('...and opened at its next end'), env.clicks.length === 1, env.clicks.join());
  }
  {
    // Replayed, playing (1) only after the delay: leaving the end is enough.
    const env = await boot();
    env.state(1);
    env.state(0);
    await wait(200);
    env.state(-1);
    env.state(5);
    env.state(3);
    await wait(SETTLE_MS);
    env.state(1);
    t(n('replayed, still loading when the delay ran out: not opened'), env.clicks.length === 0, env.clicks.join());
  }
  {
    // The event with no detail (not the player's): ignored, and the listener goes on working.
    const env = await boot();
    env.win.dispatchEvent(new env.win.CustomEvent('yt-player-state-change'));
    t(n('an event with no detail: no error'), env.errors.length === 0, env.errors.join(' | '));
    env.state(1);
    env.state(0);
    await wait(SETTLE_MS);
    t(n('...and the next end still opens the comments'), env.clicks.length === 1, env.clicks.join());
  }
  {
    // Another button where the positional selectors look: it is not pressed.
    const env = await boot({}, { noComments: true });
    env.state(1);
    env.state(0);
    await wait(SETTLE_MS);
    t(n('no comments button: no other button at its place is pressed'), env.clicks.length === 0, env.clicks.join());
    t(n('...and no toast'), env.toasts() === '', env.toasts());
  }
  {
    // Switched off with the pointer (no key) during the delay: not opened. The
    // panel's own keys come long enough before the end.
    const env = await boot();
    trustedKey(env.win, GREEN);
    trustedKey(env.win, GREEN);
    await wait(KEY_WINDOW_PAST_MS);
    env.state(1);
    env.state(0);
    await wait(200);
    const row = setting(env.win, 'openCommentsAtEnd');
    t(n('the setting has a row, on'), row.checked);
    row.set(false);
    await wait(SETTLE_MS);
    t(n('switched off during the delay: not opened'), env.clicks.length === 0, env.clicks.join());
  }
  t(n('no page errors in any case'), envs.every((e) => e.errors.length === 0),
    envs.map((e) => e.errors.join(' | ')).filter(Boolean).join(' || '));
});
