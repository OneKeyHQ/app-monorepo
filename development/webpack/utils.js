const uniq = require('lodash/uniq');

const { developmentConsts } = require('../babelTools');

const { EXT_CHANNEL, TARGET_BROWSER } = require('./constant');

exports.createResolveExtensions = function ({ platform, configName }) {
  const result = uniq([
    // .chrome-ext.ts, .edge-ext.ts
    ...(EXT_CHANNEL && TARGET_BROWSER
      ? ['.ts', '.tsx', '.js', '.jsx'].map(
          (ext) => `.${TARGET_BROWSER}-${platform}${ext}`,
        )
      : []),
    // .ext-bg-v3.ts
    ...(configName && platform === 'ext' && developmentConsts.isManifestV3
      ? ['.ts', '.tsx', '.js', '.jsx'].map(
          (ext) => `.${platform}-${configName}-v3${ext}`,
        )
      : []),
    // .ext-ui.ts, .ext-bg.ts
    ...(configName
      ? ['.ts', '.tsx', '.js', '.jsx'].map(
          (ext) => `.${platform}-${configName}${ext}`,
        )
      : []),
    // .ext.ts, .web.ts, .desktop.ts, .android.ts, .ios.ts, .native.ts
    ...['.ts', '.tsx', '.js', '.jsx'].map((ext) => `.${platform}${ext}`),
    ...(platform === developmentConsts.platforms.web ||
    platform === developmentConsts.platforms.webEmbed
      ? [
          '.web-only.ts',
          '.web-only.tsx',
          '.web-only.mjs',
          '.web-only.js',
          '.web-only.jsx',
        ]
      : []),
    '.web.ts',
    '.web.tsx',
    '.web.mjs',
    '.web.js',
    '.web.jsx',
    '.ts',
    '.tsx',
    '.mjs',
    '.cjs',
    '.js',
    '.jsx',
    '.json',
    '.wasm',
    '.d.ts',
  ]);
  console.log('createResolveExtensions>>>>>>', platform, configName, result);
  return result;
};

exports.getOutputFolder = function () {
  const buildTargetBrowser = TARGET_BROWSER;
  return `${buildTargetBrowser}_v3`;
};
