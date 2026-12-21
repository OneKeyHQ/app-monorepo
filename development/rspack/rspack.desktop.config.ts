import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

import { rspack } from '@rspack/core';
import stringify from 'fast-safe-stringify';
import { merge } from 'webpack-merge';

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

// Installer-only icon assets excluded from app.asar by electron-builder-files.config.js.
// Omitted only from OTA bundle output (FileHashMetadataPlugin) while preserving
// runtime icons (512x512.png, favicon/**) and leaving installer packaging untouched.
const OTA_EXCLUDED_INSTALLER_ICONS = new Set([
  'static/images/icons/512x512.icns',
  'static/images/icons/512x512@2x.png',
  'static/images/icons/background.tiff',
  'static/images/icons/dmg.icns',
  'static/images/icons/icon.icns',
  'static/images/icons/installerIcon.ico',
  'static/images/icons/installerSidebar.bmp',
]);

function copyRecursiveSync(
  src: string,
  dest: string,
  shouldSkip?: (srcPath: string) => boolean,
): void {
  if (shouldSkip?.(src)) {
    return;
  }
  const exists = fs.existsSync(src);
  const stats = exists && fs.statSync(src);
  const isDirectory = exists && stats && stats.isDirectory();
  if (isDirectory) {
    fs.mkdirSync(dest, { recursive: true });
    fs.readdirSync(src).forEach((childItemName) => {
      copyRecursiveSync(
        path.join(src, childItemName),
        path.join(dest, childItemName),
        shouldSkip,
      );
    });
  } else {
    fs.copyFileSync(src, dest);
  }
}

class FileHashMetadataPlugin implements RspackPluginInstance {
  apply(compiler: Compiler): void {
    compiler.hooks.afterEmit.tapAsync(
      'FileHashMetadataPlugin',
      (compilation, callback) => {
        const outputPath = compilation.outputOptions.path;
        if (!outputPath) {
          callback();
          return;
        }
        const destStaticPath = path.join(outputPath, 'static');
        const srcStaticPath = path.join(outputPath, '..', 'public', 'static');

        if (!fs.existsSync(path.join(destStaticPath, 'js-sdk'))) {
          copyRecursiveSync(
            path.join(srcStaticPath, 'js-sdk'),
            path.join(destStaticPath, 'js-sdk'),
          );
        }

        if (!fs.existsSync(path.join(destStaticPath, 'images'))) {
          copyRecursiveSync(
            path.join(srcStaticPath, 'images'),
            path.join(destStaticPath, 'images'),
            (candidateSrc) => {
              const relFromStatic = path
                .relative(srcStaticPath, candidateSrc)
                .split(path.sep)
                .join('/');
              return OTA_EXCLUDED_INSTALLER_ICONS.has(
                `static/${relFromStatic}`,
              );
            },
          );
        }

        if (!fs.existsSync(path.join(destStaticPath, 'preload.js'))) {
          fs.copyFileSync(
            path.join(srcStaticPath, 'preload.js'),
            path.join(destStaticPath, 'preload.js'),
          );
        }

        const metadata: Record<string, string> = {};

        const isIgnoreFile = (relativePath: string): boolean => {
          return (
            relativePath.endsWith('.DS_Store') ||
            relativePath.endsWith('.js.LICENSE.txt') ||
            relativePath.endsWith('.LICENSE.txt') ||
            relativePath.endsWith('.js.map') ||
            relativePath.endsWith('.css.map') ||
            relativePath === 'metadata.json' ||
            OTA_EXCLUDED_INSTALLER_ICONS.has(relativePath) ||
            relativePath === 'static/bin' ||
            relativePath.startsWith('static/bin/')
          );
        };

        function hashFile(filePath: string, relativePath: string): void {
          try {
            const stats = fs.statSync(filePath);
            if (stats.isFile()) {
              if (isIgnoreFile(relativePath)) {
                return;
              }
              const fileContent = fs.readFileSync(filePath);
              const hash = crypto
                .createHash('sha512')
                .update(fileContent)
                .digest('hex');
              const normalizedRelPath = relativePath.split(path.sep).join('/');
              metadata[normalizedRelPath] = hash;
            } else if (stats.isDirectory()) {
              const files = fs.readdirSync(filePath).toSorted();
              files.forEach((file) => {
                const relPath = path
                  .join(relativePath, file)
                  .split(path.sep)
                  .join('/');
                if (!isIgnoreFile(relPath)) {
                  hashFile(path.join(filePath, file), relPath);
                }
              });
            }
          } catch (error) {
            console.warn(
              `Failed to hash path ${filePath}:`,
              (error as Error).message,
            );
          }
        }

        const assets = compilation.getAssets();
        assets.forEach((asset) => {
          const filePath = path.join(outputPath, asset.name);
          hashFile(filePath, asset.name);
        });

        hashFile(outputPath, '');

        const sortedMetadata: Record<string, string> = {};
        Object.keys(metadata)
          .toSorted()
          .forEach((key) => {
            sortedMetadata[key] = metadata[key];
          });

        const metadataPath = path.join(outputPath, 'metadata.json');
        fs.writeFileSync(
          metadataPath,
          stringify.stableStringify(sortedMetadata, undefined, 2),
        );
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
            moduleIds: 'deterministic',
            chunkIds: 'deterministic',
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
