import platformEnv from '../platformEnv';
import { syncStorage } from '../storage/instance/syncStorageInstance';
import { EAppSyncStorageKeys } from '../storage/syncStorageKeys';

import { EAppUpdateStatus, EUpdateFileType, EUpdateStrategy } from './type';

import type { IAppUpdateInfo, IResolvedUpdateDecision } from './type';
import type { IDownloadProgressScope } from '../modules3rdParty/auto-update/type';

export * from './utils';
export * from './type';
export {
  type IFeaturedItem,
  type IFeaturedChangelog,
  hasFeaturedChangelog,
  isAllowedFeaturedHref,
  normalizeFeaturedChangelog,
} from './featuredChangelog';

// Web updates via Service Worker (apps/web/src/service-worker.js) and never
// runs native/desktop OTA transfers or pulls in UpdatePolicyDecisions.
const emptyStatuses: ReadonlySet<EAppUpdateStatus> = new Set();
export const APP_UPDATE_IN_FLIGHT_STATUSES = emptyStatuses;
export const APP_UPDATE_FAILED_STATUSES = emptyStatuses;
export const APP_UPDATE_DOWNLOAD_ENTRY_STATUSES = emptyStatuses;
export const APP_UPDATE_TERMINAL_STATUSES = emptyStatuses;
export const APP_UPDATE_ALLOWED_TRANSITIONS = Object.values(
  EAppUpdateStatus,
).reduce(
  (table, status) => {
    table[status] = emptyStatuses;
    return table;
  },
  {} as Record<EAppUpdateStatus, ReadonlySet<EAppUpdateStatus>>,
);

export function isLegalAppUpdateTransition(): boolean {
  return false;
}

export function transitionAppUpdateStatus(
  from: EAppUpdateStatus,
  _to: EAppUpdateStatus,
): { allowed: boolean; status: EAppUpdateStatus } {
  return { allowed: false, status: from };
}

export function isAutoUpdateStrategy(strategy: EUpdateStrategy): boolean {
  return (
    strategy === EUpdateStrategy.silent || strategy === EUpdateStrategy.seamless
  );
}

const APP_VERSION = platformEnv.version ?? '1.0.0';
const APP_BUNDLE_VERSION = platformEnv.bundleVersion ?? '0';

export function encodeBundleVersionForDisplay(version: string): string {
  const num = Number(version);
  if (/^\d+$/.test(version) && Number.isSafeInteger(num) && num > 99_999) {
    return num.toString(36);
  }
  return version;
}

export interface IResolveUpdateDecisionParams {
  currentAppVersion?: string;
  currentBundleVersion?: string;
  remoteAppVersion?: string;
  remoteBundleVersion?: string;
  allowRollback?: boolean;
  hasActiveCustomBundle?: boolean;
}

export function resolveUpdateDecision(
  _params?: IResolveUpdateDecisionParams,
): IResolvedUpdateDecision {
  return {
    reason: 'remote_matches_current',
    decision: 'none',
    isValid: true,
  };
}

export function getUpdateFileType(_params?: {
  latestVersion?: string;
  jsBundleVersion?: string;
  status?: EAppUpdateStatus;
}): EUpdateFileType {
  return EUpdateFileType.appShell;
}

export function updateIntent(_info: IAppUpdateInfo): string {
  return '';
}

export function isStoreUpdateChannel(
  _info?: Pick<
    IAppUpdateInfo,
    'storeUrl' | 'latestVersion' | 'jsBundleVersion'
  >,
): boolean {
  return false;
}

export function reentryFacts(
  _info: IAppUpdateInfo,
  command: 'Accept' | 'AutoEnabled',
) {
  const manual = command === 'Accept';
  return {
    manual,
    target: false,
    notified: false,
    desktop: false,
    auto: false,
    shell: true,
    store: false,
    enabled: !manual,
  };
}

export function isUsableUpdateDownloadUrl(url?: string): boolean {
  return !!url?.startsWith('https://');
}

export function getAppUpdateProgressScope(
  _info: Pick<IAppUpdateInfo, 'latestVersion' | 'jsBundleVersion'>,
): IDownloadProgressScope | undefined {
  return undefined;
}

export const gtVersion = (_appVersion?: string, _bundleVersion?: string) =>
  false;

export const isNeedUpdate = (_params?: {
  latestVersion?: string;
  jsBundleVersion?: string;
  status?: EAppUpdateStatus;
}) => ({
  shouldUpdate: false,
  fileType: EUpdateFileType.appShell,
  isRollback: false,
});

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

interface IWhatsNewShownData {
  appVersion: string;
  bundleVersions: string[];
  isJsBundleUpdate?: boolean;
}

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
  return displayFullVersion(appUpdateInfo.latestVersion);
};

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

export const clearWhatsNewShown = async (): Promise<void> => {
  await syncStorage.delete(EAppSyncStorageKeys.onekey_whats_new_shown);
};

export const isFirstLaunchAfterUpdated = (_appUpdateInfo: IAppUpdateInfo) =>
  false;
