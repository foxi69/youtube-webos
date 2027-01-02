/**
 * Notes what YouTube answers when its player asks for translated subtitles. It
 * refuses many (translated-tracks.js), and the player then shows nothing and
 * says nothing: subtitle-translate.js puts the original on. A subtitle file that
 * did not come is asked for once more. Imported before adblock.js for the reason
 * in preview-history.js.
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

const AGAIN_MS = 2000;

/**
 * Sends the request once more when no answer came (status 0) or YouTube's server had an
 * error (5xx): the player asks once, and then shows nothing for the rest of the video.
 * Opened anew before the player hears of the failure, it brings the second answer as
 * its first. For another track or video, or subtitles turned off, the player breaks it
 * off, also while it waits here.
 */
function askAgain(request, method, url) {
  const { abort, setRequestHeader } = request;
  const headers = [];
  let again = true;
  let timer = null;
  // Opened anew, a request has lost its headers.
  request.setRequestHeader = (name, value) => {
    headers.push([name, value]);
    setRequestHeader.call(request, name, value);
  };
  request.abort = () => {
    again = false;
    clearTimeout(timer);
    abort.call(request);
  };
  request.addEventListener('readystatechange', () => {
    if (request.readyState !== 4 || !again) return;
    again = false;
    if (request.status > 0 && request.status < 500) return;
    originalOpen.call(request, method, url, true);
    timer = setTimeout(() => {
      headers.forEach(([name, value]) => { setRequestHeader.call(request, name, value); });
      request.send();
    }, AGAIN_MS);
  });
}

XMLHttpRequest.prototype.open = function (method, url) {
  if (/\/api\/timedtext\?/.test(url)) {
    askAgain(this, method, url);
    if (/[?&]tlang=[\w-]/.test(url)) {
      const askedAt = Date.now();
      // Its last event, once the player has read the answer: another track put on before that breaks the request off.
      this.addEventListener('loadend', () => answered(this, url, askedAt));
    }
  }
  return originalOpen.apply(this, arguments);
};
