import { configRead, configAddChangeListener } from './config.js';
import { isWatchPage, isShortsPage, isWindowOpen, getVideo, SELECTORS } from './utils.js';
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
 *
 * Preview opens the video: YouTube counts on behind the settings and the app's
 * other windows, and would open the video there, so the preview ends. And it
 * keeps a page with its commands: the video would open again and again after
 * each Back, so the one that was opened no longer does by itself.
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

/** A window of the app opens: the preview under it ends, and YouTube's timer with it, which a pause leaves running. */
export function endPreview() {
  const video = configRead('previewsOpenVideo') && isPreview() && getVideo();
  const player = document.getElementById(SELECTORS.PLAYER_ID);
  if (video && !video.paused && player && player.stopVideo) player.stopVideo();
}

// The preview command of the tile in focus, or of the one whose menu is open, which can open the video as well:
// with it open, the tile is out of the page.
let command = null;
document.addEventListener('focusin', (evt) => {
  if (evt.target.closest && evt.target.closest('ytlr-overlay-panel-renderer')) return;
  const preview = configRead('previewsOpenVideo') && evt.target.closest && evt.target.closest('ytlr-playback-preview');
  command = (preview && preview.__instance && preview.__instance.props && preview.__instance.props.data) || null;
}, true);

// Capture: media events do not bubble. volumechange too: YouTube unmutes the
// video at the start of a preview and on each step of its fade-out.
const onPlay = (evt) => {
  if (!(evt.target instanceof HTMLVideoElement)) return;
  if (evt.type !== 'volumechange') pausePreview(evt.target);
  update(evt.target);
  // YouTube sets its timer in this same event.
  if (evt.type === 'playing' && configRead('previewsOpenVideo') && isWindowOpen()) setTimeout(endPreview, 0);
};
document.addEventListener('play', onPlay, true);
document.addEventListener('playing', onPlay, true);
document.addEventListener('volumechange', onPlay, true);

window.addEventListener('foxtended-page-update', () => {
  update(getVideo());
  if (command && !isPreview() && command.autotransitionDelayMs > 0) {
    // As fixPreview() (adblock.js) has it with the setting off. Left seamless, the preview would not end at its time.
    command.autotransitionDelayMs = -1;
    command.forceSeamlessAutotransition = false;
  }
});
configAddChangeListener('videoPreviews', () => {
  const video = isPreview() ? getVideo() : null;
  pausePreview(video);
  update(video);
});
