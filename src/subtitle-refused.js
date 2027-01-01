/**
 * YouTube refuses many machine translations of subtitles (429, for hours:
 * webOS 26, 2026-12-22), and its player then shows none and says nothing. The
 * viewer is told, once a video. The player asks with XMLHttpRequest; imported
 * before adblock.js for the reason in preview-history.js.
 */
import { showNotification } from './notifications.js';
import { openVideoId } from './utils.js';

let saidFor = null;

/** `videoId`: the video open as the player asked; null for a preview. */
function sayRefused(status, videoId) {
  if (status < 400 || !videoId || videoId === saidFor) return;
  saidFor = videoId;
  showNotification('YouTube sends no translated subtitles right now');
}

const originalOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (method, url) {
  if (/\/api\/timedtext\?(?:.*&)?tlang=/.test(url)) {
    const videoId = openVideoId();
    this.addEventListener('load', () => sayRefused(this.status, videoId));
  }
  return originalOpen.apply(this, arguments);
};
