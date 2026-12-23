import {
  APP_UPDATE_ALLOWED_TRANSITIONS,
  EAppUpdateStatus,
  EUpdateFileType,
  type IAppUpdateInfo,
  canCommitAppUpdate,
  getUpdateFileType,
} from '@onekeyhq/shared/src/appUpdate';
import type { IUpdateDownloadedEvent } from '@onekeyhq/shared/src/modules3rdParty/auto-update';

import { appUpdatePersistAtom } from '../states/jotai/atoms';

export function isMatchingDownloadedRelease({
  event,
  appVersion,
  bundleVersion,
  sha256,
  isJsBundle,
}: {
  event: IUpdateDownloadedEvent;
  appVersion?: string;
  bundleVersion?: string;
  sha256?: string;
  isJsBundle: boolean;
}): boolean {
  if (
    !appVersion ||
    event?.latestVersion !== appVersion ||
    !event.downloadUrl?.trim()
  ) {
    return false;
  }
  if (!isJsBundle) return true;
  return Boolean(
    bundleVersion &&
    event.bundleVersion === bundleVersion &&
    sha256 &&
    /^[a-fA-F0-9]{64}$/.test(sha256) &&
    event.sha256?.toLowerCase() === sha256.toLowerCase(),
  );
}

type TUpdate = IAppUpdateInfo | ((prev: IAppUpdateInfo) => IAppUpdateInfo);

// Check the state seen by Jotai at commit time, including writes from the
// pending-install service. Reject the entire stale patch, not just its status.
export function writeAppUpdate(update: TUpdate) {
  return appUpdatePersistAtom.set((prev) => {
    // A full cache reset must also recover a status from a newer client.
    if (!Object.hasOwn(APP_UPDATE_ALLOWED_TRANSITIONS, prev.status)) {
      return typeof update !== 'function' &&
        update.status === EAppUpdateStatus.done
        ? update
        : prev;
    }
    const next = typeof update === 'function' ? update(prev) : update;
    return canCommitAppUpdate(prev.status, next.status, false) ? next : prev;
  });
}

// Only publish the release that completed verification. Restrict the patch to
// installation metadata so a caller cannot replace the checked target.
export async function publishVerifiedAppUpdate(
  latest: IAppUpdateInfo,
  metadata: (
    prev: IAppUpdateInfo,
  ) => Pick<IAppUpdateInfo, 'readyAt' | 'installSource'>,
) {
  let reachedReady = false;
  await appUpdatePersistAtom.set((prev) => {
    const verified =
      prev.latestVersion === latest.latestVersion &&
      prev.jsBundleVersion === latest.jsBundleVersion &&
      prev.jsBundle?.sha256 === latest.jsBundle?.sha256 &&
      prev.downloadedEvent?.latestVersion === latest.latestVersion &&
      prev.downloadedEvent?.bundleVersion ===
        latest.downloadedEvent?.bundleVersion &&
      prev.downloadedEvent?.downloadUrl ===
        latest.downloadedEvent?.downloadUrl &&
      prev.downloadedEvent?.sha256 === latest.downloadedEvent?.sha256 &&
      isMatchingDownloadedRelease({
        event: prev.downloadedEvent,
        appVersion: prev.latestVersion,
        bundleVersion: prev.jsBundleVersion,
        sha256: prev.jsBundle?.sha256,
        isJsBundle: getUpdateFileType(prev) === EUpdateFileType.jsBundle,
      });

    if (
      !verified ||
      !canCommitAppUpdate(prev.status, EAppUpdateStatus.ready, verified)
    )
      return prev;
    const { readyAt, installSource } = metadata(prev);
    reachedReady = true;
    return { ...prev, status: EAppUpdateStatus.ready, readyAt, installSource };
  });
  return reachedReady;
}
