const path = require('path');

const fs = require('fs-extra');

const { stripProductionArtifacts } = require('./finalize-production-assets');

const root = path.join(__dirname, '..');
const webBuildDir = path.join(root, 'web-build');
const appBuildDir = path.join(root, 'app', 'build');
const publicStaticDir = path.join(root, 'public', 'static');
const appBuildStaticDir = path.join(appBuildDir, 'static');

const EXCLUDED_STATIC_RELATIVE_PATHS = new Set([
  'preload-webview-test.js',
  'js-sdk/onekey-js-sdk.js',
  'js-sdk/onekey-js-sdk.js.map',
  'js-sdk/onekey-js-sdk.min.js',
  'js-sdk/onekey-js-sdk.min.js.map',
]);

function isExcludedDesktopStaticAsset(relativeStaticPath) {
  if (!relativeStaticPath) {
    return false;
  }
  const normalized = relativeStaticPath
    .replaceAll('\\', '/')
    .replace(/^\/+/, '');
  if (!normalized) {
    return false;
  }
  if (path.posix.basename(normalized) === '.DS_Store') {
    return true;
  }
  return EXCLUDED_STATIC_RELATIVE_PATHS.has(normalized);
}

async function copyDesktopStaticAssets({
  srcStaticDir = publicStaticDir,
  destStaticDir = appBuildStaticDir,
} = {}) {
  if (!(await fs.pathExists(srcStaticDir))) {
    console.log(`Info: No ${srcStaticDir} found to copy.`);
    return false;
  }
  console.log(`Copying ${srcStaticDir} to ${destStaticDir}...`);
  await fs.copy(srcStaticDir, destStaticDir, {
    filter: (srcPath) => {
      const relative = path.relative(srcStaticDir, srcPath);
      return !isExcludedDesktopStaticAsset(relative);
    },
  });
  return true;
}

async function postBuild() {
  try {
    // The old script did `mv ./web-build ./app/build`.
    // Move the Rspack renderer output from web-build to app/build.
    if (await fs.pathExists(webBuildDir)) {
      console.log(`Moving ${webBuildDir} to ${appBuildDir}...`);
      // Remove existing app/build if it exists
      await fs.remove(appBuildDir);
      // Move web-build to app/build
      await fs.move(webBuildDir, appBuildDir);
    } else {
      console.error(
        `Error: Source directory ${webBuildDir} does not exist. Rspack build might have failed.`,
      );
      process.exit(1);
    }

    await copyDesktopStaticAssets();

    stripProductionArtifacts(appBuildDir, 'Desktop packaged renderer assets');

    console.log('Post-renderer build steps completed successfully.');
  } catch (err) {
    console.error('Error during post-renderer build steps:', err);
    process.exit(1);
  }
}

if (require.main === module) {
  void postBuild();
}

module.exports = {
  copyDesktopStaticAssets,
  isExcludedDesktopStaticAsset,
  postBuild,
};
