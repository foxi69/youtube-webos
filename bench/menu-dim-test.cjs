/**
 * The dark layer over YouTube's pages (src/ui.js, #foxtended-dim-overlay): Menu
 * brightness, and Menus go darker, which darkens them once the remote was left alone:
 * when it goes dark, what brings the light back and what does not, and where it never
 * goes dark (a video or a preview that plays, a code for the phone, a video's own page,
 * Shorts, the start).
 *
 * Usage: node bench/menu-dim-test.cjs [bundle] [legacy|modern]
 */
const { createReporter, bootPage, readBundle, trustedKey, wait, stepTime, setting } = require('./harness.cjs');

const { t, run } = createReporter();
stepTime();
const code = readBundle();

const HOME = 'WEB_PAGE_TYPE_BROWSE';
const WATCH = 'WEB_PAGE_TYPE_WATCH';
const SHORTS = 'WEB_PAGE_TYPE_SHORTS';
const DARK = 'block,0.8,9998';

/** The bundle on a page, `config` over settings that send nothing. is(): the layer as display, opacity and z-index, or 'no layer'. */
function boot(config, bodyClass = HOME) {
  const counted = { timers: 0, on: false };
  const { win, doc, errors } = bootPage({
    code,
    bodyClass,
    raf: 'timer',
    ignoreNavigation: true,
    consoleErrors: false,
    fetch: 'pending',
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableDeArrow: false,
      thumbnailQuality: 'off', enableAutoLogin: false, checkForUpdates: false, showWhatsNew: false, pointerSettingsButton: false
    }, config),
    setup(w) {
      const real = w.setTimeout;
      w.setTimeout = (...args) => { if (counted.on) counted.timers++; return real(...args); };
    }
  });
  const layer = () => doc.getElementById('foxtended-dim-overlay');
  const is = () => (layer() ? [layer().style.display, layer().style.opacity, layer().style.zIndex].join() : 'no layer');
  // The app hears of another page from its observer.
  const page = (cls) => { doc.body.className = cls; return wait(0); };
  const video = (state) => {
    const el = doc.createElement('video');
    const st = Object.assign({ paused: true, ended: false, error: null }, state);
    for (const key of Object.keys(st)) Object.defineProperty(el, key, { get: () => st[key] });
    doc.querySelector('ytlr-app').appendChild(el);
    return Object.assign(st, { el });
  };
  const fire = (type, Kind, init, where = doc.body) => where.dispatchEvent(new win[Kind || 'Event'](type, Object.assign({ bubbles: true, cancelable: true }, init)));
  const move = (x, y) => fire('mousemove', 'MouseEvent', { clientX: x, clientY: y });
  return { win, doc, errors, is, page, video, fire, move, counted, key: (c = 40, init) => trustedKey(win, c, undefined, 'keydown', init) };
}
const light = (env) => /^(?:none,|no layer)/.test(env.is());

/** Presses a key and tells the layer 1 ms before `ms` and at `ms` after it. */
async function around(env, ms) {
  env.key();
  await wait(ms - 1);
  const before = env.is();
  await wait(1);
  return `${before} ${env.is()}`;
}

run(async () => {
  // ---- Menu brightness ----
  {
    const env = boot({});
    await wait(600000);
    t('both as they come: no layer, ten minutes without a key', env.is() === 'no layer', env.is());
    t('...Menus go darker is off', setting(env.win, 'dimIdleMenus').value === 'Off');
    t('...its choices', setting(env.win, 'dimIdleMenus').list().map((x) => x.name).join() === 'Off,After 15 s,After 30 s,After 45 s',
      setting(env.win, 'dimIdleMenus').list().map((x) => x.name).join());
  }
  {
    const env = boot({ uiBrightness: 60 });
    const seen = [env.is()];
    for (const page of [WATCH, SHORTS, HOME]) {
      await env.page(page);
      seen.push(env.is().split(',')[0]);
    }
    seen.push(env.is());
    t('Menu brightness 60%: on the pages, not on a video\'s page or Shorts', seen.join(' ') === 'block,0.4, none none block block,0.4,', seen.join(' '));
    setting(env.win, 'uiBrightness').pick('80%');
    const eighty = env.is();
    setting(env.win, 'uiBrightness').pick('100%');
    t('...changed at once, and gone at 100%', eighty === 'block,0.2,' && env.is().split(',')[0] === 'none', `${eighty} ${env.is()}`);
  }

  // ---- When it goes dark ----
  for (const s of [15, 30, 45]) {
    const env = boot({ dimIdleMenus: String(s) });
    await wait(2000);
    const seen = await around(env, s * 1000);
    t(`After ${s} s: light at ${s * 1000 - 1} ms, dark at ${s * 1000}`, seen === `no layer ${DARK}`, seen);
  }
  {
    const env = boot({ dimIdleMenus: '15' });
    await wait(2000);
    env.key();
    await wait(10000);
    const seen = await around(env, 15000);
    t('a key at 10 s: dark 15 s after that one', seen === `no layer ${DARK}`, seen);
  }
  {
    const both = [boot({ dimIdleMenus: '15' }), boot({})];
    await wait(2000);
    both.forEach((env) => { env.key(); env.counted.on = true; });
    for (let i = 0; i < 100; i++) {
      await wait(100);
      both.forEach((env) => { env.key(); });
    }
    const [on, off] = both.map((env) => env.counted.timers);
    t('a hundred keys in 10 s set no timer of its own', on === off, `${on} timers, ${off} with it off`);
    await wait(14999);
    const before = both[0].is();
    await wait(1);
    t('...and it is dark 15 s after the last', before === 'no layer' && both[0].is() === DARK && both[1].is() === 'no layer', `${before} ${both[0].is()} ${both[1].is()}`);
  }
  {
    const env = boot({ dimIdleMenus: '15', uiBrightness: 60 });
    await wait(2000);
    const seen = await around(env, 15000);
    t('Menu brightness 60%: from there to dark', seen === `block,0.4, ${DARK}`, seen);
    let atPage = '';
    env.doc.addEventListener('keydown', () => { atPage = env.is(); }, true);
    const key = env.key();
    t('...a key brings 60% back before YouTube has the key, and YouTube gets it', atPage === 'block,0.4,' && !key.defaultPrevented, `${atPage} ${key.defaultPrevented}`);
  }

  // ---- What brings the light ----
  {
    const env = boot({ dimIdleMenus: '15' });
    const { win, doc } = env;
    const field = doc.body.appendChild(doc.createElement('input'));
    const ways = {
      'a click': () => env.fire('mousedown', 'MouseEvent'),
      'a move of the pointer': () => env.move(5, 7),
      'the wheel': () => env.fire('wheel', 'WheelEvent', { deltaY: 1 }),
      'letters of the TV\'s own keyboard': () => env.fire('input', 'Event', {}, field),
      'a phone\'s Down': () => env.key(40, { isTrusted: false }),
      'the app back on the screen': () => doc.dispatchEvent(new win.Event('visibilitychange'))
    };
    await wait(2000);
    env.key();
    for (const name of Object.keys(ways)) {
      await wait(15000);
      const before = env.is();
      ways[name]();
      t(`light by ${name}`, before === DARK && light(env), `${before} ${env.is()}`);
    }
    await wait(15000);
    const seen = [env.is()];
    env.move(5, 7);
    seen.push(env.is());
    env.key(38, { props: { __foxtendedSynthetic: true } });
    seen.push(env.is());
    env.key(1536);
    seen.push(env.is());
    env.key(1537);
    seen.push(env.is());
    t('dark still after a move to the same place, the app\'s own key, and the pointer coming and going', seen.every((x) => x === DARK), seen.join(' '));
    env.key();
    t('...and light by the next key', light(env), env.is());
    await wait(15000);
    env.win.foxtended_showOptionsPanel(true);
    const over = env.is();
    env.fire('wheel', 'WheelEvent', { deltaY: 1 }, doc.querySelector('.foxtended-ui-container'));
    t('the settings over the dark page are dark, and the wheel over them brings the light', over === DARK && light(env), `${over} ${env.is()}`);
    const inPanel = await around(env, 15000);
    t('...they go dark in their turn', inPanel === `none,0, ${DARK}`, inPanel);
    t('...no page errors', env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- A video, a preview ----
  {
    const env = boot({ dimIdleMenus: '15' });
    const video = env.video({ paused: false });
    await wait(2000);
    const seen = [await around(env, 15000)];
    await wait(5000);
    video.paused = true;
    await wait(9999);
    seen.push(env.is());
    await wait(1);
    seen.push(env.is());
    t('a preview plays: light; stopped at 20 s: dark at 30 s', seen.join(' ') === `no layer no layer no layer ${DARK}`, seen.join(' '));
    video.paused = false;
    env.fire('playing', 'Event', { bubbles: false }, video.el);
    seen.splice(0, 3, env.is());
    await wait(60000);
    seen[1] = env.is();
    t('...one that starts in the dark brings the light, for as long as it plays', seen.join(' ') === 'none,0, none,0,', seen.join(' '));
    for (const [state, value] of [['ended', true], ['error', {}]]) {
      video.ended = false;
      video[state] = value;
      const shown = await around(env, 15000);
      t(`...one that plays no more (${state}): dark at 15 s`, shown === `none,0, ${DARK}`, shown);
    }
  }
  {
    const env = boot({ dimIdleMenus: '15' });
    await wait(2000);
    env.key();
    for (const page of [WATCH, SHORTS]) {
      await wait(15000);
      const before = env.is();
      await env.page(page);
      const seen = [env.is()];
      await wait(60000);
      seen.push(env.is());
      await env.page(HOME);
      seen.push(env.is());
      await wait(14999);
      seen.push(env.is());
      await wait(1);
      // Not made ready behind the video either: no wait runs there.
      t(`${page}: light, and never dark; back on Home dark 15 s later`, before === DARK && seen.every((x) => x === 'none,0,') && env.is() === DARK, `${before} ${seen.join(' ')} ${env.is()}`);
    }
  }

  // ---- A code for the phone ----
  for (const tag of ['ytlr-url-sign-in-renderer', 'ytlr-qr-code-renderer']) {
    const env = boot({ dimIdleMenus: '15' }, 'WEB_PAGE_TYPE_WELCOME');
    const code = env.doc.querySelector('ytlr-app').appendChild(env.doc.createElement(tag));
    await wait(2000);
    env.key();
    await wait(50000);
    const seen = env.is();
    code.remove();
    await wait(15000);
    t(`${tag} on the page: light for as long as it is there`, seen === 'no layer' && env.is() === DARK, `${seen} ${env.is()}`);
  }

  // The same for the settings' own code, only while it is on the screen.
  {
    const env = boot({ dimIdleMenus: '15' });
    await wait(2000);
    env.win.foxtended_showOptionsPanel(true);
    const code = () => env.doc.querySelector('.foxtended-qr');
    const seen = [];
    for (const row of ['@kofi', 'checkForUpdates', '@github']) {
      const { text } = setting(env.win, row);
      env.key(16);
      await wait(50000);
      t(`${row}: chosen in the settings (precondition)`, !!text && !!code() === (row !== 'checkForUpdates'), `${text} ${!!code()}`);
      seen.push(env.is());
    }
    env.win.foxtended_showOptionsPanel(false);
    env.key();
    await wait(15000);
    t('a code in the settings: light for as long as its row is chosen; another row, or the settings closed: dark',
      seen.join(' ') === `no layer ${DARK} none,0,` && env.is() === DARK, `${seen.join(' ')} ${env.is()}`);
  }

  // ---- Another page with no key ----
  {
    const env = boot({ dimIdleMenus: '15' });
    await wait(2000);
    env.key();
    await wait(15000);
    const seen = [env.is()];
    env.win.location.hash = '#/browse?c=UCabc';
    await wait(5);
    seen.push(env.is());
    await wait(10000);
    env.win.location.hash = '#/browse?c=UCdef';
    await wait(14995);
    seen.push(env.is());
    await wait(10);
    seen.push(env.is());
    t('a page opened by voice comes in the light, and stays so for 15 s', seen.join(' ') === `${DARK} none,0, none,0, ${DARK}`, seen.join(' '));
  }

  // ---- The start ----
  for (const page of [HOME, 'WEB_PAGE_TYPE_ACCOUNT_SELECTOR']) {
    const env = boot({ dimIdleMenus: '15' }, '');
    await wait(20200);
    const seen = [env.is()];
    await env.page(page);
    // The hint of the start looks every 500 ms.
    await wait(15299);
    seen.push(env.is());
    await wait(1);
    seen.push(env.is());
    t(`the first page after 20.2 s (${page}): the time counts from it`, seen.join(' ') === `no layer no layer ${DARK}`, seen.join(' '));
    await wait(30000);
    t('...and nothing but the viewer brings the light', env.is() === DARK, env.is());
  }
  {
    // Just before one of the wait's own looks, at 15 s and 30 s, and sooner than the hint's.
    const env = boot({ dimIdleMenus: '15' }, '');
    await wait(29995);
    await env.page(HOME);
    await wait(14999);
    const before = env.is();
    await wait(20);
    t('...also when it comes just before the wait would have been over', before === 'no layer' && env.is() === DARK, `${before} ${env.is()}`);
  }
  {
    // Later than the hint waits.
    const env = boot({ dimIdleMenus: '15' }, '');
    await wait(41000);
    await env.page(HOME);
    await wait(14999);
    const before = env.is();
    await wait(15000);
    t('...and on a TV that takes 41 s: light for 15 s, then dark within as long', before === 'no layer' && env.is() === DARK, `${before} ${env.is()}`);
  }
  {
    const env = boot({ dimIdleMenus: '15' }, '');
    await wait(100000);
    t('no page of YouTube\'s: never dark', light(env), env.is());
  }

  // ---- The setting changed ----
  {
    const env = boot({ dimIdleMenus: '15' });
    const row = () => setting(env.win, 'dimIdleMenus');
    await wait(2000);
    env.key();
    await wait(15000);
    const seen = [env.is()];
    // The test's clicks are no presses of the remote.
    row().pick('Off');
    seen.push(env.is());
    env.key();
    await wait(60000);
    seen.push(env.is());
    t('turned off in the dark: light at once, and for good', seen.join(' ') === `${DARK} none,0, none,0,`, seen.join(' '));
    row().pick('After 15 s');
    await wait(5000);
    row().pick('Off');
    await wait(60000);
    t('...turned off before its time: light', light(env), env.is());
    row().pick('After 45 s');
    await wait(5000);
    row().pick('After 15 s');
    const from = await around(env, 15000);
    t('...from 45 s to 15 s: by the new time', from === `none,0, ${DARK}`, from);
    t('...no page errors', env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- The Black screen, and the clock set meanwhile ----
  {
    const env = boot({ dimIdleMenus: '15', shortcut_key_red: 'oled_toggle' });
    await wait(2000);
    env.key();
    await wait(15000);
    const seen = [env.is()];
    env.key(403);
    await wait(20);
    const black = () => !!env.doc.getElementById('oled-black-overlay');
    const was = black();
    await wait(15000);
    seen.push(env.is());
    const end = env.key(13);
    t('the Black screen over the dark page: the key that ends it brings the light, and does nothing else', was && seen.join(' ') === `${DARK} ${DARK}` && light(env) &&
      !black() && end.defaultPrevented, `${was} ${seen.join(' ')} ${env.is()} ${black()} ${end.defaultPrevented}`);
  }
  {
    const env = boot({ dimIdleMenus: '15' });
    await wait(2000);
    env.key();
    await wait(5000);
    // Date alone: the page's own clock does not follow it.
    const { now } = env.win.Date;
    env.win.Date.now = () => now() + 2 * 3600000;
    await wait(9999);
    const before = env.is();
    await wait(1);
    t('the TV\'s date set meanwhile changes nothing', before === 'no layer' && env.is() === DARK, `${before} ${env.is()}`);
  }
});
