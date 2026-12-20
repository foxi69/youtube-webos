import twemoji from '@twemoji/api';
import { getWebOSVersion } from './webos-utils.js';
import { configRead, configAddChangeListener } from './config.js';
import './emoji-font.css';

const DEBUG_EMOJI_DOM = false;

const WRAPPED_EMOJI_RE = /\u200B([^\u200C]+)\u200C/; 
const HAS_WRAPPED_EMOJI_RE = /\u200B[^\u200C]+\u200C/;
// Only process text nodes inside elements where emojis actually render
const ALLOWED_EMOJI_TAGS = new Set([
  'YT-FORMATTED-STRING', 'YT-CORE-ATTRIBUTED-STRING', 'SPAN', 'DIV', 'H1', 'H2', 'H3'
]);

// Cache emoji -> token list, not an HTML string. Tokens are plain data, so
// rendering is createElement + createTextNode with no HTML parser in the loop:
// nothing that arrived in a video title can become markup.
const parsedTextCache = new Map();
const MAX_CACHE_SIZE = 500;

const textNodesToProcess = new Set();
// A title's text node -> what drawing its emoji left: its own text, and the
// text nodes and images put after it. YouTube writes the next title into the
// same text node, and knows nothing of those.
const drawn = new WeakMap();

let frameId = null;
let isParsing = false;

const twemojiOptions = {
  callback: function(icon) {
    return `https://cdnjs.cloudflare.com/ajax/libs/twemoji/16.0.1/72x72/${icon}.png`;
  }
};

/** @returns {Array<{text?: string, src?: string, alt?: string, cls?: string}>} */
function tokenizeEmoji(cleanEmoji) {
  const scratch = document.createElement('span');
  scratch.textContent = cleanEmoji;       // textContent, never innerHTML
  twemoji.parse(scratch, twemojiOptions); // element form: DOM APIs, no HTML

  const tokens = [];
  const kids = scratch.childNodes;
  for (let i = 0; i < kids.length; i++) {
    const n = kids[i];
    if (n.nodeType === 1 && n.tagName === 'IMG') {
      tokens.push({
        src: n.getAttribute('src'),
        alt: n.getAttribute('alt') || '',
        cls: n.className || 'emoji'
      });
    } else if (n.nodeValue) {
      tokens.push({ text: n.nodeValue });
    }
  }
  return tokens;
}

function renderTokens(target, tokens) {
  target.textContent = ''; // clears children without touching innerHTML
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.text !== undefined) {
      target.appendChild(document.createTextNode(t.text));
      continue;
    }

    const img = document.createElement('img');
    img.className = t.cls;
    img.draggable = false;
    img.src = t.src;
    img.alt = t.alt;
    target.appendChild(img);

    // Hidden-text twin, so the emoji stays readable to search and a11y.
    const hidden = document.createElement('span');
    hidden.className = 'twemoji-hidden-text';
    hidden.appendChild(document.createTextNode('\u200B' + t.alt + '\u200C'));
    target.appendChild(hidden);
  }
}

// Our own output: a wrapper already done, or the hidden-text twin inside it,
// whose text is the wrapped emoji again. A tile YouTube puts back is scanned
// whole, and without this each pass nested another image in the twin.
function isGenerated(el) {
  const cls = el.classList;
  return cls.contains('twemoji-injected') || cls.contains('twemoji-hidden-text');
}

function queueTextNode(node) {
  const val = node.nodeValue;
  const before = drawn.get(node);
  // Drawn and not rewritten: our own change of it, a symbol left as text included.
  if (before ? before.text === val : !val || !HAS_WRAPPED_EMOJI_RE.test(val)) return;

  const parent = node.parentElement;
  if (!parent || isGenerated(parent) || !ALLOWED_EMOJI_TAGS.has(parent.tagName)) return;

  textNodesToProcess.add(node);
}

function processQueue() {
  isParsing = true;
  for (const textNode of textNodesToProcess) {
    processTextNode(textNode);
  }
  textNodesToProcess.clear();
  isParsing = false;
  frameId = null;
}

function processTextNode(textNode) {
  if (!textNode.parentNode) return;

  const parent = textNode.parentNode;
  if (parent.nodeType === 1 && isGenerated(parent)) return;

  const before = drawn.get(textNode);
  if (before) {
    for (const node of before.added) if (node.parentNode === parent) parent.removeChild(node);
    drawn.delete(textNode);
  }

  const added = [];
  let currentNode = textNode;
  let match = WRAPPED_EMOJI_RE.exec(currentNode.nodeValue || '');

  while (match) {
    const startIndex = match.index;
    const emojiLength = match[0].length;
    const cleanEmoji = match[1]; 

    if (startIndex > 0) {
      currentNode = currentNode.splitText(startIndex);
      added.push(currentNode);
    }

    let nextNode = null;
    if (currentNode.nodeValue.length > emojiLength) {
      nextNode = currentNode.splitText(emojiLength);
      added.push(nextNode);
    }
    
    let tokens = parsedTextCache.get(cleanEmoji);
    if (!tokens) {
      tokens = tokenizeEmoji(cleanEmoji);
      parsedTextCache.set(cleanEmoji, tokens);
      if (parsedTextCache.size > MAX_CACHE_SIZE) {
          // Trim oldest half rather than .clear() — Map iteration is insertion
          // order, so dropping the first 250 keeps the most-recently-parsed
          // emojis hot for the page the user is actually scrolling.
          const keysIter = parsedTextCache.keys();
          const trimCount = MAX_CACHE_SIZE >> 1;
          for (let i = 0; i < trimCount; i++) {
              parsedTextCache.delete(keysIter.next().value);
          }
      }
    }

    // "twemoji changed something" == "at least one img token".
    let hasEmojiImg = false;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].src !== undefined) { hasEmojiImg = true; break; }
    }

    if (hasEmojiImg) {
      currentNode.nodeValue = '';

      const span = document.createElement('emoji-render');
      span.className = 'twemoji-injected';
      renderTokens(span, tokens);

      parent.insertBefore(span, currentNode.nextSibling);
      added.push(span);
      if (DEBUG_EMOJI_DOM) console.log('[Emoji-DOM-Debug] Injected new emoji-render span for:', cleanEmoji);
    }

    if (nextNode && HAS_WRAPPED_EMOJI_RE.test(nextNode.nodeValue || '')) {
      currentNode = nextNode;
      match = WRAPPED_EMOJI_RE.exec(currentNode.nodeValue || '');
    } else {
      break;
    }
  }

  if (added.length) drawn.set(textNode, { text: textNode.nodeValue, added });
}

// Any added element is scanned, whatever its own tag: YouTube adds a tile
// or a row whole, with the titles inside. queueTextNode keeps only text
// whose own parent is an element emoji are drawn in.
function scanElement(el) {
    const textContent = el.textContent;
    if (!textContent || !HAS_WRAPPED_EMOJI_RE.test(textContent)) return;
    try {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null, false);
        let tNode;
        let queuedCount = 0;
        while ((tNode = walker.nextNode())) {
            queueTextNode(tNode);
            queuedCount++;
        }
        if (DEBUG_EMOJI_DOM && queuedCount > 0) {
            console.log(`[Emoji-DOM-Debug] Found and queued ${queuedCount} text nodes in element:`, el.tagName);
        }
    } catch (err) {
        if (DEBUG_EMOJI_DOM) console.error('[Emoji-DOM-Debug] TreeWalker error:', err);
    }
}

const emojiObs = new MutationObserver((mutations) => {
  if (isParsing) return;

  for (let i = 0; i < mutations.length; i++) {
    const mut = mutations[i];

    if (mut.type === 'characterData') {
      queueTextNode(mut.target);
    } else if (mut.type === 'childList') {
      const addedNodes = mut.addedNodes;
      for (let j = 0; j < addedNodes.length; j++) {
        const node = addedNodes[j];
        
        if (node.nodeType === Node.TEXT_NODE) {
          queueTextNode(node);
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          if (node.classList?.contains('twemoji-injected')) continue;
          scanElement(node);
        }
      }
    }
  }

  if (textNodesToProcess.size > 0 && frameId === null) {
    frameId = window.requestAnimationFrame(processQueue);
  }
});

let isObserving = false;

function manageObserverState() {
    // Only turn on if fixing is requested AND we're actively watching content
    const shouldObserve = configRead('enableLegacyEmojiFix');
    
    if (shouldObserve && !isObserving) {
        emojiObs.observe(document.body, {
            childList: true,
            subtree: true,
            characterData: true
        });
        scanElement(document.body);
        if (textNodesToProcess.size > 0 && frameId === null) {
            frameId = window.requestAnimationFrame(processQueue);
        }
        isObserving = true;
        if (DEBUG_EMOJI_DOM) console.log('[Emoji-Debug] Legacy Emoji fix enabled.');
    } else if (!shouldObserve && isObserving) {
        emojiObs.disconnect();
        textNodesToProcess.clear();
        parsedTextCache.clear();
        isObserving = false;
        if (DEBUG_EMOJI_DOM) console.log('[Emoji-Debug] Legacy Emoji fix disabled.');
    }
}

if (document.characterSet === 'UTF-8' && getWebOSVersion() <= 4) {
  // Rules for the legacy font + emoji-render styling live in emoji-font.css
  // (already imported above) and are gated by html.foxtended-legacy-emoji so they
  // only apply on legacy webOS where this module actually loads.
  document.documentElement.classList.add('foxtended-legacy-emoji');

  // The Noto fonts the rules in emoji-font.css fall back to. A <link>, not an
  // @import in that file: styles.js joins every stylesheet of the bundle into
  // one <style>, where an @import that is not first is ignored.
  const notoFonts = document.createElement('link');
  notoFonts.rel = 'stylesheet';
  notoFonts.href = 'https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic&family=Noto+Sans+Math&display=swap';
  (document.head || document.documentElement).appendChild(notoFonts);

  // Hook into configurations
  manageObserverState();
  configAddChangeListener('enableLegacyEmojiFix', manageObserverState);
  
  // Pause scanning immediately on heavy nav states
  window.addEventListener('foxtended-page-update', (e) => {
    if (e.detail.isAccountSelector && isObserving) {
       textNodesToProcess.clear(); // Flush queue on big UI transitions
    }
  });
}