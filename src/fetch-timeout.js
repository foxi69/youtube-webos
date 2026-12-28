// fetch() of a JSON answer with one deadline that covers the body as well as
// the headers. Clearing the timer when the headers arrived left `res.json()`
// with no deadline at all: a server that stalled mid-body hung the caller for
// good (no fallback server, no retry, no next refresh). The timer is cleared
// on every outcome, so a request that won the race leaves nothing to fire.
// Ported from mirijanristic's fork (src/core/fetch-timeout.js).

const HAS_ABORT_CONTROLLER = typeof AbortController !== 'undefined';
// A request that fails this soon found the connection dead that it was sent on:
// after half an hour without one, the ones kept open are often gone. Sent once
// more, it gets a new connection. Slower failures are the network's own.
const DEAD_CONNECTION_MS = 1000;
// None is sent twice for this long once a second try failed as well: then there
// is no network, and the callers' own retries are enough.
const RESEND_PAUSE_MS = 10000;
let resendFailedAt = 0;

function abortError() {
  const error = new Error('aborted');
  error.name = 'AbortError';
  return error;
}

/**
 * Resolves with `{ ok, status, data }`: the parsed body of a 2xx answer, or
 * `data: null` (body unread) for any other status. Rejects like fetch() does,
 * with Error('timeout') once `timeoutMs` passes - headers or body - and with
 * an AbortError when `opts.signal` aborts.
 *
 * A request that ends on a dead connection is sent once more, under the same
 * deadline (every one is a GET).
 *
 * The request runs on its own AbortController where the engine has one, so a
 * timeout drops the connection too. Without one (webOS 3 and 4) the request
 * itself runs on, but its answer is never handed out after the deadline.
 *
 * `opts.bodyOn` lists other statuses whose body is read as well (DeArrow's
 * 404 still carries the video's random frame time); `ok` stays false for them.
 *
 * @param {string} url
 * @param {number} timeoutMs
 * @param {{ signal?: AbortSignal, bodyOn?: number[] }} [opts] caller's signal, to cancel early
 */
export function fetchJsonWithTimeout(url, timeoutMs, opts) {
  const outer = opts && opts.signal ? opts.signal : null;
  if (outer && outer.aborted) return Promise.reject(abortError());
  const controller = HAS_ABORT_CONTROLLER ? new AbortController() : null;
  let timer = null;
  let onOuterAbort = null;

  const cutoff = new Promise((_, reject) => {
    // Rejected before the controller aborts: the request's own AbortError
    // would otherwise win the race and a timeout would read as an abort.
    timer = setTimeout(() => {
      timer = null;
      reject(new Error('timeout'));
      if (controller) controller.abort();
    }, timeoutMs);

    if (outer) {
      onOuterAbort = () => {
        reject(abortError());
        if (controller) controller.abort();
      };
      outer.addEventListener('abort', onOuterAbort);
    }
  });

  const bodyOn = opts && opts.bodyOn ? opts.bodyOn : null;
  const send = () => (controller ? fetch(url, { signal: controller.signal }) : fetch(url));
  // A wrapper can throw before returning a promise. Keep that rejection in
  // the race too, so the deadline and outer abort listener are cleaned up.
  const request = Promise.resolve().then(() => {
    if (outer && outer.aborted) throw abortError();
    const sent = Date.now();
    return send().catch((error) => {
      const now = Date.now();
      // The deadline has passed, or the caller has given up.
      const over = !timer || (outer && outer.aborted);
      if (over || now - sent >= DEAD_CONNECTION_MS || navigator.onLine === false || Math.abs(now - resendFailedAt) < RESEND_PAUSE_MS) throw error;
      return send().catch((again) => {
        resendFailedAt = Date.now();
        throw again;
      });
    });
  }).then(
    response => (response.ok || (bodyOn && bodyOn.indexOf(response.status) !== -1)
      ? response.json().then(data => ({ ok: response.ok, status: response.status, data }))
      : { ok: false, status: response.status, data: null })
  );
  // The losing side of the race must not surface as an unhandled rejection.
  request.catch(() => { });

  const cleanup = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (outer && onOuterAbort) outer.removeEventListener('abort', onOuterAbort);
  };

  return Promise.race([request, cutoff]).then(
    (result) => { cleanup(); return result; },
    (error) => { cleanup(); throw error; }
  );
}
