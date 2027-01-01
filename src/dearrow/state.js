// What DeArrow's modules share: the videos seen, and the generation, which a
// settings change or a wipe bumps so that work started before it writes no
// stale output.
import { configRead } from '../config.js';

/** DeArrow itself on: crowdsourced titles, thumbnails, formatting and the badge. */
export const deArrowOn = () => !!configRead('enableDeArrow');

/**
 * Show Original Titles with DeArrow off: the titles as uploaded and nothing
 * else, without a request to DeArrow.
 */
export const titlesOnly = () => !deArrowOn() && !!configRead('dearrowUntranslatedTitles');

/** Whether the tiles are looked at at all: DeArrow on, or the original titles alone. */
export const titlesActive = () => deArrowOn() || !!configRead('dearrowUntranslatedTitles');

/**
 * videoId -> {
 *   id                                  the video id
 *   original, originalThumb, duration   what YouTube sent
 *   playerOnly                          seen over the player alone, in no tile yet
 *   raw                                 the branding answer (null: none)
 *   fetched, looking                    answered / being looked up
 *   askAgainAt                          when it is asked again (0: never asked)
 *   brandingSkipped                     "fetched" with DeArrow off, never asked
 *   queued                              waiting in the lookup queue
 *   title, thumb                        what to show (null: YouTube's own)
 *   crowdTitle, crowdThumb              whether those are crowdsourced (the badge)
 *   resolved                            title and thumbnail decided
 *   thumbDecided                        the thumbnail decided from the answer
 *   stale                               decided under settings since changed
 *   shownTitle, shownThumb              what the tiles were last given
 *   tiles                               its tiles in stored responses (tiles.js)
 * }
 */
export const videos = new Map();

// The older videos once there are too many, kept only as YouTube sent them, for a
// cached page gone back to (sweep.js).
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
 * Whether a video shows something the community submitted, which the badge
 * marks. A random frame does not count, or nearly every tile would have a
 * badge.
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
