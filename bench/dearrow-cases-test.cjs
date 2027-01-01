/**
 * DeArrow's settings and memory (src/dearrow/index.js), in the bundle: the logo
 * switch, the budget of the thumbnail copies, too many videos, titles with emoji
 * on webOS 3 and 4, old answers asked for again, the answers kept on the TV
 * between starts, and the title over the player's controls. The lookups, titles
 * and thumbnails themselves are dearrow-test's. The branding server and the
 * images are faked.
 *
 * Usage: node bench/dearrow-cases-test.cjs <bundle> [legacy|modern]
 */
require('v8').setFlagsFromString('--expose-gc');
const gc = require('vm').runInNewContext('gc');
const crypto = require('crypto');
const path = require('path');
const { pathToFileURL } = require('url');
const { createReporter, flavorFromArgs, readBundle, bootPage, wait, stepTime, setting } = require('./harness.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();
const bundle = readBundle();
const BADGE = '◉';
const pad = 'z'.repeat(600);
// The answers kept on the TV.
const KEPT = 'foxtended-dearrow-answers';
const HOUR = 60 * 60 * 1000;
const prefixOf = (id) => crypto.createHash('sha256').update(id).digest('hex').slice(0, 4);
function waitFor(fn, ms) {
  const end = Date.now() + ms;
  const poll = () => (fn() || Date.now() >= end ? Promise.resolve(fn()) : wait(10).then(poll));
  return poll();
}

/**
 * Runs before(method, key, value) ahead of each call to the TV's storage: what
 * it throws, the storage throws, for setItem and for an assignment alike.
 */
function watchStorage(win, before) {
  const real = win.localStorage;
  const proxy = new Proxy(real, {
    get(target, prop) {
      const value = Reflect.get(target, prop);
      if (typeof value !== 'function') return value;
      return (...args) => { before(prop, args[0], args[1]); return value.apply(target, args); };
    },
    set(target, prop, value) { before('setItem', prop, value); target.setItem(prop, String(value)); return true; }
  });
  Object.defineProperty(win, 'localStorage', { configurable: true, get: () => proxy });
}

const { t, run } = createReporter();
stepTime();
// Every boot's jsdomErrors (a script error on the page), checked at the end.
const allErrors = [];

/**
 * Every video has a crowdsourced title ("Calm <id>") and thumbnail (frame at 12.5 s).
 * `offline`: the TV says it has no connection, so a request that fails is not sent twice.
 */
function boot(cfg, { copySize = 1000, kept = null, storage = null, offline = false } = {}) {
  const errors = [];
  const fetched = [];
  const images = [];
  // The page in its environment (the user agent, the Chrome 38 or 87 one);
  // the stubs below go in before the bundle runs.
  const page = bootPage({
    code: bundle,
    launchParams: '{}',
    consoleErrors: false,
    onError: (text) => { errors.push(text); allErrors.push(text); },
    evaluate: false
  });
  const win = page.win;
  if (offline) Object.defineProperty(win.navigator, 'onLine', { value: false, configurable: true });
  if (kept !== null) win.localStorage.setItem(KEPT, kept);
  if (storage) storage(win);
  win.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } getResponseHeader() { return null; } addEventListener() { } };
  let rafQ = [];
  win.requestAnimationFrame = (cb) => { rafQ.push(cb); return rafQ.length; };
  win.cancelAnimationFrame = () => { };
  win.localStorage.setItem('foxtended-configuration', JSON.stringify(Object.assign({
    enableAdBlock: true, enableLegacyEmojiFix: false, enableSponsorBlock: false,
    enableReturnYouTubeDislike: false, thumbnailQuality: 'off', enableAutoLogin: false,
    enableDeArrow: true, dearrowTitleFormatting: 'disable', dearrowThumbnailFallback: 'original'
  }, cfg)));
  const known = new Set();
  // Named in the answer with nothing submitted: a video with SponsorBlock parts alone.
  const bare = new Set();
  // Whole answers of their own, by video id.
  const custom = new Map();
  // The random frame's place in a video asked about by its id: { randomTime, videoDuration }.
  const times = new Map();
  // With `held.on` an answer waits in held.list for the test to give it.
  const held = { on: false, list: [] };
  // How long an image takes to load.
  const slow = { ms: 0 };
  // Casual votes by video id: [{ id, count, title }] in the branding answer.
  const casual = new Map();
  // Crowdsourced titles other than "Calm <id>", by video id.
  const crowd = new Map();
  // Titles as uploaded, by video id, for YouTube's oEmbed answer.
  const uploaded = new Map();
  // Video ids whose next oEmbed request fails (no connection), once each.
  const oembedFails = new Set();
  win.fetch = (url) => {
    url = String(url);
    fetched.push(url);
    if (url.indexOf('https://www.youtube.com/oembed?') === 0) {
      const id = decodeURIComponent(url).split('v=').pop();
      if (oembedFails.delete(id)) return Promise.reject(new Error('offline'));
      const title = uploaded.get(id);
      return Promise.resolve(title ? { ok: true, status: 200, json: () => Promise.resolve({ title }) }
        : { ok: false, status: 404, json: () => Promise.resolve({}) });
    }
    const byId = /\?videoID=([\w-]{11})$/.exec(url);
    if (byId && times.has(byId[1])) {
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(times.get(byId[1])) });
    }
    const prefix = url.split('/').pop();
    const answer = {};
    known.forEach((id) => {
      if (prefixOf(id) === prefix) {
        answer[id] = { titles: [{ title: crowd.get(id) || 'Calm ' + id, original: false, votes: 1 }], thumbnails: [{ timestamp: 12.5, original: false, votes: 1 }] };
        if (casual.has(id)) answer[id].casualVotes = casual.get(id);
      }
    });
    bare.forEach((id) => {
      if (prefixOf(id) === prefix && !answer[id]) answer[id] = { titles: [], thumbnails: [], casualVotes: [], randomTime: 0.5, videoDuration: 60 };
    });
    custom.forEach((own, id) => { if (prefixOf(id) === prefix) answer[id] = own; });
    const reply = { ok: true, status: 200, json: () => Promise.resolve(answer) };
    return held.on ? new Promise((resolve) => { held.list.push((other) => resolve(other || reply)); }) : Promise.resolve(reply);
  };
  // A real element, as the emoji fix puts it on the page.
  win.Image = function () {
    const img = win.document.createElement('img');
    return Object.defineProperties(img, {
      src: {
        set(url) {
          images.push(url);
          img._src = url;
          setTimeout(() => img.onload && img.onload(), slow.ms);
        },
        get: () => img._src
      },
      naturalWidth: { get: () => (img._src ? 1280 : 0) },
      naturalHeight: { get: () => (img._src ? 720 : 0) }
    });
  };
  win.HTMLCanvasElement.prototype.getContext = function () {
    const canvas = this;
    return { drawImage: (img) => { canvas._src = img._src; } };
  };
  // Each copy weighs copySize: blob bytes (webOS 22) or data URL characters
  // (legacy; jsdom drops a url() of about a thousand, so only the budget case,
  // which looks at titles, makes them longer).
  if (modern) {
    win.HTMLCanvasElement.prototype.toBlob = function (done) {
      const src = this._src;
      setTimeout(() => done({ size: copySize, src }), 0);
    };
    win.URL.createObjectURL = (b) => 'blob:https://www.youtube.com/COPY#' + encodeURIComponent(b.src);
    win.URL.revokeObjectURL = () => { };
  } else {
    win.HTMLCanvasElement.prototype.toBlob = undefined;
    win.HTMLCanvasElement.prototype.toDataURL = function () {
      const head = 'data:image/jpeg;base64,COPY' + encodeURIComponent(this._src);
      return copySize > 1000 ? head + 'A'.repeat(copySize - head.length) : head;
    };
  }
  win.HTMLElement.prototype.getBoundingClientRect = function () {
    return this.__box || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  };
  page.evaluate();
  const parse = (obj) => win.JSON.parse(win.JSON.stringify(obj));
  const toggle = (key, on) => setting(win, key).set(on);
  /** Runs the animation frames asked for so far. */
  const frame = () => { const q = rafQ; rafQ = []; for (const cb of q) cb(0); };
  return { win, errors, fetched, images, parse, toggle, known, bare, custom, times, held, slow, casual, crowd, uploaded, oembedFails, frame };
}

function tile(id, title) {
  return {
    tileRenderer: {
      contentId: id, contentType: 'TILE_CONTENT_TYPE_VIDEO',
      onSelectCommand: { watchEndpoint: { videoId: id } },
      header: { tileHeaderRenderer: { thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' }] } } },
      metadata: {
        tileMetadataRenderer: {
          title: { simpleText: title },
          lines: [{ lineRenderer: { items: [{ lineItemRenderer: { text: { runs: [{ text: 'Channel' }] } } }] } }]
        }
      }
    }
  };
}
const browse = (items) => ({
  responseContext: { _pad: pad }, contents: {
    tvBrowseRenderer: {
      content: {
        tvSurfaceContentRenderer: {
          content: {
            sectionListRenderer: { contents: [{ shelfRenderer: { content: { horizontalListRenderer: { items } } } }] }
          }
        }
      }
    }
  }
});
const itemsOf = (r) => r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content
  .sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items;
const tileTitle = (item) => item.tileRenderer.metadata.tileMetadataRenderer.title.simpleText;
const lineItems = (item) => item.tileRenderer.metadata.tileMetadataRenderer.lines[0].lineRenderer.items;

/** A tile as the TV app draws it, with the DeArrow badge YouTube drew from the response when `badge`. */
function render(win, id, title, { badge = false, onScreen = true } = {}) {
  const el = win.document.createElement('ytlr-tile-renderer');
  el.innerHTML = '<ytlr-thumbnail-details></ytlr-thumbnail-details><ytlr-tile-metadata-renderer>' +
    '<div><yt-formatted-string></yt-formatted-string></div><ytlr-line>Channel' +
    (badge ? `<span class="badge"><span>${BADGE}</span></span>` : '') + '</ytlr-line></ytlr-tile-metadata-renderer>';
  el.querySelector('ytlr-thumbnail-details').style.backgroundImage = `url("https://i.ytimg.com/vi/${id}/hqdefault.jpg")`;
  el.querySelector('yt-formatted-string').textContent = title;
  if (onScreen) el.__box = { left: 100, top: 100, right: 400, bottom: 300, width: 300, height: 200 };
  win.document.querySelector('ytlr-app').appendChild(el);
  return el;
}
const shownTitle = (el) => el.querySelector('yt-formatted-string').textContent;
const shownThumb = (el) => decodeURIComponent(el.querySelector('ytlr-thumbnail-details').style.backgroundImage);

run(async () => {
  // ---- The logo switch alone ----
  {
    const { win, fetched, parse, toggle, known, errors } = boot({});
    known.add('badgevideo1');
    const el = render(win, 'badgevideo1', 'Loud title', { badge: true });
    const r = parse(browse([tile('badgevideo1', 'Loud title')]));
    await waitFor(() => shownTitle(el) === 'Calm badgevideo1' && shownThumb(el).includes('COPY'), 2000);
    t('the tile on screen shows DeArrow\'s title and thumbnail', shownTitle(el) === 'Calm badgevideo1' && shownThumb(el).includes('COPY'),
      `${shownTitle(el)} ${shownThumb(el).slice(0, 120)}`);
    const mark = el.querySelector('.badge span');
    t('a crowdsourced title: the badge in the response and its logo on the tile',
      lineItems(itemsOf(r)[0]).length === 2 && mark.classList.contains('foxtended-dearrow-badge'), JSON.stringify(lineItems(itemsOf(r)[0])));
    const asked = fetched.length;
    toggle('dearrowShowBadge', false);
    await wait(400);
    t('logo off: the badge YouTube drew is hidden', el.querySelector('.badge').style.display === 'none');
    t('logo off: the stored response loses its badge', lineItems(itemsOf(r)[0]).length === 1, JSON.stringify(lineItems(itemsOf(r)[0])));
    t('logo off: nothing is decided again (no request, title and thumbnail stay)',
      fetched.length === asked && shownTitle(el) === 'Calm badgevideo1' && shownThumb(el).includes('COPY'),
      `${fetched.length - asked} requests, ${shownTitle(el)}`);
    toggle('dearrowShowBadge', true);
    await wait(400);
    t('logo on again: the badge shows again', el.querySelector('.badge').style.display === '' &&
      lineItems(itemsOf(r)[0]).length === 2);
    t('no jsdomError (badge)', errors.length === 0, errors[0]);
    win.close();
  }

  // ---- The thumbnail copies at their budget ----
  {
    // Copies of a third of the budget each: the fourth fills it.
    const copySize = modern ? 17 * 1024 * 1024 : Math.ceil(4 * 1024 * 1024 / 3);
    const { win, fetched, images, parse, known } = boot({}, { copySize });
    const ids = [];
    const prefixes = new Set();
    for (let i = 0; ids.length < 4; i++) {
      const id = 'budget' + String(i).padStart(5, '0');
      if (!prefixes.has(prefixOf(id))) { prefixes.add(prefixOf(id)); ids.push(id); known.add(id); }
    }
    const el = render(win, ids[0], 'Loud ' + ids[0]);
    const first = parse(browse(ids.map((id) => tile(id, 'Loud ' + id))));
    const thumbUrls = () => itemsOf(first).map((item) => item.tileRenderer.header.tileHeaderRenderer.thumbnail.thumbnails[0].url);
    const allCopied = await waitFor(() => thumbUrls().length === 4 && thumbUrls().every((url) => url.includes('COPY')), 3000);
    await waitFor(() => shownTitle(el) === 'Calm ' + ids[0], 1000);
    t('four videos decided, their copies kept', allCopied && shownTitle(el) === 'Calm ' + ids[0],
      `${shownTitle(el)} / ${thumbUrls().map((url) => url.slice(0, 40)).join(' ')}`);
    const asked = fetched.length;
    const loaded = images.length;
    // The next response finds the copies at their budget: they go, the answers stay.
    const next = parse(browse([tile(ids[0], 'Loud ' + ids[0])]));
    t('at the budget, the next response finds YouTube\'s own title on the tile on screen and in the stored response',
      shownTitle(el) === 'Loud ' + ids[0] && tileTitle(itemsOf(first)[0]) === 'Loud ' + ids[0],
      `${shownTitle(el)} / ${tileTitle(itemsOf(first)[0])}`);
    await waitFor(() => tileTitle(itemsOf(next)[0]) === 'Calm ' + ids[0], 2000);
    await waitFor(() => images.length > loaded, 2000);
    t('then the video is decided anew, its thumbnail made again, from the answer DeArrow gave before',
      tileTitle(itemsOf(next)[0]) === 'Calm ' + ids[0] && images.length === loaded + 1 && fetched.length === asked,
      `${tileTitle(itemsOf(next)[0])}, ${images.length - loaded} images, ${fetched.length - asked} requests`);
    win.close();
  }

  // ---- Too many videos remembered ----
  {
    const { win, parse, known } = boot({});
    known.add('oldestvideo');
    known.add('cachedvideo');
    const filler = [];
    for (let i = 0; i < 998; i++) filler.push(tile('filler' + String(i).padStart(5, '0'), 'Filler'));
    const first = parse(browse([tile('oldestvideo', 'Loud oldest')].concat(filler, [tile('cachedvideo', 'Loud cached')])));
    const seen = await waitFor(() => tileTitle(itemsOf(first)[999]) === 'Calm cachedvideo' && tileTitle(itemsOf(first)[0]) === 'Calm oldestvideo', 20000);
    t('a thousand videos known (precondition)', seen);
    parse(browse([tile('onevideomor', 'One more')]));
    // Back to a page YouTube kept: drawn again with no response of its own.
    const cached = render(win, 'cachedvideo', 'Loud cached');
    const oldest = render(win, 'oldestvideo', 'Loud oldest');
    win.document.dispatchEvent(new win.KeyboardEvent('keydown', { bubbles: true }));
    await waitFor(() => shownTitle(cached) === 'Calm cachedvideo', 2000);
    t('one more: a video of a page gone back to still gets DeArrow\'s title', shownTitle(cached) === 'Calm cachedvideo', shownTitle(cached));
    await waitFor(() => shownTitle(oldest) === 'Calm oldestvideo', 2000);
    t('...one of the first page too', shownTitle(oldest) === 'Calm oldestvideo', shownTitle(oldest));
    parse(browse([tile('twovideosmo', 'Two more')]));
    t('...and the next response puts no original back: the older ones were let go', shownTitle(cached) === 'Calm cachedvideo', shownTitle(cached));
    win.close();
  }

  // ---- More videos let go than are kept in mind ----
  {
    const { win, parse, known } = boot({});
    known.add('lastdropped');
    known.add('firstinmind');
    const page = (n) => Array.from({ length: 1000 }, (_, i) => tile(`page${n}v${String(i).padStart(5, '0')}`, 'Filler'));
    const first = page(0);
    first[499] = tile('lastdropped', 'Loud dropped');
    first[500] = tile('firstinmind', 'Loud in mind');
    parse(browse(first));
    // The second response lets 500 videos go, each later one 1000: 5500 in all.
    for (let n = 1; n <= 6; n++) parse(browse(page(n)));
    const dropped = render(win, 'lastdropped', 'Loud dropped');
    const inMind = render(win, 'firstinmind', 'Loud in mind');
    win.document.dispatchEvent(new win.KeyboardEvent('keydown', { bubbles: true }));
    await waitFor(() => shownTitle(inMind) === 'Calm firstinmind', 2000);
    t('5500 videos let go: of the last 5000, the first still gets DeArrow\'s title', shownTitle(inMind) === 'Calm firstinmind', shownTitle(inMind));
    await waitFor(() => shownTitle(dropped) !== 'Loud dropped', 2000);
    t('...and the one before it is no longer remembered', shownTitle(dropped) === 'Loud dropped', shownTitle(dropped));
    win.close();
  }

  // ---- Emoji on webOS 3 and 4 (Emoji Fix) ----
  {
    const { win, parse, known, crowd, frame } = boot({ enableLegacyEmojiFix: true, dearrowCleanEmojis: false });
    known.add('emojititle1');
    crowd.set('emojititle1', 'Calm \u{1F525} boat');
    const plain = (el) => shownTitle(el).replace(/[\u200B\u200C]/g, '');
    const drawnAs = (el) => Array.prototype.map.call(el.querySelectorAll('yt-formatted-string img'), (img) => img.alt).join();
    // As YouTube draws it from the response, the emoji marked for the fix (webOS 3 and 4 only).
    const mark = (emoji) => (modern ? emoji : '\u200B' + emoji + '\u200C');
    const el = render(win, 'emojititle1', `Loud ${mark('\u{1F600}')} day`);
    const own = el.querySelector('yt-formatted-string').firstChild;
    await wait(20);
    frame();
    t('emoji: YouTube\'s title, its emoji ' + (modern ? 'as text' : 'drawn as an image') + ' (precondition)',
      plain(el) === 'Loud \u{1F600} day' && drawnAs(el) === (modern ? '' : '\u{1F600}'), `${plain(el)} [${drawnAs(el)}]`);
    const r = parse(browse([tile('emojititle1', 'Loud \u{1F600} day')]));
    await waitFor(() => plain(el) === 'Calm \u{1F525} boat', 2000);
    await wait(20);
    frame();
    t('emoji: DeArrow\'s title in its place, its emoji ' + (modern ? 'as text' : 'drawn too'),
      plain(el) === 'Calm \u{1F525} boat' && drawnAs(el) === (modern ? '' : '\u{1F525}'), `${plain(el)} [${drawnAs(el)}]`);
    t('emoji: ' + (modern ? 'as it is' : 'marked for the fix') + ' in the stored response', tileTitle(itemsOf(r)[0]) === `Calm ${mark('\u{1F525}')} boat`,
      JSON.stringify(tileTitle(itemsOf(r)[0])));
    // YouTube reuses the tile for another video: it writes into its own text node.
    el.querySelector('ytlr-thumbnail-details').style.backgroundImage = 'url("https://i.ytimg.com/vi/othervideo1/hqdefault.jpg")';
    own.nodeValue = 'Another video';
    await wait(20);
    frame();
    t('emoji: the tile reused for another video shows that one\'s title alone', plain(el) === 'Another video' && drawnAs(el) === '',
      `${plain(el)} [${drawnAs(el)}]`);
    win.close();
  }

  // ---- What is not looked at, and a key press ----
  {
    const { win, fetched, parse, known } = boot({});
    known.add('playerresp1');
    parse({ responseContext: { _pad: pad }, streamingData: {}, contents: browse([tile('playerresp1', 'Loud')]).contents });
    await wait(100);
    t('a player response is not looked at', fetched.length === 0, fetched.join(' '));
    parse(browse([tile('playerresp1', 'Loud')]));
    await waitFor(() => fetched.length > 0, 1000);
    await wait(400);
    // Drawn after the answer and its sweep: a key press brings it in line.
    const el = render(win, 'playerresp1', 'Loud');
    await wait(400);
    t('a tile drawn after the sweep keeps YouTube\'s title until something happens', shownTitle(el) === 'Loud');
    win.document.dispatchEvent(new win.KeyboardEvent('keydown', { bubbles: true }));
    await waitFor(() => shownTitle(el) === 'Calm playerresp1', 1000);
    t('a key press: the tile gets DeArrow\'s title', shownTitle(el) === 'Calm playerresp1', shownTitle(el));
    win.close();
  }

  // ---- An old answer is asked for again; what it said shows until the new one is in ----
  {
    const { win, fetched, parse, known, bare, held, crowd, errors } = boot({});
    const start = win.Date.now();
    let since = 0;
    win.Date.now = () => start + since;
    known.add('titledvid01');
    bare.add('partsonly01');
    // The third is not in the answer at all.
    const ids = ['titledvid01', 'partsonly01', 'emptyvideo1'];
    const asked = () => ids.map((id) => fetched.filter((u) => u.endsWith('/' + prefixOf(id))).length).join();
    const show = () => itemsOf(parse(browse(ids.map((id) => tile(id, 'Loud ' + id)))));
    const first = show();
    await waitFor(() => tileTitle(first[0]) === 'Calm titledvid01' && asked() === '1,1,1', 2000);
    await wait(500);
    t('old answers: precondition: three videos asked about once', asked() === '1,1,1', asked());
    since = 12 * HOUR - 1;
    show();
    await wait(500);
    t('an answer is believed for 12 hours whatever is in it', asked() === '1,1,1', asked());
    // Submitted meanwhile.
    known.add('emptyvideo1');
    known.add('partsonly01');
    since = 12 * HOUR;
    held.on = true;
    const second = show();
    await waitFor(() => asked() === '1,2,2', 1000);
    await wait(500);
    t('after 12 hours the videos with nothing submitted are asked about again, one with a title is not', asked() === '1,2,2', asked());
    t('...as it was until the answer is in', second.map(tileTitle).join() === 'Calm titledvid01,Loud partsonly01,Loud emptyvideo1', second.map(tileTitle).join());
    held.on = false;
    held.list.splice(0).forEach((give) => { give(); });
    await waitFor(() => tileTitle(second[2]) === 'Calm emptyvideo1' && tileTitle(second[1]) === 'Calm partsonly01', 2000);
    t('...then with the title it got since', second.map(tileTitle).join() === 'Calm titledvid01,Calm partsonly01,Calm emptyvideo1', second.map(tileTitle).join());
    since = 72 * HOUR - 1;
    show();
    await wait(500);
    t('a title is believed for 3 days', asked() === '1,2,2', asked());
    since = 72 * HOUR;
    held.on = true;
    const el = render(win, 'titledvid01', 'Loud titledvid01');
    const third = show();
    t('after 3 days it still shows in the next response, before YouTube sees it', tileTitle(third[0]) === 'Calm titledvid01', tileTitle(third[0]));
    await waitFor(() => asked() === '2,2,2', 1000);
    await wait(500);
    t('...and on the tile while DeArrow is asked again', asked() === '2,2,2' && shownTitle(el) === 'Calm titledvid01' && tileTitle(third[0]) === 'Calm titledvid01',
      `${asked()} ${shownTitle(el)}`);
    held.list.splice(0).forEach((give) => { give({ ok: false, status: 500, json: () => Promise.resolve({}) }); });
    await wait(100);
    since += 60 * 1000 - 1;
    const fourth = show();
    await wait(500);
    t('...and when the server fails: asked again a minute later, not sooner', asked() === '2,2,2' && shownTitle(el) === 'Calm titledvid01' && tileTitle(fourth[0]) === 'Calm titledvid01',
      `${asked()} ${shownTitle(el)} ${tileTitle(fourth[0])}`);
    since += 1;
    show();
    await waitFor(() => asked() === '3,2,2', 1000);
    await wait(500);
    // Each pass over the drawn tiles asks the page for them.
    let sweeps = 0;
    const query = win.document.querySelectorAll;
    win.document.querySelectorAll = function (selector) {
      if (/^ytlr-tile-renderer/.test(selector)) sweeps++;
      return query.apply(this, arguments);
    };
    held.list.splice(0).forEach((give) => { give(); });
    await wait(1000);
    t('the same answer again: the tiles are left alone', asked() === '3,2,2' && sweeps === 0 && shownTitle(el) === 'Calm titledvid01', `${asked()} ${sweeps} ${shownTitle(el)}`);
    since += 72 * HOUR;
    crowd.set('titledvid01', 'Calmer');
    show();
    await waitFor(() => asked().indexOf('4') === 0, 1000);
    await wait(500);
    sweeps = 0;
    held.list.splice(0).forEach((give) => { give(); });
    await waitFor(() => shownTitle(el) === 'Calmer', 2000);
    t('another title: on the tile and in the response', sweeps === 1 && shownTitle(el) === 'Calmer' && tileTitle(third[0]) === 'Calmer', `${sweeps} ${shownTitle(el)} ${tileTitle(third[0])}`);
    held.on = false;
    held.list.splice(0).forEach((give) => { give(); });
    await wait(500);
    const before = asked();
    show();
    await wait(500);
    t('...which is believed from then on', before.indexOf('4') === 0 && asked() === before, `${before} ${asked()}`);
    t('no jsdomError (old answers)', errors.length === 0, errors[0]);
    win.close();
  }

  // ---- An old answer waits behind the videos that have none ----
  {
    const { win, fetched, parse, held } = boot({});
    const start = win.Date.now();
    let since = 0;
    win.Date.now = () => start + since;
    const ids = [];
    const prefixes = new Set();
    for (let i = 0; ids.length < 7; i++) {
      const id = 'behind' + String(i).padStart(5, '0');
      if (!prefixes.has(prefixOf(id))) { prefixes.add(prefixOf(id)); ids.push(id); }
    }
    const newest = ids.pop();
    const page = (list) => parse(browse(list.map((id) => tile(id, 'Loud ' + id))));
    ids.forEach((id) => { render(win, id, 'Loud ' + id); });
    page(ids);
    await waitFor(() => fetched.length === 6, 2000);
    await wait(500);
    t('old answers in line: precondition: six videos on screen, each asked about once', fetched.length === 6, String(fetched.length));
    since = 12 * 60 * 60 * 1000;
    held.on = true;
    render(win, newest, 'Loud ' + newest);
    page(ids.concat(newest));
    await wait(600);
    const again = fetched.slice(6).map((u) => u.split('/').pop());
    t('all on screen: the new one goes first, then the ones asked about again, two requests at a time in all',
      again.join() === [newest, ids[0]].map(prefixOf).join(), again.map((p) => ids.concat(newest).findIndex((id) => prefixOf(id) === p)).join());
    held.on = false;
    held.list.splice(0).forEach((give) => { give(); });
    await waitFor(() => fetched.length === 13, 2000);
    await wait(500);
    t('...each of them once', fetched.length === 13 && new Set(fetched.slice(6)).size === 7, String(fetched.length));
    // A page gone back to is drawn without a new response.
    since *= 2;
    held.on = true;
    win.document.dispatchEvent(new win.Event('keydown', { bubbles: true }));
    await wait(600);
    t('no new response, the tiles on screen: asked about again in the same line', fetched.length === 15, String(fetched.length));
    held.on = false;
    held.list.splice(0).forEach((give) => { give(); });
    await waitFor(() => fetched.length === 20, 2000);
    await wait(500);
    t('...all seven', fetched.length === 20 && new Set(fetched.slice(13)).size === 7, String(fetched.length));
    win.close();
  }

  // ---- DeArrow off, the original titles on: an old answer is not asked for again ----
  {
    const { win, fetched, parse, known, toggle, uploaded, crowd, held } = boot({});
    const start = win.Date.now();
    let since = 0;
    win.Date.now = () => start + since;
    // The second is in the response alone, not on screen.
    const ids = ['waswithdea1', 'waswithdea2'];
    ids.forEach((id) => { known.add(id); uploaded.set(id, 'As uploaded'); });
    const el = render(win, ids[0], 'Loud ' + ids[0]);
    const show = () => itemsOf(parse(browse(ids.map((id) => tile(id, 'Loud ' + id)))));
    const asked = () => ids.map((id) => fetched.filter((u) => u.endsWith('/' + prefixOf(id))).length).join();
    show();
    await waitFor(() => shownTitle(el) === 'Calm waswithdea1' && asked() === '1,1', 2000);
    await wait(500);
    toggle('dearrowUntranslatedTitles', true);
    toggle('enableDeArrow', false);
    await waitFor(() => shownTitle(el) === 'As uploaded', 2000);
    t('DeArrow off since: precondition: asked once, the title as uploaded', asked() === '1,1' && shownTitle(el) === 'As uploaded', `${asked()} ${shownTitle(el)}`);
    since = 80 * 60 * 60 * 1000;
    show();
    await wait(500);
    t('...the old answers are left alone', asked() === '1,1' && shownTitle(el) === 'As uploaded', `${asked()} ${shownTitle(el)}`);
    ids.forEach((id) => { crowd.set(id, 'Calmer'); });
    held.on = true;
    toggle('enableDeArrow', true);
    await wait(50);
    const seen = show();
    await waitFor(() => asked() === '2,2', 2000);
    await wait(500);
    t('...until DeArrow is on again: then they show while DeArrow is asked, on screen or not',
      asked() === '2,2' && shownTitle(el) === 'Calm waswithdea1' && seen.map(tileTitle).join() === 'Calm waswithdea1,Calm waswithdea2',
      `${asked()} ${shownTitle(el)} ${seen.map(tileTitle).join()}`);
    held.on = false;
    held.list.splice(0).forEach((give) => { give(); });
    await waitFor(() => shownTitle(el) === 'Calmer' && tileTitle(seen[1]) === 'Calmer', 2000);
    t('...and the new ones after it', asked() === '2,2' && shownTitle(el) === 'Calmer' && seen.map(tileTitle).join() === 'Calmer,Calmer',
      `${asked()} ${shownTitle(el)} ${seen.map(tileTitle).join()}`);
    win.close();
  }

  // ---- DeArrow switched off while old answers wait in line: the line is dropped ----
  {
    const { win, fetched, parse, toggle, held } = boot({ dearrowUntranslatedTitles: false });
    const start = win.Date.now();
    let since = 0;
    win.Date.now = () => start + since;
    const ids = [];
    const prefixes = new Set();
    for (let i = 0; ids.length < 5; i++) {
      const id = 'inline' + String(i).padStart(5, '0');
      if (!prefixes.has(prefixOf(id))) { prefixes.add(prefixOf(id)); ids.push(id); }
    }
    const show = () => parse(browse(ids.map((id) => tile(id, 'Loud ' + id))));
    show();
    await waitFor(() => fetched.length === 5, 2000);
    await wait(500);
    since = 12 * 60 * 60 * 1000;
    held.on = true;
    show();
    await wait(500);
    t('off with old answers in line: precondition: two of five asked about again', fetched.length === 7, String(fetched.length));
    toggle('dearrowUntranslatedTitles', true);
    toggle('enableDeArrow', false);
    await wait(50);
    held.on = false;
    held.list.splice(0).forEach((give) => { give(); });
    await wait(1000);
    const uploads = fetched.slice(7);
    t('...the three behind them are not looked up any more, not for their title as uploaded either',
      uploads.length === 2 && uploads.every((u, i) => u.indexOf('/oembed') !== -1 && u.indexOf(ids[i]) !== -1), uploads.join(' '));
    win.close();
  }

  // ---- An arrow key slides the rows for 0.3 s: no tile is measured and no picture drawn meanwhile ----
  {
    const DOWN = 40;
    const OK = 13;
    /** The app with slidevideo1 on screen, decided; `measured` and `drawn`: when a tile was measured and a copy drawn, in ms since start(). */
    const ready = async () => {
      // Its window would open after a few seconds and take the keys.
      const app = boot({ showWhatsNew: false });
      const { win, parse, known } = app;
      known.add('slidevideo1');
      known.add('slidevideo2');
      const el = render(win, 'slidevideo1', 'Loud slidevideo1');
      const first = parse(browse([tile('slidevideo1', 'Loud slidevideo1')]));
      await wait(1000);
      let from = 0;
      const since = () => win.Date.now() - from;
      const measured = [];
      const drawn = [];
      const box = win.HTMLElement.prototype.getBoundingClientRect;
      win.HTMLElement.prototype.getBoundingClientRect = function () {
        if (this === el) measured.push(since());
        return box.call(this);
      };
      const context = win.HTMLCanvasElement.prototype.getContext;
      win.HTMLCanvasElement.prototype.getContext = function () {
        drawn.push(since());
        return context.call(this);
      };
      const key = (type, keyCode) => { win.document.dispatchEvent(new win.KeyboardEvent(type, { bubbles: true, keyCode })); };
      const press = (keyCode) => { key('keydown', keyCode); key('keyup', keyCode); };
      return Object.assign(app, {
        el, first, measured, drawn, press,
        start: () => { from = win.Date.now(); measured.length = drawn.length = 0; },
        /** A key held for `ms`: the remote repeats it every 100 ms. */
        hold: async (keyCode, ms) => {
          for (let at = 0; at < ms; at += 100) { key('keydown', keyCode); await wait(100); }
          key('keyup', keyCode);
        }
      });
    };
    {
      const { win, el, first, measured, press, start, hold } = await ready();
      t('sliding rows: precondition: the tile on screen is decided', shownTitle(el) === 'Calm slidevideo1' && tileTitle(itemsOf(first)[0]) === 'Calm slidevideo1', shownTitle(el));
      start();
      press(OK);
      await wait(1000);
      t('a key that slides nothing: the tiles are gone through 300 ms later', measured.join() === '300', measured.join());
      start();
      press(DOWN);
      await wait(1000);
      t('an arrow key: once the slide is over', measured.join() === '350', measured.join());
      start();
      press(OK);
      await wait(200);
      press(DOWN);
      await wait(1000);
      t('...counted from the last one', measured.join() === '550', measured.join());
      start();
      await hold(DOWN, 4000);
      await wait(1000);
      t('one held: every 1.5 s, and once it is let go', measured.join() === '1500,3000,4250', measured.join());
      start();
      const holding = hold(DOWN, 1500);
      await wait(1550);
      // From a page YouTube kept, drawn during the last slide.
      const late = render(win, 'slidevideo1', 'Loud slidevideo1');
      await holding;
      await wait(1000);
      t('one let go as the 1.5 s are over: again after that slide, for the tiles it brought', measured.join() === '1500,1800' && shownTitle(late) === 'Calm slidevideo1',
        `${measured.join()} ${shownTitle(late)}`);
      win.close();
    }
    {
      const { win, parse, drawn, press, start } = await ready();
      start();
      press(DOWN);
      const items = itemsOf(parse(browse([tile('slidevideo1', 'Loud slidevideo1'), tile('slidevideo2', 'Loud slidevideo2')])));
      t('during a slide: a title already known is in the response at once', tileTitle(items[0]) === 'Calm slidevideo1', tileTitle(items[0]));
      await wait(100);
      t('...a new one as soon as its answer is in, its picture not drawn yet', tileTitle(items[1]) === 'Calm slidevideo2' && drawn.length === 0, `${tileTitle(items[1])} ${drawn.join()}`);
      await wait(1000);
      t('...but once the slide is over', drawn.join() === '350', drawn.join());
      win.close();
    }
    {
      // There 0.1 s before its time is up, in the middle of a slide: given up, it is not drawn after all.
      const { win, parse, drawn, start, hold, slow } = await ready();
      start();
      slow.ms = 14900;
      parse(browse([tile('slidevideo2', 'Loud slidevideo2')]));
      await wait(14500);
      const before = drawn.length;
      await hold(DOWN, 1000);
      await wait(2000);
      t('a picture given up during a slide is not drawn when the slide is over', before === 0 && drawn.length === 0, drawn.join());
      win.close();
    }
    {
      const { win, parse, drawn, start, hold } = await ready();
      start();
      const holding = hold(DOWN, 4000);
      parse(browse([tile('slidevideo2', 'Loud slidevideo2')]));
      await holding;
      t('an arrow key held: the picture, there after 1 ms, is drawn 1.5 s later', drawn.join() === '1501', drawn.join());
      win.close();
    }
    {
      const { win, el, parse, measured, press, start, toggle, errors } = await ready();
      start();
      press(DOWN);
      parse(browse([tile('slidevideo2', 'Loud slidevideo2')]));
      await wait(320);
      toggle('enableDeArrow', false);
      await wait(1);
      t('DeArrow switched off during a slide: YouTube\'s title is back', measured.length === 0 && shownTitle(el) === 'Loud slidevideo1', `${measured.join()} ${shownTitle(el)}`);
      await wait(1000);
      t('...and stays: nothing that waited for the slide goes through the tiles', shownTitle(el) === 'Loud slidevideo1' && measured.length === 0, `${shownTitle(el)} ${measured.join()}`);
      t('no jsdomError (sliding rows)', errors.length === 0, errors[0]);
      win.close();
    }
  }

  // ---- The text block of a tile is gone through for DeArrow's badge only when the mark is in it ----
  {
    const { win, parse, bare, known, errors } = boot({});
    known.add('markedvideo');
    bare.add('plainvideo1');
    const els = [render(win, 'markedvideo', 'Loud markedvideo', { badge: true }), render(win, 'plainvideo1', 'Plain title')];
    const walked = els.map((el) => {
      const meta = el.querySelector('ytlr-tile-metadata-renderer');
      const seen = { times: 0 };
      meta.getElementsByTagName = function (name) {
        if (name === '*') seen.times++;
        return win.Element.prototype.getElementsByTagName.call(this, name);
      };
      return seen;
    });
    parse(browse([tile('markedvideo', 'Loud markedvideo'), tile('plainvideo1', 'Plain title')]));
    await wait(1000);
    const swept = walked[0].times;
    t('two tiles swept: the one with the badge is gone through, the other is not', swept > 0 && walked[1].times === 0, walked.map((seen) => seen.times).join());
    t('...the badge has its logo', els[0].querySelector('.badge span').classList.contains('foxtended-dearrow-badge'), els[0].outerHTML);
    t('no jsdomError (badge walk)', errors.length === 0, errors[0]);
    win.close();
  }

  // ---- Live chat (every few seconds while a stream plays) and comments bring no tile: the page's are left alone ----
  {
    // Copies of a third of the budget each: the third fills it.
    const copySize = modern ? 17 * 1024 * 1024 : Math.ceil(4 * 1024 * 1024 / 3);
    const { win, parse, known, fetched, errors } = boot({}, { copySize });
    const ids = ['chattervid1', 'chattervid2', 'chattervid3'];
    ids.forEach((id) => { known.add(id); });
    const el = render(win, ids[0], 'Loud ' + ids[0]);
    const box = el.getBoundingClientRect;
    let measured = 0;
    el.getBoundingClientRect = function () {
      measured++;
      return box.call(this);
    };
    const sweeps = async (data) => {
      measured = 0;
      parse(Object.assign({ responseContext: { _pad: pad } }, data));
      await wait(1000);
      return measured;
    };
    const chat = { continuationContents: { liveChatContinuation: { actions: [{ addChatItemAction: { item: { liveChatTextMessageRenderer: { message: { simpleText: 'Hi' } } } } }] } } };
    const comments = { continuationContents: { itemSectionContinuation: { contents: [{ commentThreadRenderer: { comment: { commentRenderer: { contentText: { simpleText: 'First' } } } } }] } } };
    parse(browse(ids.slice(0, 2).map((id) => tile(id, 'Loud ' + id))));
    await wait(1000);
    t('chat: precondition: the tile on screen is decided', shownTitle(el) === 'Calm chattervid1', shownTitle(el));
    let counts = [await sweeps(chat), await sweeps(comments)];
    t('a chat answer, a comments answer: the tiles are not gone through', counts.join() === '0,0', counts.join());
    counts = [
      await sweeps({ continuationContents: { horizontalListContinuation: { items: [tile(ids[0], 'Loud ' + ids[0])] } } }),
      await sweeps({ continuationContents: { itemSectionContinuation: { contents: [tile(ids[1], 'Loud ' + ids[1])] } } }),
      await sweeps({ items: [{ guideSectionRenderer: { items: [] } }] })
    ];
    t('the next tiles of a row or of a section, an answer of another kind without one: once each', counts.join() === '1,1,1', counts.join());
    // The third copy, then a chat answer finds the copies at their budget: everything is decided anew.
    parse(browse([tile(ids[2], 'Loud ' + ids[2])]));
    await wait(1000);
    const asked = fetched.length;
    parse(Object.assign({ responseContext: { _pad: pad } }, chat));
    const wiped = shownTitle(el);
    await wait(1000);
    t('a chat answer that makes DeArrow start over: the tile on screen has YouTube\'s title only until the sweep',
      wiped === 'Loud chattervid1' && shownTitle(el) === 'Calm chattervid1' && fetched.length === asked, `${wiped}, ${shownTitle(el)}, ${fetched.length - asked} requests`);
    t('no jsdomError (chat)', errors.length === 0, errors[0]);
    win.close();
  }

  // ---- "<" in a crowdsourced title: DeArrow's server sends it as U+2039 ----
  {
    const { win, parse, crowd, custom, known, errors } = boot({});
    known.add('heartvideo1');
    crowd.set('heartvideo1', 'I \u20393 this \u2039b>song');
    custom.set('oddtitle001', { titles: [{ title: null, original: false, votes: 1 }], thumbnails: [] });
    custom.set('oddtitle002', { titles: [null], thumbnails: [] });
    // Under the prefix of oddtitle001: one answer names both.
    const pair = 'pair0020570';
    known.add(pair);
    const el = render(win, 'heartvideo1', 'Loud heartvideo1');
    const items = itemsOf(parse(browse(['heartvideo1', 'oddtitle001', 'oddtitle002', pair].map((id) => tile(id, 'Loud ' + id)))));
    await waitFor(() => shownTitle(el) !== 'Loud heartvideo1', 2000);
    await wait(200);
    t('"<" in a title: as it was sent in, in the response and on screen', tileTitle(items[0]) === 'I <3 this <b>song' && shownTitle(el) === 'I <3 this <b>song', `${tileTitle(items[0])} | ${shownTitle(el)}`);
    t('...as text, not as markup', el.getElementsByTagName('b').length === 0, el.innerHTML.slice(0, 300));
    t('...a title that is no text, or none, leaves YouTube\'s, and the next video of that answer has its own',
      prefixOf(pair) === prefixOf('oddtitle001') && items.slice(1).map(tileTitle).join() === `Loud oddtitle001,Loud oddtitle002,Calm ${pair}`, items.slice(1).map(tileTitle).join());
    win.dispatchEvent(new win.Event('pagehide'));
    t('...and is kept that way', win.localStorage.getItem(KEPT).split('\n').some((line) => line.indexOf('"I <3 this <b>song"') !== -1), win.localStorage.getItem(KEPT));
    t('no jsdomError ("<" in a title)', errors.length === 0, errors[0]);
    win.close();
  }

  // ---- Requests that fail at once: a connection dead since the last one, or no network ----
  {
    const ids = [];
    const prefixes = new Set();
    for (let i = 0; ids.length < 30; i++) {
      const id = 'request' + String(i).padStart(4, '0');
      if (!prefixes.has(prefixOf(id))) { prefixes.add(prefixOf(id)); ids.push(id); }
    }
    const show = (parse) => itemsOf(parse(browse(ids.map((id) => tile(id, 'Loud ' + id)))));
    const calm = (items) => items.filter((item) => tileTitle(item).indexOf('Calm') === 0).length;
    const fail = () => new Promise((resolve, reject) => { setTimeout(() => { reject(new TypeError('Failed to fetch')); }, 5); });
    {
      // The first two went out together on connections half an hour old.
      const { win, parse, known, fetched } = boot({});
      ids.forEach((id) => { known.add(id); });
      const answer = win.fetch;
      let dead = 2;
      win.fetch = (url) => (dead-- > 0 ? fail() : answer(url));
      const items = show(parse);
      await wait(1000);
      t('connections that died meanwhile: every video has its title', calm(items) === 30 && fetched.length === 30, `${calm(items)} ${fetched.length}`);
      win.close();
    }
    {
      const { win, parse, known } = boot({});
      ids.forEach((id) => { known.add(id); });
      const answer = win.fetch;
      let sent = 0;
      let network = false;
      win.fetch = (url) => { sent++; return network ? answer(url) : fail(); };
      let items = show(parse);
      await wait(1000);
      t('no network, though the TV does not say so: of a page of 30 only the first two are asked about twice', calm(items) === 0 && sent === 32, `${calm(items)} ${sent}`);
      await wait(60000);
      network = true;
      items = show(parse);
      await wait(1000);
      t('...and all again a minute later', calm(items) === 30 && sent === 62, `${calm(items)} ${sent}`);
      win.close();
    }
  }

  // ---- The answers kept on the TV from one start of the app to the next ----
  // A clock on the hour, 500000 hours after 1970.
  const START = 500000 * HOUR;
  /** Sets the page's clock; returns a function that moves it. */
  const clock = (win, hours) => {
    let at = START + hours * HOUR;
    win.Date.now = () => at;
    return (more) => { at = START + more * HOUR; };
  };
  const page = (parse, ids) => itemsOf(parse(browse(ids.map((id) => tile(id, 'Loud ' + id)))));
  /** What was asked for: the hash prefix, or "id <id>" for a request that names the video. */
  const asked = (fetched) => fetched.map((u) => (u.indexOf('?videoID=') !== -1 ? 'id ' + u.split('=').pop() : u.split('/').pop()));
  const stored = (win) => win.localStorage.getItem(KEPT);
  // As the first of the starts below leaves them for the next ones.
  const LINES = [
    '["titledvid01",500072,"Calm titledvid01",12.5]',
    '["casualvid01",500072,"Calm casualvid01",12.5,-1,["Loud casualvid01",""]]',
    '["partsonly01",500012,0,-1,30]',
    '["ownpicture1",500072,0,-2,2.5]',
    '["lockedvid01",500072,"Locked \u0151"]',
    '["emptyvideo1",500012,0,-1,7.5]',
    '["votedback01",500072]'
  ];
  {
    const { win, fetched, images, parse, known, bare, custom, times, casual, errors } = boot({ dearrowThumbnailFallback: 'random' });
    clock(win, 0);
    known.add('titledvid01');
    known.add('casualvid01');
    casual.set('casualvid01', [{ id: 'a', count: 1, title: 'Loud casualvid01' }, null, { id: 'b', count: 0, title: 'Loud' }, { id: 'c', count: 2, title: null }]);
    bare.add('partsonly01');
    custom.set('ownpicture1', { titles: [{ title: 'Down', original: false, votes: -1 }], thumbnails: [{ original: true, votes: 2 }], randomTime: 0.25, videoDuration: 10,
      casualVotes: [{ id: 'a', count: 1, title: 'No use without a title' }] });
    custom.set('lockedvid01', { titles: [{ title: 'Locked \u0151', original: false, votes: -3, locked: true }], thumbnails: [{ timestamp: 3, original: false, votes: -1 }],
      casualVotes: [{ id: 'a', count: 0, title: 'Locked' }] });
    times.set('emptyvideo1', { randomTime: 0.125, videoDuration: 60 });
    custom.set('votedback01', { titles: [], thumbnails: [{ original: true, votes: -1 }] });
    const ids = ['titledvid01', 'casualvid01', 'partsonly01', 'ownpicture1', 'lockedvid01', 'emptyvideo1', 'votedback01'];
    page(parse, ids);
    await waitFor(() => images.length >= 6, 2000);
    await wait(100);
    t('answers kept: precondition: seven videos asked about, three of them by their id for the random frame', asked(fetched).slice().sort().join() ===
      ids.map(prefixOf).concat('id lockedvid01', 'id emptyvideo1', 'id votedback01').sort().join(), asked(fetched).join());
    t('answers kept: nothing is written while they come in', stored(win) === null, stored(win));
    await wait(29700);
    t('...nor for half a minute after the last one', stored(win) === null, stored(win));
    await wait(300);
    t('...then a line for each, without what it has not', stored(win) === LINES.join('\n'), stored(win));
    t('no jsdomError (answers kept)', errors.length === 0, errors[0]);
    win.close();
  }
  {
    let reads = 0;
    const { win, fetched, images, parse, errors } = boot({ dearrowThumbnailFallback: 'random' }, {
      kept: LINES.join('\n'),
      storage: (w) => { watchStorage(w, (name, key) => { if (name === 'getItem' && key === KEPT) reads++; }); }
    });
    clock(win, 11);
    const ids = ['titledvid01', 'casualvid01', 'partsonly01', 'ownpicture1', 'emptyvideo1', 'votedback01', 'newvideo001'];
    await wait(1000);
    t('the next start: the kept answers are not read before a video is there', reads === 0, String(reads));
    const items = page(parse, ids);
    // No timer runs in this: YouTube draws the response later than that.
    await wait(0);
    t('...then a title is in the response before YouTube draws it', items.map(tileTitle).join() ===
      'Calm titledvid01,Calm casualvid01,Loud partsonly01,Loud ownpicture1,Loud emptyvideo1,Loud votedback01,Loud newvideo001', items.map(tileTitle).join());
    await wait(1000);
    page(parse, ids);
    await wait(1000);
    t('...only the video not seen before is asked about, and the random frame\'s time where it was not known',
      asked(fetched).join() === `${prefixOf('newvideo001')},id votedback01,id newvideo001`, asked(fetched).join());
    t('...the kept ones were read once', reads === 1, String(reads));
    const frames = images.filter((u) => u.indexOf('dearrow-thumb') !== -1).map((u) => /videoID=([\w-]+)&time=([\d.]+)/.exec(u).slice(1).join(' '));
    t('...and their pictures are the same as before', frames.join() === 'titledvid01 12.5,casualvid01 12.5,partsonly01 30,emptyvideo1 7.5', frames.join());
    t('no jsdomError (next start)', errors.length === 0, errors[0]);
    win.close();
  }
  {
    // Casual Mode goes by the kept votes.
    const { win, fetched, parse } = boot({ dearrowCasualMode: true }, { kept: [LINES[0], LINES[1].replace(',""', '')].join('\n') });
    clock(win, 11);
    const items = itemsOf(parse(browse([tile('casualvid01', 'Loud casualvid01'), tile('titledvid01', 'Loud titledvid01')])));
    await wait(500);
    t('Casual Mode: a kept vote keeps YouTube\'s title', items.map(tileTitle).join() === 'Loud casualvid01,Calm titledvid01' && fetched.length === 0,
      `${items.map(tileTitle).join()} ${asked(fetched).join()}`);
    win.close();
  }
  {
    // Old ones, and one written while the TV's clock was years ahead.
    // The last one came a moment ago: its hour is the end of the hour it is due in.
    const kept = [LINES[0], LINES[2], LINES[4].replace('500072', '590000'), '["justnowvid1",500144,"Calm justnowvid1"]'].join('\n');
    const { win, fetched, parse, known, crowd, held } = boot({}, { kept });
    const at = clock(win, 71.5);
    const ids = ['titledvid01', 'partsonly01', 'lockedvid01', 'justnowvid1'];
    ids.forEach((id) => { known.add(id); crowd.set(id, 'Calmer'); });
    held.on = true;
    const items = page(parse, ids);
    await wait(500);
    t('kept for 12 hours or 3 days, then asked for again, one from a clock ahead of time at once', asked(fetched).join() === ['partsonly01', 'lockedvid01'].map(prefixOf).join(),
      asked(fetched).join());
    t('...showing what is kept meanwhile', items.map(tileTitle).join() === 'Calm titledvid01,Loud partsonly01,Locked \u0151,Calm justnowvid1', items.map(tileTitle).join());
    at(72);
    const later = page(parse, ids);
    await wait(500);
    held.list.splice(0).forEach((give) => { give(); });
    await wait(500);
    held.list.splice(0).forEach((give) => { give(); });
    await wait(500);
    t('...and the new answer then', asked(fetched).slice(2).join() === prefixOf('titledvid01') && later.map(tileTitle).join() === 'Calmer,Calmer,Calmer,Calm justnowvid1',
      `${asked(fetched).slice(2).join()} ${later.map(tileTitle).join()}`);
    win.close();
  }
  {
    // Nothing is on screen yet, so the first lookups are the first row's and fetch the start frame along.
    const { win, images, fetched, parse, known } = boot({ dearrowThumbnailFallback: 'start' }, { kept: '["titledvid01",500000,"Calm titledvid01",12.5]' });
    clock(win, 1);
    known.add('titledvid01');
    page(parse, ['titledvid01', 'newvideo001']);
    await wait(500);
    t('asked about again: the start frame is fetched for the new video, not for the one with its own', fetched.length === 2 &&
      images.map((u) => u.split('/').pop().replace(/&off.*/, '')).join() === 'hq1.jpg,getThumbnail?videoID=titledvid01&time=12.5' && images[0].indexOf('newvideo001') !== -1, images.join());
    win.close();
  }
  {
    // What a crash or a hand left in the key.
    const kept = ['{"partsonly01":1,"1":500072}', '["titledvid01",500072,"Cut o', '["nohourvideo","x","Calm"]', '["emptyvideo1",500072,{"a":1},"x",[],7]', '["emptyvideo2"', '', 'null'].join('\n');
    const { win, fetched, parse, known, errors } = boot({ dearrowThumbnailFallback: 'random' }, { kept });
    clock(win, 1);
    known.add('titledvid01');
    const items = page(parse, ['titledvid01', 'partsonly01', 'nohourvideo', 'emptyvideo1', 'emptyvideo2']);
    await wait(500);
    t('a broken line is a video not seen before, a line with odd values one with nothing',
      asked(fetched).filter((u) => u.indexOf('id ') !== 0).join() === ['titledvid01', 'partsonly01', 'nohourvideo', 'emptyvideo2'].map(prefixOf).join(), asked(fetched).join());
    t('...and its title stays YouTube\'s', items.map(tileTitle).join() === 'Calm titledvid01,Loud partsonly01,Loud nohourvideo,Loud emptyvideo1,Loud emptyvideo2', items.map(tileTitle).join());
    await wait(30000);
    t('...and the answers take the place of the broken ones', stored(win) === ['["emptyvideo1",500072,{"a":1},"x",[],7]',
      '["titledvid01",500073,"Calm titledvid01",12.5]', '["partsonly01",500013]', '["nohourvideo",500013]', '["emptyvideo2",500013]'].join('\n'), stored(win));
    t('no jsdomError (broken lines)', errors.length === 0, errors[0]);
    win.close();
  }
  {
    // DeArrow failed for one video, though the random frame's time came for it.
    const { win, fetched, parse, times, held } = boot({ dearrowThumbnailFallback: 'random' }, { kept: LINES[5] });
    clock(win, 12);
    times.set('failedvid01', { randomTime: 0.5, videoDuration: 60 });
    held.on = true;
    page(parse, ['failedvid01', 'emptyvideo1']);
    await wait(100);
    held.list.shift()({ ok: false, status: 503, json: () => Promise.resolve({}) });
    held.on = false;
    held.list.splice(0).forEach((give) => { give(); });
    await wait(31000);
    t('a failed answer is not kept, one asked about again keeps the time of its random frame, not asked for again',
      stored(win) === '["emptyvideo1",500024,0,-1,7.5]' && asked(fetched).join() === `${prefixOf('failedvid01')},${prefixOf('emptyvideo1')},id failedvid01`,
      `${stored(win)} ${asked(fetched).join()}`);
    win.close();
  }
  {
    // The TV's storage refuses everything.
    const refused = [];
    const { win, fetched, parse, known, errors } = boot({}, {
      storage: (w) => { watchStorage(w, (name, key) => { if (key === KEPT) { refused.push(name); throw new Error('refused'); } }); }
    });
    clock(win, 0);
    known.add('titledvid01');
    const items = page(parse, ['titledvid01']);
    await wait(31000);
    t('a storage that refuses: DeArrow works as without it', refused.join() === 'getItem,setItem,removeItem' && tileTitle(items[0]) === 'Calm titledvid01' && fetched.length === 1,
      `${refused.join()} ${tileTitle(items[0])} ${fetched.length}`);
    t('no jsdomError (storage refuses)', errors.length === 0, errors[0]);
    win.close();
  }
  {
    // Full: nothing more goes in, as Chromium has it (what a key held is given back first).
    let limit = Infinity;
    const old = '["titledvid01",500072,"Calm titledvid01",12.5]';
    let size = null;
    const { win, parse, known, toggle, errors } = boot({}, {
      kept: old,
      storage: (w) => {
        const real = w.localStorage;
        size = (but) => {
          let sum = 0;
          for (let i = 0; i < real.length; i++) if (real.key(i) !== but) sum += real.key(i).length + real.getItem(real.key(i)).length;
          return sum;
        };
        watchStorage(w, (name, key, value) => {
          if (name === 'setItem' && size(key) + key.length + String(value).length > limit) throw new Error('QuotaExceededError');
        });
      }
    });
    clock(win, 0);
    known.add('othervideo1');
    const items = page(parse, ['titledvid01', 'othervideo1']);
    await wait(29000);
    limit = size(null);
    // One letter more to store than its default.
    toggle('showWhatsNew', false);
    await wait(500);
    const config = () => JSON.parse(win.localStorage.getItem('foxtended-configuration'));
    t('a full storage: precondition: a setting has no room, what was kept is still there', config().showWhatsNew === true && stored(win) === old, `${config().showWhatsNew} ${stored(win)}`);
    await wait(2000);
    toggle('checkForUpdates', false);
    await wait(500);
    t('...what was kept makes room: the settings are stored', stored(win) === null && config().showWhatsNew === false && config().checkForUpdates === false,
      `${stored(win)} ${config().showWhatsNew} ${config().checkForUpdates}`);
    t('...and the titles still show', items.map(tileTitle).join() === 'Calm titledvid01,Calm othervideo1', items.map(tileTitle).join());
    t('no jsdomError (storage full)', errors.length === 0, errors[0]);
    win.close();
  }
  {
    // When it is written.
    const { win, parse, known, fetched } = boot({});
    clock(win, 0);
    const see = async (id) => { known.add(id); page(parse, [id]); await wait(100); };
    const has = (id) => (stored(win) || '').indexOf(id) !== -1;
    const hide = (hidden) => {
      Object.defineProperty(win.document, 'hidden', { value: hidden, configurable: true });
      win.document.dispatchEvent(new win.Event('visibilitychange'));
    };
    await see('beforehide1');
    hide(false);
    t('back on screen: not written', !has('beforehide1'));
    hide(true);
    t('the app goes to the background: written now', has('beforehide1'), stored(win));
    hide(false);
    await see('beforeclose');
    win.dispatchEvent(new win.Event('pagehide'));
    t('the app closes: written now', has('beforeclose'), stored(win));
    await see('beforevideo');
    await wait(29000);
    win.dispatchEvent(new win.Event('hashchange'));
    await wait(29900);
    t('a video opened meanwhile: not written while it starts', !has('beforevideo'), stored(win));
    await wait(200);
    t('...but half a minute after it', has('beforevideo'), stored(win));
    win.localStorage.removeItem(KEPT);
    win.dispatchEvent(new win.Event('hashchange'));
    hide(true);
    win.dispatchEvent(new win.Event('pagehide'));
    page(parse, ['beforevideo']);
    await wait(31000);
    t('nothing new: not written again', stored(win) === null && fetched.length === 3, `${stored(win)} ${fetched.length}`);
    win.close();
  }
  {
    // Switched off.
    const { win, parse, known, toggle, held, fetched, errors } = boot({}, { kept: '["titledvid01",500072,"Calm titledvid01",12.5]' });
    clock(win, 0);
    ['titledvid01', 'towrite0001', 'laterans001', 'afteron0001'].forEach((id) => { known.add(id); });
    page(parse, ['titledvid01', 'towrite0001']);
    await wait(500);
    toggle('dearrowCleanEmojis', false);
    await wait(500);
    t('another setting of DeArrow changed: what is kept stays', stored(win) === '["titledvid01",500072,"Calm titledvid01",12.5]', stored(win));
    held.on = true;
    page(parse, ['laterans001']);
    await wait(100);
    toggle('enableDeArrow', false);
    await wait(50);
    t('DeArrow off: nothing is kept on the TV', stored(win) === null, stored(win));
    held.on = false;
    held.list.splice(0).forEach((give) => { give(); });
    win.dispatchEvent(new win.Event('pagehide'));
    await wait(31000);
    t('...neither an answer waiting to be written nor one still on its way brings it back', stored(win) === null && fetched.length === 2, `${stored(win)} ${fetched.length}`);
    toggle('enableDeArrow', true);
    await wait(500);
    page(parse, ['afteron0001']);
    await wait(31000);
    t('...on again: the answers from then on are kept', stored(win) === '["afteron0001",500072,"Calm afteron0001",12.5]', stored(win));
    t('no jsdomError (switched off)', errors.length === 0, errors[0]);
    win.close();
  }
  {
    // Off when the app starts, with no switch seen: a guest who had it on starts from the defaults again.
    const kept = '["titledvid01",500072,"Calm titledvid01",12.5]';
    const guest = (w) => { w.localStorage.setItem('yt.leanback.default::last-identity-used', JSON.stringify({ data: { identityType: 'UNAUTHENTICATED_GUEST' } })); };
    const atStart = (cfg, storage) => {
      const { win } = boot(cfg, { kept, storage });
      const text = stored(win);
      win.close();
      return text;
    };
    const left = [atStart({ perAccountSettings: true }, guest), atStart({ enableDeArrow: false }), atStart({ perAccountSettings: true })];
    t('DeArrow off when the app starts (a guest, or switched off): nothing is kept on the TV; with it on it is', left[0] === null && left[1] === null && left[2] === kept, left.join(' '));
  }
  {
    // The original titles alone: DeArrow is off, and so is what it kept.
    let reads = 0;
    const { win, parse, uploaded, fetched } = boot({ enableDeArrow: false, dearrowUntranslatedTitles: true }, {
      kept: '["titledvid01",500072,"Calm titledvid01",12.5]',
      storage: (w) => { watchStorage(w, (name, key) => { if (name === 'getItem' && key === KEPT) reads++; }); }
    });
    clock(win, 0);
    uploaded.set('titledvid01', 'As uploaded');
    const items = page(parse, ['titledvid01']);
    await wait(31000);
    t('the original titles without DeArrow: what is kept is not read', reads === 0 && tileTitle(items[0]) === 'As uploaded' && fetched.length === 1, `${reads} ${tileTitle(items[0])} ${fetched.length}`);
    win.close();
  }
  {
    // With DeArrow: the title as uploaded still takes its request, DeArrow's answer none.
    const { win, parse, uploaded, fetched } = boot({ dearrowUntranslatedTitles: true }, { kept: '["emptyvideo1",500012]\n["titledvid01",500072,"Calm titledvid01",12.5]' });
    clock(win, 0);
    uploaded.set('emptyvideo1', 'As uploaded');
    const items = page(parse, ['emptyvideo1', 'titledvid01']);
    await wait(500);
    t('the original titles with DeArrow: only the video without a title of its own is asked about, at YouTube', items.map(tileTitle).join() === 'As uploaded,Calm titledvid01' &&
      fetched.length === 1 && fetched[0].indexOf('/oembed') !== -1, `${items.map(tileTitle).join()} ${fetched.join()}`);
    win.close();
  }
  {
    // Those requests take their turn, and none goes out for a video still in line when the setting changes.
    const ids = [];
    for (let i = 0; i < 40; i++) ids.push('uploads' + String(i).padStart(4, '0'));
    const { win, parse, uploaded, toggle } = boot({ dearrowUntranslatedTitles: true }, { kept: ids.map((id) => `["${id}",500012]`).join('\n') });
    clock(win, 0);
    ids.forEach((id) => { uploaded.set(id, 'As uploaded'); });
    const answer = win.fetch;
    let out = 0;
    let most = 0;
    let sent = 0;
    win.fetch = (url) => {
      sent++;
      most = Math.max(most, ++out);
      return new Promise((resolve) => { setTimeout(resolve, 100); }).then(() => { out--; return answer(url); });
    };
    page(parse, ids.slice(0, 6));
    await wait(1000);
    t('the original titles with DeArrow: two requests at a time for what is not on screen', sent === 6 && most === 2, `${sent} ${most}`);
    toggle('dearrowUntranslatedTitles', false);
    await wait(500);
    page(parse, ids.slice(6));
    await wait(0);
    toggle('dearrowUntranslatedTitles', true);
    await wait(1000);
    t('...switched on while known videos wait in line: none is asked about', sent === 6, String(sent));
    page(parse, ids.slice(39));
    await wait(200);
    t('...until a response shows it again', sent === 7, String(sent));
    win.close();
  }
  {
    // The latest thousand.
    const id = (i) => 'line' + String(i).padStart(7, '0');
    const lines = [];
    for (let i = 0; i < 1000; i++) lines.push(`["${id(i)}",500012]`);
    // More than the two answers below would push out.
    const surplus = ['tooold00001', 'tooold00002', 'tooold00003'].map((old) => `["${old}",500012]`);
    const { win, parse, known, bare } = boot({}, { kept: surplus.concat(lines).join('\n') });
    clock(win, 0);
    known.add('titledvid01');
    bare.add(id(5));
    page(parse, ['titledvid01']);
    await wait(500);
    clock(win, 12);
    page(parse, [id(5)]);
    await wait(31000);
    const now = stored(win).split('\n');
    t('the latest 1000 are kept, one asked about again among them as the newest', now.length === 1000 && now[0] === lines[1] && now[4] === lines[6] &&
      now[998] === '["titledvid01",500072,"Calm titledvid01",12.5]' && now[999] === `["${id(5)}",500024,0,-1,30]`, `${now.length} ${now[0]} ${now[4]} ${now[998]} ${now[999]}`);
    win.close();
  }
  {
    // A whole page of them: the first at once, the rest a few at a time.
    const ids = [];
    for (let i = 0; i < 100; i++) ids.push('page' + String(i).padStart(7, '0'));
    const { win, parse, fetched, held } = boot({}, { kept: ids.map((id) => `["${id}",500072,"Calm ${id}"]`).join('\n') });
    clock(win, 0);
    // On screen, as after a jump down the page: four new videos, their answers slow to come, and the 91st known one.
    const slow = ['slowvideo01', 'slowvideo02', 'slowvideo03', 'slowvideo04'];
    held.on = true;
    slow.concat(ids[90]).forEach((id) => { render(win, id, 'Loud ' + id); });
    page(parse, slow);
    const items = page(parse, ids.slice(0, 70)).concat(page(parse, ids.slice(70)));
    const done = () => items.map((item, i) => (tileTitle(item).indexOf('Calm') === 0 ? i : -1)).filter((i) => i >= 0);
    // The first `n` of the first response and the 20 of the second one.
    const upTo = (n) => ids.map((id, i) => i).filter((i) => i < n || (i >= 70 && i < 90)).join();
    await wait(0);
    t('a page of known videos: 20 titles of a response before YouTube draws it', done().join() === upTo(20), done().join());
    await wait(50);
    t('...then 5 every 50 ms, of however many responses', done().join() === upTo(25), done().join());
    await wait(200);
    t('...in the page\'s order', done().join() === upTo(45), done().join());
    await wait(50);
    t('...and what is on screen when it is seen there', done().join() === upTo(50) + ',90', done().join());
    await wait(600);
    t('...until all have theirs, without a request', done().length === 100 && asked(fetched).join() === slow.map(prefixOf).join(), `${done().length} ${asked(fetched).join()}`);
    win.close();
  }

  // ---- The title over the player's controls ----
  // The watch page's answer as YouTube sends it: the video's title in four places, and a row of tiles under the player.
  const watchPage = (id, title, row = []) => ({
    responseContext: { _pad: pad },
    contents: {
      singleColumnWatchNextResults: {
        results: { results: { contents: [{ itemSectionRenderer: { contents: [
          { videoMetadataRenderer: { title: { runs: [{ text: title }] }, videoId: id, owner: { videoOwnerRenderer: { title: { runs: [{ text: 'Channel' }] } } } } }
        ] } }] } },
        autoplay: { autoplay: { replayVideoRenderer: { pivotVideoRenderer: { title: { simpleText: title }, videoId: id } } } },
        pivot: { sectionListRenderer: { contents: [{ shelfRenderer: { content: { horizontalListRenderer: { items: row } } } }] } }
      }
    },
    playerOverlays: { playerOverlayRenderer: { replay: { playerOverlayReplayRenderer: { title: { simpleText: title } } } } },
    engagementPanels: [{ engagementPanelSectionListRenderer: { content: { structuredDescriptionContentRenderer: { items: [
      { videoDescriptionHeaderRenderer: { title: { runs: [{ text: title }] } } }
    ] } } } }]
  });
  const overPlayer = (r) => r.contents.singleColumnWatchNextResults.results.results.contents[0].itemSectionRenderer.contents[0].videoMetadataRenderer;
  const underPlayer = (r) => r.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items;
  const inPlace = (r) => { const { title } = overPlayer(r); return title.runs ? title.runs.map((run) => run.text).join('') : title.simpleText; };
  /** The title as YouTube draws it: once, then again only for a new object. */
  const controls = (r) => {
    let drawn = null;
    let text = '';
    const show = () => {
      if (overPlayer(r).title !== drawn) { drawn = overPlayer(r).title; text = inPlace(r); }
      return text;
    };
    show();
    return show;
  };
  /** Opens a video: its address, then the watch page's answer. */
  const watch = (win, parse, id, title, row) => { win.location.hash = '#/watch?v=' + id; return parse(watchPage(id, title, row)); };
  {
    // Known from its tile, then switched off and on while it plays.
    const { win, fetched, images, parse, toggle, known, crowd, errors } = boot({});
    known.add('playedvid01');
    crowd.set('playedvid01', 'calm boat');
    const tiles = page(parse, ['playedvid01']);
    await waitFor(() => tileTitle(tiles[0]) === 'calm boat' && images.length === 1, 2000);
    const sent = watchPage('playedvid01', 'Loud playedvid01');
    const r = watch(win, parse, 'playedvid01', 'Loud playedvid01');
    t('over the player, a video known from its tile: DeArrow\'s title, there before YouTube draws it', inPlace(r) === 'calm boat', inPlace(r));
    const rest = (a) => JSON.stringify([a.contents.singleColumnWatchNextResults.autoplay, a.playerOverlays, a.engagementPanels, Object.assign({}, overPlayer(a), { title: 0 })]);
    t('...the Description and "Play again" keep YouTube\'s, and nothing is added', rest(r) === rest(sent), rest(r));
    const show = controls(r);
    await wait(1000);
    t('...without another request or picture', fetched.length === 1 && images.length === 1 && show() === 'calm boat', `${asked(fetched).join()} ${images.length} ${show()}`);
    setting(win, 'dearrowTitleFormatting').pick('Title Case');
    await wait(1000);
    t('...in the title style chosen while it plays', show() === 'Calm Boat', show());
    toggle('enableDeArrow', false);
    await wait(1000);
    t('...switched off while it plays: YouTube\'s own', show() === 'Loud playedvid01' && JSON.stringify(overPlayer(r)) === JSON.stringify(overPlayer(sent)), JSON.stringify(overPlayer(r)));
    toggle('enableDeArrow', true);
    await wait(1000);
    t('...switched on again: DeArrow\'s, for the video that plays', show() === 'Calm Boat' && fetched.length === 1, `${show()} ${asked(fetched).join()}`);
    toggle('enableDeArrow', false);
    const next = watch(win, parse, 'playedvid01', 'Loud playedvid01');
    await wait(1000);
    t('...and off, the next answer is left as it came', JSON.stringify(overPlayer(next)) === JSON.stringify(overPlayer(sent)), JSON.stringify(overPlayer(next)));
    t('no jsdomError (over the player)', errors.length === 0, errors[0]);
    win.close();
  }
  {
    // Kept from before the app started: a video opened from another app, say. So are the 25 its Description links to.
    const linked = [];
    for (let i = 0; i < 25; i++) linked.push('linked' + String(i).padStart(5, '0'));
    const { win, fetched, parse } = boot({}, { kept: linked.map((id) => `["${id}",500072,"Calm ${id}"]`).concat(LINES[0]).join('\n') });
    clock(win, 11);
    const answer = watchPage('titledvid01', 'Loud titledvid01');
    answer.engagementPanels.push({ engagementPanelSectionListRenderer: { content: { richTextListViewModel: { segments: linked.map((id) => ({ sectionRenderer: {
      lockupViewModel: { contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', metadata: { lockupMetadataViewModel: { title: { content: 'Loud ' + id } } } }
    } })) } } } });
    win.location.hash = '#/watch?v=titledvid01';
    const r = parse(answer);
    await wait(0);
    const links = r.engagementPanels[1].engagementPanelSectionListRenderer.content.richTextListViewModel.segments.map((s) => s.sectionRenderer.lockupViewModel.metadata.lockupMetadataViewModel.title.content);
    t('over the player, a video known from before the app started: there before YouTube draws it, ahead of the videos its Description links to',
      inPlace(r) === 'Calm titledvid01' && links.filter((title) => title.indexOf('Calm') === 0).length === 19 && fetched.length === 0, `${inPlace(r)} | ${links.join()} | ${asked(fetched).join()}`);
    win.close();
  }
  {
    // Not known, and the next video opened before the answer is there.
    const { win, fetched, parse, known, held } = boot({});
    ['latevideo01', 'latevideo02'].forEach((id) => { known.add(id); });
    held.on = true;
    const first = watch(win, parse, 'latevideo01', 'Loud one');
    const showFirst = controls(first);
    await wait(1000);
    const second = watch(win, parse, 'latevideo02', 'Loud two');
    const show = controls(second);
    await wait(1000);
    t('over the player, a video not known: YouTube\'s title until the answer is there', show() === 'Loud two' && held.list.length === 2 &&
      asked(fetched).join() === ['latevideo01', 'latevideo02'].map(prefixOf).join(), `${show()} ${held.list.length} ${asked(fetched).join()}`);
    held.list.splice(0, 1).forEach((give) => { give(); });
    await wait(1000);
    t('...the late answer of the video before changes its own title alone', show() === 'Loud two' && showFirst() === 'Calm latevideo01', `${show()} ${showFirst()}`);
    held.list.splice(0, 1).forEach((give) => { give(); });
    await wait(1000);
    t('...and its own comes the next time the controls do', show() === 'Calm latevideo02', show());
    win.close();
  }
  {
    // A page of videos waits for its answers, two at a time; the video that plays goes ahead of them.
    const { win, fetched, parse, known, held } = boot({});
    const ids = ['waitingvid1', 'waitingvid2', 'waitingvid3', 'waitingvid4'];
    ids.concat('aheadvideo1').forEach((id) => { known.add(id); });
    held.on = true;
    page(parse, ids);
    await wait(1000);
    t('over the player: precondition: two of a page\'s videos are asked about', asked(fetched).join() === ids.slice(0, 2).map(prefixOf).join(), asked(fetched).join());
    watch(win, parse, 'aheadvideo1', 'Loud');
    await wait(1000);
    t('...the video that plays does not wait behind the others', asked(fetched).slice(2).join() === prefixOf('aheadvideo1'), asked(fetched).join());
    win.close();
  }
  {
    // No tile of it on the page: no picture is asked for, whose request would name it. One comes with its tile.
    const { win, fetched, images, parse, times, errors } = boot({ dearrowThumbnailFallback: 'random' });
    times.set('playsalone1', { randomTime: 0.5 });
    watch(win, parse, 'playsalone1', 'Loud playsalone1');
    await wait(3000);
    t('over the player, a video of no tile: asked about without its id, no picture loaded', asked(fetched).join() === prefixOf('playsalone1') && images.length === 0, `${asked(fetched).join()} ${images.join()}`);
    const own = tile('playsalone1', 'Loud playsalone1');
    own.tileRenderer.header.tileHeaderRenderer.thumbnailOverlays = [{ thumbnailOverlayTimeStatusRenderer: { text: { simpleText: '2:00' } } }];
    parse(browse([own]));
    await wait(3000);
    t('...its tile later has the random frame, by the length the tile tells', asked(fetched).slice(1).join() === 'id playsalone1' &&
      images.length === 1 && images[0].indexOf('videoID=playsalone1&time=60&') !== -1, `${asked(fetched).join()} ${images.join()}`);
    t('no jsdomError (no tile)', errors.length === 0, errors[0]);
    win.close();
  }
  {
    // In a playlist the video that plays has a tile under the player too.
    const { win, images, parse, known } = boot({});
    known.add('inplaylist1');
    const r = watch(win, parse, 'inplaylist1', 'Loud inplaylist1', [tile('inplaylist1', 'Loud inplaylist1')]);
    const show = controls(r);
    await wait(1000);
    t('over the player, a video with a tile in the same answer: the title in both, the tile\'s picture too', show() === 'Calm inplaylist1' && tileTitle(underPlayer(r)[0]) === 'Calm inplaylist1' &&
      underPlayer(r)[0].tileRenderer.header.tileHeaderRenderer.thumbnail.thumbnails[0].url.includes('COPY'), `${show()} ${tileTitle(underPlayer(r)[0])} ${images.join()}`);
    win.close();
  }
  {
    // The original titles alone: DeArrow is off.
    const { win, fetched, parse, uploaded } = boot({ enableDeArrow: false, dearrowUntranslatedTitles: true });
    uploaded.set('translated1', 'how i built a boat');
    uploaded.set('asuploaded1', 'Boats');
    const show = controls(watch(win, parse, 'translated1', 'Hogyan építettem csónakot'));
    await wait(1000);
    const same = watch(win, parse, 'asuploaded1', 'Boats');
    await wait(1000);
    t('over the player, the original titles alone: the title as uploaded, DeArrow not asked', show() === 'how i built a boat' && fetched.length === 2 &&
      fetched.every((u) => u.indexOf('https://www.youtube.com/oembed?') === 0), `${show()} ${fetched.join()}`);
    t('...one that is not translated is left as it came', JSON.stringify(overPlayer(same).title) === '{"runs":[{"text":"Boats"}]}', JSON.stringify(overPlayer(same).title));
    win.close();
  }
  {
    // Each rule a title goes by, for a video over the player alone and for one of the same titles and votes on a tile.
    const own = 'loud \u{1F600} day';
    for (const [rule, cfg, expected] of [
      ['Better titles', {}, 'calm boat'],
      ['Keep the fine ones', { dearrowCasualMode: true }, 'loud day'],
      ['Better titles off, the emojis kept', { dearrowCrowdTitles: false, dearrowCleanEmojis: false }, own],
      ['Better titles off, the title style', { dearrowCrowdTitles: false, dearrowTitleFormatting: 'title_case' }, 'Loud Day'],
      ['Better titles off, Original titles', { dearrowCrowdTitles: false, dearrowUntranslatedTitles: true }, 'how i built a boat']
    ]) {
      const { win, parse, known, crowd, casual, uploaded } = boot(cfg);
      ['ruleplayer1', 'ruleontile1'].forEach((id) => {
        known.add(id);
        crowd.set(id, 'calm boat');
        casual.set(id, [{ id: 'funny', count: 1, title: own }]);
        uploaded.set(id, 'how i \u{1F600} built a boat');
      });
      const r = watch(win, parse, 'ruleplayer1', own, [tile('ruleontile1', own)]);
      await wait(1000);
      const both = [inPlace(r), tileTitle(underPlayer(r)[0])];
      t(`over the player by the rules of a tile: ${rule}`, both.every((title) => title === expected), both.join(' / '));
      win.close();
    }
  }
  {
    // Its emoji marked for the fix as YouTube's are (webOS 3 and 4 only).
    const { win, parse, known, crowd } = boot({ enableLegacyEmojiFix: true, dearrowCleanEmojis: false });
    known.add('emojititle2');
    crowd.set('emojititle2', 'Calm \u{1F525} boat');
    const r = watch(win, parse, 'emojititle2', 'Loud \u{1F600} day');
    await wait(1000);
    t('over the player: an emoji in DeArrow\'s title is marked for the emoji fix', inPlace(r) === (modern ? 'Calm \u{1F525} boat' : 'Calm \u200B\u{1F525}\u200C boat'), JSON.stringify(inPlace(r)));
    win.close();
  }
  {
    // Half an answer: no title, no id, nothing at all.
    const { win, fetched, parse, known, errors } = boot({});
    known.add('beside00001');
    known.add('notitle0001');
    const odd = (change) => {
      const answer = watchPage('notitle0001', 'Loud', [tile('beside00001', 'Loud beside')]);
      change(overPlayer(answer), answer.contents.singleColumnWatchNextResults.results.results.contents[0].itemSectionRenderer);
      win.location.hash = '#/watch?v=notitle0001';
      return parse(answer);
    };
    const answers = [(meta) => { delete meta.title; }, (meta) => { meta.title = null; }, (meta) => { delete meta.videoId; }, (meta) => { meta.videoId = 7; },
      (meta, section) => { section.contents[0].videoMetadataRenderer = null; }, (meta, section) => { section.contents = []; }].map(odd);
    await wait(1000);
    t('over the player: an answer without its title or its id is left as it is', answers.slice(0, 4).map((r) => JSON.stringify(overPlayer(r).title)).join() === ',null,{"runs":[{"text":"Loud"}]},{"runs":[{"text":"Loud"}]}',
      answers.slice(0, 4).map((r) => JSON.stringify(overPlayer(r).title)).join());
    t('...its tiles have their titles, and what is no id is not asked about', answers.every((r) => tileTitle(underPlayer(r)[0]) === 'Calm beside00001') &&
      asked(fetched).join() === ['notitle0001', 'beside00001'].map(prefixOf).join(), `${answers.map((r) => tileTitle(underPlayer(r)[0])).join()} ${asked(fetched).join()}`);
    t('no jsdomError (half an answer)', errors.length === 0, errors[0]);
    win.close();
  }
  {
    // Too many videos remembered while one plays, among the oldest of them.
    const { win, parse, known, errors } = boot({});
    ['oldplayed01', 'oldopened01'].forEach((id) => { known.add(id); });
    const old = watch(win, parse, 'oldplayed01', 'Loud oldplayed01');
    const show = controls(old);
    const filler = ['oldopened01'];
    for (let i = 0; i < 998; i++) filler.push('filler' + String(i).padStart(5, '0'));
    const items = page(parse, filler);
    await waitFor(() => tileTitle(items[0]) === 'Calm oldopened01' && show() === 'Calm oldplayed01', 20000);
    t('over the player: precondition: a thousand videos known, one of them plays', tileTitle(items[0]) === 'Calm oldopened01' && show() === 'Calm oldplayed01', `${tileTitle(items[0])} ${show()}`);
    page(parse, ['onemorevid1']);
    t('...one more: YouTube\'s titles are back', show() === 'Loud oldplayed01', show());
    await wait(1000);
    t('...and the video that plays has DeArrow\'s again, though no answer names it', show() === 'Calm oldplayed01', show());
    // One let go then is opened, and its page gone back to, which YouTube draws without another answer.
    const opened = watch(win, parse, 'oldopened01', 'Loud oldopened01');
    await wait(1000);
    win.location.hash = '#/';
    const el = render(win, 'oldopened01', 'Loud oldopened01');
    win.document.dispatchEvent(new win.KeyboardEvent('keydown', { bubbles: true }));
    await wait(1000);
    t('...a video let go and opened since: its title, and back on its page its picture too', inPlace(opened) === 'Calm oldopened01' && shownTitle(el) === 'Calm oldopened01' && shownThumb(el).includes('COPY'),
      `${inPlace(opened)} ${shownTitle(el)} ${shownThumb(el).slice(0, 80)}`);
    t('no jsdomError (too many, one plays)', errors.length === 0, errors[0]);
    win.close();
  }

  t('no jsdomError in any case', allErrors.length === 0, allErrors[0]);
  // ---- Casual Mode ----
  {
    const { win, parse, known, casual, errors } = boot({ dearrowCasualMode: true });
    for (const id of ['casualfine1', 'casualold01', 'nocasual001']) known.add(id);
    casual.set('casualfine1', [{ id: 'funny', count: 1, title: 'loud casualfine1' }]);
    // A vote for the title the video had before: it does not count.
    casual.set('casualold01', [{ id: 'descriptive', count: 2, title: 'An older title' }]);
    const els = ['casualfine1', 'casualold01', 'nocasual001'].map((id) => render(win, id, 'Loud ' + id));
    parse(browse(['casualfine1', 'casualold01', 'nocasual001'].map((id) => tile(id, 'Loud ' + id))));
    await waitFor(() => shownTitle(els[1]) === 'Calm casualold01' && shownTitle(els[2]) === 'Calm nocasual001', 2000);
    await wait(200);
    t('casual: a title casual voters found fine stays YouTube\'s', shownTitle(els[0]) === 'Loud casualfine1', shownTitle(els[0]));
    t('casual: a vote for an earlier title does not count', shownTitle(els[1]) === 'Calm casualold01', shownTitle(els[1]));
    t('casual: a video with no casual votes gets the crowdsourced title', shownTitle(els[2]) === 'Calm nocasual001', shownTitle(els[2]));
    t('casual: the thumbnail is still DeArrow\'s', shownThumb(els[0]).includes('COPY'), shownThumb(els[0]).slice(0, 80));
    t('no jsdomError (casual)', errors.length === 0, errors[0]);
    win.close();
  }
  {
    const { win, parse, known, casual } = boot({ dearrowCasualMode: false });
    known.add('casualfine2');
    casual.set('casualfine2', [{ id: 'funny', count: 1, title: 'loud casualfine2' }]);
    const el = render(win, 'casualfine2', 'Loud casualfine2');
    parse(browse([tile('casualfine2', 'Loud casualfine2')]));
    await waitFor(() => shownTitle(el) === 'Calm casualfine2', 2000);
    t('casual off: the crowdsourced title, casual votes or not', shownTitle(el) === 'Calm casualfine2', shownTitle(el));
    win.close();
  }
  // ---- Show Original Titles with DeArrow off ----
  {
    // With DeArrow off none of these settings may change anything.
    const { win, parse, known, uploaded, fetched, images, toggle, errors } = boot({
      enableDeArrow: false, dearrowUntranslatedTitles: true, dearrowTitleFormatting: 'title_case',
      dearrowCleanEmojis: true, dearrowCrowdThumbnails: true, dearrowThumbnailFallback: 'start'
    });
    known.add('origonly001');
    uploaded.set('origonly001', 'how i built a boat 🚤');
    const el = render(win, 'origonly001', 'Hogyan építettem csónakot');
    const r = parse(browse([tile('origonly001', 'Hogyan építettem csónakot')]));
    await waitFor(() => shownTitle(el) === 'how i built a boat 🚤', 2000);
    await wait(300);
    const dearrowAsked = () => fetched.filter((u) => u.indexOf('ajay.app') !== -1);
    t('original titles, DeArrow off: the title exactly as uploaded (no Title Case, emoji kept)',
      shownTitle(el) === 'how i built a boat 🚤', shownTitle(el));
    t('original titles, DeArrow off: the stored response has it too',
      tileTitle(itemsOf(r)[0]) === 'how i built a boat 🚤', tileTitle(itemsOf(r)[0]));
    t('original titles, DeArrow off: YouTube\'s oEmbed asked once, DeArrow never',
      fetched.filter((u) => u.indexOf('https://www.youtube.com/oembed?') === 0).length === 1 && dearrowAsked().length === 0,
      fetched.join(' '));
    t('original titles, DeArrow off: no thumbnail loaded, YouTube\'s stays',
      images.length === 0 && shownThumb(el).includes('i.ytimg.com/vi/origonly001/hqdefault.jpg'), images.join(' ') + ' | ' + shownThumb(el));
    t('original titles, DeArrow off: no badge', lineItems(itemsOf(r)[0]).length === 1, JSON.stringify(lineItems(itemsOf(r)[0])));

    // DeArrow switched on later: the video seen without it is asked now.
    toggle('enableDeArrow', true);
    await waitFor(() => /^calm /i.test(shownTitle(el)) && shownThumb(el).includes('COPY'), 3000);
    t('original titles, DeArrow switched on later: DeArrow asked now, its title and thumbnail shown',
      /^calm /i.test(shownTitle(el)) && shownThumb(el).includes('COPY') && dearrowAsked().length > 0,
      shownTitle(el) + ' | ' + dearrowAsked().join(' '));

    // And off again, the original titles still on: they alone stay.
    toggle('enableDeArrow', false);
    await waitFor(() => shownTitle(el) === 'how i built a boat 🚤' && !shownThumb(el).includes('COPY'), 3000);
    t('original titles, DeArrow off again: the title as uploaded, YouTube\'s thumbnail, no badge',
      shownTitle(el) === 'how i built a boat 🚤' && shownThumb(el).includes('i.ytimg.com/vi/origonly001/hqdefault.jpg') &&
      lineItems(itemsOf(r)[0]).length === 1, shownTitle(el) + ' | ' + shownThumb(el));
    t('no jsdomError (original titles, DeArrow off)', errors.length === 0, errors[0]);
    win.close();
  }
  {
    const { win, parse, known, uploaded, fetched, images } = boot({ enableDeArrow: false, dearrowUntranslatedTitles: false });
    known.add('bothoff0001');
    uploaded.set('bothoff0001', 'How I built a boat');
    const el = render(win, 'bothoff0001', 'Hogyan építettem csónakot');
    parse(browse([tile('bothoff0001', 'Hogyan építettem csónakot')]));
    await wait(500);
    const asked = fetched.filter((u) => u.indexOf('/oembed?') !== -1 || u.indexOf('ajay.app') !== -1);
    t('DeArrow and original titles off: nothing asked or loaded, the title as shown',
      asked.length === 0 && images.length === 0 && shownTitle(el) === 'Hogyan építettem csónakot', asked.join(' ') + ' | ' + shownTitle(el));
    win.close();
  }
  // ---- Untranslated Titles ----
  {
    const { win, parse, known, uploaded, fetched, errors } = boot({ dearrowUntranslatedTitles: true, dearrowCrowdTitles: false });
    for (const id of ['translated1', 'sametitle01']) known.add(id);
    uploaded.set('translated1', 'How I built a boat');
    uploaded.set('sametitle01', 'Hogyan építettem hajót');
    const els = [render(win, 'translated1', 'Hogyan építettem csónakot'), render(win, 'sametitle01', 'Hogyan építettem hajót')];
    parse(browse([tile('translated1', 'Hogyan építettem csónakot'), tile('sametitle01', 'Hogyan építettem hajót')]));
    await waitFor(() => shownTitle(els[0]) === 'How I built a boat', 2000);
    t('untranslated: a translated title shows as uploaded', shownTitle(els[0]) === 'How I built a boat', shownTitle(els[0]));
    t('untranslated: a title YouTube did not translate stays', shownTitle(els[1]) === 'Hogyan építettem hajót', shownTitle(els[1]));
    const asked = fetched.filter((u) => u.indexOf('/oembed?') !== -1);
    t('untranslated: YouTube is asked once per video, on its own origin',
      asked.length === 2 && asked.every((u) => u.indexOf('https://www.youtube.com/oembed?') === 0), asked.join(' '));
    t('no jsdomError (untranslated)', errors.length === 0, errors[0]);
    win.close();
  }
  {
    const { win, parse, known, uploaded, fetched } = boot({ dearrowUntranslatedTitles: false, dearrowCrowdTitles: false });
    known.add('translated2');
    uploaded.set('translated2', 'How I built a boat');
    const el = render(win, 'translated2', 'Hogyan építettem csónakot');
    parse(browse([tile('translated2', 'Hogyan építettem csónakot')]));
    // The crowdsourced thumbnail on the tile: the lookup has run its course.
    await waitFor(() => shownThumb(el).includes('COPY'), 2000);
    t('untranslated off: precondition: the lookup finished', shownThumb(el).includes('COPY'), shownThumb(el).slice(0, 120));
    t('untranslated off: nothing asked, the title as shown',
      shownTitle(el) === 'Hogyan építettem csónakot' && !fetched.some((u) => u.indexOf('/oembed?') !== -1), shownTitle(el));
    win.close();
  }
  {
    // The first tile already shows the title as uploaded, a later one a translation.
    const { win, parse, known, uploaded, fetched } = boot({ dearrowUntranslatedTitles: true, dearrowCrowdTitles: false });
    known.add('boatvideo01');
    uploaded.set('boatvideo01', 'How I built a boat');
    const first = render(win, 'boatvideo01', 'How I built a boat');
    parse(browse([tile('boatvideo01', 'How I built a boat')]));
    await waitFor(() => shownThumb(first).includes('COPY'), 2000);
    const later = render(win, 'boatvideo01', 'Hogyan építettem csónakot');
    parse(browse([tile('boatvideo01', 'Hogyan építettem csónakot')]));
    await waitFor(() => shownTitle(later) === 'How I built a boat', 2000);
    t('untranslated: a later translated tile gets the title kept from the first',
      shownTitle(later) === 'How I built a boat' && shownTitle(first) === 'How I built a boat', shownTitle(later));
    t('untranslated: ...with YouTube asked once', fetched.filter((u) => u.indexOf('/oembed?') !== -1).length === 1);
    win.close();
  }
  {
    // The request for the title as uploaded fails (no connection): the video is
    // asked again when it is looked up again (the setting switched off and on).
    const { win, parse, known, uploaded, fetched, toggle, oembedFails } = boot({ dearrowUntranslatedTitles: true, dearrowCrowdTitles: false }, { offline: true });
    known.add('flakyvideo1');
    uploaded.set('flakyvideo1', 'How I built a boat');
    oembedFails.add('flakyvideo1');
    const el = render(win, 'flakyvideo1', 'Hogyan építettem csónakot');
    parse(browse([tile('flakyvideo1', 'Hogyan építettem csónakot')]));
    await waitFor(() => shownThumb(el).includes('COPY'), 2000);
    const asked = () => fetched.filter((u) => u.indexOf('/oembed?') !== -1).length;
    t('untranslated, failed request: precondition: asked once, the title as shown',
      asked() === 1 && shownTitle(el) === 'Hogyan építettem csónakot', `${asked()} ${shownTitle(el)}`);
    toggle('dearrowUntranslatedTitles', false);
    await wait(300);
    toggle('dearrowUntranslatedTitles', true);
    await waitFor(() => shownTitle(el) === 'How I built a boat', 3000);
    t('untranslated, failed request: looked up again, it is asked again and shown as uploaded',
      asked() === 2 && shownTitle(el) === 'How I built a boat', `${asked()} ${shownTitle(el)}`);
    win.close();
  }
  {
    // The same failure with the setting left alone: a response with the video
    // asks again RETRY_AFTER_MS (60 s) after it, not a millisecond earlier. The
    // clock stands still from before the request.
    const { win, parse, known, uploaded, fetched, oembedFails } = boot({ dearrowUntranslatedTitles: true, dearrowCrowdTitles: false }, { offline: true });
    const t0 = win.Date.now();
    win.Date.now = () => t0;
    known.add('flakyvideo2');
    uploaded.set('flakyvideo2', 'How I built a boat');
    oembedFails.add('flakyvideo2');
    const el = render(win, 'flakyvideo2', 'Hogyan építettem csónakot');
    parse(browse([tile('flakyvideo2', 'Hogyan építettem csónakot')]));
    await waitFor(() => shownThumb(el).includes('COPY'), 2000);
    const asked = () => fetched.filter((u) => u.indexOf('/oembed?') !== -1).length;
    t('untranslated, failed request, left alone: precondition: asked once', asked() === 1, String(asked()));
    win.Date.now = () => t0 + 59999;
    parse(browse([tile('flakyvideo2', 'Hogyan építettem csónakot')]));
    await wait(300);
    t('...shown again 59.999 s after the failure: not asked again yet', asked() === 1, String(asked()));
    win.Date.now = () => t0 + 60000;
    parse(browse([tile('flakyvideo2', 'Hogyan építettem csónakot')]));
    await waitFor(() => shownTitle(el) === 'How I built a boat', 3000);
    t('...shown 60 s after it: asked again and shown as uploaded',
      asked() === 2 && shownTitle(el) === 'How I built a boat', `${asked()} ${shownTitle(el)}`);
    win.close();
  }
  {
    // The same failure, then the setting switched off: past the deadline the
    // video is neither looked up again nor asked.
    const { win, parse, known, uploaded, fetched, toggle, oembedFails } = boot({ dearrowUntranslatedTitles: true, dearrowCrowdTitles: false }, { offline: true });
    const t0 = win.Date.now();
    win.Date.now = () => t0;
    known.add('flakyvideo3');
    uploaded.set('flakyvideo3', 'How I built a boat');
    oembedFails.add('flakyvideo3');
    const el = render(win, 'flakyvideo3', 'Hogyan építettem csónakot');
    parse(browse([tile('flakyvideo3', 'Hogyan építettem csónakot')]));
    await waitFor(() => shownThumb(el).includes('COPY'), 2000);
    const asked = () => fetched.filter((u) => u.indexOf('/oembed?') !== -1).length;
    toggle('dearrowUntranslatedTitles', false);
    await wait(500);
    win.Date.now = () => t0 + 61000;
    parse(browse([tile('flakyvideo3', 'Hogyan építettem csónakot')]));
    await wait(400);
    const doc = win.document;
    const qsa = doc.querySelectorAll;
    let sweeps = 0;
    doc.querySelectorAll = function () { sweeps++; return qsa.apply(this, arguments); };
    await wait(1500);
    doc.querySelectorAll = qsa;
    t('untranslated, failed request, setting off since: no repeated sweeps past the deadline, not asked',
      sweeps === 0 && asked() === 1, `${sweeps} sweeps, asked ${asked()}`);
    win.close();
  }
  {
    // No answer and no title at first, then a crowdsourced title: past the
    // deadline of the title request the video is decided, not anew with each
    // sweep, so a thumbnail that does not load is left to its own retries.
    const { win, parse, known, oembedFails } = boot({ dearrowUntranslatedTitles: true }, { offline: true });
    const t0 = win.Date.now();
    win.Date.now = () => t0;
    let pictures = 0;
    win.Image = function () { return { set src(url) { pictures++; setTimeout(() => this.onerror && this.onerror(), 0); } }; };
    const web = win.fetch;
    let refused = 0;
    win.fetch = (url) => (String(url).indexOf('/oembed?') === -1 && !refused++ ? Promise.reject(new Error('offline')) : web(url));
    known.add('flakyvideo4');
    oembedFails.add('flakyvideo4');
    const el = render(win, 'flakyvideo4', 'Hogyan építettem csónakot');
    parse(browse([tile('flakyvideo4', 'Hogyan építettem csónakot')]));
    await waitFor(() => refused > 0 && oembedFails.size === 0, 2000);
    await wait(500);
    const before = shownTitle(el);
    win.Date.now = () => t0 + 61000;
    const key = async () => { win.document.dispatchEvent(new win.KeyboardEvent('keydown', { bubbles: true })); await wait(700); };
    await key();
    await waitFor(() => pictures > 0, 2000);
    await wait(500);
    const once = pictures;
    for (let i = 0; i < 3; i++) await key();
    t('untranslated, failed request, a crowdsourced title since: decided once, its failed thumbnail not asked for with each sweep',
      before === 'Hogyan építettem csónakot' && shownTitle(el) === 'Calm flakyvideo4' && once === 1 && pictures === 1,
      `${before} ${shownTitle(el)} ${once} ${pictures}`);
    win.close();
  }
  {
    // A trusted crowdsourced title wins anyway: nothing to wait for.
    const { win, parse, known, uploaded, fetched } = boot({ dearrowUntranslatedTitles: true });
    known.add('crowdwins01');
    uploaded.set('crowdwins01', 'As uploaded');
    const el = render(win, 'crowdwins01', 'Translated');
    parse(browse([tile('crowdwins01', 'Translated')]));
    await waitFor(() => shownTitle(el) === 'Calm crowdwins01' && shownThumb(el).includes('COPY'), 2000);
    t('untranslated, a trusted crowdsourced title: precondition: shown', shownTitle(el) === 'Calm crowdwins01', shownTitle(el));
    t('untranslated, a trusted crowdsourced title: YouTube is not asked', !fetched.some((u) => u.indexOf('/oembed?') !== -1),
      fetched.filter((u) => u.indexOf('/oembed?') !== -1).join());
    win.close();
  }
  {
    // Casual Mode compares its votes with the title as uploaded: that one is still asked for.
    const { win, parse, known, casual, uploaded, fetched } = boot({ dearrowUntranslatedTitles: true, dearrowCasualMode: true });
    known.add('casualasked');
    uploaded.set('casualasked', 'As uploaded');
    casual.set('casualasked', [{ id: 'funny', count: 1, title: 'as uploaded' }]);
    const el = render(win, 'casualasked', 'Translated');
    parse(browse([tile('casualasked', 'Translated')]));
    await waitFor(() => shownTitle(el) === 'As uploaded', 2000);
    t('untranslated, Casual Mode with votes: asked, and the vote for the uploaded title counts',
      shownTitle(el) === 'As uploaded' && fetched.some((u) => u.indexOf('/oembed?') !== -1), shownTitle(el));
    win.close();
  }

  // ---- What the title formats need is built with the first title, not at every start of the app ----
  {
    // The word lists and the letter tables as they are made: a text of the words split up, or a Set or Map given all of them.
    const built = [];
    const watch = (win) => {
      const { split } = win.String.prototype;
      win.String.prototype.split = function (...args) {
        if (this.length > 1000 && this.indexOf('DEFCON') !== -1) built.push('words');
        if (this.indexOf('24FF 24EA') !== -1) built.push('letters');
        return split.apply(this, args);
      };
      for (const name of ['Set', 'Map']) {
        const Own = win[name];
        win[name] = class extends Own {
          constructor(from) {
            super(from);
            if (from && from.length > 100 && /NASA|\u24ff/.test(String(from))) built.push(name + ' of ' + from.length);
          }
        };
      }
    };
    const { win, parse, errors } = boot({ dearrowTitleFormatting: 'title_case' }, { storage: watch });
    t('formats: at the start no word list and no letter table is built', built.length === 0, built.join());
    const titles = async (first, ...own) => {
      const r = parse(browse(own.map((title, i) => tile('formatted' + (first + i), title))));
      await waitFor(() => itemsOf(r).every((item, i) => tileTitle(item) !== own[i]), 2000);
      return itemsOf(r).map(tileTitle).join(' | ');
    };
    const one = await titles(10, 'what \ud835\udc0d\ud835\udc00\ud835\udc12\ud835\udc00 saw at 5\u1d45');
    t('...the first title has them: an acronym kept, fancy letters made plain', one === 'What NASA Saw at 5a', one);
    const seen = built.slice().sort().join();
    t('...each built once', seen === 'letters,words', seen);
    const more = await titles(20, 'the osu!mania map (de_dust2 and cs_office x_files', 'fhána met the (NASA) crew, vs. \u24b7 \u24d2');
    t('...a player\'s map keeps its name, listed words stay in brackets too',
      more === 'The osu!mania Map (de_dust2 and cs_office X_files | fhána Met the (NASA) Crew, vs. B C', more);
    t('...and more titles build nothing again', built.length === 2 && errors.length === 0, built.join() + ' ' + errors.join());
    if (modern) {
      // The letters DeArrow has besides the shared table, and what Unicode leaves empty among the mathematical ones: as they stand.
      const odd = await titles(30, 'a \ud83d\udd1f b \ud835\udc55 c 1\ufe0f');
      t('...the empty places among the fancy letters stay as they are', odd === 'A B \ud835\udc55 C 1', JSON.stringify(odd));
    }
    win.close();
  }

  if (modern) {
    // ---- webOS 6 on: a pattern with \p{...} costs milliseconds the first time, so words are asked in plain letters ----
    // The patterns made, those with \p{...} on their own.
    const made = [];
    const watch = (win) => {
      win.RegExp = new Proxy(win.RegExp, {
        construct(target, args) { made.push(String(args[0])); return Reflect.construct(target, args); }
      });
    };
    const costly = () => made.filter((source) => source.indexOf('\\p{') !== -1);
    const { win, parse, errors } = boot({ dearrowTitleFormatting: 'title_case' }, { storage: watch });
    const titles = async (first, ...own) => {
      made.length = 0;
      const r = parse(browse(own.map((title, i) => tile('plainword' + (first + i), title))));
      await waitFor(() => itemsOf(r).every((item, i) => tileTitle(item) !== own[i]), 2000);
      return itemsOf(r).map(tileTitle).join(' | ');
    };
    const plain = await titles(10, 'the iPhone 15 vs GALAXY s24: which USB-C cable?', 'I\u2019ll try 3rd\u2013party mods in the u.s.a. #shorts', 'TOP 10 BEST GOALS OF THE 1990s!!!');
    t('plain letters: titles in English are formatted',
      plain === 'The iPhone 15 vs Galaxy S24: Which USB-C Cable? | I\u2019ll Try 3rd\u2013party Mods in the U.s.a. #shorts | Top 10 Best Goals of the 1990s', plain);
    t('...without one pattern with \\p{...}', made.length > 5 && costly().length === 0, `${made.length} patterns: ${costly().join('  ')}`);
    const accents = await titles(20, '\u00c1RV\u00cdZT\u0170R\u0150 t\u00fck\u00f6rf\u00far\u00f3g\u00e9p \u00e9s az iPhone \u00c9.\u00c1. 1\u00e9v \u00abj\u00f3\u00bb',
      '\ud801\udc28\ud801\udc29\ud801\udc2a \u65e5\u672c\u8a9e a\ud801\udc00\ud801\udc01b x\u01c5y \u041f\u0420\u0418\u0412\u0415\u0422 \u043c\u0438\u0440');
    t('...titles in other letters too: accents, a pair of characters for one letter, letters without case',
      accents === '\u00c1rv\u00edzt\u0171r\u0151 T\u00fck\u00f6rf\u00far\u00f3g\u00e9p \u00c9s Az iPhone \u00c9.\u00c1. 1\u00e9v \u00abJ\u00f3\u00bb | ' +
      '\ud801\udc00\ud801\udc29\ud801\udc2a \u65e5\u672c\u8a9e a\ud801\udc00\ud801\udc01b X\u01c6y \u041f\u0440\u0438\u0432\u0435\u0442 \u041c\u0438\u0440', accents);
    t('...with two of them, each for one letter', costly().join('  ') === '\\p{Lu}  \\p{L}', costly().join('  '));
    const again = await titles(30, 'the \u00e1rv\u00edz of the USB-C iPhones: 2nd part');
    t('...and nothing is made anew for the next title', again === 'The \u00c1rv\u00edz of the USB-C iPhones: 2nd Part' && made.length === 0, `${again} ${made.join('  ')}`);
    // Control, and the first and the last of the characters the emoji and the letter patterns are for.
    const signs = await titles(40, 'watch \u203c and \u231a wow', 'all \ud83d\ude31 good', '\u00a9 rights 5\u00aa');
    t('...a sign, an emoji or a small raised letter in a title: taken out or made plain, with the emoji patterns',
      signs === 'Watch and Wow | All Good | Rights 5a' && costly().some((source) => source.indexOf('Extended_Pictographic') !== -1), `${signs} ${costly().length}`);
    t('plain letters: no script errors', errors.length === 0, errors.join());
    win.close();
  }

  // ---- The hash a video is asked for by (src/sha256.js) ----
  {
    const { default: sha256 } = await import(pathToFileURL(path.join(__dirname, '../src/sha256.js')).href);
    const texts = [];
    for (let length = 0; length < 140; length++) {
      texts.push(Array.from({ length }, (_, i) => String.fromCharCode((length * 31 + i * 97) % 256)).join(''));
    }
    const wrong = texts.filter((text) => sha256(text) !== crypto.createHash('sha256').update(text, 'latin1').digest('hex'));
    t('hash: as Node makes it, for texts of 0 to 139 characters up to \\u00ff', texts.length === 140 && wrong.length === 0,
      wrong.map((text) => text.length).join());
    t('...none for a text with another character', sha256('dQw4w9WgXc\u0151') === undefined, String(sha256('dQw4w9WgXc\u0151')));

    // Forty new videos in an answer: the hashes are made while the TV waits for it.
    const { win, parse, known, errors } = boot({});
    const ids = Array.from({ length: 40 }, (_, i) => 'hashvideo' + (10 + i));
    ids.forEach((id) => { known.add(id); });
    const { concat } = win.Array.prototype;
    let joined = 0;
    win.Array.prototype.concat = function (...args) { joined++; return concat.apply(this, args); };
    const r = parse(browse(ids.map((id) => tile(id, 'Loud title'))));
    const lists = joined;
    await waitFor(() => itemsOf(r).every((item) => tileTitle(item) !== 'Loud title'), 3000);
    t('hash: forty new videos, each asked for by its own', itemsOf(r).every((item, i) => tileTitle(item) === 'Calm ' + ids[i]),
      itemsOf(r).map(tileTitle).slice(0, 3).join(' | '));
    t('...without a list made for every round of every hash', lists === 0 && errors.length === 0, `${lists} lists joined ${errors.join()}`);
    win.close();
  }

  // ---- The walk that finds the tiles in an answer (patchResponseTiles) ----
  {
    const { win, parse, known, toggle, errors, fetched } = boot({});
    ['walkedvid01', 'walkedvid02', 'walkedvid03', 'walkedvid04', 'walkedvid05'].forEach((id) => { known.add(id); });
    // A page with three hundred more things on it. How often a thing without a tile is asked for one:
    const page = (id) => Object.assign(browse([tile(id, 'Loud title')]), { others: Array.from({ length: 300 }, () => ({ link: { text: 'x' } })) });
    const asked = (id) => {
      let times = 0;
      Object.defineProperty(win.Object.prototype, 'tileRenderer', { get() { times++; return undefined; }, configurable: true });
      const r = parse(page(id));
      delete win.Object.prototype.tileRenderer;
      return { r, times };
    };
    const on = asked('walkedvid01');
    await waitFor(() => tileTitle(itemsOf(on.r)[0]) === 'Calm walkedvid01', 2000);
    t('walk: finds the tile of a page', tileTitle(itemsOf(on.r)[0]) === 'Calm walkedvid01', tileTitle(itemsOf(on.r)[0]));
    toggle('enableDeArrow', false);
    const off = asked('walkedvid01');
    toggle('enableDeArrow', true);
    await wait(50);
    t('...without asking each of the others for one', on.times === off.times, `asked ${on.times} times, ${off.times} with DeArrow off`);

    // As far as it goes: 24 steps down, 20,000 things in an answer (it, what it has, then what those have).
    const below = (steps, node) => { for (let i = 0; i < steps; i++) node = i % 2 ? [node] : { in: node }; return node; };
    const inside = (node) => { while (!node.tileRenderer) node = Array.isArray(node) ? node[node.length - 1] : node.in; return tileTitle(node); };
    const answer = parse(Object.assign(browse([]), { in: below(23, tile('walkedvid02', 'Loud title')), out: below(24, tile('walkedvid03', 'Loud title')) }));
    await waitFor(() => inside(answer.in) === 'Calm walkedvid02', 2000);
    t('walk: a tile 24 steps down is found, one 25 down is not', inside(answer.in) === 'Calm walkedvid02' && inside(answer.out) === 'Loud title',
      `${inside(answer.in)}, ${inside(answer.out)}`);
    const wide = (count, id) => parse(Object.assign(browse([]), { others: Array.from({ length: count }, () => ({})).concat(tile(id, 'Loud title')) }));
    const last = wide(19995, 'walkedvid04');
    const over = wide(19996, 'walkedvid05');
    await waitFor(() => inside(last.others) === 'Calm walkedvid04', 2000);
    t('walk: a tile in the 20,000th place is found, one behind it is not', inside(last.others) === 'Calm walkedvid04' && inside(over.others) === 'Loud title',
      `${inside(last.others)}, ${inside(over.others)}`);

    // Where no tile is drawn from: inside another video's tile, the answer's context, a menu.
    const outer = tile('walkedvid06', 'Loud title');
    outer.tileRenderer.extra = [tile('walkedvid07', 'Loud title')];
    const hidden = browse([outer]);
    hidden.responseContext.extra = tile('walkedvid08', 'Loud title');
    hidden.onLongPressCommand = { extra: tile('walkedvid09', 'Loud title') };
    parse(hidden);
    await wait(300);
    const askedFor = ['walkedvid06', 'walkedvid07', 'walkedvid08', 'walkedvid09'].filter((id) => fetched.some((url) => url.split('/').pop() === prefixOf(id)));
    t('walk: what stands in a tile, in the context or in a menu is no tile', askedFor.join() === 'walkedvid06', askedFor.join());
    t('walk: no script errors', errors.length === 0, errors.join());
    win.close();
  }

  // ---- What is kept of a tile when YouTube lets its page go ----
  {
    const { win, parse, known, toggle, errors } = boot({});
    // Each kind of tile, with what is not DeArrow's to write to: its commands and menus.
    const lockup = { lockupViewModel: { contentId: 'letgotile02', contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', rendererContext: { menu: {} },
      metadata: { lockupMetadataViewModel: { title: { content: 'Loud title' } } },
      contentImage: { thumbnailViewModel: { image: { sources: [{ url: 'https://i.ytimg.com/vi/letgotile02/hqdefault.jpg' }] } } } } };
    known.add('letgotile01').add('letgotile02');
    // Only WeakRefs of the page leave this function: nothing of it is held here.
    const refs = await (async () => {
      const page = parse(browse([tile('letgotile01', 'Loud title'), lockup]));
      const [first, second] = itemsOf(page);
      const titles = [first.tileRenderer.metadata.tileMetadataRenderer.title, second.lockupViewModel.metadata.lockupMetadataViewModel.title];
      const images = [first.tileRenderer.header.tileHeaderRenderer.thumbnail, second.lockupViewModel.contentImage.thumbnailViewModel.image];
      const rest = [page, first, first.tileRenderer, first.tileRenderer.onSelectCommand, second, second.lockupViewModel, second.lockupViewModel.rendererContext];
      await waitFor(() => titles[0].simpleText !== 'Loud title' && titles[1].content !== 'Loud title', 2000);
      return { titles: titles.map((x) => new WeakRef(x)), images: images.map((x) => new WeakRef(x)), rest: rest.map((x) => new WeakRef(x)) };
    })();
    for (let i = 0; i < 5 && refs.rest.some((x) => x.deref()); i++) {
      await wait(10);
      gc();
    }
    const [a, b] = refs.titles.map((x) => x.deref());
    t('kept of a tile: control: the titles DeArrow writes to, and the pictures', !!a && !!b && a.simpleText === 'Calm letgotile01' && b.content === 'Calm letgotile02' &&
      refs.images.every((x) => x.deref()), JSON.stringify([a, b]));
    const left = refs.rest.map((x, i) => (x.deref() ? ['page', 'tile', 'tileRenderer', 'its command', 'lockup', 'lockupViewModel', 'its menu'][i] : '')).filter(Boolean);
    t('...nothing else, once YouTube let the page go', left.length === 0, left.join(', '));

    // One and the same tile in two places of an answer: YouTube's title is read from it before DeArrow's is there, not after.
    known.add('letgotile03');
    let one = null;
    const twice = win.JSON.parse(win.JSON.stringify(browse([tile('letgotile03', 'Loud title'), { again: true }])),
      (key, value) => (value && value.tileRenderer ? (one = value) : value && value.again ? one : value));
    await waitFor(() => tileTitle(one) !== 'Loud title', 2000);
    t('kept of a tile in two places: one tile, with DeArrow\'s title', itemsOf(twice)[0] === itemsOf(twice)[1] && tileTitle(one) === 'Calm letgotile03', tileTitle(one));
    toggle('enableDeArrow', false);
    await wait(50);
    t('...and with YouTube\'s again when DeArrow is switched off', tileTitle(one) === 'Loud title', tileTitle(one));

    // What YouTube has in it is read again the next time: a better picture of its own came while DeArrow was off.
    const picture = one.tileRenderer.header.tileHeaderRenderer.thumbnail;
    const better = [{ url: 'https://i.ytimg.com/vi/letgotile03/sddefault.jpg' }];
    picture.thumbnails = better;
    render(win, 'letgotile03', 'Loud title');
    toggle('enableDeArrow', true);
    await waitFor(() => picture.thumbnails[0].url.includes('COPY') && tileTitle(one) === 'Calm letgotile03', 3000);
    t('kept of a tile: control: DeArrow on again, its picture is in the answer', picture.thumbnails !== better && picture.thumbnails[0].url.includes('COPY'), picture.thumbnails[0].url.slice(0, 80));
    toggle('enableDeArrow', false);
    await wait(50);
    t('...and off again, YouTube\'s newer picture is', picture.thumbnails === better && errors.length === 0, picture.thumbnails[0].url.slice(0, 80) + errors.join());
    win.close();
  }

  // ---- A tile's picture is read once for each one it shows (30,000 characters and more on webOS 3) ----
  {
    const { win, parse, known, toggle, errors } = boot({});
    const YOUTUBES = (id) => `url("https://i.ytimg.com/vi/${id}/hqdefault.jpg")`;
    const styleOf = (el) => el.querySelector('ytlr-thumbnail-details').style;
    const drawn = (el, id) => shownThumb(el).includes('COPY') && shownThumb(el).includes(id) && shownTitle(el) === 'Calm ' + id;
    /** An answer with the video, and its tile drawn, unless there is one for it. */
    const show = (id, el) => {
      known.add(id);
      parse(browse([tile(id, 'Loud title')]));
      return el || render(win, id, 'Loud title');
    };
    let css = win.document.createElement('p').style;
    while (!Object.getOwnPropertyDescriptor(css, 'backgroundImage')) css = Object.getPrototypeOf(css);
    const own = Object.getOwnPropertyDescriptor(css, 'backgroundImage');
    const reads = [];
    Object.defineProperty(css, 'backgroundImage', { ...own, get() { reads.push(this); return own.get.call(this); } });
    /** A key, and the sweep after it: how often it read the picture of each of the tiles. */
    const keySweep = async (...els) => {
      reads.length = 0;
      win.document.dispatchEvent(new win.Event('keydown'));
      await wait(400);
      return els.map((el) => reads.filter((style) => style === styleOf(el)).length).join();
    };

    const first = show('lookedat001');
    const second = show('lookedat002');
    show('lookedat003', first);
    await waitFor(() => drawn(first, 'lookedat001') && drawn(second, 'lookedat002'), 3000);
    await wait(1000);
    let read = await keySweep(first, second);
    first.querySelector('yt-formatted-string').textContent = 'Loud title';
    read = [read, await keySweep(first, second)].join(' ');
    t('pictures: new ones are read, once: the sweep after that reads none, and does its work', read === '2,2 0,0' && drawn(first, 'lookedat001'), `${read} ${shownTitle(first)}`);

    // YouTube draws another video in the first tile.
    styleOf(first).backgroundImage = YOUTUBES('lookedat003');
    first.querySelector('yt-formatted-string').textContent = 'Loud title';
    read = [await keySweep(first, second), drawn(first, 'lookedat003'), await keySweep(first, second), await keySweep(first, second)].join(' ');
    t('...a new one in a tile is read, that one alone, and the tile is the new video\'s', read === '2,0 true 2,0 0,0', `${read} ${shownTitle(first)}`);

    // Max Thumbnail Quality lays YouTube's better picture over DeArrow's.
    styleOf(first).backgroundImage = 'url("https://i.ytimg.com/vi/lookedat003/sddefault.jpg"), ' + styleOf(first).backgroundImage;
    await keySweep();
    t('...one laid over DeArrow\'s goes', drawn(first, 'lookedat003') && !shownThumb(first).includes('sddefault.jpg"'), shownThumb(first).slice(0, 120));

    // Switched off, every copy is dropped; a page YouTube kept comes back with one of them on a tile.
    const dropped = styleOf(second).backgroundImage;
    toggle('enableDeArrow', false);
    await wait(50);
    t('pictures: precondition: DeArrow off, YouTube\'s is back', styleOf(second).backgroundImage === YOUTUBES('lookedat002') && shownTitle(second) === 'Loud title', shownThumb(second).slice(0, 120));
    styleOf(second).backgroundImage = dropped;
    toggle('enableDeArrow', true);
    await waitFor(() => drawn(first, 'lookedat003'), 3000);
    await wait(1000);
    t('...a copy dropped since is a video\'s only where it names it, as a data URL does',
      drawn(first, 'lookedat003') && shownTitle(second) === (modern ? 'Loud title' : 'Calm lookedat002') && errors.length === 0, `${shownTitle(first)} ${shownTitle(second)} ${errors.join()}`);
    win.close();
  }
});
