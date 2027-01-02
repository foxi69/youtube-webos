/**
 * caption-style.js: YouTube's caption style record is renewed before it runs
 * out, copied to the settings and written back when it is gone; Subtitle
 * Position lifts the caption area with a class on <html>. caption-sentences.js:
 * automatic subtitles by whole sentences.
 *
 * Usage: node bench/caption-style-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage, wait, UA, setting, stepTime } = require('./harness.cjs');
stepTime();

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
    setup: (w) => { NS = w.JSON.stringify; if (setup) setup(w); },
    fetch: () => Promise.reject(new Error('offline'))
  });
  page.parse = (obj) => page.win.JSON.parse(NS(obj));
  return page;
}

/**
 * What the player shows of a caption track: each word from its own time to the
 * end of its line. A line with no length, or 0, is 5 s long; one without a list
 * of words throws, and the video has no subtitles.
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

/**
 * An automatic track as YouTube sends it: one window, and lines that roll up in
 * it, each with its words' times. A line is [start, segment, ...].
 */
function rolling(lines) {
  const events = [{ tStartMs: 0, dDurationMs: 9000000, id: 1, wpWinPosId: 1, wsWinStyleId: 1 }];
  lines.forEach(([at, ...segs], i) => {
    if (i) events.push({ tStartMs: at - 10, dDurationMs: 2000, wWinId: 1, aAppend: 1, segs: [{ utf8: '\n' }] });
    events.push({ tStartMs: at, dDurationMs: 4000, wWinId: 1, segs });
  });
  return {
    wireMagic: 'pb3', pens: [{}], wsWinStyles: [{}, { mhModeHint: 2, juJustifCode: 0, sdScrollDir: 3 }],
    wpWinPositions: [{}, { apPoint: 6, ahHorPos: 20, avVerPos: 100, rcRows: 2, ccCols: 40 }], events
  };
}

/**
 * The lines of a text said from `at` on, a word every `step` ms, six words a line.
 * "(2000)" between two words is a pause. `gap` stands between the words of a line.
 */
function said(text, at = 0, step = 400, gap = ' ') {
  const lines = [];
  let line = null;
  for (const word of text.split(' ')) {
    const pause = /^\((\d+)\)$/.exec(word);
    if (pause) { at += Number(pause[1]); line = null; continue; }
    if (!line || line.length > 6) lines.push(line = [at]);
    line.push(line.length === 1 ? { utf8: word, acAsrConf: 0 } : { utf8: gap + word, tOffsetMs: at - line[0], acAsrConf: 0 });
    at += step;
  }
  return lines;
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
    // The caption area is 0 px high: a transform on it would put the caption
    // windows above the top of the screen.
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
    // A line cut at 0 ends where it would have: 0.3-1.3 s, moved 0.5 s earlier, is
    // 0-0.8 s. One over by then (0.1-0.4 s) is not shown.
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
  // ---- Whole sentences ----
  {
    const page = boot({ subtitleSentences: true });
    await wait(50);
    const read = (lines) => shown(page.parse(rolling(lines))).replace(/\n/g, ' / ');
    const is = (name, lines, expected) => { const got = read(lines); t(name, got === expected, got); };
    // A letter takes 70 ms to say, and a sentence stays for 2 s after its last word: "lake." is said at 3.2 s.
    const TWO = 'Good morning everyone. Today we look at the lake.';
    is('a sentence comes with its first word and goes with the next one, the last 2 s after it is said', said(TWO),
      '0-1200 Good morning everyone. | 1200-5550 Today we look at the lake.');
    is('...one shown for less than 1.2 s takes the next one along', said(TWO, 0, 399), '0-5542 Good morning everyone. Today we look at the lake.');
    is('nobody speaks for ten seconds: nothing is shown until the next word', said('Look at that big bird. (10000) It is gone again.'),
      '0-3950 Look at that big bird. | 12000-15620 It is gone again.');
    is('...a gap of less than 0.5 s is not left', said('Look at that big bird. (2449) It is gone again.'),
      '0-4449 Look at that big bird. | 4449-8069 It is gone again.');
    is('...one of 0.5 s is', said('Look at that big bird. (2450) It is gone again.'), '0-3950 Look at that big bird. | 4450-8070 It is gone again.');

    is('a long sentence is cut at its comma, each part in two lines of about the same length',
      said('When I was a small boy we went to the lake every summer, and my grandfather took us out in his old boat before anyone else was awake.'),
      '0-5200 When I was a small boy we went / to the lake every summer, | ' +
      '5200-13220 and my grandfather took us out in his / old boat before anyone else was awake.');
    is('...one without a comma or a pause in parts of about the same length',
      said('Some of us went home by the last train of that night while others stayed there with the old man until it was light again.'),
      '0-5200 Some of us went home by the / last train of that night while | 5200-12020 others stayed there with the old / man until it was light again.');
    is('no punctuation: cut at the pause',
      said('so we were driving down to the coast that day and the road was completely empty (600) nobody had told us that there was a storm coming in from the west'),
      '0-7000 so we were driving down to the coast that / day and the road was completely empty | ' +
      '7000-14480 nobody had told us that there was / a storm coming in from the west');
    is('...and at any of 0.7 s', said('we were driving home (580) and then it rained'), '0-2180 we were driving home | 2180-5800 and then it rained');
    is('...not at a shorter one', said('we were driving home (579) and then it rained'), '0-5799 we were driving home and then it rained');
    is('with punctuation a sentence goes on after a pause', said('We were driving home (1379) and then it rained.'), '0-6669 We were driving home and then it rained.');
    is('...of up to 1.5 s', said('We were driving home (1380) and then it rained.'), '0-2980 We were driving home | 2980-6670 and then it rained.');
    is('a line ends with a comma near its middle', said('Nobody knows for sure, but the people of the village say so.'),
      '0-6610 Nobody knows for sure, / but the people of the village say so.');
    is('...not where the other line would be too long', said('Some of us stayed at home that whole cold day, but all of the others went down to see the big ship.'),
      '0-10750 Some of us stayed at home that whole cold day, but / all of the others went down to see the big ship.');
    is('...not with one far from it', said('Yes and no, but I think the people of the village would say so.'),
      '0-7410 Yes and no, but I think the people / of the village would say so.');

    is('a title, an initial, a number and a word in small letters after the dot do not end a sentence',
      said('Yesterday Dr. Brown and J. Smith paid 3.5 million in the U.S. Senate at 9 a.m. for that.'),
      '0-9150 Yesterday Dr. Brown and J. Smith paid 3.5 / million in the U.S. Senate at 9 a.m. for that.');
    is('...I and TV do', said('So now it was only I. Then we all watched TV. After that he left us.'),
      '0-2400 So now it was only I. | 2400-4400 Then we all watched TV. | 4400-8210 After that he left us.');
    is('? and ! end one before a small letter too, and behind a quotation mark', said('and she said "are you coming now?" he did not say one word'),
      '0-2800 and she said "are you coming now?" | 2800-7080 he did not say one word');

    const TAGS = [[0, { utf8: 'and that was the end' }], [2000, { utf8: '[Applause]' }], [3300, { utf8: 'thank' }, { utf8: ' you', tOffsetMs: 300 }, { utf8: ' so', tOffsetMs: 600 }]];
    is('[Applause] stands alone', TAGS, '0-2000 and that was the end | 2000-3300 [Applause] | 3300-6040 thank you so');
    is('...a word YouTube hides is a word of its sentence', said('what the').concat([[800, { utf8: '[ __ ]' }, { utf8: ' is', tOffsetMs: 400 }, { utf8: ' that', tOffsetMs: 800 }]]),
      '0-3880 what the [ __ ] is that');
    is('a song: a line between two notes is a sentence', said('♪ happy birthday to you ♪ ♪ happy birthday dear fox ♪'),
      '0-2400 ♪ happy birthday to you ♪ | 2400-6470 ♪ happy birthday dear fox ♪');

    is('another speaker: a new sentence, whatever stands before it', said('>> so where did you go >> to the sea with him'),
      '0-2400 >> so where did you go | 2400-6610 >> to the sea with him');
    is('...a short answer shares the screen, in a line of its own', said('>> Really? >> Yes. >> And how was it there?'),
      '0-1600 >> Really? / >> Yes. | 1600-6020 >> And how was it there?');
    is('...>> in a segment of its own', [[0, { utf8: '>>' }, { utf8: ' so', tOffsetMs: 100 }, { utf8: ' where', tOffsetMs: 500 }, { utf8: ' >>', tOffsetMs: 1500 }, { utf8: ' here', tOffsetMs: 1600 }], [2500, { utf8: 'now' }]],
      '0-1500 >> so where | 1500-4710 >> here now');

    is('a word in several segments stays one', [[0, { utf8: 'don' }, { utf8: "'t", tOffsetMs: 100 }], [400, { utf8: 'go' }, { utf8: '.', tOffsetMs: 200 }]], "0-2610 don't go.");
    is('Japanese: no blanks where YouTube has none, not between lines either; a mark stays with its word',
      said('今日 は 天気 が いい です ね 。 散歩 に 行き ましょう 。', 0, 300, ''), '0-2400 今日は天気がいいですね。 | 2400-6000 散歩に行きましょう。');
    is('...a line in one piece is cut at its marks', [[0, { utf8: 'こんにちは。今日は天気がいいですね、散歩に行きましょう' }], [4000, { utf8: 'と言いました。' }]],
      '0-6980 こんにちは。今日は天気がいいですね、 / 散歩に行きましょうと言いました。');
    is('Thai: no blanks between lines', [[0, { utf8: 'วันนี้' }, { utf8: 'อากาศ', tOffsetMs: 500 }], [1000, { utf8: 'ดีมาก' }]], '0-3350 วันนี้อากาศดีมาก');
    is('Korean has its blanks, between lines too', [[0, { utf8: '오늘은' }, { utf8: ' 날씨가', tOffsetMs: 500 }], [1000, { utf8: '좋습니다' }]], '0-3560 오늘은 날씨가 좋습니다');
    is('Arabic: its own question mark ends a sentence', said('كيف حالك اليوم يا صديقي؟ أنا بخير شكرا لك'), '0-2000 كيف حالك اليوم يا صديقي؟ | 2000-5340 أنا بخير شكرا لك');

    // A translation has one time a line: here "Then" is the 20th letter of its line.
    is('a translation: a sentence that begins inside a line comes in its place', [[0, { utf8: 'Hello and welcome. Then we go' }], [3000, { utf8: 'down to the sea.' }]],
      '0-1330 Hello and welcome. | 1330-6120 Then we go down to the sea.');
    is('...sooner when the next line shows that it was said faster', [[0, { utf8: 'Hello my dear friends and welcome. Then we go' }], [1800, { utf8: 'down to the sea.' }]],
      '0-1400 Hello my dear friends and welcome. | 1400-4920 Then we go down to the sea.');
    is('two lines of the same time: no part has a length of 0, which is no end to the player',
      [[0, { utf8: 'We had to wait for the boat until the late evening, and when it came at last there was no room for all of us.' }], [0, { utf8: 'So we walked.' }]],
      '0-1 We had to wait for the boat / until the late evening, | 0-2910 and when it came at last there was / no room for all of us. So we walked.');
    is('a word with a time before that of the one in front of it comes with it',
      [[0, { utf8: 'We' }, { utf8: ' went.', tOffsetMs: 1400 }, { utf8: ' Then', tOffsetMs: 1250 }, { utf8: ' we', tOffsetMs: 2600 }, { utf8: ' slept.', tOffsetMs: 3000 }], [7000, { utf8: 'So' }]],
      '0-1400 We went. | 1400-5420 Then we slept. | 7000-9140 So');

    // The player adds the language and its direction to a style without a parent, and draws a window with none of ours in the middle.
    const track = page.parse(rolling(said(TWO)));
    const styles = track.events.map((e) => track.wsWinStyles[e.wsWinStyleId]);
    t('the sentences have an empty style and no window, no place and no added text of the old ones',
      styles.length === 2 && styles.every((s) => s && Object.keys(s).length === 0) && track.events.every((e) => e.wsWinStyleId > 0 && Object.keys(e).sort().join() === 'dDurationMs,segs,tStartMs,wsWinStyleId'),
      JSON.stringify([track.wsWinStyles, track.events]));
    const bare = rolling(said(TWO));
    delete bare.wsWinStyles;
    const styled = page.parse(bare);
    t('...also in a file without styles', styled.wsWinStyles.length === 2 && styled.events[0].wsWinStyleId === 1, JSON.stringify(styled));

    // An hour of talk: every word once and in order, one sentence at a time, none too long.
    let seed = 7;
    const any = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const talk = Array.from({ length: 9000 }, (_, i) => (i && !any(40) ? '(2500) ' : '') + 'word'.repeat(1 + any(3)).slice(0, 1 + any(12)) + i + (any(11) ? any(9) ? '' : ',' : '.')).join(' ');
    const hour = page.parse(rolling(said(talk, 0, 350))).events;
    t('an hour of talk: every word once and in order', hour.map((e) => e.segs[0].utf8).join(' ').replace(/\n/g, ' ') === talk.replace(/\(\d+\) /g, ''), String(hour.length));
    t('...one sentence at a time, each with some time on the screen', hour.length > 700 && hour.every((e, i) => e.dDurationMs > 0 && (!i || e.tStartMs >= hour[i - 1].tStartMs + hour[i - 1].dDurationMs)));
    t('...at most 100 letters in two lines', hour.every((e) => e.segs[0].utf8.length <= 100 && e.segs[0].utf8.split('\n').length <= 2),
      JSON.stringify(hour.filter((e) => e.segs[0].utf8.length > 100 || e.segs[0].utf8.split('\n').length > 2)[0]));

    // What is not as an automatic track goes to the player as it came.
    const same = (name, change, reader = page) => {
      const file = rolling(said(TWO));
      change(file);
      const before = JSON.stringify(file);
      const after = JSON.stringify(reader.parse(file));
      t(name, after === before, after);
    };
    same('uploaded subtitles are left alone', (f) => { f.events = [{ tStartMs: 0, dDurationMs: 900, segs: [{ utf8: 'one' }] }, { tStartMs: 900, dDurationMs: 900, segs: [{ utf8: 'two.' }] }]; });
    same('...also those that roll up and add words, not only a line break', (f) => { f.events[2].segs[0].utf8 = '\nand'; });
    same('...with a second window', (f) => { f.events.splice(1, 0, { tStartMs: 0, id: 2 }); });
    same('...with lines outside the window', (f) => { delete f.events[3].wWinId; });
    same('...with styled words', (f) => { f.events[1].segs[1].pPenId = 1; });
    same('lines in one window that do not roll are left alone', (f) => { f.events = f.events.filter((e) => !e.aAppend); });
    same('a line before the one in front of it: the file as it came', (f) => { f.events[3].tStartMs = -5; });
    same('a line without words or a time: the file as it came', (f) => { delete f.events[3].segs; });
    same('...or without a time', (f) => { delete f.events[3].tStartMs; });
    same('no words at all: the file as it came', (f) => { f.events = [f.events[0], f.events[2]]; });
    same('a file of another kind is left alone', (f) => { f.wireMagic = 'pb4'; });
    same('Off, the default: the file as it came', () => {}, await (async () => { const off = boot({}); await wait(50); return off; })());
  }
  // ---- Whole sentences: a live stream ----
  {
    let live = true;
    const page = boot({ subtitleSentences: true });
    await wait(50);
    const doc = page.win.document;
    const player = doc.createElement('div');
    player.id = 'ytlr-player__player-container-player';
    player.getVideoData = () => ({ isLive: live });
    player.appendChild(doc.createElement('video'));
    doc.body.appendChild(player);
    const count = () => page.parse(rolling(said('Good morning everyone. Today we look at the lake.'))).events.length;
    const during = count();
    live = false;
    t('a live stream: its subtitles as they come, a video\'s by the sentence', during === 4 && count() === 2, during + ' ' + count());
  }
  // ---- Whole sentences: the row, large letters, with a Delay ----
  {
    const SEA = ['It was the last warm day of the year and we all went down to the sea.', 'It was the last warm day of the year and we all went down to the sea for one more swim.'];
    // How many lines each of the two takes at YouTube's sizes of the letters; no size is the normal one.
    const LINES = { '-2': '2,2', undefined: '2,2', 1: '2,2', 2: '2,2', 3: '2,3', 4: '3,3', 40: '3,3' };
    for (const size of Object.keys(LINES)) {
      const { parse } = boot({ subtitleSentences: true }, { [KEY]: JSON.stringify({ data: JSON.stringify({ fontSizeIncrement: Number(size) }), expiration: Date.now() + 200 * DAY, creation: Date.now() }) });
      await wait(50);
      const texts = SEA.map((text) => parse(rolling(said(text))).events[0].segs[0].utf8);
      t(`letters of size ${size}: ${LINES[size]} lines`, texts.map((x) => x.split('\n').length).join() === LINES[size] && texts.join().replace(/\n/g, ' ') === SEA.join(), JSON.stringify(texts));
    }
    const page = boot({ subtitleDelay: 'p500' });
    await wait(50);
    const TWO = rolling(said('Good morning everyone. Today we look at the lake.'));
    const row = setting(page.win, 'subtitleSentences');
    t('the row is off by default', row.value === 'Off' && page.parse(TWO).events.length === 4, row.value);
    row.set(true);
    t('switched on: the next subtitles come by the sentence, with the Delay', shown(page.parse(TWO)) === '500-1700 Good morning everyone. | 1700-6050 Today we look at the lake.', shown(page.parse(TWO)));
    row.set(false);
    t('switched off again: the next ones as they come', page.parse(TWO).events.length === 4);
  }
});
