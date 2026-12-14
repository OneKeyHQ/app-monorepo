import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';

import { createFakePerpSplitStores } from './perpSplitStorage/perpSplitStorage.testUtils';
import { SimpleDbEntityPerp } from './SimpleDbEntityPerp';

import type { IPerpSplitStores } from './perpSplitStorage/perpSplitStorage';

let mockStores: IPerpSplitStores | undefined;

jest.mock('./perpSplitStorage/perpSplitStores', () => ({
  getPerpSplitStores: () => mockStores,
  preparePerpSplitStores: () => Promise.resolve(),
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

    await entity.clearRawData();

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
