/**
 * The YouTube wordmark in the header.
 *
 * YouTube has two, Premium's and the default one. They differ in width, and the
 * header places the element with a `left` worked out from it, so the image and both
 * values are set together.
 *
 * Each style is a static rule under a class on <html> (Hidden's is in
 * initGlobalStyles() in ui.js): with !important it wins over the inline style
 * YouTube writes each time it draws the header again.
 */
import { configRead, configAddChangeListener } from './config.js';

const HIDDEN_CLASS = 'foxtended-hide-logo';
const STYLE_ID = 'foxtended-logo-style';

const LOGO_VARIANTS = {
  default: {
    url: 'https://www.gstatic.com/youtube/img/branding/livingroom/youtube/wordmark/fullcolor_white_57_2x_v2.png',
    left: '66.375rem',
    width: '10.125rem'
  },
  premium: {
    url: 'https://www.gstatic.com/youtube/img/branding/livingroom/premium/wordmark_truncated/fullcolor_white_57_2x_v2.png',
    left: '65.75rem',
    width: '10.75rem'
  }
};

const variantClass = (name) => `foxtended-logo-${name}`;

function logoCss() {
  return Object.keys(LOGO_VARIANTS).map((name) => {
    const v = LOGO_VARIANTS[name];
    const scope = `html.${variantClass(name)} ytlr-logo-entity`;
    return `${scope} { left: ${v.left} !important; width: ${v.width} !important; }\n` +
      `${scope} ytlr-thumbnail-details { background-image: url("${v.url}") !important; }`;
  }).join('\n');
}

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = logoCss();
  (document.head || document.documentElement).appendChild(style);
}

/** Apply the configured style: one class on <html>, read by the stylesheet. */
export function applyLogoStyle() {
  const style = configRead('logoStyle');
  const root = document.documentElement.classList;
  root.toggle(HIDDEN_CLASS, style === 'hidden');
  // Own keys only: an inherited name (toString) is not a wordmark.
  const known = Object.prototype.hasOwnProperty.call(LOGO_VARIANTS, style);
  const variant = style === 'hidden' ? null : (known ? style : 'default');
  for (const name of Object.keys(LOGO_VARIANTS)) root.toggle(variantClass(name), name === variant);
}

export function initLogoStyle() {
  injectStyles();
  applyLogoStyle();
  configAddChangeListener('logoStyle', () => applyLogoStyle());
}
