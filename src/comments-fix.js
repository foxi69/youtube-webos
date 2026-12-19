/**
 * Comments panel fix - https://github.com/NicholasBly/youtube-webos/issues/188
 *
 * Bug (YouTube-side, also happens on the stock app, started late Sept 2026):
 * pressing Back on the comments panel adds a "closing" class to
 * <ytlr-animated-overlay> (currently `frHKed`). YouTube's CSS for that class
 * collapses the panel contents to 0x0 immediately, but the comment list stays
 * mounted for ~350ms while the close animation runs. The list watches its rows
 * with a ResizeObserver, so it records every row as 0 tall and saves that into
 * the per-video list state. Reopening restores that state: all rows stack at
 * the top with height 0 and arrow-key navigation gets stuck.
 *
 * The same thing happens to the Description panel (it uses the same overlay),
 * which is what the old virtual-list layout override in return-dislike.js was
 * working around. With this fix in place that override is no longer needed
 * and was removed (it stacked rows in DOM order, which YouTube shuffles).
 *
 * Fix: for every YouTube CSS rule tied to the closing classes that hides or
 * zero-sizes something, add an override that keeps the element laid out but
 * invisible. The panel looks the same while it closes, the ResizeObserver
 * never sees 0, and the saved state keeps the real heights.
 *
 * The closing class is ALSO briefly present while a panel opens, and the
 * Description panel's rows are built and measured during that moment - so the
 * override has to be in place before the first panel ever opens. The rules are
 * found by scanning the stylesheets at startup (retrying every second until
 * YouTube's CSS has loaded), with a scan on panel focus as a backstop. A broad
 * fallback is used until the real rule is found.
 *
 * NOTE: `frHKed`, `xmQAdc` and `AmQJbe` are YouTube's obfuscated class names
 * and may change in a future YouTube update.
 */

const CLOSE_CLASSES = ['frHKed', 'xmQAdc'];
const FALLBACK_CSS =
  'ytlr-animated-overlay.frHKed .AmQJbe, ytlr-animated-overlay.frHKed .AmQJbe * { display: revert !important; }';
const MAX_SCANS = 3;           // focus-triggered scans
const STARTUP_RETRY_MS = 1000;
const STARTUP_MAX_TRIES = 30;  // ~30s for YouTube's stylesheets to show up

let styleEl = null;
let foundRules = false;
let scans = 0;

function collectRules() {
  const res = [];
  const walk = (list) => {
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (r.selectorText) res.push(r);
      else if (r.cssRules) walk(r.cssRules); // @media / @supports
    }
  };
  const sheets = document.styleSheets;
  for (let i = 0; i < sheets.length; i++) {
    try { walk(sheets[i].cssRules); } catch { /* cross-origin sheet */ }
  }
  const adopted = document.adoptedStyleSheets;
  if (adopted) {
    for (let i = 0; i < adopted.length; i++) {
      try { walk(adopted[i].cssRules); } catch { /* ignore */ }
    }
  }
  return res;
}

// CSS whitespace only: U+00A0 and the like can be part of a name.
function cssTrim(text) {
  return text.replace(/^[ \t\n\f\r]+|[ \t\n\f\r]+$/g, '');
}

// Any zero length, as declared (0, 0px, 0em, 0.0vh...).
function isZero(v) {
  return /^[+-]?(?:0+(?:\.0*)?|\.0+)(?:[a-z]+|%)?$/i.test(cssTrim(String(v || '')));
}

// A closing class as a whole class name (.frHKed, not .frHKed-extra, and not
// the escaped dot of .other\.frHKed), outside quoted values. No lookbehind:
// Chrome 38.
const CLOSE_CLASS_RES = CLOSE_CLASSES.map((name) => new RegExp('(?:^|[^\\\\])(?:\\\\\\\\)*\\.' + name + '(?![\\w\\-\\\\\\u0080-\\uffff])'));
// An escape outside a quoted value is matched first and kept: an escaped
// quote (\" in a class name, as CSSOM serializes one) starts no value.
const QUOTED_RE = /\\[\s\S]|"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'/g;
// A closing class inside :not() selects the element without it: the body of
// each :not() is left out (quoted values are masked already, an escaped
// bracket is part of a name).
// Inside an odd number of :not() the text is left out, inside an even number
// (:not(:not(.frHKed)) selects the class) it is kept.
function withoutNot(sel, negated = false) {
  let out = '';
  for (let i = 0; i < sel.length; i++) {
    if (sel[i] === '\\') {
      if (!negated) out += sel.slice(i, i + 2);
      i++;
    } else if (sel.slice(i, i + 5).toLowerCase() === ':not(') {
      const from = i + 5;
      let depth = 1;
      i = from;
      while (i < sel.length && depth) {
        if (sel[i] === '\\') i++;
        else if (sel[i] === '(') depth++;
        else if (sel[i] === ')') depth--;
        i++;
      }
      out += ':not(' + withoutNot(sel.slice(from, depth ? i : i - 1), !negated) + ')';
      i--;
    } else if (!negated) {
      out += sel[i];
    }
  }
  return out;
}
function namesCloseClass(sel) {
  const bare = withoutNot(sel.replace(QUOTED_RE, (m) => (m[0] === '\\' ? m : '""')));
  return CLOSE_CLASS_RES.some((re) => re.test(bare));
}

// Only what the rule collapses is undone: the element keeps every other value
// it has (.AmQJbe has an inline width that a blanket `width: auto !important`
// would beat).
function collapsedOverrides(s) {
  const out = [];
  if (s.display === 'none') out.push('display: block');
  if (isZero(s.height)) out.push('height: auto');
  if (isZero(s.width)) out.push('width: auto');
  if (isZero(s.maxHeight)) out.push('max-height: none');
  return out;
}

// A selector list split on its top-level commas (not those inside :is(),
// [attr] or a quoted value, whose brackets do not count either, nor an
// escaped one, which is part of a name).
function splitSelectorList(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') i++;
    else if (quote) {
      if (ch === quote) quote = '';
    }
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(cssTrim(text.slice(start, i)));
      start = i + 1;
    }
  }
  parts.push(cssTrim(text.slice(start)));
  return parts.filter(Boolean);
}

// A minified sheet merges rules with the same body into one selector list, so
// only the selectors of a list that name a closing class are overridden: the
// whole list would keep unrelated classes (.zylon-hidden) laid out.
function findCollapsingRules() {
  const rules = collectRules();
  const found = [];
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (!namesCloseClass(r.selectorText)) continue;
    const overrides = collapsedOverrides(r.style);
    if (!overrides.length) continue;
    const parts = splitSelectorList(r.selectorText);
    for (let k = 0; k < parts.length; k++) {
      if (namesCloseClass(parts[k])) found.push({ selector: parts[k], overrides });
    }
  }
  return found;
}

function applyFix(fromStartup) {
  if (foundRules) return;
  if (!fromStartup) {
    if (scans >= MAX_SCANS) return;
    scans++;
  }

  const found = findCollapsingRules();
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'foxtended-comments-close-fix';
    (document.head || document.documentElement).appendChild(styleEl);
  }

  if (found.length) {
    foundRules = true;
    styleEl.textContent = found.map((r) =>
      r.selector + ' { ' + r.overrides.concat('visibility: hidden').map((d) => d + ' !important;').join(' ') + ' }'
    ).join('\n');
    console.info('[CommentsFix] Close-collapse override applied to: ' + found.map((r) => r.selector).join(' , '));
  } else {
    styleEl.textContent = FALLBACK_CSS;
    if (!fromStartup) console.info('[CommentsFix] No collapsing close rule found (scan ' + scans + '/' + MAX_SCANS + '), using fallback');
  }
}

// Run when focus first lands inside any side panel (comments, description,
// etc.). They all share the same overlay + closing class, and a panel always
// opens before it can close, so the override is in place before it's needed.
const PANEL_SELECTOR = '.AmQJbe, ytlr-engagement-panel-section-list-renderer';
function onFocusIn(e) {
  if (foundRules || scans >= MAX_SCANS) {
    document.removeEventListener('focusin', onFocusIn, true);
    return;
  }
  const t = e.target;
  if (!t || !t.closest) return;
  if (t.closest(PANEL_SELECTOR)) applyFix();
}

let startupTries = 0;
function startupScan() {
  applyFix(true);
  if (!foundRules && ++startupTries < STARTUP_MAX_TRIES) setTimeout(startupScan, STARTUP_RETRY_MS);
}

if (typeof document !== 'undefined') {
  document.addEventListener('focusin', onFocusIn, true);
  startupScan();
}
