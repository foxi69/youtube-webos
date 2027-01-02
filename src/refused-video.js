import { showNotification } from './notifications.js';
import { openVideoId } from './utils.js';

/**
 * Says why a video does not play: YouTube's own page gives only a sentence, if any. For
 * the bug reports, as such a refusal can be gone the next day.
 */
const SHOWN_MS = 8000;

// The last answer about a video: which one, its status, and whether all its formats are protected (DRM).
let answer = null;

/** Read from each answer with a playability status. */
export function notePlayability({ playabilityStatus, videoDetails, streamingData }) {
  const live = playabilityStatus.liveStreamability?.liveStreamabilityRenderer;
  const formats = streamingData?.adaptiveFormats;
  answer = {
    // A refused video's answer can come without its id.
    videoId: (videoDetails || live)?.videoId || openVideoId(),
    status: playabilityStatus.status,
    isProtected: Array.isArray(formats) && formats.length > 0 && formats.every((f) => f?.drmFamilies)
  };
}

/** The player's onError. Not for a stream that has yet to start, which is no fault, nor for a tile's preview. */
export function onPlayerError(event) {
  if (!openVideoId() && document.body.classList.contains('WEB_PAGE_TYPE_BROWSE')) return;
  const code = event && typeof event === 'object' ? event.data : event;
  // One about another video says nothing of this one.
  const { status, isProtected } = answer && answer.videoId === openVideoId() ? answer : {};
  if (status === 'LIVE_STREAM_OFFLINE') return;
  const why = [];
  if (status && status !== 'OK') why.push(status);
  if (isProtected) why.push('protected (DRM)');
  why.push(`error ${code}`);
  showNotification(`YouTube did not play this video: ${why.join(', ')}`, SHOWN_MS);
}
