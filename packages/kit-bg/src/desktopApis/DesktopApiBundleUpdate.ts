import fs from 'fs';
import path from 'path';

import {
  BundleUpdateNode,
  BundleUpdateNodeError,
} from '@onekeyfe/react-native-bundle-update/node';
import { app } from 'electron';
import logger from 'electron-log/main';

import {
  calculateSHA256,
  getBundleExtractDir,
  testExtractedSha256FromVerifyAscFile,
} from '@onekeyhq/desktop/app/bundle';
import { ipcMessageKeys } from '@onekeyhq/desktop/app/config';
import { PUBLIC_KEY } from '@onekeyhq/desktop/app/constant/gpg';
import { restartAppForBundleUpdate as restartAppForBundleUpdateImpl } from '@onekeyhq/desktop/app/libs/bundleUpdateRestart';
import * as store from '@onekeyhq/desktop/app/libs/store';
import {
  clearWindowProgressBar,
  updateWindowProgressBar,
} from '@onekeyhq/desktop/app/windowProgressBar';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EUpdateErrorCode,
  createUpdateError,
  getUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import type {
  IDownloadPackageParams,
  IUpdateOperationParams,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/type';
import type { IDesktopStoreUpdateBundleData } from '@onekeyhq/shared/types/desktop';

import { requestUpdateUrl } from './electronUpdateRequest';
import { downloadNodeFile } from './nodeDownload';

import type { IDesktopApi } from './base/types';
import type { IBundleUpdateIdentity } from '@onekeyfe/react-native-bundle-update/node';
import type { BrowserWindow } from 'electron';

export {
  DIFF_DOWNLOAD_DIR_NAME,
  DIFF_STAGING_DIR_NAME,
  MAX_BUNDLE_ENTRY_COUNT,
  MAX_BUNDLE_UNCOMPRESSED_BYTES,
  MAX_CONTROL_JSON_BYTES,
} from '@onekeyfe/react-native-bundle-update/node';

export interface IUpdateProgressUpdate {
  percent: number;
  delta: number;
  bytesPerSecond: number;
  total: number;
  transferred: number;
}

// Retained exports for callers that classify HTTP failures and retry delays.
const BUNDLE_RETRY_BASE_DELAY_MS = 500;
const BUNDLE_RETRY_MAX_DELAY_MS = 1000 * 10;

// OCDS §4 failure classification. Every non-2xx HTTP status resolves to exactly
// one of two classes with opposite recoveries: a Permanent failure means the
// concurrent path is unusable for this object (fall back / give up), a
// Transient failure means retry-in-place keeping artifacts. The mapping follows
// the §4 default rule exactly:
//   4xx → permanent, EXCEPT 408 / 429 → transient
//   5xx → transient, EXCEPT 501 / 505 → permanent
//   anything else / unknown → permanent
// The test keeps this classification aligned with the shared updater DTO
// retry allowlist.
// Exported so the test exercises the shipped code, not a re-implemented copy.
export function classifyHttpStatus(status: number): 'permanent' | 'transient' {
  if (status >= 400 && status <= 499) {
    // 408 (request timeout) and 429 (throttled) are retryable. 416
    // (range-not-satisfiable on a resume request) is Transient too: the size
    // must be re-evaluated and the request re-issued — a bare 416 must NEVER
    // discard the resumable bytes already on disk (OCDS §4).
    if (status === 408 || status === 416 || status === 429) return 'transient';
    return 'permanent';
  }
  if (status >= 500 && status <= 599) {
    if (status === 501 || status === 505) return 'permanent';
    return 'transient';
  }
  // Unknown / unexpected (e.g. a stray 3xx that was not a redirect, or 0) is
  // classified Permanent so the "exactly one of two classes" property holds.
  return 'permanent';
}

// OCDS §5.4 backoff with jitter. Exponential growth capped at
// BUNDLE_RETRY_MAX_DELAY_MS, then up to ±50% jitter so concurrent segments do
// not retry in lockstep.
export function computeBackoffMs(retry: number): number {
  const base = Math.min(
    BUNDLE_RETRY_BASE_DELAY_MS * 2 ** retry,
    BUNDLE_RETRY_MAX_DELAY_MS,
  );
  const jitter = base * (Math.random() - 0.5);
  return Math.max(0, Math.round(base + jitter));
}

// OCDS §5.4: a `Retry-After` header (delta-seconds or an HTTP-date) overrides
// the computed backoff. Returns null when absent/unparseable so the caller
// falls back to computeBackoffMs.
export function retryAfterMsFromHeader(
  header: string | string[] | undefined,
): number | null {
  if (!header) return null;
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) {
    return Math.max(0, seconds * 1000);
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

// OCDS §5.5 Content-Range validation for a segment 206 response. The probe
// (§5.1) already accepts only `bytes <start>-<end>/<total>` with a concrete
// numeric total, so a segment body is accepted only when its window matches the
// requested range exactly and its total agrees with the probe total. A `*`
// total, a multi-range/multipart body, or any disagreement is rejected.
export function validateSegmentContentRange(opts: {
  contentRange: string | string[] | undefined;
  contentType: string | string[] | undefined;
  rangeStart: number;
  rangeEnd: number;
  expectedTotal: number;
}): { ok: true } | { ok: false; reason: string } {
  const { contentRange, contentType, rangeStart, rangeEnd, expectedTotal } =
    opts;
  const type = (
    Array.isArray(contentType) ? contentType[0] : (contentType ?? '')
  ).toLowerCase();
  if (type.includes('multipart/byteranges')) {
    return { ok: false, reason: 'multipart/byteranges body' };
  }
  const rangeHeader = Array.isArray(contentRange)
    ? contentRange[0]
    : contentRange;
  if (typeof rangeHeader !== 'string') {
    return { ok: false, reason: 'missing content-range' };
  }
  const match = rangeHeader.match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
  if (!match) {
    return { ok: false, reason: `unparseable content-range "${rangeHeader}"` };
  }
  const start = parseInt(match[1], 10);
  const end = parseInt(match[2], 10);
  const totalRaw = match[3];
  if (totalRaw === '*') {
    return { ok: false, reason: 'unknown (*) content-range total' };
  }
  const total = parseInt(totalRaw, 10);
  if (start !== rangeStart || end !== rangeEnd) {
    return {
      ok: false,
      reason: `content-range window ${start}-${end} != requested ${rangeStart}-${rangeEnd}`,
    };
  }
  if (total !== expectedTotal) {
    return {
      ok: false,
      reason: `content-range total ${total} != probe total ${expectedTotal}`,
    };
  }
  return { ok: true };
}

// OCDS §5.6 single-stream resume guard: parse only the *start* of a 206
// Content-Range so we can confirm the server resumed at exactly the offset we
// asked for before appending. Returns null when absent/unparseable.
export function contentRangeStart(
  contentRange: string | string[] | undefined,
): number | null {
  const raw = Array.isArray(contentRange) ? contentRange[0] : contentRange;
  if (typeof raw !== 'string') return null;
  const match = raw.match(/^bytes\s+(\d+)-/i);
  if (!match) return null;
  const start = parseInt(match[1], 10);
  return Number.isFinite(start) ? start : null;
}

class DesktopApiAppBundleUpdate {
  desktopApi: IDesktopApi;

  private readonly bundleUpdate: BundleUpdateNode;

  constructor({
    desktopApi,
  }: {
    desktopApi: IDesktopApi;
    stallTimeoutMs?: number;
  }) {
    this.desktopApi = desktopApi;
    this.bundleUpdate = new BundleUpdateNode({
      userDataDir: () => app.getPath('userData'),
      appVersion: () => app.getVersion(),
      buildNumber: () => process.env.BUILD_NUMBER ?? '',
      publicKey: PUBLIC_KEY,
      store,
      logger,
      restart: () => this.restartAppForBundleUpdate(),
      builtInBuildDir: () => {
        const appPath = app.getAppPath?.();
        return appPath ? path.join(appPath, 'build') : '';
      },
      resourcesDir: () =>
        typeof process.resourcesPath === 'string' ? process.resourcesPath : '',
      download: (options) =>
        downloadNodeFile({ ...options, transport: requestUpdateUrl }),
      onProgress: (event) => {
        const window = this.getMainWindow();
        window?.webContents.send(ipcMessageKeys.UPDATE_DOWNLOADING, event);
        updateWindowProgressBar(window, event.percent);
      },
      onDownloadStateChange: () => clearWindowProgressBar(this.getMainWindow()),
      isDevelopmentVerificationOverrideEnabled: () => this.isSkipGPGAllowed(),
    });
  }

  get isDownloading() {
    return this.bundleUpdate.isDownloading;
  }

  private isSkipGPGAllowed() {
    return (
      process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION === 'true' &&
      Boolean(
        store.getDevSettingsEnabled?.() && store.getSkipGPGVerification?.(),
      )
    );
  }

  private getMainWindow(): BrowserWindow | undefined {
    return globalThis.$desktopMainAppFunctions?.getSafelyMainWindow?.();
  }

  private async withUpdateError<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof BundleUpdateNodeError) {
        throw createUpdateError(
          getUpdateError(error, error.data.updateError.step),
        );
      }
      throw error;
    }
  }

  getDownloadDir() {
    return this.bundleUpdate.getDownloadDir();
  }

  getBundleBuildPath(params: IBundleUpdateIdentity) {
    return this.bundleUpdate.getBundleBuildPath(params);
  }

  getMetadataFilePath(params: IBundleUpdateIdentity) {
    return this.bundleUpdate.getMetadataFilePath(params);
  }

  downloadBundle(params: IDownloadPackageParams) {
    return this.withUpdateError(() => this.bundleUpdate.downloadBundle(params));
  }

  verifyBundle(params: IUpdateOperationParams) {
    return this.withUpdateError(() => this.bundleUpdate.verifyBundle(params));
  }

  downloadBundleASC(params: IUpdateOperationParams) {
    return this.withUpdateError(() =>
      this.bundleUpdate.downloadBundleASC(params),
    );
  }

  verifyBundleASC(params: IUpdateOperationParams) {
    return this.withUpdateError(() =>
      this.bundleUpdate.verifyBundleASC(params),
    );
  }

  isBundleExists(appVersion: string, bundleVersion: string) {
    return this.bundleUpdate.isBundleExists(appVersion, bundleVersion);
  }

  listLocalBundles() {
    return this.bundleUpdate.listLocalBundles();
  }

  pruneStaleAppVersionBundles() {
    return this.bundleUpdate.pruneStaleAppVersionBundles();
  }

  verifyExtractedBundle(
    appVersion: string,
    bundleVersion: string,
    signature?: string,
  ) {
    return this.withUpdateError(() =>
      this.bundleUpdate.verifyExtractedBundle(
        appVersion,
        bundleVersion,
        signature,
      ),
    );
  }

  installBundle(params: IUpdateOperationParams) {
    return this.withUpdateError(() => this.bundleUpdate.installBundle(params));
  }

  clearDownload() {
    return this.withUpdateError(() => this.bundleUpdate.clearDownload());
  }

  getFallbackUpdateBundleData() {
    return this.bundleUpdate.getFallbackUpdateBundleData();
  }

  setCurrentUpdateBundleData(updateBundleData: IDesktopStoreUpdateBundleData) {
    return this.withUpdateError(() =>
      this.bundleUpdate.setCurrentUpdateBundleData(updateBundleData),
    );
  }

  clearBundleExtract() {
    return this.bundleUpdate.clearBundleExtract();
  }

  clearBundle() {
    return this.bundleUpdate.clearBundle();
  }

  resetToBuiltInBundle() {
    return this.withUpdateError(() => this.bundleUpdate.resetToBuiltInBundle());
  }

  clearAllJSBundleData() {
    return this.withUpdateError(() => this.bundleUpdate.clearAllJSBundleData());
  }

  // Single choke point for "restart the app to load the just-written bundle".
  // The active bundle pointer (store.setUpdateBundleData) must already be
  // written before calling this.
  // - Normal builds: hard restart (destroy renderer + relaunch process).
  // - MAS / Mac App Store builds: app.relaunch() is forbidden by the sandbox,
  //   so we soft-restart — destroy + recreate the renderer in-process. The
  //   main process (which hosts all kit-bg desktopApis and the bundle store)
  //   stays alive, and createMainWindow() re-reads the new bundle pointer.
  async restartAppForBundleUpdate() {
    await restartAppForBundleUpdateImpl({
      app,
      logger,
      getUpdateBundleData: () => store.getUpdateBundleData(),
      getMainWindow: () => this.getMainWindow(),
      getSoftRestartRenderer: () =>
        globalThis.$desktopMainAppFunctions?.softRestartRenderer,
    });
  }

  async restart() {
    await this.restartAppForBundleUpdate();
  }

  private assertDevelopmentBuild() {
    if (process.env.NODE_ENV === 'production') {
      throw createUpdateError({
        code: EUpdateErrorCode.invalidArgument,
        step: 'verifyASC',
      });
    }
  }

  async testVerification() {
    this.assertDevelopmentBuild();
    return testExtractedSha256FromVerifyAscFile();
  }

  async testSkipVerification() {
    this.assertDevelopmentBuild();
    return Promise.resolve(this.isSkipGPGAllowed());
  }

  async isSkipGpgVerificationAllowed() {
    return Promise.resolve(
      process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION === 'true',
    );
  }

  /**
   * Test function to delete jsBundle files
   * @param appVersion - Application version
   * @param bundleVersion - Bundle version
   */
  async testDeleteJsBundle(appVersion: string, bundleVersion: string) {
    this.assertDevelopmentBuild();
    try {
      const bundleDir = getBundleExtractDir({ appVersion, bundleVersion });
      const mainIndexHtmlPath = path.join(bundleDir, 'index.html');

      if (fs.existsSync(mainIndexHtmlPath)) {
        fs.unlinkSync(mainIndexHtmlPath);
        logger.info(
          'testDeleteJsBundle',
          `Deleted jsBundle: ${mainIndexHtmlPath}`,
        );
        return {
          success: true,
          message: `Deleted jsBundle: ${mainIndexHtmlPath}`,
        };
      }
      logger.info(
        'testDeleteJsBundle',
        `jsBundle not found: ${mainIndexHtmlPath}`,
      );
      return {
        success: false,
        message: `jsBundle not found: ${mainIndexHtmlPath}`,
      };
    } catch (error) {
      logger.error(
        'testDeleteJsBundle',
        `Error deleting jsBundle: ${(error as Error).message}`,
      );
      throw new OneKeyLocalError(
        `Failed to delete jsBundle: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Test function to delete js runtime directory
   * @param appVersion - Application version
   * @param bundleVersion - Bundle version
   */
  async testDeleteJsRuntimeDir(appVersion: string, bundleVersion: string) {
    this.assertDevelopmentBuild();
    try {
      const bundleDir = getBundleExtractDir({ appVersion, bundleVersion });

      if (fs.existsSync(bundleDir)) {
        fs.rmSync(bundleDir, { recursive: true, force: true });
        logger.info(
          'testDeleteJsRuntimeDir',
          `Deleted js runtime directory: ${bundleDir}`,
        );
        return {
          success: true,
          message: `Deleted js runtime directory: ${bundleDir}`,
        };
      }
      logger.info(
        'testDeleteJsRuntimeDir',
        `js runtime directory not found: ${bundleDir}`,
      );
      return {
        success: false,
        message: `js runtime directory not found: ${bundleDir}`,
      };
    } catch (error) {
      logger.error(
        'testDeleteJsRuntimeDir',
        `Error deleting js runtime directory: ${(error as Error).message}`,
      );
      throw new OneKeyLocalError(
        `Failed to delete js runtime directory: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Test function to delete metadata.json file
   * @param appVersion - Application version
   * @param bundleVersion - Bundle version
   */
  async testDeleteMetadataJson(appVersion: string, bundleVersion: string) {
    this.assertDevelopmentBuild();
    try {
      const metadataFilePath = this.getMetadataFilePath({
        appVersion,
        bundleVersion,
      });

      if (fs.existsSync(metadataFilePath)) {
        fs.unlinkSync(metadataFilePath);
        logger.info(
          'testDeleteMetadataJson',
          `Deleted metadata.json: ${metadataFilePath}`,
        );
        return {
          success: true,
          message: `Deleted metadata.json: ${metadataFilePath}`,
        };
      }
      logger.info(
        'testDeleteMetadataJson',
        `metadata.json not found: ${metadataFilePath}`,
      );
      return {
        success: false,
        message: `metadata.json not found: ${metadataFilePath}`,
      };
    } catch (error) {
      logger.error(
        'testDeleteMetadataJson',
        `Error deleting metadata.json: ${(error as Error).message}`,
      );
      throw new OneKeyLocalError(
        `Failed to delete metadata.json: ${(error as Error).message}`,
      );
    }
  }

  /**
   * Test function to write empty metadata.json file
   * @param appVersion - Application version
   * @param bundleVersion - Bundle version
   */
  async testWriteEmptyMetadataJson(appVersion: string, bundleVersion: string) {
    this.assertDevelopmentBuild();
    try {
      const bundleDir = getBundleExtractDir({ appVersion, bundleVersion });
      const metadataFilePath = path.join(bundleDir, 'metadata.json');

      // Ensure directory exists
      if (!fs.existsSync(bundleDir)) {
        fs.mkdirSync(bundleDir, { recursive: true });
      }

      // Write empty metadata.json
      const emptyMetadata = {};
      fs.writeFileSync(
        metadataFilePath,
        JSON.stringify(emptyMetadata, null, 2),
      );

      logger.info(
        'testWriteEmptyMetadataJson',
        `Created empty metadata.json: ${metadataFilePath}`,
      );
      return {
        success: true,
        message: `Created empty metadata.json: ${metadataFilePath}`,
      };
    } catch (error) {
      logger.error(
        'testWriteEmptyMetadataJson',
        `Error writing empty metadata.json: ${(error as Error).message}`,
      );
      throw new OneKeyLocalError(
        `Failed to write empty metadata.json: ${(error as Error).message}`,
      );
    }
  }

  async getNativeAppVersion() {
    return app.getVersion();
  }

  async getNativeBuildNumber(): Promise<string> {
    const buildNumber = process.env.BUILD_NUMBER;
    return typeof buildNumber === 'string' ? buildNumber : '';
  }

  async getBuiltinBundleVersion(): Promise<string> {
    const bundleVersion = process.env.BUNDLE_VERSION;
    return typeof bundleVersion === 'string' ? bundleVersion : '';
  }

  async getJsBundlePath() {
    return (
      globalThis.$desktopMainAppFunctions?.getBundleIndexHtmlPath?.() || ''
    );
  }

  async getSha256FromFilePath(filePath: string) {
    this.assertDevelopmentBuild();
    return calculateSHA256(filePath);
  }
}

export default DesktopApiAppBundleUpdate;
