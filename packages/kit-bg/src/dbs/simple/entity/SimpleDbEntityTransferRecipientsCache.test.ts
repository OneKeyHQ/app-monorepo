import { getSimpleDbEntityKey } from '../base/simpleDbFacadeCompatibility';

import {
  SimpleDbEntityTransferRecipientsCache,
  buildTransferRecipientsCacheKey,
} from './SimpleDbEntityTransferRecipientsCache';

const mockCacheStore = new Map<string, { data: unknown; updatedAt: number }>();
const mockCacheGet = jest.fn((key: string) => mockCacheStore.get(key));
const mockCacheSet = jest.fn((key: string, data: unknown) => {
  mockCacheStore.set(key, { data, updatedAt: Date.now() });
});
const mockCacheClear = jest.fn(() => {
  mockCacheStore.clear();
});
const mockRemoveItem = jest.fn(async (_key: string) => undefined);

jest.mock('@onekeyhq/shared/src/storage/SnapshotCache', () => ({
  createNamespacedSnapshotCache: jest.fn(() => ({
    get: (key: string) => mockCacheGet(key),
    set: (key: string, data: unknown) => mockCacheSet(key, data),
    clear: () => mockCacheClear(),
  })),
}));

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    removeItem: (key: string) => mockRemoveItem(key),
  },
}));

describe('SimpleDbEntityTransferRecipientsCache (isolated snapshot cache)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCacheStore.clear();
  });

  it('stores and reads entries per account/network/limit key without touching appStorage', async () => {
    const cache = new SimpleDbEntityTransferRecipientsCache();
    const params = {
      accountId: 'acc-1',
      networkId: 'evm--1',
      limit: 10,
    };

    await cache.setEntry({
      ...params,
      data: [{ address: '0xabc', timestamp: 1 } as any],
      lastUsedDeriveType: 'default',
    });

    const key = buildTransferRecipientsCacheKey(params);
    expect(mockCacheSet).toHaveBeenCalledWith(
      key,
      expect.objectContaining({
        ...params,
        lastUsedDeriveType: 'default',
      }),
    );

    const entry = await cache.getEntry(params);
    expect(entry?.data).toHaveLength(1);
    expect(entry?.lastUsedDeriveType).toBe('default');
    expect(mockRemoveItem).not.toHaveBeenCalled();
  });

  it('clears both the isolated cache and any legacy SimpleDb record', async () => {
    const cache = new SimpleDbEntityTransferRecipientsCache();
    await cache.setEntry({
      accountId: 'acc-1',
      networkId: 'evm--1',
      limit: 10,
      data: [],
    });

    await cache.clear();

    expect(mockCacheClear).toHaveBeenCalledTimes(1);
    expect(mockRemoveItem).toHaveBeenCalledWith(
      getSimpleDbEntityKey('transferRecipientsCache'),
    );
    expect(
      await cache.getEntry({
        accountId: 'acc-1',
        networkId: 'evm--1',
        limit: 10,
      }),
    ).toBeUndefined();
  });
});
