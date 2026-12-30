// What the app's update is at, as the sidebar tells it. The app itself knows it more finely (EAppUpdateStatus); what each
// of those means here is decided in this file alone.
import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  getUpdateFileType,
  isUsableUpdateDownloadUrl,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import {
  EUpdateErrorCode,
  isRetryableUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';

import { isShowAppUpdateUIWhenUpdating } from '../../AppUpdate/updateStrategy';

import type { ICapsuleMode } from '../../TabPageHeader/components/UpdateCapsule.desktop';

export type IPhase =
  | 'available'
  | 'download'
  | 'verify'
  | 'ready'
  | 'restarting'
  | 'updated'
  | 'failed'
  | 'unsafe';

// package  a new version the app fetches, checks and installs by itself, all of it from the card
// hot      new contents for this version: only a restart away once they are here, and until then on a page of its own
// other    a shop's build, one to install by hand, a forced one: the card only says so, and opens what deals with it
export type IKind = 'package' | 'hot' | 'other';

export function kindOf(data: IAppUpdateInfo): IKind {
  if (data.updateStrategy === EUpdateStrategy.force) return 'other';
  if (data.status === EAppUpdateStatus.manualInstall) return 'other';
  if (getUpdateFileType(data) === EUpdateFileType.jsBundle) return 'hot';
  return !data.storeUrl && isUsableUpdateDownloadUrl(data.downloadUrl)
    ? 'package'
    : 'other';
}

// An update the app gets by itself is not mentioned before there is something to see: a new version from its download on,
// and new contents only once they are ready.
export function isTold(data: IAppUpdateInfo, getsByItself: boolean) {
  if (data.updateStrategy === EUpdateStrategy.seamless) return false;
  if (kindOf(data) !== 'package') {
    return isShowAppUpdateUIWhenUpdating({
      updateStrategy: data.updateStrategy,
      updateStatus: data.status,
    });
  }
  return (
    data.status !== EAppUpdateStatus.notify ||
    data.updateStrategy === EUpdateStrategy.manual ||
    !getsByItself
  );
}

export function phaseOf(data: IAppUpdateInfo, mode: ICapsuleMode): IPhase {
  if (kindOf(data) === 'other' || data.status === EAppUpdateStatus.notify) {
    return 'available';
  }
  return (
    (
      { error: 'failed', securityError: 'unsafe' } as Partial<
        Record<ICapsuleMode, IPhase>
      >
    )[mode] ?? (mode as IPhase)
  );
}

// Why it stopped, where there is something to do about it. Of any other reason the app may not guess.
export function reasonOf({ updateError }: IAppUpdateInfo) {
  switch (updateError?.code) {
    case EUpdateErrorCode.networkError:
    case EUpdateErrorCode.timeout:
      return 'network';
    case EUpdateErrorCode.storageError:
      // Not what is left over from an earlier one.
      return updateError.step === 'cleanup' ? undefined : 'disk';
    case EUpdateErrorCode.installLocation:
      return 'location';
    default:
      return undefined;
  }
}

export type ICheckState = 'wait' | 'now' | 'done' | 'bad';
const DOWNLOAD = 0;
const SIGNATURE = 1;
const CONTENTS = 2;
const THROUGH = 3;

// How far it got through its three checks, and how it stands at that one. One that never came to an answer has not
// failed: it waits.
function standing(data: IAppUpdateInfo): [number, ICheckState] {
  const { status, updateError } = data;
  // What is under way counts over what went wrong before.
  switch (status) {
    case EAppUpdateStatus.downloadPackage:
      return [DOWNLOAD, 'now'];
    case EAppUpdateStatus.downloadASC:
    case EAppUpdateStatus.verifyASC:
      return [SIGNATURE, 'now'];
    case EAppUpdateStatus.verifyPackage:
      return [CONTENTS, 'now'];
    case EAppUpdateStatus.ready:
      return [THROUGH, 'wait'];
    default:
  }
  const step = updateError?.step;
  if (
    updateError?.code === EUpdateErrorCode.integrityFailed ||
    updateError?.code === EUpdateErrorCode.securityRejected
  ) {
    if (step === 'verifyASC') return [SIGNATURE, 'bad'];
    if (step === 'verifyPackage' || step === 'install')
      return [CONTENTS, 'bad'];
    return [DOWNLOAD, 'bad'];
  }
  if (
    updateError?.code === EUpdateErrorCode.installLocation ||
    step === 'install'
  ) {
    return [THROUGH, 'wait'];
  }
  // It goes on by itself in a while.
  const goesOn =
    !data.downloadRetryExhausted &&
    Boolean(updateError && isRetryableUpdateError(updateError));
  switch (status) {
    case EAppUpdateStatus.downloadPackageFailed:
      return [DOWNLOAD, goesOn ? 'now' : 'bad'];
    case EAppUpdateStatus.downloadASCFailed:
    case EAppUpdateStatus.verifyASCFailed:
      return [SIGNATURE, goesOn ? 'now' : 'wait'];
    case EAppUpdateStatus.verifyPackageFailed:
      return [CONTENTS, goesOn ? 'now' : 'wait'];
    default:
      return [DOWNLOAD, 'wait'];
  }
}

export function checksOf(data: IAppUpdateInfo) {
  const [at, how] = standing(data);
  const stateOf = (check: number): ICheckState => {
    if (check < at) return 'done';
    return check === at ? how : 'wait';
  };
  return {
    download: stateOf(DOWNLOAD),
    signature: stateOf(SIGNATURE),
    contents: stateOf(CONTENTS),
    isPaused: data.status === EAppUpdateStatus.downloadPackageFailed,
  };
}
