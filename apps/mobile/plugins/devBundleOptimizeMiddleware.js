/* eslint-disable onekey/no-raw-error */
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

// Hermes bytecode header magic (little-endian 0x1f1903c103bc1fc6).
const HERMES_BYTECODE_MAGIC = Buffer.from([
  0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f,
]);

const MAX_MEMORY_CACHE_ENTRIES = 6;
const MAX_DISK_CACHE_FILES = 12;

function isHermesBytecode(buffer) {
  return (
    buffer.length >= HERMES_BYTECODE_MAGIC.length &&
    buffer
      .subarray(0, HERMES_BYTECODE_MAGIC.length)
      .equals(HERMES_BYTECODE_MAGIC)
  );
}

function getHermescPlatformBinaryDir() {
  if (process.platform === 'darwin') return 'osx-bin';
  if (process.platform === 'linux') return 'linux64-bin';
  if (process.platform === 'win32') return 'win64-bin';
  return null;
}

function resolveHermescBinaryPath(projectRoot) {
  const binDir = getHermescPlatformBinaryDir();
  if (!binDir) return null;
  const binaryName = process.platform === 'win32' ? 'hermesc.exe' : 'hermesc';
  try {
    const pkgPath = require.resolve('hermes-compiler/package.json', {
      paths: [projectRoot],
    });
    const candidate = path.join(
      path.dirname(pkgPath),
      'hermesc',
      binDir,
      binaryName,
    );
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  } catch {
    // hermes-compiler not available
  }
  return null;
}

function runHermescAsync(hermescPath, inputJsPath, outputHbcPath) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      hermescPath,
      ['-emit-binary', '-O0', '-out', outputHbcPath, inputJsPath],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `hermesc exited with code ${String(code)}: ${stderr.slice(0, 500)}`,
          ),
        );
      }
    });
  });
}

function gzipAsync(buffer) {
  return new Promise((resolve, reject) => {
    zlib.gzip(buffer, { level: 1 }, (err, result) => {
      if (err) reject(err);
      else resolve(result);
    });
  });
}

function pruneDiskCache(cacheDir) {
  try {
    const entries = fs
      .readdirSync(cacheDir)
      .filter((name) => name.endsWith('.hbc') || name.endsWith('.gz'))
      .map((name) => {
        const fullPath = path.join(cacheDir, name);
        try {
          const stat = fs.statSync(fullPath);
          return { fullPath, mtimeMs: stat.mtimeMs };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .toSorted((a, b) => b.mtimeMs - a.mtimeMs);
    for (const stale of entries.slice(MAX_DISK_CACHE_FILES)) {
      fs.rmSync(stale.fullPath, { force: true });
    }
  } catch {
    // best-effort cache pruning
  }
}

function createLruCache(maxEntries) {
  const map = new Map();
  return {
    get(key) {
      if (!map.has(key)) return undefined;
      const value = map.get(key);
      map.delete(key);
      map.set(key, value);
      return value;
    },
    set(key, value) {
      if (map.has(key)) map.delete(key);
      map.set(key, value);
      if (map.size > maxEntries) {
        const oldestKey = map.keys().next().value;
        map.delete(oldestKey);
      }
    },
  };
}

function isBundleRequestUrl(url) {
  if (!url) return false;
  const pathname = url.split('?', 1)[0];
  return pathname.endsWith('.bundle');
}

function createDevBundleOptimizeMiddleware({
  projectRoot,
  enableHermesBytecode = process.env.ONEKEY_DEV_HERMES_BYTECODE === 'true',
  enableGzip = process.env.ONEKEY_DEV_BUNDLE_GZIP !== 'false',
} = {}) {
  const hermescPath = enableHermesBytecode
    ? resolveHermescBinaryPath(projectRoot)
    : null;
  if (enableHermesBytecode && !hermescPath) {
    console.warn(
      '[DevBundleOptimize] ONEKEY_DEV_HERMES_BYTECODE=true requested, but hermesc binary was not found; falling back to JS.',
    );
  }

  const cacheDir = path.resolve(
    projectRoot,
    'node_modules/.cache/metro-hermes-delta',
  );
  if (hermescPath) {
    fs.mkdirSync(cacheDir, { recursive: true });
  }

  const hbcMemoryCache = createLruCache(MAX_MEMORY_CACHE_ENTRIES);
  const gzMemoryCache = createLruCache(MAX_MEMORY_CACHE_ENTRIES);
  const inFlightHbc = new Map();

  async function compileToHermesBytecode(jsBuffer, jsHash, label) {
    const cached = hbcMemoryCache.get(jsHash);
    if (cached) {
      return { buffer: cached, cacheHit: 'memory', compileMs: 0 };
    }
    const diskPath = path.join(cacheDir, `${jsHash}.hbc`);
    if (fs.existsSync(diskPath)) {
      const diskBuf = await fs.promises.readFile(diskPath);
      if (isHermesBytecode(diskBuf)) {
        hbcMemoryCache.set(jsHash, diskBuf);
        return { buffer: diskBuf, cacheHit: 'disk', compileMs: 0 };
      }
    }
    if (inFlightHbc.has(jsHash)) {
      return inFlightHbc.get(jsHash);
    }

    const workPromise = (async () => {
      const startMs = Date.now();
      const tmpSuffix = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
      const tmpJsPath = path.join(os.tmpdir(), `onekey-delta-${tmpSuffix}.js`);
      const tmpHbcPath = path.join(cacheDir, `.tmp-${tmpSuffix}.hbc`);
      try {
        await fs.promises.writeFile(tmpJsPath, jsBuffer);
        await runHermescAsync(hermescPath, tmpJsPath, tmpHbcPath);
        const hbcBuf = await fs.promises.readFile(tmpHbcPath);
        await fs.promises.rename(tmpHbcPath, diskPath);
        hbcMemoryCache.set(jsHash, hbcBuf);
        pruneDiskCache(cacheDir);
        const compileMs = Date.now() - startMs;
        const bytesPerMb = 1_048_576;
        console.log(
          `[DevBundleOptimize] hermesc ${label}: js=${(jsBuffer.length / bytesPerMb).toFixed(2)}MB -> hbc=${(hbcBuf.length / bytesPerMb).toFixed(2)}MB (${compileMs}ms)`,
        );
        return { buffer: hbcBuf, cacheHit: 'miss', compileMs };
      } finally {
        fs.rmSync(tmpJsPath, { force: true });
        fs.rmSync(tmpHbcPath, { force: true });
        inFlightHbc.delete(jsHash);
      }
    })();

    inFlightHbc.set(jsHash, workPromise);
    return workPromise;
  }

  return (req, res, next) => {
    if (req.method !== 'GET' || !isBundleRequestUrl(req.url)) {
      return next();
    }
    const acceptHeader = String(req.headers.accept || '');
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    const clientAcceptsGzip = enableGzip && /\bgzip\b/i.test(acceptEncoding);
    const shouldCompileHbc = Boolean(hermescPath);

    if (!shouldCompileHbc && !clientAcceptsGzip) {
      return next();
    }

    // iOS RCTJavaScriptLoader sends `Accept: multipart/mixed` by default, which
    // causes Metro to wrap the bundle in a multipart stream. Strip multipart so
    // Metro returns a plain 200 JS payload that we can compile to .hbc / gzip;
    // RCTJavaScriptLoader natively handles plain 200 application/javascript.
    if (acceptHeader.includes('multipart/mixed')) {
      if (shouldCompileHbc) {
        req.headers.accept = acceptHeader
          .split(',')
          .map((part) => part.trim())
          .filter((part) => !part.toLowerCase().startsWith('multipart/mixed'))
          .join(', ');
        if (!req.headers.accept) {
          req.headers.accept = 'application/javascript, */*';
        }
      } else {
        return next();
      }
    }

    const originalWriteHead = res.writeHead.bind(res);
    const originalWrite = res.write.bind(res);
    const originalEnd = res.end.bind(res);

    let passThrough = false;
    let capturedStatusCode = null;
    let capturedStatusMessage = null;
    let capturedHeaders = null;
    const chunks = [];

    function shouldBypassForCurrentResponse(
      statusCode,
      contentType,
      contentEncoding,
    ) {
      if (statusCode && statusCode !== 200) return true;
      if (contentType && String(contentType).includes('multipart/mixed')) {
        return true;
      }
      if (contentEncoding) return true;
      return false;
    }

    res.writeHead = (statusCode, statusMessage, headers) => {
      let resolvedMessage = statusMessage;
      let resolvedHeaders = headers;
      if (typeof statusMessage === 'object' && statusMessage !== null) {
        resolvedHeaders = statusMessage;
        resolvedMessage = undefined;
      }
      const headerContentType =
        resolvedHeaders?.['Content-Type'] ||
        resolvedHeaders?.['content-type'] ||
        res.getHeader('Content-Type');
      const headerContentEncoding =
        resolvedHeaders?.['Content-Encoding'] ||
        resolvedHeaders?.['content-encoding'] ||
        res.getHeader('Content-Encoding');

      if (
        shouldBypassForCurrentResponse(
          statusCode,
          headerContentType,
          headerContentEncoding,
        )
      ) {
        passThrough = true;
        return resolvedMessage !== undefined
          ? originalWriteHead(statusCode, resolvedMessage, resolvedHeaders)
          : originalWriteHead(statusCode, resolvedHeaders);
      }

      capturedStatusCode = statusCode;
      capturedStatusMessage = resolvedMessage;
      capturedHeaders = resolvedHeaders ? { ...resolvedHeaders } : null;
      return res;
    };

    res.write = (chunk, encoding, callback) => {
      if (passThrough) {
        return originalWrite(chunk, encoding, callback);
      }
      const statusCode = capturedStatusCode ?? res.statusCode;
      if (
        shouldBypassForCurrentResponse(
          statusCode,
          res.getHeader('Content-Type'),
          res.getHeader('Content-Encoding'),
        )
      ) {
        passThrough = true;
        return originalWrite(chunk, encoding, callback);
      }
      if (chunk) {
        chunks.push(
          Buffer.isBuffer(chunk)
            ? chunk
            : Buffer.from(
                chunk,
                typeof encoding === 'string' ? encoding : 'utf8',
              ),
        );
      }
      if (typeof encoding === 'function') {
        encoding();
      } else if (typeof callback === 'function') {
        callback();
      }
      return true;
    };

    res.end = (chunk, encoding, callback) => {
      if (passThrough) {
        return originalEnd(chunk, encoding, callback);
      }
      let finalChunk = chunk;
      let finalEncoding = encoding;
      let finalCallback = callback;
      if (typeof chunk === 'function') {
        finalCallback = chunk;
        finalChunk = undefined;
        finalEncoding = undefined;
      } else if (typeof encoding === 'function') {
        finalCallback = encoding;
        finalEncoding = undefined;
      }
      if (finalChunk) {
        chunks.push(
          Buffer.isBuffer(finalChunk)
            ? finalChunk
            : Buffer.from(
                finalChunk,
                typeof finalEncoding === 'string' ? finalEncoding : 'utf8',
              ),
        );
      }

      const rawBuffer = Buffer.concat(chunks);
      const statusCode = capturedStatusCode ?? res.statusCode ?? 200;
      const runtimeLabel = req.url.includes('background.bundle')
        ? 'background'
        : 'main';

      (async () => {
        let payload = rawBuffer;
        let isHbc = isHermesBytecode(payload);
        const jsHash = crypto
          .createHash('sha256')
          .update(rawBuffer)
          .digest('hex');

        if (shouldCompileHbc && !isHbc && rawBuffer.length > 0) {
          try {
            const compiled = await compileToHermesBytecode(
              rawBuffer,
              jsHash,
              runtimeLabel,
            );
            payload = compiled.buffer;
            isHbc = true;
          } catch (error) {
            console.warn(
              `[DevBundleOptimize] hermesc failed for ${runtimeLabel}; serving JS fallback:`,
              error instanceof Error ? error.message : String(error),
            );
          }
        }

        let isGzipped = false;
        if (clientAcceptsGzip && payload.length > 1024) {
          const gzKey = `${jsHash}:${isHbc ? 'hbc' : 'js'}`;
          let gzBuf = gzMemoryCache.get(gzKey);
          if (!gzBuf) {
            gzBuf = await gzipAsync(payload);
            gzMemoryCache.set(gzKey, gzBuf);
          }
          payload = gzBuf;
          isGzipped = true;
        }

        if (capturedHeaders) {
          for (const [k, v] of Object.entries(capturedHeaders)) {
            if (k.toLowerCase() !== 'content-length') {
              res.setHeader(k, v);
            }
          }
        }
        if (isHbc) {
          // Keep application/javascript so iOS RCTJavaScriptLoader's MIME check
          // accepts the response; Hermes auto-detects the HBC magic header.
          res.setHeader('Content-Type', 'application/javascript');
          res.setHeader('X-OneKey-Hermes-Bytecode', '1');
        }
        if (isGzipped) {
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
        }
        res.setHeader('Content-Length', String(payload.length));

        if (capturedStatusMessage !== undefined) {
          originalWriteHead(statusCode, capturedStatusMessage);
        } else {
          originalWriteHead(statusCode);
        }
        originalEnd(payload, finalCallback);
      })().catch((err) => {
        console.error('[DevBundleOptimize] middleware error:', err);
        if (!res.headersSent) {
          res.setHeader('Content-Length', String(rawBuffer.length));
          originalWriteHead(statusCode);
        }
        originalEnd(rawBuffer, finalCallback);
      });

      return res;
    };

    return next();
  };
}

module.exports = {
  createDevBundleOptimizeMiddleware,
  isHermesBytecode,
};
