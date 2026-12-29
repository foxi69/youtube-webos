/**
 * OLED care on Shorts: the white frame round a Short goes out 4 s after the last key and
 * comes back with the next one, before YouTube has it (src/ui.js, foxtended-frame-out on
 * <html>). The keys the app sends itself, and YouTube's copies of them, leave it out.
 * chromium-smoke.cjs looks at the frame itself.
 *
 * Usage: node bench/shorts-frame-test.cjs [bundle] [legacy|modern]
 */
const { createReporter, bootPage, readBundle, trustedKey, wait, stepTime, setting } = require('./harness.cjs');

const { t, run } = createReporter();
stepTime();
const code = readBundle();

/** The bundle on a page (Shorts by default). frame(): 'on' or 'out'. */
function boot(oled, page = 'SHORTS') {
  const counted = { timers: 0 };
  const { win, doc, errors } = bootPage({
    code,
    bodyClass: 'WEB_PAGE_TYPE_' + page,
    raf: 'timer',
    ignoreNavigation: true,
    consoleErrors: false,
    fetch: 'pending',
    config: {
      enableOledCareMode: oled, enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableDeArrow: false,
      thumbnailQuality: 'off', enableAutoLogin: false, checkForUpdates: false, showWhatsNew: false
    },
    setup(w) {
      const real = w.setTimeout;
      // Those of the wait: what is left of 4 s, no other timer of a key's is as long.
      w.setTimeout = (fn, ms, ...args) => { if (ms > 2500 && ms <= 4000) counted.timers++; return real(fn, ms, ...args); };
    }
  });
  const frame = () => (doc.documentElement.classList.contains('foxtended-frame-out') ? 'out' : 'on');
  const goTo = (name) => { doc.body.className = 'WEB_PAGE_TYPE_' + name; return wait(0); };
  return { win, doc, errors, frame, goTo, counted, key: (c = 40, init) => trustedKey(win, c, undefined, 'keydown', init) };
}

/** Waits `ms` and tells the frame 1 ms before the end and at the end. */
async function around(env, ms) {
  await wait(ms - 1);
  const before = env.frame();
  await wait(1);
  return `${before} ${env.frame()}`;
}

run(async () => {
  {
    const env = boot(true, 'BROWSE');
    await wait(20000);
    t('OLED care on, no Short open: nothing goes out', env.frame() === 'on');
    await env.goTo('SHORTS');
    const first = await around(env, 4000);
    t('a Short opens: its frame is there for 3,999 ms, gone at 4,000', first === 'on out', first);

    // This listener stands for YouTube's.
    let atPage = '';
    env.win.addEventListener('keydown', () => { atPage = env.frame(); }, true);
    const key = env.key();
    t('...a key: the frame is there before YouTube has the key, and YouTube gets it', atPage === 'on' && !key.defaultPrevented, `${atPage} ${key.defaultPrevented}`);
    const again = await around(env, 4000);
    t('...and gone again 4 s later', again === 'on out', again);

    env.key();
    env.counted.timers = 0;
    for (let i = 0; i < 3; i++) { await wait(1000); env.key(); }
    const held = await around(env, 4000);
    t('...keys at 0, 1, 2 and 3 s: gone at 7 s, with one timer more', held === 'on out' && env.counted.timers === 1, `${held}, ${env.counted.timers} timers`);
    env.key(1537);
    t('...the pointer going away leaves it out', env.frame() === 'out');
    env.doc.body.dispatchEvent(new env.win.WheelEvent('wheel', { bubbles: true, deltaY: 1 }));
    t('...the wheel brings it back', env.frame() === 'on');

    await wait(4000);
    const left = [env.frame()];
    await env.goTo('WATCH');
    left.push(env.frame());
    await wait(10000);
    left.push(env.frame());
    env.key();
    await wait(10000);
    left.push(env.frame());
    t('left for a video: the frame is there, and stays', left.join() === 'out,on,on,on', left.join());
    t('...no page errors', env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- The Yellow the app sends every 30 s, against the screensaver ----
  {
    const env = boot(true, 'BROWSE');
    const player = env.doc.createElement('div');
    player.id = 'ytlr-player__player-container-player';
    player.getPlayerState = () => 1;
    env.doc.querySelector('ytlr-app').appendChild(player);
    // YouTube sends a colour key back at once as its other code, without the app's mark.
    const copies = [];
    env.doc.addEventListener('keydown', (evt) => {
      if (evt.isTrusted === true || !evt.__foxtendedSynthetic || (evt.keyCode !== 405 && evt.keyCode !== 170)) return;
      copies.push(evt.keyCode);
      const copy = new env.win.KeyboardEvent('keydown', { bubbles: true });
      Object.defineProperty(copy, 'keyCode', { get: () => 170 });
      env.doc.body.dispatchEvent(copy);
    });
    await wait(2000);
    await env.goTo('SHORTS');
    await wait(4000);
    const seen = [env.frame()];
    await wait(26500);
    seen.push(env.frame());
    t('the app\'s own Yellow and YouTube\'s copy of it leave the frame out', copies.join() === '405,170' && seen.join() === 'out,out', `${copies.join()} ${seen.join()}`);
    env.key(170);
    t('...the same button on the remote brings it back', env.frame() === 'on');
  }

  // ---- OLED care turned on and off over a Short ----
  {
    const env = boot(false);
    await wait(20000);
    t('OLED care off: the frame stays', env.frame() === 'on');
    // The test's clicks are no presses of the remote.
    setting(env.win, 'enableOledCareMode').set(true);
    const on = await around(env, 4000);
    t('...turned on over a Short: gone 4 s later', on === 'on out', on);
    setting(env.win, 'enableOledCareMode').set(false);
    const off = [env.frame()];
    env.key();
    await wait(20000);
    off.push(env.frame());
    t('...turned off: there at once, and it stays', off.join() === 'on,on', off.join());
    setting(env.win, 'enableOledCareMode').set(true);
    await wait(2000);
    setting(env.win, 'enableOledCareMode').set(false);
    await wait(20000);
    t('...turned off before its time: it stays', env.frame() === 'on');
    t('...no page errors', env.errors.length === 0, env.errors.join(' | '));
  }
});
