import 'fake-indexeddb/auto';

import { getSimpleDbEntityKey } from '../base/simpleDbFacadeCompatibility';

import {
  SimpleDbEntityTransferRecipientsCache,
  TRANSFER_RECIPIENTS_CACHE_MAX_ENTRIES,
} from './SimpleDbEntityTransferRecipientsCache';

const mockRemoveItem = jest.fn(async (_key: string) => undefined);

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  storageHub: {
    $webStorageSimpleDB: {
      removeItem: (key: string) => mockRemoveItem(key),
    },
    appStorage: {
      removeItem: (key: string) => mockRemoveItem(key),
    },
  },
}));

describe('SimpleDbEntityTransferRecipientsCache (mapStore)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    const cache = new SimpleDbEntityTransferRecipientsCache();
    await cache.clear();
    jest.clearAllMocks();
  });

  it('persists derived HD account IDs containing apostrophes and reads them back', async () => {
    const cache = new SimpleDbEntityTransferRecipientsCache();
    const params = {
      accountId: "hd-1--m/44'/60'/0'/0/0",
      networkId: 'evm--1',
      limit: 10,
    };

    await cache.setEntry({
      ...params,
      data: [{ address: '0xabc', timestamp: 1 } as any],
      lastUsedDeriveType: 'default',
    });

    const entry = await cache.getEntry(params);
    expect(entry?.data).toHaveLength(1);
    expect(entry?.lastUsedDeriveType).toBe('default');
    expect(mockRemoveItem).not.toHaveBeenCalled();
  });

  it('evicts oldest entries beyond TRANSFER_RECIPIENTS_CACHE_MAX_ENTRIES', async () => {
    const cache = new SimpleDbEntityTransferRecipientsCache();
    const nowSpy = jest.spyOn(Date, 'now');
    let clock = 1000;
    nowSpy.mockImplementation(() => {
      clock += 10;
      return clock;
    });

    try {
      for (let i = 0; i <= TRANSFER_RECIPIENTS_CACHE_MAX_ENTRIES; i += 1) {
        await cache.setEntry({
          accountId: `acc-${i}`,
          networkId: 'evm--1',
          limit: 10,
          data: [],
        });
      }

      // Oldest entry (`acc-0`) was evicted; newest remains.
      expect(
        await cache.getEntry({
          accountId: 'acc-0',
          networkId: 'evm--1',
          limit: 10,
        }),
      ).toBeUndefined();
      expect(
        await cache.getEntry({
          accountId: `acc-${TRANSFER_RECIPIENTS_CACHE_MAX_ENTRIES}`,
          networkId: 'evm--1',
          limit: 10,
        }),
      ).toBeDefined();
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('clears both mapStore and any legacy SimpleDb record', async () => {
    const cache = new SimpleDbEntityTransferRecipientsCache();
    await cache.setEntry({
      accountId: 'acc-1',
      networkId: 'evm--1',
      limit: 10,
      data: [],
    });

    await cache.clear();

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
