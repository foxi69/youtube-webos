// Fancy "font" names and titles (𝐁𝐨𝐥𝐝, 𝓢𝓬𝓻𝓲𝓹𝓽, 𝕯𝖔𝖚𝖇𝖑𝖊...) are
// Mathematical Alphanumeric Symbols (U+1D400-1D7FF), which no webOS font has, so they
// show as empty boxes. Each is replaced by its plain letter or digit (its NFKC form:
// 𝐁 -> B).
//
// Only this block is touched: a whole-string NFKC would also rewrite ligatures,
// full-width letters and the like that do render. Its characters are all surrogate
// pairs led by U+D835, so one indexOf passes over plain text.

const LEAD = '\uD835';
const MATH_CHAR_RE = /\uD835[\uDC00-\uDFFF]/g;
const canNormalize = typeof String.prototype.normalize === 'function';

const toPlain = (ch) => {
  const plain = ch.normalize('NFKC');
  // A reserved code point (there are a few holes in the block) stays as is.
  return plain.length && plain !== ch ? plain : ch;
};

function fixTextNode(node) {
  const text = node.data;
  if (text.indexOf(LEAD) === -1) return;
  const fixed = text.replace(MATH_CHAR_RE, toPlain);
  if (fixed !== text) node.data = fixed;
}

function fixSubtree(root) {
  if (root.nodeType === 3) { fixTextNode(root); return; }
  if (root.nodeType !== 1 || (root.textContent || '').indexOf(LEAD) === -1) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
  let node;
  while ((node = walker.nextNode())) fixTextNode(node);
}

/**
 * True on webOS 3 and 4, where Noto Sans Math (emoji-font.js) draws these
 * characters, so nothing is replaced. The class is set after this module has
 * started.
 */
const mathFontActive = () => document.documentElement.classList.contains('foxtended-legacy-emoji');

function onMutations(records, observer) {
  if (mathFontActive()) {
    // For good: no change of the page need wake this again.
    observer.disconnect();
    return;
  }
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (rec.type === 'characterData') {
      fixTextNode(rec.target);
      continue;
    }
    const added = rec.addedNodes;
    for (let j = 0; j < added.length; j++) fixSubtree(added[j]);
  }
}

export function initMathLetters() {
  if (!canNormalize || typeof MutationObserver === 'undefined') return;
  const start = () => {
    if (!mathFontActive()) fixSubtree(document.body);
    new MutationObserver(onMutations).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });
  };
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
}
