/* eslint-disable import/first */
// Desktop bundle utility tests
// Tests calculateSHA256, verifySha256, checkFileSha512, and testExtractedSha256FromVerifyAscFile
// from apps/desktop/app/bundle.ts
//
// We mock Electron APIs (app, dialog) and electron-log since they are unavailable in Jest.

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

// --- Mocks must be defined before imports ---

jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(() => os.tmpdir()),
    getVersion: jest.fn(() => '1.0.0'),
    getAppPath: jest.fn(() => '/mock/app'),
    exit: jest.fn(),
  },
  dialog: {
    showMessageBox: jest.fn(() => Promise.resolve({ response: 0 })),
  },
}));

jest.mock('electron-log/main', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn(),
}));

jest.mock('./libs/store', () => ({
  clearUpdateBundleData: jest.fn(),
  getDevSettingsEnabled: jest.fn(() => false),
  getNativeVersion: jest.fn(() => '1.0.0'),
  getNativeBuildNumber: jest.fn(() => ''),
  getSkipGPGVerification: jest.fn(() => false),
  getUpdateBundleData: jest.fn(() => null),
  setUpdateBundleData: jest.fn(),
  setNativeVersion: jest.fn(),
  setNativeBuildNumber: jest.fn(),
  getFallbackUpdateBundleData: jest.fn(() => []),
  setFallbackUpdateBundleData: jest.fn(),
}));

import * as openpgp from 'openpgp';

import {
  TEST_SIGNATURE,
  calculateSHA256,
  checkFileHash,
  checkFileSha512,
  getBundleIndexHtmlPath,
  getMetadata,
  lastSHA256FailureReason,
  parseMetadataBuffer,
  readMetadataFileSha256,
  readVerifiedBundleFile,
  testExtractedSha256FromVerifyAscFile,
  verifyBundleDirectoryStructure,
  verifyMetadataFileSha256,
  verifySha256,
} from './bundle';
import {
  clearUpdateBundleData,
  getDevSettingsEnabled,
  getSkipGPGVerification,
  setNativeVersion,
} from './libs/store';
import { createVerifiedFileCache } from './libs/verifiedFileCache';

// --- Helpers ---

function createTempFile(content: string): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-test-'));
  const filePath = path.join(tmpDir, 'test-file.txt');
  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
}

function cleanupTempFile(filePath: string): void {
  try {
    fs.unlinkSync(filePath);
    fs.rmdirSync(path.dirname(filePath));
  } catch {
    // ignore cleanup errors
  }
}

function computeSha256(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function computeSha512(content: string): string {
  return crypto.createHash('sha512').update(content).digest('hex');
}

// ---------------------------------------------------------------------------
// calculateSHA256
// ---------------------------------------------------------------------------
describe('calculateSHA256', () => {
  test('calculates correct SHA256 for known content', () => {
    const filePath = createTempFile('hello');
    try {
      const result = calculateSHA256(filePath);
      expect(result).toBe(computeSha256('hello'));
      expect(result).toBe(
        '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
      );
    } finally {
      cleanupTempFile(filePath);
    }
  });

  test('returns empty string for empty filePath', () => {
    expect(calculateSHA256('')).toBe('');
  });

  test('classifies empty file as FILE_EMPTY without returning SHA-of-empty', () => {
    const filePath = createTempFile('');
    try {
      expect(calculateSHA256(filePath)).toBe('');
      expect(lastSHA256FailureReason()).toBe('FILE_EMPTY');
    } finally {
      cleanupTempFile(filePath);
    }
  });

  test('different content produces different hash', () => {
    const fileA = createTempFile('content A');
    const fileB = createTempFile('content B');
    try {
      const hashA = calculateSHA256(fileA);
      const hashB = calculateSHA256(fileB);
      expect(hashA).not.toBe(hashB);
      expect(hashA.length).toBe(64);
      expect(hashB.length).toBe(64);
    } finally {
      cleanupTempFile(fileA);
      cleanupTempFile(fileB);
    }
  });

  test('same content produces same hash', () => {
    const file1 = createTempFile('identical content');
    const file2 = createTempFile('identical content');
    try {
      expect(calculateSHA256(file1)).toBe(calculateSHA256(file2));
    } finally {
      cleanupTempFile(file1);
      cleanupTempFile(file2);
    }
  });

  test('throws for non-existent file', () => {
    expect(() => calculateSHA256('/non/existent/path.txt')).toThrow();
  });
});

// ---------------------------------------------------------------------------
// verifySha256
// ---------------------------------------------------------------------------
describe('verifySha256', () => {
  test('returns true when SHA256 matches (including uppercase and surrounding whitespace)', () => {
    const content = 'verification test';
    const filePath = createTempFile(content);
    try {
      const sha256 = computeSha256(content);
      expect(verifySha256(filePath, sha256)).toBe(true);
      expect(verifySha256(filePath, `  ${sha256.toUpperCase()}  `)).toBe(true);
    } finally {
      cleanupTempFile(filePath);
    }
  });

  test('returns false when SHA256 does not match', () => {
    const filePath = createTempFile('some content');
    try {
      expect(verifySha256(filePath, 'wrong_hash')).toBe(false);
    } finally {
      cleanupTempFile(filePath);
    }
  });

  test('returns false for empty filePath', () => {
    expect(verifySha256('', 'somehash')).toBe(false);
  });

  test('returns false for empty sha256', () => {
    const filePath = createTempFile('data');
    try {
      expect(verifySha256(filePath, '')).toBe(false);
    } finally {
      cleanupTempFile(filePath);
    }
  });

  test('returns false for both empty', () => {
    expect(verifySha256('', '')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// checkFileSha512
// ---------------------------------------------------------------------------
describe('checkFileSha512', () => {
  test('returns true when SHA512 matches (including uppercase and surrounding whitespace)', () => {
    const content = 'sha512 test';
    const filePath = createTempFile(content);
    try {
      const sha512 = computeSha512(content);
      expect(checkFileSha512(filePath, sha512)).toBe(true);
      expect(checkFileSha512(filePath, `  ${sha512.toUpperCase()}  `)).toBe(
        true,
      );
    } finally {
      cleanupTempFile(filePath);
    }
  });

  test('returns false when SHA512 does not match', () => {
    const filePath = createTempFile('sha512 content');
    try {
      expect(checkFileSha512(filePath, 'wrong_hash')).toBe(false);
    } finally {
      cleanupTempFile(filePath);
    }
  });

  test('returns false without throwing when file does not exist', () => {
    expect(checkFileSha512('/non/existent/file.js', 'some_hash')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// testExtractedSha256FromVerifyAscFile - GPG signature verification
// ---------------------------------------------------------------------------
describe('testExtractedSha256FromVerifyAscFile', () => {
  test('verifies embedded test GPG signature returns correct SHA256', async () => {
    const result = await testExtractedSha256FromVerifyAscFile();
    expect(result).toBe(true);
  });

  test('accepts matching appVersion and bundleVersion in signed PGP payload', async () => {
    await expect(
      readMetadataFileSha256(TEST_SIGNATURE, {
        appVersion: '6.1.0',
        bundleVersion: '7701116',
      }),
    ).resolves.toBe(
      'bf3734ac6e59388fe23c40ce2960b6fd197c596af05dd08b3ccc8b201b78c52b',
    );
  });

  test('rejects replayed signature with mismatched appVersion', async () => {
    await expect(
      readMetadataFileSha256(TEST_SIGNATURE, {
        appVersion: '6.2.0',
        bundleVersion: '7701116',
      }),
    ).rejects.toThrow('Signed metadata appVersion mismatch');
  });

  test('rejects replayed signature with mismatched bundleVersion', async () => {
    await expect(
      readMetadataFileSha256(TEST_SIGNATURE, {
        appVersion: '6.1.0',
        bundleVersion: '9999999',
      }),
    ).rejects.toThrow('Signed metadata bundleVersion mismatch');
  });

  test('verifyMetadataFileSha256 rejects replayed signature for different appVersion or bundleVersion', async () => {
    await expect(
      verifyMetadataFileSha256({
        appVersion: '6.2.0',
        bundleVersion: '7701116',
        signature: TEST_SIGNATURE,
      }),
    ).rejects.toThrow('Signed metadata appVersion mismatch');

    await expect(
      verifyMetadataFileSha256({
        appVersion: '6.1.0',
        bundleVersion: '9999999',
        signature: TEST_SIGNATURE,
      }),
    ).rejects.toThrow('Signed metadata bundleVersion mismatch');
  });

  test('rejects invalid or missing signed fileName, appType, appVersion, or bundleVersion when expected is provided', async () => {
    const readSpy = jest.spyOn(openpgp, 'readCleartextMessage');
    try {
      readSpy.mockResolvedValueOnce({
        verify: async () => [{ verified: Promise.resolve(true) }],
        getText: () =>
          JSON.stringify({
            fileName: 'evil.json',
            sha256:
              'bf3734ac6e59388fe23c40ce2960b6fd197c596af05dd08b3ccc8b201b78c52b',
            appVersion: '6.1.0',
            bundleVersion: '7701116',
            appType: 'electron',
          }),
      } as unknown as openpgp.CleartextMessage);
      await expect(readMetadataFileSha256('signed-msg')).rejects.toThrow(
        'Invalid signed metadata fileName',
      );

      readSpy.mockResolvedValueOnce({
        verify: async () => [{ verified: Promise.resolve(true) }],
        getText: () =>
          JSON.stringify({
            fileName: 'metadata.json',
            sha256:
              'bf3734ac6e59388fe23c40ce2960b6fd197c596af05dd08b3ccc8b201b78c52b',
            appVersion: '6.1.0',
            bundleVersion: '7701116',
            appType: 'android',
          }),
      } as unknown as openpgp.CleartextMessage);
      await expect(readMetadataFileSha256('signed-msg')).rejects.toThrow(
        'Invalid signed metadata appType',
      );

      // Missing appVersion when expected.appVersion is provided
      readSpy.mockResolvedValueOnce({
        verify: async () => [{ verified: Promise.resolve(true) }],
        getText: () =>
          JSON.stringify({
            fileName: 'metadata.json',
            sha256:
              'bf3734ac6e59388fe23c40ce2960b6fd197c596af05dd08b3ccc8b201b78c52b',
            bundleVersion: '7701116',
            appType: 'electron',
          }),
      } as unknown as openpgp.CleartextMessage);
      await expect(
        readMetadataFileSha256('signed-msg', {
          appVersion: '6.1.0',
          bundleVersion: '7701116',
        }),
      ).rejects.toThrow('Signed metadata appVersion mismatch');

      // Missing bundleVersion when expected.bundleVersion is provided
      readSpy.mockResolvedValueOnce({
        verify: async () => [{ verified: Promise.resolve(true) }],
        getText: () =>
          JSON.stringify({
            fileName: 'metadata.json',
            sha256:
              'bf3734ac6e59388fe23c40ce2960b6fd197c596af05dd08b3ccc8b201b78c52b',
            appVersion: '6.1.0',
            appType: 'electron',
          }),
      } as unknown as openpgp.CleartextMessage);
      await expect(
        readMetadataFileSha256('signed-msg', {
          appVersion: '6.1.0',
          bundleVersion: '7701116',
        }),
      ).rejects.toThrow('Signed metadata bundleVersion mismatch');
    } finally {
      readSpy.mockRestore();
    }
  });
});

test('checkFileHash clears update bundle data when tampered or missing file is detected', () => {
  jest.mocked(clearUpdateBundleData).mockClear();
  expect(() =>
    checkFileHash({
      bundleDirPath: '/non/existent/bundle/build',
      metadata: { 'index.html': 'expected_sha512' },
      driveLetter: '',
      url: 'index.html',
    }),
  ).toThrow('File index.html sha512 mismatch');
  expect(clearUpdateBundleData).toHaveBeenCalled();
});

test.each(['constructor', 'toString', 'valueOf', '__proto__'])(
  'checkFileHash treats Object.prototype key %s as missing and falls back to index.html without wiping bundle',
  (protoKey) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-proto-'));
    try {
      const htmlContent = '<html>index</html>';
      fs.writeFileSync(path.join(tmpDir, 'index.html'), htmlContent, 'utf8');
      const metadata = { 'index.html': computeSha512(htmlContent) };
      jest.mocked(clearUpdateBundleData).mockClear();
      const resolved = checkFileHash({
        bundleDirPath: tmpDir,
        metadata,
        driveLetter: '',
        url: protoKey,
      });
      expect(resolved).toBe(path.resolve(tmpDir, 'index.html'));
      expect(clearUpdateBundleData).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  },
);

test('checkFileHash normalizes Windows drive letters and backslashes', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-win-'));
  try {
    const subDir = path.join(tmpDir, 'static', 'js');
    fs.mkdirSync(subDir, { recursive: true });
    const jsContent = 'console.log(1);';
    fs.writeFileSync(path.join(subDir, 'main.js'), jsContent, 'utf8');
    const metadata = { 'static/js/main.js': computeSha512(jsContent) };
    const resolved = checkFileHash({
      bundleDirPath: tmpDir,
      metadata,
      driveLetter: 'C:\\',
      url: 'D:\\static\\js\\main.js',
    });
    expect(resolved).toBe(path.resolve(tmpDir, 'static/js/main.js'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe('checkFileHash Windows file URL regression (#13329)', () => {
  const assets = [
    'main.123.bundle.js',
    'vendor.456.bundle.js',
    'static/js/789.chunk.js',
  ];

  test.each(['C:', 'D:', 'E:', 'e:'])(
    'resolves root assets on %s to bundle files instead of index.html',
    (drive) => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-drive-'));
      try {
        const indexContent = '<html>fallback</html>';
        fs.writeFileSync(path.join(tmpDir, 'index.html'), indexContent);
        const metadata: Record<string, string> = {
          'index.html': computeSha512(indexContent),
        };
        const baseUrl = `file:///${drive}/Users/RDS%20User/AppData/Roaming/desktop/onekey-bundle/6.5.2-1/build/index.html`;
        for (const asset of assets) {
          const assetPath = path.resolve(tmpDir, asset);
          const content = `console.log('${asset}');`;
          fs.mkdirSync(path.dirname(assetPath), { recursive: true });
          fs.writeFileSync(assetPath, content);
          metadata[asset] = computeSha512(content);
          const requestUrl = new URL(`/${asset}`, baseUrl).href;
          const resolved = checkFileHash({
            bundleDirPath: tmpDir,
            metadata,
            driveLetter: 'C:\\',
            url: decodeURIComponent(requestUrl.substring('file:'.length)),
          });
          expect(resolved).toBe(assetPath);
        }
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    },
  );

  test('rejects a tampered non-C drive script even when index.html is valid', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-tampered-'));
    try {
      const indexContent = '<html>fallback</html>';
      fs.writeFileSync(path.join(tmpDir, 'index.html'), indexContent);
      fs.writeFileSync(path.join(tmpDir, 'main.123.bundle.js'), 'tampered');
      expect(() =>
        checkFileHash({
          bundleDirPath: tmpDir,
          metadata: {
            'index.html': computeSha512(indexContent),
            'main.123.bundle.js': computeSha512('original script'),
          },
          driveLetter: 'C:\\',
          url: '///D:/main.123.bundle.js',
        }),
      ).toThrow('sha512 mismatch');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

test('getBundleIndexHtmlPath clears bundle data when appVersion mismatches currentAppVersion', () => {
  jest.mocked(clearUpdateBundleData).mockClear();
  jest.mocked(setNativeVersion).mockClear();
  expect(
    getBundleIndexHtmlPath({ appVersion: '2.0.0', bundleVersion: '10' }),
  ).toBeUndefined();
  expect(clearUpdateBundleData).toHaveBeenCalledTimes(1);
  expect(setNativeVersion).toHaveBeenCalledWith('1.0.0');
});

test('getMetadata enforces GPG verification unless both build env and devSetting skipGPG are enabled', async () => {
  const prevEnv = process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-meta-'));
  try {
    const buildDir = path.join(tmpDir, 'build');
    fs.mkdirSync(buildDir, { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'metadata.json'),
      JSON.stringify({ 'index.html': 'hash' }),
      'utf8',
    );
    process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION = 'true';
    jest.mocked(getDevSettingsEnabled).mockReturnValue(false);
    jest.mocked(getSkipGPGVerification).mockReturnValue(false);

    // Even with ONEKEY_ALLOW_SKIP_GPG_VERIFICATION=true, missing devSettings must NOT skip GPG
    await expect(
      getMetadata({
        bundleDir: buildDir,
        appVersion: '6.1.0',
        bundleVersion: '7701116',
        signature: TEST_SIGNATURE,
      }),
    ).rejects.toThrow('Signed metadata appVersion mismatch');

    // When both devSettingsEnabled and skipGPGVerification are true, GPG check is skipped
    jest.mocked(getDevSettingsEnabled).mockReturnValue(true);
    jest.mocked(getSkipGPGVerification).mockReturnValue(true);
    await expect(
      getMetadata({
        bundleDir: buildDir,
        appVersion: '1.0.0',
        bundleVersion: '7701116',
        signature: '',
      }),
    ).resolves.toEqual({ 'index.html': 'hash' });
  } finally {
    if (prevEnv === undefined) {
      delete process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION;
    } else {
      process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION = prevEnv;
    }
    jest.mocked(getDevSettingsEnabled).mockReturnValue(false);
    jest.mocked(getSkipGPGVerification).mockReturnValue(false);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('getMetadata reads metadata.json once and parses the verified buffer without TOCTOU re-read', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-meta-once-'));
  const readSpy = jest.spyOn(openpgp, 'readCleartextMessage');
  const fsOpenSpy = jest.spyOn(fs, 'openSync');
  const fsReadSpy = jest.spyOn(fs, 'readFileSync');
  try {
    const buildDir = path.join(tmpDir, 'build');
    fs.mkdirSync(buildDir, { recursive: true });
    const metadataPath = path.join(tmpDir, 'metadata.json');
    const content = JSON.stringify({ 'index.html': 'verified_sha512' });
    fs.writeFileSync(metadataPath, content, 'utf8');
    const expectedSha256 = crypto
      .createHash('sha256')
      .update(Buffer.from(content, 'utf8'))
      .digest('hex');

    readSpy.mockResolvedValueOnce({
      verify: async () => [{ verified: Promise.resolve(true) }],
      getText: () =>
        JSON.stringify({
          fileName: 'metadata.json',
          sha256: expectedSha256,
          appVersion: '1.0.0',
          bundleVersion: '7701116',
          appType: 'electron',
        }),
    } as unknown as openpgp.CleartextMessage);

    fsOpenSpy.mockClear();
    fsReadSpy.mockClear();
    const metadata = await getMetadata({
      bundleDir: buildDir,
      appVersion: '1.0.0',
      bundleVersion: '7701116',
      signature: 'signed-msg',
    });

    expect(metadata).toEqual({ 'index.html': 'verified_sha512' });
    expect(Object.isFrozen(metadata)).toBe(true);
    const metadataOpens = fsOpenSpy.mock.calls.filter(
      ([target]) => target === metadataPath,
    );
    expect(metadataOpens).toHaveLength(1);
    expect(fsReadSpy).toHaveBeenCalledTimes(1);
  } finally {
    fsOpenSpy.mockRestore();
    fsReadSpy.mockRestore();
    readSpy.mockRestore();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readVerifiedBundleFile reads file once and returns the verified buffer', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-read-once-'));
  const fsOpenSpy = jest.spyOn(fs, 'openSync');
  const fsReadSpy = jest.spyOn(fs, 'readFileSync');
  try {
    const content = Buffer.from('console.log("trusted");', 'utf8');
    const filePath = path.join(tmpDir, 'index.js');
    fs.writeFileSync(filePath, content);
    const sha512 = crypto.createHash('sha512').update(content).digest('hex');

    fsOpenSpy.mockClear();
    fsReadSpy.mockClear();
    const result = readVerifiedBundleFile({
      bundleDirPath: tmpDir,
      metadata: { 'index.js': sha512 },
      driveLetter: '',
      url: '/index.js',
    });

    expect(result.filePath).toBe(path.resolve(tmpDir, 'index.js'));
    expect(result.buffer.equals(content)).toBe(true);
    const fileOpens = fsOpenSpy.mock.calls.filter(
      ([target]) => target === result.filePath,
    );
    expect(fileOpens).toHaveLength(1);
    expect(fsReadSpy).toHaveBeenCalledTimes(1);
  } finally {
    fsOpenSpy.mockRestore();
    fsReadSpy.mockRestore();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readVerifiedBundleFile reuses a verified buffer from the cache without re-reading or re-hashing', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-read-cache-'));
  const fsOpenSpy = jest.spyOn(fs, 'openSync');
  const hashSpy = jest.spyOn(crypto, 'createHash');
  try {
    const content = Buffer.from('fake-mp4-bytes', 'utf8');
    const filePath = path.join(tmpDir, 'static', 'media', 'clip.mp4');
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
    const sha512 = crypto.createHash('sha512').update(content).digest('hex');
    const params = {
      bundleDirPath: tmpDir,
      metadata: { 'static/media/clip.mp4': sha512 },
      driveLetter: '',
      url: '/static/media/clip.mp4',
    };
    const verifiedCache = createVerifiedFileCache();

    fsOpenSpy.mockClear();
    hashSpy.mockClear();
    const first = readVerifiedBundleFile({ ...params, verifiedCache });
    expect(first.buffer.equals(content)).toBe(true);
    expect(hashSpy).toHaveBeenCalledTimes(1);

    // Tamper on disk after verification: cached bytes are the verified ones.
    fs.writeFileSync(filePath, 'tampered');
    fsOpenSpy.mockClear();
    hashSpy.mockClear();
    const second = readVerifiedBundleFile({ ...params, verifiedCache });
    expect(second.buffer).toBe(first.buffer);
    expect(second.buffer.equals(content)).toBe(true);
    expect(fsOpenSpy).not.toHaveBeenCalled();
    expect(hashSpy).not.toHaveBeenCalled();

    // Without the cache the tampered file is still rejected.
    expect(() => readVerifiedBundleFile(params)).toThrow('sha512 mismatch');
  } finally {
    fsOpenSpy.mockRestore();
    hashSpy.mockRestore();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readVerifiedBundleFile does not cache files that fail sha512 verification', () => {
  const tmpDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'bundle-read-cache-bad-'),
  );
  try {
    const filePath = path.join(tmpDir, 'clip.mp4');
    fs.writeFileSync(filePath, 'untrusted');
    const verifiedCache = createVerifiedFileCache();
    const params = {
      bundleDirPath: tmpDir,
      metadata: { 'clip.mp4': 'f'.repeat(128) },
      driveLetter: '',
      url: '/clip.mp4',
      verifiedCache,
    };
    expect(() => readVerifiedBundleFile(params)).toThrow('sha512 mismatch');
    expect(verifiedCache.size).toBe(0);
    expect(() => readVerifiedBundleFile(params)).toThrow('sha512 mismatch');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('verifyBundleDirectoryStructure rejects injected files including nested build/metadata.json', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-dir-scan-'));
  try {
    const buildDir = path.join(tmpDir, 'build');
    fs.mkdirSync(buildDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'metadata.json'), '{}');
    fs.writeFileSync(path.join(buildDir, 'index.html'), '<html></html>');

    expect(() =>
      verifyBundleDirectoryStructure(tmpDir, { 'index.html': 'hash' }),
    ).not.toThrow();

    // Nested build/metadata.json must NOT be silently skipped
    fs.writeFileSync(path.join(buildDir, 'metadata.json'), '{}');
    expect(() =>
      verifyBundleDirectoryStructure(tmpDir, { 'index.html': 'hash' }),
    ).toThrow('Unexpected file detected in bundle directory');
    fs.unlinkSync(path.join(buildDir, 'metadata.json'));

    // Inject an unexpected file into build/
    fs.writeFileSync(path.join(buildDir, 'injected.js'), 'alert(1)');
    expect(() =>
      verifyBundleDirectoryStructure(tmpDir, { 'index.html': 'hash' }),
    ).toThrow('Unexpected file detected in bundle directory');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseMetadataBuffer rejects prototype keys and non-string values', () => {
  expect(() =>
    parseMetadataBuffer(Buffer.from('{"constructor":"bad"}', 'utf8')),
  ).toThrow('Invalid metadata.json format');
  expect(() =>
    parseMetadataBuffer(Buffer.from('{"index.html":123}', 'utf8')),
  ).toThrow('Invalid metadata.json format');
  expect(() =>
    parseMetadataBuffer(Buffer.from('{"index.html":""}', 'utf8')),
  ).toThrow('Invalid metadata.json format');
});

test('readMetadataFileSha256 rejects empty expected appVersion or bundleVersion', async () => {
  await expect(
    readMetadataFileSha256(TEST_SIGNATURE, {
      appVersion: '',
      bundleVersion: '7701116',
    }),
  ).rejects.toThrow('Signed metadata appVersion mismatch');
  await expect(
    readMetadataFileSha256(TEST_SIGNATURE, {
      appVersion: '6.1.0',
      bundleVersion: '',
    }),
  ).rejects.toThrow('Signed metadata bundleVersion mismatch');
});

test.each(['../outside', 'bad/version', 'a..b'])(
  'falls back to the built-in bundle for an invalid persisted pointer %s',
  (bundleVersion) => {
    jest.mocked(clearUpdateBundleData).mockClear();
    const exists = jest.spyOn(fs, 'existsSync');
    try {
      expect(
        getBundleIndexHtmlPath({ appVersion: '1.0.0', bundleVersion }),
      ).toBeUndefined();
      expect(clearUpdateBundleData).toHaveBeenCalledTimes(1);
      expect(exists).not.toHaveBeenCalled();
    } finally {
      exists.mockRestore();
    }
  },
);

test('getMetadata refuses symlinked metadata.json even when allowSkipGPG is enabled', async () => {
  const prevEnv = process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-meta-symlink-'));
  try {
    const buildDir = path.join(tmpDir, 'build');
    fs.mkdirSync(buildDir, { recursive: true });
    const outsideFile = path.join(tmpDir, 'outside.json');
    fs.writeFileSync(
      outsideFile,
      JSON.stringify({ 'index.html': 'hash' }),
      'utf8',
    );
    fs.symlinkSync(outsideFile, path.join(tmpDir, 'metadata.json'));

    process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION = 'true';
    jest.mocked(getDevSettingsEnabled).mockReturnValue(true);
    jest.mocked(getSkipGPGVerification).mockReturnValue(true);

    await expect(
      getMetadata({
        bundleDir: buildDir,
        appVersion: '1.0.0',
        bundleVersion: '7701116',
        signature: '',
      }),
    ).rejects.toThrow('Refusing to read non-regular file');
  } finally {
    if (prevEnv === undefined) {
      delete process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION;
    } else {
      process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION = prevEnv;
    }
    jest.mocked(getDevSettingsEnabled).mockReturnValue(false);
    jest.mocked(getSkipGPGVerification).mockReturnValue(false);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('getMetadata verifies signed metadata sha256 case-insensitively with constant-time comparison', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-meta-case-'));
  const readSpy = jest.spyOn(openpgp, 'readCleartextMessage');
  try {
    const buildDir = path.join(tmpDir, 'build');
    fs.mkdirSync(buildDir, { recursive: true });
    const metadataPath = path.join(tmpDir, 'metadata.json');
    const content = JSON.stringify({ 'index.html': 'verified_sha512' });
    fs.writeFileSync(metadataPath, content, 'utf8');
    const uppercaseSha256 = crypto
      .createHash('sha256')
      .update(Buffer.from(content, 'utf8'))
      .digest('hex')
      .toUpperCase();

    readSpy.mockResolvedValueOnce({
      verify: async () => [{ verified: Promise.resolve(true) }],
      getText: () =>
        JSON.stringify({
          fileName: 'metadata.json',
          sha256: `  ${uppercaseSha256}  `,
          appVersion: '1.0.0',
          bundleVersion: '7701116',
          appType: 'electron',
        }),
    } as unknown as openpgp.CleartextMessage);

    const metadata = await getMetadata({
      bundleDir: buildDir,
      appVersion: '1.0.0',
      bundleVersion: '7701116',
      signature: 'signed-msg',
    });
    expect(metadata).toEqual({ 'index.html': 'verified_sha512' });
  } finally {
    readSpy.mockRestore();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readMetadataFileSha256 strictly rejects missing fileName or appType even when expected is omitted', async () => {
  const readSpy = jest.spyOn(openpgp, 'readCleartextMessage');
  try {
    readSpy.mockResolvedValueOnce({
      verify: async () => [{ verified: Promise.resolve(true) }],
      getText: () =>
        JSON.stringify({
          sha256:
            'bf3734ac6e59388fe23c40ce2960b6fd197c596af05dd08b3ccc8b201b78c52b',
          appType: 'electron',
        }),
    } as unknown as openpgp.CleartextMessage);
    await expect(readMetadataFileSha256('signed-msg')).rejects.toThrow(
      'Invalid signed metadata fileName',
    );

    readSpy.mockResolvedValueOnce({
      verify: async () => [{ verified: Promise.resolve(true) }],
      getText: () =>
        JSON.stringify({
          fileName: 'metadata.json',
          sha256:
            'bf3734ac6e59388fe23c40ce2960b6fd197c596af05dd08b3ccc8b201b78c52b',
        }),
    } as unknown as openpgp.CleartextMessage);
    await expect(readMetadataFileSha256('signed-msg')).rejects.toThrow(
      'Invalid signed metadata appType',
    );
  } finally {
    readSpy.mockRestore();
  }
});
