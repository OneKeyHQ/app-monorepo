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
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';

import {
  closeDesktopUpdateDetails,
  isDesktopUpdateDetailsOpen,
  openDesktopUpdateDetails,
} from './openDesktopUpdateDetails.desktop';
import { hasBlockingUpdateOverlay } from './updateDetailsHost';
import {
  canShowDesktopPackageDetails,
  isAppUpdateStarted,
} from './updateStrategy';
import { isAutoUpdateStrategy, useAppUpdateInfo } from './useAppUpdate';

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

  const openDetails = useCallback(
    async (target: IAppUpdateInfo) => {
      if (!canPresent() || dialog.current) return;
      await openDesktopUpdateDetails(target, {
        formatMessage: (descriptor) => intl.formatMessage(descriptor),
        isLocked: lockedRef.current,
      });
    },
    [canPresent, intl],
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

  const handlePackageUpdate = useCallback(
    async (response: IAppUpdateInfo) => {
      const autoDownload =
        response.updateStrategy !== EUpdateStrategy.manual &&
        (await backgroundApiProxy.serviceSetting.getEnableAutoDownloadAppUpdate());
      if ((await appIsLocked.get()) || !canPresent()) return;
      if (response.status === EAppUpdateStatus.notify && !autoDownload) {
        onUpdateActionWithInfo(response);
      } else {
        await openDetails(response);
      }
    },
    [canPresent, onUpdateActionWithInfo, openDetails],
  );

  const handleCheckResult = useCallback(
    async (isNeedUpdate: boolean, response: IAppUpdateInfo) => {
      if (isNeedUpdate && canShowDesktopPackageDetails(response, true)) {
        await handlePackageUpdate(response);
        return;
      }
      const auto = isAutoUpdateStrategy(
        response.updateStrategy ?? EUpdateStrategy.manual,
      );
      if (isNeedUpdate && auto) {
        const enabled =
          getUpdateFileType(response) !== EUpdateFileType.appShell ||
          (await backgroundApiProxy.serviceSetting.getEnableAutoDownloadAppUpdate());
        if ((await appIsLocked.get()) || !canPresent()) return;
        if (!enabled) {
          onUpdateActionWithInfo(response);
          return;
        }
        void downloadPackage?.();
      }
      if (isNeedUpdate && !auto) {
        onUpdateActionWithInfo(response);
      } else {
        showLatestVersion();
      }
    },
    [
      canPresent,
      downloadPackage,
      handlePackageUpdate,
      onUpdateActionWithInfo,
      showLatestVersion,
    ],
  );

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

  const handleCheckError = useCallback(async () => {
    if ((await appIsLocked.get()) || !canPresent()) return;
    const local = await backgroundApiProxy.serviceAppUpdate
      .getUpdateInfo()
      .catch(() => undefined);
    if (
      local &&
      isAppUpdateStarted(local.status) &&
      canShowDesktopPackageDetails(local, true)
    ) {
      if ((await appIsLocked.get()) || !canPresent()) return;
      await openDetails(local);
      Toast.error({
        title: intl.formatMessage({ id: ETranslations.global_network_error }),
      });
      return;
    }
    showCheckRetry();
  }, [canPresent, intl, openDetails, showCheckRetry]);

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
    try {
      const { isNeedUpdate, response } = await checkForUpdates();
      if ((await appIsLocked.get()) || !canPresent()) return;
      if (!response)
        throw new OneKeyLocalError('Update check returned no result');
      await handleCheckResult(isNeedUpdate, response);
    } catch {
      await handleCheckError();
    } finally {
      loading?.close();
      checking.current = false;
    }
  }, [canPresent, checkForUpdates, handleCheckError, handleCheckResult, intl]);
  checkAgain.current = onCheckUpdate;
  return onCheckUpdate;
}
