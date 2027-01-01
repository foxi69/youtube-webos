import { configRead, configAddChangeListener, forceQualityLines, forceQualityOn } from './config.js';
import { showNotification } from './notifications.js';
import { isWebOS25 } from './webos-utils.js';
import { sendKey, REMOTE_KEYS, SELECTORS, SYNTHETIC_KEY_FLAG, isWatchPage, isLiveStream, getVideo, openVideoId, playerVideoId } from './utils.js';
import { isSearchedVideoBack, isSearchOverVideo } from './search-over-video.js';
import { speedCapsQuality, speedKeepsQuality, speedPickedSince, clearSpeedQualityPick, noteForcedQuality, reloadForQuality } from './playback-speed.js';
import { QUALITY_KEY, QUALITY_HEIGHTS, QUALITY_RECORD_MS, levelUpTo, formatsCutAt } from './speed/player-state.js';

const DEBUG = false;

const IS_WEBOS_25 = isWebOS25();
const ONE_YEAR_MS = 31536000000; // 365 * 24 * 60 * 60 * 1000
// The record is rewritten this long before it expires, so Force Max Quality
// does not quietly stop working a year after it was first switched on.
const RENEW_BEFORE_MS = 30 * 24 * 60 * 60 * 1000;
// And once it is this old: five days before YouTube stops counting it.
const RENEW_AGE_MS = QUALITY_RECORD_MS - 5 * 24 * 60 * 60 * 1000;
let cachedQualityExpiration = 0;
let cachedQualityCreation = 0;

// Caching: In-memory cache for localStorage & Config
let cachedQualitySettings = null;
let _shouldForce = false;

let player = null;
let lastVideoId = null;
let initTimer = null;
// The attach a navigation to the watch page put off to the next tick.
let navInitTimer = null;
let isDestroyed = false;
let lastWriteTime = 0;
let statePollingInterval = null;
let lastKnownState = null;
let _isWatchPageCached = false;
let videoBeingProcessed = null;
let kickstartInProgress = false;
// Counts the players let go: a playback enforcer started for one player stops
// once that player is let go, and never plays the next one.
let attachGeneration = 0;

const qualitySetForVideo = new Set();
// Of those, the ones left with a level the viewer had picked: never forced again.
const pickedVideos = new Set();
// How often a video's quality was put back up after the stream fell on its
// own: a second try only after a first that failed.
const relockTries = new Map();
const MAX_RELOCK_TRIES = 2;

// webOS 25 first video fix
let hasKickstarted = false;

// Player States
const STATE_UNSTARTED = -1;
// const STATE_ENDED = 0;
const STATE_PLAYING = 1;
// const STATE_PAUSED = 2;
const STATE_BUFFERING = 3;
// const STATE_CUED = 5;

// A tile preview the watch page carries on (Open Playing Previews Without
// Reloading) keeps playing; forcing the top quality on it would load the
// video again, the very reload the hand-over saves. YouTube raises its quality
// by itself, without a reload (on a webOS 25 TV: from the preview's 1080p to
// 2160p about 25 s in). The next video loaded is forced as before.
let previewSrc = '';
let carriedOver = false;
document.addEventListener('playing', (evt) => {
  const video = evt.target;
  if (video instanceof HTMLVideoElement && !isWatchPage() && !isSearchOverVideo()) previewSrc = video.currentSrc;
  // A video playing in a player built again with no page change.
  else if (dropReplacedPlayer()) handleNavigation();
}, true);
// A new source on the element: whatever plays next was loaded, not carried over.
document.addEventListener('emptied', () => { carriedOver = false; }, true);
window.addEventListener('foxtended-page-update', ({ detail }) => {
  const video = detail && detail.isWatch ? getVideo() : null;
  carriedOver = !!(video && !video.paused && previewSrc && video.currentSrc === previewSrc);
});

function isForceEnabled() {
  return _shouldForce && !carriedOver && (!player?.isInline || !player.isInline()) &&
    !speedCapsQuality() && !speedKeepsQuality(player);
}

async function ensurePlaybackStarts() {
  if (!IS_WEBOS_25 || hasKickstarted || isDestroyed || !player || kickstartInProgress) return;

  kickstartInProgress = true;
  const generation = attachGeneration;
  if (DEBUG) console.info('[VideoQuality] 🚀 Starting playback enforcer...');

  const MAX_ATTEMPTS = 10;
  const INTERVAL_MS = 500;

  // Only the attempts on the watch page count: on a cold start the video can be
  // there long before its page.
  for (let i = 0; i < MAX_ATTEMPTS;) {
    // Its player let go meanwhile (a player built again, or the page left):
    // the in-progress flag, reset then, belongs to the next player.
    if (generation !== attachGeneration) return;
    if (isDestroyed || !player || hasKickstarted || !_shouldForce) {
      kickstartInProgress = false;
      return;
    }
    const onWatchPage = isWatchPage();
    if (onWatchPage) i++;

    try {
      const currentState = player.getPlayerState?.();

      if (currentState === STATE_PLAYING) {
        hasKickstarted = true;
        kickstartInProgress = false;
        if (DEBUG) console.info('[VideoQuality] ✅ Playback verified! Kickstart complete.');

        requestAnimationFrame(() => {
          const controls = document.querySelector('yt-focus-container[idomkey="controls"]');
          const isControlsVisible = controls && controls.classList.contains('MFDzfe--focused');

          if (isControlsVisible) {
            if (DEBUG) console.info('[VideoQuality] 🎮 Controls are focused. Hiding and dismissing...');

            const hideStyle = document.createElement('style');
            hideStyle.textContent = '.GLc3cc { opacity: 0 !important; transition: opacity 0.1s; }';
            document.head.appendChild(hideStyle);

            sendKey(REMOTE_KEYS.UP);
            setTimeout(() => sendKey(REMOTE_KEYS.UP), 250);
            setTimeout(() => sendKey(REMOTE_KEYS.UP), 500);

            setTimeout(() => {
              if (hideStyle.isConnected) hideStyle.remove();
            }, 750);
          }
        });

        return;
      }

      if (DEBUG) console.log(`[VideoQuality] 👊 Kick attempt ${i}/${MAX_ATTEMPTS} (State: ${currentState})`);
      // The page's own video, not a preview from Home, which YouTube or Video previews has stopped.
      if (onWatchPage && playerVideoId() === openVideoId()) player.playVideo?.();
    } catch (e) {
      if (DEBUG) console.warn('[VideoQuality] Kick attempt failed:', e);
    }

    // eslint-disable-next-line no-await-in-loop
    await new Promise(resolve => setTimeout(resolve, INTERVAL_MS));
  }

  if (generation !== attachGeneration) return;
  kickstartInProgress = false;
  if (DEBUG && !hasKickstarted) {
    console.warn('[VideoQuality] ⚠️ Playback enforcer timed out without confirming PLAYING state.');
  }
}

// Whether the player has listed this video's levels: [] before the manifest
// loads, or only 'auto'.
function levelsListed() {
  try {
    return (player.getAvailableQualityLevels?.() || []).some((q) => q !== 'auto');
  } catch {
    return false;
  }
}

// The level named for a limit's size (Up to 1440p: hd1440), 'highres' for Max.
function levelNamed(lines) {
  if (!lines) return 'highres';
  const names = Object.keys(QUALITY_HEIGHTS);
  for (let i = 0; i < names.length; i++) if (QUALITY_HEIGHTS[names[i]] === lines) return names[i];
  return levelUpTo(names, lines);
}

// The level to force: for Max the video's best level by name; with Up to the best level the video
// lists up to that size, else its smallest (no hard limit, as with the
// formats). A video read before Up to was set lists them all; one read with
// it lists only those, so its best is that level.
function targetLevel() {
  return levelUpTo(player.getAvailableQualityLevels?.() || [], forceQualityLines(configRead('forceQuality')));
}

// At the level forced already. Max means the best level this video offers
// (the list is best first), not any named level: a 1440p video playing in
// 720p still needs the upgrade.
function isQualityAlreadyMax() {
  if (!player) return false;
  try {
    const target = targetLevel();
    const best = target === 'highres' ? (player.getAvailableQualityLevels?.() || []).find((q) => q !== 'auto') : target;
    return !!best && player.getPlaybackQuality?.() === best;
  } catch {
    return false;
  }
}

/** Whether the record known is the 4320p one, with days left. One from the future (the clock was wrong) YouTube deletes. */
function recordHolds(now) {
  const age = now - cachedQualityCreation;
  return !!cachedQualitySettings && cachedQualitySettings.quality === 4320 && cachedQualitySettings.previousQuality === 4320 &&
    cachedQualityExpiration - now > RENEW_BEFORE_MS && age >= 0 && age < RENEW_AGE_MS;
}

function setLocalStorageQuality() {
  if (!isForceEnabled()) return false;

  const now = Date.now();
  if (now - lastWriteTime < 2000) return false;

  try {
    if (!cachedQualitySettings) {
      const stored = window.localStorage.getItem(QUALITY_KEY);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (parsed && parsed.data) {
            cachedQualitySettings = JSON.parse(parsed.data);
            cachedQualityExpiration = Number(parsed.expiration) || 0;
            cachedQualityCreation = Number(parsed.creation) || 0;
          }
        } catch { /* ignore */ }
      }
    }

    if (recordHolds(now)) return false;

    const innerData = { quality: 4320, previousQuality: 4320 };

    const qualityObj = {
      data: JSON.stringify(innerData),
      creation: now,
      expiration: now + ONE_YEAR_MS
    };

    window.localStorage.setItem(QUALITY_KEY, JSON.stringify(qualityObj));
    cachedQualitySettings = innerData;
    cachedQualityExpiration = qualityObj.expiration;
    cachedQualityCreation = now;
    lastWriteTime = now;

    DEBUG && console.info('[VideoQuality] Set localStorage quality to 4320p');
    return true;
  } catch (e) {
    DEBUG && console.warn('[VideoQuality] Failed to set localStorage quality:', e);
    return false;
  }
}

// The record YouTube writes for a range Force Max Quality set (Up to 720p:
// 720p; Max: 4320, whatever the video's best level, measured on webOS 25) is
// noted, so switching Force Max Quality off removes it too: left, a later
// start's speed reload would take it for the viewer's pick. Kept across
// starts. One written later than this is not ours, nor one written after the
// viewer's first key press since the range (keyAt): a pick in YouTube's menu,
// even of the same level.
const FORCED_RECORD_KEY = 'foxtended-force-record';
const FORCED_RECORD_MS = 5000;
// Until when a key press still counts for the note (no storage read per key after that).
let forcedNoteOpenUntil = 0;
// When the note was taken before the range call, and when a range last took
// this session (setAt, the dev monitor's lamp): marking success keeps `at`,
// so a record the player wrote during the call still counts as ours, and a
// later attempt keeps setAt.
let forcedNoteAt = 0;
let forcedRangeSet = null;
// The time of the record already known as ours when the note was taken: the
// same level asked again writes no new one, and the old one is older than `at`.
let forcedRecordAt = null;

function knownForcedRecordAt() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(QUALITY_KEY) || 'null');
    return parsed && parsed.data && isForcedRecord(parsed, JSON.parse(parsed.data)) ? Number(parsed.creation) : null;
  } catch {
    return null;
  }
}

function noteForcedRecord(level, set) {
  if (set) forcedRangeSet = { setAt: Date.now(), setLevel: level };
  else {
    forcedRecordAt = knownForcedRecordAt();
    forcedNoteAt = Date.now();
  }
  const at = forcedNoteAt;
  forcedNoteOpenUntil = at + FORCED_RECORD_MS;
  const note = { level, at, recordAt: forcedRecordAt, ...forcedRangeSet };
  try { window.localStorage.setItem(FORCED_RECORD_KEY, JSON.stringify(note)); } catch { /* storage denied */ }
}

function noteKeyAfterForcedRange(evt) {
  if (evt.isTrusted === false || evt[SYNTHETIC_KEY_FLAG]) return;
  const now = Date.now();
  if (now > forcedNoteOpenUntil) return;
  forcedNoteOpenUntil = 0;
  try {
    const own = JSON.parse(window.localStorage.getItem(FORCED_RECORD_KEY) || 'null');
    if (own) window.localStorage.setItem(FORCED_RECORD_KEY, JSON.stringify({ ...own, keyAt: now }));
  } catch { /* storage denied */ }
}

/** Whether YouTube's quality record `parsed` (with its `data`) is the one a Force Max Quality range wrote. */
function isForcedRecord(parsed, data) {
  let own;
  try { own = JSON.parse(window.localStorage.getItem(FORCED_RECORD_KEY) || 'null'); } catch { return false; }
  if (!own || typeof own.at !== 'number' || typeof own.level !== 'string') return false;
  const created = Number(parsed.creation);
  if (typeof own.recordAt === 'number' && created === own.recordAt) return true;
  if (!(created >= own.at && created <= own.at + FORCED_RECORD_MS)) return false;
  if (typeof own.keyAt === 'number' && created >= own.keyAt) return false;
  return QUALITY_HEIGHTS[own.level] === data.quality;
}

// A record older than this is no pick made on the video playing: when it
// opened, or when Force Max Quality was turned on, which releases a pick.
let pickSince = 0;

/** Whether the viewer has picked a level in YouTube's menu since `pickSince`. */
function viewerPicked() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(QUALITY_KEY) || 'null');
    const data = parsed && parsed.data ? JSON.parse(parsed.data) : null;
    if (!data || data.quality === 4320 || !(Number(parsed.creation) >= pickSince)) return false;
    return !isForcedRecord(parsed, data) && speedPickedSince(pickSince);
  } catch {
    return false;
  }
}

/**
 * A level the viewer picked in YouTube's menu on the video playing stays, also
 * when the mode moves between Max and Up to: the video counts as done. True if so.
 */
function keepViewerPick() {
  let videoId = null;
  try { videoId = player?.getVideoData?.()?.video_id; } catch { /* none */ }
  if (!videoId || !viewerPicked()) return false;
  qualitySetForVideo.add(videoId);
  return true;
}

/**
 * Switching the option off drops the 4320p record this module wrote and the
 * one YouTube wrote for its range, so the app goes back to choosing the
 * quality itself instead of staying pinned.
 * A record the viewer set through YouTube's own menu is left alone.
 */
function clearLocalStorageQuality() {
  try {
    const stored = window.localStorage.getItem(QUALITY_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      const data = parsed && parsed.data ? JSON.parse(parsed.data) : null;
      if (data && ((data.quality === 4320 && data.previousQuality === 4320) || isForcedRecord(parsed, data))) {
        window.localStorage.removeItem(QUALITY_KEY);
      }
    }
  } catch { /* ignore */ }
  try { window.localStorage.removeItem(FORCED_RECORD_KEY); } catch { /* storage denied */ }
  cachedQualitySettings = null;
  cachedQualityExpiration = 0;
  // Switched back on at once, the record must be written again, not throttled.
  lastWriteTime = 0;
}

// --- webOS 25: playback position after the quality switch ---
// Changing the quality range makes YouTube reload the <video>. On webOS 25 the
// reloaded element sometimes does not seek back to the playback position: the
// player keeps buffering around the position while the element waits at 0, so
// the video never starts. It happens when playback resumes from a non-zero
// position (a video opened from its home screen preview, or resumed from the
// watch history). If the element is still out of step once it has loaded, it
// is seeked back to the player's position, once. From Bouliw's fork,
// webosbrew/youtube-webos#493 (fork watch #76).
const RESTORE_WATCH_MS = 15000;
const RESTORE_TICK_MS = 500;
let restoreTimer = null;

function stopPositionRestore() {
  if (restoreTimer) {
    clearInterval(restoreTimer);
    restoreTimer = null;
  }
}

function isBuffered(video, position) {
  const ranges = video.buffered;
  for (let i = 0; i < ranges.length; i++) if (ranges.start(i) <= position && position <= ranges.end(i)) return true;
  return false;
}

function restorePositionAfterReload() {
  stopPositionRestore();
  if (!IS_WEBOS_25 || !player || typeof player.getCurrentTime !== 'function') return;

  const watched = player;
  let videoId = null;
  try { videoId = watched.getVideoData?.()?.video_id || null; } catch { /* ignore */ }
  const start = Date.now();
  let stalledChecks = 0;

  restoreTimer = setInterval(() => {
    try {
      if (isDestroyed || player !== watched || Date.now() - start > RESTORE_WATCH_MS ||
        watched.getVideoData?.()?.video_id !== videoId) {
        stopPositionRestore();
        return;
      }
      const video = getVideo();
      if (!video) return;
      const position = watched.getCurrentTime();
      const stalled = !video.seeking &&
        video.readyState >= 1 && // HAVE_METADATA
        video.readyState < 3 && // HAVE_FUTURE_DATA
        position > 1 &&
        Math.abs(video.currentTime - position) > 1 &&
        // On a long live stream the two positions are not on one scale.
        (isLiveStream(watched, video) !== true || isBuffered(video, position));
      if (!stalled) {
        stalledChecks = 0;
        return;
      }
      // The player gets a chance to seek on its own first.
      if (++stalledChecks < 2) return;
      stopPositionRestore();
      DEBUG && console.warn(`[VideoQuality] Restoring playback position (${video.currentTime} -> ${position})`);
      video.currentTime = position;
    } catch {
      stopPositionRestore();
    }
  }, RESTORE_TICK_MS);
}

function setQualityOnPlayer() {
  if (!player || !isForceEnabled() || isDestroyed) {
    return { success: false, upgraded: false };
  }

  // Whether the range call went through: a failure after it (in the calls
  // that follow) leaves the range set, and the video reloading.
  let rangeSet = false;
  try {
    if (!player.setPlaybackQualityRange) {
      return { success: false, upgraded: false, rangeSet };
    }

    if (isQualityAlreadyMax()) {
      return { success: true, upgraded: false };
    }

    const previousQuality = player.getPlaybackQuality?.();
    DEBUG && console.log('[VideoQuality] Upgrading quality from:', previousQuality);

    const level = targetLevel();
    noteForcedQuality();
    noteForcedRecord(level);
    player.setPlaybackQualityRange(level, level);
    rangeSet = true;
    // The player took the range (the dev monitor's lamp reads this).
    noteForcedRecord(level, true);
    player.setPlaybackQuality?.(level);
    restorePositionAfterReload();

    const afterQuality = player.getPlaybackQuality?.();
    const qualityLabel = player.getPlaybackQualityLabel?.();

    DEBUG && console.info('[VideoQuality] ✅ Quality upgraded to:', afterQuality, qualityLabel);

    return {
      success: true,
      upgraded: true,
      previousQuality,
      newQuality: qualityLabel || afterQuality
    };
  } catch (e) {
    DEBUG && console.warn('[VideoQuality] Error setting quality:', e);
    return { success: false, upgraded: false, rangeSet };
  }
}

function notifyIfUpgraded(result) {
  if (result && result.upgraded) {
    setTimeout(() => {
      try {
        // The switch is asynchronous: only say so once the player moved.
        if (isDestroyed || !player) return;
        const quality = player.getPlaybackQuality?.();
        if (!quality || quality === result.previousQuality) return;
        const finalQuality = player.getPlaybackQualityLabel?.() || quality;
        showNotification(`Video quality upgraded to ${finalQuality}`);
        DEBUG && console.info('[VideoQuality] Notification shown:', finalQuality);
      } catch { /* no toast rather than a wrong one */ }
    }, 500);
  }
}

function interceptAndUpgradeQuality(videoId) {
  if (!player || !isForceEnabled() || isDestroyed) return;

  if (videoBeingProcessed === videoId) return;

  if (isQualityAlreadyMax()) {
    qualitySetForVideo.add(videoId);
    return;
  }

  videoBeingProcessed = videoId;
  DEBUG && console.info('[VideoQuality] 🛑 Intercepting playback to upgrade quality:', videoId);

  const currentState = player.getPlayerState?.();
  const wasPlaying = currentState === STATE_PLAYING;
  // The frames below belong to this player: one let go meanwhile (a player
  // built again, or the page left) leaves them nothing to do, and the next
  // player is never played for this one.
  const owner = player;

  try {
    if (wasPlaying) player.pauseVideo?.();
  } catch { /* ignore */ }

  requestAnimationFrame(() => {
    if (player !== owner) return;
    // The levels gone by now (a list being rebuilt): no range, as an Up to
    // limit would ask for a level the player may not list and ignore, and the
    // video would count as done. Playback goes on; the next state event, with
    // the levels listed, tries again. So does the way back from a search opened
    // over the video meanwhile (catchUpAfterSearch).
    const result = levelsListed() && !isSearchOverVideo() ? setQualityOnPlayer() : { success: false, upgraded: false, rangeSet: false };

    // A range that went through counts too: the video reloads at it, and
    // setting it again on the next state change would reload it again.
    if (result.success || result.rangeSet) {
      qualitySetForVideo.add(videoId);
    }

    requestAnimationFrame(() => {
      if (player !== owner) return;
      if (wasPlaying) {
        try {
          player.playVideo?.();
        } catch { /* ignore */ }
      }
      notifyIfUpgraded(result);
      videoBeingProcessed = null;
    });
  });
}

// A video that started at its best level is left without a range (setting
// one reloads the video on webOS 25), and the adaptive stream then fell to
// 1080p for half a minute after a seek; one that got the range fell too
// once. When the picture gets smaller below the best level, the range is set
// again, once per video (one that failed before the range was set gets one
// more try). Not over a level picked by hand in YouTube's menu: the player's
// preference is then that level, not 'auto' or 'highres'.
// ponytail: once per video; a stream that falls again stays down, a timed
// retry would be the next step if that shows up.
function onVideoResize(evt) {
  if (!evt || !evt.target || evt.target.tagName !== 'VIDEO') return;
  if (!player || isDestroyed || !isForceEnabled() || !isWatchPage() || videoBeingProcessed) return;
  try {
    const videoId = player.getVideoData?.()?.video_id;
    const tries = relockTries.get(videoId) || 0;
    if (!videoId || !qualitySetForVideo.has(videoId) || pickedVideos.has(videoId) || tries >= MAX_RELOCK_TRIES) return;
    const preference = player.getUserPlaybackQualityPreference?.() || 'auto';
    // Max's own level, which it names now, is no pick either. Up to is left as it was.
    const maxLevel = forceQualityLines(configRead('forceQuality')) ? null : targetLevel();
    if (preference !== 'auto' && preference !== 'highres' && preference !== maxLevel) return;
    if (!levelsListed() || isQualityAlreadyMax()) return;
    relockTries.set(videoId, tries + 1);
    DEBUG && console.info('[VideoQuality] Fell to', player.getPlaybackQuality?.(), '- setting the range again');
    const result = setQualityOnPlayer();
    // The range set (a later call may still have thrown): no more for this
    // video, another try would only reload it again. Failed before the range
    // was set: one more try on a later resize, not one on every resize.
    if (result.success || result.rangeSet) relockTries.set(videoId, MAX_RELOCK_TRIES);
    notifyIfUpgraded(result);
  } catch { /* the next resize */ }
}

// --- Show Video Quality on Start ---
// A few seconds after a video starts playing, a toast with the quality it
// plays in (e.g. 1080p60), once per video (NicholasBly/youtube-webos#72). The
// delay lets the adaptive stream (and Force Max Quality) settle first.
const QUALITY_TOAST_DELAY_MS = 4000;
let qualityToastVideoId = null;
let qualityToastTimer = null;

function clearQualityToast() {
  if (qualityToastTimer) {
    clearTimeout(qualityToastTimer);
    qualityToastTimer = null;
  }
}

/** The quality the video plays in ("1080p60"), or null when it is not known. */
export function playingQualityLabel() {
  try {
    const label = player?.getPlaybackQualityLabel?.();
    if (label) return label;
  } catch { /* ignore */ }
  // The picture itself: the shorter side, so a portrait video reads right too.
  const video = getVideo();
  if (video && video.videoHeight) return `${Math.min(video.videoWidth || video.videoHeight, video.videoHeight)}p`;
  try {
    const height = QUALITY_HEIGHTS[player?.getPlaybackQuality?.()];
    if (height) return `${height}p`;
  } catch { /* ignore */ }
  return null;
}

function scheduleQualityToast(actualState) {
  // The watch page only: attached at the start of the app, the player also
  // reports the tile previews that play in it on Home.
  if (actualState !== STATE_PLAYING || !/^(?:start|both)$/.test(configRead('showVideoQuality')) || !isWatchPage()) return;
  let videoId = null;
  try { videoId = player.getVideoData?.()?.video_id || null; } catch { /* ignore */ }
  if (!videoId || videoId === qualityToastVideoId) return;
  qualityToastVideoId = videoId;
  clearQualityToast();
  qualityToastTimer = setTimeout(() => {
    qualityToastTimer = null;
    if (isDestroyed || !player) return;
    try {
      // Still the same video, and still playing.
      if (player.getVideoData?.()?.video_id !== videoId) return;
      if (player.getPlayerState?.() !== STATE_PLAYING) {
        // Paused or buffering: the next time it plays tries again.
        qualityToastVideoId = null;
        return;
      }
    } catch { return; }
    const label = playingQualityLabel();
    if (label) showNotification(`Playing in ${label}`);
  }, QUALITY_TOAST_DELAY_MS);
}

// Registered on YouTube's own player: an error of ours must not reach its
// event dispatch, where it would stop the player's other listeners.
function onPlayerStateChange(state) {
  try {
    handleStateChange(state);
  } catch (e) {
    console.warn('[VideoQuality] State change handler failed:', e);
  }
}

/** Notes the video the player has; true when it is another one than before. */
function noteVideo(videoId) {
  if (!videoId || videoId === lastVideoId) return false;
  // Opened again later it is checked again: YouTube starts it at the level
  // picked on another video by then. One picked on it stays.
  if (viewerPicked()) {
    pickedVideos.add(lastVideoId);
    // Also one nothing was forced on: above 1x, or a preview carried over.
    qualitySetForVideo.add(lastVideoId);
  }
  if (!pickedVideos.has(lastVideoId)) {
    qualitySetForVideo.delete(lastVideoId);
    relockTries.delete(lastVideoId);
  }
  lastVideoId = videoId;
  pickSince = Date.now();
  DEBUG && console.info('[VideoQuality] 🎬 New video:', videoId);
  return true;
}

function handleStateChange(state) {
  if (isDestroyed || !player) return;

  const actualState = (state && state.data !== undefined) ? state.data : state;

  // Publish FIRST. This event is shared infrastructure: the clock,
  // SponsorBlock, playback speed, the quality tag, the subtitles, the panel
  // and the queue all subscribe to it.
  // It must not be suppressed by an unrelated quality setting.
  // The video the player has now, read here: lastVideoId is quality forcing's
  // own and kept only while it is on (and is the previous video's on a new
  // one's first event), so the video queue never saw the video it opened play.
  let currentVideoId = null;
  try { currentVideoId = player.getVideoData?.()?.video_id || null; } catch { /* none yet */ }
  window.dispatchEvent(new CustomEvent('yt-player-state-change', {
    detail: { state: actualState, videoId: currentVideoId }
  }));

  scheduleQualityToast(actualState);

  // Everything below is quality forcing only, which can load the video again: not
  // under the search, but after it (catchUpAfterSearch).
  if (!_shouldForce || isSearchOverVideo()) return;
  // The panel row still moving (applyToPlayingVideo pending): a state event
  // meanwhile (buffering) must not force a mode stepped through on the way.
  if (applyNowTimer !== null) return;

  try {
    const videoData = player.getVideoData?.();
    const videoId = videoData?.video_id;

    if (!videoId) return;

    if (noteVideo(videoId) && actualState === STATE_UNSTARTED) setLocalStorageQuality();

    if (qualitySetForVideo.has(videoId) || keepViewerPick()) {
      if (actualState === STATE_PLAYING) ensurePlaybackStarts();
      return;
    }

    switch (actualState) {
      // On any of these events until a request went through, not only the
      // video's first: its levels may not be listed yet then.
      case STATE_UNSTARTED:
      case STATE_BUFFERING:
        if (levelsListed()) {
          const result = isQualityAlreadyMax() ? { success: true } : setQualityOnPlayer();
          notifyIfUpgraded(result);
          if (result.success || result.rangeSet) qualitySetForVideo.add(videoId);
        }
        break;

      case STATE_PLAYING:
        // Nothing to compare with yet: pausing to upgrade would be for nothing.
        if (!levelsListed()) break;
        if (!isQualityAlreadyMax()) {
          interceptAndUpgradeQuality(videoId);
        } else {
          qualitySetForVideo.add(videoId);
        }
        break;
    }

    ensurePlaybackStarts();
  } catch (e) {
    DEBUG && console.warn('[VideoQuality] Error in state change handler:', e);
  }
}

function startStatePolling() {
  if (statePollingInterval) return;

  DEBUG && console.info('[VideoQuality] Starting state polling (Fallback)');

  statePollingInterval = setInterval(() => {
    if (isDestroyed || !player) {
      stopStatePolling();
      return;
    }
    try {
      const state = player.getPlayerState?.();
      if (state !== lastKnownState) {
        lastKnownState = state;
        handleStateChange(state);
      }
    } catch { /* ignore */ }
  }, 250);
}

function stopStatePolling() {
  if (statePollingInterval) {
    clearInterval(statePollingInterval);
    statePollingInterval = null;
  }
}

export function destroyVideoQuality() {
  DEBUG && console.info('[VideoQuality] Destroying');

  isDestroyed = true;
  attachGeneration++;
  stopPositionRestore();

  if (initTimer) {
    clearTimeout(initTimer);
    initTimer = null;
  }
  clearTimeout(navInitTimer);
  navInitTimer = null;

  stopStatePolling();
  clearQualityToast();
  qualityToastVideoId = null;

  if (player) {
    try {
      player.removeEventListener?.('onStateChange', onPlayerStateChange);
    } catch { /* ignore */ }
  }

  player = null;
  lastVideoId = null;
  lastKnownState = null;
  qualitySetForVideo.clear();
  pickedVideos.clear();
  relockTries.clear();
  videoBeingProcessed = null;
  _isWatchPageCached = false;
  kickstartInProgress = false;
  // Don't reset hasKickstarted here so it persists for the session
}

export function initVideoQuality() {
  if (initTimer || player) return;

  DEBUG && console.info('[VideoQuality] Initializing');

  isDestroyed = false;
  _isWatchPageCached = true;

  _shouldForce = forceQualityOn(configRead('forceQuality'));
  // Off at the start: a record of ours left from before (the old on/off
  // switch, or a run that ended forcing) goes, or YouTube keeps forcing it.
  if (!_shouldForce) clearLocalStorageQuality();

  setLocalStorageQuality();

  const attach = () => {
    if (isDestroyed) return true;

    const p = document.getElementById(SELECTORS.PLAYER_ID);
    if (!p || !p.setPlaybackQualityRange || !p.isConnected) {
      return false;
    }

    try {
      player = p;
      let listenerAttached = false;

      try {
        if (player.addEventListener) {
          player.addEventListener('onStateChange', onPlayerStateChange);
          listenerAttached = true;
          DEBUG && console.log('[VideoQuality] Native listener attached');
        }
      } catch (e) {
        DEBUG && console.warn('[VideoQuality] Event listener failed, falling back to poll:', e);
      }

      if (!listenerAttached) {
        startStatePolling();
      }

      DEBUG && console.info('[VideoQuality] ✅ Attached to player');

      handleStateChange(player.getPlayerState?.());

      return true;
    } catch (e) {
      DEBUG && console.warn('[VideoQuality] Error attaching:', e);
      player = null;
      return false;
    }
  };

  if (attach()) return;

  // Every 200ms for 10s, then - for a player that mounts late, e.g. after a
  // slow start or an ad - once a second for another 50s, then it gives up
  // until the next watch page.
  let attempts = 0;
  const poll = () => {
    if (isDestroyed) {
      clearTimeout(initTimer);
      initTimer = null;
      return;
    }
    if (attach() || attempts++ >= 100) {
      clearTimeout(initTimer);
      initTimer = null;
    } else {
      initTimer = setTimeout(poll, attempts > 50 ? 1000 : 200);
    }
  };

  poll();
}

// YouTube can build the player again without leaving the watch page: the old
// one, out of the page, sends no more state changes. Let it go; the next
// navigation check attaches to the new one. True when it was let go.
function dropReplacedPlayer() {
  if (!player || player.isConnected) return false;
  DEBUG && console.info('[VideoQuality] Player replaced: attaching again');
  destroyVideoQuality();
  return true;
}

// Back from the search: what was missed under it, a change in the panel included.
// Not for a result opened there: the player may still have the old video then.
function catchUpAfterSearch() {
  if (!underSearch || !player || !isWatchPage()) return;
  const back = isSearchedVideoBack();
  if (back === null) return; // asked again as the address changes
  underSearch = false;
  if (!back) return;
  try {
    const videoId = player.getVideoData?.()?.video_id;
    noteVideo(videoId);
    if (applyNowTimer !== null) return; // the row still moving: the timer applies it
    if (qualitySetForVideo.has(videoId)) onVideoResize({ target: getVideo() });
    else applyToPlayingVideo();
  } catch { /* the next state change */ }
}

function handleNavigation(event) {
  const isWatch = (event?.detail?.pageType === 'watch') || isWatchPage();
  if (isWatch) dropReplacedPlayer();

  // Also when the attach at the start of the app gave up before a player came
  // (a minute on Home with none): the flag was left set, and the first video
  // opened after that got no player, so no state events at all.
  if (isWatch && (!_isWatchPageCached || (!player && !initTimer))) {
    DEBUG && console.info('[VideoQuality] Navigation: Entering watch page');
    if (!navInitTimer) navInitTimer = setTimeout(() => { navInitTimer = null; initVideoQuality(); }, 0);
  } else if (isWatch && player) {
    // Attached since the start of the app: a video opened from its preview
    // plays on in the same player and sends no new PLAYING.
    try { scheduleQualityToast(player.getPlayerState?.()); } catch { /* the next state change */ }
    catchUpAfterSearch();
  } else if (!isWatch && isSearchOverVideo()) {
    underSearch = true;
  } else if (!isWatch) {
    underSearch = false;
    // Left before the put-off attach ran (Back right away): it must not run.
    clearTimeout(navInitTimer);
    navInitTimer = null;
    if (_isWatchPageCached) {
      DEBUG && console.info('[VideoQuality] Navigation: Leaving watch page');
      destroyVideoQuality();
    }
  }
}

// A change of Force Max Quality in the panel, applied to the video playing
// (setupListeners) this long after the row last moved.
const APPLY_NOW_MS = 600;
let applyNowTimer = null;
// A raise chosen while the video was paused: the video it waits for, applied
// once that one plays on (onPlayingAgain).
let raiseOnPlay = null;
// The search lies over the video: nothing is raised meanwhile (handleStateChange).
let underSearch = false;
function onPlayingAgain() {
  if (!raiseOnPlay) return;
  const waited = raiseOnPlay;
  raiseOnPlay = null;
  let id = null;
  try { id = player?.getVideoData?.()?.video_id; } catch { /* none */ }
  if (id === waited) applyToPlayingVideo();
}
function applyToPlayingVideo() {
  applyNowTimer = null;
  if (!player || isDestroyed || !isForceEnabled() || !isWatchPage() || videoBeingProcessed || !levelsListed()) return;
  try {
    const videoId = player.getVideoData?.()?.video_id;
    // Also a pick made while the change waited.
    if (!videoId || keepViewerPick()) return;
    // Raised above the limit the video's formats were cut at when it was
    // read: it has nothing bigger to go to, so it is read again where it is.
    // A paused video is left (a load would start it) until it plays on.
    const lines = forceQualityLines(configRead('forceQuality'));
    const cut = formatsCutAt(videoId);
    const video = getVideo();
    if (cut && (!lines || lines > cut) && video && video.paused) {
      raiseOnPlay = videoId;
      return;
    }
    if (cut && (!lines || lines > cut) && video) {
      const level = levelNamed(lines);
      // The record YouTube writes for this range is Force's too.
      noteForcedRecord(level);
      // Checked again once it plays, with all its levels listed.
      qualitySetForVideo.delete(videoId);
      if (reloadForQuality(level)) return;
      noteForcedQuality();
      player.setPlaybackQualityRange(level, level);
      player.loadVideoById(videoId, player.getCurrentTime());
      return;
    }
    const result = isQualityAlreadyMax() ? { success: true } : setQualityOnPlayer();
    if (result.success || result.rangeSet) qualitySetForVideo.add(videoId);
  } catch (e) {
    DEBUG && console.warn('[VideoQuality] Could not apply the new level:', e);
  }
}

function setupListeners() {
  // Registered once for the session, not per attach: the option is also
  // switched off from the home screen, where the module is detached, and the
  // 4320p record it wrote must go then too.
  configAddChangeListener('forceQuality', (evt) => {
    const wasForcing = _shouldForce;
    _shouldForce = forceQualityOn(evt.detail.newValue);
    if (!_shouldForce) {
      clearTimeout(applyNowTimer);
      applyNowTimer = null;
      if (wasForcing) clearLocalStorageQuality();
      return;
    }
    if (!wasForcing) {
      // Not kept while off: a pick made from here on is the playing video's.
      try { noteVideo(player?.getVideoData?.()?.video_id); } catch { /* the next state change */ }
      pickSince = Date.now();
      clearSpeedQualityPick();
      cachedQualitySettings = null;
      setLocalStorageQuality();
    }
    // A new level to force (on, or from Max to Up to and between them):
    // the video playing now gets it at once, once the row stops moving
    // (Off steps through Max on the way to an Up to), unless the viewer
    // picked its quality by hand.
    qualitySetForVideo.clear();
    pickedVideos.clear();
    clearTimeout(applyNowTimer);
    applyNowTimer = null;
    raiseOnPlay = null;
    if (keepViewerPick()) return;
    applyNowTimer = setTimeout(applyToPlayingVideo, APPLY_NOW_MS);
  });

  // Capture: a key the page stops on its way is still the viewer's. So is a
  // press of the Magic Remote's pointer, which picks in the menu with no key.
  window.addEventListener('keydown', noteKeyAfterForcedRange, true);
  window.addEventListener('mousedown', noteKeyAfterForcedRange, true);
  // A paused video whose raise waited plays on (a <video> 'playing', caught on its way down).
  document.addEventListener('playing', onPlayingAgain, true);

  // The picture's size changed (a <video> 'resize', caught on its way down).
  document.addEventListener('resize', onVideoResize, true);

  // YouTube's TV app does not send yt-navigate-finish (none came on a webOS
  // 25 TV over a video opened and left, 2026-11-28; foxtended-page-update below
  // is what catches its navigation). The tests send it to drive one.
  window.addEventListener('yt-navigate-finish', handleNavigation);

  // Passed directly: handleNavigation falls back to isWatchPage() when the
  // event carries no pageType, and foxtended-page-update never does.
  window.addEventListener('foxtended-page-update', handleNavigation);
  window.addEventListener('hashchange', catchUpAfterSearch);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => handleNavigation());
  } else {
    handleNavigation();
  }

  window.addEventListener('beforeunload', destroyVideoQuality);
}

setupListeners();
