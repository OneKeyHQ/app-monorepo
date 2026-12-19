import { Mutex } from 'async-mutex';

import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  getPendingTwapCancelTxId,
  isSwapTwapOrderEnded,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import {
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';

import { createTableStore } from '../tableStore/createTableStore';

import type { ITableStore } from '../tableStore/types';

// Keep the table bounded; oldest ended orders are dropped first when exceeded.
export const swapTwapOrdersMaxSize = 200;

export interface ISwapTwapOrderRow {
  id: string;
  networkId: string;
  userAddressLower: string;
  createdAt: number;
  updatedAt: number;
  payloadJson: string;
}

const swapTwapOrdersTableStore = createTableStore<ISwapTwapOrderRow>({
  // v1 was never released. It may hold orders whose tokens were not checked.
  tableName: 'swap_twap_orders_v2',
  primaryKey: 'id',
  columns: {
    id: 'TEXT',
    networkId: 'TEXT',
    userAddressLower: 'TEXT',
    createdAt: 'INTEGER',
    updatedAt: 'INTEGER',
    payloadJson: 'TEXT',
  },
  indexes: ['userAddressLower', 'networkId', 'createdAt'],
  defaultOrderBy: { column: 'createdAt', direction: 'desc' },
});

function toOrderRow(order: ISwapTwapLocalOrder): ISwapTwapOrderRow {
  return {
    id: order.id,
    networkId: order.networkId,
    userAddressLower: order.userAddress.toLowerCase(),
    createdAt: order.createdAt,
    updatedAt: order.lastStateUpdatedAt ?? order.createdAt,
    payloadJson: JSON.stringify(order),
  };
}

// Older snapshots stored SDK statuses. Keep the wire validator strict.
const legacyParentStatuses = new Map<string, ESwapTwapOrderStatus>([
  ['open', ESwapTwapOrderStatus.OPEN],
  ['filled', ESwapTwapOrderStatus.FILLED],
  ['partially_filled', ESwapTwapOrderStatus.PARTIALLY_FILLED],
  ['cancelled', ESwapTwapOrderStatus.CANCELLED],
]);
const legacyPartStatuses = new Map<string, ESwapTwapPartStatus>([
  ['filled', ESwapTwapPartStatus.FILLED],
  ['skipped', ESwapTwapPartStatus.SKIPPED],
  ['cancelled', ESwapTwapPartStatus.CANCELLED],
]);

function fromOrderRow(row: ISwapTwapOrderRow): ISwapTwapLocalOrder | undefined {
  try {
    const parsed = JSON.parse(row.payloadJson) as Partial<ISwapTwapLocalOrder>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.id !== 'string' ||
      typeof parsed.networkId !== 'string' ||
      typeof parsed.userAddress !== 'string'
    ) {
      return undefined;
    }
    const state = parsed.lastState;
    if (state) {
      state.status = legacyParentStatuses.get(state.status) ?? state.status;
      state.parts = Array.isArray(state.parts)
        ? state.parts.filter((part) => typeof part?.status === 'string')
        : [];
      for (const part of state.parts) {
        part.status = legacyPartStatuses.get(part.status) ?? part.status;
      }
    }
    return parsed as ISwapTwapLocalOrder;
  } catch {
    return undefined;
  }
}

function hasCancellationWork(order: ISwapTwapLocalOrder) {
  return Boolean(
    getPendingTwapCancelTxId(order) || order.pendingCancelFailures?.length,
  );
}

export class SimpleDbEntitySwapTwapOrders {
  private readonly mutex = new Mutex();

  private readonly store: ITableStore<ISwapTwapOrderRow>;

  constructor(
    store: ITableStore<ISwapTwapOrderRow> = swapTwapOrdersTableStore,
  ) {
    this.store = store;
  }

  async getTrackedCancellations(): Promise<ISwapTwapLocalOrder[]> {
    const rows = await this.store.list({
      search: { columns: ['payloadJson'], query: 'cancel' },
    });
    const orders: ISwapTwapLocalOrder[] = [];
    for (const row of rows) {
      const order = fromOrderRow(row);
      if (order && hasCancellationWork(order)) orders.push(order);
    }
    return orders;
  }

  @backgroundMethod()
  async getOrders(params: {
    networkId?: string;
    userAddress: string;
    includeDrafts?: boolean;
  }): Promise<ISwapTwapLocalOrder[]> {
    const normalizedAddress = params.userAddress.trim().toLowerCase();
    if (!normalizedAddress) {
      return [];
    }
    const rows = await this.store.getByColumn(
      'userAddressLower',
      normalizedAddress,
    );
    const orders: ISwapTwapLocalOrder[] = [];
    for (const row of rows) {
      if (!params.networkId || row.networkId === params.networkId) {
        const parsed = fromOrderRow(row);
        if (
          parsed &&
          (params.includeDrafts || parsed.isBroadcasted !== false)
        ) {
          orders.push(parsed);
        }
      }
    }
    return orders.toSorted((a, b) => b.createdAt - a.createdAt);
  }

  @backgroundMethod()
  async getOrder(id: string): Promise<ISwapTwapLocalOrder | undefined> {
    const row = await this.store.getById(id);
    return row ? fromOrderRow(row) : undefined;
  }

  @backgroundMethod()
  async upsertOrder(order: ISwapTwapLocalOrder): Promise<void> {
    await this.mutex.runExclusive(async () => {
      await this.store.upsertMany([toOrderRow(order)]);
      const total = await this.store.count();
      if (total > swapTwapOrdersMaxSize) {
        const allRows = await this.store.list({
          orderBy: { column: 'createdAt', direction: 'asc' },
        });
        const excess = allRows.length - swapTwapOrdersMaxSize;
        if (excess > 0) {
          const deleteIds: string[] = [];
          for (const row of allRows) {
            if (deleteIds.length < excess) {
              const parsed = fromOrderRow(row);
              if (
                !parsed ||
                (isSwapTwapOrderEnded(parsed.lastState?.status) &&
                  !hasCancellationWork(parsed))
              ) {
                deleteIds.push(row.id);
              }
            }
          }
          if (deleteIds.length > 0) {
            await this.store.mutateBatch({ deleteIds });
          }
        }
      }
    });
  }

  @backgroundMethod()
  async patchOrder(
    id: string,
    patch:
      | Partial<Omit<ISwapTwapLocalOrder, 'id'>>
      | ((
          existing: ISwapTwapLocalOrder,
        ) => Partial<Omit<ISwapTwapLocalOrder, 'id'>> | undefined),
  ): Promise<ISwapTwapLocalOrder | undefined> {
    return this.mutex.runExclusive(async () => {
      const existingRow = await this.store.getById(id);
      const existing = existingRow ? fromOrderRow(existingRow) : undefined;
      if (!existing) {
        return undefined;
      }
      const resolvedPatch =
        typeof patch === 'function' ? patch(existing) : patch;
      if (!resolvedPatch) {
        return existing;
      }
      const updated: ISwapTwapLocalOrder = {
        ...existing,
        ...resolvedPatch,
        id: existing.id,
      };
      await this.store.upsertMany([toOrderRow(updated)]);
      return updated;
    });
  }

  @backgroundMethod()
  async deleteOrder(id: string): Promise<void> {
    await this.mutex.runExclusive(async () => {
      await this.store.deleteById(id);
    });
  }

  @backgroundMethod()
  async clear(): Promise<void> {
    await this.mutex.runExclusive(async () => {
      await this.store.clear();
    });
  }
}
