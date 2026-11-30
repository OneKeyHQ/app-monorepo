import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

export class AccountScene extends BaseScene {
  @LogToLocal({ level: 'info' })
  public restoreDeferred({
    reason,
    hasDeletionMarker,
    hasPendingDeletion,
  }: {
    reason: 'credential_missing' | 'credential_mismatch' | 'decrypt_failed';
    hasDeletionMarker: boolean;
    hasPendingDeletion: boolean;
  }) {
    return { reason, hasDeletionMarker, hasPendingDeletion };
  }

  @LogToLocal({ level: 'info' })
  public localCreationCommitted({
    deferredRestoreCount,
  }: {
    deferredRestoreCount: number;
  }) {
    return { deferredRestoreCount };
  }
}
