import semver from 'semver';

import platformEnv from '../platformEnv';
import { syncStorage } from '../storage/instance/syncStorageInstance';
import { EAppSyncStorageKeys } from '../storage/syncStorageKeys';

import { EAppUpdateStatus, EUpdateFileType, EUpdateStrategy } from './type';

import type { IAppUpdateInfo, IResolvedUpdateDecision } from './type';
import type { IDownloadProgressScope } from '../modules3rdParty/auto-update/type';

export * from './utils';
export * from './type';

export const APP_UPDATE_IN_FLIGHT_STATUSES: ReadonlySet<EAppUpdateStatus> =
  new Set([
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.downloadASC,
    EAppUpdateStatus.verifyASC,
    EAppUpdateStatus.verifyPackage,
  ]);

export const APP_UPDATE_FAILED_STATUSES: ReadonlySet<EAppUpdateStatus> =
  new Set([
    EAppUpdateStatus.downloadPackageFailed,
    EAppUpdateStatus.downloadASCFailed,
    EAppUpdateStatus.verifyASCFailed,
    EAppUpdateStatus.verifyPackageFailed,
    EAppUpdateStatus.failed,
    EAppUpdateStatus.updateIncomplete,
  ]);

export const APP_UPDATE_DOWNLOAD_ENTRY_STATUSES: ReadonlySet<EAppUpdateStatus> =
  new Set([
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.downloadPackage,
    ...APP_UPDATE_FAILED_STATUSES,
  ]);

export const APP_UPDATE_TERMINAL_STATUSES: ReadonlySet<EAppUpdateStatus> =
  new Set([
    EAppUpdateStatus.done,
    EAppUpdateStatus.ready,
    EAppUpdateStatus.manualInstall,
    ...APP_UPDATE_FAILED_STATUSES,
  ]);

/**
 * Explicit legal transition graph for EAppUpdateStatus.
 * Guarantees that `ready` is only reachable after `verifyPackage`,
 * `verifyPackage` is only reachable after `verifyASC` (or retry),
 * and `verifyASC` is only reachable after `downloadASC` (or retry).
 */
export const APP_UPDATE_ALLOWED_TRANSITIONS: Readonly<
  Record<EAppUpdateStatus, ReadonlySet<EAppUpdateStatus>>
> = {
  [EAppUpdateStatus.done]: new Set([
    EAppUpdateStatus.done,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
  ]),
  [EAppUpdateStatus.notify]: new Set([
    EAppUpdateStatus.notify,
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
  ]),
  [EAppUpdateStatus.downloadPackage]: new Set([
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.downloadPackageFailed,
    EAppUpdateStatus.downloadASC,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
  ]),
  [EAppUpdateStatus.downloadPackageFailed]: new Set([
    EAppUpdateStatus.downloadPackageFailed,
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
  ]),
  [EAppUpdateStatus.downloadASC]: new Set([
    EAppUpdateStatus.downloadASC,
    EAppUpdateStatus.downloadASCFailed,
    EAppUpdateStatus.verifyASC,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
  ]),
  [EAppUpdateStatus.downloadASCFailed]: new Set([
    EAppUpdateStatus.downloadASCFailed,
    EAppUpdateStatus.downloadASC,
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
  ]),
  [EAppUpdateStatus.verifyASC]: new Set([
    EAppUpdateStatus.verifyASC,
    EAppUpdateStatus.verifyASCFailed,
    EAppUpdateStatus.verifyPackage,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
  ]),
  [EAppUpdateStatus.verifyASCFailed]: new Set([
    EAppUpdateStatus.verifyASCFailed,
    EAppUpdateStatus.verifyASC,
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
  ]),
  [EAppUpdateStatus.verifyPackage]: new Set([
    EAppUpdateStatus.verifyPackage,
    EAppUpdateStatus.verifyPackageFailed,
    EAppUpdateStatus.failed,
    EAppUpdateStatus.ready,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
  ]),
  [EAppUpdateStatus.verifyPackageFailed]: new Set([
    EAppUpdateStatus.verifyPackageFailed,
    EAppUpdateStatus.verifyPackage,
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
  ]),
  [EAppUpdateStatus.ready]: new Set([
    EAppUpdateStatus.ready,
    EAppUpdateStatus.done,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.verifyPackageFailed,
    EAppUpdateStatus.failed,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
  ]),
  [EAppUpdateStatus.failed]: new Set([
    EAppUpdateStatus.failed,
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
  ]),
  [EAppUpdateStatus.manualInstall]: new Set([
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.verifyPackageFailed,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.done,
  ]),
  [EAppUpdateStatus.updateIncomplete]: new Set([
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
  ]),
};

export function isLegalAppUpdateTransition(
  from: EAppUpdateStatus,
  to: EAppUpdateStatus,
): boolean {
  const allowed = APP_UPDATE_ALLOWED_TRANSITIONS[from];
  return allowed ? allowed.has(to) : false;
}

export function transitionAppUpdateStatus(
  from: EAppUpdateStatus,
  to: EAppUpdateStatus,
): { allowed: boolean; status: EAppUpdateStatus } {
  if (isLegalAppUpdateTransition(from, to)) {
    return { allowed: true, status: to };
  }
  return { allowed: false, status: from };
}

/**
 * Strategies that auto-download in the background without user confirmation
 * (silent / seamless). Lives in `shared` so kit-bg services can gate
 * auto-download decisions on it without importing from `kit`. The kit-side
 * `updateStrategy.ts` re-exports this so UI callers keep their import path.
 */
export const isAutoUpdateStrategy = (updateStrategy: EUpdateStrategy) =>
  updateStrategy === EUpdateStrategy.silent ||
  updateStrategy === EUpdateStrategy.seamless;
export {
  type IFeaturedItem,
  type IFeaturedChangelog,
  type IFeaturedChangelogsByVersion,
  getFeaturedChangelogForEntry,
  getFeaturedChangelogForVersion,
  getFeaturedChangelogKey,
  getFeaturedChangelogPriorityKeys,
  hasFeaturedChangelog,
  MAX_FEATURED_CHANGELOG_VERSIONS,
  buildFeaturedChangelogs,
  isAllowedFeaturedHref,
  migrateLegacyFeaturedChangelogBeforeBundleReset,
  normalizeFeaturedChangelog,
} from './featuredChangelog';

const APP_VERSION = platformEnv.version ?? '1.0.0';
// '0' sentinel mirrors the iOS Info.plist / Android Gradle / Desktop
// build fallbacks: a clearly identifiable "BUNDLE_VERSION not injected"
// marker that won't collide with any real CI-computed value (which is
// seconds-since-2026-01-01, so always > 1M).
const APP_BUNDLE_VERSION = platformEnv.bundleVersion ?? '0';

export function encodeBundleVersionForDisplay(version: string): string {
  // BUNDLE_VERSION is seconds since 2026-01-01T00:00:00Z epoch, base36 encode for short display
  const num = Number(version);
  if (/^\d+$/.test(version) && Number.isSafeInteger(num) && num > 99_999) {
    return num.toString(36);
  }
  return version;
}

interface IIsNeedUpdateParams {
  latestVersion?: string;
  jsBundleVersion?: string;
  status?: EAppUpdateStatus;
}

export interface IResolveUpdateDecisionParams {
  currentAppVersion?: string;
  currentBundleVersion?: string;
  remoteAppVersion?: string;
  remoteBundleVersion?: string;
  allowRollback?: boolean;
  /** Whether the app is currently running a downloaded JS bundle (not the builtin one). */
  hasActiveCustomBundle?: boolean;
}

function parseBundleVersion(version?: string): number | undefined {
  if (version === undefined || version === null || version === '') {
    return undefined;
  }
  if (!/^\d+$/.test(String(version))) {
    return undefined;
  }
  const parsed = Number(version);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return undefined;
  }
  return parsed;
}

export function resolveUpdateDecision({
  currentAppVersion,
  currentBundleVersion,
  remoteAppVersion,
  remoteBundleVersion,
  allowRollback = true,
  hasActiveCustomBundle = false,
}: IResolveUpdateDecisionParams): IResolvedUpdateDecision {
  const currentValid = semver.valid(currentAppVersion || '');
  if (!currentValid) {
    return {
      decision: 'invalidLocal',
      isValid: false,
      reason: 'invalid_current_app_version',
    };
  }
  const remoteValid = semver.valid(remoteAppVersion || '');
  if (!remoteValid) {
    return {
      decision: 'invalidRemote',
      isValid: false,
      reason: 'invalid_remote_app_version',
    };
  }

  // App version comparisons first — bundle versions only matter when app
  // versions are equal.
  if (semver.gt(remoteValid, currentValid)) {
    return {
      decision: 'appShellUpdate',
      isValid: true,
      reason: 'remote_app_version_newer',
    };
  }
  if (semver.lt(remoteValid, currentValid)) {
    return {
      decision: 'staleRemote',
      isValid: true,
      reason: 'remote_app_version_older',
    };
  }

  // App versions are equal — compare bundle versions.
  const currentBundle = parseBundleVersion(currentBundleVersion || '0');
  // Do NOT default remoteBundleVersion to '0' — undefined means the server
  // did not provide a bundle version.  Defaulting to '0' would falsely
  // trigger jsBundleRollback when the current bundle is >= 1.
  const remoteBundle = remoteBundleVersion
    ? parseBundleVersion(remoteBundleVersion)
    : undefined;
  if (currentBundle === undefined) {
    return {
      decision: 'invalidLocal',
      isValid: false,
      reason: 'invalid_current_bundle_version',
    };
  }
  if (remoteBundle === undefined) {
    // Distinguish "server omitted jsBundleVersion" from "server sent a
    // malformed value like 'abc'".  Only trigger rollback-to-builtin when
    // the field was genuinely absent or empty — not on parse failures.
    const remoteWasAbsent =
      remoteBundleVersion === undefined ||
      remoteBundleVersion === null ||
      remoteBundleVersion === '';
    if (remoteWasAbsent && hasActiveCustomBundle && allowRollback) {
      return {
        decision: 'jsBundleRollbackToBuiltin',
        isValid: true,
        reason: 'remote_bundle_not_available_rollback_to_builtin',
      };
    }
    return {
      decision: 'none',
      isValid: true,
      reason: 'remote_bundle_version_not_available',
    };
  }
  if (remoteBundle > currentBundle) {
    return {
      decision: 'jsBundleUpgrade',
      isValid: true,
      reason: 'remote_bundle_version_newer',
    };
  }
  if (remoteBundle < currentBundle) {
    return {
      decision: allowRollback ? 'jsBundleRollback' : 'staleRemote',
      isValid: true,
      reason: allowRollback
        ? 'remote_bundle_version_older_with_rollback'
        : 'remote_bundle_version_older_without_rollback',
    };
  }

  return {
    decision: 'none',
    isValid: true,
    reason: 'remote_matches_current',
  };
}

export const getUpdateFileType: (
  params: IIsNeedUpdateParams,
) => EUpdateFileType = ({
  latestVersion,
  jsBundleVersion,
}: IIsNeedUpdateParams) => {
  const decision = resolveUpdateDecision({
    currentAppVersion: APP_VERSION,
    currentBundleVersion: APP_BUNDLE_VERSION,
    remoteAppVersion: latestVersion,
    remoteBundleVersion: jsBundleVersion,
    allowRollback: true,
  });
  if (
    decision.decision === 'jsBundleUpgrade' ||
    decision.decision === 'jsBundleRollback' ||
    decision.decision === 'jsBundleRollbackToBuiltin'
  ) {
    return EUpdateFileType.jsBundle;
  }
  return EUpdateFileType.appShell;
};

/**
 * Whether the `/app-update` `downloadUrl` is a usable HTTPS download source.
 */
export function isUsableUpdateDownloadUrl(url?: string): boolean {
  return !!url?.startsWith('https://');
}

export function getAppUpdateProgressScope(
  info: Pick<IAppUpdateInfo, 'latestVersion' | 'jsBundleVersion'>,
): IDownloadProgressScope | undefined {
  if (getUpdateFileType(info) !== EUpdateFileType.jsBundle) return undefined;
  return {
    latestVersion: info.latestVersion,
    bundleVersion: info.jsBundleVersion,
  };
}

export const gtVersion = (appVersion?: string, bundleVersion?: string) => {
  const decision = resolveUpdateDecision({
    currentAppVersion: APP_VERSION,
    currentBundleVersion: APP_BUNDLE_VERSION,
    remoteAppVersion: appVersion,
    remoteBundleVersion: bundleVersion,
    allowRollback: true,
  });
  return (
    decision.decision === 'appShellUpdate' ||
    decision.decision === 'jsBundleUpgrade' ||
    decision.decision === 'jsBundleRollback' ||
    decision.decision === 'jsBundleRollbackToBuiltin'
  );
};

export const isNeedUpdate: (params: IIsNeedUpdateParams) => {
  shouldUpdate: boolean;
  fileType: EUpdateFileType;
  isRollback: boolean;
} = ({ latestVersion, jsBundleVersion, status }: IIsNeedUpdateParams) => {
  const decision = resolveUpdateDecision({
    currentAppVersion: APP_VERSION,
    currentBundleVersion: APP_BUNDLE_VERSION,
    remoteAppVersion: latestVersion,
    remoteBundleVersion: jsBundleVersion,
    allowRollback: true,
  });
  const fileType =
    decision.decision === 'jsBundleUpgrade' ||
    decision.decision === 'jsBundleRollback' ||
    decision.decision === 'jsBundleRollbackToBuiltin'
      ? EUpdateFileType.jsBundle
      : EUpdateFileType.appShell;
  const shouldUpdate =
    status !== EAppUpdateStatus.done &&
    (decision.decision === 'appShellUpdate' ||
      decision.decision === 'jsBundleUpgrade');
  const isRollback =
    decision.decision === 'jsBundleRollback' ||
    decision.decision === 'jsBundleRollbackToBuiltin';
  return {
    shouldUpdate,
    fileType,
    isRollback,
  };
};

export const displayFullVersion = (
  version?: string,
  buildNumber?: string,
  bundleVersion?: string,
) => {
  const ver = version ?? APP_VERSION;
  const parts = [ver];
  if (buildNumber) {
    parts.push(` ${buildNumber}`);
  }
  if (bundleVersion) {
    parts.push(`(${encodeBundleVersionForDisplay(bundleVersion)})`);
  }
  return parts.join('');
};

export function isLastUpdateJsBundle(): boolean {
  const data = syncStorage.getObject<IWhatsNewShownData>(
    EAppSyncStorageKeys.onekey_whats_new_shown,
  );
  return data?.isJsBundleUpdate === true;
}

export const displayWhatsNewVersion = () =>
  displayFullVersion(
    APP_VERSION,
    undefined,
    isLastUpdateJsBundle() ? APP_BUNDLE_VERSION : undefined,
  );

export const displayAppUpdateVersion = (
  appUpdateInfo: IAppUpdateInfo | undefined,
) => {
  if (!appUpdateInfo) {
    return APP_VERSION;
  }
  const fileType = getUpdateFileType(appUpdateInfo);
  return displayFullVersion(
    appUpdateInfo.latestVersion,
    undefined,
    fileType === EUpdateFileType.jsBundle
      ? appUpdateInfo.jsBundleVersion
      : undefined,
  );
};

interface IWhatsNewShownData {
  appVersion: string;
  bundleVersions: string[];
  isJsBundleUpdate?: boolean;
}

export const isWhatsNewShown = (): boolean => {
  const data = syncStorage.getObject<IWhatsNewShownData>(
    EAppSyncStorageKeys.onekey_whats_new_shown,
  );
  if (!data || data.appVersion !== APP_VERSION) {
    return false;
  }
  if (!Array.isArray(data.bundleVersions)) {
    return false;
  }
  return data.bundleVersions.map(String).includes(String(APP_BUNDLE_VERSION));
};

export const markWhatsNewShown = async (
  isJsBundleUpdate?: boolean,
): Promise<void> => {
  const bundleVersion = String(APP_BUNDLE_VERSION);
  const data = syncStorage.getObject<IWhatsNewShownData>(
    EAppSyncStorageKeys.onekey_whats_new_shown,
  );
  if (!data || data.appVersion !== APP_VERSION) {
    await syncStorage.setObject(EAppSyncStorageKeys.onekey_whats_new_shown, {
      appVersion: APP_VERSION,
      bundleVersions: [bundleVersion],
      isJsBundleUpdate,
    });
    return;
  }
  const versions = Array.isArray(data.bundleVersions)
    ? data.bundleVersions.map(String)
    : [];
  if (!versions.includes(bundleVersion)) {
    versions.push(bundleVersion);
  }
  await syncStorage.setObject(EAppSyncStorageKeys.onekey_whats_new_shown, {
    ...data,
    bundleVersions: versions,
    isJsBundleUpdate,
  });
};

// Dev/testing helper: wipe the "what's new shown" marker so the post-update
// changelog dialog can be re-triggered on the next launch without bumping the
// app version. Production code never calls this — the marker is meant to be
// sticky per version/bundle.
export const clearWhatsNewShown = async (): Promise<void> => {
  await syncStorage.delete(EAppSyncStorageKeys.onekey_whats_new_shown);
};

export const isFirstLaunchAfterUpdated = (appUpdateInfo: IAppUpdateInfo) => {
  // App shell version is equal to the latest version, check js bundle version
  if (
    appUpdateInfo.jsBundleVersion &&
    appUpdateInfo.latestVersion &&
    semver.gte(APP_VERSION, appUpdateInfo.latestVersion)
  ) {
    const currentBundle = Number(APP_BUNDLE_VERSION);
    const targetBundle = Number(appUpdateInfo.jsBundleVersion);
    // For rollback targets, use exact match — being higher than the target
    // means the rollback hasn't been applied yet.
    // For upgrades, use >= — the user may have overshot the target version
    // (e.g., via a store update that includes a newer bundle).
    const bundleMatches = appUpdateInfo.isRollbackTarget
      ? currentBundle === targetBundle
      : currentBundle >= targetBundle;
    return appUpdateInfo.status !== EAppUpdateStatus.done && bundleMatches;
  }
  return (
    appUpdateInfo.status !== EAppUpdateStatus.done &&
    appUpdateInfo.latestVersion &&
    semver.gte(APP_VERSION, appUpdateInfo.latestVersion)
  );
};
