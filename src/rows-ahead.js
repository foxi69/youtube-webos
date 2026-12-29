// Rows loaded ahead. YouTube asks for the next rows of a vertical list (home, a
// browse tab, search results) once fewer rows than a threshold are left below
// the focused one: the response's autoloadThresholdItemsFromEnd, else a flag of
// its app, which is 1. So the parse hook (adblock.js) raises the response's
// value on every section list. From mirijanristic's fork.

/** Rows left below the focused one when the app asks for the next ones. */
const ROWS_AHEAD = 4;

// Where the section lists are, per response type as adblock.js detects it.
const SECTION_LISTS = {
  HOME_BROWSE: [['contents', 'tvBrowseRenderer', 'content', 'tvSurfaceContentRenderer', 'content', 'sectionListRenderer']],
  SEARCH: [['contents', 'sectionListRenderer']],
  CONTINUATION: [
    ['continuationContents', 'sectionListContinuation'],
    ['continuationContents', 'tvSurfaceContentContinuation', 'content', 'sectionListRenderer']
  ]
};
const BROWSE_TABS_NAV = ['contents', 'tvBrowseRenderer', 'content', 'tvSecondaryNavRenderer'];

function getByPath(obj, parts) {
  let current = obj;
  for (let i = 0; i < parts.length; i++) {
    if (current == null) return undefined;
    current = current[parts[i]];
  }
  return current;
}

function raiseList(list) {
  const continuations = list && list.continuations;
  if (!Array.isArray(continuations)) return;
  for (let i = 0; i < continuations.length; i++) {
    const next = continuations[i] && continuations[i].nextContinuationData;
    if (!next) continue;
    // `>=` is false for undefined, so a missing value is raised as well.
    if (!(next.autoloadThresholdItemsFromEnd >= ROWS_AHEAD)) next.autoloadThresholdItemsFromEnd = ROWS_AHEAD;
  }
}

/** Each tab of every section of a browse-tabs response, in either content shape. */
function raiseTabs(sections) {
  if (!Array.isArray(sections)) return;
  for (let i = 0; i < sections.length; i++) {
    const tabs = sections[i]?.tvSecondaryNavSectionRenderer?.tabs;
    if (!Array.isArray(tabs)) continue;
    for (let j = 0; j < tabs.length; j++) {
      const content = tabs[j]?.tabRenderer?.content;
      if (!content) continue;
      raiseList(content.sectionListRenderer);
      raiseList(content.tvSurfaceContentRenderer?.content?.sectionListRenderer);
    }
  }
}

/** Raises the threshold on every section list of a response of `type`. */
export function raiseRowsAhead(data, type) {
  if (type === 'BROWSE_TABS') {
    raiseTabs(getByPath(data, BROWSE_TABS_NAV)?.sections);
    return;
  }
  const lists = SECTION_LISTS[type];
  if (!lists) return;
  for (let i = 0; i < lists.length; i++) raiseList(getByPath(data, lists[i]));
}
