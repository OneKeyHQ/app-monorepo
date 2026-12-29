import { useCallback, useEffect, useState } from 'react';

import { useThrottledCallback } from 'use-debounce';

import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { defaultLogger } from '../../logger/logger';

import { electronUpdateListeners } from './electronUpdateListeners';
import {
  EUpdateErrorCode,
  createUpdateError,
  getUpdateError,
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
  type IDownloadProgressScope,
  type IInstallPackage,
  type IManualInstallPackage,
  type IUpdateDownloadedEvent,
  type IUpdateProgressUpdate,
  type IUseDownloadProgress,
  type IVerifyASC,
  type IVerifyPackage,
} from './type';

import type { TUpdateErrorStep } from './error';

const withUpdateError = <T>(
  step: TUpdateErrorStep,
  callback: () => Promise<T>,
): Promise<T> =>
  new Promise((resolve, reject) => {
    let errorSubscription: (() => void) | undefined;
    const releaseErrorSubscription = () => {
      errorSubscription?.();
      errorSubscription = undefined;
    };
    errorSubscription = electronUpdateListeners.onUpdateError?.((error) => {
      if (platformEnv.isDev) {
        return;
      }
      releaseErrorSubscription();
      reject(createUpdateError(getUpdateError(error, step)));
    });
    void callback()
      .then((result) => {
        releaseErrorSubscription();
        resolve(result);
      })
      .catch((error) => {
        releaseErrorSubscription();
        reject(createUpdateError(getUpdateError(error, step)));
      });
  });

const downloadPackage: IDownloadPackage = async ({
  downloadUrl,
  latestVersion,
  fileSize,
  sha256,
  sha512,
  headers,
}) => {
  const normalizedUrl =
    typeof downloadUrl === 'string' ? downloadUrl.trim() : '';
  const normalizedVersion =
    typeof latestVersion === 'string' ? latestVersion.trim() : '';
  if (!normalizedUrl || !normalizedVersion) {
    throw createUpdateError({
      code: EUpdateErrorCode.invalidArgument,
      step: 'download',
    });
  }
  return withUpdateError('download', () =>
    globalThis.desktopApiProxy.appUpdate.downloadPackage({
      downloadUrl: normalizedUrl,
      latestVersion: normalizedVersion,
      fileSize,
      sha256,
      sha512,
      headers,
    }),
  );
};

const downloadASC: IDownloadASC = async (params) => {
  const verified = await runUpdateOperation('downloadASC', () =>
    globalThis.desktopApiProxy.appUpdate.downloadASC({
      ...params,
      buildNumber: String(platformEnv.buildNumber || 1),
    }),
  );
  if (!verified) {
    throw createUpdateError({
      code: EUpdateErrorCode.unknown,
      step: 'downloadASC',
    });
  }
};

const verifyASC: IVerifyASC = async (params) => {
  const verified = await runUpdateOperation('verifyASC', () =>
    globalThis.desktopApiProxy.appUpdate.verifyASC({
      ...params,
      buildNumber: String(platformEnv.buildNumber || 1),
    }),
  );
  if (!verified) {
    throw createUpdateError({
      code: EUpdateErrorCode.integrityFailed,
      step: 'verifyASC',
    });
  }
};

const verifyPackage: IVerifyPackage = async (params) => {
  const verified = await runUpdateOperation('verifyPackage', () =>
    globalThis.desktopApiProxy.appUpdate.verifyPackage({
      ...params,
      buildNumber: String(platformEnv.buildNumber || 1),
    }),
  );
  if (!verified) {
    throw createUpdateError({
      code: EUpdateErrorCode.integrityFailed,
      step: 'verifyPackage',
    });
  }
};

const checkPackageAvailability = (
  { latestVersion, downloadedEvent }: IAppUpdateInfo,
  checkInstallLocation = false,
): ReturnType<ICheckPackageAvailability> => {
  if (!latestVersion || downloadedEvent?.latestVersion !== latestVersion) {
    return Promise.resolve({
      status: EAppUpdatePackageAvailabilityStatus.notPrepared,
    });
  }
  return runUpdateOperation('install', () =>
    globalThis.desktopApiProxy.appUpdate.getDownloadedFileAvailability({
      latestVersion,
      downloadUrl: downloadedEvent?.downloadUrl,
      ...(checkInstallLocation ? { checkInstallLocation: true } : {}),
    }),
  );
};

const assertInstallable = async (
  params: IAppUpdateInfo,
  checkInstallLocation = false,
) => {
  const { downloadedEvent } = params;
  if (
    !params.latestVersion ||
    downloadedEvent?.latestVersion !== params.latestVersion ||
    !downloadedEvent?.downloadUrl
  ) {
    throw createUpdateError({
      code: EUpdateErrorCode.packageMissing,
      step: 'install',
    });
  }
  const availability = await checkPackageAvailability(
    params,
    checkInstallLocation,
  );
  if (availability.status === EAppUpdatePackageAvailabilityStatus.missing) {
    throw createUpdateError({
      code: EUpdateErrorCode.packageMissing,
      step: 'install',
    });
  }
  if (availability.status === EAppUpdatePackageAvailabilityStatus.notPrepared) {
    throw createUpdateError({
      code: EUpdateErrorCode.packageMissing,
      step: 'install',
    });
  }
  if (availability.status === EAppUpdatePackageAvailabilityStatus.unavailable) {
    throw createUpdateError({
      code: EUpdateErrorCode.storageError,
      step: 'install',
    });
  }
  return downloadedEvent;
};

// Older main processes stage irrevocably in prepareMacInstall. Their read-only
// availability endpoint safely ignores the optional location check.
const preflightMacInstall = async (params: IAppUpdateInfo) => {
  await assertInstallable(params, true);
};

const installPackage: IInstallPackage = async (params) => {
  const downloadedEvent = await assertInstallable(params);
  return withUpdateError('install', async () => {
    const [installStarted] = await Promise.all([
      globalThis.desktopApiProxy.appUpdate.installPackage({
        ...downloadedEvent,
        latestVersion: params.latestVersion,
        buildNumber: String(platformEnv.buildNumber || 1),
        userInitiated: params.userInitiated,
        installSource: params.installSource,
      }),
      new Promise<void>((resolve) => {
        setTimeout(resolve, 3500);
      }),
    ]);
    return installStarted;
  });
};

const prepareQuitInstall: NonNullable<
  IAppUpdate['prepareQuitInstall']
> = async (params, expectedTarget, options) => {
  if (!params) {
    await runUpdateOperation('install', () =>
      globalThis.desktopApiProxy.appUpdate.prepareQuitInstall(
        undefined,
        expectedTarget,
        ...(options ? [options] : []),
      ),
    );
    return;
  }
  if (!params.downloadedEvent?.downloadUrl || !params.latestVersion) return;
  await runUpdateOperation('install', () =>
    globalThis.desktopApiProxy.appUpdate.prepareQuitInstall({
      ...params.downloadedEvent,
      latestVersion: params.latestVersion,
      buildNumber: String(platformEnv.buildNumber || 1),
    }),
  );
};

export const useDownloadProgressDetails = (scope?: IDownloadProgressScope) => {
  const latestVersion = scope?.latestVersion;
  const bundleVersion = scope?.bundleVersion;
  const [progress, setProgress] = useState({
    percent: 0,
    total: 0,
    transferred: 0,
  });

  const updatePercent = useThrottledCallback(
    (params: IUpdateProgressUpdate) => {
      console.log('update/downloading', params);
      defaultLogger.update.app.log('downloading', params.percent);
      setProgress({
        percent: Math.round(params.percent),
        total: params.total,
        transferred: params.transferred,
      });
    },
    10,
  );

  const updatedDownloaded = useCallback(
    (event: IUpdateDownloadedEvent) => {
      if (bundleVersion || event?.bundleVersion) return;
      defaultLogger.update.app.log('downloaded');
      setProgress((current) => ({
        ...current,
        percent: 100,
        transferred: current.total,
      }));
    },
    [bundleVersion],
  );

  useEffect(() => {
    setProgress({ percent: 0, total: 0, transferred: 0 });
    // Filter before throttling so another destination cannot replace queued progress.
    const onProgress = (event: IUpdateProgressUpdate) => {
      if (bundleVersion) {
        if (
          event.bundleVersion !== bundleVersion ||
          event.latestVersion !== latestVersion
        )
          return;
      } else if (event.bundleVersion) return;
      updatePercent(event);
    };
    const onProgressUpdateSubscription =
      electronUpdateListeners.onProgressUpdate?.(onProgress);
    const updateDownloadedSubscription =
      electronUpdateListeners.onDownloaded?.(updatedDownloaded);
    return () => {
      onProgressUpdateSubscription?.();
      updateDownloadedSubscription?.();
      updatePercent.cancel();
    };
  }, [updatedDownloaded, updatePercent, bundleVersion, latestVersion]);
  return progress;
};

export const useDownloadProgress: IUseDownloadProgress = (scope) =>
  useDownloadProgressDetails(scope).percent;

const clearPackage: IClearPackage = async (options) => {
  await runUpdateOperation('cleanup', () =>
    globalThis.desktopApiProxy.appUpdate.clearUpdateCache(options),
  );
};

// Desktop has no standalone APK artifacts (Android-only concept) — no-op.
const clearApkCache = async (): Promise<void> => {};

const manualInstallPackage: IManualInstallPackage = async (params) => {
  await runUpdateOperation('install', () =>
    Promise.all([
      globalThis.desktopApiProxy.appUpdate.manualInstallPackage(params),
      new Promise<void>((resolve) => {
        setTimeout(resolve, 3500);
      }),
    ]),
  );
};

export const AppUpdate: IAppUpdate = {
  downloadPackage,
  verifyPackage,
  verifyASC,
  downloadASC,
  checkPackageAvailability,
  installPackage,
  preflightMacInstall,
  prepareQuitInstall,
  manualInstallPackage,
  clearPackage,
  clearApkCache,
};

let bundleInstallPromise: Promise<void> | undefined;
let bundleInstallTarget: string | undefined;

export function resetBundleInstallLockForTest() {
  bundleInstallPromise = undefined;
  bundleInstallTarget = undefined;
}

export const BundleUpdate: IBundleUpdate = {
  getWebEmbedPath: () => '',
  getWebEmbedPathAsync: () => Promise.resolve(''),
  downloadBundle: (params) =>
    runUpdateOperation('download', () =>
      globalThis.desktopApiProxy.bundleUpdate.downloadBundle(params),
    ),
  verifyBundle: (params) =>
    runUpdateOperation('verifyPackage', () =>
      globalThis.desktopApiProxy.bundleUpdate.verifyBundle(params),
    ),
  verifyBundleASC: (params) =>
    runUpdateOperation('verifyASC', () =>
      globalThis.desktopApiProxy.bundleUpdate.verifyBundleASC(params),
    ),
  downloadBundleASC: (params) =>
    runUpdateOperation('downloadASC', () =>
      globalThis.desktopApiProxy.bundleUpdate.downloadBundleASC(params),
    ),
  installBundle: (params) => {
    const target = `${params?.latestVersion ?? ''}:${params?.bundleVersion ?? ''}`;
    const install = () => {
      bundleInstallTarget = target;
      // Keep the successful operation until restart; share failures with all callers.
      bundleInstallPromise = (async () => {
        await runUpdateOperation('install', () =>
          globalThis.desktopApiProxy.bundleUpdate.installBundle(params),
        );
      })().catch((error: unknown) => {
        bundleInstallPromise = undefined;
        bundleInstallTarget = undefined;
        throw error;
      });
      return bundleInstallPromise;
    };
    const pending = bundleInstallPromise;
    const join = () =>
      pending ?? Promise.reject(new OneKeyLocalError('BUNDLE_INSTALL_MISSING'));
    return Machine.flow(
      'InstallRequest',
      {
        pending: !!pending,
        same: bundleInstallTarget === target,
        failed: false,
      },
      {
        Conflict: () =>
          Promise.reject(
            new OneKeyLocalError('BUNDLE_INSTALL_TARGET_CONFLICT'),
          ),
        Join: join,
        RestartOnly: join,
        Replace: install,
        Install: install,
      },
    );
  },
  getFallbackBundles: () =>
    globalThis.desktopApiProxy.bundleUpdate.getFallbackUpdateBundleData(),
  switchBundle: async (params) => {
    const exists = await globalThis.desktopApiProxy.bundleUpdate.isBundleExists(
      params.appVersion,
      params.bundleVersion,
    );
    if (!exists) {
      throw createUpdateError({
        code: EUpdateErrorCode.packageMissing,
        step: 'install',
      });
    }
    await runUpdateOperation('install', () =>
      globalThis.desktopApiProxy.bundleUpdate.setCurrentUpdateBundleData(
        params,
      ),
    );
  },
  isSkipGpgVerificationAllowed: () =>
    globalThis.desktopApiProxy.bundleUpdate.isSkipGpgVerificationAllowed(),
  pruneStaleAppVersionBundles: () =>
    globalThis.desktopApiProxy.bundleUpdate.pruneStaleAppVersionBundles(),
  isBundleExists: (appVersion, bundleVersion) =>
    globalThis.desktopApiProxy.bundleUpdate.isBundleExists(
      appVersion,
      bundleVersion,
    ),
  verifyExtractedBundle: (appVersion, bundleVersion, signature) =>
    runUpdateOperation('verifyPackage', () =>
      globalThis.desktopApiProxy.bundleUpdate.verifyExtractedBundle(
        appVersion,
        bundleVersion,
        signature,
      ),
    ),
  listLocalBundles: () =>
    globalThis.desktopApiProxy.bundleUpdate.listLocalBundles(),
  clearBundle: async () => {
    bundleInstallPromise = undefined;
    bundleInstallTarget = undefined;
    await runUpdateOperation('cleanup', () =>
      globalThis.desktopApiProxy.bundleUpdate.clearBundle(),
    );
  },
  clearDownload: async () => {
    bundleInstallPromise = undefined;
    bundleInstallTarget = undefined;
    await runUpdateOperation('cleanup', () =>
      globalThis.desktopApiProxy.bundleUpdate.clearDownload(),
    );
  },
  resetToBuiltInBundle: async () => {
    bundleInstallPromise = undefined;
    bundleInstallTarget = undefined;
    await runUpdateOperation('cleanup', () =>
      globalThis.desktopApiProxy.bundleUpdate.resetToBuiltInBundle(),
    );
  },
  restart: () => {
    return globalThis.desktopApiProxy.bundleUpdate.restart();
  },
  clearAllJSBundleData: () => {
    bundleInstallPromise = undefined;
    bundleInstallTarget = undefined;
    return runUpdateOperation('cleanup', () =>
      globalThis.desktopApiProxy.bundleUpdate.clearAllJSBundleData(),
    );
  },
  testVerification: () =>
    globalThis.desktopApiProxy.bundleUpdate.testVerification(),
  testSkipVerification: () =>
    globalThis.desktopApiProxy.bundleUpdate.testSkipVerification(),
  testDeleteJsBundle: (appVersion, bundleVersion) =>
    globalThis.desktopApiProxy.bundleUpdate.testDeleteJsBundle(
      appVersion,
      bundleVersion,
    ),
  testDeleteJsRuntimeDir: (appVersion, bundleVersion) =>
    globalThis.desktopApiProxy.bundleUpdate.testDeleteJsRuntimeDir(
      appVersion,
      bundleVersion,
    ),
  testDeleteMetadataJson: (appVersion, bundleVersion) =>
    globalThis.desktopApiProxy.bundleUpdate.testDeleteMetadataJson(
      appVersion,
      bundleVersion,
    ),
  testWriteEmptyMetadataJson: (appVersion, bundleVersion) =>
    globalThis.desktopApiProxy.bundleUpdate.testWriteEmptyMetadataJson(
      appVersion,
      bundleVersion,
    ),
  getNativeAppVersion: () =>
    globalThis.desktopApiProxy.bundleUpdate.getNativeAppVersion(),
  getNativeBuildNumber: () =>
    globalThis.desktopApiProxy.bundleUpdate.getNativeBuildNumber(),
  getBuiltinBundleVersion: () =>
    globalThis.desktopApiProxy.bundleUpdate.getBuiltinBundleVersion(),
  getJsBundlePath: () =>
    globalThis.desktopApiProxy.bundleUpdate.getJsBundlePath(),
  getBackgroundJsBundlePath: () => Promise.resolve(''),
  getSha256FromFilePath: (filePath) =>
    globalThis.desktopApiProxy.bundleUpdate.getSha256FromFilePath(filePath),
};
