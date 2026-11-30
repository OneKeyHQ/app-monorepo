import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

export class AccountScene extends BaseScene {
  @LogToLocal({ level: 'info' })
  public restoreDeferred({
    reason,
    hasDeletionMarker,
    hasPendingDeletion,
    queuedLocalCreation,
  }: {
    reason: 'credential_missing' | 'credential_mismatch' | 'decrypt_failed';
    hasDeletionMarker: boolean;
    hasPendingDeletion: boolean;
    queuedLocalCreation: boolean;
  }) {
    return { reason, hasDeletionMarker, hasPendingDeletion, queuedLocalCreation };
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
}
