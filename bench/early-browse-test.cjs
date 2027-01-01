/**
 * A home screen that YouTube drew before the userScript came is asked for once
 * more, so that it goes through the filters (early-browse.js). One still on its
 * way is filtered in place, and not asked for again.
 *
 * Usage: node bench/early-browse-test.cjs [bundle] [legacy|modern]
 */
const { createReporter, bootPage, wait, stepTime, UA } = require('./harness.cjs');

const { t, run } = createReporter();
stepTime();
const pageClass = (page) => (page ? 'WEB_PAGE_TYPE_' + page : 'landscape');
const BROWSE = 'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false';

async function reloads({ listed = [BROWSE], pending = false, pages = ['BROWSE'] }) {
  const sent = [];
  const instance = { resolveCommand: (cmd) => { sent.push(cmd); } };
  const { win } = bootPage({
    bodyClass: pageClass(pages[0]),
    url: 'https://www.youtube.com/tv?is_account_switch=1#/',
    userAgent: UA.webos23,
    ignoreNavigation: true,
    consoleErrors: false,
    config: { enableAutoLogin: false, enableSponsorBlock: false, thumbnailQuality: 'off' },
    fetch: () => Promise.reject(new Error('offline')),
    setup: (w) => {
      w._yttv = { resolver: Object.assign(function Resolver() { }, { instance }) };
      w.performance.getEntriesByType = (type) => (type === 'resource' ? listed.map((name) => ({ name })) : []);
      if (pending) w.pendingEarlyBrowse = w.Promise.resolve({ response: { responseContext: {} } });
    }
  });
  await wait(300);
  const counts = [];
  const count = () => counts.push(sent.filter((cmd) => cmd.signalAction && cmd.signalAction.signal === 'SOFT_RELOAD_PAGE').length);
  count();
  for (const page of pages.slice(1)) {
    win.document.body.className = pageClass(page);
    await wait(100);
    count();
  }
  win.close();
  return counts.join();
}

const video = (id) => ({ tileRenderer: { style: 'TILE_STYLE_YTLR_DEFAULT', contentId: id, onSelectCommand: { watchEndpoint: { videoId: id } } } });
const row = (items, header) => ({ shelfRenderer: { headerRenderer: header, content: { horizontalListRenderer: { items } } } });
const named = { serviceTrackingParams: [{ service: 'GFEEDBACK', params: [{ key: 'browse_id', value: 'FEwhat_to_watch' }] }], pad: 'z'.repeat(5000) };
const home = (...rows) => ({ responseContext: named, contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: { sectionListRenderer: { contents: rows } } } } } } });
const ids = (items) => items.map((x) => (x.tileRenderer ? x.tileRenderer.contentId : Object.keys(x)[0])).join();

/** A Home on its way: what is left of it, how often it was made into text, and the hook for what comes after it. */
async function inPlace(response, config) {
  let texts = 0;
  let NS;
  let early;
  const { win } = bootPage({
    bodyClass: pageClass('BROWSE'),
    url: 'https://www.youtube.com/tv#/',
    userAgent: UA.webos23,
    ignoreNavigation: true,
    config: Object.assign({ enableAutoLogin: false, enableSponsorBlock: false, thumbnailQuality: 'off' }, config),
    fetch: () => Promise.reject(new Error('offline')),
    setup: (w) => {
      NS = w.JSON.stringify;
      w.JSON.stringify = function (value) {
        if (value && value.responseContext) texts++;
        return NS.apply(this, arguments);
      };
      early = w.JSON.parse(NS(response));
      w.pendingEarlyBrowse = w.Promise.resolve({ response: early });
    }
  });
  await wait(300);
  const more = (...list) => ids(win.JSON.parse(NS({ responseContext: named, continuationContents: { horizontalListContinuation: { items: list.map(video) } } }))
    .continuationContents.horizontalListContinuation.items);
  return { early, texts, more };
}

run(async () => {
  t('Home drawn before the script: asked for again, once', await reloads({ pages: ['BROWSE', 'WATCH', 'BROWSE'] }) === '1,1,1');
  t('...not drawn yet: asked for again when it is, once', await reloads({ pages: ['', 'BROWSE', 'BROWSE focused'] }) === '0,1,1');
  t('...a video open meanwhile is left alone, and Home after it, which YouTube asks for itself',
    await reloads({ pages: ['WATCH', 'WATCH focused', 'BROWSE'] }) === '0,0,0');
  t('Home still on its way: filtered in place, not asked for again', await reloads({ pending: true }) === '0');
  t('Home not asked for yet: the hook sees it, nothing is sent', await reloads({ listed: ['https://www.youtube.com/youtubei/v1/guide'] }) === '0');

  const listOf = (r) => r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents;
  const first = () => home(row([{ adSlotRenderer: {} }, video('aaaaaaaaaaa'), video('bbbbbbbbbbb')]));
  let got = await inPlace(first(), {});
  t('Home on its way: filtered, and not made into text for it', ids(listOf(got.early)[0].shelfRenderer.content.horizontalListRenderer.items) === 'aaaaaaaaaaa,bbbbbbbbbbb' &&
    got.texts === 0, `${got.texts} times; ${JSON.stringify(listOf(got.early))}`);
  t('...the repeats kept while they are not hidden', got.more('bbbbbbbbbbb', 'ccccccccccc') === 'bbbbbbbbbbb,ccccccccccc');
  // Hide Repeated Videos must know whether there are chips over a row: the list of the one chosen is another.
  got = await inPlace(first(), { hideDuplicateVideos: true });
  let more = got.more('bbbbbbbbbbb', 'ccccccccccc');
  t('Repeated videos hidden: made into text once, and a later part leaves out what Home showed', got.texts === 1 && more === 'ccccccccccc', `${got.texts} times, ${more}`);
  got = await inPlace(home(row([video('aaaaaaaaaaa'), video('bbbbbbbbbbb')], { chipCloudRenderer: { chips: [] } })), { hideDuplicateVideos: true });
  more = got.more('bbbbbbbbbbb', 'ccccccccccc');
  t('...with chips over the row, it is whole', more === 'bbbbbbbbbbb,ccccccccccc', more);
  // Carry the preview on, alone: none of the other preview settings wants the walk.
  const preview = video('aaaaaaaaaaa');
  preview.tileRenderer.onFocusCommand = { startInlinePlaybackCommand: { blockAdoption: true } };
  got = await inPlace(home(row([preview])), { continuePreviews: true, previewsOpenVideo: true, playlistPreviews: true, keepFocusedRowSize: false, forceQuality: 'off' });
  const command = JSON.stringify(listOf(got.early)[0].shelfRenderer.content.horizontalListRenderer.items[0].tileRenderer.onFocusCommand);
  t('its previews carry on when opened, as the later ones', command === '{"startInlinePlaybackCommand":{"blockAdoption":false}}', command);
  preview.tileRenderer.onFocusCommand = { startInlinePlaybackCommand: { autotransitionDelayMs: 39000, forceSeamlessAutotransition: true } };
  got = await inPlace(home(row([preview])), { previewsOpenVideo: 10, playlistPreviews: true, keepFocusedRowSize: false, forceQuality: 'off' });
  const timed = JSON.stringify(listOf(got.early)[0].shelfRenderer.content.horizontalListRenderer.items[0].tileRenderer.onFocusCommand);
  t('...and open their video after the time chosen', timed === '{"startInlinePlaybackCommand":{"autotransitionDelayMs":10000,"forceSeamlessAutotransition":true}}', timed);
  // A Home of a shape not known here goes through the search for lists.
  got = await inPlace({ responseContext: named, newHome: { inner: { gridRenderer: { items: [{ adSlotRenderer: {} }, video('aaaaaaaaaaa')] } } } }, {});
  t('a Home of no known shape: its ads go too', ids(got.early.newHome.inner.gridRenderer.items) === 'aaaaaaaaaaa', JSON.stringify(got.early.newHome));
});
