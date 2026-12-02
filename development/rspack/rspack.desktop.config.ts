import { rspack } from '@rspack/core';
import { merge } from 'webpack-merge';

import { writeDesktopBundleMetadata } from '../plugins/desktopBundleFileHashMetadata';

import { nodeEnv } from './constant';
import { createBaseConfig } from './rspack.base.config';
import { createDevelopmentConfig } from './rspack.development.config';
import { createProductionConfig } from './rspack.prod.config';

import type {
  Compiler,
  RspackOptions,
  RspackPluginInstance,
} from '@rspack/core';

const BUILD_BUNDLE_UPDATE = process.env.BUILD_BUNDLE_UPDATE === 'true';

class FileHashMetadataPlugin implements RspackPluginInstance {
  apply(compiler: Compiler): void {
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

interface IDesktopConfigOptions {
  basePath: string;
  platform?: string;
}

export function createDesktopConfig({
  basePath,
  platform = 'desktop',
}: IDesktopConfigOptions): RspackOptions {
  const baseConfig = createBaseConfig({
    platform,
    basePath,
    target: ['web', 'es2022'],
    swcTargets: { chrome: '142' },
    enableImportMetaCompat: true,
    enableSentryMinimalCompat: true,
    removeFirstPartyConsole: true,
  });

  const commonDesktopConfig: RspackOptions = {
    externals: {
      '@onekeyfe/hd-transport-electron':
        'commonjs @onekeyfe/hd-transport-electron',
      '@stoprocent/noble': 'commonjs @stoprocent/noble',
      '@stoprocent/bluetooth-hci-socket':
        'commonjs @stoprocent/bluetooth-hci-socket',
    },
  };

  switch (nodeEnv) {
    case 'production':
      return merge(
        baseConfig,
        createProductionConfig({ platform, basePath }),
        commonDesktopConfig,
        {
          optimization: {
            // The wasm glue and its .wasm URL reference each other; RealContentHashPlugin cannot order the cycle.
            realContentHash: false,
            runtimeChunk: 'single',
            splitChunks: {
              cacheGroups: {
                phosphorLitRuntime: {
                  // WalletConnect loads icons individually. Their packaged Lit
                  // runtime is shared by those asynchronous imports.
                  test: /[\\/]node_modules[\\/]@phosphor-icons[\\/]webcomponents[\\/]dist[\\/]node_modules[\\/]/,
                  name: 'vendor-phosphor-lit',
                  chunks: 'async' as const,
                  enforce: true,
                  priority: 25,
                  reuseExistingChunk: true,
                },
              },
            },
          },
          output: {
            crossOriginLoading: 'anonymous',
          },
          plugins: [
            new rspack.SubresourceIntegrityPlugin({
              hashFuncNames: ['sha384'],
              htmlPlugin: 'html-webpack-plugin',
              enabled: 'auto',
            }),
            BUILD_BUNDLE_UPDATE ? new FileHashMetadataPlugin() : undefined,
          ].filter(Boolean),
        },
      );
    case 'development':
    default:
      return merge(
        baseConfig,
        createDevelopmentConfig({ basePath }),
        commonDesktopConfig,
        {
          devtool: 'cheap-module-source-map',
          devServer: {
            open: false,
            proxy: [
              {
                context: (pathname: string) =>
                  /^\/__onekey_firmware_config\/(?:pre-)?config\.json$/.test(
                    pathname,
                  ),
                target: 'https://data.onekey.so',
                changeOrigin: true,
                pathRewrite: { '^/__onekey_firmware_config': '' },
              },
            ],
            historyApiFallback: {
              rewrites: [
                { from: /^\/market\/stock\/[^/]+\/?$/, to: '/index.html' },
              ],
            },
          },
        },
      );
  }
}

export default createDesktopConfig;
