/**
 * src/hooks/fetch.ts in the bundle: FetchRegistry, which takes the place of
 * window.fetch so that listeners see each request and response and may cancel
 * it, as the Tracking Block (adblock.js) and, on webOS 25, the cast block do.
 *
 *   node bench/fetch-hook-test.cjs <bundle> [legacy|modern]
 *
 * The registry is no global: the test picks it up as it registers the Tracking
 * Block's listener through EventTarget.prototype.addEventListener (Chrome 64
 * and newer), and adds listeners of its own.
 *
 * Two TVs: one with a fetch of its own, faked with Node's Request and Response;
 * and, legacy only, webOS 3 with the bundle's polyfill (whatwg-fetch). There
 * the registry is out of reach, so it is checked through the Tracking Block
 * alone.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, wait, setting } = require('./harness.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();
const code = readBundle();
const ORIGIN = 'https://www.youtube.com';

const { t, run } = createReporter();
const b64 = (s) => Buffer.from(s).toString('base64');

/** A FileReader for the Blob of Node's Response: jsdom's reads only its own. */
function nodeBlobFileReader(win) {
  return class FileReader {
    constructor() { this.result = null; this.listeners = []; }
    addEventListener(type, fn) { if (type === 'load') this.listeners.push(fn); }
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = `data:${blob.type || 'application/octet-stream'};base64,` + Buffer.from(buf).toString('base64');
        for (const fn of this.listeners) fn.call(this, new win.Event('load'));
      });
    }
  };
}

/**
 * The bundle on the home screen with Ad Blocking and the Tracking Block on.
 * `polyfill`: webOS 3 as it is (no fetch, EventTarget not constructible);
 * otherwise a TV with its own fetch, whose calls land in `fetched`.
 * `answers`: { path: [content type or null, bytes] }, with an XMLHttpRequest
 * that has a responseType; `decoder: false` leaves TextDecoder out.
 */
function boot({ polyfill, answers = null, decoder = true }) {
  const debug = [];
  const info = [];
  // jsdom's Reflect and EventTarget, before the environment takes them away.
  let reflect;
  let eventTarget;
  const page = bootPage({
    code,
    url: ORIGIN + '/tv',
    launchParams: '{}',
    config: {
      enableAdBlock: true, enableTrackingBlock: true, enableSponsorBlock: false,
      enableReturnYouTubeDislike: false, enableDeArrow: false, thumbnailQuality: 'off',
      enableAutoLogin: false, checkForUpdates: false, showWhatsNew: false
    },
    errorStacks: true,
    console: {
      debug: (...a) => debug.push(a),
      info: (...a) => info.push(a.map(String).join(' '))
    },
    setup: (w) => { reflect = w.Reflect; eventTarget = w.EventTarget; },
    catchThrow: true,
    evaluate: false
  });
  const { win, errors } = page;

  // Every XMLHttpRequest, the polyfill's fetch and other modules' alike: it
  // answers `{"path":...}` for any URL.
  const xhrs = [];
  win.XMLHttpRequest = class {
    open(method, url) { this.method = method; this.url = String(url); }
    setRequestHeader() { }
    getResponseHeader() { return null; }
    getAllResponseHeaders() { return 'content-type: application/json\r\n'; }
    addEventListener() { }
    abort() { }
    send(body) {
      this.body = body;
      xhrs.push(this);
      setTimeout(() => {
        this.status = 200;
        this.statusText = 'OK';
        this.readyState = 4;
        this.responseText = JSON.stringify({ path: this.url.replace(ORIGIN, '').split('?')[0] });
        if (this.onload) this.onload();
      }, 1);
    }
  };

  const readers = { made: 0 };
  if (answers) {
    // As Chromium 38 answers: a Blob has the type of the header without its
    // blanks and what follows it, text/xml for want of one, and none when it is
    // empty.
    const Plain = win.XMLHttpRequest;
    win.XMLHttpRequest = class extends Plain {
      constructor() { super(); this.responseType = ''; this.response = null; }
      answer() { return answers[this.url.replace(ORIGIN, '')] || ['text/plain', []]; }
      getResponseHeader(name) { return /^content-type$/i.test(name) ? this.answer()[0] : null; }
      getAllResponseHeaders() { const [type] = this.answer(); return type ? `content-type: ${type}\r\n` : ''; }
      send(body) {
        const [type, bytes] = this.answer();
        const buffer = new win.ArrayBuffer(bytes.length);
        new win.Uint8Array(buffer).set(bytes);
        this.response = this.responseType === 'arraybuffer' ? buffer
          : new win.Blob([buffer], { type: bytes.length ? (type || 'text/xml').split(/[;,]/)[0].replace(/[\t\n\v\f\r ]/g, '') : '' });
        super.send(body);
      }
    };
    win.TextDecoder = decoder ? TextDecoder : undefined;
    const Reader = win.FileReader;
    win.FileReader = class extends Reader { constructor() { super(); readers.made++; } };
  }

  const fetched = [];
  let registry = null;
  if (polyfill) {
    const Native = win.EventTarget;
    win.EventTarget = function EventTarget() { throw new win.TypeError('Illegal constructor'); };
    win.EventTarget.prototype = Native.prototype;
  } else {
    // A fetch of the TV's own. In a legacy run that is webOS 5 and 6, which
    // also have Reflect: without it Babel's `class extends EventTarget` fails.
    if (!modern) {
      win.Reflect = reflect;
      // ...and a constructible EventTarget, taken away by the environment.
      win.EventTarget = eventTarget;
    }
    win.Request = Request;
    win.Response = Response;
    win.Headers = Headers;
    win.FileReader = nodeBlobFileReader(win);
    win.fetch = function fetch(resource, init) {
      const url = resource instanceof Request ? resource.url : String(resource);
      const call = { url, resource, init, self: this };
      fetched.push(call);
      const p = url.replace(ORIGIN, '').split('?')[0];
      if (p === '/empty') return Promise.resolve(new Response(null, { status: 204 }));
      if (p === '/error') return Promise.resolve(new Response('{}', { status: 500 }));
      return Promise.resolve(new Response(JSON.stringify({ path: p }),
        { status: 200, headers: { 'content-type': 'application/json' } }));
    };
    // The registry, as the Tracking Block registers its request listener.
    const add = win.EventTarget.prototype.addEventListener;
    win.EventTarget.prototype.addEventListener = function (type) {
      if (type === 'request' && !(this instanceof win.Node) && this !== win) registry = this;
      return add.apply(this, arguments);
    };
  }
  // Blobs made as the bundle is read: from Chrome 67 on each one stops the page
  // until the browser process answers.
  const blobs = { made: 0 };
  const Blob = win.Blob;
  win.Blob = function (parts, options) { blobs.made++; return new Blob(parts || [], options || {}); };
  win.Blob.prototype = Blob.prototype;
  page.evaluate();
  return { win, errors, debug, info, xhrs, readers, fetched, blobs, blobsAtStart: blobs.made, registry: () => registry, threw: page.threw };
}

// What a call to window.fetch came to: { res, body } or { error }.
async function call(win, resource, init) {
  try {
    const res = await win.fetch(resource, init);
    let body = null;
    try { body = await res.text(); } catch (e) { body = 'unreadable: ' + e.message; }
    return { res, body };
  } catch (error) {
    return { error };
  }
}
const isFailedToFetch = (win, r) => !!r.error && r.error instanceof win.TypeError && r.error.message === 'Failed to fetch';
const describe = (r) => r.error ? 'rejected: ' + r.error : `resolved ${r.res && r.res.status}: ${r.body}`;

const toggleTrackingBlock = (win) => setting(win, 'enableTrackingBlock').click().checked;

// The number the registry gave its last logged request ("Request 3:").
function lastRequestNo(debug) {
  for (let i = debug.length - 1; i >= 0; i--) {
    const m = /^Request (\d+):$/.exec(String(debug[i][0]));
    if (m) return +m[1];
  }
  return -1;
}
const debugLine = (debug, prefix) => debug.find((a) => String(a[0]).indexOf(prefix) === 0);

async function nativeFetchTv() {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}, own fetch: ${s}`;
  const env = boot({ polyfill: false });
  const { win, fetched } = env;
  await wait(300);
  t(n('the bundle loads'), !env.threw, env.threw && String(env.threw.stack || env.threw));
  t(n('the polyfill is not read: no Blob made at the start'), env.blobsAtStart === 0, env.blobsAtStart);
  const counted = env.blobs.made;
  new win.Blob(['x']);
  t(n('...(one made now is counted)'), env.blobs.made === counted + 1, env.blobs.made);
  const reg = env.registry();
  t(n('window.fetch is the registry\'s, not the TV\'s'), win.fetch.name !== 'fetch');
  t(n('the Tracking Block registers a request listener'), !!reg);
  if (!reg) return;

  // ---- The Tracking Block's request listener ----
  let before = fetched.length;
  let r = await call(win, '/youtubei/v1/log_event?alt=json', { method: 'POST', body: '{}' });
  t(n('a telemetry request is cancelled: TypeError "Failed to fetch"'), isFailedToFetch(win, r), describe(r));
  t(n('...and never reaches the TV\'s fetch'), fetched.length === before, fetched.slice(before).map((c) => c.url).join(' '));
  t(n('...and the cancel is logged'), env.info.some((l) => /Fetch request \d+ was cancelled by listener/.test(l)));
  before = fetched.length;
  r = await call(win, new Request(ORIGIN + '/api/stats/qoe?docid=x', { method: 'POST', body: 'q' }));
  t(n('a telemetry Request object is cancelled too'), isFailedToFetch(win, r) && fetched.length === before, describe(r));
  before = fetched.length;
  r = await call(win, '/youtubei/v1/browse?key=1', { method: 'POST' });
  t(n('any other request reaches the TV\'s fetch, called on the window'),
    fetched.length === before + 1 && fetched[before].url === '/youtubei/v1/browse?key=1' && fetched[before].self === win,
    fetched.slice(before).map((c) => c.url).join(' '));
  t(n('...and the caller reads its answer'), !r.error && r.res.status === 200 && r.body === '{"path":"/youtubei/v1/browse"}', describe(r));
  r = await call(win, '/signin?next=%2Fptracking');
  t(n('a telemetry path in the query only: let through'), !r.error, describe(r));

  // ---- What a request listener is given ----
  const seen = [];
  const onRequest = (evt) => seen.push(evt.detail);
  reg.addEventListener('request', onRequest);
  const init = { method: 'POST', body: 'b' };
  await call(win, '/youtubei/v1/next?v=1', init);
  let d = seen[seen.length - 1] || {};
  t(n('request listener, a string: the URL resolved against the page'),
    d.url instanceof win.URL && d.url.href === ORIGIN + '/youtubei/v1/next?v=1', d.url && d.url.href);
  t(n('...the resource and init as the caller passed them'), d.resource === '/youtubei/v1/next?v=1' && d.init === init);
  const req = new Request('https://example.com/a/b?c=d', { method: 'PUT', body: 'x' });
  await call(win, req);
  d = seen[seen.length - 1] || {};
  t(n('request listener, a Request: its URL, the Request itself, no init'),
    d.url && d.url.href === 'https://example.com/a/b?c=d' && d.resource === req && d.init === undefined,
    d.url && d.url.href);
  const asUrl = new win.URL('/x?y=1', ORIGIN);
  await call(win, asUrl);
  d = seen[seen.length - 1] || {};
  t(n('request listener, a URL object: read by its toString'), d.url && d.url.href === ORIGIN + '/x?y=1' && d.resource === asUrl);

  // A listener of its own cancelling a request.
  const cancelNext = (evt) => { if (evt.detail.url.pathname === '/youtubei/v1/next') evt.preventDefault(); };
  reg.addEventListener('request', cancelNext);
  before = fetched.length;
  r = await call(win, '/youtubei/v1/next?v=2');
  t(n('a request listener\'s preventDefault cancels it: TypeError "Failed to fetch"'), isFailedToFetch(win, r), describe(r));
  t(n('...and the TV\'s fetch is not called'), fetched.length === before);
  reg.removeEventListener('request', cancelNext);
  r = await call(win, '/youtubei/v1/next?v=3');
  t(n('that listener removed: the request goes through'), !r.error && r.res.status === 200, describe(r));

  // ---- Response listeners ----
  const responses = [];
  const onResponse = (evt) => responses.push(evt.detail);
  reg.addEventListener('response', onResponse);
  r = await call(win, '/youtubei/v1/player');
  t(n('a response listener sees the response the TV\'s fetch returned'),
    responses.length === 1 && responses[0] instanceof Response && responses[0].status === 200 && responses[0] === r.res,
    `${responses.length} seen`);
  t(n('...and the caller still reads its body'), r.body === '{"path":"/youtubei/v1/player"}', describe(r));
  const cancel500 = (evt) => { if (evt.detail.status >= 500) evt.preventDefault(); };
  reg.addEventListener('response', cancel500);
  before = fetched.length;
  r = await call(win, '/error');
  t(n('a response listener\'s preventDefault cancels it: TypeError "Failed to fetch"'), isFailedToFetch(win, r), describe(r));
  t(n('...after the request was made'), fetched.length === before + 1);
  t(n('...and the cancel is logged'), env.info.some((l) => /Fetch response \d+ was cancelled by listener/.test(l)));
  r = await call(win, '/youtubei/v1/player');
  t(n('a response it lets be: the caller gets it'), !r.error && r.res.status === 200, describe(r));
  reg.removeEventListener('response', cancel500);
  r = await call(win, '/error');
  t(n('that listener removed: the 500 reaches the caller'), !r.error && r.res.status === 500, describe(r));

  // ---- Removed listeners are no longer called ----
  reg.removeEventListener('request', onRequest);
  reg.removeEventListener('response', onResponse);
  const seenBefore = seen.length, responsesBefore = responses.length;
  await call(win, '/youtubei/v1/guide');
  t(n('removed request and response listeners are not called'), seen.length === seenBefore && responses.length === responsesBefore);

  // ---- No listeners: straight to the TV's fetch ----
  t(n('the Tracking Block switched off in the panel'), toggleTrackingBlock(win) === false);
  before = fetched.length;
  r = await call(win, '/youtubei/v1/log_event?alt=json', { method: 'POST' });
  t(n('...telemetry then reaches the TV\'s fetch'), !r.error && fetched.length === before + 1, describe(r));
  // The debug log shows the number of requests the registry handled itself.
  win.__foxtended_debug__ = true;
  await call(win, '/probe1');
  win.__foxtended_debug__ = false;
  const no1 = lastRequestNo(env.debug);
  before = fetched.length;
  const opts = { method: 'POST', body: 'p' };
  for (let i = 0; i < 3; i++) await call(win, '/youtubei/v1/browse', opts);
  t(n('no listeners: each request reaches the TV\'s fetch as passed'),
    fetched.length === before + 3 && fetched.slice(before).every((c) => c.resource === '/youtubei/v1/browse' && c.init === opts));
  win.__foxtended_debug__ = true;
  await call(win, '/probe2');
  win.__foxtended_debug__ = false;
  const no2 = lastRequestNo(env.debug);
  t(n('...without passing through the registry (its count does not move)'), no1 >= 0 && no2 === no1 + 1,
    `request numbers ${no1} then ${no2}`);
  // A response listener alone takes the registry's path again.
  const late = [];
  const onLate = (evt) => late.push(evt.detail);
  reg.addEventListener('response', onLate);
  await call(win, '/youtubei/v1/browse');
  t(n('a response listener alone is still called'), late.length === 1);
  reg.removeEventListener('response', onLate);
  // Added in both capture modes, removed in one: the other is still called.
  const kept = [];
  const onKept = (evt) => kept.push(evt.detail);
  reg.addEventListener('request', onKept);
  reg.addEventListener('request', onKept, { capture: true });
  reg.removeEventListener('request', onKept);
  await call(win, '/youtubei/v1/browse');
  t(n('a request listener left in its capture registration is still called'), kept.length === 1, kept.length);
  reg.removeEventListener('request', onKept, true);
  win.__foxtended_debug__ = true;
  await call(win, '/probe3');
  win.__foxtended_debug__ = false;
  const kept3 = lastRequestNo(env.debug);
  before = fetched.length;
  r = await call(win, '/youtubei/v1/browse');
  t(n('...the request then still reaches the TV\'s fetch'), !r.error && fetched.length === before + 1,
    r.error || fetched.length - before);
  t(n('...and not once that one is removed too'), kept.length === 1, kept.length);
  win.__foxtended_debug__ = true;
  await call(win, '/probe4');
  win.__foxtended_debug__ = false;
  const kept4 = lastRequestNo(env.debug);
  t(n('...and with no listener left, requests go straight through again (the count does not move)'),
    kept3 >= 0 && kept4 === kept3 + 1, `request numbers ${kept3} then ${kept4}`);
  // Options inherited from a prototype count too: a `once` given so runs once.
  const inherited = [];
  const onInherited = (evt) => inherited.push(evt.detail);
  reg.addEventListener('request', onInherited, Object.create({ once: true }));
  await call(win, '/youtubei/v1/browse');
  await call(win, '/youtubei/v1/browse');
  t(n('a request listener added with an inherited once runs once'), inherited.length === 1, inherited.length);
  reg.removeEventListener('request', onInherited);
  // A listener can be an object with a handleEvent.
  const handled = [];
  const handler = { handleEvent(evt) { handled.push([this === handler, evt.detail.resource]); } };
  reg.addEventListener('request', handler);
  await call(win, '/youtubei/v1/browse');
  reg.removeEventListener('request', handler);
  await call(win, '/youtubei/v1/guide');
  t(n('a request listener object: its handleEvent is called until it is removed'), JSON.stringify(handled) === '[[true,"/youtubei/v1/browse"]]', JSON.stringify(handled));

  // ---- window.__foxtended_debug__: the bodies in the log ----
  win.__foxtended_debug__ = true;
  env.debug.length = 0;
  let readByFetch = null;
  const posted = new Request(ORIGIN + '/youtubei/v1/log', { method: 'POST', body: 'hello', headers: { 'content-type': 'text/plain' } });
  before = fetched.length;
  r = await call(win, posted);
  const reached = fetched[before];
  if (reached && reached.resource instanceof Request) {
    try { readByFetch = await reached.resource.text(); } catch (e) { readByFetch = 'unreadable: ' + e.message; }
  }
  const no = lastRequestNo(env.debug);
  const reqLine = debugLine(env.debug, `Request ${no}:`);
  t(n('debug: the request is logged'), !!reqLine && reqLine[1] === posted);
  const reqBody = debugLine(env.debug, `Request Body ${no}:`);
  t(n('debug: the request body is logged, as a data: URL'),
    !!reqBody && reqBody[1] === 'data:text/plain;base64,' + b64('hello'), reqBody && reqBody[1]);
  t(n('...and the body still reaches the TV\'s fetch'), readByFetch === 'hello', String(readByFetch));
  const resLine = debugLine(env.debug, `Response ${no}:`);
  t(n('debug: the response is logged'), !!resLine && resLine[1] === r.res);
  const resBody = debugLine(env.debug, `Response Body ${no}:`);
  t(n('debug: the response body is logged, as a data: URL'),
    !!resBody && resBody[1] === 'data:application/json;base64,' + b64('{"path":"/youtubei/v1/log"}'), resBody && resBody[1]);
  t(n('...and the caller still reads it'), r.body === '{"path":"/youtubei/v1/log"}', describe(r));

  env.debug.length = 0;
  const strInit = { method: 'POST', body: 's' };
  r = await call(win, '/empty', strInit);
  const no3 = lastRequestNo(env.debug);
  const optsLine = debugLine(env.debug, `Options  ${no3}:`);
  t(n('debug, a string and init: both logged'), !!debugLine(env.debug, `Request ${no3}:`) && !!optsLine && optsLine[1] === strInit);
  t(n('debug, an empty body: no body line'), !r.error && r.res.status === 204 &&
    !debugLine(env.debug, 'Request Body') && !debugLine(env.debug, 'Response Body'),
  env.debug.map((a) => a[0]).join(' | '));
  // A body that cannot be read for the dump: the request goes out all the same.
  const unreadable = new Request(ORIGIN + '/youtubei/v1/unreadable', { method: 'POST', body: 'x' });
  unreadable.clone = () => { throw new Error('no clone'); };
  before = fetched.length;
  r = await call(win, unreadable);
  t(n('debug: a body that cannot be dumped does not stop the request'), !r.error && fetched.length === before + 1 &&
    fetched[before].resource === unreadable, describe(r));
  // Dumping a body is diagnostic only: FileReader failures cannot block fetch.
  const GoodReader = win.FileReader;
  for (const failure of ['error', 'abort', 'throw']) {
    win.FileReader = class extends win.EventTarget {
      readAsDataURL() {
        if (failure === 'throw') throw new Error('unreadable blob');
        // In a microtask, with no timer a busy runner could hold back.
        Promise.resolve().then(() => this.dispatchEvent(new win.Event(failure)));
      }
    };
    const brokenDump = new Request(ORIGIN + '/reader-failure', { method: 'POST', body: 'keep this body' });
    before = fetched.length;
    env.debug.length = 0;
    const result = await Promise.race([
      call(win, brokenDump),
      // Only for a request that never ends: everything above settles in microtasks.
      wait(5000).then(() => ({ error: new Error('debug dump stalled fetch') }))
    ]);
    t(n(`debug, FileReader ${failure}: request and response still delivered`),
      !result.error && fetched.length === before + 1 && result.body === '{"path":"/reader-failure"}', describe(result));
    t(n('...and no body line is logged for a read that failed'),
      !debugLine(env.debug, 'Request Body') && !debugLine(env.debug, 'Response Body'), env.debug.map((a) => a[0]).join(' | '));
  }
  win.FileReader = GoodReader;
  win.__foxtended_debug__ = false;

  // ---- The Tracking Block back on ----
  t(n('the Tracking Block switched on again'), toggleTrackingBlock(win) === true);
  before = fetched.length;
  r = await call(win, '/youtubei/v1/log_event?alt=json', { method: 'POST' });
  t(n('...telemetry is cancelled again'), isFailedToFetch(win, r) && fetched.length === before, describe(r));

  t(n('no console.error / jsdomError'), env.errors.length === 0, env.errors.slice(0, 3).join(' || '));
  win.close();
}

async function webos3() {
  const n = (s) => `legacy, webOS 3 (polyfill): ${s}`;
  const env = boot({ polyfill: true });
  const { win, xhrs } = env;
  await wait(300);
  t(n('the bundle loads'), !env.threw, env.threw && String(env.threw.stack || env.threw));
  t(n('the polyfill\'s fetch, Request and Response are in'), typeof win.fetch === 'function' &&
    typeof win.Request === 'function' && typeof win.Response === 'function');
  t(n('...read as the bundle is: its one try of a Blob'), env.blobsAtStart === 1, env.blobsAtStart);
  t(n('the Tracking Block\'s fetch hook went in'), !env.info.concat(env.errors).some((l) => /Fetch hook failed/.test(l)));

  const sent = (p) => xhrs.filter((x) => x.url.indexOf(p) !== -1).length;
  let r = await call(win, '/youtubei/v1/log_event?alt=json', { method: 'POST', body: '{}' });
  t(n('a telemetry request is cancelled: TypeError "Failed to fetch"'), isFailedToFetch(win, r), describe(r));
  t(n('...and no XMLHttpRequest is sent for it'), sent('log_event') === 0);
  r = await call(win, new win.Request(ORIGIN + '/ptracking?x=1'));
  t(n('a telemetry Request object is cancelled too'), isFailedToFetch(win, r) && sent('ptracking') === 0, describe(r));
  // The polyfill's Request keeps a relative URL: it is read against the page.
  r = await call(win, new win.Request('/api/stats/qoe?docid=y'));
  t(n('a telemetry Request with a relative URL is cancelled too'), isFailedToFetch(win, r) && sent('qoe') === 0, describe(r));
  r = await call(win, new win.Request('/youtubei/v1/guide', { method: 'POST', body: 'g' }));
  t(n('any other Request with a relative URL is sent'), !r.error && r.res.status === 200 &&
    r.body === '{"path":"/youtubei/v1/guide"}' && sent('/youtubei/v1/guide') === 1, describe(r));
  r = await call(win, '/youtubei/v1/browse', { method: 'POST', body: 'b' });
  const x = xhrs.find((q) => q.url.indexOf('/youtubei/v1/browse') !== -1);
  t(n('any other request is sent, method and body intact'), !!x && x.method === 'POST' && x.body === 'b');
  t(n('...and the caller reads its answer'), !r.error && r.res.status === 200 && r.body === '{"path":"/youtubei/v1/browse"}', describe(r));

  win.__foxtended_debug__ = true;
  env.debug.length = 0;
  r = await call(win, '/youtubei/v1/next');
  t(n('debug: request and response logged'), lastRequestNo(env.debug) >= 0 &&
    env.debug.some((a) => /^Response \d+:$/.test(String(a[0]))), env.debug.map((a) => a[0]).join(' | '));
  t(n('debug: the caller still reads the body'), r.body === '{"path":"/youtubei/v1/next"}', describe(r));
  // The bodies too, with the polyfill's minified Request and Response.
  env.debug.length = 0;
  r = await call(win, new win.Request(ORIGIN + '/youtubei/v1/log', { method: 'POST', body: 'hello' }));
  const no = lastRequestNo(env.debug);
  const reqBody = debugLine(env.debug, `Request Body ${no}:`);
  t(n('debug: the polyfill\'s request body is logged, as a data: URL'),
    !!reqBody && /^data:[^,]*;base64,/.test(reqBody[1]) && reqBody[1].split(',')[1] === b64('hello'), reqBody && reqBody[1]);
  const resBody = debugLine(env.debug, `Response Body ${no}:`);
  t(n('debug: the polyfill\'s response body is logged, as a data: URL'),
    !!resBody && /^data:[^,]*;base64,/.test(resBody[1]) && resBody[1].split(',')[1] === b64('{"path":"/youtubei/v1/log"}'),
    resBody && resBody[1]);
  t(n('...and the caller still reads it'), r.body === '{"path":"/youtubei/v1/log"}', describe(r));
  win.__foxtended_debug__ = false;

  t(n('the Tracking Block switched off in the panel'), toggleTrackingBlock(win) === false);
  r = await call(win, '/youtubei/v1/log_event?alt=json', { method: 'POST' });
  t(n('...telemetry is then sent'), !r.error && sent('log_event') === 1, describe(r));
  t(n('the Tracking Block switched on again'), toggleTrackingBlock(win) === true);
  r = await call(win, '/youtubei/v1/log_event?alt=json', { method: 'POST' });
  t(n('...telemetry is cancelled again'), isFailedToFetch(win, r) && sent('log_event') === 1, describe(r));

  t(n('no console.error / jsdomError'), env.errors.length === 0, env.errors.slice(0, 3).join(' || '));
  win.close();
}

// How the polyfill takes and reads an answer. Every value is what the same call
// gives in Chromium 38 with the answers taken as Blobs.
async function webos3Answers() {
  const utf8 = (text) => [...Buffer.from(text)];
  const answers = {
    '/json': ['application/json; charset=UTF-8', utf8('{"a":"caf\u00e9 \ud83d\ude00"}')],
    '/bom': ['application/json', [0xef, 0xbb, 0xbf, 0x7b, 0x7d]],
    '/utf16le': ['application/json', [0xff, 0xfe, 0x7b, 0, 0x7d, 0]],
    '/utf16be': ['application/json', [0xfe, 0xff, 0, 0x7b, 0, 0x7d]],
    '/latin1': ['text/html; charset=ISO-8859-1', [0x61, 0xe9, 0x62]],
    '/untyped': [null, utf8('caf\u00e9')],
    '/two': ['text/html, text/plain', utf8('x')],
    // A charset the type runs into gets through, as in no other answer.
    '/nosemi': ['text/html charset=iso-8859-1', [0x61, 0xe9, 0x62]],
    // jsdom gives a Blob with this letter in its type none; Chromium 38 keeps it.
    '/nbsp': ['text/html\u00a0', utf8('x')],
    '/empty': [null, []],
    // Read as {} there; jsdom knows no UTF-32.
    '/utf32be': ['application/json', [0, 0, 0xfe, 0xff, 0, 0, 0, 0x7b, 0, 0, 0, 0x7d]]
  };
  for (const decoder of [true, false]) {
    const n = (s) => `legacy, webOS 3 ${decoder ? '' : 'without a TextDecoder '}(polyfill): ${s}`;
    const env = boot({ polyfill: true, answers, decoder });
    const { win, xhrs, readers } = env;
    const ask = (path) => win.fetch(ORIGIN + path);
    await wait(300);
    const before = readers.made;
    const json = await (await ask('/json')).json();
    const asked = xhrs.find((x) => x.url.endsWith('/json'));
    t(n('an answer is taken as ' + (decoder ? 'a buffer' : 'a Blob')), asked.responseType === (decoder ? 'arraybuffer' : 'blob'), asked.responseType);
    t(n('...its JSON is right'), json.a === 'caf\u00e9 \ud83d\ude00', JSON.stringify(json));
    t(n('...read ' + (decoder ? 'without a FileReader' : 'with a FileReader')), readers.made - before === (decoder ? 0 : 1), readers.made - before);

    const got = {};
    for (const path in answers) {
      const res = await ask(path);
      const copy = res.clone();
      const blob = await copy.clone().blob();
      const length = (await copy.arrayBuffer()).byteLength;
      got[path] = [await res.text(), res.headers.get('content-type'), blob.type, blob.size, length].join('|');
    }
    const want = {
      '/json': '{"a":"caf\u00e9 \ud83d\ude00"}|application/json; charset=UTF-8|application/json|18|18',
      '/bom': '{}|application/json|application/json|5|5',
      '/utf16le': '{}|application/json|application/json|6|6',
      '/utf16be': '{}|application/json|application/json|6|6',
      '/latin1': 'a\ufffdb|text/html; charset=ISO-8859-1|text/html|3|3',
      '/untyped': 'caf\u00e9|text/xml|text/xml|5|5',
      '/two': 'x|text/html, text/plain|text/html|1|1',
      '/nosemi': 'a\u00e9b|text/html charset=iso-8859-1|text/htmlcharset=iso-8859-1|3|3',
      '/nbsp': 'x|text/html||1|1',
      '/empty': '|||0|0'
    };
    for (const path in want) t(n(`${path}: text, content type, type and size`), got[path] === want[path], got[path]);

    // What may begin with a byte order mark other than UTF-8's, or has a charset
    // in its type, is read with a FileReader.
    for (const path of ['/utf16le', '/utf16be', '/utf32be', '/nosemi']) {
      const count = readers.made;
      await (await ask(path)).text();
      t(n(`${path}: read with a FileReader`), readers.made - count === 1, readers.made - count);
    }

    // Its type is in no header.
    await win.fetch('blob:' + ORIGIN + '/1');
    const local = xhrs[xhrs.length - 1];
    t(n('a blob: address is asked for a Blob'), local.url === 'blob:' + ORIGIN + '/1' && local.responseType === 'blob', `${local.url} ${local.responseType}`);

    const once = await ask('/json');
    await once.text();
    const again = await once.text().then(() => 'read', (e) => `${e.name}: ${e.message}`);
    t(n('an answer is read once'), again === 'TypeError: Already read' && once.bodyUsed === true, again);
    // One made by hand of a buffer: its bytes one by one, and no type.
    const bytes = new win.Uint8Array([0x61, 0xc3, 0xa9]);
    const own = new win.Response(bytes.buffer);
    const ownType = (await own.clone().blob()).type;
    const ownText = await own.text();
    t(n('a Response made of a buffer stays as it was'), ownText === 'a\u00c3\u00a9' && ownType === '', `${ownText}|${ownType}`);
    t(n('no console.error / jsdomError'), env.errors.length === 0, env.errors.slice(0, 3).join(' || '));
    win.close();
  }
}

run(async () => {
  await nativeFetchTv();
  if (!modern) {
    await webos3();
    await webos3Answers();
  }
});
