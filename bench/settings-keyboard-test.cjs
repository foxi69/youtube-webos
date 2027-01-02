/**
 * The keyboard of the settings' text boxes (src/settings-keyboard.js, settings-panel.js): its rows in several
 * languages, the walk over its keys, typing with OK and with the pointer, Done and Back, what comes from outside
 * while it is open, and the TV's own keyboard, which is used where it opens.
 *
 *   node bench/settings-keyboard-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, trustedKey, wait, stepTime, setting } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const code = readBundle();
const { t, run } = createReporter();
stepTime();
const n = (s) => `${modern ? 'modern' : 'legacy'}: ${s}`;

const KEY = { L: 37, U: 38, R: 39, D: 40, OK: 13, BACK: 461, RED: 403, GREEN: 404 };
const PLAYER = 'ytlr-player__player-container-player';

/** The app with YouTube in the language `hl` on a TV in the language `tv`, and what the tests do with its keyboard. */
function boot({ hl = 'hu', tv = 'hu-HU', config = {}, page = 'BROWSE', storage } = {}) {
  const { win, doc, errors } = bootPage({
    code,
    bodyClass: 'WEB_PAGE_TYPE_' + page,
    inner: `<button id="outside">YouTube</button><div id="${PLAYER}"></div>`,
    config: Object.assign({
      enableAdBlock: true, enableSponsorBlock: true, enableReturnYouTubeDislike: false, enableDeArrow: false, enableAutoLogin: false,
      thumbnailQuality: 'off', checkForUpdates: false, showWhatsNew: false
    }, config),
    storage,
    setup(w) {
      w.fetch = () => new Promise(() => { });
      w.ytcfg = { get: (key) => (key === 'HL' ? hl : undefined) };
      Object.defineProperty(w.navigator, 'language', { configurable: true, value: tv });
    }
  });
  const env = { win, doc, errors };
  const panel = env.panel = () => doc.querySelector('.foxtended-ui-container');
  const all = env.all = (sel) => Array.from(panel().querySelectorAll(sel));
  env.box = () => panel().querySelector('.foxtended-text-input');
  env.keys = () => all('.board > div');
  env.rows = () => env.keys().map((r) => r.textContent);
  env.isUp = () => env.keys().length > 0;
  env.lit = () => all('.focus').map((x) => x.textContent.trim()).join('+');
  env.cue = () => all('.keys .h, .keys [data-do="back"]').map((x) => x.textContent).join(' | ');
  env.messages = () => Array.from(doc.querySelectorAll('.message')).map((m) => m.textContent).filter((m) => /in the list|blocked:/i.test(m)).join(' | ');
  env.send = (keyCode, type = 'keydown', init) => trustedKey(win, keyCode, doc.activeElement || doc.body, type, init);
  env.press = (keyCode, times = 1) => {
    let last;
    for (let i = 0; i < times; i++) { last = env.send(keyCode); env.send(keyCode, 'keyup'); }
    return last;
  };
  env.walk = (way) => way.split('').map((dir) => { env.press(KEY[dir]); return env.lit(); }).join(' ');
  env.stored = async (key = 'blockedKeywords') => { await wait(300); return JSON.stringify(JSON.parse(win.localStorage.getItem('foxtended-configuration'))[key]); };
  env.names = () => all('.opt').slice(1).map((x) => x.textContent).join();
  /** The list of a setting, and OK on its box, which opens the keyboard. */
  env.open = (key = 'blockedKeywords') => { setting(win, key).open(); env.press(KEY.OK); return env.isUp(); };
  env.key = (name) => all('.board button').filter((x) => x.textContent.trim() === name)[0];
  // The pointer, as the TV sends it: YouTube adds an OK of its own. Chrome 38 has no isTrusted.
  let x = 0;
  env.hover = (node) => node.dispatchEvent(new win.MouseEvent('mousemove', { bubbles: true, clientX: ++x }));
  env.click = (node) => {
    env.hover(node);
    const ok = { isTrusted: modern ? false : undefined };
    const mouse = (type) => node.dispatchEvent(new win.MouseEvent(type, { bubbles: true, cancelable: true }));
    // On what has the focus an old TV sends none.
    const both = modern || node !== doc.activeElement;
    mouse('mousedown');
    if (both) trustedKey(win, KEY.OK, node, 'keydown', ok);
    mouse('mouseup');
    if (both) trustedKey(win, KEY.OK, node, 'keyup', ok);
    if (panel().contains(node)) mouse('click');
  };
  /** Types with the pointer. */
  env.type = (text) => { for (const letter of text) env.click(env.key(letter === ' ' ? 'Space' : letter)); };
  env.outside = async (name, detail = {}) => { win.dispatchEvent(new win.CustomEvent(name, { detail })); await wait(50); };
  env.author = (author) => { doc.getElementById(PLAYER).getVideoData = () => ({ author }); };
  env.lgKeyboard = async (visibility) => { doc.dispatchEvent(new win.CustomEvent('keyboardStateChange', { detail: { visibility } })); await wait(50); };
  return env;
}

const LATIN = ['abcdefghij', 'klmnopqrst', 'uvwxyz-\'.&'];
const END = ['0123456789', 'SpaceDeleteDone'];
const RUSSIAN = ['абвгдеёжзи', 'йклмнопрст', 'уфхцчшщъыь', 'эюя'];

run(async () => {
  // ---- The rows ----
  for (const [what, hl, tv, rows] of [
    ['Hungarian: its letters after a-z', 'hu', 'hu-HU', [...LATIN, 'áéíóöőúüű', ...END]],
    ['English: a-z alone', 'en-GB', 'en-US', [...LATIN, ...END]],
    ['YouTube in English on a Hungarian TV: the letters of the TV', 'en', 'hu-HU', [...LATIN, 'áéíóöőúüű', ...END]],
    ['two languages: each letter once', 'de', 'hu-HU', [...LATIN, 'äöüßáéíóőú', 'ű', ...END]],
    ['Russian: its alphabet first', 'ru', 'ru-RU', [...RUSSIAN, ...LATIN, ...END]],
    ['Serbian: both', 'sr', 'sr-RS', ['абвгдђежзи', 'јклљмнњопр', 'стћуфхцчџш', ...LATIN, 'čćđšž', ...END]],
    ['English on a Hebrew TV, which has the new name of the language', 'en', 'he-IL', ['יטחזוהדגבא', 'פעסןנםמלךכ', 'תשרקץצף', ...LATIN, ...END]],
    ['Hebrew by its old name and its new one: once', 'iw', 'he-IL', ['יטחזוהדגבא', 'פעסןנםמלךכ', 'תשרקץצף', ...LATIN, ...END]],
    ['a language with neither: a-z', 'ja', 'ja-JP', [...LATIN, ...END]],
    ['a name that is no language', 'constructor', '', [...LATIN, ...END]]
  ]) {
    const env = boot({ hl, tv });
    const up = env.open();
    t(n(`rows, ${what}`), up && env.rows().join('|') === rows.join('|') && env.errors.length === 0, env.rows().join('|') + ' ' + env.errors.join());
  }

  // YouTube's page runs from the right in Hebrew and Arabic: the keys do not, or Right would go to the left.
  {
    const env = boot({ hl: 'iw', tv: 'he-IL' });
    env.doc.body.setAttribute('dir', 'rtl');
    const way = (node) => env.win.getComputedStyle(node).direction;
    t(n('rows, a page from the right: the settings run from the left'), env.open() && way(env.doc.body) === 'rtl' && way(env.panel()) === 'ltr', way(env.doc.body) + ' ' + way(env.panel()));
  }

  // ---- The walk, and one key lit at a time ----
  {
    const env = boot();
    const { press, box } = env;
    const { open } = setting(env.win, 'blockedKeywords');
    open();
    t(n('the list opens on the box, without a keyboard'), !env.isUp() && env.doc.activeElement === box() && env.cue() === 'OKType | BackDone' && box().placeholder === 'A word or phrase', env.cue() + ' ' + box().placeholder);
    const ok = press(KEY.OK);
    t(n('OK on the empty box opens it on its first key, and the TV gets no OK'), env.isUp() && env.lit() === 'a' && ok.defaultPrevented && env.cue() === 'OKType | BackClose the keyboard' && env.doc.activeElement === box(),
      env.lit() + ' ' + env.cue());
    t(n('...with the box marked, and the names out of the way'), panelHas(env, '.main.typing .foxtended-text-input'));
    const want = 'b a j t & ű 9 Done j Done Delete Space Done 8 Done Space 1 é á ű 8 9 0 1';
    const got = env.walk('RLLDDDDDDULLLUDRUULLDRRR');
    t(n('the arrows go round at every edge, and a short row keeps the column'), got === want, got);
    await env.outside('foxtended-sidebar-entries');
    t(n('drawn again from outside: the same key is lit, alone'), env.lit() === '1', env.lit());
    press(KEY.R);
    t(n('...and the next step leaves one lit too'), env.lit() === '2', env.lit());

    // An arrow is two changes of a class.
    const seen = [];
    const look = new env.win.MutationObserver((list) => { for (const m of list) seen.push(m.type + ' ' + m.attributeName); });
    look.observe(env.panel(), { attributes: true, childList: true, characterData: true, subtree: true });
    press(KEY.R);
    await wait(250);
    t(n('an arrow changes two classes and nothing else'), seen.join() === 'attributes class,attributes class', seen.join());
    look.disconnect();

    // ---- Typing ----
    press(KEY.BACK);
    t(n('Back closes it, on the box'), !env.isUp() && env.lit() === 'Add' && env.doc.activeElement === box() && !panelHas(env, '.typing'), env.lit());
    press(KEY.OK);
    t(n('opened again: on its first key'), env.lit() === 'a', env.lit());
    press(KEY.D); press(KEY.L); press(KEY.L); press(KEY.L); // r
    const typed = [];
    const type = (...codes) => { for (const c of codes) press(c); typed.push(`"${box().value}"`); };
    type(KEY.OK);
    type(KEY.U, KEY.L, KEY.L, KEY.L, KEY.OK);
    type(KEY.L, KEY.L, KEY.L, KEY.L, KEY.OK);
    type(KEY.U, KEY.OK);
    type(KEY.R, KEY.OK);
    t(n('OK types the key it is on: r, e, a, Space, and Delete takes the last one off'), typed.join() === '"r","re","rea","rea ","rea"', typed.join() + ' ' + env.lit());
    // Held. Chromium 38 leaves the mark of a repeat off one now and then.
    env.send(KEY.OK);
    const once = box().value;
    env.send(KEY.OK, 'keydown', { repeat: true });
    env.send(KEY.OK, 'keydown');
    env.send(KEY.OK, 'keydown', { repeat: true });
    env.send(KEY.OK, 'keyup');
    t(n('a held OK types once'), once === 're' && box().value === 're', once + ' ' + box().value);
    press(KEY.OK, 4);
    t(n('Delete with nothing left does nothing'), box().value === '' && env.lit() === 'Delete' && env.isUp(), box().value);
    box().value = 'a😀';
    press(KEY.OK);
    t(n('Delete takes an emoji a keyboard typed whole'), box().value === 'a', JSON.stringify(box().value));
    press(KEY.OK);
    press(KEY.R);
    press(KEY.OK);
    t(n('Done with nothing typed only closes it'), !env.isUp() && await env.stored() === '[]' && env.doc.activeElement === box(), await env.stored());
    press(KEY.OK);
    env.type('rea');
    env.press(KEY.U); // from a: the last row
    env.press(KEY.L);
    t(n('precondition: on Done'), env.lit() === 'Done' && box().value === 'rea', env.lit() + ' ' + box().value);
    press(KEY.OK);
    t(n('Done adds the word, and the empty box is the chosen line again'), await env.stored() === '["rea"]' && !env.isUp() && box().value === '' && env.doc.activeElement === box() && env.names() === 'rea' && env.cue() === 'OKType | BackDone',
      await env.stored() + ' ' + env.names() + ' ' + env.cue());
    press(KEY.OK);
    env.type('rea');
    env.click(env.key('Done'));
    t(n('...typed once more: it is in the list already, and it says so'), env.messages() === 'Already in the list: rea' && await env.stored() === '["rea"]' && !env.isUp(), env.messages());

    // ---- Back, and what stays in the box ----
    press(KEY.OK);
    env.type('ab c');
    press(KEY.BACK);
    t(n('Back closes it, the text stays in the box and is not stored'), !env.isUp() && box().value === 'ab c' && await env.stored() === '["rea"]' && env.cue() === 'OKAdd | BackDone', box().value + ' ' + env.cue());
    press(KEY.OK);
    t(n('...OK adds it'), await env.stored() === '["rea","ab c"]' && !env.isUp() && box().value === '', await env.stored());
    press(KEY.OK);
    env.type('ab');
    press(KEY.BACK, 2);
    press(KEY.OK);
    t(n('a second Back leaves the list, and the text goes'), box().value === '' && env.names() === 'rea,ab c' && !env.isUp(), box().value + ' ' + env.names());
    // A digit of the remote goes into the box by itself, which tells of it.
    press(KEY.OK);
    const digit = env.send(53);
    t(n('a digit is left to the box while the keyboard is open'), !digit.defaultPrevented && env.isUp() && env.lit() === 'a', env.lit());
    press(KEY.BACK);
    box().value = '5';
    box().dispatchEvent(new env.win.Event('input', { bubbles: true }));
    t(n('a digit typed with it closed: OK adds it, and is said to'), env.cue() === 'OKAdd | BackDone', env.cue());
    press(KEY.OK);
    t(n('...so'), await env.stored() === '["rea","ab c","5"]', await env.stored());

    // ---- The pointer ----
    press(KEY.OK);
    env.hover(env.key('m'));
    t(n('the key the pointer is on is the lit one'), env.lit() === 'm', env.lit());
    press(KEY.R);
    t(n('...and the arrows go on from it'), env.lit() === 'n', env.lit());
    env.click(env.key('m'));
    t(n('a click types it once, though the TV sends an OK with it'), box().value === 'm' && env.isUp(), box().value);
    env.hover(env.key('Delete'));
    press(KEY.D);
    const under = env.lit();
    press(KEY.U);
    press(KEY.U);
    t(n('from Delete with the pointer: the middle of the rows'), under === 'f' && env.lit() === '5', under + ' ' + env.lit());
    env.click(env.key('Delete'));
    // Over a topic and back.
    env.type('ab');
    env.hover(env.all('.cat')[3]);
    const away = env.lit();
    env.hover(env.key('c'));
    t(n('over a topic and back: the keyboard and the text are still there'), away === env.all('.cat')[3].textContent && env.lit() === 'c' && box().value === 'ab' && env.isUp() && env.doc.activeElement === box(), away + ' ' + env.lit() + ' ' + box().value);
    env.click(env.panel().querySelector('[data-do="add"]'));
    t(n('a click on Add adds and closes it'), await env.stored() === '["rea","ab c","5","ab"]' && !env.isUp(), await env.stored());
    box().value = 'xy';
    box().setSelectionRange(1, 1);
    env.click(box());
    t(n('a click into the box opens it with the text that is there, to go on at its end'), env.isUp() && box().value === 'xy' && env.lit() === 'a' && box().selectionStart === 2, box().value + ' ' + env.lit() + ' ' + box().selectionStart);
    box().setSelectionRange(1, 1);
    press(KEY.R);
    env.click(box());
    t(n('...a second one leaves it as it is'), env.isUp() && box().value === 'xy' && env.lit() === 'b' && box().selectionStart === 2 && await env.stored() === '["rea","ab c","5","ab"]', await env.stored());
    env.type('z');
    t(n('...typed at its end'), box().value === 'xyz' && box().selectionStart === 3, box().value + ' ' + box().selectionStart);
    env.hover(env.all('.cat')[3]);
    press(KEY.D);
    t(n('the pointer on a topic, then an arrow: the next topic, without a keyboard'), !env.isUp() && env.lit() === env.all('.cat')[4].textContent && env.panel().querySelector('[data-ref="title"]').textContent === env.lit(), env.lit());
    env.open();
    t(n('...and the list opens as it was, its box empty'), env.isUp() && box().value === '' && env.lit() === 'a', box().value);
    env.click(env.all('.cat')[2]);
    t(n('a click on a topic leaves it too'), !env.isUp() && env.panel().querySelector('[data-ref="title"]').textContent === env.all('.cat')[2].textContent);

    // ---- Green, Red ----
    env.open();
    env.type('ab');
    press(KEY.RED);
    t(n('Red does nothing in it'), env.isUp() && box().value === 'ab' && await env.stored() === '["rea","ab c","5","ab"]', await env.stored());
    await wait(600);
    press(KEY.GREEN);
    const shut = env.panel().style.display;
    await wait(600);
    press(KEY.GREEN);
    await wait(600);
    t(n('Green closes the settings; opened again they are on the row'), shut === 'none' && env.panel().style.display === 'block' && !env.isUp() && /^Words in the title/.test(env.lit()) && await env.stored() === '["rea","ab c","5","ab"]', shut + ' ' + env.lit());
    t(n('no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- What comes from outside while it is open ----
  {
    const env = boot({ page: 'WATCH', config: { blockedChannels: ['Old Name', 'Other'] } });
    const { box, press } = env;
    env.author('First Channel');
    const list = setting(env.win, 'blockedChannels');
    list.open();
    const first = env.names();
    env.author('Next One');
    await env.outside('foxtended-sidebar-entries');
    t(n('precondition: another video starts, and its channel is offered in the open list'), /First Channel/.test(first) && /Next One/.test(env.names()), first + ' ' + env.names());
    press(KEY.OK);
    env.type('new');
    const same = box();
    env.author('');
    await env.outside('foxtended-sidebar-entries');
    await env.outside('foxtended-profile-change');
    t(n('another video, another account while one types: the box, its text and the key stay'), box() === same && box().value === 'new' && env.isUp() && env.lit() === 'w' && env.doc.activeElement === same, box().value + ' ' + env.lit());
    press(KEY.BACK);
    t(n('...Back: the list as it is now, with the text in the box'), box().value === 'new' && env.names() === 'Old Name,Other' && env.cue() === 'OKAdd | BackDone', box().value + ' ' + env.names() + ' ' + env.cue());
    env.click(box());
    env.type('er');
    await env.outside('foxtended-profile-change');
    env.click(env.key('Done'));
    t(n('...Done adds it to the names of now'), await env.stored('blockedChannels') === '["Old Name","Other","newer"]' && env.names() === 'Old Name,Other,newer' && !env.isUp(), await env.stored('blockedChannels') + ' ' + env.names());
    // A name out, and typed again on the keyboard.
    press(KEY.D);
    press(KEY.OK);
    press(KEY.U);
    press(KEY.OK);
    const out = await env.stored('blockedChannels');
    env.type('old');
    env.type(' ');
    env.type('name');
    env.click(env.key('Done'));
    t(n('a name taken out and typed again: back in its place'), out === '["Other","newer"]' && await env.stored('blockedChannels') === '["Old Name","Other","newer"]', out + ' ' + await env.stored('blockedChannels'));
    // The settings closed while another account's come: with no list of names known, the keyboard goes too.
    press(KEY.OK);
    env.type('x');
    await env.outside('foxtended-profile-change');
    await wait(600);
    press(KEY.GREEN);
    await wait(600);
    press(KEY.GREEN);
    t(n('closed and opened after that: on the row, without the keyboard'), !env.isUp() && /^Blocked channels/.test(env.lit()), env.lit());
    await wait(600);
    t(n('no page errors (from outside)'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- A real keyboard, on a TV that passes its letters ----
  {
    const env = boot();
    const real = (text) => {
      env.box().value += text;
      env.box().dispatchEvent(new env.win.Event('input', { bubbles: true }));
    };
    t(n('real keyboard: ours is up, on its first key (precondition)'), env.open() && env.lit() === 'a', env.lit());
    real('4');
    t(n('...a digit, as the remote sends too: the key stays'), env.lit() === 'a', env.lit());
    real('b');
    t(n('...a letter: Done is the key'), env.lit() === 'Done', env.lit());
    real('2');
    t(n('...a digit after it: still'), env.lit() === 'Done', env.lit());
    env.press(KEY.OK);
    t(n('...so Enter adds what was typed'), await env.stored() === '["4b2"]' && !env.isUp(), await env.stored());
    t(n('real keyboard: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- An account recognised late, with names and a theme of its own ----
  {
    const identity = (id) => JSON.stringify({ data: { identityType: 'SIGNED_IN', obfuscatedGaiaId: id } });
    const WHO = 'yt.leanback.default::last-identity-used';
    const own = (w) => Object.keys(w.localStorage).filter((k) => k.indexOf('foxtended-configuration::') === 0);
    const config = { perAccountSettings: true, blockedKeywords: ['mine', 'second', 'third'] };
    const first = boot({ config, storage: { [WHO]: identity('2222') } });
    await wait(300);
    const [key] = own(first.win);
    const theirs = JSON.stringify(Object.assign(JSON.parse(first.win.localStorage.getItem(key)), { blockedKeywords: ['theirs', 'also'], uiTheme: 'classic-red' }));
    const env = boot({ config, storage: { [WHO]: identity('1111'), [key]: theirs } });
    const { box, press } = env;
    await wait(300);
    const page = (type) => { env.doc.body.className = 'WEB_PAGE_TYPE_' + type; return wait(20); };
    await page('ACCOUNT_SELECTOR');
    await page('BROWSE');
    // The settings are opened before YouTube has written down who was picked.
    setting(env.win, 'blockedKeywords').open();
    press(KEY.D);
    press(KEY.OK); // mine, out
    const before = env.names();
    press(KEY.U);
    press(KEY.OK);
    env.type('new');
    env.win.localStorage.setItem(WHO, identity('2222'));
    const colour = () => env.doc.querySelector('.foxtended-ui-container') && /#ff6259/.test(env.doc.head.textContent);
    const fox = !colour();
    await wait(1600);
    t(n('another account while one types, in another theme: the text and the key stay'), before === 'mineTaken out,second,third' && fox && colour() && box().value === 'new' && env.isUp() && env.lit() === 'w' && env.doc.activeElement === box(),
      [before, fox, colour(), box().value, env.lit()].join(' '));
    env.click(env.key('Done'));
    await wait(300);
    const lists = own(env.win).map((k) => (k === key ? 'theirs: ' : 'mine: ') + JSON.parse(env.win.localStorage.getItem(k)).blockedKeywords).sort().join(' / ');
    t(n('...Done adds it to that account\'s names, and the other one\'s are as they were left'), lists === 'mine: second,third / theirs: theirs,also,new' && env.names() === 'theirs,also,new', lists + ' ' + env.names());
    t(n('no page errors (another account)'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- The wheel ----
  {
    const names = 'one two three four five six seven eight nine ten eleven twelve'.split(' ');
    const env = boot({ config: { blockedKeywords: names } });
    // jsdom lays nothing out: a list of 1500.
    Object.defineProperty(env.win.HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return this.getAttribute('data-ref') === 'rail' ? 1500 : 76; } });
    setting(env.win, 'blockedKeywords').open();
    const at = () => env.panel().querySelector('[data-ref="rail"]').style.transform;
    const roll = (deltaY = 100) => env.panel().dispatchEvent(new env.win.WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));
    const top = at();
    roll();
    const rolled = at();
    env.press(KEY.U);
    env.press(KEY.OK);
    const opened = env.isUp() && at();
    roll();
    t(n('the wheel rolls the list, but not while the keyboard is open'), top === 'translateY(0px)' && rolled === 'translateY(-160px)' && opened === top && at() === top, [top, rolled, opened, at()].join());
    env.press(KEY.BACK);
    roll(20);
    const little = at();
    env.click(env.box());
    t(n('rolled a little, a click into the box: back at the top, over the keys'), little === 'translateY(-20px)' && env.isUp() && at() === top, little + ' ' + at());
  }

  // ---- The TV's own keyboard ----
  {
    const env = boot();
    const { box, press } = env;
    setting(env.win, 'blockedKeywords').open();
    await env.lgKeyboard(false);
    press(KEY.OK);
    t(n('the TV tells that its keyboard is gone: ours opens'), env.isUp());
    env.type('ab');
    await env.lgKeyboard(true);
    t(n('the TV\'s own opens: ours goes, the text stays'), !env.isUp() && box().value === 'ab' && env.cue() === 'OKAdd | BackDone', box().value + ' ' + env.cue());
    box().value = '';
    const ok = press(KEY.OK);
    t(n('...from then on OK on the empty box is the TV\'s'), !ok.defaultPrevented && !env.isUp() && env.cue() === 'OKAdd | BackDone', String(ok.defaultPrevented) + env.cue());
    env.click(box());
    t(n('...and a click into it'), !env.isUp() && env.doc.activeElement === box());
    box().value = 'cd';
    press(KEY.OK);
    t(n('...OK with text adds it'), await env.stored() === '["cd"]', await env.stored());
    env.hover(env.all('.cat')[4]);
    press(KEY.OK);
    t(n('...OK with the pointer on a topic is not the box\'s: it opens the topic'), env.panel().querySelector('[data-ref="title"]').textContent === env.all('.cat')[4].textContent && !box(), env.lit());
  }

  // ---- Vietnamese, and the other two lists ----
  {
    const env = boot({ hl: 'vi', tv: 'vi-VN' });
    env.open();
    const tones = env.keys()[3].textContent;
    env.type('a');
    env.click(env.keys()[3].children[8]);
    const a = env.box().value;
    env.press(KEY.BACK);
    env.press(KEY.OK);
    t(n('Vietnamese: a tone goes onto the letter before it'), tones === 'ăâđêôơư\u00a0\u0300\u00a0\u0309\u00a0\u0303' && a === '\u1ea3' && await env.stored() === '["\u1ea3"]', escape(tones) + ' ' + escape(a));
    env.press(KEY.OK);
    env.type('a');
    env.click(env.keys()[3].children[8]);
    env.click(env.key('Delete'));
    t(n('...and Delete takes both off'), env.box().value === '', escape(env.box().value));
    for (const [key, name] of [['blockedChannels', 'tom & jerry'], ['sbWhitelistChannels', 'mr. b']]) {
      const up = env.open(key);
      const hint = env.box().placeholder;
      env.type(name);
      env.click(env.key('Done'));
      t(n(`${key}: the same keyboard`), up && hint === 'Channel name' && await env.stored(key) === JSON.stringify([name]), hint + ' ' + await env.stored(key));
    }
    t(n('no page errors (Vietnamese)'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- A held OK on a switch ----
  {
    const env = boot();
    env.win.foxtended_showOptionsPanel(true);
    await wait(600);
    const ads = { row: () => env.panel().querySelector('.row[data-key="enableAdBlock"]'), get checked() { return this.row().querySelector('.tip').textContent; } };
    ads.row().click();
    const was = ads.checked;
    env.send(KEY.OK);
    env.send(KEY.OK, 'keydown', { repeat: true });
    env.send(KEY.OK, 'keydown');
    env.send(KEY.OK, 'keydown', { repeat: true });
    env.send(KEY.OK, 'keyup');
    t(n('a held OK on a switch turns it once'), was === 'Hidden' && ads.checked === 'Shown', `${was} ${ads.checked}`);
    env.press(KEY.OK);
    t(n('...and the next press turns it back'), ads.checked === was, String(ads.checked));
  }
});

function panelHas(env, sel) {
  return !!env.panel().querySelector(sel);
}
