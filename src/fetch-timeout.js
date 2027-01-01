// fetch() of a JSON answer with one deadline for the headers and the body, so a
// server that stalls in the middle of the body does not hang the caller. From
// mirijanristic's fork (src/core/fetch-timeout.js).

const HAS_ABORT_CONTROLLER = typeof AbortController !== 'undefined';
// A request that fails this soon went out on a dead connection, as one kept
// open often is after a long pause. Sent once more, it gets a new one. Slower
// failures are the network's own.
const DEAD_CONNECTION_MS = 1000;
// After a second try failed as well, none is sent twice for this long: then
// there is no network.
const RESEND_PAUSE_MS = 10000;
let resendFailedAt = 0;

function abortError() {
  const error = new Error('aborted');
  error.name = 'AbortError';
  return error;
}

/**
 * Resolves with `{ ok, status, data }`: the parsed body of a 2xx answer, or `data: null` (body
 * unread) for any other status. Rejects like fetch() does, with Error('timeout') once
 * `timeoutMs` passes, and with an AbortError when `opts.signal` aborts. A request that ends on
 * a dead connection is sent once more, under the same deadline.
 *
 * A timeout drops the connection too, but webOS 3 and 4 have no AbortController: there the
 * request runs on, and its answer is never handed out.
 *
 * `opts.bodyOn` lists other statuses whose body is read as well (DeArrow's 404 carries the
 * video's random frame time); `ok` stays false for them.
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
    // Rejected before the controller aborts, or a timeout would read as an
    // abort.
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
  // A wrapped fetch can throw instead of returning a promise: that goes into
  // the race too, so the timer and the abort listener are cleaned up.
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
