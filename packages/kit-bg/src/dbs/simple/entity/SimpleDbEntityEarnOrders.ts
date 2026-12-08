import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import type { IEarnOrderTrackingInfo } from '@onekeyhq/shared/types/staking';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import { SimpleDbEntityEarnStorage } from '../base/SimpleDbEntityEarnStorage';

export interface IEarnOrderItem {
  orderId: string;
  networkId: string;
  txId: string;
  previousTxIds: string[];
  status: EDecodedTxStatus;
  updatedAt: number;
  createdAt: number;
  stakingLabel?: IEarnOrderTrackingInfo['stakingLabel'];
  stakingProtocol?: IEarnOrderTrackingInfo['stakingProtocol'];
  stakingTags?: IEarnOrderTrackingInfo['stakingTags'];
  recordAttemptId?: string;
}

export interface IEarnOrderDBStructure {
  data: Record<string, IEarnOrderItem>;
  txIdToOrderIdMap: Record<string, string>;
}

export type IAddEarnOrderParams = Omit<
  IEarnOrderItem,
  'updatedAt' | 'createdAt' | 'previousTxIds' | 'recordAttemptId'
> &
  IEarnOrderTrackingInfo;

const MAX_ORDINARY_TERMINAL_ORDERS = 512;
const TERMINAL_ORDER_TTL_MS = 90 * 24 * 60 * 60 * 1000;

function pruneTerminalOrders(data: IEarnOrderDBStructure, keepOrderId: string) {
  const terminal = Object.entries(data.data).filter(
    ([, order]) =>
      !order.recordAttemptId &&
      (order.status === EDecodedTxStatus.Confirmed ||
        order.status === EDecodedTxStatus.Failed),
  );
  const cutoff = Date.now() - TERMINAL_ORDER_TTL_MS;
  let kept = terminal.some(([orderId]) => orderId === keepOrderId) ? 1 : 0;
  const sorted = terminal.toSorted(
    ([, first], [, second]) =>
      (second.updatedAt ?? second.createdAt ?? 0) -
      (first.updatedAt ?? first.createdAt ?? 0),
  );
  sorted.forEach(([orderId, order]) => {
    if (orderId === keepOrderId) return;
    const updatedAt = order.updatedAt ?? order.createdAt;
    if (
      kept < MAX_ORDINARY_TERMINAL_ORDERS &&
      (updatedAt === undefined || updatedAt > cutoff)
    ) {
      kept += 1;
    } else {
      delete data.data[orderId];
      if (data.txIdToOrderIdMap[order.txId] === orderId) {
        delete data.txIdToOrderIdMap[order.txId];
      }
    }
  });
}

export class SimpleDbEntityEarnOrders extends SimpleDbEntityEarnStorage<IEarnOrderDBStructure> {
  entityName = 'earnOrders';

  override enableCache = false;

  @backgroundMethod()
  async addOrder(
    order: IAddEarnOrderParams,
    options?: {
      preserveExistingTx?: boolean;
      recordAttemptId?: string;
      retryLocalFailure?: boolean;
    },
  ) {
    let preservedExisting = false;
    const saved = await this.setRawData((rawData) => {
      const data: IEarnOrderDBStructure = {
        data: { ...rawData?.data },
        txIdToOrderIdMap: { ...rawData?.txIdToOrderIdMap },
      };
      const existing = data.data[order.orderId];
      const mappedOrderId = data.txIdToOrderIdMap[order.txId];
      const attemptId = options?.recordAttemptId;
      if (
        attemptId &&
        Object.values(data.data).some(
          (entry) =>
            entry.recordAttemptId === attemptId &&
            (entry.orderId !== order.orderId ||
              entry.networkId !== order.networkId ||
              entry.txId !== order.txId),
        )
      ) {
        preservedExisting = true;
        return data;
      }
      if (
        options?.preserveExistingTx &&
        (existing || (mappedOrderId && mappedOrderId !== order.orderId))
      ) {
        const isSameAttempt =
          options.retryLocalFailure &&
          options.recordAttemptId &&
          existing?.recordAttemptId === options.recordAttemptId &&
          existing.networkId === order.networkId &&
          existing.txId === order.txId &&
          mappedOrderId === order.orderId;
        if (!isSameAttempt) {
          preservedExisting = true;
          return data;
        }
      }
      if (
        existing?.networkId === order.networkId &&
        existing.previousTxIds?.includes(order.txId)
      ) {
        return data;
      }
      if (
        existing?.networkId === order.networkId &&
        existing.txId === order.txId &&
        (!mappedOrderId || mappedOrderId === order.orderId)
      ) {
        data.txIdToOrderIdMap[order.txId] = order.orderId;
        data.data[order.orderId] = {
          ...existing,
          stakingLabel: existing.stakingLabel ?? order.stakingLabel,
          stakingProtocol: existing.stakingProtocol ?? order.stakingProtocol,
          stakingTags: order.stakingTags?.length
            ? [
                ...new Set([
                  ...(existing.stakingTags ?? []),
                  ...order.stakingTags,
                ]),
              ]
            : existing.stakingTags,
        };
        return data;
      }
      const now = Date.now();
      if (
        existing &&
        existing.txId !== order.txId &&
        data.txIdToOrderIdMap[existing.txId] === order.orderId
      ) {
        delete data.txIdToOrderIdMap[existing.txId];
      }
      data.data[order.orderId] = {
        ...order,
        ...(options?.recordAttemptId
          ? { recordAttemptId: options.recordAttemptId }
          : undefined),
        previousTxIds:
          existing?.networkId === order.networkId &&
          existing.txId !== order.txId
            ? [...(existing.previousTxIds ?? []), existing.txId]
            : [],
        updatedAt: now,
        createdAt: now,
      };
      data.txIdToOrderIdMap[order.txId] = order.orderId;
      pruneTerminalOrders(data, order.orderId);
      return data;
    });
    if (!saved) return undefined;
    if (preservedExisting) return false;
    const current = saved.data[order.orderId];
    return Boolean(
      current?.networkId === order.networkId &&
      current.txId === order.txId &&
      (!options?.preserveExistingTx ||
        saved.txIdToOrderIdMap[order.txId] === order.orderId),
    );
  }

  @backgroundMethod()
  async updateOrderStatusByTxId(params: {
    currentTxId: string;
    newTxId?: string;
    status: EDecodedTxStatus;
    expectedOrderId?: string;
    expectedNetworkId?: string;
    expectedRecordAttemptId?: string;
  }): Promise<{
    success: boolean;
    order?: IEarnOrderItem;
  }> {
    const {
      currentTxId,
      newTxId,
      status,
      expectedOrderId,
      expectedNetworkId,
      expectedRecordAttemptId,
    } = params;

    let updated = false;
    const saved = await this.setRawData((rawData) => {
      const data: IEarnOrderDBStructure = {
        data: { ...rawData?.data },
        txIdToOrderIdMap: { ...rawData?.txIdToOrderIdMap },
      };

      const orderId = data.txIdToOrderIdMap[currentTxId];
      if (!orderId) {
        return data;
      }

      const order = data.data[orderId];
      if (
        !order ||
        order.txId !== currentTxId ||
        (expectedOrderId && orderId !== expectedOrderId) ||
        (expectedNetworkId && order.networkId !== expectedNetworkId) ||
        (expectedRecordAttemptId &&
          order.recordAttemptId !== expectedRecordAttemptId) ||
        (expectedOrderId &&
          order.status !== EDecodedTxStatus.Pending &&
          order.status !== status)
      ) {
        return data;
      }

      if (
        newTxId &&
        newTxId !== currentTxId &&
        data.txIdToOrderIdMap[newTxId] &&
        data.txIdToOrderIdMap[newTxId] !== orderId
      ) {
        return data;
      }
      updated = true;

      // Update txId related info if new txId exists
      if (newTxId && newTxId !== currentTxId) {
        // Store old txId in history
        const previousTxIds = [...(order.previousTxIds || [])];
        previousTxIds.push(currentTxId);

        // Update txId mapping
        delete data.txIdToOrderIdMap[currentTxId];
        data.txIdToOrderIdMap[newTxId] = orderId;

        // Update order details
        data.data[orderId] = {
          ...order,
          txId: newTxId,
          previousTxIds,
          status,
          updatedAt: Date.now(),
        };
      } else {
        // Update status only
        data.data[orderId] = {
          ...order,
          status,
          updatedAt: Date.now(),
        };
      }

      pruneTerminalOrders(data, orderId);
      return data;
    });

    if (!saved || !updated) return { success: false };

    // Get updated order info
    const updatedOrder = await this.getOrderByTxId(newTxId || currentTxId);
    return {
      success:
        updatedOrder?.status === status &&
        (!expectedOrderId || updatedOrder.orderId === expectedOrderId) &&
        (!expectedNetworkId || updatedOrder.networkId === expectedNetworkId) &&
        (!expectedRecordAttemptId ||
          updatedOrder.recordAttemptId === expectedRecordAttemptId),
      order: updatedOrder,
    };
  }

  @backgroundMethod()
  async getOrderByTxId(txId: string): Promise<IEarnOrderItem | undefined> {
    const rawData = await this.getRawData();
    const orderId = rawData?.txIdToOrderIdMap?.[txId];
    const order = orderId ? rawData?.data?.[orderId] : undefined;
    return order?.txId === txId ? order : undefined;
  }
}
