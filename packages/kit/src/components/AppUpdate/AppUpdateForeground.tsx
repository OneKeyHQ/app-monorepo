import { useCallback, useEffect, useRef } from 'react';

import { useIntl } from 'react-intl';
import { AppState } from 'react-native';

import { Dialog, Toast } from '@onekeyhq/components';
import { acquireDeferredGuideBlocker } from '@onekeyhq/components/src/hooks/useDeferredGuideBlocker';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import {
  useAppIsLockedAtom,
  useAppUpdatePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  type IAppUpdateInfo,
  getUpdateFileType,
  isFirstLaunchAfterUpdated,
  isNeedUpdate,
  isStoreUpdateChannel,
  isWhatsNewShown,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import {
  Machine,
  Event as PolicyEvent,
  State as PolicyState,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  type IRecoveryStep,
  wireMode,
} from '@onekeyhq/shared/src/appUpdate/policy';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  createUpdateError,
  getUpdateError,
  isRetryableUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';
import { sidePanelUiState } from '@onekeyhq/shared/src/utils/sidePanelUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';
import { runAfterTokensDone } from '../../hooks/useRunAfterTokensDone';
import { whenAppUnlocked } from '../../utils/passwordUtils';
import {
  prepareFeaturedDialog,
  prepareUpdatePreview,
} from '../../views/AppUpdate/dialogs/tryShowFeaturedDialog';

import { runFromSnapshot } from './commandClient';
import {
  isDesktopUpdateDetailsOpen,
  openDesktopUpdateDetails,
} from './openDesktopUpdateDetails';
import { presentationIntent, runReleaseAssessment } from './releaseAssessment';
import { buildSoftwareUpdateParams } from './updateAnalytics';
// OK-55397: showSilentUpdateDialogUI no longer used — silent updates are
// applied via a pending install task on restart instead of a "ready" dialog.
import { openUpdateStore, showUpdateDialogUI } from './updateDialogs';
import { getInFlightDownloadPackage } from './updateMutex';
import {
  canShowDesktopPackageDetails,
  capsuleRouteFacts,
  isAppUpdateStarted,
  isAutoUpdateStrategy,
  isForceUpdateStrategy,
} from './updateStrategy';
import {
  getForceVersion,
  hasPendingDesktopForce,
  presentDesktopForce,
  useDesktopForceOwner,
  useDesktopForceUpdateHandoff,
} from './useDesktopUpdateHandoff';
import {
  installReadyBundle,
  runWithInstallPackageLock,
  useDownloadPackage,
} from './useDownloadPackage';

// Module-level guard so the first-launch dispatch effect fires exactly
// once across the lifetime of the app, even if AppUpdateForeground is
// remounted (StrictMode / hot reload). Independent from the
// component-local `cancelled` flag which only protects against in-flight
// awaits after unmount.
let didRunFirstLaunchDispatch = false;
let desktopUpdateBanner: { version: string; expiresAt?: number } | undefined;

export function peekDesktopUpdateBanner():
  | { version: string; expiresAt?: number }
  | undefined {
  if (
    desktopUpdateBanner?.expiresAt &&
    desktopUpdateBanner.expiresAt <= Date.now()
  ) {
    desktopUpdateBanner = undefined;
  }
  return desktopUpdateBanner;
}

export function startDesktopUpdateBanner():
  | { version: string; expiresAt: number }
  | undefined {
  const banner = peekDesktopUpdateBanner();
  if (!banner) return undefined;
  banner.expiresAt ??= Date.now() + 6000;
  return { version: banner.version, expiresAt: banner.expiresAt };
}

export function consumeDesktopUpdateBanner(version: string) {
  if (peekDesktopUpdateBanner()?.version === version) {
    desktopUpdateBanner = undefined;
  }
}
const LOG_ARCHIVE_CLEANUP_CUTOFF_MS = Date.now();

function isReadyForcedBundle(info: IAppUpdateInfo) {
  return (
    info.status === EAppUpdateStatus.ready &&
    isForceUpdateStrategy(info.updateStrategy) &&
    !info.isRollbackTarget &&
    getUpdateFileType(info) === EUpdateFileType.jsBundle
  );
}

function canPromptForce(info: IAppUpdateInfo) {
  return info.status === EAppUpdateStatus.notify || isReadyForcedBundle(info);
}

/**
 * OK-58962: on the extension every UI surface is its own page load, so a window
 * opened purely to host a DApp approval boots the same first-launch dispatch as
 * the wallet and pops the post-update changelog over the signing screen.
 * ServiceDApp is the standalone window's sole opener, so it stands down
 * unconditionally; the side panel is a normal wallet surface, so it stands down
 * only while it is actually hosting an approval.
 */
async function shouldDeferPostUpdateUi(): Promise<boolean> {
  return Machine.flow(
    'PostUpdateSurface',
    {
      standalone: !!platformEnv.isExtensionUiStandaloneWindow,
      panel: !!platformEnv.isExtensionUiSidePanel,
      // A pushed modal can precede the DApp service's approval record.
      pushed:
        !!platformEnv.isExtensionUiSidePanel &&
        !!sidePanelUiState.hasReceivedPushedModal,
    },
    {
      Defer: async () => true,
      Continue: async () => false,
      ReadApproval: () =>
        backgroundApiProxy.serviceDApp.hasPendingDappRequest(),
    },
  );
}

// Bootstrap owns the foreground listeners. The service arbitrates simultaneous
// resume requests and the hook runs the selected stage under the native mutex.
export function useAppUpdateForegroundEffects(enabled = true) {
  const intl = useIntl();
  const themeVariant = useThemeVariant();
  const navigation = useAppNavigation();
  const dialog = Dialog;
  const [appUpdateInfo] = useAppUpdatePersistAtom();
  const [isAppLocked] = useAppIsLockedAtom();
  const handoffForce = useDesktopForceUpdateHandoff(navigation.pushFullModal);
  useDesktopForceOwner(
    enabled && !!platformEnv.isDesktop,
    getForceVersion(appUpdateInfo),
    whenAppUnlocked,
  );
  const previousUpdate = useRef(appUpdateInfo);
  useEffect(() => {
    if (!enabled || !platformEnv.isDesktop) return;
    const previous = previousUpdate.current;
    previousUpdate.current = appUpdateInfo;
    const forceVersion = getForceVersion(appUpdateInfo);
    // A store redirect may never admit a download or notify its caller.
    Machine.flow(
      'CapsuleForce',
      {
        forced: !!forceVersion,
        open: isDesktopUpdateDetailsOpen(),
        shell:
          getUpdateFileType(previous) === EUpdateFileType.appShell &&
          getUpdateFileType(appUpdateInfo) === EUpdateFileType.appShell,
        active: previous.status !== EAppUpdateStatus.done,
        wasForced: previous.updateStrategy === EUpdateStrategy.force,
        replacing:
          previous.latestVersion !== forceVersion &&
          hasPendingDesktopForce(getForceVersion(previous)),
      },
      {
        true: () => {
          if (forceVersion) void handoffForce(forceVersion);
        },
        false: () => undefined,
      },
    );
  }, [enabled, appUpdateInfo, handoffForce]);
  const lockedRef = useRef(isAppLocked);
  lockedRef.current = isAppLocked;
  useEffect(() => {
    const onLock = () => {
      lockedRef.current = true;
    };
    const onUnlock = () => {
      lockedRef.current = false;
    };
    appEventBus.on(EAppEventBusNames.LockApp, onLock);
    appEventBus.on(EAppEventBusNames.UnlockApp, onUnlock);
    return () => {
      appEventBus.off(EAppEventBusNames.LockApp, onLock);
      appEventBus.off(EAppEventBusNames.UnlockApp, onUnlock);
    };
  }, []);
  const guideBlockerReleases = useRef(new Set<() => void>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const releases = guideBlockerReleases.current;
    return () => {
      mounted.current = false;
      releases.forEach((release) => release());
    };
  }, []);
  const holdDeferredGuides = useCallback(() => {
    if (!mounted.current) return () => undefined;
    const releaseBlocker = acquireDeferredGuideBlocker();
    const release = () => {
      releaseBlocker();
      guideBlockerReleases.current.delete(release);
    };
    guideBlockerReleases.current.add(release);
    return release;
  }, []);
  const scheduleUpdateUi = useCallback(
    (task: () => void | Promise<void>, delayMs = 0) => {
      // Keep guides deferred across the gap before the next dialog or route
      // owns the screen. Unmount also releases every outstanding UI hold.
      const release = holdDeferredGuides();
      setTimeout(async () => {
        try {
          if (mounted.current) await task();
        } finally {
          release();
        }
      }, delayMs);
    },
    [holdDeferredGuides],
  );
  const {
    downloadPackage: downloadUpdatePackage,
    resumeTransfer,
    verifyPackage,
    verifyASC,
    downloadASC,
    installPackage,
    showUpdateInCompleteDialog,
  } = useDownloadPackage();
  const showUpdateInCompleteDialogWhenUnlocked = useCallback(
    (payload: { intent: string }) => {
      const intent = payload?.intent;
      const release = holdDeferredGuides();
      void (async () => {
        try {
          await whenAppUnlocked();
          if (!mounted.current) return;
          const live =
            await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
          Machine.flow(
            'IncompleteDialog',
            {
              same: updateIntent(live) === intent,
              status: live.status,
              locked: await backgroundApiProxy.serviceApp.isAppLocked(),
            },
            {
              true: () => {
                if (mounted.current) showUpdateInCompleteDialog({ intent });
              },
              false: () => undefined,
            },
          );
        } catch (error) {
          defaultLogger.app.appUpdate.log(
            `Missing-package prompt deferred: ${
              getUpdateError(error, 'download').code
            }`,
          );
        } finally {
          release();
        }
      })();
    },
    [holdDeferredGuides, showUpdateInCompleteDialog],
  );

  const prepareReleaseInfo = useCallback(
    async (bundle: boolean) => {
      if (platformEnv.isE2E) return () => undefined;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      const showFeatured = await prepareFeaturedDialog(false);
      return () => {
        if (showFeatured?.()) return;
        navigation.pushModal(EModalRoutes.AppUpdateModal, {
          screen: EAppUpdateRoutes.WhatsNew,
          params: { bundle },
        });
      };
    },
    [navigation],
  );

  const toUpdatePreviewPage = useCallback(
    (
      isFull = false,
      params?: { latestVersion?: string; isForceUpdate?: boolean },
      guard?: (live: IAppUpdateInfo) => boolean,
      onPresented?: () => void,
    ) => {
      scheduleUpdateUi(async () => {
        const snapshot =
          await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
        const showFeatured = await prepareUpdatePreview(
          snapshot,
          !!params?.isForceUpdate,
        );
        const currentAppUpdateInfo =
          showFeatured || guard
            ? await backgroundApiProxy.serviceAppUpdate.getUpdateInfo()
            : snapshot;
        const desktopForce =
          platformEnv.isDesktop && params?.isForceUpdate
            ? getForceVersion(currentAppUpdateInfo)
            : undefined;
        await Machine.flow(
          'GuardRevision',
          {
            same:
              mounted.current &&
              (!guard || (guard(snapshot) && guard(currentAppUpdateInfo))),
          },
          {
            Discard: async () => undefined,
            Commit: async () =>
              Machine.flow(
                'CapsuleRoute',
                capsuleRouteFacts(
                  currentAppUpdateInfo,
                  !!params?.isForceUpdate,
                  currentAppUpdateInfo.status,
                ),
                {
                  Capsule: async () => {
                    if (
                      await openDesktopUpdateDetails(currentAppUpdateInfo, {
                        source: 'foreground',
                        formatMessage: (descriptor) =>
                          intl.formatMessage(descriptor),
                        waitForOverlayExit: true,
                      })
                    )
                      onPresented?.();
                  },
                  Standard: async () => {
                    const show = (live: IAppUpdateInfo) => {
                      if (!mounted.current || (guard && !guard(live)))
                        return false;
                      if (showFeatured?.()) return true;
                      const pushModal = isFull
                        ? navigation.pushFullModal
                        : navigation.pushModal;
                      pushModal(EModalRoutes.AppUpdateModal, {
                        screen: EAppUpdateRoutes.UpdatePreview,
                        params: {
                          latestVersion:
                            params?.latestVersion ?? live.latestVersion,
                          isForceUpdate:
                            params?.isForceUpdate ??
                            isForceUpdateStrategy(appUpdateInfo.updateStrategy),
                          autoClose: isFull,
                          ...params,
                        },
                      });
                      return true;
                    };
                    const shown = desktopForce
                      ? await presentDesktopForce(desktopForce, show)
                      : show(currentAppUpdateInfo);
                    if (shown) onPresented?.();
                  },
                },
              ),
          },
        );
      }, 0);
    },
    [appUpdateInfo.updateStrategy, intl, navigation, scheduleUpdateUi],
  );

  const onForceUpdate = useCallback(
    (
      latestVersion: string | undefined,
      guard?: (live: IAppUpdateInfo) => boolean,
      onPresented?: () => void,
    ) =>
      toUpdatePreviewPage(
        true,
        { latestVersion, isForceUpdate: true },
        (live) =>
          live.latestVersion === latestVersion &&
          live.status !== EAppUpdateStatus.done &&
          isForceUpdateStrategy(live.updateStrategy) &&
          (!guard || guard(live)),
        onPresented,
      ),
    [toUpdatePreviewPage],
  );
  const downloadPackage = useCallback(
    (intent?: string) =>
      downloadUpdatePackage({ onForceUpdate, intent, automatic: true }),
    [downloadUpdatePackage, onForceUpdate],
  );

  const showUpdateDialog = useCallback(
    (isFull: boolean, params: IAppUpdateInfo) => {
      scheduleUpdateUi(async () => {
        await whenAppUnlocked();
        const service = backgroundApiProxy.serviceAppUpdate;
        const owner = {
          intent: updateIntent(params),
          status: params.status,
          storeUrl: params.storeUrl,
        };
        const readPrompt = async () => {
          const checks = await Promise.all([
            service.getUpdateInfo(),
            backgroundApiProxy.serviceApp.isAppLocked(),
          ]).catch((error: unknown) => {
            defaultLogger.app.appUpdate.log(
              getUpdateError(error, 'download').code,
            );
          });
          if (!checks) return undefined;
          const [live, locked] = checks;
          return {
            live,
            locked,
            same:
              mounted.current &&
              updateIntent(live) === owner.intent &&
              live.status === owner.status &&
              live.storeUrl === owner.storeUrl,
          };
        };
        const withPrompt = async (
          act: (live: IAppUpdateInfo) => void | Promise<void>,
        ) => {
          const snapshot = await readPrompt();
          if (!snapshot) return;
          const { same, locked, live } = snapshot;
          await Machine.flow(
            'PromptOwner',
            { same, locked },
            {
              true: () => act(live),
              false: () => undefined,
            },
          );
        };
        const readConfirmation = async () => {
          const snapshot = await readPrompt();
          if (!snapshot) return undefined;
          const { live, same, locked } = snapshot;
          return {
            live,
            facts: {
              same,
              locked,
              notified: owner.status === EAppUpdateStatus.notify,
              sameRelease:
                mounted.current &&
                presentationIntent(live) === presentationIntent(params),
              details: canShowDesktopPackageDetails(live),
              started: isAppUpdateStarted(live.status),
            },
          };
        };
        const confirm = async () => {
          const snapshot = await readConfirmation();
          if (!snapshot) return;
          const { live, facts } = snapshot;
          await Machine.flow('CapsuleConfirm', facts, {
            Discard: () => undefined,
            Details: async () => {
              defaultLogger.app.component.confirmedInUpdateDialog();
              await openDesktopUpdateDetails(live, {
                source: 'foreground',
                formatMessage: (descriptor) => intl.formatMessage(descriptor),
                waitForOverlayExit: true,
                canPresent: async () => {
                  const current = await readConfirmation();
                  return (
                    !!current &&
                    Machine.flow('CapsuleConfirm', current.facts, {
                      Details: () => true,
                      Discard: () => false,
                      Confirm: () => false,
                    })
                  );
                },
              });
            },
            Confirm: () => {
              defaultLogger.app.component.confirmedInUpdateDialog();
              return Machine.flow(
                'ConfirmDialog',
                {
                  extension: !!platformEnv.isExtension,
                  shell: getUpdateFileType(live) === EUpdateFileType.appShell,
                  store: !!live.storeUrl,
                },
                {
                  Store: () => {
                    if (live.storeUrl) void openUpdateStore(live.storeUrl);
                  },
                  CheckLive: () =>
                    Machine.flow(
                      'LivePage',
                      { status: live.status },
                      {
                        Verified: () => {
                          navigation.pushModal(EModalRoutes.AppUpdateModal, {
                            screen: EAppUpdateRoutes.DownloadVerify,
                            params: {
                              isForceUpdate: isForceUpdateStrategy(
                                live.updateStrategy,
                              ),
                            },
                          });
                        },
                        Preview: () => toUpdatePreviewPage(isFull, live),
                      },
                    ),
                },
              );
            },
          });
        };
        await runFromSnapshot(PolicyState.Offer, PolicyEvent.Refresh, {
          onReadPrompt: async () => {
            const snapshot = await readPrompt();
            if (!snapshot) return PolicyEvent.Replaced;
            const { same, locked } = snapshot;
            return PolicyEvent[Machine.rules.RevisionResult({ same, locked })];
          },
          onShowOffer: async () => {
            await withPrompt((current) =>
              showUpdateDialogUI({
                owner,
                dialog,
                intl,
                themeVariant,
                store:
                  getUpdateFileType(current) === EUpdateFileType.appShell &&
                  !!current.storeUrl,
                summary: current.summary ?? '',
                lastUpdateDialogShownAt: current.lastUpdateDialogShownAt,
                onConfirm: () => scheduleUpdateUi(confirm, 120),
              }),
            );
            return null;
          },
        });
      }, 0);
    },
    [
      dialog,
      intl,
      navigation,
      scheduleUpdateUi,
      themeVariant,
      toUpdatePreviewPage,
    ],
  );

  const checkForUpdates = useCallback(async () => {
    defaultLogger.app.appUpdate.startCheckForUpdatesOnly();
    const response =
      await backgroundApiProxy.serviceAppUpdate.fetchAppUpdateInfo(true);
    const { shouldUpdate, fileType, isRollback } = isNeedUpdate({
      latestVersion: response?.latestVersion,
      jsBundleVersion: response?.jsBundleVersion,
      status: response?.status,
    });
    return {
      isNeedUpdate: shouldUpdate,
      isRollback,
      updateFileType: fileType,
      response,
    };
  }, []);

  // First-launch dispatch — runs once per app lifecycle.
  useEffect(() => {
    if (!enabled) return undefined;
    if (didRunFirstLaunchDispatch) return;
    didRunFirstLaunchDispatch = true;
    const releaseStartup = holdDeferredGuides();

    // An open preview follows the live release. A queued preview is pinned to
    // its artifact, so a newer forced release must be allowed to replace it.
    let forcePreview: { intent: string; presented: boolean } | undefined;
    const pendingDesktopForce = () =>
      !!(platformEnv.isDesktop && forcePreview && !forcePreview.presented);
    const prompted = (current: IAppUpdateInfo) =>
      !!forcePreview &&
      (forcePreview.presented ||
        !isForceUpdateStrategy(current.updateStrategy) ||
        (!platformEnv.isDesktop &&
          forcePreview.intent === presentationIntent(current)));
    let cancelled = false;
    const completion = new AbortController();
    let hasTriggeredUpdateCheck = false;
    let cleanupUpdateCheck: (() => void) | undefined;
    let cleanupPruneStaleArtifacts: (() => void) | undefined;
    let awaitingUpdateCheck = false;

    const force = (current: IAppUpdateInfo) => {
      if (cancelled || forcePreview?.presented) return;
      // A pending desktop request can still fail. Let the refreshed check
      // retry the same guard and share only an actual presentation.
      const intent = presentationIntent(current);
      const preview =
        forcePreview?.intent === intent
          ? forcePreview
          : { intent, presented: false };
      forcePreview = preview;
      onForceUpdate(
        current.latestVersion,
        (live) =>
          !cancelled &&
          forcePreview === preview &&
          presentationIntent(live) === preview.intent,
        () => {
          preview.presented = true;
        },
      );
    };
    const fetchUpdateInfo = (_trigger: string) => {
      const prompt = (current: IAppUpdateInfo) => {
        Machine.flow(
          'OfferHost',
          { host: !!(platformEnv.isNative || platformEnv.isDesktop) },
          {
            true: () => {
              if (!cancelled)
                scheduleUpdateUi(() => showUpdateDialog(false, current), 200);
            },
            false: () => undefined,
          },
        );
      };
      void runReleaseAssessment({
        readRelease: async () => {
          const release = await checkForUpdates();
          return {
            current: !cancelled,
            release: release.response
              ? {
                  response: release.response,
                  isNeedUpdate: !!release.isNeedUpdate,
                  pendingForce:
                    pendingDesktopForce() ||
                    isReadyForcedBundle(release.response),
                  isRollback: !!release.isRollback,
                  shell: release.updateFileType === EUpdateFileType.appShell,
                  strategy:
                    release.response.updateStrategy ?? EUpdateStrategy.manual,
                }
              : undefined,
          };
        },
        prompted,
        readAutoPreference: (release) =>
          Machine.flow(
            'ReadPreference',
            {
              shell: release.shell,
              desktop: !!platformEnv.isDesktop,
              auto: isAutoUpdateStrategy(release.strategy),
            },
            {
              true: () =>
                backgroundApiProxy.serviceSetting.getEnableAutoDownloadAppUpdate(),
              false: async () => true,
            },
          ),
        onShowStore: prompt,
        onShowOffer: prompt,
        onShowForced: force,
        onShowForcedStore: force,
        onRequestTransfer: (current) => {
          if (!cancelled) void downloadPackage(updateIntent(current));
        },
      })
        .catch((error) =>
          defaultLogger.app.appUpdate.log(
            getUpdateError(error, 'download').code,
          ),
        )
        .finally(releaseStartup);
    };

    const scheduleFetchUpdateInfo = (
      backgroundSyncOnly = false,
      holdGuides = true,
    ) => {
      if (cancelled || hasTriggeredUpdateCheck || cleanupUpdateCheck) return;
      if (holdGuides) awaitingUpdateCheck = true;
      const triggerFetch = (trigger: string) => {
        if (cancelled || hasTriggeredUpdateCheck) return;
        hasTriggeredUpdateCheck = true;
        cleanupUpdateCheck?.();
        cleanupUpdateCheck = undefined;
        if (backgroundSyncOnly) {
          void backgroundApiProxy.serviceAppUpdate
            .fetchAppUpdateInfo(true)
            .then((response) => {
              if (cancelled || !response) {
                return;
              }
              const { shouldUpdate } = isNeedUpdate({
                latestVersion: response.latestVersion,
                jsBundleVersion: response.jsBundleVersion,
                status: response.status,
              });
              const updateStrategy =
                response.updateStrategy ?? EUpdateStrategy.manual;
              Machine.flow(
                'SyncPrompt',
                {
                  prompted: prompted(response),
                  pendingForce:
                    pendingDesktopForce() || isReadyForcedBundle(response),
                  status: response.status,
                  forced: isForceUpdateStrategy(response.updateStrategy),
                  auto: isAutoUpdateStrategy(updateStrategy),
                  update: !!shouldUpdate,
                  host: !!(platformEnv.isNative || platformEnv.isDesktop),
                },
                {
                  Force: () => force(response),
                  Offer: () => {
                    scheduleUpdateUi(() => {
                      showUpdateDialog(false, response);
                    }, 200);
                  },
                  Ignore: () => {},
                },
              );
            })
            .catch((syncError: unknown) => {
              const classified = getUpdateError(syncError, 'download');
              const httpPart =
                classified.httpStatus !== undefined
                  ? ` httpStatus=${classified.httpStatus}`
                  : '';
              defaultLogger.app.appUpdate.log(
                `cold-start background sync failed while paused: code=${classified.code}${httpPart}`,
              );
            })
            .finally(() => {
              if (holdGuides) releaseStartup();
            });
          return;
        }
        fetchUpdateInfo(trigger);
      };
      cleanupUpdateCheck = runAfterTokensDone({
        onRun: (trigger) => triggerFetch(trigger),
      });
    };

    // Read the authoritative persisted state via the service instead of the
    // React-hook snapshot. The hook's `appUpdateInfo` can still be the
    // initial-value placeholder ({status: done, latestVersion: '0.0.0'}) at
    // the moment this empty-deps effect runs on cold start, because jotai's
    // per-key MMKV hydration races against the first paint. When that
    // happens, isFirstLaunchAfterUpdated() returns false on the very launch
    // that *is* the first launch after an update, the post-update "what's
    // new" dialog is skipped, and the module-level didRunFirstLaunchDispatch
    // guard prevents any retry — so the dialog ends up surfacing on the
    // following cold launch instead of the one right after the install.
    void (async () => {
      const service = backgroundApiProxy.serviceAppUpdate;
      const info = await service.reconcileForeground();
      if (cancelled || !info) return;

      const complete = async () => {
        const intent = updateIntent(info);
        const fileType = info.jsBundleVersion
          ? EUpdateFileType.jsBundle
          : EUpdateFileType.appShell;
        let completionCommitted = false;
        let deferredBySurface = false;
        let expiredClaim = false;
        // A bridge call can outlive the activation that requested it. Consume
        // markers only after rechecking the live release and foreground owner.
        const withCurrentRelease = async <T,>(
          proceed: (live: NonNullable<typeof info>) => Promise<T>,
        ): Promise<T | PolicyEvent.Superseded | PolicyEvent.Deferred> => {
          const defer = await shouldDeferPostUpdateUi();
          let lockedDuringRead = false;
          const onLockDuringRead = () => {
            lockedDuringRead = true;
            lockedRef.current = true;
          };
          appEventBus.on(EAppEventBusNames.LockApp, onLockDuringRead);
          let locked = false;
          let live: IAppUpdateInfo;
          try {
            locked =
              !defer &&
              (lockedRef.current ||
                (await backgroundApiProxy.serviceApp.isAppLocked()));
            live = await service.getUpdateInfo();
          } finally {
            appEventBus.off(EAppEventBusNames.LockApp, onLockDuringRead);
          }
          if (cancelled) return PolicyEvent.Deferred;
          return Machine.flow(
            'CompletionCommit',
            {
              same: updateIntent(live) === intent,
              installed: !!isFirstLaunchAfterUpdated(live),
              locked: locked || lockedDuringRead || lockedRef.current,
              defer,
            },
            {
              Wait: () => {
                deferredBySurface = true;
                return PolicyEvent.Deferred as const;
              },
              Superseded: () => PolicyEvent.Superseded as const,
              Unlock: async () => {
                await whenAppUnlocked(completion.signal);
                if (cancelled) return PolicyEvent.Deferred as const;
                return withCurrentRelease(proceed);
              },
              Commit: () => proceed(live),
            },
          );
        };
        let present: () => void = () => undefined;
        const prepare = async (load: () => Promise<() => void>) => {
          try {
            present = await load();
            return PolicyEvent.NoticePrepared as const;
          } catch (error) {
            defaultLogger.app.appUpdate.log(
              getUpdateError(error, 'install').code,
            );
            return PolicyEvent.ActionFailed as const;
          }
        };
        type ICommit =
          | PolicyEvent.Committed
          | PolicyEvent.Deferred
          | PolicyEvent.ActionFailed
          | PolicyEvent.Superseded;
        const commit = async (): Promise<ICommit> => {
          try {
            const claim = await service.claimCompletion(
              intent,
              isWhatsNewShown(),
            );
            const finish = () => {
              if (cancelled) return PolicyEvent.Deferred as const;
              completionCommitted = true;
              awaitingUpdateCheck = true;
              setTimeout(() => {
                if (cancelled) return;
                void Promise.resolve()
                  .then(() => service.refreshUpdateStatus(intent))
                  .then(() => scheduleFetchUpdateInfo())
                  .catch((error: unknown) => {
                    defaultLogger.app.appUpdate.log(
                      getUpdateError(error, 'install').code,
                    );
                    scheduleFetchUpdateInfo(true);
                  });
              }, 250);
              return PolicyEvent.Committed as const;
            };
            return await Machine.act<typeof claim.result, Promise<ICommit>>(
              claim.result,
              {
                Superseded: async () => PolicyEvent.Superseded,
                Deferred: async () => PolicyEvent.Deferred,
                AlreadySeen: async () => finish(),
                Claimed: async () => {
                  let presented = false;
                  try {
                    const renderNotice = (
                      live: NonNullable<typeof info>,
                    ): Promise<ICommit> => {
                      const approval =
                        !!platformEnv.isExtensionUiSidePanel &&
                        sidePanelUiState.hasReceivedPushedModal;
                      return Machine.flow(
                        'NoticeDisplay',
                        {
                          expired: Date.now() >= claim.expires,
                          approval,
                          locked: lockedRef.current,
                        },
                        {
                          Unlock: async () => {
                            await whenAppUnlocked(completion.signal);
                            if (cancelled) return PolicyEvent.Deferred as const;
                            return withCurrentRelease<ICommit>(renderNotice);
                          },
                          Wait: async () => {
                            if (approval) deferredBySurface = true;
                            else expiredClaim = true;
                            return PolicyEvent.Deferred as const;
                          },
                          Present: async () => {
                            present();
                            presented = true;
                            const ack = await service.recordCompletion(
                              intent,
                              claim.id,
                              true,
                            );
                            return Machine.act<typeof ack, ICommit>(ack, {
                              Deferred: () => PolicyEvent.Deferred,
                              Superseded: () => PolicyEvent.Superseded,
                              AlreadySeen: finish,
                              Committed: () => {
                                defaultLogger.app.appUpdate.softwareUpdateResult(
                                  {
                                    ...buildSoftwareUpdateParams(
                                      fileType,
                                      live,
                                      live.currentUpdateAttemptId,
                                    ),
                                    status: 'success',
                                  },
                                );
                                return finish();
                              },
                            });
                          },
                        },
                      );
                    };
                    return await withCurrentRelease<ICommit>(renderNotice);
                  } finally {
                    if (!presented)
                      await service.recordCompletion(intent, claim.id, false);
                  }
                },
              },
            );
          } catch (error) {
            defaultLogger.app.appUpdate.log(
              getUpdateError(error, 'install').code,
            );
            return PolicyEvent.ActionFailed;
          }
        };
        const finalize = (
          command: PolicyEvent.Startup | PolicyEvent.Unlocked,
        ) =>
          runFromSnapshot(PolicyState.AwaitUnlock, command, {
            onFinalize: async () => {
              try {
                return PolicyEvent[
                  Machine.rules.FinalResult({
                    mode: wireMode(info.updateStrategy),
                    rollback: !!info.isRollbackTarget,
                    desktopPackage: Machine.rules.DesktopNotice({
                      desktop: !!platformEnv.isDesktop,
                      shell: fileType === EUpdateFileType.appShell,
                      forced: info.updateStrategy === EUpdateStrategy.force,
                      store: isStoreUpdateChannel(info),
                    }),
                    alreadySeen:
                      await service.wasCompletionShown(isWhatsNewShown()),
                  })
                ];
              } catch (error) {
                defaultLogger.app.appUpdate.log(
                  getUpdateError(error, 'install').code,
                );
                return PolicyEvent.ActionFailed;
              }
            },
            onCommitCompletion: commit,
            onNotifyDesktop: () =>
              prepare(async () => {
                await service.refreshCurrentFeaturedChangelog();
                return () => {
                  if (!info.latestVersion) return;
                  desktopUpdateBanner = { version: info.latestVersion };
                  appEventBus.emit(EAppEventBusNames.AppUpdateCompleted, {
                    version: info.latestVersion,
                  });
                };
              }),
            onShowChangelog: () =>
              prepare(async () => {
                if (fileType === EUpdateFileType.appShell)
                  await service.refreshCurrentFeaturedChangelog();
                return prepareReleaseInfo(
                  fileType === EUpdateFileType.jsBundle,
                );
              }),
          });
        try {
          const defer = await shouldDeferPostUpdateUi();
          const locked =
            !defer && (await backgroundApiProxy.serviceApp.isAppLocked());
          if (cancelled) return;
          await Machine.flow(
            'CompletionGate',
            { defer, locked },
            {
              Defer: () => {
                deferredBySurface = true;
              },
              Finalize: async () => {
                await finalize(PolicyEvent.Startup);
                if (
                  expiredClaim &&
                  !cancelled &&
                  !completionCommitted &&
                  !deferredBySurface
                ) {
                  expiredClaim = false;
                  await withCurrentRelease(() =>
                    finalize(PolicyEvent.Unlocked),
                  );
                }
              },
              Locked: async () => {
                await whenAppUnlocked(completion.signal);
                if (cancelled) return;
                await withCurrentRelease(() => finalize(PolicyEvent.Unlocked));
              },
            },
          );
        } catch (error) {
          defaultLogger.app.appUpdate.log(
            `Post-update completion deferred: ${
              getUpdateError(error, 'install').code
            }`,
          );
        } finally {
          if (!cancelled && !completionCommitted && !deferredBySurface) {
            scheduleFetchUpdateInfo(true);
          }
        }
      };

      const foreground = () => {
        const transfer = {
          intent: updateIntent(info),
          expectedStatus: info.status,
        };
        const forceUpdate = isForceUpdateStrategy(info.updateStrategy);
        const dispatch = () =>
          Machine.flow(
            'Foreground',
            {
              forced: forceUpdate,
              status: info.status,
              retryable:
                !!info.updateError && isRetryableUpdateError(info.updateError),
            },
            {
              Idle: () => {
                scheduleFetchUpdateInfo(true, false);
              },
              Fetch: () => {
                scheduleFetchUpdateInfo();
              },
              downloadPackage: () => {
                void downloadUpdatePackage({
                  ...transfer,
                  onForceUpdate,
                  automatic: true,
                });
              },
              downloadASC: () => {
                void downloadASC(transfer);
              },
              verifyASC: () => {
                void verifyASC(transfer);
              },
              verifyPackage: () => {
                void verifyPackage(transfer);
              },
              Recover: () => {
                void resumeTransfer(onForceUpdate, undefined, () => cancelled);
                scheduleFetchUpdateInfo(true);
              },
              Ready: () => {
                const receipt = info.downloadedEvent;
                Machine.flow(
                  'ColdReady',
                  {
                    prompted: !!forcePreview,
                    silent: info.updateStrategy === EUpdateStrategy.silent,
                    seamless: info.updateStrategy === EUpdateStrategy.seamless,
                    bundle:
                      getUpdateFileType(info) === EUpdateFileType.jsBundle,
                    receipt: !!(receipt?.signature && receipt.sha256),
                  },
                  {
                    Ignore: () => {
                      scheduleFetchUpdateInfo(true, false);
                    },
                    Prompt: () => {
                      scheduleFetchUpdateInfo(true, false);
                      showUpdateDialog(false, info);
                    },
                    InstallBundle: () => {
                      void runWithInstallPackageLock(async () => {
                        try {
                          return {
                            lockUntilRestart: await installReadyBundle(
                              info,
                              receipt,
                            ),
                          };
                        } catch (error: unknown) {
                          const installError = getUpdateError(error, 'install');
                          defaultLogger.app.appUpdate.endInstallPackage(
                            false,
                            createUpdateError(installError),
                          );
                          await Machine.flow(
                            'ReadyError',
                            { code: installError.code },
                            {
                              Reconcile: () =>
                                service
                                  .reconcileAppShellPackage(
                                    platformEnv.isNative
                                      ? {
                                          forceMissing: true,
                                          allowJsBundle: true,
                                          expected: info,
                                        }
                                      : { expected: info },
                                  )
                                  .catch(() => undefined),
                              Invalidate: () =>
                                service
                                  .invalidateCorruptedReadyPackage?.(
                                    installError,
                                    info,
                                  )
                                  .catch(() => undefined),
                              Ignore: () => undefined,
                            },
                          );
                          return { lockUntilRestart: false };
                        }
                      });
                    },
                    Reset: () => {
                      defaultLogger.app.appUpdate.endInstallPackage(
                        false,
                        new Error(
                          'Missing signature or sha256 for seamless install',
                        ),
                      );
                      void backgroundApiProxy.serviceAppUpdate.reset(info);
                    },
                    InstallShell: () => {
                      void installPackage(
                        () => undefined,
                        () => {
                          void service.resetToInComplete(
                            updateIntent(info),
                            info,
                          );
                        },
                        { intent: updateIntent(info) },
                      );
                    },
                  },
                );
              },
            },
          );
        Machine.flow(
          'ColdUI',
          {
            status: info.status,
            forced: forceUpdate,
            auto: isAutoUpdateStrategy(info.updateStrategy),
            bundle: getUpdateFileType(info) === EUpdateFileType.jsBundle,
            desktop: !!platformEnv.isDesktop,
          },
          {
            Incomplete: () =>
              showUpdateInCompleteDialogWhenUnlocked({
                intent: updateIntent(info),
              }),
            Force: () => {
              // Use hydrated force semantics for the first render of the modal.
              force(info);
              dispatch();
            },
            Continue: dispatch,
          },
        );
      };
      await Machine.flow(
        'LaunchRoute',
        { installed: !!isFirstLaunchAfterUpdated(info) },
        {
          Completion: complete,
          Foreground: foreground,
        },
      );
    })()
      .catch((error: unknown) => {
        defaultLogger.app.appUpdate.log(getUpdateError(error, 'install').code);
        if (cancelled) return;
        didRunFirstLaunchDispatch = false;
        // Keep release checks and prompts available. A missing receipt
        // must never authorize another installation.
        scheduleFetchUpdateInfo(true);
      })
      .finally(() => {
        if (!awaitingUpdateCheck) releaseStartup();
      });

    // Cold-start idle sweep of stale download artifacts (old-appVersion OTA
    // bundles + Android APK cache when no update is pending). Deferred to
    // after the first-render token-load settle so it never competes with
    // boot work, and runs at most once per launch (service-side debounce +
    // the module-level didRunFirstLaunchDispatch guard on this effect).
    cleanupPruneStaleArtifacts = runAfterTokensDone({
      onRun: () => {
        if (cancelled) return;
        void backgroundApiProxy.serviceAppUpdate
          .pruneStaleArtifacts(LOG_ARCHIVE_CLEANUP_CUTOFF_MS)
          .catch(() => {
            // pruneStaleArtifacts already swallows internally; this is a
            // belt-and-braces guard so a rejected proxy call can never
            // surface an unhandled rejection.
          });
      },
    });

    return () => {
      cancelled = true;
      completion.abort();
      releaseStartup();
      cleanupUpdateCheck?.();
      cleanupUpdateCheck = undefined;
      cleanupPruneStaleArtifacts?.();
      cleanupPruneStaleArtifacts = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A strategy change can rerender the foreground while an intent waits for
  // the transfer slot or consent. Only disable/unmount cancels that listener.
  const transferActions = useRef({
    downloadPackage,
    onForceUpdate,
    resumeTransfer,
  });
  useEffect(() => {
    transferActions.current = {
      downloadPackage,
      onForceUpdate,
      resumeTransfer,
    };
  }, [downloadPackage, onForceUpdate, resumeTransfer]);

  // The background emits intent. Only the foreground owns the native transfer.
  useEffect(() => {
    if (!enabled) return undefined;
    let disposed = false;
    const handler = (payload: {
      decision: string;
      intent?: string;
      step?: IRecoveryStep;
      recoveryId?: string;
      promptForce?: boolean;
    }) => {
      void (async () => {
        // A recovery event can cross heaps before the failed transfer releases its slot.
        const running = getInFlightDownloadPackage();
        if (running) await running.catch(() => undefined);
        if (disposed) return;
        const { step } = payload;
        await Machine.flow(
          'AutoEntry',
          { recovery: !!step, force: !!payload.promptForce },
          {
            Resume: () =>
              transferActions.current.resumeTransfer(
                transferActions.current.onForceUpdate,
                { step: step!, recoveryId: payload.recoveryId },
                () => disposed,
              ),
            Force: async () => {
              const capturedIntent = payload.intent;
              const showForce = (info: IAppUpdateInfo) => {
                if (!disposed && capturedIntent && info.latestVersion) {
                  transferActions.current.onForceUpdate(
                    info.latestVersion,
                    (live) =>
                      !disposed &&
                      canPromptForce(live) &&
                      updateIntent(live) === capturedIntent,
                  );
                }
              };
              await runReleaseAssessment({
                readRelease: async () => {
                  const info =
                    await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
                  const evaluation = isNeedUpdate({
                    latestVersion: info.latestVersion,
                    jsBundleVersion: info.jsBundleVersion,
                    status: info.status,
                  });
                  return {
                    current:
                      !disposed &&
                      !!capturedIntent &&
                      capturedIntent === updateIntent(info) &&
                      canPromptForce(info),
                    release: {
                      response: info,
                      pendingForce: isReadyForcedBundle(info),
                      isNeedUpdate: !!evaluation.shouldUpdate,
                      isRollback:
                        !!info.isRollbackTarget || !!evaluation.isRollback,
                      shell:
                        getUpdateFileType(info) === EUpdateFileType.appShell,
                      strategy: info.updateStrategy ?? EUpdateStrategy.manual,
                    },
                  };
                },
                readAutoPreference: async () => 'Rejected',
                onShowForced: showForce,
                onShowForcedStore: showForce,
              }).catch((error) =>
                defaultLogger.app.appUpdate.log(
                  getUpdateError(error, 'download').code,
                ),
              );
            },
            Check: async () => {
              const info =
                await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
              const start = () => {
                if (!disposed)
                  return transferActions.current.downloadPackage(
                    payload.intent,
                  );
                return undefined;
              };
              await Machine.flow(
                'AutoStart',
                {
                  same: payload.intent === updateIntent(info),
                  store: isStoreUpdateChannel(info),
                  rollback: !!info.isRollbackTarget,
                  notify: info.status === EAppUpdateStatus.notify,
                  desktopShell:
                    !!platformEnv.isDesktop &&
                    getUpdateFileType(info) === EUpdateFileType.appShell,
                  auto: isAutoUpdateStrategy(info.updateStrategy),
                },
                {
                  Start: start,
                  Ignore: () => undefined,
                  CheckPreference: async () => {
                    const declined = (error: unknown) => {
                      defaultLogger.app.appUpdate.log(
                        getUpdateError(error, 'download').code,
                      );
                      return false;
                    };
                    const enabledByUser =
                      await backgroundApiProxy.serviceSetting
                        .getEnableAutoDownloadAppUpdate()
                        .catch(declined);
                    const allowed = await Machine.flow(
                      'ConsentProbe',
                      { enabled: enabledByUser },
                      {
                        Ignore: () => false,
                        Inspect: () =>
                          backgroundApiProxy.serviceAppUpdate
                            .canDownloadCurrentTarget()
                            .catch(declined),
                      },
                    );
                    await Machine.flow(
                      'AutoConsent',
                      { enabled: enabledByUser, allowed },
                      { Start: start, Ignore: () => undefined },
                    );
                  },
                },
              );
            },
          },
        );
      })().catch((error) =>
        defaultLogger.app.appUpdate.log(getUpdateError(error, 'download').code),
      );
    };
    appEventBus.on(EAppEventBusNames.StartAutoDownloadUpdate, handler);
    return () => {
      disposed = true;
      appEventBus.off(EAppEventBusNames.StartAutoDownloadUpdate, handler);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    const handler = () => {
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.global_update_failed,
        }),
      });
    };
    appEventBus.on(EAppEventBusNames.BundleUpdateRestartFailed, handler);
    appEventBus.on(
      EAppEventBusNames.ShowAppUpdateIncompleteDialog,
      showUpdateInCompleteDialogWhenUnlocked,
    );
    return () => {
      appEventBus.off(EAppEventBusNames.BundleUpdateRestartFailed, handler);
      appEventBus.off(
        EAppEventBusNames.ShowAppUpdateIncompleteDialog,
        showUpdateInCompleteDialogWhenUnlocked,
      );
    };
  }, [enabled, intl, showUpdateInCompleteDialogWhenUnlocked]);

  useEffect(() => {
    if (!enabled) return undefined;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void resumeTransfer(onForceUpdate);
    });
    return () => sub.remove();
  }, [enabled, onForceUpdate, resumeTransfer]);
}

function AppUpdateListeners() {
  useAppUpdateForegroundEffects(true);
  return null;
}

// Web supports explicit checks but has no OTA host to reconcile at startup.
export function AppUpdateForeground() {
  return Machine.flow(
    'ForegroundHost',
    { web: !!platformEnv.isWeb },
    {
      true: () => <AppUpdateListeners />,
      false: () => null,
    },
  );
}

// Test-only escape hatch so the once-per-app guard can be reset between
// integration tests. Not exported via index.ts to keep the production
// API surface clean.
export function __resetAppUpdateForegroundForTests() {
  didRunFirstLaunchDispatch = false;
  desktopUpdateBanner = undefined;
}
