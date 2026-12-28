/* eslint-disable no-template-curly-in-string */
const baseElectronBuilderConfig = require('./electron-builder-base.config');
const {
  baseFiles,
  macExcludePrebuilds,
  winExcludePrebuilds,
  linuxExcludePrebuilds,
} = require('./electron-builder-files.config');
const DLLs = require('./electron-dll.config');
const { getPath } = require('./scripts/utils');

module.exports = {
  ...baseElectronBuilderConfig,
  'dmg': {
    'sign': false,
    'title': '${productName}',
    // The window takes its size from the background's 1x picture (800x432);
    // the icon positions below are drawn to match it.
    'iconSize': 200,
    'iconTextSize': 16,
    'contents': [
      {
        'x': 600,
        'y': 206,
        'type': 'link',
        'path': '/Applications',
      },
      {
        'x': 200,
        'y': 206,
        'type': 'file',
      },
    ],
    'icon': 'app/build/static/images/icons/dmg.icns',
    'background': 'app/build/static/images/icons/background.tiff',
  },
  'nsis': {
    'oneClick': false,
    'include': 'installer.nsh',
    'installerSidebar': 'app/build/static/images/icons/installerSidebar.bmp',
    'installerIcon': 'app/build/static/images/icons/installerIcon.ico',
    'uninstallerIcon': 'app/build/static/images/icons/installerIcon.ico',
    'deleteAppDataOnUninstall': true,
  },
  'mac': {
    'files': [...baseFiles, ...macExcludePrebuilds],
    'x64ArchFiles': '*',
    'extraResources': [
      {
        'from': 'app/build/static/bin/bridge/mac-${arch}',
        'to': 'bin/bridge',
      },
      {
        'from': 'native-modules/sidebar-glass/build',
        'to': 'sidebar-glass',
        'filter': ['sidebar_glass.node'],
      },
      {
        'from': 'resources/icons/Assets.car',
        'to': 'Assets.car',
      },
    ],
    'icon': 'app/build/static/images/icons/icon.icns',
    'artifactName': 'OneKey-Wallet-${version}-mac-${arch}.${ext}',
    'hardenedRuntime': true,
    'gatekeeperAssess': true, // Changed from false - required for CloudKit with Developer ID
    'darkModeSupport': false,
    'category': 'productivity',
    'target': [
      { target: 'dmg', arch: ['x64', 'arm64', 'universal'] },
      { target: 'zip', arch: ['x64', 'arm64', 'universal'] },
    ],
    'entitlements': getPath('entitlements.mac.plist'),
    'entitlementsInherit': getPath('entitlements.mac.inherit.plist'), // Simplified entitlements for Helper processes
    // Provisioning profile for CloudKit support with Developer ID
    // Injected by CI workflow from GitHub Secrets: DESKTOP_ISO_PROVISION_PROFILE_BASE64
    // Profile name in Apple Developer: OneKeyDesktop_DeveloperID_26/11/03
    'provisioningProfile': getPath(
      'OneKey_Desktop_DeveloperId.provisionprofile',
    ),
    'extendInfo': {
      'CFBundleIconName': 'OneKeyLogo',
      'NSCameraUsageDescription': 'Please allow OneKey to use your camera',
      'NSMicrophoneUsageDescription':
        'Please allow OneKey to use your microphone',
      'NSBluetoothAlwaysUsageDescription':
        'OneKey wallet needs Bluetooth access to communicate with hardware wallets',
      'NSBluetoothPeripheralUsageDescription':
        'OneKey wallet needs Bluetooth access to discover and connect with hardware wallets',
    },
  },
  'win': {
    'files': [...baseFiles, ...winExcludePrebuilds],
    'extraResources': [
      {
        'from': 'app/build/static/bin/bridge/win-${arch}',
        'to': 'bin/bridge',
      },
    ],
    'extraFiles': [
      ...DLLs,
      {
        'from': 'resources/windows/notificationIcon.png',
        'to': 'resources/windows/notificationIcon.png',
      },
    ],
    'icon': 'app/build/static/images/icons/installerIcon.ico',
    'artifactName': 'OneKey-Wallet-${version}-win-${arch}.${ext}',
    'verifyUpdateCodeSignature': false,
    'target': [{ target: 'nsis', arch: ['x64', 'arm64'] }],
  },
  'linux': {
    'files': [...baseFiles, ...linuxExcludePrebuilds],
    'extraResources': [
      {
        'from': 'app/build/static/bin/bridge/linux-${arch}',
        'to': 'bin/bridge',
      },
      {
        'from': 'app/build/static/udev/99-onekey.rules',
        'to': 'static/udev/99-onekey.rules',
      },
    ],
    'icon': 'app/build/static/images/icons/512x512.png',
    'artifactName': 'OneKey-Wallet-${version}-linux-${arch}.${ext}',
    'executableName': 'onekey-wallet',
    'category': 'Utility',
    'target': ['AppImage'],
  },
};
