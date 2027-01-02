/**
 * Audio-Only Mode (the Toggle Audio-Only Mode action): hides the picture and
 * lets the sound play on. A class on <html>, so it survives YouTube replacing
 * the <video>. It ends as the video is left, and waits while a page lies over
 * it.
 *
 * With Audio-Only Mode Streams Audio Only on, the video is loaded again as
 * sound alone, so no picture is downloaded or decoded; at speeds other than 1x
 * the picture is only hidden (atNormalSpeed). An album track, which YouTube
 * itself shows as a page with its cover, comes as sound alone from the start.
 *
 * From jesvijonathan's fork via anikettuli's PR (NicholasBly/youtube-webos
 * #146) and VacuumTube's Music Mode.
 */
import { configRead } from './config.js';
import { showNotification } from './notifications.js';
import { isWatchAddress, isWatchPage, playerVideoId, SELECTORS, videoIdOf } from './utils.js';
import { isSearchedVideoBack, isSearchOverVideo } from './search-over-video.js';
import { onVideoLeft } from './video-left.js';
import { captionsToKeep, keepCaptions, noteReload, reloadPlace } from './speed/player-state.js';

const CLASS = 'foxtended-audio-only';
// The music video type of YouTube's own audio-only playback on TVs.
const AUDIO_ONLY_TYPE = 'MUSIC_VIDEO_TYPE_ATV';

// The album tracks that came as sound alone because YouTube hides their video.
const hiddenTracks = new Set();
const HIDDEN_TRACKS_MAX = 50;

// Asked for: the mode is on with Audio-Only Mode Streams Audio Only.
let streaming = false;

// The video left playing behind the search (search-over-video.js): opening
// another one from there ends the mode.
let searchedFrom = null;

let stopKeepingCaptions = null;

// The TV player plays the sound alone at 1x only: at any other speed it stalls.
// A speed change loads the video again, so that load decides.
function atNormalSpeed() {
  try {
    const speed = typeof window !== 'undefined' && window.foxtendedSpeed;
    return !speed || typeof speed.getSpeed !== 'function' || speed.getSpeed() === 1;
  } catch {
    return true;
  }
}

/** Whether every player response is made audio-only now. */
function streamsAudioOnly() {
  return streaming && atNormalSpeed();
}

const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Makes a player response (or the one inside a watch response) audio-only where
 * it is to be: playAudioOnly, and the music video type. Returns how many it
 * changed.
 */
export function makeAudioOnly(data) {
  let changed = 0;
  const holders = [data, data && data.playerResponse];
  for (let i = 0; i < holders.length; i++) {
    const response = holders[i];
    if (!isObject(response) || !isObject(response.streamingData) || !isObject(response.videoDetails)) continue;
    if (i === 1 && response === data) continue;
    const { videoId, musicVideoType } = response.videoDetails;
    // YouTube hides the video of an album track on its page. A preview is no such page.
    const hidden = musicVideoType === AUDIO_ONLY_TYPE && isWatchPage() && configRead('audioOnlyStream') && atNormalSpeed();
    hiddenTracks.delete(videoId);
    if (hidden) {
      if (hiddenTracks.size >= HIDDEN_TRACKS_MAX) hiddenTracks.delete(hiddenTracks.values().next().value);
      hiddenTracks.add(videoId);
    }
    if (!hidden && !streamsAudioOnly()) continue;
    if (searchedFrom && videoId !== searchedFrom) continue;
    if (!isObject(response.playerConfig)) response.playerConfig = {};
    if (!isObject(response.playerConfig.audioConfig)) response.playerConfig.audioConfig = {};
    response.playerConfig.audioConfig.playAudioOnly = true;
    response.videoDetails.musicVideoType = AUDIO_ONLY_TYPE;
    changed++;
  }
  return changed;
}

function getPlayer() {
  return document.getElementById(SELECTORS.PLAYER_ID) || document.querySelector('.html5-video-player');
}

/** The video playing, loaded again where it is: the next player response decides audio or picture. */
function reloadCurrentVideo() {
  const player = getPlayer();
  if (!player || typeof player.loadVideoById !== 'function') return false;
  try {
    const data = typeof player.getVideoData === 'function' ? player.getVideoData() : null;
    const videoId = data && (data.video_id || data.videoId);
    if (!videoId) return false;
    const at = reloadPlace(videoId, Math.max(0, Number(player.getCurrentTime && player.getCurrentTime()) || 0));
    // Paused, or cued by the reload before and not played yet.
    const state = typeof player.getPlayerState === 'function' ? player.getPlayerState() : -1;
    const paused = state === 2 || state === 5;
    // The TV player's reload drops the subtitles: put back as the speed reload does.
    const captions = captionsToKeep(player, videoId);
    if (stopKeepingCaptions) stopKeepingCaptions();
    // A paused video is cued, not loaded: it keeps its time and waits for the
    // viewer's Play.
    if (paused && typeof player.cueVideoById === 'function') player.cueVideoById({ videoId, startSeconds: at });
    else player.loadVideoById(videoId, at);
    noteReload(videoId, at, captions);
    stopKeepingCaptions = captions ? keepCaptions(window, player, captions, videoId) : null;
    return true;
  } catch (e) {
    console.warn('[AudioOnly] Reloading the video failed:', e);
    return false;
  }
}

/** Toggle Audio-Only Mode: on or off, with a notice. */
export function toggleAudioOnly() {
  const on = document.documentElement.classList.toggle(CLASS);
  const before = streamsAudioOnly();
  streaming = on && !!configRead('audioOnlyStream');
  // No reload where the stream stays as it is (at speeds other than 1x the
  // picture is only hidden, and that of an album track never came). With no
  // video to load again, the stream changes with the next one, and the notice
  // says so.
  const reloaded = streamsAudioOnly() === before || hiddenTracks.has(playerVideoId()) || reloadCurrentVideo();
  showNotification(`Sound only ${on ? 'on' : 'off'}${reloaded ? '' : ' from the next video'}`);
  return on;
}

if (typeof window !== 'undefined') {
  const { classList } = document.documentElement;
  // The video a page was opened over with the mode on, and whether its stream is the sound alone.
  let waiting = null;
  const end = () => {
    classList.remove(CLASS);
    // The next video opened loads with its picture.
    streaming = false;
    searchedFrom = null;
    waiting = null;
  };
  const wait = () => {
    searchedFrom = null;
    // One page after another over the video, or never on.
    if (!classList.contains(CLASS)) return;
    const stream = streaming;
    end();
    waiting = { id: playerVideoId(), stream };
  };
  /** On again for the video it was on for, if that is the one now opened. */
  const goOnWith = (videoId) => {
    if (waiting.id && waiting.id === videoId) {
      classList.add(CLASS);
      streaming = waiting.stream;
    }
    waiting = null;
  };
  const openedAgain = () => {
    if (searchedFrom) {
      const back = isSearchedVideoBack();
      if (back === null) return;
      if (!back) end();
      searchedFrom = null;
    }
    if (!waiting || !isWatchAddress(location.hash)) return;
    // A playlist's address may name none, and the player still has the one before.
    const videoId = videoIdOf(location.hash);
    if (videoId) goOnWith(videoId);
  };
  window.addEventListener('yt-player-state-change', ({ detail }) => {
    if (waiting && detail && detail.state === 1 && detail.videoId && isWatchAddress(location.hash)) goOnWith(detail.videoId);
  });
  window.addEventListener('foxtended-page-update', (e) => {
    if (!e.detail) return;
    if (isSearchOverVideo()) {
      searchedFrom = playerVideoId();
      // Another video could not be told from this one.
      if (!searchedFrom) end();
    } else if (e.detail.isWatch) openedAgain();
    else if (!e.detail.isShorts || searchedFrom) wait();
  });
  window.addEventListener('hashchange', openedAgain);
  onVideoLeft(end);
}
