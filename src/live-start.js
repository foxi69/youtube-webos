import { openVideoId } from './utils.js';

/**
 * The planned start of the live stream or premiere open on the watch page, for
 * the TV's screensaver (screensaver-fix.js). YouTube starts the stream by itself,
 * but a screensaver stays until a key: it would play under that.
 */
// The screensaver is held off from this long before the planned start to this long
// after it. No longer: a stream can be hours late, and its page is a still picture.
const BEFORE_MS = 2 * 60 * 1000;
const AFTER_MS = 10 * 60 * 1000;

// The video that waits for its start and the time planned for it, or null.
let waiting = null;

/**
 * Read from each answer with a playability status: the player's for a video, and
 * those to the heartbeat that it sends every few seconds while a stream waits. A
 * start put off comes with these, and in the end that the stream is on.
 */
export function noteLiveStart(data) {
  const { status, liveStreamability } = data.playabilityStatus;
  const live = liveStreamability?.liveStreamabilityRenderer;
  // A heartbeat's answer has no videoDetails.
  const id = (data.videoDetails || live)?.videoId || openVideoId();
  if (status !== 'LIVE_STREAM_OFFLINE') {
    if (waiting && waiting.id === id) waiting = null;
    return;
  }
  // In seconds. An answer without it changes nothing, nor does it in YouTube's app.
  const at = Number(live?.offlineSlate?.liveStreamOfflineSlateRenderer?.scheduledStartTime) * 1000;
  if (at) waiting = { id, at };
}

/** Whether the video open on the watch page is to start about now. */
export function isLiveStartNear() {
  if (!waiting || waiting.id !== openVideoId()) return false;
  const late = Date.now() - waiting.at;
  return late >= -BEFORE_MS && late <= AFTER_MS;
}
