/**
 * Shorts, Hidden: a Short that opens all the same is left with YouTube's own
 * back command, once (shorts-leave.js). With Shorts shown, or Ads shown (the
 * filters wait for it), and on every other page nothing is sent.
 *
 * Usage: node bench/shorts-leave-test.cjs [bundle] [legacy|modern]
 */
const { createReporter, bootPage, wait, UA } = require('./harness.cjs');

const { t, run } = createReporter();

async function backs(cfg, pages) {
  const sent = [];
  const { win } = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_BROWSE',
    url: 'https://www.youtube.com/tv#/',
    userAgent: UA.webos23,
    ignoreNavigation: true,
    consoleErrors: false,
    config: Object.assign({ enableAutoLogin: false, enableSponsorBlock: false, thumbnailQuality: 'off' }, cfg),
    fetch: () => Promise.reject(new Error('offline')),
    setup: (w) => {
      w._yttv = {
        resolver: Object.assign(function Resolver() {}, {
          instance: { resolveCommand: (cmd) => { sent.push(cmd); } }
        })
      };
    }
  });
  await wait(300);
  for (const page of pages) {
    win.document.body.className = 'WEB_PAGE_TYPE_' + page;
    await wait(150);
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
});
