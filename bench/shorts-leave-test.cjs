/**
 * Shorts, Hidden: a Short that opens all the same is left with YouTube's own
 * back command, once (shorts-leave.js). With Shorts shown, or Ads shown (the
 * filters wait for it), and on every other page nothing is sent.
 *
 * Usage: node bench/shorts-leave-test.cjs [bundle] [legacy|modern]
 */
const { createReporter, bootPage, wait, stepTime, UA } = require('./harness.cjs');

const { t, run } = createReporter();
stepTime();

/** The Backs sent. A page is the type its class has, or [type, address]: YouTube sets the address first and the class in the same step. */
async function backs(cfg, pages, late, start = '#/') {
  const sent = [];
  const instance = { resolveCommand: (cmd) => { sent.push(cmd); } }, own = instance.resolveCommand;
  const yttv = { resolver: Object.assign(function Resolver() { }, { instance }) };
  const { win } = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_BROWSE',
    url: 'https://www.youtube.com/tv' + start,
    userAgent: UA.webos23,
    ignoreNavigation: true,
    consoleErrors: false,
    config: Object.assign({ enableAutoLogin: false, enableSponsorBlock: false, thumbnailQuality: 'off' }, cfg),
    fetch: () => Promise.reject(new Error('offline')),
    setup: (w) => {
      if (!late) w._yttv = yttv;
    }
  });
  await wait(300);
  for (const page of pages) {
    const [type, address] = [].concat(page);
    if (address) win.location.hash = address;
    win.document.body.className = 'WEB_PAGE_TYPE_' + type;
    await wait(150);
  }
  if (late) { // YouTube's commands are there only now
    win._yttv = yttv;
    for (let i = 0; i < 100 && instance.resolveCommand === own; i++) await wait(50);
    if (instance.resolveCommand === own) throw new Error('the commands were not found');
    await wait(100);
  }
  return sent.filter((cmd) => cmd.signalAction && cmd.signalAction.signal === 'HISTORY_BACK').length;
}

const HIDDEN = { enableAdBlock: true, removeGlobalShorts: true };

run(async () => {
  t('Shorts hidden: a Short that opens is left, once', await backs(HIDDEN, ['SHORTS', 'SHORTS focused']) === 1);
  t('...and the next one too', await backs(HIDDEN, ['SHORTS', 'BROWSE', 'SHORTS']) === 2);
  t('...a video and the other pages stay', await backs(HIDDEN, ['WATCH', 'SEARCH', 'BROWSE']) === 0);
  t('Shorts shown: a Short stays', await backs({ enableAdBlock: true, removeGlobalShorts: false }, ['SHORTS']) === 0);
  t('Ads shown: a Short stays, as the Shorts filter waits for it', await backs({ enableAdBlock: false, removeGlobalShorts: true }, ['SHORTS']) === 0);
  t('Commands that come late: the Short still open is left', await backs(HIDDEN, ['SHORTS'], true) === 1);
  t('...one left by hand sends nothing from the next page', await backs(HIDDEN, ['SHORTS', 'BROWSE'], true) === 0);
  t('...and of two visits only the open one counts', await backs(HIDDEN, ['SHORTS', 'BROWSE', 'SHORTS'], true) === 1);

  // On Subscriptions: a Short goes by the page it was opened from. Its own address is Home's.
  const HOME = ['BROWSE', '#/'];
  const SUBS = ['BROWSE', '#/browse?c=FEsubscriptions'];
  const CHANNEL = ['BROWSE', '#/browse?c=UCsome-channel'];
  const SHORT = ['SHORTS', '#/'];
  const kept = Object.assign({ subscriptionsFilters: { removeGlobalShorts: false } }, HIDDEN);
  const only = { enableAdBlock: true, removeGlobalShorts: false, subscriptionsFilters: { removeGlobalShorts: true } };
  // [where the last Short comes from, the pages in turn, whether it goes as elsewhere, the address at the start, more settings]
  for (const [what, pages, elsewhere, start, more] of [
    ['from Home', [HOME, SHORT], true],
    ['from Subscriptions', [SUBS, SHORT], false],
    ['from Subscriptions with more in its address', [['BROWSE', '#/browse?again=1&c=FEsubscriptions&params=abc'], SHORT], false],
    ['from a channel after Subscriptions', [SUBS, CHANNEL, SHORT], true],
    ['from Subscriptions after a channel (its class stays)', [CHANNEL, SUBS, SHORT], false],
    ['from Home after Subscriptions', [SUBS, HOME, SHORT], true],
    ['from a video after Subscriptions', [SUBS, ['WATCH', '#/watch?v=abcdefghijk'], SHORT], true],
    ['from a search after Subscriptions', [SUBS, ['SEARCH', '#/search?q=cats'], SHORT], true],
    ['from Subscriptions, back from a Short of it', [SUBS, SHORT, SUBS, SHORT], false],
    ['from Home, straight from a Short of Subscriptions (the address stays)', [SUBS, SHORT, HOME, SHORT], true],
    ['from Subscriptions, whose address the app started with', [SHORT], false, SUBS[1]],
    ['from Subscriptions as the Start page', [SHORT], false, '#/', { startPage: 'subscriptions' }]
  ]) {
    // The Shorts before the last one can be left too: only what the last one adds counts.
    const last = async (cfg) => {
      const all = Object.assign({}, cfg, more);
      return await backs(all, pages, false, start) - await backs(all, pages.slice(0, -1), false, start);
    };
    const got = [await last(kept), await last(only), await last(HIDDEN), await last(Object.assign({}, kept, { enableAdBlock: false })), await last(Object.assign({}, only, { enableAdBlock: false }))].join();
    t(`A Short ${what}: ${elsewhere ? 'as on the other pages' : 'as on Subscriptions'}`, got === (elsewhere ? '1,0,1,0,0' : '0,1,1,0,0'), got);
  }
});
