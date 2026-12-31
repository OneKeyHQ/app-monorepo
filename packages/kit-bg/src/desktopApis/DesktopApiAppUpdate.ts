// cspell:words HKCU HKLM LOCALAPPDATA
import { execFileSync, spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';

import { stripSensitiveHeaders } from '@onekeyfe/react-native-range-downloader/node';
import { BrowserWindow, app, autoUpdater, dialog, shell } from 'electron';
import logger from 'electron-log/main';
import { readCleartextMessage, readKey } from 'openpgp';
import semver from 'semver';

import { ipcMessageKeys } from '@onekeyhq/desktop/app/config';
import { PUBLIC_KEY } from '@onekeyhq/desktop/app/constant/gpg';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { ElectronTranslations, i18nText } from '@onekeyhq/desktop/app/i18n';
import { getDesktopPlatformInfo } from '@onekeyhq/desktop/app/libs/desktopPlatformInfo';
import * as store from '@onekeyhq/desktop/app/libs/store';
import type {
  IInstallUpdateParams,
  IVerifyUpdateParams,
} from '@onekeyhq/desktop/app/preload';
import {
  clearWindowProgressBar,
  updateWindowProgressBar,
} from '@onekeyhq/desktop/app/windowProgressBar';
import {
  EDesktopUpdateArch,
  isAllowedDesktopUpdateUrl,
  matchesLinuxAppImageArch,
  parseDesktopUpdateArch,
} from '@onekeyhq/shared/src/appUpdate/type';
import {
  EUpdateErrorCode,
  createUpdateError,
  getUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import type { TUpdateErrorStep } from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import {
  EAppUpdatePackageAvailabilityStatus,
  type IAppUpdatePackageAvailability,
  type IUpdateDownloadedEvent,
  type IUpdateProgressUpdate,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/type';
import { withCustomUAHeaders } from '@onekeyhq/shared/src/request/customUA';

import { getDownloadedFileAvailability } from './appUpdatePackageAvailability';
import { requestUpdateUrl } from './electronUpdateRequest';
import { classifyNodeError, downloadNodeFile } from './nodeDownload';

import type { IDesktopApi } from './base/types';

function wrapAppUpdateOperationError(error: unknown, step: TUpdateErrorStep) {
  const directError = getUpdateError(error, step);
  if (directError.code !== EUpdateErrorCode.unknown) {
    return createUpdateError(directError);
  }
  return createUpdateError(getUpdateError(classifyNodeError(error), step));
}

export type { IUpdateProgressUpdate } from '@onekeyhq/shared/src/modules3rdParty/auto-update/type';

export interface IDesktopDownloadPackageParams {
  downloadUrl: string;
  latestVersion: string;
  fileSize?: number;
  sha256?: string;
  sha512?: string;
  headers?: Record<string, string>;
}

interface IArtifact {
  version: string;
  url: string;
  sha256?: string;
  sha512?: string;
  size?: number;
  platform: NodeJS.Platform;
  arch: string;
  fileName: string;
}

interface ICacheRecord extends IArtifact {
  downloadedFile: string;
}

interface IAppImageHandoff {
  current: string;
  destination: string;
  backup?: string;
  version: string;
  buildNumber: string;
}

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const isLinux = process.platform === 'linux';
const desktopChannel = getDesktopPlatformInfo().channel;
const isAppImage = isLinux && desktopChannel === 'appImage';
const isStoreVersion =
  Boolean(process.mas) ||
  Boolean(
    isLinux && (desktopChannel === 'snap' || desktopChannel === 'flatpak'),
  ) ||
  Boolean(isWin && process.env.DESK_CHANNEL === 'ms-store');
// electron-builder derives APP_GUID from appId `so.onekey.wallet.desktop`.
const WINDOWS_INSTALL_REGISTRY_KEY =
  'Software\\c63242f1-2b62-5725-b853-31b79889ccf8';

function getWindowsInstallScope(): 'currentUser' | 'allUsers' | 'unknown' {
  if (!isWin) return 'unknown';
  const installedAt = path.win32
    .normalize(path.dirname(process.execPath))
    .replace(/[\\/]+$/, '')
    .toLowerCase();
  const matchesInstallLocation = (hive: 'HKCU' | 'HKLM'): boolean => {
    try {
      const output = execFileSync(
        'reg.exe',
        [
          'query',
          `${hive}\\${WINDOWS_INSTALL_REGISTRY_KEY}`,
          '/v',
          'InstallLocation',
        ],
        { encoding: 'utf8', windowsHide: true },
      );
      const location =
        /^\s*InstallLocation\s+REG_(?:SZ|EXPAND_SZ)\s+(.+?)\s*$/im.exec(
          output,
        )?.[1];
      return Boolean(
        location &&
        path.win32
          .normalize(location)
          .replace(/[\\/]+$/, '')
          .toLowerCase() === installedAt,
      );
    } catch {
      return false;
    }
  };
  const currentUser = matchesInstallLocation('HKCU');
  const allUsers = matchesInstallLocation('HKLM');
  if (currentUser === allUsers) return 'unknown';
  return currentUser ? 'currentUser' : 'allUsers';
}
const MAX_ASC_BYTES = 2 * 1024 * 1024;
const METADATA_STALL_MS = 30_000;
const SHA256_HEX_RE = /^[a-fA-F0-9]{64}$/;
const SHA512_BASE64_RE = /^[A-Za-z0-9+/]{86}==$/;

function assertMacInstallLocation() {
  const appBundle = fs.realpathSync(
    path.resolve(path.dirname(process.execPath), '..', '..'),
  );
  if (path.dirname(appBundle) !== '/Applications') {
    throw createUpdateError({
      code: EUpdateErrorCode.installLocation,
      step: 'install',
    });
  }
}

function requestAllowedUpdateUrl(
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

function getArtifactChecksumKey(
  artifact: Pick<IArtifact, 'sha256' | 'sha512'>,
): string {
  return `${artifact.sha512 ?? ''}:${artifact.sha256 ?? ''}`;
}

function getExpectedInstallerExtension(): string {
  if (isMac) return '.zip';
  if (isWin) return '.exe';
  return '.AppImage';
}

function resolveDirectArtifact(
  params: IDesktopDownloadPackageParams,
  arch: string,
): IArtifact {
  const latestVersion =
    typeof params?.latestVersion === 'string'
      ? params.latestVersion.trim()
      : '';
  const rawUrl =
    typeof params?.downloadUrl === 'string' ? params.downloadUrl.trim() : '';
  const rawSha256 =
    typeof params?.sha256 === 'string' ? params.sha256.trim() : '';
  const rawSha512 =
    typeof params?.sha512 === 'string' ? params.sha512.trim() : '';

  if (
    !latestVersion ||
    !semver.valid(latestVersion) ||
    !semver.gt(latestVersion, app.getVersion())
  ) {
    throw createUpdateError({
      code: EUpdateErrorCode.invalidArgument,
      step: 'download',
    });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw createUpdateError({
      code: EUpdateErrorCode.invalidArgument,
      step: 'download',
    });
  }
  if (!isAllowedDesktopUpdateUrl(parsedUrl)) {
    throw createUpdateError({
      code: EUpdateErrorCode.securityRejected,
      step: 'download',
    });
  }

  const extension = getExpectedInstallerExtension();
  if (!parsedUrl.pathname.endsWith(extension)) {
    throw createUpdateError({
      code: EUpdateErrorCode.incompatible,
      step: 'download',
    });
  }

  const rawFileName = path.basename(parsedUrl.pathname);
  let fileName = rawFileName;
  try {
    fileName = decodeURIComponent(rawFileName);
  } catch {
    fileName = rawFileName;
  }
  if (
    !fileName ||
    fileName === '.' ||
    fileName === '..' ||
    path.basename(fileName) !== fileName
  ) {
    throw createUpdateError({
      code: EUpdateErrorCode.invalidArgument,
      step: 'download',
    });
  }
  if (
    !fileName.includes(latestVersion) ||
    (isLinux && !matchesLinuxAppImageArch(fileName, arch))
  ) {
    throw createUpdateError({
      code: EUpdateErrorCode.incompatible,
      step: 'download',
    });
  }

  if (rawSha256 && !SHA256_HEX_RE.test(rawSha256)) {
    throw createUpdateError({
      code: EUpdateErrorCode.integrityFailed,
      step: 'download',
    });
  }
  if (rawSha512 && !SHA512_BASE64_RE.test(rawSha512)) {
    throw createUpdateError({
      code: EUpdateErrorCode.integrityFailed,
      step: 'download',
    });
  }
  if (!rawSha256 && !rawSha512) {
    throw createUpdateError({
      code: EUpdateErrorCode.integrityFailed,
      step: 'download',
    });
  }

  let size: number | undefined;
  if (params.fileSize !== undefined && params.fileSize !== 0) {
    if (!Number.isSafeInteger(params.fileSize) || params.fileSize <= 0) {
      throw createUpdateError({
        code: EUpdateErrorCode.invalidArgument,
        step: 'download',
      });
    }
    size = params.fileSize;
  }

  return {
    version: latestVersion,
    url: parsedUrl.toString(),
    sha256: rawSha256 ? rawSha256.toLowerCase() : undefined,
    sha512: rawSha512 || undefined,
    size,
    platform: process.platform,
    arch,
    fileName,
  };
}

async function requestText(
  inputUrl: string,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<{ text: string; url: string }> {
  const { response, url } = await requestAllowedUpdateUrl(
    inputUrl,
    headers,
    signal,
    METADATA_STALL_MS,
  ).catch((error: unknown) => {
    if (signal?.aborted) {
      throw createUpdateError({
        code: EUpdateErrorCode.cancelled,
        step: 'download',
      });
    }
    throw classifyNodeError(error);
  });
  if (response.statusCode !== 200) {
    response.destroy();
    throw createUpdateError({
      code: EUpdateErrorCode.httpError,
      step: 'download',
      httpStatus: response.statusCode,
    });
  }
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of response) {
    const bytes = chunk as Buffer;
    length += bytes.length;
    if (length > MAX_ASC_BYTES) {
      response.destroy();
      throw createUpdateError({
        code: EUpdateErrorCode.securityRejected,
        step: 'download',
      });
    }
    chunks.push(bytes);
  }
  return { text: Buffer.concat(chunks).toString('utf8'), url };
}

async function hashFile(
  filePath: string,
  algorithm: 'sha256' | 'sha512',
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash(algorithm);
    const stream = fs.createReadStream(filePath);
    stream.once('error', reject);
    stream.on('data', (chunk) => {
      hash.update(chunk);
    });
    stream.once('end', () =>
      resolve(hash.digest(algorithm === 'sha512' ? 'base64' : 'hex')),
    );
  });
}

/**
 * Desktop app-shell updater, running in the Electron main process.
 *
 * Aligns with the Android APK update flow: `/utility/v1/app-update` returns
 * the platform/architecture-specific installer `downloadUrl`, `fileSize`, and
 * `sha512` (or `sha256`) directly, so the main process downloads and verifies
 * the installer without fetching or parsing an Electron YAML feed.
 */
class DesktopApiAppUpdate {
  desktopApi: IDesktopApi;

  isDownloading = false;

  downloadedEvent: IUpdateDownloadedEvent;

  private activeArtifact?: IArtifact;

  private activeController?: AbortController;

  private activeDownload?: Promise<IUpdateDownloadedEvent>;

  private metadataControllers = new Set<AbortController>();

  private metadataRequests = new Set<Promise<{ text: string; url: string }>>();

  private metadataGeneration = 0;

  private cacheClear?: { promise: Promise<void>; cancelIncoming: boolean };

  private macFeedServer?: http.Server;

  private macStagedIdentity?: {
    latestVersion: string;
    downloadUrl: string;
    checksumKey: string;
  };

  private macInstallInProgress = false;

  private appImageInstallInProgress = false;

  private installInProgress = false;

  private quitInstallParams?: IInstallUpdateParams;

  private quitInstallGeneration = 0;

  private preparingQuitInstall?: Pick<
    IInstallUpdateParams,
    'latestVersion' | 'downloadUrl'
  >;

  private installHandoffStarted = false;

  private lastVerifiedFile?: {
    filePath: string;
    size: number;
    mtimeMs: number;
    checksumKey: string;
  };

  private isSkipGPGAllowed(skip?: boolean): boolean {
    return (
      process.env.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION === 'true' && Boolean(skip)
    );
  }

  constructor({ desktopApi }: { desktopApi: IDesktopApi }) {
    this.desktopApi = desktopApi;
    if (isMac) {
      autoUpdater.on?.('error', (error: unknown) => {
        logger.warn('auto-updater', 'Native autoUpdater error:', error);
      });
    }
    if (isAppImage) this.reconcileAppImageHandoff();
  }

  private isRunningUnderRosetta(): boolean {
    return isMac && app.runningUnderARM64Translation;
  }

  private getRuntimeArchSync(): string {
    return this.isRunningUnderRosetta()
      ? EDesktopUpdateArch.Arm64
      : process.arch;
  }

  async getRuntimeArch(): Promise<EDesktopUpdateArch> {
    return this.isRunningUnderRosetta()
      ? EDesktopUpdateArch.Universal
      : (parseDesktopUpdateArch(process.arch) ?? EDesktopUpdateArch.Universal);
  }

  private getMainWindow(): BrowserWindow | undefined {
    return globalThis.$desktopMainAppFunctions?.getSafelyMainWindow?.();
  }

  private getCacheDir(): string {
    return path.join(app.getPath('userData'), 'app-shell-updater');
  }

  private getRecordPath(): string {
    return path.join(this.getCacheDir(), 'package.json');
  }

  private getAppImageHandoffPath(): string {
    return path.join(this.getCacheDir(), 'appimage-handoff.json');
  }

  private readValidatedAppImageHandoff(marker: string): IAppImageHandoff {
    const handoff = JSON.parse(
      fs.readFileSync(marker, 'utf8'),
    ) as IAppImageHandoff;
    if (
      !path.isAbsolute(handoff.current) ||
      !path.isAbsolute(handoff.destination) ||
      (handoff.backup && !path.isAbsolute(handoff.backup)) ||
      !semver.valid(handoff.version) ||
      path.dirname(handoff.current) !== path.dirname(handoff.destination) ||
      (handoff.backup !== undefined &&
        (!handoff.backup.startsWith(handoff.destination) ||
          !/^\.[0-9a-f]{16}\.old$/.test(
            handoff.backup.slice(handoff.destination.length),
          ))) ||
      (handoff.destination === handoff.current && !handoff.backup)
    ) {
      throw createUpdateError({
        code: EUpdateErrorCode.installFailed,
        step: 'install',
      });
    }
    return handoff;
  }

  private reconcileAppImageHandoff(): void {
    const marker = this.getAppImageHandoffPath();
    if (!fs.existsSync(marker)) return;
    try {
      const handoff = this.readValidatedAppImageHandoff(marker);
      if (
        app.getVersion() === handoff.version &&
        process.env.APPIMAGE === handoff.destination
      ) {
        store.setUpdateBuildNumber(handoff.buildNumber);
        if (handoff.destination !== handoff.current) {
          fs.rmSync(handoff.current, { force: true });
        }
        if (handoff.backup) {
          fs.rmSync(handoff.backup, { force: true });
        }
      } else if (
        process.env.APPIMAGE === handoff.current ||
        process.env.APPIMAGE === handoff.backup
      ) {
        if (handoff.backup && fs.existsSync(handoff.backup)) {
          fs.renameSync(handoff.backup, handoff.destination);
        } else if (handoff.destination !== handoff.current) {
          fs.rmSync(handoff.destination, { force: true });
        }
      } else if (process.env.APPIMAGE === handoff.destination) {
        // Stale handoff marker from a mismatched version must be cleared so
        // future AppImage installs are not permanently blocked (V8).
        fs.rmSync(marker, { force: true });
        return;
      } else {
        return;
      }
      fs.rmSync(marker, { force: true });
    } catch (error) {
      logger.warn('auto-updater', 'AppImage handoff recovery failed', error);
    }
  }

  private getTargetPath(artifact: IArtifact): string {
    return path.join(this.getCacheDir(), artifact.fileName);
  }

  private cleanupStaleInstallers(keepFileName: string): void {
    const cacheDir = this.getCacheDir();
    if (!fs.existsSync(cacheDir)) return;
    const keep = new Set([
      keepFileName,
      `${keepFileName}.partial`,
      `${keepFileName}.partial.progress.json`,
      'package.json',
      'appimage-handoff.json',
    ]);
    try {
      for (const entry of fs.readdirSync(cacheDir)) {
        if (!keep.has(entry)) {
          fs.rmSync(path.join(cacheDir, entry), {
            recursive: true,
            force: true,
          });
        }
      }
    } catch (error) {
      logger.warn('auto-updater', 'Stale installer cleanup failed', error);
    }
  }

  private readRecord(): ICacheRecord | undefined {
    try {
      const record = JSON.parse(
        fs.readFileSync(this.getRecordPath(), 'utf8'),
      ) as ICacheRecord;
      const hasValidSha256 =
        typeof record.sha256 === 'string' && SHA256_HEX_RE.test(record.sha256);
      const hasValidSha512 =
        typeof record.sha512 === 'string' &&
        SHA512_BASE64_RE.test(record.sha512);
      if (
        path.basename(record.fileName) !== record.fileName ||
        record.platform !== process.platform ||
        record.arch !== this.getRuntimeArchSync() ||
        (isLinux && !matchesLinuxAppImageArch(record.fileName, record.arch)) ||
        record.downloadedFile !== this.getTargetPath(record) ||
        !semver.valid(record.version) ||
        !semver.gt(record.version, app.getVersion()) ||
        (record.sha256 !== undefined && !hasValidSha256) ||
        (record.sha512 !== undefined && !hasValidSha512) ||
        (!hasValidSha256 && !hasValidSha512) ||
        !isAllowedDesktopUpdateUrl(new URL(record.url))
      ) {
        return undefined;
      }
      return {
        ...record,
        sha256: hasValidSha256 ? record.sha256!.toLowerCase() : undefined,
        sha512: hasValidSha512 ? record.sha512 : undefined,
      };
    } catch {
      return undefined;
    }
  }

  private writeRecord(record: ICacheRecord): void {
    fs.mkdirSync(this.getCacheDir(), { recursive: true });
    const temp = `${this.getRecordPath()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(record), { mode: 0o600 });
    fs.renameSync(temp, this.getRecordPath());
  }

  private async verifiedRecord(
    identity?: IVerifyUpdateParams,
  ): Promise<ICacheRecord | undefined> {
    const record = this.readRecord();
    if (
      !record ||
      (identity &&
        (identity.latestVersion !== record.version ||
          identity.downloadUrl !== record.url))
    ) {
      return undefined;
    }
    const availability = getDownloadedFileAvailability(record.downloadedFile);
    if (availability.status !== EAppUpdatePackageAvailabilityStatus.available) {
      return undefined;
    }
    const stat = fs.statSync(record.downloadedFile);
    if (record.size && stat.size !== record.size) {
      return undefined;
    }
    const expectedChecksumKey = getArtifactChecksumKey(record);
    if (
      this.lastVerifiedFile &&
      this.lastVerifiedFile.filePath === record.downloadedFile &&
      this.lastVerifiedFile.size === stat.size &&
      this.lastVerifiedFile.mtimeMs === stat.mtimeMs &&
      this.lastVerifiedFile.checksumKey === expectedChecksumKey
    ) {
      return record;
    }
    if (record.sha512) {
      const actualSha512 = await hashFile(record.downloadedFile, 'sha512');
      if (actualSha512 !== record.sha512) {
        return undefined;
      }
    }
    if (record.sha256) {
      const actualSha256 = await hashFile(record.downloadedFile, 'sha256');
      if (actualSha256 !== record.sha256) {
        return undefined;
      }
    }
    this.lastVerifiedFile = {
      filePath: record.downloadedFile,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      checksumKey: expectedChecksumKey,
    };
    return record;
  }

  private async assertVerifiedRecord(
    identity: IVerifyUpdateParams,
  ): Promise<ICacheRecord> {
    const record = await this.verifiedRecord(identity);
    if (!record) {
      throw createUpdateError({
        code: EUpdateErrorCode.packageMissing,
        step: 'verifyPackage',
      });
    }
    return record;
  }

  private async requestMetadata(
    url: string,
    headers: Record<string, string>,
  ): Promise<{ text: string; url: string }> {
    const controller = new AbortController();
    const request = requestText(url, headers, controller.signal);
    this.metadataControllers.add(controller);
    this.metadataRequests.add(request);
    try {
      return await request;
    } finally {
      this.metadataControllers.delete(controller);
      this.metadataRequests.delete(request);
    }
  }

  async isDownloadingPackage(): Promise<boolean> {
    return this.isDownloading;
  }

  async checkDownloadedFileExists(
    identity: IVerifyUpdateParams,
  ): Promise<boolean> {
    return Boolean(await this.verifiedRecord(identity));
  }

  async getDownloadedFileAvailability(
    identity?: IVerifyUpdateParams & { checkInstallLocation?: boolean },
  ): Promise<IAppUpdatePackageAvailability> {
    try {
      if (isMac && identity?.checkInstallLocation) assertMacInstallLocation();
      return await this.getDownloadedFileAvailabilityInternal(identity);
    } catch (error) {
      throw wrapAppUpdateOperationError(error, 'install');
    }
  }

  private async getDownloadedFileAvailabilityInternal(
    identity?: IVerifyUpdateParams,
  ): Promise<IAppUpdatePackageAvailability> {
    if (!identity?.latestVersion || !identity.downloadUrl) {
      return { status: EAppUpdatePackageAvailabilityStatus.missing };
    }
    const record = this.readRecord();
    if (
      !record ||
      record.version !== identity.latestVersion ||
      record.url !== identity.downloadUrl
    ) {
      return { status: EAppUpdatePackageAvailabilityStatus.notPrepared };
    }
    const availability = getDownloadedFileAvailability(record.downloadedFile);
    if (availability.status !== EAppUpdatePackageAvailabilityStatus.available) {
      return availability;
    }
    return (await this.verifiedRecord(identity))
      ? availability
      : { status: EAppUpdatePackageAvailabilityStatus.notPrepared };
  }

  async clearUpdateCache(options?: {
    cancelIncoming?: boolean;
  }): Promise<void> {
    const cancelIncoming = !!options?.cancelIncoming;
    if (this.installInProgress || this.macStagedIdentity) {
      throw createUpdateError({
        code: EUpdateErrorCode.installFailed,
        step: 'cleanup',
      });
    }
    this.quitInstallParams = undefined;
    this.preparingQuitInstall = undefined;
    this.quitInstallGeneration += 1;
    if (this.cacheClear) {
      if (cancelIncoming) this.cacheClear.cancelIncoming = true;
      try {
        return await this.cacheClear.promise;
      } catch (error) {
        throw wrapAppUpdateOperationError(error, 'cleanup');
      }
    }
    const promise = (async () => {
      this.activeController?.abort();
      this.metadataGeneration += 1;
      this.metadataControllers.forEach((controller) => controller.abort());
      await Promise.allSettled(this.metadataRequests);
      try {
        await this.activeDownload;
      } catch {
        // The cancelled transfer leaves its partial file for normal resume.
      }
      this.macFeedServer?.close();
      this.macFeedServer = undefined;
      this.macStagedIdentity = undefined;
      this.downloadedEvent = undefined;
      this.activeArtifact = undefined;
      this.lastVerifiedFile = undefined;
      this.isDownloading = false;
      store.clearASCFile();
      fs.rmSync(this.getCacheDir(), { recursive: true, force: true });
      try {
        const homeDir = app.getPath('home');
        let legacyBaseCacheDir =
          process.env.XDG_CACHE_HOME || path.join(homeDir, '.cache');
        if (isMac) {
          legacyBaseCacheDir = path.join(homeDir, 'Library', 'Caches');
        } else if (isWin) {
          legacyBaseCacheDir =
            process.env.LOCALAPPDATA || app.getPath('userData');
        }
        fs.rmSync(path.join(legacyBaseCacheDir, '@onekeyhqdesktop-updater'), {
          recursive: true,
          force: true,
        });
      } catch {
        // Ignore if legacy cache path is unavailable.
      }
    })();
    this.cacheClear = { promise, cancelIncoming };
    try {
      await promise;
    } catch (error) {
      throw wrapAppUpdateOperationError(error, 'cleanup');
    } finally {
      this.cacheClear = undefined;
    }
  }

  // Routine cleanup may queue a fresh download. Settings withdraws the
  // current transfer, including already queued calls waiting on that cleanup.
  private async waitForCacheClear(step: 'download' | 'downloadASC') {
    const clearing = this.cacheClear;
    if (!clearing) return;
    if (!clearing.cancelIncoming) await clearing.promise;
    if (clearing.cancelIncoming) {
      throw createUpdateError({ code: EUpdateErrorCode.cancelled, step });
    }
  }

  private emitProgress(progress: IUpdateProgressUpdate): void {
    this.getMainWindow()?.webContents.send(
      ipcMessageKeys.UPDATE_DOWNLOADING,
      progress,
    );
    updateWindowProgressBar(this.getMainWindow(), progress.percent / 100);
  }

  private emitDownloaded(record: ICacheRecord): IUpdateDownloadedEvent {
    this.downloadedEvent = {
      latestVersion: record.version,
      downloadUrl: record.url,
      ...(record.sha256 ? { sha256: record.sha256 } : {}),
      ...(record.sha512 ? { sha512: record.sha512 } : {}),
    };
    this.emitDownloadedFromEvent();
    return this.downloadedEvent;
  }

  private emitDownloadedFromEvent(): void {
    if (!this.downloadedEvent) return;
    this.getMainWindow()?.webContents.send(
      ipcMessageKeys.UPDATE_DOWNLOADED,
      this.downloadedEvent,
    );
    clearWindowProgressBar(this.getMainWindow());
  }

  private emitError(error: unknown): void {
    const updateError = getUpdateError(classifyNodeError(error), 'download');
    if (updateError.code === EUpdateErrorCode.cancelled) return;
    const message = createUpdateError(updateError).message;
    logger.error('auto-updater', message);
    this.getMainWindow()?.webContents.send(ipcMessageKeys.UPDATE_ERROR, {
      message,
    });
    clearWindowProgressBar(this.getMainWindow());
  }

  async downloadPackage(
    params: IDesktopDownloadPackageParams,
  ): Promise<IUpdateDownloadedEvent | null> {
    try {
      return await this.downloadPackageInternal(params);
    } catch (error) {
      throw wrapAppUpdateOperationError(error, 'download');
    }
  }

  private async downloadPackageInternal(
    params: IDesktopDownloadPackageParams,
  ): Promise<IUpdateDownloadedEvent | null> {
    if (this.cacheClear) await this.waitForCacheClear('download');
    if (this.installInProgress) {
      throw createUpdateError({
        code: EUpdateErrorCode.installFailed,
        step: 'download',
      });
    }
    if (isStoreVersion) return null;
    const artifact = resolveDirectArtifact(params, this.getRuntimeArchSync());
    const artifactChecksumKey = getArtifactChecksumKey(artifact);
    if (this.isDownloading && this.activeDownload) {
      if (
        this.activeArtifact &&
        this.activeArtifact.version === artifact.version &&
        this.activeArtifact.url === artifact.url &&
        getArtifactChecksumKey(this.activeArtifact) === artifactChecksumKey
      ) {
        const result = await this.activeDownload;
        this.emitDownloadedFromEvent();
        return result;
      }
      throw createUpdateError({
        code: EUpdateErrorCode.invalidArgument,
        step: 'download',
      });
    }
    this.isDownloading = true;
    this.activeArtifact = artifact;
    this.downloadedEvent = undefined;
    this.activeController = new AbortController();
    const run = async (): Promise<IUpdateDownloadedEvent> => {
      try {
        const headers = await withCustomUAHeaders(
          artifact.url,
          stripSensitiveHeaders(params.headers ?? {}),
        );
        let record = await this.verifiedRecord({
          latestVersion: artifact.version,
          downloadUrl: artifact.url,
        });
        if (!record || getArtifactChecksumKey(record) !== artifactChecksumKey) {
          const targetPath = this.getTargetPath(artifact);
          await downloadNodeFile({
            url: artifact.url,
            targetPath,
            identity: `${artifact.version}:${artifact.platform}:${artifact.arch}:${artifact.fileName}:${artifactChecksumKey}`,
            headers,
            expectedSha256: artifact.sha256,
            expectedSha512: artifact.sha512,
            expectedBytes: artifact.size,
            transport: requestAllowedUpdateUrl,
            onProgress: (progress) => this.emitProgress(progress),
            signal: this.activeController?.signal,
          });
          const stat = fs.statSync(targetPath);
          this.lastVerifiedFile = {
            filePath: targetPath,
            size: stat.size,
            mtimeMs: stat.mtimeMs,
            checksumKey: artifactChecksumKey,
          };
          record = { ...artifact, downloadedFile: targetPath };
          this.writeRecord(record);
          this.cleanupStaleInstallers(artifact.fileName);
        }
        return this.emitDownloaded(record);
      } catch (error) {
        this.emitError(error);
        throw createUpdateError(
          getUpdateError(classifyNodeError(error), 'download'),
        );
      } finally {
        this.isDownloading = false;
        this.activeArtifact = undefined;
        this.activeController = undefined;
      }
    };
    this.activeDownload = run();
    try {
      return await this.activeDownload;
    } finally {
      this.activeDownload = undefined;
    }
  }

  private async stageMacUpdate(record: ICacheRecord): Promise<void> {
    const identity = {
      latestVersion: record.version,
      downloadUrl: record.url,
      checksumKey: getArtifactChecksumKey(record),
    };
    const staged = this.macStagedIdentity;
    if (
      staged?.latestVersion === identity.latestVersion &&
      staged.downloadUrl === identity.downloadUrl &&
      staged.checksumKey === identity.checksumKey
    )
      return;
    this.macFeedServer?.close();
    const user = 'autoupdater';
    const pass = crypto.randomBytes(48).toString('base64url');
    const credential = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
    const fileToken = `${crypto.randomBytes(32).toString('hex')}.zip`;
    const server = http.createServer((request, response) => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      if (request.url === '/') {
        if (request.headers.authorization !== credential) {
          response.writeHead(401).end();
          return;
        }
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(
          JSON.stringify({ url: `http://127.0.0.1:${port}/${fileToken}` }),
        );
        return;
      }
      // Electron 43 Squirrel.Mac does not forward feed headers to ZIP requests.
      // The random path is the loopback ZIP request's bearer credential.
      if (request.url !== `/${fileToken}`) {
        response.writeHead(404).end();
        return;
      }
      let size: number;
      try {
        size = fs.statSync(record.downloadedFile).size;
      } catch {
        response.writeHead(404).end();
        return;
      }
      const stream = fs.createReadStream(record.downloadedFile);
      stream.once('error', () => response.destroy());
      response.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': size,
      });
      stream.pipe(response);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    this.macFeedServer = server;
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw createUpdateError({
        code: EUpdateErrorCode.installFailed,
        step: 'install',
      });
    }
    try {
      await new Promise<void>((resolve, reject) => {
        const timer: { id?: ReturnType<typeof setTimeout> } = {};
        let onDownloaded = () => {};
        let onError = (_error: Error) => {};
        const cleanup = () => {
          clearTimeout(timer.id);
          autoUpdater.removeListener('update-downloaded', onDownloaded);
          autoUpdater.removeListener('error', onError);
          server.close();
          if (this.macFeedServer === server) {
            this.macFeedServer = undefined;
          }
        };
        onDownloaded = () => {
          cleanup();
          resolve();
        };
        onError = (error: Error) => {
          cleanup();
          reject(error);
        };
        timer.id = setTimeout(() => {
          cleanup();
          reject(
            createUpdateError({
              code: EUpdateErrorCode.timeout,
              step: 'install',
            }),
          );
        }, 120_000);
        autoUpdater.once('update-downloaded', onDownloaded);
        autoUpdater.once('error', onError);
        autoUpdater.setFeedURL({
          url: `http://127.0.0.1:${address.port}`,
          headers: { Authorization: credential, 'Cache-Control': 'no-cache' },
        });
        try {
          autoUpdater.checkForUpdates();
        } catch (error) {
          cleanup();
          reject(error);
        }
      });
      this.macStagedIdentity = identity;
    } catch (error) {
      server.close();
      this.macFeedServer = undefined;
      throw error;
    }
  }

  async downloadASC(params: IInstallUpdateParams): Promise<boolean> {
    try {
      return await this.downloadASCInternal(params);
    } catch (error) {
      throw wrapAppUpdateOperationError(error, 'downloadASC');
    }
  }

  private async downloadASCInternal(
    params: IInstallUpdateParams,
  ): Promise<boolean> {
    if (this.cacheClear) await this.waitForCacheClear('downloadASC');
    if (this.installInProgress) {
      throw createUpdateError({
        code: EUpdateErrorCode.installFailed,
        step: 'downloadASC',
      });
    }
    const metadataGeneration = this.metadataGeneration;
    const record = await this.assertVerifiedRecord(params);
    if (this.isSkipGPGAllowed(params.skipGPGVerification)) return true;
    const ascUrl = new URL(record.url);
    ascUrl.pathname += '.SHA256SUMS.asc';
    const headers = await withCustomUAHeaders(ascUrl.toString(), {});
    if (metadataGeneration !== this.metadataGeneration) {
      throw createUpdateError({
        code: EUpdateErrorCode.cancelled,
        step: 'downloadASC',
      });
    }
    const { text } = await this.requestMetadata(ascUrl.toString(), headers);
    if (metadataGeneration !== this.metadataGeneration) {
      throw createUpdateError({
        code: EUpdateErrorCode.cancelled,
        step: 'downloadASC',
      });
    }
    if (!text) return false;
    store.setASCFile(text);
    return true;
  }

  async getSha256(expectedFileName?: string): Promise<string> {
    const asc = store.getASCFile();
    if (!asc) return '';
    try {
      const message = await readCleartextMessage({ cleartextMessage: asc });
      const key = await readKey({ armoredKey: PUBLIC_KEY });
      const signatures = await message.verify([key]);
      const valid = Boolean(signatures[0]) && (await signatures[0].verified);
      if (!valid) {
        throw createUpdateError({
          code: EUpdateErrorCode.integrityFailed,
          step: 'verifyASC',
        });
      }
      const lines = message
        .getText()
        .trim()
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      let checksum = '';
      if (expectedFileName) {
        for (const line of lines) {
          const tokens = line.split(/\s+/);
          if (tokens.length >= 2) {
            const signedName = path.basename(tokens[1].replace(/^\*/, ''));
            if (signedName === expectedFileName) {
              checksum = tokens[0];
              break;
            }
          }
        }
      } else {
        checksum = lines[0]?.split(/\s+/)[0] ?? '';
      }
      return /^[a-fA-F0-9]{64}$/.test(checksum) ? checksum.toLowerCase() : '';
    } catch {
      throw createUpdateError({
        code: EUpdateErrorCode.integrityFailed,
        step: 'verifyASC',
      });
    }
  }

  async verifyASC(params?: IInstallUpdateParams): Promise<boolean> {
    try {
      if (!params) return false;
      const record = await this.verifiedRecord(params);
      if (!record) return false;
      if (this.isSkipGPGAllowed(params.skipGPGVerification)) return true;
      return Boolean(await this.getSha256(record.fileName));
    } catch (error) {
      throw wrapAppUpdateOperationError(error, 'verifyASC');
    }
  }

  private async verifySha256(
    downloadedFile: string,
    sha256: string,
  ): Promise<boolean> {
    const expected = sha256.toLowerCase();
    const actual = await hashFile(downloadedFile, 'sha256');
    return actual === expected;
  }

  async verifyFile(params: IInstallUpdateParams): Promise<boolean> {
    try {
      const record = await this.assertVerifiedRecord(params);
      if (this.isSkipGPGAllowed(params.skipGPGVerification)) return true;
      const sha256 = await this.getSha256(record.fileName);
      return Boolean(
        sha256 && (await this.verifySha256(record.downloadedFile, sha256)),
      );
    } catch (error) {
      throw wrapAppUpdateOperationError(error, 'verifyPackage');
    }
  }

  async verifyPackage(params: IInstallUpdateParams): Promise<boolean> {
    return this.verifyFile(params);
  }

  private async getInstallRecord(
    params: IInstallUpdateParams,
  ): Promise<ICacheRecord> {
    const record = await this.assertVerifiedRecord(params);
    if (
      !params.latestVersion ||
      params.latestVersion !== record.version ||
      params.downloadUrl !== record.url
    ) {
      throw createUpdateError({
        code: EUpdateErrorCode.packageMissing,
        step: 'install',
      });
    }
    if (!(await this.verifyFile(params))) {
      throw createUpdateError({
        code: EUpdateErrorCode.integrityFailed,
        step: 'install',
      });
    }
    return record;
  }

  private async launchWindowsInstaller(
    record: ICacheRecord,
    restart: boolean,
  ): Promise<void> {
    const scope = getWindowsInstallScope();
    const args = ['/S', '--updated'];
    if (scope === 'currentUser') args.push('/currentuser');
    if (scope === 'allUsers') args.push('/allusers');
    if (restart) args.push('--force-run');
    const start = (
      file: string,
      argv: string[],
      waitForExit = false,
    ): Promise<void> =>
      new Promise<void>((resolve, reject) => {
        const child = spawn(file, argv, {
          cwd: path.dirname(file),
          detached: true,
          stdio: 'ignore',
        });
        child.once('error', reject);
        if (waitForExit) {
          child.once('exit', (code) => {
            if (code === 0) resolve();
            else
              reject(
                createUpdateError({
                  code:
                    code === 1223 || code === 2
                      ? EUpdateErrorCode.cancelled
                      : EUpdateErrorCode.installFailed,
                  step: 'install',
                }),
              );
          });
        } else {
          child.once('spawn', () => {
            child.unref();
            resolve();
          });
        }
      });
    const elevate = () =>
      start(
        path.join(process.resourcesPath, 'elevate.exe'),
        [record.downloadedFile, ...args],
        true,
      );
    if (scope !== 'currentUser') {
      if (!restart) {
        throw createUpdateError({
          code: EUpdateErrorCode.installFailed,
          step: 'install',
        });
      }
      await elevate();
      return;
    }
    try {
      await start(record.downloadedFile, args);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EACCES' && code !== 'UNKNOWN') throw error;
      if (!restart) throw error;
      await elevate();
    }
  }

  private commitWindowsHandoff(buildNumber: string): void {
    // The installer already owns the package, even if bookkeeping fails.
    this.installHandoffStarted = true;
    this.quitInstallParams = undefined;
    try {
      store.setUpdateBuildNumber(buildNumber);
    } catch {
      logger.warn('auto-updater', 'Failed to record update build number');
    }
  }

  private canAutoInstallAppImage(): boolean {
    const current = process.env.APPIMAGE;
    if (!current || !path.isAbsolute(current)) return false;
    try {
      const stat = fs.statSync(current);
      fs.accessSync(current, fs.constants.W_OK);
      fs.accessSync(path.dirname(current), fs.constants.W_OK);
      return stat.isFile();
    } catch {
      return false;
    }
  }

  private async installAppImage(
    record: ICacheRecord,
    buildNumber: string,
    restart = true,
  ): Promise<boolean | 'ManualRequired'> {
    const current = process.env.APPIMAGE;
    if (!this.canAutoInstallAppImage() || !current) {
      await this.manualInstallPackageInternal({
        buildNumber: '',
        downloadUrl: record.url,
        latestVersion: record.version,
      });
      return 'ManualRequired';
    }
    const oldName = path.basename(current);
    const destination =
      !restart || oldName === record.fileName || !/\d+\.\d+\.\d+/.test(oldName)
        ? current
        : path.join(path.dirname(current), record.fileName);
    const nonce = crypto.randomBytes(8).toString('hex');
    const staging = path.join(
      path.dirname(destination),
      `.${record.fileName}.${nonce}.new`,
    );
    const backup = `${destination}.${nonce}.old`;
    let renamed = false;
    let handoffQueued = false;
    const marker = this.getAppImageHandoffPath();
    if (fs.existsSync(marker)) {
      const handoff = this.readValidatedAppImageHandoff(marker);
      if (
        current === handoff.current ||
        current === handoff.destination ||
        current === handoff.backup
      ) {
        throw createUpdateError({
          code: EUpdateErrorCode.installFailed,
          step: 'install',
        });
      }
      fs.rmSync(marker);
    }
    this.appImageInstallInProgress = true;
    try {
      await fs.promises.copyFile(
        record.downloadedFile,
        staging,
        fs.constants.COPYFILE_EXCL,
      );
      await fs.promises.chmod(staging, 0o755);
      if (fs.existsSync(destination)) {
        try {
          await fs.promises.link(destination, backup);
        } catch {
          await fs.promises.copyFile(destination, backup);
        }
      }
      const handoff: IAppImageHandoff = {
        current,
        destination,
        backup: fs.existsSync(backup) ? backup : undefined,
        version: record.version,
        buildNumber,
      };
      // Persist handoff marker atomically BEFORE swapping destination binary
      // so a crash immediately after rename is always recoverable (V8).
      fs.mkdirSync(this.getCacheDir(), { recursive: true });
      const markerTmp = `${marker}.tmp`;
      fs.writeFileSync(markerTmp, JSON.stringify(handoff), { mode: 0o600 });
      fs.renameSync(markerTmp, marker);
      await fs.promises.rename(staging, destination);
      renamed = true;
      if (restart) {
        app.relaunch({ execPath: destination, args: process.argv.slice(1) });
      }
      handoffQueued = true;
      if (restart) app.quit();
      this.installHandoffStarted = true;
      return true;
    } catch (error) {
      if (!handoffQueued) {
        fs.rmSync(marker, { force: true });
        if (renamed && fs.existsSync(backup)) {
          await fs.promises.rename(backup, destination);
        } else if (renamed) {
          await fs.promises.rm(destination, { force: true });
        } else {
          await fs.promises.rm(backup, { force: true });
        }
      }
      throw error;
    } finally {
      try {
        await fs.promises.rm(staging, { force: true });
      } catch (error) {
        logger.warn('auto-updater', 'AppImage temporary cleanup failed', error);
      }
      if (!handoffQueued) this.appImageInstallInProgress = false;
    }
  }

  async installPackage(
    params: IInstallUpdateParams,
  ): Promise<boolean | 'ManualRequired'> {
    if (this.installInProgress) return false;
    this.installInProgress = true;
    try {
      // Drain cache clearing/downloads before reading the package to install.
      if (this.cacheClear) await this.cacheClear.promise;
      await this.activeDownload;
      this.metadataGeneration += 1;
      this.metadataControllers.forEach((controller) => controller.abort());
      await Promise.allSettled(this.metadataRequests);
      return await this.installPackageLocked(params);
    } catch (error) {
      const directError = getUpdateError(error, 'install');
      const classified =
        directError.code === EUpdateErrorCode.unknown
          ? getUpdateError(classifyNodeError(error), 'install')
          : directError;
      throw createUpdateError({
        ...classified,
        code:
          classified.code === EUpdateErrorCode.unknown
            ? EUpdateErrorCode.installFailed
            : classified.code,
      });
    } finally {
      // A successful handoff remains locked until this process exits.
      if (!this.installHandoffStarted) this.installInProgress = false;
    }
  }

  async prepareMacInstall(params: IInstallUpdateParams): Promise<void> {
    if (!isMac || isStoreVersion) return;
    if (this.installInProgress) {
      throw createUpdateError({
        code: EUpdateErrorCode.installFailed,
        step: 'install',
      });
    }
    this.installInProgress = true;
    try {
      if (this.cacheClear) await this.cacheClear.promise;
      await this.activeDownload;
      this.metadataGeneration += 1;
      this.metadataControllers.forEach((controller) => controller.abort());
      await Promise.allSettled(this.metadataRequests);
      assertMacInstallLocation();
      await this.getInstallRecord(params);
    } catch (error) {
      throw wrapAppUpdateOperationError(error, 'install');
    } finally {
      this.installInProgress = false;
    }
  }

  async moveToApplicationsFolder(): Promise<boolean> {
    if (!isMac) return false;
    return app.moveToApplicationsFolder();
  }

  async prepareQuitInstall(
    params?: IInstallUpdateParams,
    expectedTarget?: Pick<
      IInstallUpdateParams,
      'latestVersion' | 'downloadUrl'
    >,
    options?: { forCacheClear?: boolean },
  ): Promise<void> {
    if (!params) {
      const matches = (
        target?: Pick<IInstallUpdateParams, 'latestVersion' | 'downloadUrl'>,
      ) =>
        target &&
        (!expectedTarget ||
          (target.latestVersion === expectedTarget.latestVersion &&
            target.downloadUrl === expectedTarget.downloadUrl));
      // Squirrel retains the staged update even if quitAndInstall throws.
      if (
        this.installInProgress ||
        (this.macStagedIdentity &&
          (options?.forCacheClear ||
            (expectedTarget && matches(this.macStagedIdentity))))
      ) {
        throw createUpdateError({
          code: EUpdateErrorCode.installFailed,
          step: 'install',
        });
      }
      if (matches(this.quitInstallParams)) this.quitInstallParams = undefined;
      if (matches(this.preparingQuitInstall)) {
        this.preparingQuitInstall = undefined;
        this.quitInstallGeneration += 1;
      }
      return;
    }
    this.quitInstallGeneration += 1;
    const generation = this.quitInstallGeneration;
    this.quitInstallParams = undefined;
    this.preparingQuitInstall = params;
    try {
      if (isStoreVersion) return;
      if (isMac) {
        // Squirrel has no revoke operation. Keep only the committed intent
        // until actual quit, where the package will be verified again.
        if (!this.installInProgress) this.quitInstallParams = params;
        return;
      }
      if (!isWin && !isAppImage) return;
      if (isWin) {
        if (getWindowsInstallScope() !== 'currentUser') return;
        try {
          fs.accessSync(path.dirname(process.execPath), fs.constants.W_OK);
        } catch {
          return;
        }
      } else if (!this.canAutoInstallAppImage()) {
        return;
      }
      await this.getInstallRecord(params);
      if (isAppImage && !this.canAutoInstallAppImage()) return;
      if (
        this.quitInstallGeneration === generation &&
        !this.installHandoffStarted
      )
        this.quitInstallParams = params;
    } catch (error) {
      throw wrapAppUpdateOperationError(error, 'install');
    } finally {
      if (this.quitInstallGeneration === generation)
        this.preparingQuitInstall = undefined;
    }
  }

  private async abortActiveDownloadForInstall(): Promise<void> {
    if (!this.isDownloading && !this.activeDownload) return;
    this.activeController?.abort();
    if (this.activeDownload) {
      await this.activeDownload.catch(() => undefined);
    }
  }

  hasPreparedQuitInstall(): boolean {
    return Boolean(this.quitInstallParams);
  }

  async installOnQuit(): Promise<boolean> {
    const params = this.quitInstallParams;
    this.quitInstallParams = undefined;
    if (!params || this.installInProgress) return false;
    this.installInProgress = true;
    try {
      await this.abortActiveDownloadForInstall();
      const record = await this.getInstallRecord(params);
      if (isMac) {
        assertMacInstallLocation();
        await this.stageMacUpdate(record);
        store.setUpdateBuildNumber(params.buildNumber);
        this.installHandoffStarted = true;
        return true;
      }
      if (isWin) {
        if (getWindowsInstallScope() !== 'currentUser') return false;
        fs.accessSync(path.dirname(process.execPath), fs.constants.W_OK);
        await this.launchWindowsInstaller(record, false);
        this.commitWindowsHandoff(params.buildNumber);
        return true;
      }
      if (isAppImage && this.canAutoInstallAppImage()) {
        return (
          (await this.installAppImage(record, params.buildNumber, false)) ===
          true
        );
      }
      return false;
    } catch (error) {
      logger.error('auto-updater', 'Prepared update on quit failed', error);
      return false;
    } finally {
      if (!this.installHandoffStarted) this.installInProgress = false;
    }
  }

  private async installPackageLocked(
    params: IInstallUpdateParams,
  ): Promise<boolean | 'ManualRequired'> {
    if (isStoreVersion) return false;
    if (
      isWin &&
      params.installSource === 'startup' &&
      getWindowsInstallScope() !== 'currentUser'
    ) {
      return false;
    }
    if (
      params.userInitiated !== true &&
      params.installSource !== 'quit' &&
      params.installSource !== 'startup'
    ) {
      const selection = await dialog.showMessageBox({
        type: 'question',
        buttons: [
          i18nText(ElectronTranslations.update_install_and_restart),
          i18nText(ElectronTranslations.global_later),
        ],
        defaultId: 0,
        message: i18nText(ElectronTranslations.update_new_update_downloaded),
      });
      if (selection.response !== 0) return false;
    }
    await this.abortActiveDownloadForInstall();
    const record = await this.getInstallRecord(params);
    if (isMac) {
      if (this.macInstallInProgress) return false;
      assertMacInstallLocation();
      this.macInstallInProgress = true;
      let staged = false;
      let mainWindow: BrowserWindow | undefined;
      let mainWindowClosed = false;
      let recoverAfterClose = false;
      let onMainWindowClosed: (() => void) | undefined;
      const windowAllClosedListeners = app.listeners('window-all-closed');
      const windowCloseListeners = BrowserWindow.getAllWindows().map(
        (window) => ({ window, listeners: window.listeners('close') }),
      );
      let nativeQuitTimeout: ReturnType<typeof setTimeout> | undefined;
      const onBeforeQuitForUpdate = () => {
        nativeQuitTimeout = setTimeout(() => {
          logger.warn(
            'auto-updater',
            'Native update quit timed out; forcing exit',
          );
          app.exit();
        }, 15_000);
      };
      try {
        await this.stageMacUpdate(record);
        staged = true;
        this.quitInstallParams = undefined;
        mainWindow = this.getMainWindow();
        onMainWindowClosed = () => {
          mainWindowClosed = true;
          if (recoverAfterClose) app.emit('activate');
        };
        mainWindow?.once('closed', onMainWindowClosed);
        // Once Squirrel has staged an update, it may apply on the next launch.
        // Native handoff must proceed without another cancellable async step.
        app.removeAllListeners('window-all-closed');
        BrowserWindow.getAllWindows().forEach((window) => {
          if (!window.isDestroyed()) {
            window.removeAllListeners('close');
            window.close();
          }
        });
        autoUpdater.once('before-quit-for-update', onBeforeQuitForUpdate);
        store.setUpdateBuildNumber(params.buildNumber);
        autoUpdater.quitAndInstall();
        this.installHandoffStarted = true;
        return true;
      } catch (error) {
        if (staged) {
          autoUpdater.removeListener(
            'before-quit-for-update',
            onBeforeQuitForUpdate,
          );
          if (nativeQuitTimeout) clearTimeout(nativeQuitTimeout);
          windowAllClosedListeners.forEach((listener) => {
            if (!app.listeners('window-all-closed').includes(listener)) {
              app.on('window-all-closed', listener as () => void);
            }
          });
          windowCloseListeners.forEach(({ window, listeners }) => {
            if (!window.isDestroyed()) {
              listeners.forEach((listener) => {
                if (!window.listeners('close').includes(listener)) {
                  window.on('close', listener as () => void);
                }
              });
            }
          });
          recoverAfterClose = true;
          if (!mainWindow || mainWindowClosed) {
            app.emit('activate');
          } else {
            await new Promise<void>((resolve) => {
              const timer: { id?: ReturnType<typeof setTimeout> } = {};
              const onClosed = () => {
                clearTimeout(timer.id);
                resolve();
              };
              timer.id = setTimeout(() => {
                mainWindow?.removeListener('closed', onClosed);
                resolve();
              }, 1000);
              mainWindow?.once('closed', onClosed);
            });
            if (!mainWindowClosed && !mainWindow.isDestroyed()) {
              recoverAfterClose = false;
              if (onMainWindowClosed) {
                mainWindow.removeListener('closed', onMainWindowClosed);
              }
              mainWindow.show();
              mainWindow.focus();
            }
          }
          logger.error(
            'auto-updater',
            'Staged macOS update handoff failed',
            error,
          );
        }
        this.macInstallInProgress = false;
        throw error;
      }
    }
    if (isWin) {
      try {
        await this.launchWindowsInstaller(
          record,
          params.installSource !== 'quit',
        );
      } catch (error) {
        if (
          getUpdateError(error, 'install').code === EUpdateErrorCode.cancelled
        ) {
          this.getMainWindow()?.show();
          this.getMainWindow()?.focus();
        }
        throw error;
      }
      this.commitWindowsHandoff(params.buildNumber);
      app.quit();
      return true;
    }
    if (isAppImage) {
      if (
        (params.installSource === 'startup' ||
          params.installSource === 'quit') &&
        !this.canAutoInstallAppImage()
      ) {
        return false;
      }
      this.quitInstallParams = undefined;
      return this.installAppImage(record, params.buildNumber);
    }
    if (params.installSource === 'startup' || params.installSource === 'quit') {
      return false;
    }
    await this.manualInstallPackageInternal(params);
    return 'ManualRequired';
  }

  async manualInstallPackage(params: IInstallUpdateParams): Promise<void> {
    if (this.installInProgress) {
      throw createUpdateError({
        code: EUpdateErrorCode.installFailed,
        step: 'install',
      });
    }
    this.installInProgress = true;
    try {
      await this.manualInstallPackageInternal(params);
    } finally {
      this.installInProgress = false;
    }
  }

  private async manualInstallPackageInternal(
    params: IInstallUpdateParams,
  ): Promise<void> {
    try {
      await this.abortActiveDownloadForInstall();
      const record = await this.getInstallRecord(params);
      const openError = await shell.openPath(
        path.dirname(record.downloadedFile),
      );
      if (openError) {
        throw createUpdateError({
          code: EUpdateErrorCode.installFailed,
          step: 'install',
        });
      }
    } catch (error) {
      const directError = getUpdateError(error, 'install');
      const classified =
        directError.code === EUpdateErrorCode.unknown
          ? getUpdateError(classifyNodeError(error), 'install')
          : directError;
      throw createUpdateError({
        ...classified,
        code:
          classified.code === EUpdateErrorCode.unknown
            ? EUpdateErrorCode.installFailed
            : classified.code,
      });
    }
  }

  async getPreviousUpdateBuildNumber(): Promise<string> {
    return store.getUpdateBuildNumber() || '';
  }
}

export default DesktopApiAppUpdate;
