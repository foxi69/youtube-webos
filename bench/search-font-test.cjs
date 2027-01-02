/**
 * The app leaves the font of the search page's titles to YouTube. Titles over
 * more than one line get tighter lines in the black boxes of YouTube's memory
 * saving, always, with no switch in the settings.
 *
 * Usage: node bench/search-font-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, bootPage, UA, settingRows } = require('./harness.cjs');

const { t, done } = createReporter();

// `modern`: Chrome 87 instead of Chrome 38; the user agent is webOS 23 on both.
// YouTube TV's own font for the search titles.
const YT_FONT = 'Roboto, Arial, sans-serif';

function boot(cfg, page) {
  const { win, errors } = bootPage({
    head: '<style>.prqC5c{font-family:' + YT_FONT + '}</style>',
    bodyClass: page,
    inner: '<ytlr-tile-renderer><span class="prqC5c">A video title</span></ytlr-tile-renderer>',
    userAgent: UA.webos23,
    consoleErrors: false,
    config: Object.assign({
      enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableAutoLogin: false
    }, cfg),
    setup(w) {
      // Frames never run.
      w.requestAnimationFrame = () => 0;
      w.cancelAnimationFrame = () => { };
    },
    fetch: () => Promise.reject(new Error('offline'))
  });
  return { win, errors };
}

const fontOf = (win) => win.getComputedStyle(win.document.querySelector('.prqC5c')).fontFamily || '';

{
  const { win, errors } = boot({}, 'WEB_PAGE_TYPE_SEARCH');
  t('search page: the titles keep YouTube\'s font', fontOf(win) === YT_FONT, fontOf(win));
  const rows = settingRows(win);
  t('precondition: the settings are read', rows.some((r) => r.key === 'removeBlackBorders'), rows.length + ' rows');
  t('no switch for the search font or the multiline titles in them', !rows.some((r) => /font|multiline/i.test(r.name)));
  t('no page errors', errors.length === 0, errors.join(' | '));
}
{
  // A stored value from the build that had a switch for it changes nothing.
  const { win, errors } = boot({ fixSearchFont: true }, 'WEB_PAGE_TYPE_SEARCH');
  t('an old stored "on": YouTube\'s font all the same', fontOf(win) === YT_FONT, fontOf(win));
  t('no page errors', errors.length === 0, errors.join(' | '));
}
{
  // Multiline titles in the black boxes of YouTube's memory saving, which stay
  // with Remove Black Text Boxes off: tighter lines, also with an old stored
  // Fix Multiline Titles "off".
  const { win, errors } = boot({ removeLowMemoryStyle: false, fixMultilineTitles: false },
    'WEB_PAGE_TYPE_WATCH app-quality-root');
  const box = win.document.createElement('div');
  box.className = 'SK1srf';
  box.innerHTML = '<div class="WVWtef">A title over</div><div class="niS3yd">two lines</div>';
  win.document.body.appendChild(box);
  // 0.37vh, which jsdom gives in pixels.
  const want = (0.37 * win.innerHeight) / 100;
  const pads = [...box.children].flatMap((el) => {
    const cs = win.getComputedStyle(el);
    return [cs.paddingTop, cs.paddingBottom];
  });
  t('multiline titles: tighter lines in the boxes, an old "off" all the same',
    pads.length === 4 && pads.every((p) => Math.abs(parseFloat(p) - want) < 0.01), pads.join(' | '));
  t('multiline titles: no page errors', errors.length === 0, errors.join(' | '));
}

done();
