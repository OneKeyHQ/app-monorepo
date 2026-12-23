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
import {
  canInstallBundleFromUi,
  completionAction,
  releaseAction,
  transferAction,
} from '@onekeyhq/shared/src/appUpdate/policy';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { BundleUpdate } from '@onekeyhq/shared/src/modules3rdParty/auto-update';
import {
  EUpdateErrorCode,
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
import { isAutoUpdateStrategy, isForceUpdateStrategy } from './updateStrategy';
import {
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

/**
 * Mount-once foreground container for app-update side effects.
 *
 * Two side effects live here, both naturally global and previously
 * scattered across multiple `useAppUpdateInfo` mounts in
 * `UpdateReminder/hooks.tsx`:
 *
 *   1. First-launch dispatch — on first render, decides what to do
 *      based on the persisted update status:
 *        - 'firstLaunchAfterUpdated' → mark whatsNew shown + report
 *          softwareUpdateResult({status:'success'})
 *        - status in {downloadPackage, downloadASC, verifyASC,
 *          verifyPackage} → resume the corresponding step
 *        - status === 'ready' → silent / seamless / manual dialog
 *        - default → fetchUpdateInfo and act on the response
 *      Previously this lived in `useAppUpdateInfo`'s autoCheck
 *      useEffect which N consumers all triggered, gated by a module
 *      `let isFirstLaunch = true`. Centralized here — no flag
 *      coordination, just one mount.
 *
 *   2. AppState 'active' resume — when the app returns to the
 *      foreground, ask the service whether a stalled download should
 *      resume (status===downloadPackageFailed/downloadASCFailed +
 *      30s cooldown gate; concurrent-safe via claim-before-await).
 *      If the service says yes, fire JS downloadPackage() to actually
 *      kick the byte transfer. Previously per-mount; now exactly one
 *      listener for the entire app.
 *
 * Renders nothing. Mount once at app boot via Bootstrap.tsx.
 */
/**
 * Hook form of the AppUpdateForeground side effects. Used by:
 *   - <AppUpdateForeground /> component (always enabled)
 *   - useAppUpdateInfo(autoCheck=true) opt-in path (kept for the
 *     existing test suite which exercised side effects via the hook)
 *
 * `enabled=false` makes the hook a no-op while still calling all
 * underlying hooks at the top level (Rules of Hooks compliance).
 * Production callers of useAppUpdateInfo default autoCheck=false, so
 * exactly one site (the <AppUpdateForeground /> mount in Bootstrap)
 * runs the effects in production.
 */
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

  const downloadPackage = useCallback(
    () =>
      downloadUpdatePackage({
        onForceUpdate: (latestVersion) =>
          toUpdatePreviewPage(true, { latestVersion, isForceUpdate: true }),
      }),
    [downloadUpdatePackage, toUpdatePreviewPage],
  );

  // OK-55397: silent updates no longer show a "ready" dialog. The downloaded
  // package is queued as a pending install task in
  // ServiceAppUpdate.readyToInstall → syncPendingInstallTaskWithReleaseInfo
  // (silent is now allowed past the strategy gate) and applied on the next
  // restart; the header / reminder update button lets the user restart-install
  // immediately. Dialog plumbing kept commented out for an easy revert.
  // const showSilentUpdateDialog = useCallback(() => {
  //   setTimeout(async () => {
  //     const currentUpdateInfo =
  //       await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
  //     await whenAppUnlocked();
  //     await showSilentUpdateDialogUI({
  //       intl,
  //       summary: currentUpdateInfo.summary || '',
  //       themeVariant,
  //       onConfirm: () => {
  //         navigation.pushModal(EModalRoutes.AppUpdateModal, {
  //           screen: EAppUpdateRoutes.DownloadVerify,
  //         });
  //       },
  //     });
  //   }, 0);
  // }, [intl, navigation, themeVariant]);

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
            if (
              !platformEnv.isExtension &&
              params?.storeUrl &&
              fileType === EUpdateFileType.appShell
            ) {
              // Server-driven store URL must reach the store app via the
              // system browser; in-app browsers never trigger universal links.
              openUrlExternal(params.storeUrl, { useSystemBrowser: true });
            } else {
              scheduleUpdateUi(async () => {
                const updateInfo =
                  await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
                if (updateInfo.status === EAppUpdateStatus.ready) {
                  navigation.pushModal(EModalRoutes.AppUpdateModal, {
                    screen: EAppUpdateRoutes.DownloadVerify,
                    params: {
                      isForceUpdate: isForceUpdateStrategy(
                        currentUpdateInfo.updateStrategy,
                      ),
                    },
                  });
                } else {
                  toUpdatePreviewPage(isFull, params);
                }
              }, 120);
            }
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
                !shell ||
                !platformEnv.isDesktop ||
                !isAutoUpdateStrategy(updateStrategy) ||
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
              isRollback &&
              response?.status === EAppUpdateStatus.notify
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
              if (
                response.status !== EAppUpdateStatus.done &&
                response.status !== EAppUpdateStatus.ready &&
                isForceUpdateStrategy(response.updateStrategy)
              ) {
                isShowForceUpdatePreviewPage = true;
                toUpdatePreviewPage(true, {
                  ...response,
                  isForceUpdate: true,
                });
                return;
              }
              const { shouldUpdate } = isNeedUpdate({
                latestVersion: response.latestVersion,
                jsBundleVersion: response.jsBundleVersion,
                status: response.status,
              });
              const updateStrategy =
                response.updateStrategy ?? EUpdateStrategy.manual;
              if (
                shouldUpdate &&
                response.status === EAppUpdateStatus.notify &&
                !isAutoUpdateStrategy(updateStrategy) &&
                (platformEnv.isNative || platformEnv.isDesktop)
              ) {
                scheduleUpdateUi(() => {
                  showUpdateDialog(false, response);
                }, 200);
              }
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
        platformEnv.isDesktop &&
        !platformEnv.isDesktopMac &&
        info.status === EAppUpdateStatus.ready &&
        getUpdateFileType(info) === EUpdateFileType.appShell &&
        info.updateStrategy !== EUpdateStrategy.force &&
        !info.storeUrl &&
        !isFirstLaunchAfterUpdated(info)
      ) {
        try {
          await backgroundApiProxy.serviceAppUpdate.readyToInstall();
        } catch (readyError: unknown) {
          const classified = getUpdateError(readyError, 'install');
          defaultLogger.app.appUpdate.endInstallPackage(
            false,
            createUpdateError(classified),
          );
          if (classified.code === EUpdateErrorCode.packageMissing) {
            info =
              await backgroundApiProxy.serviceAppUpdate.reconcileAppShellPackage(
                { forceMissing: true, allowJsBundle: false },
              );
          } else if (
            classified.code === EUpdateErrorCode.integrityFailed ||
            classified.code === EUpdateErrorCode.securityRejected ||
            classified.code === EUpdateErrorCode.incompatible
          ) {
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
        if ((await shouldDeferPostUpdateUi()) || cancelled) return;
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
      const shouldShowIncompleteRecovery =
        !isAutoUpdateStrategy(info.updateStrategy) &&
        (getUpdateFileType(info) === EUpdateFileType.jsBundle ||
          Boolean(platformEnv.isDesktop));
      if (
        info.status === EAppUpdateStatus.updateIncomplete &&
        !forceUpdate &&
        shouldShowIncompleteRecovery
      ) {
        showUpdateInCompleteDialogWhenUnlocked();
        return;
      }
      if (info.status !== EAppUpdateStatus.done && forceUpdate) {
        isShowForceUpdatePreviewPage = true;
        // Pass the force semantics derived from the authoritative `info` so
        // the preview route locks down (usePreventRemove / header) on its
        // first render. Without this, toUpdatePreviewPage falls back to the
        // hook's `appUpdateInfo.updateStrategy`, which can still be the
        // pre-hydration placeholder during the very race this effect guards
        // against — briefly opening a mandatory update as dismissible.
        toUpdatePreviewPage(true, { ...info, isForceUpdate: forceUpdate });
      }

      const transfer = transferAction(info.status);
      if (transfer === 'DownloadPackage') {
        void downloadPackage();
      } else if (transfer === 'FetchSignature') {
        void downloadASC();
      } else if (transfer === 'VerifySignature') {
        void verifyASC();
      } else if (transfer === 'CheckPackage') {
        void verifyPackage();
      } else if (
        info.status === EAppUpdateStatus.verifyASCFailed &&
        getUpdateFileType(info) === EUpdateFileType.jsBundle &&
        info.updateError &&
        isRetryableUpdateError(info.updateError)
      ) {
        const resumeStep =
          await backgroundApiProxy.serviceAppUpdate.shouldResumeStalledDownload();
        if (cancelled) return;
        if (resumeStep === 'verifyASC') {
          void verifyASC();
        }
        // Always arm initial background sync & periodic update checks
        // immediately (independent of resumed verification completion, so a
        // stalled bridge call never delays periodic checks or discovery of
        // repaired diff metadata / newer mandatory releases).
        scheduleFetchUpdateInfo(true);
      } else if (info.status === EAppUpdateStatus.ready) {
        if (isShowForceUpdatePreviewPage) return;
        const fileType = getUpdateFileType(info);
        if (info.updateStrategy === EUpdateStrategy.seamless) {
          if (fileType === EUpdateFileType.jsBundle) {
            if (
              info.downloadedEvent?.signature &&
              info.downloadedEvent?.sha256
            ) {
              const bundleEvent = info.downloadedEvent;
              void runWithInstallPackageLock(async () => {
                try {
                  const live =
                    await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
                  if (
                    !canInstallBundleFromUi(
                      info,
                      live,
                      String(platformEnv.bundleVersion || '0'),
                      bundleEvent,
                    )
                  )
                    return { lockUntilRestart: false };
                  await BundleUpdate.installBundle(bundleEvent);
                  return { lockUntilRestart: true };
                } catch (error: unknown) {
                  const installError = getUpdateError(error, 'install');
                  defaultLogger.app.appUpdate.endInstallPackage(
                    false,
                    createUpdateError(installError),
                  );
                  if (installError.code === EUpdateErrorCode.packageMissing) {
                    await backgroundApiProxy.serviceAppUpdate
                      .reconcileAppShellPackage(
                        platformEnv.isNative
                          ? { forceMissing: true, allowJsBundle: true }
                          : undefined,
                      )
                      .catch(() => undefined);
                  } else if (
                    installError.code === EUpdateErrorCode.integrityFailed ||
                    installError.code === EUpdateErrorCode.securityRejected ||
                    installError.code === EUpdateErrorCode.incompatible
                  ) {
                    await backgroundApiProxy.serviceAppUpdate
                      .invalidateCorruptedReadyPackage?.(installError, info)
                      .catch(() => undefined);
                  }
                  return { lockUntilRestart: false };
                }
              });
            } else {
              defaultLogger.app.appUpdate.endInstallPackage(
                false,
                new Error('Missing signature or sha256 for seamless install'),
              );
              void backgroundApiProxy.serviceAppUpdate.reset();
            }
          } else {
            void installPackage(
              () => undefined,
              () => {
                void backgroundApiProxy.serviceAppUpdate.resetToInComplete();
              },
            );
          }
        } else if (info.updateStrategy === EUpdateStrategy.silent) {
          // OK-55397: silent no longer pops a dialog here. readyToInstall has
          // already queued a pending install task (silent is allowed past the
          // strategy gate), applied on the next restart; the update button
          // offers an immediate restart-install. Keep the guard set so the
          // silent-ready watcher below cannot process the same state twice.
          // showSilentUpdateDialog();
        } else {
          showUpdateDialog();
        }
      } else if (
        info.status !== EAppUpdateStatus.updateIncomplete ||
        forceUpdate
      ) {
        scheduleFetchUpdateInfo();
      }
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
      releaseStartup();
      cleanupUpdateCheck?.();
      cleanupUpdateCheck = undefined;
      cleanupPruneStaleArtifacts?.();
      cleanupPruneStaleArtifacts = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mid-session auto-download bridge.
  //
  // When fetchAppUpdateInfo discovers an update mid-session whose strategy is
  // auto (silent/seamless) or which is a rollback, the background keeps the
  // persist atom at `notify` and only emits StartAutoDownloadUpdate — it
  // cannot pull bytes. The native transfer (BundleUpdate.downloadBundle, with
  // headers + retry/backoff) lives only in the foreground useDownloadPackage
  // hook, and it is that hook's serviceAppUpdate.downloadPackage() call which
  // actually flips `notify` → `downloadPackage` (notify ∈
  // DOWNLOAD_ENTRY_STATUSES, so it is accepted) and starts the transfer.
  //
  // This listener is the only thing that drives a *mid-session* transition:
  // the first-launch dispatch above also calls downloadPackage(), but it runs
  // exactly once per app lifecycle so it cannot catch an in-session discovery.
  // On the event we kick the real download now instead of waiting for the next
  // cold start. (If the app is killed before this fires, status is still
  // `notify`, and the next cold start's checkForUpdates re-detects and
  // re-triggers downloadPackage() — no update is lost.)
  //
  // withDownloadMutex inside downloadPackage() collapses this with any
  // concurrent foreground-initiated download (user click / cold-start dispatch
  // / AppState resume) into a single in-flight transfer, so a redundant event
  // never starts a second download.
  useEffect(() => {
    if (!enabled) return undefined;
    const handler = (payload: {
      decision: string;
      step?: 'downloadPackage' | 'verifyASC';
    }) => {
      if (payload?.step === 'verifyASC') {
        defaultLogger.app.appUpdate.log(
          `StartAutoDownloadUpdate received → foreground verifyASC (${payload.decision})`,
        );
        void (async () => {
          const info =
            await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
          if (
            info.status === EAppUpdateStatus.verifyASCFailed &&
            getUpdateFileType(info) === EUpdateFileType.jsBundle &&
            Boolean(info.downloadedEvent) &&
            Boolean(
              info.updateError && isRetryableUpdateError(info.updateError),
            )
          ) {
            const resumeStep =
              await backgroundApiProxy.serviceAppUpdate.shouldResumeStalledDownload();
            if (resumeStep === 'verifyASC') {
              await verifyASC();
            }
          }
        })();
        return;
      }
      defaultLogger.app.appUpdate.log(
        `StartAutoDownloadUpdate received → foreground downloadPackage (${payload?.decision})`,
      );
      void (async () => {
        const info = await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
        if (
          platformEnv.isDesktop &&
          getUpdateFileType(info) === EUpdateFileType.appShell &&
          (!isAutoUpdateStrategy(info.updateStrategy) ||
            !(await backgroundApiProxy.serviceSetting.getEnableAutoDownloadAppUpdate()) ||
            !(await backgroundApiProxy.serviceAppUpdate.canDownloadCurrentTarget()))
        ) {
          return;
        }
        await downloadPackage();
      })();
    };
    appEventBus.on(EAppEventBusNames.StartAutoDownloadUpdate, handler);
    return () => {
      appEventBus.off(EAppEventBusNames.StartAutoDownloadUpdate, handler);
    };
  }, [downloadPackage, enabled, verifyASC]);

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

  // Single AppState listener for the whole app — replaces the per-mount
  // listeners that previously lived in `useAppUpdateInfo`. The service-
  // side cooldown gate is still consulted (defense-in-depth) but with
  // exactly one listener, the multi-mount race that motivated the
  // 30s cooldown band-aid no longer exists in practice.
  useEffect(() => {
    if (!enabled) return undefined;
    const sub = AppState.addEventListener('change', async (state) => {
      if (state !== 'active') return;
      const step =
        await backgroundApiProxy.serviceAppUpdate.shouldResumeStalledDownload();
      // Route by step so an ASC-only failure resumes via downloadASC()
      // instead of downloadPackage(). The latter clears downloadedEvent
      // and forces a full re-download of an already-on-disk package —
      // wasted bandwidth, especially under foreground/background churn
      // or a permanent 403/404 on the ASC URL.
      if (step === 'downloadPackage') {
        void downloadPackage();
      } else if (step === 'downloadASC') {
        void downloadASC();
      } else if (step === 'verifyASC') {
        void verifyASC();
      }
    });
    return () => sub.remove();
  }, [downloadASC, downloadPackage, enabled, verifyASC]);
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
