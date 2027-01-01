/**
 * Subtitles: YouTube's own caption style is kept, and a position of our own.
 *
 * KEEPING THE STYLE
 *   YouTube TV keeps the caption style chosen in its settings (font, size,
 *   colours, background) in localStorage as yt-player-caption-display-settings,
 *   a record of { data, expiration, creation } that runs out at its
 *   expiration (TizenTube's users saw it go after about a month); then, and
 *   whenever localStorage is emptied, the style went back to YouTube's
 *   default. Here the record's expiration is moved a year on, before
 *   YouTube reads it, and its data is copied to the settings
 *   (captionStyleBackup); a record that is gone is written back from the copy.
 *   After localStorage was emptied, the copy that comes back with the settings
 *   (config-backup.js) is written over the default YouTube put there meanwhile.
 *   Looked at when the app starts, when the page changes (at most every 5 s,
 *   so a style changed in YouTube's settings is copied once they are left) and
 *   when the app goes to the background. No setting. From TizenTube
 *   (reisxd/TizenTube#608), as VacuumTube's and TizenTube's users asked for.
 *
 * SUBTITLE POSITION (Player)
 *   Default leaves the subtitles where YouTube puts them; Higher and Highest
 *   lift the caption windows, for a TV or soundbar that covers the bottom of
 *   the picture, or text burnt into the video. A class on <html>, read by a
 *   static rule, so a caption window YouTube draws again keeps it. The rule
 *   moves each window, not the caption area: on the TV the area is static and
 *   0 px high, and a transform on it makes it the box the windows are placed
 *   in (bottom: 5%), which put them above the top of the screen.
 */
import { configRead, configWrite, configAddChangeListener, configFlush, subtitleDelayMs, configRestorePending } from './config.js';

const CAPTION_KEYS = ['yt-player-caption-display-settings'];
const BACKUP_KEY = 'captionStyleBackup';
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
// Moved on again only this close to running out, so nothing is written on most starts.
const RENEW_BEFORE_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_CHECK_GAP_MS = 5000;

let lastCheck = 0;
// Records not there at the first look (localStorage emptied). One that shows
// up before the settings come back from their copy is YouTube's default: it is
// not copied, and the restored copy is written over it (toWriteBack: until
// localStorage takes it, before anything is copied from the record). Each
// with the record it is to replace (over: YouTube's default, or none): once
// that record changed (a style the viewer picked since), it stays instead.
const missingAtStart = new Set();
const toWriteBack = {};
let firstLook = true;

/** The record's data as a string, or null when the record is not one of YouTube's. */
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
 * SUBTITLE DELAY (Player)
 *   Subtitles shown earlier or later than the video says, for a track out of
 *   step with the sound (a reupload, a dub). YouTube loads a track as JSON
 *   ("json3": wireMagic pb3, events with tStartMs) and parses it with
 *   JSON.parse, so each event's start is moved before the player sees it.
 *   Applies to the next track loaded (subtitles turned off and on, another
 *   video). From MickLesk's fork (subtitle-offset.ts).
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
 * An event moved to `start`, before 0: the part before 0 is cut off. Its words
 * and its end, which count from its start, move as much as the others'.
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
  // Over by then: no words, and 1 ms, as with 0 the player shows a line for 5 s
  // and a window for the whole video. The empty list stays: a line without one
  // is an error to the player, and the video has no subtitles then.
  event.dDurationMs = 1;
  event.segs = [];
}

// Kept current: read on every JSON.parse the app makes.
let delayMs = 0;

function installDelayHook() {
  const original = JSON.parse;
  JSON.parse = function (text, reviver) {
    const out = original.call(this, text, reviver);
    // With a delay set, a caption track only (shiftCaptions checks wireMagic
    // on the parsed object, wherever the text had it): everything else
    // YouTube parses goes through with a property read.
    if (delayMs) {
      try { shiftCaptions(out, delayMs); } catch { /* the track as it came */ }
    }
    return out;
  };
}

if (typeof window !== 'undefined') {
  delayMs = subtitleDelayMs(configRead('subtitleDelay'));
  configAddChangeListener('subtitleDelay', ({ detail }) => { delayMs = subtitleDelayMs(detail.newValue); });
  installDelayHook();
  keepCaptionStyle();
  window.addEventListener('foxtended-page-update', () => {
    if (Date.now() - lastCheck >= MIN_CHECK_GAP_MS) keepCaptionStyle();
  });
  // config.js writes its waiting changes on this event before this listener
  // runs: a style copied now is written at once too, before the TV suspends the app.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    keepCaptionStyle();
    configFlush();
  });
  // A copy that came back with the settings (config-backup.js) after the look
  // above: written over a record YouTube put there since (its default).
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
