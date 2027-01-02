// Watches the video for 25 s after a speed change has loaded it again:
// - loadVideoById(id, at) can start well before `at`: once the video plays, it is
//   moved there. One that plays from later on was moved there while it loaded, by
//   the viewer or SponsorBlock.
// - Above CAP_ABOVE (playback-speed.js) the 1080p cap is set again then, as the
//   reload drops it: the frames a 60 Hz screen cannot show count as dropped, and
//   YouTube falls to 480p. When YouTube falls all the same, the cap is set again,
//   a few times at most.
// - A reload sometimes leaves the <video> waiting at 0 while the player buffers
//   at its position. When that lasts, the video is moved to just before that
//   position: a seek to the position itself leaves it waiting.
// - Another video opened meanwhile ends the watch, and a tick on which the player
//   names no video corrects nothing.

const TICK_MS = 250;
const WATCH_TICKS = 100; // 25 s
const STALL_TICKS = 12; // 3 s: the player gets a chance to seek on its own first.
const MAX_SEEKS = 2;
const LOW_TICKS = 8; // 2 s
const MAX_CAPS = 3;
const OFF_BY_S = 2;
const STALL_BACK_S = 0.5;
// A cap that was really set (setCap returned true) reloads the video, which can
// start it again from 0. It is then put back where the cap was set, while it
// still loads: a seek once it plays would add a second wait. Only a start over
// while not playing counts, as a video that plays on from 0 is a loop; Shorts
// are left out. Not after RESUME_TICKS or a key press of the viewer's, nor for
// less than RESUME_MIN_S.
const RESUME_TICKS = 12;
const RESUME_MIN_S = 0.5;
// After a seek of the watch's own the place to come back to is that seek's
// target. The check first waits this many ticks for it to land, so it is not
// sent twice.
const RESUME_HOLD_TICKS = 2;
// The last position this close to the end, then near 0: the video looped.
const LOOP_END_S = 1;
// The highest speed (SUPPORTED_SPEEDS in mse-hook.js), to tell how far a video
// can have played between two ticks.
const MAX_RATE = 2;

/**
 * @param {Window} win
 * @param {object} player YouTube's player
 * @param {number|null} at the position the reload should continue from, in
 *   seconds; null for a video that plays already (only stalls are corrected)
 * @param {() => boolean|void} onPlaying runs once, when the video first plays;
 *   true when it set the quality cap (which can reload the video)
 * @param {{isLow: () => boolean, setCap: () => boolean|void, keys?: () => number}} [quality]
 *   the speed's quality cap: setCap returns true when it set a range; keys
 *   counts the viewer's key presses
 * @param {string} [targetId] the video the speed changed on (else the one the player names now)
 * @param {() => void} [onEnd] runs when the check ends by itself (25 s, another
 *   video, a player that throws), not when the caller stops it
 * @returns {(() => void) & {running: () => boolean, moveBy: (seconds: number, lastPlace?: (from: number) => number, newRun?: boolean) => number|null, placeFor: (now: number) => number}}
 *   stops the check; running() is false once it ended; moveBy() moves the position the reload continues from while
 *   the video still loads and returns the new one, null when there is none to move; placeFor() says where another
 *   load goes on from, with the player at `now`
 */
export function watchPosition(win, player, at, onPlaying, quality, targetId, onEnd) {
  let ticks = 0;
  let stalled = 0;
  let seeks = 0;
  let played = false;
  // By the viewer while the video loads, and whether YouTube's player knows.
  let moved = false;
  let told = true;
  // No further than the last place for jumps forward, once the player knows it.
  let within = (place) => place;
  let low = 0;
  let caps = 0;
  // Where the cap was last set, while its reload may still come (null: none).
  let resumeAt = null;
  let resumeTicks = 0;
  let resumeSince = 0;
  let resumeKeys = 0;
  let resumeHold = 0;
  // Whether the video was seen playing at resumeAt since that was set. Before that a
  // start over may be the watch's own seek still under way: it is sent again, and
  // the wait goes on.
  let resumeLanded = true;
  // The position on the tick before and when it was read, to tell a loop from a reload.
  let lastNow = null;
  let lastNowAt = 0;
  // The window's own clock, which goes with its timers.
  const clock = () => (win.Date || Date).now();
  const keys = () => (quality && typeof quality.keys === 'function' ? quality.keys() : 0);
  const onShorts = () => {
    const body = win.document && win.document.body;
    return !!body && !!body.classList && body.classList.contains('WEB_PAGE_TYPE_SHORTS');
  };
  // keysBefore: the count before the cap was set, so a key pressed while it
  // is set is the viewer's.
  const armResume = (pos, keysBefore, hold) => {
    if (onShorts()) return;
    resumeAt = pos;
    resumeTicks = 0;
    resumeSince = clock();
    resumeKeys = keysBefore;
    resumeHold = hold || 0;
    resumeLanded = !hold;
  };
  // The wait ends after RESUME_TICKS ticks, or that long by the clock: a TV
  // busy for seconds runs a late tick once, not once for each it missed.
  const resumeOver = () => ++resumeTicks > RESUME_TICKS || clock() - resumeSince > RESUME_TICKS * TICK_MS;
  const looped = (now) => {
    if (lastNow === null || typeof player.getDuration !== 'function') return false;
    let duration;
    try { duration = player.getDuration(); } catch { return false; }
    // As far as it can have played since (a late tick may have missed the end).
    const reach = lastNow + Math.max(0, clock() - lastNowAt) / 1000 * MAX_RATE;
    return duration > 0 && reach >= duration - LOOP_END_S && now <= OFF_BY_S;
  };

  const namesVideos = typeof player.getVideoData === 'function';
  const idOf = () => {
    const data = namesVideos ? player.getVideoData() : null;
    return (data && data.video_id) || null;
  };
  let videoId = targetId || null;
  if (!videoId) {
    try { videoId = idOf(); } catch { /* checked on each tick */ }
  }

  // Whether the video plays from somewhere else than it was loaded for.
  const isOff = (now) => (moved ? Math.abs(now - at) : at - now) > OFF_BY_S;
  // Tells YouTube's player the place the viewer moved to while the video loads, so
  // it starts there. Only once the player names the place the load asked for: it
  // says 0 before, and a seek would start the video at 0:00. Not for a cued one
  // (left for Home), which a seek would play.
  const tellPlace = (state, now) => {
    if (told || played || state === 1 || state === 5 || !(now > 0)) return;
    told = true;
    at = within(at);
    player.seekTo(at, true);
  };

  let running = true;
  const stop = () => { running = false; win.clearInterval(timer); };
  stop.running = () => running;
  // lastPlace(from): the last place for jumps forward from there. `newRun`: the first of a run of presses.
  stop.moveBy = (seconds, lastPlace = () => Infinity, newRun = false) => {
    // Loaded again from 0 before YouTube had its answer, it goes on where the
    // viewer left it: a place nobody knows yet.
    if (!running || played || at === null || (!at && !moved)) return null;
    try {
      const id = idOf();
      if (videoId && id && id !== videoId) return null;
    } catch { /* busy: still this one */ }
    // Only asked where that is.
    if (!seconds) return at;
    if (!moved || newRun || seconds < 0) {
      const from = Math.max(0, at + Math.min(0, seconds));
      within = (place) => Math.min(place, lastPlace(from));
    }
    at = within(Math.max(0, at + seconds));
    moved = true;
    told = false;
    try { tellPlace(player.getPlayerState(), player.getCurrentTime()); } catch { /* there once it plays */ }
    return at;
  };
  // Where another load goes on from, while the video has not been seen playing
  // and put right. With no picture yet `now` is no early start: it is the place
  // asked for, or where the viewer went on YouTube's seek bar.
  stop.placeFor = (now) => {
    if (!running || played || at === null) return now;
    const video = win.document.querySelector('video');
    return (moved || (video && video.readyState)) && isOff(now) ? at : now;
  };
  const end = () => {
    stop();
    if (onEnd) onEnd();
  };
  const timer = win.setInterval(() => {
    let state;
    let now;
    let id;
    try {
      state = player.getPlayerState();
      now = player.getCurrentTime();
      id = idOf();
    } catch {
      end();
      return;
    }
    // Another video now (an id while it loads may still be missing).
    if (videoId && id && id !== videoId) {
      end();
      return;
    }
    if (!videoId) videoId = id;
    // No video named: it may be another one already, so this tick corrects
    // nothing.
    if (namesVideos && !id) {
      // The wait for the cap's reload runs on meanwhile, and ends on time.
      if (resumeAt !== null && resumeOver()) resumeAt = null;
      if (++ticks >= WATCH_TICKS) end();
      return;
    }

    if (resumeAt !== null) {
      // Only playing there counts: buffering near it may still be the seek
      // under way.
      if (state === 1 && Math.abs(now - resumeAt) <= OFF_BY_S) resumeLanded = true;
      if (resumeOver() || keys() !== resumeKeys || looped(now) || onShorts()) {
        resumeAt = null;
      } else if (resumeHold > 0) {
        resumeHold--;
      } else if (state !== 1 && now <= OFF_BY_S && resumeAt - now > RESUME_MIN_S) {
        // The cap's reload started it over: back where the cap was set, once,
        // so a player that cannot seek is not asked on every tick. A seek of
        // the watch's own that has not landed yet is sent again after the hold.
        const to = resumeAt;
        if (resumeLanded) resumeAt = null;
        else resumeHold = RESUME_HOLD_TICKS;
        try { player.seekTo(to, true); } catch { /* left where it is */ }
      }
    }
    lastNow = now;
    lastNowAt = clock();

    tellPlace(state, now);
    if (state === 1) {
      stalled = 0;
      if (!played) {
        played = true;
        if (moved) at = within(at);
        const target = at !== null && isOff(now) ? at : null;
        if (target !== null) {
          player.seekTo(target, true);
          // The read before the seek tells nothing of a loop after it.
          lastNow = null;
        }
        const keysBefore = keys();
        // onPlaying may set the cap (playback-speed.js), which can reload.
        // After a seek of our own the place to come back to is its target.
        if (onPlaying() === true && quality) {
          if (target === null) armResume(now, keysBefore);
          else armResume(target, keysBefore, RESUME_HOLD_TICKS);
        }
      }
      low = quality && quality.isLow() ? low + 1 : 0;
      if (low >= LOW_TICKS && caps < MAX_CAPS) {
        low = 0;
        caps++;
        const keysBefore = keys();
        if (quality.setCap() === true) armResume(now, keysBefore);
      }
    } else {
      const video = win.document.querySelector('video');
      const waiting = state === 3 && !!video && !video.seeking &&
        now > OFF_BY_S && Math.abs(video.currentTime - now) > OFF_BY_S;
      stalled = waiting ? stalled + 1 : 0;
      if (stalled >= STALL_TICKS && seeks < MAX_SEEKS) {
        stalled = 0;
        seeks++;
        player.seekTo(now - STALL_BACK_S, true);
      }
    }

    if (++ticks >= WATCH_TICKS) end();
  }, TICK_MS);
  return stop;
}
