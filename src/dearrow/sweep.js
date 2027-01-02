// DeArrow on screen: brings the rendered tiles in line with what is decided for
// their videos, or puts YouTube's own back. A tile is matched to its video by
// the thumbnail it shows (YouTube's URL carries the id, DeArrow's copies are
// looked up), and only text and images this feature wrote are put back. The
// DeArrow badge YouTube draws from the responses (tiles.js) gets the logo here,
// or is hidden while the badge is off.
import { configRead } from '../config.js';
import { emojiText } from '../adblock.js';
import { textOf } from '../feed-filters.js';
import { openVideoId } from '../utils.js';
import { VIDEO_ID_RE, BADGE_MARK, SELECTORS } from './constants.js';
import logoUrl from './dearrow-logo.png';
import './dearrow.css';
import { videos, knownVideo, showsCrowdsourced } from './state.js';
import { thumbOwner, thumbsEpoch } from './thumbs.js';
import { currentOriginalThumb } from './tiles.js';

// The URL inside a CSS background-image value.
const BACKGROUND_URL_RE = /url\("?([^")]+)"?\)/;
const VIDEO_CONTENT_RE = /^[\w-]{11}$/;
const BADGE_CLASS = 'foxtended-dearrow-badge';
// The last line of a tile drawn before its answer came (dearrow.css).
const LINE_ATTR = 'data-foxtended-dearrow-badge';
let lineLogoStyle = null;

/**
 * The badge of a tile YouTube drew before DeArrow answered: until YouTube draws
 * the tile again from its response (tiles.js), the tile's last line carries the
 * logo as a ::before. By an attribute, so nothing is added to markup YouTube
 * patches, and never next to a badge YouTube did draw.
 */
function sweepLineLogo(tile, want) {
  const meta = tile.querySelector(SELECTORS.TILE_METADATA);
  if (!meta) return;
  const lines = meta.querySelectorAll(SELECTORS.TILE_LINE);
  const last = want && !meta.querySelector('.' + BADGE_CLASS) ? lines[lines.length - 1] : null;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === last) lines[i].setAttribute(LINE_ATTR, '');
    else if (lines[i].hasAttribute(LINE_ATTR)) lines[i].removeAttribute(LINE_ATTR);
  }
  if (last && !lineLogoStyle) {
    lineLogoStyle = document.createElement('style');
    lineLogoStyle.textContent = `[${LINE_ATTR}]::before { background-image: url("${logoUrl}"); }`;
    document.head.appendChild(lineLogoStyle);
  }
}

/**
 * Replaces an element's text in its first text node, as the renderer keeps a
 * handle on that node. What the emoji fix put after it (emoji-font.js) goes,
 * its text nodes emptied.
 */
function setText(el, text) {
  const first = el.firstChild;
  if (!first || first.nodeType !== 3) {
    el.textContent = text;
    return;
  }
  let node = first.nextSibling;
  while (node) {
    const next = node.nextSibling;
    if (node.nodeType === 3) node.nodeValue = '';
    else el.removeChild(node);
    node = next;
  }
  first.nodeValue = text;
}

// Thumbnail element -> what lookAt() found in it, good while its style stays.
const looks = new WeakMap();

/**
 * Whose picture a thumbnail element shows (`videoId`, null for nobody's), and
 * DeArrow's known to be on top of it (`onTop`, sweepThumb). Read again only
 * when the element's style changed or DeArrow's copies were all dropped: on
 * webOS 3 those are long data URLs, slow to read from style.backgroundImage.
 */
function lookAt(thumbEl) {
  const style = thumbEl.getAttribute('style');
  const epoch = thumbsEpoch();
  let look = looks.get(thumbEl);
  if (look && look.style === style && look.epoch === epoch) return look;
  const background = thumbEl.style.backgroundImage;
  const shown = BACKGROUND_URL_RE.exec(background);
  const owner = shown && thumbOwner(shown[1]);
  const match = owner ? null : VIDEO_ID_RE.exec(background);
  look = { style, epoch, videoId: owner || (match && match[1]), onTop: null };
  looks.set(thumbEl, look);
  return look;
}

/** The video a rendered tile shows, from its thumbnail, or undefined. */
function tileVideo(tile, thumbEl) {
  // A playlist or a mix shows the thumbnail of one of its videos, under a name of its own.
  const contentId = tile.__instance?.props?.data?.contentId;
  if (contentId && !VIDEO_CONTENT_RE.test(contentId)) return undefined;
  return thumbEl ? knownVideo(lookAt(thumbEl).videoId) : undefined;
}

/** One tile's thumbnail: DeArrow's on top (`want`), or YouTube's back when DeArrow put one there. */
function sweepThumb(thumbEl, video, want) {
  if (want) {
    const look = lookAt(thumbEl);
    if (look.onTop !== want) {
      // On top, not just there: Max Thumbnail Quality can put an upgraded
      // original over it.
      const at = thumbEl.style.backgroundImage.indexOf(want);
      if (at === -1 || at > 5) thumbEl.style.backgroundImage = `url("${want}")`;
      else look.onTop = want;
    }
    video.shownThumb = want;
  } else if (video.shownThumb && thumbEl.style.backgroundImage.indexOf(video.shownThumb) !== -1) {
    // A video first seen in a tile with no thumbnail may have one in a later tile.
    const original = currentOriginalThumb(video);
    if (original) thumbEl.style.backgroundImage = `url("${original}")`;
  }
}

/**
 * One tile's title: DeArrow's (`want`), or YouTube's back when the text is still
 * DeArrow's. Compared without the emoji fix's marks (textOf).
 */
function sweepTitle(titleEl, video, want) {
  const shown = textOf(titleEl.textContent);
  if (want) {
    if (shown !== textOf(want)) setText(titleEl, emojiText(want));
    video.shownTitle = want;
  } else if (video.shownTitle && video.original && shown === textOf(video.shownTitle)) {
    setText(titleEl, emojiText(video.original));
  }
}

/**
 * The DeArrow badges YouTube drew in a tile (the text BADGE_MARK): draws the
 * logo over the mark, or with `hide` hides the whole badge until YouTube draws
 * the tile again without it.
 */
function sweepBadges(tile, hide) {
  const meta = tile.querySelector(SELECTORS.TILE_METADATA);
  if (!meta) return;
  // Most tiles have none: one look at the text saves the walk over its elements.
  if (meta.textContent.indexOf(BADGE_MARK) === -1) return;
  const elements = meta.getElementsByTagName('*');
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.firstElementChild || el.textContent !== BADGE_MARK) continue;
    // The badge itself: the highest element that holds the mark and nothing else.
    let badge = el;
    while (
      badge.parentNode &&
      badge.parentNode !== meta &&
      badge.parentNode.textContent === BADGE_MARK
    ) {
      badge = badge.parentNode;
    }
    badge.style.display = hide ? 'none' : '';
    if (!el.classList.contains(BADGE_CLASS)) {
      el.classList.add(BADGE_CLASS);
      el.style.backgroundImage = `url("${logoUrl}")`;
    }
  }
}

/** Whether any part of a rendered tile is inside the screen (rows slide by transform, so the box tells). */
function onScreen(tile) {
  const box = tile.getBoundingClientRect();
  return box.width > 0 && box.right > 0 && box.bottom > 0 &&
    box.left < window.innerWidth && box.top < window.innerHeight;
}

/**
 * Brings every rendered tile in line with what is decided for its video; with
 * `restoreAll`, puts back every original this feature replaced. Returns, in
 * screen order, the videos with a tile on screen (`onScreen`), those of the
 * other rendered tiles decided under old settings (`stale`), and every video
 * with a rendered tile (`rendered`). The video open counts as on screen: its
 * title stands over the player (tiles.js).
 */
export function sweepTiles(restoreAll) {
  const found = { onScreen: [], stale: [], rendered: [] };
  if (videos.size === 0) return found;
  const tiles = document.querySelectorAll(SELECTORS.TILE);
  const hideBadges = restoreAll || !configRead('dearrowShowBadge');
  // Every tile's video and box first, then the writes: a box read after a write
  // lays the page out again.
  const thumbEls = [];
  const tileVideos = [];
  const open = videos.get(openVideoId());
  if (open) {
    found.rendered.push(open);
    if (!restoreAll) found.onScreen.push(open.id);
  }
  for (let i = 0; i < tiles.length; i++) {
    const thumbEl = tiles[i].querySelector(SELECTORS.THUMBNAIL);
    const video = tileVideo(tiles[i], thumbEl);
    thumbEls.push(thumbEl);
    tileVideos.push(video);
    if (!video) continue;
    found.rendered.push(video);
    if (restoreAll) continue;
    if (onScreen(tiles[i])) found.onScreen.push(video.id);
    else if (video.stale) found.stale.push(video.id);
  }
  for (let i = 0; i < tiles.length; i++) {
    const video = tileVideos[i];
    sweepBadges(tiles[i], hideBadges);
    sweepLineLogo(tiles[i], !hideBadges && !!video && showsCrowdsourced(video));
    if (!video) continue;
    sweepThumb(thumbEls[i], video, restoreAll ? null : video.thumb);
    const titleEl = tiles[i].querySelector(SELECTORS.TILE_TITLE);
    if (titleEl) sweepTitle(titleEl, video, restoreAll ? null : video.title);
  }
  return found;
}
