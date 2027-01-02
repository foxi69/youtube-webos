/**
 * fetch() for webOS 3 (Chromium 38), which has none.
 *
 * Read only there: whatwg-fetch makes a Blob before it looks for the engine's
 * own fetch, and the page stands still until that is done. CommonJS, as an
 * import cannot be left out.
 *
 * YouTube's own copy of the library stays when it is there first (a page loaded
 * again from memory): a Request made with one copy is none to the other.
 */
if (!window.fetch) require('whatwg-fetch');
