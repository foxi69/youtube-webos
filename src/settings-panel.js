/**
 * The settings screen: the topics on the left, then the rows of the chosen one,
 * and a small drawing where it helps. What it shows is in settings-data.js, the
 * look in settings.css, the drawings in settings-pictures.js.
 *
 * It is drawn at 1920 x 1080 and scaled to the TV's. A key press writes only
 * what differs, and the list moves by a transform, not by scrolling: YouTube
 * sets every element that scrolls back to its top.
 */
import {
  configAddListenerForEvery, configGetDefault, configGetDesc, configGetProfileStatus, configRead, configResetAll,
  configResetCounters, configWrite, hiddenOnSubscriptions, subscriptionsKinds
} from './config.js';
import { COLOURS, choicesOf, colourKeyOf, kindOf, makeTopics, needOf, refusalOf } from './settings-data.js';
import { escapeText as esc, fillWith } from './markup.js';
import { picture } from './settings-pictures.js';
import { afterKey, keyboardMarkup } from './settings-keyboard.js';
import { aboutRows } from './about.js';
import { askOnNextPage } from './auto-login.js';
import { clearPlayerData } from './clear-player-data.js';
import { forgetVideos } from './continue-video.js';
import { restartApp } from './launch.js';
import { blockChannel } from './long-press-menu.js';
import { showNotification } from './notifications.js';
import { formatTimeSaved } from './sponsorblock-extras.js';
import { markedParts, onMarkedParts } from './sponsorblock-parts.js';
import { SIDEBAR_ENTRIES_EVENT, entryName, getSidebarEntries, hiddenIds, startPage } from './sidebar.js';
import { REMOTE_KEYS, SELECTORS, isWatchPage, isPointerOk } from './utils.js';
import { fonts, sheet as css } from './settings-files.cjs';

// ---- colours ----------------------------------------------------------------

const DARK = { '--ink': '#fbf5ef', '--foxink': '#1d1109', '--fox': '#ff7a1a' };
const SKINS = {
  fox: { '--win': '#17110c', '--side': '#120d09', '--row': '#231a12', '--line': '#4a3528', '--soft': '#d0b29a', '--foc': '#4a2810', '--raise': '#2a1d14', '--off': '#6b4a33', '--glow': 'rgba(255,122,26,.2)', '--t': '30,18,9', '--lit': 'rgba(196,84,10,.72)' },
  blue: { '--win': '#001a2e', '--side': '#001424', '--row': '#06273f', '--line': '#14435f', '--soft': '#a3bccb', '--foc': '#00405c', '--raise': '#1d2e40', '--off': '#3b5a6e', '--glow': 'rgba(0,212,255,.14)', '--fox': '#00d4ff', '--foxink': '#04141f', '--t': '0,28,50', '--lit': 'rgba(0,116,158,.72)' },
  red: { '--win': '#1d1314', '--side': '#170f10', '--row': '#291b1c', '--line': '#48302f', '--soft': '#c3aaa8', '--foc': '#472020', '--raise': '#352324', '--off': '#5e4644', '--glow': 'rgba(255,60,50,.14)', '--fox': '#ff6259', '--foxink': '#1d0605', '--t': '40,13,13', '--lit': 'rgba(184,40,34,.72)' },
  oled: { '--win': '#000', '--side': '#000', '--row': '#0c0c0c', '--line': '#2c2c2c', '--soft': '#a8a8a8', '--foc': '#2c1d10', '--raise': '#1b1b1b', '--off': '#505050', '--glow': 'transparent', '--t': '0,0,0', '--lit': '#2c1d10' }
};
// On black only the accent follows the chosen colour.
const OLED_ACCENT = {
  fox: {},
  blue: { '--fox': '#00d4ff', '--foxink': '#04141f', '--foc': '#08242f', '--lit': '#08242f' },
  red: { '--fox': '#ff6259', '--foxink': '#1d0605', '--foc': '#2e1514', '--lit': '#2e1514' }
};
const GLASS = { '--off': 'rgba(255,255,255,.24)', '--row': 'rgba(255,255,255,.07)', '--line': 'rgba(255,255,255,.14)', '--win': 'rgba(0,0,0,.16)', '--side': 'transparent' };
const GLASS_SOFT = { fox: '#ecd9ca', blue: '#cfe4f1', red: '#f0d3d0' };
const SKIN_OF = { fox: 'fox', 'blue-force-field': 'blue', 'classic-red': 'red' };

// The font of the screen: through the FontFace API, as a page's policy can refuse a data: address in @font-face.
function loadFonts() {
  if (typeof FontFace !== 'function' || !document.fonts || !document.fonts.add) return;
  fonts().forEach(([url, weight]) => {
    try {
      const raw = atob(url.slice(url.indexOf(',') + 1));
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const face = new FontFace('foxtended-barlow', bytes.buffer, { weight });
      document.fonts.add(face);
      face.load().catch(() => { /* the TV's own font stays */ });
    } catch { /* the TV's own font stays */ }
  });
}

// ---- markup -----------------------------------------------------------------

const icon = (box, width, path) => `<svg viewBox="${box}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
const TICK = icon('0 0 26 26', 4, 'm4 14 6 6L22 6');
const CHEVRON = icon('0 0 16 26', 3.4, 'm3 3 10 10L3 23');
const CROSS = icon('0 0 24 24', 3.2, 'M4 4l16 16M20 4L4 20');
const toggle = (on) => `<span class="sw${on ? ' on' : ''}"><i></i></span>`;
const dot = (colour) => `<i class="dot" style="background:${esc(colour)}"></i>`;

const FRAME = '<div class="win"><div class="mist" data-ref="mist"></div>' +
  `<div class="head"><span class="wordmark" data-ref="logo"></span>YouTube Foxtended<span class="r">Settings</span><button tabindex="-1" class="x" data-do="close" aria-label="Close">${CROSS}</button></div>` +
  '<div class="cats" data-ref="cats"></div><div class="main" data-ref="main"><h1 data-ref="title"></h1>' +
  '<div class="list" data-ref="list"><div class="rail" data-ref="rail"></div><div class="fade" data-ref="up"></div><div class="fade lo" data-ref="down"></div></div>' +
  '<div class="track" data-ref="track"><i data-ref="thumb"></i></div><div class="side"><div data-ref="pic"></div><div data-ref="words"></div></div><div class="board" data-ref="board"></div></div>' +
  '<div class="keys" data-ref="keys"></div></div>';

const PLACEHOLDER = { blockedKeywords: 'A word or phrase', hiddenRows: 'Name of a row' };
// What the lists are counted in; the others are of channels.
const COUNTED = { blockedKeywords: 'word', hiddenRows: 'row' };
const NOTHING = {
  hiddenSidebarEntries: 'None yet: they show here once YouTube has loaded its left menu.',
  '@segments': 'None. They show here while a video with marked parts is open.'
};
const PROFILE = {
  account: 'This account\'s own settings are in use.',
  guest: 'Guest: starts from the defaults each time, changes are not kept.'
};
const CONFIRM_MS = 6000;
const LIST_HEIGHT = 704;
const PALETTE_WIDTH = 8;
const isRow = (row) => typeof row !== 'string';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * @param {{ close: () => void, videoChannel: () => string, jointName: () => string, logo: () => string, menuKey: () => string, repeats: () => boolean }} app
 * @returns the screen's element, with show(), toDefault() and roll(evt) for ui.js.
 */
export function createSettingsPanel(app) {
  const TOPICS = makeTopics();
  const el = document.createElement('div');
  el.className = 'foxtended-ui-container';
  el.style.display = 'none';
  el.tabIndex = 0;
  fillWith(el, FRAME);
  const ref = {};
  Array.prototype.forEach.call(el.querySelectorAll('[data-ref]'), (node) => { ref[node.getAttribute('data-ref')] = node; });
  const sheet = document.createElement('style');
  (document.head || document.documentElement).appendChild(sheet);
  loadFonts();

  // Where the viewer is: a topic, the topics / its rows / the choices of one, and the chosen one of each.
  let topic = 0;
  let zone = 'topics';
  // A topic opens on the row it was left on.
  const atOf = TOPICS.map((t) => (isRow(t.rows[0]) ? 0 : 1));
  let at = atOf[topic];
  let optAt = 0;
  // The topic the pointer is on (-1: none). It is the chosen one, and its page opens with a press, not
  // on the pointer's way to a row.
  let over = -1;
  // The row chosen before the pointer went over others (-1: it did not), for the Default button.
  let before = -1;
  // A choice being looked at: the drawing shows it, nothing is stored yet.
  let trial = {};
  // The open list of names, as its lines stand: also those taken out since it was opened. Null with none open.
  let names = null;
  // The app's own keyboard is open under the text box, and the row and the column of its chosen key.
  let typing = false;
  let down = 0;
  let across = 0;
  // The TV's own keyboard has opened over the box: it is the one to type with here.
  let tvTypes = false;
  // The @ row waiting for a second OK, or that has just done its work or could not.
  let asked = null;
  let askedTimer = 0;

  const rows = () => TOPICS[topic].rows;
  const row = () => (isRow(rows()[at]) ? rows()[at] : rows().filter(isRow)[0]);
  const isOpen = () => el.style.display !== 'none';

  // ---- values ----

  // A start page that YouTube's menu no longer has counts as Home, but stays stored.
  const stored = (key) => (key === 'startPage' ? startPage().value : configRead(key));
  const get = (key) => (key in trial ? trial[key] : key === 'fixBlackPreviews' && configRead('enableOledCareMode') ? true : stored(key));
  const textOf = (key) => {
    const value = get(key);
    const choice = choicesOf(key).filter((c) => c.value === value)[0];
    return choice ? choice.text : String(value) + (typeof value === 'number' ? '%' : '');
  };
  const colour = (key) => get(colourKeyOf(key));
  const look = { get, text: textOf, colour, logo: '' };

  function changed(key) {
    if (kindOf(key) === 'do') return false;
    const colourKey = colourKeyOf(key);
    return !same(stored(key), configGetDefault(key)) || (!!colourKey && configRead(colourKey) !== configGetDefault(colourKey));
  }

  // ---- rows that do something ----

  function twice(label, action) {
    return {
      value: () => (asked && asked.label === label ? (asked.done ? 'Done' : asked.failed ? 'Failed, OK tries again' : 'Press OK again') : label),
      run() {
        clearTimeout(askedTimer);
        if (asked && asked.label === label && !asked.done) {
          const failed = action() === false;
          asked = { label, done: !failed, failed };
        } else {
          asked = { label, done: false };
        }
        askedTimer = setTimeout(() => { asked = null; refresh(); }, CONFIRM_MS);
      }
    };
  }
  const DO = Object.assign({
    '@segments': { name: 'Parts in this video', value: () => String(markedParts().length || 'None') },
    '@saved': {
      name: 'Time saved',
      value: () => formatTimeSaved(configRead('sbTimeSaved')),
      more() {
        const count = Number(configRead('sbSkipCount')) || 0;
        return ` ${count} ${count === 1 ? 'skip' : 'skips'} so far.`;
      },
      run: configResetCounters
    },
    '@restart': Object.assign(twice('Restart', () => { askOnNextPage(true); restartApp(); }), { name: 'Restart the app' }),
    '@reset': Object.assign(twice('Reset', () => { configResetAll(); forgetVideos(); }), { name: 'All settings' }),
    '@clear': Object.assign(twice('Clear', clearPlayerData), { name: 'YouTube\'s player data' })
  }, aboutRows(refresh));

  const nameOf = (key) => (DO[key] ? DO[key].name : configGetDesc(key));

  function valueText(key) {
    const value = configRead(key);
    const kind = kindOf(key);
    if (key === 'subscriptionsFilters') {
      const own = options({ key }).filter((line) => line.own).length;
      return own ? own + ' different' : 'Same as elsewhere';
    }
    if (kind === 'menu') return value.length ? value.length + ' hidden' : 'All shown';
    if (kind === 'names') return value.length ? `${value.length} ${COUNTED[key] || 'channel'}${value.length > 1 ? 's' : ''}` : 'None';
    return textOf(key);
  }

  function explain({ key, text, when }) {
    if (DO[key]) return text + (DO[key].more ? DO[key].more() : '');
    let more = '';
    if (key === 'perAccountSettings') {
      const { state, fields } = configGetProfileStatus();
      more = state === 'unknown' ? 'Account not recognised, the shared settings are in use' + (fields.length ? ` (fields: ${fields.join(', ')}).` : '.') : PROFILE[state] || '';
    }
    return text + (when ? ` Applies from the ${when}${when === 'next start' ? ' (App, Restart the app)' : ''}.` : '') + (more && ' ' + more);
  }

  // ---- the choices of a row ----

  /** The line of a name in the open list, whatever its letters. */
  const lineOf = (name) => names.filter((other) => String(other).toLowerCase() === name.toLowerCase())[0];

  /** Takes a name of the open list out, or puts it back in its place. */
  function turn(key, name) {
    const listed = configRead(key);
    configWrite(key, names.filter((other) => (listed.indexOf(other) !== -1) !== (other === name)));
  }

  /** The lines to pick from: choices (with a palette), names with their text box, menu entries or marked parts. */
  function options({ key }) {
    if (key === '@segments') return markedParts().map((part) => ({ text: part.name, note: part.time, colour: part.colour }));
    if (key === 'subscriptionsFilters') {
      return subscriptionsKinds.map((id) => {
        const shown = !hiddenOnSubscriptions(id);
        return { text: configGetDesc(id), id, shown, own: shown === !!configRead(id) };
      });
    }
    const kind = kindOf(key);
    if (kind === 'menu') {
      const hidden = hiddenIds();
      return getSidebarEntries().map((entry) => ({ text: entryName(entry), id: entry.id, shown: hidden.indexOf(entry.id) === -1 }));
    }
    if (kind === 'names') {
      const listed = new Set(configRead(key));
      const known = new Set(names || []);
      names = (names || []).concat(configRead(key).filter((name) => !known.has(name)));
      const channel = key === 'blockedChannels' ? app.videoChannel() : '';
      // A joint video's other tiles bear all its channels' names as one, the uploader's first.
      const named = channel ? app.jointName() : '';
      const joint = named.indexOf(channel) === 0 && lineOf(named) === undefined ? named : '';
      const isNew = channel && (joint || lineOf(channel) === undefined);
      return [{ box: true }].concat(isNew ? [{ channel, joint, text: 'Block this video\'s channel: ' + channel }] : [],
        names.map((name, index) => {
          const out = !listed.has(name);
          return { text: String(name), index, out, note: out ? 'Taken out' : '' };
        }));
    }
    const list = choicesOf(key).map(({ value, text }) => {
      const note = refusalOf(key, value);
      return { value, text, note, dead: !!note };
    });
    const colourKey = colourKeyOf(key);
    if (!colourKey) return list;
    const now = configRead(colourKey);
    // A colour of the viewer's own, from before there was a palette, stays to be picked.
    return list.concat((COLOURS.indexOf(now) === -1 ? [now] : []).concat(COLOURS).map((swatch) => ({ swatch })));
  }

  function optionsMarkup({ key }, list) {
    if (!list.length) return `<div class="grp say">${NOTHING[key] || ''}</div>`;
    const colourKey = colourKeyOf(key);
    let h = '';
    let palette = '';
    list.forEach((option, i) => {
      if (option.swatch) {
        palette += `<button tabindex="-1" aria-label="Colour ${esc(option.swatch)}" data-opt="${i}"${option.swatch === configRead(colourKey) ? ' class="cur"' : ''}><i style="background:${esc(option.swatch)}"></i></button>`;
      } else if (option.box) {
        h += `<div class="opt" data-opt="${i}"><input class="foxtended-text-input" type="text" placeholder="${PLACEHOLDER[key] || 'Channel name'}"/><button tabindex="-1" class="add" data-do="add">Add</button></div>`;
      } else {
        if (option.index === 0) h += '<div class="grp">OK takes one out</div>';
        const current = 'value' in option && option.value === stored(key);
        h += `<button tabindex="-1" class="opt${current ? ' cur' : ''}${option.dead || option.out ? ' dead' : ''}${option.own ? ' mine' : ''}" data-opt="${i}">${option.colour ? dot(option.colour) : TICK}<span>${esc(option.text)}</span>` +
          ('shown' in option ? `<span class="tip">${option.shown ? 'Shown' : 'Hidden'}${toggle(option.shown)}</span>` : option.note ? `<span class="tip">${esc(option.note)}</span>` : '') + '</button>';
      }
    });
    return h + (palette && `<div class="grp">Colour in the seek bar</div><div class="sws">${palette}</div>`);
  }

  /** Looks at the chosen line: the drawing shows it, the setting itself stays. */
  function tryOut() {
    const { key } = row();
    const option = options(row())[optAt];
    trial = {};
    if (!option) return;
    if ('value' in option) trial[key] = option.value;
    else if (option.swatch) trial[colourKeyOf(key)] = option.swatch;
  }

  const textBox = () => ref.rail.querySelector('.foxtended-text-input');
  const typed = () => textBox().value.trim();

  function addName(key) {
    const name = typed();
    textBox().value = '';
    typing = false;
    if (!name) return;
    options(row()); // the names as they are now
    const line = lineOf(name);
    const listed = configRead(key);
    if (line === undefined) configWrite(key, listed.concat([name]));
    else if (listed.indexOf(line) === -1) turn(key, line);
    else showNotification((key === 'blockedChannels' ? 'Already blocked: ' : 'Already in the list: ') + name);
  }

  function choose() {
    const { key } = row();
    const option = lines[optAt]; // as it is on the screen: another video can be playing by now
    if (!option || option.dead) return;
    if (option.box) {
      if (tvTypes || typed()) addName(key);
      else openKeys();
    } else if (option.channel) {
      if (option.joint) blockChannel(option.joint);
      // Not one that is blocked: it would be told. One taken out of the open list just now is put back.
      if (configRead(key).indexOf(lineOf(option.channel)) === -1) blockChannel(option.channel);
      optAt = 0;
    } else if ('index' in option) turn(key, names[option.index]);
    else if (key === 'subscriptionsFilters') {
      const own = Object.assign({}, configRead(key), { [option.id]: option.shown });
      if (option.own) delete own[option.id]; // as elsewhere again
      configWrite(key, own);
    } else if (option.id) {
      const hidden = hiddenIds().filter((id) => id !== option.id);
      configWrite(key, option.shown ? hidden.concat([option.id]) : hidden);
    } else if ('value' in option || option.swatch) {
      if (option.swatch) {
        configWrite(colourKeyOf(key), option.swatch);
        if (window.sponsorblock) window.sponsorblock.drawOverlay();
      } else configWrite(key, option.value);
      leaveOptions();
    }
  }

  function leaveOptions() {
    trial = {};
    typing = false;
    zone = 'rows';
  }

  // ---- the app's own keyboard ----

  // The cursor goes to the end, where the keys type, and the end is kept in sight.
  function toEnd() {
    const input = textBox();
    input.setSelectionRange(input.value.length, input.value.length);
    input.scrollLeft = input.scrollWidth;
  }

  function openKeys() {
    typing = true;
    down = across = 0;
  }

  // The last row has three wide keys: the columns under each, and the one to go up from.
  const isWide = () => down === ref.board.children.length - 1;
  const WIDE_FROM = [1, 5, 8];

  /** The chosen key. A short row leaves the column as it is for the next one. */
  function keyAt() {
    const keys = ref.board.children[down].children;
    return keys[isWide() ? (across < 4 ? 0 : across < 7 ? 1 : 2) : Math.min(across, keys.length - 1)];
  }

  function pointAt(key) {
    const place = key.getAttribute('data-at').split(' ').map(Number);
    down = place[0];
    across = isWide() ? WIDE_FROM[place[1]] : place[1];
  }

  /** Marks the chosen key, without a drawing. */
  function light() {
    marked[1].classList.remove('focus');
    marked[1] = keyAt();
    marked[1].classList.add('focus');
  }

  function moveKey(dir) {
    const count = ref.board.children.length;
    const key = keyAt();
    if (dir === 'up') down = (down || count) - 1;
    else if (dir === 'down') down = (down + 1) % count;
    else if (dir === 'left') pointAt(key.previousElementSibling || key.parentNode.lastElementChild);
    else pointAt(key.nextElementSibling || key.parentNode.firstElementChild);
    light();
  }

  function pressKey() {
    const key = keyAt().textContent;
    if (key === 'Done') {
      addName(row().key);
      draw();
      return;
    }
    textBox().value = afterKey(textBox().value, key);
    toEnd();
  }

  // ---- drawing ----

  let vars = {};
  let skin = '';
  // What each part was last drawn from: only what differs is written again, so the list stays and can glide.
  let was = {};
  // Only for the sheet and the drawings: a word or a name the viewer typed stays as it was typed.
  const fill = (text) => text.replace(/var\((--[a-z]+)\)/g, (m, name) => vars[name]);

  function put(name, html) {
    const old = was[name];
    if (old && old.html === html) return;
    was[name] = { html, list: fillWith(ref[name], html, old && old.list) };
  }

  function dress() {
    const name = SKIN_OF[get('uiTheme')] || 'fox';
    const oled = !!get('enableOledCareMode');
    const glass = !oled && !!get('removeBlackBorders');
    if (skin !== name + oled + glass) {
      skin = name + oled + glass;
      vars = Object.assign({}, DARK, SKINS[oled ? 'oled' : name], oled ? OLED_ACCENT[name] : {}, glass ? GLASS : {}, glass ? { '--soft': GLASS_SOFT[name] } : {});
      sheet.textContent = fill(css());
      el.classList.toggle('glass', glass);
      was = {};
    }
    look.logo = app.logo();
    put('logo', `<img alt="" src="${look.logo}"/>`);
    // The glass takes its colours from the picture of what is under it, softened once and then still.
    if (glass && under === null) lookUnder();
    put('mist', glass ? `<div>${under ? `<img alt="" src="https://i.ytimg.com/vi/${under}/mqdefault.jpg"/>` : ''}</div>` : '');
  }

  let under = null; // not looked for since the screen was opened
  function lookUnder() {
    const id = /\/vi(?:_\w+)?\/([\w-]{11})\//; // a picture YouTube translated: /vi_lc/
    let video = '';
    try {
      const player = isWatchPage() && document.getElementById(SELECTORS.PLAYER_ID);
      video = player && player.getVideoData ? player.getVideoData().video_id : '';
    } catch { /* a tile's */ }
    if (!/^[\w-]{11}$/.test(video)) {
      const tile = document.querySelector('[style*="i.ytimg.com/vi"]');
      const match = tile && id.exec(tile.getAttribute('style'));
      video = match ? match[1] : '';
    }
    under = video;
  }

  const CALM = window.matchMedia ? window.matchMedia('(prefers-reduced-motion:reduce)') : { matches: false };
  let late = 0;
  let moved = false;
  // The choices on the screen, as last drawn.
  let lines = [];
  // The topic and the line the last drawing marked.
  let marked = [];

  function rowMarkup(r, i, picture) {
    const need = needOf(r);
    const kind = kindOf(r.key);
    const choices = kind === 'choice' ? choicesOf(r.key) : null;
    let tip;
    if (kind === 'do') tip = esc(DO[r.key].value()) + (r.key === '@segments' ? CHEVRON : '');
    else {
      const text = valueText(r.key);
      const two = choices && choices.length === 2 && !colourKeyOf(r.key);
      tip = (colourKeyOf(r.key) ? dot(colour(r.key)) : '') + esc(text) + (two ? (text === 'On' || text === 'Off' ? toggle(text === 'On') : '') : CHEVRON);
    }
    // Beside a picture the row has its name alone: the explanation is under the picture.
    return `<button tabindex="-1" class="row${changed(r.key) ? ' mine' : ''}${need ? ' dead' : ''}" data-row="${i}" data-key="${r.key}"><span class="nm"><b>${esc(nameOf(r.key))}</b>` +
      `${picture ? '' : `<small>${esc(need || explain(r))}</small>`}</span><span class="tip">${tip}</span></button>`;
  }

  /** @param {boolean} [pointing] the pointer chose it: the list stays where it is under it. */
  function draw(pointing) {
    if (!isOpen()) return;
    // A change made here told refresh() too: this is its drawing.
    clearTimeout(due);
    due = 0;
    dress();
    const list = rows();
    const now = row();
    const opts = zone === 'choices';
    const withPicture = !!TOPICS[topic].picture;
    // While one types the list stands still, though another video or account can change it.
    if (!typing) lines = opts ? options(now) : [];
    if (!opts) names = null;
    look.line = lines[optAt] && lines[optAt].id;
    const pictured = withPicture || opts;
    put('cats', TOPICS.map((t, i) => `<button tabindex="-1" class="cat" data-cat="${i}">${t.name}</button>`).join(''));
    put('title', esc(opts ? nameOf(now.key) : TOPICS[topic].name));
    ref.main.className = 'main' + (pictured ? ' split' : '') + (typing ? ' typing' : '');
    put('board', typing ? keyboardMarkup() : '');
    const text = opts && textBox() ? textBox().value : '';
    put('rail', opts ? optionsMarkup(now, lines) : list.map((r, i) => (isRow(r) ? rowMarkup(r, i, withPicture) : `<div class="grp">${esc(r)}</div>`)).join(''));
    if (text && textBox().value !== text) textBox().value = text; // the box was made anew with its list

    let words = '';
    if (pictured) {
      const plain = kindOf(now.key) === 'choice' && changed(now.key) && !same(configRead(now.key), configGetDefault(now.key));
      const def = needOf(now) || (plain ? 'Default: ' + (choicesOf(now.key).filter((c) => c.value === configGetDefault(now.key))[0] || { text: '' }).text :
        opts && now.key === 'subscriptionsFilters' ? 'Elsewhere: ' + textOf(look.line) : '');
      words = `<p class="txt">${esc(explain(now))}</p><p class="def">${esc(def)}</p>`;
    }
    put('words', words);
    // Moving down a list: the list glides first and the picture follows, so no frame is lost to drawing it.
    const drawPicture = () => put('pic', pictured ? `<div class="fr"><div class="shot">${fill(picture(now.key, now.scene, look))}</div></div>` : '');
    clearTimeout(late);
    if (zone === 'rows' && moved && !CALM.matches) late = setTimeout(drawPicture, 190);
    else drawPicture();
    moved = false;

    let ok = 'Change';
    const line = lines[optAt];
    if (zone === 'topics' || over !== -1) ok = 'Open';
    else if (opts) ok = !line || line.dead || now.key === '@segments' ? '' : line.box ? (typing || (!tvTypes && !typed()) ? 'Type' : 'Add') : 'index' in line ? (line.out ? 'Add' : 'Take out') : line.channel ? 'Block' : 'id' in line ? 'Change' : 'Choose';
    else if (now.key === '@segments') ok = 'Open';
    else if (DO[now.key]) ok = DO[now.key].run ? 'Do it' : '';
    const key = app.menuKey();
    // Whichever of its rows opens them, one press of it closes them (ui.js).
    const redCloses = ['key', 'outside', 'hold'].some((row) => configRead(`shortcut_${row}_red`) === 'config_menu');
    const leaves = typing ? 'Close the keyboard' : zone === 'topics' ? 'Close' : !opts ? 'Topics' : kindOf(now.key) === 'choice' ? 'Leave as it was' : 'Done';
    put('keys', (ok ? `<span class="h"><em>OK</em>${ok}</span>` : '') + `<button tabindex="-1" data-do="back"><em>Back</em>${leaves}</button>` +
      (zone === 'rows' && changed(now.key) ? `<button tabindex="-1" data-do="default">${redCloses ? '' : '<span class="k kr"></span>'}${asked && asked.label === now.key ? 'Again to empty the list' : 'Default'}</button>` : '') +
      (zone !== 'topics' && key ? `<button tabindex="-1" data-do="close"><span class="k" style="background:${key}"></span>Close</button>` : ''));

    marked.forEach((node) => { node.classList.remove('focus', 'on'); });
    const mark = ref.cats.children[topic];
    mark.classList.add('on');
    const chosen = ref.rail.querySelector(opts ? `[data-opt="${optAt}"]` : `[data-row="${at}"]`);
    const lit = over !== -1 ? ref.cats.children[over] : zone === 'topics' ? mark : typing ? keyAt() : chosen;
    if (lit) lit.classList.add('focus');
    marked = lit ? [mark, lit] : [mark];
    const all = list.filter(isRow);
    place(chosen, opts ? 'o' + now.key : 't' + topic, opts ? Math.max(0, optAt) / Math.max(1, lines.length - 1) : all.indexOf(now) / Math.max(1, all.length - 1), pointing);

    // The keys belong to the screen, but for the text box while it is the chosen line.
    const box = over === -1 && opts && line && line.box ? textBox() : null;
    if (document.activeElement !== (box || el)) (box || el).focus();
    ref.list.scrollTop = 0;
  }

  // Told of a change from outside a key press; several at once are one drawing.
  let due = 0;
  function refresh() {
    if (due || !isOpen()) return;
    due = setTimeout(() => { due = 0; draw(); }, 0);
  }

  // The left menu was loaded again while its entries or the start pages are listed: the chosen one stays
  // chosen in its new place. With it gone none is (-1), so that OK changes no other one.
  function entriesChanged() {
    const chosen = zone === 'choices' && lines[optAt];
    if (chosen && (chosen.id || row().key === 'startPage')) {
      const idOf = (line) => line.id || line.value;
      lines = options(row());
      optAt = lines.map(idOf).indexOf(idOf(chosen));
      tryOut();
    }
    refresh();
  }

  // ---- the place of the list ----

  // With the arrows the chosen row glides to the middle. After the wheel or a click the list stays where it
  // was put (held), and moves only to keep the chosen row whole.
  let view = '';
  let pos = 0;
  let along = 0;
  let held = {};
  const spare = () => Math.max(0, ref.rail.offsetHeight - LIST_HEIGHT);

  function place(node, name, part, pointing) {
    if (name !== view) { el.classList.add('still'); view = name; } // another page: there at once
    const hold = held[name];
    const most = spare();
    const top = node ? node.offsetTop : 0;
    const low = node ? top + node.offsetHeight : 0;
    if (!hold) {
      pos = node ? Math.round(Math.max(0, Math.min(most, (top + low - LIST_HEIGHT) / 2))) : 0;
      along = part;
      move();
    } else {
      pos = Math.min(hold.pos, most); // the list can be shorter: opened again without the names taken out
      along = hold.along;
      const roll = node && zone !== 'topics' && !pointing;
      if (roll && top < pos) rollTo(top - 50);
      else if (roll && low > pos + LIST_HEIGHT) rollTo(low - LIST_HEIGHT + 50);
      else move();
    }
    if (el.classList.contains('still')) {
      ref.rail.getBoundingClientRect();
      el.classList.remove('still');
    }
  }

  // The bar goes the same way as the list, and is at its end when the list is.
  function rollTo(to) {
    const most = spare();
    const next = Math.round(Math.max(0, Math.min(most, to)));
    if (next > pos) along += (1 - along) * (next - pos) / (most - pos);
    else if (next < pos) along -= along * (pos - next) / pos;
    pos = next;
    held[view] = { pos, along };
    move();
  }

  function move() {
    const most = spare();
    const size = Math.max(90, Math.round(LIST_HEIGHT * LIST_HEIGHT / (most + LIST_HEIGHT)));
    ref.track.style.visibility = most ? 'visible' : 'hidden';
    ref.thumb.style.height = size + 'px';
    ref.thumb.style.transform = `translateY(${Math.round((LIST_HEIGHT - size) * along)}px)`;
    ref.rail.style.transform = `translateY(${-pos}px)`;
    ref.list.className = 'list' + (pos ? ' mu' : '') + (pos < most ? ' md' : '');
    ref.up.style.opacity = pos ? 1 : 0;
    ref.down.style.opacity = pos < most ? 1 : 0;
  }

  // The chosen row was rolled out of sight: the next key picks the nearest one in view, and changes nothing yet.
  function lost() {
    const node = zone !== 'topics' && ref.rail.querySelector('.focus');
    if (!node || (node.offsetTop >= pos - 4 && node.offsetTop + node.offsetHeight <= pos + LIST_HEIGHT + 4)) return false;
    const inView = Array.prototype.filter.call(ref.rail.querySelectorAll('[data-row],[data-opt]'),
      (x) => x.offsetTop >= pos && x.offsetTop + x.offsetHeight <= pos + LIST_HEIGHT);
    const next = inView[node.offsetTop < pos ? 0 : inView.length - 1];
    if (!next) return false;
    if (zone === 'choices') {
      optAt = Number(next.getAttribute('data-opt'));
      tryOut();
    } else {
      calm();
      at = Number(next.getAttribute('data-row'));
    }
    return true;
  }

  // ---- keys, pointer, wheel ----

  // A half-done "Press OK again" is dropped when the viewer goes on.
  function calm() {
    clearTimeout(askedTimer);
    asked = null;
  }

  function openTopic(index) {
    calm();
    trial = {};
    typing = false;
    atOf[topic] = at;
    topic = index;
    held = {};
    at = atOf[topic];
  }

  function step(by) {
    let i = at + by;
    while (rows()[i] && !isRow(rows()[i])) i += by;
    if (!rows()[i]) return;
    calm();
    at = i;
    moved = true;
  }

  /** OK (or Right) on a row. */
  function open(withOk) {
    const r = row();
    if (needOf(r)) return;
    const kind = kindOf(r.key);
    if (kind === 'do' && r.key !== '@segments') {
      if (withOk && DO[r.key].run) DO[r.key].run();
      return;
    }
    const choices = kind === 'choice' ? choicesOf(r.key) : [];
    if (choices.length === 2) {
      if (withOk) configWrite(r.key, choices[choices[0].value === configRead(r.key) ? 1 : 0].value);
      return;
    }
    zone = 'choices';
    optAt = choices.length ? Math.max(0, choices.map((c) => c.value).indexOf(stored(r.key))) : 0;
    tryOut();
  }

  function back() {
    calm();
    if (typing) typing = false;
    else if (zone === 'choices') leaveOptions();
    else if (zone === 'rows') zone = 'topics';
    else { app.close(); return; }
    draw();
  }

  function moveInOptions(dir) {
    const list = options(row());
    // The palette after the choices is a grid.
    const first = list.filter((o) => !o.swatch).length;
    const cell = optAt - first;
    if (cell < 0) {
      if (dir === 'left') { leaveOptions(); return; }
      if (dir === 'up') optAt = Math.max(0, optAt - 1);
      else if (dir === 'down' && optAt === first - 1 && list.length > first) {
        const now = configRead(colourKeyOf(row().key));
        optAt = first + Math.max(0, list.slice(first).map((o) => o.swatch).indexOf(now));
      } else if (dir === 'down' && optAt < list.length - 1) optAt++;
    } else if (dir === 'up') optAt = cell < PALETTE_WIDTH ? first - 1 : optAt - PALETTE_WIDTH;
    else if (dir === 'down') optAt += optAt + PALETTE_WIDTH < list.length ? PALETTE_WIDTH : 0;
    else if (dir === 'right') optAt += cell % PALETTE_WIDTH < PALETTE_WIDTH - 1 && optAt + 1 < list.length ? 1 : 0;
    else if (dir === 'left') optAt -= cell % PALETTE_WIDTH ? 1 : 0;
    tryOut();
  }

  function arrow(dir) {
    if (zone === 'topics') {
      if (dir === 'up' && topic > 0) openTopic(topic - 1);
      else if (dir === 'down' && topic < TOPICS.length - 1) openTopic(topic + 1);
      else if (dir === 'right') { openTopic(topic); zone = 'rows'; }
    } else if (zone === 'choices') moveInOptions(dir);
    else if (dir === 'up') step(-1);
    else if (dir === 'down') step(1);
    else if (dir === 'left') { calm(); zone = 'topics'; } else open(false);
  }

  function ok() {
    if (zone === 'topics') { openTopic(topic); zone = 'rows'; } else if (zone === 'choices') choose();
    else open(true);
  }

  const ARROWS = {
    [REMOTE_KEYS.LEFT.code]: 'left', [REMOTE_KEYS.UP.code]: 'up', [REMOTE_KEYS.RIGHT.code]: 'right', [REMOTE_KEYS.DOWN.code]: 'down'
  };

  el.addEventListener('keydown', (evt) => {
    if (isPointerOk(evt)) { evt.preventDefault(); evt.stopPropagation(); return; }
    const code = evt.keyCode;
    const input = evt.target.tagName === 'INPUT' ? evt.target : null;
    // The text box keeps the keys it types with: Left until the cursor is at its start, and OK while it is
    // empty where that opens the TV's own keyboard. With the app's own open it keeps no arrow and no OK.
    if (input) {
      const atStart = input.selectionStart === 0 && input.selectionEnd === 0;
      const leaves = code === 27 || code === REMOTE_KEYS.BACK.code || ARROWS[code] === 'up' || ARROWS[code] === 'down' || (ARROWS[code] === 'left' && atStart);
      const enter = code === REMOTE_KEYS.ENTER.code;
      const ours = typing ? ARROWS[code] || enter : enter && (!tvTypes || typed());
      if (!leaves && !ours) {
        evt.stopPropagation();
        return;
      }
    }
    evt.preventDefault();
    evt.stopPropagation();
    before = -1;
    const on = over;
    over = -1;
    if (code === 27 || code === REMOTE_KEYS.BACK.code) {
      if (!app.repeats()) back();
    } else if (ARROWS[code] || code === REMOTE_KEYS.ENTER.code) {
      if (code === REMOTE_KEYS.ENTER.code && app.repeats()) return;
      // The keys go on from the topic the pointer was on.
      if (on !== -1) {
        if (on !== topic) openTopic(on);
        else if (zone === 'choices') leaveOptions();
        zone = 'topics';
      }
      if (typing) {
        if (ARROWS[code]) moveKey(ARROWS[code]);
        else pressKey();
        return;
      }
      if (ARROWS[code] === 'left' || !lost()) {
        if (ARROWS[code]) arrow(ARROWS[code]);
        else ok();
      }
      draw();
    }
  }, true);

  // What the TV's remote or a keyboard typed into the box by itself: OK adds it now, and the footer says so.
  el.addEventListener('input', () => {
    if (!typing) {
      if (!tvTypes) draw();
    } else if (/\D$/.test(textBox().value)) { // a real keyboard's letter: its Enter is Done, not one more letter
      down = ref.board.children.length - 1;
      across = WIDE_FROM[2];
      light();
    }
  });

  // A click leaves the focus where it is, but for the text box.
  el.addEventListener('mousedown', (evt) => { if (evt.target.tagName !== 'INPUT') evt.preventDefault(); });

  // What the pointer is on is the chosen one. Chrome sends a move too when the list rolls under a resting pointer.
  let lastX = -1;
  let lastY = -1;
  el.addEventListener('mousemove', (evt) => {
    if (evt.clientX === lastX && evt.clientY === lastY) return;
    lastX = evt.clientX;
    lastY = evt.clientY;
    const node = evt.target.closest('.keys,[data-at],[data-cat],[data-row],[data-opt]');
    if (!node) return;
    if (node.hasAttribute('data-at')) {
      pointAt(node);
      if (over === -1) light();
      else { // back from the topics
        over = -1;
        draw(true);
      }
      return;
    }
    const index = (name) => (node.hasAttribute(name) ? Number(node.getAttribute(name)) : -1);
    const now = [zone, over, at, optAt].join();
    over = index('data-cat');
    if (index('data-row') !== -1) {
      if (before === -1) before = at;
      zone = 'rows';
      at = index('data-row');
    } else if (index('data-opt') !== -1) optAt = index('data-opt');
    else if (over === -1 && before !== -1) { // on the keys' line
      at = before;
      before = -1;
    }
    if (now === [zone, over, at, optAt].join()) return;
    calm();
    if (zone === 'choices') tryOut();
    moved = true;
    held[view] = { pos, along };
    draw(true);
  });

  el.addEventListener('click', (evt) => {
    const node = evt.target.closest('[data-do],[data-at],[data-cat],[data-row],[data-opt]');
    if (!node) return;
    if (node.hasAttribute('data-at')) {
      pointAt(node);
      light();
      pressKey();
      return;
    }
    const does = node.getAttribute('data-do');
    if (does === 'close') { app.close(); return; }
    if (does === 'back') { back(); return; }
    if (does === 'default') { el.toDefault(); return; }
    if (does === 'add') { addName(row().key); draw(); return; }
    over = -1;
    before = -1;
    if (node.hasAttribute('data-cat')) {
      openTopic(Number(node.getAttribute('data-cat')));
      zone = 'topics'; // the pointer is still on it
    } else {
      held[view] = { pos, along }; // what the pointer is on stays under it
      if (node.hasAttribute('data-row')) {
        const index = Number(node.getAttribute('data-row'));
        const again = zone === 'rows' && at === index;
        if (!again) calm();
        zone = 'rows';
        at = index;
        if (again) ok();
      } else {
        optAt = Number(node.getAttribute('data-opt'));
        tryOut();
        // A click into the text box is there to type, not to add.
        if (evt.target.tagName !== 'INPUT') choose();
        else if (!tvTypes) {
          if (!typing) openKeys();
          toEnd();
        }
      }
    }
    draw();
  });

  /** The wheel rolls the list; the chosen row stays chosen. */
  el.roll = (evt) => {
    if (!evt.deltaY || typing || !spare()) return;
    rollTo(pos + (Math.abs(evt.deltaY) < 40 && !evt.deltaMode ? evt.deltaY : evt.deltaY > 0 ? 160 : -160));
  };

  /** The red key: the chosen setting back to its default. */
  el.toDefault = () => {
    const { key } = row();
    if (zone !== 'rows' || over !== -1 || !changed(key)) return;
    // A list the viewer typed in goes only at a second press.
    if (kindOf(key) === 'names') {
      const again = asked && asked.label === key;
      calm();
      if (!again) {
        asked = { label: key };
        askedTimer = setTimeout(() => { asked = null; refresh(); }, CONFIRM_MS);
        draw();
        return;
      }
    }
    const value = configGetDefault(key);
    configWrite(key, Array.isArray(value) ? value.slice() : value);
    const colourKey = colourKeyOf(key);
    if (colourKey) {
      configWrite(colourKey, configGetDefault(colourKey));
      if (window.sponsorblock) window.sponsorblock.drawOverlay();
    }
    draw();
  };

  function fit() {
    const width = window.innerWidth || 1920;
    const height = window.innerHeight || 1080;
    const scale = Math.min(width / 1920, height / 1080);
    el.style.transform = `translate(${Math.round((width - 1920 * scale) / 2)}px,${Math.round((height - 1080 * scale) / 2)}px) scale(${scale})`;
  }
  window.addEventListener('resize', () => { if (isOpen()) fit(); });

  el.show = (visible) => {
    // Printed here, not by showOptionsPanel (ui.js): for a console line Chromium 79
    // and newer parse the function around it once more, and in the minified bundle
    // that one holds this whole screen.
    console.info(visible ? 'Showing and focusing options panel!' : 'Hiding options panel!');
    document.documentElement.classList.toggle('foxtended-settings-open', visible); // the clock would stick out (watch.css)
    if (visible) {
      el.style.display = 'block';
      fit();
      if (names || typing) leaveOptions(); // closed on a list of names: opened on its row
      under = null;
      draw();
    } else {
      calm();
      trial = {};
      over = -1;
      before = -1;
      clearTimeout(late);
      el.style.display = 'none';
    }
  };

  // The settings the screen shows, listed at the first change made while it is open: a listener for each
  // would slow the first opening.
  let shown = null;
  configAddListenerForEvery(({ detail }) => {
    if (!isOpen()) return;
    if (!shown) {
      shown = { sbTimeSaved: true };
      TOPICS.forEach((t) => { t.rows.filter(isRow).forEach(({ key }) => { shown[key] = shown[colourKeyOf(key)] = true; }); });
    }
    if (shown[detail.key]) refresh();
  });
  // A Reset half done and the names taken out were the other account's. Drawn at once, so no key meets the old lines.
  window.addEventListener('foxtended-profile-change', () => {
    calm();
    if (names) optAt = 0;
    names = null;
    draw();
  });
  window.addEventListener(SIDEBAR_ENTRIES_EVENT, entriesChanged);
  onMarkedParts(refresh);
  // The TV tells that its own keyboard has come or gone.
  document.addEventListener('keyboardStateChange', (evt) => {
    if (!evt.detail || !evt.detail.visibility) return;
    tvTypes = true;
    typing = false;
    refresh();
  });
  return el;
}
