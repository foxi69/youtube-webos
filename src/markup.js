/**
 * Turns the settings screen's markup into nodes, as YouTube's page allows no
 * string in innerHTML (Trusted Types). Every attribute needs a value in double
 * quotes with no '>' in it, and text from outside (channel names, titles) has
 * to go through escapeText() first.
 */
const SVG = 'http://www.w3.org/2000/svg';
const VOID = ['img', 'input'];
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0' };

const plain = (text) => text.replace(/&(amp|lt|gt|quot|nbsp);/g, (m, name) => ENTITIES[name]);

export const escapeText = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The markup as a list: words are a string, an element is [name, attributes as written, the list of what is in it]. */
function read(html) {
  const open = [[]];
  // Cut at the '<': each piece is a tag and the words after it.
  const pieces = html.split('<');
  if (pieces[0]) open[0].push(pieces[0]);
  for (let i = 1; i < pieces.length; i++) {
    const piece = pieces[i];
    const end = piece.indexOf('>');
    if (piece.charAt(0) === '/') open.pop();
    else {
      const closed = piece.charAt(end - 1) === '/';
      const tag = piece.slice(0, closed ? end - 1 : end);
      const space = tag.indexOf(' ');
      const item = space === -1 ? [tag, '', []] : [tag.slice(0, space), tag.slice(space), []];
      open[open.length - 1].push(item);
      if (!closed && VOID.indexOf(item[0]) === -1) open.push(item[2]);
    }
    if (end + 1 < piece.length) open[open.length - 1].push(piece.slice(end + 1));
  }
  return open[0];
}

function make(item, svg) {
  if (typeof item === 'string') return document.createTextNode(plain(item));
  const drawn = svg || item[0] === 'svg';
  const el = drawn ? document.createElementNS(SVG, item[0]) : document.createElement(item[0]);
  const attributes = item[1].split('"'); // ' name=', its value, ' name=', its value...
  for (let i = 1; i < attributes.length; i += 2) {
    const name = attributes[i - 1].slice(1, -1);
    // Through the property: a style attribute can be refused by the page's policy.
    if (name === 'style') el.style.cssText = plain(attributes[i]);
    else el.setAttribute(name, plain(attributes[i]));
  }
  for (let i = 0; i < item[2].length; i++) el.appendChild(make(item[2][i], drawn));
  return el;
}

const CLASS = / class="([^"]*)"/;
const butClass = (item) => item[1].replace(CLASS, '');

// A text box is always made anew: what was typed in it goes with the drawing.
const stays = (item, was) => typeof item !== 'string' && typeof was !== 'string' && item[0] === was[0] && item[0] !== 'input' &&
  (item[1] === was[1] || butClass(item) === butClass(was));

/**
 * Makes `parent`, which holds `old`, hold `list`. An element that differs only in its class stays, and its
 * content is looked at. Any other difference makes it anew, as a changed style could run a transition of the
 * stylesheet.
 */
function renew(parent, old, list) {
  const nodes = parent.childNodes;
  const svg = parent.namespaceURI === SVG;
  // More of them or fewer, or not as they were left (an emoji made a picture on an old TV).
  if (!old || old.length !== list.length || nodes.length !== old.length) {
    const root = document.createDocumentFragment();
    for (let i = 0; i < list.length; i++) root.appendChild(make(list[i], svg));
    while (parent.firstChild) parent.removeChild(parent.firstChild);
    parent.appendChild(root);
    return;
  }
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const was = old[i];
    if (item === was) continue; // the same words
    if (!stays(item, was)) parent.replaceChild(make(item, svg), nodes[i]);
    else {
      if (item[1] !== was[1]) nodes[i].setAttribute('class', (CLASS.exec(item[1]) || ['', ''])[1]);
      renew(nodes[i], was[2], item[2]);
    }
  }
}

/**
 * Puts `html` into `parent`. Returns it as read: given back as `old` the next time, only what differs is made
 * anew.
 */
export function fillWith(parent, html, old) {
  const list = read(html);
  renew(parent, old, list);
  return list;
}
