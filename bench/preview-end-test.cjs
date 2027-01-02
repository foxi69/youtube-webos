/**
 * Preview opens the video (mute-previews.js), in the bundle: YouTube's timer goes on behind a window of
 * the app, so the preview ends there; and a video that was opened does not open again by itself once the
 * viewer is back on it.
 *
 * Usage: node bench/preview-end-test.cjs [bundle] [legacy|modern]
 */
const { createReporter, flavorFromArgs, bootPage, trustedKey, wait, stepTime } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const { t, run } = createReporter();
stepTime();
const START = Date.now();
const n = (s) => `${modern ? 'modern' : 'legacy'}: ${s}`;

async function boot(cfg, page = 'BROWSE', storage = {}) {
  const instance = { resolveCommand: () => 'original' };
  const { win, doc, errors } = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_' + page,
    inner: '<button id="plain"></button><ytlr-overlay-panel-renderer><button id="play"></button></ytlr-overlay-panel-renderer><ytlr-playback-preview id="one" tabindex="0"><i tabindex="0"></i></ytlr-playback-preview>' +
      '<ytlr-playback-preview id="two" tabindex="0"></ytlr-playback-preview><div id="ytlr-player__player-container-player"><video></video></div>',
    url: 'https://www.youtube.com/tv#/',
    ignoreNavigation: true,
    config: Object.assign({
      enableAdBlock: false, enableAutoLogin: false, enableSponsorBlock: false, enableDeArrow: false, enableReturnYouTubeDislike: false,
      thumbnailQuality: 'off', checkForUpdates: false, showWhatsNew: false, shortcut_outside_blue: 'queue_list'
    }, cfg),
    fetch: 'pending',
    storage,
    setup: (w) => { w.performance.now = () => Date.now() - START; w._yttv = { resolver: Object.assign(function Resolver() { }, { instance }) }; }
  });
  const video = doc.querySelector('video'), player = video.parentNode;
  let paused = true, stops = 0;
  Object.defineProperty(video, 'paused', { get: () => paused });
  player.stopVideo = () => { stops++; paused = true; };
  await wait(300);
  return {
    win, doc, errors, player,
    /** YouTube starts a preview: how often it was ended in the event itself. */
    play() { const before = stops; paused = false; video.dispatchEvent(new win.Event('playing')); return stops - before; },
    pause() { paused = true; },
    /** How often a preview was ended since the last look. */
    async ended() { await wait(20); const now = stops; stops = 0; return now; },
    settings: async (open) => { win.foxtended_showOptionsPanel(open); await wait(600); }, // not closed again in the first half second
    queue: (id) => win._yttv.resolver.instance.resolveCommand({ playlistEditEndpoint: { foxtendedAction: { action: 'addToQueue', params: { videoId: id, title: 'Title ' + id } } } }),
    key: (code) => { trustedKey(win, code); trustedKey(win, code, undefined, 'keyup'); },
    async page(name) { doc.body.className = 'WEB_PAGE_TYPE_' + name; await wait(20); }
  };
}

async function windows() {
  for (const time of [5, true]) {
    const env = await boot({ previewsOpenVideo: time });
    env.play();
    let got = await env.ended();
    t(n(`${time}, a preview with no window over it: plays on`), got === 0, got);
    await env.settings(true);
    got = await env.ended();
    t(n(`${time}, the settings opened over it: it ends`), got === 1, got);
    const inside = env.play();
    got = await env.ended();
    t(n(`${time}, one that starts behind them: ends, after YouTube's own part of the event`), inside === 0 && got === 1, `${inside} ${got}`);
    await env.settings(false);
    env.play();
    got = await env.ended();
    t(n(`${time}, one after they closed: plays on`), got === 0, got);
    env.pause();
    await env.settings(true);
    got = await env.ended();
    t(n(`${time}, nothing plays as they open: nothing is ended`), got === 0, got);
    t(n(`${time}: no page errors`), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    const env = await boot({ previewsOpenVideo: false });
    env.play();
    await env.settings(true);
    env.play();
    const got = await env.ended();
    t(n('Off: the preview plays on behind the settings, as YouTube opens nothing'), got === 0 && env.errors.length === 0, got);
  }
  for (const page of ['WATCH', 'SHORTS']) {
    const env = await boot({ previewsOpenVideo: 5 }, page);
    env.play();
    await env.settings(true);
    env.play();
    let got = await env.ended();
    t(n(`${page}: what plays there is no preview, and plays on behind the settings`), got === 0, got);
    await env.page('BROWSE');
    env.play();
    got = await env.ended();
    t(n('...on Home behind them: it ends'), got === 1 && env.errors.length === 0, got);
  }
  {
    const env = await boot({ previewsOpenVideo: 5 });
    env.queue('aaaaaaaaaaa');
    env.play();
    await env.ended();
    env.key(406);
    let got = await env.ended();
    t(n('Show the queue over a preview: it ends'), got === 1 && !!env.doc.querySelector('.foxtended-chapter-list'), got);
    env.play();
    got = await env.ended();
    t(n('...one that starts behind the list too'), got === 1, got);
    await wait(1000); // no double press
    env.key(406);
    await wait(50);
    env.play();
    got = await env.ended();
    t(n('...the list closed: a preview plays on'), got === 0 && !env.doc.querySelector('.foxtended-chapter-list'), got);
    t(n('the queue: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  for (const time of [5, false]) {
    // After an update: a window that comes by itself, once the remote is still and no other one is open.
    const env = await boot({ previewsOpenVideo: time, showWhatsNew: true }, 'BROWSE', { 'foxtended-seen-version': '0.9.1' });
    const there = () => !!env.doc.querySelector('.foxtended-dialog-backdrop');
    env.queue('aaaaaaaaaaa');
    env.key(406);
    await wait(20000);
    t(n(`${time}, What's new: waits while the queue is open`), !there() && !!env.doc.querySelector('.foxtended-chapter-list'));
    env.key(406);
    await wait(100);
    env.play();
    let got = await env.ended();
    t(n(`${time}, ...a preview plays`), got === 0 && !there(), got);
    await wait(20000);
    got = await env.ended();
    t(n(`${time}, ...it comes: the preview ${time ? 'ends' : 'plays on'}`), there() && got === (time ? 1 : 0), `${there()} ${got}`);
    env.play();
    got = await env.ended();
    t(n(`${time}, ...one that starts behind it ${time ? 'too' : 'plays on too'}`), got === (time ? 1 : 0) && env.errors.length === 0, `${got} ${env.errors.join(' | ')}`);
  }
  {
    // A player without the call, or none.
    const env = await boot({ previewsOpenVideo: 5 });
    delete env.player.stopVideo;
    env.play();
    await env.settings(true);
    env.player.removeAttribute('id');
    env.play();
    await wait(20);
    t(n('a player that cannot be stopped, or none: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
}

async function wayBack() {
  // What the commands of the two tiles hold once `page` opened with `focus` on.
  const opened = async (cfg, page, focus, commands) => {
    const env = await boot(cfg);
    const made = commands || [0, 1].map(() => ({ autotransitionDelayMs: 5000, forceSeamlessAutotransition: true }));
    ['one', 'two'].forEach((id, i) => { env.doc.getElementById(id).__instance = { props: { data: made[i] } }; });
    for (const id of [].concat(focus)) env.doc.querySelector(id).focus();
    const before = JSON.stringify(made.map((c) => c && Object.keys(c).map((k) => c[k])));
    await env.page(page);
    return { before, after: JSON.stringify(made.map((c) => c && Object.keys(c).map((k) => c[k]))), errors: env.errors.join(' | '), env };
  };
  const BOTH = '[[5000,true],[5000,true]]';
  for (const page of ['WATCH', 'SHORTS']) {
    const got = await opened({ previewsOpenVideo: 5 }, page, '#one');
    t(n(`${page} opened from a tile: that one opens nothing by itself after it, the one beside it does`),
      got.before === BOTH && got.after === '[[-1,false],[5000,true]]' && !got.errors, `${got.before} ${got.after} ${got.errors}`);
  }
  let got = await opened({ previewsOpenVideo: true }, 'WATCH', ['#one', '#two']);
  t(n('40 s, the focus gone on to the other tile: that one'), got.after === '[[5000,true],[-1,false]]', got.after);
  got = await opened({ previewsOpenVideo: 5 }, 'WATCH', '#one i');
  t(n('the focus on a part of the tile: the tile'), got.after === '[[-1,false],[5000,true]]', got.after);
  got = await opened({ previewsOpenVideo: 5 }, 'WATCH', ['#one', '#plain']);
  t(n('the focus gone on to a button: neither'), got.after === BOTH, got.after);
  got = await opened({ previewsOpenVideo: 5 }, 'WATCH', ['#one', '#play']);
  t(n("Play in the tile's menu, held OK: the tile"), got.after === '[[-1,false],[5000,true]]', got.after);
  got = await opened({ previewsOpenVideo: 5 }, 'SEARCH', '#one');
  t(n('another page with previews: neither'), got.after === BOTH, got.after);
  await got.env.page('WATCH');
  t(n('Off: neither'), (await opened({ previewsOpenVideo: false }, 'WATCH', '#one')).after === BOTH);
  got = await opened({ previewsOpenVideo: 5 }, 'WATCH', '#one', [{ forceSeamlessAutotransition: true }, {}]);
  t(n('a preview without a time gets none'), got.after === '[[true],[]]' && !got.errors, got.after);
  got = await opened({ previewsOpenVideo: 5 }, 'WATCH', ['#one', '#two'], [{ autotransitionDelayMs: 5000, forceSeamlessAutotransition: true }, undefined]);
  t(n('a tile whose data is not there: nothing breaks, the last one is let go'), got.after === '[[5000,true],null]' && !got.errors, `${got.after} ${got.errors}`);
  {
    const env = await boot({ previewsOpenVideo: 5 });
    env.doc.getElementById('one').focus();
    await env.page('WATCH');
    t(n('a tile YouTube has not filled yet: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
}

run(async () => {
  await windows();
  await wayBack();
});
