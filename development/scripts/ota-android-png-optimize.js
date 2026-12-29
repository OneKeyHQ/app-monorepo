/* eslint-disable onekey/no-raw-error */
/* cspell:ignore aapt pngs IEND IHDR */

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xed_b8_83_20 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xff_ff_ff_ff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xff_ff_ff_ff) >>> 0;
}

function compareBuildToolsVersionsDesc(a, b) {
  const parse = (v) => {
    const parts = String(v).split(/[.-]/);
    return [
      Number.parseInt(parts[0], 10) || 0,
      Number.parseInt(parts[1], 10) || 0,
      Number.parseInt(parts[2], 10) || 0,
    ];
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pb[i] - pa[i];
  }
  return String(b).localeCompare(String(a));
}

function isExecutableFile(filePath) {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function findAapt2Binary(env = process.env) {
  const explicit = String(env.ONEKEY_AAPT2_PATH || '').trim();
  if (explicit) {
    return isExecutableFile(explicit) ? explicit : null;
  }

  const exeName = process.platform === 'win32' ? 'aapt2.exe' : 'aapt2';
  const sdkRoots = [
    env.ANDROID_HOME,
    env.ANDROID_SDK_ROOT,
    path.join(os.homedir(), 'Library/Android/sdk'),
    '/usr/local/lib/android/sdk',
    path.join(os.homedir(), 'Android/Sdk'),
  ].filter((p) => typeof p === 'string' && p.trim().length > 0);

  const candidates = [];
  for (const sdkRoot of new Set(sdkRoots)) {
    const btDir = path.join(sdkRoot, 'build-tools');
    if (fs.existsSync(btDir)) {
      let versions;
      try {
        versions = fs.readdirSync(btDir);
      } catch {
        versions = [];
      }
      for (const ver of versions) {
        const bin = path.join(btDir, ver, exeName);
        if (isExecutableFile(bin)) {
          candidates.push({ ver, bin });
        }
      }
    }
  }
  if (candidates.length > 0) {
    candidates.sort((a, b) => compareBuildToolsVersionsDesc(a.ver, b.ver));
    // Prefer 36.x / 35.x which match AGP 8.x / compileSdk 36 release crunching;
    // otherwise take the highest installed build-tools version.
    const preferred = candidates.find(
      (c) => c.ver.startsWith('36.') || c.ver.startsWith('35.'),
    );
    return (preferred || candidates[0]).bin;
  }

  const pathEntries = String(env.PATH || '').split(path.delimiter);
  for (const dir of pathEntries) {
    if (dir) {
      const bin = path.join(dir, exeName);
      if (isExecutableFile(bin)) return bin;
    }
  }
  return null;
}

/**
 * Extract and strictly validate a PNG stream embedded in an AAPT2 `.flat`
 * compiled resource container by walking every PNG chunk and verifying CRC-32.
 */
function extractValidatedPngFromAapt2Flat(flatBuffer) {
  if (
    !Buffer.isBuffer(flatBuffer) ||
    flatBuffer.length < PNG_SIGNATURE.length + 12
  ) {
    return null;
  }
  let searchFrom = 0;
  while (searchFrom < flatBuffer.length) {
    const sigIdx = flatBuffer.indexOf(PNG_SIGNATURE, searchFrom);
    if (sigIdx < 0) return null;
    let offset = sigIdx + PNG_SIGNATURE.length;
    let sawIhdr = false;
    let valid = true;
    while (offset + 12 <= flatBuffer.length) {
      const chunkLen = flatBuffer.readUInt32BE(offset);
      const chunkEnd = offset + 12 + chunkLen;
      if (chunkEnd > flatBuffer.length) {
        valid = false;
        break;
      }
      const chunkType = flatBuffer.toString('ascii', offset + 4, offset + 8);
      if (!/^[A-Za-z]{4}$/.test(chunkType)) {
        valid = false;
        break;
      }
      const expectedCrc = flatBuffer.readUInt32BE(offset + 8 + chunkLen);
      const actualCrc = crc32(
        flatBuffer.subarray(offset + 4, offset + 8 + chunkLen),
      );
      if (actualCrc !== expectedCrc) {
        valid = false;
        break;
      }
      if (!sawIhdr) {
        if (chunkType !== 'IHDR' || chunkLen !== 13) {
          valid = false;
          break;
        }
        sawIhdr = true;
      }
      offset = chunkEnd;
      if (chunkType === 'IEND') {
        if (chunkLen !== 0) {
          valid = false;
          break;
        }
        return Buffer.from(flatBuffer.subarray(sigIdx, offset));
      }
    }
    searchFrom = sigIdx + 1;
    if (!valid) {
      // Try next signature match if any
    }
  }
  return null;
}

function optimizeAndroidDrawablePngs({
  assetsDir,
  env = process.env,
  execFileSyncImpl = execFileSync,
  writeFileSyncImpl = fs.writeFileSync,
  renameSyncImpl = fs.renameSync,
  warn = (msg) => console.warn(msg),
  log = (msg) => console.log(msg),
} = {}) {
  const toggle = String(
    env.ONEKEY_OTA_ANDROID_PNG_OPTIMIZE ?? 'true',
  ).toLowerCase();
  if (toggle === 'false' || toggle === '0') {
    return {
      enabled: false,
      reason: 'disabled_by_env',
      totalPngs: 0,
      optimizedCount: 0,
      savedBytes: 0,
    };
  }

  if (
    !assetsDir ||
    !fs.existsSync(assetsDir) ||
    !fs.statSync(assetsDir).isDirectory()
  ) {
    return {
      enabled: false,
      reason: 'missing_assets_dir',
      totalPngs: 0,
      optimizedCount: 0,
      savedBytes: 0,
    };
  }

  const aapt2Path = findAapt2Binary(env);
  if (!aapt2Path) {
    warn(
      '[ota-android-png] aapt2 binary not found; skipping Android PNG crunch alignment and keeping raw Metro PNGs.',
    );
    return {
      enabled: false,
      reason: 'aapt2_not_found',
      totalPngs: 0,
      optimizedCount: 0,
      savedBytes: 0,
    };
  }

  const drawableDirs = fs
    .readdirSync(assetsDir, { withFileTypes: true })
    .filter(
      (entry) =>
        !entry.isSymbolicLink() &&
        entry.isDirectory() &&
        (entry.name === 'drawable' || entry.name.startsWith('drawable-')),
    )
    .map((entry) => entry.name)
    .toSorted();

  const targets = [];
  for (const dirName of drawableDirs) {
    const dirPath = path.join(assetsDir, dirName);
    const files = fs
      .readdirSync(dirPath, { withFileTypes: true })
      .filter(
        (entry) =>
          !entry.isSymbolicLink() &&
          entry.isFile() &&
          /^[a-z0-9_]+\.png$/.test(entry.name) &&
          !entry.name.endsWith('.9.png'),
      )
      .map((entry) => entry.name)
      .toSorted();
    for (const fileName of files) {
      targets.push({
        dirName,
        fileName,
        fullPath: path.join(dirPath, fileName),
      });
    }
  }

  if (targets.length === 0) {
    return {
      enabled: true,
      aapt2Path,
      totalPngs: 0,
      optimizedCount: 0,
      savedBytes: 0,
    };
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-android-png-'));
  try {
    const tmpResDir = path.join(tmpRoot, 'res');
    const tmpOutDir = path.join(tmpRoot, 'out');
    fs.mkdirSync(tmpResDir, { recursive: true });
    fs.mkdirSync(tmpOutDir, { recursive: true });

    for (const t of targets) {
      const destDir = path.join(tmpResDir, t.dirName);
      fs.mkdirSync(destDir, { recursive: true });
      fs.copyFileSync(t.fullPath, path.join(destDir, t.fileName));
    }

    execFileSyncImpl(
      aapt2Path,
      ['compile', '--dir', tmpResDir, '-o', tmpOutDir],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 64 * 1024 * 1024,
      },
    );

    let optimizedCount = 0;
    let unchangedCount = 0;
    let skippedCount = 0;
    let savedBytes = 0;

    for (let idx = 0; idx < targets.length; idx += 1) {
      const t = targets[idx];
      const flatPath = path.join(tmpOutDir, `${t.dirName}_${t.fileName}.flat`);
      if (!fs.existsSync(flatPath)) {
        skippedCount += 1;
      } else {
        const flatBuf = fs.readFileSync(flatPath);
        const extracted = extractValidatedPngFromAapt2Flat(flatBuf);
        if (!extracted) {
          warn(
            `[ota-android-png] Failed to extract validated PNG from ${path.basename(flatPath)}; keeping raw PNG.`,
          );
          skippedCount += 1;
        } else {
          const original = fs.readFileSync(t.fullPath);
          if (extracted.equals(original)) {
            unchangedCount += 1;
          } else {
            const atomicTmpPath = path.join(
              path.dirname(t.fullPath),
              `.${t.fileName}.ota-png-${process.pid}-${idx}.tmp`,
            );
            try {
              writeFileSyncImpl(atomicTmpPath, extracted);
              renameSyncImpl(atomicTmpPath, t.fullPath);
            } finally {
              fs.rmSync(atomicTmpPath, { force: true });
            }
            optimizedCount += 1;
            savedBytes += original.length - extracted.length;
          }
        }
      }
    }

    log(
      `[ota-android-png] Aligned ${targets.length} Android drawable PNG(s) via ${aapt2Path}: ${optimizedCount} crunched, ${unchangedCount} unchanged, ${skippedCount} skipped (delta=${savedBytes} bytes)`,
    );
    return {
      enabled: true,
      aapt2Path,
      totalPngs: targets.length,
      optimizedCount,
      unchangedCount,
      skippedCount,
      savedBytes,
    };
  } catch (error) {
    warn(
      `[ota-android-png] WARNING: aapt2 PNG alignment failed (${error instanceof Error ? error.message : String(error)}); keeping raw Metro PNGs.`,
    );
    return {
      enabled: false,
      aapt2Path,
      reason: 'aapt2_failed',
      totalPngs: targets.length,
      optimizedCount: 0,
      savedBytes: 0,
    };
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

module.exports = {
  PNG_SIGNATURE,
  extractValidatedPngFromAapt2Flat,
  findAapt2Binary,
  optimizeAndroidDrawablePngs,
};
