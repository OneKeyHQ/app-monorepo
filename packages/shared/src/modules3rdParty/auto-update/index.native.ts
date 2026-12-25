import { useCallback, useEffect, useRef, useState } from 'react';

import { ReactNativeBundleUpdate } from '@onekeyfe/react-native-bundle-update';
import { useThrottledCallback } from 'use-debounce';

import {
  Machine,
  Event as PolicyEvent,
  State as PolicyState,
  runFromSnapshot,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import platformEnv from '../../platformEnv';
import { appRestart } from '../appRestart';
import { EAppRestartMode } from '../appRestart/types';

import {
  EUpdateErrorCode,
  createUpdateError,
  runUpdateOperation,
} from './error';
import {
  EAppUpdatePackageAvailabilityStatus,
  type IAppUpdate,
  type IBundleUpdate,
  type ICheckPackageAvailability,
  type IClearPackage,
  type IDownloadASC,
  type IDownloadPackage,
  type IInstallPackage,
  type IManualInstallPackage,
  type IUseDownloadProgress,
  type IVerifyASC,
  type IVerifyPackage,
} from './type';

// AppUpdate native module is excluded from google/huawei builds via
// dependencyConfiguration: 'prodImplementation' in react-native.config.js.
// Use lazy require() to avoid crash when the module is not linked.
const isAppUpdateAvailable =
  !platformEnv.isNativeAndroidGooglePlay && !platformEnv.isNativeAndroidHuawei;

// Local interface matching the Nitro HybridObject shape, avoids name collision
// between the value export and the type re-export from the package.
interface IReactNativeAppUpdateNative {
  clearCache(): Promise<void>;
  clearApkCache(): Promise<void>;
  downloadAPK(params: {
    downloadUrl: string;
    notificationTitle: string;
    fileSize: number;
  }): Promise<void>;
  downloadASC(params: { downloadUrl: string }): Promise<void>;
  verifyASC(params: { downloadUrl: string }): Promise<void>;
  verifyAPK(params: { downloadUrl: string }): Promise<void>;
  installAPK(params: { downloadUrl: string }): Promise<void>;
  addDownloadListener(
    callback: (event: { type: string; progress: number }) => void,
  ): number;
  removeDownloadListener(id: number): void;
}

let _reactNativeAppUpdate: IReactNativeAppUpdateNative | null = null;
function getReactNativeAppUpdate(): IReactNativeAppUpdateNative {
  if (!isAppUpdateAvailable) {
    throw new OneKeyLocalError(
      'AppUpdate is not available on Google Play / Huawei channel',
    );
  }
  if (!_reactNativeAppUpdate) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@onekeyfe/react-native-app-update');
    _reactNativeAppUpdate = mod.ReactNativeAppUpdate;
  }
  return _reactNativeAppUpdate!;
}

const toNativeString = (value: unknown): string => {
  if (typeof value === 'string') {
    return value;
  }
  if (value === null || value === undefined) {
    return '';
  }
  return String(value);
};

const toNativeNumber = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

type IReactNativeBundleUpdateWithPrune = Omit<
  typeof ReactNativeBundleUpdate,
  'downloadBundle' | 'verifyBundle' | 'verifyBundleASC' | 'downloadBundleASC'
> & {
  pruneStaleAppVersionBundles(): Promise<number>;
  downloadBundle(params: {
    downloadUrl: string;
    latestVersion: string;
    bundleVersion: string;
    fileSize: number;
    sha256: string;
    diffDownloadUrl?: string;
    diffFileSize?: number;
    diffSha256?: string;
    diffSignature?: string;
  }): Promise<{
    downloadUrl: string;
    latestVersion: string;
    bundleVersion: string;
    sha256: string;
    diffDownloadUrl?: string;
    diffFileSize?: number;
    diffSha256?: string;
    diffSignature?: string;
  }>;
  verifyBundle(params: {
    sha256: string;
    latestVersion: string;
    bundleVersion: string;
    signature?: string;
    diffSha256?: string;
    diffSignature?: string;
  }): Promise<void>;
  verifyBundleASC(params: {
    sha256: string;
    latestVersion: string;
    bundleVersion: string;
    signature: string;
    downloadUrl?: string;
    fileSize?: number;
    diffDownloadUrl?: string;
    diffFileSize?: number;
    diffSha256?: string;
    diffSignature?: string;
  }): Promise<void>;
  downloadBundleASC(params: {
    downloadUrl: string;
    signature: string;
    latestVersion: string;
    bundleVersion: string;
    sha256: string;
    diffDownloadUrl?: string;
    diffFileSize?: number;
    diffSha256?: string;
    diffSignature?: string;
  }): Promise<void>;
};

const ReactNativeBundleUpdateWithPrune =
  ReactNativeBundleUpdate as IReactNativeBundleUpdateWithPrune;

const clearPackage: IClearPackage = async () => {
  if (!isAppUpdateAvailable) {
    return;
  }
  await runUpdateOperation('cleanup', () =>
    getReactNativeAppUpdate().clearCache(),
  );
};

// Android: wipe the standalone APK cache (cacheDir/apks). iOS exposes a
// native no-op stub. Channels without the AppUpdate native module
// (Google Play / Huawei) resolve immediately.
const clearApkCache = async (): Promise<void> => {
  if (!isAppUpdateAvailable) {
    return;
  }
  await runUpdateOperation('cleanup', () =>
    getReactNativeAppUpdate().clearApkCache(),
  );
};

const downloadPackage: IDownloadPackage = async ({
  downloadUrl,
  latestVersion,
  fileSize,
}) => {
  const nativeDownloadUrl = toNativeString(downloadUrl).trim();
  const nativeLatestVersion = toNativeString(latestVersion).trim();
  if (!nativeDownloadUrl || !nativeLatestVersion) {
    throw createUpdateError({
      code: EUpdateErrorCode.invalidArgument,
      step: 'download',
    });
  }
  await runUpdateOperation('download', () =>
    getReactNativeAppUpdate().downloadAPK({
      downloadUrl: nativeDownloadUrl,
      notificationTitle: 'Downloading',
      fileSize: toNativeNumber(fileSize),
    }),
  );
  return {
    downloadUrl: nativeDownloadUrl,
    latestVersion: nativeLatestVersion,
  };
};

const downloadASC: IDownloadASC = async (params) => {
  const nativeDownloadUrl = toNativeString(params?.downloadUrl).trim();
  if (!nativeDownloadUrl) {
    throw createUpdateError({
      code: EUpdateErrorCode.invalidArgument,
      step: 'downloadASC',
    });
  }
  await runUpdateOperation('downloadASC', () =>
    getReactNativeAppUpdate().downloadASC({
      downloadUrl: nativeDownloadUrl,
    }),
  );
};

const verifyASC: IVerifyASC = async (params) => {
  const nativeDownloadUrl = toNativeString(params?.downloadUrl).trim();
  if (!nativeDownloadUrl) {
    throw createUpdateError({
      code: EUpdateErrorCode.invalidArgument,
      step: 'verifyASC',
    });
  }
  await runUpdateOperation('verifyASC', () =>
    getReactNativeAppUpdate().verifyASC({
      downloadUrl: nativeDownloadUrl,
    }),
  );
};

const verifyNativeApk = async (
  nativeUpdate: IReactNativeAppUpdateNative,
  fileParams: { downloadUrl: string },
): Promise<void> => {
  // A fresh native instance has no in-memory ASC or package proof.
  await runUpdateOperation('verifyASC', () =>
    nativeUpdate.verifyASC(fileParams),
  );
  await runUpdateOperation('verifyPackage', () =>
    nativeUpdate.verifyAPK(fileParams),
  );
};

const verifyPackage: IVerifyPackage = async (params) => {
  const nativeDownloadUrl = toNativeString(params?.downloadUrl).trim();
  if (!nativeDownloadUrl) {
    throw createUpdateError({
      code: EUpdateErrorCode.invalidArgument,
      step: 'verifyPackage',
    });
  }
  await runUpdateOperation('verifyPackage', async () => {
    const nativeUpdate = getReactNativeAppUpdate();
    const fileParams = { downloadUrl: nativeDownloadUrl };
    await verifyNativeApk(nativeUpdate, fileParams);
  });
};

// Android will provide a native APK availability check in a follow-up.
// Until then, preserve the existing APK lifecycle and let installAPK remain
// the authoritative native existence check.
const checkPackageAvailability: ICheckPackageAvailability = async () => ({
  status: EAppUpdatePackageAvailabilityStatus.notApplicable,
});

const installPackage: IInstallPackage = async ({
  latestVersion,
  downloadUrl,
  downloadedEvent,
}) => {
  defaultLogger.update.app.log('install', latestVersion);
  const nativeLatestVersion = toNativeString(latestVersion).trim();
  if (!nativeLatestVersion) {
    return false;
  }
  const nativeDownloadUrl = toNativeString(
    downloadedEvent?.downloadUrl ?? downloadUrl,
  ).trim();
  if (!nativeDownloadUrl) {
    throw createUpdateError({
      code: EUpdateErrorCode.invalidArgument,
      step: 'install',
    });
  }
  await runUpdateOperation('install', async () => {
    const nativeUpdate = getReactNativeAppUpdate();
    const fileParams = { downloadUrl: nativeDownloadUrl };
    await verifyNativeApk(nativeUpdate, fileParams);
    await nativeUpdate.installAPK(fileParams);
  });
  return true;
};

const DOWNLOAD_EVENT_TYPE = {
  start: 'update/start',
  downloading: 'update/downloading',
  // AppUpdate native uses 'update/downloaded', BundleUpdate uses 'update/complete'
  appDownloaded: 'update/downloaded',
  bundleComplete: 'update/complete',
  error: 'update/error',
};

export const useDownloadProgress: IUseDownloadProgress = () => {
  const [percent, setPercent] = useState(0);
  const appUpdateListenerId = useRef<number | null>(null);
  const bundleUpdateListenerId = useRef<number | null>(null);

  const updatePercent = useThrottledCallback(
    ({ progress }: { progress: number }) => {
      defaultLogger.update.app.log('downloading', progress);
      setPercent(parseInt(progress.toString(), 10));
    },
    10,
  );

  const startDownload = useCallback(() => {
    defaultLogger.update.app.log('start');
    setPercent(0);
  }, []);

  useEffect(() => {
    if (isAppUpdateAvailable) {
      appUpdateListenerId.current =
        getReactNativeAppUpdate().addDownloadListener((event) => {
          if (event.type === DOWNLOAD_EVENT_TYPE.start) {
            startDownload();
          } else if (event.type === DOWNLOAD_EVENT_TYPE.downloading) {
            updatePercent({ progress: event.progress });
          }
        });
    }

    bundleUpdateListenerId.current =
      ReactNativeBundleUpdate.addDownloadListener((event) => {
        if (event.type === DOWNLOAD_EVENT_TYPE.start) {
          startDownload();
        } else if (event.type === DOWNLOAD_EVENT_TYPE.downloading) {
          updatePercent({ progress: event.progress });
        }
      });

    return () => {
      if (isAppUpdateAvailable && appUpdateListenerId.current !== null) {
        getReactNativeAppUpdate().removeDownloadListener(
          appUpdateListenerId.current,
        );
      }
      if (bundleUpdateListenerId.current !== null) {
        ReactNativeBundleUpdate.removeDownloadListener(
          bundleUpdateListenerId.current,
        );
      }
    };
  }, [startDownload, updatePercent]);
  return percent;
};

const manualInstallPackage: IManualInstallPackage = () => Promise.resolve();

export const AppUpdate: IAppUpdate = {
  downloadPackage,
  verifyPackage,
  verifyASC,
  downloadASC,
  checkPackageAvailability,
  installPackage,
  manualInstallPackage,
  clearPackage,
  clearApkCache,
};

let bundleInstallPromise: Promise<void> | undefined;
let bundleInstallTarget: string | undefined;
let bundleInstallSettled = false;
let bundleRestartPromise: Promise<void> | undefined;
let bundleRestartFailed = false;

function clearCompletedBundleInstallLock() {
  // Keep an actively running native install serialized until it settles;
  // only invalidate a completed lock so cleanup clears stale targets across
  // the RN main/bg split-runtime boundary.
  if (bundleInstallPromise && !bundleInstallSettled) {
    return;
  }
  bundleInstallPromise = undefined;
  bundleInstallTarget = undefined;
  bundleInstallSettled = false;
  bundleRestartPromise = undefined;
  bundleRestartFailed = false;
}

appEventBus.on(
  EAppEventBusNames.BundleUpdateInstallLockReset,
  clearCompletedBundleInstallLock,
);

const restartBundle = async (reason: string) => {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 2500);
  });
  try {
    await appRestart({ mode: EAppRestartMode.All, reason });
  } catch {
    throw createUpdateError({
      code: EUpdateErrorCode.installFailed,
      step: 'install',
    });
  }
};

export function resetBundleInstallLockForTest() {
  bundleInstallPromise = undefined;
  bundleInstallTarget = undefined;
  bundleInstallSettled = false;
  bundleRestartPromise = undefined;
  bundleRestartFailed = false;
}

export const BundleUpdate: IBundleUpdate = {
  downloadBundle: async (params) => {
    const result = await runUpdateOperation('download', () =>
      ReactNativeBundleUpdateWithPrune.downloadBundle({
        downloadUrl: toNativeString(params.downloadUrl),
        latestVersion: toNativeString(params.latestVersion),
        bundleVersion: toNativeString(params.bundleVersion),
        fileSize: toNativeNumber(params.fileSize),
        sha256: toNativeString(params.sha256),
        ...(params.diffDownloadUrl
          ? { diffDownloadUrl: toNativeString(params.diffDownloadUrl) }
          : null),
        ...(typeof params.diffFileSize === 'number' &&
        Number.isFinite(params.diffFileSize)
          ? { diffFileSize: params.diffFileSize }
          : null),
        ...(params.diffSha256
          ? { diffSha256: toNativeString(params.diffSha256) }
          : null),
        ...(params.diffSignature
          ? { diffSignature: toNativeString(params.diffSignature) }
          : null),
      }),
    );
    return {
      downloadUrl: result.downloadUrl,
      latestVersion: result.latestVersion,
      bundleVersion: result.bundleVersion,
      fileSize: params.fileSize,
      sha256: result.sha256,
      signature: params.signature,
      diffDownloadUrl: result.diffDownloadUrl,
      diffFileSize: result.diffFileSize,
      diffSha256: result.diffSha256,
      diffSignature: result.diffSignature,
    };
  },
  verifyBundle: (params) =>
    runUpdateOperation('verifyPackage', () =>
      ReactNativeBundleUpdateWithPrune.verifyBundle({
        sha256: toNativeString(params?.sha256),
        latestVersion: toNativeString(params?.latestVersion),
        bundleVersion: toNativeString(params?.bundleVersion),
        ...(params?.signature
          ? { signature: toNativeString(params.signature) }
          : null),
        ...(params?.diffSha256
          ? { diffSha256: toNativeString(params.diffSha256) }
          : null),
        ...(params?.diffSignature
          ? { diffSignature: toNativeString(params.diffSignature) }
          : null),
      }),
    ),
  verifyBundleASC: (params) =>
    runUpdateOperation('verifyASC', () =>
      ReactNativeBundleUpdateWithPrune.verifyBundleASC({
        sha256: toNativeString(params?.sha256),
        latestVersion: toNativeString(params?.latestVersion),
        bundleVersion: toNativeString(params?.bundleVersion),
        signature: toNativeString(params?.signature),
        ...(params?.downloadUrl
          ? { downloadUrl: toNativeString(params.downloadUrl) }
          : null),
        ...(typeof params?.fileSize === 'number' &&
        Number.isFinite(params.fileSize)
          ? { fileSize: params.fileSize }
          : null),
        ...(params?.diffDownloadUrl
          ? { diffDownloadUrl: toNativeString(params.diffDownloadUrl) }
          : null),
        ...(typeof params?.diffFileSize === 'number' &&
        Number.isFinite(params.diffFileSize)
          ? { diffFileSize: params.diffFileSize }
          : null),
        ...(params?.diffSha256
          ? { diffSha256: toNativeString(params.diffSha256) }
          : null),
        ...(params?.diffSignature
          ? { diffSignature: toNativeString(params.diffSignature) }
          : null),
      }),
    ),
  downloadBundleASC: (params) =>
    runUpdateOperation('downloadASC', () =>
      ReactNativeBundleUpdateWithPrune.downloadBundleASC({
        downloadUrl: toNativeString(params?.downloadUrl),
        signature: toNativeString(params?.signature),
        latestVersion: toNativeString(params?.latestVersion),
        bundleVersion: toNativeString(params?.bundleVersion),
        sha256: toNativeString(params?.sha256),
        ...(params?.diffDownloadUrl
          ? { diffDownloadUrl: toNativeString(params.diffDownloadUrl) }
          : null),
        ...(typeof params?.diffFileSize === 'number' &&
        Number.isFinite(params.diffFileSize)
          ? { diffFileSize: params.diffFileSize }
          : null),
        ...(params?.diffSha256
          ? { diffSha256: toNativeString(params.diffSha256) }
          : null),
        ...(params?.diffSignature
          ? { diffSignature: toNativeString(params.diffSignature) }
          : null),
      }),
    ),
  installBundle: (params) => {
    const target = `${params?.latestVersion ?? ''}:${params?.bundleVersion ?? ''}`;
    const install = () => {
      bundleRestartFailed = false;
      bundleInstallTarget = target;
      bundleInstallSettled = false;
      bundleInstallPromise = (async () => {
        await runUpdateOperation('install', () =>
          ReactNativeBundleUpdate.installBundle({
            latestVersion: toNativeString(params?.latestVersion),
            bundleVersion: toNativeString(params?.bundleVersion),
            signature: toNativeString(params?.signature),
          }),
        );
        bundleInstallSettled = true;
      })().catch((error: unknown) => {
        bundleInstallPromise = undefined;
        bundleInstallTarget = undefined;
        bundleInstallSettled = false;
        throw error;
      });
      return restart(bundleInstallPromise);
    };
    function restart(pending: Promise<void>) {
      bundleRestartFailed = false;
      return pending.then(() => {
        if (!bundleRestartPromise) {
          // Same-target retries must not rewrite fallback history.
          bundleRestartPromise = (async () => {
            defaultLogger.app.appUpdate.restartRNApp();
            await restartBundle('ota.installBundle');
            // If restart resolved without terminating the JS runtime, allow retries.
            bundleRestartPromise = undefined;
          })().catch(async () => {
            await runFromSnapshot(
              PolicyState.Confirm,
              PolicyEvent.RestartError,
              {
                onNotifyRestartFailure: async () => {
                  if (
                    bundleInstallTarget !== target ||
                    pending !== bundleInstallPromise
                  )
                    return null;
                  bundleRestartPromise = undefined;
                  bundleRestartFailed = true;
                  defaultLogger.app.appUpdate.log(
                    'BundleUpdate.installBundle: restart failed',
                  );
                  appEventBus.emitToSelf({
                    type: EAppEventBusNames.BundleUpdateRestartFailed,
                    payload: undefined,
                  });
                  return null;
                },
              },
            );
          });
        }
        // Do not await restart: it can terminate this runtime without resolving.
      });
    }
    const pending = bundleInstallPromise;
    const join = () =>
      pending
        ? restart(pending)
        : Promise.reject(new OneKeyLocalError('BUNDLE_INSTALL_MISSING'));
    return Machine.flow(
      'InstallRequest',
      {
        pending: !!bundleInstallPromise,
        same: bundleInstallTarget === target,
        failed: bundleRestartFailed,
      },
      {
        Conflict: () =>
          Promise.reject(
            new OneKeyLocalError('BUNDLE_INSTALL_TARGET_CONFLICT'),
          ),
        Replace: install,
        Install: install,
        RestartOnly: join,
        Join: join,
      },
    );
  },
  clearBundle: async () => {
    await runUpdateOperation('cleanup', () =>
      ReactNativeBundleUpdate.clearBundle(),
    );
    clearCompletedBundleInstallLock();
    appEventBus.emit(EAppEventBusNames.BundleUpdateInstallLockReset, undefined);
  },
  clearDownload: async () => {
    await runUpdateOperation('cleanup', () =>
      ReactNativeBundleUpdate.clearDownload(),
    );
    clearCompletedBundleInstallLock();
    appEventBus.emit(EAppEventBusNames.BundleUpdateInstallLockReset, undefined);
  },
  resetToBuiltInBundle: async () => {
    await runUpdateOperation('cleanup', () =>
      ReactNativeBundleUpdate.resetToBuiltInBundle(),
    );
    clearCompletedBundleInstallLock();
    appEventBus.emit(EAppEventBusNames.BundleUpdateInstallLockReset, undefined);
  },
  restart: () => restartBundle('ota.restart'),
  isSkipGpgVerificationAllowed: () =>
    Promise.resolve(ReactNativeBundleUpdate.isSkipGpgVerificationAllowed()),
  pruneStaleAppVersionBundles: () =>
    ReactNativeBundleUpdateWithPrune.pruneStaleAppVersionBundles(),
  clearAllJSBundleData: async () => {
    const result = await runUpdateOperation('cleanup', () =>
      ReactNativeBundleUpdate.clearAllJSBundleData(),
    );
    clearCompletedBundleInstallLock();
    appEventBus.emit(EAppEventBusNames.BundleUpdateInstallLockReset, undefined);
    return result;
  },
  testVerification: () => ReactNativeBundleUpdate.testVerification(),
  testSkipVerification: () => ReactNativeBundleUpdate.testSkipVerification(),
  testDeleteJsBundle: (appVersion, bundleVersion) =>
    ReactNativeBundleUpdate.testDeleteJsBundle(appVersion, bundleVersion),
  testDeleteJsRuntimeDir: (appVersion, bundleVersion) =>
    ReactNativeBundleUpdate.testDeleteJsRuntimeDir(appVersion, bundleVersion),
  testDeleteMetadataJson: (appVersion, bundleVersion) =>
    ReactNativeBundleUpdate.testDeleteMetadataJson(appVersion, bundleVersion),
  testWriteEmptyMetadataJson: (appVersion, bundleVersion) =>
    ReactNativeBundleUpdate.testWriteEmptyMetadataJson(
      appVersion,
      bundleVersion,
    ),
  getWebEmbedPath: () => ReactNativeBundleUpdate.getWebEmbedPath() || '',
  getWebEmbedPathAsync: () => ReactNativeBundleUpdate.getWebEmbedPathAsync(),
  getFallbackBundles: () =>
    ReactNativeBundleUpdate.getFallbackUpdateBundleData(),
  isBundleExists: (appVersion, bundleVersion) =>
    ReactNativeBundleUpdate.isBundleExists(appVersion, bundleVersion),
  verifyExtractedBundle: (appVersion, bundleVersion) =>
    runUpdateOperation('verifyPackage', () =>
      ReactNativeBundleUpdate.verifyExtractedBundle(appVersion, bundleVersion),
    ),
  listLocalBundles: () => ReactNativeBundleUpdate.listLocalBundles(),
  switchBundle: async (params) => {
    await runUpdateOperation('install', () =>
      ReactNativeBundleUpdate.setCurrentUpdateBundleData(params),
    );
    if (params.appVersion && params.bundleVersion) {
      await restartBundle('ota.switchBundle');
    }
  },
  getNativeAppVersion: () => ReactNativeBundleUpdate.getNativeAppVersion(),
  getNativeBuildNumber: () => ReactNativeBundleUpdate.getNativeBuildNumber(),
  getBuiltinBundleVersion: () =>
    ReactNativeBundleUpdate.getBuiltinBundleVersion(),
  getJsBundlePath: () => ReactNativeBundleUpdate.getJsBundlePathAsync(),
  getBackgroundJsBundlePath: () =>
    ReactNativeBundleUpdate.getBackgroundJsBundlePathAsync(),
  getSha256FromFilePath: (filePath) =>
    ReactNativeBundleUpdate.getSha256FromFilePath(filePath),
};
