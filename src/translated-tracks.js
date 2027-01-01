/**
 * Subtitles translated by YouTube: which track one is made from, and what goes
 * on instead while YouTube refuses to translate (429 for hours: webOS 26,
 * 2026-12-22). Kept in memory only: after a restart of the app it asks again.
 */

// After a refusal the app turns on no translation itself for this long.
const PAUSE_MS = 60 * 60 * 1000;
let refusedAt = -Infinity;

/** Whether YouTube refused a translation within the last hour. A clock set back ends that. */
export function translationsRefused() {
  const age = Date.now() - refusedAt;
  return age >= 0 && age < PAUSE_MS;
}

/** YouTube answered a request for a translation (subtitle-refused.js): with one, or with a refusal. */
export function noteTranslation(came) {
  refusedAt = came ? -Infinity : Date.now();
}

/**
 * The vss id of the track that `track` is a translation of, null when it is
 * none. One of YouTube's own keeps that track's id; the one subtitle-translate.js
 * adds has it in its own (t.en.hu: .en in Hungarian).
 */
export function translatedFrom(track) {
  if (!track) return null;
  const id = track.vss_id || track.vssId || '';
  if (track.translationLanguage) return id;
  const own = /^t(.+)\.[\w-]+$/.exec(id);
  return own ? own[1] : null;
}

/** The player's track with this vss id, speech recognition too, or null. */
export function listedTrack(player, id) {
  let list;
  try { list = player.getOption('captions', 'tracklist', { includeAsr: true }); } catch { /* none listed */ }
  return (Array.isArray(list) && list.find((track) => track && track.vss_id === id)) || null;
}

/**
 * What the app puts on for `track`: while YouTube refuses translations, for one
 * of them the track it is made from (null when the player does not list it).
 */
export function originalInstead(player, track) {
  const id = translationsRefused() ? translatedFrom(track) : null;
  return id ? listedTrack(player, id) : track;
}
