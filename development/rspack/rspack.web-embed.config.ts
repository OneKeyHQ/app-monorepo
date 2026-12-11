import path from 'path';

import { merge } from 'webpack-merge';

import { nodeEnv, publicUrl } from './constant';
import { applyLavaMoatToRspackConfig } from './lavamoat';
import { createBaseConfig } from './rspack.base.config';
import { createDevelopmentConfig } from './rspack.development.config';
import { createProductionConfig } from './rspack.prod.config';

import type { RspackOptions } from '@rspack/core';

interface IWebEmbedConfigOptions {
  basePath: string;
  platform?: string;
}

export function createWebEmbedConfig({
  basePath,
  platform = 'web-embed',
}: IWebEmbedConfigOptions): RspackOptions {
  const baseConfig = createBaseConfig({
    platform,
    basePath,
    target: ['web', 'es2017'],
    swcTargets: {
      chrome: '67',
      safari: '15.5',
    },
    enableImportMetaCompat: true,
    enableSentryMinimalCompat: true,
    removeFirstPartyConsole: true,
    transpileDependencies: [
      /node_modules[\\/]@noble[\\/]curves[\\/]/,
      /node_modules[\\/]@sentry(-internal)?[\\/]/,
      /node_modules[\\/]@onekeyfe[\\/]kaspa-wasm/,
      /node_modules[\\/]@revenuecat[\\/]purchases-js/,
      /node_modules[\\/]@onekeyfe[\\/]zcash-(runtime|keys)/,
      /node_modules[\\/]@onekeyfe[\\/]monero-runtime/,
    ],
  });
  const entryConfig: RspackOptions = {
    entry: {
      sentry: path.join(basePath, 'sentry.js'),
      main: path.join(basePath, 'index.js'),
    },
  };

  switch (nodeEnv) {
    case 'production': {
      const config = merge(
        baseConfig,
        createProductionConfig({
          platform,
          basePath,
        }),
        {
          output: {
            publicPath: publicUrl || './',
            path: path.join(basePath, 'web-build'),
            assetModuleFilename:
              'static/media/web-embed.[name].[contenthash][ext]',
            uniqueName: 'web',
            filename: 'web-embed.[name].[contenthash:10].js',
          },
        },
        entryConfig,
      );
      config.optimization = {
        ...config.optimization,
        moduleIds: 'deterministic',
        chunkIds: 'deterministic',
        runtimeChunk: 'single',
        splitChunks: {
          chunks: 'initial',
          cacheGroups: {
            default: false,
            defaultVendors: {
              test: /[\\/]node_modules[\\/]/,
              name: 'vendor',
              chunks: 'initial',
              enforce: true,
              priority: 10,
            },
          },
        },
      };
      return applyLavaMoatToRspackConfig(config, {
        target: 'web-embed',
        context: basePath,
        // Keep SRI disabled for web-embed: native mobile release builds run
        // `sentry-cli sourcemaps inject` after Rspack emits assets, which
        // modifies JS bytes and would invalidate precomputed SRI hashes.
        enableSri: false,
        swcTarget: 'es2017',
        lockdownWorkerChildCompilations: true,
      });
    }
    case 'development':
    default:
      return merge(
        baseConfig,
        createDevelopmentConfig({ basePath }),
        {
          output: {
            publicPath: '',
          },
        },
        entryConfig,
      );
  }
}

export default createWebEmbedConfig;
