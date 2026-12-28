const path = require('path');

const {
  NATIVE_ASSET_REGISTRY,
  WEB_ASSET_REGISTRY,
} = require('../module-resolver/web-asset-registry');
const { iconAssetsAlias } = require('../onekey-icons/build');

function createBaseResolveOptions({
  basePath,
  enableSentryMinimalCompat,
  excludeChainRuntimes,
  extensions,
}) {
  return {
    mainFields: ['browser', 'module', 'main'],
    aliasFields: ['browser', 'module', 'main'],
    extensions,
    symlinks: true,
    alias: {
      ...iconAssetsAlias,
      'react-native$': 'react-native-web',
      'react-native-fast-image': path.join(
        __dirname,
        '../module-resolver/react-native-fast-image-mock',
      ),
      'react-native-keyboard-controller': path.join(
        __dirname,
        '../module-resolver/react-native-keyboard-controller-mock',
      ),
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
      // React Native 0.88 removed both asset registry paths below, but some
      // third-party web entries (graphics and svg libraries) still import them.
      'react-native/Libraries/Image/AssetRegistry$': WEB_ASSET_REGISTRY,
      [`${NATIVE_ASSET_REGISTRY}$`]: WEB_ASSET_REGISTRY,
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
      ...(enableSentryMinimalCompat
        ? {
            '@sentry/minimal$': path.join(
              __dirname,
              '../module-resolver/sentry-minimal-compat',
            ),
          }
        : {}),
      // Empty modules: the chain wasm and its workers stay out of the bundle.
      ...(excludeChainRuntimes
        ? {
            '@onekeyfe/zcash-runtime': false,
            '@onekeyfe/zcash-keys': false,
            '@onekeyfe/monero-runtime': false,
          }
        : {}),
      'bn.js$': require.resolve('bn.js'),
      // algosdk's browser field value ('.': 'dist/browser/algosdk.min.js') lacks
      // the './' prefix; rspack's strict resolver fails on it, so bare 'algosdk'
      // cannot resolve. Pin the entry to the ESM build (same file kit-bg imports
      // directly), keeping a single algosdk module graph in the bundle.
      'algosdk$': require.resolve('algosdk/dist/esm/index.js'),
      // @walletconnect/pay (bundled into @reown/walletkit >=1.5) imports
      // 'brotli/decompress' without an extension from an ESM context; brotli
      // has no exports map, so strict fully-specified resolution fails. Pin
      // the file directly.
      'brotli/decompress$': require.resolve('brotli/decompress.js'),
    },
    fallback: {
      crypto:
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
    fullySpecified: false,
  };
}

module.exports = { createBaseResolveOptions };
