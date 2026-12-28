import './ai-content-filter.css';
import { configRead, configAddChangeListener } from './config.js';
import { getAiLabel, cancelAiLabelRequests, holdLookups, resumeLookups } from './youtube-ai-label.js';
import { extractAiVideoId } from './ai-video-id.js';
import { keepAnswer, keptAnswer } from './ai-video-store.js';
import { BADGE as TIME_BADGE } from './preview-countdown.js';

/**
 * Checks rendered cards in the background: the first confirmed AI result is
 * badged and learned here; removal of learned IDs before render lives in adblock.js.
 */

const BADGE_ATTR = 'data-foxtended-ai-badge';
// Custom elements of YouTube's TV client that render one video card; each
// carries its data in `element.__instance.props.data`:
//  - ytlr-tile-renderer: the older tile (data: tileRenderer);
//  - yt-lockup-view-model: the newer lockup (data: lockupViewModel);
//  - ytlr-playlist-panel-video-wrapper-renderer: a playlist/queue row that
//    wraps one of the two above (data.primaryRenderer).
const INNER_CARD_SELECTOR = 'ytlr-tile-renderer, yt-lockup-view-model';
const WRAPPER_NAME = 'YTLR-PLAYLIST-PANEL-VIDEO-WRAPPER-RENDERER';
const CARD_SELECTOR = INNER_CARD_SELECTOR + ', ' + WRAPPER_NAME.toLowerCase();
const CARD_ATTRIBUTES = ['style', 'src', 'href', 'idomkey'];
const SWEEP_DELAY_MS = 50;
// No sweep, so no lookup either, this long after an arrow key: moving along
// the rows is when the app is busiest, and the tiles passed are gone again.
const NAV_PAUSE_MS = 350;
let lastNavAt = 0;
let resumeTimer = null;

let initialized = false;
let enabled = false;
let generation = 0;
let rootObserver = null;
let cardObserver = null;
let observedCards = new WeakSet();
let sweepTimer = null;
let fullSweepPending = false;
const dirtyCards = new Set();
const records = new WeakMap();
const markedCards = new Set();

function isCardHost(node) {
  const name = node.nodeName;
  return name === 'YTLR-TILE-RENDERER' || name === 'YT-LOCKUP-VIEW-MODEL' || name === WRAPPER_NAME;
}

function ownerOf(node) {
  let found = null;
  for (let n = node; n; n = n.parentNode) if (n.nodeType === 1 && isCardHost(n)) found = n;
  return found;
}

function instanceData(el) {
  const instance = el.__instance;
  const props = instance && instance.props;
  return (props && props.data) || null;
}

function extractVideoId(owner) {
  try {
    const data = instanceData(owner);
    if (owner.nodeName === WRAPPER_NAME) {
      const primary = data && data.primaryRenderer;
      if (primary && primary.tileRenderer) return extractAiVideoId(primary.tileRenderer);
      if (primary && primary.lockupViewModel) return extractAiVideoId(primary.lockupViewModel);
      const inner = owner.querySelector(INNER_CARD_SELECTOR);
      return inner ? extractVideoId(inner) : null;
    }
    return extractAiVideoId(data);
  } catch { return null; }
}

function ownersIn(scope) {
  const nodes = scope.querySelectorAll(CARD_SELECTOR);
  const owners = [];
  for (let i = 0; i < nodes.length; i++) {
    let wrapped = false;
    for (let n = nodes[i].parentNode; n; n = n.parentNode) {
      if (n.nodeName === WRAPPER_NAME) { wrapped = true; break; }
    }
    if (!wrapped) owners.push(nodes[i]);
  }
  return owners;
}

function newRecord() { return { id: null, result: null, pendingId: null, pendingGen: -1, badged: false }; }

function markCard(owner, rec) {
  if (rec.badged) return;
  rec.badged = true;
  markedCards.add(owner);
  owner.setAttribute(BADGE_ATTR, window.getComputedStyle(owner).position === 'static' ? 'static' : '');
}

function unmarkCard(owner, rec) {
  if (!rec.badged) return;
  rec.badged = false;
  markedCards.delete(owner);
  owner.removeAttribute(BADGE_ATTR);
}

function applyResult(owner, rec) {
  const result = rec.result;
  if (result && result.status === 'ai' && result.expiresAt > Date.now()) markCard(owner, rec);
  else unmarkCard(owner, rec);
}

function onResult(owner, id, gen, result) {
  const rec = records.get(owner);
  if (rec && rec.pendingId === id && rec.pendingGen === gen) rec.pendingId = null;
  if (result.status !== 'unknown') keepAnswer(id, result.status === 'ai');
  if (!rec || gen !== generation || !enabled || !owner.isConnected) return;
  if (extractVideoId(owner) !== id) { scheduleSweep(owner); return; }
  rec.id = id;
  rec.result = result;
  applyResult(owner, rec);
  // A lookup that failed is asked again once it may be: on a still screen no
  // change of the page would bring the card up again.
  // (One with no time at all was refused for its id: not again.)
  if (result.status === 'unknown' && result.expiresAt > 0) {
    setTimeout(() => { if (owner.isConnected) scheduleSweep(owner); }, Math.max(0, result.expiresAt - Date.now()) + 50);
  }
}

function request(owner, rec, id) {
  const gen = generation;
  rec.pendingId = id;
  rec.pendingGen = gen;
  getAiLabel(id).then((result) => { onResult(owner, id, gen, result); });
}

function processCard(owner) {
  let rec = records.get(owner);
  if (!rec) { rec = newRecord(); records.set(owner, rec); }
  const id = extractVideoId(owner);
  if (id !== rec.id) {
    rec.id = id;
    rec.result = null;
    unmarkCard(owner, rec);
  }
  if (id === null) return;
  if (rec.result) {
    if (rec.result.expiresAt > Date.now()) { applyResult(owner, rec); return; }
    rec.result = null;
    unmarkCard(owner, rec);
  }
  if (rec.pendingId === id && rec.pendingGen === generation) return;
  // Answered within the last week: not asked again.
  rec.result = keptAnswer(id);
  if (rec.result) { applyResult(owner, rec); return; }
  request(owner, rec, id);
}

function observeCard(owner) {
  if (!cardObserver || observedCards.has(owner)) return;
  cardObserver.observe(owner, { attributes: true, attributeFilter: CARD_ATTRIBUTES, characterData: true, subtree: true });
  observedCards.add(owner);
}

function runSweep() {
  sweepTimer = null;
  if (!enabled) return;
  const pause = NAV_PAUSE_MS - (Date.now() - lastNavAt);
  if (pause > 0) {
    // What was asked for stays asked for (the dirty cards, the full sweep).
    sweepTimer = setTimeout(runSweep, pause);
    return;
  }
  const full = fullSweepPending;
  fullSweepPending = false;
  let owners;
  if (full) { dirtyCards.clear(); owners = ownersIn(document); pruneDetached(); }
  else {
    owners = [];
    dirtyCards.forEach((owner) => { if (owner.isConnected) owners.push(owner); });
    dirtyCards.clear();
  }
  for (let i = 0; i < owners.length; i++) { observeCard(owners[i]); processCard(owners[i]); }
}

function scheduleSweep(owner, delay) {
  if (!enabled) return;
  if (owner) dirtyCards.add(owner);
  else fullSweepPending = true;
  if (sweepTimer === null) sweepTimer = setTimeout(runSweep, delay === undefined ? SWEEP_DELAY_MS : delay);
}

function touchesCards(node) {
  return node.nodeType === 1 && (isCardHost(node) || node.querySelector(CARD_SELECTOR) !== null);
}

function onRootMutations(mutations) {
  for (let i = 0; i < mutations.length; i++) {
    const mutation = mutations[i];
    if (mutation.type !== 'childList') continue;
    for (let j = 0; j < mutation.addedNodes.length; j++) {
      if (touchesCards(mutation.addedNodes[j])) { scheduleSweep(null); return; }
    }
    for (let j = 0; j < mutation.removedNodes.length; j++) {
      if (touchesCards(mutation.removedNodes[j])) { scheduleSweep(null); return; }
    }
  }
}

/**
 * A card shown for another video by now has the badge of that one at once, as
 * far as it is known: the sweep, which asks for it, waits for the arrow keys to
 * rest, and until then the badge of the video before would stand on it.
 */
function followCard(owner) {
  const rec = records.get(owner);
  const id = rec && extractVideoId(owner);
  if (!rec || id === rec.id) return;
  rec.id = id;
  rec.result = id && keptAnswer(id);
  applyResult(owner, rec);
}

function onCardMutations(mutations) {
  let last = null;
  for (let i = 0; i < mutations.length; i++) {
    const mutation = mutations[i];
    const target = mutation.type === 'characterData' ? mutation.target.parentNode : mutation.target;
    // The tile's time, which the preview countdown writes every second: not
    // a card shown for another video (its title changes then).
    if (mutation.type === 'characterData' && target && target.matches && target.matches(TIME_BADGE)) continue;
    const owner = target && ownerOf(target);
    // A card's changes come in a row.
    if (!owner || owner === last) continue;
    last = owner;
    followCard(owner);
    scheduleSweep(owner);
  }
}

function clearBadges() {
  markedCards.forEach((owner) => {
    const rec = records.get(owner);
    if (rec) unmarkCard(owner, rec);
  });
}

function pruneDetached() {
  markedCards.forEach((owner) => {
    if (owner.isConnected) return;
    const rec = records.get(owner);
    if (rec) unmarkCard(owner, rec);
    else markedCards.delete(owner);
  });
}

function teardown() {
  generation++;
  cancelAiLabelRequests();
  clearTimeout(sweepTimer);
  sweepTimer = null;
  fullSweepPending = false;
  dirtyCards.clear();
  clearBadges();
  if (rootObserver) rootObserver.disconnect();
  if (cardObserver) cardObserver.disconnect();
  observedCards = new WeakSet();
}

function refresh() {
  if (!document.body) return;
  const mode = configRead('aiVideos');
  const next = mode === 'mark' || (mode === 'remove' && !!configRead('enableAdBlock'));
  if (next === enabled) { if (enabled) scheduleSweep(null); return; }
  teardown();
  enabled = next;
  if (!enabled || typeof MutationObserver !== 'function') return;
  if (!rootObserver) rootObserver = new MutationObserver(onRootMutations);
  if (!cardObserver) cardObserver = new MutationObserver(onCardMutations);
  rootObserver.observe(document.body, { childList: true, subtree: true });
  scheduleSweep(null, 0);
}

export function initAiContentFilter() {
  if (initialized) return;
  initialized = true;
  configAddChangeListener('aiVideos', refresh);
  configAddChangeListener('enableAdBlock', refresh);
  // Arrow keys: one timestamp, read by the sweep.
  document.addEventListener('keydown', (evt) => {
    if (!enabled || evt.keyCode < 37 || evt.keyCode > 40) return;
    lastNavAt = Date.now();
    // The lookups already queued wait too, not only the next sweep's.
    holdLookups(lastNavAt + NAV_PAUSE_MS);
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(resumeLookups, NAV_PAUSE_MS);
  }, true);
  if (document.body) refresh();
  else document.addEventListener('DOMContentLoaded', refresh);
}
