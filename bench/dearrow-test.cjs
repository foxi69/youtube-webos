/**
 * DeArrow (src/dearrow) against the built bundle: a response goes through the
 * JSON.parse hook, branding comes from a stubbed API, and the tiles end up
 * with the right title and thumbnail, in the stored response and on screen.
 * The lookups name only a hash prefix (one request per prefix), except the
 * random frame's time of a video nobody submitted anything for; crowdsourced
 * titles and thumbnails when trusted (a downvoted title is not); the
 * thumbnail drawn as a 16:9 copy; the random frame with the start frame
 * standing in; the Original and Blank fallbacks; lockups as well as tiles;
 * the badge; a known video rewritten inside the parse; a big answer that does
 * not evict the asked video; DeArrow switched off putting back what it
 * replaced; the panel section; and title formatting: every format in the
 * webOS 22 environment, Title Case alone in the webOS 3 one.
 *
 * Usage: node bench/dearrow-test.cjs [bundle] [legacy|modern]
 */
const crypto = require('crypto');
const { createReporter, bootPage, flavorFromArgs, wait, stepTime, setting, settingRows } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const pad = 'z'.repeat(600);
const prefixOf = (id) => crypto.createHash('sha256').update(id).digest('hex').slice(0, 4);
// Every one of these videos has had its lookup started (its prefix asked for):
// a wait on the four downloads alone can end with the rest still in title
// resolution, where a settings change drops them before they reach the queue.
const allAsked = (fetched, ids) => ids.every((id) => fetched.some((u) => u.endsWith('/' + prefixOf(id))));
// Every tile of the answer shows its crowdsourced title ('Calm ...'): each
// video is past its title decision, where its thumbnail decision starts, so
// after a moment each has asked for its thumbnail: four download and the
// rest wait for a slot. That is the state the queue checks start from.
const allQueued = async (answer, images, count) => {
  const titled = await waitFor(() => itemsOf(answer).every((item) => /^Calm /.test(tileTitle(item))), 2000);
  await wait(30);
  return titled && count() === 4;
};

const { t, run } = createReporter();
stepTime();
/**
 * Resolves once `fn()` holds, or after `ms` with whatever it says then (the
 * harness's until() answers true or false instead).
 */
function waitFor(fn, ms) {
  const end = Date.now() + ms;
  const poll = () => (fn() || Date.now() >= end ? Promise.resolve(fn()) : wait(10).then(poll));
  return poll();
}

// What the branding server knows, by video id: the prefix answer holds the
// videos with a submission; the by-id answer is a 404 with the random time
// for the others.
const BRANDING = {
  // A crowdsourced title (with a ">" marker) and thumbnail.
  custom00001: {
    titles: [{ title: 'the >iPhone review', original: false, votes: 2, locked: false }],
    thumbnails: [{ timestamp: 12.5, original: false, votes: 1, locked: false }],
    randomTime: 0.3, videoDuration: 100
  },
  // A downvoted title and no thumbnail: the original title, the fallback thumbnail.
  downvoted01: {
    titles: [{ title: 'Bad', original: false, votes: -1, locked: false }],
    thumbnails: [], randomTime: 0.5, videoDuration: 200
  },
  // The community kept the original title.
  keepsorig01: {
    titles: [{ title: 'Original wins', original: true, votes: 5, locked: false }, { title: 'Worse', original: false, votes: 0 }],
    thumbnails: [], randomTime: 0.1, videoDuration: 50
  }
};
// Nobody submitted anything: not in any prefix answer.
const NOSUBMIT = { nosubmit001: { randomTime: 0.25, videoDuration: 120 } };

function boot(cfg, opts = {}) {
  const errors = [];
  const fetched = [];
  const images = [];
  const pendingBranding = [];
  const pendingImages = [];
  const pendingHeads = [];
  // opts.head: what a HEAD of a thumbnail answers, after opts.head.delay ms:
  // its Content-Length (a small one is YouTube's grey placeholder, a missing size).
  const FakeXHR = class {
    open(method) { this._method = method; }
    send() {
      if (!opts.head || this._method !== 'HEAD') return;
      const finish = () => { this.status = 200; if (this.onload) this.onload(); };
      if (opts.head.hold) pendingHeads.push(finish);
      else setTimeout(finish, opts.head.delay);
    }
    setRequestHeader() { }
    getResponseHeader(name) { return opts.head && name === 'Content-Length' ? String(opts.head.length) : null; }
    addEventListener() { }
  };
  // The page's own JSON.stringify, taken before the bundle hooks JSON: it
  // writes the configuration and, later, the responses given to parse().
  let NS;
  const writeConfig = (win) => {
    NS = win.JSON.stringify;
    win.localStorage.setItem('foxtended-configuration', NS(Object.assign({
      enableAdBlock: true, enableLegacyEmojiFix: false, enableSponsorBlock: false,
      enableReturnYouTubeDislike: false, thumbnailQuality: 'off', enableAutoLogin: false,
      enableDeArrow: true, dearrowTitleFormatting: 'disable', dearrowThumbnailFallback: 'original'
    }, cfg)));
  };
  const fakeFetch = (url) => {
    url = String(url);
    fetched.push(url);
    if (url.indexOf('/oembed?') !== -1 && opts.onOembed) opts.onOembed();
    if (url.indexOf('/oembed?') !== -1 && opts.failOembed-- > 0) return Promise.reject(new Error('offline'));
    const byId = /[?&]videoID=([\w-]{11})/.exec(url);
    if (byId) {
      if (opts.slowById) return opts.slowById();
      // The last of them an error answer, the ones before it no answer at all.
      if (opts.failById > 0) return --opts.failById ? Promise.reject(new Error('offline')) : Promise.resolve({ ok: false, status: 503, json: () => Promise.reject(new Error('no JSON')) });
      const body = BRANDING[byId[1]] || NOSUBMIT[byId[1]] || { titles: [], thumbnails: [], randomTime: 0.5, videoDuration: 60 };
      const none = !BRANDING[byId[1]];
      return Promise.resolve({ ok: !none, status: none ? 404 : 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
    }
    const prefix = url.split('/').pop();
    const answer = {};
    const all = Object.assign({}, BRANDING, opts.extra || {});
    for (const id of Object.keys(all)) if (prefixOf(id) === prefix) answer[id] = all[id];
    const any = Object.keys(answer).length > 0;
    const reply = any
      ? { ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(answer))) }
      : { ok: false, status: 404, json: () => Promise.reject(new Error('not json')) };
    if (opts.holdBranding) return new Promise((resolve) => pendingBranding.push(() => resolve(reply)));
    // A slow server, as a TV saw right after the app started (8 s).
    return opts.brandingDelay ? new Promise((r) => setTimeout(() => r(reply), opts.brandingDelay)) : Promise.resolve(reply);
  };
  // After the environment of the build is applied, like the fetch above.
  const stubs = (win) => {
    // Without a connection, and the TV says so: a request that fails is not sent twice.
    if (opts.failOembed || opts.failById) Object.defineProperty(win.navigator, 'onLine', { value: false, configurable: true });
    // Images: submitted frames and YouTube's load; random frames still rendering do not (204).
    win.Image = class {
      set src(url) {
        images.push(url);
        this._src = url;
        const ytimg = new URL(url).hostname === 'i.ytimg.com';
        const ok = ytimg || (url.indexOf('time=12.5') !== -1 && !(opts.failFrames-- > 0)) || (opts.randomReady && url.indexOf('time=') !== -1);
        // The grey placeholder YouTube answers for a frame a live stream does not have.
        const placeholder = url.indexOf('/vi/livestream1/hq') !== -1;
        this.naturalWidth = placeholder ? 120 : ytimg ? 480 : 1280;
        this.naturalHeight = placeholder ? 90 : ytimg ? 360 : 720;
        const finish = () => (ok ? this.onload && this.onload() : this.onerror && this.onerror());
        if (opts.holdImages) pendingImages.push({ url, finish });
        else setTimeout(finish, opts.imageDelay || 0);
      }
      get src() { return this._src; }
    };
    win.HTMLCanvasElement.prototype.getContext = function () {
      const canvas = this;
      return { drawImage: (img) => { canvas._src = img._src; } };
    };
    if (modern) {
      win.HTMLCanvasElement.prototype.toBlob = function (done) {
        const src = this._src;
        setTimeout(() => done({ size: this.width * this.height, src }), 0);
      };
      win.URL.createObjectURL = (b) => 'blob:https://www.youtube.com/COPY#' + encodeURIComponent(b.src);
      win.URL.revokeObjectURL = () => { };
    } else {
      // No toBlob, as on webOS 3 and 4: the data URL path.
      win.HTMLCanvasElement.prototype.toBlob = undefined;
      win.HTMLCanvasElement.prototype.toDataURL = function () {
        return 'data:image/jpeg;base64,COPY' + encodeURIComponent(this._src);
      };
    }
    if (opts.noPictographic) {
      const check = (args) => { if (/Extended_Pictographic/.test(String(args[0]))) throw new win.SyntaxError('Invalid property name'); };
      win.RegExp = new Proxy(win.RegExp, {
        construct(target, args) { check(args); return Reflect.construct(target, args); },
        apply(target, self, args) { check(args); return Reflect.apply(target, self, args); }
      });
    }
    // jsdom lays nothing out: a tile is on screen only when render() says so.
    win.HTMLElement.prototype.getBoundingClientRect = function () {
      return this.__box || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    };
  };
  const { win, frames } = bootPage({
    xhr: FakeXHR,
    // Animation frames run when the test pumps them.
    raf: 'manual',
    setup: writeConfig,
    // The legacy environment has no Element#remove here.
    restoreRemove: false,
    fetch: fakeFetch,
    beforeEval: stubs,
    // Page script errors only, and their messages as they are (without the
    // harness's 'jsdomError: ' in front).
    consoleErrors: false,
    onError: (text) => errors.push(text.replace(/^jsdomError: /, ''))
  });
  const parse = (obj) => win.JSON.parse(NS(obj));
  const config = () => JSON.parse(win.localStorage.getItem('foxtended-configuration'));
  const pump = () => { frames.pump(); };
  return { win, errors, fetched, images, parse, config, pump, pendingBranding, pendingImages, pendingHeads };
}

function tile(id, title, { badge } = {}) {
  const items = [{ lineItemRenderer: { text: { runs: [{ text: 'Channel' }] } } }];
  if (badge) items.push({ lineItemRenderer: { badge: { metadataBadgeRenderer: { label: '4K', style: 'BADGE_STYLE_TYPE_SIMPLE' } } } });
  return {
    tileRenderer: {
      contentId: id, contentType: 'TILE_CONTENT_TYPE_VIDEO',
      onSelectCommand: { watchEndpoint: { videoId: id } },
      header: {
        tileHeaderRenderer: {
          thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { text: { simpleText: '10:00' } } }],
          thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' }] }
        }
      },
      metadata: { tileMetadataRenderer: { title: { simpleText: title }, lines: [{ lineRenderer: { items } }] } }
    }
  };
}

function lockup(id, title) {
  return {
    lockupViewModel: {
      contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
      contentImage: { thumbnailViewModel: { image: { sources: [{ url: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' }] } } },
      metadata: { lockupMetadataViewModel: { title: { content: title } } }
    }
  };
}

function browse(items) {
  return {
    responseContext: { _pad: pad }, contents: {
      tvBrowseRenderer: {
        content: {
          tvSurfaceContentRenderer: {
            content: {
              sectionListRenderer: {
                contents: [{
                  shelfRenderer: {
                    title: { runs: [{ text: 'Recommended' }] },
                    content: { horizontalListRenderer: { items } }
                  }
                }]
              }
            }
          }
        }
      }
    }
  };
}
const itemsOf = (r) => r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content
  .sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items;
const tileTitle = (item) => item.tileRenderer.metadata.tileMetadataRenderer.title.simpleText;
const tileThumb = (item) => item.tileRenderer.header.tileHeaderRenderer.thumbnail.thumbnails[0].url;

/** Draws a tile the way the TV app does: the thumbnail as a background, the title as text. */
function render(win, item, { onScreen = false } = {}) {
  const tr = item.tileRenderer;
  const el = win.document.createElement('ytlr-tile-renderer');
  el.setAttribute('data-id', tr.contentId);
  el.innerHTML = '<ytlr-thumbnail-details></ytlr-thumbnail-details>' +
    '<ytlr-tile-metadata-renderer><div><yt-formatted-string></yt-formatted-string></div>' +
    // The channel line and the views line, as on a webOS 25 TV.
    '<ytlr-line>Channel</ytlr-line><ytlr-line>1 M views</ytlr-line></ytlr-tile-metadata-renderer>';
  el.querySelector('ytlr-thumbnail-details').style.backgroundImage = `url("${tileThumb(item)}")`;
  el.querySelector('yt-formatted-string').textContent = tileTitle(item);
  if (onScreen) el.__box = { left: 100, top: 100, right: 400, bottom: 300, width: 300, height: 200 };
  win.document.querySelector('ytlr-app').appendChild(el);
  return el;
}
/**
 * Draws a search result the way a webOS 25 TV does (2026-11): a lockup whose
 * thumbnail is an <image> element (made by the app, not parsed) with the
 * background, and whose title is a yt-core-attributed-string; its channel
 * line is one too.
 */
function renderLockup(win, item, { onScreen = false } = {}) {
  const lv = item.lockupViewModel;
  const el = win.document.createElement('yt-lockup-view-model');
  el.innerHTML = '<ytlr-playback-preview><yt-collection-thumbnail-view-model><thumbnail><div></div></thumbnail>' +
    '</yt-collection-thumbnail-view-model><yt-lockup-metadata-view-model><yt-core-attributed-string></yt-core-attributed-string>' +
    '<yt-content-metadata-view-model><yt-metadata-row><yt-core-attributed-string>Channel</yt-core-attributed-string>' +
    '</yt-metadata-row></yt-content-metadata-view-model></yt-lockup-metadata-view-model></ytlr-playback-preview>';
  const image = win.document.createElement('image');
  const sources = lv.contentImage && lv.contentImage.thumbnailViewModel ? lv.contentImage.thumbnailViewModel.image.sources : [];
  if (sources.length) image.style.backgroundImage = `url("${sources[0].url}")`;
  el.querySelector('thumbnail div').appendChild(image);
  el.querySelector('yt-lockup-metadata-view-model > yt-core-attributed-string').textContent = lv.metadata.lockupMetadataViewModel.title.content;
  if (onScreen) el.__box = { left: 100, top: 100, right: 400, bottom: 300, width: 300, height: 200 };
  win.document.querySelector('ytlr-app').appendChild(el);
  return el;
}
const lockupTitle = (el) => el.querySelector('yt-lockup-metadata-view-model > yt-core-attributed-string').textContent;
const lockupThumb = (el) => decodeURIComponent(el.querySelector('thumbnail image').style.backgroundImage);
const shownTitle = (el) => el.querySelector('yt-formatted-string').textContent;
const shownThumb = (el) => decodeURIComponent(el.querySelector('ytlr-thumbnail-details').style.backgroundImage);

run(async () => {
  // ---- Titles, by hash prefix ----
  {
    const { win, fetched, parse, errors } = boot({});
    const original = tile('custom00001', "You WON'T believe THIS phone");
    const el = render(win, original);
    const first = parse(browse([original, tile('downvoted01', 'Original title'), lockup('keepsorig01', 'Original wins')]));
    await waitFor(() => tileTitle(itemsOf(first)[0]) !== "You WON'T believe THIS phone", 2000);
    t('the lookups name hash prefixes only',
      fetched.length > 0 && fetched.every((u) => /^https:\/\/sponsor\.ajay\.app\/api\/branding\/[0-9a-f]{4}$/.test(u)), fetched.join(' '));
    t('one request per prefix', new Set(fetched).size === fetched.length, fetched.join(' '));
    const [custom, downvoted, kept] = itemsOf(first);
    t('the crowdsourced title, its ">" marker taken out', tileTitle(custom) === 'the iPhone review', tileTitle(custom));
    t('a downvoted title is not shown', tileTitle(downvoted) === 'Original title', tileTitle(downvoted));
    t('a title the community kept original stays (lockup)',
      kept.lockupViewModel.metadata.lockupMetadataViewModel.title.content === 'Original wins');
    t('with the Original fallback, the thumbnail of a video without a submitted one stays',
      tileThumb(downvoted) === 'https://i.ytimg.com/vi/downvoted01/hqdefault.jpg', tileThumb(downvoted));
    await waitFor(() => shownTitle(el) === 'the iPhone review', 1500);
    t('the tile on screen gets the title too', shownTitle(el) === 'the iPhone review', shownTitle(el));
    // Drawn before the answer, so without YouTube's badge: the logo goes in front of its last line.
    const lines = el.querySelectorAll('ytlr-line');
    t('a tile drawn before the answer shows the logo on its last line',
      lines[1].hasAttribute('data-foxtended-dearrow-badge') && !lines[0].hasAttribute('data-foxtended-dearrow-badge'));

    // A known video: rewritten inside the parse, no request.
    const asked = fetched.length;
    const again = parse(browse([lockup('custom00001', "You WON'T believe THIS phone")]));
    t('a known video is rewritten before YouTube sees it, without a request',
      itemsOf(again)[0].lockupViewModel.metadata.lockupMetadataViewModel.title.content === 'the iPhone review' && fetched.length === asked,
      fetched.length - asked);
    // The search results' other lockups: a song is a video too, a film is not.
    const [song, film] = ['LOCKUP_CONTENT_TYPE_MUSIC', 'LOCKUP_CONTENT_TYPE_MOVIE'].map((type) => {
      const item = lockup('custom00001', 'As YouTube has it');
      item.lockupViewModel.contentType = type;
      return itemsOf(parse(browse([item])))[0].lockupViewModel.metadata.lockupMetadataViewModel.title.content;
    });
    t('a song in the search results is rewritten like a video, a film is left alone', song === 'the iPhone review' && film === 'As YouTube has it',
      song + ' / ' + film);
    t('no jsdomError (titles)', errors.length === 0, errors[0]);
  }

  // ---- Thumbnails: the submitted frame, the badge ----
  {
    const { win, images, parse } = boot({ dearrowThumbnailFallback: 'original' });
    const item = tile('custom00001', 'Clickbait', { badge: true });
    const el = render(win, item);
    const r = parse(browse([item]));
    await waitFor(() => tileThumb(itemsOf(r)[0]).indexOf('COPY') !== -1, 2000);
    const thumb = tileThumb(itemsOf(r)[0]);
    t('the thumbnail is a copy of the submitted frame', thumb.indexOf('COPY') !== -1 &&
      decodeURIComponent(thumb).indexOf('dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=custom00001&time=12.5') !== -1, thumb);
    t('the submitted frame is asked for with officialTime', images.some((u) => u.indexOf('time=12.5&officialTime=true') !== -1), images.join(' '));
    const items = itemsOf(r)[0].tileRenderer.metadata.tileMetadataRenderer.lines[0].lineRenderer.items;
    t('the DeArrow badge joins the line after "4K"', items.length === 3 &&
      items[2].lineItemRenderer.badge.metadataBadgeRenderer.label === '◉', JSON.stringify(items));
    await waitFor(() => shownThumb(el).indexOf('COPY') !== -1, 1500);
    t('the tile on screen gets the thumbnail', shownThumb(el).indexOf('COPY') !== -1, shownThumb(el));
  }

  // ---- Search results: a lockup drawn before the answer gets it on screen too ----
  {
    const { win, parse, errors } = boot({ dearrowThumbnailFallback: 'original' });
    const item = lockup('custom00001', 'Clickbait');
    const el = renderLockup(win, item, { onScreen: true });
    parse(browse([item]));
    await waitFor(() => lockupTitle(el) === 'the iPhone review' && lockupThumb(el).indexOf('COPY') !== -1, 2500);
    t('search result (lockup) on screen: DeArrow\'s title', lockupTitle(el) === 'the iPhone review', lockupTitle(el));
    t('...and its thumbnail', lockupThumb(el).indexOf('COPY') !== -1, lockupThumb(el));
    t('...its channel line untouched', el.querySelector('yt-metadata-row').textContent === 'Channel');
    // A mix shows the thumbnail of its first video (webOS 26, 2026-12-18): its own name stays.
    const mix = renderLockup(win, lockup('custom00001', 'Mix'), { onScreen: true });
    mix.__instance = { props: { data: { contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST', contentId: 'RDcustom00001' } } };
    const again = renderLockup(win, lockup('custom00001', 'Clickbait'), { onScreen: true });
    again.__instance = { props: { data: { contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', contentId: 'custom00001' } } };
    parse(browse([lockup('custom00001', 'Clickbait')]));
    await waitFor(() => lockupTitle(again) === 'the iPhone review', 2500);
    t('a mix with that video\'s thumbnail keeps its title and thumbnail', lockupTitle(again) === 'the iPhone review' &&
      lockupTitle(mix) === 'Mix' && lockupThumb(mix).indexOf('COPY') === -1, `${lockupTitle(again)} / ${lockupTitle(mix)}`);
    // YouTube's frame (4:3, the picture between bars) in the lockup's 16:9 box: cropped, not squashed.
    const frame = renderLockup(win, lockup('framed00001', 'x'));
    frame.querySelector('thumbnail image').style.backgroundImage = 'url("https://i.ytimg.com/vi/framed00001/hq1.jpg")';
    const sizes = [];
    const priorities = [];
    for (const sheet of win.document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (rule.selectorText && frame.querySelector('thumbnail image').matches(rule.selectorText)) {
          sizes.push(rule.style.backgroundSize);
          if (rule.style.backgroundSize === 'cover') priorities.push(rule.style.getPropertyPriority('background-size'));
        }
      }
    }
    t('a lockup showing YouTube\'s 4:3 frame crops it (cover)', sizes.indexOf('cover') !== -1, sizes.join(','));
    t('the cover declaration for the 4:3 frame is important', priorities.indexOf('important') !== -1, priorities.join(','));
    t('no jsdomError (lockup)', errors.length === 0, errors[0]);
  }

  // ---- Off in the panel: YouTube's own back everywhere ----
  {
    const { win, parse } = boot({});
    const item = tile('custom00001', 'Clickbait title');
    const el = render(win, item);
    const r = parse(browse([item]));
    await waitFor(() => shownTitle(el) === 'the iPhone review', 2000);
    // A thumbnail copy first (a blob on webOS 22, a data URL on
    // webOS 3): turned off, the blobs are freed.
    await waitFor(() => tileThumb(itemsOf(r)[0]).indexOf('COPY') !== -1, 2000);
    t('a thumbnail copy before turning it off', tileThumb(itemsOf(r)[0]).indexOf('COPY') !== -1, tileThumb(itemsOf(r)[0]));
    const revoked = [];
    let blobsMade = 0;
    if (modern) {
      win.URL.revokeObjectURL = (u) => { revoked.push(u); };
      const make = win.URL.createObjectURL;
      win.URL.createObjectURL = (b) => { blobsMade++; return make(b); };
    }
    // The switch in the settings.
    const sw = setting(win, 'enableDeArrow').set(false);
    await wait(50);
    t('turned off: the stored response has YouTube\'s title back', tileTitle(itemsOf(r)[0]) === 'Clickbait title', tileTitle(itemsOf(r)[0]));
    t('turned off: the tile on screen too', shownTitle(el) === 'Clickbait title', shownTitle(el));
    t('turned off: the stored response has YouTube\'s thumbnail back',
      tileThumb(itemsOf(r)[0]) === 'https://i.ytimg.com/vi/custom00001/hqdefault.jpg', tileThumb(itemsOf(r)[0]));
    if (modern) {
      t('turned off: the thumbnail copies are freed', revoked.length > 0 && revoked.every((u) => u.indexOf('blob:') === 0), JSON.stringify(revoked));
    }
    // Back on in the same session: the tile on screen gets DeArrow's title
    // again without a new response, and a new thumbnail copy is made (the
    // freed blob is not used again).
    const blobsBefore = blobsMade;
    sw.set(true);
    await waitFor(() => shownTitle(el) === 'the iPhone review', 2000);
    t('turned back on: the tile on screen has DeArrow\'s title again', shownTitle(el) === 'the iPhone review', shownTitle(el));
    await waitFor(() => tileThumb(itemsOf(r)[0]).indexOf('COPY') !== -1, 2000);
    t('turned back on: a new thumbnail copy in the stored response', tileThumb(itemsOf(r)[0]).indexOf('COPY') !== -1 &&
      (!modern || blobsMade > blobsBefore), tileThumb(itemsOf(r)[0]) + ' blobs made ' + (blobsMade - blobsBefore));
    sw.set(false);
    await wait(50);

    const rows = settingRows(win).filter((r) => r.topic === 'DeArrow');
    t('a topic of its own, with the title style, the emojis and the thumbnail fallback',
      ['dearrowTitleFormatting', 'dearrowCleanEmojis', 'dearrowThumbnailFallback'].every((k) => rows.some((r) => r.key === k)), rows.map((r) => r.key).join());
    t('its other rows wait for it while it is off', rows.every((r) => r.dead === (r.key !== 'enableDeArrow')), JSON.stringify(rows.map((r) => r.dead)));
  }

  // ---- The submitted frame failing at first is asked for again ----
  {
    const { win, images, parse } = boot({ dearrowThumbnailFallback: 'original' }, { failFrames: 1 });
    const realTimeout = win.setTimeout;
    const held = [];
    win.setTimeout = (fn, ms, ...args) => (ms === 10000 ? held.push(fn) : realTimeout.call(win, fn, ms, ...args));
    const item = tile('custom00001', 'Clickbait');
    const el = render(win, item, { onScreen: true });
    parse(browse([item]));
    const waited = await waitFor(() => held.length > 0, 2000);
    const asked = images.length;
    const before = shownThumb(el);
    held.splice(0).forEach((fn) => { fn(); });
    await waitFor(() => shownThumb(el).indexOf('COPY') !== -1, 2000);
    t('a submitted frame that failed is asked for again, and shown', waited && before.indexOf('COPY') === -1 &&
      images.length > asked && shownThumb(el).indexOf('COPY') !== -1, `${asked} ${images.length} ${shownThumb(el)}`);
  }

  // ---- The random frame, by id for a video with no submission ----
  {
    const { fetched, images, parse } = boot({ dearrowThumbnailFallback: 'random' });
    const r = parse(browse([tile('nosubmit001', 'Nothing submitted')]));
    await waitFor(() => tileThumb(itemsOf(r)[0]).indexOf('/vi/nosubmit001/hq1.jpg') !== -1, 2000);
    t('the random time of a video with no submission is asked by id',
      fetched.some((u) => u === 'https://sponsor.ajay.app/api/branding?videoID=nosubmit001'), fetched.join(' '));
    t('the random frame is asked for at randomTime x length', images.some((u) => u.indexOf('videoID=nosubmit001&time=30&generateNow=true') !== -1), images.join(' '));
    const thumb = decodeURIComponent(tileThumb(itemsOf(r)[0]));
    t('the start frame stands in while it renders', thumb.indexOf('i.ytimg.com/vi/nosubmit001/hq1.jpg') !== -1, thumb);
  }

  // ---- Its random time could not be asked: asked again, not given up ----
  {
    const { win, fetched, images, parse } = boot({ dearrowThumbnailFallback: 'random' }, { failById: 2 });
    const start = win.Date.now();
    const showAt = (ms) => { win.Date.now = () => start + ms; return parse(browse([tile('nosubmit001', 'Nothing submitted')])); };
    const asks = () => fetched.filter((u) => u.indexOf('videoID=nosubmit001') !== -1).length;
    const framed = () => images.some((u) => u.indexOf('videoID=nosubmit001&time=30') !== -1);
    const r = showAt(0);
    await waitFor(() => tileThumb(itemsOf(r)[0]).indexOf('/vi/nosubmit001/hq1.jpg') !== -1, 2000);
    t('the random time not answered: the start frame', asks() === 1 && !framed() && tileThumb(itemsOf(r)[0]).indexOf('/vi/nosubmit001/hq1.jpg') !== -1, images.join(' '));
    showAt(59999);
    await wait(300);
    t('...shown again within a minute: not asked again', asks() === 1, String(asks()));
    showAt(60000);
    await waitFor(() => asks() === 2, 2000);
    await wait(100);
    t('...a minute later: asked again, now with an error for an answer', asks() === 2 && !framed(), String(asks()));
    showAt(120000);
    await waitFor(framed, 2000);
    t('...a minute after that: asked again, and its frame', asks() === 3 && framed(), asks() + ' ' + images.join(' '));
  }

  // ---- The original title is due again before the random time is ----
  for (const passes of [false, true]) {
    let clock = 0;
    const opts = { failOembed: 1 };
    opts.slowById = () => new Promise((resolve) => setTimeout(() => {
      clock += 5000;
      opts.slowById = null;
      resolve({ ok: false, status: 503, json: () => Promise.reject(new Error('no JSON')) });
    }, 150));
    const { win, fetched, parse } = boot({ dearrowThumbnailFallback: 'random', dearrowUntranslatedTitles: true }, opts);
    const start = win.Date.now();
    win.Date.now = () => start + clock;
    const asks = (what) => fetched.filter((u) => u.indexOf(what) !== -1).length;
    const show = () => parse(browse([tile('nosubmit001', 'Nothing submitted')]));
    show();
    await waitFor(() => clock === 5000, 2000);
    await wait(100);
    clock = 60000;
    if (passes) opts.onOembed = () => { clock = 65000; };
    show();
    await waitFor(() => asks('/oembed?') === 2, 2000);
    await wait(100);
    if (passes) {
      t('the minute of the random time ends while the original title is asked: it is asked in the same lookup', asks('videoID=nosubmit001') === 2, String(asks('videoID=nosubmit001')));
      show();
      await wait(100);
      t('...once', asks('videoID=nosubmit001') === 2 && asks('/oembed?') === 2, `${asks('videoID=nosubmit001')} ${asks('/oembed?')}`);
      continue;
    }
    t('the original title asked again after its minute: the random time waits for its own', asks('/oembed?') === 2 && asks('videoID=nosubmit001') === 1,
      `${asks('/oembed?')} ${asks('videoID=nosubmit001')}`);
    clock = 65000;
    show();
    await waitFor(() => asks('videoID=nosubmit001') === 2, 2000);
    t('...and is asked then', asks('videoID=nosubmit001') >= 2, String(asks('videoID=nosubmit001')));
  }
  // The other way round: the random time is due first.
  {
    let clock = 0;
    const opts = { failOembed: 1 };
    opts.slowById = () => { opts.slowById = null; return Promise.resolve({ ok: false, status: 503, json: () => Promise.reject(new Error('no JSON')) }); };
    const { win, fetched, parse } = boot({ dearrowThumbnailFallback: 'random' }, opts);
    const start = win.Date.now();
    win.Date.now = () => start + clock;
    const asks = (what) => fetched.filter((u) => u.indexOf(what) !== -1).length;
    const show = () => parse(browse([tile('nosubmit001', 'Nothing submitted')]));
    show();
    await waitFor(() => asks('videoID=nosubmit001') === 1, 2000);
    await wait(100);
    clock = 30000;
    setting(win, 'dearrowUntranslatedTitles').set(true);
    await wait(50); // the change is taken up a turn later
    show();
    await waitFor(() => asks('/oembed?') === 1, 2000);
    await wait(100);
    clock = 60000;
    show();
    await waitFor(() => asks('videoID=nosubmit001') === 2, 2000);
    await wait(100);
    t('the random time asked again after its minute: the original title waits for its own', asks('videoID=nosubmit001') === 2 && asks('/oembed?') === 1,
      `${asks('videoID=nosubmit001')} ${asks('/oembed?')}`);
    clock = 90000;
    show();
    await waitFor(() => asks('/oembed?') === 2, 2000);
    t('...and is asked then', asks('/oembed?') === 2, String(asks('/oembed?')));
  }

  // ---- A frame YouTube does not have (a live stream) keeps YouTube's thumbnail ----
  {
    const { images, parse } = boot({ dearrowThumbnailFallback: 'start' });
    const r = parse(browse([tile('livestream1', 'A live stream')]));
    await waitFor(() => images.some((u) => u.indexOf('/vi/livestream1/hq1.jpg') !== -1), 2000);
    await wait(200);
    t('the grey placeholder of a missing frame is not used',
      tileThumb(itemsOf(r)[0]) === 'https://i.ytimg.com/vi/livestream1/hqdefault.jpg', tileThumb(itemsOf(r)[0]));
  }

  // ---- Blank fallback; crowd thumbnails off keeps YouTube's ----
  {
    const blank = boot({ dearrowThumbnailFallback: 'blank' });
    const r = blank.parse(browse([tile('downvoted01', 'Original title')]));
    await waitFor(() => tileThumb(itemsOf(r)[0]).indexOf('data:image/gif') === 0, 2000);
    t('the Blank fallback', tileThumb(itemsOf(r)[0]).indexOf('data:image/gif') === 0 && blank.fetched.every((u) => u.indexOf('videoID=') === -1),
      tileThumb(itemsOf(r)[0]));

    const off = boot({ dearrowCrowdThumbnails: false, dearrowThumbnailFallback: 'random' });
    const r2 = off.parse(browse([tile('custom00001', 'Clickbait')]));
    await waitFor(() => tileTitle(itemsOf(r2)[0]) === 'the iPhone review', 2000);
    await wait(50);
    t('crowdsourced thumbnails off: YouTube\'s thumbnail, no frame asked for',
      tileThumb(itemsOf(r2)[0]) === 'https://i.ytimg.com/vi/custom00001/hqdefault.jpg' && off.images.length === 0, off.images.join(' '));
  }

  // ---- Off, with Max Thumbnail Quality drawing sizes it has not checked yet ----
  // Fast draws maxresdefault at once and corrects the response when the video
  // turns out to have none. YouTube's thumbnail put back on a tile is the one
  // the video has, also where the correction did not reach: it keeps eight
  // entries per video, and the tile drawn here is of a later response.
  // A response that ships hq720 proves it: that is what comes back then, not hqdefault.
  for (const shipped of ['hqdefault', 'hq720']) {
    const { win, parse } = boot({ thumbnailQuality: 'eager' }, { head: { delay: 150, length: 1000 } });
    const shippedTile = () => {
      const item = tile('custom00001', 'Clickbait title');
      item.tileRenderer.header.tileHeaderRenderer.thumbnail.thumbnails[0].url = `https://i.ytimg.com/vi/custom00001/${shipped}.jpg`;
      return item;
    };
    let last = null;
    for (let i = 0; i < 12; i++) last = parse(browse([shippedTile()]));
    const drawn = tileThumb(itemsOf(last)[0]);
    t(`Fast draws maxresdefault before it is checked (${shipped} shipped)`, drawn === 'https://i.ytimg.com/vi/custom00001/maxresdefault.jpg', drawn);
    await waitFor(() => tileThumb(itemsOf(last)[0]).indexOf('COPY') !== -1, 2000);
    const el = render(win, itemsOf(last)[0]);
    await wait(700); // the check has answered (no maxresdefault), and the sweep has run
    t(`the tile on screen has DeArrow's thumbnail (${shipped} shipped)`, shownThumb(el).indexOf('COPY') !== -1, shownThumb(el));
    setting(win, 'enableDeArrow').set(false);
    await wait(50);
    t(`turned off (${shipped} shipped): the tile gets back the thumbnail the video has, not the missing size`,
      shownThumb(el) === `url("https://i.ytimg.com/vi/custom00001/${shipped}.jpg")`, shownThumb(el));
  }

  // ---- Off: the thumbnail of the newest response, not the first one's ----
  // Without Max Thumbnail Quality, so nothing rewrites the address: the tile
  // gets back what YouTube sent last, when it sent another one since.
  {
    const { win, parse } = boot({});
    const at = (v) => {
      const item = tile('custom00001', 'Clickbait title');
      item.tileRenderer.header.tileHeaderRenderer.thumbnail.thumbnails[0].url = `https://i.ytimg.com/vi/custom00001/hqdefault.jpg?v=${v}`;
      return item;
    };
    parse(browse([at('first')]));
    const last = parse(browse([at('later')]));
    // Without DeArrow's thumbnail first, the original on the tile would prove nothing.
    const replaced = await waitFor(() => tileThumb(itemsOf(last)[0]).indexOf('COPY') !== -1, 2000);
    const el = render(win, itemsOf(last)[0]);
    await wait(500);
    t('newest response: the tile has DeArrow\'s thumbnail before it is turned off',
      replaced && shownThumb(el).indexOf('COPY') !== -1, shownThumb(el));
    setting(win, 'enableDeArrow').set(false);
    await wait(50);
    t('turned off: the tile gets back the thumbnail of the newest response',
      shownThumb(el) === 'url("https://i.ytimg.com/vi/custom00001/hqdefault.jpg?v=later")', shownThumb(el));
  }

  // ---- Off: no request ----
  {
    const off = boot({ enableDeArrow: false });
    off.parse(browse([tile('qwertyuiopa', 'x')]));
    await wait(30);
    t('DeArrow off: no request', off.fetched.length === 0, off.fetched.join(' '));
  }

  // ---- A big answer does not evict the asked video ----
  {
    const crowded = 'crowdedvid1';
    const extra = { [crowded]: { titles: [{ title: 'Calm title', original: false, votes: 1 }], thumbnails: [] } };
    // Thousands of other videos under the same prefix.
    for (let i = 0; i < 2500; i++) {
      const id = 'f' + String(i).padStart(10, '0');
      extra[id] = { titles: [{ title: 'x', original: false, votes: 1 }], thumbnails: [] };
    }
    const target = prefixOf(crowded);
    const busy = boot({});
    // The answer for the crowded video's prefix names thousands of videos.
    const fetch = busy.win.fetch;
    busy.win.fetch = (url) => {
      if (String(url).endsWith('/' + target)) {
        busy.fetched.push(String(url));
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(extra))) });
      }
      return fetch(url);
    };
    const r = busy.parse(browse([tile(crowded, 'Loud title')]));
    await waitFor(() => tileTitle(itemsOf(r)[0]) === 'Calm title', 2000);
    const asked = busy.fetched.length;
    const seen = busy.parse(browse([lockup(crowded, 'Loud title')]));
    t('a big answer does not evict the asked video',
      itemsOf(seen)[0].lockupViewModel.metadata.lockupMetadataViewModel.title.content === 'Calm title' && busy.fetched.length === asked,
      busy.fetched.length - asked);
  }

  // ---- A settings change: the tiles on screen decided again at once, the others when shown ----
  {
    const extra = { otherclick1: { titles: [{ title: 'Calm other', original: false, votes: 1, locked: false }], thumbnails: [] } };
    const { win, fetched, parse } = boot({}, { extra });
    const shown = tile('custom00001', 'Clickbait title');
    const el = render(win, shown, { onScreen: true });
    parse(browse([shown]));
    // Not on screen: only in a stored response.
    const away = parse(browse([tile('otherclick1', 'Loud other')]));
    await waitFor(() => shownTitle(el) === 'the iPhone review' && tileTitle(itemsOf(away)[0]) === 'Calm other', 2000);
    const titles = setting(win, 'dearrowCrowdTitles');
    const flip = (on) => titles.set(on);
    t('the Better titles switch, on', titles.checked);
    if (titles.checked) {
      flip(false);
      await waitFor(() => shownTitle(el) === 'Clickbait title', 2000);
      t('the tile on screen is decided again at once', shownTitle(el) === 'Clickbait title', shownTitle(el));
      t('a video off screen gets YouTube\'s title back in its stored response',
        tileTitle(itemsOf(away)[0]) === 'Loud other', tileTitle(itemsOf(away)[0]));
      flip(true);
      await wait(400);
      t('off screen, it is not decided again until a tile shows it',
        tileTitle(itemsOf(away)[0]) === 'Loud other', tileTitle(itemsOf(away)[0]));
      const asked = fetched.length;
      const again = parse(browse([tile('otherclick1', 'Loud other')]));
      await waitFor(() => tileTitle(itemsOf(again)[0]) === 'Calm other', 2000);
      t('shown again, the video off screen is decided again from the answer it had',
        tileTitle(itemsOf(again)[0]) === 'Calm other' && fetched.length === asked, `${tileTitle(itemsOf(again)[0])}, requests: ${fetched.length - asked}`);
    }
  }

  // ---- The videos on screen go first; the background keeps slots free for them ----
  {
    // Eight videos, each under a prefix of its own; only the last has a tile on screen.
    const ids = [];
    const prefixes = new Set();
    for (let i = 0; ids.length < 8; i++) {
      const id = 'scr' + String(i).padStart(8, '0');
      if (prefixes.has(prefixOf(id))) continue;
      prefixes.add(prefixOf(id));
      ids.push(id);
    }
    const { win, fetched, parse } = boot({}, { brandingDelay: 1000 });
    const items = ids.map((id) => tile(id, 'Title ' + id));
    render(win, items[7], { onScreen: true });
    parse(browse(items));
    await wait(600);
    const asked = fetched.map((u) => u.split('/').pop());
    t('the background takes two lookups at most, keeping the others free',
      asked.indexOf(prefixOf(ids[2])) === -1 && asked.indexOf(prefixOf(ids[3])) === -1, asked.join(' '));
    t('the video on screen is looked up ahead of the rest of the page',
      asked.length === 3 && asked[2] === prefixOf(ids[7]), asked.join(' '));
  }

  // ---- A slow answer: the fallback frame shows meanwhile, a crowdsourced one replaces it ----
  {
    const { win, parse } = boot({ dearrowThumbnailFallback: 'start' }, { brandingDelay: 2600 });
    const plain = tile('nosubmit001', 'Nothing submitted');
    const crowd = tile('custom00001', 'Clickbait');
    const plainEl = render(win, plain, { onScreen: true });
    const r = parse(browse([plain, crowd]));
    await wait(2200);
    t('no answer after 2 s: the tile on screen shows the Start frame, YouTube\'s own image as it is',
      shownThumb(plainEl) === 'url("https://i.ytimg.com/vi/nosubmit001/hq1.jpg")', shownThumb(plainEl));
    const early = decodeURIComponent(tileThumb(itemsOf(r)[1]));
    t('no answer yet: a video with a submitted thumbnail shows the Start frame meanwhile',
      early.indexOf('/vi/custom00001/hq1.jpg') !== -1, early);
    await waitFor(() => decodeURIComponent(tileThumb(itemsOf(r)[1])).indexOf('time=12.5') !== -1, 2500);
    const later = decodeURIComponent(tileThumb(itemsOf(r)[1]));
    t('once the answer comes the submitted thumbnail replaces the Start frame', later.indexOf('time=12.5') !== -1, later);
  }

  // ---- Titles do not wait for the thumbnails of the videos before them ----
  {
    const ids = [];
    const prefixes = new Set();
    for (let i = 0; ids.length < 6; i++) {
      const id = 'ttl' + String(i).padStart(8, '0');
      if (prefixes.has(prefixOf(id))) continue;
      prefixes.add(prefixOf(id));
      ids.push(id);
    }
    const extra = {};
    for (const id of ids) extra[id] = { titles: [{ title: 'Calm ' + id, original: false, votes: 1, locked: false }], thumbnails: [] };
    // YouTube's frames take 1.5 s to come, as images did while a TV started the app.
    const { win, parse } = boot({ dearrowThumbnailFallback: 'start' }, { extra, imageDelay: 1500 });
    const items = ids.map((id) => tile(id, 'Loud ' + id));
    for (const item of items) render(win, item, { onScreen: true });
    const r = parse(browse(items));
    await wait(700);
    const titles = itemsOf(r).map(tileTitle);
    t('all six titles are in before the first frame comes', titles.every((x, i) => x === 'Calm ' + ids[i]), titles.join(' | '));
  }

  // ---- The fallback frame is fetched alongside the answer, for what is (likely) on screen ----
  {
    const { win, images, parse, pendingBranding } = boot({ dearrowThumbnailFallback: 'start' }, { holdBranding: true });
    // The first page, before the app has laid any tile out.
    parse(browse([tile('nosubmit001', 'First row')]));
    await wait(250);
    t('at start, the first video\'s Start frame is fetched while its answer is out',
      images.some((u) => u.indexOf('/vi/nosubmit001/hq1.jpg') !== -1), images.join(' '));
    // A tile is now on screen: background videos no longer fetch their frame early.
    render(win, tile('nosubmit001', 'First row'), { onScreen: true });
    await wait(400);
    parse(browse([tile('bgvideo0001', 'Below'), tile('bgvideo0002', 'Further below')]));
    await wait(300);
    t('off screen, a video\'s frame waits for its answer',
      !images.some((u) => u.indexOf('/vi/bgvideo000') !== -1), images.join(' '));
    // Scrolled on screen while its background lookup waits for the answer.
    render(win, tile('bgvideo0001', 'Below'), { onScreen: true });
    win.document.dispatchEvent(new win.KeyboardEvent('keydown', { bubbles: true }));
    await waitFor(() => images.some((u) => u.indexOf('/vi/bgvideo0001/hq1.jpg') !== -1), 1500);
    t('scrolled on screen mid-lookup, its frame is fetched while branding remains pending',
      pendingBranding.length > 0 && images.some((u) => u.indexOf('/vi/bgvideo0001/hq1.jpg') !== -1), images.join(' '));
    pendingBranding.splice(0).forEach((release) => { release(); });
    win.close();
  }

  // ---- A scrolled-in crowdsourced thumbnail overtakes queued background images ----
  {
    const ids = [], prefixes = new Set();
    for (let i = 0; ids.length < 9; i++) {
      const id = 'pri' + String(i).padStart(8, '0');
      if (!prefixes.has(prefixOf(id))) { prefixes.add(prefixOf(id)); ids.push(id); }
    }
    const extra = {};
    ids.forEach((id) => { extra[id] = { titles: [], thumbnails: [{ timestamp: 12.5, original: false, votes: 1 }] }; });
    const { win, parse, images, pendingImages } = boot({}, { extra, holdImages: true });
    const items = ids.map((id) => tile(id, 'Original ' + id));
    render(win, items[0], { onScreen: true });
    parse(browse(items));
    await waitFor(() => images.length === 4, 1500);
    const el = render(win, items[8], { onScreen: true });
    win.document.dispatchEvent(new win.KeyboardEvent('keydown', { bubbles: true }));
    await wait(400);
    pendingImages.shift()?.finish();
    await waitFor(() => images.length > 4, 1000);
    t('the next image slot serves a newly visible video before the queued background',
      images.length === 5 && images[4].includes('videoID=' + ids[8]), images.join(' '));
    const promoted = pendingImages.find((item) => item.url.includes('videoID=' + ids[8]));
    if (promoted) promoted.finish();
    await waitFor(() => shownThumb(el).includes('time=12.5'), 1500);
    t('the promoted thumbnail reaches the visible tile without downloading the background backlog',
      shownThumb(el).includes('time=12.5'), shownThumb(el));
    win.close();
  }

  // ---- A pending quality correction must not cover DeArrow's raw fallback frame ----
  {
    const { win, parse, pendingHeads } = boot({
      thumbnailQuality: 'eager', dearrowThumbnailFallback: 'start'
    }, { head: { hold: true, length: 1000 } });
    const r = parse(browse([tile('downvoted01', 'Original')]));
    await waitFor(() => pendingHeads.length > 0 && tileThumb(itemsOf(r)[0]).includes('/hq1.jpg'), 2000);
    const el = render(win, itemsOf(r)[0]);
    const ordinary = win.document.createElement('ytlr-thumbnail-details');
    ordinary.style.backgroundImage = 'url("https://i.ytimg.com/vi/downvoted01/maxresdefault.jpg")';
    win.document.body.appendChild(ordinary);
    // Let DeArrow's initial sweep finish; the HEAD reply remains under test control.
    await wait(400);
    pendingHeads.splice(0).forEach((finish) => { finish(); });
    await waitFor(() => ordinary.style.backgroundImage.includes('/hqdefault.jpg'), 1500);
    t('a delayed quality probe still corrects an ordinary thumbnail',
      ordinary.style.backgroundImage.includes('/hqdefault.jpg'), ordinary.style.backgroundImage);
    t('the same correction does not layer an original thumbnail over the DeArrow Start frame',
      shownThumb(el) === 'url("https://i.ytimg.com/vi/downvoted01/hq1.jpg")', shownThumb(el));
    win.close();
  }

  // ---- Thumbnails waiting for a draw slot when the settings change or everything is wiped ----
  {
    /** Nine videos with a crowdsourced thumbnail each, under prefixes of their own. */
    const crowdIds = (tag) => {
      const ids = [], prefixes = new Set();
      for (let i = 0; ids.length < 9; i++) {
        const id = tag + String(i).padStart(8, '0');
        if (!prefixes.has(prefixOf(id))) { prefixes.add(prefixOf(id)); ids.push(id); }
      }
      return ids;
    };
    const crowdExtra = (ids) => {
      const extra = {};
      ids.forEach((id) => {
        extra[id] = {
          titles: [{ title: 'Calm ' + id, original: false, votes: 1 }],
          thumbnails: [{ timestamp: 12.5, original: false, votes: 1 }]
        };
      });
      return extra;
    };
    const downloads = (images, ids) => images.filter((u) => ids.some((id) => u.includes('videoID=' + id))).length;

    for (const change of ['DeArrow switched off', 'Crowdsourced Titles switched off']) {
      const ids = crowdIds(change[0] === 'D' ? 'off' : 'set');
      const { win, parse, images, pendingImages, fetched } = boot({}, { extra: crowdExtra(ids), holdImages: true });
      const answer = parse(browse(ids.map((id) => tile(id, 'Original ' + id))));
      await waitFor(() => allAsked(fetched, ids) && downloads(images, ids) === 4, 1500);
      t(`${change}: all nine past their title, four thumbnails download, five wait for a slot`,
        await allQueued(answer, images, () => downloads(images, ids)), images.join(' '));
      setting(win, change[0] === 'D' ? 'enableDeArrow' : 'dearrowCrowdTitles').set(false);
      await wait(50);
      pendingImages.splice(0).forEach((item) => { item.finish(); });
      await wait(300);
      t(`${change}: the thumbnails that waited are not downloaded after it`, downloads(images, ids) === 4,
        `${downloads(images, ids)} downloads`);
      win.close();
    }

    // The same tiles shown again after the change ask for their thumbnails again: the draws still waiting
    // belong to the new generation then, and are downloaded when a slot opens rather than dropped.
    {
      const ids = crowdIds('ask');
      const { win, parse, images, pendingImages, fetched } = boot({}, { extra: crowdExtra(ids), holdImages: true });
      const page = () => browse(ids.map((id) => tile(id, 'Original ' + id)));
      const answer = parse(page());
      await waitFor(() => allAsked(fetched, ids) && downloads(images, ids) === 4, 1500);
      t('asked again: all nine past their title, four thumbnails download, five wait for a slot',
        await allQueued(answer, images, () => downloads(images, ids)), images.join(' '));
      setting(win, 'dearrowCrowdTitles').set(false);
      // The settings refresh (a new generation, every video to decide again) runs a tick after the change.
      await wait(50);
      parse(page());
      await wait(300);
      for (let i = 0; i < 4 && downloads(images, ids) < 9; i++) {
        pendingImages.splice(0).forEach((item) => { item.finish(); });
        await waitFor(() => pendingImages.length > 0 || downloads(images, ids) === 9, 500);
      }
      t('shown again after the change: the thumbnails that waited for a slot are downloaded',
        downloads(images, ids) === 9, `${downloads(images, ids)} downloads`);
      pendingImages.splice(0).forEach((item) => { item.finish(); });
      win.close();
    }

    // Random frames waiting for a slot when DeArrow is switched off: the draws
    // dropped then do not fetch the start frame in their place.
    {
      const ids = crowdIds('rnd');
      const extra = {};
      // A crowdsourced title and no crowdsourced thumbnail: the title on the
      // tile shows the video is past its title decision, as in the checks above.
      ids.forEach((id) => {
        extra[id] = {
          titles: [{ title: 'Calm ' + id, original: false, votes: 1 }], thumbnails: [],
          randomTime: 0.5, videoDuration: 60
        };
      });
      const { win, parse, images, pendingImages, fetched } = boot({ dearrowThumbnailFallback: 'random' }, { extra, holdImages: true });
      const frames = (list) => list.filter((u) => ids.some((id) => u.includes('/vi/' + id + '/'))).length;
      const answer = parse(browse(ids.map((id) => tile(id, 'Original ' + id))));
      await waitFor(() => allAsked(fetched, ids) && downloads(images, ids) === 4, 1500);
      t('random frames: all nine past their title, four are drawn, five wait for a slot',
        await allQueued(answer, images, () => downloads(images, ids)), `${downloads(images, ids)} drawn`);
      // The start frames shown as stand-ins meanwhile are fetched before.
      const before = images.length;
      setting(win, 'enableDeArrow').set(false);
      await wait(50);
      pendingImages.splice(0).forEach((item) => { item.finish(); });
      await wait(300);
      pendingImages.splice(0).forEach((item) => { item.finish(); });
      const after = images.slice(before);
      t('...DeArrow switched off: no start frame fetched for the dropped or failed draws', frames(after) === 0 &&
        downloads(images, ids) === 4, after.join(' '));
      win.close();
    }

    // ...and a tile still drawn gets its title and thumbnail back after it.
    {
      const { win, parse } = boot({}, { extra: crowdExtra(['keepshown01']) });
      const item = tile('keepshown01', 'Original title');
      const el = render(win, item, { onScreen: true });
      parse(browse([item]));
      const done = () => shownTitle(el) === 'Calm keepshown01' && shownThumb(el).indexOf('COPY') !== -1;
      const first = await waitFor(done, 2000);
      const filler = [];
      for (let i = 0; i < 1000; i++) filler.push(tile('fil' + String(i).padStart(8, '0'), 'Filler ' + i));
      parse(browse(filler));
      parse(browse([tile('afterwipe01', 'After the wipe')]));
      const wiped = shownTitle(el) === 'Original title';
      await waitFor(done, 3000);
      t('wiped: a tile still on screen is looked up again', first !== false && wiped && done(),
        `${first} ${wiped} ${shownTitle(el)} ${shownThumb(el).slice(0, 60)}`);
      win.close();
    }

    // Too many videos remembered: everything is wiped (DeArrow stays on).
    {
      const ids = crowdIds('wip');
      const { win, parse, images, pendingImages, fetched } = boot({}, { extra: crowdExtra(ids), holdImages: true });
      const made = [];
      const revoked = [];
      if (modern) {
        const make = win.URL.createObjectURL;
        win.URL.createObjectURL = (b) => { const url = make(b); made.push(url); return url; };
        win.URL.revokeObjectURL = (u) => { revoked.push(u); };
      }
      const answer = parse(browse(ids.map((id) => tile(id, 'Original ' + id))));
      await waitFor(() => allAsked(fetched, ids) && downloads(images, ids) === 4, 1500);
      t('wiped: all nine past their title, four thumbnails download, five wait for a slot',
        await allQueued(answer, images, () => downloads(images, ids)), images.join(' '));
      const filler = [];
      for (let i = 0; i < 1000; i++) filler.push(tile('fil' + String(i).padStart(8, '0'), 'Filler ' + i));
      parse(browse(filler));
      // The next response finds 1000 videos remembered and wipes them all first.
      parse(browse([tile('afterwipe01', 'After the wipe')]));
      pendingImages.splice(0).forEach((item) => { item.finish(); });
      await wait(300);
      t('wiped: the thumbnails that waited for a slot are not downloaded after it', downloads(images, ids) === 4,
        `${downloads(images, ids)} downloads`);
      if (modern) {
        t('wiped: a copy drawn for a video from before the wipe is freed, not kept',
          made.length > 0 && made.every((u) => revoked.includes(u)), `made ${made.length}, revoked ${revoked.length}`);
      }
      win.close();
    }
  }

  // ---- The sweep reads where every tile is before it writes any ----
  // A tile's box (getBoundingClientRect) read after a write to another tile
  // makes the browser lay the page out again, once per tile.
  {
    const ids = ['custom00001', 'swpcrowd001', 'swpcrowd002', 'swpcrowd003'];
    const extra = {};
    ids.slice(1).forEach((id) => { extra[id] = { titles: [{ title: 'Calm ' + id, original: false, votes: 1 }], thumbnails: [] }; });
    const { win, parse, errors } = boot({}, { extra });
    const items = ids.map((id) => tile(id, 'Loud ' + id));
    const els = items.map((item) => render(win, item, { onScreen: true }));
    const observer = new win.MutationObserver(() => { });
    observer.observe(win.document.querySelector('ytlr-app'), { attributes: true, childList: true, characterData: true, subtree: true });
    let reads = 0;
    let afterWrite = 0;
    let sweeping = false;
    const box = win.HTMLElement.prototype.getBoundingClientRect;
    win.HTMLElement.prototype.getBoundingClientRect = function () {
      reads++;
      const written = observer.takeRecords().length > 0;
      if (!sweeping) {
        // The first read of a sweep: what was written before it is not the sweep's.
        sweeping = true;
        Promise.resolve().then(() => { sweeping = false; });
      } else if (written) {
        afterWrite++;
      }
      return box.call(this);
    };
    parse(browse(items));
    await waitFor(() => els.every((el, i) => shownTitle(el) === (i ? 'Calm ' + ids[i] : 'the iPhone review')), 2000);
    t('the sweep gives every tile on screen its title', els.every((el, i) => shownTitle(el) === (i ? 'Calm ' + ids[i] : 'the iPhone review')),
      els.map(shownTitle).join(' | '));
    t('the sweep reads no tile\'s box after writing to another', reads >= ids.length && afterWrite === 0,
      `${reads} reads, ${afterWrite} after a write`);
    t('no jsdomError (sweep)', errors.length === 0, errors[0]);
    win.close();
  }

  // ---- A failure while a thumbnail is decided stays inside DeArrow ----
  // The thumbnail is decided after the title, without the lookup waiting for
  // it: a throw there (writing the stored response, loading an image) must
  // not reach the page as an unhandled promise rejection.
  {
    const unhandled = [];
    const onUnhandled = (reason) => { unhandled.push(String(reason && reason.message || reason)); };
    process.on('unhandledRejection', onUnhandled);

    // The stored response refuses DeArrow's thumbnail (YouTube's own goes in).
    const refusing = boot({});
    const r = refusing.parse(browse([tile('custom00001', 'Clickbait')]));
    const holder = itemsOf(r)[0].tileRenderer.header.tileHeaderRenderer.thumbnail;
    let list = holder.thumbnails;
    let refusals = 0;
    Object.defineProperty(holder, 'thumbnails', {
      configurable: true,
      get: () => list,
      set(value) {
        if (value[0] && value[0].url.indexOf('https://i.ytimg.com/') !== 0) {
          refusals++;
          throw new TypeError('read-only thumbnail');
        }
        list = value;
      }
    });
    t('a stored response refusing the thumbnail: the write is tried (and throws)', await waitFor(() => refusals > 0, 2000),
      refusing.images.join(' '));
    await wait(50);
    t('...the title is still decided',
      tileTitle(itemsOf(r)[0]) === 'the iPhone review', tileTitle(itemsOf(r)[0]));
    refusing.win.close();

    // An image the TV refuses to load (its src setter throws) for YouTube's frames.
    const refused = boot({ dearrowThumbnailFallback: 'start' }, { brandingDelay: 1700 });
    const ImageClass = refused.win.Image;
    let imageRefusals = 0;
    refused.win.Image = class extends ImageClass {
      set src(url) {
        if (url.indexOf('https://i.ytimg.com/') === 0) {
          imageRefusals++;
          throw new Error('image refused');
        }
        super.src = url;
      }
      get src() { return super.src; }
    };
    const el = render(refused.win, tile('nosubmit001', 'Nothing submitted'), { onScreen: true });
    refused.parse(browse([tile('nosubmit001', 'Nothing submitted')]));
    t('an image the TV refuses: the frame is tried (and throws)', await waitFor(() => imageRefusals > 0, 4000));
    await wait(100);
    t('a frame that cannot load leaves YouTube\'s thumbnail',
      shownThumb(el) === 'url("https://i.ytimg.com/vi/nosubmit001/hqdefault.jpg")', shownThumb(el));
    refused.win.close();

    await wait(50);
    process.removeListener('unhandledRejection', onUnhandled);
    t('no unhandled promise rejection while thumbnails are decided', unhandled.length === 0, unhandled.join(' | '));
  }

  // ---- Title formatting: every format from webOS 6 on, Title Case alone on older TVs ----
  {
    const f = boot({ dearrowTitleFormatting: 'sentence_case', dearrowCleanEmojis: true });
    const r = f.parse(browse([tile('downvoted01', 'THIS IS AN AMAZING VIDEO')]));
    await wait(200);
    const title = tileTitle(itemsOf(r)[0]);
    if (modern) t('Sentence case applies to YouTube\'s own titles', title === 'This is an amazing video', title);
    else t('webOS 3 has no Sentence case: the title stays as written', title === 'THIS IS AN AMAZING VIDEO', title);
  }
  {
    const f = boot({ dearrowTitleFormatting: 'title_case', dearrowCleanEmojis: true });
    const r = f.parse(browse([
      tile('downvoted01', 'you WON\'T BELIEVE what NASA found on mars!!! \uD83D\uDE31'),
      tile('downvoted02', 'the lord of the rings: return of the king')
    ]));
    await wait(200);
    const [a, b] = itemsOf(r).map(tileTitle);
    t('Title Case on every TV: shouting calmed, an acronym kept, the emoji and the exclamation marks gone',
      a === 'You Won\'t Believe What NASA Found on Mars', a);
    t('Title Case: small words inside stay small, the word after a colon is capital',
      b === 'The Lord of the Rings: Return of the King', b);
  }
  {
    const f = boot({ dearrowTitleFormatting: 'title_case', dearrowCleanEmojis: false });
    const r = f.parse(browse([tile('downvoted01', 'top 10 anime betrayals \uD83D\uDE31')]));
    await wait(200);
    const title = tileTitle(itemsOf(r)[0]);
    t('Remove Emojis and Fancy Text off: the emoji stays', title === 'Top 10 Anime Betrayals \uD83D\uDE31', title);
  }
  if (modern) {
    // webOS 5 (Chrome 68) knows \p{L}, but not \p{Extended_Pictographic}.
    const f = boot({ dearrowTitleFormatting: 'title_case', dearrowCleanEmojis: true }, { noPictographic: true });
    const r = f.parse(browse([tile('downvoted01', 'top 10 anime betrayals \uD83D\uDE31')]));
    await wait(200);
    const title = tileTitle(itemsOf(r)[0]);
    t('webOS 5: Title Case and the emoji taken out, without \\p{Extended_Pictographic}',
      title === 'Top 10 Anime Betrayals' && f.errors.length === 0, title + ' | ' + f.errors.join(' | '));
  }
  {
    // The choices of the row: only what this TV's formatter has.
    const p = boot({ dearrowTitleFormatting: 'disable' });
    const seen = setting(p.win, 'dearrowTitleFormatting').list().map((c) => c.name);
    t(modern ? 'the row offers all six choices' : 'on webOS 3 the row offers As written and Title Case only',
      seen.join('|') === (modern ? 'As written|Title Case|Sentence case|lower case|First letter|Every Word' : 'As written|Title Case'), seen.join(' | '));
  }
});
