import { configRead, startPageModes } from './config.js';

/**
 * Hide Left Menu Entries: takes the entries switched off in the settings out of
 * YouTube's left menu (Music, Gaming, News...). After MickLesk's fork.
 *
 * The menu comes in the guide response, through the JSON.parse hook
 * (adblock.js). Its fixed entries (those without a thumbnail, so not the
 * subscribed channels) are kept in localStorage for the settings to list.
 * YouTube loads the menu as the app starts, so a change applies from the next
 * start.
 */

const ENTRIES_KEY = 'foxtended-sidebar-entries';
export const SIDEBAR_ENTRIES_EVENT = 'foxtended-sidebar-entries';
// Home stays: without it there is no way back. On webOS 25 it is FEtopics.
const KEEP = { FEwhat_to_watch: true, FEtopics: true };

let entries = null;
let entriesJson = '';

function textOf(value) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  if (typeof value.simpleText === 'string') return value.simpleText;
  if (Array.isArray(value.runs)) {
    let out = '';
    for (let i = 0; i < value.runs.length; i++) {
      const run = value.runs[i];
      if (run && typeof run.text === 'string') out += run.text;
    }
    return out;
  }
  return '';
}

/** An entry's lasting id: the page it opens, or "search". */
function entryId(entry) {
  const endpoint = entry.navigationEndpoint || entry.endpoint;
  if (!endpoint || typeof endpoint !== 'object') return null;
  const browseId = endpoint.browseEndpoint && endpoint.browseEndpoint.browseId;
  if (typeof browseId === 'string' && browseId) return browseId;
  if (endpoint.searchEndpoint) return 'search';
  // Shorts open a player, not a page.
  if (endpoint.reelWatchEndpoint) return 'FEshorts';
  return null;
}

/** The left menu's entries as last seen, [{ id, title }], for the panel. */
export function getSidebarEntries() {
  if (entries) return entries;
  entries = [];
  let raw = null;
  try {
    raw = window.localStorage.getItem(ENTRIES_KEY);
    const list = raw ? JSON.parse(raw) : null;
    if (Array.isArray(list)) {
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        // A kept entry (Home) saved by an older version gets no switch.
        if (e && typeof e.id === 'string' && typeof e.title === 'string' && !KEEP[e.id]) entries.push({ id: e.id, title: e.title });
      }
    }
  } catch {
    // Unreadable: learnt again from the next menu.
  }
  // As stored, so a list cleaned here is written back by the next menu.
  entriesJson = raw || '[]';
  return entries;
}

function saveEntries(list) {
  getSidebarEntries();
  const json = JSON.stringify(list);
  if (json === entriesJson) return;
  entries = list;
  entriesJson = json;
  try {
    window.localStorage.setItem(ENTRIES_KEY, json);
  } catch {
    // Not critical: the panel lists them from memory until the app closes.
  }
  try {
    window.dispatchEvent(new CustomEvent(SIDEBAR_ENTRIES_EVENT));
  } catch {
    // No listener to tell.
  }
}

/**
 * An entry's name for the panel, in English whatever language YouTube's menu
 * comes in: made from its id (FEtopics_gaming -> Gaming). YouTube's own title
 * only when the id gives none.
 */
export function entryName(entry) {
  const words = entry.id.replace(/^FE(topics_)?/, '').replace(/_/g, ' ');
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : entry.title;
}

export function hiddenIds() {
  const value = configRead('hiddenSidebarEntries');
  return Array.isArray(value) ? value : [];
}

// The page of each Start page choice that is there without the menu. Home opens none.
const PAGE_OF = { home: '', subscriptions: 'FEsubscriptions', library: 'FEmy_youtube', history: 'FEhistory' };
// Entries of the menu that are no choice: those there already, the search, which has no page, and Shorts,
// which open a player.
const NOT_LISTED = ['FEsubscriptions', 'FElibrary', 'FEmy_youtube', 'FEhistory', 'search', 'FEshorts', 'FEshorts_tv'];

/** What the app can open on, [{ value, text, id }]: the four of always, then what else the left menu last had. */
export function startPages() {
  return Object.keys(startPageModes).map((value) => ({ value, text: startPageModes[value], id: PAGE_OF[value] }))
    .concat(getSidebarEntries().filter((entry) => NOT_LISTED.indexOf(entry.id) === -1)
      .map((entry) => ({ value: entry.id, text: entryName(entry), id: entry.id })));
}

/** The one the app opens on: Home, when YouTube's menu no longer has the one that was picked. */
export function startPage() {
  const pages = startPages();
  const value = configRead('startPage');
  return pages.filter((page) => page.value === value)[0] || pages[0];
}

/**
 * Filters a guide response in place and keeps its entries for the panel.
 * Anything else is left alone.
 */
export function applySidebar(data) {
  const items = data.items;
  if (!Array.isArray(items) || !items.length) return;
  const first = items[0];
  if (!first || (!first.guideSectionRenderer && !first.guideEntryRenderer)) return;

  const hidden = hiddenIds();
  const seen = [];
  const seenIds = {};

  // Keeps an entry, or not; and lists it for the panel.
  const keep = (item) => {
    const entry = item && item.guideEntryRenderer;
    if (!entry) return true;
    const id = entryId(entry);
    if (!id || KEEP[id]) return true;
    // A subscribed channel has its picture as a thumbnail.
    if (entry.thumbnail) return true;
    if (!seenIds[id]) {
      seenIds[id] = true;
      seen.push({ id, title: textOf(entry.formattedTitle) || textOf(entry.title) || id });
    }
    return hidden.indexOf(id) === -1;
  };

  let w = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const section = item && item.guideSectionRenderer;
    if (section && Array.isArray(section.items)) {
      const list = section.items;
      let k = 0;
      for (let j = 0; j < list.length; j++) {
        if (keep(list[j])) list[k++] = list[j];
      }
      const emptied = k === 0 && list.length > 0;
      list.length = k;
      if (emptied) continue;
    } else if (!keep(item)) {
      continue;
    }
    items[w++] = item;
  }
  items.length = w;

  if (!seen.length) return;
  // A hidden entry missing from this menu stays listed, or it could not be
  // shown again.
  const known = getSidebarEntries();
  for (let i = 0; i < known.length; i++) {
    if (!seenIds[known[i].id] && hidden.indexOf(known[i].id) !== -1) seen.push(known[i]);
  }
  saveEntries(seen);
}
