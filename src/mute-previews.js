import { configRead, configAddChangeListener } from './config.js';
import { isWatchPage, isShortsPage, getVideo } from './utils.js';

/**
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
  return !isWatchPage() && !isShortsPage();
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
  if (evt.target instanceof HTMLVideoElement) update(evt.target);
};
document.addEventListener('play', onPlay, true);
document.addEventListener('playing', onPlay, true);
document.addEventListener('volumechange', onPlay, true);

window.addEventListener('foxtended-page-update', () => update(getVideo()));
configAddChangeListener('videoPreviews', () => update(isPreview() ? getVideo() : null));
