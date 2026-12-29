import { configRead, configAddChangeListener } from './config.js';
import { showNotification } from './notifications.js';

/**
 * Force Video Codec: pins the video to one codec, for TVs that stall on the
 * negotiated one or decode it in software.
 *
 * It narrows what the player takes in three places:
 * 1. MediaSource.isTypeSupported: the player asks it which formats to request
 *    from the server.
 * 2. HTMLMediaElement#canPlayType: the same question asked at the element.
 * 3. streamingData.adaptiveFormats and .formats: the server's offer.
 *
 * It only ever narrows: a codec the TV does not offer through MSE (HEVC,
 * usually) is refused with a message. Audio is left alone, and so is a format
 * list without the wanted codec, so there is always something to play.
 *
 * A change takes effect from the next video.
 */

const DEBUG = false;

/**
 * How each codec is written in MSE MIME strings and format entries: the
 * ISO-BMFF names (av01, vp09, avc1/avc3, hev1/hvc1) and the short ones. A codec
 * that is not here (VP8) is left alone.
 */
const CODEC_PATTERNS = {
  av1: /av0?1/i,
  vp9: /vp0?9/i,
  avc: /avc[13]|h\.?264/i,
  hevc: /hev1|hvc1|h\.?265/i
};

/**
 * The strings that ask the TV for each codec: it has the codec when it takes
 * any one of them.
 */
const CODEC_PROBES = {
  av1: ['video/mp4; codecs="av01.0.08M.08"', 'video/webm; codecs="av01.0.05M.08"'],
  vp9: ['video/webm; codecs="vp9"', 'video/mp4; codecs="vp09.00.10.08"'],
  avc: ['video/mp4; codecs="avc1.640028"', 'video/mp4; codecs="avc1.42E01E"'],
  hevc: ['video/mp4; codecs="hev1.1.6.L93.B0"', 'video/mp4; codecs="hvc1.1.6.L93.B0"']
};

/** Config values that pin to one codec, as opposed to 'auto' / 'no_av1'. */
const PINNED_MODES = ['av1', 'vp9', 'avc', 'hevc'];

let mode = 'auto';

// The hooks go in once and stay, and `mode` switches them. Taking them out
// would also drop the hooks that other modules (adblock.js) have put over them.
let installed = false;

let origIsTypeSupported = null;
let origCanPlayType = null;
let origParse = null;

/**
 * Set while the video has no stream in the wanted codec: the probes then answer
 * the truth, so the player is not left with nothing to choose from.
 */
let unsatisfiable = false;

function debugLog(...args) {
  if (DEBUG) console.info('[ForceCodec]', ...args);
}

// Made once: detectCodec runs a few times per format entry.
const CODEC_NAMES = Object.keys(CODEC_PATTERNS);

/** The video codec named in a MIME or codec string, or null if not recognised. */
function detectCodec(str) {
  for (let i = 0; i < CODEC_NAMES.length; i++) {
    if (CODEC_PATTERNS[CODEC_NAMES[i]].test(str)) return CODEC_NAMES[i];
  }
  return null;
}

/**
 * Whether a MIME string describes video: audio is never declined, or the video
 * would play without sound.
 */
function isVideoMime(type) {
  return /^\s*video\//i.test(type);
}

/**
 * Whether a probe has a parameter besides codecs (framerate=30, width=640,
 * eotf=bt709...). The player asks these with an AVC codec to learn which
 * parameters the TV knows, and drops every 60 fps format when they are
 * declined: they get the true answer.
 */
function isFeatureProbe(type) {
  return /;\s*(?!codecs\s*=)[a-z-]+\s*=/i.test(type);
}

/**
 * Whether the current mode permits a codec. `unsatisfiable` is not asked here:
 * it comes from the video before, and the format lists have a guard of their
 * own (filterList).
 */
function allowsCodec(codec) {
  if (mode === 'auto') return true;
  if (mode === 'no_av1') return codec !== 'av1';
  return codec === mode;
}

/** Whether the capability probes should be narrowed right now. */
function narrowing() {
  return installed && mode !== 'auto' && !unsatisfiable;
}

/** Ask the platform, through the untouched probe, whether a codec is real here. */
function platformSupports(codec) {
  const probes = CODEC_PROBES[codec];
  if (!probes) return false;

  const test =
    origIsTypeSupported ||
    (window.MediaSource && MediaSource.isTypeSupported) ||
    null;

  // No MSE to ask: taken for a yes, as the guards below never empty a list.
  if (typeof test !== 'function') return true;

  for (const probe of probes) {
    try {
      if (test.call(window.MediaSource, probe)) return true;
    } catch {
      // A throwing probe is a no, not a crash.
    }
  }
  return false;
}

const answers = {};

/**
 * Whether a value of the setting can take effect on this TV: a pinned codec
 * only where the TV has it. Each codec is asked about once, as the settings
 * need it at every drawing of the list.
 */
export function canForceCodec(wanted) {
  if (PINNED_MODES.indexOf(wanted) === -1) return true;
  if (!(wanted in answers)) answers[wanted] = platformSupports(wanted);
  return answers[wanted];
}

/* ----------------------------------------------------------- format list --- */

/** The video codec of an adaptiveFormats/formats entry; null for audio. */
function entryCodec(entry) {
  const mime = entry && entry.mimeType;
  if (typeof mime !== 'string' || !isVideoMime(mime)) return null;
  return detectCodec(mime);
}

/**
 * Takes the video entries the mode does not permit out of a format list, in
 * place. Returns how many, or -1 when none would be left: then the list stays
 * whole, so the player has something to play.
 */
function filterList(list) {
  let allowed = 0;
  let disallowed = 0;

  for (let i = 0; i < list.length; i++) {
    const codec = entryCodec(list[i]);
    if (codec === null) continue; // audio, or a codec we do not recognise
    if (allowsCodec(codec)) allowed++;
    else disallowed++;
  }

  if (disallowed === 0) return 0;
  if (allowed === 0) return -1;

  let write = 0;
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    const codec = entryCodec(entry);
    if (codec !== null && !allowsCodec(codec)) continue;
    list[write++] = entry;
  }
  list.length = write;
  return disallowed;
}

/**
 * Filters both format lists of a streamingData block, each on its own:
 * `formats` holds the muxed progressive streams, which are AVC in practice.
 */
function filterStreamingData(streaming) {
  if (!streaming) return;

  const adaptiveResult = Array.isArray(streaming.adaptiveFormats)
    ? filterList(streaming.adaptiveFormats)
    : 0;

  if (Array.isArray(streaming.formats)) filterList(streaming.formats);

  // The MSE player picks from adaptiveFormats, so that list alone decides
  // whether the video has the codec.
  if (adaptiveResult === -1) {
    if (!unsatisfiable) {
      unsatisfiable = true;
      debugLog(`no ${mode} rendition for this video - falling back`);
      console.info(`[ForceCodec] This video has no ${mode.toUpperCase()} stream; using what the server offers.`);
    }
  } else if (unsatisfiable) {
    unsatisfiable = false;
    debugLog(`${mode} available again`);
  }

  if (DEBUG && adaptiveResult > 0) debugLog(`stripped ${adaptiveResult} format(s)`);
}

/* ----------------------------------------------------------------- hooks --- */

function installHooks() {
  if (installed) return;
  installed = true;

  // 1. The capability probe. For an allowed codec the TV itself still answers.
  if (window.MediaSource && typeof MediaSource.isTypeSupported === 'function') {
    origIsTypeSupported = MediaSource.isTypeSupported;
    MediaSource.isTypeSupported = function (type) {
      if (narrowing() && typeof type === 'string' && isVideoMime(type) && !isFeatureProbe(type)) {
        const codec = detectCodec(type);
        if (codec !== null && !allowsCodec(codec)) {
          debugLog('declined', type);
          return false;
        }
      }
      return origIsTypeSupported.apply(this, arguments);
    };
  }

  // 2. The element-level form of the same question.
  if (window.HTMLMediaElement) {
    origCanPlayType = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (type) {
      if (narrowing() && typeof type === 'string' && isVideoMime(type) && !isFeatureProbe(type)) {
        const codec = detectCodec(type);
        if (codec !== null && !allowsCodec(codec)) return '';
      }
      return origCanPlayType.apply(this, arguments);
    };
  }

  // 3. The server's offer.
  origParse = JSON.parse;
  JSON.parse = function (text, reviver) {
    // YouTube parses small texts all the time, and a response with
    // streamingData is far longer than this.
    if (mode === 'auto' || typeof text !== 'string' || text.length < 1000) {
      return origParse.call(this, text, reviver);
    }

    const out = origParse.call(this, text, reviver);
    if (!out || typeof out !== 'object') return out;
    try {
      if (out.streamingData) filterStreamingData(out.streamingData);
      else if (out.playerResponse && out.playerResponse.streamingData) {
        filterStreamingData(out.playerResponse.streamingData);
      }
    } catch {
      // Filtering must never break a parse.
    }
    return out;
  };
}

/* ---------------------------------------------------------------- wiring --- */

/**
 * Applies the stored setting.
 *
 * @param {boolean} interactive The user has just changed it: only then a notification is shown.
 */
function applyMode(interactive) {
  let wanted = configRead('forceVideoCodec');
  // A value this build does not know would match no codec and refuse every
  // video format.
  if (wanted !== 'no_av1' && PINNED_MODES.indexOf(wanted) === -1) wanted = 'auto';

  if (wanted === 'auto') {
    mode = 'auto';
    unsatisfiable = false;
    if (interactive) showNotification('Video codec: Auto, from the next video');
    return;
  }

  // The hooks first: canForceCodec() asks through the original they save.
  installHooks();

  if (!canForceCodec(wanted)) {
    mode = 'auto';
    const label = wanted.toUpperCase();
    console.warn(`[ForceCodec] ${label} is not available through MSE on this device; leaving codec selection alone.`);
    if (interactive) showNotification(`${label} is not available on this TV — leaving codec on Auto`);
    return;
  }

  mode = wanted;
  unsatisfiable = false;
  debugLog('mode set to', mode);

  if (interactive) {
    const label = mode === 'no_av1' ? 'Avoid AV1' : mode.toUpperCase();
    showNotification(`Video codec: ${label}, from the next video`);
  }
}

configAddChangeListener('forceVideoCodec', () => applyMode(true));

applyMode(false);

/** The mode in effect, or null. */
export function forceCodecActive() {
  return narrowing() ? mode : null;
}
