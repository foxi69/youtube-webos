/**
 * Thumbnail Size (src/tile-size.js): a horizontal row on a browse page gets its size divided by the scale, so
 * YouTube draws the tiles that now fit, also with the props it sets later. A redraw that keeps throwing puts
 * the row back and the setting off. 100% changes nothing, and without CSS variables (webOS 3) the setting is
 * neither applied nor offered.
 *
 *   node bench/tile-size-test.cjs <bundle> [legacy|modern]
 *
 * The rows are stand-ins with YouTube's virtual-list shape: `__instance` with props.size in rem,
 * props.getSize and the redraw `A`.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, until, wait: sleep, stepTime, setting } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const code = readBundle();
const { t, run } = createReporter();
stepTime();

function boot(cfg, cssVars, remZoom = true) {
  const observers = [];
  const resized = (el) => observers.forEach((o) => { if (o.targets.includes(el)) o.cb(); });
  return Object.assign(bootPage({
    code,
    raf: 'timer',
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableDeArrow: false,
      thumbnailQuality: 'off', enableAutoLogin: false, checkForUpdates: false, showWhatsNew: false
    }, cfg),
    setup(win) {
      // jsdom has no CSS.supports; the TV's engine answers for CSS variables
      // from Chrome 49 on.
      win.CSS = { supports: (prop) => cssVars && String(prop).indexOf('--') === 0 };
      // Chrome 53 and 68 (webOS 4 and 5) keep a rem width as it is under zoom.
      win.ResizeObserver = class {
        constructor(cb) { this.cb = cb; this.targets = []; observers.push(this); }
        observe(el) { this.targets.push(el); }
        disconnect() { this.targets = []; }
      };
      if (!remZoom) Object.defineProperty(win.HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 160 });
    }
  }), { resized });
}

/** A browse page with one vertical list holding one horizontal row. */
function page(win, doc, { throwOnRedraw = false, noRedraw = false } = {}) {
  doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
  const section = doc.createElement('ytlr-section-list-renderer');
  const vertical = doc.createElement('yt-virtual-list');
  const shelf = doc.createElement('ytlr-horizontal-list-renderer');
  const row = doc.createElement('yt-virtual-list');
  const make = (layout, size) => {
    const inst = { redraws: 0, A() { this.redraws++; if (throwOnRedraw === true || this.redraws <= throwOnRedraw) throw new Error('ih'); } };
    if (noRedraw) delete inst.A;
    inst.props = { size, layout, items: [1, 2, 3], getSize: () => 1 };
    return inst;
  };
  vertical.__instance = make('vertical', 40);
  row.__instance = make('horizontal', 80);
  shelf.appendChild(row);
  vertical.appendChild(shelf);
  section.appendChild(vertical);
  doc.body.appendChild(section);
  return { row: row.__instance, vertical: vertical.__instance };
}

/** Turns Text under them to its other choice. */
async function nextTextSize(win) {
  setting(win, 'thumbnailTextSize').click();
  await sleep(120);
}

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  {
    const { win, doc, errors } = boot({ thumbnailSize: '60' }, true);
    const { row, vertical } = page(win, doc);
    await sleep(120);
    t(n('60%: the row is drawn for the width that now fits (80 / 0.6 rem)'),
      Math.abs(row.props.size - 80 / 0.6) < 1e-9 && row.redraws === 1, JSON.stringify({ size: row.props.size, redraws: row.redraws }));
    t(n('...the vertical list is left alone'), vertical.props.size === 40 && vertical.redraws === 0);
    t(n('...<html> carries the class and the scale'),
      doc.documentElement.classList.contains('foxtended-tile-size') &&
      doc.documentElement.style.getPropertyValue('--foxtended-thumb-scale') === '0.6');
    row.props = { size: 90, layout: 'horizontal', items: [1, 2], getSize: () => 1 };
    t(n('...props YouTube sets later keep the scale'), Math.abs(row.props.size - 90 / 0.6) < 1e-9, String(row.props.size));
    t(n('...its row in the settings'), setting(win, 'thumbnailSize').exists);
    t(n('...no page errors'), errors.length === 0, errors.join(' | '));
  }

  {
    const { win, doc } = boot({ thumbnailSize: '60' }, true);
    const { row } = page(win, doc, { throwOnRedraw: true });
    // Polled: the class goes only when giveUp runs, after the tenth refusal.
    for (let i = 0; i < 60 && doc.documentElement.classList.contains('foxtended-tile-size'); i++) await sleep(50);
    t(n('a redraw that keeps throwing: the row keeps YouTube\'s size'), row.props.size === 80, String(row.props.size));
    t(n('...and the page is not zoomed'), !doc.documentElement.classList.contains('foxtended-tile-size'));
  }

  {
    // YouTube refuses an update while the row's last one runs (Error "ih").
    const { win, doc } = boot({ thumbnailSize: '60' }, true);
    const { row } = page(win, doc, { throwOnRedraw: 2 });
    await sleep(300);
    t(n('a redraw refused twice (an update still running): tried again, the row is resized'),
      Math.abs(row.props.size - 80 / 0.6) < 1e-9 && row.redraws === 3 &&
      doc.documentElement.classList.contains('foxtended-tile-size'), JSON.stringify({ size: row.props.size, redraws: row.redraws }));
  }

  {
    // A preview playing as the size changes keeps YouTube's place for the old
    // tile: when a tile has the focus back, the player goes onto its thumbnail.
    const { win, doc, resized } = boot({ thumbnailSize: '60' }, true);
    page(win, doc);
    const player = doc.createElement('ytlr-player');
    player.id = 'player-container';
    player.style.transform = 'translateX(660px) translateY(261px) scaleX(0.275) scaleY(0.275)';
    let shown = true;
    Object.defineProperty(player, 'offsetWidth', { get: () => (shown ? 1920 : 0) });
    Object.defineProperty(player, 'offsetHeight', { get: () => (shown ? 1080 : 0) });
    const tile = doc.createElement('ytlr-tile-renderer');
    tile.tabIndex = 0;
    const pic = doc.createElement('ytlr-thumbnail-details');
    pic.getBoundingClientRect = () => ({ left: 434, top: 229, width: 480, height: 270 });
    tile.appendChild(pic);
    doc.body.appendChild(player);
    doc.body.appendChild(tile);
    await sleep(60);
    tile.focus();
    t(n('a preview playing through a size change goes onto the focused tile\'s thumbnail'),
      player.style.transform === 'translateX(434px) translateY(229px) scaleX(0.25) scaleY(0.25)', player.style.transform);

    // YouTube places the next preview by a rect measured as if the list had no
    // zoom (jsdom has no currentCSSZoom, as Chrome before 128).
    const real = win.getComputedStyle;
    win.getComputedStyle = (el, ...rest) => (el === tile ? { zoom: '0.5' } : real.call(win, el, ...rest));
    const placed = async (transform) => { player.style.transform = transform; await sleep(60); return player.style.transform; };
    let got = await placed('translateX(434px) translateY(229px) scaleX(0.3) scaleY(0.3)');
    t(n('a preview starting on a smaller tile is put on it'),
      got === 'translateX(217px) translateY(114.5px) scaleX(0.125) scaleY(0.125)', got);
    // Back from a video that plays on in its tile: placed first, then the tile gets the focus.
    tile.blur();
    got = await placed('translateX(434px) translateY(229px) scaleX(0.3) scaleY(0.3)');
    t(n('...shrunk with the page until then, no focus anywhere (back from a playlist\'s page)'),
      got === 'scale(0.6) translateX(434px) translateY(229px) scaleX(0.3) scaleY(0.3)', got);
    tile.focus();
    t(n('...also when the tile gets the focus only after it was placed'),
      player.style.transform === 'translateX(217px) translateY(114.5px) scaleX(0.125) scaleY(0.125)', `${got} -> ${player.style.transform}`);
    // Until then it is seen: already in its place, not too big and beside the tile.
    const watch = doc.createElement('ytlr-watch-default');
    watch.tabIndex = 0;
    doc.body.appendChild(watch);
    watch.focus();
    const back = 'translateX(434px) translateY(229px) scaleX(0.3) scaleY(0.3)';
    got = await placed(back);
    t(n('...and with the focus still on the video\'s page'), got === `scale(0.6) ${back}`, got);
    if (modern) resized(player);
    t(n('...once'), player.style.transform === `scale(0.6) ${back}`, player.style.transform);
    tile.focus();
    t(n('...then put on its tile'), player.style.transform === 'translateX(217px) translateY(114.5px) scaleX(0.125) scaleY(0.125)', player.style.transform);
    watch.focus();
    doc.body.className = 'WEB_PAGE_TYPE_WATCH';
    got = await placed(back);
    t(n('...on the video\'s own page it is left alone'), got === back, got);
    doc.body.className = 'WEB_PAGE_TYPE_SHORTS';
    got = await placed(back.replace('434', '433'));
    t(n('...on a Short too'), got === back.replace('434', '433'), got);
    doc.body.className = '';
    watch.remove();
    tile.focus();
    // Between two previews the player is not displayed: placed first, shown
    // after. Only webOS 22 to 25 needs it; the legacy page has no ResizeObserver.
    if (modern) {
      shown = false;
      await placed('translateX(434px) translateY(229px) scaleX(0.3) scaleY(0.3)');
      shown = true;
      resized(player);
      got = player.style.transform;
      t(n('...also when YouTube shows the player only after placing it'),
        got === 'translateX(217px) translateY(114.5px) scaleX(0.125) scaleY(0.125)', got);
    }
    const full = 'translateX(0px) translateY(0px) scaleX(1) scaleY(1)';
    got = await placed(full);
    t(n('the player at full size is left alone'), got === full, got);
  }

  {
    // Refusals count per row: twelve rows refused once each all get resized.
    const { win, doc } = boot({ thumbnailSize: '60' }, true);
    page(win, doc);
    const shelf = doc.querySelector('ytlr-horizontal-list-renderer');
    const rows = [];
    for (let i = 0; i < 12; i++) {
      const list = doc.createElement('yt-virtual-list');
      list.__instance = { redraws: 0, A() { if (++this.redraws === 1) throw new Error('ih'); }, props: { size: 80, layout: 'horizontal' } };
      shelf.appendChild(list);
      rows.push(list.__instance);
    }
    await sleep(300);
    t(n('twelve rows refused once each: all resized, the setting stays on'),
      rows.every((r) => Math.abs(r.props.size - 80 / 0.6) < 1e-9) && doc.documentElement.classList.contains('foxtended-tile-size'),
      JSON.stringify(rows.map((r) => r.props.size)));
  }

  {
    const { win, doc } = boot({ thumbnailSize: '60' }, true);
    const { row } = page(win, doc);
    delete row.props.size;
    row.props = Object.assign({}, row.props);
    await sleep(120);
    t(n('a row with no size (renamed by YouTube): the page is not zoomed'), !doc.documentElement.classList.contains('foxtended-tile-size'));
  }

  {
    // Going back to 100% (here: a row with no redraw method turns the
    // setting off), a row that refuses that redraw once is tried again.
    const { win, doc } = boot({ thumbnailSize: '60' }, true);
    const { row } = page(win, doc);
    row.A = function () { if (++this.redraws === 2) throw new Error('ih'); };
    await sleep(120);
    const resizedOk = Math.abs(row.props.size - 80 / 0.6) < 1e-9;
    const other = doc.createElement('yt-virtual-list');
    other.__instance = { props: { size: 80, layout: 'horizontal' } };
    doc.querySelector('ytlr-horizontal-list-renderer').appendChild(other);
    await sleep(300);
    t(n('back to 100%, a row refused once is redrawn at YouTube\'s size'),
      resizedOk && row.props.size === 80 && row.redraws === 3 && !doc.documentElement.classList.contains('foxtended-tile-size'),
      JSON.stringify({ resizedOk, size: row.props.size, redraws: row.redraws }));
  }

  {
    const { win, doc } = boot({ thumbnailSize: '60' }, true);
    const { row } = page(win, doc, { noRedraw: true });
    await sleep(120);
    t(n('no redraw method (renamed by YouTube): the row keeps YouTube\'s size'), row.props.size === 80, String(row.props.size));
    t(n('...and the page is not zoomed'), !doc.documentElement.classList.contains('foxtended-tile-size'));
  }

  {
    // A channel page starts its rows at 4rem: a row at its start shows it in
    // its first tile's translateX; a row brought back scrolled borrows it.
    const { win, doc } = boot({ thumbnailSize: '60' }, true);
    const { row } = page(win, doc);
    row.props = Object.assign({}, row.props, { selectedIndex: 3 });
    const shelf = doc.createElement('ytlr-horizontal-list-renderer');
    const list = doc.createElement('yt-virtual-list');
    const track = doc.createElement('div');
    for (const x of ['27.5', '4', '51']) {
      const item = doc.createElement('div');
      item.style.transform = `translateX(${x}rem)`;
      track.appendChild(item);
    }
    list.appendChild(track);
    list.__instance = { A() { }, props: { size: 80, layout: 'horizontal', items: [1, 2, 3], getSize: () => 1, selectedIndex: 0 } };
    shelf.appendChild(list);
    // YouTube uses a row's element again: it still has the mark of the page before.
    doc.querySelector('ytlr-horizontal-list-renderer').setAttribute('data-foxtended-inset', '6.5');
    doc.querySelector('ytlr-section-list-renderer > yt-virtual-list').appendChild(shelf);
    await sleep(120);
    const marks = [...doc.querySelectorAll('ytlr-horizontal-list-renderer')].map((e) => e.getAttribute('data-foxtended-inset'));
    t(n('a row at its start: its inset (4rem) is read from its first tile; a scrolled row of the page takes it'),
      marks.length === 2 && marks.every((m) => m === '4'), JSON.stringify(marks));
  }

  {
    // Scrolled rows ask the page's others once in a pass, not each of them anew.
    const { win, doc } = boot({ thumbnailSize: '60' }, true);
    const { row } = page(win, doc);
    row.props = Object.assign({}, row.props, { selectedIndex: 3 });
    const section = doc.querySelector('ytlr-section-list-renderer');
    for (let i = 0; i < 3; i++) {
      const list = doc.createElement('yt-virtual-list');
      list.__instance = { A() { }, props: { size: 80, layout: 'horizontal', items: [1, 2, 3], getSize: () => 1, selectedIndex: 2 } };
      section.firstElementChild.appendChild(doc.createElement('ytlr-horizontal-list-renderer')).appendChild(list);
    }
    let asked = 0;
    const real = section.querySelectorAll;
    section.querySelectorAll = (selector) => { asked++; return real.call(section, selector); };
    await sleep(120);
    t(n('four scrolled rows: the page\'s rows are asked once'), asked === 1, `${asked} times`);
  }

  {
    // Signed out, YouTube places the tiles with no transform: the row's track
    // has the start as its margin.
    const { win, doc } = boot({ thumbnailSize: '60' }, true);
    const { row } = page(win, doc);
    row.props = Object.assign({}, row.props, { selectedIndex: 0 });
    const track = doc.createElement('div');
    track.style.marginLeft = '4rem';
    track.appendChild(doc.createElement('div'));
    doc.querySelector('ytlr-horizontal-list-renderer > yt-virtual-list').appendChild(track);
    await sleep(120);
    const mark = doc.querySelector('ytlr-horizontal-list-renderer').getAttribute('data-foxtended-inset');
    t(n('a row placed by its margin: its inset (4rem) is read from it'), mark === '4', String(mark));
  }

  for (const type of ['BROWSE', 'SEARCH']) {
    // While a video plays its page changes all the time.
    const { win, doc } = boot({ thumbnailSize: '60' }, true);
    const { row } = page(win, doc);
    if (type === 'SEARCH') doc.body.appendChild(doc.createElement('ytlr-search-results')).appendChild(doc.querySelector('ytlr-section-list-renderer'));
    doc.body.className = 'WEB_PAGE_TYPE_WATCH';
    let searches = 0;
    const real = doc.querySelectorAll;
    doc.querySelectorAll = (selector) => { if (/yt-virtual-list/.test(selector)) searches++; return real.call(doc, selector); };
    const change = async () => { doc.body.appendChild(doc.createElement('div')); await sleep(60); };
    await change();
    await change();
    t(n('a change of a video\'s page has no rows searched for'), searches === 0 && row.redraws === 0, `${searches} searches, ${row.redraws} redraws`);
    doc.body.className = 'WEB_PAGE_TYPE_' + type;
    searches = 0;
    await change();
    t(n(`...one of a ${type} page has, and its row is resized`), searches === 1 && Math.abs(row.props.size - 80 / 0.6) < 1e-9, `${searches} searches, size ${row.props.size}`);
  }

  {
    // Two rows drawn in one frame: a style read between their marks would have
    // the browser style the second row's tiles twice.
    const { win, doc, errors } = boot({ thumbnailSize: '60' }, true);
    const { row, vertical } = page(win, doc);
    const log = [];
    const names = new Map();
    const second = Object.assign(doc.createElement('yt-virtual-list'), { __instance: Object.assign({}, row, { redraws: 0 }) });
    const shelf = doc.querySelector('ytlr-horizontal-list-renderer');
    const other = shelf.parentNode.appendChild(doc.createElement('ytlr-horizontal-list-renderer'));
    other.appendChild(second);
    for (const [name, box] of [['1', shelf], ['2', other]]) {
      const list = box.firstElementChild;
      names.set(list, name);
      const track = list.appendChild(doc.createElement('div'));
      track.appendChild(doc.createElement('div')).style.transform = 'translateX(4rem)';
      box.setAttribute = (key, value) => { log.push('mark ' + name); win.Element.prototype.setAttribute.call(box, key, value); };
      const inst = list.__instance;
      inst.props = Object.assign({}, inst.props, { selectedIndex: 0 });
      inst.A = () => { inst.redraws++; log.push('draw ' + name); };
    }
    const real = win.getComputedStyle;
    win.getComputedStyle = (el, ...rest) => {
      if (!names.has(el)) return real.call(win, el, ...rest);
      log.push('read ' + names.get(el));
      return { paddingLeft: '32px' };
    };
    await sleep(120);
    t(n('two new rows: both marked, then both styles read, then both redrawn'),
      log.join(', ') === 'mark 1, mark 2, read 1, read 2, draw 1, draw 2', log.join(', '));
    t(n('...each for the width that now fits, without its padding (80 / 0.6 - 2 rem)'),
      [row, second.__instance].every((r) => Math.abs(r.props.size - (80 / 0.6 - 2)) < 1e-9) && vertical.redraws === 0,
      `${row.props.size}, ${second.__instance.props.size}`);
    log.length = 0;
    setting(win, 'thumbnailSize').pick('100%');
    await sleep(120);
    t(n('...back at 100%: redrawn at YouTube\'s size, no style read'),
      log.join(', ') === 'draw 1, draw 2' && row.props.size === 80 && second.__instance.props.size === 80, `${log.join(', ')}; ${row.props.size}`);
    t(n('...no page errors'), errors.length === 0, errors.join(' | '));
  }

  for (const size of [90, undefined]) {
    // YouTube draws at once: the redraw of one row can give the next one new
    // props, after that one was marked and its padding read.
    const { win, doc, errors } = boot({ thumbnailSize: '60' }, true);
    const { row } = page(win, doc);
    const second = doc.createElement('yt-virtual-list');
    second.__instance = { redraws: 0, A() { this.redraws++; }, props: { size: 80, layout: 'horizontal', items: ['old'], selectedIndex: 0 } };
    doc.querySelector('ytlr-section-list-renderer > yt-virtual-list').appendChild(doc.createElement('ytlr-horizontal-list-renderer')).appendChild(second);
    const real = win.getComputedStyle;
    win.getComputedStyle = (el, ...rest) => (el === second ? { paddingLeft: '32px' } : real.call(win, el, ...rest));
    const given = { size, layout: 'horizontal', items: ['new'], selectedIndex: 3 };
    let was = null;
    row.A = () => {
      if (++row.redraws > 1) return;
      was = second.__instance.props;
      second.__instance.props = given;
      doc.body.appendChild(doc.createElement('div'));
    };
    await sleep(120);
    const now = second.__instance.props, { redraws } = second.__instance;
    t(n('(the first row\'s redraw gave the second one new props)'), was && was.items[0] === 'old' && row.redraws > 0, JSON.stringify(was));
    if (size) {
      t(n('...which it keeps (items, focus), for the width that now fits without its padding (90 / 0.6 - 2 rem)'),
        now.items === given.items && now.selectedIndex === 3 && Math.abs(now.size - (90 / 0.6 - 2)) < 1e-9 && redraws === 1, `${JSON.stringify(now)}, ${redraws} redraws`);
    } else {
      t(n('...with no size (renamed by YouTube): it is not redrawn, and the page is not zoomed'),
        now === given && redraws === 0 && !doc.documentElement.classList.contains('foxtended-tile-size'), `${JSON.stringify(now)}, ${redraws} redraws`);
    }
    t(n('...no page errors'), errors.length === 0, errors.join(' | '));
  }

  {
    // ...or take it away: YouTube deletes the element's __instance then.
    const { win, doc, errors } = boot({ thumbnailSize: '60' }, true);
    const { row } = page(win, doc);
    const list = doc.createElement('yt-virtual-list');
    const second = { redraws: 0, A() { this.redraws++; }, props: { size: 80, layout: 'horizontal', selectedIndex: 0 } };
    list.__instance = second;
    const shelf = doc.querySelector('ytlr-section-list-renderer > yt-virtual-list').appendChild(doc.createElement('ytlr-horizontal-list-renderer'));
    shelf.appendChild(list);
    let there = false;
    row.A = () => {
      if (++row.redraws > 1) return;
      there = list.__instance === second && list.isConnected;
      delete list.__instance;
      shelf.parentNode.removeChild(shelf);
    };
    await sleep(120);
    t(n('(the first row\'s redraw took the second one away)'), there && !list.isConnected);
    t(n('...which is not redrawn any more, and keeps its props'), second.redraws === 0 && second.props.size === 80, `${second.redraws} redraws, size ${second.props.size}`);
    t(n('...no page errors'), errors.length === 0, errors.join(' | '));
  }

  for (const times of [0, 1, 2]) {
    // A new row's first redraw is refused, and a key press gives the row new
    // props before the next frame: it is still scaled without its padding.
    const { win, doc, errors } = boot({ thumbnailSize: '60' }, true);
    win.requestAnimationFrame = (cb) => win.setTimeout(() => cb(Date.now()), 16);
    const { row } = page(win, doc, { throwOnRedraw: 1 });
    const list = doc.querySelector('ytlr-horizontal-list-renderer > yt-virtual-list');
    const real = win.getComputedStyle;
    let reads = 0;
    win.getComputedStyle = (el, ...rest) => (el === list ? { get paddingLeft() { reads++; return '32px'; } } : real.call(win, el, ...rest));
    const given = { size: 80, layout: 'horizontal', items: ['new'], selectedIndex: 1 };
    let refused = false;
    for (let i = 0; i < 60 && !refused; i++) {
      await sleep(1);
      refused = row.redraws === 1;
    }
    for (let i = 0; i < times; i++) row.props = { ...given };
    await sleep(120);
    const fits = () => Math.abs(row.props.size - (80 / 0.6 - 2)) < 1e-9;
    t(n(times ? `...and one given new props before that as well, ${times === 1 ? 'once' : 'twice'}` : 'a new row whose redraw was refused once is as wide as fits, without its padding, on the next frame'),
      refused && row.redraws === 2 && fits() && (row.props.items === given.items) === times > 0,
      `refused ${refused}, ${row.redraws} redraws, size ${row.props.size}`);
    const before = reads;
    for (let i = 0; i < 3; i++) {
      doc.body.appendChild(doc.createElement('div'));
      await sleep(40);
    }
    t(n('...and is left alone from then on: no style read, no redraw'), reads === before && row.redraws === 2, `${reads - before} reads, ${row.redraws} redraws`);
    row.props = { ...given, selectedIndex: 2 };
    const atOnce = fits();
    doc.body.appendChild(doc.createElement('div'));
    await sleep(40);
    t(n('...its next props are scaled as they come, for neither of the two'), atOnce && fits() && row.props.selectedIndex === 2 && reads === before && row.redraws === 2,
      `at once ${atOnce}, size ${row.props.size}, ${reads - before} reads, ${row.redraws} redraws`);
    t(n('...no page errors'), errors.length === 0, errors.join(' | '));
  }

  {
    // The frame that turns the setting off (a row refused ten times running)
    // has a new row in it, its padding read already: it is as YouTube drew it.
    const { win, doc } = boot({ thumbnailSize: '60' }, true);
    const { row } = page(win, doc);
    const added = Object.assign(doc.createElement('yt-virtual-list'), { __instance: Object.assign({}, row, { redraws: 0 }) });
    let read = 0;
    const real = win.getComputedStyle;
    win.getComputedStyle = (el, ...rest) => {
      if (el !== added) return real.call(win, el, ...rest);
      read++;
      return { paddingLeft: '32px' };
    };
    let zoomedAtTen = null;
    row.A = () => {
      row.redraws++;
      if (row.redraws === 10) zoomedAtTen = added.isConnected && doc.documentElement.classList.contains('foxtended-tile-size');
      if (row.redraws === 9) doc.querySelector('ytlr-horizontal-list-renderer').parentNode.appendChild(doc.createElement('ytlr-horizontal-list-renderer')).appendChild(added);
      throw new Error('ih');
    };
    await sleep(600);
    const now = added.__instance;
    t(n('(the setting went off with a new row in the same frame)'),
      zoomedAtTen && read === 1 && !doc.documentElement.classList.contains('foxtended-tile-size'), `${zoomedAtTen}, ${read} reads, ${row.redraws} redraws`);
    t(n('...that row keeps YouTube\'s size, not redrawn'), now.props.size === 80 && now.redraws === 0, `${now.props.size}, ${now.redraws} redraws`);
  }

  {
    // Thumbnail Text Size: the text stays as big as at 100%, so each row of
    // the page's vertical list is taller by what its text (7.125rem) grows.
    const shelf = { shelfRenderer: { content: { horizontalListRenderer: { items: [] } } } };
    // A search cluster has its text beside small pictures: it stays scaled.
    const cluster = { clusterShelfRenderer: {} }, chips = { chipCloudRenderer: {} };
    const extra = 7.125 * (1 / 0.8 - 1);
    const near = (a, b) => Math.abs(a - b) < 1e-9;
    const textPage = (cfg, over) => {
      const b = boot(cfg, true);
      const { vertical } = page(b.win, b.doc, over);
      vertical.props = { size: 40, layout: 'vertical', items: [shelf, chips], getSize: () => 20 };
      return Object.assign(b, { vertical, size: (item) => vertical.props.getSize(item, 0, vertical.props) });
    };
    const full = () => full.doc.documentElement.classList.contains('foxtended-tile-text-full');

    const on = textPage({ thumbnailSize: '80', thumbnailTextSize: 'full' });
    full.doc = on.doc;
    await sleep(120);
    t(n('full-size text: a row is taller by what its text grows'), near(on.size(shelf), 20 + extra), String(on.size(shelf)));
    t(n('...a search cluster and what is not a row keep their height'), on.size(cluster) === 20 && on.size(chips) === 20,
      JSON.stringify([on.size(cluster), on.size(chips)]));
    t(n('...the list is redrawn once and <html> carries the class'), on.vertical.redraws === 1 && full(), String(on.vertical.redraws));
    on.vertical.props = { size: 40, layout: 'vertical', items: [shelf], getSize: () => 30 };
    t(n('...props YouTube sets later keep it'), near(on.size(shelf), 30 + extra), String(on.size(shelf)));
    on.vertical.props = { size: 40, layout: 'vertical', items: [shelf], getSize: () => 0 };
    t(n('...a row YouTube gives no height keeps none'), on.size(shelf) === 0, String(on.size(shelf)));
    on.vertical.props = { size: 40, layout: 'vertical', items: [shelf], getSize() { return this === on.vertical.props ? 11 : 12; } };
    await nextTextSize(on.win);
    t(n('text back with the thumbnails, in the settings: the rows have YouTube\'s height'), on.size(shelf) === 11 && !full(), String(on.size(shelf)));
    t(n('...no page errors'), on.errors.length === 0, on.errors.join(' | '));

    const whole = textPage({ thumbnailSize: '100', thumbnailTextSize: 'full' });
    full.doc = whole.doc;
    await sleep(120);
    t(n('at 100% the text setting changes nothing'), whole.size(shelf) === 20 && whole.vertical.redraws === 0 && !full());

    const plain = textPage({ thumbnailSize: '80' });
    full.doc = plain.doc;
    await sleep(120);
    t(n('with the thumbnails (the default): the rows keep their height'), plain.size(shelf) === 20 && plain.vertical.redraws === 0 && !full());

    // Back from a video, the page list refuses redraws while it draws the rows
    // further down.
    const busy = textPage({ thumbnailSize: '80', thumbnailTextSize: 'full' });
    busy.vertical.refused = 0;
    busy.vertical.A = function () { if (++this.refused <= 60) throw new Error('bh'); };
    full.doc = busy.doc;
    for (let i = 0; i < 100 && busy.vertical.refused <= 60; i++) await sleep(50);
    t(n('a page list busy for a second: the text setting stays on'), busy.vertical.refused > 60 && full() && busy.size(shelf) > 20, JSON.stringify([busy.vertical.refused, busy.size(shelf)]));

    // A list whose redraw keeps throwing: the text goes back with the
    // thumbnails, the smaller tiles stay.
    const stuck = boot({ thumbnailSize: '80', thumbnailTextSize: 'full' }, true);
    const { vertical, row } = page(stuck.win, stuck.doc);
    let tries = 0, wayBack = 0;
    const warnings = [];
    stuck.win.console.warn = (...a) => warnings.push(a.join(' '));
    vertical.A = () => { tries++; if (!full()) wayBack++; throw new Error('ih'); };
    full.doc = stuck.doc;
    for (let i = 0; i < 400 && (i < 2 || full()); i++) await sleep(50);
    t(n('a page list that cannot be redrawn: the text setting goes off, the tiles stay small'),
      !full() && near(row.props.size, 80 / 0.8) && stuck.doc.documentElement.classList.contains('foxtended-tile-size'), String(row.props.size));
    const back = () => warnings.filter((w) => /redraw back/.test(w)).length;
    for (let i = 0; i < 400 && !back(); i++) await sleep(50);
    const before = tries;
    for (let i = 0; i < 5; i++) {
      stuck.doc.body.appendChild(stuck.doc.createElement('div'));
      await sleep(50);
    }
    t(n('...and once the way back has failed too, page changes bring no more tries or warnings'),
      back() === 1 && tries === before, JSON.stringify({ back: back(), more: tries - before }));
    t(n('...the way back had a full round of tries'), wayBack === 300, String(wayBack));

    // The text setting is turned off by hand one refusal before it would go
    // off by itself: the next frame waits until the panel has changed it.
    const late = textPage({ thumbnailSize: '80', thumbnailTextSize: 'full' });
    let refused = 0, drawn = 0, nextFrame = null;
    late.vertical.A = () => {
      if (refused === 304) { drawn++; return; }
      if (++refused === 299) {
        const raf = late.win.requestAnimationFrame;
        late.win.requestAnimationFrame = (cb) => { nextFrame = cb; late.win.requestAnimationFrame = raf; return 1; };
      }
      throw new Error('ih');
    };
    full.doc = late.doc;
    await until(() => nextFrame, 20000);
    await nextTextSize(late.win);
    const off = !full();
    const held = refused;
    if (nextFrame) nextFrame();
    await until(() => drawn, 2000);
    t(n('turned off by hand after 299 refusals: the way back starts its own round'), off && held === 299 && drawn === 1,
      JSON.stringify({ off, held, refused, drawn }));
  }

  {
    const { win, doc } = boot({}, true);
    const { row } = page(win, doc);
    await sleep(120);
    t(n('100% (the default): nothing changes'),
      row.props.size === 80 && row.redraws === 0 && !doc.documentElement.classList.contains('foxtended-tile-size'));
  }

  {
    const { win, doc } = boot({ thumbnailSize: '60' }, false);
    const { row } = page(win, doc);
    await sleep(120);
    t(n('no CSS variables (webOS 3): the setting is not applied'), row.props.size === 80 && row.redraws === 0);
    t(n('...nor offered in the settings'), !setting(win, 'thumbnailSize').exists && !setting(win, 'thumbnailTextSize').exists);
  }

  {
    const { win, doc } = boot({ thumbnailSize: '60' }, true, false);
    const { row } = page(win, doc);
    await sleep(120);
    t(n('zoom leaves rem sizes alone (webOS 4 and 5): the setting is not applied'), row.props.size === 80 && row.redraws === 0 &&
      !doc.documentElement.classList.contains('foxtended-tile-size'), String(row.props.size));
    t(n('...nor offered in the settings'), !setting(win, 'thumbnailSize').exists && !setting(win, 'thumbnailTextSize').exists);
    t(n('...and the measuring box is gone'), !doc.querySelector('html > div'));
  }
});
