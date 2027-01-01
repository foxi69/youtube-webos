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

/** Every stylesheet goes through it, the settings screen's text too. */
const minifyCss = {
  loader: 'postcss-loader',
  options: {
    postcssOptions: {
      plugins: [
        // cssnano's default preset does the rest: only the comments need a
        // setting, so that the ones marked with ! go too. It minifies for the
        // oldest engine (webOS 3, Chrome 38): without a target it writes newer
        // syntax that one does not read, such as :is(), #rrggbbaa and inset.
        ['cssnano', {
          browserslist: { query: 'chrome 38' },
          options: {
            discardComments: { removeAll: true }
          }
        }]
      ]
    }
  }
};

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
            // Left alone, as it is ES5 already: with a second module that uses
            // Babel's typeof helper, that helper would leave the app's own
            // scope, and each call of it would be slower.
            exclude: /[\\/]node_modules[\\/]whatwg-fetch[\\/]/,
            loader: 'babel-loader',
            options: {
              cacheDirectory: true
            },
            resolve: {
              fullySpecified: false
            }
          },
          {
            // It reads an answer from memory instead of from a file.
            test: /[\\/]node_modules[\\/]whatwg-fetch[\\/]fetch\.js$/,
            loader: path.resolve(__dirname, 'tools/whatwg-fetch-loader.cjs')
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
            type: 'asset/source',
            use: [minifyCss]
          },
          {
            test: /\.css$/i,
            exclude: /settings\.css$/i,
            use: [
              // Hands every stylesheet to src/styles.js, which puts them into
              // the page as one <style>.
              path.resolve(__dirname, 'tools/css-collect-loader.cjs'),
              minifyCss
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
                // !function(){}() or after a comma, it reads the whole bundle
                // once more first.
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
        // Fails the build on a bare require(), which would throw on the TV.
        new AssertNoBareRequirePlugin(),
        // The version the settings panel shows in its heading (src/version.js).
        // FOXTENDED_BUILD is the build's commit: a refreshed pre-release keeps its
        // version, so the commit is what tells one build of it from the next.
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
