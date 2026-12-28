import { Suspense, lazy, useCallback, useEffect, useRef } from 'react';

import { useIntl } from 'react-intl';

import {
  Dialog,
  Spinner,
  Toast,
  getDialogInstances,
} from '@onekeyhq/components';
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
  isUsableUpdateDownloadUrl,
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

import { presentationIntent, runReleaseAssessment } from './releaseAssessment';
import {
  hasBlockingUpdateOverlay,
  tryOpenUpdateDetails,
} from './updateDetailsHost';
import { useAppUpdateInfo } from './useAppUpdate';

const LazyDetails = lazy(async () => {
  const { UpdateCapsule } =
    await import('../TabPageHeader/components/UpdateCapsule.desktop');
  return { default: UpdateCapsule };
});

function canShowPackageDetails(info: IAppUpdateInfo) {
  return Machine.rules.MenuDetails({
    shell: getUpdateFileType(info) === EUpdateFileType.appShell,
    forced: info.updateStrategy === EUpdateStrategy.force,
    seamless: info.updateStrategy === EUpdateStrategy.seamless,
    manual: info.status === EAppUpdateStatus.manualInstall,
    store: !!info.storeUrl,
    source: isUsableUpdateDownloadUrl(info.downloadUrl),
  });
}

function UpdateMenuDetails({
  close,
  onManualInstall,
}: {
  close: () => Promise<void>;
  onManualInstall: (target: IAppUpdateInfo) => void;
}) {
  const { data, onViewReleaseInfo } = useAppUpdateInfo();
  useEffect(() => {
    Machine.flow(
      'CloseMenu',
      {
        done: data.status === EAppUpdateStatus.done,
        forced: data.updateStrategy === EUpdateStrategy.force,
      },
      {
        false: () => undefined,
        true: () => {
          void close();
        },
      },
    );
  }, [close, data.status, data.updateStrategy]);
  return (
    <Suspense fallback={<Spinner />}>
      <LazyDetails
        data={data}
        showUpdate
        detailsOnly
        onManualInstall={() => onManualInstall(data)}
        onWhatsNew={() => {
          void close().then(onViewReleaseInfo);
        }}
      />
    </Suspense>
  );
}

export function useDesktopUpdateMenu() {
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
    if (isLocked) void dialog.current?.close();
  }, [isLocked]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void dialog.current?.close();
    };
  }, []);

  useEffect(() => {
    let suppressEscapeKeyUp = false;
    const resetEscape = () => {
      suppressEscapeKeyUp = false;
    };
    const onEscape = (event: KeyboardEvent) => {
      const current = dialog.current;
      if (
        event.key !== 'Escape' ||
        event.isComposing ||
        event.keyCode === 229 ||
        !current ||
        lockedRef.current ||
        hasBlockingUpdateOverlay(true) ||
        getDialogInstances()
          .filter((instance) => instance.isExist())
          .at(-1) !== current
      )
        return;
      suppressEscapeKeyUp = true;
      event.preventDefault();
      event.stopImmediatePropagation();
      void current.close();
    };
    // Overlay's document capture handler otherwise swallows Escape on web.
    // Consume the paired keyup so the underlying page's back handler stays idle.
    const onEscapeKeyUp = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !suppressEscapeKeyUp) return;
      resetEscape();
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    globalThis.addEventListener('keydown', onEscape, true);
    globalThis.addEventListener('keyup', onEscapeKeyUp, true);
    globalThis.addEventListener('blur', resetEscape);
    return () => {
      globalThis.removeEventListener('keydown', onEscape, true);
      globalThis.removeEventListener('keyup', onEscapeKeyUp, true);
      globalThis.removeEventListener('blur', resetEscape);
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
    async (target?: IAppUpdateInfo, current?: IAppUpdateInfo) => {
      if (target) {
        const live =
          current ??
          (await backgroundApiProxy.serviceAppUpdate.getUpdateInfo());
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
    (target: IAppUpdateInfo) => {
      if (!canPresent() || dialog.current) return;
      if (tryOpenUpdateDetails(target)) return;
      const previousFocus = document.activeElement;
      const close = async () => {
        await dialog.current?.close();
      };
      dialog.current = Dialog.show({
        testID: 'desktop-update-details-dialog',
        title: intl.formatMessage({
          id: ETranslations.app_update_details__title,
        }),
        showFooter: false,
        dismissOnOverlayPress: true,
        renderContent: (
          <UpdateMenuDetails
            close={close}
            onManualInstall={(info) => {
              void close()
                .then(async () => {
                  if (await canShowResult(info))
                    await onUpdateActionWithInfo(info);
                })
                .catch((error) =>
                  defaultLogger.update.app.log(
                    getUpdateError(error, 'install').code,
                  ),
                );
            }}
          />
        ),
        onClose: () => {
          dialog.current = undefined;
          requestAnimationFrame(() => {
            if (
              !dialog.current &&
              !lockedRef.current &&
              !hasBlockingUpdateOverlay(true) &&
              previousFocus instanceof HTMLElement &&
              previousFocus.isConnected &&
              !previousFocus.closest('[inert]')
            )
              previousFocus.focus();
          });
        },
      });
    },
    [canPresent, canShowResult, intl, onUpdateActionWithInfo],
  );

  const showLatestVersion = useCallback(() => {
    dialog.current = Dialog.confirm({
      title: intl.formatMessage({
        id: ETranslations.update_app_update_latest_version,
      }),
      tone: 'success',
      icon: 'Ai3StarSolid',
      description: intl.formatMessage({
        id: ETranslations.update_app_up_to_date,
      }),
      onConfirmText: intl.formatMessage({ id: ETranslations.global_ok }),
      onClose: () => {
        dialog.current = undefined;
      },
    });
  }, [intl]);

  const showCheckRetry = useCallback(() => {
    dialog.current = Dialog.confirm({
      title: intl.formatMessage({ id: ETranslations.global_update_failed }),
      description: intl.formatMessage({
        id: ETranslations.global_network_error_help_text,
      }),
      onConfirmText: intl.formatMessage({ id: ETranslations.global_retry }),
      onConfirm: async ({ close }) => {
        await close();
        await checkAgain.current();
      },
      onClose: () => {
        dialog.current = undefined;
      },
    });
  }, [intl]);

  const onCheckUpdate = useCallback(async () => {
    if (checking.current || dialog.current || !canPresent()) return;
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
    const current = async (target?: IAppUpdateInfo, live?: IAppUpdateInfo) =>
      (await canShowResult(target, live)) && !cancelled;
    const preview = async (target: IAppUpdateInfo) => {
      if (await current(target))
        await onUpdateActionWithInfo(target, (live) => current(target, live));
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
        canShowMenuDetails: canShowPackageDetails,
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
          Machine.flow(
            'GuardRevision',
            {
              same:
                live.status !== EAppUpdateStatus.done &&
                presentationIntent(live) === presentationIntent(target) &&
                canShowPackageDetails(live),
            },
            {
              Discard: () => undefined,
              Commit: () => {
                openDetails(live);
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
    intl,
    onUpdateActionWithInfo,
    openDetails,
    showCheckRetry,
    showLatestVersion,
  ]);
  checkAgain.current = onCheckUpdate;
  return onCheckUpdate;
}
