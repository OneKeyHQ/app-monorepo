import { sha512ProSync } from '@onekeyhq/core/src/secret/hash';
import appCrypto from '@onekeyhq/shared/src/appCrypto';
import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import cloudSyncUtils from '@onekeyhq/shared/src/utils/cloudSyncUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import timerUtils, {
  resolveBeforeTimeout,
} from '@onekeyhq/shared/src/utils/timerUtils';
import { ECloudSyncMode } from '@onekeyhq/shared/types/keylessCloudSync';
import type {
  ICloudSyncReconciliationAdapter,
  ICloudSyncReconciliationContract,
  ICloudSyncReconciliationLimits,
  ICloudSyncReconciliationResult,
  ICloudSyncReconciliationSummary,
} from '@onekeyhq/shared/types/prime/cloudSyncReconciliation';
import type { ICloudSyncReconciliationPersistState } from '@onekeyhq/shared/types/prime/cloudSyncReconciliationState';
import type {
  ICloudSyncCheckServerStatusPostData,
  ICloudSyncCheckServerStatusResult,
  ICloudSyncCredential,
  ICloudSyncServerItem,
} from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import {
  canArchiveForeignAccountCopy,
  isCloudSyncDeletionNewer,
  isComparableCloudSyncDataTime,
  isForeignCloudSyncDeletion,
} from './cloudSyncCheckUtils';
import cloudSyncItemBuilder from './cloudSyncItemBuilder';
import {
  PUBLIC_ACCOUNT_SNAPSHOT_PREFIX,
  getLocalPublicAccountWalletMatchKey,
  getPublicAccountWalletMatchKey,
  normalizePublicAccountSnapshotRecord,
} from './publicAccountSnapshot';
import {
  WALLET_ACCOUNTS_V4_FULL_RAW_KEY_PREFIX,
  isWalletAccountsV4Payload,
  parseWalletAccountsV4Record,
} from './walletAccountsV4';

import type { IWalletTieState } from './publicAccountSnapshotWriteGuard';
import type ServicePrimeCloudSync from './ServicePrimeCloudSync';
import type { IManualCloudSyncResult } from './ServicePrimeCloudSync';
import type { IDBCloudSyncItem, IDBWallet } from '../../dbs/local/types';
import type { IPrimeCloudSyncPersistAtomData } from '../../states/jotai/atoms/prime';

// A missing tied version only means progress when this checked apply itself
// committed the matching tombstone cleanup transaction.
function hasCheckedWalletReceipt(
  id: string,
  item: IDBCloudSyncItem | undefined,
  previous: IDBCloudSyncItem | undefined,
  tie: IWalletTieState,
  spaceId: string,
  serverPwdHash: string,
): boolean {
  if (!item) return tie.cleaned.has(id) && tie.isCurrent();
  if (!item.serverUploaded || item.pwdHash !== spaceId) return false;
  const later =
    (item.dataTime ?? 0) > (tie.requested.get(id)?.dataTime ?? Infinity) &&
    matchesCheckedWireWallet(id, item, tie, serverPwdHash);
  const accepted = tie.accepted.get(id);
  return (
    later ||
    (!!accepted &&
      item.dataType === accepted.dataType &&
      item.pwdHash === accepted.pwdHash &&
      item.dataTime === accepted.dataTime &&
      item.data === accepted.data &&
      item.isDeleted === accepted.isDeleted &&
      (!previous ||
        item.data !== previous.data ||
        item.isDeleted !== previous.isDeleted))
  );
}

function matchesCheckedWireWallet(
  id: string,
  item: IDBCloudSyncItem,
  tie: IWalletTieState,
  serverPwdHash: string,
): boolean {
  return tie.wire.some(
    (row) =>
      row.key === id &&
      row.dataType === item.dataType &&
      (row.pwdHash || serverPwdHash) === item.pwdHash &&
      row.dataTimestamp === item.dataTime &&
      row.data === item.data &&
      row.isDeleted === item.isDeleted,
  );
}

export function addWalletHolds(
  pending: Map<string, number>,
  held: ReadonlyMap<string, number>,
) {
  for (const [id, time] of held) {
    pending.set(id, Math.max(time, pending.get(id) ?? 0));
  }
}

function pruneWalletHold(
  id: string,
  item: IDBCloudSyncItem | undefined,
  tie: IWalletTieState,
  pending: Map<string, number>,
  spaceId: string,
  serverPwdHash: string,
): void {
  const time = pending.get(id);
  if (time === undefined || !tie.sameNode || !tie.isCurrent()) return;
  const accepted = tie.accepted.get(id);
  const ownedDeletion = !item && tie.cleaned.has(id);
  const current = item ?? (ownedDeletion ? accepted : undefined);
  if (
    current?.dataType !== EPrimeCloudSyncDataType.Wallet ||
    current.pwdHash !== spaceId ||
    current.serverUploaded !== true ||
    !Number.isSafeInteger(current.dataTime) ||
    (current.dataTime ?? 0) <= time ||
    !matchesCheckedWireWallet(id, current, tie, serverPwdHash)
  )
    return;
  if (ownedDeletion || current.localSceneUpdated === true) pending.delete(id);
}

export function walletReceipt(
  id: string,
  item: IDBCloudSyncItem | undefined,
  previous: IDBCloudSyncItem | undefined,
  tie: IWalletTieState,
  holds: Map<string, number>,
  spaceId: string,
  serverPwdHash: string,
): boolean | undefined {
  if (holds.size) pruneWalletHold(id, item, tie, holds, spaceId, serverPwdHash);
  if (!tie.accepted.has(id) && !tie.held.has(id) && !tie.checked.has(id))
    return undefined;
  return hasCheckedWalletReceipt(
    id,
    item,
    previous,
    tie,
    spaceId,
    serverPwdHash,
  );
}

export function prepareWalletTieState(
  wire: ICloudSyncServerItem[],
  requestItems: IDBCloudSyncItem[],
  isCurrent: () => boolean,
): IWalletTieState {
  const requested = new Map(requestItems.map((item) => [item.id, item]));
  const checked = new Set(
    wire.flatMap((row) => {
      const local = requested.get(row.key);
      return row.dataType === EPrimeCloudSyncDataType.Wallet &&
        local?.dataType === EPrimeCloudSyncDataType.Wallet &&
        local.dataTime !== undefined &&
        local.dataTime === cloudSyncUtils.normalizeDataTime(row.dataTimestamp)
        ? [row.key]
        : [];
    }),
  );
  return {
    wire,
    requested,
    checked,
    accepted: new Map(),
    cleaned: new Set(),
    held: new Map(),
    isCurrent,
  };
}

export function classifyManualReconciliationTransport(
  error: unknown,
): IManualCloudSyncResult | undefined {
  const failure = error as {
    code?: string;
    className?: string;
    message?: string;
    httpStatusCode?: number;
    response?: { status?: number };
  };
  // Axios may normalize the original response before this layer.
  const status = failure?.httpStatusCode ?? failure?.response?.status;
  if (
    failure?.className === EOneKeyErrorClassNames.AxiosNetworkError ||
    failure?.code === 'ERR_NETWORK' ||
    failure?.code === 'ETIMEDOUT' ||
    failure?.code === 'ECONNABORTED' ||
    failure?.message === 'Cloud reconciliation request timed out'
  )
    return 'network-unavailable';
  if (status === 401) return 'session-unavailable';
  if (status === 403) return 'sync-blocked';
  if (typeof status === 'number' && status >= 500 && status < 600)
    return 'server-unavailable';
  return undefined;
}

export async function runReconciliationCheckWithLegacyFallback({
  firstRequest,
  selectedCapability,
  signal,
  isCurrent,
  send,
  onFallback,
  onFailure,
}: {
  firstRequest: boolean;
  selectedCapability: ICloudSyncCheckServerStatusPostData['reconciliation'];
  signal: AbortSignal;
  isCurrent: () => boolean;
  send: (
    capability: ICloudSyncCheckServerStatusPostData['reconciliation'],
  ) => Promise<ICloudSyncCheckServerStatusResult>;
  onFallback: () => void;
  onFailure: (failure: IManualCloudSyncResult | undefined) => void;
}) {
  try {
    return await send(selectedCapability);
  } catch (error) {
    const status = (error as { response?: { status?: number } })?.response
      ?.status;
    if (
      !firstRequest ||
      signal.aborted ||
      !isCurrent() ||
      ![400, 422].includes(status ?? 0)
    ) {
      onFailure(classifyManualReconciliationTransport(error));
      throw error;
    }
    // A strict legacy backend may reject the optional capability field.
    // Authentication errors never enter this compatibility fallback.
    onFallback();
    try {
      return await send(undefined);
    } catch (fallbackError) {
      onFailure(classifyManualReconciliationTransport(fallbackError));
      throw fallbackError;
    }
  }
}

export function pauseReconciliation({
  delayMs,
  signal,
}: {
  delayMs: number;
  signal: AbortSignal;
}) {
  return new Promise<void>((resolve, reject) => {
    const timer: { handle?: ReturnType<typeof setTimeout> } = {};
    const abort = () => {
      clearTimeout(timer.handle);
      reject(new OneKeyLocalError('Cloud sync was cancelled'));
    };
    timer.handle = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, delayMs);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

export function summarizeReconciliationRound({
  baseline,
  issues,
  result,
  onlyWalletVerificationDeferred,
  unknownTie,
  reportOriginalPartial,
  hasUnresolvedCrossSpaceConflict,
  forceSceneReplay,
  networkRequests,
}: {
  baseline: ICloudSyncReconciliationPersistState;
  issues?: IPrimeCloudSyncPersistAtomData['publicAccountSnapshotStatus'];
  result: ICloudSyncReconciliationResult;
  onlyWalletVerificationDeferred: boolean;
  unknownTie: boolean;
  reportOriginalPartial: boolean;
  hasUnresolvedCrossSpaceConflict?: boolean;
  forceSceneReplay: true | undefined;
  networkRequests: number;
}) {
  const hasPendingAccountWork =
    !!issues && issues.needsUpdate + issues.pending > 0;
  const quietWalletRetry =
    onlyWalletVerificationDeferred &&
    result.status === 'waiting' &&
    result.reason === 'upload-incomplete';
  // Reuse the durable backoff even when the only missing work was an
  // unverified Wallet: repeatedly slow local reads must not spin.
  const shouldBackOff =
    result.status === 'blocked' || (quietWalletRetry && !result.progress);
  let failures = baseline.failures;
  if (shouldBackOff) failures += 1;
  else if (result.progress) failures = 0;
  let nextRetryAt = result.nextRetryAt;
  if (shouldBackOff)
    nextRetryAt =
      Date.now() +
      Math.min(30 * 60_000, 30_000 * 2 ** Math.min(failures - 1, 6));
  let status: ICloudSyncReconciliationPersistState['status'] = 'blocked';
  if (result.status === 'complete')
    status =
      hasPendingAccountWork ||
      unknownTie ||
      reportOriginalPartial ||
      hasUnresolvedCrossSpaceConflict
        ? 'partial'
        : 'complete';
  else if (result.status === 'waiting' || result.status === 'cancelled')
    status = 'waiting';
  const state: ICloudSyncReconciliationPersistState = {
    ...baseline,
    status,
    reason: result.reason,
    unfinished: result.unfinished,
    forceSceneReplay: result.unfinished ? forceSceneReplay : undefined,
    nextRetryAt,
    failures,
    requests: baseline.requests + networkRequests,
    rounds: baseline.rounds + result.rounds,
    received: baseline.received + result.received,
    applied: baseline.applied + result.applied,
    uploaded: baseline.uploaded + result.uploaded,
    updatedAt: Date.now(),
  };

  return { state, hasPendingAccountWork, quietWalletRetry };
}

export async function readReconciliationApplyProgress({
  ids,
  before,
  response,
  acknowledgedDeletes,
  operationIsCurrent,
  tieState,
  holds,
  spaceId,
  issues,
  removeOnDelete,
  read,
  readWallets,
  opaqueAccountCredential,
}: {
  ids: string[];
  before: Map<string, IDBCloudSyncItem>;
  response: ICloudSyncCheckServerStatusResult;
  acknowledgedDeletes: Set<string>;
  operationIsCurrent: () => boolean;
  tieState: IWalletTieState;
  holds: Map<string, number>;
  spaceId: string;
  issues?: Readonly<Record<string, string>>;
  removeOnDelete: (dataType: EPrimeCloudSyncDataType) => boolean;
  read: (ids: string[]) => Promise<(IDBCloudSyncItem | null | undefined)[]>;
  readWallets: () => Promise<{ wallets: IDBWallet[] }>;
  opaqueAccountCredential?: ICloudSyncCredential;
}) {
  let applied = 0;
  let skipped = 0;
  const opaqueWires =
    opaqueAccountCredential &&
    !response.reconciliation &&
    !response.obsoleted.length &&
    response.pwdHash === spaceId
      ? new Map(
          response.updated
            .filter(
              (wire) =>
                wire.dataType === EPrimeCloudSyncDataType.Account &&
                (wire.isDeleted === false || wire.isDeleted === undefined) &&
                !before.has(wire.key) &&
                !acknowledgedDeletes.has(wire.key) &&
                (wire.pwdHash || response.pwdHash) === spaceId &&
                !!wire.data &&
                wire.data.length <= 64 * 1024 &&
                Number.isSafeInteger(wire.dataTimestamp) &&
                (wire.dataTimestamp ?? 0) > 0,
            )
            .map((wire) => [wire.key, wire]),
        )
      : undefined;
  const opaqueCandidates: ICloudSyncServerItem[] = [];
  for (let offset = 0; offset < ids.length; offset += 50) {
    if (!operationIsCurrent())
      throw new OneKeyLocalError('Cloud sync was cancelled');
    const records = await read(ids.slice(offset, offset + 50));
    const after = new Map(
      records
        .filter((item): item is IDBCloudSyncItem => !!item)
        .map((item) => [item.id, item]),
    );
    for (const id of ids.slice(offset, offset + 50)) {
      const item = after.get(id);
      const old = before.get(id);
      const opaque = opaqueWires?.get(id);
      if (
        opaque &&
        item &&
        !item.rawKey &&
        !item.rawData &&
        canArchiveForeignAccountCopy(item, spaceId)
      )
        opaqueCandidates.push(opaque);
      const receipt = walletReceipt(
        id,
        item,
        old,
        tieState,
        holds,
        spaceId,
        response.pwdHash,
      );
      if (receipt !== undefined) {
        if (receipt) applied += 1;
        // eslint-disable-next-line no-continue -- A tie needs an exact receipt.
        continue;
      }
      if (
        !item &&
        old &&
        acknowledgedDeletes.has(id) &&
        removeOnDelete(old.dataType)
      ) {
        applied += 1;
        // eslint-disable-next-line no-continue -- A confirmed deletion is already counted.
        continue;
      }
      if (
        item &&
        item.pwdHash === spaceId &&
        (!old ||
          item.dataTime !== old.dataTime ||
          item.dataType !== old.dataType ||
          (item.isDeleted && !old.isDeleted) ||
          item.pwdHash !== old.pwdHash)
      ) {
        const issue = issues?.[item.id];
        if (
          item.dataType === EPrimeCloudSyncDataType.Account &&
          (issue === 'rejected' || issue === 'conflicts')
        ) {
          skipped += 1;
        } else {
          applied += 1;
        }
      }
    }
    if (offset + 50 < ids.length) await timerUtils.wait(0);
  }
  const skippedAccountIds =
    opaqueAccountCredential && opaqueCandidates.length
      ? await findOpaqueAccountsWithoutLocalWallet({
          candidates: opaqueCandidates,
          syncCredential: opaqueAccountCredential,
          spaceId,
          isCurrent: operationIsCurrent,
          readWallets,
        })
      : undefined;
  return {
    applied,
    skipped,
    skippedAccountIds: skippedAccountIds ?? [],
  };
}

async function findOpaqueAccountsWithoutLocalWallet({
  candidates,
  syncCredential,
  spaceId,
  isCurrent,
  readWallets,
}: {
  candidates: ICloudSyncServerItem[];
  syncCredential: ICloudSyncCredential;
  spaceId: string;
  isCurrent: () => boolean;
  readWallets: () => Promise<{ wallets: IDBWallet[] }>;
}) {
  let active = true;
  let localWalletKeys: Promise<Set<string | undefined> | undefined> | undefined;
  const skippedAccountIds: string[] = [];
  try {
    await resolveBeforeTimeout(
      (async () => {
        for (const wire of candidates) {
          if (!active || !isCurrent()) return;
          let walletKey: string | undefined;
          try {
            const { rawDataJson } = await cloudSyncItemBuilder.decryptSyncItem({
              item: {
                id: wire.key,
                data: wire.data,
                dataType: wire.dataType,
                dataTime: wire.dataTimestamp,
                pwdHash: spaceId,
                isDeleted: false,
                rawKey: '',
                rawData: '',
                localSceneUpdated: false,
                serverUploaded: true,
              },
              syncCredential,
            });
            if (isWalletAccountsV4Payload(rawDataJson?.payload)) {
              const { keyInfo } = parseWalletAccountsV4Record(rawDataJson);
              if (keyInfo.key === wire.key) walletKey = keyInfo.walletMatchKey;
            } else {
              const { rawKey, snapshot } =
                normalizePublicAccountSnapshotRecord(rawDataJson);
              if (sha512ProSync({ data: rawKey }) === wire.key)
                walletKey = getPublicAccountWalletMatchKey(snapshot.wallet);
            }
          } catch {
            // Only verified records can clear previously recorded issues.
          }
          if (!active || !isCurrent()) return;
          if (walletKey) {
            const keys = await (localWalletKeys ??= readWallets()
              .then(
                ({ wallets }) =>
                  new Set(wallets.map(getLocalPublicAccountWalletMatchKey)),
              )
              .catch(() => undefined));
            if (!active || !isCurrent()) return;
            if (keys && !keys.has(walletKey)) skippedAccountIds.push(wire.key);
          }
        }
      })(),
      1500,
    );
  } finally {
    active = false;
  }
  return skippedAccountIds;
}

export const CLOUD_SYNC_RECONCILIATION_DEFAULT_LIMITS: ICloudSyncReconciliationLimits =
  {
    maxRequests: 8,
    maxDurationMs: 60_000,
    requestTimeoutMs: 30_000,
    maxItems: 500,
    maxResponseBytes: 1024 * 1024,
    maxSummaryBytes: 8 * 1024 * 1024,
    maxRetries: 2,
    retryBaseDelayMs: 250,
    retryMaxDelayMs: 2000,
    continuationDelayMs: 1000,
    blockedRetryDelayMs: 30_000,
  };

type IReason = ICloudSyncReconciliationResult['reason'];

class ReconciliationStop extends OneKeyLocalError {
  constructor(readonly reason: IReason) {
    super(`Cloud reconciliation stopped: ${reason}`);
  }
}

function digest(value: string): string {
  return Buffer.from(
    appCrypto.hash.sha256Sync(Buffer.from(value, 'utf8')),
  ).toString('hex');
}

function compareKeys(a: { key: string }, b: { key: string }): number {
  if (a.key === b.key) return 0;
  return a.key < b.key ? -1 : 1;
}

/** Measures one complete metadata summary; no payload or cursor is retained. */
export function measureCloudSyncReconciliationSummary(
  summary: ICloudSyncReconciliationSummary,
  maxBytes = CLOUD_SYNC_RECONCILIATION_DEFAULT_LIMITS.maxSummaryBytes,
): { bytes: number; fingerprint: string } {
  if (!Array.isArray(summary) || summary.length > 100_000)
    throw new ReconciliationStop('summary-budget');
  const keys = new Set<string>();
  let minimumBytes = 0;
  for (const item of summary) {
    if (
      !item ||
      typeof item.key !== 'string' ||
      !item.key ||
      item.key.length > 512 ||
      typeof item.dataType !== 'string' ||
      !item.dataType ||
      item.dataType.length > 128 ||
      keys.has(item.key) ||
      (item.dataTimestamp !== undefined &&
        !Number.isSafeInteger(item.dataTimestamp))
    )
      throw new ReconciliationStop('invalid-summary');
    keys.add(item.key);
    minimumBytes += item.key.length + item.dataType.length;
    if (minimumBytes > maxBytes) throw new ReconciliationStop('summary-budget');
  }
  const sorted = summary.toSorted(compareKeys);
  const serialized = stringUtils.stableStringify(sorted);
  const bytes = Buffer.byteLength(serialized, 'utf8');
  if (bytes > maxBytes) throw new ReconciliationStop('summary-budget');
  return { bytes, fingerprint: digest(serialized) };
}

function contractFor(
  response: ICloudSyncCheckServerStatusResult,
  limits: ICloudSyncReconciliationLimits,
): ICloudSyncReconciliationContract | undefined {
  const value = response?.reconciliation;
  if (
    !value ||
    value.version !== 1 ||
    value.diffBeforeLimit !== true ||
    value.includesDeleted !== true ||
    typeof value.hasMore !== 'boolean' ||
    !Number.isSafeInteger(value.maxItems) ||
    value.maxItems < 1 ||
    value.maxItems > limits.maxItems ||
    !Number.isSafeInteger(value.maxBytes) ||
    value.maxBytes < 1 ||
    value.maxBytes > limits.maxResponseBytes
  )
    return undefined;
  return value;
}

function responseInfo(
  response: ICloudSyncCheckServerStatusResult,
  maxBytes: number,
) {
  if (
    !response ||
    !Array.isArray(response.diff) ||
    !Array.isArray(response.updated) ||
    !Array.isArray(response.deleted) ||
    !Array.isArray(response.obsoleted)
  )
    throw new ReconciliationStop('invalid-response');
  const received =
    response.diff.length +
    response.updated.length +
    response.deleted.length +
    response.obsoleted.length;
  let minimumBytes = 0;
  for (const key of [...response.deleted, ...response.obsoleted]) {
    if (typeof key !== 'string' || !key)
      throw new ReconciliationStop('invalid-response');
    minimumBytes += key.length;
  }
  for (const item of [...response.diff, ...response.updated]) {
    if (!item || typeof item.key !== 'string' || typeof item.data !== 'string')
      throw new ReconciliationStop('invalid-response');
    minimumBytes += item.key.length + item.data.length;
  }
  if (minimumBytes > maxBytes) throw new ReconciliationStop('response-budget');
  const bytes = Buffer.byteLength(
    stringUtils.stableStringify(response),
    'utf8',
  );
  if (bytes > maxBytes) throw new ReconciliationStop('response-budget');
  const records = [...response.diff, ...response.updated].map((item) => ({
    key: item.key,
    dataType: item.dataType,
    dataTimestamp: item.dataTimestamp,
    isDeleted: item.isDeleted,
    pwdHash: item.pwdHash,
  }));
  records.sort(compareKeys);
  return {
    received,
    bytes,
    fingerprint: digest(
      stringUtils.stableStringify({
        records,
        deleted: [...response.deleted].toSorted(),
        obsoleted: [...response.obsoleted].toSorted(),
      }),
    ),
  };
}

/**
 * Adapters must honor AbortSignal in HTTP and before transaction commits.
 * Results carry only counters; the owner schedules/persists continuations.
 */
export async function runCloudSyncReconciliation({
  adapter,
  signal,
  limits: customLimits,
}: {
  adapter: ICloudSyncReconciliationAdapter;
  signal?: AbortSignal;
  limits?: Partial<ICloudSyncReconciliationLimits>;
}): Promise<ICloudSyncReconciliationResult> {
  const limits = {
    ...CLOUD_SYNC_RECONCILIATION_DEFAULT_LIMITS,
    ...customLimits,
  };
  for (const [key, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value < (key === 'maxRetries' ? 0 : 1))
      throw new OneKeyLocalError('Invalid Cloud reconciliation budget');
  }
  if (
    limits.maxRequests > 50 ||
    limits.maxDurationMs > 60_000 ||
    limits.requestTimeoutMs > 30_000 ||
    limits.maxItems > 500 ||
    limits.maxResponseBytes > 4 * 1024 * 1024 ||
    limits.maxSummaryBytes > 16 * 1024 * 1024 ||
    limits.maxRetries > 3
  )
    throw new OneKeyLocalError(
      'Cloud reconciliation budget exceeds client bounds',
    );
  const state = {
    progress: false,
    requests: 0,
    rounds: 0,
    received: 0,
    applied: 0,
    uploaded: 0,
    failures: 0,
    lastSummaryBytes: 0,
  };
  const startedAt = adapter.now();
  const controller = new AbortController();
  let stopReason: IReason = 'cancelled';
  const abort = () => {
    stopReason = 'cancelled';
    controller.abort();
  };
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  const deadline = setTimeout(() => {
    stopReason = 'time-budget';
    controller.abort();
  }, limits.maxDurationMs);
  const finish = (
    status: ICloudSyncReconciliationResult['status'],
    reason: IReason,
    delayMs?: number,
  ): ICloudSyncReconciliationResult => ({
    ...state,
    status,
    reason,
    unfinished: status !== 'complete',
    ...(delayMs === undefined ? {} : { nextRetryAt: adapter.now() + delayMs }),
  });
  const budgetResult = (reason: 'time-budget' | 'request-budget') =>
    finish(
      state.progress ? 'waiting' : 'blocked',
      reason,
      state.progress ? limits.continuationDelayMs : limits.blockedRetryDelayMs,
    );
  const ensureCurrent = () => {
    if (controller.signal.aborted) throw new ReconciliationStop(stopReason);
    if (!adapter.isCurrent()) {
      stopReason = 'source-changed';
      controller.abort();
      throw new ReconciliationStop(stopReason);
    }
    if (adapter.now() - startedAt >= limits.maxDurationMs) {
      stopReason = 'time-budget';
      controller.abort();
      throw new ReconciliationStop(stopReason);
    }
  };
  const controlled = <T>(
    operation: () => Promise<T>,
    operationSignal = controller.signal,
    interrupted: () => Error = () => new ReconciliationStop(stopReason),
  ): Promise<T> =>
    new Promise((resolve, reject) => {
      const onAbort = () => reject(interrupted());
      if (operationSignal.aborted) {
        onAbort();
        return;
      }
      operationSignal.addEventListener('abort', onAbort, { once: true });
      Promise.resolve()
        .then(() => {
          ensureCurrent();
          return operation();
        })
        .then(
          (value) => {
            operationSignal.removeEventListener('abort', onAbort);
            resolve(value);
          },
          (error: unknown) => {
            operationSignal.removeEventListener('abort', onAbort);
            reject(error);
          },
        );
    });
  const check = async (localData: ICloudSyncReconciliationSummary) => {
    const request = new AbortController();
    const abortRequest = () => request.abort();
    controller.signal.addEventListener('abort', abortRequest, { once: true });
    const timeoutMs = Math.max(
      1,
      Math.min(
        limits.requestTimeoutMs,
        limits.maxDurationMs - (adapter.now() - startedAt),
      ),
    );
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      request.abort();
    }, timeoutMs);
    try {
      return await controlled(
        () =>
          adapter.check({
            localData,
            reconciliation: {
              version: 1,
              maxItems: limits.maxItems,
              maxBytes: limits.maxResponseBytes,
            },
            signal: request.signal,
            timeoutMs,
          }),
        request.signal,
        () =>
          timedOut
            ? new OneKeyLocalError('Cloud reconciliation request timed out')
            : new ReconciliationStop(stopReason),
      );
    } finally {
      clearTimeout(timeout);
      controller.signal.removeEventListener('abort', abortRequest);
      request.abort();
    }
  };
  const seen = new Set<string>();
  let consecutiveFailures = 0;
  try {
    ensureCurrent();
    let summary = await controlled(() =>
      adapter.getFullSummary({ signal: controller.signal }),
    );
    let summaryInfo = measureCloudSyncReconciliationSummary(
      summary,
      limits.maxSummaryBytes,
    );
    state.lastSummaryBytes = summaryInfo.bytes;
    while (true) {
      ensureCurrent();
      if (state.requests >= limits.maxRequests)
        return budgetResult('request-budget');
      let legacyResponseSeen = false;
      try {
        state.requests += 1;
        const response = await check(summary);
        ensureCurrent();
        const contract = contractFor(response, limits);
        const verified = !!contract && adapter.isBoundedCheckVerified(contract);
        legacyResponseSeen = response?.reconciliation === undefined;
        if (
          !response ||
          !Array.isArray(response.diff) ||
          !Array.isArray(response.updated) ||
          !Array.isArray(response.deleted) ||
          !Array.isArray(response.obsoleted)
        )
          throw new ReconciliationStop('invalid-response');
        if (!legacyResponseSeen && !verified)
          throw new ReconciliationStop('invalid-response');
        const count =
          response.diff.length +
          response.updated.length +
          response.deleted.length +
          response.obsoleted.length;
        if (verified && contract && count > contract.maxItems)
          return finish(
            'blocked',
            'response-budget',
            limits.blockedRetryDelayMs,
          );
        // Legacy checks return the full difference set. Pagination and its
        // response limits apply only when the server declares that capability.
        const info =
          verified && contract
            ? responseInfo(response, contract.maxBytes)
            : { received: count, fingerprint: '' };
        state.received += info.received;
        if (verified && seen.has(info.fingerprint))
          return finish(
            'blocked',
            'repeated-response',
            limits.blockedRetryDelayMs,
          );
        const uploadKeys = [
          ...response.obsoleted,
          ...(adapter.getAdditionalUploadKeys?.(response) ?? []),
        ];
        let uploaded = 0;
        let skipped = 0;
        let verificationDeferred = 0;
        let applied = 0;
        let skippedDownloads = 0;
        let hasApplyReceipt = false;
        if (uploadKeys.length) {
          const receipt = await controlled(() =>
            adapter.uploadObsoleted({
              keys: uploadKeys,
              response,
              signal: controller.signal,
            }),
          );
          uploaded = receipt?.uploaded ?? 0;
          skipped = receipt?.skipped ?? 0;
          verificationDeferred = receipt?.verificationDeferred ?? 0;
          if (
            !Number.isSafeInteger(uploaded) ||
            uploaded < 0 ||
            !Number.isSafeInteger(skipped) ||
            skipped < 0 ||
            !Number.isSafeInteger(verificationDeferred) ||
            verificationDeferred < 0 ||
            (!legacyResponseSeen && verificationDeferred > 0) ||
            uploaded + skipped + verificationDeferred > uploadKeys.length
          )
            throw new ReconciliationStop('invalid-response');
          state.uploaded += uploaded;
          state.progress ||= uploaded > 0;
          ensureCurrent();
        }
        if (
          response.diff.length ||
          response.updated.length ||
          response.deleted.length
        ) {
          const receipt = await controlled(() =>
            adapter.apply({ response, signal: controller.signal }),
          );
          hasApplyReceipt = receipt !== undefined;
          applied = receipt?.applied ?? 0;
          skippedDownloads = receipt?.skipped ?? 0;
          if (
            !Number.isSafeInteger(applied) ||
            applied < 0 ||
            !Number.isSafeInteger(skippedDownloads) ||
            skippedDownloads < 0 ||
            applied + skippedDownloads >
              response.diff.length +
                response.updated.length +
                response.deleted.length
          )
            throw new ReconciliationStop('invalid-response');
          state.applied += applied;
          // Receipts report accepted semantic versions, never ciphertext churn.
          // Preserve that progress if the time budget expires before rereading.
          state.progress ||= applied > 0;
          ensureCurrent();
        }
        summary = await controlled(() =>
          adapter.getFullSummary({ signal: controller.signal }),
        );
        ensureCurrent();
        const nextSummaryInfo = measureCloudSyncReconciliationSummary(
          summary,
          limits.maxSummaryBytes,
        );
        const summaryAdvanced =
          nextSummaryInfo.fingerprint !== summaryInfo.fingerprint;
        const hasDeletionWork =
          response.deleted.length > 0 ||
          [...response.diff, ...response.updated].some(
            (item) => item.isDeleted,
          );
        // Skipped account records only advance pagination when their version
        // is in the new summary. Deletion ACKs can advance without that change.
        const progress =
          uploaded > 0 ||
          (applied > 0 && (summaryAdvanced || hasDeletionWork)) ||
          (summaryAdvanced && (!hasApplyReceipt || skippedDownloads > 0));
        state.progress ||= progress;
        state.lastSummaryBytes = nextSummaryInfo.bytes;
        summaryInfo = nextSummaryInfo;
        state.rounds += 1;
        consecutiveFailures = 0;
        if (!verified || !contract || !contract.hasMore) {
          // A final check can still be followed by an incomplete upload. Verify
          // the remaining keys with a fresh check after the retry delay.
          if (uploaded + skipped < uploadKeys.length) {
            const onlyVerificationDeferred =
              verificationDeferred > 0 &&
              uploaded + skipped + verificationDeferred === uploadKeys.length;
            return finish(
              progress || onlyVerificationDeferred ? 'waiting' : 'blocked',
              'upload-incomplete',
              progress
                ? limits.continuationDelayMs
                : limits.blockedRetryDelayMs,
            );
          }
          return finish('complete', 'finished');
        }
        if (!progress)
          return finish('blocked', 'no-progress', limits.blockedRetryDelayMs);
        seen.add(info.fingerprint);
      } catch (error) {
        ensureCurrent();
        if (error instanceof ReconciliationStop) throw error;
        state.failures += 1;
        consecutiveFailures += 1;
        // A failed multi-transaction adapter may already have committed part
        // of the batch. Observe that progress before choosing a continuation.
        summary = await controlled(() =>
          adapter.getFullSummary({ signal: controller.signal }),
        );
        const recoveredInfo = measureCloudSyncReconciliationSummary(
          summary,
          limits.maxSummaryBytes,
        );
        state.progress ||=
          recoveredInfo.fingerprint !== summaryInfo.fingerprint;
        summaryInfo = recoveredInfo;
        state.lastSummaryBytes = recoveredInfo.bytes;
        if (legacyResponseSeen) {
          // A legacy reply is one compatibility pass, including on local
          // processing failure. A later owner-controlled retry may try again.
          return finish(
            'blocked',
            'retry-exhausted',
            limits.blockedRetryDelayMs,
          );
        }
        if (consecutiveFailures > limits.maxRetries)
          return finish(
            'blocked',
            'retry-exhausted',
            limits.blockedRetryDelayMs,
          );
        if (state.requests >= limits.maxRequests)
          return budgetResult('request-budget');
        const delayMs = Math.min(
          limits.retryMaxDelayMs,
          limits.retryBaseDelayMs * 2 ** (consecutiveFailures - 1),
        );
        await controlled(() =>
          adapter.pause({ delayMs, signal: controller.signal }),
        );
        ensureCurrent();
        summary = await controlled(() =>
          adapter.getFullSummary({ signal: controller.signal }),
        );
        const refreshedInfo = measureCloudSyncReconciliationSummary(
          summary,
          limits.maxSummaryBytes,
        );
        state.progress ||=
          refreshedInfo.fingerprint !== summaryInfo.fingerprint;
        summaryInfo = refreshedInfo;
        state.lastSummaryBytes = summaryInfo.bytes;
      }
    }
  } catch (error) {
    if (error instanceof ReconciliationStop) {
      if (error.reason === 'time-budget') return budgetResult('time-budget');
      if (error.reason === 'cancelled' || error.reason === 'source-changed')
        return finish('cancelled', error.reason);
      return finish('blocked', error.reason, limits.blockedRetryDelayMs);
    }
    state.failures += 1;
    return finish('blocked', 'retry-exhausted', limits.blockedRetryDelayMs);
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', abort);
    controller.abort();
  }
}

export function getReconciliationStampScope(
  initial: IPrimeCloudSyncPersistAtomData,
  spaceId: string,
  isCurrent: () => boolean,
) {
  const {
    isCloudSyncEnabled,
    isCloudSyncEnabledKeyless,
    currentCloudSyncKeylessWalletId,
    hardwareCloudSyncKeySource,
  } = initial;
  if (!isCloudSyncEnabled && !isCloudSyncEnabledKeyless) return undefined;
  return {
    syncMode: isCloudSyncEnabled
      ? ECloudSyncMode.OnekeyId
      : ECloudSyncMode.Keyless,
    isCurrent: (value: IPrimeCloudSyncPersistAtomData) =>
      isCurrent() &&
      value.cloudSyncReconciliation?.spaceId === spaceId &&
      (isCloudSyncEnabled
        ? value.isCloudSyncEnabled
        : !value.isCloudSyncEnabled &&
          value.isCloudSyncEnabledKeyless === true &&
          value.currentCloudSyncKeylessWalletId ===
            currentCloudSyncKeylessWalletId &&
          value.hardwareCloudSyncKeySource?.credentialId ===
            hardwareCloudSyncKeySource?.credentialId &&
          value.hardwareCloudSyncKeySource?.derivationVersion ===
            hardwareCloudSyncKeySource?.derivationVersion),
  };
}

export async function runReconciliationApply({
  response,
  signal,
  isCurrent,
  latestItems,
  checkRequestItems,
  endpointChanged,
  credential,
  holds,
  spaceId,
  onWalletNameHistoryDeferred,
  service,
  walletCheckOrigin,
  readIssues,
  read,
  readWallets,
  onReceipt,
  onTiming,
}: {
  response: ICloudSyncCheckServerStatusResult;
  signal: AbortSignal;
  isCurrent: () => boolean;
  latestItems: IDBCloudSyncItem[];
  checkRequestItems: IDBCloudSyncItem[];
  endpointChanged: () => boolean;
  credential: ICloudSyncCredential;
  holds: Map<string, number>;
  spaceId: string;
  onWalletNameHistoryDeferred: NonNullable<
    Parameters<
      ServicePrimeCloudSync['saveServerSyncItemsToLocal']
    >[0]['onWalletNameHistoryDeferred']
  >;
  service: Pick<
    ServicePrimeCloudSync,
    | 'saveServerSyncItemsToLocal'
    | 'saveServerDeletedItemsToLocal'
    | 'getSyncManager'
  > &
    Partial<Pick<ServicePrimeCloudSync, 'replayReconciledItemsToScene'>>;
  walletCheckOrigin: () => string | undefined;
  readIssues: () => Promise<
    | { spaceId: string; issues: Readonly<Record<string, string>> }
    | null
    | undefined
  >;
  read: (ids: string[]) => Promise<(IDBCloudSyncItem | null | undefined)[]>;
  readWallets: () => Promise<{ wallets: IDBWallet[] }>;
  onReceipt: (
    receipt: Awaited<ReturnType<typeof readReconciliationApplyProgress>>,
  ) => void | Promise<void>;
  onTiming?: (timing: {
    dbWriteDurationMs?: number;
    sceneSyncDurationMs?: number;
  }) => void;
}) {
  const operationIsCurrent = () => isCurrent() && !signal.aborted;
  if (!isCurrent() || signal.aborted)
    throw new OneKeyLocalError('Cloud sync was cancelled');
  const { diff, updated, deleted } = response;
  const ids = Array.from(
    new Set([
      ...diff.map((item) => item.key),
      ...updated.map((item) => item.key),
      ...deleted,
    ]),
  );
  const before = new Map(latestItems.map((item) => [item.id, item]));
  const wire = [...diff, ...updated];
  const acknowledgedDeletes = new Set([
    ...deleted,
    ...wire.filter((item) => item.isDeleted).map((item) => item.key),
  ]);
  const tieState = prepareWalletTieState(
    wire,
    checkRequestItems,
    () => !endpointChanged() && operationIsCurrent(),
  );
  const useTwoStagePipeline = Boolean(service.replayReconciledItemsToScene);
  const stageForeignAccountsByWireId = new Map<string, IDBCloudSyncItem>();
  const stageCollisionCandidates: IDBCloudSyncItem[] = [];
  for (const serverItems of [diff, updated]) {
    if (!isCurrent() || signal.aborted)
      throw new OneKeyLocalError('Cloud sync was cancelled');
    if (serverItems.length)
      await service.saveServerSyncItemsToLocal({
        serverItems,
        // Stage 1: persist all ciphertexts to local sync store before scene replay.
        shouldSyncToScene: !useTwoStagePipeline,
        syncCredential: credential,
        serverPwdHash: response.pwdHash,
        isCurrent: operationIsCurrent,
        onWalletNameHistoryDeferred,
        tieState,
        tieOrigin: walletCheckOrigin(),
        onTiming,
        ...(useTwoStagePipeline
          ? {
              onHandoffDetected: ({
                foreignAccountsByWireId,
                collisionCandidates,
              }) => {
                for (const [key, value] of foreignAccountsByWireId) {
                  stageForeignAccountsByWireId.set(key, value);
                }
                stageCollisionCandidates.push(...collisionCandidates);
              },
            }
          : {}),
      });
  }
  if (!isCurrent() || signal.aborted)
    throw new OneKeyLocalError('Cloud sync was cancelled');
  addWalletHolds(holds, tieState.held);
  const bareDeletes = deleted.filter(
    (id) =>
      !tieState.checked.has(id) &&
      !tieState.held.has(id) &&
      !tieState.accepted.has(id),
  );
  if (bareDeletes.length)
    await service.saveServerDeletedItemsToLocal({
      deletedItemIds: bareDeletes,
      requestItems: checkRequestItems,
      shouldSyncToScene: !useTwoStagePipeline,
      syncCredential: credential,
      serverPwdHash: response.pwdHash,
      isCurrent: operationIsCurrent,
      tieState,
      onTiming,
    });
  // Stage 2: slice-yield async scene materialization after ciphertexts are durable.
  if (
    useTwoStagePipeline &&
    (ids.length || stageCollisionCandidates.length) &&
    isCurrent() &&
    !signal.aborted
  ) {
    await service.replayReconciledItemsToScene?.({
      ids,
      syncCredential: credential,
      isCurrent: operationIsCurrent,
      onWalletNameHistoryDeferred,
      tieState,
      ...(stageForeignAccountsByWireId.size
        ? { foreignAccountsByWireId: stageForeignAccountsByWireId }
        : {}),
      ...(stageCollisionCandidates.length
        ? { collisionCandidates: stageCollisionCandidates }
        : {}),
      onTiming,
    });
  }
  const accountIssues = await readIssues();
  const issues =
    accountIssues?.spaceId === spaceId ? accountIssues.issues : undefined;
  const receipt = await readReconciliationApplyProgress({
    ids,
    before,
    response,
    acknowledgedDeletes,
    operationIsCurrent,
    tieState,
    holds,
    spaceId,
    issues,
    opaqueAccountCredential:
      !endpointChanged() &&
      credential.keylessCredential?.source?.type === 'hardware' &&
      credential.keylessCredential.hardwareSession
        ? credential
        : undefined,
    removeOnDelete: (type) =>
      service.getSyncManager(type).removeSyncItemIfServerDeleted,
    read,
    readWallets,
  });
  await onReceipt(receipt);
  return receipt;
}

export async function readReconciliationFullSummary({
  signal,
  isCurrent,
  spaceId,
  read,
  onItems,
  knownAccountSyncKeys,
  getKnownAccountSyncKeys,
}: {
  signal: AbortSignal;
  isCurrent: () => boolean;
  spaceId: string;
  read: () => Promise<{ items: IDBCloudSyncItem[] }>;
  onItems: (items: IDBCloudSyncItem[]) => void;
  knownAccountSyncKeys?: ReadonlySet<string>;
  getKnownAccountSyncKeys?: () => ReadonlySet<string> | undefined;
}) {
  if (!isCurrent() || signal.aborted)
    throw new OneKeyLocalError('Cloud sync was cancelled');
  const all = await read();
  const resolvedKnownKeys = getKnownAccountSyncKeys?.() ?? knownAccountSyncKeys;
  // Exclude retired QrWallet records and legacy scattered v1/v2/v3 public
  // account snapshots (including unowned rows downloaded with empty rawKey)
  // from full check summaries; only wallet-accounts-v4 and watching/imported
  // Account items participate.
  const legacyScatteredPrefix = `${EPrimeCloudSyncDataType.Account} >> ${PUBLIC_ACCOUNT_SNAPSHOT_PREFIX}`;
  const items = all.items.filter((item) => {
    if (
      item.pwdHash !== spaceId ||
      item.pendingPublicAccountDeletionAt ||
      item.dataType === EPrimeCloudSyncDataType.QrWallet ||
      item.dataType === EPrimeCloudSyncDataType.IndexedAccount
    ) {
      return false;
    }
    if (item.dataType === EPrimeCloudSyncDataType.Account) {
      if (!item.isDeleted && !item.data) return false;
      if (
        item.rawKey?.startsWith(legacyScatteredPrefix) &&
        !item.rawKey.startsWith(WALLET_ACCOUNTS_V4_FULL_RAW_KEY_PREFIX)
      ) {
        return false;
      }
      if (
        !item.rawKey &&
        item.serverUploaded &&
        !item.localSceneUpdated &&
        resolvedKnownKeys &&
        !resolvedKnownKeys.has(item.id)
      ) {
        return false;
      }
    }
    return true;
  });
  onItems(items);
  return items.map((item) => ({
    key: item.id,
    dataTimestamp: item.dataTime,
    dataType: item.dataType,
  }));
}

export function planCrossSpaceDeletionUploads({
  response,
  spaceId,
  sources,
}: {
  response: ICloudSyncCheckServerStatusResult;
  spaceId: string;
  sources: ReadonlyMap<string, IDBCloudSyncItem>;
}) {
  const uploads = new Map<
    string,
    { source: IDBCloudSyncItem; outgoing: IDBCloudSyncItem }
  >();
  const blockedDownloads = new Set<string>();
  if (!sources.size || response.pwdHash !== spaceId) {
    return { uploads, blockedDownloads };
  }

  const wireItems = [...response.diff, ...response.updated];
  const reported = new Set([...response.deleted, ...response.obsoleted]);
  const duplicates = new Set<string>();
  for (const item of wireItems) {
    if (reported.has(item.key)) duplicates.add(item.key);
    reported.add(item.key);
  }
  for (const wire of wireItems) {
    const source = sources.get(wire.key);
    if (
      source &&
      isForeignCloudSyncDeletion(source, spaceId) &&
      !duplicates.has(wire.key) &&
      wire.dataType === source.dataType &&
      (wire.pwdHash || response.pwdHash) === spaceId &&
      (wire.isDeleted === true || (wire.isDeleted === false && !!wire.data)) &&
      isCloudSyncDeletionNewer(
        source.dataTime,
        cloudSyncUtils.normalizeDataTime(wire.dataTimestamp),
      )
    ) {
      if (!source.localSceneUpdated) {
        blockedDownloads.add(source.id);
      } else {
        uploads.set(source.id, {
          source,
          outgoing: {
            ...source,
            // Reuse the destination ciphertext for this record ID and type.
            // The deletion flag and version are wire fields.
            data: wire.data,
            rawData: '',
            dataTime: source.dataTime,
            pwdHash: spaceId,
            serverUploaded: false,
          },
        });
      }
    }
  }
  return { uploads, blockedDownloads };
}

export function planCrossSpaceLiveUploads({
  response,
  spaceId,
  sources,
}: {
  response: ICloudSyncCheckServerStatusResult;
  spaceId: string;
  sources: ReadonlyMap<string, IDBCloudSyncItem>;
}) {
  const uploads = new Map<
    string,
    {
      source: IDBCloudSyncItem;
      checkedDeletion?: ICloudSyncServerItem;
      dataTime?: number;
    }
  >();
  const withheldDownloads = new Set<string>();
  if (!sources.size || response.pwdHash !== spaceId) {
    return { uploads, withheldDownloads };
  }
  const records = new Map<string, ICloudSyncServerItem | null>();
  for (const item of [...response.diff, ...response.updated]) {
    records.set(item.key, records.has(item.key) ? null : item);
  }
  const deleted = new Set(response.deleted);
  const obsoleted = new Set(response.obsoleted);
  for (const [id, source] of sources) {
    const wire = records.get(id);
    if (deleted.has(id)) {
      // The probe omitted its timestamp. An ID-only reply cannot prove that
      // the server's delete is newer or authorize a restoration.
      withheldDownloads.add(id);
    } else if (obsoleted.has(id) && !records.has(id)) {
      uploads.set(id, { source });
    } else if (
      wire &&
      !obsoleted.has(id) &&
      wire.dataType === source.dataType &&
      (wire.pwdHash || response.pwdHash) === spaceId
    ) {
      const cloudTime = cloudSyncUtils.normalizeDataTime(wire.dataTimestamp);
      if (wire.isDeleted === true) {
        const localTime = source.dataTime;
        const deletionTime = wire.dataTimestamp;
        const hasLocalTime = isComparableCloudSyncDataTime(localTime);
        const hasDeletionTime = isComparableCloudSyncDataTime(deletionTime);
        if (!hasLocalTime || !hasDeletionTime) {
          withheldDownloads.add(id);
          if (
            hasLocalTime &&
            (deletionTime === undefined ||
              deletionTime === null ||
              deletionTime === 0) &&
            typeof wire.data === 'string'
          ) {
            uploads.set(id, {
              source,
              checkedDeletion: wire,
              dataTime: localTime,
            });
          }
        } else if (localTime >= deletionTime) {
          withheldDownloads.add(id);
          // Derive the retry value from the original live version, which
          // remains in its source space until a cloud version is received.
          const dataTime =
            localTime === deletionTime ? localTime + 1 : localTime;
          if (
            isComparableCloudSyncDataTime(dataTime) &&
            typeof wire.data === 'string'
          ) {
            uploads.set(id, { source, checkedDeletion: wire, dataTime });
          }
        }
      } else if (
        wire.isDeleted === false &&
        isComparableCloudSyncDataTime(source.dataTime) &&
        (!isComparableCloudSyncDataTime(cloudTime) ||
          source.dataTime > cloudTime)
      ) {
        withheldDownloads.add(id);
        uploads.set(id, { source });
      }
    }
  }
  return { uploads, withheldDownloads };
}

export async function runReconciliationObsoletedUpload({
  keys,
  response,
  signal,
  isCurrent,
  credential,
  spaceId,
  getLatestItems,
  readCheckedUploads,
  assertCredential,
  mutex,
  filter,
  mergeV4BeforeUpload,
  upload,
  onWithheld,
  onFailure,
  onDeferred,
}: Parameters<ICloudSyncReconciliationAdapter['uploadObsoleted']>[0] & {
  isCurrent: () => boolean;
  credential: ICloudSyncCredential;
  spaceId: string;
  getLatestItems: () => IDBCloudSyncItem[];
  readCheckedUploads: () => Promise<IDBCloudSyncItem[]>;
  assertCredential: () => Promise<void>;
  mutex: Pick<import('async-mutex').Semaphore, 'runExclusive'>;
  filter: (input: {
    items: IDBCloudSyncItem[];
    credential: ICloudSyncCredential;
    signal: AbortSignal;
    isCurrent: () => boolean;
    onTimeout: (items: IDBCloudSyncItem[]) => void;
    onReadFailure: (item: IDBCloudSyncItem) => void;
  }) => Promise<IDBCloudSyncItem[]>;
  mergeV4BeforeUpload?: (input: {
    items: IDBCloudSyncItem[];
    syncCredential: ICloudSyncCredential;
    signal: AbortSignal;
    isCurrent: () => boolean;
  }) => Promise<IDBCloudSyncItem[]>;
  upload: ServicePrimeCloudSync['_callApiUploadItems'];
  onWithheld: () => void;
  onFailure: (result: IManualCloudSyncResult | undefined) => void;
  onDeferred: (onlyDeferred: boolean) => void;
}) {
  if (!isCurrent() || signal.aborted)
    throw new OneKeyLocalError('Cloud sync was cancelled');
  await assertCredential();
  const keySet = new Set(keys);
  let skipped = 0;
  const deferredVerification = new Set<IDBCloudSyncItem>();
  const uploaded = await mutex.runExclusive(async () => {
    const crossSpace = await readCheckedUploads();
    if (!isCurrent() || signal.aborted)
      throw new OneKeyLocalError('Cloud sync was cancelled');
    const localItems = [...getLatestItems(), ...crossSpace].filter((item) =>
      keySet.has(item.id),
    );
    // Only the deployed legacy full compare has a one-pass completion
    // receipt. A bounded server needs its own pagination protocol for holds.
    const outgoing = response.reconciliation
      ? localItems
      : await filter({
          items: localItems,
          credential,
          signal,
          isCurrent,
          onTimeout: (items) => {
            for (const item of items) deferredVerification.add(item);
          },
          onReadFailure: (item) => {
            deferredVerification.add(item);
          },
        });
    const withheld = localItems.length - outgoing.length;
    skipped = withheld - deferredVerification.size;
    if (withheld > 0) onWithheld();
    if (withheld > 0 && !outgoing.length) return undefined;
    const finalOutgoing =
      outgoing.length && mergeV4BeforeUpload
        ? await mergeV4BeforeUpload({
            items: outgoing,
            syncCredential: credential,
            signal,
            isCurrent,
          })
        : outgoing;
    const mergeWithheld = outgoing.length - finalOutgoing.length;
    if (mergeWithheld > 0) {
      skipped += mergeWithheld;
      onWithheld();
      if (!finalOutgoing.length) return undefined;
    }
    try {
      return await upload({
        localItems: finalOutgoing,
        isFlush: false,
        lockItem: undefined,
        pwdHash: spaceId,
        setUndefinedTimeToNow: true,
        skipLastSyncTime: true,
        requestOptions: { signal, timeout: 30_000 },
      });
    } catch (error) {
      onFailure(classifyManualReconciliationTransport(error));
      throw error;
    }
  });
  const confirmed = (uploaded?.created ?? 0) + (uploaded?.updated ?? 0);
  const verificationDeferred = deferredVerification.size;
  onDeferred(
    verificationDeferred > 0 &&
      confirmed + skipped + verificationDeferred === keys.length,
  );
  return { uploaded: confirmed, skipped, verificationDeferred };
}

export function getReconciliationManualResult({
  result,
  hasLocalIssue,
  quietWalletRetry,
  transportFailure,
}: {
  result: ICloudSyncReconciliationResult;
  hasLocalIssue: boolean;
  quietWalletRetry: boolean;
  transportFailure?: IManualCloudSyncResult;
}): IManualCloudSyncResult {
  if (result.status === 'cancelled') return 'cancelled';
  if (result.status === 'complete')
    return hasLocalIssue ? 'local-deferred' : 'completed';
  if (quietWalletRetry) return 'local-deferred';
  if (transportFailure) return transportFailure;
  if (
    result.reason === 'invalid-response' ||
    result.reason === 'invalid-summary' ||
    result.reason === 'summary-budget'
  )
    return 'sync-blocked';
  return 'incomplete';
}
