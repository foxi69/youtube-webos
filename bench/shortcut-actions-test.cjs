/**
 * The shortcut actions in the bundle: a key press of the remote (a number or a
 * colour key bound to an action), what the action does on the page, and where
 * it does nothing (a player action on the home screen, a held key, a key typed
 * into a text box).
 *
 *   node bench/shortcut-actions-test.cjs <bundle> [legacy|modern]
 *
 * The player's buttons are stand-ins with the TV app's shape (a
 * ytlr-button-renderer whose __instance carries its data), and a click on one
 * is counted. The sleep timer's and the keep-alive's long timers are held by
 * the test and run when it says.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, setting, trustedKey, wait, stepTime, until } = require('./harness.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();
const code = readBundle();

const KEY = { RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406, UP: 38, BACK: 461 };
const digit = (n) => 48 + n;
const VIDEO_ID = 'abcdefghijk';

const { t, run } = createReporter();
stepTime();

// Which number key runs which action in these tests.
const BINDINGS = {
  shortcut_key_1: 'toggle_comments',
  shortcut_key_2: 'toggle_description',
  shortcut_key_3: 'save_to_playlist',
  shortcut_key_4: 'toggle_subs',
  shortcut_key_6: 'jump_to_live',
  shortcut_key_7: 'sleep_timer',
  shortcut_key_8: 'audio_only',
  shortcut_key_9: 'refresh_page',
  shortcut_key_0: 'sb_skip_prev',
  shortcut_key_yellow: 'play_pause'
};
const K = { comments: 1, description: 2, save: 3, subs: 4, live: 6, sleep: 7, audio: 8, refresh: 9, sbPrev: 0 };

/**
 * The bundle on a watch page (or `opts.page`), with `opts.html` beside the
 * player. Timers of a minute or more are held in `long` instead of running.
 */
async function boot(cfg = {}, opts = {}) {
  const warnings = [];
  const page = opts.page || 'WEB_PAGE_TYPE_WATCH';
  const { win, errors, evaluate } = bootPage({
    code,
    bodyClass: page,
    inner: `\n    <div id="ytlr-player__player-container-player"><video></video></div>${opts.html || ''}`,
    url: page === 'WEB_PAGE_TYPE_WATCH' ? `https://www.youtube.com/tv#/watch?v=${VIDEO_ID}` : 'https://www.youtube.com/tv#/',
    ignoreNavigation: true,
    console: { warn: (...args) => warnings.push(args.map(String).join(' ')) },
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      enableDeArrow: false, thumbnailQuality: 'off', enableAutoLogin: false,
      checkForUpdates: false, showWhatsNew: false
    }, BINDINGS, cfg),
    fetch: 'pending',
    evaluate: false
  });
  // The long timers (the sleep timer, the blackout's keep-alive), held.
  const long = [];
  let nextId = 1e6;
  const realTimeout = win.setTimeout.bind(win), realClearTimeout = win.clearTimeout.bind(win);
  const realInterval = win.setInterval.bind(win), realClearInterval = win.clearInterval.bind(win);
  const holdOr = (real, kind) => (fn, ms, ...args) => {
    if (ms >= 60000) { long.push({ fn, ms, kind, id: ++nextId }); return nextId; }
    return real(fn, ms, ...args);
  };
  const dropOr = (real) => (id) => {
    const i = long.findIndex((h) => h.id === id);
    if (i !== -1) long.splice(i, 1); else real(id);
  };
  win.setTimeout = holdOr(realTimeout, 'timeout');
  win.setInterval = holdOr(realInterval, 'interval');
  win.clearTimeout = dropOr(realClearTimeout);
  win.clearInterval = dropOr(realClearInterval);

  // The <video>: paused or playing, and what was asked of it.
  const video = win.document.querySelector('video');
  // jumps: every place it was sent to. seeking: a seek still on its way, as the test says.
  const vs = { paused: false, time: 100, duration: 600, plays: 0, pauses: 0, seekable: null, seeking: false, jumps: [] };
  Object.defineProperties(video, {
    paused: { configurable: true, get: () => vs.paused },
    seeking: { configurable: true, get: () => vs.seeking },
    currentTime: { configurable: true, get: () => vs.time, set: (v) => { vs.time = v; vs.jumps.push(v); } },
    duration: { configurable: true, get: () => vs.duration },
    seekable: { configurable: true, get: () => vs.seekable },
    play: { configurable: true, value: () => { vs.paused = false; vs.plays++; return win.Promise.resolve(); } },
    pause: { configurable: true, value: () => { vs.paused = true; vs.pauses++; } }
  });

  // The keys the bundle sends itself, and when each was sent (Date.now()).
  const sent = [];
  const sentAt = [];
  win.document.addEventListener('keydown', (e) => { if (e.__foxtendedSynthetic) { sent.push(e.keyCode); sentAt.push(Date.now()); } });

  evaluate();
  // The Return YouTube Dislike handler is made 0.5 s after the page.
  await wait(opts.settle || 600);

  const container = () => win.document.querySelector('.foxtended-notification-container');
  const toasts = () => (container() || {}).textContent || '';
  // Each press starts with no message on screen: the text after it is its own.
  const clearToasts = () => { const c = container(); if (c) while (c.firstChild) c.removeChild(c.firstChild); };
  // One press of a remote key on what has the focus, then a wait past the
  // shortcut's debounce. Returns whether the keydown was taken
  // (preventDefault). `only`: 'keydown' or 'keyup' for half a press.
  const press = async (keyCode, init = {}, only = null) => {
    clearToasts();
    const target = win.document.activeElement || win.document.body;
    let taken = false;
    for (const type of ['keydown', 'keyup']) {
      if (only && only !== type) continue;
      const e = trustedKey(win, keyCode, target, type, type === 'keydown' ? init : {});
      if (type === only || type === 'keydown') taken = e.defaultPrevented;
    }
    await wait(opts.gap || 120);
    return taken;
  };
  const backs = () => sent.filter((c) => c === KEY.BACK).length;
  // A stand-in for one of the player's buttons: its renderer carries `data`
  // as the TV app's component does; clicks on it are counted.
  const clicks = [];
  const playerButton = (data, name) => {
    let actions = win.document.querySelector('ytlr-player-actions-container');
    if (!actions) {
      actions = win.document.createElement('ytlr-player-actions-container');
      win.document.querySelector('ytlr-app').appendChild(actions);
    }
    const renderer = win.document.createElement('ytlr-button-renderer');
    renderer.__instance = { props: { data } };
    const button = win.document.createElement('yt-button-container');
    button.addEventListener('click', () => clicks.push(name));
    renderer.appendChild(button);
    actions.appendChild(renderer);
    return button;
  };
  const byHtml = (selector, name) => {
    const el = win.document.querySelector(selector);
    el.addEventListener('click', () => clicks.push(name));
    return el;
  };
  return { win, doc: win.document, errors, warnings, clearToasts, video, vs, long, sent, sentAt, backs, toasts, press, clicks, playerButton, byHtml };
}

// Holds the page's timeouts of exactly `ms`, so the test decides when they run:
// `count()` of those waiting, `run()` runs them.
function holdTimeouts(env, ms) {
  const held = new Map();
  let next = 5e6;
  const realSet = env.win.setTimeout, realClear = env.win.clearTimeout;
  env.win.setTimeout = (fn, delay, ...args) => {
    if (delay !== ms) return realSet(fn, delay, ...args);
    held.set(++next, () => fn(...args));
    return next;
  };
  env.win.clearTimeout = (id) => { if (!held.delete(id)) realClear(id); };
  return {
    count: () => held.size,
    run: () => { const jobs = [...held.values()]; held.clear(); jobs.forEach((f) => { f(); }); },
    // The oldest held timer alone.
    runFirst: () => { const [id, f] = held.entries().next().value; held.delete(id); f(); }
  };
}

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;
  const D = digit;

  // ---- A bound key reaches no other listener on window ----
  // YouTube's key handler sits on window in the capture phase, after the
  // mod's: stopPropagation() alone does not keep a key from it.
  {
    const env = await boot({}, { gap: 20 });
    const got = [];
    env.win.addEventListener('keydown', (e) => got.push(e.keyCode), true);
    await env.press(KEY.YELLOW); // Play/Pause
    await env.press(D(K.comments)); // a bound number key
    await env.press(KEY.UP); // not a bound key
    const watched = [KEY.YELLOW, D(K.comments), KEY.UP];
    const seen = got.filter((c) => watched.indexOf(c) !== -1);
    t(n('a bound colour or number key reaches no later window listener; an unbound key still does'),
      JSON.stringify(seen) === JSON.stringify([KEY.UP]), JSON.stringify(seen));
  }

  // ---- Toggle Comments ----
  {
    const env = await boot();
    const button = env.playerButton({ icon: { iconType: 'COMMENT' } }, 'comments');
    // The TV's component handles the press too: its onSelect is called as well.
    let selected = 0;
    button.__instance = { onSelect: (e) => { if (e.target === button) selected++; } };
    const taken = await env.press(D(K.comments));
    t(n('comments: the key is taken'), taken === true);
    t(n('comments: the player\'s comments button (found by its icon) is pressed'),
      env.clicks.join() === 'comments' && selected === 1, env.clicks.join() + ' onSelect ' + selected);
    t(n('...and no Back is sent'), env.backs() === 0, env.sent.join());
    button.setAttribute('aria-pressed', 'true');
    await env.press(D(K.comments));
    t(n('comments open: the key sends Back to close them'), env.backs() === 1 && env.clicks.length === 1,
      `backs ${env.backs()} clicks ${env.clicks.join()}`);
    t(n('comments: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // A Short's own row: the heart first, then the comments.
    const button = '<ytlr-button-view-model><yt-button-container></yt-button-container></ytlr-button-view-model>';
    const env = await boot({}, { html: `<ytlr-reel-action-bar-view-model>${button}${button}</ytlr-reel-action-bar-view-model>` });
    ['EMPTY_HEART', 'COMMENT'].forEach((iconName, i) => {
      const el = env.doc.querySelectorAll('ytlr-button-view-model')[i];
      el.__instance = { props: { data: { iconName } } };
      el.firstChild.addEventListener('click', () => env.clicks.push(iconName));
    });
    await env.press(D(K.comments));
    t(n('comments on a Short: its own button is pressed'), env.clicks.join() === 'COMMENT' && env.toasts() === '', env.clicks.join() + ' ' + env.toasts());
  }
  {
    // Found by the panel it opens, as its icon is a new one.
    const env = await boot();
    env.playerButton({ icon: { iconType: 'LIKE' } }, 'like');
    env.playerButton({ command: { changeEngagementPanelVisibilityAction: { targetId: 'comment-item-section' } } }, 'comments');
    await env.press(D(K.comments));
    t(n('comments: found by the panel it opens, not the button before it'), env.clicks.join() === 'comments', env.clicks.join());
  }
  {
    // An old layout: the button by its label.
    const env = await boot({}, { html: '<yt-button-container aria-label="Comments"></yt-button-container>' });
    env.byHtml('yt-button-container[aria-label="Comments"]', 'comments');
    await env.press(D(K.comments));
    t(n('comments: an old layout\'s button found by its label'), env.clicks.join() === 'comments', env.clicks.join());
  }
  {
    const env = await boot({}, { html: '<ytlr-engagement-panel-section-list-renderer></ytlr-engagement-panel-section-list-renderer>' });
    env.playerButton({ icon: { iconType: 'COMMENT' } }, 'comments');
    await env.press(D(K.comments));
    t(n('comments: with a side panel open the key closes it (Back)'), env.backs() === 1 && env.clicks.length === 0,
      `backs ${env.backs()} clicks ${env.clicks.join()}`);
  }
  {
    const env = await boot({}, { html: '<ytlr-live-chat-toggle-button><yt-button-container></yt-button-container></ytlr-live-chat-toggle-button>' });
    const chat = env.byHtml('ytlr-live-chat-toggle-button yt-button-container', 'chat');
    chat.addEventListener('click', () => chat.setAttribute('aria-pressed', chat.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'));
    await env.press(D(K.comments));
    await wait(200);
    t(n('a live stream: the live chat button is pressed instead'), env.clicks.join() === 'chat', env.clicks.join());
    t(n('...and a toast says it is on'), /Live Chat: ON/.test(env.toasts()), env.toasts());
    await env.press(D(K.comments));
    await wait(200);
    t(n('...pressed again: off, with no Back'), /Live Chat: OFF/.test(env.toasts()) && env.backs() === 0 &&
      env.clicks.length === 2, env.toasts());
  }
  {
    // Live chat on Hidden: its button is gone; after Like, where some layouts have the comments, comes Save.
    const env = await boot({ hideLiveChat: true }, { html: '<ytlr-redux-connect-ytlr-like-button-renderer></ytlr-redux-connect-ytlr-like-button-renderer><ytlr-button-renderer><ytlr-button></ytlr-button></ytlr-button-renderer>' });
    env.byHtml('ytlr-button', 'save');
    const stream = (videoId, page = { conversationBar: { liveChatRenderer: {} } }) => env.win.JSON.parse(JSON.stringify({
      responseContext: { _pad: 'z'.repeat(600) }, currentVideoEndpoint: { watchEndpoint: { videoId } },
      contents: { singleColumnWatchNextResults: page }
    }));
    stream('otherstream');
    stream(VIDEO_ID, {});
    await env.press(D(K.comments));
    t(n('precondition: with no chat taken out of this video the button there is pressed'), env.clicks.join() === 'save' && env.toasts() === '', env.clicks.join() + ' ' + env.toasts());
    stream(VIDEO_ID);
    await env.press(D(K.comments));
    t(n('a live stream with Live chat on Hidden: a message says so, and no button is pressed'),
      env.toasts() === 'Live chat is hidden in the settings' && env.clicks.join() === 'save' && env.backs() === 0, env.toasts() + ' ' + env.clicks.join());
    // YouTube asks for the next video's page before this one ends.
    stream('nextstream1');
    await env.press(D(K.comments));
    t(n('...also after the answer of the next stream has come'), env.toasts() === 'Live chat is hidden in the settings' && env.clicks.join() === 'save', env.toasts());
    // 50 of them are kept in mind.
    for (let i = 10; i < 58; i++) stream('laterstre' + i);
    await env.press(D(K.comments));
    const near = env.toasts();
    for (let i = 58; i < 60; i++) stream('laterstre' + i);
    await env.press(D(K.comments));
    t(n('...of the last 50 streams, not of one opened before those'), near === 'Live chat is hidden in the settings' && env.toasts() === '' && env.clicks.join() === 'save,save', `${near} | ${env.toasts()} ${env.clicks.join()}`);
    env.clicks.length = 1;
    stream(VIDEO_ID);
    // Set back to Shown over the stream: its chat comes with the next video.
    const hidden = async (on) => {
      setting(env.win, 'hideLiveChat').set(on);
      await wait(600); // the settings do not close in their first half second
      env.win.foxtended_showOptionsPanel(false);
    };
    await hidden(false);
    await env.press(D(K.comments));
    t(n('...set back to Shown: it comes with the next video'), env.toasts() === 'Live chat comes with the next video' && env.clicks.join() === 'save', env.toasts() + ' ' + env.clicks.join());
    await hidden(true);
    // The same stream opened again with Live chat on Shown has its button.
    env.doc.querySelector('ytlr-button').remove();
    const toggle = env.doc.querySelector('ytlr-app').appendChild(env.doc.createElement('ytlr-live-chat-toggle-button'));
    toggle.appendChild(env.doc.createElement('yt-button-container'));
    env.byHtml('ytlr-live-chat-toggle-button yt-button-container', 'chat');
    await env.press(D(K.comments));
    await wait(300); // its message comes a quarter of a second after the press
    t(n('...opened again with its chat: the button of the chat is pressed'), env.clicks.join() === 'save,chat' && env.toasts() === 'Live Chat: OFF', env.clicks.join() + ' ' + env.toasts());
    toggle.remove();
    await env.press(D(K.comments));
    t(n('...and without that button the message is there again'), env.toasts() === 'Live chat is hidden in the settings' && env.clicks.join() === 'save,chat', env.toasts());
    // With comments beside the chat they open, however their button is known.
    const labelled = env.doc.querySelector('ytlr-app').appendChild(env.doc.createElement('yt-button-container'));
    labelled.setAttribute('aria-label', 'Comments');
    env.byHtml('yt-button-container', 'labelled');
    await env.press(D(K.comments));
    t(n('...with a button labelled Comments: that one'), env.clicks.join() === 'save,chat,labelled' && env.toasts() === '', env.clicks.join() + ' ' + env.toasts());
    labelled.remove();
    env.playerButton({ icon: { iconType: 'COMMENT' } }, 'comments');
    await env.press(D(K.comments));
    t(n('...with one known by its icon: that one'), env.clicks.join() === 'save,chat,labelled,comments' && env.toasts() === '', env.clicks.join() + ' ' + env.toasts());
    t(n('live chat hidden: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    const env = await boot();
    await env.press(D(K.comments));
    t(n('no comments button: "Comments Unavailable"'), /Comments Unavailable/.test(env.toasts()) && env.backs() === 0, env.toasts());
  }

  // ---- Toggle Description ----
  {
    const env = await boot();
    env.playerButton({ icon: { iconType: 'COMMENT' } }, 'comments');
    env.playerButton({ command: { changeEngagementPanelVisibilityAction: { targetId: 'video-description-ep-identifier' } } }, 'description');
    let rydChecks = 0;
    env.win.returnYouTubeDislike = { observeBodyForPanel: () => { rydChecks++; }, destroy() { } };
    await env.press(D(K.description));
    t(n('description: the player\'s description button is pressed'), env.clicks.join() === 'description', env.clicks.join());
    await wait(350);
    t(n('...and Return YouTube Dislike looks for the panel it opens'), rydChecks === 1, String(rydChecks));
    env.doc.querySelectorAll('yt-button-container')[1].setAttribute('aria-selected', 'true');
    await env.press(D(K.description));
    t(n('description open: the key closes it (Back)'), env.backs() === 1 && env.clicks.length === 1, `backs ${env.backs()}`);
    t(n('description: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // The English label of an older layout.
    const env = await boot({}, { html: '<ytlr-button-renderer><yt-button-container><yt-formatted-string class="XGffTd OqGroe">Description</yt-formatted-string></yt-button-container></ytlr-button-renderer>' });
    env.byHtml('yt-button-container', 'description');
    await env.press(D(K.description));
    t(n('description: an old layout\'s button found by its label'), env.clicks.join() === 'description', env.clicks.join());
  }
  {
    // The label in another language: the first text button, remembered.
    const env = await boot({}, { html: '<ytlr-button-renderer><yt-button-container><yt-formatted-string class="XGffTd OqGroe">Leírás</yt-formatted-string></yt-button-container></ytlr-button-renderer>' });
    const button = env.byHtml('yt-button-container', 'description');
    await env.press(D(K.description));
    t(n('description: a label in another language, the text button is pressed'), env.clicks.join() === 'description', env.clicks.join());
    button.setAttribute('aria-pressed', 'true');
    await env.press(D(K.description));
    t(n('...and found again the next time, now open: Back'), env.backs() === 1 && env.clicks.length === 1, `backs ${env.backs()}`);
  }
  {
    const env = await boot();
    await env.press(D(K.description));
    t(n('no description button: "Description Unavailable"'), /Description Unavailable/.test(env.toasts()), env.toasts());
  }

  // ---- Save / Watch Later ----
  {
    const env = await boot();
    env.playerButton({ icon: { iconType: 'BOOKMARK_BORDER' } }, 'save');
    await env.press(D(K.save));
    t(n('save: the player\'s Save button (bookmark icon) is pressed'), env.clicks.join() === 'save', env.clicks.join());
    const panel = env.doc.createElement('div');
    panel.className = 'AmQJbe';
    env.doc.body.appendChild(panel);
    await env.press(D(K.save));
    t(n('save: with the playlist picker open the key closes it (Back)'), env.backs() === 1 && env.clicks.length === 1,
      `backs ${env.backs()} clicks ${env.clicks.join()}`);
  }
  {
    const env = await boot({}, { html: '<yt-button-container class="save"><yt-icon class="p9sZp"></yt-icon></yt-button-container>' });
    // The button is pressed, not its icon, whose click YouTube does not take.
    const button = env.doc.querySelector('yt-button-container.save');
    button.addEventListener('click', (e) => env.clicks.push(e.target === button ? 'save' : 'icon'));
    await env.press(D(K.save));
    t(n('save: an old layout\'s icon, its button is pressed'), env.clicks.join() === 'save', env.clicks.join());
  }
  {
    const env = await boot();
    await env.press(D(K.save));
    t(n('no Save button: "Save Button Unavailable"'), /Save Button Unavailable/.test(env.toasts()), env.toasts());
  }

  // ---- Like Video: the thumbs-up of the like/dislike pair (webOS 25) ----
  {
    const pair = (pressed) => '<ytlr-like-button-renderer><yt-focus-container>' +
      `<yt-icon-button><yt-button-container class="like" aria-pressed="${pressed}"></yt-button-container></yt-icon-button>` +
      '<yt-icon-button><yt-button-container class="dislike" aria-pressed="false"></yt-button-container></yt-icon-button>' +
      '</yt-focus-container></ytlr-like-button-renderer>';
    const env = await boot({ shortcut_key_5: 'like_video' }, { html: pair(false) });
    env.byHtml('yt-button-container.like', 'like');
    env.byHtml('yt-button-container.dislike', 'dislike');
    await env.press(D(5));
    t(n('like: the thumbs-up is pressed, not the dislike'), env.clicks.join() === 'like', env.clicks.join());
    t(n('...and says "Liked"'), /Liked/.test(env.toasts()), env.toasts());
    env.doc.querySelector('yt-button-container.like').setAttribute('aria-pressed', 'true');
    env.clearToasts();
    await env.press(D(5));
    t(n('liked already: pressed again, "Like Removed"'), env.clicks.join() === 'like,like' && /Like Removed/.test(env.toasts()),
      `${env.clicks.join()} ${env.toasts()}`);

    // A guest cannot like: the button opens YouTube's own question about an account.
    env.win.localStorage.setItem('yt.leanback.default::last-identity-used', '{"data":{"identityType":"UNAUTHENTICATED_IDENTITY_TYPE_GUEST"}}');
    env.clearToasts();
    await env.press(D(5));
    t(n('a guest since: the button is pressed, and nothing is said'), env.clicks.join() === 'like,like,like' && env.toasts() === '',
      `${env.clicks.join()} ${env.toasts()}`);
  }
  {
    const env = await boot({ shortcut_key_5: 'like_video' });
    await env.press(D(5));
    t(n('no like button: "Like Unavailable"'), /Like Unavailable/.test(env.toasts()), env.toasts());
  }

  // ---- Toggle Subtitles ----
  {
    // The cases below take the page's language (the TV's) to be English.
    const env = await boot();
    const lang = String(env.win.navigator.language).toLowerCase().split('-')[0];
    t(n('subtitles: precondition: the page\'s language is English'), lang === 'en', lang);
  }
  {
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let track = {};
    const set = [];
    const loaded = [];
    player.loadModule = (m) => loaded.push(m);
    player.getOption = (m, k) => (k === 'track' ? track : [{ languageCode: 'hu', languageName: 'Hungarian' }]);
    player.setOption = (m, k, v) => { set.push(v); track = v; };
    await env.press(D(K.subs));
    t(n('subtitles: on, with the first track the player lists'), set.length === 1 && set[0].languageCode === 'hu' &&
      loaded.indexOf('captions') !== -1, JSON.stringify(set));
    t(n('...and a toast naming it'), /Subtitles: ON \(Hungarian\)/.test(env.toasts()), env.toasts());
    await env.press(D(K.subs));
    t(n('subtitles: on again, off (an empty track)'), set.length === 2 && Object.keys(set[1]).length === 0 &&
      /Subtitles: OFF/.test(env.toasts()), env.toasts());
  }
  {
    // The player chooses (toggleSubtitlesOn): its track, not the list's first.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let track = {};
    const set = [];
    let asked = 0;
    player.getOption = (m, k) => (k === 'track' ? track :
      [{ languageCode: 'af', languageName: 'Afrikaans' }, { languageCode: 'en', languageName: 'English' }]);
    player.setOption = (m, k, v) => { set.push(v); track = v; };
    player.toggleSubtitlesOn = () => { asked++; track = { languageCode: 'en', languageName: 'English' }; };
    await env.press(D(K.subs));
    t(n('subtitles: on with the player\'s own choice, named in the toast'),
      asked === 1 && set.length === 0 && /Subtitles: ON \(English\)/.test(env.toasts()), `${asked} ${JSON.stringify(set)} ${env.toasts()}`);
    await env.press(D(K.subs));
    t(n('...and off again with an empty track'), set.length === 1 && Object.keys(set[0]).length === 0, JSON.stringify(set));
  }
  {
    // A subtitle language set: its track wins over the player's choice, its own
    // words over speech recognition.
    const env = await boot({ subtitleTranslateLang: 'hu' });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const set = [];
    let asked = 0;
    player.getOption = (m, k) => (k === 'track' ? {} : [{ languageCode: 'af', languageName: 'Afrikaans' },
      { languageCode: 'hu', kind: 'asr', languageName: 'magyar (automatikus)' }, { languageCode: 'hu', languageName: 'magyar' }]);
    player.setOption = (m, k, v) => set.push(v);
    player.toggleSubtitlesOn = () => { asked++; };
    await env.press(D(K.subs));
    t(n('subtitles: the set subtitle language first, its own words over speech recognition'),
      asked === 0 && set.length === 1 && set[0].languageName === 'magyar' && /Subtitles: ON \(magyar\)/.test(env.toasts()),
      `${asked} ${JSON.stringify(set)} ${env.toasts()}`);
  }
  {
    // A language with a script (zh-Hans) is matched whole, not by its base.
    const env = await boot({ subtitleTranslateLang: 'zh-Hans' });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? {} : [{ languageCode: 'en', languageName: 'English' },
      { languageCode: 'zh-Hant', languageName: 'Chinese (Traditional)' }, { languageCode: 'zh-Hans', languageName: 'Chinese' }]);
    player.setOption = (m, k, v) => set.push(v);
    player.toggleSubtitlesOn = () => { };
    await env.press(D(K.subs));
    t(n('subtitles: a set language with a script (zh-Hans) is found'), set.length === 1 && set[0].languageCode === 'zh-Hans', JSON.stringify(set));
  }
  {
    // No track list yet: the set language from the video's caption tracks.
    const env = await boot({ subtitleTranslateLang: 'hu' });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? {} : []);
    player.setOption = (m, k, v) => set.push(v);
    player.getVideoData = () => ({
      captionTracks: [{ languageCode: 'en', name: { simpleText: 'English' } },
        { languageCode: 'hu', name: { simpleText: 'Magyar (auto-translated)' } }]
    });
    player.toggleSubtitlesOn = () => { };
    await env.press(D(K.subs));
    t(n('subtitles: no track list yet, the set language from the video\'s tracks, named as text'),
      set.length === 1 && set[0].languageCode === 'hu' && /Subtitles: ON \(Magyar \(auto-translated\)\)/.test(env.toasts()), env.toasts());
  }
  {
    // A list with nothing to use: the video's caption tracks.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? {} : [null]);
    player.setOption = (m, k, v) => set.push(v);
    player.getVideoData = () => ({ captionTracks: [{ languageCode: 'de', name: 'Deutsch' }] });
    await env.press(D(K.subs));
    t(n('subtitles: a list with nothing to use, the video\'s own tracks'), set.length === 1 && set[0].languageCode === 'de', JSON.stringify(set));
  }
  {
    // No list yet and the video's data throws: the player's choice is tried.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let track = {};
    player.getOption = (m, k) => (k === 'track' ? track : []);
    player.setOption = (m, k, v) => { track = v; };
    player.getVideoData = () => { throw new Error('not ready'); };
    player.toggleSubtitlesOn = () => { track = { languageCode: 'en', name: 'English' }; };
    await env.press(D(K.subs));
    t(n('subtitles: the video\'s data throwing, the player\'s own choice still switches them on'),
      track.languageCode === 'en' && /Subtitles: ON \(English\)/.test(env.toasts()), env.toasts());
  }
  {
    // A translation entry whose language is a plain string is not taken.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? {} : [{ languageCode: 'en', translationLanguage: 'de' }, { languageCode: 'fr', name: 'Français' }]);
    player.setOption = (m, k, v) => set.push(v);
    await env.press(D(K.subs));
    t(n('subtitles: a translation entry is not picked by the TV\'s language, the usable track is'),
      set.length === 1 && set[0].languageCode === 'fr', JSON.stringify(set));
  }
  {
    // The set language is in the video's tracks alone: that one is switched on.
    const env = await boot({ subtitleTranslateLang: 'hu' });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let track = {};
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? track : [{ languageCode: 'en', name: 'English' }]);
    player.setOption = (m, k, v) => { set.push(v); track = v; };
    player.getVideoData = () => ({ captionTracks: [{ languageCode: 'en', name: 'English' }, { languageCode: 'hu', name: 'Magyar (auto-translated)' }] });
    player.toggleSubtitlesOn = () => { track = { languageCode: 'en', name: 'English' }; };
    await env.press(D(K.subs));
    t(n('subtitles: the set language from the video\'s tracks when the list lacks it, before the player\'s choice'),
      set.length === 1 && set[0].languageCode === 'hu', `${JSON.stringify(set)} ${env.toasts()}`);
  }
  {
    // The player's own choice throws: the list's track is switched on.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let track = {};
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? track : [{ languageCode: 'de', languageName: 'Deutsch' }]);
    player.setOption = (m, k, v) => { set.push(v); track = v; };
    player.toggleSubtitlesOn = () => { throw new Error('not ready'); };
    await env.press(D(K.subs));
    t(n('subtitles: the player\'s own choice throwing, the list\'s track is switched on'),
      set.length === 1 && set[0].languageCode === 'de' && /Subtitles: ON \(Deutsch\)/.test(env.toasts()), `${JSON.stringify(set)} ${env.toasts()}`);
  }
  {
    // A list entry that names no track ({}): the video's own tracks instead.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? {} : [{}]);
    player.setOption = (m, k, v) => set.push(v);
    player.getVideoData = () => ({ captionTracks: [{ languageCode: 'de', name: 'Deutsch' }] });
    await env.press(D(K.subs));
    t(n('subtitles: a list entry naming no track is not switched on, the video\'s own track is'),
      set.length === 1 && set[0].languageCode === 'de' && /Subtitles: ON \(Deutsch\)/.test(env.toasts()), JSON.stringify(set));
  }
  {
    // Nothing usable in the list: the video's track in the set language.
    const env = await boot({ subtitleTranslateLang: 'hu' });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let track = {};
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? track : [null]);
    player.setOption = (m, k, v) => { set.push(v); track = v; };
    player.getVideoData = () => ({ captionTracks: [{ languageCode: 'en', name: 'English' }, { languageCode: 'hu', name: 'Magyar' }] });
    player.toggleSubtitlesOn = () => { track = { languageCode: 'en', name: 'English' }; };
    await env.press(D(K.subs));
    t(n('subtitles: a list with nothing to use, the set language from the video\'s tracks, not the player\'s choice'),
      set.length === 1 && set[0].languageCode === 'hu' && /Subtitles: ON \(Magyar\)/.test(env.toasts()), `${JSON.stringify(set)} ${env.toasts()}`);
  }
  {
    // The TV's language from the list: its own words over speech recognition.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? {} : [{ languageCode: 'en', kind: 'asr', languageName: 'English (auto)' },
      { languageCode: 'en', languageName: 'English' }]);
    player.setOption = (m, k, v) => set.push(v);
    await env.press(D(K.subs));
    t(n('subtitles: in the TV\'s language, its own words over speech recognition'),
      set.length === 1 && set[0].languageName === 'English', JSON.stringify(set));
  }
  {
    // Only the auto-translated track in that language: that one.
    const env = await boot({ subtitleTranslateLang: 'hu' });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? {} : [{ languageCode: 'en', languageName: 'English' },
      { languageCode: 'hu', languageName: 'Magyar (auto-translated)' }]);
    player.setOption = (m, k, v) => set.push(v);
    player.toggleSubtitlesOn = () => { };
    await env.press(D(K.subs));
    t(n('subtitles: the set language\'s auto-translated track when it has no other'),
      set.length === 1 && set[0].languageName === 'Magyar (auto-translated)', JSON.stringify(set));
  }
  {
    // No choice from the player: the list's track in the TV's language.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const set = [];
    player.toggleSubtitlesOn = () => { };
    player.getOption = (m, k) => (k === 'track' ? {} : [{ languageCode: 'af', languageName: 'Afrikaans' },
      { languageCode: 'de', languageName: 'Deutsch', is_default: true }, { languageCode: 'en', languageName: 'English' }]);
    player.setOption = (m, k, v) => set.push(v);
    await env.press(D(K.subs));
    t(n('subtitles: with no choice from the player, the track in the TV\'s language'),
      set.length === 1 && set[0].languageCode === 'en' && /Subtitles: ON \(English\)/.test(env.toasts()), JSON.stringify(set));
  }
  {
    // A TV language with a region (pt-BR): its track, else one of its base.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const set = [];
    Object.defineProperty(env.win.navigator, 'language', { configurable: true, get: () => 'pt-BR' });
    let list = [{ languageCode: 'pt-PT', languageName: 'Português (Portugal)' }, { languageCode: 'pt-BR', languageName: 'Português (Brasil)' }];
    player.getOption = (m, k) => (k === 'track' ? {} : list);
    player.setOption = (m, k, v) => set.push(v);
    await env.press(D(K.subs));
    t(n('subtitles: the TV\'s language with its region first'), set.length === 1 && set[0].languageCode === 'pt-BR', JSON.stringify(set));
    list = [{ languageCode: 'af', languageName: 'Afrikaans' }, { languageCode: 'pt', languageName: 'Português' }];
    await env.press(D(K.subs));
    t(n('subtitles: ...else its base language'), set.length === 2 && set[1].languageCode === 'pt', JSON.stringify(set));
  }
  {
    // A TV language whose region says the script (Taiwan: Traditional Chinese, else
    // the other), or that YouTube writes with another code.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let tag = '';
    let list = [];
    const set = [];
    Object.defineProperty(env.win.navigator, 'language', { configurable: true, get: () => tag });
    player.getOption = (m, k) => (k === 'track' ? {} : list);
    player.setOption = (m, k, v) => set.push(v.languageCode);
    for (const [is, ...codes] of [
      ['zh-TW', 'en', 'zh-Hans', 'zh-Hant'], ['zh-Hant-HK', 'zh-CN', 'zh-TW'], ['zh-CN', 'zh-Hant', 'zh-Hans'], ['zh-TW', 'en', 'zh-Hans'],
      ['nb-NO', 'de', 'no'], ['he-IL', 'de', 'iw'], ['fi-FI', 'de', 'fil']
    ]) {
      tag = is;
      list = codes.map((code) => ({ languageCode: code, languageName: code }));
      await env.press(D(K.subs));
    }
    t(n('subtitles: ...the script of the TV\'s Chinese, and YouTube\'s code for its Norwegian or Hebrew'),
      set.join() === 'zh-Hant,zh-TW,zh-Hans,zh-Hans,no,iw,de', set.join());
  }
  {
    // A subtitle language set, but no track in it: the player's own choice.
    const env = await boot({ subtitleTranslateLang: 'hu' });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let track = {};
    const set = [];
    let asked = 0;
    player.getOption = (m, k) => (k === 'track' ? track :
      [{ languageCode: 'af', languageName: 'Afrikaans' }, { languageCode: 'en', languageName: 'English' }]);
    player.setOption = (m, k, v) => { set.push(v); track = v; };
    player.toggleSubtitlesOn = () => { asked++; track = { languageCode: 'en', languageName: 'English' }; };
    await env.press(D(K.subs));
    t(n('subtitles: a set language with no track in it, the player\'s own choice'),
      asked === 1 && set.length === 0 && /Subtitles: ON \(English\)/.test(env.toasts()), `${asked} ${JSON.stringify(set)} ${env.toasts()}`);
  }
  {
    // The player's choice names only its vss_id: kept, not taken from the list.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let track = {};
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? track : [{ languageCode: 'af', languageName: 'Afrikaans' }]);
    player.setOption = (m, k, v) => { set.push(v); track = v; };
    player.toggleSubtitlesOn = () => { track = { vss_id: '.en', languageCode: '', languageName: 'English' }; };
    await env.press(D(K.subs));
    t(n('subtitles: the player\'s choice with only vss_id is kept'),
      set.length === 0 && /Subtitles: ON \(English\)/.test(env.toasts()), `${JSON.stringify(set)} ${env.toasts()}`);
  }
  {
    // The name in the notice: from { runs }, the next one for an empty name,
    // the language code for none.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let track = {};
    let list = [{ languageCode: 'hu', name: { runs: [{ text: 'Magyar' }, { text: ' (auto-translated)' }] } }];
    player.getOption = (m, k) => (k === 'track' ? track : list);
    player.setOption = (m, k, v) => { track = v; };
    await env.press(D(K.subs));
    t(n('subtitles: a name in runs is read'), /Subtitles: ON \(Magyar \(auto-translated\)\)/.test(env.toasts()), env.toasts());
    track = {};
    list = [{ languageCode: 'hu', languageName: { runs: [] }, trackName: 'Magyar' }];
    await env.press(D(K.subs));
    t(n('subtitles: an empty name gives way to the next one'), /Subtitles: ON \(Magyar\)$/m.test(env.toasts()), env.toasts());
    track = {};
    list = [{ languageCode: 'hu' }];
    await env.press(D(K.subs));
    t(n('subtitles: no name, the language code'), /Subtitles: ON \(hu\)/.test(env.toasts()), env.toasts());
  }
  {
    // Translation entries are no tracks: none is taken as default or first.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? {} : [{ languageCode: 'af', translationLanguage: { languageCode: 'af' }, is_default: true },
      'stray', { languageCode: 'de', languageName: 'Deutsch' }]);
    player.setOption = (m, k, v) => set.push(v);
    await env.press(D(K.subs));
    t(n('subtitles: no translation entry or stray value as the default or the first'),
      set.length === 1 && set[0].languageCode === 'de', JSON.stringify(set));
  }
  {
    // Neither the TV's language nor the player's choice: the video's default track.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? {} : [{ languageCode: 'af', languageName: 'Afrikaans' },
      { languageCode: 'de', languageName: 'Deutsch', is_default: true }]);
    player.setOption = (m, k, v) => set.push(v);
    await env.press(D(K.subs));
    t(n('subtitles: no track in the TV\'s language, the default one'), set.length === 1 && set[0].languageCode === 'de', JSON.stringify(set));
  }
  {
    // No track list: the video's caption tracks.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? null : []);
    player.setOption = (m, k, v) => set.push(v);
    player.getVideoData = () => ({ captionTracks: [{ languageCode: 'de', name: 'Deutsch' }] });
    await env.press(D(K.subs));
    t(n('subtitles: without a track list, the video\'s first caption track'),
      set.length === 1 && set[0].languageCode === 'de' && /Subtitles: ON \(Deutsch\)/.test(env.toasts()), env.toasts());
  }
  {
    // No player API: the captions button, and its state after the press.
    const env = await boot({}, { html: '<ytlr-captions-button><yt-button-container></yt-button-container></ytlr-captions-button>' });
    const button = env.byHtml('ytlr-captions-button yt-button-container', 'captions');
    button.addEventListener('click', () => button.setAttribute('aria-pressed', 'true'));
    await env.press(D(K.subs));
    await wait(200);
    t(n('subtitles without the player API: the captions button is pressed'), env.clicks.join() === 'captions', env.clicks.join());
    t(n('...and the toast says what it shows now'), /Subtitles: ON/.test(env.toasts()), env.toasts());
  }
  {
    // The API throws: the button is the way left; with no button either, a toast.
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    player.getOption = () => { throw new Error('no captions module'); };
    player.setOption = () => { };
    await env.press(D(K.subs));
    t(n('subtitles: the API failing and no button: "Subtitles unavailable"'), /Subtitles unavailable/.test(env.toasts()), env.toasts());
  }

  // ---- Jump to Live ----
  {
    const env = await boot();
    await env.press(D(K.live));
    t(n('jump to live on an ordinary video: "Not a live stream", nothing moves'),
      /Not a live stream/.test(env.toasts()) && env.vs.time === 100, env.toasts());
  }
  {
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let heads = 0;
    player.getVideoData = () => ({ isLive: true });
    player.seekToLiveHead = () => { heads++; };
    env.vs.paused = true;
    await env.press(D(K.live));
    t(n('jump to live: the player\'s own seek to the live head'), heads === 1, String(heads));
    t(n('...a paused stream plays again'), env.vs.plays === 1 && env.vs.paused === false);
    t(n('...and a toast'), /Jumped to Live/.test(env.toasts()), env.toasts());
  }
  {
    // No player API: the end of the seekable range, less a second.
    const env = await boot();
    env.vs.duration = Infinity;
    env.vs.seekable = { length: 2, start: () => 0, end: (i) => (i === 1 ? 5000 : 10) };
    await env.press(D(K.live));
    t(n('jump to live without the player API: to the end of what can be seeked'),
      env.vs.time === 4999 && env.vs.plays === 0 && /Jumped to Live/.test(env.toasts()), `${env.vs.time} ${env.toasts()}`);
    env.vs.seekable = { length: 0 };
    env.vs.time = 100;
    await env.press(D(K.live));
    t(n('...nothing seekable: "Live edge not available"'), env.vs.time === 100 &&
      /Live edge not available/.test(env.toasts()), env.toasts());
  }
  {
    const env = await boot();
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    player.getVideoData = () => ({ isLive: true });
    player.seekToLiveHead = () => { throw new Error('not ready'); };
    await env.press(D(K.live));
    t(n('jump to live: the player refusing is "Live edge not available"'), /Live edge not available/.test(env.toasts()) &&
      !/Jumped/.test(env.toasts()), env.toasts());
  }

  // ---- Start the video over: YouTube's player goes to 0:00, or to the oldest place of a live stream ----
  // `data`: what the player says of the video, `back`: how far back it lets a live stream go (null: not at all).
  const overEnv = async ({ data = {}, back = 0, opts, state } = {}) => {
    const env = await boot({ shortcut_key_5: 'start_over', shortcut_key_1: 'seek_15_fwd' }, opts);
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const asked = [];
    player.getVideoData = () => Object.assign({ video_id: VIDEO_ID, isLive: false }, data);
    player.getProgressState = () => ({ allowSeeking: back !== null, seekableStart: back });
    player.getCurrentTime = () => env.vs.time;
    // To the player, 0 in a live stream can mean live: it stays where it is.
    player.seekTo = (to, ahead) => { asked.push(`${to} ${ahead}`); if (back !== null && !(data.isLive && to === 0)) env.vs.time = Math.max(back, to); };
    player.playVideo = () => { asked.push('play'); env.vs.paused = false; };
    Object.defineProperty(env.video, 'readyState', { configurable: true, get: () => 4 });
    Object.assign(env.vs, state);
    return Object.assign(env, { asked, player });
  };
  for (const [name, state] of [['playing', {}], ['paused', { paused: true }], ['at its end', { paused: true, time: 600 }]]) {
    const env = await overEnv({ state });
    await env.press(D(5));
    t(n(`start over, ${name}: the player goes to 0:00 and plays`), env.asked.join() === '0 true,play' && env.vs.time === 0 && !env.vs.paused, env.asked.join());
    t(n('...and a notice, one'), env.toasts() === 'Started over', env.toasts());
    env.win.close();
  }
  for (const over of [false, true]) {
    // Two more presses of Fast forward are gathered, and jump 200 ms after the last.
    const env = await overEnv();
    for (let i = 0; i < 3; i++) await env.press(D(1), {}, 'keydown');
    if (over) await env.press(D(5));
    await wait(400);
    t(n(over ? 'start over right after Fast forward: what was still to jump does not' : 'Fast forward three times: the last two jump together'),
      env.vs.jumps.join() === (over ? '105' : '105,115') && env.vs.time === (over ? 0 : 115), `${env.vs.jumps.join()} ${env.asked.join()} at ${env.vs.time}`);
    if (over) {
      await env.press(D(1));
      t(n('...and the next Fast forward counts from the start'), env.vs.time === 5 && env.toasts() === 'Skipped +5s · 0:05', `${env.vs.time} ${env.toasts()}`);
    }
    env.win.close();
  }
  for (const [name, back, asked, time, says] of [
    ['a live stream: as far back as it goes', 40, '40 true,play', 40, 'Started over'],
    ['a live stream that goes back to its first second', 0, '0.1 true,play', 0.1, 'Started over'],
    ['a live stream that cannot go back: only said', null, '', 100, 'This live stream cannot go back']
  ]) {
    const env = await overEnv({ data: { isLive: true }, back });
    await env.press(D(5));
    t(n(`start over, ${name}`), env.asked.join() === asked && env.vs.time === time && env.toasts() === says, `${env.asked.join()} at ${env.vs.time} ${env.toasts()}`);
    env.win.close();
  }
  {
    const env = await overEnv();
    env.player.seekTo = () => { throw new Error('not ready'); };
    await env.press(D(5));
    t(n('start over: the player refusing is said'), env.toasts() === 'Start over not available' && env.errors.length === 0, `${env.toasts()} ${env.errors}`);
    env.win.close();
  }
  for (const page of ['WEB_PAGE_TYPE_SHORTS', 'WEB_PAGE_TYPE_BROWSE', 'WEB_PAGE_TYPE_SEARCH', 'WEB_PAGE_TYPE_ACCOUNT_SELECTOR']) {
    const env = await overEnv({ opts: { page } });
    await env.press(D(5));
    const works = page === 'WEB_PAGE_TYPE_SHORTS';
    t(n(`start over on ${page}: ${works ? 'the Short starts over' : 'nothing'}`), env.asked.join() === (works ? '0 true,play' : '') &&
      env.toasts() === (works ? 'Started over' : ''), `${env.asked.join()} ${env.toasts()}`);
    env.win.close();
  }

  // ---- Next video: the command of YouTube's own Next button ----
  for (const refuses of [false, true]) {
    const env = await boot({ shortcut_key_5: 'next_video' });
    const sent = [];
    const resolveCommand = (cmd) => { if (refuses) throw new Error('no'); sent.push(cmd); return true; };
    env.win._yttv = { resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand } }) };
    await env.press(D(5));
    await until(() => sent.length || /Next video/.test(env.toasts()), 3000);
    t(n(refuses ? 'next video: YouTube refusing is said' : 'next video: YouTube\'s own command, once, with no message'),
      refuses ? /Next video not available/.test(env.toasts())
        : sent.length === 1 && sent[0].signalAction.signal === 'PLAYER_PLAY_NEXT' && !/Next video/.test(env.toasts()), JSON.stringify(sent) + env.toasts());
  }

  // YouTube sends some guests no next video (its own Next button is gone then too), and its command does nothing.
  for (const goesOn of [false, true]) {
    const env = await boot({ shortcut_key_5: 'next_video' });
    const resolveCommand = () => { if (goesOn) env.win.location.hash = '#/watch?v=anothervid1'; return true; };
    env.win._yttv = { resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand } }) };
    await env.press(D(5));
    await until(() => /next video/i.test(env.toasts()), 2600);
    t(n(goesOn ? 'next video: nothing is said when the next one opens' : 'next video: YouTube having none is said'),
      /YouTube has no next video here/.test(env.toasts()) === !goesOn, env.toasts());
  }

  // Pressed while YouTube's resolver is still looked for.
  for (const moved of [false, true]) {
    const env = await boot({ shortcut_key_5: 'next_video' });
    const sent = [];
    await env.press(D(5));
    if (moved) env.win.location.hash = '#/watch?v=anothervid1';
    const resolveCommand = (cmd) => { sent.push(cmd); return true; };
    env.win._yttv = { resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand } }) };
    await until(() => sent.length, 2500);
    t(n(moved ? 'next video: another video opened before the command could go out is not skipped'
      : 'next video: the command waits for YouTube\'s resolver'), sent.length === (moved ? 0 : 1), JSON.stringify(sent));
  }

  // ---- Stats for nerds ----
  {
    const env = await boot({ shortcut_key_5: 'toggle_stats' });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    await env.press(D(5));
    t(n('stats for nerds: a player without it says so'), /Stats for nerds not available/.test(env.toasts()) && env.errors.length === 0, env.toasts());
    let shown = false;
    player.isVideoInfoVisible = () => shown;
    player.showVideoInfo = () => { shown = true; };
    player.hideVideoInfo = () => { shown = false; };
    await env.press(D(5));
    const first = shown;
    await env.press(D(5));
    t(n('stats for nerds: one press shows them, the next hides them'), first === true && shown === false, `${first} ${shown}`);
  }

  // ---- Sleep timer ----
  {
    const env = await boot();
    const SLEEP = [15, 30, 60, 90, 120].map((m) => m * 60000);
    const sleeping = () => env.long.filter((h) => h.kind === 'timeout' && SLEEP.indexOf(h.ms) !== -1);
    await env.press(D(K.sleep));
    t(n('sleep timer: the first press sets 15 minutes'), sleeping().length === 1 && sleeping()[0].ms === SLEEP[0] &&
      /Sleep timer: 15 min/.test(env.toasts()), env.toasts());
    await env.press(D(K.sleep));
    t(n('...the next 30, the 15 gone'), sleeping().length === 1 && sleeping()[0].ms === SLEEP[1] &&
      /Sleep timer: 30 min/.test(env.toasts()), env.toasts());
    for (const [i, min] of [[2, 60], [3, 90], [4, 120]]) {
      await env.press(D(K.sleep));
      t(n(`...then ${min}`), sleeping().length === 1 && sleeping()[0].ms === SLEEP[i] &&
        new RegExp(`Sleep timer: ${min} min`).test(env.toasts()), env.toasts());
    }
    await env.press(D(K.sleep));
    t(n('...past 120 it is the end of this video'), sleeping().length === 0 && env.toasts() === 'Sleep timer: end of this video', env.toasts());
    await env.press(D(K.sleep));
    t(n('...and past that it is off'), sleeping().length === 0 && env.toasts() === 'Sleep timer off', env.toasts());
    await env.press(D(K.sleep));
    t(n('...then 15 again'), sleeping().length === 1 && sleeping()[0].ms === SLEEP[0], env.toasts());
    const timer = sleeping()[0];
    env.long.splice(env.long.indexOf(timer), 1);
    env.clearToasts();
    timer.fn();
    t(n('sleep timer running out pauses the video'), env.vs.pauses === 1 && env.vs.paused === true);
    t(n('...with a toast'), /Sleep timer: playback paused/.test(env.toasts()), env.toasts());
    await env.press(D(K.sleep));
    t(n('...and the next press starts again at 15'), /Sleep timer: 15 min/.test(env.toasts()), env.toasts());
  }
  // Running out between two videos: the next is paused at each start (Force Max
  // Quality plays it again after its switch), until a key is pressed.
  for (const [label, ended, key, pauses] of [['over', true, '', 1], ['not started', false, '', 1], ['stalled', false, '', 0], ['over, then a key', true, 'key', 0], ['over, then the pointer', true, 'pointer', 0], ['playing', false, 'key', 0]]) {
    const env = await boot();
    Object.defineProperties(env.video, {
      ended: { configurable: true, get: () => ended },
      readyState: { configurable: true, get: () => (label === 'stalled' ? 2 : 4) },
      played: { configurable: true, get: () => ({ length: label === 'not started' ? 0 : 1 }) }
    });
    env.vs.paused = ended;
    await env.press(D(K.sleep));
    const timer = env.long.find((h) => h.ms === 15 * 60000);
    timer.fn();
    t(n(`sleep timer, video ${label}: ${ended ? 'nothing to pause yet' : 'paused'} (precondition)`), env.vs.pauses === (ended ? 0 : 1));
    env.vs.pauses = 0;
    await wait(5);
    if (key === 'key') await env.press(KEY.UP);
    else if (key) env.video.dispatchEvent(new env.win.MouseEvent('mousedown', { bubbles: true }));
    env.vs.paused = false;
    env.video.dispatchEvent(new env.win.Event('playing'));
    t(n(`sleep timer, video ${label}: ${pauses ? 'the next one is paused as it starts' : 'what plays next is left alone'}`),
      env.vs.pauses === pauses, String(env.vs.pauses));
    env.vs.paused = false;
    env.video.dispatchEvent(new env.win.Event('playing'));
    t(n(`sleep timer, video ${label}: ...${pauses ? 'also when the app plays it again' : 'then too'}`), env.vs.pauses === pauses * 2, String(env.vs.pauses));
    await wait(5);
    await env.press(KEY.UP);
    env.vs.paused = false;
    env.video.dispatchEvent(new env.win.Event('playing'));
    t(n(`sleep timer, video ${label}: ...after a key it plays`), env.vs.pauses === pauses * 2, String(env.vs.pauses));
  }

  // Between two Shorts the <video> is paused and has played nothing yet, and it did not end. One that has only
  // begun is paused 2 s later, as YouTube takes no key for it before. A Short the timer paused in its middle can
  // be played again from a phone.
  for (const [label, paused, at, key, pauses] of [['between two Shorts', true, 0, false, '0,1'], ['between two Shorts, then a key', true, 0, true, '0,0'],
    ['as a Short begins', false, 0, false, '0,1'], ['in a Short', false, 9, false, '1,1']]) {
    const env = await boot({}, { page: 'WEB_PAGE_TYPE_SHORTS' });
    let time = at;
    Object.defineProperties(env.video, { ended: { get: () => false }, played: { get: () => ({ length: time ? 1 : 0 }) }, currentTime: { get: () => time, set: () => { } } });
    env.vs.paused = paused;
    await env.press(D(K.sleep));
    env.long.find((h) => h.ms === 15 * 60000).fn();
    if (!at) {
      env.vs.paused = false;
      env.video.dispatchEvent(new env.win.Event('playing'));
    }
    await wait(1990);
    const before = Number(env.vs.paused);
    time = at + 2;
    if (key) await env.press(KEY.UP);
    await wait(20);
    t(n(`sleep timer ${label}: paused in its first 2 s, and after them`), `${before},${Number(env.vs.paused)}` === pauses, `${before},${Number(env.vs.paused)}`);
    env.vs.pauses = 0;
    env.vs.paused = false;
    await wait(5000);
    env.video.dispatchEvent(new env.win.Event('playing'));
    await wait(2010);
    t(n(`sleep timer ${label}: ...played again later without a key, it plays`), env.vs.pauses === 0, String(env.vs.pauses));
  }

  // The TV slept meanwhile (Quick Start+), and the timer with it: the rest runs
  // on the next day, and leaves that day's video alone.
  for (const [label, late, over] of [['a minute late', 60000, false], ['more than a minute late', 60001, false],
    ['nine hours late', 9 * 3600000, false], ['nine hours late, between two videos', 9 * 3600000, true]]) {
    const env = await boot();
    Object.defineProperties(env.video, { ended: { get: () => over }, played: { get: () => ({ length: 1 }) } });
    env.vs.paused = over;
    const endsAt = env.win.Date.now() + 15 * 60000;
    await env.press(D(K.sleep));
    const timer = env.long.splice(env.long.findIndex((h) => h.ms === 15 * 60000), 1)[0];
    env.clearToasts();
    const { now } = env.win.Date;
    env.win.Date.now = () => endsAt + late;
    timer.fn();
    env.vs.paused = false;
    env.video.dispatchEvent(new env.win.Event('playing'));
    env.win.Date.now = now;
    const paused = late <= 60000;
    t(n(`sleep timer ${label}: ${paused ? 'the video is paused' : 'nothing is paused'}`), env.vs.pauses === (paused ? 1 : 0), String(env.vs.pauses));
    t(n(`sleep timer ${label}: ...${paused ? 'and it says so' : 'and nothing said'}`),
      env.toasts() === (paused ? 'Sleep timer: playback paused' : ''), env.toasts());
    await env.press(D(K.sleep));
    t(n(`sleep timer ${label}: ...the next press starts again at 15`), /Sleep timer: 15 min/.test(env.toasts()), env.toasts());
  }

  // Away for a while, the timer held: back on the screen, the rest goes by the
  // clock. One whose time went by is over, one switched off stays off.
  for (const [label, away, left, off] of [['two minutes', 2, 8], ['till its very end', 10, 0], ['nine hours', 540, 0],
    ['two minutes, switched off before', 2, 0, true]]) {
    const env = await boot();
    let clock = env.win.Date.now(), hidden = false;
    env.win.Date.now = () => clock;
    Object.defineProperty(env.doc, 'hidden', { configurable: true, get: () => hidden });
    const visibility = (now) => { hidden = now; env.doc.dispatchEvent(new env.win.Event('visibilitychange')); };
    const others = env.long.slice();
    const timers = () => env.long.filter((h) => h.kind === 'timeout' && others.indexOf(h) === -1);
    const minutes = () => timers().map((h) => h.ms / 60000).join();
    await env.press(D(K.sleep));
    for (let i = off ? 6 : 0; i > 0; i--) { clock += 1000; await env.press(D(K.sleep)); }
    clock += 5 * 60000;
    visibility(true);
    t(n(`sleep timer, away for ${label}: hidden, it is left alone`), minutes() === (off ? '' : '15'), minutes());
    clock += away * 60000;
    visibility(false);
    t(n(`sleep timer, away for ${label}: back, ${left ? 'the rest goes by the clock' : 'there is none'}`), minutes() === (left ? String(left) : ''), minutes());
    env.clearToasts();
    clock += left * 60000;
    for (const timer of timers()) { env.long.splice(env.long.indexOf(timer), 1); timer.fn(); }
    t(n(`sleep timer, away for ${label}: ...${left ? 'and pauses the video at its time' : 'and nothing is paused'}`),
      env.vs.pauses === (left ? 1 : 0) && env.toasts() === (left ? 'Sleep timer: playback paused' : ''), `${env.vs.pauses} ${env.toasts()}`);
    await env.press(D(K.sleep));
    t(n(`sleep timer, away for ${label}: ...the next press starts again at 15`), /Sleep timer: 15 min/.test(env.toasts()) && minutes() === '15',
      `${env.toasts()} ${minutes()}`);
  }

  // Started later with no key here (a paired phone): it plays.
  {
    const env = await boot();
    Object.defineProperty(env.video, 'ended', { configurable: true, get: () => true });
    env.vs.paused = true;
    await env.press(D(K.sleep));
    env.long.find((h) => h.ms === 15 * 60000).fn();
    const start = () => { env.vs.paused = false; env.video.dispatchEvent(new env.win.Event('playing')); };
    start();
    t(n('sleep timer, then a phone: the next video is paused (precondition)'), env.vs.pauses === 1, String(env.vs.pauses));
    const now = env.win.Date.now();
    env.win.Date.now = () => now + 5100;
    start();
    t(n('sleep timer, then a phone: played from it, it plays'), env.vs.pauses === 1, String(env.vs.pauses));
  }

  // ---- Audio-only ----
  {
    const env = await boot();
    const html = env.doc.documentElement;
    await env.press(D(K.audio));
    t(n('audio-only: on (a class on <html>), with a toast'), html.classList.contains('foxtended-audio-only') &&
      /Sound only on/.test(env.toasts()), env.toasts());
    await env.press(D(K.audio));
    t(n('...pressed again: off'), !html.classList.contains('foxtended-audio-only') &&
      /Sound only off/.test(env.toasts()), env.toasts());
    await env.press(D(K.audio));
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await wait(30);
    t(n('...and it ends with the watch page'), !html.classList.contains('foxtended-audio-only'));
    const taken = await env.press(D(K.audio));
    t(n('a player action on the home screen does nothing, the key goes on to YouTube'),
      taken === false && !html.classList.contains('foxtended-audio-only') && env.toasts() === '', env.toasts());
  }

  // ---- Repeat Video ----
  {
    const env = await boot({ shortcut_key_5: 'repeat_video' });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    const notLive = () => ({ isLive: false });
    player.getVideoData = notLive;
    // The module's timer is caught when a press starts it and run by hand
    // (`tick`). `step`: its interval in s. `active`: those still set, by id.
    let check = null;
    let step = 0;
    let nextId = 9e6;
    const active = new Map();
    const realClear = env.win.clearInterval;
    env.win.clearInterval = (id) => { if (!active.delete(id)) realClear(id); };
    const pressRepeat = async () => {
      const real = env.win.setInterval;
      env.win.setInterval = (fn, ms, ...args) => {
        if (!check) { check = fn; step = ms / 1000; }
        if (fn !== check) return real(fn, ms, ...args);
        active.set(++nextId, fn);
        return nextId;
      };
      try { await env.press(D(5)); } finally { env.win.setInterval = real; }
    };
    const tick = (time) => {
      env.vs.time = time;
      for (const fn of [...active.values()]) fn();
      return env.vs.time;
    };
    const message = () => env.doc.querySelector('.foxtended-notification-container .message');
    env.vs.duration = Infinity;
    await pressRepeat();
    t(n('repeat video on a live stream: it says so and stays off'),
      /not on a live stream/.test(env.toasts()) && check === null, env.toasts());
    env.vs.duration = 1.2;
    await pressRepeat();
    t(n('...a video of 1.2 s or less: it says so and stays off'), /too short/.test(env.toasts()) && check === null, env.toasts());
    env.vs.duration = 600;
    player.getVideoData = () => ({ isLive: true });
    await pressRepeat();
    t(n('...a live stream with a finite duration (the player says live) too'),
      /not on a live stream/.test(env.toasts()) && check === null, env.toasts());
    player.getVideoData = notLive;
    await pressRepeat();
    t(n('repeat video: on, with a toast'), /Repeat Video On/.test(env.toasts()), env.toasts());
    t(n('...its timer looks at least every 100 ms, one interval running'),
      typeof check === 'function' && step > 0 && step <= 0.1 && active.size === 1, `${step} ${active.size}`);
    t(n('...mid-video nothing changes'), tick(300) === 300);
    t(n('...0.6 s before the end it goes back to the start'), tick(599.5) === 0);
    t(n('...and again on the next round'), tick(599.6) === 0);
    const onMessage = message();
    await pressRepeat();
    t(n('...pressed again: off, in the same message (On and Off are not both shown)'),
      /Repeat Video Off/.test(env.toasts()) && message() === onMessage && tick(599.5) === 599.5, env.toasts());
    t(n('...its first look after that clears the interval'), active.size === 0, active.size);
    await pressRepeat();
    t(n('...on again: exactly one interval running'), active.size === 1, active.size);
    env.vs.duration = Infinity;
    t(n('...a live stream (no end) is left alone'), tick(5000) === 5000);
    env.vs.duration = 600;
    player.getVideoData = () => ({ isLive: true });
    t(n('...a live stream with a finite duration (its live edge) is left alone'), tick(599.5) === 599.5);
    delete player.getVideoData;
    t(n('...no getVideoData (live or not unknown) is left alone'), tick(599.5) === 599.5);
    player.getVideoData = () => ({ video_id: VIDEO_ID });
    t(n('...getVideoData without isLive (live or not unknown) is left alone'), tick(599.5) === 599.5);
    player.getVideoData = () => { throw new Error('gone'); };
    t(n('...getVideoData throwing (live or not unknown) is left alone'), tick(599.5) === 599.5);
    player.getVideoData = notLive;
    env.vs.paused = true;
    t(n('...paused near the end (a seek there) stays where it is'), tick(599.5) === 599.5);
    env.vs.paused = false;
    t(n('...and goes back to the start once it plays on'), tick(599.6) === 0);
    let seeking = false, ended = false;
    Object.defineProperty(env.video, 'seeking', { configurable: true, get: () => seeking });
    Object.defineProperty(env.video, 'ended', { configurable: true, get: () => ended });
    seeking = true;
    t(n('...seeking 1.5 s before the end while playing stays where it is'), tick(598.5) === 598.5);
    seeking = false;
    t(n('...and goes back once the seek is done and the end is near'), tick(599.5) === 0);
    // The player moves on after a seek into the last second.
    seeking = true;
    t(n('...seeking into the last second while playing goes back at once'), tick(599.0) === 0);
    seeking = false;
    // SponsorBlock's auto-skip of an outro seeks to the very end on newer TVs.
    seeking = true;
    t(n('...a seek to the very end (an auto-skip of an outro) goes back at once'), tick(600) === 0);
    seeking = false;
    // Sent to the start by the seek event: the end would move the player on.
    env.vs.time = 600;
    env.video.dispatchEvent(new env.win.Event('seeking'));
    t(n('...a seek to the very end is sent to the start as it begins'), env.vs.time === 0, String(env.vs.time));
    env.vs.time = 599.0;
    env.video.dispatchEvent(new env.win.Event('seeking'));
    t(n('...a seek 1.0 s before the end is sent to the start as it begins'), env.vs.time === 0, String(env.vs.time));
    env.vs.time = 598.7;
    env.video.dispatchEvent(new env.win.Event('seeking'));
    t(n('...a seek 1.3 s before the end is left alone'), env.vs.time === 598.7, String(env.vs.time));
    env.vs.time = 590;
    env.video.dispatchEvent(new env.win.Event('seeking'));
    t(n('...a seek short of the end is left alone'), env.vs.time === 590, String(env.vs.time));
    // A 3 s video: the window is a quarter of it, 0.75 s.
    env.vs.duration = 3;
    env.vs.time = 2.0;
    env.video.dispatchEvent(new env.win.Event('seeking'));
    t(n('...a 3 s video: a seek 1.0 s before its end is left alone (window 0.75 s)'), env.vs.time === 2.0, String(env.vs.time));
    env.vs.time = 2.4;
    env.video.dispatchEvent(new env.win.Event('seeking'));
    t(n('...and one 0.6 s before its end is sent to the start'), env.vs.time === 0, String(env.vs.time));
    env.vs.duration = 600;
    // A live stream with a finite duration: its end is the live edge.
    player.getVideoData = () => ({ isLive: true });
    env.vs.time = 600;
    env.video.dispatchEvent(new env.win.Event('seeking'));
    t(n('...a seek to the end of a live stream (its live edge) is left alone'), env.vs.time === 600, String(env.vs.time));
    player.getVideoData = notLive;
    // A seek near the end while paused stays there, and nothing is played.
    env.vs.paused = true;
    const playsPaused = env.vs.plays;
    env.vs.time = 599.8;
    env.video.dispatchEvent(new env.win.Event('seeking'));
    t(n('...paused, a seek near the end stays where it was put (seek event)'), env.vs.time === 599.8, String(env.vs.time));
    seeking = true;
    t(n('...and on the timer\'s look during the seek, not played either'), tick(599.8) === 599.8 && env.vs.plays === playsPaused,
      `${env.vs.time} ${env.vs.plays - playsPaused}`);
    seeking = false;
    env.vs.paused = false;
    ended = true;
    env.vs.paused = true;
    const playsBefore = env.vs.plays;
    t(n('...an ended video goes back to the start and plays'), tick(600) === 0 && env.vs.plays === playsBefore + 1 && !env.vs.paused,
      `${env.vs.time} ${env.vs.plays - playsBefore}`);
    ended = false;
    env.vs.paused = false;
    delete env.video.seeking;
    delete env.video.ended;
    env.video.playbackRate = 2;
    t(n('...at 2x the window is 1.2 s: 1.1 s before the end it goes back'), tick(598.9) === 0);
    env.video.playbackRate = 1;
    t(n('...at 1x 1.1 s before the end is too early'), tick(598.9) === 598.9);
    // At 2x, with one look every `step`, the video goes back before its end at
    // every phase of the timer, also the shortest one repeated.
    env.video.playbackRate = 2;
    // No timer (step 0) would never move on: the simulation needs one.
    for (const duration of step > 0 ? [1.3, 1.4, 2, 600] : []) {
      env.vs.duration = duration;
      const missed = [];
      for (let phase = 0; phase < 10; phase++) {
        let x = Math.max(0, duration - 3) + (phase / 10) * step * 2;
        tick(x);
        // At most the looks that fit in 3 s at 2x: a miss instead of a hang.
        for (let look = 0; ; look++) {
          if (look > 3 / (step * 2)) { missed.push(phase); break; }
          x += step * 2;
          if (x >= duration) { missed.push(phase); break; }
          if (tick(x) === 0) break;
        }
      }
      t(n(`...a ${duration} s video at 2x goes back before its end at every timer phase`), missed.length === 0, missed);
    }
    env.video.playbackRate = 1;
    env.vs.duration = 600;
    // No look between the page changes: only the hashchange listener ends it.
    env.win.location.hash = '#/watch?v=zyxwvutsrqp';
    await wait(30);
    env.win.location.hash = '#/watch?v=' + VIDEO_ID;
    await wait(30);
    t(n('...another video ends it, even one that never played (back on the first: off)'), tick(599.5) === 599.5);
    await pressRepeat();
    env.win.location.hash = '#/watch?v=zyxwvutsrqp';
    env.win.location.hash = '#/watch?v=' + VIDEO_ID;
    await wait(30);
    t(n('...also with no wait between the two page changes (A -> B -> A)'), tick(599.5) === 599.5);
    await pressRepeat();
    env.win.location.hash = '#/watch?v=' + VIDEO_ID + '&t=10';
    await wait(30);
    t(n('...another parameter on the same video keeps it on'), tick(599.5) === 0);
    // A playlist's address names no video: the player says which one it has.
    player.getVideoData = () => ({ video_id: VIDEO_ID, isLive: false });
    env.win.location.hash = '#/watch?list=PL0123456789';
    await wait(30);
    t(n('...an address that names no video, this one in the player: still on'), tick(599.5) === 0);
    await pressRepeat();
    t(n('...and the key turns it off there'), /Repeat Video Off/.test(env.toasts()) && tick(599.5) === 599.5, env.toasts());
    await pressRepeat();
    t(n('...and on again'), /Repeat Video On/.test(env.toasts()) && tick(599.5) === 0, env.toasts());
    player.getVideoData = () => ({ video_id: 'zyxwvutsrqp', isLive: false });
    t(n('...another one in the player: it ends'), tick(599.5) === 599.5);
    player.getVideoData = notLive;
    env.win.location.hash = '#/watch?v=' + VIDEO_ID;
    await wait(30);
    await pressRepeat();
    t(n('...on again (precondition)'), tick(599.5) === 0);
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await wait(30);
    env.doc.body.className = 'WEB_PAGE_TYPE_WATCH';
    await wait(30);
    t(n('...and leaving the watch page ends it'), tick(599.5) === 599.5);
    env.win.location.hash = '#/shorts/' + VIDEO_ID;
    env.doc.body.className = 'WEB_PAGE_TYPE_SHORTS';
    await wait(30);
    const video = env.video;
    video.remove();
    await pressRepeat();
    t(n('...on Shorts, also before its <video> is there, it says there is no video to repeat'),
      /no video to repeat/.test(env.toasts()), env.toasts());
    player.appendChild(video);
    t(n('no errors (repeat video)'), env.errors.length === 0, env.errors[0]);
  }

  // ---- Stop after this video ----
  // On a watch page with an ordinary video of 600 s (`page` changes that).
  const bootStop = async (page = () => { }) => {
    const env = await boot({ shortcut_key_5: 'stop_after_video', shortcut_key_1: 'repeat_video' });
    env.player = env.doc.getElementById('ytlr-player__player-container-player');
    env.player.getVideoData = () => ({ isLive: false });
    env.ended = false;
    Object.defineProperty(env.video, 'ended', { configurable: true, get: () => env.ended });
    const midway = () => Object.assign(env.vs, { time: 300, paused: false, seeking: false });
    // The video at `time` for two looks of the module, playing unless `state` says
    // otherwise: its place then, whether it plays, and what was said.
    env.at = async (time, state = {}) => {
      Object.assign(env.vs, { time }, state);
      env.vs.jumps.length = 0;
      env.clearToasts();
      await wait(250);
      const now = `${env.vs.time} ${env.vs.paused ? 'paused' : 'playing'} ${env.toasts()}`.trim();
      midway();
      return now;
    };
    // Where a jump to `time` leads, as it begins.
    env.jump = (time, paused = false) => {
      Object.assign(env.vs, { time, paused, seeking: true });
      env.video.dispatchEvent(new env.win.Event('seeking'));
      const now = env.vs.time;
      midway();
      return now;
    };
    // What each of `count` presses of the sleep timer says.
    env.sleep = async (count) => {
      const said = [];
      for (let i = 0; i < count; i++) {
        await env.press(D(K.sleep));
        said.push(env.toasts().replace(/^Sleep timer:? /, ''));
      }
      return said.join();
    };
    await page(env);
    // The app's one greeting is not to come in between.
    await until(() => /to open the settings/.test(env.toasts()), 5000);
    return env;
  };
  const STOPPED = 'paused Stopped at the end of the video';
  {
    const env = await bootStop();
    await env.press(D(5));
    t(n('stop after this video: on, with a message'), env.toasts() === 'Stop After Video On', env.toasts());
    for (const time of [300, 599.3]) {
      const now = await env.at(time);
      t(n(`...${600 - time < 1 ? '0.7' : '300'} s before the end it plays on`), now === `${time} playing`, now);
    }
    let now = await env.at(599.5);
    t(n('...0.5 s before it, it is paused where it is, and says so'), now === `599.5 ${STOPPED}` && env.vs.jumps.length === 0, `${now} ${env.vs.jumps}`);
    now = await env.at(599.6);
    t(n('...once: played on, it plays to its end'), now === '599.6 playing', now);

    await env.press(D(5));
    await env.press(D(5));
    t(n('...pressed again it is off'), env.toasts() === 'Stop After Video Off', env.toasts());
    now = await env.at(599.5);
    t(n('...and the video plays to its end'), now === '599.5 playing', now);

    // Faster, a look is further on.
    await env.press(D(5));
    now = await env.at(598.9);
    env.video.playbackRate = 2;
    const fast = await env.at(598.9);
    t(n('...1.1 s before the end it is paused at 2x, not at 1x'), now === '598.9 playing' && fast === `598.9 ${STOPPED}`, `${now} | ${fast}`);
    env.video.playbackRate = 1;

    // Not both.
    await env.press(D(1));
    await env.press(D(5));
    now = await env.at(599.5);
    const after = await env.at(599.6);
    t(n('stop after this video turns repeat off: paused at the end, not started again'), now === `599.5 ${STOPPED}` && after === '599.6 playing', `${now} | ${after}`);
    await env.press(D(5));
    await env.press(D(1));
    t(n('...and repeat turns it off'), env.toasts() === 'Repeat Video On', env.toasts());
    now = await env.at(599.5);
    t(n('...the video starts again, and nothing is paused'), now === '0 playing', now);
    await env.press(D(1));

    // Its video and its page are its own.
    await env.press(D(5));
    env.win.location.hash = '#/watch?v=zyxwvutsrqp';
    env.win.location.hash = '#/watch?v=' + VIDEO_ID;
    await wait(30);
    now = await env.at(599.5);
    t(n('stop after this video: another video ends it'), now === '599.5 playing', now);
    await env.press(D(5));
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await wait(30);
    env.doc.body.className = 'WEB_PAGE_TYPE_WATCH';
    await wait(30);
    now = await env.at(599.5);
    t(n('...and so does leaving its page'), now === '599.5 playing', now);
    t(n('no errors (stop after this video)'), env.errors.length === 0, env.errors[0]);
  }

  // This close to the end YouTube's player takes a time told twice for the end,
  // and goes on 5 s later; the browser tells it once more as a video is paused.
  for (const own of ['pauses it', 'is not up to it']) {
    const env = await bootStop();
    let state = 1, told = 0;
    const tell = (type) => env.video.dispatchEvent(new env.win.Event(type));
    env.video.addEventListener('timeupdate', () => {
      if (state === 1 && env.vs.time === told && env.vs.duration - told < 1.1) state = 0;
      told = env.vs.time;
    });
    env.video.addEventListener('pause', () => { if (state === 1) state = 2; });
    const { pause } = env.video;
    Object.defineProperty(env.video, 'pause', { configurable: true, value: () => { pause(); tell('timeupdate'); tell('pause'); } });
    if (own === 'pauses it') env.player.pauseVideo = () => { state = 2; env.video.pause(); };
    else env.player.pauseVideo = () => { throw new Error('not now'); };
    await env.press(D(5));
    env.vs.time = 599.5;
    tell('timeupdate');
    const now = await env.at(599.5);
    const wanted = own === 'pauses it' ? 2 : 0;
    t(n(`stop after this video, YouTube's player ${own}: paused, ${wanted ? 'and not over for it' : 'though over for it'}`), now === `599.5 ${STOPPED}` && state === wanted && env.vs.pauses === 1, `${now} | state ${state}, ${env.vs.pauses} pauses`);
  }
  // YouTube takes a jump into the last 1.1 s for the end of the video.
  {
    const env = await bootStop();
    const off = env.jump(599);
    await env.press(D(5));
    const went = [599, 600, 598.9, 598.7, 590].map((time) => env.jump(time)).join();
    t(n('stop after this video: a jump into the last 1.2 s lands 1.5 s before the end, any other where it goes'),
      off === 599 && went === '598.5,598.5,598.5,598.7,590', `${off} ${went}`);
    const paused = env.jump(599.8, true);
    t(n('...one while it is paused too'), paused === 599.8, String(paused));
    let now = await env.at(599, { seeking: true });
    t(n('...a jump the module only sees on its way there: the same, and it plays on'), now === '598.5 playing', now);
    now = await env.at(599.45);
    t(n('...and is paused at its end'), now === `599.45 ${STOPPED}`, now);

    // Its end missed, by a TV that was busy just then.
    await env.press(D(5));
    env.vs.plays = 0;
    env.ended = true;
    const late = env.at(600, { paused: true });
    await wait(120);
    env.ended = false;
    now = await late;
    t(n('stop after this video, its end missed: back to 1.5 s before it, played on'), now === '598.5 playing' && env.vs.plays === 1, `${now} ${env.vs.plays}`);
    now = await env.at(599.5);
    t(n('...and paused there'), now === `599.5 ${STOPPED}`, now);

    Object.assign(env.vs, { duration: 1.4, time: 0 });
    await env.press(D(5));
    const short = env.jump(1.2);
    t(n('...a video of 1.4 s: not to before its start'), short === 0, String(short));
  }
  // Where there is no end to stop at, for its key and for the sleep timer.
  for (const [label, why, page] of [
    ['a live stream', 'not on a live stream', (env) => { env.vs.duration = Infinity; }],
    ['a live stream with a length', 'not on a live stream', (env) => { env.player.getVideoData = () => ({ isLive: true }); }],
    ['a video of 1.2 s', 'the video is too short', (env) => { env.vs.duration = 1.2; }],
    ['a short', 'no video to stop here', (env) => { env.win.location.hash = '#/shorts/' + VIDEO_ID; env.doc.body.className = 'WEB_PAGE_TYPE_SHORTS'; }],
    ['Home', '', (env) => { env.win.location.hash = '#/'; env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE'; }]
  ]) {
    const env = await bootStop(page);
    if (why) {
      await env.press(D(5));
      t(n(`stop after this video on ${label}: ${why}`), env.toasts() === `Stop After Video: ${why}`, env.toasts());
    }
    const steps = await env.sleep(7);
    t(n(`the sleep timer on ${label}: no step for the end of the video`), steps === '15 min,30 min,60 min,90 min,120 min,off,15 min', steps);
  }
  // One that starts again has no end to stop at: it goes on so, however often the timer is stepped.
  {
    const env = await bootStop();
    await env.press(D(1));
    const steps = await env.sleep(7);
    const now = await env.at(599.5);
    t(n('the sleep timer on a video that repeats: no step for its end, and it goes on repeating'),
      steps === '15 min,30 min,60 min,90 min,120 min,off,15 min' && now === '0 playing', `${steps} | ${now}`);
  }
  // The sleep timer's last step is the same thing as the action.
  {
    const env = await bootStop();
    let steps = await env.sleep(6);
    t(n('the sleep timer\'s last step: the end of this video'), steps === '15 min,30 min,60 min,90 min,120 min,end of this video', steps);
    let now = await env.at(599.5);
    t(n('...where the video is paused'), now === `599.5 ${STOPPED}`, now);
    steps = await env.sleep(1);
    t(n('...after which the sleep timer starts again at 15'), steps === '15 min', steps);
    steps = await env.sleep(6);
    now = await env.at(599.5);
    t(n('...one press past it, both are off'), steps === '30 min,60 min,90 min,120 min,end of this video,off' && now === '599.5 playing', `${steps} | ${now}`);

    // Turned on, or off, with its own key.
    await env.press(D(5));
    steps = await env.sleep(1);
    now = await env.at(599.5);
    t(n('stop after this video by its key: the next press of the sleep timer is off'), steps === 'off' && now === '599.5 playing', `${steps} | ${now}`);
    await env.sleep(6);
    await env.press(D(5));
    const off = env.toasts();
    steps = await env.sleep(1);
    t(n('...and its key turns the last step off'), off === 'Stop After Video Off' && steps === '15 min', `${off} ${steps}`);
    // Beside a time already set it is a thing of its own, until the last step.
    await env.press(D(5));
    steps = await env.sleep(5);
    now = await env.at(599.5);
    t(n('...beside a time it stays on while that is changed'), steps === '30 min,60 min,90 min,120 min,end of this video' && now === `599.5 ${STOPPED}`, `${steps} | ${now}`);

    await env.sleep(6);
    env.win.location.hash = '#/watch?v=zyxwvutsrqp';
    await wait(30);
    steps = await env.sleep(1);
    t(n('...ended by another video, the sleep timer starts again at 15'), steps === '15 min', steps);

    // The address and the player name no video for a moment: it cannot be turned on there, but off.
    env.win.location.hash = '#/watch?v=' + VIDEO_ID;
    await wait(30);
    await env.press(D(5));
    await env.sleep(4);
    env.win.location.hash = '#/watch?list=PL0123456789';
    await wait(30);
    steps = await env.sleep(1);
    now = await env.at(599.5);
    t(n('...with no video known, past 120 min both are off'), steps === 'off' && now === '599.5 playing', `${steps} | ${now}`);
    t(n('no errors (the sleep timer\'s last step)'), env.errors.length === 0, env.errors[0]);
  }

  // ---- A page opened over the video (Subscriptions by its key, a channel) ----
  // The video stays in the player, paused, and Back goes on with it; the previews of that
  // page's tiles play in the same player and <video>. For a video left for good YouTube
  // stops its player (5) and unloads the video.
  for (const [name, key, atEnd] of [['repeat', D(1), '0 playing'], ['stop after this video', D(5), `599.5 ${STOPPED}`]]) {
    const over = async (how) => {
      const env = await bootStop();
      const player = { id: VIDEO_ID, state: 1 };
      env.player.getVideoData = () => ({ video_id: player.id, isLive: false });
      env.player.getPlayerState = () => player.state;
      const page = async (type, hash) => { env.doc.body.className = 'WEB_PAGE_TYPE_' + type; env.win.location.hash = hash; await wait(30); };
      const unload = () => { env.vs.time = 0; env.video.dispatchEvent(new env.win.Event('emptied')); };
      const load = (id) => { Object.assign(player, { id, state: 3 }); unload(); player.state = 1; env.vs.paused = false; };
      const tv = {
        cover: async () => { env.vs.paused = true; player.state = 2; await page('BROWSE', '#/browse?c=FEsubscriptions'); },
        // The preview comes to its own end: what is done to it there.
        preview: async () => { load('previewPREV'); return env.at(599.5); },
        back: async () => { await page('WATCH', '#/watch?v=' + VIDEO_ID); env.vs.paused = false; },
        goHome: () => page('BROWSE', '#/'),
        goShort: async () => { await page('SHORTS', '#/shorts/short000001'); load('short000001'); },
        stop: () => { player.state = 5; },
        load, unload
      };
      await env.press(key);
      const said = await how(tv, env);
      Object.assign(player, { state: 1 });
      const now = await env.at(599.5);
      t(n(`no errors (${name}, a page over the video)`), env.errors.length === 0, env.errors[0]);
      return { now, said };
    };
    let r = await over(async (tv) => { await tv.cover(); await tv.back(); });
    t(n(`${name}: a page opened over the video and Back, and it is still on`), r.now === atEnd, r.now);
    // YouTube's player gone from under the page, and the video opened anew.
    r = await over(async (tv, env) => {
      await tv.cover();
      const { getPlayerState, getVideoData } = env.player;
      env.player.getPlayerState = () => { throw new TypeError('no player'); };
      env.player.getVideoData = () => null;
      tv.unload();
      Object.assign(env.player, { getPlayerState, getVideoData });
      await tv.back();
    });
    t(n('...with the player gone meanwhile it is off'), r.now !== atEnd, r.now);
    // Sound only on a paused video cues it: stopped, unloaded, under its own id.
    r = await over(async (tv) => { await tv.cover(); await tv.back(); tv.stop(); tv.unload(); tv.load(VIDEO_ID); });
    t(n('...and after Sound only there, too'), r.now === atEnd, r.now);
    r = await over(async (tv) => { await tv.cover(); const said = await tv.preview(); await tv.back(); tv.load(VIDEO_ID); return said; });
    t(n('...also where a preview of its tiles played meanwhile'), r.now === atEnd, r.now);
    t(n('...which is left alone at its own end'), r.said === '599.5 playing', r.said);
    // YouTube stops its player for that one, too.
    r = await over(async (tv) => { await tv.cover(); await tv.preview(); tv.stop(); tv.unload(); await tv.back(); tv.load(VIDEO_ID); });
    t(n('...and where that was stopped before Back'), r.now === atEnd, r.now);
    // The page is back before the player has the video again.
    r = await over(async (tv, env) => { await tv.cover(); await tv.preview(); await tv.back(); const said = await env.at(599.5); tv.load(VIDEO_ID); return said; });
    t(n('...for as long as it is still there after Back, too'), r.said === '599.5 playing' && r.now === atEnd, `${r.said} | ${r.now}`);
    for (const [way, how] of [
      ['left for Home', async (tv) => { tv.stop(); await tv.goHome(); tv.unload(); }],
      ['left, its player stopped only a moment after', async (tv) => { await tv.goHome(); await wait(600); tv.stop(); tv.unload(); }],
      ['left from the page over it', async (tv) => { await tv.cover(); tv.stop(); tv.unload(); }],
      ['left from there for Home, after a preview', async (tv) => { await tv.cover(); await tv.preview(); await tv.goHome(); tv.stop(); tv.unload(); }],
      ['left for a Short', (tv) => tv.goShort()]
    ]) {
      r = await over(async (tv) => { await how(tv); await tv.back(); tv.load(VIDEO_ID); });
      t(n(`${name}: ${way}, it is off, also in the same video opened again`), r.now === '599.5 playing', r.now);
    }
  }

  // ---- Refresh Page (what it sends on each page: page-store-test) ----
  {
    const env = await boot();
    const sent = [];
    const resolveCommand = (cmd) => { if (cmd.signalAction) sent.push(cmd.signalAction.signal); return true; };
    env.win._yttv = { resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand } }) };
    await env.press(D(K.refresh));
    t(n('refresh on the watch page: refused, with a toast'), /Cannot refresh on player pages/.test(env.toasts()), env.toasts());
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await wait(30);
    const taken = await env.press(D(K.refresh));
    await until(() => sent.length, 3000);
    t(n('...on the home screen: a soft reload, the only one'), taken === true && sent.join() === 'SOFT_RELOAD_PAGE', sent.join());
  }

  // ---- The SponsorBlock actions ----
  {
    const env = await boot();
    await env.press(D(K.sbPrev));
    t(n('skip to last segment without SponsorBlock: "SponsorBlock not loaded"'), /SponsorBlock not loaded/.test(env.toasts()), env.toasts());
    let back = false;
    env.win.sponsorblock = { skipToPreviousSegment: () => back };
    await env.press(D(K.sbPrev));
    t(n('...no segment behind: "No previous segment found"'), /No previous segment found/.test(env.toasts()), env.toasts());
    back = true;
    await env.press(D(K.sbPrev));
    t(n('...a segment behind: no toast from the shortcut'), env.toasts() === '', env.toasts());

    env.win.sponsorblock = null;
    await env.press(KEY.BLUE);
    t(n('blue (manual skip) without SponsorBlock: "SponsorBlock not loaded"'), /SponsorBlock not loaded/.test(env.toasts()), env.toasts());
    let handled = false;
    env.win.sponsorblock = { handleBlueButton: () => handled };
    await env.press(KEY.BLUE);
    t(n('...nothing to skip: "No action available"'), /No action available/.test(env.toasts()), env.toasts());
    handled = true;
    await env.press(KEY.BLUE);
    t(n('...a segment skipped: no toast from the shortcut'), env.toasts() === '', env.toasts());
    env.win.sponsorblock = { handleBlueButton: () => { throw new Error('segment gone'); } };
    await env.press(KEY.BLUE);
    t(n('...the handler failing: its error in a toast'), /Error: segment gone/.test(env.toasts()), env.toasts());
    t(n('SponsorBlock actions: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- The OLED blackout: over SponsorBlock's layers, its keep-alive, switching it off ----
  {
    const env = await boot({}, { page: 'WEB_PAGE_TYPE_BROWSE' });
    await env.press(KEY.RED);
    const overlay = env.doc.getElementById('oled-black-overlay');
    const keepAlive = env.long.filter((h) => h.kind === 'interval' && h.ms === 30 * 60000);
    t(n('red: the blackout covers the screen, with a toast'), !!overlay && overlay.style.zIndex === '10000' &&
      env.doc.documentElement.classList.contains('foxtended-oled-blackout') && /Black screen on/.test(env.toasts()), env.toasts());
    t(n('...and keeps YouTube\'s activity time fresh every 30 minutes'), keepAlive.length === 1);
    env.sent.length = 0;
    env.sentAt.length = 0;
    keepAlive[0].fn();
    await wait(300);
    const gap = env.sentAt.length === 2 ? env.sentAt[1] - env.sentAt[0] : -1;
    t(n('...with two presses of Up, a quarter second apart'), env.sent.join() === `${KEY.UP},${KEY.UP}` &&
      gap >= 240, `${env.sent.join()} gap=${gap}`);
    await env.press(KEY.RED);
    t(n('red again: the blackout ends, with a toast'), !env.doc.getElementById('oled-black-overlay') &&
      !env.doc.documentElement.classList.contains('foxtended-oled-blackout') && /Black screen off/.test(env.toasts()), env.toasts());
    t(n('...and the keep-alive stops'), env.long.filter((h) => h.kind === 'interval').length === 0);
  }
  {
    // Left and come back to (Quick Start+ keeps the app running): not black.
    // LG's voice search only takes the focus: the screen stays black.
    const env = await boot({}, { page: 'WEB_PAGE_TYPE_BROWSE' });
    let hidden = false;
    Object.defineProperty(env.doc, 'hidden', { configurable: true, get: () => hidden });
    const visibility = (now) => { hidden = now; env.doc.dispatchEvent(new env.win.Event('visibilitychange')); };
    const state = () => [!!env.doc.getElementById('oled-black-overlay'),
      env.doc.documentElement.classList.contains('foxtended-oled-blackout'),
      env.long.filter((h) => h.kind === 'interval').length].join();
    await env.press(KEY.RED);
    env.win.dispatchEvent(new env.win.Event('blur'));
    visibility(false);
    t(n('blackout, the app still on the screen: it stays'), state() === 'true,true,1', state());
    visibility(true);
    t(n('blackout, the app left: the layer, its mark and its keep-alive go'), state() === 'false,false,0', state());
    visibility(false);
    await env.press(KEY.RED);
    t(n('...back in the app: red turns it on, not off'), state() === 'true,true,1' && /Black screen on/.test(env.toasts()),
      `${state()} ${env.toasts()}`);
  }

  // The black screen: any button only brings the picture back. YouTube and the
  // app get nothing of that press, and all of the next one.
  {
    // What still comes through to YouTube, whose first listeners are on the window or the document.
    const youtube = (env) => {
      const got = [];
      for (const type of ['keydown', 'keyup', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'wheel']) {
        env.win.addEventListener(type, (e) => { got.push(/^key/.test(type) ? `${type} ${e.keyCode}` : type); }, true);
      }
      return got;
    };
    const isBlack = (env) => !!env.doc.getElementById('oled-black-overlay') && env.doc.documentElement.classList.contains('foxtended-oled-blackout');
    const send = (env, key, type, init) => trustedKey(env.win, key, env.doc.body, type, init);
    // The keys come one after the other as a TV sends them: all down, held for `ms`, all up.
    const pressAll = async (env, keys, ms = 60) => {
      env.clearToasts();
      for (const key of keys) send(env, key, 'keydown');
      for (let at = 450; at < ms; at += 120) {
        await wait(at === 450 ? 450 : 120);
        for (const key of keys) send(env, key, 'keydown', { repeat: true });
      }
      await wait(ms < 450 ? ms : 120);
      for (const key of keys) send(env, key, 'keyup');
      await wait(150);
    };
    const goBlack = async (env) => { await pressAll(env, [KEY.RED]); return isBlack(env); };

    const env = await boot({ seekStep: '10', shortcut_key_1: 'seek_15_fwd', shortcut_key_blue: 'none', shortcut_hold_green: 'sleep_timer', shortcut_key_33: 'seek_15_fwd' },
      { html: '<yt-focus-container idomkey="controls"></yt-focus-container>' });
    const got = youtube(env);
    const did = () => [env.vs.pauses, env.vs.jumps.length, env.long.filter((h) => h.kind === 'timeout').length].join();
    // [what is pressed, its codes, how long, what YouTube gets of the next press, what the app does with that]
    for (const [label, keys, ms, theirs, ours] of [
      ['OK', [13], 60, 'keydown 13,keyup 13', '0,0,0'],
      ['Back', [KEY.BACK], 60, `keydown ${KEY.BACK},keyup ${KEY.BACK}`, '0,0,0'],
      ['OK, held', [13], 700, 'keydown 13,keydown 13,keydown 13,keydown 13,keyup 13', '0,0,0'],
      ['a colour with nothing on it, two codes', [KEY.BLUE, 167], 60, `keydown ${KEY.BLUE},keydown 167,keyup ${KEY.BLUE},keyup 167`, '0,0,0'],
      ['a number with an action', [D(1)], 60, 'keyup 49', '0,1,0'],
      ['Channel up with an action', [33], 60, 'keyup 33', '0,1,0'],
      ['P- with none', [34], 60, 'keydown 34,keyup 34', '0,0,0'],
      ['Right with Left and Right jump, held', [39], 700, '', '0,2,0'],
      ['a colour with an action, two codes', [KEY.YELLOW, 170], 60, `keyup ${KEY.YELLOW},keyup 170`, '1,0,0'],
      ['a colour with a second action, held for it', [KEY.GREEN, 172], 2500, 'keyup 172', '0,0,1']
    ]) {
      await wait(1500);
      env.vs.paused = false;
      const wasBlack = await goBlack(env);
      got.length = 0;
      const before = did();
      await pressAll(env, keys, ms);
      const reached = got.filter((e) => /^keydown/.test(e)).join();
      t(n(`black screen, ${label}: only the picture comes back`), wasBlack && !isBlack(env) && reached === '' && did() === before &&
        env.toasts() === 'Black screen off', `${wasBlack} ${isBlack(env)} "${reached}" ${before} > ${did()} ${env.toasts()}`);
      // The control: the same press again, with the picture on.
      await wait(1500);
      env.vs.jumps.length = env.vs.pauses = env.long.length = got.length = 0;
      await pressAll(env, keys, ms);
      await wait(300);
      t(n(`...the next ${label} does what it does`), got.join() === theirs && did() === ours, `"${got.join()}" ${did()}`);
      env.vs.jumps.length = env.vs.pauses = env.long.length = 0;
    }
    env.win.foxtended_showOptionsPanel(false);

    // The release of that press is no one's either.
    await wait(1500);
    await goBlack(env);
    got.length = 0;
    await pressAll(env, [13]);
    t(n('black screen: the release of the press does not reach YouTube'), !isBlack(env) && got.join() === '', got.join());
    // One that is lost (a panel of the TV comes up) does not keep the key.
    await goBlack(env);
    send(env, 13, 'keydown');
    await wait(2100);
    got.length = 0;
    await pressAll(env, [13]);
    t(n('...a release that is lost: the key is YouTube\'s again 2 s later'), !isBlack(env) && got.join() === 'keydown 13,keyup 13', got.join());

    // Its own key: both codes, on and off, and on again.
    const seen = [];
    for (let i = 0; i < 3; i++) { await pressAll(env, [KEY.RED, 166]); seen.push(`${isBlack(env)} ${env.toasts()}`); }
    t(n('black screen: its own key, two codes a press'), seen.join(', ') === 'true Black screen on, false Black screen off, true Black screen on', seen.join(', '));
    // On a busy TV two taps are read at once: the second is not a press of its own.
    env.clearToasts();
    for (const type of ['keydown', 'keyup', 'keydown', 'keyup']) send(env, KEY.RED, type);
    t(n('...tapped twice on a busy TV: off, not on again'), !isBlack(env) && env.toasts() === 'Black screen off', env.toasts());
    await wait(1500);

    // What is no button.
    await goBlack(env);
    got.length = 0;
    for (const code of [1536, 1537]) for (const type of ['keydown', 'keyup']) send(env, code, type);
    const keepAwake = env.long.find((h) => h.kind === 'interval');
    if (keepAwake) keepAwake.fn();
    await wait(300);
    send(env, 38, 'keydown', { isTrusted: false });
    const under = () => env.doc.getElementById('oled-black-overlay') || env.doc.body;
    const mouse = (type, init) => {
      const e = new env.win.MouseEvent(type, Object.assign({ bubbles: true, cancelable: true }, init));
      under().dispatchEvent(e);
      return e.defaultPrevented;
    };
    mouse('mousemove', { clientX: 300, clientY: 200 });
    const wheel = new env.win.Event('wheel', { bubbles: true, cancelable: true });
    wheel.deltaY = 100;
    under().dispatchEvent(wheel);
    t(n('black screen: the pointer coming, going and moving, the wheel, the app\'s own Up and YouTube\'s keys leave it on'), isBlack(env) &&
      got.join() === 'keydown 1536,keyup 1536,keydown 1537,keyup 1537,keydown 38,keyup 38,keydown 38,keyup 38,keydown 38,wheel', got.join());

    // A click of the Magic Remote: YouTube makes an OK of its mousedown.
    got.length = 0;
    env.clearToasts();
    const kept = ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].map((type) => mouse(type)).join();
    const blackYet = isBlack(env);
    mouse('click');
    t(n('black screen, a click: only the picture comes back'), blackYet && !isBlack(env) && got.join() === '' && env.toasts() === 'Black screen off',
      `${blackYet} ${isBlack(env)} "${got.join()}" ${env.toasts()}`);
    t(n('...and the focus stays where it was (no default of the mousedown)'), kept.split(',')[1] === 'true', kept);
    const after = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].map((type) => mouse(type)).join();
    t(n('...the next click is YouTube\'s'), got.join() === 'pointerdown,mousedown,pointerup,mouseup,click' && after === 'false,false,false,false,false', `${got.join()} ${after}`);
    t(n('black screen, any button: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }
  {
    // On the second action of a key: what that key still sends does not end it.
    const env = await boot({ shortcut_key_red: 'none', shortcut_hold_red: 'oled_toggle' });
    const isBlack = () => !!env.doc.getElementById('oled-black-overlay');
    const red = (type, init) => { for (const code of [KEY.RED, 166]) trustedKey(env.win, code, env.doc.body, type, init); };
    red('keydown');
    await wait(450);
    for (let i = 0; i < 20; i++) { red('keydown', { repeat: true }); await wait(120); }
    red('keyup');
    t(n('black screen on Red, held: on after 2 s, and it stays as the key is let go'), isBlack() && /Black screen on$/.test(env.toasts()), env.toasts());
    await wait(500);
    red('keydown');
    t(n('...the next press ends it at once'), !isBlack());
    await wait(450);
    for (let i = 0; i < 20; i++) { red('keydown', { repeat: true }); await wait(120); }
    red('keyup');
    t(n('...held on for 2 s it does not come back'), !isBlack());
    env.win.close();
  }

  // ---- Play / Pause: the controls YouTube shows on a pause ----
  {
    const env = await boot({}, { html: '<yt-focus-container idomkey="controls"></yt-focus-container><div class="webOs-watch"></div>', gap: 20 });
    const controls = env.doc.querySelector('yt-focus-container[idomkey="controls"]');
    const clock = env.doc.querySelector('.webOs-watch');
    await env.press(KEY.YELLOW);
    t(n('play/pause: pauses a playing video'), env.vs.pauses === 1 && /Paused/.test(env.toasts()), env.toasts());
    t(n('...hiding the controls and the clock for a moment'), env.doc.body.classList.contains('foxtended-hide-controls') &&
      clock.style.opacity === '0');
    // YouTube shows its controls on the pause: the shortcut closes them with Back.
    controls.classList.add('zylon-focus');
    await wait(300);
    t(n('...the controls YouTube opened are closed with Back'), env.backs() === 1, env.sent.join());
    await wait(600);
    t(n('...and the controls and clock come back after'), !env.doc.body.classList.contains('foxtended-hide-controls') &&
      clock.style.opacity === '');
    await wait(600); // the pause's longer debounce
    await env.press(KEY.YELLOW);
    t(n('play/pause again: plays'), env.vs.plays === 1 && env.vs.paused === false && /Playing/.test(env.toasts()), env.toasts());
    await wait(150);
    // The controls on screen when pausing: left as they are.
    await env.press(KEY.YELLOW);
    await wait(300);
    t(n('pausing with the controls on screen leaves them (no hiding, no Back)'), env.vs.pauses === 2 &&
      !env.doc.body.classList.contains('foxtended-hide-controls') && env.backs() === 1, env.sent.join());
  }

  // ---- Chapters ----
  // Without usable chapter data in the renderer the visible bar gives them.
  for (const [label, chapters] of [
    ['empty data (control)', []],
    ['null entry', [null]],
    ['null start', [{ start: null }]]
  ]) {
    const bar = '<ytlr-multi-markers-player-bar-renderer><div idomkey="progress-bar">' +
      '<div idomkey="chapter-0" style="width: 50%"></div>' +
      '<div idomkey="chapter-1" style="width: 50%"></div>' +
      '<div idomkey="playhead"></div></div></ytlr-multi-markers-player-bar-renderer>';
    const env = await boot({ shortcut_key_0: 'chapter_skip_prev' }, { html: bar });
    env.doc.querySelector('ytlr-multi-markers-player-bar-renderer').__instance = {
      props: { data: { chapters } }
    };
    env.vs.time = 100;
    await env.press(D(5));
    t(n(`chapter fallback (${label}): next key seeks to 300 seconds`),
      env.vs.time === 300 && /Next Chapter/.test(env.toasts()), `${env.vs.time} ${env.toasts()}`);
    env.vs.time = 320;
    await env.press(D(0));
    t(n(`chapter fallback (${label}): previous key seeks to 300 seconds`),
      env.vs.time === 300, String(env.vs.time));
    t(n(`chapter fallback (${label}): no page errors`), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // Four chapters of a quarter each: 0:00, 2:30, 5:00, 7:30 of a 10-minute video.
    const bar = '<ytlr-multi-markers-player-bar-renderer><div idomkey="progress-bar">' +
      [0, 1, 2, 3].map((i) => `<div idomkey="chapter-${i}" style="width: 25%"></div>`).join('') +
      '<div idomkey="playhead"></div></div></ytlr-multi-markers-player-bar-renderer>';
    const env = await boot({ shortcut_key_0: 'chapter_skip_prev' }, { html: bar });
    env.vs.time = 100;
    await env.press(D(5));
    t(n('next chapter: to the start of the next one'), env.vs.time === 150 && /Next Chapter/.test(env.toasts()), `${env.vs.time} ${env.toasts()}`);
    env.vs.time = 200;
    await env.press(D(0));
    t(n('previous chapter, well into one: back to its start'), env.vs.time === 150 &&
      /Previous Chapter/.test(env.toasts()), `${env.vs.time} ${env.toasts()}`);
    env.vs.time = 151;
    await env.press(D(0));
    t(n('previous chapter, just after a start: to the chapter before'), env.vs.time === 0, String(env.vs.time));
    env.vs.time = 500;
    await env.press(D(5));
    t(n('next chapter in the last one: "No next chapter", nothing moves'), env.vs.time === 500 &&
      /No next chapter/.test(env.toasts()), env.toasts());
  }
  {
    // The renderer's data has the chapters' own starts. The bar's widths are whole pixels and, on a
    // long video, cover only some chapters: here two halves (0:00, 5:00) for four chapters.
    const bar = '<ytlr-multi-markers-player-bar-renderer><div idomkey="progress-bar">' +
      '<div idomkey="chapter-0" style="width: 50%"></div><div idomkey="chapter-1" style="width: 50%"></div>' +
      '<div idomkey="playhead"></div></div></ytlr-multi-markers-player-bar-renderer>';
    const env = await boot({ shortcut_key_0: 'chapter_skip_prev' }, { html: bar });
    env.doc.querySelector('ytlr-multi-markers-player-bar-renderer').__instance =
      {
        props: {
          data: {
            chapters: [
              { start: 0, title: { simpleText: 'Intro' } },
              { start: 70, title: { simpleText: 'Setup' } },
              { start: 333, title: { runs: [{ text: 'The ' }, { text: 'build' }] } },
              { start: 480 }
            ]
          }
        }
      };
    // The newest notice, whole.
    const notice = () => {
      const messages = env.doc.querySelectorAll('.foxtended-notification-container .message');
      return messages.length ? messages[messages.length - 1].textContent : '';
    };
    env.vs.time = 10;
    await env.press(D(5));
    t(n('next chapter: the notice names it (a simpleText title)'), env.vs.time === 70 && notice() === 'Next Chapter: Setup',
      `${env.vs.time} ${notice()}`);
    env.vs.time = 100;
    await env.press(D(5));
    t(n('next chapter: the start the data gives (5:33), not the bar\'s 5:00'), env.vs.time === 333, String(env.vs.time));
    t(n('next chapter: the notice names it (a title in runs)'), notice() === 'Next Chapter: The build', notice());
    env.vs.time = 400;
    await env.press(D(0));
    t(n('previous chapter: back to the data\'s start too'), env.vs.time === 333, String(env.vs.time));
    t(n('previous chapter: the notice names it'), notice() === 'Previous Chapter: The build', notice());
    env.vs.time = 400;
    await env.press(D(5));
    t(n('a chapter with no name: the plain notice'), env.vs.time === 480 && notice() === 'Next Chapter', notice());
  }
  {
    // A bar with no chapter markers on it.
    const env = await boot({}, { html: '<ytlr-multi-markers-player-bar-renderer><div idomkey="progress-bar"><div idomkey="playhead"></div></div></ytlr-multi-markers-player-bar-renderer>' });
    await env.press(D(5));
    t(n('a progress bar without chapters: "No chapters found"'), /No chapters found/.test(env.toasts()) && env.vs.time === 100, env.toasts());
  }
  {
    // No progress bar: OK opens the controls to load it, then Back closes them.
    const env = await boot();
    const ENTER = 13;
    await env.press(D(5));
    t(n('no progress bar: OK is sent to bring up the controls, with a toast'), env.sent.indexOf(ENTER) !== -1 &&
      /Loading chapters/.test(env.toasts()), `${env.sent.join()} ${env.toasts()}`);
    await wait(900);
    t(n('...still none: "No chapters found" and Back to close the controls'), /No chapters found/.test(env.toasts()) &&
      env.backs() === 1, `${env.sent.join()} ${env.toasts()}`);
  }

  // The controls up already: the OK would press what has the focus there.
  for (const up of [true, false]) {
    const env = await boot({}, { html: '<yt-focus-container idomkey="controls"><yt-button-container tabindex="-1"></yt-button-container></yt-focus-container>' });
    if (up) env.doc.querySelector('[idomkey="controls"] yt-button-container').focus();
    await env.press(D(5));
    await wait(900);
    t(n(up ? 'no progress bar, the focus on the controls: no OK is sent, "No chapters found"' : '...the controls hidden (control): OK is sent'),
      env.sent.filter((c) => c === 13).length === (up ? 0 : 1) && /No chapters found/.test(env.toasts()), `${env.sent.join()} ${env.toasts()}`);
  }

  // A chapter lookup that waits belongs to the video that asked for it. Its 500
  // ms wait and the closing Back's 250 ms are held and run by the test; 'none'
  // is the control, where it seeks and closes the controls.
  for (const change of ['none', 'left watch', 'reused video']) {
    const env = await boot({}, { gap: 10 });
    const lookup = holdTimeouts(env, 500);
    const back = holdTimeouts(env, 250);
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let id = VIDEO_ID;
    player.getVideoData = () => ({ video_id: id });
    await env.press(D(5));
    t(n(`pending chapters, ${change}: the lookup is waiting`), /Loading chapters/.test(env.toasts()) && env.vs.time === 100, env.toasts());
    if (change === 'left watch') env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    else if (change === 'reused video') id = 'newvideo123'; // YouTube can reuse the element before updating the route.
    player.insertAdjacentHTML('afterend', '<ytlr-multi-markers-player-bar-renderer><div idomkey="progress-bar"><div idomkey="chapter-0" style="width:50%"></div><div idomkey="chapter-1" style="width:50%"></div></div></ytlr-multi-markers-player-bar-renderer>');
    await wait(30);
    lookup.run();
    await wait(30);
    back.run();
    await wait(30);
    if (change === 'none') {
      t(n('pending chapters, no change: it seeks to the next chapter and closes the controls'),
        env.vs.time === 300 && env.backs() === 1, `${env.vs.time} ${env.sent.join()}`);
    } else {
      t(n(`pending chapters, ${change}: no stale seek`), env.vs.time === 100, String(env.vs.time));
      t(n(`pending chapters, ${change}: no stale Back`), env.backs() === 0, env.sent.join());
    }
    env.win.close();
  }
  for (const navigate of [false, true]) {
    // No chapters: a navigation cancels the lookup's queued closing Back.
    const env = await boot({}, { gap: 10 });
    const lookup = holdTimeouts(env, 500);
    const back = holdTimeouts(env, 250);
    await env.press(D(5));
    await wait(30);
    lookup.run();
    await wait(30);
    t(n(`chapter controls${navigate ? '' : ' (control)'}: the lookup found nothing`), /No chapters found/.test(env.toasts()) &&
      env.backs() === 0, `${env.sent.join()} ${env.toasts()}`);
    if (navigate) {
      env.win.location.hash = '#/';
      env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    }
    await wait(30);
    back.run();
    t(n(navigate ? '...navigation before it runs: the queued Back is cancelled' : '...with no navigation its queued Back is sent'),
      env.backs() === (navigate ? 0 : 1), env.sent.join());
    env.win.close();
  }
  {
    // A lookup dropped by A -> B -> A: the next press loads the bar again.
    const env = await boot({}, { gap: 10 });
    const lookup = holdTimeouts(env, 500);
    const ENTER = 13;
    await env.press(D(5));
    env.win.location.hash = '#/watch?v=newvideo123';
    await wait(10);
    env.win.location.hash = '#/watch?v=' + VIDEO_ID;
    await wait(30);
    lookup.run();
    await wait(520); // past the shortcut's 500 ms debounce
    await env.press(D(5));
    t(n('chapter lookup discarded by A -> B -> A: the next press loads the bar again'),
      env.sent.filter((c) => c === ENTER).length === 2 && /Loading chapters/.test(env.toasts()), `${env.sent.join()} ${env.toasts()}`);
    env.win.close();
  }
  {
    // An id unreadable on the next press is the same video: no second Enter.
    const env = await boot({}, { gap: 10 });
    const lookup = holdTimeouts(env, 500);
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let readable = true;
    player.getVideoData = () => { if (!readable) throw new Error('no data'); return { video_id: VIDEO_ID }; };
    const ENTER = 13;
    await env.press(D(5));
    await wait(30);
    lookup.run();
    await wait(520); // past the shortcut's 500 ms debounce
    readable = false;
    await env.press(D(5));
    t(n('chapter lookup done, the id unreadable on the next press: no second Enter'),
      env.sent.filter((c) => c === ENTER).length === 1 && lookup.count() === 0, `${env.sent.join()} held ${lookup.count()}`);
    env.win.close();
  }
  {
    // An id that is no string is unreadable, not a change: the lookup seeks.
    const env = await boot({}, { gap: 10 });
    const lookup = holdTimeouts(env, 500);
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    player.getVideoData = () => ({ video_id: {} });
    await env.press(D(5));
    player.insertAdjacentHTML('afterend', '<ytlr-multi-markers-player-bar-renderer><div idomkey="progress-bar"><div idomkey="chapter-0" style="width:50%"></div><div idomkey="chapter-1" style="width:50%"></div></div></ytlr-multi-markers-player-bar-renderer>');
    await wait(30);
    lookup.run();
    await wait(30);
    t(n('chapter lookup with an id that is no string: it still seeks'), env.vs.time === 300, String(env.vs.time));
    env.win.close();
  }

  {
    // The old lookup still waits: a press on the new video loads its own bar.
    const env = await boot({}, { gap: 10 });
    const lookups = holdTimeouts(env, 500);
    const ENTER = 13;
    await env.press(D(5));
    env.win.location.hash = '#/watch?v=newvideo123';
    await wait(520); // past the shortcut's 500 ms debounce
    await env.press(D(5));
    t(n('chapter lookup on A still waiting: a press on B is taken and sends its own Enter'),
      env.sent.filter((c) => c === ENTER).length === 2 && lookups.count() === 2, `${env.sent.join()} held ${lookups.count()}`);
    // A's wait ends first, then B's: A's leaves B's lookup alone, and B seeks.
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    player.insertAdjacentHTML('afterend', '<ytlr-multi-markers-player-bar-renderer><div idomkey="progress-bar"><div idomkey="chapter-0" style="width:50%"></div><div idomkey="chapter-1" style="width:50%"></div></div></ytlr-multi-markers-player-bar-renderer>');
    lookups.runFirst();
    await wait(30);
    t(n('...A\'s wait ending first does not seek'), env.vs.time === 100, String(env.vs.time));
    lookups.runFirst();
    await wait(30);
    t(n('...then B\'s lookup seeks to the next chapter'), env.vs.time === 300, String(env.vs.time));
    env.win.close();
  }

  // ---- Fast forward and rewind ----
  // The first press jumps at once, those that follow within 1.2 s of the last
  // one together, 200 ms after the last.
  {
    const env = await boot({ shortcut_key_1: 'seek_15_fwd', shortcut_key_2: 'seek_15_back' }, { gap: 100 });
    const down = (n1) => trustedKey(env.win, D(n1), env.doc.body);
    down(1);
    t(n('fast forward: the video jumps with the press, by nothing but it'), env.vs.jumps.join() === '105', env.vs.jumps.join());
    trustedKey(env.win, D(1), env.doc.body, 'keyup');
    await wait(1150);
    env.clearToasts();
    await env.press(D(1));
    t(n('...another 1.15 s later adds to it: one toast with the total'), /Skipped \+10s/.test(env.toasts()), env.toasts());
    t(n('...and waits, in case more come'), env.vs.jumps.join() === '105', env.vs.jumps.join());
    await env.press(D(1));
    await wait(80);
    t(n('...more did: still waiting 180 ms after the last'), env.vs.jumps.join() === '105', env.vs.jumps.join());
    await wait(40);
    t(n('...then one jump by both'), env.vs.jumps.join() === '105,115', env.vs.jumps.join());
    await env.press(D(2));
    t(n('rewind after it: the toast counts from the turn'), /Skipped -5s/.test(env.toasts()), env.toasts());
    await wait(150);
    t(n('...and the video goes back by 5'), env.vs.jumps.join() === '105,115,110', env.vs.jumps.join());
    await wait(1250);
    down(2);
    t(n('1.2 s after the last press the next one jumps at once again'), env.vs.jumps.join() === '105,115,110,105', env.vs.jumps.join());
    await wait(1500);
    t(n('...and nothing comes after it'), env.vs.jumps.join() === '105,115,110,105', env.vs.jumps.join());
    env.win.close();
  }

  // The same for Left/Right and for the wheel on the seek bar.
  {
    const env = await boot({ seekStep: '10', enableScrollSeek: true }, { html: '<yt-focus-container idomkey="controls"></yt-focus-container>' });
    const [LEFT, RIGHT] = [37, 39];
    trustedKey(env.win, RIGHT, env.doc.body);
    t(n('Right with Left and Right jump: the video jumps with the press'), env.vs.jumps.join() === '110', env.vs.jumps.join());
    // Held: the first repeat comes after 0.45 s, then one every 0.12 s.
    await wait(450);
    for (let i = 0; i < 5; i++) { trustedKey(env.win, RIGHT, env.doc.body, 'keydown', { repeat: true }); await wait(120); }
    t(n('...held: its repeats wait for the last one'), env.vs.jumps.join() === '110', env.vs.jumps.join());
    trustedKey(env.win, RIGHT, env.doc.body, 'keyup');
    await wait(200);
    t(n('...then make one jump'), env.vs.jumps.join() === '110,160', env.vs.jumps.join());
    await wait(1300);
    trustedKey(env.win, LEFT, env.doc.body);
    trustedKey(env.win, LEFT, env.doc.body, 'keyup');
    t(n('Left: back with the press'), env.vs.jumps.join() === '110,160,150', env.vs.jumps.join());
    await wait(1300);

    const bar = env.doc.createElement('ytlr-progress-bar');
    bar.className = 'zylon-focus';
    env.doc.querySelector('ytlr-app').appendChild(bar);
    const notch = (deltaY) => {
      const evt = new env.win.Event('wheel', { bubbles: true, cancelable: true });
      evt.deltaY = deltaY;
      bar.dispatchEvent(evt);
      return evt.defaultPrevented;
    };
    env.vs.jumps.length = 0;
    const taken = notch(-100);
    t(n('the wheel on the seek bar: the first notch jumps at once'), taken && env.vs.jumps.join() === '160', env.vs.jumps.join());
    notch(-100);
    notch(-100);
    t(n('...those that follow wait'), env.vs.jumps.join() === '160', env.vs.jumps.join());
    await wait(210);
    t(n('...and make one jump'), env.vs.jumps.join() === '160,180', env.vs.jumps.join());
    env.win.close();
  }

  // A held key writes into the message's own text node: a new node would wake every observer of the page.
  {
    const env = await boot({ shortcut_key_1: 'seek_15_fwd' }, { gap: 60 });
    let added = 0;
    new env.win.MutationObserver((records) => { added += records.length; }).observe(env.doc.body, { childList: true, subtree: true });
    const jump = async () => {
      added = 0;
      trustedKey(env.win, D(1), env.doc.body);
      trustedKey(env.win, D(1), env.doc.body, 'keyup');
      await wait(60);
      return env.toasts();
    };
    let said = await jump();
    t(n('a jump\'s message: control: a new one is added to the page'), said === 'Skipped +5s · 1:45' && added > 0, `${said} ${added}`);
    said = await jump();
    t(n('...the next press writes the sum into it, nothing is added'), said === 'Skipped +10s · 1:50' && added === 0, `${said} ${added}`);
    const message = env.doc.querySelector('.foxtended-notification-container .message');
    message.appendChild(env.doc.createElement('img'));
    said = await jump();
    t(n('...one with more in it than its text (an emoji drawn) is written whole'), said === 'Skipped +15s · 1:55' && message.childNodes.length === 1,
      `${said} ${message.childNodes.length}`);
    env.win.close();
  }

  // YouTube's player does not notice a jump made while a seek of its own is
  // open, and goes back after 3 s.
  {
    const env = await boot({ shortcut_key_1: 'seek_15_fwd' }, { gap: 60 });
    env.vs.time = 300;
    env.vs.seeking = true;
    await env.press(D(1));
    await wait(1500);
    t(n('a press while the video is on its way to another place: no jump yet, past the 1.2 s too'), env.vs.jumps.length === 0, env.vs.jumps.join());
    env.clearToasts();
    await env.press(D(1));
    t(n('...another one adds to it'), /Skipped \+10s/.test(env.toasts()) && env.vs.jumps.length === 0, `${env.toasts()} ${env.vs.jumps.join()}`);
    await wait(300);
    env.vs.seeking = false;
    await wait(100);
    t(n('...there, it makes one jump by both'), env.vs.jumps.join() === '310', env.vs.jumps.join());
    await wait(1300);
    trustedKey(env.win, D(1), env.doc.body);
    trustedKey(env.win, D(1), env.doc.body, 'keyup');
    t(n('...and the next press jumps at once'), env.vs.jumps.join() === '310,315', env.vs.jumps.join());

    // Its own jump still on its way (outside what is loaded): YouTube follows a second one.
    env.vs.seeking = true;
    await env.press(D(1));
    await wait(130);
    t(n('a jump of the first press still on its way: the second still waits its 200 ms'), env.vs.jumps.join() === '310,315', env.vs.jumps.join());
    await wait(20);
    t(n('...and no longer'), env.vs.jumps.join() === '310,315,320', env.vs.jumps.join());
    await wait(1300);
    await env.press(D(1));
    t(n('...nor does a press after the 1.2 s wait for it'), env.vs.jumps.join() === '310,315,320,325', env.vs.jumps.join());
    await wait(1300);

    // One that never lands.
    env.vs.time = 100;
    env.vs.jumps.length = 0;
    await env.press(D(1));
    await wait(4800);
    t(n('a seek that never ends: waited for, 4.8 s on'), env.vs.jumps.length === 0, env.vs.jumps.join());
    await wait(300);
    t(n('...but not past 5 s'), env.vs.jumps.join() === '105', env.vs.jumps.join());
    env.vs.seeking = false;
    env.clearToasts();
    trustedKey(env.win, D(1), env.doc.body);
    t(n('...and the press after it starts anew: at once, counting from zero'),
      env.vs.jumps.join() === '105,110' && /Skipped \+5s/.test(env.toasts()), `${env.vs.jumps.join()} ${env.toasts()}`);
    t(n('no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }

  // While a video opens, or is loaded again, its <video> is empty: YouTube's player says 0 until it has the
  // answer, then where the viewer left it. A jump made before the answer would start the video at the wrong
  // place, so it waits.
  {
    const env = await boot({ shortcut_key_1: 'seek_15_fwd', shortcut_key_2: 'seek_15_back' }, { gap: 60 });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let [state, at, ready, source, id, live] = [1, 0, 4, 'blob:one', VIDEO_ID, false];
    const asked = [];
    Object.assign(player, {
      getVideoData: () => ({ video_id: id, isLive: live }), getPlayerState: () => state, getCurrentTime: () => (state === 1 ? env.vs.time : at),
      seekTo: (to) => { asked.push(to); at = to; }, cueVideoById: (video) => { asked.push(`cue ${video.videoId} ${video.startSeconds}`); at = video.startSeconds; }
    });
    Object.defineProperties(env.video, { readyState: { configurable: true, get: () => ready }, currentSrc: { configurable: true, get: () => source } });
    const messages = () => [...env.doc.querySelectorAll('.foxtended-notification-container .message:not(.message-hidden)')].map((m) => m.textContent).join(' | ');
    const opens = () => {
      [state, at, ready, source] = [3, 0, 0, ''];
      Object.assign(env.vs, { time: 0, duration: NaN });
      asked.length = env.vs.jumps.length = 0;
    };
    const answered = (place, as = -1) => { [state, at, source] = [as, place, 'blob:two']; };
    const plays = (place) => { [state, ready] = [1, 4]; Object.assign(env.vs, { time: place, duration: 600 }); };
    const did = () => `asked ${asked.join()} | video ${env.vs.jumps.join()}`;

    await env.press(D(1));
    t(n('a jump on a playing video: precondition: made on the video'), did() === 'asked  | video 105', did());
    await wait(1300);

    // It loads again before the presses gathered are made: its empty <video> says 0, not its place.
    env.vs.time = 100;
    await env.press(D(2));
    await env.press(D(2));
    opens();
    answered(95);
    await env.press(D(2));
    const said = messages();
    await wait(200);
    t(n('Rewind three times, the video loading again by the third: all three count'), said === 'Skipped -15s · 1:25' && did() === 'asked 85 | video ', `${said} ${did()}`);
    await wait(1300);

    opens();
    await env.press(D(1));
    await wait(100);
    await env.press(D(1));
    t(n('Fast forward twice while a video opens: its message says so, with no place yet'), messages() === 'Skipped +10s', messages());
    await wait(1500);
    t(n('...nothing is asked before the answer is there'), did() === 'asked  | video ', did());
    answered(60);
    await wait(100);
    t(n('...then it starts 10 s after the place the viewer left it at'), did() === 'asked 70 | video ', did());
    await wait(1000);
    plays(70);
    await wait(1000);
    t(n('...once'), did() === 'asked 70 | video ', did());
    await env.press(D(1));
    t(n('...and once it plays a jump is made on the video again'), did() === 'asked 70 | video 75', did());
    await wait(1300);

    opens();
    answered(60);
    await env.press(D(2));
    t(n('Rewind with the answer there: it starts from there at once, and the message says where'), did() === 'asked 55 | video ' && messages() === 'Skipped -5s · 0:55', `${did()} ${messages()}`);
    await env.press(D(2));
    await wait(210);
    t(n('...a second press goes on from there'), did() === 'asked 55,50 | video ' && messages() === 'Skipped -10s · 0:50', `${did()} ${messages()}`);
    await wait(1300);

    // Its length is known to YouTube's player alone.
    player.getDuration = () => 600;
    for (const [name, place, stream, asks, says, length = NaN] of [
      ['12 s before the end: to 5 s before it', 588, false, '593,595', 'Skipped +7s · 9:55'],
      // webOS 26: the length is there before the rest of the metadata.
      ['12 s before the end, its length known to the TV as well', 588, false, '593,595', 'Skipped +7s · 9:55', 600],
      ['from the last seconds: past the end', 596, false, '601,611', 'Skipped +15s · 10:11'],
      ['a live stream: no limit', 588, true, '593,603', 'Skipped +15s']
    ]) {
      opens();
      live = stream;
      env.vs.duration = length;
      answered(place);
      for (let i = 0; i < 3; i++) await env.press(D(1));
      const told = messages();
      await wait(210);
      t(n(`Fast forward three times while a video opens ${name}`), did() === `asked ${asks} | video ` && told === says, `${did()} ${told}`);
      await wait(1300);
    }
    live = false;
    opens();
    answered(588);
    for (const key of [1, 1, 1, 2]) await env.press(D(key));
    await wait(210);
    t(n('...and one press back goes on from the last place'), did() === 'asked 593,590 | video ', did());
    await wait(1300);
    delete player.getDuration;

    opens();
    await env.press(D(1));
    answered(0);
    await wait(8000);
    t(n('a video that starts at 0:00, slow to come: the jump waits for its picture'), did() === 'asked  | video ', did());
    plays(0.2);
    await wait(100);
    t(n('...and is made on it then'), did() === 'asked  | video 5.2', did());
    await wait(1300);

    // The place and the picture come between two looks: YouTube still goes to where the viewer left it.
    opens();
    await env.press(D(1));
    await wait(8000);
    plays(0);
    env.vs.seeking = true;
    await wait(1000);
    const held = did();
    Object.assign(env.vs, { seeking: false, time: 60 });
    await wait(200);
    t(n('...its picture there after 8 s, on its way to where it was left: the jump waits for that too'), held === 'asked  | video ' && did() === 'asked  | video 65', `${held} / ${did()}`);
    await wait(1300);

    opens();
    await env.press(D(1));
    await wait(24800);
    const waiting = did();
    await wait(300);
    plays(0);
    await wait(500);
    t(n('one that does not come for 25 s: no jump any more'), waiting === 'asked  | video ' && did() === waiting, did());
    env.clearToasts();
    await env.press(D(1));
    t(n('...and the next press counts from zero'), did() === 'asked  | video 5' && messages() === 'Skipped +5s · 0:05', `${did()} ${messages()}`);
    await wait(1300);

    opens();
    await env.press(D(1));
    id = 'bbbbbbbbbbb';
    answered(60);
    await wait(500);
    t(n('another video opened meanwhile: that one starts where it was left'), did() === 'asked  | video ', did());
    await wait(1300);

    // Loaded again while paused (Sound only) it is cued: a seek of the player's would start it.
    opens();
    answered(60, 5);
    await env.press(D(1));
    t(n('a video cued at its place: cued 5 s further, not started'), did() === 'asked cue bbbbbbbbbbb 65 | video ', did());
    await wait(1300);

    live = true;
    opens();
    answered(5000);
    await env.press(D(2));
    t(n('Rewind while a live stream opens: 5 s before its place, which the message does not say'), did() === 'asked 4995 | video ' && messages() === 'Skipped -5s', `${did()} ${messages()}`);
    t(n('jumps while a video opens: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }

  // What a jump's message says: the sum of the presses, and where they lead.
  {
    const env = await boot({ shortcut_key_1: 'seek_15_fwd', shortcut_key_2: 'seek_15_back', seekStep: '60' },
      { html: '<yt-focus-container idomkey="controls"></yt-focus-container>' });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let data = { video_id: VIDEO_ID, isLive: false };
    player.getVideoData = () => data;
    const messages = () => [...env.doc.querySelectorAll('.foxtended-notification-container .message')].map((m) => m.textContent).join(' | ');
    // One key, once, with no jump of the last 1.2 s before it.
    const jump = async (key, from) => {
      await wait(1300);
      env.clearToasts();
      if (from !== undefined) env.vs.time = from;
      trustedKey(env.win, key, env.doc.body);
      trustedKey(env.win, key, env.doc.body, 'keyup');
      return messages();
    };
    let said = await jump(D(1), 100.7);
    t(n('a jump: its message says where it leads, in whole seconds as the seek bar'), said === 'Skipped +5s · 1:45', said);
    env.vs.time = 106.2;
    trustedKey(env.win, D(1), env.doc.body);
    t(n('...a second press: the sum, and the place both lead to'), messages() === 'Skipped +10s · 1:51', messages());
    trustedKey(env.win, D(1), env.doc.body, 'keyup');
    said = await jump(39, 550);
    t(n('...kept to 5 s before the end of the video'), said === 'Skipped +45s · 9:55' && env.vs.jumps.slice(-1)[0] === 595, `${said} ${env.vs.jumps.join()}`);
    await jump(D(1), 588);
    env.vs.time = 594;
    trustedKey(env.win, D(1), env.doc.body);
    trustedKey(env.win, D(1), env.doc.body, 'keyup');
    env.vs.time = 595.2; // played on before the jump is made
    await wait(210);
    t(n('...a jump that comes late does not lead back'), env.vs.jumps.slice(-2).join() === '593,595.2', env.vs.jumps.slice(-3).join());
    said = await jump(D(2), 3);
    t(n('...and to its start'), said === 'Skipped -5s · 0:00', said);
    env.vs.duration = 7200.4;
    said = await jump(39, 3599);
    t(n('...with the hours'), said === 'Skipped +60s · 1:00:59', said);

    // Held: the first repeat after 0.45 s, then one every 0.12 s, the video playing on.
    await wait(1300);
    env.vs.time = 100;
    const shown = [];
    trustedKey(env.win, 39, env.doc.body);
    shown.push(messages());
    env.vs.time += 0.45;
    await wait(450);
    for (let i = 0; i < 3; i++) {
      trustedKey(env.win, 39, env.doc.body, 'keydown', { repeat: true });
      shown.push(messages());
      env.vs.time += 0.12;
      await wait(120);
    }
    trustedKey(env.win, 39, env.doc.body, 'keyup');
    t(n('...held: how far it has got, all the while'), shown.slice(-4).join(' | ') ===
      'Skipped +60s · 2:40 | Skipped +120s · 3:40 | Skipped +180s · 4:40 | Skipped +240s · 5:40', shown.slice(-4).join(' | '));

    // The next run, its place another, while the message of the last is still up (3 s).
    await wait(1300);
    env.vs.time = 200;
    trustedKey(env.win, D(1), env.doc.body);
    trustedKey(env.win, D(1), env.doc.body, 'keyup');
    t(n('the next jump while the last one\'s message is still up: takes its place'), messages() === 'Skipped +5s · 3:25', messages());
    await wait(3900);
    t(n('...it goes 3 s later'), messages() === 'Skipped +5s · 3:25', messages());
    await wait(200);
    t(n('...and is gone after its fade'), messages() === '', messages());
    trustedKey(env.win, D(1), env.doc.body);
    trustedKey(env.win, D(1), env.doc.body, 'keyup');
    t(n('...the next jump shows one again'), messages() === 'Skipped +5s · 3:30', messages());

    data = { video_id: VIDEO_ID, isLive: true };
    said = await jump(D(1), 100);
    t(n('a live stream: no place'), said === 'Skipped +5s', said);
    data = {};
    said = await jump(D(1), 100);
    t(n('...a player that does not say what it plays: the place'), said === 'Skipped +5s · 1:45', said);
    env.vs.duration = Infinity;
    said = await jump(D(1), 100);
    t(n('...a video with no end: no place'), said === 'Skipped +5s', said);
    env.vs.duration = NaN;
    said = await jump(D(1), 100);
    t(n('...nor one whose length is not known yet'), said === 'Skipped +5s', said);

    env.vs.duration = 600;
    // The settings do not close in their first half second.
    const notices = async (on) => { setting(env.win, 'disableNotifications').set(!on); await wait(600); env.win.foxtended_showOptionsPanel(false); };
    await notices(false);
    said = await jump(D(1), 100);
    t(n('Notifications off: no message, the jump is made'), said === '' && env.vs.time === 105, `${said} ${env.vs.time}`);
    await notices(true);
    said = await jump(D(1), 100);
    t(n('...on again: the next jump has one'), said === 'Skipped +5s · 1:45', said);
    t(n('no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }

  // ---- A key held down goes faster and faster; a jump forward stops before the end ----
  const [HELD_LEFT, HELD_RIGHT] = [37, 39];
  /**
   * A video of `length` seconds on the watch page, its controls hidden, its place kept within it as a browser does.
   * `env.data` is what the player says of it; it stands still but in play().
   */
  async function bootJumps(cfg = {}, length = 3600) {
    const env = await boot(Object.assign({ seekStep: '10', shortcut_key_1: 'seek_15_fwd', shortcut_key_2: 'seek_15_back', shortcut_key_3: 'none' }, cfg),
      { html: '<yt-focus-container idomkey="controls"></yt-focus-container>' });
    const { vs } = env;
    Object.assign(vs, { duration: length, rate: 1 });
    env.data = { video_id: VIDEO_ID, isLive: false };
    env.doc.getElementById('ytlr-player__player-container-player').getVideoData = () => env.data;
    Object.defineProperties(env.video, {
      currentTime: {
        configurable: true, get: () => vs.time,
        set: (v) => { vs.time = Math.max(0, Math.min(vs.duration || Infinity, v)); vs.jumps.push(Number(vs.time.toFixed(2))); }
      },
      playbackRate: { configurable: true, get: () => vs.rate, set: () => { } },
      readyState: { configurable: true, get: () => 4 }
    });
    const down = (key, repeat) => trustedKey(env.win, key, env.doc.body, 'keydown', repeat ? { repeat: true } : {});
    const up = (key) => trustedKey(env.win, key, env.doc.body, 'keyup');
    // The newest message of a jump, without its first word.
    const said = () => [...env.doc.querySelectorAll('.foxtended-notification-container .message')].map((m) => m.textContent)
      .filter((text) => text.indexOf('Skipped ') === 0).map((text) => text.slice(8)).pop() || '';
    const play = async (ms) => {
      for (let i = 0; i < ms; i += 10) {
        await wait(10);
        vs.time = Math.min(vs.duration, vs.time + 0.01 * vs.rate);
      }
    };
    return Object.assign(env, {
      down, up, said, play,
      tap: (key) => { down(key); up(key); },
      // At `time`, the last run of presses over and its message gone.
      from: async (time) => { await wait(1300); env.clearToasts(); vs.time = time; vs.jumps.length = 0; },
      // Down for `s` seconds: the first repeat after 0.45 s, then one every `gap` ms. What was said at each of the times `at`.
      hold: async (key, s, { gap = 120, at = [], playing = false, quiet = () => false } = {}) => {
        const pass = playing ? play : wait;
        const heard = [];
        down(key);
        await pass(450);
        for (let ms = 450; ms < s * 1000; ms += gap) {
          down(key, !quiet(ms));
          if (at.indexOf(ms) !== -1) heard.push(said());
          await pass(gap);
        }
        return heard.join(' | ');
      }
    });
  }
  const controlsShown = (env, on) => env.doc.querySelector('yt-focus-container').classList.toggle('zylon-focus', on);

  {
    const env = await bootJumps();
    const { vs, said } = env;
    await env.from(100);
    let heard = await env.hold(HELD_RIGHT, 4, { at: [930, 1290, 1410, 2010, 2970, 3930] });
    t(n('Right held, a repeat every 0.12 s: a step each for a second, then twice as fast each second'), heard ===
      '+60s · 2:40 | +90s · 3:10 | +105s · 3:25 | +190s · 4:50 | +420s · 8:40 | +825s · 15:25', heard);
    env.up(HELD_RIGHT);
    await wait(170);
    t(n('...no jump while another repeat can come'), vs.jumps.join() === '110', vs.jumps.join());
    await wait(20);
    t(n('...then one jump, to where the message said'), vs.jumps.join() === '110,925', vs.jumps.join());
    env.tap(HELD_LEFT);
    t(n('...Left right after it: one step back'), said() === '-10s · 15:15', said());
    await wait(210);
    t(n('...200 ms later, as every press'), vs.jumps.join() === '110,925,915', vs.jumps.join());

    await env.from(100);
    heard = await env.hold(HELD_RIGHT, 4, { gap: 200, at: [850, 1050, 2050, 2850] });
    t(n('Right held, a repeat every 0.2 s: as fast'), heard === '+40s · 2:20 | +55s · 2:35 | +185s · 4:45 | +380s · 8:00', heard);
    await wait(110);
    t(n('...and one jump at the end'), vs.jumps.join() === '110,885', vs.jumps.join());

    await env.from(3500);
    heard = await env.hold(HELD_LEFT, 3, { at: [2970] });
    t(n('Left held: as fast back'), heard === '-420s · 51:20', heard);
    env.up(HELD_LEFT);

    await env.from(100);
    for (let i = 0; i < 15; i++) {
      env.tap(HELD_RIGHT);
      await wait(120);
    }
    t(n('control: fifteen quick presses, none held: fifteen steps'), said() === '+150s · 4:10', said());
    await wait(100);
    t(n('...as one jump'), vs.jumps.join() === '110,250', vs.jumps.join());

    await env.from(100);
    await env.hold(HELD_RIGHT, 1.6);
    const before = said();
    await wait(780);
    env.down(HELD_RIGHT, true);
    t(n('a repeat 0.9 s after the last one (a busy TV): no leap'), before === '+120s · 3:40' && said() === '+185s · 4:45', `${before} ${said()}`);
    env.up(HELD_RIGHT);

    // YouTube's controls have the key first, and go while it is down.
    await env.from(100);
    controlsShown(env, true);
    await env.hold(HELD_RIGHT, 2);
    const theirs = vs.jumps.join();
    controlsShown(env, false);
    for (let i = 0; i < 9; i++) {
      env.down(HELD_RIGHT, true);
      await wait(120);
    }
    t(n('held for YouTube\'s controls, which then go: a step each, for a second again'), theirs === '' && said() === '+90s · 3:10', `${theirs} ${said()}`);
    env.up(HELD_RIGHT);

    await env.from(100);
    env.data = { video_id: VIDEO_ID, isLive: true };
    heard = await env.hold(HELD_RIGHT, 3, { at: [2970] });
    t(n('a live stream: a step for each repeat'), heard === '+230s', heard);
    env.up(HELD_RIGHT);
    await env.from(100);
    env.data = { video_id: VIDEO_ID, isLive: false };
    vs.duration = NaN;
    env.down(49);
    await wait(450);
    for (let i = 0; i < 20; i++) {
      env.down(49, true);
      await wait(120);
    }
    t(n('a length not known yet: a step for each repeat'), said() === '+105s', said());
    env.up(49);
    vs.duration = 3600;

    // The next video starts while the key is down.
    await env.from(100);
    await env.hold(HELD_RIGHT, 3);
    env.data = { video_id: 'zyxwvutsrqp', isLive: false };
    vs.time = 0;
    vs.jumps.length = 0;
    for (let i = 0; i < 5; i++) {
      env.down(HELD_RIGHT, true);
      await wait(120);
    }
    t(n('held into the next video: a step each there, for a second'), said() === '+50s · 0:50' && vs.jumps.join() === '10', `${said()} ${vs.jumps.join()}`);
    env.up(HELD_RIGHT);
    t(n('held keys: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }
  {
    const env = await bootJumps({ seekStep: '60' });
    await env.from(100);
    const heard = await env.hold(HELD_RIGHT, 3, { at: [2970] });
    t(n('Right held with steps of 60 s: never less than a step'), heard === '+1380s · 24:40', heard);
    env.win.close();
  }
  for (const [length, at, said, jumps] of [[1200, [2970], '+350s · 7:30', ''], [300, [2490, 2610, 2970], '+190s · 4:50 | +195s · 4:55 | +195s · 4:55', '110,295']]) {
    const env = await bootJumps({}, length);
    await env.from(100);
    const heard = await env.hold(HELD_RIGHT, 3, { at });
    t(n(`Right held in a video of ${length} s: up to an eighth of it a second`), heard === said, heard);
    await wait(190);
    if (jumps) t(n('...and one jump, to 5 s before its end'), env.vs.jumps.join() === jumps, env.vs.jumps.join());
    env.win.close();
  }
  {
    // Fast forward on a number and on a colour, which sends two codes for each press and each repeat.
    const env = await bootJumps({ shortcut_key_red: 'seek_15_fwd' });
    const { said } = env;
    await env.from(100);
    const heard = await env.hold(49, 3, { at: [930, 2970] });
    t(n('Fast forward held on a number: faster and faster'), heard === '+30s · 2:10 | +205s · 5:05', heard);
    env.up(49);
    await env.from(3500);
    const back = await env.hold(50, 3, { at: [2970] });
    t(n('...Rewind too'), back === '-205s · 54:55', back);
    env.up(50);
    await env.from(100);
    const both = (repeat) => [403, 166].forEach((code) => { env.down(code, repeat); });
    both(false);
    await wait(450);
    for (let ms = 450; ms < 3000; ms += 120) {
      both(true);
      await wait(120);
    }
    t(n('...and on Red, each repeat once'), said() === '+205s · 5:05', said());
    [403, 166].forEach(env.up);
    env.win.close();
  }
  {
    // With an action of its own for held, one press is known at the release only.
    const env = await bootJumps({ shortcut_key_red: 'seek_15_fwd', shortcut_hold_red: 'sleep_timer' });
    await env.from(100);
    await env.hold(403, 1.6);
    const during = env.said() + env.vs.jumps.join();
    env.up(403);
    t(n('Fast forward on Red with an action for held, let go after 1.6 s: one step'), during === '' && env.said() === '+5s · 1:45' && env.vs.jumps.join() === '105',
      `${during} ${env.said()} ${env.vs.jumps.join()}`);
    await env.from(100);
    env.tap(403);
    await wait(150);
    await env.hold(403, 0.9);
    env.up(403);
    t(n('...a tap, then one of 0.9 s: two steps'), env.said() === '+10s · 1:50', env.said());
    env.win.close();
  }
  for (const [key, cfg, on] of [[HELD_RIGHT, {}, '+420s · 8:40'], [49, {}, '+205s · 5:05']]) {
    // Chromium 38 leaves evt.repeat off a repeat now and then.
    const env = await bootJumps(cfg);
    await env.from(100);
    const heard = await env.hold(key, 3, { at: [2970], quiet: (ms) => ms === 2010 || ms === 2850 });
    t(n(`${key === HELD_RIGHT ? 'Right' : 'Fast forward'} held, two of its repeats not marked as such: as fast`), heard === on, heard);
    // Let go and pressed again within a second: a new press.
    env.up(key);
    await wait(150);
    env.down(key);
    const step = key === HELD_RIGHT ? 430 : 210;
    t(n('...let go, and down again: one step'), env.said().indexOf(`+${step}s`) === 0, env.said());
    env.win.close();
  }
  {
    // With no message to steer by, a held key goes as evenly as its repeats come.
    const env = await bootJumps({ disableNotifications: true });
    await env.from(100);
    await env.hold(HELD_RIGHT, 3);
    env.up(HELD_RIGHT);
    await wait(200);
    t(n('Right held with the notifications off: a step for each repeat'), env.said() === '' && env.vs.jumps.join() === '110,330', `${env.said()} ${env.vs.jumps.join()}`);
    await env.from(550);
    env.vs.duration = 600;
    await env.hold(HELD_RIGHT, 1.5);
    env.up(HELD_RIGHT);
    await wait(200);
    t(n('...and no further than 5 s before the end'), env.vs.jumps.join() === '560,595', env.vs.jumps.join());
    env.win.close();
  }

  // A jump forward stops 5 s before the end: from there the next press goes past it.
  {
    const env = await bootJumps({ seekStep: '60', enableScrollSeek: true }, 600);
    const { vs, said } = env;
    const jumps = () => vs.jumps.join();
    await env.from(500);
    env.tap(HELD_RIGHT);
    t(n('control: a jump that ends before the last 5 s is a whole one'), said() === '+60s · 9:20' && jumps() === '560', `${said()} ${jumps()}`);
    await env.from(550);
    env.tap(HELD_RIGHT);
    t(n('a jump past the end stops 5 s before it'), said() === '+45s · 9:55' && jumps() === '595', `${said()} ${jumps()}`);
    await wait(300);
    env.tap(HELD_RIGHT);
    await wait(300);
    env.tap(HELD_RIGHT);
    await wait(300);
    t(n('...more quick presses add nothing'), said() === '+45s · 9:55' && jumps() === '595', `${said()} ${jumps()}`);
    await env.from(596.3);
    env.tap(HELD_RIGHT);
    t(n('...the next one after a while goes past the end'), said() === '+60s · 10:00' && jumps() === '600', `${said()} ${jumps()}`);
    for (const [at, to, text] of [[594.5, '600', '+60s · 10:00'], [593, '595', '+2s · 9:55']]) {
      await env.from(at);
      env.tap(HELD_RIGHT);
      t(n(`a jump at ${at} of 600`), said() === text && jumps() === to, `${said()} ${jumps()}`);
    }
    await env.from(550);
    env.tap(HELD_RIGHT);
    await wait(800);
    vs.time = 595.8;
    env.tap(HELD_LEFT);
    await wait(210);
    t(n('Right to the last place, then Left: a whole step back'), said() === '-60s · 8:55' && jumps() === '595,535.8', `${said()} ${jumps()}`);
    // The video plays on while the presses are gathered.
    await env.from(480);
    env.tap(HELD_RIGHT);
    await wait(900);
    vs.time = 540.9;
    env.tap(HELD_RIGHT);
    vs.time = 541.1;
    await wait(210);
    t(n('...no further by what plays meanwhile'), said() === '+114s · 9:55' && jumps() === '540,595', `${said()} ${jumps()}`);
    // A run that starts in the last bit and turns back into the video has an end again.
    await env.from(597);
    env.tap(HELD_LEFT);
    await wait(120);
    env.tap(HELD_RIGHT);
    await wait(120);
    env.tap(HELD_RIGHT);
    await wait(210);
    t(n('Left from the last seconds, then Right twice: back to 5 s before the end, not past it'), said() === '+58s · 9:55' && jumps() === '537,595', `${said()} ${jumps()}`);
    await env.from(599.5);
    env.tap(50);
    await wait(120);
    env.tap(50);
    await wait(120);
    env.tap(HELD_RIGHT);
    await wait(210);
    t(n('...Rewind twice to before it, then Right: to it'), said() === '+6s · 9:55' && jumps() === '594.5,595', `${said()} ${jumps()}`);
    await env.from(598);
    env.tap(50);
    t(n('Rewind in the last seconds: a whole step'), said() === '-5s · 9:53' && jumps() === '593', `${said()} ${jumps()}`);
    for (const [rate, to] of [[2, '590'], [0.5, '595']]) {
      vs.rate = rate;
      await env.from(550);
      env.tap(HELD_RIGHT);
      t(n(`at ${rate}x: 5 s on the clock, and never less of the video`), jumps() === to, jumps());
    }
    // The last place at 2x is 10 s before the end: a step back from behind it and one forward again.
    vs.rate = 2;
    await env.from(599);
    env.tap(50);
    await wait(120);
    env.tap(49);
    await wait(210);
    t(n('...Rewind and Fast forward behind the last place: neither is lost'), said() === '+5s · 9:59' && jumps() === '594,599', `${said()} ${jumps()}`);
    vs.rate = 1;
    const bar = env.doc.createElement('ytlr-progress-bar');
    bar.className = 'zylon-focus';
    env.doc.querySelector('ytlr-app').appendChild(bar);
    await env.from(550);
    for (let i = 0; i < 7; i++) {
      const evt = new env.win.Event('wheel', { bubbles: true, cancelable: true });
      evt.deltaY = -100;
      bar.dispatchEvent(evt);
    }
    await wait(210);
    t(n('the wheel, seven notches: to the last place'), said() === '+45s · 9:55' && jumps() === '560,595', `${said()} ${jumps()}`);
    bar.remove();
    vs.duration = 20;
    await env.from(3);
    env.tap(HELD_RIGHT);
    t(n('a video of 20 s'), jumps() === '15', jumps());
    vs.duration = 5.5;
    await env.from(1);
    env.tap(HELD_RIGHT);
    t(n('...one of 5.5 s has no last place'), jumps() === '5.5', jumps());
    vs.duration = 600;
    for (const [label, data] of [['a live stream', { video_id: VIDEO_ID, isLive: true }], ['a player that does not say whether it is live', { video_id: VIDEO_ID }]]) {
      env.data = data;
      await env.from(550);
      env.tap(HELD_RIGHT);
      t(n(`${label}: no last place`), jumps() === '600', jumps());
    }
    // After a jump in a video that has a last place: one without starts with none.
    const nextIs = async (data, length, at) => {
      env.data = { video_id: VIDEO_ID, isLive: false };
      vs.duration = 600;
      await env.from(300);
      env.tap(HELD_RIGHT);
      const first = jumps();
      env.data = data;
      vs.duration = length;
      await env.from(at);
      return first;
    };
    for (const [label, data] of [['a live stream', { video_id: 'zyxwvutsrqp', isLive: true }], ['a player that does not say whether it is live', { video_id: 'zyxwvutsrqp' }]]) {
      const first = await nextIs(data, 4000, 3000);
      env.tap(HELD_RIGHT);
      t(n(`a video, then ${label}: a jump forward goes forward`), first === '360' && jumps() === '3060', `${first} ${jumps()}`);
    }
    const first = await nextIs({ video_id: 'zyxwvutsrqp', isLive: false }, NaN, 3000);
    env.tap(49);
    vs.duration = 4000;
    await wait(120);
    env.tap(49);
    await wait(210);
    t(n('...then one whose length comes after the first press: forward too'), first === '360' && said() === '+10s · 50:10' && jumps() === '3005,3010', `${first} ${said()} ${jumps()}`);
    vs.duration = 600;
    // Another video within the 1.2 s: its own end.
    env.data = { video_id: VIDEO_ID, isLive: false };
    await env.from(550);
    env.tap(HELD_RIGHT);
    await wait(300);
    env.data = { video_id: 'zyxwvutsrqp', isLive: false };
    Object.assign(vs, { time: 0, duration: 50 });
    env.tap(HELD_RIGHT);
    t(n('the next video, right after such a jump: its own last place'), said() === '+45s · 0:45' && jumps() === '595,45', `${said()} ${jumps()}`);
    t(n('jumps at the end: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }

  // Held into either end, then a press the other way at once: it counts from where the video can go. The video plays.
  for (const [label, key, back, from, length, s, to] of [
    ['Right held 6 s to the last place, then Left', HELD_RIGHT, HELD_LEFT, 480, 600, 6, 585],
    ['Right held 14 s, then Left', HELD_RIGHT, HELD_LEFT, 480, 600, 14, 585],
    ['Fast forward held 9 s, then Rewind', 49, 50, 480, 600, 9, 590],
    // It plays on for 0.14 s between the last repeat and that press.
    ['Left held 6 s to 0:00, then Right', HELD_LEFT, HELD_RIGHT, 100, 3600, 6, 10.14]
  ]) {
    const env = await bootJumps({}, length);
    await env.from(from);
    await env.hold(key, s, { playing: true });
    const there = env.said();
    env.up(key);
    await env.play(20);
    env.tap(back);
    const turned = env.said();
    await wait(210);
    const place = `${Math.floor(to / 60)}:${String(Math.floor(to % 60)).padStart(2, '0')}`;
    t(n(`${label}: a whole step from there`), there.split(' · ')[1] === (from === 100 ? '0:00' : '9:55') &&
      turned.split(' · ')[1] === place && env.vs.jumps.slice(-1)[0] === to, `${there} ${turned} ${env.vs.jumps.join()}`);
    env.win.close();
  }
  {
    // The sum says how far the video went, not for how long the key was held at the start.
    const env = await bootJumps();
    await env.from(100);
    const heard = await env.hold(HELD_LEFT, 6, { at: [5850] });
    t(n('Left held at the start: the sum stops there too'), heard === '-100s · 0:00', heard);
    env.up(HELD_LEFT);
    await env.from(3);
    env.tap(HELD_LEFT);
    t(n('...one press there says its step'), env.said() === '-10s · 0:00' && env.vs.jumps.join() === '0', `${env.said()} ${env.vs.jumps.join()}`);
    await wait(120);
    env.tap(HELD_LEFT);
    await wait(120);
    env.tap(HELD_RIGHT);
    await wait(210);
    t(n('...and Right after a second one: a whole step from 0:00'), env.said() === '+10s · 0:10' && env.vs.jumps.join() === '0,10', `${env.said()} ${env.vs.jumps.join()}`);
    env.win.close();
  }

  // The first press has jumped when the context changes; the second still waits.
  for (const change of ['route', 'video', 'element']) {
    const env = await boot({ shortcut_key_1: 'seek_15_fwd' }, { gap: 60 });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let id = VIDEO_ID;
    player.getVideoData = () => ({ video_id: id });
    // The seek and its 1.2 s reset are held: the context changes meanwhile.
    const seekTimer = holdTimeouts(env, 200);
    holdTimeouts(env, 1200);
    await env.press(D(1));
    await env.press(D(1));
    t(n(`pending burst seek, before the ${change} changes: the second press waits`), env.vs.jumps.join() === '105' && seekTimer.count() === 1, `${env.vs.jumps.join()} ${seekTimer.count()}`);
    if (change === 'route') env.win.location.hash = '#/watch?v=newvideo123';
    else if (change === 'video') id = 'newvideo123';
    else env.video.remove();
    await wait(30);
    seekTimer.run();
    t(n(`pending burst seek, changed ${change}: old position untouched`), env.vs.jumps.join() === '105', env.vs.jumps.join());
    if (change !== 'element') {
      await wait(60); // the same key again: past the 50 ms duplicate-press window
      env.vs.time = 100;
      await env.press(D(1));
      t(n(`pending burst seek, changed ${change}: next press has no old offset, and jumps at once`), env.vs.jumps.join() === '105,105', env.vs.jumps.join());
    }
    env.win.close();
  }

  {
    // The second press (+5) still waits when the video changes; the third is a
    // rewind, so the writes show which were applied.
    const env = await boot({ shortcut_key_1: 'seek_15_fwd', shortcut_key_2: 'seek_15_back' }, { gap: 60 });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let id = VIDEO_ID;
    player.getVideoData = () => ({ video_id: id });
    const seekTimer = holdTimeouts(env, 200);
    holdTimeouts(env, 1200);
    await env.press(D(1));
    await env.press(D(1));
    await wait(300);
    t(n('new video before queued seek: the second seek (+5) is queued and held past its 200 ms'),
      /Skipped \+10s/.test(env.toasts()) && env.vs.jumps.join() === '105', `${env.toasts()} ${env.vs.jumps.join()}`);
    id = 'newvideo123';
    env.vs.time = 100;
    await wait(510); // past the shortcut debounce
    await env.press(D(2));
    seekTimer.run();
    t(n('...only the new press is applied: one more write, to 95'), env.vs.jumps.join() === '105,95', env.vs.jumps.join());
    env.win.close();
  }
  {
    // Held until the route is back on A: only hashchange can cancel the seek.
    const env = await boot({ shortcut_key_1: 'seek_15_fwd' }, { gap: 60 });
    const seekTimer = holdTimeouts(env, 200);
    holdTimeouts(env, 1200);
    await env.press(D(1));
    await env.press(D(1));
    await wait(300);
    t(n('A to B to A: the second seek (+5) is queued and held past its 200 ms'),
      /Skipped \+10s/.test(env.toasts()) && env.vs.time === 105, `${env.toasts()} ${env.vs.time}`);
    env.win.location.hash = '#/watch?v=newvideo123';
    await wait(10);
    env.win.location.hash = '#/watch?v=' + VIDEO_ID;
    await wait(30);
    seekTimer.run();
    t(n('...A to B to A navigation cancels the old queued seek'), env.vs.time === 105, String(env.vs.time));
    env.win.close();
  }

  {
    // The video id is unreadable when the seek lands: no change, it is applied.
    const env = await boot({ shortcut_key_1: 'seek_15_fwd' }, { gap: 60 });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let unreadable = false;
    player.getVideoData = () => { if (unreadable) throw new Error('not ready'); return { video_id: VIDEO_ID }; };
    const seekTimer = holdTimeouts(env, 200);
    holdTimeouts(env, 1200);
    await env.press(D(1));
    await env.press(D(1));
    unreadable = true;
    seekTimer.run();
    t(n('video id unreadable when the seek lands: the seek is applied'), env.vs.jumps.join() === '105,110', env.vs.jumps.join());
    env.win.close();
  }
  {
    // No id at the first press, A at the second, B as the seek lands: a change.
    const env = await boot({ shortcut_key_1: 'seek_15_fwd' }, { gap: 10 });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let id = '';
    player.getVideoData = () => { if (!id) throw new Error('not ready'); return { video_id: id }; };
    const seekTimer = holdTimeouts(env, 200);
    holdTimeouts(env, 1200);
    await env.press(D(1));
    id = VIDEO_ID;
    await wait(510); // past the shortcut debounce
    await env.press(D(1));
    id = 'newvideo123';
    seekTimer.run();
    t(n('id unreadable, then A, then B before the seek lands: not applied'), env.vs.jumps.join() === '105', env.vs.jumps.join());
    env.win.close();
  }

  // ---- Two quick presses are two, one press that sends two codes is one ----
  // A busy page reads two taps a few ms apart; one press of Red is 403 and 166.
  for (const [action, key] of [['seek_15_fwd', 'red'], ['sleep_timer', 'red'], ['sleep_timer', '5']]) {
    const env = await boot({ [`shortcut_key_${key}`]: action });
    const [A, B] = key === 'red' ? [403, 166] : [D(5), D(5)];
    // The steps of the sleep timer count its presses, the seek is 5 s each.
    const steps = ['15 min', '30 min', '60 min', '90 min', '120 min', 'end of this video', 'off'];
    let step = -1;
    const down = (keyCode, init) => () => trustedKey(env.win, keyCode, env.doc.body, 'keydown', init);
    const up = (keyCode) => () => trustedKey(env.win, keyCode, env.doc.body, 'keyup');
    const tap = [down(A), up(A)];
    const both = [down(A), down(B), up(A), up(B)];
    const each = [down(A), up(A), down(B), up(B)];
    const cases = [
      ['one tap', [tap], 1],
      ['two taps read 2 ms apart', [tap, 2, tap], 2],
      ['two taps read 56 ms apart', [tap, 56, tap], 2],
      ['three taps read together', [tap, tap, tap], 3],
      ['a second keydown with no keyup before it', [[down(A)], 2, tap], 1]
    ];
    if (key === 'red') {
      cases.push(['one press, both codes down, then up', [both], 1],
        ['one press, each code down and up', [each], 1],
        ['one press, its second code 40 ms later', [tap, 40, [down(B), up(B)]], 1],
        ['two presses of two codes each', [both, 2, both, 60, each, 2, each], 4]);
    }
    if (action === 'sleep_timer') cases.push(['held', [[down(A)], 100, [down(A, { repeat: true })], 100, [down(A, { repeat: true }), up(A)]], 1]);
    else cases.push(['held', [[down(A), down(B)], 100, [down(A, { repeat: true }), down(B, { repeat: true })], 100, [down(A, { repeat: true }), up(A), up(B)]], 3]);
    for (const [label, parts, want] of cases) {
      await wait(1500); // past the seek's running total
      env.clearToasts();
      env.vs.time = 100;
      for (const part of parts) {
        if (typeof part === 'number') await wait(part);
        else for (const send of part) send();
      }
      await wait(350);
      let times = (env.vs.time - 100) / 5;
      if (action === 'sleep_timer') {
        const now = steps.indexOf(env.toasts().split('Sleep timer').pop().replace(/^: | /, ''));
        times = (now - step + steps.length) % steps.length;
        step = now;
      }
      t(n(`${action} on ${key}, ${label}: ${want === 1 ? 'once' : want + ' times'}`), times === want, `${times} ${env.toasts()}`);
    }
    t(n(`${action} on ${key}: no page errors`), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }
  {
    // Chapters are steps too, both ways: 0:00, 2:30, 5:00, 7:30 of ten minutes.
    const bar = '<ytlr-multi-markers-player-bar-renderer><div idomkey="progress-bar">' +
      [0, 1, 2, 3].map((i) => `<div idomkey="chapter-${i}" style="width: 25%"></div>`).join('') +
      '<div idomkey="playhead"></div></div></ytlr-multi-markers-player-bar-renderer>';
    const env = await boot({ shortcut_key_0: 'chapter_skip_prev', shortcut_key_1: 'seek_15_back' }, { html: bar });
    for (const [label, digitKey, from, to] of [['next chapter', 5, 10, 300], ['previous chapter', 0, 460, 300], ['seek back', 1, 100, 90]]) {
      env.vs.time = from;
      for (const type of ['keydown', 'keyup', 'keydown', 'keyup']) trustedKey(env.win, D(digitKey), env.doc.body, type);
      await wait(1500);
      t(n(`${label}, two taps read together: two steps`), env.vs.time === to, String(env.vs.time));
    }
    env.win.close();
  }
  {
    // A switch pressed twice before the page reads the keys was meant once: on,
    // not on and off again. A later press counts.
    const env = await boot();
    const colour = (first, second) => {
      for (const [keyCode, type] of [[first, 'keydown'], [second, 'keydown'], [first, 'keyup'], [second, 'keyup']]) {
        trustedKey(env.win, keyCode, env.doc.body, type);
      }
    };
    const root = env.doc.documentElement;
    const paused = () => env.vs.paused;
    // The settings are made at their first opening, which holds off a close for half a second.
    env.win.foxtended_showOptionsPanel(true);
    await wait(600);
    env.win.foxtended_showOptionsPanel(false);
    env.vs.paused = true;
    for (const [label, codes, isOn] of [['Black screen on Red', [403, 166], () => root.classList.contains('foxtended-oled-blackout')],
      ['the settings on Green', [404, 172], () => root.classList.contains('foxtended-settings-open')],
      ['Play or pause of a paused video', [405, 170], () => !paused()]]) {
      await wait(1500);
      const before = isOn();
      colour(codes[0], codes[1]);
      colour(codes[0], codes[1]);
      const after = isOn();
      await wait(150);
      colour(codes[0], codes[1]);
      t(n(`${label}, pressed twice on a busy TV: on`), !before && after, `${before} ${after}`);
      t(n(`${label}: ...the next press turns it off`), !isOn(), String(isOn()));
    }
    // The TV sets its clock an hour back between two presses of Red.
    await wait(1500);
    colour(403, 166);
    const black = root.classList.contains('foxtended-oled-blackout');
    const clock = env.win.Date.now;
    env.win.Date.now = () => clock() - 3600000;
    await wait(1500);
    colour(403, 166);
    t(n('the clock set back after a press: the next press of the key still counts'), black && !root.classList.contains('foxtended-oled-blackout'), String(black));
    t(n('switches pressed twice: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }
  {
    // A pause keeps its longer window: its own Back and the controls come after it.
    const env = await boot({}, { gap: 20 });
    await env.press(KEY.YELLOW);
    await wait(300);
    await env.press(KEY.YELLOW);
    t(n('play/pause pressed again within 0.65 s of a pause: still paused'), env.vs.pauses === 1 && env.vs.plays === 0 && env.vs.paused,
      `pauses ${env.vs.pauses} plays ${env.vs.plays}`);
    await wait(400);
    await env.press(KEY.YELLOW);
    t(n('...after it: plays'), env.vs.pauses === 1 && env.vs.plays === 1 && !env.vs.paused, `pauses ${env.vs.pauses} plays ${env.vs.plays}`);
    env.win.close();
  }

  // ---- The key that closes the settings panel ----
  {
    const env = await boot({}, { page: 'WEB_PAGE_TYPE_BROWSE' });
    const reached = [];
    // On window, in the capture phase, as YouTube's own key handler listens.
    env.win.addEventListener('keydown', (e) => { if (!e.__foxtendedSynthetic && e.keyCode === KEY.BACK) reached.push(e.repeat); }, true);
    await env.press(KEY.GREEN);
    await wait(500); // the panel ignores toggles in its first half second
    await env.press(KEY.BACK, {}, 'keydown');
    const panel = env.doc.querySelector('.foxtended-ui-container');
    t(n('Back closes the settings panel'), !!panel && panel.style.display === 'none');
    reached.length = 0;
    const repeat = await env.press(KEY.BACK, { repeat: true }, 'keydown');
    t(n('...Back still held: its repeats are swallowed, YouTube does not go back'), repeat === true && reached.length === 0,
      JSON.stringify(reached));
    await env.press(KEY.BACK, {}, 'keyup');
    await env.press(KEY.BACK);
    t(n('...released: the next Back reaches YouTube again'), reached.length === 1, JSON.stringify(reached));
  }

  // ---- Keys the shortcuts leave alone ----
  {
    const env = await boot({ shortcut_key_3: 'none' }, { html: '<input type="text" id="box">' });
    const html = env.doc.documentElement;
    env.doc.getElementById('box').focus();
    const typed = await env.press(D(K.audio));
    t(n('a number typed into a text box stays a number'), typed === false && !html.classList.contains('foxtended-audio-only'));
    env.doc.getElementById('box').blur();
    const held = await env.press(D(K.audio), { repeat: true });
    t(n('a held bound key\'s repeat is taken but runs nothing'), held === true && !html.classList.contains('foxtended-audio-only'));
    const unbound = await env.press(D(3));
    t(n('a number key bound to nothing goes on to YouTube'), unbound === false);
  }
  {
    // On the search page a number is typed, even one bound to an action that
    // runs on every page (the sleep timer).
    const env = await boot({}, { page: 'WEB_PAGE_TYPE_SEARCH' });
    const sleeping = () => env.long.filter((h) => h.kind === 'timeout' && h.ms === 15 * 60000).length;
    // Where YouTube's own key listeners are: what reaches the document, bubbling.
    const reached = [];
    env.doc.addEventListener('keydown', (e) => { reached.push(e.keyCode); });
    const typed = await env.press(D(K.sleep));
    t(n('search page: a number bound to the sleep timer goes on to YouTube'),
      typed === false && sleeping() === 0 && env.toasts() === '' && reached.join() === String(D(K.sleep)),
      `taken=${typed} timers=${sleeping()} reached=${reached.join()} ${env.toasts()}`);
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await wait(0); // the page observer (a microtask) sees the class
    const taken = await env.press(D(K.sleep));
    t(n('...the same key on the home screen sets the sleep timer'),
      taken === true && sleeping() === 1 && /Sleep timer: 15 min/.test(env.toasts()), `taken=${taken} timers=${sleeping()} ${env.toasts()}`);
  }
  {
    // ...but with the focus on the search results a number with an action does it. Beside them it types.
    const html = '<ytlr-search-text-box tabindex="-1"></ytlr-search-text-box><ytlr-search-keyboard><yt-keyboard-key tabindex="-1"></yt-keyboard-key></ytlr-search-keyboard>' +
      '<ytlr-search-suggestions-chip tabindex="-1"></ytlr-search-suggestions-chip>' +
      '<ytlr-search-results><yt-lockup-view-model tabindex="-1"></yt-lockup-view-model></ytlr-search-results>';
    const env = await boot({ shortcut_key_3: 'none', shortcut_key_5: 'chapter_skip', shortcut_key_1: 'config_menu' }, { page: 'WEB_PAGE_TYPE_SEARCH', html });
    const sleeping = () => env.long.filter((h) => h.kind === 'timeout').map((h) => h.ms / 60000).join();
    const reached = [];
    env.win.addEventListener('keydown', (e) => { reached.push(e.keyCode); }, true);
    const went = async (number, name) => {
      reached.length = 0;
      env.doc.querySelector(name).focus();
      const taken = await env.press(D(number));
      return `${taken ? 'taken' : 'typed'} ${reached.join()}|${env.toasts()}`;
    };
    const RESULT = 'yt-lockup-view-model';
    const beside = [];
    for (const name of ['ytlr-search-text-box', 'yt-keyboard-key', 'ytlr-search-suggestions-chip']) beside.push(await went(K.sleep, name));
    t(n('search page: on the bar, its keyboard and the suggestions a number with an action types'),
      beside.join() === [1, 2, 3].map(() => `typed ${D(K.sleep)}|`).join() && sleeping() === '', `${beside.join()} timers ${sleeping()}`);
    const none = await went(3, RESULT);
    t(n('...on the results one without an action types too'), none === `typed ${D(3)}|`, none);
    const video = await went(5, RESULT);
    t(n('...and one whose action needs a video'), video === `typed ${D(5)}|`, video);
    const done = await went(K.sleep, RESULT);
    t(n('...one with an action does it, and YouTube does not see it'), /^taken \|.*Sleep timer: 15 min/.test(done) && sleeping() === '15', `${done} timers ${sleeping()}`);
    await wait(500);
    env.clearToasts();
    trustedKey(env.win, D(K.sleep), env.doc.activeElement, 'keydown');
    for (let i = 0; i < 4; i++) { await wait(130); trustedKey(env.win, D(K.sleep), env.doc.activeElement, 'keydown', { repeat: true }); }
    trustedKey(env.win, D(K.sleep), env.doc.activeElement, 'keyup');
    t(n('...held, once'), /Sleep timer: 30 min/.test(env.toasts()) && sleeping() === '30' && reached.length === 0, `${env.toasts()} timers ${sleeping()} reached ${reached.join()}`);
    // A keyboard's text, typed with the focus still there: its digits belong to it, up to an arrow or a pause.
    const typed = [];
    for (const [key, digits, gap] of [[77, 2, 2000], [38, 1, 0], [32, 1, 3000]]) {
      reached.length = 0;
      await env.press(key);
      for (let i = 0; i < digits; i++) { await wait(gap); await env.press(D(K.sleep)); typed.push(reached.join() + (/Sleep timer/.test(env.toasts()) ? ' timer' : '')); }
    }
    t(n('...but in text typed there on a keyboard it is a digit, until an arrow or 3 s'),
      typed.join('|') === `77,${D(K.sleep)}|77,${D(K.sleep)},${D(K.sleep)}|38 timer|32 timer`, typed.join('|'));
    // "m-", "mé", a letter taken back, one in capitals: the text goes on.
    const inText = [];
    for (const key of [189, 222, 8, 16]) {
      env.doc.querySelector(RESULT).focus();
      await env.press(38);
      await env.press(77);
      await env.press(key);
      reached.length = 0;
      await env.press(D(K.sleep));
      inText.push(`${key}: ${reached.join()}${/Sleep timer/.test(env.toasts()) ? ' timer' : ''}`);
    }
    t(n('...also after a sign, an accented letter, Backspace or Shift in it'), inText.join('|') === [189, 222, 8, 16].map((key) => `${key}: ${D(K.sleep)}`).join('|'), inText.join('|'));
    await env.press(38);
    await went(1, RESULT);
    const open = env.doc.querySelector('.foxtended-ui-container');
    t(n('...one set to open the settings opens them'), !!open && open.style.display !== 'none');
    await wait(600);
    const closed = await env.press(D(1));
    t(n('...and closes them again'), closed && !!open && open.style.display === 'none', open && open.style.display);
    t(n('numbers on the search page: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // Yellow bound to nothing goes from the search results back to the search
    // bar, as Back does; YouTube's own Yellow opens its voice search.
    const html = '<ytlr-search-bar tabindex="-1"></ytlr-search-bar>' +
      '<ytlr-search-results><ytlr-tile-renderer tabindex="-1"></ytlr-tile-renderer></ytlr-search-results>';
    const open = async (cfg, page) => {
      const env = await boot(cfg, { page, html });
      const at = (name) => env.doc.querySelector(name);
      // YouTube's part: Back goes to the bar, Yellow opens its voice search.
      env.voice = 0;
      env.win.addEventListener('keydown', (e) => {
        if (e.keyCode === KEY.BACK) at('ytlr-search-bar').focus();
        else if (e.keyCode === KEY.YELLOW || e.keyCode === 170) env.voice++;
      }, true);
      env.focus = (name) => at(name).focus();
      env.onBar = () => env.doc.activeElement === at('ytlr-search-bar');
      env.down = (keyCode, repeat = false) => trustedKey(env.win, keyCode, env.doc.activeElement, 'keydown', { repeat }).defaultPrevented;
      env.up = (keyCode) => trustedKey(env.win, keyCode, env.doc.activeElement, 'keyup');
      return env;
    };
    const env = await open({ shortcut_key_yellow: 'none' }, 'WEB_PAGE_TYPE_SEARCH');
    env.focus('ytlr-tile-renderer');
    // Some TVs send two codes for one press; both repeat while it is held.
    const taken = [env.down(KEY.YELLOW), env.down(170)];
    t(n('Yellow on the search results goes back to the search bar'), env.onBar() && env.backs() === 1 && taken.join() === 'true,true',
      `on the bar ${env.onBar()}, backs ${env.backs()}, taken ${taken}`);
    await wait(700);
    taken.push(env.down(KEY.YELLOW, true), env.down(170, true));
    env.up(KEY.YELLOW);
    env.up(170);
    t(n('...once, also when held, and opens no voice search'), env.backs() === 1 && env.voice === 0 && taken.join() === 'true,true,true,true',
      `backs ${env.backs()}, voice ${env.voice}, taken ${taken}`);
    await wait(700);
    t(n('...on the search bar Yellow is YouTube\'s'), env.down(KEY.YELLOW) === false && env.voice === 1 && env.backs() === 1, `voice ${env.voice}, backs ${env.backs()}`);
    env.up(KEY.YELLOW);
    await wait(700);
    env.focus('ytlr-tile-renderer');
    env.down(KEY.YELLOW);
    t(n('...and back on the results it works again'), env.onBar() && env.backs() === 2 && env.voice === 1, `backs ${env.backs()}, voice ${env.voice}`);

    const home = await open({ shortcut_key_yellow: 'none' }, 'WEB_PAGE_TYPE_BROWSE');
    home.focus('ytlr-tile-renderer');
    t(n('Yellow on another page is YouTube\'s'), home.down(KEY.YELLOW) === false && home.voice === 1 && home.backs() === 0, `voice ${home.voice}, backs ${home.backs()}`);

    const bound = await open({ shortcut_key_yellow: 'sleep_timer' }, 'WEB_PAGE_TYPE_SEARCH');
    bound.focus('ytlr-tile-renderer');
    t(n('Yellow bound to an action does that on the search results'), bound.down(KEY.YELLOW) === true && /Sleep timer: 15 min/.test(bound.toasts()) &&
      bound.backs() === 0 && bound.voice === 0, `${bound.toasts()} backs ${bound.backs()}`);

    // Its second action set, one press is told only as the key is let go.
    const both = await open({ shortcut_key_yellow: 'none', shortcut_hold_yellow: 'sleep_timer' }, 'WEB_PAGE_TYPE_SEARCH');
    both.focus('ytlr-tile-renderer');
    both.down(KEY.YELLOW);
    await wait(100);
    t(n('Yellow with a second action, on the search results: it waits for the release'), both.backs() === 0 && both.voice === 0, `backs ${both.backs()}, voice ${both.voice}`);
    both.up(KEY.YELLOW);
    t(n('...and one press goes back to the search bar as well'), both.onBar() && both.backs() === 1 && both.voice === 0, `backs ${both.backs()}, voice ${both.voice}`);
  }

  // ---- A colour key held for 2 s: a second action ----
  {
    const RED2 = 166, YELLOW2 = 170;
    const hold = async (cfg, page) => {
      const env = await boot(Object.assign({ shortcut_key_red: 'video_zoom', shortcut_hold_red: 'sleep_timer' }, cfg), { page });
      // What ran, in order, by what it says: Zoom for one press, the sleep timer when held.
      const ran = [];
      const seen = [];
      const look = () => {
        for (const m of env.doc.querySelectorAll('.foxtended-notification-container .message')) {
          if (seen.indexOf(m) !== -1 || /open the settings/.test(m.textContent)) continue;
          seen.push(m);
          ran.push(/Sleep timer/.test(m.textContent) ? 'sleep' : /Zoom/.test(m.textContent) ? 'zoom' : m.textContent);
        }
        env.clearToasts();
        return ran.join();
      };
      // What reaches YouTube, whose listener comes after the app's.
      const youtube = [];
      for (const type of ['keydown', 'keyup']) env.win.addEventListener(type, (e) => youtube.push(`${type} ${e.keyCode}`), true);
      // `at`: when the remote sent it. The timeStamp tells it, counted from the page's start;
      // Chromium 38's is the date the page read it.
      const start = Date.now();
      const send = (type, repeat, codes, at = Date.now()) => {
        const timeStamp = modern ? at - start : Date.now();
        for (const c of codes) trustedKey(env.win, c, env.doc.activeElement || env.doc.body, type, { repeat, props: { timeStamp } });
      };
      return Object.assign(env, { look, youtube, send, down: (...codes) => send('keydown', false, codes), again: (...codes) => send('keydown', true, codes), up: (...codes) => send('keyup', false, codes) });
    };

    let env = await hold();
    env.down(KEY.RED, RED2);
    t(n('a colour key with a second action waits for the release'), env.look() === '', env.look());
    await wait(100);
    env.up(KEY.RED, RED2);
    t(n('...let go soon: what one press does, once'), env.look() === 'zoom', env.look());
    await wait(700);
    env.down(KEY.RED, RED2);
    for (let i = 0; i < 4; i++) { await wait(495); env.again(KEY.RED, RED2); }
    t(n('...held: nothing for 2 s, whatever repeats come'), env.look() === 'zoom', env.look());
    await wait(30);
    t(n('...then its second action, while it is still down'), env.look() === 'zoom,sleep', env.look());
    env.again(KEY.RED, RED2);
    await wait(120);
    env.again(KEY.RED, RED2);
    env.up(KEY.RED, RED2);
    await wait(700);
    t(n('...once: its repeats and its release do nothing more'), env.look() === 'zoom,sleep', env.look());
    t(n('...and YouTube sees nothing of the key'), env.youtube.filter((k) => k.startsWith('keydown')).length === 0, env.youtube.join());
    // Two quick taps are two presses.
    for (let i = 0; i < 2; i++) { env.down(KEY.RED); await wait(30); env.up(KEY.RED); await wait(100); }
    t(n('...two quick taps count as two'), env.look() === 'zoom,sleep,zoom,zoom', env.look());
    await wait(700);
    // A TV that sends the second code as a press of its own.
    for (const c of [KEY.RED, RED2]) { env.down(c); env.up(c); }
    t(n('...the second code as a press of its own counts once'), env.look() === 'zoom,sleep,zoom,zoom,zoom', env.look());
    t(n('held keys: no page errors'), env.errors.length === 0, env.errors.join(' | '));

    // Read together by a busy page: a step counts both, a switch is meant once.
    for (const [key, ran] of [['sleep_timer', 'sleep,sleep'], ['video_zoom', 'zoom']]) {
      env = await hold({ shortcut_key_red: key, shortcut_hold_red: 'jump_to_live' });
      for (let i = 0; i < 2; i++) { env.down(KEY.RED, RED2); env.up(KEY.RED, RED2); }
      t(n(`${key} on a key with a second action, two taps read together: ${ran}`), env.look() === ran, env.look());
    }

    // A slow press is still one press.
    env = await hold();
    env.down(KEY.RED);
    await wait(1900);
    env.up(KEY.RED);
    await wait(700);
    t(n('let go after 1.9 s: one press'), env.look() === 'zoom', env.look());

    // A busy page reads the keys at once, before its own timer: their timeStamp
    // tells how long the key was down. Chromium 38's does not: one press.
    for (const [ms, ran] of [[1900, 'zoom'], [2050, modern ? 'sleep' : 'zoom']]) {
      env = await hold();
      const at = Date.now();
      env.send('keydown', false, [KEY.RED], at);
      env.send('keydown', true, [KEY.RED], at + 450);
      env.send('keyup', false, [KEY.RED], at + ms);
      await wait(3000);
      t(n(`the page busy, the key down for ${ms} ms: ${ran}, once`), env.look() === ran, env.look());
    }
    // Or its timer, late, before the release that waits to be read.
    env = await hold();
    {
      const at = Date.now(), clock = env.win.Date.now;
      env.down(KEY.RED);
      await wait(1990);
      env.win.Date.now = () => clock() + 1000;
      await wait(20);
      env.send('keyup', false, [KEY.RED], at + 150);
      env.win.Date.now = clock;
      await wait(700);
      t(n('the page busy as the time is up: a short press is still one press'), env.look() === 'zoom', env.look());
      env.down(KEY.RED);
      await wait(1990);
      env.win.Date.now = () => clock() + 1000;
      await wait(20);
      env.win.Date.now = clock;
      await wait(150);
      t(n('...and a key still down has its second action'), env.look() === 'zoom,sleep', env.look());
      env.up(KEY.RED);
    }

    // Busy all along, every timer comes late: one wait for a release is enough.
    env = await hold();
    {
      const from = Date.now(), clock = env.win.Date.now;
      env.win.Date.now = () => from + (clock() - from) * 2.5;
      env.down(KEY.RED);
      await wait(2050);
      t(n('the page busy all along: at 2 s a release may still wait to be read'), env.look() === '', env.look());
      await wait(100);
      t(n('...0.1 s on the key counts as held'), env.look() === 'sleep', env.look());
      env.win.Date.now = clock;
      env.up(KEY.RED);
    }

    // The release of one lost, another pressed: each has its own time.
    env = await hold({ shortcut_key_green: 'none', shortcut_hold_green: 'config_menu' });
    env.down(KEY.RED);
    await wait(1000);
    env.down(KEY.GREEN);
    await wait(1500);
    t(n('another colour key pressed meanwhile: not taken for held in the first one\'s time'), env.look() === '' && !env.doc.querySelector('.foxtended-ui-container'), env.look());
    env.up(KEY.GREEN);

    // The release lost for good: the next press is one of its own.
    env = await hold();
    env.down(KEY.RED);
    await wait(2050);
    t(n('a release that never comes: the second action'), env.look() === 'sleep', env.look());
    await wait(1000);
    env.down(KEY.RED);
    await wait(100);
    env.up(KEY.RED);
    t(n('...and the next press counts'), env.look() === 'sleep,zoom', env.look());
    await wait(700);
    env.down(KEY.RED);
    await wait(1200);
    env.down(KEY.RED);
    await wait(1900);
    t(n('...one pressed again before the time is up has 2 s of its own'), env.look() === 'sleep,zoom', env.look());
    env.up(KEY.RED);
    t(n('...and is one press'), env.look() === 'sleep,zoom,zoom', env.look());

    // Chromium 38 sends one repeat in every 2 s of a held key as a new press.
    for (const first of [20, 10]) {
      env = await hold();
      env.down(KEY.RED);
      for (let i = 1; i <= 70; i++) {
        await wait(100);
        if (i % 20 !== first % 20) env.again(KEY.RED);
        else env.down(KEY.RED);
        env.look();
      }
      env.up(KEY.RED);
      t(n(`held for 7 s, a repeat every 2 s not marked as one, first after ${first / 10} s: its second action, once`), env.look() === 'sleep', env.look());
    }

    // A key with one action alone is held no less.
    for (const [what, code, key, action, ran] of [['Red', KEY.RED, 'red', 'video_zoom', 'zoom'], ['1', digit(1), '1', 'sleep_timer', 'sleep'], ['1', digit(1), '1', 'video_zoom', 'zoom'], ['Stop', 413, '413', 'video_zoom', 'zoom']]) {
      env = await hold({ shortcut_hold_red: 'none', shortcut_key_red: 'none', ['shortcut_key_' + key]: action });
      env.down(code);
      await wait(400);
      for (let i = 1; i <= 50; i++) {
        await wait(100);
        if (i % 20) env.again(code);
        else env.down(code);
        env.look();
      }
      t(n(`${what} for ${action}, held for 5 s in the same way: once`), env.look() === ran, env.look());
      env.up(code);
      await wait(120);
      env.down(code);
      t(n('...let go, the next press is one, right after'), env.look() === `${ran},${ran}`, env.look());
      // A TV that loses a release: a press is no repeat for coming soon after the one before it.
      await wait(400);
      env.down(code);
      t(n('...and so is one with no release before it'), env.look() === `${ran},${ran},${ran}`, env.look());
      env.again(code);
      await wait(1100);
      env.down(code);
      t(n('...and one a while after the last repeat'), env.look() === `${ran},${ran},${ran},${ran}`, env.look());
    }
    // The black screen by such a key, which every press ends.
    env = await hold({ shortcut_hold_red: 'none', shortcut_key_red: 'oled_toggle' });
    const blackNow = () => !!env.doc.getElementById('oled-black-overlay');
    env.down(KEY.RED, RED2);
    await wait(400);
    const lit = [];
    for (let i = 1; i <= 50; i++) {
      await wait(100);
      if (i % 20) env.again(KEY.RED, RED2);
      else env.down(KEY.RED, RED2);
      if (!blackNow()) lit.push(i);
    }
    env.up(KEY.RED, RED2);
    t(n('Red for the black screen, held for 5 s in the same way: black all the time'), blackNow() && lit.length === 0, `${blackNow()} ${lit.join()}`);
    await wait(300);
    env.down(KEY.RED, RED2);
    t(n('...and the next press ends it'), !blackNow());

    // The same with the black screen, which every press ends: the key that turned it on is still down.
    env = await hold({ shortcut_hold_red: 'oled_toggle' });
    const black = () => !!env.doc.getElementById('oled-black-overlay');
    env.down(KEY.RED);
    const dark = [];
    for (let i = 1; i <= 70; i++) {
      await wait(100);
      if (i % 20) env.again(KEY.RED);
      else env.down(KEY.RED);
      if (i > 20) dark.push(black());
    }
    env.up(KEY.RED);
    dark.push(black());
    t(n('...the black screen stays as the key is held on'), dark.length === 51 && dark.every(Boolean), dark.map(Number).join(''));
    await wait(1500);
    env.look();
    env.down(KEY.RED);
    await wait(50);
    env.up(KEY.RED);
    t(n('...and the next press only ends it'), !black() && !env.look().includes('zoom'), `${black()} ${env.look()}`);
    // Its release lost: a press after a pause is a press, and ends it.
    await wait(700);
    env.down(KEY.RED);
    await wait(2050);
    const on = black();
    await wait(1500);
    env.look();
    env.down(KEY.RED);
    await wait(50);
    env.up(KEY.RED);
    t(n('...also when the release was lost'), on && !black() && !env.look().includes('zoom'), `${on} ${black()} ${env.look()}`);

    // A key without one still acts as it goes down.
    env = await hold({ shortcut_key_blue: 'video_zoom' });
    env.down(KEY.BLUE);
    t(n('a colour key with no second action acts at once'), env.look() === 'zoom', env.look());

    // An action for the player, away from it.
    env = await hold({ shortcut_key_red: 'sleep_timer', shortcut_hold_red: 'jump_to_live' }, 'WEB_PAGE_TYPE_BROWSE');
    env.down(KEY.RED);
    t(n('a second action that cannot run on this page holds nothing up'), env.look() === 'sleep', env.look());

    // One press for the player, away from it: the key is YouTube's there, second action or not.
    env = await hold({ shortcut_key_red: 'jump_to_live', shortcut_hold_red: 'sleep_timer' }, 'WEB_PAGE_TYPE_BROWSE');
    env.down(KEY.RED);
    await wait(100);
    env.up(KEY.RED);
    t(n('one press whose action cannot run on this page goes on to YouTube, once'), env.youtube.join() === 'keydown 403,keyup 403' && env.look() === '',
      `${env.youtube.join()} ${env.look()}`);

    // YouTube's own key: it gets a press, and nothing of a hold.
    env = await hold({ shortcut_key_yellow: 'none', shortcut_hold_yellow: 'sleep_timer' });
    env.down(KEY.YELLOW, YELLOW2);
    await wait(100);
    t(n('a key YouTube has: it waits too'), env.youtube.length === 0, env.youtube.join());
    env.up(KEY.YELLOW, YELLOW2);
    t(n('...one press goes on to YouTube'), env.youtube.slice(0, 2).join() === 'keydown 405,keyup 405' && env.look() === '', env.youtube.join());
    await wait(700);
    env.youtube.length = 0;
    env.down(KEY.YELLOW, YELLOW2);
    await wait(2100);
    env.up(KEY.YELLOW, YELLOW2);
    t(n('...held, it does its second action and YouTube gets no press'), env.look() === 'sleep' && !env.youtube.some((k) => k.startsWith('keydown')), `${env.look()} ${env.youtube.join()}`);

    // An action that holds its key back itself (a list).
    env = await hold({ shortcut_hold_red: 'queue_list' });
    for (let i = 0; i < 2; i++) { env.down(KEY.RED); await wait(2050); env.up(KEY.RED); env.look(); await wait(700); }
    t(n('the second action works again at the next hold'), env.look() === 'The queue is empty,The queue is empty', env.look());

    // Left while the key is down: its release never comes.
    for (const how of ['hidden', 'blur']) {
      env = await hold();
      env.down(KEY.RED);
      if (how === 'hidden') {
        Object.defineProperty(env.doc, 'hidden', { configurable: true, get: () => true });
        env.doc.dispatchEvent(new env.win.Event('visibilitychange'));
        Object.defineProperty(env.doc, 'hidden', { configurable: true, get: () => false });
      } else {
        env.win.dispatchEvent(new env.win.Event('blur'));
      }
      await wait(1000);
      // Back in the app with the key still down: a repeat is no press.
      env.again(KEY.RED);
      await wait(2200);
      const done = env.look();
      t(n(`the app left (${how}) with the key down: neither action, no error`), done === '' && env.errors.length === 0, `${done} ${env.errors}`);
      env.down(KEY.RED);
      await wait(50);
      env.up(KEY.RED);
      t(n('...and the next press counts'), env.look() === 'zoom', env.look());
    }

    // The settings opened with the pointer while the key is down.
    env = await hold();
    env.down(KEY.RED);
    await wait(500);
    env.win.foxtended_showOptionsPanel(true);
    env.up(KEY.RED);
    await wait(2500);
    t(n('the settings opened with a key down: neither action, no error'), env.look() === '' && env.errors.length === 0, `${env.look()} ${env.errors.join(' | ')}`);

    env = await hold();
    env.down(KEY.RED);
    await wait(500);
    env.win.foxtended_showOptionsPanel(true);
    await wait(2000);
    env.up(KEY.RED);
    t(n('...held on: no second action behind the settings'), env.look() === '' && env.errors.length === 0, `${env.look()} ${env.errors.join(' | ')}`);

    // The page left while the key is down.
    env = await hold({ shortcut_hold_red: 'jump_to_live' });
    const said = [];
    for (const page of ['WATCH', 'BROWSE']) {
      env.down(KEY.RED);
      await wait(500);
      env.doc.body.className = `WEB_PAGE_TYPE_${page}`;
      await wait(1600);
      env.up(KEY.RED);
      said.push(env.look());
      await wait(700);
    }
    t(n('a second action for the player: held on the watch page it runs, not once that page is left'), said.join('/') === 'Not a live stream/Not a live stream', said.join('/'));

    // The settings, opened by holding a key: one press of it closes them.
    env = await hold({ shortcut_hold_red: 'config_menu' });
    const shown = () => { const p = env.doc.querySelector('.foxtended-ui-container'); return !!p && p.style.display !== 'none'; };
    env.down(KEY.RED);
    await wait(2050);
    t(n('held for the settings: they open'), shown());
    env.again(KEY.RED);
    env.up(KEY.RED);
    await wait(700);
    t(n('...and stay open as the key is let go'), shown());
    env.down(KEY.RED);
    env.up(KEY.RED);
    await wait(100);
    t(n('...one press of that key closes them'), !shown() && env.look() === '', `${shown()} ${env.look()}`);
  }

  // ---- A colour key with another job outside a video ----
  {
    const RED2 = 166;
    const away = async (cfg, page = 'BROWSE', html) => {
      const env = await boot(Object.assign({ shortcut_key_red: 'video_zoom' }, cfg), { page: 'WEB_PAGE_TYPE_' + page, html });
      env.youtube = [];
      for (const type of ['keydown', 'keyup']) env.win.addEventListener(type, (e) => { if (!e.__foxtendedSynthetic) env.youtube.push(`${type} ${e.keyCode}`); }, true);
      env.go = async (to) => { env.doc.body.className = 'WEB_PAGE_TYPE_' + to; await wait(20); };
      // A press on this page, `ms` long: what it said (not the message of the start), and what YouTube got of it.
      const heard = () => Array.from(env.doc.querySelectorAll('.foxtended-notification-container .message'), (m) => m.textContent).filter((text) => !/open the settings/.test(text)).join();
      env.tap = async (codes = [KEY.RED, RED2], ms = 50) => {
        env.clearToasts();
        env.youtube.length = 0;
        const sentBefore = env.sent.length;
        const send = (type) => { for (const c of codes) trustedKey(env.win, c, env.doc.activeElement || env.doc.body, type); };
        send('keydown');
        await wait(ms);
        const said = heard();
        send('keyup');
        await wait(150);
        const keys = env.youtube.filter((k) => k.startsWith('keydown')).concat(env.sent.slice(sentBefore).map((c) => 'sent ' + c));
        return (said || heard()) + (keys.length ? `[${keys.join()}]` : '');
      };
      env.open = () => { const panel = env.doc.querySelector('.foxtended-ui-container'); return !!panel && panel.style.display !== 'none'; };
      env.config = () => JSON.parse(env.win.localStorage.getItem('foxtended-configuration'));
      return env;
    };
    const SLEEP = /^Sleep timer: \d+ min$/, ZOOM = /^Zoom: /;
    const MINE = 'keydown 403,keydown 166';

    let env = await away({ shortcut_outside_red: 'sleep_timer' });
    const got = [];
    for (const page of ['BROWSE', 'SEARCH', 'WATCH', 'SHORTS', 'BROWSE']) { await env.go(page); got.push(await env.tap()); }
    t(n('Red with another job outside a video: Home and the search do that, the player and a Short the first one, once a press'),
      SLEEP.test(got[0]) && SLEEP.test(got[1]) && ZOOM.test(got[2]) && ZOOM.test(got[3]) && SLEEP.test(got[4]), got.join(' | '));
    t(n('...no page errors'), env.errors.length === 0, env.errors.join(' | '));

    env = await away({ shortcut_key_red: 'sleep_timer' });
    t(n('by default it is the same everywhere'), SLEEP.test(await env.tap()) && (await env.go('WATCH'), SLEEP.test(await env.tap())) &&
      setting(env.win, 'shortcut_outside_red').value === 'Same as in a video', setting(env.win, 'shortcut_outside_red').value);

    env = await away({ shortcut_key_red: 'sleep_timer', shortcut_outside_red: 'none' });
    const none = await env.tap();
    await env.go('WATCH');
    const there = await env.tap();
    t(n('None outside a video: the key is YouTube\'s there, and the player has it'), none === `[${MINE}]` && SLEEP.test(there), `${none} | ${there}`);

    // The other colours, and the held action beside it.
    env = await away({ shortcut_key_green: 'video_zoom', shortcut_outside_green: 'sleep_timer', shortcut_key_blue: 'video_zoom', shortcut_outside_blue: 'queue_list', shortcut_key_5: 'config_menu' });
    const green = await env.tap([KEY.GREEN]), blue = await env.tap([KEY.BLUE]);
    t(n('Green and Blue have theirs'), SLEEP.test(green) && blue === 'The queue is empty', `${green} | ${blue}`);
    env = await away({ shortcut_outside_red: 'queue_list', shortcut_hold_red: 'sleep_timer' });
    const short = await env.tap(), long = await env.tap(undefined, 2100);
    await env.go('WATCH');
    const player = await env.tap();
    t(n('held it does its second action, let go soon the one of the page'), short === 'The queue is empty' && SLEEP.test(long) && ZOOM.test(player), `${short} | ${long} | ${player}`);
    env = await away({ shortcut_key_red: 'sleep_timer', shortcut_outside_red: 'none', shortcut_hold_red: 'queue_list' });
    const passed = await env.tap();
    t(n('...with None outside a video a press goes on to YouTube, once'), passed === '[sent 403]', passed);

    // On the black screen, turned on there or not, it only brings the picture back.
    env = await away({ shortcut_outside_red: 'oled_toggle', shortcut_key_blue: 'video_zoom', shortcut_outside_blue: 'queue_list' });
    const isBlack = () => !!env.doc.getElementById('oled-black-overlay');
    const dark = [await env.tap(), isBlack(), await env.tap([KEY.BLUE]), isBlack()].join();
    await wait(1200);
    const lit = await env.tap([KEY.BLUE]);
    t(n('on the black screen a key with another job there only ends it'), dark === 'Black screen on,true,Black screen off,false' && lit === 'The queue is empty', `${dark} | ${lit}`);

    // Yellow has jobs of its own on the search page.
    const results = '<ytlr-search-results><ytlr-tile-renderer tabindex="0"></ytlr-tile-renderer></ytlr-search-results>';
    env = await away({ shortcut_key_yellow: 'video_zoom', shortcut_outside_yellow: 'none' }, 'SEARCH', results);
    env.doc.querySelector('ytlr-tile-renderer').focus();
    const yellow = await env.tap([KEY.YELLOW]);
    t(n('Yellow, None outside a video: from the results back to the search bar, as with None'), yellow === `[sent ${KEY.BACK}]`, yellow);
    env = await away({ shortcut_key_yellow: 'none', shortcut_outside_yellow: 'sleep_timer' }, 'SEARCH', results);
    env.doc.querySelector('ytlr-tile-renderer').focus();
    const onResults = await env.tap([KEY.YELLOW]);
    await env.go('WATCH');
    const onVideo = await env.tap([KEY.YELLOW]);
    t(n('...with an action there it does that, and in a video it is YouTube\'s'), SLEEP.test(onResults) && onVideo === '[keydown 405]', `${onResults} | ${onVideo}`);

    // The key that opens the settings there closes them, wherever they were opened.
    env = await away({ shortcut_outside_red: 'config_menu' });
    const opened = (await env.tap(), env.open());
    await wait(600);
    const closed = (await env.tap(), !env.open());
    t(n('opened by a key outside a video the settings close with it'), opened && closed, `${opened} ${closed}`);
    await env.go('WATCH');
    const zoomed = await env.tap();
    await env.tap([KEY.GREEN]);
    const inVideo = env.open();
    await env.tap();
    t(n('...in a video too, where Red has another job'), ZOOM.test(zoomed) && inVideo && !env.open(), `${zoomed} ${inVideo} ${env.open()}`);

    // Some key has to open the settings, in a video or outside one; the message at the start says which.
    const hint = async (cfg) => {
      const page = await away(Object.assign({ shortcut_key_red: 'none' }, cfg));
      await until(() => page.toasts());
      page.hint = page.toasts();
      return page;
    };
    env = await hint({ shortcut_key_green: 'video_zoom', shortcut_outside_green: 'config_menu' });
    t(n('a key that opens the settings outside a video is enough: Green keeps its job in the player'), env.hint === 'Press [GREEN] to open the settings' &&
      env.config().shortcut_key_green === 'video_zoom', `${env.hint} ${env.config().shortcut_key_green}`);
    env = await hint({ shortcut_key_green: 'none', shortcut_outside_blue: 'config_menu' });
    t(n('...the message at the start names it'), env.hint === 'Press [BLUE] to open the settings' && env.config().shortcut_key_green === 'none', `${env.hint} ${env.config().shortcut_key_green}`);
    env = await hint({ shortcut_key_green: 'video_zoom', shortcut_key_blue: 'config_menu', shortcut_outside_blue: 'queue_list' });
    t(n('one that opens them in a video alone is enough too, and the message says where'), env.hint === 'Press [BLUE] in a video to open the settings' && env.config().shortcut_key_green === 'video_zoom' &&
      await env.tap([KEY.BLUE]) === 'The queue is empty' && !env.open() && (await env.go('WATCH'), await env.tap([KEY.BLUE]), env.open()), `${env.hint} ${env.config().shortcut_key_green} ${env.open()}`);
    env = await hint({ shortcut_key_1: 'config_menu', shortcut_outside_red: 'queue_list', shortcut_key_red: 'config_menu', shortcut_key_green: 'none', shortcut_outside_blue: 'config_menu' });
    t(n('...one that opens them on Home is named before it'), env.hint === 'Press [1] to open the settings', env.hint);
    env = await hint({ shortcut_key_green: 'none', shortcut_key_red: 'config_menu', shortcut_outside_red: 'queue_list', shortcut_outside_blue: 'config_menu' });
    t(n('...also when that is a later one'), env.hint === 'Press [BLUE] to open the settings', env.hint);
    env = await hint({ shortcut_key_green: 'video_zoom', shortcut_outside_green: 'queue_list' });
    t(n('with none that opens them Green does again, and keeps its job outside a video'), env.hint === 'Press [GREEN] in a video to open the settings' &&
      env.config().shortcut_key_green === 'config_menu' && env.config().shortcut_outside_green === 'queue_list', `${env.hint} ${env.config().shortcut_key_green} ${env.config().shortcut_outside_green}`);
    // The last one that opens them given another job: told as the settings close.
    env = await away({ shortcut_key_red: 'config_menu', shortcut_outside_red: 'queue_list', shortcut_key_green: 'none' });
    env.win.foxtended_showOptionsPanel(true);
    setting(env.win, 'shortcut_key_red').pick('Zoom');
    setting(env.win, 'shortcut_outside_green').pick('Sleep timer');
    await wait(600);
    env.clearToasts();
    env.win.foxtended_showOptionsPanel(false);
    const told = env.toasts();
    setting(env.win, 'shortcut_outside_green').pick('Same as in a video');
    env.win.foxtended_showOptionsPanel(true);
    setting(env.win, 'shortcut_key_green').pick('Zoom');
    env.clearToasts();
    env.win.foxtended_showOptionsPanel(false);
    t(n('...told as the settings close'), told === 'Press [GREEN] in a video to open the settings' && env.toasts() === 'Press [GREEN] to open the settings' &&
      setting(env.win, 'shortcut_key_green').value === 'Open settings', `${told} | ${env.toasts()} | ${setting(env.win, 'shortcut_key_green').value}`);

    // Only what works there is offered: each of them runs on Home, and nothing else of the whole list does.
    env = await away({});
    const all = setting(env.win, 'shortcut_key_red').list().map((c) => c.name);
    const offered = setting(env.win, 'shortcut_outside_red').list().map((c) => c.name);
    const works = [];
    for (const name of all) {
      if (name === 'None') continue;
      setting(env.win, 'shortcut_key_red').pick(name);
      if (env.open()) env.win.foxtended_showOptionsPanel(false);
      await wait(150);
      const did = await env.tap();
      if (!did.includes(MINE)) works.push(name);
      if (env.open()) { await wait(600); env.win.foxtended_showOptionsPanel(false); }
    }
    t(n('the list offers what works outside a video, and None'), offered.join() === ['Same as in a video', 'None'].concat(works).join() && works.length > 5 && works.length < all.length - 5,
      `${offered.join()} / ${works.join()}`);
  }

  // ---- Channel up, Channel down, Stop, Info, List and Guide, on remotes that have them ----
  {
    const MORE = { 'Channel up': 33, 'Channel down': 34, Stop: 413, Info: 457, List: 1056, Guide: 458 };
    const names = Object.keys(MORE);
    const setAll = (action) => names.reduce((cfg, name) => Object.assign(cfg, { ['shortcut_key_' + MORE[name]]: action }), {});
    const more = async (cfg, opts = {}) => {
      const env = await boot(cfg, opts);
      const got = [];
      env.win.addEventListener('keydown', (e) => { if (!e.__foxtendedSynthetic) got.push(e.keyCode); }, true);
      const said = () => Array.from(env.doc.querySelectorAll('.foxtended-notification-container .message'), (m) => m.textContent).filter((text) => !/open the settings/.test(text)).join();
      // One press: whether it was taken, what YouTube got, what the app said.
      env.tap = async (name, init) => {
        got.length = 0;
        const taken = await env.press(MORE[name], init);
        return `${taken ? 'taken' : 'left'} ${got.join()} ${said()}`.trim();
      };
      env.tapAll = async (init) => { const out = []; for (const name of names) out.push(`${name}: ${await env.tap(name, init)}`); return out.join(' | '); };
      env.open = () => { const panel = env.doc.querySelector('.foxtended-ui-container'); return !!panel && panel.style.display !== 'none'; };
      return env;
    };
    const LEFT = names.map((name) => `${name}: left ${MORE[name]}`).join(' | ');
    // The timer's last step is the end of the video, where there is one.
    const slept = (page) => names.map((name, i) => `${name}: taken  Sleep timer` + [': 15 min', ': 30 min', ': 60 min', ': 90 min', ': 120 min', page === 'WATCH' ? ': end of this video' : ' off'][i]).join(' | ');

    for (const page of ['WATCH', 'BROWSE', 'SEARCH']) {
      const none = await more({}, { page: 'WEB_PAGE_TYPE_' + page });
      const left = await none.tapAll();
      const set = await more(setAll('sleep_timer'), { page: 'WEB_PAGE_TYPE_' + page });
      const taken = await set.tapAll();
      t(n(`Channel up, Channel down, Stop, Info, List, Guide (${page}): YouTube's as they come, the app's with an action`), left === LEFT && taken === slept(page), `${left} / ${taken}`);
      if (page !== 'WATCH') continue;
      const again = await set.tapAll({ repeat: true });
      t(n('...held, the action runs once, and YouTube gets no repeat'), again === names.map((name) => `${name}: taken`).join(' | '), again);
      t(n('...no page errors'), none.errors.concat(set.errors).length === 0, none.errors.concat(set.errors).join(' | '));
      // The settings' own listener comes last and keeps every key from YouTube's page.
      for (const env of [none, set]) env.win.foxtended_showOptionsPanel(true);
      const behind = [await none.tapAll(), await set.tapAll()];
      t(n('...with the settings open: left to them, or taken and nothing run'), behind[0] === LEFT.replace(/left/g, 'taken') &&
        behind[1] === names.map((name) => `${name}: taken`).join(' | ') && none.open() && set.open(), behind.join(' / '));
    }

    let env = await more(setAll('sleep_timer'), { html: '<input type="text" id="box">' });
    env.doc.getElementById('box').focus();
    const typed = await env.tapAll();
    env.doc.getElementById('box').blur();
    t(n('in a text box Page Up and Page Down are the keyboard\'s'), typed === LEFT && await env.tap('Channel up') === 'taken  Sleep timer: 15 min', typed);

    env = await more(setAll('next_video'), { page: 'WEB_PAGE_TYPE_BROWSE' });
    t(n('an action for the player, on Home: the key is YouTube\'s'), await env.tapAll() === LEFT);

    env = await more({ shortcut_key_33: 'seek_15_fwd' });
    await env.tap('Channel up');
    for (let i = 0; i < 3; i++) await env.tap('Channel up', { repeat: true });
    await wait(500);
    t(n('Channel up held on Fast forward goes on'), env.vs.jumps.join() === '105,120', env.vs.jumps.join());

    // They open and close the settings, but are not the key that has to: the TV may never send them.
    env = await more({ shortcut_key_457: 'config_menu', shortcut_key_green: 'video_zoom' });
    await env.tap('Info');
    const opened = env.open();
    await wait(600);
    await env.tap('Info');
    t(n('Info set to the settings opens and closes them'), opened && !env.open(), `${opened} ${env.open()}`);
    t(n('...and Green opens them all the same'), setting(env.win, 'shortcut_key_green').value === 'Open settings' && setting(env.win, 'shortcut_key_457').value === 'Open settings',
      setting(env.win, 'shortcut_key_green').value);
  }
  {
    // Video Zoom (video-zoom.js): the key switches Fit and Fill, and Fill marks
    // <html> for the rule in yt-fixes.css.
    const env = await boot({ shortcut_key_5: 'video_zoom' });
    const fill = () => env.doc.documentElement.classList.contains('foxtended-video-fill');
    t(n('Video Zoom: Fit by default, <html> not marked'), !fill());
    const taken = await env.press(D(5));
    t(n('...the key sets Fill, marks <html> and says so'), taken === true && fill() && /Zoom: Fill/.test(env.toasts()),
      `taken=${taken} fill=${fill()} ${env.toasts()}`);
    await env.press(D(5));
    t(n('...pressed again: Fit, the mark goes'), !fill() && /Zoom: Fit/.test(env.toasts()), `fill=${fill()} ${env.toasts()}`);
    const started = await boot({ videoZoom: 'fill' });
    t(n('...set to Fill before the start: <html> marked at once'),
      started.doc.documentElement.classList.contains('foxtended-video-fill'));
  }
  {
    // A binding the settings do not offer.
    const env = await boot({ shortcut_key_5: 'retired_action' });
    const taken = await env.press(D(5));
    t(n('a key bound to an unknown action is taken, and only logged'), taken === true &&
      env.warnings.some((w) => /Unknown action: retired_action/.test(w)) && env.errors.length === 0,
    env.warnings.join(' | '));
  }
});
