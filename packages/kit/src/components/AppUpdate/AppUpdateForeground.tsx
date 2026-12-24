import { useCallback, useEffect, useRef } from 'react';

import { useIntl } from 'react-intl';
import { AppState } from 'react-native';

import { Dialog, Toast } from '@onekeyhq/components';
import { acquireDeferredGuideBlocker } from '@onekeyhq/components/src/hooks/useDeferredGuideBlocker';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { useAppUpdatePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  getUpdateFileType,
  isFirstLaunchAfterUpdated,
  isNeedUpdate,
  isWhatsNewShown,
  markWhatsNewShown,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  type IRecoveryStep,
  releaseFacts,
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
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
import { sidePanelUiState } from '@onekeyhq/shared/src/utils/sidePanelUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';
import { runAfterTokensDone } from '../../hooks/useRunAfterTokensDone';
import { whenAppUnlocked } from '../../utils/passwordUtils';
import {
  prepareFeaturedDialog,
  tryShowFeaturedDialog,
} from '../../views/AppUpdate/dialogs/tryShowFeaturedDialog';

import { buildSoftwareUpdateParams } from './updateAnalytics';
// OK-55397: showSilentUpdateDialogUI no longer used — silent updates are
// applied via a pending install task on restart instead of a "ready" dialog.
import { showUpdateDialogUI } from './updateDialogs';
import { getInFlightDownloadPackage } from './updateMutex';
import { isAutoUpdateStrategy, isForceUpdateStrategy } from './updateStrategy';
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

/**
 * OK-58962: on the extension every UI surface is its own page load, so a window
 * opened purely to host a DApp approval boots the same first-launch dispatch as
 * the wallet and pops the post-update changelog over the signing screen.
 * ServiceDApp is the standalone window's sole opener, so it stands down
 * unconditionally; the side panel is a normal wallet surface, so it stands down
 * only while it is actually hosting an approval.
 */
async function shouldDeferPostUpdateUi(): Promise<boolean> {
  if (platformEnv.isExtensionUiStandaloneWindow) return true;
  if (platformEnv.isExtensionUiSidePanel) {
    // Checked first: it is local, synchronous, and the only signal covering the
    // Keyless / OneKey-ID hand-off, which page-loads a panel purely to host its
    // approval without ever reaching ServiceDApp.openModal. Safe to read as a
    // latch here because this gate runs once, before the page can have handled
    // anything the user did themselves.
    if (sidePanelUiState.hasReceivedPushedModal) return true;
    return backgroundApiProxy.serviceDApp.hasPendingDappRequest();
  }
  return false;
}

// Bootstrap owns the foreground listeners. The service arbitrates simultaneous
// resume requests and the hook runs the selected stage under the native mutex.
export function useAppUpdateForegroundEffects(enabled = true) {
  const intl = useIntl();
  const themeVariant = useThemeVariant();
  const navigation = useAppNavigation();
  const dialog = Dialog;
  const [appUpdateInfo] = useAppUpdatePersistAtom();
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
          await task();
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

  const prepareReleaseInfo = useCallback(async () => {
    if (platformEnv.isE2E) return () => undefined;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    return (
      (await prepareFeaturedDialog(false)) ??
      (() => {
        navigation.pushModal(EModalRoutes.AppUpdateModal, {
          screen: EAppUpdateRoutes.WhatsNew,
        });
      })
    );
  }, [navigation]);

  const toUpdatePreviewPage = useCallback(
    (
      isFull = false,
      params?: { latestVersion?: string; isForceUpdate?: boolean },
    ) => {
      scheduleUpdateUi(async () => {
        if (await tryShowFeaturedDialog(true)) return;
        const currentAppUpdateInfo =
          await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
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
    [appUpdateInfo.updateStrategy, navigation, scheduleUpdateUi],
  );

  const onForceUpdate = useCallback(
    (latestVersion: string) =>
      toUpdatePreviewPage(true, { latestVersion, isForceUpdate: true }),
    [toUpdatePreviewPage],
  );
  const downloadPackage = useCallback(
    (intent?: string) => downloadUpdatePackage({ onForceUpdate, intent }),
    [downloadUpdatePackage, onForceUpdate],
  );

  const showUpdateDialog = useCallback(
    (
      isFull = false,
      params?: {
        latestVersion?: string;
        jsBundleVersion?: string;
        isForceUpdate?: boolean;
        summary?: string;
        storeUrl?: string;
      },
    ) => {
      scheduleUpdateUi(async () => {
        await whenAppUnlocked();
        const currentUpdateInfo =
          await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
        showUpdateDialogUI({
          dialog,
          intl,
          themeVariant,
          summary: params?.summary || '',
          lastUpdateDialogShownAt: currentUpdateInfo.lastUpdateDialogShownAt,
          onConfirm: () => {
            const fileType = getUpdateFileType({
              latestVersion:
                params?.latestVersion ?? currentUpdateInfo.latestVersion,
              jsBundleVersion:
                params?.jsBundleVersion ?? currentUpdateInfo.jsBundleVersion,
            });
            Machine.flow(
              'ConfirmDialog',
              {
                extension: !!platformEnv.isExtension,
                shell: fileType === EUpdateFileType.appShell,
                store: !!params?.storeUrl,
              },
              {
                Store: () => {
                  if (params?.storeUrl)
                    openUrlExternal(params.storeUrl, {
                      useSystemBrowser: true,
                    });
                },
                CheckLive: () => {
                  scheduleUpdateUi(async () => {
                    const updateInfo =
                      await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
                    Machine.flow(
                      'LivePage',
                      { status: updateInfo.status },
                      {
                        Verified: () => {
                          navigation.pushModal(EModalRoutes.AppUpdateModal, {
                            screen: EAppUpdateRoutes.DownloadVerify,
                            params: {
                              isForceUpdate: isForceUpdateStrategy(
                                updateInfo.updateStrategy,
                              ),
                            },
                          });
                        },
                        Preview: () => {
                          toUpdatePreviewPage(isFull, params);
                        },
                      },
                    );
                  }, 120);
                },
              },
            );
            defaultLogger.app.component.confirmedInUpdateDialog();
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

    let isShowForceUpdatePreviewPage = false;
    let cancelled = false;
    const completion = new AbortController();
    let hasTriggeredUpdateCheck = false;
    let cleanupUpdateCheck: (() => void) | undefined;
    let cleanupPruneStaleArtifacts: (() => void) | undefined;
    let awaitingUpdateCheck = false;

    const fetchUpdateInfo = (_trigger: string) => {
      void checkForUpdates()
        .then(
          async ({
            isNeedUpdate: needUpdate,
            updateFileType,
            isRollback,
            response,
          }) => {
            if (cancelled || !response) return;
            const start = () => {
              void downloadPackage(updateIntent(response));
            };
            return Machine.flow(
              'StartRelease',
              {
                update: needUpdate,
                ready: response.status === EAppUpdateStatus.ready,
                prompted: isShowForceUpdatePreviewPage,
              },
              {
                Ignore: () => undefined,
                CheckRollback: () =>
                  Machine.flow(
                    'RollbackDownload',
                    {
                      rollback: !!isRollback,
                      notify: response.status === EAppUpdateStatus.notify,
                    },
                    {
                      true: start,
                      false: () => undefined,
                    },
                  ),
                Evaluate: async () => {
                  const shell = updateFileType === EUpdateFileType.appShell;
                  const strategy =
                    response.updateStrategy ?? EUpdateStrategy.manual;
                  const autoEnabled = await Machine.flow(
                    'ReadPreference',
                    {
                      shell,
                      desktop: !!platformEnv.isDesktop,
                      auto: isAutoUpdateStrategy(strategy),
                    },
                    {
                      true: () =>
                        backgroundApiProxy.serviceSetting.getEnableAutoDownloadAppUpdate(),
                      false: () => true,
                    },
                  );
                  if (cancelled) return;
                  const effect = Machine.rules.Release(
                    releaseFacts({
                      decision: shell ? 'appShellUpdate' : 'jsBundleUpgrade',
                      strategy,
                      store:
                        !!response.storeUrl || !!platformEnv.isDesktopStore,
                      autoEnabled,
                    }),
                  );
                  Machine.flow(
                    'ReleaseView',
                    {
                      host: !!(platformEnv.isNative || platformEnv.isDesktop),
                      effect,
                    },
                    {
                      Start: start,
                      Force: () =>
                        toUpdatePreviewPage(true, {
                          ...response,
                          isForceUpdate: true,
                        }),
                      Prompt: () =>
                        scheduleUpdateUi(
                          () => showUpdateDialog(false, response),
                          200,
                        ),
                      Ignore: () => undefined,
                    },
                  );
                },
              },
            );
          },
        )
        .finally(releaseStartup);
    };

    const scheduleFetchUpdateInfo = (backgroundSyncOnly = false) => {
      if (cancelled || hasTriggeredUpdateCheck || cleanupUpdateCheck) return;
      awaitingUpdateCheck = true;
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
                  prompted: isShowForceUpdatePreviewPage,
                  status: response.status,
                  forced: isForceUpdateStrategy(response.updateStrategy),
                  auto: isAutoUpdateStrategy(updateStrategy),
                  update: !!shouldUpdate,
                  host: !!(platformEnv.isNative || platformEnv.isDesktop),
                },
                {
                  Force: () => {
                    isShowForceUpdatePreviewPage = true;
                    toUpdatePreviewPage(true, {
                      ...response,
                      isForceUpdate: true,
                    });
                  },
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
            .finally(releaseStartup);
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
      const snapshot = await service.reconcileAppShellPackage();
      if (cancelled) return;
      const info = await Machine.flow(
        'ResumeDesktop',
        {
          desktop: !!platformEnv.isDesktop,
          mac: !!platformEnv.isDesktopMac,
          ready: snapshot.status === EAppUpdateStatus.ready,
          shell: getUpdateFileType(snapshot) === EUpdateFileType.appShell,
          forced: snapshot.updateStrategy === EUpdateStrategy.force,
          store: !!snapshot.storeUrl,
          installed: !!isFirstLaunchAfterUpdated(snapshot),
        },
        {
          false: () => snapshot,
          true: async () => {
            try {
              const result = await service.readyToInstall(undefined, snapshot);
              return Machine.flow(
                'Prepared',
                { result },
                {
                  Publish: () => service.getUpdateInfo(),
                  Stop: () => undefined,
                },
              );
            } catch (readyError: unknown) {
              const classified = getUpdateError(readyError, 'install');
              defaultLogger.app.appUpdate.endInstallPackage(
                false,
                createUpdateError(classified),
              );
              return Machine.flow(
                'ReadyError',
                { code: classified.code },
                {
                  Reconcile: () =>
                    service.reconcileAppShellPackage({
                      forceMissing: true,
                      allowJsBundle: false,
                      expected: snapshot,
                    }),
                  Invalidate: async () =>
                    (await service.invalidateCorruptedReadyPackage?.(
                      classified,
                      snapshot,
                    )) ?? service.getUpdateInfo(),
                  Ignore: () => undefined,
                },
              );
            }
          },
        },
      );
      if (cancelled || !info) return;

      const complete = async () => {
        const intent = updateIntent(info);
        const fileType = info.jsBundleVersion
          ? EUpdateFileType.jsBundle
          : EUpdateFileType.appShell;
        // A bridge call can outlive the activation that requested it. Consume
        // markers only after rechecking the live release and foreground owner.
        const withCurrentRelease = async (
          proceed: (live: NonNullable<typeof info>) => unknown,
        ): Promise<void> => {
          const defer = await shouldDeferPostUpdateUi();
          const live = await service.getUpdateInfo();
          const locked = await backgroundApiProxy.serviceApp.isAppLocked();
          if (cancelled) return;
          await Machine.flow(
            'CompletionCommit',
            {
              same: updateIntent(live) === intent,
              installed: !!isFirstLaunchAfterUpdated(live),
              locked,
              defer,
            },
            {
              Wait: () => undefined,
              Superseded: () => undefined,
              Unlock: async () => {
                await whenAppUnlocked(completion.signal);
                if (!cancelled) await withCurrentRelease(proceed);
              },
              Commit: () => proceed(live),
            },
          );
        };
        const commit = (present: () => void) =>
          withCurrentRelease(async (live) => {
            defaultLogger.app.appUpdate.softwareUpdateResult({
              ...buildSoftwareUpdateParams(
                fileType,
                live,
                live.currentUpdateAttemptId,
              ),
              status: 'success',
            });
            present();
            await markWhatsNewShown(Boolean(live.jsBundleVersion));
            if (cancelled) return;
            awaitingUpdateCheck = true;
            setTimeout(async () => {
              if (cancelled) return;
              try {
                await service.refreshUpdateStatus(intent);
                scheduleFetchUpdateInfo();
              } catch (error) {
                releaseStartup();
                throw error;
              }
            }, 250);
          });
        const finalize = () =>
          Machine.flow(
            'CompletionAction',
            {
              mode: wireMode(info.updateStrategy),
              rollback: !!info.isRollbackTarget,
              desktopPackage: Machine.rules.DesktopNotice({
                desktop: !!platformEnv.isDesktop,
                shell: fileType === EUpdateFileType.appShell,
                forced: info.updateStrategy === EUpdateStrategy.force,
                store: !!info.storeUrl,
              }),
              alreadySeen: isWhatsNewShown(),
            },
            {
              None: () => commit(() => undefined),
              NotifyDesktop: async () => {
                await service.refreshCurrentFeaturedChangelog();
                await commit(() => {
                  if (!info.latestVersion) return;
                  desktopUpdateBanner = { version: info.latestVersion };
                  appEventBus.emit(EAppEventBusNames.AppUpdateCompleted, {
                    version: info.latestVersion,
                  });
                });
              },
              ShowChangelog: async () => {
                if (fileType === EUpdateFileType.appShell)
                  await service.refreshCurrentFeaturedChangelog();
                await commit(await prepareReleaseInfo());
              },
            },
          );
        try {
          const defer = await shouldDeferPostUpdateUi();
          const locked =
            !defer && (await backgroundApiProxy.serviceApp.isAppLocked());
          if (cancelled) return;
          await Machine.flow(
            'CompletionGate',
            { defer, locked },
            {
              Defer: () => undefined,
              Finalize: finalize,
              Locked: async () => {
                await whenAppUnlocked(completion.signal);
                if (cancelled) return;
                await withCurrentRelease(() =>
                  Machine.act(Machine.route('Unlocked', 'AwaitUnlock'), {
                    Finalize: finalize,
                  }),
                );
              },
            },
          );
        } catch (error) {
          defaultLogger.app.appUpdate.log(
            `Post-update completion deferred: ${
              getUpdateError(error, 'install').code
            }`,
          );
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
              Idle: () => {},
              Fetch: () => {
                scheduleFetchUpdateInfo();
              },
              downloadPackage: () => {
                void downloadUpdatePackage({ ...transfer, onForceUpdate });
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
                    prompted: isShowForceUpdatePreviewPage,
                    silent: info.updateStrategy === EUpdateStrategy.silent,
                    seamless: info.updateStrategy === EUpdateStrategy.seamless,
                    bundle:
                      getUpdateFileType(info) === EUpdateFileType.jsBundle,
                    receipt: !!(receipt?.signature && receipt.sha256),
                  },
                  {
                    Ignore: () => {},
                    Prompt: () => {
                      showUpdateDialog();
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
              isShowForceUpdatePreviewPage = true;
              toUpdatePreviewPage(true, {
                ...info,
                isForceUpdate: forceUpdate,
              });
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
    })().finally(() => {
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

  // The background emits intent. Only the foreground owns the native transfer.
  useEffect(() => {
    if (!enabled) return undefined;
    let disposed = false;
    const handler = (payload: {
      decision: string;
      intent?: string;
      step?: IRecoveryStep;
      recoveryId?: string;
    }) => {
      void (async () => {
        // A recovery event can cross heaps before the failed transfer releases its slot.
        const running = getInFlightDownloadPackage();
        if (running) await running.catch(() => undefined);
        if (disposed) return;
        if (payload?.step) {
          await resumeTransfer(
            onForceUpdate,
            { step: payload.step, recoveryId: payload.recoveryId },
            () => disposed,
          );
          return;
        }
        const info = await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
        const start = () => {
          if (!disposed) return downloadPackage(payload.intent);
          return undefined;
        };
        await Machine.flow(
          'AutoStart',
          {
            same: payload.intent === updateIntent(info),
            store:
              !!info.storeUrl &&
              getUpdateFileType(info) === EUpdateFileType.appShell,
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
              const enabledByUser =
                await backgroundApiProxy.serviceSetting.getEnableAutoDownloadAppUpdate();
              const allowed =
                enabledByUser &&
                (await backgroundApiProxy.serviceAppUpdate.canDownloadCurrentTarget());
              await Machine.flow(
                'AutoConsent',
                { enabled: enabledByUser, allowed },
                { Start: start, Ignore: () => undefined },
              );
            },
          },
        );
      })();
    };
    appEventBus.on(EAppEventBusNames.StartAutoDownloadUpdate, handler);
    return () => {
      disposed = true;
      appEventBus.off(EAppEventBusNames.StartAutoDownloadUpdate, handler);
    };
  }, [downloadPackage, enabled, onForceUpdate, resumeTransfer]);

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
