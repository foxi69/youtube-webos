/**
 * Thumbnail quality: the URLs in a parsed response are upgraded, and checked by
 * probes. Return YouTube Dislike: the description panel is found by the focus,
 * and the arrows move in it. Force Max Quality: the video goes to its best
 * level.
 *
 *   node bench/module-behaviour-test.cjs <bundle> [legacy|modern]
 *
 * `modern`: Chrome 87 with a webOS 23 user agent, instead of Chrome 38.
 */
const { createReporter, bootPage, wait, stepTime } = require('./harness.cjs');

function boot(cfg, html, url, before = () => { }) {
  const probed = [];
  const { win, frames } = bootPage({
    html,
    url,
    xhr: class {
      open(m, u) { this._u = u; } send() { probed.push(this._u); if (this.onerror) this.onerror(); }
      setRequestHeader() { } getResponseHeader() { return null; } addEventListener() { }
    },
    config: Object.assign({
      enableAdBlock: true, enableLegacyEmojiFix: false, enableSponsorBlock: false,
      enableReturnYouTubeDislike: false, thumbnailQuality: 'off', enableAutoLogin: false
    }, cfg),
    // The frames wait until the test runs them (pump), each called with 0.
    raf: 'manual',
    frameTime: 0,
    // Before the environment is applied: the Chrome 38 one takes this fetch
    // away again, so only a modern run sees it.
    setup(win) {
      before(win);
      win.fetch = () => Promise.reject(new Error('offline'));
      win.Element.prototype.getBoundingClientRect = function () {
        return { top: 0, left: 0, right: 200, bottom: 100, width: 200, height: 100, x: 0, y: 0 };
      };
      win.Element.prototype.scrollIntoView = function () { };
      // jsdom loads no images, so the module would wait for its WebP check for
      // ever: the answer is "no WebP", as in Chromium 38. Tiles on screen are
      // probed by loading the image, so a load counts as a probe too.
      win.Image = class { set src(v) { probed.push(v); setTimeout(() => this.onerror && this.onerror(), 0); } };
    }
  });
  return { win, probed, pump: frames.pump };
}

const { t, run } = createReporter();
stepTime();
const tick = () => wait(0);

run(async () => {
  await wait(500);
  // ---- thumbnail-quality: URLs are rewritten in the parsed response ----
  // Inside adblock.js's JSON.parse hook, before the app sees the response; an
  // unproven size is checked by a probe in the background.
  const pad = 'z'.repeat(600);
  const tileResponse = (NS, ids) => NS({
    responseContext: { _pad: pad },
    contents: {
      anything: {
        items: ids.map((id) => ({
          tileRenderer: {
            header: {
              tileHeaderRenderer: {
                thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg', width: 480, height: 360 }] }
              }
            }
          }
        }))
      }
    }
  });
  const urlsOf = (out) => out.contents.anything.items.map(
    (it) => it.tileRenderer.header.tileHeaderRenderer.thumbnail.thumbnails[0].url);
  const html = '<!doctype html><html><body class="WEB_PAGE_TYPE_BROWSE"><ytlr-app></ytlr-app></body></html>';

  {
    const { win, probed } = boot({ thumbnailQuality: 'eager' }, html);
    await tick();
    const out = win.JSON.parse(tileResponse(win.JSON.stringify, ['abc123XYZ_-']));
    t('eager mode: tile rewritten to maxresdefault',
      urlsOf(out)[0] === 'https://i.ytimg.com/vi/abc123XYZ_-/maxresdefault.jpg', urlsOf(out)[0]);
    await wait(1500);
    t('eager mode: the unproven rung is verified', probed.some((u) => /abc123XYZ_-\/maxresdefault/.test(u)),
      'probed: ' + probed.slice(0, 4).join(' | '));
  }

  {
    const { win, probed } = boot({ thumbnailQuality: 'safe' }, html);
    await tick();
    const out = win.JSON.parse(tileResponse(win.JSON.stringify, ['safe0000000']));
    t('safe mode: unproven rung is not drawn',
      urlsOf(out)[0] === 'https://i.ytimg.com/vi/safe0000000/hqdefault.jpg', urlsOf(out)[0]);
    await wait(1500);
    t('safe mode: a probe asks for the higher rung',
      probed.some((u) => /safe0000000\/maxresdefault/.test(u)), 'probed: ' + probed.slice(0, 4).join(' | '));
    t('safe mode: the rung it already has is never probed',
      !probed.some((u) => /hqdefault/.test(u)), 'probed: ' + probed.join(' | '));
  }

  {
    const { win, probed } = boot({ thumbnailQuality: 'off' }, html);
    await tick();
    const out = win.JSON.parse(tileResponse(win.JSON.stringify, ['off00000000']));
    await wait(1500);
    t('switched off: response left alone and nothing probed',
      /off00000000\/hqdefault/.test(urlsOf(out)[0]) && !probed.some((u) => /off00000000/.test(u)),
      urlsOf(out)[0] + ' / probed: ' + probed.join(' | '));
  }

  {
    // The on-screen tiles of an earlier response use up the visible budget: the
    // tiles of a new one, below the fold, are probed next, without the idle
    // delay.
    const rendered = [];
    for (let i = 0; i < 24; i++) rendered.push('onscreen' + String(i).padStart(3, '0'));
    const tiles = rendered.map((id) =>
      `<ytlr-thumbnail-details style="background-image: url(https://i.ytimg.com/vi/${id}/hqdefault.jpg)"></ytlr-thumbnail-details>`).join('');
    const { win, probed } = boot({ thumbnailQuality: 'safe' },
      '<!doctype html><html><body class="WEB_PAGE_TYPE_BROWSE"><ytlr-app>' + tiles + '</ytlr-app></body></html>');
    await tick();
    // The module's clock stands still, so the idle gate (1.2 s after a parse)
    // never opens: only the budgets let probes go.
    const frozen = win.performance.now();
    Object.defineProperty(win.performance, 'now', { value: () => frozen, configurable: true });
    win.JSON.parse(tileResponse(win.JSON.stringify, rendered));
    await wait(200);
    const fresh = ['newtile0000', 'newtile0001', 'newtile0002', 'newtile0003'];
    win.JSON.parse(tileResponse(win.JSON.stringify, fresh));
    await wait(500);
    const reached = fresh.filter((id) => probed.some((u) => u.indexOf('/' + id + '/') !== -1));
    t('thumbnails: a new parse\'s tiles are probed before the idle delay once the on-screen budget is spent',
      reached.length === fresh.length, 'probed: ' + reached.join(',') + ' of ' + probed.length + ' probes');
  }

  // ---- return-dislike: panel detection + navigation ----
  {
    const { win, pump } = boot({ enableReturnYouTubeDislike: true },
      '<!doctype html><html><body class="WEB_PAGE_TYPE_WATCH"><ytlr-app>' +
      '<div id="ytlr-player__player-container"><video></video></div></ytlr-app></body></html>',
      'https://www.youtube.com/tv#/watch?v=dQw4w9WgXcQ');
    await wait(900);
    const d = win.document;
    const ryd = win.returnYouTubeDislike;
    t('RYD instance created', !!ryd);

    // Build a description panel a few levels below <ytlr-app>, as YouTube does.
    const app = d.querySelector('ytlr-app');
    const wrap1 = d.createElement('div'); const wrap2 = d.createElement('div');
    const panel = d.createElement('ytlr-structured-description-content-renderer');
    const items = [];
    for (let i = 0; i < 4; i++) {
      const it = d.createElement('div');
      it.setAttribute('role', 'menuitem');
      it.setAttribute('tabindex', '0');
      const inner = d.createElement('span'); // focus lands on a child
      inner.setAttribute('tabindex', '0');
      it.appendChild(inner);
      panel.appendChild(it); items.push({ it, inner });
    }
    wrap2.appendChild(panel); wrap1.appendChild(wrap2); app.appendChild(wrap1);
    await tick(); pump(); await tick();

    // Focus a descendant: panel must be discovered by ancestor walk.
    items[1].inner.focus();
    await tick();
    t('panel detected by focus (ancestor walk)', ryd.panelElement === panel,
      ryd.panelElement ? ryd.panelElement.tagName : 'null');
    t('panel marked focused', ryd.isPanelFocused === true);
    t('menu item resolved from a focused child',
      ryd.lastFocusedElement === items[1].it,
      ryd.lastFocusedElement ? ryd.lastFocusedElement.getAttribute('role') : 'null');

    // The arrows move within the panel. jsdom does not let a dispatched event be
    // trusted, so the handler is called with a plain object that is.
    const key = (code, synthetic) => {
      const e = {
        isTrusted: true, keyCode: code,
        key: code === 40 ? 'ArrowDown' : code === 38 ? 'ArrowUp' : 'Enter',
        preventDefault() { }, stopPropagation() { }
      };
      if (synthetic) e.__foxtendedSynthetic = true;
      ryd.handleNavigation(e);
      return e;
    };
    const before = ryd.focusedIndex;
    key(40); // ArrowDown
    await tick();
    t('ArrowDown advances the focused item', ryd.focusedIndex === (before + 1) % 4,
      `${before} -> ${ryd.focusedIndex}`);

    // A key press of the app's own is ignored, called directly or dispatched.
    const idx = ryd.focusedIndex;
    key(40, true);
    await tick();
    t('mod-synthesised ArrowDown is ignored (marker)', ryd.focusedIndex === idx,
      `${idx} -> ${ryd.focusedIndex}`);

    const de = new win.KeyboardEvent('keydown', { bubbles: true, cancelable: true });
    Object.defineProperty(de, 'keyCode', { get: () => 40, configurable: true });
    de.__foxtendedSynthetic = true;
    d.activeElement.dispatchEvent(de);
    await tick();
    t('mod-synthesised ArrowDown ignored through real dispatch',
      ryd.focusedIndex === idx, `${idx} -> ${ryd.focusedIndex}`);

    // Focus leaving the panel clears the flag.
    const outside = d.createElement('div');
    outside.setAttribute('tabindex', '0');
    app.appendChild(outside);
    outside.focus();
    await tick();
    t('focus outside the panel clears isPanelFocused', ryd.isPanelFocused === false);
  }

  // ---- video-quality: Force Max Quality upgrades to the video's best level ----
  // A 1440p video that plays in 720p is not at its best level yet.
  for (const [start, want] of [['hd720', 1], ['hd1440', 0]]) {
    const { win, pump } = boot({ forceQuality: 'max' },
      '<body class="WEB_PAGE_TYPE_WATCH"><div id="ytlr-player__player-container-player"></div></body>',
      'https://www.youtube.com/tv#/watch?v=abc');
    const p = win.document.getElementById('ytlr-player__player-container-player');
    let q = start, set = 0;
    Object.assign(p, {
      setPlaybackQualityRange() { set++; q = 'hd1440'; }, setPlaybackQuality() { },
      getPlaybackQuality: () => q, getPlaybackQualityLabel: () => q,
      getAvailableQualityLevels: () => ['hd1440', 'hd1080', 'hd720', 'auto'],
      getVideoData: () => ({ video_id: 'abc' }), getPlayerState: () => 1,
      pauseVideo() { }, playVideo() { }, isInline: () => false, addEventListener() { }
    });
    win.dispatchEvent(new win.CustomEvent('yt-navigate-finish', { detail: { pageType: 'watch' } }));
    await wait(300);
    pump(); pump();
    t(`force max quality from ${start}: ${want ? 'upgrades' : 'leaves it'}`, set === want, `set=${set}`);
  }

  // ---- refused-video: why a video does not play ----
  for (const [name, status, formats, want, details, page = 'WATCH', hash = '#/watch?v=abc'] of [
    ['refused', 'LOGIN_REQUIRED', null, 'YouTube did not play this video: LOGIN_REQUIRED, error 150'],
    ['refused, the answer with its id', 'LOGIN_REQUIRED', null, 'YouTube did not play this video: LOGIN_REQUIRED, error 150', { videoId: 'abc' }],
    ['the last answer was about another one', 'LOGIN_REQUIRED', null, 'YouTube did not play this video: error 150', { videoId: 'other' }],
    ['the last answer was about a stream that has yet to start', 'LIVE_STREAM_OFFLINE', null, 'YouTube did not play this video: error 150', { videoId: 'other' }],
    ['protected formats alone', 'OK', [{ drmFamilies: ['WIDEVINE'] }, { drmFamilies: ['WIDEVINE'] }], 'YouTube did not play this video: protected (DRM), error 150'],
    ['some of them protected', 'OK', [{ drmFamilies: ['WIDEVINE'] }, {}], 'YouTube did not play this video: error 150'],
    ['a stream that has yet to start', 'LIVE_STREAM_OFFLINE', null, ''],
    ['a Short, whose address names none', 'LOGIN_REQUIRED', null, 'YouTube did not play this video: LOGIN_REQUIRED, error 150', undefined, 'SHORTS', '#/'],
    ['a preview on Home', 'LOGIN_REQUIRED', null, '', undefined, 'BROWSE', '#/']
  ]) {
    const heard = {};
    // The player is there as the app starts: it is listened to on any page then.
    const { win, pump } = boot({}, `<body class="WEB_PAGE_TYPE_${page}"><div id="ytlr-player__player-container-player"></div></body>`,
      'https://www.youtube.com/tv' + hash, ({ document }) => Object.assign(document.getElementById('ytlr-player__player-container-player'), {
        setPlaybackQualityRange() { }, setPlaybackQuality() { }, getPlaybackQuality: () => 'auto', getPlaybackQualityLabel: () => 'auto',
        getAvailableQualityLevels: () => ['auto'], getVideoData: () => ({ video_id: 'abc' }), getPlayerState: () => -1,
        pauseVideo() { }, playVideo() { }, isInline: () => false, addEventListener(type, fn) { heard[type] = fn; }
      }));
    await wait(300);
    pump(); pump();
    win.JSON.parse(JSON.stringify({ responseContext: { visitorData: 'v'.repeat(500) }, playabilityStatus: { status }, videoDetails: details, ...(formats && { streamingData: { adaptiveFormats: formats } }) }));
    if (heard.onError) heard.onError(150);
    pump(); pump();
    const said = (/YouTube did not play[^<]*/.exec(win.document.body.innerHTML) || [''])[0];
    t(`a video that does not play, ${name}: ${want ? 'the message says why' : 'no message'}`, !!heard.onError && said === want, said || 'none');
  }

  // Levels not listed yet (only 'auto'): nothing is asked and the video is
  // not paused. A request the player does not follow shows no toast.
  for (const [levels, moves, name] of [[['auto'], true, 'levels not listed yet'], [['hd1440', 'hd720', 'auto'], false, 'the player does not switch']]) {
    const { win, pump } = boot({ forceQuality: 'max' },
      '<body class="WEB_PAGE_TYPE_WATCH"><div id="ytlr-player__player-container-player"></div></body>',
      'https://www.youtube.com/tv#/watch?v=abc');
    const p = win.document.getElementById('ytlr-player__player-container-player');
    let q = 'hd720', set = 0, paused = 0;
    Object.assign(p, {
      setPlaybackQualityRange() { set++; if (moves) q = 'hd1440'; }, setPlaybackQuality() { },
      getPlaybackQuality: () => q, getPlaybackQualityLabel: () => q,
      getAvailableQualityLevels: () => levels,
      getVideoData: () => ({ video_id: 'abc' }), getPlayerState: () => 1,
      pauseVideo() { paused++; }, playVideo() { }, isInline: () => false, addEventListener() { }
    });
    win.dispatchEvent(new win.CustomEvent('yt-navigate-finish', { detail: { pageType: 'watch' } }));
    await wait(300);
    pump(); pump();
    await wait(700);
    const toast = /quality upgraded/i.test(win.document.body.textContent);
    if (moves) t(`force max quality, ${name}: no request, no pause, no toast`, set === 0 && paused === 0 && !toast, `set=${set} paused=${paused} toast=${toast}`);
    else t(`force max quality, ${name}: asked, but no "upgraded" toast`, set > 0 && !toast, `set=${set} toast=${toast}`);
  }
});
