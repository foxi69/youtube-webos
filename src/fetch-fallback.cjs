/**
 * fetch() for webOS 3 (Chromium 38), which has none.
 *
 * Read only there. whatwg-fetch leaves a fetch of the engine's own alone, but
 * only after it has made a Blob to see whether there are any, and in newer
 * engines the page stands still for that until the browser process has answered:
 * 0.3 ms at best, 3 to 13 ms when that was busy, as it is at the start (desktop
 * Chromium 68 to 132; 53 answers at once).
 *
 * CommonJS, unlike the rest of src/: an import cannot be left out.
 */
if (!window.fetch) require('whatwg-fetch');
