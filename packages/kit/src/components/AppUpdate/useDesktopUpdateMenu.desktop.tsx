import { useCallback, useEffect, useRef } from 'react';

import { useIntl } from 'react-intl';

import { Dialog, Toast } from '@onekeyhq/components';
import type { IDialogInstance } from '@onekeyhq/components';
import {
  appIsLocked,
  useAppIsLockedAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  getUpdateFileType,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { getUpdateError } from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';

import { registerDesktopUpdateDialogEscape } from './desktopUpdateDialogEscape.desktop';
import {
  closeDesktopUpdateDetails,
  isDesktopUpdateDetailsOpen,
  openDesktopUpdateDetails,
} from './openDesktopUpdateDetails.desktop';
import { presentationIntent, runReleaseAssessment } from './releaseAssessment';
import { hasBlockingUpdateOverlay } from './updateDetailsHost';
import {
  canShowDesktopPackageDetails,
  isAppUpdateStarted,
} from './updateStrategy';
import { useAppUpdateInfo } from './useAppUpdate';
import {
  getForceVersion,
  useDesktopForceUpdateHandoff,
} from './useDesktopUpdateHandoff';

export function useDesktopUpdateMenu() {
  const navigation = useAppNavigation();
  const onForceUpdate = useDesktopForceUpdateHandoff(navigation.pushFullModal);
  const intl = useIntl();
  const { checkForUpdates, downloadPackage, onUpdateActionWithInfo } =
    useAppUpdateInfo();
  const [isLocked] = useAppIsLockedAtom();
  const lockedRef = useRef(isLocked);
  lockedRef.current = isLocked;
  const checking = useRef(false);
  const mounted = useRef(true);
  const dialog = useRef<IDialogInstance | undefined>(undefined);
  const checkAgain = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    if (isLocked) {
      void dialog.current?.close();
      void closeDesktopUpdateDetails();
    }
  }, [isLocked]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void dialog.current?.close();
    };
  }, []);

  const canPresent = useCallback(() => {
    if (!mounted.current || lockedRef.current) return false;
    if (hasBlockingUpdateOverlay(true)) {
      Toast.message({
        title: intl.formatMessage({
          id: ETranslations.app_update_finish_first__msg,
        }),
      });
      return false;
    }
    return true;
  }, [intl]);

  const canShowResult = useCallback(
    async (target?: IAppUpdateInfo) => {
      if (target) {
        const live = await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
        if (
          live.status !== target.status ||
          updateIntent(live) !== updateIntent(target)
        )
          return false;
      }
      return !(await appIsLocked.get()) && canPresent();
    },
    [canPresent],
  );

  const openDetails = useCallback(
    async (target: IAppUpdateInfo) => {
      if (!canPresent() || dialog.current) return;
      await openDesktopUpdateDetails(target, {
        formatMessage: (descriptor) => intl.formatMessage(descriptor),
        isLocked: lockedRef.current,
        source: 'menu',
      });
    },
    [canPresent, intl],
  );

  const showConfirmation = useCallback(
    (props: Parameters<typeof Dialog.confirm>[0]) => {
      const escape: { release?: () => void } = {};
      const instance = Dialog.confirm({
        ...props,
        onClose: () => {
          if (dialog.current === instance) dialog.current = undefined;
          escape.release?.();
        },
      });
      dialog.current = instance;
      escape.release = registerDesktopUpdateDialogEscape(instance, () => {
        if (!lockedRef.current) {
          void (async () => {
            try {
              await instance.close();
            } catch {
              defaultLogger.update.app.log(
                'desktopUpdateMenu dialog-close-failed',
              );
            }
          })();
        }
      });
    },
    [],
  );

  const showLatestVersion = useCallback(() => {
    showConfirmation({
      title: intl.formatMessage({
        id: ETranslations.update_app_update_latest_version,
      }),
      tone: 'success',
      icon: 'Ai3StarSolid',
      description: intl.formatMessage({
        id: ETranslations.update_app_up_to_date,
      }),
      onConfirmText: intl.formatMessage({ id: ETranslations.global_ok }),
    });
  }, [intl, showConfirmation]);

  const showCheckRetry = useCallback(() => {
    showConfirmation({
      title: intl.formatMessage({ id: ETranslations.global_update_failed }),
      description: intl.formatMessage({
        id: ETranslations.global_network_error_help_text,
      }),
      onConfirmText: intl.formatMessage({ id: ETranslations.global_retry }),
      onConfirm: async ({ close }) => {
        await close();
        await checkAgain.current();
      },
    });
  }, [intl, showConfirmation]);

  const onCheckUpdate = useCallback(async () => {
    if (
      checking.current ||
      dialog.current ||
      isDesktopUpdateDetailsOpen() ||
      !canPresent()
    )
      return;
    checking.current = true;
    const loading = Toast.loading({
      title: intl.formatMessage({
        id: ETranslations.update_checking_for_updates,
      }),
      duration: Infinity,
    });
    defaultLogger.update.app.log('checkForUpdates');
    // The durable command may finish after a cache reset or a lock event.
    let cancelled = false;
    const cancel = () => {
      cancelled = true;
    };
    appEventBus.on(EAppEventBusNames.CancelAppUpdateTransfer, cancel);
    let checkedForce: string | undefined;
    const current = async (target?: IAppUpdateInfo) => {
      const allowed = await canShowResult(target);
      if (
        !allowed &&
        checkedForce &&
        mounted.current &&
        !cancelled &&
        (lockedRef.current || (await appIsLocked.get()))
      ) {
        void onForceUpdate(checkedForce, true);
      }
      return allowed && !cancelled;
    };
    const preview = async (target: IAppUpdateInfo) => {
      // Only a preview may follow progress. Downloads still require the exact checked intent.
      const canOpen = async (live: IAppUpdateInfo) => {
        return Machine.flow(
          'CapsuleConfirm',
          {
            same:
              live.status === target.status &&
              updateIntent(live) === updateIntent(target),
            locked: !(await current()),
            notified: target.status === EAppUpdateStatus.notify,
            sameRelease:
              presentationIntent(live) === presentationIntent(target),
            details: canShowDesktopPackageDetails(live, true),
            started: isAppUpdateStarted(live.status),
          },
          { Confirm: () => true, Details: () => true, Discard: () => false },
        );
      };
      const live = await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
      if (await canOpen(live)) await onUpdateActionWithInfo(target, canOpen);
    };
    const retry = async () => {
      const allowed = await current().catch((error: unknown) => {
        defaultLogger.update.app.log(
          `app-update Retry guard failed: ${getUpdateError(error, 'download').code}`,
        );
        return false;
      });
      if (allowed) showCheckRetry();
    };
    try {
      await runReleaseAssessment({
        manual: true,
        readRelease: async () => {
          const { isNeedUpdate, response } = await checkForUpdates();
          checkedForce =
            isNeedUpdate && response ? getForceVersion(response) : undefined;
          return {
            current: await current(),
            release: response
              ? {
                  response,
                  isNeedUpdate: !!isNeedUpdate,
                  isRollback: !!response.isRollbackTarget,
                  shell:
                    getUpdateFileType(response) === EUpdateFileType.appShell,
                  strategy:
                    response.status === EAppUpdateStatus.manualInstall
                      ? EUpdateStrategy.manual
                      : (response.updateStrategy ?? EUpdateStrategy.manual),
                }
              : undefined,
          };
        },
        canShowMenuDetails: (target) =>
          canShowDesktopPackageDetails(target, true),
        readLocalInfo: () =>
          backgroundApiProxy.serviceAppUpdate.getUpdateInfo(),
        readAutoPreference: async (release) => {
          const enabled =
            !release.shell ||
            (await backgroundApiProxy.serviceSetting.getEnableAutoDownloadAppUpdate());
          if (!(await current())) return 'Rejected';
          return enabled;
        },
        onShowUpToDate: async (target) => {
          if (await current(target)) showLatestVersion();
        },
        onShowOffer: preview,
        onShowStore: preview,
        onShowForced: preview,
        onShowForcedStore: preview,
        onShowOptIn: preview,
        onShowUpdateDetails: async (target, source) => {
          const live =
            await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
          if (!(await current())) return;
          await Machine.flow(
            'GuardRevision',
            {
              same:
                live.status !== EAppUpdateStatus.done &&
                presentationIntent(live) === presentationIntent(target) &&
                canShowDesktopPackageDetails(live, true),
            },
            {
              Discard: async () => undefined,
              Commit: async () => {
                await openDetails(live);
                if (source === 'offline') {
                  Toast.error({
                    title: intl.formatMessage({
                      id: ETranslations.global_network_error,
                    }),
                  });
                }
              },
            },
          );
        },
        onShowCheckRetry: retry,
        onRequestTransfer: async (target) => {
          if (!(await current(target))) return;
          void downloadPackage?.({
            onForceUpdate,
            intent: updateIntent(target),
            expectedStatus: target.status,
          });
        },
      });
    } catch (error) {
      if (!cancelled && !dialog.current) {
        defaultLogger.update.app.log(
          `app-update Check failed: ${getUpdateError(error, 'download').code}`,
        );
        await retry();
      }
    } finally {
      appEventBus.off(EAppEventBusNames.CancelAppUpdateTransfer, cancel);
      loading?.close();
      checking.current = false;
    }
  }, [
    canPresent,
    canShowResult,
    checkForUpdates,
    downloadPackage,
    onForceUpdate,
    intl,
    onUpdateActionWithInfo,
    openDetails,
    showCheckRetry,
    showLatestVersion,
  ]);
  checkAgain.current = onCheckUpdate;
  return onCheckUpdate;
}
