/**
 * Launch parameters and the address they open. Apart from utils.js, as index.js,
 * the small page that only redirects to youtube.com/tv, must not run what
 * utils.js does when it is imported. utils.js re-exports them.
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

/** Loads the app again as its icon opens it, not on the video, the search or the cast it was started with. */
export function restartApp() {
  window.history.replaceState(null, '', getYTURL().toString());
  window.location.reload();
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

// A video's address as phones and other apps hand it over. A list's (/embed/videoseries) and a
// channel's (/embed/live_stream) are left out: these words are as long as an id.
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
  // Only the names: the values can hold a search or a cast pairing code.
  console.info('handleLaunch', params && typeof params === 'object' ? Object.keys(params) : typeof params);
  let ytURL = getYTURL();
  let { target, contentTarget = target } = params ?? {};

  if (typeof contentTarget === 'string') {
    contentTarget = forTV(contentTarget);
    const sameOrigin = sameOriginURL(contentTarget, ytURL.origin);
    if (sameOrigin) {
      // A YouTube address (LG's deeplinkingParams, voice search) keeps its own
      // parameters and hash and gets the flags above it lacks: without
      // env_enableVoice YouTube hides the microphone button.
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

  // Some launchers give "v=v=<id>" (LG voice search). Only the first v is
  // fixed; every other parameter stays in its place.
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
    // Through searchParams: the polyfill for old engines does not follow a
    // write to url.search.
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

  // An address that differs only in its hash loads nothing by itself, so it is reloaded.
  const next = ytURL.toString();
  const sameButHash = next.indexOf('#') !== -1 && next.split('#')[0] === window.location.href.split('#')[0];
  window.location.href = next;
  if (sameButHash) window.location.reload();
}
