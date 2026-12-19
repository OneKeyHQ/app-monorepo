const fs = require('fs');
const os = require('os');
const path = require('path');

const { baseFiles } = require('../electron-builder-files.config');

const { stripProductionArtifacts } = require('./finalize-production-assets');
const {
  copyDesktopStaticAssets,
  isExcludedDesktopStaticAsset,
} = require('./finalize-renderer-assets');

function writeFixture(rootDir, relativePath, content = 'fixture') {
  const fullPath = path.join(rootDir, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf8');
}

describe('desktop packaged static asset filtering', () => {
  test('identifies non-production and duplicate js-sdk static assets for exclusion', () => {
    expect(isExcludedDesktopStaticAsset('preload-webview-test.js')).toBe(true);
    expect(isExcludedDesktopStaticAsset('js-sdk/onekey-js-sdk.js')).toBe(true);
    expect(isExcludedDesktopStaticAsset('js-sdk/onekey-js-sdk.min.js')).toBe(
      true,
    );
    expect(isExcludedDesktopStaticAsset('js-sdk/onekey-js-sdk.js.map')).toBe(
      true,
    );
    expect(
      isExcludedDesktopStaticAsset('js-sdk\\onekey-js-sdk.min.js.map'),
    ).toBe(true);
    expect(isExcludedDesktopStaticAsset('images/.DS_Store')).toBe(true);

    expect(isExcludedDesktopStaticAsset('preload.js')).toBe(false);
    expect(isExcludedDesktopStaticAsset('js-sdk/iframe.html')).toBe(false);
    expect(isExcludedDesktopStaticAsset('js-sdk/js/iframe.123.js')).toBe(false);
    expect(isExcludedDesktopStaticAsset('udev/99-onekey.rules')).toBe(false);
  });

  test('copies only production static assets and strips maps/licenses', async () => {
    const tmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'finalize-renderer-assets-test-'),
    );
    try {
      const srcStaticDir = path.join(tmpDir, 'public', 'static');
      const destStaticDir = path.join(tmpDir, 'app', 'build', 'static');

      writeFixture(srcStaticDir, 'preload.js', 'preload');
      writeFixture(srcStaticDir, 'preload-webview-test.js', 'dev-only test');
      writeFixture(srcStaticDir, '.DS_Store', 'finder');
      writeFixture(srcStaticDir, 'udev/99-onekey.rules', 'SUBSYSTEM=="usb"');
      writeFixture(srcStaticDir, 'js-sdk/iframe.html', '<html></html>');
      writeFixture(srcStaticDir, 'js-sdk/js/iframe.123.js', 'iframe');
      writeFixture(srcStaticDir, 'js-sdk/js/iframe.123.js.map', '{}');
      writeFixture(srcStaticDir, 'js-sdk/js/iframe.123.js.LICENSE.txt', 'MIT');
      writeFixture(srcStaticDir, 'js-sdk/data/coins/bitcoin.json', '{}');
      writeFixture(srcStaticDir, 'js-sdk/onekey-js-sdk.js', 'duplicate');
      writeFixture(srcStaticDir, 'js-sdk/onekey-js-sdk.min.js', 'duplicate');

      await copyDesktopStaticAssets({ srcStaticDir, destStaticDir });
      stripProductionArtifacts(destStaticDir, 'test static assets');

      expect(fs.existsSync(path.join(destStaticDir, 'preload.js'))).toBe(true);
      expect(
        fs.existsSync(path.join(destStaticDir, 'udev/99-onekey.rules')),
      ).toBe(true);
      expect(
        fs.existsSync(path.join(destStaticDir, 'js-sdk/iframe.html')),
      ).toBe(true);
      expect(
        fs.existsSync(path.join(destStaticDir, 'js-sdk/js/iframe.123.js')),
      ).toBe(true);
      expect(
        fs.existsSync(
          path.join(destStaticDir, 'js-sdk/data/coins/bitcoin.json'),
        ),
      ).toBe(true);

      expect(
        fs.existsSync(path.join(destStaticDir, 'preload-webview-test.js')),
      ).toBe(false);
      expect(fs.existsSync(path.join(destStaticDir, '.DS_Store'))).toBe(false);
      expect(
        fs.existsSync(path.join(destStaticDir, 'js-sdk/onekey-js-sdk.js')),
      ).toBe(false);
      expect(
        fs.existsSync(path.join(destStaticDir, 'js-sdk/onekey-js-sdk.min.js')),
      ).toBe(false);
      expect(
        fs.existsSync(path.join(destStaticDir, 'js-sdk/js/iframe.123.js.map')),
      ).toBe(false);
      expect(
        fs.existsSync(
          path.join(destStaticDir, 'js-sdk/js/iframe.123.js.LICENSE.txt'),
        ),
      ).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('keeps packaging guards in electron-builder-files baseFiles', () => {
    expect(baseFiles).toContain('!build/static/js-sdk/onekey-js-sdk*.js');
    expect(baseFiles).toContain('!build/static/preload-webview-test.js');
  });
});
