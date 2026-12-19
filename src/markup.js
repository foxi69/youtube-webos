/**
 * The settings screen's own markup as nodes. YouTube's page allows no string
 * into innerHTML (Trusted Types), so the few tags the screen is written in are
 * read here. Text from outside (channel names, titles) has to go through
 * escapeText() first.
 */
const SVG = 'http://www.w3.org/2000/svg';
const VOID = ['img', 'input'];
const ENTITIES = { amp: '&', lt: '<', quot: '"', nbsp: '\u00a0' };

const plain = (text) => text.replace(/&(amp|lt|quot|nbsp);/g, (m, name) => ENTITIES[name]);

export const escapeText = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** Puts `html` into `parent` in place of what was there. */
export function fillWith(parent, html) {
  const root = document.createDocumentFragment();
  let at = root;
  html.replace(/<(\/?)([a-z0-9]+)((?:\s+[a-z-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/gi, (m, close, tag, attributes, empty, text) => {
    if (text !== undefined) { at.appendChild(document.createTextNode(plain(text))); return ''; }
    if (close) { at = at.parentNode; return ''; }
    const el = tag === 'svg' || at.namespaceURI === SVG ? document.createElementNS(SVG, tag) : document.createElement(tag);
    attributes.replace(/([a-z-]+)(?:="([^"]*)")?/gi, (n, name, value) => {
      // Through the property: a style attribute can be refused by the page's policy.
      if (name === 'style') el.style.cssText = plain(value);
      else el.setAttribute(name, plain(value || ''));
      return '';
    });
    at.appendChild(el);
    if (!empty && VOID.indexOf(tag) === -1) at = el;
    return '';
  });
  while (parent.firstChild) parent.removeChild(parent.firstChild);
  parent.appendChild(root);
}
