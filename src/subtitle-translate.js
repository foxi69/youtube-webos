import { configRead } from './config.js';
import { originalAudioTrackId } from './adblock.js';
import { showNotification } from './notifications.js';
import { SELECTORS, SYNTHETIC_KEY_FLAG, getVideo, isShortsPage, isWatchAddress, isWatchPage, openVideoId, videoIdOf } from './utils.js';
import { isSearchOverVideo } from './search-over-video.js';
import { listedTrack, originalInstead, translatedFrom, translationsRefused } from './translated-tracks.js';

/**
 * Auto-translated subtitles in a language of the viewer's choosing.
 *
 * The TV page's /player response lists only a few of the languages YouTube
 * translates to, and on many videos no translated track at all. YouTube
 * translates any translatable track when the request for it carries
 * `&tlang=<code>`, so two edits to the response are enough:
 *
 * - the chosen language goes to the top of `translationLanguages`, and speech
 *   recognition tracks are marked as translatable;
 * - a video with no track in that language gets one: another track's baseUrl
 *   with `tlang` set. It is registered on every audio track, as the captions
 *   menu is built from `captionTrackIndices`.
 *
 * Ported and generalised from the forks of DavidVodus (English), relianceai
 * (Serbian) and ZUI-WebOS (Turkish).
 */

export const subtitleTranslateLanguages = {
  off: 'Off',
  hu: 'Magyar (Hungarian)',
  en: 'English',
  de: 'Deutsch (German)',
  es: 'Español (Spanish)',
  fr: 'Français (French)',
  it: 'Italiano (Italian)',
  pt: 'Português (Portuguese)',
  ca: 'Català (Catalan)',
  nl: 'Nederlands (Dutch)',
  pl: 'Polski (Polish)',
  cs: 'Čeština (Czech)',
  sk: 'Slovenčina (Slovak)',
  ro: 'Română (Romanian)',
  hr: 'Hrvatski (Croatian)',
  sr: 'Српски (Serbian)',
  sl: 'Slovenščina (Slovenian)',
  bg: 'Български (Bulgarian)',
  el: 'Ελληνικά (Greek)',
  tr: 'Türkçe (Turkish)',
  uk: 'Українська (Ukrainian)',
  ru: 'Русский (Russian)',
  sv: 'Svenska (Swedish)',
  da: 'Dansk (Danish)',
  fi: 'Suomi (Finnish)',
  no: 'Norsk (Norwegian)',
  et: 'Eesti (Estonian)',
  lv: 'Latviešu (Latvian)',
  lt: 'Lietuvių (Lithuanian)',
  ar: 'العربية (Arabic)',
  iw: 'עברית (Hebrew)',
  fa: 'فارسی (Persian)',
  ur: 'اردو (Urdu)',
  hi: 'हिन्दी (Hindi)',
  bn: 'বাংলা (Bengali)',
  ta: 'தமிழ் (Tamil)',
  te: 'తెలుగు (Telugu)',
  id: 'Bahasa Indonesia',
  ms: 'Bahasa Melayu (Malay)',
  fil: 'Filipino',
  vi: 'Tiếng Việt (Vietnamese)',
  th: 'ไทย (Thai)',
  ja: '日本語 (Japanese)',
  ko: '한국어 (Korean)',
  'zh-Hans': '中文 简体 (Chinese, Simplified)',
  'zh-Hant': '中文 繁體 (Chinese, Traditional)',
  sw: 'Kiswahili (Swahili)',
  af: 'Afrikaans'
};

const LOG_PREFIX = '[SubtitleTranslate]';
const DEBUG = false;

/** Display name for the injected entries, in the language itself. */
function nativeName(code) {
  const label = subtitleTranslateLanguages[code] || code;
  const paren = label.indexOf(' (');
  return paren === -1 ? label : label.slice(0, paren);
}

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// The other codes a video's own track or sound, or the TV, can have for one of the languages above. Not a plain `zh`: that can be either script.
const ALIASES = {
  'zh-hans': /^zh-(?:hans-.*|cn|sg)$/, 'zh-hant': /^zh-(?:hant-.*|tw|hk|mo)$/, no: /^n[bn](?:-|$)/, iw: /^he(?:-|$)/, fil: /^tl(?:-|$)/
};

/** `en` matches `en`, `en-GB`, `en-US`...; `zh-Hans` its aliases, never `zh-Hant`. */
function sameLanguage(code, target) {
  if (typeof code !== 'string') return false;
  const a = code.toLowerCase();
  const b = target.toLowerCase();
  return a === b || (b.indexOf('-') === -1 && a.split('-')[0] === b) || (ALIASES[b] ? ALIASES[b].test(a) : false);
}

/** A language code as the list above has it (`zh-tw`: `zh-hant`), or as it is. */
export function listedCode(tag) {
  return Object.keys(ALIASES).find((code) => ALIASES[code].test(tag)) || tag;
}

/** A name in the shape YouTube uses here: `{ simpleText }` or `{ runs }`. */
function makeName(template, text) {
  if (isObject(template) && Array.isArray(template.runs)) return { runs: [{ text }] };
  return { simpleText: text };
}

function withTlang(baseUrl, code) {
  if (typeof baseUrl !== 'string') return null;
  try {
    const url = new URL(baseUrl, document.location.href);
    url.searchParams.set('tlang', code);
    return url.toString();
  } catch {
    // URL with no usable constructor (very old engines): append by hand.
    if (/[?&]tlang=/.test(baseUrl)) return baseUrl.replace(/([?&]tlang=)[^&]*/, '$1' + encodeURIComponent(code));
    return baseUrl + (baseUrl.indexOf('?') === -1 ? '?' : '&') + 'tlang=' + encodeURIComponent(code);
  }
}

function addTranslationLanguage(renderer, code) {
  const list = renderer.translationLanguages;
  // No list: nothing here is translatable, and an entry would do nothing.
  if (!Array.isArray(list) || list.length === 0) return;

  let index = -1;
  for (let i = 0; i < list.length; i++) {
    if (isObject(list[i]) && list[i].languageCode === code) { index = i; break; }
  }

  let entry;
  if (index === -1) {
    entry = { languageCode: code, languageName: makeName(isObject(list[0]) ? list[0].languageName : null, nativeName(code)) };
  } else {
    entry = list.splice(index, 1)[0];
  }
  list.unshift(entry);
}

/**
 * The caption tracks that fit the sound the video starts with (startSound). A
 * dubbed video has a speech recognition track for each of its sounds, which the
 * player offers with that sound only (captionTrackIndices).
 */
function tracksForSound(renderer, sound) {
  const tracks = renderer.captionTracks;
  const own = sound.captionTrackIndices;
  // One sound, or nothing said about this one: every track fits.
  if (!Array.isArray(tracks) || !Array.isArray(own) || own.length === 0 || renderer.audioTracks.length < 2) return tracks;
  return tracks.filter((t, i) => !t || t.kind !== 'asr' || own.indexOf(i) !== -1);
}

function addTranslatedTrack(renderer, code, sound, spoken) {
  const tracks = renderer.captionTracks;
  if (!Array.isArray(tracks) || tracks.length === 0) return;
  const fitting = tracksForSound(renderer, sound);
  if (pickTrack(fitting, code)) return; // already offered

  // The source: a human-made track in the language spoken, else in English,
  // else the first. Speech recognition last: its errors get translated too.
  const speech = spoken ? listedCode(spoken.split('-')[0]) : 'en';
  let source = null;
  let best = 4;
  for (const t of fitting) {
    if (!isObject(t) || typeof t.baseUrl !== 'string' || t.isTranslatable === false) continue;
    const rank = t.kind === 'asr' ? 3 : sameLanguage(t.languageCode, speech) ? 0 : sameLanguage(t.languageCode, 'en') ? 1 : 2;
    if (rank < best) { source = t; best = rank; }
  }
  if (!source) return;

  const baseUrl = withTlang(source.baseUrl, code);
  if (!baseUrl) return;

  const label = `${nativeName(code)} (auto-translated)`;
  // A new track, not a copy of the source, whose other fields would be wrong
  // here (rtl, kind: 'asr'). Its own vssId and languageCode keep the menu from
  // folding it into the source. The id is the one YouTube's statistics give a
  // translation, and says what it is made from (translatedFrom).
  const newIndex = tracks.push({
    baseUrl,
    name: makeName(source.name, label),
    vssId: `t${source.vssId}.${code}`,
    languageCode: code,
    isTranslatable: false,
    trackName: label
  }) - 1;

  const audioTracks = renderer.audioTracks;
  if (Array.isArray(audioTracks)) {
    for (const at of audioTracks) {
      if (isObject(at) && Array.isArray(at.captionTrackIndices) && at.captionTrackIndices.indexOf(newIndex) === -1) {
        at.captionTrackIndices.push(newIndex);
      }
    }
  }
  if (DEBUG) console.info(LOG_PREFIX, 'Added translated track', code, 'from', source.languageCode);
}

function patchRenderer(renderer, code, sound, spoken) {
  const tracks = renderer.captionTracks;
  if (Array.isArray(tracks)) {
    for (const t of tracks) {
      // ASR tracks are always translatable server side; the TV client
      // sometimes omits the flag, which hides the Auto-translate menu.
      if (isObject(t) && t.kind === 'asr' && t.isTranslatable !== true) t.isTranslatable = true;
    }
  }
  addTranslationLanguage(renderer, code);
  addTranslatedTrack(renderer, code, sound, spoken);
}

/**
 * The track to turn on for `code`: a human-made one first, then YouTube's own
 * speech recognition in that language. The translated track added above is
 * found here too.
 */
export function pickTrack(list, code) {
  if (!Array.isArray(list)) return null;
  let asr = null;
  for (const t of list) {
    if (!isObject(t) || isObject(t.translationLanguage) || !sameLanguage(t.languageCode, code)) continue;
    if (t.kind !== 'asr') return t;
    if (!asr) asr = t;
  }
  return asr;
}

/**
 * The sound the video starts with: the captions' entry of the default audio
 * track; with Prefer Original Audio over Dubbed, of the original one in
 * `holder` (the response the renderer is in), or its id alone when the captions
 * do not list it. {} when nothing is said.
 */
function startSound(renderer, holder) {
  const sounds = Array.isArray(renderer.audioTracks) ? renderer.audioTracks : [];
  const original = configRead('forceOriginalAudio') ? originalAudioTrackId(holder) : null;
  const sound = original
    ? sounds.filter((at) => isObject(at) && at.audioTrackId === original)[0] || { audioTrackId: original }
    : sounds[typeof renderer.defaultAudioTrackIndex === 'number' ? renderer.defaultAudioTrackIndex : 0];
  return isObject(sound) ? sound : {};
}

/**
 * The language the video starts speaking (`at`: from startSound). Its sound's id
 * says it ("en-US.4" the original, "de.3" a dub), else YouTube's speech
 * recognition track, when there is only one sound. Null when neither says.
 */
function spokenLanguage(renderer, holder, at) {
  const id = typeof at.audioTrackId === 'string' ? at.audioTrackId : '';
  const tracks = renderer.audioTracks;
  const dot = id.lastIndexOf('.');
  if (dot > 0) return id.slice(0, dot);
  // With several sounds (in the captions or the formats) and no ids, the speech
  // recognition track may be another one's, so nothing is guessed.
  if (Array.isArray(tracks) && tracks.length > 1) return null;
  const formats = holder && holder.streamingData && holder.streamingData.adaptiveFormats;
  if (Array.isArray(formats)) {
    let sound = null;
    for (const f of formats) {
      const fid = f && f.audioTrack && f.audioTrack.id;
      if (!fid) continue;
      if (sound !== null && fid !== sound) return null;
      sound = fid;
    }
  }
  if (Array.isArray(renderer.captionTracks)) {
    for (const t of renderer.captionTracks) {
      if (isObject(t) && t.kind === 'asr' && typeof t.languageCode === 'string') return t.languageCode;
    }
  }
  return null;
}

// What each video's response said: its track in the target language, for a
// player whose captions API lists none (autoEnableCaptions), and the language
// it speaks (No Subtitles in That Language).
const RESPONSE_TRACKS_MAX = 20;
const responseTracks = [];

// spoken: the language the video speaks, or null. It is compared with the
// target only at the start (isSpokenTarget), as that may change until then.
function rememberResponseTrack(videoId, track, spoken) {
  if (typeof videoId !== 'string' || !videoId) return;
  for (let i = 0; i < responseTracks.length; i++) {
    if (responseTracks[i].videoId === videoId) { responseTracks.splice(i, 1); break; }
  }
  if (!track && !spoken) return;
  responseTracks.push(track
    ? { videoId, spoken, languageCode: track.languageCode, kind: track.kind, vssId: track.vssId }
    : { videoId, spoken });
  if (responseTracks.length > RESPONSE_TRACKS_MAX) responseTracks.shift();
}

function responseTrack(videoId) {
  for (let i = 0; i < responseTracks.length; i++) {
    if (responseTracks[i].videoId === videoId && responseTracks[i].languageCode) return responseTracks[i];
  }
  return null;
}

// The vss id of the track to start with while YouTube refuses translations: the
// one this video's translation is made from. Null when the player lists a track
// of the video's own in the language (which may have changed since the
// response), as that is never refused.
function originalToStart(player, videoId, code) {
  if (!translationsRefused()) return null;
  const own = pickTrack(captionsOption(player, 'tracklist'), code);
  return own && !translatedFrom(own) ? null : translatedFrom(responseTrack(videoId));
}

// Whether the video speaks the target language, with No Subtitles in That
// Language on. Asked at each start: YouTube reuses the response of a video
// opened again.
function isSpokenTarget(videoId) {
  const code = currentTarget();
  if (!code || !configRead('noSubtitlesSpokenLanguage')) return false;
  for (let i = 0; i < responseTracks.length; i++) {
    if (responseTracks[i].videoId === videoId) return sameLanguage(responseTracks[i].spoken, code);
  }
  return false;
}

// code null (Auto-Translate off): only the video's language is kept, for a
// target picked before the start.
function patchResponse(res, code) {
  const containers = [res, res.playerResponse];
  for (const c of containers) {
    if (!isObject(c) || !isObject(c.captions)) continue;
    const renderer = c.captions.playerCaptionsTracklistRenderer;
    if (!isObject(renderer)) continue;
    const sound = startSound(renderer, c);
    const language = spokenLanguage(renderer, c, sound);
    if (!code) {
      if (isObject(c.videoDetails)) rememberResponseTrack(c.videoDetails.videoId, null, language);
      continue;
    }
    const spoken = configRead('noSubtitlesSpokenLanguage') && sameLanguage(language, code);
    patchRenderer(renderer, code, sound, language);
    const target = pickTrack(tracksForSound(renderer, sound), code);
    const videoId = isObject(c.videoDetails) ? c.videoDetails.videoId : null;
    if (videoId) rememberResponseTrack(videoId, target, language);
    if (configRead('subtitlesAtStart') === 'translated') {
      const original = translationsRefused() ? translatedFrom(target) : null;
      const start = original ? renderer.captionTracks.find((t) => isObject(t) && t.vssId === original) : target;
      startWith(renderer, isOpenedVideo(videoId) && !spoken ? start : null);
    }
  }
}

/**
 * The video opened on the watch page, not a tile preview, a Short or the video
 * loading behind "Who's watching": those must not start with subtitles.
 */
function isOpenedVideo(videoId) {
  if (typeof videoId !== 'string' || !videoId || isShortsPage()) return false;
  if (document.body && /ACCOUNT_SELECTOR/.test(document.body.className)) return false;
  // A playlist's address can name no video: the one that loads is its first.
  return isWatchAddress(location.hash) && (videoIdOf(location.hash) || videoId) === videoId;
}

// The player's own memory of subtitles being on, which it sets once any track
// is on. Without it even a default track stays off until YouTube's app decides
// a second later.
const CAPTIONS_REMEMBERED_KEY = 'yt-html5-player-modules::subtitlesModuleData::module-enabled';

/**
 * Subtitles When a Video Starts: Translated. The opened video's target track
 * becomes its default, on from the start, so the subtitles are there from the
 * first line. With no target, YouTube's own default goes and subtitles start
 * off (autoEnableCaptions then turns on a track in the language, if any).
 */
function startWith(renderer, target) {
  const index = target && Array.isArray(renderer.captionTracks) ? renderer.captionTracks.indexOf(target) : -1;
  if (!Array.isArray(renderer.audioTracks)) return;
  for (const at of renderer.audioTracks) {
    if (!isObject(at)) continue;
    if (index >= 0) {
      at.defaultCaptionTrackIndex = index;
      at.captionsInitialState = 'CAPTIONS_INITIAL_STATE_ON_REQUIRED';
    } else {
      delete at.defaultCaptionTrackIndex;
      at.captionsInitialState = 'CAPTIONS_INITIAL_STATE_OFF_RECOMMENDED';
    }
  }
  if (index >= 0) {
    try {
      localStorage.setItem(CAPTIONS_REMEMBERED_KEY, 'true');
    } catch { /* the app's decision turns it on a second later */ }
  }
}

export function currentTarget() {
  const code = configRead('subtitleTranslateLang');
  return code && code !== 'off' && subtitleTranslateLanguages[code] ? code : null;
}

// Installed once and gated inside, like force-codec.js: taking a JSON.parse
// wrapper off would drop the ones other modules put over it.
const origParse = JSON.parse;
JSON.parse = function (text, reviver) {
  const out = origParse.call(this, text, reviver);
  // A /player response is long; YouTube parses small texts all the time.
  if (typeof text !== 'string' || text.length < 1000 || !out || typeof out !== 'object') return out;
  if (!out.captions && !(out.playerResponse && out.playerResponse.captions)) return out;
  try {
    patchResponse(out, currentTarget());
  } catch (err) {
    // Never let a caption edge case break playback.
    console.warn(LOG_PREFIX, 'Failed to patch captions:', err);
  }
  return out;
};

/**
 * Subtitles When a Video Starts: Translated. As a video starts, turns subtitles
 * on in the chosen language through the player's own API: the video's own
 * track, or else the translated one added above.
 *
 * Every track switch is a request, and YouTube answers a burst of them with
 * HTTP 429. So there is one attempt per viewing of a video (until another one
 * plays or it is unloaded), and one more when the player drops the track within
 * a few seconds. Any key the viewer presses ends it, so their choice stays.
 */
const STATE_PLAYING = 1;
const TRACKLIST_POLL_MS = 300;
const TRACKLIST_TRIES = 10; // ~3 s for the captions module to list its tracks
const REAPPLY_WINDOW_MS = 5000;
const REAPPLY_POLL_MS = 500;
// YouTube's app sets its own start-up subtitles a second after the player's
// onPlaybackStartExternal, and would turn off a track put on before that. So
// the attempt waits for that, or, without the event, for a while after PLAYING.
const APP_DECISION_MS = 1150;
const NO_START_EVENT_MS = 2500;

// The video this viewing's one attempt was made for. Kept for the viewing only
// (newViewing), so a video watched again gets its subtitles too.
let attemptedVideoId = null;
let lastUserKeyAt = 0;
let autoTimer = null;
let startTimer = null;
let startSince = 0;
let startVideoId = null;
// The last onPlaybackStartExternal: when, and for which video.
let externalStart = { at: 0, videoId: null };
// Off: the video the app's start-up decision was checked for.
let offVideoId = null;
// The video playing now: another one starts a new viewing (see onPlaying).
let viewingVideoId = null;
const hookedPlayers = new WeakSet();

function cancelAutoEnable() {
  if (autoTimer !== null) {
    clearTimeout(autoTimer);
    autoTimer = null;
  }
}

function cancelStart() {
  if (startTimer !== null) {
    clearTimeout(startTimer);
    startTimer = null;
  }
}

/**
 * Runs the start-up handling after `delay`, unless the player shows another
 * video by then, which gets its own. A key pressed since the first call for
 * this video still ends it.
 */
function scheduleAutoEnable(delay) {
  const player = captionsPlayer();
  const videoId = player && playerVideoId(player);
  if (startTimer === null || videoId !== startVideoId) startSince = Date.now();
  startVideoId = videoId;
  clearTimeout(startTimer);
  startTimer = setTimeout(() => {
    startTimer = null;
    if (captionsPlayer() !== player || (videoId && playerVideoId(player) !== videoId)) return;
    if (configRead('subtitlesAtStart') === 'off') enforceOff(startSince);
    else autoEnableCaptions(startSince);
  }, delay);
}

/**
 * Off: YouTube's app can still turn subtitles on after a start (when YouTube
 * wants them, or they were on earlier in the session), so they are kept off for
 * a few seconds, unless a key is pressed.
 */
function enforceOff(since) {
  if (isShortsPage() || !isWatchPage()) return;
  const player = captionsPlayer();
  if (!player) return;
  const videoId = playerVideoId(player);
  if (!videoId || videoId === offVideoId) return;
  offVideoId = videoId;
  cancelAutoEnable();
  const check = () => {
    autoTimer = null;
    if (lastUserKeyAt > since || !player.isConnected || playerVideoId(player) !== videoId) return;
    const track = captionsOption(player, 'track');
    if (isObject(track) && track.languageCode) setCaptionsTrack(player, {});
    if (Date.now() - since < REAPPLY_WINDOW_MS) autoTimer = setTimeout(check, REAPPLY_POLL_MS);
  };
  check();
}

// YouTube's own track, on when the player remembers subtitles being on: with
// Off, or Translated and a language, it goes at once, unless it is the one to
// start with. Once per video, so one picked by hand stays.
let checkedVideoId = null;

function dropYouTubeTrack(player) {
  const mode = configRead('subtitlesAtStart');
  const code = mode === 'translated' ? currentTarget() : null;
  if ((mode !== 'off' && !code) || isShortsPage() || !isWatchPage()) return;
  const videoId = playerVideoId(player);
  if (!videoId || videoId === checkedVideoId) return;
  checkedVideoId = videoId;
  // A refused translation still on (its original could not go on at once): now, not after YouTube's own start-up asks for it again.
  showOriginal(player, captionsOption(player, 'track'));
  const track = captionsOption(player, 'track');
  // A video in the language itself: its own track goes too.
  const keep = code && isStartTrack(player, track, videoId, code) && !isSpokenTarget(videoId);
  if (isObject(track) && track.languageCode && !keep) setCaptionsTrack(player, {});
}

function newViewing() {
  attemptedVideoId = null;
  checkedVideoId = null;
  offVideoId = null;
}

function onPlaying() {
  const player = captionsPlayer();
  // Another video playing starts a new viewing, also of one seen before.
  const playingId = player ? playerVideoId(player) : null;
  if (playingId && playingId !== viewingVideoId) {
    viewingVideoId = playingId;
    newViewing();
  }
  if (player) dropYouTubeTrack(player);
  const mode = configRead('subtitlesAtStart');
  if (mode !== 'translated' && mode !== 'off') return;
  if (player && !hookedPlayers.has(player) && typeof player.addEventListener === 'function') {
    hookedPlayers.add(player);
    try {
      player.addEventListener('onPlaybackStartExternal', () => {
        externalStart = { at: Date.now(), videoId: playerVideoId(player) };
        scheduleAutoEnable(APP_DECISION_MS);
      });
    } catch { /* NO_START_EVENT_MS covers it */ }
  }
  // PLAYING comes just before onPlaybackStartExternal, which then sets the time.
  const sameVideo = player && externalStart.videoId === playerVideoId(player);
  const sinceStart = sameVideo ? Date.now() - externalStart.at : Infinity;
  scheduleAutoEnable(sinceStart < APP_DECISION_MS ? APP_DECISION_MS - sinceStart : NO_START_EVENT_MS);
}

function captionsPlayer() {
  const p = document.getElementById(SELECTORS.PLAYER_ID);
  return p && typeof p.getOption === 'function' && typeof p.setOption === 'function' ? p : null;
}

function playerVideoId(player) {
  try {
    const data = typeof player.getVideoData === 'function' ? player.getVideoData() : null;
    return (data && data.video_id) || null;
  } catch {
    return null;
  }
}

function captionsOption(player, name) {
  try {
    return player.getOption('captions', name);
  } catch {
    return null;
  }
}

function isTargetTrack(track, code) {
  if (!isObject(track)) return false;
  if (isObject(track.translationLanguage)) return sameLanguage(track.translationLanguage.languageCode, code);
  return sameLanguage(track.languageCode, code);
}

/** Whether `track` is the one this video starts with: in the language, or its translation's original while YouTube refuses that. */
function isStartTrack(player, track, videoId, code) {
  const original = originalToStart(player, videoId, code);
  return original ? isObject(track) && track.vss_id === original : isTargetTrack(track, code);
}

// The languages put on through the player's API, which YouTube takes for the
// viewer's picks: its Auto-translate menu recommends them, for this session.
const PICKED_LANGUAGES_KEY = 'yt-player-caption-language-preferences';

function pickedLanguages() {
  try { return sessionStorage.getItem(PICKED_LANGUAGES_KEY); } catch { return null; }
}

function setCaptionsTrack(player, track) {
  const picked = pickedLanguages();
  try {
    player.setOption('captions', 'track', track);
  } catch (err) {
    console.warn(LOG_PREFIX, 'Could not turn on subtitles:', err);
    return false;
  }
  // An original in place of its translation is no pick.
  if (translationsRefused() && pickedLanguages() !== picked) {
    if (picked === null) sessionStorage.removeItem(PICKED_LANGUAGES_KEY);
    else sessionStorage.setItem(PICKED_LANGUAGES_KEY, picked);
  }
  return true;
}

/** Watches for the player dropping the track it was just given; puts it back once. */
function watchForReset(player, videoId, code, track, appliedAt) {
  const check = () => {
    autoTimer = null;
    if (lastUserKeyAt > appliedAt || !player.isConnected || playerVideoId(player) !== videoId) return;
    if (!isStartTrack(player, captionsOption(player, 'track'), videoId, code)) {
      if (DEBUG) console.info(LOG_PREFIX, 'Subtitles were reset, re-applying once', videoId);
      setCaptionsTrack(player, originalInstead(player, track) || {});
      return;
    }
    if (Date.now() - appliedAt < REAPPLY_WINDOW_MS) autoTimer = setTimeout(check, REAPPLY_POLL_MS);
  };
  autoTimer = setTimeout(check, REAPPLY_POLL_MS);
}

function autoEnableCaptions(since) {
  // The watch page only: the tile previews on Home play in the same player, and
  // would use up the video's one attempt.
  if (configRead('subtitlesAtStart') !== 'translated' || isShortsPage() || !isWatchPage()) return;
  const code = currentTarget();
  if (!code) return;
  const player = captionsPlayer();
  if (!player) return;
  const videoId = playerVideoId(player);
  if (!videoId || videoId === attemptedVideoId) return;
  // The video speaks that language: kept off, as with Off.
  if (isSpokenTarget(videoId)) { enforceOff(since); return; }

  attemptedVideoId = videoId;
  cancelAutoEnable();
  // Already on: loading the module again could drop the line on screen.
  if (isStartTrack(player, captionsOption(player, 'track'), videoId, code)) {
    if (originalToStart(player, videoId, code)) sayRefused(videoId, true);
    return;
  }

  // The captions module loads on demand; until it has, the tracklist is empty.
  try {
    if (typeof player.loadModule === 'function') player.loadModule('captions');
  } catch { /* the tracklist poll below copes */ }

  const startedAt = since || Date.now();
  let tries = 0;
  const attempt = () => {
    autoTimer = null;
    // The viewer is already doing something with the player, or moved on.
    if (lastUserKeyAt > startedAt || !player.isConnected || playerVideoId(player) !== videoId) return;
    if (configRead('subtitlesAtStart') !== 'translated' || currentTarget() !== code) return;
    if (isStartTrack(player, captionsOption(player, 'track'), videoId, code)) return; // already on

    const original = originalToStart(player, videoId, code);
    let track = original ? listedTrack(player, original) : pickTrack(captionsOption(player, 'tracklist'), code);
    if (!track && ++tries < TRACKLIST_TRIES) {
      autoTimer = setTimeout(attempt, TRACKLIST_POLL_MS);
      return;
    }
    if (!track) {
      // No tracklist from the API: name the track the response carried.
      const known = responseTrack(videoId);
      if (!known || original) return;
      track = { languageCode: known.languageCode, kind: known.kind, vss_id: known.vssId };
    }
    if (DEBUG) console.info(LOG_PREFIX, 'Turning on subtitles', videoId, track.languageCode);
    if (!setCaptionsTrack(player, track)) return;
    if (original) sayRefused(videoId, true);
    watchForReset(player, videoId, code, track, Date.now());
  };
  attempt();
}

/**
 * While YouTube refuses translations: puts the track `translation` is made from
 * on in its place, and says whether it did. YouTube's app puts the sound's
 * default track on once more a second after the start, so the original becomes
 * that too, under whatever name the player's version has for it.
 */
function showOriginal(player, translation) {
  const original = originalInstead(player, translation);
  if (!original || original === translation || !setCaptionsTrack(player, original)) return false;
  try {
    const sound = player.getAudioTrack();
    const own = sound.captionTracks.find((t) => t.vssId === original.vss_id);
    for (const name of Object.keys(sound)) {
      if (own && isObject(sound[name]) && sound[name].vssId === translation.vss_id) sound[name] = own;
    }
  } catch { /* the translation is asked for once more then, and this runs again */ }
  return true;
}

// A pick in YouTube's menu asks at once; the app's own start-up asks later than this after any press.
const PICK_MS = 1000;
let refusalSaidFor = null;
let saidThisHour = false;

/**
 * Tells of the refusal once a video, and once in the hour; after that only for a
 * translation `picked` by hand. In a preview, or with the search open over the
 * video, nothing is said: the next video to start with the original tells it.
 */
function sayRefused(videoId, shown, picked) {
  if (!openVideoId() || videoId === refusalSaidFor || (saidThisHour && !picked)) return;
  refusalSaidFor = videoId;
  saidThisHour = true;
  showNotification('YouTube sends no translated subtitles right now' + (shown ? ': the original ones are shown' : ''), 5000);
}

/**
 * YouTube refused a translation (subtitle-refused.js). If it is still the track
 * that is on, the one it is made from goes on instead.
 */
function onTranslationRefused({ videoId, code, askedAt, again }) {
  if (!again) saidThisHour = false;
  const player = captionsPlayer();
  if (playerVideoId(player) !== videoId) return;
  const refused = captionsOption(player, 'track');
  if (!translatedFrom(refused) || !isTargetTrack(refused, code)) return;
  sayRefused(videoId, showOriginal(player, refused), askedAt >= lastUserKeyAt && askedAt - lastUserKeyAt <= PICK_MS);
}

window.addEventListener('foxtended-translation-refused', (evt) => { onTranslationRefused(evt.detail); });

function noteInput(evt) {
  if (evt.isTrusted === false || evt[SYNTHETIC_KEY_FLAG]) return;
  lastUserKeyAt = Date.now();
}
window.addEventListener('keydown', noteInput, true);
// OK on the Magic Remote while its pointer shows.
window.addEventListener('click', noteInput, true);

// Published by video-quality.js for every player state change on a watch page.
window.addEventListener('yt-player-state-change', (evt) => {
  if (evt && evt.detail && evt.detail.state === STATE_PLAYING) onPlaying();
});

// Unloaded outside its page (left, or for the preview of a tile): opened again,
// the video gets its attempt again. Capture: media events do not bubble.
document.addEventListener('emptied', () => { if (!isWatchPage()) newViewing(); }, true);

window.addEventListener('foxtended-page-update', (evt) => {
  if (!evt || !evt.detail || !evt.detail.isWatch) {
    if (isSearchOverVideo()) return;
    // A page opened over the video leaves it loaded, and Back goes on with it: the
    // same viewing, but what was still being done for its start is done anew then.
    const video = getVideo();
    if (autoTimer !== null || startTimer !== null || !video || !video.readyState) newViewing();
    cancelAutoEnable();
    cancelStart();
    return;
  }
  // The wait begun for the preview of a tile: the video opened from it starts anew.
  cancelStart();
  // A watch page entered with the video already running gets no PLAYING change.
  const player = captionsPlayer();
  try {
    if (player && typeof player.getPlayerState === 'function' && player.getPlayerState() === STATE_PLAYING) onPlaying();
  } catch { /* the state-change event will come */ }
});
