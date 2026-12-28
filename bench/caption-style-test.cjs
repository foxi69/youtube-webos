/**
 * caption-style.js: YouTube's caption style record is renewed before it runs
 * out, copied to the settings and written back when it is gone; Subtitle
 * Position lifts the caption area with a class on <html>.
 *
 * Usage: node bench/caption-style-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage, wait, UA, setting } = require('./harness.cjs');

const KEY = 'yt-player-caption-display-settings';
const DAY = 24 * 60 * 60 * 1000;
const STYLE = JSON.stringify({ fontSizeIncrement: 2, color: '#ffff00', background: '#000000' });

function boot(config, storage, setup) {
  let NS;
  const page = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_BROWSE',
    userAgent: UA.webos23,
    launchParams: '{}',
    raf: 'timer',
    config: Object.assign({ enableSponsorBlock: false, enableAutoLogin: false }, config),
    storage,
    consoleErrors: false,
    restoreRemove: false,
    setup: (w) => { NS = w.JSON.stringify; if (setup) setup(w); },
    fetch: () => Promise.reject(new Error('offline'))
  });
  page.parse = (obj) => page.win.JSON.parse(NS(obj));
  return page;
}

/**
 * What the player shows of a caption track, as its parser takes it: each word
 * from its own time to the end of its line. A line with no length, or 0, is
 * 5 s long. One without a list of words throws there, and the video then has
 * no subtitles at all.
 */
function shown(track) {
  const out = [];
  for (const event of track.events) {
    if (event.id) continue; // a window
    for (let i = 0; i < event.segs.length; i++) {
      const { utf8, tOffsetMs = 0 } = event.segs[i];
      out.push(`${event.tStartMs + tOffsetMs}-${event.tStartMs + (event.dDurationMs || 5000)} ${utf8}`);
    }
  }
  return out.join(' | ');
}

const record = (win) => JSON.parse(win.localStorage.getItem(KEY) || 'null');
const settings = (win) => JSON.parse(win.localStorage.getItem('foxtended-configuration') || '{}');

const { t, run } = createReporter();

run(async () => {
  // ---- A record about to run out ----
  {
    const now = Date.now();
    const { win, errors } = boot({}, { [KEY]: JSON.stringify({ data: STYLE, expiration: now + 2 * DAY, creation: now - 28 * DAY }) });
    await wait(400);
    const r = record(win);
    t('a record running out is moved a year on', !!r && r.data === STYLE && r.expiration > now + 300 * DAY, JSON.stringify(r));
    t('...keeping its creation time', !!r && r.creation === now - 28 * DAY);
    t('...and its style is copied to the settings', !!settings(win).captionStyleBackup && settings(win).captionStyleBackup[KEY] === STYLE,
      JSON.stringify(settings(win).captionStyleBackup));
    t('...with no page error', errors.length === 0, errors[0]);
  }

  // ---- A record far from running out is left alone ----
  {
    const now = Date.now();
    const raw = JSON.stringify({ data: STYLE, expiration: now + 200 * DAY, creation: now });
    // An older style in the copy: the look takes the record's, which shows it ran.
    const OLD = JSON.stringify({ fontSizeIncrement: 0 });
    const { win } = boot({ captionStyleBackup: { [KEY]: OLD } }, { [KEY]: raw });
    await wait(400);
    t('a record with long to go: precondition: looked at, its style copied', !!settings(win).captionStyleBackup &&
      settings(win).captionStyleBackup[KEY] === STYLE, JSON.stringify(settings(win).captionStyleBackup));
    t('a record with long to go is not rewritten', win.localStorage.getItem(KEY) === raw);
  }

  // ---- A record that is gone comes back from the copy ----
  {
    const now = Date.now();
    const { win } = boot({ captionStyleBackup: { [KEY]: STYLE } });
    await wait(50);
    const r = record(win);
    t('a record that is gone is written back from the copy', !!r && r.data === STYLE && r.expiration > now + 300 * DAY, JSON.stringify(r));
  }

  // ---- Nothing to keep, and a record that is not YouTube's ----
  {
    // The look is seen asking for the record, so "nothing" is its answer.
    let asked = 0;
    const { win, errors } = boot({}, undefined, (w) => {
      const get = w.Storage.prototype.getItem;
      w.Storage.prototype.getItem = function (key) { if (key === KEY) asked++; return get.call(this, key); };
    });
    await wait(50);
    t('no record and no copy: precondition: the record was looked for', asked > 0, String(asked));
    t('no record and no copy: nothing written', win.localStorage.getItem(KEY) === null && errors.length === 0);
    const odd = boot({}, { [KEY]: 'not json' });
    await wait(50);
    t('a record that is not JSON is left as it is', odd.win.localStorage.getItem(KEY) === 'not json' && odd.errors.length === 0);
  }

  // ---- Subtitle Position ----
  {
    const { win } = boot({ captionStyleBackup: { [KEY]: STYLE }, subtitlePosition: 'high' });
    await wait(50);
    t('Subtitle Position Highest puts its class on <html>', win.document.documentElement.classList.contains('foxtended-subs-high') &&
      !!win.document.getElementById('foxtended-subtitle-position'));
    const css = win.document.getElementById('foxtended-subtitle-position').textContent;
    t('...and its rule lifts each caption window', /html\.foxtended-subs-high \.ytp-caption-window-container \.caption-window \{ transform: translateY\(-16vh\)/.test(css), css);
    // On the TV the caption area is static and 0 px high: a transform on it makes
    // it the windows' containing block, and they went above the top of the screen.
    t('...and leaves the caption area itself alone', !/\.ytp-caption-window-container \{/.test(css), css);
  }
  {
    const { win } = boot({ subtitlePosition: 'default' });
    await wait(50);
    t('Subtitle Position Default: no class, no stylesheet',
      !win.document.documentElement.className.includes('foxtended-subs') && !win.document.getElementById('foxtended-subtitle-position'));
  }
  // ---- Subtitle Position changed in the panel ----
  {
    const { win, errors } = boot({ subtitlePosition: 'high' });
    const classes = () => [...win.document.documentElement.classList].filter((c) => c.startsWith('foxtended-subs')).join(' ');
    const row = setting(win, 'subtitlePosition');
    t('the settings have the Position row, on Highest', row.value === 'Highest' && classes() === 'foxtended-subs-high', row.value + ' ' + classes());
    t('set back to Normal: the lift is gone', row.step() === 'Normal' && classes() === '', row.value + ' [' + classes() + ']');
    t('...and on to Higher: its lift alone', row.step() === 'Higher' && classes() === 'foxtended-subs-raised', row.value + ' [' + classes() + ']');
    t('...with no page error', errors.length === 0, errors[0]);
  }
  // ---- A style changed just before the app goes to the background ----
  {
    const now = Date.now();
    const { win } = boot({ captionStyleBackup: { [KEY]: STYLE } }, { [KEY]: JSON.stringify({ data: STYLE, expiration: now + 200 * DAY, creation: now }) });
    await wait(300);
    const NEW = JSON.stringify({ fontSizeIncrement: 3 });
    win.localStorage.setItem(KEY, JSON.stringify({ data: NEW, expiration: now + 200 * DAY, creation: now }));
    Object.defineProperty(win.document, 'hidden', { configurable: true, get: () => true });
    win.document.dispatchEvent(new win.Event('visibilitychange'));
    // At once, with no wait: the TV can suspend the app right after.
    const kept = settings(win).captionStyleBackup;
    t('going to the background: the new style is copied and written at once', !!kept && kept[KEY] === NEW, JSON.stringify(kept));
  }
  // ---- Subtitle Delay ----
  {
    const track = () => ({ wireMagic: 'pb3', events: [{ tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: 'a' }] }, { tStartMs: 300 }, { id: 1 }] });
    const later = boot({ subtitleDelay: 'p500' });
    await wait(50);
    const shifted = later.parse(track());
    t('0.5 s Later: each event starts 500 ms later', shifted.events[0].tStartMs === 1500 && shifted.events[1].tStartMs === 800 &&
      shifted.events[0].dDurationMs === 2000, JSON.stringify(shifted.events));
    const earlier = boot({ subtitleDelay: 'm500' });
    await wait(50);
    const back = earlier.parse(track());
    t('0.5 s Earlier: 500 ms earlier, never before 0', back.events[0].tStartMs === 500 && back.events[1].tStartMs === 0,
      JSON.stringify(back.events));
    // A line cut at 0 ends where it would have: 0.3-1.3 s, moved 0.5 s earlier,
    // is 0-0.8 s. One over by then (0.1-0.4 s) is not shown, for 5 s least of all.
    const lines = () => ({ wireMagic: 'pb3', events: [
      { tStartMs: 100, dDurationMs: 300, segs: [{ utf8: 'over' }] },
      { tStartMs: 300, dDurationMs: 1000, segs: [{ utf8: 'cut' }] },
      { tStartMs: 4200, dDurationMs: 1800, segs: [{ utf8: 'whole' }] }] });
    t('three lines, 0.5 s Later: precondition: all three are shown',
      shown(later.parse(lines())) === '600-900 over | 800-1800 cut | 4700-6500 whole', shown(later.parse(lines())));
    t('0.5 s Earlier: a line cut at 0 keeps its end, one already over is not shown',
      shown(earlier.parse(lines())) === '0-800 cut | 3700-5500 whole', shown(earlier.parse(lines())));
    // Automatic subtitles time each word from the start of its line, here 0.3 s.
    const words = () => ({ wireMagic: 'pb3', events: [{ tStartMs: 300, dDurationMs: 3000, wWinId: 1, segs: [
      { utf8: 'one' }, { utf8: 'two', tOffsetMs: 100 }, { utf8: 'three', tOffsetMs: 600 }, { utf8: 'four', tOffsetMs: 1200 }] }] });
    t('...the words of automatic subtitles come later with their line',
      shown(later.parse(words())) === '800-3800 one | 900-3800 two | 1400-3800 three | 2000-3800 four', shown(later.parse(words())));
    t('...and 0.5 s earlier when their line is cut at 0, none before 0',
      shown(earlier.parse(words())) === '0-2800 one | 0-2800 two | 400-2800 three | 1000-2800 four', shown(earlier.parse(words())));
    // The windows the lines are placed in: a length of 0 is to the end of the video.
    const windows = earlier.parse({ wireMagic: 'pb3', events: [
      { tStartMs: 0, dDurationMs: 60000, id: 1 }, { tStartMs: 0, dDurationMs: 400, id: 2 }, { tStartMs: 0, dDurationMs: 0, id: 3 }, { tStartMs: 0, id: 4 }] });
    t('...a window ends 0.5 s earlier too, one over by then does not stay, one with no end keeps none',
      windows.events.map((e) => e.dDurationMs).join() === '59500,1,0,' && windows.events.every((e) => e.tStartMs === 0),
      JSON.stringify(windows.events));
    const reordered = later.parse({ events: [{ tStartMs: 1000, dDurationMs: 2000 }], wireMagic: 'pb3' });
    t('a track with wireMagic after its events is moved too', reordered.events[0].tStartMs === 1500, JSON.stringify(reordered.events));
    const other = later.parse({ responseContext: {}, events: [{ tStartMs: 1000 }] });
    t('a response that is no caption track is left alone', other.events[0].tStartMs === 1000);
    const off = boot({ subtitleDelay: 'off' });
    await wait(50);
    t('Off: the track as it came', off.parse(track()).events[0].tStartMs === 1000);
  }
});
