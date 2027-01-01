/**
 * Auto Login answering "Who's watching?" before it is shown (auto-login.js
 * answerAccountSelector): YouTube's startAccountSelectorCommand is given the
 * answer a pick of the same account gives, so the selector never comes up and
 * no key has to be pressed in time. auto-login-test covers the key presses
 * that stay for a selector that comes up all the same.
 *
 *   node bench/whos-watching-test.cjs <bundle> [legacy|modern]
 *
 * YouTube's command resolver is a stand-in in window._yttv that records what
 * reaches it. Not seen on a TV: the command's shape is as Bolli YouTube uses it.
 */
const { createReporter, bootPage, flavorFromArgs, wait, stepTime } = require('./harness.cjs');

// `modern`: the bundle, in a Chrome 87 environment
// with a webOS 23 user agent, instead of a Chrome 38 one.
const { modern } = flavorFromArgs();
const { t, run } = createReporter();
stepTime();

const NEXT = { browseEndpoint: { browseId: 'FEtopics' } };
const selector = () => ({ startAccountSelectorCommand: { nextEndpoint: NEXT, other: 1 } });

async function boot(cfg, opts = {}) {
  // The messages as they are, without the harness's 'jsdomError: ' and
  // 'console.error: ' in front.
  const errors = [];
  const seen = [];
  const keys = [];
  const infos = [];
  // jsdom's "Not implemented: navigation": a reload (or a load of another address).
  const navs = [];
  const resolveCommand = (command, extra) => { seen.push({ command, extra }); return 'app'; };
  const Resolver = function Resolver() { };
  // opts.made: as YouTube has it, a class whose instance is made that many ms
  // after the app's start. Else it is there from the start.
  if (opts.made) Resolver.prototype.resolveCommand = resolveCommand;
  else Resolver.instance = { resolveCommand };
  const { win } = bootPage({
    url: opts.url || 'https://www.youtube.com/tv#/',
    onError: (text) => (/Not implemented: navigation/.test(text) ? navs : errors).push(text.replace(/^(?:jsdomError|console\.error): /, '')),
    console: { info: (...args) => infos.push(args.join(' ')) },
    config: Object.assign({
      enableAdBlock: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
      enableDeArrow: false, thumbnailQuality: 'off', checkForUpdates: false, showWhatsNew: false
    }, cfg),
    // Before the environment, which takes fetch away again in a legacy run.
    // opts.session: sessionStorage as an earlier page of the app session left it.
    setup: (w) => {
      w.fetch = () => new Promise(() => { });
      for (const [k, v] of Object.entries(opts.session || {})) w.sessionStorage.setItem(k, v);
      // opts.local: localStorage as YouTube left it.
      for (const [k, v] of Object.entries(opts.local || {})) w.localStorage.setItem(k, v);
    },
    beforeEval: (w) => {
      w.addEventListener('keydown', (e) => keys.push(e.keyCode), true);
      w._yttv = { resolver: Resolver };
    }
  });
  if (opts.made) {
    await wait(opts.made);
    Resolver.instance = new Resolver();
  }
  await wait(60);
  return { win, errors, seen, keys, infos, navs, resolve: (c, x) => Resolver.instance.resolveCommand(c, x) };
}

run(async () => {
  const f = modern ? 'modern' : 'legacy';
  const n = (s) => `${f}: ${s}`;

  {
    const env = await boot({ enableAutoLogin: true, autoSelectAccount: true });
    const out = env.resolve(selector(), 'x');
    const got = env.seen[env.seen.length - 1].command;
    const id = got.onIdentityChanged || {};
    t(n('the selector command is answered, not passed on'), !('startAccountSelectorCommand' in got) && out === 'app', JSON.stringify(got));
    t(n('...as a pick of the same account'), id.isSameIdentity === true, JSON.stringify(id));
    t(n('...that carries on to the command\'s own next page'),
      !!id.identityActionContext && JSON.stringify(id.identityActionContext.nextEndpoint) === JSON.stringify(NEXT) &&
      id.identityActionContext.eventTrigger === 'ACCOUNT_EVENT_TRIGGER_WHOS_WATCHING', JSON.stringify(id.identityActionContext));
    t(n('...as a client action'), !!got.commandMetadata && got.commandMetadata.webCommandMetadata.clientAction === true);
    // The key presses of the other way of skipping it come 500 ms later (and
    // 200 ms after that for a guest): past both before looking.
    await wait(900);
    t(n('no key is pressed for it'), env.keys.length === 0, env.keys.join());

    // Once in the window after a start: opened again, it is the viewer's own doing.
    env.resolve(selector());
    const again = env.seen[env.seen.length - 1].command;
    t(n('the selector opened again by the viewer is shown'), 'startAccountSelectorCommand' in again, JSON.stringify(again));

    // Any other command is passed on as it is, with its extra.
    const other = { watchEndpoint: { videoId: 'abcdefghijk' } };
    env.resolve(other, 'extra');
    const last = env.seen[env.seen.length - 1];
    t(n('another command is passed on as it is'), last.command === other && last.extra === 'extra');
    t(n('answered: no page errors'), env.errors.length === 0, env.errors.join(' | '));
    env.win.close();
  }
  for (const made of [1200, 4300]) {
    // Asked as soon as YouTube can, 60 ms after its resolver is there.
    const env = await boot({ enableAutoLogin: true, autoSelectAccount: true }, { made });
    env.resolve(selector());
    const got = env.seen.map((s) => s.command);
    t(n(`YouTube's resolver made ${made} ms after the start: the first selector command is answered`), got.length === 1 &&
      !('startAccountSelectorCommand' in got[0]) && !!got[0].onIdentityChanged && got[0].onIdentityChanged.isSameIdentity === true, JSON.stringify(got));
    env.win.close();
  }
  {
    const env = await boot({ enableAutoLogin: true, autoSelectAccount: false });
    const cmd = selector();
    env.resolve(cmd, 'x');
    const last = env.seen[env.seen.length - 1];
    t(n('"always ask" on: the selector command is passed on'), last.command === cmd && last.extra === 'x', JSON.stringify(last.command));
    env.win.close();
  }
  // "Always ask" keeps the account once one is chosen in the app session (an
  // hour from the last page): LG's search (webOS 26) loads the app again with
  // the video, and YouTube opens the selector for it. Seen on the TV 2026-12-01.
  {
    const KEY = 'foxtended-account-chosen';
    const PENDING = 'foxtended-pending-video';
    const ASK = { enableAutoLogin: true, autoSelectAccount: false };
    const pick = { onIdentityChanged: { isSameIdentity: false } };

    const first = await boot(ASK);
    const cmd = selector();
    first.resolve(cmd);
    t(n('"always ask", nothing chosen yet: the selector command is passed on'), first.seen[first.seen.length - 1].command === cmd);
    first.resolve(pick, 'p');
    const last = first.seen[first.seen.length - 1];
    t(n('...a pick is passed on as it is'), last.command === pick && last.extra === 'p');
    const at = Number(first.win.sessionStorage.getItem(KEY));
    t(n('...and noted for the session'), Math.abs(at - Date.now()) < 5000, String(at));
    first.win.close();

    const later = await boot(ASK, { session: { [KEY]: String(Date.now() - 10 * 60000) } });
    later.resolve(selector(), 'x');
    const got = later.seen[later.seen.length - 1].command;
    t(n('chosen 10 minutes ago: answered with the same account'),
      !('startAccountSelectorCommand' in got) && !!got.onIdentityChanged && got.onIdentityChanged.isSameIdentity === true, JSON.stringify(got));
    t(n('...and the hour starts again'), Math.abs(Number(later.win.sessionStorage.getItem(KEY)) - Date.now()) < 5000);
    later.resolve(selector());
    t(n('...once: opened again by the viewer, it is shown'), 'startAccountSelectorCommand' in later.seen[later.seen.length - 1].command);
    t(n('...no page errors'), later.errors.length === 0, later.errors.join(' | '));
    later.win.close();

    const stale = await boot(ASK, { session: { [KEY]: String(Date.now() - 61 * 60000) } });
    const cmd2 = selector();
    stale.resolve(cmd2);
    t(n('chosen over an hour ago: asked again'), stale.seen[stale.seen.length - 1].command === cmd2);
    stale.win.close();

    // A relaunch on the same page, the hour run out since it loaded: asked again.
    const aged = await boot(ASK, { session: { [KEY]: String(Date.now()) } });
    aged.win.sessionStorage.setItem(KEY, String(Date.now() - 61 * 60000));
    const cmdAged = selector();
    aged.resolve(cmdAged);
    t(n('kept on load, the hour run out by the relaunch: asked again'), aged.seen[aged.seen.length - 1].command === cmdAged);
    aged.win.close();

    const cast = await boot(ASK, { session: { [KEY]: String(Date.now()) }, url: 'https://www.youtube.com/tv?dialLaunch=watch&v=abc#/' });
    const cmd3 = selector();
    cast.resolve(cmd3);
    t(n('a cast in the same session: asked'), cast.seen[cast.seen.length - 1].command === cmd3);
    t(n('...and its video is not held back'), cast.win.location.search.indexOf('v=abc') !== -1 && !cast.win.sessionStorage.getItem(PENDING));
    cast.win.close();

    // A video still held back when a cast comes: the cast wins (CodeRabbit on #264).
    const castOver = await boot(ASK, {
      session: { [PENDING]: 'https://www.youtube.com/tv?v=old#/' },
      url: 'https://www.youtube.com/tv?dialLaunch=watch&v=abc#/'
    });
    castOver.resolve({ onIdentityChanged: { isSameIdentity: false } });
    await wait(1300);
    t(n('a cast over a held video: the held one dropped, the cast stays'), !castOver.win.sessionStorage.getItem(PENDING) &&
      castOver.win.location.search.indexOf('v=abc') !== -1, castOver.win.location.href);
    castOver.win.close();

    // YouTube's record of the selector, last shown now: "always ask" dates it back.
    const RECURRING = 'yt.leanback.default::recurring_actions';
    const shownNow = () => JSON.stringify({ data: { data: { 'startup-screen-account-selector-with-guest': { lastFired: Date.now() } } } });
    const lastFired = (w) => JSON.parse(w.localStorage.getItem(RECURRING)).data.data['startup-screen-account-selector-with-guest'].lastFired;
    const off = await boot({ enableAutoLogin: false, autoSelectAccount: false },
      { session: { [KEY]: String(Date.now()) }, local: { [RECURRING]: shownNow() } });
    const cmd4 = selector();
    off.resolve(cmd4);
    t(n('Bypass Nag Screens off: passed on'), off.seen[off.seen.length - 1].command === cmd4);
    t(n('...and the selector stays due (dated back)'), Date.now() - lastFired(off.win) > 6 * 24 * 3600000, String(lastFired(off.win)));
    off.win.close();

    // A video the app starts with before an account is chosen waits for the pick.
    const held = await boot(ASK, { url: 'https://www.youtube.com/tv?env_enableVoice=1&v=abc&t=5#/' });
    const pending = held.win.sessionStorage.getItem(PENDING) || '';
    t(n('nothing chosen, a video in the address: taken out of it'), held.win.location.search === '?env_enableVoice=1', held.win.location.href);
    t(n('...and kept for after the pick'), /[?&]v=abc(?:[&#]|$)/.test(pending) && /env_enableVoice=1/.test(pending) && /[?&]t=5(?:[&#]|$)/.test(pending), pending);
    const video = held.win.document.createElement('video');
    let paused = 0;
    Object.defineProperty(video, 'paused', { get: () => paused > 0 });
    video.pause = () => { paused++; };
    held.win.document.body.appendChild(video);
    video.dispatchEvent(new held.win.Event('playing'));
    t(n('...a player that starts meanwhile is paused'), paused === 1);
    held.resolve(pick);
    await wait(1300);
    t(n('...the pick opens it (taken from the session)'), !held.win.sessionStorage.getItem(PENDING) &&
      held.win.location.href === pending, held.win.location.href);
    held.win.close();

    const route = await boot(ASK, { url: 'https://www.youtube.com/tv#/watch?v=xyz' });
    t(n('nothing chosen, YouTube already on the video route: back to Home'), route.win.location.hash === '#/', route.win.location.href);
    t(n('...the video kept for after the pick'), /[?&]v=xyz/.test(route.win.sessionStorage.getItem(PENDING) || ''));
    route.win.close();

    // A playlist alone, from another app: YouTube plays its first video.
    for (const [label, address] of [['in the address', '?list=PLabc#/'], ['on the video route', '#/watch?list=PLabc']]) {
      const list = await boot(ASK, { url: 'https://www.youtube.com/tv' + address });
      const waiting = list.win.sessionStorage.getItem(PENDING);
      t(n(`nothing chosen, only a playlist ${label}: Home, the playlist kept for after the pick`),
        list.win.location.href === 'https://www.youtube.com/tv#/' && waiting === 'https://www.youtube.com/tv' + address, `${list.win.location.href} ${waiting}`);
      list.win.close();
    }

    const kept = await boot(ASK, { session: { [KEY]: String(Date.now()) }, url: 'https://www.youtube.com/tv?v=abc#/' });
    t(n('chosen: a video in the address stays'), kept.win.location.search === '?v=abc' && !kept.win.sessionStorage.getItem(PENDING));
    kept.win.close();

    // Quick Start+: the app sleeps in the background (TV off, another app); back, it asks again.
    const away = async (cfg, { hide = true } = {}) => {
      const env = await boot(cfg, { session: { [KEY]: String(Date.now()) }, url: 'https://www.youtube.com/tv?v=abc&t=5#/watch?v=abc' });
      let hidden = false;
      env.navsBefore = env.navs.length;
      Object.defineProperty(env.win.document, 'hidden', { get: () => hidden, configurable: true });
      if (hide) {
        hidden = true;
        env.win.document.dispatchEvent(new env.win.Event('visibilitychange'));
      }
      hidden = false;
      env.win.document.dispatchEvent(new env.win.Event('visibilitychange'));
      return env;
    };
    const back = await away(ASK);
    t(n('back from the background: Home, the session account dropped'), back.win.location.hash === '#/' &&
      back.win.location.search === '' && !back.win.sessionStorage.getItem(KEY), back.win.location.href);
    t(n('...and a new start for the selector: one reload'), back.navs.length - back.navsBefore === 1, back.navs.join(' | '));
    back.win.close();
    const notHidden = await away(ASK, { hide: false });
    t(n('visible without having been hidden: the page stays'), /v=abc/.test(notHidden.win.location.href) && !!notHidden.win.sessionStorage.getItem(KEY) &&
      notHidden.navs.length === notHidden.navsBefore, notHidden.win.location.href);
    notHidden.win.close();
    const autoAway = await away({ enableAutoLogin: true, autoSelectAccount: true });
    t(n('Auto Login, back from the background: the page stays'), /v=abc/.test(autoAway.win.location.href) && autoAway.navs.length === autoAway.navsBefore, autoAway.win.location.href);
    autoAway.win.close();

    // Brought back with a video (a voice search, a cast): the page that loads asks and holds the video back.
    for (const [label, cfg, asks] of [['"always ask"', ASK, true], ['Auto Login', { enableAutoLogin: true, autoSelectAccount: true }, false]]) {
      const env = await boot(cfg, { session: { [KEY]: String(Date.now()) } });
      const { win } = env;
      const before = env.navs.length;
      let hidden = true;
      Object.defineProperty(win.document, 'hidden', { get: () => hidden, configurable: true });
      win.document.dispatchEvent(new win.Event('visibilitychange'));
      win.document.dispatchEvent(new win.CustomEvent('webOSRelaunch', { detail: { contentTarget: 'v=zzz' } }));
      t(n(`${label}, back from the background with a video: ${asks ? 'the account is asked for again' : 'the account stays'}`),
        !win.sessionStorage.getItem(KEY) === asks, String(win.sessionStorage.getItem(KEY)));
      hidden = false;
      win.document.dispatchEvent(new win.Event('visibilitychange'));
      t(n('...and only the video is loaded, not Home over it'), env.navs.length - before === 1, String(env.navs.length - before));
      win.close();
    }

    const auto = await boot({ enableAutoLogin: true, autoSelectAccount: true }, { url: 'https://www.youtube.com/tv?v=abc#/' });
    t(n('Auto Login: a video in the address stays'), auto.win.location.search === '?v=abc' && !auto.win.sessionStorage.getItem(PENDING));
    auto.win.close();
  }
  {
    const env = await boot({ enableAutoLogin: false, autoSelectAccount: true });
    const cmd = selector();
    env.resolve(cmd);
    t(n('Bypass Nag Screens off: the selector command is passed on'), env.seen[env.seen.length - 1].command === cmd);
    env.win.close();
  }
  {
    // A command without the shape expected: passed on, no throw.
    const env = await boot({ enableAutoLogin: true, autoSelectAccount: true });
    const cmd = { startAccountSelectorCommand: null };
    let threw = null;
    try { env.resolve(cmd); } catch (e) { threw = e; }
    t(n('a selector command with nothing in it is passed on'), !threw && env.seen[env.seen.length - 1].command === cmd, threw && threw.message);
    env.win.close();
  }
});
