import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

import { app } from 'electron';
import logger from 'electron-log/main';
import { readCleartextMessage, readKey } from 'openpgp';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { PUBLIC_KEY } from './constant/gpg';
import { ElectronTranslations } from './i18n';
import {
  getBundleCacheRoot,
  resolveBundleExtractDir,
} from './libs/bundlePaths';
import { getDevSettingsEnabled, getSkipGPGVerification } from './libs/store';

import type { IVerifiedFileCache } from './libs/verifiedFileCache';

export const readMetadataFileSha256 = async (
  signature: string,
  expected?: {
    appVersion?: string;
    bundleVersion?: string;
    buildNumber?: string;
  },
) => {
  let json: {
    fileName?: unknown;
    sha256?: unknown;
    appVersion?: unknown;
    bundleVersion?: unknown;
    buildNumber?: unknown;
    appType?: unknown;
  };
  try {
    const ascFileMessage = signature;
    if (!ascFileMessage) {
      return '';
    }
    logger.info('auto-updater', `signatureFileContent: ${ascFileMessage}`);

    const signedMessage = await readCleartextMessage({
      cleartextMessage: ascFileMessage,
    });
    const publicKey = await readKey({ armoredKey: PUBLIC_KEY });
    const result = await signedMessage.verify([publicKey]);
    // Get result (validity of the signature)
    const valid = await result[0].verified;
    logger.info('auto-updater', `file valid: ${String(valid)}`);
    if (!valid) {
      throw new OneKeyLocalError(
        ElectronTranslations.update_signature_verification_failed_alert_text,
      );
    }
    const text = signedMessage.getText();
    logger.info('auto-updater', `text: ${text}`);
    json = JSON.parse(text) as typeof json;
  } catch (error) {
    logger.error(
      'auto-updater',
      // eslint-disable-next-line @typescript-eslint/restrict-template-expressions, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
      `getSha256 Error: ${(error as any).toString()}`,
    );
    const { message } = error as { message: string };

    const lowerCaseMessage = (message ?? '').toLowerCase();
    const isInValid =
      lowerCaseMessage.includes('signed digest did not match') ||
      lowerCaseMessage.includes('misformed armored text') ||
      lowerCaseMessage.includes('ascii armor integrity check failed');
    throw new OneKeyLocalError(
      isInValid
        ? ElectronTranslations.update_signature_verification_failed_alert_text
        : ElectronTranslations.update_installation_package_possibly_compromised,
    );
  }

  if (typeof json?.sha256 !== 'string' || !json.sha256) {
    throw new OneKeyLocalError('Invalid signed metadata sha256');
  }
  if (
    (expected !== undefined || json.fileName !== undefined) &&
    json.fileName !== 'metadata.json'
  ) {
    throw new OneKeyLocalError('Invalid signed metadata fileName');
  }
  if (
    (expected !== undefined || json.appType !== undefined) &&
    json.appType !== 'electron'
  ) {
    throw new OneKeyLocalError('Invalid signed metadata appType');
  }
  if (
    expected !== undefined &&
    'appVersion' in expected &&
    (!expected.appVersion ||
      json.appVersion === undefined ||
      String(json.appVersion) !== String(expected.appVersion))
  ) {
    throw new OneKeyLocalError('Signed metadata appVersion mismatch');
  }
  if (
    expected !== undefined &&
    'bundleVersion' in expected &&
    (!expected.bundleVersion ||
      json.bundleVersion === undefined ||
      String(json.bundleVersion) !== String(expected.bundleVersion))
  ) {
    throw new OneKeyLocalError('Signed metadata bundleVersion mismatch');
  }
  if (
    expected?.buildNumber !== undefined &&
    (json.buildNumber === undefined ||
      String(json.buildNumber) !== expected.buildNumber)
  ) {
    throw new OneKeyLocalError('Signed metadata buildNumber mismatch');
  }
  const { sha256 } = json;
  logger.info('auto-updater', `getSha256 from asc file: ${sha256}`);
  return sha256;
};

// Side-channel reason from the most recent SHA256 operation.
// Stamped by calculateSHA256 / verifySha256 before they return or throw, so
// callers (notably DesktopApiBundleUpdate.verifyAndResolve) can attach a
// specific subtype to telemetry — splitting the previously opaque
// "Downloaded file is not valid" bucket into FILE_NOT_FOUND / FILE_EMPTY /
// PERMISSION_DENIED / IS_DIRECTORY / OOM / IO_<code> / MISMATCH /
// EMPTY_PATH / EMPTY_EXPECTED_HASH categories that match the iOS/Android
// nitro module subtypes for cross-platform mixpanel funnels.
//
// Module-scoped is safe today because every call site stamps and reads
// the reason synchronously without an `await` between them, and Node.js
// runs each synchronous stretch to completion. DO NOT introduce an
// `await` between a verifySha256 / calculateSHA256 call and the
// corresponding lastSHA256FailureReason() read — a concurrent SHA op
// landing in that gap would silently overwrite the stamp and cross-
// contaminate analytics buckets. (The earlier "serialize via
// isDownloading" claim was wrong: only downloadBundle is gated, not
// the verify* / metadata SHA paths.)
let _lastSHA256FailureReason: string | undefined;

export const lastSHA256FailureReason = (): string | undefined =>
  _lastSHA256FailureReason;

const stampSHA256Failure = (reason: string | undefined) => {
  _lastSHA256FailureReason = reason;
};

const classifySHA256Error = (error: unknown): string => {
  const errno = (error as NodeJS.ErrnoException | null)?.code;
  switch (errno) {
    case 'ENOENT':
      return 'FILE_NOT_FOUND';
    case 'EACCES':
    case 'EPERM':
      return 'PERMISSION_DENIED';
    case 'EISDIR':
      return 'IS_DIRECTORY';
    case 'ENOSPC':
      return 'DISK_FULL';
    case 'EMFILE':
    case 'ENFILE':
      return 'TOO_MANY_OPEN_FILES';
    default:
      break;
  }
  if (error instanceof RangeError) {
    // V8 buffer allocation overflow on multi-GB files / heap exhaustion.
    return 'OOM';
  }
  if (errno) return `IO_${errno}`;
  const ctor = (error as { constructor?: { name?: string } } | null)
    ?.constructor?.name;
  return ctor ? `IO_${ctor}` : 'IO_UNKNOWN';
};

export const calculateSHA256 = (filePath: string) => {
  stampSHA256Failure(undefined);
  if (!filePath) {
    stampSHA256Failure('EMPTY_PATH');
    return '';
  }
  try {
    // Reject empty files before hashing so the SHA-of-empty digest
    // (e3b0c44…b855) doesn't silently propagate as a clean "MISMATCH"
    // when the real cause is a truncated / zero-byte download. Mirrors
    // the explicit FILE_EMPTY checks in the iOS / Android calculators.
    const stat = fs.statSync(filePath);
    if (stat.size === 0) {
      stampSHA256Failure('FILE_EMPTY');
      return '';
    }
    const hashSum = crypto.createHash('sha256');
    const fileBuffer = fs.readFileSync(filePath);
    hashSum.update(fileBuffer);
    return hashSum.digest('hex');
  } catch (error) {
    stampSHA256Failure(classifySHA256Error(error));
    throw error;
  }
};

export const verifySha256 = (filePath: string, sha256: string) => {
  stampSHA256Failure(undefined);
  if (!filePath) {
    stampSHA256Failure('EMPTY_PATH');
    return false;
  }
  if (!sha256) {
    stampSHA256Failure('EMPTY_EXPECTED_HASH');
    return false;
  }
  // calculateSHA256 stamps its own reason before throwing; preserve it by
  // catching here so the upstream Promise-based callers (verifyAndResolve)
  // can still read lastSHA256FailureReason() on a false result.
  let fileSha256: string;
  try {
    fileSha256 = calculateSHA256(filePath);
  } catch {
    return false;
  }
  if (!fileSha256) {
    return false;
  }
  logger.info('bundle-download-verifySha256', sha256, fileSha256);
  if (fileSha256 !== sha256) {
    stampSHA256Failure('MISMATCH');
    return false;
  }
  return true;
};

export const getBundleDirName = () => {
  const tempDir = getBundleCacheRoot();
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }
  logger.info('getBundleDirName', tempDir);
  return tempDir;
};

export const getBundleExtractDir = (
  bundle: Parameters<typeof resolveBundleExtractDir>[0],
) => {
  const dir = resolveBundleExtractDir(bundle);
  getBundleDirName();
  return dir;
};

export class BundleVerificationError extends OneKeyLocalError {
  constructor(
    message: string,
    public readonly kind: 'io' | 'hash-mismatch' | 'structure',
  ) {
    super(message);
  }
}

function bundleReadError(error: unknown) {
  if (error instanceof OneKeyLocalError) return undefined;
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (typeof code !== 'string') return undefined;
  // Missing signed files and invalid filesystem entries cannot be retried as I/O.
  const structural = [
    'ENOENT',
    'ENOTDIR',
    'EISDIR',
    'ELOOP',
    'ENAMETOOLONG',
    'ERR_INVALID_ARG_VALUE',
  ].includes(code);
  if (!structural && !/^E[A-Z\d]+$/.test(code)) return undefined;
  return new BundleVerificationError(
    `Could not read bundle: ${code}`,
    structural ? 'structure' : 'io',
  );
}

export function readBundleFilesystem<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw bundleReadError(error) ?? error;
  }
}

const readRegularFileBuffer = (filePath: string): Buffer => {
  const linkStat = fs.lstatSync(filePath);
  if (linkStat.isSymbolicLink() || !linkStat.isFile()) {
    throw new BundleVerificationError(
      `Refusing to read non-regular file: ${filePath}`,
      'structure',
    );
  }
  const openFlags =
    typeof fs.constants.O_NOFOLLOW === 'number'
      ? // eslint-disable-next-line no-bitwise
        fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW
      : fs.constants.O_RDONLY;
  const fd = fs.openSync(filePath, openFlags);
  try {
    const fdStat = fs.fstatSync(fd);
    if (!fdStat.isFile()) {
      throw new BundleVerificationError(
        `Refusing to read non-regular file: ${filePath}`,
        'structure',
      );
    }
    return fs.readFileSync(fd);
  } finally {
    fs.closeSync(fd);
  }
};

function readFileMatchingSha512(
  filePath: string,
  sha512: string,
  label = filePath,
) {
  const buffer = readBundleFilesystem(() => readRegularFileBuffer(filePath));
  const hash = crypto.createHash('sha512').update(buffer).digest('hex');
  if (hash !== sha512) {
    throw new BundleVerificationError(
      `File ${label} sha512 mismatch`,
      'hash-mismatch',
    );
  }
  return buffer;
}

export const readVerifiedFileSha512 = (
  filePath: string,
  sha512: string,
): Buffer | undefined => {
  try {
    return readFileMatchingSha512(filePath, sha512);
  } catch {
    return undefined;
  }
};

export const checkFileSha512 = (filePath: string, sha512: string) =>
  Boolean(readVerifiedFileSha512(filePath, sha512));

const getMetadataFilePath = ({
  appVersion,
  bundleVersion,
}: {
  appVersion: string;
  bundleVersion: string;
}) => {
  const bundleDir = getBundleExtractDir({
    appVersion,
    bundleVersion,
  });
  return path.join(bundleDir, 'metadata.json');
};

export const parseMetadataBuffer = (
  fileBuffer: Buffer,
): Record<string, string> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fileBuffer.toString('utf8')) as unknown;
  } catch {
    throw new BundleVerificationError(
      'Invalid metadata.json format',
      'structure',
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new BundleVerificationError(
      'Invalid metadata.json format',
      'structure',
    );
  }
  const metadata: Record<string, string> = {};
  for (const [key, value] of Object.entries(
    parsed as Record<string, unknown>,
  )) {
    if (
      key === '__proto__' ||
      key === 'constructor' ||
      key === 'prototype' ||
      typeof value !== 'string' ||
      !value
    ) {
      throw new BundleVerificationError(
        'Invalid metadata.json format',
        'structure',
      );
    }
    metadata[key] = value;
  }
  return Object.freeze(metadata);
};

const readAndVerifyMetadataBuffer = async ({
  appVersion,
  expectedAppVersion,
  expectedBuildNumber,
  bundleVersion,
  signature,
  metadataPath,
}: {
  appVersion: string;
  expectedAppVersion?: string;
  expectedBuildNumber?: string;
  bundleVersion: string;
  signature: string;
  metadataPath?: string;
}): Promise<Buffer> => {
  const metadataFilePath =
    metadataPath ??
    getMetadataFilePath({
      appVersion,
      bundleVersion,
    });
  logger.info('bundle-verifyBundleASC', metadataFilePath);
  const targetAppVersion = expectedAppVersion ?? appVersion;
  const metadataFilesSha256 = await readMetadataFileSha256(signature, {
    appVersion: targetAppVersion,
    buildNumber: expectedBuildNumber,
    bundleVersion,
  });
  if (!metadataFilesSha256) {
    stampSHA256Failure('EMPTY_EXPECTED_HASH');
    throw new OneKeyLocalError('Invalid asc file');
  }
  // Read metadata.json once via a single regular-file fd and verify SHA-256
  // on the exact buffer that will be parsed, eliminating TOCTOU double-read.
  let fileBuffer: Buffer;
  try {
    fileBuffer = readRegularFileBuffer(metadataFilePath);
    if (fileBuffer.length === 0) {
      stampSHA256Failure('FILE_EMPTY');
      throw new BundleVerificationError('Invalid asc file', 'structure');
    }
  } catch (error) {
    if (error instanceof OneKeyLocalError) {
      throw error;
    }
    stampSHA256Failure(classifySHA256Error(error));
    throw bundleReadError(error) ?? new OneKeyLocalError('Invalid asc file');
  }
  const fileSha256 = crypto
    .createHash('sha256')
    .update(fileBuffer)
    .digest('hex');
  logger.info('bundle-download-verifySha256', metadataFilesSha256, fileSha256);
  if (fileSha256 !== metadataFilesSha256) {
    stampSHA256Failure('MISMATCH');
    throw new BundleVerificationError('Invalid asc file', 'hash-mismatch');
  }
  stampSHA256Failure(undefined);
  return fileBuffer;
};

export const verifyMetadataFileSha256 = async ({
  appVersion,
  expectedAppVersion,
  expectedBuildNumber,
  bundleVersion,
  signature,
}: {
  appVersion: string;
  expectedAppVersion?: string;
  expectedBuildNumber?: string;
  bundleVersion: string;
  signature: string;
}) => {
  await readAndVerifyMetadataBuffer({
    appVersion,
    expectedAppVersion,
    expectedBuildNumber,
    bundleVersion,
    signature,
  });
  return true;
};

export const readVerifiedMetadataFile = async ({
  appVersion,
  expectedAppVersion,
  expectedBuildNumber,
  bundleVersion,
  signature,
  metadataPath,
}: {
  appVersion: string;
  expectedAppVersion?: string;
  expectedBuildNumber?: string;
  bundleVersion: string;
  signature: string;
  metadataPath?: string;
}): Promise<Record<string, string>> => {
  const fileBuffer = await readAndVerifyMetadataBuffer({
    appVersion,
    expectedAppVersion,
    expectedBuildNumber,
    bundleVersion,
    signature,
    metadataPath,
  });
  return parseMetadataBuffer(fileBuffer);
};

export const getMetadata = async ({
  bundleDir,
  appVersion,
  bundleVersion,
  expectedBuildNumber,
  signature,
}: {
  bundleDir: string;
  appVersion: string;
  bundleVersion: string;
  expectedBuildNumber?: string;
  signature: string;
}): Promise<Record<string, string>> => {
  const metadataPath = path.join(bundleDir, '..', 'metadata.json');
  const allowSkipGPG =
    String(process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION) === 'true' &&
    Boolean(getDevSettingsEnabled?.() && getSkipGPGVerification?.());
  if (!allowSkipGPG || expectedBuildNumber !== undefined) {
    return readVerifiedMetadataFile({
      appVersion,
      expectedAppVersion: app.getVersion(),
      expectedBuildNumber,
      bundleVersion,
      signature,
      metadataPath,
    });
  }
  return parseMetadataBuffer(
    readBundleFilesystem(() => readRegularFileBuffer(metadataPath)),
  );
};

export const TEST_SIGNATURE = `
-----BEGIN PGP SIGNED MESSAGE-----
Hash: SHA256

{
  "fileName": "metadata.json",
  "sha256": "bf3734ac6e59388fe23c40ce2960b6fd197c596af05dd08b3ccc8b201b78c52b",
  "size": 167265,
  "generatedAt": "2026-03-31T03:25:05.000Z",
  "appVersion": "6.1.0",
  "buildNumber": "2026032032",
  "bundleVersion": "7701116",
  "appType": "electron"
}
-----BEGIN PGP SIGNATURE-----

iQJCBAEBCAAsFiEE62iuVE8f3YzSZGJPs2mmepC/OHsFAmnLXs0OHGRldkBvbmVr
ZXkuc28ACgkQs2mmepC/OHtUkhAAoMZQc/Z1slPudePNjgO33XZwhWJNQkLeyPRL
Evz6JowioGdQjk1yJ+2jleSDDHRCceh6BzeqZqCFP58oRqug3MS4x1/7Egvza3l8
5vW+NeX9Ai8l4PniUDcC9IwBITsVz/wzjQdhOuVbtYcP4y/48JvctBNBj5cG7cG7
pMvOiXffUWjrBHToAKJec6V1N5L2b/2K3dutp10o3+tkfOznsHaD1vCpwxaeWcMx
W2I2SsH3uBDRYisY5W5mb5mDPbEuyqL+M+TLxHAGPwRe3+ExeipakPIJFfYsf5zi
6AnlllUv/QBH+1VZ7KauadPLD1HfMCPSbqQuTsgay56H7fvUe9khp2ysftgQ2tpc
NzTtQyZqIUeiUwBSTGqUvuLMCRChfGo7OBJE7Ec/VRzUIwGmN4Je+nY1JTYW+iR5
cRQ9j+aNAhLYLPkdUr9hMXaDjpSdGCBM0YpEoqSOzbuZEVCD92tzdfMUI+bdC6a/
I5cI5w1KTRKJ8irMfzm/TDcIenoUTvhzwqm+v69vFSR1LqWQMXnRvhONNTa9haov
+s+6KSUKPMH4Pa5AgRu5dkoj3UrbZUwt3tOIao97PXVXaFuSBLNhFEjS5yV+uOgK
Wfi3u5D2NWfhq0ZaV25yC16xDIe7SOXgHjNnR1vtt5L9ThZ2deidyiBJA6BFHZK6
RNAOJKE=
=JKzr
-----END PGP SIGNATURE-----`;
export const testExtractedSha256FromVerifyAscFile = async () => {
  const result = await readMetadataFileSha256(TEST_SIGNATURE);
  return (
    result ===
    'bf3734ac6e59388fe23c40ce2960b6fd197c596af05dd08b3ccc8b201b78c52b'
  );
};

const isWin = process.platform === 'win32';
export const getDriveLetter = () => {
  const appPath = app.getAppPath();
  return isWin ? appPath.substring(0, 3) : '';
};

export function getOwnMetadataHash(
  map: Record<string, string> | undefined,
  k: string,
): string | undefined {
  return map &&
    Object.prototype.hasOwnProperty.call(map, k) &&
    typeof map[k] === 'string'
    ? map[k]
    : undefined;
}

export const verifyBundleDirectoryStructure = (
  extractDir: string,
  metadata: Record<string, string>,
): void => {
  const resolvedExtractDir = path.resolve(extractDir);
  const rootStat = readBundleFilesystem(() =>
    fs.lstatSync(resolvedExtractDir, { throwIfNoEntry: false }),
  );
  if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new BundleVerificationError(
      'Bundle directory is invalid or a symlink',
      'structure',
    );
  }
  const buildDir = path.join(resolvedExtractDir, 'build');
  const walk = (dirPath: string) => {
    const entries = readBundleFilesystem(() =>
      fs.readdirSync(dirPath, { withFileTypes: true }),
    );
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isSymbolicLink()) {
        throw new BundleVerificationError(
          `Symbolic link detected in bundle directory: ${entry.name}`,
          'structure',
        );
      }
      if (entry.isDirectory()) {
        walk(fullPath);
      } else {
        if (!entry.isFile()) {
          throw new BundleVerificationError(
            `Non-regular file detected in bundle directory: ${entry.name}`,
            'structure',
          );
        }
        if (
          !(dirPath === resolvedExtractDir && entry.name === 'metadata.json') &&
          entry.name !== '.DS_Store'
        ) {
          const relativePath = path
            .relative(buildDir, fullPath)
            .split(path.sep)
            .join('/');
          if (
            relativePath.startsWith('../') ||
            relativePath === '..' ||
            !getOwnMetadataHash(metadata, relativePath)
          ) {
            throw new BundleVerificationError(
              `Unexpected file detected in bundle directory: ${relativePath}`,
              'structure',
            );
          }
        }
      }
    }
  };
  walk(resolvedExtractDir);
};

export const readVerifiedBundleFile = ({
  bundleDirPath,
  metadata,
  driveLetter,
  url,
  verifiedCache,
  allowIndexFallback = true,
}: {
  bundleDirPath: string;
  metadata: Record<string, string>;
  driveLetter: string;
  url: string;
  // When provided, a previously verified buffer for the same path + sha512 is
  // served without re-reading/re-hashing, and a fresh verification is stored.
  verifiedCache?: IVerifiedFileCache;
  allowIndexFallback?: boolean;
}): { filePath: string; buffer: Buffer } => {
  if (!bundleDirPath) {
    throw new OneKeyLocalError('Bundle directory path not found');
  }
  const replacedKey = url.replace(/^\/+/, '').trim();
  const normalizedBundleDir = bundleDirPath.replace(/\\/g, '/');
  const normalizedDrive = driveLetter.replace(/\\/g, '/');
  let key = (replacedKey || 'index.html')
    .replace(/\\/g, '/')
    .replace(normalizedBundleDir, '')
    .replace(normalizedDrive, '')
    .replace(/^[A-Za-z]:\//, '')
    .replace(/^\/+/, '')
    .trim();
  key = key || 'index.html';
  if (allowIndexFallback && !getOwnMetadataHash(metadata, key)) {
    logger.info(
      `${key}: File ${url} ${bundleDirPath} not found in metadata.json`,
    );
    key = 'index.html';
  }
  const sha512 = getOwnMetadataHash(metadata, key);
  const resolvedBundleDir = path.resolve(bundleDirPath);
  const filePath = path.resolve(resolvedBundleDir, key);
  if (!filePath.startsWith(`${resolvedBundleDir}${path.sep}`)) {
    throw new OneKeyLocalError(`File ${url} is outside bundle directory`);
  }
  if (!sha512) {
    logger.info(
      'checkFileHash error:',
      `${key}: ${url}, sha512 not found in metadata.json`,
    );
    throw new BundleVerificationError(
      `File ${url}, sha512 not found in metadata.json`,
      'structure',
    );
  }
  const cachedBuffer = verifiedCache?.get(filePath, sha512);
  if (cachedBuffer) {
    return { filePath, buffer: cachedBuffer };
  }
  readBundleFilesystem(() => {
    const extractDir = path.dirname(resolvedBundleDir);
    for (let dir = path.dirname(filePath); ; dir = path.dirname(dir)) {
      if (!fs.lstatSync(dir).isDirectory()) {
        throw new BundleVerificationError(
          'Bundle asset parent is not a regular directory',
          'structure',
        );
      }
      if (dir === extractDir) break;
    }
  });
  const buffer = readFileMatchingSha512(filePath, sha512, url);
  verifiedCache?.set(filePath, sha512, buffer);
  return { filePath, buffer };
};

export const checkFileHash = (
  params: Parameters<typeof readVerifiedBundleFile>[0],
) => readVerifiedBundleFile(params).filePath;
