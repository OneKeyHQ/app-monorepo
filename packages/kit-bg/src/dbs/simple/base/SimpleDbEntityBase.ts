import { Semaphore } from 'async-mutex';
import { cloneDeep, isFunction, isNil, isString } from 'lodash';

import { backgroundMethod } from '@onekeyhq/shared/src/background/backgroundDecorators';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  recordPerpsCensus,
  startPerpsCensusTimer,
} from '@onekeyhq/shared/src/performance/perpsPerfCensus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { storageHub } from '@onekeyhq/shared/src/storage/appStorage';
import type { ITravelModeAwareAsyncStorage } from '@onekeyhq/shared/src/storage/appStorageTypes';
import appStorageUtils from '@onekeyhq/shared/src/storage/appStorageUtils';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import dbPerfMonitor from '@onekeyhq/shared/src/utils/debug/dbPerfMonitor';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';

import {
  type IUnreadableSelfHealLogger,
  getStorageErrorMeta,
  retryUnreadableStorageRead,
} from './retryUnreadableStorageRead';
import { getSimpleDbEntityKey } from './simpleDbFacadeCompatibility';
import { isUnreadableStorageValueError } from './unreadableStorageValueError';

type ISimpleDbEntitySavedData<T> = {
  data: T;
  updatedAt: number;
};

export type ISimpleDbStorage = Pick<
  ITravelModeAwareAsyncStorage,
  'getItem' | 'setItem' | 'removeItem'
>;

export async function withWebEntityLock<T>(
  entityKey: string,
  operation: () => Promise<T>,
): Promise<T> {
  if (!platformEnv.isWeb) return operation();
  const locks = globalThis.navigator?.locks;
  if (!locks) return operation();
  return locks.request(entityKey, operation);
}

function buildSimpleDbRollbackError({
  firstRestoreError,
  originalError,
  retryError,
}: {
  firstRestoreError: unknown;
  originalError?: unknown;
  retryError: unknown;
}) {
  const error = new Error(
    `Failed to restore SimpleDB data after retry: ${
      (retryError as Error | undefined)?.message ?? String(retryError)
    }`,
  ) as Error & {
    cause: {
      firstRestoreError: unknown;
      originalError?: unknown;
      retryError: unknown;
    };
  };
  error.name = 'SimpleDbRollbackError';
  error.cause = { firstRestoreError, originalError, retryError };
  return error;
}

abstract class SimpleDbEntityBase<T> {
  // Do not use appStorageInstance directly, use this.appStorage instead
  appStorage: ISimpleDbStorage;

  constructor(storage?: ISimpleDbStorage) {
    this.appStorage =
      storage ?? (storageHub.$webStorageSimpleDB || storageHub.appStorage);
  }

  mutex = new Semaphore(1);

  abstract readonly entityName: string;

  abstract readonly enableCache: boolean;

  // Default on: this Chromium signature means the record is already
  // unreadable, and builder setRawData cannot repair it. Leaving the dead
  // key blocks the whole entity (and often the app). Matcher + 50/500/1000ms
  // retries + write-overlap veto still avoid transient-IO deletes
  // (OK-59997 / OK-61648). Opt out only for diagnostic loud-fail entities.
  protected readonly enableUnreadableRecordSelfHeal: boolean = true;

  protected readonly rejectInvalidStoredData: boolean = false;

  // Opt-in for entities whose builder callbacks are strictly immutable and
  // return the exact previous reference on no-op updates.
  protected readonly enableReferenceEqualityWriteSkip: boolean = false;

  protected validateStoredData(_data: unknown): void {}

  get entityKey() {
    return getSimpleDbEntityKey(this.entityName);
  }

  // localStorage.getItem may return null if data not exists
  cachedRawData: T | undefined | null;

  private cachedRawDataPromise:
    | Promise<T | undefined | null>
    | undefined
    | null = null;

  private transactionReadSnapshot: { data: T | undefined | null } | undefined;

  updatedAt = 0;

  // Bumped when a persisted write starts so a failing read can tell whether a
  // concurrent setRawData started after the read began.
  private writeSeq = 0;

  // Writes currently awaiting setItem; a failing read must not delete while
  // one is in flight or was in flight when the read began.
  private pendingWrites = 0;

  // Bumped by clearRawDataCache and setRawData so a read that was already in
  // flight cannot re-publish a stale value into the memory cache afterwards.
  private readGeneration = 0;

  // Stays protected and sync: both call sites need the cache cleared within the
  // same tick, and SimpleDbEntityAsyncMethods requires every *public* entity
  // method to be async — widening this would break that contract.
  protected clearRawDataCache() {
    this.readGeneration += 1;
    this.cachedRawData = null;
    this.cachedRawDataPromise = null;
  }

  private logUnreadableSelfHeal: IUnreadableSelfHealLogger = (params) => {
    try {
      defaultLogger.app.storage.simpleDbUnreadableSelfHeal({
        entityName: this.entityName,
        entityKey: this.entityKey,
        ...params,
      });
    } catch (error) {
      // Logging must never block self-heal (e.g. desktopApi not ready yet).
      console.error(
        '[simpleDb self-heal log failed]',
        this.entityName,
        params.phase,
        error,
      );
    }
  };

  @backgroundMethod()
  async getRawData(): Promise<T | undefined | null> {
    const readAdmissionSnapshot = {
      pendingWrites: this.pendingWrites,
      writeSeq: this.writeSeq,
    };
    const environment = await travelModeManager.getRuntimeEnvironment();
    return environment.persistence.run({
      operation: () => this.getRawDataInner(readAdmissionSnapshot),
      onBlocked: () => null,
    });
  }

  private async getRawDataInner(readAdmissionSnapshot?: {
    pendingWrites: number;
    writeSeq: number;
  }): Promise<T | undefined | null> {
    if (this.transactionReadSnapshot) {
      return Promise.resolve(this.transactionReadSnapshot.data);
    }
    if (this.enableCache && !isNil(this.cachedRawData)) {
      return Promise.resolve(this.cachedRawData);
    }
    if (this.cachedRawDataPromise) {
      return this.cachedRawDataPromise;
    }
    this.cachedRawDataPromise = (async () => {
      dbPerfMonitor.logSimpleDbCall('getRawData', this.entityName);
      const writeSeqBefore = readAdmissionSnapshot?.writeSeq ?? this.writeSeq;
      const pendingWritesBefore =
        readAdmissionSnapshot?.pendingWrites ?? this.pendingWrites;
      const readGenerationBefore = this.readGeneration;
      let savedDataStr: string | null = null;
      try {
        savedDataStr = await this.appStorage.getItem(this.entityKey);
      } catch (error) {
        if (
          // Desktop persistent entities share a store. An unreadable value
          // is not permission to erase settings, history, or signing state.
          platformEnv.isDesktop ||
          !this.enableUnreadableRecordSelfHeal ||
          !isUnreadableStorageValueError(error)
        ) {
          throw error;
        }
        const meta = getStorageErrorMeta(error);
        this.logUnreadableSelfHeal({
          phase: 'detected',
          errorName: meta.errorName,
          errorMessage: meta.errorMessage,
        });
        // Backoff retries, then drop the dead record so builder-based
        // setRawData can rebuild it. Use appStorage directly — clearRawData()
        // would deadlock on the shared mutex. Any write overlapping this read
        // vetoes the delete: pending at read start, still pending now, or
        // started since.
        savedDataStr = await retryUnreadableStorageRead({
          read: () => this.appStorage.getItem(this.entityKey),
          shouldDelete: () =>
            pendingWritesBefore === 0 &&
            this.pendingWrites === 0 &&
            this.writeSeq === writeSeqBefore,
          onDelete: async () => {
            await this.appStorage
              .removeItem(this.entityKey)
              .catch(() => undefined);
          },
          errorMeta: meta,
          log: (entry) => this.logUnreadableSelfHeal(entry),
        });
      }
      let updatedAt = 0;
      // @ts-ignore
      let data: T | undefined | null;
      if (isString(savedDataStr)) {
        try {
          const savedData = JSON.parse(
            savedDataStr,
          ) as ISimpleDbEntitySavedData<T>;
          data = savedData?.data;
          updatedAt = savedData?.updatedAt;
        } catch (err) {
          if (this.rejectInvalidStoredData) {
            // Parser errors can contain fragments of the persisted secrets.
            throw new OneKeyLocalError(
              `simpledb: invalid persisted data (${this.entityName})`,
            );
          }
          console.error(err);
          data = null;
        }
      } else {
        const savedDataObj = savedDataStr as unknown as
          | {
              data: T | undefined;
              updatedAt: number;
            }
          | undefined
          | null;
        if (!isNil(savedDataObj?.updatedAt) || !isNil(savedDataObj?.data)) {
          updatedAt = savedDataObj?.updatedAt;
          data = savedDataObj?.data;
        } else {
          data = savedDataObj as any;
        }
      }
      if (savedDataStr !== null && savedDataStr !== undefined) {
        this.validateStoredData(data);
      }
      this.updatedAt = updatedAt ?? 0;
      // Skip the cache when clearRawData ran while this read was in flight,
      // otherwise the stale value would resurrect the just-cleared record on
      // the next builder-based write.
      if (this.enableCache && this.readGeneration === readGenerationBefore) {
        this.cachedRawData = data;
      }
      return data;
    })().finally(() => {
      this.cachedRawDataPromise = null;
    });
    return this.cachedRawDataPromise;
  }

  @backgroundMethod()
  async setRawData(
    dataOrBuilder:
      | T
      | ((rawData: T | null | undefined) => T)
      | ((rawData: T | null | undefined) => Promise<T>),
  ): Promise<T | undefined> {
    const write = () => this.setRawDataWithCommitGuard(dataOrBuilder);
    return resetUtils.simpleDbCredentialEntities.includes(this.entityName)
      ? resetUtils.runSimpleDbCredentialWrite(write)
      : write();
  }

  protected async setRawDataWithCommitGuard(
    dataOrBuilder:
      | T
      | ((rawData: T | null | undefined) => T)
      | ((rawData: T | null | undefined) => Promise<T>),
    assertCanCommit?: () => void,
    // Runs under the entity mutex only after storage accepted the write.
    onCommitted?: (data: T) => void,
  ): Promise<T | undefined> {
    const environment = await travelModeManager.getRuntimeEnvironment();
    return environment.persistence.run({
      operation: () =>
        this.mutex.runExclusive(async () => {
          assertCanCommit?.();
          const updatedAt = Date.now();
          let data: T | undefined;

          if (isFunction(dataOrBuilder)) {
            const rawData = await this.getRawDataInner();
            assertCanCommit?.();
            data = await dataOrBuilder(
              platformEnv.isDesktop && !this.enableReferenceEqualityWriteSkip
                ? cloneDeep(rawData)
                : rawData,
            );
            if (
              this.enableReferenceEqualityWriteSkip &&
              rawData !== null &&
              rawData !== undefined &&
              Object.is(data, rawData)
            ) {
              if (this.enableCache) {
                this.cachedRawData = data;
              }
              this.cachedRawDataPromise = null;
              onCommitted?.(data);
              return data;
            }
          } else {
            data = dataOrBuilder;
          }

          this.validateStoredData(data);

          // The lock, read and builder can all yield after the caller's check.
          // Admit the write only while its owner is still current.
          assertCanCommit?.();
          if (this.enableCache && !platformEnv.isDesktop) {
            this.cachedRawData = data;
          }
          this.cachedRawDataPromise = null;
          const savedData: ISimpleDbEntitySavedData<T> = {
            data,
            updatedAt,
          };

          dbPerfMonitor.logSimpleDbCall('setRawData', this.entityName);
          this.writeSeq += 1;
          this.readGeneration += 1;
          this.pendingWrites += 1;
          try {
            const stopSerializeTimer = startPerpsCensusTimer(
              `bg.simpledb.${this.entityName}.serializeMs`,
            );
            const serialized =
              appStorageUtils.canSaveAsObject() && !isString(savedData)
                ? (savedData as any)
                : JSON.stringify(savedData);
            stopSerializeTimer();
            if (typeof serialized === 'string') {
              recordPerpsCensus(
                `bg.simpledb.${this.entityName}.writeChars`,
                serialized.length,
              );
            }
            const stopWriteTimer = startPerpsCensusTimer(
              `bg.simpledb.${this.entityName}.setItemMs`,
            );
            await this.appStorage.setItem(this.entityKey, serialized);
            stopWriteTimer();
          } catch (error) {
            if (platformEnv.isDesktop) this.clearRawDataCache();
            throw error;
          } finally {
            this.pendingWrites -= 1;
          }

          // A refused desktop write must not make an unreadable record look
          // recovered from memory when the same entity is read again.
          if (this.enableCache && platformEnv.isDesktop) {
            this.cachedRawData = data;
          }
          this.updatedAt = updatedAt;
          onCommitted?.(data);
          return data;
        }),
      onBlocked: () => undefined,
    });
  }

  protected async setRawDataTransaction({
    afterPublish,
    beforePublish,
    build,
    shouldCommit,
  }: {
    afterPublish?: (data: T) => boolean;
    beforePublish?: (data: T) => Promise<boolean> | boolean;
    build: (
      rawData: T | null | undefined,
    ) => Promise<{ data: T } | undefined> | { data: T } | undefined;
    shouldCommit: () => boolean;
  }): Promise<{
    committed: boolean;
    data: T | null | undefined;
    previousData: T | null | undefined;
  }> {
    const environment = await travelModeManager.getRuntimeEnvironment();
    return environment.persistence.run({
      onBlocked: () => ({ committed: false, data: null, previousData: null }),
      operation: () =>
        this.mutex.runExclusive(async () => {
          const previousData = await this.getRawDataInner();
          const previousUpdatedAt = this.updatedAt;
          const next = await build(
            platformEnv.isDesktop ? cloneDeep(previousData) : previousData,
          );
          if (!next || !shouldCommit()) {
            return {
              committed: false,
              data: previousData,
              previousData,
            };
          }

          const updatedAt = Date.now();
          const savedData: ISimpleDbEntitySavedData<T> = {
            data: next.data,
            updatedAt,
          };
          const previousSavedData: ISimpleDbEntitySavedData<T> | undefined =
            !isNil(previousData)
              ? {
                  data: previousData as T,
                  updatedAt: previousUpdatedAt,
                }
              : undefined;
          const serializeSavedData = (
            value: ISimpleDbEntitySavedData<T>,
          ): string =>
            appStorageUtils.canSaveAsObject() && !isString(value)
              ? (value as unknown as string)
              : JSON.stringify(value);
          let restoreCompleted = false;
          let restoreStarted = false;
          let shouldRestore = false;
          const restorePreviousData = async () => {
            this.transactionReadSnapshot = { data: previousData };
            if (this.enableCache) {
              this.cachedRawData = previousData;
            }
            this.cachedRawDataPromise = null;
            this.updatedAt = previousUpdatedAt;
            this.writeSeq += 1;
            this.readGeneration += 1;
            if (previousSavedData) {
              await this.appStorage.setItem(
                this.entityKey,
                serializeSavedData(previousSavedData),
              );
            } else {
              await this.appStorage.removeItem(this.entityKey);
            }
            restoreCompleted = true;
          };
          const restorePreviousDataWithRetry = async (
            originalError?: unknown,
          ) => {
            restoreStarted = true;
            try {
              await restorePreviousData();
            } catch (firstRestoreError) {
              try {
                await restorePreviousData();
              } catch (retryError) {
                // The rejected value may still be on disk. Drop the optimistic
                // rollback cache so the next read observes persistent truth.
                this.clearRawDataCache();
                throw buildSimpleDbRollbackError({
                  firstRestoreError,
                  originalError,
                  retryError,
                });
              }
            }
          };
          const buildRejectedResult = () => ({
            committed: false,
            data: previousData,
            previousData,
          });

          // Keep readers on the pre-transaction snapshot until both persistence
          // and the caller's cancellation check have completed.
          this.transactionReadSnapshot = { data: previousData };
          this.cachedRawDataPromise = null;
          dbPerfMonitor.logSimpleDbCall('setRawData', this.entityName);
          this.writeSeq += 1;
          this.readGeneration += 1;
          this.pendingWrites += 1;
          try {
            shouldRestore = !platformEnv.isDesktop;
            await this.appStorage.setItem(
              this.entityKey,
              serializeSavedData(savedData),
            );
            shouldRestore = true;

            // A background RPC that arrived while setItem was pending runs on a
            // task, not a promise microtask. Yield one task before the final guard
            // so its synchronous cancellation intent is observable here.
            await new Promise<void>((resolve) => {
              setTimeout(resolve, 0);
            });

            if (!shouldCommit()) {
              await restorePreviousDataWithRetry();
              return buildRejectedResult();
            }
            if (beforePublish && !(await beforePublish(next.data))) {
              await restorePreviousDataWithRetry();
              return buildRejectedResult();
            }
            if (!shouldCommit()) {
              await restorePreviousDataWithRetry();
              return buildRejectedResult();
            }

            if (this.enableCache) {
              this.cachedRawData = next.data;
            }
            this.cachedRawDataPromise = null;
            this.updatedAt = updatedAt;
            this.transactionReadSnapshot = undefined;
            if (afterPublish && !afterPublish(next.data)) {
              await restorePreviousDataWithRetry();
              return buildRejectedResult();
            }
            return {
              committed: true,
              data: next.data,
              previousData,
            };
          } catch (error) {
            // A rollback invoked from the guarded path is still inside this try.
            // If its first storage write fails, retry it here instead of treating
            // the attempted rollback as complete and leaving rejected data on disk.
            try {
              if (shouldRestore && !restoreCompleted && !restoreStarted) {
                await restorePreviousDataWithRetry(error);
              }
            } finally {
              if (platformEnv.isDesktop) this.clearRawDataCache();
            }
            throw error;
          } finally {
            this.pendingWrites -= 1;
            this.transactionReadSnapshot = undefined;
          }
        }),
    });
  }

  // Entities that keep data outside their record clear it here, under the
  // same mutex as the record removal, so no in-flight write can restore it.
  protected onClearRawDataLocked(): void {}

  @backgroundMethod()
  async clearRawData(): Promise<void> {
    // Share the entity mutex with setRawData so a "Clear cache" can't interleave
    // with an in-flight setRawData. Without it, a setRawData builder that already
    // captured the old rawData would still setItem() AFTER this removeItem(),
    // resurrecting the just-cleared cache (reading the in-mutex rawData inside the
    // builder only closes the other half of the race — where clear lands before
    // the builder's getRawData). Serializing clear and write makes them atomic:
    // clear either fully precedes a setRawData (its builder then reads empty) or
    // fully follows it (it removes what was just written). Safe from re-entrancy —
    // nothing inside calls setRawData/clearRawData.
    const environment = await travelModeManager.getRuntimeEnvironment();
    return environment.persistence.run({
      operation: () =>
        this.mutex.runExclusive(async () => {
          if (this.enableCache) {
            this.clearRawDataCache();
          }
          this.onClearRawDataLocked();
          return this.appStorage.removeItem(this.entityKey);
        }),
      onBlocked: () => undefined,
    });
  }
}
export { SimpleDbEntityBase };
