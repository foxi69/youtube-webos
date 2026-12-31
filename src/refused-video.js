import { showNotification } from './notifications.js';

/**
 * Says why a video does not play: YouTube's own page gives only a sentence, if any. For
 * the bug reports, as such a refusal can be gone the next day.
 */
const SHOWN_MS = 8000;

// The last answer about a video: its status, and whether all its formats are protected (DRM).
let answer = null;

/** Read from each answer with a playability status. */
export function notePlayability({ playabilityStatus, streamingData }) {
  const formats = streamingData?.adaptiveFormats;
  answer = {
    status: playabilityStatus.status,
    isProtected: Array.isArray(formats) && formats.length > 0 && formats.every((f) => f?.drmFamilies)
  };
}

/** The player's onError. Not for a stream that has yet to start, which is no fault. */
export function onPlayerError(event) {
  const code = event && typeof event === 'object' ? event.data : event;
  const { status, isProtected } = answer || {};
  if (status === 'LIVE_STREAM_OFFLINE') return;
  const why = [];
  if (status && status !== 'OK') why.push(status);
  if (isProtected) why.push('protected (DRM)');
  why.push(`error ${code}`);
  showNotification(`YouTube did not play this video: ${why.join(', ')}`, SHOWN_MS);
}
