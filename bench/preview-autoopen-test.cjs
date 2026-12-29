/**
 * With Previews Open the Video off (the default) a tile's preview does not open full screen by itself: its
 * command's autotransitionDelayMs becomes -1 and its forceSeamlessAutotransition false (adblock.js,
 * fixPreviewCommands), also with every other use of the JSON.parse hook off. On, both stay, but the seamless
 * flag goes with Force Max Quality on. With Previews on Playlist Rows off (the default) a playlist page's
 * rows get no preview, as the TV plays it unseen behind the page. Also Keep the Focused Row's Size, in the
 * same walk, and Video Previews, Without sound (mute-previews.js). With a time chosen, the preview's own
 * time becomes that; preview-end-test.cjs has what ends a preview before it.
 *
 * The field values are a TV's: the preview starts 3 s after focus, opens the video at 39 s and ends at 40 s.
 *
 * Usage: node bench/preview-autoopen-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage, UA, setting, until } = require('./harness.cjs');

// Every setting that reads or changes YouTube's answers, off.
const ALL_OFF = {
  enableAdBlock: false, enableTrackingBlock: false, removeGlobalShorts: false,
  removeLiveVideos: false, aiVideos: 'show', removeTopLiveGames: false,
  removeMostRelevant: false, hideEndcards: false,
  enableLegacyEmojiFix: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
  thumbnailQuality: 'off', enableAutoLogin: false,
  subtitlesAtStart: 'youtube', forceOriginalAudio: false, extendLongPressMenu: false,
  enableDeArrow: false, hiddenSidebarEntries: [], videoPreviews: 'default'
};
// The left menu's entries as the app keeps them.
const LEARNT_SIDEBAR = JSON.stringify([{ id: 'FEtopics_music', title: 'Music' }]);

const pad = 'z'.repeat(600);

// A preview command as the TV gets it; `delay` and `seamless` vary per case.
const command = (id, delay, seamless) => {
  const c = {
    playbackEndpoint: { watchEndpoint: { videoId: id } },
    playbackBehavior: { caption: false, muted: false },
    delayMs: 3000, blockAdoption: true, resumeVideo: true, restartPlaybackBeforeSeconds: 10,
    durationMs: 40000, autotransitionDelayMs: delay, blockAdoptionFromWatch: true, uncapInlineQuality: true
  };
  if (seamless !== undefined) c.forceSeamlessAutotransition = seamless;
  return c;
};

// A tile with its command `wrap` levels further down than the real one.
const tile = (id, delay, seamless, wrap) => {
  let focus = { startInlinePlaybackCommand: command(id, delay, seamless) };
  for (let i = 0; i < wrap; i++) focus = { commandExecutorCommand: { commands: [focus] } };
  return { tileRenderer: { contentId: id, onFocusCommand: focus } };
};

const shelves = (tiles) => ({
  sectionListRenderer: {
    contents: [
      { shelfRenderer: { content: { horizontalListRenderer: { items: tiles.slice(0, 2) } } } },
      { shelfRenderer: { content: { horizontalListRenderer: { items: tiles.slice(2) } } } }
    ]
  }
});

const browse = (tiles) => ({
  responseContext: { _pad: pad },
  contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: shelves(tiles) } } } }
});

// Every preview command in a parsed response, in the order met.
function commands(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (node.startInlinePlaybackCommand) out.push(node.startInlinePlaybackCommand);
  for (const k in node) commands(node[k], out);
  return out;
}

// A channel page with its header's buttons: the focused Play button has a
// preview command without autotransitionDelayMs (YouTube's button opens its
// video 8 s in); the other button's focus command holds something else.
const channelPage = (id) => ({
  responseContext: { _pad: pad },
  header: {
    tvSurfaceHeaderRenderer: {
      content: {
        channelHeaderRenderer: {
          buttons: [
            {
              buttonRenderer: {
                navigationEndpoint: { watchEndpoint: { videoId: id } },
                onFocusCommand: {
                  clickTrackingParams: 'ct', startInlinePlaybackCommand: {
                    muted: false, delayMs: 3000, blockAdoption: false, playbackEndpoint: { watchEndpoint: { videoId: id } }
                  }
                }
              }
            },
            { buttonRenderer: { onFocusCommand: { updateEntityButtonDetailsCommand: { selectedIndex: 1 } } } }
          ]
        }
      }
    }
  }
});

// `parsed(data)`: gets what the page's own JSON.parse gives, before the hook does.
function boot(cfg, early, parsed) {
  let nativeParse;
  const { win, errors } = bootPage({
    // The webOS 23 user agent in both runs.
    userAgent: UA.webos23,
    config: cfg,
    storage: { 'foxtended-sidebar-entries': LEARNT_SIDEBAR },
    consoleErrors: false,
    raf: 'none',
    setup: (w) => {
      // The first home screen, parsed by YouTube's page before the userScript ran.
      if (early) w.pendingEarlyBrowse = w.Promise.resolve({ response: w.JSON.parse(w.JSON.stringify(early)) });
    },
    fetch: () => Promise.reject(new Error('offline')),
    beforeEval: (w) => {
      nativeParse = w.JSON.parse;
      if (parsed) w.JSON.parse = (text, reviver) => parsed(nativeParse(text, reviver));
    }
  });
  return { win, errors, nativeParse };
}

const { t, run } = createReporter();
const tick = (win, ms = 0) => new Promise((r) => win.setTimeout(r, ms));
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' timed out')), ms))]);

async function responses() {
  const early = browse([tile('eeeeeeeeee1', 39000, true, 0), tile('eeeeeeeeee2', 39000, true, 3)]);
  const { win, errors, nativeParse } = boot(ALL_OFF, early);
  const P = (obj) => win.JSON.parse(win.JSON.stringify(obj));

  t('precondition: the hook is in place with every setting off', win.JSON.parse !== nativeParse);

  // Home: number and string delays, at the real depths (16 and 19) and at the
  // walk's limit, depth 40 (wrap 8).
  const home = P(browse([
    tile('aaaaaaaaaa1', 39000, true, 0), tile('aaaaaaaaaa2', '39000', true, 3),
    tile('aaaaaaaaaa3', 39000, true, 8), tile('aaaaaaaaaa4', 0, true, 1)
  ]));
  const h = commands(home);
  t('home: four commands found', h.length === 4, 'got ' + h.length);
  t('home: every autotransitionDelayMs is -1', h.length === 4 && h.every((c) => c.autotransitionDelayMs === -1),
    JSON.stringify(h.map((c) => c.autotransitionDelayMs)));
  t('home: every forceSeamlessAutotransition is false', h.length === 4 && h.every((c) => c.forceSeamlessAutotransition === false),
    JSON.stringify(h.map((c) => c.forceSeamlessAutotransition)));
  t('home: the fade-out is left to YouTube', h.length === 4 && h.every((c) => !('fadeoutDurationMs' in c)));
  t('home: the rest of each command is kept', h.length === 4 && h.every((c) =>
    c.durationMs === 40000 && c.delayMs === 3000 && c.blockAdoption === true && c.blockAdoptionFromWatch === true &&
    c.resumeVideo === true && c.playbackEndpoint.watchEndpoint.videoId.indexOf('aaaaaaaaaa') === 0),
  JSON.stringify(h[0]));

  // One level past the limit (depth 43): left as it is, the walk stops at 40.
  const deep = commands(P(browse([tile('dddddddddd1', 39000, true, 9)])));
  t('past the depth limit: left unchanged', deep.length === 1 && deep[0].autotransitionDelayMs === 39000 &&
    deep[0].forceSeamlessAutotransition === true, JSON.stringify(deep[0]));

  // A continuation (the next rows) goes through the same filter.
  const cont = P({
    responseContext: { _pad: pad }, continuationContents: {
      horizontalListContinuation: {
        items: [tile('cccccccccc1', 39000, true, 0)]
      }
    }
  });
  const c = commands(cont);
  t('continuation: the delay is -1 and the seamless flag false', c.length === 1 &&
    c[0].autotransitionDelayMs === -1 && c[0].forceSeamlessAutotransition === false, JSON.stringify(c[0]));

  // A playlist page (Watch Later): its rows lose the preview, which the TV
  // plays unseen behind the page. A focus command with more in it keeps the
  // rest.
  const row = (id) => Object.assign(tile(id, 39000, true, 0).tileRenderer, { onSelectCommand: { watchEndpoint: { videoId: id } } });
  const mixed = row('wwwwwwwwww3');
  mixed.onFocusCommand.logFocusCommand = { kept: true };
  const list = {
    playlistVideoListRenderer: {
      playlistId: 'WL',
      contents: [{ tileRenderer: row('wwwwwwwwww1') }, { tileRenderer: row('wwwwwwwwww2') }, { tileRenderer: mixed }]
    }
  };
  const twoColumn = { twoColumnRenderer: { leftColumn: { entityMetadataRenderer: {} }, rightColumn: list } };
  const wlRaw = {
    responseContext: { _pad: pad },
    contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: twoColumn } } } }
  };
  t('precondition: the playlist rows carry three preview commands', commands(wlRaw).length === 3);
  const wl = P(wlRaw);
  const rows = wl.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.twoColumnRenderer.rightColumn.playlistVideoListRenderer.contents;
  t('playlist page: no preview command is left', commands(wl).length === 0, JSON.stringify(commands(wl)).slice(0, 120));
  t('...the rows whose focus command was only the preview have none', !('onFocusCommand' in rows[0].tileRenderer) && !('onFocusCommand' in rows[1].tileRenderer));
  t('...a focus command with more in it keeps the rest', JSON.stringify(rows[2].tileRenderer.onFocusCommand) === '{"logFocusCommand":{"kept":true}}',
    JSON.stringify(rows[2].tileRenderer.onFocusCommand));
  t('...and each row still opens its video', rows.every((r, i) => r.tileRenderer.onSelectCommand.watchEndpoint.videoId === ['wwwwwwwwww1', 'wwwwwwwwww2', 'wwwwwwwwww3'][i]));
  const wlMore = P({
    responseContext: { _pad: pad }, continuationContents: {
      playlistVideoListContinuation: {
        contents: [{ tileRenderer: row('wwwwwwwwww4') }]
      }
    }
  });
  t('playlist continuation: its rows lose the preview too', commands(wlMore).length === 0 &&
    !('onFocusCommand' in wlMore.continuationContents.playlistVideoListContinuation.contents[0].tileRenderer));
  // A preview command without autotransitionDelayMs: the page is walked all the same.
  const bare = row('wwwwwwwwww5');
  delete bare.onFocusCommand.startInlinePlaybackCommand.autotransitionDelayMs;
  const bareRaw = {
    responseContext: { _pad: pad }, continuationContents: {
      playlistVideoListContinuation: {
        contents: [{ tileRenderer: bare }]
      }
    }
  };
  t('precondition: that row has a preview command and no autotransitionDelayMs',
    commands(bareRaw).length === 1 && !JSON.stringify(bareRaw).includes('autotransitionDelayMs'));
  t('playlist: a preview command without autotransitionDelayMs is dropped too',
    commands(P(bareRaw)).length === 0, JSON.stringify(commands(P(bareRaw))).slice(0, 120));

  // No seamless flag in the command: none is added.
  const noFlag = commands(P(browse([tile('nnnnnnnnnn1', 39000, undefined, 0)])));
  t('no seamless flag: the delay is -1 and no flag is added', noFlag.length === 1 &&
    noFlag[0].autotransitionDelayMs === -1 && !('forceSeamlessAutotransition' in noFlag[0]), JSON.stringify(noFlag[0]));

  // A seamless flag already false stays false (not set to anything else).
  const off = commands(P(browse([tile('ffffffffff1', 39000, false, 0)])));
  t('seamless flag already false: stays false', off.length === 1 && off[0].forceSeamlessAutotransition === false &&
    off[0].autotransitionDelayMs === -1, JSON.stringify(off[0]));

  // A channel page's header: the Play button loses its preview (and the focus
  // command, which held nothing else to do); it still opens its video. The
  // other button's focus command stays.
  const channel = P(channelPage('cccccccccc1'));
  const [play, other] = channel.header.tvSurfaceHeaderRenderer.content.channelHeaderRenderer.buttons.map((b) => b.buttonRenderer);
  t('channel header: the Play button gets no preview, nor a focus command left with only its logging',
    commands(channel).length === 0 && !('onFocusCommand' in play), JSON.stringify(play.onFocusCommand));
  t('...the button still opens its video', play.navigationEndpoint.watchEndpoint.videoId === 'cccccccccc1');
  t("...another button's focus command stays", JSON.stringify(other.onFocusCommand) === '{"updateEntityButtonDetailsCommand":{"selectedIndex":1}}',
    JSON.stringify(other.onFocusCommand));

  // Controls: a response without the field, and a stored value that is no response.
  const plain = browse([{ tileRenderer: { contentId: 'pppppppppp1', forceSeamlessAutotransition: true } }]);
  const parsedPlain = P(plain);
  t('control: a response without autotransitionDelayMs is unchanged',
    JSON.stringify(parsedPlain) === JSON.stringify(plain), JSON.stringify(parsedPlain).slice(0, 200));
  const stored = { _pad: pad, item: command('ssssssssss1', 39000, true) };
  const parsedStored = P(stored);
  t('control: an object that is no InnerTube response is unchanged',
    parsedStored.item.autotransitionDelayMs === 39000 && parsedStored.item.forceSeamlessAutotransition === true,
    JSON.stringify(parsedStored.item));

  // The first home screen, parsed before the hook: rewritten in place once the bundle runs.
  const earlyResponse = await withTimeout(win.pendingEarlyBrowse, 2000, 'early browse');
  for (let i = 0; i < 20 && commands(earlyResponse.response)[0]?.autotransitionDelayMs !== -1; i++) await tick(win, 10);
  const e = commands(earlyResponse.response);
  t('early browse: both commands rewritten', e.length === 2 &&
    e.every((x) => x.autotransitionDelayMs === -1 && x.forceSeamlessAutotransition === false), JSON.stringify(e));

  t('no page errors', errors.length === 0, errors.join(' | '));
}

async function mute() {
  // `page`: the page the preview opens as, the watch page or the Shorts page.
  const run = async (mute, page = 'WEB_PAGE_TYPE_WATCH') => {
    const { win, errors } = boot(Object.assign({}, ALL_OFF, { videoPreviews: mute ? 'muted' : 'sound' }));
    const video = win.document.createElement('video');
    win.document.body.appendChild(video);
    const fire = (type) => video.dispatchEvent(new win.Event(type));
    fire('playing');
    const afterPlaying = video.muted;
    // YouTube writes its own unmuted state back with a volume change.
    video.muted = false;
    fire('volumechange');
    const afterVolume = video.muted;
    // The volume changes the mute toggles queued run here, while the page is
    // still Home: after this only the page change can undo the mute.
    for (let i = 0; i < 3; i++) await tick(win, 0);
    const beforePage = video.muted;
    // The preview opened: on its page the mute is undone and stays undone.
    win.document.body.className = page;
    for (let i = 0; i < 20 && video.muted; i++) await tick(win, 5);
    const onPage = video.muted;
    video.muted = false;
    fire('volumechange');
    return { afterPlaying, afterVolume, beforePage, onPage, pageAfterVolume: video.muted, errors };
  };

  const on = await run(true);
  t('mute on: playing mutes the preview (precondition)', on.afterPlaying === true);
  t('mute on: a volume change that unmutes the preview mutes it again', on.afterVolume === true);
  t('mute on: ...and it is still muted once the queued volume changes ran (precondition)', on.beforePage === true);
  t('mute on: on the watch page the mute is undone', on.onPage === false);
  t('mute on: a volume change on the watch page leaves the sound on', on.pageAfterVolume === false);
  t('mute on: no page errors', on.errors.length === 0, on.errors.join(' | '));

  // A Short is no preview: on the Shorts page it plays with its sound.
  const shorts = await run(true, 'WEB_PAGE_TYPE_SHORTS');
  t('mute on, Shorts: the preview is muted first, also once the queued volume changes ran (precondition)',
    shorts.afterPlaying === true && shorts.afterVolume === true && shorts.beforePage === true);
  t('mute on, Shorts: on the Shorts page the mute is undone', shorts.onPage === false);
  t('mute on, Shorts: a volume change on the Shorts page leaves the sound on', shorts.pageAfterVolume === false);
  t('mute on, Shorts: no page errors', shorts.errors.length === 0, shorts.errors.join(' | '));

  const offRun = await run(false);
  t('control, With sound: playing leaves the sound on', offRun.afterPlaying === false);
  t('control, With sound: a volume change leaves the sound on', offRun.afterVolume === false);
  t('control, With sound: no page errors', offRun.errors.length === 0, offRun.errors.join(' | '));

  // Previews Off: one that YouTube starts on Home all the same is paused; a
  // video opened, on the watch or the Shorts page, plays.
  for (const [mode, page, want] of [['off', 'WEB_PAGE_TYPE_BROWSE', true], ['off', 'WEB_PAGE_TYPE_WATCH', false],
    ['off', 'WEB_PAGE_TYPE_SHORTS', false], ['sound', 'WEB_PAGE_TYPE_BROWSE', false]]) {
    for (const type of ['play', 'playing']) {
      const { win, errors } = boot(Object.assign({}, ALL_OFF, { videoPreviews: mode }));
      win.document.body.className = page;
      for (let i = 0; i < 5; i++) await tick(win, 5);
      const video = win.document.createElement('video');
      win.document.body.appendChild(video);
      let paused = false;
      Object.defineProperty(video, 'paused', { get: () => paused });
      video.pause = () => { paused = true; };
      video.dispatchEvent(new win.Event(type));
      t(`previews ${mode}, ${type} on ${page}: ${want ? 'paused' : 'plays on'}`, paused === want && errors.length === 0, errors.join(' | '));
      win.close();
    }
  }
}

// A Watch Later page whose rows carry a preview command each.
const playlistPage = (ids) => ({
  responseContext: { _pad: pad },
  contents: {
    tvBrowseRenderer: {
      content: {
        tvSurfaceContentRenderer: {
          content: {
            twoColumnRenderer: {
              rightColumn: { playlistVideoListRenderer: { playlistId: 'WL', contents: ids.map((id) => tile(id, 39000, true, 0)) } }
            }
          }
        }
      }
    }
  }
});

// What the walk goes into: not the long-press menus (onLongPressCommand, a
// lockup's onLongPress), which hold no preview but nearly half of a search
// answer's objects.
async function walk() {
  const menu = (id) => ({
    showMenuCommand: {
      contentId: id, menu: { menuRenderer: { items: [{ menuNavigationItemRenderer: { navigationEndpoint: { watchEndpoint: { videoId: id } } } }] } }
    }
  });
  const items = () => [
    { tileRenderer: { contentId: 'aaaaaaaaaa1', onSelectCommand: { watchEndpoint: { videoId: 'aaaaaaaaaa1' } }, onLongPressCommand: menu('aaaaaaaaaa1'), onFocusCommand: { startInlinePlaybackCommand: command('aaaaaaaaaa1', 39000, true) } } },
    null, 'text', 7, [[{ onFocusCommand: { startInlinePlaybackCommand: command('aaaaaaaaaa2', 39000, true) } }]], [], {},
    // A delay written as a text, and nothing else in the command that the walk looks for.
    { tileRenderer: { onLongPressCommand: null, onFocusCommand: { startInlinePlaybackCommand: { autotransitionDelayMs: '39000', forceSeamlessAutotransition: true } } } },
    {
      lockupViewModel: {
        contentId: 'aaaaaaaaaa4', rendererContext: {
          commandContext: { onLongPress: { innertubeCommand: menu('aaaaaaaaaa4') }, onTap: { innertubeCommand: { watchEndpoint: { videoId: 'aaaaaaaaaa4' } } } },
          focusContext: { onFocus: { innertubeCommand: { startInlinePlaybackCommand: command('aaaaaaaaaa4', 39000, true) } } }
        }
      }
    }
  ];
  // Each object says so when something goes through its keys.
  const seen = [];
  const watched = (node, name) => {
    if (!node || typeof node !== 'object') return node;
    for (const k of Object.keys(node)) watched(node[k], k);
    if (!Array.isArray(node)) Object.defineProperty(node, 'seen', { enumerable: true, configurable: true, get() { seen.push(name); return true; } });
    return node;
  };
  const { win, errors } = boot(ALL_OFF, null, (data) => (data && data.continuationContents ? watched(data, 'the answer') : data));
  const asked = {};
  for (const name of ['playlistVideoListRenderer', 'playlistVideoListContinuation', 'buttonRenderer', 'tvhtml5Style', 'blockAdoption', 'autotransitionDelayMs']) {
    Object.defineProperty(win.Object.prototype, name, { get() { asked[name] = (asked[name] || 0) + 1; return undefined; } });
  }
  // A guest's answer: the red bars (watched-bar.js) go through the tiles of the others once more.
  const guests = [{ params: [{ key: 'logged_in', value: '0' }] }];
  const got = win.JSON.parse(win.JSON.stringify({
    responseContext: { _pad: pad, serviceTrackingParams: guests }, frameworkUpdates: { entityBatchUpdate: { mutations: [] } }, continuationContents: { horizontalListContinuation: { items: items() } }
  }));
  const gone = seen.slice();
  const times = (...names) => names.map((name) => gone.filter((x) => x === name).length).join();
  t('the walk goes once through each preview command', times('startInlinePlaybackCommand') === '4', gone.join(' '));
  t('...and through all else that can hold one',
    times('the answer', 'frameworkUpdates', 'entityBatchUpdate', 'onSelectCommand', 'onTap', 'commandContext') === '1,1,1,1,1,1', gone.join(' '));
  t('...not through the long-press menus',
    times('onLongPressCommand', 'onLongPress', 'showMenuCommand', 'menuRenderer', 'navigationEndpoint') === '0,0,0,0,0', gone.join(' '));
  // A name asked of an object without it is looked up in what the object inherits, which is slow over the
  // thousands of objects of a response; counted here. Three of the preview commands have two of the names and
  // are asked for the others at each, the fourth has one. The one question more for a playlist's continuation
  // comes from the function that marks the rows of a playlist.
  t('the names it looks for are met among the keys: only the four preview commands are asked for the others',
    JSON.stringify(asked) === '{"playlistVideoListRenderer":7,"playlistVideoListContinuation":8,"buttonRenderer":7}', JSON.stringify(asked));
  // Null, text, numbers and lists in lists on the way change nothing in what comes out.
  const want = JSON.stringify(items(), (k, v) => (k === 'autotransitionDelayMs' ? -1 : k === 'forceSeamlessAutotransition' ? false : v));
  const out = JSON.stringify(got.continuationContents.horizontalListContinuation.items, (k, v) => (k === 'seen' ? undefined : v));
  t('...and each preview is stopped, past null, text and lists in lists', out === want, out.slice(0, 600));
  t('the walk: no page errors', errors.length === 0, errors.join(' | '));
}

// Previews Open the Video and Previews on Playlist Rows switched on.
async function switches() {
  for (const on of [false, true]) {
    // The other switches that want the walk are off: only the rows' effect is left.
    const { win, errors } = boot(Object.assign({}, ALL_OFF, { previewsOpenVideo: true, playlistPreviews: true, forceQuality: 'off' }));
    const row = setting(win, 'keepFocusedRowSize');
    t('focused row: the switch is there, off', !row.checked);
    if (on) row.set(true);
    const raw = browse([tile('aaaaaaaaaa1', 39000, true, 0), tile('aaaaaaaaaa2', 39000, true, 0), tile('aaaaaaaaaa3', 39000, true, 0)]);
    const list = (r) => r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer;
    for (const row of list(raw).contents) row.shelfRenderer.tvhtml5Style = { effects: { enlarge: true } };
    const more = { responseContext: { _pad: pad }, continuationContents: { sectionListContinuation: list(raw) } };
    const effects = (rows) => rows.map((r) => r.shelfRenderer.tvhtml5Style.effects.enlarge);
    const P = (obj) => win.JSON.parse(win.JSON.stringify(obj));
    const got = [...effects(list(P(raw)).contents), ...effects(P(more).continuationContents.sectionListContinuation.contents)];
    t(`focused row, switch ${on ? 'on: no row grows' : 'off: the rows grow as YouTube asks'}`,
      got.length === 4 && got.every((e) => e === !on), JSON.stringify(got));
    t(`focused row, switch ${on ? 'on' : 'off'}: no page errors`, errors.length === 0, errors.join(' | '));
  }
  const timers = (obj) => commands(obj).map((c) => [c.autotransitionDelayMs, c.forceSeamlessAutotransition]);
  {
    const { win, errors } = boot(Object.assign({}, ALL_OFF, { previewsOpenVideo: true, forceQuality: 'off' }));
    const P = (obj) => win.JSON.parse(win.JSON.stringify(obj));
    const home = timers(P(browse([tile('aaaaaaaaaa1', 39000, true, 0), tile('aaaaaaaaaa2', 39000, true, 3)])));
    t('opens the video, Force Max Quality off: the delay and the seamless flag stay',
      home.length === 2 && home.every(([d, s]) => d === 39000 && s === true), JSON.stringify(home));
    const wl = P(playlistPage(['wwwwwwwwww1']));
    t('opens the video, playlist rows off: the rows still lose the preview', commands(wl).length === 0,
      JSON.stringify(commands(wl)).slice(0, 120));
    const channel = P(channelPage('cccccccccc1'));
    t("opens the video: the channel header's Play button keeps its preview", commands(channel).length === 1 &&
      commands(channel)[0].delayMs === 3000 && !('autotransitionDelayMs' in commands(channel)[0]), JSON.stringify(commands(channel)));
    t('opens the video: no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    // A time chosen. A text for YouTube's own time counts as one; no time and none any more stay so.
    const { win, errors } = boot(Object.assign({}, ALL_OFF, { previewsOpenVideo: 5, playlistPreviews: true, forceQuality: 'off' }));
    const P = (obj) => win.JSON.parse(win.JSON.stringify(obj));
    const tiles = () => [tile('aaaaaaaaaa1', 39000, true, 0), tile('aaaaaaaaaa2', '39000', true, 3), tile('aaaaaaaaaa3', 0, true, 0), tile('aaaaaaaaaa4', -1, true, 0)];
    const want = '[[5000,true],[5000,true],[0,true],[-1,true]]';
    let got = JSON.stringify(timers(P(browse(tiles()))));
    t('5 s: each preview with a time opens its video after 5 s, without loading it again', got === want, got);
    const page = browse(tiles());
    page.responseContext.serviceTrackingParams = [{ service: 'GFEEDBACK', params: [{ key: 'browse_id', value: 'FEsubscriptions' }] }];
    got = JSON.stringify(timers(P(page)));
    t('5 s, on Subscriptions: the same', got === want, got);
    const channel = commands(P(channelPage('cccccccccc1')));
    t("5 s: the channel header's Play button keeps its preview, which gets no time", channel.length === 1 &&
      channel[0].delayMs === 3000 && !('autotransitionDelayMs' in channel[0]), JSON.stringify(channel));
    t('5 s: the row says so', setting(win, 'previewsOpenVideo').value === '5 s', setting(win, 'previewsOpenVideo').value);
    t('5 s: no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    const { win, errors } = boot(Object.assign({}, ALL_OFF, { previewsOpenVideo: 20, forceQuality: 'max' }));
    const got = commands(win.JSON.parse(win.JSON.stringify(browse([tile('aaaaaaaaaa1', 39000, true, 0)])))).map((c) => [c.autotransitionDelayMs, c.forceSeamlessAutotransition, c.fadeoutDurationMs]);
    t('20 s, Force Max Quality max: after 20 s, loaded again, no fade-out', JSON.stringify(got) === '[[20000,false,1]]', JSON.stringify(got));
    t('20 s: no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    const { win } = boot(Object.assign({}, ALL_OFF, { previewsOpenVideo: true }));
    t('stored as On before there were times: 40 s', setting(win, 'previewsOpenVideo').value === '40 s', setting(win, 'previewsOpenVideo').value);
  }
  for (const mode of ['max', 'up1080']) {
    const { win, errors } = boot(Object.assign({}, ALL_OFF, { previewsOpenVideo: true, forceQuality: mode }));
    const home = timers(win.JSON.parse(win.JSON.stringify(browse([tile('aaaaaaaaaa1', 39000, true, 0)]))));
    t(`opens the video, Force Max Quality ${mode}: the delay stays, the seamless flag goes`,
      home.length === 1 && home[0][0] === 39000 && home[0][1] === false, JSON.stringify(home));
    // YouTube's fade runs over the fadeoutDurationMs before the preview's end
    // (durationMs); the timer opens the video at autotransitionDelayMs.
    const fade = commands(win.JSON.parse(win.JSON.stringify(browse([tile('aaaaaaaaaa1', 39000, true, 0)]))))
      .map((c) => [c.fadeoutDurationMs, c.durationMs - c.fadeoutDurationMs > c.autotransitionDelayMs]);
    t(`opens the video, Force Max Quality ${mode}: the fade-out shrinks to 1 ms and starts after the open`,
      fade.length === 1 && fade[0][0] === 1 && fade[0][1] === true, JSON.stringify(fade));
    t(`opens the video, Force Max Quality ${mode}: no page errors`, errors.length === 0, errors.join(' | '));
  }
  {
    const { win, errors } = boot(Object.assign({}, ALL_OFF, { playlistPreviews: true }));
    const wl = win.JSON.parse(win.JSON.stringify(playlistPage(['wwwwwwwwww1', 'wwwwwwwwww2'])));
    const c = commands(wl);
    t('playlist rows on: each row keeps its preview command', c.length === 2 &&
      c.every((x, i) => x.playbackEndpoint.watchEndpoint.videoId === 'wwwwwwwwww' + (i + 1)), JSON.stringify(c).slice(0, 160));
    t('playlist rows on, opening off: their timers are still stopped',
      c.length === 2 && c.every((x) => x.autotransitionDelayMs === -1 && x.forceSeamlessAutotransition === false), JSON.stringify(timers(wl)));
    t('playlist rows on: no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    // Both on, Force Max Quality and the hand-over off: nothing to walk for.
    const { win, errors } = boot(Object.assign({}, ALL_OFF, { playlistPreviews: true, previewsOpenVideo: true, forceQuality: 'off' }));
    const raw = playlistPage(['wwwwwwwwww1']);
    raw.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.twoColumnRenderer.leftColumn = shelves([
      tile('aaaaaaaaaa1', 39000, true, 0), tile('aaaaaaaaaa2', 39000, true, 0), tile('aaaaaaaaaa3', 39000, true, 0)]);
    const parsed = win.JSON.parse(win.JSON.stringify(raw));
    t('both on: the response is left as it came', JSON.stringify(parsed) === JSON.stringify(raw),
      JSON.stringify(timers(parsed)));
    t('both on: no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    // Switched in the panel: the next response follows.
    const { win, errors } = boot(Object.assign({}, ALL_OFF, { forceQuality: 'off' }));
    const P = (obj) => win.JSON.parse(win.JSON.stringify(obj));
    const open = setting(win, 'previewsOpenVideo'), rows = setting(win, 'playlistPreviews');
    t('settings: both are there, off', open.value === 'Off' && !rows.checked, open.value);
    const times = open.list().map((line) => line.name).join();
    t('settings, Preview opens the video: the times', times === 'Off,5 s,10 s,20 s,30 s,40 s', times);
    {
      open.pick('40 s');
      rows.click();
      const home = timers(P(browse([tile('aaaaaaaaaa1', 39000, true, 0)])));
      t('settings, switched on: the next preview keeps its timer', home.length === 1 && home[0][0] === 39000 && home[0][1] === true,
        JSON.stringify(home));
      t('settings, switched on: the next playlist page keeps its rows\' previews', commands(P(playlistPage(['wwwwwwwwww1']))).length === 1);
      const stored = () => win.JSON.parse(win.localStorage.getItem('foxtended-configuration')).previewsOpenVideo;
      // The settings are stored a moment after a change.
      t("settings, 40 s: stored as YouTube's own time", await until(() => stored() === true), String(stored()));
      open.pick('10 s');
      const ten = timers(P(browse([tile('aaaaaaaaaa1', 39000, true, 0)])));
      t('settings, 10 s: stored as a number, the next preview has it', await until(() => stored() === 10) && JSON.stringify(ten) === '[[10000,true]]', `${stored()} ${JSON.stringify(ten)}`);
      open.pick('Off');
      rows.click();
      const off = timers(P(browse([tile('aaaaaaaaaa1', 39000, true, 0)])));
      t('settings, switched off again: the timer is stopped', off.length === 1 && off[0][0] === -1 && off[0][1] === false, JSON.stringify(off));
      t('settings, switched off again: the rows lose the preview', commands(P(playlistPage(['wwwwwwwwww1']))).length === 0);
    }
    t('settings: no page errors', errors.length === 0, errors.join(' | '));
  }
}

run(async () => {
  await responses();
  await walk();
  await switches();
  await mute();
});
