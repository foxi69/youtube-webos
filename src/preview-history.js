/**
 * Keeps tile previews out of the watch history: a preview sends the same two
 * pings as a watched video, '/api/stats/playback' and '/api/stats/watchtime',
 * and they are dropped here. A ping is a preview's only when the page is not
 * the watch or the Shorts page and its URL has both autoplay=1 and vis=5; in
 * doubt it goes out.
 *
 * A preview opened with Open Playing Previews Without Reloading carries on as
 * the same playback (the same cpn), and without its start ping YouTube keeps
 * nothing of it. So that ping is kept, by its cpn, and sent just before the
 * first ping of that cpn that goes out.
 *
 * Imported before adblock.js: Tracking Block puts back the XMLHttpRequest
 * methods it found when it is turned off, and these have to be the ones it
 * finds.
 */
import { emptyUrl } from './hooks/empty-url.js';
import { noteWatched } from './watched-bar.js';

const DEBUG = false;

const PING_PATH_RE = /\/api\/stats\/(playback|watchtime)$/;
const AUTOPLAY_RE = /[?&]autoplay=1(?:&|$)/;
// A watchtime request that reports several spans has one value for each.
const VIS_RE = /[?&]vis=5(?:(?:,|%2C)5)*(?:&|$)/i;
const CPN_RE = /[?&]cpn=([^&]+)/;

// A preview plays 40 s from its start ping, and the first ping after OK comes
// at most 30 s later.
const KEEP_MS = 80000;
// The last few previews: a viewer opens one soon after moving past others.
const KEEP_MAX = 3;
/** Kept start pings: { cpn, at, url, send() }, oldest first. */
const kept = [];
// The pings of a playback wait until its kept start ping is answered, for
// START_WAIT_MS at most.
const starting = new Map();
const START_WAIT_MS = 5000;

/** 'playback' or 'watchtime' and the query of such a ping, or null. */
function pingOf(url) {
  const hash = url.indexOf('#');
  const full = hash === -1 ? url : url.slice(0, hash);
  const query = full.indexOf('?');
  const m = query === -1 ? null : PING_PATH_RE.exec(full.slice(0, query));
  return m ? { path: m[1], search: full.slice(query) } : null;
}

/**
 * Whether the page is the watch or the Shorts page. Read off the body, as
 * utils.js learns of a new page a moment later and a ping can come in between.
 * Without a body it counts as one, so the ping goes out.
 */
function onPlaybackPage() {
  const body = document.body;
  if (!body || !body.classList) return true;
  // A video that plays on behind the search (search-over-video.js) is watched,
  // not a preview.
  if (document.documentElement.classList.contains('foxtended-search-over-video')) return true;
  return body.classList.contains('WEB_PAGE_TYPE_WATCH') || body.classList.contains('WEB_PAGE_TYPE_SHORTS');
}

function isPreviewPing(url) {
  if (onPlaybackPage()) return false;
  const ping = pingOf(url);
  return !!ping && AUTOPLAY_RE.test(ping.search) && VIS_RE.test(ping.search);
}

function cpnOf(url) {
  const ping = pingOf(url);
  const m = ping && CPN_RE.exec(ping.search);
  return m ? m[1] : null;
}

function dropExpired() {
  const now = Date.now();
  while (kept.length && now - kept[0].at > KEEP_MS) kept.shift();
}

/** Keeps a dropped start ping; `send` sends it as it came, once. */
function keepStart(url, send) {
  const ping = pingOf(url);
  const cpn = ping && ping.path === 'playback' ? cpnOf(url) : null;
  if (!cpn) return;
  dropExpired();
  takeStart(cpn);
  kept.push({ cpn, at: Date.now(), url, send });
  if (kept.length > KEEP_MAX) kept.shift();
}

/** The kept start ping of a ping that goes out, taken off the list. */
function takeStart(cpn) {
  dropExpired();
  for (let i = 0; i < kept.length; i++) {
    if (kept[i].cpn === cpn) return kept.splice(i, 1)[0];
  }
  return null;
}

function urlOf(resource) {
  if (typeof resource === 'string') return resource;
  if (resource && typeof resource.url === 'string') return resource.url;
  return String(resource);
}

function log(what, via, url) {
  if (DEBUG || window.__foxtended_debug__) console.info('[PreviewHistory] ' + what + ' (' + via + '):', url);
}

const originalFetch = window.fetch;
const originalOpen = XMLHttpRequest.prototype.open;
const originalSend = XMLHttpRequest.prototype.send;
const originalAbort = XMLHttpRequest.prototype.abort;
const originalSetHeader = XMLHttpRequest.prototype.setRequestHeader;

/** Sends a kept start ping; settles once it is answered or failed. */
function sendKept(start) {
  log('Sent a kept preview start ping', 'before the ping of its cpn', start.url);
  return start.send();
}

function startBefore(cpn) {
  if (!cpn) return null;
  if (starting.has(cpn)) return starting.get(cpn);
  const start = takeStart(cpn);
  if (!start) return null;
  let sent;
  try {
    sent = sendKept(start);
  } catch {
    return Promise.resolve();
  }
  const pending = Promise.race([
    Promise.resolve(sent).then(() => { }, () => { }),
    new Promise((resolve) => { setTimeout(resolve, START_WAIT_MS); })
  ]);
  starting.set(cpn, pending);
  pending.then(() => { if (starting.get(cpn) === pending) starting.delete(cpn); });
  return pending;
}

if (typeof originalFetch === 'function') {
  window.fetch = function (resource) {
    const url = urlOf(resource);
    // indexOf first: every other request of the app passes here too.
    if (url.indexOf('/api/stats/') === -1) return originalFetch.apply(this, arguments);
    if (isPreviewPing(url)) {
      log('Dropped a preview ping', 'fetch', url);
      const args = arguments;
      keepStart(url, () => originalFetch.apply(window, args));
      // What YouTube answers a ping with; nobody reads it.
      return Promise.resolve(typeof Response === 'function' ? new Response(null, { status: 204 }) : { ok: true, status: 204 });
    }
    noteWatched(url);
    const cpn = cpnOf(url);
    const pending = startBefore(cpn);
    if (!pending) return originalFetch.apply(this, arguments);
    const self = this;
    const args = arguments;
    const go = () => originalFetch.apply(self, args);
    return pending.then(go);
  };
}

// A send held back for a kept start ping belongs to the operation it was made
// in: open() and abort() start another one, and the held send is dropped.
const nextOp = (xhr) => (xhr.__foxtendedOp = (xhr.__foxtendedOp || 0) + 1);

XMLHttpRequest.prototype.open = function (method, url) {
  nextOp(this);
  const urlStr = urlOf(url);
  const stats = urlStr.indexOf('/api/stats/') !== -1;
  this.__foxtendedPreviewPing = stats && isPreviewPing(urlStr) ? { method, url: urlStr, headers: [] } : null;
  this.__foxtendedCpn = null;
  if (this.__foxtendedPreviewPing) {
    log('Dropped a preview ping', 'XHR', urlStr);
    // An empty answer instead of the ping, so the caller still gets its load
    // event.
    return originalOpen.call(this, 'GET', emptyUrl(), arguments.length > 2 ? arguments[2] : true);
  }
  if (stats) noteWatched(urlStr);
  const cpn = stats && cpnOf(urlStr);
  this.__foxtendedCpn = cpn || null;
  return originalOpen.apply(this, arguments);
};
XMLHttpRequest.prototype.send = function (body) {
  const preview = this.__foxtendedPreviewPing;
  if (preview) {
    // As the ping came: without the cookies it would not count for the account.
    const credentials = this.withCredentials;
    keepStart(preview.url, () => new Promise((resolve) => {
      const x = new XMLHttpRequest();
      x.addEventListener('loadend', resolve);
      originalOpen.call(x, preview.method, preview.url, true);
      x.withCredentials = credentials;
      preview.headers.forEach((h) => { originalSetHeader.call(x, h[0], h[1]); });
      originalSend.call(x, body);
    }));
    return originalSend.call(this);
  }
  const pending = startBefore(this.__foxtendedCpn);
  if (!pending) return originalSend.apply(this, arguments);
  this.__foxtendedCpn = null;
  const self = this;
  const args = arguments;
  const op = self.__foxtendedOp;
  const go = () => {
    if (self.__foxtendedOp === op) originalSend.apply(self, args);
  };
  pending.then(go);
};
// A dropped preview's headers, for its start ping sent later as it came.
if (typeof originalSetHeader === 'function') {
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    if (this.__foxtendedPreviewPing) this.__foxtendedPreviewPing.headers.push([name, value]);
    return originalSetHeader.apply(this, arguments);
  };
}
if (typeof originalAbort === 'function') {
  XMLHttpRequest.prototype.abort = function () {
    nextOp(this);
    return originalAbort.apply(this, arguments);
  };
}
