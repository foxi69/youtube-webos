/**
 * A copy of the settings in IndexedDB, as YouTube TV empties localStorage now
 * and then (some sign-outs and app resets). Each write of the settings is
 * copied here under the same keys; when the app starts with none in
 * localStorage, config.js reads the copy back. From Zucchiniii's fork.
 *
 * Best effort: with no IndexedDB, or one that is blocked or fails, the settings
 * are as without the copy.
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
 * The database, or null where there is no IndexedDB. One that is there but does
 * not open rejects, so a read of it is not taken for an empty copy.
 */
// A blocked open that has not answered yet. Another one would only queue behind
// it, so reads and writes fail at once meanwhile.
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
    // An open that is blocked, or has no answer by the read's deadline, is given up, so
    // later writes do not all wait on it. If it still gets through later, its
    // connection is closed.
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
  // A failed open is not kept: the next read or write tries again.
  const opening = dbPromise;
  opening.catch(() => { if (dbPromise === opening) dbPromise = null; });
  return dbPromise;
}

// Long enough for a slow TV's read. Writes wait for the open as long, no more:
// one that never settles would keep each write's entries.
const READ_TIMEOUT_MS = 10000;

/** `promise`, or a rejection once `ms` pass with no answer. */
function withDeadline(promise, ms, what) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(what + ' timed out')), ms);
    promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

// The writes waiting for the open in progress (openWaitersFor). One handler on
// that open answers them all, so an open that never answers does not gather one
// per write.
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
 * copy. A read that fails part way, or has no answer within READ_TIMEOUT_MS,
 * rejects, so a part of the copy is never taken for all of it.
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
        // Done only once the transaction is: one that aborts after the last
        // record is a failed read.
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
