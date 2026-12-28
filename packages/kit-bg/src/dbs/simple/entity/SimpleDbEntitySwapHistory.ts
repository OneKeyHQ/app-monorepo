import { isEqual } from 'lodash';

import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { normalizeSwapHistoryNetworkInfo } from '@onekeyhq/shared/src/utils/swapHistoryNetworkUtils';
import { markUnreadTerminalAsRead } from '@onekeyhq/shared/src/utils/swapHistoryPreviewUtils';
import type { ISwapHistoryClearOptions } from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import {
  hasSamePrivateSendHistoryOwner,
  isPrivateSendSwapHistoryItem,
  isSamePrivateSendSwapHistoryItem,
  isSwapHistoryTerminalStatus,
  shouldDeleteSwapHistoryItem,
} from '@onekeyhq/shared/src/utils/swapHistoryUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import {
  ESwapTxHistoryStatus,
  type ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';

import {
  SimpleDbEntityBase,
  withWebEntityLock,
} from '../base/SimpleDbEntityBase';

export const historyCircularBufferMaxSize = 300;

function boundPendingWrites(items: ISwapTxHistory[]) {
  const failures = items.filter((item) => item.sourceTxFailed).length;
  if (failures > historyCircularBufferMaxSize) {
    throw new OneKeyLocalError('Too many unresolved swap history failures');
  }
  let remaining = historyCircularBufferMaxSize - failures;
  return items.filter((item) => {
    if (item.sourceTxFailed) return true;
    if (remaining <= 0) return false;
    remaining -= 1;
    return true;
  });
}

export interface ISwapTxHistoryPersistList {
  histories: ISwapTxHistory[];
  /** Durable outbox between broadcast publication and the history commit. */
  pendingWrites?: ISwapTxHistory[];
  previewReadSeeded?: boolean;
}

function isSwapHistoryTerminal(item: ISwapTxHistory) {
  return isSwapHistoryTerminalStatus(item.status);
}

function isSameSwapHistoryItem(a: ISwapTxHistory, b: ISwapTxHistory) {
  if (isPrivateSendSwapHistoryItem(a) || isPrivateSendSwapHistoryItem(b)) {
    return isSamePrivateSendSwapHistoryItem(a, b);
  }
  const bPrimaryId = b.txInfo.useOrderId ? b.txInfo.orderId : b.txInfo.txId;
  const aPrimaryId = b.txInfo.useOrderId ? a.txInfo.orderId : a.txInfo.txId;
  return !!bPrimaryId && aPrimaryId === bPrimaryId;
}

// Provider settlements can span orders. Use the same deposit identity for
// guarded writes, pending outbox updates, and the in-memory projection.
export function matchesSwapHistoryDeposit(
  history: ISwapTxHistory,
  item: ISwapTxHistory,
  txId: string | undefined,
) {
  return (
    !!txId &&
    history.txInfo.txId === txId &&
    !isPrivateSendSwapHistoryItem(history) &&
    !isPrivateSendSwapHistoryItem(item) &&
    history.baseInfo.fromToken.networkId ===
      item.baseInfo.fromToken.networkId &&
    history.accountInfo.sender.accountId ===
      item.accountInfo.sender.accountId &&
    Boolean(history.txInfo.useOrderId) === Boolean(item.txInfo.useOrderId) &&
    (!item.txInfo.useOrderId ||
      (!!item.txInfo.orderId && item.txInfo.orderId === history.txInfo.orderId))
  );
}

function shouldReplaceExistingSwapHistoryItem({
  existing,
  incoming,
}: {
  existing: ISwapTxHistory;
  incoming: ISwapTxHistory;
}) {
  if (!isSamePrivateSendSwapHistoryItem(existing, incoming)) {
    return false;
  }
  const existingTerminal = isSwapHistoryTerminal(existing);
  const incomingTerminal = isSwapHistoryTerminal(incoming);
  if (existingTerminal && !incomingTerminal) {
    return false;
  }
  return incomingTerminal && !existingTerminal;
}

function findSwapHistoryItemIndex(
  histories: ISwapTxHistory[],
  item: ISwapTxHistory,
  oldTxId?: string,
) {
  if (oldTxId) {
    if (isPrivateSendSwapHistoryItem(item)) {
      return histories.findIndex(
        (history) =>
          isPrivateSendSwapHistoryItem(history) &&
          hasSamePrivateSendHistoryOwner(history, item) &&
          (history.txInfo.txId
            ? history.txInfo.txId === oldTxId
            : history.txInfo.orderId === oldTxId ||
              history.swapInfo.orderId === oldTxId),
      );
    }
    return histories.findIndex((history) =>
      matchesSwapHistoryDeposit(history, item, oldTxId),
    );
  }
  return histories.findIndex((history) => isSameSwapHistoryItem(history, item));
}

type ISwapHistoryFeeUpdate = Pick<
  ISwapTxHistory['txInfo'],
  'gasFeeInNative' | 'gasFeeFiatValue'
>;

function mergePrivateSendHistoryFees(
  existing: ISwapTxHistory,
  incoming: ISwapTxHistory,
  feeUpdate?: ISwapHistoryFeeUpdate,
): ISwapTxHistory {
  if (
    !isPrivateSendSwapHistoryItem(existing) ||
    !isPrivateSendSwapHistoryItem(incoming) ||
    !incoming.txInfo.txId ||
    incoming.txInfo.txId !== existing.txInfo.txId ||
    incoming.baseInfo.fromToken.networkId !==
      existing.baseInfo.fromToken.networkId
  ) {
    return incoming;
  }
  const sameCurrency =
    (incoming.currencyId ?? incoming.currency) ===
    (existing.currencyId ?? existing.currency);
  // A poll owns only the fees returned by its response, not those captured
  // in its old request snapshot. Merge against the current row atomically.
  const incomingFees = feeUpdate ?? incoming.txInfo;
  return {
    ...incoming,
    txInfo: {
      ...incoming.txInfo,
      gasFeeInNative:
        incomingFees.gasFeeInNative ??
        existing.txInfo.gasFeeInNative ??
        incoming.txInfo.gasFeeInNative,
      gasFeeFiatValue:
        incomingFees.gasFeeFiatValue ??
        (sameCurrency ? existing.txInfo.gasFeeFiatValue : undefined) ??
        incoming.txInfo.gasFeeFiatValue,
    },
  };
}

function hasSameSourceIdentity(first: ISwapTxHistory, second: ISwapTxHistory) {
  const sameAddress = (networkId: string, a: string, b: string) =>
    networkUtils.isEvmNetwork({ networkId })
      ? a.toLowerCase() === b.toLowerCase()
      : a === b;
  const sameToken = (
    a: ISwapTxHistory['baseInfo']['fromToken'],
    b: ISwapTxHistory['baseInfo']['fromToken'],
  ) =>
    a.networkId === b.networkId &&
    Boolean(a.isNative) === Boolean(b.isNative) &&
    sameAddress(a.networkId, a.contractAddress, b.contractAddress);
  return (
    Boolean(first.txInfo.txId) &&
    first.txInfo.txId === second.txInfo.txId &&
    isEqual(first.accountInfo, second.accountInfo) &&
    sameToken(first.baseInfo.fromToken, second.baseInfo.fromToken) &&
    sameToken(first.baseInfo.toToken, second.baseInfo.toToken) &&
    sameAddress(
      first.accountInfo.sender.networkId,
      first.txInfo.sender,
      second.txInfo.sender,
    ) &&
    sameAddress(
      first.accountInfo.receiver.networkId,
      first.txInfo.receiver,
      second.txInfo.receiver,
    )
  );
}

function addSwapHistoryToList(
  histories: ISwapTxHistory[],
  item: ISwapTxHistory,
) {
  const next = [...histories];
  const existingIndex = findSwapHistoryItemIndex(next, item);
  if (existingIndex !== -1) {
    const existing = next[existingIndex];
    if (existing.sourceTxFailed) return next;
    if (item.sourceTxFailed) {
      const matches = hasSameSourceIdentity(existing, item);
      if (
        matches &&
        [
          ESwapTxHistoryStatus.PENDING,
          ESwapTxHistoryStatus.FAILED,
          ESwapTxHistoryStatus.CANCELED,
          ESwapTxHistoryStatus.EXPIRED,
          ESwapTxHistoryStatus.REFUNDED,
        ].includes(existing.status)
      ) {
        next[existingIndex] = {
          ...existing,
          sourceTxFailed: true,
          status:
            existing.status === ESwapTxHistoryStatus.PENDING
              ? ESwapTxHistoryStatus.FAILED
              : existing.status,
        };
      }
      return next;
    }
    if (
      shouldReplaceExistingSwapHistoryItem({
        existing: next[existingIndex],
        incoming: item,
      })
    ) {
      next[existingIndex] = item;
    }
    return next;
  }
  next.unshift(item);
  return next.slice(0, historyCircularBufferMaxSize);
}

export class SimpleDbEntitySwapHistory extends SimpleDbEntityBase<ISwapTxHistoryPersistList> {
  entityName = 'swapHistory';

  override enableCache = false;

  @backgroundMethod()
  override async getRawData() {
    return withWebEntityLock(this.entityKey, () => super.getRawData());
  }

  @backgroundMethod()
  override async setRawData(
    data: Parameters<
      SimpleDbEntityBase<ISwapTxHistoryPersistList>['setRawData']
    >[0],
  ) {
    return withWebEntityLock(this.entityKey, () => super.setRawData(data));
  }

  @backgroundMethod()
  override async clearRawData() {
    return withWebEntityLock(this.entityKey, () => super.clearRawData());
  }

  @backgroundMethod()
  async stagePendingSwapHistoryItem(item: ISwapTxHistory) {
    const saved = await this.setRawData((currentData) => {
      const histories = currentData?.histories ?? [];
      const previousPending = (currentData?.pendingWrites ?? []).find(
        (history) => isSameSwapHistoryItem(history, item),
      );
      const previousHistory = histories.find((history) =>
        isSameSwapHistoryItem(history, item),
      );
      if (previousPending?.sourceTxFailed || previousHistory?.sourceTxFailed)
        return currentData ?? { histories };
      if (item.sourceTxFailed && previousHistory) {
        const merged = addSwapHistoryToList(histories, item);
        if (
          merged.some(
            (history) =>
              isSameSwapHistoryItem(history, item) && history.sourceTxFailed,
          )
        )
          return { ...currentData, histories: merged };
        return {
          ...currentData,
          histories,
          pendingWrites: boundPendingWrites([
            item,
            ...(currentData?.pendingWrites ?? []).filter(
              (history) => !isSameSwapHistoryItem(history, item),
            ),
          ]),
        };
      }
      const pendingWrites = (currentData?.pendingWrites ?? []).filter(
        (history) => !isSameSwapHistoryItem(history, item),
      );
      const alreadyRecorded = histories.some((history) =>
        isSameSwapHistoryItem(history, item),
      );
      if (!alreadyRecorded) {
        pendingWrites.unshift(item);
      }
      const bounded = boundPendingWrites(pendingWrites);
      if (
        !alreadyRecorded &&
        !bounded.some((history) => isSameSwapHistoryItem(history, item))
      ) {
        throw new OneKeyLocalError('Swap history outbox is full');
      }
      return {
        ...currentData,
        histories,
        pendingWrites: bounded,
      };
    });
    return saved !== undefined;
  }

  @backgroundMethod()
  async commitPendingSwapHistoryItem(item: ISwapTxHistory) {
    const saved = await this.setRawData((currentData) => {
      const pendingWrites = currentData?.pendingWrites ?? [];
      const index = findSwapHistoryItemIndex(pendingWrites, item);
      if (index === -1) {
        return currentData ?? { histories: [] };
      }
      const pending = pendingWrites[index];
      const histories = addSwapHistoryToList(
        currentData?.histories ?? [],
        pending,
      );
      if (
        pending.sourceTxFailed &&
        !histories.some(
          (history) =>
            isSameSwapHistoryItem(history, pending) && history.sourceTxFailed,
        )
      )
        return currentData ?? { histories: [] };
      return {
        ...currentData,
        histories,
        pendingWrites: pendingWrites.filter(
          (history) => !isSameSwapHistoryItem(history, item),
        ),
      };
    });
    return !!saved?.histories.some((history) =>
      isSameSwapHistoryItem(history, item),
    );
  }

  @backgroundMethod()
  async recoverPendingSwapHistoryItems() {
    let recoveredCount = 0;
    const result = await withWebEntityLock(this.entityKey, () =>
      this.setRawDataTransaction({
        shouldCommit: () => true,
        build: (currentData) => {
          const pendingWrites = currentData?.pendingWrites ?? [];
          let histories = currentData?.histories ?? [];
          const unresolved: ISwapTxHistory[] = [];
          [...pendingWrites].toReversed().forEach((item) => {
            const next = addSwapHistoryToList(histories, item);
            if (
              item.sourceTxFailed &&
              !next.some(
                (history) =>
                  isSameSwapHistoryItem(history, item) &&
                  history.sourceTxFailed,
              )
            )
              unresolved.unshift(item);
            else {
              histories = next;
              recoveredCount += 1;
            }
          });
          if (!recoveredCount) return undefined;
          return {
            data: { ...currentData, histories, pendingWrites: unresolved },
          };
        },
      }),
    );
    return result.committed ? recoveredCount : 0;
  }

  @backgroundMethod()
  async addSwapHistoryItem(item: ISwapTxHistory) {
    const saved = await this.setRawData((currentData) => ({
      ...currentData,
      histories: addSwapHistoryToList(currentData?.histories ?? [], item),
    }));
    return saved !== undefined;
  }

  @backgroundMethod()
  async updateSwapHistoryItem(
    item: ISwapTxHistory,
    oldTxId?: string,
    feeUpdate?: ISwapHistoryFeeUpdate,
  ): Promise<ISwapTxHistory | undefined> {
    const snapshot = await this.getRawData();
    const snapshotHistories = snapshot?.histories ?? [];
    const snapshotPendingWrites = snapshot?.pendingWrites ?? [];
    if (
      findSwapHistoryItemIndex(snapshotHistories, item, oldTxId) === -1 &&
      findSwapHistoryItemIndex(snapshotPendingWrites, item, oldTxId) === -1
    ) {
      return;
    }

    let updatedItem: ISwapTxHistory | undefined;
    await this.setRawData((currentData) => {
      const result = this.buildHistoryUpdate(
        currentData,
        item,
        oldTxId,
        feeUpdate,
      );
      updatedItem = result.updatedItem;
      return result.data;
    });
    return updatedItem;
  }

  // This callback is used only within the background runtime; it must not be
  // exposed as a cross-runtime RPC argument.
  async updateSwapHistoryItemIfCurrent(
    item: ISwapTxHistory,
    shouldCommit: () => boolean,
    feeUpdate?: ISwapHistoryFeeUpdate,
    sourceTxId?: string,
  ): Promise<ISwapTxHistory | undefined> {
    let updatedItem: ISwapTxHistory | undefined;
    // Each web tab runs its own background: without the cross-tab lock this
    // read-modify-write can overwrite another tab's source failure.
    const result = await withWebEntityLock(this.entityKey, () =>
      this.setRawDataTransaction({
        build: (currentData) => {
          const update = this.buildHistoryUpdate(
            currentData,
            item,
            sourceTxId,
            feeUpdate,
          );
          updatedItem = update.updatedItem;
          return updatedItem ? { data: update.data } : undefined;
        },
        shouldCommit,
      }),
    );
    return result.committed ? updatedItem : undefined;
  }

  private buildHistoryUpdate(
    currentData: ISwapTxHistoryPersistList | null | undefined,
    item: ISwapTxHistory,
    oldTxId?: string,
    feeUpdate?: ISwapHistoryFeeUpdate,
  ) {
    let updatedItem: ISwapTxHistory | undefined;
    let histories = [...(currentData?.histories ?? [])];
    const pendingWrites = [...(currentData?.pendingWrites ?? [])];
    const historyIndex = findSwapHistoryItemIndex(histories, item, oldTxId);
    const pendingIndex = findSwapHistoryItemIndex(pendingWrites, item, oldTxId);
    // A concurrent poll can finish the deposit before a rename arrives.
    // FAILED remains eligible for the provider's subsequent refund updates.
    if (
      oldTxId &&
      [histories[historyIndex], pendingWrites[pendingIndex]].some(
        (existing) =>
          existing &&
          existing.status !== item.status &&
          existing.status !== ESwapTxHistoryStatus.FAILED &&
          isSwapHistoryTerminalStatus(existing.status),
      )
    ) {
      return { updatedItem: undefined, data: currentData ?? { histories: [] } };
    }
    if (
      historyIndex !== -1 &&
      pendingIndex !== -1 &&
      pendingWrites[pendingIndex].sourceTxFailed
    ) {
      const pending = pendingWrites[pendingIndex];
      const merged = addSwapHistoryToList(histories, pending);
      const preserved = merged.find(
        (history) =>
          isSameSwapHistoryItem(history, pending) && history.sourceTxFailed,
      );
      if (!preserved) {
        if (hasSameSourceIdentity(pending, item)) updatedItem = pending;
        return { updatedItem, data: currentData ?? { histories: [] } };
      }
      pendingWrites.splice(pendingIndex, 1);
      return {
        updatedItem: preserved,
        data: { ...currentData, histories: merged, pendingWrites },
      };
    }
    if (historyIndex !== -1) {
      const existing = histories[historyIndex];
      updatedItem = existing.sourceTxFailed
        ? existing
        : mergePrivateSendHistoryFees(existing, item, feeUpdate);
      histories[historyIndex] = updatedItem;
    } else if (pendingIndex !== -1) {
      const existing = pendingWrites[pendingIndex];
      updatedItem = existing.sourceTxFailed
        ? existing
        : mergePrivateSendHistoryFees(existing, item, feeUpdate);
      histories = addSwapHistoryToList(histories, updatedItem);
    }
    if (pendingIndex !== -1) {
      pendingWrites.splice(pendingIndex, 1);
    }
    return {
      updatedItem,
      data: {
        ...currentData,
        histories,
        pendingWrites,
      },
    };
  }

  @backgroundMethod()
  async markEarnSwapSourceFailed(expected: ISwapTxHistory) {
    let result: ISwapTxHistory | undefined;
    const matches = (item: ISwapTxHistory) =>
      matchesSwapHistoryDeposit(item, expected, expected.txInfo.txId);
    const safeStatuses = new Set([
      ESwapTxHistoryStatus.PENDING,
      ESwapTxHistoryStatus.FAILED,
      ESwapTxHistoryStatus.CANCELED,
      ESwapTxHistoryStatus.EXPIRED,
      ESwapTxHistoryStatus.REFUNDED,
    ]);
    await this.setRawData((data) => {
      const candidates = [
        ...(data?.histories ?? []),
        ...(data?.pendingWrites ?? []),
      ].filter(matches);
      if (
        !candidates.length ||
        candidates.some(
          (item) =>
            !safeStatuses.has(item.status) ||
            !hasSameSourceIdentity(item, expected),
        )
      )
        return data ?? { histories: [] };
      const update = (item: ISwapTxHistory) => {
        if (!matches(item)) return item;
        const next = {
          ...item,
          sourceTxFailed: true as const,
          status:
            item.status === ESwapTxHistoryStatus.PENDING
              ? ESwapTxHistoryStatus.FAILED
              : item.status,
        };
        result = next;
        return next;
      };
      const histories = (data?.histories ?? []).map(update);
      return {
        ...data,
        histories,
        pendingWrites: (data?.pendingWrites ?? [])
          .map(update)
          .filter(
            (item) =>
              !matches(item) ||
              !histories.some(
                (history) =>
                  history.sourceTxFailed &&
                  matches(history) &&
                  hasSameSourceIdentity(history, item),
              ),
          ),
      };
    });
    return result;
  }

  @backgroundMethod()
  async deleteSwapHistoryItem(
    statuses?: ESwapTxHistoryStatus[],
    options?: ISwapHistoryClearOptions,
  ) {
    const removed: ISwapTxHistory[] = [];
    const shouldKeepHistory = (history: ISwapTxHistory) => {
      if (!shouldDeleteSwapHistoryItem(history, statuses, options)) return true;
      removed.push(history);
      return false;
    };
    const saved = await this.setRawData((currentData) => ({
      ...currentData,
      histories: (currentData?.histories ?? []).filter(shouldKeepHistory),
      pendingWrites: (currentData?.pendingWrites ?? []).filter(
        shouldKeepHistory,
      ),
    }));
    return saved ? removed : [];
  }

  @backgroundMethod()
  async deleteOneSwapHistory(txInfo: {
    txId?: string;
    useOrderId?: boolean;
    orderId?: string;
  }) {
    const shouldKeepHistory = (item: ISwapTxHistory) =>
      txInfo.useOrderId
        ? item.txInfo.orderId !== txInfo.orderId
        : item.txInfo.txId !== txInfo.txId;
    await this.setRawData((currentData) => ({
      ...currentData,
      histories: (currentData?.histories ?? []).filter(shouldKeepHistory),
      pendingWrites: (currentData?.pendingWrites ?? []).filter(
        shouldKeepHistory,
      ),
    }));
  }

  @backgroundMethod()
  async repairSwapHistoryNetworkInfo(networks: IServerNetwork[]) {
    const data = await this.getRawData();
    const histories = data?.histories ?? [];
    const preview = normalizeSwapHistoryNetworkInfo({ histories, networks });
    if (!preview.changed) {
      return { histories, changed: false };
    }

    let changed = false;
    const repairedData = await this.setRawData((currentData) => {
      const currentHistories = currentData?.histories ?? [];
      const repaired = normalizeSwapHistoryNetworkInfo({
        histories: currentHistories,
        networks,
      });
      changed = repaired.changed;
      return repaired.changed
        ? { ...currentData, histories: repaired.histories }
        : (currentData ?? { histories: [] });
    });
    return { histories: repairedData?.histories ?? [], changed };
  }

  @backgroundMethod()
  async getSwapHistoryList(options?: { includePendingWrites?: boolean }) {
    const data = await this.getRawData();
    if (options?.includePendingWrites) {
      return [...(data?.histories ?? []), ...(data?.pendingWrites ?? [])];
    }
    return data?.histories ?? [];
  }

  @backgroundMethod()
  async getSwapHistoryByTxId(txId: string) {
    const data = await this.getRawData();
    return data?.histories?.find((i) => i.txInfo.txId === txId);
  }

  @backgroundMethod()
  async markUnreadTerminalPreviewRead(readAt: number) {
    await this.setRawData((currentData) => ({
      ...currentData,
      histories: markUnreadTerminalAsRead(currentData?.histories ?? [], readAt),
    }));
  }

  @backgroundMethod()
  // Returns true only when it actually seeded this call, so the caller can run
  // the invalidation path (re-derive the pending atom) just once.
  async seedPreviewReadIfNeeded(readAt: number): Promise<boolean> {
    const snapshot = await this.getRawData();
    if (snapshot?.previewReadSeeded) {
      return false;
    }
    let seeded = false;
    await this.setRawData((currentData) => {
      if (currentData?.previewReadSeeded) {
        return currentData;
      }
      seeded = true;
      return {
        ...currentData,
        histories: markUnreadTerminalAsRead(
          currentData?.histories ?? [],
          readAt,
        ),
        previewReadSeeded: true,
      };
    });
    return seeded;
  }
}
