import type { IDesktopEventUnSubscribe } from '@onekeyhq/desktop/app/preload';

import type { IAppUpdateInfo } from '../../appUpdate';

export interface IDownloadPackageParams {
  version?: string;
  downloadUrl?: string;
  latestVersion?: string;
  bundleVersion?: string;
  fileSize?: number;
  sha256?: string;
  sha512?: string;
  signature?: string;
  diffDownloadUrl?: string;
  diffFileSize?: number;
  diffSha256?: string;
  diffSignature?: string;
  headers?: Record<string, string>;
  targetVersion?: string;
  /** Desktop only: effective only when ONEKEY_ALLOW_SKIP_GPG_VERIFICATION is enabled */
  skipGPGVerification?: boolean;
}

export type IUpdateDownloadedEvent =
  | Pick<
      IDownloadPackageParams,
      | 'latestVersion'
      | 'downloadUrl'
      | 'bundleVersion'
      | 'fileSize'
      | 'sha256'
      | 'sha512'
      | 'signature'
      | 'diffDownloadUrl'
      | 'diffFileSize'
      | 'diffSha256'
      | 'diffSignature'
    >
  | undefined;

export type IDownloadPackage = (
  params: IDownloadPackageParams,
) => Promise<IUpdateDownloadedEvent | null>;

export type IInstallPackageResult = boolean | 'ManualRequired';

export type IInstallPackage = (
  params: IAppUpdateInfo & {
    userInitiated?: boolean;
    installSource?: 'capsule' | 'quit' | 'startup' | 'legacy';
  },
) => Promise<IInstallPackageResult>;

export enum EAppUpdatePackageAvailabilityStatus {
  available = 'available',
  missing = 'missing',
  notPrepared = 'notPrepared',
  unavailable = 'unavailable',
  notApplicable = 'notApplicable',
}

export enum EAppUpdatePackageErrorCode {
  packageMissing = 'APP_PACKAGE_MISSING',
  packageUnavailable = 'APP_PACKAGE_UNAVAILABLE',
  packageNotPrepared = 'APP_PACKAGE_NOT_PREPARED',
}

export type IAppUpdatePackageAvailability =
  | {
      status: EAppUpdatePackageAvailabilityStatus.available;
    }
  | {
      status: EAppUpdatePackageAvailabilityStatus.missing;
    }
  | {
      status: EAppUpdatePackageAvailabilityStatus.notPrepared;
    }
  | {
      status: EAppUpdatePackageAvailabilityStatus.unavailable;
      errorCode?: string;
    }
  | {
      status: EAppUpdatePackageAvailabilityStatus.notApplicable;
    };

export type ICheckPackageAvailability = (
  params: IAppUpdateInfo,
) => Promise<IAppUpdatePackageAvailability>;

export type IUpdateOperationParams =
  | (NonNullable<IUpdateDownloadedEvent> & {
      skipGPGVerification?: boolean;
    })
  | undefined;

export type IDownloadASC = (params: IUpdateOperationParams) => Promise<void>;

export type IVerifyASC = (params: IUpdateOperationParams) => Promise<void>;

export type IVerifyPackage = (params: IUpdateOperationParams) => Promise<void>;

export type IDownloadProgressScope = Pick<
  IDownloadPackageParams,
  'latestVersion' | 'bundleVersion'
>;

export interface IUpdateProgressUpdate extends IDownloadProgressScope {
  percent: number;
  delta: number;
  bytesPerSecond: number;
  total: number;
  transferred: number;
}

export type IUseDownloadProgress = (scope?: IDownloadProgressScope) => number;

export type IClearPackage = (options?: {
  cancelIncoming?: boolean;
}) => Promise<void>;

export type IManualInstallPackage = (
  params: IUpdateDownloadedEvent & { buildNumber: string },
) => Promise<void>;

export interface IAppUpdate {
  downloadPackage: IDownloadPackage;
  verifyPackage: IVerifyPackage;
  verifyASC: IVerifyASC;
  downloadASC: IDownloadASC;
  checkPackageAvailability: ICheckPackageAvailability;
  installPackage: IInstallPackage;
  preflightMacInstall?: (params: IAppUpdateInfo) => Promise<void>;
  prepareQuitInstall?: (
    params?: IAppUpdateInfo,
    expectedTarget?: Pick<
      IDownloadPackageParams,
      'latestVersion' | 'downloadUrl'
    >,
    options?: { forCacheClear?: boolean },
  ) => Promise<void>;
  manualInstallPackage: IManualInstallPackage;
  clearPackage: IClearPackage;
  /**
   * Android only: wipe the standalone APK cache (cacheDir/apks). iOS /
   * desktop / web are no-op stubs that resolve immediately. Callers must
   * gate this on the app-update status (skip while an update is
   * available / downloading / downloaded-pending-install).
   */
  clearApkCache: () => Promise<void>;
}

export type IElectronUpdateListeners = {
  onProgressUpdate?: (
    callback: (params: IUpdateProgressUpdate) => void,
  ) => IDesktopEventUnSubscribe | undefined;
  onDownloaded?: (
    callback: (params: IUpdateDownloadedEvent) => void,
  ) => IDesktopEventUnSubscribe | undefined;
  onUpdateError?: (
    callback: (params: { message: string }) => void,
  ) => IDesktopEventUnSubscribe | undefined;
};

export type IDownloadBundle = (
  params: IDownloadPackageParams,
) => Promise<IUpdateDownloadedEvent>;

export type IBundleUpdateDownloadedEvent = {
  latestVersion?: string;
  downloadUrl?: string;
};

export type IVerifyBundle = (params: IUpdateOperationParams) => Promise<void>;
export type IVerifyBundleASC = (
  params: IUpdateOperationParams,
) => Promise<void>;
export type IDownloadBundleASC = (
  params: IUpdateOperationParams,
) => Promise<void>;
export type IInstallBundle = (params: IUpdateOperationParams) => Promise<void>;
export type IClearBundle = () => Promise<void>;

export type ITestDeleteJsBundle = (
  appVersion: string,
  bundleVersion: string,
) => Promise<{ success: boolean; message: string }>;
export type ITestDeleteJsRuntimeDir = (
  appVersion: string,
  bundleVersion: string,
) => Promise<{ success: boolean; message: string }>;
export type ITestDeleteMetadataJson = (
  appVersion: string,
  bundleVersion: string,
) => Promise<{ success: boolean; message: string }>;
export type ITestWriteEmptyMetadataJson = (
  appVersion: string,
  bundleVersion: string,
) => Promise<{ success: boolean; message: string }>;

export interface IJSBundle {
  appVersion: string;
  bundleVersion: string;
  signature: string;
}

export interface IBundleUpdate {
  downloadBundle: IDownloadBundle;
  verifyBundle: IVerifyBundle;
  verifyBundleASC: IVerifyBundleASC;
  downloadBundleASC: IDownloadBundleASC;
  installBundle: IInstallBundle;
  clearBundle: IClearBundle;
  clearDownload: () => Promise<void>;
  resetToBuiltInBundle: () => Promise<void>;
  /**
   * Restart the app. On native this routes through
   * `BackgroundThread.restart(mode=all, reason='ota.restart')`; on desktop it
   * calls `app.relaunch`.
   */
  restart: () => Promise<void>;
  isSkipGpgVerificationAllowed: () => Promise<boolean>;
  /**
   * Delete every OTA bundle artifact (extracted dir, download staging,
   * signature asc, stale fallback entries) whose appVersion differs from
   * the running native binary version. The native / desktop implementation
   * is self-contained: it computes the keep-set from the binary version and
   * hard-refuses to delete the current appVersion (and never the active
   * currentBundleVersion). Returns the count of deleted version directories.
   * Missing files are tolerated (never throws).
   */
  pruneStaleAppVersionBundles: () => Promise<number>;
  clearAllJSBundleData: () => Promise<{ success: boolean; message: string }>;
  getFallbackBundles: () => Promise<IJSBundle[]>;
  switchBundle: (params: IJSBundle) => Promise<void>;
  isBundleExists: (
    appVersion: string,
    bundleVersion: string,
  ) => Promise<boolean>;
  verifyExtractedBundle: (
    appVersion: string,
    bundleVersion: string,
    signature?: string,
  ) => Promise<void>;
  listLocalBundles: () => Promise<
    { appVersion: string; bundleVersion: string }[]
  >;
  testVerification: () => Promise<boolean>;
  testSkipVerification: () => Promise<boolean>;
  testDeleteJsBundle: ITestDeleteJsBundle;
  testDeleteJsRuntimeDir: ITestDeleteJsRuntimeDir;
  testDeleteMetadataJson: ITestDeleteMetadataJson;
  testWriteEmptyMetadataJson: ITestWriteEmptyMetadataJson;
  getWebEmbedPathAsync: () => Promise<string>;
  getWebEmbedPath: () => string;
  getNativeAppVersion: () => Promise<string>;
  getSha256FromFilePath: (filePath: string) => Promise<string>;
  getNativeBuildNumber: () => Promise<string>;
  getBuiltinBundleVersion: () => Promise<string>;
  getJsBundlePath: () => Promise<string>;
  getBackgroundJsBundlePath: () => Promise<string>;
}
