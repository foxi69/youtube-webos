/**
 * The settings screen (src/settings-panel.js) driven with the remote's arrows,
 * OK and Back: the topics, the rows of a topic and the choices of a row, the
 * palette, the text box and the left menu's entries. Also that only looking
 * changes nothing, the list that rolls, the pointer, the red key, and the
 * focus, which stays in the screen and goes back to where it was.
 *
 *   node bench/panel-nav-test.cjs <bundle> [legacy|modern]
 *
 * jsdom lays nothing out, so the test gives every line of the list a height and
 * a place of its own (installLayout).
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait, stepTime, setting, settingRows } = require('./harness.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();
const code = readBundle();

const KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 461, ESC: 27, RED: 403, GREEN: 404 };
// A line of the list, and the part of the list on screen (LIST_HEIGHT in settings-panel.js).
const LINE = 100;
const VIEW = 704;

const { t, run } = createReporter();
stepTime();
// More than fit in the drawing of the left menu at full size: the last ones must be seen in it too.
const SIDEBAR = ['Music', 'Live', 'Gaming', 'Sports', 'News', 'Movies', 'Learning', 'Fashion', 'Podcasts'];

/** Each line of the list under the one before it, LINE high. */
function installLayout(win) {
  const E = win.HTMLElement.prototype;
  const rail = (el) => el.parentElement && el.parentElement.getAttribute('data-ref') === 'rail';
  Object.defineProperty(E, 'offsetTop', {
    configurable: true, get() { return rail(this) ? Array.prototype.indexOf.call(this.parentElement.children, this) * LINE : 0; }
  });
  Object.defineProperty(E, 'offsetHeight', {
    configurable: true, get() { return rail(this) ? LINE : this.getAttribute('data-ref') === 'rail' ? this.children.length * LINE : 0; }
  });
}

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;
  const { win, doc: d, errors } = bootPage({
    code,
    inner: '<button id="outside">YouTube</button>',
    config: {
      enableAdBlock: true, enableSponsorBlock: true, enableReturnYouTubeDislike: true,
      thumbnailQuality: 'off', enableAutoLogin: false, enableDeArrow: false,
      checkForUpdates: false, showWhatsNew: false, sbTimeSaved: 3725, sbSkipCount: 7
    },
    // Set before the environment, which takes fetch away again in a legacy run.
    setup(w) {
      w.fetch = () => new Promise(() => { });
      // The speed menu runs on webOS 23; on webOS 3 its rows are greyed out.
      if (modern) Object.assign(w, { AudioContext: class { }, AudioDecoder: class { }, MediaSource: class { addSourceBuffer() { } } });
      w.localStorage.setItem('foxtended-sidebar-entries', JSON.stringify(SIDEBAR.map((title) => ({ id: `FE${title}`, title }))));
    },
    beforeEval: installLayout
  });
  await wait(50);

  const panel = () => d.querySelector('.foxtended-ui-container');
  const all = (sel) => Array.prototype.slice.call(panel().querySelectorAll(sel));
  const isOpen = () => !!panel() && panel().style.display === 'block';
  const focused = () => d.activeElement;
  const lit = () => panel().querySelector('.focus');
  const title = () => panel().querySelector('[data-ref="title"]').textContent;
  const topicOn = () => panel().querySelector('.cat.on').textContent;
  const rowKey = () => lit() && lit().getAttribute('data-key');
  const choice = () => lit() && lit().classList.contains('opt') && lit().querySelector('span') ? lit().querySelector('span').textContent : '';
  const inTopics = () => !!lit() && lit().classList.contains('cat');
  const where = () => `${topicOn()} / ${title()} / ${lit() ? lit().textContent.slice(0, 40) : 'nothing'}`;
  const config = () => JSON.parse(win.localStorage.getItem('foxtended-configuration'));
  const stored = async (key) => { await wait(250); return config()[key]; };
  const shift = () => -Number(/translateY\((-?\d+)px\)/.exec(panel().querySelector('[data-ref="rail"]').style.transform)[1]);
  // A press of the remote: keydown and keyup on whatever has the focus.
  let presses = 0;
  const lost = [];
  const press = (keyCode, times = 1) => {
    for (let i = 0; i < times; i++) {
      for (const type of ['keydown', 'keyup']) trustedKey(win, keyCode, focused() || d.body, type);
      if (!isOpen()) continue;
      presses++;
      if (!panel().contains(focused())) lost.push(keyCode + ' -> ' + (focused() && focused().tagName));
    }
  };
  // OK with the pointer on `node`, as the TV sends it: YouTube adds an OK of its own, and the
  // click goes nowhere when what was pressed is gone by then. Chrome 38 has no isTrusted.
  const untrusted = { isTrusted: modern ? false : undefined };
  let x = 0;
  const hover = (node) => node.dispatchEvent(new win.MouseEvent('mousemove', { bubbles: true, clientX: ++x }));
  const point = (node, resting) => {
    if (!resting) hover(node);
    const mouse = (type) => node.dispatchEvent(new win.MouseEvent(type, { bubbles: true, cancelable: true }));
    mouse('mousedown');
    trustedKey(win, KEY.OK, node, 'keydown', untrusted);
    mouse('mouseup');
    trustedKey(win, KEY.OK, node, 'keyup', untrusted);
    if (panel().contains(node)) mouse('click');
  };
  /** With the arrows to a topic's rows, and down to one of them. */
  const goTo = (topic, key) => {
    for (let i = 0; i < 4 && !inTopics(); i++) press(KEY.LEFT);
    press(KEY.UP, 12);
    for (let i = 0; i < 12 && topicOn() !== topic; i++) press(KEY.DOWN);
    press(KEY.RIGHT);
    for (let was = null; was !== rowKey();) { was = rowKey(); press(KEY.UP); } // it opens on the row it was left on
    for (let i = 0; i < 40 && rowKey() !== key; i++) press(KEY.DOWN);
    return rowKey() === key;
  };

  // ---- The topics ----
  d.getElementById('outside').focus();
  press(KEY.GREEN);
  panel().querySelector('[data-do="close"]').click();
  t(n('the X closes them at once, also in the half second the keys wait'), !isOpen() && focused() === d.getElementById('outside'));
  await wait(250); // the rest of a held press is swallowed
  press(KEY.GREEN);
  const openedAt = Date.now();
  t(n('green opens the settings, on the first topic, with the focus in them'),
    isOpen() && inTopics() && lit().textContent === 'Overview' && panel().contains(focused()), where());
  const topics = all('.cat').map((c) => c.textContent);
  press(KEY.UP);
  t(n('Up on the first topic stays there'), lit().textContent === topics[0], where());
  const seen = [];
  for (let i = 0; i < topics.length; i++) { seen.push(title()); press(KEY.DOWN); }
  t(n('Down goes through the topics, each shown as it is reached, and stays on the last'),
    seen.join() === topics.join() && topicOn() === topics[topics.length - 1], seen.join());
  press(KEY.UP, topics.length);

  // ---- The rows ----
  press(KEY.RIGHT);
  t(n('Right goes into the topic, to its first row'), rowKey() === 'enableAdBlock', where());
  press(KEY.LEFT);
  t(n('Left goes back to the topics'), inTopics() && topicOn() === 'Overview', where());
  press(KEY.OK);
  t(n('OK goes into the topic too'), rowKey() === 'enableAdBlock', where());
  press(KEY.DOWN, 2);
  const leftOn = [rowKey()];
  press(KEY.LEFT);
  press(KEY.RIGHT);
  leftOn.push(rowKey());
  press(KEY.LEFT);
  press(KEY.DOWN);
  press(KEY.RIGHT);
  leftOn.push(rowKey());
  press(KEY.DOWN, 2);
  leftOn.push(rowKey());
  press(KEY.LEFT);
  press(KEY.UP);
  press(KEY.OK);
  leftOn.push(rowKey());
  press(KEY.LEFT);
  press(KEY.DOWN);
  await wait(150); // a second Green right after the first would be the same press
  press(KEY.GREEN); // closed there, and opened again
  await wait(250);
  press(KEY.GREEN);
  press(KEY.OK);
  leftOn.push(rowKey());
  t(n('each topic opens on the row it was left on, the first time on its first'),
    leftOn.join() === 'removeGlobalShorts,removeGlobalShorts,enableAdBlock,removeLiveVideos,removeGlobalShorts,removeLiveVideos', leftOn.join());

  t(n('a long topic is reached'), goTo('Home and search', 'startPage') || goTo('Remote', 'shortcut_key_red'), where());
  const rows = all('.row').map((r) => r.getAttribute('data-key'));
  press(KEY.UP, rows.length);
  const walk = (keyCode) => {
    const keys = [];
    let outOfView = '';
    for (let i = 0; i < rows.length; i++) {
      keys.push(rowKey());
      const top = lit().offsetTop - shift();
      if (top < 0 || top + LINE > VIEW) outOfView = outOfView || rowKey() + ' at ' + top;
      press(keyCode);
    }
    return { keys, outOfView };
  };
  const down = walk(KEY.DOWN);
  t(n('Down walks the rows in order, past the headings, each in full view'),
    down.keys.join() === rows.join() && rows.length > 7 && !down.outOfView, down.outOfView || down.keys.join());
  t(n('Down on the last row stays there, the list at its end'),
    rowKey() === rows[rows.length - 1] && shift() === all('[data-ref="rail"] > *').length * LINE - VIEW, where() + ' ' + shift());
  const up = walk(KEY.UP);
  t(n('Up walks them back, to the top of the list'),
    up.keys.slice().reverse().join() === rows.join() && !up.outOfView && rowKey() === rows[0] && shift() === 0, up.outOfView || up.keys.join());

  // ---- A switch ----
  t(n('a switch is reached with the arrows'), goTo('Picture and sound', 'removeUpscaledFormats'), where());
  const tip = () => lit().querySelector('.tip').textContent;
  t(n('...on, by default'), tip() === 'On', tip());
  press(KEY.RIGHT);
  t(n('Right leaves a switch as it is'), tip() === 'On' && rowKey() === 'removeUpscaledFormats', tip());
  press(KEY.OK);
  t(n('OK turns it off and saves it, and the row is marked as changed'), tip() === 'Off' && lit().classList.contains('mine') &&
    await stored('removeUpscaledFormats') === false, tip());
  press(KEY.OK);
  t(n('OK again turns it on'), tip() === 'On' && !lit().classList.contains('mine') && await stored('removeUpscaledFormats') === true, tip());

  // ---- The choices of a row ----
  goTo('Picture and sound', 'forceVideoCodec');
  press(KEY.OK);
  const codecs = all('.opt').map((o) => o.textContent);
  t(n('OK on a row with more choices opens them, on the one in use'),
    title() !== 'Picture and sound' && codecs.length > 2 && choice() === codecs[0] && lit().classList.contains('cur'), codecs.join(' | '));
  press(KEY.DOWN);
  t(n('Down looks at the next one'), choice() === codecs[1], choice());
  press(KEY.BACK);
  t(n('Back leaves it as it was, on the same row'), rowKey() === 'forceVideoCodec' && tip() === codecs[0] &&
    await stored('forceVideoCodec') === 'auto', where() + ' ' + tip());
  press(KEY.RIGHT);
  press(KEY.DOWN);
  press(KEY.LEFT);
  t(n('so does Left'), rowKey() === 'forceVideoCodec' && tip() === codecs[0], where() + ' ' + tip());
  press(KEY.OK);
  press(KEY.DOWN);
  press(KEY.OK);
  t(n('OK takes the choice and goes back to the row'), rowKey() === 'forceVideoCodec' && tip() === codecs[1] &&
    await stored('forceVideoCodec') !== 'auto', where() + ' ' + tip());
  press(KEY.RED);
  t(n('the red key sets the row back to its default'), tip() === codecs[0] && rowKey() === 'forceVideoCodec' &&
    await stored('forceVideoCodec') === 'auto', where() + ' ' + tip());

  // ---- A SponsorBlock part: what to do with it, and its colour under that ----
  goTo('SponsorBlock', 'sbMode_intro');
  press(KEY.OK);
  const swatches = all('.sws button').map((b) => b.getAttribute('aria-label').slice(-7));
  const cell = () => swatches.indexOf(lit().getAttribute('aria-label') && lit().getAttribute('aria-label').slice(-7));
  press(KEY.DOWN, all('.opt').length);
  const first = cell();
  t(n('Down past the last choice goes to the colours, to the one in use'), swatches[first] === '#00ffff', where() + ' ' + first);
  press(KEY.DOWN);
  t(n('Down goes to the line of colours below'), cell() === first + 8, String(cell()));
  press(KEY.RIGHT);
  t(n('Right to the next colour'), cell() === first + 9, String(cell()));
  press(KEY.LEFT, 12);
  t(n('Left stops at the start of the line'), cell() === 8, String(cell()));
  press(KEY.UP);
  press(KEY.UP);
  t(n('Up from the first line goes back to the choices'), !!choice(), where());
  press(KEY.DOWN);
  press(KEY.DOWN);
  const picked = swatches[cell()];
  press(KEY.OK);
  t(n('OK takes the colour, back on the row'), rowKey() === 'sbMode_intro' && await stored('introColor') === picked && picked !== '#00ffff', where() + ' ' + picked);
  press(KEY.RED);
  t(n('the red key sets the colour back too'), await stored('introColor') === '#00ffff', config().introColor);

  // ---- The text box ----
  t(n('the words to hide are reached'), goTo('What is shown', 'blockedKeywords') || goTo(topics[1], 'blockedKeywords'), where());
  press(KEY.OK);
  const box = () => panel().querySelector('.foxtended-text-input');
  t(n('the focus is in the text box'), !!box() && focused() === box());
  box().value = 'abc';
  box().setSelectionRange(1, 1);
  const left = trustedKey(win, KEY.LEFT, box());
  t(n('Left inside the text stays in the box, and moves the cursor'), focused() === box() && !left.defaultPrevented, where());
  press(KEY.OK);
  t(n('OK adds the word and empties the box'), box().value === '' && JSON.stringify(await stored('blockedKeywords')) === '["abc"]', JSON.stringify(config().blockedKeywords));
  box().value = 'ABC';
  press(KEY.OK);
  const said = Array.prototype.map.call(d.querySelectorAll('.message'), (m) => m.textContent);
  t(n('the same word again is not added, and it says so'), (await stored('blockedKeywords')).length === 1 && said.indexOf('Already in the list: ABC') !== -1, said.join(' | '));
  press(KEY.DOWN);
  t(n('Down goes to the words already there'), choice() === 'abc' && focused() !== box(), where());
  // A name taken out stays in its line until the list is left: the words that are in, and the lines.
  const cue = () => panel().querySelector('.keys').textContent.split('Back')[0];
  const words = async (key = 'blockedKeywords') => (await stored(key)).join() + ' / ' +
    all('.opt').slice(1).map((x) => x.querySelector('span').textContent + (x.classList.contains('dead') ? '-' : '') + (x.querySelector('.tip') ? ' ' + x.querySelector('.tip').textContent : '')).join();
  t(n('...where OK is said to take it out'), cue() === 'OKTake out', cue());
  press(KEY.OK);
  let got = await words();
  t(n('OK takes the word out: it stays the chosen line, grey, and says so'), got === ' / abc- Taken out' && choice() === 'abc' && focused() === panel() && cue() === 'OKAdd', got + ' ' + cue());
  press(KEY.OK);
  got = await words();
  t(n('OK on it again puts it back'), got === 'abc / abc' && choice() === 'abc' && cue() === 'OKTake out', got + ' ' + cue());
  press(KEY.OK);
  press(KEY.UP);
  t(n('Up goes back to the box'), focused() === box(), where());
  press(KEY.BACK);
  press(KEY.OK);
  got = await words();
  t(n('the list left and opened again: it is gone'), got === ' / ' && focused() === box(), got);
  {
    const type = (word) => { box().value = word; press(KEY.OK); };
    const on = (word) => { press(KEY.UP, 9); for (let i = 0; i < 9 && choice() !== word; i++) press(KEY.DOWN); };
    const turn = (word) => { on(word); press(KEY.OK); };
    const toBox = () => press(KEY.UP, 9);
    const messages = () => Array.prototype.map.call(d.querySelectorAll('.message'), (m) => m.textContent).filter((m) => /in the list: TWO/.test(m)).length;
    for (const word of ['one', 'two', 'three']) type(word);
    got = await words();
    t(n('precondition: three words'), got === 'one,two,three / one,two,three', got);
    const steps = [];
    for (const word of ['one', 'three', 'three', 'one']) { turn(word); steps.push(await words()); }
    t(n('two out, and back in the same order: each in its old place'), steps.join(' | ') ===
      'two,three / one- Taken out,two,three | two / one- Taken out,two,three- Taken out | two,three / one- Taken out,two,three | one,two,three / one,two,three', steps.join(' | '));
    turn('two');
    turn('three');
    toBox();
    type('TWO');
    got = await words();
    t(n('typed again while it is out: its line comes back as it was, without a message'), got === 'one,two / one,two,three- Taken out' && messages() === 0 && box().value === '', got + ' ' + messages());
    type('TWO');
    got = await words();
    t(n('...typed once more: it is in the list'), got === 'one,two / one,two,three- Taken out' && messages() === 1, got + ' ' + messages());
    type('four');
    got = await words();
    t(n('a new word while another is out: at the end'), got === 'one,two,four / one,two,three- Taken out,four', got);
    turn('three');
    got = await words();
    t(n('...and the one put back then goes before it'), got === 'one,two,three,four / one,two,three,four', got);
    // Every way out of the list.
    const leave = {
      Left: () => { toBox(); press(KEY.LEFT); }, 'a click on Back': () => panel().querySelector('[data-do="back"]').click(),
      'a click on a topic': () => all('.cat')[1].click(), 'the settings closed': () => { panel().querySelector('[data-do="close"]').click(); }
    };
    for (const [what, go] of Object.entries(leave)) {
      turn('four');
      const out = await words();
      go();
      await wait(600);
      const closed = !isOpen();
      if (closed) press(KEY.GREEN);
      const chosen = rowKey();
      await wait(600);
      if (!(chosen === 'blockedKeywords' || goTo('What is shown', 'blockedKeywords') || goTo(topics[1], 'blockedKeywords'))) break;
      press(KEY.OK);
      got = await words();
      t(n(`${what}: only the words that are in are listed then`), / four-|,four- Taken out/.test(out) && got === 'one,two,three / one,two,three' && focused() === box() && (closed === (what === 'the settings closed')) &&
        (!closed || chosen === 'blockedKeywords'), out + ' | ' + got + ' ' + chosen);
      type('four');
    }
    // Another account's settings come while the list is open.
    turn('two');
    win.dispatchEvent(new win.CustomEvent('foxtended-sidebar-entries'));
    await wait(50);
    got = await words();
    t(n('the list drawn again for another reason: the marked line stays'), got === 'one,three,four / one,two- Taken out,three,four' && choice() === 'two', got);
    win.dispatchEvent(new win.CustomEvent('foxtended-profile-change', { detail: {} }));
    await wait(50);
    got = await words();
    t(n('...but with another account nothing of this one\'s shows as taken out, and the box is the chosen line'), got === 'one,three,four / one,three,four' && focused() === box(), got + ' ' + where());
    for (const word of ['one', 'three', 'four']) turn(word);
    press(KEY.BACK);
    const whitelist = setting(win, 'sbWhitelistChannels');
    whitelist.open();
    for (const name of ['A', 'B']) { box().value = name; press(KEY.OK); }
    turn('A');
    got = await words('sbWhitelistChannels');
    turn('A');
    got += ' | ' + await words('sbWhitelistChannels');
    t(n('Never skip on: the same'), got === 'B / A- Taken out,B | A,B / A,B', got);
    turn('A');
    turn('B');
    press(KEY.BACK);
    t(n('back to the words'), goTo('What is shown', 'blockedKeywords') || goTo(topics[1], 'blockedKeywords'), where());
    press(KEY.OK);
  }
  box().setSelectionRange(0, 0);
  press(KEY.LEFT);
  t(n('Left at the start of the box goes back to the row'), rowKey() === 'blockedKeywords', where());
  press(KEY.OK);
  hover(all('.cat')[6]);
  press(KEY.OK);
  t(n('from the text box, OK opens the topic the pointer is on'), title() === all('.cat')[6].textContent && !inTopics() && focused() === panel(), where());

  // ---- The wheel and the pointer ----
  const long = rows[0].indexOf('shortcut') === 0 ? 'Remote' : 'Home and search';
  goTo(long, rows[0]);
  const roll = (deltaY) => panel().dispatchEvent(new win.WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));
  roll(100);
  roll(100);
  roll(100);
  t(n('the wheel rolls the list, the chosen row stays the chosen one'), shift() > 2 * LINE && rowKey() === rows[0], shift() + ' ' + rowKey());
  press(KEY.DOWN);
  const top = lit().offsetTop - shift();
  t(n('the next key picks a row in view, not the one rolled away'), rowKey() !== rows[1] && top >= 0 && top + LINE <= VIEW, rowKey() + ' at ' + top);
  const rolled = shift();
  const other = all('.row').filter((r) => r !== lit() && r.offsetTop >= rolled && r.offsetTop + LINE <= rolled + VIEW).pop();
  const otherKey = other.getAttribute('data-key');
  other.click();
  t(n('a click chooses a row and the list stays under the pointer'), rowKey() === otherKey && shift() === rolled && title() === long, where() + ' ' + shift());
  lit().click();
  t(n('a click on the chosen row is OK'), title() !== long && all('.opt').length > 2, where());
  panel().querySelector('[data-do="back"]').click();
  t(n('a click on Back goes back to the row'), rowKey() === otherKey, where());
  all('.cat')[0].click();
  t(n('a click on a topic opens it, and it stays the chosen one'), title() === 'Overview' && inTopics() && lit() === all('.cat')[0], where());

  const adsWere = config().enableAdBlock;
  // The arrows chose a row, and the pointer comes back where it was, without a move.
  const adsChosen = goTo('Overview', 'enableAdBlock');
  point(all('.cat')[3], true);
  t(n('OK with the pointer on a topic opens that one, and leaves the chosen row alone'),
    adsChosen && title() === all('.cat')[3].textContent && await stored('enableAdBlock') === adsWere, where());
  point(all('.cat')[0]);
  point(all('.row')[0]);
  t(n('OK with the pointer on a row changes it, once'), await stored('enableAdBlock') === !adsWere, where());
  point(lit());
  t(n('...and back'), await stored('enableAdBlock') === adsWere, where());

  // What the pointer is on is the chosen one.
  goTo('Browsing', rowKey());
  const list = all('.row');
  const keyOf = (i) => list[i].getAttribute('data-key');
  list[0].click();
  if (title() !== 'Browsing') press(KEY.BACK);
  hover(all('.row')[2]);
  t(n('the row the pointer is on is the chosen one'), rowKey() === keyOf(2) && all('.focus').length === 1, where());
  press(KEY.DOWN);
  t(n('...and the arrows go on from it'), rowKey() === keyOf(3), where());
  hover(all('.row')[1]);
  hover(panel().querySelector('.keys'));
  t(n('on its way to the buttons below the pointer leaves the row as it was'), rowKey() === keyOf(3), where());
  hover(all('.cat')[6]);
  t(n('a topic the pointer is on is the chosen one, the page stays until a press'),
    inTopics() && lit() === all('.cat')[6] && all('.focus').length === 1 && title() === 'Browsing', where());
  press(KEY.DOWN);
  t(n('...and the arrows go on from it'), inTopics() && lit() === all('.cat')[7] && title() === all('.cat')[7].textContent, where());
  hover(all('.cat')[2]);
  hover(all('.row')[1] || all('.row')[0]);
  t(n('past a topic to a row: the page is the same'), title() === all('.cat')[7].textContent && !inTopics(), where());
  all('.cat')[0].click();

  // ---- Looking at everything changes nothing ----
  win.foxtended_showOptionsPanel(true);
  await wait(250); // a change is stored after 200 ms
  const before = JSON.stringify(config());
  let lists = 0;
  for (const { key, dead, opens } of settingRows(win)) {
    if (key.charAt(0) === '@' || dead || !opens) continue;
    const lines = setting(win, key).open().length;
    lists++;
    for (let i = 0; i < Math.min(lines, 6); i++) press(KEY.DOWN);
    press(KEY.BACK);
  }
  await wait(250);
  t(n('every list opened and looked through: nothing is changed, and nothing broke'),
    lists > 30 && JSON.stringify(config()) === before && errors.length === 0, lists + ' ' + errors.join(' | '));

  // ---- The time saved ----
  goTo('SponsorBlock', '@saved');
  const besideRow = () => panel().querySelector('.side .txt').textContent;
  t(n('the time saved is shown in hours and minutes, with the skips'), tip() === '1 h 2 min' && /\b7 skips so far/.test(besideRow()), tip() + ' ' + besideRow());
  press(KEY.OK);
  t(n('OK counts both from zero'), tip() === '0 s' && /\b0 skips so far/.test(besideRow()), tip() + ' ' + besideRow());

  // ---- The colours, on black too ----
  const ACCENT = { Fox: '#ff7a1a', Blue: '#00d4ff', Red: '#ff6259' };
  const sheets = () => Array.from(d.querySelectorAll('style')).map((s) => s.textContent).filter((s) => s.includes('.foxtended-ui-container')).join('');
  const colours = setting(win, 'uiTheme');
  const oled = setting(win, 'enableOledCareMode');
  for (const black of [true, false]) {
    oled.set(black);
    for (const name of ['Blue', 'Red', 'Fox']) {
      colours.pick(name);
      const used = Object.keys(ACCENT).filter((k) => sheets().includes(ACCENT[k])).join();
      t(n(`${name}${black ? ' with OLED care' : ''}: its own accent on the screen`), used === name, used);
    }
  }

  // ---- What the viewer typed, and the drawings ----
  const keywords = setting(win, 'blockedKeywords');
  keywords.open();
  box().value = 'var(--fox)';
  press(KEY.OK);
  t(n('a word that looks like a colour of the theme is shown as typed'), all('.opt span').some((x) => x.textContent === 'var(--fox)'), lit().textContent);
  keywords.pick('var(--fox)');
  const drawing = () => (panel().querySelector('.shot') || {}).innerHTML || '';
  setting(win, 'clockMode').open();
  const clocks = [0, 1, 2].map(() => { press(KEY.DOWN); return drawing(); });
  t(n('the choices of the clock are seen in a drawing'), clocks.every((x) => x && !/var\(--/.test(x)) && clocks[0] !== clocks[1], clocks.map((x) => x.length).join());
  press(KEY.BACK);

  // Every row and every choice of it: a drawing, and another one for what looks different.
  // These work in the background: there is nothing to see.
  const UNSEEN = ['sbReportSkips', 'perAccountSettings', 'enableTrackingBlock', 'blockWebosCast', 'checkForUpdates'];
  // How many drawings the choices share: the same picture is right for some, as Off and Max are both 2160p60 here.
  const SHARED = { minVideoLength: 4, maxVideoLength: 2, maxVideoAge: 2, forceQuality: 6, subtitlesAtStart: 2, subtitleTranslateLang: 6, subtitleTextColor: 8, clockHours: 2, dimIdleMenus: 2, subscriptionsFilters: 5 };
  const bare = [];
  const still = [];
  let walked = 0;
  const value = () => lit().querySelector('.tip').textContent;
  const dead = [];
  // What other rows wait for is on meanwhile.
  const mains = ['enableDeArrow', 'enableAutoLogin', 'enableOledCareMode'].map((key) => setting(win, key));
  const putBack = [['clockMode', 'Time'], ['thumbnailSize', '80%']].map(([key, text]) => {
    const row = setting(win, key);
    const was = row.value;
    row.pick(text);
    return () => row.pick(was);
  });
  for (const row of mains.slice(0, 2)) row.set(true);
  for (const topic of ['Home feed', 'Browsing', 'Picture and sound', 'Subtitles', 'Player', 'SponsorBlock', 'DeArrow', 'Appearance', 'App']) {
    if (topic === 'Appearance') mains[2].set(true); // greys out a row of another topic
    goTo(topic, '');
    press(KEY.UP, 50);
    for (let last = ''; rowKey() && rowKey() !== last; press(KEY.DOWN)) {
      const key = last = rowKey();
      if (/^shortcut_/.test(key)) continue;
      if (key.charAt(0) === '@' || lit().classList.contains('dead')) {
        await wait(200); // on the way down the rows the drawing follows a little later, after OK at once
        if (!drawing()) bare.push(key);
        if (key.charAt(0) !== '@') dead.push(key);
        continue;
      }
      const before = value();
      const seen = [];
      press(KEY.OK);
      if (rowKey() === key) {
        seen.push(drawing());
        press(KEY.OK);
        seen.push(drawing());
        if (value() !== before) still.push(key + ' not put back');
      } else if (panel().querySelector('.opt') && !panel().querySelector('input')) {
        const count = all('.opt').length;
        press(KEY.UP, count); // it opens on the one chosen
        // A menu entry is hidden and shown with OK; any other choice is drawn as it is walked over.
        const entries = key === 'hiddenSidebarEntries' || key === 'subscriptionsFilters';
        for (let i = 0; i < count; i++) {
          const shown = drawing();
          if (entries) press(KEY.OK);
          seen.push(drawing());
          if (entries) {
            if (drawing() === shown) still.push(`${key} ${i} hidden`);
            press(KEY.OK);
            if (drawing() !== shown) still.push(`${key} ${i} not put back`);
          }
          press(KEY.DOWN);
        }
        press(KEY.BACK);
      } else {
        if (!drawing()) bare.push(key + ' form');
        press(KEY.BACK);
        continue;
      }
      walked++;
      if (seen.some((x) => !x)) bare.push(key);
      if (new Set(seen).size !== (UNSEEN.includes(key) ? 1 : SHARED[key] || seen.length)) still.push(`${key} ${new Set(seen).size}/${seen.length}`);
    }
  }
  for (const row of mains) row.set(false);
  for (const back of putBack) back();
  t(n('every row and choice has a drawing'), walked > 60 && !bare.length && dead.join() === (modern ? '' : 'enablePlaybackSpeed,rememberPlaybackSpeed,quickSpeedChange'),
    `${walked} ${bare.join()} left out: ${dead.join()}`);
  t(n('...and it changes with the choice, but for what works unseen'), !still.length, still.join());
  const atStart = setting(win, 'subtitlesAtStart');
  atStart.pick('Off');
  goTo('Subtitles', 'subtitleSentences');
  await wait(250);
  const rolling = drawing();
  press(KEY.OK);
  t(n('Whole sentences: its drawing shows the words, or all of them, with no subtitles at the start too'),
    />Every evening, time</.test(rolling) && />Every evening, time stops here\.</.test(drawing()), rolling.slice(-120));
  press(KEY.OK);
  atStart.pick('As in YouTube');

  for (const [topic, main, key, seen] of [['Appearance', 'clockMode', 'clockBackground', /8:15 PM/], ['Appearance', 'clockMode', 'clockHours', /8:15 PM/], ['Appearance', 'clockMode', 'clockOnlyAfterKey', /8:15 PM/], ['DeArrow', 'enableDeArrow', 'dearrowCrowdTitles', /With DeArrow/], ['SponsorBlock', 'enableSponsorBlock', 'sbMode_sponsor', /skipped/]]) {
    const other = setting(win, main);
    const was = other.value;
    if (main === 'clockMode') other.pick('Off'); else other.set(false);
    goTo(topic, key);
    await wait(250);
    t(n(`${key}, greyed out: its drawing still shows what it does`), lit().classList.contains('dead') && seen.test(drawing()), drawing().slice(-300));
    if (main === 'clockMode') other.pick(was); else other.set(/On/.test(was));
  }

  // On Subscriptions: a list of switches, each as the kind's own row has it until it is turned.
  {
    const KINDS = 'Shorts,Live videos,Upcoming videos,Members-only videos,Mixes,Watched videos,Repeated videos';
    const line = () => `${choice()} ${value()}${lit().classList.contains('mine') ? ', own' : ''}; ${panel().querySelector('.side .def').textContent}`;
    const kept = async () => JSON.stringify(await stored('subscriptionsFilters'));
    const shorts = setting(win, 'removeGlobalShorts');
    // The row's value, and whether it is bold.
    const row = () => { goTo('Home feed', 'subscriptionsFilters'); return value() + (lit().classList.contains('mine') ? ', bold' : ''); };
    shorts.set(true);
    let got = row();
    t(n('On Subscriptions: as elsewhere, nothing picked'), got === 'Same as elsewhere', got);
    press(KEY.OK);
    got = all('.opt').map((x) => x.querySelector('span').textContent).join();
    t(n('...OK lists the seven kinds'), got === KINDS && line() === 'Shorts Hidden; Elsewhere: Hidden', got + ' ' + line());
    const short = />Short</;
    t(n('...with a drawing of Subscriptions: no Short'), !short.test(drawing()));
    press(KEY.OK);
    t(n('...OK turns the kind for Subscriptions alone, and a Short is in the drawing'), line() === 'Shorts Shown, own; Elsewhere: Hidden' && short.test(drawing()) && await kept() === '{"removeGlobalShorts":false}',
      line() + ' ' + config().subscriptionsFilters);
    press(KEY.DOWN);
    got = line();
    press(KEY.OK);
    t(n('...another one the other way'), got === 'Live videos Shown; Elsewhere: Shown' && line() === 'Live videos Hidden, own; Elsewhere: Shown' && await kept() === '{"removeGlobalShorts":false,"removeLiveVideos":true}', got + ' ' + line());
    press(KEY.OK);
    t(n('...OK again: as elsewhere, and nothing of it is kept'), line() === 'Live videos Shown; Elsewhere: Shown' && await kept() === '{"removeGlobalShorts":false}', line());
    press(KEY.BACK);
    t(n('...the row counts what is different, in bold'), rowKey() === 'subscriptionsFilters' && row() === '1 different, bold', where());
    shorts.set(false);
    got = row() + ' ' + await kept();
    t(n('the kind\'s own row turned to the same: the pick is kept, and counts again when it is turned back'), got === 'Same as elsewhere, bold {"removeGlobalShorts":false}', got);
    shorts.set(true);
    t(n('...so'), row() === '1 different, bold', where());
    press(KEY.OK);
    press(KEY.DOWN);
    for (let i = 1; i < 7; i++) { press(KEY.OK); press(KEY.DOWN); }
    press(KEY.BACK);
    t(n('all seven turned: 7 different'), row() === '7 different, bold', where());
    press(KEY.RED);
    t(n('Red: as elsewhere again'), row() === 'Same as elsewhere' && await kept() === '{}', where());
  }

  // 12 or 24 hours: the time in the drawings, of the clock and of a video's end.
  {
    const rows = ['clockMode', 'clockHours', 'timeRemainingMode'].map((key) => setting(win, key));
    const was = rows.map((row) => row.value);
    rows[0].pick('Date and time');
    for (const [hours, clock, end] of [['12 hours', '18 Dec, 8:15 PM<', 'ends at 8:26 PM<'], ['24 hours', '18 Dec, 20:15<', 'ends at 20:26<']]) {
      rows[1].pick(hours);
      goTo('Appearance', 'clockHours');
      await wait(250);
      t(n(`${hours}: the clock's drawing has them`), drawing().includes(clock), drawing().slice(0, 900));
      for (const [left, before] of [['Ends at', '>'], ['Both', '>10:42 left, ']]) {
        rows[2].pick(left);
        goTo('Player', 'timeRemainingMode');
        await wait(250);
        t(n(`...and the one of ${left}`), drawing().includes(before + end), drawing().slice(-300));
      }
    }
    for (const i of [2, 1, 0]) rows[i].pick(was[i]);
  }

  // The clock drawn over a video: its face, its corner and the end time as they are set. At the bottom the player's bar is not up.
  {
    const rows = ['clockMode', 'clockHours', 'clockFace', 'clockCorner'].map((key) => setting(win, key));
    const was = rows.map((row) => row.value);
    const ends = setting(win, 'clockEndTime');
    const also = setting(win, 'clockDuringPlayback');
    // The other rows can be turned only with the clock on.
    rows[0].pick('Time');
    const did = also.checked;
    also.set(true);
    rows[1].pick('24 hours');
    const look = async (key) => {
      goTo('Appearance', key);
      await wait(250);
      const text = drawing();
      const words = [...panel().querySelectorAll('.side .foxtended-clock-own')].map((el) => el.getAttribute('class').replace(/.*foxtended-clock-/, ''));
      for (const m of text.match(/20:15[^<]*|>ends [^<]*/g) || []) words.push(m.replace('>', ''));
      const place = /position: ?absolute; ?((?:left|right): ?22px); ?((?:top|bottom): ?18px)/.exec(text);
      return `${words.join('+')} ${place ? `${place[1]} ${place[2]}`.replace(/: ?/g, ' ') : ''}${/flex-direction: ?row-reverse/.test(text) ? ' reversed' : ''}${/class="bar"/.test(text) ? ' bar' : ''}`;
    };
    for (const [mode, face, corner, end, key, want] of [
      ['Time', 'Digits', 'Top right', false, 'clockCorner', '20:15 right 22px top 18px bar'],
      ['Off', 'Digits', 'Bottom left', false, 'clockCorner', '20:15 left 22px bottom 18px reversed'],
      ['Time', 'Dial', 'Top left', false, 'clockFace', 'dial left 22px top 18px reversed bar'],
      ['Time', 'Flip cards', 'Bottom right', true, 'clockEndTime', 'flip+ends 20:26 right 22px bottom 18px'],
      ['Time', 'Digits', 'Top right', true, 'clockEndTime', '20:15 \u00b7 ends 20:26 right 22px top 18px bar'],
      ['Off', 'Seven segments', 'Top right', false, 'clockFace', 'segments right 22px top 18px bar']
    ]) {
      if (rows[0].value !== 'Time') rows[0].pick('Time');
      if (rows[2].value !== face) rows[2].pick(face);
      if (rows[3].value !== corner) rows[3].pick(corner);
      ends.set(end);
      if (mode === 'Off') rows[0].pick('Off');
      const got = await look(key);
      t(n(`the drawing of ${key}: ${face}, ${corner}${end ? ', the end time' : ''}`), got === want, got);
    }
    rows[0].pick('Time');
    ends.set(false);
    also.set(did);
    for (const i of [3, 2, 1, 0]) if (rows[i].value !== was[i]) rows[i].pick(was[i]);
  }

  {
    const de = setting(win, 'enableDeArrow');
    const spare = setting(win, 'dearrowThumbnailFallback');
    de.set(true);
    const was = spare.value;
    spare.pick('Blank');
    goTo('DeArrow', 'dearrowThumbnailFallback');
    await wait(250);
    t(n('no picture from DeArrow, Blank: its drawing has none'), /Blank/.test(drawing()) && !/<svg/.test(drawing()), drawing().slice(0, 300));
    spare.pick(was);
    de.set(false);
  }

  // ---- One change, one drawing ----
  {
    // Each drawing puts the list's own scroll back to its top, once.
    const list = panel().querySelector('[data-ref="list"]');
    let drawings = 0;
    Object.defineProperty(list, 'scrollTop', { configurable: true, get: () => 0, set: () => { drawings++; } });
    const outside = () => win.dispatchEvent(new win.CustomEvent('foxtended-sidebar-entries'));
    // The drawings in the key press itself, and those that come after it.
    const count = async (act) => {
      await wait(250);
      drawings = 0;
      act();
      const at = drawings;
      const shown = value();
      await wait(250);
      return `${at}+${drawings - at}${value() === shown ? '' : ' then ' + value()}`;
    };
    const is = async (what, act, want) => {
      const got = await count(act);
      t(n(`drawings, at once + later: ${what}: ${want}`), got === want, got);
    };
    goTo('Overview', 'enableAdBlock');
    const ads = value();
    await is('OK on a switch', () => press(KEY.OK), '1+0');
    t(n('...which is turned over'), value() !== ads, value());
    await is('...and Red, back to its default', () => press(KEY.RED), '1+0');
    t(n('...which it is'), value() === ads, value());
    goTo('Appearance', 'clockMode');
    press(KEY.OK);
    press(KEY.DOWN);
    await is('a choice picked from a list', () => press(KEY.OK), '1+0');
    await is('...and Red, back to its default', () => press(KEY.RED), '1+0');
    // Told of from outside: one drawing, also for several, and none is lost beside a key's.
    await is('a change from outside', outside, '0+1');
    await is('three at once', () => { outside(); outside(); outside(); }, '0+1');
    await is('one just before a key', () => { outside(); press(KEY.UP); }, '1+0');
    await is('one just after a key', () => { press(KEY.DOWN); outside(); }, '1+1');
    // The style of YouTube's own subtitles is kept among the settings (caption-style.js), but has no row.
    await is('a change of a setting that is not on the screen', () => {
      win.localStorage.setItem('yt-player-caption-display-settings', JSON.stringify({ data: 'mine', expiration: Date.now() + 1e11, creation: 1 }));
      // It is looked at when the app goes to the background.
      Object.defineProperty(d, 'hidden', { configurable: true, value: true });
      d.dispatchEvent(new win.Event('visibilitychange'));
      delete d.hidden;
    }, '0+0');
    t(n('...which was made'), (await stored('captionStyleBackup'))['yt-player-caption-display-settings'] === 'mine', JSON.stringify(config().captionStyleBackup));
    delete list.scrollTop;
  }

  // ---- An arrow down a list ----
  {
    // A picture's markup goes through this one, with the theme's colours put in.
    const replace = win.String.prototype.replace;
    let pictures = 0;
    win.String.prototype.replace = function (what, by) {
      if (String(what) === '/var\\((--[a-z]+)\\)/g') pictures++;
      return replace.call(this, what, by);
    };
    let queries = 0;
    panel().querySelectorAll = function (sel) { queries++; return win.Element.prototype.querySelectorAll.call(this, sel); };
    goTo('Player', 'none');
    press(KEY.UP, 40);
    await wait(250);
    const from = rowKey();
    pictures = 0;
    queries = 0;
    press(KEY.DOWN, 5);
    const passed = `${pictures} pictures, ${queries} queries`;
    const there = rowKey();
    await wait(250);
    t(n('five rows down: no picture is put together for a row passed, and the screen is not searched for its marks'),
      from !== there && passed === '0 pictures, 0 queries', `${from} to ${there}: ${passed}`);
    t(n('...and one for the row stayed on'), pictures === 1 && rowKey() === there, String(pictures));
    win.String.prototype.replace = replace;
    delete panel().querySelectorAll;
    const marks = () => `${all('.focus').length} ${all('.cat.on').length}`;
    const seen = [marks()];
    for (const act of [() => press(KEY.LEFT), () => press(KEY.DOWN), () => hover(all('.cat')[3]), () => hover(all('.cat')[5]), () => press(KEY.OK), () => press(KEY.DOWN)]) {
      act();
      seen.push(marks());
    }
    t(n('one line has the focus and one topic is on, whatever is pressed or pointed at'), seen.every((x) => x === '1 1'), seen.join(', '));
  }

  // ---- Only what differs is made anew ----
  {
    const lines = () => all('[data-ref="rail"] > *');
    const shot = (sel) => panel().querySelector('.shot ' + sel);
    // The list as it is written: the drawing itself marks the chosen line.
    const written = () => lines().map((x) => x.outerHTML.replace(/ ?\bfocus\b/, '').replace(' class=""', '')).join('\n');
    const same = (was, now) => was.length === now.length && was.every((x, i) => x === now[i]);
    goTo('Picture and sound', 'removeUpscaledFormats');
    await wait(250); // the picture follows the list
    const [rows, shape] = [lines(), shot('svg')];
    press(KEY.OK);
    t(n('OK on a switch leaves every line of the list, and the picture, as they are'), rows.length > 5 && same(rows, lines()) && !!shape && shot('svg') === shape,
      rows.map((x, i) => (x === lines()[i] ? 0 : x.getAttribute('data-key'))).join());
    t(n('...with its own turned over'), tip() === 'Off' && lit().className === 'row mine focus' && lit().querySelector('.sw').className === 'sw', lit().outerHTML);
    const turned = written();
    press(KEY.LEFT);
    press(KEY.DOWN);
    press(KEY.UP);
    press(KEY.RIGHT);
    t(n('...as in a list made from nothing'), !same(rows, lines()) && written() === turned && rowKey() === 'removeUpscaledFormats', written() + ' instead of ' + turned);
    press(KEY.RED);

    goTo('Remote', 'shortcut_key_red');
    press(KEY.OK);
    const [actions, drawn, does] = [lines(), shot('.rem svg'), shot('.rem').textContent];
    press(KEY.DOWN);
    t(n('an arrow in a list of actions changes the words beside the remote only'), same(actions, lines()) && !!drawn && shot('.rem svg') === drawn &&
      shot('.rem').textContent !== does && shot('.rem').textContent.indexOf(choice()) !== -1, `${does} | ${shot('.rem').textContent} | ${choice()}`);
    press(KEY.BACK);

    // Changed in place, its place would glide: the sheet has a transition for it.
    goTo('Subtitles', 'subtitlePosition');
    press(KEY.OK);
    const words = shot('.sub');
    press(KEY.DOWN);
    t(n('the subtitle in the picture is at its new place at once'), !!words && shot('.sub') !== words && shot('.sub').style.bottom !== words.style.bottom &&
      !panel().contains(words), `${words && words.style.bottom} then ${shot('.sub').style.bottom}`);
    press(KEY.BACK);

    // The emoji font of an old TV puts nodes of its own among the words.
    goTo('Picture and sound', 'removeUpscaledFormats');
    const name = () => all('.row')[0].querySelector('b').textContent;
    const was = name();
    all('.row')[0].querySelector('b').appendChild(d.createElement('span')).textContent = 'emoji';
    t(n('a line others wrote in...'), lit() !== all('.row')[0] && name() === was + 'emoji', name());
    press(KEY.OK);
    t(n('...is written again with the next change'), name() === was, name());
    press(KEY.OK);
  }

  // ---- The keys named on the screen ----
  setting(win, 'sbMode_intro').pick('Ask first');
  t(n('the drawing names the key that skips'), goTo('SponsorBlock', 'sbMode_intro') && (await wait(250), /Press Blue to skip/.test(drawing())), drawing().slice(-400));
  for (const [key, action] of [['blue', 'None'], ['yellow', 'Skip or go to highlight']]) {
    setting(win, 'shortcut_key_' + key).pick(action);
    goTo('SponsorBlock', 'sbMode_intro');
    await wait(250);
    t(n(`...and follows it: Blue is ${action === 'None' ? 'off' : 'off, Yellow on'}`),
      (action === 'None' ? /Shows a Skip button/ : /Press Yellow to skip/).test(drawing()), (/class="note">([^<]*)/.exec(drawing()) || [])[1]);
  }
  const menuOn = (key, name) => { setting(win, 'shortcut_key_' + key).pick(name); goTo('SponsorBlock', 'sbMode_intro'); };
  const closeCues = () => panel().querySelectorAll('[data-do="close"] .k').length;
  const redCue = () => !!panel().querySelector('[data-do="default"] .kr');
  t(n('Red is named for Default'), redCue());
  setting(win, 'shortcut_hold_red').pick('Open settings');
  goTo('SponsorBlock', 'sbMode_intro');
  t(n('...but not when it opens the settings held: one press of it closes them'), !redCue() && !!panel().querySelector('[data-do="default"]'));
  setting(win, 'shortcut_hold_red').pick('None');
  setting(win, 'shortcut_outside_red').pick('Open settings');
  goTo('SponsorBlock', 'sbMode_intro');
  t(n('...nor when it opens them outside a video'), !redCue() && !!panel().querySelector('[data-do="default"]'));
  setting(win, 'shortcut_outside_red').pick('Same as in a video');
  // Green alone opens them, and only outside a video: it is still the one named for Close.
  setting(win, 'shortcut_outside_green').pick('Open settings');
  menuOn('green', 'None');
  const closeKey = panel().querySelector('[data-do="close"] .k');
  t(n('the key that opens the settings outside a video is named for Close'), !!closeKey && closeKey.style.background === 'rgb(47, 174, 78)', closeKey ? closeKey.style.background : 'none');
  menuOn('green', 'Open settings');
  setting(win, 'shortcut_outside_green').pick('Same as in a video');
  menuOn('red', 'Open settings');
  t(n('...but not when it closes the settings'), !redCue() && !!panel().querySelector('[data-do="default"]') && closeCues() === 1);
  menuOn('1', 'Open settings');
  t(n('...nor when a number key opens them too'), !redCue() && closeCues() === 1, closeCues() + ' close');

  // The drawing of the remote rings the button of each row.
  {
    const ringOf = async (key) => {
      goTo('Remote', key);
      await wait(250);
      const ring = panel().querySelector('.rem svg rect[stroke]');
      return ring ? `${ring.getAttribute('x')} ${ring.getAttribute('y')}` : 'none';
    };
    const rings = [];
    for (const color of ['red', 'green', 'yellow', 'blue']) {
      const own = [];
      for (const row of ['key', 'outside', 'hold']) own.push(await ringOf(`shortcut_${row}_${color}`));
      rings.push(own.every((ring) => ring === own[0]) ? own[0] : own.join('/'));
    }
    t(n('the drawing of the remote rings the button of the row'), rings.join() === '41 243,99 243,157 243,215 243', rings.join());
    const others = [];
    for (const key of ['0', '33', '34', '413', '457', '1056', '458']) others.push(await ringOf('shortcut_key_' + key));
    t(n('...each has one of its own'), new Set(others.concat(rings, 'none')).size === 12, others.join());
  }

  // ---- The focus stays in the settings ----
  d.getElementById('outside').focus();
  t(n('focus taken outside comes back'), panel().contains(focused()), focused().tagName);
  t(n('no key press left the focus outside'), lost.length === 0 && presses > 200, presses + ' presses; ' + lost.join(', '));

  // ---- Back ----
  // The settings ignore Green and Back in their first half second.
  await wait(Math.max(0, 550 - (Date.now() - openedAt)));
  goTo('Player', 'enablePlaybackSpeed');
  press(KEY.BACK);
  t(n('Back on a row goes to the topics'), isOpen() && inTopics(), where());
  press(KEY.BACK);
  t(n('Back on the topics closes the settings'), !isOpen());
  t(n('...and gives the page its focus back'), focused() === d.getElementById('outside'), focused().tagName);
  // Opened from another element: Escape gives the focus back to that one.
  const second = d.createElement('button');
  second.id = 'second-opener';
  d.body.appendChild(second);
  second.focus();
  await wait(250);
  press(KEY.GREEN);
  t(n('green opens them again on the topic that was open'), isOpen() && topicOn() === 'Player', where());
  await wait(550);
  press(KEY.ESC);
  t(n('Escape closes them too, the focus back on this opener'), !isOpen() && focused() === second, focused().tagName);
  second.remove();
  await wait(250);
  press(KEY.GREEN);
  await wait(550);
  panel().querySelector('[data-do="close"]').click();
  t(n('the X closes them with the pointer, and the clock may show again'), !isOpen() && !d.documentElement.classList.contains('foxtended-settings-open'));

  // The opener disabled while they are open: its focus() does nothing, and the
  // hidden settings must still let go of the focus.
  d.getElementById('outside').focus();
  await wait(250);
  press(KEY.GREEN);
  await wait(550);
  d.getElementById('outside').disabled = true;
  press(KEY.GREEN);
  t(n('disabled opener: focus is released from the hidden settings'), !isOpen() && !panel().contains(focused()), focused().tagName);
  d.getElementById('outside').disabled = false;

  await wait(250);
  const opener = d.getElementById('outside');
  opener.focus();
  press(KEY.GREEN);
  await wait(550);
  opener.remove();
  let refocused = 0;
  opener.focus = () => { refocused++; };
  press(KEY.GREEN);
  t(n('removed opener: it is not focused again'), refocused === 0, refocused);
  t(n('removed opener: focus is released from the hidden settings'), !isOpen() && !panel().contains(focused()), focused().tagName);

  // ---- A stored choice that is none ----
  {
    // Names on Object.prototype: a plain lookup finds something for them.
    const keys = ['searchUploadDate', 'searchDuration', 'searchType', 'searchFeature'];
    const junk = bootPage({ code, config: { searchUploadDate: 'constructor', searchDuration: 'toString', searchType: '__proto__', searchFeature: 'hasOwnProperty' } });
    await wait(50);
    junk.win.foxtended_showOptionsPanel(true);
    const drawn = async (key) => {
      void setting(junk.win, key).text; // chooses the row
      await wait(250);
      return (junk.doc.querySelector('.foxtended-ui-container .shot') || {}).innerHTML || '';
    };
    const odd = [];
    for (const key of keys) {
      const first = await drawn(key);
      setting(junk.win, key).pick(setting(junk.win, key).list()[0].name);
      if (!first || first !== await drawn(key)) odd.push(key);
    }
    t(n('a stored search choice that is none is drawn as Any'), !odd.length && junk.errors.length === 0, odd.concat(junk.errors).join(' | '));
  }

  // ---- A codec this TV cannot play ----
  {
    const asked = [];
    const tv = bootPage({
      code,
      config: { checkForUpdates: false, showWhatsNew: false },
      beforeEval(w) {
        w.MediaSource = class { addSourceBuffer() { } };
        w.MediaSource.isTypeSupported = (type) => { asked.push(type); return !/av01|hev1|hvc1/.test(type); };
      }
    });
    await wait(50);
    const codec = setting(tv.win, 'forceVideoCodec');
    const screen = () => tv.doc.querySelector('.foxtended-ui-container');
    const listed = () => codec.list().map(({ name, note }) => name + (note ? ' - ' + note : '')).join(', ');
    const says = 'Auto, AV1 - Not on this TV, VP9, AVC, HEVC - Not on this TV, Avoid AV1';
    t(n('a codec the TV cannot play says so in the list'), listed() === says, listed());
    const questions = asked.length;
    const line = () => screen().querySelector('.opt.focus');
    const hint = () => (screen().querySelector('.keys .h') || {}).textContent || '';
    const key = (keyCode) => { for (const type of ['keydown', 'keyup']) trustedKey(tv.win, keyCode, tv.doc.activeElement, type); };
    const toasts = () => (tv.doc.querySelector('.foxtended-notification-container') || {}).textContent || '';
    const kept = async () => { await wait(250); return JSON.parse(tv.win.localStorage.getItem('foxtended-configuration')).forceVideoCodec; };

    const greyed = codec.open().filter((l) => l.classList.contains('dead')).map((l) => l.querySelector('span').textContent).join();
    t(n('...and is greyed out'), greyed === 'AV1,HEVC', greyed);
    key(KEY.DOWN);
    t(n('the arrows go to it, with no OK named'), line().textContent === 'AV1Not on this TV' && hint() === '', line().textContent + ' / ' + hint());
    key(KEY.OK);
    t(n('OK there does nothing: the list stays, the setting too, no message'), !!line() && await kept() === 'auto' && toasts() === '', await kept() + ' ' + toasts());
    screen().querySelectorAll('.opt')[4].click();
    t(n('nor does a click on one'), line().textContent === 'HEVCNot on this TV' && await kept() === 'auto' && toasts() === '', await kept() + ' ' + toasts());
    key(KEY.UP);
    key(KEY.UP);
    t(n('...one it plays can be chosen'), line().textContent === 'VP9' && hint() === 'OKChoose', line().textContent + ' / ' + hint());
    key(KEY.OK);
    t(n('...and is'), !line() && codec.value === 'VP9' && await kept() === 'vp9' && toasts() === 'Video codec: VP9, from the next video', codec.value + ' ' + toasts());
    t(n('with VP9 set the list says the same of the others'), listed() === says && asked.length > 0, listed());
    t(n('the TV was asked once'), asked.length === questions, `${questions} then ${asked.length}`);
    t(n('no page errors there'), tv.errors.length === 0, tv.errors.join(' | '));
  }

  t(n('no page errors'), errors.length === 0, errors.join(' | '));
});
