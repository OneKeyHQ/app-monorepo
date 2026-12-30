const isMacCatalystBuild = process.env.ONEKEY_MAC_CATALYST === '1';

// These bundled or transitive native binaries lack Mac Catalyst slices.
const macCatalystExcludedDependencies = [
  '@onekeyfe/react-native-lite-card',
  '@onekeyfe/react-native-sni-connect',
  '@onramper/onramper-react-native',
  '@phantom/react-native-juicebox-sdk',
  '@shopify/react-native-skia',
  '@walletconnect/react-native-compat',
  'jpush-react-native',
];

const dependencies = {
  // Install attribution is iOS-only. Do not ship Android's advertising SDK.
  '@tiktok-for-business/react-native-sdk': {
    platforms: {
      android: null,
      ...(isMacCatalystBuild ? { ios: null } : {}),
    },
  },
  '@react-native-google-signin/google-signin': {
    platforms: {
      // ios: null,
    },
  },
  'jpush-react-native': {
    platforms: {
      android: {
        packageImportPath:
          'import com.margelo.nitro.reactnativejpush.ReactNativeJpushPackage;',
        packageInstance: 'new ReactNativeJpushPackage()',
      },
    },
  },
  'react-native-check-biometric-auth-changed': {
    platforms: {
      android: null,
    },
  },
};

if (isMacCatalystBuild) {
  macCatalystExcludedDependencies.forEach((dependency) => {
    dependencies[dependency] = {
      platforms: {
        ios: null,
      },
    };
  });
}

module.exports = {
  reactNativePath: '../../node_modules/react-native',
  dependencies,
};
