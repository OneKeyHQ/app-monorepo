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
  isAutoUpdateStrategy,
} from '@onekeyhq/shared/src/appUpdate';
import { Machine } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { ETranslations } from '@onekeyhq/shared/src/locale';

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
  return Machine.rules.Visible({
    silent: updateStrategy === EUpdateStrategy.silent,
    seamless: updateStrategy === EUpdateStrategy.seamless,
    ready: updateStatus === EAppUpdateStatus.ready,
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
 * Desktop surfaces a dedicated "Update" button in the header for hot updates,
 * so the in-toolbox indicators (the Action Center reminder bar AND the
 * more-actions dot, which would otherwise open an empty Action Center) are
 * duplicates. Treat the desktop + jsBundle combination as redundant and hide
 * both. Native has no header button, so they remain the only affordance.
 */
export const isToolboxUpdateIndicatorRedundant = ({
  isDesktop,
  fileType,
}: {
  isDesktop: boolean;
  fileType: EUpdateFileType;
}): boolean =>
  Machine.rules.HideIndicator({
    desktop: !!isDesktop,
    bundle: fileType === EUpdateFileType.jsBundle,
  });
