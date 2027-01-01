/**
 * A play queue: videos added from the long-press menu or with a key play one
 * after another when the current video ends, before YouTube's autoplay does,
 * and at the player's Next. It lasts until the app closes.
 *
 * The idea is from MickLesk's fork (src/video-queue.ts).
 */
import { showNotification } from './notifications.js';
import { getVideo } from './utils.js';
import { ResolveCommandRegistry } from './app_api/index';
import { stopsAtEnd } from './repeat-video.js';

// YouTube answers for a video it refuses in bursts about half a second apart,
// and each answer must be over before the next video opens: one that came late
// would count against that video.
// ponytail: a fixed wait, a burst slower than this skips a good video.
const REFUSAL_SETTLE_MS = 2000;

const queue = [];
// A video can report its end more than once.
let endHandled = false;
// When the queue last went on at an end. A Next pressed for the video that was
// ending comes up to END_PRESS_MS later, as the queued one loads.
let endedAt = 0;
const END_PRESS_MS = 1000;
// The queued video on its way to the screen: { videoId, title, from, at }. It
// leaves the screen to the one before for OPENING_MS at most.
let opening = null;
const OPENING_MS = 3000;
let refusalTimer = null;
// The queued video whose command still waits for the TV app's resolver (only
// while it is being looked for; once found, the command goes at once).
let dispatching = null;

// The queued videos that have had their turn, the one on screen last: the
// player's Previous goes back along them, and Next leads to the one it left.
const played = [];
// As far back as YouTube's own Previous goes.
const PLAYED_MAX = 10;
// When the player's Previous was pressed, 0 once it is dealt with. The video
// before it is on its way at once; a press that only starts the video over
// changes no address, and is forgotten after PREVIOUS_MS.
let previousAt = 0;
const PREVIOUS_MS = 5000;
// Further into a video than about this, in seconds, Previous only starts it over.
const STARTS_OVER_S = 6;

const isQueued = (videoId) => queue.some((item) => item.videoId === videoId);

export function addToQueue(videoId, title) {
  if (isQueued(videoId)) {
    showNotification('Already in the queue');
    return;
  }
  queue.push({ videoId, title });
  showNotification(`Added to queue (${queue.length}): ${title}`);
}

/** The queued videos, next first: [{ videoId, title }] (a copy). */
export function queuedVideos() {
  return queue.map((item) => ({ videoId: item.videoId, title: item.title }));
}

export function clearQueue() {
  queue.length = 0;
  played.length = 0;
  // A video whose command still waits goes too: it is neither sent late nor
  // put back. One already sent plays on.
  if (dispatching) {
    if (opening === dispatching) opening = null;
    dispatching = null;
  }
  showNotification('Queue cleared');
}

/** The video the watch page's address names, or null away from it. */
function watchedId() {
  const m = /^#\/watch\?(?:[^#]*&)?v=([^&]+)/.exec(window.location.hash);
  return m ? m[1] : null;
}

/**
 * Another video on the watch page than the attempt's own and the one that was
 * on when it began: the viewer chose it.
 */
function choseAnother(attempt) {
  const shown = watchedId();
  return !!shown && shown !== attempt.videoId && shown !== attempt.from;
}

/** The attempt's video goes back to the front, and plays at the next end. */
function putBack(attempt) {
  queue.unshift(attempt);
  if (opening === attempt) opening = null;
  dispatching = null;
}

/** Plays the next queued video; false when the queue is empty. */
function playNext() {
  // A video whose command still waits is not lost to a second call (an end
  // meanwhile): it goes first, in a new attempt.
  if (dispatching) queue.unshift(dispatching);
  const item = queue.shift();
  if (!item) return false;
  // Each attempt is its own object, so a late answer to an earlier attempt for
  // the same video finds it no longer current and leaves this one alone.
  // `from`: the video the watch page showed when this attempt began, `at`: when that was.
  const next = { videoId: item.videoId, title: item.title, from: watchedId(), at: Date.now() };
  clearTimeout(refusalTimer);
  // One skipped while it was loading has had its turn: Previous leads to it.
  if (opening && !dispatching) noteTurn(opening);
  opening = next;
  showNotification(`Next in queue: ${next.title} (${queue.length} left)`);
  // YouTube's own command: a new address alone loses to the step back to Home
  // that YouTube takes right after a video ends.
  dispatching = next;
  ResolveCommandRegistry.getInstance()
    .then(
      (registry) => {
        // The viewer started another video meanwhile (see the state listener).
        if (dispatching !== next) return;
        // Or chose one that is still loading and has not reported PLAYING.
        if (choseAnother(next)) { putBack(next); return; }
        dispatching = null;
        registry.dispatchCommand({ watchEndpoint: { videoId: next.videoId } });
      },
      (err) => {
        // A failed lookup: told only while this attempt is still the current
        // one (not after a newer attempt or a cleared queue took over).
        if (dispatching !== next) return;
        dispatching = null;
        throw err;
      }
    )
    .catch((err) => {
      console.warn('[Queue] Could not play the next video:', err);
      if (opening === next) opening = null;
      showNotification(`Could not play: ${next.title}`);
    });
  return true;
}

/** Whether a press now was meant for the video that has just ended: the queued one is on its way, not the one behind it. */
const pressedAtEnd = () => !!opening && Date.now() - endedAt < END_PRESS_MS;

export function playNextInQueue() {
  // Next pressed again while the next video's command waits: it is on its way.
  if (dispatching || pressedAtEnd()) {
    showNotification(`On its way: ${(dispatching || opening).title}`);
    return;
  }
  if (!playNext()) showNotification('The queue is empty');
}

/** Plays this queued video now; the others stay, in their order. */
export function playQueued(videoId) {
  if (dispatching) putBack(dispatching);
  const index = queue.findIndex((item) => item.videoId === videoId);
  if (index === -1) return;
  queue.unshift(queue.splice(index, 1)[0]);
  playNext();
}

/**
 * The player's Next, for the queue: false when it is YouTube's. Its own goes
 * to a video it recommends, past the queue.
 */
export function nextFromQueue() {
  if (!watchedId()) return false;
  if (pressedAtEnd()) return true;
  return playNext();
}

function skipRefused() {
  const refused = opening;
  opening = null;
  // Left for another page or video while the answers settled.
  if (!refused || !window.location.hash.includes(refused.videoId)) return;
  showNotification(`Could not play: ${refused.title}`);
  playNext();
}

/**
 * The playability status of a player response. It names no video and YouTube
 * reports no end for a refused one, so without this the queue would wait for
 * ever. Only the two statuses with no way forward: on the others (age check,
 * content warning) the viewer has something to answer.
 */
export function noteQueuePlayability(status) {
  if (!opening || (status !== 'ERROR' && status !== 'UNPLAYABLE')) return;
  clearTimeout(refusalTimer);
  refusalTimer = setTimeout(skipRefused, REFUSAL_SETTLE_MS);
}

/** A queued video plays: it is not played again at the next end. */
function noteTurn(item) {
  played.push(item);
  if (played.length > PLAYED_MAX) played.shift();
}

// The player's Previous went from a queued video, playing or still loading, to
// the one before it: the one it left is next again.
window.addEventListener('hashchange', () => {
  const left = opening || played[played.length - 1];
  const shown = watchedId();
  if (!left || !shown || shown === left.videoId || Date.now() - previousAt > PREVIOUS_MS) return;
  previousAt = 0;
  if (opening) opening = null;
  else played.pop();
  if (!isQueued(left.videoId)) queue.unshift(left);
});

ResolveCommandRegistry.setHooks({
  signalAction: (resolveCommand, payload, extra) => {
    const signal = payload.signalAction && payload.signalAction.signal;
    if (signal === 'PLAYER_PLAY_NEXT') {
      previousAt = 0;
      if (nextFromQueue()) return true;
    }
    if (signal === 'PLAYER_PLAY_PREVIOUS') {
      const video = opening ? null : getVideo();
      previousAt = video && video.currentTime > STARTS_OVER_S ? 0 : Date.now();
    }
    return resolveCommand(payload, extra);
  }
}).catch((err) => {
  console.warn('[Queue] resolveCommand hook not installed:', err);
});

window.addEventListener('yt-player-state-change', ({ detail }) => {
  if (!detail) return;
  // Another video playing on the watch page while the queued one's command
  // still waits: the viewer chose it. The queued video goes back to the front
  // and plays at the next end instead. Told by the address, not the event's
  // id: the video that was on when the attempt began may report PLAYING again
  // (after buffering, or still playing when Queue Next was pressed), and an
  // event may name no video.
  if (detail.state === 1 && dispatching && choseAnother(dispatching)) putBack(dispatching);
  if (detail.state === 1 && opening && detail.videoId === opening.videoId) {
    noteTurn(opening);
    opening = null;
    clearTimeout(refusalTimer);
  } else if (detail.state === 1 && opening && !dispatching && choseAnother(opening)) {
    // Left for that one while it was loading.
    opening = null;
  }
  // A queued video the viewer opened from the Queue row (or anywhere): it has
  // had its turn, and is not played again at the next end. On the watch page
  // only: its preview playing behind the home screen is no turn.
  if (detail.state === 1 && detail.videoId && watchedId() === detail.videoId) {
    const index = queue.findIndex((item) => item.videoId === detail.videoId);
    if (index !== -1) noteTurn(queue.splice(index, 1)[0]);
    // Another video, of the viewer's own choice: Previous from it leaves
    // nothing of the queue's.
    else if (played.length && played[played.length - 1].videoId !== detail.videoId) played.length = 0;
  }
  if (detail.state !== 0) {
    endHandled = false;
    return;
  }
  // Previews behind the home screen end too. An end that comes before Stop after
  // this video could stop the video is taken back (repeat-video.js).
  if (endHandled || !queue.length || stopsAtEnd() || !window.location.hash.startsWith('#/watch')) return;
  endHandled = true;
  // The queued one is on its way: Next was pressed just before the end, or the
  // ended video was loaded again for a speed and has ended once more.
  if (opening && !dispatching && detail.videoId && detail.videoId !== opening.videoId && Date.now() - opening.at < OPENING_MS) return;
  endedAt = Date.now();
  playNext();
});
