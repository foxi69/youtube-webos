/**
 * The bundle in a real Chromium (Playwright), for what jsdom cannot show:
 * layout and CSS, real focus and trusted key events, the engine's own fetch and
 * Request.
 *
 *   node bench/chromium-smoke.cjs <bundle> [legacy|modern]
 *
 * The request for youtube.com/tv is answered here with a bare page of its
 * shape, every other one empty and recorded, so nothing leaves the machine. The
 * user agent is webOS 25's (modern) or webOS 3's (legacy); the engine is
 * Playwright's Chromium either way.
 *
 * Without the playwright package and its Chromium it is skipped, except under
 * CI, where that is a failure.
 */
// The functions given to page.evaluate() and addInitScript() run in the page.
/* global window, document, getComputedStyle, WheelEvent, Image, requestAnimationFrame */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const bundlePath = process.argv[2] || ROOT + '/dist/webOSUserScripts/userScript.js';
const modern = process.argv[3] === 'modern';

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  if (process.env.CI) {
    console.log('FAIL no playwright package for bench/chromium-smoke.cjs');
    process.exit(1);
  }
  console.log('skipped: no playwright package');
  process.exit(0);
}

const UA = modern
  ? 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.270 Safari/537.36 WebAppManager webOS.TV-2025'
  : 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/38.0.2125.122 Safari/537.36 WebAppManager webOS.TV-2016';

const PAGE = `<!doctype html><html><head><title>YouTube on TV</title></head>
<body class="WEB_PAGE_TYPE_BROWSE" style="margin:0;background:#000">
<script>
// YouTube's scroll reset: every element that scrolls is put back to its top.
// Registered before the bundle, as on a TV's first start.
window.addEventListener('scroll', function (e) {
  if (e.target instanceof Element && (e.target.scrollLeft || e.target.scrollTop)) { e.target.scrollLeft = 0; e.target.scrollTop = 0; }
}, { capture: true });
</script>
<ytlr-app>
  <div id="ytlr-player__player-container"><video></video></div>
</ytlr-app></body></html>`;

let pass = 0, fail = 0;
const t = (name, ok, extra) => {
  if (ok) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? '\n     ' + extra : '')); }
};

(async () => {
  let browser;
  try {
    browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  } catch (e) {
    if (process.env.CI) throw e;
    console.log('skipped: no Chromium for playwright (' + String(e.message).split('\n')[0] + ')');
    process.exit(0);
  }
  const context = await browser.newContext({ userAgent: UA, viewport: { width: 1920, height: 1080 } });
  const requested = [];
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (url === 'https://www.youtube.com/tv' || url === 'https://www.youtube.com/tv/') {
      return route.fulfill({ status: 200, contentType: 'text/html', body: PAGE });
    }
    requested.push(url);
    return route.fulfill({ status: 204, body: '' });
  });
  // What the webOS app shell gives the page.
  await context.addInitScript(() => {
    window.launchParams = '{}';
    window.webOS = { deviceInfo: (cb) => cb({ modelName: 'sim' }), platformBack: () => { } };
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });

  await page.goto('https://www.youtube.com/tv');
  await page.addScriptTag({ content: fs.readFileSync(bundlePath, 'utf8') });
  await page.waitForTimeout(1000);
  const f = modern ? 'modern (webOS 25)' : 'legacy (webOS 3)';
  const n = (s) => `${f}: ${s}`;

  t(n('loads without a page error'), errors.length === 0, errors.slice(0, 3).join(' || '));
  const hooked = await page.evaluate(() => ({
    parse: JSON.parse.toString().indexOf('native code') === -1,
    stringify: JSON.stringify.toString().indexOf('native code') === -1
  }));
  t(n('JSON.parse and JSON.stringify hooked'), hooked.parse && hooked.stringify, JSON.stringify(hooked));

  // The bundle's stylesheet, applied by the engine.
  const css = await page.evaluate(() => {
    const sheet = [...document.querySelectorAll('style')].find((s) => s.textContent.indexOf('.foxtended-notification-container') !== -1);
    return { found: !!sheet, rules: sheet && sheet.sheet ? sheet.sheet.cssRules.length : 0 };
  });
  t(n('the stylesheet is parsed by the engine'), css.found && css.rules > 50, JSON.stringify(css));

  // Video Zoom, Fill: the video gets object-fit: cover, except on Shorts.
  const zoom = await page.evaluate(() => {
    const box = document.createElement('div');
    box.className = 'html5-video-player';
    const v = document.createElement('video');
    v.className = 'video-stream html5-main-video';
    box.appendChild(v);
    document.body.appendChild(box);
    const fit = getComputedStyle(v).objectFit;
    document.documentElement.classList.add('foxtended-video-fill');
    const fill = getComputedStyle(v).objectFit;
    const page = document.body.className;
    document.body.className = 'WEB_PAGE_TYPE_SHORTS';
    const shorts = getComputedStyle(v).objectFit;
    document.body.className = page;
    document.documentElement.classList.remove('foxtended-video-fill');
    box.remove();
    return { fit, fill, shorts };
  });
  t(n('Video Zoom: Fill crops the video, not on Shorts'),
    zoom.fit !== 'cover' && zoom.fill === 'cover' && zoom.shorts !== 'cover', JSON.stringify(zoom));

  // Show Remaining Time: the duration's ::before shows the text of our
  // attribute, and nothing without it.
  const remaining = await page.evaluate(() => {
    const label = document.createElement('div');
    label.setAttribute('idomkey', 'time-label');
    const duration = document.createElement('span');
    duration.setAttribute('idomkey', 'duration');
    duration.textContent = '1:23:45';
    label.appendChild(duration);
    document.body.appendChild(label);
    const before = () => getComputedStyle(duration, '::before').content;
    const none = before();
    duration.setAttribute('data-foxtended-remaining', '-41:58 · ends 21:45');
    const shown = before();
    label.remove();
    return { none, shown };
  });
  t(n('Show Remaining Time: the ::before shows the attribute\'s text, nothing without it'),
    (remaining.none === 'none' || remaining.none === 'normal') && remaining.shown === '"-41:58 · ends 21:45"',
    JSON.stringify(remaining));

  // Thumbnail Size: the class and the scale on <html> zoom a browse page's list
  // and widen it to fill the screen.
  const tiles = await page.evaluate(() => {
    const root = document.documentElement;
    document.body.classList.add('WEB_PAGE_TYPE_BROWSE');
    const section = document.createElement('ytlr-section-list-renderer');
    const list = document.createElement('yt-virtual-list');
    section.appendChild(list);
    document.body.appendChild(section);
    try {
      const before = getComputedStyle(list).zoom;
      root.classList.add('foxtended-tile-size');
      root.style.setProperty('--foxtended-thumb-scale', '0.6');
      const cs = getComputedStyle(list);
      // As on a signed-in Home or the Library: the list starts at the top of the
      // screen and is as high as the screen. Zoomed, it must still reach the
      // bottom edge, or the rows below are cut.
      section.style.cssText = 'position:fixed;top:0;left:0';
      list.style.cssText = 'display:block;overflow:hidden;height:' + window.innerHeight + 'px';
      const bottom = list.getBoundingClientRect().bottom;
      return { before, zoom: cs.zoom, width: parseFloat(cs.width), vw: window.innerWidth, bottom, vh: window.innerHeight };
    } finally {
      root.classList.remove('foxtended-tile-size');
      root.style.removeProperty('--foxtended-thumb-scale');
      document.body.classList.remove('WEB_PAGE_TYPE_BROWSE');
      section.remove();
    }
  });
  t(n('Thumbnail Size: the browse list is zoomed and widened to fill the screen'),
    tiles.before === '1' && tiles.zoom === '0.6' && Math.abs(tiles.width - tiles.vw / 0.6) < 1, JSON.stringify(tiles));
  t(n('Thumbnail Size: a list starting at the top of the screen still reaches its bottom edge'),
    tiles.bottom >= tiles.vh - 1, JSON.stringify(tiles));

  // Thumbnail Text Size: the tile's text is zoomed back to its size at 100%.
  const text = await page.evaluate(() => {
    const root = document.documentElement;
    document.body.classList.add('WEB_PAGE_TYPE_BROWSE');
    const section = document.createElement('ytlr-section-list-renderer');
    const list = section.appendChild(document.createElement('yt-virtual-list'));
    const row = list.appendChild(document.createElement('ytlr-horizontal-list-renderer'));
    const meta = row.appendChild(document.createElement('yt-virtual-list')).appendChild(document.createElement('ytlr-tile-metadata-renderer'));
    // YouTube gives a lockup and its text the same width, in rem.
    const tile = row.appendChild(document.createElement('yt-lockup-view-model'));
    tile.style.cssText = 'display:block;width:200px';
    const lockup = tile.appendChild(document.createElement('yt-lockup-metadata-view-model'));
    lockup.style.cssText = 'display:block;width:200px';
    const inCluster = list.appendChild(document.createElement('ytlr-cluster-shelf-renderer'))
      .appendChild(document.createElement('yt-lockup-metadata-view-model'));
    document.body.appendChild(section);
    try {
      root.classList.add('foxtended-tile-size');
      root.style.setProperty('--foxtended-thumb-scale', '0.8');
      const scaled = getComputedStyle(meta).zoom;
      root.classList.add('foxtended-tile-text-full');
      const full = getComputedStyle(meta).zoom;
      root.style.setProperty('--foxtended-thumb-scale', '0.6');
      const below = -parseFloat(getComputedStyle(meta.parentElement).clipPath.split(' ')[2]) / parseFloat(getComputedStyle(root).fontSize);
      root.style.setProperty('--foxtended-thumb-scale', '0.8');
      return {
        scaled, full, below, cluster: getComputedStyle(inCluster).zoom,
        over: lockup.getBoundingClientRect().width - tile.getBoundingClientRect().width
      };
    } finally {
      root.classList.remove('foxtended-tile-size', 'foxtended-tile-text-full');
      root.style.removeProperty('--foxtended-thumb-scale');
      document.body.classList.remove('WEB_PAGE_TYPE_BROWSE');
      section.remove();
    }
  });
  t(n('Thumbnail Text Size: Full Size undoes the zoom on a tile\'s text'), text.scaled === '1' && text.full === '1.25', JSON.stringify(text));
  t(n('...no wider than its tile, and a search cluster\'s text stays scaled'), text.over < 1 && text.cluster === '1', JSON.stringify(text));

  // At 60% the text (7.125rem and 0.6rem above it) reaches 5.15rem further down.
  t(n('...and the row does not cut its last line, the badges, at 60%'), text.below >= 5.15, JSON.stringify(text));

  // The same on the screen: a shelf, its list and its row, all cut at the
  // height of a tile at YouTube's size, and a badge on the last line.
  const badge = await page.evaluate(() => {
    const root = document.documentElement;
    const rem = parseFloat(getComputedStyle(root).fontSize);
    const make = (tag, css, parent) => {
      const el = document.createElement(tag);
      el.style.cssText = css;
      return parent ? parent.appendChild(el) : el;
    };
    const cut = 'display:block;overflow:hidden;height:17.725rem';
    document.body.classList.add('WEB_PAGE_TYPE_BROWSE');
    const section = make('ytlr-section-list-renderer', 'position:fixed;top:0;left:0;z-index:2147483647');
    const list = make('yt-virtual-list', 'display:block', section);
    const row = make('yt-virtual-list', cut, make('ytlr-horizontal-list-renderer', cut, make('ytlr-shelf-renderer', cut, list)));
    const tile = make('div', 'width:20rem;padding-top:10rem;transform:translateX(6.5rem)', row);
    const meta = make('ytlr-tile-metadata-renderer', 'display:block;position:relative;top:0.6rem;height:7.125rem', tile);
    const last = make('div', 'position:absolute;bottom:0;left:0;width:5rem;height:1rem', meta);
    document.body.appendChild(section);
    try {
      root.classList.add('foxtended-tile-size', 'foxtended-tile-text-full');
      root.style.setProperty('--foxtended-thumb-scale', '0.6');
      // The picture at 60% (6rem), then the text at 100%: 0.6rem and 7.125rem.
      const el = document.elementFromPoint(8 * rem, (6 + 0.6 + 7.125 - 0.2) * rem);
      return { seen: el === last, hit: el && el.tagName };
    } finally {
      root.classList.remove('foxtended-tile-size', 'foxtended-tile-text-full');
      root.style.removeProperty('--foxtended-thumb-scale');
      document.body.classList.remove('WEB_PAGE_TYPE_BROWSE');
      section.remove();
    }
  });
  t(n('...the badge on a tile\'s last line is on the screen at 60%'), badge.seen, JSON.stringify(badge));

  // Max Thumbnail Quality: until a better picture is found a tile gets YouTube's
  // 4:3 one, the 16:9 picture between black bars. In a lockup's 16:9 box both
  // bars must be cropped off, not squeezed in.
  const bars = await page.evaluate(() => {
    const image = document.createElement('yt-lockup-view-model').appendChild(document.createElement('image'));
    const sheet = document.head.appendChild(document.createElement('style'));
    sheet.textContent = 'image { background-size: 100% 100%; background-position: 0 0 }';
    document.body.appendChild(image.parentElement);
    const crop = (name) => {
      image.style.backgroundImage = 'url("https://i.ytimg.com/vi/aaaaaaaaaaa/' + name + '.jpg")';
      const style = getComputedStyle(image);
      return style.backgroundSize + ' ' + style.backgroundPosition;
    };
    const seen = { hq: crop('hqdefault'), sd: crop('sddefault') };
    image.parentElement.remove();
    sheet.remove();
    return seen;
  });
  t(n('Max Thumbnail Quality: a 4:3 picture in a search result is cropped to its tile, not squashed'),
    bars.hq === 'cover 50% 50%' && bars.sd === 'cover 50% 50%', JSON.stringify(bars));

  // Signed out, a search with one row has a plain box where the list would be.
  const plain = await page.evaluate(() => {
    const root = document.documentElement;
    document.body.classList.add('WEB_PAGE_TYPE_SEARCH');
    const section = document.createElement('ytlr-section-list-renderer');
    const box = document.createElement('div');
    section.appendChild(box);
    document.body.appendChild(section);
    try {
      root.classList.add('foxtended-tile-size');
      root.style.setProperty('--foxtended-thumb-scale', '0.6');
      return getComputedStyle(box).zoom;
    } finally {
      root.classList.remove('foxtended-tile-size');
      root.style.removeProperty('--foxtended-thumb-scale');
      document.body.classList.remove('WEB_PAGE_TYPE_SEARCH');
      section.remove();
    }
  });
  t(n('Thumbnail Size: a search page without a vertical list is zoomed too'), plain === '0.6', plain);

  // The clock: see-through dark grey, white text; the faint box with OLED-Care.
  const clock = await page.evaluate(() => {
    const el = document.createElement('div');
    el.className = 'webOs-watch';
    const box = document.createElement('span');
    box.className = 'foxtended-clock-box';
    box.textContent = '12:00';
    el.appendChild(box);
    document.body.appendChild(el);
    const cs = getComputedStyle(box);
    const out = { bg: cs.backgroundColor, color: cs.color };
    document.documentElement.classList.add('oled-theme-active');
    out.oled = getComputedStyle(box).backgroundColor;
    document.documentElement.classList.remove('oled-theme-active');
    el.classList.add('foxtended-clock-faint');
    out.faint = getComputedStyle(box).backgroundColor;
    el.classList.remove('foxtended-clock-faint');
    el.classList.add('foxtended-clock-left');
    out.left = getComputedStyle(el).left;
    out.right = getComputedStyle(el).right;
    el.remove();
    return out;
  });
  t(n('the clock has the see-through dark grey box, the old one with OLED-Care or Faint'),
    clock.bg === 'rgba(40, 40, 40, 0.8)' && clock.color === 'rgb(255, 255, 255)' &&
    clock.oled === 'rgba(15, 15, 15, 0.3)' && clock.faint === 'rgba(15, 15, 15, 0.3)', JSON.stringify(clock));
  t(n('on a playlist page the clock sits on the left'), clock.left === '0px' && clock.right !== '0px', JSON.stringify(clock));

  // YouTube focuses a list as soon as it shows it, and focus() on what is still hidden is lost.
  const stuck = await page.evaluate(async () => {
    document.documentElement.classList.add('foxtended-no-animations');
    const app = document.body.appendChild(document.createElement('ytlr-app'));
    const panel = app.appendChild(document.createElement('div'));
    panel.style.visibility = 'hidden';
    let inner = panel;
    for (let i = 0; i < 6; i++) inner = inner.appendChild(document.createElement('div'));
    inner.tabIndex = 0;
    // Drawn hidden first.
    await new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); });
    const end = new Promise((r) => { app.addEventListener('transitionend', (e) => r(e.propertyName)); setTimeout(r, 5000, 'none'); });
    panel.style.visibility = 'visible';
    panel.style.transform = 'translateX(9px)';
    inner.focus();
    const out = { focused: document.activeElement === inner };
    out.ended = await end;
    app.remove();
    document.documentElement.classList.remove('foxtended-no-animations');
    return out;
  });
  t(n('Animations off: a list just shown takes the focus, and YouTube still hears a move end'),
    stuck.focused && stuck.ended === 'transform', JSON.stringify(stuck));

  // Show Video Quality's tag: dark grey and rounded, light grey with OLED-Care.
  const qtag = await page.evaluate(() => {
    const tray = document.createElement('ytlr-video-title-tray');
    const line = document.createElement('ytlr-video-metadata-line');
    tray.appendChild(line);
    document.body.appendChild(tray);
    const read = () => { const cs = getComputedStyle(line, '::after'); return cs.backgroundColor + ' ' + cs.borderTopLeftRadius; };
    const out = { normal: read() };
    document.documentElement.classList.add('oled-theme-active');
    out.oled = read();
    document.documentElement.classList.remove('oled-theme-active');
    tray.remove();
    return out;
  });
  t(n('the quality tag is dark grey and rounded, light grey with OLED-Care'),
    qtag.normal === 'rgba(40, 40, 40, 0.8) 8px' && qtag.oled.indexOf('rgba(255, 255, 255, 0.2) ') === 0, JSON.stringify(qtag));

  // The label of an all-ad video stands in the title, which has a shadow of its own in YouTube's page.
  const labelled = await page.evaluate(() => {
    const tray = document.body.appendChild(document.createElement('ytlr-video-title-tray'));
    const title = tray.appendChild(document.createElement('div'));
    title.setAttribute('idomkey', 'title-text');
    title.style.textShadow = 'rgb(0, 0, 0) 0px 2px 4px';
    const out = [null, '::before'].map((part) => getComputedStyle(title, part).textShadow);
    tray.remove();
    return out;
  });
  t(n('the word on the label of an all-ad video has no shadow, the title keeps its own'), labelled.join(' / ') === 'rgb(0, 0, 0) 0px 2px 4px / none', labelled.join(' / '));

  // The live chat, with YouTube's own rules after the bundle's, as on its page: two messages, the newer one last.
  const chat = await page.evaluate(() => {
    const root = document.documentElement;
    const siteStyle = document.head.appendChild(document.createElement('style'));
    siteStyle.textContent = 'html{font-size:24px}ytlr-watch-default{display:block;position:absolute;top:0;left:0;width:100%;height:100%}' +
      '.DEPcRc{bottom:0;display:block;height:100%;position:absolute;right:0;width:21.875rem}.MXXtDf{bottom:0;overflow:hidden;position:absolute;top:0;width:100%}' +
      '.JjIq5d{bottom:-1rem;margin:2.75rem 4rem 2.75rem 3rem;position:absolute;width:14.875rem}.ghHSZe{position:absolute}' +
      '.SoC2id{display:block;background-color:#060606;height:4rem;width:10rem}.GdyuCd{display:block;background-color:transparent}.app-quality-root .SoC2id{background-color:#0f0f0f}';
    const watch = document.querySelector('ytlr-app').appendChild(document.createElement('ytlr-watch-default'));
    watch.tabIndex = -1;
    watch.innerHTML = '<ytlr-live-chat class="DEPcRc" tabindex="-1"><div class="MXXtDf"><div class="JjIq5d">' +
      '<ytlr-live-chat-text-message-renderer class="ghHSZe SoC2id" style="transform:translateY(-10rem)"></ytlr-live-chat-text-message-renderer>' +
      '<ytlr-live-chat-client-message class="ghHSZe SoC2id" style="transform:translateY(-5rem)"></ytlr-live-chat-client-message>' +
      '<ytlr-live-chat-paid-message-renderer class="ghHSZe GdyuCd"></ytlr-live-chat-paid-message-renderer></div></div></ytlr-live-chat><button>Pause</button>';
    const list = watch.firstChild, [text, client, paid] = watch.querySelectorAll('.ghHSZe');
    const held = document.activeElement;
    const place = () => [list.firstChild, text, client].map((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round).join(' '); }).join(' | ');
    const fills = () => [text, client, paid].map((el) => getComputedStyle(el).backgroundColor).join(' ');
    const seen = () => getComputedStyle(text).visibility;
    const withClasses = (names, what) => {
      const own = root.className;
      root.className = [own].concat(names.map((c) => 'foxtended-chat-' + c)).join(' ');
      const got = what();
      root.className = own;
      return got;
    };
    const got = { own: place(), ownFills: fills() };
    for (const names of ['left', '80', '65', 'left 80', 'left 65', 'faint']) got[names] = withClasses(names.split(' '), place);
    got.faintFills = withClasses(['faint'], fills);
    // Where the focus is: the video, the chat, a button of the player's bar, the video again. YouTube marks what has it.
    const walk = () => [watch, list, watch.lastChild, watch].map((el) => {
      list.classList.toggle('zylon-focus', el === list);
      el.focus();
      return `${document.activeElement === el ? '' : 'no focus, '}${seen()}`;
    }).join();
    got.ownSeen = walk();
    got.leftSeen = withClasses(['left'], walk);
    got.smallSeen = withClasses(['80', 'faint'], walk);
    // Beside a smaller video YouTube gives the chat its size and place.
    list.style.cssText = 'height:600px;right:40px;width:400px';
    watch.lastChild.focus();
    const squeezed = () => place() + ' ' + seen();
    got.besideOwn = squeezed();
    got.beside = withClasses(['left', '80'], squeezed);
    if (held && held.focus) held.focus();
    watch.remove();
    siteStyle.remove();
    return got;
  });
  const chatIs = (what, got, want) => t(n('live chat, ' + what), got === want, `${got}, not ${want}`);
  chatIs('nothing picked: where YouTube puts it', chat.own, '1395 0 1920 1080 | 1467 798 1707 894 | 1467 918 1707 1014');
  chatIs('Left: as far from the left edge as it was from the right, at the same height', chat.left, '24 0 549 1080 | 96 798 336 894 | 96 918 336 1014');
  // The list is as high as the screen at every size: the older messages leave at its top.
  chatIs('80%: smaller towards the lower right corner', chat['80'], '1481 -8 1901 1072 | 1538 846 1730 923 | 1538 942 1730 1019');
  chatIs('65%: smaller still', chat['65'], '1545 -16 1886 1065 | 1592 882 1748 944 | 1592 960 1748 1022');
  chatIs('80% on the left: towards the lower left corner', chat['left 80'], '38 -8 458 1072 | 96 846 288 923 | 96 942 288 1019');
  chatIs('65% on the left', chat['left 65'], '49 -16 390 1065 | 96 882 252 944 | 96 960 252 1022');
  chatIs('Faint: it stays where it was', chat.faint, chat.own);
  chatIs('Faint: the boxes let the video through, a paid message keeps its colours', `${chat.ownFills} > ${chat.faintFills}`,
    'rgb(6, 6, 6) rgb(6, 6, 6) rgba(0, 0, 0, 0) > rgba(6, 6, 6, 0.55) rgba(6, 6, 6, 0.55) rgba(0, 0, 0, 0)');
  chatIs('Left: gone while a button of the bar has the focus, back with the video', chat.leftSeen, 'visible,visible,hidden,visible');
  chatIs('on the right it is always there', `${chat.ownSeen} ${chat.smallSeen}`, 'visible,visible,visible,visible visible,visible,visible,visible');
  chatIs('beside a smaller video: as YouTube draws it, on any choice', chat.beside, '1480 480 1880 1080 | 1552 798 1792 894 | 1552 918 1792 1014 visible');
  chatIs('...which is what it does without one', chat.besideOwn, chat.beside);

  // The wheel over the settings panel never reaches YouTube's listener on
  // document, which turns each notch into an arrow key. The events must stay
  // uncanceled: a preventDefault would stop the page under the pointer from
  // scrolling.
  const wheel = await page.evaluate(() => {
    const seen = [];
    const listen = (e) => seen.push(e.target.id);
    document.addEventListener('wheel', listen);
    const panel = document.createElement('div');
    panel.className = 'foxtended-ui-container';
    panel.innerHTML = '<div id="in-panel"></div>';
    const outside = document.createElement('div');
    outside.id = 'outside';
    document.body.append(panel, outside);
    const uncanceled = ['in-panel', 'outside'].map((id) => document.getElementById(id).dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 })));
    document.removeEventListener('wheel', listen);
    panel.remove();
    outside.remove();
    return { seen, uncanceled };
  });
  t(n('the wheel over the settings panel does not reach YouTube'),
    wheel.seen.length === 1 && wheel.seen[0] === 'outside' && wheel.uncanceled.every(Boolean), JSON.stringify(wheel));

  // Stats for nerds opened from YouTube's gear menu: outside the player, under
  // .iLKnN, with YouTube's near-black box. It is grey and rounded too; OLED-Care
  // keeps it black.
  const sfn = await page.evaluate(() => {
    const yt = document.createElement('style');
    yt.textContent = '.iLKnN .html5-video-info-panel { background-color: rgb(3, 3, 3); position: absolute; }';
    document.head.appendChild(yt);
    const host = document.createElement('div');
    host.className = 'ExC9Fb iLKnN';
    const panel = document.createElement('div');
    panel.className = 'html5-video-info-panel ytp-sfn';
    host.appendChild(panel);
    document.body.appendChild(host);
    const cs = getComputedStyle(panel);
    const out = { bg: cs.backgroundColor, radius: cs.borderRadius };
    document.documentElement.classList.add('oled-theme-active');
    out.oled = getComputedStyle(panel).backgroundColor;
    document.documentElement.classList.remove('oled-theme-active');
    host.remove();
    yt.remove();
    return out;
  });
  t(n('Stats for nerds from the gear menu: grey and rounded, black with OLED-Care'),
    sfn.bg === 'rgba(40, 40, 40, 0.8)' && sfn.radius !== '0px' && sfn.oled === 'rgb(3, 3, 3)', JSON.stringify(sfn));

  // Remove Black Text Boxes takes YouTube's memory saving class off <body>. The near-black layer over a
  // page's background must stay off, as under the class, and so must the near-black fill of the playlist row
  // whose preview plays. YouTube's rules come after the bundle's, as on its page.
  const layer = await page.evaluate(async () => {
    const yt = document.createElement('style');
    yt.textContent = '.Vdm04.YW4uOd::before, .Vdm04.K0BWPd::before { background: rgb(3, 3, 3); position: absolute; content: ""; display: inline-block; height: 100%; width: 100%; }' +
      '.app-quality-root .Vdm04.YW4uOd::before, .app-quality-root .Vdm04.K0BWPd::before { background: none; }' +
      '.Y4ss9b { background-color: rgb(6, 6, 6); } .app-quality-root .Y4ss9b { background-color: transparent; }';
    document.head.appendChild(yt);
    const pages = ['YW4uOd', 'K0BWPd'].map((c) => {
      const el = document.createElement('ytlr-surface-page');
      el.className = c + ' Vdm04';
      document.body.appendChild(el);
      return el;
    });
    const overlay = document.createElement('ytlr-now-playing-overlay');
    overlay.className = 'Y4ss9b';
    pages.push(overlay);
    document.body.appendChild(overlay);
    const bgOf = (el) => getComputedStyle(el, el === overlay ? null : '::before').backgroundColor;
    document.body.classList.add('app-quality-root');
    await new Promise((r) => setTimeout(r, 50));
    const out = {
      classOff: !document.body.classList.contains('app-quality-root'),
      layers: pages.map(bgOf)
    };
    // Control: without the mark on <html>, YouTube's layer is there.
    const root = document.documentElement;
    const marked = root.classList.contains('foxtended-quality-stripped');
    root.classList.remove('foxtended-quality-stripped');
    out.unmarked = pages.map(bgOf);
    if (marked) root.classList.add('foxtended-quality-stripped');
    pages.forEach((el) => { el.remove(); });
    yt.remove();
    return out;
  });
  t(n('Remove Black Text Boxes: no black layer over the background of a playlist page or a playing row'),
    layer.classOff && layer.layers.every((c) => c === 'rgba(0, 0, 0, 0)') &&
    layer.unmarked.join() === 'rgb(3, 3, 3),rgb(3, 3, 3),rgb(6, 6, 6)', JSON.stringify(layer));

  // The now-playing equalizer: YouTube's keyframes move the bars while the
  // video plays (WqyNac on ytlr-equalizer), and not while it is paused. Pausing
  // takes WqyNac off and keeps FKJMbd, so a rule keyed to FKJMbd would keep
  // them moving.
  const eq = await page.evaluate(async () => {
    const yt = document.createElement('style');
    yt.textContent = [1, 2, 3].map((i) => '@keyframes yt-equalizer-bar' + i + '-scale { from { transform: scaleY(0.2); } to { transform: scaleY(1); } }').join('');
    document.head.appendChild(yt);
    const host = document.createElement('ytlr-equalizer');
    for (let i = 0; i < 3; i++) host.appendChild(document.createElement('div'));
    document.body.appendChild(host);
    const read = () => [...host.children].map((b) => {
      const cs = getComputedStyle(b);
      return { name: cs.animationName, duration: cs.animationDuration, count: cs.animationIterationCount, state: cs.animationPlayState, transform: cs.transform };
    });
    const paused = read();
    host.className = 'WqyNac FKJMbd';
    const playing = read();
    // Frame by frame until every bar moved: one sample could hit the same
    // phase.
    let later = playing;
    const start = performance.now();
    while (performance.now() - start < 2000) {
      await new Promise((r) => window.requestAnimationFrame(r));
      later = read();
      if (later.every((b, i) => b.transform !== playing[i].transform)) break;
    }
    host.className = 'FKJMbd';
    const stopped = read();
    host.remove();
    yt.remove();
    return { paused, playing, later, stopped };
  });
  t(n('the playlist equalizer bars move while the video plays'),
    eq.playing.map((b) => b.name).join() === 'yt-equalizer-bar1-scale,yt-equalizer-bar2-scale,yt-equalizer-bar3-scale' &&
    eq.playing.every((b) => b.duration === '1s' && b.count === 'infinite' && b.state === 'running') &&
    eq.later.every((b, i) => b.transform !== eq.playing[i].transform) &&
    eq.paused.every((b) => b.name === 'none') && eq.stopped.every((b) => b.name === 'none'), JSON.stringify(eq));

  // The bars end on one pixel row in every frame. YouTube sizes them in rem
  // that fall between pixels on a 1080p screen, and a moving, scaled bar is
  // drawn rounded, so one would end a row above the others.
  const levelEq = await page.evaluate(() => {
    const root = document.documentElement;
    const oldSize = root.style.fontSize;
    root.style.fontSize = '24px';
    const yt = document.createElement('style');
    yt.textContent = [1, 2, 3].map((i) => '@keyframes yt-equalizer-bar' + i + '-scale { from { transform: scaleY(0.4); } to { transform: scaleY(1); } }').join('') +
      '.foxtended-eq-test { position: fixed; left: 100px; top: 100px; z-index: 2147483647; background: rgb(40, 40, 40); }' +
      '.FKJMbd { display: block; width: 1.5rem; height: 1.5rem; position: relative; }' +
      '.GtfJae { position: absolute; bottom: 0.3125rem; width: 0.125rem; background-color: rgb(241, 241, 241); transform-origin: center bottom; }' +
      '.Me2yUe { height: 0.291375rem; left: 0.3125rem; } .HV5sy { height: 0.762125rem; left: 0.6875rem; } .fI4Iac { height: 0.4375rem; left: 1.0625rem; }';
    document.head.appendChild(yt);
    const host = document.createElement('ytlr-equalizer');
    host.className = 'WqyNac FKJMbd foxtended-eq-test';
    for (const c of ['Me2yUe', 'HV5sy', 'fI4Iac']) {
      const bar = document.createElement('div');
      bar.className = 'GtfJae ' + c;
      host.appendChild(bar);
    }
    document.body.appendChild(host);
    window.__foxtendedEqTest = { yt, host, oldSize };
    return host.getBoundingClientRect().toJSON();
  });
  const eqBottoms = [];
  for (let i = 0; i < 8; i++) {
    const png = await page.screenshot({ clip: { x: levelEq.x, y: levelEq.y, width: 36, height: 36 } });
    eqBottoms.push(await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = 36;
      c.height = 36;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0);
      // The middle column of each bar (left 7.5, 16.5 and 25.5 px, 3 px wide).
      return [9, 18, 27].map((col) => {
        let low = -1;
        for (let y = 0; y < 36; y++) if (x.getImageData(col, y, 1, 1).data[0] > 128) low = y;
        return low;
      });
    }, png.toString('base64')));
    await page.waitForTimeout(97);
  }
  await page.evaluate(() => {
    const s = window.__foxtendedEqTest;
    s.host.remove();
    s.yt.remove();
    document.documentElement.style.fontSize = s.oldSize;
    delete window.__foxtendedEqTest;
  });
  t(n('the playlist equalizer bars end on one row'),
    eqBottoms.every((b) => b[0] > 0 && b[0] === b[1] && b[1] === b[2]), JSON.stringify(eqBottoms));

  // The settings, opened with a trusted press of the green key (404).
  const cdp = await context.newCDPSession(page);
  const remoteKey = async (code, key) => {
    for (const type of ['rawKeyDown', 'keyUp']) {
      await cdp.send('Input.dispatchKeyEvent', { type, key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
    }
  };
  await remoteKey(404, 'ColorF1Green');
  await page.waitForTimeout(300);
  const panel = await page.evaluate(() => {
    const el = document.querySelector('.foxtended-ui-container');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const active = document.activeElement;
    return {
      w: r.width, h: r.height, left: r.left, top: r.top, position: cs.position,
      display: cs.display, visibility: cs.visibility, focusInside: !!active && el.contains(active),
      focusTag: active && active.tagName
    };
  });
  t(n('the green key opens the settings'), !!panel);
  if (panel) {
    t(n('the settings are laid out on screen'), panel.w > 300 && panel.h > 300 && panel.left >= 0 && panel.top >= 0 &&
      panel.left + panel.w <= 1920 && panel.top + panel.h <= 1080 && panel.display !== 'none' && panel.visibility !== 'hidden',
    JSON.stringify(panel));
    t(n('the settings have the focus'), panel.focusInside, panel.focusTag);
    // Real arrow key presses: down the topics, then down the rows of a long one. The list moves by
    // a transform, as YouTube resets the scroll position of what it did not scroll.
    const seen = () => page.evaluate(() => {
      const el = document.querySelector('.foxtended-ui-container');
      const list = el.querySelector('[data-ref="list"]').getBoundingClientRect();
      const lit = el.querySelector('.focus');
      const r = lit.getBoundingClientRect();
      return {
        text: lit.textContent.slice(0, 40), topic: el.querySelector('.cat.on').textContent, inside: el.contains(document.activeElement),
        overflow: el.querySelector('[data-ref="rail"]').offsetHeight > el.querySelector('[data-ref="list"]').offsetHeight,
        moved: el.querySelector('[data-ref="rail"]').style.transform, inView: r.top >= list.top - 1 && r.bottom <= list.bottom + 1
      };
    });
    // The Skip button of a part is not to be pressed through the settings, which have the whole screen.
    const overSkip = await page.evaluate(() => {
      const skip = document.createElement('div');
      skip.className = 'foxtended-sb-skip-button';
      skip.textContent = 'Skip';
      document.body.appendChild(skip);
      const r = skip.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const on = { width: r.width, hit: !!hit && !!hit.closest('.foxtended-ui-container') };
      skip.className = 'webOs-watch';
      on.clock = getComputedStyle(skip).visibility;
      skip.remove();
      return on;
    });
    t(n('the settings lie over the Skip button, and the clock is hidden'), overSkip.width > 0 && overSkip.hit && overSkip.clock === 'hidden', JSON.stringify(overSkip));
    const before = await seen();
    await page.keyboard.press('ArrowDown');
    const after = await seen();
    t(n('the down arrow goes to the next topic'), after.inside && after.topic !== before.topic, `${before.topic} -> ${after.topic}`);
    await page.keyboard.press('ArrowRight');
    const first = await seen();
    for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(500); // the list glides
    const deep = await seen();
    t(n('Down takes a long list along, the chosen row in full view'),
      deep.overflow && deep.text !== first.text && /translateY\(-[1-9]/.test(deep.moved) && deep.inView && deep.inside, JSON.stringify(deep));
    // Another topic is there at once: its list does not glide in from where the last one stood.
    const off = await page.evaluate(() => {
      const el = document.querySelector('.foxtended-ui-container');
      const top = (name) => el.querySelector(`[data-ref="${name}"]`).getBoundingClientRect().top;
      const topics = [...el.querySelectorAll('.cat')];
      topics[topics.findIndex((c) => c.classList.contains('on')) + 1].click();
      return Math.round(top('rail') - top('list'));
    });
    t(n('a topic opens with its list at the top, without gliding there'), off === 0, off);
  }

  // The engine's own fetch through the bundle's hook.
  const castWake = await page.evaluate(async () => {
    try { await fetch('/wake_cast_core'); return 'reached'; } catch (e) { return 'rejected: ' + e.message; }
  });
  const other = await page.evaluate(async () => {
    try { const r = await fetch(new Request('/youtubei/v1/browse?probe=1')); return 'reached ' + r.status; } catch (e) { return 'rejected: ' + e.message; }
  });
  if (modern) {
    t(n('the cast block cancels wake_cast_core before it leaves the page'),
      /^rejected/.test(castWake) && !requested.some((u) => /wake_cast_core/.test(u)), castWake);
  } else {
    t(n('no cast block: wake_cast_core goes out'), castWake === 'reached' && requested.some((u) => /wake_cast_core/.test(u)), castWake);
  }
  t(n('a Request object goes through the hook to the network'), other === 'reached 204' &&
    requested.some((u) => /probe=1/.test(u)), other);

  // OLED-Care's rules come into the page when it is first turned on; after that
  // the class alone switches them.
  const oledRules = await page.evaluate(() => {
    const el = document.querySelector('.foxtended-ui-container');
    const row = () => el.querySelector('.row[data-key="enableOledCareMode"]');
    for (let i = 0; i < el.querySelectorAll('.cat').length && !row(); i++) el.querySelectorAll('.cat')[i].click();
    const sheets = () => [...document.querySelectorAll('style')].filter((s) => s.textContent.includes('.oled-theme-active #container')).length;
    const seen = [sheets()];
    const turn = () => { if (!row().classList.contains('focus')) row().click(); row().click(); };
    turn();
    seen.push(document.documentElement.classList.contains('oled-theme-active'), sheets());
    turn();
    seen.push(document.documentElement.classList.contains('oled-theme-active'), sheets());
    return seen.join(' ');
  });
  t(n('OLED-Care brings its rules when it is turned on'), oledRules === '0 true 1 false 1', oledRules);

  // Menus go darker: 15 s after the last key the page and the settings over it are dark, and a real key brings the light.
  const pickDim = (choice) => page.evaluate((i) => {
    const el = document.querySelector('.foxtended-ui-container');
    const row = () => el.querySelector('.row[data-key="dimIdleMenus"]');
    for (let c = 0; c < el.querySelectorAll('.cat').length && !row(); c++) el.querySelectorAll('.cat')[c].click();
    if (!row().classList.contains('focus')) row().click();
    row().click();
    el.querySelectorAll('.opt')[i].click();
  }, choice);
  const dim = () => page.evaluate(() => {
    const el = document.getElementById('foxtended-dim-overlay');
    if (!el || getComputedStyle(el).display === 'none') return 'light';
    const height = (sel) => Number(getComputedStyle(document.querySelector(sel)).zIndex);
    const top = Number(getComputedStyle(el).zIndex);
    return `${getComputedStyle(el).opacity} ${top > height('.foxtended-ui-container')} ${top < height('.foxtended-notification-container')}`;
  });
  await page.evaluate(() => { document.body.classList.add('WEB_PAGE_TYPE_BROWSE'); });
  await pickDim(1);
  await page.keyboard.press('ArrowDown');
  // Well away from the 15 s on both sides, for a busy machine.
  await page.waitForTimeout(11000);
  const nearly = await dim();
  await page.waitForTimeout(6000);
  const dark = await dim();
  await page.keyboard.press('ArrowUp');
  const lit = await dim();
  await pickDim(0);
  await page.evaluate(() => { document.body.classList.remove('WEB_PAGE_TYPE_BROWSE'); });
  t(n('Menus go darker: 15 s after a key the settings are dark, the messages are not, and the next key brings the light'),
    nearly === 'light' && dark === '0.8 true true' && lit === 'light', [nearly, dark, lit].join(' | '));

  // The frame round a Short, with OLED care: out once the remote was left alone.
  const ring = await page.evaluate(() => {
    const root = document.documentElement;
    const was = root.className;
    const el = document.querySelector('ytlr-app').appendChild(document.createElement('ytlr-player-focus-ring'));
    const look = () => `${getComputedStyle(el).visibility} ${getComputedStyle(el).borderTopColor}`;
    root.classList.add('oled-theme-active');
    const seen = [look()];
    root.classList.add('foxtended-frame-out');
    seen.push(look());
    root.className = was;
    el.remove();
    return seen.join(' | ');
  });
  t(n('OLED-Care: the frame round a Short is there, and gone with its class'), ring === 'visible rgb(200, 200, 200) | hidden rgb(200, 200, 200)', ring);

  // Chromium applies the selector specificity that decides which fill wins.
  const previewFill = await page.evaluate(() => {
    const root = document.documentElement;
    const classes = ['oled-theme-active', 'foxtended-pfix-clear'];
    const added = classes.filter((cls) => !root.classList.contains(cls));
    root.classList.add(...added);
    const thumbnail = document.createElement('ytlr-thumbnail-details');
    thumbnail.style.backgroundImage = 'url(thumbnail.png)';
    document.querySelector('ytlr-app').appendChild(thumbnail);
    const background = () => getComputedStyle(thumbnail).backgroundColor;
    const before = background();
    thumbnail.classList.add('foxtended-pfix-cleared');
    const during = background();
    thumbnail.classList.remove('foxtended-pfix-cleared');
    const after = background();
    thumbnail.remove();
    root.classList.remove(...added);
    return { before, during, after };
  });
  t(n('OLED-Care clears the fill for a preview and restores it afterwards'),
    previewFill.before === 'rgb(0, 0, 0)' &&
    previewFill.during === 'rgba(0, 0, 0, 0)' &&
    previewFill.after === 'rgb(0, 0, 0)', JSON.stringify(previewFill));

  // The picture of a Short lies over its video. YouTube's memory saving (app-quality-root) takes it out while the video plays.
  const shortFill = await page.evaluate(() => {
    const root = document.documentElement;
    const added = !root.classList.contains('oled-theme-active');
    if (added) root.classList.add('oled-theme-active');
    const holder = document.querySelector('ytlr-app').appendChild(document.createElement('div'));
    const shorts = holder.appendChild(document.createElement('ytlr-shorts-page'));
    const picture = shorts.appendChild(document.createElement('ytlr-thumbnail-details'));
    picture.style.backgroundImage = 'url(short.png)';
    const fill = () => getComputedStyle(picture).backgroundColor;
    const shown = fill();
    holder.className = 'app-quality-root';
    const saving = fill();
    holder.appendChild(picture);
    const elsewhere = fill();
    holder.remove();
    if (added) root.classList.remove('oled-theme-active');
    return { shown, saving, elsewhere };
  });
  t(n('OLED-Care puts no black over the video of a Short'),
    shortFill.saving === 'rgba(0, 0, 0, 0)' && shortFill.shown === 'rgb(0, 0, 0)' && shortFill.elsewhere === 'rgb(0, 0, 0)', JSON.stringify(shortFill));

  const banner = await page.evaluate(() => {
    const root = document.documentElement;
    const oledClass = 'oled-theme-active';
    const wasEnabled = root.classList.contains(oledClass);
    // A channel backdrop with the grey linear and radial layers YouTube supplies.
    const siteStyle = document.createElement('style');
    siteStyle.textContent = [
      '.Vdm04.awrNff::before {',
      '  content: "";',
      '  background-color: #0f0f0f;',
      '  background-image: linear-gradient(180deg, transparent 38.64%, #0f0f0f 53.65%),',
      '    radial-gradient(180.27% 129.81% at 110% -6.48%, transparent 28.92%, #0f0f0f 57.14%);',
      '}'
    ].join('\n');
    document.head.appendChild(siteStyle);
    const backdrop = document.createElement('div');
    backdrop.className = 'Vdm04 awrNff';
    document.querySelector('ytlr-app').appendChild(backdrop);
    const readBackground = () => {
      const style = getComputedStyle(backdrop, '::before');
      return { color: style.backgroundColor, image: style.backgroundImage };
    };
    root.classList.remove(oledClass);
    const off = readBackground();
    root.classList.add(oledClass);
    const on = readBackground();
    root.classList.toggle(oledClass, wasEnabled);
    backdrop.remove();
    siteStyle.remove();
    return { off, on };
  });
  const hasBannerLayers = ({ color, image }, expectedColor) => {
    const layers = image.split(/,\s*(?=(?:linear|radial)-gradient\()/);
    // Chromium can omit the default 180deg direction when it serializes the layer.
    return color === expectedColor && layers.length === 2 &&
      /^linear-gradient\((?:180deg,\s*)?(?:transparent|rgba\(0, 0, 0, 0\)) 38\.64%,/.test(layers[0]) &&
      layers[0].endsWith(expectedColor + ' 53.65%)') &&
      layers[1].startsWith('radial-gradient(') && layers[1].includes('180.27% 129.81% at 110% -6.48%,') &&
      /, (?:transparent|rgba\(0, 0, 0, 0\)) 28\.92%,/.test(layers[1]) && layers[1].endsWith(expectedColor + ' 57.14%)');
  };
  t(n('channel banner has both grey gradient layers with OLED-Care off'),
    hasBannerLayers(banner.off, 'rgb(15, 15, 15)'), JSON.stringify(banner.off));
  t(n('channel banner has both black gradient layers with OLED-Care on'),
    hasBannerLayers(banner.on, 'rgb(0, 0, 0)'), JSON.stringify(banner.on));

  // Scroll Long Titles, switched on in the settings: 2 s after a tile is focused,
  // the first line of its cut title moves up inside its box, while the box and
  // the channel line below stay where they are.
  const switched = await page.evaluate(() => {
    const el = document.querySelector('.foxtended-ui-container');
    const row = () => el.querySelector('.row[data-key="scrollLongTitles"]');
    for (let i = 0; i < el.querySelectorAll('.cat').length && !row(); i++) el.querySelectorAll('.cat')[i].click();
    const on = () => !!row() && row().querySelector('.tip').textContent === 'On';
    if (row() && !on()) { row().click(); if (!on()) row().click(); }
    return on();
  });
  // The settings, still open from above, closed: they hold the focus.
  const panelOpen = await page.evaluate(() => {
    const el = document.querySelector('.foxtended-ui-container');
    return !!el && el.contains(document.activeElement);
  });
  if (panelOpen) {
    await remoteKey(404, 'ColorF1Green');
    await page.waitForTimeout(300);
  }
  await page.evaluate(() => {
    const tile = document.createElement('yt-lockup-view-model');
    tile.id = 'scroll-tile';
    tile.tabIndex = 0;
    tile.innerHTML = '<yt-lockup-metadata-view-model style="display:block;width:400px">' +
      '<yt-core-attributed-string style="display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;' +
      'overflow:hidden;font:40px/48px sans-serif">A long title that the tile cuts to two lines, though it runs on ' +
      'over five or six lines of text in a box this narrow</yt-core-attributed-string>' +
      '<div class="scroll-channel" style="font:24px/30px sans-serif">A channel</div></yt-lockup-metadata-view-model>';
    document.body.appendChild(tile);
    tile.focus();
  });
  const titleGeometry = () => page.evaluate(() => {
    const title = document.querySelector('#scroll-tile yt-core-attributed-string');
    const range = document.createRange();
    range.selectNodeContents(title);
    const after = getComputedStyle(title, '::after');
    // matrix(a, b, c, d, tx, ty): ty is the move up or down.
    const moved = after.transform === 'none' ? 0 : parseFloat(after.transform.split(',')[5]);
    return {
      line: range.getClientRects()[0].top, box: title.getBoundingClientRect().top,
      height: title.getBoundingClientRect().height, channel: document.querySelector('.scroll-channel').getBoundingClientRect().top,
      moved, copyHeight: parseFloat(after.height) || 0, fullHeight: title.scrollHeight,
      copySame: after.content === JSON.stringify(title.textContent.trim()), ownHidden: getComputedStyle(title).visibility === 'hidden', copyVisible: after.visibility === 'visible'
    };
  });
  const atFocus = await titleGeometry();
  // Polled: the scroll starts 2 s after the focus, later on a slow machine. The
  // first sample that moved must lie between the start and the end, so a copy
  // that jumps to its end fails.
  let scrolling = await titleGeometry();
  let firstMove = scrolling.moved < 0 ? scrolling : null;
  for (let i = 0; i < 40 && scrolling.moved >= -20; i++) {
    await page.waitForTimeout(200);
    scrolling = await titleGeometry();
    if (!firstMove && scrolling.moved < 0) firstMove = scrolling;
  }
  const travel = scrolling.fullHeight - scrolling.height;
  t(n('Scroll Long Titles: the first pass moves, not jumps to the end'),
    !!firstMove && firstMove.moved > -travel + 2, JSON.stringify({ firstMove: firstMove && firstMove.moved, travel }));
  // The title's own text is hidden; a copy in its ::after, as tall as the whole
  // title, moves up with a transform.
  t(n('Scroll Long Titles: the cut title\'s copy moves up in its box'),
    switched && Math.abs(atFocus.line - atFocus.box) < 10 && scrolling.ownHidden && scrolling.copyVisible && scrolling.copySame &&
    scrolling.moved < -20 && scrolling.copyHeight > 96 && Math.abs(scrolling.copyHeight - scrolling.fullHeight) <= 2,
    JSON.stringify({ switched, atFocus, scrolling }));
  t(n('Scroll Long Titles: the box and the channel line stay in place'),
    scrolling.box === atFocus.box && scrolling.height === atFocus.height && scrolling.channel === atFocus.channel,
    JSON.stringify({ atFocus, scrolling }));
  await page.evaluate(() => document.getElementById('scroll-tile').remove());

  t(n('no page error after all of it'), errors.length === 0, errors.slice(0, 3).join(' || '));
  const outside = requested.filter((u) => !/^https:\/\/www\.youtube\.com\//.test(u));
  console.log(`[info] requests answered here: ${requested.length} (${outside.length} to other hosts)`);

  // Last, as the setting stays in the storage the pages share.
  const small = await context.newPage();
  await small.addInitScript(() => { localStorage['foxtended-configuration'] = JSON.stringify({ thumbnailSize: '60' }); });
  await small.goto('https://www.youtube.com/tv');
  await small.addScriptTag({ content: fs.readFileSync(bundlePath, 'utf8') });
  await small.waitForTimeout(1000);
  const applied = await small.evaluate(() => document.documentElement.className);
  t(n('Thumbnail Size: applied at start in an engine whose zoom scales rem sizes'), /\bfoxtended-tile-size\b/.test(applied), applied);

  // A channel page starts its rows at 4rem: the first tile must not be cut.
  // Hit-tested, as engines differ in the box they report for a zoomed element.
  // Signed out, the 4rem is the margin of the row's track instead of the tile's
  // transform.
  const firstTile = (trackCss, tileCss) => small.evaluate(async ([trackCss, tileCss]) => {
    const make = (tag, css, parent) => {
      const el = document.createElement(tag);
      el.style.cssText = css;
      return parent ? parent.appendChild(el) : el;
    };
    document.body.classList.add('WEB_PAGE_TYPE_BROWSE');
    const section = make('ytlr-section-list-renderer', 'position:fixed;top:0;left:0;z-index:2147483647');
    const page = make('yt-virtual-list', 'display:block', section);
    const shelf = make('ytlr-horizontal-list-renderer', 'display:block', make('ytlr-shelf-renderer', 'display:block', page));
    const row = make('yt-virtual-list', 'display:block', shelf);
    const tile = make('div', 'width:20rem;height:10rem;' + tileCss, make('div', trackCss, row));
    row.__instance = { A() { }, props: { size: 80, layout: 'horizontal', items: [1], getSize: () => 20, selectedIndex: 0 } };
    document.body.appendChild(section);
    await new Promise((r) => setTimeout(r, 300));
    const start = 4 * parseFloat(getComputedStyle(document.documentElement).fontSize);
    const hit = (x) => document.elementFromPoint(x, 20) === tile;
    const seen = { start, inset: shelf.parentElement.getAttribute('data-foxtended-inset'), before: hit(start - 2), after: hit(start + 2) };
    section.remove();
    return seen;
  }, [trackCss, tileCss]);
  const moved = await firstTile('', 'transform:translateX(4rem)');
  t(n('Thumbnail Size: a channel row\'s first tile starts at 4rem on the screen, uncut'),
    !moved.before && moved.after, JSON.stringify(moved));
  const margin = await firstTile('margin-left:4rem', '');
  t(n('Thumbnail Size: the same in a row placed by its margin (signed out)'),
    !margin.before && margin.after, JSON.stringify(margin));

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL harness: ' + (e && e.stack || e)); process.exit(1); });
