/**
 * Audio-Only Mode (src/audio-only.js): the action hides the picture; with
 * Audio-Only Mode Streams Audio Only on it also makes the player responses
 * audio-only (playAudioOnly) and loads the video again where it is, on and off.
 * Leaving the video for good ends it. An album track, which YouTube itself shows
 * as its cover alone, is loaded as sound alone from the start.
 *
 * Usage: node bench/audio-only-test.cjs [bundle] [legacy|modern]
 */
const { createReporter, bootPage, trustedKey, wait, stepTime, setting } = require('./harness.cjs');

const { t, run } = createReporter();
stepTime();
const KEY_7 = 55;
const pad = 'z'.repeat(600);

function boot(cfg) {
  let NS;
  const loads = [];
  // The video the player reports; null: none for now (between two loads, say).
  const playing = { id: 'aaaaaaaaaaa' };
  const page = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_WATCH',
    url: 'https://www.youtube.com/tv#/watch?v=aaaaaaaaaaa',
    inner: '<div id="ytlr-player__player-container-player"><video></video></div>',
    ignoreNavigation: true,
    consoleErrors: false,
    config: Object.assign({
      enableAdBlock: true, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      thumbnailQuality: 'off', enableAutoLogin: false, checkForUpdates: false, showWhatsNew: false,
      shortcut_key_7: 'audio_only'
    }, cfg),
    fetch: 'pending',
    setup: (w) => { NS = w.JSON.stringify; },
    beforeEval: (w) => {
      const player = w.document.getElementById('ytlr-player__player-container-player');
      Object.assign(player, {
        getVideoData: () => (playing.id ? { video_id: playing.id } : {}),
        getCurrentTime: () => 42.5,
        getPlayerState: () => 1,
        loadVideoById: (id, at) => loads.push(id + '@' + at),
        cueVideoById: (opts) => loads.push('cue:' + opts.videoId + '@' + opts.startSeconds)
      });
    }
  });
  const parse = (obj) => page.win.JSON.parse(NS(obj));
  const press = async () => {
    trustedKey(page.win, KEY_7);
    trustedKey(page.win, KEY_7, page.win.document.body, 'keyup');
    await wait(200);
  };
  const on = () => page.win.document.documentElement.classList.contains('foxtended-audio-only');
  const notice = () => (page.win.document.querySelector('.foxtended-notification-container') || {}).textContent || '';
  return Object.assign(page, { loads, parse, press, on, playing, notice });
}

const response = () => ({
  responseContext: { _pad: pad },
  streamingData: { adaptiveFormats: [{ itag: 251, mimeType: 'audio/webm' }] },
  videoDetails: { videoId: 'aaaaaaaaaaa' }
});
const audioOnly = (r) => !!(r.playerConfig && r.playerConfig.audioConfig && r.playerConfig.audioConfig.playAudioOnly === true) &&
  r.videoDetails.musicVideoType === 'MUSIC_VIDEO_TYPE_ATV';
// Neither audio-only edit: one of the two alone is a response changed too.
const untouched = (r) => !(r.playerConfig && r.playerConfig.audioConfig && 'playAudioOnly' in r.playerConfig.audioConfig) &&
  !('musicVideoType' in r.videoDetails);

run(async () => {
  {
    const env = boot({ audioOnlyStream: true });
    await wait(100);
    t('before: a player response is left as it is', untouched(env.parse(response())));
    await env.press();
    t('on: the picture is hidden', env.on());
    t('on: the video is loaded again where it is', env.loads.join() === 'aaaaaaaaaaa@42.5', env.loads.join());
    const r = env.parse(response());
    t('on: player responses are audio-only', audioOnly(r), JSON.stringify(r.playerConfig));
    const wrapped = env.parse({ responseContext: { _pad: pad }, playerResponse: response(), contents: { singleColumnWatchNextResults: {} } });
    t('on: also a player response inside a watch response', audioOnly(wrapped.playerResponse));
    await env.press();
    t('off: the picture comes back, and the video is loaded again with it',
      !env.on() && env.loads.length === 2 && untouched(env.parse(response())), env.loads.join());
    t('no page error', env.errors.length === 0, env.errors[0]);
  }
  {
    // Switched off while the player names no video for a moment: the video
    // cannot be loaded again with its picture now, and the notice says so.
    const env = boot({ audioOnlyStream: true });
    await wait(100);
    await env.press();
    t('off, no reload: precondition: on, loaded again', env.on() && env.loads.length === 1, env.loads.join());
    env.playing.id = null;
    await env.press();
    t('off, no reload: the notice says the picture comes with the next video',
      !env.on() && env.loads.length === 1 && /next video/.test(env.notice()), env.notice());
  }
  {
    // Subtitles on: the reload drops them (as the TV player's does), and they come back.
    const env = boot({ audioOnlyStream: true });
    await wait(100);
    const player = env.win.document.getElementById('ytlr-player__player-container-player');
    const EN = { languageCode: 'en', languageName: 'English', vssId: '.en' };
    let track = EN;
    const set = [];
    player.getOption = (m, k) => (k === 'track' ? track : []);
    player.setOption = (m, k, v) => { set.push(v); track = v; };
    player.loadModule = () => { };
    const load = player.loadVideoById;
    player.loadVideoById = (id, at) => { load(id, at); track = {}; };
    await env.press();
    t('subtitles: precondition: loaded again', env.loads.length === 1, env.loads.join());
    await wait(1300);
    t('subtitles: the track in use before the reload is put back', set.length >= 1 && set[set.length - 1].languageCode === 'en',
      JSON.stringify(set));
  }
  for (const [button, code, step] of [['Fast forward', 56, 5], ['Rewind', 57, -5]]) {
    // As YouTube's player: until the load is answered its time is 0 and its <video> is empty. A time written
    // to that <video> is where it starts; a seek before the answer starts it at 0:00.
    const env = boot({ audioOnlyStream: true, shortcut_key_8: 'seek_15_fwd', shortcut_key_9: 'seek_15_back' });
    await wait(100);
    const player = env.win.document.getElementById('ytlr-player__player-container-player');
    const video = env.win.document.querySelector('video');
    let [state, at, picture] = [1, 42.5, true];
    const { loadVideoById, cueVideoById } = player;
    const opened = (as, place) => { [state, at, picture] = [as, place, false]; video.dispatchEvent(new env.win.Event('emptied')); };
    const asked = [];
    Object.assign(player, {
      getCurrentTime: () => (state === 3 ? 0 : at), getPlayerState: () => state,
      loadVideoById: (id, place) => { loadVideoById(id, place); opened(3, place); },
      cueVideoById: (opts) => { cueVideoById(opts); opened(5, opts.startSeconds); },
      seekTo: (place) => { asked.push(place); at = state === 3 ? 0 : place; if (state === 5) state = 3; }
    });
    Object.defineProperties(video, {
      readyState: { configurable: true, get: () => (picture ? 4 : 0) }, currentTime: { configurable: true, get: () => (picture ? at : 0), set: (place) => { at = place; } }
    });
    const key = async (ms = 1500) => {
      for (const type of ['keydown', 'keyup']) trustedKey(env.win, code, env.win.document.body, type);
      await wait(ms);
    };
    await env.press();
    t(`${button} and Sound only: precondition: loaded again where it was`, env.loads.join() === 'aaaaaaaaaaa@42.5' && !picture, env.loads.join());
    await key(300);
    await key(400);
    t(`${button} twice while it loads again: nothing is asked before YouTube has the answer`, asked.length === 0 && at === 42.5, `${at} ${asked.join()}`);
    state = -1;
    await wait(100);
    const to = 42.5 + 2 * step;
    t('...then it starts there', asked.join() === String(to) && at === to, `${at} ${asked.join()}`);
    [state, picture] = [1, true];
    video.dispatchEvent(new env.win.Event('playing'));
    await wait(1300);
    await key();
    t('...and once more as it plays: from there', at === to + step && asked.length === 1 && env.loads.length === 1, `${at} ${asked.join()}`);
    // Paused, it is not loaded but cued: it waits for Play, which a seek of the player's would be.
    state = 2;
    await env.press();
    await key();
    t('...cued, as it was paused: cued again further on, not started', env.loads.join() === `aaaaaaaaaaa@42.5,cue:aaaaaaaaaaa@${to + step},cue:aaaaaaaaaaa@${to + 2 * step}` && state === 5 && asked.length === 1,
      `${env.loads.join()} ${state} ${asked.join()}`);
    t(`${button} and Sound only: no page errors`, env.errors.length === 0, env.errors.join(' | '));
  }
  {
    const env = boot({ audioOnlyStream: false });
    await wait(100);
    await env.press();
    t('without streaming: the picture is hidden, nothing is loaded again, responses as they are',
      env.on() && env.loads.length === 0 && untouched(env.parse(response())), env.loads.join());
  }
  {
    // The TV player plays the sound alone at 1x only: at any other speed just
    // the picture is hidden. A speed change loads the video again, so that load
    // decides.
    const env = boot({ audioOnlyStream: true });
    await wait(100);
    let speed = 1.5;
    env.win.foxtendedSpeed = { getSpeed: () => speed };
    await env.press();
    t('at 1.5x: precondition: the picture is hidden', env.on());
    t('at 1.5x: turned on, nothing is loaded again and responses are as they are',
      env.loads.length === 0 && untouched(env.parse(response())), env.loads.join());
    speed = 1;
    t('back at 1x: responses are audio-only again', audioOnly(env.parse(response())));
    speed = 2;
    t('a speed change while on: the load it makes gets the whole video', untouched(env.parse(response())));
    speed = 1;
    await env.press();
    t('off at 1x: the video is loaded again with its picture',
      !env.on() && env.loads.join() === 'aaaaaaaaaaa@42.5' && untouched(env.parse(response())), env.loads.join());
  }
  {
    const env = boot({ audioOnlyStream: true, enableAdBlock: false });
    await wait(100);
    await env.press();
    t('with Ad Blocking off: responses are audio-only too', audioOnly(env.parse(response())));
    // Leaving the watch page ends it: the next video opened has its picture.
    env.win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
    env.win.location.hash = '#/';
    await wait(300);
    t('leaving the watch page ends it', !env.on() && untouched(env.parse(response())));
  }
  // A page opened over the video leaves it in the player, paused, and Back goes on with it. The previews of
  // that page's tiles play in the same player and <video>, with their picture. For a video left for good
  // YouTube stops its player (state 5).
  for (const audioOnlyStream of [true, false]) {
    const n = (s) => `${audioOnlyStream ? 'the sound alone' : 'the picture hidden'}: ${s}`;
    const over = async (how) => {
      const env = boot({ audioOnlyStream });
      await wait(100);
      const { document } = env.win;
      const player = document.getElementById('ytlr-player__player-container-player');
      let state = 1;
      player.getPlayerState = () => state;
      const page = async (type, hash) => {
        document.body.className = 'WEB_PAGE_TYPE_' + type;
        await wait(10);
        if (hash) env.win.location.hash = hash;
        await wait(30);
      };
      const load = (id, as = 1) => { env.playing.id = id; state = as; document.querySelector('video').dispatchEvent(new env.win.Event('emptied')); };
      await env.press();
      const before = env.on();
      const said = await how({
        cover: async () => { state = 2; await page('BROWSE', '#/browse?c=FEsubscriptions'); },
        preview: () => load('previewPREV'),
        page,
        back: () => page('WATCH', '#/watch?v=aaaaaaaaaaa'),
        stop: () => load('aaaaaaaaaaa', 5),
        load
      }, env);
      const shown = !env.on() && untouched(env.parse(response()));
      const kept = env.on() && (audioOnlyStream ? audioOnly : untouched)(env.parse(response()));
      t(n('...no page error'), before && env.errors.length === 0, `${before} ${env.errors[0]}`);
      return { said, now: shown ? 'picture' : kept ? 'sound only' : 'mixed' };
    };
    const picture = (env) => !env.on() && untouched(env.parse(response()));
    let r = await over(async (tv, env) => { await tv.cover(); const said = picture(env); await tv.back(); return said; });
    t(n('on a page opened over the video a preview has its picture'), r.said === true);
    t(n('...and Back on the video Sound only is still on'), r.now === 'sound only', r.now);
    r = await over(async (tv) => { await tv.cover(); tv.preview(); await tv.back(); tv.load('aaaaaaaaaaa'); });
    t(n('...also after a preview'), r.now === 'sound only', r.now);
    r = await over(async (tv) => { await tv.cover(); await tv.page('WATCH'); await tv.page('WATCH', '#/watch?v=aaaaaaaaaaa'); });
    t(n('...where the address comes after the page'), r.now === 'sound only', r.now);
    r = await over(async (tv) => { await tv.cover(); tv.load('bbbbbbbbbbb'); await tv.page('WATCH', '#/watch?v=bbbbbbbbbbb'); });
    t(n('another video opened from that page has its picture'), r.now === 'picture', r.now);
    r = await over(async (tv) => {
      await tv.cover();
      await tv.page('WATCH', '#/watch?v=bbbbbbbbbbb');
      tv.load('bbbbbbbbbbb', 5);
      await tv.page('BROWSE', '#/browse?c=FEsubscriptions');
      await tv.back();
    });
    t(n('...and so has the first one, opened again after it'), r.now === 'picture', r.now);
    r = await over(async (tv) => { await tv.cover(); await tv.page('SHORTS', '#/shorts?v=shortSHORT1'); tv.load('shortSHORT1'); await tv.back(); tv.load('aaaaaaaaaaa'); });
    t(n('a Short opened from that page, then Back on the video: Sound only is still on'), r.now === 'sound only', r.now);
    // A playlist's address can name no video: the player says which one it is, once that plays.
    const list = async (tv, env, id) => {
      const says = (state, videoId) => env.win.dispatchEvent(new env.win.CustomEvent('yt-player-state-change', { detail: { state, videoId } }));
      await tv.cover();
      tv.preview();
      says(1, 'previewPREV');
      tv.load('aaaaaaaaaaa', 2);
      await tv.page('WATCH', '#/watch?list=PL0123456789A');
      const before = picture(env);
      says(-1, 'aaaaaaaaaaa');
      tv.load(id);
      says(1, id);
      return before;
    };
    r = await over((tv, env) => list(tv, env, 'bbbbbbbbbbb'));
    t(n('a playlist opened from that page, with no video in its address, has its picture'), r.said === true && r.now === 'picture', `${r.said} ${r.now}`);
    r = await over((tv, env) => list(tv, env, 'aaaaaaaaaaa'));
    t(n('...and Back on one the video was played from, Sound only goes on as it plays'), r.said === true && r.now === 'sound only', `${r.said} ${r.now}`);
    for (const [way, how] of [
      ['left for Home', async (tv) => { tv.stop(); await tv.page('BROWSE', '#/'); }],
      ['left, its player stopped only a moment after', async (tv) => { await tv.page('BROWSE', '#/browse?c=FEsubscriptions'); await wait(600); tv.stop(); }],
      ['left from the page over it for Home, after a preview', async (tv) => { await tv.cover(); tv.preview(); await tv.page('BROWSE', '#/'); }]
    ]) {
      r = await over(async (tv, env) => { await how(tv); const said = picture(env); await tv.back(); tv.load('aaaaaaaaaaa'); return said; });
      t(n(`${way}, it is off, also in the same video opened again`), r.said === true && r.now === 'picture', `${r.said} ${r.now}`);
    }
  }
  {
    // A paused video is cued where it is, not loaded, so it stays paused.
    const env = boot({ audioOnlyStream: true });
    await wait(100);
    const player = env.win.document.getElementById('ytlr-player__player-container-player');
    let state = 2;
    let pauses = 0;
    player.getPlayerState = () => state;
    player.pauseVideo = () => { pauses++; };
    await env.press();
    t('paused: cued where it is, not loaded', env.loads.join() === 'cue:aaaaaaaaaaa@42.5', env.loads.join());
    // Cued and not played yet (state 5): off again, cued again.
    state = 5;
    await env.press();
    t('cued, not played yet: cued again, not loaded', env.loads.join() === 'cue:aaaaaaaaaaa@42.5,cue:aaaaaaaaaaa@42.5', env.loads.join());
    env.win.dispatchEvent(new env.win.CustomEvent('yt-player-state-change', { detail: { state: 1, videoId: 'aaaaaaaaaaa' } }));
    await wait(3200);
    t('paused: nothing paused again, now or later', pauses === 0, String(pauses));
    // Playing: loaded, so it plays on.
    state = 1;
    await env.press();
    t('playing: loaded, not cued', env.loads[2] === 'aaaaaaaaaaa@42.5', env.loads.join());
  }
  {
    // A player with no cueVideoById: a paused video is loaded as before.
    const env = boot({ audioOnlyStream: true });
    await wait(100);
    const player = env.win.document.getElementById('ytlr-player__player-container-player');
    player.getPlayerState = () => 2;
    delete player.cueVideoById;
    await env.press();
    t('paused, no cue in the player: loaded', env.loads.join() === 'aaaaaaaaaaa@42.5', env.loads.join());
  }
  // An album track: YouTube hides its video and shows a page with its cover.
  const track = (type = 'ATV') => {
    const r = response();
    r.videoDetails.musicVideoType = 'MUSIC_VIDEO_TYPE_' + type;
    return r;
  };
  const alone = (r) => !!(r.playerConfig && r.playerConfig.audioConfig && r.playerConfig.audioConfig.playAudioOnly);
  for (const [name, cfg, { speed = 1, page = 'WATCH', type }, want] of [
    ['is loaded as sound alone, with no key pressed', { audioOnlyStream: true }, {}, true],
    ['with Ad Blocking off too', { audioOnlyStream: true, enableAdBlock: false }, {}, true],
    ['not with the picture only hidden', { audioOnlyStream: false }, {}, false],
    ['not at 1.5x', { audioOnlyStream: true }, { speed: 1.5 }, false],
    ['not as a preview on a page', { audioOnlyStream: true }, { page: 'BROWSE' }, false],
    ['not a music video', { audioOnlyStream: true }, { type: 'OMV' }, false],
    ['nor a song somebody uploaded', { audioOnlyStream: true }, { type: 'UGC' }, false]
  ]) {
    const env = boot(cfg);
    await wait(100);
    env.win.foxtendedSpeed = { getSpeed: () => speed };
    env.win.document.body.className = 'WEB_PAGE_TYPE_' + page;
    await wait(30);
    const r = env.parse(track(type));
    t(`an album track: ${name}`, alone(r) === want && !env.on() && env.loads.length === 0, `${alone(r)} ${env.on()} ${env.loads.join()}`);
    t('...and the next video has its picture', untouched(env.parse(response())));
  }
  {
    // Sound only pressed: a song that came as sound alone is not loaded again, only its page goes black. One loaded at 1.5x is, at 1x again.
    const env = boot({ audioOnlyStream: true });
    await wait(100);
    let speed = 1;
    env.win.foxtendedSpeed = { getSpeed: () => speed };
    const song = () => { const r = track(); r.videoDetails.videoId = env.playing.id; return r; };
    const presses = [];
    const pressTwice = async () => { for (let i = 0; i < 2; i++) { await env.press(); presses.push(`${env.on()} ${env.loads.length}`); } };
    env.parse(song());
    await pressTwice();
    speed = 1.5;
    env.parse(song());
    speed = 1;
    await pressTwice();
    t('Sound only on an album track that is sound alone already: not loaded again; on one with its picture: loaded', presses.join() === 'true 0,false 0,true 1,false 2', presses.join());
    // The last 50 of them are kept in mind.
    const others = (from, to) => { for (let i = from; i < to; i++) { const r = track(); r.videoDetails.videoId = 'othersong' + i; env.parse(r); } };
    presses.length = 0;
    env.parse(song());
    others(10, 59);
    await pressTwice();
    others(59, 60);
    await pressTwice();
    t('...the last 50 of them', presses.join() === 'true 2,false 2,true 3,false 4', presses.join());
  }
  {
    // While one plays: the speed and the setting count as they are when a response comes.
    const env = boot({ audioOnlyStream: true });
    await wait(100);
    let speed = 1;
    env.win.foxtendedSpeed = { getSpeed: () => speed };
    const said = () => (alone(env.parse(track())) ? 'sound' : 'whole');
    const got = [said(), said()];
    speed = 1.5;
    got.push(said());
    speed = 1;
    got.push(said());
    setting(env.win, 'audioOnlyStream').pick('Picture hidden');
    got.push(said());
    setting(env.win, 'audioOnlyStream').pick('Picture not downloaded');
    got.push(said());
    t('an album track loaded twice, at 1.5x, at 1x again, with the setting off and on again', got.join() === 'sound,sound,whole,sound,whole,sound', got.join());
    t('...nothing is loaded again for it', env.loads.length === 0, env.loads.join());
    // Responses that lack a part: as YouTube sent them, and the next whole one is dealt with.
    const parts = [{ streamingData: undefined }, { streamingData: null }, { videoDetails: undefined }, { videoDetails: null }, { streamingData: [], videoDetails: 'x' }];
    const odd = parts.map((part) => JSON.stringify(Object.assign(track(), part)));
    const back = odd.map((text) => JSON.stringify(env.win.JSON.parse(text)));
    t('a response without its streams or its details stays as it is', back.length === 5 && back.every((text, i) => text === odd[i]), back.find((text, i) => text !== odd[i]));
    const wrapped = env.parse({ responseContext: { _pad: pad }, playerResponse: track() });
    t('...and the next whole one is sound alone, also inside a watch response', said() === 'sound' && alone(wrapped.playerResponse), said());
    t('...no page error', env.errors.length === 0, String(env.errors[0]));
  }
});
