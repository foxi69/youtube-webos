/**
 * The first home screen that YouTube drew before the userScript came (another
 * account chosen: the page loads from the cache) is asked for once more, so
 * that it goes through the filters (early-browse.js). One still on its way is
 * filtered in place (adblock-test.cjs) and not asked for again.
 *
 * Usage: node bench/early-browse-test.cjs [bundle] [legacy|modern]
 */
const { createReporter, bootPage, wait, UA } = require('./harness.cjs');

const { t, run } = createReporter();
const pageClass = (page) => (page ? 'WEB_PAGE_TYPE_' + page : 'landscape');
const BROWSE = 'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false';

async function reloads({ listed = [BROWSE], pending = false, pages = ['BROWSE'] }) {
  const sent = [];
  const instance = { resolveCommand: (cmd) => { sent.push(cmd); } };
  const { win } = bootPage({
    bodyClass: pageClass(pages[0]),
    url: 'https://www.youtube.com/tv?is_account_switch=1#/',
    userAgent: UA.webos23,
    ignoreNavigation: true,
    consoleErrors: false,
    config: { enableAutoLogin: false, enableSponsorBlock: false, thumbnailQuality: 'off' },
    fetch: () => Promise.reject(new Error('offline')),
    setup: (w) => {
      w._yttv = { resolver: Object.assign(function Resolver() { }, { instance }) };
      w.performance.getEntriesByType = (type) => (type === 'resource' ? listed.map((name) => ({ name })) : []);
      if (pending) w.pendingEarlyBrowse = w.Promise.resolve({ response: { responseContext: {} } });
    }
  });
  await wait(300);
  const counts = [];
  const count = () => counts.push(sent.filter((cmd) => cmd.signalAction && cmd.signalAction.signal === 'SOFT_RELOAD_PAGE').length);
  count();
  for (const page of pages.slice(1)) {
    win.document.body.className = pageClass(page);
    await wait(100);
    count();
  }
  win.close();
  return counts.join();
}

run(async () => {
  t('Home drawn before the script: asked for again, once', await reloads({ pages: ['BROWSE', 'WATCH', 'BROWSE'] }) === '1,1,1');
  t('...not drawn yet: asked for again when it is, once', await reloads({ pages: ['', 'BROWSE', 'BROWSE focused'] }) === '0,1,1');
  t('...a video open meanwhile is left alone, and Home after it, which YouTube asks for itself',
    await reloads({ pages: ['WATCH', 'WATCH focused', 'BROWSE'] }) === '0,0,0');
  t('Home still on its way: filtered in place, not asked for again', await reloads({ pending: true }) === '0');
  t('Home not asked for yet: the hook sees it, nothing is sent', await reloads({ listed: ['https://www.youtube.com/youtubei/v1/guide'] }) === '0');
});
