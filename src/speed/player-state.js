// What a speed change must not lose (playback-speed.js): the video is
// reloaded with loadVideoById, after which YouTube picks the subtitles and the
// quality again by itself.
// - Subtitles: the track (or none) in use before the reload is put back once
//   the reloaded video plays, and again while the captions module settles, so
//   subtitles turned off stay off and turned on stay on.
// - Quality: the one the viewer picked in YouTube's menu, which YouTube keeps
//   in the yt-player-quality record (video-quality.js writes its own there).

import { originalInstead } from '../translated-tracks.js';

export const QUALITY_KEY = 'yt-player-quality';
export const QUALITY_HEIGHTS = {
  highres: 4320, hd2880: 2880, hd2160: 2160, hd1440: 1440, hd1080: 1080, hd720: 720,
  large: 480, medium: 360, small: 240, tiny: 144
};

/**
 * The level Force Max Quality asks for: with no limit (Max) the best of
 * `levels` by its name, 'highres' while none is named ('highres' alone was
 * not taken on every TV: a webOS 26 OLED stayed below 2160p with it and
 * reached 2160p with Up to 2160p, NicholasBly discussion 220); with Up to
 * `lines`, the best of `levels` (best first, as the player lists them) up to
 * that size, else the smallest (no hard limit, as with the formats). None
 * named yet (only auto, a list being rebuilt): the limit's own level, never
 * highres, which would be Max.
 */
export function levelUpTo(levels, lines) {
  const named = (levels || []).filter((q) => q !== 'auto');
  if (!lines) return named[0] || 'highres';
  if (!named.length) return Object.keys(QUALITY_HEIGHTS).find((q) => q !== 'highres' && QUALITY_HEIGHTS[q] === lines) || 'highres';
  for (let i = 0; i < named.length; i++) {
    if (QUALITY_HEIGHTS[named[i]] && QUALITY_HEIGHTS[named[i]] <= lines) return named[i];
  }
  return named[named.length - 1] || 'highres';
}

// The videos whose bigger formats Force Max Quality's limit left out, with
// that limit (adblock.js notes it): a higher one chosen while such a video
// plays has nothing above it to pick, so it is loaded again.
const cutFormats = new Map();
const CUT_FORMATS_KEPT = 20;

/** Notes the limit (lines) a video's formats were cut at; 0: read whole. */
export function noteFormatsCut(videoId, lines) {
  cutFormats.delete(videoId);
  if (!lines) return;
  cutFormats.set(videoId, lines);
  if (cutFormats.size > CUT_FORMATS_KEPT) cutFormats.delete(cutFormats.keys().next().value);
}

/** The limit (lines) a video's formats were cut at when it was read, 0 if none. */
export function formatsCutAt(videoId) {
  return cutFormats.get(videoId) || 0;
}

// After the reloaded video first plays: the captions module can still drop or
// change the track on its own within a few seconds.
const CAPTION_CHECKS_MS = [1000, 2500, 5000];

/** Whether a captions track is a real one (on), not the empty one (off). */
const isOn = (track) => !!(track && (track.languageCode || track.vssId || track.vss_id));

/**
 * The subtitles in use: the track while on, {} while off; null when they
 * cannot be told (no captions API, or it throws).
 */
export function readCaptions(player) {
  if (!player || typeof player.getOption !== 'function' || typeof player.setOption !== 'function') return null;
  try {
    const track = player.getOption('captions', 'track');
    return isOn(track) ? track : {};
  } catch {
    return null;
  }
}

/** Whether two captions states show the same thing. */
function sameCaptions(a, b) {
  if (!isOn(a) || !isOn(b)) return isOn(a) === isOn(b);
  const translated = (t) => (t.translationLanguage && t.translationLanguage.languageCode) || '';
  return a.languageCode === b.languageCode &&
    (a.vssId || a.vss_id || '') === (b.vssId || b.vss_id || '') &&
    (a.kind || '') === (b.kind || '') &&
    translated(a) === translated(b);
}

/** Puts `saved` back; returns an error only when applying the track failed. */
function applyCaptions(player, saved) {
  if (!saved) return null;
  const now = readCaptions(player);
  // Unreadable now: only turning subtitles on is worth a try.
  if (now ? sameCaptions(now, saved) : !isOn(saved)) return null;
  try {
    if (isOn(saved) && typeof player.loadModule === 'function') player.loadModule('captions');
    player.setOption('captions', 'track', isOn(saved) ? saved : {});
    return null;
  } catch (error) {
    return error;
  }
}

/**
 * Restores this reload's subtitles while the module settles. The input
 * baseline is captured before reloading, not when playback finally resumes.
 * Another video, viewer input or explicit cancellation ends the cycle.
 */
export function keepCaptions(win, player, saved, userKeyAt, { videoId, keyAt }) {
  if (!saved || !videoId) return () => { };
  let stopped = false;
  const timers = [];
  const stop = () => {
    stopped = true;
    timers.forEach((timer) => { win.clearTimeout(timer); });
    timers.length = 0;
  };
  const check = (final) => {
    if (stopped) return;
    if (userKeyAt() !== keyAt || player.isConnected === false) {
      stop();
      return;
    }
    let currentId;
    try { currentId = player.getVideoData()?.video_id; } catch { /* still loading */ }
    if (currentId && currentId !== videoId) {
      stop();
      return;
    }
    // An unknown id may already be the next video: never apply the old track.
    if (!currentId) {
      if (final) stop();
      return;
    }
    // A translation YouTube has refused by now: what it is made from.
    const wanted = originalInstead(player, saved);
    const error = applyCaptions(player, wanted);
    if (final) {
      const current = readCaptions(player);
      if (error || (current && wanted && !sameCaptions(current, wanted))) {
        console.warn('[PlaybackSpeed] Could not restore subtitles: message: ' +
          (error?.message || 'the player did not keep the track'));
      }
      stop();
    }
  };
  CAPTION_CHECKS_MS.forEach((ms, index) => {
    timers.push(win.setTimeout(() => check(index === CAPTION_CHECKS_MS.length - 1), ms));
  });
  check(false);
  return stop;
}

/**
 * The yt-player-quality record: `level` the quality it names ('hd720'...),
 * null for 4320 (Force Max Quality's, video-quality.js, or a range of Max) or
 * a height not known; `at` when it was written, `expires` when it expires.
 * Null without a valid record, undefined when storage access is denied (the
 * caller keeps its known pick).
 * YouTube writes this for manual picks and quality range calls alike.
 */
export function readQualityRecord(storage, now) {
  if (!storage) return null;
  let stored;
  try { stored = storage.getItem(QUALITY_KEY); }
  catch { return undefined; }
  try {
    const record = JSON.parse(stored);
    if (!record || !record.data || Number(record.expiration) < now) return null;
    const data = JSON.parse(record.data);
    let level = null;
    if (data && data.quality !== 4320) {
      for (const name of Object.keys(QUALITY_HEIGHTS)) {
        if (QUALITY_HEIGHTS[name] === data.quality) level = name;
      }
    }
    return { level, at: Number(record.creation) || 0, expires: Number(record.expiration) || Infinity };
  } catch {
    // A missing, expired or malformed record names no selection.
    return null;
  }
}
