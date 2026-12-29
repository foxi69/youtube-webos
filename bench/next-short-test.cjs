/**
 * Next Short by itself (next-short.js), in the bundle: YouTube's own switch for it is put
 * into the answer of each Short, after the entry that turns it off; not once the remote
 * has been left alone for an hour, nor while the settings are open, which turn it off and
 * on again over the Short that plays.
 *
 * Usage: node bench/next-short-test.cjs [bundle] [legacy|modern]
 */
const { mock } = require('node:test');
const { createReporter, flavorFromArgs, bootPage, trustedKey, wait, stepTime, setting } = require('./harness.cjs');

const { modern } = flavorFromArgs();
const { t, run } = createReporter();
stepTime();

const KEY = 'EhFhdXRvbmF2X2Zvcl9yZWVscyCzAigB';
const HOUR = 60 * 60 * 1000;
const UP = 38, DOWN = 40, RED = 403, YELLOW = 405, YELLOW_COPY = 170;
const switched = (value) => ({ entityKey: KEY, type: 'ENTITY_MUTATION_TYPE_REPLACE', payload: { booleanEntity: { key: KEY, value } } });
const LIKES = { entityKey: 'EgstenNXUW1kLUtwYyA-KAE%3D', type: 'ENTITY_MUTATION_TYPE_REPLACE', payload: { likeStatusEntity: { key: 'EgstenNXUW1kLUtwYyA-KAE%3D', likeStatus: 'INDIFFERENT' } } };
const OFF = { entityKey: KEY, type: 'ENTITY_MUTATION_TYPE_DELETE' };
const updates = () => ({ entityBatchUpdate: { mutations: [LIKES, OFF], timestamp: { seconds: '1798468366', nanos: 145862378 } } });
/** A Short's own answer (reel_item_watch), as short as the hook still looks at. */
const item = (more) => Object.assign({
  responseContext: { serviceTrackingParams: [] }, overlay: { reelPlayerOverlayRenderer: { style: 'REEL_PLAYER_OVERLAY_STYLE_SHORTS' } },
  status: 'REEL_ITEM_WATCH_STATUS_SUCCEEDED', loopBehavior: 'REEL_LOOP_BEHAVIOR_UNSPECIFIED', frameworkUpdates: updates()
}, more);

const envs = [];
async function boot(cfg, page = 'SHORTS', opts = {}) {
  const sent = [];
  const instance = { resolveCommand: (cmd) => { sent.push(cmd); } }, own = instance.resolveCommand;
  const yttv = { resolver: Object.assign(function Resolver() { }, { instance }) };
  const { win, doc, errors } = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_' + page,
    inner: '<div id="ytlr-player__player-container-player"><video></video></div>',
    url: 'https://www.youtube.com/tv' + (page === 'WATCH' ? '#/watch?v=abcdefghijk' : '#/'),
    ignoreNavigation: true,
    // No other use of YouTube's answers.
    config: Object.assign({
      enableAdBlock: false, enableTrackingBlock: false, enableAutoLogin: false, enableSponsorBlock: false, enableDeArrow: false,
      enableReturnYouTubeDislike: false, enableLegacyEmojiFix: false, removeUpscaledFormats: false, thumbnailQuality: 'off',
      checkForUpdates: false, showWhatsNew: false
    }, cfg),
    fetch: 'pending',
    setup: (w) => {
      if (!opts.late) w._yttv = yttv;
    }
  });
  // The clock without a key can jump on, as an hour is too long to step through.
  const { now } = win.performance;
  let skipped = 0;
  win.performance.now = () => now.call(win.performance) + skipped;
  await wait(300);
  const env = {
    win, doc, errors,
    skip: (ms) => { skipped += ms; },
    key: (code, init) => trustedKey(win, code, undefined, 'keydown', init),
    read: (answer) => win.JSON.parse(JSON.stringify(answer)),
    /** What came after the two entries of the server's; 'changed' when those are not as they were. */
    added: (answer = item()) => {
      const out = JSON.stringify(env.read(answer).frameworkUpdates.entityBatchUpdate.mutations);
      const was = JSON.stringify([LIKES, OFF]);
      return out === was ? '' : out.indexOf(was.slice(0, -1) + ',') === 0 ? '[' + out.slice(was.length) : 'changed: ' + out;
    },
    settings: async (open) => {
      win.foxtended_showOptionsPanel(open);
      await wait(600); // the first time they cannot be closed for half a second
    },
    page: async (type) => {
      doc.body.className = 'WEB_PAGE_TYPE_' + type;
      await wait(20);
    },
    /** The values sent to YouTube over the open Short since the last look. */
    told: () => sent.splice(0).filter((cmd) => cmd.entityUpdateCommand).map((cmd) => {
      const list = cmd.entityUpdateCommand.entityBatchUpdate.mutations;
      const { value } = list[0].payload.booleanEntity;
      return JSON.stringify(list) === JSON.stringify([switched(value)]) ? String(value) : JSON.stringify(list);
    }).join(),
    /** YouTube's commands are there only now. */
    found: async () => {
      win._yttv = yttv;
      for (let i = 0; i < 100 && instance.resolveCommand === own; i++) await wait(50);
      if (instance.resolveCommand === own) throw new Error('the commands were not found');
      await wait(100);
    }
  };
  envs.push(env);
  return env;
}
const ON = { nextShortAtEnd: true };
const GOES_ON = JSON.stringify([switched(true)]);

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  // ---- The answer of a Short ----
  {
    const env = await boot({});
    env.key(DOWN);
    t(n('off, the default: a Short\'s answer comes out as it went in'), JSON.stringify(env.read(item())) === JSON.stringify(item()), env.added());
    const on = await boot(ON);
    on.key(DOWN);
    t(n('on: one entry more, after the one that turns it off'), on.added() === GOES_ON, on.added());
    const whole = on.read(item());
    whole.frameworkUpdates.entityBatchUpdate.mutations.pop();
    t(n('...and nothing else'), JSON.stringify(whole) === JSON.stringify(item()), JSON.stringify(whole));
  }
  {
    const env = await boot(ON);
    env.key(DOWN);
    const others = {
      'a page': { responseContext: { x: 'x'.repeat(200) }, contents: { tvBrowseRenderer: {} }, frameworkUpdates: updates() },
      'the list of Shorts': { responseContext: { x: 'x'.repeat(200) }, entries: [{ command: { reelWatchEndpoint: { videoId: 'abcdefghijk', overlay: { reelPlayerOverlayRenderer: {} } } } }], frameworkUpdates: updates() },
      'an overlay of another kind': item({ overlay: { other: {} } }),
      'a Short with no updates': item({ frameworkUpdates: undefined }),
      'a Short with updates of another shape': item({ frameworkUpdates: { entityBatchUpdate: { mutations: { 0: LIKES } } } }),
      'a Short with empty updates': item({ frameworkUpdates: { entityBatchUpdate: null } })
    };
    const changed = Object.keys(others).filter((name) => JSON.stringify(env.read(others[name])) !== JSON.stringify(others[name]));
    t(n('on: other answers, and a Short with nowhere to put it, stay as they are'), changed.length === 0 && env.added() === GOES_ON, changed.join());
  }
  {
    // On the Shorts page most filters stay out: it is there before them, and they still run after it.
    const env = await boot(Object.assign({ hideEndcards: true, forceOriginalAudio: true, enableAdBlock: true }, ON), 'BROWSE');
    env.key(DOWN);
    t(n('on, with filters on: a Short opened from Home goes on too'), env.added() === GOES_ON, env.added());
    const bare = env.read(item({ frameworkUpdates: undefined, playabilityStatus: { status: 'OK' }, streamingData: {}, videoDetails: { videoId: 'abcdefghijk' }, endscreen: { endscreenRenderer: {} } }));
    t(n('...one with no updates still goes through the filters'), !bare.endscreen && !!bare.videoDetails, JSON.stringify(bare));
    await env.page('SHORTS');
    const player = env.read(item({ playabilityStatus: { status: 'OK' }, streamingData: {}, videoDetails: { videoId: 'abcdefghijk' }, endscreen: { endscreenRenderer: {} } }));
    t(n('...and an answer of the Shorts page still gets there whole'), player.frameworkUpdates.entityBatchUpdate.mutations.length === 3 && !!player.streamingData, JSON.stringify(player));
    await env.page('WATCH');
    const video = env.read({ responseContext: { x: 'x'.repeat(200) }, playabilityStatus: { status: 'OK' }, videoDetails: { videoId: 'abcdefghijk' }, streamingData: {}, endscreen: { endscreenRenderer: {} } });
    t(n('...and End cards, Hidden still works on a video'), !video.endscreen && !!video.videoDetails, JSON.stringify(video));
  }

  // ---- An hour with no key ----
  {
    const env = await boot(ON);
    env.skip(HOUR - 1000);
    t(n('no key since the start of the app: the next one comes'), env.added() === GOES_ON, env.added());
    env.key(DOWN);
    env.skip(HOUR - 1);
    t(n('1 ms before the hour: the next one comes'), env.added() === GOES_ON, env.added());
    env.skip(1);
    t(n('an hour after the last key: the Short repeats'), env.added() === '', env.added());
    env.skip(24 * HOUR);
    t(n('...and a day after it'), env.added() === '', env.added());
    env.key(DOWN);
    t(n('...the key that opens another Short brings it back'), env.added() === GOES_ON, env.added());
    // The TV's date is set while the app runs: it does not count.
    const { now } = env.win.Date;
    env.win.Date.now = () => now() + 2 * HOUR;
    t(n('the TV\'s date set two hours on: the next one comes'), env.added() === GOES_ON, env.added());
    env.win.Date.now = now;
  }
  {
    // The app keeps the screensaver off with Yellow every 30 s while a Short plays; YouTube sends each back without the app's mark.
    const env = await boot(ON);
    const player = env.doc.getElementById('ytlr-player__player-container-player');
    player.getPlayerState = () => 1;
    let copies = 0;
    env.doc.addEventListener('keydown', (evt) => {
      if (evt.keyCode !== YELLOW || !evt.__foxtendedSynthetic) return;
      copies++;
      env.key(YELLOW_COPY, { isTrusted: false });
    });
    await wait(1000); // the first look at the page counts as use
    env.key(DOWN);
    const pass = async (rounds) => {
      for (let i = 0; i < rounds; i++) {
        mock.timers.tick(30000);
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    await pass(119);
    t(n('the app\'s own Yellow every 30 s, and YouTube\'s copy of it: still within the hour'), copies === 119 && env.added() === GOES_ON, `${copies} copies, ${env.added()}`);
    await pass(1);
    t(n('...are no keys of the viewer\'s: after the hour the Short repeats'), copies === 120 && env.added() === '', `${copies} copies, ${env.added()}`);
    env.key(YELLOW_COPY);
    t(n('...one pressed on the remote is'), env.added() === GOES_ON, env.added());
  }

  // ---- The settings over a Short ----
  {
    const env = await boot(ON);
    env.key(DOWN);
    await env.settings(true);
    t(n('the settings open over a Short: it is told to repeat, once'), env.told() === 'false');
    t(n('...one that opens behind them too'), env.added() === '', env.added());
    await env.settings(false);
    t(n('closed: it goes on again'), env.told() === 'true' && env.added() === GOES_ON, env.added());
    await env.settings(true);
    env.told();
    await env.page('BROWSE');
    await env.settings(false);
    t(n('the Short left behind them: nothing is sent'), env.told() === '');
    t(n('...and the next Short goes on'), env.added() === GOES_ON, env.added());
  }
  {
    const env = await boot({});
    await env.settings(true);
    const row = setting(env.win, 'nextShortAtEnd');
    t(n('its row: off, and what it does'), row.value === 'Off' && row.text === 'At the end of a Short the next one starts. After an hour without a key the Short repeats.', `${row.value}: ${row.text}`);
    row.set(true);
    await wait(20);
    t(n('turned on over a Short: nothing yet'), env.told() === '');
    await env.settings(false);
    t(n('...it obeys as the settings close'), env.told() === 'true');
    await env.settings(true);
    t(n('to turn it off: told as they open'), env.told() === 'false');
    setting(env.win, 'nextShortAtEnd').set(false);
    await env.settings(false);
    t(n('...and nothing as they close'), env.told() === '' && env.added() === '', env.added());
    await env.settings(true);
    await env.settings(false);
    t(n('off: the settings send nothing'), env.told() === '');
  }
  for (const page of ['WATCH', 'BROWSE']) {
    const env = await boot(ON, page);
    await env.settings(true);
    await env.settings(false);
    t(n(`the settings on another page (${page}): nothing is sent`), env.told() === '');
  }
  {
    const env = await boot(ON, 'SHORTS', { late: true });
    await env.settings(true);
    await env.settings(false);
    await env.found();
    t(n('YouTube\'s commands come late: told in the order it happened'), env.told() === 'false,true');
  }

  // ---- The Black screen's Up every half hour ----
  for (const [page, ups] of [['WATCH', 2], ['SHORTS', 0]]) {
    const env = await boot(Object.assign({ shortcut_key_red: 'oled_toggle' }, ON), page);
    let sent = 0;
    env.doc.addEventListener('keydown', (evt) => { if (evt.keyCode === UP && evt.__foxtendedSynthetic) sent++; });
    env.key(RED);
    await wait(20);
    const black = !!env.doc.getElementById('oled-black-overlay');
    mock.timers.tick(31 * 60 * 1000);
    await wait(300);
    t(n(`the Black screen for 31 minutes (${page}): ${ups ? 'two Ups for "Are you still watching?"' : 'no Up, which would go back a Short'}`), black && sent === ups, `${black} ${sent}`);
    env.key(UP);
  }

  const errors = [].concat(...envs.map((env) => env.errors));
  t(n('no page errors'), errors.length === 0, errors.join(' | '));
});
