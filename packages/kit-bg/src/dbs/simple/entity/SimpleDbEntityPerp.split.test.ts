import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';

import { PERP_SPLIT_FIELDS } from './perpSplitStorage/perpSplitStorage';
import { createFakePerpSplitStores } from './perpSplitStorage/perpSplitStorage.testUtils';
import { SimpleDbEntityPerp } from './SimpleDbEntityPerp';

import type { IPerpSplitStores } from './perpSplitStorage/perpSplitStorage';

let mockStores: IPerpSplitStores | undefined;

jest.mock('./perpSplitStorage/perpSplitStores', () => ({
  getPerpSplitStores: () => mockStores,
  preparePerpSplitStores: () => Promise.resolve(),
  flushPerpSplitStoresAfterClear: () => Promise.resolve(),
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

  it('writes a market snapshot without touching the SimpleDB record', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    await entity.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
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

    await entity.clearRawData();

    const data = await createEntity(storage).getPerpData();
    expect(data.tradingUniverses).toBeUndefined();
  });

  it('clears a snapshot written by a setter already holding the entity lock', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    let releaseRead: () => void = () => {};
    const readStarted = new Promise<void>((resolve) => {
      storage.getItem.mockImplementationOnce(async () => {
        resolve();
        await new Promise<void>((release) => {
          releaseRead = release;
        });
        return null;
      });
    });
    const writing = entity.setActiveAssetCtxSnapshotCache({
      coin: 'BTC',
      ctx: {},
    } as never);
    await readStarted;
    const clearing = entity.clearRawData();
    releaseRead();
    await Promise.all([writing, clearing]);

    const restarted = createEntity(storage);
    await expect(
      restarted.getActiveAssetCtxSnapshotCache({
        coin: 'BTC',
        maxAgeMs: 60_000,
      }),
    ).resolves.toBeUndefined();
  });

  it('does not move legacy fields back while a clear runs during a read', async () => {
    const legacyRecord = JSON.stringify({
      updatedAt: 1,
      data: {
        tradingUniverses: [[{ name: 'OLD' }]],
        l2BookSnapshotCache: { 'BTC::': { updatedAt: 1 } },
      },
    });
    const storage = createMemoryStorage(legacyRecord);
    const entity = createEntity(storage);
    let releaseRead: () => void = () => {};
    const readStarted = new Promise<void>((resolve) => {
      storage.getItem.mockImplementationOnce(async () => {
        resolve();
        await new Promise<void>((release) => {
          releaseRead = release;
        });
        return legacyRecord;
      });
    });

    const reading = entity.getPerpData();
    await readStarted;
    const clearing = entity.clearRawData();
    await flushMicrotasks();
    releaseRead();
    const [data] = await Promise.all([reading, clearing]);
    await flushMicrotasks();

    expect(data.tradingUniverses).toBeUndefined();
    expect(mockStores?.meta.keys()).toEqual([]);
    expect(mockStores?.market.keys()).toEqual([]);
    const restarted = await createEntity(storage).getPerpData();
    expect(restarted.tradingUniverses).toBeUndefined();
  });

  it('never moves user settings into the disposable snapshot namespaces', () => {
    const settings = [
      'hyperliquidBuilderAddress',
      'hyperliquidMaxBuilderFee',
      'agentTTL',
      'referralCode',
      'serverReferralCode',
      'configVersion',
      'hyperliquidCustomSettings',
      'hyperliquidCustomLocalStorage',
      'hyperliquidCustomLocalStorageV2',
      'hyperliquidTermsAccepted',
      'abstractionModeUsers',
      'dexAbstractionEnabledUsers',
      'perpOrderOpenFlags',
      'tradingviewDisplayPriceScale',
    ];
    expect(
      settings.filter((field) => PERP_SPLIT_FIELDS.includes(field)),
    ).toEqual([]);
  });

  it('orders the unchanged-mode check after a pending write to the same user', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    await entity.setUserAbstractionMode('0xabc', 'unifiedAccount');

    // An update and a confirmation of the stored mode race: both used to see
    // the stored mode before either write, so the confirmation was dropped.
    await Promise.all([
      entity.setUserAbstractionMode('0xabc', 'portfolioMargin'),
      entity.setUserAbstractionMode('0xabc', 'unifiedAccount'),
    ]);

    await expect(entity.getUserAbstractionMode('0xabc')).resolves.toBe(
      'unifiedAccount',
    );
  });

  it('orders the unchanged display-section check after a pending write', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    const accountAddress = '0xabc';
    const buildSummary = (accountValue: string) =>
      ({
        accountAddress,
        accountValue,
      }) as unknown as Parameters<
        typeof entity.setPerpsAccountDisplaySummary
      >[0]['data'];
    await entity.setPerpsAccountDisplaySummary({
      accountAddress,
      data: buildSummary('1'),
    });

    await Promise.all([
      entity.setPerpsAccountDisplaySummary({
        accountAddress,
        data: buildSummary('2'),
      }),
      entity.setPerpsAccountDisplaySummary({
        accountAddress,
        data: buildSummary('1'),
      }),
    ]);

    const entry = await entity.getPerpsAccountDisplayCache(accountAddress);
    expect(entry?.summary?.data).toMatchObject({ accountValue: '1' });
  });

  it('skips the write for an unchanged abstraction mode', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    await entity.setUserAbstractionMode('0xabc', 'unifiedAccount');
    const writes = storage.setItem.mock.calls.length;

    await entity.setUserAbstractionMode('0xabc', 'unifiedAccount');

    expect(storage.setItem).toHaveBeenCalledTimes(writes);
  });

  it('keeps the account display cache across a cold restart on day 31', async () => {
    const storage = createMemoryStorage(null);
    const entity = createEntity(storage);
    const accountAddress = '0xabc';
    await entity.setPerpsAccountDisplaySummary({
      accountAddress,
      data: { accountAddress, accountValue: '12' } as unknown as Parameters<
        typeof entity.setPerpsAccountDisplaySummary
      >[0]['data'],
    });
    const writtenAt = Date.now();
    jest
      .spyOn(Date, 'now')
      .mockReturnValue(
        writtenAt + 30 * 24 * 60 * 60 * 1000 + 12 * 60 * 60 * 1000,
      );

    const restarted = createEntity(storage);
    const entry = await restarted.getPerpsAccountDisplayCache(accountAddress);

    expect(entry?.summary?.data).toMatchObject({ accountValue: '12' });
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
