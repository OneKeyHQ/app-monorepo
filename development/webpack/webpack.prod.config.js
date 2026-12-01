const path = require('path');

const { sentryWebpackPlugin } = require('@sentry/webpack-plugin');
const TerserPlugin = require('terser-webpack-plugin');
const webpack = require('webpack');

const babelTools = require('../babelTools');

const { isLavaMoatEnabled, isLavaMoatPolicyGeneration } = require('./lavamoat');
const utils = require('./utils');

const FILES_TO_DELETE_AFTER_UPLOAD = [
  '**/*.js.map',
  '**/*.css.map',
  '**/*.LICENSE.txt',
];

module.exports = ({ platform, basePath }) => {
  const isExt = platform === babelTools.developmentConsts.platforms.ext;
  const isWeb = platform === babelTools.developmentConsts.platforms.web;
  const isPolicyGeneration = isLavaMoatPolicyGeneration();
  const shouldUploadSourcemapsByCli =
    process.env.SENTRY_UPLOAD_BY_CLI === 'true';
  const rootPath = isExt
    ? path.join(basePath, 'build', utils.getOutputFolder())
    : path.join(basePath, 'web-build');
  const filesToDeleteAfterUpload = FILES_TO_DELETE_AFTER_UPLOAD.map((file) =>
    path.join(rootPath, file),
  );
  console.log('filesToDeleteAfterUpload', filesToDeleteAfterUpload);
  return {
    mode: 'production',
    devtool: isExt || isPolicyGeneration ? false : 'source-map',
    output: {
      clean: true,
    },
    plugins: [
      new webpack.DefinePlugin({
        // Inject the current file's resource path into a global variable
        __CURRENT_FILE_PATH__: JSON.stringify(
          '__CURRENT_FILE_PATH__--not-available-in-production',
        ),
      }),
      !isExt &&
        !isPolicyGeneration &&
        !shouldUploadSourcemapsByCli &&
        sentryWebpackPlugin({
          org: 'onekey-bb',
          debug: false,
          project: process.env.SENTRY_PROJECT,
          authToken: process.env.SENTRY_TOKEN,
          release: {
            name: `${process.env.VERSION} (${process.env.BUILD_NUMBER})`,
          },
          sourcemaps: {
            filesToDeleteAfterUpload,
          },
        }),
    ].filter(Boolean),
    optimization: {
      // Policy is collected from the module graph before asset minification.
      // Audit-only builds need neither minification nor source-map uploads.
      minimize: !isPolicyGeneration,
      minimizer: [
        new TerserPlugin({
          // One worker limits concurrent ASTs and keeps them off the graph's heap.
          parallel: isLavaMoatEnabled() ? 1 : true,
          terserOptions: {
            keep_classnames: true,
            keep_fnames: true,
          },
        }),
      ],
      splitChunks: {
        chunks: 'all',
        minSize: isWeb ? 153_600 : 102_400,
        maxSize: isWeb ? 614_400 : 4_194_304,
        // Keep initial requests coarser while retaining smaller async route chunks.
        ...(isWeb ? { maxInitialSize: 768_000 } : {}),
        hidePathInfo: true,
        automaticNameDelimiter: '.',
        name: false,
        maxInitialRequests: 20,
        maxAsyncRequests: 50_000,
        // Vendor cache groups for long-term caching (web/desktop only).
        // Extension uses its own code splitting via HtmlWebpackPlugin chunks,
        // and named vendor chunks would NOT be included in ext HTML files,
        // breaking the extension UI in production.
        cacheGroups: isExt
          ? {}
          : {
              reactVendor: {
                test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                name: 'vendor-react',
                chunks: 'all',
                priority: 40,
                reuseExistingChunk: true,
              },
              lodashVendor: {
                // 'initial' (not 'all'): only group lodash reachable from the
                // initial graph. With 'all', lodash methods used solely by async
                // route/SDK chunks were merged into this named chunk and dragged
                // onto first paint (vendor-lodash measured ~92% unused on Home).
                test: /[\\/]node_modules[\\/]lodash/,
                name: 'vendor-lodash',
                chunks: 'initial',
                priority: 30,
                reuseExistingChunk: true,
              },
              supabaseVendor: {
                test: /[\\/]node_modules[\\/]@supabase[\\/]/,
                name: 'vendor-supabase',
                chunks: 'async',
                priority: 35,
                reuseExistingChunk: true,
              },
              reactHookFormVendor: {
                test: /[\\/]node_modules[\\/]react-hook-form[\\/]/,
                name: 'vendor-react-hook-form',
                chunks: 'all',
                enforce: true,
                priority: 35,
                reuseExistingChunk: true,
              },
              networkVendor: {
                test: /[\\/]node_modules[\\/]axios[\\/]/,
                name: 'vendor-network',
                chunks: 'all',
                priority: 30,
                reuseExistingChunk: true,
              },
              ...(isWeb
                ? {
                    dateFnsVendor: {
                      // Keep eager date utilities in one stable package group.
                      // Initial-only keeps async-only locales out of startup.
                      test: /[\\/]node_modules[\\/]date-fns[\\/]/,
                      name: 'vendor-date-fns',
                      chunks: 'initial',
                      priority: 20,
                      reuseExistingChunk: true,
                    },
                  }
                : {}),
              cryptoVendor: {
                // 'initial' for the same reason as lodashVendor: with 'all',
                // crypto copies used solely by async SDK chunks (e.g. the
                // nested @noble/hashes and @scure/base bundled under
                // @walletconnect/utils and @alephium/web3) are merged into
                // this named chunk and dragged onto first paint.
                test: /[\\/]node_modules[\\/](@noble|@scure|ethers|bn\.js|elliptic|hash\.js|browserify)[\\/]/,
                name: 'vendor-crypto',
                chunks: 'initial',
                priority: 20,
                reuseExistingChunk: true,
              },
              // Keep small shared UI primitives out of dozens of async chunks.
              sharedUiPrimitives: {
                test: /[\\/]packages[\\/]components[\\/]src[\\/](actions[\\/](Popover|Tooltip|SegmentControl)|forms[\\/]Select|content[\\/]DashText)[\\/]/,
                name: 'shared-ui-primitives',
                chunks: 'all',
                enforce: true,
                priority: 25,
                reuseExistingChunk: true,
              },
            },
      },
    },
  };
};
