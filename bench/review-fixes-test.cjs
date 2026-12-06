/**
 * Fixes from a review of the whole source:
 *
 * - video-quality.js attaches to the player when the app starts, on Home too
 *   (where the script runs after the page has loaded). Its attach gives up
 *   after a minute; the first video opened after that got no player, so no
 *   state events at all (Force Max Quality, the queue, the quality toast...).
 * - While it is attached on Home, the player reports the tile previews that
 *   play in it: a preview got the "Playing in ..." toast and the automatic
 *   subtitles, and used up the video's one try for both.
 * - The automatic subtitles' one try was kept for the whole session, so a
 *   video opened a second time got none.
 * - SponsorBlock drew and listed mute segments while "Allow segments that mute
 *   audio" is off, where they are neither muted nor skipped.
 *
 * Usage: node bench/review-fixes-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const {
  createReporter, bootPage, failingXHR, trustedKey, dispatchTrusted, wait: sleep, until
} = require('./harness.cjs');

const VIDEO = 'abcdefghijk';

const { t, run } = createReporter();

/**
 * Boots the bundle once the page has loaded (readyState 'complete'), as on a
 * TV, where the userScript comes seconds in. `speed`: the page's timers run
 * that many times faster.
 */
async function boot(cfg, { html, url, speed = 1, fetch, prepare }) {
  const page = bootPage({
    html,
    url,
    xhr: failingXHR(),
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      thumbnailQuality: 'off', enableAutoLogin: false
    }, cfg),
    fetch: fetch || (() => Promise.reject(new Error('offline'))),
    // After the environment of the build is applied.
    beforeEval: (win) => {
      win.requestAnimationFrame = (cb) => setTimeout(() => cb(0), 1);
      win.cancelAnimationFrame = (id) => clearTimeout(id);
      if (speed !== 1) {
        const st = win.setTimeout.bind(win);
        const si = win.setInterval.bind(win);
        win.setTimeout = (fn, ms, ...a) => st(fn, (ms || 0) / speed, ...a);
        win.setInterval = (fn, ms, ...a) => si(fn, (ms || 0) / speed, ...a);
      }
      // How often the page looks for the player: the attach poll's heartbeat.
      win.playerLookups = 0;
      const byId = win.document.getElementById.bind(win.document);
      win.document.getElementById = (id) => {
        if (id === 'ytlr-player__player-container-player') win.playerLookups++;
        return byId(id);
      };
      // Every "Playing in ..." toast put on the page, with the page it came on.
      win.qualityToasts = [];
      new win.MutationObserver((records) => {
        for (const record of records) {
          // By index: the Chrome 38 environment takes a NodeList's iterator away.
          for (let i = 0; i < record.addedNodes.length; i++) {
            if (/Playing in/.test(record.addedNodes[i].textContent || '')) win.qualityToasts.push(win.document.body.className);
          }
        }
      }).observe(win.document.documentElement, { childList: true, subtree: true });
      if (prepare) prepare(win);
    },
    // Evaluated below, once the page has loaded.
    evaluate: false
  });
  const win = page.win;
  if (win.document.readyState !== 'complete') await new Promise((r) => win.addEventListener('load', r));
  page.evaluate();
  return win;
}

/** YouTube's player element, with what the modules ask of it. */
function makePlayer(win, state) {
  const el = win.document.createElement('div');
  el.id = 'ytlr-player__player-container-player';
  el.appendChild(win.document.createElement('video'));
  const p = { el, listeners: [], track: null, setTrack: 0, state, inline: false };
  Object.assign(el, {
    setPlaybackQualityRange() {}, setPlaybackQuality() {},
    getPlaybackQuality: () => 'hd720', getPlaybackQualityLabel: () => '720p',
    getAvailableQualityLevels: () => ['hd720', 'auto'], getVideoData: () => ({ video_id: VIDEO }),
    getPlayerState: () => p.state, pauseVideo() {}, playVideo() {}, isInline: () => p.inline, loadModule() {},
    getOption: (m, name) => (name === 'track' ? p.track : name === 'tracklist' ? [{ languageCode: 'hu' }] : null),
    setOption: (m, name, value) => { if (name === 'track') { p.track = value; p.setTrack++; } },
    addEventListener(type, fn) { if (type === 'onStateChange') p.listeners.push(fn); },
    removeEventListener(type, fn) { p.listeners = p.listeners.filter((f) => f !== fn); }
  });
  p.emit = (next) => { p.state = next; p.listeners.slice().forEach((fn) => { fn(next); }); };
  return p;
}

function openVideo(win) {
  win.location.hash = '#/watch?v=' + VIDEO;
  win.document.body.className = 'WEB_PAGE_TYPE_WATCH';
}

run(async () => {
  // ---- The first video after more than a minute on Home with no player ----
  {
    const win = await boot({}, { html: '<body class="WEB_PAGE_TYPE_BROWSE"></body>', url: 'https://www.youtube.com/tv#/', speed: 400 });
    // The attach at the start has given up: it looked for the player its
    // hundred-odd times and then no more, however slowly its timers ran.
    let seen = -1;
    const gaveUp = await until(() => {
      const quiet = win.playerLookups > 100 && win.playerLookups === seen;
      seen = win.playerLookups;
      return quiet;
    }, 20000);
    await sleep(200);
    t('the attach at the start gives up with no player', gaveUp && win.playerLookups === seen, `lookups=${win.playerLookups}`);
    const player = makePlayer(win, 1);
    win.document.body.appendChild(player.el);
    let events = 0;
    win.addEventListener('yt-player-state-change', () => { events++; });
    openVideo(win);
    await sleep(300);
    t('the first video after a minute on Home: the player is attached', player.listeners.length === 1 && events > 0,
      `listeners=${player.listeners.length} events=${events}`);
    win.close();
  }

  // ---- An error in the state handler stays out of YouTube's player ----
  {
    const win = await boot({}, { html: '<body class="WEB_PAGE_TYPE_WATCH"></body>', url: 'https://www.youtube.com/tv#/watch?v=' + VIDEO, speed: 20 });
    const player = makePlayer(win, -1);
    win.document.body.appendChild(player.el);
    const attached = await until(() => player.listeners.length === 1, 3000);
    // The handler's first step, the shared state event, fails.
    let built = 0;
    win.CustomEvent = function () { built++; throw new Error('boom'); };
    let threw = null;
    try { player.emit(1); } catch (e) { threw = e; }
    t('...precondition: the handler reached the failing event', built > 0, `built=${built}`);
    t('a state handler that throws does not throw into the player\'s event dispatch', attached && threw === null,
      threw ? String(threw) : `listeners=${player.listeners.length}`);
    win.close();
  }

  // ---- A tile preview on Home, then the video opened ----
  {
    const win = await boot({ subtitleTranslateLang: 'hu', subtitlesAtStart: 'translated', showVideoQuality: 'start' },
      { html: '<body class="WEB_PAGE_TYPE_BROWSE"></body>', url: 'https://www.youtube.com/tv#/', speed: 20 });
    const player = makePlayer(win, -1);
    player.inline = true;
    win.document.body.appendChild(player.el);
    await sleep(100);
    t('the player is attached on Home at the start', player.listeners.length === 1);
    player.emit(1); // the preview plays
    await sleep(670); // 13 s of page time: past the toast's 4 s and the subtitles' retry
    t('a preview on Home: no "Playing in" toast', win.qualityToasts.length === 0, win.qualityToasts.join(','));
    t('a preview on Home: no subtitles turned on', player.setTrack === 0, `setTrack=${player.setTrack}`);
    // Opened: the same player plays on, with no new state.
    const before = player.setTrack;
    player.inline = false;
    openVideo(win);
    await sleep(400);
    t('the video opened from its preview: subtitles turned on', player.setTrack === before + 1 && !!player.track && player.track.languageCode === 'hu',
      `setTrack=${player.setTrack} before=${before}`);
    const toasted = await until(() => win.qualityToasts.length > 0, 5000);
    t('the video opened from its preview: the "Playing in" toast, on the watch page',
      toasted && win.qualityToasts.length === 1 && win.qualityToasts[0] === 'WEB_PAGE_TYPE_WATCH', win.qualityToasts.join(','));

    // Subtitles turned off by hand stay off while the video is watched...
    // By hand means a key press, which also ends the watch for a reset by the player.
    await sleep(20);
    dispatchTrusted(win.document.body, new win.KeyboardEvent('keydown', { keyCode: 13, bubbles: true }));
    const applied = player.setTrack;
    player.track = null;
    player.emit(2);
    player.emit(1);
    await sleep(350);
    t('subtitles turned off by hand stay off for this viewing', player.setTrack === applied, `setTrack=${player.setTrack} applied=${applied}`);
    // ...and come on again when the video is opened another time.
    win.location.hash = '#/';
    win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await sleep(100);
    const fresh = makePlayer(win, 1); // the watch page binds the player anew
    win.document.body.replaceChild(fresh.el, player.el);
    openVideo(win);
    await sleep(400);
    t('the same video opened again: subtitles turned on again', fresh.setTrack === 1, `setTrack=${fresh.setTrack}`);
    win.close();
  }

  // ---- SponsorBlock: mute segments while muting is off ----
  for (const muting of [false, true]) {
    const answer = [{ videoID: VIDEO, segments: [
      { category: 'sponsor', actionType: 'skip', segment: [10, 20], UUID: 'a' },
      { category: 'sponsor', actionType: 'mute', segment: [30, 40], UUID: 'b' }
    ] }];
    const fetch = (url) => (String(url).indexOf('/skipSegments/') !== -1
      ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(answer))) })
      : Promise.reject(new Error('offline')));
    const win = await boot({ enableSponsorBlock: true, enableMutedSegments: muting, sbPeriodicRefresh: false }, {
      html: '<body class="WEB_PAGE_TYPE_WATCH"><video></video><ytlr-progress-bar><div idomkey="slider"></div></ytlr-progress-bar></body>',
      url: 'https://www.youtube.com/tv#/watch?v=' + VIDEO,
      fetch,
      // The bar is drawn against the video's length.
      prepare: (w) => Object.defineProperty(w.document.querySelector('video'), 'duration', { get: () => 100, configurable: true })
    });
    await sleep(900);
    // Which ones, not how many: the skip segment is 10 to 20 of 100 s, the mute one 30 to 40.
    const bars = Array.prototype.map.call(win.document.querySelectorAll('#previewbar .previewbar'), (b) => `${b.style.left} ${b.style.width}`);
    const rows = Array.prototype.map.call(win.document.querySelectorAll('.sb-segment-row .sb-segment-time'), (r) => r.textContent);
    const wantBars = muting ? ['10% 10%', '30% 10%'] : ['10% 10%'];
    const wantRows = muting ? ['00:10 to 00:20', '00:30 to 00:40'] : ['00:10 to 00:20'];
    t(`SponsorBlock, muting ${muting ? 'on: the skip and the mute segment' : 'off: the skip segment alone'} on the seek bar and in the list`,
      bars.join('|') === wantBars.join('|') && rows.join('|') === wantRows.join('|'), `bars=${bars.join('|')} rows=${rows.join('|')}`);
    // Switched during the video, in the panel: the bar and the list follow at once.
    trustedKey(win, 404); // green: the panel
    // The SponsorBlock page is built a frame after the panel opens.
    await until(() => Array.from(win.document.querySelectorAll('label .label-text')).some((l) => l.textContent === 'Allow segments that mute audio'), 2000);
    const label = Array.from(win.document.querySelectorAll('label'))
      .find((l) => (l.querySelector('.label-text') || {}).textContent === 'Allow segments that mute audio');
    const input = label && label.querySelector('input');
    t('SponsorBlock: the muting switch is in the panel', !!input);
    if (input) {
      input.checked = !muting;
      input.dispatchEvent(new win.Event('change'));
    }
    await sleep(300);
    const barsAfter = Array.prototype.map.call(win.document.querySelectorAll('#previewbar .previewbar'), (b) => `${b.style.left} ${b.style.width}`);
    const rowsAfter = Array.prototype.map.call(win.document.querySelectorAll('.sb-segment-row .sb-segment-time'), (r) => r.textContent);
    const flipBars = muting ? ['10% 10%'] : ['10% 10%', '30% 10%'];
    const flipRows = muting ? ['00:10 to 00:20'] : ['00:10 to 00:20', '00:30 to 00:40'];
    t(`SponsorBlock, muting switched ${muting ? 'off' : 'on'} during the video: the seek bar and the list follow`,
      barsAfter.join('|') === flipBars.join('|') && rowsAfter.join('|') === flipRows.join('|'), `bars=${barsAfter.join('|')} rows=${rowsAfter.join('|')}`);
    win.close();
  }

  // ---- Force Max Quality: a stream that falls on its own is put back up ----
  // A video that starts at its best level gets no range (it would reload),
  // and after a seek the stream fell to 1080p by itself (seen on webOS 25).
  // maxOwn: the preference is the level Max named (hd1440), which is Max's own;
  // upToOwn: the same with Up to 1440p, left as before (no put back up).
  for (const variant of ['falls', 'byHand', 'throws', 'throwsAfter', 'alwaysThrows', 'maxOwn', 'upToOwn']) {
    const win = await boot({ forceQuality: variant === 'upToOwn' ? 'up1440' : 'max' },
      { html: '<body class="WEB_PAGE_TYPE_WATCH"></body>', url: 'https://www.youtube.com/tv#/watch?v=' + VIDEO, speed: 20 });
    const player = makePlayer(win, -1);
    let quality = 'hd1440';
    // What YouTube's menu leaves when a level is picked there ('byHand').
    let preference = variant === 'byHand' ? 'hd720' : /Own$/.test(variant) ? 'hd1440' : 'auto';
    // How often the levels were asked for: the quality handler ran.
    let levelsAsked = 0;
    // Every setPlaybackQualityRange call; with 'throws', the first one fails.
    const ranges = [];
    Object.assign(player.el, {
      getAvailableQualityLevels: () => { levelsAsked++; return ['hd1440', 'hd1080', 'hd720', 'auto']; },
      getPlaybackQuality: () => quality,
      getPlaybackQualityLabel: () => quality,
      getUserPlaybackQualityPreference: () => preference,
      setPlaybackQualityRange: (min) => {
        ranges.push(min);
        if ((variant === 'throws' && ranges.length === 1) || variant === 'alwaysThrows') throw new Error('player busy');
        quality = 'hd1440';
      },
      // With 'throwsAfter', the range goes through and the call after it fails.
      setPlaybackQuality() { if (variant === 'throwsAfter') throw new Error('player busy'); }
    });
    win.document.body.appendChild(player.el);
    // Without the player attached, no case below would test anything.
    const attached = await until(() => player.listeners.length === 1, 3000);
    t(`Force Max Quality (${variant}): the player is attached`, attached, `listeners=${player.listeners.length}`);
    if (!attached) { win.close(); continue; }
    player.emit(1);
    // The handler looked at the levels (and found the best one playing):
    // without that, "no range" below would prove nothing.
    const handled = await until(() => levelsAsked > 0, 3000);
    await sleep(100);
    t(`Force Max Quality (${variant}): the quality handler ran on PLAYING`, handled, `levelsAsked=${levelsAsked}`);
    const video = player.el.querySelector('video');
    const fall = async (to) => { quality = to; video.dispatchEvent(new win.Event('resize')); await sleep(50); };
    if (variant === 'falls') {
      t('Force Max Quality: a video that starts at its best level gets no range', ranges.length === 0, ranges.join());
      await fall('hd1080');
      t('Force Max Quality: fallen to 1080p on its own, the range is set again, at the best level by name', ranges.join() === 'hd1440', ranges.join());
      await fall('hd1080');
      t('Force Max Quality: put back up once per video, not again', ranges.length === 1, ranges.join());
    } else if (variant === 'byHand') {
      await fall('hd720');
      t('Force Max Quality: a level picked by hand in the menu is left as it is', ranges.length === 0, ranges.join());
      // The same video once the menu is back on auto: put back up, so the
      // case above was left alone for the preference, not for want of a handler.
      preference = 'auto';
      await fall('hd1080');
      t('Force Max Quality: back on auto, the same video is put back up', ranges.join() === 'hd1440', ranges.join());
    } else if (variant === 'maxOwn') {
      await fall('hd1080');
      t('Force Max Quality: the level Max named as the preference: put back up', ranges.join() === 'hd1440', ranges.join());
    } else if (variant === 'upToOwn') {
      await fall('hd1080');
      t('Force Max Quality: Up to with its level as the preference: left as before', ranges.length === 0, ranges.join());
    } else if (variant === 'alwaysThrows') {
      // Every try fails before the range is set: two tries, then no more.
      const counts = [];
      for (let i = 0; i < 4; i++) { await fall('hd1080'); counts.push(ranges.length); }
      t('Force Max Quality: two failed tries, then no more', counts.join() === '1,2,2,2', counts.join());
    } else if (variant === 'throwsAfter') {
      await fall('hd1080');
      await fall('hd1080');
      t('Force Max Quality: a failure after the range was set is not tried again (no second reload)',
        ranges.length === 1, ranges.join());
    } else {
      await fall('hd1080');
      await fall('hd1080');
      t('Force Max Quality: a call that failed before the range was set gets one more try', ranges.length === 2 && quality === 'hd1440', ranges.join());
      await fall('hd1080');
      await fall('hd1080');
      t('Force Max Quality: and no more after that', ranges.length === 2, ranges.join());
    }
    win.close();
  }
});
