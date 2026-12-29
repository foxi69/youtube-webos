/**
 * Chrome 38 (webOS 3): removes the JS built-ins and DOM APIs Chromium 38 does
 * not ship, so a bundle that uses one without a polyfill throws. The list is
 * from caniuse and MDN's browser-compat-data: "first Chrome version" above 38.
 */
function applyChrome38Downgrade(win) {
  const del = [];
  const rm = (obj, prop, label) => {
    if (obj && prop in obj) {
      try { delete obj[prop]; del.push(label); } catch { /* non-configurable */ }
    }
  };

  // --- Statics added after Chrome 38 ---
  rm(win.Object, 'assign', 'Object.assign'); // Chrome 45
  rm(win.Object, 'entries', 'Object.entries'); // Chrome 54
  rm(win.Object, 'values', 'Object.values'); // Chrome 54
  rm(win.Object, 'fromEntries', 'Object.fromEntries'); // Chrome 73
  rm(win.Object, 'getOwnPropertyDescriptors', 'Object.getOwnPropertyDescriptors'); // 54
  rm(win.Object, 'hasOwn', 'Object.hasOwn'); // Chrome 93
  rm(win.Array, 'from', 'Array.from'); // Chrome 45
  rm(win.Array, 'of', 'Array.of'); // Chrome 45
  rm(win.String, 'raw', 'String.raw'); // Chrome 41

  // --- Array.prototype ---
  rm(win.Array.prototype, 'find', 'Array#find'); // Chrome 45
  rm(win.Array.prototype, 'findIndex', 'Array#findIndex');// Chrome 45
  rm(win.Array.prototype, 'includes', 'Array#includes'); // Chrome 47
  rm(win.Array.prototype, 'flat', 'Array#flat'); // Chrome 69
  rm(win.Array.prototype, 'flatMap', 'Array#flatMap'); // Chrome 69
  rm(win.Array.prototype, 'at', 'Array#at'); // Chrome 92

  // --- String.prototype ---
  rm(win.String.prototype, 'startsWith', 'String#startsWith'); // Chrome 41
  rm(win.String.prototype, 'endsWith', 'String#endsWith'); // Chrome 41
  rm(win.String.prototype, 'includes', 'String#includes'); // Chrome 41
  rm(win.String.prototype, 'repeat', 'String#repeat'); // Chrome 41
  rm(win.String.prototype, 'padStart', 'String#padStart'); // Chrome 57
  rm(win.String.prototype, 'padEnd', 'String#padEnd'); // Chrome 57
  rm(win.String.prototype, 'trimStart', 'String#trimStart'); // Chrome 66
  rm(win.String.prototype, 'trimEnd', 'String#trimEnd'); // Chrome 66
  rm(win.String.prototype, 'matchAll', 'String#matchAll'); // Chrome 73
  rm(win.String.prototype, 'replaceAll', 'String#replaceAll'); // Chrome 85
  rm(win.String.prototype, 'at', 'String#at'); // Chrome 92

  // --- Promise combinators after 38 (base Promise exists in Chrome 32) ---
  rm(win.Promise, 'allSettled', 'Promise.allSettled'); // Chrome 76
  rm(win.Promise, 'any', 'Promise.any'); // Chrome 85
  rm(win.Promise.prototype, 'finally', 'Promise#finally');// Chrome 63

  // --- Object/other ---
  rm(win, 'globalThis', 'globalThis'); // Chrome 71
  rm(win, 'queueMicrotask', 'queueMicrotask'); // Chrome 71
  rm(win, 'BigInt', 'BigInt'); // Chrome 67
  rm(win, 'Proxy', 'Proxy'); // Chrome 49
  rm(win, 'Reflect', 'Reflect'); // Chrome 49
  rm(win, 'AbortController', 'AbortController'); // Chrome 66
  rm(win, 'AbortSignal', 'AbortSignal'); // Chrome 66
  rm(win, 'IntersectionObserver', 'IntersectionObserver');// Chrome 51
  rm(win, 'ResizeObserver', 'ResizeObserver'); // Chrome 64
  rm(win, 'URLSearchParams', 'URLSearchParams'); // Chrome 49
  rm(win.URL && win.URL.prototype, 'searchParams', 'URL#searchParams'); // Chrome 51
  rm(win, 'fetch', 'fetch'); // Chrome 42
  rm(win, 'Headers', 'Headers'); rm(win, 'Request', 'Request'); rm(win, 'Response', 'Response');
  rm(win, 'CustomElementRegistry', 'CustomElementRegistry');
  rm(win, 'customElements', 'customElements'); // Chrome 54
  rm(win.Element.prototype, 'closest', 'Element#closest');// Chrome 41
  rm(win.Element.prototype, 'matches', 'Element#matches');// Chrome 34 (prefixed <34)
  rm(win.Element.prototype, 'append', 'Element#append'); // Chrome 54
  rm(win.Element.prototype, 'toggleAttribute', 'Element#toggleAttribute');
  rm(win.Node.prototype, 'isConnected', 'Node#isConnected'); // Chrome 51
  rm(win.DOMTokenList && win.DOMTokenList.prototype, 'replace', 'DOMTokenList#replace');
  if (win.Symbol) { rm(win.Symbol, 'asyncIterator', 'Symbol.asyncIterator'); rm(win.Symbol, 'dispose', 'Symbol.dispose'); }

  // --- DOM collections are NOT iterable on Chromium 38 ---
  // NodeList, HTMLCollection and DOMTokenList have Symbol.iterator only from
  // Chrome 51 on; in jsdom all three have it.
  if (win.Symbol && win.Symbol.iterator) {
    for (const ctor of ['NodeList', 'HTMLCollection', 'DOMTokenList', 'DOMStringList',
      'FileList', 'NamedNodeMap', 'CSSRuleList', 'StyleSheetList']) {
      const C = win[ctor];
      if (C && C.prototype && C.prototype[win.Symbol.iterator]) {
        try { delete C.prototype[win.Symbol.iterator]; del.push(ctor + '[Symbol.iterator]'); }
        catch { /* non-configurable */ }
      }
      // forEach on NodeList is Chrome 51 too; HTMLCollection never had one.
      if (C && C.prototype && C.prototype.forEach) {
        try { delete C.prototype.forEach; del.push(ctor + '#forEach'); } catch { /* */ }
      }
      if (C && C.prototype && C.prototype.entries) {
        try { delete C.prototype.entries; delete C.prototype.keys; delete C.prototype.values; } catch { /* */ }
      }
    }
  }

  // `new EventTarget()` works from Chrome 64 on: before, it throws "Illegal
  // constructor" and custom-event-target.ts falls back to its stand-in.
  if (win.EventTarget) {
    const proto = win.EventTarget.prototype;
    const Illegal = function EventTarget() { throw new win.TypeError('Illegal constructor'); };
    Illegal.prototype = proto;
    win.EventTarget = Illegal;
    del.push('new EventTarget()');
  }
  // The RegExp u flag is Chrome 50, \p{...} in it Chrome 64: a pattern built at
  // runtime throws there, which is how formatter.js tells what the TV can run.
  const NativeRegExp = win.RegExp;
  const checkFlags = (args) => {
    if (/u/.test(String(args[1] || ''))) throw new win.SyntaxError("Invalid flags supplied to RegExp constructor '" + args[1] + "'");
  };
  win.RegExp = new Proxy(NativeRegExp, {
    construct(target, args) { checkFlags(args); return Reflect.construct(target, args); },
    apply(target, self, args) { checkFlags(args); return Reflect.apply(target, self, args); }
  });
  del.push('RegExp u flag');

  // The event constructors stay: Chrome 38 has all those the app uses.

  // Chrome 38 has Element#webkitMatchesSelector; restore it so polyfills.js can find it.
  if (!win.Element.prototype.matches) {
    win.Element.prototype.webkitMatchesSelector = function (sel) {
      const list = (this.ownerDocument || win.document).querySelectorAll(sel);
      for (let i = 0; i < list.length; i++) if (list[i] === this) return true;
      return false;
    };
  }
  return del;
}
module.exports = { applyChrome38Downgrade };

/**
 * Chrome 87 (webOS 22): removes the JS built-ins and DOM APIs Chromium 87 does
 * not ship, so a bundle that uses one without a polyfill throws. The list is
 * from MDN's browser-compat-data. Newer syntax stays: the build lowers it to
 * ES5.
 */
function applyChrome87Downgrade(win) {
  const del = [];
  const rm = (obj, prop, label) => {
    if (obj && prop in obj) {
      try { delete obj[prop]; if (!(prop in obj)) del.push(label); } catch { /* non-configurable */ }
    }
  };
  const A = win.Array.prototype;
  rm(A, 'at', 'Array#at'); // Chrome 92
  rm(A, 'findLast', 'Array#findLast'); // Chrome 97
  rm(A, 'findLastIndex', 'Array#findLastIndex'); // Chrome 97
  rm(A, 'toSorted', 'Array#toSorted'); // Chrome 110
  rm(A, 'toReversed', 'Array#toReversed'); // Chrome 110
  rm(A, 'toSpliced', 'Array#toSpliced'); // Chrome 110
  rm(A, 'with', 'Array#with'); // Chrome 110
  rm(win.Array, 'fromAsync', 'Array.fromAsync'); // Chrome 121
  rm(win.String.prototype, 'at', 'String#at'); // Chrome 92
  rm(win.String.prototype, 'isWellFormed', 'String#isWellFormed'); // Chrome 111
  rm(win.String.prototype, 'toWellFormed', 'String#toWellFormed'); // Chrome 111
  rm(win.Object, 'hasOwn', 'Object.hasOwn'); // Chrome 93
  rm(win.Object, 'groupBy', 'Object.groupBy'); // Chrome 117
  rm(win.Map, 'groupBy', 'Map.groupBy'); // Chrome 117
  rm(win.Promise, 'withResolvers', 'Promise.withResolvers'); // Chrome 119
  for (const m of ['union', 'intersection', 'difference', 'symmetricDifference', 'isSubsetOf', 'isSupersetOf', 'isDisjointFrom']) {
    rm(win.Set.prototype, m, 'Set#' + m); // Chrome 122
  }
  const typed = win.Uint8Array && Object.getPrototypeOf(win.Uint8Array.prototype);
  for (const m of ['at', 'findLast', 'findLastIndex', 'toSorted', 'toReversed', 'with']) {
    rm(typed, m, 'TypedArray#' + m); // Chrome 92-110
  }
  rm(win, 'structuredClone', 'structuredClone'); // Chrome 98
  if (win.AbortSignal) {
    rm(win.AbortSignal, 'timeout', 'AbortSignal.timeout'); // Chrome 103
    rm(win.AbortSignal, 'any', 'AbortSignal.any'); // Chrome 116
    rm(win.AbortSignal.prototype, 'throwIfAborted', 'AbortSignal#throwIfAborted'); // Chrome 100
  }
  // jsdom has it on Crypto.prototype, not on the instance.
  if (win.Crypto) rm(win.Crypto.prototype, 'randomUUID', 'crypto.randomUUID'); // Chrome 92
  if (win.crypto && typeof win.crypto.randomUUID !== 'undefined') throw new Error('crypto.randomUUID survived the Chrome 87 downgrade');
  rm(win.Element.prototype, 'checkVisibility', 'Element#checkVisibility'); // Chrome 105
  rm(win.HTMLElement.prototype, 'showPopover', 'HTMLElement#showPopover'); // Chrome 114
  return del;
}
module.exports.applyChrome87Downgrade = applyChrome87Downgrade;

/**
 * The TVs' user agents. setUserAgent() writes them into navigator.userAgent, as
 * jsdom 30 has no `userAgent` constructor option.
 */
const UA = {
  webos3: 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/38.0.2125.122 Safari/537.36 WebAppManager webOS.TV-2016',
  webos4: 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/53.0.2785.34 Safari/537.36 WebAppManager webOS.TV-2018',
  webos23: 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/94.0.4606.31 Safari/537.36 WebAppManager webOS.TV-2023'
};

function setUserAgent(win, ua) {
  Object.defineProperty(win.navigator, 'userAgent', {
    value: ua, configurable: true, writable: false
  });
  if (win.navigator.userAgent !== ua) throw new Error('failed to override userAgent');
}

/**
 * The worse Chromium 38 case: DOM collections are not iterable, and their
 * prototypes take no Symbol-keyed property, so a polyfill cannot add one. Old
 * Blink does this for some host prototypes.
 */
function sealDomCollectionPrototypes(win) {
  const sealed = [];
  for (const ctor of ['NodeList', 'HTMLCollection', 'DOMTokenList', 'NamedNodeMap']) {
    const C = win[ctor];
    if (!C || !C.prototype) continue;
    Object.preventExtensions(C.prototype);
    sealed.push(ctor);
  }
  return sealed;
}

module.exports.sealDomCollectionPrototypes = sealDomCollectionPrototypes;
module.exports.UA = UA;
module.exports.setUserAgent = setUserAgent;

// jsdom's wrapper <-> implementation helpers; their path differs by version.
function jsdomUtils() {
  for (const p of ['jsdom/lib/generated/idl/utils.js', 'jsdom/lib/jsdom/living/generated/utils.js']) {
    try { return require(p); } catch { /* try the next layout */ }
  }
  throw new Error('jsdom internals not found: dispatchTrusted needs updating for this jsdom');
}

/**
 * Dispatches `event` on `target` as a trusted event, as a key press on the
 * remote arrives: the app ignores untrusted keys (src/ui.js isSyntheticKey), and
 * jsdom's dispatchEvent() marks every event untrusted.
 * isTrusted: another value for the flag (undefined: a Chrome without it, as 38).
 */
function dispatchTrusted(target, event, isTrusted) {
  const { implForWrapper } = jsdomUtils();
  const eventImpl = implForWrapper(event);
  eventImpl.isTrusted = arguments.length > 2 ? isTrusted : true;
  return implForWrapper(target)._dispatch(eventImpl);
}

module.exports.dispatchTrusted = dispatchTrusted;
