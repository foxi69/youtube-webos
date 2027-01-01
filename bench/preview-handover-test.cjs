/**
 * Open Playing Previews Without Reloading: the blockAdoption flag the server
 * puts on a preview's data is cleared in the response, so OK on a playing
 * preview carries that playback on (adblock.js, allowPreviewHandover).
 *
 * Where the flag sits in a real response is not known here: the fixtures put
 * it in several places, which is what the search by name is for.
 *
 * And YouTube's own switches (player-animation.js): the two for the player,
 * by their settings, and the one for answers without indents, always on.
 *
 * Usage: node bench/preview-handover-test.cjs [dist/webOSUserScripts/userScript.js] [legacy|modern]
 */
const { createReporter, bootPage, wait, UA, setting } = require('./harness.cjs');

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
const LEARNT = { 'foxtended-sidebar-entries': JSON.stringify([{ id: 'FEtopics_music', title: 'Music' }]) };

// `tectonic`: YouTube's player config as the page had it before the bundle ran.
function boot(cfg, storage = {}, tectonic) {
  const { win, errors } = bootPage({
    // The webOS 23 user agent in both runs.
    userAgent: UA.webos23,
    config: cfg,
    storage,
    consoleErrors: false,
    // The legacy environment has no Element#remove here.
    restoreRemove: false,
    raf: 'none',
    // Before the environment is applied: in a legacy run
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
    contents: {
      tvBrowseRenderer: {
        content: {
          tvSurfaceContentRenderer: {
            content: {
              sectionListRenderer: {
                contents: [
                  { shelfRenderer: { content: { horizontalListRenderer: { items: [tile('aaaaaaaaaa1', flag, 0), tile('aaaaaaaaaa2', flag, 3)] } } } },
                  { shelfRenderer: { content: { horizontalListRenderer: { items: [tile('aaaaaaaaaa3', flag, 12)] } } } }
                ]
              }
            }
          }
        }
      }
    },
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

const panelSwitch = (win, key = 'continuePreviews') => setting(win, key);

// How YouTube's TV app writes its config: each path into the objects that are
// there, and its switches as a new object, a copy of the old one with the
// given values over it. Returns what puts the old one back (YouTube's too).
function writePath(win, path, value) {
  const keys = path.split('.');
  let at = win;
  while (keys.length > 1) {
    const key = keys.shift();
    if (at[key]) at = at[key]; else at = at[key] = {};
  }
  at[keys[0]] = value;
}
function writeSwitches(win, values) {
  const before = (win.tectonicConfig && win.tectonicConfig.featureSwitches) || {};
  writePath(win, 'tectonicConfig.featureSwitches', Object.assign({}, before, values));
  return () => writePath(win, 'tectonicConfig.featureSwitches', before);
}
/** Its start: the TV, then the switches as its server wants them. */
function youTubeStarts(win, values) {
  writePath(win, 'tectonicConfig.deviceInfo', { brand: 'LG' });
  writePath(win, 'tectonicConfig.clientData', {});
  writeSwitches(win, values);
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
    t('the switch is in the panel, off', box.checked === false);
    if (box) {
      box.click();
      const on = flags(win.JSON.parse(JSON.stringify(browse(true))));
      t('switched on in the panel: cleared from the next response', on.every((f) => f === false), JSON.stringify(on));
      // The write to storage is debounced.
      await wait(400);
      t('and stored', JSON.parse(win.localStorage.getItem('foxtended-configuration')).continuePreviews === true);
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
    t('animation: precondition, the switch is in the panel, off', box.checked === false &&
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
    const box = panelSwitch(win, 'shrinkVideoBesideMenus');
    t('shrink: its switch is in the panel, on', box.checked === true);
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
    t('animation, same config: precondition, off with YouTube\'s false', box.checked === false &&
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

  // ---- The app before YouTube's own start, and YouTube's later writes ----
  {
    const { win, errors } = boot(Object.assign({}, ALL_OFF, { shrinkVideoBesideMenus: true, continuePreviews: true }), LEARNT);
    t('app first: precondition, YouTube has no config yet', win.tectonicConfig === undefined);
    youTubeStarts(win, { supportsPlayerResizeAnimation: false, isSqueezebackCapable: false, otherSwitch: 7 });
    const sw = () => win.tectonicConfig.featureSwitches;
    t('app first: the switches of YouTube\'s start get both of ours', sw().supportsPlayerResizeAnimation === true &&
      sw().isSqueezebackCapable === true, JSON.stringify([sw().supportsPlayerResizeAnimation, sw().isSqueezebackCapable]));
    t('app first: the rest of the config is YouTube\'s', sw().otherSwitch === 7 && win.tectonicConfig.deviceInfo.brand === 'LG',
      JSON.stringify(win.tectonicConfig));
    // A later write that names neither (YouTube's server settings, a game).
    writeSwitches(win, { otherSwitch: 8 });
    t('a later write of other switches: both stay on', sw().supportsPlayerResizeAnimation === true &&
      sw().isSqueezebackCapable === true && sw().otherSwitch === 8, JSON.stringify([sw().supportsPlayerResizeAnimation, sw().isSqueezebackCapable, sw().otherSwitch]));
    panelSwitch(win).click();
    t('switched off after it: YouTube\'s false is back, not our own value', sw().supportsPlayerResizeAnimation === false &&
      sw().isSqueezebackCapable === true, JSON.stringify([sw().supportsPlayerResizeAnimation, sw().isSqueezebackCapable]));
    writeSwitches(win, { otherSwitch: 9 });
    panelSwitch(win, 'shrinkVideoBesideMenus').click();
    t('the other one off two writes later: YouTube\'s false as well', sw().isSqueezebackCapable === false &&
      sw().supportsPlayerResizeAnimation === false && sw().otherSwitch === 9, JSON.stringify(sw()));
    t('no page errors', errors.length === 0, errors.join(' | '));
  }
  {
    // YouTube turns a switch on by itself, at its start or later: what is
    // given back is that.
    for (const later of [false, true]) {
      const { win } = boot(Object.assign({}, ALL_OFF, { continuePreviews: true }), LEARNT);
      youTubeStarts(win, { supportsPlayerResizeAnimation: !later });
      if (later) writeSwitches(win, { supportsPlayerResizeAnimation: true });
      const sw = () => win.tectonicConfig.featureSwitches;
      const on = sw().supportsPlayerResizeAnimation;
      panelSwitch(win).click();
      t(`YouTube's own true${later ? ', written later,' : ''} stays when the setting goes off`, on === true &&
        sw().supportsPlayerResizeAnimation === true, JSON.stringify([on, sw().supportsPlayerResizeAnimation]));
    }
  }
  {
    // YouTube puts the old switches back when a game ends.
    const { win } = boot(Object.assign({}, ALL_OFF, { continuePreviews: true }), LEARNT);
    youTubeStarts(win, { supportsPlayerResizeAnimation: false });
    const sw = () => win.tectonicConfig.featureSwitches;
    const undo = writeSwitches(win, { gameOn: true });
    const on = sw().gameOn === true && sw().supportsPlayerResizeAnimation;
    undo();
    t('the old switches put back: ours still on', on === true && !('gameOn' in sw()) && sw().supportsPlayerResizeAnimation === true,
      JSON.stringify([on, sw()]));
    const undoLater = writeSwitches(win, { gameOn: true });
    panelSwitch(win).click();
    undoLater();
    t('the old switches put back after the setting went off: off in them too', !('gameOn' in sw()) &&
      sw().supportsPlayerResizeAnimation === false, JSON.stringify([sw().supportsPlayerResizeAnimation, sw()]));
  }
  {
    const { win, errors } = boot({ continuePreviews: true });
    youTubeStarts(win, { supportsPlayerResizeAnimation: false });
    win.tectonicConfig.featureSwitches = null;
    t('no switches at all: YouTube finds an object with ours', win.tectonicConfig.featureSwitches &&
      win.tectonicConfig.featureSwitches.supportsPlayerResizeAnimation === true, JSON.stringify(win.tectonicConfig));
    for (const inner of [{ supportsPlayerResizeAnimation: false }, Object.freeze({ supportsPlayerResizeAnimation: false })]) {
      const config = Object.freeze({ featureSwitches: inner });
      let threw = null;
      try { win.tectonicConfig = config; } catch (e) { threw = e; }
      t(`a config${Object.isFrozen(inner) ? ' and switches' : ''} that take no change: YouTube's write goes through`,
        threw === null && win.tectonicConfig === config, threw && threw.message);
    }
    t('no page errors', errors.length === 0, errors.join(' | '));
  }

  // ---- YouTube's answers without their indents: always asked for ----
  {
    const NAME = 'disablePrettyPrintInnertubeResponses';
    // As YouTube reads a switch, at each of its requests.
    const asked = (win) => {
      const switches = win.tectonicConfig && win.tectonicConfig.featureSwitches;
      return switches && switches[NAME] !== undefined ? switches[NAME] : false;
    };
    const { win, errors } = boot(ALL_OFF, LEARNT);
    const before = asked(win);
    youTubeStarts(win, { [NAME]: false, jsonCondensedResponse: false, supportsPlayerResizeAnimation: false });
    const start = asked(win);
    writeSwitches(win, { otherSwitch: 8 });
    const later = asked(win);
    writeSwitches(win, { [NAME]: false });
    t('compact answers, every setting off, the app before YouTube\'s start: asked for from then on',
      before === false && start === true && later === true && asked(win) === true, JSON.stringify([before, start, later, asked(win)]));
    const { jsonCondensedResponse, supportsPlayerResizeAnimation, otherSwitch } = win.tectonicConfig.featureSwitches;
    t('...and no other switch of YouTube\'s is touched', jsonCondensedResponse === false &&
      supportsPlayerResizeAnimation === false && otherSwitch === 8, JSON.stringify([jsonCondensedResponse, supportsPlayerResizeAnimation, otherSwitch]));
    t('no page errors', errors.length === 0, errors.join(' | '));
    const after = boot(ALL_OFF, LEARNT, { featureSwitches: { [NAME]: false } });
    t('compact answers, the app after YouTube\'s start: asked for', asked(after.win) === true);
    panelSwitch(after.win).click();
    panelSwitch(after.win).click();
    t('compact answers: a setting turned on and off again leaves them on', asked(after.win) === true);
  }
});
