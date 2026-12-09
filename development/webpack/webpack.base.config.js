const fs = require('fs');
const path = require('path');
const { exit } = require('process');

const HtmlWebpackPlugin = require('html-webpack-plugin');
const notifier = require('node-notifier');
const ProgressBarPlugin = require('progress-bar-webpack-plugin');
const webpack = require('webpack');
const webpackManifestPlugin = require('webpack-manifest-plugin');

const { readOneKeyBootstrapDataCode } = require('../htmlBootstrapData');
const {
  iconAssetsAlias,
  OneKeyIconAssetsPlugin,
} = require('../onekey-icons/build');
const { resolveCommitSha } = require('../utils/resolveCommitSha');

const { isDev, PUBLIC_URL, NODE_ENV, ONEKEY_PROXY } = require('./constant');
const { isLavaMoatEnabled } = require('./lavamoat');
const { createResolveExtensions } = require('./utils');

const IS_EAS_BUILD = !!process.env.EAS_BUILD;

const COMMIT_SHA = resolveCommitSha();

const CANVASKIT_WASM_TEST =
  /canvaskit-wasm[\\/]bin[\\/](full[\\/])?canvaskit\.wasm$/;
const ZXING_READER_WASM_TEST =
  /zxing-wasm[\\/]dist[\\/]reader[\\/]zxing_reader\.wasm$/;
// Chain runtime wasm gets its `wbg` imports from the JS glue; emit as an asset.
const ZCASH_WASM_TEST = /onekey_zcash_(runtime|keys)_bg\.wasm$/;
const MONERO_WASM_TEST = /onekey_monero_runtime_bg\.wasm$/;
const CHAIN_RUNTIME_WASM_TEST = [ZCASH_WASM_TEST, MONERO_WASM_TEST];

class BuildDoneNotifyPlugin {
  apply(compiler) {
    compiler.hooks.done.tap('BuildDoneNotifyPlugin', (compilation) => {
      if (IS_EAS_BUILD) {
        exit(0);
      } else {
        const msg = `OneKey Build at ${new Date().toLocaleTimeString()}, completed in ${
          (compilation.endTime - compilation.startTime) / 1000
        }s`;
        setTimeout(() => {
          console.log('\u001b[33m'); // yellow color
          console.log('===================================');
          console.log(msg);
          console.log('===================================');
          console.log('\u001b[0m'); // reset color
        }, 300);
        try {
          notifier.notify(msg);
        } catch {
          // ignore
        }
      }
    });
  }
}

const baseResolve = ({ platform, configName, basePath }) => ({
  mainFields: ['browser', 'module', 'main'],
  aliasFields: ['browser', 'module', 'main'],
  extensions: createResolveExtensions({ platform, configName }),
  symlinks: true,
  alias: {
    ...iconAssetsAlias,
    'react-native$': 'react-native-web',
    'react-native-aes-crypto': false,
    'react-native-cloud-fs': false,
    'react-native/Libraries/Components/View/ViewStylePropTypes$':
      'react-native-web/dist/exports/View/ViewStylePropTypes',
    'react-native/Libraries/EventEmitter/RCTDeviceEventEmitter$':
      'react-native-web/dist/vendor/react-native/NativeEventEmitter/RCTDeviceEventEmitter',
    'react-native/Libraries/vendor/emitter/EventEmitter$':
      'react-native-web/dist/vendor/react-native/emitter/EventEmitter',
    'react-native/Libraries/vendor/emitter/EventSubscriptionVendor$':
      'react-native-web/dist/vendor/react-native/emitter/EventSubscriptionVendor',
    'react-native/Libraries/EventEmitter/NativeEventEmitter$':
      'react-native-web/dist/vendor/react-native/NativeEventEmitter',
    'react-native/Libraries/Image/AssetRegistry$':
      'react-native-web/dist/modules/AssetRegistry',
    '@react-native/assets-registry/registry$':
      'react-native-web/dist/modules/AssetRegistry',
    '@react-aria/focus': path.join(
      basePath,
      '../../node_modules/@react-aria/focus/src/index.ts',
    ),
    '@react-aria/interactions': path.join(
      basePath,
      '../../node_modules/@react-aria/interactions/src/index.ts',
    ),
    '@react-aria/ssr': path.join(
      basePath,
      '../../node_modules/@react-aria/ssr/src/index.ts',
    ),
    '@react-aria/utils': path.join(
      basePath,
      '../../node_modules/@react-aria/utils/src/index.ts',
    ),
    'bn.js$': require.resolve('bn.js'),
    // Web ships no Zcash/Monero (web-embed does); mirrors rspack.resolve.config.js.
    ...(platform === 'web'
      ? {
          '@onekeyfe/zcash-runtime': false,
          '@onekeyfe/zcash-keys': false,
          '@onekeyfe/monero-runtime': false,
        }
      : {}),
  },
  fallback: {
    'crypto':
      require.resolve('@onekeyhq/shared/src/modules3rdParty/cross-crypto/index.js'),
    stream: require.resolve('stream-browserify'),
    path: false,
    https: false,
    http: false,
    net: false,
    dgram: false,
    zlib: false,
    tls: false,
    child_process: false,
    process: false,
    fs: false,
    util: false,
    os: false,
    wbg: false,
    buffer: require.resolve('buffer/'),
  },
});

const basePlugins = [
  isDev && new ProgressBarPlugin(),
  new webpack.DefinePlugin({
    __DEV__: isDev,
    process: {
      env: {
        ONEKEY_PROXY: JSON.stringify(ONEKEY_PROXY),
        NODE_ENV: JSON.stringify(NODE_ENV),
        DESKTOP_E2E_MODE: JSON.stringify(process.env.DESKTOP_E2E_MODE || ''),
        E2E_MODE: JSON.stringify(process.env.E2E_MODE || ''),
        TAMAGUI_TARGET: JSON.stringify('web'),
        PERF_MONITOR_ENABLED: JSON.stringify(
          process.env.PERF_MONITOR_ENABLED || '',
        ),
        PERF_FUNCTION_THRESHOLD_MS: JSON.stringify(
          process.env.PERF_FUNCTION_THRESHOLD_MS || '',
        ),
        PERF_FUNCTION_WARN_MS: JSON.stringify(
          process.env.PERF_FUNCTION_WARN_MS || '',
        ),
        GITHUB_SHA: JSON.stringify(COMMIT_SHA),
      },
    },
  }),
  new webpack.ProvidePlugin({
    Buffer: ['buffer', 'Buffer'],
  }),
  isDev && new BuildDoneNotifyPlugin(),
].filter(Boolean);

const baseExperiments = {
  asyncWebAssembly: true,
};

const basePerformance = {
  maxAssetSize: 600_000,
  maxEntrypointSize: 600_000,
};

module.exports = ({
  platform,
  basePath,
  configName,
  firstPartyBabelPlugins = [],
}) => {
  const babelLoaderOption = {
    babelrc: false,
    configFile: true,
    sourceType: 'unambiguous',
    root: basePath,
    compact: !isDev,
    sourceMaps: isDev,
    inputSourceMap: isDev,
    cacheCompression: false,
    cacheDirectory:
      process.env.ONEKEY_BABEL_CACHE_DIR ||
      path.resolve(basePath, 'node_modules/.cache/babel-loader'),
  };
  const useBabelLoader = {
    loader: 'babel-loader',
    options: babelLoaderOption,
  };
  return {
    entry: path.join(basePath, 'index.js'),
    context: path.resolve(basePath),
    bail: false,
    target: ['web'],
    watchOptions: {
      aggregateTimeout: 5,
      ignored: [
        '**/.git/**',
        '**/node_modules/**',
        '**/.expo/**',
        '**/.expo-shared/**',
        '**/web-build/**',
        '**/.#*',
      ],
    },
    stats: 'errors-warnings',
    infrastructureLogging: { 'debug': false, 'level': 'none' },
    output: {
      publicPath: PUBLIC_URL || '/',
      path: path.join(basePath, 'web-build'),
      assetModuleFilename: isDev
        ? 'static/media/[name].[ext]'
        : 'static/media/[name].[hash][ext]',
      uniqueName: 'web',
      filename: isDev
        ? '[name].bundle.js'
        : '[name].[contenthash:10].bundle.js',
      chunkFilename: isDev
        ? 'static/js/[name].chunk.js'
        : 'static/js/[name].[contenthash:10].chunk.js',
    },
    plugins: [
      new OneKeyIconAssetsPlugin(),
      new HtmlWebpackPlugin({
        title: platform,
        minify: !isDev,
        inject: true,
        filename: path.join(basePath, 'web-build/index.html'),
        template: `!!ejs-loader?esModule=false!${path.join(
          __dirname,
          '../../packages/shared/src/web/index.html',
        )}`,
        favicon: path.join(
          basePath,
          'public/static/images/icons/favicon/favicon.png',
        ),
        templateParameters: {
          filename: '',
          browser: '',
          platform,
          isDev,
          htmlHeadPreloadCode: fs.readFileSync(
            path.resolve(basePath, '../ext/src/assets/preload-html-head.js'),
            {
              encoding: 'utf-8',
            },
          ),
          onekeyBootstrapDataCode: readOneKeyBootstrapDataCode({
            basePath,
            isDev,
            platform,
          }),
          WEB_PUBLIC_URL: PUBLIC_URL || '/',
          WEB_TITLE: platform,
          NO_SCRIPT:
            '<form action="" style="background-color:#fff;position:fixed;top:0;left:0;right:0;bottom:0;z-index:9999;"><div style="font-size:18px;font-family:Helvetica,sans-serif;line-height:24px;margin:10%;width:80%;"> <p>Oh no! It looks like JavaScript is not enabled in your browser.</p> <p style="margin:20px 0;"> <button type="submit" style="background-color: #4630EB; border-radius: 100px; border: none; box-shadow: none; color: #fff; cursor: pointer; font-weight: bold; line-height: 20px; padding: 6px 16px;">Reload</button> </p> </div> </form>',
          ROOT_ID: 'root',
        },
      }),
      // Generate an asset manifest file with the following content:
      // - "files" key: Mapping of all asset filenames to their corresponding
      //   output file so that tools can pick it up without having to parse
      //   `index.html`
      // - "entrypoints" key: Array of files which are included in `index.html`,
      //   can be used to reconstruct the HTML if necessary
      new webpackManifestPlugin.WebpackManifestPlugin({
        fileName: 'asset-manifest.json',
        publicPath: './',
        filter: ({ path: assetPath }) => {
          if (
            assetPath.match(
              /(apple-touch-startup-image|apple-touch-icon|chrome-icon|precache-manifest)/,
            )
          ) {
            return false;
          }
          // Remove compressed versions and service workers
          return !(
            assetPath.endsWith('.gz') || assetPath.endsWith('worker.js')
          );
        },
        generate: (seed, files, entrypoints) => {
          const manifestFiles = files.reduce((manifest, file) => {
            if (file.name) {
              manifest[file.name] = file.path;
            }
            return manifest;
          }, seed);
          const entrypointFiles = entrypoints.main.filter(
            (fileName) => !fileName.endsWith('.map'),
          );
          return {
            files: manifestFiles,
            entrypoints: entrypointFiles,
          };
        },
      }),
      ['web-embed', 'web', 'desktop'].includes(platform) &&
        new webpack.NormalModuleReplacementPlugin(
          /worker-loader[\\/]dist[\\/]runtime[\\/]inline\.js$/,
          (resource) => {
            // Both scanning chains keep their Worker entry in a `sdk` directory and need deferred Blob URL revocation for WKWebView OPFS.
            if (
              /[\\/](zcash[\\/]sdkZcash|xmr[\\/]sdkXmrRuntime)[\\/]sdk$/.test(
                resource.context,
              )
            ) {
              resource.request = path.join(
                basePath,
                '../../packages/core/src/chains/zcash/sdkZcash/sdk/inlineWorkerRuntime.js',
              );
            }
          },
        ),
      ...basePlugins,
    ].filter(Boolean),
    module: {
      strictExportPresence: false,
      rules: [
        {
          exclude: [/@babel(?:\/|\\{1,2})runtime/],
          test: /\.(js|mjs|jsx|ts|tsx|css)$/,
          resolve: {
            fullySpecified: false,
          },
        },
        {
          'oneOf': [
            // cspell:ignore emscripten Skia skia's zxing ZXING
            // Canvaskit ships a prebuilt wasm loaded at runtime by emscripten;
            // emit it as a URL asset so react-native-skia's LoadSkiaWeb can
            // fetch it via locateFile (see OrbShader.tsx). Must come before
            // the generic .wasm rule and must be excluded there — otherwise
            // both rules match and webpack tries to parse the wasm as a
            // module. Mirrors the same rule in rspack.base.config.ts.
            {
              test: CANVASKIT_WASM_TEST,
              type: 'asset/resource',
              generator: { filename: 'static/canvaskit/[name][ext]' },
            },
            // zxing reader wasm for the QR scanner SDK's fallback; mirrors
            // the rule in rspack.base.config.ts.
            {
              test: ZXING_READER_WASM_TEST,
              type: 'asset/resource',
              generator: {
                filename: 'static/zxing/[name].[contenthash:8][ext]',
              },
            },
            {
              test: CHAIN_RUNTIME_WASM_TEST,
              type: 'asset/resource',
              generator: { filename: 'static/chain-wasm/[name][ext]' },
            },
            {
              test: /\.wasm$/,
              exclude: [
                CANVASKIT_WASM_TEST,
                ZXING_READER_WASM_TEST,
                ...CHAIN_RUNTIME_WASM_TEST,
              ],
              type: 'webassembly/async',
            },
            {
              // External <use> cannot resolve small SVGs inlined as data URLs.
              test: /\.svg$/,
              include:
                /development[\\/]generated[\\/]onekey-icons[\\/]web[\\/]assets[\\/]/,
              type: 'asset/resource',
              generator: {
                filename: 'static/onekey-icons/[name].[contenthash:8][ext]',
              },
            },
            {
              // This generated resource module needs native import.meta for URL assets.
              test: /development[\\/]generated[\\/]onekey-icons[\\/]web[\\/]assetUrls\.ts$/,
              use: {
                loader: 'babel-loader',
                options: {
                  ...babelLoaderOption,
                  configFile: false,
                  plugins: [
                    require.resolve('@babel/plugin-transform-typescript'),
                  ],
                },
              },
            },
            {
              test: [/\.avif$/],
              type: 'asset',
              mimetype: 'image/avif',
              parser: {
                dataUrlCondition: {
                  maxSize: 1000,
                },
              },
            },
            {
              test: [
                /\.bmp$/,
                /\.gif$/,
                /\.jpe?g$/,
                /\.png$/,
                /\.svg$/,
                /\.webp$/,
              ],
              exclude:
                /development[\\/]generated[\\/]onekey-icons[\\/]web[\\/]assets[\\/]/,
              type: 'asset',
              parser: { dataUrlCondition: { maxSize: 1000 } },
            },

            {
              test: /\.(js|mjs|jsx|ts|tsx)$/,
              exclude: [/node_modules/],
              use: [
                firstPartyBabelPlugins.length
                  ? {
                      ...useBabelLoader,
                      options: {
                        ...babelLoaderOption,
                        plugins: firstPartyBabelPlugins,
                      },
                    }
                  : useBabelLoader,
                // Match the shipping Rspack builds. Tamagui's extractor uses
                // the classic compiler API, which TypeScript 7 no longer exports.
                ...(isLavaMoatEnabled()
                  ? []
                  : [
                      {
                        loader: 'tamagui-loader',
                        options: {
                          config: path.join(
                            basePath,
                            '../../packages/components/tamagui.config.ts',
                          ),
                          components: ['tamagui'],
                          importsWhitelist: [],
                          logTimings: false,
                          disableExtraction: isDev,
                        },
                      },
                    ]),
              ],
              resolve: { fullySpecified: false },
            },
            {
              test: /(@?react-(navigation|native)).*\.(ts|js)x?$/,

              use: useBabelLoader,
              resolve: { fullySpecified: false },
            },
            {
              test: [
                // expo
                /(@?expo-*).*\.(c|m)?(ts|js)x?$/,
                // set-interval-async (webembed android webview required)
                /(@?set-interval-async).*\.(c|m)?(ts|js)x?$/,
                // // tamagui (webembed android webview required)
                // /(@?tamagui*).*\.(c|m)?(ts|js)x?$/,
                // // keystonehq
                // /(@?keystonehq).*\.(c|m)?(ts|js)x?$/,

                // @react-aria packages
                /(@?react-aria).*\.(c|m)?(ts|js)x?$/,
              ],

              use: useBabelLoader,
              resolve: { fullySpecified: false },
            },
            {
              test: /lru-cache.*\.(ts|js)x?$/,
              use: useBabelLoader,
              resolve: { fullySpecified: false },
            },
            {
              test: /\.(css)$/,
              use: [
                'style-loader',
                {
                  loader: 'css-loader',
                  options: {
                    importLoaders: 1,
                    sourceMap: true,
                    modules: { mode: 'global' },
                  },
                },
              ].filter(Boolean),
              'sideEffects': true,
            },
            {
              exclude: [
                /^$/,
                /\.(js|mjs|cjs|jsx|ts|tsx)$/,
                /\.html$/,
                /\.json$/,
              ],
              type: 'asset/resource',
            },
          ],
        },
        {
          test: /@polkadot/,
          loader: require.resolve('@open-wc/webpack-import-meta-loader'),
        },
        {
          test: /\.mjs$/,
          include: /node_modules/,
          type: 'javascript/auto',
        },
        {
          test: /\.ejs$/i,
          use: ['html-loader', 'template-ejs-loader'],
        },
        {
          test: /\.worker\.(js|ts)$/,
          use: {
            loader: 'worker-loader',
            options: {
              inline: 'fallback',
            },
          },
        },
      ],
    },
    resolve: baseResolve({ platform, configName, basePath }),
    experiments: baseExperiments,
    performance: basePerformance,
    optimization: {
      splitChunks: {
        cacheGroups: {
          icons: {
            test: (module) => {
              const iconTestRegex =
                /[\\/]packages[\\/]components[\\/]src[\\/]primitives[\\/]Icon[\\/]react[\\/]/;
              return module.resource && iconTestRegex.test(module.resource);
            },
            name: (module) => {
              const resource = (module.resource || '').replaceAll(
                path.sep,
                '/',
              );
              const match = resource.match(
                /\/Icon\/react\/([^/]+)\/([^/.]+)\.[jt]sx?$/,
              );
              const category = match?.[1] || 'misc';
              const fileName = match?.[2] || 'misc';
              const prefix = fileName.slice(0, 1).toLowerCase() || 'misc';
              return `icons-${category}-${prefix}`;
            },
            chunks: 'async',
            enforce: true,
            priority: 30,
            reuseExistingChunk: true,
          },
        },
      },
    },
  };
};

module.exports.basePlugins = basePlugins;
