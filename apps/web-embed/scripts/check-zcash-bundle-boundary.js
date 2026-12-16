/* eslint-disable onekey/no-raw-error */
// Mobile Zcash and Monero now run natively via @onekeyfe/react-native-privacy-chain (Nitro C++).
// This guard verifies that none of the Zcash/Monero WASM runtimes leak back into mobile web-embed OTA bundles.
const fs = require('fs');
const path = require('path');

const buildDir = path.resolve(__dirname, '../web-build');
const forbiddenMarkers = [
  'onekey_zcash_keys',
  'onekey_zcash_runtime',
  'onekey_monero_runtime',
  '__onekeyZcashSdkStateV2',
];

function collectJavaScriptFiles(directoryPath) {
  return fs
    .readdirSync(directoryPath, { withFileTypes: true })
    .flatMap((entry) => {
      const entryPath = path.join(directoryPath, entry.name);
      if (entry.isDirectory()) {
        return collectJavaScriptFiles(entryPath);
      }
      return entry.isFile() && entry.name.endsWith('.js') ? [entryPath] : [];
    });
}

function checkZcashBundleBoundary() {
  const javaScriptFiles = collectJavaScriptFiles(buildDir);
  const violations = [];

  for (const filePath of javaScriptFiles) {
    const source = fs.readFileSync(filePath);
    for (const marker of forbiddenMarkers) {
      if (source.includes(marker)) {
        violations.push({
          file: path.relative(buildDir, filePath),
          marker,
        });
      }
    }
  }

  if (violations.length > 0) {
    const summary = violations
      .map((v) => `${v.file} (matched "${v.marker}")`)
      .join(', ');
    throw new Error(
      `Forbidden privacy-chain WASM runtime leaked into mobile web-embed: ${summary}`,
    );
  }

  console.log(
    `Verified mobile web-embed excludes Zcash/Monero WASM runtimes across ${javaScriptFiles.length} JS files.`,
  );
}

if (require.main === module) {
  checkZcashBundleBoundary();
}

module.exports = { checkZcashBundleBoundary };
