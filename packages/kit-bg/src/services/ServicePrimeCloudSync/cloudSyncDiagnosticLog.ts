import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  ICloudSyncAccountSnapshotUnsupportedLog,
  ICloudSyncApplyTimingLog,
  ICloudSyncCheckFailedLog,
  ICloudSyncCheckSummaryLog,
  ICloudSyncCheckTypeStats,
  ICloudSyncLegacyCleanupLog,
  ICloudSyncReconciliationExceptionLog,
  ICloudSyncReconciliationFinishedLog,
} from '@onekeyhq/shared/src/logger/scopes/cloudSync/scenes/reconciliation';
import type {
  ICloudSyncCheckServerStatusResult,
  ICloudSyncServerItem,
} from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import { isSupportedCloudSyncDataType } from './cloudSyncCheckUtils';

const SAFE_ERROR_NAME_REGEX = /^[A-Za-z0-9_]{1,64}$/;
const SAFE_ERROR_CODE_REGEX = /^[A-Z0-9_]{1,40}$/;
const SAFE_SNAPSHOT_TOKEN_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const SAFE_IMPL_REGEX = /^[A-Za-z0-9_-]{1,32}$/;

// Match client upper bounds in runCloudSyncReconciliation so untrusted server
// metadata cannot inject arbitrary strings or out-of-range values into logs.
const MAX_CONTRACT_ITEMS_BOUND = 500;
const MAX_CONTRACT_BYTES_BOUND = 4 * 1024 * 1024;

const DIAGNOSTIC_WINDOW_MS = 5 * 60_000;
const MAX_EVENTS_PER_WINDOW = 10;
const LARGE_PAYLOAD_BYTES_THRESHOLD = 64 * 1024;
const LARGE_ITEM_COUNT_THRESHOLD = 50;
const SLOW_CHECK_MS_THRESHOLD = 2000;
const SLOW_APPLY_MS_THRESHOLD = 1000;
const SLOW_RECONCILIATION_MS_THRESHOLD = 2000;

type IBudgetBucket = {
  windowStartedAt: number;
  emitted: number;
  suppressed: number;
};

type IDiagnosticEventName =
  | 'checkSummary'
  | 'checkFailed'
  | 'applyTiming'
  | 'reconciliationFinished'
  | 'reconciliationException'
  | 'legacyCleanup'
  | 'accountSnapshotUnsupported';

const budgetByEvent = new Map<IDiagnosticEventName, IBudgetBucket>();

function consumeDiagnosticBudget(
  eventName: IDiagnosticEventName,
  now = Date.now(),
): { allowed: boolean; suppressedCount?: number } {
  let bucket = budgetByEvent.get(eventName);
  if (!bucket) {
    bucket = { windowStartedAt: now, emitted: 0, suppressed: 0 };
    budgetByEvent.set(eventName, bucket);
  }
  if (now - bucket.windowStartedAt >= DIAGNOSTIC_WINDOW_MS) {
    const previousSuppressed = bucket.suppressed;
    bucket.windowStartedAt = now;
    bucket.emitted = 1;
    bucket.suppressed = 0;
    return previousSuppressed > 0
      ? { allowed: true, suppressedCount: previousSuppressed }
      : { allowed: true };
  }
  if (bucket.emitted >= MAX_EVENTS_PER_WINDOW) {
    bucket.suppressed += 1;
    return { allowed: false };
  }
  bucket.emitted += 1;
  return { allowed: true };
}

export function resetCloudSyncDiagnosticLogBudgetForTest() {
  budgetByEvent.clear();
}

export function extractSafeCloudSyncErrorInfo(error: unknown): {
  httpStatus?: number;
  errorClass?: string;
  errorCode?: string;
  timeout: boolean;
} {
  try {
    const raw = error as
      | {
          name?: unknown;
          className?: unknown;
          code?: unknown;
          httpStatusCode?: unknown;
          response?: { status?: unknown };
        }
      | undefined;
    const rawStatus =
      typeof raw?.httpStatusCode === 'number'
        ? raw.httpStatusCode
        : raw?.response?.status;
    const httpStatus =
      typeof rawStatus === 'number' &&
      Number.isInteger(rawStatus) &&
      rawStatus >= 100 &&
      rawStatus <= 599
        ? rawStatus
        : undefined;

    let candidateClass: string | undefined;
    if (typeof raw?.className === 'string') {
      candidateClass = raw.className;
    } else if (typeof raw?.name === 'string') {
      candidateClass = raw.name;
    }
    const errorClass =
      candidateClass && SAFE_ERROR_NAME_REGEX.test(candidateClass)
        ? candidateClass
        : undefined;

    let errorCode: string | undefined;
    if (typeof raw?.code === 'number' && Number.isSafeInteger(raw.code)) {
      errorCode = String(raw.code);
    } else if (
      typeof raw?.code === 'string' &&
      SAFE_ERROR_CODE_REGEX.test(raw.code)
    ) {
      errorCode = raw.code;
    }

    const timeout = errorCode === 'ECONNABORTED' || errorCode === 'ETIMEDOUT';

    return {
      ...(httpStatus !== undefined ? { httpStatus } : {}),
      ...(errorClass ? { errorClass } : {}),
      ...(errorCode ? { errorCode } : {}),
      timeout,
    };
  } catch {
    return { timeout: false };
  }
}

export function extractSafeReconciliationContractFields(
  reconciliation: unknown,
): {
  serverHasMore?: boolean;
  serverMaxItems?: number;
  serverMaxBytes?: number;
} {
  if (!reconciliation || typeof reconciliation !== 'object') return {};
  const value = reconciliation as {
    hasMore?: unknown;
    maxItems?: unknown;
    maxBytes?: unknown;
  };
  const result: {
    serverHasMore?: boolean;
    serverMaxItems?: number;
    serverMaxBytes?: number;
  } = {};
  if (typeof value.hasMore === 'boolean') {
    result.serverHasMore = value.hasMore;
  }
  if (
    typeof value.maxItems === 'number' &&
    Number.isSafeInteger(value.maxItems) &&
    value.maxItems >= 1 &&
    value.maxItems <= MAX_CONTRACT_ITEMS_BOUND
  ) {
    result.serverMaxItems = value.maxItems;
  }
  if (
    typeof value.maxBytes === 'number' &&
    Number.isSafeInteger(value.maxBytes) &&
    value.maxBytes >= 1 &&
    value.maxBytes <= MAX_CONTRACT_BYTES_BOUND
  ) {
    result.serverMaxBytes = value.maxBytes;
  }
  return result;
}

export function summarizeCloudSyncServerItems(
  items: readonly ICloudSyncServerItem[] | undefined,
): {
  totalBytes: number;
  deletedCount: number;
  byType: Record<string, ICloudSyncCheckTypeStats>;
} {
  let totalBytes = 0;
  let deletedCount = 0;
  const byType: Record<string, ICloudSyncCheckTypeStats> = {};
  if (!Array.isArray(items)) {
    return { totalBytes, deletedCount, byType };
  }
  for (const item of items) {
    if (item) {
      const typeKey = isSupportedCloudSyncDataType(item.dataType)
        ? item.dataType
        : 'Unknown';
      const bytes = typeof item.data === 'string' ? item.data.length : 0;
      const isDeleted = item.isDeleted === true;
      totalBytes += bytes;
      if (isDeleted) deletedCount += 1;
      let bucket = byType[typeKey];
      if (!bucket) {
        bucket = { count: 0, deleted: 0, bytes: 0 };
        byType[typeKey] = bucket;
      }
      bucket.count += 1;
      if (isDeleted) bucket.deleted += 1;
      bucket.bytes += bytes;
    }
  }
  return { totalBytes, deletedCount, byType };
}

export function summarizeCloudSyncCheckResponse(
  response: ICloudSyncCheckServerStatusResult | undefined,
): {
  diffCount: number;
  updatedCount: number;
  deletedCount: number;
  obsoletedCount: number;
  responseDataBytes: number;
  responseDeletedItemCount: number;
  byType: Record<string, ICloudSyncCheckTypeStats>;
} {
  const diff = Array.isArray(response?.diff) ? response.diff : [];
  const updated = Array.isArray(response?.updated) ? response.updated : [];
  const deleted = Array.isArray(response?.deleted) ? response.deleted : [];
  const obsoleted = Array.isArray(response?.obsoleted)
    ? response.obsoleted
    : [];

  const diffStats = summarizeCloudSyncServerItems(diff);
  const updatedStats = summarizeCloudSyncServerItems(updated);

  const byType: Record<string, ICloudSyncCheckTypeStats> = {};
  for (const source of [diffStats.byType, updatedStats.byType]) {
    for (const [typeKey, stats] of Object.entries(source)) {
      let bucket = byType[typeKey];
      if (!bucket) {
        bucket = { count: 0, deleted: 0, bytes: 0 };
        byType[typeKey] = bucket;
      }
      bucket.count += stats.count;
      bucket.deleted += stats.deleted;
      bucket.bytes += stats.bytes;
    }
  }

  return {
    diffCount: diff.length,
    updatedCount: updated.length,
    deletedCount: deleted.length,
    obsoletedCount: obsoleted.length,
    responseDataBytes: diffStats.totalBytes + updatedStats.totalBytes,
    responseDeletedItemCount:
      diffStats.deletedCount + updatedStats.deletedCount,
    byType,
  };
}

export function shouldLogCloudSyncCheckSummary(
  params: ICloudSyncCheckSummaryLog,
): boolean {
  return (
    params.responseDataBytes >= LARGE_PAYLOAD_BYTES_THRESHOLD ||
    params.durationMs >= SLOW_CHECK_MS_THRESHOLD ||
    params.diffCount + params.updatedCount >= LARGE_ITEM_COUNT_THRESHOLD ||
    params.serverHasMore === true
  );
}

export function shouldLogCloudSyncApplyTiming(
  params: ICloudSyncApplyTimingLog,
): boolean {
  return (
    params.failed ||
    params.aborted ||
    params.totalDurationMs >= SLOW_APPLY_MS_THRESHOLD ||
    params.incomingDataBytes >= LARGE_PAYLOAD_BYTES_THRESHOLD ||
    params.incomingCount >= LARGE_ITEM_COUNT_THRESHOLD ||
    (params.skippedAccountCount ?? 0) > 0
  );
}

export function shouldLogCloudSyncReconciliationFinished(
  params: ICloudSyncReconciliationFinishedLog,
): boolean {
  return (
    params.status !== 'complete' ||
    params.manualSync ||
    params.failures > 0 ||
    params.durationMs >= SLOW_RECONCILIATION_MS_THRESHOLD ||
    params.received >= LARGE_ITEM_COUNT_THRESHOLD
  );
}

export function logCloudSyncCheckSummary(params: ICloudSyncCheckSummaryLog) {
  try {
    if (!shouldLogCloudSyncCheckSummary(params)) return;
    const budget = consumeDiagnosticBudget('checkSummary');
    if (!budget.allowed) return;
    defaultLogger.cloudSync.reconciliation.checkSummary({
      ...params,
      ...(budget.suppressedCount !== undefined
        ? { suppressedCount: budget.suppressedCount }
        : {}),
    });
  } catch {
    // Diagnostics must never interrupt cloud sync.
  }
}

export function logCloudSyncCheckFailed(params: ICloudSyncCheckFailedLog) {
  try {
    const budget = consumeDiagnosticBudget('checkFailed');
    if (!budget.allowed) return;
    defaultLogger.cloudSync.reconciliation.checkFailed({
      ...params,
      ...(budget.suppressedCount !== undefined
        ? { suppressedCount: budget.suppressedCount }
        : {}),
    });
  } catch {
    // Diagnostics must never interrupt cloud sync.
  }
}

export function logCloudSyncApplyTiming(params: ICloudSyncApplyTimingLog) {
  try {
    if (!shouldLogCloudSyncApplyTiming(params)) return;
    const budget = consumeDiagnosticBudget('applyTiming');
    if (!budget.allowed) return;
    defaultLogger.cloudSync.reconciliation.applyTiming({
      ...params,
      ...(budget.suppressedCount !== undefined
        ? { suppressedCount: budget.suppressedCount }
        : {}),
    });
  } catch {
    // Diagnostics must never interrupt cloud sync.
  }
}

export function logCloudSyncReconciliationFinished(
  params: ICloudSyncReconciliationFinishedLog,
) {
  try {
    if (!shouldLogCloudSyncReconciliationFinished(params)) return;
    const budget = consumeDiagnosticBudget('reconciliationFinished');
    if (!budget.allowed) return;
    defaultLogger.cloudSync.reconciliation.reconciliationFinished({
      ...params,
      ...(budget.suppressedCount !== undefined
        ? { suppressedCount: budget.suppressedCount }
        : {}),
    });
  } catch {
    // Diagnostics must never interrupt cloud sync.
  }
}

export function logCloudSyncReconciliationException(
  params: ICloudSyncReconciliationExceptionLog,
) {
  try {
    const budget = consumeDiagnosticBudget('reconciliationException');
    if (!budget.allowed) return;
    defaultLogger.cloudSync.reconciliation.reconciliationException({
      ...params,
      ...(budget.suppressedCount !== undefined
        ? { suppressedCount: budget.suppressedCount }
        : {}),
    });
  } catch {
    // Diagnostics must never interrupt cloud sync.
  }
}

export function logCloudSyncLegacyCleanup(params: ICloudSyncLegacyCleanupLog) {
  try {
    if (
      params.obsoletePoolCount === 0 &&
      params.prunedOrphanIssueCount === 0 &&
      params.storedNeedsUpdateBefore === 0 &&
      (params.atomNeedsUpdateBefore ?? 0) === 0
    ) {
      return;
    }
    const budget = consumeDiagnosticBudget('legacyCleanup');
    if (!budget.allowed) return;
    defaultLogger.cloudSync.reconciliation.legacyCleanup({
      ...params,
      ...(budget.suppressedCount !== undefined
        ? { suppressedCount: budget.suppressedCount }
        : {}),
    });
  } catch {
    // Diagnostics must never interrupt cloud sync.
  }
}

export function extractSafeAccountSnapshotMetadata(rawDataJson: unknown): {
  snapshotSchema?: string;
  snapshotVersion?: number;
  capabilityCount?: number;
  firstCapability?: string;
  walletKind?: string;
  accountImpl?: string;
} {
  try {
    const record = rawDataJson as
      | { payload?: { publicAccountSnapshot?: unknown } }
      | undefined;
    const snap = record?.payload?.publicAccountSnapshot;
    if (!snap || typeof snap !== 'object' || Array.isArray(snap)) {
      return {};
    }
    const s = snap as Record<string, unknown>;
    const result: {
      snapshotSchema?: string;
      snapshotVersion?: number;
      capabilityCount?: number;
      firstCapability?: string;
      walletKind?: string;
      accountImpl?: string;
    } = {};
    if (typeof s.schema === 'string') {
      result.snapshotSchema = SAFE_SNAPSHOT_TOKEN_REGEX.test(s.schema)
        ? s.schema
        : 'unknown';
    }
    if (typeof s.version === 'number' && Number.isSafeInteger(s.version)) {
      result.snapshotVersion = s.version;
    }
    if (Array.isArray(s.capabilities)) {
      result.capabilityCount = s.capabilities.length;
      const first = s.capabilities[0];
      if (typeof first === 'string') {
        result.firstCapability = SAFE_SNAPSHOT_TOKEN_REGEX.test(first)
          ? first
          : 'unknown';
      }
    }
    const wallet = s.wallet as Record<string, unknown> | undefined;
    if (
      wallet &&
      typeof wallet === 'object' &&
      typeof wallet.kind === 'string'
    ) {
      result.walletKind =
        wallet.kind === 'hd' ||
        wallet.kind === 'hardware' ||
        wallet.kind === 'qr'
          ? wallet.kind
          : 'other';
    }
    const account = s.account as Record<string, unknown> | undefined;
    if (
      account &&
      typeof account === 'object' &&
      typeof account.impl === 'string' &&
      SAFE_IMPL_REGEX.test(account.impl)
    ) {
      result.accountImpl = account.impl;
    }
    return result;
  } catch {
    return {};
  }
}

export function logCloudSyncAccountSnapshotUnsupported(
  params: ICloudSyncAccountSnapshotUnsupportedLog,
) {
  try {
    const budget = consumeDiagnosticBudget('accountSnapshotUnsupported');
    if (!budget.allowed) return;
    defaultLogger.cloudSync.reconciliation.accountSnapshotUnsupported({
      ...params,
      ...(budget.suppressedCount !== undefined
        ? { suppressedCount: budget.suppressedCount }
        : {}),
    });
  } catch {
    // Diagnostics must never interrupt cloud sync.
  }
}
