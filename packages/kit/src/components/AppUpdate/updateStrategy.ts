// Pure predicates over EUpdateStrategy / EAppUpdateStatus. Extracted into
// their own file (rather than living in useAppUpdate.tsx) because both
// useAppUpdate.tsx and AppUpdateForeground.tsx need them, and putting them
// in either of those files creates a require cycle:
//
//   useAppUpdate.tsx → AppUpdateForeground.tsx (useAppUpdateForegroundEffects)
//   AppUpdateForeground.tsx → useAppUpdate.tsx (the predicates)
//
// Pulling the leaves down here breaks the cycle without changing any
// public API: useAppUpdate.tsx re-exports these for callers that
// previously imported them by name.

import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  getUpdateFileType,
  isAutoUpdateStrategy,
  isUsableUpdateDownloadUrl,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Canonical `isAutoUpdateStrategy` now lives in `shared` so kit-bg services
// can reuse it; re-export here so existing UI callers keep their import path.
export { isAutoUpdateStrategy };

/** Returns true when the strategy means "no user-visible toast on failure". */
export const isShowToastError = (updateStrategy: EUpdateStrategy) => {
  return (
    updateStrategy !== EUpdateStrategy.silent &&
    updateStrategy !== EUpdateStrategy.seamless
  );
};

/**
 * Whether the update-in-progress UI surface should be visible. seamless
 * is always invisible; manual / force are always visible; silent only
 * surfaces once the package is ready to install so background retries and
 * self-healing remain imperceptible to the user.
 */
export const isShowAppUpdateUIWhenUpdating = ({
  updateStrategy,
  updateStatus,
}: {
  updateStrategy: EUpdateStrategy;
  updateStatus: EAppUpdateStatus;
}) => {
  if (updateStrategy === EUpdateStrategy.seamless) {
    return false;
  }
  if (
    updateStrategy === EUpdateStrategy.manual ||
    updateStrategy === EUpdateStrategy.force
  ) {
    return true;
  }
  return updateStatus === EAppUpdateStatus.ready;
};

export const isForceUpdateStrategy = (updateStrategy: EUpdateStrategy) => {
  return updateStrategy === EUpdateStrategy.force;
};

/**
 * Label for the toolbox update reminder's action button. A downloaded hot
 * update (jsBundle at `ready`) applies by restarting on click, so it reads
 * "Update now"; every other state opens a flow (changelog / download-verify)
 * and keeps the generic "View".
 */
export const getUpdateReminderActionLabelId = ({
  fileType,
  updateStatus,
}: {
  fileType: EUpdateFileType;
  updateStatus: EAppUpdateStatus;
}): ETranslations =>
  fileType === EUpdateFileType.jsBundle &&
  updateStatus === EAppUpdateStatus.ready
    ? ETranslations.update_update_now
    : ETranslations.global_view;

/**
 * Whether a desktop update is owned by the top-right update capsule:
 * desktop app-shell update, neither force nor seamless, not in manualInstall,
 * no store redirect, and a usable HTTPS download URL.
 */
export const canShowDesktopPackageDetails = (
  info: IAppUpdateInfo,
  isDesktop = Boolean(platformEnv.isDesktop),
): boolean =>
  isDesktop &&
  getUpdateFileType(info) === EUpdateFileType.appShell &&
  info.updateStrategy !== EUpdateStrategy.force &&
  info.updateStrategy !== EUpdateStrategy.seamless &&
  info.status !== EAppUpdateStatus.manualInstall &&
  !info.storeUrl &&
  isUsableUpdateDownloadUrl(info.downloadUrl);

/**
 * Whether an update has already progressed past the initial states
 * (`notify` / `done`) into downloading, verifying, failed, ready, or
 * incomplete states.
 */
export const isAppUpdateStarted = (status: EAppUpdateStatus): boolean =>
  status !== EAppUpdateStatus.notify && status !== EAppUpdateStatus.done;

export const shouldOpenStartedDesktopUpdateDetails = (
  info: IAppUpdateInfo,
  status = info.status,
): boolean => canShowDesktopPackageDetails(info) && isAppUpdateStarted(status);

/**
 * Desktop surfaces dedicated header controls for hot updates and
 * capsule-managed app-shell updates, so the in-toolbox indicators (the Action
 * Center reminder bar AND the more-actions dot) are duplicates and must be
 * hidden. Native, store builds, manualInstall, and force updates keep them.
 */
export const isToolboxUpdateIndicatorRedundant = ({
  isDesktop,
  fileType,
  appUpdateInfo,
}: {
  isDesktop: boolean;
  fileType: EUpdateFileType;
  appUpdateInfo?: IAppUpdateInfo;
}): boolean => {
  if (!isDesktop) return false;
  if (fileType === EUpdateFileType.jsBundle) return true;
  return appUpdateInfo
    ? canShowDesktopPackageDetails(appUpdateInfo, isDesktop)
    : false;
};
