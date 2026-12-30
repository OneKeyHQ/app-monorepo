// Public API for the app-update module. Consumers previously imported
// from `@onekeyhq/kit/src/components/UpdateReminder/hooks` — those
// imports now point here.

export {
  canShowDesktopPackageDetails,
  isAppUpdateStarted,
  isAutoUpdateStrategy,
  isForceUpdateStrategy,
  isShowAppUpdateUIWhenUpdating,
  getUpdateReminderActionLabelId,
  isToolboxUpdateIndicatorRedundant,
  renderSettingsVersionItem,
  renderVersionNotice,
  useAppChangeLog,
  useAppUpdateInfo,
  useDownloadPackage,
  // Re-exported pure utilities (extracted from hooks.tsx so they can be
  // unit-tested independently and reused outside the React tree).
  computeDownloadRetryDelayMs,
  runDownloadWithRetry,
  buildSoftwareUpdateParams,
  getUpdatePlatform,
  asOptionalString,
  asString,
} from './useAppUpdate';

export { AppUpdateForeground } from './AppUpdateForeground';

export { shouldShowToolboxDot } from './updateStrategy';
