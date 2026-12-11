import { Buffer } from 'buffer';

import { Mutex } from 'async-mutex';
import BigNumber from 'bignumber.js';
import { isFunction } from 'lodash';

import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import appStorageUtils from '@onekeyhq/shared/src/storage/appStorageUtils';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { isEarnSwapRecovery } from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import type { IEarnFinalizedTxRead } from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';
import { EARN_FUNDING_MAX_REPLACEMENTS } from '@onekeyhq/shared/types/earn/funding';
import type {
  IEarnDestinationRecovery,
  IEarnFundingChange,
  IEarnFundingOrder,
  IEarnFundingReceipt,
  IEarnFundingReplaceTx,
  IEarnFundingReplacement,
  IEarnFundingState,
} from '@onekeyhq/shared/types/earn/funding';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import {
  getEarnLegacyEntityKey,
  getEarnLegacyStorage,
  parseLegacySimpleDbEnvelope,
} from '../base/earnLegacyStorage';
import { withWebEntityLock } from '../base/SimpleDbEntityBase';
import { createTableStore } from '../tableStore/createTableStore';

import type { IEarnLegacyStorage } from '../base/earnLegacyStorage';
import type {
  ITableListOptions,
  ITableMutateBatchParams,
  ITableStore,
  ITableUpsertOptions,
} from '../tableStore/types';

export type IEarnFundingFinalizedTxReader = (params: {
  networkId: string;
  address: string;
  txId: string;
}) => Promise<IEarnFinalizedTxRead>;

type IFundingRecord = {
  attemptId: string;
  updatedAt?: number;
  group?: string;
  source?: IEarnFundingReceipt;
  state: IEarnFundingState;
  externalAcceptedTxId?: string;
  externalAcceptanceConflict?: true;
};
type IFundingRecords = Record<string, IFundingRecord>;

interface IEarnFundingRow {
  scope: string;
  groupId?: string;
  status: string;
  updatedAt: number;
  swapTxUuid?: string;
  destinationUuid?: string;
  sourceScope?: string;
  byteLength: number;
  recordJson: string;
}

const MAX_FUNDING_RECORDS = 256;
const MAX_FUNDING_BYTES = 8 * 1024 * 1024;
const FAILED_FUNDING_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_EVM_PRUNE_CHECKS_PER_CLAIM = 4;
const EVM_PRUNE_CHECK_TIMEOUT_MS = 5000;
const EARN_FUNDING_LOCK_KEY = getEarnLegacyEntityKey('earnFunding');

type IFundingUpdate =
  | IEarnFundingChange
  | { type: 'recoverSwap'; uuid: string; txId: string; sourceTxFailed?: true }
  | {
      type: 'recoverDestination';
      attemptId: string;
      source?: IEarnFundingReceipt;
      recovery: IEarnDestinationRecovery;
      txId: string;
    }
  | { type: 'nonce'; txId: string; nonce: number };

/**
 * Row-oriented table store for Earn in-flight funding & anti-double-spend
 * reservations (`earnFunding`):
 * - Native (`iOS` / `Android` `bg`): `@op-engineering/op-sqlite` (`mmap_size = 0`,
 *   bounded 4 MiB page cache, transactional row updates instead of 8 MB JSON
 *   whole-blob `parse`/`stringify` in `onekey-app-storage-v1`).
 * - Desktop / Web / Extension (`bg`): browser-native IndexedDB (`onekey-table-store-earn_funding-v1`),
 *   coordinated across tabs with `withWebEntityLock`.
 */
const earnFundingTableStore = createTableStore<IEarnFundingRow>({
  tableName: 'earn_funding',
  primaryKey: 'scope',
  columns: {
    scope: 'TEXT',
    groupId: 'TEXT',
    status: 'TEXT',
    updatedAt: 'INTEGER',
    swapTxUuid: 'TEXT',
    destinationUuid: 'TEXT',
    sourceScope: 'TEXT',
    byteLength: 'INTEGER',
    recordJson: 'TEXT',
  },
  indexes: [
    'groupId',
    'status',
    'updatedAt',
    'swapTxUuid',
    'destinationUuid',
    'sourceScope',
  ],
  defaultOrderBy: { column: 'updatedAt', direction: 'desc' },
});

function isValidAmount(amount: unknown, allowZero = false): amount is string {
  return (
    typeof amount === 'string' &&
    amount.length <= 128 &&
    /^\d+(\.\d+)?$/.test(amount) &&
    (allowZero || new BigNumber(amount).gt(0))
  );
}

function isValidId(id: unknown, maxLength = 256): id is string {
  return (
    typeof id === 'string' && id.trim().length > 0 && id.length <= maxLength
  );
}

function isValidReceipt(receipt: unknown): receipt is IEarnFundingReceipt {
  return Boolean(
    receipt &&
    typeof receipt === 'object' &&
    'scope' in receipt &&
    isValidId(receipt.scope, 2048) &&
    'txId' in receipt &&
    isValidId(receipt.txId),
  );
}

const MAX_ORDER_TAGS = 16;

function isValidNonce(nonce: unknown): nonce is number {
  return typeof nonce === 'number' && Number.isSafeInteger(nonce) && nonce >= 0;
}

function isValidReplacement(value: unknown): value is IEarnFundingReplacement {
  return Boolean(
    value &&
    typeof value === 'object' &&
    'txId' in value &&
    isValidId(value.txId) &&
    (!('cancel' in value) ||
      value.cancel === undefined ||
      value.cancel === true),
  );
}

function isValidFundingOrder(value: unknown): value is IEarnFundingOrder {
  if (
    !value ||
    typeof value !== 'object' ||
    !('orderId' in value) ||
    !isValidId(value.orderId)
  )
    return false;
  if (
    'label' in value &&
    value.label !== undefined &&
    !Object.values<unknown>(EEarnLabels).includes(value.label)
  )
    return false;
  if (
    'protocol' in value &&
    value.protocol !== undefined &&
    !isValidId(value.protocol)
  )
    return false;
  return (
    !('tags' in value) ||
    value.tags === undefined ||
    (Array.isArray(value.tags) &&
      value.tags.length <= MAX_ORDER_TAGS &&
      value.tags.every((tag: unknown) => isValidId(tag)))
  );
}

function isValidDestinationRecovery(
  value: unknown,
): value is IEarnDestinationRecovery {
  return Boolean(
    value &&
    typeof value === 'object' &&
    'uuid' in value &&
    isValidId(value.uuid) &&
    'accountId' in value &&
    isValidId(value.accountId) &&
    'networkId' in value &&
    isValidId(value.networkId) &&
    'accountAddress' in value &&
    isValidId(value.accountAddress) &&
    (!('order' in value) ||
      value.order === undefined ||
      isValidFundingOrder(value.order)),
  );
}

function isValidRecord(record: unknown): record is IFundingRecord {
  if (
    !record ||
    typeof record !== 'object' ||
    !('attemptId' in record) ||
    !isValidId(record.attemptId) ||
    !('state' in record) ||
    !record.state ||
    typeof record.state !== 'object'
  ) {
    return false;
  }
  const { state } = record;
  if (
    'updatedAt' in record &&
    record.updatedAt !== undefined &&
    (typeof record.updatedAt !== 'number' ||
      !Number.isSafeInteger(record.updatedAt) ||
      record.updatedAt < 0)
  )
    return false;
  if (
    'externalAcceptedTxId' in record &&
    record.externalAcceptedTxId !== undefined &&
    !isValidId(record.externalAcceptedTxId)
  )
    return false;
  if (
    'externalAcceptanceConflict' in record &&
    record.externalAcceptanceConflict !== undefined &&
    record.externalAcceptanceConflict !== true
  )
    return false;
  if (
    'group' in record &&
    record.group !== undefined &&
    !isValidId(record.group, 2048)
  )
    return false;
  if (
    'source' in record &&
    record.source !== undefined &&
    !isValidReceipt(record.source)
  )
    return false;
  if (
    'intentAmount' in state &&
    state.intentAmount !== undefined &&
    !isValidAmount(state.intentAmount)
  )
    return false;
  if (
    'positionBefore' in state &&
    state.positionBefore !== undefined &&
    !isValidAmount(state.positionBefore, true)
  )
    return false;
  if (
    'swapRecovery' in state &&
    state.swapRecovery !== undefined &&
    !isEarnSwapRecovery(state.swapRecovery)
  )
    return false;
  if (
    'swapTxUuid' in state &&
    state.swapTxUuid !== undefined &&
    !isValidId(state.swapTxUuid)
  )
    return false;
  if (
    'destinationRecovery' in state &&
    state.destinationRecovery !== undefined &&
    (!isValidDestinationRecovery(state.destinationRecovery) ||
      ('swapRecovery' in state && state.swapRecovery !== undefined) ||
      ('swapTxUuid' in state && state.swapTxUuid !== undefined))
  )
    return false;
  if (
    'replacements' in state &&
    state.replacements !== undefined &&
    (!Array.isArray(state.replacements) ||
      state.replacements.length > EARN_FUNDING_MAX_REPLACEMENTS ||
      !state.replacements.every(isValidReplacement))
  )
    return false;
  if (
    'nonce' in state &&
    state.nonce !== undefined &&
    !isValidNonce(state.nonce)
  )
    return false;
  if (!('status' in state)) return false;
  if (state.status === 'unknown') return true;
  if (!('txId' in state) || !isValidId(state.txId)) return false;
  if (
    'sourceTxFailed' in state &&
    state.sourceTxFailed !== true &&
    state.sourceTxFailed !== undefined
  )
    return false;
  return (
    state.status === 'submitted' ||
    (state.status === 'funded' &&
      'receivedAmount' in state &&
      isValidAmount(state.receivedAmount))
  );
}

function validateStoredRecordsMap(data: unknown): IFundingRecords {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    !Object.entries(data).every(
      ([scope, record]) => isValidId(scope, 2048) && isValidRecord(record),
    )
  ) {
    throw new OneKeyLocalError('Invalid stored Earn funding state');
  }
  return data as IFundingRecords;
}

function toEarnFundingRow(
  scope: string,
  record: IFundingRecord,
): IEarnFundingRow {
  if (!isValidId(scope, 2048) || !isValidRecord(record)) {
    throw new OneKeyLocalError('Invalid stored Earn funding state');
  }
  const recordJson = JSON.stringify(record);
  const entryByteLength =
    Buffer.byteLength(JSON.stringify(scope), 'utf8') +
    1 +
    Buffer.byteLength(recordJson, 'utf8');
  return {
    scope,
    ...(record.group !== undefined ? { groupId: record.group } : {}),
    status: record.state.status,
    updatedAt: record.updatedAt ?? 0,
    ...(record.state.swapTxUuid !== undefined
      ? { swapTxUuid: record.state.swapTxUuid }
      : {}),
    ...(record.state.destinationRecovery?.uuid !== undefined
      ? { destinationUuid: record.state.destinationRecovery.uuid }
      : {}),
    ...(record.source?.scope !== undefined
      ? { sourceScope: record.source.scope }
      : {}),
    byteLength: entryByteLength,
    recordJson,
  };
}

function fromEarnFundingRow(row: IEarnFundingRow): IFundingRecord {
  if (!isValidId(row.scope, 2048) || typeof row.recordJson !== 'string') {
    throw new OneKeyLocalError('Invalid stored Earn funding state');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.recordJson);
  } catch {
    throw new OneKeyLocalError(
      'simpledb: invalid persisted data (earnFunding)',
    );
  }
  if (!isValidRecord(parsed)) {
    throw new OneKeyLocalError('Invalid stored Earn funding state');
  }
  return parsed;
}

function computeTotalSerializedBytes(rows: readonly IEarnFundingRow[]): number {
  if (rows.length === 0) {
    return 2;
  }
  let sum = 2 + (rows.length - 1);
  for (const row of rows) {
    sum += row.byteLength;
  }
  return sum;
}

// A submitted record whose transaction (or one of its replacements) was
// replaced from History follows it to the new hash; a cancel stays a cancel
// when it is sped up (PR-30)
function applyReplacement(
  record: IFundingRecord,
  change: IEarnFundingReplaceTx,
): IFundingRecord {
  const { state } = record;
  if (state.status !== 'submitted' || state.sourceTxFailed) return record;
  const recordNetworkId =
    state.swapRecovery?.sender.networkId ??
    state.destinationRecovery?.networkId;
  if (recordNetworkId && recordNetworkId !== change.networkId) return record;
  const normalize = (value: string) =>
    networkUtils.isEvmNetwork({ networkId: change.networkId })
      ? value.toLowerCase()
      : value;
  const replacements = state.replacements ?? [];
  const candidates: IEarnFundingReplacement[] = [
    { txId: state.txId },
    ...replacements,
  ];
  const replaced = candidates.find(
    (item) => normalize(item.txId) === normalize(change.prevTxId),
  );
  if (
    !replaced ||
    candidates.some(
      (item) => normalize(item.txId) === normalize(change.nextTxId),
    ) ||
    replacements.length >= EARN_FUNDING_MAX_REPLACEMENTS
  )
    return record;
  const next: IEarnFundingReplacement =
    change.cancel || replaced.cancel
      ? { txId: change.nextTxId, cancel: true }
      : { txId: change.nextTxId };
  return {
    ...record,
    state: {
      ...state,
      replacements: [...replacements, next],
      ...(state.nonce === undefined && isValidNonce(change.nonce)
        ? { nonce: change.nonce }
        : {}),
    },
  };
}

function getFundingState(record: IFundingRecord | undefined) {
  if (!record) return null;
  return record.source
    ? { ...record.state, source: record.source }
    : record.state;
}

function applyChange(
  current: IFundingRecord | undefined,
  change: IFundingUpdate,
): IFundingRecord | undefined {
  if (change.type === 'claim') {
    if (
      current ||
      !isValidId(change.attemptId) ||
      (change.intentAmount !== undefined &&
        !isValidAmount(change.intentAmount)) ||
      (change.positionBefore !== undefined &&
        !isValidAmount(change.positionBefore, true)) ||
      (change.swapRecovery !== undefined &&
        !isEarnSwapRecovery(change.swapRecovery)) ||
      (change.swapTxUuid !== undefined && !isValidId(change.swapTxUuid)) ||
      (change.destinationRecovery !== undefined &&
        (!isValidDestinationRecovery(change.destinationRecovery) ||
          change.swapRecovery !== undefined ||
          change.swapTxUuid !== undefined))
    )
      return current;
    return {
      attemptId: change.attemptId,
      group: change.group,
      source: change.source,
      state: {
        status: 'unknown',
        intentAmount: change.intentAmount,
        positionBefore: change.positionBefore,
        ...(change.swapRecovery ? { swapRecovery: change.swapRecovery } : {}),
        ...(change.swapTxUuid ? { swapTxUuid: change.swapTxUuid } : {}),
        ...(change.destinationRecovery
          ? { destinationRecovery: change.destinationRecovery }
          : {}),
      },
    };
  }
  if (!current) return current;
  const { attemptId, state } = current;
  const {
    intentAmount,
    positionBefore,
    swapRecovery,
    swapTxUuid,
    destinationRecovery,
  } = state;
  const transactionNetworkId =
    swapRecovery?.sender.networkId ?? destinationRecovery?.networkId;
  const normalizeTxId = (value: string) =>
    transactionNetworkId &&
    networkUtils.isEvmNetwork({ networkId: transactionNetworkId })
      ? value.toLowerCase()
      : value;
  const sameTxId = (first: string, second: string) =>
    normalizeTxId(first) === normalizeTxId(second);
  if (change.type === 'submitted' || change.type === 'recoverSwap') {
    if (change.type === 'submitted' && attemptId !== change.attemptId)
      return current;
    if (
      change.type === 'recoverSwap' &&
      (!swapRecovery || swapTxUuid !== change.uuid)
    )
      return current;
    if (
      current.externalAcceptanceConflict ||
      (current.externalAcceptedTxId &&
        normalizeTxId(current.externalAcceptedTxId) !==
          normalizeTxId(change.txId))
    ) {
      if (state.status === 'funded') return current;
      return {
        ...current,
        externalAcceptanceConflict: true,
        state: {
          status: 'unknown',
          txIdConflict: true,
          intentAmount,
          positionBefore,
          ...(swapRecovery ? { swapRecovery } : {}),
          ...(swapTxUuid ? { swapTxUuid } : {}),
          ...(destinationRecovery ? { destinationRecovery } : {}),
        },
      };
    }
  }
  switch (change.type) {
    case 'recoverDestination':
      if (
        attemptId !== change.attemptId ||
        current.externalAcceptanceConflict ||
        (current.externalAcceptedTxId &&
          (networkUtils.isEvmNetwork({ networkId: change.recovery.networkId })
            ? current.externalAcceptedTxId.toLowerCase() !==
              change.txId.toLowerCase()
            : current.externalAcceptedTxId !== change.txId)) ||
        state.status !== 'unknown' ||
        state.txIdConflict ||
        Boolean(current.source) !== Boolean(change.source) ||
        (current.source &&
          change.source &&
          (current.source.scope !== change.source.scope ||
            current.source.txId !== change.source.txId)) ||
        !destinationRecovery ||
        destinationRecovery.uuid !== change.recovery.uuid ||
        destinationRecovery.accountId !== change.recovery.accountId ||
        destinationRecovery.networkId !== change.recovery.networkId ||
        destinationRecovery.accountAddress !== change.recovery.accountAddress ||
        !isValidId(change.txId)
      )
        return current;
      return {
        ...current,
        state: {
          status: 'submitted',
          txId: change.txId,
          intentAmount,
          positionBefore,
          destinationRecovery,
        },
      };
    case 'recoverSwap':
      if (
        !swapRecovery ||
        !isValidId(change.uuid) ||
        swapTxUuid !== change.uuid ||
        !isValidId(change.txId)
      )
        return current;
      if (state.status === 'submitted') {
        if (
          !sameTxId(state.txId, change.txId) ||
          !change.sourceTxFailed ||
          state.sourceTxFailed
        )
          return current;
        return { ...current, state: { ...state, sourceTxFailed: true } };
      }
      if (state.status !== 'unknown' || state.txIdConflict) return current;
      return {
        ...current,
        state: {
          status: 'submitted',
          txId: change.txId,
          intentAmount,
          positionBefore,
          swapRecovery,
          swapTxUuid,
          ...(change.sourceTxFailed ? { sourceTxFailed: true as const } : {}),
        },
      };
    case 'submitted':
      if (attemptId !== change.attemptId || !isValidId(change.txId))
        return current;
      if (state.status === 'unknown') {
        return state.txIdConflict
          ? current
          : {
              ...current,
              state: {
                status: 'submitted',
                txId: change.txId,
                intentAmount,
                positionBefore,
                ...(swapRecovery ? { swapRecovery } : {}),
                ...(swapTxUuid ? { swapTxUuid } : {}),
                ...(destinationRecovery ? { destinationRecovery } : {}),
                ...(isValidNonce(change.nonce) ? { nonce: change.nonce } : {}),
              },
            };
      }
      if (sameTxId(state.txId, change.txId))
        return state.status === 'submitted' &&
          state.nonce === undefined &&
          isValidNonce(change.nonce)
          ? { ...current, state: { ...state, nonce: change.nonce } }
          : current;
      return {
        ...current,
        state: {
          status: 'unknown',
          txIdConflict: true,
          intentAmount,
          positionBefore,
          ...(swapRecovery ? { swapRecovery } : {}),
          ...(swapTxUuid ? { swapTxUuid } : {}),
          ...(destinationRecovery ? { destinationRecovery } : {}),
        },
      };
    case 'nonce':
      return state.status === 'submitted' &&
        state.nonce === undefined &&
        isValidNonce(change.nonce) &&
        sameTxId(state.txId, change.txId)
        ? { ...current, state: { ...state, nonce: change.nonce } }
        : current;
    case 'settled':
      if (
        state.status !== 'submitted' ||
        state.sourceTxFailed ||
        // The original or a speed-up that ran; a cancel moves no funds
        (!sameTxId(state.txId, change.txId) &&
          !state.replacements?.some(
            (item) => !item.cancel && sameTxId(item.txId, change.txId),
          )) ||
        !isValidAmount(change.receivedAmount)
      )
        return current;
      return {
        ...current,
        state: {
          status: 'funded',
          txId: change.txId,
          intentAmount,
          positionBefore,
          receivedAmount: change.receivedAmount,
          // A recovered deposit's order is reported with the hash that ran
          ...(destinationRecovery ? { destinationRecovery } : {}),
        },
      };
    case 'cancelled':
      return attemptId === change.attemptId &&
        state.status === 'unknown' &&
        !state.txIdConflict &&
        !current.externalAcceptedTxId &&
        !current.externalAcceptanceConflict
        ? undefined
        : current;
    case 'clear':
      return state.status === change.status && state.txId === change.txId
        ? undefined
        : current;
    case 'complete':
      if (
        current.source &&
        state.status === 'funded' &&
        state.txId === change.txId
      ) {
        return change.keepDestination
          ? { ...current, source: undefined }
          : undefined;
      }
      return current;
    default:
      throw new OneKeyLocalError('Invalid Earn funding change');
  }
}

function getEvmPruneVerificationTarget(record: IFundingRecord):
  | {
      networkId: string;
      address: string;
      txId: string;
      hasReplacements: boolean;
    }
  | undefined {
  if (record.state.status !== 'submitted') {
    return undefined;
  }
  const sender = record.state.swapRecovery?.sender;
  const dest = record.state.destinationRecovery;
  const networkId = sender?.networkId ?? dest?.networkId;
  const address = sender?.address ?? dest?.accountAddress;
  if (!networkId || !networkUtils.isEvmNetwork({ networkId })) {
    return undefined;
  }
  return {
    networkId,
    address: address ?? '',
    txId: record.state.txId,
    hasReplacements: Boolean(record.state.replacements?.length),
  };
}

async function readFinalizedEvmTxBounded(
  reader: IEarnFundingFinalizedTxReader,
  params: { networkId: string; address: string; txId: string },
): Promise<IEarnFinalizedTxRead> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<IEarnFinalizedTxRead>((resolve) => {
      timer = setTimeout(
        () => resolve('unreadable'),
        EVM_PRUNE_CHECK_TIMEOUT_MS,
      );
    });
    return await Promise.race([reader(params), timeoutPromise]);
  } catch {
    return 'unreadable';
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * On browser Web (`platformEnv.isWeb`), healthy tabs running an earlier release
 * stay open on the manual update banner and continue checking
 * `simple_db_v5:earnFunding` under the shared `'onekey:simpledb:v5:earnFunding'`
 * Web Lock. Keep that IndexedDB key (`$webStorageSimpleDB`) authoritative on Web
 * so old and refreshed tabs always observe the same active funding reservations.
 */
function createWebLegacyFundingTableStore(
  resolveStorage: () => IEarnLegacyStorage,
): ITableStore<IEarnFundingRow> {
  const readValidatedRecords = async (): Promise<IFundingRecords> => {
    const raw = await resolveStorage().getItem(EARN_FUNDING_LOCK_KEY);
    if (raw === null || raw === undefined) {
      return {};
    }
    const parsed = parseLegacySimpleDbEnvelope<unknown>(raw, {
      entityName: 'earnFunding',
      strict: true,
    });
    return validateStoredRecordsMap(parsed);
  };

  const writeValidatedRecords = async (
    nextRecords: IFundingRecords,
  ): Promise<boolean> => {
    if (resetUtils.isSnapshotWriteSuspended()) {
      return false;
    }
    const validated = validateStoredRecordsMap(nextRecords);
    const storage = resolveStorage();
    if (!storage.setItem) {
      throw new OneKeyLocalError(
        'Earn funding storage does not support writes',
      );
    }
    const savedData = {
      data: validated,
      updatedAt: Date.now(),
    };
    await storage.setItem(
      EARN_FUNDING_LOCK_KEY,
      appStorageUtils.canSaveAsObject() ? savedData : JSON.stringify(savedData),
    );
    return true;
  };

  const toSortedRows = (records: IFundingRecords): IEarnFundingRow[] =>
    Object.entries(records)
      .map(([scope, record]) => toEarnFundingRow(scope, record))
      .toSorted((first, second) => second.updatedAt - first.updatedAt);

  return {
    async getById(id: string | number): Promise<IEarnFundingRow | undefined> {
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          const key = String(id);
          const records = await readValidatedRecords();
          return Object.hasOwn(records, key)
            ? toEarnFundingRow(key, records[key])
            : undefined;
        },
        onBlocked: () => undefined,
      });
    },

    async getByColumn(
      column: keyof IEarnFundingRow & string,
      value: string | number,
    ): Promise<IEarnFundingRow[]> {
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          const rows = toSortedRows(await readValidatedRecords());
          return rows.filter((row) => row[column] === value);
        },
        onBlocked: () => [],
      });
    },

    async list(
      options?: ITableListOptions<IEarnFundingRow>,
    ): Promise<IEarnFundingRow[]> {
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          const rows = toSortedRows(await readValidatedRecords());
          const offset = Math.max(0, options?.offset ?? 0);
          const limit = options?.limit;
          if (limit !== undefined) {
            return rows.slice(offset, offset + Math.max(0, limit));
          }
          return offset > 0 ? rows.slice(offset) : rows;
        },
        onBlocked: () => [],
      });
    },

    async count(): Promise<number> {
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => Object.keys(await readValidatedRecords()).length,
        onBlocked: () => 0,
      });
    },

    async mutateBatch({
      rows = [],
      deleteIds = [],
      conflictKey,
    }: ITableMutateBatchParams<IEarnFundingRow>): Promise<boolean> {
      if (rows.length > 0 && resetUtils.isSnapshotWriteSuspended()) {
        return false;
      }
      if (rows.length === 0 && deleteIds.length === 0) {
        return true;
      }
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          if (rows.length > 0 && resetUtils.isSnapshotWriteSuspended()) {
            return false;
          }
          const current = await readValidatedRecords();
          const nextRecords: IFundingRecords = { ...current };
          for (const id of deleteIds) {
            delete nextRecords[String(id)];
          }
          for (const row of rows) {
            if (conflictKey && conflictKey !== 'scope') {
              const conflictVal = row[conflictKey];
              if (conflictVal !== undefined && conflictVal !== null) {
                for (const [existingScope, existingRecord] of Object.entries(
                  nextRecords,
                )) {
                  if (existingScope !== row.scope) {
                    const existingRow = toEarnFundingRow(
                      existingScope,
                      existingRecord,
                    );
                    if (existingRow[conflictKey] === conflictVal) {
                      delete nextRecords[existingScope];
                    }
                  }
                }
              }
            }
            nextRecords[row.scope] = fromEarnFundingRow(row);
          }
          return writeValidatedRecords(nextRecords);
        },
        onBlocked: () => false,
      });
    },

    async upsertMany(
      rows: readonly IEarnFundingRow[],
      options?: ITableUpsertOptions<IEarnFundingRow>,
    ): Promise<void> {
      await this.mutateBatch({ rows, conflictKey: options?.conflictKey });
    },

    async replaceAll(rows: readonly IEarnFundingRow[]): Promise<void> {
      if (rows.length > 0 && resetUtils.isSnapshotWriteSuspended()) {
        return;
      }
      const environment = await travelModeManager.getRuntimeEnvironment();
      await environment.persistence.run({
        operation: async () => {
          const nextRecords: IFundingRecords = {};
          for (const row of rows) {
            nextRecords[row.scope] = fromEarnFundingRow(row);
          }
          await writeValidatedRecords(nextRecords);
        },
        onBlocked: () => undefined,
      });
    },

    async deleteById(id: string | number): Promise<void> {
      await this.mutateBatch({ deleteIds: [id] });
    },

    async clear(): Promise<void> {
      const environment = await travelModeManager.getRuntimeEnvironment();
      await environment.persistence.run({
        operation: async () => {
          await resolveStorage().removeItem(EARN_FUNDING_LOCK_KEY);
        },
        onBlocked: () => undefined,
      });
    },
  };
}

export class SimpleDbEntityEarnFunding {
  private readonly mutex = new Mutex();

  private readonly store: ITableStore<IEarnFundingRow>;

  private readonly legacyStorage?: IEarnLegacyStorage;

  private readonly readFinalizedEvmTx?: IEarnFundingFinalizedTxReader;

  private readonly useWebLegacyAuthority: boolean;

  private legacyMigrated = false;

  constructor(options?: {
    store?: ITableStore<IEarnFundingRow>;
    legacyStorage?: IEarnLegacyStorage;
    readFinalizedEvmTx?: IEarnFundingFinalizedTxReader;
  }) {
    this.legacyStorage = options?.legacyStorage;
    this.readFinalizedEvmTx = options?.readFinalizedEvmTx;
    this.useWebLegacyAuthority = Boolean(platformEnv.isWeb && !options?.store);
    this.store =
      options?.store ??
      (this.useWebLegacyAuthority
        ? createWebLegacyFundingTableStore(() =>
            getEarnLegacyStorage(this.legacyStorage),
          )
        : earnFundingTableStore);
  }

  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    return withWebEntityLock(EARN_FUNDING_LOCK_KEY, () =>
      this.mutex.runExclusive(fn),
    );
  }

  protected async commitRows(
    params: ITableMutateBatchParams<IEarnFundingRow>,
  ): Promise<boolean> {
    return this.store.mutateBatch(params);
  }

  private async ensureLegacyMigratedLocked(): Promise<void> {
    if (this.legacyMigrated || this.useWebLegacyAuthority) {
      this.legacyMigrated = true;
      return;
    }
    const environment = await travelModeManager.getRuntimeEnvironment();
    await environment.persistence.run({
      operation: async () => {
        if (this.legacyMigrated) {
          return;
        }
        const legacyStorage = getEarnLegacyStorage(this.legacyStorage);
        const legacyRaw = await legacyStorage.getItem(EARN_FUNDING_LOCK_KEY);
        if (legacyRaw === null || legacyRaw === undefined) {
          this.legacyMigrated = true;
          return;
        }

        const parsed = parseLegacySimpleDbEnvelope<unknown>(legacyRaw, {
          entityName: 'earnFunding',
          strict: true,
        });
        const validatedRecords = validateStoredRecordsMap(parsed);
        const legacyRows = Object.entries(validatedRecords).map(
          ([scope, record]) => toEarnFundingRow(scope, record),
        );

        if (legacyRows.length > 0) {
          const existingRows = await this.store.list();
          const existingScopes = new Set(existingRows.map((row) => row.scope));
          const rowsToImport = legacyRows.filter(
            (row) => !existingScopes.has(row.scope),
          );
          if (rowsToImport.length > 0) {
            const committed = await this.commitRows({ rows: rowsToImport });
            if (!committed) {
              throw new OneKeyLocalError(
                'Earn funding migration write was blocked',
              );
            }
          }
          const expectedMinCount = existingScopes.size + rowsToImport.length;
          const actualCount = await this.store.count();
          if (actualCount < expectedMinCount) {
            throw new OneKeyLocalError(
              'Earn funding migration row count verification failed',
            );
          }
        }

        await legacyStorage.removeItem(EARN_FUNDING_LOCK_KEY);
        this.legacyMigrated = true;
      },
      onBlocked: () => undefined,
    });
  }

  private async isReceiptClaimedLocked(
    receipt: IEarnFundingReceipt,
  ): Promise<boolean> {
    const claimants = await this.store.getByColumn(
      'sourceScope',
      receipt.scope,
    );
    return claimants.some((row) => {
      const record = fromEarnFundingRow(row);
      return (
        record.source?.scope === receipt.scope &&
        record.source.txId === receipt.txId
      );
    });
  }

  private async countMatchingRecoveryUuidLocked(uuid: string): Promise<number> {
    const [destRows, swapRows] = await Promise.all([
      this.store.getByColumn('destinationUuid', uuid),
      this.store.getByColumn('swapTxUuid', uuid),
    ]);
    const matchedScopes = new Set<string>();
    for (const row of [...destRows, ...swapRows]) {
      const record = fromEarnFundingRow(row);
      if (
        record.state.destinationRecovery?.uuid === uuid ||
        record.state.swapTxUuid === uuid
      ) {
        matchedScopes.add(row.scope);
      }
    }
    return matchedScopes.size;
  }

  @backgroundMethod()
  async getRawData(): Promise<IFundingRecords | null> {
    return this.runSerialized(async () => {
      await this.ensureLegacyMigratedLocked();
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          const rows = await this.store.list();
          if (rows.length === 0) {
            return null;
          }
          const records: IFundingRecords = {};
          for (const row of rows) {
            records[row.scope] = fromEarnFundingRow(row);
          }
          return records;
        },
        onBlocked: () => null,
      });
    });
  }

  @backgroundMethod()
  async setRawData(
    dataOrBuilder:
      | IFundingRecords
      | ((
          rawData: IFundingRecords | null | undefined,
        ) => IFundingRecords | Promise<IFundingRecords>),
  ): Promise<IFundingRecords | undefined> {
    return this.runSerialized(async () => {
      await this.ensureLegacyMigratedLocked();
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          let current: IFundingRecords | null | undefined;
          if (isFunction(dataOrBuilder)) {
            const currentRows = await this.store.list();
            if (currentRows.length > 0) {
              const map: IFundingRecords = {};
              for (const row of currentRows) {
                map[row.scope] = fromEarnFundingRow(row);
              }
              current = map;
            } else {
              current = null;
            }
          }
          const next = isFunction(dataOrBuilder)
            ? await dataOrBuilder(current)
            : dataOrBuilder;
          const validated = validateStoredRecordsMap(next);
          const rows = Object.entries(validated).map(([scope, record]) =>
            toEarnFundingRow(scope, record),
          );
          await this.store.replaceAll(rows);
          return validated;
        },
        onBlocked: () => undefined,
      });
    });
  }

  @backgroundMethod()
  async clearRawData(): Promise<void> {
    await this.runSerialized(async () => {
      await this.store.clear();
      const environment = await travelModeManager.getRuntimeEnvironment();
      await environment.persistence.run({
        operation: async () => {
          this.legacyMigrated = true;
          try {
            await getEarnLegacyStorage(this.legacyStorage).removeItem(
              EARN_FUNDING_LOCK_KEY,
            );
          } catch {
            // Ignore cleanup failure for absent legacy key.
          }
        },
        onBlocked: () => undefined,
      });
    });
  }

  async getFunding(scope: string) {
    if (!isValidId(scope, 2048)) return null;
    return this.runSerialized(async () => {
      await this.ensureLegacyMigratedLocked();
      const row = await this.store.getById(scope);
      return getFundingState(row ? fromEarnFundingRow(row) : undefined);
    });
  }

  // What holds a group, read only: a claim that starts the group fails while
  // any of these exists, so a window can show them before its press
  async getGroupFunding(group: string) {
    if (!isValidId(group, 2048)) return [];
    return this.runSerialized(async () => {
      await this.ensureLegacyMigratedLocked();
      const rows = await this.store.getByColumn('groupId', group);
      return rows.flatMap((row) => {
        const record = fromEarnFundingRow(row);
        const funding = record.group === group ? getFundingState(record) : null;
        return funding ? [{ scope: row.scope, funding }] : [];
      });
    });
  }

  async getDestinationRecoveryCandidate(scope: string) {
    if (!isValidId(scope, 2048)) return undefined;
    return this.runSerialized(async () => {
      await this.ensureLegacyMigratedLocked();
      const row = await this.store.getById(scope);
      if (!row) return undefined;
      const record = fromEarnFundingRow(row);
      const recovery = record.state.destinationRecovery;
      if (
        record.state.status !== 'unknown' ||
        record.state.txIdConflict ||
        !recovery ||
        (await this.countMatchingRecoveryUuidLocked(recovery.uuid)) !== 1
      ) {
        return undefined;
      }
      return { attemptId: record.attemptId, source: record.source, recovery };
    });
  }

  // Returns the scopes whose records changed
  async recordReplacement(change: IEarnFundingReplaceTx) {
    if (platformEnv.isWeb && !globalThis.navigator?.locks) {
      throw new OneKeyLocalError(
        'Earn funding requires cross-tab storage locking',
      );
    }
    if (
      !isValidId(change.networkId) ||
      !isValidId(change.prevTxId) ||
      !isValidId(change.nextTxId) ||
      (change.nonce !== undefined && !isValidNonce(change.nonce))
    ) {
      throw new OneKeyLocalError('Invalid Earn funding replacement');
    }
    return this.runSerialized(async () => {
      await this.ensureLegacyMigratedLocked();
      const submittedRows = await this.store.getByColumn('status', 'submitted');
      const now = Date.now();
      const changedScopes: string[] = [];
      const rowsToWrite: IEarnFundingRow[] = [];

      for (const row of submittedRows) {
        const record = fromEarnFundingRow(row);
        const next = applyReplacement(record, change);
        if (next !== record) {
          rowsToWrite.push(
            toEarnFundingRow(row.scope, { ...next, updatedAt: now }),
          );
          changedScopes.push(row.scope);
        }
      }

      if (rowsToWrite.length === 0) {
        return [];
      }
      const committed = await this.commitRows({ rows: rowsToWrite });
      return committed ? changedScopes : [];
    });
  }

  async recoverDestinationFunding(
    scope: string,
    candidate: {
      attemptId: string;
      source?: IEarnFundingReceipt;
      recovery: IEarnDestinationRecovery;
    },
    txId: string,
  ) {
    return this.changeFundingInternal(scope, {
      type: 'recoverDestination',
      ...candidate,
      txId,
    });
  }

  private async matchingExternalSwapLocked(params: {
    uuid: string;
    accountId: string;
    networkId: string;
    senderAddress: string;
  }): Promise<[string, IFundingRecord] | undefined> {
    const candidateRows = await this.store.getByColumn(
      'swapTxUuid',
      params.uuid,
    );
    const matches: Array<[string, IFundingRecord]> = [];
    for (const row of candidateRows) {
      const record = fromEarnFundingRow(row);
      if (
        (record.state.status === 'unknown' ||
          record.state.status === 'submitted') &&
        record.state.swapTxUuid === params.uuid
      ) {
        matches.push([row.scope, record]);
      }
    }
    if (matches.length !== 1) return undefined;
    const match = matches[0];
    const recovery = match[1].state.swapRecovery;
    if (
      !recovery ||
      recovery.sender.accountId !== params.accountId ||
      recovery.sender.networkId !== params.networkId ||
      !params.senderAddress
    ) {
      return undefined;
    }
    const normalize = (value: string) =>
      networkUtils.isEvmNetwork({ networkId: params.networkId })
        ? value.toLowerCase()
        : value;
    return normalize(recovery.sender.address) ===
      normalize(params.senderAddress)
      ? match
      : undefined;
  }

  async getExternalSwapAcceptance(params: {
    uuid: string;
    accountId: string;
    networkId: string;
    senderAddress: string;
  }) {
    if (platformEnv.isWeb && !globalThis.navigator?.locks) return undefined;
    if (!isValidId(params.uuid)) return undefined;
    return this.runSerialized(async () => {
      await this.ensureLegacyMigratedLocked();
      const match = await this.matchingExternalSwapLocked(params);
      if (
        !match ||
        match[1].externalAcceptanceConflict ||
        !match[1].externalAcceptedTxId ||
        (match[1].state.status === 'unknown' && match[1].state.txIdConflict)
      ) {
        return undefined;
      }
      const record = match[1];
      const txid = record.externalAcceptedTxId;
      if (!txid) return undefined;
      if (record.state.status === 'submitted') {
        const normalize = (value: string) =>
          networkUtils.isEvmNetwork({ networkId: params.networkId })
            ? value.toLowerCase()
            : value;
        if (normalize(record.state.txId) !== normalize(txid)) return undefined;
      }
      return {
        txid,
        attemptId: record.attemptId,
        scope: match[0],
      };
    });
  }

  async recordExternalSwapAcceptance(params: {
    uuid: string;
    accountId: string;
    networkId: string;
    senderAddress: string;
    txid: string;
  }) {
    if (platformEnv.isWeb && !globalThis.navigator?.locks) {
      throw new OneKeyLocalError(
        'Earn funding requires cross-tab storage locking',
      );
    }
    if (
      !isValidId(params.uuid) ||
      !isValidId(params.txid) ||
      !params.accountId ||
      !params.networkId ||
      !params.senderAddress
    ) {
      return { recorded: false, changedScope: undefined };
    }
    const { txid } = params;
    return this.runSerialized(async () => {
      await this.ensureLegacyMigratedLocked();
      const match = await this.matchingExternalSwapLocked(params);
      if (!match) {
        return { recorded: false, changedScope: undefined };
      }
      const [scope, record] = match;
      if (record.state.status === 'unknown' && record.state.txIdConflict) {
        return { recorded: false, changedScope: undefined };
      }
      const normalize = (value: string) =>
        networkUtils.isEvmNetwork({ networkId: params.networkId })
          ? value.toLowerCase()
          : value;
      const conflict =
        record.externalAcceptanceConflict ||
        (record.externalAcceptedTxId &&
          normalize(record.externalAcceptedTxId) !== normalize(txid)) ||
        (record.state.status === 'submitted' &&
          normalize(record.state.txId) !== normalize(txid));

      if (conflict) {
        const nextRecord: IFundingRecord = {
          ...record,
          state: {
            status: 'unknown' as const,
            txIdConflict: true as const,
            intentAmount: record.state.intentAmount,
            positionBefore: record.state.positionBefore,
            swapRecovery: record.state.swapRecovery,
            swapTxUuid: record.state.swapTxUuid,
          },
          externalAcceptanceConflict: true as const,
        };
        const committed = await this.commitRows({
          rows: [toEarnFundingRow(scope, nextRecord)],
        });
        return {
          recorded: false,
          changedScope: committed ? scope : undefined,
        };
      }

      const nextRecord: IFundingRecord = {
        ...record,
        externalAcceptedTxId: record.externalAcceptedTxId ?? txid,
      };
      const committed = await this.commitRows({
        rows: [toEarnFundingRow(scope, nextRecord)],
      });
      return {
        recorded: committed,
        changedScope: undefined,
      };
    });
  }

  async changeFunding(scope: string, change: IEarnFundingChange) {
    if (
      !change ||
      ![
        'claim',
        'submitted',
        'settled',
        'cancelled',
        'clear',
        'complete',
      ].includes(change.type)
    ) {
      throw new OneKeyLocalError('Invalid Earn funding change');
    }
    return this.changeFundingInternal(scope, change);
  }

  // The nonce History holds for a submitted transaction whose record has
  // none (PR-30)
  async recordNonce(scope: string, txId: string, nonce: number) {
    return this.changeFundingInternal(scope, { type: 'nonce', txId, nonce });
  }

  async recoverSwapFunding(
    scope: string,
    uuid: string,
    txId: string,
    sourceTxFailed?: true,
  ) {
    return this.changeFundingInternal(scope, {
      type: 'recoverSwap',
      uuid,
      txId,
      sourceTxFailed,
    });
  }

  private async changeFundingInternal(scope: string, change: IFundingUpdate) {
    if (platformEnv.isWeb && !globalThis.navigator?.locks) {
      throw new OneKeyLocalError(
        'Earn funding requires cross-tab storage locking',
      );
    }
    if (!isValidId(scope, 2048) || !change || typeof change !== 'object') {
      throw new OneKeyLocalError('Invalid Earn funding scope or change');
    }

    return this.runSerialized(async () => {
      await this.ensureLegacyMigratedLocked();
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          const now = Date.now();
          const pruneRows = new Map<string, IEarnFundingRow>();
          const pruneDeleteScopes = new Set<string>();

          if (change.type === 'claim') {
            const submittedRows = await this.store.getByColumn(
              'status',
              'submitted',
            );
            const evmPruneCandidates: Array<{
              scope: string;
              networkId: string;
              address: string;
              txId: string;
            }> = [];
            for (const row of submittedRows) {
              const record = fromEarnFundingRow(row);
              if (
                record.state.status === 'submitted' &&
                record.state.sourceTxFailed &&
                !record.source &&
                !record.externalAcceptanceConflict
              ) {
                if (record.updatedAt === undefined) {
                  pruneRows.set(
                    row.scope,
                    toEarnFundingRow(row.scope, { ...record, updatedAt: now }),
                  );
                } else if (now - record.updatedAt >= FAILED_FUNDING_TTL_MS) {
                  const evmTarget = getEvmPruneVerificationTarget(record);
                  if (!evmTarget) {
                    pruneDeleteScopes.add(row.scope);
                  } else if (
                    !evmTarget.hasReplacements &&
                    this.readFinalizedEvmTx
                  ) {
                    evmPruneCandidates.push({
                      scope: row.scope,
                      networkId: evmTarget.networkId,
                      address: evmTarget.address,
                      txId: evmTarget.txId,
                    });
                  }
                }
              }
            }
            if (evmPruneCandidates.length > 0 && this.readFinalizedEvmTx) {
              const reader = this.readFinalizedEvmTx;
              const prioritized = evmPruneCandidates
                .toSorted((first, second) => {
                  if (first.scope === scope) return -1;
                  if (second.scope === scope) return 1;
                  return 0;
                })
                .slice(0, MAX_EVM_PRUNE_CHECKS_PER_CLAIM);
              const outcomes = await Promise.all(
                prioritized.map(async (candidate) => ({
                  scope: candidate.scope,
                  outcome: await readFinalizedEvmTxBounded(reader, {
                    networkId: candidate.networkId,
                    address: candidate.address,
                    txId: candidate.txId,
                  }),
                })),
              );
              for (const item of outcomes) {
                if (item.outcome === 'reverted') {
                  pruneDeleteScopes.add(item.scope);
                }
              }
            }
          }

          const readEffectiveRecord = async (
            targetScope: string,
          ): Promise<IFundingRecord | undefined> => {
            if (pruneDeleteScopes.has(targetScope)) {
              return undefined;
            }
            const pendingRow = pruneRows.get(targetScope);
            if (pendingRow) {
              return fromEarnFundingRow(pendingRow);
            }
            const stored = await this.store.getById(targetScope);
            return stored ? fromEarnFundingRow(stored) : undefined;
          };

          const commitPruneOnlyAndReturn = async () => {
            if (pruneRows.size > 0 || pruneDeleteScopes.size > 0) {
              await this.commitRows({
                rows: [...pruneRows.values()],
                deleteIds: [...pruneDeleteScopes],
              });
            }
            const current = await readEffectiveRecord(scope);
            return {
              applied: false,
              funding: getFundingState(current),
              consumedScope: undefined,
            };
          };

          const previous = await readEffectiveRecord(scope);

          if (change.type === 'recoverDestination') {
            const sourceRecord = change.source
              ? await readEffectiveRecord(change.source.scope)
              : undefined;
            const sourceState = sourceRecord?.state;
            if (
              (change.source &&
                (sourceState?.status !== 'funded' ||
                  sourceState.txId !== change.source.txId)) ||
              (await this.countMatchingRecoveryUuidLocked(
                change.recovery.uuid,
              )) !== 1
            ) {
              return {
                applied: false,
                funding: getFundingState(previous),
                consumedScope: undefined,
              };
            }
          }

          if (change.type === 'claim' && change.group !== undefined) {
            if (!isValidId(change.group, 2048)) {
              return commitPruneOnlyAndReturn();
            }
            const groupRows = await this.store.getByColumn(
              'groupId',
              change.group,
            );
            const hasBlockingGroupMember = groupRows.some((row) => {
              if (pruneDeleteScopes.has(row.scope)) return false;
              const effectiveRow = pruneRows.get(row.scope) ?? row;
              const record = fromEarnFundingRow(effectiveRow);
              return (
                record.group === change.group &&
                (change.startsGroup || record.state.status !== 'funded')
              );
            });
            if (hasBlockingGroupMember) {
              return commitPruneOnlyAndReturn();
            }
          }

          if (change.type === 'claim' && change.source !== undefined) {
            if (!isValidReceipt(change.source)) {
              return commitPruneOnlyAndReturn();
            }
            const sourceRecord = await readEffectiveRecord(change.source.scope);
            const sourceState = sourceRecord?.state;
            if (
              sourceState?.status !== 'funded' ||
              sourceState.txId !== change.source.txId ||
              sourceRecord?.source ||
              sourceRecord?.group !== change.group ||
              (await this.isReceiptClaimedLocked(change.source))
            ) {
              return commitPruneOnlyAndReturn();
            }
          }

          if (
            change.type === 'clear' &&
            change.status === 'funded' &&
            (await this.isReceiptClaimedLocked({ scope, txId: change.txId }))
          ) {
            return {
              applied: false,
              funding: getFundingState(previous),
              consumedScope: undefined,
            };
          }

          const next = applyChange(previous, change);
          if (next === previous) {
            return commitPruneOnlyAndReturn();
          }

          const nextRow = next
            ? toEarnFundingRow(scope, { ...next, updatedAt: now })
            : undefined;

          if (change.type === 'claim' && !previous && nextRow) {
            const allRows = await this.store.list();
            const survivingRows = allRows
              .filter(
                (row) =>
                  !pruneDeleteScopes.has(row.scope) && row.scope !== scope,
              )
              .map((row) => {
                // Ensure every existing row passes strict validation before capacity check
                fromEarnFundingRow(row);
                return pruneRows.get(row.scope) ?? row;
              });
            const projectedRows = [...survivingRows, nextRow];
            if (
              projectedRows.length > MAX_FUNDING_RECORDS ||
              computeTotalSerializedBytes(projectedRows) > MAX_FUNDING_BYTES
            ) {
              if (pruneRows.size > 0 || pruneDeleteScopes.size > 0) {
                await this.commitRows({
                  rows: [...pruneRows.values()],
                  deleteIds: [...pruneDeleteScopes],
                });
              }
              throw new OneKeyLocalError(
                'Earn funding recovery storage is full',
              );
            }
          }

          let consumedScope: string | undefined;
          if (change.type === 'complete') {
            const receipt = previous?.source;
            if (!receipt) {
              return {
                applied: false,
                funding: getFundingState(previous),
                consumedScope: undefined,
              };
            }
            const sourceRecord = await readEffectiveRecord(receipt.scope);
            const sourceState = sourceRecord?.state;
            if (
              sourceState?.status !== 'funded' ||
              sourceState.txId !== receipt.txId
            ) {
              return {
                applied: false,
                funding: getFundingState(previous),
                consumedScope: undefined,
              };
            }
            consumedScope = receipt.scope;
          }

          const finalRows = new Map(pruneRows);
          const finalDeletes = new Set(pruneDeleteScopes);

          if (nextRow) {
            finalDeletes.delete(scope);
            finalRows.set(scope, nextRow);
          } else {
            finalRows.delete(scope);
            finalDeletes.add(scope);
          }

          if (consumedScope) {
            finalRows.delete(consumedScope);
            finalDeletes.add(consumedScope);
          }

          const committed = await this.commitRows({
            rows: [...finalRows.values()],
            deleteIds: [...finalDeletes],
          });

          if (!committed) {
            return {
              applied: false,
              funding: getFundingState(previous),
              consumedScope: undefined,
            };
          }

          const persistedRecord =
            consumedScope !== scope && nextRow ? next : undefined;
          return {
            applied: true,
            funding: getFundingState(persistedRecord),
            consumedScope,
          };
        },
        onBlocked: () => ({
          applied: false,
          funding: null,
          consumedScope: undefined,
        }),
      });
    });
  }
}
