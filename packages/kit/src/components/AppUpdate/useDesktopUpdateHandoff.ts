import { useCallback, useRef } from 'react';

import { acquireDeferredGuideBlocker } from '@onekeyhq/components/src/hooks/useDeferredGuideBlocker';
import {
  EAppUpdateStatus,
  EUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';

import {
  closeDesktopUpdateDetails,
  openDesktopUpdateDetails,
} from './openDesktopUpdateDetails';

import type { IOpenDesktopUpdateDetailsOptions } from './openDesktopUpdateDetails';
import type { useDownloadPackage } from './useDownloadPackage';
import type useAppNavigation from '../../hooks/useAppNavigation';

type INavigation = ReturnType<typeof useAppNavigation>;
type IDownloadActions = Pick<
  ReturnType<typeof useDownloadPackage>,
  'downloadPackage' | 'downloadASC'
>;

export function useDesktopForceUpdateHandoff(
  pushFullModal: INavigation['pushFullModal'],
) {
  return useCallback(
    async (latestVersion: string) => {
      const release = acquireDeferredGuideBlocker();
      try {
        await closeDesktopUpdateDetails();
        // The preflight published a new target. Recheck after closing so a
        // newer target or an intervening unlock cannot be overwritten.
        const current =
          await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
        if (
          current.status !== EAppUpdateStatus.done &&
          current.updateStrategy === EUpdateStrategy.force &&
          current.latestVersion === latestVersion
        ) {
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
      const openDetails = async (current: IAppUpdateInfo) => {
        try {
          await openDesktopUpdateDetails(current, {
            formatMessage,
            source: 'download',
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
      try {
        await close();
        switch (target.status) {
          case EAppUpdateStatus.downloadASCFailed:
            void downloadASC().catch(() => {
              defaultLogger.update.app.log(
                'desktopUpdateHandoff asc-resume-failed',
              );
            });
            await openDetails(target);
            break;
          case EAppUpdateStatus.notify:
          case EAppUpdateStatus.done:
          case EAppUpdateStatus.failed:
          case EAppUpdateStatus.updateIncomplete:
          case EAppUpdateStatus.downloadPackageFailed:
          case EAppUpdateStatus.verifyASCFailed:
          case EAppUpdateStatus.verifyPackageFailed:
            await downloadPackage({
              userInitiated:
                target.status === EAppUpdateStatus.notify ? undefined : true,
              onDownloadStarted: openDetails,
              onForceUpdate,
            });
            break;
          default:
            await openDetails(target);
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
    [downloadASC, downloadPackage, onForceUpdate],
  );
}
