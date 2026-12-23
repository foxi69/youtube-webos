/**
 * Playback speed and tile previews (playback-speed.js): a speed set on a video
 * is the watch page's (and Shorts'). A preview on Home plays at 1x, without
 * the engine, and the speed is kept for the next video opened. A playback set
 * up at 1x that goes on in the watch page (a preview YouTube carries on there,
 * or a MediaSource made before the page turned) is loaded again at the speed
 * once it plays, at most once per video.
 *
 * Found on a webOS 25 TV (2026-11-14): after 1.5x on a video, every Home
 * preview played at 1.5x with the engine running.
 *
 * Usage: node bench/speed-preview-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, bootPage, wait, stepTime } = require('./harness.cjs');

// RESUME_AFTER_PAGE_MS in playback-speed.js, with room for the page-update
// event, which the page's MutationObserver sends a moment after the class.
const AFTER_PAGE_MS = 1000 + 300;

const { t, run } = createReporter();
stepTime();

// The bundle on the watch page, of the build the command line names (the
// bundle in a Chrome 87 environment with a webOS 23 user agent, the
// legacy one in a Chrome 38 one). Page script errors go to `errors`.
function boot() {
  const { win, errors } = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_WATCH',
    url: 'https://www.youtube.com/tv#/watch?v=aaaaaaaaaaa',
    consoleErrors: false,
    config: {
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      thumbnailQuality: 'off', enableAutoLogin: false, checkForUpdates: false, showWhatsNew: false
    },
    fetch: 'pending',
    beforeEval(win) {
      // Frames on node's own timer, as a 0 ms timeout.
      win.requestAnimationFrame = (cb) => setTimeout(cb, 0);
      win.cancelAnimationFrame = () => { };

      // WebCodecs, Web Audio and MSE, faked.
      win.AudioDecoder = class { configure() { } decode() { } flush() { return Promise.resolve(); } close() { } };
      win.AudioDecoder.isConfigSupported = () => Promise.resolve({ supported: true });
      win.AudioContext = class {
        constructor() { this.currentTime = 0; this.destination = {}; this.state = 'running'; this.sampleRate = 48000; }
        createGain() { return { gain: { value: 1 }, connect() { } }; }
        close() { this.state = 'closed'; }
      };
      const realSb = () => ({ updating: false, appendBuffer() { }, remove() { }, abort() { }, buffered: { length: 0 } });
      win.MediaSource = class {
        constructor() { this.readyState = 'open'; this.onClosed = []; }
        addEventListener(type, fn) { if (type === 'sourceclose') this.onClosed.push(fn); }
        // The <video> let go of it.
        close() { this.readyState = 'closed'; this.onClosed.forEach((fn) => { fn(); }); }
        addSourceBuffer() { return realSb(); }
        get sourceBuffers() { return { length: 0, item: () => undefined }; }
      };
      win.MediaSource.isTypeSupported = () => true;
      win.URL.createObjectURL = () => 'blob:fake';
      win.URL.revokeObjectURL = () => { };
    }
  });
  return { win, errors };
}

// YouTube's player element with the calls a reload makes, recorded.
function addPlayer(win, videoId) {
  const el = win.document.createElement('div');
  el.id = 'ytlr-player__player-container-player';
  el.loads = [];
  el.getVideoData = () => ({ video_id: videoId, isLive: false });
  el.getCurrentTime = () => 12;
  el.getPlayerState = () => 1;
  el.getPlaybackQuality = () => 'hd1080';
  el.getAvailableQualityLevels = () => ['hd1080'];
  el.setPlaybackQualityRange = () => { };
  el.seekTo = () => { };
  el.loadVideoById = (id, at) => el.loads.push(id + '@' + at);
  win.document.body.appendChild(el);
  return el;
}

// The shared <video>, playing or not.
function addVideo(win, playing) {
  const v = win.document.createElement('video');
  Object.defineProperty(v, 'paused', { configurable: true, get: () => !playing.now });
  Object.defineProperty(v, 'readyState', { configurable: true, get: () => (playing.now ? 4 : 0) });
  win.document.body.appendChild(v);
  return v;
}

// The audio SourceBuffer a new MediaSource gets: the engine's stand-in off 1x
// (it has listeners), the native one at 1x.
const audioIsEngine = (win) =>
  typeof new win.MediaSource().addSourceBuffer('audio/mp4; codecs="mp4a.40.2"').addEventListener === 'function';

const setPage = async (win, cls) => { win.document.body.className = cls; await wait(20); };

run(async () => {
  const { win, errors } = boot();
  await wait(100);
  const speed = win.foxtendedSpeed;
  t('precondition: the speed control is installed and supported', !!speed && speed.isSupported());

  // ---- getSpeed by page ----
  speed.setSpeed(1.5);
  t('watch page: the speed is 1.5x', speed.getSpeed() === 1.5, String(speed.getSpeed()));
  t('watch page: a new MediaSource gets the engine', audioIsEngine(win));
  speed.releaseAudioSink();

  await setPage(win, 'WEB_PAGE_TYPE_BROWSE');
  t('Home: the speed reads 1x', speed.getSpeed() === 1, String(speed.getSpeed()));
  t('Home: a preview\'s MediaSource plays the native audio, no engine', !audioIsEngine(win) && !speed.activeEngine());

  await setPage(win, 'WEB_PAGE_TYPE_SHORTS');
  t('Shorts: the speed is 1.5x', speed.getSpeed() === 1.5, String(speed.getSpeed()));
  speed.releaseAudioSink();

  await setPage(win, 'WEB_PAGE_TYPE_WATCH');
  t('back on the watch page: the speed set before is 1.5x again', speed.getSpeed() === 1.5, String(speed.getSpeed()));
  // The resume these page changes scheduled runs out here, before any player
  // or video exists, so none of it reaches the cases below.
  await wait(AFTER_PAGE_MS);

  // ---- A preview carried on into the watch page, already playing ----
  const playing = { now: true };
  addVideo(win, playing);
  const player = addPlayer(win, 'pppppppppp1');
  await setPage(win, 'WEB_PAGE_TYPE_BROWSE');
  t('preview: the MediaSource is set up at 1x', !audioIsEngine(win));
  win.document.querySelector('video').dispatchEvent(new win.Event('playing'));
  await wait(50);
  t('preview playing on Home: no reload', player.loads.length === 0, player.loads.join());
  await setPage(win, 'WEB_PAGE_TYPE_WATCH');
  t('carried on into the watch page: no reload before the page has settled', player.loads.length === 0, player.loads.join());
  await wait(AFTER_PAGE_MS);
  t('carried on into the watch page: loaded again at the speed, at its position',
    player.loads.join() === 'pppppppppp1@12', player.loads.join());
  t('the reload is recorded (lastReloadAt)', Date.now() - speed.lastReloadAt() < AFTER_PAGE_MS + 500);

  // The reloaded video plays at 1x again (here: the faked engine is not there),
  // but the same video is not loaded a second time.
  speed.releaseAudioSink();
  win.document.querySelector('video').dispatchEvent(new win.Event('playing'));
  await wait(50);
  t('the same video is not loaded again (once per video)', player.loads.length === 1, player.loads.join());

  // ---- A video opened anew, its MediaSource made on the watch page ----
  player.getVideoData = () => ({ video_id: 'nnnnnnnnnn1', isLive: false });
  t('a video opened on the watch page gets the engine', audioIsEngine(win) && !!speed.activeEngine());
  win.document.querySelector('video').dispatchEvent(new win.Event('playing'));
  await wait(50);
  t('...and is not loaded again', player.loads.length === 1, player.loads.join());
  speed.releaseAudioSink();

  // ---- The engine ends with its video, not with the page ----
  const withEngine = () => {
    const ms = new win.MediaSource();
    ms.addSourceBuffer('audio/mp4; codecs="mp4a.40.2"');
    return { ms, engine: speed.activeEngine() };
  };
  const first = withEngine();
  await setPage(win, 'WEB_PAGE_TYPE_SEARCH');
  t('the page left, the video still loaded: its engine stays', speed.activeEngine() === first.engine && !first.engine.destroyed);
  await setPage(win, 'WEB_PAGE_TYPE_WATCH');
  const second = withEngine();
  first.ms.close();
  t('the last video\'s source closes after the next one has its engine: that one stays',
    speed.activeEngine() === second.engine && first.engine.destroyed && !second.engine.destroyed);
  second.ms.close();
  t('the video let go: its engine ends, the AudioContext closed',
    !speed.activeEngine() && second.engine.destroyed && second.engine.ctx.state === 'closed');

  // ---- Not while paused or loading ----
  player.getVideoData = () => ({ video_id: 'qqqqqqqqqq1', isLive: false });
  playing.now = false;
  win.document.querySelector('video').dispatchEvent(new win.Event('playing'));
  await setPage(win, 'WEB_PAGE_TYPE_BROWSE');
  await setPage(win, 'WEB_PAGE_TYPE_WATCH');
  await wait(AFTER_PAGE_MS);
  t('a video not playing yet is not loaded again', player.loads.length === 1, player.loads.join());
  playing.now = true;
  win.document.querySelector('video').dispatchEvent(new win.Event('playing'));
  await wait(50);
  t('...until it plays at 1x on the watch page', player.loads.join() === 'pppppppppp1@12,qqqqqqqqqq1@12', player.loads.join());

  // ---- Shorts: the same, from the page change ----
  speed.releaseAudioSink();
  player.getVideoData = () => ({ video_id: 'ssssssssss1', isLive: false });
  await setPage(win, 'WEB_PAGE_TYPE_BROWSE');
  await setPage(win, 'WEB_PAGE_TYPE_SHORTS');
  await wait(AFTER_PAGE_MS);
  t('carried on into Shorts: loaded again at the speed', player.loads[player.loads.length - 1] === 'ssssssssss1@12',
    player.loads.join());

  // ---- The same video carried on again, after a visit to Home ----
  speed.releaseAudioSink();
  const visits = player.loads.length;
  await setPage(win, 'WEB_PAGE_TYPE_BROWSE');
  await setPage(win, 'WEB_PAGE_TYPE_SHORTS');
  await wait(AFTER_PAGE_MS);
  t('the same video opened again from its preview: at the speed again', player.loads.length === visits + 1, player.loads.join());

  // ---- Turned off on Home: the player there still has the video that was left ----
  speed.releaseAudioSink();
  await setPage(win, 'WEB_PAGE_TYPE_BROWSE');
  speed.stop();
  await wait(1000);
  t('turned off on Home: the video left is not loaded there', player.loads.length === visits + 1, player.loads.join());
  await setPage(win, 'WEB_PAGE_TYPE_WATCH');
  t('...and the speed is 1x after it', speed.getSpeed() === 1, String(speed.getSpeed()));
  await wait(AFTER_PAGE_MS);
  await setPage(win, 'WEB_PAGE_TYPE_BROWSE');
  const loadsOnHome = player.loads.length;
  speed.setSpeed(1.5);
  await wait(1000);
  t('turned on on Home: no reload there', player.loads.length === loadsOnHome, player.loads.slice(loadsOnHome).join());

  // ---- The player between two videos: getVideoData throws ----
  speed.releaseAudioSink();
  const loadsBefore = player.loads.length;
  player.getVideoData = () => { throw new Error('no video yet'); };
  await setPage(win, 'WEB_PAGE_TYPE_BROWSE');
  await setPage(win, 'WEB_PAGE_TYPE_WATCH');
  await wait(AFTER_PAGE_MS);
  win.document.querySelector('video').dispatchEvent(new win.Event('playing'));
  await wait(50);
  t('getVideoData throwing: no reload and no page error', player.loads.length === loadsBefore && errors.length === 0,
    player.loads.slice(loadsBefore).join() + ' | ' + errors.join(' | '));
  player.getVideoData = () => ({ video_id: 'tttttttttt1', isLive: false });
  win.document.querySelector('video').dispatchEvent(new win.Event('playing'));
  await wait(50);
  t('...and the next playing, once the player has its video, reloads', player.loads[player.loads.length - 1] === 'tttttttttt1@12',
    player.loads.join());

  // ---- At 1x nothing is loaded again ----
  speed.releaseAudioSink();
  speed.setSpeed(1);
  await wait(1000);
  const before = player.loads.length;
  player.getVideoData = () => ({ video_id: 'oooooooooo1', isLive: false });
  win.document.querySelector('video').dispatchEvent(new win.Event('playing'));
  await setPage(win, 'WEB_PAGE_TYPE_BROWSE');
  await setPage(win, 'WEB_PAGE_TYPE_WATCH');
  await wait(AFTER_PAGE_MS);
  t('at 1x a video on the watch page is never loaded again', player.loads.length === before,
    player.loads.slice(before).join());

  t('no page errors', errors.length === 0, errors.join(' | '));
  win.close();
});
