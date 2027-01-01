// What DeArrow knows, shared by its modules: the videos seen, and the
// generation that a settings change or a wipe bumps so that work started
// before it does not write stale output.
import { configRead } from '../config.js';

/** DeArrow itself on: crowdsourced titles, thumbnails, formatting and the badge. */
export const deArrowOn = () => !!configRead('enableDeArrow');

/**
 * Show Original Titles with DeArrow off: the titles as uploaded and nothing
 * else - no request to DeArrow, no formatting, thumbnails and badges left alone.
 */
export const titlesOnly = () => !deArrowOn() && !!configRead('dearrowUntranslatedTitles');

/** Whether the tiles are looked at at all: DeArrow on, or the original titles alone. */
export const titlesActive = () => deArrowOn() || !!configRead('dearrowUntranslatedTitles');

/**
 * videoId -> {
 *   id                                  the video id
 *   original, originalThumb, duration   what YouTube sent: for formatting,
 *                                       random frames and putting it back
 *   playerOnly                          seen over the player alone, in no tile
 *                                       yet: no thumbnail is asked for
 *   raw                                 the branding answer (null: none)
 *   fetched, fetching                   whether it was answered / the request
 *   askAgainAt                          when that answer is too old to be
 *                                       believed (0: never asked)
 *   brandingSkipped                     "fetched" with DeArrow off, never
 *                                       asked: asked once DeArrow is on
 *   queued                              waiting in the lookup queue
 *   title, thumb                        what to show (null: YouTube's own)
 *   crowdTitle, crowdThumb              whether those are crowdsourced (the badge)
 *   resolved                            title and thumbnail decided
 *   thumbDecided                        the thumbnail decided from the answer
 *                                       (an early fallback frame is not)
 *   stale                               decided under settings since changed:
 *                                       decided again once a tile shows it
 *   shownTitle, shownThumb              what the tiles were last given
 *   tiles                               its tiles in the stored responses, its
 *                                       title over the player too (tiles.js)
 * }
 */
export const videos = new Map();

// The older videos once there are too many, each as not looked up yet and without its
// tiles in the responses: small, and enough for a cached page gone back to (sweep.js).
export const forgotten = new Map();

/** The video of an id, also one let go, which is then among the others again; undefined for none. */
export function knownVideo(id) {
  if (forgotten.has(id)) {
    if (!videos.has(id)) videos.set(id, forgotten.get(id));
    forgotten.delete(id);
  }
  return videos.get(id);
}

/**
 * Whether a video shows something the community submitted: what the badge
 * marks. Only that, not every change: with the Random frame fallback nearly
 * every thumbnail changes, and a badge on every tile tells nothing.
 */
export const showsCrowdsourced = (video) =>
  !!((video.title && video.crowdTitle) || (video.thumb && video.crowdThumb));

// The generation: bumped by a settings change and by a wipe.
let generation = 0;

/** The current generation. */
export const currentGeneration = () => generation;

/** Starts a new generation: work begun before it drops its output. */
export function nextGeneration() {
  generation++;
}
