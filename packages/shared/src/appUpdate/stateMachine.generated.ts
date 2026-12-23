// Generated from formal/Policy.lean. Run formal/generate.sh --write.
export enum EAppUpdateStatus {
  notify = 'notify',
  downloadPackage = 'downloadPackage',
  downloadPackageFailed = 'downloadPackageFailed',
  downloadASC = 'downloadASC',
  downloadASCFailed = 'downloadASCFailed',
  verifyASC = 'verifyASC',
  verifyASCFailed = 'verifyASCFailed',
  verifyPackage = 'verifyPackage',
  verifyPackageFailed = 'verifyPackageFailed',
  ready = 'ready',
  failed = 'failed',
  done = 'done',
  manualInstall = 'manualInstall',
  updateIncomplete = 'updateIncomplete',
}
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
export const APP_UPDATE_TERMINAL_STATUSES: ReadonlySet<EAppUpdateStatus> =
  new Set([
    EAppUpdateStatus.done,
    EAppUpdateStatus.ready,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.downloadPackageFailed,
    EAppUpdateStatus.downloadASCFailed,
    EAppUpdateStatus.verifyASCFailed,
    EAppUpdateStatus.verifyPackageFailed,
    EAppUpdateStatus.failed,
    EAppUpdateStatus.updateIncomplete,
  ]);
export const APP_UPDATE_RECOVERY_STATUSES: ReadonlySet<EAppUpdateStatus> =
  new Set([
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.ready,
    EAppUpdateStatus.manualInstall,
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
    EAppUpdateStatus.downloadPackageFailed,
    EAppUpdateStatus.downloadASCFailed,
    EAppUpdateStatus.verifyASCFailed,
    EAppUpdateStatus.verifyPackageFailed,
    EAppUpdateStatus.failed,
    EAppUpdateStatus.updateIncomplete,
  ]);
export const APP_UPDATE_ALLOWED_TRANSITIONS: Readonly<
  Record<EAppUpdateStatus, ReadonlySet<EAppUpdateStatus>>
> = {
  [EAppUpdateStatus.notify]: new Set([
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.downloadPackage,
  ]),
  [EAppUpdateStatus.downloadPackage]: new Set([
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.downloadPackageFailed,
    EAppUpdateStatus.downloadASC,
  ]),
  [EAppUpdateStatus.downloadPackageFailed]: new Set([
    EAppUpdateStatus.downloadPackageFailed,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.downloadPackage,
  ]),
  [EAppUpdateStatus.downloadASC]: new Set([
    EAppUpdateStatus.downloadASC,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.downloadASCFailed,
    EAppUpdateStatus.verifyASC,
  ]),
  [EAppUpdateStatus.downloadASCFailed]: new Set([
    EAppUpdateStatus.downloadASCFailed,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.downloadASC,
  ]),
  [EAppUpdateStatus.verifyASC]: new Set([
    EAppUpdateStatus.verifyASC,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.verifyASCFailed,
    EAppUpdateStatus.verifyPackage,
  ]),
  [EAppUpdateStatus.verifyASCFailed]: new Set([
    EAppUpdateStatus.verifyASCFailed,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.verifyASC,
  ]),
  [EAppUpdateStatus.verifyPackage]: new Set([
    EAppUpdateStatus.verifyPackage,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.verifyPackageFailed,
    EAppUpdateStatus.failed,
    EAppUpdateStatus.ready,
  ]),
  [EAppUpdateStatus.verifyPackageFailed]: new Set([
    EAppUpdateStatus.verifyPackageFailed,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.verifyPackage,
  ]),
  [EAppUpdateStatus.ready]: new Set([
    EAppUpdateStatus.ready,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.verifyPackageFailed,
    EAppUpdateStatus.failed,
  ]),
  [EAppUpdateStatus.failed]: new Set([
    EAppUpdateStatus.failed,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.downloadPackage,
  ]),
  [EAppUpdateStatus.done]: new Set([
    EAppUpdateStatus.done,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.downloadPackage,
  ]),
  [EAppUpdateStatus.manualInstall]: new Set([
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.verifyPackageFailed,
  ]),
  [EAppUpdateStatus.updateIncomplete]: new Set([
    EAppUpdateStatus.updateIncomplete,
    EAppUpdateStatus.notify,
    EAppUpdateStatus.done,
    EAppUpdateStatus.manualInstall,
    EAppUpdateStatus.downloadPackage,
  ]),
};
export const APP_UPDATE_TIMEOUT: Readonly<
  Partial<Record<EAppUpdateStatus, EAppUpdateStatus>>
> = {
  [EAppUpdateStatus.downloadPackage]: EAppUpdateStatus.downloadPackageFailed,
  [EAppUpdateStatus.downloadASC]: EAppUpdateStatus.downloadASCFailed,
  [EAppUpdateStatus.verifyASC]: EAppUpdateStatus.verifyASCFailed,
  [EAppUpdateStatus.verifyPackage]: EAppUpdateStatus.verifyPackageFailed,
};
export const APP_UPDATE_CANCEL: Readonly<
  Partial<Record<EAppUpdateStatus, EAppUpdateStatus>>
> = {
  [EAppUpdateStatus.downloadPackage]: EAppUpdateStatus.notify,
  [EAppUpdateStatus.downloadASC]: EAppUpdateStatus.notify,
  [EAppUpdateStatus.verifyASC]: EAppUpdateStatus.notify,
  [EAppUpdateStatus.verifyPackage]: EAppUpdateStatus.notify,
};
export const MAX_FAILED_RECOVERY_RETRY = 3;
export function canRetryAppUpdate(used: number) {
  return used < MAX_FAILED_RECOVERY_RETRY;
}
export function isLegalAppUpdateTransition(
  from: EAppUpdateStatus,
  to: EAppUpdateStatus,
) {
  return APP_UPDATE_ALLOWED_TRANSITIONS[from]?.has(to) ?? false;
}
export function canCommitAppUpdate(
  from: EAppUpdateStatus,
  to: EAppUpdateStatus,
  verified: boolean,
) {
  if (from === EAppUpdateStatus.verifyPackage && to === EAppUpdateStatus.ready)
    return verified;
  return isLegalAppUpdateTransition(from, to);
}
