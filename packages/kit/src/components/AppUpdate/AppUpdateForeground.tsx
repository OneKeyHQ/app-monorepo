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
} from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  type IRecoveryStep,
  completionAction,
  releaseAction,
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
import { tryShowFeaturedDialog } from '../../views/AppUpdate/dialogs/tryShowFeaturedDialog';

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
  const showUpdateInCompleteDialogWhenUnlocked = useCallback(() => {
    const release = holdDeferredGuides();
    void (async () => {
      try {
        await whenAppUnlocked();
        showUpdateInCompleteDialog({});
      } finally {
        release();
      }
    })();
  }, [holdDeferredGuides, showUpdateInCompleteDialog]);

  const onViewReleaseInfo = useCallback(() => {
    if (platformEnv.isE2E) return;
    scheduleUpdateUi(async () => {
      if (await tryShowFeaturedDialog(false)) return;
      navigation.pushModal(EModalRoutes.AppUpdateModal, {
        screen: EAppUpdateRoutes.WhatsNew,
      });
    });
  }, [navigation, scheduleUpdateUi]);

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
    () => downloadUpdatePackage({ onForceUpdate }),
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
            Machine.act(
              Machine.rules.ConfirmDialog({
                extension: !!platformEnv.isExtension,
                shell: fileType === EUpdateFileType.appShell,
                store: !!params?.storeUrl,
              }),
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
                    Machine.act(
                      Machine.rules.LivePage({ status: updateInfo.status }),
                      {
                        Verified: () => {
                          navigation.pushModal(EModalRoutes.AppUpdateModal, {
                            screen: EAppUpdateRoutes.DownloadVerify,
                            params: {
                              isForceUpdate: isForceUpdateStrategy(
                                currentUpdateInfo.updateStrategy,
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
    if (!enabled) return;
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
            if (isShowForceUpdatePreviewPage) return;
            // Late-hydration race: persist atom may hydrate to `ready` after
            // we queued this check, in which case the silent-ready watcher
            // (or seamless install path) is already handling the same target.
            // Re-downloading here would clobber the ready bundle on disk and
            // hand the user a half-written file when they confirm install.
            if (response?.status === EAppUpdateStatus.ready) return;
            const updateStrategy =
              response?.updateStrategy ?? EUpdateStrategy.manual;
            if (needUpdate) {
              const shell = updateFileType === EUpdateFileType.appShell;
              const autoEnabled =
                !Machine.rules.ReadPreference({
                  shell,
                  desktop: !!platformEnv.isDesktop,
                  auto: isAutoUpdateStrategy(updateStrategy),
                }) ||
                (await backgroundApiProxy.serviceSetting.getEnableAutoDownloadAppUpdate());
              if (cancelled) return;
              const action = releaseAction({
                decision: shell ? 'appShellUpdate' : 'jsBundleUpgrade',
                strategy: updateStrategy,
                store: !!response?.storeUrl || !!platformEnv.isDesktopStore,
                autoEnabled,
              });
              if (action === 'ReadArtifact') {
                void downloadPackage();
              } else if (
                action === 'ShowForced' ||
                action === 'ShowForcedStore'
              ) {
                toUpdatePreviewPage(true, response);
              } else if (
                (action === 'ShowOffer' || action === 'ShowStore') &&
                (platformEnv.isNative || platformEnv.isDesktop)
              ) {
                scheduleUpdateUi(() => {
                  showUpdateDialog(false, response);
                }, 200);
              }
            } else if (
              Machine.rules.RollbackDownload({
                rollback: !!isRollback,
                notify: response?.status === EAppUpdateStatus.notify,
              })
            ) {
              // Rollback always auto-downloads regardless of server strategy —
              // it is a corrective action, not a user-facing update.
              void downloadPackage();
            }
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
              if (cancelled || isShowForceUpdatePreviewPage || !response) {
                return;
              }
              const { shouldUpdate } = isNeedUpdate({
                latestVersion: response.latestVersion,
                jsBundleVersion: response.jsBundleVersion,
                status: response.status,
              });
              const updateStrategy =
                response.updateStrategy ?? EUpdateStrategy.manual;
              Machine.act(
                Machine.rules.SyncPrompt({
                  status: response.status,
                  forced: isForceUpdateStrategy(response.updateStrategy),
                  auto: isAutoUpdateStrategy(updateStrategy),
                  update: !!shouldUpdate,
                  host: !!(platformEnv.isNative || platformEnv.isDesktop),
                }),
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
      let info =
        await backgroundApiProxy.serviceAppUpdate.reconcileAppShellPackage();
      if (cancelled) return;
      if (
        Machine.rules.ResumeDesktop({
          desktop: !!platformEnv.isDesktop,
          mac: !!platformEnv.isDesktopMac,
          ready: info.status === EAppUpdateStatus.ready,
          shell: getUpdateFileType(info) === EUpdateFileType.appShell,
          forced: info.updateStrategy === EUpdateStrategy.force,
          store: !!info.storeUrl,
          installed: !!isFirstLaunchAfterUpdated(info),
        })
      ) {
        try {
          await backgroundApiProxy.serviceAppUpdate.readyToInstall();
        } catch (readyError: unknown) {
          const classified = getUpdateError(readyError, 'install');
          defaultLogger.app.appUpdate.endInstallPackage(
            false,
            createUpdateError(classified),
          );
          const action = Machine.rules.ReadyError({ code: classified.code });
          if (action === 'Reconcile') {
            info =
              await backgroundApiProxy.serviceAppUpdate.reconcileAppShellPackage(
                { forceMissing: true, allowJsBundle: false },
              );
          } else if (action === 'Invalidate') {
            info =
              (await backgroundApiProxy.serviceAppUpdate.invalidateCorruptedReadyPackage?.(
                classified,
                info,
              )) ?? (await backgroundApiProxy.serviceAppUpdate.getUpdateInfo());
          } else {
            info = await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
          }
        }
        if (cancelled) return;
      }

      if (isFirstLaunchAfterUpdated(info)) {
        // Defer, don't skip: everything below is one-shot (analytics event,
        // whatsNew marker, refreshUpdateStatus reset), so returning before any
        // of it leaves this version's changelog intact for the next surface the
        // user opens themselves.
        const readGate = async () => {
          const defer = await shouldDeferPostUpdateUi();
          return Machine.rules.CompletionGate({
            defer,
            locked:
              !defer && (await backgroundApiProxy.serviceApp.isAppLocked()),
          });
        };
        try {
          const gate = await readGate();
          if (cancelled || gate === 'Defer') return;
          if (gate === 'Locked') {
            await whenAppUnlocked(completion.signal);
            if (cancelled || (await readGate()) !== 'Finalize') return;
            const live = await Machine.act<'Finalize', Promise<typeof info>>(
              Machine.route('Unlocked', 'AwaitUnlock'),
              {
                Finalize: () =>
                  backgroundApiProxy.serviceAppUpdate.getUpdateInfo(),
              },
            );
            if (
              cancelled ||
              !isFirstLaunchAfterUpdated(live) ||
              live.latestVersion !== info.latestVersion ||
              live.jsBundleVersion !== info.jsBundleVersion ||
              live.currentUpdateAttemptId !== info.currentUpdateAttemptId
            )
              return;
            info = live;
          }
        } catch {
          // Leave one-shot markers intact if lock or activation state is unavailable.
          return;
        }
        // After the update has completed, current == target, so
        // getUpdateFileType always returns appShell. Derive the actual type
        // from the persisted info so bundle (hot-update) successes aren't
        // misclassified as app-shell in analytics.
        const fileType = info.jsBundleVersion
          ? EUpdateFileType.jsBundle
          : EUpdateFileType.appShell;
        // Re-emit the persisted attemptId from the original
        // softwareUpdateStarted so per-attempt funnels stay correlated
        // across the install/relaunch boundary; falls back to a fresh UUID
        // if the persist atom was wiped before this code ran.
        defaultLogger.app.appUpdate.softwareUpdateResult({
          ...buildSoftwareUpdateParams(
            fileType,
            info,
            info.currentUpdateAttemptId,
          ),
          status: 'success',
        });
        const whatsNewAlreadyShown = isWhatsNewShown();
        const isDesktopPackage =
          platformEnv.isDesktop &&
          fileType === EUpdateFileType.appShell &&
          info.updateStrategy !== EUpdateStrategy.force &&
          !info.storeUrl;
        const presentation = completionAction({
          strategy: info.updateStrategy,
          rollback: !!info.isRollbackTarget,
          desktopPackage: !!isDesktopPackage,
          alreadySeen: whatsNewAlreadyShown,
        });
        if (presentation === 'NotifyDesktop' && info.latestVersion) {
          await backgroundApiProxy.serviceAppUpdate.refreshCurrentFeaturedChangelog();
          desktopUpdateBanner = { version: info.latestVersion };
          appEventBus.emit(EAppEventBusNames.AppUpdateCompleted, {
            version: info.latestVersion,
          });
        }
        if (presentation === 'ShowChangelog') {
          if (fileType === EUpdateFileType.appShell) {
            await backgroundApiProxy.serviceAppUpdate.refreshCurrentFeaturedChangelog();
          }
          if (cancelled) return;
          await markWhatsNewShown(Boolean(info.jsBundleVersion));
          onViewReleaseInfo();
        } else {
          await markWhatsNewShown(Boolean(info.jsBundleVersion));
        }
        awaitingUpdateCheck = true;
        setTimeout(async () => {
          try {
            await backgroundApiProxy.serviceAppUpdate.refreshUpdateStatus();
            scheduleFetchUpdateInfo();
          } catch (error) {
            releaseStartup();
            throw error;
          }
        }, 250);
        return;
      }

      const forceUpdate = isForceUpdateStrategy(info.updateStrategy);
      const prompt = Machine.rules.ColdUI({
        status: info.status,
        forced: forceUpdate,
        auto: isAutoUpdateStrategy(info.updateStrategy),
        bundle: getUpdateFileType(info) === EUpdateFileType.jsBundle,
        desktop: !!platformEnv.isDesktop,
      });
      if (prompt === 'Incomplete') {
        showUpdateInCompleteDialogWhenUnlocked();
        return;
      }
      if (prompt === 'Force') {
        isShowForceUpdatePreviewPage = true;
        // Pass the force semantics derived from the authoritative `info` so
        // the preview route locks down (usePreventRemove / header) on its
        // first render. Without this, toUpdatePreviewPage falls back to the
        // hook's `appUpdateInfo.updateStrategy`, which can still be the
        // pre-hydration placeholder during the very race this effect guards
        // against — briefly opening a mandatory update as dismissible.
        toUpdatePreviewPage(true, { ...info, isForceUpdate: forceUpdate });
      }

      const entry = Machine.rules.Foreground({
        forced: forceUpdate,
        status: info.status,
        retryable:
          !!info.updateError && isRetryableUpdateError(info.updateError),
      });
      Machine.act(entry, {
        Idle: () => {},
        Fetch: () => {
          scheduleFetchUpdateInfo();
        },
        downloadPackage: () => {
          void downloadPackage();
        },
        downloadASC: () => {
          void downloadASC();
        },
        verifyASC: () => {
          void verifyASC();
        },
        verifyPackage: () => {
          void verifyPackage();
        },
        Recover: () => {
          void resumeTransfer(onForceUpdate, undefined, () => cancelled);
          scheduleFetchUpdateInfo(true);
        },
        Ready: () => {
          const receipt = info.downloadedEvent;
          Machine.act(
            Machine.rules.ColdReady({
              prompted: isShowForceUpdatePreviewPage,
              silent: info.updateStrategy === EUpdateStrategy.silent,
              seamless: info.updateStrategy === EUpdateStrategy.seamless,
              bundle: getUpdateFileType(info) === EUpdateFileType.jsBundle,
              receipt: !!(receipt?.signature && receipt.sha256),
            }),
            {
              Ignore: () => {},
              Prompt: () => {
                showUpdateDialog();
              },
              InstallBundle: () => {
                void runWithInstallPackageLock(async () => {
                  try {
                    return {
                      lockUntilRestart: await installReadyBundle(info, receipt),
                    };
                  } catch (error: unknown) {
                    const installError = getUpdateError(error, 'install');
                    defaultLogger.app.appUpdate.endInstallPackage(
                      false,
                      createUpdateError(installError),
                    );
                    const action = Machine.rules.ReadyError({
                      code: installError.code,
                    });
                    if (action === 'Reconcile') {
                      await backgroundApiProxy.serviceAppUpdate
                        .reconcileAppShellPackage(
                          platformEnv.isNative
                            ? { forceMissing: true, allowJsBundle: true }
                            : undefined,
                        )
                        .catch(() => undefined);
                    } else if (action === 'Invalidate') {
                      await backgroundApiProxy.serviceAppUpdate
                        .invalidateCorruptedReadyPackage?.(installError, info)
                        .catch(() => undefined);
                    }
                    return { lockUntilRestart: false };
                  }
                });
              },
              Reset: () => {
                defaultLogger.app.appUpdate.endInstallPackage(
                  false,
                  new Error('Missing signature or sha256 for seamless install'),
                );
                void backgroundApiProxy.serviceAppUpdate.reset();
              },
              InstallShell: () => {
                void installPackage(
                  () => undefined,
                  () => {
                    void backgroundApiProxy.serviceAppUpdate.resetToInComplete();
                  },
                );
              },
            },
          );
        },
      });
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
          if (!disposed) return downloadPackage();
          return undefined;
        };
        await Machine.act(
          Machine.rules.AutoStart({
            notify: info.status === EAppUpdateStatus.notify,
            desktopShell:
              !!platformEnv.isDesktop &&
              getUpdateFileType(info) === EUpdateFileType.appShell,
            auto: isAutoUpdateStrategy(info.updateStrategy),
          }),
          {
            Start: start,
            Ignore: () => undefined,
            CheckPreference: async () => {
              if (
                (await backgroundApiProxy.serviceSetting.getEnableAutoDownloadAppUpdate()) &&
                (await backgroundApiProxy.serviceAppUpdate.canDownloadCurrentTarget())
              )
                await start();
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
        title: intl.formatMessage({ id: ETranslations.global_update_failed }),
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

/**
 * Mount-once foreground container for app-update side effects.
 * Renders nothing; just calls the hook with enabled=true.
 */
export function AppUpdateForeground() {
  useAppUpdateForegroundEffects(true);
  return null;
}

// Test-only escape hatch so the once-per-app guard can be reset between
// integration tests. Not exported via index.ts to keep the production
// API surface clean.
export function __resetAppUpdateForegroundForTests() {
  didRunFirstLaunchDispatch = false;
  desktopUpdateBanner = undefined;
}
