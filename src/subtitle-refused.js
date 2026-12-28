/**
 * Notes what YouTube answers when its player asks for translated subtitles: it
 * refuses many (translated-tracks.js), and the player then keeps the track on,
 * shows nothing and says nothing. subtitle-translate.js puts the original on.
 * The player asks with XMLHttpRequest; imported before adblock.js for the
 * reason in preview-history.js.
 */
import { noteTranslation, translationsRefused } from './translated-tracks.js';
import { videoIdOf } from './utils.js';

function answered(request, url, askedAt) {
  if (request.status < 400) {
    // An empty answer is no translation.
    if (request.response && request.response.byteLength !== 0) noteTranslation(true);
    return;
  }
  const detail = { videoId: videoIdOf(url), code: /[?&]tlang=([\w-]+)/.exec(url)[1], askedAt, again: translationsRefused() };
  noteTranslation(false);
  window.dispatchEvent(new CustomEvent('foxtended-translation-refused', { detail }));
}

const originalOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (method, url) {
  if (/\/api\/timedtext\?(?:.*&)?tlang=[\w-]/.test(url)) {
    const askedAt = Date.now();
    // Its last event, once the player has read the answer: another track put on before that breaks the request off.
    this.addEventListener('loadend', () => answered(this, url, askedAt));
  }
  return originalOpen.apply(this, arguments);
};
