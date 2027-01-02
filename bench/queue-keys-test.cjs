/**
 * The queue from the remote: the player's Next and Previous go along the queue
 * (video-queue.js), a key adds the focused video (long-press-menu.js) and a key
 * shows the queue (ui.js). It is kept over a restart, for each account its own
 * with Settings per account. OK held in the list picks a video up, to be moved.
 *
 *   node bench/queue-keys-test.cjs <bundle> [legacy|modern]
 *
 * The TV app is a stand-in: the player's buttons send { signalAction: { signal:
 * 'PLAYER_PLAY_NEXT' } } (or PLAYER_PLAY_PREVIOUS) through the command
 * resolver. Its Next opens a video it recommends; its Previous starts the video
 * over, or in its first 5 s goes back to the one watched before. As a video is
 * opened the player reports the one it leaves (-1, 5) and the new one (-1, 3),
 * then the address changes; it reports 1 once the new one has loaded.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait, stepTime, setting } = require('./harness.cjs');
const { fakeIndexedDB, savedCopy, hashString } = require('./fake-indexeddb.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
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
    storage: opts.storage,
    setup: (w) => {
      win = w;
      if (opts.setup) opts.setup(w);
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
  const rows = () => Array.from(doc.querySelectorAll('.foxtended-chapter-row')).map((row) => Array.from(row.children).map((c) => c.textContent).join('|') + (row.classList.contains('selected') ? '*' : '') + (row.classList.contains('moving') ? '^' : ''));
  // "Who's watching?" left with this account. picked: someone chose it there; without it the selector was left with Back.
  const choose = async (id, picked) => {
    win.document.body.className = 'WEB_PAGE_TYPE_ACCOUNT_SELECTOR';
    await wait(20);
    if (picked) command({ onIdentityChanged: { isSameIdentity: true } });
    win.localStorage.setItem(IDENTITY, account(id));
    win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await wait(20);
  };
  // A card of the TV app's, with its component's data on it, focused.
  const card = (name, data) => {
    const el = doc.createElement(name);
    el.tabIndex = -1;
    el.__instance = { props: { data } };
    doc.querySelector('ytlr-app').appendChild(el);
    el.focus();
    return el;
  };
  return Object.assign(page, { tv, seen, past, state, command, load, button, press, add, end, rest, toasts, list, rows, card, keys, open, choose });
}

const tile = (id, title, more = {}) => Object.assign({
  style: 'TILE_STYLE_YTLR_DEFAULT', contentId: id,
  onSelectCommand: { watchEndpoint: { videoId: id } },
  metadata: { tileMetadataRenderer: { title: { simpleText: title } } }
}, more);
// The record of the queues, and YouTube's of the account in use.
const STORE = 'foxtended-queue';
const IDENTITY = 'yt.leanback.default::last-identity-used';
const account = (id) => JSON.stringify({ data: id === 'guest' ? { identityType: 'UNAUTHENTICATED_IDENTITY_TYPE_GUEST' } : { accountId: id } });
const profileOf = (id) => hashString(`accountId=${id}`);
const video = (id, title = `Title ${id}`) => ({ videoId: id, title });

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
    // A playlist started by its address alone, which names no video.
    const env = await boot({}, { hash: '#/watch?list=PL0123456789' });
    env.add('aaaaaaaaaaa');
    t(n('Next in a playlist whose address names no video: the queued one'), await env.button('PLAYER_PLAY_NEXT') === 'aaaaaaaaaaa' && signals(env) === 0, env.tv.id);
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
  for (const starts of [true, false]) {
    // Cleared as a queued video still loads: it plays on, and Previous puts it back no more.
    const env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    env.command({ signalAction: { signal: 'PLAYER_PLAY_NEXT' } });
    await wait(50);
    env.command({ playlistEditEndpoint: { foxtendedAction: { action: 'clearQueue', params: {} } } });
    if (starts) await env.load();
    const how = `the queue cleared as a queued video loads, then Previous ${starts ? 'once it plays' : 'at once'}`;
    t(n(how), env.tv.id === 'aaaaaaaaaaa' && await env.button('PLAYER_PLAY_PREVIOUS') === START, env.tv.id);
    const order = await env.rest();
    t(n('...leaves it empty as well'), order === 'recommend01', order);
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
    t(n('Previous from a video queued again: it is in the queue once'), env.rows().join() === '|Clear queue,1|Title aaaaaaaaaaa*,2|Title bbbbbbbbbbb', env.rows().join());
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
  {
    // On a search result the number adds it; back on the bar it types.
    const env = await boot({}, { hash: '#/search?q=music' });
    env.doc.body.className = 'WEB_PAGE_TYPE_SEARCH';
    await wait(50);
    const bar = env.card('ytlr-search-text-box', null);
    const results = env.doc.querySelector('ytlr-app').appendChild(env.doc.createElement('ytlr-search-results'));
    results.appendChild(env.card('yt-lockup-view-model', lockup('aaaaaaaaaaa', 'Found video'))).focus();
    env.keys.length = 0;
    await env.press(KEY.ADD);
    t(n('Add to the queue on a search result: a number does it there'), /Added to queue \(1\): Found video/.test(env.toasts()) && !env.keys.includes(`keydown ${KEY.ADD}`),
      `${env.toasts()} ${env.keys.join()}`);
    bar.focus();
    await env.press(KEY.ADD);
    t(n('...and on the search bar it types'), env.toasts() === '' && env.keys.includes(`keydown ${KEY.ADD}`), `${env.toasts()} ${env.keys.join()}`);
  }

  // ---- Show the queue ----
  {
    const env = await boot({}, { hash: '#/' });
    await env.press(KEY.LIST);
    t(n('Show the queue with nothing in it says so'), /The queue is empty/.test(env.toasts()) && !env.list(), env.toasts());
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc');
    await env.press(KEY.LIST);
    t(n('Show the queue: Clear queue, then the videos, next first, that one selected'), env.rows().join() === '|Clear queue,1|Title aaaaaaaaaaa*,2|Title bbbbbbbbbbb,3|Title ccccccccccc',
      env.rows().join());
    // YouTube's page runs from the right in Hebrew and Arabic: the English list does not.
    env.doc.body.setAttribute('dir', 'rtl');
    const way = (node) => env.win.getComputedStyle(node).direction;
    t(n('...from the left, also on a page from the right'), way(env.doc.body) === 'rtl' && way(env.list()) === 'ltr', `${way(env.doc.body)} ${way(env.list())}`);
    env.doc.body.removeAttribute('dir');
    t(n('...under its own title, with how to move one'), Array.from(env.doc.querySelector('.foxtended-chapter-title').children).map((el) => el.textContent).join('|') === 'Queue (3)|Hold OK to move',
      env.doc.querySelector('.foxtended-chapter-title').textContent);
    const looks = Array.from(env.doc.querySelectorAll('.foxtended-chapter-row')).map((row) => {
      const [line, bin] = [row, row.firstChild].map((el) => env.win.getComputedStyle(el));
      return `${line.borderBottomStyle === 'solid' ? 'line' : ''}${/svg/.test(bin.backgroundImage) ? ' bin' : ''}`;
    });
    t(n('...Clear queue has a bin and a line under it, the videos have none'), looks.join() === 'line bin,,,', looks.join());
    env.keys.length = 0;
    await env.press(KEY.DOWN);
    t(n('...Down selects the second'), env.rows()[2].endsWith('*') && !env.rows()[1].endsWith('*'), env.rows().join());
    for (let i = 0; i < 3; i++) await env.press(KEY.UP);
    await env.press(KEY.LEFT);
    t(n('...Up goes to Clear queue and stays there, Left does nothing'), env.rows()[0] === '|Clear queue*' && env.rows()[1] === '1|Title aaaaaaaaaaa', env.rows().join());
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
  // ---- Clear queue, the list's first row ----
  for (const how of ['OK', 'a click', 'a held OK']) {
    const env = await boot({}, { hash: '#/' });
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    await env.press(KEY.LIST);
    if (how !== 'a click') await env.press(KEY.UP);
    env.keys.length = 0;
    const first = () => env.doc.querySelector('.foxtended-chapter-row').textContent;
    if (how === 'a click') env.doc.querySelector('.foxtended-chapter-row').click();
    else await env.press(KEY.OK);
    t(n(`Clear queue with ${how}: the first one asks, and clears nothing`), !!env.list() && /press OK again/.test(first()) && !/Queue cleared/.test(env.toasts()), first());
    await env.press(KEY.DOWN);
    t(n('...another row chosen: it asks no more'), first() === 'Clear queue', first());
    await env.press(KEY.UP);
    await env.press(KEY.OK);
    if (how === 'OK') await env.press(KEY.OK);
    else if (how === 'a click') env.doc.querySelector('.foxtended-chapter-row').click();
    else {
      // It acts at the press, as nothing is to be moved here.
      trustedKey(env.win, KEY.OK, env.doc.body, 'keydown');
      const gone = !env.list();
      for (const ms of [450, 120, 120]) { await wait(ms); trustedKey(env.win, KEY.OK, env.doc.body, 'keydown', { repeat: true }); }
      trustedKey(env.win, KEY.OK, env.doc.body, 'keyup');
      t(n('...at the press, not at the release'), gone);
    }
    t(n(`Clear queue with ${how}: the list closes and the queue is empty`), !env.list() && /Queue cleared/.test(env.toasts()) && env.keys.length === 0,
      `${env.toasts()} ${env.keys.join()}`);
    await wait(200);
    await env.press(KEY.LIST);
    t(n('...nothing is left of it, and nothing played'), !env.list() && /The queue is empty/.test(env.toasts()) && env.seen.every((c) => !c.watchEndpoint), env.toasts());
  }
  {
    // Over a video, and closed with the page.
    const env = await boot();
    env.add('aaaaaaaaaaa');
    await env.press(KEY.LIST);
    t(n('the list opens over a video'), env.rows().join() === '|Clear queue,1|Title aaaaaaaaaaa*', env.rows().join());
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
    t(n('the list stays open as a video of it has its turn (precondition)'), env.rows().join() === `|Clear queue,1|Title ${START}*,2|Title aaaaaaaaaaa`, env.rows().join());
    await env.press(KEY.OK);
    t(n('OK on a video that has left the queue meanwhile plays nothing'), !env.list() && env.tv.id === START && !env.seen.some((c) => c.watchEndpoint),
      JSON.stringify(env.seen));
    await env.press(KEY.LIST);
    t(n('...and the other one is still queued'), env.rows().join() === '|Clear queue,1|Title aaaaaaaaaaa*', env.rows().join());
  }

  {
    // The key that clears the queue, with the list on the screen.
    const env = await boot({ shortcut_key_5: 'queue_clear' });
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb');
    await env.press(KEY.LIST);
    t(n('the list is open (precondition)'), env.rows().length === 3, env.rows().join());
    await env.press(53);
    t(n('Clear the queue pressed over it: the list goes with its videos'), !env.list() && /Queue cleared/.test(env.toasts()), env.rows().join());
  }

  // ---- Kept over a restart of the app ----
  const A1 = 'aaaaaaaaaa1', A2 = 'aaaaaaaaaa2', B1 = 'bbbbbbbbbb1';
  const stored = (env) => env.win.localStorage.getItem(STORE);
  // The app closed and started again: what the storage holds by then, and nothing else.
  const again = (env, cfg, opts = {}) => {
    const storage = {};
    for (let i = 0; i < env.win.localStorage.length; i++) storage[env.win.localStorage.key(i)] = env.win.localStorage.getItem(env.win.localStorage.key(i));
    return boot(cfg, Object.assign({ storage }, opts));
  };
  // What Show the queue lists; the list is closed again.
  const listed = async (env) => {
    await env.press(KEY.LIST);
    const rows = env.rows().slice(1).map((row) => row.replace(/^\d+\|Title |\*$/g, '')).join();
    if (env.list()) await env.press(KEY.LIST);
    return rows;
  };
  {
    let env = await boot();
    env.add('aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc');
    t(n('the queue is stored as it changes'), stored(env) === JSON.stringify({ shared: [video('aaaaaaaaaaa'), video('bbbbbbbbbbb'), video('ccccccccccc')] }), stored(env));
    env = await again(env);
    env.state(1);
    await wait(3000);
    t(n('after a restart it is there, and nothing starts by itself'), await listed(env) === 'aaaaaaaaaaa,bbbbbbbbbbb,ccccccccccc' && env.seen.length === 0,
      `${await listed(env)} ${JSON.stringify(env.seen)}`);
    t(n('...the first end of a video goes on with it'), await env.end() === 'aaaaaaaaaaa', env.tv.id);
    env = await again(env);
    t(n('...one that has begun has left it, also after another restart'), await listed(env) === 'bbbbbbbbbbb,ccccccccccc', await listed(env));
    env.open('ccccccccccc');
    await env.load();
    t(n('...and so has one opened by hand'), stored(env) === JSON.stringify({ shared: [video('bbbbbbbbbbb')] }), stored(env));
    await env.button('PLAYER_PLAY_PREVIOUS');
    t(n('...one left with Previous is stored as next again'), stored(env) === JSON.stringify({ shared: [video('ccccccccccc'), video('bbbbbbbbbbb')] }), stored(env));
    env = await again(env);
    t(n('...Next in the player plays it'), await env.button('PLAYER_PLAY_NEXT') === 'ccccccccccc', env.tv.id);
    await env.press(KEY.LIST);
    await env.press(KEY.UP);
    await env.press(KEY.OK);
    await env.press(KEY.OK);
    t(n('cleared, nothing is kept'), stored(env) === '{}', stored(env));
    env = await again(env);
    t(n('...nor there after a restart'), await listed(env) === '' && env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // The app closed while a queued video loads: that one is first again.
    const onItsWay = async () => {
      const env = await boot();
      env.add(A1, A2);
      env.state(0);
      await wait(20);
      return env;
    };
    let env = await onItsWay();
    t(n('a queued video on its way is stored first'), env.tv.id === A1 && await listed(env) === A2 && await listed(await again(env)) === `${A1},${A2}`, `${env.tv.id} ${stored(env)}`);
    env.add(A1);
    t(n('...added again meanwhile: stored once'), stored(env) === JSON.stringify({ shared: [video(A2), video(A1)] }), stored(env));
    env = await onItsWay();
    await env.load();
    t(n('...once it plays it is not'), stored(env) === JSON.stringify({ shared: [video(A2)] }), stored(env));
    env = await onItsWay();
    await env.press(KEY.LIST);
    await env.press(KEY.UP);
    await env.press(KEY.OK);
    await env.press(KEY.OK);
    t(n('...nor after Clear queue'), stored(env) === '{}', stored(env));
    env = await boot();
    env.add(A1);
    env.state(0);
    await wait(20);
    env.win.JSON.parse(JSON.stringify({ responseContext: { visitorData: 'v'.repeat(500) }, playabilityStatus: { status: 'ERROR' } }));
    await wait(5000);
    t(n('...nor when YouTube refuses it'), stored(env) === '{}' && /Could not play/.test(env.toasts()), `${stored(env)} ${env.toasts()}`);
  }
  for (const [name, record, left] of [
    ['is not JSON', '{"shared":[{"vid', ''], ['is null', 'null', ''], ['is a list', '[1]', ''], ['holds no list', '{"shared":{"length":2}}', ''],
    ['has odd entries', JSON.stringify({ shared: [null, 5, video('short'), { videoId: 'nonameatall' }, { videoId: 'titleobject', title: {} }, { videoId: 'emptytitle1', title: '' }, video('bbbbbbbbbbb'), video('has a space')] }), 'bbbbbbbbbbb']
  ]) {
    const env = await boot({}, { storage: { [STORE]: record } });
    const first = await listed(env);
    env.add('ddddddddddd');
    const kept = left ? [video(left), video('ddddddddddd')] : [video('ddddddddddd')];
    t(n(`a stored queue that ${name}: ${left ? 'the whole ones are kept' : 'an empty queue'}, and the next one is stored`), first === left && env.errors.length === 0 &&
      JSON.stringify(JSON.parse(stored(env)).shared) === JSON.stringify(kept), `${first} ${stored(env)} ${env.errors.join()}`);
  }
  {
    // Storage that refuses: the queue lasts until the app closes.
    const refuse = (w) => {
      for (const name of ['getItem', 'setItem']) {
        const real = w.Storage.prototype[name];
        Object.defineProperty(w.Storage.prototype, name, { configurable: true, value: function (k, ...rest) { if (k === STORE) throw new Error('refused'); return real.call(this, k, ...rest); } });
      }
    };
    const env = await boot({ perAccountSettings: true }, { storage: { [IDENTITY]: account('one') }, setup: refuse });
    env.add(A1, A2);
    await env.choose('two');
    env.add(B1);
    const two = await listed(env);
    await env.choose('one');
    t(n('a storage that refuses: the queue works until the app closes, each account\'s'), two === B1 && await listed(env) === `${A1},${A2}` && env.errors.length === 0,
      `${two} ${await listed(env)} ${env.errors.join()}`);
  }

  // ---- With Settings per account: each account its own ----
  const PER = { perAccountSettings: true };
  {
    let env = await boot(PER, { storage: { [IDENTITY]: account('one'), [STORE]: JSON.stringify({ shared: [video('sharedvideo')] }) } });
    t(n('an account seen for the first time starts with an empty queue'), await listed(env) === '', await listed(env));
    env.add(A1, A2);
    await env.choose('two');
    t(n('another account chosen: the other queue goes'), await listed(env) === '', await listed(env));
    env.add(B1);
    t(n('...and stays stored beside the new one\'s'), stored(env) === JSON.stringify({ shared: [video('sharedvideo')], [profileOf('one')]: [video(A1), video(A2)], [profileOf('two')]: [video(B1)] }), stored(env));
    // YouTube empties its storage now and then.
    env.win.localStorage.clear();
    env.win.localStorage.setItem(IDENTITY, account('two'));
    env.command({ playlistEditEndpoint: { foxtendedAction: { action: 'clearQueue', params: {} } } });
    await env.choose('one');
    t(n('back in the first account: its queue is back, though the other cleared its own'), await listed(env) === `${A1},${A2}`, await listed(env));
    env.add('aaaaaaaaaa3');
    env = await again(env, PER);
    t(n('...also when the storage was emptied meanwhile'), await listed(env) === `${A1},${A2},aaaaaaaaaa3`, await listed(env));
    await env.choose('two');
    t(n('...and "Who\'s watching?" after the start brings the chosen account\'s'), await listed(env) === '', await listed(env));
    t(n('queues of accounts: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // What this run knows of one account's videos does not reach the other's queue.
    for (const [name, prepare] of [['a queued video that played', (env) => env.end()], ['one still on its way', (env) => { env.state(0); return wait(20); }]]) {
      const env = await boot(PER, { storage: { [IDENTITY]: account('one') } });
      env.add(A1);
      env.state(1);
      await prepare(env);
      t(n(`${name}, then another account (precondition)`), env.tv.id === A1, env.tv.id);
      await env.choose('two');
      env.command({ signalAction: { signal: 'PLAYER_PLAY_PREVIOUS' } });
      await env.load();
      t(n('...Previous puts nothing into its queue'), env.tv.id === START && await listed(env) === '', `${env.tv.id} ${await listed(env)}`);
    }
  }
  {
    // The identity record can be written after the page has moved on: the list of the account before is on screen by then.
    const env = await boot(PER, { storage: { [IDENTITY]: account('one') }, hash: '#/' });
    env.add(A1);
    await env.choose('one');
    env.win.localStorage.setItem(IDENTITY, account('two'));
    await env.press(KEY.LIST);
    t(n('the account not known yet: the list of the one before (precondition)'), env.rows()[1] === `1|Title ${A1}*`, env.rows().join());
    await wait(1500);
    t(n('...goes once it is'), !env.list() && await listed(env) === '', env.rows().join());
  }
  // Works the settings, and closes them: they stay open for their first half second.
  const inSettings = async (env, fn) => {
    fn();
    await wait(600);
    env.win.foxtended_showOptionsPanel(false);
    await wait(50);
  };
  {
    // A guest's is not stored, and a new guest does not get it. The key is not set for a guest, who starts from the defaults.
    const bind = (env) => inSettings(env, () => setting(env.win, 'shortcut_key_2').pick('Show the queue'));
    let env = await boot(PER, { storage: { [IDENTITY]: account('guest') } });
    await bind(env);
    env.add(A1);
    t(n('a guest\'s queue works'), await listed(env) === A1 && !/aaaa/.test(stored(env) || ''), stored(env));
    await env.choose('guest');
    t(n('...stays when the selector is left with Back'), await listed(env) === A1, await listed(env));
    await env.choose('guest', true);
    await bind(env);
    t(n('...is empty for a new guest'), await listed(env) === '', await listed(env));
    env.add(A2);
    env = await again(env, PER);
    await bind(env);
    t(n('...and after a restart'), await listed(env) === '', await listed(env));
    env = await boot({}, { storage: { [IDENTITY]: account('guest') } });
    env.add(A1);
    env = await again(env);
    t(n('with Settings per account off a guest\'s is the one of all, and is kept'), await listed(env) === A1, await listed(env));
    await inSettings(env, () => setting(env.win, 'perAccountSettings').set(true));
    env.command({ playlistEditEndpoint: { foxtendedAction: { action: 'clearQueue', params: {} } } });
    t(n('...also when a guest turns it on, and clears it'), stored(env) === JSON.stringify({ shared: [video(A1)] }), stored(env));
  }
  {
    // The switch itself: the same viewer, so the queue stays on screen and goes along.
    const env = await boot({}, { storage: { [IDENTITY]: account('one') } });
    env.add(A1, A2);
    env.state(1);
    await env.end();
    await inSettings(env, () => setting(env.win, 'perAccountSettings').set(true));
    t(n('Settings per account turned on: the queue goes along into the account'), await listed(env) === A2 && stored(env) === JSON.stringify({ [profileOf('one')]: [video(A2)] }), stored(env));
    await env.button('PLAYER_PLAY_PREVIOUS');
    t(n('...with what was played before: Previous still leads back along it'), await listed(env) === `${A1},${A2}`, await listed(env));
    await env.choose('two');
    t(n('...and no other account gets it'), await listed(env) === '', await listed(env));
    env.add(B1);
    await inSettings(env, () => setting(env.win, 'perAccountSettings').set(false));
    t(n('turned off: the queue on screen is the one of all'), await listed(env) === B1 &&
      stored(env) === JSON.stringify({ [profileOf('one')]: [video(A1), video(A2)], shared: [video(B1)] }), stored(env));
    await env.choose('one');
    t(n('...for every account'), await listed(env) === B1, await listed(env));
    await inSettings(env, () => setting(env.win, 'perAccountSettings').set(true));
    t(n('...and turned on again it goes along again'), await listed(env) === B1 && stored(env) === JSON.stringify({ [profileOf('one')]: [video(B1)] }), stored(env));
  }
  {
    // Nothing on hand at the switch: what is stored for the new owner is not lost.
    const STORED = { shared: [], [profileOf('one')]: [video(A1)] };
    let env = await boot({}, { storage: { [IDENTITY]: account('one'), [STORE]: JSON.stringify(STORED) } });
    t(n('Settings per account off, and nothing in the queue of all (precondition)'), await listed(env) === '', await listed(env));
    await inSettings(env, () => setting(env.win, 'perAccountSettings').set(true));
    t(n('...turned on: the one the account had before is back'), await listed(env) === A1 && stored(env) === JSON.stringify({ [profileOf('one')]: [video(A1)] }), stored(env));
    env = await boot(PER, { storage: { [IDENTITY]: account('guest'), [STORE]: JSON.stringify({ shared: [video(B1)] }) } });
    await inSettings(env, () => {
      setting(env.win, 'perAccountSettings').set(false);
      // A guest has no key for it.
      setting(env.win, 'shortcut_key_2').pick('Show the queue');
    });
    t(n('...turned off by a guest with no queue: the one of all is back'), await listed(env) === B1 && stored(env) === JSON.stringify({ shared: [video(B1)] }), stored(env));
  }
  {
    // The settings lost, and back from their copy a moment after the start: Settings per account with them.
    const KEY_CONFIG = 'foxtended-configuration';
    const record = JSON.stringify({ shared: [video('sharedvideo')], [profileOf('one')]: [video(A1)] });
    const copy = savedCopy([[KEY_CONFIG, JSON.stringify({ perAccountSettings: true, shortcut_key_2: 'queue_list' })], [`${KEY_CONFIG}::${profileOf('one')}`, JSON.stringify({ shortcut_key_2: 'queue_list' })]]);
    const env = await boot({}, {
      storage: { [IDENTITY]: account('one'), [STORE]: record },
      setup: (w) => { w.localStorage.removeItem(KEY_CONFIG); w.indexedDB = fakeIndexedDB(copy, []); }
    });
    await wait(500);
    t(n('settings back from their copy: the account\'s queue, not the one of all'), await listed(env) === A1 && JSON.stringify(JSON.parse(stored(env)), ['shared', profileOf('one'), 'videoId', 'title']) === record, `${await listed(env)} ${stored(env)}`);
  }

  // ---- The order changed in the list ----
  const HINT = 'Hold OK to move', MOVING = 'Up, Down: move. OK: done';
  // The list open on a queue of `count` videos, named a, b, c. The keys' times as the engine of the TV gives them.
  const moving = async (count = 3, { cfg, opts, open = true } = {}) => {
    const env = await boot(cfg, opts);
    env.add(...'abcdefgh'.slice(0, count).split('').map((c) => c.repeat(11)));
    env.shown = () => env.rows().slice(1).map((row) => row.replace(/\|Title (\w)+/, '$1')).join();
    env.queued = () => (JSON.parse(stored(env))[Object.keys(JSON.parse(stored(env)))[0]] || []).map((v) => v.videoId[0]).join('');
    env.hint = () => env.doc.querySelector('.foxtended-chapter-hint').textContent;
    const start = Date.now();
    env.send = (type, keyCode, repeat = false, at = Date.now()) => trustedKey(env.win, keyCode, env.doc.activeElement || env.doc.body, type,
      { repeat, props: { timeStamp: modern ? at - start : Date.now() } });
    env.down = (keyCode = KEY.OK) => env.send('keydown', keyCode);
    env.again = (keyCode = KEY.OK) => env.send('keydown', keyCode, true);
    env.up = (keyCode = KEY.OK) => env.send('keyup', keyCode);
    // Held as a TV sends it. unmarked: the first repeat and every third after it without evt.repeat, as Chromium 38 does.
    env.hold = async (ms = 700, keyCode = KEY.OK, unmarked = false) => {
      env.down(keyCode);
      for (let at = 450, i = 1; at < ms; at += 120, i++) { await wait(i === 1 ? 450 : 120); env.send('keydown', keyCode, !unmarked || i % 3 !== 1); }
      await wait(120);
      env.up(keyCode);
      await wait(20);
    };
    env.wheel = (deltaY) => env.win.dispatchEvent(new env.win.WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));
    if (open) await env.press(KEY.LIST);
    env.keys.length = 0;
    return env;
  };
  {
    const env = await moving();
    const hints = [env.hint()];
    for (const key of [KEY.UP, KEY.DOWN, KEY.DOWN]) { await env.press(key); hints.push(env.hint()); }
    t(n('how to move a video is said on the videos, not on Clear queue'), hints.join('|') === [HINT, '', HINT, HINT].join('|'), hints.join('|'));
  }
  {
    const env = await moving();
    env.down();
    await wait(100);
    t(n('OK on a video of the list: nothing yet at the press'), env.shown() === '1a*,2b,3c' && env.tv.id === START, `${env.shown()} ${env.tv.id}`);
    env.up();
    await wait(20);
    t(n('...let go it plays'), !env.list() && env.tv.id === 'aaaaaaaaaaa', env.tv.id);
    await wait(600);
    t(n('...with nothing left to come of it'), env.errors.length === 0, env.errors.join(' | '));
    t(n('...and none of it reaches YouTube'), env.keys.length === 0, env.keys.join());
  }
  {
    const env = await moving();
    env.down();
    await wait(490);
    t(n('OK held on a video: not picked up too soon'), env.shown() === '1a*,2b,3c' && env.hint() === HINT, `${env.shown()} ${env.hint()}`);
    await wait(20);
    t(n('...at half a second it is, with the key still down'), env.shown() === '1a*^,2b,3c' && env.hint() === MOVING, `${env.shown()} ${env.hint()}`);
    for (let i = 0; i < 5; i++) { env.again(); await wait(120); }
    env.up();
    await wait(300);
    t(n('...held on and let go it stays picked up, and nothing plays'), env.shown() === '1a*^,2b,3c' && env.tv.id === START, `${env.shown()} ${env.tv.id}`);
    await env.press(KEY.DOWN);
    t(n('Down moves it, the numbers follow'), env.shown() === '1b,2a*^,3c', env.shown());
    await env.press(KEY.DOWN);
    await env.press(KEY.DOWN);
    t(n('...to the end and no further'), env.shown() === '1b,2c,3a*^', env.shown());
    for (let i = 0; i < 4; i++) await env.press(KEY.UP);
    t(n('Up moves it, not past Clear queue'), env.rows()[0] === '|Clear queue' && env.shown() === '1a*^,2b,3c', env.rows().join());
    await env.press(KEY.DOWN);
    t(n('...the queue is as it was until it is put down'), env.queued() === 'abc', env.queued());
    env.down();
    t(n('OK puts it down, at the press'), env.shown() === '1b,2a*,3c' && env.queued() === 'bac' && env.hint() === HINT, `${env.shown()} ${env.queued()} ${env.hint()}`);
    for (const ms of [450, 120, 120, 120]) { await wait(ms); env.again(); }
    env.up();
    await wait(300);
    t(n('...held on it neither plays nor is picked up again'), env.shown() === '1b,2a*,3c' && env.tv.id === START, `${env.shown()} ${env.tv.id}`);
    await env.press(KEY.DOWN);
    t(n('...then Down goes on to the next one'), env.shown() === '1b,2a,3c*', env.shown());
    await env.press(KEY.UP);
    await env.press(KEY.OK);
    t(n('a short OK plays the one moved, not the one that was there'), env.tv.id === 'aaaaaaaaaaa' && env.queued() === 'abc', `${env.tv.id} ${env.queued()}`);
    t(n('...none of these keys reaches YouTube'), env.keys.length === 0, env.keys.join());
    await env.load();
    t(n('...and the others play in their order'), await env.rest() === 'bbbbbbbbbbb,ccccccccccc,recommend01' && env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // Back.
    const env = await moving(4);
    await env.press(KEY.DOWN);
    await env.hold();
    await env.press(KEY.DOWN);
    await env.press(KEY.DOWN);
    t(n('a row moved two places (precondition)'), env.shown() === '1a,2c,3d,4b*^', env.shown());
    await env.hold(1000, KEY.BACK);
    t(n('Back puts it back where it was, held it does not close the list'), env.shown() === '1a,2b*,3c,4d' && env.queued() === 'abcd' && env.hint() === HINT, `${env.shown()} ${env.queued()}`);
    await env.press(KEY.BACK);
    t(n('...a second Back closes it, and YouTube sees neither'), !env.list() && env.keys.length === 0 && env.queued() === 'abcd', env.keys.join());
  }
  for (const [how, close] of [
    ['its key', (env) => env.press(KEY.LIST)],
    ['the page', async (env) => { env.win.location.hash = '#/'; env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE'; await wait(50); }],
    ['the settings', async (env) => { env.win.foxtended_showOptionsPanel(true); await wait(50); }]
  ]) {
    const env = await moving();
    await env.hold();
    await env.press(KEY.DOWN);
    await close(env);
    t(n(`the list closed by ${how} with a row picked up: it stays where it was moved to`), !env.list() && env.queued() === 'bac' && env.tv.id === START, `${env.queued()} ${env.tv.id}`);
    t(n('...also after a restart'), await listed(await again(env)) === 'bbbbbbbbbbb,aaaaaaaaaaa,ccccccccccc');
  }
  {
    // The wheel and the pointer.
    const env = await moving();
    await env.hold();
    env.wheel(100);
    env.wheel(100);
    env.wheel(100);
    t(n('the wheel moves a picked-up row, to the end and no further'), env.shown() === '1b,2c,3a*^', env.shown());
    env.wheel(-100);
    t(n('...and up'), env.shown() === '1b,2a*^,3c', env.shown());
    // The pointer's OK comes with its click; it is not the remote's.
    const row = env.doc.querySelectorAll('.foxtended-chapter-row')[3];
    trustedKey(env.win, KEY.OK, modern ? env.doc.body : row, 'keydown', { isTrusted: modern ? false : undefined });
    row.click();
    trustedKey(env.win, KEY.OK, modern ? env.doc.body : row, 'keyup', { isTrusted: modern ? false : undefined });
    t(n('a click on a row puts the picked-up one down where it is, and plays nothing'), env.shown() === '1b,2a*,3c' && env.queued() === 'bac' && env.tv.id === START, `${env.shown()} ${env.queued()} ${env.tv.id}`);
    env.doc.querySelectorAll('.foxtended-chapter-row')[1].click();
    await wait(20);
    t(n('...the next click plays the one that is there now'), !env.list() && env.tv.id === 'bbbbbbbbbbb' && env.queued() === 'bac', `${env.tv.id} ${env.queued()}`);
  }
  for (const [name, move] of [['Down', (env) => env.press(KEY.DOWN)], ['the wheel', (env) => env.wheel(100)]]) {
    const env = await moving();
    env.down();
    await wait(200);
    await move(env);
    await wait(500);
    env.up();
    await wait(50);
    t(n(`${name} with OK down: the next one is selected, and OK neither plays nor picks up`), env.shown() === '1a,2b*,3c' && env.tv.id === START, `${env.shown()} ${env.tv.id}`);
  }
  {
    // Chromium 38 leaves evt.repeat off now and then.
    const env = await moving();
    await env.hold(4000, KEY.OK, true);
    t(n('held for long, some repeats not marked as such: picked up once'), env.shown() === '1a*^,2b,3c' && env.tv.id === START, `${env.shown()} ${env.tv.id}`);
    await env.hold(4000, KEY.OK, true);
    t(n('...and put down once'), env.shown() === '1a*,2b,3c' && env.hint() === HINT && env.tv.id === START, env.shown());
  }
  {
    // A release that never comes.
    const env = await moving();
    env.down();
    await wait(1700);
    t(n('a release that is lost: picked up'), env.shown() === '1a*^,2b,3c', env.shown());
    await env.press(KEY.DOWN);
    await env.press(KEY.OK);
    t(n('...the next OK puts it down'), env.shown() === '1b,2a*,3c' && env.queued() === 'bac', env.shown());
    env.down();
    env.win.dispatchEvent(new env.win.Event('blur'));
    await wait(1200);
    t(n('the app left with OK down: nothing is picked up'), env.shown() === '1b,2a*,3c' && env.errors.length === 0, `${env.shown()} ${env.errors.join()}`);
    env.again();
    env.up();
    await wait(600);
    t(n('...nor does the rest of that press do anything'), env.shown() === '1b,2a*,3c' && env.tv.id === START, `${env.shown()} ${env.tv.id}`);
    await env.press(KEY.OK);
    t(n('...the next press plays'), env.tv.id === 'aaaaaaaaaaa', env.tv.id);
  }
  // A busy page reads press and release at once; only their times tell how long the key was down, and Chromium 38 has none.
  for (const [ms, held] of [[400, false], [600, modern]]) {
    const env = await moving();
    const at = Date.now();
    env.send('keydown', KEY.OK, false, at);
    env.send('keyup', KEY.OK, false, at + ms);
    await wait(700);
    t(n(`the page busy, OK down for ${ms} ms: ${held ? 'picked up' : 'plays'}`), held ? env.shown() === '1a*^,2b,3c' && env.tv.id === START : !env.list() && env.tv.id === 'aaaaaaaaaaa', `${env.shown()} ${env.tv.id}`);
  }
  {
    // Its timer late, before the release that waits to be read.
    const env = await moving();
    const at = Date.now(), clock = env.win.Date.now;
    env.down();
    await wait(490);
    env.win.Date.now = () => clock() + 1000;
    await wait(20);
    env.send('keyup', KEY.OK, false, at + 150);
    env.win.Date.now = clock;
    await wait(200);
    t(n('the page busy as the time is up: a short OK still plays'), !env.list() && env.tv.id === 'aaaaaaaaaaa', `${env.shown()} ${env.tv.id}`);
  }
  {
    // OK down since before the list opened.
    const env = await moving(3, { open: false });
    env.down();
    await wait(450);
    env.again();
    await env.press(KEY.LIST);
    for (let i = 0; i < 6; i++) { env.again(); await wait(120); }
    env.up();
    await wait(50);
    t(n('OK held since before the list opened neither plays nor picks up'), env.shown() === '1a*,2b,3c' && env.tv.id === START, `${env.shown()} ${env.tv.id}`);
    await env.press(KEY.OK);
    t(n('...its next press plays'), env.tv.id === 'aaaaaaaaaaa', env.tv.id);
  }
  for (const wait1 of [200, 600]) {
    // The page goes with OK down: the tile below gets nothing of it.
    const env = await moving();
    env.down();
    await wait(wait1);
    env.win.location.hash = '#/';
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await wait(50);
    for (let i = 0; i < 5; i++) { env.again(); await wait(120); }
    env.up();
    await wait(50);
    t(n(`the list gone with OK down for ${wait1} ms: YouTube gets nothing of it, and nothing plays`), !env.list() && env.keys.length === 0 && env.tv.id === START && env.errors.length === 0,
      `${env.keys.join()} ${env.tv.id} ${env.errors.join()}`);
    await env.press(KEY.OK);
    t(n('...the next OK is YouTube\'s again'), env.keys.join() === 'keydown 13,keyup 13', env.keys.join());
  }
  {
    // Another key closes the list with OK down.
    const env = await moving();
    env.down();
    await wait(200);
    await env.press(KEY.LIST);
    for (let i = 0; i < 5; i++) { env.again(); await wait(120); }
    env.up();
    await wait(50);
    t(n('the list closed by its key with OK down: YouTube gets nothing of the two, and nothing plays'), !env.list() && env.keys.length === 0 && env.tv.id === START, `${env.keys.join()} ${env.tv.id}`);
  }
  {
    const env = await moving();
    env.down();
    await wait(200);
    for (let i = 0; i < 2; i++) await env.press(KEY.LIST);
    for (let i = 0; i < 3; i++) { env.again(); await wait(120); }
    env.up();
    await wait(50);
    t(n('the list closed and opened again with OK down: that OK neither plays nor picks up'), env.shown() === '1a*,2b,3c' && env.tv.id === START && env.keys.length === 0, `${env.shown()} ${env.tv.id} ${env.keys.join()}`);
  }
  for (const [name, release] of [['OK down', (env) => env.up()], ['an OK before it whose release was lost', () => { }]]) {
    // Back's repeats would leave the page.
    const env = await moving();
    env.down();
    await wait(200);
    await env.press(KEY.DOWN);
    if (name !== 'OK down') await wait(1200);
    await env.hold(1000, KEY.BACK);
    release(env);
    t(n(`Back held with ${name}: the list closes, and YouTube gets nothing of either`), !env.list() && env.keys.length === 0 && env.tv.id === START && env.errors.length === 0, `${env.keys.join()} ${env.tv.id}`);
    for (const key of [KEY.BACK, KEY.OK]) { await wait(1200); await env.press(key); }
    t(n('...the next Back and OK are YouTube\'s again'), env.keys.join() === `keydown ${KEY.BACK},keyup ${KEY.BACK},keydown 13,keyup 13`, env.keys.join());
  }
  {
    // One video: nothing to move, so OK acts at the press as in any other list.
    const env = await moving(1);
    t(n('one video: no word of moving'), env.hint() === '', env.hint());
    env.down();
    await wait(20);
    t(n('...OK plays it at the press'), !env.list() && env.tv.id === 'aaaaaaaaaaa', env.tv.id);
    env.up();
    t(n('...and YouTube gets no release'), env.keys.length === 0, env.keys.join());
  }
  {
    // The queue changes while a row is picked up.
    const env = await moving(4);
    env.state(1);
    await env.hold();
    await env.press(KEY.DOWN);
    await env.press(KEY.DOWN);
    env.add('eeeeeeeeeee');
    await env.press(KEY.OK);
    t(n('one added while a row was picked up keeps its place at the end'), env.queued() === 'bcade', env.queued());
    await env.press(KEY.DOWN);
    await env.hold();
    for (let i = 0; i < 2; i++) await env.press(KEY.UP);
    t(n('another one picked up (precondition)'), env.shown() === '1b,2d*^,3c,4a', env.shown());
    t(n('the video ends meanwhile: the next one plays'), await env.end() === 'bbbbbbbbbbb', env.tv.id);
    t(n('...the list goes, and the others are as they were moved'), !env.list() && env.queued() === 'dcae', env.queued());
  }
  {
    // Another account's queue holds the same videos in an order of its own. Which account it is shows a moment after the page.
    const env = await moving(3, { cfg: PER, opts: { hash: '#/', storage: { [IDENTITY]: account('one'), [STORE]: JSON.stringify({ [profileOf('two')]: ['c', 'b', 'a'].map((c) => video(c.repeat(11))) }) } }, open: false });
    await env.choose('one');
    env.win.localStorage.setItem(IDENTITY, account('two'));
    await env.press(KEY.LIST);
    await env.hold();
    await env.press(KEY.DOWN);
    t(n('the list of the account before, a row of it moved (precondition)'), env.shown() === '1b,2a*^,3c', env.shown());
    await wait(1500);
    t(n('...the account known: the list goes, and its queue is as it was'), !env.list() && await listed(env) === 'ccccccccccc,bbbbbbbbbbb,aaaaaaaaaaa', await listed(env));
    await env.choose('one');
    t(n('...and so is the first one\'s'), await listed(env) === 'aaaaaaaaaaa,bbbbbbbbbbb,ccccccccccc', await listed(env));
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
