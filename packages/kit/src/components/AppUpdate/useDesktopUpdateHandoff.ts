import { useCallback, useRef } from 'react';

import { acquireDeferredGuideBlocker } from '@onekeyhq/components/src/hooks/useDeferredGuideBlocker';
import {
  EAppUpdateStatus,
  EUpdateStrategy,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';

import {
  closeDesktopUpdateDetails,
  isDesktopUpdatePreviewBlocked,
  openDesktopUpdateDetails,
} from './openDesktopUpdateDetails';
import {
  canShowDesktopPackageDetails,
  isAppUpdateStarted,
  presentationIntent,
} from './updateStrategy';

import type { IOpenDesktopUpdateDetailsOptions } from './openDesktopUpdateDetails';
import type { useDownloadPackage } from './useDownloadPackage';
import type useAppNavigation from '../../hooks/useAppNavigation';

export function getForceVersion(info: IAppUpdateInfo): string | undefined {
  return info.status !== EAppUpdateStatus.done &&
    info.updateStrategy === EUpdateStrategy.force
    ? info.latestVersion
    : undefined;
}

type INavigation = ReturnType<typeof useAppNavigation>;
type IDownloadActions = Pick<
  ReturnType<typeof useDownloadPackage>,
  'downloadPackage' | 'downloadASC'
>;

// A live release refresh and the retry callback can request the same handoff
// while the fallback dialog is still dismissing.
const pendingForceVersions = new Set<string>();

export function useDesktopForceUpdateHandoff(
  pushFullModal: INavigation['pushFullModal'],
) {
  return useCallback(
    async (latestVersion: string, onDiscard?: () => void) => {
      if (pendingForceVersions.has(latestVersion)) return;
      pendingForceVersions.add(latestVersion);
      const release = acquireDeferredGuideBlocker();
      try {
        await closeDesktopUpdateDetails();
        // The preflight published a new target. Recheck after closing so a
        // newer target or an intervening unlock cannot be overwritten.
        const current =
          await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
        if (getForceVersion(current) === latestVersion) {
          pushFullModal(EModalRoutes.AppUpdateModal, {
            screen: EAppUpdateRoutes.UpdatePreview,
            params: { latestVersion, isForceUpdate: true, autoClose: true },
          });
          return;
        }
      } catch {
        defaultLogger.update.app.log(
          'desktopUpdateHandoff force-presentation-failed',
        );
      } finally {
        pendingForceVersions.delete(latestVersion);
        release();
      }
      onDiscard?.();
    },
    [pushFullModal],
  );
}

export function useDesktopUpdateHandoff(
  pushFullModal: INavigation['pushFullModal'],
  { downloadPackage, downloadASC }: IDownloadActions,
) {
  const inFlight = useRef(false);
  const onForceUpdate = useDesktopForceUpdateHandoff(pushFullModal);
  return useCallback(
    async (
      target: IAppUpdateInfo,
      close: () => void | Promise<void>,
      formatMessage: IOpenDesktopUpdateDetailsOptions['formatMessage'],
    ) => {
      if (inFlight.current) return;
      inFlight.current = true;
      let releaseGuideHold: (() => void) | undefined =
        acquireDeferredGuideBlocker();
      const release = () => {
        releaseGuideHold?.();
        releaseGuideHold = undefined;
      };
      const getCurrent = () =>
        backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
      // Freeze consent before closing. A transfer can advance while the UI exits.
      const intent = updateIntent(target);
      const releaseId = presentationIntent(target);
      const readDetailsTarget = async (accepted: IAppUpdateInfo) => {
        const current = await getCurrent();
        const forceVersion = getForceVersion(current);
        return Machine.flow(
          'CapsuleProgress',
          {
            forced: !!forceVersion,
            same:
              presentationIntent(accepted) === releaseId &&
              presentationIntent(current) === releaseId,
            details: canShowDesktopPackageDetails(current),
            started: isAppUpdateStarted(current.status),
          },
          {
            Force: async () => {
              if (forceVersion) await onForceUpdate(forceVersion);
              return undefined;
            },
            Details: () => current,
            Discard: () => undefined,
          },
        );
      };
      const openDetails = async (accepted: IAppUpdateInfo) => {
        try {
          const current = await readDetailsTarget(accepted);
          if (!current) return;
          await openDesktopUpdateDetails(current, {
            formatMessage,
            source: 'download',
            canPresent: async () => Boolean(await readDetailsTarget(accepted)),
            waitForOverlayExit: true,
            onlyIfHostUnavailable: current.status !== EAppUpdateStatus.ready,
          });
        } catch {
          defaultLogger.update.app.log(
            'desktopUpdateHandoff details-presentation-failed',
          );
        } finally {
          release();
        }
      };
      const presentReplacement = async (live: IAppUpdateInfo) => {
        const forced = getForceVersion(live);
        await Machine.flow(
          'CapsuleReplacement',
          {
            forced: !!forced,
            changed: presentationIntent(live) !== releaseId,
            details: canShowDesktopPackageDetails(live),
            notify: live.status === EAppUpdateStatus.notify,
            manual: live.updateStrategy === EUpdateStrategy.manual,
          },
          {
            Force: () => (forced ? onForceUpdate(forced) : undefined),
            Discard: () => undefined,
            Preview: async () => {
              const latest = await getCurrent();
              const forceVersion = getForceVersion(latest);
              if (forceVersion) {
                await onForceUpdate(forceVersion);
                return;
              }
              Machine.flow(
                'PromptOwner',
                {
                  same:
                    !!live.latestVersion &&
                    latest.status === live.status &&
                    updateIntent(latest) === updateIntent(live),
                  locked: await isDesktopUpdatePreviewBlocked(),
                },
                {
                  false: () => undefined,
                  true: () =>
                    pushFullModal(EModalRoutes.AppUpdateModal, {
                      screen: EAppUpdateRoutes.UpdatePreview,
                      params: {
                        latestVersion: live.latestVersion,
                        autoClose: true,
                      },
                    }),
                },
              );
            },
          },
        );
      };
      try {
        await close();
        const current = await getCurrent();
        const request = { intent, expectedStatus: target.status };
        await Machine.flow(
          'CapsuleHandoff',
          {
            status: current.status,
            details: canShowDesktopPackageDetails(current),
            forced: !!getForceVersion(current),
            sameRelease: presentationIntent(current) === releaseId,
            sameIntent:
              current.status === target.status &&
              updateIntent(current) === intent,
          },
          {
            Discard: () => undefined,
            Reconcile: () => presentReplacement(current),
            Details: () => openDetails(current),
            Fetch: () => {
              void downloadASC(request).catch(() => {
                defaultLogger.update.app.log(
                  'desktopUpdateHandoff asc-resume-failed',
                );
              });
              return openDetails(current);
            },
            Download: async () => {
              let handled = false;
              await downloadPackage({
                ...request,
                userInitiated: true,
                onDownloadStarted: (accepted) => {
                  handled = true;
                  return openDetails(accepted);
                },
                onForceUpdate: (version) => {
                  handled = true;
                  return onForceUpdate(version);
                },
              });
              if (!handled) await presentReplacement(await getCurrent());
            },
          },
        );
      } catch {
        defaultLogger.update.app.log(
          'desktopUpdateHandoff optional-presentation-failed',
        );
      } finally {
        release();
        inFlight.current = false;
      }
    },
    [downloadASC, downloadPackage, onForceUpdate, pushFullModal],
  );
}
