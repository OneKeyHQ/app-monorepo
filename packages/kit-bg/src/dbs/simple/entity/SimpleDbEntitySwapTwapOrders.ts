import { Mutex } from 'async-mutex';

import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import {
  isSwapTwapOrderEnded,
  parseTwapOrderToken,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { ESwapTwapOrderStatus } from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapAllowanceOrder,
  ISwapTwapLocalOrder,
} from '@onekeyhq/shared/types/swap/twapTypes';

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
  tableName: 'swap_twap_orders',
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

// Older snapshots stored SDK parent statuses. Keep the wire validator strict.
const legacyParentStatuses = new Map<string, ESwapTwapOrderStatus>([
  ['open', ESwapTwapOrderStatus.OPEN],
  ['filled', ESwapTwapOrderStatus.FILLED],
  ['partially_filled', ESwapTwapOrderStatus.PARTIALLY_FILLED],
  ['cancelled', ESwapTwapOrderStatus.CANCELLED],
]);

type ITwapOrderQuery = {
  networkId?: string;
  userAddress: string;
  includeDrafts?: boolean;
};

type IStoredTwapOrder = ISwapTwapAllowanceOrder &
  Partial<Pick<ISwapTwapLocalOrder, 'toToken'>>;

function hasBuyToken(
  order: IStoredTwapOrder | undefined,
): order is ISwapTwapLocalOrder {
  return Boolean(order?.toToken);
}

function fromOrderRow(row: ISwapTwapOrderRow): IStoredTwapOrder | undefined {
  try {
    const parsed = JSON.parse(row.payloadJson) as Partial<ISwapTwapLocalOrder>;
    const fromToken = parseTwapOrderToken(parsed?.fromToken);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.id !== 'string' ||
      typeof parsed.networkId !== 'string' ||
      typeof parsed.userAddress !== 'string' ||
      !fromToken
    ) {
      return undefined;
    }
    if (parsed.lastState) {
      const status = legacyParentStatuses.get(parsed.lastState.status);
      if (status) parsed.lastState.status = status;
    }
    return {
      ...parsed,
      fromToken,
      toToken: parseTwapOrderToken(parsed.toToken),
    } as IStoredTwapOrder;
  } catch {
    return undefined;
  }
}

export class SimpleDbEntitySwapTwapOrders {
  private readonly mutex = new Mutex();

  private readonly store: ITableStore<ISwapTwapOrderRow>;

  constructor(
    store: ITableStore<ISwapTwapOrderRow> = swapTwapOrdersTableStore,
  ) {
    this.store = store;
  }

  @backgroundMethod()
  async getOrders(params: ITwapOrderQuery): Promise<ISwapTwapLocalOrder[]> {
    return (await this.getAllowanceOrders(params)).filter(hasBuyToken);
  }

  /**
   * Includes orders whose buy token cannot be read. They are not shown, but they
   * still need their allowance.
   */
  @backgroundMethod()
  async getAllowanceOrders(
    params: ITwapOrderQuery,
  ): Promise<ISwapTwapAllowanceOrder[]> {
    const normalizedAddress = params.userAddress.trim().toLowerCase();
    if (!normalizedAddress) {
      return [];
    }
    const rows = await this.store.getByColumn(
      'userAddressLower',
      normalizedAddress,
    );
    const orders: IStoredTwapOrder[] = [];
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
    const order = row ? fromOrderRow(row) : undefined;
    return hasBuyToken(order) ? order : undefined;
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
              if (!parsed || isSwapTwapOrderEnded(parsed.lastState?.status)) {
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
      if (!hasBuyToken(existing)) {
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
