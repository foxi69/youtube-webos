/**
 * The queue from the remote (issues #352, #353 and #354): the player's Next
 * and Previous go along the queue (video-queue.js), a key adds the focused
 * video (long-press-menu.js) and a key shows the queue (ui.js).
 *
 *   node bench/queue-keys-test.cjs <bundle> [legacy|modern]
 *
 * The TV app is a stand-in that does what the real one was seen doing: the
 * player's buttons send { signalAction: { signal: 'PLAYER_PLAY_NEXT' } } (or
 * PLAYER_PLAY_PREVIOUS) through the command resolver. Its Next opens a video
 * it recommends; its Previous starts the video over, or in its first 5 s goes
 * back to the one watched before. As a video is opened the player reports the
 * one it leaves (-1, 5) and the new one (-1, 3), then the address changes; it
 * reports 1 once the new one has loaded.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait, stepTime } = require('./harness.cjs');

// `modern`: the bundle, in a Chrome 87 environment
// with a webOS 23 user agent, instead of a Chrome 38 one.
const { modern } = flavorFromArgs();
const code = readBundle();

const KEY = { ADD: 49, LIST: 50, NEXT: 51, QUEUE_NEXT: 52, UP: 38, DOWN: 40, LEFT: 37, OK: 13, BACK: 461 };
const START = 'current0001';

const { t, run } = createReporter();
stepTime();

/** The bundle with the TV app's stand-in, on the watch page of START (or on `opts.hash`). */
async function boot(cfg = {}, opts = {}) {
  const hash = opts.hash === undefined ? `#/watch?v=${START}` : opts.hash;
  // Each command that reached YouTube's own resolver, and the videos watched
  // before, for its Previous.
  const seen = [];
  const past = [];
  const tv = { id: /v=([^&]+)/.exec(hash)?.[1] || null, time: 100 };
  let win = null;
  const state = (n, videoId = tv.id) => win.dispatchEvent(new win.CustomEvent('yt-player-state-change', { detail: { state: n, videoId } }));
  // The address changes at once, the video plays when load() says it has loaded.
  const open = (videoId, back) => {
    if (tv.id && !back) past.push(tv.id);
    if (tv.id) for (const n of [-1, 5]) state(n);
    tv.id = videoId;
    tv.time = 0;
    for (const n of [-1, 3]) state(n);
    win.location.hash = `#/watch?v=${videoId}`;
    win.document.body.className = 'WEB_PAGE_TYPE_WATCH';
  };
  const resolveCommand = (cmd) => {
    seen.push(cmd);
    if (cmd.watchEndpoint) {
      if (opts.opensAfter) win.setTimeout(() => open(cmd.watchEndpoint.videoId), opts.opensAfter);
      else open(cmd.watchEndpoint.videoId);
    }
    const signal = cmd.signalAction && cmd.signalAction.signal;
    if (signal === 'PLAYER_PLAY_NEXT') open('recommend01');
    if (signal === 'PLAYER_PLAY_PREVIOUS') {
      if (tv.time > 5 || !past.length) tv.time = 0;
      else open(past.pop(), true);
    }
    return 'original';
  };
  const page = bootPage({
    code,
    bodyClass: hash.startsWith('#/watch') ? 'WEB_PAGE_TYPE_WATCH' : 'WEB_PAGE_TYPE_BROWSE',
    inner: '<div id="ytlr-player__player-container-player"><video></video></div>',
    url: `https://www.youtube.com/tv${hash}`,
    ignoreNavigation: true,
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableDeArrow: false,
      thumbnailQuality: 'off', enableAutoLogin: false, checkForUpdates: false, showWhatsNew: false,
      shortcut_key_1: 'queue_add', shortcut_key_2: 'queue_list', shortcut_key_3: 'next_video', shortcut_key_4: 'queue_next'
    }, cfg),
    fetch: 'pending',
    setup: (w) => {
      win = w;
      w._yttv = { resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand } }) };
    }
  });
  const { doc } = page;
  Object.defineProperty(doc.querySelector('video'), 'duration', { configurable: true, get: () => 600 });
  Object.defineProperty(doc.querySelector('video'), 'currentTime', { configurable: true, get: () => tv.time, set: (to) => { tv.time = to; } });
  // The keys that reach YouTube, whose listener sits on window behind the app's.
  const keys = [];
  for (const type of ['keydown', 'keyup']) win.addEventListener(type, (e) => { if (e.isTrusted) keys.push(`${type} ${e.keyCode}`); }, true);
  await wait(300);

  const command = (cmd) => win._yttv.resolver.instance.resolveCommand(cmd);
  const toasts = () => (doc.querySelector('.foxtended-notification-container') || {}).textContent || '';
  const clearToasts = () => { const c = doc.querySelector('.foxtended-notification-container'); if (c) while (c.firstChild) c.removeChild(c.firstChild); };
  // The video on its way has loaded and plays.
  const load = async () => {
    await wait(20);
    state(1);
    tv.time = 2;
    await wait(20);
  };
  // A press on the player's button: what it did, once loaded.
  const button = async (signal) => {
    clearToasts();
    command({ clickTrackingParams: 'x', signalAction: { signal } });
    await load();
    return tv.id;
  };
  const press = async (keyCode) => {
    clearToasts();
    for (const type of ['keydown', 'keyup']) trustedKey(win, keyCode, doc.activeElement || doc.body, type);
    await wait(150);
  };
  const add = (...ids) => {
    for (const id of ids) command({ playlistEditEndpoint: { foxtendedAction: { action: 'addToQueue', params: { videoId: id, title: `Title ${id}` } } } });
  };
  const end = async () => { state(0); await load(); return tv.id; };
  // The ids of the videos still in the queue, in order, played one after another.
  const rest = async () => {
    const ids = [];
    for (let i = 0; i < 12 && (!ids.length || ids[ids.length - 1] !== 'recommend01'); i++) ids.push(await button('PLAYER_PLAY_NEXT'));
    return ids.join();
  };
  const list = () => doc.querySelector('.foxtended-chapter-list');
  const rows = () => Array.from(doc.querySelectorAll('.foxtended-chapter-row')).map((row) => Array.from(row.children).map((c) => c.textContent).join('|') + (row.classList.contains('selected') ? '*' : ''));
  // A card of the TV app's, with its component's data on it, focused.
  const card = (name, data) => {
    const el = doc.createElement(name);
    el.tabIndex = -1;
    el.__instance = { props: { data } };
    doc.querySelector('ytlr-app').appendChild(el);
    el.focus();
    return el;
  };
  return Object.assign(page, { tv, seen, past, state, command, load, button, press, add, end, rest, toasts, list, rows, card, keys, open });
}

const tile = (id, title, more = {}) => Object.assign({
  style: 'TILE_STYLE_YTLR_DEFAULT', contentId: id,
  onSelectCommand: { watchEndpoint: { videoId: id } },
  metadata: { tileMetadataRenderer: { title: { simpleText: title } } }
}, more);
const lockup = (id, title) => ({
  contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
  metadata: { lockupMetadataViewModel: { title: { content: title } } },
  rendererContext: { commandContext: { onTap: { innertubeCommand: { watchEndpoint: { videoId: id } } } } }
});

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;
  const signals = (env) => env.seen.filter((c) => c.signalAction).length;

  // ---- The player's Next ----
  {
    const env = await boot();
    t(n('nothing queued: Next is YouTube\'s own'), await env.button('PLAYER_PLAY_NEXT') === 'recommend01' && signals(env) === 1, env.tv.id);
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    const first = await env.button('PLAYER_PLAY_NEXT');
    t(n('Next plays the next queued video'), first === 'aaaaaaaaaaa' && signals(env) === 1, `${first}, ${signals(env)} to YouTube`);
    t(n('...and says so'), /Next in queue: Title aaaaaaaaaaa \(1 left\)/.test(env.toasts()), env.toasts());
    t(n('...then the one after it'), await env.button('PLAYER_PLAY_NEXT') === 'bbbbbbbbbbb', env.tv.id);
    t(n('...then it is YouTube\'s own again'), await env.button('PLAYER_PLAY_NEXT') === 'recommend01' && signals(env) === 2, env.tv.id);
    t(n('Next: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // The video ends and Next is pressed at that moment: one step.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    env.state(1);
    env.state(0);
    await wait(20);
    t(n('at the end the next queued video is on its way (precondition)'), env.tv.id === 'aaaaaaaaaaa', env.tv.id);
    t(n('Next pressed right then: it is that one, not the one behind it'), await env.button('PLAYER_PLAY_NEXT') === 'aaaaaaaaaaa' && signals(env) === 0,
      env.tv.id);
    t(n('...and pressed again once it plays: the one behind it'), await env.button('PLAYER_PLAY_NEXT') === 'bbbbbbbbbbb', env.tv.id);
  }
  for (const [name, key] of [['Next video', 'NEXT'], ['Next in queue', 'QUEUE_NEXT']]) {
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    env.state(1);
    env.state(0);
    await wait(900);
    t(n(`the video ended 0.9 s ago, the queued one still loads (precondition of ${name})`), env.tv.id === 'aaaaaaaaaaa' && signals(env) === 0, env.tv.id);
    await env.press(KEY[key]);
    await env.load();
    t(n(`the ${name} shortcut pressed right then: it is that one, not the one behind it`), env.tv.id === 'aaaaaaaaaaa' && signals(env) === 0, env.tv.id);
    await env.press(KEY[key]);
    await env.load();
    t(n(`...and pressed again once it plays (${name}): the one behind it`), env.tv.id === 'bbbbbbbbbbb' && signals(env) === 0, env.tv.id);
  }
  {
    // Slow to load, or refused: a later Next goes past it, and so does one after a Next.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc');
    env.state(1);
    env.state(0);
    await wait(1500);
    env.command({ signalAction: { signal: 'PLAYER_PLAY_NEXT' } });
    await wait(100);
    t(n('Next 1.5 s after the end, the queued video still loading: the one behind it'), env.tv.id === 'bbbbbbbbbbb', env.tv.id);
    t(n('...and again before that one plays: the one after'), await env.button('PLAYER_PLAY_NEXT') === 'ccccccccccc' && signals(env) === 0, env.tv.id);
  }
  for (const [name, gap, meanwhile] of [
    // A speed key right at the end: the ended video is loaded again there, plays its last moment and ends once more.
    ['ends, and once more, loaded again for a speed', 0, (env) => { for (const n of [-1, 3, 1, 0]) env.state(n); }],
    ['ends as Next was pressed just before', 0, null],
    // Never opened: the video that is still there was started over by hand, and the queue goes on at its end.
    ['ends once more a minute after an answer that never came', 60000, (env) => { for (const n of [1, 0]) env.state(n); }]
  ]) {
    const env = await boot({}, { opensAfter: gap ? 1e9 : 1500 });
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    env.state(1);
    if (!meanwhile) {
      env.command({ signalAction: { signal: 'PLAYER_PLAY_NEXT' } });
      await wait(100);
    }
    env.state(0);
    await wait(100);
    const sent = () => env.seen.filter((c) => c.watchEndpoint).map((c) => c.watchEndpoint.videoId).join();
    t(n(`a video ${name}: precondition: the queued one is sent for once`), sent() === 'aaaaaaaaaaa', sent());
    await wait(gap);
    if (meanwhile) meanwhile(env);
    await wait(100);
    t(n(gap ? '...the next one is' : '...the one behind it waits its turn'), sent() === (gap ? 'aaaaaaaaaaa,bbbbbbbbbbb' : 'aaaaaaaaaaa'), sent());
    if (gap) continue;
    await wait(1500);
    env.state(1);
    env.state(0);
    await wait(100);
    t(n('...which is the end of the first'), sent() === 'aaaaaaaaaaa,bbbbbbbbbbb', sent());
  }
  for (const [name, id] of [['the queued video ends', 'aaaaaaaaaaa'], ['a video YouTube does not name ends', null]]) {
    // A queued video that ends before YouTube has reported it playing.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    env.state(1);
    env.state(0);
    await wait(100);
    env.state(0, id);
    await wait(100);
    t(n(`${name} without a word of its start: the one behind it`), env.tv.id === 'bbbbbbbbbbb', env.tv.id);
  }
  {
    // Shorts have their own next one.
    const env = await boot();
    env.add('aaaaaaaaaaa');
    env.win.location.hash = '#/shorts/short000001';
    env.win.document.body.className = 'WEB_PAGE_TYPE_SHORTS';
    await wait(50);
    env.command({ signalAction: { signal: 'PLAYER_PLAY_NEXT' } });
    t(n('on Shorts, Next stays YouTube\'s own'), signals(env) === 1 && !env.seen.some((c) => c.watchEndpoint), JSON.stringify(env.seen));
  }
  {
    // The shortcut Next video does what the player's button does.
    const env = await boot();
    env.add('aaaaaaaaaaa');
    await env.press(KEY.NEXT);
    await env.load();
    t(n('the Next video shortcut plays the next queued video too'), env.tv.id === 'aaaaaaaaaaa' && signals(env) === 0, env.tv.id);
    await env.press(KEY.NEXT);
    await env.load();
    t(n('...and YouTube\'s own with none left'), env.tv.id === 'recommend01' && signals(env) === 1, env.tv.id);
  }

  // ---- The player's Previous ----
  {
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc');
    env.state(1);
    await env.end();
    t(n('the first queued video plays at the end (precondition)'), env.tv.id === 'aaaaaaaaaaa', env.tv.id);
    await env.button('PLAYER_PLAY_NEXT');
    t(n('Previous goes back to the queued video before'), await env.button('PLAYER_PLAY_PREVIOUS') === 'aaaaaaaaaaa', env.tv.id);
    t(n('...and Next leads to the one it left'), await env.button('PLAYER_PLAY_NEXT') === 'bbbbbbbbbbb', env.tv.id);
    await env.button('PLAYER_PLAY_PREVIOUS');
    t(n('...back twice: the video from before the queue'), await env.button('PLAYER_PLAY_PREVIOUS') === START, env.tv.id);
    t(n('...and from there Next goes through the whole queue again'), await env.rest() === 'aaaaaaaaaaa,bbbbbbbbbbb,ccccccccccc,recommend01');
    t(n('Previous: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    await env.button('PLAYER_PLAY_NEXT');
    await env.button('PLAYER_PLAY_PREVIOUS');
    t(n('Previous, then the video plays to its end: the one it left comes'), env.tv.id === START && await env.end() === 'aaaaaaaaaaa', env.tv.id);
    t(n('...and then the one behind it'), await env.end() === 'bbbbbbbbbbb', env.tv.id);
  }
  {
    // Later than 5 s in, Previous starts the video over: nothing was left.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    await env.button('PLAYER_PLAY_NEXT');
    env.tv.time = 60;
    env.command({ signalAction: { signal: 'PLAYER_PLAY_PREVIOUS' } });
    await wait(20);
    t(n('Previous that starts the video over'), env.tv.id === 'aaaaaaaaaaa' && env.tv.time === 0, `${env.tv.id} ${env.tv.time}`);
    await wait(6000);
    t(n('...leaves the queue as it is'), await env.rest() === 'bbbbbbbbbbb,recommend01');
  }
  {
    // A minute later another video is opened by hand: that is no Previous.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    await env.button('PLAYER_PLAY_NEXT');
    env.tv.time = 60;
    env.command({ signalAction: { signal: 'PLAYER_PLAY_PREVIOUS' } });
    await wait(60000);
    env.open('byhand00001');
    await env.load();
    t(n('a video opened by hand after one started over: the one left is not queued again'), await env.rest() === 'bbbbbbbbbbb,recommend01');
  }
  {
    // Away from the queue by hand, back with Previous: the hand's video was not queued.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    await env.button('PLAYER_PLAY_NEXT');
    env.open('byhand00001');
    await env.load();
    t(n('Previous from a video opened by hand'), await env.button('PLAYER_PLAY_PREVIOUS') === 'aaaaaaaaaaa', env.tv.id);
    t(n('...puts nothing into the queue'), await env.rest() === 'bbbbbbbbbbb,recommend01');
  }
  {
    // From the queue to one opened by hand, and on to another.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    await env.button('PLAYER_PLAY_NEXT');
    for (const id of ['byhand00001', 'byhand00002']) { env.open(id); await env.load(); }
    t(n('Previous between two videos opened by hand, after a queued one'), await env.button('PLAYER_PLAY_PREVIOUS') === 'byhand00001', env.tv.id);
    t(n('...does not queue the one that has had its turn'), await env.rest() === 'bbbbbbbbbbb,recommend01');
  }
  {
    // Next, and Previous before the queued video has started.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    env.command({ signalAction: { signal: 'PLAYER_PLAY_NEXT' } });
    await wait(50);
    t(n('Previous before the queued video has started: back at once'), env.tv.id === 'aaaaaaaaaaa' && await env.button('PLAYER_PLAY_PREVIOUS') === START, env.tv.id);
    t(n('...and Next leads to it again'), await env.rest() === 'aaaaaaaaaaa,bbbbbbbbbbb,recommend01');
  }
  {
    // Next twice in a row: the video skipped while it loaded has had its turn too.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc');
    env.command({ signalAction: { signal: 'PLAYER_PLAY_NEXT' } });
    await wait(400);
    t(n('Next twice, the first one still loading'), env.tv.id === 'aaaaaaaaaaa' && await env.button('PLAYER_PLAY_NEXT') === 'bbbbbbbbbbb', env.tv.id);
    await env.button('PLAYER_PLAY_PREVIOUS');
    t(n('...then Previous twice'), await env.button('PLAYER_PLAY_PREVIOUS') === START, env.tv.id);
    const order = await env.rest();
    t(n('...and Next leads to both again'), order === 'aaaaaaaaaaa,bbbbbbbbbbb,ccccccccccc,recommend01', order);
  }
  {
    // A Previous counts for the one video it left, not for the next one left by hand.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    for (const signal of ['PLAYER_PLAY_NEXT', 'PLAYER_PLAY_NEXT', 'PLAYER_PLAY_PREVIOUS']) await env.button(signal);
    t(n('Previous, and a video opened by hand right after it'), env.tv.id === 'aaaaaaaaaaa', env.tv.id);
    env.open('byhand00001');
    await env.load();
    const order = await env.rest();
    t(n('...queues only the one Previous left'), order === 'bbbbbbbbbbb,recommend01', order);
  }
  {
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc');
    await env.button('PLAYER_PLAY_NEXT');
    env.tv.time = 60;
    env.command({ signalAction: { signal: 'PLAYER_PLAY_PREVIOUS' } });
    await wait(500);
    t(n('a video started over with Previous, then Next'), env.tv.id === 'aaaaaaaaaaa' && await env.button('PLAYER_PLAY_NEXT') === 'bbbbbbbbbbb', env.tv.id);
    env.open('byhand00001');
    await env.load();
    const order = await env.rest();
    t(n('...and one opened by hand: that Previous is forgotten'), order === 'ccccccccccc,recommend01', order);
  }
  // Started over with Previous, the last queued video is left for another one: it has had its turn.
  for (const [how, at] of [['with Next, for one YouTube recommends', 5.5], ['by hand', 60]]) {
    const env = await boot();
    env.add('aaaaaaaaaaa');
    await env.button('PLAYER_PLAY_NEXT');
    env.tv.time = at;
    env.command({ signalAction: { signal: 'PLAYER_PLAY_PREVIOUS' } });
    await wait(500);
    const over = env.tv.id === 'aaaaaaaaaaa' && env.tv.time === 0;
    if (how === 'by hand') {
      env.open('byhand00001');
      await env.load();
    } else await env.button('PLAYER_PLAY_NEXT');
    await env.press(KEY.LIST);
    t(n(`the last queued video started over with Previous, then left ${how}: the queue stays empty`),
      over && env.tv.id === (how === 'by hand' ? 'byhand00001' : 'recommend01') && !env.rows().join().includes('aaaaaaaaaaa'), `${env.tv.id} ${env.rows().join()}`);
  }
  {
    // Cleared as a queued video plays: Previous from it puts nothing back.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    await env.button('PLAYER_PLAY_NEXT');
    env.command({ playlistEditEndpoint: { foxtendedAction: { action: 'clearQueue', params: {} } } });
    t(n('the queue cleared, then Previous'), /Queue cleared/.test(env.toasts()) && await env.button('PLAYER_PLAY_PREVIOUS') === START, `${env.toasts()} ${env.tv.id}`);
    const order = await env.rest();
    t(n('...leaves it empty'), order === 'recommend01', order);
  }
  {
    // Left by hand while it loads, it is on its way no more.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    env.command({ signalAction: { signal: 'PLAYER_PLAY_NEXT' } });
    await wait(50);
    for (const id of ['byhand00001', 'byhand00002']) { env.open(id); await env.load(); }
    t(n('Previous after two videos opened by hand'), await env.button('PLAYER_PLAY_PREVIOUS') === 'byhand00001', env.tv.id);
    t(n('...does not bring back the queued one left while it was loading'), await env.rest() === 'bbbbbbbbbbb,recommend01');
  }
  {
    // Opened from its row or tile, a queued video has its turn as well.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    env.open('bbbbbbbbbbb');
    await env.load();
    await env.button('PLAYER_PLAY_PREVIOUS');
    t(n('Previous from a queued video opened by hand: Next leads back to it'), env.tv.id === START && await env.rest() === 'bbbbbbbbbbb,aaaaaaaaaaa,recommend01');
  }
  {
    // Queued again meanwhile, it is not in the queue twice.
    const env = await boot();
    env.add('aaaaaaaaaaa');
    await env.button('PLAYER_PLAY_NEXT');
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    await env.button('PLAYER_PLAY_PREVIOUS');
    await env.press(KEY.LIST);
    t(n('Previous from a video queued again: it is in the queue once'), env.rows().join() === '1|Title aaaaaaaaaaa*,2|Title bbbbbbbbbbb', env.rows().join());
    await env.press(KEY.LIST);
    t(n('...and comes once'), await env.rest() === 'aaaaaaaaaaa,bbbbbbbbbbb,recommend01');
  }

  // ---- Add to the queue ----
  {
    const env = await boot({}, { hash: '#/' });
    env.card('ytlr-tile-renderer', tile('aaaaaaaaaaa', 'Tile video'));
    await env.press(KEY.ADD);
    t(n('Add to the queue: the focused tile\'s video'), /Added to queue \(1\): Tile video/.test(env.toasts()), env.toasts());
    await env.press(KEY.ADD);
    t(n('...pressed again: it is there already'), /Already in the queue/.test(env.toasts()), env.toasts());
    env.card('yt-lockup-view-model', lockup('bbbbbbbbbbb', 'Lockup video'));
    await env.press(KEY.ADD);
    t(n('...a lockup\'s'), /Added to queue \(2\): Lockup video/.test(env.toasts()), env.toasts());
    env.card('ytlr-playlist-panel-video-wrapper-renderer', { primaryRenderer: { tileRenderer: tile('ccccccccccc', 'Playlist video', { style: 'TILE_STYLE_YTLR_VERTICAL_LIST' }) } });
    await env.press(KEY.ADD);
    t(n('...a playlist row\'s'), /Added to queue \(3\): Playlist video/.test(env.toasts()), env.toasts());
    env.card('ytlr-tile-renderer', tile('content0001', 'Other id', { onSelectCommand: { watchEndpoint: { videoId: 'ddddddddddd' } } }));
    await env.press(KEY.ADD);
    env.card('ytlr-tile-renderer', { style: 'TILE_STYLE_YTLR_DEFAULT', contentId: 'UCchannel', onSelectCommand: { browseEndpoint: { browseId: 'UCchannel' } } });
    await env.press(KEY.ADD);
    t(n('...a channel is no video'), /Only a video can be queued/.test(env.toasts()), env.toasts());
    env.card('ytlr-tile-renderer', null);
    await env.press(KEY.ADD);
    t(n('...nor is a tile with no data'), /Only a video can be queued/.test(env.toasts()), env.toasts());
    env.doc.activeElement.blur();
    await env.press(KEY.ADD);
    t(n('...and with no tile focused it says so'), /No video tile focused/.test(env.toasts()), env.toasts());
    await env.press(KEY.QUEUE_NEXT);
    await env.load();
    t(n('the queue plays them in that order, by the id that Play opens'), env.tv.id === 'aaaaaaaaaaa' &&
      await env.rest() === 'bbbbbbbbbbb,ccccccccccc,ddddddddddd,recommend01');
    t(n('Add to the queue: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- Show the queue ----
  {
    const env = await boot({}, { hash: '#/' });
    await env.press(KEY.LIST);
    t(n('Show the queue with nothing in it says so'), /The queue is empty/.test(env.toasts()) && !env.list(), env.toasts());
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc');
    await env.press(KEY.LIST);
    t(n('Show the queue: the videos, next first, that one selected'), env.rows().join() === '1|Title aaaaaaaaaaa*,2|Title bbbbbbbbbbb,3|Title ccccccccccc',
      env.rows().join());
    t(n('...under its own title'), env.doc.querySelector('.foxtended-chapter-title').textContent === 'Queue (3)',
      env.doc.querySelector('.foxtended-chapter-title').textContent);
    env.keys.length = 0;
    await env.press(KEY.UP);
    await env.press(KEY.LEFT);
    t(n('...Up on the first one stays, Left does nothing'), env.rows()[0].endsWith('*') && !!env.list());
    await env.press(KEY.DOWN);
    t(n('...Down selects the second'), env.rows()[1].endsWith('*') && !env.rows()[0].endsWith('*'), env.rows().join());
    await env.press(KEY.LIST);
    t(n('...its key again closes it'), !env.list());
    await env.press(KEY.LIST);
    await env.press(KEY.BACK);
    t(n('...and so does Back'), !env.list());
    t(n('...none of these keys reaches YouTube'), env.keys.length === 0, env.keys.join());
    await env.press(KEY.DOWN);
    t(n('...with the list gone they do (control)'), env.keys.join() === 'keydown 40,keyup 40', env.keys.join());

    await env.press(KEY.LIST);
    await env.press(KEY.DOWN);
    await env.press(KEY.OK);
    t(n('OK plays the selected video, from Home too'), !env.list() && env.tv.id === 'bbbbbbbbbbb', env.tv.id);
    await env.load();
    t(n('...and the others keep their order'), await env.rest() === 'aaaaaaaaaaa,ccccccccccc,recommend01');
    t(n('Show the queue: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // Over a video, and closed with the page.
    const env = await boot();
    env.add('aaaaaaaaaaa');
    await env.press(KEY.LIST);
    t(n('the list opens over a video'), env.rows().join() === '1|Title aaaaaaaaaaa*', env.rows().join());
    env.win.location.hash = '#/';
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await wait(50);
    t(n('...and goes with the page'), !env.list());
  }
  {
    // The video on screen, queued while it was paused, plays on with the list
    // open: that is its turn.
    const env = await boot();
    env.add(START, 'aaaaaaaaaaa');
    await env.press(KEY.LIST);
    env.state(1);
    t(n('the list stays open as a video of it has its turn (precondition)'), env.rows().join() === `1|Title ${START}*,2|Title aaaaaaaaaaa`, env.rows().join());
    await env.press(KEY.OK);
    t(n('OK on a video that has left the queue meanwhile plays nothing'), !env.list() && env.tv.id === START && !env.seen.some((c) => c.watchEndpoint),
      JSON.stringify(env.seen));
    await env.press(KEY.LIST);
    t(n('...and the other one is still queued'), env.rows().join() === '1|Title aaaaaaaaaaa*', env.rows().join());
  }

  // ---- Stop after this video: the queue does not go on from its end either ----
  {
    const env = await boot({ shortcut_key_5: 'stop_after_video' });
    const video = env.doc.querySelector('video');
    const at = { time: 300, paused: false };
    Object.defineProperties(video, {
      currentTime: { configurable: true, get: () => at.time },
      paused: { configurable: true, get: () => at.paused },
      pause: { configurable: true, value: () => { at.paused = true; } }
    });
    env.doc.getElementById('ytlr-player__player-container-player').getVideoData = () => ({ video_id: env.tv.id, isLive: false });
    env.add('aaaaaaaaaaa');
    await env.press(53);
    t(n('stop after this video on (precondition)'), /Stop After Video On/.test(env.toasts()), env.toasts());
    const early = await env.end();
    t(n('its end told before it was stopped there: the queue waits'), early === START && env.seen.length === 0, `${early} ${JSON.stringify(env.seen)}`);
    at.time = 599.5;
    await wait(250);
    t(n('...it is stopped (precondition)'), at.paused);
    at.paused = false;
    const next = await env.end();
    t(n('...played on from there: the queue goes on at its end'), next === 'aaaaaaaaaaa', next);
  }
});
