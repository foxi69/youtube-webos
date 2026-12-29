/**
 * The red bar of the video just watched (watched-bar.js): what YouTube's own watch time pings say goes into the tiles of the
 * answers it keeps, which it draws its pages from again on Back.
 *
 * Usage: node bench/watched-bar-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage } = require('./harness.cjs');

const { t, run } = createReporter();

const ID = { a: 'aaaaaaaaaaa', b: 'bbbbbbbbbbb', c: 'ccccccccccc', d: 'ddddddddddd', e: 'eeeeeeeeeee', f: 'fffffffffff' };

const tile = (videoId, header, contentType = 'TILE_CONTENT_TYPE_VIDEO') => ({
  tileRenderer: { contentType, contentId: videoId, onSelectCommand: { watchEndpoint: { videoId } }, header: header && { tileHeaderRenderer: header } }
});
const tileBar = (percentDurationWatched) => ({ thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched } });
const lockup = (contentId, overlays) => ({
  lockupViewModel: { contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', contentId, contentImage: { thumbnailViewModel: Object.assign({ image: {} }, overlays && { overlays }) } }
});
const lockupBar = (startPercent) => ({ thumbnailOverlayProgressBarViewModel: { startPercent } });
const LENGTH = { thumbnailOverlayTimeStatusRenderer: { text: { simpleText: '2:00' } } };
const BADGES = [{ thumbnailBadgeViewModel: { text: '2:00' } }];

/** A page of rows, as text long enough for the hook. */
const page = (items, loggedIn = '1') => JSON.stringify({
  responseContext: { serviceTrackingParams: [{ service: 'CSI' }, { service: 'GFEEDBACK', params: [{ key: 'e', value: '0' }, { key: 'logged_in', value: loggedIn }] }], filler: 'x'.repeat(200) },
  contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: { sectionListRenderer: { contents: [
    { shelfRenderer: { content: { horizontalListRenderer: { items } } } }] } } } } } }
});
const ping = (id, more) => `https://www.youtube.com/api/stats/watchtime?ns=yt&el=leanback&cpn=x${id}&cmt=0&len=120.000${more}&docid=${id}`;

function boot({ bodyClass = 'WEB_PAGE_TYPE_WATCH', config = {}, loggedIn } = {}) {
  const sent = [];
  const { win, errors } = bootPage({
    bodyClass,
    config: Object.assign({ enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableAutoLogin: false }, config),
    consoleErrors: false,
    xhr: class { open(method, url) { this.url = String(url); } send() { sent.push(this.url); } setRequestHeader() { } getResponseHeader() { return null; } addEventListener() { } },
    fetch: (resource) => { sent.push(typeof resource === 'string' ? resource : resource.url); return Promise.resolve({ ok: true, status: 204 }); }
  });
  const load = (items) => win.JSON.parse(page(items, loggedIn)).contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items;
  return { win, errors, sent, load, watch: (id, more) => win.fetch(ping(id, more)) };
}
const overlaysOf = (item) => JSON.stringify(item.tileRenderer ? item.tileRenderer.header.tileHeaderRenderer.thumbnailOverlays : item.lockupViewModel.contentImage.thumbnailViewModel.overlays);
const same = (name, item, want) => t(name, overlaysOf(item) === JSON.stringify(want), overlaysOf(item));

run(async () => {
  {
    const { win, errors, sent, load, watch } = boot();
    const [plain, bare, played, badge, blank, list] = load([tile(ID.a, { thumbnailOverlays: [LENGTH] }), tile(ID.b, {}), tile(ID.c, { thumbnailOverlays: [tileBar(80)] }),
      lockup(ID.d, [{ thumbnailBottomOverlayViewModel: { badges: BADGES } }]), lockup(ID.e), tile(ID.a, { thumbnailOverlays: [] }, 'TILE_CONTENT_TYPE_PLAYLIST')]);
    const [again] = load([tile(ID.a, {})]);
    watch(ID.a, '&st=0&et=30');
    t('the ping goes out', sent.filter((url) => url === ping(ID.a, '&st=0&et=30')).length === 1, sent.join());
    same('a tile gets the bar', plain, [LENGTH, tileBar(25)]);
    same('so does the same video of another answer', again, [tileBar(25)]);
    same('not the playlist it is the first of', list, []);
    same('nor another video', bare, undefined);
    watch(ID.a, '&st=30%2C80&et=40%2C90');
    same('the last stretch played counts', plain, [LENGTH, tileBar(75)]);
    watch(ID.a, '&st=0&et=0&final=1');
    same('a ping that played nothing changes nothing', plain, [LENGTH, tileBar(75)]);
    watch(ID.a, '&st=10&et=60');
    same('gone back in the video: the bar goes back', plain, [LENGTH, tileBar(50)]);
    const x = new win.XMLHttpRequest();
    x.open('GET', ping(ID.b, '&st=0&et=60'), true);
    x.send();
    same('by XMLHttpRequest too, on a tile with nothing over its picture', bare, [tileBar(50)]);

    watch(ID.c, '&st=0&et=30');
    same("never under YouTube's own", played, [tileBar(80)]);
    watch(ID.c, '&st=100&et=114');
    same('but over it', played, [tileBar(95)]);
    watch(ID.c, '&st=10&et=60');
    same("and back to YouTube's own at the lowest", played, [tileBar(80)]);

    watch(ID.d, '&st=0&et=126');
    same('a lockup gets the bar beside its badges, 100 at most', badge, [{ thumbnailBottomOverlayViewModel: { badges: BADGES, progressBar: lockupBar(100) } }]);
    watch(ID.d, '&st=0&et=12');
    same('and has one bar only', badge, [{ thumbnailBottomOverlayViewModel: { badges: BADGES, progressBar: lockupBar(10) } }]);
    watch(ID.e, '&st=0&et=60');
    same('a lockup with nothing over its picture', blank, [{ thumbnailBottomOverlayViewModel: { progressBar: lockupBar(50) } }]);
    t('no errors', errors.length === 0, errors[0]);
  }
  {
    const { win, load, watch, errors } = boot();
    const [live, over, odd, headless] = load([tile(ID.a, {}), tile(ID.b, {}), tile(ID.c, {}), tile(ID.d)]);
    watch(ID.a, '&live=live&st=0&et=60');
    watch(ID.a, '&live=dvr&st=0&et=60');
    same('a live stream gets no bar', live, undefined);
    watch(ID.b, '&live=post&st=0&et=60');
    same('one that is over does', over, [tileBar(50)]);
    win.fetch(ping(ID.c, '&st=0&et=60').replace('&len=120.000', ''));
    win.fetch(ping(ID.c, ''));
    win.fetch(ping(ID.c, '&st=0&et=0.1'));
    win.fetch('https://www.youtube.com/api/stats/watchtime');
    watch(ID.d, '&st=0&et=60');
    same('a ping without a length or a stretch, or with a moment only: no bar', odd, undefined);
    t('a tile without a picture stays as it is', headless.tileRenderer.header === undefined);
    win.fetch(ping(ID.c, '&st=0&et=60').replace('/watchtime', '/qoe'));
    same('nor by another ping', odd, undefined);
    watch(ID.c, '&st=0&et=60');
    same('a whole one draws it', odd, [tileBar(50)]);
    t('no errors on odd pings', errors.length === 0, errors[0]);
    const more = win.JSON.parse(JSON.stringify({ responseContext: { filler: 'x'.repeat(200) }, continuationContents: { horizontalListContinuation: { items: [tile(ID.f, {})] } } }));
    watch(ID.f, '&st=0&et=60');
    same('more of a row, in an answer that does not say who it is for', more.continuationContents.horizontalListContinuation.items[0], [tileBar(50)]);
  }
  for (const [name, options, more, want] of [
    ['a guest', { loggedIn: '0' }, '', undefined],
    ['a Short', { bodyClass: 'WEB_PAGE_TYPE_SHORTS' }, '', undefined],
    ["a tile's preview", { bodyClass: 'WEB_PAGE_TYPE_BROWSE' }, '&autoplay=1&vis=5', undefined],
    ['a video opened from its preview', {}, '&autoplay=1', [tileBar(50)]],
    ['everything switched off', { config: { enableAdBlock: false, extendLongPressMenu: false } }, '', [tileBar(50)]]
  ]) {
    const { load, watch } = boot(options);
    const [item] = load([tile(ID.a, {})]);
    watch(ID.a, '&st=0&et=60' + more);
    same(`${name}: ${want ? 'the bar' : 'no bar'}`, item, want);
  }
  {
    const { load, watch } = boot();
    const id = (n) => ('v' + n + 'xxxxxxxxxxx').slice(0, 11);
    const items = load(Array.from({ length: 1001 }, (_, n) => tile(id(n), {})));
    watch(id(0), '&st=0&et=60');
    watch(id(1), '&st=0&et=60');
    same('of more than 1000 videos the one seen longest ago is let go', items[0], undefined);
    same('the others are kept', items[1], [tileBar(50)]);
    const copies = Array.from({ length: 9 }, () => load([tile(ID.f, {})])[0]);
    watch(ID.f, '&st=0&et=60');
    same('of more than 8 tiles of a video the oldest is let go', copies[0], undefined);
    same('the 8 after it are kept', copies[1], [tileBar(50)]);
    load([tile(id(2), {})]);
    load(Array.from({ length: 999 }, (_, n) => tile(id(n + 2000), {})));
    watch(id(2), '&st=0&et=90');
    same('a video seen again counts from then', items[2], [tileBar(75)]);
  }
});
