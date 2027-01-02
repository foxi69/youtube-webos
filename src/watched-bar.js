/**
 * The red bar of the video just watched. YouTube keeps the answers its pages come in and draws a page from them again on Back,
 * with the bars they came with. So the tiles of every answer are remembered by their video, and what YouTube is told of a
 * video's playing (its own watch time pings) is written into them. With the watch history paused, which YouTube does not tell the
 * TV, such a bar stands until the page is loaded again.
 */
import { extractAiVideoId } from './ai-video-id.js';
import { itemWatchedPercent } from './feed-filters.js';
import { isShortsPage } from './utils.js';

const MAX_VIDEOS = 1000;
// Of one video: a row or a page loaded again brings the same tile again.
const MAX_TILES = 8;

/** Video id -> its tiles, the video seen longest ago first: [{ item, own }], the part with the picture and the percent it came with. */
const tiles = new Map();

function keepTile(node) {
  const { tileRenderer: tile, lockupViewModel: lockup } = node;
  const id = extractAiVideoId(node);
  if (!id || !(tile ? tile.header?.tileHeaderRenderer : lockup.contentImage?.thumbnailViewModel)) return;
  const item = tile ? { tileRenderer: { header: tile.header } } : { lockupViewModel: { contentImage: lockup.contentImage } };
  const same = tiles.get(id) || [];
  tiles.delete(id);
  tiles.set(id, same);
  same.push({ item, own: itemWatchedPercent(item) });
  if (same.length > MAX_TILES) same.shift();
  if (tiles.size > MAX_VIDEOS) tiles.delete(tiles.keys().next().value);
}

function walk(node) {
  if (!node || typeof node !== 'object') return;
  if (node.tileRenderer || node.lockupViewModel) keepTile(node);
  else for (const key in node) walk(node[key]);
}

/** Whether an answer was made for a guest, who has no history. */
const isGuests = (data) => data.responseContext?.serviceTrackingParams?.some((service) =>
  service?.params?.some((param) => param?.key === 'logged_in' && param.value === '0'));

/** Remembers the video tiles of an answer. */
export function keepTiles(data) {
  if (isGuests(data)) return;
  walk(data.contents);
  walk(data.continuationContents);
}

/** The list under `key` of a tile's picture, made where there is none. */
const overlaysOf = (picture, key) => (Array.isArray(picture[key]) ? picture[key] : (picture[key] = []));

function setBar({ tileRenderer, lockupViewModel }, percent) {
  if (tileRenderer) {
    const overlays = overlaysOf(tileRenderer.header.tileHeaderRenderer, 'thumbnailOverlays');
    const bar = overlays.find((overlay) => overlay?.thumbnailOverlayResumePlaybackRenderer);
    if (bar) bar.thumbnailOverlayResumePlaybackRenderer.percentDurationWatched = percent;
    else overlays.push({ thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: percent } });
    return;
  }
  const overlays = overlaysOf(lockupViewModel.contentImage.thumbnailViewModel, 'overlays');
  let bottom = overlays.find((overlay) => overlay?.thumbnailBottomOverlayViewModel);
  if (!bottom) {
    bottom = { thumbnailBottomOverlayViewModel: {} };
    overlays.push(bottom);
  }
  bottom.thumbnailBottomOverlayViewModel.progressBar = { thumbnailOverlayProgressBarViewModel: { startPercent: percent } };
}

const paramOf = (url, name) => new RegExp('[?&]' + name + '=([^&]*)').exec(url)?.[1] || '';
/** The last number of a list in an address: a ping reports each stretch played. */
const lastOf = (url, name) => Number(paramOf(url, name).split(/,|%2C/i).pop());

/** Draws how far a video was watched, as a ping that goes out to YouTube says, on its tiles. */
export function noteWatched(url) {
  const same = url.indexOf('/api/stats/watchtime?') !== -1 && tiles.get(paramOf(url, 'docid'));
  // A live stream has no end to measure by; one that is over ("post") does.
  if (!same || isShortsPage() || /[?&]live=(?!post)/.test(url)) return;
  const percent = Math.round(lastOf(url, 'et') / lastOf(url, 'len') * 100);
  // As a video is left, YouTube's last ping ends at 0. Without a length it is Infinity.
  if (!(percent > 0 && percent < Infinity)) return;
  for (const { item, own } of same) setBar(item, Math.max(own, Math.min(100, percent)));
}
