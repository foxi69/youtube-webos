/**
 * Keeps the comments and Description panels from opening broken. Back gives
 * <ytlr-animated-overlay> a closing class, and YouTube's CSS for it makes the
 * contents 0x0 while the list is still mounted, so the list saves every row as
 * 0 tall for the next time. Every rule of a closing class that hides or
 * zero-sizes something gets an override that keeps the element laid out but
 * invisible.
 *
 * The closing class is also there for a moment while a panel opens, so the
 * stylesheets are scanned at startup, before the first one opens, and again on
 * focus in a panel. FALLBACK_CSS stands in until the rule is found.
 *
 * `frHKed`, `xmQAdc` and `AmQJbe` are YouTube's obfuscated class names and may
 * change.
 */

const CLOSE_CLASSES = ['frHKed', 'xmQAdc'];
const FALLBACK_CSS =
  'ytlr-animated-overlay.frHKed .AmQJbe, ytlr-animated-overlay.frHKed .AmQJbe * { display: revert !important; }';
const MAX_SCANS = 3; // focus-triggered scans
const STARTUP_RETRY_MS = 1000;
const STARTUP_MAX_TRIES = 30; // ~30s for YouTube's stylesheets to show up

let styleEl = null;
let foundRules = false;
let scans = 0;

// The sheets the scans at the start have read, with the number of rules each had,
// so a retry reads only those that are new.
const readSheets = new WeakMap();

// A rule that was read stays in memory for as long as its sheet does. So a scan at the
// start reads a <style> from its text, and YouTube's one <link> only after this many
// tries without a rule.
const FILE_TRIES = 10;

/** The style rules that name a closing class; `newOnly` leaves out the sheets read before. */
function collectRules(newOnly) {
  const res = [];
  const walk = (list) => {
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      const selector = r.selectorText;
      if (selector) {
        if (namesCloseClass(selector)) res.push(r);
      } else if (r.cssRules) walk(r.cssRules); // @media / @supports
    }
  };
  const read = (sheet) => {
    try {
      const rules = sheet.cssRules;
      if (newOnly && rules) {
        if (readSheets.get(sheet) === rules.length) return;
        // One that has grown since is read rule by rule: its text does not show it.
        if (!readSheets.has(sheet)) {
          const owner = sheet.ownerNode;
          const tag = owner && owner.nodeName;
          if (tag === 'LINK' && startupTries < FILE_TRIES) return;
          const told = tag === 'STYLE' && rulesInText(owner.textContent);
          if (told) {
            for (let i = 0; i < told.length; i++) if (namesCloseClass(told[i].selectorText)) res.push(told[i]);
            readSheets.set(sheet, rules.length);
            return;
          }
        }
      }
      walk(rules);
      if (rules) readSheets.set(sheet, rules.length);
    } catch { /* cross-origin sheet */ }
  };
  const sheets = document.styleSheets;
  for (let i = 0; i < sheets.length; i++) read(sheets[i]);
  const adopted = document.adoptedStyleSheets;
  if (adopted) {
    for (let i = 0; i < adopted.length; i++) read(adopted[i]);
  }
  return res;
}

// A rule that every engine reads the same: only names and combinators in its
// selector (webOS 3 drops a rule with :has()), and no quoted value, escape or
// comment.
const PLAIN_RULE_RE = /^([\w\-\s.#*>+~,\u0080-\uffff]+)\{([^{}"'\\/]*)$/;

/**
 * The rules in a sheet's text that have the text of a closing class, or null when the
 * sheet itself has to be asked: it has no text (its rules were put in one by one), or
 * such a rule is not plain or stands in a block (an engine drops the block of an
 * at-rule it does not know, and a nested rule says nothing without its parent).
 */
function rulesInText(text) {
  if (!text) return null;
  const res = [];
  const re = new RegExp(CLOSE_TEXT_RE.source, 'g');
  let hit;
  let counted = 0;
  let open = 0;
  while ((hit = re.exec(text))) {
    const from = Math.max(text.lastIndexOf('{', hit.index), text.lastIndexOf('}', hit.index)) + 1;
    const to = text.indexOf('}', hit.index);
    const plain = to !== -1 && PLAIN_RULE_RE.exec(text.slice(from, to));
    const before = text.slice(counted, from);
    open += before.split('{').length - before.split('}').length;
    counted = from;
    // The last one: the brace before the rule is in a comment, so the rule may be too.
    if (!plain || open || text.lastIndexOf('/*', from) > text.lastIndexOf('*/', from)) return null;
    const { style } = document.createElement('i');
    style.cssText = plain[2];
    res.push({ selectorText: cssTrim(plain[1]), style });
    re.lastIndex = to;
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

// A closing class as a whole name: not .frHKed-extra, nor the escaped dot of
// .other\.frHKed. No lookbehind: webOS 3 has none.
const CLOSE_CLASS_RES = CLOSE_CLASSES.map((name) => new RegExp('(?:^|[^\\\\])(?:\\\\\\\\)*\\.' + name + '(?![\\w\\-\\\\\\u0080-\\uffff])'));
// An escape outside a quoted value is matched first and kept: an escaped
// quote (\" in a class name, as CSSOM serializes one) starts no value.
const QUOTED_RE = /\\[\s\S]|"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'/g;
// The selector without what stands inside :not(), which selects the elements
// that do not have the class; inside two of them (:not(:not(.frHKed))) it is
// kept. Quoted values are masked already, and an escaped bracket is part of a
// name.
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
// A quick look first: next to no rule has the text of a closing class.
const CLOSE_TEXT_RE = new RegExp('\\.(?:' + CLOSE_CLASSES.join('|') + ')');
function namesCloseClass(sel) {
  if (!CLOSE_TEXT_RE.test(sel)) return false;
  const bare = withoutNot(sel.replace(QUOTED_RE, (m) => (m[0] === '\\' ? m : '""')));
  return CLOSE_CLASS_RES.some((re) => re.test(bare));
}

// Only what the rule collapses is undone, so the element keeps every other
// value it has (.AmQJbe has an inline width).
function collapsedOverrides(s) {
  const out = [];
  if (s.display === 'none') out.push('display: block');
  if (isZero(s.height)) out.push('height: auto');
  if (isZero(s.width)) out.push('width: auto');
  if (isZero(s.maxHeight)) out.push('max-height: none');
  return out;
}

// Splits a selector list on its top-level commas: not those inside :is(),
// [attr] or a quoted value, nor an escaped one.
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

// Only the selectors of a list that name a closing class are overridden:
// YouTube's minified CSS puts unrelated classes (.zylon-hidden) in the same
// list.
function findCollapsingRules(newOnly) {
  const rules = collectRules(newOnly);
  const found = [];
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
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

  // Focus in a panel, three times at most, reads every sheet again.
  const found = findCollapsingRules(fromStartup);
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

// Scans when the focus lands in a side panel: they all share the overlay and
// its closing class, and a panel opens before it closes.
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
