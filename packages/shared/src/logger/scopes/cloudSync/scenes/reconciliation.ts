import { BaseScene } from '../../../base/baseScene';
import { LogToLocal } from '../../../base/decorators';

export type ICloudSyncCheckTypeStats = {
  count: number;
  deleted: number;
  bytes: number;
};

export type ICloudSyncCheckSummaryLog = {
  isFullDBChecking: boolean;
  isKeylessCheck: boolean;
  reconciliationRequested: boolean;
  hasServerReconciliationContract: boolean;
  serverHasMore?: boolean;
  serverMaxItems?: number;
  serverMaxBytes?: number;
  durationMs: number;
  localItemCount: number;
  onlyCheckLocalDataTypeCount: number;
  diffCount: number;
  updatedCount: number;
  deletedCount: number;
  obsoletedCount: number;
  responseDataBytes: number;
  responseDeletedItemCount: number;
  byType: Record<string, ICloudSyncCheckTypeStats>;
  suppressedCount?: number;
};

export type ICloudSyncCheckFailedLog = {
  isFullDBChecking: boolean;
  isKeylessCheck: boolean;
  reconciliationRequested: boolean;
  durationMs: number;
  timeoutMs?: number;
  localItemCount: number;
  aborted: boolean;
  timeout: boolean;
  httpStatus?: number;
  errorClass?: string;
  errorCode?: string;
  suppressedCount?: number;
};

export type ICloudSyncApplyTimingLog = {
  incomingCount: number;
  deletedCount: number;
  incomingDataBytes: number;
  totalDurationMs: number;
  dbWriteDurationMs?: number;
  sceneSyncDurationMs?: number;
  applied?: number;
  skipped?: number;
  skippedAccountCount?: number;
  aborted: boolean;
  failed: boolean;
  errorClass?: string;
  errorCode?: string;
  suppressedCount?: number;
};

export type ICloudSyncReconciliationFinishedLog = {
  status: string;
  reason: string;
  durationMs: number;
  requests: number;
  rounds: number;
  received: number;
  applied: number;
  uploaded: number;
  failures: number;
  progress: boolean;
  lastSummaryBytes: number;
  localPoolTotalCount: number;
  activeSpaceItemCount: number;
  foreignDeletionCount: number;
  foreignLiveProbeCount: number;
  boundedCheckUnsupported: boolean;
  manualSync: boolean;
  accountIssueNeedsUpdateCount?: number;
  accountIssuePendingCount?: number;
  accountIssueConflictCount?: number;
  accountIssueRejectedCount?: number;
  partialReasons?: string[];
  transportFailure?: string;
  nextRetryDelayMs?: number;
  suppressedCount?: number;
};

export type ICloudSyncLegacyCleanupLog = {
  localPoolTotalCount: number;
  obsoletePoolCount: number;
  removedObsoletePoolCount: number;
  removePoolFailed: boolean;
  storedIssueSpaceMatches: boolean;
  storedIssueCountBefore: number;
  storedNeedsUpdateBefore: number;
  atomNeedsUpdateBefore?: number;
  atomRefreshed?: boolean;
  prunedOrphanIssueCount: number;
  prunedNeedsUpdateCount: number;
  remainingNeedsUpdateAfter?: number;
  remainingNeedsUpdateLocalSceneUpdatedCount?: number;
  remainingNeedsUpdatePendingDeletionCount?: number;
  remainingNeedsUpdateEmptyRawKeyCount?: number;
  remainingNeedsUpdateV4RawKeyCount?: number;
  remainingNeedsUpdateLegacyRawKeyCount?: number;
  suppressedCount?: number;
};

export type ICloudSyncAccountSnapshotUnsupportedLog = {
  source: 'syncToScene' | 'fillingMissingData' | 'pendingDeletion';
  snapshotSchema?: string;
  snapshotVersion?: number;
  capabilityCount?: number;
  firstCapability?: string;
  walletKind?: string;
  accountImpl?: string;
  isDeleted: boolean;
  serverUploaded: boolean;
  localSceneUpdated: boolean;
  hasRawKey: boolean;
  suppressedCount?: number;
};

export type ICloudSyncReconciliationExceptionLog = {
  durationMs: number;
  failures: number;
  manualSync: boolean;
  aborted: boolean;
  httpStatus?: number;
  errorClass?: string;
  errorCode?: string;
  suppressedCount?: number;
};

export class ReconciliationScene extends BaseScene {
  @LogToLocal({ level: 'info' })
  public checkSummary(params: ICloudSyncCheckSummaryLog) {
    return params;
  }

  @LogToLocal({ level: 'error' })
  public checkFailed(params: ICloudSyncCheckFailedLog) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public applyTiming(params: ICloudSyncApplyTimingLog) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public reconciliationFinished(params: ICloudSyncReconciliationFinishedLog) {
    return params;
  }

  @LogToLocal({ level: 'error' })
  public reconciliationException(params: ICloudSyncReconciliationExceptionLog) {
    return params;
  }

  @LogToLocal({ level: 'info' })
  public legacyCleanup(params: ICloudSyncLegacyCleanupLog) {
    return params;
  }

  @LogToLocal({ level: 'warn' })
  public accountSnapshotUnsupported(
    params: ICloudSyncAccountSnapshotUnsupportedLog,
  ) {
    return params;
  }
}
