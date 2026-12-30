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
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Canonical `isAutoUpdateStrategy` now lives in `shared` so kit-bg services
// can reuse it; re-export here so existing UI callers keep their import path.
export { isAutoUpdateStrategy };

/** The policy controls error visibility. */
export const isShowToastError = (updateStrategy: EUpdateStrategy) => {
  return Machine.rules.ShowError({
    silent: updateStrategy === EUpdateStrategy.silent,
    seamless: updateStrategy === EUpdateStrategy.seamless,
  });
};

/**
 * Keep automatic retries hidden. A verified package that needs a manual
 * installation must stay accessible even when delivery was silent.
 */
export const isShowAppUpdateUIWhenUpdating = ({
  updateStrategy,
  updateStatus,
}: {
  updateStrategy: EUpdateStrategy;
  updateStatus: EAppUpdateStatus;
}) => {
  return Machine.rules.Visible({
    silent: updateStrategy === EUpdateStrategy.silent,
    seamless: updateStrategy === EUpdateStrategy.seamless,
    ready: updateStatus === EAppUpdateStatus.ready,
    manualInstall: updateStatus === EAppUpdateStatus.manualInstall,
  });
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
  Machine.flow(
    'Reminder',
    {
      bundle: fileType === EUpdateFileType.jsBundle,
      ready: updateStatus === EAppUpdateStatus.ready,
    },
    {
      true: () => ETranslations.update_update_now,
      false: () => ETranslations.global_view,
    },
  );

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
  Machine.rules.MenuDetails({
    shell: getUpdateFileType(info) === EUpdateFileType.appShell,
    forced: info.updateStrategy === EUpdateStrategy.force,
    seamless: info.updateStrategy === EUpdateStrategy.seamless,
    manual: info.status === EAppUpdateStatus.manualInstall,
    store: !!info.storeUrl || !!platformEnv.isDesktopStore,
    source: isUsableUpdateDownloadUrl(info.downloadUrl),
  });

/**
 * Whether an update has already progressed past the initial states
 * (`notify` / `done`) into downloading, verifying, failed, ready, or
 * incomplete states.
 */
export const isAppUpdateStarted = (status: EAppUpdateStatus): boolean =>
  Machine.rules.StartedUpdate({ status });

// Presentation may follow a transfer as it progresses. Keep the artifact and
// consent pinned, and use the full updateIntent for any transfer or install.
export function presentationIntent(info: IAppUpdateInfo) {
  return updateIntent({
    ...info,
    currentUpdateAttemptId: undefined,
    downloadedEvent: undefined,
    readyAt: undefined,
  });
}

export function capsuleRouteFacts(
  info: IAppUpdateInfo,
  forced: boolean,
  previewStatus?: EAppUpdateStatus,
) {
  return {
    details: canShowDesktopPackageDetails(info),
    forced,
    preview: previewStatus !== undefined,
    started: isAppUpdateStarted(previewStatus ?? info.status),
  };
}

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
  return Machine.rules.HideIndicator({
    desktop: isDesktop,
    bundle: fileType === EUpdateFileType.jsBundle,
    details: appUpdateInfo
      ? canShowDesktopPackageDetails(appUpdateInfo, isDesktop)
      : false,
  });
};

export function shouldShowToolboxDot({
  isDesktop,
  appUpdateInfo,
  needUpdate,
  firmware,
  xfpMissing,
}: {
  isDesktop: boolean;
  appUpdateInfo: IAppUpdateInfo;
  needUpdate: boolean;
  firmware: boolean;
  xfpMissing: boolean;
}) {
  return Machine.rules.ToolboxDot({
    firmware,
    xfpMissing,
    needUpdate,
    visible: isShowAppUpdateUIWhenUpdating({
      updateStrategy: appUpdateInfo.updateStrategy,
      updateStatus: appUpdateInfo.status,
    }),
    redundant: isToolboxUpdateIndicatorRedundant({
      isDesktop,
      appUpdateInfo,
      fileType: getUpdateFileType(appUpdateInfo),
    }),
  });
}
