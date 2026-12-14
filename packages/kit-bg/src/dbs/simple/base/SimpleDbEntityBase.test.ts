import { CanceledError } from 'axios';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { TravelModeManager } from '@onekeyhq/shared/src/travelMode/TravelModeManager';
import { waitAsync } from '@onekeyhq/shared/src/utils/promiseUtils';

import {
  UNREADABLE_SELF_HEAL_MAX_RETRIES,
  getUnreadableSelfHealDelayMs,
} from './retryUnreadableStorageRead';
import { SimpleDbEntityBase } from './SimpleDbEntityBase';

/*
yarn jest packages/kit-bg/src/dbs/simple/base/SimpleDbEntityBase.test.ts
*/

jest.mock('@onekeyhq/shared/src/utils/promiseUtils', () => {
  const actual = jest.requireActual(
    '@onekeyhq/shared/src/utils/promiseUtils',
  ) as typeof import('@onekeyhq/shared/src/utils/promiseUtils');
  return {
    ...actual,
    waitAsync: jest.fn(async () => undefined),
  };
});

const waitAsyncMock = waitAsync as jest.MockedFunction<typeof waitAsync>;

// Single configurable entity over controllable in-memory appStorage mocks —
// oxlint allows one class per file, so cache/self-heal variants are options.
class TestEntity extends SimpleDbEntityBase<{ v: number }> {
  override readonly entityName: string;

  override readonly enableCache: boolean;

  protected override readonly enableUnreadableRecordSelfHeal: boolean;

  protected override readonly enableReferenceEqualityWriteSkip: boolean;

  async writeWithGuard(
    builder: () => { v: number } | Promise<{ v: number }>,
    guard: () => void,
  ) {
    return this.setRawDataWithCommitGuard(async () => builder(), guard);
  }

  constructor({
    name = 'test-entity',
    enableCache = false,
    selfHeal = true,
    referenceEqualityWriteSkip = false,
  }: {
    name?: string;
    enableCache?: boolean;
    selfHeal?: boolean;
    referenceEqualityWriteSkip?: boolean;
  } = {}) {
    super();
    this.entityName = name;
    this.enableCache = enableCache;
    this.enableUnreadableRecordSelfHeal = selfHeal;
    this.enableReferenceEqualityWriteSkip = referenceEqualityWriteSkip;
  }

  async runTransaction({
    afterPublish,
    beforePublish,
    build,
    shouldCommit,
  }: {
    afterPublish?: (data: { v: number }) => boolean;
    beforePublish?: (data: { v: number }) => Promise<boolean> | boolean;
    build: (
      rawData: { v: number } | null | undefined,
    ) => Promise<{ data: { v: number } } | undefined>;
    shouldCommit: () => boolean;
  }) {
    return this.setRawDataTransaction({
      afterPublish,
      beforePublish,
      build,
      shouldCommit,
    });
  }
}

const expectedHealGetItemCalls = 1 + UNREADABLE_SELF_HEAL_MAX_RETRIES;

describe('SimpleDbEntityBase request commit guard', () => {
  it('rejects a stale queued writer after acquiring the entity lock', async () => {
    const entity = new TestEntity();
    const setItem = jest.fn(async () => undefined);
    entity.appStorage = {
      ...entity.appStorage,
      getItem: jest.fn(async () => null),
      setItem,
    };
    const [, release] = await entity.mutex.acquire();
    let current = true;
    const builder = jest.fn(() => ({ v: 1 }));
    const pending = entity.writeWithGuard(builder, () => {
      if (!current) throw new CanceledError('owner expired');
    });
    const rejected = (async () => {
      await expect(pending).rejects.toThrow('owner expired');
    })();
    current = false;
    release();
    await rejected;
    expect(builder).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    await entity.setRawData({ v: 2 });
    expect(setItem).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    'holds reads through record removal, with deletion failure = %s',
    async (fail) => {
      const entity = new TestEntity({ enableCache: true });
      let release!: () => void;
      let onRemove!: () => void;
      const removing = new Promise<void>((resolve) => {
        onRemove = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let stored: string | null = JSON.stringify({
        updatedAt: 1,
        data: { v: 9 },
      });
      const error = new Error('delete failed');
      entity.appStorage = {
        getItem: jest.fn(async () => stored),
        setItem: jest.fn(async () => undefined),
        async removeItem() {
          onRemove();
          await gate;
          if (fail) throw error;
          stored = null;
        },
      };
      const clearing = entity.clearRawData();
      await removing;
      const read = entity.getRawData();
      await Promise.resolve();
      expect(entity.appStorage.getItem).not.toHaveBeenCalled();
      release();
      if (fail) {
        await expect(clearing).rejects.toBe(error);
      } else {
        await expect(clearing).resolves.toBeUndefined();
      }
      await expect(read).resolves.toEqual(fail ? { v: 9 } : null);
    },
  );

  it('rechecks after a pending read before building or writing', async () => {
    const entity = new TestEntity();
    let releaseRead!: (value: null) => void;
    let signalRead!: () => void;
    const readStarted = new Promise<void>((resolve) => {
      signalRead = resolve;
    });
    const read = new Promise<null>((resolve) => {
      releaseRead = resolve;
    });
    const setItem = jest.fn(async () => undefined);
    entity.appStorage = {
      ...entity.appStorage,
      getItem: jest.fn(async () => {
        signalRead();
        return read;
      }),
      setItem,
    };
    let current = true;
    const builder = jest.fn(() => ({ v: 1 }));
    const pending = entity.writeWithGuard(builder, () => {
      if (!current) throw new CanceledError('owner expired');
    });
    const rejected = (async () => {
      await expect(pending).rejects.toThrow('owner expired');
    })();
    await readStarted;
    current = false;
    releaseRead(null);
    await rejected;
    expect(builder).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('rechecks after an async builder and admits the final owner normally', async () => {
    const entity = new TestEntity();
    const setItem = jest.fn(async () => undefined);
    entity.appStorage = {
      ...entity.appStorage,
      getItem: jest.fn(async () => null),
      setItem,
    };
    let current = true;
    const guard = () => {
      if (!current) throw new CanceledError('owner expired');
    };
    await expect(
      entity.writeWithGuard(async () => {
        current = false;
        return { v: 1 };
      }, guard),
    ).rejects.toThrow('owner expired');
    expect(setItem).not.toHaveBeenCalled();
    current = true;
    await entity.writeWithGuard(() => ({ v: 2 }), guard);
    expect(setItem).toHaveBeenCalledTimes(1);
  });
});

describe('SimpleDbEntityBase Travel Mode masking', () => {
  test('hides cached reads and skips builders and durable writes', async () => {
    const maskedManager = new TravelModeManager(
      {
        async getItem() {
          return JSON.stringify({
            enabled: true,
            verifyString: '|VS|verifier',
            version: 1,
          });
        },
        async removeItem() {},
        async setItem() {},
      },
      true,
    );
    await maskedManager.ready;
    const entity = new TestEntity({ enableCache: true });
    const getItem = jest.fn(async () => 'persisted');
    const setItem = jest.fn(async () => undefined);
    const removeItem = jest.fn(async () => undefined);
    const builder = jest.fn(() => ({ v: 2 }));
    entity.cachedRawData = { v: 1 };
    (entity as any).appStorage = { getItem, setItem, removeItem };
    const environmentSpy = jest
      .spyOn(travelModeManager, 'getRuntimeEnvironment')
      .mockImplementation(() => maskedManager.getRuntimeEnvironment());

    await expect(entity.getRawData()).resolves.toBeNull();
    await expect(entity.setRawData(builder)).resolves.toBeUndefined();
    const transactionBuilder = jest.fn(async () => ({ data: { v: 3 } }));
    const afterPublish = jest.fn(() => true);
    await expect(
      entity.runTransaction({
        build: transactionBuilder,
        afterPublish,
        shouldCommit: () => true,
      }),
    ).resolves.toEqual({ committed: false, data: null, previousData: null });
    await expect(entity.clearRawData()).resolves.toBeUndefined();

    expect(builder).not.toHaveBeenCalled();
    expect(transactionBuilder).not.toHaveBeenCalled();
    expect(afterPublish).not.toHaveBeenCalled();
    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    environmentSpy.mockRestore();
  });

  test('keeps the boot profile active while persisting the next profile', async () => {
    let controlValue = JSON.stringify({
      enabled: false,
      verifyString: '|VS|verifier',
      version: 1,
    });
    const manager = new TravelModeManager(
      {
        async getItem() {
          return controlValue;
        },
        async removeItem() {
          controlValue = '';
        },
        async setItem(value) {
          controlValue = value;
        },
      },
      true,
    );
    await manager.ready;
    const environmentSpy = jest
      .spyOn(travelModeManager, 'getRuntimeEnvironment')
      .mockImplementation(() => manager.getRuntimeEnvironment());
    const entity = new TestEntity();
    const store = new Map<string, string>();
    (entity as any).appStorage = {
      getItem: async (key: string) => store.get(key) ?? null,
      setItem: async (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: async () => undefined,
    };
    let releaseBuilder!: () => void;
    const builderGate = new Promise<void>((resolve) => {
      releaseBuilder = resolve;
    });
    let signalBuilderStarted!: () => void;
    const builderStarted = new Promise<void>((resolve) => {
      signalBuilderStarted = resolve;
    });

    const writePromise = entity.setRawData(async () => {
      signalBuilderStarted();
      await builderGate;
      return { v: 7 };
    });
    await builderStarted;
    const transitionPromise = manager.transition({ enabled: true });
    await transitionPromise;

    expect(JSON.parse(controlValue)).toMatchObject({ enabled: true });
    expect(store.has(entity.entityKey)).toBe(false);
    releaseBuilder();
    await writePromise;

    expect(store.has(entity.entityKey)).toBe(true);
    environmentSpy.mockRestore();
  });
});

describe('SimpleDbEntityBase clear/set mutex serialization', () => {
  test('clearRawData cannot interleave with an in-flight setRawData', async () => {
    const entity = new TestEntity();
    const store: Record<string, unknown> = {};
    const order: string[] = [];

    let releaseBuilder!: () => void;
    const builderGate = new Promise<void>((resolve) => {
      releaseBuilder = resolve;
    });
    let signalInBuilder!: () => void;
    const builderReached = new Promise<void>((resolve) => {
      signalInBuilder = resolve;
    });

    (entity as any).appStorage = {
      getItem: async (k: string) => (k in store ? store[k] : null),
      setItem: async (k: string, v: unknown) => {
        store[k] = v;
        order.push('setItem');
      },
      removeItem: async (k: string) => {
        delete store[k];
        order.push('removeItem');
      },
    };

    // setRawData acquires the mutex, then parks inside the builder.
    const setP = entity.setRawData(async () => {
      signalInBuilder();
      await builderGate;
      return { v: 1 };
    });
    await builderReached; // setRawData now holds the mutex

    // Fire clearRawData while the mutex is held. With the fix it must queue behind
    // the mutex; without it, removeItem() would fire here immediately and the
    // later setItem() would resurrect the cleared cache.
    const clearP = entity.clearRawData();
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual([]); // clear is blocked — nothing written or removed yet

    releaseBuilder(); // let setRawData finish; clearRawData runs strictly after it
    await Promise.all([setP, clearP]);

    expect(order).toEqual(['setItem', 'removeItem']); // serialized, clear last
    expect(entity.entityKey in store).toBe(false); // cache stays cleared
  });
});

describe('SimpleDbEntityBase guarded transaction visibility', () => {
  const readStoredData = (value: unknown) => {
    const saved =
      typeof value === 'string'
        ? (JSON.parse(value) as { data: { v: number } })
        : (value as { data: { v: number } });
    return saved.data;
  };

  test('keeps the old snapshot visible and restores storage when the guard becomes stale', async () => {
    const entity = new TestEntity({ enableCache: true });
    const store: Record<string, unknown> = {};
    let transactionWriteCount = 0;
    let signalTransactionWrite!: () => void;
    const transactionWriteStarted = new Promise<void>((resolve) => {
      signalTransactionWrite = resolve;
    });
    let releaseTransactionWrite!: () => void;
    const transactionWriteGate = new Promise<void>((resolve) => {
      releaseTransactionWrite = resolve;
    });
    let transactionActive = false;
    (entity as any).appStorage = {
      getItem: async (key: string) => (key in store ? store[key] : null),
      setItem: async (key: string, value: unknown) => {
        store[key] = value;
        if (transactionActive && transactionWriteCount === 0) {
          transactionWriteCount += 1;
          signalTransactionWrite();
          await transactionWriteGate;
        }
      },
      removeItem: async (key: string) => {
        delete store[key];
      },
    };
    await entity.setRawData({ v: 1 });

    let current = true;
    transactionActive = true;
    const transaction = entity.runTransaction({
      build: async () => ({ data: { v: 2 } }),
      shouldCommit: () => current,
    });
    await transactionWriteStarted;

    expect(readStoredData(store[entity.entityKey])).toEqual({ v: 2 });
    await expect(entity.getRawData()).resolves.toEqual({ v: 1 });

    current = false;
    releaseTransactionWrite();
    await expect(transaction).resolves.toMatchObject({ committed: false });
    await expect(entity.getRawData()).resolves.toEqual({ v: 1 });
    expect(readStoredData(store[entity.entityKey])).toEqual({ v: 1 });
  });

  test('publishes the new cache only after persistence and the final guard pass', async () => {
    const entity = new TestEntity({ enableCache: true });
    const store: Record<string, unknown> = {};
    let signalTransactionWrite!: () => void;
    const transactionWriteStarted = new Promise<void>((resolve) => {
      signalTransactionWrite = resolve;
    });
    let releaseTransactionWrite!: () => void;
    const transactionWriteGate = new Promise<void>((resolve) => {
      releaseTransactionWrite = resolve;
    });
    let transactionActive = false;
    (entity as any).appStorage = {
      getItem: async (key: string) => (key in store ? store[key] : null),
      setItem: async (key: string, value: unknown) => {
        store[key] = value;
        if (transactionActive) {
          signalTransactionWrite();
          await transactionWriteGate;
        }
      },
      removeItem: async (key: string) => {
        delete store[key];
      },
    };
    await entity.setRawData({ v: 1 });

    transactionActive = true;
    const transaction = entity.runTransaction({
      build: async () => ({ data: { v: 2 } }),
      shouldCommit: () => true,
    });
    await transactionWriteStarted;
    await expect(entity.getRawData()).resolves.toEqual({ v: 1 });

    transactionActive = false;
    releaseTransactionWrite();
    await expect(transaction).resolves.toMatchObject({ committed: true });
    await expect(entity.getRawData()).resolves.toEqual({ v: 2 });
    expect(readStoredData(store[entity.entityKey])).toEqual({ v: 2 });
  });

  test('restores storage and cache when the synchronous publish finalizer rejects', async () => {
    const entity = new TestEntity({ enableCache: true });
    const store: Record<string, unknown> = {};
    (entity as any).appStorage = {
      getItem: async (key: string) => (key in store ? store[key] : null),
      setItem: async (key: string, value: unknown) => {
        store[key] = value;
      },
      removeItem: async (key: string) => {
        delete store[key];
      },
    };
    await entity.setRawData({ v: 1 });

    await expect(
      entity.runTransaction({
        afterPublish: (data) => {
          expect(data).toEqual({ v: 2 });
          expect(entity.cachedRawData).toEqual({ v: 2 });
          return false;
        },
        build: async () => ({ data: { v: 2 } }),
        shouldCommit: () => true,
      }),
    ).resolves.toMatchObject({ committed: false });

    await expect(entity.getRawData()).resolves.toEqual({ v: 1 });
    expect(readStoredData(store[entity.entityKey])).toEqual({ v: 1 });
  });

  test('restores storage and cache when the pre-publish finalizer throws', async () => {
    const entity = new TestEntity({ enableCache: true });
    const store: Record<string, unknown> = {};
    (entity as any).appStorage = {
      getItem: async (key: string) => (key in store ? store[key] : null),
      setItem: async (key: string, value: unknown) => {
        store[key] = value;
      },
      removeItem: async (key: string) => {
        delete store[key];
      },
    };
    await entity.setRawData({ v: 1 });

    await expect(
      entity.runTransaction({
        beforePublish: async () => {
          await expect(entity.getRawData()).resolves.toEqual({ v: 1 });
          throw new OneKeyLocalError('finalizer failed');
        },
        build: async () => ({ data: { v: 2 } }),
        shouldCommit: () => true,
      }),
    ).rejects.toThrow('finalizer failed');

    await expect(entity.getRawData()).resolves.toEqual({ v: 1 });
    expect(readStoredData(store[entity.entityKey])).toEqual({ v: 1 });
  });

  test('retries a failed guarded rollback instead of leaving rejected data on disk', async () => {
    const entity = new TestEntity({ enableCache: true });
    const store: Record<string, unknown> = {};
    let rollbackAttemptCount = 0;
    let transactionStarted = false;
    (entity as any).appStorage = {
      getItem: async (key: string) => (key in store ? store[key] : null),
      setItem: async (key: string, value: unknown) => {
        if (transactionStarted && readStoredData(value).v === 1) {
          rollbackAttemptCount += 1;
          if (rollbackAttemptCount === 1) {
            throw new OneKeyLocalError('transient rollback failure');
          }
        }
        store[key] = value;
      },
      removeItem: async (key: string) => {
        delete store[key];
      },
    };
    await entity.setRawData({ v: 1 });
    transactionStarted = true;
    let guardCheckCount = 0;

    await expect(
      entity.runTransaction({
        build: async () => ({ data: { v: 2 } }),
        shouldCommit: () => {
          guardCheckCount += 1;
          return guardCheckCount === 1;
        },
      }),
    ).resolves.toMatchObject({ committed: false });

    expect(rollbackAttemptCount).toBe(2);
    await expect(entity.getRawData()).resolves.toEqual({ v: 1 });
    expect(readStoredData(store[entity.entityKey])).toEqual({ v: 1 });
  });

  test('drops the rollback cache when both restore attempts fail', async () => {
    const entity = new TestEntity({ enableCache: true });
    const store: Record<string, unknown> = {};
    let rollbackAttemptCount = 0;
    let transactionStarted = false;
    (entity as any).appStorage = {
      getItem: async (key: string) => (key in store ? store[key] : null),
      setItem: async (key: string, value: unknown) => {
        if (transactionStarted && readStoredData(value).v === 1) {
          rollbackAttemptCount += 1;
          throw new OneKeyLocalError('persistent rollback failure');
        }
        store[key] = value;
      },
      removeItem: async (key: string) => {
        delete store[key];
      },
    };
    await entity.setRawData({ v: 1 });
    transactionStarted = true;
    let guardCheckCount = 0;

    const transaction = entity.runTransaction({
      build: async () => ({ data: { v: 2 } }),
      shouldCommit: () => {
        guardCheckCount += 1;
        return guardCheckCount === 1;
      },
    });

    await expect(transaction).rejects.toThrow(
      'Failed to restore SimpleDB data after retry: persistent rollback failure',
    );
    await expect(transaction).rejects.toMatchObject({
      cause: {
        firstRestoreError: expect.objectContaining({
          message: 'persistent rollback failure',
        }),
        retryError: expect.objectContaining({
          message: 'persistent rollback failure',
        }),
      },
    });

    expect(rollbackAttemptCount).toBe(2);
    expect(readStoredData(store[entity.entityKey])).toEqual({ v: 2 });
    await expect(entity.getRawData()).resolves.toEqual({ v: 2 });
  });

  test('restores a persisted value whose legacy timestamp is zero', async () => {
    const entity = new TestEntity({ enableCache: true });
    const store: Record<string, unknown> = {
      [entity.entityKey]: JSON.stringify({ data: { v: 1 }, updatedAt: 0 }),
    };
    const removeItem = jest.fn(async (key: string) => {
      delete store[key];
    });
    (entity as any).appStorage = {
      getItem: async (key: string) => (key in store ? store[key] : null),
      setItem: async (key: string, value: unknown) => {
        store[key] = value;
      },
      removeItem,
    };
    await expect(entity.getRawData()).resolves.toEqual({ v: 1 });
    let guardCheckCount = 0;

    await expect(
      entity.runTransaction({
        build: async () => ({ data: { v: 2 } }),
        shouldCommit: () => {
          guardCheckCount += 1;
          return guardCheckCount === 1;
        },
      }),
    ).resolves.toMatchObject({ committed: false });

    expect(removeItem).not.toHaveBeenCalled();
    expect(readStoredData(store[entity.entityKey])).toEqual({ v: 1 });
  });
});

// A corrupted external blob makes every read reject forever, and builder-based
// setRawData reads first — without self-heal the record could never be repaired.
describe('SimpleDbEntityBase unreadable-record self-heal', () => {
  beforeEach(() => {
    waitAsyncMock.mockClear();
    waitAsyncMock.mockImplementation(async () => undefined);
  });

  const makeHealEntity = () =>
    new TestEntity({ name: 'test-heal-entity', selfHeal: true });

  // Unreadable until removeItem drops it (or failTimes runs out), mirroring a
  // corrupted blob record vs a transient IO failure.
  const makeBrokenStorage = ({
    errorName,
    errorMessage = 'Failed to read large IndexedDB value',
    failTimes = Number.POSITIVE_INFINITY,
  }: {
    errorName: string;
    errorMessage?: string;
    failTimes?: number;
  }) => {
    const store: Record<string, unknown> = {};
    const calls: string[] = [];
    let remainingFails = failTimes;
    return {
      store,
      calls,
      storage: {
        getItem: async (k: string) => {
          calls.push('getItem');
          if (remainingFails > 0) {
            remainingFails -= 1;
            const error = new Error(errorMessage);
            error.name = errorName;
            throw error;
          }
          return (k in store ? store[k] : null) as string | null;
        },
        setItem: async (k: string, v: unknown) => {
          calls.push('setItem');
          store[k] = v;
        },
        removeItem: async (k: string) => {
          calls.push('removeItem');
          delete store[k];
          remainingFails = 0;
        },
      },
    };
  };

  test('getRawData drops the unreadable record after exponential-backoff retries', async () => {
    const entity = makeHealEntity();
    const { storage, calls } = makeBrokenStorage({ errorName: 'UnknownError' });
    (entity as any).appStorage = storage;

    await expect(entity.getRawData()).resolves.toBeNull();
    expect(calls).toEqual([
      ...Array(expectedHealGetItemCalls).fill('getItem'),
      'removeItem',
    ]);
    expect(waitAsyncMock.mock.calls.map((c) => c[0])).toEqual(
      Array.from({ length: UNREADABLE_SELF_HEAL_MAX_RETRIES }, (_, i) =>
        getUnreadableSelfHealDelayMs(i),
      ),
    );
  });

  test('setRawData(builder) rebuilds the record after a read failure', async () => {
    const entity = makeHealEntity();
    const { storage, store } = makeBrokenStorage({
      errorName: 'UnknownError',
    });
    (entity as any).appStorage = storage;

    await expect(
      entity.setRawData((prev) => ({ v: (prev?.v ?? 0) + 1 })),
    ).resolves.toEqual({ v: 1 });
    expect(entity.entityKey in store).toBe(true);
    await expect(entity.getRawData()).resolves.toEqual({ v: 1 });
  });

  test('non-storage read errors still propagate without deleting the record', async () => {
    const entity = makeHealEntity();
    const { storage, calls } = makeBrokenStorage({
      errorName: 'SomeRandomError',
    });
    (entity as any).appStorage = storage;

    await expect(entity.getRawData()).rejects.toThrow(
      'Failed to read large IndexedDB value',
    );
    expect(calls).toEqual(['getItem']);
    expect(waitAsyncMock).not.toHaveBeenCalled();
  });

  test('NotReadableError propagates without deleting (transient IO condition)', async () => {
    const entity = makeHealEntity();
    const { storage, calls } = makeBrokenStorage({
      errorName: 'NotReadableError',
    });
    (entity as any).appStorage = storage;

    await expect(entity.getRawData()).rejects.toThrow(
      'Failed to read large IndexedDB value',
    );
    expect(calls).toEqual(['getItem']);
  });

  test('UnknownError without the corrupted-blob message propagates without deleting', async () => {
    const entity = makeHealEntity();
    const { storage, calls } = makeBrokenStorage({
      errorName: 'UnknownError',
      errorMessage: 'Internal error opening backing store',
    });
    (entity as any).appStorage = storage;

    await expect(entity.getRawData()).rejects.toThrow(
      'Internal error opening backing store',
    );
    expect(calls).toEqual(['getItem']);
  });

  test('UnknownError whose message includes the corrupted-blob fragment self-heals', async () => {
    const entity = makeHealEntity();
    const { storage, calls } = makeBrokenStorage({
      errorName: 'UnknownError',
      errorMessage: 'Failed to read large IndexedDB value (disk full)',
    });
    (entity as any).appStorage = storage;

    await expect(entity.getRawData()).resolves.toBeNull();
    expect(calls).toEqual([
      ...Array(expectedHealGetItemCalls).fill('getItem'),
      'removeItem',
    ]);
  });

  test('a transient read failure recovers via retry and keeps the record', async () => {
    const entity = makeHealEntity();
    const { storage, store, calls } = makeBrokenStorage({
      errorName: 'UnknownError',
      failTimes: 1,
    });
    store[entity.entityKey] = JSON.stringify({ data: { v: 9 }, updatedAt: 1 });
    (entity as any).appStorage = storage;

    await expect(entity.getRawData()).resolves.toEqual({ v: 9 });
    expect(calls).toEqual(['getItem', 'getItem']);
    expect(entity.entityKey in store).toBe(true);
    expect(waitAsyncMock).toHaveBeenCalledTimes(1);
    expect(waitAsyncMock).toHaveBeenCalledWith(getUnreadableSelfHealDelayMs(0));
  });

  test('self-heal delete is skipped when a write lands during the failing read', async () => {
    const entity = makeHealEntity();
    const store: Record<string, unknown> = {};
    const calls: string[] = [];
    let rejectFirstRead!: (error: Error) => void;
    let readCount = 0;
    const makeError = () => {
      const error = new Error('Failed to read large IndexedDB value');
      error.name = 'UnknownError';
      return error;
    };
    (entity as any).appStorage = {
      getItem: () => {
        readCount += 1;
        calls.push('getItem');
        if (readCount === 1) {
          return new Promise<string | null>((_, reject) => {
            rejectFirstRead = reject;
          });
        }
        return Promise.reject(makeError());
      },
      setItem: async (k: string, v: unknown) => {
        calls.push('setItem');
        store[k] = v;
      },
      removeItem: async (k: string) => {
        calls.push('removeItem');
        delete store[k];
      },
    };

    const readP = entity.getRawData(); // parked on the hanging first getItem
    await entity.setRawData({ v: 7 }); // write lands while the read is in flight
    rejectFirstRead(makeError());

    await expect(readP).resolves.toBeNull();
    expect(calls).not.toContain('removeItem'); // guard kept the fresh write
    expect(entity.entityKey in store).toBe(true);
  });

  test('self-heal delete is skipped while a write is still in flight', async () => {
    const entity = makeHealEntity();
    const store: Record<string, unknown> = {};
    const calls: string[] = [];
    let releaseWrite!: () => void;
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    let signalWriteStarted!: () => void;
    const writeStarted = new Promise<void>((resolve) => {
      signalWriteStarted = resolve;
    });
    const makeError = () => {
      const error = new Error('Failed to read large IndexedDB value');
      error.name = 'UnknownError';
      return error;
    };
    (entity as any).appStorage = {
      getItem: () => {
        calls.push('getItem');
        return Promise.reject(makeError());
      },
      setItem: async (k: string, v: unknown) => {
        calls.push('setItem');
        signalWriteStarted();
        await writeGate; // parked mid-write while the failing read races it
        store[k] = v;
      },
      removeItem: async (k: string) => {
        calls.push('removeItem');
        delete store[k];
      },
    };

    const writeP = entity.setRawData({ v: 7 }); // non-builder: no read involved
    await writeStarted; // setRawData is parked inside setItem, seq bumped
    const readP = entity.getRawData(); // fails while the write is in flight

    await expect(readP).resolves.toBeNull();
    releaseWrite();
    await writeP;

    expect(calls).not.toContain('removeItem'); // in-flight write already vetoed
    expect(entity.entityKey in store).toBe(true);
  });

  test('entities that opt out propagate the corrupted-blob error and keep the record', async () => {
    const entity = new TestEntity({
      name: 'test-no-heal-entity',
      selfHeal: false,
    });
    const { storage, calls } = makeBrokenStorage({ errorName: 'UnknownError' });
    (entity as any).appStorage = storage;

    await expect(entity.getRawData()).rejects.toThrow(
      'Failed to read large IndexedDB value',
    );
    expect(calls).toEqual(['getItem']); // no retry, no delete
  });

  test('delete is skipped when a pre-existing write completes during the failing read', async () => {
    const entity = makeHealEntity();
    const store: Record<string, unknown> = {};
    const calls: string[] = [];
    let releaseWrite!: () => void;
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    let signalWriteStarted!: () => void;
    const writeStarted = new Promise<void>((resolve) => {
      signalWriteStarted = resolve;
    });
    let rejectFirstRead!: (error: Error) => void;
    let readCount = 0;
    const makeError = () => {
      const error = new Error('Failed to read large IndexedDB value');
      error.name = 'UnknownError';
      return error;
    };
    (entity as any).appStorage = {
      getItem: () => {
        readCount += 1;
        calls.push('getItem');
        if (readCount === 1) {
          return new Promise<string | null>((_, reject) => {
            rejectFirstRead = reject;
          });
        }
        return Promise.reject(makeError());
      },
      setItem: async (k: string, v: unknown) => {
        calls.push('setItem');
        signalWriteStarted();
        await writeGate;
        store[k] = v;
      },
      removeItem: async (k: string) => {
        calls.push('removeItem');
        delete store[k];
      },
    };

    const writeP = entity.setRawData({ v: 7 });
    await writeStarted; // write is in flight before the read begins
    const readP = entity.getRawData(); // snapshot sees the pending write
    releaseWrite();
    await writeP; // write fully lands while the read is still failing
    rejectFirstRead(makeError());

    await expect(readP).resolves.toBeNull();
    expect(calls).not.toContain('removeItem'); // snapshot veto kept the value
    expect(entity.entityKey in store).toBe(true);
  });

  test('clearRawData during an in-flight read keeps the stale value out of the cache', async () => {
    const entity = new TestEntity({
      name: 'test-cached-heal-entity',
      enableCache: true,
    });
    const store: Record<string, unknown> = {};
    let resolveFirstRead!: (value: string) => void;
    let readCount = 0;
    (entity as any).appStorage = {
      getItem: (k: string) => {
        readCount += 1;
        if (readCount === 1) {
          return new Promise<string | null>((resolve) => {
            resolveFirstRead = resolve;
          });
        }
        return Promise.resolve((k in store ? store[k] : null) as string | null);
      },
      setItem: async (k: string, v: unknown) => {
        store[k] = v;
      },
      removeItem: async (k: string) => {
        delete store[k];
      },
    };

    const staleReadP = entity.getRawData(); // parked reading the old record
    await entity.clearRawData(); // user clears while the read is in flight
    resolveFirstRead(JSON.stringify({ data: { v: 9 }, updatedAt: 1 }));
    await expect(staleReadP).resolves.toEqual({ v: 9 }); // its caller still gets the old value

    // The stale value must not have been cached — a fresh read sees the clear.
    await expect(entity.getRawData()).resolves.toBeNull();
  });

  test('an old read finishing after clear keeps the replacement read in flight', async () => {
    const entity = new TestEntity({ enableCache: true });
    let resolveOld!: (value: string) => void;
    let resolveNew!: (value: null) => void;
    const oldRead = new Promise<string>((resolve) => {
      resolveOld = resolve;
    });
    const newRead = new Promise<null>((resolve) => {
      resolveNew = resolve;
    });
    let onOldRead!: () => void;
    let onNewRead!: () => void;
    const oldStarted = new Promise<void>((resolve) => {
      onOldRead = resolve;
    });
    const newStarted = new Promise<void>((resolve) => {
      onNewRead = resolve;
    });
    const getItem = jest
      .fn()
      .mockImplementationOnce(() => {
        onOldRead();
        return oldRead;
      })
      .mockImplementationOnce(() => {
        onNewRead();
        return newRead;
      })
      .mockResolvedValue(null);
    entity.appStorage = {
      getItem,
      setItem: async () => undefined,
      removeItem: async () => undefined,
    };
    const original = entity.getRawData();
    await oldStarted;
    await entity.clearRawData();
    const replacement = entity.getRawData();
    await newStarted;
    resolveOld(JSON.stringify({ data: { v: 9 }, updatedAt: 1 }));
    await expect(original).resolves.toEqual({ v: 9 });
    const shared = entity.getRawData();
    // Let the shared read reach the storage admission path before completing
    // the replacement, which yields null and therefore won't cache a value.
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
    resolveNew(null);
    await expect(Promise.all([replacement, shared])).resolves.toEqual([
      null,
      null,
    ]);
    expect(getItem).toHaveBeenCalledTimes(2);
  });

  test('a slow read finishing after a save cannot revert the cached value', async () => {
    const entity = new TestEntity({
      name: 'test-cached-save-entity',
      enableCache: true,
    });
    const store: Record<string, unknown> = {};
    let resolveFirstRead!: (value: string) => void;
    let readCount = 0;
    (entity as any).appStorage = {
      getItem: (k: string) => {
        readCount += 1;
        if (readCount === 1) {
          return new Promise<string | null>((resolve) => {
            resolveFirstRead = resolve;
          });
        }
        return Promise.resolve((k in store ? store[k] : null) as string | null);
      },
      setItem: async (k: string, v: unknown) => {
        store[k] = v;
      },
      removeItem: async (k: string) => {
        delete store[k];
      },
    };

    const slowReadP = entity.getRawData(); // parked reading the old record
    await entity.setRawData({ v: 7 }); // save lands while the read is parked
    resolveFirstRead(JSON.stringify({ data: { v: 1 }, updatedAt: 1 }));
    await slowReadP; // the old value must not overwrite the cache

    await expect(entity.getRawData()).resolves.toEqual({ v: 7 });
  });

  test('enableReferenceEqualityWriteSkip skips appStorage.setItem only when opted in', async () => {
    const stored = JSON.stringify({ data: { v: 1 }, updatedAt: 1 });

    const optInEntity = new TestEntity({
      name: 'test-ref-skip-on',
      enableCache: true,
      referenceEqualityWriteSkip: true,
    });
    const optInSetItem = jest.fn(async () => undefined);
    (optInEntity as any).appStorage = {
      getItem: jest.fn(async () => stored),
      setItem: optInSetItem,
      removeItem: jest.fn(async () => undefined),
    };

    await optInEntity.setRawData((prev) => prev ?? { v: 0 });
    expect(optInSetItem).not.toHaveBeenCalled();

    await optInEntity.setRawData((prev) => ({ v: (prev?.v ?? 0) + 1 }));
    expect(optInSetItem).toHaveBeenCalledTimes(1);

    const defaultEntity = new TestEntity({
      name: 'test-ref-skip-off',
      enableCache: true,
    });
    const defaultSetItem = jest.fn(async () => undefined);
    (defaultEntity as any).appStorage = {
      getItem: jest.fn(async () => stored),
      setItem: defaultSetItem,
      removeItem: jest.fn(async () => undefined),
    };

    await defaultEntity.setRawData((prev) => {
      if (prev) {
        prev.v = 2;
        return prev;
      }
      return { v: 2 };
    });
    expect(defaultSetItem).toHaveBeenCalledTimes(1);
  });
});
