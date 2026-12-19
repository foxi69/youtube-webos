/**
 * subtitle-look.js: subtitle text colour, outlines, background
 * and opacity, as classes on <html> read by one stylesheet.
 *
 * Usage: node bench/subtitle-look-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage, wait, UA, setting, settingRows } = require('./harness.cjs');

function boot(config, beforeEval) {
  return bootPage({
    bodyClass: 'WEB_PAGE_TYPE_BROWSE',
    userAgent: UA.webos23,
    launchParams: '{}',
    raf: 'timer',
    config: Object.assign({ enableSponsorBlock: false, enableAutoLogin: false }, config),
    beforeEval,
    consoleErrors: false,
    restoreRemove: false,
    fetch: () => Promise.reject(new Error('offline'))
  });
}

const subsClasses = (win) => [...win.document.documentElement.classList]
  .filter((c) => c.startsWith('foxtended-subs-')).sort().join(' ');
// The shadows of a text-shadow list (commas inside rgb() kept).
const shadows = (value) => value.split(/, (?=-?[0-9.]+px )/);

// A caption line as the player writes it: its look in an inline style.
function addCaption(win) {
  const doc = win.document;
  const container = doc.createElement('div');
  container.className = 'ytp-caption-window-container';
  const windowEl = doc.createElement('div');
  windowEl.className = 'caption-window';
  const line = doc.createElement('span');
  line.className = 'ytp-caption-segment';
  line.setAttribute('style', 'color: rgb(255, 255, 255); background-color: rgba(8, 8, 8, 0.75); opacity: 1; text-shadow: none;');
  line.textContent = 'A caption line';
  windowEl.appendChild(line);
  container.appendChild(windowEl);
  doc.body.appendChild(container);
  return line;
}
// What the line looks like now.
const lookOf = (win, line) => {
  const c = win.getComputedStyle(line);
  return { color: c.color, background: c.backgroundColor, opacity: c.opacity, shadow: c.textShadow };
};
const sameLook = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const { t, run } = createReporter();

run(async () => {
  // The player's own text shadow on a caption line, as the engine computes it.
  let playerShadow;
  // ---- All YouTube's: nothing added ----
  {
    const { win, errors } = boot({});
    await wait(50);
    t('defaults: no subtitle class and no stylesheet', subsClasses(win) === '' &&
      !win.document.getElementById('foxtended-subtitle-look'), subsClasses(win));
    const line = addCaption(win);
    const look = lookOf(win, line);
    playerShadow = look.shadow;
    t('...a caption line keeps the player\'s own look', look.color === 'rgb(255, 255, 255)' &&
      look.background === 'rgba(8, 8, 8, 0.75)' && look.opacity === '1', JSON.stringify(look));
    t('...with no page error', errors.length === 0, errors[0]);
  }

  // ---- The look on a caption line: set, then back to YouTube's ----
  {
    const { win, errors } = boot({
      subtitleTextColor: 'orange', subtitleOutline: 'sharp', subtitleBackground: 'black75', subtitleOpacity: 'p50'
    });
    const line = addCaption(win);
    const theirs = { color: 'rgb(255, 255, 255)', background: 'rgba(8, 8, 8, 0.75)', opacity: '1' };
    await wait(50);
    const look = lookOf(win, line);
    t('a caption line: Orange text over the player\'s white', look.color === 'rgb(255, 165, 0)', look.color);
    t('...Black 75% behind it', look.background === 'rgba(0, 0, 0, 0.75)', look.background);
    t('...dimmed to 50%', look.opacity === '0.5', look.opacity);
    // 24 shadows at 1080p; in a 720p window (foxtended-vp-720) the 2/3-size disk has 12.
    const small = win.document.documentElement.classList.contains('foxtended-vp-720');
    t('...with the sharp outline (no blur, black)', shadows(look.shadow).length === (small ? 12 : 24) &&
      shadows(look.shadow).every((x) => / 0 rgba?\(0, 0, 0[,)]/.test(x)), look.shadow);

    const back = ['subtitleTextColor', 'subtitleOutline', 'subtitleBackground'].every((key) => setting(win, key).pick('As in YouTube') === 'As in YouTube') &&
      setting(win, 'subtitleOpacity').pick('100%') === '100%';
    await wait(50);
    const after = lookOf(win, line);
    t('...back to As in YouTube in the settings: the player\'s look again', back &&
      sameLook(after, { ...theirs, shadow: playerShadow }), JSON.stringify(after));
    t('...with no page error', errors.length === 0, errors[0]);
  }

  // ---- Light Grey text, Outline (sharp), no background ----
  {
    const { win, errors } = boot({
      subtitleTextColor: 'lightGrey', subtitleOutline: 'sharp', subtitleBackground: 'none'
    });
    await wait(50);
    t('the settings put their classes on <html>',
      subsClasses(win) === 'foxtended-subs-bg-none foxtended-subs-color-lightGrey foxtended-subs-edge-sharp', subsClasses(win));
    const style = win.document.getElementById('foxtended-subtitle-look');
    t('...and the stylesheet is in the page', !!style);
    const css = style ? style.textContent : '';
    t('Light Grey is #d9d9d9', /html\.foxtended-subs-color-lightGrey \.ytp-caption-segment \{ color: #d9d9d9 !important; \}/.test(css));
    t('Orange, Red and Light Red are there, 8 colours in all',
      /foxtended-subs-color-orange \.ytp-caption-segment \{ color: #ffa500/.test(css) &&
      /foxtended-subs-color-red \.ytp-caption-segment \{ color: #ff5050/.test(css) &&
      /foxtended-subs-color-lightRed \.ytp-caption-segment \{ color: #ff6b6b/.test(css) &&
      (css.match(/foxtended-subs-color-/g) || []).length === 8);
    const sharp = (/html\.foxtended-subs-edge-sharp \.ytp-caption-segment \{ text-shadow: ([^!]+) !important; \}/.exec(css) || [])[1] || '';
    const parts = shadows(sharp.trim());
    t('Outline (sharp): a 2 px disk of whole-pixel copies (24), no blur', parts.length === 24 &&
      parts.every((p) => / 0 rgba?\(/.test(p)), String(parts.length));
    t('...pure black, round corners at partial coverage', parts.includes('2px 0px 0 rgb(0, 0, 0)') &&
      parts.includes('2px 1px 0 rgba(0, 0, 0, 0.76)') && parts.includes('2px 2px 0 rgba(0, 0, 0, 0.17)'));
    t('None: no box behind the lines nor the caption window',
      /html\.foxtended-subs-bg-none \.ytp-caption-segment \{ background-color: transparent !important; \}/.test(css) &&
      /html\.foxtended-subs-bg-none \.ytp-caption-window-container \.caption-window \{ background-color: transparent !important; \}/.test(css));
    t('...with no page error', errors.length === 0, errors[0]);
  }

  // ---- Outline (soft): a blurred ring in #222222 ----
  {
    const { win } = boot({ subtitleOutline: 'soft' });
    await wait(50);
    const css = (win.document.getElementById('foxtended-subtitle-look') || {}).textContent || '';
    const soft = (/html\.foxtended-subs-edge-soft \.ytp-caption-segment \{ text-shadow: ([^!]+) !important; \}/.exec(css) || [])[1] || '';
    const parts = shadows(soft.trim());
    t('Outline (soft): 8 shadows of 2.25 px, blurred 2.25 px, in #222222', parts.length === 8 &&
      parts.includes('2.25px 2.25px 2.25px rgb(34, 34, 34)'), soft.slice(0, 80));
  }

  // ---- Changed in the settings ----
  {
    const { win, errors } = boot({});
    const rows = settingRows(win).filter((r) => r.topic === 'Subtitles');
    t('Subtitles has the colour, the outline, the background and the opacity',
      ['subtitleTextColor', 'subtitleOutline', 'subtitleBackground', 'subtitleOpacity'].every((key) => rows.some((r) => r.key === key)), rows.map((r) => r.key).join());
    const outline = setting(win, 'subtitleOutline');
    for (const [text, kind] of [['Soft', 'soft'], ['Sharp', 'sharp'], ['Bold', 'bold']]) {
      t('Outline on to ' + text, outline.step() === text && subsClasses(win) === 'foxtended-subs-edge-' + kind, outline.value + ' ' + subsClasses(win));
    }
    t('Outline wraps from Bold to As in YouTube', outline.step() === 'As in YouTube' && subsClasses(win) === '', outline.value + ' ' + subsClasses(win));
    const opacity = setting(win, 'subtitleOpacity');
    const css = () => (win.document.getElementById('foxtended-subtitle-look') || {}).textContent || '';
    t('Opacity starts at 100%', opacity.value === '100%', opacity.value);
    t('...90%: the lines are dimmed', opacity.pick('90%') === '90%' && subsClasses(win) === 'foxtended-subs-opacity-p90' &&
      /html\.foxtended-subs-opacity-p90 \.ytp-caption-segment \{ opacity: 0\.9 !important; \}/.test(css()), subsClasses(win));
    for (let i = 0; i < 17; i++) opacity.step();
    t('...down to 5%, the last level', opacity.value === '5%' && subsClasses(win) === 'foxtended-subs-opacity-p5' &&
      /html\.foxtended-subs-opacity-p5 \.ytp-caption-segment \{ opacity: 0\.05 !important; \}/.test(css()), subsClasses(win));
    t('...and wraps to 100%, with no opacity class', opacity.step() === '100%' && subsClasses(win) === '', opacity.value + ' ' + subsClasses(win));
    t('...with no page error', errors.length === 0, errors[0]);
  }

  // ---- The sharp outline rescales when the viewport height changes ----
  {
    const { win } = boot({ subtitleOutline: 'sharp' });
    const line = addCaption(win);
    const resizeTo = (height) => {
      Object.defineProperty(win, 'innerHeight', { configurable: true, value: height });
      win.dispatchEvent(new win.Event('resize'));
      return shadows(lookOf(win, line).shadow).length;
    };
    const fullSize = resizeTo(1080);
    const smallSize = resizeTo(720);
    t('sharp follows viewport changes in both directions', fullSize === 24 && smallSize === 12 &&
      resizeTo(1080) === 24, String(fullSize) + ' -> ' + smallSize);
  }

  // ---- Bold uses a 2 px floor where CSS max() is available ----
  const expectedShadows = (negative, positive) => {
    const offsets = [negative, '0', positive];
    return offsets.flatMap(x => offsets.filter(y => x !== '0' || y !== '0')
      .map(y => `${x} ${y} 0 rgba(0, 0, 0, 0.92)`)).sort().join('|');
  };
  const cssShadows = (css, selector) => css.split('\n')
    .find(rule => rule.startsWith(`${selector} { text-shadow: `))?.split('text-shadow: ')[1].split(' !important')[0];
  const sortedShadows = value => value?.split(/, (?![^()]*\))/).sort().join('|');
  const boldSelector = 'html.foxtended-subs-edge-bold .ytp-caption-segment';
  const mathShadow = 'max(2px, 0.0625em) calc(-1 * max(2px, 0.0625em)) 0 #000';
  {
    const { win, errors } = boot({ subtitleOutline: 'bold' }, (window) => {
      window.CSS = { supports: (property, value) => property === 'text-shadow' && value === mathShadow };
    });
    const css = win.document.getElementById('foxtended-subtitle-look').textContent;
    const actual = sortedShadows(cssShadows(css, boldSelector));
    t('bold with CSS max(): all eight black 92% shadows use max(2 px, font size / 16), without blur',
      actual === expectedShadows('calc(-1 * max(2px, 0.0625em))', 'max(2px, 0.0625em)'), actual);
    t('...no page error with CSS max()', errors.length === 0, errors[0]);
  }
  {
    const { win, errors } = boot({ subtitleOutline: 'bold' }, (window) => {
      // Older engines accept a plain text-shadow, but reject max() in it.
      window.CSS = { supports: (property, value) => property === 'text-shadow' && value === '2px 2px 0 #000' };
    });
    const css = win.document.getElementById('foxtended-subtitle-look').textContent;
    const proportional = sortedShadows(cssShadows(css, boldSelector));
    t('bold without CSS max(): all eight black 92% shadows use font-relative offsets',
      proportional === expectedShadows('-0.0625em', '0.0625em'), proportional);
    const line = addCaption(win);
    line.style.fontSize = '24px';
    await wait(50);
    t('...overrides the player\'s inline shadow for text below 32 px',
      sortedShadows(lookOf(win, line).shadow) === proportional, lookOf(win, line).shadow);
    line.style.fontSize = '44px';
    await wait(50);
    t('...still uses font-relative offsets after the subtitle size changes',
      sortedShadows(lookOf(win, line).shadow) === proportional, lookOf(win, line).shadow);
    t('...no page error without CSS max()', errors.length === 0, errors[0]);
  }

  // ---- A stored value that is not a mode name: ignored, the start goes on ----
  {
    // An edited or foreign record; as a property key it would throw at module load.
    const { win, errors } = boot({
      subtitleTextColor: { toString: null },
      subtitleBackground: { toString: null },
      subtitleOpacity: { toString: null },
      videoZoom: 'fill'
    });
    await wait(50);
    t('non-string subtitle values: no subtitle class', subsClasses(win) === '', subsClasses(win));
    t('...a module imported later still runs (Video Zoom Fill)',
      win.document.documentElement.classList.contains('foxtended-video-fill'), win.document.documentElement.className);
    t('...with no page error', errors.length === 0, errors[0]);
  }
});
