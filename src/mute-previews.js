import { configRead, configAddChangeListener } from './config.js';
import { isWatchPage, isShortsPage, getVideo } from './utils.js';
import { isSearchOverVideo } from './search-over-video.js';

/**
 * Video Previews, Off: YouTube draws the first Home before it reads that they
 * are off (another account chosen, say), starts the preview of the focused
 * tile, then draws the tile again as one without a preview. When nothing was
 * left to stop it, it played on unseen, with sound (webOS 26, 2026-12-19). So
 * a video that starts outside a watch or Shorts page is paused; one that is
 * opened starts on its own page (measured on the same TV).
 *
 * Video Previews, Without sound: the previews that play when a tile on the
 * home screen or in search is focused start with sound; with this they are
 * muted.
 *
 * The TV app plays previews and real playback in one shared <video>, and a
 * preview that is opened carries on in it, so the mute is undone as soon as
 * the page becomes a watch or Shorts page. Only a mute this module set is ever
 * undone. (From MickLesk's fork; webosbrew/youtube-webos#25.)
 */

let mutedByUs = null;

function isPreview() {
  return !isWatchPage() && !isShortsPage() && !isSearchOverVideo();
}

function pausePreview(video) {
  if (configRead('videoPreviews') === 'off' && isPreview() && video && !video.paused) video.pause();
}

function update(video) {
  const shouldMute = configRead('videoPreviews') === 'muted' && isPreview();
  if (shouldMute) {
    if (video && !video.muted) {
      video.muted = true;
      mutedByUs = video;
    }
  } else if (mutedByUs) {
    mutedByUs.muted = false;
    mutedByUs = null;
  }
}

// Capture: media events do not bubble. volumechange too: YouTube writes its own
// unmuted state back on a volume change, at the start of a preview and on each
// step of its fade-out at the end, and the preview was heard each time.
const onPlay = (evt) => {
  if (!(evt.target instanceof HTMLVideoElement)) return;
  if (evt.type !== 'volumechange') pausePreview(evt.target);
  update(evt.target);
};
document.addEventListener('play', onPlay, true);
document.addEventListener('playing', onPlay, true);
document.addEventListener('volumechange', onPlay, true);

window.addEventListener('foxtended-page-update', () => update(getVideo()));
configAddChangeListener('videoPreviews', () => {
  const video = isPreview() ? getVideo() : null;
  pausePreview(video);
  update(video);
});
