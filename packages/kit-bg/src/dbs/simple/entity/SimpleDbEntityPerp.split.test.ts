import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';

import { createFakePerpSplitStores } from './perpSplitStorage/perpSplitStorage.testUtils';
import { SimpleDbEntityPerp } from './SimpleDbEntityPerp';

import type { IPerpSplitStores } from './perpSplitStorage/perpSplitStorage';

let mockStores: IPerpSplitStores | undefined;
const mockFlushPerpSplitStores = jest.fn<Promise<boolean>, []>();

jest.mock('./perpSplitStorage/perpSplitStores', () => ({
  getPerpSplitStores: () => mockStores,
  preparePerpSplitStores: () => Promise.resolve(),
  flushPerpSplitStores: () => mockFlushPerpSplitStores(),
  getPerpSplitRevision: () => 0,
  isPerpSplitHydrationPending: () => false,
  discardPendingPerpSplitPrefix: jest.fn(),
}));

type IMemoryStorage = ReturnType<typeof createMemoryStorage>;

function createEntity(storage: IMemoryStorage) {
  const entity = new SimpleDbEntityPerp();
  Reflect.set(entity, 'appStorage', storage);
  return entity;
}

function storedCore(storage: IMemoryStorage) {
  const raw = storage.value as string | null;
  return raw ? (JSON.parse(raw) as { data: Record<string, unknown> }).data : {};
}

async function flushMicrotasks() {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
}

describe('SimpleDbEntityPerp split storage', () => {
  beforeEach(() => {
    mockStores = createFakePerpSplitStores().stores;
    mockFlushPerpSplitStores.mockReset();
    mockFlushPerpSplitStores.mockResolvedValue(true);
  });

  afterEach(() => {
    mockStores = undefined;
  });

  it('moves a pre-split record out of SimpleDB without losing a field', async () => {
    const storage = createMemoryStorage(
      JSON.stringify({
        updatedAt: 1,
        data: {
          hyperliquidTermsAccepted: true,
          tradingUniverses: [[{ name: 'BTC' }]],
          l2BookSnapshotCache: { 'BTC::': { updatedAt: 1 } },
        },
      }),
    );
    const entity = createEntity(storage);

    const data = await entity.getPerpData();
    await flushMicrotasks();

    expect(data.hyperliquidTermsAccepted).toBe(true);
    expect(data.tradingUniverses).toEqual([[{ name: 'BTC' }]]);
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });

    // A fresh runtime reads the same composed data back.
    const restarted = createEntity(storage);
    const reread = await restarted.getPerpData();
    expect(reread.tradingUniverses).toEqual([[{ name: 'BTC' }]]);
    expect(reread.l2BookSnapshotCache).toEqual({ 'BTC::': { updatedAt: 1 } });
  });

  it('keeps the legacy copy in SimpleDB while the split copy is not durable', async () => {
    mockFlushPerpSplitStores.mockResolvedValue(false);
    const legacy = {
      hyperliquidTermsAccepted: true,
      tradingUniverses: [[{ name: 'BTC' }]],
    };
    const storage = createMemoryStorage(
      JSON.stringify({ updatedAt: 1, data: legacy }),
    );
    const entity = createEntity(storage);

    await entity.getPerpData();
    await flushMicrotasks();

    expect(storedCore(storage)).toEqual(legacy);
    expect(mockFlushPerpSplitStores).toHaveBeenCalled();
  });

  it('writes the refreshed universe, margin tables and timestamp into the fallback when the flush times out', async () => {
    const initial = {
      tradingUniverses: [[{ name: 'OLD' }]],
      marginTablesMapList: [{ old: { id: 1 } }],
      tradingUniversesUpdatedAt: 1,
    };
    const storage = createMemoryStorage(
      JSON.stringify({ updatedAt: 1, data: initial }),
    );
    const entity = createEntity(storage);
    mockFlushPerpSplitStores.mockResolvedValue(false);
    const marginTables = { new: { id: 2 } } as never;
    await entity.setTradingUniverse({
      universes: [[{ name: 'NEW' } as never]],
      marginTablesMapList: [marginTables],
    });
    const latest = await entity.getTradingUniverse();
    expect(latest).toEqual({
      universesByDex: [[{ name: 'NEW' }]],
      marginTablesMapByDex: [marginTables],
      updatedAt: expect.any(Number),
    });
    expect(storedCore(storage)).toMatchObject({
      tradingUniverses: latest.universesByDex,
      marginTablesMapList: latest.marginTablesMapByDex,
      tradingUniversesUpdatedAt: latest.updatedAt,
    });
    // A restart after write-behind succeeds still sees the latest fallback.
    mockFlushPerpSplitStores.mockResolvedValue(true);
    const restarted = createEntity(storage);
    await expect(restarted.getTradingUniverse()).resolves.toEqual(latest);
    await flushMicrotasks();
    expect(storedCore(storage)).toEqual({});
    await expect(createEntity(storage).getTradingUniverse()).resolves.toEqual(
      latest,
    );
  });

  it('retries shrinking the legacy record after its write fails and preserves a later refresh on restart', async () => {
    const initial = { tradingUniverses: [[{ name: 'OLD' }]] };
    const storage = createMemoryStorage(
      JSON.stringify({ updatedAt: 1, data: initial }),
    );
    const entity = createEntity(storage);
    const writeFailure = new Error('SimpleDB write failed');
    storage.setItem.mockRejectedValueOnce(writeFailure);

    await expect(entity.setPerpData((prev) => prev ?? {})).rejects.toBe(
      writeFailure,
    );
    expect(storedCore(storage)).toEqual(initial);
    expect(mockStores!.meta.get('universe')?.data).toEqual(initial);

    const universe = {
      name: 'NEW',
      assetId: 0,
      szDecimals: 2,
      maxLeverage: 10,
      marginTableId: 1,
    };
    await entity.setTradingUniverse({
      universes: [[universe]],
      marginTablesMapList: [],
    });
    expect(storedCore(storage)).toEqual({});
    const restarted = createEntity(storage);
    expect((await restarted.getTradingUniverse()).universesByDex).toEqual([
      [universe],
    ]);
  });

  it('repairs a native manifest that failed after its payload was written', async () => {
    const initial = { tradingUniverses: [[{ name: 'BTC' }]] };
    const storage = createMemoryStorage(
      JSON.stringify({ updatedAt: 1, data: initial }),
    );
    const { stores, records } = createFakePerpSplitStores();
    mockStores = stores;
    const set = records.meta.set.bind(records.meta);
    const markerWrite = jest
      .spyOn(records.meta, 'set')
      .mockImplementation((key, value) => {
        if (key === 'manifest') {
          throw new OneKeyLocalError('MMKV manifest write failed');
        }
        return set(key, value);
      });
    const entity = createEntity(storage);
    await entity.setHyperliquidTermsAccepted(true);
    expect(stores.meta.get('universe')?.data).toEqual(initial);
    expect(stores.meta.keys()).toEqual([]);
    expect(storedCore(storage)).toMatchObject(initial);
    markerWrite.mockRestore();

    await entity.setHyperliquidTermsAccepted(true);
    expect(stores.meta.keys()).toEqual(['universe']);
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
    expect(
      (await createEntity(storage).getPerpData()).tradingUniverses,
    ).toEqual(initial.tradingUniverses);
  });

  it('retains a complete fallback across a partial commit and retries the rejected namespace', async () => {
    const storage = createMemoryStorage(
      JSON.stringify({
        updatedAt: 1,
        data: {
          tradingUniverses: [[{ name: 'BTC' }]],
          activeAssetCtxSnapshotCache: {
            ETH: { updatedAt: 1, data: { coin: 'ETH' } },
          },
        },
      }),
    );
    const stores = mockStores!;
    const marketCommit = jest
      .spyOn(stores.market, 'trySetMany')
      .mockReturnValue(false);
    const entity = createEntity(storage);
    await entity.setHyperliquidTermsAccepted(true);
    expect(mockFlushPerpSplitStores).not.toHaveBeenCalled();
    expect(stores.meta.keys()).toContain('universe');
    expect(stores.market.keys()).toEqual([]);
    expect(storedCore(storage)).toMatchObject({
      hyperliquidTermsAccepted: true,
      tradingUniverses: [[{ name: 'BTC' }]],
      activeAssetCtxSnapshotCache: { ETH: { data: { coin: 'ETH' } } },
    });
    marketCommit.mockRestore();
    const restarted = createEntity(storage);
    expect(
      (await restarted.getPerpData()).activeAssetCtxSnapshotCache?.ETH.data
        .coin,
    ).toBe('ETH');
    await flushMicrotasks();
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
    expect(stores.market.keys()).toContain('ctx/ETH');
  });

  it('keeps a deleted split field absent even when the stale record survives a rejected removal', async () => {
    const storage = createMemoryStorage(
      JSON.stringify({
        updatedAt: 1,
        data: {
          tradingUniverses: [[{ name: 'OLD' }]],
          tradingUniversesUpdatedAt: 1,
        },
      }),
    );
    const stores = mockStores!;
    stores.meta.trySetMany([
      [
        'universe',
        {
          tradingUniverses: [[{ name: 'STALE' }]],
        },
      ],
    ]);
    const remove = jest.spyOn(stores.meta, 'tryRemove').mockReturnValue(false);
    const entity = createEntity(storage);
    await entity.setPerpData((prev) => ({
      ...prev,
      tradingUniverses: undefined,
      tradingUniversesUpdatedAt: undefined,
    }));
    expect(stores.meta.keys()).toContain('universe');
    expect(storedCore(storage)).not.toHaveProperty('tradingUniverses');
    const restarted = createEntity(storage);
    expect((await restarted.getPerpData()).tradingUniverses).toBeUndefined();
    await flushMicrotasks();
    remove.mockRestore();
    await restarted.setHyperliquidTermsAccepted(true);
    expect(stores.meta.keys()).toEqual([]);
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
  });

  it('retries a failed removal even when the stale payload is missing from the manifest', async () => {
    const storage = createMemoryStorage(
      JSON.stringify({
        updatedAt: 1,
        data: { tradingUniverses: [[{ name: 'BTC' }]] },
      }),
    );
    const { stores, records } = createFakePerpSplitStores();
    mockStores = stores;
    const key = 'display/0xabc';
    stores.account.setMany([[key, { k: '0xabc', v: { updatedAt: 1 } }]]);
    records.account.delete('manifest');
    const remove = jest
      .spyOn(stores.account, 'tryRemove')
      .mockReturnValue(false);
    await createEntity(storage).clearPerpsAccountDisplayCache('0xabc');
    expect(remove).toHaveBeenCalledWith(key);
    expect(stores.account.get(key)).toBeDefined();
    expect(storedCore(storage)).toHaveProperty('tradingUniverses');
    remove.mockRestore();

    const restarted = createEntity(storage);
    await restarted.setHyperliquidTermsAccepted(true);
    expect(stores.account.get(key)).toBeUndefined();
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
  });

  it('keeps core data when a namespace refuses to clear even if the flush acknowledges the queue', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    await entity.setHyperliquidTermsAccepted(true);
    const store = mockStores!.account;
    const clear = jest.spyOn(store, 'tryClear').mockReturnValueOnce(false);
    await expect(entity.clearRawData()).rejects.toThrow(
      'Unable to confirm Perps cache removal',
    );
    expect(mockFlushPerpSplitStores).toHaveBeenCalledTimes(1);
    expect(storage.removeItem).not.toHaveBeenCalled();
    await expect(entity.getHyperliquidTermsAccepted()).resolves.toBe(true);
    await expect(entity.clearRawData()).resolves.toBeUndefined();
    expect(clear).toHaveBeenCalledTimes(2);
    expect(storage.removeItem).toHaveBeenCalledTimes(1);
  });

  it('rereads across a clear before combining or migrating old snapshots', async () => {
    const legacy = JSON.stringify({
      updatedAt: 1,
      data: {
        tradingUniverses: [[{ name: 'OLD' }]],
        hyperliquidTermsAccepted: true,
      },
    });
    const storage = createMemoryStorage(legacy);
    const entity = createEntity(storage);
    let releaseRead!: () => void;
    let releaseFlush!: () => void;
    let readStarted!: () => void;
    let flushStarted!: () => void;
    const reading = new Promise<void>((resolve) => {
      readStarted = resolve;
    });
    const flushing = new Promise<void>((resolve) => {
      flushStarted = resolve;
    });
    storage.getItem.mockImplementationOnce(async () => {
      readStarted();
      await new Promise<void>((resolve) => {
        releaseRead = resolve;
      });
      return legacy;
    });
    mockFlushPerpSplitStores.mockImplementationOnce(async () => {
      flushStarted();
      await new Promise<void>((resolve) => {
        releaseFlush = resolve;
      });
      return true;
    });
    const preClearRead = entity.getPerpData();
    await reading;
    const clearing = entity.clearRawData();
    await flushing;
    releaseRead();
    const duringClear = entity.getPerpData();
    const accountUpdate = entity.setUserAbstractionMode(
      '0xabc',
      'portfolioMargin',
    );
    const setting = entity.setHyperliquidTermsAccepted(false);
    await flushMicrotasks();
    expect(storage.getItem).toHaveBeenCalledTimes(1);
    expect(storage.setItem).not.toHaveBeenCalled();
    releaseFlush();
    await clearing;
    const results = await Promise.all([
      preClearRead,
      duringClear,
      accountUpdate,
      setting,
    ]);
    expect(results[0]?.tradingUniverses).toBeUndefined();
    expect(results[1]?.tradingUniverses).toBeUndefined();
    expect(storedCore(storage)).toMatchObject({
      hyperliquidTermsAccepted: false,
      abstractionModeUsers: { '0xabc': 'portfolioMargin' },
    });
    expect(mockStores!.meta.keys()).toEqual([]);
  });

  it('writes a market snapshot without touching the SimpleDB record', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    await entity.setHyperliquidTermsAccepted(true);
    const coreWrites = storage.setItem.mock.calls.length;

    await entity.setActiveAssetCtxSnapshotCache({
      coin: 'BTC',
      ctx: {},
    } as never);

    expect(storage.setItem.mock.calls.length).toBe(coreWrites);
    const entry = await entity.getActiveAssetCtxSnapshotCache({
      coin: 'BTC',
      maxAgeMs: 60_000,
    });
    expect(entry?.data.coin).toBe('BTC');
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });
  });

  it('clears both halves together', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    await entity.setTradingUniverse({
      universes: [[{ name: 'BTC' } as never]],
      marginTablesMapList: [],
    });

    mockFlushPerpSplitStores.mockClear();

    await entity.clearRawData();

    expect(mockFlushPerpSplitStores).toHaveBeenCalledTimes(1);
    const data = await createEntity(storage).getPerpData();
    expect(data.tradingUniverses).toBeUndefined();
  });

  it('does not let a setter already inside the mutex write snapshots back after a clear', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    // Hold the setter inside the entity mutex, on its record read.
    let releaseRead: () => void = () => undefined;
    let readStarted: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => {
      readStarted = resolve;
    });
    storage.getItem.mockImplementationOnce(async () => {
      readStarted();
      await new Promise<void>((resolve) => {
        releaseRead = resolve;
      });
      return null;
    });

    const setting = entity.setTradingUniverse({
      universes: [[{ name: 'BTC' } as never]],
      marginTablesMapList: [],
    });
    await reading;
    const clearing = entity.clearRawData();
    releaseRead();
    await Promise.all([setting, clearing]);

    const data = await createEntity(storage).getPerpData();
    expect(data.tradingUniverses).toBeUndefined();
  });

  it('keeps everything in one record when no split stores are provided', async () => {
    mockStores = undefined;
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);

    await entity.setTradingUniverse({
      universes: [[{ name: 'BTC' } as never]],
      marginTablesMapList: [],
    });

    expect(storedCore(storage).tradingUniverses).toEqual([[{ name: 'BTC' }]]);
  });
});
