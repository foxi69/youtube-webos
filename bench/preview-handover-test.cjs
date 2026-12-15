/**
 * Open Playing Previews Without Reloading: the blockAdoption flag the server
 * puts on a preview's data is cleared in the response, so OK on a playing
 * preview carries that playback on (adblock.js, allowPreviewHandover).
 *
 * Where the flag sits in a real response is not known here: the fixtures put
 * it in several places, which is what the search by name is for.
 *
 * Usage: node bench/preview-handover-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage, trustedKey, wait, UA } = require('./harness.cjs');

const GREEN = 404;
const LABEL = 'Open Playing Previews Without Reloading';

// Everything that needs the JSON.parse hook off, so a case can show the
// switch keeps the hook by itself. With the left menu's entries learnt
// (LEARNT): until then Hide Left Menu Entries keeps the hook too.
const ALL_OFF = {
  enableAdBlock: false, enableTrackingBlock: false, removeGlobalShorts: false,
  removeLiveVideos: false, aiVideos: 'show', removeTopLiveGames: false,
  removeMostRelevant: false, hideEndcards: false,
  enableLegacyEmojiFix: false, enableSponsorBlock: false, enableReturnYouTubeDislike: false,
  thumbnailQuality: 'off', enableAutoLogin: false,
  subtitlesAtStart: 'youtube', forceOriginalAudio: false, extendLongPressMenu: false,
  enableDeArrow: false, hiddenSidebarEntries: []
};
const LEARNT = { 'ytaf-sidebar-entries': JSON.stringify([{ id: 'FEtopics_music', title: 'Music' }]) };

// `tectonic`: YouTube's player config as the page had it before the bundle ran.
function boot(cfg, storage = {}, tectonic) {
  const { win, errors } = bootPage({
    // The webOS 23 user agent on both builds.
    userAgent: UA.webos23,
    config: cfg,
    storage,
    consoleErrors: false,
    // The legacy environment has no Element#remove here.
    restoreRemove: false,
    raf: 'none',
    // Before the environment of the build is applied: on the legacy build
    // this fetch is taken away with jsdom's, and the bundle's polyfill runs.
    setup: (w) => { w.fetch = () => Promise.reject(new Error('offline')); },
    beforeEval: (w) => { if (tectonic) w.tectonicConfig = tectonic; }
  });
  return { win, errors };
}

const { t, run } = createReporter();
const pad = 'z'.repeat(600);

// A tile with preview data, the flag at the depth `wrap` gives it.
const tile = (id, flag, wrap) => {
  let preview = { videoId: id, blockAdoption: flag };
  for (let i = 0; i < wrap; i++) preview = { inner: [preview] };
  return { tileRenderer: { contentId: id, onFocusCommand: { previewCommand: preview } } };
};

// A Home response: two shelves of tiles, and the flag once more outside them.
function browse(flag) {
  return {
    responseContext: { _pad: pad },
    contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: {
      sectionListRenderer: { contents: [
        { shelfRenderer: { content: { horizontalListRenderer: { items: [tile('aaaaaaaaaa1', flag, 0), tile('aaaaaaaaaa2', flag, 3)] } } } },
        { shelfRenderer: { content: { horizontalListRenderer: { items: [tile('aaaaaaaaaa3', flag, 12)] } } } }
      ] } } } } } },
    frameworkUpdates: { previewConfig: { blockAdoption: flag } }
  };
}

// Every blockAdoption value in a parsed response, in the order met.
function flags(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if ('blockAdoption' in node) out.push(node.blockAdoption);
  for (const k of Object.keys(node)) flags(node[k], out);
  return out;
}

// Opens the panel on UI Tweaks and returns the switch's checkbox.
function panelSwitch(win, label = LABEL) {
  trustedKey(win, GREEN);
  for (const tab of win.document.querySelectorAll('.ytaf-tab-btn')) tab.click();
  return [...win.document.querySelectorAll('label')]
    .filter((l) => l.textContent.indexOf(label) !== -1)
    .map((l) => l.querySelector('input[type=checkbox]'))[0];
}

run(async () => {
  {
    const { win, errors } = boot({ continuePreviews: true });
    const out = win.JSON.parse(JSON.stringify(browse(true)));
    const found = flags(out);
    t('on: every blockAdoption of a response is cleared, at any depth', found.length === 4 && found.every((f) => f === false), JSON.stringify(found));
    t('the rest of the response is as it came', out.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content
      .sectionListRenderer.contents[0].shelfRenderer.content.horizontalListRenderer.items[1].tileRenderer.contentId === 'aaaaaaaaaa2');

    const spaced = win.JSON.parse(JSON.stringify(browse(true), null, 1));
    t('a response written with spaces is cleared too', flags(spaced).every((f) => f === false), JSON.stringify(flags(spaced)));

    const colon = win.JSON.parse(JSON.stringify(browse(true)).split('"blockAdoption":').join('"blockAdoption" : '));
    t('a space before the colon is cleared too', flags(colon).length === 4 && flags(colon).every((f) => f === false), JSON.stringify(flags(colon)));

    // The true flag is what gets the response walked at all: without it the
    // other values would pass untouched whatever the walk did.
    const others = win.JSON.parse(JSON.stringify({
      responseContext: { _pad: pad },
      a: { blockAdoption: false }, b: { blockAdoption: 'true' }, c: { blockAdoption: null }, d: { blockAdoption: 1 },
      e: { blockAdoption: true }
    }));
    t('only a true flag is touched', JSON.stringify(flags(others)) === '[false,"true",null,1,false]', JSON.stringify(flags(others)));

    const cont = win.JSON.parse(JSON.stringify({
      continuationContents: { horizontalListContinuation: { items: [tile('aaaaaaaaaa4', true, 2)] } }, _pad: pad
    }));
    t('a continuation is cleared too', flags(cont)[0] === false, JSON.stringify(flags(cont)));
    t('no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    const { win } = boot({});
    const found = flags(win.JSON.parse(JSON.stringify(browse(true))));
    t('off (the default): the flag stays', found.length === 4 && found.every((f) => f === true), JSON.stringify(found));
  }
  {
    const { win, errors } = boot(Object.assign({}, ALL_OFF, { continuePreviews: true }), LEARNT);
    const found = flags(win.JSON.parse(JSON.stringify(browse(true))));
    t('on with every other use of the hook off: still cleared', found.every((f) => f === false), JSON.stringify(found));
    t('no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    const { win, errors } = boot(ALL_OFF, LEARNT);
    const before = flags(win.JSON.parse(JSON.stringify(browse(true))));
    t('everything off: the flag stays', before.every((f) => f === true), JSON.stringify(before));
    const box = panelSwitch(win);
    t('the switch is in the panel, off', !!box && box.checked === false);
    if (box) {
      box.click();
      const on = flags(win.JSON.parse(JSON.stringify(browse(true))));
      t('switched on in the panel: cleared from the next response', on.every((f) => f === false), JSON.stringify(on));
      // The write to storage is debounced.
      await wait(400);
      t('and stored', JSON.parse(win.localStorage.getItem('ytaf-configuration')).continuePreviews === true);
      box.click();
      const off = flags(win.JSON.parse(JSON.stringify(browse(true))));
      t('switched off again: the flag stays', off.every((f) => f === true), JSON.stringify(off));
    }
    t('no page errors', errors.length === 0, errors.join(' | '));
  }

  // ---- The player resize animation (player-animation.js) ----
  {
    const { win, errors } = boot({ continuePreviews: true }, {},
      { featureSwitches: { supportsPlayerResizeAnimation: false, otherSwitch: 7 } });
    const sw = () => win.tectonicConfig.featureSwitches;
    t('animation, on: the page\'s config gets the switch', sw().supportsPlayerResizeAnimation === true, JSON.stringify(sw()));
    t('animation, on: the other switches are kept', sw().otherSwitch === 7, JSON.stringify(sw()));
    win.tectonicConfig = { featureSwitches: { supportsPlayerResizeAnimation: false } };
    t('animation, on: a config YouTube puts in its place gets it too', sw().supportsPlayerResizeAnimation === true, JSON.stringify(sw()));
    win.tectonicConfig = {};
    t('animation, on: a config without featureSwitches gets them', !!win.tectonicConfig.featureSwitches &&
      win.tectonicConfig.featureSwitches.supportsPlayerResizeAnimation === true, JSON.stringify(win.tectonicConfig));
    t('no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    const { win } = boot({}, {}, { featureSwitches: { supportsPlayerResizeAnimation: false } });
    t('animation, off: the page\'s value stays', win.tectonicConfig.featureSwitches.supportsPlayerResizeAnimation === false);
    win.tectonicConfig = { featureSwitches: {} };
    t('animation, off: a new config is left without the switch',
      !('supportsPlayerResizeAnimation' in win.tectonicConfig.featureSwitches), JSON.stringify(win.tectonicConfig));
  }
  {
    const { win, errors } = boot(ALL_OFF, LEARNT, { featureSwitches: {} });
    const box = panelSwitch(win);
    t('animation: precondition, the switch is in the panel, off', !!box && box.checked === false &&
      !('supportsPlayerResizeAnimation' in win.tectonicConfig.featureSwitches));
    if (box) {
      box.click();
      t('animation: switched on in the panel, on at once', win.tectonicConfig.featureSwitches.supportsPlayerResizeAnimation === true);
      box.click();
      t('animation: switched off, YouTube\'s config is as it was (no switch)',
        !('supportsPlayerResizeAnimation' in win.tectonicConfig.featureSwitches), JSON.stringify(win.tectonicConfig));
    }
    t('no page errors', errors.length === 0, errors.join(' | '));
  }
  // ---- Shrink the Video Beside Menus: YouTube's own squeezeback switch ----
  {
    const { win, errors } = boot({ shrinkVideoBesideMenus: true }, {}, { featureSwitches: { supportsPlayerResizeAnimation: false } });
    const sw = () => win.tectonicConfig.featureSwitches;
    t('shrink, on: YouTube\'s switch is set, the preview one is left', sw().isSqueezebackCapable === true &&
      sw().supportsPlayerResizeAnimation === false, JSON.stringify(sw()));
    win.tectonicConfig = { featureSwitches: { isSqueezebackCapable: false } };
    t('shrink, on: a config YouTube puts in its place gets it too', sw().isSqueezebackCapable === true, JSON.stringify(sw()));
    t('no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    const { win } = boot(Object.assign({}, ALL_OFF, { shrinkVideoBesideMenus: true, continuePreviews: true }), LEARNT, { featureSwitches: {} });
    const sw = () => win.tectonicConfig.featureSwitches;
    const both = sw().isSqueezebackCapable === true && sw().supportsPlayerResizeAnimation === true;
    const box = panelSwitch(win, 'Shrink the Video Beside Menus');
    t('shrink: its switch is in the panel, on', !!box && box.checked === true);
    if (box) box.click();
    t('shrink, off again: gone, and the preview switch stays', both && !('isSqueezebackCapable' in sw()) &&
      sw().supportsPlayerResizeAnimation === true, JSON.stringify(sw()));
  }
  {
    const { win } = boot({}, {}, { featureSwitches: {} });
    t('shrink, off (the default): YouTube\'s config is left alone', !('isSqueezebackCapable' in win.tectonicConfig.featureSwitches));
  }
  {
    // YouTube giving the same config back must not lose what it had.
    const { win, errors } = boot(ALL_OFF, LEARNT, { featureSwitches: { supportsPlayerResizeAnimation: false } });
    const box = panelSwitch(win);
    t('animation, same config: precondition, off with YouTube\'s false', !!box && box.checked === false &&
      win.tectonicConfig.featureSwitches.supportsPlayerResizeAnimation === false);
    if (box) {
      box.click();
      const same = win.tectonicConfig;
      win.tectonicConfig = same;
      t('animation, same config given back: still on', win.tectonicConfig.featureSwitches.supportsPlayerResizeAnimation === true);
      box.click();
      t('animation, same config given back, switched off: YouTube\'s false is back',
        win.tectonicConfig.featureSwitches.supportsPlayerResizeAnimation === false, JSON.stringify(win.tectonicConfig));
    }
    t('no page errors', errors.length === 0, errors.join(' | '));
  }
});
