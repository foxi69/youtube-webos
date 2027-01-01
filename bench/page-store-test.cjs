/**
 * YouTube keeps a page it loaded for 20 minutes and shows it again without
 * asking, so a filter switched on in the settings did nothing on the pages
 * already loaded. When the settings close with another set of filters, that
 * store is emptied and a page that lists videos is loaded again
 * (page-store.js), as with the key for Reload the page; a channel blocked with
 * the long-press menu empties it too.
 *
 *   node bench/page-store-test.cjs <bundle> [legacy|modern]
 */
const { createReporter, flavorFromArgs, bootPage, dispatchTrusted, wait, until, stepTime, setting } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const { t, run } = createReporter();
stepTime();
const EMPTIED = 'clearAllBrowseIds,clearAllSearchIds,clearAllWatchNextIds';
const RELOADED = EMPTIED + ',SOFT_RELOAD_PAGE';

async function boot({ page = 'BROWSE', hash = '#/', config, resolver = true } = {}) {
  const sent = [];
  const { win, errors } = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_' + page,
    inner: '\n    <div id="ytlr-player__player-container-player"><video></video></div>',
    url: 'https://www.youtube.com/tv' + hash,
    ignoreNavigation: true,
    consoleErrors: false,
    config: Object.assign({
      enableAutoLogin: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false, enableDeArrow: false,
      thumbnailQuality: 'eager', checkForUpdates: false, showWhatsNew: false, extendLongPressMenu: true,
      shortcut_key_blue: 'refresh_page'
    }, config),
    fetch: 'pending',
    setup: (w) => {
      if (resolver) w._yttv = { resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand: (cmd) => { sent.push(cmd); } } }) };
    }
  });
  await wait(300);
  const names = () => sent.splice(0).map((cmd) => (cmd.clearPersistentCacheAction ? Object.keys(cmd.clearPersistentCacheAction).join('+')
    : cmd.signalAction ? cmd.signalAction.signal : cmd.searchEndpoint ? 'search:' + cmd.searchEndpoint.query : '')).filter(Boolean).join();
  names();
  /** What is sent once the settings are closed, with `change` made in them. */
  const after = async (change) => {
    win.foxtended_showOptionsPanel(true);
    change();
    await wait(600); // the settings do not close in their first half second
    const open = names();
    win.foxtended_showOptionsPanel(false);
    await wait(50);
    return (open ? 'while open: ' + open + ' then ' : '') + names();
  };
  /** What the key for Reload the page sends (Blue: the number keys type on a search page). */
  const reload = async () => {
    dispatchTrusted(win.document.body, new win.KeyboardEvent('keydown', { keyCode: 406, bubbles: true }));
    await wait(50);
    return names();
  };
  return { win, errors, names, after, reload };
}

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;
  {
    const env = await boot();
    const { win, after } = env;
    let sent = await after(() => {});
    t(n('settings opened and closed: nothing is loaded again'), sent === '', sent);
    sent = await after(() => setting(win, 'removeGlobalShorts').click());
    t(n('Shorts switched on Home: the kept pages go, Home is loaded again once the settings close'), sent === RELOADED, sent);
    sent = await after(() => {});
    t(n('...once'), sent === '', sent);
    sent = await after(() => { setting(win, 'removeGlobalShorts').click(); setting(win, 'removeGlobalShorts').click(); });
    t(n('switched there and back: nothing'), sent === '', sent);
    sent = await after(() => { setting(win, 'hideEndcards').click(); setting(win, 'hideLiveChat').click(); setting(win, 'forceQuality').step(); setting(win, 'seekStep').step(); });
    t(n('settings of the player: nothing'), sent === '', sent);
    sent = await after(() => setting(win, 'thumbnailQuality').step());
    t(n('Sharper thumbnails from Fast to Smooth: loaded again'), sent === RELOADED && setting(win, 'thumbnailQuality').value === 'Smooth', sent);
    sent = await after(() => setting(win, 'enableDeArrow').click());
    t(n('DeArrow: loaded again'), sent === RELOADED, sent);
    for (const key of ['searchUploadDate', 'searchDuration', 'searchType', 'searchFeature']) {
      sent = await after(() => setting(win, key).step());
      t(n(`${key}: loaded again`), sent === RELOADED, sent);
    }
    for (const key of ['keepFocusedRowSize', 'playlistPreviews', 'previewsOpenVideo']) {
      sent = await after(() => setting(win, key).click());
      t(n(`${key}: loaded again`), sent === RELOADED, sent);
    }
    sent = await env.reload();
    t(n('the key for Reload the page: loaded again'), sent === RELOADED, sent);
    t(n('no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
  {
    // A preview that opens its video goes on as it is, or loads again at the best quality: its tile says which.
    const env = await boot({ config: { previewsOpenVideo: true } });
    const sent = await env.after(() => setting(env.win, 'forceQuality').step());
    t(n('Best quality with previews that open their video: loaded again'), sent === RELOADED, sent);
  }
  {
    const env = await boot({ page: 'WATCH', hash: '#/watch?v=abcdefghijk' });
    const sent = await env.after(() => setting(env.win, 'removeGlobalShorts').click());
    t(n('over a video: the kept pages go, and the video is left alone'), sent === EMPTIED, sent);
  }
  {
    // YouTube's own reload does nothing on a search (webOS 26, 2026-12-22).
    const env = await boot({ page: 'SEARCH', hash: '#/search?q=tom%20%26%20jerry%20100%25' });
    const AGAIN = EMPTIED + ',search:tom & jerry 100%';
    let sent = await env.after(() => setting(env.win, 'searchUploadDate').step());
    t(n('on a search: the same search is made again'), sent === AGAIN, sent);
    sent = await env.reload();
    t(n('...with the key for Reload the page too'), sent === AGAIN, sent);
  }
  {
    const env = await boot({ page: 'SEARCH', hash: '#/search?' });
    const sent = await env.reload();
    t(n('the search page with nothing searched yet: no search'), sent === RELOADED && env.errors.length === 0, sent);
  }
  {
    // The channel blocked with OK held on a video: the page stays where it is.
    const env = await boot();
    const block = { playlistEditEndpoint: { foxtendedAction: { action: 'blockChannel', params: { name: 'Some Channel' } } } };
    env.win._yttv.resolver.instance.resolveCommand(block);
    await wait(50);
    const sent = env.names();
    t(n('a channel blocked from the long-press menu: the kept pages go, this one stays'), sent === EMPTIED, sent);
    env.win._yttv.resolver.instance.resolveCommand(block);
    await wait(50);
    t(n('...blocked already: nothing'), env.names() === '');
  }
  // The command resolver comes late, with a video opened by then.
  for (const page of ['BROWSE', 'WATCH', 'SHORTS']) {
    const env = await boot({ resolver: false });
    const sent = await env.reload();
    env.win.document.body.className = 'WEB_PAGE_TYPE_' + page;
    const late = [];
    env.win._yttv = { resolver: Object.assign(function Resolver() { }, { instance: { resolveCommand: (cmd) => { late.push(cmd); } } }) };
    await until(() => late.length > 0, 3000);
    await wait(20);
    const reloads = late.filter((cmd) => cmd.signalAction && cmd.signalAction.signal === 'SOFT_RELOAD_PAGE').length;
    const emptied = late.filter((cmd) => cmd.clearPersistentCacheAction).map((cmd) => Object.keys(cmd.clearPersistentCacheAction)[0]).join();
    t(n(`the key for Reload the page before YouTube is ready, then ${page === 'BROWSE' ? 'still Home: loaded again' : 'a video (' + page + '): that one is left alone'}`),
      sent === '' && emptied === EMPTIED && reloads === (page === 'BROWSE' ? 1 : 0), JSON.stringify(late));
  }
  {
    const env = await boot({ resolver: false });
    const sent = await env.after(() => setting(env.win, 'removeGlobalShorts').click());
    t(n('YouTube\'s command resolver not found: nothing, and no page errors'), sent === '' && env.errors.length === 0, env.errors.join(' | '));
  }
});
