/**
 * Sets `isInlinePlaybackNoAd` on YouTube's player requests while Ad Blocking is
 * on, and adds the search filters to its search requests (withSearchFilter).
 *
 * YouTube calls JSON.stringify all the time, so all but a request's body goes
 * straight through. The flag is set on a copy, never on YouTube's own objects
 * (withNoAdFlag). When playbackContext is not at the root of the body, it is
 * searched for (findCtxPath).
 */
import { configRead, configAddChangeListener } from '../config';
import { showsHidden } from '../feed-filters';

const originalStringify = JSON.stringify;
// Read once and kept current: this runs on every JSON.stringify YouTube makes.
let adBlockOn = !!configRead('enableAdBlock');
configAddChangeListener('enableAdBlock', (evt: { detail: { newValue: unknown } }) => {
  adBlockOn = !!evt.detail.newValue;
});
const MAX_DEPTH = 6;
// Where the search for playbackContext gives up: a request's body is a few
// hundred nodes.
const MAX_NODES = 2000;
const DEBUG = false;

/**
 * The keys from `root` to the object that holds `playbackContext`, or null.
 * withNoAdFlag() copies the objects on this path.
 */
function findCtxPath(root: any): string[] | null {
  // Flat queue: [node, depth, parentIndex, key, ...]. The path is read back by
  // parentIndex.
  const queue: any[] = [root, 0, -1, ''];
  let i = 0;
  let visited = 0;
  while (i < queue.length) {
    if (++visited > MAX_NODES) return null;
    const self = i;
    const node = queue[i++];
    const depth = queue[i++];
    i += 2;
    if (!node || typeof node !== 'object' || depth > MAX_DEPTH) continue;
    const pc = node.playbackContext;
    if (pc && typeof pc === 'object' && pc.contentPlaybackContext) {
      const path: string[] = [];
      for (let at = self; at > 0; at = queue[at + 2]) path.push(queue[at + 3]);
      return path.reverse();
    }
    const nextDepth = depth + 1;
    for (const k in node) {
      const v = node[k];
      if (v && typeof v === 'object') queue.push(v, nextDepth, self, k);
    }
  }
  return null;
}

function copyOf(obj: any): any {
  return Array.isArray(obj) ? obj.slice() : Object.assign({}, obj);
}

/**
 * A copy of `value` with isInlinePlaybackNoAd set on the contentPlaybackContext
 * at the end of `path`; only the objects on the way are copied. YouTube locks
 * that property (and can freeze the request), so writing it in place fails
 * silently, and the server then stalls the playback a few seconds in.
 */
function withNoAdFlag(value: any, path: string[]): any {
  const root = copyOf(value);
  let node = root;
  for (const key of path) {
    node[key] = copyOf(node[key]);
    node = node[key];
  }
  const pc = copyOf(node.playbackContext);
  pc.contentPlaybackContext = Object.assign({}, pc.contentPlaybackContext, {
    isInlinePlaybackNoAd: true
  });
  node.playbackContext = pc;
  return root;
}

/** `value`, or a copy of it with the flag set when it is a player request. */
function withFlagIfPlayerRequest(value: any): any {
  let path: string[] | null = null;
  // (1) The shape YouTube actually sends - no traversal at all.
  const rootPc = value.playbackContext;
  if (rootPc && typeof rootPc === 'object' && rootPc.contentPlaybackContext) {
    path = [];
  } else if (value.context && typeof value.context === 'object') {
    // (2) Looks like an InnerTube request, but not the expected shape.
    path = findCtxPath(value);
  }
  if (!path) return value;

  let ctx = value;
  for (const key of path) ctx = ctx[key];
  if (ctx.playbackContext.contentPlaybackContext.isInlinePlaybackNoAd === true) return value;
  if (DEBUG) console.info('[JSON.stringify] Set isInlinePlaybackNoAd');
  return withNoAdFlag(value, path);
}

// The search filters (config.js) as YouTube's own search page sends them, in a
// search request's `params`: a protobuf whose field 2 holds upload date (1),
// type (2), duration (3) and one switch per feature (live 8, subtitles 5, 4K
// 14, HDR 25), each a varint. Upload date alone is EgIIAw== (This Week). With
// that alone YouTube fills the results with older videos, so the type Videos
// goes out with it, and adblock.js drops what is left. From
// NicholasBly/youtube-webos#204; the other filters from SmartTube's search
// options.
const SEARCH_UPLOAD_DATES: Record<string, number> = { hour: 1, today: 2, week: 3, month: 4, year: 5 };
const SEARCH_TYPES: Record<string, number> = { video: 1, channel: 2, playlist: 3, movie: 4 };
const SEARCH_DURATIONS: Record<string, number> = { short: 1, long: 2, medium: 3 };
const SEARCH_FEATURES: Record<string, number> = { subtitles: 5, live: 8, '4k': 14, hdr: 25 };

function varint(n: number, out: number[]): void {
  while (n > 127) {
    out.push((n & 127) | 128);
    n >>>= 7;
  }
  out.push(n);
}

/** The search `params` for the filters chosen, or '' for none. */
export function searchParams(uploadDate: string, type: string, duration: string, feature: string): string {
  // Own keys only: a stored "constructor" is no filter.
  const own = (map: Record<string, number>, key: string): number | undefined =>
    Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
  const filters: number[] = [];
  const add = (field: number, value: number | undefined) => {
    if (!value) return;
    varint(field << 3, filters);
    varint(value, filters);
  };
  const date = own(SEARCH_UPLOAD_DATES, uploadDate);
  add(1, date);
  add(2, own(SEARCH_TYPES, type) || (date && SEARCH_TYPES.video));
  add(3, own(SEARCH_DURATIONS, duration));
  const featureField = own(SEARCH_FEATURES, feature);
  if (featureField) add(featureField, 1);
  if (!filters.length) return '';
  const bytes = [0x12];
  varint(filters.length, bytes);
  let text = '';
  for (const b of bytes.concat(filters)) text += String.fromCharCode(b);
  return btoa(text);
}

// Whether the last search went out with our filters, for its answer.
let lastSearchFiltered = false;
export const isSearchFiltered = (): boolean => lastSearchFiltered;

/**
 * `value`, or a copy of it with the search filters when it is a search request
 * without `params` of its own: a filter YouTube already sends (a channel's
 * search, a chip) is left alone.
 */
function withSearchFilter(value: any): any {
  if (typeof value.query !== 'string' || !value.context) return value;
  const params = value.params || showsHidden() ? '' : searchParams(configRead('searchUploadDate'), configRead('searchType'),
    configRead('searchDuration'), configRead('searchFeature'));
  lastSearchFiltered = !!params;
  if (!params) return value;
  if (DEBUG) console.info('[JSON.stringify] Search filters', params);
  // A copy, as for the player flag: YouTube's own object is never written.
  return Object.assign({}, value, { params });
}

// The try/catch sits alone here, as the engine of webOS 3 does not optimise a
// function that contains one and stringify() runs all the time. From
// mirijanristic's fork.
function withFlagSafely(value: any): any {
  try {
    return withSearchFilter(adBlockOn ? withFlagIfPlayerRequest(value) : value);
  } catch (e) {
    // our logic must never break YouTube's serialization
    return value;
  }
}

function stringify(value: any, replacer?: any, space?: any): string {
  // Only InnerTube request bodies have either key.
  if (value !== null && typeof value === 'object' && (value.playbackContext || value.context)) {
    value = withFlagSafely(value);
  }
  // The engine of webOS 3 has a fast way for a call with the value alone: one
  // more argument, even undefined, rules it out.
  return replacer === undefined && space === undefined ? originalStringify(value) : originalStringify(value, replacer, space);
}

JSON.stringify = stringify;
