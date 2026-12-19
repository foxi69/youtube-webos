import { configRead, configAddChangeListener } from './config.js';

/**
 * Video Zoom (Player, Fit by default; also a shortcut action): Fill crops the
 * picture to fill the screen, as the phone apps' zoom does, for a 4:3 video or
 * one in another shape than the screen; Fit shows all of it, with black bars.
 * Asked for in NicholasBly/youtube-webos discussion 193.
 *
 * Fill puts FILL_CLASS on <html>, and yt-fixes.css gives the player's video
 * object-fit: cover. The webOS video plane follows it: on a webOS 26 TV a
 * 4:3 video (320x240) filled the width with Fill and had bars with Fit
 * (2026-12-06). Not on Shorts, whose upright picture it would blow up.
 */

const FILL_CLASS = 'foxtended-video-fill';

function sync() {
  document.documentElement.classList.toggle(FILL_CLASS, configRead('videoZoom') === 'fill');
}

sync();
configAddChangeListener('videoZoom', sync);
