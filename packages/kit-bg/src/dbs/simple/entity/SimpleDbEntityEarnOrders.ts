import { Mutex } from 'async-mutex';
import { isFunction } from 'lodash';

import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import type { IEarnOrderTrackingInfo } from '@onekeyhq/shared/types/staking';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import {
  getEarnLegacyEntityKey,
  getEarnLegacyStorage,
  parseLegacySimpleDbEnvelope,
} from '../base/earnLegacyStorage';
import { createTableStore } from '../tableStore/createTableStore';

import type { IEarnLegacyStorage } from '../base/earnLegacyStorage';
import type { ITableMutateBatchParams, ITableStore } from '../tableStore/types';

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

interface IEarnOrderRow {
  orderId: string;
  networkId: string;
  txId: string;
  isTxMapped: number;
  status: string;
  updatedAt: number;
  createdAt: number;
  recordAttemptId?: string;
  payloadJson: string;
}

interface IEarnOrderPayload {
  previousTxIds: string[];
  stakingLabel?: IEarnOrderTrackingInfo['stakingLabel'];
  stakingProtocol?: IEarnOrderTrackingInfo['stakingProtocol'];
  stakingTags?: IEarnOrderTrackingInfo['stakingTags'];
}

const MAX_ORDINARY_TERMINAL_ORDERS = 512;
const TERMINAL_ORDER_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * Row-oriented table store for Earn order tracking (`earnOrders`):
 * - Native (`iOS` / `Android` `bg`): `@op-engineering/op-sqlite` with `WAL`,
 *   `mmap_size = 0`, and bounded 4 MiB page cache.
 * - Desktop / Web / Extension (`bg`): browser-native IndexedDB (`onekey-table-store-earn_orders-v1`).
 * - One-time verified legacy migration imports all in-flight, cooldown, and
 *   recent orders from `simple_db_v5:earnOrders` before removing the shared-MMKV key.
 */
const earnOrdersTableStore = createTableStore<IEarnOrderRow>({
  tableName: 'earn_orders',
  primaryKey: 'orderId',
  columns: {
    orderId: 'TEXT',
    networkId: 'TEXT',
    txId: 'TEXT',
    isTxMapped: 'INTEGER',
    status: 'TEXT',
    updatedAt: 'INTEGER',
    createdAt: 'INTEGER',
    recordAttemptId: 'TEXT',
    payloadJson: 'TEXT',
  },
  indexes: ['txId', 'status', 'updatedAt', 'recordAttemptId'],
  defaultOrderBy: { column: 'updatedAt', direction: 'desc' },
});

function toEarnOrderRow(
  item: IEarnOrderItem,
  isTxMapped: boolean,
): IEarnOrderRow {
  const payload: IEarnOrderPayload = {
    previousTxIds: Array.isArray(item.previousTxIds) ? item.previousTxIds : [],
    ...(item.stakingLabel !== undefined
      ? { stakingLabel: item.stakingLabel }
      : {}),
    ...(item.stakingProtocol !== undefined
      ? { stakingProtocol: item.stakingProtocol }
      : {}),
    ...(item.stakingTags !== undefined
      ? { stakingTags: item.stakingTags }
      : {}),
  };
  return {
    orderId: item.orderId,
    networkId: item.networkId,
    txId: item.txId,
    isTxMapped: isTxMapped ? 1 : 0,
    status: item.status,
    updatedAt: item.updatedAt,
    createdAt: item.createdAt,
    ...(item.recordAttemptId !== undefined
      ? { recordAttemptId: item.recordAttemptId }
      : {}),
    payloadJson: JSON.stringify(payload),
  };
}

function fromEarnOrderRow(row: IEarnOrderRow): IEarnOrderItem {
  let payload: IEarnOrderPayload = { previousTxIds: [] };
  if (typeof row.payloadJson === 'string' && row.payloadJson.length > 0) {
    try {
      const parsed = JSON.parse(row.payloadJson) as Partial<IEarnOrderPayload>;
      if (parsed && typeof parsed === 'object') {
        payload = {
          previousTxIds: Array.isArray(parsed.previousTxIds)
            ? parsed.previousTxIds.filter(
                (id): id is string => typeof id === 'string',
              )
            : [],
          ...(parsed.stakingLabel !== undefined
            ? { stakingLabel: parsed.stakingLabel }
            : {}),
          ...(parsed.stakingProtocol !== undefined
            ? { stakingProtocol: parsed.stakingProtocol }
            : {}),
          ...(Array.isArray(parsed.stakingTags)
            ? { stakingTags: parsed.stakingTags }
            : {}),
        };
      }
    } catch {
      payload = { previousTxIds: [] };
    }
  }
  return {
    orderId: row.orderId,
    networkId: row.networkId,
    txId: row.txId,
    previousTxIds: payload.previousTxIds,
    status: row.status as EDecodedTxStatus,
    updatedAt: row.updatedAt,
    createdAt: row.createdAt,
    ...(payload.stakingLabel !== undefined
      ? { stakingLabel: payload.stakingLabel }
      : {}),
    ...(payload.stakingProtocol !== undefined
      ? { stakingProtocol: payload.stakingProtocol }
      : {}),
    ...(payload.stakingTags !== undefined
      ? { stakingTags: payload.stakingTags }
      : {}),
    ...(row.recordAttemptId !== undefined
      ? { recordAttemptId: row.recordAttemptId }
      : {}),
  };
}

function isValidLegacyOrderItem(
  orderId: string,
  value: unknown,
): value is IEarnOrderItem {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const item = value as Partial<IEarnOrderItem>;
  return (
    typeof orderId === 'string' &&
    orderId.length > 0 &&
    typeof item.orderId === 'string' &&
    item.orderId === orderId &&
    typeof item.networkId === 'string' &&
    item.networkId.length > 0 &&
    typeof item.txId === 'string' &&
    item.txId.length > 0 &&
    typeof item.status === 'string'
  );
}

function buildRowsFromLegacyStructure(
  structure: IEarnOrderDBStructure | null | undefined,
): IEarnOrderRow[] {
  if (!structure || typeof structure !== 'object' || !structure.data) {
    return [];
  }
  const txMap =
    structure.txIdToOrderIdMap && typeof structure.txIdToOrderIdMap === 'object'
      ? structure.txIdToOrderIdMap
      : {};
  const rows: IEarnOrderRow[] = [];
  for (const [orderId, rawOrder] of Object.entries(structure.data)) {
    if (isValidLegacyOrderItem(orderId, rawOrder)) {
      const createdAt =
        typeof rawOrder.createdAt === 'number' ? rawOrder.createdAt : 0;
      const updatedAt =
        typeof rawOrder.updatedAt === 'number' ? rawOrder.updatedAt : createdAt;
      const normalized: IEarnOrderItem = {
        ...rawOrder,
        previousTxIds: Array.isArray(rawOrder.previousTxIds)
          ? rawOrder.previousTxIds
          : [],
        createdAt,
        updatedAt,
      };
      const isTxMapped = txMap[normalized.txId] === orderId;
      rows.push(toEarnOrderRow(normalized, isTxMapped));
    }
  }
  return rows;
}

function toLegacyStructure(
  rows: readonly IEarnOrderRow[],
): IEarnOrderDBStructure {
  const data: Record<string, IEarnOrderItem> = {};
  const txIdToOrderIdMap: Record<string, string> = {};
  for (const row of rows) {
    const item = fromEarnOrderRow(row);
    data[item.orderId] = item;
    if (row.isTxMapped === 1) {
      txIdToOrderIdMap[item.txId] = item.orderId;
    }
  }
  return { data, txIdToOrderIdMap };
}

function collectPrunedTerminalOrderIds(
  rows: readonly IEarnOrderRow[],
  keepOrderId: string,
): string[] {
  const terminal = rows.filter(
    (row) =>
      !row.recordAttemptId &&
      (row.status === EDecodedTxStatus.Confirmed ||
        row.status === EDecodedTxStatus.Failed),
  );
  const cutoff = Date.now() - TERMINAL_ORDER_TTL_MS;
  let kept = terminal.some((row) => row.orderId === keepOrderId) ? 1 : 0;
  const sorted = terminal.toSorted(
    (first, second) =>
      (second.updatedAt ?? second.createdAt ?? 0) -
      (first.updatedAt ?? first.createdAt ?? 0),
  );
  const deleteIds: string[] = [];
  for (const row of sorted) {
    if (row.orderId !== keepOrderId) {
      const updatedAt = row.updatedAt ?? row.createdAt;
      if (
        kept < MAX_ORDINARY_TERMINAL_ORDERS &&
        (updatedAt === undefined || updatedAt > cutoff)
      ) {
        kept += 1;
      } else {
        deleteIds.push(row.orderId);
      }
    }
  }
  return deleteIds;
}

export class SimpleDbEntityEarnOrders {
  private readonly mutex = new Mutex();

  private readonly store: ITableStore<IEarnOrderRow>;

  private readonly legacyStorage?: IEarnLegacyStorage;

  private legacyMigrated = false;

  constructor(options?: {
    store?: ITableStore<IEarnOrderRow>;
    legacyStorage?: IEarnLegacyStorage;
  }) {
    this.store = options?.store ?? earnOrdersTableStore;
    this.legacyStorage = options?.legacyStorage;
  }

  private async ensureLegacyMigratedLocked(): Promise<void> {
    if (this.legacyMigrated) {
      return;
    }
    const environment = await travelModeManager.getRuntimeEnvironment();
    await environment.persistence.run({
      operation: async () => {
        if (this.legacyMigrated) {
          return;
        }
        const legacyStorage = getEarnLegacyStorage(this.legacyStorage);
        const legacyKey = getEarnLegacyEntityKey('earnOrders');
        const legacyRaw = await legacyStorage.getItem(legacyKey);
        if (legacyRaw === null || legacyRaw === undefined) {
          this.legacyMigrated = true;
          return;
        }

        const legacyData = parseLegacySimpleDbEnvelope<IEarnOrderDBStructure>(
          legacyRaw,
          {
            entityName: 'earnOrders',
          },
        );
        const legacyRows = buildRowsFromLegacyStructure(legacyData);

        if (legacyRows.length > 0) {
          const existingRows = await this.store.list();
          const existingIds = new Set(existingRows.map((row) => row.orderId));
          const claimedMappedTxs = new Set(
            existingRows
              .filter((row) => row.isTxMapped === 1)
              .map((row) => row.txId),
          );
          const rowsToImport = legacyRows
            .filter((row) => !existingIds.has(row.orderId))
            .map((row) =>
              row.isTxMapped === 1 && claimedMappedTxs.has(row.txId)
                ? { ...row, isTxMapped: 0 }
                : row,
            );
          if (rowsToImport.length > 0) {
            const committed = await this.commitRows({ rows: rowsToImport });
            if (!committed) {
              throw new OneKeyLocalError(
                'Earn orders migration write was blocked',
              );
            }
          }
          const expectedMinCount = existingIds.size + rowsToImport.length;
          const actualCount = await this.store.count();
          if (actualCount < expectedMinCount) {
            throw new OneKeyLocalError(
              'Earn orders migration row count verification failed',
            );
          }
        }

        await legacyStorage.removeItem(legacyKey);
        this.legacyMigrated = true;
      },
      onBlocked: () => undefined,
    });
  }

  private async ensureLegacyMigrated(): Promise<void> {
    if (this.legacyMigrated) {
      return;
    }
    await this.mutex.runExclusive(async () => {
      await this.ensureLegacyMigratedLocked();
    });
  }

  protected async commitRows(
    params: ITableMutateBatchParams<IEarnOrderRow>,
  ): Promise<boolean> {
    return this.store.mutateBatch(params);
  }

  @backgroundMethod()
  async getRawData(): Promise<IEarnOrderDBStructure | null> {
    await this.ensureLegacyMigrated();
    const rows = await this.store.list();
    return toLegacyStructure(rows);
  }

  @backgroundMethod()
  async setRawData(
    dataOrBuilder:
      | IEarnOrderDBStructure
      | ((
          rawData: IEarnOrderDBStructure | null | undefined,
        ) => IEarnOrderDBStructure | Promise<IEarnOrderDBStructure>),
  ): Promise<IEarnOrderDBStructure | undefined> {
    return this.mutex.runExclusive(async () => {
      await this.ensureLegacyMigratedLocked();
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          const current = isFunction(dataOrBuilder)
            ? toLegacyStructure(await this.store.list())
            : undefined;
          const next = isFunction(dataOrBuilder)
            ? await dataOrBuilder(current)
            : dataOrBuilder;
          const rows = buildRowsFromLegacyStructure(next);
          await this.store.replaceAll(rows);
          return toLegacyStructure(rows);
        },
        onBlocked: () => undefined,
      });
    });
  }

  @backgroundMethod()
  async clearRawData(): Promise<void> {
    await this.mutex.runExclusive(async () => {
      await this.store.clear();
      const environment = await travelModeManager.getRuntimeEnvironment();
      await environment.persistence.run({
        operation: async () => {
          this.legacyMigrated = true;
          try {
            await getEarnLegacyStorage(this.legacyStorage).removeItem(
              getEarnLegacyEntityKey('earnOrders'),
            );
          } catch {
            // Ignore cleanup failure for absent legacy key.
          }
        },
        onBlocked: () => undefined,
      });
    });
  }

  @backgroundMethod()
  async addOrder(
    order: IAddEarnOrderParams,
    options?: {
      preserveExistingTx?: boolean;
      recordAttemptId?: string;
      retryLocalFailure?: boolean;
    },
  ): Promise<boolean | undefined> {
    return this.mutex.runExclusive(async () => {
      await this.ensureLegacyMigratedLocked();
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          const [existingRow, sameTxRows, sameAttemptRows] = await Promise.all([
            this.store.getById(order.orderId),
            this.store.getByColumn('txId', order.txId),
            options?.recordAttemptId
              ? this.store.getByColumn(
                  'recordAttemptId',
                  options.recordAttemptId,
                )
              : Promise.resolve([]),
          ]);

          const existing = existingRow
            ? fromEarnOrderRow(existingRow)
            : undefined;
          const mappedRow = sameTxRows.find((row) => row.isTxMapped === 1);
          const mappedOrderId = mappedRow?.orderId;
          const attemptId = options?.recordAttemptId;

          if (
            attemptId &&
            sameAttemptRows.some(
              (entry) =>
                entry.orderId !== order.orderId ||
                entry.networkId !== order.networkId ||
                entry.txId !== order.txId,
            )
          ) {
            return false;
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
              return false;
            }
          }

          if (
            existing?.networkId === order.networkId &&
            existing.previousTxIds?.includes(order.txId)
          ) {
            return false;
          }

          if (
            existing?.networkId === order.networkId &&
            existing.txId === order.txId &&
            (!mappedOrderId || mappedOrderId === order.orderId)
          ) {
            const updatedExisting: IEarnOrderItem = {
              ...existing,
              stakingLabel: existing.stakingLabel ?? order.stakingLabel,
              stakingProtocol:
                existing.stakingProtocol ?? order.stakingProtocol,
              stakingTags: order.stakingTags?.length
                ? [
                    ...new Set([
                      ...(existing.stakingTags ?? []),
                      ...order.stakingTags,
                    ]),
                  ]
                : existing.stakingTags,
            };
            const committed = await this.commitRows({
              rows: [toEarnOrderRow(updatedExisting, true)],
            });
            return committed ? true : undefined;
          }

          const now = Date.now();
          const nextItem: IEarnOrderItem = {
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

          const rowsToWrite: IEarnOrderRow[] = [];
          for (const conflictingRow of sameTxRows) {
            if (
              conflictingRow.orderId !== order.orderId &&
              conflictingRow.isTxMapped === 1
            ) {
              rowsToWrite.push({ ...conflictingRow, isTxMapped: 0 });
            }
          }
          rowsToWrite.push(toEarnOrderRow(nextItem, true));

          const allRows = await this.store.list();
          const projectedRows = [
            ...allRows.filter(
              (row) =>
                row.orderId !== order.orderId &&
                !rowsToWrite.some((u) => u.orderId === row.orderId),
            ),
            ...rowsToWrite,
          ];
          const deleteIds = collectPrunedTerminalOrderIds(
            projectedRows,
            order.orderId,
          );
          const deleteIdSet = new Set(deleteIds);
          const filteredRows = rowsToWrite.filter(
            (u) => !deleteIdSet.has(u.orderId),
          );

          const committed = await this.commitRows({
            rows: filteredRows,
            deleteIds,
          });
          if (!committed) {
            return undefined;
          }
          return true;
        },
        onBlocked: () => undefined,
      });
    });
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

    return this.mutex.runExclusive(async () => {
      await this.ensureLegacyMigratedLocked();
      const environment = await travelModeManager.getRuntimeEnvironment();
      return environment.persistence.run({
        operation: async () => {
          const currentMatches = await this.store.getByColumn(
            'txId',
            currentTxId,
          );
          const targetRow = currentMatches.find((row) => row.isTxMapped === 1);
          if (!targetRow) {
            return { success: false };
          }

          const order = fromEarnOrderRow(targetRow);
          const { orderId } = order;
          if (
            order.txId !== currentTxId ||
            (expectedOrderId && orderId !== expectedOrderId) ||
            (expectedNetworkId && order.networkId !== expectedNetworkId) ||
            (expectedRecordAttemptId &&
              order.recordAttemptId !== expectedRecordAttemptId) ||
            (expectedOrderId &&
              order.status !== EDecodedTxStatus.Pending &&
              order.status !== status)
          ) {
            return { success: false };
          }

          if (newTxId && newTxId !== currentTxId) {
            const newTxMatches = await this.store.getByColumn('txId', newTxId);
            const conflictingMapped = newTxMatches.find(
              (row) => row.isTxMapped === 1 && row.orderId !== orderId,
            );
            if (conflictingMapped) {
              return { success: false };
            }
          }

          const nextOrder: IEarnOrderItem =
            newTxId && newTxId !== currentTxId
              ? {
                  ...order,
                  txId: newTxId,
                  previousTxIds: [...(order.previousTxIds || []), currentTxId],
                  status,
                  updatedAt: Date.now(),
                }
              : {
                  ...order,
                  status,
                  updatedAt: Date.now(),
                };

          const nextRow = toEarnOrderRow(nextOrder, true);
          const allRows = await this.store.list();
          const projectedRows = [
            ...allRows.filter((row) => row.orderId !== orderId),
            nextRow,
          ];
          const deleteIds = collectPrunedTerminalOrderIds(
            projectedRows,
            orderId,
          );

          const committed = await this.commitRows({
            rows: [nextRow],
            deleteIds,
          });
          if (!committed) {
            return { success: false };
          }

          const lookupTxId = newTxId || currentTxId;
          const verifiedMatches = await this.store.getByColumn(
            'txId',
            lookupTxId,
          );
          const verifiedRow = verifiedMatches.find(
            (row) => row.isTxMapped === 1 && row.txId === lookupTxId,
          );
          const updatedOrder = verifiedRow
            ? fromEarnOrderRow(verifiedRow)
            : undefined;

          return {
            success:
              updatedOrder?.status === status &&
              (!expectedOrderId || updatedOrder.orderId === expectedOrderId) &&
              (!expectedNetworkId ||
                updatedOrder.networkId === expectedNetworkId) &&
              (!expectedRecordAttemptId ||
                updatedOrder.recordAttemptId === expectedRecordAttemptId),
            order: updatedOrder,
          };
        },
        onBlocked: () => ({ success: false }),
      });
    });
  }

  @backgroundMethod()
  async getOrderByTxId(txId: string): Promise<IEarnOrderItem | undefined> {
    await this.ensureLegacyMigrated();
    const matches = await this.store.getByColumn('txId', txId);
    const mappedRow = matches.find(
      (row) => row.isTxMapped === 1 && row.txId === txId,
    );
    return mappedRow ? fromEarnOrderRow(mappedRow) : undefined;
  }
}
