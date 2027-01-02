/**
 * The button action Show hidden videos: everything the topic Home feed hides,
 * but the ads, is shown until it is pressed again, and Search's own filters are
 * left out as well. It is never stored, and a change of one of these settings
 * ends it.
 *
 *   node bench/show-hidden-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, flavorFromArgs, bootPage, setting, trustedKey, wait, stepTime } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const { t, run } = createReporter();
stepTime();
const n = (s) => `${modern ? 'modern' : 'legacy'}: ${s}`;

const EMPTIED = 'clearAllBrowseIds,clearAllSearchIds,clearAllWatchNextIds';
const RELOADED = EMPTIED + ',SOFT_RELOAD_PAGE';
const SHOWN = 'Hidden videos are shown until you press this again';
const HIDDEN = 'Hidden videos are hidden again';
const NONE = 'Nothing to show: no filter is on';

async function boot(config, { page = 'BROWSE', hash = '#/' } = {}) {
  const sent = [];
  const { win, errors } = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_' + page,
    inner: '\n    <div id="ytlr-player__player-container-player"><video></video></div>',
    url: 'https://www.youtube.com/tv' + hash,
    ignoreNavigation: true,
    consoleErrors: false,
    config: Object.assign({
      enableAutoLogin: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableDeArrow: false,
      thumbnailQuality: 'off', checkForUpdates: false, showWhatsNew: false, shortcut_key_blue: 'show_hidden'
    }, config),
    fetch: 'pending',
    setup: (w) => {
      w._yttv = { resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand: (cmd) => { sent.push(cmd); } } }) };
    }
  });
  await wait(300);
  const names = () => sent.splice(0).map((cmd) => (cmd.clearPersistentCacheAction ? Object.keys(cmd.clearPersistentCacheAction).join('+')
    : cmd.signalAction ? cmd.signalAction.signal : cmd.searchEndpoint ? 'search:' + cmd.searchEndpoint.query : '')).filter(Boolean).join();
  names();
  /** One press of Blue: the message, and what YouTube is told. */
  const press = async () => {
    for (const el of Array.from(win.document.querySelectorAll('.message'))) el.parentNode.removeChild(el);
    trustedKey(win, 406, win.document.body);
    trustedKey(win, 406, win.document.body, 'keyup');
    await wait(150);
    return Array.from(win.document.querySelectorAll('.message')).map((el) => el.textContent).join() + ' ' + names();
  };
  const parse = (answer) => win.JSON.parse(JSON.stringify(answer));
  const stored = () => win.localStorage.getItem('foxtended-configuration');
  /** What is sent once the settings are closed, with `change` made in them. */
  const inSettings = async (change) => {
    win.foxtended_showOptionsPanel(true);
    change();
    await wait(600); // the settings do not close in their first half second
    win.foxtended_showOptionsPanel(false);
    await wait(50);
    return names();
  };
  return { win, errors, press, names, parse, stored, inSettings };
}

const PAD = 'x'.repeat(12000);
const lines = (...texts) => texts.map((text) => ({ lineRenderer: { items: [{ lineItemRenderer: { text: { simpleText: text } } }] } }));
function tile(id, { title = 'Video ' + id, channel = 'Some Channel', age = '3 days ago', length = '10:00', watched, style = 'TILE_STYLE_YTLR_DEFAULT', open, badge } = {}) {
  const overlays = [{ thumbnailOverlayTimeStatusRenderer: { text: { simpleText: length }, style: badge } }];
  if (watched) overlays.push({ thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: watched } });
  return {
    tileRenderer: {
      style, contentId: id, onSelectCommand: open || { watchEndpoint: { videoId: id } }, header: { tileHeaderRenderer: { thumbnailOverlays: overlays } },
      metadata: { tileMetadataRenderer: { title: { simpleText: title }, lines: lines(channel, age) } }
    }
  };
}
const row = (title, items) => ({ shelfRenderer: { title: { runs: [{ text: title }] }, content: { horizontalListRenderer: { items } } } });
const context = (named) => ({ _pad: PAD, serviceTrackingParams: named ? [{ service: 'GFEEDBACK', params: [{ key: 'browse_id', value: named }] }] : [] });
const page = (named, rows) => ({ responseContext: context(named), contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: { sectionListRenderer: { contents: rows } } } } } } });
const idsOf = (rows) => rows.map((s) => s.shelfRenderer.content.horizontalListRenderer.items.map((i) => (i.tileRenderer ? i.tileRenderer.contentId : 'ad')).join()).join(' | ');
const pageIds = (r) => idsOf(r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents);

// One of each kind the settings can hide.
const everyKind = () => [
  row('Recommended', [
    { adSlotRenderer: {} }, tile('plain'), tile('watched', { watched: 100 }), tile('brief', { length: '0:40' }), tile('long', { length: '3:00:00' }), tile('old', { age: '3 years ago' }),
    tile('blocked', { channel: 'Spam' }), tile('worded', { title: 'A chess game' }), tile('named', { channel: 'Chess Club' }), tile('short', { style: 'TILE_STYLE_YTLR_SHORTS' }),
    tile('live', { badge: 'LIVE', length: 'LIVE' }), tile('mix', { open: { browseEndpoint: { browseId: 'VLRDmix' } } }), tile('film', { open: { browseEndpoint: { browseId: 'MVfilm' } } }), tile('plain')
  ]),
  row('Breaking news', [tile('news')])
];
const EVERY = {
  hideWatchedVideos: true, minVideoLength: '1', maxVideoLength: '120', maxVideoAge: '365', blockedChannels: ['Spam'], blockedKeywords: ['chess'], blockedWordsInNames: true,
  removeGlobalShorts: true, removeLiveVideos: true, removeMixes: true, removeFilmsToBuy: true, hideDuplicateVideos: true, hiddenRows: ['Breaking news'], subscriptionsFilters: { removeMixes: false }
};
const LEFT = 'plain';
const ALL = 'plain,watched,brief,long,old,blocked,worded,named,short,live,mix,film,plain | news';

run(async () => {
  {
    const env = await boot(EVERY);
    const { press, parse, stored, errors } = env;
    const settings = stored();
    const home = () => pageIds(parse(page('FEwhat_to_watch', everyKind())));
    const subscriptions = () => pageIds(parse(page('FEsubscriptions', everyKind())));
    const further = () => idsOf(parse({ responseContext: context('FEwhat_to_watch'), continuationContents: { sectionListContinuation: { contents: everyKind() } } }).continuationContents.sectionListContinuation.contents);
    let got = [home(), subscriptions(), further()].join(' // ');
    t(n('before: of one of each kind the plain one is left on Home, and nothing further down, where it comes again'), got === `${LEFT} // plain,mix | news // `, got);
    got = await press();
    t(n('Show hidden videos: a message, the kept pages go, and the page is loaded again'), got === `${SHOWN} ${RELOADED}`, got);
    got = [home(), subscriptions(), further()].join(' // ');
    t(n('...all of them are there, on Home, on Subscriptions and further down, but for the ad'), got === [ALL, ALL, ALL].join(' // '), got);
    t(n('...the settings stay as they are, nothing of it is stored'), stored() === settings && !/show_?hidden/i.test(Object.keys(env.win.localStorage).join()), stored());
    got = await press();
    t(n('pressed again: a message, and the page is loaded again'), got === `${HIDDEN} ${RELOADED}`, got);
    got = home() + ' // ' + subscriptions();
    t(n('...they are hidden as before'), got === `${LEFT} // plain,mix | news`, got);

    // A filter changed meanwhile: it would seem to do nothing.
    await press();
    got = await env.inSettings(() => setting(env.win, 'seekStep').step());
    t(n('another setting changed while they are shown: nothing is loaded again, they stay'), got === '' && home() === ALL, got + ' ' + home());
    got = await env.inSettings(() => setting(env.win, 'removeLiveVideos').click());
    t(n('a filter changed in the settings: the filters are back, with the change, once the settings close'), got === RELOADED && home() === 'plain,live', got + ' ' + home());
    got = await press();
    t(n('...and the next press shows them again'), got === `${SHOWN} ${RELOADED}` && home() === ALL, got);
    t(n('no page errors'), errors.length === 0, errors.join(' | '));
  }
  {
    const env = await boot({});
    let got = await env.press();
    t(n('with no filter on: a message says so, nothing is loaded again'), got === `${NONE} `, got);
    got = await env.inSettings(() => setting(env.win, 'removeGlobalShorts').click());
    const left = pageIds(env.parse(page('FEwhat_to_watch', everyKind())));
    t(n('...and a filter switched on after it hides at once'), got === RELOADED && left === ALL.replace('short,', ''), got + ' ' + left);
    const off = await boot(Object.assign({ enableAdBlock: false }, EVERY));
    got = await off.press();
    t(n('...the same with Ads shown, which leaves the filters out'), got === `${NONE} `, got);
  }
  {
    // Whatever hides something ends it when it is changed: the next press shows again, where it would hide else.
    const env = await boot(EVERY);
    const { win } = env;
    const typed = (key) => { setting(win, key).open(); win.document.querySelector('.foxtended-text-input').value = 'Another'; win.document.querySelector('[data-do="add"]').click(); };
    const changes = [['removeGlobalShorts', 'removeLiveVideos', 'removeUpcomingVideos', 'removeMembersOnly', 'removeFilmsToBuy', 'removeMixes', 'removeTopLiveGames', 'removeMostRelevant',
      'hideRecommendedVideos', 'hideWatchedVideos', 'hideDuplicateVideos', 'blockedWordsInNames'].map((key) => [key, () => setting(win, key).click()]),
    ['aiVideos', 'minVideoLength', 'maxVideoLength', 'maxVideoAge'].map((key) => [key, () => setting(win, key).step()]),
    ['blockedChannels', 'blockedKeywords', 'hiddenRows'].map((key) => [key, () => typed(key)]),
    [['subscriptionsFilters', () => setting(win, 'subscriptionsFilters').pick('Shorts')]]];
    const said = [];
    for (const [key, change] of [].concat(...changes)) {
      const before = await env.press();
      await env.inSettings(change);
      const after = await env.press();
      if (before.indexOf(SHOWN) !== 0 || after.indexOf(SHOWN) !== 0) said.push(`${key}: ${before} / ${after}`);
      await env.press();
    }
    t(n('a change of any of the filters ends it'), !said.length, said.join(' | '));
    await env.press();
    await env.inSettings(() => setting(win, 'enableAdBlock').click());
    const got = await env.press();
    t(n('...and of Ads, which switches them all off'), got === `${NONE} `, got);
  }
  {
    // On a video: it goes on, the rows under it change with the next answer.
    const env = await boot({ hideRecommendedVideos: true, hideWatchedVideos: true }, { page: 'WATCH', hash: '#/watch?v=abcdefghijk' });
    const under = () => {
      const { pivot } = env.parse({
        responseContext: { _pad: PAD }, currentVideoEndpoint: { watchEndpoint: { videoId: 'v' } },
        contents: { singleColumnWatchNextResults: { pivot: { sectionListRenderer: { contents: [row('', [tile('plain'), tile('watched', { watched: 100 })])] } } } }
      }).contents.singleColumnWatchNextResults;
      return pivot ? idsOf(pivot.sectionListRenderer.contents) : 'no rows';
    };
    const before = under();
    const got = await env.press();
    t(n('on a video: the kept pages go, the video is left alone'), got === `${SHOWN} ${EMPTIED}`, got);
    t(n('...its next answer has the rows under the player, whole'), before === 'no rows' && under() === 'plain,watched', before + ' ' + under());
  }
  {
    const env = await boot({ searchUploadDate: 'week', searchDuration: 'long', searchType: 'video', searchFeature: 'hdr' }, { page: 'SEARCH', hash: '#/search?q=tom%20%26%20jerry' });
    const ask = () => JSON.parse(env.win.JSON.stringify({ context: { client: {} }, query: 'tom & jerry' })).params;
    const results = () => idsOf(env.parse({ responseContext: { _pad: PAD }, contents: { sectionListRenderer: { contents: [row('', [tile('plain'), tile('old', { age: '3 years ago' })])] } } }).contents.sectionListRenderer.contents);
    const asked = ask();
    let got = asked + ' ' + results();
    t(n('a search with filters: it is asked for with them, an older video goes'), /^Eg/.test(asked) && /plain$/.test(got), got);
    got = await env.press();
    t(n('...Show hidden videos: the search is made again'), got === `${SHOWN} ${EMPTIED},search:tom & jerry`, got);
    got = ask() + ' ' + results();
    t(n('...without them, and nothing goes from the answer'), got === 'undefined plain,old', got);
    got = await env.press();
    t(n('...pressed again: with them'), got === `${HIDDEN} ${EMPTIED},search:tom & jerry` && ask() === asked, got + ' ' + ask());
  }
  for (const [key, value, next] of [['searchDuration', 'short', 'EgIYAw=='], ['searchType', 'video', 'EgIQAg=='], ['searchFeature', 'live', 'EgIoAQ=='], ['searchUploadDate', 'week', 'EgQIBBAB']]) {
    const env = await boot({ [key]: value }, { page: 'SEARCH', hash: '#/search?q=cats' });
    const ask = () => JSON.parse(env.win.JSON.stringify({ context: { client: {} }, query: 'cats' })).params;
    let got = await env.press() + ' ' + ask();
    t(n(`${key} alone is a filter too`), got === `${SHOWN} ${EMPTIED},search:cats undefined`, got);
    got = await env.inSettings(() => setting(env.win, key).step()) + ' ' + ask();
    t(n('...and a change of it puts them back, with the change'), got === `${EMPTIED},search:cats ${next}`, got);
  }
  {
    // A Short that opens all the same is closed while Shorts are hidden.
    const env = await boot({ removeGlobalShorts: true });
    const left = async () => {
      const { win } = env;
      win.document.body.className = 'WEB_PAGE_TYPE_SHORTS';
      await wait(150);
      const back = Array.from(win.document.querySelectorAll('.message')).some((el) => /^Short closed/.test(el.textContent));
      win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
      await wait(5000); // the message is gone
      const asked = env.names().split(',').includes('HISTORY_BACK');
      return back === asked ? back : 'told and done differ';
    };
    const before = await left();
    await env.press();
    const shown = await left();
    await env.press();
    t(n('a Short opened while they are shown stays open; it is closed before and after'), before === true && shown === false && await left() === true, `${before} ${shown}`);
  }
  {
    const env = await boot({ shortcut_key_blue: 'none' });
    const keys = ['shortcut_key_blue', 'shortcut_outside_blue'].map((key) => setting(env.win, key).open().some((line) => /^Show hidden videos/.test(line.textContent.trim())));
    t(n('a colour button can have it, in a video and outside one'), keys.join() === 'true,true', keys.join());
  }
});
