import { useCallback, useMemo } from 'react';

import { useAppUpdatePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/appUpdate';
import {
  type EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  type IAppUpdateInfo,
} from '@onekeyhq/shared/src/appUpdate/type';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EAppUpdateRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';
import { usePromiseResult } from '../../hooks/usePromiseResult';

export {
  asOptionalString,
  asString,
  buildSoftwareUpdateParams,
  getUpdatePlatform,
} from './updateAnalytics';

// Web updates via Service Worker (apps/web/src/service-worker.js).
// Keep the same public exports without bundling UpdatePolicyDecisions or OTA hooks.
export const isAutoUpdateStrategy = (strategy: EUpdateStrategy): boolean =>
  strategy === EUpdateStrategy.silent || strategy === EUpdateStrategy.seamless;

export const isForceUpdateStrategy = (strategy: EUpdateStrategy): boolean =>
  strategy === EUpdateStrategy.force;

export const isShowAppUpdateUIWhenUpdating = (_params: {
  updateStrategy: EUpdateStrategy;
  updateStatus: EAppUpdateStatus;
}): boolean => false;

export const getUpdateReminderActionLabelId = (_params: {
  fileType: EUpdateFileType;
  updateStatus: EAppUpdateStatus;
}): ETranslations => ETranslations.global_view;

export const isToolboxUpdateIndicatorRedundant = (_params: {
  isDesktop: boolean;
  fileType: EUpdateFileType;
}): boolean => false;

export const shouldShowToolboxDot = ({
  firmware,
  xfpMissing,
}: Parameters<typeof import('./updateStrategy').shouldShowToolboxDot>[0]) =>
  firmware || xfpMissing;

export const useAppChangeLog = () => {
  const response = usePromiseResult(
    () => backgroundApiProxy.serviceAppUpdate.fetchChangeLog(),
    [],
  );
  return useMemo(() => response.result, [response.result]);
};

const NOOP_ASYNC = async () => undefined;
const NOOP_SYNC = () => undefined;

const NOOP_WEB_DOWNLOAD_PACKAGE = {
  downloadPackage: NOOP_ASYNC,
  requestTransfer: NOOP_SYNC,
  resumeTransfer: NOOP_ASYNC,
  verifyPackage: NOOP_ASYNC,
  verifyASC: NOOP_ASYNC,
  downloadASC: NOOP_ASYNC,
  resetToInComplete: NOOP_ASYNC,
  installPackage: NOOP_ASYNC,
  manualInstallPackage: NOOP_ASYNC,
  showUpdateInCompleteDialog: NOOP_SYNC,
};

export const useDownloadPackage = () => NOOP_WEB_DOWNLOAD_PACKAGE;

const reloadWebAppForUpdate = () => {
  const sw = globalThis.navigator?.serviceWorker;
  if (!sw?.getRegistration) {
    globalThis.location?.reload?.();
    return;
  }
  let reloaded = false;
  const reloadOnce = () => {
    if (reloaded) return;
    reloaded = true;
    globalThis.location?.reload?.();
  };
  const fallbackTimer = setTimeout(reloadOnce, 1500);
  void sw
    .getRegistration()
    .then(async (registration) => {
      await registration?.update?.().catch(() => undefined);
      const waiting = registration?.waiting;
      if (waiting) {
        sw.addEventListener?.('controllerchange', reloadOnce, { once: true });
        waiting.postMessage({ type: 'SKIP_WAITING' });
        return;
      }
      clearTimeout(fallbackTimer);
      reloadOnce();
    })
    .catch(() => {
      clearTimeout(fallbackTimer);
      reloadOnce();
    });
};

export const useAppUpdateInfo = (isFullModal = false, _autoCheck = false) => {
  const [appUpdateInfo] = useAppUpdatePersistAtom();
  const navigation = useAppNavigation();

  const onViewReleaseInfo = useCallback(() => {
    if (platformEnv.isE2E) {
      return;
    }
    setTimeout(() => {
      const pushModal = isFullModal
        ? navigation.pushFullModal
        : navigation.pushModal;
      pushModal(EModalRoutes.AppUpdateModal, {
        screen: EAppUpdateRoutes.WhatsNew,
      });
    });
  }, [isFullModal, navigation.pushFullModal, navigation.pushModal]);

  const checkForUpdates = useCallback(
    async () => ({
      isForceUpdate: false,
      isNeedUpdate: false,
      isRollback: false,
      updateFileType: EUpdateFileType.appShell,
      response: undefined as IAppUpdateInfo | undefined,
    }),
    [],
  );

  return useMemo(
    () => ({
      isNeedUpdate: false,
      updateFileType: EUpdateFileType.appShell,
      data: appUpdateInfo,
      onUpdateAction: NOOP_SYNC,
      onUpdateActionWithInfo: NOOP_SYNC,
      onUpdateActionDirect: NOOP_SYNC,
      toUpdatePreviewPage: reloadWebAppForUpdate,
      onViewReleaseInfo,
      checkForUpdates,
      downloadPackage: NOOP_ASYNC,
    }),
    [appUpdateInfo, checkForUpdates, onViewReleaseInfo],
  );
};

export const computeDownloadRetryDelayMs = (_attempt: number): number => 0;

export async function runDownloadWithRetry<T>(
  operation: () => Promise<T>,
): Promise<T> {
  return operation();
}

export function AppUpdateForeground() {
  return null;
}

export function renderSettingsVersionItem<T>(
  _info: Pick<ReturnType<typeof useAppUpdateInfo>, 'data' | 'isNeedUpdate'>,
  views: { Upgrade: () => T; Current: () => T },
) {
  return views.Current();
}

export function renderVersionNotice<T>(
  facts: {
    missing: boolean;
    sameApp: boolean;
    sameBundle: boolean;
    hidden: boolean;
  },
  render: () => T,
) {
  return !facts.hidden && (facts.missing || (facts.sameApp && facts.sameBundle))
    ? render()
    : null;
}
