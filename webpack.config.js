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
  // Dev-only instrumentation; see src/perf_mon.js. Off unless `--env perf`.
  const withPerfMon = !!(env && env.perf);
  // Coverage runs of the bench tests (bench/ci.sh --coverage): source maps, and
  // no minifying, so c8 maps every line back to src/.
  const withCoverage = !!(env && env.coverage);

  return [
    {
      target: ['web', 'es5'],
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
            : { [path.resolve(__dirname, 'src/perf_mon.js')]: false })
        }
      },
      module: {
        rules: [
          {
            test: /\.[mc]?[jt]s$/i,
            loader: 'babel-loader',
            options: {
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
            test: /\.woff$/i,
            type: 'asset/inline'
          },
          {
            // The settings screen's own sheet, as text: settings-panel.js puts
            // the theme's colours into it.
            test: /settings\.css$/i,
            type: 'asset/source'
          },
          {
            test: /\.css$/i,
            exclude: /settings\.css$/i,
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
                // The bundle runs inside two functions called at once. Written
                // (function(){})(), V8 compiles them right away; written
                // !function(){}() or after a comma, it reads all 800 KB once
                // more first: 8-16% of the bundle's start-up (Chromium 38 to now).
                wrap_iife: true,
              },
              compress: {
                drop_console: false,
                drop_debugger: true,
                passes: 4,
                arrows: false,
                negate_iife: false,
                ecma: 5,
              },
              mangle: { safari10: true },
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
        // FOXTENDED_BUILD to its commit: a refreshed pre-release keeps its version,
        // so the commit is what tells one build of it from the next.
        new webpack.DefinePlugin({
          __FOXTENDED_VERSION__: JSON.stringify(pkgJson.version + (process.env.FOXTENDED_BUILD ? ` (${process.env.FOXTENDED_BUILD})` : '')),
          // A test build can read another listing (a folder with repo.json);
          // release builds leave it empty.
          __FOXTENDED_UPDATE_LISTING__: JSON.stringify(process.env.FOXTENDED_UPDATE_LISTING || '')
        }),
        new CopyPlugin({
          patterns: [
            { context: 'assets', from: '**/*' },
            { context: 'src', from: 'index.html' },
            // The licence of the font in the bundle goes with it.
            { context: 'src/fonts', from: 'OFL.txt', to: 'Barlow-OFL.txt' }
          ]
        }),
        new TransformAsyncModulesPlugin({
          // @ts-expect-error Bad types
          runtime: {
            version: pkgJson.devDependencies['@babel/plugin-transform-runtime']
          }
        })
      ]
    }
  ];
};

export default makeConfig;
