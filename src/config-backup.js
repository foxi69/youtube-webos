/**
 * A copy of the settings in IndexedDB.
 *
 * The settings live in localStorage, which YouTube TV empties now and then
 * (localStorage.clear() on some sign-outs and app resets), and with it every
 * setting went back to its default. Each write of the settings is copied here,
 * under the same keys; when the app starts with no settings in localStorage,
 * config.js reads the copy back. From Zucchiniii's fork.
 *
 * Every call is best effort: no IndexedDB, a blocked or failing database, or a
 * quota error leaves the settings as they would be without the copy.
 */

const DB_NAME = 'foxtended-settings-backup';
const STORE = 'kv';

let dbPromise = null;
// The connection dbPromise holds once it opened.
let openedDb = null;

/** Drops the cached connection `db` (closed by the browser, say) so the next read or write opens again. */
function forgetDb(db) {
  if (db && db === openedDb) { openedDb = null; dbPromise = null; }
}

/**
 * The database: null on a TV with no IndexedDB at all (there is no copy
 * there, and never was one); a database that is there but does not open
 * (an error, blocked, a throw) rejects, so a read of it is not taken for an
 * empty copy.
 */
// A blocked open whose request has not answered yet: another open would only
// queue behind it (IndexedDB takes them in order), so none is asked meanwhile;
// the reads and writes fail at once and the copy waits for the next one after it.
let blockedOpen = false;

function openDb() {
  if (dbPromise) return dbPromise;
  if (blockedOpen) return Promise.reject(new Error('backup database still blocked'));
  dbPromise = new Promise((resolve, reject) => {
    let idb;
    try { idb = window.indexedDB || null; } catch { idb = null; }
    if (!idb) { resolve(null); return; }
    let request;
    try { request = idb.open(DB_NAME, 1); }
    catch (e) { reject(e); return; }
    request.onupgradeneeded = () => {
      try { request.result.createObjectStore(STORE); } catch { /* there already */ }
    };
    // A blocked open is given up (the next read or write opens again), and so
    // is one with no answer at all after the read's deadline: the writes after
    // it would otherwise all wait on it for the rest of the run. If it still
    // gets through later, that connection is closed, not left open beside the next one.
    let gaveUp = false;
    const noAnswer = setTimeout(() => { gaveUp = true; reject(new Error('backup database gave no answer')); }, READ_TIMEOUT_MS);
    request.onsuccess = () => {
      clearTimeout(noAnswer);
      blockedOpen = false;
      const db = request.result;
      if (gaveUp) {
        try { db.close(); } catch { /* gone already */ }
        return;
      }
      openedDb = db;
      // Closed by the browser (storage cleared, a newer version opened
      // elsewhere): later writes must not keep using it.
      db.onclose = () => forgetDb(db);
      db.onversionchange = () => { try { db.close(); } catch { /* gone already */ } forgetDb(db); };
      resolve(db);
    };
    request.onerror = () => { clearTimeout(noAnswer); blockedOpen = false; reject(request.error || new Error('backup database failed to open')); };
    request.onblocked = () => { clearTimeout(noAnswer); gaveUp = true; blockedOpen = true; reject(new Error('backup database blocked')); };
  });
  // A failed open is not kept: the next read or write tries again, so one
  // passing error does not leave the rest of the run with no copy.
  const opening = dbPromise;
  opening.catch(() => { if (dbPromise === opening) dbPromise = null; });
  return dbPromise;
}

// Generous: a slow TV's read that does answer must not count as failed (on
// webOS 25 the read takes well under a second). Writes wait for the open as
// long, no more: one that never settles would keep each write's entries.
const READ_TIMEOUT_MS = 10000;

/** `promise`, or a rejection once `ms` pass with no answer. */
function withDeadline(promise, ms, what) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(what + ' timed out')), ms);
    promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

// The writes waiting for the open in progress (openWaitersFor): one handler
// on that open answers them all, so an open that never answers keeps only
// the writes still within their deadline, not one handler per write made.
let openWaitersFor = null;
let openWaiters = null;

/** The database for a write, or a rejection once `ms` pass with no answer. */
function openForWrite(ms) {
  return new Promise((resolve, reject) => {
    const opening = openDb();
    if (openWaitersFor !== opening) {
      const waiters = new Set();
      openWaitersFor = opening;
      openWaiters = waiters;
      const answer = (db, error) => {
        // Answered: a later write adds its own handler (run at once).
        if (openWaitersFor === opening) openWaitersFor = null;
        waiters.forEach((waiter) => { waiter(db, error); });
        waiters.clear();
      };
      opening.then((db) => answer(db, null), (e) => answer(null, e));
    }
    const waiters = openWaiters;
    const waiter = (db, error) => {
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(db);
    };
    const timer = setTimeout(() => {
      waiters.delete(waiter);
      reject(new Error('backup open timed out'));
    }, ms);
    waiters.add(waiter);
  });
}

/** Writes each [key, text] pair; a key whose text is null is deleted. False when it could not. */
export function backupWrite(entries) {
  return openForWrite(READ_TIMEOUT_MS).catch(() => null).then((db) => {
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        for (const [key, text] of entries) {
          if (text === null) store.delete(key);
          else store.put(text, key);
        }
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        // A connection closed under it (InvalidStateError): the next write opens again.
        forgetDb(db);
        resolve(false);
      }
    });
  });
}

/**
 * Every [key, text] pair whose key starts with `prefix`; [] when there is no
 * copy (no IndexedDB, or an empty one). A read that fails part way rejects, so
 * a part of the copy is never taken for all of it; so does one with no answer
 * within READ_TIMEOUT_MS (a database that never answers would otherwise keep
 * the restore, and every switch of account waiting for it, for the whole run).
 */
export function backupReadAll(prefix) {
  return withDeadline(readAll(prefix), READ_TIMEOUT_MS, 'backup read');
}

function readAll(prefix) {
  return openDb().then((db) => {
    if (!db) return [];
    return new Promise((resolve, reject) => {
      const out = [];
      try {
        const tx = db.transaction(STORE, 'readonly');
        const request = tx.objectStore(STORE).openCursor();
        // The last record read is not the read done: a transaction that then
        // aborts (the connection closed) is a failed read, retried next start.
        tx.oncomplete = () => resolve(out);
        tx.onabort = () => reject(tx.error || new Error('backup read aborted'));
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          const key = String(cursor.key);
          if (key.indexOf(prefix) === 0 && typeof cursor.value === 'string') out.push([key, cursor.value]);
          cursor.continue();
        };
        request.onerror = () => reject(request.error || new Error('backup read failed'));
      } catch (e) {
        forgetDb(db);
        reject(e);
      }
    });
  });
}
