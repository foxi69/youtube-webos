/**
 * SponsorBlock over a video's life, in the bundle: "Periodically Check for New
 * Segments" (new segments picked up while playing, the back-off while there
 * are none or the servers fail, nothing fetched while paused, Skip Segments
 * Once kept across a change), the <video> mounting late or replaced by
 * YouTube, and the handler going away (another video, SponsorBlock switched
 * off): its marks, list and badge gone, its own mute undone, nothing skipped.
 * sponsorblock-skip-test covers the skip and sponsorblock-bar-test the bar;
 * none of this ran in a test before.
 *
 *   node bench/sponsorblock-lifecycle-test.cjs <bundle> [legacy|modern]
 *
 * The refresh timers (5 to 30 minutes) are held, not run: the test reads
 * their delays and fires them itself. The <video> and the API are faked as in
 * sponsorblock-skip-test.
 */
const { createReporter, flavorFromArgs, wait, stepTime, trustedKey } = require('./harness.cjs');
const { VIDEO_ID, OTHER_ID, BAR_MULTI, seg, bootSponsorBlock } = require('./sponsorblock-fixtures.cjs');

// `modern`: the bundle, in a Chrome 87 environment
// with a webOS 23 user agent, instead of a Chrome 38 one.
const { modern } = flavorFromArgs();

const MIN = 60 * 1000;
const REFRESH_DELAYS = [5, 10, 15, 20, 30].map((m) => m * MIN);

const { t, run } = createReporter();
stepTime();

/**
 * The bundle on a watch page (sponsorblock-fixtures.cjs), with Periodically
 * Check for New Segments on. net.segments is what the API answers for this
 * video (net.other for OTHER_ID), net.status what both servers answer.
 * opts.noVideo: the <video> is not in the page yet.
 *
 * The refresh's timers are held for the test to fire.
 */
async function boot(cfg, segments, opts = {}) {
  const held = [];
  const env = await bootSponsorBlock(Object.assign({ sbPeriodicRefresh: true }, cfg), segments, Object.assign({}, opts, {
    bar: BAR_MULTI,
    beforeEval: (win) => {
      const realTimeout = win.setTimeout.bind(win);
      const realClear = win.clearTimeout.bind(win);
      let nextId = 1e7;
      win.setTimeout = (fn, ms, ...args) => {
        if (REFRESH_DELAYS.indexOf(ms) !== -1) { held.push({ fn, ms, id: ++nextId }); return nextId; }
        return realTimeout(fn, ms, ...args);
      };
      win.clearTimeout = (id) => {
        const i = held.findIndex((h) => h.id === id);
        if (i !== -1) held.splice(i, 1);
        else realClear(id);
      };
    }
  }));
  const refreshes = () => held.map((h) => h.ms / MIN);
  // The pending refresh comes due.
  const fireRefresh = async () => {
    if (held.length !== 1) throw new Error('expected one refresh timer, have ' + JSON.stringify(refreshes()));
    held.shift().fn();
    await wait(80);
  };
  const lefts = () => env.marks().map((m) => Math.round(parseFloat(m.style.left))).join();
  const times = () => env.rows().map((part) => part.time).join();
  return Object.assign(env, { refreshes, fireRefresh, lefts, times });
}

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  // ---- New segments picked up while the video plays ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60)]);
    t(n('refresh: a video with segments is asked about again in 15 minutes'), env.refreshes().join() === '15',
      JSON.stringify(env.refreshes()));
    env.net.segments = [seg('sponsor', 30, 60), seg('sponsor', 300, 330)];
    await env.fireRefresh();
    t(n('...when it comes due the API is asked'), env.net.asked.length === 2, String(env.net.asked.length));
    t(n('...a new segment is announced'), /SponsorBlock: 1 new segment/.test(env.toasts()), env.toasts());
    t(n('...its mark is drawn on the bar'), env.lefts() === '5,50', env.lefts());
    t(n('...and it is listed'), env.times() === '0:30 to 1:00,5:00 to 5:30', env.times());
    await env.playTo(290);
    await env.playTo(300.2);
    t(n('...and skipped when reached'), env.state.time === 330, env.state.seeks.join(','));
    t(n('...the next check again in 15 minutes'), env.refreshes().join() === '15', JSON.stringify(env.refreshes()));

    const bar = env.overlay();
    await env.fireRefresh();
    t(n('the same answer again: nothing redrawn'), env.net.asked.length === 3 && env.overlay() === bar &&
      env.lefts() === '5,50');

    env.net.segments = [seg('sponsor', 300, 330)];
    await env.fireRefresh();
    t(n('a segment taken out of the database: its mark goes'), env.lefts() === '50', env.lefts());
    await env.seekTo(20);
    await env.playTo(30.2);
    t(n('...and it is no longer skipped'), env.state.time === 30.2, env.state.seeks.join(','));

    env.net.segments = null;
    await env.fireRefresh();
    t(n('an answer for the video with no list in it: the segment and its mark stay'), env.lefts() === '50', env.lefts());
    env.net.segments = [{ category: 'sponsor', segment: null }];
    await env.fireRefresh();
    t(n('...and for a list with nothing usable in it'), env.lefts() === '50', env.lefts());
    await env.seekTo(290);
    await env.playTo(300.2);
    t(n('...and the segment is still skipped'), env.state.time === 330, env.state.seeks.join(','));

    env.net.segments = [];
    await env.fireRefresh();
    t(n('the last segment taken out too: no mark is left'), env.marks().length === 0, env.lefts());
    await env.seekTo(290);
    await env.playTo(300.2);
    t(n('...and it is no longer skipped either'), env.state.time === 300.2, env.state.seeks.join(','));
    t(n('refresh: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- The servers failing: the back-off ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60)]);
    env.net.status = 500;
    const delays = [];
    for (let i = 0; i < 5; i++) {
      await env.fireRefresh();
      delays.push(env.refreshes().join());
    }
    t(n('both servers failing: asked again after 5, 10, 20, 30, 30 minutes'), delays.join(' ') === '5 10 20 30 30',
      delays.join(' '));
    // The first request is the open's; then five pairs, each official first.
    const pairs = env.net.asked.slice(1);
    t(n('...each time the official server, then the mirror'), env.net.asked.length === 11 &&
      pairs.every((u, i) => u.indexOf(i % 2 === 0 ? 'https://sponsor.ajay.app/' : 'https://sponsorblock.inf.re/') === 0),
    env.net.asked.join(' '));
    t(n('...the segments it had are kept'), env.lefts() === '5', env.lefts());
    env.net.status = 200;
    await env.fireRefresh();
    t(n('the servers back: every 15 minutes again'), env.refreshes().join() === '15', JSON.stringify(env.refreshes()));
  }

  // ---- No segments yet ----
  {
    const env = await boot({}, []);
    t(n('no segments at open: the handler stays for the refresh'), !!env.sb() && !env.sb().isDestroyed);
    t(n('...nothing on the bar, nothing listed'), env.overlay() === null && env.rows().length === 0);
    const delays = [env.refreshes().join()];
    for (let i = 0; i < 4; i++) {
      await env.fireRefresh();
      delays.push(env.refreshes().join());
    }
    t(n('...asked again after 5, 10, 20, 30, 30 minutes while there are none'), delays.join(' ') === '5 10 20 30 30',
      delays.join(' '));
    env.net.segments = [seg('sponsor', 30, 60), seg('intro', 120, 130)];
    await env.fireRefresh();
    t(n('segments submitted meanwhile: announced'), /SponsorBlock: 2 new segments/.test(env.toasts()), env.toasts());
    t(n('...drawn on the bar'), env.lefts() === '5,20', env.lefts());
    await env.playTo(10);
    await env.playTo(30.2);
    t(n('...and skipped'), env.state.time === 60, env.state.seeks.join(','));
    t(n('...then checked every 15 minutes'), env.refreshes().join() === '15', JSON.stringify(env.refreshes()));
  }
  {
    const env = await boot({ sbPeriodicRefresh: false }, []);
    t(n('no segments with the refresh off: the handler goes'), !!env.sb() && env.sb().isDestroyed === true &&
      env.refreshes().length === 0);
  }
  {
    const env = await boot({}, [], { status: 500 });
    const asks = [env.net.asked.length / 2];
    for (const s of [2, 4, 14, 1, 29, 1, 59]) {
      await wait(s * 1000);
      asks.push(env.net.asked.length / 2);
    }
    t(n('both servers failing at open: asked again after 2, 4, 15, 30 and 60 s'), asks.join() === '1,2,3,3,4,4,5,5' &&
      env.refreshes().length === 0, `${asks} | ${env.refreshes()}`);
    await wait(1000);
    t(n('...six times each in all, the official one first'), env.net.asked.length === 12 &&
      env.net.asked.every((u, i) => u.indexOf(i % 2 === 0 ? 'https://sponsor.ajay.app/' : 'https://sponsorblock.inf.re/') === 0),
    env.net.asked.join(' '));
    t(n('...then again in 5 minutes'), env.refreshes().join() === '5', JSON.stringify(env.refreshes()));
    env.net.status = 200;
    env.net.segments = [seg('sponsor', 30, 60)];
    await env.fireRefresh();
    t(n('...which finds the segments'), env.lefts() === '5' && /1 new segment/.test(env.toasts()), env.lefts());
  }

  {
    // The network comes up a while after the video, as on a TV just switched on.
    const env = await boot({}, [], { status: 500 });
    await wait(10000);
    env.net.status = 200;
    env.net.segments = [seg('sponsor', 30, 60)];
    await wait(12000);
    t(n('the server back after 10 s: its parts are there after 21 s'), env.net.asked.length === 7 && env.lefts() === '5',
      `${env.net.asked.length} ${env.lefts()}`);
    await env.playTo(29);
    await env.playTo(30.2);
    t(n('...and skipped'), env.state.time === 60, env.state.seeks.join(','));
    t(n('...then checked every 15 minutes'), env.refreshes().join() === '15', JSON.stringify(env.refreshes()));
  }

  for (const [back, answer] of [[5, 6], [10, 21]]) {
    // Highlight on Go straight to it: with the third try, 6 s after the start, it still goes there. Later the viewer is watching.
    const env = await boot({ sbMode_highlight: 'auto_skip' }, [], { status: 500 });
    env.state.time = 15;
    await wait(back * 1000);
    env.net.status = 200;
    env.net.segments = [seg('poi_highlight', 12, 12, 'poi')];
    await wait((answer - back) * 1000 + 500);
    const jumped = env.state.seeks.join();
    if (answer === 6) {
      t(n('the highlight known after 6 s: gone to'), jumped === '12' && /Jumped to Highlight/.test(env.toasts()), `${jumped} ${env.toasts()}`);
    } else {
      t(n('...after 21 s: only offered'), jumped === '' && /Highlight available: Press Blue to jump/.test(env.toasts()),
        `${jumped} ${env.toasts()}`);
      const ok = env.sb().handleBlueButton();
      t(n('...and Blue goes there'), ok === true && env.state.seeks.join() === '12', `${ok} ${env.state.seeks.join()}`);
    }
  }

  {
    // Look for new parts off: that is for later parts, the first answer is still waited for.
    const env = await boot({ sbPeriodicRefresh: false }, [], { status: 500 });
    await wait(112000);
    t(n('both servers failing with the refresh off: asked again in 5 minutes'), env.refreshes().join() === '5' &&
      !env.sb().isDestroyed, JSON.stringify(env.refreshes()));
    env.net.status = 200;
    env.net.segments = [seg('sponsor', 30, 60)];
    await env.fireRefresh();
    t(n('...which finds the segments, and is the last one'), env.lefts() === '5' && env.refreshes().length === 0,
      env.lefts() + ' ' + JSON.stringify(env.refreshes()));
  }

  // ---- Paused: nothing fetched until playback goes on ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60)]);
    env.video.pause();
    await env.fireRefresh();
    t(n('a refresh due while paused fetches nothing'), env.net.asked.length === 1, String(env.net.asked.length));
    env.net.segments = [seg('sponsor', 30, 60), seg('outro', 500, 600)];
    env.video.play();
    await wait(80);
    t(n('...playback going on fetches it'), env.net.asked.length === 2 && env.lefts() === '5,83', env.lefts());
    t(n('...and the next one is scheduled'), env.refreshes().join() === '15', JSON.stringify(env.refreshes()));
  }

  // ---- Skip Segments Once across a change ----
  {
    const env = await boot({ skipSegmentsOnce: true }, [seg('sponsor', 100, 130)]);
    await env.playTo(90);
    await env.playTo(100.2);
    t(n('skip once: the segment is skipped'), env.state.time === 130);
    env.net.segments = [seg('intro', 20, 40), seg('sponsor', 100, 130)];
    await env.fireRefresh();
    await env.seekTo(90);
    await env.playTo(100.2);
    t(n('...a segment added before it: it still plays the second time'), env.state.time === 100.2, env.state.seeks.join(','));
    await env.seekTo(10);
    await env.playTo(20.2);
    t(n('...and the new one is skipped'), env.state.time === 40, env.state.seeks.join(','));
  }

  // ---- The switch in the settings ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60)]);
    await env.openPanel();
    const off = await env.toggle('sbPeriodicRefresh');
    t(n('the refresh switched off mid-video: no check pending'), off === false && env.refreshes().length === 0,
      JSON.stringify(env.refreshes()));
    const on = await env.toggle('sbPeriodicRefresh');
    t(n('...switched on: checked again in 15 minutes'), on === true && env.refreshes().join() === '15',
      JSON.stringify(env.refreshes()));
  }

  // ---- The <video> late, or replaced ----
  {
    const env = await boot({ sbMode_highlight: 'auto_skip' },
      [seg('intro', 0, 20), seg('poi_highlight', 120, 120, 'poi')], { noVideo: true });
    t(n('no <video> yet: the segments are fetched anyway'), env.net.asked.length === 1);
    const v = env.newVideo();
    await wait(100);
    t(n('...the <video> mounting later: the intro from 0:00 skipped on it'), v.state.seeks[0] === 20, v.state.seeks.join(','));
    t(n('...and the highlight jump made'), v.state.time === 120, v.state.seeks.join(','));
  }
  {
    const env = await boot({}, [seg('sponsor', 200, 230)], { noVideo: true });
    const v = env.newVideo();
    await wait(100);
    await v.playTo(190);
    await v.playTo(200.2);
    t(n('a <video> mounting later is skipped on'), v.state.time === 230, v.state.seeks.join(','));
  }
  {
    const env = await boot({ enableMutedSegments: true, sbPeriodicRefresh: false },
      [seg('sponsor', 30, 60), seg('sponsor', 100, 130, 'mute')]);
    const old = env.state;
    await env.playTo(110);
    t(n('replaced <video>: the old one was muted in a mute segment'), old.muted === true);
    const v = env.newVideo();
    env.playerState(1);
    await wait(50);
    t(n('...the old one gets its sound back'), old.muted === false);
    await v.playTo(10);
    await v.playTo(30.2);
    t(n('...the new one is skipped on'), v.state.time === 60, v.state.seeks.join(','));
    old.time = 30.5;
    env.video.dispatchEvent(new env.win.Event('timeupdate'));
    await wait(40);
    t(n('...the old one is left alone'), old.time === 30.5 && old.seeks.length === 0, old.seeks.join(','));
    t(n('replaced <video>: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- A video opened again: its parts are known at once ----
  {
    const clock = {};
    const env = await boot({}, [seg('sponsor', 30, 60)], { clock });
    env.net.other = [seg('selfpromo', 300, 360)];
    // As YouTube's app does it: the same <video>, emptied by the time the address changes.
    const open = async (id) => {
      env.state.time = 0;
      env.state.ready = 0;
      env.win.location.hash = `#/watch?v=${id}`;
      await wait(300);
      env.state.ready = 4;
      for (const type of ['loadedmetadata', 'playing']) env.video.dispatchEvent(new env.win.Event(type));
    };
    // From here on every request is kept without an answer until the test gives it.
    const held = [];
    const answer = env.win.fetch;
    env.win.fetch = (resource, init) => (/\/skipSegments\//.test(String(resource && resource.url || resource)) ?
      new Promise((resolve) => { held.push(() => resolve(answer(resource, init))); }) : answer(resource, init));
    await open(OTHER_ID);
    await env.playTo(300.2);
    t(n('a video not seen yet, no answer from the server: nothing to skip'), held.length === 1 && env.state.time === 300.2,
      `${held.length} ${env.state.time}`);
    await open(VIDEO_ID);
    await env.playTo(20);
    await env.playTo(30.2);
    t(n('back at the first one within 5 minutes: skipped, and the server is not asked'), env.sb().videoID === VIDEO_ID &&
      held.length === 1 && env.state.time === 60, `${held.length} ${env.state.time}`);

    await open(OTHER_ID);
    clock.now += 5 * 60 * 1000;
    env.net.segments = [seg('sponsor', 30, 60), seg('intro', 90, 120)];
    await open(VIDEO_ID);
    await env.playTo(20);
    await env.playTo(30.2);
    t(n('...later: skipped before the server has answered'), env.state.time === 60 && env.state.seeks.length === 2,
      env.state.seeks.join(','));
    t(n('...and the server is asked'), held.length === 3 && env.net.asked.length === 1, `${held.length} ${env.net.asked.length}`);
    held[2]();
    await wait(50);
    t(n('...its new part is told'), /1 new segment/.test(env.toasts()), env.toasts());
    await env.playTo(90.2);
    t(n('...and skipped'), env.state.time === 120, String(env.state.time));

    await open(OTHER_ID);
    await open(VIDEO_ID);
    await env.playTo(90.2);
    t(n('...known from then on'), held.length === 4 && env.state.time === 120, `${held.length} ${env.state.time}`);

    // Its parts all removed on the server: nothing is kept of them.
    await open(OTHER_ID);
    clock.now += 5 * 60 * 1000;
    env.net.segments = [];
    await open(VIDEO_ID);
    held[held.length - 1]();
    await wait(50);
    await open(OTHER_ID);
    await open(VIDEO_ID);
    await env.playTo(30.2);
    t(n('...its parts removed on the server: not skipped, asked again'), env.state.time === 30.2 && held.length === 8,
      `${held.length} ${env.state.time}`);
    t(n('a video opened again: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  {
    // Eight videos are remembered: the ninth one takes the place of the oldest.
    const env = await boot({}, [seg('sponsor', 30, 60)]);
    const others = Array.from({ length: 8 }, (_, i) => `other-vide${i}`);
    let asked = 0;
    env.win.fetch = (resource) => {
      if (!/\/skipSegments\//.test(String(resource))) return new Promise(() => { });
      asked++;
      const body = others.concat(VIDEO_ID).map((videoID) => ({ videoID, segments: [seg('sponsor', 30, 60)] }));
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
    };
    const open = async (id) => {
      env.win.location.hash = `#/watch?v=${id}`;
      await wait(60);
      return `${env.sb().segments.length} ${asked}`;
    };
    const first = [];
    for (const id of others) first.push(await open(id));
    t(n('eight more videos: each one asked for'), first.join() === '1 1,1 2,1 3,1 4,1 5,1 6,1 7,1 8', first.join());
    const again = [await open(others[0]), await open(others[3]), await open(VIDEO_ID)];
    t(n('...then all eight are known, the ninth from the end is not'), again.join() === '1 8,1 8,1 9', again.join());
  }

  // ---- A video opened again: the player has the one before for a moment longer ----
  // Its parts are known at once, but the picture, the time and the sound are still the other video's.
  for (const [what, cfg, parts, at, wanted] of [
    ['the highlight', { sbMode_highlight: 'auto_skip' }, [seg('poi_highlight', 200, 200, 'poi')], 50, '200'],
    ['a part', { skipSegmentsOnce: true }, [seg('sponsor', 100, 130)], 105, '130'],
    ['a part at the start', {}, [seg('intro', 0, 20)], 1, '20'],
    ['a muted part', { enableMutedSegments: true }, [seg('sponsor', 100, 130, 'mute')], 105, '']
  ]) {
    const env = await boot(cfg, parts);
    let named = VIDEO_ID;
    env.player.getVideoData = () => ({ video_id: named, author: '' });
    env.net.other = [seg('selfpromo', 300, 360)];
    // YouTube's player names the opened video first, and empties the <video> for it a little later.
    const open = async (id, before = async () => { }) => {
      env.win.location.hash = `#/watch?v=${id}`;
      await wait(50);
      await before();
      named = id;
      await wait(50);
      env.state.time = 0;
      env.state.ready = 0;
      env.video.dispatchEvent(new env.win.Event('emptied'));
      await wait(100);
      env.state.seeks.length = 0;
      env.state.ready = 4;
      for (const type of ['loadedmetadata', 'playing']) env.video.dispatchEvent(new env.win.Event(type));
      await wait(100);
    };
    await open(OTHER_ID);
    let during = '';
    const toasts = env.toasts();
    await env.playTo(at);
    env.state.seeks.length = 0;
    await open(VIDEO_ID, async () => {
      await env.playTo(at + 0.2);
      env.video.dispatchEvent(new env.win.Event('playing'));
      await wait(40);
      during = `${env.state.seeks.join()}|${env.state.muted}|${env.toasts() === toasts ? '' : env.toasts()}`;
    });
    t(n(`opened again, ${what}: nothing is done to the video before`), during === '|false|' && env.sb().videoID === VIDEO_ID, during);
    for (const time of [20.5, 99.9, 100.2, 100.4]) if (time > env.state.time) await env.playTo(time);
    const muted = what === 'a muted part';
    t(n('...and it comes in its own'), env.state.seeks.join() === wanted && env.state.muted === muted, `${env.state.seeks.join()} ${env.state.muted}`);
  }
  {
    // A player that goes on naming another video than the address does holds nothing up for good.
    const env = await boot({}, [seg('sponsor', 100, 130), seg('selfpromo', 200, 230)], { author: 'X', videoId: 'elsewhere01' });
    await env.playTo(100.2);
    const early = env.state.seeks.join();
    await wait(10000);
    await env.playTo(199.9);
    await env.playTo(200.2);
    t(n('a player that names another video than the address: its parts are skipped after 10 s'), early === '' && env.state.seeks.join() === '230', `${early} ${env.state.seeks.join()}`);
  }

  // ---- Another video ----
  {
    const env = await boot({ enableMutedSegments: true, sbShowTimeWithSkips: true },
      [seg('sponsor', 30, 60), seg('sponsor', 100, 130, 'mute')]);
    env.net.other = [seg('selfpromo', 300, 360)];
    const first = env.sb();
    await env.playTo(110);
    t(n('another video: muted in the first one\'s mute segment'), env.state.muted === true);
    env.win.location.hash = `#/watch?v=${VIDEO_ID}&t=110`;
    await wait(100);
    t(n('the same video under another address keeps its handler'), env.sb() === first && !first.isDestroyed &&
      env.net.asked.length === 1);
    env.win.location.hash = `#/watch?v=${OTHER_ID}`;
    await wait(300);
    t(n('another video: the first handler is gone'), first.isDestroyed === true && env.sb() !== first &&
      env.sb().videoID === OTHER_ID);
    t(n('...its mute undone'), env.state.muted === false);
    t(n('...the bar shows the new video\'s segments only'), env.lefts() === '50' &&
      env.doc.querySelectorAll('#previewbar').length === 1, env.lefts());
    t(n('...so does the list'), env.times() === '5:00 to 6:00', env.times());
    t(n('...and the time with skips'), /\(9:00\)/.test(env.labelsCss()), env.labelsCss());
    await env.playTo(20);
    await env.playTo(30.2);
    t(n('...the first video\'s segment is not skipped'), env.state.time === 30.2, env.state.seeks.join(','));
    await env.playTo(300.2);
    t(n('...the new one\'s is'), env.state.time === 360, env.state.seeks.join(','));
    t(n('another video: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- A playlist opened with no video in its address: the player says which plays ----
  {
    const env = await boot({}, [seg('sponsor', 30, 60)]);
    env.net.other = [seg('selfpromo', 300, 360)];
    let playing = '';
    env.player.getVideoData = () => ({ video_id: playing, author: '' });
    const plays = async (id) => {
      playing = id;
      env.win.dispatchEvent(new env.win.CustomEvent('yt-player-state-change', { detail: { state: 1, videoId: id } }));
      await wait(100);
    };
    env.win.location.hash = '#/watch?list=PL0123456789A';
    await wait(100);
    t(n('a playlist with no video in its address: no handler while the player has none'), !env.sb());
    await plays(OTHER_ID);
    const listed = env.sb();
    t(n('...once the player has one, it gets its handler'), !!listed && listed.videoID === OTHER_ID);
    await env.playTo(300.2);
    t(n('...and its segment is skipped'), env.state.time === 360, env.state.seeks.join(','));
    await plays(OTHER_ID);
    t(n('...the same video\'s next state keeps it'), env.sb() === listed && !listed.isDestroyed && env.net.asked.length === 2,
      String(env.net.asked.length));
    await plays(VIDEO_ID);
    t(n('...another video under that address gets its own'), listed.isDestroyed === true && !!env.sb() && env.sb().videoID === VIDEO_ID);
    env.win.location.hash = '#/';
    await wait(100);
    await plays(OTHER_ID);
    t(n('...on Home the player\'s video is a preview: no handler'), !env.sb());
    t(n('a playlist with no video in its address: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }

  // ---- A page opened over the video (Subscriptions by its key, a channel), and Back ----
  // The video waits below it in YouTube's player (state 2). Left for good (5) and opened again, it starts afresh.
  for (const [how, state, stays] of [['a page over the video, and Back', 2, true], ['left for good and opened again', 5, false]]) {
    const n1 = (name) => n(`${how}: ${name}`);
    const PARTS = [seg('poi_highlight', 90, 90, 'poi'), seg('sponsor', 300, 330), seg('selfpromo', 400, 430)];
    const [BLUE, KEY_4] = [406, 52];
    const press = async (env, code) => {
      for (const type of ['keydown', 'keyup']) trustedKey(env.win, code, env.doc.body, type);
      await wait(60);
    };
    const open = async (cfg) => {
      const env = await boot(Object.assign({ sbMode_highlight: 'auto_skip', shortcut_key_4: 'sb_skip_prev' }, cfg), PARTS);
      let [now, id] = [1, VIDEO_ID];
      Object.assign(env.player, { getPlayerState: () => now, getVideoData: () => ({ video_id: id, author: '' }) });
      const turn = async (page, hash, next) => {
        now = next;
        env.doc.body.className = `WEB_PAGE_TYPE_${page}`;
        await wait(30);
        env.win.location.hash = hash;
        await wait(120);
      };
      const watch = (video) => { id = video; return turn('WATCH', `#/watch?v=${video}`, 1); };
      const before = env.sb();
      // Past the 4 s in which a seek no press led to is taken for YouTube's own, and undone (autoJumpToHighlight).
      await wait(4500);
      return Object.assign(env, {
        watch,
        away: () => turn('BROWSE', '#/browse?c=FEsubscriptions', state),
        pageAndBack: async () => {
          await turn('BROWSE', '#/browse?c=FEsubscriptions', state);
          const gone = before.isDestroyed && !env.sb();
          await watch(VIDEO_ID);
          return gone && !!env.sb() && env.sb().segments.length === 3;
        }
      });
    };
    const made = (env) => env.state.seeks.join();
    {
      const env = await open();
      await env.playTo(200);
      const first = made(env);
      const anew = await env.pageAndBack();
      t(n1(`the video ${stays ? 'goes on where it was' : 'jumps to its highlight'}`), first === '90' && anew && made(env) === (stays ? '90' : '90,90'), `${anew} ${made(env)}`);
      await env.playTo(300.2);
      t(n1('...and its parts are skipped'), made(env) === (stays ? '90,330' : '90,90,330'), made(env));
    }
    {
      const env = await open();
      await env.playTo(300.2);
      await press(env, BLUE);
      await env.playTo(310);
      const first = made(env);
      const anew = await env.pageAndBack();
      await env.playTo(311);
      t(n1(`a skip taken back ${stays ? 'stays taken back' : 'is made'}`), first === '90,330,300.2' && anew && made(env) === first + (stays ? '' : ',90,330'), `${anew} ${made(env)}`);
      await env.playTo(331);
      await env.playTo(400.2);
      await env.seekTo(305);
      t(n1('...until the part is over'), made(env) === first + (stays ? '' : ',90,330') + ',430,305,330', made(env));
    }
    {
      const env = await open({ skipSegmentsOnce: true });
      await env.playTo(300.2);
      await env.seekTo(305);
      const first = made(env);
      const anew = await env.pageAndBack();
      await env.playTo(306);
      t(n1(`Skip only once: a part skipped before ${stays ? 'plays' : 'is skipped'}`), first === '90,330,305' && anew && made(env) === first + (stays ? '' : ',90,330'), `${anew} ${made(env)}`);
      await env.playTo(400.2);
      t(n1('...another one is skipped'), made(env) === first + (stays ? '' : ',90,330') + ',430', made(env));
    }
    {
      const env = await open();
      await env.playTo(300.2);
      await env.playTo(340);
      await press(env, KEY_4);
      const first = made(env);
      const anew = await env.pageAndBack();
      await env.playTo(306);
      t(n1(`a part gone back to with Skip to previous ${stays ? 'plays' : 'is skipped'}`), first === '90,330,300' && anew && made(env) === first + (stays ? '' : ',90,330'), `${anew} ${made(env)}`);
    }
    if (stays) {
      // Another video opened on that page, then this one again.
      const env = await open();
      env.net.other = [seg('poi_highlight', 20, 20, 'poi'), seg('sponsor', 30, 60)];
      await env.playTo(300.2);
      await press(env, BLUE);
      await env.away();
      env.state.time = 0;
      await env.watch(OTHER_ID);
      await env.playTo(30.2);
      env.state.time = 300;
      await env.watch(VIDEO_ID);
      await env.playTo(310);
      t(n('another video opened on a page over the first one, and the first one again: it starts afresh'), made(env) === '90,330,300.2,20,60,90,330', made(env));
      t(n1('no page errors'), env.errors.length === 0, env.errors.join(' | '));
    }
  }

  // ---- The search over the video: it plays on behind, and SponsorBlock with it ----
  {
    const n0 = n;
    // To another page; true when the search lies over the video there. addressFirst: the address before the page.
    const go = async (env, page, hash, addressFirst) => {
      const oldURL = env.win.location.href;
      const turn = async () => { env.doc.body.className = `WEB_PAGE_TYPE_${page}`; await wait(30); };
      env.win.history.replaceState(null, '', hash);
      if (!addressFirst) await turn();
      env.win.dispatchEvent(new env.win.HashChangeEvent('hashchange', { oldURL, newURL: env.win.location.href }));
      await wait(30);
      if (addressFirst) await turn();
      return env.doc.documentElement.classList.contains('foxtended-search-over-video');
    };
    const PARTS = [seg('poi_highlight', 90, 90, 'poi'), seg('sponsor', 300, 330)];
    const open = (cfg, segments = PARTS) => boot(Object.assign({ searchOverVideo: true, sbMode_highlight: 'auto_skip' }, cfg), segments, {
      author: 'Some Channel', storage: { 'yt.leanback.default::inline-playback-enabled': '{"data":true,"creation":1}' }
    });
    {
      const n = (name) => n0('search over the video: ' + name);
      const env = await open();
      const first = env.sb();
      await env.playTo(200);
      t(n('precondition: opened after the jump to the highlight'), await go(env, 'SEARCH', '#/search') && env.state.seeks.join() === '90', env.state.seeks.join());
      await env.playTo(300.2);
      t(n('a segment is skipped behind it'), env.state.time === 330, env.state.seeks.join());
      // Back: YouTube has built the watch page again, with a new seek bar.
      const holder = env.doc.createElement('div');
      holder.innerHTML = BAR_MULTI;
      const bar = holder.firstChild;
      const old = env.doc.querySelector('.bar-host');
      old.parentNode.replaceChild(bar, old);
      await go(env, 'WATCH', `#/watch?v=${VIDEO_ID}`);
      await wait(300);
      t(n('...back on the video, it does not jump to the highlight again'), env.sb() === first && env.state.seeks.join() === '90,330', env.state.seeks.join());
      t(n('...and its parts are marked on the new seek bar'), bar.querySelectorAll('.previewbar').length === 2, String(bar.querySelectorAll('.previewbar').length));
      t(n('no page errors'), env.errors.length === 0, env.errors.join(' | '));
    }
    for (const addressFirst of [false, true]) {
      const n = (name) => n0(`result opened from the search${addressFirst ? ', address first' : ''}: ` + name);
      const env = await open();
      env.net.other = [seg('selfpromo', 400, 430)];
      const first = env.sb();
      t(n('precondition: the handler is kept behind the search'), await go(env, 'SEARCH', '#/search') && env.sb() === first && !first.isDestroyed);
      await go(env, 'WATCH', `#/watch?v=${OTHER_ID}`, addressFirst);
      await wait(100);
      t(n('it gets its own'), first.isDestroyed === true && !!env.sb() && env.sb().videoID === OTHER_ID);
    }
    {
      const n = (name) => n0('video over behind the search: ' + name);
      const env = await open();
      const first = env.sb();
      t(n('precondition: the handler is kept'), await go(env, 'SEARCH', '#/search') && env.sb() === first && !first.isDestroyed);
      Object.defineProperty(env.video, 'ended', { configurable: true, get: () => true });
      env.video.dispatchEvent(new env.win.Event('ended'));
      await wait(400);
      t(n('it goes: a preview can play there now'), first.isDestroyed === true && !env.sb());
    }
    for (const addressFirst of [false, true]) {
      const n = (name) => n0(`Home opened from the search${addressFirst ? ', address first' : ''}: ` + name);
      const env = await open();
      const first = env.sb();
      t(n('precondition: the handler is kept behind the search'), await go(env, 'SEARCH', '#/search') && env.sb() === first && !first.isDestroyed);
      await go(env, 'BROWSE', '#/', addressFirst);
      t(n('it goes: a preview can play there'), first.isDestroyed === true && !env.sb());
    }
    {
      const n = (name) => n0('search not over the video: ' + name);
      const env = await open({ searchOverVideo: false });
      const first = env.sb();
      t(n('the handler goes'), !await go(env, 'SEARCH', '#/search') && first.isDestroyed === true && !env.sb());
    }
    {
      // Its key works on the video's page only.
      const n = (name) => n0('Skip button and the search: ' + name);
      const env = await open({ sbMode_sponsor: 'manual_skip' }, [seg('sponsor', 30, 60)]);
      env.player.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1024, bottom: 576, width: 1024, height: 576 });
      await env.playTo(30.2);
      const shown = () => { const b = env.doc.querySelector('.foxtended-sb-skip-button'); return b ? b.style.display !== 'none' : null; };
      t(n('precondition: shown in the segment'), shown() === true, String(shown()));
      t(n('precondition: the search lies over the video'), await go(env, 'SEARCH', '#/search'));
      await env.playTo(31);
      t(n('hidden behind it'), shown() === false, String(shown()));
      await go(env, 'WATCH', `#/watch?v=${VIDEO_ID}`);
      await wait(600);
      t(n('...there again after it'), shown() === true, String(shown()));
    }
  }

  // ---- SponsorBlock switched off in the settings ----
  {
    const env = await boot({ enableMutedSegments: true, sbShowTimeWithSkips: true },
      [seg('sponsor', 30, 60), seg('sponsor', 100, 130, 'mute')]);
    const first = env.sb();
    await env.playTo(110);
    await env.openPanel();
    t(n('switched off: the list was there'), env.rows().length === 2 && env.marks().length === 2);
    t(n('SponsorBlock switched off'), await env.toggle('enableSponsorBlock') === false);
    t(n('...the handler is gone at once'), first.isDestroyed === true && !env.sb());
    t(n('...the mute it made is undone'), env.state.muted === false);
    t(n('...no marks, no list, no time with skips'), env.overlay() === null && env.rows().length === 0 &&
      env.labelsCss() === '', env.labelsCss());
    t(n('...no refresh pending'), env.refreshes().length === 0, JSON.stringify(env.refreshes()));
    await env.playTo(20);
    await env.playTo(30.2);
    t(n('...nothing skipped'), env.state.time === 30.2 && env.state.seeks.length === 0, env.state.seeks.join(','));
    env.playerState(1);
    env.win.dispatchEvent(new env.win.Event('resize'));
    await wait(50);
    t(n('...the player\'s events after it change nothing'), env.overlay() === null && env.state.seeks.length === 0);
    t(n('SponsorBlock switched on again'), await env.toggle('enableSponsorBlock') === true);
    await wait(100);
    t(n('...segments fetched and drawn again'), env.net.asked.length === 2 && env.marks().length === 2 &&
      !!env.sb() && env.sb() !== first);
    t(n('switch off and on: no page errors'), env.errors.length === 0, env.errors.join(' | '));
  }
});
