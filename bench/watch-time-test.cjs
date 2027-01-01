/**
 * Show Watch Time With the Clock (watch-time.js, watch.js): the clock reads
 * "<time> · 1h 05m watched", where only playback on the watch and Shorts
 * pages counts - not pauses, buffering or previews on the browse pages - and
 * the panel row is off while the clock is.
 *
 * Usage: node bench/watch-time-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage, trustedKey, wait: sleep, setting } = require('./harness.cjs');

const GREEN = 404;
const MIN = 60000;

// The page's clock: real time plus an offset the cases move forward.
let offset = 0;

const { win, doc, errors } = bootPage({
  bodyClass: 'WEB_PAGE_TYPE_WATCH',
  inner: '<video></video>',
  raf: 'timer',
  config: {
    enableAdBlock: false, enableLegacyEmojiFix: false, enableSponsorBlock: false,
    enableReturnYouTubeDislike: false, thumbnailQuality: 'off', enableAutoLogin: false,
    clockMode: 'time', showWatchTime: true
  },
  consoleErrors: false,
  // The legacy environment has no Element#remove here.
  restoreRemove: false,
  setup: (w) => {
    const RealDate = w.Date;
    class FakeDate extends RealDate {
      constructor(...args) { if (args.length) super(...args); else super(RealDate.now() + offset); }
      static now() { return RealDate.now() + offset; }
    }
    w.Date = FakeDate;
  }
});

const { t, run } = createReporter();

const key = (code) => trustedKey(win, code);
const toggle = () => setting(win, 'showWatchTime').click();
const clockText = () => (doc.querySelector('.webOs-watch') || {}).textContent || '';
// Switching the setting off and on again redraws the clock now, not at the minute.
function refresh() {
  toggle();
  toggle();
  return clockText();
}
const fire = (el, type) => el.dispatchEvent(new win.Event(type));

run(async () => {
  await sleep(300);
  key(GREEN);
  await sleep(100);
  const video = doc.querySelector('video');
  Object.defineProperty(video, 'paused', { get: () => false, configurable: true });
  // HAVE_ENOUGH_DATA while it plays; 2 (HAVE_CURRENT_DATA) while it waits for data.
  let ready = 4;
  Object.defineProperty(video, 'readyState', { get: () => ready, configurable: true });

  t('the settings have the row', setting(win, 'showWatchTime').exists);
  t('clock starts at 0m', / · 0m watched$/.test(clockText()), JSON.stringify(clockText()));

  fire(video, 'playing');
  offset += 5 * MIN + 1000;
  t('5 minutes of playback count', / · 5m watched$/.test(refresh()), JSON.stringify(clockText()));

  fire(video, 'pause');
  offset += 10 * MIN;
  t('a pause does not count', / · 5m watched$/.test(refresh()), JSON.stringify(clockText()));

  fire(video, 'playing');
  offset += 61 * MIN;
  t('past an hour: "1h 06m"', / · 1h 06m watched$/.test(refresh()), JSON.stringify(clockText()));

  fire(video, 'waiting');
  offset += 5 * MIN;
  t('buffering does not count', / · 1h 06m watched$/.test(refresh()), JSON.stringify(clockText()));

  // A preview on a browse page plays a <video> too.
  doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
  await sleep(50);
  fire(video, 'playing');
  offset += 5 * MIN;
  t('a preview on a browse page does not count', / · 1h 06m watched$/.test(refresh()), JSON.stringify(clockText()));

  // Back to a video that already plays: counting picks up with the page.
  doc.body.className = 'WEB_PAGE_TYPE_WATCH';
  await sleep(50);
  offset += 2 * MIN;
  t('a video already playing when the watch page shows counts', / · 1h 08m watched$/.test(refresh()), JSON.stringify(clockText()));

  // In the background, then back with the video still playing (no 'playing').
  let hidden = false;
  Object.defineProperty(doc, 'hidden', { get: () => hidden, configurable: true });
  hidden = true;
  doc.dispatchEvent(new win.Event('visibilitychange'));
  offset += 3 * MIN;
  hidden = false;
  doc.dispatchEvent(new win.Event('visibilitychange'));
  offset += 4 * MIN;
  t('the background does not count, playing on after it does', / · 1h 12m watched$/.test(refresh()), JSON.stringify(clockText()));

  // Back from the background while it buffers (not paused, but no data to play): not counted until it plays.
  fire(video, 'waiting');
  hidden = true;
  doc.dispatchEvent(new win.Event('visibilitychange'));
  ready = 2;
  hidden = false;
  doc.dispatchEvent(new win.Event('visibilitychange'));
  offset += 2 * MIN;
  t('back from the background while it buffers: not counted', / · 1h 12m watched$/.test(refresh()), JSON.stringify(clockText()));
  ready = 4;
  fire(video, 'playing');
  offset += MIN;
  t('...and counted again once it plays', / · 1h 13m watched$/.test(refresh()), JSON.stringify(clockText()));

  // In the background, a 'playing' does not count; back in front, playing on does.
  hidden = true;
  doc.dispatchEvent(new win.Event('visibilitychange'));
  fire(video, 'playing');
  offset += 3 * MIN;
  hidden = false;
  doc.dispatchEvent(new win.Event('visibilitychange'));
  offset += MIN;
  t("a 'playing' in the background does not count", / · 1h 14m watched$/.test(refresh()), JSON.stringify(clockText()));

  // Nor the player page showing again while in the background.
  hidden = true;
  doc.dispatchEvent(new win.Event('visibilitychange'));
  doc.body.className = 'WEB_PAGE_TYPE_BROWSE';
  await sleep(50);
  doc.body.className = 'WEB_PAGE_TYPE_WATCH';
  await sleep(50);
  offset += 3 * MIN;
  hidden = false;
  doc.dispatchEvent(new win.Event('visibilitychange'));
  offset += MIN;
  t('the player page showing again in the background does not count', / · 1h 15m watched$/.test(refresh()), JSON.stringify(clockText()));

  // Search over the video: it plays on behind the search. With that off, the search page is like any other.
  win.localStorage.setItem('yt.leanback.default::inline-playback-enabled', '{"data":true,"creation":1}');
  Object.defineProperties(video, {
    currentTime: { get: () => 10, set() { }, configurable: true }, play: { value: () => win.Promise.resolve(), configurable: true }
  });
  // It was still paused as the settings' key went down.
  fire(video, 'play');
  for (const over of [false, true]) {
    if (over) setting(win, 'searchOverVideo').click();
    doc.body.className = 'WEB_PAGE_TYPE_SEARCH';
    await sleep(50);
    t('precondition: the search ' + (over ? 'lies' : 'does not lie') + ' over the video',
      doc.documentElement.classList.contains('foxtended-search-over-video') === over);
    offset += 2 * MIN;
    if (over) t('playing on behind the search counts', / · 1h 17m watched$/.test(refresh()), JSON.stringify(clockText()));
    else t('the search page does not count', / · 1h 15m watched$/.test(refresh()), JSON.stringify(clockText()));
    doc.body.className = 'WEB_PAGE_TYPE_WATCH';
    await sleep(50);
  }

  toggle();
  t('switched off: the time alone', !/watched/.test(clockText()) && clockText().length > 0, JSON.stringify(clockText()));

  t('the row can be used while the clock is on', !setting(win, 'showWatchTime').dead);

  t('no page errors', errors.length === 0, errors.join(' | '));
});
