/**
 * Keeps YouTube's own caption style, and changes the subtitles YouTube's player
 * reads (Whole Sentences, Subtitle Delay) or draws (Subtitle Position).
 *
 * YouTube keeps the style in localStorage (yt-player-caption-display-settings:
 * { data, expiration, creation }) and loses it when the record runs out or
 * localStorage is emptied. So its expiration is moved a year on, and a lost
 * record is written back from a copy in the settings (captionStyleBackup). From
 * TizenTube (reisxd/TizenTube#608).
 *
 * Subtitle Position is a class on <html>, so a caption window YouTube draws
 * again keeps it. The rule moves each window, not the 0 px high caption area: a
 * transform there would make it the box the windows are placed in.
 */
import { configRead, configWrite, configAddChangeListener, configFlush, subtitleDelayMs, configRestorePending } from './config.js';
import { bySentences } from './caption-sentences.js';
import { isLiveStream, SELECTORS } from './utils.js';

const CAPTION_KEYS = ['yt-player-caption-display-settings'];
const BACKUP_KEY = 'captionStyleBackup';
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
// Moved on again only this close to running out, so nothing is written on most starts.
const RENEW_BEFORE_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_CHECK_GAP_MS = 5000;

let lastCheck = 0;
// Records missing at the first look (localStorage emptied). One that shows up
// before the settings are restored is YouTube's default: it is not copied, and
// the restored copy is written over it.
// toWriteBack holds those copies until localStorage takes them, each with the
// record it replaces (`over`): one changed since is the viewer's, and stays.
const missingAtStart = new Set();
const toWriteBack = {};
let firstLook = true;

/** The stored record, parsed; null when it is not one of YouTube's. */
function readRecord(raw) {
  try {
    const record = JSON.parse(raw);
    if (!record || typeof record !== 'object' || typeof record.data !== 'string') return null;
    return record;
  } catch { return null; }
}

function keepCaptionStyle() {
  lastCheck = Date.now();
  let storage;
  try { storage = window.localStorage; } catch { return; }
  if (!storage) return;
  const stored = configRead(BACKUP_KEY);
  const backups = Object.assign({}, stored && typeof stored === 'object' ? stored : {});
  let changed = false;
  const now = Date.now();
  const pending = configRestorePending();
  for (const key of CAPTION_KEYS) {
    try {
      const raw = storage.getItem(key);
      if (firstLook && !raw) missingAtStart.add(key);
      const back = toWriteBack[key];
      if (back && raw !== back.over) {
        // Changed since the copy came back: the viewer's, not the default.
        delete toWriteBack[key];
      } else if (back) {
        storage.setItem(key, JSON.stringify({ data: back.data, expiration: now + ONE_YEAR_MS, creation: now }));
        delete toWriteBack[key];
        continue;
      }
      if (raw) {
        const record = readRecord(raw);
        if (!record) continue;
        if (pending && missingAtStart.has(key)) continue;
        if (backups[key] !== record.data) { backups[key] = record.data; changed = true; }
        if (!(Number(record.expiration) - now > RENEW_BEFORE_MS)) {
          storage.setItem(key, JSON.stringify({ data: record.data, expiration: now + ONE_YEAR_MS, creation: Number(record.creation) || now }));
        }
      } else if (typeof backups[key] === 'string') {
        storage.setItem(key, JSON.stringify({ data: backups[key], expiration: now + ONE_YEAR_MS, creation: now }));
        console.info('[CaptionStyle] Restored', key);
      }
    } catch { /* storage refused: the next look */ }
  }
  firstLook = false;
  if (changed) configWrite(BACKUP_KEY, backups);
}

const POSITION_CLASSES = { raised: 'foxtended-subs-raised', high: 'foxtended-subs-high' };
const STYLE_ID = 'foxtended-subtitle-position';

function injectPositionStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent =
    `html.${POSITION_CLASSES.raised} .ytp-caption-window-container .caption-window { transform: translateY(-8vh) !important; }\n` +
    `html.${POSITION_CLASSES.high} .ytp-caption-window-container .caption-window { transform: translateY(-16vh) !important; }`;
  (document.head || document.documentElement).appendChild(style);
}

function applySubtitlePosition() {
  const mode = configRead('subtitlePosition');
  const root = document.documentElement;
  for (const name of Object.keys(POSITION_CLASSES)) {
    if (name === mode) root.classList.add(POSITION_CLASSES[name]);
    else root.classList.remove(POSITION_CLASSES[name]);
  }
  if (POSITION_CLASSES[mode]) injectPositionStyle();
}

/*
 * Subtitle Delay: shows the subtitles earlier or later. YouTube parses a track
 * ("json3": wireMagic pb3, events with tStartMs) with JSON.parse, so each
 * event's start is moved there, before the player sees it; it applies from the
 * next track loaded on. From MickLesk's fork (subtitle-offset.ts).
 */
function shiftCaptions(track, delayMs) {
  if (!track || track.wireMagic !== 'pb3' || !Array.isArray(track.events) || !delayMs) return 0;
  let moved = 0;
  for (const event of track.events) {
    if (!event || typeof event !== 'object' || typeof event.tStartMs !== 'number') continue;
    const start = event.tStartMs + delayMs;
    if (start < 0) cutAtZero(event, start);
    event.tStartMs = Math.max(0, start);
    moved++;
  }
  return moved;
}

/**
 * Cuts off the part before 0 of an event moved to `start`. Its words and its
 * length count from its start, so they change with it.
 */
function cutAtZero(event, start) {
  if (Array.isArray(event.segs)) {
    for (const word of event.segs) {
      if (word && word.tOffsetMs > 0) word.tOffsetMs = Math.max(0, word.tOffsetMs + start);
    }
  }
  // No length given, or 0, which is none to the player: it stays so.
  if (!(event.dDurationMs > 0)) return;
  event.dDurationMs += start;
  if (event.dDurationMs > 0) return;
  // Over by then: no words, and 1 ms, as the player shows an event of length 0
  // for seconds. The empty list stays: a line without one is an error to the
  // player, and the video then has no subtitles.
  event.dDurationMs = 1;
  event.segs = [];
}

/** YouTube's own size of the subtitles' letters: 1 is the normal one, 2 the largest. */
function letterSize() {
  try {
    const style = JSON.parse(readRecord(window.localStorage.getItem(CAPTION_KEYS[0])).data);
    return 1 + Math.max(-2, Math.min(4, Number(style.fontSizeIncrement) || 0)) / 4;
  } catch { return 1; }
}

/** The subtitles of a live stream come in pieces that end within a sentence. */
function isLive() {
  const video = document.querySelector('video');
  return !!video && isLiveStream(document.getElementById(SELECTORS.PLAYER_ID), video) === true;
}

// Kept current: read on every JSON.parse the app makes.
let delayMs = 0;
let sentences = false;

function installTrackHook() {
  const original = JSON.parse;
  JSON.parse = function (text, reviver) {
    const out = original.call(this, text, reviver);
    // Changes caption tracks only (wireMagic): everything else YouTube parses
    // costs a property read.
    if ((sentences || delayMs) && out && out.wireMagic === 'pb3') {
      try {
        if (sentences && !isLive()) bySentences(out, letterSize());
      } catch { /* the track as it came */ }
      try { shiftCaptions(out, delayMs); } catch { /* the track as it came */ }
    }
    return out;
  };
}

if (typeof window !== 'undefined') {
  delayMs = subtitleDelayMs(configRead('subtitleDelay'));
  configAddChangeListener('subtitleDelay', ({ detail }) => { delayMs = subtitleDelayMs(detail.newValue); });
  sentences = configRead('subtitleSentences');
  configAddChangeListener('subtitleSentences', ({ detail }) => { sentences = detail.newValue; });
  installTrackHook();
  keepCaptionStyle();
  window.addEventListener('foxtended-page-update', () => {
    if (Date.now() - lastCheck >= MIN_CHECK_GAP_MS) keepCaptionStyle();
  });
  // config.js has written its waiting changes on this event already: a style copied
  // now is written at once, before the TV suspends the app.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    keepCaptionStyle();
    configFlush();
  });
  // The settings came back (config-backup.js) after the look above: their copy
  // is written over the default YouTube put there since.
  configAddChangeListener(BACKUP_KEY, (evt) => {
    const copy = evt.detail.newValue;
    if (configRestorePending() && copy && typeof copy === 'object') {
      for (const key of missingAtStart) {
        if (typeof copy[key] !== 'string') continue;
        let over = null;
        try { over = window.localStorage.getItem(key); } catch { /* no storage */ }
        toWriteBack[key] = { data: copy[key], over };
      }
    }
    keepCaptionStyle();
  });
  applySubtitlePosition();
  configAddChangeListener('subtitlePosition', applySubtitlePosition);
}
