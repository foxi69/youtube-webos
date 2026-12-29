import { AudioEngine } from './speed/audio-engine.js';
import { installMseHook, isSupportedSpeed, SUPPORTED_SPEEDS } from './speed/mse-hook.js';
import { keepStretchableAudio, keepNonAv1Video, allowSpeedMenuOnSurround, STRETCHABLE_AUDIO_RE, LEGACY_STRETCHABLE_AUDIO_RE } from './speed/containers.js';
import { getWebOSVersion, isLegacyWebOS } from './webos-utils.js';
import { legacyAudioCodecs } from './speed/legacy-decoder.js';
import { watchPosition } from './speed/position-watch.js';
import { watchChange } from './speed/in-place.js';
import { captionsPicked, captionsToKeep, keepCaptions, noteReload, reloadPlace, moveReloadPlace, readQualityRecord, formatsCutAt, QUALITY_KEY, QUALITY_HEIGHTS, levelUpTo } from './speed/player-state.js';
import { showNotification } from './notifications.js';
import { configRead, configWrite, configAddChangeListener, forceQualityLines, forceQualityOn } from './config.js';
import { openVideoId, playerVideoId, SELECTORS, SYNTHETIC_KEY_FLAG } from './utils.js';

const SPEED_BUTTON_TYPE = 'TRANSPORT_CONTROLS_BUTTON_TYPE_SPEED_BUTTON';
const SPEED_OVERLAY_TYPE = 'CLIENT_OVERLAY_TYPE_VIDEO_PLAYBACK_SPEED';

export function enableSpeedButton(response) {
  const holder =
    response && response.transportControls
      ? response
      : response &&
      response.playerOverlays &&
      response.playerOverlays.playerOverlayRenderer;
  const renderer =
    holder &&
    holder.transportControls &&
    holder.transportControls.transportControlsRenderer;
  if (!renderer || typeof renderer !== 'object') return 0;
  let enabled = 0;
  for (const key of Object.keys(renderer)) {
    const actions = renderer[key];
    if (!Array.isArray(actions)) continue;
    for (const action of actions) {
      if (!action || action.type !== SPEED_BUTTON_TYPE) continue;
      const button = action.button && action.button.buttonRenderer;
      if (!button || !button.isDisabled) continue;
      button.isDisabled = false;
      // A disabled button can carry a command that only says the speed is not
      // available: it gets the one that opens the speed menu.
      if (
        !button.command ||
        !button.command.openClientOverlayAction ||
        button.command.openClientOverlayAction.type !== SPEED_OVERLAY_TYPE
      ) {
        button.command = {
          openClientOverlayAction: { type: SPEED_OVERLAY_TYPE }
        };
      }
      enabled++;
    }
  }
  return enabled;
}

function installSpeedButtonPatch(win, isOn) {
  const json = win.JSON || JSON;
  const original = json.parse;
  const patched = function () {
    const r = original.apply(this, arguments);
    if (
      r &&
      typeof r === 'object' &&
      (r.transportControls ||
        (r.playerOverlays &&
          r.playerOverlays.playerOverlayRenderer &&
          r.playerOverlays.playerOverlayRenderer.transportControls)) &&
      isOn()
    ) {
      enableSpeedButton(r);
    }
    return r;
  };
  json.parse = patched;
  return () => {
    if (json.parse === patched) json.parse = original;
  };
}

// At a speed other than 1x, takes the audio the engine cannot stretch out of
// the player response (speed/containers.js). Without WebCodecs only AAC LC can
// be stretched (`stretchable`).
// With `avoidAv1` (webOS 6 and older) AV1 video goes too above 1x, when a codec
// the TV can play is left (keepNonAv1Video).
function installAudioOfferFilter(win, getSpeed, stretchable, avoidAv1 = false) {
  const json = win.JSON || JSON;
  const original = json.parse;
  const patched = function () {
    const r = original.apply(this, arguments);
    const streaming =
      r &&
      typeof r === 'object' &&
      (r.streamingData || (r.playerResponse && r.playerResponse.streamingData));
    const speed = streaming ? getSpeed() : 1;
    if (speed !== 1) keepStretchableAudio(streaming, stretchable);
    if (avoidAv1 && speed > 1) keepNonAv1Video(streaming, canPlayType(win));
    return r;
  };
  json.parse = patched;
  return () => {
    if (json.parse === patched) json.parse = original;
  };
}

// MSE's own answer for a MIME type (as Force Video Codec narrows it); none to ask: yes.
function canPlayType(win) {
  const ms = win.MediaSource;
  return (mime) => {
    if (!ms || typeof ms.isTypeSupported !== 'function') return true;
    try { return !!ms.isTypeSupported(mime); } catch { return false; }
  };
}

export function enableNativeSpeedMenu(win, isOn = () => true) {
  const proto = (win.Object || Object).prototype;
  const previous = Object.getOwnPropertyDescriptor(proto, 'enableSpeedOptions');
  Object.defineProperty(proto, 'enableSpeedOptions', {
    configurable: true,
    enumerable: false,
    get() {
      return isOn();
    },
    set(value) {
      Object.defineProperty(this, 'enableSpeedOptions', {
        value,
        writable: true,
        configurable: true,
        enumerable: true
      });
    }
  });
  return () => {
    if (previous) Object.defineProperty(proto, 'enableSpeedOptions', previous);
    else delete proto.enableSpeedOptions;
  };
}

function hookRateAssignments(win, controller, now = () => Date.now()) {
  const proto = (win.Object || Object).prototype;
  const previous = Object.getOwnPropertyDescriptor(proto, 'setPlaybackRate');
  Object.defineProperty(proto, 'setPlaybackRate', {
    configurable: true,
    enumerable: false,
    get() {
      return undefined;
    },
    set(fn) {
      if (Object(this) !== this) return;
      // hasOwnProperty, not Object.hasOwn (Chromium 93): this runs on webOS 4-6
      // and 22 too.
      const plain =
        Object.getPrototypeOf(this) === proto &&
        !Object.prototype.hasOwnProperty.call(this, 'constructor');
      Object.defineProperty(this, 'setPlaybackRate', {
        value:
          plain && typeof fn === 'function'
            ? wrapRate(fn, controller, now)
            : fn,
        writable: true,
        configurable: true,
        enumerable: true
      });
    }
  });
  return () => {
    if (previous) Object.defineProperty(proto, 'setPlaybackRate', previous);
    else delete proto.setPlaybackRate;
  };
}

function bindPlayerRate(player, controller) {
  if (
    !player ||
    typeof player.setPlaybackRate !== 'function' ||
    player.__foxtendedSpeedBound
  )
    return false;
  const original = player.setPlaybackRate;
  player.__foxtendedOriginalSetPlaybackRate = original.__foxtendedUnwrapped || original;
  if (!original.__foxtendedUnwrapped)
    player.setPlaybackRate = wrapRate(original, controller, () => Date.now());
  player.__foxtendedSpeedBound = true;
  return true;
}

function wrapRate(original, controller, now) {
  if (original.__foxtendedUnwrapped) return original;
  const wrapped = function (rate) {
    const r = Number(rate);
    // A live stream stalls at another speed: one picked in YouTube's menu is
    // refused there (catch-up rates like 1.03 pass).
    if (r !== 1 && isSupportedSpeed(r) && controller.isLive && controller.isLive()) {
      controller.setSpeed(r);
      return original.call(this, 1);
    }
    const result = original.apply(this, arguments);
    const sinceReload = now() - controller.lastReloadAt();
    if (
      isSupportedSpeed(r) &&
      r !== controller.getSpeed() &&
      sinceReload > IGNORE_AFTER_RELOAD_MS
    ) {
      controller.setSpeed(r, { immediate: true });
    }
    return result;
  };
  wrapped.__foxtendedUnwrapped = original;
  return wrapped;
}

const IGNORE_AFTER_RELOAD_MS = 3000;

export const SPEEDS = [1, 1.25, 1.5, 1.75, 2];

// The reload after Speed up or down waits this long for the next press.
export const RELOAD_DELAY_MS = 800;
// A key that names its speed waits for its notice only, this long at most (a hidden page draws none).
const NOTICE_SHOWN_MS = 250;

export const RESUME_AFTER_PAGE_MS = 1000;

// A change of speed with no reload takes this long at most.
const QUICK_LIMIT_MS = 3000;
// YouTube's player states in which there is one: playing, paused, buffering.
const QUICK_STATES = [1, 2, 3];

// Above this speed the video plays at 1080p at most: the TV cannot decode 2160p
// fast enough.
const CAP_ABOVE = 1;
// Below the cap: where YouTube falls by itself at speed.
const BELOW_1080 = ['hd720', 'large', 'medium', 'small', 'tiny'];
const LEVELS_DOWN = ['hd1080', ...BELOW_1080];
const ABOVE_1080 = ['highres', 'hd2880', 'hd2160', 'hd1440'];
// A change of Force Max Quality applied above 1x this long after the row last moved.
const LIMIT_APPLY_MS = 600;
// YouTube writes its record of our quality range some time after the call, at
// times more than a second. A record of the level we asked for is ours within
// this long of the call, and later too unless the viewer pressed a key in
// between (a pick in the menu).
const OWN_RECORD_MS = 1000;
// The level this controller last asked for, kept across runs of the app: {
// level, from, last } (setRange). A record from an earlier run is that run's
// own cap when it names this level and was written after the call, within
// OWN_RECORD_BEFORE_MS of the last one.
const OWN_RANGE_KEY = 'foxtended-speed-own-range';
const OWN_RECORD_BEFORE_MS = 10000;
// How many of the viewer's last key presses are remembered (installSpeedFeature).
const KEY_TIMES = 16;

/**
 * userKeyAt: how many keys the viewer has pressed; keyPressedBetween(from, to):
 * whether one was pressed after `from` and at or before `to` (Date.now()
 * times).
 */
function createSpeedController({
  win, getPlayer, notify, configRead, codecs, userKeyAt = () => 0, keyPressedBetween = () => true,
  onSpeed = () => { }, bindRate = () => { }
}) {
  let currentSpeed = 1;
  // Another account's speed, loaded while a video played: set once it is left.
  let deferredSpeed = null;
  let deferredFrom = null; // that video's id
  let activeSink = null;
  let pending = null;
  let lastReloadAt = 0;
  let stopPositionWatch = null;
  // The video the position watch is on (stopPositionWatch.running() says if it still is).
  let watchedVideoId = null;
  // The subtitles to put back after a reload: { videoId, captions, landed, keyAt }.
  // Kept until the video plays, so that a second speed change meanwhile does not
  // take over the ones YouTube put on the half-loaded video.
  let keptCaptions = null;
  // Stops the caption checks of the last reload (player-state.js).
  let stopCaptions = () => { };
  // The check that puts YouTube's own speed menu in line after a reload.
  let rateTimer = null;
  // When this controller asked for each quality level ({ from, last, until } by
  // level), the level it asked for last, and the viewer's last pick with the
  // record it was read from (viewerPick).
  const ownRanges = new Map();
  let ownRangeLevel;
  // The last range Force Max Quality set (video-quality.js): the record YouTube
  // writes for it is no pick of the viewer's either.
  let forcedRange = null;
  let lastPick = null;
  let lastPickAt = 0;
  let seenRaw;
  let seenRecord = null;
  // A quality record older than this is from an earlier run of the app: the
  // viewer's pick, unless it is that run's own cap (ownBefore).
  const startedAt = Date.now();
  let ownBefore = null;
  try { ownBefore = JSON.parse(win.localStorage.getItem(OWN_RANGE_KEY)); } catch { /* none known */ }
  let qualityPickVideoId = null;
  // Quick speed change: the hook's changeSpeed (mse-hook.js), the change that runs, what
  // ends the watch after the last one, and whether one has failed: from then on every
  // change is a reload.
  let changeSpeed = null;
  let quickRun = null;
  let stopQuickWatch = () => { };
  let quickFailed = false;

  function isSupported() {
    return typeof win.AudioDecoder !== 'undefined' || !!codecs;
  }

  function enabled() {
    return configRead('enablePlaybackSpeed') !== false;
  }

  // A live stream plays at 1x: faster, it reaches the live edge and stalls. The
  // speed set is kept for the next video that is not live.
  function isLive() {
    try {
      const data = getPlayer()?.getVideoData?.();
      return !!(data && data.isLive);
    } catch {
      return false;
    }
  }

  let liveNoticeAt = 0;
  function refuseLive() {
    // Once per press: the player API and YouTube's own object both pass it on.
    if (Date.now() - liveNoticeAt > 1000) notify('Playback speed is not available on a live stream');
    liveNoticeAt = Date.now();
  }

  // The speed belongs to the watch page and Shorts: a tile preview plays at 1x.
  // Read from the page itself, as the page-update event comes later.
  function onPlaybackPage() {
    const body = win.document && win.document.body;
    if (!body) return true;
    const cl = body.classList;
    return cl.contains(SELECTORS.WATCH_PAGE_CLASS) || cl.contains(SELECTORS.SHORTS_PAGE_CLASS) || underSearch();
  }

  // The video plays on behind the search, and so does its speed.
  function underSearch() {
    return win.document.documentElement.classList.contains(SELECTORS.SEARCH_OVER_VIDEO);
  }

  function getSpeed() {
    if (deferredSpeed !== null && deferredFrom) {
      // The next video, opened with the watch page never left: by itself, or from the search over this one.
      const id = openVideoId();
      if (id && id !== deferredFrom) takeDeferredSpeed();
    }
    return enabled() && isSupported() && !isLive() && onPlaybackPage() ? currentSpeed : 1;
  }

  // A playback set up at 1x that goes on in the watch page (a preview YouTube
  // carries on there, or a MediaSource made before the page turned) is loaded
  // again at the speed once it plays, at most once per video and visit.
  let resumedVideoId = null;
  function resumeOnPlaybackPage() {
    if (getSpeed() === 1 || activeSink || pending) return false;
    const video = win.document && win.document.querySelector('video');
    if (!video || video.paused || video.readyState < 3) return false;
    let id;
    try {
      const player = getPlayer();
      const videoData = player && typeof player.getVideoData === 'function' ? player.getVideoData() : null;
      id = videoData && videoData.video_id;
    } catch {
      // The player between two videos: the next 'playing' tries again.
      return false;
    }
    if (!id || id === resumedVideoId) return false;
    resumedVideoId = id;
    scheduleReload(1, { immediate: true });
    return true;
  }

  function position(player) {
    try {
      return player.getCurrentTime();
    } catch {
      return 0;
    }
  }

  /** The id of the video the player has; null when it names none (between two videos it can throw). */
  function idOn(player) {
    try {
      return player.getVideoData().video_id || null;
    } catch {
      return null;
    }
  }

  function scheduleReload(fromSpeed, { immediate = false, afterNotice = false } = {}) {
    const player = getPlayer();
    if (!player) return;
    if (pending) {
      win.clearTimeout(pending.timer);
    } else {
      pending = { videoId: idOn(player), position: position(player), fromSpeed, timer: null };
    }
    const p = pending;
    const run = () => {
      // Made already: of the frames and the timer below the first one makes it.
      if (pending !== p) return;
      pending = null;
      applyReload(p);
    };
    if (immediate) {
      run();
      return;
    }
    // At 0 the video may still be opening, and one left half-watched would start over: the
    // player gets the time to say where it goes on.
    const atOnce = afterNotice && !!(p.position || reloadPlace(p.videoId));
    p.timer = win.setTimeout(run, atOnce ? NOTICE_SHOWN_MS : RELOAD_DELAY_MS);
    // The notice comes up with the second frame (notifications.js), and the reload waits for it:
    // letting the old playback go can hold the page for a while.
    if (atOnce) win.requestAnimationFrame(() => win.requestAnimationFrame(() => win.setTimeout(run, 0)));
  }

  // The quality the viewer picked in YouTube's menu (player-state.js), or null.
  // A record is such a pick unless it comes from this controller's own range or
  // Force Max Quality's; it is judged once: read again unchanged, the pick
  // stays what it was.
  function viewerPick() {
    const now = Date.now();
    let raw;
    try {
      const storage = win.localStorage;
      raw = storage ? storage.getItem(QUALITY_KEY) : null;
    } catch {
      // Storage denied: the pick known so far.
      return lastPick;
    }
    if (raw === seenRaw && !(seenRecord && seenRecord.expires < now)) return lastPick;
    seenRaw = raw;
    seenRecord = readQualityRecord({ getItem: () => raw }, now);
    const record = seenRecord;
    if (!record) {
      lastPick = null;
      return lastPick;
    }
    if (record.at < startedAt) {
      const own = !!ownBefore && record.level === ownBefore.level && record.at >= ownBefore.from &&
        record.at <= ownBefore.last + OWN_RECORD_BEFORE_MS;
      lastPick = own ? null : record.level;
      return lastPick;
    }
    const own = ownRanges.get(record.level);
    const ours = !!own && record.at >= own.from &&
      (record.at < own.until || !keyPressedBetween(own.last, record.at));
    // Force Max Quality's: written after its range, with no key pressed in
    // between (that would be a pick in YouTube's menu).
    const forced = !!forcedRange && record.at >= forcedRange.from && !keyPressedBetween(forcedRange.from, record.at);
    // Force's record replaced whatever was picked before it (on another video, say).
    if (!ours) {
      lastPick = forced ? null : record.level;
      lastPickAt = record.at;
    }
    return lastPick;
  }

  // The record there now is judged first: the same level asked again writes no
  // new one, and the old one would then read as a pick.
  function noteForcedRange() {
    viewerPick();
    forcedRange = { from: Date.now() };
  }

  /** Whether that pick was made since `since`: a cap of our own, written later, leaves an older one standing. */
  function pickedSince(since) {
    return !!viewerPick() && lastPickAt >= since;
  }

  // Whether Force Max Quality leaves this video alone: only the one whose speed
  // reload kept the viewer's pick, while it plays.
  function keepsQuality(watched) {
    if (!lastPick || !qualityPickVideoId || !watched) return false;
    let id;
    try { id = watched.getVideoData()?.video_id; }
    catch { return false; }
    if (id && id !== qualityPickVideoId) qualityPickVideoId = null;
    return !!id && id === qualityPickVideoId;
  }

  /** The video was left (another page than the watch page or Shorts). */
  function leaveVideo() {
    if (underSearch()) return;
    qualityPickVideoId = null;
    if (!onPlaybackPage()) resumedVideoId = null;
    // Not with the watch page still there (the account selector over it): the
    // video plays on, and so does its speed.
    if (deferredSpeed !== null && !onPlaybackPage()) takeDeferredSpeed();
  }

  function takeDeferredSpeed() {
    const next = deferredSpeed;
    deferredSpeed = null;
    dropStaleReload();
    currentSpeed = next;
  }

  // A reload still waiting once the watch page is gone was for the video left.
  function dropStaleReload() {
    if (!pending || onPlaybackPage()) return;
    win.clearTimeout(pending.timer);
    pending = null;
  }

  function clearQualityPick() {
    lastPick = null;
    qualityPickVideoId = null;
  }

  // Sets the player's quality range and notes it as ours. The same level asked
  // again keeps the first call's start, whose record can still be the newest.
  function setRange(player, quality) {
    const level = quality === 'highres' || quality === 'auto' ? null : quality;
    const now = Date.now();
    const own = level === ownRangeLevel ? ownRanges.get(level) : null;
    const from = own ? own.from : now;
    // Noted before the call: the record can be written, and judged
    // (viewerPick), while it runs. A call that throws takes the note back.
    const before = ownRanges.get(level);
    const levelBefore = ownRangeLevel;
    ownRanges.set(level, { from, last: now, until: now + OWN_RECORD_MS });
    ownRangeLevel = level;
    try {
      player.setPlaybackQualityRange(quality, quality);
    } catch (e) {
      if (before) ownRanges.set(level, before);
      else ownRanges.delete(level);
      ownRangeLevel = levelBefore;
      throw e;
    }
    // Kept for the next run only when it is our own cap: a pick of the viewer's
    // that was kept stays theirs after a restart.
    if (level && level !== lastPick) {
      try { win.localStorage.setItem(OWN_RANGE_KEY, JSON.stringify({ level, from, last: now })); } catch { /* storage denied */ }
    }
  }

  // Above CAP_ABOVE: 1080p, or the viewer's own pick when it is lower.
  function capQuality() {
    const pick = viewerPick();
    if (pick && BELOW_1080.indexOf(pick) !== -1) return pick;
    // A lower limit of Force Max Quality's own (Up to 480p) holds above 1x too.
    const lines = forceQualityLines(configRead('forceQuality'));
    if (lines && lines < QUALITY_HEIGHTS.hd1080) {
      for (let i = 0; i < BELOW_1080.length; i++) if (QUALITY_HEIGHTS[BELOW_1080[i]] <= lines) return BELOW_1080[i];
      return BELOW_1080[BELOW_1080.length - 1];
    }
    return 'hd1080';
  }

  /**
   * The next video, opened while the reload of the one before still waited: it was made at the
   * speed set by then, so it is not loaded again.
   */
  function leaveNextVideo(player, fromSpeed) {
    // Back from above 1x, the record YouTube goes by still says the cap. Force
    // Max Quality sets its level on each video itself.
    if (fromSpeed > CAP_ABOVE && currentSpeed <= CAP_ABOVE && !forceQualityOn(configRead('forceQuality'))) {
      try { setRange(player, viewerPick() || 'auto'); } catch { /* it plays on at the quality it has */ }
    }
    // One made before the key, at 1x (a Short loaded ahead), does need the speed.
    resumeOnPlaybackPage();
  }

  function applyReload({ videoId: pressedOn, position: pressedAt, fromSpeed, force }) {
    const player = getPlayer();
    const videoId = player ? idOn(player) : null;
    const isNext = !!pressedOn && videoId !== pressedOn;
    // A MediaSource made between two keys, while the video was still loading, has the speed of
    // that moment: it needs the reload in any case.
    const madeBetween = !!activeSink && activeSink.engine.speed !== currentSpeed;
    if (!force && !madeBetween) {
      if (isNext) {
        leaveNextVideo(player, fromSpeed);
        return;
      }
      if (currentSpeed === fromSpeed) {
        // Back at the speed the key presses started from: the MediaSource that plays is
        // right already, unless it was made at 1x in between. Not after an engine error
        // (force): that one plays without sound.
        resumeOnPlaybackPage();
        return;
      }
    }
    // A live stream plays at 1x already: a reload would only rebuffer it.
    if (!force && isLive()) return;
    if (!force && !isNext && changeQuickly(player, videoId, fromSpeed)) return;
    endQuick();
    // At once, so that the old sound does not play on while the new MediaSource
    // is set up.
    releaseAudioSink();
    // On Home the player still has the video that was left: loading it would play it there.
    if (!onPlaybackPage()) return;
    if (!player) return;
    // From where it plays now, as the video went on through the key wait. A
    // player that cannot say: the time at the key press, or 0 on the next
    // video, as that time was another one's.
    let at = isNext ? 0 : pressedAt;
    try {
      const now = player.getCurrentTime();
      if (Number.isFinite(now) && now > 0) at = now;
    } catch { /* busy: the time at the key press */ }
    // The last reload's checks would put back the subtitles from before it.
    stopCaptions();
    at = placeOf(videoId, at);
    // Read before the quality range below, which can reload the <video> too.
    const reused = !!keptCaptions && !keptCaptions.landed && keptCaptions.videoId === videoId && !captionsPicked();
    if (reused) {
      // Only a key after this reload is the viewer's own choice of subtitles:
      // the ones before it include this speed change.
      keptCaptions.keyAt = userKeyAt();
    } else {
      keptCaptions = { videoId, captions: captionsToKeep(player, videoId), landed: false, keyAt: userKeyAt() };
    }
    setRangeForSpeed(player, videoId, fromSpeed);
    // The player between two videos names none: no reload (as in isLive).
    if (!videoId) return;
    lastReloadAt = Date.now();
    player.loadVideoById(videoId, at);
    restorePosition(player, at, videoId, keptCaptions);
    // YouTube's own menu is told the real speed once the reloaded video has
    // started. A player built again since the key is bound first.
    bindRate();
    if (rateTimer !== null) win.clearTimeout(rateTimer);
    rateTimer = win.setTimeout(() => {
      rateTimer = null;
      tellRate(player);
    }, 2500);
  }

  function tellRate(player) {
    const setRate = player.__foxtendedOriginalSetPlaybackRate;
    if (!setRate || typeof player.getPlaybackRate !== 'function') return;
    try {
      if (player.getPlaybackRate() !== currentSpeed) setRate.call(player, currentSpeed);
    } catch {
      // The menu only shows a stale value; playback itself is unaffected.
    }
  }

  /** The quality to ask for at the speed set now, after `fromSpeed`; null when that is as it was. */
  function rangeForSpeed(player, fromSpeed) {
    if (currentSpeed > CAP_ABOVE) return capQuality();
    if (fromSpeed <= CAP_ABOVE) return null;
    // A pick in YouTube's menu wins over Force Max Quality, whose level is the
    // best within its limit.
    const mode = configRead('forceQuality');
    let levels = levelsOf(player);
    // None listed: the level named for the limit, so it still holds.
    if (!levels.length) levels = Object.keys(QUALITY_HEIGHTS);
    return viewerPick() || (forceQualityOn(mode) ? levelUpTo(levels, forceQualityLines(mode)) : 'auto');
  }

  function levelsOf(player) {
    try {
      const levels = player.getAvailableQualityLevels();
      return Array.isArray(levels) ? levels : [];
    } catch {
      return [];
    }
  }

  function setRangeForSpeed(player, videoId, fromSpeed) {
    qualityPickVideoId = viewerPick() ? videoId : null;
    // A player that fails on the quality still gets the new speed, or the
    // video would go on without sound.
    try {
      const level = rangeForSpeed(player, fromSpeed);
      if (level) setRange(player, level);
    } catch { /* it goes on at the quality it has */ }
  }

  /**
   * Whether the video plays at the quality it is to have at the speed set now.
   * For another one YouTube loads the video again itself.
   */
  function qualityStays(player, fromSpeed) {
    if ((currentSpeed > CAP_ABOVE) === (fromSpeed > CAP_ABOVE)) return true;
    const wanted = rangeForSpeed(player, fromSpeed);
    const height = wanted === 'auto' ? Infinity : QUALITY_HEIGHTS[wanted];
    // The best the video has up to that.
    const best = Math.max(0, ...levelsOf(player).map((level) => QUALITY_HEIGHTS[level] || 0).filter((h) => h <= height));
    return best > 0 && QUALITY_HEIGHTS[player.getPlaybackQuality()] === best;
  }

  /**
   * Changes the speed of the video in the stream that plays (mse-hook.js).
   * False when it takes a reload. When the change fails, the video is loaded
   * again at the speed set.
   */
  function changeQuickly(player, videoId, fromSpeed) {
    if (!changeSpeed || quickFailed || !videoId || !onPlaybackPage()) return false;
    // Its end sees to the speed set by then.
    if (quickRun) return true;
    // The reload before has still to put the video where it was.
    if (keptCaptions && !keptCaptions.landed && keptCaptions.videoId === videoId) return false;
    // At 1x Audio-Only Mode has the sound alone (audio-only.js), and that is another stream.
    if (currentSpeed === 1 && configRead('audioOnlyStream') && win.document.documentElement.classList.contains('foxtended-audio-only')) return false;
    const video = win.document.querySelector('video');
    try {
      if (!video || QUICK_STATES.indexOf(player.getPlayerState()) === -1 || !qualityStays(player, fromSpeed)) return false;
    } catch {
      return false;
    }
    const speed = currentSpeed;
    const change = changeSpeed(video, speed, (at) => player.seekTo(at, true));
    if (!change) return false;
    stopQuickWatch();
    releaseAudioSink();
    const run = { change, speed, timer: null };
    quickRun = run;
    if ((speed > CAP_ABOVE) !== (fromSpeed > CAP_ABOVE)) setRangeForSpeed(player, videoId, fromSpeed);
    // Another video, or this one loaded again: it has the speed set now from its start.
    const left = () => { if (!pending) leaveNextVideo(player, speed); };
    const failed = (e) => {
      if (quickRun !== run) return;
      if (!e.gone) {
        quickLost(video, e);
        return;
      }
      endQuick();
      left();
    };
    run.timer = win.setTimeout(() => failed(new Error('it took too long')), QUICK_LIMIT_MS);
    change.then(() => {
      if (quickRun !== run) return;
      win.clearTimeout(run.timer);
      quickRun = null;
      if (idOn(player) !== videoId) {
        left();
        return;
      }
      bindRate();
      tellRate(player);
      if (currentSpeed !== speed) {
        // Set while the change ran, by a key whose wait is over.
        if (!pending) applyReload({ videoId, position: position(player), fromSpeed: speed });
        return;
      }
      stopQuickWatch = watchChange(win, video, () => {
        if (idOn(player) === videoId) quickLost(video, new Error('the video stands'));
      });
      if (speed > CAP_ABOVE) watchCap(player, videoId);
    }, failed);
    return true;
  }

  function endQuick() {
    stopQuickWatch();
    if (!quickRun) return;
    win.clearTimeout(quickRun.timer);
    quickRun.change.giveUp();
    quickRun = null;
  }

  /** The video in `video` does not go on after a change: loaded again, and so is every later one. */
  function quickLost(video, e) {
    console.warn('[PlaybackSpeed] No change without a reload any more:', e);
    quickFailed = true;
    // The quality was asked for at the speed of that change.
    const fromSpeed = quickRun ? quickRun.speed : currentSpeed;
    endQuick();
    if (win.document.querySelector('video') !== video) return;
    if (pending) {
      pending.force = true;
      return;
    }
    const player = getPlayer();
    if (player) applyReload({ videoId: idOn(player), position: position(player), fromSpeed, force: true });
  }

  /** Where a load of the video goes on from, with the time the player says. */
  function placeOf(videoId, now) {
    return reloadPlace(videoId, stopPositionWatch && watchedVideoId === videoId ? stopPositionWatch.placeFor(now) : now);
  }

  /**
   * Loads the video playing again where it is, at `quality`: for Force Max
   * Quality raised above the limit its formats were cut at. The subtitles and
   * the position come back as after a speed reload, and above 1x the speed's
   * cap holds. False when there is no player or video to load.
   */
  function reloadInPlace(quality) {
    const player = getPlayer();
    if (!player || typeof player.loadVideoById !== 'function') return false;
    let videoId;
    let at;
    try {
      videoId = player.getVideoData().video_id;
      at = player.getCurrentTime();
    } catch {
      return false;
    }
    if (!videoId || !(at >= 0)) return false;
    at = placeOf(videoId, at);
    endQuick();
    releaseAudioSink();
    stopCaptions();
    // A reload of this video that has not played yet keeps the subtitles it
    // noted (as in applyReload).
    if (keptCaptions && !keptCaptions.landed && keptCaptions.videoId === videoId && !captionsPicked()) {
      keptCaptions.keyAt = userKeyAt();
    } else {
      keptCaptions = { videoId, captions: captionsToKeep(player, videoId), landed: false, keyAt: userKeyAt() };
    }
    // A player that fails on the quality still gets the reload, or the video
    // would go on without sound.
    try {
      if (currentSpeed > CAP_ABOVE) {
        setRange(player, capQuality());
      } else {
        noteForcedRange();
        player.setPlaybackQualityRange(quality, quality);
      }
    } catch { /* the raise's reload goes on at the quality it has */ }
    lastReloadAt = Date.now();
    player.loadVideoById(videoId, at);
    restorePosition(player, at, videoId, keptCaptions);
    return true;
  }

  function restorePosition(player, at, videoId, kept) {
    if (stopPositionWatch) stopPositionWatch();
    noteReload(videoId, at, kept.captions);
    // True when it set a range (the watch then knows the video may reload).
    const setCap = () => {
      if (currentSpeed <= CAP_ABOVE) return false;
      // The cap, or the most the video has below it (capFor reads the pick first).
      const cap = capFor(player) || capQuality();
      qualityPickVideoId = lastPick ? videoId : null;
      setRange(player, cap);
      return true;
    };
    // The load drops the range asked before it. Set again before the player
    // picks a format, the cap holds from the start, and the video is not loaded
    // a second time for it.
    try { setCap(); } catch { /* set as it plays */ }
    const onPlaying = () => {
      // A player that fails on the cap still gets its subtitles back: this is
      // called only once.
      let capped = false;
      try { capped = setCap(); } catch { /* the video plays on at the quality it has */ }
      kept.landed = true;
      stopCaptions = keepCaptions(win, player, kept.captions, userKeyAt, kept);
      return capped;
    };
    watchedVideoId = videoId;
    stopPositionWatch = watchPosition(win, player, at, onPlaying, {
      // Below the cap, or below the viewer's own lower pick.
      isLow: () => currentSpeed > CAP_ABOVE && belowCap(player),
      setCap,
      keys: userKeyAt
    }, videoId, () => {
      // Never played: those subtitles belong to that reload only, not to a
      // later one of the video.
      if (keptCaptions === kept && !kept.landed) keptCaptions = null;
    });
  }

  /** A jump of the viewer's while the video loads again: where it goes on from now. Null when none does. */
  function moveReload(seconds) {
    const to = stopPositionWatch ? stopPositionWatch.moveBy(seconds) : null;
    if (to !== null) moveReloadPlace(to);
    return to;
  }

  // The cap, or the highest level the video has below it.
  function capFor(player) {
    const cap = capQuality();
    // Anything but a list (none yet, say) is no levels: no target, the caller falls back.
    let levels = player.getAvailableQualityLevels && player.getAvailableQualityLevels();
    if (!Array.isArray(levels)) levels = [];
    return LEVELS_DOWN.slice(LEVELS_DOWN.indexOf(cap)).find((q) => levels.includes(q)) || null;
  }

  function belowCap(player) {
    // At 1080p or above (or not known) nothing is below a cap: so the stored
    // record (capFor) is not read at each tick of the watch.
    const now = LEVELS_DOWN.indexOf(player.getPlaybackQuality());
    if (now <= 0) return false;
    const target = capFor(player);
    return !!target && now > LEVELS_DOWN.indexOf(target);
  }

  // Raises a next video (autoplay, a tile) that YouTube starts below the cap:
  // above 1x it takes the frames a 60 Hz screen cannot show for dropped ones.
  // The position watch does it once the video has played for a while: raised as
  // it starts, the video stays at 0.
  // Once a playback: a later fall is the connection's, and raised at every
  // play, the video would load again and again. Another video in between gives
  // it its turn again.
  let nextCappedVideoId = null;
  let lastPlayedVideoId = null;
  /** Every play, at any speed: a different video ends the last one's once. */
  function notePlay(player) {
    let videoId;
    try { videoId = player.getVideoData().video_id; } catch { return; }
    if (videoId && videoId !== lastPlayedVideoId) {
      lastPlayedVideoId = videoId;
      nextCappedVideoId = null;
    }
  }
  function capNext(player) {
    if (!belowCap(player)) return;
    let videoId = null;
    try { videoId = player.getVideoData().video_id; } catch { /* tried again on the next play */ }
    // Unnamed, it may be the reload's video: the next play tries again.
    if (!videoId) return;
    if (stopPositionWatch && stopPositionWatch.running() && watchedVideoId === videoId) return;
    // The subtitles of a reload that never played are dropped here: stopping
    // its watch by hand does not call onEnd.
    if (keptCaptions && !keptCaptions.landed && keptCaptions.videoId === watchedVideoId && watchedVideoId !== videoId) {
      keptCaptions = null;
    }
    if (videoId === nextCappedVideoId) return;
    nextCappedVideoId = videoId;
    watchCap(player, videoId);
  }

  /** Keeps the video that plays at the cap for a while. */
  function watchCap(player, videoId) {
    if (stopPositionWatch) stopPositionWatch();
    watchedVideoId = videoId;
    // No position to restore (null): a seek as the video starts is the viewer's
    // own. When the raise itself starts the video over, the watch undoes that.
    stopPositionWatch = watchPosition(win, player, null, () => { }, {
      isLow: () => currentSpeed > CAP_ABOVE && belowCap(player),
      setCap() {
        const target = capFor(player);
        if (!target) return false;
        setRange(player, target);
        return true;
      },
      keys: userKeyAt
    }, videoId);
  }

  // `when`: the reload's start, as scheduleReload() takes it; after the key wait by default.
  function setSpeed(speed, when) {
    if (speed !== 1 && isSupportedSpeed(speed) && isLive()) {
      refuseLive();
      return;
    }
    if (!isSupportedSpeed(speed)) return;
    if (speed === currentSpeed) {
      // The speed it plays at, chosen again: no reload, but the choice wins
      // over another account's speed waiting for the next video, and is
      // remembered.
      if (deferredSpeed !== null) {
        deferredSpeed = null;
        try { onSpeed(speed); } catch { /* the choice still holds */ }
      }
      return;
    }
    if (!enabled()) {
      notify('Playback speed is disabled in Foxtended settings');
      return;
    }
    if (!isSupported()) {
      notify('Playback speed is not supported on this TV');
      return;
    }
    // The viewer's choice wins over another account's speed still waiting.
    deferredSpeed = null;
    const previousSpeed = currentSpeed;
    currentSpeed = speed;
    notify(`Playback speed ${speed}×`);
    // The viewer's choice (a key, YouTube's menu): remembered (initPlaybackSpeed).
    try { onSpeed(speed); } catch { /* the speed still applies */ }
    scheduleReload(pending ? pending.fromSpeed : previousSpeed, when);
  }

  /**
   * Remember Playback Speed: sets the speed of the last run as the app starts,
   * before any video plays, so the first one opens at it with no reload.
   * Nothing is shown.
   */
  function restoreSpeed(speed) {
    if (speed === 1 || currentSpeed !== 1 || !isSupportedSpeed(speed) || !enabled() || !isSupported()) return false;
    currentSpeed = speed;
    return true;
  }

  /**
   * Sets another account's remembered speed (Separate Settings for Each Account), or 1x
   * when it has none, for the next video, with no reload. While a video plays, it waits
   * until that one is left (leaveVideo, getSpeed), unless the viewer sets a speed
   * meanwhile.
   */
  function rememberedSpeed(speed) {
    const next = speed !== 1 && isSupportedSpeed(speed) && enabled() && isSupported() ? speed : 1;
    if (onPlaybackPage()) {
      deferredSpeed = next === currentSpeed ? null : next;
      // The account picker over the video can have an address of its own.
      deferredFrom = openVideoId() || playerVideoId();
      return false;
    }
    deferredSpeed = null;
    dropStaleReload();
    if (next === currentSpeed || pending) return false;
    currentSpeed = next;
    return true;
  }

  // Toggle Speed (1x / Last): from 1x to `other`, from any other speed to 1x.
  function toggle(other) {
    toggleTo(currentSpeed === 1 ? other : currentSpeed);
  }

  // A fixed speed key (Playback Speed 1.5x, say): to that speed, or back to 1x
  // when the video already plays at it. Not on a live stream: the speed set
  // stays for the next video.
  function toggleTo(speed) {
    if (isLive()) {
      refuseLive();
      return;
    }
    setSpeed(currentSpeed === speed ? 1 : speed, { afterNotice: true });
  }

  function cycle() {
    const idx = SPEEDS.indexOf(currentSpeed);
    const nextIdx = (idx + 1) % SPEEDS.length;
    setSpeed(SPEEDS[nextIdx]);
  }

  function step(dir) {
    let idx = SUPPORTED_SPEEDS.indexOf(currentSpeed);
    if (idx === -1) idx = SUPPORTED_SPEEDS.indexOf(1);
    const nextIdx = Math.min(
      SUPPORTED_SPEEDS.length - 1,
      Math.max(0, idx + (dir >= 0 ? 1 : -1))
    );
    setSpeed(SUPPORTED_SPEEDS[nextIdx]);
  }

  function reset() {
    setSpeed(1, { afterNotice: true });
  }

  // Option turned off mid-video: go back to 1x now, not on the next video.
  function stop() {
    if (currentSpeed === 1) return;
    const previousSpeed = currentSpeed;
    currentSpeed = 1;
    scheduleReload(pending ? pending.fromSpeed : previousSpeed, { immediate: true });
  }

  function onRateRequest() { }

  function onError(_err) {
    if (currentSpeed !== 1) {
      const previousSpeed = currentSpeed;
      currentSpeed = 1;
      notify('Playback speed not available for this video');
      // The engine is dead: this reload has to happen even if the viewer
      // picks the same speed again meanwhile.
      scheduleReload(pending ? pending.fromSpeed : previousSpeed);
      if (pending) pending.force = true;
    }
  }

  function releaseAudioSink() {
    if (!activeSink) return;
    activeSink.engine.destroy();
    if (activeSink.element)
      activeSink.element.removeEventListener(
        'volumechange',
        activeSink.listener
      );
    activeSink = null;
  }

  /** Ends what a reload left running: the reload waiting, its position and subtitle checks. */
  function dispose() {
    if (rateTimer !== null) {
      win.clearTimeout(rateTimer);
      rateTimer = null;
    }
    if (pending) {
      win.clearTimeout(pending.timer);
      pending = null;
    }
    if (stopPositionWatch) {
      stopPositionWatch();
      stopPositionWatch = null;
    }
    stopCaptions();
    stopCaptions = () => { };
    endQuick();
  }

  function createAudioSink({ speed, element }) {
    releaseAudioSink();

    const engine = new AudioEngine({ win, speed, onError, codecs });
    if (element) {
      engine.attachVideo(element);
      engine.setVolume(element.volume, element.muted);
      const listener = () => {
        engine.setVolume(element.volume, element.muted);
      };
      element.addEventListener('volumechange', listener);
      activeSink = { engine, element, listener };
    } else {
      activeSink = { engine, element: null, listener: null };
    }
    return engine;
  }

  return {
    changesWith: (fn) => { changeSpeed = fn; },
    quickLost,
    activeEngine: () => (activeSink ? activeSink.engine : null),
    lastReloadAt: () => lastReloadAt,
    isSupported,
    isLive,
    getSpeed,
    resumeOnPlaybackPage,
    setSpeed,
    cycle,
    step,
    reset,
    restoreSpeed,
    rememberedSpeed,
    toggle,
    toggleTo,
    stop,
    onRateRequest,
    onError,
    createAudioSink,
    releaseAudioSink,
    capQuality,
    setRange,
    capNext,
    notePlay,
    keepsQuality,
    viewerPick,
    pickedSince,
    clearQualityPick,
    reloadInPlace,
    moveReload,
    noteForcedRange,
    leaveVideo,
    dispose
  };
}

let speedInstance = null;

/** Whether this TV can change the speed: not on webOS 3 (legacyAudioCodecs). */
export function speedRuns() {
  return !!speedInstance;
}

/** Whether it can do so with no reload: not on webOS 4 (canChange in installSpeedFeature). */
export function quickSpeedRuns() {
  return speedRuns() && getWebOSVersion() > 4;
}

/** Whether the speed caps quality at 1080p now (Force Max Quality then waits). */
export function speedCapsQuality() {
  return !!speedInstance && speedInstance.controller.getSpeed() > CAP_ABOVE;
}

/** A manual quality retained by a speed reload wins over automatic quality forcing. */
export function speedKeepsQuality(player) {
  return !!speedInstance && speedInstance.controller.keepsQuality(player);
}

/** Whether the viewer's last quality pick was made since `since`. With no speed feature, no cap of it can pass for one: true. */
export function speedPickedSince(since) {
  return !speedInstance || speedInstance.controller.pickedSince(since);
}

/** Force Max Quality is about to set a range: the record that follows is not the viewer's pick. */
export function noteForcedQuality() {
  if (speedInstance) speedInstance.controller.noteForcedRange();
}

/**
 * Loads the video playing again where it is, at `quality` (see the
 * controller's reloadInPlace). False when the speed feature is not there.
 */
export function reloadForQuality(quality) {
  return !!speedInstance && speedInstance.controller.reloadInPlace(quality);
}

/** Fast forward and Rewind while the video loads again for a speed: where it goes on from now, null when none does. */
export function moveReload(seconds) {
  return speedInstance ? speedInstance.controller.moveReload(seconds) : null;
}

/** Switching Force Max Quality on releases the viewer's pick kept so far. */
export function clearSpeedQualityPick() {
  if (speedInstance) speedInstance.controller.clearQualityPick();
}

export function installSpeedFeature(win, { notify, configRead: cfgRead, getPlayer, onSpeed }) {
  if (typeof win.AudioContext === 'undefined' || typeof win.MediaSource === 'undefined') {
    return null;
  }
  // Without WebCodecs (webOS 4-6 and 22): AAC decoded with decodeAudioData.
  const codecs = typeof win.AudioDecoder === 'undefined' ? legacyAudioCodecs(win) : null;
  if (typeof win.AudioDecoder === 'undefined' && !codecs) return null;

  // The viewer's key presses, counted, with the times of the last few (newest
  // last). They tell a change of subtitles by hand after a reload
  // (player-state.js) and a pick in the quality menu (viewerPick). A press of
  // the Magic Remote's pointer counts too, as it sends no key.
  let lastUserKeyAt = 0;
  const keyTimes = [];
  // The newest press dropped from keyTimes: the presses up to then are not all
  // known.
  let droppedKeyAt = 0;
  const onKey = (evt) => {
    bind();
    if (evt.isTrusted === false || evt[SYNTHETIC_KEY_FLAG]) return;
    lastUserKeyAt++;
    keyTimes.push(Date.now());
    if (keyTimes.length > KEY_TIMES) droppedKeyAt = keyTimes.shift();
  };
  win.addEventListener('keydown', onKey, true);
  win.addEventListener('mousedown', onKey, true);
  const ctrl = createSpeedController({
    win, getPlayer, notify, configRead: cfgRead, codecs, userKeyAt: () => lastUserKeyAt, onSpeed, bindRate: () => bind(),
    // A span that reaches into the dropped presses may have had one: a record
    // there counts as the viewer's.
    keyPressedBetween: (from, to) => droppedKeyAt > from || keyTimes.some((at) => at > from && at <= to)
  });
  const isOn = () => cfgRead('enablePlaybackSpeed') !== false;
  const stretchable = codecs ? LEGACY_STRETCHABLE_AUDIO_RE : STRETCHABLE_AUDIO_RE;
  const mseHook = installMseHook(win, {
    getSpeed: ctrl.getSpeed,
    createAudioSink: ctrl.createAudioSink,
    onRateRequest: ctrl.onRateRequest,
    onError: ctrl.onError,
    onNativeAudio: ctrl.releaseAudioSink,
    // The next video may have its own engine by then: that one stays.
    onSinkClosed: (engine) => { if (ctrl.activeEngine() === engine) ctrl.releaseAudioSink(); },
    // Not on webOS 4: its buffer limit (hooks/buffer-limit.js) updates the SourceBuffers too.
    canChange: () => cfgRead('quickSpeedChange') === true && isOn() && getWebOSVersion() > 4,
    refuses: (audioType, videoType, speed) => (speed !== 1 && !stretchable.test(audioType)) ||
      (speed > 1 && isLegacyWebOS() && /av01/i.test(videoType)),
    onChangeLost: ctrl.quickLost
  });
  ctrl.changesWith(mseHook.changeSpeed);

  const restoreMenu = enableNativeSpeedMenu(win, isOn);
  const restoreSurround = allowSpeedMenuOnSurround(win, isOn);
  const restoreRateHook = hookRateAssignments(win, ctrl);
  const restoreButton = installSpeedButtonPatch(win, isOn);
  const restoreAudioOffer = installAudioOfferFilter(win, ctrl.getSpeed, stretchable, isLegacyWebOS());
  // Looked for once a second only until YouTube's player is there. One built again is met as it
  // plays, at a key or click, or at a reload.
  let bindTimer = null;
  const bind = () => {
    const player = getPlayer();
    // The keys and plays it is looked for at go on when it cannot be bound (its functions read-only).
    try { bindPlayerRate(player, ctrl); } catch { /* only YouTube's own menu does not reach us */ }
    if (bindTimer === null || !player || !player.__foxtendedSpeedBound) return;
    win.clearInterval(bindTimer);
    bindTimer = null;
  };
  if (typeof win.setInterval === 'function') bindTimer = win.setInterval(bind, 1000);

  // Called at each 'playing' (captured, as media events do not bubble), and
  // RESUME_AFTER_PAGE_MS after a page change: a preview carried on into the
  // watch page has no new 'playing', and a video opened anew has its own
  // MediaSource by then.
  const resume = () => {
    bind();
    ctrl.resumeOnPlaybackPage();
  };
  let resumeTimer = null;
  const onPageUpdate = ({ detail }) => {
    if (!detail) return;
    if (!(detail.isWatch || detail.isShorts)) {
      // After this event's other listeners: one of them lays the search over the video.
      Promise.resolve().then(ctrl.leaveVideo);
      return;
    }
    if (resumeTimer !== null) win.clearTimeout(resumeTimer);
    resumeTimer = win.setTimeout(() => {
      resumeTimer = null;
      resume();
    }, RESUME_AFTER_PAGE_MS);
  };
  // Back at 1x, YouTube's player writes the speed it was told before on the
  // reloaded video, and Show Remaining Time would count with it: it is set to
  // 1. A speed chosen in YouTube's menu is in getSpeed() by the time this event
  // comes.
  const onRateChange = ({ target }) => {
    if (isOn() && ctrl.isSupported() && ctrl.getSpeed() === 1 &&
      target.playbackRate !== 1 && isSupportedSpeed(target.playbackRate)) target.playbackRate = 1;
  };
  if (win.document) {
    win.document.addEventListener('playing', resume, true);
    win.document.addEventListener('ratechange', onRateChange, true);
  }
  win.addEventListener('foxtended-page-update', onPageUpdate);

  // The speed keys are in the button mapping (speed_up, speed_down,
  // speed_reset).
  return {
    controller: ctrl,
    uninstall() {
      ctrl.dispose();
      mseHook.uninstall();
      restoreMenu();
      restoreSurround();
      restoreRateHook();
      restoreButton();
      restoreAudioOffer();
      if (bindTimer !== null) win.clearInterval(bindTimer);
      win.removeEventListener('keydown', onKey, true);
      win.removeEventListener('mousedown', onKey, true);
      if (win.document) {
        win.document.removeEventListener('playing', resume, true);
        win.document.removeEventListener('ratechange', onRateChange, true);
      }
      win.removeEventListener('foxtended-page-update', onPageUpdate);
      if (resumeTimer !== null) win.clearTimeout(resumeTimer);
      resumeTimer = null;
    }
  };
}

export function initPlaybackSpeed() {
  if (speedInstance || typeof window === 'undefined') return speedInstance;
  // No speed on webOS 3 (legacyAudioCodecs). Checked here, not in startSpeed:
  // at a first call the engine compiles the whole feature.
  if (typeof window.AudioDecoder === 'undefined' && typeof Float32Array.prototype.slice !== 'function') {
    window.foxtendedSpeed = null;
    return null;
  }
  return /* @__NOINLINE__ */ startSpeed();
}

function startSpeed() {
  // Force Max Quality's mode once its row in the panel has stood still for
  // LIMIT_APPLY_MS: a step on the way is not taken for the limit.
  let settledQuality = configRead('forceQuality');
  speedInstance = installSpeedFeature(window, {
    notify: showNotification,
    configRead: (key) => (key === 'forceQuality' ? settledQuality : configRead(key)),
    onSpeed: rememberSpeed,
    getPlayer: () =>
      document.getElementById(SELECTORS.PLAYER_ID) ||
      document.querySelector('.html5-video-player')
  });
  window.foxtendedSpeed = speedInstance ? speedInstance.controller : null;
  if (speedInstance) {
    if (configRead('rememberPlaybackSpeed')) speedInstance.controller.restoreSpeed(Number(configRead('savedPlaybackSpeed')));
    // Separate Settings for Each Account: the account picked in Who's watching
    // brings its own remembered speed.
    const remembered = () => (configRead('rememberPlaybackSpeed') ? Number(configRead('savedPlaybackSpeed')) : 1);
    window.addEventListener('foxtended-profile-change', () => speedInstance.controller.rememberedSpeed(remembered()));
    // The settings came back from their copy after the start
    // (config-backup.js), and with them the speed they remember. Not for a
    // change in the panel.
    const onRestored = ({ detail }) => { if (detail.restored) speedInstance.controller.rememberedSpeed(remembered()); };
    configAddChangeListener('rememberPlaybackSpeed', onRestored);
    configAddChangeListener('savedPlaybackSpeed', onRestored);
    configAddChangeListener('enablePlaybackSpeed', ({ detail }) => {
      if (!detail.newValue) speedInstance.controller.stop();
    });
    // A new limit in Force Max Quality above 1x is applied to the video playing
    // once the row stops (at 1x video-quality.js does it): a lower one takes
    // the quality down, one above what the formats were cut at loads the video
    // again where it is.
    let limitTimer = null;
    // A limit that could not be applied (a player between two videos): the next
    // play applies it once.
    let limitMissed = false;
    // The video that was paused when a higher limit was chosen: loaded again
    // when it plays on, as a load would start it.
    let raiseOnPlay = null;
    // True when it set a range or loaded the video again (or waits to).
    const applyLimit = () => {
      if (!speedCapsQuality()) return;
      const player =
        document.getElementById(SELECTORS.PLAYER_ID) ||
        document.querySelector('.html5-video-player');
      // No player that can take it now (one being built again): missed too.
      if (!player || typeof player.getPlaybackQuality !== 'function' || typeof player.setPlaybackQualityRange !== 'function') {
        limitMissed = true;
        return;
      }
      try {
        // Not needed for a lower limit: only a raise asks which video it is.
        let videoId = null;
        try { videoId = player.getVideoData().video_id; } catch { /* a player between two videos */ }
        const cut = videoId ? formatsCutAt(videoId) : 0;
        // A record at or above the cut is the old limit's, no pick of the
        // viewer's: the formats left offered nothing bigger.
        const pick = speedInstance.controller.viewerPick();
        if (cut && pick && (QUALITY_HEIGHTS[pick] || 0) >= cut) speedInstance.controller.clearQualityPick();
        const cap = speedInstance.controller.capQuality();
        const now = QUALITY_HEIGHTS[player.getPlaybackQuality()] || 0;
        if (now > QUALITY_HEIGHTS[cap]) {
          speedInstance.controller.setRange(player, cap);
          return true;
        }
        // Not known which video it is: whether it was cut, the next play tells.
        if (!videoId) {
          limitMissed = true;
          return false;
        }
        // A higher limit than the one the video's formats were cut at: the
        // video is loaded again where it is, and the cap then holds
        // (reloadInPlace).
        const video = document.querySelector('video');
        if (cut && cut < QUALITY_HEIGHTS[cap] && now <= cut && video) {
          // Paused, or the player could not say where it is: tried again when
          // the video plays.
          if (video.paused || !speedInstance.controller.reloadInPlace(cap)) raiseOnPlay = videoId;
          return true;
        }
      } catch {
        // A player between two videos: applied when it plays.
        limitMissed = true;
      }
    };
    configAddChangeListener('forceQuality', () => {
      clearTimeout(limitTimer);
      limitMissed = false;
      raiseOnPlay = null;
      limitTimer = setTimeout(() => {
        limitTimer = null;
        settledQuality = configRead('forceQuality');
        applyLimit();
      }, LIMIT_APPLY_MS);
    });
    // The paused video plays on: the raise it waited for, once.
    document.addEventListener('playing', () => {
      if (!raiseOnPlay) return;
      const player = document.getElementById(SELECTORS.PLAYER_ID) || document.querySelector('.html5-video-player');
      let id = null;
      try { id = player && player.getVideoData().video_id; } catch { /* none */ }
      // Not known which video plays: kept for a play that can tell.
      if (!id) return;
      const waited = raiseOnPlay;
      raiseOnPlay = null;
      if (id === waited) applyLimit();
    }, true);
    // The next video keeps the speed but starts at the quality YouTube picks:
    // above the cap it is taken down as it plays, below the cap raised
    // (capNext).
    window.addEventListener('yt-player-state-change', ({ detail }) => {
      if (!detail || detail.state !== 1) return;
      const player =
        document.getElementById(SELECTORS.PLAYER_ID) ||
        document.querySelector('.html5-video-player');
      if (!player) return;
      speedInstance.controller.notePlay(player);
      if (!speedCapsQuality()) { limitMissed = false; return; }
      if (limitMissed) {
        // The whole limit, as at the change. A player that fails again gets it
        // at its next play.
        limitMissed = false;
        if (applyLimit() || limitMissed) return;
      }
      if (ABOVE_1080.includes(player.getPlaybackQuality())) {
        speedInstance.controller.setRange(player, speedInstance.controller.capQuality());
      } else {
        speedInstance.controller.capNext(player);
      }
    });
  }
  return speedInstance;
}

/**
 * Each speed the viewer sets is kept: savedPlaybackSpeed for Remember Playback
 * Speed, and the last one other than 1x for Toggle Speed (1x / Last).
 */
function rememberSpeed(speed) {
  configWrite('savedPlaybackSpeed', speed);
  if (speed !== 1) configWrite('toggleSpeed', speed);
}

// The speed Toggle Speed goes to before any other was set.
const DEFAULT_TOGGLE_SPEED = 1.5;

export function toggleSpeed() {
  const other = Number(configRead('toggleSpeed'));
  initPlaybackSpeed()?.controller?.toggle(isSupportedSpeed(other) && other !== 1 ? other : DEFAULT_TOGGLE_SPEED);
}

export function toggleFixedSpeed(speed) {
  initPlaybackSpeed()?.controller?.toggleTo(speed);
}

export function stepSpeed(direction) {
  initPlaybackSpeed()?.controller?.step(direction);
}

export function resetSpeed() {
  initPlaybackSpeed()?.controller?.reset();
}

initPlaybackSpeed();
