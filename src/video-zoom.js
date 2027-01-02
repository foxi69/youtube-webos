import { configRead, configAddChangeListener } from './config.js';

/**
 * Video Zoom: Fill crops the picture to fill the screen, for a 4:3 video or one
 * in another shape than the screen; Fit shows all of it, with black bars.
 *
 * Fill puts FILL_CLASS on <html>, and yt-fixes.css gives the player's video
 * object-fit: cover, which the webOS video plane follows. Not on Shorts, whose
 * upright picture it would blow up.
 */

const FILL_CLASS = 'foxtended-video-fill';

function sync() {
  document.documentElement.classList.toggle(FILL_CLASS, configRead('videoZoom') === 'fill');
}

sync();
configAddChangeListener('videoZoom', sync);
