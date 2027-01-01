/**
 * DeArrow's settings and memory (src/dearrow/index.js) against the built
 * bundle: the logo switch alone redraws the badges without deciding anything
 * again; the thumbnail copies at their budget are dropped (YouTube's own back on
 * screen, then the videos decided anew from the answers kept), and of too many
 * videos the oldest; titles with emoji on webOS 3 and 4; a player response is not
 * looked at; and a key press brings a tile drawn since the answer in line.
 *
 * dearrow-test checks the lookups, titles, thumbnails and DeArrow switched
 * off; this test the rest of the feature's life. The branding server and the
 * images are faked.
 *
 * Usage: node bench/dearrow-cases-test.cjs <bundle> [legacy|modern]
 */
const crypto = require('crypto');
const { createReporter, flavorFromArgs, readBundle, bootPage, wait, stepTime, setting } = require('./harness.cjs');

// `modern`: the bundle, in a Chrome 87 environment
// with a webOS 23 user agent, instead of a Chrome 38 one.
const { modern } = flavorFromArgs();
const bundle = readBundle();
const BADGE = '◉';
const pad = 'z'.repeat(600);
const prefixOf = (id) => crypto.createHash('sha256').update(id).digest('hex').slice(0, 4);
function waitFor(fn, ms) {
  const end = Date.now() + ms;
  const poll = () => (fn() || Date.now() >= end ? Promise.resolve(fn()) : wait(10).then(poll));
  return poll();
}

const { t, run } = createReporter();
stepTime();
// Every boot's jsdomErrors (a script error on the page), checked at the end.
const allErrors = [];

/** Every video has a crowdsourced title ("Calm <id>") and thumbnail (frame at 12.5 s). */
function boot(cfg, { copySize = 1000 } = {}) {
  const errors = [];
  const fetched = [];
  const images = [];
  // The page in its environment (the user agent, the Chrome 38 or 87 one,
  // Element#remove); the stubs below go in before the bundle runs.
  const page = bootPage({
    code: bundle,
    launchParams: '{}',
    consoleErrors: false,
    onError: (text) => { errors.push(text); allErrors.push(text); },
    evaluate: false
  });
  const win = page.win;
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
    const prefix = url.split('/').pop();
    const answer = {};
    known.forEach((id) => {
      if (prefixOf(id) === prefix) {
        answer[id] = { titles: [{ title: crowd.get(id) || 'Calm ' + id, original: false, votes: 1 }], thumbnails: [{ timestamp: 12.5, original: false, votes: 1 }] };
        if (casual.has(id)) answer[id].casualVotes = casual.get(id);
      }
    });
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(answer) });
  };
  // A real element, as the emoji fix puts it on the page.
  win.Image = function () {
    const img = win.document.createElement('img');
    return Object.defineProperties(img, {
      src: {
        set(url) {
          images.push(url);
          img._src = url;
          setTimeout(() => img.onload && img.onload(), 0);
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
  // Each copy weighs copySize: blob bytes (webOS 22), data URL characters
  // (legacy; jsdom's style parser drops a url() of about a thousand characters,
  // so only the budget case, which looks at titles, pads them that far).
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
  return { win, errors, fetched, images, parse, toggle, known, casual, crowd, uploaded, oembedFails, frame };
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
    // Title Case, emoji removal and a fallback frame all set up to change
    // something: with DeArrow off none of them may.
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
    // The request for the title as uploaded fails (no connection): the video
    // is asked again when it is looked up again (the setting switched off and
    // on), not left at the translation for good.
    const { win, parse, known, uploaded, fetched, toggle, oembedFails } = boot({ dearrowUntranslatedTitles: true, dearrowCrowdTitles: false });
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
    // The same failure with the setting left alone: the video was decided
    // (not stale), so it was never asked again. A response that shows it
    // RETRY_AFTER_MS (60 s) after the failure asks again; one a millisecond
    // before that does not. The clock stands still from before the request.
    const { win, parse, known, uploaded, fetched, oembedFails } = boot({ dearrowUntranslatedTitles: true, dearrowCrowdTitles: false });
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
    // video is not looked up again and again (each lookup brought another
    // sweep of the tiles), nor asked.
    const { win, parse, known, uploaded, fetched, toggle, oembedFails } = boot({ dearrowUntranslatedTitles: true, dearrowCrowdTitles: false });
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
});
