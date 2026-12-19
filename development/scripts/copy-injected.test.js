const fs = require('fs');
const os = require('os');
const path = require('path');

const { copyDesktopJsSdkAssets } = require('./copy-injected');

function writeFixture(rootDir, relativePath, content = 'fixture') {
  const fullPath = path.join(rootDir, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf8');
}

describe('copyDesktopJsSdkAssets', () => {
  test('copies only iframe.html, js/, and data/ while skipping onekey-js-sdk bundles and maps', () => {
    const tmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'copy-injected-test-'),
    );
    try {
      const srcDir = path.join(tmpDir, 'build');
      const destDir = path.join(tmpDir, 'public-js-sdk');

      writeFixture(srcDir, 'iframe.html', '<html>iframe</html>');
      writeFixture(srcDir, 'js/iframe.abc123.js', 'console.log("iframe");');
      writeFixture(srcDir, 'js/iframe.abc123.js.map', '{}');
      writeFixture(srcDir, 'js/iframe.abc123.js.LICENSE.txt', 'MIT');
      writeFixture(srcDir, 'data/coins/bitcoin.json', '{}');
      writeFixture(srcDir, 'data/messages/messages.json', '{}');
      writeFixture(srcDir, 'onekey-js-sdk.js', 'large sdk');
      writeFixture(srcDir, 'onekey-js-sdk.js.map', 'large sdk map');
      writeFixture(srcDir, 'onekey-js-sdk.min.js', 'min sdk');
      writeFixture(srcDir, 'onekey-js-sdk.min.js.map', 'min sdk map');

      // Seed stale files in destDir to ensure upgrades remove old hashes and SDK bundles.
      writeFixture(destDir, 'onekey-js-sdk.js', 'stale sdk');
      writeFixture(destDir, 'onekey-js-sdk.min.js', 'stale min sdk');
      writeFixture(destDir, 'js/iframe.oldhash.js', 'stale iframe');

      copyDesktopJsSdkAssets({ srcDir, destDir, log: () => {} });

      expect(fs.existsSync(path.join(destDir, 'iframe.html'))).toBe(true);
      expect(fs.existsSync(path.join(destDir, 'js/iframe.abc123.js'))).toBe(
        true,
      );
      expect(fs.existsSync(path.join(destDir, 'data/coins/bitcoin.json'))).toBe(
        true,
      );
      expect(
        fs.existsSync(path.join(destDir, 'data/messages/messages.json')),
      ).toBe(true);

      expect(fs.existsSync(path.join(destDir, 'onekey-js-sdk.js'))).toBe(false);
      expect(fs.existsSync(path.join(destDir, 'onekey-js-sdk.js.map'))).toBe(
        false,
      );
      expect(fs.existsSync(path.join(destDir, 'onekey-js-sdk.min.js'))).toBe(
        false,
      );
      expect(
        fs.existsSync(path.join(destDir, 'onekey-js-sdk.min.js.map')),
      ).toBe(false);
      expect(fs.existsSync(path.join(destDir, 'js/iframe.oldhash.js'))).toBe(
        false,
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('fails loudly if required iframe assets are missing from hd-web-sdk build', () => {
    const tmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'copy-injected-missing-'),
    );
    try {
      const srcDir = path.join(tmpDir, 'build');
      const destDir = path.join(tmpDir, 'public-js-sdk');
      writeFixture(srcDir, 'onekey-js-sdk.js', 'sdk');

      expect(() =>
        copyDesktopJsSdkAssets({ srcDir, destDir, log: () => {} }),
      ).toThrow('Missing required hd-web-sdk iframe asset "iframe.html"');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
