import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';

import { createFakePerpSplitStores } from './perpSplitStorage/perpSplitStorage.testUtils';
import { SimpleDbEntityPerp } from './SimpleDbEntityPerp';

import type { IPerpSplitStores } from './perpSplitStorage/perpSplitStorage';
import type { ISimpleDbPerpData } from './SimpleDbEntityPerp';

let mockStores: IPerpSplitStores | undefined;

jest.mock('./perpSplitStorage/perpSplitStores', () => ({
  getPerpSplitStores: () => mockStores,
  preparePerpSplitStores: () => Promise.resolve(),
  flushPerpSplitStoresAfterClear: () => Promise.resolve(),
}));

type IMemoryStorage = ReturnType<typeof createMemoryStorage>;

const savedPerpData: ISimpleDbPerpData = {
  hyperliquidOrderBookTickOptions: {
    BTC: { value: '10' } as never,
  },
  abstractionModeUsers: { '0xabc': 'unifiedAccount' },
  referralBannerSnoozedUntil: { '0xabc': 1_900_000_000_000 },
  hyperliquidCustomSettings: { skipOrderConfirm: true },
  tradingUniverses: [[{ name: 'BTC' } as never]],
};

function createEntity(storage: IMemoryStorage) {
  const entity = new SimpleDbEntityPerp();
  Reflect.set(entity, 'appStorage', storage);
  return entity;
}

async function createEntityWithSavedData(data: ISimpleDbPerpData) {
  const storage = createMemoryStorage(null);
  const entity = createEntity(storage);
  await entity.setPerpData((prev) => ({ ...prev, ...data }));
  return { entity, storage };
}

// What the iOS and Android bridge does to the arguments of a call from the
// UI runtime to the background runtime.
function passThroughNativeBridge<T extends unknown[]>(args: T): T {
  return JSON.parse(JSON.stringify(args)) as T;
}

describe.each([
  ['split storage', () => createFakePerpSplitStores().stores],
  ['single record', () => undefined],
])('SimpleDbEntityPerp.setReferralCode with %s', (_name, createStores) => {
  beforeEach(() => {
    mockStores = createStores();
  });

  afterEach(() => {
    mockStores = undefined;
  });

  it('saves the code from a native bridge call and keeps the other Perps data', async () => {
    const { entity, storage } = await createEntityWithSavedData(savedPerpData);

    await entity.setReferralCode(
      ...passThroughNativeBridge([{ referralCode: 'R7EKUT' }] as const),
    );

    const expected = { ...savedPerpData, referralCode: 'R7EKUT' };
    expect(await entity.getPerpData()).toMatchObject(expected);
    // A new runtime reads the same data back from storage.
    expect(await createEntity(storage).getPerpData()).toMatchObject(expected);
  });

  it('removes the stored code when the code is empty and keeps the other Perps data', async () => {
    const { entity, storage } = await createEntityWithSavedData({
      ...savedPerpData,
      referralCode: 'OLD',
    });

    await entity.setReferralCode(
      ...passThroughNativeBridge([{ referralCode: undefined }] as const),
    );

    const reread = await createEntity(storage).getPerpData();
    expect(reread).toMatchObject(savedPerpData);
    // getPerpData fills a missing code with the OneKey default.
    expect(reread.referralCode).not.toBe('OLD');
  });

  it('does not write when the stored code already matches', async () => {
    const { entity, storage } = await createEntityWithSavedData({
      ...savedPerpData,
      referralCode: 'R7EKUT',
    });
    const writes = storage.setItem.mock.calls.length;

    await entity.setReferralCode({ referralCode: 'R7EKUT' });

    expect(storage.setItem.mock.calls.length).toBe(writes);
  });

  it('does not write when there is no stored code to remove', async () => {
    const { entity, storage } = await createEntityWithSavedData(savedPerpData);
    const writes = storage.setItem.mock.calls.length;

    await entity.setReferralCode({});

    expect(storage.setItem.mock.calls.length).toBe(writes);
  });
});
