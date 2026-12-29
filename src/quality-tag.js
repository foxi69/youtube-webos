import { configRead, configAddChangeListener } from './config.js';
import { isWatchPage } from './utils.js';
import { playingQualityLabel } from './video-quality.js';
import { cssString } from './sponsorblock-labels.js';
import './quality-tag.css';

/**
 * Show Video Quality (Under Title, Both): the quality the video plays in
 * ("1080p60", "2160p60 HDR") as a small tag after the metadata line under the
 * title in the player. It is a pseudo-element whose content this module writes
 * into one <style>, as incremental-dom would delete a node added to YouTube's
 * player. The text is rewritten when the player changes state or the picture
 * changes size. Idea from NicholasBly/youtube-webos#204.
 */

const TAG_SELECTOR =
  'ytlr-video-title-tray ytlr-video-metadata-line::after,' +
  'ytlr-watch-metadata ytlr-video-metadata-line::after';

let styleEl = null;
let css = '';

function write(next) {
  if (next === css && (!next || (styleEl && styleEl.isConnected))) return;
  css = next;
  if (!styleEl || !styleEl.isConnected) {
    if (!next) return;
    styleEl = document.createElement('style');
    styleEl.id = 'foxtended-quality-tag';
    (document.head || document.documentElement).appendChild(styleEl);
  }
  styleEl.textContent = next;
}

/** The rule for `label`, or '' for none. */
function buildTagCss(label) {
  return label ? `${TAG_SELECTOR}{content:${cssString(label)};}` : '';
}

function update() {
  if (!/^(?:title|both)$/.test(configRead('showVideoQuality')) || !isWatchPage()) {
    write('');
    return;
  }
  write(buildTagCss(playingQualityLabel()));
}

function onResize(evt) {
  if (evt.target instanceof HTMLVideoElement) update();
}

window.addEventListener('yt-player-state-change', update);
window.addEventListener('foxtended-page-update', update);
// A <video> fires 'resize' when its picture changes size. Capture: media events
// do not bubble.
document.addEventListener('resize', onResize, true);
configAddChangeListener('showVideoQuality', update);
update();
