const fs = require('fs');
const path = require('path');

const {
  getWindowsBindingPath,
  verifyWindowsBinding,
} = require('./ensure-runtime-noble');

// Electron fuses are configured declaratively via the `electronFuses`
// property in electron-builder-base.config.js.

exports.default = async function fileOperation(context) {
  // https://www.electron.build/app-builder-lib.typealias.electronplatformname
  // ElectronPlatformName: "darwin" | "linux" | "win32" | "mas"
  const { electronPlatformName, appOutDir } = context;
  const appName = context.packager.appInfo.productFilename;
  if (electronPlatformName === 'mas' && appOutDir.endsWith('universal')) {
    const appPath = `${appOutDir}/${appName}.app`;
    console.log('remove file start..');
    const ethereumCryptographyFilePath = path.join(
      appPath,
      'Contents/Resources/app.asar.unpacked/node_modules/ethereum-cryptography/node_modules/secp256k1/build/node_gyp_bins',
    );
    const keccakFilePath = path.join(
      appPath,
      'Contents/Resources/app.asar.unpacked/node_modules/keccak/build/node_gyp_bins',
    );
    if (fs.existsSync(ethereumCryptographyFilePath)) {
      fs.rmSync(ethereumCryptographyFilePath, { recursive: true });
    }
    if (fs.existsSync(keccakFilePath)) {
      fs.rmSync(keccakFilePath, { recursive: true });
    }
    console.log('remove file finish..');
  }

  if (electronPlatformName === 'win32') {
    const { Arch } = require('electron-builder');
    const architecture = Arch[context.arch];
    const staged = getWindowsBindingPath(architecture);
    verifyWindowsBinding(staged, architecture);
    const packaged = path.join(
      appOutDir,
      'resources/app.asar.unpacked/node_modules/@stoprocent/noble/build/Release/binding.node',
    );
    fs.mkdirSync(path.dirname(packaged), { recursive: true });
    fs.copyFileSync(staged, packaged);
    verifyWindowsBinding(packaged, architecture);
  }
};
