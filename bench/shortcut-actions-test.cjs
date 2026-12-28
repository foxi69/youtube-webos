/**
 * The shortcut actions, end to end in the bundle: a key press of the remote
 * (a number or a colour key bound to an action) and what the action does on
 * the page. Until this test most of handleShortcutAction's switch never ran:
 * comments, description, Save, subtitles, Jump to Live, the sleep timer,
 * audio-only, Refresh Page, the two SponsorBlock actions, the OLED blackout's
 * keep-alive and its switching off, and the scope rules (a player action on
 * the home screen, a held key, a key typed into a text box).
 *
 *   node bench/shortcut-actions-test.cjs <bundle> [legacy|modern]
 *
 * The player's buttons are stand-ins with the shape the TV app gives them
 * (a ytlr-button-renderer whose __instance carries its data); a click on one
 * is counted. The sleep timer's and the keep-alive's long timers are held by
 * the test and run when it says.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, setting, trustedKey, wait, stepTime, until } = require('./harness.cjs');

// `modern`: the bundle, in a Chrome 87 environment
// with a webOS 23 user agent, instead of a Chrome 38 one.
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
  const vs = { paused: false, time: 100, duration: 600, plays: 0, pauses: 0, seekable: null };
  Object.defineProperties(video, {
    paused: { configurable: true, get: () => vs.paused },
    currentTime: { configurable: true, get: () => vs.time, set: (v) => { vs.time = v; } },
    duration: { configurable: true, get: () => vs.duration },
    seekable: { configurable: true, get: () => vs.seekable },
    play: { configurable: true, value: () => { vs.paused = false; vs.plays++; return win.Promise.resolve(); } },
    pause: { configurable: true, value: () => { vs.paused = true; vs.pauses++; } }
  });

  // The keys the bundle sends itself (Back to close a panel, Up to keep the TV awake).
  // sentAt: when each was sent (Date.now()).
  const sent = [];
  const sentAt = [];
  win.document.addEventListener('keydown', (e) => { if (e.__foxtendedSynthetic) { sent.push(e.keyCode); sentAt.push(Date.now()); } });

  evaluate();
  // The Return YouTube Dislike handler is made 0.5 s after the page.
  await wait(opts.settle || 600);

  const container = () => win.document.querySelector('.foxtended-notification-container');
  const toasts = () => (container() || {}).textContent || '';
  // Messages still on screen are reused for the same text: start each press
  // with none, so the text after it is what that press showed.
  const clearToasts = () => { const c = container(); if (c) while (c.firstChild) c.removeChild(c.firstChild); };
  // One press of a remote key: a trusted keydown and keyup on what has the
  // focus. Returns whether the keydown was taken (preventDefault). Then waits
  // past the shortcut's debounce, so the next press of the same key counts.
  // `only`: 'keydown' or 'keyup' for half a press (a key held down).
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

// Holds the page's timeouts of exactly `ms` (the one under test), so the test
// decides when they run: `count()` of those waiting, `run()` runs them.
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
    // Found by the panel it opens (a button with a new icon, as on webOS 25 in Hungarian).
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
    // Live chat on Hidden: the stream's own button for it is not there. The one after Like, where some layouts have the
    // comments, is Save then.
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
    // Set back to Shown over the stream: it is still without its chat, but not because of the settings any more.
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
    // The button itself is pressed, not the icon in it (whose click the TV's
    // component does not take).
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
    // The player chooses (toggleSubtitlesOn, as on the TV): its track is used
    // and named, not the first of an alphabetical list.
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
    // A subtitle language set (Auto-Translate Subtitles): its track wins over
    // the player's choice, picked as Subtitles When a Video Starts picks it
    // (its own words over speech recognition).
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
    // A language with a script (zh-Hans) is matched as itself, not by its
    // base (zh-Hant comes first in the list).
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
    // No track list yet: the set language from the video's caption tracks,
    // and a name given as { simpleText } in the notice.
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
    // No list yet and the video's data throwing (a player still starting):
    // the player's own choice is still tried.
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
    // A translation entry of another shape (its language a plain string): not
    // taken by the TV's language either, as the fallback would not take it.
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
    // The player's list lacks the set language, the video's tracks have it
    // (the auto-translated copy): that one, not the player's own choice.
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
    // The player's own choice throwing (a player still starting): the list's
    // track is switched on instead of giving up.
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
    // A list entry that names no track ({}, what switches them off): not
    // switched on as a track, the video's own tracks instead.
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
    // A list with nothing to use and a subtitle language set: the video's
    // track in it, before the player's own choice (English here).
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
    // No choice from the player (no toggleSubtitlesOn, or it set nothing):
    // the TV's language from the list, not its alphabetical first.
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
    // A TV language with a region (pt-BR): that track before another of the
    // same base listed first; the base alone when the region has none.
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
    // A TV language whose region says the script (Taiwan: Traditional Chinese), or
    // that YouTube writes with another code. Of no Chinese in that script, the other.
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
    // The player's own track object names its id vss_id: still a choice
    // made, not overridden from the list.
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
    // Names in the notice: { runs }, an empty name skipped for the next, the
    // language code when no name has text, and no brackets with nothing at all.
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
    // Translation entries are not tracks: none is switched on as the
    // default or the first.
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
    t(n('...and past 120 it is off'), sleeping().length === 0 && /Sleep timer off/.test(env.toasts()), env.toasts());
    await env.press(D(K.sleep));
    const timer = sleeping()[0];
    env.long.splice(env.long.indexOf(timer), 1);
    env.clearToasts();
    timer.fn();
    t(n('sleep timer running out pauses the video'), env.vs.pauses === 1 && env.vs.paused === true);
    t(n('...with a toast'), /Sleep timer: playback paused/.test(env.toasts()), env.toasts());
    await env.press(D(K.sleep));
    t(n('...and the next press starts again at 15'), /Sleep timer: 15 min/.test(env.toasts()), env.toasts());
  }
  // Running out between two videos (one over, the next not started): the next
  // is paused as it starts, each time (Force Max Quality plays it again after
  // its switch), until a key is pressed. A video paused by the timer and
  // played again by the viewer plays.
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
    // The module's own timer is caught when a press starts it and run by hand
    // (`tick`), so no check happens unless a test asks for it. `step`: its
    // interval in seconds.
    // `active`: its intervals not cleared yet, by id; `tick` runs only those,
    // so an interval the module cleared never runs again.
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
    // The player moves on after a seek into the last second (seen on the TV).
    seeking = true;
    t(n('...seeking into the last second while playing goes back at once'), tick(599.0) === 0);
    seeking = false;
    // SponsorBlock's auto-skip of an outro seeks to the very end on newer TVs.
    seeking = true;
    t(n('...a seek to the very end (an auto-skip of an outro) goes back at once'), tick(600) === 0);
    seeking = false;
    // The seek event itself: the seek is sent to the start before it lands
    // (the end would move the player on before a look).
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
    // Paused, the viewer seeks near the end: it stays there, by the seek
    // event and by the timer, and is not played.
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
    // Playing at 2x, one look every `step`: at every phase of the timer the
    // video goes back before its end, also the shortest one repeated.
    env.video.playbackRate = 2;
    // No timer (step 0) would never move on: the simulation needs one.
    for (const duration of step > 0 ? [1.3, 1.4, 2, 600] : []) {
      env.vs.duration = duration;
      const missed = [];
      for (let phase = 0; phase < 10; phase++) {
        let x = Math.max(0, duration - 3) + (phase / 10) * step * 2;
        tick(x);
        // At most as many looks as fit in 3 s at 2x, so a sample that does not
        // move on is a miss, not a hang.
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
    // Navigation: no look runs between the page changes, so only the
    // hashchange listener can end it.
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
    // Quick Start+ keeps the app running while the TV is off, or behind
    // another app: come back to, it is not black. LG's voice search only
    // takes the focus: the screen stays black under it.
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
  // Missing renderer chapter data must use the visible bar, rather than
  // coercing null into a spurious chapter at 0. Test through the remote key.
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

  // A delayed chapter lookup must belong to the video that requested it. Its
  // 500 ms wait and the closing Back's 250 ms are held and run by the test, so
  // timing cannot pass or fail it; 'none' (no change) shows that the held
  // timers are the lookup's: there it seeks and closes the controls.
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
    // No chapters: the lookup queues its closing Back. Held, it runs after
    // the navigation (or, as a control, with none: then Back is sent).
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
    // A lookup discarded by A -> B -> A during its (held) wait: the next press
    // sends the Enter that loads the chapter bar again.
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
    // A video with no chapter bar: the lookup ran. The id unreadable on the
    // next press is the same video: no second Enter.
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
    // An id that is not a string (a fresh object on each read) is unreadable,
    // not a change: the pending lookup still seeks.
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
    // A navigation lets go of the old lookup: a press on the new video, while
    // the old (held) wait is still running, is taken and loads its bar.
    const env = await boot({}, { gap: 10 });
    const lookups = holdTimeouts(env, 500);
    const ENTER = 13;
    await env.press(D(5));
    env.win.location.hash = '#/watch?v=newvideo123';
    await wait(520); // past the shortcut's 500 ms debounce
    await env.press(D(5));
    t(n('chapter lookup on A still waiting: a press on B is taken and sends its own Enter'),
      env.sent.filter((c) => c === ENTER).length === 2 && lookups.count() === 2, `${env.sent.join()} held ${lookups.count()}`);
    // A's wait ends after B's lookup started, then B's, with the bar there:
    // A's must leave B's lookup alone, and B seeks.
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
  {
    const env = await boot({ shortcut_key_1: 'seek_15_fwd', shortcut_key_2: 'seek_15_back' });
    await env.press(D(1));
    await env.press(D(1));
    t(n('fast forward twice in quick succession: one toast with the total'), /Skipped \+10s/.test(env.toasts()), env.toasts());
    t(n('...the video not moved yet'), env.vs.time === 100, String(env.vs.time));
    await wait(150);
    t(n('...then moved once by the total'), env.vs.time === 110, String(env.vs.time));
    await env.press(D(2));
    t(n('rewind after it: the toast counts from the turn'), /Skipped -5s/.test(env.toasts()), env.toasts());
    await wait(150);
    t(n('...and the video goes back by 5'), env.vs.time === 105, String(env.vs.time));
  }

  for (const change of ['route', 'video', 'element']) {
    const env = await boot({ shortcut_key_1: 'seek_15_fwd' }, { gap: 10 });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let id = VIDEO_ID;
    player.getVideoData = () => ({ video_id: id });
    // The seek and its 1.2 s reset held: the context changes while the seek
    // waits, however slow the runner.
    const seekTimer = holdTimeouts(env, 200);
    holdTimeouts(env, 1200);
    await env.press(D(1));
    if (change === 'route') env.win.location.hash = '#/watch?v=newvideo123';
    else if (change === 'video') id = 'newvideo123';
    else env.video.remove();
    await wait(30);
    seekTimer.run();
    t(n(`pending burst seek, changed ${change}: old position untouched`), env.vs.time === 100, String(env.vs.time));
    if (change !== 'element') {
      await wait(60); // the same key again: past the 50 ms duplicate-press window
      await env.press(D(1));
      seekTimer.run();
      t(n(`pending burst seek, changed ${change}: next press has no old offset`), env.vs.time === 105, String(env.vs.time));
    }
    env.win.close();
  }

  {
    // The seek timer held: the first press (+5) is still waiting when the
    // video changes; the second is a rewind, so the one write shows which
    // press was applied.
    const env = await boot({ shortcut_key_1: 'seek_15_fwd', shortcut_key_2: 'seek_15_back' }, { gap: 10 });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let id = VIDEO_ID;
    player.getVideoData = () => ({ video_id: id });
    const writes = [];
    Object.defineProperty(env.video, 'currentTime', {
      configurable: true, get: () => env.vs.time,
      set: (v) => { writes.push(v); env.vs.time = v; }
    });
    const seekTimer = holdTimeouts(env, 200);
    holdTimeouts(env, 1200);
    await env.press(D(1));
    await wait(300);
    t(n('new video before queued seek: the first seek (+5) is queued and held past its 200 ms'),
      /Skipped \+5s/.test(env.toasts()) && writes.length === 0, `${env.toasts()} ${writes.join()}`);
    id = 'newvideo123';
    await wait(510); // past the shortcut debounce
    await env.press(D(2));
    seekTimer.run();
    t(n('...only the new press is applied: one write, to 95'), writes.length === 1 && writes[0] === 95, writes.join());
    env.win.close();
  }
  {
    // The seek timer is held until the route is back on A and its hashchange
    // has been delivered: only that listener can cancel the seek.
    const env = await boot({ shortcut_key_1: 'seek_15_fwd' }, { gap: 10 });
    const seekTimer = holdTimeouts(env, 200);
    holdTimeouts(env, 1200);
    await env.press(D(1));
    await wait(300);
    t(n('A to B to A: the seek (+5) is queued and held past its 200 ms'),
      /Skipped \+5s/.test(env.toasts()) && env.vs.time === 100, `${env.toasts()} ${env.vs.time}`);
    env.win.location.hash = '#/watch?v=newvideo123';
    await wait(10);
    env.win.location.hash = '#/watch?v=' + VIDEO_ID;
    await wait(30);
    seekTimer.run();
    t(n('...A to B to A navigation cancels the old queued seek'), env.vs.time === 100, String(env.vs.time));
    env.win.close();
  }

  {
    // The player cannot give the video id when the seek lands (between
    // videos, or not ready): that is no change, and the seek is applied.
    const env = await boot({ shortcut_key_1: 'seek_15_fwd' }, { gap: 10 });
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    let unreadable = false;
    player.getVideoData = () => { if (unreadable) throw new Error('not ready'); return { video_id: VIDEO_ID }; };
    const seekTimer = holdTimeouts(env, 200);
    holdTimeouts(env, 1200);
    await env.press(D(1));
    unreadable = true;
    seekTimer.run();
    t(n('video id unreadable when the seek lands: the seek is applied'), env.vs.time === 105, String(env.vs.time));
    env.win.close();
  }
  {
    // Unreadable at the first press, A at the second, B when the seek lands
    // (route, element and source unchanged): A is kept, B is a change.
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
    t(n('id unreadable, then A, then B before the seek lands: not applied'), env.vs.time === 100, String(env.vs.time));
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
    // The search page: a number is typed into YouTube's search, even one bound
    // to an action that runs on every page (the sleep timer).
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
    // Video Zoom (video-zoom.js): the key switches Fit and Fill; Fill marks
    // <html> for the rule in yt-fixes.css (object-fit: cover on the video).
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
    // A binding the settings no longer offer (an older version's action).
    const env = await boot({ shortcut_key_5: 'retired_action' });
    const taken = await env.press(D(5));
    t(n('a key bound to an unknown action is taken, and only logged'), taken === true &&
      env.warnings.some((w) => /Unknown action: retired_action/.test(w)) && env.errors.length === 0,
    env.warnings.join(' | '));
  }
});
