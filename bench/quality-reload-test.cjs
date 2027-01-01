/**
 * Force Max Quality on webOS 25: the quality switch reloads the <video>, and
 * the reloaded element can wait at 0 while the player buffers around the
 * position it resumed from (a video opened from its home screen preview, or
 * resumed from the history). Once the element is stuck there for two checks,
 * video-quality.js seeks it back to the player's position; an element that has
 * data, and webOS 24 and older, are left alone.
 *
 * Runs as webOS 22 and newer.
 *
 * Usage: node bench/quality-reload-test.cjs <bundle>
 */
const { createReporter, readBundle, bootPage, failingXHR, wait, stepTime, UA } = require('./harness.cjs');

const bundle = readBundle();

const UA25 = UA.webos23.replace('webOS.TV-2023', 'webOS.TV-2025');

const { t, run: report } = createReporter();
stepTime();

async function run(ua, ready, startAt, live, buffered = []) {
  // A modern run whatever the command line says, with no network.
  const { win, frames } = bootPage({
    code: bundle,
    modern: true,
    userAgent: ua,
    html: '<body class="WEB_PAGE_TYPE_WATCH"><div id="ytlr-player__player-container-player"><video></video></div></body>',
    url: 'https://www.youtube.com/tv#/watch?v=abc',
    consoleErrors: false,
    restoreRemove: false,
    xhr: failingXHR(),
    // The frames run when the test pumps them, each with a time of 0.
    raf: 'manual',
    frameTime: 0,
    config: {
      forceQuality: 'max', enableAdBlock: false, enableSponsorBlock: false,
      enableReturnYouTubeDislike: false, thumbnailQuality: 'off', enableAutoLogin: false
    },
    fetch: () => Promise.reject(new Error('offline'))
  });
  const pump = () => frames.pump();

  const p = win.document.getElementById('ytlr-player__player-container-player');
  const v = p.querySelector('video');
  let ct = startAt;
  Object.defineProperty(v, 'currentTime', { get: () => ct, set: (x) => { ct = x; }, configurable: true });
  Object.defineProperty(v, 'readyState', { get: () => ready, configurable: true });
  Object.defineProperty(v, 'buffered', { get: () => ({ length: buffered.length, start: (i) => buffered[i][0], end: (i) => buffered[i][1] }), configurable: true });
  Object.defineProperty(v, 'seeking', { get: () => false, configurable: true });
  let q = 'hd720';
  Object.assign(p, {
    setPlaybackQualityRange() { q = 'hd1440'; }, setPlaybackQuality() { },
    getPlaybackQuality: () => q, getPlaybackQualityLabel: () => q,
    getAvailableQualityLevels: () => ['hd1440', 'hd1080', 'hd720', 'auto'],
    getVideoData: () => ({ video_id: 'abc', isLive: !!live }), getPlayerState: () => 1, getCurrentTime: () => 95,
    pauseVideo() { }, playVideo() { }, isInline: () => false, addEventListener() { }
  });
  win.dispatchEvent(new win.CustomEvent('yt-navigate-finish', { detail: { pageType: 'watch' } }));
  await wait(300);
  pump(); pump();
  await wait(1700);
  const upgraded = q === 'hd1440';
  win.close();
  return { ct, upgraded };
}

report(async () => {
  let r = await run(UA25, 1, 0);
  t('webOS 25, element stuck at 0 after the switch: seeked to the player position', r.upgraded && r.ct === 95, JSON.stringify(r));
  r = await run(UA25, 4, 0);
  t('webOS 25, element has data: left alone', r.upgraded && r.ct === 0, JSON.stringify(r));
  r = await run(UA25, 1, 94.5);
  t('webOS 25, element within 1 s of the player: left alone', r.upgraded && r.ct === 94.5, JSON.stringify(r));
  r = await run(UA25, 1, 0, true, [[0, 2], [90, 101]]);
  t('webOS 25, a live stream loaded around the player position: seeked to it', r.upgraded && r.ct === 95, JSON.stringify(r));
  r = await run(UA25, 1, 0, true, [[0, 20]]);
  t('webOS 25, a live stream with nothing loaded there: left alone, its two positions are not on one scale', r.upgraded && r.ct === 0, JSON.stringify(r));
  r = await run(UA.webos23, 1, 0);
  t('webOS 23: never touched', r.upgraded && r.ct === 0, JSON.stringify(r));
});
