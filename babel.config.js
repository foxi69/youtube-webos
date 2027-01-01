/**
 * Babel config for the one build, for every webOS from 3 on (Chromium 38).
 *
 * The missing built-ins come from src/polyfills.js, not from
 * babel-plugin-polyfill-corejs3: core-js would add hundreds of modules for
 * Chromium 38, and its usage-pure mode slows down every call it rewrites.
 *
 * async/await becomes generators (preset-env) and then a state machine, with
 * the one shared regenerator helper of @babel/runtime.
 */

import pkgJson from './package.json' with { type: 'json' };

/** @type {import('@babel/core').ConfigFunction} */
function makeConfig(api) {
  api.cache.forever();

  return {
    // Fixes "TypeError: __webpack_require__(...) is not a function"
    // https://github.com/webpack/webpack/issues/9379#issuecomment-509628205
    sourceType: 'unambiguous',
    // https://babel.dev/docs/assumptions
    // They hold here: no loop runs over a generator (or another iterator with work to do when it
    // is left early), nothing asks document.all, and only text and numbers go into the templates.
    assumptions: {
      noNewArrows: true,
      skipForOfIteratorClosing: true,
      noDocumentAll: true,
      ignoreToPrimitiveHint: true
    },
    plugins: [
      ['@babel/plugin-transform-typescript', { strictMode: true }],
      // Takes Babel's helper functions from one shared runtime instead of
      // copying them into each module. Told no version, the plugin assumes
      // 7.0.0 and still copies the later helpers.
      ['@babel/plugin-transform-runtime', { version: pkgJson.devDependencies['@babel/runtime'] }]
    ],
    presets: [
      [
        '@babel/preset-env',
        {
          bugfixes: true,
          modules: false,
          useBuiltIns: false
        }
      ]
    ]
  };
}

export default makeConfig;
