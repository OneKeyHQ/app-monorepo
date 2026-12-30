import semver from 'semver';

import platformEnv from '../platformEnv';
import { syncStorage } from '../storage/instance/syncStorageInstance';
import { EAppSyncStorageKeys } from '../storage/syncStorageKeys';

import { Machine } from './formal/generated/UpdatePolicyDecisions';
import { isAutoUpdateStrategy } from './policy';
import { EAppUpdateStatus, EUpdateFileType } from './type';

import type { IAppUpdateInfo, IResolvedUpdateDecision } from './type';
import type { IDownloadProgressScope } from '../modules3rdParty/auto-update/type';

export * from './utils';
export * from './type';

// Preserve the public wire API for existing readers, including older persisted statuses.
const statuses = Object.values(EAppUpdateStatus);
function statusSet(
  accept: (facts: { status: EAppUpdateStatus }) => boolean,
): ReadonlySet<EAppUpdateStatus> {
  return new Set(statuses.filter((status) => accept({ status })));
}
export const APP_UPDATE_IN_FLIGHT_STATUSES = statusSet(Machine.rules.InFlight);
export const APP_UPDATE_FAILED_STATUSES = statusSet(Machine.rules.Failed);
export const APP_UPDATE_DOWNLOAD_ENTRY_STATUSES = statusSet(
  Machine.rules.DownloadEntry,
);
export const APP_UPDATE_TERMINAL_STATUSES = statusSet(
  Machine.rules.TerminalStatus,
);
export const APP_UPDATE_ALLOWED_TRANSITIONS: Readonly<
  Record<EAppUpdateStatus, ReadonlySet<EAppUpdateStatus>>
> = statuses.reduce(
  (table, previous) => {
    table[previous] = statusSet(({ status: next }) =>
      Machine.rules.MayCommit({ previous, next }),
    );
    return table;
  },
  {} as Record<EAppUpdateStatus, ReadonlySet<EAppUpdateStatus>>,
);

export function isLegalAppUpdateTransition(
  from: EAppUpdateStatus,
  to: EAppUpdateStatus,
): boolean {
  return (
    statuses.includes(from) &&
    statuses.includes(to) &&
    Machine.rules.MayCommit({ previous: from, next: to })
  );
}

export function transitionAppUpdateStatus(
  from: EAppUpdateStatus,
  to: EAppUpdateStatus,
): { allowed: boolean; status: EAppUpdateStatus } {
  if (!statuses.includes(from) || !statuses.includes(to))
    return { allowed: false, status: from };
  return Machine.flow(
    'MayCommit',
    { previous: from, next: to },
    {
      true: () => ({ allowed: true, status: to }),
      false: () => ({ allowed: false, status: from }),
    },
  );
}

export { isAutoUpdateStrategy };
export {
  type IFeaturedItem,
  type IFeaturedChangelog,
  hasFeaturedChangelog,
  isAllowedFeaturedHref,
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
  function compareApp() {
    const current = semver.valid(currentAppVersion || '');
    if (!current) return 'InvalidLocal';
    const remote = semver.valid(remoteAppVersion || '');
    if (!remote) return 'InvalidRemote';
    if (semver.gt(remote, current)) return 'Newer';
    if (semver.lt(remote, current)) return 'Older';
    return 'Equal';
  }
  function compareBundle() {
    const current = parseBundleVersion(currentBundleVersion || '0');
    if (current === undefined) return 'InvalidLocal';
    // An absent field and a malformed bundle version are distinct observations.
    if (
      remoteBundleVersion === undefined ||
      remoteBundleVersion === null ||
      remoteBundleVersion === ''
    )
      return 'Absent';
    const remote = remoteBundleVersion
      ? parseBundleVersion(remoteBundleVersion)
      : undefined;
    if (remote === undefined) return 'InvalidRemote';
    if (remote > current) return 'Newer';
    if (remote < current) return 'Older';
    return 'Equal';
  }
  const reason = Machine.rules.CompareRelease({
    app: compareApp(),
    bundle: compareBundle(),
    rollback: !!allowRollback,
    custom: !!hasActiveCustomBundle,
  });
  const decision = Machine.rules.ReleaseKind({ reason });
  return {
    reason,
    decision,
    isValid: Machine.rules.ValidRelease({ decision }),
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
  return EUpdateFileType[
    Machine.rules.FileType({ decision: decision.decision })
  ];
};

// A notification binds to the release and consent seen by its producer.
export function updateIntent(info: IAppUpdateInfo) {
  // Signed URLs may rotate while the verified artifact stays the same.
  const artifact = (url?: string, sha256?: string, sha512?: string) => [
    sha256?.toLowerCase(),
    sha512,
    sha256 || sha512 ? undefined : url,
  ];
  const { jsBundle, downloadedEvent: receipt } = info;
  return JSON.stringify([
    info.latestVersion,
    info.jsBundleVersion,
    info.currentUpdateAttemptId,
    info.updateStrategy,
    info.storeUrl,
    !!info.isRollbackTarget,
    artifact(info.downloadUrl, info.sha256, info.sha512),
    artifact(jsBundle?.downloadUrl, jsBundle?.sha256),
    jsBundle?.signature,
    artifact(jsBundle?.diffDownloadUrl, jsBundle?.diffSha256),
    jsBundle?.diffSignature,
    info.readyAt,
    receipt && [
      receipt.latestVersion,
      receipt.bundleVersion,
      artifact(receipt.downloadUrl, receipt.sha256, receipt.sha512),
      receipt.signature,
      artifact(receipt.diffDownloadUrl, receipt.diffSha256),
      receipt.diffSignature,
    ],
  ]);
}
export function isStoreUpdateChannel(
  info?: Pick<IAppUpdateInfo, 'storeUrl' | 'latestVersion' | 'jsBundleVersion'>,
): boolean {
  if (info && getUpdateFileType(info) !== EUpdateFileType.appShell) {
    return false;
  }
  return Boolean(
    info?.storeUrl?.startsWith('https://') || platformEnv.isDesktopStore,
  );
}

export function reentryFacts(
  info: IAppUpdateInfo,
  command: 'Accept' | 'AutoEnabled',
) {
  const manual = command === 'Accept';
  return {
    manual,
    target: !!info.latestVersion && info.latestVersion !== '0.0.0',
    notified: info.status === EAppUpdateStatus.notify,
    desktop: !!platformEnv.isDesktop,
    auto: isAutoUpdateStrategy(info.updateStrategy),
    shell: getUpdateFileType(info) === EUpdateFileType.appShell,
    store: isStoreUpdateChannel(info),
    enabled: !manual,
  };
}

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
  return Machine.rules.NewTarget({ decision: decision.decision });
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
  const facts = { decision: decision.decision };
  const fileType = EUpdateFileType[Machine.rules.FileType(facts)];
  const shouldUpdate = Machine.rules.Upgrade({
    ...facts,
    done: status === EAppUpdateStatus.done,
  });
  const isRollback = Machine.rules.Rollback(facts);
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

export const displayWhatsNewVersion = (bundle = isLastUpdateJsBundle()) =>
  displayFullVersion(
    APP_VERSION,
    undefined,
    bundle ? APP_BUNDLE_VERSION : undefined,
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
  const current = Number(APP_BUNDLE_VERSION);
  const target = Number(appUpdateInfo.jsBundleVersion);
  return Machine.rules.Activated({
    done: appUpdateInfo.status === EAppUpdateStatus.done,
    app:
      !!appUpdateInfo.latestVersion &&
      semver.gte(APP_VERSION, appUpdateInfo.latestVersion),
    bundle: !!appUpdateInfo.jsBundleVersion,
    rollback: !!appUpdateInfo.isRollbackTarget,
    equal: current === target,
    newer: current > target,
  });
};
