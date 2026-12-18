import CopyPlugin from 'copy-webpack-plugin';
import { TransformAsyncModulesPlugin } from 'transform-async-modules-webpack-plugin';
import pkgJson from './package.json' with { type: 'json' };
import TerserPlugin from 'terser-webpack-plugin';
import webpack from 'webpack';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const requireCjs = createRequire(import.meta.url);
const { AssertNoBareRequirePlugin } = requireCjs('./tools/assert-no-bare-require.cjs');

/** @type {(env: Record<string, string>) => (import('webpack').Configuration)[]} */
const makeConfig = (env) => {
  const isModern = env && env.modern;
  // The package for webosbrew's default repository: the legacy build under an
  // app id of our own, which that repository asks for. A separate app on the TV.
  const isHomebrew = !!(env && env.homebrew);
  // Dev-only instrumentation; see src/perf_mon.js. Off unless `--env perf`.
  const withPerfMon = !!(env && env.perf);
  // Coverage runs of the bench tests (bench/ci.sh --coverage): source maps, and
  // no minifying, so c8 maps every line back to src/.
  const withCoverage = !!(env && env.coverage);

  return [
    {
      target: isModern ? 'browserslist:chrome 87' : ['web', 'es5'],
      devtool: withCoverage ? 'source-map' : false,
      entry: {
        index: './src/index.js',
        userScript: {
          import: './src/userScript.js',
          filename: 'webOSUserScripts/[name].js'
        }
      },
      resolve: {
        extensions: ['.mjs', '.cjs', '.js', '.json', '.ts'],
        alias: {
          ...(withPerfMon
            ? {}
            : { [path.resolve(__dirname, 'src/perf_mon.js')]: false }),
          // DeArrow's title formatter: 48 KiB in the legacy build, where only
          // webOS 5 and 6 could run it; that build has a smaller one that
          // runs on all of them, with Title Case alone.
          ...(isModern
            ? {}
            : { [path.resolve(__dirname, 'src/dearrow/formatter.js')]: path.resolve(__dirname, 'src/dearrow/formatter-legacy.js') }),
          ...(isModern ? {
          // Strip the fetch polyfill for modern build
          'whatwg-fetch': false,
          
          // Strip local polyfills
          // Chrome 87 has every built-in polyfills.js installs, so the whole
          // file is dead weight (and a pile of no-op feature checks) here.
          [path.resolve(__dirname, 'src/polyfills.js')]: false,
          [path.resolve(__dirname, 'src/emoji-font.js')]: false,
		  [path.resolve(__dirname, 'src/hooks/buffer-limit.js')]: false,
          [path.resolve(__dirname, 'src/emoji-font.css')]: false
          } : {})
        }
      },
      module: {
        rules: [
          {
            test: /\.[mc]?[jt]s$/i,
            loader: 'babel-loader',
            // Modern build excludes all node_modules for speed; the legacy
            // one transpiles the few it bundles.
            exclude: isModern ? /node_modules/ : undefined,
            options: isModern ? {
              // modern config
              cacheDirectory: true,
              babelrc: false,
              configFile: false,
              presets: [
                ['@babel/preset-env', {
                  targets: 'chrome 87', 
                  bugfixes: true,
                  modules: false,
                  useBuiltIns: false
                }]
              ],
              plugins: [
                 ['@babel/plugin-transform-typescript', { strictMode: true }]
              ]
            } : {
              // LEGACY CONFIGURATION (Uses babel.config.js)
              cacheDirectory: true
            },
            resolve: {
              fullySpecified: false
            }
          },
          {
            test: /\.(png|svg)$/i,
            type: 'asset/inline'
          },
          {
            test: /\.css$/i,
            use: [
              // Every stylesheet handed to src/styles.js, which puts them in
              // the page as one <style>, written once.
              path.resolve(__dirname, 'tools/css-collect-loader.cjs'),
              {
                loader: 'postcss-loader',
                options: {
                  postcssOptions: {
                    plugins: [
                      // cssnano 10 runs its default preset without one being
                      // named; whitespace, colour, selector and font-value
                      // minifying are on in it, so only the comments need a
                      // setting: all of them go, /*! ones too.
                      // Without targets cssnano 10 writes newer syntax
                      // (:is(), #rrggbbaa, inset) that webOS 3 (Chrome 38)
                      // and webOS 22 (Chrome 87) do not all read, so both
                      // builds minify for the oldest: the output then matches
                      // cssnano 7's in effect (checked rule by rule).
                      ['cssnano', {
                        browserslist: { query: 'chrome 38' },
                        options: {
                          discardComments: { removeAll: true }
                        }
                      }]
                    ]
                  }
                }
              }
            ]
          }
        ]
      },
      optimization: {
        minimize: !withCoverage,
        minimizer: [
          new TerserPlugin({
            terserOptions: {
              format: {
                comments: false,
                ascii_only: true,
              },
              compress: {
                drop_console: false,
                 drop_debugger: true,
                passes: 4,
                arrows: isModern,
                ecma: isModern ? 2020 : 5,
              },
              mangle: isModern ? true : { safari10: true },
            },
            extractComments: false,
          }),
        ],
      },
      performance: {
        hints: false,
      },
      plugins: [
        // Catches the "ReferenceError: require is not defined" failure mode at
        // build time instead of on the TV. See the plugin for the full story.
        new AssertNoBareRequirePlugin(),
        // The version the settings panel shows in its heading (src/version.js).
        // A release build sets package.json's version before it builds, and
        // YTAF_BUILD to its commit: a refreshed pre-release keeps its version,
        // so the commit is what tells one build of it from the next.
        new webpack.DefinePlugin({
          __YTAF_VERSION__: JSON.stringify(pkgJson.version + (process.env.YTAF_BUILD ? ` (${process.env.YTAF_BUILD})` : '')),
          // Which Homebrew Channel listing the update check reads (about.js).
          __YTAF_FLAVOR__: JSON.stringify(isHomebrew ? 'homebrew' : isModern ? 'modern' : 'legacy'),
          // A test build can read another listing (a folder with repo.json and
          // repo-webos22.json); release builds leave it empty.
          __YTAF_UPDATE_LISTING__: JSON.stringify(process.env.YTAF_UPDATE_LISTING || '')
        }),
        new CopyPlugin({
          patterns: [
            {
              context: 'assets',
              from: '**/*',
              // dialAppName stays YouTube: the TV starts a cast by that name.
              transform: (content, file) => (isHomebrew && path.basename(file) === 'appinfo.json'
                ? JSON.stringify({ ...JSON.parse(content.toString()), id: 'io.github.foxi69.foxtended', title: 'YouTube Foxtended' }, null, 2)
                : content)
            },
            { context: 'src', from: 'index.html' }
          ]
        }),
        // Only add Async Module support for Legacy builds
        ...(isModern ? [] : [
          new TransformAsyncModulesPlugin({
            // @ts-expect-error Bad types
            runtime: {
              version: pkgJson.devDependencies['@babel/plugin-transform-runtime']
            }
          })
        ])
      ]
    }
  ];
};

export default makeConfig;