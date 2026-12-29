import { useCallback, useRef } from 'react';

import { acquireDeferredGuideBlocker } from '@onekeyhq/components/src/hooks/useDeferredGuideBlocker';
import {
  EAppUpdateStatus,
  EUpdateStrategy,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';

import {
  closeDesktopUpdateDetails,
  openDesktopUpdateDetails,
} from './openDesktopUpdateDetails';
import {
  canShowDesktopPackageDetails,
  isAppUpdateStarted,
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
    async (latestVersion: string) => {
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
        }
      } catch {
        defaultLogger.update.app.log(
          'desktopUpdateHandoff force-presentation-failed',
        );
      } finally {
        pendingForceVersions.delete(latestVersion);
        release();
      }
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
      const readDetailsTarget = async (accepted: IAppUpdateInfo) => {
        const current = await getCurrent();
        const forceVersion = getForceVersion(current);
        if (forceVersion) {
          await onForceUpdate(forceVersion);
          return undefined;
        }
        if (
          !canShowDesktopPackageDetails(accepted) ||
          !canShowDesktopPackageDetails(current) ||
          accepted.latestVersion !== target.latestVersion ||
          current.latestVersion !== target.latestVersion ||
          !isAppUpdateStarted(current.status)
        ) {
          return undefined;
        }
        return current;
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
        if (forced) {
          await onForceUpdate(forced);
        } else if (
          live.latestVersion &&
          live.latestVersion !== target.latestVersion &&
          live.status === EAppUpdateStatus.notify &&
          live.updateStrategy === EUpdateStrategy.manual &&
          canShowDesktopPackageDetails(live)
        ) {
          // Consent was for the old installer. Let the user review the new one.
          pushFullModal(EModalRoutes.AppUpdateModal, {
            screen: EAppUpdateRoutes.UpdatePreview,
            params: { latestVersion: live.latestVersion, autoClose: true },
          });
        }
      };
      try {
        await close();
        const current = await getCurrent();
        if (
          getForceVersion(current) ||
          current.latestVersion !== target.latestVersion
        ) {
          await presentReplacement(current);
          return;
        }
        if (
          !canShowDesktopPackageDetails(current) ||
          (current.status === EAppUpdateStatus.done &&
            target.status !== EAppUpdateStatus.done)
        ) {
          return;
        }
        switch (current.status) {
          case EAppUpdateStatus.downloadASCFailed:
            void downloadASC({
              intent: updateIntent(current),
              expectedStatus: current.status,
            }).catch(() => {
              defaultLogger.update.app.log(
                'desktopUpdateHandoff asc-resume-failed',
              );
            });
            await openDetails(current);
            break;
          case EAppUpdateStatus.notify:
          case EAppUpdateStatus.done:
          case EAppUpdateStatus.failed:
          case EAppUpdateStatus.updateIncomplete:
          case EAppUpdateStatus.downloadPackageFailed:
          case EAppUpdateStatus.verifyASCFailed:
          case EAppUpdateStatus.verifyPackageFailed: {
            let handled = false;
            await downloadPackage({
              intent: updateIntent(current),
              expectedStatus: current.status,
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
            // A superseded preflight or a switch to the store admits no stage.
            if (!handled) await presentReplacement(await getCurrent());
            break;
          }
          default:
            await openDetails(current);
            break;
        }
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
