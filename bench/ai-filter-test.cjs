/**
 * Behaviour tests for learned AI labels, persistence, card badges and removal.
 *
 * Usage: node bench/ai-filter-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, bootPage, wait, stepTime, dispatchTrusted, setting } = require('./harness.cjs');
const BADGE = 'data-foxtended-ai-badge';
// The summary line and the exit code are this test's own (at the end).
const { t, done } = createReporter({ summary: (pass, fail) => `AI filter tests: ${pass} passed, ${fail} failed` });
// The lists of answers keep whole days, which change at noon: none does during the test.
stepTime(Date.UTC(2026, 11, 27, 6));
const wrap = (contents) => ({ contents: { twoColumnWatchNextResults: { results: { results: { contents } } } } });
const aiBody = wrap([{
  videoPrimaryInfoRenderer: {
    badges: [{
      metadataBadgeRenderer: {
        icon: { iconType: 'INFO' }, label: 'AI', accessibilityData: { label: 'AI: Content was made with AI' }
      }
    }]
  }
}]);
const plainBody = wrap([{ videoPrimaryInfoRenderer: {} }]);
function boot(cfg, opts) {
  opts = opts || {};
  let win;
  let NS;
  // opts.fakeClock: the page's Date.now and setTimeout on a clock the test
  // moves (clock.advance), so a timing case depends on no scheduler.
  let clock = null;
  const fakeClock = () => {
    let now = 1e12;
    let seq = 0;
    const timers = new Map();
    win.Date.now = () => now;
    win.setTimeout = (fn, ms) => { timers.set(++seq, { fn, at: now + (ms || 0) }); return seq; };
    win.clearTimeout = (tid) => { timers.delete(tid); };
    clock = {
      now: () => now,
      advance(ms) {
        const end = now + ms;
        for (; ;) {
          let nextId = null;
          for (const [tid, tm] of timers) if (tm.at <= end && (nextId === null || tm.at < timers.get(nextId).at)) nextId = tid;
          if (nextId === null) break;
          const due = timers.get(nextId);
          timers.delete(nextId);
          now = due.at;
          due.fn();
        }
        now = end;
      }
    };
  };
  const requests = [];
  // When each request started (the page's Date.now()), in the order of `requests`.
  const startedAt = [];
  // Every save of the two lists of answers: when, which one, and what.
  const writes = [];
  // opts.held: the ids whose answers wait for release(id), not for a delay.
  const heldAnswers = {};
  const answers = opts.answers || {};
  const FakeXHR = class {
    open(m, u) { this.url = u; }
    setRequestHeader() { }
    getResponseHeader() { return null; }
    addEventListener() { }
    send(body) {
      const id = JSON.parse(body).videoId;
      requests.push(id);
      startedAt.push(win.Date.now());
      const answer = answers[id] || 'plain';
      const delay = opts.delayFor && opts.delayFor[id] !== undefined ? opts.delayFor[id] : (opts.delay || 0);
      const respond = () => {
        if (answer === 'timeout') { this.ontimeout && this.ontimeout(); return; }
        if (answer === 'network') { this.onerror && this.onerror(); return; }
        this.status = typeof answer === 'number' ? answer : answer === '403' || answer === '429' || answer === '500' ? Number(answer) : 200;
        this.responseText = answer === 'invalidjson' ? '<html>' : JSON.stringify(answer === 'ai' ? aiBody : plainBody);
        this.onload && this.onload();
      };
      if (opts.held && opts.held.indexOf(id) !== -1) heldAnswers[id] = respond;
      else setTimeout(respond, delay);
    }
  };
  const release = (id) => { const respond = heldAnswers[id]; delete heldAnswers[id]; if (respond) respond(); };
  // The page of the run the command line names, its XMLHttpRequest the one
  // above.
  bootPage({
    url: 'https://www.youtube.com/tv#/',
    inner: '<div id="root"></div>',
    consoleErrors: false,
    restoreRemove: false,
    xhr: false,
    config: Object.assign({
      enableAdBlock: true, enableTrackingBlock: false, removeGlobalShorts: false,
      removeLiveVideos: false, aiVideos: 'show', removeTopLiveGames: false,
      removeMostRelevant: false,
      hideEndcards: false, enableLegacyEmojiFix: false, enableSponsorBlock: false,
      enableReturnYouTubeDislike: false, thumbnailQuality: 'off'
    }, cfg),
    storage: Object.assign({},
      opts.aiStore !== undefined ? { 'foxtended-ai-videos': opts.aiStore } : null,
      opts.notAiStore !== undefined ? { 'foxtended-not-ai-videos': opts.notAiStore } : null),
    setup(w) {
      win = w;
      if (opts.fakeClock) fakeClock();
      win.XMLHttpRequest = FakeXHR;
      const { setItem } = win.Storage.prototype;
      win.Storage.prototype.setItem = function (key, value) {
        if (/-ai-videos$/.test(key)) writes.push({ at: win.Date.now(), key, value });
        return setItem.call(this, key, value);
      };
      // The page's JSON.stringify as it is before the bundle runs.
      NS = win.JSON.stringify;
    }
  });
  const doc = win.document;
  const makeLockupData = (id, contentType, commandId) => ({
    contentId: id, contentType: contentType || 'LOCKUP_CONTENT_TYPE_VIDEO',
    rendererContext: { commandContext: { onTap: { innertubeCommand: { watchEndpoint: { videoId: commandId || id } } } } }
  });
  const card = (id, tag, data) => {
    const el = doc.createElement(tag || 'ytlr-tile-renderer');
    const payload = data || (tag === 'yt-lockup-view-model'
      ? makeLockupData(id)
      : { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: id } } });
    el.__instance = { props: { data: payload } };
    el.setAttribute('tabindex', '0');
    doc.getElementById('root').appendChild(el);
    return el;
  };
  const wrapperLockup = (id) => {
    const wrapper = doc.createElement('ytlr-playlist-panel-video-wrapper-renderer');
    wrapper.__instance = { props: { data: { primaryRenderer: { lockupViewModel: makeLockupData(id) } } } };
    const inner = doc.createElement('yt-lockup-view-model');
    inner.__instance = { props: { data: makeLockupData(id) } };
    wrapper.appendChild(inner);
    doc.getElementById('root').appendChild(wrapper);
    return { wrapper, inner };
  };
  return { win, doc, NS, requests, startedAt, writes, release, card, wrapperLockup, clock, close: () => win.close() };
}
const id = (n) => 'vid' + String(n).padStart(8, '0');
// How the lists are stored: "id:day", the day an answer runs out, `days` from now.
const entry = (videoId, days) => videoId + ':' + Math.round(Date.now() / 864e5 + days);
const storedIds = (win) => (win.localStorage.getItem('foxtended-ai-videos') || '').split(',')
  .filter((part) => part.indexOf(':') > 0).map((part) => part.slice(0, part.lastIndexOf(':')));
const watchBadge = (win, el) => {
  const observed = { added: false };
  const observer = new win.MutationObserver((mutations) => {
    for (let i = 0; i < mutations.length; i++) {
      if (mutations[i].attributeName === BADGE && mutations[i].oldValue === null) observed.added = true;
    }
  });
  observer.observe(el, { attributes: true, attributeFilter: [BADGE], attributeOldValue: true });
  return { observed, stop: () => observer.disconnect() };
};
const lockup = (videoId, contentType) => ({
  lockupViewModel: {
    contentType: contentType || 'LOCKUP_CONTENT_TYPE_VIDEO', contentId: videoId,
    rendererContext: { commandContext: { onTap: { innertubeCommand: { watchEndpoint: { videoId } } } } }
  }
});
const tile = (videoId, contentType) => ({
  tileRenderer: {
    contentType: contentType || 'TILE_CONTENT_TYPE_VIDEO',
    onSelectCommand: { watchEndpoint: { videoId } }
  }
});
function responseFor(surface, items) {
  const shelf = { shelfRenderer: { content: { horizontalListRenderer: { items } } } };
  const root = { responseContext: { pad: 'z'.repeat(600) } };
  if (surface === 'HOME') root.contents = { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: { sectionListRenderer: { contents: [shelf] } } } } } };
  else if (surface === 'SEARCH') root.contents = { sectionListRenderer: { contents: [shelf] } };
  else if (surface === 'CONTINUATION') root.continuationContents = { gridContinuation: { items } };
  else root.contents = { tvBrowseRenderer: { content: { tvSecondaryNavRenderer: { sections: [{ tvSecondaryNavSectionRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [shelf] } } } }] } }] } } } };
  return root;
}
function resultItems(win, out, surface) {
  if (surface === 'HOME') return out.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items;
  if (surface === 'SEARCH') return out.contents.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items;
  if (surface === 'CONTINUATION') return out.continuationContents.gridContinuation.items;
  return out.contents.tvBrowseRenderer.content.tvSecondaryNavRenderer.sections[0].tvSecondaryNavSectionRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items;
}

(async () => {
  // Disabled mode must not query the label service.
  {
    const h = boot({}, { answers: { [id(20)]: 'ai' } });
    const card = h.card(id(20));
    await wait(300);
    t('off: no lookups or badges when both options are off', h.requests.length === 0 && !card.hasAttribute(BADGE));
    h.close();
  }

  // A late answer for a recycled component must never badge its new video.
  {
    const h = boot({ aiVideos: 'mark' }, { delay: 180, answers: { [id(21)]: 'ai' } });
    const card = h.card(id(21));
    await wait(80);
    const watch = watchBadge(h.win, card);
    card.__instance.props.data = { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: id(22) } } };
    await wait(450);
    t('stale answer: recycled card is never badged, even briefly', !watch.observed.added && !card.hasAttribute(BADGE));
    watch.stop();
    h.close();
  }

  // Only video renderer kinds are looked up; collection commands may point at an AI first video.
  {
    const answers = {};
    const h = boot({ aiVideos: 'mark' }, { answers });
    const musicId = id(23), shortId = id(24), reelId = id(25), playlistId = id(26), mixId = id(27), channelId = id(28), tilePlaylistId = id(29);
    [musicId, shortId, reelId].forEach((videoId) => { answers[videoId] = 'ai'; });
    const music = h.card(musicId, 'yt-lockup-view-model');
    music.__instance.props.data.contentType = 'LOCKUP_CONTENT_TYPE_MUSIC';
    const short = h.card(shortId, 'yt-lockup-view-model');
    short.__instance.props.data.contentType = 'LOCKUP_CONTENT_TYPE_SHORT';
    const reel = h.card(reelId, 'ytlr-tile-renderer', { contentType: 'TILE_CONTENT_TYPE_SHORT', onSelectCommand: { reelWatchEndpoint: { videoId: reelId } } });
    const playlist = h.card(playlistId, 'yt-lockup-view-model');
    playlist.__instance.props.data.contentType = 'LOCKUP_CONTENT_TYPE_PLAYLIST';
    playlist.__instance.props.data.rendererContext.commandContext.onTap.innertubeCommand.watchEndpoint.videoId = musicId;
    const mix = h.card(mixId, 'yt-lockup-view-model');
    mix.__instance.props.data.contentType = 'LOCKUP_CONTENT_TYPE_MIX';
    mix.__instance.props.data.rendererContext.commandContext.onTap.innertubeCommand.watchEndpoint.videoId = musicId;
    const channel = h.card(channelId, 'yt-lockup-view-model');
    channel.__instance.props.data.contentType = 'LOCKUP_CONTENT_TYPE_CHANNEL';
    channel.__instance.props.data.rendererContext.commandContext.onTap.innertubeCommand.watchEndpoint.videoId = musicId;
    const tilePlaylist = h.card(tilePlaylistId, 'ytlr-tile-renderer', { contentType: 'TILE_CONTENT_TYPE_PLAYLIST', onSelectCommand: { watchEndpoint: { videoId: musicId } } });
    const tileMix = h.card(id(31), 'ytlr-tile-renderer', { contentType: 'TILE_CONTENT_TYPE_MIX', onSelectCommand: { watchEndpoint: { videoId: musicId } } });
    const tileChannel = h.card(id(32), 'ytlr-tile-renderer', { contentType: 'TILE_CONTENT_TYPE_CHANNEL', onSelectCommand: { watchEndpoint: { videoId: musicId } } });
    await wait(800);
    t('kinds: MUSIC and SHORT lockups plus reel tile receive badges', music.hasAttribute(BADGE) && short.hasAttribute(BADGE) && reel.hasAttribute(BADGE));
    t('kinds: playlist/mix/channel lockups and playlist tile are not queried or badged',
      !playlist.hasAttribute(BADGE) && !mix.hasAttribute(BADGE) && !channel.hasAttribute(BADGE) &&
      !tilePlaylist.hasAttribute(BADGE) && !tileMix.hasAttribute(BADGE) && !tileChannel.hasAttribute(BADGE) &&
      [playlistId, mixId, channelId, tilePlaylistId, id(31), id(32)].every((videoId) => h.requests.indexOf(videoId) === -1));
    h.close();
  }

  // Duplicate cards and wrapper ownership share one request.
  {
    const h = boot({ aiVideos: 'mark' }, { answers: { [id(30)]: 'ai' } });
    const tileCard = h.card(id(30));
    const lockupCard = h.card(id(30), 'yt-lockup-view-model');
    const wrapped = h.wrapperLockup(id(30));
    await wait(700);
    t('duplicates: one lookup marks each card owner, including the wrapper once',
      h.requests.filter((videoId) => videoId === id(30)).length === 1 &&
      tileCard.hasAttribute(BADGE) && lockupCard.hasAttribute(BADGE) && wrapped.wrapper.hasAttribute(BADGE) && !wrapped.inner.hasAttribute(BADGE));
    h.close();
  }

  // Errors never count as a negative or positive AI classification.
  {
    const failures = ['403', '429', '500', 'invalidjson', 'timeout', 'network'];
    const answers = {};
    const cards = [];
    const h = boot({ aiVideos: 'mark' }, { answers });
    for (let i = 0; i < failures.length; i++) {
      const videoId = id(40 + i);
      answers[videoId] = failures[i];
      cards.push(h.card(videoId));
    }
    await wait(900);
    t('failures: HTTP, invalid JSON, timeout and network errors leave cards unbadged and IDs unstored',
      cards.every((card) => !card.hasAttribute(BADGE)) && failures.every((_, i) => storedIds(h.win).indexOf(id(40 + i)) === -1));
    h.close();
  }

  // Switching from Mark to Show restores prior badges and prevents a late pending answer from adding one.
  {
    const h = boot({ aiVideos: 'mark' }, {
      answers: { [id(50)]: 'ai', [id(51)]: 'ai' }, delayFor: { [id(50)]: 0, [id(51)]: 400 }
    });
    const existing = h.card(id(50));
    const pending = h.card(id(51));
    await wait(150);
    const watch = watchBadge(h.win, pending);
    t('toggle setup: first AI card is already badged while second lookup is pending', existing.hasAttribute(BADGE) && !pending.hasAttribute(BADGE));
    const row = setting(h.win, 'aiVideos');
    row.pick('Shown');
    await wait(500);
    t('toggle off: existing badge removed and late AI reply never badges pending card',
      !existing.hasAttribute(BADGE) && !pending.hasAttribute(BADGE) && !watch.observed.added,
      JSON.stringify({ existing: existing.getAttribute(BADGE), pending: pending.getAttribute(BADGE), added: watch.observed.added, mode: row.value }));
    watch.stop();
    h.close();
  }

  // Badge work must not affect video playback or navigation.
  {
    const h = boot({ aiVideos: 'mark' }, { answers: { [id(60)]: 'ai' } });
    const card = h.card(id(60));
    const video = h.doc.createElement('video');
    video.src = 'blob:https://www.youtube.com/playing';
    h.doc.body.appendChild(video);
    let pauses = 0;
    video.pause = () => { pauses++; };
    const href = h.win.location.href;
    await wait(700);
    t('player: video playback and location are untouched', video.getAttribute('src') === 'blob:https://www.youtube.com/playing' && pauses === 0 && h.win.location.href === href && card.hasAttribute(BADGE));
    h.close();
  }

  // Static cards need a containing block; positioned cards preserve the empty attribute value.
  {
    const h = boot({ aiVideos: 'mark' }, { answers: { [id(70)]: 'ai', [id(71)]: 'ai' } });
    const staticCard = h.card(id(70));
    staticCard.style.position = 'static';
    const positionedCard = h.card(id(71));
    positionedCard.style.position = 'absolute';
    await wait(700);
    t('badge positioning: static card gets static value and positioned card gets empty value',
      staticCard.getAttribute(BADGE) === 'static' && positionedCard.getAttribute(BADGE) === '',
      JSON.stringify({ staticValue: staticCard.getAttribute(BADGE), staticComputed: h.win.getComputedStyle(staticCard).position, positionedValue: positionedCard.getAttribute(BADGE), positionedComputed: h.win.getComputedStyle(positionedCard).position }));
    h.close();
  }

  {
    const learned = id(9), unknown = id(10), expired = id(11);
    const store = entry(learned, 1) + ',' + entry(expired, -1);
    const cases = [
      ['HOME', [lockup(learned), tile(learned), tile(unknown), tile(expired), lockup(learned, 'LOCKUP_CONTENT_TYPE_PLAYLIST'), lockup(learned, 'LOCKUP_CONTENT_TYPE_MIX'), tile(learned, 'TILE_CONTENT_TYPE_PLAYLIST'), tile(learned, 'TILE_CONTENT_TYPE_MIX'), { lockupViewModel: { contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', contentId: unknown, rendererContext: { commandContext: { onTap: { innertubeCommand: { watchEndpoint: { videoId: learned } } } } } } }]],
      ['SEARCH', [lockup(learned), tile(unknown)]],
      ['CONTINUATION', [tile(learned), lockup(unknown)]],
      ['BROWSE_TABS', [lockup(learned), tile(unknown)]]
    ];
    for (let c = 0; c < cases.length; c++) {
      const surface = cases[c][0];
      const h = boot({ aiVideos: 'remove' }, { aiStore: store });
      const out = h.win.JSON.parse(h.NS(responseFor(surface, cases[c][1])));
      const actual = resultItems(h.win, out, surface);
      const expectedLength = surface === 'HOME' ? 7 : 1;
      t('JSON ' + surface + ': removes learned video ids and keeps non-video/unknown/expired items', actual.length === expectedLength, 'items: ' + actual.length);
      h.close();
    }
    for (const cfg of [{ aiVideos: 'show' }, { aiVideos: 'remove', enableAdBlock: false }]) {
      const h = boot(cfg, { aiStore: store });
      const out = h.win.JSON.parse(h.NS(responseFor('CONTINUATION', [tile(learned)])));
      t('JSON removal disabled by option or Ad Blocking', resultItems(h.win, out, 'CONTINUATION').length === 1);
      h.close();
    }
  }

  // First encounter learns and marks; the persisted result is available after restart.
  {
    const h = boot({ aiVideos: 'remove' }, { answers: { [id(1)]: 'ai' } });
    const ai = h.card(id(1));
    const plain = h.card(id(2));
    await wait(700);
    t('first encounter: confirmed AI card receives badge', ai.hasAttribute(BADGE));
    t('first encounter: card remains visible while label is learned', h.win.getComputedStyle(ai).display !== 'none');
    t('first encounter: ordinary card remains unmarked', !plain.hasAttribute(BADGE));
    await wait(3000);
    const saved = h.win.localStorage.getItem('foxtended-ai-videos');
    t('first encounter: confirmed id persisted, for 30 days', saved === entry(id(1), 30), saved);
    h.close();

    const h2 = boot({ aiVideos: 'remove' }, { aiStore: saved });
    const response = responseFor('HOME', [lockup(id(1))]);
    const out = h2.win.JSON.parse(h2.NS(response));
    const sections = out.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents;
    t('second encounter: stored id filters before render', sections.length === 0);
    h2.close();
  }

  {
    const h = boot({ enableAdBlock: false, aiVideos: 'mark' }, {
      aiStore: entry(id(5), 1),
      answers: { [id(6)]: 'ai' }
    });
    const card = h.card(id(6));
    const out = h.win.JSON.parse(h.NS(responseFor('CONTINUATION', [tile(id(5))])));
    await wait(3700);
    t('Mark mode: badge works without Ad Blocking', card.hasAttribute(BADGE));
    t('Mark mode: AI result persists learned id', storedIds(h.win).indexOf(id(6)) !== -1);
    t('Mark mode: badges do not remove learned JSON items', resultItems(h.win, out, 'CONTINUATION').length === 1);
    h.close();
  }

  {
    const h = boot({ aiVideos: 'mark' }, { delay: 150, answers: { [id(7)]: 'ai' } });
    const card = h.card(id(7));
    await wait(80);
    card.__instance.props.data = { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: id(8) } } };
    await wait(3500);
    t('stale confirmed result: ID is learned after the rendered card is recycled', storedIds(h.win).indexOf(id(7)) !== -1);
    h.close();
  }

  // Unconfirmed results and corrupt storage are safe; "not AI" retracts a learned id.
  {
    // The form of versions before this one is no answer either.
    const older = JSON.stringify([{ id: id(33), expiresAt: Date.now() + 25 * 864e5 }]);
    const h = boot({ aiVideos: 'mark' }, {
      aiStore: ['{broken', ':99999', id(34) + ':soon', older, entry(id(35), 400), entry(id(36), 30)].join(), answers: { [id(35)]: 'ai' }
    });
    const cards = [3, 33, 34, 35, 36].map((n) => h.card(id(n)));
    await wait(3700);
    const badged = cards.map((c) => c.hasAttribute(BADGE)).join();
    t('corrupt storage: what cannot be read is asked about, the rest is known', h.requests.join() === [3, 33, 34, 35].map(id).join() &&
      badged === 'false,false,false,true,true', h.requests.join() + ' ' + badged);
    const saved = h.win.localStorage.getItem('foxtended-ai-videos');
    t('...and only what is known is saved again', saved === entry(id(36), 30) + ',' + entry(id(35), 30), saved);
    h.close();
  }
  {
    const h = boot({ aiVideos: 'remove' }, { aiStore: entry(id(4), -1) });
    const response = {
      responseContext: { pad: 'z'.repeat(600) }, continuationContents: {
        gridContinuation: {
          items: [
            { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: id(4) } } } }
          ]
        }
      }
    };
    const out = h.win.JSON.parse(h.NS(response));
    t('expired id: kept in continuation', out.continuationContents.gridContinuation.items.length === 1);
    h.close();
  }

  {
    const h = boot({ aiVideos: 'mark' }, {
      aiStore: entry(id(5), 1),
      answers: { [id(5)]: 'plain' }
    });
    h.card(id(5));
    await wait(3800);
    t('not AI result: removes previously learned id', h.win.localStorage.getItem('foxtended-ai-videos') === '', h.win.localStorage.getItem('foxtended-ai-videos'));
    h.close();
  }

  // A video known as AI has its badge at every start without a request, and is
  // asked about again a week after its answer: a label can be taken away.
  {
    const h = boot({ aiVideos: 'mark' }, {
      aiStore: [entry(id(33), 22), entry(id(34), 30), entry(id(35), 24), entry(id(36), 22)].join(),
      answers: { [id(33)]: 'ai', [id(34)]: 'plain', [id(35)]: 'plain', [id(36)]: 'plain' }
    });
    const cards = [33, 34, 35, 36].map((n) => h.card(id(n)));
    await wait(3700);
    const badged = cards.map((c) => c.hasAttribute(BADGE)).join();
    t('known as AI: the badge without a request for a week, then asked again', h.requests.join() === [33, 36].map(id).join() &&
      badged === 'true,true,true,false', h.requests.join() + ' ' + badged);
    const saved = h.win.localStorage.getItem('foxtended-ai-videos');
    t('...confirmed: 30 days from then, the newest of the list; taken away: gone', saved === [entry(id(34), 30), entry(id(35), 24), entry(id(33), 30)].join(), saved);
    h.close();
  }

  // The answers of a screen are saved together, 3 s after the first.
  {
    const h = boot({ aiVideos: 'mark' }, { answers: { [id(37)]: 'ai', [id(38)]: 'ai' }, delayFor: { [id(38)]: 1000 } });
    h.card(id(37)); h.card(id(38));
    await wait(6000);
    const got = h.writes.map((write) => (write.at - h.startedAt[0]) + ' ' + write.key + ' ' + write.value).join(' / ');
    t('two answers a second apart: one save, 3 s after the first', got === '3000 foxtended-ai-videos ' + entry(id(37), 30) + ',' + entry(id(38), 30), got);
    h.close();
  }

  // Persistence shape is bounded and TTLs are refreshed at confirmation.
  {
    const entries = [];
    for (let i = 0; i < 2001; i++) entries.push(entry('saved' + i, 30));
    const h = boot({ aiVideos: 'remove' }, { aiStore: entries.join(), answers: { [id(999)]: 'ai' } });
    h.card(id(999));
    await wait(3700);
    const valid = storedIds(h.win);
    t('store cap: 2000 ids retained, the oldest evicted', valid.length === 2000 && valid[0] === 'saved2' && valid[1999] === id(999),
      valid.length + ' ' + valid[0] + ' ' + valid[1999]);
    h.close();
  }

  // Waits until `check()` holds, at most `ms`; resolves with whether it did.
  const until = async (check, ms) => {
    const end = Date.now() + ms;
    while (!check()) {
      if (Date.now() > end) return false;
      await wait(10);
    }
    return true;
  };
  // A page booted with fakeClock: its clock moved `ms` in five steps, with
  // the promise jobs and observers between them run, so what a step starts
  // (a sweep, a lookup) has happened before the next step.
  const settleClock = async (h, ms) => {
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setImmediate(r));
      h.clock.advance(ms / 5);
    }
    await new Promise((r) => setImmediate(r));
  };

  // "No AI label" is remembered for a week, so the same videos are not asked
  // about again at every start of the app.
  {
    const h = boot({ aiVideos: 'mark' }, { answers: { [id(20)]: 'plain', [id(21)]: 'ai' } });
    h.card(id(20));
    h.card(id(21));
    // The store writes 3 s after the last answer.
    await until(() => (h.win.localStorage.getItem('foxtended-not-ai-videos') || '').indexOf(id(20) + ':') !== -1, 10000);
    const saved = h.win.localStorage.getItem('foxtended-not-ai-videos') || '';
    t('not AI result: remembered', saved.indexOf(id(20) + ':') === 0, saved);
    t('AI result: not among the remembered "not AI"', saved.indexOf(id(21)) === -1, saved);
    h.close();

    const h2 = boot({ aiVideos: 'mark' }, { notAiStore: saved, answers: { [id(20)]: 'ai' } });
    const again = h2.card(id(20));
    h2.card(id(22));
    await wait(400);
    t('a remembered "not AI" video is not asked about again', h2.requests.indexOf(id(20)) === -1 && h2.requests.indexOf(id(22)) !== -1, h2.requests.join(','));
    t('a remembered "not AI" video gets no badge', !again.hasAttribute(BADGE));
    h2.close();

    // Run out, far in the future (a clock set back), or not a day at all: asked again.
    const today = Math.round(Date.now() / 864e5);
    const stale = [id(30) + ':' + (today - 1), id(31) + ':' + (today + 400), id(32) + ':x'].join(',');
    const h3 = boot({ aiVideos: 'mark' }, { notAiStore: stale });
    h3.card(id(30)); h3.card(id(31)); h3.card(id(32));
    await wait(400);
    t('an entry that ran out, or is not to be trusted, is asked about again',
      [30, 31, 32].every((n) => h3.requests.indexOf(id(n)) !== -1), h3.requests.join(','));
    h3.close();
  }

  // No lookups while the arrow keys move: they start once the remote is quiet.
  {
    // On the page's own clock, moved by the test (see the case below).
    const h = boot({ aiVideos: 'mark' }, { fakeClock: true });
    await settleClock(h, 500);
    const keyAt = h.clock.now();
    dispatchTrusted(h.doc.body, new h.win.KeyboardEvent('keydown', { keyCode: 40, bubbles: true }));
    h.card(id(40));
    // Just short of the pause's end: nothing yet.
    await settleClock(h, 345);
    const held = h.requests.indexOf(id(40)) === -1;
    // Past it: the lookup starts.
    await settleClock(h, 100);
    const offsets = h.startedAt.map((at) => at - keyAt);
    t('no lookup right after an arrow key, one once it is quiet', held && offsets.length === 1 && offsets[0] >= 350,
      `held=${held} started at ${offsets.join(', ')} ms from the key`);
    h.close();
  }

  // A second arrow key within the pause starts it again for the lookups
  // already queued: the first key's timer must not let them go 350 ms after
  // the first key.
  {
    // On the page's own clock, moved by the test: no scheduler delay can
    // make it pass or fail.
    const h = boot({ aiVideos: 'mark' }, { held: [id(45), id(46)], fakeClock: true });
    const settle = (ms) => settleClock(h, ms);
    for (let n = 45; n < 49; n++) h.card(id(n));
    await settle(500);
    const started = h.requests.length === 2;
    const key = () => dispatchTrusted(h.doc.body, new h.win.KeyboardEvent('keydown', { keyCode: 40, bubbles: true }));
    key();
    h.release(id(45));
    h.release(id(46));
    await settle(200);
    const secondAt = h.clock.now();
    key();
    // Past the first key's deadline (+350), short of the second's.
    await settle(300);
    const heldPastFirst = h.requests.length === 2;
    // Past the second key's deadline.
    await settle(100);
    const offsets = h.startedAt.slice(2).map((at) => at - secondAt);
    t('a second arrow key within the pause holds the queued lookups again',
      started && heldPastFirst && offsets.length === 2 && offsets.every((ms) => ms >= 350),
      `started=${started} heldPastFirst=${heldPastFirst} lookups at ${offsets.join(', ')} ms from the second key`);
    h.close();
  }

  // Lookups already queued wait for the remote too: two run at a time, and
  // the third and fourth do not start while the arrows move.
  {
    // The first two answer only when let go, so the other two cannot start
    // before the key; on the page's own clock, moved by the test.
    const h = boot({ aiVideos: 'mark' }, { held: [id(50), id(51)], fakeClock: true });
    for (let n = 50; n < 54; n++) h.card(id(n));
    // The sweep has queued all four, two are running.
    await settleClock(h, 500);
    const started = h.requests.length === 2;
    const keyAt = h.clock.now();
    dispatchTrusted(h.doc.body, new h.win.KeyboardEvent('keydown', { keyCode: 39, bubbles: true }));
    // The two running answer now, while the remote is still moving.
    h.release(id(50));
    h.release(id(51));
    // Just short of the pause's end: the third and fourth still wait.
    await settleClock(h, 345);
    const held = h.requests.length === 2;
    await settleClock(h, 100);
    // The third and fourth: the first two were running before the key.
    const offsets = h.startedAt.slice(2).map((at) => at - keyAt);
    t('queued lookups wait while the arrows move, and start once the remote is quiet',
      started && held && offsets.length === 2 && offsets.every((ms) => ms >= 350),
      `started=${started} held=${held} started at ${offsets.join(', ')} ms from the key`);
    h.close();
  }

  done();
})().catch((e) => { console.error(e); process.exit(1); });
