import assert from 'node:assert';

import eslintJs from '@eslint/js';
import type { ESLint, Linter } from 'eslint';
import stylistic from '@stylistic/eslint-plugin';
import prettierConfig from 'eslint-config-prettier';
import * as regexpPlugin from 'eslint-plugin-regexp';
import globals from 'globals';
import pkgJson from './package.json' with { type: 'json' };

const defaultSourceType: Linter.SourceType = 'module';
assert(pkgJson.type === defaultSourceType);

const configs = [
  eslintJs.configs.recommended,
  prettierConfig,
  regexpPlugin.configs['flat/recommended'],

  {
    plugins: {
      // Cast needed due to a type mismatch, even though this is the recommended way to use the
      // plugin.
      '@stylistic': stylistic as ESLint.Plugin
    },

    linterOptions: {
      reportUnusedDisableDirectives: 'error'
    },

    languageOptions: {
      sourceType: defaultSourceType,
      parserOptions: {
        ecmaFeatures: {
          impliedStrict: true
        }
      },
      globals: {
        ...globals.nodeBuiltin
      }
    },

    rules: {
      'no-var': 'error',
      'no-await-in-loop': 'error',
      'no-implicit-globals': ['error'],
      'no-unused-vars': ['error', { vars: 'local', argsIgnorePattern: '^_' }],
      'no-useless-rename': ['error'],
      'no-useless-computed-key': 'error',
      'no-useless-constructor': 'error',
      'no-useless-return': 'error',
      'arrow-body-style': ['error', 'as-needed'],
      'no-lonely-if': 'error',
      // Off: Object.hasOwn is Chromium 93+ and not polyfilled, so the rule's
      // fix would break webOS 3-6 and 22.
      'prefer-object-has-own': 'off',
      'no-restricted-properties': [
        'error',
        {
          object: 'Object',
          property: 'hasOwn',
          message: 'Object.hasOwn is Chromium 93+; use Object.prototype.hasOwnProperty.call (webOS 3-6 and 22).'
        }
      ],
      'prefer-exponentiation-operator': 'error',
      'prefer-regex-literals': ['error', { disallowRedundantWrapping: true }],
      'array-callback-return': [
        'error',
        { checkForEach: true, allowVoid: true }
      ],
      'no-constructor-return': 'error',
      'no-unmodified-loop-condition': 'error',
      'no-useless-assignment': 'error',

      // @stylistic rules - needed as prettier doesn't handle these
      '@stylistic/quotes': ['error', 'single', { avoidEscape: true }],
      // Layout: two-space indent, no doubled spaces, no stray blank lines.
      // `npm run lint -- --fix` puts all of these right.
      '@stylistic/indent': ['error', 2, { SwitchCase: 1 }],
      '@stylistic/no-multi-spaces': ['error', { exceptions: { Property: false } }],
      '@stylistic/no-multiple-empty-lines': ['error', { max: 1, maxBOF: 0, maxEOF: 0 }],
      '@stylistic/no-trailing-spaces': 'error',
      '@stylistic/padded-blocks': ['error', 'never'],
      '@stylistic/eol-last': 'error',

      /* eslint-plugin-regexp */
      'regexp/prefer-character-class': ['error', { minAlternatives: 2 }],
      'regexp/no-empty-alternative': 'error', // Set to warn in recommended config
      'regexp/no-lazy-ends': 'error', // Set to warn in recommended config
      'regexp/no-potentially-useless-backreference': 'error', // Set to warn in recommended config
      'regexp/confusing-quantifier': 'error', // Set to warn in recommended config
      'regexp/no-useless-flag': 'error', // Set to warn in recommended config
      'regexp/optimal-lookaround-quantifier': 'error' // Set to warn in recommended config
    }
  },

  {
    files: ['src/**/*'],
    languageOptions: {
      globals: {
        ...globals.browser
      }
    }
  },

  {
    // The site's own script: a plain browser script. `module` is there only
    // when Node runs it.
    files: ['docs/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: {
        ...globals.browser,
        module: 'writable'
      }
    }
  },

  {
    files: ['**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      // __dirname, require and the rest of a CommonJS module's own names.
      globals: {
        ...globals.node
      }
    }
  },

  {
    files: ['**/*.mjs'],
    languageOptions: {
      sourceType: 'module'
    }
  },

  {
    // The bench tests run their cases one after another on purpose: at once,
    // their pages and timers would mix.
    files: ['bench/**'],
    rules: {
      'no-await-in-loop': 'off'
    }
  },

  {
    // These two are written with `var` throughout.
    files: ['src/perf_mon.js', 'src/hooks/buffer-limit.js'],
    rules: {
      'no-var': 'off'
    }
  },

  {
    // Pasted as it is into the DevTools console of a TV, without Babel: a
    // plain browser script in ES5 (bench/fox-clock-diag.md).
    files: ['bench/fox-clock-diag.js'],
    languageOptions: {
      sourceType: 'script',
      globals: {
        ...globals.browser
      }
    },
    rules: {
      'no-var': 'off'
    }
  },

  {
    // EMOJI_CHAR_RE names Unicode symbol blocks by their characters: the ranges
    // are the point.
    files: ['src/adblock.js'],
    rules: {
      'regexp/no-obscure-range': 'off'
    }
  },

  {
    // The `ignores` field must be in the last config.
    // src/vendor is third-party code, kept as its authors wrote it; coverage is
    // c8's generated report.
    ignores: ['dist/**/*', 'coverage/**/*', '**/*-polyfill.*', 'src/vendor/**/*']
  }
] as const satisfies Linter.Config[];

export default configs;
