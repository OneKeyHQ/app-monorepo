const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function copyRecursiveSync(src, dest) {
  const exists = fs.existsSync(src);
  const stats = exists && fs.statSync(src);
  const isDirectory = exists && stats && stats.isDirectory();
  if (isDirectory) {
    fs.mkdirSync(dest, { recursive: true });
    fs.readdirSync(src).forEach((childItemName) => {
      copyRecursiveSync(
        path.join(src, childItemName),
        path.join(dest, childItemName),
      );
    });
  } else if (exists) {
    fs.copyFileSync(src, dest);
  }
}

function isIgnoreFile(filePath) {
  return (
    filePath.endsWith('.DS_Store') ||
    filePath.endsWith('.LICENSE.txt') ||
    filePath.endsWith('.css.map') ||
    filePath.endsWith('.js.map')
  );
}

/**
 * @param {{ outputPath?: string; assetNames?: string[] }} options
 */
function writeDesktopBundleMetadata({ outputPath, assetNames = [] }) {
  if (!outputPath) {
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
    );
  }

  if (!fs.existsSync(path.join(destStaticPath, 'preload.js'))) {
    fs.mkdirSync(destStaticPath, { recursive: true });
    fs.copyFileSync(
      path.join(srcStaticPath, 'preload.js'),
      path.join(destStaticPath, 'preload.js'),
    );
  }

  const metadata = {};

  function hashFile(filePath, relativePath) {
    try {
      const stats = fs.statSync(filePath);
      if (stats.isFile()) {
        if (isIgnoreFile(filePath)) {
          return;
        }
        const fileContent = fs.readFileSync(filePath);
        const hash = crypto
          .createHash('sha512')
          .update(fileContent)
          .digest('hex');
        metadata[relativePath] = hash;
      } else if (stats.isDirectory()) {
        const files = fs.readdirSync(filePath);
        files.forEach((file) => {
          if (!isIgnoreFile(file)) {
            const fullPath = path.join(filePath, file);
            const relPath = path.join(relativePath, file);
            hashFile(fullPath, relPath);
          }
        });
      }
    } catch (error) {
      console.warn(`Failed to hash path ${filePath}:`, error.message);
    }
  }

  assetNames.forEach((assetName) => {
    const filePath = path.join(outputPath, assetName);
    hashFile(filePath, assetName);
  });

  hashFile(outputPath, '');

  const metadataPath = path.join(outputPath, 'metadata.json');
  fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2));
}

module.exports = {
  isIgnoreFile,
  writeDesktopBundleMetadata,
};
