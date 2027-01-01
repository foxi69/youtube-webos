/**
 * More entries in the menu a long press on a video tile opens: "Add to queue",
 * "Not interested", "Don't recommend channel" and "Block channel". Where YouTube
 * opens its feedback panel instead of a menu, a menu with the usual entries
 * (Play, Watch later, Save to playlist, the panel's own "Go to channel") and
 * these is put in its place.
 *
 * From MickLesk's fork, which adapted it from TizenTube
 * (https://github.com/reisxd/TizenTube, mods/features/adblock.js and
 * mods/utils/innerTubeCalls.js).
 */
import { isVideoLockup } from './ai-video-id.js';
import { configRead, configWrite } from './config.js';
import { showNotification } from './notifications.js';
import { ResolveCommandRegistry } from './app_api/index';
import { addToQueue, clearQueue, queuedVideos } from './video-queue.js';
import { isOnPageOf, itemHandle } from './feed-filters.js';
import { dropKeptPages } from './page-store.js';
import { noteCaptionsPicked } from './speed/player-state.js';

// Marks our own menu entries, so a tile seen twice does not get them twice,
// and our commands, so the resolveCommand hook knows them from YouTube's.
const MARKER = 'foxtendedMenuEntry';
const ACTION_KEY = 'foxtendedAction';

function textOf(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value.simpleText === 'string') return value.simpleText;
  if (typeof value.content === 'string') return value.content;
  if (Array.isArray(value.runs)) {
    let text = '';
    for (let i = 0; i < value.runs.length; i++) text += (value.runs[i] && value.runs[i].text) || '';
    return text;
  }
  return '';
}

function serviceItem(text, serviceEndpoint) {
  return { menuServiceItemRenderer: { text: { runs: [{ text }] }, serviceEndpoint, trackingParams: null, [MARKER]: true } };
}

function navigationItem(text, navigationEndpoint) {
  return { menuNavigationItemRenderer: { text: { runs: [{ text }] }, navigationEndpoint, trackingParams: null } };
}

/**
 * A service endpoint that runs one of our actions. Menus only take endpoints
 * YouTube knows, so it rides in a playlistEditEndpoint that the hook below
 * takes back out before YouTube sees it.
 */
function actionEndpoint(action, params) {
  return { clickTrackingParams: null, playlistEditEndpoint: { [ACTION_KEY]: { action, params } } };
}

/** What the menu needs from a tile or a lockup, or null for anything else. */
function tileInfo(item) {
  const tile = item.tileRenderer;
  if (tile) {
    // A row of a playlist page is a VERTICAL_LIST.
    if (tile.style !== 'TILE_STYLE_YTLR_DEFAULT' && tile.style !== 'TILE_STYLE_YTLR_VERTICAL_LIST') return null;
    const watchEndpoint = tile.onSelectCommand?.watchEndpoint;
    if (!watchEndpoint || typeof tile.contentId !== 'string') return null;
    const meta = tile.metadata?.tileMetadataRenderer;
    return {
      videoId: tile.contentId,
      title: textOf(meta?.title),
      channel: textOf(meta?.lines?.[0]?.lineRenderer?.items?.[0]?.lineItemRenderer?.text).trim(),
      thumbnails: tile.header?.tileHeaderRenderer?.thumbnail?.thumbnails,
      watchEndpoint,
      holder: tile,
      holderKey: 'onLongPressCommand'
    };
  }

  const lockup = item.lockupViewModel;
  if (lockup) {
    if (!isVideoLockup(lockup) || typeof lockup.contentId !== 'string') return null;
    const context = lockup.rendererContext?.commandContext;
    const watchEndpoint = context?.onTap?.innertubeCommand?.watchEndpoint;
    if (!context || !watchEndpoint) return null;
    const meta = lockup.metadata?.lockupMetadataViewModel;
    return {
      videoId: lockup.contentId,
      title: textOf(meta?.title),
      channel: textOf(meta?.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]?.text).trim(),
      thumbnails: lockup.contentImage?.thumbnailViewModel?.image?.sources,
      watchEndpoint,
      holder: context,
      holderKey: 'onLongPress'
    };
  }
  return null;
}

/** The long-press command, out of its innertubeCommand wrapper if it has one. */
function longPressCommand(info) {
  const raw = info.holder[info.holderKey];
  if (!raw || typeof raw !== 'object') return null;
  return raw.innertubeCommand && typeof raw.innertubeCommand === 'object' ? raw.innertubeCommand : raw;
}

/** The feedback panel a long press opens instead of a menu, if it does. */
function feedbackPanel(command) {
  const endpoint = command && command.showEngagementPanelEndpoint;
  const panelId = endpoint?.identifier?.tag;
  const params = endpoint?.globalConfiguration?.params;
  return typeof panelId === 'string' && typeof params === 'string' ? { panelId, params } : null;
}

// YouTube's own entry of the panel, which our menu takes the place of.
function channelItem(panel) {
  return serviceItem('Go to channel', actionEndpoint('openChannel', { panelId: panel.panelId, params: panel.params }));
}

function feedbackItems({ panelId, params }, { videoId }) {
  return [
    serviceItem('Not interested', actionEndpoint('feedback', { panelId, params, index: 0, videoId })),
    serviceItem("Don't recommend channel", actionEndpoint('feedback', { panelId, params, index: 1, videoId }))
  ];
}

// The ID Play opens: a tile's contentId need not be it.
const playedId = (info) => info.watchEndpoint.videoId || info.videoId;

function queueItem(info) {
  return serviceItem('Add to queue', actionEndpoint('addToQueue', { videoId: playedId(info), title: info.title }));
}

// `stays`: in a playlist, which keeps a blocked channel's videos.
function blockChannelItem(info, item, stays) {
  if (!info.channel) return null;
  return serviceItem('Block channel: ' + info.channel, actionEndpoint('blockChannel', { name: info.channel, handle: itemHandle(item), videoId: info.videoId, stays }));
}

function buildMenu(info, extraItems) {
  const inWatchLater = info.watchEndpoint.playlistId === 'WL';
  const watchLaterAction = inWatchLater
    ? { removedVideoId: info.videoId, action: 'ACTION_REMOVE_VIDEO_BY_VIDEO_ID' }
    : { addedVideoId: info.videoId, action: 'ACTION_ADD_VIDEO' };
  const items = [
    navigationItem('Play', { clickTrackingParams: null, watchEndpoint: info.watchEndpoint }),
    {
      menuServiceItemRenderer: {
        text: { runs: [{ text: inWatchLater ? 'Remove from Watch later' : 'Save to Watch later' }] },
        serviceEndpoint: {
          clickTrackingParams: null,
          commandMetadata: { webCommandMetadata: { sendPost: true, apiUrl: '/youtubei/v1/browse/edit_playlist' } },
          playlistEditEndpoint: { playlistId: 'WL', actions: [watchLaterAction] }
        },
        trackingParams: null
      }
    },
    navigationItem('Save to playlist', { clickTrackingParams: null, addToPlaylistEndpoint: { videoId: info.videoId } })
  ];
  for (let i = 0; i < extraItems.length; i++) items.push(extraItems[i]);
  return {
    clickTrackingParams: null,
    showMenuCommand: {
      contentId: info.videoId,
      thumbnail: { thumbnails: info.thumbnails },
      title: { simpleText: info.title },
      subtitle: { simpleText: info.channel },
      menu: { menuRenderer: { items, trackingParams: null, accessibility: { accessibilityData: { label: 'Video options' } } } }
    }
  };
}

/** Adds our entries to the long-press menu of a video tile, in place. `inPlaylist`: the video is one of a playlist shown whole. */
export function extendLongPressMenu(item, inPlaylist) {
  const info = tileInfo(item);
  if (!info) return;

  const command = longPressCommand(info);
  const items = command?.showMenuCommand?.menu?.menuRenderer?.items;
  if (Array.isArray(items)) {
    for (let i = 0; i < items.length; i++) {
      if (items[i] && items[i].menuServiceItemRenderer && items[i].menuServiceItemRenderer[MARKER]) return;
    }
    items.push(queueItem(info));
    const block = blockChannelItem(info, item, inPlaylist);
    if (block) items.push(block);
    return;
  }

  const panel = feedbackPanel(command);
  if (!panel || !info.title) return;
  const extra = [channelItem(panel), queueItem(info)].concat(feedbackItems(panel, info));
  const block = blockChannelItem(info, item, inPlaylist);
  if (block) extra.push(block);
  const menu = buildMenu(info, extra);
  info.holder[info.holderKey] = info.holderKey === 'onLongPress' ? { innertubeCommand: menu } : menu;
}

/* --- The long-press menu from a key ----------------------------------- */

const PLAYLIST_ROW = 'YTLR-PLAYLIST-PANEL-VIDEO-WRAPPER-RENDERER';

/** A tile's or a lockup's long-press command, or null for anything else. */
function longPressOf(node) {
  const name = node.nodeName;
  const instance = node.__instance;
  let data = instance && instance.props && instance.props.data;
  if (!data || typeof data !== 'object') return null;
  let kind = name;
  if (name === PLAYLIST_ROW) {
    const primary = data.primaryRenderer;
    if (!primary) return null;
    data = primary.tileRenderer || primary.lockupViewModel;
    kind = primary.tileRenderer ? 'YTLR-TILE-RENDERER' : 'YT-LOCKUP-VIEW-MODEL';
    if (!data) return null;
  }
  let raw = null;
  if (kind === 'YTLR-TILE-RENDERER') raw = data.onLongPressCommand;
  else if (kind === 'YT-LOCKUP-VIEW-MODEL') raw = data.rendererContext?.commandContext?.onLongPress;
  if (!raw || typeof raw !== 'object') return null;
  return raw.innertubeCommand && typeof raw.innertubeCommand === 'object' ? raw.innertubeCommand : raw;
}

function cardOf(node) {
  for (let n = node; n && n.nodeType === 1; n = n.parentNode) {
    const name = n.nodeName;
    if (name === 'YTLR-TILE-RENDERER' || name === 'YT-LOCKUP-VIEW-MODEL' || name === PLAYLIST_ROW) return n;
  }
  return null;
}

/** The focused video card: the one holding the focus, or the one YouTube marks. */
function focusedCard() {
  const fromFocus = cardOf(document.activeElement);
  if (fromFocus) return fromFocus;
  const marked = document.querySelectorAll('ytlr-tile-renderer.zylon-focus, yt-lockup-view-model.zylon-focus, ytlr-playlist-panel-video-wrapper-renderer.zylon-focus');
  return marked.length ? marked[marked.length - 1] : null;
}

/** Adds the focused video to the queue, as its long-press menu's entry does. */
export function addFocusedToQueue() {
  const card = focusedCard();
  if (!card) {
    showNotification('No video tile focused');
    return;
  }
  const data = card.__instance && card.__instance.props && card.__instance.props.data;
  const item = card.nodeName === PLAYLIST_ROW ? data && data.primaryRenderer
    : card.nodeName === 'YTLR-TILE-RENDERER' ? { tileRenderer: data } : { lockupViewModel: data };
  const info = item && tileInfo(item);
  if (!info) {
    showNotification('Only a video can be queued');
    return;
  }
  addToQueue(playedId(info), info.title);
}

/**
 * Opens the focused tile's long-press menu, as a held OK would: for remotes
 * that can only send whole key presses (LG's network remote API).
 */
export function openFocusedLongPressMenu() {
  const card = focusedCard();
  if (!card) {
    showNotification('No video tile focused');
    return;
  }
  const command = longPressOf(card);
  if (!command) {
    showNotification('This tile has no long-press menu');
    return;
  }
  ResolveCommandRegistry.getInstance()
    .then((registry) => registry.dispatchCommand(command))
    .catch((err) => {
      console.warn('[LongPress] Could not open the menu:', err);
      showNotification('Could not open the menu');
    });
}

/* --- The TV client's API, for the entries of YouTube's panel ---------- */

function findServiceMap() {
  const yttv = window._yttv;
  if (!yttv) return null;
  for (const key in yttv) {
    const candidate = yttv[key];
    if (candidate && candidate.mappings && typeof candidate.get === 'function') return candidate;
  }
  return null;
}

/** A call to YouTube's API through the TV client, which signs it in itself. */
function innertubeFetch(path, payload) {
  const map = findServiceMap();
  let client = null;
  try { client = map ? map.get('KabukiInnerTubeClient') : null; } catch { client = null; }
  if (!client || typeof client.fetch !== 'function') return Promise.reject(new Error('API client not found'));
  return new Promise((resolve, reject) => {
    client.fetch({ path, payload }).subscribe((res) => resolve(res || {}), reject);
  });
}

/** The first thing `pick` takes from this node or one below it, or null. */
function findIn(node, pick, depth = 0) {
  if (depth > 32 || !node || typeof node !== 'object') return null;
  const own = pick(node);
  if (own) return own;
  for (const key in node) {
    const found = findIn(node[key], pick, depth + 1);
    if (found) return found;
  }
  return null;
}

/** What `pick` finds in each entry of the panel, in their order. */
function readPanel(panel, pick) {
  return innertubeFetch('/youtubei/v1/get_panel', { panelId: panel.panelId, params: panel.params }).then((res) => {
    const listItems = res?.content?.engagementPanelSectionListRenderer?.content?.listViewModel?.listItems;
    if (!Array.isArray(listItems)) return [];
    return listItems.map((item) => findIn(item && item.listItemViewModel, pick)).filter(Boolean);
  });
}

/** Opens the channel the panel names, unless the viewer has left the page by the time YouTube answers. */
function openChannel(panel) {
  const page = location.hash;
  return readPanel(panel, (node) => (/^UC/.test(node.browseEndpoint?.browseId) ? node.browseEndpoint : null)).then(([browseEndpoint]) => {
    if (!browseEndpoint) throw new Error('no channel in the panel');
    return ResolveCommandRegistry.getInstance().then((registry) => { if (location.hash === page) registry.dispatchCommand({ browseEndpoint }); });
  }).catch((err) => {
    console.warn('[LongPress] The channel did not open:', err);
    if (location.hash === page) showNotification('Could not open the channel');
  });
}

// The panel holds the feedback entries in order: "Not interested" first, then
// "Don't recommend channel". Their tokens are read from it and sent.
function sendFeedback(panel, index) {
  return readPanel(panel, (node) => (typeof node.feedbackToken === 'string' ? node.feedbackToken : null)).then((tokens) => {
    const token = tokens[index];
    if (!token) throw new Error('no feedback token');
    return innertubeFetch('/youtubei/v1/feedback', { feedbackTokens: [token] });
  }).then(() => {
    showNotification(index === 0 ? 'Not interested: YouTube will show fewer videos like this'
      : 'YouTube will not recommend this channel');
  });
}

/**
 * Takes a video's tile off the page, by the tile's contentId and with YouTube's
 * own command for it: the row or grid that holds it moves the focus on, and
 * goes itself with its last tile.
 */
function takeOut(childId) {
  ResolveCommandRegistry.getInstance()
    .then((registry) => { registry.dispatchCommand({ removeItemAction: { childId } }); })
    .catch((err) => { console.warn('[LongPress] The video stays on the page:', err); });
}

/** Adds a channel to Blocked Channels (Filters tab). */
export function blockChannel(name) {
  const channel = String(name || '').trim();
  if (!channel) return;
  const list = configRead('blockedChannels');
  const lower = channel.toLowerCase();
  for (let i = 0; i < list.length; i++) {
    if (String(list[i]).toLowerCase() === lower) {
      showNotification('Already blocked: ' + channel);
      return;
    }
  }
  configWrite('blockedChannels', list.concat([channel]));
  dropKeptPages(false);
  showNotification('Channel blocked: ' + channel);
}

function runAction(custom) {
  const params = custom.params || {};
  if (custom.action === 'blockChannel') {
    blockChannel(params.name);
    // Its own page, or a playlist, goes on showing its videos.
    if (!params.stays && !isOnPageOf(String(params.name), params.handle)) takeOut(params.videoId);
  } else if (custom.action === 'addToQueue') {
    addToQueue(String(params.videoId), String(params.title));
  } else if (custom.action === 'clearQueue') {
    clearQueue();
  } else if (custom.action === 'openChannel') {
    openChannel({ panelId: String(params.panelId), params: String(params.params) });
  } else if (custom.action === 'feedback') {
    const panel = { panelId: String(params.panelId), params: String(params.params) };
    const page = location.hash;
    sendFeedback(panel, Number(params.index) || 0).then(() => {
      // On a page opened since, the same video stays.
      if (location.hash === page) takeOut(params.videoId);
    }).catch((err) => {
      console.warn('[LongPress] Feedback failed:', err);
      showNotification('Feedback not available');
    });
  }
}

function customAction(command) {
  const endpoint = command && command.playlistEditEndpoint;
  return endpoint && typeof endpoint === 'object' ? endpoint[ACTION_KEY] : null;
}

function safeRunAction(custom) {
  try { runAction(custom); }
  catch (err) { console.warn('[LongPress] Action failed:', custom.action, err); }
}

/**
 * The Queue row under the player: a Clear queue tile, then the queued videos,
 * next first, as YouTube's own tiles, each video with a long-press menu of its
 * own (these tiles are added after the menus are extended). Put first in the
 * rows of a watch-next response while the queue has videos (adblock.js). OK on
 * a video plays it now, and it leaves the queue (video-queue.js). From TizenTube.
 */
// exceptId: the video the watch page opens (still queued while its response
// is read, before it plays): not offered again on its own row.
export function queueShelf(exceptId) {
  const videos = queuedVideos().filter((video) => video.videoId !== exceptId);
  if (!videos.length) return null;
  const items = [{
    tileRenderer: {
      contentType: 'TILE_CONTENT_TYPE_VIDEO',
      metadata: { tileMetadataRenderer: { title: { simpleText: 'Clear queue' } } },
      onSelectCommand: actionEndpoint('clearQueue', {}),
      style: 'TILE_STYLE_YTLR_DEFAULT'
    }
  }];
  for (const video of videos) {
    const item = {
      tileRenderer: {
        contentType: 'TILE_CONTENT_TYPE_VIDEO',
        contentId: video.videoId,
        header: {
          tileHeaderRenderer: {
            thumbnail: {
              thumbnails: [
                { url: `https://i.ytimg.com/vi/${encodeURIComponent(video.videoId)}/hqdefault.jpg`, width: 480, height: 360 }
              ]
            }
          }
        },
        metadata: { tileMetadataRenderer: { title: { simpleText: video.title } } },
        onSelectCommand: { watchEndpoint: { videoId: video.videoId } },
        style: 'TILE_STYLE_YTLR_DEFAULT'
      }
    };
    item.tileRenderer.onLongPressCommand = buildMenu(tileInfo(item), []);
    items.push(item);
  }
  const header = { title: { simpleText: `Queue (${videos.length})` } };
  return {
    shelfRenderer: {
      // webOS 25's client draws a watch-page row only with its header in
      // headerRenderer (as YouTube's own rows have it); without it the row is
      // in the response but never shown. The bare key stays for older clients.
      headerRenderer: { shelfHeaderRenderer: header },
      shelfHeaderRenderer: header,
      tvhtml5ShelfRendererType: 'TVHTML5_SHELF_RENDERER_TYPE_GRID',
      // The focus starts on the next video, not on Clear queue.
      content: { horizontalListRenderer: { items, selectedIndex: 1, visibleItemCount: 3 } }
    }
  };
}

ResolveCommandRegistry.setHooks({
  playlistEditEndpoint: (resolveCommand, payload, extra) => {
    const custom = customAction(payload);
    if (!custom) return resolveCommand(payload, extra);
    safeRunAction(custom);
    return true;
  },
  // Newer clients (webOS 25) wrap a menu entry's endpoint, after a
  // CLOSE_POPUP signal, in a commandExecutorCommand, and run its commands
  // without coming back through the hook above: YouTube then gets our
  // endpoint and shows "Something went wrong".
  commandExecutorCommand: (resolveCommand, payload, extra) => {
    const commands = payload.commandExecutorCommand?.commands;
    if (!Array.isArray(commands)) return resolveCommand(payload, extra);
    // A line of YouTube's list of subtitles comes in one too (its CC button's command alone: ui.js).
    if (commands.some((command) => command?.selectSubtitlesTrackCommand)) noteCaptionsPicked();
    if (!commands.some(customAction)) return resolveCommand(payload, extra);
    for (let i = 0; i < commands.length; i++) {
      const custom = customAction(commands[i]);
      if (custom) safeRunAction(custom);
      else resolveCommand(commands[i], extra);
    }
    return true;
  }
}).catch((err) => {
  console.warn('[LongPress] resolveCommand hook not installed:', err);
});
