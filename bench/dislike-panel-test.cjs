/**
 * Return YouTube Dislike (src/return-dislike.js) in the description panel, end
 * to end in the bundle: what the factoid shows for each count, both panel
 * layouts, the cache, a failing server, video changes, YouTube re-rendering or
 * replacing the panel, the rows pushed down below a taller header, and the
 * remote's Up/Down/Enter inside the panel.
 *
 *   node bench/dislike-panel-test.cjs <bundle> [legacy|modern]
 *
 * The RYD API is faked per video id. jsdom has no IntersectionObserver: the
 * modern run (Chrome 87) gets a stand-in the test drives, the legacy one
 * (Chrome 38, which has none) injects without it.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait, stepTime, setting } = require('./harness.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();
const code = readBundle();

const API = 'https://returnyoutubedislikeapi.com/votes?videoId=';
const DASH = '—';

const { t, run } = createReporter();
stepTime();

/**
 * The bundle on a watch page. `answer(id, n)` says what the API does with the n-th request (from 1) for
 * video `id`: a number of dislikes, { status }, { body }, or { later: a promise of the response }.
 * Options: hl (YouTube's UI language), noCompact (no compact notation and no Intl.Locale, as on webOS
 * 3-5), fastRetry (the retries run 10 times faster), visible (what the stand-in IntersectionObserver
 * first reports, modern only).
 */
async function boot(answer, opts = {}) {
  const rydErrors = [];
  const { win, errors, evaluate } = bootPage({
    code,
    bodyClass: 'WEB_PAGE_TYPE_WATCH',
    inner: '<div id="ytlr-player__player-container"><video></video></div>',
    url: 'https://www.youtube.com/tv#' + (opts.hash || '/watch?v=' + (opts.video || 'vidAAAAAAAA')),
    ignoreNavigation: true,
    console: { log: (...a) => { const s = a.map(String).join(' '); if (/^\[RYD:[^\]]*\] \[ERROR\]/.test(s)) rydErrors.push(s); } },
    config: Object.assign({
      enableReturnYouTubeDislike: true, enableAdBlock: false, enableSponsorBlock: false,
      enableDeArrow: false, thumbnailQuality: 'off', enableAutoLogin: false,
      checkForUpdates: false, showWhatsNew: false, enableLegacyEmojiFix: false
    }, opts.config),
    evaluate: false
  });
  const scrolled = [];
  win.Element.prototype.scrollIntoView = function () { scrolled.push(this); };
  // How often the document is asked for the description.
  let looks = 0;
  const ask = win.document.querySelector;
  win.document.querySelector = function (selector) {
    if (selector === 'ytlr-structured-description-content-renderer') looks++;
    return ask.call(this, selector);
  };
  if (opts.hl) win.ytcfg = { get: (k) => (k === 'HL' ? opts.hl : undefined) };
  // Number formats made for the count.
  let formats = 0;
  if (opts.noCompact) {
    win.Intl.Locale = undefined;
    const NF = win.Intl.NumberFormat;
    win.Intl.NumberFormat = function (lang, o) {
      if (o && o.notation) formats++;
      const nf = new NF(lang, Object.assign({}, o, { notation: undefined }));
      return { format: (n) => nf.format(n), resolvedOptions: () => ({ locale: lang }) };
    };
  }
  let skew = 0;
  const realNow = win.Date.now;
  win.Date.now = () => realNow.call(win.Date) + skew;
  if (opts.fastRetry) {
    const st = win.setTimeout;
    win.setTimeout = function (fn, ms, ...rest) {
      return st.call(win, fn, ms >= 1200 && ms <= 4800 && ms % 1200 === 0 ? ms / 10 : ms, ...rest);
    };
  }
  // Chrome 87 has IntersectionObserver; this one reports what the test says.
  const ios = [];
  if (modern) {
    win.IntersectionObserver = class {
      constructor(cb) { this.cb = cb; this.targets = []; ios.push(this); }
      observe(el) {
        this.targets.push(el);
        setTimeout(() => { if (this.targets.length) this.cb([{ target: el, isIntersecting: opts.visible !== false }]); }, 0);
      }
      disconnect() { this.targets = []; }
      report(isIntersecting) { this.cb([{ target: this.targets[0], isIntersecting }]); }
    };
  }
  const requests = [];
  const asked = {};
  win.fetch = (resource) => {
    const url = String(resource && resource.url || resource);
    if (url.indexOf(API) !== 0) return new Promise(() => { });
    const id = decodeURIComponent(url.slice(API.length));
    requests.push(id);
    asked[id] = (asked[id] || 0) + 1;
    const a = answer(id, asked[id]);
    if (a && a.later) return a.later;
    const status = typeof a === 'object' && a.status ? a.status : 200;
    const body = typeof a === 'object' ? (a.body || {}) : { id, dislikes: a };
    return Promise.resolve({ ok: status === 200, status, json: () => Promise.resolve(body) });
  };
  evaluate();
  await wait(650); // handleHashChange runs 500 ms after load
  return {
    win, errors, rydErrors, requests, asked, scrolled, ios,
    setSkew: (ms) => { skew = ms; },
    looks: () => looks,
    formats: () => formats,
    ryd: () => win.returnYouTubeDislike
  };
}

async function go(win, hash) {
  win.location.hash = hash;
  await wait(30);
}

/**
 * A description panel as YouTube builds it: the header row with the stats
 * factoids, then rows of menu items, in a virtual list whose rows carry the
 * height YouTube measured.
 */
function openPanel(win, opts = {}) {
  const d = win.document;
  const el = (tag, cls, attrs) => {
    const e = d.createElement(tag);
    if (cls) e.className = cls;
    for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
    return e;
  };
  const compact = opts.layout === 'compact';
  const C = compact
    ? { container: 'rznqCe', factoid: 'nOJlw', value: 'axf6h', label: 'Ph2lNb' }
    : {
      container: 'ytLrVideoDescriptionHeaderRendererFactoidContainer', factoid: 'ytLrVideoDescriptionHeaderRendererFactoid',
      value: 'ytLrVideoDescriptionHeaderRendererValue', label: 'ytLrVideoDescriptionHeaderRendererLabel'
    };
  const panel = el('ytlr-structured-description-content-renderer');
  const list = el('yt-virtual-list', null, opts.listId ? { id: opts.listId } : {});
  const box = el('div');
  const header = el('div');
  header.style.height = opts.rowHeight === undefined ? '100px' : opts.rowHeight;
  const headerInner = el('div');
  const container = el('div', C.container);
  const factoid = (key, value, label, likeLabel) => {
    const f = el('div', C.factoid, Object.assign(key ? { idomkey: key } : {}, likeLabel ? { 'aria-label': likeLabel } : {}));
    const v = el('span', C.value); v.textContent = value;
    const l = el('span', C.label); l.textContent = label;
    f.appendChild(v); f.appendChild(l);
    return f;
  };
  if (opts.likes !== false) {
    container.appendChild(opts.likesByLabel
      ? factoid(null, '52K', 'Likes', '52K likes')
      : factoid('factoid-0', '52K', 'Likes', '52K Likes'));
  }
  container.appendChild(factoid('factoid-1', '1.2M', 'Views'));
  container.appendChild(factoid('factoid-2', '2024', 'Mar 3'));
  headerInner.appendChild(container);
  header.appendChild(headerInner);
  box.appendChild(header);
  // The header's real height once our factoid is in: taller than YouTube measured.
  headerInner.getBoundingClientRect = () => ({ top: 0, left: 0, width: 800, height: opts.realHeight || 160 });

  const items = [];
  const wrappers = [
    ['ytlr-video-owner-renderer', 'ytLrVideoOwnerRenderer'],
    ['ytlr-expandable-video-description-body-renderer', 'ytLrExpandableVideoDescriptionBodyRenderer'],
    ['ytlr-comments-entry-point-renderer', 'ytLrCommentsEntryPointRenderer']
  ];
  for (const [tag, cls] of wrappers) {
    const row = el('div');
    row.style.height = '80px';
    const w = el(tag, cls + ' other');
    const item = el('div', 'item', { role: 'menuitem', tabindex: '0' });
    item.appendChild(el('span', 'inner', { tabindex: '0' }));
    w.appendChild(item); row.appendChild(w); box.appendChild(row);
    items.push(item);
  }
  // Chapters: a dynamic list; its outer menuitem is not an item of its own.
  const row = el('div');
  row.style.height = '80px';
  const dyn = el('yt-dynamic-virtual-list');
  const outer = el('div', 'outer', { role: 'menuitem' });
  for (let i = 0; i < 2; i++) {
    const ch = el('ytlr-chapter-renderer', 'ytLrChapterRenderer');
    const item = el('div', 'item', { role: 'menuitem', tabindex: '0' });
    ch.appendChild(item); outer.appendChild(ch);
    items.push(item);
  }
  dyn.appendChild(outer); row.appendChild(dyn); box.appendChild(row);
  if (opts.markFocused !== undefined) items[opts.markFocused].classList.add('zylon-focus');
  list.appendChild(box);
  panel.appendChild(list);
  d.querySelector('ytlr-app').appendChild(panel);
  return { panel, container, header, box, list, items, dyn, outer, C };
}

const factoidEl = (win) => win.document.getElementById('ryd-dislike-factoid');
// The stats laid out for a count: the class, and what the bundle's sheet makes of it.
const laidOut = (win, p) => {
  const css = win.getComputedStyle(p.container);
  return p.container.classList.contains('ryd-ready') && css.display === 'flex' && css.justifyContent === 'center' && css.flexWrap === 'wrap';
};
const shown = (win, cls) => {
  const f = factoidEl(win);
  const v = f && f.querySelector('.' + (cls || 'ytLrVideoDescriptionHeaderRendererValue'));
  return v ? v.textContent : null;
};
const shiftCss = (win) => (win.document.getElementById('ryd-shift-style') || {}).textContent;
// Whether the shift's rule picks every row but the header, and nothing else in the page.
const movesTheRest = (win, p) => {
  const css = shiftCss(win) || 'none {';
  const moved = [...win.document.querySelectorAll(css.slice(0, css.indexOf('{')))];
  const rest = [...p.box.children].filter((r) => r !== p.header);
  return rest.length === 4 && moved.length === 4 && rest.every((r) => moved.indexOf(r) !== -1);
};
// The rule is there, and picks nothing in the page.
const movesNothing = (win) => {
  const css = shiftCss(win);
  return css.indexOf('{') > 0 && !win.document.querySelectorAll(css.slice(0, css.indexOf('{'))).length;
};

function key(win, target, name, code) {
  // false: the press was taken
  return !trustedKey(win, code, target, 'keydown', { key: name }).defaultPrevented;
}

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;
  const counts = { vidAAAAAAAA: 4321 };

  // ---- Standard layout: the factoid sits after Likes, with the right text ----
  {
    const b = await boot((id) => counts[id] || 0);
    const { win } = b;
    const p = openPanel(win);
    await wait(700); // the panel poll runs every 500 ms
    const fe = factoidEl(win);
    t(n('factoid goes right after the Likes factoid'),
      fe && fe.previousElementSibling && fe.previousElementSibling.getAttribute('idomkey') === 'factoid-0',
      fe && fe.previousElementSibling && fe.previousElementSibling.outerHTML);
    t(n('factoid shows the count and the Dislikes label'),
      shown(win) === '4.3K' && fe.querySelector('.ytLrVideoDescriptionHeaderRendererLabel').textContent === 'Dislikes'
      && fe.getAttribute('aria-label') === '4.3K Dislikes' && fe.getAttribute('idomkey') === 'factoid-ryd',
      fe && fe.outerHTML);
    t(n('stats row gets the ryd-ready layout'), laidOut(win, p), p.container.className + ' ' + win.getComputedStyle(p.container).display);
    t(n('the one request asks for this video'), b.requests.join() === 'vidAAAAAAAA', b.requests.join());

    // The header grew from 100 px to 160 px: every other row moves down 60 px.
    t(n('rows below a taller header are pushed down by the difference'),
      /margin-top: 60px/.test(shiftCss(win)) && p.list.hasAttribute('data-ryd-shift')
      && p.header.hasAttribute('data-ryd-header')
      && [...p.box.children].filter((r) => r.hasAttribute('data-ryd-header')).length === 1
      && movesTheRest(win, p),
      shiftCss(win));
    t(n('the rule for them goes by an id on the list: webOS 3 and 4 style the whole page anew for one without'),
      p.list.id === 'ryd-shift-list' && shiftCss(win).indexOf('yt-virtual-list#ryd-shift-list[') === 0, shiftCss(win));

    // YouTube re-renders the stats row, dropping our factoid: it comes back.
    p.container.removeChild(factoidEl(win));
    await wait(350); // 200 ms debounce after the mutation
    t(n('factoid comes back after YouTube re-renders the row'),
      win.document.querySelectorAll('#ryd-dislike-factoid').length === 1 && shown(win) === '4.3K', String(shown(win)));

    // ---- Remote navigation inside the panel ----
    const it = p.items;
    it[1].querySelector('.inner').focus(); // focus lands on a child of the second item
    await wait(10);
    const owner = it[0].parentNode, body = it[1].parentNode;
    t(n('focused item and its wrapper get the focus classes'),
      it[1].classList.contains('zylon-focus') && it[1].classList.contains('bNqvrc')
      && body.classList.contains('ytLrExpandableVideoDescriptionBodyRenderer--focused')
      && body.classList.contains('zylon-ve'), body.className);

    it[1].focus();
    await wait(10);
    t(n('Down is taken and moves focus to the next item'),
      key(win, it[1], 'ArrowDown', 40) === false && win.document.activeElement === it[2]
      && it[2].classList.contains('zylon-focus') && !it[1].classList.contains('zylon-focus')
      && !body.classList.contains('ytLrExpandableVideoDescriptionBodyRenderer--focused'),
      win.document.activeElement && win.document.activeElement.className);
    t(n('the new item is scrolled into view'), b.scrolled[b.scrolled.length - 1] === it[2]);

    key(win, it[2], 'ArrowDown', 40);
    t(n('nested menu items: the outer chapter list is skipped'),
      win.document.activeElement === it[3] && !p.outer.classList.contains('zylon-focus'),
      win.document.activeElement && win.document.activeElement.className);
    t(n('a chapter item marks the dynamic list focused'), p.dyn.classList.contains('zylon-focus'));

    key(win, it[3], 'ArrowDown', 40);
    key(win, it[4], 'ArrowDown', 40);
    t(n('Down on the last item wraps to the first'), win.document.activeElement === it[0]
      && owner.classList.contains('ytLrVideoOwnerRenderer--focused'));
    key(win, it[0], 'ArrowUp', 38);
    t(n('Up on the first item wraps to the last'), win.document.activeElement === it[4]);
    const other = key(win, it[4], 'ArrowLeft', 37);
    t(n('Left is left to YouTube'), other === true && win.document.activeElement === it[4]);

    // Enter on an item: the item gets Enter itself (YouTube acts on it there).
    const got = [];
    it[4].addEventListener('keydown', (e) => got.push('down:' + e.keyCode + ':' + e.key));
    it[4].addEventListener('keyup', (e) => got.push('up:' + e.keyCode));
    const enter = key(win, it[4], 'Enter', 13);
    t(n('Enter on an item is taken and replayed on the item as keydown and keyup'),
      enter === false && got.join() === 'down:13:Enter,up:13', got.join());
    await wait(150);
    t(n('after Enter the highlight is cleared'),
      !it[4].classList.contains('zylon-focus') && !p.dyn.classList.contains('zylon-focus'));

    // Enter with focus on a focusable child goes to YouTube untouched.
    it[1].querySelector('.inner').focus();
    await wait(10);
    t(n('Enter on a child of an item is not taken'), key(win, it[1].querySelector('.inner'), 'Enter', 13) === true);

    // Focus leaves the panel: highlights go after the focus settles.
    const outside = win.document.createElement('div');
    outside.setAttribute('tabindex', '0');
    win.document.querySelector('ytlr-app').appendChild(outside);
    it[2].focus();
    await wait(10);
    outside.focus();
    await wait(80);
    t(n('focus leaving the panel clears the highlight'),
      !it[2].classList.contains('zylon-focus') && b.ryd().isPanelFocused === false);
    t(n('keys outside the panel are left alone'), key(win, outside, 'ArrowDown', 40) === true);

    // ---- The panel closed and opened again: a new element ----
    p.panel.parentNode.removeChild(p.panel);
    const p2 = openPanel(win);
    p2.items[0].focus();
    await wait(30);
    t(n('a reopened panel is found again and gets its own factoid'),
      b.ryd().panelElement === p2.panel && p2.container.contains(factoidEl(win)) && shown(win) === '4.3K',
      String(shown(win)));
    t(n('the shift and its id go over to the new list'),
      movesTheRest(win, p2) && p2.list.id === 'ryd-shift-list' && !p.list.hasAttribute('id') && !p.list.hasAttribute('data-ryd-shift'),
      p.list.id + ' ' + p2.list.id);
    t(n('no RYD errors, no console errors'), !b.errors.length && !b.rydErrors.length,
      b.errors.concat(b.rydErrors).join(' | '));

    // The description shortcut (ui.js) asks for a re-check of an open panel.
    b.ryd().observeBodyForPanel();
    await wait(10);
    t(n('a re-check of the open panel keeps one factoid'),
      win.document.querySelectorAll('#ryd-dislike-factoid').length === 1 && shown(win) === '4.3K');

    // ---- Leaving the watch page ----
    await go(win, '#/browse');
    t(n('leaving the watch page removes the factoid, its layout and the shift'),
      !factoidEl(win) && !p2.container.classList.contains('ryd-ready') && win.getComputedStyle(p2.container).display !== 'flex'
      && movesNothing(win) && !p2.list.hasAttribute('data-ryd-shift') && !p2.list.hasAttribute('id') && b.ryd() === null,
      String(shiftCss(win)));
    t(n('after leaving, the panel\'s keys are left alone'), key(win, p2.items[0], 'ArrowDown', 40) === true);
    await go(win, '#/watch?v=vidAAAAAAAA');
    t(n('back on a watch page: the factoid is back'), shown(win) === '4.3K', String(shown(win)));
    await go(win, '#');
    t(n('an empty hash counts as leaving'), b.ryd() === null && !factoidEl(win));
  }

  // ---- What the factoid says for each count (English) ----
  {
    // As YouTube writes the likes: cut, not rounded, one decimal only below 10.
    const table = [[0, '0'], [999, '999'], [1000, '1K'], [1099, '1K'], [2300, '2.3K'], [4360, '4.3K'], [9999, '9.9K'], [12860, '12K'],
      [999999, '999K'], [1000000, '1M'], [1960000, '1.9M'], [49781834, '49M'], [999999999, '999M'], [1290000000, '1.2B'], [12900000000, '12B']];
    const byId = {};
    table.forEach(([c], i) => { byId['fmt' + String(i).padStart(8, '0')] = c; });
    const b = await boot((id) => (id in byId ? byId[id] : 7), { video: 'fmt00000000' });
    const { win } = b;
    openPanel(win);
    await wait(700);
    const got = [];
    for (let i = 0; i < table.length; i++) {
      if (i) await go(win, '#/watch?v=fmt' + String(i).padStart(8, '0'));
      await wait(20);
      got.push(shown(win));
    }
    const want = table.map((r) => r[1]);
    t(n('counts are cut to one decimal below 10 and none above, with a capital K, M or B'), got.join() === want.join(),
      got.join() + ' / want ' + want.join());
    t(n('a new video gets a new request and one factoid'),
      b.requests.length === table.length && win.document.querySelectorAll('#ryd-dislike-factoid').length === 1,
      b.requests.join());
  }

  // ---- The cache ----
  {
    const b = await boot((id, k) => (id === 'vidAAAAAAAA' ? 100 * k : 5));
    const { win } = b;
    openPanel(win);
    await wait(700);
    await go(win, '#/watch?v=vidBBBBBBBB');
    await wait(20);
    await go(win, '#/watch?v=vidAAAAAAAA');
    t(n('back to a video seen a moment ago: no new request, its count at once'),
      b.asked.vidAAAAAAAA === 1 && shown(win) === '100', b.asked.vidAAAAAAAA + ' / ' + shown(win));
    b.setSkew(301000); // five minutes later
    await go(win, '#/watch?v=vidBBBBBBBB');
    await go(win, '#/watch?v=vidAAAAAAAA');
    await wait(20);
    t(n('after five minutes the count is asked for again'),
      b.asked.vidAAAAAAAA === 2 && shown(win) === '200', b.asked.vidAAAAAAAA + ' / ' + shown(win));

    // Fifty videos are kept: the 51st pushes out the oldest.
    for (let i = 0; i < 50; i++) await go(win, '#/watch?v=many' + String(i).padStart(7, '0'));
    await go(win, '#/watch?v=many0000049');
    const before = b.asked.vidBBBBBBBB;
    await go(win, '#/watch?v=vidBBBBBBBB');
    await wait(20);
    t(n('the cache keeps fifty videos: older ones are asked for again'),
      b.asked.vidBBBBBBBB === before + 1, `B ${before} -> ${b.asked.vidBBBBBBBB}`);
    // B pushed out the oldest of the fifty: the second oldest is still kept, the oldest is asked for again.
    await go(win, '#/watch?v=many0000001');
    await wait(20);
    await go(win, '#/watch?v=many0000000');
    await wait(20);
    t(n('...exactly fifty: the second oldest kept, the oldest gone'),
      b.asked.many0000001 === 1 && b.asked.many0000000 === 2, `many1 ${b.asked.many0000001}, many0 ${b.asked.many0000000}`);
  }

  // ---- Answers that are not a count ----
  {
    const odd = { vidNOFIELDS: { likes: 3 }, vidNULLNULL: { dislikes: null }, vidTEXTTEXT: { dislikes: '12' }, vidMINUSONE: { dislikes: -1 } };
    const b = await boot((id, k) => (id === 'vidAAAAAAAA' ? (k === 1 ? { status: 503 } : 77)
      : id === 'vidLATENUMB' ? (k === 1 ? { body: {} } : 0) : odd[id] ? { body: odd[id] } : { status: 500 }), { fastRetry: true, hash: '/browse' });
    const { win } = b;
    openPanel(win);
    await go(win, '#/watch?v=vidAAAAAAAA');
    t(n('server error: the dash, not 0'), shown(win) === DASH && b.asked.vidAAAAAAAA === 1, String(shown(win)));
    await wait(300); // the retry after 1.2 s, here 120 ms
    t(n('server error: retried, then the count'), shown(win) === '77' && b.asked.vidAAAAAAAA === 2,
      shown(win) + ' after ' + b.asked.vidAAAAAAAA);

    // An answer with no number in it says nothing: not that there are none.
    const read = [];
    for (const id of Object.keys(odd)) {
      await go(win, '#/watch?v=' + id);
      await wait(20);
      read.push(shown(win));
    }
    t(n('no count in the answer (none, null, text, below 0): the dash, not 0'), read.join() === [DASH, DASH, DASH, DASH].join(), read.join());
    await go(win, '#/watch?v=vidLATENUMB');
    await wait(20);
    const first = shown(win);
    await wait(300);
    t(n('...asked again as after an error, and a real 0 is one'), first === DASH && shown(win) === '0' && b.asked.vidLATENUMB === 2,
      first + ' then ' + shown(win) + ' after ' + b.asked.vidLATENUMB);

    await go(win, '#/watch?v=vidFAILFAIL');
    // Retries after 120, 240 and 360 ms; a fourth would come 480 ms later.
    await wait(1600);
    t(n('a server that keeps failing is asked four times in all, then left'),
      b.asked.vidFAILFAIL === 4 && shown(win) === DASH, b.asked.vidFAILFAIL + ' / ' + shown(win));
    // The 503, the five answers without a count, the four 500s.
    t(n('each failure is logged'), b.rydErrors.length === 10, b.rydErrors.length + ' errors');
  }

  // ---- Video change while a request runs ----
  {
    let late;
    const b = await boot((id, k) => {
      if (id === 'vidAAAAAAAA' && k === 1) {
        return { later: new Promise((r) => { late = () => r({ ok: true, status: 200, json: () => Promise.resolve({ dislikes: 111 }) }); }) };
      }
      return id === 'vidBBBBBBBB' ? 222 : { status: 500 };
    });
    const { win } = b;
    openPanel(win);
    await wait(700);
    await go(win, '#/watch?v=vidBBBBBBBB');
    await wait(20);
    late();
    await wait(30);
    t(n('a late answer for the previous video does not replace the new count'),
      shown(win) === '222' && b.ryd().videoID === 'vidBBBBBBBB', String(shown(win)));
    await go(win, '#/watch?v=vidAAAAAAAA');
    await wait(20);
    // webOS 3/4 have no AbortController: the old request runs on, and its
    // answer is cached. A modern run cancels it, so it is asked again.
    if (modern) {
      t(n('back to the first video: its cancelled request is made again'),
        b.asked.vidAAAAAAAA === 2, JSON.stringify(b.asked));
    } else {
      t(n('back to the first video: the late answer was cached'),
        b.asked.vidAAAAAAAA === 1 && shown(win) === '111', JSON.stringify(b.asked) + ' ' + shown(win));
    }
  }
  {
    // A failure, then a video change before the retry: no more requests for it.
    const b = await boot((id) => (id === 'vidAAAAAAAA' ? { status: 500 } : 9));
    const { win } = b;
    await go(win, '#/watch?v=vidBBBBBBBB');
    await wait(1400);
    t(n('leaving a video stops its retries'), b.asked.vidAAAAAAAA === 1, String(b.asked.vidAAAAAAAA));
  }

  {
    // A playlist's address can name no video: the player says which one plays.
    const b = await boot(() => 11, { hash: '/watch?list=PL0123456789A' });
    const { win } = b;
    const player = win.document.createElement('div');
    player.id = 'ytlr-player__player-container-player';
    let playing = '';
    player.getVideoData = () => ({ video_id: playing });
    win.document.body.appendChild(player);
    const plays = async (id) => {
      playing = id;
      win.dispatchEvent(new win.CustomEvent('yt-player-state-change', { detail: { state: 1, videoId: id } }));
      await wait(30);
    };
    t(n('a playlist with no video in its address: nothing is asked while the player has none'), b.requests.length === 0, b.requests.join());
    await plays('vidAAAAAAAA');
    t(n('...once the player has one, its dislikes are asked for'), b.requests.join() === 'vidAAAAAAAA', b.requests.join());
    await plays('vidAAAAAAAA');
    t(n('...once'), b.requests.join() === 'vidAAAAAAAA', b.requests.join());
    await plays('vidBBBBBBBB');
    t(n('...and those of the next one'), b.requests.join() === 'vidAAAAAAAA,vidBBBBBBBB', b.requests.join());
    await go(win, '#/');
    await plays('vidCCCCCCCC');
    t(n('...not those of a preview on Home'), b.requests.join() === 'vidAAAAAAAA,vidBBBBBBBB' && !b.ryd(), b.requests.join());
  }

  // ---- Compact layout, Likes found by its label, no Likes ----
  {
    const b = await boot(() => 1234567);
    const { win } = b;
    const p = openPanel(win, { layout: 'compact', rowHeight: '6.25rem', realHeight: 101 });
    await wait(700);
    const fe = factoidEl(win);
    t(n('compact layout: the factoid uses its classes'),
      fe && fe.classList.contains('nOJlw') && shown(win, 'axf6h') === '1.2M'
      && fe.querySelector('.Ph2lNb').textContent === 'Dislikes' && p.container.classList.contains('ryd-ready'),
      fe && fe.outerHTML);
    t(n('a header 1 px taller than measured (in rem) moves nothing'), shiftCss(win) === '', JSON.stringify(shiftCss(win)));
  }
  {
    const b = await boot(() => 12);
    const { win } = b;
    const p = openPanel(win, { listId: 'theirs' });
    await wait(700);
    t(n('a list with an id of YouTube\'s own keeps it, and its rows are moved the same'),
      p.list.id === 'theirs' && /margin-top: 60px/.test(shiftCss(win)) && movesTheRest(win, p), p.list.id + ' ' + shiftCss(win));
    await go(win, '#/browse');
    t(n('it still has it when the shift is gone'),
      p.list.id === 'theirs' && movesNothing(win) && !p.list.hasAttribute('data-ryd-shift'), p.list.id);
  }
  {
    // The rule of one description stays for the next.
    const b = await boot(() => 12);
    const { win } = b;
    const next = async (opts) => {
      const p = openPanel(win, opts);
      p.items[0].focus();
      await wait(700);
      return p;
    };
    const p = await next();
    t(n('precondition: rows moved down by 60 px'), /margin-top: 60px/.test(shiftCss(win)) && movesTheRest(win, p), shiftCss(win));
    p.panel.remove();
    const p2 = await next({ realHeight: 130 });
    t(n('a description whose header grew by less: its rows move by that much'),
      /margin-top: 30px/.test(shiftCss(win)) && movesTheRest(win, p2), shiftCss(win));
    p2.panel.remove();
    const p3 = await next({ realHeight: 100 });
    t(n('one whose header did not grow: its rows stay'),
      b.ryd().panelElement === p3.panel && p3.container.contains(factoidEl(win)) && shiftCss(win) === '', shiftCss(win));
  }
  {
    const b = await boot(() => 12);
    const { win } = b;
    const p = openPanel(win, { likesByLabel: true, rowHeight: '0px' });
    await wait(700);
    const fe = factoidEl(win);
    t(n('Likes found by its aria-label when it has no idomkey'),
      fe && fe.previousElementSibling && fe.previousElementSibling.getAttribute('aria-label') === '52K likes' && shown(win) === '12');
    t(n('a header row YouTube never measured is not shifted'),
      !shiftCss(win) && !p.list.hasAttribute('data-ryd-shift'), JSON.stringify(shiftCss(win)));
  }
  {
    const b = await boot(() => 12);
    const { win } = b;
    const p = openPanel(win, { likes: false });
    await wait(700);
    t(n('no Likes factoid: nothing injected, nothing broken'),
      !factoidEl(win) && !p.container.classList.contains('ryd-ready') && !b.errors.length && !b.rydErrors.length,
      b.errors.concat(b.rydErrors).join(' | '));
  }

  {
    const b = await boot(() => 12);
    const { win } = b;
    const p = openPanel(win);
    p.container.parentNode.removeChild(p.container);
    await wait(700);
    t(n('a panel without the stats row: nothing injected'), !factoidEl(win) && !b.rydErrors.length);
  }

  // ---- A panel found by focus, then replaced while the poll still runs ----
  {
    const b = await boot(() => 31);
    const { win } = b;
    const p = openPanel(win);
    p.items[0].focus(); // before the poll's first look
    await wait(20);
    t(n('a panel focused at once is found by the focus'), b.ryd().panelElement === p.panel && shown(win) === '31');
    await wait(600);
    t(n('the poll leaves a found panel alone'), b.ryd().panelElement === p.panel
      && win.document.querySelectorAll('#ryd-dislike-factoid').length === 1);
    p.panel.parentNode.removeChild(p.panel);
    const p2 = openPanel(win);
    await wait(600);
    t(n('a panel replaced without a focus change is picked up by the poll'),
      b.ryd().panelElement === p2.panel && p2.container.contains(factoidEl(win)) && shown(win) === '31');
  }

  // ---- Languages ----
  {
    const b = await boot(() => 4321, { hl: 'fr-FR' });
    openPanel(b.win);
    await wait(700);
    const fe = factoidEl(b.win);
    t(n('fr-FR: the French label and French compact number'),
      fe && fe.querySelector('.ytLrVideoDescriptionHeaderRendererLabel').textContent === 'Je n’aime pas'
      && shown(b.win).replace(/\s/g, ' ') === '4,3 k', fe && fe.textContent);
  }
  {
    // The units are the language's own, cut the same way.
    const table = [['hu', 9, '9'], ['hu', 4360, '4,3 E'], ['hu', 12860, '12 E'], ['hu', 999999, '999 E'], ['fr', 1960000, '1,9 M'], ['ja', 4360, '4360'],
      ['ja', 12860, '1.2万'], ['ja', 49781834, '4978万'], ['hi', 199999, '1.9 लाख'], ['de', 12860, '12.860'], ['de', 1960000, '1,9 Mio.']];
    const id = (i) => 'lng' + String(i).padStart(8, '0');
    let lang = '';
    const b = await boot((v) => table[+v.slice(3)][1], { video: id(0), hash: '/browse' });
    b.win.ytcfg = { get: (k) => (k === 'HL' ? lang : undefined) };
    openPanel(b.win);
    const got = [];
    for (let i = 0; i < table.length; i++) {
      lang = table[i][0];
      await go(b.win, '#/watch?v=' + id(i));
      await wait(i ? 20 : 700);
      got.push(String(shown(b.win)).replace(/\s/g, ' '));
    }
    t(n('other languages: their own units, cut and not rounded'), got.join() === table.map((r) => r[2]).join(), got.join());
  }
  {
    const b = await boot(() => 4321, { hl: 'fr', noCompact: true });
    openPanel(b.win);
    await wait(700);
    t(n('no compact number format (webOS 3-5): 4.3K in French too, and none made to find that out'),
      shown(b.win) === '4.3K' && b.formats() === 0, shown(b.win) + ' ' + b.formats());
  }
  {
    const b = await boot(() => 4321, { hl: 'ja' });
    openPanel(b.win);
    await wait(700);
    const fe = factoidEl(b.win);
    t(n('a language without a label keeps Dislikes'),
      fe && fe.querySelector('.ytLrVideoDescriptionHeaderRendererLabel').textContent === 'Dislikes', fe && fe.textContent);
  }

  // ---- Off screen (IntersectionObserver, modern only) ----
  if (modern) {
    const b = await boot(() => 50, { visible: false });
    const { win } = b;
    const p = openPanel(win, { markFocused: 2 });
    await wait(700);
    t(n('a panel off screen gets no factoid yet'), !factoidEl(win));
    const io = b.ios[b.ios.length - 1];
    p.items[2].focus();
    await wait(10);
    io.report(true);
    t(n('in view: the factoid is injected and the focused item highlighted'),
      shown(win) === '50' && p.items[2].classList.contains('bNqvrc'), String(shown(win)));
    io.report(false);
    t(n('out of view: the highlight is cleared'),
      !p.items[2].classList.contains('bNqvrc') && b.ryd().isPanelFocused === false);
    // Chromium 53 (webOS 4): the entries have intersectionRatio, not isIntersecting.
    io.cb([{ target: io.targets[0], intersectionRatio: 0.5 }]);
    t(n('in view, as webOS 4 says it: highlighted again'), p.items[2].classList.contains('bNqvrc'));
    io.cb([{ target: io.targets[0], intersectionRatio: 0 }]);
    t(n('out of view, as webOS 4 says it: cleared'), !p.items[2].classList.contains('bNqvrc'));
  } else {
    // ---- YouTube's own focus mark decides where Down starts ----
    const b = await boot(() => 50);
    const { win } = b;
    const p = openPanel(win, { markFocused: 2 });
    await wait(700);
    p.items[2].focus();
    b.ryd().lastFocusedElement = null; // as after YouTube re-rendered the list
    b.ryd().menuItemsCache = [];
    key(win, p.items[2], 'ArrowDown', 40);
    t(n('Down starts from the item YouTube marked focused'), win.document.activeElement === p.items[3],
      win.document.activeElement && win.document.activeElement.className);
  }

  // ---- Focus in the panel on no item, none marked: Down to the first ----
  {
    const b = await boot(() => 50);
    const { win } = b;
    const p = openPanel(win);
    await wait(700);
    p.header.setAttribute('tabindex', '0');
    p.header.focus(); // the header: in the panel, not a menu item
    await wait(10);
    t(n('precondition: the panel has the focus, no item marked'), b.ryd().isPanelFocused === true &&
      !p.panel.querySelector('[role="menuitem"].zylon-focus'));
    key(win, p.header, 'ArrowDown', 40);
    t(n('focus on no item: Down goes to the first item'), win.document.activeElement === p.items[0],
      win.document.activeElement && (win.document.activeElement === p.items[1] ? 'the second item' : win.document.activeElement.className));
    p.header.focus();
    await wait(10);
    b.ryd().lastFocusedElement = null; // as after YouTube re-rendered the list
    b.ryd().menuItemsCache = [];
    p.items[0].classList.remove('zylon-focus');
    key(win, p.header, 'ArrowUp', 38);
    t(n('focus on no item: Up goes to the last item'), win.document.activeElement === p.items[4],
      win.document.activeElement && win.document.activeElement.className);
  }

  // ---- Return YouTube Dislike switched off ----
  {
    const b = await boot(() => 5, { config: { enableReturnYouTubeDislike: false } });
    const { win } = b;
    const p = openPanel(win);
    await wait(700);
    p.items[0].focus();
    await wait(10);
    key(win, p.items[0], 'ArrowDown', 40);
    t(n('switched off: no request and no factoid'), !b.requests.length && !factoidEl(win), b.requests.join());
    t(n('switched off: Down in the panel still moves the focus'), win.document.activeElement === p.items[1]);
    t(n('switched off: the stats stand as YouTube put them'), b.ryd().panelElement === p.panel && !p.container.classList.contains('ryd-ready'));
    p.panel.parentNode.removeChild(p.panel);
    const p2 = openPanel(win);
    p2.items[0].focus();
    await wait(10);
    key(win, p2.items[0], 'ArrowDown', 40);
    t(n('switched off: a new panel is found by its focus'), b.ryd().panelElement === p2.panel && win.document.activeElement === p2.items[1]);
  }

  // ---- A video whose description stays closed ----
  {
    const on = await boot(() => 5);
    await wait(11000);
    t(n('closed: looked for every 500 ms for 10 s'), on.looks() === 21, on.looks());
    const off = await boot(() => 5, { config: { enableReturnYouTubeDislike: false } });
    await wait(11000);
    t(n('closed, switched off: looked for once'), off.ryd() !== null && off.looks() === 1, off.looks());
  }

  // ---- No stylesheet comes, goes or changes with a video or a description ----
  // Each one makes the engine look through all its styles.
  for (const count of [true, false]) {
    const b = await boot(() => 5, { config: { enableReturnYouTubeDislike: count } });
    const { win } = b;
    const says = count ? '5' : null;
    // The stylesheets put in (+), taken out (-) and written (=) since the last call.
    // Not the comments fix's own: with no sheet of YouTube's here it goes on looking.
    let seen = '';
    const note = (records) => {
      for (const r of records) {
        const at = r.type === 'characterData' ? r.target.parentNode : r.target;
        if (at && at.nodeName === 'STYLE' && at.id !== 'foxtended-comments-close-fix') seen += '=' + at.id;
        for (const e of r.addedNodes) if (e.nodeName === 'STYLE') seen += '+' + e.id;
        for (const e of r.removedNodes) if (e.nodeName === 'STYLE') seen += '-' + e.id;
      }
    };
    const watch = new win.MutationObserver(note);
    watch.observe(win.document.documentElement, { childList: true, characterData: true, subtree: true });
    const moved = () => {
      note(watch.takeRecords());
      const now = seen;
      seen = '';
      return now;
    };
    const m = (x) => n(`count ${count ? 'on' : 'off'}: ${x}`);
    const own = win.document.head.appendChild(win.document.createElement('style'));
    own.textContent = 'x { top: 0; }';
    await wait(1);
    own.remove();
    const control = moved();
    t(m('precondition: a stylesheet put in, written and taken out is seen'), control === '+=-', control);
    await go(win, '#/watch?v=vidBBBBBBBB');
    const video = moved();
    t(m('the next video brings and takes no stylesheet'), b.ryd().videoID === 'vidBBBBBBBB' && video === '', video);
    const p = openPanel(win);
    p.items[0].focus();
    await wait(700);
    // The one that moves the rows under a taller header comes with the first count.
    const first = moved();
    t(m('its description brings none for the stats'), shown(win) === says && laidOut(win, p) === count && first === (count ? '+ryd-shift-style=ryd-shift-style' : ''), first);
    p.panel.parentNode.removeChild(p.panel);
    await go(win, '#/watch?v=vidCCCCCCCC');
    const p2 = openPanel(win);
    p2.items[0].focus();
    await wait(700);
    const next = moved();
    t(m('nor does the video after it, nor its description'),
      b.ryd().panelElement === p2.panel && shown(win) === says && laidOut(win, p2) === count && (!count || movesTheRest(win, p2)) && next === '', next);
    await go(win, '#/browse');
    const left = moved();
    t(m('nor does leaving the watch page'), b.ryd() === null && left === '', left);
  }

  // ---- Switched off with the description open ----
  {
    const b = await boot(() => 5);
    const p = openPanel(b.win);
    await wait(700);
    t(n('precondition: the count is in the open panel'), shown(b.win) === '5');
    setting(b.win, 'enableReturnYouTubeDislike').set(false);
    t(n('switched off in the open panel: the factoid goes, the layout of the stats stays'),
      !factoidEl(b.win) && laidOut(b.win, p) && b.ryd().enableDislikes === false);
    t(n('...and its rows are back'), movesNothing(b.win));
  }
});
