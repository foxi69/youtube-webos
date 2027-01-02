/**
 * A stand-in IndexedDB for the tests of the settings copy (src/config-backup.js),
 * and config.js's name for an account's settings record.
 */
/**
 * A small IndexedDB: one database whose records are kept in `data` across page loads, with its version and
 * object stores on data.version and data.stores. Like a real one, it calls onupgradeneeded before onsuccess
 * at a higher version, throws NotFoundError for a store never created and ReadOnlyError for a write in a
 * readonly transaction, and lands a write only once no cursor is reading. An open of any name but DB_NAME
 * fails: under another name the users would lose their copy.
 *
 * opts:
 *   - gate: a promise the cursor waits for before its first record
 *   - abortReads: a read transaction aborts once its cursor has given every record; readsAborted counts the
 *     aborts delivered
 *   - failAfter: the cursor fails after that many records; cursorFailed counts the failures delivered
 *   - openFails: the database does not open: true for every open, a number for that many first ones
 *   - abortWrites: a write transaction aborts with none of its records changed
 *   - txIds: an array each write's [note, transaction number] is pushed to
 *   - opened: set to the number of opens asked for so far
 *   - blockFirst: the first open is blocked for blockMs (20 ms by default) or until blockGate resolves;
 *     closed counts the closes of that late connection
 *   - conns: an array each opened connection is pushed to; conn.drop() closes it as the browser does
 *     (onclose), conn.lose() only makes its transactions throw
 *   - openGate: a promise each open waits for before it answers
 */
const DB_NAME = 'foxtended-settings-backup';
function fakeIndexedDB(data, log, opts = {}) {
  const later = (fn) => setTimeout(fn, 1);
  if (!data.stores) data.stores = new Set();
  const notFound = (name) => Object.assign(new Error(`No objectStore named ${name}`), { name: 'NotFoundError' });
  let txCount = 0;
  // As in a real one, transactions run in the order they were made: a write
  // lands once every one before it is done, a read starts once the writes
  // before it have landed. Reads run side by side. A read is done when its
  // cursor ends, fails, or gives a record without continue() being called.
  const order = [];
  let seq = 0;
  let waiters = [];
  const earlierDone = (entry) => order.every((e) => e.id >= entry.id || e.done || (!entry.write && !e.write));
  const enqueue = (write) => { const entry = { id: ++seq, write, done: false }; order.push(entry); return entry; };
  const whenReady = (entry, fn) => { if (earlierDone(entry)) fn(); else waiters.push({ entry, fn }); };
  const finish = (entry) => {
    entry.done = true;
    const waiting = waiters;
    waiters = [];
    for (const w of waiting) {
      if (earlierDone(w.entry)) later(w.fn);
      else waiters.push(w);
    }
  };
  const transaction = (name, mode = 'readonly') => {
    if (!data.stores.has(name)) throw notFound(name);
    const writable = () => {
      if (mode !== 'readwrite') throw Object.assign(new Error('The transaction is read-only.'), { name: 'ReadOnlyError' });
    };
    const tx = { oncomplete: null, onerror: null, onabort: null };
    const txId = ++txCount;
    // A transaction has its place in the order from its creation; one given no
    // request in the task that made it ends by itself.
    const entry = enqueue(mode === 'readwrite');
    let used = false;
    later(() => { if (!used) finish(entry); });
    // As the real one: a transaction's writes land together, once, or not at all.
    const staged = [];
    const stage = (apply, note) => {
      staged.push({ apply, note });
      used = true;
      if (staged.length > 1) return;
      later(() => whenReady(entry, () => {
        const aborted = !!opts.abortWrites;
        // Logged once done: a test that waits for the log finds the data there.
        for (const write of staged) {
          if (!aborted) write.apply();
          if (write.note) log.push(aborted ? 'aborted ' + write.note : write.note);
          if (write.note && opts.txIds) opts.txIds.push([write.note, txId]);
        }
        const finished = aborted ? tx.onabort : tx.oncomplete;
        if (finished) finished();
        finish(entry);
      }));
    };
    tx.objectStore = (storeName) => {
      if (storeName !== name) throw notFound(storeName);
      return {
        put(value, key) { writable(); stage(() => data.set(key, value), 'put ' + key); },
        delete(key) { writable(); stage(() => data.delete(key)); },
        openCursor() {
          used = true;
          let keys = [];
          let i = 0;
          const req = { result: null, onsuccess: null, onerror: null };
          let continued = false;
          let ended = false;
          // The transaction ends with its cursor: complete, or aborted by a failure.
          const end = (failed) => {
            ended = true;
            finish(entry);
            later(() => {
              const aborted = failed || opts.abortReads;
              const done = aborted ? tx.onabort : tx.oncomplete;
              // Counted only once a handler of it ran: the reader really heard it.
              if (done) {
                done();
                if (aborted) opts.readsAborted = (opts.readsAborted || 0) + 1;
              }
            });
          };
          const step = () => {
            // As the real one: once its transaction is done, the cursor cannot go on.
            if (ended) throw Object.assign(new Error('The transaction has finished.'), { name: 'TransactionInactiveError' });
            continued = true;
            later(() => {
              continued = false;
              if (opts.failAfter !== undefined && i >= opts.failAfter) {
                req.error = new Error('read failed');
                if (req.onerror) req.onerror();
                opts.cursorFailed = (opts.cursorFailed || 0) + 1;
                end(true);
                return;
              }
              const key = keys[i++];
              req.result = key === undefined ? null : { key, value: data.get(key), continue: step };
              if (req.onsuccess) req.onsuccess();
              if (key === undefined || !continued) end();
            });
          };
          const begin = () => {
            keys = Array.from(data.keys()).sort();
            if (opts.gate) opts.gate.then(step);
            else step();
          };
          whenReady(entry, begin);
          return req;
        }
      };
    };
    return tx;
  };
  const db = { transaction, createObjectStore(name) { data.stores.add(name); } };
  let opens = 0;
  return {
    open(name, version = 1) {
      const req = { result: undefined, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
      const fails = name !== DB_NAME || opts.openFails === true || (typeof opts.openFails === 'number' && opens < opts.openFails);
      // Another name fails before anything else: a blocked first open too.
      const blocked = !!opts.blockFirst && opens === 0 && name === DB_NAME;
      opens++;
      opts.opened = opens;
      const answer = () => later(() => {
        if (blocked) {
          if (req.onblocked) req.onblocked();
          const through = () => {
            req.result = Object.assign({}, db, { close() { opts.closed = (opts.closed || 0) + 1; } });
            if (req.onsuccess) req.onsuccess();
          };
          // opts.blockGate: gets through once that promise resolves (the test decides when).
          if (opts.blockGate) opts.blockGate.then(through);
          else setTimeout(through, opts.blockMs || 20);
          return;
        }
        if (fails) {
          req.error = new Error(name !== DB_NAME ? 'not the database these records belong to: ' + name : 'open failed');
          if (req.onerror) req.onerror();
          return;
        }
        const conn = Object.assign({}, db, { closed: false, onclose: null, onversionchange: null });
        conn.transaction = (storeName, mode) => {
          if (conn.closed) throw Object.assign(new Error('The database connection is closing.'), { name: 'InvalidStateError' });
          return transaction(storeName, mode);
        };
        conn.close = () => { conn.closed = true; };
        conn.lose = () => { conn.closed = true; };
        conn.drop = () => { conn.closed = true; if (conn.onclose) conn.onclose(); };
        if (opts.conns) opts.conns.push(conn);
        req.result = conn;
        if (version > (data.version || 0)) {
          data.version = version;
          if (req.onupgradeneeded) req.onupgradeneeded();
        }
        if (req.onsuccess) req.onsuccess();
      });
      if (opts.openGate) opts.openGate.then(answer);
      else answer();
      return req;
    }
  };
}

/** A copy that an earlier run of the app left: the database with its store, and these records. */
function savedCopy(entries) {
  const data = new Map(entries);
  data.version = 1;
  data.stores = new Set(['kv']);
  return data;
}

// config.js's profile name for an identity record of { accountId: 'abc' }: its hashString of "accountId=abc".
function hashString(str) {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x01000193) ^ (h2 >>> 15);
  }
  return ('0000000' + (h1 >>> 0).toString(16)).slice(-8) + ('0000000' + (h2 >>> 0).toString(16)).slice(-8);
}

module.exports = { fakeIndexedDB, savedCopy, hashString };
