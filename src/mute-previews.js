import { configRead, configAddChangeListener } from './config.js';
import { isWatchPage, isShortsPage, getVideo } from './utils.js';
import { isSearchOverVideo } from './search-over-video.js';

/**
 * Video Previews, Off: pauses a video that starts outside a watch or Shorts
 * page, as YouTube draws the first Home before it reads that previews are off.
 * A video that is opened starts on its own page.
 *
 * Video Previews, Without sound: mutes the previews. YouTube plays them and the
 * opened video in one shared <video>, so the mute is undone as soon as the page
 * becomes a watch or Shorts page. Only a mute this module set is undone. From
 * MickLesk's fork.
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

// Capture: media events do not bubble. volumechange too: YouTube unmutes the
// video at the start of a preview and on each step of its fade-out.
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
