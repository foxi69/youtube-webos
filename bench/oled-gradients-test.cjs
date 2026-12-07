/**
 * The black gradients and fills in the shared OLED-Care stylesheet.
 *
 * Usage: node bench/oled-gradients-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage, trustedKey, until, wait, UA } = require('./harness.cjs');

function boot(config) {
  return bootPage({
    bodyClass: 'WEB_PAGE_TYPE_BROWSE',
    userAgent: UA.webos23,
    launchParams: '{}',
    raf: 'timer',
    config: Object.assign({ enableSponsorBlock: false, enableAutoLogin: false }, config),
    consoleErrors: false,
    restoreRemove: false,
    fetch: () => Promise.reject(new Error('offline'))
  });
}

const { t, run } = createReporter();

run(async () => {
  const { win, errors } = boot({});
  await wait(50);
  const { document } = win;
  const header = '/* OLED-Care gradients and fills from YouTube TV */';
  const style = [...document.querySelectorAll('style')]
    .find((el) => el.textContent.includes(header));
  const css = style ? style.textContent.split(header)[1].split('/*')[0] : '';
  t('the black fades are in the shared OLED-Care stylesheet', !!style &&
    style.textContent.includes('html.oled-theme-active #container'));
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
  const expectedFade = [
    'background-image: -webkit-gradient(linear,left top,right top,from(transparent),to(#000)) !important;',
    'background-image: -webkit-linear-gradient(left,transparent,#000) !important;',
    'background-image: linear-gradient(to right,transparent,#000) !important;'
  ];
  t('...old WebKit, prefixed and standard gradients stay in fallback order',
    fade.length === expectedFade.length && fade.every((body, i) => body === expectedFade[i]), fade.join('\n'));
  t('...the scrolled backdrop, posts and thumbnails with a picture filled black',
    /html\.oled-theme-active \.Vdm04\.fB5tAb:before,/.test(css) && /html\.oled-theme-active \.IF1t9e,/.test(css) &&
    /html\.oled-theme-active ytlr-thumbnail-details\[style\*="url\("\]:not\(\.ytaf-pfix-cleared\) \{ background-color: #000 !important; \}/.test(css));
  t('...the loading skeleton left grey', !/gQqvS/.test(css));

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

  trustedKey(win, 404);
  await until(() => document.querySelector('.ytaf-ui-container'));
  const interfaceTab = [...document.querySelectorAll('.ytaf-tab-btn')].find((tab) => tab.textContent === 'Interface');
  interfaceTab?.click();
  const oledLabel = [...document.querySelectorAll('#ytaf-page-interface label')]
    .find((label) => label.textContent.trim() === 'OLED-Care Mode (True Black UI)');
  const oledCheckbox = oledLabel?.querySelector('input');
  t('the OLED-Care checkbox can enable the theme', !!oledCheckbox);
  oledCheckbox?.click();
  t('only the thumbnail with an image URL becomes black when enabled',
    colorOf(thumbnail) === 'rgb(0, 0, 0)' && colorOf(placeholder) === grey, colorOf(thumbnail));
  oledCheckbox?.click();
  t('browse thumbnail returns to grey when OLED-Care is turned off', colorOf(thumbnail) === grey, colorOf(thumbnail));
  t('...with no page error', errors.length === 0, errors[0]);
});
