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

async function backs(cfg, pages, late) {
  const sent = [];
  const instance = { resolveCommand: (cmd) => { sent.push(cmd); } }, own = instance.resolveCommand;
  const yttv = { resolver: Object.assign(function Resolver() { }, { instance }) };
  const { win } = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_BROWSE',
    url: 'https://www.youtube.com/tv#/',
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
    win.document.body.className = 'WEB_PAGE_TYPE_' + page;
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
});
