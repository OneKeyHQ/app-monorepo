import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { useAppUpdatePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  getUpdateFileType,
  isNeedUpdate,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import { tryShowFeaturedDialog } from '../../views/AppUpdate/dialogs/tryShowFeaturedDialog';

import { useAppUpdateForegroundEffects } from './AppUpdateForeground';
import { openDesktopUpdateDetails } from './openDesktopUpdateDetails';
import {
  canShowDesktopPackageDetails,
  isAutoUpdateStrategy,
  isForceUpdateStrategy,
  shouldOpenStartedDesktopUpdateDetails,
} from './updateStrategy';
import { useDownloadPackage } from './useDownloadPackage';

export const useAppChangeLog = () => {
  const response = usePromiseResult(
    () => backgroundApiProxy.serviceAppUpdate.fetchChangeLog(),
    [],
  );
  return useMemo(() => response.result, [response.result]);
};

/**
 * Data-only accessor for the app-update atom + derived computations
 * (isNeedUpdate, fileType, action handlers). Side effects that need to
 * run only once per app launch (cold-launch dispatch + AppState 'active'
 * resume listener) live in <AppUpdateForeground />, mounted globally
 * via Bootstrap.tsx. Consumers that just need to display update state
 * use this hook; consumers that need to TRIGGER an update step pull
 * the action they want from useDownloadPackage().
 *
 * `autoCheck` defaults to false in production — the singleton
 * <AppUpdateForeground /> handles cold-launch + AppState side effects.
 * Existing tests that opt in with `(false, true)` continue to exercise
 * the side-effect paths via the same `useAppUpdateForegroundEffects`
 * hook (gated by a module flag so the global mount + test mount don't
 * double-fire when both are present).
 */
export const useAppUpdateInfo = (isFullModal = false, autoCheck = false) => {
  useAppUpdateForegroundEffects(autoCheck);
  const intl = useIntl();
  const [appUpdateInfo] = useAppUpdatePersistAtom();
  const navigation = useAppNavigation();

  const onViewReleaseInfo = useCallback(() => {
    if (platformEnv.isE2E) {
      return;
    }
    setTimeout(async () => {
      if (await tryShowFeaturedDialog(false)) return;
      const pushModal = isFullModal
        ? navigation.pushFullModal
        : navigation.pushModal;
      pushModal(EModalRoutes.AppUpdateModal, {
        screen: EAppUpdateRoutes.WhatsNew,
      });
    });
  }, [isFullModal, navigation.pushFullModal, navigation.pushModal]);

  const toUpdatePreviewPage = useCallback(
    (
      isFull = false,
      params?: {
        latestVersion?: string;
        isForceUpdate?: boolean;
        status?: EAppUpdateStatus;
      },
    ) => {
      setTimeout(async () => {
        const currentAppUpdateInfo =
          await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
        const effectiveStatus = params?.status ?? currentAppUpdateInfo.status;
        if (
          !params?.isForceUpdate &&
          shouldOpenStartedDesktopUpdateDetails(
            currentAppUpdateInfo,
            effectiveStatus,
          )
        ) {
          await openDesktopUpdateDetails(currentAppUpdateInfo, {
            source: 'preview',
            formatMessage: (descriptor) => intl.formatMessage(descriptor),
            waitForOverlayExit: true,
          });
          return;
        }
        if (await tryShowFeaturedDialog(true)) return;
        const pushModal = isFull
          ? navigation.pushFullModal
          : navigation.pushModal;
        pushModal(EModalRoutes.AppUpdateModal, {
          screen: EAppUpdateRoutes.UpdatePreview,
          params: {
            latestVersion:
              params?.latestVersion ?? currentAppUpdateInfo.latestVersion,
            isForceUpdate:
              params?.isForceUpdate ??
              isForceUpdateStrategy(appUpdateInfo.updateStrategy),
            autoClose: isFull,
            ...params,
          },
        });
      }, 0);
    },
    [
      appUpdateInfo.updateStrategy,
      intl,
      navigation.pushFullModal,
      navigation.pushModal,
    ],
  );

  const toDownloadAndVerifyPage = useCallback(
    (
      isForceUpdate = isForceUpdateStrategy(appUpdateInfo.updateStrategy),
      snapshot?: IAppUpdateInfo,
    ) => {
      const target = snapshot ?? appUpdateInfo;
      if (
        !isForceUpdate &&
        !isForceUpdateStrategy(target.updateStrategy) &&
        canShowDesktopPackageDetails(target)
      ) {
        void openDesktopUpdateDetails(target, {
          source: 'download-verify',
          formatMessage: (descriptor) => intl.formatMessage(descriptor),
        });
        return;
      }
      navigation.pushModal(EModalRoutes.AppUpdateModal, {
        screen: EAppUpdateRoutes.DownloadVerify,
        params: {
          isForceUpdate,
        },
      });
    },
    [appUpdateInfo, intl, navigation],
  );

  const checkForUpdates = useCallback(async () => {
    defaultLogger.app.appUpdate.startCheckForUpdatesOnly();
    const response =
      await backgroundApiProxy.serviceAppUpdate.fetchAppUpdateInfoByManual();
    const { shouldUpdate, fileType, isRollback } = isNeedUpdate({
      latestVersion: response?.latestVersion,
      jsBundleVersion: response?.jsBundleVersion,
      status: response?.status,
    });
    const updateStrategy = response?.updateStrategy ?? EUpdateStrategy.manual;
    const result = {
      isForceUpdate: isForceUpdateStrategy(updateStrategy),
      isNeedUpdate: shouldUpdate,
      isRollback,
      updateFileType: fileType,
      response,
    };
    defaultLogger.app.appUpdate.endCheckForUpdates({
      isNeedUpdate: shouldUpdate,
      isForceUpdate: isForceUpdateStrategy(updateStrategy),
      updateFileType: fileType as unknown as string,
    });
    return result;
  }, []);

  const {
    downloadPackage,
    downloadASC,
    installPackage,
    showUpdateInCompleteDialog,
  } = useDownloadPackage();

  const onUpdateActionWithInfo = useCallback(
    (snapshot?: IAppUpdateInfo) => {
      const current = snapshot ?? appUpdateInfo;
      const force = isForceUpdateStrategy(current.updateStrategy);
      switch (current.status) {
        case EAppUpdateStatus.done:
        case EAppUpdateStatus.notify:
          toUpdatePreviewPage(
            isFullModal || (snapshot !== undefined && force),
            snapshot
              ? {
                  latestVersion: current.latestVersion,
                  isForceUpdate: force,
                  status: current.status,
                }
              : undefined,
          );
          break;
        case EAppUpdateStatus.updateIncomplete:
          showUpdateInCompleteDialog({});
          break;
        case EAppUpdateStatus.manualInstall:
          navigation.pushModal(EModalRoutes.AppUpdateModal, {
            screen: EAppUpdateRoutes.ManualInstall,
          });
          break;
        default:
          toDownloadAndVerifyPage(force, snapshot);
          break;
      }
    },
    [
      appUpdateInfo,
      isFullModal,
      navigation,
      showUpdateInCompleteDialog,
      toDownloadAndVerifyPage,
      toUpdatePreviewPage,
    ],
  );

  const onUpdateAction = useCallback(
    () => onUpdateActionWithInfo(),
    [onUpdateActionWithInfo],
  );

  // Unified "direct" update action shared by the toolbox update reminder and
  // the new top-right Update button. Unlike onUpdateAction it never opens the
  // changelog (UpdatePreview): hot updates restart immediately and major
  // updates jump straight into the download/verify modal. The changelog still
  // auto-pops after the update via the featured changelog path.
  const onUpdateActionDirect = useCallback(() => {
    if (appUpdateInfo.status === EAppUpdateStatus.updateIncomplete) {
      showUpdateInCompleteDialog({});
      return;
    }
    if (appUpdateInfo.status === EAppUpdateStatus.manualInstall) {
      navigation.pushModal(EModalRoutes.AppUpdateModal, {
        screen: EAppUpdateRoutes.ManualInstall,
      });
      return;
    }
    const fileType = getUpdateFileType({
      latestVersion: appUpdateInfo.latestVersion,
      jsBundleVersion: appUpdateInfo.jsBundleVersion,
    });
    if (fileType === EUpdateFileType.jsBundle) {
      // Hot update only surfaces once the bundle is silently downloaded
      // (status === ready); clicking applies it and restarts. For any other
      // status (e.g. a manual hot update not yet downloaded, or a re-update),
      // fall back to the download/verify flow — preserving the re-update path.
      if (appUpdateInfo.status === EAppUpdateStatus.ready) {
        void installPackage(
          () => {},
          () => {
            if (!isAutoUpdateStrategy(appUpdateInfo.updateStrategy)) {
              showUpdateInCompleteDialog({});
            }
          },
          { userInitiated: true, installSource: 'legacy' },
        );
        return;
      }
      if (appUpdateInfo.status === EAppUpdateStatus.notify) {
        void downloadPackage();
      } else if (appUpdateInfo.status === EAppUpdateStatus.downloadASCFailed) {
        void downloadASC();
      } else if (
        [
          EAppUpdateStatus.done,
          EAppUpdateStatus.failed,
          EAppUpdateStatus.downloadPackageFailed,
          EAppUpdateStatus.verifyASCFailed,
          EAppUpdateStatus.verifyPackageFailed,
        ].includes(appUpdateInfo.status)
      ) {
        void downloadPackage({ userInitiated: true });
      }
      toDownloadAndVerifyPage();
      return;
    }
    // Major version (appShell). App Store builds open the store; direct-channel
    // builds start the download (when still at notify) and open the modal.
    if (appUpdateInfo.storeUrl?.startsWith('https://')) {
      // Server-driven store URL must reach the store app via the system
      // browser; in-app browsers never trigger universal links.
      openUrlExternal(appUpdateInfo.storeUrl, { useSystemBrowser: true });
      return;
    }
    if (appUpdateInfo.downloadUrl || appUpdateInfo.jsBundle?.downloadUrl) {
      if (appUpdateInfo.status === EAppUpdateStatus.notify) {
        void downloadPackage();
      } else if (appUpdateInfo.status === EAppUpdateStatus.downloadASCFailed) {
        void downloadASC();
      } else if (
        [
          EAppUpdateStatus.done,
          EAppUpdateStatus.failed,
          EAppUpdateStatus.downloadPackageFailed,
          EAppUpdateStatus.verifyASCFailed,
          EAppUpdateStatus.verifyPackageFailed,
        ].includes(appUpdateInfo.status)
      ) {
        void downloadPackage({ userInitiated: true });
      }
      toDownloadAndVerifyPage();
    }
  }, [
    appUpdateInfo.status,
    appUpdateInfo.updateStrategy,
    appUpdateInfo.latestVersion,
    appUpdateInfo.jsBundleVersion,
    appUpdateInfo.storeUrl,
    appUpdateInfo.downloadUrl,
    appUpdateInfo.jsBundle?.downloadUrl,
    downloadASC,
    downloadPackage,
    installPackage,
    navigation,
    showUpdateInCompleteDialog,
    toDownloadAndVerifyPage,
  ]);

  return useMemo(() => {
    const { shouldUpdate, fileType } = isNeedUpdate({
      latestVersion: appUpdateInfo.latestVersion,
      jsBundleVersion: appUpdateInfo.jsBundleVersion,
      status: appUpdateInfo.status,
    });
    return {
      isNeedUpdate: shouldUpdate,
      updateFileType: fileType,
      data: appUpdateInfo,
      onUpdateAction,
      onUpdateActionWithInfo,
      onUpdateActionDirect,
      toUpdatePreviewPage,
      onViewReleaseInfo,
      checkForUpdates,
      downloadPackage,
    };
  }, [
    appUpdateInfo,
    checkForUpdates,
    downloadPackage,
    onUpdateAction,
    onUpdateActionWithInfo,
    onUpdateActionDirect,
    onViewReleaseInfo,
    toUpdatePreviewPage,
  ]);
};

// Re-export utilities to keep import paths simple for consumers that
// previously pulled these from `UpdateReminder/hooks` or directly from
// `./useAppUpdate`. Companion modules now own the implementations; this
// file is the orchestration + barrel.
export {
  canShowDesktopPackageDetails,
  isAppUpdateStarted,
  isAutoUpdateStrategy,
  isForceUpdateStrategy,
  isShowAppUpdateUIWhenUpdating,
  getUpdateReminderActionLabelId,
  isToolboxUpdateIndicatorRedundant,
} from './updateStrategy';
export { useDownloadPackage } from './useDownloadPackage';
export {
  computeDownloadRetryDelayMs,
  runDownloadWithRetry,
} from './updateRetry';
export {
  buildSoftwareUpdateParams,
  ensureUpdateAttemptId,
  rotateUpdateAttemptId,
  getUpdateAttemptId,
  getUpdatePlatform,
  asOptionalString,
  asString,
} from './updateAnalytics';
