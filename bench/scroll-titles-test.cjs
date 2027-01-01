/**
 * Scroll Long Titles (scroll-titles.js): 2 s after a tile is focused, its
 * title, when YouTube has cut it to two lines, scrolls up in its box. Checks
 * the switch in the panel, off by default; the lockup tiles (clamp on the
 * title) and the older tiles (clamp on its parent); a title that is not cut;
 * that the box gets back what it had when the focus moves or the switch goes
 * off; a title with the legacy emoji fix's images, which keeps its live text;
 * a title whose text changes while it scrolls, which starts again; and that
 * nothing is read of the page before the 2 s are over.
 *
 * Usage: node bench/scroll-titles-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, bootPage, trustedKey, wait, stepTime, setting } = require('./harness.cjs');

const { t, run } = createReporter();
stepTime();
const CLASS = 'foxtended-title-scroll';

// Heights jsdom does not lay out: the title box is 96px, two lines of 48px,
// and its text `full` px tall.
const TILES =
  '<yt-lockup-view-model id="long" tabindex="0"><yt-lockup-metadata-view-model>' +
  '<yt-core-attributed-string class="clamp" data-full="240">A long title over five lines</yt-core-attributed-string>' +
  '<span class="channel">A channel</span></yt-lockup-metadata-view-model></yt-lockup-view-model>' +
  '<yt-lockup-view-model id="short" tabindex="0"><yt-lockup-metadata-view-model>' +
  '<yt-core-attributed-string class="clamp" data-full="96">A short title</yt-core-attributed-string>' +
  '</yt-lockup-metadata-view-model></yt-lockup-view-model>' +
  '<ytlr-tile-renderer id="old" tabindex="0"><ytlr-tile-metadata-renderer>' +
  '<div class="clamp" data-full="144"><yt-formatted-string>An older tile, three lines</yt-formatted-string></div>' +
  '</ytlr-tile-metadata-renderer></ytlr-tile-renderer>' +
  // A title the legacy emoji fix (emoji-font.js) has rendered emoji images in.
  '<yt-lockup-view-model id="emoji" tabindex="0"><yt-lockup-metadata-view-model>' +
  '<yt-core-attributed-string class="clamp" data-full="144">A cosy title <emoji-render class="twemoji-injected">' +
  '<img class="emoji" alt="x"><span class="twemoji-hidden-text">x</span></emoji-render> over three lines</yt-core-attributed-string>' +
  '</yt-lockup-metadata-view-model></yt-lockup-view-model>' +
  // A title YouTube does not cut, and a tile without one.
  '<yt-lockup-view-model id="whole" tabindex="0"><yt-lockup-metadata-view-model>' +
  '<yt-core-attributed-string data-full="240">A long title with room for all of it</yt-core-attributed-string>' +
  '</yt-lockup-metadata-view-model></yt-lockup-view-model>' +
  '<ytlr-tile-renderer id="untitled" tabindex="0"></ytlr-tile-renderer>' +
  '<button id="other">Not a tile</button>';

function boot(cfg, preFocus) {
  const { win, errors } = bootPage({
    head: '<style>.clamp{-webkit-line-clamp:2}</style>',
    inner: TILES,
    consoleErrors: false,
    config: Object.assign({
      enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableAutoLogin: false
    }, cfg),
    setup(w) {
      if (preFocus) w.document.getElementById(preFocus).focus();
      w.requestAnimationFrame = () => 0;
      w.cancelAnimationFrame = () => { };
    },
    fetch: () => Promise.reject(new Error('offline'))
  });
  win.document.querySelectorAll('[data-full]').forEach(laidOut);
  return { win, errors };
}

function laidOut(el) {
  Object.defineProperty(el, 'clientHeight', { get: () => 96 });
  Object.defineProperty(el, 'scrollHeight', { get: () => (el.classList.contains(CLASS) ? +el.dataset.full : 96) });
}

const box = (win, id) => win.document.querySelector('#' + id + ' [data-full]');
// What moves the title's ::after or ::before, read from the parsed rules. Every
// rule that reaches it and sets the property or a transition is listed, so one
// that overrides the animation shows up beside it.
function moves(win, pseudo, property) {
  const el = win.document.querySelector('.' + CLASS);
  const reaches = (sel) => sel.endsWith('::' + pseudo) &&
    (sel === `.${CLASS}::${pseudo}` || !!el && el.matches(sel.slice(0, -pseudo.length - 2) || '*'));
  return [...win.document.styleSheets].flatMap((s) => [...s.cssRules])
    .filter((r) => r.selectorText && r.selectorText.split(',').some((sel) => reaches(sel.trim())) &&
      [...r.style].some((name) => name === property || name.startsWith('transition')))
    .map((r) => `${r.style.getPropertyValue(property)}, ${r.style.getPropertyValue('transition')}`)
    .join(' + ') || 'nothing';
}

// The setting's row, with the settings closed again (a press in their first
// 500 ms is ignored) and the focus back on the page. A click on the row, hidden
// by then, still turns it over: that takes the focus from nothing.
async function closedRow(win) {
  const on = setting(win, 'scrollLongTitles').checked;
  const row = win.document.querySelector('.row[data-key="scrollLongTitles"]');
  row.click();
  await wait(600);
  trustedKey(win, 404);
  return { on, row };
}

run(async () => {
  {
    const { win, errors } = boot({});
    win.document.getElementById('long').focus();
    const focused = win.document.activeElement.id;
    await wait(2300);
    t('off: the focused tile\'s title stays as it is',
      focused === 'long' && !box(win, 'long').classList.contains(CLASS) && !box(win, 'long').style.height, focused);
    t('a Scroll long titles switch, off by default', !(await closedRow(win)).on);
    t('off: no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    const { win, errors } = boot({ scrollLongTitles: true });
    const long = box(win, 'long');
    win.document.getElementById('long').focus();
    await wait(1000);
    t('on: nothing before 2 s', !long.classList.contains(CLASS));
    await wait(1300);
    t('on: after 2 s the cut title scrolls, its box kept at 96px',
      long.classList.contains(CLASS) && long.style.height === '96px', long.className + ' ' + long.style.height);
    t('on: by the 144px it overflows, 2 s a 48px line', moves(win, 'after', 'transform') === 'translateY(-144px), transform 6s linear', moves(win, 'after', 'transform'));
    t('on: the ::after copy gets the whole title', long.getAttribute('data-foxtended-title') === 'A long title over five lines', long.getAttribute('data-foxtended-title'));
    t('on: the channel line is not touched', !win.document.querySelector('.channel').className.includes(CLASS));

    win.document.getElementById('short').focus();
    t('focus moves: the box gets back what it had', !long.classList.contains(CLASS) && !long.style.height && !long.hasAttribute('data-foxtended-title') && moves(win, 'after', 'transform') === 'nothing');
    await wait(2300);
    const short = box(win, 'short');
    t('a title that is not cut does not move', !short.classList.contains(CLASS) && !short.style.height);

    win.document.getElementById('old').focus();
    await wait(2300);
    const old = box(win, 'old');
    t('older tile: the clamp box around the title scrolls, by 48px in 2 s',
      old.classList.contains(CLASS) && moves(win, 'after', 'transform') === 'translateY(-48px), transform 2s linear' &&
      old.getAttribute('data-foxtended-title') === 'An older tile, three lines', old.className);

    win.document.getElementById('other').focus();
    t('focus off the tiles: back as it was', !old.classList.contains(CLASS) && !old.style.height);

    // Focus that leaves with nothing taking it: no focusin.
    win.document.getElementById('long').focus();
    await wait(2300);
    const was = long.classList.contains(CLASS);
    win.document.activeElement.blur();
    t('focus lost to nothing: back as it was', was && win.document.activeElement === win.document.body &&
      !long.classList.contains(CLASS) && !long.style.height, String(was));
    t('on: no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    // webOS 4 moves the copy only when the title box starts a transition of its
    // own in the same frame: both must be there as soon as the 2 s timer, held
    // here and fired by hand, has run.
    const { win, errors } = boot({ scrollLongTitles: true });
    const held = [];
    const real = win.setTimeout;
    win.setTimeout = function (fn, ms) { return ms === 2000 ? held.push(fn) : real.apply(win, arguments); };
    win.document.getElementById('long').focus();
    const state = () => {
      const el = box(win, 'long');
      const s = win.getComputedStyle(el);
      return `${s.opacity || 1} ${s.transition || 'none'} | ${moves(win, 'after', 'transform')} | ` +
        `${el.classList.contains(CLASS + '-copy')} ${el.getAttribute('data-foxtended-title')}`;
    };
    const before = state();
    const timers = held.length;
    for (const fn of held.splice(0)) fn();
    t('the title box starts a transition of its own with the copy, in the same frame',
      timers === 1 && before === '1 none | nothing | false null' &&
      state() === '0.999 opacity .05s linear | translateY(-144px), transform 6s linear | true A long title over five lines',
      `${timers} | ${before} | ${state()}`);
    t('same frame: no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    // Switched off with the tile still focused: only the setting's change
    // listener can stop it.
    const { win, errors } = boot({ scrollLongTitles: true });
    const { row } = await closedRow(win);
    win.document.getElementById('long').focus();
    await wait(2300);
    const long = box(win, 'long');
    const before = long.classList.contains(CLASS) && win.document.activeElement.id === 'long';
    row.click();
    const after = win.document.activeElement.id;
    t('switched off while it scrolls: the box gets back what it had',
      before && after === 'long' && !long.classList.contains(CLASS) && !long.style.height, after);
    t('switch: no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    // The legacy emoji fix's images would show as bare characters in a text
    // copy: that title keeps its live text, moved by the ::before margin.
    const { win, errors } = boot({ scrollLongTitles: true });
    win.document.getElementById('emoji').focus();
    await wait(2300);
    const el = box(win, 'emoji');
    t('emoji images: the live text scrolls, no copy',
      el.classList.contains(CLASS) && !el.classList.contains(CLASS + '-copy') && !el.hasAttribute('data-foxtended-title') &&
      moves(win, 'before', 'margin-top') === '-48px, margin-top 2s linear',
      el.className + ' ' + moves(win, 'before', 'margin-top'));
    // A title changed while it scrolls (DeArrow, say): it starts again with the new text.
    win.document.getElementById('long').focus();
    await wait(2300);
    const long = box(win, 'long');
    const was = long.getAttribute('data-foxtended-title');
    long.firstChild.nodeValue = 'A new title from DeArrow';
    await wait(100);
    const paused = !long.classList.contains(CLASS) && !long.hasAttribute('data-foxtended-title');
    await wait(2300);
    t('title changed while it scrolls: stops, then scrolls the new text',
      was === 'A long title over five lines' && paused && long.getAttribute('data-foxtended-title') === 'A new title from DeArrow',
      was + ' | ' + paused + ' | ' + long.getAttribute('data-foxtended-title'));
    t('emoji and change: no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    // YouTube is still at work at a key press: the title is looked at once the focus has rested.
    const { win, errors } = boot({ scrollLongTitles: true });
    const doc = win.document;
    const styled = [];
    const real = win.getComputedStyle;
    win.getComputedStyle = function (el) { styled.push(el.localName); return real.apply(win, arguments); };
    doc.getElementById('long').focus();
    await wait(500);
    doc.getElementById('old').focus();
    const atKeys = styled.join();
    await wait(2300);
    t('a key press reads no style; after 2 s the title\'s is read, then the box\'s around it',
      atKeys === '' && styled.join() === 'yt-formatted-string,div' && box(win, 'old').classList.contains(CLASS), `${atKeys} | ${styled.join()}`);
    const clamp = (id) => real.call(win, box(win, id)).webkitLineClamp;
    t('...YouTube\'s cut to two lines is off that box, and only there', clamp('old') === 'none' && clamp('short') === '2', `${clamp('old')} ${clamp('short')}`);

    // YouTube draws the tile's title again within the 2 s.
    doc.getElementById('long').focus();
    await wait(1000);
    const first = box(win, 'long');
    const drawn = first.cloneNode(true);
    drawn.textContent = 'The title drawn again';
    laidOut(drawn);
    first.parentNode.replaceChild(drawn, first);
    await wait(1300);
    t('a title drawn again before the 2 s are over: the new one scrolls',
      drawn.getAttribute('data-foxtended-title') === 'The title drawn again' && moves(win, 'after', 'transform') === 'translateY(-144px), transform 6s linear' &&
      !first.classList.contains(CLASS), `${drawn.outerHTML} ${first.className}`);

    // Nothing to scroll: a title YouTube does not cut, a tile without one, no tile, a tile gone from the page meanwhile.
    const touched = [];
    for (const id of ['whole', 'untitled', 'other', 'emoji']) {
      doc.getElementById(id).focus();
      if (id === 'emoji') doc.getElementById(id).remove();
      await wait(2300);
      if (doc.querySelector('.' + CLASS) || moves(win, 'after', 'transform') !== 'nothing') touched.push(id);
    }
    doc.getElementById('short').focus();
    box(win, 'short').dataset.full = '144';
    await wait(2300);
    t('a title not cut, a tile without one, no tile, a tile gone meanwhile: nothing scrolls; the next cut title does',
      touched.join() === '' && box(win, 'short').classList.contains(CLASS), `${touched.join()} ${box(win, 'short').className}`);
    t('looked at after the rest: no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    // A tile already focused when the app's code loads.
    const { win, errors } = boot({ scrollLongTitles: true }, 'long');
    await wait(2300);
    t('a tile focused before the module loaded scrolls too', box(win, 'long').classList.contains(CLASS), win.document.activeElement.id);
    t('focused before: no page errors', errors.length === 0, errors.join(' | '));
  }
});
