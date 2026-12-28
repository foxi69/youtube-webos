/**
 * Skip AI-Upscaled Qualities and Force Max Quality's "Up to" limit: the video
 * formats they drop from a player response, the ones they keep, and the panel
 * row that sets Force Max Quality with its limit.
 *
 * Usage: node bench/video-formats-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage, wait, UA, setting } = require('./harness.cjs');

const pad = 'z'.repeat(600);

// opts.mse: the TV's MediaSource.isTypeSupported (none by default, as in jsdom).
function boot(cfg, opts = {}) {
  let NS;
  const { win } = bootPage({
    bodyClass: 'WEB_PAGE_TYPE_BROWSE',
    userAgent: UA.webos23,
    launchParams: '{}',
    raf: 'manual',
    config: Object.assign({
      enableAdBlock: true, enableLegacyEmojiFix: false, enableSponsorBlock: false,
      enableReturnYouTubeDislike: false, thumbnailQuality: 'off', enableAutoLogin: false
    }, cfg),
    consoleErrors: false,
    restoreRemove: false,
    setup: (w) => {
      NS = w.JSON.stringify;
      if (opts.mse) w.MediaSource = { isTypeSupported: opts.mse };
      // opts.setup(w): more of the page set up before the bundle runs.
      if (opts.setup) opts.setup(w);
    },
    fetch: () => Promise.reject(new Error('offline'))
  });
  const parse = (obj) => win.JSON.parse(NS(obj));
  return { win, parse };
}

const { t, run } = createReporter();

const b64url = (str) => Buffer.from(str, 'latin1').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// The xtags YouTube sends on a "Super resolution" format, and the same pair with another tag before it.
const SR = 'CgcKAnNyEgEx';
const SR_AFTER_OTHER = b64url('\n\u0009\n\u0002ab\u0012\u0003xyz' + '\n\u0007\n\u0002sr\u0012\u00011');
const NOT_SR = b64url('\n\u0007\n\u0002sr\u0012\u00010');

// A size's level, as YouTube's player tells it: one up to 1.3 times as big still counts to it.
const LEVELS = [4320, 2880, 2160, 1440, 1080, 720, 480, 360, 240, 144];
const levelOf = (w, h) => {
  const smaller = LEVELS.findIndex((lines) => Math.max(w, h) >= Math.floor(lines * 16 / 9) * 1.3 || Math.min(w, h) >= lines * 1.3);
  return smaller === -1 ? 144 : LEVELS[Math.max(smaller - 1, 0)];
};
const video = (itag, w, h, xtags) => {
  const f = { itag, mimeType: 'video/webm; codecs="vp9"', width: w, height: h, qualityLabel: levelOf(w, h) + 'p' };
  if (xtags) f.xtags = xtags;
  return f;
};
const audio = { itag: 251, mimeType: 'audio/webm; codecs="opus"' };
const player = (formats) => ({ responseContext: { _pad: pad }, streamingData: { adaptiveFormats: formats } });
const itags = (r) => r.streamingData.adaptiveFormats.map((f) => f.itag).join(',');

const list = () => [video(401, 3840, 2160, SR), video(400, 2560, 1440), video(399, 1920, 1080), video(398, 1280, 720), audio];

run(async () => {
  // ---- Skip AI-Upscaled Qualities ----
  {
    const { parse } = boot({ removeUpscaledFormats: true });
    t('upscaled: the "Super resolution" format is dropped, the rest stay',
      itags(parse(player(list()))) === '400,399,398,251', itags(parse(player(list()))));
    t('upscaled: the sr=1 pair is found beside another tag',
      itags(parse(player([video(401, 3840, 2160, SR_AFTER_OTHER), video(399, 1920, 1080), audio]))) === '399,251');
    t('upscaled: sr=0 is no upscale',
      itags(parse(player([video(401, 3840, 2160, NOT_SR), video(399, 1920, 1080), audio]))) === '401,399,251');
    t('upscaled: a video with only upscaled formats keeps them',
      itags(parse(player([video(401, 3840, 2160, SR), audio]))) === '401,251');
    const wrapped = parse({ responseContext: { _pad: pad }, playerResponse: player(list()), contents: { singleColumnWatchNextResults: {} } });
    t('upscaled: a playerResponse inside a watch response', itags(wrapped.playerResponse) === '400,399,398,251', itags(wrapped.playerResponse));
    t('upscaled: on with Ad Blocking off too',
      itags(boot({ removeUpscaledFormats: true, enableAdBlock: false }).parse(player(list()))) === '400,399,398,251');

    const off = boot({ removeUpscaledFormats: false });
    t('upscaled off: nothing dropped', itags(off.parse(player(list()))) === '401,400,399,398,251');
  }

  // ---- Force Max Quality: Up to ----
  {
    const capped = boot({ forceQuality: 'up1080', removeUpscaledFormats: false });
    t('up to 1080p: the formats above it go, audio stays',
      itags(capped.parse(player(list()))) === '399,398,251', itags(capped.parse(player(list()))));
    // With a 1440p format to drop beside them, so a height-only test (1920 > 1080) would drop the vertical ones too.
    const vertical = capped.parse(player([video(299, 1080, 1920), video(298, 720, 1280), video(398, 1280, 720), video(400, 2560, 1440), audio]));
    t('up to 1080p: a vertical 1080x1920 counts as 1080p, by its short side',
      itags(vertical) === '299,298,398,251', itags(vertical));
    t('up to 1080p: only the label to go by',
      itags(capped.parse(player([{ itag: 1, mimeType: 'video/mp4', qualityLabel: '1440p60' }, { itag: 2, mimeType: 'video/mp4', qualityLabel: '1080p60' }]))) === '2');
    // A limit not in the list (up360, from a later build or a damaged copy)
    // caps nothing; a listed one (up480) and Max are the controls.
    const formats360 = () => player([video(398, 1280, 720), video(397, 854, 480), video(396, 640, 360), audio]);
    t('an unknown limit (up360) caps nothing', itags(boot({ forceQuality: 'up360' }).parse(formats360())) === '398,397,396,251');
    t('...a listed one (up480) does', itags(boot({ forceQuality: 'up480' }).parse(formats360())) === '397,396,251');
    t('...and Max caps nothing either', itags(boot({ forceQuality: 'max' }).parse(formats360())) === '398,397,396,251');
    // Both on, the limit wins: the only 720p is upscaled, beside a native
    // 1440p. It stays and the 1440p goes, or the video would play above the
    // limit. With nothing under the limit at all, the upscaled one still goes.
    const onlyUpscaledFits = boot({ forceQuality: 'up720', removeUpscaledFormats: true }).parse(player([video(400, 2560, 1440), video(398, 1280, 720, SR), audio]));
    t('up to 720p and upscaled: the upscaled 720p stays, the 1440p goes', itags(onlyUpscaledFits) === '398,251', itags(onlyUpscaledFits));
    const noneFits = boot({ forceQuality: 'up480', removeUpscaledFormats: true })
      .parse(player([video(401, 3840, 2160, SR), video(399, 1920, 1080), audio]));
    t('up to 480p and upscaled, nothing that small: the upscaled one still goes', itags(noneFits) === '399,251', itags(noneFits));
    // A label of an unknown shape (one that cannot even be made a string): that
    // format counts as of unknown size, and the cap still applies to the rest.
    const odd = boot({ forceQuality: 'up720' }).parse(player([{ itag: 5, mimeType: 'video/mp4', qualityLabel: { toString: null } },
      video(400, 2560, 1440), video(398, 1280, 720), audio]));
    t('up to 720p: a label of another shape is not known, the cap still drops 1440p', itags(odd) === '5,398,251', itags(odd));
    t('up to 480p: a video with nothing that small keeps its formats',
      itags(boot({ forceQuality: 'up480' }).parse(player([video(399, 1920, 1080), video(398, 1280, 720), audio]))) === '399,398,251');
    // Its control: with a 480p format there, the cap applies (480p stays, 720p goes).
    t('up to 480p: with a 480p format, the bigger ones go',
      itags(boot({ forceQuality: 'up480' }).parse(player([video(398, 1280, 720), video(397, 854, 480), audio]))) === '397,251');
    // Above 2160p too: Max and Off keep a 4320p format, Up to 2160p drops only it.
    const eightK = () => player([video(402, 7680, 4320), video(401, 3840, 2160), video(399, 1920, 1080), audio]);
    t('Max and Off keep a 4320p format, Up to 2160p drops only it',
      itags(boot({ forceQuality: 'max', removeUpscaledFormats: false }).parse(eightK())) === '402,401,399,251' &&
      itags(boot({ forceQuality: 'off', removeUpscaledFormats: false }).parse(eightK())) === '402,401,399,251' &&
      itags(boot({ forceQuality: 'up2160', removeUpscaledFormats: false }).parse(eightK())) === '401,399,251');
    t('Max: no limit',
      itags(boot({ forceQuality: 'max', removeUpscaledFormats: false }).parse(player(list()))) === '401,400,399,398,251');
    t('Off: no limit',
      itags(boot({ forceQuality: 'off', removeUpscaledFormats: false }).parse(player(list()))) === '401,400,399,398,251');
    t('both: the upscaled format and the ones above the limit',
      itags(boot({ forceQuality: 'up1440', removeUpscaledFormats: true }).parse(player(list()))) === '400,399,398,251');
    // An upscaled format under the limit and a real one above it: each filter has its own to drop.
    const mixed = [video(399, 1920, 1080, SR), video(400, 2560, 1440), video(398, 1280, 720), audio];
    const both = boot({ forceQuality: 'up1080', removeUpscaledFormats: true }).parse(player(mixed));
    t('both: each filter drops its own (the upscaled 1080p, the real 1440p)', itags(both) === '398,251', itags(both));
  }
  // ---- Only formats the TV can play count as left ----
  {
    // A TV without AV1: MSE says no to av01.
    const noAv1 = (type) => String(type).indexOf('av01') === -1;
    const av1 = (itag, w, h, xtags) => Object.assign(video(itag, w, h, xtags), { mimeType: 'video/mp4; codecs="av01.0.08M.08"' });
    const avc = (itag, w, h, xtags) => Object.assign(video(itag, w, h, xtags), { mimeType: 'video/mp4; codecs="avc1.640028"' });
    const probed = [];
    const up = boot({ removeUpscaledFormats: true }, { mse: (type) => { probed.push(type); return noAv1(type); } })
      .parse(player([av1(399, 1920, 1080), avc(137, 1920, 1080, SR), audio]));
    t('playable: precondition: the probe of the TV was asked', probed.some((p) => p.indexOf('av01') !== -1), probed.join(' | '));
    t('playable: no AV1 on the TV, only an upscaled AVC to play: the upscaled one stays',
      itags(up) === '399,137,251', itags(up));
    const upOk = boot({ removeUpscaledFormats: true }, { mse: noAv1 })
      .parse(player([av1(399, 1920, 1080), avc(136, 1280, 720), avc(137, 1920, 1080, SR), audio]));
    t('playable: control: with a real AVC left, the upscaled one goes', itags(upOk) === '399,136,251', itags(upOk));
    const cap = boot({ forceQuality: 'up720', removeUpscaledFormats: false }, { mse: noAv1 })
      .parse(player([av1(398, 1280, 720), avc(137, 1920, 1080), audio]));
    t('playable: no AV1, the only AVC above the limit: it stays', itags(cap) === '398,137,251', itags(cap));
    const throws = boot({ forceQuality: 'up720', removeUpscaledFormats: false }, { mse: () => { throw new Error('probe'); } })
      .parse(player([av1(398, 1280, 720), avc(137, 1920, 1080), audio]));
    t('playable: a probe that throws counts as no: the formats stay', itags(throws) === '398,137,251', itags(throws));
    // The probe throws for AV1 only, and an AVC 720p is there to play: handled
    // as a no, the cap still applies (1080p goes); an exception that escaped
    // would leave the whole response as it came (1080p stays).
    const avcOnly = (type) => { if (String(type).indexOf('av01') !== -1) throw new Error('probe'); return true; };
    const contained = boot({ forceQuality: 'up720', removeUpscaledFormats: false }, { mse: avcOnly })
      .parse(player([av1(398, 1280, 720), avc(136, 1280, 720), avc(137, 1920, 1080), audio]));
    t('playable: a probe that throws is contained: the cap still applies with a playable AVC left',
      itags(contained) === '398,136,251', itags(contained));
  }

  // ---- A format of no known size: kept, and no reason to drop the bigger ones ----
  {
    const avc = (itag, w, h) => Object.assign(video(itag, w, h), { mimeType: 'video/mp4; codecs="avc1.640028"' });
    const unknown = (itag) => ({ itag, mimeType: 'video/mp4; codecs="avc1.640033"' });
    const only = boot({ forceQuality: 'up1080', removeUpscaledFormats: false })
      .parse(player([avc(264, 2560, 1440), unknown(266), audio]));
    t('no known size: with nothing known to fit, the 1440p stays beside it', itags(only) === '264,266,251', itags(only));
    const fits = boot({ forceQuality: 'up1080', removeUpscaledFormats: false })
      .parse(player([avc(264, 2560, 1440), unknown(266), avc(136, 1280, 720), audio]));
    t('no known size: control: with a 720p known to fit, the 1440p goes and the unknown one stays',
      itags(fits) === '266,136,251', itags(fits));
  }

  // ---- A format counts as what YouTube names it, one without a name by its size ----
  {
    const upTo = (lines, formats) => itags(boot({ forceQuality: 'up' + lines, removeUpscaledFormats: false }).parse(player(formats.concat(audio))));
    const sizes = () => [video(400, 2560, 1072), video(399, 1920, 800), video(398, 1080, 1920), video(396, 1080, 2400), video(397, 640, 480)];
    const unnamed = sizes().map((format) => { delete format.qualityLabel; return format; });
    const wide = upTo(1080, sizes()) + ' / ' + upTo(1080, unnamed);
    t('Up to 1080p: a 21:9 2560x1072 (1440p) goes; 1920x800, vertical 1080x1920 and 1080x2400 (20:9, a phone size) and 640x480 stay, with a label or without',
      wide === '399,398,396,397,251 / 399,398,396,397,251', wide);
    const upright = [video(136, 720, 1280), video(137, 608, 1080), video(134, 406, 720)];
    t('precondition: YouTube names an upright 608x1080 480p', upright.map((format) => format.qualityLabel).join() === '720p,480p,360p', upright.map((format) => format.qualityLabel).join());
    t('Up to 480p: ...and it stays, the 720x1280 goes', upTo(480, upright) === '137,134,251', upTo(480, upright));
    // The name of a 360° video's formats ends in s.
    const round = [[402, 5120, 2560], [401, 4096, 2048], [400, 2560, 1280]].map((x) => { const format = video(...x); format.qualityLabel = levelOf(x[1], x[2]) + 's60'; return format; });
    t('Up to 2160p: a 360° video keeps its 4096x2048 (2160s), its 5120x2560 (2880s) goes', upTo(2160, round) === '401,400,251', upTo(2160, round));
  }

  // ---- Up to as the only filter on ----
  {
    // Every other filter of player responses off: Ad Blocking (and the
    // filters under it), the upscaled formats, end cards, thumbnails, nag
    // screens, captions at start, original audio, the long-press menu, DeArrow.
    const alone = {
      enableAdBlock: false, removeUpscaledFormats: false, hideEndcards: false, thumbnailQuality: 'off',
      enableAutoLogin: false, subtitlesAtStart: 'youtube', forceOriginalAudio: false,
      extendLongPressMenu: false, enableDeArrow: false, enableLegacyEmojiFix: false
    };
    const withAds = (formats) => Object.assign(player(formats), { adPlacements: [{ a: 1 }] });
    const max = boot(Object.assign({}, alone, { forceQuality: 'max' })).parse(withAds(list()));
    t('nothing else on: with Max, a player response is left as it is (its ads too)',
      itags(max) === '401,400,399,398,251' && max.adPlacements.length === 1, itags(max) + ' ' + max.adPlacements.length);
    const capped = boot(Object.assign({}, alone, { forceQuality: 'up1080' })).parse(withAds(list()));
    t('nothing else on: Up to 1080p still drops the formats above it',
      itags(capped) === '399,398,251' && capped.adPlacements.length === 1, itags(capped) + ' ' + capped.adPlacements.length);
    // A big response of no known kind: the fallback walk serves none of the
    // format filters, so with only them on it is not walked. Its lookups of
    // `gridRenderer` are counted (the walk asks each object it meets).
    const walked = (cfg) => {
      let looks = 0;
      const { parse } = boot(cfg, {
        setup: (w) => {
          const own = w.Object.prototype.hasOwnProperty;
          w.Object.prototype.hasOwnProperty = function (key) { if (key === 'gridRenderer') looks++; return own.call(this, key); };
        }
      });
      parse({ responseContext: {}, unknownKind: { _pad: 'z'.repeat(12000), nested: { gridRenderer: { items: [{ a: 1 }] } } } });
      return looks;
    };
    t('unknown response: precondition: walked with a feed filter on', walked(Object.assign({}, alone, { forceQuality: 'up1080', enableAdBlock: true, removeMixes: true })) > 0);
    t('unknown response: not walked with only Up to on', walked(Object.assign({}, alone, { forceQuality: 'up1080' })) === 0);
    t('unknown response: not walked with only Skip AI-Upscaled Qualities on', walked(Object.assign({}, alone, { removeUpscaledFormats: true })) === 0);
  }

  // ---- The setting ----
  {
    const { win } = boot({ forceQuality: 'off' });
    const force = setting(win, 'forceQuality');
    const stored = () => {
      const c = JSON.parse(win.localStorage.getItem('foxtended-configuration') || '{}');
      return c.forceQuality;
    };
    t('settings: Best quality starts at Off', force.value === 'Off', force.value);
    force.step(); await wait(260);
    t('settings: the next choice is Max', force.value === 'Max' && stored() === 'max', force.value + ' ' + stored());
    force.step(); force.step(); force.step(); await wait(260);
    t('settings: then Up to 1080p', force.value === 'Up to 1080p' && stored() === 'up1080', force.value + ' ' + stored());
    force.step(-1); force.step(-1); force.step(-1); force.step(-1); await wait(260);
    t('settings: back to Off', force.value === 'Off' && stored() === 'off', force.value + ' ' + stored());
    force.pick('Up to 480p'); await wait(260);
    t('settings: Up to 480p, the last choice', force.value === 'Up to 480p' && stored() === 'up480', force.value + ' ' + stored());
  }
});
