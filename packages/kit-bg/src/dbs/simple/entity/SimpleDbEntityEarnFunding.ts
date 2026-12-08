import { Buffer } from 'buffer';

import BigNumber from 'bignumber.js';

import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { isEarnSwapRecovery } from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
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

import { withWebEntityLock } from '../base/SimpleDbEntityBase';
import { SimpleDbEntityEarnStorage } from '../base/SimpleDbEntityEarnStorage';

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
const MAX_FUNDING_RECORDS = 256;
const MAX_FUNDING_BYTES = 8 * 1024 * 1024;
const FAILED_FUNDING_TTL_MS = 30 * 24 * 60 * 60 * 1000;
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
  | { type: 'abandon'; attemptId: string }
  | { type: 'nonce'; txId: string; nonce: number };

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

function readRecord(
  records: IFundingRecords | null | undefined,
  scope: string,
) {
  return records && Object.hasOwn(records, scope) ? records[scope] : undefined;
}

function pruneExpiredFailedFunding(records: IFundingRecords, now: number) {
  let changed = false;
  Object.entries(records).forEach(([scope, record]) => {
    // Unknown broadcasts, accepted funds and linked continuation receipts can
    // still be needed for recovery long after the original session.
    if (
      record.state.status !== 'submitted' ||
      !record.state.sourceTxFailed ||
      record.source ||
      record.externalAcceptanceConflict
    ) {
      return;
    }
    if (record.updatedAt === undefined) {
      records[scope] = { ...record, updatedAt: now };
      changed = true;
    } else if (now - record.updatedAt >= FAILED_FUNDING_TTL_MS) {
      delete records[scope];
      changed = true;
    }
  });
  return changed;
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
    case 'abandon':
      // The user dismisses a send whose outcome can't be checked. The one
      // transaction ID an external wallet reported can still be checked, so
      // that record stays for a recheck
      return attemptId === change.attemptId &&
        state.status === 'unknown' &&
        !isExternalAcceptanceCheckable(current)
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

function isExternalAcceptanceCheckable(record: IFundingRecord) {
  return Boolean(
    record.externalAcceptedTxId &&
    !record.externalAcceptanceConflict &&
    !(record.state.status === 'unknown' && record.state.txIdConflict),
  );
}

function isReceiptClaimed(
  records: IFundingRecords | null | undefined,
  receipt: IEarnFundingReceipt,
) {
  return (
    records &&
    Object.values(records).some(
      (item) =>
        item.source?.scope === receipt.scope &&
        item.source.txId === receipt.txId,
    )
  );
}

export class SimpleDbEntityEarnFunding extends SimpleDbEntityEarnStorage<IFundingRecords> {
  entityName = 'earnFunding';

  override enableCache = false;

  @backgroundMethod()
  override async getRawData() {
    return withWebEntityLock(this.entityKey, () => super.getRawData());
  }

  @backgroundMethod()
  override async setRawData(
    data: Parameters<
      SimpleDbEntityEarnStorage<IFundingRecords>['setRawData']
    >[0],
  ) {
    return withWebEntityLock(this.entityKey, () => super.setRawData(data));
  }

  @backgroundMethod()
  override async clearRawData() {
    return withWebEntityLock(this.entityKey, () => super.clearRawData());
  }

  protected override enableUnreadableRecordSelfHeal = false;

  protected override rejectInvalidStoredData = true;

  protected override validateStoredData(data: unknown) {
    if (
      !data ||
      typeof data !== 'object' ||
      Array.isArray(data) ||
      !Object.values(data).every(isValidRecord)
    ) {
      throw new OneKeyLocalError('Invalid stored Earn funding state');
    }
  }

  async getFunding(scope: string) {
    return getFundingState(readRecord(await this.getRawData(), scope));
  }

  // What holds a group, read only: a claim that starts the group fails while
  // any of these exists, so a window can show them before its press
  async getGroupFunding(group: string) {
    if (!isValidId(group, 2048)) return [];
    const records = await this.getRawData();
    return Object.entries(records ?? {}).flatMap(([scope, record]) => {
      const funding = record.group === group ? getFundingState(record) : null;
      return funding ? [{ scope, funding }] : [];
    });
  }

  async getDestinationRecoveryCandidate(scope: string) {
    const records = await this.getRawData();
    const record = readRecord(records, scope);
    const recovery = record?.state.destinationRecovery;
    if (
      !record ||
      record.state.status !== 'unknown' ||
      record.state.txIdConflict ||
      !recovery ||
      Object.values(records ?? {}).filter(
        (item) =>
          item.state.destinationRecovery?.uuid === recovery.uuid ||
          item.state.swapTxUuid === recovery.uuid,
      ).length !== 1
    )
      return undefined;
    return { attemptId: record.attemptId, source: record.source, recovery };
  }

  // The send a user may dismiss: an unknown one no recheck can settle
  async getAbandonCandidate(scope: string) {
    const record = readRecord(await this.getRawData(), scope);
    if (
      !record ||
      applyChange(record, { type: 'abandon', attemptId: record.attemptId }) !==
        undefined
    )
      return undefined;
    return { attemptId: record.attemptId };
  }

  async abandonFunding(scope: string, attemptId: string) {
    if (!isValidId(attemptId)) {
      throw new OneKeyLocalError('Invalid Earn funding change');
    }
    return this.changeFundingInternal(scope, { type: 'abandon', attemptId });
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
    const persist = async () => {
      let changed: string[] = [];
      const { committed } = await this.setRawDataTransaction({
        shouldCommit: () => true,
        build: (savedRecords) => {
          changed = [];
          const now = Date.now();
          const records = { ...savedRecords };
          Object.entries(records).forEach(([scope, record]) => {
            const next = applyReplacement(record, change);
            if (next === record) return;
            records[scope] = { ...next, updatedAt: now };
            changed.push(scope);
          });
          return changed.length ? { data: records } : undefined;
        },
      });
      return committed ? changed : [];
    };
    return withWebEntityLock(this.entityKey, persist);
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

  private matchingExternalSwap(
    records: IFundingRecords | null | undefined,
    params: {
      uuid: string;
      accountId: string;
      networkId: string;
      senderAddress: string;
    },
  ) {
    const matches = Object.entries(records ?? {}).filter(
      ([, record]) =>
        (record.state.status === 'unknown' ||
          record.state.status === 'submitted') &&
        record.state.swapTxUuid === params.uuid,
    );
    if (matches.length !== 1) return undefined;
    const match = matches[0];
    const recovery = match[1].state.swapRecovery;
    if (
      !recovery ||
      recovery.sender.accountId !== params.accountId ||
      recovery.sender.networkId !== params.networkId ||
      !params.senderAddress
    )
      return undefined;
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
    const match = this.matchingExternalSwap(await this.getRawData(), params);
    if (
      !match ||
      match[1].externalAcceptanceConflict ||
      !match[1].externalAcceptedTxId ||
      (match[1].state.status === 'unknown' && match[1].state.txIdConflict)
    )
      return undefined;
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
  }

  async recordExternalSwapAcceptance(params: {
    uuid: string;
    accountId: string;
    networkId: string;
    senderAddress: string;
    txid: string;
  }) {
    if (platformEnv.isWeb && !globalThis.navigator?.locks)
      throw new OneKeyLocalError(
        'Earn funding requires cross-tab storage locking',
      );
    if (
      !isValidId(params.uuid) ||
      !isValidId(params.txid) ||
      !params.accountId ||
      !params.networkId ||
      !params.senderAddress
    )
      return { recorded: false };
    const txid = params.txid;
    let recorded = false;
    let changedScope: string | undefined;
    await withWebEntityLock(this.entityKey, async () => {
      await this.setRawDataTransaction({
        shouldCommit: () => true,
        build: (records) => {
          const match = this.matchingExternalSwap(records, params);
          if (!match) return undefined;
          const [scope, record] = match;
          if (record.state.status === 'unknown' && record.state.txIdConflict)
            return undefined;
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
            changedScope = scope;
            const state = {
              status: 'unknown' as const,
              txIdConflict: true as const,
              intentAmount: record.state.intentAmount,
              positionBefore: record.state.positionBefore,
              swapRecovery: record.state.swapRecovery,
              swapTxUuid: record.state.swapTxUuid,
            };
            return {
              data: {
                ...records,
                [scope]: {
                  ...record,
                  state: state ?? record.state,
                  externalAcceptanceConflict: true as const,
                },
              },
            };
          }
          recorded = true;
          return {
            data: {
              ...records,
              [scope]: {
                ...record,
                externalAcceptedTxId: record.externalAcceptedTxId ?? txid,
              },
            },
          };
        },
      });
    });
    return { recorded, changedScope };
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
    const persist = async () => {
      let consumedScope: string | undefined;
      let recoveryStorageFull = false;
      const { committed, data } = await this.setRawDataTransaction({
        shouldCommit: () => true,
        build: (savedRecords) => {
          const now = Date.now();
          const records = { ...savedRecords };
          const retained =
            change.type === 'claim' && pruneExpiredFailedFunding(records, now);
          const previous = readRecord(records, scope);
          if (change.type === 'recoverDestination') {
            const source =
              change.source && readRecord(records, change.source.scope)?.state;
            if (
              (change.source &&
                (source?.status !== 'funded' ||
                  source.txId !== change.source.txId)) ||
              Object.values(records ?? {}).filter(
                (item) =>
                  item.state.destinationRecovery?.uuid ===
                    change.recovery.uuid ||
                  item.state.swapTxUuid === change.recovery.uuid,
              ).length !== 1
            )
              return undefined;
          }
          if (
            change.type === 'claim' &&
            change.group !== undefined &&
            (!isValidId(change.group, 2048) ||
              Object.values(records ?? {}).some(
                (item) =>
                  item.group === change.group &&
                  (change.startsGroup || item.state.status !== 'funded'),
              ))
          )
            return undefined;
          if (change.type === 'claim' && change.source !== undefined) {
            if (!isValidReceipt(change.source)) return undefined;
            const sourceRecord = readRecord(records, change.source.scope);
            const sourceState = sourceRecord?.state;
            if (
              sourceState?.status !== 'funded' ||
              sourceState.txId !== change.source.txId ||
              sourceRecord?.source ||
              sourceRecord?.group !== change.group ||
              isReceiptClaimed(records, change.source)
            )
              return undefined;
          }
          if (
            change.type === 'clear' &&
            change.status === 'funded' &&
            isReceiptClaimed(records, { scope, txId: change.txId })
          )
            return undefined;
          const next = applyChange(previous, change);
          if (next === previous) return undefined;
          if (next) records[scope] = { ...next, updatedAt: now };
          if (
            change.type === 'claim' &&
            !previous &&
            (Object.keys(records).length > MAX_FUNDING_RECORDS ||
              Buffer.byteLength(JSON.stringify(records), 'utf8') >
                MAX_FUNDING_BYTES)
          ) {
            recoveryStorageFull = true;
            delete records[scope];
            return retained ? { data: records } : undefined;
          }
          if (change.type === 'complete') {
            const receipt = previous?.source;
            if (!receipt) return undefined;
            const sourceState = readRecord(records, receipt.scope)?.state;
            if (
              sourceState?.status !== 'funded' ||
              sourceState.txId !== receipt.txId
            )
              return undefined;
            delete records[receipt.scope];
            consumedScope = receipt.scope;
          }
          if (!next) delete records[scope];
          return { data: records };
        },
      });
      if (recoveryStorageFull) {
        throw new OneKeyLocalError('Earn funding recovery storage is full');
      }
      return {
        applied: committed,
        funding: getFundingState(readRecord(data, scope)),
        consumedScope: committed ? consumedScope : undefined,
      };
    };

    // Browser tabs can each own a standalone background. Serialize those
    // writers as well as the multiple windows served by one background.
    return withWebEntityLock(this.entityKey, persist);
  }
}
