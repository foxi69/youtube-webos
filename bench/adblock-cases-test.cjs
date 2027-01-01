/**
 * The JSON.parse filter (adblock.js) on the response shapes and settings the
 * other tests leave out: the Shorts player's own ads, the fallback search in a
 * large response of no known shape, watch-next pages, older video renderers,
 * Prefer Original Audio by the formats' xtags, the legacy emoji fix on
 * attributed text, the telemetry XHR block, and Ad Blocking and Tracking Block
 * switched off and on in the panel.
 *
 *   node bench/adblock-cases-test.cjs <bundle> [legacy|modern]
 *
 * Legacy runs as webOS 3, where the emoji fix is on; modern as webOS 23, where
 * it must change nothing.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, wait, stepTime, setting } = require('./harness.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();
const code = readBundle();

const pad = 'z'.repeat(600); // over the filter's 200-byte gate
const OPEN = '​', CLOSE = '‌';
const SMILE = '😀';

const { t, run } = createReporter();
stepTime();

const tile = (id, extra = {}) => ({
  tileRenderer: Object.assign({
    style: 'TILE_STYLE_YTLR_DEFAULT', contentId: id,
    onSelectCommand: { watchEndpoint: { videoId: id } }
  }, extra)
});
const ad = () => ({ adSlotRenderer: { id: 'ad' } });
const ids = (items) => (items || []).map((i) => (i.tileRenderer ? i.tileRenderer.contentId : Object.keys(i)[0])).join(',');
const shelf = (items) => ({ shelfRenderer: { content: { horizontalListRenderer: { items } } } });
const xtags = (text) => Buffer.from(text, 'latin1').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** A video dubbed into German, which plays by itself; the original is English. */
const audioFormats = () => [
  { itag: 137, mimeType: 'video/mp4' },
  { itag: 140, audioTrack: { id: 'en.4', audioIsDefault: false }, xtags: xtags('\n\u0015\n\u0005acont\u0012\boriginal') },
  { itag: 251, audioTrack: { id: 'en.4', audioIsDefault: false } },
  { itag: 141, audioTrack: { id: 'de.3', audioIsDefault: true }, xtags: xtags('\n\u0013\n\u0005acont\u0012\u0006dubbed') },
  { itag: 249, audioTrack: { id: 'fr.3', audioIsDefault: false }, xtags: '%%%not-base64' },
  null
];

function boot(cfg = {}, opts = {}) {
  // The TV's XMLHttpRequest, recording what it is asked.
  const xhr = [];
  const XHR = class XMLHttpRequest {
    open(...args) { xhr.push(['open'].concat(args)); }
    send(...args) { xhr.push(['send'].concat(args)); }
    setRequestHeader() { } getResponseHeader() { return null; } addEventListener() { }
  };
  const { win, doc, errors, evaluate } = bootPage({
    code,
    bodyClass: opts.page || 'WEB_PAGE_TYPE_BROWSE',
    url: 'https://www.youtube.com/tv#/',
    ignoreNavigation: true,
    storage: opts.storage,
    xhr: XHR,
    config: Object.assign({
      enableAdBlock: true, enableTrackingBlock: true, removeGlobalShorts: true, removeLiveVideos: true,
      removeUpcomingVideos: true, removeMembersOnly: true, hideEndcards: true, enableAutoLogin: true,
      subtitlesAtStart: 'off', forceOriginalAudio: true, enableLegacyEmojiFix: true,
      enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableDeArrow: false,
      thumbnailQuality: 'off', checkForUpdates: false, showWhatsNew: false
    }, cfg),
    fetch: 'pending',
    // jsdom has none. Only an empty Blob gets the address the checks below look for.
    setup: (w) => { w.URL.createObjectURL = (b) => (b instanceof w.Blob && b.size === 0 ? 'blob:empty' : 'blob:other'); },
    evaluate: false
  });
  // The page's own JSON.stringify, before the bundle wraps it.
  const NS = win.JSON.stringify;
  evaluate();
  const P = (obj) => win.JSON.parse(NS(obj));
  return { win, doc, errors, xhr, P, XHR: win.XMLHttpRequest };
}

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;
  const env = boot({ blockedKeywords: ['  SPOILER ', 7, '', null], blockedChannels: 'not a list' });
  await wait(30);
  const { P } = env;

  // ---- The Shorts player's sequence ----
  {
    const r = P({
      responseContext: { _pad: pad }, entries: [
        { command: { reelWatchEndpoint: { videoId: 'short000001' } } },
        { command: { reelWatchEndpoint: { videoId: 'adshort0001', adClientParams: { isAd: 'true' } } } },
        { command: { reelWatchEndpoint: { videoId: 'adshort0002', adClientParams: { isAd: true } } } },
        { command: { reelWatchEndpoint: { videoId: 'adshort0003', videoType: 'REEL_VIDEO_TYPE_AD' } } },
        { command: { reelWatchEndpoint: { videoId: 'short000002' } } }
      ]
    });
    t(n('Shorts sequence: the ads among the Shorts go, the Shorts stay'),
      r.entries.map((e) => e.command.reelWatchEndpoint.videoId).join() === 'short000001,short000002',
      JSON.stringify(r.entries.map((e) => e.command.reelWatchEndpoint.videoId)));
    const notList = P({ responseContext: { _pad: pad }, entries: { adSlotRenderer: {} } });
    t(n('entries that are no list: left as sent'), !!notList.entries.adSlotRenderer);
  }

  // ---- ...with AI videos on Hidden ----
  {
    const entry = (videoId, extra) => ({ command: { reelWatchEndpoint: Object.assign({ videoId }, extra) } });
    const known = ['aishort0001', 'aishort0002'].map((id) => id + ':' + Math.round(Date.now() / 864e5 + 1)).join();
    const seq = (cfg) => {
      const ai = boot(cfg, { storage: { 'foxtended-ai-videos': known } });
      return (...entries) => ai.P({ responseContext: { _pad: pad }, entries }).entries;
    };
    const names = (entries) => entries.map((e) => (e && e.command ? e.command.reelWatchEndpoint.videoId : JSON.stringify(e))).join();
    const hidden = seq({ aiVideos: 'remove', hideDuplicateVideos: true });
    const list = () => [null, entry('aishort0001'), entry('short000001'), entry('aishort0002'), entry('short000002')];
    let got = names(hidden(...list())) + ' / ' + names(seq({ aiVideos: 'mark' })(...list()));
    t(n('Shorts sequence: those known as AI go with AI videos on Hidden, not on Marked'),
      got === 'null,short000001,short000002 / null,aishort0001,short000001,aishort0002,short000002', got);
    // The player goes on to a Short it has, and asks for more after that.
    const reelAd = () => entry('adshort0001', { videoType: 'REEL_VIDEO_TYPE_AD' });
    const smile = Object.assign(entry('aishort0002'), { title: { simpleText: 'Hi ' + SMILE } });
    const alone = hidden({ adSlotRenderer: {} }, reelAd(), smile, entry('aishort0001'));
    const texts = alone.map(({ title }) => title && (title.simpleText || title.runs.map((run) => run.text).join('')));
    got = names(alone) + ' ' + texts + ' / ' + names(hidden(reelAd(), { adSlotRenderer: {} }));
    t(n('...the first stays where all would go, and never an ad'),
      got === 'aishort0002 Hi ' + (modern ? SMILE : OPEN + SMILE + CLOSE) + ' / ', got);
    // Repeated videos counts them now too: within one answer alone.
    got = names(hidden(entry('short000001'), entry('short000003'), entry('short000001')));
    t(n('Shorts sequence: a Short twice in one answer comes once with Repeated videos on Hidden, one of an answer before stays'), got === 'short000001,short000003', got);
  }

  // ---- Feed filter lists with junk in them ----
  {
    const r = P({
      responseContext: { _pad: pad }, contents: {
        sectionListRenderer: {
          contents: [shelf([
            tile('keepme00001', { metadata: { tileMetadataRenderer: { title: { simpleText: 'A cooking video' } } } }),
            tile('spoiler0001', { metadata: { tileMetadataRenderer: { title: { simpleText: 'Big Spoiler inside' } } } })
          ])]
        }
      }
    });
    const items = r.contents.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items;
    t(n('a blocked-words list with blanks and non-words: the words in it still apply, trimmed and in any case'),
      ids(items) === 'keepme00001', ids(items));
  }

  // ---- A large response of no known shape: the fallback search ----
  {
    const big = 'b'.repeat(11000);
    const r = P({
      responseContext: { _pad: big }, wrapper: {
        sectionListRenderer: { contents: [shelf([ad(), tile('fbshelf0001')]), { adSlotRenderer: {} }] },
        gridRenderer: { items: [ad(), tile('fbgrid00001'), tile('fbshort0001', { style: 'TILE_STYLE_YTLR_SHORTS' })] },
        inner: {
          gridContinuation: { items: [tile('fbgcont0001'), ad()] },
          sectionListContinuation: { contents: [shelf([tile('fbscont0001'), ad()])] },
          pivot: { sectionListRenderer: { contents: [shelf([ad(), tile('fbpivot0001')])] } },
          playerOverlayRenderer: { timelyActionRenderers: [{ qr: 1 }], other: 1 }
        }
      }, adPlacements: [{ ad: 1 }], endscreen: { cards: [] }
    });
    const w = r.wrapper;
    t(n('fallback: the section list\'s shelf and bare ad filtered'),
      w.sectionListRenderer.contents.length === 1 && ids(w.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items) === 'fbshelf0001',
      JSON.stringify(w.sectionListRenderer.contents).slice(0, 200));
    t(n('fallback: a grid\'s ad and Short removed'), ids(w.gridRenderer.items) === 'fbgrid00001', ids(w.gridRenderer.items));
    t(n('fallback: grid and section continuations filtered'), ids(w.inner.gridContinuation.items) === 'fbgcont0001' &&
      ids(w.inner.sectionListContinuation.contents[0].shelfRenderer.content.horizontalListRenderer.items) === 'fbscont0001');
    t(n('fallback: the videos beside the player filtered'),
      ids(w.inner.pivot.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items) === 'fbpivot0001');
    t(n('fallback: the QR codes over the player removed, the overlay kept'),
      !w.inner.playerOverlayRenderer.timelyActionRenderers && w.inner.playerOverlayRenderer.other === 1);
    t(n('fallback: the player ads and the endscreen go'), r.adPlacements.length === 0 && !r.endscreen);
  }
  {
    // A nested entries list.
    const r = P({ responseContext: { _pad: 'b'.repeat(11000) }, wrapper: { inner: { entries: [ad(), tile('fbentry0001')] } } });
    t(n('fallback: a nested entries list filtered'), ids(r.wrapper.inner.entries) === 'fbentry0001', ids(r.wrapper.inner.entries));
  }
  {
    // ...with a list higher up: a list's own entries() is no entries list.
    const r = P({
      responseContext: { _pad: 'b'.repeat(11000) }, list: [1, 2],
      wrapper: { inner: { entries: [ad(), tile('fbentry0002')] } }
    });
    t(n('fallback: a nested entries list filtered with a list above it'), ids(r.wrapper.inner.entries) === 'fbentry0002',
      ids(r.wrapper.inner.entries));
  }
  {
    // Under 4 kB with no known shape: only the guide entries are looked at.
    const r = P({ responseContext: { _pad: pad }, wrapper: { gridRenderer: { items: [ad(), tile('smallgrid01')] } } });
    t(n('a small response of no known shape is left alone'), r.wrapper.gridRenderer.items.length === 2);
  }

  // ---- Answers without their indents, and with them ----
  {
    // YouTube sends its answers indented; the app asks for them without the
    // indents (player-animation.js). The limits on the length must let the same
    // answers through.
    const unknown = () => ({
      responseContext: { visitorData: 'Cgt2aXNpdG9y' },
      wrapper: { inner: { inner: { gridRenderer: { items: [ad()].concat(Array.from({ length: 30 }, (_, i) => tile('compact' + (1000 + i)))) } } } }
    });
    const items = (r) => r.wrapper.inner.inner.gridRenderer.items;
    const compact = JSON.stringify(unknown());
    const indented = JSON.stringify(unknown(), null, 2);
    const left = [compact, indented].map((text) => ids(items(env.win.JSON.parse(text))));
    t(n('fallback: precondition, an answer over 10,000 characters only with its indents'),
      compact.length < 4500 && indented.length > 10000, compact.length + ' / ' + indented.length);
    t(n('fallback: its ad goes with the indents and without'), left[0] === left[1] &&
      left[0] === ids(items(unknown()).slice(1)), left.map((x) => x.slice(0, 60)).join(' / '));
  }

  // ---- Ad Blocking the only filter: the videos beside the player too ----
  {
    const { P: P2 } = boot({
      removeGlobalShorts: false, removeLiveVideos: false, removeUpcomingVideos: false,
      removeMembersOnly: false, enableLegacyEmojiFix: false
    });
    const r = P2({
      responseContext: { _pad: pad },
      contents: { singleColumnWatchNextResults: { pivot: { sectionListRenderer: { contents: [shelf([ad(), tile('onlyad00001')])] } } } }
    });
    const items = r.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items;
    t(n('only Ad Blocking on: the ad beside the player goes'), ids(items) === 'onlyad00001', ids(items));
  }

  // ---- A watch-next page with a continuation and actions beside it ----
  {
    const r = P({
      responseContext: { _pad: pad },
      contents: {
        singleColumnWatchNextResults: {
          results: { title: { simpleText: 'Party ' + SMILE } },
          pivot: {
            sectionListRenderer: {
              contents: [shelf([
                { compactVideoRenderer: { videoId: 'upcoming001', upcomingEventData: { startTime: '1' } } },
                { videoRenderer: { videoId: 'members0001', badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_MEMBERS_ONLY' } }] } },
                { gridVideoRenderer: { videoId: 'upcoming002', badges: [{ metadataBadgeRenderer: { style: 'UPCOMING' } }] } },
                { videoRenderer: { videoId: 'plain000001', badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_VERIFIED' } }, null] } }
              ])]
            }
          }
        }
      },
      playerOverlays: { playerOverlayRenderer: { title: { runs: [{ text: 'Overlay ' + SMILE }] } } },
      engagementPanels: [{ panel: { header: { simpleText: 'Panel ' + SMILE } } }],
      continuationContents: { gridContinuation: { items: [ad(), tile('nextcont001')] } },
      onResponseReceivedActions: [null, { appendContinuationItemsAction: { continuationItems: [tile('nextact0001'), ad()] } }],
      onResponseReceivedEndpoints: [{ reloadContinuationItemsCommand: { continuationItems: [ad(), tile('nextend0001')] } }]
    });
    const pivot = r.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items;
    t(n('beside the player: an upcoming video, a members-only one and an upcoming premiere of the older renderers go'),
      pivot.length === 1 && pivot[0].videoRenderer.videoId === 'plain000001', JSON.stringify(pivot.map((i) => Object.keys(i)[0])));
    t(n('a continuation beside the page is filtered'), ids(r.continuationContents.gridContinuation.items) === 'nextcont001');
    t(n('received actions and endpoints beside the page are filtered'),
      ids(r.onResponseReceivedActions[1].appendContinuationItemsAction.continuationItems) === 'nextact0001' &&
      ids(r.onResponseReceivedEndpoints[0].reloadContinuationItemsCommand.continuationItems) === 'nextend0001' &&
      r.onResponseReceivedActions[0] === null);
    const title = r.contents.singleColumnWatchNextResults.results.title;
    const overlay = r.playerOverlays.playerOverlayRenderer.title.runs;
    const panelHeader = r.engagementPanels[0].panel.header;
    if (modern) {
      t(n('webOS 23: the emoji in the watch page are left as they are'), title.simpleText === 'Party ' + SMILE &&
        overlay[0].text === 'Overlay ' + SMILE && panelHeader.simpleText === 'Panel ' + SMILE);
    } else {
      t(n('webOS 3: the emoji in the title, the overlay and the side panels are wrapped'),
        !!title.runs && title.runs[1].text === OPEN + SMILE + CLOSE &&
        overlay[1] && overlay[1].text === OPEN + SMILE + CLOSE &&
        !!panelHeader.runs && panelHeader.runs[1].text === OPEN + SMILE + CLOSE,
        JSON.stringify([title, overlay, panelHeader]));
    }
  }

  // ---- Promo shelves and video ad tiles ----
  {
    const home = () => ({
      responseContext: { _pad: pad },
      contents: {
        tvBrowseRenderer: {
          content: {
            tvSurfaceContentRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    { promoShelfRenderer: {} },
                    shelf([tile('video000001'), tile('adtile00001', { contentType: 'TILE_CONTENT_TYPE_VIDEO_AD' })])
                  ]
                }
              }
            }
          }
        }
      }
    });
    const rows = (r) => r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents;
    const row = (x) => ids(x.shelfRenderer?.content.horizontalListRenderer.items);
    const on = rows(P(home()));
    const off = rows(boot({ enableAdBlock: false }).P(home()));
    t(n('a promo shelf and a video ad tile: both go, the video stays'), on.length === 1 && row(on[0]) === 'video000001', JSON.stringify(on));
    t(n('...with Ad Blocking off both stay'), off.length === 2 && !!off[0]?.promoShelfRenderer && row(off[1]) === 'video000001,adtile00001', JSON.stringify(off));
    // Nothing else in the response to filter: each one alone has to be found.
    const only = (keep) => { const r = home(); const list = rows(r); list.splice(keep ? 0 : 1, 1); return rows(P(r)); };
    t(n('a promo shelf alone goes'), only(0).length === 0, JSON.stringify(only(0)));
    t(n('a video ad tile alone goes'), row(only(1)[0]) === 'video000001', JSON.stringify(only(1)));
  }

  // ---- Hide the Ask, Super Thanks and Shopping Buttons ----
  {
    const TYPE = 'TRANSPORT_CONTROLS_BUTTON_TYPE_';
    const next = (renderer) => ({
      responseContext: { _pad: pad },
      contents: { singleColumnWatchNextResults: { results: {} } },
      playerOverlays: { playerOverlayRenderer: { transportControls: { transportControlsRenderer: renderer } } }
    });
    const full = () => next({ engagementActions: ['LIKE_BUTTON', 'YOUCHAT_BUTTON', 'SUPER_THANKS', 'COMMENTS', 'SHOPPING'].map((x) => ({ type: TYPE + x, button: {} })) });
    const types = (r) => r.playerOverlays.playerOverlayRenderer.transportControls.transportControlsRenderer.engagementActions
      .map((x) => x.type.slice(TYPE.length)).join();
    const on = boot({ hidePromoButtons: true });
    const alone = boot({ hidePromoButtons: true, enableAdBlock: false, hideEndcards: false, forceOriginalAudio: false, enableLegacyEmojiFix: false, subtitlesAtStart: 'youtube' });
    t(n('promo buttons, on: only Ask, Super Thanks and Shopping go'), types(on.P(full())) === 'LIKE_BUTTON,COMMENTS', types(on.P(full())));
    t(n('promo buttons, on with Ad Blocking off: the same'), types(alone.P(full())) === 'LIKE_BUTTON,COMMENTS', types(alone.P(full())));
    // A webOS 26 TV, signed in, gets the row at the top of the response.
    const { playerOverlays, ...onTv } = full();
    onTv.transportControls = playerOverlays.playerOverlayRenderer.transportControls;
    const tv = on.P(onTv).transportControls.transportControlsRenderer.engagementActions.map((x) => x.type.slice(TYPE.length)).join();
    t(n('promo buttons, the row at the top of the response: the same'), tv === 'LIKE_BUTTON,COMMENTS', tv);
    // Signed out, the whole row comes in one list, `buttons`.
    const { engagementActions } = playerOverlays.playerOverlayRenderer.transportControls.transportControlsRenderer;
    const one = on.P({ ...onTv, transportControls: { transportControlsRenderer: { buttons: engagementActions } } })
      .transportControls.transportControlsRenderer.buttons.map((x) => x.type.slice(TYPE.length)).join();
    t(n('promo buttons, the row in one list: the same'), one === 'LIKE_BUTTON,COMMENTS', one);
    t(n('promo buttons, off (the default): all stay'), types(P(full())).split(',').length === 5, types(P(full())));
    const sent = [next({ engagementActions: { type: TYPE + 'SHOPPING' } }), next({ otherActions: [] }), next({ engagementActions: [null, { type: TYPE + 'SHOPPING' }] })];
    const got = sent.map((x) => on.P(x).playerOverlays.playerOverlayRenderer.transportControls.transportControlsRenderer);
    t(n('promo buttons: a list that is none, none at all or with a gap in it is no trouble'),
      got[0].engagementActions.type === TYPE + 'SHOPPING' && Array.isArray(got[1].otherActions) &&
      got[2].engagementActions.length === 1 && got[2].engagementActions[0] === null && on.errors.length === 0,
      JSON.stringify(got) + on.errors.join(' | '));
    setting(on.win, 'hidePromoButtons').set(false);
    t(n('promo buttons, switched off in the panel: they stay from the next video'), types(on.P(full())).split(',').length === 5);
  }

  // ---- Live chat: Hidden ----
  {
    // A live stream's watch page: the chat in a field of its own, its button between Like and Save. One whose
    // owner has the chat off comes without the two.
    const TYPE = 'TRANSPORT_CONTROLS_BUTTON_TYPE_';
    const stream = (list = ['LIKE_BUTTON', 'LIVE_CHAT_BUTTON', 'ADD_TO_PLAYLIST'], holder = 'engagementActions') => ({
      responseContext: { _pad: pad },
      contents: { singleColumnWatchNextResults: {
        results: { results: { contents: [] } }, autoplay: { autoplay: { sets: [] } }, pivot: { sectionListRenderer: { contents: [shelf([tile('next0000001')])] } },
        conversationBar: { liveChatRenderer: { continuations: [{ reloadContinuationData: { continuation: 'chat' } }], initialDisplayState: 'LIVE_CHAT_DISPLAY_STATE_EXPANDED' } }
      } },
      currentVideoEndpoint: { watchEndpoint: { videoId: 'stream00001' } },
      playerOverlays: { playerOverlayRenderer: { liveIndicatorText: { runs: [{ text: 'LIVE' }] } } },
      transportControls: { transportControlsRenderer: { promotedActions: [{ type: TYPE + 'SUBSCRIBE' }], [holder]: list.map((x) => ({ type: TYPE + x, button: {} })) } }
    });
    const seen = (r) => {
      const { transportControls: { transportControlsRenderer: { promotedActions, engagementActions, buttons } } } = r;
      return Object.keys(r.contents.singleColumnWatchNextResults).join() + ' / ' +
        promotedActions.concat(engagementActions || buttons).map((x) => x.type.slice(TYPE.length)).join();
    };
    const ON = 'results,autoplay,pivot / SUBSCRIBE,LIKE_BUTTON,ADD_TO_PLAYLIST';
    const OFF = 'results,autoplay,pivot,conversationBar / SUBSCRIBE,LIKE_BUTTON,LIVE_CHAT_BUTTON,ADD_TO_PLAYLIST';
    t(n('live chat, shown (the default): a stream comes with its chat and the button for it'), seen(P(stream())) === OFF, seen(P(stream())));
    const on = boot({ hideLiveChat: true });
    t(n('live chat, hidden: both go, and nothing else'), seen(on.P(stream())) === ON, seen(on.P(stream())));
    const one = seen(on.P(stream(undefined, 'buttons')));
    t(n('...with the row in one list, as for a guest\'s video, too'), one === ON, one);
    // The one setting that is on: nothing else asks for the watch page's answer.
    const alone = boot({ hideLiveChat: true, enableAdBlock: false, hideEndcards: false, forceOriginalAudio: false, enableAutoLogin: false,
      enableLegacyEmojiFix: false, subtitlesAtStart: 'youtube', removeUpscaledFormats: false });
    t(n('live chat, hidden with every other filter off: the same'), seen(alone.P(stream())) === ON, seen(alone.P(stream())));
    const video = () => { const r = stream(['LIKE_BUTTON', 'COMMENTS', 'ADD_TO_PLAYLIST']); delete r.contents.singleColumnWatchNextResults.conversationBar; return r; };
    t(n('live chat, hidden: a video with none stays as it is'), seen(on.P(video())) === 'results,autoplay,pivot / SUBSCRIBE,LIKE_BUTTON,COMMENTS,ADD_TO_PLAYLIST', seen(on.P(video())));
    const other = stream(['LIKE_BUTTON', 'ADD_TO_PLAYLIST']);
    other.contents.singleColumnWatchNextResults.conversationBar = { someOtherRenderer: {} };
    t(n('...nor does a bar with something else in it go'), seen(on.P(other)) === OFF.replace('LIVE_CHAT_BUTTON,', ''), seen(on.P(other)));
    // The player's own answer has no page: what is taken out of it still is.
    const asked = on.P({ responseContext: { _pad: pad }, playabilityStatus: { status: 'OK' }, videoDetails: { videoId: 'stream00001' }, streamingData: { adaptiveFormats: [] }, messages: [{ youThereRenderer: {} }, { mealbarPromoRenderer: {} }] });
    t(n('live chat, hidden: the player\'s answer loses "Are you still watching?" as before'), JSON.stringify(asked.messages) === '[{"mealbarPromoRenderer":{}}]', JSON.stringify(asked.messages));
    // Only one of the two: each goes where it is.
    const bare = stream();
    delete bare.transportControls;
    delete bare.currentVideoEndpoint;
    t(n('live chat, hidden: an answer without the row of buttons loses the chat'), !('conversationBar' in on.P(bare).contents.singleColumnWatchNextResults));
    const button = stream();
    delete button.contents.singleColumnWatchNextResults.conversationBar;
    t(n('...and one without the chat its button'), seen(on.P(button)) === ON, seen(on.P(button)));
    const none = stream();
    none.contents.singleColumnWatchNextResults = null;
    t(n('...and one whose page is null its button too'), JSON.stringify(on.P(none).transportControls) === JSON.stringify(stream(['LIKE_BUTTON', 'ADD_TO_PLAYLIST']).transportControls));
    t(n('live chat: no page errors'), on.errors.length === 0 && alone.errors.length === 0, on.errors.concat(alone.errors).join(' | '));
    t(n('live chat: its row reads Hidden'), setting(on.win, 'hideLiveChat').value === 'Hidden', setting(on.win, 'hideLiveChat').value);
    setting(on.win, 'hideLiveChat').set(false);
    t(n('live chat, switched back to Shown in the settings: there again from the next stream'), seen(on.P(stream())) === OFF, seen(on.P(stream())));
  }

  // ---- The tiles at the foot of a channel, each a page of its own ----
  {
    // Only the icon tells these tiles apart in every language.
    const pageTile = (title, iconType, params, lines = [{ lineRenderer: { items: [{ lineItemRenderer: { icon: { iconType } } }] } }]) => ({ tileRenderer: {
      style: 'TILE_STYLE_YTLR_WORMHOLE_RECTANGULAR', contentType: 'TILE_CONTENT_TYPE_CHANNEL', contentId: 'UCchannel',
      header: { tileHeaderRenderer: { thumbnailOverlays: [{ tileMetadataRenderer: { title: { simpleText: title }, lines } }] } },
      onSelectCommand: { browseEndpoint: { browseId: 'UCchannel', params } }
    } });
    const answer = () => ({ responseContext: { _pad: pad }, contents: { sectionListRenderer: { contents: [{ shelfRenderer: {
      hideHeader: true, tvhtml5ShelfRendererType: 'TVHTML5_SHELF_RENDERER_TYPE_WORMHOLES', content: { horizontalListRenderer: { items: [
        pageTile('Videók', 'MY_VIDEOS', '8gYHEgVqAIABAg%3D%3D'), pageTile('Rövidek', 'YOUTUBE_SHORTS_FILL_24', '8gYHEgVyAIABAg%3D%3D'),
        pageTile('Élő', 'LIVE', '8gYHEgVKAIABAg%3D%3D'), pageTile('Lejátszási listák', 'PLAYLISTS', '8gYLEgliBAoCEGiAAQI%3D'),
        pageTile('Ikon nélkül', '', '', [null]), pageTile('Sor nélkül', '', '', null)
      ] } }
    } }] } } });
    const titles = (r) => r.contents.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items
      .map((x) => x.tileRenderer.header.tileHeaderRenderer.thumbnailOverlays[0].tileMetadataRenderer.title.simpleText).join();
    const got = `${titles(P(answer()))} / ${titles(boot({ removeGlobalShorts: false }).P(answer()))}`;
    t(n('Shorts hidden: the tile of a channel that opens its Shorts goes too, the others stay; all stay with Shorts shown'),
      got === 'Videók,Élő,Lejátszási listák,Ikon nélkül,Sor nélkül / Videók,Rövidek,Élő,Lejátszási listák,Ikon nélkül,Sor nélkül' && env.errors.length === 0,
      got + ' ' + env.errors.join(' | '));
  }

  // ---- The "Most relevant" row, by its place ----
  {
    const text = (s) => ({ runs: [{ text: s }] });
    const lockupHeader = (title) => ({ shelfHeaderRenderer: { avatarLockup: { avatarLockupRenderer: { title: text(title) } } } });
    // A row of videos: its header, or none, and its type.
    const row = (list, headerRenderer, type) => {
      const r = shelf(list.map((id) => tile(id)));
      Object.assign(r.shelfRenderer, headerRenderer && { headerRenderer }, type && { tvhtml5ShelfRendererType: type });
      return r;
    };
    const named = (id) => ({ _pad: pad, serviceTrackingParams: [{ service: 'GFEEDBACK', params: [{ key: 'browse_id', value: id }] }] });
    const surface = (contents) => ({ tvSurfaceContentRenderer: { content: { sectionListRenderer: { contents } } } });
    const left = (list) => list.map((r) => ids(r.shelfRenderer?.content.horizontalListRenderer?.items || r.shelfRenderer?.content.gridRenderer.items || [r])).join(' | ');
    // Subscriptions as it comes: a tab for all, then one for each channel, filled when it is opened.
    const later = { tvSurfaceContentRenderer: { continuation: { reloadContinuationData: { continuation: 'c' } } } };
    const tabs = (contents, id = 'FEsubscriptions', channel = later) => ({
      responseContext: named(id),
      contents: { tvBrowseRenderer: { content: { tvSecondaryNavRenderer: { sections: [{ tvSecondaryNavSectionRenderer: { tabs: [
        { tabRenderer: { title: 'All', selected: true, content: surface(contents) } }, { tabRenderer: { title: 'A channel', content: channel } }
      ] } }] } } } }
    });
    const inTab = (r, i) => left(r.contents.tvBrowseRenderer.content.tvSecondaryNavRenderer.sections[0]
      .tvSecondaryNavSectionRenderer.tabs[i].tabRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents);
    const inTabs = (env, contents, id) => inTab(env.P(tabs(contents, id)), 0);
    const SHORTS = 'TVHTML5_SHELF_RENDERER_TYPE_SHORTS';
    const german = () => [row(['lead0000001', 'lead0000002'], lockupHeader('Relevanteste')), row(['newest00001', 'newest00002']), row(['newest00003'])];
    const WITHOUT = 'newest00001,newest00002 | newest00003';
    const ALL = 'lead0000001,lead0000002 | ' + WITHOUT;
    const on = boot({ removeMostRelevant: true, removeGlobalShorts: false });

    let got = inTabs(on, german());
    t(n('the row over the newest subscriptions goes in a language whose title for it is not known'), got === WITHOUT, got);
    got = inTabs(on, german());
    t(n('...the same page again: again'), got === WITHOUT, got);
    const plain = { responseContext: named('FEsubscriptions'), contents: { tvBrowseRenderer: { content: surface([{ searchBarRenderer: {} }, null].concat(german())) } } };
    const bare = on.P(plain).contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents;
    t(n('...on a page without tabs too, under a search bar'), bare.length === 4 && !!bare[0].searchBarRenderer && bare[1] === null && left(bare.slice(2)) === WITHOUT,
      JSON.stringify(bare).slice(0, 300));
    // YouTube draws a header with a blank title as none.
    got = inTabs(on, [german()[0], row(['newest00001'], { shelfHeaderRenderer: { title: { simpleText: ' ' } } })]);
    t(n('...with a blank title on the row after it'), got === 'newest00001', got);
    got = inTabs(on, [row(['short000001'], lockupHeader('ショート'), SHORTS), german()[0], row(['short000002'], { shelfHeaderRenderer: { title: text('Shorts') } }),
      row(['short000003'], null, SHORTS + '_GRID'), german()[1]]);
    t(n('...with rows of Shorts before and after it, which stay'), got === 'short000001 | short000002 | short000003 | newest00001,newest00002', got);

    // Not without all of its marks, and nowhere else.
    got = inTabs(on, [german()[0], row(['newest00001'], lockupHeader('Neueste')), row(['newest00002'])]);
    t(n('the first row stays when the next has a title'), got === 'lead0000001,lead0000002 | newest00001 | newest00002', got);
    got = inTabs(on, [german()[0], row(['newest00001'], { chipCloudRenderer: { title: text('Neueste'), chips: [] } })]);
    t(n('...also one over its chips'), got === 'lead0000001,lead0000002 | newest00001', got);
    got = inTabs(on, [german()[0], row(['newest00001'], { shelfHeaderRenderer: { avatarLockup: { avatarLockupRenderer: { multipartTitle: [{ formattedString: text('Neueste') }] } } } })]);
    t(n('...or one in parts'), got === 'lead0000001,lead0000002 | newest00001', got);
    got = inTabs(on, [german()[0], ad()]) + ' / ' + inTabs(on, [german()[0], row(['short000001'], null, SHORTS + '_GRID'), ad()]);
    t(n('...when there is no row after it, or Shorts alone (an ad below goes)'), got === 'lead0000001,lead0000002 / lead0000001,lead0000002 | short000001', got);
    got = inTabs(on, german().slice(1));
    t(n('...when it has no title itself'), got === WITHOUT, got);
    const grid = { shelfRenderer: { headerRenderer: lockupHeader('Neueste'), content: { gridRenderer: { items: [tile('grid0000001')] } } } };
    got = inTabs(on, [grid, german()[1]]);
    t(n('...when it is a grid'), got === 'grid0000001 | newest00001,newest00002', got);
    got = inTabs(on, german(), 'FEtopics');
    t(n('...on another page'), got === ALL, got);
    const more = on.P({ responseContext: named('FEsubscriptions'), continuationContents: { sectionListContinuation: { contents: german() } } });
    const opened = on.P({ responseContext: named('FEsubscriptions'), continuationContents: { tvSurfaceContentContinuation: surface(german()).tvSurfaceContentRenderer } });
    got = left(more.continuationContents.sectionListContinuation.contents) + ' / ' +
      left(opened.continuationContents.tvSurfaceContentContinuation.content.sectionListRenderer.contents);
    t(n('...further down the page, or in a channel\'s tab'), got === ALL + ' / ' + ALL, got);
    const filled = on.P(tabs(german(), 'FEsubscriptions', surface(german())));
    got = inTab(filled, 0) + ' / ' + inTab(filled, 1);
    t(n('...or in a tab that comes with the page, while the page\'s own goes'), got === WITHOUT + ' / ' + ALL, got);
    got = [{ removeMostRelevant: false }, { removeMostRelevant: true, enableAdBlock: false }].map((cfg) => inTabs(boot(cfg), german())).join(' / ');
    t(n('...with the setting or Ad Blocking off'), got === ALL + ' / ' + ALL, got);

    // Its videos did not show, so the newest rows keep theirs.
    const twice = () => [row(['newest00001', 'lead0000001'], lockupHeader('Relevanteste')), row(['newest00001', 'newest00002'])];
    got = [true, false].map((removeMostRelevant) => inTabs(boot({ removeMostRelevant, hideDuplicateVideos: true }), twice())).join(' / ');
    t(n('Hide Repeated Videos: a video of the row that went keeps its place below'),
      got === 'newest00001,newest00002 / newest00001,lead0000001 | newest00002', got);

    // The titles that are known, in each place YouTube's app looks for a shelf's title.
    const titled = (title) => [
      { title: text(title) }, { title: { simpleText: title } }, { headerRenderer: lockupHeader(title) },
      { headerRenderer: { shelfHeaderRenderer: { title: text(title) } } }, { headerRenderer: { chipCloudRenderer: { title: { simpleText: title } } } }
    ].map((header, i) => { const r = row(['titled0000' + i]); Object.assign(r.shelfRenderer, header); return r; });
    const known = boot({ removeMostRelevant: true, removeTopLiveGames: true });
    got = ['Most relevant', 'Top live games', 'Shorts', 'Popular'].map((title) => inTabs(known, titled(title), 'FEtopics')).join(' / ');
    t(n('the known titles go on any page, wherever the row has its title'),
      got === ' /  /  / titled00000 | titled00001 | titled00002 | titled00003 | titled00004', got);
    t(n('no page errors ("Most relevant")'), on.errors.length + known.errors.length === 0, on.errors.concat(known.errors).join(' | '));

    // ---- The row of live games, by its tiles ----
    // In every language a game's tile opens the game's page, and says how many watch it when it is streamed.
    const game = (id, watching = '81.265', extra) => ({
      tileRenderer: Object.assign({
        style: 'TILE_STYLE_YTLR_GAME', contentType: 'TILE_CONTENT_TYPE_CHANNEL', contentId: id, onSelectCommand: { browseEndpoint: { browseId: 'UC' + id } },
        metadata: { tileMetadataRenderer: Object.assign({ title: { simpleText: 'Ein Spiel' } }, watching && { lines: [{ lineRenderer: { items: [{ lineItemRenderer: { text: { runs: [{ text: watching }, { text: ' Zuschauer' }] } } }] } }] }) }
      }, extra)
    });
    const rowOf = (items, title) => { const r = row([], lockupHeader(title)); r.shelfRenderer.content.horizontalListRenderer.items = items; return r; };
    const live = (id) => tile(id, { header: { tileHeaderRenderer: { thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { text: text('LIVE'), style: 'LIVE' } }] } } });
    const gaming = () => [rowOf([game('livegame001'), game('livegame002')], 'Die besten Livespiele'), row(['trending001'], lockupHeader('Angesagte Videos'))];
    const games = boot({ removeTopLiveGames: true, removeLiveVideos: false });
    const pageOf = (env, id, contents) => left(env.P({ responseContext: named(id), contents: { tvBrowseRenderer: { content: surface(contents) } } })
      .contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents);
    const BOTH = 'livegame001,livegame002 | trending001';
    const CHANNEL = 'UCOpNcN46UbXVtpKMrmU4Abg';

    got = ['FEtopics', 'FEwhat_to_watch', 'FEtopics_gaming', CHANNEL].map((id) => pageOf(games, id, gaming())).join(' / ');
    t(n('Top live games: the row goes from Home and Gaming in a language whose title for it is not known'), got === 'trending001 / trending001 / trending001 / trending001', got);
    got = left(games.P({ responseContext: named('FEtopics'), continuationContents: { sectionListContinuation: { contents: gaming() } } }).continuationContents.sectionListContinuation.contents) +
      ' / ' + inTabs(games, gaming(), 'FEtopics');
    t(n('...also in what loads further down, and in a page\'s tab'), got === 'trending001 / trending001', got);

    // Every tile is a game that is streamed now, or the row stays.
    const other = (items) => pageOf(games, 'FEtopics', [rowOf(items, 'Etwas anderes'), gaming()[0]]);
    got = other([live('livestream1'), live('livestream2')]) + ' / ' + other([tile('gamevideo01'), tile('gamevideo02')]);
    t(n('...a row of live streams stays, and a game\'s own row of videos'), got === 'livestream1,livestream2 / gamevideo01,gamevideo02', got);
    got = [
      [game('livegame003'), game('quietgame01', '')], [game('livegame003'), tile('achannel001', { style: 'TILE_STYLE_YTLR_ROUND', contentType: 'TILE_CONTENT_TYPE_CHANNEL' })],
      [game('livegame003', '1', { contentType: 'TILE_CONTENT_TYPE_VIDEO' })], [game('livegame003', '1', { style: 'TILE_STYLE_YTLR_DEFAULT' })],
      [game('livegame003'), { gridButtonRenderer: {} }]
    ].map(other).join(' / ');
    t(n('...one with a game nobody streams, a channel, or something else in it'),
      got === 'livegame003,quietgame01 / livegame003,achannel001 / livegame003 / livegame003 / livegame003,gridButtonRenderer', got);
    const odd = games.P({ responseContext: named('FEtopics'), continuationContents: { sectionListContinuation: { contents: [rowOf([null, game('livegame003')], 'Etwas anderes'), gaming()[0]] } } })
      .continuationContents.sectionListContinuation.contents;
    t(n('...or an empty entry'), odd.length === 1 && odd[0].shelfRenderer.content.horizontalListRenderer.items.length === 2, JSON.stringify(odd).slice(0, 200));
    got = pageOf(games, 'FEtopics', [rowOf([], 'Leer')].concat(gaming()));
    t(n('...one that comes empty and is filled later'), got === ' | trending001', JSON.stringify(got));
    // The other games of its maker, on a game's page.
    got = ['UCsome-game-of-this-maker', 'FElibrary', 'FEsubscriptions'].map((id) => pageOf(games, id, gaming())).join(' / ');
    t(n('...on a game\'s page, in the Library and on Subscriptions'), got === [BOTH, BOTH, BOTH].join(' / '), got);
    const found = games.P({ responseContext: { _pad: pad }, contents: { sectionListRenderer: { contents: gaming() } } });
    got = left(found.contents.sectionListRenderer.contents);
    t(n('...and in a search'), got === BOTH, got);
    got = [{ removeTopLiveGames: false, removeMostRelevant: true }, { removeTopLiveGames: true, enableAdBlock: false }].map((cfg) => pageOf(boot(cfg), 'FEtopics', gaming())).join(' / ');
    t(n('...with the setting or Ad Blocking off'), got === BOTH + ' / ' + BOTH, got);
    t(n('no page errors ("Top live games")'), games.errors.length === 0, games.errors.join(' | '));
  }

  // ---- On Subscriptions: its own set of kinds ----
  {
    const KEYS = { short: 'removeGlobalShorts', live: 'removeLiveVideos', soon: 'removeUpcomingVideos', members: 'removeMembersOnly', mix: 'removeMixes', seen: 'hideWatchedVideos', again: 'hideDuplicateVideos' };
    const kinds = Object.keys(KEYS);
    // The seven settings, on for the kinds named.
    const set = (...on) => kinds.reduce((out, kind) => Object.assign(out, { [KEYS[kind]]: on.includes(kind) }), {});
    const own = (hidden, ...these) => ({ subscriptionsFilters: these.reduce((out, kind) => Object.assign(out, { [KEYS[kind]]: hidden }), {}) });
    const overlay = (o) => ({ header: { tileHeaderRenderer: { thumbnailOverlays: [o] } } });
    const status = (style) => overlay({ thumbnailOverlayTimeStatusRenderer: { style } });
    const id = (kind) => (kind === 'again' ? 'plain' : kind).padEnd(11, '0');
    const video = (kind, title) => tile(id(kind), Object.assign({ metadata: { tileMetadataRenderer: { title: { simpleText: title + kind } } } }, {
      short: { contentType: 'TILE_CONTENT_TYPE_SHORTS', onSelectCommand: { reelWatchEndpoint: { videoId: id(kind) } } },
      live: status('LIVE'), soon: status('UPCOMING'), mix: { contentType: 'TILE_CONTENT_TYPE_MIX' },
      members: { metadata: { tileMetadataRenderer: { lines: [{ lineRenderer: { items: [{ lineItemRenderer: { badge: { metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_MEMBERS_ONLY' } } } }] } }] } } },
      seen: overlay({ thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: 100 } })
    }[kind]));
    // One tile of each kind between two plain videos, the last of which is the first again.
    const ALL = ['plain'].concat(kinds);
    const row = (title = '') => shelf(ALL.map((kind) => video(kind, title)));
    const context = (page) => ({ _pad: pad, serviceTrackingParams: page ? [{ service: 'GFEEDBACK', params: [{ key: 'browse_id', value: page }] }] : [] });
    // The kinds that went from a list; `all` when every one of its tiles stayed.
    const gone = (items) => {
      const left = (items || []).map((i) => i.tileRenderer.contentId);
      const out = ALL.filter((kind) => (kind === 'again' ? left.lastIndexOf(id('plain')) < 1 : !left.includes(id(kind))));
      return out.length ? out.join() : left.length === ALL.length ? 'none' : 'odd: ' + left.join();
    };
    const surface = () => ({ tvSurfaceContentRenderer: { content: { sectionListRenderer: { contents: [row()] } } } });
    const itemsOf = (s) => (s.tvSurfaceContentRenderer || s).content.sectionListRenderer.contents[0]?.shelfRenderer.content.horizontalListRenderer.items;
    const page = (env, name) => gone(itemsOf(env.P({ responseContext: context(name), contents: { tvBrowseRenderer: { content: surface() } } }).contents.tvBrowseRenderer.content));
    const tab = (env, name) => gone(itemsOf(env.P({
      responseContext: context(name),
      contents: { tvBrowseRenderer: { content: { tvSecondaryNavRenderer: { sections: [{ tvSecondaryNavSectionRenderer: { tabs: [{ tabRenderer: { selected: true, content: surface() } }] } }] } } } }
    }).contents.tvBrowseRenderer.content.tvSecondaryNavRenderer.sections[0].tvSecondaryNavSectionRenderer.tabs[0].tabRenderer.content));
    const channelTab = (env, name) => gone(itemsOf(env.P({ responseContext: context(name), continuationContents: { tvSurfaceContentContinuation: surface().tvSurfaceContentRenderer } }).continuationContents.tvSurfaceContentContinuation));
    const more = (env, name, title) => gone(env.P({ responseContext: context(name), continuationContents: { sectionListContinuation: { contents: [row(title)] } } })
      .continuationContents.sectionListContinuation.contents[0]?.shelfRenderer.content.horizontalListRenderer.items);
    const moreOfRow = (env, name) => gone(env.P({ responseContext: context(name), continuationContents: { horizontalListContinuation: { items: row().shelfRenderer.content.horizontalListRenderer.items } } })
      .continuationContents.horizontalListContinuation.items);
    const HERE = 'FEsubscriptions';
    const everywhere = (env) => ['FEtopics', 'FEtopics_gaming', 'UCsome-channel', 'FElibrary', HERE].map((name) => page(env, name)).join(' / ');
    const parts = (env, name) => [tab, channelTab, more, moreOfRow].map((of) => of(env, name)).join(' / ');
    const errors = [];
    const with_ = (...cfg) => { const env = boot(Object.assign.apply(null, [{}].concat(cfg))); errors.push(env.errors); return env; };

    let got = everywhere(with_(set()));
    t(n('On Subscriptions, nothing hidden: every kind on every page'), got === 'none / none / none / none / none', got);
    let env = with_(set('short'));
    got = everywhere(env) + ' + ' + parts(env, HERE);
    t(n('...Shorts hidden, nothing picked for Subscriptions: gone there too'), got === 'short / short / short / short / short + short / short / short / short', got);
    env = with_(set('short'), own(false, 'short'));
    got = everywhere(env) + ' + ' + parts(env, 'FEtopics');
    t(n('Shorts hidden, shown on Subscriptions: gone from every page but that one'), got === 'short / short / short / short / none + short / short / short / short', got);
    got = parts(env, HERE);
    t(n('...also in its tabs, further down and along a row'), got === 'none / none / none / none', got);
    // The name in the answer counts, not the address: a part can come once another page is open.
    env.win.location.hash = '#/browse?c=FEsubscriptions';
    got = more(env, '') + ' / ' + more(env, 'FEtopics') + ' / ' + more(env, HERE);
    env.win.location.hash = '#/';
    got += ' / ' + more(env, HERE);
    t(n('...whatever the address says: a part that names no page goes as elsewhere'), got === 'short / short / none / none', got);
    const guide = (e) => e.P({
      responseContext: context(''), items: [{ guideSectionRenderer: { items: ['FEtopics', 'FEshorts', HERE, 'FEtopics_live'].map((browseId) => ({ guideEntryRenderer: { navigationEndpoint: { browseEndpoint: { browseId } } } })) } }]
    }).items[0].guideSectionRenderer.items.map((e2) => e2.guideEntryRenderer.navigationEndpoint.browseEndpoint.browseId).join();
    got = guide(env);
    t(n('...the left menu has no Shorts then'), got === 'FEtopics,FEsubscriptions,FEtopics_live', got);
    got = [more(env, HERE, SMILE), more(env, 'FEtopics', SMILE), more(env, HERE), more(env, 'FEtopics')].join(' / ');
    t(n('...with an emoji in the titles or without (the emoji fix has flags of its own)'), got === 'none / short / none / short', got);

    const smiled = env.P({ responseContext: context(HERE), continuationContents: { sectionListContinuation: { contents: [row(SMILE)] } } })
      .continuationContents.sectionListContinuation.contents[0].shelfRenderer.content.horizontalListRenderer.items[0].tileRenderer.metadata.tileMetadataRenderer.title;
    const words = smiled.runs ? smiled.runs.map((run) => run.text).join('') : smiled.simpleText;
    t(n('...and the emoji there is put right as elsewhere'), words === (modern ? SMILE : OPEN + SMILE + CLOSE) + 'plain', JSON.stringify(smiled));

    env = with_(set(), own(true, 'short'));
    got = everywhere(env) + ' + ' + parts(env, HERE) + ' + ' + guide(env);
    t(n('Shorts shown, hidden on Subscriptions: gone from that page alone, and the left menu keeps them'),
      got === 'none / none / none / none / short + short / short / short / short + FEtopics,FEshorts,FEsubscriptions,FEtopics_live', got);
    got = more(env, HERE, SMILE) + ' / ' + more(env, 'FEtopics', SMILE);
    t(n('...with an emoji in the titles too'), got === 'short / none', got);

    // Each kind by itself, both ways.
    const each = (make) => kinds.map((kind) => { const e = make(kind); return `${page(e, 'FEtopics')} ${page(e, HERE)}`; }).join(' / ');
    got = each((kind) => with_(set(), own(true, kind)));
    t(n('each kind hidden on Subscriptions alone: it goes there, and nothing else'), got === kinds.map((kind) => 'none ' + kind).join(' / '), got);
    got = each((kind) => with_(set(kind), own(false, kind)));
    t(n('each kind shown on Subscriptions alone: it stays there, and nothing else goes elsewhere'), got === kinds.map((kind) => kind + ' none').join(' / '), got);
    got = page(with_(set(...kinds), own(false, ...kinds)), HERE) + ' / ' + page(with_(set(...kinds), own(false, ...kinds)), 'FEtopics') + ' / ' + page(with_(set(), own(true, ...kinds)), HERE);
    t(n('all seven at once'), got === `none / ${kinds.join()} / ${kinds.join()}`, got);
    // The tiles are gone through all the same for the menu of a held OK.
    got = everywhere(with_(set(...kinds), own(true, ...kinds), { enableAdBlock: false, extendLongPressMenu: true }));
    t(n('Ads shown: nothing goes, on Subscriptions neither'), got === 'none / none / none / none / none', got);
    got = [null, 'Shown', [true], { removeGlobalShorts: null }].map((subscriptionsFilters) => page(with_(set('short'), { subscriptionsFilters }), HERE)).join(' / ');
    t(n('a stored value that is no list of kinds: as elsewhere'), got === 'short / short / short / none', got);
    // Changed while the app runs.
    env = with_(set('short'));
    const line = (text) => setting(env.win, 'subscriptionsFilters').pick(text);
    line('Shorts');
    got = page(env, HERE) + ' / ' + page(env, 'FEtopics');
    line('Shorts');
    got += ' / ' + page(env, HERE);
    t(n('picked in the settings: the next answer goes by it, and by the other pages again once it is turned back'), got === 'none / short / short', got);
    t(n('no page errors (On Subscriptions)'), !errors.some((list) => list.length), errors.map((list) => list.join()).join(' | '));
  }

  // ---- Whole rows loaded later ----
  {
    const r = P({
      responseContext: { _pad: pad },
      onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [shelf([ad(), tile('rowact00001')]), shelf([ad()])] } }],
      onResponseReceivedEndpoints: [{ reloadContinuationItemsCommand: { continuationItems: [shelf([tile('rowend00001'), ad()])] } }]
    });
    const added = r.onResponseReceivedActions[0].appendContinuationItemsAction.continuationItems;
    const again = r.onResponseReceivedEndpoints[0].reloadContinuationItemsCommand.continuationItems;
    const row = (s) => ids(s.shelfRenderer.content.horizontalListRenderer.items);
    t(n('rows loaded later: the ads inside them go'), row(added[0]) === 'rowact00001' && row(again[0]) === 'rowend00001',
      JSON.stringify([row(added[0]), row(again[0])]));
    t(n('a row loaded later that held only ads goes'), added.length === 1, String(added.length));
    const numbered = shelf([tile('rowact00002')]);
    numbered.shelfRenderer.title = { simpleText: 2026 };
    const odd = boot({ removeMostRelevant: true }).P({
      responseContext: { _pad: pad },
      onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [numbered, ad()] } }]
    })
      .onResponseReceivedActions[0].appendContinuationItemsAction.continuationItems;
    t(n('a row title that is no text does not end the filtering'), odd.length === 1 && !!odd[0].shelfRenderer, JSON.stringify(odd).slice(0, 200));
  }

  // ---- A player response with another one inside ----
  {
    const inner = () => ({
      adPlacements: [{ a: 1 }], playerAds: [{ a: 1 }], adSlots: [{ a: 1 }],
      endscreen: { cards: 1 }, paidContentOverlay: { text: 'Includes paid promotion' },
      messages: [{ youThereRenderer: {} }, { mealbarPromoRenderer: {} }, { youThereRenderer: {} }],
      captions: { playerCaptionsTracklistRenderer: { audioTracks: [{ defaultCaptionTrackIndex: 0, captionsInitialState: 'CAPTIONS_INITIAL_STATE_ON_REQUIRED' }, null] } },
      streamingData: { adaptiveFormats: audioFormats() }
    });
    const r = P(Object.assign({ responseContext: { _pad: pad }, playerResponse: inner() }, inner()));
    for (const [name, holder] of [['the response', r], ['the response inside it', r.playerResponse]]) {
      t(n(`player, ${name}: ads, endscreen and paid promotion banner gone`), holder.adPlacements.length === 0 &&
        holder.playerAds.length === 0 && holder.adSlots.length === 0 && !holder.endscreen && !holder.paidContentOverlay,
      JSON.stringify(Object.keys(holder)));
      t(n(`player, ${name}: "Are you still watching?" gone, other messages kept`),
        holder.messages.length === 1 && !!holder.messages[0].mealbarPromoRenderer);
      const track = holder.captions.playerCaptionsTracklistRenderer.audioTracks[0];
      t(n(`player, ${name}: subtitles do not start by themselves`), track.defaultCaptionTrackIndex === undefined &&
        track.captionsInitialState === 'CAPTIONS_INITIAL_STATE_OFF_RECOMMENDED');
      const itags = holder.streamingData.adaptiveFormats.map((x) => x && x.itag).join();
      t(n(`player, ${name}: only the original audio track (by its xtags) is left, video kept`),
        itags === '137,140,251,', itags);
    }
  }
  // ---- The paid promotion notice in the watch page's answer ----
  {
    // YouTube's notice for a video made with AI is of the same kind, and opens
    // the description at the part that says so.
    const notice = (text, navigationEndpoint) => ({ paidContentOverlayRenderer: { text: { simpleText: text }, durationMs: '10000', navigationEndpoint } });
    const panel = (part) => ({ showEngagementPanelEndpoint: { engagementPanelExtras: { sectionListEngagementPanelExtras: { scrollToItemSectionIdentifier: part } } } });
    const sent = {
      paid: notice('Includes paid promotion', { urlEndpoint: { url: 'https://support.google.com/youtube?p=ppp' } }),
      bare: notice('Includes paid promotion'),
      other: notice('Includes paid promotion', panel('about-the-promotion')),
      ai: notice('AI', panel('how-this-was-made-section-item-section')),
      kind: { someOtherRenderer: { text: { simpleText: 'Something else' } } }
    };
    // What is left of each, with the rest of the overlay beside it.
    const left = (env) => Object.keys(sent).filter((key) => {
      const overlay = env.P({
        responseContext: { _pad: pad }, contents: { singleColumnWatchNextResults: { results: {} } },
        playerOverlays: { playerOverlayRenderer: { playerDisclosure: sent[key], replay: { of: key } } }
      }).playerOverlays.playerOverlayRenderer;
      const { playerDisclosure } = overlay;
      if (overlay.replay.of !== key || (playerDisclosure && JSON.stringify(playerDisclosure) !== JSON.stringify(sent[key]))) throw new Error(key + ' changed');
      return playerDisclosure;
    }).join();
    let got = left(boot({ enableAdBlock: true }));
    t(n('the paid promotion notice in the watch page goes, the one for AI and one of another kind stay'), got === 'ai,kind', got);
    got = left(boot({ enableAdBlock: false }));
    t(n('...with Ads on Shown all stay'), got === 'paid,bare,other,ai,kind', got);
  }

  // ---- Subtitles When a Video Starts: Off, and Translated with a language,
  // drop YouTube's default track ----
  for (const [mode, lang, drops] of [['youtube', 'hu', false], ['off', 'off', true], ['translated', 'hu', true], ['translated', 'off', false]]) {
    const { P } = boot({ subtitlesAtStart: mode, subtitleTranslateLang: lang });
    // streamingData makes it a player response. Over 1000 bytes, as
    // subtitle-translate.js skips smaller blobs.
    const r = P({
      responseContext: { _pad: pad + pad }, streamingData: { adaptiveFormats: [] },
      captions: { playerCaptionsTracklistRenderer: { audioTracks: [{ defaultCaptionTrackIndex: 0, captionsInitialState: 'CAPTIONS_INITIAL_STATE_ON_REQUIRED' }] } }
    });
    const track = r.captions.playerCaptionsTracklistRenderer.audioTracks[0];
    const kept = track.defaultCaptionTrackIndex === 0 && track.captionsInitialState === 'CAPTIONS_INITIAL_STATE_ON_REQUIRED';
    const dropped = track.defaultCaptionTrackIndex === undefined && track.captionsInitialState === 'CAPTIONS_INITIAL_STATE_OFF_RECOMMENDED';
    t(n(`subtitles at start ${mode}, language ${lang}: YouTube's default track ${drops ? 'dropped' : 'kept'}`),
      drops ? dropped : kept, JSON.stringify(track));
  }
  {
    // No xtags: the track marked default is the original.
    const r = P({
      responseContext: { _pad: pad }, streamingData: {
        adaptiveFormats: [
          { itag: 1, audioTrack: { id: 'a', audioIsDefault: true } },
          { itag: 2, audioTrack: { id: 'b', audioIsDefault: false } }
        ]
      }
    });
    t(n('original audio without xtags: the default track kept'),
      r.streamingData.adaptiveFormats.map((x) => x.itag).join() === '1');
    const one = P({
      responseContext: { _pad: pad }, streamingData: {
        adaptiveFormats: [
          { itag: 1, audioTrack: { id: 'a', audioIsDefault: false } },
          { itag: 2, audioTrack: { id: 'a', audioIsDefault: false } }
        ]
      }
    });
    t(n('original audio with no track said to be the original: all kept'), one.streamingData.adaptiveFormats.length === 2);
  }

  // ---- The legacy emoji fix on attributed text ----
  {
    const text = (extra) => Object.assign({ content: 'Hi ' + SMILE + ' @user' }, extra);
    const r = P({
      responseContext: { _pad: pad }, contents: {
        sectionListRenderer: {
          contents: [shelf([tile('emojitile01', {
            header: {
              mention: text({ commandRuns: [{ startIndex: 6, length: 5 }], styleRuns: [{ startIndex: 3, length: 2 }, { length: 2 }, null] }),
              plain: { content: 'Plain ' + SMILE },
              forged: { content: 'a' + OPEN + 'b', commandRuns: [{ startIndex: 2, length: 1 }] },
              section: { sectionString: 'Sec ' + SMILE },
              cleaned: { simpleText: 'no emoji' + OPEN + ' here' },
              runs: { runs: [{ text: 'x' + CLOSE + 'y' }, { text: 'Fun ' + SMILE, bold: true }, null] }
            }
          })])]
        }
      }
    });
    const h = r.contents.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items[0].tileRenderer.header;
    if (modern) {
      t(n('webOS 23: attributed text and its runs are left as they are'), h.mention.content === 'Hi ' + SMILE + ' @user' &&
        h.mention.commandRuns[0].startIndex === 6 && h.plain.content === 'Plain ' + SMILE && h.section.sectionString === 'Sec ' + SMILE);
    } else {
      t(n('attributed text: the emoji wrapped'), h.mention.content === 'Hi ' + OPEN + SMILE + CLOSE + ' @user', JSON.stringify(h.mention.content));
      t(n('...a mention after it moved on by the two marks'), h.mention.commandRuns[0].startIndex === 8 &&
        h.mention.commandRuns[0].length === 5, JSON.stringify(h.mention.commandRuns));
      t(n('...a run on the emoji itself takes in its marks'), h.mention.styleRuns[0].startIndex === 3 &&
        h.mention.styleRuns[0].length === 4, JSON.stringify(h.mention.styleRuns));
      t(n('...a run from the start keeps its start'), h.mention.styleRuns[1].startIndex === undefined &&
        h.mention.styleRuns[1].length === 2, JSON.stringify(h.mention.styleRuns));
      t(n('attributed text without runs: wrapped'), h.plain.content === 'Plain ' + OPEN + SMILE + CLOSE, JSON.stringify(h.plain.content));
      t(n('a forged mark in attributed text: dropped, the run moved back'), h.forged.content === 'ab' &&
        h.forged.commandRuns[0].startIndex === 1, JSON.stringify(h.forged));
      t(n('a section string: wrapped'), h.section.sectionString === 'Sec ' + OPEN + SMILE + CLOSE, JSON.stringify(h.section));
      t(n('a text with a forged mark and no emoji: the mark dropped'), h.cleaned.simpleText === 'no emoji here' &&
        h.runs.runs[0].text === 'xy', JSON.stringify([h.cleaned, h.runs.runs[0]]));
      t(n('a run with an emoji split, keeping its style'), h.runs.runs.length === 4 && h.runs.runs[2].text === OPEN + SMILE + CLOSE &&
        h.runs.runs[2].bold === true && h.runs.runs[3] === null, JSON.stringify(h.runs.runs));
    }
  }

  // ---- Which responses are gone through for emoji ----
  {
    const { win } = env;
    const answer = (nodes) => ({ responseContext: { _pad: pad }, frameworkUpdates: { entityBatchUpdate: { nodes } } });
    const read = (titles) => P(answer(titles.map((simpleText) => ({ simpleText })))).frameworkUpdates.entityBatchUpdate.nodes.map((x) => JSON.stringify(x));
    // Each UTF-16 unit and every 997th character beyond them in a title of its
    // own, all in one response.
    const titles = ['a1\uFE0F\u20E3b', 'a#\u20E3b', 'a' + SMILE + 'b'];
    for (let c = 0x80; c < 0x110000; c += c < 0x10000 ? 1 : 997) titles.push('a' + String.fromCodePoint(c) + 'b');
    const together = new Map(read(titles).map((x, i) => [titles[i], x]));
    const changed = titles.filter((x) => together.get(x) !== JSON.stringify({ simpleText: x }));
    const has = (c) => changed.indexOf('a' + c + 'b') !== -1;
    t(n(modern ? 'webOS 23: no character is changed in a title' : 'the characters wrapped or dropped in a title, not the usual dashes, quotes and letters'),
      modern ? changed.length === 0 : ['\u00A9', '\u00AE', '\u203C', '\u2122', '\u3299', OPEN, CLOSE, '\u2060', '\uFEFF', SMILE, '#\u20E3', '1\uFE0F\u20E3'].every(has) &&
        !['\u00E9', '\u0416', '\u2013', '\u2014', '\u2018', '\u2019', '\u201C', '\u201D', '\u2022', '\u2026', '\u3042', '\u666E', '\uAC00', '\u20E3'].some(has),
      changed.length + ' changed');
    // Alone in its response, as the character and as a JSON escape.
    const escaped = (x) => win.JSON.parse(JSON.stringify(answer([{ simpleText: x }])).replace(/[\u007F-\uFFFF]/g, (c) => '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4)))
      .frameworkUpdates.entityBatchUpdate.nodes[0];
    if (!modern) {
      const wrong = changed.filter((x) => read([x])[0] !== together.get(x));
      t(n('...and each of them alone in a response too'), wrong.length === 0, wrong.length + ' of ' + changed.length + ': ' + wrong.slice(0, 5).map(escape).join(' '));
      const wrongEscaped = changed.filter((x) => JSON.stringify(escaped(x)) !== together.get(x));
      t(n('...and written as a JSON escape'), wrongEscaped.length === 0, wrongEscaped.length + ' of ' + changed.length + ': ' + wrongEscaped.slice(0, 5).map(escape).join(' '));
    }

    // Two long patterns say whether a response needs the walk. Neither may run
    // where a short question answers, and the one for emoji starts at the first
    // character that can be one.
    const RX = win.RegExp.prototype;
    const test = RX.test;
    let read1 = [], escapes = 0;
    RX.test = function (s) {
      // (The text of a response, not one of its titles.)
      if (String(s).slice(-1) === '}' && this.source.indexOf('\\u20E3') !== -1) read1.push(String(s).length);
      if (String(s).slice(-1) === '}' && this.source.indexOf('00[aA][9eE]') !== -1) escapes++;
      return test.call(this, s);
    };
    const scans = (parse) => { read1 = []; escapes = 0; parse(); return read1.join('+') + ',' + escapes; };
    const from = (title, at) => { const text = JSON.stringify(answer([{ simpleText: title }])); return text.length - text.indexOf(at); };
    const looks = {
      plain: scans(() => read(['It\u2019s \u201C4K\u201D \u2013 \u00E1rv\u00EDz \u2014 \u0416 \u2022 1\u2026'])),
      eastAsian: scans(() => read(['\u666E\u901A \u30C6\u30B9\u30C8 \uD55C\uAD6D\uC5B4'])),
      european: scans(() => read(['\u201EHallo\u201C \u201Aja\u2018 5\u202F\u20AC \u2116 1 \u2039\u2068A\u2069\u203A'])),
      arrow: scans(() => read(['A \u2192 B'])),
      emoji: scans(() => read(['A ' + SMILE])),
      escape: scans(() => escaped('\u00E9'))
    };
    RX.test = test;
    t(n('a response of usual characters, East Asian letters or European signs: neither long pattern goes through its text'),
      looks.plain === ',0' && looks.eastAsian === ',0' && looks.european === ',0', JSON.stringify(looks));
    t(n('...with others in it: the one that is asked for, from the first of them on'), JSON.stringify([looks.arrow, looks.emoji, looks.escape]) ===
      JSON.stringify(modern ? [',0', ',0', ',0'] : [from('A \u2192 B', '\u2192') + ',0', from('A ' + SMILE, SMILE) + ',0', ',1']), JSON.stringify(looks));

    // A list of pictures has no text; one made up here shows whether it is gone through.
    const node = P(answer([{ thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/a/hq720.jpg', width: 1280, height: 720, simpleText: SMILE }] }, title: { simpleText: SMILE } }]))
      .frameworkUpdates.entityBatchUpdate.nodes[0];
    t(n('the picture lists are not gone through, what is beside them is'), node.thumbnail.thumbnails[0].simpleText === SMILE &&
      (modern ? node.title.simpleText === SMILE : node.title.runs[0].text === OPEN + SMILE + CLOSE), JSON.stringify(node));

    // How deep the walk goes (20 levels; the nodes here are on the third), and what it asks of the objects on
    // its way: a name an object does not have is looked for in what it inherits, and counted here.
    const nested = (levels) => {
      let inner = { simpleText: SMILE };
      for (let i = 0; i < levels; i++) inner = { inner, list: ['text', 1, null, false, [{}]], beside: { url: 'text' } };
      return inner;
    };
    const asked = {};
    const names = ['simpleText', 'sectionString', 'content', 'runs'];
    for (const name of names) {
      Object.defineProperty(win.Object.prototype, name, {
        configurable: true,
        get() { asked[name] = (asked[name] || 0) + 1; return undefined; },
        set(value) { Object.defineProperty(this, name, { value, configurable: true, enumerable: true, writable: true }); }
      });
    }
    const both = P(answer([nested(17), nested(18)])).frameworkUpdates.entityBatchUpdate.nodes;
    for (const name of names) delete win.Object.prototype[name];
    const inARun = P(answer([{ runs: [{ text: 'plain', more: { simpleText: SMILE } }] }])).frameworkUpdates.entityBatchUpdate.nodes[0].runs[0];
    const innermost = both.map((x) => { while (x.inner) x = x.inner; return JSON.stringify(x); });
    const wrapped = JSON.stringify({ runs: [{ text: OPEN + SMILE + CLOSE }] });
    const asSent = JSON.stringify({ simpleText: SMILE });
    t(n('the texts 20 levels down are seen to, those below are not'), innermost.join() === (modern ? [asSent, asSent] : [wrapped, asSent]).join(), innermost.join());
    t(n('...and so is what a run holds beside its text'), JSON.stringify(inARun) === '{"text":"plain","more":' + (modern ? asSent : wrapped) + '}', JSON.stringify(inARun));
    t(n('only an object with a text to change is asked for its other texts'), JSON.stringify(asked) === (modern ? '{}' : '{"sectionString":1,"content":1}'), JSON.stringify(asked));

    // The filter goes through the texts of each row that stays under the player, 20 levels down from
    // it; the walk through the rest of the page then leaves them out. A text in runs is asked for its
    // simpleText each time it is seen to: counted here by its name.
    const seen = [];
    Object.defineProperty(win.Object.prototype, 'simpleText', {
      configurable: true,
      get() { if (this.name) seen.push(this.name); return undefined; },
      set(value) { Object.defineProperty(this, 'simpleText', { value, configurable: true, enumerable: true, writable: true }); }
    });
    const named = (name) => ({ name, runs: [{ text: SMILE }] });
    const watch = P({
      responseContext: { _pad: pad },
      contents: {
        singleColumnWatchNextResults: {
          results: { text: named('page') },
          pivot: {
            sectionListRenderer: {
              header: { text: named('header') },
              contents: [Object.assign(shelf([ad(), tile('undervideo1', { menu: { text: named('row') } })]), { deep: nested(19), below: nested(20) })]
            }
          }
        }
      }
    }).contents.singleColumnWatchNextResults;
    delete win.Object.prototype.simpleText;
    const under = watch.pivot.sectionListRenderer;
    const row = under.contents[0];
    const leftOf = (x) => { while (x.inner) x = x.inner; return JSON.stringify(x); };
    const got = [watch.results.text, under.header.text, row.shelfRenderer.content.horizontalListRenderer.items[0].tileRenderer.menu.text].map((x) => x.runs[0].text).join();
    t(n('the texts under the player are seen to once, as are those beside them'), seen.join() === (modern ? '' : 'row,page,header'), seen.join());
    t(n('...and all of them show their emoji'), got === Array(3).fill(modern ? SMILE : OPEN + SMILE + CLOSE).join(), got);
    t(n('...20 levels down from the row, no further'), leftOf(row.deep) + leftOf(row.below) === (modern ? asSent : wrapped) + asSent, leftOf(row.deep) + leftOf(row.below));

    // The first walk takes YouTube's own invisible marks out of a text. One inside an emoji hides
    // the emoji from it, so such rows are gone through again with the page.
    const cutText = { content: '3\u200B\uFE0F\u20E3 tips', styleRuns: [{ startIndex: 0, length: 9 }] };
    const cut = P({
      responseContext: { _pad: pad },
      contents: { singleColumnWatchNextResults: { pivot: { sectionListRenderer: { contents: [shelf([tile('undervideo2', { menu: { text: cutText } })])] } } } }
    }).contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items[0].tileRenderer.menu.text;
    t(n('...but again where a mark was cut out of one: the emoji it had split is wrapped'), JSON.stringify(cut) === JSON.stringify(modern ? cutText :
      { content: OPEN + '3\uFE0F\u20E3' + CLOSE + ' tips', styleRuns: [{ startIndex: 0, length: 10 }] }), JSON.stringify(cut));
  }

  // ---- Which answers are searched for the left menu, for the player's overlay and for the videos beside it ----
  {
    // A search asks each object it comes to for the names it looks for.
    const asked = {};
    for (const name of ['pivotBarRenderer', 'playerOverlayRenderer', 'pivot']) {
      Object.defineProperty(env.win.Object.prototype, name, {
        configurable: true,
        get() { asked[name] = (asked[name] || 0) + 1; return undefined; },
        set(value) { Object.defineProperty(this, name, { value, configurable: true, enumerable: true, writable: true }); }
      });
    }
    const tabs = () => ({
      sections: [{
        tvSecondaryNavSectionRenderer: { tabs: [{ tabRenderer: { title: 'All' } }, { tabRenderer: { title: 'Shorts' } }] }
      }]
    });
    const guide = () => [{
      guideSectionRenderer: { items: [{ guideEntryRenderer: { title: { simpleText: 'Home' } } }, { guideEntryRenderer: { title: { simpleText: 'Shorts' } } }] }
    }];
    const rows = (id) => ({ sectionListRenderer: { contents: [shelf([ad(), tile(id)])] } });
    const page = (content) => ({ contents: { tvBrowseRenderer: { content } } });
    const watch = (results, more) => Object.assign({ contents: { singleColumnWatchNextResults: results } }, more);
    const overlay = () => ({ timelyActionRenderers: [{ qr: 1 }], other: 1 });
    const got = {};
    const searched = {};
    const answers = {
      player: { streamingData: { adaptiveFormats: [{ itag: 18 }] }, videoDetails: { title: 'A video' }, adPlacements: [{ ad: 1 }] },
      watch: watch({ pivot: rows('kindwatch01') }, { playerOverlays: { playerOverlayRenderer: overlay() } }),
      row: { continuationContents: { horizontalListContinuation: { items: [ad(), tile('kindrow0001')] } } },
      search: { contents: rows('kindsearch1') },
      action: { onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [ad(), tile('kindaction1')] } }] },
      shorts: { entries: [{ command: { reelWatchEndpoint: { videoId: 'kindshort01' } } }] },
      home: page({ tvSurfaceContentRenderer: { content: rows('kindhome001') }, tvSecondaryNavRenderer: tabs() }),
      tabs: page({ tvSecondaryNavRenderer: tabs() }),
      guide: { items: guide() },
      guideActing: { items: guide(), onResponseReceivedActions: [{ commandMetadata: {} }] },
      moved: watch({ results: {} }, { moved: { pivot: rows('kindmoved01'), playerOverlayRenderer: overlay() } })
    };
    for (const kind of Object.keys(answers)) {
      for (const name of Object.keys(asked)) delete asked[name];
      got[kind] = P(Object.assign({ responseContext: { _pad: pad } }, answers[kind]));
      searched[kind] = Object.assign({}, asked);
    }
    for (const name of ['pivotBarRenderer', 'playerOverlayRenderer', 'pivot']) delete env.win.Object.prototype[name];
    const kindsAsked = (name) => Object.keys(answers).filter((kind) => searched[kind][name]).join();
    // Any answer can bring actions, the menu's too: they say nothing of what else is in it.
    t(n('the left menu is looked for in pages, in its own answer and in one known by its actions alone, not in every one'),
      kindsAsked('pivotBarRenderer') === 'action,home,tabs,guide,guideActing', JSON.stringify(searched));
    const names = (list) => list.map((x) => (x.tabRenderer ? x.tabRenderer.title : x.guideEntryRenderer.title.simpleText)).join();
    const tabsLeft = (r) => names(r.contents.tvBrowseRenderer.content.tvSecondaryNavRenderer.sections[0].tvSecondaryNavSectionRenderer.tabs);
    const menuLeft = (r) => names(r.items[0].guideSectionRenderer.items);
    t(n('...and loses its Shorts there'), [tabsLeft(got.home), tabsLeft(got.tabs), menuLeft(got.guide), menuLeft(got.guideActing)].join(' ') === 'All All Home Home',
      JSON.stringify([got.home, got.tabs, got.guide, got.guideActing]));
    t(n('the overlay and the videos beside the player are looked for in a watch page that has them elsewhere, not in a player answer'),
      kindsAsked('playerOverlayRenderer') === 'moved' && kindsAsked('pivot') === 'moved', JSON.stringify(searched));
    const { pivot, playerOverlayRenderer } = got.moved.moved;
    t(n('...and lose their ad and their QR codes'), ids(pivot.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items) === 'kindmoved01' &&
      JSON.stringify(playerOverlayRenderer) === '{"other":1}' && got.player.adPlacements.length === 0, JSON.stringify(got.moved));
  }

  // ---- A tab placeholder without trackingParams of its own ----
  {
    const r = P({
      responseContext: { _pad: pad }, contents: {
        tvBrowseRenderer: {
          content: {
            tvSecondaryNavRenderer: {
              sections: [{
                tvSecondaryNavSectionRenderer: {
                  tabs: [{
                    tabRenderer: {
                      content: {
                        tvSurfaceContentRenderer: { continuation: { reloadContinuationData: { continuation: 'c' } } },
                        header: { trackingParams: 'tp-header' }
                      },
                      trackingParams: 'tp-after'
                    }
                  }]
                }
              }]
            }
          }
        }
      }, trackingParams: 'tp-root'
    });
    const tab = r.contents.tvBrowseRenderer.content.tvSecondaryNavRenderer.sections[0].tvSecondaryNavSectionRenderer.tabs[0].tabRenderer;
    t(n('a placeholder with none of its own: the trackingParams after it are not taken for its, and blanked'),
      tab.content.header.trackingParams === '' && tab.trackingParams === '' && r.trackingParams === '', JSON.stringify(tab));
  }

  // ---- Responses on the Shorts page ----
  {
    env.doc.body.className = 'WEB_PAGE_TYPE_SHORTS';
    await wait(30);
    const player = P({
      responseContext: { _pad: pad }, streamingData: {}, adPlacements: [{ a: 1 }],
      videoDetails: { title: 'Short ' + SMILE }, frameworkUpdates: { entityBatchUpdate: { title: { simpleText: 'Fw ' + SMILE } } }
    });
    t(n('Shorts page: the player response is left unfiltered (its ads stay)'), player.adPlacements.length === 1);
    const dubbed = () => ({ adPlacements: [{ a: 1 }], streamingData: { adaptiveFormats: audioFormats() } });
    const sounds = (page) => {
      const r = page.P(Object.assign({ responseContext: { _pad: pad }, playerResponse: dubbed() }, dubbed()));
      return [r, r.playerResponse].map((x) => `${x.streamingData.adaptiveFormats.map((o) => o && o.itag).join()} ads ${x.adPlacements.length}`).join(' | ');
    };
    let got = sounds(env);
    t(n('Shorts page, Original language on: only the original sound is left, the ads stay'), got === '137,140,251, ads 1 | 137,140,251, ads 1', got);
    const asSent = boot({ forceOriginalAudio: false });
    asSent.doc.body.className = 'WEB_PAGE_TYPE_SHORTS';
    await wait(30);
    got = sounds(asSent);
    t(n('...off: every sound stays'), got === '137,140,251,141,249, ads 1 | 137,140,251,141,249, ads 1', got);
    const fw = player.frameworkUpdates.entityBatchUpdate.title;
    t(n(modern ? 'Shorts page, webOS 23: no emoji wrapped' : 'Shorts page, webOS 3: the emoji are still wrapped'),
      modern ? fw.simpleText === 'Fw ' + SMILE : !!fw.runs && fw.runs[1].text === OPEN + SMILE + CLOSE, JSON.stringify(fw));
    const search = P({ responseContext: { _pad: pad }, contents: { sectionListRenderer: { contents: [shelf([ad(), tile('shortsrch01')])] } } });
    t(n('Shorts page: a search response is left unfiltered'),
      search.contents.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items.length === 2);
    const cont = P({ responseContext: { _pad: pad }, continuationContents: { gridContinuation: { items: [ad(), tile('shortcont01')] } } });
    t(n('Shorts page: a continuation is still filtered'), ids(cont.continuationContents.gridContinuation.items) === 'shortcont01');
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await wait(30);
  }

  // ---- The telemetry block on XMLHttpRequest ----
  {
    const { XHR, xhr } = env;
    const req = (url, body, ...rest) => {
      xhr.length = 0;
      const x = new XHR();
      x.open('POST', url, ...rest);
      x.send(body);
      return xhr.slice();
    };
    let calls = req('https://www.youtube.com/api/stats/qoe?cpn=1', 'secret', false);
    t(n('XHR: a telemetry request goes to an empty answer, as asked (sync)'),
      calls[0].join('|') === 'open|GET|blob:empty|false', JSON.stringify(calls));
    t(n('...and its body is not sent'), calls[1].length === 1, JSON.stringify(calls));
    calls = req('https://www.youtube.com/youtubei/v1/log_event');
    t(n('XHR: log_event, async by default'), calls[0].join('|') === 'open|GET|blob:empty|true', JSON.stringify(calls));
    calls = req('https://www.youtube.com/youtubei/v1/next', 'payload');
    t(n('XHR: any other request goes as asked, with its body'), calls[0].join('|') === 'open|POST|https://www.youtube.com/youtubei/v1/next' &&
      calls[1][1] === 'payload', JSON.stringify(calls));
    calls = req('https://www.youtube.com/youtubei/v1/browse?next=/ptracking', 'b');
    t(n('XHR: a telemetry path in the query only is let through'), calls[0][2] === 'https://www.youtube.com/youtubei/v1/browse?next=/ptracking' &&
      calls[1][1] === 'b', JSON.stringify(calls));
    calls = req(new env.win.URL('https://www.youtube.com/pagead/conversion'), 'b');
    t(n('XHR: a URL object is read too'), calls[0][2] === 'blob:empty' && calls[1].length === 1, JSON.stringify(calls));

    const hooked = XHR.prototype.open;
    setting(env.win, 'enableTrackingBlock').set(false);
    calls = req('https://www.youtube.com/api/stats/qoe', 'q');
    t(n('Tracking Block off in the panel: the TV\'s own open() is back, telemetry goes out'),
      XHR.prototype.open !== hooked && calls[0][2] === 'https://www.youtube.com/api/stats/qoe' && calls[1][1] === 'q', JSON.stringify(calls));
    setting(env.win, 'enableTrackingBlock').set(true);
    calls = req('https://www.youtube.com/api/stats/qoe', 'q');
    t(n('...on again: blocked again'), calls[0][2] === 'blob:empty', JSON.stringify(calls));
  }

  // ---- Ad Blocking switched off and on ----
  {
    const browse = () => P({
      responseContext: { _pad: pad }, contents: {
        tvBrowseRenderer: {
          content: {
            tvSurfaceContentRenderer: {
              content: {
                sectionListRenderer: { contents: [shelf([ad(), tile('toggle00001')])] }
              }
            }
          }
        }
      }
    });
    const items = (r) => r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items;
    setting(env.win, 'enableAdBlock').set(false);
    t(n('Ad Blocking off in the panel: the ads stay'), items(browse()).length === 2);
    const calls = (() => { env.xhr.length = 0; const x = new env.XHR(); x.open('POST', 'https://www.youtube.com/api/stats/qoe'); return env.xhr.slice(); })();
    t(n('...and the Tracking Block, which is part of it, is off too'), calls[0][2] === 'https://www.youtube.com/api/stats/qoe', JSON.stringify(calls));
    setting(env.win, 'enableAdBlock').set(true);
    t(n('Ad Blocking on again: the ads go'), ids(items(browse())) === 'toggle00001');
  }

  t(n('no page errors'), env.errors.length === 0, env.errors.join(' | '));
});
