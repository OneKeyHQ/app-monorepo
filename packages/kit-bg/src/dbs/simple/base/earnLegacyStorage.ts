import { isNil, isString } from 'lodash';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { storageHub } from '@onekeyhq/shared/src/storage/appStorage';

import { getNativeEarnStorage } from './nativeEarnStorage';
import { getSimpleDbEntityKey } from './simpleDbFacadeCompatibility';

export interface IEarnLegacyStorage {
  getItem: (key: string) => Promise<unknown>;
  setItem?: (key: string, value: any) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
}

/**
 * Resolves the legacy SimpleDB backing store for Earn entities:
 * - Native `bg`: routes through `getNativeEarnStorage()`, which first retires
 *   any leftover `onekey-earn-storage-v1` preview records into `appStorage`
 *   before reading or removing keys from `onekey-app-storage-v1`.
 * - Desktop / Web / Extension: reads and removes keys from
 *   `$webStorageSimpleDB` (`OneKeySimpleDB`) or `appStorage`.
 */
export function getEarnLegacyStorage(
  override?: IEarnLegacyStorage,
): IEarnLegacyStorage {
  if (override) {
    return override;
  }
  const nativeStorage = getNativeEarnStorage();
  if (nativeStorage) {
    return nativeStorage;
  }
  return storageHub.$webStorageSimpleDB || storageHub.appStorage;
}

export function getEarnLegacyEntityKey(
  entityName: 'earnData' | 'earnExtraData' | 'earnOrders' | 'earnFunding',
): string {
  return getSimpleDbEntityKey(entityName);
}

/**
 * Unwraps `{ data: T, updatedAt: number }` envelopes written by legacy
 * `SimpleDbEntityBase`. When `strict` is true (required for `earnFunding`),
 * malformed JSON throws instead of returning `null` so corrupted anti-double-spend
 * records are never silently discarded.
 */
export function parseLegacySimpleDbEnvelope<T>(
  raw: unknown,
  options: { entityName: string; strict?: boolean },
): T | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  let parsed: unknown = raw;
  if (isString(raw)) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      if (options.strict) {
        throw new OneKeyLocalError(
          `simpledb: invalid persisted data (${options.entityName})`,
        );
      }
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    if (options.strict) {
      throw new OneKeyLocalError(
        `simpledb: invalid persisted data (${options.entityName})`,
      );
    }
    return null;
  }
  const envelope = parsed as { data?: T; updatedAt?: number };
  if (!isNil(envelope.updatedAt) || !isNil(envelope.data)) {
    return envelope.data ?? null;
  }
  return parsed as T;
}
