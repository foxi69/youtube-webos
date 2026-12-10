/**
 * Scroll Long Titles (scroll-titles.js): 2 s after a tile is focused, its
 * title, when YouTube has cut it to two lines, scrolls up in its box. Checks
 * the switch in the panel, off by default; the lockup tiles (clamp on the
 * title) and the older tiles (clamp on its parent); a title that is not cut;
 * that the box gets back what it had when the focus moves or the switch goes
 * off.
 *
 * Usage: node bench/scroll-titles-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, bootPage, trustedKey, wait } = require('./harness.cjs');

const { t, run } = createReporter();
const CLASS = 'ytaf-title-scroll';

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
  '<button id="other">Not a tile</button>';

function boot(cfg) {
  const { win, errors } = bootPage({
    head: '<style>.clamp{-webkit-line-clamp:2}</style>',
    inner: TILES,
    consoleErrors: false,
    config: Object.assign({
      enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableAutoLogin: false
    }, cfg),
    setup(w) {
      w.requestAnimationFrame = () => 0;
      w.cancelAnimationFrame = () => {};
    },
    fetch: () => Promise.reject(new Error('offline'))
  });
  for (const el of win.document.querySelectorAll('[data-full]')) {
    Object.defineProperty(el, 'clientHeight', { get: () => 96 });
    Object.defineProperty(el, 'scrollHeight', { get: () => (el.classList.contains(CLASS) ? +el.dataset.full : 96) });
  }
  return { win, errors };
}

const box = (win, id) => win.document.querySelector('#' + id + ' [data-full]');
const animCss = (win) => [...win.document.querySelectorAll('style')].map((s) => s.textContent).join('');

run(async () => {
  {
    const { win, errors } = boot({});
    trustedKey(win, 404);
    for (const tab of win.document.querySelectorAll('.ytaf-tab-btn')) tab.click();
    const label = [...win.document.querySelectorAll('label')].find((l) => /Scroll Long Titles/.test(l.textContent));
    const input = label && label.querySelector('input[type=checkbox]');
    t('panel: a Scroll Long Titles switch, off by default', !!input && !input.checked);
    trustedKey(win, 404);
    win.document.getElementById('long').focus();
    await wait(2300);
    t('off: the focused tile\'s title stays as it is', !box(win, 'long').classList.contains(CLASS) && !box(win, 'long').style.height);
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
    t('on: by the 144px it overflows, 2 s a 48px line', /margin-top:-144px;transition:margin-top 6s linear/.test(animCss(win)), animCss(win).slice(-120));
    t('on: the channel line is not touched', !win.document.querySelector('.channel').className.includes(CLASS));

    win.document.getElementById('short').focus();
    t('focus moves: the box gets back what it had', !long.classList.contains(CLASS) && !long.style.height && !/margin-top:-/.test(animCss(win)));
    await wait(2300);
    const short = box(win, 'short');
    t('a title that is not cut does not move', !short.classList.contains(CLASS) && !short.style.height);

    win.document.getElementById('old').focus();
    await wait(2300);
    const old = box(win, 'old');
    t('older tile: the clamp box around the title scrolls, by 48px in 2 s',
      old.classList.contains(CLASS) && /margin-top:-48px;transition:margin-top 2s linear/.test(animCss(win)), old.className);

    win.document.getElementById('other').focus();
    t('focus off the tiles: back as it was', !old.classList.contains(CLASS) && !old.style.height);
    t('on: no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    const { win, errors } = boot({ scrollLongTitles: true });
    win.document.getElementById('long').focus();
    await wait(2300);
    const long = box(win, 'long');
    const before = long.classList.contains(CLASS);
    trustedKey(win, 404);
    for (const tab of win.document.querySelectorAll('.ytaf-tab-btn')) tab.click();
    const label = [...win.document.querySelectorAll('label')].find((l) => /Scroll Long Titles/.test(l.textContent));
    label.querySelector('input[type=checkbox]').click();
    t('switched off while it scrolls: the box gets back what it had', before && !long.classList.contains(CLASS) && !long.style.height);
    t('switch: no page errors', errors.length === 0, errors.join(' | '));
  }
});
