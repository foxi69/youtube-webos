/**
 * The clock in the corner (src/watch.js): its text for each Clock in UI
 * setting, kept to the minute and caught up when the TV comes back from the
 * background, OLED-Care, and when it hides over a playing video and shows
 * again. And 12 or 24 hours, for the time a video ends too
 * (src/time-remaining.js). And Only after a key press: when it goes out, what
 * brings it back, and that nothing is written to it meanwhile.
 *
 *   node bench/clock-test.cjs <bundle> [legacy|modern]
 *
 * The page's clock is a fake the test sets; the text is compared with what Intl
 * gives for that time. watch-time-test covers the watch time after the clock.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait: sleep, stepTime, until: waitFor, setting } = require('./harness.cjs');

// Not UTC, where a time zone's offset taken the wrong way round shows nothing.
process.env.TZ = 'Asia/Kolkata';

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();
const code = readBundle();
const MIN = 60000;

const { t, run } = createReporter();
stepTime();

const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: 'numeric' });
const DATETIME = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' });
const DAYDATETIME = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' });
const FULLDAYDATETIME = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' });

/**
 * Intl.DateTimeFormat as the TVs have it. `old` (webOS 3 to 5) does not know hourCycle and has the right
 * hours for hour12. In newer ones hour12 counts 1 to 24, or 0 to 11, where the language has it the other way:
 * 24:05 in English, 0:05 for five past noon in Hungarian. `made`: what each one was made with.
 */
function tvFormat(Real, old, made) {
  return function DateTimeFormat(lang, opts) {
    made.push(JSON.stringify(opts));
    const { hour12, hourCycle, ...rest } = opts;
    const has24 = new Real(lang, { hour: 'numeric' }).resolvedOptions().hourCycle === 'h23';
    const of12 = old || !has24 ? 'h12' : 'h11';
    const of24 = old || has24 ? 'h23' : 'h24';
    const cycle = hour12 === undefined ? !old && hourCycle : hour12 ? of12 : of24;
    return new Real(lang, Object.assign(rest, cycle && { hourCycle: cycle }));
  };
}

/** The bundle with the clock settings `cfg`; the page's time starts at `start`. */
// A time well inside a minute, so that none turns between the drawing of the
// clock and the comparison of its text with the time.
const MID = new Date(2026, 2, 7, 15, 0, 10);

function boot(cfg, start, hold = false, staleIntl = false, more = () => { }) {
  // The page's time stands still at `start` while the bundle loads (with
  // `hold`, until release()), so a slow start does not carry it past the
  // minute.
  const clock = { offset: 0, held: start ? start.getTime() : null };
  let RealDate;
  const pageNow = () => (clock.held !== null ? clock.held : RealDate.now() + clock.offset);
  const { win, doc, errors } = bootPage({
    code,
    raf: 'timer',
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableDeArrow: false,
      thumbnailQuality: 'off', enableAutoLogin: false, checkForUpdates: false, showWhatsNew: false
    }, cfg),
    setup(win) {
      // Set before the environment, which takes it away again in a legacy run.
      win.fetch = () => new Promise(() => { });
      RealDate = win.Date;
      class FakeDate extends RealDate {
        constructor(...args) { if (args.length) super(...args); else super(pageNow()); }
        static now() { return pageNow(); }
      }
      win.Date = FakeDate;
      more(win);
      if (!staleIntl) return;
      // Its own time zone table is an hour behind the TV; a zone named in the options is right.
      const RealFormat = win.Intl.DateTimeFormat;
      win.Intl.DateTimeFormat = function DateTimeFormat(lang, opts) {
        const real = new RealFormat(lang, opts);
        return opts && opts.timeZone ? real : { format: (date) => real.format(new RealDate(+date - 60 * MIN)) };
      };
    }
  });
  const release = () => {
    if (clock.held === null) return;
    clock.offset = clock.held - RealDate.now();
    clock.held = null;
  };
  if (!hold) release();

  const now = () => new RealDate(pageNow());
  const el = () => doc.querySelector('.webOs-watch');
  const text = () => (el() || {}).textContent || '';
  const shown = () => !!el() && el().style.display === 'block';
  const hidden = () => !!el() && el().style.display === 'none';
  // Opened and closed around each, as the clock hides under the settings.
  const toggle = (key) => setting(win, key).click();
  const cycleClock = () => setting(win, 'clockMode').step();
  const stateChange = (state) => win.dispatchEvent(new win.CustomEvent('yt-player-state-change', { detail: { state } }));
  return { win, doc, errors, clock, release, now, el, text, shown, hidden, toggle, cycleClock, stateChange, stored: () => JSON.parse(win.localStorage.getItem('foxtended-configuration')) };
}

/** The watch page with a video of `duration` seconds at its start; its time label. */
function videoOf({ doc }, duration) {
  const video = doc.createElement('video');
  Object.defineProperty(video, 'duration', { value: duration, configurable: true });
  Object.defineProperty(video, 'currentTime', { value: 0, configurable: true });
  const label = doc.createElement('div');
  label.setAttribute('idomkey', 'time-label');
  label.innerHTML = '<span idomkey="duration">10:00</span>';
  doc.querySelector('ytlr-app').appendChild(video);
  doc.querySelector('ytlr-app').appendChild(label);
  doc.body.className = 'WEB_PAGE_TYPE_WATCH';
  return label;
}

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  // ---- The time, kept to the minute ----
  {
    // 1.5 s before a minute: the clock must turn over on its own.
    const start = new Date(2026, 2, 7, 14, 5, 58, 500);
    const env = boot({ clockMode: 'time' }, start, true);
    await sleep(100);
    t(n('Clock in UI on Time: the clock shows the time'), env.text() === TIME.format(env.now()) &&
      env.text() === TIME.format(start), JSON.stringify(env.text()));
    t(n('...shown on a browse page'), env.shown());
    t(n('...hidden from screen readers'), env.el().getAttribute('aria-hidden') === 'true');
    // The page's time runs from 14:05:58.5 only now.
    env.release();
    const before = env.text();
    // Due 1.5 s after the release; the wide limit is for a slow machine.
    t(n('the minute turns over without a key press'), await waitFor(() => env.text() !== before, 15000) &&
      env.text() === TIME.format(env.now()) && /:06/.test(env.text()), JSON.stringify(env.text()));

    // Back from the background: the time at once, not at the next minute.
    let isHidden = false;
    Object.defineProperty(env.doc, 'hidden', { get: () => isHidden, configurable: true });
    env.clock.offset += 10 * MIN;
    isHidden = true;
    env.doc.dispatchEvent(new env.win.Event('visibilitychange'));
    t(n('in the background nothing is redrawn'), /:06/.test(env.text()), env.text());
    isHidden = false;
    env.doc.dispatchEvent(new env.win.Event('visibilitychange'));
    t(n('back from the background: the time caught up at once'), env.text() === TIME.format(env.now()) && /:16/.test(env.text()),
      env.text());

    env.toggle('showWatchTime');
    t(n('Show Watch Time: the watch time after the time'), env.text() === TIME.format(env.now()) + ' \u00b7 0m watched',
      JSON.stringify(env.text()));
    env.toggle('showWatchTime');
    t(n('...and the time alone without it'), env.text() === TIME.format(env.now()), JSON.stringify(env.text()));

    // The setting, cycled in the panel.
    const mode = env.cycleClock();
    t(n('Date and Time: the date with the time, at once'), mode === 'Date and time' &&
      env.text() === DATETIME.format(env.now()) && /^Mar 7/.test(env.text()), JSON.stringify(env.text()));
    t(n('...the setting is stored'), await waitFor(() => env.stored().clockMode === 'datetime', 1000));
    const els = env.doc.querySelectorAll('.webOs-watch').length;
    t(n('...in the same clock'), els === 1, String(els));

    // Day, Date and Time: in English the weekday comes before the date.
    const day = env.cycleClock();
    t(n('Day, Date and Time: the weekday, the date and the time, at once'), day === 'Short day, date, time' &&
      env.text() === DAYDATETIME.format(env.now()) && /^Sat, Mar 7/.test(env.text()), JSON.stringify(env.text()));
    t(n('...the setting is stored'), await waitFor(() => env.stored().clockMode === 'daydatetime', 1000));
    t(n('...in the same clock'), env.doc.querySelectorAll('.webOs-watch').length === 1);
    // Full Day, Date and Time: the weekday written out, for languages that
    // shorten it to a single letter (Hungarian).
    const fullDay = env.cycleClock();
    t(n('Full Day, Date and Time: the whole weekday, the date and the time, at once'), fullDay === 'Full day, date, time' &&
      env.text() === FULLDAYDATETIME.format(env.now()) && /^Saturday, Mar 7/.test(env.text()), JSON.stringify(env.text()));
    t(n('...the setting is stored'), await waitFor(() => env.stored().clockMode === 'fulldaydatetime', 1000));
    t(n('...in the same clock'), env.doc.querySelectorAll('.webOs-watch').length === 1);

    // A focus change just before: its delayed check comes after the clock is gone.
    env.doc.body.dispatchEvent(new env.win.FocusEvent('focusin', { bubbles: true }));
    const off = env.cycleClock();
    t(n('Off: the clock is gone'), off === 'Off' && !env.el());
    env.stateChange(1);
    env.doc.body.dispatchEvent(new env.win.FocusEvent('focusin', { bubbles: true }));
    env.clock.offset += 5 * MIN;
    isHidden = false;
    env.doc.dispatchEvent(new env.win.Event('visibilitychange'));
    await sleep(100);
    t(n('...and stays gone through player, focus and visibility events'), !env.el());

    t(n('Time again: one clock, with the time'), env.cycleClock() === 'Time' &&
      env.doc.querySelectorAll('.webOs-watch').length === 1 && env.text() === TIME.format(env.now()), env.text());
    t(n('the clock: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- A country that has changed its time since the TV's Chromium was made ----
  // webOS 3 and 4 format local times by a time zone table of their own, while Date
  // asks the TV: in Türkiye, which has kept its summer time since, an hour behind
  // all winter.
  {
    const env = boot({ clockMode: 'time', timeRemainingMode: 'end' }, MID, false, true);
    await sleep(100);
    const stale = new env.win.Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: 'numeric' }).format(MID);
    t(n('old time zone table: the clock shows the TV\'s time'), stale === '2:00 PM' && env.text() === '3:00 PM', `${stale} ${env.text()}`);
    env.cycleClock();
    t(n('...with the date too'), env.text() === 'Mar 7, 3:00 PM', env.text());

    const label = videoOf(env, 600);
    await sleep(1500);
    const end = label.firstChild.getAttribute('data-foxtended-remaining');
    t(n('...and a video of 10 minutes ends 10 minutes later'), end === 'ends 3:10 PM', String(end));
    t(n('old time zone table: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- 12 or 24 hours ----
  for (const old of [false, true]) {
    for (const [lang, own, of12, of24, dated] of [
      ['en-US', '12:05 AM, 12:05 PM, 2:05 PM', '12:05 AM, 12:05 PM, 2:05 PM', '00:05, 12:05, 14:05', 'Mar 7, 00:05'],
      ['hu-HU', '0:05, 12:05, 14:05', 'de. 12:05, du. 12:05, du. 2:05', '0:05, 12:05, 14:05', 'm\u00e1rc. 7. 0:05']
    ]) {
      const made = [];
      const tv = (win) => {
        win.Intl.DateTimeFormat = tvFormat(win.Intl.DateTimeFormat, old, made);
        if (old) delete win.Intl.Locale;
        Object.defineProperty(win.navigator, 'language', { get: () => lang, configurable: true });
      };
      const where = `${lang}, ${old ? 'an old' : 'a newer'} engine`;
      for (const [stored, texts] of [['24h', of24], ['12h', of12]]) {
        const set = boot({ clockMode: 'time', clockHours: stored }, new Date(2026, 2, 7, 0, 5, 10), true, false, tv);
        await sleep(100);
        t(n(`${where}, ${stored} from the start: five past midnight`), set.text() === texts.split(', ')[0], set.text());
      }
      made.length = 0;
      const env = boot({ clockMode: 'time', timeRemainingMode: 'end' }, MID, true, false, tv);
      await sleep(100);
      const label = videoOf(env, 600);
      const end = () => label.firstChild.getAttribute('data-foxtended-remaining');
      const goTo = (hour) => {
        env.clock.held = new Date(2026, 2, 7, hour, 5, 10).getTime();
        env.doc.dispatchEvent(new env.win.Event('visibilitychange'));
      };
      const day = () => [0, 12, 14].map((hour) => { goTo(hour); return env.text(); }).join(', ');
      t(n(`${where}: the hours as the language has them`), day() === own && JSON.parse(made[0]).hour12 === undefined && JSON.parse(made[0]).hourCycle === undefined, `${day()} ${made[0]}`);
      goTo(0);
      await sleep(1100);
      const hours = setting(env.win, 'clockHours');
      t(n('...As the TV by default'), hours.value === 'As the TV', hours.value);
      hours.pick('24 hours');
      t(n('...24 hours: the clock at once'), env.text() === of24.split(', ')[0], env.text());
      t(n('...and the time the video ends'), end() === 'ends ' + of24.split(', ')[0].replace('05', '15'), String(end()));
      t(n('...through the day'), day() === of24, day());
      hours.pick('12 hours');
      t(n('...12 hours'), day() === of12, day());
      goTo(14);
      hours.pick('As the TV');
      t(n('...as the TV again'), env.text() === own.split(', ')[2] && day() === own, day());
      t(n('...one formatter for each'), made.length === 3, made.join(' '));
      for (const text of ['24 hours', '12 hours', 'As the TV', '24 hours']) hours.pick(text);
      t(n('...none is made a second time'), made.length === 3, made.join(' '));
      goTo(0);
      env.cycleClock();
      t(n('...24 hours with the date'), env.text() === dated, env.text());
      t(n('...stored'), await waitFor(() => env.stored().clockHours === '24h', 1000), env.stored().clockHours);
      t(n('...no page errors'), env.errors.length === 0, env.errors.join(' | '));
    }
  }
  {
    const env = boot({ clockMode: 'time' }, MID);
    await sleep(100);
    const label = videoOf(env, 600);
    await sleep(1100);
    setting(env.win, 'clockHours').pick('24 hours');
    t(n('24 hours with Time left off: nothing beside the video\'s length'), env.text() === '15:00' && !label.firstChild.hasAttribute('data-foxtended-remaining'),
      `${env.text()} ${label.firstChild.getAttribute('data-foxtended-remaining')}`);
  }

  // ---- OLED-Care Mode ----
  {
    const env = boot({ clockMode: 'datetime', enableOledCareMode: true }, MID);
    await sleep(100);
    t(n('Date and Time from the start'), env.text() === DATETIME.format(env.now()), env.text());
    // No style of its own for it: the clock and its text stay as they are.
    const intact = () =>
      env.doc.querySelectorAll('.webOs-watch').length === 1 && env.text() === DATETIME.format(env.now());
    env.toggle('enableOledCareMode');
    await sleep(50);
    t(n('OLED-Care switched off: still one clock, with the date and time'), intact(), env.text());
    env.toggle('enableOledCareMode');
    await sleep(50);
    t(n('...and on again: the same'), intact(), env.text());
    t(n('OLED-Care: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- Clock Background ----
  {
    const env = boot({ clockMode: 'time' }, MID);
    await sleep(100);
    const faint = () => env.doc.querySelector('.webOs-watch').classList.contains('foxtended-clock-faint');
    t(n('Clock Background: Glass by default'), !faint());
    const bg = setting(env.win, 'clockBackground');
    const v = bg.step();
    await sleep(50);
    t(n('...Faint from the panel marks the clock'), v === 'Faint' && faint(), v);
    t(n('...and is stored'), await waitFor(() => env.stored().clockBackground === 'faint', 1000));
    bg.step();
    await sleep(50);
    t(n('...and Glass again'), !faint());
    t(n('...its row can be used with the clock on'), !bg.dead);
    // On to Off, through the date modes.
    for (let i = 0; i < 5 && env.cycleClock() !== 'Off'; i++) { /* next mode */ }
    await sleep(50);
    t(n('...and waits for the clock once that is off'), bg.dead && /Turn on the clock first/.test(bg.text), bg.text);
    // The settings are saved a moment later: Glass is stored before the click.
    t(n('...Glass is stored'), await waitFor(() => env.stored().clockBackground === 'glass', 1000));
    bg.click();
    await sleep(50);
    t(n('...a click on it changes nothing'), bg.value === 'Glass' && env.stored().clockBackground === 'glass', bg.value + ' ' + env.stored().clockBackground);
    t(n('Clock Background: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- A playlist page: top left ----
  {
    const env = boot({ clockMode: 'time' }, MID);
    await sleep(100);
    const left = () => env.doc.querySelector('.webOs-watch').classList.contains('foxtended-clock-left');
    t(n('the clock is not on the left on Home'), !left());
    for (const [hash, want] of [['#/browse?c=VLWL', true], ['#/browse?c=FEtopics', false], ['#/browse?c=VLPLabc&list=x', true], ['#/watch?v=abc&list=PLabc', false]]) {
      env.win.location.hash = hash;
      await sleep(50);
      t(n('...' + hash + (want ? ': left' : ': not left')), left() === want);
    }
    t(n('playlist page: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- Off ----
  {
    const env = boot({}, MID);
    await sleep(100);
    t(n('Clock in UI off by default: no clock'), !env.el());
  }
  // ---- Over a video ----
  {
    const env = boot({ clockMode: 'time' }, MID);
    await sleep(100);
    const { doc } = env;
    doc.body.className = 'WEB_PAGE_TYPE_WATCH';
    const player = doc.createElement('ytlr-watch-default');
    player.tabIndex = -1;
    const control = doc.createElement('button');
    player.appendChild(control);
    doc.querySelector('ytlr-app').appendChild(player);

    // Playing, with the focus on the page: hidden.
    if (doc.activeElement && doc.activeElement !== doc.body) doc.activeElement.blur();
    env.stateChange(1);
    t(n('a video playing, nothing focused: the clock hides'), await waitFor(env.hidden, 1000), env.el().style.display);

    // The controls up (a button in the player focused): shown.
    control.focus();
    t(n('the player controls focused: the clock shows'), await waitFor(env.shown, 1000), env.el().style.display);

    // Buffering (state 3) and an unknown state are no reason to look again.
    player.setAttribute('hybridnavfocusable', 'true');
    env.stateChange(3);
    await sleep(150);
    t(n('a buffering player does not move the clock'), env.shown(), env.el().style.display);
    env.stateChange(2);
    t(n('paused, the player taking the focus: hidden'), await waitFor(env.hidden, 1000), env.el().style.display);

    player.removeAttribute('hybridnavfocusable');
    env.stateChange(-1);
    t(n('...and shown again when it gives it back'), await waitFor(env.shown, 1000), env.el().style.display);

    player.focus();
    t(n('the player element itself focused: hidden'), await waitFor(env.hidden, 1000), env.el().style.display);
    control.focus();
    await waitFor(env.shown, 1000);

    // YouTube's full-screen overlay over the player.
    const overlay = doc.createElement('div');
    overlay.className = 'AmQJbe';
    player.appendChild(overlay);
    env.stateChange(1);
    t(n('the player overlay up: hidden'), await waitFor(env.hidden, 1000), env.el().style.display);

    // Keep the Clock On During Playback.
    env.toggle('clockDuringPlayback');
    t(n('Keep the Clock On During Playback: shown at once over the video'), env.shown(), env.el().style.display);
    if (doc.activeElement && doc.activeElement !== doc.body) doc.activeElement.blur();
    env.stateChange(1);
    await sleep(150);
    t(n('...and stays shown while the video plays'), env.shown(), env.el().style.display);
    env.toggle('clockDuringPlayback');
    t(n('switched off: hidden again over the video'), await waitFor(env.hidden, 1000), env.el().style.display);

    // Not in the menus: with a video as before, and gone on the other pages. What a focus move or a setting
    // still has waiting comes first, so only the page change is left to act.
    const page = async (cls) => { await sleep(150); doc.body.className = cls; await sleep(150); };
    overlay.remove();
    control.focus();
    env.toggle('clockHiddenInMenus');
    t(n('Not in the menus: still shown with the player controls'), await waitFor(env.shown, 1000), env.el().style.display);
    player.remove();
    await page('WEB_PAGE_TYPE_BROWSE');
    t(n('...gone on a browse page, with no key pressed'), env.hidden(), env.el().style.display);
    // webOS 3 makes a frame for any write to a style, the same value too.
    const writes = [];
    let display = env.el().style.display;
    Object.defineProperty(env.el().style, 'display', { configurable: true, get: () => display, set: (v) => { writes.push(v); display = v; } });
    // The settings keep the focus, and the first switch above left them open: they do not close in their first half second.
    await sleep(500);
    env.win.foxtended_showOptionsPanel(false);
    const tiles = [0, 1].map(() => doc.querySelector('ytlr-app').appendChild(doc.createElement('button')));
    const move = async (to) => {
      tiles[to].focus();
      await sleep(150);
      return doc.activeElement === tiles[to];
    };
    const moved = [await move(0), await move(1), await move(0), await move(1)].join();
    t(n('...four focus moves there write nothing to it'), moved === 'true,true,true,true' && writes.length === 0, `${moved} / ${writes}`);
    display = 'block';
    t(n('...one that finds it shown hides it'), await move(0) && writes.join() === 'none' && env.hidden(), writes.join());
    delete env.el().style.display;
    for (const tile of tiles) tile.remove();
    env.toggle('clockDuringPlayback');
    t(n('...also with Also during a video on'), env.hidden(), env.el().style.display);
    await page('WEB_PAGE_TYPE_SHORTS');
    t(n('...and shown on Shorts with it'), env.shown(), env.el().style.display);
    env.toggle('clockDuringPlayback');
    await page('WEB_PAGE_TYPE_BROWSE');
    env.toggle('clockHiddenInMenus');
    t(n('...switched off: back on the browse page at once'), env.shown(), env.el().style.display);
    doc.querySelector('ytlr-app').appendChild(player);
    await page('WEB_PAGE_TYPE_WATCH');

    // The video closed: no player, the clock back.
    player.remove();
    doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    env.stateChange(-1);
    t(n('the player gone: shown again'), await waitFor(env.shown, 1000), env.el().style.display);
    t(n('over a video: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- Only after a key press ----
  const press = (env, c = 40, init) => trustedKey(env.win, c, undefined, 'keydown', init);
  const display = (env) => env.el().style.display;
  const right = (env) => env.text() === TIME.format(env.now());
  // What is written to the clock from here on: a style, or the text.
  const watched = (env) => {
    const writes = [];
    let value = display(env);
    Object.defineProperty(env.el().style, 'display', { configurable: true, get: () => value, set: (v) => { writes.push(v); value = v; } });
    new env.win.MutationObserver((list) => { list.forEach(() => { writes.push('text'); }); }).observe(env.el(), { childList: true, characterData: true, subtree: true });
    return writes;
  };
  // Two minutes without a key, with what YouTube does by itself: the focus, the player's state and the page change.
  const goOn = async (env) => {
    await sleep(120000);
    env.doc.body.dispatchEvent(new env.win.FocusEvent('focusin', { bubbles: true }));
    await sleep(100);
    for (const state of [1, 2, -1]) { env.stateChange(state); await sleep(100); }
    env.win.dispatchEvent(new env.win.CustomEvent('foxtended-page-update', { detail: {} }));
    await sleep(100);
  };
  {
    const env = boot({ clockMode: 'time' }, MID);
    await sleep(2000);
    press(env);
    const was = env.text();
    await sleep(61000);
    t(n('Only after a key press is off: the clock stays, the minute turns'), env.shown() && was === '3:00 PM' && env.text() === '3:01 PM', `${display(env)} ${was} ${env.text()}`);
    const writes = watched(env);
    await goOn(env);
    t(n('...two minutes more write its text twice, its style never'), writes.join() === 'text,text', writes.join());
  }
  {
    const env = boot({ clockMode: 'time', clockOnlyAfterKey: true }, MID);
    await sleep(2000);
    press(env);
    await sleep(9999);
    const before = display(env);
    await sleep(1);
    t(n('Only after a key press: there for 9,999 ms after a key, gone at 10,000'), before === 'block' && env.hidden(), `${before} ${display(env)}`);
    for (const ms of [4000, 4000, 0]) { press(env); await sleep(ms); }
    await sleep(9999);
    const held = display(env);
    await sleep(1);
    t(n('...keys at 0, 4 and 8 s: gone at 18,000 ms'), held === 'block' && env.hidden(), `${held} ${display(env)}`);

    const old = env.text();
    const writes = watched(env);
    await goOn(env);
    t(n('...gone, it stays so for two minutes with nothing written to it, whatever YouTube does'), writes.length === 0 && env.text() === old && !right(env), `${writes.join()} ${env.text()}`);
    delete env.el().style.display;
    env.el().style.display = 'none';

    // This listener stands for YouTube's.
    let atPage = '';
    const page = () => { atPage = `${display(env)} ${right(env)}`; };
    env.doc.addEventListener('keydown', page, true);
    const key = press(env);
    env.doc.removeEventListener('keydown', page, true);
    t(n('...a key brings it back with the right time before the page has the key, and the page gets it'), atPage === 'block true' && !key.defaultPrevented, `${atPage} ${key.defaultPrevented}`);
    await sleep(61000);
    press(env);
    await sleep(9000);
    press(env);
    await sleep(9000);
    press(env);
    const turned = env.text();
    for (let i = 0; i < 8; i++) { await sleep(9000); press(env); }
    t(n('...while keys come the minute turns as ever'), env.shown() && env.text() !== turned && right(env), `${turned} ${env.text()}`);

    await sleep(10000);
    const seen = [display(env)];
    press(env, 38, { props: { __foxtendedSynthetic: true } });
    seen.push(display(env));
    press(env, 1537);
    seen.push(display(env));
    press(env, 38);
    seen.push(display(env));
    t(n('...not by the app\'s own key, nor by the pointer going away; Up brings it'), seen.join() === 'none,none,none,block', seen.join());
    await sleep(130000);
    const gone = display(env);
    env.doc.dispatchEvent(new env.win.Event('visibilitychange'));
    t(n('...back from another app: there, with the right time'), gone === 'none' && env.shown() && right(env), `${gone} ${display(env)} ${env.text()}`);

    // The TV's date set while it waits: the page's own clock goes on.
    await sleep(5000);
    env.clock.offset += 3 * 60 * MIN;
    await sleep(4999);
    const waiting = display(env);
    await sleep(1);
    t(n('...the TV\'s date set meanwhile: gone as before'), waiting === 'block' && env.hidden(), `${waiting} ${display(env)}`);
    press(env);
    t(n('...and back with the new time'), env.shown() && right(env), env.text());

    // The test's clicks are no presses of the remote.
    await sleep(10000);
    const states = [display(env)];
    env.toggle('clockOnlyAfterKey');
    states.push(display(env), right(env));
    press(env);
    await sleep(61000);
    states.push(display(env), right(env));
    t(n('...switched off while it is gone: there at once, and it stays'), states.join() === 'none,block,true,block,true', states.join());
    env.toggle('clockOnlyAfterKey');
    await sleep(3000);
    setting(env.win, 'clockMode').pick('Off');
    await sleep(20000);
    const clocks = [env.doc.querySelectorAll('.webOs-watch').length];
    setting(env.win, 'clockMode').pick('Time');
    clocks.push(env.doc.querySelectorAll('.webOs-watch').length, display(env));
    await sleep(9999);
    clocks.push(display(env));
    await sleep(1);
    clocks.push(display(env));
    t(n('...the clock off for 20 s and on again: 10 s from then'), clocks.join() === '0,1,block,block,none', clocks.join());
    setting(env.win, 'clockMode').pick('Off');
    press(env);
    t(n('...no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // Where it shows is for the other rows to say.
    const env = boot({ clockMode: 'time', clockOnlyAfterKey: true, clockHiddenInMenus: true }, MID);
    await sleep(12000);
    press(env);
    const seen = [display(env)];
    env.doc.body.className = 'WEB_PAGE_TYPE_WATCH';
    await sleep(150);
    seen.push(display(env));
    t(n('Only after a key press with Not in the menus: a key shows it with a video alone'), seen.join() === 'none,block', seen.join());
  }
  {
    const env = boot({ clockMode: 'time', clockOnlyAfterKey: true }, MID);
    env.doc.body.className = 'WEB_PAGE_TYPE_WATCH';
    const player = env.doc.querySelector('ytlr-app').appendChild(env.doc.createElement('ytlr-watch-default'));
    player.setAttribute('hybridnavfocusable', 'true');
    await sleep(12000);
    press(env);
    const seen = [display(env)];
    player.removeAttribute('hybridnavfocusable');
    player.appendChild(env.doc.createElement('button')).focus();
    await sleep(100);
    seen.push(display(env));
    t(n('...without Also during a video: a key does not put it over the bare video, but beside the controls'), seen.join() === 'none,block', seen.join());
  }
  {
    // The bundle runs before the parser has reached <body>. The emoji fix of webOS 3 and 4 is off: it needs <body> at once.
    let onReady = null;
    const env = boot({ clockMode: 'time', enableLegacyEmojiFix: false }, MID, false, false, (win) => {
      const { document: doc } = win;
      const add = doc.addEventListener;
      const ready = [];
      doc.addEventListener = function (type, fn, options) {
        if (type === 'DOMContentLoaded') ready.push(fn); else add.call(this, type, fn, options);
      };
      const { body } = doc;
      body.remove();
      onReady = () => { doc.documentElement.appendChild(body); ready.forEach((fn) => { fn.call(doc, new win.Event('DOMContentLoaded')); }); };
    });
    const before = env.doc.querySelectorAll('.webOs-watch').length;
    onReady();
    t(n('started before <body> is there: the clock comes with it'), before === 0 && env.shown() && right(env) && env.errors.length === 0,
      `${before} ${env.text()} ${env.errors.join(' | ')}`);
  }
  {
    // A TV that takes 20 s to show YouTube's first page.
    const env = boot({ clockMode: 'time', clockOnlyAfterKey: true }, MID, false, false, (win) => { win.document.body.className = ''; });
    await sleep(20200);
    const seen = [display(env)];
    env.doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await sleep(10299);
    seen.push(display(env));
    await sleep(1);
    seen.push(display(env));
    t(n('...at the start: it goes 10 s after the first page came'), seen.join() === 'none,block,none', seen.join());
  }
});
