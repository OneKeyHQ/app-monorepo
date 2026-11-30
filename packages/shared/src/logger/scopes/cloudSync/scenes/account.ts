import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

import type { ILocalMutationCloudFallbackReason } from './localMutationCloudTypes';

export type ICloudAccountRestoreDeferredReason =
  | 'credential_missing'
  | 'credential_mismatch'
  | 'decrypt_failed'
  | 'unsupported_snapshot'
  | 'snapshot_identity_mismatch'
  | 'timestamp_unavailable';

type ILocalAccountMutation =
  | 'create_account'
  | 'rename_account'
  | 'edit_wallet';

export class AccountScene extends BaseScene {
  @LogToLocal({ level: 'info' })
  public restoreDeferred({
    reason,
    hasDeletionMarker,
    hasPendingDeletion,
    queuedLocalCreation,
  }: {
    reason: ICloudAccountRestoreDeferredReason;
    hasDeletionMarker: boolean;
    hasPendingDeletion: boolean;
    queuedLocalCreation: boolean;
  }) {
    return {
      reason,
      hasDeletionMarker,
      hasPendingDeletion,
      queuedLocalCreation,
    };
  }

  @LogToLocal({ level: 'info' })
  public localCreationCommitted({
    deferredRestoreCount,
    pendingEncryptionCount,
  }: {
    deferredRestoreCount: number;
    pendingEncryptionCount: number;
  }) {
    return { deferredRestoreCount, pendingEncryptionCount };
  }

  @LogToLocal({ level: 'info' })
  public localMutationFallback({
    operation,
    reason,
  }: {
    operation: ILocalAccountMutation;
    reason: ILocalMutationCloudFallbackReason;
  }) {
    return { operation, reason };
  }

  @LogToLocal({ level: 'info' })
  public localMutationCommittedWithoutSync({
    operation,
  }: {
    operation: ILocalAccountMutation;
  }) {
    return { operation };
  }
}
