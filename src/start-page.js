/**
 * Start Page: opens Subscriptions, the Library, the History or another page of
 * the left menu instead of Home when the app starts. A launch into a video, a
 * cast or a voice search, and a relaunch, are left alone. From MickLesk's fork.
 */
import { extractLaunchParams } from './launch.js';
import { startPage } from './sidebar.js';

const GIVE_UP_MS = 120000;
// What the address carries on a launch that goes somewhere (handleLaunch): a
// video, a playlist, a voice query, a search, a cast. A parameter counts with a
// value or without ("?dialLaunch").
const LAUNCH_TARGET_RE = /[?&](?:[cv]|list|vq|va|launch|inApp|search_query|pairingCode|dialLaunch|cc2)(?:[=&]|$)/;

/** Whether the address is Home with nothing to open on top of it. */
function isPlainHome() {
  // handleLaunch puts them in the query, before the hash; the hash is "#/".
  if (LAUNCH_TARGET_RE.test(window.location.search || '')) return false;
  const hash = (window.location.hash || '').replace(/^#/, '');
  const query = hash.indexOf('?');
  const path = query === -1 ? hash : hash.slice(0, query);
  if (path !== '' && path !== '/') return false;
  return !LAUNCH_TARGET_RE.test(query === -1 ? '' : hash.slice(query));
}

function launchedWithTarget() {
  // A page loaded again (1) can still be given the parameters of the launch: its address says where it goes.
  if (performance.navigation && performance.navigation.type === 1) return false;
  const params = extractLaunchParams();
  return !!(params && (params.contentTarget || params.target));
}

function initStartPage() {
  // From the menu as it was last time: this start's comes after Home, or as a guest's before an account is chosen.
  const browseId = startPage().id;
  if (!browseId || launchedWithTarget() || !isPlainHome()) return;

  let observer = null;
  let giveUpTimer = null;
  const stop = () => {
    if (observer) { observer.disconnect(); observer = null; }
    if (giveUpTimer) { clearTimeout(giveUpTimer); giveUpTimer = null; }
    window.removeEventListener('hashchange', onHashChange);
  };
  function onHashChange() {
    // The viewer went somewhere first: leave them there.
    if (!isPlainHome()) stop();
  }

  // Once Home is up (after "Who's watching", if that comes first), and only if
  // the viewer is still on it.
  const check = () => {
    if (!document.body || !document.body.classList.contains('WEB_PAGE_TYPE_BROWSE')) return;
    stop();
    if (!isPlainHome()) return;
    console.info('[StartPage] Opening', browseId);
    window.location.hash = '#/browse?c=' + browseId;
  };

  const watch = () => {
    observer = new MutationObserver(check);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('hashchange', onHashChange);
    giveUpTimer = setTimeout(stop, GIVE_UP_MS);
    check();
  };
  if (document.body) watch();
  else document.addEventListener('DOMContentLoaded', watch);
}

initStartPage();
