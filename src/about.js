/**
 * Updates, release notes and the project's pages: the rows about the app itself in
 * the settings (App), and what is shown without opening them:
 *
 * - Update check: once a day, a while after the app starts or comes back on
 *   the screen, the Homebrew Channel listing of this app's package (repo.json)
 *   is read from GitHub. A newer full release opens an
 *   "Update available" window on a browse page (never over a video), with the
 *   release notes of every version since the installed one, at most once a day
 *   per version: Update and Skip where the app can install it, else OK; the
 *   settings show the result, and their row checks again. Pre-releases are not in the listing, so a tester on
 *   one is never told to "update" to the release before it.
 * - Release notes: the windows below read them from GitHub (CHANGELOG.md on
 *   main) when they open, not bundled: the whole file is over 100 kB.
 * - What's New: the first time the app starts after an update, a window shows
 *   the release notes of the installed version. A first install
 *   shows nothing; an update from a version before this one, which stored no
 *   seen version, counts as an update when there are settings already.
 * - Install: when a newer release is listed, its package (the listing's
 *   ipkUrl and sha256) can be handed to the Homebrew Channel's installer
 *   service, which installs a package from any address (this app is not in
 *   the Homebrew Channel's own list), one at a time, with its progress shown in
 *   the window and in the settings, whichever started it; the app closes
 *   when it is installed. A TV without the Homebrew Channel (an install from
 *   a computer, in Developer Mode) cannot install from the app at all: the
 *   webOS installer takes no requests from an app. There the row says to
 *   install the update from a computer, with the release page's address.
 * - The windows take every key while they are open: Up and Down scroll the
 *   notes, Left and Right pick a button, OK presses it, Back closes. They come
 *   by themselves, so an OK meant for YouTube presses nothing in them: a window
 *   waits until the remote is still, and takes no OK in its first moment.
 * - Support: the Ko-fi page and the project page, opened in the TV's browser
 *   (settings-pictures.js shows their QR codes).
 *
 * The webOS calls (install, launch) go through PalmServiceBridge and are best
 * effort: a firmware that has no bridge or refuses the call gets a toast.
 */
import { configRead, configAddChangeListener, CONFIG_KEY } from './config.js';
import { showNotification } from './notifications.js';
import { VERSION_LABEL } from './version.js';
import { REMOTE_KEYS, isPointerOk } from './utils.js';
import { lunaCall } from './webos-utils.js';

/* global __FOXTENDED_UPDATE_LISTING__ */
const LISTING = typeof __FOXTENDED_UPDATE_LISTING__ === 'string' && __FOXTENDED_UPDATE_LISTING__ ? __FOXTENDED_UPDATE_LISTING__ : null;

const RAW = 'https://raw.githubusercontent.com/foxi69/youtube-webos/main/';
const CHANGELOG_URL = RAW + 'CHANGELOG.md';
const REPO_JSON_URL = (LISTING || RAW) + 'repo.json';
const SUPPORT_URL = 'ko-fi.com/foxi69';
const PROJECT_URL = 'github.com/foxi69/youtube-webos';
const RELEASE_URL = 'github.com/foxi69/youtube-webos/releases/latest';
const HOMEBREW_ID = 'org.webosbrew.hbchannel';

const CHECK_EVERY_MS = 20 * 60 * 60 * 1000;
const LAUNCH_DELAY_MS = 15000;
// Back on the screen: the TV can be waking up with it, and its network takes longer.
const BACK_DELAY_MS = 30000;
const REQUEST_TIMEOUT_MS = 10000;
const WHATS_NEW_WAIT_MS = 60000;
// How long an update window waits for a browse page (a long video, say).
const OFFER_WAIT_MS = 3 * 60 * 60 * 1000;
// A window opens once no key was pressed for this long...
const STILL_MS = 2000;
// ...and its buttons take no press before it can have been seen.
const UNSEEN_MS = 700;
// A listing read longer ago than this is read again before an install.
const LISTING_MS = 10 * 60 * 1000;
// The Homebrew Channel tells how far it is: after two minutes without a word it is taken as stopped. Counted in steps,
// as the TV can halt the app behind another one: all it slept through is one step.
const SILENCE_STEP_MS = 10000;
const SILENCE_STEPS = 12;
const CHECK_KEY = 'foxtended-update-check';
const SEEN_KEY = 'foxtended-seen-version';

/** The installed version, without the build commit ("0.9.1"); '' in a dev build. */
export const INSTALLED = (VERSION_LABEL.match(/^\d+(?:\.\d+)*/) || [''])[0];

/** Compares dotted versions numerically: <0, 0 or >0. */
function compareVersions(a, b) {
  const pa = String(a).split('.');
  const pb = String(b).split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (parseInt(pa[i], 10) || 0) - (parseInt(pb[i], 10) || 0);
    if (d) return d;
  }
  return 0;
}

const isNewer = (version) => !!version && !!INSTALLED && compareVersions(version, INSTALLED) > 0;

function get(url) {
  return new Promise((resolve, reject) => {
    try {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.timeout = REQUEST_TIMEOUT_MS;
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve(xhr.responseText) : reject(new Error('HTTP ' + xhr.status)));
      xhr.onerror = () => reject(new Error('network'));
      xhr.ontimeout = () => reject(new Error('timeout'));
      xhr.send();
    } catch (err) {
      reject(err);
    }
  });
}

/** Whether `at` is less than `ms` ago. A time ahead of the clock is not: the TV's date was wrong then. */
const within = (at, ms) => {
  const age = Date.now() - at;
  return age >= 0 && age < ms;
};

// The last look and the last offer: { at, latest, ipk, notified, notifiedAt }. Kept here too, as the storage can be full.
let record = null;

function recorded() {
  if (!record) {
    try { record = JSON.parse(window.localStorage.getItem(CHECK_KEY)); } catch { /* blocked, or not JSON */ }
    if (!record || typeof record !== 'object') record = {};
  }
  return record;
}

function keep(changes) {
  Object.assign(recorded(), changes);
  try {
    window.localStorage.setItem(CHECK_KEY, JSON.stringify(record));
  } catch { /* storage full or blocked: the check runs again at the next start */ }
}

// ---- webOS service calls ----------------------------------------------------

function launchApp(id, params, failText) {
  const ok = lunaCall('luna://com.webos.applicationManager/launch', params ? { id, params } : { id }, (res) => {
    if (res.returnValue === false) showNotification(failText, 5000);
  });
  if (!ok) showNotification(failText, 5000);
}

/**
 * Whether the Homebrew Channel is installed: 'yes', 'no', or 'unknown' when
 * the TV would not say (the call refused). `cb` gets the answer once.
 */
function detectHomebrew(cb) {
  const ok = lunaCall('luna://com.webos.applicationManager/getAppInfo', { id: HOMEBREW_ID }, (res) => {
    if (res.returnValue && res.appInfo) cb('yes');
    else if (/denied|permission|not allowed/i.test(res.errorText || '')) cb('unknown');
    else cb('no');
  });
  // No bridge (webOS 25): the app cannot ask, and could not install anyway.
  if (!ok) cb('blocked');
}

const canReachInstaller = (homebrew) => homebrew === 'yes' || homebrew === 'unknown';

/** What to do where the app cannot install `latest` itself. */
function computerInstallText(latest, homebrew) {
  const fromComputer = `from a computer with webOS Dev Manager; the package is on the release page: ${RELEASE_URL}`;
  if (homebrew === 'no') return `The Homebrew Channel is not installed on this TV, so the app cannot install ${latest} itself. Install it ${fromComputer}`;
  if (homebrew === 'blocked') return `This TV does not let the app install updates. Update from the Homebrew Channel if you use it, or install ${latest} ${fromComputer}`;
  return `Without the Homebrew Channel, install ${latest} ${fromComputer}`;
}

/** Opens `url` in the TV's web browser. */
function openInBrowser(url) {
  launchApp('com.webos.app.browser', { target: url }, 'Could not open the browser on this TV. Scan the code instead.');
}

// ---- update check ---------------------------------------------------------

let updateState = { status: 'idle', latest: null };
// The installation, the same one for the window and the settings, and what they say of it.
let install = { text: '', running: false };
const stateListeners = [];

function redraw() {
  for (let i = 0; i < stateListeners.length; i++) stateListeners[i]();
  if (dialog && dialog.draw) dialog.draw();
}

function setUpdateState(state) {
  updateState = state;
  redraw();
}

/** `failed`: the version whose installation ended so. */
function setInstall(text, running, failed) {
  install = { text, running: !!running, failed, at: Date.now() };
  redraw();
}

// The checks begun, and the times they were switched off: the answer of any but the last is dropped.
let checks = 0;

/** Reads the newest released version; resolves to it, or null on failure. `quietly`: only what it found is shown. */
export function checkForUpdates(quietly) {
  const check = ++checks;
  if (!quietly) setUpdateState(Object.assign({}, updateState, { status: 'checking' }));
  return get(REPO_JSON_URL)
    .then((text) => {
      if (check !== checks) return null;
      const data = JSON.parse(text);
      const pkg = data && data.packages && data.packages[0];
      const manifest = (pkg && pkg.manifest) || {};
      const latest = manifest.version;
      if (typeof latest !== 'string' || !/^\d+(?:\.\d+)*$/.test(latest)) throw new Error('no version');
      const ipk = typeof manifest.ipkUrl === 'string' && /^https:\/\//.test(manifest.ipkUrl)
        ? { url: manifest.ipkUrl, sha256: manifest.ipkHash && manifest.ipkHash.sha256 }
        : null;
      keep({ at: Date.now(), latest, ipk });
      setUpdateState({ status: 'done', latest, ipk });
      return latest;
    })
    .catch(() => {
      if (check === checks && (!quietly || updateState.status === 'checking')) setUpdateState(Object.assign({}, updateState, { status: 'error' }));
      return null;
    });
}

const offeredToday = (version) => {
  const { notified, notifiedAt } = recorded();
  return notified === version && within(notifiedAt, CHECK_EVERY_MS);
};

// Calls off the offer that waits for its moment: a later look puts its own in its place.
let dropOffer = () => { };

/**
 * The "Update available" window for a newer release: at most once a day for
 * the same version, and only on a browse page.
 */
function offerUpdate(latest) {
  if (!isNewer(latest) || offeredToday(latest)) return;
  // The Homebrew Channel is asked first: asked once the app was idle, its
  // answer came after a gap in which What's New could open, and the Update
  // window then opened over it and left it on the page.
  detectHomebrew((homebrew) => {
    dropOffer();
    dropOffer = whenIdle(OFFER_WAIT_MS, () => {
      // Meanwhile the settings can have started the install or switched the check off, or yesterday's window was still open.
      if (install.running || !isNewer(updateState.latest) || offeredToday(updateState.latest)) return;
      openUpdateDialog(homebrew);
    });
  });
}

function dailyCheck() {
  if (!configRead('checkForUpdates')) {
    // Only at the start: later, what Check now found stays.
    if (updateState.status === 'idle') setUpdateState({ status: 'off', latest: null });
    return;
  }
  const { at, latest, ipk } = recorded();
  if (latest && within(at, CHECK_EVERY_MS)) {
    setUpdateState({ status: 'done', latest, ipk: ipk || null });
    offerUpdate(latest);
    return;
  }
  // One that finds no network takes nothing known away.
  checkForUpdates(updateState.status === 'done').then(offerUpdate);
}

function describeUpdateState(state) {
  switch (state.status) {
    case 'off': return 'Update check is off.';
    case 'checking': return 'Checking for updates...';
    case 'error': return 'Could not check for updates (no connection to GitHub).';
    case 'done':
      if (isNewer(state.latest)) return `Version ${state.latest} is available.`;
      return `Up to date (latest release: ${state.latest}).`;
    default: return '';
  }
}

// ---- install --------------------------------------------------------------

/** Installs the newest version; one at a time, whichever screen asks. */
function installUpdate() {
  if (install.running) return;
  setInstall('Starting the download...', true);
  if (within(recorded().at, LISTING_MS)) handOver();
  else checkForUpdates(true).then(handOver); // without an answer, the package known already
}

/**
 * Hands the new package to the Homebrew Channel's installer service, which
 * downloads it, checks its hash and installs it over this app (which then
 * closes).
 */
function handOver() {
  const { latest, ipk } = updateState;
  if (!isNewer(latest)) {
    setInstall(''); // taken back meanwhile: the state says so
    return;
  }
  const fail = (text) => {
    keep({ at: 0 }); // the listing may be at fault: the next try reads it again
    setInstall(text, false, latest);
  };
  if (!ipk || !ipk.url) {
    fail('No package to install in the listing.');
    return;
  }
  const params = { ipkUrl: ipk.url, subscribe: true };
  if (ipk.sha256) params.ipkHash = ipk.sha256;
  const done = (res) => res.returnValue === false || res.finished === true;
  let over = false;
  let silent = 0;
  const bridge = lunaCall('luna://org.webosbrew.hbchannel.service/install', params, (res) => {
    if (over) return; // given up: another try may be on its way
    over = done(res);
    silent = 0;
    if (res.returnValue === false) {
      fail(`Could not install: ${res.errorText || 'the Homebrew Channel refused the request'}. Install it from a computer instead.`);
    } else if (res.finished) {
      setInstall('Installed. The app closes now; start it again.', true);
    } else if (res.statusText || typeof res.progress === 'number') {
      setInstall((res.statusText || 'Installing') + (typeof res.progress === 'number' ? ` ${Math.round(res.progress)}%` : ''), true);
    }
  }, (res) => !done(res));
  if (!bridge) {
    fail('This TV does not let the app reach the Homebrew Channel installer. Install it from a computer instead.');
    return;
  }
  const listen = () => setTimeout(() => {
    if (over) return;
    if (silent++ < SILENCE_STEPS) {
      listen();
      return;
    }
    over = true;
    fail('Could not install: the Homebrew Channel stopped answering. Try again, or install it from a computer instead.');
    bridge.cancel();
  }, SILENCE_STEP_MS);
  listen();
}

// ---- changelog ------------------------------------------------------------

/**
 * CHANGELOG.md as [{ version, date, blocks: [{ type: 'h' | 'li' | 'p', text }] }],
 * newest first, as the file has them.
 */
function parseChangelog(md) {
  const out = [];
  let entry = null;
  const lines = String(md).replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const head = line.match(/^##\s+\[([^\]]+)\](.*)$/);
    if (head) {
      entry = { version: head[1].trim(), date: head[2].replace(/^[\s-]+/, '').trim(), blocks: [] };
      out.push(entry);
      continue;
    }
    if (!entry) continue;
    const blocks = entry.blocks;
    const last = blocks[blocks.length - 1];
    if (/^#{2,6}\s+/.test(line)) {
      blocks.push({ type: 'h', text: line.replace(/^#+\s+/, '') });
    } else if (/^\s*[+*-]\s+/.test(line)) {
      blocks.push({ type: 'li', text: line.replace(/^\s*[+*-]\s+/, '') });
    } else if (!line.trim()) {
      if (last && last.type !== 'gap') blocks.push({ type: 'gap' });
    } else if (last && (last.type === 'p' || (last.type === 'li' && /^\s/.test(line)))) {
      last.text += ' ' + line.trim();
    } else {
      blocks.push({ type: 'p', text: line.trim() });
    }
  }
  return out;
}

/** Markdown's inline bits as nodes: **bold**, *italics*, `code`, [text](link) as its text. */
function appendInline(el, text) {
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\([^)]*\)|\*([^*\s][^*]*)\*/g;
  let at = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > at) el.appendChild(document.createTextNode(text.slice(at, m.index)));
    if (m[1] !== undefined) {
      const b = document.createElement('b');
      b.textContent = m[1];
      el.appendChild(b);
    } else if (m[2] !== undefined) {
      const code = document.createElement('code');
      code.textContent = m[2];
      el.appendChild(code);
    } else if (m[4] !== undefined) {
      const i = document.createElement('i');
      i.textContent = m[4];
      el.appendChild(i);
    } else {
      el.appendChild(document.createTextNode(m[3]));
    }
    at = re.lastIndex;
  }
  if (at < text.length) el.appendChild(document.createTextNode(text.slice(at)));
}

function renderEntry(entry) {
  const box = document.createElement('div');
  box.className = 'foxtended-cl-entry';
  const head = document.createElement('div');
  head.className = 'foxtended-cl-version';
  head.textContent = entry.version;
  const date = document.createElement('span');
  date.className = 'foxtended-cl-date';
  date.textContent = entry.date ? '  ' + entry.date : '';
  head.appendChild(date);
  if (INSTALLED && entry.version === INSTALLED) {
    box.classList.add('foxtended-cl-installed');
    head.appendChild(Object.assign(document.createElement('span'), { className: 'foxtended-cl-tag', textContent: 'installed' }));
  } else if (isNewer(entry.version)) {
    head.appendChild(Object.assign(document.createElement('span'), { className: 'foxtended-cl-tag', textContent: 'newer' }));
  }
  box.appendChild(head);
  for (let i = 0; i < entry.blocks.length; i++) {
    const block = entry.blocks[i];
    if (block.type === 'gap') continue;
    const el = document.createElement('div');
    el.className = block.type === 'h' ? 'foxtended-cl-heading' : block.type === 'li' ? 'foxtended-cl-item' : 'foxtended-cl-text';
    appendInline(el, block.text);
    box.appendChild(el);
  }
  return box;
}

let changelogRequest = null;

function loadChangelog() {
  if (!changelogRequest) {
    changelogRequest = get(CHANGELOG_URL).then((md) => {
      const entries = parseChangelog(md);
      // Anything but the changelog (a captive portal's page, an error page).
      if (!entries.length) throw new Error('no versions');
      return entries;
    });
    // A failed load is tried again the next time, not remembered.
    changelogRequest.catch(() => { changelogRequest = null; });
  }
  return changelogRequest;
}

// ---- windows (Update available, What's New) -------------------------------

let dialog = null;
// The last press, on the page's clock: the TV's date can be set while the app runs.
let pressedAt = -Infinity;
// By key code: whether its last press went to a window.
const taken = {};
const CLOSE_CODES = [REMOTE_KEYS.BACK.code, 27, 8];

const notePress = () => { pressedAt = performance.now(); };

function stopKey(evt) {
  evt.preventDefault();
  evt.stopPropagation();
  if (evt.stopImmediatePropagation) evt.stopImmediatePropagation();
}

function focusButton(index) {
  const buttons = dialog.buttons.filter((b) => b.style.display !== 'none');
  if (!buttons.length) return;
  dialog.focus = (index + buttons.length) % buttons.length;
  for (let i = 0; i < dialog.buttons.length; i++) dialog.buttons[i].classList.remove('foxtended-dialog-focused');
  buttons[dialog.focus].classList.add('foxtended-dialog-focused');
}

function onDialogKey(evt) {
  const code = evt.keyCode;
  if (evt.type === 'keydown') {
    notePress();
    // Pressed anew, whether its last release was seen or missed.
    if (!evt.repeat) taken[code] = !!dialog;
  }
  // The key that closed the window is not YouTube's while it is held (a held Back would leave the page too).
  // One that went down before the window came is YouTube's to see come up.
  if (taken[code] || (dialog && evt.type !== 'keyup')) stopKey(evt);
  if (!dialog || evt.type !== 'keydown' || isPointerOk(evt)) return;
  const reader = dialog.reader;
  if (code === REMOTE_KEYS.UP.code || code === REMOTE_KEYS.DOWN.code) {
    const step = Math.max(40, Math.round(reader.clientHeight * 0.7));
    reader.scrollTop += code === REMOTE_KEYS.DOWN.code ? step : -step;
  } else if (code === REMOTE_KEYS.LEFT.code || code === REMOTE_KEYS.RIGHT.code) {
    focusButton(dialog.focus + (code === REMOTE_KEYS.RIGHT.code ? 1 : -1));
  } else if (evt.repeat) {
    // A held OK or Back is the press it began with, perhaps on a tile before the window came.
  } else if (code === REMOTE_KEYS.ENTER.code) {
    const buttons = dialog.buttons.filter((b) => b.style.display !== 'none');
    if (buttons[dialog.focus]) buttons[dialog.focus].click();
  } else if (CLOSE_CODES.indexOf(code) !== -1) {
    closeDialog();
  }
}

// Registered when this module loads, before ui.js's own window handlers, so
// an open window gets the keys first (the green key, the shortcuts) and
// YouTube none of them.
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', onDialogKey, true);
  window.addEventListener('keyup', onDialogKey, true);
  window.addEventListener('keypress', onDialogKey, true);
  // The pointer's OK, and the one that brought the app back, pressed in another app.
  window.addEventListener('mousedown', notePress, true);
  document.addEventListener('visibilitychange', notePress);
}

function closeDialog() {
  if (!dialog) return;
  const { root, closed } = dialog;
  dialog = null;
  if (root.parentNode) root.parentNode.removeChild(root);
  if (closed) closed();
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/**
 * Opens a window: a title, a subtitle, release notes (a promise of changelog
 * entries) in a box Up and Down scroll, an optional `extra` node, and buttons
 * ([{ text, action, keep }]; a button closes the window unless `keep`).
 * Returns { setSubtitle(text), setStatus(text) }.
 */
function openDialog({ title, subtitle, notes, extra, buttons, emptyText }) {
  const root = el('div', 'foxtended-dialog-backdrop');
  const box = el('div', 'foxtended-dialog theme-' + (configRead('uiTheme') || 'default'));
  root.appendChild(box);
  box.appendChild(el('div', 'foxtended-dialog-title', title));
  const second = el('div', 'foxtended-dialog-subtitle', subtitle);
  if (subtitle) box.appendChild(second);
  const reader = el('div', 'foxtended-reader foxtended-dialog-reader', 'Loading the release notes...');
  box.appendChild(reader);
  const status = el('div', 'foxtended-dialog-status');
  status.style.display = 'none';
  box.appendChild(status);
  if (extra) box.appendChild(extra);
  const row = el('div', 'foxtended-dialog-buttons');
  // From its first frame on, and by a timer, not by the clock: a press that waited while a slow TV drew the window is
  // still an early one.
  let seen = false;
  requestAnimationFrame(() => setTimeout(() => { seen = true; }, UNSEEN_MS));
  const made = buttons.map((spec) => {
    const b = el('button', 'foxtended-dialog-btn', spec.text);
    b.tabIndex = -1;
    b.addEventListener('click', () => {
      if (!seen) return;
      if (spec.action) spec.action();
      if (!spec.keep) closeDialog();
    });
    row.appendChild(b);
    return b;
  });
  box.appendChild(row);
  dialog = { root, reader, buttons: made, focus: 0 };
  document.body.appendChild(root);
  root.addEventListener('mousedown', (evt) => evt.preventDefault()); // no button takes the focus (isPointerOk)
  focusButton(0);

  notes.then((entries) => {
    reader.textContent = '';
    if (!entries.length) reader.textContent = emptyText;
    for (let i = 0; i < entries.length; i++) reader.appendChild(renderEntry(entries[i]));
  }, () => {
    reader.textContent = 'The release notes could not be loaded (no connection to GitHub).';
  });

  return {
    setSubtitle(text) { second.textContent = text; },
    setStatus(text) {
      status.textContent = text;
      status.style.display = text ? 'block' : 'none';
    }
  };
}

/** Runs `fn` once the app is on a browse page with no window or panel open, and the remote still. Returns what calls it off. */
function whenIdle(maxWaitMs, fn) {
  const start = Date.now();
  let timer;
  const tick = () => {
    if (Date.now() - start > maxWaitMs) return;
    const panel = document.querySelector('.foxtended-ui-container');
    const panelOpen = panel && panel.style.display !== 'none';
    const browsing = document.body && document.body.classList.contains('WEB_PAGE_TYPE_BROWSE');
    const rest = pressedAt + STILL_MS - performance.now();
    if (dialog || !browsing || panelOpen || document.hidden || rest > 0) {
      timer = setTimeout(tick, rest > 0 ? rest : 2000);
      return;
    }
    fn();
  };
  tick();
  return () => clearTimeout(timer);
}

function openUpdateDialog(homebrew) {
  // How a try ended on another day, or with another version, is not this window's.
  if (install.failed !== updateState.latest || !within(install.at, CHECK_EVERY_MS)) setInstall('');
  const { ipk } = updateState;
  let { latest } = updateState;
  const canInstall = !!ipk && canReachInstaller(homebrew);
  const versions = () => `Version ${latest}  \u00b7  Current ${INSTALLED}`;
  // Shown where the app cannot install, and where an install fails.
  const note = el('div', 'foxtended-dialog-note', computerInstallText(latest, homebrew));
  const win = openDialog({
    title: 'Update available',
    subtitle: versions(),
    notes: loadChangelog().then((entries) => entries.filter((e) => isNewer(e.version) && compareVersions(e.version, latest) <= 0)),
    emptyText: `No release notes for ${latest} yet.`,
    extra: note,
    // Update and Skip (until tomorrow's check) where the app can install it;
    // OK alone where it cannot.
    buttons: canInstall ? [{ text: 'Update', keep: true, action: installUpdate }, { text: 'Skip' }] : [{ text: 'OK' }]
  });
  dialog.draw = () => {
    const newer = isNewer(updateState.latest);
    // Read again before the install, the listing can name another one.
    if (newer && updateState.latest !== latest) {
      latest = updateState.latest;
      win.setSubtitle(versions());
      note.textContent = computerInstallText(latest, homebrew);
    }
    win.setStatus(install.text || (newer ? '' : describeUpdateState(updateState)));
    note.style.display = homebrew === 'yes' && ipk && !install.failed ? 'none' : 'block';
  };
  dialog.draw();
  // The day begins as it closes: one left open over the night would come back at once.
  dialog.closed = () => keep({ notified: latest, notifiedAt: Date.now() });
  dialog.closed();
}

// ---- the rows in the settings ---------------------------------------------

/**
 * The rows of the settings screen's App topic that are about the app itself:
 * { name, value(), more(), run() } each (settings-panel.js). `changed` is
 * called when one of them has something new to show.
 */
export function aboutRows(changed) {
  // null until the TV answers whether the Homebrew Channel is there.
  let homebrew = null;
  const newer = () => updateState.status === 'done' && isNewer(updateState.latest);
  const canInstall = () => newer() && !!updateState.ipk && canReachInstaller(homebrew || 'unknown');
  stateListeners.push(changed);
  detectHomebrew((answer) => {
    homebrew = answer;
    changed();
  });
  // Without the service bridge (webOS 25) the app cannot start the browser.
  const canOpenBrowser = typeof window.PalmServiceBridge === 'function';
  const page = (name, url) => ({
    name,
    value: () => (canOpenBrowser ? 'Open in browser' : 'Scan the code'),
    run: canOpenBrowser ? () => openInBrowser('https://' + url) : null
  });
  return {
    '@update': {
      name: 'App version',
      value: () => (canInstall() ? 'Install ' + updateState.latest : 'Check now'),
      more() {
        // The computer note waits for the answer: which one is right depends
        // on it, and a TV with the Homebrew Channel needs none. After a
        // failed install: the general one until the answer.
        const known = homebrew || (install.failed ? 'unknown' : null);
        const note = newer() && known && (known !== 'yes' || install.failed || !updateState.ipk) ? computerInstallText(updateState.latest, known) : '';
        return [`You have ${VERSION_LABEL}.`, install.text || describeUpdateState(updateState), note].filter(Boolean).join(' ');
      },
      run() {
        if (canInstall()) {
          installUpdate();
          return;
        }
        if (!install.running) setInstall(''); // how the last one ended makes room for the answer
        checkForUpdates();
      }
    },
    '@kofi': page('Support on Ko-fi', SUPPORT_URL),
    '@github': page('Project on GitHub', PROJECT_URL)
  };
}

// ---- What's New -----------------------------------------------------------

/**
 * On the first start after an update, opens a window with the release notes
 * of the installed version, once the app is on a browse page
 * (not the account picker, a video or a Short).
 */
function whatsNewAfterUpdate() {
  if (!INSTALLED) return;
  let seen;
  let existingUser;
  try {
    seen = window.localStorage.getItem(SEEN_KEY);
    // Versions before this one stored no seen version: settings of their own
    // mean an update from one of them, not a first install.
    existingUser = !!window.localStorage.getItem(CONFIG_KEY);
  } catch { return; }
  const remember = () => {
    try { window.localStorage.setItem(SEEN_KEY, INSTALLED); } catch { /* shown again next time */ }
  };
  const updated = seen ? compareVersions(INSTALLED, seen) > 0 : existingUser;
  if (!updated || !configRead('showWhatsNew')) {
    remember();
    return;
  }
  // The installed version's notes only.
  const since = (e) => e.version === INSTALLED;
  // Seen only once it opens: a long stay on "Who's watching" outlasts the wait,
  // and the window then comes on the next start.
  setTimeout(() => whenIdle(WHATS_NEW_WAIT_MS, () => {
    remember();
    openDialog({
      title: `What's new in ${INSTALLED}`,
      subtitle: seen ? `Updated from ${seen}` : '',
      notes: loadChangelog().then((entries) => entries.filter(since)),
      emptyText: `No release notes for ${INSTALLED}.`,
      buttons: [{ text: 'OK' }]
    });
  }), 3000);
}

export function initAbout() {
  let timer = setTimeout(dailyCheck, LAUNCH_DELAY_MS);
  // The TV can keep the app in the background for days, also while it is off itself.
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(dailyCheck, BACK_DELAY_MS);
  });
  configAddChangeListener('checkForUpdates', (evt) => {
    if (evt.detail.newValue) {
      checkForUpdates();
      return;
    }
    checks++;
    dropOffer();
    setUpdateState({ status: 'off', latest: null });
  });
  whatsNewAfterUpdate();
}
