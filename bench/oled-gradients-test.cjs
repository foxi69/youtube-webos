/**
 * The black gradients and fills in OLED-Care's stylesheet, in the page once the mode is on.
 *
 * Usage: node bench/oled-gradients-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage, wait, UA, setting } = require('./harness.cjs');

function boot(config) {
  return bootPage({
    bodyClass: 'WEB_PAGE_TYPE_BROWSE',
    userAgent: UA.webos23,
    launchParams: '{}',
    raf: 'timer',
    config: Object.assign({ enableSponsorBlock: false, enableAutoLogin: false }, config),
    consoleErrors: false,
    fetch: () => Promise.reject(new Error('offline'))
  });
}

const { t, run } = createReporter();

run(async () => {
  const { win, errors } = boot({});
  await wait(50);
  const { document } = win;
  const header = '/* OLED-Care gradients and fills from YouTube TV */';
  const sheets = () => [...document.querySelectorAll('style')];
  const oledSheets = () => sheets().filter((el) => /oled-theme-active (?:#container|\.Vdm04)/.test(el.textContent));
  // Off, as it is by default, its rules are not in the page.
  const shared = sheets().find((el) => el.textContent.includes('html.foxtended-remove-borders '));
  t('with OLED-Care off none of its rules are in the page', !!shared && oledSheets().length === 0, oledSheets().length);

  const thumbnail = document.createElement('ytlr-thumbnail-details');
  const placeholder = document.createElement('ytlr-thumbnail-details');
  thumbnail.style.backgroundImage = 'url(thumb.jpg)';
  for (const tile of [thumbnail, placeholder]) {
    tile.style.backgroundColor = '#212121';
    document.body.appendChild(tile);
  }
  const colorOf = (tile) => win.getComputedStyle(tile).backgroundColor;
  const grey = 'rgb(33, 33, 33)';
  t('browse thumbnail stays grey with OLED-Care off', colorOf(thumbnail) === grey, colorOf(thumbnail));

  // YouTube's page of an album song: the page itself, the square in the cover's colour, and the block with the cover and the title.
  const song = document.body.appendChild(document.createElement('ytlr-audio-player-overlay'));
  const square = song.appendChild(document.createElement('div'));
  const cover = song.appendChild(document.createElement('div')).appendChild(document.createElement('ytlr-thumbnail-details'));
  song.style.backgroundImage = 'linear-gradient(rgb(33, 33, 33), rgb(15, 15, 15))';
  square.style.backgroundImage = 'linear-gradient(rgb(75, 47, 41), rgb(46, 29, 25))';
  square.style.backgroundColor = 'rgb(46, 29, 25)';
  cover.style.backgroundImage = 'url(cover.jpg)';
  const songLook = () => [song, square].map((el) => `${/gradient/.test(win.getComputedStyle(el).backgroundImage) ? 'gradient' : 'plain'} ${colorOf(el).replace('rgba(0, 0, 0, 0)', 'transparent')}`)
    .concat(win.getComputedStyle(cover).boxShadow || 'none').join(' / ');
  const songAsYouTube = songLook();
  t('the page of an album song keeps the colour of its cover with OLED-Care off', /^gradient \S* \/ gradient rgb\(46, 29, 25\) \/ none$/.test(songAsYouTube), songAsYouTube);

  const oled = setting(win, 'enableOledCareMode').set(true);
  t('only the thumbnail with an image URL becomes black when enabled',
    colorOf(thumbnail) === 'rgb(0, 0, 0)' && colorOf(placeholder) === grey, colorOf(thumbnail));
  t('...the page of an album song is black, its cover dimmed', songLook() ===
    'plain rgb(0, 0, 0) / plain transparent / inset 0 0 0 12rem rgba(0, 0, 0, .4)' && /cover\.jpg/.test(win.getComputedStyle(cover).backgroundImage), songLook());
  // The picture of a Short lies over its video. YouTube's memory saving (app-quality-root) takes it out while the video plays.
  const page = document.body.appendChild(document.createElement('div'));
  const short = page.appendChild(document.createElement('ytlr-shorts-page')).appendChild(document.createElement('ytlr-thumbnail-details'));
  short.style.backgroundImage = 'url(short.jpg)';
  const shown = colorOf(short);
  page.className = 'app-quality-root';
  t('...and no fill is left over the video of a Short once its picture is taken out', shown === 'rgb(0, 0, 0)' &&
    /^(?:transparent|rgba\(0, 0, 0, 0\))$/.test(colorOf(short)), `${shown} then ${colorOf(short)}`);
  const style = oledSheets()[0];
  const css = style ? style.textContent.split(header)[1] : '';
  t('...its rules have come, right before the shared ones, which overrule equal ones', oledSheets().length === 1 &&
    style.textContent.includes('html.oled-theme-active #container') && style.nextElementSibling === shared,
  `${oledSheets().length} ${sheets().indexOf(style)} ${sheets().indexOf(shared)}`);
  // Every selector of every rule, one per line or several before a "{".
  const rules = css.split('}').map((r) => r.trim()).filter(Boolean).map((r) => {
    const open = r.indexOf('{');
    return { selectors: r.slice(0, open).split(',').map((sel) => sel.trim()), body: r.slice(open + 1).trim() };
  });
  const ungated = rules.flatMap((r) => r.selectors).filter((sel) => !/^html\.oled-theme-active \S/.test(sel));
  t('...every selector of every rule only under OLED-Care Mode', rules.length > 0 && ungated.length === 0, ungated[0]);
  const notBackground = rules.find((r) => !/^background-(?:image|color): [^;]+ !important;$/.test(r.body));
  t('...each rule one background declaration, nothing else', !notBackground,
    notBackground && notBackground.selectors[0] + ' { ' + notBackground.body.slice(0, 120));
  t('...for the channel backdrop (.Vdm04 :before)', /html\.oled-theme-active \.Vdm04\.\w+:before/.test(css));
  t('...with no grey left in them', !/15,\s*15,\s*15|#0f0f0f/i.test(css));
  const fade = rules.filter((r) => r.selectors.includes('html.oled-theme-active .md0WFc:before')).map((r) => r.body);
  // Chromium 38, the oldest engine the app runs on, takes the standard form, so one before it is never used.
  t('...each gradient once, in the standard form', fade.length === 1 &&
    fade[0] === 'background-image: linear-gradient(to right,transparent,#000) !important;' && !/-webkit-/.test(css), fade.join('\n'));
  t('...the scrolled backdrop, posts and thumbnails with a picture filled black',
    /html\.oled-theme-active \.Vdm04\.fB5tAb:before,/.test(css) && /html\.oled-theme-active \.IF1t9e,/.test(css) &&
    /html\.oled-theme-active ytlr-thumbnail-details\[style\*="url\("\]:not\(\.foxtended-pfix-cleared\) \{ background-color: #000 !important; \}/.test(css));
  t('...the loading skeleton left grey', !/gQqvS/.test(css));

  oled.set(false);
  t('browse thumbnail returns to grey when OLED-Care is turned off', colorOf(thumbnail) === grey, colorOf(thumbnail));
  t('...and the page of an album song to the colour of its cover', songLook() === songAsYouTube, songLook());
  oled.set(true);
  t('...black once more when it is turned on again, by the same rules',
    colorOf(thumbnail) === 'rgb(0, 0, 0)' && oledSheets().length === 1 && oledSheets()[0] === style, oledSheets().length);
  t('...with no page error', errors.length === 0, errors[0]);

  const atStart = boot({ enableOledCareMode: true });
  await wait(50);
  const second = [...atStart.win.document.querySelectorAll('style')].filter((el) => el.textContent.includes(header));
  t('on from the start, the rules are there from the start', second.length === 1 &&
    atStart.win.document.documentElement.classList.contains('oled-theme-active') && atStart.errors.length === 0,
  second.length + ' ' + (atStart.errors[0] || ''));
});
