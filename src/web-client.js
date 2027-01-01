/**
 * The lookups for the AI label (youtube-ai-label.js) and the Most Replayed
 * graph (heatmap-data.js) ask as YouTube's WEB client, as the TV client's own
 * responses do not have them.
 *
 * YouTube may stop taking the version one day, and then answers every request
 * with HTTP 400: several of these in a row say so once (ui.js shows it). No
 * imports here: the lookups are also loaded in Node, without a page.
 */
// INNERTUBE_CLIENT_VERSION of www.youtube.com, opened with a desktop Chrome's
// user agent.
const WEB_CLIENT_VERSION = '2.20261203.03.00';

/** The body of a `next` request for `videoId`, in English (the AI label is read by its English text). */
export function webNextBody(videoId) {
  return JSON.stringify({
    context: { client: { clientName: 'WEB', clientVersion: WEB_CLIENT_VERSION, hl: 'en' } },
    videoId
  });
}

// Six in a row: two lookups run at a time, so a short bad patch is not it.
const REFUSALS_TO_SAY = 6;
let refusals = 0;
let said = false;
let onRefused = null;

/** Sets what runs, once, when YouTube refuses the version. */
export function onWebClientRefused(fn) {
  onRefused = fn;
}

/** The HTTP status of a web lookup that got an answer (not a network error or a timeout). */
export function noteWebAnswer(status) {
  if (status !== 400) {
    refusals = 0;
    return;
  }
  if (++refusals < REFUSALS_TO_SAY || said) return;
  said = true;
  console.warn('[WebClient] YouTube refuses the web client version ' + WEB_CLIENT_VERSION);
  if (onRefused) onRefused();
}
