/**
 * Preview countdown (preview-countdown.js): while a tile's preview plays, its
 * time counts down to the video's end, and the tile's own text comes back
 * when the preview stops, the focus moves on or a watch page opens.
 *
 * The bundle in jsdom: a tile shaped as on a webOS 25 TV
 * (ytlr-tile-renderer, its data on __instance.props.data, the time in
 * ytlr-thumbnail-overlay-time-status-renderer > yt-formatted-string), the
 * player element and the shared <video>, whose time is set by hand.
 *
 * Usage: node bench/preview-countdown-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage, wait, UA } = require('./harness.cjs');

const { t, run } = createReporter();

function boot() {
  const { win, errors } = bootPage({
    // The webOS 23 user agent in both runs.
    userAgent: UA.webos23,
    config: { enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableAutoLogin: false },
    consoleErrors: false,
    // The legacy environment has no Element#remove here.
    restoreRemove: false,
    raf: 'none',
    fetch: () => Promise.reject(new Error('offline'))
  });
  return { win, errors };
}

function addTile(win, id, time) {
  const tile = win.document.createElement('ytlr-tile-renderer');
  tile.tabIndex = 0;
  tile.__instance = { props: { data: { contentId: id } } };
  tile.innerHTML = '<ytlr-thumbnail-overlay-time-status-renderer><yt-formatted-string></yt-formatted-string>' +
    '</ytlr-thumbnail-overlay-time-status-renderer><span class="title">A video</span>';
  tile.querySelector('yt-formatted-string').textContent = time;
  win.document.body.appendChild(tile);
  return tile;
}
const badgeOf = (tile) => tile.querySelector('yt-formatted-string').textContent;

function addPlayer(win, state) {
  const p = win.document.createElement('div');
  p.id = 'ytlr-player__player-container-player';
  p.getVideoData = () => ({ video_id: state.id, isLive: !!state.live });
  p.getDuration = () => state.duration;
  win.document.body.appendChild(p);
  return p;
}

function addVideo(win, state) {
  const v = win.document.createElement('video');
  Object.defineProperty(v, 'currentTime', { configurable: true, get: () => state.time, set: (x) => { state.time = x; } });
  Object.defineProperty(v, 'paused', { configurable: true, get: () => !state.playing });
  Object.defineProperty(v, 'duration', { configurable: true, get: () => state.duration });
  win.document.body.appendChild(v);
  return v;
}

run(async () => {
  const { win, errors } = boot();
  await wait(50);
  const state = { id: 'aaaaaaaaaa1', duration: 169, time: 12.3, playing: true };
  const tileA = addTile(win, 'aaaaaaaaaa1', '2:49');
  const tileB = addTile(win, 'bbbbbbbbbb1', '10:05');
  addPlayer(win, state);
  const video = addVideo(win, state);
  const tick = (time) => { if (time !== undefined) state.time = time; video.dispatchEvent(new win.Event('timeupdate')); };

  tileA.focus();
  t('precondition: the tile has the focus', win.document.activeElement === tileA);
  // Watched as Fix Black Tile Previews watches the page, from before the
  // first write: counting down and the time coming back add or remove no
  // node, so it does not count as a change (which would make it look up what
  // covers the preview again).
  const textNode = tileA.querySelector('yt-formatted-string').firstChild;
  const watch = new win.MutationObserver(() => { });
  watch.observe(win.document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  tick();
  t('playing preview: the time counts down (169 - 12.3 s -> 2:36)', badgeOf(tileA) === '2:36', badgeOf(tileA));
  tick(100);
  t('...and keeps counting (69 s -> 1:09)', badgeOf(tileA) === '1:09', badgeOf(tileA));
  t('counting writes into the badge\'s own text node: no node added or removed',
    watch.takeRecords().length === 0 && tileA.querySelector('yt-formatted-string').firstChild === textNode);
  t('the other tile is untouched', badgeOf(tileB) === '10:05', badgeOf(tileB));

  state.playing = false;
  video.dispatchEvent(new win.Event('pause'));
  t('paused: the tile\'s own time is back', badgeOf(tileA) === '2:49', badgeOf(tileA));
  t('...in the same text node, with no node added or removed',
    watch.takeRecords().length === 0 && tileA.querySelector('yt-formatted-string').firstChild === textNode);
  watch.disconnect();
  tick();
  t('a timeupdate while paused leaves it', badgeOf(tileA) === '2:49', badgeOf(tileA));

  state.playing = true;
  tick(20);
  t('playing again: counting again', badgeOf(tileA) === '2:29', badgeOf(tileA));
  tileB.focus();
  t('focus on another tile: the first tile\'s time is back', badgeOf(tileA) === '2:49', badgeOf(tileA));
  tick();
  t('...and the newly focused tile, whose video is not the one playing, is untouched',
    badgeOf(tileB) === '10:05', badgeOf(tileB));

  // Hours.
  state.id = 'bbbbbbbbbb1';
  state.duration = 3725;
  tick(0);
  t('a video over an hour: 1:02:05', badgeOf(tileB) === '1:02:05', badgeOf(tileB));
  tick(126);
  t('...under an hour left of it keeps the hours: 0:59:59, not 59:59', badgeOf(tileB) === '0:59:59', badgeOf(tileB));
  state.duration = 3599;
  tick(0);
  t('a video just under an hour stays m:ss: 59:59', badgeOf(tileB) === '59:59', badgeOf(tileB));
  state.duration = 3725;
  tick(0);

  // The watch page opens: the tile's own text back, nothing written there.
  win.document.body.className = 'WEB_PAGE_TYPE_WATCH';
  await wait(30);
  t('watch page: the tile\'s own time is back', badgeOf(tileB) === '10:05', badgeOf(tileB));
  tick(5);
  t('...and nothing is counted on the watch page', badgeOf(tileB) === '10:05', badgeOf(tileB));
  win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
  await wait(30);

  // Some languages write 2.49: counted down the same way.
  const dotted = addTile(win, 'dddddddddd1', '2.49');
  state.id = 'dddddddddd1';
  state.duration = 169;
  dotted.focus();
  tick(100);
  t('a time written with a dot counts down with a dot: 1.09', badgeOf(dotted) === '1.09', badgeOf(dotted));

  // A live badge or any other text stays.
  const live = addTile(win, 'llllllllll1', 'ÉLŐ');
  state.id = 'llllllllll1';
  // A real duration: only the badge text, not a missing duration, keeps it from counting.
  state.duration = 300;
  live.focus();
  tick(30);
  t('a live badge stays', badgeOf(live) === 'ÉLŐ', badgeOf(live));
  // A live preview on a tile that shows a time: the player says it is live, so
  // the time stays; the same tile with a video that is not live counts down.
  const liveTimed = addTile(win, 'tttttttttt1', '5:00');
  state.id = 'tttttttttt1';
  state.duration = 300;
  state.live = true;
  liveTimed.focus();
  tick(30);
  t('a live preview: the tile\'s time stays', badgeOf(liveTimed) === '5:00', badgeOf(liveTimed));
  state.live = false;
  tick(30);
  t('...the same tile, not live: counts down (300 - 30 s -> 4:30)', badgeOf(liveTimed) === '4:30', badgeOf(liveTimed));
  const other = addTile(win, 'oooooooooo1', 'Új');
  state.id = 'oooooooooo1';
  state.duration = 300;
  other.focus();
  tick(30);
  t('a text that is no time stays', badgeOf(other) === 'Új', badgeOf(other));
  // A badge whose time is not its one text node (here in a span): counted
  // and given back with textContent.
  const wrapped = addTile(win, 'wwwwwwwwww1', '');
  wrapped.querySelector('yt-formatted-string').innerHTML = '<span>2:49</span>';
  state.id = 'wwwwwwwwww1';
  state.duration = 169;
  wrapped.focus();
  tick(100);
  t('a badge holding a span: counts down too (69 s -> 1:09)', badgeOf(wrapped) === '1:09', badgeOf(wrapped));
  other.focus();
  t('...and its own time comes back', badgeOf(wrapped) === '2:49', badgeOf(wrapped));

  // YouTube writes the tile anew while it counts: its text is kept.
  const fresh = addTile(win, 'ffffffffff1', '4:00');
  state.id = 'ffffffffff1';
  state.duration = 240;
  fresh.focus();
  tick(60);
  t('precondition: counting on the new tile', badgeOf(fresh) === '3:00', badgeOf(fresh));
  fresh.querySelector('yt-formatted-string').textContent = '4:01';
  state.playing = false;
  video.dispatchEvent(new win.Event('ended'));
  t('a text YouTube wrote meanwhile is not overwritten on restore', badgeOf(fresh) === '4:01', badgeOf(fresh));

  // The same, with a timeupdate between YouTube's write and the end: the
  // countdown goes on, and YouTube's text, not the first one, comes back.
  const again = addTile(win, 'gggggggggg1', '5:00');
  state.id = 'gggggggggg1';
  state.duration = 300;
  state.playing = true;
  again.focus();
  tick(60);
  t('precondition: counting on that tile', badgeOf(again) === '4:00', badgeOf(again));
  again.querySelector('yt-formatted-string').textContent = '5:01';
  tick(70);
  t('a timeupdate after YouTube\'s write keeps counting', badgeOf(again) === '3:50', badgeOf(again));
  state.playing = false;
  video.dispatchEvent(new win.Event('ended'));
  t('...and the end brings back YouTube\'s new text, not the first one', badgeOf(again) === '5:01', badgeOf(again));

  // The search results' lockup (webOS 25, 2026-11), as read from the TV: the
  // time in the bottom overlay's badge; a playlist's video count in another
  // badge of the same kind; the title is a yt-core-attributed-string too.
  const addLockup = (id, badge, overlay) => {
    const l = win.document.createElement('yt-lockup-view-model');
    l.tabIndex = 0;
    l.__instance = { props: { data: { contentId: id } } };
    l.innerHTML = '<ytlr-playback-preview><yt-collection-thumbnail-view-model><thumbnail>' +
      `<${overlay}><yt-thumbnail-badge-view-model><yt-badge><yt-core-attributed-string class="badge"></yt-core-attributed-string>` +
      `</yt-badge></yt-thumbnail-badge-view-model></${overlay}></thumbnail></yt-collection-thumbnail-view-model>` +
      '<yt-lockup-metadata-view-model><yt-core-attributed-string class="title">A video</yt-core-attributed-string>' +
      '</yt-lockup-metadata-view-model></ytlr-playback-preview>';
    l.querySelector('.badge').textContent = badge;
    win.document.body.appendChild(l);
    return l;
  };
  const lockupBadge = (l) => l.querySelector('.badge').textContent;
  const searchA = addLockup('ssssssssss1', '7:45', 'yt-thumbnail-bottom-overlay-view-model');
  const searchB = addLockup('ssssssssss2', '4:23', 'yt-thumbnail-bottom-overlay-view-model');
  state.id = 'ssssssssss1';
  state.duration = 465;
  state.playing = true;
  searchA.focus();
  tick(5.5);
  t('search result (lockup): the time counts down (465 - 5.5 s -> 7:39)', lockupBadge(searchA) === '7:39', lockupBadge(searchA));
  t('...its title is untouched', searchA.querySelector('.title').textContent === 'A video');
  searchB.focus();
  t('search result: focus on the next one brings the time back', lockupBadge(searchA) === '7:45', lockupBadge(searchA));
  tick(8);
  t('...and the next one, whose video is not the one playing, is untouched', lockupBadge(searchB) === '4:23', lockupBadge(searchB));
  const playlist = addLockup('pppppppppp1', '17 videó', 'yt-thumbnail-overlay-badge-view-model');
  state.id = 'pppppppppp1';
  playlist.focus();
  tick(8);
  t('search result: a playlist\'s video count stays', lockupBadge(playlist) === '17 videó', lockupBadge(playlist));

  t('no page errors', errors.length === 0, errors.join(' | '));
  win.close();
});
