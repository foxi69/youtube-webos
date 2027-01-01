import { openVideoId } from './utils.js';

/**
 * The planned start of the live stream or premiere on the watch page, so
 * screensaver-fix.js can hold the TV's screensaver off then: the stream starts by
 * itself, but would play under it.
 */
// The screensaver is held off from this long before the planned start to this long
// after it. No longer: a stream can be hours late, and its page is a still picture.
const BEFORE_MS = 2 * 60 * 1000;
const AFTER_MS = 10 * 60 * 1000;

// The time planned for each video that waits for its start, by its id. Not only the last
// one: an answer for the video open before can come late.
const planned = new Map();

/**
 * Read from each answer with a playability status: the player's, and those to
 * its heartbeat while a stream waits, which tell when the start is put off or
 * the stream is on.
 */
export function noteLiveStart(data) {
  const { status, liveStreamability } = data.playabilityStatus;
  const live = liveStreamability?.liveStreamabilityRenderer;
  // A heartbeat's answer has no videoDetails.
  const id = (data.videoDetails || live)?.videoId || openVideoId();
  if (status !== 'LIVE_STREAM_OFFLINE') {
    planned.delete(id);
    return;
  }
  // In seconds. An answer without it changes nothing, nor does it in YouTube's app.
  const at = Number(live?.offlineSlate?.liveStreamOfflineSlateRenderer?.scheduledStartTime) * 1000;
  // With no id, any page without a video would do.
  if (at && id) planned.set(id, at);
}

/** Whether the video open on the watch page is to start about now. */
export function isLiveStartNear() {
  const late = Date.now() - planned.get(openVideoId());
  return late >= -BEFORE_MS && late <= AFTER_MS;
}
