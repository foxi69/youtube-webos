/**
 * The clock in the corner (src/watch.js): the time or the date and time from
 * the Clock in UI setting, kept to the minute without a keypress, caught up
 * when the TV comes back from the background, OLED-Care's black style, and
 * when it hides over a playing video and shows again (focus, the player's
 * state, Keep the Clock On During Playback).
 *
 *   node bench/clock-test.cjs <bundle> [legacy|modern]
 *
 * watch-time-test covers the watch time after the clock; nothing ran the
 * date mode, the minute timer, the hiding or the switching off and on.
 * The page's clock is a fake the test sets (real time plus an offset); the
 * text is compared with what Intl gives for that time.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait: sleep, until: waitFor } = require('./harness.cjs');

// `modern`: the modern bundle (webOS 22 and newer), in a Chrome 87 environment
// with a webOS 23 user agent, instead of the legacy one in a Chrome 38 one.
const { modern } = flavorFromArgs();
const code = readBundle();
const GREEN = 404;
const MIN = 60000;

const { t, run } = createReporter();

const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: 'numeric' });
const DATETIME = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' });
const DAYDATETIME = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' });
const FULLDAYDATETIME = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: 'numeric' });

/** The bundle with the clock settings `cfg`; the page's time starts at `start`. */
// A time well inside a minute, for the cases that compare the clock's text
// with the time: with the real time, a minute turning between the drawing
// and the comparison failed them now and then (seen with the tests running
// side by side).
const MID = new Date(2026, 2, 7, 15, 0, 10);

function boot(cfg, start, hold = false) {
  // The page's time stands still at `start` while the bundle loads (and, with
  // `hold`, until release()), so a slow start (CI, coverage) does not carry it
  // past the minute the test is about.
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
      // Set before the environment, which takes it away again on the legacy build.
      win.fetch = () => new Promise(() => {});
      RealDate = win.Date;
      class FakeDate extends RealDate {
        constructor(...args) { if (args.length) super(...args); else super(pageNow()); }
        static now() { return pageNow(); }
      }
      win.Date = FakeDate;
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
  const key = (code) => {
    trustedKey(win, code);
  };
  const panelOpen = () => { const p = doc.querySelector('.ytaf-ui-container'); return !!p && p.style.display !== 'none'; };
  // The panel row of a setting, by its label.
  const withPanel = (fn) => {
    if (!panelOpen()) key(GREEN);
    const out = fn();
    if (panelOpen()) key(GREEN);
    return out;
  };
  const toggle = (label) => withPanel(() => {
    const row = [...doc.querySelectorAll('.ytaf-ui-container label')].find((l) => l.textContent.trim() === label);
    const input = row.querySelector('input');
    input.checked = !input.checked;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
  });
  // Clock in UI is a cycle row: OK steps Off -> Time -> Date and Time -> Off.
  const cycleRow = (re) => withPanel(() => {
    const row = [...doc.querySelectorAll('.ytaf-ui-container .shortcut-control-row')]
      .find((r) => re.test(r.textContent));
    row.click();
    return row.querySelector('.current-value').textContent;
  });
  const cycleClock = () => cycleRow(/Clock in UI/);
  const stateChange = (state) => win.dispatchEvent(new win.CustomEvent('yt-player-state-change', { detail: { state } }));
  return { win, doc, errors, clock, release, now, el, text, shown, hidden, toggle, cycleRow, cycleClock, stateChange, stored: () => JSON.parse(win.localStorage.getItem('ytaf-configuration')) };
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
    // Due 1.5 s after the release; the wide limit only keeps a stalled CI
    // machine from failing a correct clock, the check itself is unchanged.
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

    env.toggle('Show Watch Time With the Clock');
    t(n('Show Watch Time: the watch time after the time'), env.text() === TIME.format(env.now()) + ' \u00b7 0m watched',
      JSON.stringify(env.text()));
    env.toggle('Show Watch Time With the Clock');
    t(n('...and the time alone without it'), env.text() === TIME.format(env.now()), JSON.stringify(env.text()));

    // The setting, cycled in the panel.
    const mode = env.cycleClock();
    t(n('Date and Time: the date with the time, at once'), mode === 'Date and Time' &&
      env.text() === DATETIME.format(env.now()) && /^Mar 7/.test(env.text()), JSON.stringify(env.text()));
    t(n('...the setting is stored'), await waitFor(() => env.stored().clockMode === 'datetime', 1000));
    const els = env.doc.querySelectorAll('.webOs-watch').length;
    t(n('...in the same clock'), els === 1, String(els));

    // Day, Date and Time: in English the weekday before the date (discussion #302).
    const day = env.cycleClock();
    t(n('Day, Date and Time: the weekday, the date and the time, at once'), day === 'Day, Date and Time' &&
      env.text() === DAYDATETIME.format(env.now()) && /^Sat, Mar 7/.test(env.text()), JSON.stringify(env.text()));
    t(n('...the setting is stored'), await waitFor(() => env.stored().clockMode === 'daydatetime', 1000));
    t(n('...in the same clock'), env.doc.querySelectorAll('.webOs-watch').length === 1);
    // Full Day, Date and Time: the weekday written out, for languages whose
    // short weekday is a single letter (Hungarian "P" for péntek).
    const fullDay = env.cycleClock();
    t(n('Full Day, Date and Time: the whole weekday, the date and the time, at once'), fullDay === 'Full Day, Date and Time' &&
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

  // ---- OLED-Care Mode ----
  {
    const env = boot({ clockMode: 'datetime', enableOledCareMode: true }, MID);
    await sleep(100);
    t(n('Date and Time from the start'), env.text() === DATETIME.format(env.now()), env.text());
    // The clock has no style of its own for it: switching it leaves the
    // clock and its text as they are.
    const intact = () =>
      env.doc.querySelectorAll('.webOs-watch').length === 1 && env.text() === DATETIME.format(env.now());
    env.toggle('OLED-Care Mode (True Black UI)');
    await sleep(50);
    t(n('OLED-Care switched off: still one clock, with the date and time'), intact(), env.text());
    env.toggle('OLED-Care Mode (True Black UI)');
    await sleep(50);
    t(n('...and on again: the same'), intact(), env.text());
    t(n('OLED-Care: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- Clock Background ----
  {
    const env = boot({ clockMode: 'time' }, MID);
    await sleep(100);
    const faint = () => env.doc.querySelector('.webOs-watch').classList.contains('ytaf-clock-faint');
    t(n('Clock Background: Glass by default'), !faint());
    const v = env.cycleRow(/Clock Background/);
    await sleep(50);
    t(n('...Faint from the panel marks the clock'), v === 'Faint' && faint(), v);
    t(n('...and is stored'), await waitFor(() => env.stored().clockBackground === 'faint', 1000));
    env.cycleRow(/Clock Background/);
    await sleep(50);
    t(n('...and Glass again'), !faint());
    const bgRow = () => [...env.doc.querySelectorAll('.ytaf-ui-container .shortcut-control-row')].find((r) => /Clock Background/.test(r.textContent));
    t(n('...its row is active with the clock on'), bgRow().tabIndex === 0 && bgRow().style.opacity === '1');
    // On to Off, through the date modes.
    for (let i = 0; i < 5 && env.cycleClock() !== 'Off'; i++) { /* next mode */ }
    await sleep(50);
    t(n('...greyed out and out of the focus order with the clock off'), bgRow().tabIndex === -1 && bgRow().style.opacity === '0.5', bgRow().tabIndex + ' ' + bgRow().style.opacity);
    // A Magic Remote click on the greyed row, or on either arrow, changes
    // nothing: checked after each, as Left then Right would cancel out.
    // The settings are saved a moment later: Glass is stored before the clicks.
    t(n('...Glass is stored'), await waitFor(() => env.stored().clockBackground === 'glass', 1000));
    const storedBg = 'glass';
    const [leftArrow, rightArrow] = bgRow().querySelectorAll('.arrow-btn');
    for (const [what, target] of [['row', bgRow()], ['left arrow', leftArrow], ['right arrow', rightArrow]]) {
      target.click();
      await sleep(50);
      const shownBg = bgRow().querySelector('.current-value').textContent;
      t(n('...a click on its ' + what + ' changes nothing'), shownBg === 'Glass' && env.stored().clockBackground === storedBg, shownBg + ' ' + env.stored().clockBackground);
    }
    t(n('Clock Background: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- A playlist page: top left ----
  {
    const env = boot({ clockMode: 'time' }, MID);
    await sleep(100);
    const left = () => env.doc.querySelector('.webOs-watch').classList.contains('ytaf-clock-left');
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
    env.toggle('Keep the Clock On During Playback');
    t(n('Keep the Clock On During Playback: shown at once over the video'), env.shown(), env.el().style.display);
    if (doc.activeElement && doc.activeElement !== doc.body) doc.activeElement.blur();
    env.stateChange(1);
    await sleep(150);
    t(n('...and stays shown while the video plays'), env.shown(), env.el().style.display);
    env.toggle('Keep the Clock On During Playback');
    t(n('switched off: hidden again over the video'), await waitFor(env.hidden, 1000), env.el().style.display);

    // The video closed: no player, the clock back.
    overlay.remove();
    player.remove();
    doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
    env.stateChange(-1);
    t(n('the player gone: shown again'), await waitFor(env.shown, 1000), env.el().style.display);
    t(n('over a video: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
});
