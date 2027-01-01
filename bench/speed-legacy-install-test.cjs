/**
 * Playback speed as it installs on a TV without WebCodecs (webOS 4 to 6 and
 * 22): the bundle in an engine like Chromium 53's (no AudioDecoder,
 * Object.hasOwn or flatMap, and an EventTarget that cannot be constructed),
 * with the Web Audio and MSE objects faked.
 *
 * Usage: node bench/speed-legacy-install-test.cjs <bundle>
 *
 * The page has a webOS 4 user agent and neither the Chrome 38 nor the Chrome 87
 * environment: the engine is made in boot().
 */
const { parseSync } = require('@babel/core');
const { createReporter, readBundle, bootPage, stepTime, wait, UA } = require('./harness.cjs');
const { webmInit } = require('./speed-fixtures.cjs');

const { t, run } = createReporter();
stepTime();

function boot({ webCodecs = false, webos3 = false } = {}) {
  const appends = [];
  const asked = { AudioContext: 0 }; // how often the page was asked for it: the feature's first look
  const { win, errors } = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_WATCH',
    url: 'https://www.youtube.com/tv#/watch?v=abcdefghijk',
    // webOS 4: the buffer limit (hooks/buffer-limit.js) wraps addSourceBuffer
    // as well, around the speed code's own wrapper.
    userAgent: webos3 ? UA.webos3 : UA.webos4,
    environment: false,
    consoleErrors: false,
    fetch: 'pending',
    // A frame is a 0 ms timer of node's, called without a time.
    raf: (cb) => setTimeout(cb, 0),
    config: {
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      thumbnailQuality: 'off', enableAutoLogin: false, checkForUpdates: false, showWhatsNew: false
    },
    setup(win) {
      // An engine like Chromium 53's.
      delete win.Object.hasOwn;
      delete win.Array.prototype.flatMap;
      delete win.AudioDecoder;
      // A newer TV, for comparison: WebCodecs there.
      if (webCodecs) {
        win.AudioDecoder = class { static isConfigSupported() { return Promise.resolve({ supported: true }); } configure() { } close() { } };
        win.EncodedAudioChunk = class { };
      }
      const Native = win.EventTarget;
      win.EventTarget = function EventTarget() { throw new win.TypeError('Illegal constructor'); };
      win.EventTarget.prototype = Native.prototype;

      // Web Audio and MSE, faked.
      win.AudioContext = class {
        constructor() { this.currentTime = 0; this.destination = {}; this.state = 'running'; }
        createGain() { return { gain: { value: 1 }, connect() { } }; }
        close() { this.state = 'closed'; }
      };
      const { AudioContext } = win;
      Object.defineProperty(win, 'AudioContext', { configurable: true, get() { asked.AudioContext++; return AudioContext; } });
      win.OfflineAudioContext = class { decodeAudioData() { } };
      // As in Chromium 38: no copying and clearing of typed arrays.
      if (webos3) ['slice', 'fill'].forEach((k) => { delete Object.getPrototypeOf(win.Float32Array.prototype)[k]; });
      const realSb = () => ({ updating: false, appendBuffer(data) { appends.push(Array.from(new Uint8Array(data))); }, remove() { }, abort() { }, buffered: { length: 0 } });
      win.MediaSource = class {
        constructor() { this.readyState = 'open'; }
        addSourceBuffer() { return realSb(); }
        addEventListener() { }
        get sourceBuffers() { return { length: 0, item: () => undefined }; }
      };
      win.MediaSource.isTypeSupported = () => true;
      win.URL.createObjectURL = () => 'blob:fake';
      win.URL.revokeObjectURL = () => { };
    }
  });
  return { win, errors, appends, asked };
}

// The size of the function in the bundle that says no on webOS 3 (foxtendedSpeed = null), 0 if none does.
function sizeOfTheNo() {
  let size = 0;
  const walk = (node, around) => {
    if (Array.isArray(node)) for (const n of node) walk(n, around);
    if (!node || typeof node.type !== 'string') return;
    if (/Function/.test(node.type)) around = node;
    if (node.type === 'AssignmentExpression' && node.right.type === 'NullLiteral' &&
      node.left.type === 'MemberExpression' && node.left.property.name === 'foxtendedSpeed') size = around.end - around.start;
    for (const key in node) if (typeof node[key] === 'object' && key !== 'loc') walk(node[key], around);
  };
  walk(parseSync(readBundle(), { configFile: false, babelrc: false, sourceType: 'script', compact: true }).program, null);
  return size;
}

run(async () => {
  const { win } = boot();
  await wait(100);
  t('the speed control installs without WebCodecs', !!win.foxtendedSpeed && win.foxtendedSpeed.isSupported(), String(!!win.foxtendedSpeed));
  t('the webOS 4 buffer limit is on as well', typeof win.__foxtendedBufferStats === 'function');

  // YouTube builds its player API with a plain object: obj.setPlaybackRate = fn.
  let built;
  try {
    built = win.eval('(function () { var api = {}; api.setPlaybackRate = function (r) { return r; }; return typeof api.setPlaybackRate; })()');
  } catch (e) {
    built = 'threw: ' + e.message;
  }
  t('a player API object takes its setPlaybackRate (no Object.hasOwn needed)', built === 'function', built);

  // Off 1x, the audio SourceBuffer is the engine's stand-in.
  win.foxtendedSpeed.setSpeed(1.5);
  let sb;
  try {
    const ms = new win.MediaSource();
    sb = ms.addSourceBuffer('audio/mp4; codecs="mp4a.40.2"');
  } catch (e) {
    sb = 'threw: ' + e.message;
  }
  t('off 1x, the audio SourceBuffer stand-in is built without a constructible EventTarget',
    !!sb && typeof sb === 'object' && typeof sb.addEventListener === 'function' && typeof sb.appendBuffer === 'function', String(sb));
  if (sb && typeof sb === 'object') {
    let ended = 0;
    sb.addEventListener('updateend', () => ended++);
    sb.remove(0, 1);
    await wait(50);
    t('and it reports updateend to its listeners', ended === 1, String(ended));
  }
  // The main thread of these TVs can be busy past 0.4 s of queued audio, which
  // then runs out and clicks: the queue is 1 s there.
  const engine = win.foxtendedSpeed.activeEngine();
  t('without WebCodecs the engine queues 1 s of audio ahead', !!engine && engine.leadS === 1, String(engine && engine.leadS));
  if (win.foxtendedSpeed.releaseAudioSink) win.foxtendedSpeed.releaseAudioSink();

  // ---- A live stream plays at 1x (faster, it stalls at the live edge) ----
  {
    let live = true;
    const el = win.document.createElement('div');
    el.id = 'ytlr-player__player-container-player';
    el.getVideoData = () => ({ video_id: live ? 'livelivelve' : 'abcdefghijk', isLive: live });
    win.document.body.appendChild(el);
    t('a speed set before stays 1.5x for the controller, 1x on the live stream',
      win.foxtendedSpeed.getSpeed() === 1, String(win.foxtendedSpeed.getSpeed()));
    const native = new win.MediaSource().addSourceBuffer('audio/mp4; codecs="mp4a.40.2"');
    t('the live stream\'s audio SourceBuffer is the native one, not the engine\'s',
      typeof native.addEventListener !== 'function', Object.keys(native).join());
    win.foxtendedSpeed.setSpeed(2);
    // YouTube's own player object, given a speed from its menu.
    const rates = win.eval('(function () { var got = []; var api = {}; api.setPlaybackRate = function (r) { got.push(r); };' +
      ' api.setPlaybackRate(1.5); api.setPlaybackRate(1.03); return got; })()');
    t('YouTube\'s own rate change to a speed is turned into 1x; a catch-up rate passes',
      rates.join() === '1,1.03', rates.join());
    const toasts = Array.from(win.document.querySelectorAll('*'))
      .filter((n) => n.childElementCount === 0 && /not available on a live stream/.test(n.textContent)).length;
    t('a speed on a live stream is refused with a notice', toasts >= 1, String(toasts));
    live = false;
    t('the next video that is not live gets the speed set before back',
      win.foxtendedSpeed.getSpeed() === 1.5, String(win.foxtendedSpeed.getSpeed()));
  }
  win.close();

  // ---- What the bundle makes of a VP9 init and of interleaved audio, on both kinds of TV ----
  for (const webCodecs of [false, true]) {
    const { win: w, appends } = boot({ webCodecs });
    const tv = webCodecs ? 'with WebCodecs' : 'without WebCodecs';
    try {
      w.foxtendedSpeed.setSpeed(0.5);
      const ms = new w.MediaSource();
      ms.addSourceBuffer('audio/mp4; codecs="mp4a.40.2"');
      ms.addSourceBuffer('video/webm; codecs="vp9"').appendBuffer(w.Uint8Array.from(webmInit({ frameNs: 33333333 })));
      // DefaultDuration, 4 bytes: 66666666 ns.
      t(`${tv}, 0.5x: the VP9 frame length reaches the TV doubled`,
        appends.length === 1 && appends[0].join().includes('35,227,131,132,3,249,64,170'), `${appends.length} appends: ${appends.join(' | ').slice(0, 300)}`);
      const e = w.foxtendedSpeed.activeEngine();
      e.onAudioData({
        format: 'f32', timestamp: 0, sampleRate: 48000, numberOfFrames: 2, numberOfChannels: 2,
        copyTo(buf) { buf.set([1, 3, 2, 4]); }, close() { }
      });
      const ch = e.pcm.length === 1 && e.pcm[0].ch.map((c) => Array.from(c).join()).join(' | ');
      t(`${tv}: interleaved audio is taken apart into its channels`, ch === '1,2 | 3,4', String(ch));
    } finally {
      w.close();
    }
  }

  // ---- webOS 3: no speed feature, and nothing of it is run to find that out ----
  {
    const old = boot({ webos3: true });
    await wait(100);
    t('webOS 3 has no speed feature', old.win.foxtendedSpeed === null, String(old.win.foxtendedSpeed));
    t('and is told so before the feature starts', old.asked.AudioContext === 0, `asked ${old.asked.AudioContext} times`);
    // Chromium 38 compiles a function whole at its first call: the feature must not be in this one.
    const size = sizeOfTheNo();
    t('by a small function', size > 0 && size < 1000, `${size} characters`);
    old.win.close();
    const { win: w, asked } = boot();
    t('webOS 4 starts it (control)', !!w.foxtendedSpeed && asked.AudioContext > 0, String(asked.AudioContext));
    w.close();
  }

  // ---- With WebCodecs (webOS 23 and newer) ----
  {
    const { win: w } = boot({ webCodecs: true });
    await wait(100);
    w.foxtendedSpeed.setSpeed(1.5);
    new w.MediaSource().addSourceBuffer('audio/mp4; codecs="mp4a.40.2"');
    const e = w.foxtendedSpeed.activeEngine();
    t('with WebCodecs the engine queues 1 s ahead too', !!e && e.leadS === 1, String(e && e.leadS));
    w.close();
  }
});
