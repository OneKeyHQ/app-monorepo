#!/usr/bin/env node
/* eslint-disable onekey/no-raw-error */
/* cspell:ignore aapt xhdpi mdpi hdpi xxhdpi xxxhdpi nodpi anydpi uncrunched udev onekeyd icns BSDIFF BSDIFFZ Bsdiff bsdiff cand newhash oldhash eocd EOCD */

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const {
  BSDIFFZ1_HEADER_BYTES,
  MAX_PATCH_FILE_BYTES,
  MAX_PATCH_INPUT_BYTES,
  MAX_PATCH_OUTPUT_BYTES,
  PATCH_ALGORITHM_BSDIFF_ZLIB_1,
  applyBsdiffZ1Patch,
  createBsdiffZ1Patch,
} = require('./bsdiff');

const PATCHES_DIR_NAME = '.patches';
const MAX_SOURCE_PATH_HINTS = 16;
const MIN_PATCH_SAVINGS_BYTES = 100;

function deterministicStringify(value, space = 2) {
  const sortDeep = (node) => {
    if (Array.isArray(node)) {
      return node.map(sortDeep);
    }
    if (node && typeof node === 'object') {
      const out = {};
      for (const key of Object.keys(node).toSorted()) {
        out[key] = sortDeep(node[key]);
      }
      return out;
    }
    return node;
  };
  return JSON.stringify(sortDeep(value), null, space);
}

const RESERVED_METADATA_KEYS = Object.freeze([
  'requiresBackgroundBundle',
  'backgroundProtocolVersion',
  'requiresCommonBundle',
  'bundleFormat',
  'storageSchemaVersion',
]);

const RESERVED_METADATA_KEY_SET = new Set(RESERVED_METADATA_KEYS);

const SUPPORTED_APP_TYPES = Object.freeze(['ios', 'android', 'electron']);

const HASH_ALGORITHMS = Object.freeze({
  electron: 'sha512',
  ios: 'sha256',
  android: 'sha256',
});

const HASH_HEX_LENGTHS = Object.freeze({
  sha256: 64,
  sha512: 128,
});

const FORBIDDEN_BUNDLE_FILE_NAMES = new Set([
  'metadata.json',
  'diff-manifest.json',
  'dist.zip',
  '.DS_Store',
  PATCHES_DIR_NAME,
]);

const ELECTRON_ASAR_EXCLUDED_ICON_PATHS = new Set([
  'static/images/icons/512x512.icns',
  'static/images/icons/512x512@2x.png',
  'static/images/icons/background.tiff',
  'static/images/icons/dmg.icns',
  'static/images/icons/icon.icns',
  'static/images/icons/installerIcon.ico',
  'static/images/icons/installerSidebar.bmp',
]);

function isBuiltinNonPreservedFile(appType, relPath) {
  if (appType === 'electron') {
    return (
      ELECTRON_ASAR_EXCLUDED_ICON_PATHS.has(relPath) ||
      relPath.startsWith('static/bin/')
    );
  }
  if (appType === 'android') {
    return (
      /^assets\/raw(?:-[^/]+)?\/.+/.test(relPath) ||
      /^assets\/drawable(?:-[^/]+)?\/.+/.test(relPath)
    );
  }
  return false;
}

function isHexOfLength(value, expectedLength) {
  return (
    typeof value === 'string' &&
    value.length === expectedLength &&
    /^[0-9a-fA-F]+$/.test(value)
  );
}

function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function hashBufferWithAlgorithm(buffer, algorithm) {
  return crypto.createHash(algorithm).update(buffer).digest('hex');
}

function hashFileWithAlgorithm(filePath, algorithm) {
  return hashBufferWithAlgorithm(fs.readFileSync(filePath), algorithm);
}

function assertNonEmptyString(value, fieldName) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Missing or invalid required option: ${fieldName}`);
  }
  return value.trim();
}

function assertVersionValue(value, fieldName) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return assertNonEmptyString(value, fieldName);
}

function assertPlainObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return value;
}

function sortObjectKeys(obj) {
  const sorted = {};
  for (const key of Object.keys(obj).toSorted()) {
    sorted[key] = obj[key];
  }
  return sorted;
}

function assertSafeRelativePath(relPath, label) {
  if (typeof relPath !== 'string' || relPath.length === 0) {
    throw new Error(`${label} contains an empty file path key`);
  }
  if (
    relPath.includes('\0') ||
    relPath.includes('\r') ||
    relPath.includes('\n') ||
    relPath.includes('\\') ||
    path.isAbsolute(relPath)
  ) {
    throw new Error(`${label} contains an unsafe file path: ${relPath}`);
  }
  if (
    FORBIDDEN_BUNDLE_FILE_NAMES.has(relPath) ||
    relPath.startsWith(`${PATCHES_DIR_NAME}/`)
  ) {
    throw new Error(`${label} contains a forbidden file path: ${relPath}`);
  }
  const segments = relPath.split('/');
  if (segments.some((seg) => seg.length === 0 || seg === '.' || seg === '..')) {
    throw new Error(`${label} contains a path traversal entry: ${relPath}`);
  }
  return relPath;
}

function assertSafeSourceHintPath(relPath, label) {
  if (typeof relPath !== 'string' || relPath.length === 0) {
    throw new Error(`${label} contains an empty source hint path`);
  }
  if (
    relPath.includes('\0') ||
    relPath.includes('\r') ||
    relPath.includes('\n') ||
    relPath.includes('\\') ||
    path.isAbsolute(relPath)
  ) {
    throw new Error(`${label} contains an unsafe source hint path: ${relPath}`);
  }
  const segments = relPath.split('/');
  if (segments.some((seg) => seg.length === 0 || seg === '.' || seg === '..')) {
    throw new Error(`${label} contains a path traversal hint: ${relPath}`);
  }
  return relPath;
}

function assertSafePatchRelativePath(relPath, label) {
  if (
    typeof relPath !== 'string' ||
    !relPath.startsWith(`${PATCHES_DIR_NAME}/`) ||
    relPath.includes('\0') ||
    relPath.includes('\r') ||
    relPath.includes('\n') ||
    relPath.includes('\\') ||
    path.isAbsolute(relPath)
  ) {
    throw new Error(`${label} contains an unsafe patchPath: ${relPath}`);
  }
  const segments = relPath.split('/');
  if (
    segments.length < 2 ||
    segments[0] !== PATCHES_DIR_NAME ||
    segments.some((seg) => seg.length === 0 || seg === '.' || seg === '..')
  ) {
    throw new Error(`${label} contains an invalid patchPath: ${relPath}`);
  }
  return relPath;
}

function assertSafeArchiveSubpath(relPath, label) {
  if (typeof relPath !== 'string' || relPath.length === 0) {
    throw new Error(`${label} contains an empty path`);
  }
  if (
    relPath.includes('\0') ||
    relPath.includes('\r') ||
    relPath.includes('\n') ||
    relPath.includes('\\') ||
    path.isAbsolute(relPath)
  ) {
    throw new Error(`${label} contains an unsafe path: ${relPath}`);
  }
  const segments = relPath.split('/');
  if (segments.some((seg) => seg.length === 0 || seg === '.' || seg === '..')) {
    throw new Error(`${label} contains a path traversal entry: ${relPath}`);
  }
  return relPath;
}

const MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES = 256 * 1024 * 1024;
const ZIP_EOCD_SIG = 0x06_05_4b_50;
const ZIP64_LOCATOR_SIG = 0x07_06_4b_50;
const ZIP64_EOCD_SIG = 0x06_06_4b_50;
const ZIP_CD_SIG = 0x02_01_4b_50;
const ZIP_LFH_SIG = 0x04_03_4b_50;

function readExactSlice(fd, offset, length) {
  const buf = Buffer.allocUnsafe(length);
  let totalRead = 0;
  while (totalRead < length) {
    const bytesRead = fs.readSync(
      fd,
      buf,
      totalRead,
      length - totalRead,
      offset + totalRead,
    );
    if (bytesRead <= 0) {
      throw new Error(
        `Unexpected EOF reading ZIP archive at offset ${offset + totalRead}`,
      );
    }
    totalRead += bytesRead;
  }
  return buf;
}

function openZipArchive(archivePath) {
  const stat = fs.statSync(archivePath, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) {
    throw new Error(`ZIP archive not found: ${archivePath}`);
  }
  const fileSize = stat.size;
  if (fileSize < 22) {
    throw new Error(`Invalid or truncated ZIP archive: ${archivePath}`);
  }
  const fd = fs.openSync(archivePath, 'r');
  try {
    const tailLen = Math.min(fileSize, 22 + 65_535);
    const tailOffset = fileSize - tailLen;
    const tailBuf = readExactSlice(fd, tailOffset, tailLen);
    let eocdPos = -1;
    for (let i = tailLen - 22; i >= 0; i -= 1) {
      if (tailBuf.readUInt32LE(i) === ZIP_EOCD_SIG) {
        const commentLen = tailBuf.readUInt16LE(i + 20);
        if (i + 22 + commentLen === tailLen) {
          eocdPos = i;
          break;
        }
      }
    }
    if (eocdPos < 0) {
      throw new Error(
        `Unable to locate ZIP End of Central Directory: ${archivePath}`,
      );
    }

    const diskNumber = tailBuf.readUInt16LE(eocdPos + 4);
    const cdDiskNumber = tailBuf.readUInt16LE(eocdPos + 6);
    let totalEntries = tailBuf.readUInt16LE(eocdPos + 10);
    let cdSize = tailBuf.readUInt32LE(eocdPos + 12);
    let cdOffset = tailBuf.readUInt32LE(eocdPos + 16);

    if (
      (diskNumber !== 0 && diskNumber !== 0xff_ff) ||
      (cdDiskNumber !== 0 && cdDiskNumber !== 0xff_ff)
    ) {
      throw new Error(
        `Multi-disk ZIP archives are not supported: ${archivePath}`,
      );
    }

    const eocdFileOffset = tailOffset + eocdPos;
    if (
      totalEntries === 0xff_ff ||
      cdSize === 0xff_ff_ff_ff ||
      cdOffset === 0xff_ff_ff_ff
    ) {
      if (eocdFileOffset < 20) {
        throw new Error(`Truncated ZIP64 locator in ${archivePath}`);
      }
      const locator = readExactSlice(fd, eocdFileOffset - 20, 20);
      if (locator.readUInt32LE(0) !== ZIP64_LOCATOR_SIG) {
        throw new Error(`Invalid ZIP64 locator signature in ${archivePath}`);
      }
      const zip64EocdOffsetBig = locator.readBigUInt64LE(8);
      if (zip64EocdOffsetBig > BigInt(fileSize - 56)) {
        throw new Error(`Invalid ZIP64 EOCD offset in ${archivePath}`);
      }
      const zip64Eocd = readExactSlice(fd, Number(zip64EocdOffsetBig), 56);
      if (zip64Eocd.readUInt32LE(0) !== ZIP64_EOCD_SIG) {
        throw new Error(`Invalid ZIP64 EOCD signature in ${archivePath}`);
      }
      const z64Entries = zip64Eocd.readBigUInt64LE(32);
      const z64CdSize = zip64Eocd.readBigUInt64LE(40);
      const z64CdOffset = zip64Eocd.readBigUInt64LE(48);
      if (
        z64Entries > BigInt(Number.MAX_SAFE_INTEGER) ||
        z64CdSize > BigInt(Number.MAX_SAFE_INTEGER) ||
        z64CdOffset > BigInt(Number.MAX_SAFE_INTEGER)
      ) {
        throw new Error(
          `ZIP64 metadata exceeds safe integer range: ${archivePath}`,
        );
      }
      totalEntries = Number(z64Entries);
      cdSize = Number(z64CdSize);
      cdOffset = Number(z64CdOffset);
    }

    if (cdOffset < 0 || cdSize < 0 || cdOffset + cdSize > fileSize) {
      throw new Error(`ZIP Central Directory out of bounds in ${archivePath}`);
    }

    const cdBuf = readExactSlice(fd, cdOffset, cdSize);
    const entryMap = new Map();
    const duplicateEntries = new Set();
    const fileEntryNames = [];
    let pos = 0;

    for (let idx = 0; idx < totalEntries; idx += 1) {
      if (pos + 46 > cdBuf.length || cdBuf.readUInt32LE(pos) !== ZIP_CD_SIG) {
        throw new Error(
          `Corrupt ZIP Central Directory entry ${idx} in ${archivePath}`,
        );
      }
      const versionMadeBy = cdBuf.readUInt16LE(pos + 4);
      const flags = cdBuf.readUInt16LE(pos + 8);
      const method = cdBuf.readUInt16LE(pos + 10);
      const crc32 = cdBuf.readUInt32LE(pos + 16);
      let compressedSize = cdBuf.readUInt32LE(pos + 20);
      let uncompressedSize = cdBuf.readUInt32LE(pos + 24);
      const nameLen = cdBuf.readUInt16LE(pos + 28);
      const extraLen = cdBuf.readUInt16LE(pos + 30);
      const commentLen = cdBuf.readUInt16LE(pos + 32);
      const externalAttr = cdBuf.readUInt32LE(pos + 38);
      let localHeaderOffset = cdBuf.readUInt32LE(pos + 42);

      const nameStart = pos + 46;
      const extraStart = nameStart + nameLen;
      const nextPos = extraStart + extraLen + commentLen;
      if (nextPos > cdBuf.length) {
        throw new Error(
          `Truncated ZIP Central Directory entry ${idx} in ${archivePath}`,
        );
      }

      const name = cdBuf.subarray(nameStart, extraStart).toString('utf8');

      if (
        uncompressedSize === 0xff_ff_ff_ff ||
        compressedSize === 0xff_ff_ff_ff ||
        localHeaderOffset === 0xff_ff_ff_ff
      ) {
        let ePos = extraStart;
        const extraEnd = extraStart + extraLen;
        while (ePos + 4 <= extraEnd) {
          const headerId = cdBuf.readUInt16LE(ePos);
          const dataSize = cdBuf.readUInt16LE(ePos + 2);
          ePos += 4;
          if (ePos + dataSize > extraEnd) break;
          if (headerId === 0x00_01) {
            let zPos = ePos;
            const zEnd = ePos + dataSize;
            if (uncompressedSize === 0xff_ff_ff_ff && zPos + 8 <= zEnd) {
              uncompressedSize = Number(cdBuf.readBigUInt64LE(zPos));
              zPos += 8;
            }
            if (compressedSize === 0xff_ff_ff_ff && zPos + 8 <= zEnd) {
              compressedSize = Number(cdBuf.readBigUInt64LE(zPos));
              zPos += 8;
            }
            if (localHeaderOffset === 0xff_ff_ff_ff && zPos + 8 <= zEnd) {
              localHeaderOffset = Number(cdBuf.readBigUInt64LE(zPos));
            }
            break;
          }
          ePos += dataSize;
        }
      }

      const hostOs = versionMadeBy >> 8;
      const unixType = (externalAttr >>> 16) & 0o17_0000;
      const isSymlink = hostOs === 3 && unixType === 0o12_0000;
      const isDirectory =
        name.endsWith('/') || (hostOs === 3 && unixType === 0o04_0000);

      if (!isDirectory) {
        if (entryMap.has(name)) {
          duplicateEntries.add(name);
        } else {
          entryMap.set(name, {
            name,
            flags,
            method,
            crc32,
            compressedSize,
            uncompressedSize,
            localHeaderOffset,
            isSymlink,
            isDirectory,
          });
          fileEntryNames.push(name);
        }
      }
      pos = nextPos;
    }

    let closed = false;
    const close = () => {
      if (!closed) {
        closed = true;
        fs.closeSync(fd);
      }
    };

    const readEntry = (
      entryName,
      { maxUncompressedBytes = MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES } = {},
    ) => {
      if (closed) {
        throw new Error(`ZIP archive already closed: ${archivePath}`);
      }
      if (duplicateEntries.has(entryName)) {
        throw new Error(`Duplicate ZIP entry "${entryName}" in ${archivePath}`);
      }
      const meta = entryMap.get(entryName);
      if (!meta) return null;
      if (meta.isSymlink) {
        throw new Error(
          `Refusing symbolic link ZIP entry "${entryName}" in ${archivePath}`,
        );
      }
      if ((meta.flags & 0x01) !== 0) {
        throw new Error(
          `Encrypted ZIP entry "${entryName}" is not supported in ${archivePath}`,
        );
      }
      if (
        !Number.isSafeInteger(meta.uncompressedSize) ||
        meta.uncompressedSize < 0 ||
        meta.uncompressedSize > maxUncompressedBytes
      ) {
        throw new Error(
          `ZIP entry "${entryName}" exceeds max uncompressed size (${meta.uncompressedSize} > ${maxUncompressedBytes})`,
        );
      }
      if (meta.localHeaderOffset + 30 > fileSize) {
        throw new Error(
          `ZIP local header out of bounds for "${entryName}" in ${archivePath}`,
        );
      }
      const lfh = readExactSlice(fd, meta.localHeaderOffset, 30);
      if (lfh.readUInt32LE(0) !== ZIP_LFH_SIG) {
        throw new Error(
          `Invalid ZIP local header signature for "${entryName}" in ${archivePath}`,
        );
      }
      const lfhNameLen = lfh.readUInt16LE(26);
      const lfhExtraLen = lfh.readUInt16LE(28);
      const dataOffset = meta.localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
      if (
        !Number.isSafeInteger(meta.compressedSize) ||
        meta.compressedSize < 0 ||
        dataOffset + meta.compressedSize > fileSize
      ) {
        throw new Error(
          `ZIP entry data out of bounds for "${entryName}" in ${archivePath}`,
        );
      }
      const compressed =
        meta.compressedSize > 0
          ? readExactSlice(fd, dataOffset, meta.compressedSize)
          : Buffer.alloc(0);

      let data;
      if (meta.method === 0) {
        if (compressed.length !== meta.uncompressedSize) {
          throw new Error(
            `ZIP stored entry size mismatch for "${entryName}" in ${archivePath}`,
          );
        }
        data = compressed;
      } else if (meta.method === 8) {
        data = zlib.inflateRawSync(compressed, {
          maxOutputLength: maxUncompressedBytes,
        });
        if (data.length !== meta.uncompressedSize) {
          throw new Error(
            `ZIP deflated entry size mismatch for "${entryName}" in ${archivePath}`,
          );
        }
      } else {
        throw new Error(
          `Unsupported ZIP compression method ${meta.method} for "${entryName}" in ${archivePath}`,
        );
      }

      if (typeof zlib.crc32 === 'function') {
        const actualCrc = zlib.crc32(data) >>> 0;
        if (actualCrc !== meta.crc32 >>> 0) {
          throw new Error(
            `ZIP CRC-32 mismatch for "${entryName}" in ${archivePath}`,
          );
        }
      }
      return data;
    };

    return {
      archivePath,
      entryNames: fileEntryNames,
      hasEntry: (name) => entryMap.has(name),
      getEntryMeta: (name) => entryMap.get(name) || null,
      readEntry,
      close,
    };
  } catch (error) {
    fs.closeSync(fd);
    throw error;
  }
}

function withZipArchive(archivePath, fn) {
  const zip = openZipArchive(archivePath);
  try {
    return fn(zip);
  } finally {
    zip.close();
  }
}

function normalizeHashedBundlePath(relPath) {
  const dir = path.posix.dirname(relPath);
  const base = path.posix.basename(relPath);
  const normalized = base.replace(
    /([.-])[0-9a-f]{8,32}(?=\.(?:(?:chunk|bundle)\.)?(?:worker\.)?(?:js|mjs|cjs|css|wasm|hbc|bundle)$)/gi,
    '$1<hash>',
  );
  if (normalized === base) return null;
  return dir === '.' ? normalized : `${dir}/${normalized}`;
}

function parseAapt2ResourcesDump(dumpText) {
  const byPhysicalPath = new Map();
  if (typeof dumpText !== 'string' || !dumpText.trim()) return byPhysicalPath;

  let currentType = '';
  let currentName = '';
  for (const rawLine of dumpText.split(/\r?\n/)) {
    if (/^\s*resource\s+0x[0-9a-f]+\s+/i.test(rawLine)) {
      const resMatch = rawLine.match(
        /^\s*resource\s+0x[0-9a-f]+\s+(drawable|raw)\/([^\s:]+)/i,
      );
      if (resMatch) {
        currentType = resMatch[1].toLowerCase();
        currentName = resMatch[2];
      } else {
        currentType = '';
        currentName = '';
      }
    } else if (currentType && currentName) {
      const fileMatch = rawLine.match(
        /^\s*\(([^)]*)\)\s+\(file\)\s+(res\/[^\s]+)/,
      );
      if (fileMatch) {
        const qualifiers = fileMatch[1].trim();
        const physicalPath = fileMatch[2].trim();
        const ext = path.posix.extname(physicalPath).toLowerCase();
        // Only align plain default or density(-vN) qualifiers to Metro logical paths;
        // ignore night/land/rtl/etc. variants so we never cross-match configurations.
        const plainMatch = qualifiers.match(
          /^(?:(ldpi|mdpi|hdpi|xhdpi|xxhdpi|xxxhdpi|nodpi|anydpi)(?:-v\d+)?|v\d+)?$/i,
        );
        if (plainMatch) {
          const density = plainMatch[1] ? plainMatch[1].toLowerCase() : null;
          let folder = currentType;
          if (currentType === 'drawable' && density) {
            folder = `drawable-${density}`;
          }
          const exactLogicalPath = `assets/${folder}/${currentName}${ext}`;
          const strippedName = currentName.replace(/^_+/, '');
          const normalizedLogicalPath =
            strippedName && strippedName !== currentName
              ? `assets/${folder}/${strippedName}${ext}`
              : null;
          byPhysicalPath.set(physicalPath, {
            logicalPath: exactLogicalPath,
            normalizedLogicalPath,
            density,
          });
        }
      }
    }
  }
  return byPhysicalPath;
}

function classifyAndroidPhysicalEntry(physicalPath, aapt2Entry) {
  let density = aapt2Entry?.density || null;
  let logicalPath = aapt2Entry?.logicalPath || null;
  let normalizedLogicalPath = aapt2Entry?.normalizedLogicalPath || null;

  if (!density) {
    const qualMatch = physicalPath.match(
      /^res\/drawable-([a-z0-9]+dpi)(?:-v\d+)?\//i,
    );
    if (qualMatch) density = qualMatch[1].toLowerCase();
  }
  if (!logicalPath) {
    const drawableMatch = physicalPath.match(
      /^res\/(drawable(?:-[a-z0-9]+dpi)?)(?:-v\d+)?\/([^/]+)$/i,
    );
    const rawMatch = physicalPath.match(/^res\/(raw)(?:-v\d+)?\/([^/]+)$/i);
    if (drawableMatch) {
      const folder = drawableMatch[1].toLowerCase();
      const fileName = drawableMatch[2];
      logicalPath = `assets/${folder}/${fileName}`;
      const stripped = fileName.replace(/^_+/, '');
      if (stripped && stripped !== fileName) {
        normalizedLogicalPath = `assets/${folder}/${stripped}`;
      }
    } else if (rawMatch) {
      const fileName = rawMatch[2];
      logicalPath = `assets/raw/${fileName}`;
      const stripped = fileName.replace(/^_+/, '');
      if (stripped && stripped !== fileName) {
        normalizedLogicalPath = `assets/raw/${stripped}`;
      }
    }
  }

  return { density, logicalPath, normalizedLogicalPath };
}

function isAndroidEntrySplitSafe(physicalPath, density, isAab, logicalPath) {
  if (!isAab) return true;
  if (physicalPath.startsWith('assets/')) return true;
  if (/^res\/raw(?:-[^/]+)?\//.test(physicalPath)) return true;
  if (
    /^res\/drawable(?:-(?:nodpi|anydpi))?(?:-v\d+)?\//.test(physicalPath) ||
    density === 'nodpi' ||
    density === 'anydpi'
  ) {
    return true;
  }
  if (
    typeof logicalPath === 'string' &&
    (/^assets\/raw(?:-[^/]+)?\//.test(logicalPath) ||
      /^assets\/drawable(?:-(?:nodpi|anydpi))?\//.test(logicalPath))
  ) {
    return true;
  }
  return false;
}

function extractAndroidStaticAssetIndex({ archivePath, aapt2DumpText = '' }) {
  if (!fs.existsSync(archivePath) || !fs.statSync(archivePath).isFile()) {
    throw new Error(`Android artifact not found: ${archivePath}`);
  }
  return withZipArchive(archivePath, (zip) => {
    const entries = zip.entryNames;
    const isAab = entries.some((entry) => entry.startsWith('base/'));
    const aapt2Map = parseAapt2ResourcesDump(aapt2DumpText);
    const bySha256 = {};
    const exactByLogicalPath = new Map();
    const normalizedByLogicalPath = new Map();

    for (const entryName of entries) {
      let physicalPath = entryName;
      if (isAab) {
        physicalPath = entryName.startsWith('base/')
          ? entryName.slice('base/'.length)
          : '';
      }
      if (
        physicalPath &&
        (physicalPath.startsWith('res/') || physicalPath.startsWith('assets/'))
      ) {
        assertSafeArchiveSubpath(
          physicalPath,
          `Android archive entry (${entryName})`,
        );
        const bytes = zip.readEntry(entryName);
        if (!bytes) {
          throw new Error(`Unable to read Android archive entry: ${entryName}`);
        }
        const sha256 = sha256Buffer(bytes);
        const { density, logicalPath, normalizedLogicalPath } =
          classifyAndroidPhysicalEntry(
            physicalPath,
            aapt2Map.get(physicalPath),
          );
        const splitSafe = isAndroidEntrySplitSafe(
          physicalPath,
          density,
          isAab,
          normalizedLogicalPath || logicalPath,
        );
        const record = {
          physicalPath,
          archiveEntry: entryName,
          size: bytes.length,
          density,
          splitSafe,
          ...(logicalPath ? { logicalPath } : {}),
          ...(normalizedLogicalPath ? { normalizedLogicalPath } : {}),
        };
        if (!bySha256[sha256]) bySha256[sha256] = [];
        bySha256[sha256].push(record);
        const recordWithSha = { ...record, sha256 };
        if (logicalPath) {
          if (!exactByLogicalPath.has(logicalPath)) {
            exactByLogicalPath.set(logicalPath, []);
          }
          exactByLogicalPath.get(logicalPath).push(recordWithSha);
        }
        if (normalizedLogicalPath) {
          if (!normalizedByLogicalPath.has(normalizedLogicalPath)) {
            normalizedByLogicalPath.set(normalizedLogicalPath, []);
          }
          normalizedByLogicalPath
            .get(normalizedLogicalPath)
            .push(recordWithSha);
        }
      }
    }

    // Exact match wins; normalized (leading-underscore stripped Metro path) is used
    // ONLY when there is no exact match and the normalized match is unambiguous (length === 1).
    const byLogicalPath = {};
    for (const [key, list] of exactByLogicalPath.entries()) {
      if (list.length === 1) {
        byLogicalPath[key] = list[0];
      }
    }
    for (const [key, list] of normalizedByLogicalPath.entries()) {
      if (!exactByLogicalPath.has(key) && list.length === 1) {
        byLogicalPath[key] = list[0];
      }
    }

    return {
      schemaVersion: 1,
      platform: 'android',
      archiveType: isAab ? 'aab' : 'apk',
      bySha256: sortObjectKeys(bySha256),
      byLogicalPath: sortObjectKeys(byLogicalPath),
    };
  });
}

function validateFullMetadataSpec(metadata, appType, label = 'metadata.json') {
  assertPlainObject(metadata, label);
  if (!SUPPORTED_APP_TYPES.includes(appType)) {
    throw new Error(
      `Unsupported appType "${appType}". Expected one of: ${SUPPORTED_APP_TYPES.join(', ')}`,
    );
  }
  const hashAlgorithm = HASH_ALGORITHMS[appType];
  const expectedHexLen = HASH_HEX_LENGTHS[hashAlgorithm];
  const fileEntries = {};
  const reservedEntries = {};

  for (const [key, value] of Object.entries(metadata)) {
    if (RESERVED_METADATA_KEY_SET.has(key)) {
      if (appType === 'electron') {
        throw new Error(
          `${label} for electron must not contain reserved mobile key "${key}"`,
        );
      }
      if (typeof value !== 'string' || value.length === 0) {
        throw new Error(`${label} has invalid reserved value for key "${key}"`);
      }
      reservedEntries[key] = value;
    } else {
      assertSafeRelativePath(key, label);
      if (typeof value !== 'string' || value.length === 0) {
        throw new Error(
          `${label} has non-string or empty hash for file key "${key}"`,
        );
      }
      if (!isHexOfLength(value, expectedHexLen)) {
        throw new Error(
          `${label} has invalid ${hashAlgorithm} hash for file key "${key}"`,
        );
      }
      fileEntries[key] = value.toLowerCase();
    }
  }

  return {
    hashAlgorithm,
    fileEntries,
    reservedEntries,
  };
}

function validateDiffManifestSpec(
  diffManifest,
  {
    appType,
    appVersion,
    bundleVersion,
    targetMetadata,
    targetMetadataSha256,
  } = {},
) {
  assertPlainObject(diffManifest, 'diff-manifest.json');
  if (diffManifest.schemaVersion !== 1) {
    throw new Error(
      `Unsupported diff-manifest schemaVersion: ${String(diffManifest.schemaVersion)}`,
    );
  }
  if (diffManifest.patchAlgorithm !== PATCH_ALGORITHM_BSDIFF_ZLIB_1) {
    throw new Error(
      `Unsupported diff-manifest patchAlgorithm: ${String(diffManifest.patchAlgorithm)}`,
    );
  }
  const manifestAppType = assertNonEmptyString(
    diffManifest.appType,
    'diffManifest.appType',
  );
  if (!SUPPORTED_APP_TYPES.includes(manifestAppType)) {
    throw new Error(`Unsupported diffManifest.appType: ${manifestAppType}`);
  }
  if (appType && manifestAppType !== appType) {
    throw new Error(
      `diffManifest.appType mismatch: expected "${appType}", got "${manifestAppType}"`,
    );
  }
  if (appVersion && String(diffManifest.appVersion) !== String(appVersion)) {
    throw new Error(
      `diffManifest.appVersion mismatch: expected "${appVersion}", got "${String(diffManifest.appVersion)}"`,
    );
  }
  if (
    bundleVersion &&
    String(diffManifest.targetBundleVersion) !== String(bundleVersion)
  ) {
    throw new Error(
      `diffManifest.targetBundleVersion mismatch: expected "${bundleVersion}", got "${String(diffManifest.targetBundleVersion)}"`,
    );
  }
  const expectedHashAlgorithm = HASH_ALGORITHMS[manifestAppType];
  if (diffManifest.hashAlgorithm !== expectedHashAlgorithm) {
    throw new Error(
      `diffManifest.hashAlgorithm mismatch: expected "${expectedHashAlgorithm}", got "${String(diffManifest.hashAlgorithm)}"`,
    );
  }
  if (!isHexOfLength(diffManifest.baseMetadataSha256, 64)) {
    throw new Error(
      'diffManifest.baseMetadataSha256 must be 64-char sha256 hex',
    );
  }
  if (!isHexOfLength(diffManifest.targetMetadataSha256, 64)) {
    throw new Error(
      'diffManifest.targetMetadataSha256 must be 64-char sha256 hex',
    );
  }
  if (
    targetMetadataSha256 &&
    diffManifest.targetMetadataSha256.toLowerCase() !==
      targetMetadataSha256.toLowerCase()
  ) {
    throw new Error(
      'diffManifest.targetMetadataSha256 does not match metadata.json',
    );
  }

  assertPlainObject(diffManifest.changedFiles, 'diffManifest.changedFiles');
  assertPlainObject(diffManifest.reusedFiles, 'diffManifest.reusedFiles');
  assertPlainObject(diffManifest.patchedFiles, 'diffManifest.patchedFiles');
  const expectedHexLen = HASH_HEX_LENGTHS[expectedHashAlgorithm];

  for (const [relPath, hash] of Object.entries(diffManifest.changedFiles)) {
    assertSafeRelativePath(relPath, 'diffManifest.changedFiles');
    if (!isHexOfLength(hash, expectedHexLen)) {
      throw new Error(
        `Invalid ${expectedHashAlgorithm} hash in changedFiles for "${relPath}"`,
      );
    }
    if (
      Object.prototype.hasOwnProperty.call(diffManifest.reusedFiles, relPath) ||
      Object.prototype.hasOwnProperty.call(diffManifest.patchedFiles, relPath)
    ) {
      throw new Error(
        `Overlapping file path in changedFiles/reusedFiles/patchedFiles: "${relPath}"`,
      );
    }
  }

  for (const [relPath, hash] of Object.entries(diffManifest.reusedFiles)) {
    assertSafeRelativePath(relPath, 'diffManifest.reusedFiles');
    if (!isHexOfLength(hash, expectedHexLen)) {
      throw new Error(
        `Invalid ${expectedHashAlgorithm} hash in reusedFiles for "${relPath}"`,
      );
    }
    if (
      Object.prototype.hasOwnProperty.call(diffManifest.patchedFiles, relPath)
    ) {
      throw new Error(
        `Overlapping file path in reusedFiles and patchedFiles: "${relPath}"`,
      );
    }
  }

  if (diffManifest.reuseSources !== undefined) {
    assertPlainObject(diffManifest.reuseSources, 'diffManifest.reuseSources');
    for (const [relPath, hints] of Object.entries(diffManifest.reuseSources)) {
      assertSafeRelativePath(relPath, 'diffManifest.reuseSources');
      if (
        !Object.prototype.hasOwnProperty.call(diffManifest.reusedFiles, relPath)
      ) {
        throw new Error(`reuseSources key not in reusedFiles: "${relPath}"`);
      }
      if (!Array.isArray(hints) || hints.length > MAX_SOURCE_PATH_HINTS) {
        throw new Error(`Invalid reuseSources hints for "${relPath}"`);
      }
      for (const hint of hints) {
        assertSafeSourceHintPath(hint, `reuseSources[${relPath}]`);
      }
    }
  }

  const seenPatchPaths = new Set();
  for (const [relPath, entry] of Object.entries(diffManifest.patchedFiles)) {
    assertSafeRelativePath(relPath, 'diffManifest.patchedFiles');
    assertPlainObject(entry, `diffManifest.patchedFiles[${relPath}]`);
    assertSafeRelativePath(entry.basePath, `patchedFiles[${relPath}].basePath`);
    assertSafePatchRelativePath(
      entry.patchPath,
      `patchedFiles[${relPath}].patchPath`,
    );
    if (seenPatchPaths.has(entry.patchPath)) {
      throw new Error(
        `Duplicate patchPath in patchedFiles: ${entry.patchPath}`,
      );
    }
    seenPatchPaths.add(entry.patchPath);
    if (!isHexOfLength(entry.hash, expectedHexLen)) {
      throw new Error(`Invalid target hash in patchedFiles for "${relPath}"`);
    }
    if (!isHexOfLength(entry.baseSha256, 64)) {
      throw new Error(`Invalid baseSha256 in patchedFiles for "${relPath}"`);
    }
    if (!isHexOfLength(entry.patchSha256, 64)) {
      throw new Error(`Invalid patchSha256 in patchedFiles for "${relPath}"`);
    }
    if (
      !Number.isInteger(entry.baseSize) ||
      entry.baseSize < 0 ||
      entry.baseSize > MAX_PATCH_INPUT_BYTES ||
      !Number.isInteger(entry.targetSize) ||
      entry.targetSize < 0 ||
      entry.targetSize > MAX_PATCH_OUTPUT_BYTES ||
      !Number.isInteger(entry.patchSize) ||
      entry.patchSize < BSDIFFZ1_HEADER_BYTES ||
      entry.patchSize > MAX_PATCH_FILE_BYTES
    ) {
      throw new Error(`Invalid sizes in patchedFiles for "${relPath}"`);
    }
    if (entry.baseSourcePaths !== undefined) {
      if (
        !Array.isArray(entry.baseSourcePaths) ||
        entry.baseSourcePaths.length > MAX_SOURCE_PATH_HINTS
      ) {
        throw new Error(`Invalid baseSourcePaths for "${relPath}"`);
      }
      for (const hint of entry.baseSourcePaths) {
        assertSafeSourceHintPath(hint, `baseSourcePaths[${relPath}]`);
      }
    }
  }

  if (diffManifest.deletedFiles !== undefined) {
    if (!Array.isArray(diffManifest.deletedFiles)) {
      throw new Error('diffManifest.deletedFiles must be an array');
    }
    for (const deletedPath of diffManifest.deletedFiles) {
      assertSafeRelativePath(deletedPath, 'diffManifest.deletedFiles');
      if (
        Object.prototype.hasOwnProperty.call(
          diffManifest.changedFiles,
          deletedPath,
        ) ||
        Object.prototype.hasOwnProperty.call(
          diffManifest.reusedFiles,
          deletedPath,
        ) ||
        Object.prototype.hasOwnProperty.call(
          diffManifest.patchedFiles,
          deletedPath,
        )
      ) {
        throw new Error(
          `deletedFiles entry "${deletedPath}" overlaps active bundle files`,
        );
      }
    }
  }

  if (targetMetadata) {
    const { fileEntries } = validateFullMetadataSpec(
      targetMetadata,
      manifestAppType,
      'targetMetadata',
    );
    const targetKeys = Object.keys(fileEntries);
    const totalPartition =
      Object.keys(diffManifest.changedFiles).length +
      Object.keys(diffManifest.reusedFiles).length +
      Object.keys(diffManifest.patchedFiles).length;
    if (totalPartition !== targetKeys.length) {
      throw new Error(
        `Partition count mismatch: changed+reused+patched(${totalPartition}) !== targetMetadata(${targetKeys.length})`,
      );
    }
    for (const [relPath, expectedHash] of Object.entries(fileEntries)) {
      const candidate =
        diffManifest.changedFiles[relPath] ??
        diffManifest.reusedFiles[relPath] ??
        diffManifest.patchedFiles[relPath]?.hash;
      if (
        typeof candidate !== 'string' ||
        candidate.toLowerCase() !== expectedHash.toLowerCase()
      ) {
        throw new Error(
          `Partition mismatch for "${relPath}": diffManifest does not match targetMetadata`,
        );
      }
    }
  }

  return true;
}

function extractFileHashes(metadata, label) {
  assertPlainObject(metadata, label);
  const files = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (!RESERVED_METADATA_KEY_SET.has(key)) {
      assertSafeRelativePath(key, label);
      if (typeof value !== 'string' || value.length === 0) {
        throw new Error(
          `${label} has non-string or empty hash for file key "${key}"`,
        );
      }
      files[key] = value;
    }
  }
  return files;
}

function isRegularNonSymlinkFile(filePath) {
  const st = fs.lstatSync(filePath, { throwIfNoEntry: false });
  return Boolean(st && !st.isSymbolicLink() && st.isFile());
}

function resolveContainedPath(baseDir, relPath) {
  if (typeof relPath !== 'string' || relPath.includes('\0')) {
    throw new Error(
      `Invalid relative path inside ${baseDir}: ${String(relPath)}`,
    );
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relPath);
  if (
    resolvedTarget !== resolvedBase &&
    !resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)
  ) {
    throw new Error(`Path escapes base directory ${resolvedBase}: ${relPath}`);
  }
  if (fs.existsSync(resolvedBase)) {
    const realBase = fs.realpathSync(resolvedBase);
    const relativeToBase = path.relative(resolvedBase, resolvedTarget);
    if (relativeToBase) {
      let cur = resolvedBase;
      let deepestExisting = resolvedBase;
      for (const seg of relativeToBase.split(path.sep)) {
        cur = path.join(cur, seg);
        const st = fs.lstatSync(cur, { throwIfNoEntry: false });
        if (!st) {
          break;
        }
        if (st.isSymbolicLink()) {
          throw new Error(
            `Symlink not allowed inside base directory ${resolvedBase}: ${relPath}`,
          );
        }
        deepestExisting = cur;
      }
      const realExisting = fs.realpathSync(deepestExisting);
      if (
        realExisting !== realBase &&
        !realExisting.startsWith(`${realBase}${path.sep}`)
      ) {
        throw new Error(
          `Resolved path escapes base directory ${resolvedBase}: ${relPath}`,
        );
      }
    }
  }
  return resolvedTarget;
}

function resolveTargetFilePath(targetBundleDir, appType, relPath) {
  const contentRoot =
    appType === 'electron'
      ? path.join(targetBundleDir, 'build')
      : targetBundleDir;
  return resolveContainedPath(contentRoot, relPath);
}

function resolveStagingFilePath(stagingDir, appType, relPath) {
  const contentRoot =
    appType === 'electron' ? path.join(stagingDir, 'build') : stagingDir;
  return resolveContainedPath(contentRoot, relPath);
}

function buildFileInfo({
  fileName,
  buffer,
  appType,
  appVersion,
  buildNumber,
  bundleVersion,
  generatedAt,
}) {
  return {
    fileName,
    sha256: sha256Buffer(buffer),
    size: buffer.length,
    generatedAt: generatedAt || new Date().toISOString(),
    appType,
    appVersion,
    buildNumber,
    bundleVersion,
  };
}

function readJsonMetadata(filePath, label) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`${label} not found: ${filePath}`);
  }
  const rawBuffer = fs.readFileSync(filePath);
  let parsed;
  try {
    parsed = JSON.parse(rawBuffer.toString('utf8'));
  } catch (error) {
    throw new Error(
      `Failed to parse ${label} at ${filePath}: ${error.message}`,
      { cause: error },
    );
  }
  assertPlainObject(parsed, label);
  return { rawBuffer, parsed };
}

function createArtifactReader(appType, archivePath) {
  if (!archivePath) return null;
  if (!fs.existsSync(archivePath) || !fs.statSync(archivePath).isFile()) {
    throw new Error(`Base artifact not found: ${archivePath}`);
  }
  const zip = openZipArchive(archivePath);
  const entries = zip.entryNames;
  const entrySet = new Set(entries);
  const isAab =
    appType === 'android' && entries.some((e) => e.startsWith('base/'));
  const iosPrefix =
    appType === 'ios'
      ? entries
          .map((e) => e.match(/^(Payload\/[^/]+\.app\/)/))
          .find(Boolean)?.[1] || ''
      : '';

  const readArchiveEntry = (entryName) => {
    if (!entrySet.has(entryName)) return null;
    return zip.readEntry(entryName);
  };

  const readByLogicalPath = (relPath) => {
    if (appType === 'ios' && iosPrefix) {
      for (const cand of resolveBuiltinCandidateRelPaths('ios', relPath)) {
        const entry = `${iosPrefix}${cand}`;
        const bytes = readArchiveEntry(entry);
        if (bytes) return { bytes, sourcePath: cand };
      }
    } else if (appType === 'android') {
      const prefix = isAab ? 'base/' : '';
      for (const cand of resolveBuiltinCandidateRelPaths('android', relPath)) {
        const zipEntry = cand.startsWith('res/')
          ? `${prefix}${cand}`
          : `${prefix}assets/${cand.replace(/^assets\//, '')}`;
        const bytes = readArchiveEntry(zipEntry);
        if (bytes) {
          const physical = isAab ? zipEntry.slice('base/'.length) : zipEntry;
          return { bytes, sourcePath: physical };
        }
      }
    }
    return null;
  };

  return {
    isAab,
    entrySet,
    readArchiveEntry,
    readByLogicalPath,
    close: zip.close,
  };
}

function generateOtaDiffBundle(options) {
  if (!options || typeof options !== 'object') {
    throw new Error('generateOtaDiffBundle requires an options object');
  }

  const appType = assertNonEmptyString(options.appType, 'appType');
  if (!SUPPORTED_APP_TYPES.includes(appType)) {
    throw new Error(
      `Unsupported appType "${appType}". Expected one of: ${SUPPORTED_APP_TYPES.join(', ')}`,
    );
  }

  const appVersion = assertVersionValue(options.appVersion, 'appVersion');
  const baseAppVersion = options.baseAppVersion
    ? assertVersionValue(options.baseAppVersion, 'baseAppVersion')
    : appVersion;
  const buildNumber = assertVersionValue(options.buildNumber, 'buildNumber');
  const bundleVersion = assertVersionValue(
    options.bundleVersion,
    'bundleVersion',
  );
  const baseMetadataPath = assertNonEmptyString(
    options.baseMetadataPath,
    'baseMetadataPath',
  );
  const targetBundleDir = assertNonEmptyString(
    options.targetBundleDir,
    'targetBundleDir',
  );
  const outputZipPath = assertNonEmptyString(
    options.outputZipPath,
    'outputZipPath',
  );
  const outputDiffZipInfoPath = assertNonEmptyString(
    options.outputDiffZipInfoPath,
    'outputDiffZipInfoPath',
  );
  const outputDiffManifestInfoPath = assertNonEmptyString(
    options.outputDiffManifestInfoPath,
    'outputDiffManifestInfoPath',
  );
  const outputDiffManifestPath = options.outputDiffManifestPath
    ? assertNonEmptyString(
        options.outputDiffManifestPath,
        'outputDiffManifestPath',
      )
    : undefined;
  const generatedAt = options.generatedAt;
  const execFileSyncImpl = options.execFileSyncImpl || execFileSync;

  if (
    !fs.existsSync(targetBundleDir) ||
    !fs.statSync(targetBundleDir).isDirectory()
  ) {
    throw new Error(`targetBundleDir is not a directory: ${targetBundleDir}`);
  }

  const targetMetadataPath = path.join(targetBundleDir, 'metadata.json');
  const { rawBuffer: baseRawBuffer, parsed: baseMetadata } = readJsonMetadata(
    baseMetadataPath,
    'baseMetadata',
  );
  const { rawBuffer: targetRawBuffer, parsed: targetMetadata } =
    readJsonMetadata(targetMetadataPath, 'targetMetadata');

  const baseMetadataSha256 = sha256Buffer(baseRawBuffer);
  const targetMetadataSha256 = sha256Buffer(targetRawBuffer);
  const hashAlgorithm = HASH_ALGORITHMS[appType];

  const baseFiles = extractFileHashes(baseMetadata, 'baseMetadata');
  const { fileEntries: targetFiles } = validateFullMetadataSpec(
    targetMetadata,
    appType,
    'targetMetadata',
  );

  const baseBundleDir = options.baseBundleDir
    ? path.resolve(options.baseBundleDir)
    : '';
  const artifactReader = options.baseArtifactPath
    ? createArtifactReader(appType, path.resolve(options.baseArtifactPath))
    : null;
  try {
    const aapt2DumpText =
      options.aapt2DumpPath && fs.existsSync(options.aapt2DumpPath)
        ? fs.readFileSync(options.aapt2DumpPath, 'utf8')
        : '';
    let baseAssetIndex = null;
    if (
      options.baseAssetIndexPath &&
      fs.existsSync(options.baseAssetIndexPath)
    ) {
      baseAssetIndex = JSON.parse(
        fs.readFileSync(options.baseAssetIndexPath, 'utf8'),
      );
    } else if (appType === 'android' && options.baseArtifactPath) {
      baseAssetIndex = extractAndroidStaticAssetIndex({
        archivePath: path.resolve(options.baseArtifactPath),
        aapt2DumpText,
      });
    }

    const allowDensitySplitReuse =
      options.allowDensitySplitReuse === true ||
      baseAssetIndex?.archiveType === 'apk';
    const canUseAndroidIndexEntry = (entry) =>
      Boolean(entry && (entry.splitSafe || allowDensitySplitReuse));

    // Build unique normalized-path index for hashed JS/CSS chunks in baseFiles
    const normalizedBaseCandidates = new Map();
    for (const baseRelPath of Object.keys(baseFiles)) {
      if (
        !Object.prototype.hasOwnProperty.call(targetFiles, baseRelPath) &&
        !isBuiltinNonPreservedFile(appType, baseRelPath)
      ) {
        const norm = normalizeHashedBundlePath(baseRelPath);
        if (norm) {
          if (!normalizedBaseCandidates.has(norm)) {
            normalizedBaseCandidates.set(norm, []);
          }
          normalizedBaseCandidates.get(norm).push(baseRelPath);
        }
      }
    }

    const readBaseSourceForPatch = (relPath) => {
      const tryFromDir = (candidateRel) => {
        if (!baseBundleDir) return null;
        const diskCandidates = [
          candidateRel,
          ...resolveBuiltinCandidateRelPaths(appType, candidateRel),
        ];
        if (appType === 'android' && candidateRel === 'main.jsbundle.hbc') {
          diskCandidates.push('assets/index.android.bundle');
        }
        for (const diskRel of new Set(diskCandidates)) {
          const candidatePath = resolveTargetFilePath(
            baseBundleDir,
            appType,
            diskRel,
          );
          if (isRegularNonSymlinkFile(candidatePath)) {
            return {
              basePath: candidateRel,
              bytes: fs.readFileSync(candidatePath),
              baseSourcePaths: [],
            };
          }
        }
        return null;
      };

      const tryFromArtifact = (candidateRel) => {
        if (!artifactReader) return null;
        const found = artifactReader.readByLogicalPath(candidateRel);
        if (!found) return null;
        return {
          basePath: candidateRel,
          bytes: found.bytes,
          baseSourcePaths: found.sourcePath ? [found.sourcePath] : [],
        };
      };

      // 1. Exact path match for normal preserved files
      if (
        Object.prototype.hasOwnProperty.call(baseFiles, relPath) &&
        (options.allowNonPreservedInReuse === true ||
          !isBuiltinNonPreservedFile(appType, relPath))
      ) {
        const exact = tryFromDir(relPath) || tryFromArtifact(relPath);
        if (exact) return exact;
      }

      // 2. Android safely matched changed PNG from baseAssetIndex + (baseBundleDir/.android-res or baseArtifactPath)
      if (
        appType === 'android' &&
        relPath.toLowerCase().endsWith('.png') &&
        baseAssetIndex?.byLogicalPath?.[relPath]
      ) {
        const entry = baseAssetIndex.byLogicalPath[relPath];
        if (canUseAndroidIndexEntry(entry)) {
          let bytes = null;
          if (baseBundleDir && entry.physicalPath) {
            const stagedPng = resolveContainedPath(
              path.join(baseBundleDir, '.android-res'),
              entry.physicalPath,
            );
            if (isRegularNonSymlinkFile(stagedPng)) {
              bytes = fs.readFileSync(stagedPng);
            }
          }
          if (!bytes && artifactReader && entry.archiveEntry) {
            bytes = artifactReader.readArchiveEntry(entry.archiveEntry);
          }
          if (bytes && sha256Buffer(bytes) === entry.sha256) {
            return {
              basePath: relPath,
              bytes,
              baseSourcePaths: [entry.physicalPath],
            };
          }
        }
      }

      // 3. Unique normalized hashed-chunk match (e.g. chunk.oldhash.js -> chunk.newhash.js)
      const norm = normalizeHashedBundlePath(relPath);
      if (norm) {
        const matches = normalizedBaseCandidates.get(norm);
        if (matches && matches.length === 1) {
          const baseRel = matches[0];
          const matched = tryFromDir(baseRel) || tryFromArtifact(baseRel);
          if (matched) return matched;
        }
      }

      return null;
    };

    const changedFiles = {};
    const reusedFiles = {};
    const reuseSources = {};
    const patchedFiles = {};
    const patchPayloads = new Map();
    const deletedFiles = [];

    let patchCounter = 0;
    for (const relPath of Object.keys(targetFiles).toSorted()) {
      const targetHash = targetFiles[relPath];
      const canReuseFromBuiltin =
        options.allowNonPreservedInReuse === true ||
        !isBuiltinNonPreservedFile(appType, relPath);
      const normalizedBaseHash = Object.prototype.hasOwnProperty.call(
        baseFiles,
        relPath,
      )
        ? String(baseFiles[relPath]).toLowerCase()
        : undefined;

      if (canReuseFromBuiltin && normalizedBaseHash === targetHash) {
        reusedFiles[relPath] = targetHash;
      } else {
        // Android static-asset content-hash reuse (recovers AAPT2-renamed raw/drawable assets)
        const validAndroidReuse =
          appType === 'android' &&
          isBuiltinNonPreservedFile('android', relPath) &&
          baseAssetIndex?.bySha256?.[targetHash]
            ? baseAssetIndex.bySha256[targetHash].filter(
                canUseAndroidIndexEntry,
              )
            : [];
        if (validAndroidReuse.length > 0) {
          reusedFiles[relPath] = targetHash;
          reuseSources[relPath] = [
            ...new Set(validAndroidReuse.map((m) => m.physicalPath)),
          ].slice(0, MAX_SOURCE_PATH_HINTS);
        } else {
          const srcPath = resolveTargetFilePath(
            targetBundleDir,
            appType,
            relPath,
          );
          if (!isRegularNonSymlinkFile(srcPath)) {
            throw new Error(
              `Missing changed file for ${appType} diff bundle: ${srcPath}`,
            );
          }
          const targetBytes = fs.readFileSync(srcPath);
          const actualHash = hashBufferWithAlgorithm(
            targetBytes,
            hashAlgorithm,
          ).toLowerCase();
          if (actualHash !== targetHash) {
            throw new Error(
              `Hash mismatch for changed file "${relPath}" in ${appType} diff bundle: expected ${targetHash}, got ${actualHash}`,
            );
          }

          let patched = false;
          if (
            options.disableBsdiff !== true &&
            targetBytes.length <= MAX_PATCH_OUTPUT_BYTES
          ) {
            const baseSource = readBaseSourceForPatch(relPath);
            if (
              baseSource &&
              baseSource.bytes.length <= MAX_PATCH_INPUT_BYTES &&
              !baseSource.bytes.equals(targetBytes)
            ) {
              const patchBytes = createBsdiffZ1Patch(
                baseSource.bytes,
                targetBytes,
              );
              const compressedFullLen = zlib.deflateRawSync(targetBytes, {
                level: 6,
              }).length;
              if (
                patchBytes.length <= MAX_PATCH_FILE_BYTES &&
                patchBytes.length + MIN_PATCH_SAVINGS_BYTES < compressedFullLen
              ) {
                const roundtrip = applyBsdiffZ1Patch(
                  baseSource.bytes,
                  patchBytes,
                  {
                    expectedNewSize: targetBytes.length,
                  },
                );
                if (!roundtrip.equals(targetBytes)) {
                  throw new Error(
                    `BSDIFFZ1 roundtrip verification failed for "${relPath}"`,
                  );
                }
                const patchPath = `${PATCHES_DIR_NAME}/p${String(patchCounter).padStart(4, '0')}.bsdiff`;
                patchCounter += 1;
                patchedFiles[relPath] = {
                  hash: targetHash,
                  basePath: baseSource.basePath,
                  baseSha256: sha256Buffer(baseSource.bytes),
                  baseSize: baseSource.bytes.length,
                  ...(baseSource.baseSourcePaths.length > 0
                    ? {
                        baseSourcePaths: baseSource.baseSourcePaths.slice(
                          0,
                          MAX_SOURCE_PATH_HINTS,
                        ),
                      }
                    : {}),
                  patchPath,
                  patchSha256: sha256Buffer(patchBytes),
                  patchSize: patchBytes.length,
                  targetSize: targetBytes.length,
                };
                patchPayloads.set(patchPath, patchBytes);
                patched = true;
              }
            }
          }

          if (!patched) {
            changedFiles[relPath] = targetHash;
          }
        }
      }
    }

    for (const relPath of Object.keys(baseFiles)) {
      if (!Object.prototype.hasOwnProperty.call(targetFiles, relPath)) {
        deletedFiles.push(relPath);
      }
    }

    const sortedChangedFiles = sortObjectKeys(changedFiles);
    const sortedReusedFiles = sortObjectKeys(reusedFiles);
    const sortedReuseSources = sortObjectKeys(reuseSources);
    const sortedPatchedFiles = sortObjectKeys(patchedFiles);
    const sortedDeletedFiles = deletedFiles.toSorted();

    const diffManifest = {
      schemaVersion: 1,
      patchAlgorithm: PATCH_ALGORITHM_BSDIFF_ZLIB_1,
      appType,
      appVersion,
      baseAppVersion,
      baseMetadataSha256,
      targetBundleVersion: bundleVersion,
      targetMetadataSha256,
      hashAlgorithm,
      changedFiles: sortedChangedFiles,
      reusedFiles: sortedReusedFiles,
      ...(Object.keys(sortedReuseSources).length > 0
        ? { reuseSources: sortedReuseSources }
        : {}),
      patchedFiles: sortedPatchedFiles,
      deletedFiles: sortedDeletedFiles,
    };

    validateDiffManifestSpec(diffManifest, {
      appType,
      appVersion,
      bundleVersion,
      targetMetadata,
      targetMetadataSha256,
    });

    const diffManifestBuffer = Buffer.from(
      deterministicStringify(diffManifest, 2),
      'utf8',
    );

    const resolvedOutputZipPath = path.resolve(outputZipPath);
    const stagingDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'ota-diff-bundle-'),
    );
    const deterministicDate = new Date('2020-01-01T00:00:00.000Z');

    try {
      fs.writeFileSync(
        path.join(stagingDir, 'diff-manifest.json'),
        diffManifestBuffer,
      );
      fs.writeFileSync(path.join(stagingDir, 'metadata.json'), targetRawBuffer);

      for (const relPath of Object.keys(sortedChangedFiles)) {
        const srcPath = resolveTargetFilePath(
          targetBundleDir,
          appType,
          relPath,
        );
        const destPath = resolveStagingFilePath(stagingDir, appType, relPath);
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.copyFileSync(srcPath, destPath);
      }

      for (const [patchPath, patchBytes] of patchPayloads.entries()) {
        const destPatchPath = resolveContainedPath(stagingDir, patchPath);
        fs.mkdirSync(path.dirname(destPatchPath), { recursive: true });
        fs.writeFileSync(destPatchPath, patchBytes);
      }

      const stagedEntries = [];
      const stagedDirs = [];
      const collectEntries = (dirRelPath) => {
        const absDir = dirRelPath
          ? path.join(stagingDir, dirRelPath)
          : stagingDir;
        const children = fs.readdirSync(absDir, { withFileTypes: true });
        for (const child of children) {
          const relEntry = dirRelPath
            ? `${dirRelPath}/${child.name}`
            : child.name;
          if (child.isSymbolicLink()) {
            throw new Error(
              `Refusing symlink in diff bundle staging: ${relEntry}`,
            );
          }
          const absEntry = path.join(stagingDir, relEntry);
          if (child.isDirectory()) {
            stagedEntries.push(`${relEntry}/`);
            stagedDirs.push(absEntry);
            collectEntries(relEntry);
          } else if (child.isFile()) {
            fs.chmodSync(absEntry, 0o644);
            fs.utimesSync(absEntry, deterministicDate, deterministicDate);
            stagedEntries.push(relEntry);
          }
        }
      };
      collectEntries('');
      for (let i = stagedDirs.length - 1; i >= 0; i -= 1) {
        fs.chmodSync(stagedDirs[i], 0o755);
        fs.utimesSync(stagedDirs[i], deterministicDate, deterministicDate);
      }
      const canonicalEntries = stagedEntries.toSorted();
      for (const entry of canonicalEntries) {
        if (
          entry.includes('\n') ||
          entry.includes('\r') ||
          entry.includes('\0')
        ) {
          throw new Error(
            `Refusing unsafe zip entry path with control character: ${JSON.stringify(entry)}`,
          );
        }
      }

      fs.mkdirSync(path.dirname(resolvedOutputZipPath), { recursive: true });
      fs.rmSync(resolvedOutputZipPath, { force: true });

      // Pass entry paths via stdin (-@) so filenames starting with '-' cannot be parsed as zip flags
      // and large bundles never hit OS ARG_MAX / E2BIG limits.
      // Store .bsdiff patches uncompressed (-n .bsdiff) since BSDIFFZ1 streams are already zlib-9 compressed.
      const zipArgs =
        patchPayloads.size > 0
          ? ['-X', '-q', '-n', '.bsdiff', resolvedOutputZipPath, '-@']
          : ['-X', '-q', resolvedOutputZipPath, '-@'];
      execFileSyncImpl('zip', zipArgs, {
        cwd: stagingDir,
        input: `${canonicalEntries.join('\n')}\n`,
        stdio: ['pipe', 'inherit', 'inherit'],
        env: { ...process.env, TZ: 'UTC' },
      });
    } finally {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    }

    const zipBuffer = fs.readFileSync(resolvedOutputZipPath);
    const diffZipInfo = buildFileInfo({
      fileName: path.basename(resolvedOutputZipPath),
      buffer: zipBuffer,
      appType,
      appVersion,
      buildNumber,
      bundleVersion,
      generatedAt,
    });

    const diffManifestInfo = buildFileInfo({
      fileName: 'diff-manifest.json',
      buffer: diffManifestBuffer,
      appType,
      appVersion,
      buildNumber,
      bundleVersion,
      generatedAt,
    });

    fs.mkdirSync(path.dirname(outputDiffZipInfoPath), { recursive: true });
    fs.writeFileSync(
      outputDiffZipInfoPath,
      deterministicStringify(diffZipInfo, 2),
    );

    fs.mkdirSync(path.dirname(outputDiffManifestInfoPath), { recursive: true });
    fs.writeFileSync(
      outputDiffManifestInfoPath,
      deterministicStringify(diffManifestInfo, 2),
    );

    if (outputDiffManifestPath) {
      fs.mkdirSync(path.dirname(outputDiffManifestPath), { recursive: true });
      fs.writeFileSync(outputDiffManifestPath, diffManifestBuffer);
    }

    return {
      diffManifest,
      diffZipInfo,
      diffManifestInfo,
      outputZipPath: resolvedOutputZipPath,
      outputDiffZipInfoPath,
      outputDiffManifestInfoPath,
      outputDiffManifestPath,
    };
  } finally {
    artifactReader?.close();
  }
}

function parseCliArgs(argv) {
  const flagMap = {
    '--app-type': 'appType',
    '--app-version': 'appVersion',
    '--base-app-version': 'baseAppVersion',
    '--build-number': 'buildNumber',
    '--bundle-version': 'bundleVersion',
    '--base-metadata-path': 'baseMetadataPath',
    '--base-bundle-dir': 'baseBundleDir',
    '--base-artifact-path': 'baseArtifactPath',
    '--base-asset-index-path': 'baseAssetIndexPath',
    '--aapt2-dump-path': 'aapt2DumpPath',
    '--target-bundle-dir': 'targetBundleDir',
    '--output-zip-path': 'outputZipPath',
    '--output-diff-zip-info-path': 'outputDiffZipInfoPath',
    '--output-diff-manifest-info-path': 'outputDiffManifestInfoPath',
    '--output-diff-manifest-path': 'outputDiffManifestPath',
  };

  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--allow-density-split-reuse') {
      options.allowDensitySplitReuse = true;
    } else {
      const eqIndex = arg.indexOf('=');
      let flag = arg;
      let value;
      if (eqIndex !== -1) {
        flag = arg.slice(0, eqIndex);
        value = arg.slice(eqIndex + 1);
      } else {
        if (i + 1 >= argv.length) {
          throw new Error(`Missing value for argument: ${flag}`);
        }
        i += 1;
        value = argv[i];
      }
      const optionKey = flagMap[flag];
      if (!optionKey) {
        throw new Error(`Unknown argument: ${flag}`);
      }
      options[optionKey] = value;
    }
  }
  return options;
}

function printUsage() {
  console.log(
    [
      'Usage: node development/scripts/generate-ota-diff-bundle.js [options]',
      '',
      'Required options:',
      '  --app-type <ios|android|electron>',
      '  --app-version <version>',
      '  --build-number <buildNumber>',
      '  --bundle-version <bundleVersion>',
      '  --base-metadata-path <path>',
      '  --target-bundle-dir <path>',
      '  --output-zip-path <path>',
      '  --output-diff-zip-info-path <path>',
      '  --output-diff-manifest-info-path <path>',
      '',
      'Optional:',
      '  --base-app-version <version> (defaults to --app-version)',
      '  --base-bundle-dir <dir> (enables BSDIFFZ1 patching against unpacked base bundle)',
      '  --base-artifact-path <path> (APK/AAB/IPA base shell for patching & Android asset indexing)',
      '  --base-asset-index-path <path> (precomputed Android base-asset-index.json)',
      '  --aapt2-dump-path <path> (optional aapt2 dump resources output for PNG mapping)',
      '  --allow-density-split-reuse',
      '  --output-diff-manifest-path <path>',
    ].join('\n'),
  );
}

if (require.main === module) {
  try {
    const options = parseCliArgs(process.argv.slice(2));
    if (options.help) {
      printUsage();
      process.exit(0);
    }
    const result = generateOtaDiffBundle(options);
    console.log(
      `Generated OTA diff bundle (${result.diffManifest.appType}): ` +
        `changed=${Object.keys(result.diffManifest.changedFiles).length}, ` +
        `reused=${Object.keys(result.diffManifest.reusedFiles).length}, ` +
        `patched=${Object.keys(result.diffManifest.patchedFiles).length}, ` +
        `deleted=${result.diffManifest.deletedFiles.length}, ` +
        `zipSize=${result.diffZipInfo.size}`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

function resolveBuiltinCandidateRelPaths(appType, relPath) {
  assertSafeRelativePath(relPath, 'reusedFiles');
  if (appType === 'ios') {
    if (relPath === 'main.jsbundle.hbc') {
      return ['main.jsbundle.hbc', 'main.jsbundle'];
    }
    if (relPath.startsWith('assets/assets/')) {
      const strippedOne = relPath.slice('assets/'.length);
      const strippedTwo = relPath.slice('assets/assets/'.length);
      return [relPath, strippedOne, strippedTwo];
    }
    if (relPath.startsWith('assets/')) {
      const stripped = relPath.slice('assets/'.length);
      return [relPath, `assets/${relPath}`, stripped];
    }
    return [relPath];
  }
  if (appType === 'android') {
    if (relPath === 'main.jsbundle.hbc') {
      return ['main.jsbundle.hbc', 'index.android.bundle'];
    }
    if (relPath.startsWith('assets/')) {
      const stripped = relPath.slice('assets/'.length);
      const candidates = [relPath, stripped, `assets/${relPath}`];
      const parts = stripped.split('/');
      if (
        parts.length === 2 &&
        (parts[0].startsWith('drawable') || parts[0] === 'raw')
      ) {
        candidates.push(
          `res/${parts[0]}/${parts[1]}`,
          `res/${parts[0]}-v4/${parts[1]}`,
        );
      }
      return [...new Set(candidates)];
    }
    return [relPath];
  }
  if (appType === 'electron') {
    const bridgeMatch = relPath.match(/^static\/bin\/bridge\/[^/]+\/([^/]+)$/);
    if (bridgeMatch && bridgeMatch[1]) {
      return [relPath, `bin/bridge/${bridgeMatch[1]}`];
    }
  }
  return [relPath];
}

function reconstructFromDiffBundle({
  appType,
  appVersion,
  bundleVersion,
  diffExtractedDir,
  outputDir,
  candidateOtaDirs = [],
  builtinDir,
  extraBuiltinDirs = [],
}) {
  if (!SUPPORTED_APP_TYPES.includes(appType)) {
    throw new Error(`Unsupported appType "${appType}"`);
  }
  const diffManifestPath = path.join(diffExtractedDir, 'diff-manifest.json');
  const metadataPath = path.join(diffExtractedDir, 'metadata.json');
  const { parsed: diffManifest } = readJsonMetadata(
    diffManifestPath,
    'diff-manifest.json',
  );
  const { rawBuffer: metadataBuffer, parsed: targetMetadata } =
    readJsonMetadata(metadataPath, 'metadata.json');
  const actualMetadataSha256 = sha256Buffer(metadataBuffer);

  validateDiffManifestSpec(diffManifest, {
    appType,
    appVersion,
    bundleVersion,
    targetMetadata,
    targetMetadataSha256: actualMetadataSha256,
  });

  const { hashAlgorithm, fileEntries } = validateFullMetadataSpec(
    targetMetadata,
    appType,
    'metadata.json',
  );

  const builtinRoots = [];
  if (builtinDir) {
    builtinRoots.push(
      appType === 'electron' ? path.join(builtinDir, 'build') : builtinDir,
    );
  }
  for (const extraDir of extraBuiltinDirs) {
    if (extraDir) builtinRoots.push(extraDir);
  }

  // 1. Verify every changedFile exists in diffExtractedDir and matches hash
  for (const [relPath, expectedHash] of Object.entries(
    diffManifest.changedFiles,
  )) {
    const stagedFilePath = resolveStagingFilePath(
      diffExtractedDir,
      appType,
      relPath,
    );
    if (!isRegularNonSymlinkFile(stagedFilePath)) {
      throw new Error(`Missing changed file in diff archive: ${relPath}`);
    }
    const actualHash = hashFileWithAlgorithm(stagedFilePath, hashAlgorithm);
    if (actualHash.toLowerCase() !== expectedHash.toLowerCase()) {
      throw new Error(`Hash mismatch for changed file: ${relPath}`);
    }
  }

  // 2. Reconstruct every reusedFile from candidateOtaDirs -> builtinDir
  for (const [relPath, expectedHash] of Object.entries(
    diffManifest.reusedFiles,
  )) {
    const destPath = resolveStagingFilePath(diffExtractedDir, appType, relPath);
    let matchedSourcePath = null;

    for (const otaDir of candidateOtaDirs) {
      const candidatePath = resolveTargetFilePath(otaDir, appType, relPath);
      if (isRegularNonSymlinkFile(candidatePath)) {
        const candidateHash = hashFileWithAlgorithm(
          candidatePath,
          hashAlgorithm,
        );
        if (candidateHash.toLowerCase() === expectedHash.toLowerCase()) {
          matchedSourcePath = candidatePath;
          break;
        }
      }
    }

    if (!matchedSourcePath) {
      const sourceHints = diffManifest.reuseSources?.[relPath] || [];
      const candidateRelPaths = [
        ...sourceHints,
        ...resolveBuiltinCandidateRelPaths(appType, relPath),
      ];
      for (const rootDir of builtinRoots) {
        for (const candidateRel of candidateRelPaths) {
          const candidatePath = resolveContainedPath(rootDir, candidateRel);
          if (isRegularNonSymlinkFile(candidatePath)) {
            const candidateHash = hashFileWithAlgorithm(
              candidatePath,
              hashAlgorithm,
            );
            if (candidateHash.toLowerCase() === expectedHash.toLowerCase()) {
              matchedSourcePath = candidatePath;
              break;
            }
          }
        }
        if (matchedSourcePath) break;
      }
    }

    if (!matchedSourcePath) {
      throw new Error(
        `Unable to reconstruct reused file from local sources: ${relPath}`,
      );
    }

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(matchedSourcePath, destPath);
    const copiedHash = hashFileWithAlgorithm(destPath, hashAlgorithm);
    if (copiedHash.toLowerCase() !== expectedHash.toLowerCase()) {
      throw new Error(
        `Copied reused file failed hash verification: ${relPath}`,
      );
    }
  }

  // 3. Reconstruct every patchedFile via BSDIFFZ1
  for (const [relPath, entry] of Object.entries(diffManifest.patchedFiles)) {
    const destPath = resolveStagingFilePath(diffExtractedDir, appType, relPath);
    const stagedPatchPath = resolveContainedPath(
      diffExtractedDir,
      entry.patchPath,
    );
    if (!isRegularNonSymlinkFile(stagedPatchPath)) {
      throw new Error(`Missing patch file in diff archive: ${entry.patchPath}`);
    }
    const patchBytes = fs.readFileSync(stagedPatchPath);
    if (
      patchBytes.length !== entry.patchSize ||
      sha256Buffer(patchBytes) !== entry.patchSha256.toLowerCase()
    ) {
      throw new Error(`Patch file hash/size mismatch: ${entry.patchPath}`);
    }

    let baseBytes = null;
    const baseRelCandidates =
      entry.basePath === relPath ? [entry.basePath] : [entry.basePath, relPath];
    for (const otaDir of candidateOtaDirs) {
      for (const cand of baseRelCandidates) {
        const candidatePath = resolveTargetFilePath(otaDir, appType, cand);
        if (isRegularNonSymlinkFile(candidatePath)) {
          const buf = fs.readFileSync(candidatePath);
          if (
            buf.length === entry.baseSize &&
            sha256Buffer(buf) === entry.baseSha256.toLowerCase()
          ) {
            baseBytes = buf;
            break;
          }
        }
      }
      if (baseBytes) break;
    }

    if (!baseBytes) {
      const candidateRelPaths = [
        ...(entry.baseSourcePaths || []),
        ...resolveBuiltinCandidateRelPaths(appType, entry.basePath),
      ];
      for (const rootDir of builtinRoots) {
        for (const candidateRel of candidateRelPaths) {
          const candidatePath = resolveContainedPath(rootDir, candidateRel);
          if (isRegularNonSymlinkFile(candidatePath)) {
            const buf = fs.readFileSync(candidatePath);
            if (
              buf.length === entry.baseSize &&
              sha256Buffer(buf) === entry.baseSha256.toLowerCase()
            ) {
              baseBytes = buf;
              break;
            }
          }
        }
        if (baseBytes) break;
      }
    }

    if (!baseBytes) {
      throw new Error(
        `Unable to locate verified base file for patch: ${entry.basePath}`,
      );
    }

    const reconstructed = applyBsdiffZ1Patch(baseBytes, patchBytes, {
      expectedNewSize: entry.targetSize,
    });
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, reconstructed);
    const actualHash = hashBufferWithAlgorithm(reconstructed, hashAlgorithm);
    if (actualHash.toLowerCase() !== entry.hash.toLowerCase()) {
      throw new Error(`Patched file hash mismatch: ${relPath}`);
    }
  }

  // 4. Remove diff-manifest.json and .patches/ then verify 1-to-1 against metadata.json
  fs.rmSync(diffManifestPath, { force: true });
  fs.rmSync(path.join(diffExtractedDir, PATCHES_DIR_NAME), {
    recursive: true,
    force: true,
  });

  const contentRoot =
    appType === 'electron'
      ? path.join(diffExtractedDir, 'build')
      : diffExtractedDir;
  const discoveredRelPaths = new Set();

  const walkContent = (currentDir) => {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error(
          `Symlink detected in reconstructed bundle: ${fullPath}`,
        );
      }
      if (entry.isDirectory()) {
        walkContent(fullPath);
      } else if (
        !(
          appType !== 'electron' &&
          currentDir === diffExtractedDir &&
          entry.name === 'metadata.json'
        ) &&
        entry.name !== '.DS_Store'
      ) {
        const relPath = path
          .relative(contentRoot, fullPath)
          .split(path.sep)
          .join('/');
        if (!Object.prototype.hasOwnProperty.call(fileEntries, relPath)) {
          throw new Error(
            `Unexpected file on disk not in metadata.json: ${relPath}`,
          );
        }
        const actualHash = hashFileWithAlgorithm(fullPath, hashAlgorithm);
        if (actualHash.toLowerCase() !== fileEntries[relPath].toLowerCase()) {
          throw new Error(`Final file hash mismatch for ${relPath}`);
        }
        discoveredRelPaths.add(relPath);
      }
    }
  };

  walkContent(contentRoot);
  for (const relPath of Object.keys(fileEntries)) {
    if (!discoveredRelPaths.has(relPath)) {
      throw new Error(
        `File listed in metadata.json missing after reconstruction: ${relPath}`,
      );
    }
  }

  if (outputDir && path.resolve(outputDir) !== path.resolve(diffExtractedDir)) {
    fs.rmSync(outputDir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(outputDir), { recursive: true });
    fs.renameSync(diffExtractedDir, outputDir);
  }

  return {
    reconstructedFilesCount: discoveredRelPaths.size,
    metadataSha256: actualMetadataSha256,
  };
}

module.exports = {
  ELECTRON_ASAR_EXCLUDED_ICON_PATHS,
  FORBIDDEN_BUNDLE_FILE_NAMES,
  HASH_ALGORITHMS,
  HASH_HEX_LENGTHS,
  PATCHES_DIR_NAME,
  PATCH_ALGORITHM_BSDIFF_ZLIB_1,
  RESERVED_METADATA_KEYS,
  SUPPORTED_APP_TYPES,
  assertSafeArchiveSubpath,
  assertSafeRelativePath,
  buildFileInfo,
  createArtifactReader,
  deterministicStringify,
  extractAndroidStaticAssetIndex,
  extractFileHashes,
  generateOtaDiffBundle,
  isBuiltinNonPreservedFile,
  normalizeHashedBundlePath,
  openZipArchive,
  parseAapt2ResourcesDump,
  parseCliArgs,
  reconstructFromDiffBundle,
  resolveBuiltinCandidateRelPaths,
  resolveContainedPath,
  sha256Buffer,
  validateDiffManifestSpec,
  validateFullMetadataSpec,
  withZipArchive,
};
