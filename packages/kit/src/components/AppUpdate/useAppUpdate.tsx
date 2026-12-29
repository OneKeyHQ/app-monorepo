import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { acquireDeferredGuideBlocker } from '@onekeyhq/components/src/hooks/useDeferredGuideBlocker';
import { useAppUpdatePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  getUpdateFileType,
  isNeedUpdate,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { wireMode } from '@onekeyhq/shared/src/appUpdate/policy';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { getUpdateError } from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import {
  prepareUpdatePreview,
  tryShowFeaturedDialog,
} from '../../views/AppUpdate/dialogs/tryShowFeaturedDialog';

import { useAppUpdateForegroundEffects } from './AppUpdateForeground';
import { openDesktopUpdateDetails } from './openDesktopUpdateDetails';
import { openUpdateStore } from './updateDialogs';
import { capsuleRouteFacts, isForceUpdateStrategy } from './updateStrategy';
import {
  getForceVersion,
  presentDesktopForce,
} from './useDesktopUpdateHandoff';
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

  const openPreview = useCallback(
    async (
      isFull = false,
      params?: {
        latestVersion?: string;
        isForceUpdate?: boolean;
        status?: EAppUpdateStatus;
      },
      canOpen?: (live: IAppUpdateInfo) => Promise<boolean>,
    ) => {
      const release = platformEnv.isDesktop
        ? acquireDeferredGuideBlocker()
        : undefined;
      try {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        const snapshot =
          await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
        const showFeatured = await prepareUpdatePreview(
          snapshot,
          !!params?.isForceUpdate,
        );
        const currentAppUpdateInfo =
          showFeatured || canOpen
            ? await backgroundApiProxy.serviceAppUpdate.getUpdateInfo()
            : snapshot;
        if (canOpen && !(await canOpen(currentAppUpdateInfo))) return false;
        const effectiveStatus = currentAppUpdateInfo.status;
        await Machine.flow(
          'CapsuleRoute',
          capsuleRouteFacts(
            currentAppUpdateInfo,
            !!params?.isForceUpdate,
            effectiveStatus,
          ),
          {
            Capsule: async () => {
              await openDesktopUpdateDetails(currentAppUpdateInfo, {
                source: 'preview',
                formatMessage: (descriptor) => intl.formatMessage(descriptor),
                waitForOverlayExit: true,
              });
            },
            Standard: () => {
              // The desktop menu already owns its guarded presentation. Other
              // entry points can become mandatory while the overlay exits.
              const version =
                platformEnv.isDesktop &&
                !canOpen &&
                getForceVersion(currentAppUpdateInfo);
              const show = (live: IAppUpdateInfo) => {
                if (showFeatured?.()) return true;
                const full = !!version || isFull;
                const pushModal = full
                  ? navigation.pushFullModal
                  : navigation.pushModal;
                pushModal(EModalRoutes.AppUpdateModal, {
                  screen: EAppUpdateRoutes.UpdatePreview,
                  params: {
                    ...params,
                    latestVersion:
                      version || params?.latestVersion || live.latestVersion,
                    isForceUpdate:
                      !!version ||
                      (params?.isForceUpdate ??
                        isForceUpdateStrategy(live.updateStrategy)),
                    autoClose: full,
                  },
                });
                return true;
              };
              return version
                ? presentDesktopForce(version, show)
                : show(currentAppUpdateInfo);
            },
          },
        );
        return true;
      } finally {
        release?.();
      }
    },
    [intl, navigation.pushFullModal, navigation.pushModal],
  );

  const toUpdatePreviewPage = useCallback(
    (
      isFull = false,
      params?: {
        latestVersion?: string;
        isForceUpdate?: boolean;
        status?: EAppUpdateStatus;
      },
    ) => {
      void openPreview(isFull, params).catch((error) =>
        defaultLogger.app.appUpdate.log(getUpdateError(error, 'download').code),
      );
    },
    [openPreview],
  );

  const toDownloadAndVerifyPage = useCallback(
    (
      isForceUpdate = isForceUpdateStrategy(appUpdateInfo.updateStrategy),
      snapshot?: IAppUpdateInfo,
    ) => {
      const target = snapshot ?? appUpdateInfo;
      Machine.flow('CapsuleRoute', capsuleRouteFacts(target, isForceUpdate), {
        Capsule: () => {
          void openDesktopUpdateDetails(target, {
            source: 'download-verify',
            formatMessage: (descriptor) => intl.formatMessage(descriptor),
          });
        },
        Standard: () => {
          navigation.pushModal(EModalRoutes.AppUpdateModal, {
            screen: EAppUpdateRoutes.DownloadVerify,
            params: {
              isForceUpdate,
            },
          });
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
    requestTransfer,
    downloadPackage,
    installPackage,
    showUpdateInCompleteDialog,
  } = useDownloadPackage();

  const onUpdateActionWithInfo = useCallback(
    (
      snapshot?: IAppUpdateInfo,
      canOpen?: (live: IAppUpdateInfo) => Promise<boolean>,
    ) => {
      const current = snapshot ?? appUpdateInfo;
      const force = isForceUpdateStrategy(current.updateStrategy);
      const version =
        platformEnv.isDesktop && canOpen && getForceVersion(current);
      return Machine.flow(
        'OpenUpdate',
        { status: current.status, forcedMenu: !!version },
        {
          Preview: () => {
            if (version && canOpen) {
              return presentDesktopForce(
                version,
                () =>
                  openPreview(
                    true,
                    { latestVersion: version, isForceUpdate: true },
                    canOpen,
                  ),
                'menu',
              ).then(() => undefined);
            }
            const full = isFullModal || (snapshot !== undefined && force);
            const params = snapshot
              ? {
                  latestVersion: current.latestVersion,
                  isForceUpdate: force,
                  status: current.status,
                }
              : undefined;
            if (canOpen)
              return openPreview(full, params, canOpen).then(() => undefined);
            return toUpdatePreviewPage(full, params);
          },
          Incomplete: () => {
            showUpdateInCompleteDialog({ intent: updateIntent(current) });
          },
          Manual: () => {
            navigation.pushModal(EModalRoutes.AppUpdateModal, {
              screen: EAppUpdateRoutes.ManualInstall,
            });
          },
          Details: () => {
            toDownloadAndVerifyPage(force, snapshot);
          },
        },
      );
    },
    [
      appUpdateInfo,
      isFullModal,
      navigation,
      openPreview,
      showUpdateInCompleteDialog,
      toDownloadAndVerifyPage,
      toUpdatePreviewPage,
    ],
  );

  const onUpdateAction = useCallback(() => {
    void onUpdateActionWithInfo();
  }, [onUpdateActionWithInfo]);

  // Unified "direct" update action shared by the toolbox update reminder and
  // the new top-right Update button. Unlike onUpdateAction it never opens the
  // changelog (UpdatePreview): hot updates restart immediately and major
  // updates jump straight into the download/verify modal. The changelog still
  // auto-pops after the update via the featured changelog path.
  const onUpdateActionDirect = useCallback(() => {
    const fileType = getUpdateFileType({
      latestVersion: appUpdateInfo.latestVersion,
      jsBundleVersion: appUpdateInfo.jsBundleVersion,
    });
    const storeUrl = appUpdateInfo.storeUrl;
    Machine.flow(
      'DirectUpdate',
      {
        status: appUpdateInfo.status,
        bundle: fileType === EUpdateFileType.jsBundle,
        store: !!storeUrl?.startsWith('https://'),
        source: !!(
          appUpdateInfo.downloadUrl || appUpdateInfo.jsBundle?.downloadUrl
        ),
      },
      {
        Incomplete: () => {
          showUpdateInCompleteDialog({ intent: updateIntent(appUpdateInfo) });
        },
        Manual: () => {
          navigation.pushModal(EModalRoutes.AppUpdateModal, {
            screen: EAppUpdateRoutes.ManualInstall,
          });
        },
        Transfer: () => {
          void requestTransfer(
            appUpdateInfo.status,
            updateIntent(appUpdateInfo),
          );
          toDownloadAndVerifyPage();
        },
        Restart: () => {
          void installPackage(
            () => {},
            () => {
              Machine.flow(
                'IsAuto',
                { mode: wireMode(appUpdateInfo.updateStrategy) },
                {
                  true: () => undefined,
                  false: () =>
                    showUpdateInCompleteDialog({
                      intent: updateIntent({
                        ...appUpdateInfo,
                        downloadedEvent: undefined,
                        readyAt: undefined,
                      }),
                    }),
                },
              );
            },
            {
              userInitiated: true,
              installSource: 'legacy',
              intent: updateIntent(appUpdateInfo),
            },
          );
        },
        Store: () => {
          if (storeUrl?.startsWith('https://'))
            void openUpdateStore(
              storeUrl,
              isForceUpdateStrategy(appUpdateInfo.updateStrategy),
            );
        },
        Ignore: () => {},
      },
    );
  }, [
    appUpdateInfo,
    requestTransfer,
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

export function renderSettingsVersionItem<T>(
  {
    data,
    isNeedUpdate: needUpdate,
  }: Pick<ReturnType<typeof useAppUpdateInfo>, 'data' | 'isNeedUpdate'>,
  views: { Upgrade: () => T; Current: () => T },
) {
  return Machine.flow(
    'SettingsVersionItem',
    {
      needUpdate,
      mode: wireMode(data.updateStrategy),
      ready: data.status === EAppUpdateStatus.ready,
      manualInstall: data.status === EAppUpdateStatus.manualInstall,
    },
    views,
  );
}

export function renderVersionNotice<T>(
  facts: {
    missing: boolean;
    sameApp: boolean;
    sameBundle: boolean;
    hidden: boolean;
  },
  render: () => T,
) {
  return Machine.flow('VersionUpToDate', facts, {
    true: render,
    false: () => null,
  });
}
