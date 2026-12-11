/**
 * Fix Black Tile Previews (preview-fix.js, #67), end to end in the bundle. On
 * webOS 3-6 a tile preview is YouTube's one player scaled onto the tile under
 * the browse page, and the video is a hole punched down to a hardware plane:
 * whatever paints over the middle of it (on an OLED C9 the browse page's
 * black ytlr-surface-page) hides the picture while the sound plays. Until
 * this test nothing ran the decision itself (which elements paint, which are
 * stacked over the video), nor the undo.
 *
 *   node bench/preview-fix-test.cjs <bundle> [legacy|modern]
 *
 * legacy: the legacy bundle as webOS 3 (no elementsFromPoint: only the
 * surface pages over the video count) and as webOS 6 (elementsFromPoint: the
 * whole stack). modern: the modern bundle as webOS 23, on by default there too.
 *
 * jsdom has no layout: getBoundingClientRect gives each element the rectangle
 * the case sets, and on webOS 6 document.elementsFromPoint returns, topmost
 * first, the elements of a stacking order the case sets whose rectangle holds
 * the point. Colours, images and shadows are inline styles, so jsdom's own
 * getComputedStyle (which applies the bundle's !important rules over them)
 * says what paints.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait } = require('./harness.cjs');

// `modern`: the modern bundle (webOS 22 and newer), in a Chrome 87 environment
// with a webOS 23 user agent, instead of the legacy one in a Chrome 38 one.
const { modern } = flavorFromArgs();
const code = readBundle();

const UA_WEBOS6 = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/79.0.3945.79 Safari/537.36 WebAppManager webOS.TV-2021';
const GREEN = 404;
const CLEARED = 'ytaf-pfix-cleared';
const ON = 'ytaf-pfix-clear';
const TICK = 1150;   // one of the module's 1 s re-checks, and a little more

const { t, run } = createReporter();

const BLACK = 'background-color: rgb(0, 0, 0)';
// The browse page: two tiles in a row; the player, mounted once, under it.
const PAGE = `<!doctype html><html><head></head><body class="WEB_PAGE_TYPE_BROWSE"><ytlr-app id="app" style="${BLACK}">
  <div id="ytlr-player__player-container"><div id="ytlr-player__player-container-player"><video></video></div></div>
  <div id="backdrop" style="${BLACK}"></div>
  <ytlr-surface-page id="browse" style="${BLACK}">
    <div id="tile1" style="background-image: url(tile.png)">
      <img id="thumb1"><div id="shade1" style="box-shadow: 0 0 8px rgb(0, 0, 0)"></div>
      <div id="glass1" style="background-color: rgba(0, 0, 0, 0)"></div>
      <div id="tint1" style="background-color: rgba(0, 0, 0, 0.5)"></div><div id="label1"></div>
    </div>
    <div id="tile2" style="background-image: url(tile.png)"><img id="thumb2"><div id="label2"></div></div>
    <div id="row3" style="background-image: url(tile.png)"><img id="thumb3"></div>
  </ytlr-surface-page>
  <ytlr-surface-page id="clearpage"></ytlr-surface-page>
  <ytlr-surface-page id="side" style="${BLACK}"></ytlr-surface-page>
</ytlr-app></body></html>`;

const box = (left, top, width, height) => ({ left, top, width, height });
const FULL = box(0, 0, 1920, 1080);
const TILE1 = box(80, 180, 520, 300);
const TILE2 = box(640, 180, 520, 300);
const RECTS = {
  app: FULL, 'ytlr-player__player-container': FULL, backdrop: FULL, browse: FULL, clearpage: FULL,
  side: box(1600, 0, 320, 1080),
  tile1: TILE1, thumb1: TILE1, shade1: TILE1, glass1: TILE1, tint1: TILE1, label1: TILE1,
  tile2: TILE2, thumb2: TILE2, label2: TILE2, icon2: TILE2,
  // A playlist row further down, under the first tile.
  row3: box(80, 440, 520, 120), thumb3: box(80, 440, 520, 120)
};
// Topmost first, as the TV would stack them: the tile's own layers, the
// browse page, then the player and what lies under it.
const ORDER = ['label1', 'tint1', 'glass1', 'shade1', 'thumb1', 'tile1', 'label2', 'thumb2', 'tile2', 'thumb3', 'row3',
  'browse', 'clearpage', 'side', 'VIDEO', 'backdrop', 'ytlr-player__player-container-player',
  'ytlr-player__player-container', 'app'];

/** The bundle on the browse page as `webos` (3, 6 or 23), with `cfg` stored. */
function boot(webos, cfg = {}) {
  // webOS 6 runs the legacy bundle too, in the same Chrome 38 environment.
  const { win, doc, errors, evaluate } = bootPage({
    code,
    html: PAGE,
    modern: webos === 23,
    userAgent: webos === 6 ? UA_WEBOS6 : undefined,
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      enableDeArrow: false, thumbnailQuality: 'off', enableAutoLogin: false,
      checkForUpdates: false, showWhatsNew: false
    }, cfg),
    fetch: 'pending',
    evaluate: false
  });

  const video = doc.querySelector('video');
  const state = { playing: false, ended: false, rect: TILE1, order: ORDER.slice(), fromPoint: [] };
  Object.defineProperty(video, 'paused', { configurable: true, get: () => !state.playing });
  Object.defineProperty(video, 'ended', { configurable: true, get: () => state.ended });
  const keyOf = (el) => (el.tagName === 'VIDEO' ? 'VIDEO' : el.id);
  const rectOf = (el) => (keyOf(el) === 'VIDEO' ? state.rect : RECTS[keyOf(el)]) || box(0, 0, 0, 0);
  win.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const r = rectOf(this);
    return { left: r.left, top: r.top, width: r.width, height: r.height, x: r.left, y: r.top,
      right: r.left + r.width, bottom: r.top + r.height };
  };
  if (webos !== 3) {
    // Chrome 43 and newer. What it was called with, and whether the
    // stylesheet that makes pointer-events: none elements count was in.
    doc.elementsFromPoint = (x, y) => {
      const sheets = Array.prototype.map.call(doc.querySelectorAll('style'), (s) => s.textContent);
      state.fromPoint.push({ x, y, all: sheets.indexOf('*{pointer-events:auto!important}') !== -1 });
      const out = [];
      for (const key of state.order) {
        const el = key === 'VIDEO' ? video : doc.getElementById(key);
        if (!el || !el.isConnected) continue;
        const r = rectOf(el);
        if (x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height) out.push(el);
      }
      return out.concat([doc.body, doc.documentElement]);
    };
  }
  evaluate();

  const fire =(type) => video.dispatchEvent(new win.Event(type));
  const env = {
    win, doc, errors, video, state,
    el: (id) => doc.getElementById(id),
    // A preview starting on the tile at `rect`, as YouTube plays it.
    play(rect) { if (rect) state.rect = rect; state.playing = true; state.ended = false; fire('play'); fire('playing'); },
    pause() { state.playing = false; fire('pause'); },
    // The stacking over the video changes. On YouTube's page that comes with a
    // change to the page (a node, a class or a style), which the timed
    // re-checks watch for: one is made here too.
    restack(order) { state.order = order; doc.getElementById('app').classList.toggle('restacked'); },
    // At its end, with paused left false: the module takes ended by itself
    // as the preview over, without counting on paused.
    end() { state.ended = true; fire('ended'); },
    // The ids of the elements the fix has cleared, in page order.
    cleared: () => Array.prototype.map.call(doc.querySelectorAll('.' + CLEARED), keyOf).join(','),
    on: () => doc.documentElement.classList.contains(ON),
    style: (id) => win.getComputedStyle(doc.getElementById(id)),
    async page(type) { doc.body.className = 'WEB_PAGE_TYPE_' + type; await wait(30); },
    openPanel() {
      trustedKey(win, GREEN);
      const tab = Array.prototype.find.call(doc.querySelectorAll('.ytaf-tab-btn'), (b) => b.textContent.trim() === 'UI Tweaks');
      if (tab) tab.click();
      return !!tab;
    },
    // The panel's Fix Black Tile Previews checkbox, or the one of `text` (null when not offered).
    checkbox(text = 'Fix Black Tile Previews') {
      const label = Array.prototype.find.call(doc.querySelectorAll('.ytaf-ui-container label'),
        (l) => l.textContent.trim() === text);
      return label ? label.querySelector('input[type=checkbox]') : null;
    },
    setBox(on, text) {
      const b = env.checkbox(text);
      if (!b) return false;
      b.checked = on;
      b.dispatchEvent(new win.Event('change', { bubbles: true }));
      return true;
    }
  };
  return env;
}

run(async () => {
  if (modern) {
    // ---- webOS 23: on by default, as on webOS 3-6 ----
    {
      const dflt = boot(23);
      await wait(50);
      dflt.play();
      t('webOS 23: on by default: a playing preview is cleared', dflt.on() && dflt.cleared() !== '', dflt.cleared());
      t('webOS 23: ...the panel offers it, checked', dflt.openPanel() && !!dflt.checkbox() && dflt.checkbox().checked);
      // OLED-Care turned on while that preview is being fixed: the page it
      // paints black is cleared at once, not at the 5 s re-check.
      t('webOS 23: ...the page without a colour of its own is not cleared yet', dflt.cleared().indexOf('clearpage') === -1, dflt.cleared());
      t('webOS 23: OLED-Care turned on while it plays', dflt.setBox(true, 'OLED-Care Mode (True Black UI)'));
      t('webOS 23: ...the page OLED-Care blackened is cleared at once',
        dflt.cleared().indexOf('clearpage') !== -1 && dflt.style('clearpage').backgroundColor === 'rgba(0, 0, 0, 0)',
        dflt.cleared() + ' / ' + dflt.style('clearpage').backgroundColor);
      dflt.win.close();
    }
    // ---- webOS 23, turned off but OLED-Care Mode on: its black browse page
    // covers the preview on every TV (NicholasBly/youtube-webos#231), so the
    // fix runs anyway and the panel shows it checked and greyed out ----
    {
      const OLED = 'OLED-Care Mode (True Black UI)';
      const oled = boot(23, { fixBlackPreviews: false, enableOledCareMode: true });
      await wait(50);
      t('OLED-Care: <html> gets the fix\'s class with the setting off', oled.on(), oled.doc.documentElement.className);
      oled.play();
      // OLED-Care paints every surface page black: the one without a colour of its own too.
      t('OLED-Care: ...a playing preview is cleared, the page OLED-Care blackened too', oled.cleared() === 'browse,tile1,thumb1,shade1,tint1,clearpage', oled.cleared());
      t('OLED-Care: ...that page shows through', oled.style('clearpage').backgroundColor === 'rgba(0, 0, 0, 0)', oled.style('clearpage').backgroundColor);
      t('OLED-Care: ...the panel shows it checked and disabled',
        oled.openPanel() && !!oled.checkbox() && oled.checkbox().checked && oled.checkbox().disabled);
      // OLED-Care turned off: the stored value (off) is back, the preview is no longer cleared.
      t('OLED-Care: turned off in the panel', oled.setBox(false, OLED) && !oled.on(), oled.doc.documentElement.className);
      t('OLED-Care: ...nothing stays cleared', oled.cleared() === '', oled.cleared());
      t('OLED-Care: ...the box is unchecked and enabled again', !oled.checkbox().checked && !oled.checkbox().disabled);
      // On again while the preview plays: cleared at once, not from the next preview.
      t('OLED-Care: turned on again', oled.setBox(true, OLED) && oled.on());
      t('OLED-Care: ...the preview playing is cleared at once', oled.cleared() === 'browse,tile1,thumb1,shade1,tint1,clearpage', oled.cleared());
      t('OLED-Care: ...the box is checked and disabled again', oled.checkbox().checked && oled.checkbox().disabled);
      t('OLED-Care: no errors', oled.errors.length === 0, oled.errors.join(' | '));
      oled.win.close();
    }
    // ---- webOS 23, turned off ----
    const env = boot(23, { fixBlackPreviews: false });
    await wait(50);
    t('webOS 23: <html> does not get the fix\'s class', !env.on(), env.doc.documentElement.className);
    env.play();
    t('webOS 23: a playing preview clears nothing', env.cleared() === '', env.cleared());
    t('webOS 23: the browse page keeps its black background',
      env.style('browse').backgroundColor === 'rgb(0, 0, 0)', env.style('browse').backgroundColor);
    await wait(TICK);
    t('webOS 23: nothing cleared a second later either, and no stack is looked up',
      env.cleared() === '' && env.state.fromPoint.length === 0, env.cleared() + ' / ' + env.state.fromPoint.length);
    const opened = env.openPanel();
    t('webOS 23: the panel offers Fix Black Tile Previews, unchecked', opened && !!env.checkbox() && !env.checkbox().checked);

    // Turned on (a TV that plays the sound over a black tile): the preview
    // playing now is cleared at once, its whole stack as on webOS 6.
    // The 5 s re-check counts from here: the switch starts its timer.
    const switchedOn = Date.now();
    t('webOS 23: turned on in the panel', env.setBox(true) && env.on());
    t('webOS 23: ...the preview playing is cleared at once', env.cleared() === 'browse,tile1,thumb1,shade1,tint1', env.cleared());
    t('webOS 23: ...the browse page shows through', env.style('browse').backgroundColor === 'rgba(0, 0, 0, 0)',
      env.style('browse').backgroundColor);
    t('webOS 23: ...a shadow stays (the focus ring can be one), unlike on webOS 3-6',
      env.style('shade1').boxShadow !== 'none' && env.style('thumb1').opacity === '0', env.style('shade1').boxShadow);
    // Each lookup restyles the page twice: none with nothing moving.
    const looked = env.state.fromPoint.length;
    await wait(1300);
    t('webOS 23: no lookup a second later with nothing moved (webOS 3-6 look every second)',
      env.state.fromPoint.length === looked, String(env.state.fromPoint.length - looked));
    // The focus moves on (each press of the remote): looked up once the focus
    // has stayed put for 200 ms, once however many moves came, not in the
    // move's own frame.
    env.doc.body.dispatchEvent(new env.win.Event('focusin', { bubbles: true }));
    await wait(150);
    env.doc.body.dispatchEvent(new env.win.Event('focusin', { bubbles: true }));
    await wait(150);
    t('webOS 23: a focus move: no lookup while the focus keeps moving', env.state.fromPoint.length === looked,
      String(env.state.fromPoint.length - looked));
    await wait(250);
    t('webOS 23: two focus moves: one lookup once the focus stays', env.state.fromPoint.length === looked + 1,
      String(env.state.fromPoint.length - looked));
    // A transition around the video ends: looked up in the next frame, once
    // for all the events of that frame.
    env.doc.body.dispatchEvent(new env.win.Event('transitionend', { bubbles: true }));
    env.doc.body.dispatchEvent(new env.win.Event('transitionend', { bubbles: true }));
    await wait(100);
    t('webOS 23: two transitions in a frame: one lookup', env.state.fromPoint.length === looked + 2,
      String(env.state.fromPoint.length - looked));
    // A transition elsewhere on the page (a tile's focus animation): nothing looked up.
    env.el('label2').dispatchEvent(new env.win.Event('transitionend', { bubbles: true }));
    await wait(100);
    t('webOS 23: a transition away from the video: no lookup', env.state.fromPoint.length === looked + 2,
      String(env.state.fromPoint.length - looked));
    // The settings panel open over the playing preview: it keeps its background.
    const panel = env.doc.createElement('div');
    panel.id = 'panelbox';
    panel.className = 'ytaf-ui-container';
    panel.setAttribute('style', 'background-color: rgb(0, 0, 0)');
    env.doc.body.appendChild(panel);
    RECTS.panelbox = FULL;
    env.state.order.unshift('panelbox');
    env.doc.body.dispatchEvent(new env.win.Event('focusin', { bubbles: true }));
    await wait(300);
    t('webOS 23: the settings panel over the preview is not cleared, the page under it is',
      !panel.classList.contains(CLEARED) && env.el('browse').classList.contains(CLEARED), env.cleared());
    env.state.order.shift();
    panel.remove();
    delete RECTS.panelbox;
    // What's New (any of the app's dialogs) over the playing preview: its
    // backdrop and box keep their background too.
    const backdrop = env.doc.createElement('div');
    backdrop.id = 'dlgbackdrop';
    backdrop.className = 'ytaf-dialog-backdrop';
    backdrop.setAttribute('style', 'background-color: rgba(0, 0, 0, 0.6)');
    const dialog = env.doc.createElement('div');
    dialog.id = 'dlgbox';
    dialog.className = 'ytaf-dialog';
    dialog.setAttribute('style', BLACK);
    backdrop.appendChild(dialog);
    env.doc.body.appendChild(backdrop);
    RECTS.dlgbackdrop = FULL;
    // Over the preview's centre (340, 330), the point the lookup samples.
    RECTS.dlgbox = box(200, 200, 1120, 360);
    env.state.order.unshift('dlgbox', 'dlgbackdrop');
    env.doc.body.dispatchEvent(new env.win.Event('focusin', { bubbles: true }));
    await wait(300);
    t("webOS 23: What's New over the preview is not cleared, the page under it is",
      !backdrop.classList.contains(CLEARED) && !dialog.classList.contains(CLEARED) &&
      env.el('browse').classList.contains(CLEARED), env.cleared());
    // The same with YouTube's root not found: the panel and the dialog are
    // still left alone by name, the page under them is cleared.
    const realQuery = env.doc.querySelector;
    env.doc.querySelector = function querySelector(sel) { return sel === 'ytlr-app' ? null : realQuery.call(this, sel); };
    const panel2 = env.doc.createElement('div');
    panel2.id = 'panelbox';
    panel2.className = 'ytaf-ui-container';
    panel2.setAttribute('style', BLACK);
    env.doc.body.appendChild(panel2);
    RECTS.panelbox = FULL;
    env.state.order.unshift('panelbox');
    env.doc.body.dispatchEvent(new env.win.Event('focusin', { bubbles: true }));
    await wait(300);
    t("webOS 23: without ytlr-app, the panel and What's New are not cleared, the page under them is",
      !panel2.classList.contains(CLEARED) && !backdrop.classList.contains(CLEARED) &&
      !dialog.classList.contains(CLEARED) && env.el('browse').classList.contains(CLEARED), env.cleared());
    env.doc.querySelector = realQuery;
    env.state.order.splice(0, 3);
    panel2.remove();
    delete RECTS.panelbox;
    backdrop.remove();
    delete RECTS.dlgbackdrop;
    delete RECTS.dlgbox;
    // YouTube draws the browse page anew with nothing moving: the 5 s re-check clears it.
    const old = env.el('browse');
    const fresh = old.cloneNode(true);
    old.parentNode.replaceChild(fresh, old);
    fresh.classList.remove(CLEARED);
    const beforeRecheck = env.state.fromPoint.length;
    await wait(switchedOn + 4700 - Date.now());
    t('webOS 23: no re-check before 5 s (not every second, not every 2 s)',
      env.state.fromPoint.length === beforeRecheck && !fresh.classList.contains(CLEARED),
      String(env.state.fromPoint.length - beforeRecheck));
    await wait(switchedOn + 5400 - Date.now());
    t('webOS 23: a re-rendered page: cleared by the 5 s re-check, one lookup',
      fresh.classList.contains(CLEARED) && env.state.fromPoint.length === beforeRecheck + 1,
      env.cleared() + ' / ' + String(env.state.fromPoint.length - beforeRecheck));
    env.pause();
    t('webOS 23: the preview stops: everything gets its look back at once', env.cleared() === '' &&
      env.style('browse').backgroundColor === 'rgb(0, 0, 0)', env.cleared());
    const afterStop = env.state.fromPoint.length;
    env.doc.body.dispatchEvent(new env.win.Event('focusin', { bubbles: true }));
    await wait(300);
    t('webOS 23: no preview playing: a focus move looks nothing up', env.state.fromPoint.length === afterStop,
      String(env.state.fromPoint.length - afterStop));
    // The focus leaves the playing tile: YouTube stops its preview before the
    // focus has settled, and the move looks nothing up (a press of the remote
    // costs no lookup).
    env.play();
    const leaving = env.state.fromPoint.length;
    env.doc.body.dispatchEvent(new env.win.Event('focusin', { bubbles: true }));
    await wait(50);
    env.pause();
    await wait(300);
    t('webOS 23: the focus leaves the playing tile, the preview stops: no lookup for the move',
      env.state.fromPoint.length === leaving && env.cleared() === '', String(env.state.fromPoint.length - leaving));
    // A preview whose source is taken away (its tile recycled): stopped at once too.
    env.play();
    const playingAgain = env.cleared() !== '';
    env.state.playing = false;
    env.video.dispatchEvent(new env.win.Event('emptied'));
    t('webOS 23: the source taken away (emptied): everything gets its look back at once',
      playingAgain && env.cleared() === '', env.cleared());
    // A media error, with paused and ended left false (as a fatal error leaves them).
    env.play();
    const playingThird = env.cleared() !== '';
    Object.defineProperty(env.video, 'error', { configurable: true, get: () => ({ code: 3 }) });
    env.video.dispatchEvent(new env.win.Event('error'));
    t('webOS 23: a media error, paused still false: everything gets its look back at once',
      playingThird && !env.video.paused && env.cleared() === '', env.cleared());
    delete env.video.error;
    t('webOS 23: no page errors', env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  } else {
    // ---- webOS 3: the surface pages over the video ----
    {
      const env = boot(3);
      await wait(50);
      t('webOS 3: <html> gets the fix\'s class (on by default)', env.on(), env.doc.documentElement.className);
      t('webOS 3: nothing is cleared before a preview plays', env.cleared() === '', env.cleared());
      t('webOS 3: the bundle\'s stylesheet has the rule that clears',
        Array.prototype.some.call(env.doc.querySelectorAll('style'),
          (s) => s.textContent.indexOf('html.' + ON + ' .' + CLEARED) !== -1));

      env.play();
      t('webOS 3: a preview playing: the black surface page over it is cleared at once',
        env.cleared() === 'browse', env.cleared());
      t('webOS 3: ...its background is now transparent, so the video shows',
        env.style('browse').backgroundColor === 'rgba(0, 0, 0, 0)', env.style('browse').backgroundColor);
      t('webOS 3: a transparent surface page over it, and one beside it, are left alone',
        !env.el('clearpage').classList.contains(CLEARED) && !env.el('side').classList.contains(CLEARED) &&
        env.style('side').backgroundColor === 'rgb(0, 0, 0)');
      t('webOS 3: no elementsFromPoint: the tile\'s own image is not touched',
        !env.el('thumb1').classList.contains(CLEARED) && env.style('thumb1').opacity !== '0');

      await wait(TICK);
      t('webOS 3: still cleared after the next re-check (no flicker)', env.cleared() === 'browse', env.cleared());

      // YouTube renders the browse page anew while the preview plays.
      const old = env.el('browse');
      const fresh = old.cloneNode(true);
      old.parentNode.replaceChild(fresh, old);
      fresh.classList.remove(CLEARED);
      t('webOS 3: precondition: a new surface page, not cleared yet', env.cleared() === '', env.cleared());
      await wait(TICK);
      t('webOS 3: a re-rendered surface page is cleared at the next re-check', env.cleared() === 'browse' &&
        fresh.classList.contains(CLEARED), env.cleared());
      t('webOS 3: ...and the one it replaced gets its background back', !old.classList.contains(CLEARED));

      // The focus moves on: YouTube stops the preview. The page gets its
      // look back then, not at the next re-check a second later.
      // Checked before anything else runs: after a wait, the re-check a second
      // later could have given it back with the 'pause' listener gone.
      env.pause();
      t('webOS 3: the preview stopped (the focus moved on): the surface page gets its black background back at once',
        env.cleared() === '' && env.style('browse').backgroundColor === 'rgb(0, 0, 0)',
        env.cleared() + ' / ' + env.style('browse').backgroundColor);
      t('webOS 3: <html> keeps the fix\'s class (the setting is on)', env.on());
      await wait(TICK);
      t('webOS 3: ...and it stays so', env.cleared() === '', env.cleared());

      env.play();
      env.end();
      t('webOS 3: a preview that ended: the background comes back at once too', env.cleared() === '', env.cleared());
      await wait(TICK);

      // The preview opened: the watch page plays in the same <video>.
      env.play();
      t('webOS 3: precondition: cleared again for a new preview', env.cleared() === 'browse', env.cleared());
      await env.page('WATCH');
      t('webOS 3: the watch page opens: the background comes back at once', env.cleared() === '', env.cleared());
      env.play();
      await wait(TICK);
      t('webOS 3: on the watch page a playing video clears nothing', env.cleared() === '', env.cleared());
      await env.page('BROWSE');
      t('webOS 3: back on the browse page, nothing cleared until a preview plays', env.cleared() === '', env.cleared());
      env.play();
      t('webOS 3: ...and a preview there is cleared again', env.cleared() === 'browse', env.cleared());
      await env.page('SHORTS');
      t('webOS 3: Shorts opens: the background comes back', env.cleared() === '', env.cleared());
      await env.page('BROWSE');

      // A preview whose video has no size on the screen covers nothing.
      env.play(box(0, 0, 0, 0));
      t('webOS 3: a playing video with no size: nothing cleared', env.cleared() === '', env.cleared());
      env.pause();
      await wait(TICK);

      // The setting, switched in the panel while a preview plays.
      env.play(TILE1);
      env.openPanel();
      t('webOS 3: the panel offers Fix Black Tile Previews, checked', !!env.checkbox() && env.checkbox().checked);
      t('webOS 3: turned off in the panel', env.setBox(false));
      t('webOS 3: ...<html> loses the fix\'s class', !env.on(), env.doc.documentElement.className);
      t('webOS 3: ...and the playing preview\'s page gets its background back at once',
        env.cleared() === '' && env.style('browse').backgroundColor === 'rgb(0, 0, 0)', env.cleared());
      env.play();
      await wait(TICK);
      t('webOS 3: off: a preview playing clears nothing', env.cleared() === '', env.cleared());
      env.setBox(true);
      t('webOS 3: turned on again: <html> gets the class back', env.on());
      env.play();
      t('webOS 3: ...and the next preview is cleared', env.cleared() === 'browse', env.cleared());
      t('webOS 3: no page errors', env.errors.length === 0, env.errors.join(' | '));
      env.win.close();
    }

    // ---- The setting off from the start ----
    {
      const env = boot(3, { fixBlackPreviews: false });
      await wait(50);
      t('setting off: <html> does not get the fix\'s class', !env.on(), env.doc.documentElement.className);
      env.play();
      await wait(TICK);
      t('setting off: a playing preview clears nothing', env.cleared() === '' &&
        env.style('browse').backgroundColor === 'rgb(0, 0, 0)', env.cleared());
      // Turned on while that preview plays: it is fixed then, not from the next one.
      env.openPanel();
      t('setting off: turned on in the panel', env.setBox(true) && env.on());
      t('setting off, then on: the preview playing now is cleared at once', env.cleared() === 'browse' &&
        env.style('browse').backgroundColor === 'rgba(0, 0, 0, 0)', env.cleared());
      await wait(TICK);
      t('setting off, then on: ...and kept so by the re-checks', env.cleared() === 'browse', env.cleared());
      env.pause();
      t('setting off, then on: ...until it stops', env.cleared() === '', env.cleared());
      t('setting off: no page errors', env.errors.length === 0, env.errors.join(' | '));
      env.win.close();
    }

    // ---- webOS 6: the whole stack over the middle of the video ----
    {
      const env = boot(6);
      await wait(50);
      env.play(TILE1);
      const call = env.state.fromPoint[0] || {};
      t('webOS 6: the stack is looked up at the middle of the video (340, 330)',
        call.x === 340 && call.y === 330, JSON.stringify(call));
      t('webOS 6: ...with pointer-events: none elements counted during the lookup', call.all === true);
      // preview-fix.js's own rule for the lookup, not the app's other styles
      // (the SponsorBlock Skip button takes the pointer too).
      t('webOS 6: ...and that stylesheet gone again afterwards', !Array.prototype.some.call(
        env.doc.querySelectorAll('style'), (s) => s.textContent.indexOf('*{pointer-events:auto!important}') !== -1));
      // Over the video, page order: the browse page; on the tile, its
      // background image, the image, the shadow and the half-black tint.
      t('webOS 6: what paints over the video is cleared: the page, the tile\'s image, shadow, tint, picture',
        env.cleared() === 'browse,tile1,thumb1,shade1,tint1', env.cleared());
      t('webOS 6: what draws nothing is left alone (a label, a fully transparent layer, a transparent page)',
        !env.el('label1').classList.contains(CLEARED) && !env.el('glass1').classList.contains(CLEARED) &&
        !env.el('clearpage').classList.contains(CLEARED));
      t('webOS 6: under the video nothing is touched (a backdrop, the player, the app)',
        !env.el('backdrop').classList.contains(CLEARED) && !env.el('app').classList.contains(CLEARED) &&
        !env.doc.body.classList.contains(CLEARED));
      t('webOS 6: a tile not over the video is left alone', !env.el('tile2').classList.contains(CLEARED) &&
        !env.el('thumb2').classList.contains(CLEARED));
      t('webOS 6: the cleared image is hidden, the shadow and background image gone',
        env.style('thumb1').opacity === '0' && env.style('shade1').boxShadow === 'none' &&
        env.style('tile1').backgroundImage === 'none',
        [env.style('thumb1').opacity, env.style('shade1').boxShadow, env.style('tile1').backgroundImage].join(' / '));

      await wait(TICK);
      t('webOS 6: still the same after the next re-check', env.cleared() === 'browse,tile1,thumb1,shade1,tint1',
        env.cleared());

      // The focus moves to the next tile and YouTube plays its preview there.
      env.play(TILE2);
      t('webOS 6: the focus moves on, the preview plays on the next tile: that tile is cleared',
        env.cleared() === 'browse,tile2,thumb2', env.cleared());
      t('webOS 6: ...and the first tile gets its image, shadow and tint back',
        env.style('thumb1').opacity !== '0' && env.style('shade1').boxShadow !== 'none' &&
        env.style('tint1').backgroundColor === 'rgba(0, 0, 0, 0.5)');

      // An SVG drawn over the video (an icon on the tile) paints too: it is
      // hidden like the image.
      const icon = env.doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.id = 'icon2';
      env.el('tile2').appendChild(icon);
      env.restack(['icon2'].concat(ORDER));
      await wait(TICK);
      t('webOS 6: an SVG over the video is cleared, and hidden', icon.classList.contains(CLEARED) &&
        env.style('icon2').opacity === '0', env.cleared() + ' / opacity ' + env.style('icon2').opacity);
      env.restack(ORDER.slice());
      await wait(TICK);
      t('webOS 6: ...and shown again once it no longer covers it', !icon.classList.contains(CLEARED) &&
        env.style('icon2').opacity !== '0', env.style('icon2').opacity);

      // A pointer-events quirk: an element holding the video comes first.
      env.restack(['ytlr-player__player-container'].concat(ORDER));
      await wait(TICK);
      t('webOS 6: nothing under an element that holds the video is cleared', env.cleared() === '', env.cleared());
      env.restack(ORDER.slice());

      // The page holds still while the preview plays: the 1 s re-checks look
      // the stack up only every 5th time (each lookup restyles the whole page
      // twice); a change to the page, or the video moving, at the next one.
      env.play(TILE1);
      // Counted from a lookup made by a re-check (the play event's own come
      // first): the next re-checks are 1 s, 2 s... after it, so 4.5 s holds
      // the next four and 5.5 s the fifth, wherever the timer stood.
      await wait(1500);
      const before = env.state.fromPoint.length;
      for (const t0 = Date.now(); env.state.fromPoint.length === before && Date.now() - t0 < 6000;) await wait(20);
      const still = env.state.fromPoint.length;
      t('webOS 6: precondition: a re-check looked the stack up', still > before, String(still - before));
      await wait(4500);
      t('webOS 6: the page holds still: no lookup at the next four re-checks',
        env.state.fromPoint.length === still, String(env.state.fromPoint.length - still));
      await wait(1000);
      t('webOS 6: ...the fifth looks it up anyway', env.state.fromPoint.length === still + 1,
        String(env.state.fromPoint.length - still));
      env.doc.getElementById('tile1').setAttribute('style', 'background-image: url(other.png)');
      await wait(TICK);
      t('webOS 6: a style set on the page: looked up at the next re-check', env.state.fromPoint.length === still + 2,
        String(env.state.fromPoint.length - still));
      env.state.rect = box(81, 180, 520, 300);
      await wait(TICK);
      t('webOS 6: the video moved: looked up at the next re-check', env.state.fromPoint.length === still + 3,
        String(env.state.fromPoint.length - still));
      // The fix's own class changes are no change to the page.
      await wait(TICK);
      t('webOS 6: its own class changes do not count as a change', env.state.fromPoint.length === still + 3,
        String(env.state.fromPoint.length - still));
      env.state.rect = TILE1;

      // A video whose rectangle reaches past its row (a playlist page on a
      // webOS 26 TV, discussion 220): its middle lies on another row's
      // thumbnail, which covers a fifth of it and stays; the page over all of
      // it is cleared.
      env.play(box(80, 200, 520, 600));
      t('webOS 6: a row under the middle of the video but covering little of it is left alone',
        env.cleared() === 'browse' && env.style('thumb3').opacity !== '0' &&
        env.style('row3').backgroundImage !== 'none', env.cleared());

      // The 50% line (MIN_COVER), with the same video: a row covering half of
      // it is cleared, one a line short of half is not.
      const ROW3 = RECTS.row3;
      const rowOf = (r) => { RECTS.row3 = r; RECTS.thumb3 = r; env.play(box(80, 200, 520, 600)); };
      rowOf(box(80, 350, 520, 300));
      const atHalf = env.cleared();
      const atHalfCleared = env.style('thumb3').opacity === '0' && env.style('row3').backgroundImage === 'none';
      rowOf(box(80, 351, 520, 299));
      t('webOS 6: a row covering half of the video is cleared, one just under half is not',
        atHalfCleared && env.style('thumb3').opacity !== '0' && env.style('row3').backgroundImage !== 'none',
        atHalf + ' / ' + env.cleared());
      RECTS.row3 = ROW3; RECTS.thumb3 = ROW3;

      env.play(TILE1);
      await env.page('WATCH');
      t('webOS 6: the watch page opens: everything gets its look back', env.cleared() === '' &&
        env.style('browse').backgroundColor === 'rgb(0, 0, 0)' && env.style('thumb1').opacity !== '0', env.cleared());
      t('webOS 6: no page errors', env.errors.length === 0, env.errors.join(' | '));
      env.win.close();
    }
  }
});
