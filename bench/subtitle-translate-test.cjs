/**
 * Auto-translated subtitles (src/subtitle-translate.js), in the bundle: the
 * edits to the /player response (the chosen language at the top of
 * Auto-translate, a ready-made "<Language> (auto-translated)" track where the
 * video has none in it), and Subtitles When a Video Starts: Translated through
 * the player's captions API.
 *
 * review-fixes-test covers the tile preview on Home, a key press after the
 * track is on and a video opened a second time.
 *
 *   node bench/subtitle-translate-test.cjs <bundle> [legacy|modern]
 *
 * The player is a stand-in element with the API the modules call; its state
 * changes go through video-quality.js, which publishes them to the subtitles.
 * The page's timers run ten times faster.
 */
const { createReporter, flavorFromArgs, readBundle, bootPage, dispatchTrusted, trustedKey, wait, stepTime, setting } = require('./harness.cjs');

// `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
const { modern } = flavorFromArgs();
const code = readBundle();

const VIDEO = 'abcdefghijk';
const VIDEO2 = 'zyxwvutsrqp';
const PLAYER_ID = 'ytlr-player__player-container-player';
const SPEED = 10;

const { t, run } = createReporter();
stepTime();

/** A caption track as the /player response lists it. */
function track(lang, extra = {}) {
  const asr = extra.kind === 'asr';
  return Object.assign({
    baseUrl: `https://www.youtube.com/api/timedtext?v=${VIDEO}&lang=${lang}${asr ? '&kind=asr' : ''}&signature=SIG&expire=1`,
    name: { runs: [{ text: lang }] },
    vssId: (asr ? 'a.' : '.') + lang,
    languageCode: lang,
    isTranslatable: true
  }, extra);
}
const tl = (lang, text, shape = 'runs') =>
  ({ languageCode: lang, languageName: shape === 'runs' ? { runs: [{ text }] } : { simpleText: text } });

/** A /player response: long enough for the hook to look at it. */
function response(renderer, videoId = VIDEO, nested = false) {
  const body = { videoDetails: { videoId }, captions: { playerCaptionsTracklistRenderer: renderer } };
  return JSON.stringify(Object.assign(nested ? { playerResponse: body } : body, { pad: 'x'.repeat(1200) }));
}

/** The stand-in player: what video-quality.js and the subtitles ask of it. */
function stubPlayer(el, opts) {
  const p = {
    listeners: [], state: -1, videoId: VIDEO, track: opts.track || null, tracklist: opts.tracklist || [],
    sets: [], loads: [], listAsked: 0, throwOnSet: false, startListeners: [], started: null
  };
  Object.assign(el, {
    setPlaybackQualityRange() { }, setPlaybackQuality() { },
    getPlaybackQuality: () => 'hd720', getPlaybackQualityLabel: () => '720p',
    getAvailableQualityLevels: () => ['hd720', 'auto'],
    getVideoData: () => ({ video_id: p.videoId }),
    getPlayerState: () => p.state, pauseVideo() { }, playVideo() { }, isInline: () => false,
    loadModule: (m) => { p.loads.push(m); },
    getOption: (m, name) => {
      if (m !== 'captions') return null;
      if (name === 'track') return p.track;
      if (name === 'tracklist') { p.listAsked++; return typeof p.tracklist === 'function' ? p.tracklist() : p.tracklist; }
      return null;
    },
    setOption: (m, name, value) => {
      if (m !== 'captions' || name !== 'track') return;
      p.sets.push(value);
      if (p.throwOnSet) throw new Error('captions module busy');
      p.track = value;
    },
    addEventListener(type, fn) {
      if (type === 'onStateChange') p.listeners.push(fn);
      if (type === 'onPlaybackStartExternal') p.startListeners.push(fn);
    },
    removeEventListener(type, fn) { p.listeners = p.listeners.filter((f) => f !== fn); }
  });
  // As the TV player: PLAYING, then onPlaybackStartExternal, after which the
  // app sets its own start-up subtitles (opts.appDecision, 1 s later).
  p.emit = (state) => {
    p.state = state;
    p.listeners.slice().forEach((fn) => { fn(state); });
    if (state !== 1 || opts.noStartEvent || p.started === p.videoId) return;
    p.started = p.videoId;
    p.startListeners.slice().forEach((fn) => { fn(); });
    if (opts.appDecision) p.win.setTimeout(() => opts.appDecision(p), 1000);
  };
  return p;
}

async function boot(cfg, opts = {}) {
  const warnings = [];
  const page = opts.page || 'WEB_PAGE_TYPE_WATCH';
  const { win, errors, evaluate } = bootPage({
    code,
    bodyClass: page,
    inner: `\n    <div id="${PLAYER_ID}"><video></video></div>`,
    url: `https://www.youtube.com/tv#/${page === 'WEB_PAGE_TYPE_SHORTS' ? 'shorts/' : 'watch?v='}${VIDEO}`,
    ignoreNavigation: true,
    console: { warn: (...a) => warnings.push(a.map(String).join(' ')) },
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      enableDeArrow: false, thumbnailQuality: 'off', enableAutoLogin: false,
      checkForUpdates: false, showWhatsNew: false, showVideoQuality: 'off'
    }, cfg),
    fetch: 'pending',
    xhr: opts.xhr,
    evaluate: false
  });
  win.requestAnimationFrame = (cb) => setTimeout(() => cb(0), 1);
  win.cancelAnimationFrame = (id) => clearTimeout(id);
  const st = win.setTimeout.bind(win);
  const si = win.setInterval.bind(win);
  win.setTimeout = (fn, ms, ...a) => st(fn, (ms || 0) / SPEED, ...a);
  win.setInterval = (fn, ms, ...a) => si(fn, (ms || 0) / SPEED, ...a);
  const p = stubPlayer(win.document.getElementById(PLAYER_ID), opts);
  p.win = win;
  evaluate();
  // video-quality.js attaches to the player: its state changes reach the subtitles.
  for (let i = 0; i < 100 && !p.listeners.length; i++) await wait(10);
  /** Parses `text` in the page, through every JSON.parse hook it installed. */
  const parse = (text) => win.JSON.parse(text);
  return { win, p, errors, warnings, parse };
}

/**
 * A clock the test moves: from now on the page's setTimeout and Date.now
 * follow advance(ms) only. A timer set before stays on the real clock.
 */
function manualClock(win) {
  let now = win.Date.now();
  let seq = 0;
  const timers = [];
  const realClear = win.clearTimeout.bind(win);
  win.Date.now = () => now;
  win.setTimeout = (fn, ms, ...a) => {
    const id = 'manual' + ++seq;
    timers.push({ id, at: now + (ms || 0), fn, a });
    return id;
  };
  win.clearTimeout = (id) => {
    const i = timers.findIndex((x) => x.id === id);
    if (i !== -1) timers.splice(i, 1);
    else realClear(id);
  };
  return {
    async advance(ms) {
      const end = now + ms;
      for (; ;) {
        timers.sort((x, y) => x.at - y.at);
        if (!timers.length || timers[0].at > end) break;
        const next = timers.shift();
        now = next.at;
        next.fn(...next.a);
        // What the callback starts on the real clock (an animation frame) gets to run.
        await wait(10);
      }
      now = end;
    }
  };
}

/**
 * An XMLHttpRequest as a browser's, in what the player and the app go by. open() starts it
 * anew: readyState 1, no status, no headers. An answer: readyState 4, 'readystatechange',
 * then 'load' and 'loadend' unless a listener has opened it anew. { network: true }: the
 * same with status 0, then 'error' and 'loadend' in any case. abort() ends one that runs,
 * and says nothing of one not sent.
 */
function browserXHR(answer, delay = 5) {
  return class {
    constructor() { Object.assign(this, { listeners: [], readyState: 0, status: 0, response: '', withCredentials: false }); }
    addEventListener(type, fn) { this.listeners.push([type, fn]); }
    tell(type) { this.listeners.slice().forEach(([on, fn]) => { if (on === type) fn.call(this, { type, target: this }); }); }
    open(method, url) { Object.assign(this, { method, url: String(url), headers: {}, readyState: 1, status: 0, response: '' }); }
    setRequestHeader(name, value) { this.headers[name] = value; }
    getResponseHeader() { return null; }
    send() {
      const a = answer(this);
      if (!a) return;
      this.running = setTimeout(() => {
        Object.assign(this, { running: null, readyState: 4, status: a.network ? 0 : a.status, response: a.body || '' });
        this.tell('readystatechange');
        if (a.network) this.tell('error');
        else if (this.readyState === 4) this.tell('load');
        if (a.network || this.readyState === 4) this.tell('loadend');
      }, delay);
    }
    abort() {
      this.aborted = true;
      if (!this.running) return;
      clearTimeout(this.running);
      Object.assign(this, { running: null, readyState: 4, status: 0, response: '' });
      this.tell('readystatechange');
      this.tell('loadend');
      this.readyState = 0;
    }
  };
}

const PICKED = 'yt-player-caption-language-preferences';

/**
 * YouTube's player and its app where subtitles are concerned: the default track
 * of an answer goes on as the video loads; each track put on is asked for, and
 * another one breaks that request off; a refusal leaves the track on with nothing
 * shown; a second after the start the app puts on the track last picked in its
 * menu, else the player's default.
 *
 * `server` answers a request by its short name: 'en', 'en asr', 'en>hu', `delay`
 * ms later.
 */
async function bootTv(cfg, server, delay) {
  const named = (url) => {
    const q = new URL(url).searchParams;
    return q.get('lang') + (q.get('kind') ? ' asr' : '') + (q.get('tlang') ? '>' + q.get('tlang') : '');
  };
  // on: what shows; asked: every request; read: the answers that reached the player; said: the app's messages.
  const tv = { on: null, asked: [], read: [], said: [], sound: null, picked: null, video: VIDEO };
  // sent: every subtitle request that goes out and what it carries, also one sent again.
  tv.sent = [];
  const Request = browserXHR((sent) => {
    if (!/\/api\/timedtext/.test(sent.url)) return null;
    tv.sent.push({ name: named(sent.url), video: new URL(sent.url).searchParams.get('v'), visitor: sent.headers['X-Goog-Visitor-Id'], withCredentials: sent.withCredentials });
    return server(named(sent.url), tv.sent.length);
  }, delay);
  const env = await boot(cfg, { xhr: Request, appDecision: () => tv.decide() });
  const { p, win } = env;
  const el = win.document.getElementById(PLAYER_ID);
  const session = win.sessionStorage;
  let request = null;
  const putOn = (t) => {
    if (request) request.abort();
    request = null;
    tv.on = t;
    if (!t) return;
    const mine = request = new win.XMLHttpRequest();
    // An answer counts at 'loadend', and only with readyState 4.
    mine.addEventListener('loadend', () => { if (mine.readyState === 4 && !mine.aborted) tv.read.push(`${named(mine.url)} ${mine.status}`); });
    mine.open('GET', t.url + (t.translationLanguage ? '&tlang=' + t.translationLanguage.languageCode : '') + '&fmt=json3');
    mine.withCredentials = true;
    mine.setRequestHeader('X-Goog-Visitor-Id', 'visitor');
    // What comes right after the answer, before any timer of the page.
    mine.addEventListener('loadend', () => { if (tv.next) tv.next(); });
    tv.asked.push(named(mine.url));
    mine.send();
  };
  const given = (t) => (t ? {
    languageCode: t.languageCode, languageName: t.languageName, displayName: t.languageName + (t.translationLanguage ? ' >> Magyar' : ''),
    kind: t.kind, vss_id: t.vssId, ...(t.translationLanguage && { translationLanguage: t.translationLanguage })
  } : {});
  const listed = (asr) => [false, true].slice(0, asr ? 2 : 1).map((speech) =>
    tv.sound.captionTracks.filter((t) => (t.kind === 'asr') === speech)).flat();
  // The first in the language, a later one only when it has the same name; the one already on is not asked for again.
  const set = (value) => {
    if (!value.languageCode) return putOn(null);
    let found = null;
    for (const t of listed(true)) {
      if (t.languageCode !== value.languageCode || (found && t.languageName !== value.displayName)) continue;
      found = value.translationLanguage ? Object.assign({}, t, { translationLanguage: value.translationLanguage }) : t;
    }
    if (!found || found === tv.on) return;
    // It notes the language as one the viewer picked, for its Auto-translate menu.
    const languages = tv.noted().concat((found.translationLanguage || found).languageCode);
    session.setItem(PICKED, JSON.stringify({ data: JSON.stringify(languages), creation: 1 }));
    putOn(found);
  };
  const get = (name, options) => (name === 'track' ? given(tv.on) :
    name === 'tracklist' ? listed(options && options.includeAsr).map(given) :
      name === 'serverDefaultTrack' && tv.sound.B ? given(tv.sound.B) : null);
  Object.assign(el, {
    getOption: (module, name, options) => (module === 'captions' ? get(name, options) : null),
    setOption: (module, name, value) => { p.sets.push(value); set(value); },
    getAudioTrack: () => tv.sound
  });
  Object.assign(tv, {
    /** Opens `videoId` with this answer; its default goes on. */
    load(renderer, videoId = VIDEO) {
      win.location.hash = '#/watch?v=' + videoId;
      const r = env.parse(response(renderer, videoId)).captions.playerCaptionsTracklistRenderer;
      const tracks = r.captionTracks.map((t) => t && ({ languageCode: t.languageCode, languageName: t.name.runs[0].text, kind: t.kind, vssId: t.vssId, url: t.baseUrl.replace(VIDEO, videoId) }));
      const at = r.audioTracks[0];
      p.videoId = tv.video = videoId;
      tv.sound = {
        captionTracks: at.captionTrackIndices.map((i) => tracks[i]), captionsInitialState: at.captionsInitialState,
        D: null, B: tracks[at.defaultCaptionTrackIndex] || null
      };
      putOn(at.captionsInitialState === 'CAPTIONS_INITIAL_STATE_ON_REQUIRED' ? tv.sound.B : null);
    },
    /** It plays; `ms` of the page's later. */
    async start(ms = 6500) {
      p.emit(1);
      await wait(ms / SPEED);
    },
    decide() {
      const on = tv.sound.captionsInitialState === 'CAPTIONS_INITIAL_STATE_ON_REQUIRED';
      const before = tv.picked && get('tracklist', { includeAsr: true }).find((t) => t.languageCode === tv.picked);
      set((on && (before || get('serverDefaultTrack'))) || {});
    },
    /** A track picked in YouTube's menu with OK, or with the Magic Remote's pointer. */
    pick(track, pointer) {
      const { KeyboardEvent, MouseEvent } = win;
      dispatchTrusted(win.document.body, pointer ? new MouseEvent('click', { bubbles: true }) : new KeyboardEvent('keydown', { keyCode: 13, bubbles: true }));
      tv.picked = track.languageCode;
      set(track);
    },
    listed: (id) => get('tracklist', { includeAsr: true }).find((t) => t.vss_id === id),
    /** The languages it has noted as picked. */
    noted: () => JSON.parse(JSON.parse(session.getItem(PICKED) || '{"data":"[]"}').data),
    /** The captions module drops its track, as it can while it settles. */
    drop: () => putOn(null)
  });
  new win.MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (/subtitles/i.test(node.textContent) && node.firstElementChild && node.firstElementChild.classList.contains('message')) tv.said.push(node.textContent);
      }
    }
  }).observe(win.document.body, { childList: true, subtree: true });
  return Object.assign(tv, { win, p, errors: env.errors });
}

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  // ================= The /player response =================
  {
    const env = await boot({ subtitleTranslateLang: 'hu' });
    t(n('the player stand-in is attached'), env.p.listeners.length === 1, `listeners=${env.p.listeners.length}`);

    // An ASR track first, then a human one; Hungarian in neither.
    const asr = track('en', { kind: 'asr' });
    delete asr.isTranslatable; // the TV client leaves the flag out
    const res = env.parse(response({
      captionTracks: [asr, track('de', { name: { runs: [{ text: 'Deutsch' }] } })],
      translationLanguages: [tl('en', 'English'), tl('de', 'German'), tl('fr', 'French')],
      audioTracks: [{ captionTrackIndices: [0, 1] }, { captionTrackIndices: [1] }, {}]
    }));
    const r = res.captions.playerCaptionsTracklistRenderer;
    const langs = r.translationLanguages.map((l) => l.languageCode).join(',');
    t(n('the chosen language is added to Auto-translate, at the top'), langs === 'hu,en,de,fr', langs);
    t(n('...named in the language itself, in the shape the list uses'),
      JSON.stringify(r.translationLanguages[0].languageName) === '{"runs":[{"text":"Magyar"}]}',
      JSON.stringify(r.translationLanguages[0]));
    t(n('an ASR track without the translatable flag gets it'), r.captionTracks[0].isTranslatable === true);
    t(n('a "Magyar (auto-translated)" track is added'), r.captionTracks.length === 3, String(r.captionTracks.length));
    const added = r.captionTracks[2] || {};
    let url = null;
    try { url = new URL(added.baseUrl); } catch { /* checked below */ }
    t(n('...with tlang=hu on the URL'), !!url && url.searchParams.get('tlang') === 'hu', added.baseUrl);
    t(n('...made from the human track, not the ASR one before it'),
      !!url && url.searchParams.get('lang') === 'de' && !url.searchParams.get('kind'), added.baseUrl);
    t(n('...keeping the signature of the URL it was made from'), !!url && url.searchParams.get('signature') === 'SIG', added.baseUrl);
    t(n('...as a clean Hungarian track of its own, its id naming the one it is made from'),
      added.languageCode === 'hu' && added.vssId === 't.de.hu' && added.isTranslatable === false && !('kind' in added) &&
      added.trackName === 'Magyar (auto-translated)' &&
      JSON.stringify(added.name) === '{"runs":[{"text":"Magyar (auto-translated)"}]}', JSON.stringify(added));
    t(n('...on every audio track that lists caption tracks'),
      r.audioTracks[0].captionTrackIndices.join() === '0,1,2' && r.audioTracks[1].captionTrackIndices.join() === '1,2' &&
      !('captionTrackIndices' in r.audioTracks[2]), JSON.stringify(r.audioTracks));

    // Hungarian already in the list, far down: moved up, not added twice.
    // Names given as simpleText: the new track's name follows.
    const res2 = env.parse(response({
      captionTracks: [track('en', { name: { simpleText: 'English' } })],
      translationLanguages: [tl('en', 'English', 'simple'), tl('de', 'German', 'simple'), tl('hu', 'Hungarian', 'simple'), tl('fr', 'French', 'simple')]
    }));
    const r2 = res2.captions.playerCaptionsTracklistRenderer;
    t(n('a language already in the list is moved to the top, not added twice'),
      r2.translationLanguages.map((l) => l.languageCode).join() === 'hu,en,de,fr' &&
      r2.translationLanguages[0].languageName.simpleText === 'Hungarian', JSON.stringify(r2.translationLanguages));
    t(n('a simpleText name is copied as simpleText'),
      JSON.stringify((r2.captionTracks[1] || {}).name) === '{"simpleText":"Magyar (auto-translated)"}', JSON.stringify(r2.captionTracks[1]));

    // The video has Hungarian (as hu-HU): nothing to add.
    const r3 = env.parse(response({
      captionTracks: [track('en'), track('hu-HU')], translationLanguages: [tl('en', 'English')]
    })).captions.playerCaptionsTracklistRenderer;
    t(n('a video with a hu-HU track gets no auto-translated one'), r3.captionTracks.length === 2, JSON.stringify(r3.captionTracks.map((c) => c.vssId)));

    // Only ASR to translate from: that is used.
    const r4 = env.parse(response({
      captionTracks: [track('en', { kind: 'asr' })], translationLanguages: [tl('en', 'English')]
    })).captions.playerCaptionsTracklistRenderer;
    const u4 = r4.captionTracks[1] ? new URL(r4.captionTracks[1].baseUrl) : null;
    t(n('with only an ASR track, it is the one translated'),
      !!u4 && u4.searchParams.get('kind') === 'asr' && u4.searchParams.get('tlang') === 'hu', r4.captionTracks[1] && r4.captionTracks[1].baseUrl);

    // Nothing translatable: no dead entries.
    const r5 = env.parse(response({
      captionTracks: [track('en', { isTranslatable: false })], translationLanguages: []
    })).captions.playerCaptionsTracklistRenderer;
    t(n('no translatable track and an empty list: nothing added'),
      r5.captionTracks.length === 1 && r5.translationLanguages.length === 0, JSON.stringify(r5));

    // The response inside a playerResponse (the shape of a watch-next answer).
    const r6 = env.parse(response({ captionTracks: [track('en')], translationLanguages: [tl('en', 'English')] }, VIDEO, true))
      .playerResponse.captions.playerCaptionsTracklistRenderer;
    t(n('a response inside playerResponse is edited too'),
      r6.captionTracks.length === 2 && r6.translationLanguages[0].languageCode === 'hu', JSON.stringify(r6.translationLanguages));

    // No captions: the response as it came.
    const plain = response({}).replace('"captions":{"playerCaptionsTracklistRenderer":{}},', '');
    t(n('a response with no captions is left as it came'),
      JSON.stringify(env.parse(plain)) === JSON.stringify(JSON.parse(plain)) && plain.indexOf('captions') === -1);
    // A small blob (under 1000 characters) is not looked at.
    const small = JSON.stringify({ captions: { playerCaptionsTracklistRenderer: { captionTracks: [track('en')], translationLanguages: [tl('en', 'English')] } } });
    t(n('a small blob with captions is not edited'), JSON.stringify(env.parse(small)) === small, String(small.length));
    t(n('response edits: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }

  // What the translated track is made from: the uploaded one that says what is
  // said, then the English one, then the first; speech recognition comes last.
  {
    const env = await boot({ subtitleTranslateLang: 'hu' });
    const source = (sound, ...tracks) => {
      const r = env.parse(response({
        captionTracks: tracks.map((c) => (typeof c === 'string' ? track(c) : c)), translationLanguages: [tl('en', 'English')],
        audioTracks: [{ audioTrackId: sound, captionTrackIndices: tracks.map((c, i) => i) }]
      })).captions.playerCaptionsTracklistRenderer;
      const added = r.captionTracks.slice(tracks.length).map((c) => new URL(c.baseUrl).searchParams);
      return added.map((q) => `${q.get('lang')}${q.get('kind') ? ' asr' : ''}>${q.get('tlang')}`).join();
    };
    const enAsr = track('en', { kind: 'asr' });
    const got = [
      source('es-419.4', 'ar', 'de', 'en', 'es', enAsr), source('zh-TW.4', 'ar', 'en', 'zh-Hant'), source('fr.4', 'ar', 'de', 'en-GB', 'es', enAsr),
      source('fr.4', enAsr, 'ar', 'de'), source('es.4', 'ar', 'en', track('es', { isTranslatable: false })), source('en.4', enAsr)
    ].join();
    t(n('translated from the uploaded track in the language spoken, else in English, else the first, else speech recognition'),
      got === 'es>hu,zh-Hant>hu,en-GB>hu,ar>hu,en>hu,en asr>hu', got);
    const codes = [source('he.4', 'ar', 'en', 'iw'), source('nb-NO.4', 'ar', 'en', 'no'), source('iw.4', 'ar', 'en', 'he')].join();
    t(n('...also when the sound has another code for the language than its track'), codes === 'iw>hu,no>hu,he>hu', codes);
    env.win.close();
  }

  // A dubbed video has a speech recognition track for each of its sounds, timed
  // to that sound: here a Spanish original and its English dub.
  {
    const dub = (plays, lists = [[0], [1]]) => ({
      captionTracks: [track('en', { kind: 'asr' }), track('es', { kind: 'asr' })],
      translationLanguages: [tl('en', 'English')],
      audioTracks: [{ audioTrackId: 'en.3', captionTrackIndices: lists[0] }, { audioTrackId: 'es.4', captionTrackIndices: lists[1] }],
      defaultAudioTrackIndex: plays
    });
    const seen = (res) => {
      const r = res.captions.playerCaptionsTracklistRenderer;
      return r.captionTracks.slice(2).map((c) => (c ? new URL(c.baseUrl).searchParams.get('lang') + '>' + c.languageCode : '')).join() +
        ' starts:' + r.audioTracks.map((at) => at.defaultCaptionTrackIndex).join();
    };
    const parse = (env, renderer) => seen(env.parse(response(renderer)));
    const START = { subtitlesAtStart: 'translated' };

    let env = await boot(Object.assign({ subtitleTranslateLang: 'hu' }, START));
    let got = parse(env, dub(1));
    t(n('a dubbed video, the original plays: translated from its own speech recognition, not the dub\'s'), got === 'es>hu starts:2,2', got);
    got = parse(env, dub(0));
    t(n('...the dub plays: from the dub\'s'), got === 'en>hu starts:2,2', got);
    env.win.close();

    env = await boot(Object.assign({ subtitleTranslateLang: 'en' }, START));
    got = parse(env, dub(1));
    t(n('...in English: the dub\'s own track is not one for the Spanish sound, a translated one is added and starts'), got === 'es>en starts:2,2', got);
    got = parse(env, dub(0));
    t(n('...the dub plays: its own track is, nothing is added'), got === ' starts:0,0', got);
    // Nothing said about the sound that plays, or one sound only, which the recognition is of.
    const single = dub(0, [[1]]);
    single.audioTracks.pop();
    got = [parse(env, dub(1, [[0], []])), parse(env, dub(1, [[0], undefined])), parse(env, single)].join();
    t(n('...no tracks listed for the sound that plays, or a video with one sound: nothing is left out'),
      got === ' starts:0,0, starts:0,0, starts:0', got);
    const odd = dub(1);
    odd.captionTracks.push(null);
    got = parse(env, odd);
    t(n('...with an empty entry in the list: the same'), got === ',es>en starts:3,3', got);
    // The only track of the Spanish sound may not be translated: there is nothing to start.
    const fixed = dub(1);
    fixed.captionTracks[1] = track('es', { isTranslatable: false });
    got = parse(env, fixed);
    t(n('...with nothing to translate for the sound that plays: starts without, not with the dub\'s'), got === ' starts:,', got);
    env.win.close();

    // Original language on: the formats say the original plays, though the dub is the default.
    env = await boot(Object.assign({ subtitleTranslateLang: 'en', forceOriginalAudio: true }, START));
    const body = JSON.parse(response(dub(0)));
    body.responseContext = {}; // as in every real response: the format filter looks only at those
    body.streamingData = {
      adaptiveFormats: [{ itag: 251, audioTrack: { id: 'en.3', audioIsDefault: true } },
        { itag: 250, audioTrack: { id: 'es.4' }, xtags: Buffer.from('\n\x05acont\x12\x08original').toString('base64url') }] // acont=original
    };
    got = seen(env.parse(JSON.stringify(body)));
    t(n('...the dub is the default, but Original language is on: translated from the original\'s'), got === 'es>en starts:2,2', got);
    // Captions that list the dub only: the formats still say what the original speaks.
    const listed = body.captions.playerCaptionsTracklistRenderer;
    listed.captionTracks = [track('ar'), track('es')];
    listed.audioTracks.pop();
    got = seen(env.parse(JSON.stringify(body)));
    t(n('...also when the captions do not list the original sound: from the uploaded Spanish ones'), got === 'es>en starts:2', got);
    env.win.close();
  }

  // The other codes a video's own track can carry: no translated copy beside it.
  for (const [lang, codes, not] of [
    ['zh-Hans', ['zh-CN', 'zh-SG', 'zh-Hans-CN'], ['zh', 'zh-TW', 'zh-HK', 'zh-Hant']], ['no', ['nb', 'nn', 'nb-NO'], ['nl']],
    ['zh-Hant', ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant-HK'], ['zh', 'zh-CN', 'zh-SG', 'zh-Hans']], ['iw', ['he', 'he-IL'], ['hu']],
    ['fil', ['tl', 'fil-PH'], ['fi', 'tr']]
  ]) {
    const env = await boot({ subtitleTranslateLang: lang });
    const own = (code) => env.parse(response({ captionTracks: [track(code)], translationLanguages: [tl(lang, 'x')] }))
      .captions.playerCaptionsTracklistRenderer.captionTracks.length === 1;
    t(n(`${lang}: a track in ${codes.join(', ')} is one in the language`), codes.every(own), codes.filter((c) => !own(c)).join());
    t(n(`${lang}: one in ${not.join(', ')} is not`), !not.some(own), not.filter(own).join());
    env.win.close();
  }

  // A language with a dash: zh-Hans is not zh-Hant.
  {
    const env = await boot({ subtitleTranslateLang: 'zh-Hans' });
    const r = env.parse(response({
      captionTracks: [track('zh-Hant')], translationLanguages: [tl('zh-Hant', 'Chinese (Traditional)')]
    })).captions.playerCaptionsTracklistRenderer;
    t(n('zh-Hans: a zh-Hant track does not count, a zh-Hans one is added'),
      r.captionTracks.length === 2 && r.captionTracks[1].vssId === 't.zh-Hant.zh-Hans' &&
      r.translationLanguages[0].languageName.runs[0].text === '中文 简体', JSON.stringify(r.captionTracks.map((c) => c.vssId)));
    env.win.close();
  }

  // The languages the TV app leaves out, picked in the settings: each is asked
  // of YouTube by the code it knows (iw for Hebrew), and named in itself.
  {
    const env = await boot({});
    const language = setting(env.win, 'subtitleTranslateLang');
    const names = language.list().map((line) => line.name);
    const got = ['Català (Catalan)', 'Eesti (Estonian)', 'Latviešu (Latvian)', 'Lietuvių (Lithuanian)', 'עברית (Hebrew)', 'فارسی (Persian)', 'اردو (Urdu)',
      'বাংলা (Bengali)', 'தமிழ் (Tamil)', 'తెలుగు (Telugu)', 'Bahasa Melayu (Malay)', 'Filipino', '中文 繁體 (Chinese, Traditional)', 'Kiswahili (Swahili)', 'Afrikaans']
      .map((name) => {
        if (names.indexOf(name) === -1) return 'no ' + name;
        language.pick(name);
        const added = env.parse(response({ captionTracks: [track('en')], translationLanguages: [tl('en', 'English')] }))
          .captions.playerCaptionsTracklistRenderer.captionTracks[1];
        return new URL(added.baseUrl).searchParams.get('tlang') + ' ' + added.name.runs[0].text.replace(' (auto-translated)', '');
      }).join();
    t(n('15 more languages: each is added under YouTube\'s code for it, in its own name'),
      got === 'ca Català,et Eesti,lv Latviešu,lt Lietuvių,iw עברית,fa فارسی,ur اردو,bn বাংলা,ta தமிழ்,te తెలుగు,ms Bahasa Melayu,fil Filipino,zh-Hant 中文 繁體,sw Kiswahili,af Afrikaans',
      got);
    t(n('the list: Off and 47 languages, no name twice'), names.length === 48 && new Set(names).size === 48 && names[0] === 'Off', names.length + ' ' + names.join());
    env.win.close();
  }

  // Off, or a language the setting does not offer: the response is not touched.
  for (const lang of ['off', 'xx']) {
    const env = await boot({ subtitleTranslateLang: lang });
    const text = response({ captionTracks: [track('en')], translationLanguages: [tl('en', 'English')] });
    t(n(`language "${lang}": the response is left as it came`), JSON.stringify(env.parse(text)) === JSON.stringify(JSON.parse(text)));
    env.win.close();
  }

  // ================= Turning the subtitles on =================
  const AUTO = { subtitleTranslateLang: 'hu', subtitlesAtStart: 'translated' };
  const huAsr = { languageCode: 'hu', kind: 'asr', vss_id: 'a.hu' };
  const huHuman = { languageCode: 'hu', vss_id: '.hu' };
  const huTranslated = { languageCode: 'en', vss_id: '.en', translationLanguage: { languageCode: 'hu' } };
  // A real time for N of the page's (sped up) milliseconds.
  const pageMs = (ms) => wait(ms / SPEED + 20);

  {
    const env = await boot(AUTO, { tracklist: [{ languageCode: 'en', vss_id: '.en' }, huTranslated, huAsr, huHuman] });
    const { p } = env;
    p.emit(1);
    await pageMs(100);
    t(n('just after the start: nothing yet (the app sets its own subtitles first)'), p.sets.length === 0 && p.loads.length === 0,
      JSON.stringify(p.sets));
    await pageMs(1150);
    t(n('on PLAYING the captions module is loaded'), p.loads.indexOf('captions') !== -1, p.loads.join());
    t(n('the human Hungarian track is turned on, once'), p.sets.length === 1 && p.sets[0] === p.tracklist[3],
      JSON.stringify(p.sets));

    // The player drops the track by itself while its captions settle: put back once.
    p.track = null;
    await pageMs(700);
    t(n('the track dropped by the player is put back'), p.sets.length === 2 && p.track === p.tracklist[3], JSON.stringify(p.sets));
    p.track = null;
    await pageMs(1500);
    t(n('...only once'), p.sets.length === 2 && p.track === null, JSON.stringify(p.sets));

    p.emit(2);
    p.emit(1);
    await pageMs(1000);
    t(n('paused and played again: the same video is not tried again'), p.sets.length === 2, JSON.stringify(p.sets));

    // Another video in the same player, on the watch page.
    p.videoId = VIDEO2;
    p.tracklist = [huAsr];
    p.emit(3);
    p.emit(1);
    await pageMs(1250);
    t(n('another video: its own try, the ASR track when that is all there is'),
      p.sets.length === 3 && p.sets[2] === huAsr, JSON.stringify(p.sets));
    t(n('turning on: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }

  // The TV app turns its own start-up subtitles off 1 s after the start: the
  // track is turned on after that, so it does not show, go off and come back.
  {
    const order = [];
    const env = await boot(AUTO, {
      tracklist: [huHuman],
      appDecision: (pl) => { order.push('app off'); pl.track = {}; }
    });
    const set = env.p.win.document.getElementById(PLAYER_ID).setOption;
    env.win.document.getElementById(PLAYER_ID).setOption = (...a) => { order.push('ours'); return set(...a); };
    env.p.emit(1);
    await pageMs(2500);
    t(n("the app's own start-up subtitles come first, then the track, turned on once"),
      order.join() === 'app off,ours' && env.p.sets.length === 1 && env.p.track === huHuman, order.join() + ' ' + JSON.stringify(env.p.sets));
    env.win.close();
  }

  // The player remembers subtitles being on and starts with YouTube's own
  // track: dropped at once (Translated, and Off), not when picked by hand later.
  for (const [mode, then] of [['translated', 'the Hungarian track later'], ['off', 'nothing later']]) {
    const en = { languageCode: 'en', vss_id: '.en' };
    const env = await boot(Object.assign({}, AUTO, { subtitlesAtStart: mode }), { tracklist: [en, huHuman], track: en });
    env.p.emit(1);
    await wait(20);
    const first = JSON.stringify(env.p.sets);
    await pageMs(1500);
    const later = env.p.sets.slice(1);
    dispatchTrusted(env.win.document.body, new env.win.KeyboardEvent('keydown', { keyCode: 13, bubbles: true }));
    env.p.track = en; // picked by hand
    env.p.emit(2);
    env.p.emit(1);
    await pageMs(1500);
    t(n(`${mode}: YouTube's own track at the start goes at once, then ${then}`),
      first === '[{}]' && (mode === 'off' ? later.length === 0 : later.length === 1 && later[0] === huHuman), `${first} ${JSON.stringify(later)}`);
    t(n(`${mode}: picked by hand after that: left alone`), env.p.track === en, JSON.stringify(env.p.sets));
    env.win.close();
  }

  // A player that never sends onPlaybackStartExternal: turned on a while after
  // PLAYING, on a clock moved by hand.
  {
    const env = await boot(AUTO, { tracklist: [huHuman], noStartEvent: true });
    const clock = manualClock(env.win);
    env.p.emit(1);
    await wait(30);
    await clock.advance(2499);
    const early = env.p.sets.length;
    await clock.advance(301);
    t(n('no start event: the track 2.5 s after PLAYING'), early === 0 && env.p.sets.length === 1,
      `by 2499 ms: ${early} sets, by 2800 ms: ${env.p.sets.length}`);
    env.win.close();
  }

  // The start event belongs to its video: B playing 500 ms after A's start
  // event, with none of its own, waits the full 2.5 s, not A's remaining 650 ms.
  {
    const env = await boot(AUTO, { tracklist: [huHuman] });
    const clock = manualClock(env.win);
    env.p.emit(1);
    await wait(30);
    await clock.advance(500);
    env.p.videoId = VIDEO2;
    env.p.started = VIDEO2; // no start event for B
    env.p.emit(3);
    env.p.emit(1);
    await wait(30);
    await clock.advance(2400);
    const early = env.p.sets.length;
    await clock.advance(400);
    t(n("another video without a start event: not timed from the one before's"), early === 0 && env.p.sets.length === 1,
      `by 2400 ms: ${early} sets, by 2800 ms: ${env.p.sets.length}`);
    env.win.close();
  }

  // Next while A's start-up wait runs: A's handling does not fire for B, which
  // is still loading, and B's own start-up turns its subtitles on.
  {
    const env = await boot(AUTO, { tracklist: [huHuman] });
    const clock = manualClock(env.win);
    env.p.emit(1);
    await wait(30);
    await clock.advance(500);
    dispatchTrusted(env.win.document.body, new env.win.KeyboardEvent('keydown', { keyCode: 13, bubbles: true }));
    env.p.videoId = VIDEO2;
    env.p.emit(3);
    await clock.advance(1000); // A's 1150 ms pass while B loads
    const during = env.p.sets.length;
    env.p.emit(1);
    await wait(30);
    await clock.advance(2000);
    t(n('Next while the start-up wait runs: the next video still gets its own start-up'), during === 0 && env.p.sets.length === 1,
      `while loading: ${during} sets, after its start: ${JSON.stringify(env.p.sets)}`);
    env.win.close();
  }

  // Next pressed during a video's first second: the next video still gets its
  // subtitles (that key was for the video before).
  {
    const huOther = { languageCode: 'hu', vss_id: '.hu2' };
    const env = await boot(AUTO, { tracklist: [huHuman] });
    env.p.emit(1);
    await pageMs(500);
    dispatchTrusted(env.win.document.body, new env.win.KeyboardEvent('keydown', { keyCode: 13, bubbles: true }));
    env.p.videoId = VIDEO2;
    env.p.tracklist = [huOther];
    env.p.emit(3);
    env.p.emit(1);
    await pageMs(2500);
    t(n('Next in the first second: the next video gets its track'), env.p.sets.length === 1 && env.p.sets[0] === huOther, JSON.stringify(env.p.sets));
    env.win.close();
  }

  // A tile's preview started, then the video opened from it with OK while the preview's start-up
  // wait runs: the OK opened it, and is no reason to leave its subtitles alone.
  for (const [how, okAfter] of [['which carries on', 400], ['loaded again', 400], ['loaded again', 1300]]) {
    const env = await boot(AUTO, { tracklist: [huHuman] });
    const { win, p } = env;
    const clock = manualClock(win);
    const page = async (cls, hash) => {
      win.history.replaceState(null, '', hash);
      win.document.body.className = cls;
      await wait(30);
    };
    p.emit(1);
    await wait(30);
    await clock.advance(3500);
    const first = p.sets.length;
    p.track = {};
    p.state = 0;
    await page('WEB_PAGE_TYPE_BROWSE', '#/');
    await clock.advance(6000);
    win.document.querySelector('video').dispatchEvent(new win.Event('emptied'));
    p.videoId = VIDEO2;
    p.emit(3);
    p.emit(1);
    await wait(30);
    await clock.advance(okAfter);
    const before = p.sets.length;
    dispatchTrusted(win.document.body, new win.KeyboardEvent('keydown', { keyCode: 13, bubbles: true }));
    await clock.advance(50);
    await page('WEB_PAGE_TYPE_WATCH', '#/watch?v=' + VIDEO2);
    if (how === 'loaded again') {
      p.started = null;
      for (const state of [-1, 3]) p.emit(state);
      await clock.advance(300);
      p.emit(1);
      await wait(30);
    }
    await clock.advance(4000);
    t(n(`opened from its preview (${how}) ${okAfter} ms after that started: the track goes on`), first === 1 && p.sets.length === before + 1 && p.track === huHuman,
      `${first} ${before} ${JSON.stringify(p.sets)}`);
    win.close();
  }

  // Off: subtitles the app turns on a second after the start are turned off
  // again, unless a key was pressed.
  for (const key of [false, true]) {
    const en = { languageCode: 'en', vss_id: '.en' };
    const env = await boot(Object.assign({}, AUTO, { subtitlesAtStart: 'off' }), { tracklist: [en], appDecision: (pl) => { pl.track = en; } });
    env.p.emit(1);
    if (key) {
      await pageMs(300);
      dispatchTrusted(env.win.document.body, new env.win.KeyboardEvent('keydown', { keyCode: 13, bubbles: true }));
    }
    await pageMs(2500);
    t(n(key ? 'Off, a key pressed before the app turns subtitles on: left on' : 'Off: subtitles the app turns on are turned off again'),
      key ? env.p.track === en && env.p.sets.length === 0 : JSON.stringify(env.p.track) === '{}' && env.p.sets.length === 1, JSON.stringify(env.p.sets));
    env.win.close();
  }

  // Translated: the opened video's response starts with the Hungarian track,
  // turned on, so the player puts it on as it loads; YouTube's own default goes
  // from any other response (a tile preview, the video behind "Who's watching").
  {
    const KEY = 'yt-html5-player-modules::subtitlesModuleData::module-enabled';
    const caps = () => ({
      captionTracks: [track('en'), track('hu', { kind: 'asr' })],
      translationLanguages: [tl('en', 'English')],
      audioTracks: [{ captionTrackIndices: [0, 1], defaultCaptionTrackIndex: 0, captionsInitialState: 'CAPTIONS_INITIAL_STATE_ON_RECOMMENDED' }]
    });
    const env = await boot(AUTO);
    env.win.localStorage.setItem(KEY, 'false');
    const opened = env.parse(response(caps())).captions.playerCaptionsTracklistRenderer;
    const at = opened.audioTracks[0];
    t(n('Translated, the opened video: starts with the Hungarian track, turned on'),
      at.defaultCaptionTrackIndex === 1 && at.captionsInitialState === 'CAPTIONS_INITIAL_STATE_ON_REQUIRED', JSON.stringify(at));
    t(n('...and the player told subtitles were on, so it turns that track on as it loads'), env.win.localStorage.getItem(KEY) === 'true');

    env.win.localStorage.setItem(KEY, 'false');
    const other = env.parse(response(caps(), VIDEO2)).captions.playerCaptionsTracklistRenderer.audioTracks[0];
    t(n("Translated, another video (a preview): YouTube's default dropped, subtitles start off"),
      other.defaultCaptionTrackIndex === undefined && other.captionsInitialState === 'CAPTIONS_INITIAL_STATE_OFF_RECOMMENDED' &&
      env.win.localStorage.getItem(KEY) === 'false', JSON.stringify(other));

    // A playlist's address can name no video: the one that loads is its first.
    env.win.location.hash = '#/watch?list=PL0123456789A';
    const listed = env.parse(response(caps(), VIDEO2)).captions.playerCaptionsTracklistRenderer.audioTracks[0];
    t(n('Translated, a playlist with no video in its address: its video starts with the Hungarian track'),
      listed.defaultCaptionTrackIndex === 1 && listed.captionsInitialState === 'CAPTIONS_INITIAL_STATE_ON_REQUIRED', JSON.stringify(listed));
    env.win.location.hash = '#/';
    const onHome = env.parse(response(caps(), VIDEO2)).captions.playerCaptionsTracklistRenderer.audioTracks[0];
    t(n('...a preview on Home starts off'), onHome.defaultCaptionTrackIndex === undefined, JSON.stringify(onHome));
    env.win.location.hash = '#/watch?v=' + VIDEO;

    env.win.document.body.className = 'WEB_PAGE_TYPE_ACCOUNT_SELECTOR';
    const picker = env.parse(response(caps())).captions.playerCaptionsTracklistRenderer.audioTracks[0];
    t(n("Translated, the video loading behind Who's watching: starts off"),
      picker.defaultCaptionTrackIndex === undefined && picker.captionsInitialState === 'CAPTIONS_INITIAL_STATE_OFF_RECOMMENDED', JSON.stringify(picker));
    env.win.close();
  }
  {
    const env = await boot({ subtitleTranslateLang: 'hu', subtitlesAtStart: 'youtube' });
    const caps = { captionTracks: [track('en'), track('hu')], audioTracks: [{ captionTrackIndices: [0, 1], defaultCaptionTrackIndex: 0 }] };
    const at = env.parse(response(caps)).captions.playerCaptionsTracklistRenderer.audioTracks[0];
    t(n("YouTube's Choice: the response's default is left as it is"), at.defaultCaptionTrackIndex === 0 && at.captionsInitialState === undefined, JSON.stringify(at));
    env.win.close();
  }

  // No Subtitles on Videos in That Language: the language the video starts
  // speaking, from the default audio track's id (a dub ".3", the original ".4")
  // or, with one sound only, the speech recognition track.
  {
    const SAME = Object.assign({ noSubtitlesSpokenLanguage: true }, AUTO);
    const dubbed = (defaultIndex) => ({
      captionTracks: [track('hu', { kind: 'asr' }), track('de')],
      audioTracks: [{ captionTrackIndices: [0, 1], audioTrackId: 'de.3' }, { captionTrackIndices: [0, 1], audioTrackId: 'hu.4' }],
      defaultAudioTrackIndex: defaultIndex
    });
    const startsOff = (at) => at.defaultCaptionTrackIndex === undefined && at.captionsInitialState === 'CAPTIONS_INITIAL_STATE_OFF_RECOMMENDED';
    const startsOn = (at) => at.defaultCaptionTrackIndex === 0 && at.captionsInitialState === 'CAPTIONS_INITIAL_STATE_ON_REQUIRED';
    // The formats of a dubbed video: the German dub is the default; xtags (a
    // protobuf with "acont" "original") mark the Hungarian original, or nothing does.
    const ORIGINAL_XTAGS = Buffer.from('\n\x05acont\x12\x08original').toString('base64url');
    const withFormats = (renderer, xtags) => {
      const body = JSON.parse(response(renderer));
      body.responseContext = {}; // as in every real response: the format filter looks only at those
      body.streamingData = {
        adaptiveFormats: [
          { itag: 251, audioTrack: { id: 'de.3', audioIsDefault: true } },
          Object.assign({ itag: 250, audioTrack: { id: 'hu.4', audioIsDefault: false } }, xtags ? { xtags: ORIGINAL_XTAGS } : {})
        ]
      };
      return JSON.stringify(body);
    };

    let env = await boot(SAME, { tracklist: [huAsr] });
    let r = env.parse(response(dubbed(1))).captions.playerCaptionsTracklistRenderer;
    t(n('in that language, the original Hungarian sound: starts without subtitles'), r.audioTracks.every(startsOff), JSON.stringify(r.audioTracks));
    env.p.emit(1);
    await pageMs(2500);
    t(n('...and none are turned on after the start'), env.p.sets.length === 0 && env.p.loads.indexOf('captions') === -1,
      `sets=${JSON.stringify(env.p.sets)} loads=${env.p.loads.join()}`);
    t(n('in that language: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();

    env = await boot(SAME, { tracklist: [huAsr] });
    r = env.parse(response(dubbed(0))).captions.playerCaptionsTracklistRenderer;
    t(n('a German dub plays first: Hungarian subtitles as before'), r.audioTracks.every(startsOn), JSON.stringify(r.audioTracks));
    env.win.close();

    env = await boot(Object.assign({ forceOriginalAudio: true }, SAME), { tracklist: [huAsr] });
    const parsedOriginal = env.parse(withFormats(dubbed(0), true));
    r = parsedOriginal.captions.playerCaptionsTracklistRenderer;
    t(n('the dub first, but Prefer Original Audio over Dubbed keeps the Hungarian original: no subtitles'),
      r.audioTracks.every(startsOff), JSON.stringify(r.audioTracks));
    // With Ad Blocking off (as in every case here) the format filter still runs: only the original plays.
    const kept = parsedOriginal.streamingData.adaptiveFormats.map((x) => x.audioTrack.id);
    t(n('...and with Ad Blocking off only the Hungarian original\'s formats are left'), kept.join() === 'hu.4', kept.join());
    env.win.close();

    // No xtags: Prefer Original Audio keeps the default track, the German dub,
    // so that is what plays, whatever the track ids say.
    env = await boot(Object.assign({ forceOriginalAudio: true }, SAME), { tracklist: [huAsr] });
    r = env.parse(withFormats(dubbed(0), false)).captions.playerCaptionsTracklistRenderer;
    t(n('Prefer Original Audio with no xtags: the German default plays, Hungarian subtitles as before'),
      r.audioTracks.every(startsOn), JSON.stringify(r.audioTracks));
    env.win.close();

    // Several sounds without ids: the Hungarian speech recognition track may be
    // another sound's than the one that plays, so it does not count.
    env = await boot(SAME, { tracklist: [huAsr] });
    r = env.parse(response({
      captionTracks: [track('hu', { kind: 'asr' }), track('de')],
      audioTracks: [{ captionTrackIndices: [0, 1] }, { captionTrackIndices: [0, 1] }]
    })).captions.playerCaptionsTracklistRenderer;
    t(n('several sounds without track ids: the speech recognition language is not guessed, Hungarian subtitles as before'),
      r.audioTracks.every(startsOn), JSON.stringify(r.audioTracks));
    env.win.close();

    // One sound, no track id: the speech recognition track says Hungarian.
    const single = () => ({ captionTracks: [track('en'), track('hu', { kind: 'asr' })], audioTracks: [{ captionTrackIndices: [0, 1] }] });
    env = await boot(SAME, { tracklist: [huAsr] });
    r = env.parse(response(single())).captions.playerCaptionsTracklistRenderer;
    t(n('one Hungarian sound (speech recognition in Hungarian): starts without subtitles'), startsOff(r.audioTracks[0]), JSON.stringify(r.audioTracks));
    env.win.close();
    env = await boot(AUTO, { tracklist: [huAsr] });
    r = env.parse(response(single())).captions.playerCaptionsTracklistRenderer;
    t(n('...the switch off: the Hungarian track as before'), r.audioTracks[0].defaultCaptionTrackIndex === 1, JSON.stringify(r.audioTracks));
    env.win.close();

    // The player starts with the Hungarian track it remembers: it goes too.
    env = await boot(SAME, { tracklist: [huAsr], track: huAsr });
    env.parse(response(single()));
    env.p.emit(1);
    await pageMs(2500);
    t(n("in that language, the player's own Hungarian track on at the start: turned off"),
      env.p.sets.length === 1 && env.p.track && env.p.track.languageCode === undefined, JSON.stringify(env.p.sets));
    env.win.close();

    // The switch turned off after the response was read (YouTube reuses it
    // when the video is opened again): the Hungarian track comes on.
    env = await boot(SAME, { tracklist: [huAsr] });
    env.parse(response(single()));
    const spoken = setting(env.win, 'noSubtitlesSpokenLanguage');
    t(n('the switch is in the settings, on'), spoken.checked);
    spoken.set(false);
    env.p.emit(1);
    await pageMs(2500);
    t(n('the switch turned off after the response: the Hungarian track is turned on'), env.p.sets.length === 1 && env.p.sets[0] === huAsr,
      JSON.stringify(env.p.sets));
    env.win.close();

    // Another video's response does not count for this one.
    env = await boot(SAME, { tracklist: [huAsr] });
    env.parse(response(single(), VIDEO2));
    env.p.emit(1);
    await pageMs(2500);
    t(n('only that video is left without: another one gets its Hungarian track'), env.p.sets.length === 1 && env.p.sets[0] === huAsr,
      JSON.stringify(env.p.sets));
    env.win.close();

    // Another Auto-Translate language picked after the response was read: the
    // video does not speak that one, so its subtitles are turned on (English,
    // the next one in the list).
    const enTrack = { languageCode: 'en', vss_id: '.en' };
    env = await boot(SAME, { tracklist: [huAsr, enTrack] });
    env.parse(response(single()));
    const before = setting(env.win, 'subtitleTranslateLang').value;
    const next = setting(env.win, 'subtitleTranslateLang').step();
    env.p.emit(1);
    await pageMs(2500);
    t(n('another target language picked since: subtitles are turned on'), next !== before && env.p.sets.length === 1 && env.p.sets[0] === enTrack,
      JSON.stringify(env.p.sets));
    env.win.close();

    // The switch turned off before the start, and a player whose API lists no
    // tracks: the response's Hungarian track was kept, and is named.
    env = await boot(SAME, { tracklist: [] });
    env.parse(response(single()));
    setting(env.win, 'noSubtitlesSpokenLanguage').set(false);
    const clock2 = manualClock(env.win);
    env.p.emit(1);
    await wait(30);
    await clock2.advance(6000);
    const s2 = env.p.sets[0] || {};
    t(n('the switch off before the start, no tracklist from the API: the response\'s Hungarian track is turned on'),
      env.p.sets.length === 1 && s2.languageCode === 'hu' && s2.kind === 'asr', JSON.stringify(env.p.sets));
    env.win.close();

    // The switch turned on after the response was read (with it off then): the
    // video's language was kept, so it starts without subtitles all the same.
    env = await boot(AUTO, { tracklist: [huAsr] });
    env.parse(response(single()));
    const known = setting(env.win, 'noSubtitlesSpokenLanguage').set(true).checked;
    env.p.emit(1);
    await pageMs(2500);
    t(n('the switch turned on after the response: no subtitles are turned on'), known && env.p.sets.length === 0,
      JSON.stringify(env.p.sets));
    env.win.close();

    // YouTube turns its remembered Hungarian track on after the start-up check
    // has run: the next look turns it off again.
    env = await boot(SAME, { tracklist: [huAsr] });
    const clock3 = manualClock(env.win);
    env.parse(response(single()));
    env.p.emit(1);
    await wait(30);
    await clock3.advance(1300);
    const setsAtCheck = env.p.sets.length;
    env.p.track = huAsr;
    await clock3.advance(600);
    t(n('in that language, a track YouTube turns on after the start-up check: turned off'),
      setsAtCheck === 0 && JSON.stringify(env.p.track) === '{}' && env.p.sets.length === 1, `atCheck=${setsAtCheck} ${JSON.stringify(env.p.sets)}`);
    env.win.close();

    // Auto-Translate off when the response was read, Hungarian picked before the
    // start: the video's language was kept all the same.
    env = await boot({ subtitleTranslateLang: 'off', subtitlesAtStart: 'translated', noSubtitlesSpokenLanguage: true }, { tracklist: [huAsr] });
    env.parse(response(single()));
    const picked = setting(env.win, 'subtitleTranslateLang').step(); // Off -> Magyar
    env.p.emit(1);
    await pageMs(2500);
    t(n('Auto-Translate off at the response, Hungarian picked before the start: no subtitles'),
      picked.indexOf('Magyar') === 0 && env.p.sets.length === 0, JSON.stringify(env.p.sets));
    env.win.close();

    // No audioTracks in the captions, but the formats name two sounds: the
    // Hungarian speech recognition track may be the other one's.
    env = await boot(SAME, { tracklist: [huAsr] });
    {
      const body = JSON.parse(response({ captionTracks: [track('hu', { kind: 'asr' })] }));
      body.streamingData = { adaptiveFormats: [{ itag: 251, audioTrack: { id: 'en.4', audioIsDefault: true } }, { itag: 250, audioTrack: { id: 'hu.3' } }] };
      env.parse(JSON.stringify(body));
    }
    env.p.emit(1);
    await pageMs(2500);
    t(n('two sounds in the formats, none in the captions: no guess, the Hungarian track is turned on'),
      env.p.sets.length === 1 && env.p.sets[0] === huAsr, JSON.stringify(env.p.sets));
    env.win.close();

    // A (in Hungarian), B (a German dub: Hungarian subtitles), A again: A is
    // kept off again, also against a track turned on after the start-up check.
    env = await boot(SAME, { tracklist: [huAsr] });
    const clock5 = manualClock(env.win);
    env.parse(response(single()));
    env.parse(response(dubbed(0), VIDEO2));
    env.p.emit(1);
    await wait(30);
    await clock5.advance(3000);
    env.p.videoId = VIDEO2;
    env.p.emit(1);
    await wait(30);
    await clock5.advance(3000);
    const onB = env.p.track === huAsr;
    env.p.videoId = VIDEO;
    env.p.emit(1);
    await wait(30);
    await clock5.advance(1300);
    env.p.track = huAsr;
    await clock5.advance(600);
    t(n('A in that language, B not, A again: B gets its subtitles, A is kept off again'),
      onB && JSON.stringify(env.p.track) === '{}', JSON.stringify(env.p.sets));
    env.win.close();

    // A in that language, Auto-Translate turned off for B (nothing done for it),
    // Hungarian again, A again: A is cleared at its start and kept off again.
    env = await boot(SAME, { tracklist: [huAsr] });
    const clock6 = manualClock(env.win);
    env.parse(response(single()));
    env.p.emit(1);
    await wait(30);
    await clock6.advance(3000);
    const language = setting(env.win, 'subtitleTranslateLang');
    const offShown = language.step(-1); // Magyar -> Off
    env.p.videoId = VIDEO2;
    env.p.emit(1);
    await wait(30);
    await clock6.advance(3000);
    language.step(); // Off -> Magyar
    env.p.track = huAsr; // YouTube remembers Hungarian from B
    env.p.videoId = VIDEO;
    env.p.emit(1);
    await wait(30);
    await clock6.advance(1300);
    const clearedAtStart = JSON.stringify(env.p.track) === '{}';
    env.p.track = huAsr;
    await clock6.advance(600);
    t(n('A, Auto-Translate off for B, Hungarian again, A again: cleared at the start and kept off'),
      offShown === 'Off' && clearedAtStart && JSON.stringify(env.p.track) === '{}', `off=${offShown} atStart=${clearedAtStart} ${JSON.stringify(env.p.sets)}`);
    env.win.close();
  }

  // A Hungarian track already on at the start (the default given in the
  // response, or the player remembering it): kept, the module not loaded again.
  {
    const env = await boot(AUTO, { tracklist: [huAsr, huHuman], track: huHuman });
    env.p.emit(1);
    await pageMs(2500);
    t(n('a Hungarian track on at the start: kept, nothing set, the module not loaded again'),
      env.p.sets.length === 0 && env.p.loads.length === 0 && env.p.track === huHuman, JSON.stringify(env.p.sets) + ' loads=' + env.p.loads.join());
    env.win.close();
  }

  // The app itself turns on a Hungarian track, native or as a translation
  // (YouTube wants subtitles): left alone.
  for (const [label, on] of [['a Hungarian track', huHuman], ['a translation into Hungarian', huTranslated]]) {
    const env = await boot(AUTO, { tracklist: [huAsr, huHuman], appDecision: (pl) => { pl.track = on; } });
    env.p.emit(1);
    await pageMs(2500);
    t(n(`${label} turned on by the app: nothing is set`), env.p.sets.length === 0, JSON.stringify(env.p.sets));
    env.win.close();
  }

  // The tracklist comes a moment later.
  {
    let calls = 0;
    const env = await boot(AUTO, { tracklist: () => (++calls > 3 ? [huHuman] : []) });
    env.p.emit(1);
    await pageMs(2600);
    t(n('a tracklist that comes late: waited for, then the track is turned on'),
      env.p.sets.length === 1 && env.p.sets[0].languageCode === 'hu' && calls >= 4, `calls=${calls} sets=${JSON.stringify(env.p.sets)}`);
    env.win.close();
  }

  // No Hungarian anywhere: asked a few times, then nothing. The response for
  // another video does not count for this one.
  {
    // On the controlled clock, as the case below.
    const env = await boot(AUTO, { tracklist: [{ languageCode: 'en', vss_id: '.en' }] });
    const clock = manualClock(env.win);
    env.parse(response({ captionTracks: [track('en')], translationLanguages: [tl('en', 'English')] }, VIDEO2));
    env.p.emit(1);
    await wait(30);
    await clock.advance(4500);
    const asked = env.p.listAsked;
    await clock.advance(1000);
    t(n('no track in the language: nothing is set'), env.p.sets.length === 0, JSON.stringify(env.p.sets));
    t(n('...after about ten looks at the tracklist, then no more'), asked >= 8 && asked <= 11 && env.p.listAsked === asked,
      `asked=${asked} later=${env.p.listAsked}`);
    t(n('no track: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }

  // A player whose API lists no tracks: the track the response carried is named.
  {
    // On the controlled clock: the tracklist looks are timed with Date.now, which the sped-up page
    // timers can outrun.
    const env = await boot(AUTO, { tracklist: [] });
    const clock = manualClock(env.win);
    env.parse(response({ captionTracks: [track('en')], translationLanguages: [tl('en', 'English')] }, VIDEO));
    env.p.emit(1);
    await wait(30);
    await clock.advance(6000);
    const s = env.p.sets[0] || {};
    t(n('no tracklist from the API: the auto-translated track of the response is turned on'),
      env.p.sets.length === 1 && s.languageCode === 'hu' && s.vss_id === 't.en.hu' && s.kind === undefined, JSON.stringify(env.p.sets));
    env.win.close();
  }

  // The setting off, a Shorts page: nothing.
  {
    const env = await boot({ subtitleTranslateLang: 'hu', subtitlesAtStart: 'youtube' }, { tracklist: [huHuman] });
    env.p.emit(1);
    await pageMs(1000);
    t(n('Subtitles at start not Translated: nothing is set'), env.p.sets.length === 0 && env.p.loads.length === 0,
      `sets=${env.p.sets.length} loads=${env.p.loads.join()}`);
    env.win.close();
  }
  {
    const env = await boot(AUTO, { tracklist: [huHuman], page: 'WEB_PAGE_TYPE_SHORTS' });
    env.p.emit(1);
    await pageMs(1000);
    t(n('on Shorts: nothing is set'), env.p.sets.length === 0, JSON.stringify(env.p.sets));
    env.win.close();
  }

  // The viewer presses a key while the tracklist is awaited, or the Magic Remote's OK with its pointer: their choice wins.
  for (const pointer of [false, true]) {
    let ready = false;
    const env = await boot(AUTO, { tracklist: () => (ready ? [huHuman] : []) });
    const { KeyboardEvent, MouseEvent } = env.win;
    env.p.emit(1);
    await pageMs(100);
    dispatchTrusted(env.win.document.body, pointer ? new MouseEvent('click', { bubbles: true }) : new KeyboardEvent('keydown', { keyCode: 13, bubbles: true }));
    ready = true;
    await pageMs(1500);
    t(n(`${pointer ? 'a click' : 'a key pressed'} before the tracklist came: nothing is set`), env.p.sets.length === 0, JSON.stringify(env.p.sets));
    env.win.close();
  }

  // The watch page left while the tracklist is awaited.
  {
    let ready = false;
    const env = await boot(AUTO, { tracklist: () => (ready ? [huHuman] : []) });
    env.p.emit(1);
    await pageMs(100);
    env.win.document.body.className = 'WEB_PAGE_TYPE_BROWSE';
    await wait(20);
    ready = true;
    await pageMs(1500);
    t(n('the watch page left before the tracklist came: nothing is set'), env.p.sets.length === 0, JSON.stringify(env.p.sets));
    env.win.close();
  }

  // The search opened over the playing video (Search Over the Video) and closed again is still the same
  // viewing: subtitles turned off meanwhile stay off. On Home the viewing is over: they come on again.
  for (const [page, sets] of [['SEARCH', 1], ['BROWSE', 2]]) {
    const env = await boot(Object.assign({ searchOverVideo: true }, AUTO), { tracklist: [huHuman] });
    const { document } = env.win;
    const video = document.querySelector('video');
    Object.defineProperties(video, {
      currentTime: { configurable: true, get: () => 10 }, paused: { configurable: true, get: () => false }
    });
    video.play = video.pause = () => { };
    env.win.localStorage.setItem('yt.leanback.default::inline-playback-enabled', '{"data":true,"creation":1}');
    env.p.emit(1);
    await pageMs(1500);
    t(n(`subtitles on, then ${page}: turned on once (precondition)`), env.p.sets.length === 1, JSON.stringify(env.p.sets));
    // The viewer turns them off, with a key.
    dispatchTrusted(document.body, new env.win.KeyboardEvent('keydown', { keyCode: 13, bubbles: true }));
    env.p.track = null;
    document.body.className = 'WEB_PAGE_TYPE_' + page;
    await wait(30);
    t(n(`...the video is left playing ${page === 'SEARCH' ? 'for the search' : 'nowhere'} (precondition)`),
      document.documentElement.classList.contains('foxtended-search-over-video') === (page === 'SEARCH'));
    document.body.className = 'WEB_PAGE_TYPE_WATCH';
    await wait(30);
    env.p.emit(3);
    env.p.emit(1);
    await pageMs(1500);
    t(n(`...back on the video: ${sets === 1 ? 'the subtitles stay off' : 'the subtitles come on again'}`), env.p.sets.length === sets,
      JSON.stringify(env.p.sets));
    env.win.close();
  }

  // A page opened over the video (Subscriptions by its key, a channel) leaves it loaded, paused, and Back
  // goes on with it: what the viewer did with the subtitles stays. Unloaded meanwhile, for the preview of a
  // tile there, it starts anew.
  const en = { languageCode: 'en', vss_id: '.en' };
  for (const [mode, byHand, atStart] of [['translated', null, huHuman], ['off', en, {}]]) {
    for (const [meanwhile, wanted] of [['nothing', byHand], ['a preview', atStart], ['its start', atStart], ['its start half done', atStart]]) {
      const halfDone = meanwhile === 'its start half done';
      const env = await boot(Object.assign({}, AUTO, { subtitlesAtStart: mode }), { tracklist: halfDone ? [] : [huHuman, en], track: mode === 'off' ? en : null });
      const { document } = env.win;
      const video = document.querySelector('video');
      let ready = 4;
      Object.defineProperty(video, 'readyState', { configurable: true, get: () => ready });
      env.p.emit(1);
      // What was still being done for its start as the page opened is done after it.
      if (halfDone) {
        await pageMs(1200);
        if (mode === 'off') env.p.track = en;
        await pageMs(800);
        t(n(`${mode}, its start under way (precondition)`), mode === 'off' ? env.p.sets.length === 2 : env.p.listAsked > 0 && !env.p.sets.length,
          `${JSON.stringify(env.p.sets)}, asked ${env.p.listAsked} times`);
      } else if (meanwhile !== 'its start') {
        // Watched for 5 s by the clock, which runs ten times slower here than the timers.
        await pageMs(60000);
        t(n(`${mode}, its start over (precondition)`), JSON.stringify(env.p.track) === JSON.stringify(atStart), JSON.stringify(env.p.track));
        dispatchTrusted(document.body, new env.win.KeyboardEvent('keydown', { keyCode: 13, bubbles: true }));
        env.p.track = byHand;
      }
      document.body.className = 'WEB_PAGE_TYPE_BROWSE';
      env.p.emit(2);
      await wait(30);
      if (meanwhile === 'a preview') {
        env.p.videoId = VIDEO2;
        ready = 0;
        video.dispatchEvent(new env.win.Event('emptied'));
        await wait(30);
        env.p.videoId = VIDEO;
      }
      document.body.className = 'WEB_PAGE_TYPE_WATCH';
      await wait(30);
      env.p.emit(3);
      env.p.emit(1);
      if (halfDone) {
        // Only now YouTube lists the subtitles, or puts its own on.
        env.p.tracklist = [huHuman, en];
        if (mode === 'off') env.p.track = en;
      }
      await pageMs(4000);
      t(n(`${mode}, a page over the video and Back, with ${meanwhile} meanwhile: ${wanted === byHand ? "the viewer's subtitles stay" : 'as at its start'}`),
        JSON.stringify(env.p.track) === JSON.stringify(wanted), JSON.stringify(env.p.track));
      env.win.close();
    }
  }

  {
    // Loaded again on its own page, for another speed: no new start.
    const env = await boot(AUTO, { tracklist: [huHuman, en] });
    env.p.emit(1);
    await pageMs(60000);
    dispatchTrusted(env.win.document.body, new env.win.KeyboardEvent('keydown', { keyCode: 13, bubbles: true }));
    env.p.track = null;
    env.win.document.querySelector('video').dispatchEvent(new env.win.Event('emptied'));
    env.p.emit(3);
    env.p.emit(1);
    await pageMs(4000);
    t(n("the video loaded again on its page: the viewer's subtitles stay"), env.p.track === null && env.p.sets.length === 1, JSON.stringify(env.p.sets));
    env.win.close();
  }

  // YouTube can refuse the translation for hours (429): its player leaves the track on, shows nothing and
  // says nothing.
  const SAID = 'YouTube sends no translated subtitles right now: the original ones are shown';
  const REFUSING = (name) => ({ status: />/.test(name) ? 429 : 200, body: '{"events":[]}' });
  const WORKING = () => ({ status: 200, body: '{"events":[]}' });
  const sounds = (...tracks) => ({
    captionTracks: tracks, translationLanguages: [tl('en', 'English')], audioTracks: [{ captionTrackIndices: tracks.map((c, i) => i) }]
  });
  const enDe = () => sounds(track('de'), track('en'));
  const HOUR = 60 * 60 * 1000;
  {
    const tv = await bootTv(AUTO, WORKING);
    tv.load(enDe());
    await tv.start();
    t(n('a translation that comes: asked for once, it stays, nothing is said'),
      tv.asked.join() === 'en>hu' && tv.read.join() === 'en>hu 200' && tv.on.vssId === 't.en.hu' && !tv.said.length,
      `${tv.asked} | ${tv.read} | ${tv.on && tv.on.vssId} | ${tv.said}`);
    tv.win.close();
  }
  {
    const tv = await bootTv(AUTO, REFUSING);
    const stored = () => JSON.stringify([Object.assign({}, tv.win.localStorage), Object.assign({}, tv.win.sessionStorage)]);
    await wait(500); // the app's own first writes
    tv.load(enDe());
    const before = stored();
    t(n('refused as the video loads: the translation is asked for (precondition)'), tv.asked.join() === 'en>hu' && !tv.read.length, `${tv.asked} | ${tv.read}`);
    await wait(30);
    t(n('...the track it is made from goes on at once, once the player has read the refusal'),
      tv.on.vssId === '.en' && tv.read.join() === 'en>hu 429,en 200', `${tv.on && tv.on.vssId} | ${tv.read}`);
    t(n('...and both are said'), tv.said.join() === SAID, tv.said.join(' | '));
    t(n('...nothing is stored of it'), stored() === before && /"subtitleTranslateLang\\":\\"hu/.test(before), stored());
    await tv.start();
    t(n('...it stays through the start, YouTube\'s own and the app\'s: one request more, nothing else said'),
      tv.on.vssId === '.en' && tv.asked.join() === 'en>hu,en' && tv.said.length === 1, `${tv.on && tv.on.vssId} | ${tv.asked} | ${tv.said}`);

    // The next videos of that hour: the original from the first line, no translation asked for, nothing said.
    const next = enDe();
    next.captionTracks.unshift(null);
    next.audioTracks[0].captionTrackIndices = [1, 2];
    tv.load(next, VIDEO2);
    t(n('the next video: its original goes on as it loads, no translation is asked for'), tv.asked.slice(2).join() === 'en' && tv.on.vssId === '.en', tv.asked.join());
    await tv.start();
    t(n('...and stays, nothing is said or loaded again'),
      tv.asked.length === 3 && tv.on.vssId === '.en' && tv.said.length === 1 && !tv.p.loads.length, `${tv.asked} | ${tv.said} | ${tv.p.loads}`);
    tv.load(sounds(track('en', { kind: 'asr' })), 'speechonly1');
    await tv.start();
    t(n('...one with speech recognition only: that'), tv.asked.slice(3).join() === 'en asr' && tv.on.vssId === 'a.en', tv.asked.join());
    tv.load(sounds(track('en'), track('hu')), 'hungarian12');
    await tv.start();
    t(n('...one with a Hungarian track of its own: that'), tv.asked.slice(4).join() === 'hu' && tv.on.vssId === '.hu', tv.asked.join());
    t(n('...no page errors'), tv.errors.length === 0, tv.errors.join(' | '));
    tv.win.close();
  }

  // It starts to play right after the refusal, before any timer of the page.
  {
    const tv = await bootTv(AUTO, REFUSING);
    tv.load(enDe());
    let read = null;
    tv.next = () => {
      tv.next = null;
      read = tv.read.join();
      tv.p.emit(1);
    };
    await wait(650);
    t(n('refused, and the video starts at that moment: the original goes on, and both are said'),
      read === 'en>hu 429' && tv.asked.join() === 'en>hu,en' && tv.on.vssId === '.en' && tv.said.join() === SAID,
      `${read} | ${tv.asked} | ${tv.on && tv.on.vssId} | ${tv.said}`);
    tv.win.close();
  }

  // The hour counts from the last refusal, by the TV's clock.
  {
    const tv = await bootTv(AUTO, REFUSING);
    let now = Date.now();
    tv.win.Date.now = () => now;
    const first = now;
    tv.load(enDe());
    await wait(30);
    const asks = (at, id) => {
      now = at;
      const from = tv.asked.length;
      tv.load(enDe(), id);
      return tv.asked.slice(from).join();
    };
    t(n('a millisecond short of an hour: the original'), asks(first + HOUR - 1, 'video000001') === 'en', tv.asked.join());
    // Picked by hand at that moment, and refused: the hour starts again.
    tv.pick(tv.listed('t.en.hu'));
    await wait(30);
    t(n('...a pick by hand is asked for; refused, the original again'), tv.asked.slice(-2).join() === 'en>hu,en' && tv.on.vssId === '.en', tv.asked.join());
    t(n('...the hour starts again with it'), asks(first + 2 * HOUR - 2, 'video000002') === 'en', tv.asked.join());
    t(n('...an hour after the last refusal: the translation is asked for'), asks(first + 2 * HOUR - 1, 'video000003') === 'en>hu', tv.asked.join());
    await wait(30);
    t(n('...a clock set back does not make the hour longer'), asks(first, 'video000004') === 'en>hu', tv.asked.join());
    tv.win.close();
  }

  // A pick by hand is asked for in that hour too: said once a video. A translation that comes ends the hour, an empty answer does not.
  {
    let server = REFUSING;
    const tv = await bootTv(AUTO, (name) => server(name));
    tv.load(enDe());
    await tv.start();
    tv.load(enDe(), VIDEO2);
    await tv.start(15000);
    t(n('in the hour, before a pick (precondition)'), tv.asked.join() === 'en>hu,en,en' && tv.said.length === 1, `${tv.asked} | ${tv.said}`);
    tv.pick(tv.listed('t.en.hu'));
    await wait(30);
    t(n('picked by hand in the hour: asked for, refused, the original again, and said'),
      tv.asked.slice(3).join() === 'en>hu,en' && tv.on.vssId === '.en' && tv.said.join() === `${SAID},${SAID}`, `${tv.asked} | ${tv.said}`);
    await wait(700);
    tv.pick(tv.listed('t.en.hu'));
    await wait(30);
    t(n('...picked once more: asked for again, not said again'), tv.asked.slice(5).join() === 'en>hu,en' && tv.said.length === 2, `${tv.asked} | ${tv.said}`);
    t(n('...YouTube notes the picks, not the original'), tv.noted().join() === 'hu,hu', tv.noted().join());
    // YouTube's app remembers the pick and puts it on in the next video, after its start: refused, the original again. Nobody picked it there.
    await wait(1500);
    tv.load(enDe(), 'remembered1');
    await tv.start();
    t(n('...remembered by YouTube in the next video: the original in the end, one request more, nothing said'),
      tv.asked.slice(7).join() === 'en,en>hu,en' && tv.on.vssId === '.en' && tv.said.length === 2, `${tv.asked} | ${tv.said}`);
    // The player reads some answers as text, others as bytes.
    for (const [label, answer, id, from] of [
      ['an empty answer, read as text', { status: 200, body: '' }, 'emptytext01', 10],
      ['an empty answer, read as bytes', { status: 200, body: new ArrayBuffer(0) }, 'emptybytes1', 12],
      ['no answer, the network is gone', { network: true }, 'nonetwork01', 14]
    ]) {
      server = (name) => (/>/.test(name) ? answer : WORKING());
      tv.pick(tv.listed('t.en.hu'));
      await wait(30);
      t(n(`${label}: the pick stays on`), tv.asked.slice(from).join() === 'en>hu' && tv.on.vssId === 't.en.hu' && tv.said.length === 2, `${tv.asked} | ${tv.said}`);
      tv.picked = null;
      tv.load(enDe(), id);
      t(n('...it is no translation: the next video still starts with the original'), tv.asked.slice(from + 1).join() === 'en', tv.asked.join());
    }
    server = WORKING;
    tv.pick(tv.listed('t.en.hu'), true);
    await wait(30);
    tv.picked = null;
    tv.load(enDe(), 'afterwards1');
    await tv.start();
    t(n('a translation that comes ends the hour: the next video starts translated'),
      tv.asked.slice(16).join() === 'en>hu,en>hu' && tv.on.vssId === 't.en.hu', tv.asked.join());
    server = REFUSING;
    await wait(1500);
    tv.load(enDe(), 'refusedtwo1');
    await wait(30);
    t(n('...refused again there: said again'), tv.on.vssId === '.en' && tv.said.length === 3, `${tv.asked} | ${tv.said}`);
    tv.win.close();
  }

  {
    // YouTube's own request for a translation is out, in the hour: a key pressed meanwhile (the bar shown, say) is no pick.
    const tv = await bootTv(AUTO, REFUSING, 100);
    tv.load(enDe());
    await tv.start(8000);
    tv.load(enDe(), VIDEO2);
    await tv.start(15000);
    const before = tv.said.length;
    const answered = tv.read.length;
    tv.win.document.getElementById(PLAYER_ID).setOption('captions', 'track', tv.listed('t.en.hu'));
    await wait(20);
    dispatchTrusted(tv.win.document.body, new tv.win.KeyboardEvent('keydown', { keyCode: 38, bubbles: true }));
    await wait(300);
    t(n('in the hour, a key pressed while a translation is asked for: refused, and not said again'), before === 1 &&
      tv.read.slice(answered).join() === 'en>hu 429,en 200' && tv.on.vssId === '.en' && tv.said.length === 1, `${tv.read} | ${tv.said}`);
  }

  // The first refusal of the hour in a preview on Home, which asks for the track last picked in YouTube's
  // menu as well: nothing is said there. It is said in the first video opened after it, and in that one only,
  // also when the answer takes longer than the app's own start-up, which breaks that request off.
  for (const [answers, delay] of [['', 5], [', slow answers', 30]]) {
    let server = WORKING;
    const tv = await bootTv(AUTO, (name) => server(name), delay);
    tv.load(enDe());
    await tv.start();
    tv.pick(tv.listed('t.en.hu'));
    await wait(1500);
    server = REFUSING;
    tv.load(enDe(), 'thepreview1');
    tv.win.location.hash = '#/';
    await wait(80);
    t(n(`refused in a preview${answers}: the original there, nothing is said`), tv.read.slice(-2).join() === 'en>hu 429,en 200' && tv.on.vssId === '.en' && !tv.said.length, `${tv.read} | ${tv.said}`);
    let from = tv.asked.length;
    tv.load(enDe(), VIDEO2);
    await tv.start();
    t(n('...then a video opened, where YouTube puts the pick on again: the original, and both are said'),
      tv.asked.slice(from).join() === 'en,en>hu,en' && tv.read.filter((answer) => /429/.test(answer)).length === (answers ? 1 : 2) &&
      tv.on.vssId === '.en' && tv.said.join() === SAID, `${tv.asked.slice(from)} | ${tv.read} | ${tv.said}`);
    from = tv.asked.length;
    tv.load(enDe(), 'thenextone1');
    await tv.start();
    t(n('...and the one after it: the same, not said again'), tv.asked.slice(from).join() === 'en,en>hu,en' && tv.on.vssId === '.en' && tv.said.length === 1, `${tv.asked.slice(from)} | ${tv.said}`);
    tv.win.close();
  }

  // Refused while the search is open over the video: nothing is said there either. In the next video, which starts with the original.
  {
    const tv = await bootTv(AUTO, REFUSING);
    tv.load(enDe());
    tv.win.location.hash = '#/search';
    await wait(30);
    t(n('refused with the search open over the video: the original, nothing is said'), tv.read.join() === 'en>hu 429,en 200' && tv.on.vssId === '.en' && !tv.said.length, `${tv.read} | ${tv.said}`);
    tv.load(enDe(), VIDEO2);
    await tv.start(1100);
    t(n('...the next video: the original as it loads'), tv.asked.join() === 'en>hu,en,en' && tv.on.vssId === '.en' && !tv.said.length, `${tv.asked} | ${tv.said}`);
    await wait(500);
    t(n('...both are said once it plays, with no request more'), tv.asked.join() === 'en>hu,en,en' && tv.said.join() === SAID, `${tv.asked} | ${tv.said}`);
    tv.load(enDe(), 'thenextone1');
    await tv.start();
    t(n('...and not again in the one after it'), tv.asked.join() === 'en>hu,en,en,en' && tv.on.vssId === '.en' && tv.said.length === 1, `${tv.asked} | ${tv.said}`);
    tv.win.close();
  }

  // YouTube's own Auto-translate, whatever the settings: the same track, not translated. Here speech recognition, beside an uploaded one.
  {
    const tv = await bootTv({}, REFUSING);
    tv.load(sounds(track('en', { name: { runs: [{ text: 'English' }] } }), track('en', { kind: 'asr', name: { runs: [{ text: 'English (auto-generated)' }] } })));
    t(n('YouTube\'s own translation: nothing is on before the pick (precondition)'), tv.on === null && !tv.asked.length, tv.asked.join());
    tv.pick(Object.assign(tv.listed('a.en'), { translationLanguage: { languageCode: 'fr', languageName: 'Français' } }));
    await wait(30);
    t(n('...refused: the track it is made from, and said'),
      tv.asked.join() === 'en asr>fr,en asr' && tv.on.vssId === 'a.en' && !tv.on.translationLanguage && tv.said.join() === SAID, `${tv.asked} | ${tv.said}`);
    tv.win.close();
  }

  // The original refused as well: no more is asked.
  {
    const tv = await bootTv(AUTO, () => ({ status: 429 }));
    tv.load(enDe());
    await tv.start();
    t(n('the original refused too: two requests in all'), tv.asked.join() === 'en>hu,en' && tv.said.length === 1, `${tv.asked} | ${tv.said}`);
    tv.win.close();
  }

  // A player that is not as expected: only what was done is said. `start`: what it starts with after that.
  const ONLY_REFUSED = 'YouTube sends no translated subtitles right now';
  for (const [label, change, sets, said, start] of [
    ['the original is not in its list', (tv) => { tv.sound.captionTracks = tv.sound.captionTracks.filter((c) => c.vssId !== '.en'); }, 0, ONLY_REFUSED, 't.en.hu'],
    ['it throws', (tv, el) => { el.setOption = () => { throw new Error('captions module busy'); }; }, 0, ONLY_REFUSED, 't.en.hu'],
    ['it does not name its sound', (tv, el) => { el.getAudioTrack = undefined; }, 1, SAID, 't.en.hu'],
    ['the sound lacks the original', (tv, el) => { tv.sound = Object.assign({}, tv.sound); el.getAudioTrack = () => Object.assign(tv.sound, { captionTracks: [] }); }, 1, SAID, 't.en.hu'],
    ['the page may not use its session storage', (tv) => { Object.defineProperty(tv.win, 'sessionStorage', { get() { throw new Error('denied'); } }); }, 1, SAID, '.en']
  ]) {
    const tv = await bootTv(AUTO, REFUSING);
    tv.load(enDe());
    change(tv, tv.win.document.getElementById(PLAYER_ID));
    await wait(30);
    t(n(`refused, and ${label}: ${sets ? 'the original goes on, both are said' : 'only the refusal is said'}`),
      tv.p.sets.length === sets && tv.asked.join() === (sets ? 'en>hu,en' : 'en>hu') && tv.said.join() === said && tv.sound.B.vssId === start && !tv.errors.length,
      `${tv.p.sets.length} | ${tv.asked} | ${tv.said} | ${tv.sound.B && tv.sound.B.vssId} | ${tv.errors}`);
    tv.win.close();
  }

  // A refusal that comes late, not of the player's own request (it breaks that off): another track is on by
  // then, none, or another video, and that stays. One for another language, or for none, does not count
  // either.
  for (const { label, renderer = enDe, meanwhile = () => { }, tlang = 'hu', on, asked = '', said = 0 } of [
    { label: 'another track picked', meanwhile: (tv) => tv.pick(tv.listed('.de')), on: '.de' },
    { label: 'subtitles turned off', meanwhile: (tv) => tv.pick({}) },
    { label: 'another video, with a translation on', meanwhile: (tv) => tv.load(enDe(), VIDEO2), on: 't.en.hu' },
    { label: 'the video\'s own track in the language on', renderer: () => sounds(track('en'), track('hu')), on: '.hu' },
    { label: 'for another language', tlang: 'fr', on: 't.en.hu' },
    { label: 'for no language', tlang: '', on: 't.en.hu' },
    { label: 'the video left', meanwhile: (tv) => { tv.win.location.hash = '#/'; }, on: '.en', asked: 'en' },
    { label: 'none of these (control)', on: '.en', asked: 'en', said: 1 }
  ]) {
    const tv = await bootTv(AUTO, WORKING);
    tv.load(renderer());
    await wait(30);
    meanwhile(tv);
    await wait(30);
    const before = tv.asked.length;
    const late = new tv.win.XMLHttpRequest();
    late.open('GET', `https://www.youtube.com/api/timedtext?v=${VIDEO}&lang=en&tlang=${tlang}&fmt=json3`);
    Object.assign(late, { readyState: 4, status: 429 });
    late.tell('loadend');
    await wait(30);
    t(n(`a late refusal, ${label}: ${asked ? 'the original goes on' : 'nothing changes'}, ${said ? 'and both are said' : 'nothing is said'}`),
      (tv.on || {}).vssId === on && tv.asked.slice(before).join() === asked && tv.said.length === said && !tv.errors.length,
      `${(tv.on || {}).vssId} | ${tv.asked} | ${tv.said} | ${tv.errors}`);
    tv.win.close();
  }

  // ---- A subtitle file that did not come: asked for once more, 2 s later (0.2 s here) ----
  // By the same request, so that the player hears of the second answer alone.
  {
    const enOn = () => ({
      captionTracks: [track('de'), track('en')], translationLanguages: [tl('en', 'English')],
      audioTracks: [{ captionTrackIndices: [0, 1], defaultCaptionTrackIndex: 1, captionsInitialState: 'CAPTIONS_INITIAL_STATE_ON_REQUIRED' }]
    });
    // The first request that goes out gets the first of these, the last one all after it too. 0: no network.
    const answers = (...all) => (name, nth) => {
      const status = all[Math.min(nth, all.length) - 1];
      return status ? { status, body: status === 200 ? '{"events":[]}' : '' } : { network: true };
    };
    const sent = (tv) => tv.sent.map((one) => (one.video === VIDEO ? '' : 'other ') + one.name).join();
    for (const [label, all, twice, read] of [
      ['one that comes (control)', [200], false, 'en 200'],
      ['an error of the server', [503, 200], true, 'en 200'],
      ['another one', [500, 200], true, 'en 200'],
      ['no network', [0, 200], true, 'en 200'],
      ['an error, twice', [503, 503, 200], true, 'en 503'],
      ['no network, twice', [0, 0, 200], true, 'en 0'],
      ['an error, then a refusal', [503, 429, 200], true, 'en 429'],
      ['refused: too many requests', [429, 200], false, 'en 429'],
      ['refused: not there', [404, 200], false, 'en 404']
    ]) {
      const tv = await bootTv({}, answers(...all));
      tv.load(enOn());
      await wait(204);
      const early = sent(tv);
      await wait(1);
      const then = sent(tv);
      await wait(10);
      const heard = tv.read.join();
      t(n(`subtitles, ${label}: ${twice ? 'once more after 2 s' : 'asked for once'}`), early === 'en' && then === (twice ? 'en,en' : 'en'), `${early} | ${then}`);
      t(n('...the player hears one answer, and nothing is said'), heard === read && !tv.said.length, `${heard} | ${tv.said}`);
      await wait(1000);
      t(n('...no more in the next 10 s'), sent(tv) === then && tv.read.join() === read && !tv.errors.length, `${sent(tv)} | ${tv.read} | ${tv.errors}`);
      if (twice) {
        t(n('...with the same headers'), tv.sent.every((one) => one.visitor === 'visitor' && one.withCredentials), JSON.stringify(tv.sent));
      }
      tv.win.close();
    }
    for (const [label, at, change, all, read] of [
      ['nothing changed (control)', 100, () => { }, 'en,en', 'en 200'],
      ['another track picked', 100, (tv) => tv.pick(tv.listed('.de')), 'en,de', 'de 200'],
      ['subtitles turned off', 100, (tv) => tv.drop(), 'en', ''],
      ['another video opened', 100, (tv) => tv.load(enOn(), VIDEO2), 'en,other en', 'en 200'],
      ['turned off before the first answer', 2, (tv) => tv.drop(), 'en', '']
    ]) {
      const tv = await bootTv({}, answers(503, 200));
      tv.load(enOn());
      await wait(at);
      change(tv);
      await wait(1000);
      t(n(`subtitles that failed, ${label} within the 2 s`), sent(tv) === all && tv.read.join() === read && !tv.errors.length, `${sent(tv)} | ${tv.read} | ${tv.errors}`);
      tv.win.close();
    }
    // One request used again after its answer: the second file is asked for once more, not the first.
    {
      const tv = await bootTv({}, answers(200, 503, 200));
      const again = new tv.win.XMLHttpRequest();
      for (const lang of ['de', 'en']) {
        again.open('GET', `https://www.youtube.com/api/timedtext?v=${VIDEO}&lang=${lang}`);
        again.send();
        await wait(100);
      }
      await wait(200);
      t(n('a request used again: the file that failed is asked for once more'), sent(tv) === 'de,en,en' && again.status === 200 && !tv.errors.length, `${sent(tv)} | ${again.status} | ${tv.errors}`);
      tv.win.close();
    }
    // A translation counts as refused only when the second try fails too.
    for (const [label, all, read, said, next] of [
      ['an error, then it comes', [503, 200], 'en>hu 200', '', 'en>hu'],
      ['no network, then it comes', [0, 200], 'en>hu 200', '', 'en>hu'],
      ['an error, twice', [503, 503, 200], 'en>hu 503,en 200', SAID, 'en'],
      ['an error, then refused', [503, 429, 200], 'en>hu 429,en 200', SAID, 'en']
    ]) {
      const tv = await bootTv(AUTO, answers(...all));
      tv.load(sounds(track('en')));
      await tv.start();
      const first = sent(tv);
      t(n(`a translation, ${label}: ${said ? 'the original' : 'it stays'}`), tv.read.join() === read && tv.said.join() === said, `${first} | ${tv.read} | ${tv.said}`);
      tv.load(sounds(track('en')), VIDEO2);
      await tv.start();
      t(n(`...the next video starts with ${said ? 'the original' : 'its translation'}`), sent(tv).slice(first.length) === `,other ${next}` && !tv.errors.length, `${sent(tv)} | ${tv.errors}`);
      tv.win.close();
    }
  }

  // Put on by the app after the start (the setting changed since the answer came), and refused: its own second look leaves the original,
  // and puts that back when the player drops it.
  {
    const tv = await bootTv({ subtitleTranslateLang: 'hu' }, REFUSING);
    tv.load(enDe());
    t(n('As in YouTube: nothing goes on as the video loads (precondition)'), tv.on === null && !tv.asked.length, tv.asked.join());
    setting(tv.win, 'subtitlesAtStart').pick('Translated');
    await tv.start(1600);
    t(n('turned on after the start, and refused: the original'), tv.asked.join() === 'en>hu,en' && tv.on.vssId === '.en', tv.asked.join());
    t(n('...YouTube notes the translation as before'), tv.noted().join() === 'hu', tv.noted().join());
    await wait(100);
    t(n('...the app\'s second look leaves it'), tv.asked.length === 2 && tv.on.vssId === '.en', tv.asked.join());
    tv.drop();
    await wait(500);
    t(n('...dropped by the player: the original is put back'), tv.asked.slice(2).join() === 'en' && tv.on.vssId === '.en', tv.asked.join());
    tv.win.close();
  }
  {
    const tv = await bootTv({ subtitleTranslateLang: 'hu' }, REFUSING);
    tv.load(enDe());
    setting(tv.win, 'subtitlesAtStart').pick('Translated');
    await tv.start(1600);
    const el = tv.win.document.getElementById(PLAYER_ID);
    const list = el.getOption;
    el.getOption = (module, name, options) => (name === 'tracklist' ? [] : list(module, name, options));
    tv.drop();
    await wait(600);
    t(n('...dropped with its list gone too: the translation is not asked for again'), tv.asked.join() === 'en>hu,en' && tv.on === null, tv.asked.join());
    tv.win.close();
  }

  // In that hour the app's own attempt after the start puts the original on, also when the player lists its tracks late. When it never
  // does, the track of the answer is named, but not a translation YouTube refuses.
  for (const [label, refused, emptyLists, asked] of [
    ['in the hour', true, 0, 'en'],
    ['in the hour, the tracks listed late', true, 2, 'en'],
    ['in the hour, no tracks listed', true, Infinity, ''],
    ['no tracks listed, nothing refused (control)', false, Infinity, 'en>hu']
  ]) {
    const tv = await bootTv(AUTO, refused ? REFUSING : WORKING);
    tv.load(enDe());
    await wait(30);
    setting(tv.win, 'subtitlesAtStart').pick('As in YouTube');
    tv.load(enDe(), VIDEO2);
    const before = tv.asked.length;
    t(n(`turned on after the start, ${label}: nothing is on yet (precondition)`), tv.on === null && before === (refused ? 2 : 1), tv.asked.join());
    setting(tv.win, 'subtitlesAtStart').pick('Translated');
    const el = tv.win.document.getElementById(PLAYER_ID);
    const list = el.getOption;
    let looks = 0;
    el.getOption = (module, name, options) => {
      if (emptyLists === Infinity) { looks++; return null; }
      if (name !== 'tracklist') return list(module, name, options);
      // An empty entry stays among the tracks.
      return [null].concat(looks++ < emptyLists ? [] : list(module, name, options));
    };
    await tv.start();
    t(n(`...${asked || 'nothing'} is asked for, nothing more is said`),
      tv.asked.slice(before).join() === asked && looks > 0 && tv.said.length === (refused ? 1 : 0) && !tv.errors.length, `${tv.asked} | ${looks} | ${tv.said} | ${tv.errors}`);
    tv.win.close();
  }

  // The video left, another language chosen, and Back to it. Unloaded meanwhile, it starts by the settings of now, with the answer
  // it had; in the hour too: a track of its own in that language, else the original. Still loaded, it goes on as it was: the
  // setting is for the next video.
  for (const [language, refused, loaded, from, to] of [
    ['Deutsch (German)', true, false, '.en', '.de'],
    ['Français (French)', true, false, '.en', '.en'],
    ['Deutsch (German)', false, false, 't.en.hu', '.de'],
    ['Deutsch (German)', true, true, '.en', '.en'],
    ['Deutsch (German)', false, true, 't.en.hu', 't.en.hu']
  ]) {
    const tv = await bootTv(AUTO, refused ? REFUSING : WORKING);
    const { body } = tv.win.document;
    tv.load(enDe());
    await tv.start();
    const before = tv.on.vssId;
    Object.defineProperty(tv.win.document.querySelector('video'), 'readyState', { configurable: true, value: loaded ? 4 : 0 });
    body.className = 'WEB_PAGE_TYPE_BROWSE';
    await wait(30);
    setting(tv.win, 'subtitleTranslateLang').pick(language);
    body.className = 'WEB_PAGE_TYPE_WATCH';
    await wait(30);
    tv.p.emit(3);
    await tv.start();
    t(n(`${refused ? 'in the hour' : 'nothing refused (control)'}, Back to a video ${loaded ? 'still loaded' : 'unloaded'} with ${language} chosen since: ${from} before, ${to} now`),
      before === from && (tv.on || {}).vssId === to && !tv.errors.length, `${before} | ${(tv.on || {}).vssId} | ${tv.asked} | ${tv.errors}`);
    tv.win.close();
  }

  // Refused while the player names another video: the start puts the original on.
  {
    const tv = await bootTv(AUTO, REFUSING);
    tv.load(enDe());
    tv.p.videoId = 'another0001';
    await wait(30);
    t(n('refused while the player names another video: nothing is changed there'), tv.asked.join() === 'en>hu' && tv.on.vssId === 't.en.hu' && !tv.said.length, `${tv.asked} | ${tv.said}`);
    tv.p.videoId = VIDEO;
    await tv.start();
    t(n('...then the video starts: the original'), tv.asked.join() === 'en>hu,en' && tv.on.vssId === '.en', tv.asked.join());
    tv.win.close();
  }

  // The Subtitles key (Shortcuts) in that hour: the original at once, named so; the translation before and after it.
  {
    let server = WORKING;
    const tv = await bootTv({ subtitleTranslateLang: 'hu', shortcut_key_4: 'toggle_subs' }, (name) => server(name));
    const press = async () => {
      trustedKey(tv.win, 52);
      trustedKey(tv.win, 52, undefined, 'keyup');
      await wait(200);
    };
    tv.load(enDe());
    await press();
    t(n('the Subtitles key: the translation (control)'), tv.asked.join() === 'en>hu' && tv.said.join() === 'Subtitles: ON (Magyar (auto-translated))', `${tv.asked} | ${tv.said}`);
    await press();
    server = REFUSING;
    tv.pick(tv.listed('t.en.hu'));
    await wait(30);
    await press();
    tv.asked.length = tv.said.length = 0;
    await press();
    t(n('...in the hour after a refusal: the original, by its name'), tv.asked.join() === 'en' && tv.on.vssId === '.en' && tv.said.join() === 'Subtitles: ON (en)', `${tv.asked} | ${tv.said}`);
    tv.win.close();
  }

  // The player refuses the track: a warning, no error, no second try.
  {
    const env = await boot(AUTO, { tracklist: [huHuman] });
    env.p.throwOnSet = true;
    env.p.emit(1);
    await pageMs(1500);
    t(n('the player throwing on setOption: tried once, a warning'),
      env.p.sets.length === 1 && env.warnings.some((w) => /Could not turn on subtitles/.test(w)), env.warnings.join(' | '));
    t(n('...and no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }
});
