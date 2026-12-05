import { AsyncLocalStorage } from 'async_hooks';
import { createHash } from 'crypto';
import { channel } from 'diagnostics_channel';
import * as fs from 'fs';
import * as fsPromises from 'fs/promises';
import * as path from 'path';
import { pathToFileURL } from 'url';

import AdmZip from 'adm-zip';
import { shell } from 'electron';
import logger from 'electron-log/main';

import {
  getDesktopNetworkThrottleConfig,
  setDesktopNetworkThrottleConfig,
} from '@onekeyhq/desktop/app/libs/networkThrottle';
import * as store from '@onekeyhq/desktop/app/libs/store';
import { flushDesktopDedup } from '@onekeyhq/desktop/app/logger';
import { EDesktopIpcChannel } from '@onekeyhq/shared/src/consts/desktopIpcChannels';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  ELogUploadStage,
  LOG_UPLOAD_TIMEOUT_ERROR_CODE,
} from '@onekeyhq/shared/src/logger/types';
import { createSupportLogFilter } from '@onekeyhq/shared/src/logger/utils/supportLogFilter';
import { withCustomUAHeaders } from '@onekeyhq/shared/src/request/customUA';
import type {
  IDesktopMainProcessDevOnlyApiParams,
  IDesktopStoreNetworkThrottle,
} from '@onekeyhq/shared/types/desktop';

import type { IDesktopApi } from './instance/IDesktopApi';

export const LOGGER_UPLOAD_ORIGINS = Object.freeze([
  'https://wallet.onekeycn.com',
  'https://wallet.onekeytest.com',
]);

// Covers connect, body upload and response read, so a stalled route fails
// over to manual export instead of hanging.
export const LOGGER_UPLOAD_TIMEOUT_MS = 90_000;

const uploadContext = new AsyncLocalStorage<symbol>();
const requestCreated = channel('undici:request:create');
const uploadChunkSent = channel('undici:request:bodyChunkSent');

type IUndiciRequestEvent = { request: { method: string; path: string } };
type IUndiciUploadEvent = IUndiciRequestEvent & { chunk: Uint8Array | string };

class DesktopApiDev {
  private loggerArchives = new Map<
    string,
    { sizeBytes: number; sha256: string }
  >();

  constructor({ desktopApi }: { desktopApi: IDesktopApi }) {
    this.desktopApi = desktopApi;
  }

  desktopApi: IDesktopApi;

  async callDevOnlyApi(
    params: IDesktopMainProcessDevOnlyApiParams,
  ): Promise<any> {
    if (process.env.NODE_ENV !== 'production') {
      const { module, method, params: apiParams } = params;
      console.log('call APP_DEV_ONLY_API::', module, method, apiParams);
      if (module === 'shell') {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
        return (shell as any)[method](...apiParams);
      }
    }
    return undefined;
  }

  async openLoggerFile(): Promise<void> {
    await shell.openPath(path.dirname(logger.transports.file.getFile().path));
  }

  async exportLoggerZip(params: {
    fileBaseName: string;
  }): Promise<{ filePath: string }> {
    const digest = await this.collectLoggerDigest(params);
    const mainWindow =
      globalThis.$desktopMainAppFunctions?.getSafelyMainWindow?.();
    if (!mainWindow || mainWindow.isDestroyed()) {
      throw new OneKeyLocalError('No active window for download');
    }
    // Use pathToFileURL to properly handle Windows backslashes, spaces, and special chars
    const fileUrl = pathToFileURL(digest.filePath).href;
    mainWindow.webContents.downloadURL(fileUrl);
    return { filePath: digest.filePath };
  }

  async collectLoggerDigest(params: {
    fileBaseName: string;
    support?: boolean;
  }): Promise<{
    support?: true;
    filePath: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
  }> {
    if (
      typeof params.fileBaseName !== 'string' ||
      !/^[A-Za-z0-9_-]+$/.test(params.fileBaseName)
    ) {
      throw new OneKeyLocalError('Invalid log archive name');
    }
    const baseName = params.fileBaseName;
    // Flush pending dedup state (including pendingRepeatPrefix) so nothing is lost on export
    flushDesktopDedup();

    const logFilePath = logger.transports.file.getFile().path;
    const logDir = path.dirname(logFilePath);
    const logFiles = await fsPromises.readdir(logDir);

    const zipName = `${baseName}.zip`;
    // Store zips in logs_zip/ next to log directory, matching native behavior
    const zipDir = path.join(path.dirname(logDir), 'logs_zip');
    await fsPromises.mkdir(zipDir, { recursive: true });

    const zipPath = path.resolve(zipDir, zipName);

    // Clean up stale zip files (older than 1 hour) to avoid removing
    // archives that a concurrent upload/download flow may still be using
    const ONE_HOUR_MS = 60 * 60 * 1000;
    try {
      const existingZips = await fsPromises.readdir(zipDir);
      for (const oldZip of existingZips) {
        if (oldZip.endsWith('.zip') && oldZip !== zipName) {
          try {
            const stat = await fsPromises.stat(path.join(zipDir, oldZip));
            if (Date.now() - stat.mtimeMs > ONE_HOUR_MS) {
              await fsPromises.unlink(path.join(zipDir, oldZip));
            }
          } catch {
            // ignore individual cleanup errors
          }
        }
      }
    } catch {
      // ignore cleanup errors
    }

    const zip = new AdmZip();
    const sources = logFiles.filter((fileName) => fileName.endsWith('.log'));
    for (const [index, fileName] of sources.entries()) {
      const source = path.join(logDir, fileName);
      if (params.support === true) {
        const filter = createSupportLogFilter();
        const entries: string[] = [];
        const stream = fs.createReadStream(source, { encoding: 'latin1' });
        for await (const chunk of stream) {
          if (typeof chunk !== 'string') {
            throw new OneKeyLocalError('Invalid support log data');
          }
          entries.push(filter.push(chunk));
        }
        entries.push(filter.finish());
        zip.addFile(`events-${index + 1}.log`, Buffer.from(entries.join('')));
      } else {
        zip.addLocalFile(source, '', fileName);
      }
    }
    zip.writeZip(zipPath);

    const fileBuffer = await fsPromises.readFile(zipPath);
    const sizeBytes = fileBuffer.length;
    const sha256Hex = createHash('sha256').update(fileBuffer).digest('hex');

    this.loggerArchives.set(zipPath, { sizeBytes, sha256: sha256Hex });
    try {
      const realZipPath = await fsPromises.realpath(zipPath);
      this.loggerArchives.set(realZipPath, { sizeBytes, sha256: sha256Hex });
    } catch {
      // ignore realpath lookup errors
    }
    return {
      filePath: zipPath,
      fileName: zipName,
      mimeType: 'application/zip',
      sizeBytes,
      sha256: sha256Hex,
      ...(params.support === true ? { support: true as const } : {}),
    };
  }

  _isCollectedLoggerArchive(filePath: string, sizeBytes: number): boolean {
    const archiveInfo = this.loggerArchives.get(filePath);
    return Boolean(archiveInfo && archiveInfo.sizeBytes === sizeBytes);
  }

  async uploadLoggerBundle(params: {
    requestId?: string;
    uploadUrl: string;
    filePath: string;
    headers: Record<string, string>;
    sizeBytes?: number;
    timeoutMs?: number;
  }): Promise<any> {
    const { uploadUrl, headers } = params;
    const timeoutMs =
      typeof params.timeoutMs === 'number' &&
      Number.isFinite(params.timeoutMs) &&
      params.timeoutMs > 0
        ? Math.min(params.timeoutMs, LOGGER_UPLOAD_TIMEOUT_MS)
        : LOGGER_UPLOAD_TIMEOUT_MS;
    let parsedUploadUrl: URL;
    try {
      parsedUploadUrl = new URL(uploadUrl);
    } catch {
      throw new OneKeyLocalError('Invalid log upload URL');
    }
    if (
      parsedUploadUrl.protocol !== 'https:' ||
      parsedUploadUrl.username ||
      parsedUploadUrl.password ||
      !LOGGER_UPLOAD_ORIGINS.includes(parsedUploadUrl.origin) ||
      parsedUploadUrl.pathname !== '/wallet/v1/client/log'
    ) {
      throw new OneKeyLocalError('Log upload URL is not allowed');
    }
    if (typeof params.filePath !== 'string') {
      throw new OneKeyLocalError('Invalid log archive path');
    }
    const filePath = path.resolve(params.filePath);
    const archiveInfo = this.loggerArchives.get(filePath);
    if (!archiveInfo || filePath !== params.filePath) {
      throw new OneKeyLocalError(
        'Log archive was not collected by the main process',
      );
    }
    const zipDir = path.resolve(
      path.dirname(this.getLogDirectory()),
      'logs_zip',
    );
    const relative = path.relative(zipDir, filePath);
    if (
      path.dirname(filePath) !== zipDir ||
      !relative.endsWith('.zip') ||
      path.isAbsolute(relative)
    ) {
      throw new OneKeyLocalError('Invalid log archive path');
    }
    const stat = await fsPromises.lstat(filePath);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.size !== archiveInfo.sizeBytes
    ) {
      throw new OneKeyLocalError('Log archive changed after collection');
    }
    const sizeBytes = archiveInfo.sizeBytes;
    if (!uploadUrl || !filePath) {
      throw new OneKeyLocalError('uploadUrl and filePath are required');
    }
    const reqHeaders: Record<string, string> = Object.fromEntries(
      Object.entries(headers).filter(
        ([key]) =>
          !['content-length', 'content-type'].includes(key.toLowerCase()),
      ),
    );
    reqHeaders['content-type'] = 'application/zip';
    if (sizeBytes !== undefined && !('content-length' in reqHeaders)) {
      reqHeaders['content-length'] = String(sizeBytes);
    }

    logger.info('[client-log-upload] url:', uploadUrl);
    logger.info('[client-log-upload] filePath:', filePath);
    logger.info('[client-log-upload] sizeBytes:', sizeBytes);
    // headers / curl logs are emitted after withCustomUAHeaders so the values
    // reflect what is actually sent (including the injected User-Agent).

    const totalBytes =
      typeof sizeBytes === 'number' && sizeBytes > 0
        ? sizeBytes
        : ((await fsPromises.stat(filePath)).size ?? 0);
    const sendProgress = ({
      stage,
      progressPercent,
      message,
      bytesSent,
    }: {
      stage: ELogUploadStage;
      progressPercent?: number;
      message?: string;
      bytesSent?: number;
    }) => {
      try {
        const mainWindow =
          globalThis.$desktopMainAppFunctions?.getSafelyMainWindow?.();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send(
            EDesktopIpcChannel.CLIENT_LOG_UPLOAD_PROGRESS,
            {
              stage,
              ...(params.requestId ? { requestId: params.requestId } : {}),
              progressPercent,
              ...(bytesSent === undefined ? {} : { bytesSent, totalBytes }),
              message,
            },
          );
        }
      } catch (error) {
        logger.warn('[client-log-upload] failed to send progress', error);
      }
    };

    // Keep the archive lazy so a failed connection never opens the file.
    const archive: { stream?: fs.ReadStream } = {};
    const readArchive = async function* (): AsyncGenerator<Buffer> {
      archive.stream = fs.createReadStream(filePath);
      yield* archive.stream as AsyncIterable<Buffer>;
    };
    const body = readArchive();

    // Undici publishes after each socket write. Scope the process-wide
    // events to this fetch, even when requests share the same endpoint.
    const upload = Symbol('log upload');
    const uploadPath = parsedUploadUrl.pathname + parsedUploadUrl.search;
    let uploadRequest: IUndiciRequestEvent['request'] | undefined;
    let uploadedBytes = 0;
    let lastProgressAt = 0;
    const onRequestCreated = (message: unknown) => {
      const { request } = message as IUndiciRequestEvent;
      if (
        !uploadRequest &&
        uploadContext.getStore() === upload &&
        request.method === 'POST' &&
        request.path === uploadPath
      ) {
        uploadRequest = request;
      }
    };
    const onUploadChunk = (message: unknown) => {
      const { request, chunk } = message as IUndiciUploadEvent;
      if (request !== uploadRequest || totalBytes <= 0) return;
      uploadedBytes +=
        typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.byteLength;
      const now = Date.now();
      if (now - lastProgressAt >= 100 || uploadedBytes >= totalBytes) {
        lastProgressAt = now;
        sendProgress({
          stage: ELogUploadStage.Uploading,
          bytesSent: uploadedBytes,
          progressPercent: Math.min(
            99,
            Math.floor((uploadedBytes / totalBytes) * 100),
          ),
        });
      }
    };
    const abortController = new AbortController();
    const startedAt = Date.now();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      abortController.abort();
    }, timeoutMs);

    try {
      const finalHeaders = await withCustomUAHeaders(uploadUrl, reqHeaders);
      // Redact sensitive values before logging. Anything written here lands
      // in app-latest.log and gets re-uploaded inside the next zip, so it
      // must never contain auth tokens, raw HTML, or other "fuel" for WAF
      // rules / token replay.
      const redactedHeaders = Object.fromEntries(
        Object.entries(finalHeaders).map(([k, v]) =>
          k.toLowerCase() === 'authorization' ? [k, '[REDACTED]'] : [k, v],
        ),
      );
      logger.info(
        '[client-log-upload] headers:',
        JSON.stringify(redactedHeaders),
      );
      const curlParts = [`curl -X POST '${uploadUrl}'`];
      Object.entries(redactedHeaders).forEach(([key, value]) => {
        curlParts.push(`-H '${key}: ${value}'`);
      });
      curlParts.push(`--data-binary '@${filePath}'`);
      logger.info(
        '[client-log-upload] curl command:',
        curlParts.join(' \\\n  '),
      );
      const requestInit: RequestInit & { duplex: 'half' } = {
        method: 'POST',
        headers: finalHeaders,
        body: body as unknown as BodyInit,
        // Node's native fetch requires duplex for a streaming request body.
        duplex: 'half',
        signal: abortController.signal,
        redirect: 'error',
      };
      requestCreated.subscribe(onRequestCreated);
      uploadChunkSent.subscribe(onUploadChunk);
      const response = await uploadContext.run(upload, () =>
        fetch(uploadUrl, requestInit),
      );
      const text = await response.text();
      // Log only safe metadata. The response body is intentionally NOT
      // written here — for non-2xx the upstream is often a Cloudflare HTML
      // error page whose <script>/<iframe>/<style> bytes would otherwise be
      // captured into app-latest.log and re-uploaded inside the next zip,
      // tripping CF's OWASP HTML Injection / XSS rule and creating a
      // self-perpetuating 403 loop. cf-ray is sufficient for backend triage.
      logger.info(
        '[client-log-upload] response status:',
        response.status,
        'elapsedMs:',
        Date.now() - startedAt,
        'cf-ray:',
        response.headers.get('cf-ray') ?? 'n/a',
        'cf-mitigated:',
        response.headers.get('cf-mitigated') ?? 'n/a',
        'body-len:',
        text.length,
      );
      try {
        const parsed = JSON.parse(text) as Record<string, any>;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new OneKeyLocalError('Invalid JSON response');
        }
        if (typeof parsed.code === 'number') {
          if (parsed.code === 0 && response.ok) {
            sendProgress({
              stage: ELogUploadStage.Success,
              progressPercent: 100,
            });
          } else {
            sendProgress({
              stage: ELogUploadStage.Error,
              message:
                (parsed?.data as { message?: string } | undefined)?.message ||
                parsed.message ||
                `Upload failed (HTTP ${response.status})`,
            });
          }
        } else if (response.ok && parsed.data) {
          sendProgress({
            stage: ELogUploadStage.Success,
            progressPercent: 100,
          });
        } else {
          const safeMessage =
            typeof parsed.message === 'string' && parsed.message
              ? parsed.message
              : `Upload failed (HTTP ${response.status}, cf-ray=${
                  response.headers.get('cf-ray') ?? 'n/a'
                })`;
          sendProgress({
            stage: ELogUploadStage.Error,
            message: safeMessage,
          });
        }
        if (!response.ok) {
          return {
            ...parsed,
            httpStatus: response.status,
          };
        }
        return parsed;
      } catch (_error) {
        // Non-JSON response (typically a CF block page). Surface a stable,
        // non-HTML error message so the renderer / caller never sees raw
        // <script>/<iframe> bytes that could be re-logged or rendered.
        const safeMessage = `Upload failed (HTTP ${response.status}, cf-ray=${
          response.headers.get('cf-ray') ?? 'n/a'
        })`;
        sendProgress({
          stage: ELogUploadStage.Error,
          message: safeMessage,
        });
        return {
          code: response.status,
          message: safeMessage,
        };
      }
    } catch (rawError) {
      const error = timedOut
        ? new OneKeyLocalError(
            `${LOG_UPLOAD_TIMEOUT_ERROR_CODE}: Log upload timed out after ${timeoutMs}ms`,
          )
        : rawError;
      // undici reports every transport failure as a bare "fetch failed";
      // the actual reason only lives in `cause`, so log it for triage.
      const cause = (error as { cause?: { code?: unknown; message?: unknown } })
        ?.cause;
      logger.error(
        '[client-log-upload] request failed:',
        error instanceof Error ? error.message : String(error),
        cause
          ? `cause=${String(cause.code ?? '')} ${String(cause.message ?? '')}`
          : '',
        `elapsedMs=${Date.now() - startedAt}`,
      );
      sendProgress({
        stage: ELogUploadStage.Error,
        message: error instanceof Error ? error.message : String(error),
      });
      throw error;
    } finally {
      // The request can end before the body is consumed (connect failure,
      // server replied before reading the body, error thrown before fetch).
      // Release the transport and the archive ourselves instead of leaving
      // an open fd and a stalled socket behind until the process exits.
      requestCreated.unsubscribe(onRequestCreated);
      uploadChunkSent.unsubscribe(onUploadChunk);
      clearTimeout(timeoutId);
      abortController.abort();
      archive.stream?.destroy();
    }
  }

  // -----------------------------------------------------------------------
  // NativeLogger-compatible methods (aligned with react-native-native-logger)
  // -----------------------------------------------------------------------

  getLogDirectory(): string {
    return path.dirname(logger.transports.file.getFile().path);
  }

  async getLogFilePaths(): Promise<string[]> {
    const logDir = this.getLogDirectory();
    const files = await fsPromises.readdir(logDir);
    return files.filter((f) => f.endsWith('.log')).toSorted();
  }

  async deleteLogFiles(): Promise<void> {
    const logDir = this.getLogDirectory();
    const files = await fsPromises.readdir(logDir);
    const logFiles = files.filter((f) => f.endsWith('.log'));
    for (const file of logFiles) {
      const filePath = path.join(logDir, file);
      try {
        if (file === 'app-latest.log') {
          // Truncate active log file instead of deleting (matches native behavior)
          await fsPromises.writeFile(filePath, '');
        } else {
          await fsPromises.unlink(filePath);
        }
      } catch {
        // ignore individual file errors
      }
    }
  }

  async changeDevTools(isOpen: boolean): Promise<void> {
    store.setDevTools(isOpen);
    globalThis.$desktopMainAppFunctions?.refreshMenu?.();
  }

  async getNetworkThrottle(): Promise<IDesktopStoreNetworkThrottle> {
    return getDesktopNetworkThrottleConfig();
  }

  async setNetworkThrottle(
    config: IDesktopStoreNetworkThrottle,
  ): Promise<IDesktopStoreNetworkThrottle> {
    return setDesktopNetworkThrottleConfig(config);
  }

  // not working, use globalThis.desktopApi.testCrash(); instead
  // async testCrash(): Promise<void> {}
}

export default DesktopApiDev;
