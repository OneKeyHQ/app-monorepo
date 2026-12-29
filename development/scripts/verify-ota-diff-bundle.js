/* eslint-disable onekey/no-raw-error */
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  reconstructFromDiffBundle,
  sha256Buffer,
  SUPPORTED_APP_TYPES,
} = require('./generate-ota-diff-bundle');

function extractZip(file, dir) {
  const list = execFileSync('unzip', ['-Z', '-l', file], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  assert(!/^l/m.test(list), 'Symlink in OTA ZIP');
  execFileSync('unzip', ['-q', file, '-d', dir], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function listFiles(dir) {
  return fs
    .readdirSync(dir, { recursive: true })
    .filter((name) => {
      const stat = fs.lstatSync(path.join(dir, name));
      assert(stat.isDirectory() || stat.isFile(), 'Unexpected OTA file type');
      return stat.isFile();
    })
    .toSorted();
}

function verifyOtaDiffBundle({
  appType,
  baseDir,
  zipDir,
  appVersion,
  buildNumber,
  bundleVersion,
}) {
  assert(SUPPORTED_APP_TYPES.includes(appType));
  const identity = { appType, appVersion, buildNumber, bundleVersion };
  const checkFile = (file, descriptor) => {
    const info = JSON.parse(
      fs.readFileSync(path.join(zipDir, descriptor), 'utf8'),
    );
    for (const [key, expected] of Object.entries(identity)) {
      assert(
        expected && info[key] === expected,
        `${descriptor} ${key} mismatch`,
      );
    }
    assert.equal(info.fileName, path.basename(file), descriptor);
    assert.equal(
      info.size,
      fs.statSync(file).size,
      `${descriptor} size mismatch`,
    );
    assert.equal(
      info.sha256,
      sha256Buffer(fs.readFileSync(file)),
      `${descriptor} sha256 mismatch`,
    );
    return info.size;
  };

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-ota-'));
  try {
    const unpack = (name) => {
      const file = path.join(zipDir, `${name}.zip`);
      const ext = appType === 'electron' ? 'json' : 'zip';
      const size = checkFile(file, `${name}.${ext}.info`);
      const dir = path.join(temp, name);
      extractZip(file, dir);
      return { dir, size };
    };
    const full = unpack(`${appType}-bundle`);
    const diff = unpack(`${appType}-diff-bundle`);
    checkFile(
      path.join(full.dir, 'metadata.json'),
      `${appType}.metadata.json.info`,
    );
    const manifestPath = path.join(diff.dir, 'diff-manifest.json');
    checkFile(manifestPath, `${appType}.diff-manifest.json.info`);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(manifest.baseAppVersion, appVersion, 'Base version mismatch');
    assert.equal(
      manifest.baseMetadataSha256,
      sha256Buffer(fs.readFileSync(path.join(baseDir, 'base-metadata.json'))),
      'Base metadata mismatch',
    );

    // No cached OTA or target directory may supply missing baseline bytes.
    const builtinDir = path.join(baseDir, 'base-bundle');
    const receipt = reconstructFromDiffBundle({
      appType,
      appVersion,
      bundleVersion,
      builtinDir,
      extraBuiltinDirs:
        appType === 'android' ? [path.join(builtinDir, '.android-res')] : [],
      diffExtractedDir: diff.dir,
    });
    const files = listFiles(full.dir);
    assert.deepEqual(
      listFiles(diff.dir),
      files,
      'Full and reconstructed file sets differ',
    );
    for (const file of files) {
      assert(
        fs
          .readFileSync(path.join(full.dir, file))
          .equals(fs.readFileSync(path.join(diff.dir, file))),
        `Full ZIP content mismatch: ${file}`,
      );
    }
    return {
      ...receipt,
      full: full.size,
      diff: diff.size,
      reused: Object.keys(manifest.reusedFiles).length,
      patched: Object.keys(manifest.patchedFiles).length,
      changed: Object.keys(manifest.changedFiles).length,
    };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

if (require.main === module) {
  const [appType, baseDir, zipDir] = process.argv.slice(2);
  const result = verifyOtaDiffBundle({
    appType,
    baseDir,
    zipDir,
    appVersion: process.env.BUILD_APP_VERSION,
    buildNumber: process.env.BUILD_NUMBER,
    bundleVersion: process.env.BUILD_BUNDLE_VERSION,
  });
  const { full, diff, reused, patched, changed } = result;
  const percent = ((100 * diff) / full).toFixed(2);
  const summary = `Verified ${appType} OTA diff ${diff} / ${full} bytes (${percent}%). Reused ${reused}, patched ${patched}, changed ${changed}.\n`;
  process.stdout.write(summary);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  }
  if (diff * 20 > full) {
    console.log(
      `::warning::${appType} OTA diff exceeds 5% of the full ZIP (${percent}%)`,
    );
  }
}

module.exports = { verifyOtaDiffBundle };
