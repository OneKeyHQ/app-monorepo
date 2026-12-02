const { merge } = require('webpack-merge');
const { SubresourceIntegrityPlugin } = require('webpack-subresource-integrity');

const babelTools = require('../babelTools');
const {
  writeDesktopBundleMetadata,
} = require('../plugins/desktopBundleFileHashMetadata');

const { NODE_ENV, ENABLE_ANALYZER } = require('./constant');
const {
  createLavaMoatWebpackOptimization,
  createLavaMoatWebpackPlugin,
  createLavaMoatWebpackRules,
  createLavaMoatWebpackValidationPlugin,
  isLavaMoatEnabled,
} = require('./lavamoat');
const {
  createKaspaCompatibilityRule,
} = require('./lavamoat-kaspa-compatibility.cjs');
const analyzerConfig = require('./webpack.analyzer.config');
const baseConfig = require('./webpack.base.config');
const developmentConfig = require('./webpack.development.config');
const productionConfig = require('./webpack.prod.config');

// Plugin to generate metadata.json with SHA512 hashes of all output files
const BUILD_BUNDLE_UPDATE = process.env.BUILD_BUNDLE_UPDATE === 'true';

class FileHashMetadataPlugin {
  apply(compiler) {
    compiler.hooks.afterEmit.tapAsync(
      'FileHashMetadataPlugin',
      (compilation, callback) => {
        writeDesktopBundleMetadata({
          outputPath: compilation.outputOptions.path,
          assetNames: compilation.getAssets().map((asset) => asset.name),
        });
        callback();
      },
    );
  }
}

module.exports = ({
  basePath,
  platform = babelTools.developmentConsts.platforms.desktop,
}) => {
  const configs = ENABLE_ANALYZER
    ? [analyzerConfig({ configName: platform })]
    : [];

  // Renderer process externals - only exclude packages that shouldn't be bundled
  const commonDesktopConfig = {
    externals: {
      // Exclude the entire BLE transport package to prevent Node.js modules from leaking to renderer
      '@onekeyfe/hd-transport-electron':
        'commonjs @onekeyfe/hd-transport-electron',
      '@stoprocent/noble': 'commonjs @stoprocent/noble',
      '@stoprocent/bluetooth-hci-socket':
        'commonjs @stoprocent/bluetooth-hci-socket',
    },
  };

  switch (NODE_ENV) {
    case 'production': {
      return merge(
        baseConfig({ platform, basePath }),
        productionConfig({ platform, basePath }),
        ...configs,
        commonDesktopConfig,
        {
          output: {
            crossOriginLoading: 'anonymous',
          },
          module: {
            rules: [
              ...createLavaMoatWebpackRules(),
              ...(isLavaMoatEnabled() ? [createKaspaCompatibilityRule()] : []),
            ],
          },
          optimization: createLavaMoatWebpackOptimization(),
          plugins: [
            new SubresourceIntegrityPlugin(),
            createLavaMoatWebpackValidationPlugin(),
            BUILD_BUNDLE_UPDATE ? new FileHashMetadataPlugin() : undefined,
            createLavaMoatWebpackPlugin({
              basePath,
              target: 'desktop-renderer',
            }),
          ].filter(Boolean),
        },
      );
    }
    case 'development':
    default: {
      return merge(
        baseConfig({ platform, basePath }),
        developmentConfig({ platform, basePath }),
        ...configs,
        commonDesktopConfig,
        {
          devtool: 'cheap-module-source-map',
          devServer: {
            open: false,
          },
        },
      );
    }
  }
};
