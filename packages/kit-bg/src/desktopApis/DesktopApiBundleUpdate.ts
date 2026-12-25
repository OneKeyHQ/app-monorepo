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
import { isAllowedDesktopUpdateUrl } from '@onekeyhq/shared/src/appUpdate/type';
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

function requestAllowedBundleUpdateUrl(
  inputUrl: string,
  headers: Record<string, string>,
  signal?: AbortSignal,
  stallMs?: number,
) {
  return requestUpdateUrl(
    inputUrl,
    headers,
    signal,
    stallMs,
    isAllowedDesktopUpdateUrl,
  );
}

class DesktopApiAppBundleUpdate {
  desktopApi: IDesktopApi;

  private bundleUpdate: BundleUpdateNode;

  private pendingClear?: Promise<void>;

  private activeOperations = 0;

  constructor({
    desktopApi,
  }: {
    desktopApi: IDesktopApi;
    stallTimeoutMs?: number;
  }) {
    this.desktopApi = desktopApi;
    this.bundleUpdate = this.createBundleUpdate();
  }

  private createBundleUpdate(): BundleUpdateNode {
    return new BundleUpdateNode({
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
        downloadNodeFile({
          ...options,
          transport: requestAllowedBundleUpdateUrl,
        }),
      onProgress: (event) => {
        const window = this.getMainWindow();
        window?.webContents.send(ipcMessageKeys.UPDATE_DOWNLOADING, event);
        updateWindowProgressBar(window, event.percent);
      },
      onDownloadStateChange: () => clearWindowProgressBar(this.getMainWindow()),
      isDevelopmentVerificationOverrideEnabled: () => this.isSkipGPGAllowed(),
    });
  }

  private async runManagedOperation<T>(
    operation: (sdk: BundleUpdateNode) => Promise<T>,
  ): Promise<T> {
    while (this.pendingClear) {
      // eslint-disable-next-line no-await-in-loop
      await this.pendingClear;
    }
    const sdk = this.bundleUpdate;
    this.activeOperations += 1;
    try {
      return await this.withUpdateError(() => operation(sdk));
    } finally {
      this.activeOperations -= 1;
    }
  }

  private runClearBarrier<T>(
    clearOp: (sdk: BundleUpdateNode) => Promise<T>,
  ): Promise<T> {
    const prev = this.pendingClear;
    const execute = async (): Promise<T> => {
      const current = this.bundleUpdate;
      let result: T;
      try {
        result = await this.withUpdateError(() => clearOp(current));
      } catch (error) {
        const classified = getUpdateError(error, 'cleanup');
        logger.warn('bundle-cleanup', 'clear barrier failed', {
          code: classified.code,
        });
        throw error;
      }
      // SDK 6.9.0-18 clearDownload() removes the persisted diff descriptor but
      // retains in-memory diffFallbackTargets on the BundleUpdateNode instance.
      // Recreate the adapter's SDK instance once the barrier finishes idle so a
      // repaired diff can run in the same process without affecting installed
      // bundles or active operations.
      if (
        this.bundleUpdate === current &&
        this.activeOperations === 0 &&
        !current.isDownloading
      ) {
        this.bundleUpdate = this.createBundleUpdate();
      }
      return result;
    };
    const run = prev ? prev.then(execute) : execute();
    const barrier = run.then(
      () => undefined,
      () => undefined,
    );
    this.pendingClear = barrier;
    return run.finally(() => {
      if (this.pendingClear === barrier) {
        this.pendingClear = undefined;
      }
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
    return this.runManagedOperation((sdk) => sdk.downloadBundle(params));
  }

  verifyBundle(params: IUpdateOperationParams) {
    return this.runManagedOperation((sdk) => sdk.verifyBundle(params));
  }

  downloadBundleASC(params: IUpdateOperationParams) {
    return this.runManagedOperation((sdk) => sdk.downloadBundleASC(params));
  }

  verifyBundleASC(params: IUpdateOperationParams) {
    return this.runManagedOperation((sdk) => sdk.verifyBundleASC(params));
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
    return this.runManagedOperation((sdk) =>
      sdk.verifyExtractedBundle(appVersion, bundleVersion, signature),
    );
  }

  installBundle(params: IUpdateOperationParams) {
    return this.runManagedOperation((sdk) => sdk.installBundle(params));
  }

  clearDownload() {
    return this.runClearBarrier((sdk) => sdk.clearDownload());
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
    return this.runClearBarrier((sdk) => sdk.clearBundle());
  }

  resetToBuiltInBundle() {
    return this.withUpdateError(() => this.bundleUpdate.resetToBuiltInBundle());
  }

  clearAllJSBundleData() {
    return this.runClearBarrier((sdk) => sdk.clearAllJSBundleData());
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
