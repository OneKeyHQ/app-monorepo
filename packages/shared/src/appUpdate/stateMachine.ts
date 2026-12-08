import { EAppUpdateStatus } from './type';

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
