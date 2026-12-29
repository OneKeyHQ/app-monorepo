import { useCallback, useEffect, useRef } from 'react';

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
  'downloadPackage'
>;

// All desktop entry points share the renderer. Only the mounted foreground
// observer can retain a successful presentation across separate requests.
let foreground: { shown?: string } | undefined;
const pending = new Map<string, Promise<boolean>>();

export function useDesktopForceOwner(enabled: boolean, version?: string) {
  useEffect(() => {
    if (!enabled) return undefined;
    const owner: { shown?: string } = {};
    foreground = owner;
    return () => {
      if (foreground === owner) foreground = undefined;
    };
  }, [enabled]);
  useEffect(() => {
    if (enabled && foreground && foreground.shown !== version)
      foreground.shown = undefined;
  }, [enabled, version]);
}

export async function presentDesktopForce(
  version: string,
  present: (live: IAppUpdateInfo) => boolean | Promise<boolean>,
) {
  const active = pending.get(version);
  if (active) return active;
  const owner = foreground;
  const run = async () => {
    const release = acquireDeferredGuideBlocker();
    try {
      // Always dismiss fallback details, including when assessment beats
      // the atom observer. The target can change during dismissal.
      await closeDesktopUpdateDetails();
      const live = await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
      if (getForceVersion(live) !== version) return false;
      if (owner?.shown === version) return true;
      const shown = await present(live);
      if (owner && shown) owner.shown = version;
      return shown;
    } catch {
      defaultLogger.update.app.log(
        'desktopUpdateHandoff force-presentation-failed',
      );
      return false;
    } finally {
      release();
    }
  };
  const result = run();
  pending.set(version, result);
  try {
    return await result;
  } finally {
    pending.delete(version);
  }
}

export function useDesktopForceUpdateHandoff(
  pushFullModal: INavigation['pushFullModal'],
) {
  return useCallback(
    async (latestVersion: string) => {
      await presentDesktopForce(latestVersion, () => {
        pushFullModal(EModalRoutes.AppUpdateModal, {
          screen: EAppUpdateRoutes.UpdatePreview,
          params: { latestVersion, isForceUpdate: true, autoClose: true },
        });
        return true;
      });
    },
    [pushFullModal],
  );
}

export function useDesktopUpdateHandoff(
  pushFullModal: INavigation['pushFullModal'],
  { downloadPackage }: IDownloadActions,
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
        const silent = live.updateStrategy === EUpdateStrategy.silent;
        const changed = presentationIntent(live) !== releaseId;
        const autoDownload =
          !silent ||
          !changed ||
          (await backgroundApiProxy.serviceSetting.getEnableAutoDownloadAppUpdate()) !==
            false;
        await Machine.flow(
          'CapsuleReplacement',
          {
            forced: !!forced,
            changed,
            silent,
            autoDownload,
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
    [downloadPackage, onForceUpdate, pushFullModal],
  );
}
