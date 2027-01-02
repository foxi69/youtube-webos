/**
 * A play queue: videos added from the long-press menu or with a key play one
 * after another when the current video ends, before YouTube's autoplay does,
 * and at the player's Next. It is kept until it is played or cleared, also over
 * a restart of the app. The idea is from MickLesk's fork (src/video-queue.ts).
 */
import { configActiveProfile, configAddChangeListener } from './config.js';
import { showNotification } from './notifications.js';
import { getVideo } from './utils.js';
import { ResolveCommandRegistry } from './app_api/index';
import { stopsAtEnd } from './repeat-video.js';

// YouTube answers for a video it refuses in bursts about half a second apart.
// The next video opens only after this wait, or a late answer would count
// against it.
const REFUSAL_SETTLE_MS = 2000;

const queue = [];
// A video can report its end more than once.
let endHandled = false;
// When the queue last went on at an end. A Next pressed within END_PRESS_MS of
// it was meant for the video that ended.
let endedAt = 0;
const END_PRESS_MS = 1000;
// The queued video on its way to the screen: { videoId, title, from, at }. For
// OPENING_MS an end of the video before it does not count.
let opening = null;
const OPENING_MS = 3000;
let refusalTimer = null;
// The queued video whose command waits while the TV app's resolver is being
// looked for.
let dispatching = null;

// The queued videos that have had their turn, the one on screen last: the
// player's Previous goes back along them, and Next leads to the one it left.
const played = [];
// As far back as YouTube's own Previous goes.
const PLAYED_MAX = 10;
// When the player's Previous was pressed, 0 once it is dealt with. A press that
// only starts the video over changes no address, and is forgotten after
// PREVIOUS_MS.
let previousAt = 0;
const PREVIOUS_MS = 5000;
// Further into a video than about this, in seconds, Previous only starts it over.
const STARTS_OVER_S = 6;

// The queues as stored, by owner: an account with settings of its own
// (config.js), or SHARED for all the others.
const STORE_KEY = 'foxtended-queue';
const SHARED = 'shared';
const GUEST = 'guest';
let kept = {};
try { kept = Object.assign({}, JSON.parse(window.localStorage.getItem(STORE_KEY))); } catch { /* a broken one, or no storage */ }
const ownerNow = () => configActiveProfile() || SHARED;
let owner = ownerNow();

const isWhole = (item) => !!item && /^[\w-]{11}$/.test(item.videoId) && typeof item.title === 'string' && !!item.title;

function readQueue() {
  queue.length = 0;
  if (Array.isArray(kept[owner])) queue.push(...kept[owner].filter(isWhole));
}
readQueue();

/**
 * Stores the queue as it is now, in front the video on its way: an app closed before it
 * plays still has it. A guest's only lasts until the app closes.
 */
function store() {
  const waits = opening && !opening.cleared && !isQueued(opening.videoId);
  const list = (waits ? [{ videoId: opening.videoId, title: opening.title }] : []).concat(queuedVideos());
  if (list.length && owner !== GUEST) kept[owner] = list;
  else delete kept[owner];
  try { window.localStorage.setItem(STORE_KEY, JSON.stringify(kept)); } catch { /* kept until the app closes */ }
}

/** The queued video on its way from now on, or null: it plays, or does not any more. */
function setOpening(item) {
  opening = item;
  store();
}

// Another account: its queue takes the place of this one's, and nothing of what
// was played or on its way goes over to it.
window.addEventListener('foxtended-profile-change', () => {
  const next = ownerNow();
  // From guest to guest it is a new guest.
  if (next === owner && next !== GUEST) return;
  // One whose command still waits is not sent: it stays queued where it was.
  if (dispatching) putBack(dispatching);
  setOpening(null);
  played.length = 0;
  owner = next;
  readQueue();
});
// The switch itself: the viewer is the same, and the queue goes along. With a
// guest, whose own is not kept, the one of all stays stored too.
configAddChangeListener('perAccountSettings', () => {
  const next = ownerNow();
  if (next !== GUEST) delete kept[owner];
  owner = next;
  // With none on hand, the one stored for the new owner is back.
  if (!queue.length) readQueue();
  store();
});

const isQueued = (videoId) => queue.some((item) => item.videoId === videoId);

export function addToQueue(videoId, title) {
  if (isQueued(videoId)) {
    showNotification('Already in the queue');
    return;
  }
  queue.push({ videoId, title });
  store();
  showNotification(`Added to queue (${queue.length}): ${title}`);
}

/** The queued videos, next first: [{ videoId, title }] (a copy). */
export function queuedVideos() {
  return queue.map((item) => ({ videoId: item.videoId, title: item.title }));
}

/** Puts the queued videos in the order of `videoIds`: one that has left stays out, one not named keeps its place. */
export function orderQueue(videoIds) {
  const ordered = videoIds.map((id) => queue.find((item) => item.videoId === id)).filter(Boolean);
  queue.forEach((item, i) => { if (videoIds.includes(item.videoId)) queue[i] = ordered.shift(); });
  store();
}

export function clearQueue() {
  queue.length = 0;
  played.length = 0;
  // A video whose command still waits goes too; one already sent plays on, but
  // Previous puts it back no more.
  if (opening) opening.cleared = true;
  if (dispatching) {
    if (opening === dispatching) opening = null;
    dispatching = null;
  }
  store();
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
  store();
}

/** Plays the next queued video; false when the queue is empty. */
function playNext() {
  // A video whose command still waits is not lost to a second call (an end
  // meanwhile): it goes first, in a new attempt.
  if (dispatching) queue.unshift(dispatching);
  const item = queue.shift();
  if (!item) return false;
  // An object of its own for each attempt, so a late answer to an earlier one for the
  // same video finds it no longer current. `from` is the video the watch page showed when
  // it began, `at` the time.
  const next = { videoId: item.videoId, title: item.title, from: watchedId(), at: Date.now() };
  clearTimeout(refusalTimer);
  // One skipped while it was loading has had its turn: Previous leads to it.
  if (opening && !dispatching) noteTurn(opening);
  setOpening(next);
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
        // A failed lookup is told only while this attempt is still the current
        // one. The video stays first in the queue.
        if (dispatching !== next) return;
        putBack(next);
        throw err;
      }
    )
    .catch((err) => {
      console.warn('[Queue] Could not play the next video:', err);
      if (opening === next) setOpening(null);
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
 * The player's Next: plays the next queued video, or returns false when the
 * press is YouTube's to handle.
 */
export function nextFromQueue() {
  // Not by the id: a playlist's address can come without one.
  if (!window.location.hash.startsWith('#/watch')) return false;
  if (pressedAtEnd()) return true;
  return playNext();
}

function skipRefused() {
  const refused = opening;
  setOpening(null);
  // Left for another page or video while the answers settled.
  if (!refused || !window.location.hash.includes(refused.videoId)) return;
  showNotification(`Could not play: ${refused.title}`);
  playNext();
}

/**
 * Takes the playability status of a player response: YouTube reports no end for
 * a video it refuses, so the queue would wait for ever. Only the two statuses
 * with no way forward count, as at the others (age check, content warning) the
 * viewer has something to answer.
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
  if (opening) setOpening(null);
  else played.pop();
  if (left.cleared || isQueued(left.videoId)) return;
  queue.unshift(left);
  store();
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
  // The viewer chose another video while the queued one's command still waited:
  // the queued one goes back to the front. Told by the address, not the event's
  // id, as the video before can report PLAYING again and an event may name no
  // video.
  if (detail.state === 1 && dispatching && choseAnother(dispatching)) putBack(dispatching);
  if (detail.state === 1 && opening && detail.videoId === opening.videoId) {
    noteTurn(opening);
    setOpening(null);
    clearTimeout(refusalTimer);
  } else if (detail.state === 1 && opening && !dispatching && choseAnother(opening)) {
    // Left for that one while it was loading.
    setOpening(null);
  }
  // A queued video the viewer opened has had its turn and is not played again
  // at the next end. On the watch page only: a preview on the home screen is no
  // turn.
  if (detail.state === 1 && detail.videoId && watchedId() === detail.videoId) {
    const index = queue.findIndex((item) => item.videoId === detail.videoId);
    if (index !== -1) {
      noteTurn(queue.splice(index, 1)[0]);
      store();
    }
    // A video of the viewer's own choice: Previous from it no longer goes back
    // along the queue.
    else if (played.length && played[played.length - 1].videoId !== detail.videoId) played.length = 0;
  }
  if (detail.state !== 0) {
    endHandled = false;
    return;
  }
  // Previews on the home screen end too. With Stop after this video on,
  // repeat-video.js takes the end back, so the queue does not go on.
  if (endHandled || !queue.length || stopsAtEnd() || !window.location.hash.startsWith('#/watch')) return;
  endHandled = true;
  // The queued one is on its way: Next was pressed just before the end, or the
  // ended video was loaded again for a speed and has ended once more.
  if (opening && !dispatching && detail.videoId && detail.videoId !== opening.videoId && Date.now() - opening.at < OPENING_MS) return;
  endedAt = Date.now();
  playNext();
});
