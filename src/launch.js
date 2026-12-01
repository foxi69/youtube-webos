/**
 * Launch-URL handling, split out of utils.js.
 *
 * index.js is the tiny bootstrap page that only redirects to youtube.com/tv,
 * so these two functions live here rather than in utils.js - importing that
 * would drag its module-level side effects onto a page with no YouTube in it.
 * utils.js re-exports from here, so the userscript's import sites are unchanged.
 */
import './polyfills.js';

const CONTENT_INTENT_REGEX = /^.+(?=Content)/;

let cachedLaunchParams = null;

export function extractLaunchParams() {
  if (cachedLaunchParams) return cachedLaunchParams;

  if (window.launchParams) {
    try {
      cachedLaunchParams = JSON.parse(window.launchParams);
      return cachedLaunchParams;
    } catch (e) {
      console.warn('Failed to parse launchParams', e);
    }
  }
  return (cachedLaunchParams = {});
}

function getYTURL() {
  const ytURL = new URL('https://www.youtube.com/tv#/');
  ytURL.searchParams.set('env_forceFullAnimation', '1');
  ytURL.searchParams.set('env_enableWebSpeech', '1');
  ytURL.searchParams.set('env_enableVoice', '1');
  return ytURL;
}

function concatSearchParams(a, b) {
  b.forEach((value, key) => {
    a.append(key, value);
  });
  return a;
}

function sameOriginURL(candidate, expectedOrigin) {
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  return parsed.origin === expectedOrigin ? parsed : null;
}

export function handleLaunch(params) {
  // Only the names: the values can hold a search, a voice query or a cast
  // pairing code.
  console.info('handleLaunch', params && typeof params === 'object' ? Object.keys(params) : typeof params);
  let ytURL = getYTURL();
  let { target, contentTarget = target } = params ?? {};

  if (typeof contentTarget === 'string') {
    const sameOrigin = sameOriginURL(contentTarget, ytURL.origin);
    if (sameOrigin) {
      // A YouTube address (LG's deeplinkingParams, voice search) keeps its own
      // parameters and hash and gets the flags above it lacks: without
      // env_enableVoice YouTube hides the microphone button, also after an
      // account switch, which reloads this address.
      ytURL.searchParams.forEach((value, key) => {
        if (!sameOrigin.searchParams.has(key)) sameOrigin.searchParams.set(key, value);
      });
      ytURL = sameOrigin;
    } else {
      concatSearchParams(ytURL.searchParams, new URLSearchParams(contentTarget));
    }
  } else if (contentTarget && typeof contentTarget === 'object') {
    const { intent, intentParam } = contentTarget;
    const search = ytURL.searchParams;
    const voiceContentIntent =
      typeof intent === 'string'
        ? intent.match(CONTENT_INTENT_REGEX)?.[0]?.toLowerCase()
        : undefined;

    search.set('inApp', true);
    search.set('vs', 9);
    if (voiceContentIntent) search.set('va', voiceContentIntent);
    search.append('launch', 'voice');
    if (voiceContentIntent === 'search') search.append('launch', 'search');
    // The query; a voice launch without one carries no vq, not "undefined".
    if (intentParam != null) search.set('vq', intentParam);
  }

  // Some launchers fill deeplinkingParams' $CONTENTID with "v=<id>", giving
  // "v=v=<id>", bare or inside a YouTube address (LG voice search, webOS 26).
  // Only the first v is fixed; every other parameter stays, in its place.
  const videoId = ytURL.searchParams.get('v');
  if (videoId && videoId.startsWith('v=')) {
    const fixed = new URLSearchParams();
    let first = true;
    ytURL.searchParams.forEach((value, key) => {
      if (first && key === 'v') {
        first = false;
        value = value.substring(2);
      }
      fixed.append(key, value);
    });
    ytURL.search = fixed.toString();
  }

  if (ytURL.searchParams.get('theme') === 'k') {
    ytURL.searchParams.delete('env_forceFullAnimation');
    ytURL.searchParams.delete('env_enableWebSpeech');
    ytURL.searchParams.delete('env_enableVoice');
  }

  window.location.href = ytURL.toString();
}
