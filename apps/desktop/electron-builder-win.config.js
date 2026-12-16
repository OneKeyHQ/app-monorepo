// oxlint-disable no-template-curly-in-string -- electron-builder template syntax
const baseElectronBuilderConfig = require('./electron-builder-base.config');
const {
  baseFiles,
  winExcludePrebuilds,
} = require('./electron-builder-files.config');
const DLLs = require('./electron-dll.config');

module.exports = {
  ...baseElectronBuilderConfig,
  asarUnpack: [
    '**/node_modules/@stoprocent/noble/**/*',
    '**/node_modules/@stoprocent/bluetooth-hci-socket/**',
    '**/node_modules/@onekeyfe/electron-privacy-chain/prebuilds/**/*.node',
  ],

  nsis: {
    oneClick: false,
    include: 'installer.nsh',
    installerSidebar: 'app/build/static/images/icons/installerSidebar.bmp',
    installerIcon: 'app/build/static/images/icons/installerIcon.ico',
    uninstallerIcon: 'app/build/static/images/icons/installerIcon.ico',
    deleteAppDataOnUninstall: true,
  },
  win: {
    files: [...baseFiles, ...winExcludePrebuilds],
    extraResources: [
      {
        from: 'app/build/static/bin/bridge/win-${arch}',
        to: 'bin/bridge',
      },
      // App-owned Windows pairing helper, staged with static resources.
      // Keep it outside ASAR so the SDK can spawn it.
      {
        from: 'app/build/static/bin/ble-pair/win-${arch}',
        to: 'bin/ble-pair',
      },
    ],
    extraFiles: [
      ...DLLs,
      {
        from: 'resources/windows/notificationIcon.png',
        to: 'resources/windows/notificationIcon.png',
      },
    ],
    icon: 'app/build/static/images/icons/installerIcon.ico',
    artifactName: 'OneKey-Wallet-${version}-win-${arch}.${ext}',
    verifyUpdateCodeSignature: false,
    target: [{ target: 'nsis', arch: ['x64', 'arm64'] }],
  },
};
