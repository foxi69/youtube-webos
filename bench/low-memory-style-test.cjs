/**
 * Remove Black Text Boxes (app-quality-fix.js, from NicholasBly/youtube-webos#215):
 * YouTube's low-memory class comes off <body> at start and each time YouTube puts
 * it back; the setting turned off gives it back, and off from the start leaves it
 * alone. OLED-Care's rules for those elements do without the class. Then the shade
 * under the text of a Shorts tile, which that class takes away too: which tiles get
 * ours, and that no rule of ours makes an engine go through a list each time
 * YouTube moves it.
 *
 *   node bench/low-memory-style-test.cjs <bundle> [legacy|modern]
 *
 * `modern`: Chrome 87 instead of Chrome 38; the user agent is webOS 23 on both.
 */
const { createReporter, bootPage, wait, UA, setting } = require('./harness.cjs');

const CLS = 'app-quality-root';
const STRIPPED = 'foxtended-quality-stripped';

function boot(cfg) {
  const { win, errors } = bootPage({
    bodyClass: `WEB_PAGE_TYPE_BROWSE ${CLS}`,
    userAgent: UA.webos23,
    consoleErrors: false,
    config: Object.assign({
      enableAdBlock: false, enableLegacyEmojiFix: false, enableSponsorBlock: false,
      enableReturnYouTubeDislike: false, thumbnailQuality: 'off', enableAutoLogin: false,
      checkForUpdates: false, showWhatsNew: false
    }, cfg),
    // A frame is a 0 ms timer of node's, called without a time.
    raf: (cb) => setTimeout(cb, 0),
    fetch: 'pending'
  });
  const has = () => win.document.body.classList.contains(CLS);
  // On <html> while the class is taken off: yt-fixes.css then keeps the
  // playlist page's background visible.
  const marked = () => win.document.documentElement.classList.contains(STRIPPED);
  // The Remove black text boxes switch.
  const setBox = (on) => setting(win, 'removeLowMemoryStyle').set(on);
  return { win, errors, has, marked, setBox };
}

const { t, run } = createReporter();

run(async () => {
  {
    const { win, errors, has, marked, setBox } = boot({});
    await wait(20);
    t('on by default: the class is off <body> at start', !has());
    t('...and <html> is marked for the playlist background rule', marked());
    t('the page\'s own classes stay', win.document.body.classList.contains('WEB_PAGE_TYPE_BROWSE'));

    // YouTube writes body.className whole on navigation.
    win.document.body.className = `WEB_PAGE_TYPE_WATCH ${CLS}`;
    await wait(20);
    t('a className rewrite with the class loses it again', !has());
    t('and keeps the rest of the rewrite', win.document.body.classList.contains('WEB_PAGE_TYPE_WATCH'));
    win.document.body.classList.add(CLS);
    await wait(20);
    t('a classList.add of it is taken off too', !has());

    t('the setting is on', setting(win, 'removeLowMemoryStyle').checked);
    setBox(false);
    await wait(20);
    t('turned off: YouTube gets its class back', has());
    t('...and <html> is no longer marked', !marked());
    win.document.body.className = `WEB_PAGE_TYPE_BROWSE ${CLS}`;
    await wait(20);
    t('and keeps it after a rewrite', has());
    setBox(true);
    await wait(20);
    t('turned on again: the class goes', !has());
    t('...and <html> is marked again', marked());
    win.document.body.className = `WEB_PAGE_TYPE_BROWSE ${CLS}`;
    await wait(20);
    t('and stays off after a rewrite', !has());
    t('no page errors', errors.length === 0, errors.join(' | '));
  }

  {
    const { win, errors, has, marked } = boot({ removeLowMemoryStyle: false });
    await wait(20);
    t('off from the start: the class stays', has());
    t('off from the start: <html> is not marked', !marked());
    win.document.body.className = 'WEB_PAGE_TYPE_WATCH';
    await wait(20);
    t('and is not put on a body that has none', !has());
    t('off: no page errors', errors.length === 0, errors.join(' | '));
  }

  {
    // OLED-Care's true black and transparent shelf, with the class gone.
    const { win } = boot({ enableOledCareMode: true, videoShelfOpacity: 100 });
    await wait(20);
    win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
    // YouTube's own grey backgrounds, for OLED-Care to override.
    win.document.body.insertAdjacentHTML('beforeend',
      '<style>.DnwJH, .UGcxnc .dxLAmd, .UGcxnc .Dc2Zic .JkDfAc { background-color: rgb(33, 33, 33); }</style>' +
      '<div class="DnwJH"></div><div class="UGcxnc"><div class="dxLAmd"></div>' +
      '<div class="Dc2Zic"><div class="JkDfAc"></div></div></div>');
    const bg = (sel) => win.getComputedStyle(win.document.querySelector(sel)).backgroundColor;
    t('OLED-Care: the element under the player is black without the class',
      /^(?:rgb\(0, 0, 0\)|#000)$/.test(bg('.DnwJH')), bg('.DnwJH'));
    t('OLED-Care: the transparent shelf without the class',
      /rgba\(0, 0, 0, 0\)|transparent/.test(bg('.dxLAmd')), bg('.dxLAmd'));
    t('OLED-Care: the shelf\'s inner backdrop too',
      /rgba\(0, 0, 0, 0\)|transparent/.test(bg('.JkDfAc')), bg('.JkDfAc'));
  }

  // A Shorts tile in YouTube's layouts: the text over the picture, below a
  // picture of the same size, and today's. The low-memory class takes YouTube's
  // own shade away.
  const tile = (cls, height, picture) => `<ytlr-tile-renderer class="${cls}" style="width: 12.75rem; height: ${height}rem;">` +
    `<ytlr-tile-header-renderer class="bel0Db" style="width: 12.75rem; height: ${picture}rem;"></ytlr-tile-header-renderer></ytlr-tile-renderer>`;
  const TILES = tile('xatPkb OypaBd QTvAu', 21.25, 21.25) + tile('xatPkb dMWkKf AIWqqe Silzne', 25, 21.25) + tile('xatPkb LZG1pb Silzne', 25.375, 19.125);
  const OURS = 'linear-gradient(0deg,rgba(0,0,0,0.5),transparent50%)';
  const OLED = 'linear-gradient(transparent50%,rgb(0,0,0)100%)';
  for (const [name, cfg, over, below, today] of [
    ['Shorts', {}, OURS, 'none', 'none'],
    ['Shorts with OLED-Care', { enableOledCareMode: true }, OLED, OLED, OLED]
  ]) {
    const { win, errors } = boot(Object.assign({ removeLowMemoryStyle: false }, cfg));
    await wait(20);
    win.document.head.insertAdjacentHTML('beforeend',
      '<style>.bel0Db { background-image: url("youtube.png"); } .app-quality-root .bel0Db { background-image: none; }</style>');
    win.document.body.insertAdjacentHTML('beforeend', TILES);
    const looks = Array.from(win.document.querySelectorAll('ytlr-tile-header-renderer'),
      (el) => win.getComputedStyle(el).backgroundImage.replace(/\s+/g, ''));
    t(`${name}: the shade under text over the picture`, looks[0] === over, looks[0]);
    t(`${name}: ...and none of ours with the text below it`, looks[1] === below && looks[2] === today, looks.slice(1).join(' ; '));
    // [style] on an element above the one a rule is for: from Chromium 53 on,
    // every write to an inline style restyles all below the element.
    const asking = [];
    const read = (rules) => {
      for (const rule of rules) {
        if (rule.cssRules) read(rule.cssRules);
        for (const sel of (rule.selectorText || '').replace(/"[^"]*"|'[^']*'/g, '""').split(',')) if (sel.includes('[style')) asking.push(sel.trim());
      }
    };
    for (const sheet of win.document.styleSheets) read(sheet.cssRules);
    const above = asking.filter((sel) => /\[style[^\]]*\]\S*[\s>+~]/.test(sel));
    t(`${name}: no rule asks for the inline style of an element above`, asking.length > 4 && above.length === 0, above.join(' ; ') || asking.length);
    t(`${name}: no page errors`, errors.length === 0, errors.join(' | '));
  }
});
