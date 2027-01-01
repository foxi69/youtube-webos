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

// A video's address as phones and other apps hand it over; none of these pages is the TV app's.
// A list's (/embed/videoseries) and a channel's (/embed/live_stream) have words as long as an id there.
const VIDEO_ADDRESS = /^(?:(?:https?:\/\/)?(?:(?:(?:www|m|music)\.)?youtube\.com\/(?:watch\/?\?(?:[^#]*&)?v=|(?:shorts|live|embed|v)\/(?!videoseries|live_stream))|youtu\.be\/)|vnd\.youtube(?:\.launch)?:(?:\/\/)?)([\w-]{11})(?![\w-])/i;
const TV_ADDRESS = /^(?:https?:\/\/)?(?:www\.)?youtube\.com\/tv(?=[?#/]|$)/i;

/** A launch's address the way the TV app takes it: a video with its list and start as bare parameters, the app's own page in full. */
function forTV(address) {
  const video = VIDEO_ADDRESS.exec(address);
  if (!video) return address.replace(TV_ADDRESS, 'https://www.youtube.com/tv');
  const list = /[?&]list=([\w-]+)/.exec(address);
  const start = /[?&#](?:t|start)=(\d[\dhms]*)/.exec(address); // 90, 90s or 1m30s: YouTube reads each
  return 'v=' + video[1] + (list ? '&list=' + list[1] : '') + (start ? '&t=' + start[1] : '');
}

export function handleLaunch(params) {
  // Only the names: the values can hold a search, a voice query or a cast
  // pairing code.
  console.info('handleLaunch', params && typeof params === 'object' ? Object.keys(params) : typeof params);
  let ytURL = getYTURL();
  let { target, contentTarget = target } = params ?? {};

  if (typeof contentTarget === 'string') {
    contentTarget = forTV(contentTarget);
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
    const query = ytURL.searchParams;
    const pairs = [];
    let first = true;
    query.forEach((value, key) => {
      if (first && key === 'v') {
        first = false;
        value = value.substring(2);
      }
      pairs.push([key, value]);
    });
    // Through searchParams: the legacy polyfill keeps its own copy of it and
    // does not follow a write to url.search.
    pairs.forEach((pair) => {
      query.delete(pair[0]);
    });
    pairs.forEach((pair) => {
      query.append(pair[0], pair[1]);
    });
  }

  if (ytURL.searchParams.get('theme') === 'k') {
    ytURL.searchParams.delete('env_forceFullAnimation');
    ytURL.searchParams.delete('env_enableWebSpeech');
    ytURL.searchParams.delete('env_enableVoice');
  }

  // The same address up to the hash loads nothing by itself: the same voice search again did nothing.
  const next = ytURL.toString();
  const sameButHash = next.indexOf('#') !== -1 && next.split('#')[0] === window.location.href.split('#')[0];
  window.location.href = next;
  if (sameButHash) window.location.reload();
}
