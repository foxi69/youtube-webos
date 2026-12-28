import { AudioEngine } from './speed/audio-engine.js';
import { installMseHook, isSupportedSpeed, SUPPORTED_SPEEDS } from './speed/mse-hook.js';
import { keepStretchableAudio, keepNonAv1Video, allowSpeedMenuOnSurround, LEGACY_STRETCHABLE_AUDIO_RE } from './speed/containers.js';
import { isLegacyWebOS } from './webos-utils.js';
import { legacyAudioCodecs } from './speed/legacy-decoder.js';
import { watchPosition } from './speed/position-watch.js';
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
      // A disabled button can carry a command of its own, one that only says
      // the speed is not available: it gets the one that opens the speed menu.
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

// The player response of a reload at a speed other than 1x (and of the next
// video while it lasts) loses the audio the engine cannot stretch
// (speed/containers.js). At 1x the offer is left as it is: AC-3 stays.
// Without WebCodecs only AAC LC can be stretched (`stretchable`).
// `avoidAv1` (webOS 6 and older): above 1x it loses AV1 video too, when a
// codec the TV can play is left (keepNonAv1Video). Below 1x the decoder shows
// fewer frames a second, so AV1 stays.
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
      // hasOwnProperty, not Object.hasOwn (Chromium 93): this runs on every
      // setPlaybackRate assignment, on webOS 4-6 and 22 too.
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

function bindPlayerRate(player, controller, now = () => Date.now()) {
  if (
    !player ||
    typeof player.setPlaybackRate !== 'function' ||
    player.__foxtendedSpeedBound
  )
    return false;
  const original = player.setPlaybackRate;
  player.__foxtendedOriginalSetPlaybackRate = original.__foxtendedUnwrapped || original;
  if (!original.__foxtendedUnwrapped)
    player.setPlaybackRate = wrapRate(original, controller, now);
  player.__foxtendedSpeedBound = true;
  return true;
}

function wrapRate(original, controller, now) {
  if (original.__foxtendedUnwrapped) return original;
  const wrapped = function (rate) {
    const r = Number(rate);
    // YouTube's own rate change on a live stream stalls it the same way: a
    // speed from the menu is refused there (catch-up rates like 1.03 pass).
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

// Above this speed the video plays at 1080p at most: the TV cannot decode
// 2160p fast enough (at 1.5x it dropped 85% of the frames and reached 1.43x; at
// 1.25x YouTube fell to 480p and it reached 1.17x).
const CAP_ABOVE = 1;
// Below the cap: where YouTube falls by itself at speed.
const BELOW_1080 = ['hd720', 'large', 'medium', 'small', 'tiny'];
const LEVELS_DOWN = ['hd1080', ...BELOW_1080];
const ABOVE_1080 = ['highres', 'hd2880', 'hd2160', 'hd1440'];
// A change of Force Max Quality applied above 1x this long after the row last moved.
const LIMIT_APPLY_MS = 600;
// YouTube can write our quality range asynchronously, at times more than a
// second later. A record of a level this controller asked for is ours unless
// the viewer pressed a key between our last call and the record (a pick in
// the menu); within this long of the call it is ours either way. A different
// level is always the viewer's choice.
const OWN_RECORD_MS = 1000;
// The level this controller last asked for, kept across runs of the app:
// { level, from, last } (setRange). A record from an earlier run is that run's
// own cap when it names that level and was written after the call, within
// this long of the last one (no key presses are known from then).
const OWN_RANGE_KEY = 'foxtended-speed-own-range';
const OWN_RECORD_BEFORE_MS = 10000;
// The viewer's last key presses remembered for that (installSpeedFeature).
const KEY_TIMES = 16;

/**
 * userKeyAt: a count of the viewer's key presses; keyPressedBetween(from, to):
 * whether the viewer pressed a key after `from` and at or before `to`
 * (Date.now() times). Without it only the time window tells our records.
 */
function createSpeedController({
  win, getPlayer, notify, configRead, codecs, userKeyAt = () => 0, keyPressedBetween = () => true,
  onSpeed = () => { }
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
  // Kept until the reload plays, so a second speed change meanwhile does not
  // read the subtitles YouTube put on the half-loaded video; dropped when its
  // position check ends without the video having played.
  let keptCaptions = null;
  // Stops the caption checks of the last reload (player-state.js).
  let stopCaptions = () => { };
  // The check that puts YouTube's own speed menu in line after a reload.
  let rateTimer = null;
  // When this controller asked for each quality level ({ from, last, until }
  // by level), the level it asked for last, and the viewer's last pick read
  // from YouTube's record (see viewerPick), with the record it was read from.
  const ownRanges = new Map();
  let ownRangeLevel;
  // The last range Force Max Quality set (video-quality.js), at any level:
  // the record YouTube writes for it is no pick of the viewer's either.
  let forcedRange = null;
  let lastPick = null;
  let lastPickAt = 0;
  let seenRaw;
  let seenRecord = null;
  // A record older than this controller is from an earlier run of the app:
  // that run's own cap (a session that ended above 1x) is no pick, any other
  // is the viewer's, which YouTube keeps playing after a restart.
  const startedAt = Date.now();
  let ownBefore = null;
  try { ownBefore = JSON.parse(win.localStorage.getItem(OWN_RANGE_KEY)); } catch { /* none known */ }
  let qualityPickVideoId = null;

  function isSupported() {
    return typeof win.AudioDecoder !== 'undefined' || !!codecs;
  }

  function enabled() {
    return configRead('enablePlaybackSpeed') !== false;
  }

  // A live stream plays at 1x. Faster, it reached the live edge and then
  // stalled for about 2 s every 5 s (webOS 25); YouTube offers no speed there
  // either. The speed set is kept for the next video that is not live.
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

  // A tile preview (Home, a channel, a list) plays at 1x: the speed belongs to
  // the watch page and Shorts, and is kept for the next video opened there.
  // The page is read now, not from the page-update event, which comes later.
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

  // A playback set up at 1x that goes on in the watch page: a preview YouTube
  // carries on there, or a MediaSource made before the page turned. Loaded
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
    // A video still opening: the player says 0 for one the viewer left half-watched too. Loaded
    // again from there at once, it would start over: it gets the time to say where it goes on.
    const atOnce = afterNotice && !!(p.position || reloadPlace(p.videoId));
    p.timer = win.setTimeout(run, atOnce ? NOTICE_SHOWN_MS : RELOAD_DELAY_MS);
    // The notice comes up with the second frame (notifications.js). Letting the old playback
    // go holds the page (up to 1 s on a webOS 4 TV): done before it, the key seems to do nothing.
    if (atOnce) win.requestAnimationFrame(() => win.requestAnimationFrame(() => win.setTimeout(run, 0)));
  }

  // The quality the viewer picked in YouTube's menu (player-state.js), or null.
  // A different level written during the reload is a new manual choice,
  // even if it arrives within the controller's own-record window. A record is
  // judged once: read again unchanged, the pick stays what it was.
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
    // Force Max Quality's: written after its range with no key pressed since.
    // A key in between (a pick in YouTube's menu, even within a second) makes
    // the record the viewer's.
    const forced = !!forcedRange && record.at >= forcedRange.from && !keyPressedBetween(forcedRange.from, record.at);
    // Force's record replaced whatever was picked before it (on another video, say).
    if (!ours) {
      lastPick = forced ? null : record.level;
      lastPickAt = record.at;
    }
    return lastPick;
  }

  // The record there now is judged first: the same level asked again writes no
  // new one, and Force's own, older than the new start, would read as a pick.
  function noteForcedRange() {
    viewerPick();
    forcedRange = { from: Date.now() };
  }

  /** Whether that pick was made since `since`: a cap of our own, written later, leaves an older one standing. */
  function pickedSince(since) {
    return !!viewerPick() && lastPickAt >= since;
  }

  // Only the video whose speed reload kept this pick suppresses quality forcing,
  // while it plays: another video, or the same one opened again later, is
  // forced as any other.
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
    // Also called with the watch page still there (a page update of the
    // account selector over it): the video plays on, and so does its speed.
    if (deferredSpeed !== null && !onPlaybackPage()) takeDeferredSpeed();
  }

  function takeDeferredSpeed() {
    const next = deferredSpeed;
    deferredSpeed = null;
    dropStaleReload();
    currentSpeed = next;
  }

  // A reload still waiting once the watch page is gone was for the video left:
  // it would reload nothing of the next one, and must not keep its speed.
  function dropStaleReload() {
    if (!pending || onPlaybackPage()) return;
    win.clearTimeout(pending.timer);
    pending = null;
  }

  function clearQualityPick() {
    lastPick = null;
    qualityPickVideoId = null;
  }

  // The same level asked again (the cap, once the reload plays) keeps the
  // first call's start: its record can still be the newest when the next read
  // comes, and it is no pick of the viewer's.
  function setRange(player, quality) {
    const level = quality === 'highres' || quality === 'auto' ? null : quality;
    const now = Date.now();
    const own = level === ownRangeLevel ? ownRanges.get(level) : null;
    const from = own ? own.from : now;
    // Ours before the call: the player can report a state while it runs, with
    // the record written, and that one is judged at once (viewerPick). A call
    // that throws takes it back: a later record is the viewer's.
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
    // Kept for the next run only when it is a cap of the controller's own: a
    // retained pick of the viewer's (720p kept at 1.5x) stays theirs after a
    // restart, or its record would read as the cap and 1080p would replace it.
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
   * The next video, opened while the reload of the one before still waited. It was made at the
   * speed set by then: loaded again it only started over, or began at the place in the one left.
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
    // that moment: it needs the reload, on the next video and back where the burst started too.
    const madeBetween = !!activeSink && activeSink.engine.speed !== currentSpeed;
    if (!force && !madeBetween) {
      if (isNext) {
        leaveNextVideo(player, fromSpeed);
        return;
      }
      if (currentSpeed === fromSpeed) {
        // Back where the burst started: the playing MediaSource is already right, unless
        // it was made between the keys at 1x, which has no engine to tell.
        // Not after an engine error (force): that one plays without sound.
        resumeOnPlaybackPage();
        return;
      }
    }
    // A live stream plays at 1x whatever the remembered speed is: going "back"
    // to 1x there changes nothing, and a reload would only rebuffer it.
    if (!force && isLive()) return;
    // Stop any previous Web Audio engine immediately so it doesn't keep playing
    // while the new MediaSource is being set up.
    releaseAudioSink();
    // On Home the player still has the video that was left: loading it would play it there.
    if (!onPlaybackPage()) return;
    if (!player) return;
    // From where it plays now: the video went on through the key wait
    // (RELOAD_DELAY_MS), and from the key press the last 0.8 s (1.2 s at 1.5x)
    // was heard twice. A player that cannot say: the time at the key press,
    // which on the next video was another one's.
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
      // The keys pressed since the first reload include this speed change:
      // only a key after this reload is the viewer's own choice of subtitles.
      keptCaptions.keyAt = userKeyAt();
    } else {
      keptCaptions = { videoId, captions: captionsToKeep(player, videoId), landed: false, keyAt: userKeyAt() };
    }
    qualityPickVideoId = viewerPick() ? videoId : null;
    // The audio sink is gone already: a player that fails on the quality still
    // gets the reload below, or the video would go on without sound.
    try {
      if (currentSpeed > CAP_ABOVE) {
        const cap = capQuality();
        setRange(player, cap);
      } else if (fromSpeed > CAP_ABOVE) {
        // A pick in YouTube's menu wins over Force Max Quality, whose level is
        // its limit's (Up to 1080p: the best up to 1080p), as video-quality.js asks.
        const mode = configRead('forceQuality');
        let levels = null;
        try { levels = player.getAvailableQualityLevels(); } catch { /* none listed */ }
        // None listed: the level named for the limit, so it still holds.
        if (!Array.isArray(levels) || !levels.length) levels = Object.keys(QUALITY_HEIGHTS);
        const quality = viewerPick() || (forceQualityOn(mode) ? levelUpTo(levels, forceQualityLines(mode)) : 'auto');
        setRange(player, quality);
      }
    } catch { /* the reload goes on at the quality it has */ }
    // The player between two videos names none: no reload (as in isLive).
    if (!videoId) return;
    lastReloadAt = Date.now();
    player.loadVideoById(videoId, at);
    restorePosition(player, at, videoId, keptCaptions);
    // If YouTube's own menu is bound (enableNativeSpeedMenu), keep what it shows in
    // line with the real speed once the reloaded video has started.
    const setRate = player.__foxtendedOriginalSetPlaybackRate;
    if (setRate && typeof player.getPlaybackRate === 'function') {
      if (rateTimer !== null) win.clearTimeout(rateTimer);
      rateTimer = win.setTimeout(() => {
        rateTimer = null;
        try {
          if (player.getPlaybackRate() !== currentSpeed)
            setRate.call(player, currentSpeed);
        } catch {
          // The menu only shows a stale value; playback itself is unaffected.
        }
      }, 2500);
    }
  }

  /** Where a load of the video goes on from, with the time the player says. */
  function placeOf(videoId, now) {
    return reloadPlace(videoId, stopPositionWatch && watchedVideoId === videoId ? stopPositionWatch.placeFor(now) : now);
  }

  /**
   * The video playing loaded again where it is, at `quality` (Force Max
   * Quality raised above the limit its formats were cut at: they have to be
   * read again). The subtitles and the position come back as after a speed
   * reload, and above 1x the speed's cap holds. False when there is no
   * player or video to load.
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
    releaseAudioSink();
    stopCaptions();
    // A reload of this video that has not played yet keeps its snapshot: the
    // player may show a subtitle track of its own until it does (applyReload).
    if (keptCaptions && !keptCaptions.landed && keptCaptions.videoId === videoId && !captionsPicked()) {
      keptCaptions.keyAt = userKeyAt();
    } else {
      keptCaptions = { videoId, captions: captionsToKeep(player, videoId), landed: false, keyAt: userKeyAt() };
    }
    // The audio sink is gone already: a player that fails on the quality
    // still gets the reload, or the video would go on without sound.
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
    // The load dropped the range asked before it: the video then started at a
    // level YouTube picked (1440p), and the cap set as it plays loaded it a
    // second time. Set before the player picks a format, it holds from the
    // start (webOS 26, 4K to 1.5x: playing on after 4-6 s, not 7-10).
    try { setCap(); } catch { /* set as it plays */ }
    const onPlaying = () => {
      // A player that fails on the cap still gets its subtitles back: the
      // watch counts this play as handled and calls no second time.
      let capped = false;
      try { capped = setCap(); } catch { /* the video plays on at the quality it has */ }
      kept.landed = true;
      stopCaptions = keepCaptions(win, player, kept.captions, userKeyAt, kept);
      return capped;
    };
    watchedVideoId = videoId;
    stopPositionWatch = watchPosition(win, player, at, onPlaying, {
      // Below the cap or the viewer's lower pick (720p picked, fallen to 480p),
      // as capNext judges it: a pick at or above what plays is not a fall.
      isLow: () => currentSpeed > CAP_ABOVE && belowCap(player),
      setCap,
      keys: userKeyAt
    }, videoId, () => {
      // Never played (another video opened, or the check gave up): those
      // subtitles belong to that reload only, not to a later one of the video.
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
    // At 1080p or above (or not known) nothing is below a cap: the stored
    // record (capFor) is read only below 1080p, not on each of the watch's ticks.
    const now = LEVELS_DOWN.indexOf(player.getPlaybackQuality());
    if (now <= 0) return false;
    const target = capFor(player);
    return !!target && now > LEVELS_DOWN.indexOf(target);
  }

  // A next video (autoplay, a tile) playing below the cap above 1x: on webOS
  // 25 YouTube starts a 60 fps video at 480p30 there, counting the frames a
  // 60 Hz screen cannot show as dropped, though 1080p60 keeps 1.5x and shows
  // 60 fps (480p30: 45). Raised as it starts, the <video> stayed at 0 (8 of 8
  // times); raised once it has played (the watch's 2 s), it did not. A watch
  // already on this video (its speed reload) is left to do it.
  // Once a video: its watch raises it up to three times in 25 s, and a fall
  // after that is the line's (a slow one), not the start's. Watched again at
  // every later play, it was raised, and so loaded again, over and over.
  // Once a playback, though, not once an id: another video played in
  // between (any quality), the same video opened again gets its turn again.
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
    // A stop by hand does not call the watch's onEnd: the subtitles of the
    // replaced video's reload that never played are dropped here instead.
    if (keptCaptions && !keptCaptions.landed && keptCaptions.videoId === watchedVideoId && watchedVideoId !== videoId) {
      keptCaptions = null;
    }
    if (videoId === nextCappedVideoId) return;
    nextCappedVideoId = videoId;
    if (stopPositionWatch) stopPositionWatch();
    watchedVideoId = videoId;
    // No position to restore (null): a seek the viewer makes as it starts is
    // theirs. The raise's own reload starting the video over is undone by the
    // watch (where the cap was set), unless the viewer pressed a key since.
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
      // The speed it plays at, chosen again (a reset at 1x, say): no reload,
      // but the viewer's choice still wins over another account's speed
      // waiting for the next video, and is remembered.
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
   * Remember Playback Speed: the speed of the last run, set as the app starts,
   * before any video plays, so the first one opens at it with no reload, as
   * the next video after a speed change does. Nothing is shown; a live stream
   * or a preview still plays at 1x (getSpeed).
   */
  function restoreSpeed(speed) {
    if (speed === 1 || currentSpeed !== 1 || !isSupportedSpeed(speed) || !enabled() || !isSupported()) return false;
    currentSpeed = speed;
    return true;
  }

  /**
   * Another account's settings loaded (Separate Settings for Each Account):
   * its remembered speed, or 1x when it remembers none, for the next video it
   * opens, set with no reload as at the start. Not while a video plays: then once
   * that video is left (leaveVideo, getSpeed), unless the viewer set a speed meanwhile.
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
  // when it already plays at it. Not on a live stream, which plays at 1x
  // whatever is set: the speed set stays for the next video that is not live.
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

/** Explicitly enabling Force Max Quality releases the previously retained pick. */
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

  // The keys the viewer pressed: a change of subtitles by hand after a reload
  // ends putting the old ones back (player-state.js), and a quality record
  // written after a key press is a pick in the menu (viewerPick). A Magic
  // Remote pointer press counts as one (it sends no key). The times are the
  // last few, newest last.
  let lastUserKeyAt = 0;
  const keyTimes = [];
  // The time of the newest key press dropped from keyTimes: up to then the
  // presses are no longer all known.
  let droppedKeyAt = 0;
  const onKey = (evt) => {
    if (evt.isTrusted === false || evt[SYNTHETIC_KEY_FLAG]) return;
    lastUserKeyAt++;
    keyTimes.push(Date.now());
    if (keyTimes.length > KEY_TIMES) droppedKeyAt = keyTimes.shift();
  };
  win.addEventListener('keydown', onKey, true);
  win.addEventListener('mousedown', onKey, true);
  const ctrl = createSpeedController({
    win, getPlayer, notify, configRead: cfgRead, codecs, userKeyAt: () => lastUserKeyAt, onSpeed,
    // A span that reaches into the dropped presses may have had one: a record
    // there counts as the viewer's, not as ours for want of a known key.
    keyPressedBetween: (from, to) => droppedKeyAt > from || keyTimes.some((at) => at > from && at <= to)
  });
  const mseHook = installMseHook(win, {
    getSpeed: ctrl.getSpeed,
    createAudioSink: ctrl.createAudioSink,
    onRateRequest: ctrl.onRateRequest,
    onError: ctrl.onError,
    onNativeAudio: ctrl.releaseAudioSink,
    // The next video may have its own engine by then: that one stays.
    onSinkClosed: (engine) => { if (ctrl.activeEngine() === engine) ctrl.releaseAudioSink(); }
  });

  const isOn = () => cfgRead('enablePlaybackSpeed') !== false;
  const restoreMenu = enableNativeSpeedMenu(win, isOn);
  const restoreSurround = allowSpeedMenuOnSurround(win, isOn);
  const restoreRateHook = hookRateAssignments(win, ctrl);
  const restoreButton = installSpeedButtonPatch(win, isOn);
  const restoreAudioOffer = installAudioOfferFilter(win, ctrl.getSpeed, codecs ? LEGACY_STRETCHABLE_AUDIO_RE : undefined, isLegacyWebOS());
  const bindTimer =
    typeof win.setInterval === 'function'
      ? win.setInterval(() => bindPlayerRate(getPlayer(), ctrl), 1000)
      : null;

  // Capture: media events do not bubble. A preview carried on into the watch
  // page plays on without a new 'playing': the page change, a moment later
  // (RESUME_AFTER_PAGE_MS), so that a video opened anew has its own
  // MediaSource at the speed by then.
  const resume = () => ctrl.resumeOnPlaybackPage();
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
  // reloaded video, which plays at 1x all the same (webOS 26): Show Remaining
  // Time counted with it. A speed chosen in YouTube's menu is in getSpeed() by
  // the time this event comes.
  const onRateChange = ({ target }) => {
    if (isOn() && ctrl.isSupported() && ctrl.getSpeed() === 1 &&
      target.playbackRate !== 1 && isSupportedSpeed(target.playbackRate)) target.playbackRate = 1;
  };
  if (win.document) {
    win.document.addEventListener('playing', resume, true);
    win.document.addEventListener('ratechange', onRateChange, true);
  }
  win.addEventListener('foxtended-page-update', onPageUpdate);

  // The speed keys go through the button mapping
  // (speed_up / speed_down / speed_reset), so Yellow keeps YouTube's search.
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
  // Force Max Quality's mode as it last settled (the panel row stopped for
  // LIMIT_APPLY_MS): a play meanwhile does not take a step on the way (Up to
  // 720p while going to Up to 480p) for the limit.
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
    // brings its own Remember Playback Speed, not the one the app started with.
    const remembered = () => (configRead('rememberPlaybackSpeed') ? Number(configRead('savedPlaybackSpeed')) : 1);
    window.addEventListener('foxtended-profile-change', () => speedInstance.controller.rememberedSpeed(remembered()));
    // The settings back from their copy after the start (localStorage was
    // emptied, config-backup.js): the speed they remember, as an account's
    // comes. Only the restore's own change: one in the panel is no new video.
    const onRestored = ({ detail }) => { if (detail.restored) speedInstance.controller.rememberedSpeed(remembered()); };
    configAddChangeListener('rememberPlaybackSpeed', onRestored);
    configAddChangeListener('savedPlaybackSpeed', onRestored);
    configAddChangeListener('enablePlaybackSpeed', ({ detail }) => {
      if (!detail.newValue) speedInstance.controller.stop();
    });
    // A new limit in Force Max Quality above 1x, applied to the video playing
    // once the row stops (as video-quality.js does at 1x): a lower one (Up to
    // 480p at 1.5x) takes it down; a higher one than its formats were cut at
    // loads it again where it is.
    let limitTimer = null;
    // A lower limit that could not be applied (a player between two videos):
    // the next play applies it once, as the change would have.
    let limitMissed = false;
    // A higher limit chosen while the video was paused (a load would start
    // it): the video it was for, loaded again when it plays on.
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
        // The record YouTube wrote for a level at or above the cut was the
        // old limit's: the formats left offered nothing bigger to pick, even
        // with a key pressed since (the OK that opened the video). No pick of
        // the viewer's, so the new limit is the cap.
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
        // A higher limit than the one the video's formats were cut at: it is
        // read again where it is, and the cap then holds (reloadInPlace).
        const video = document.querySelector('video');
        if (cut && cut < QUALITY_HEIGHTS[cap] && now <= cut && video) {
          // Paused, or the reload could not read where it is (the player
          // buffering): tried again when the video plays.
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
    // The next video (autoplay, a tile) keeps the speed but starts at the
    // quality YouTube picks: 2160p on a 4K TV, capped once it plays, or one
    // below the cap (capNext).
    window.addEventListener('yt-player-state-change', ({ detail }) => {
      if (!detail || detail.state !== 1) return;
      const player =
        document.getElementById(SELECTORS.PLAYER_ID) ||
        document.querySelector('.html5-video-player');
      if (!player) return;
      speedInstance.controller.notePlay(player);
      if (!speedCapsQuality()) { limitMissed = false; return; }
      if (limitMissed) {
        // The whole limit, as the change would have applied it: a lower one
        // sets the range, a higher one loads the cut video again. Kept until
        // it goes through: a player that fails again gets it at its next play.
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
