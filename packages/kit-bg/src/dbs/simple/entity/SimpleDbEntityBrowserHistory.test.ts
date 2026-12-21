import 'fake-indexeddb/auto';

import { getSimpleDbEntityKey } from '../base/simpleDbFacadeCompatibility';

import { SimpleDbEntityBrowserHistory } from './SimpleDbEntityBrowserHistory';

const mockWebSimpleDbStore = new Map<string, string>();
const mockAppStorageStore = new Map<string, string>();

const mockWebSimpleDbGetItem = jest.fn(
  async (key: string) => mockWebSimpleDbStore.get(key) ?? null,
);
const mockWebSimpleDbRemoveItem = jest.fn(async (key: string) => {
  mockWebSimpleDbStore.delete(key);
});
const mockAppStorageGetItem = jest.fn(
  async (key: string) => mockAppStorageStore.get(key) ?? null,
);
const mockAppStorageRemoveItem = jest.fn(async (key: string) => {
  mockAppStorageStore.delete(key);
});

const mockStorageHub: {
  $webStorageSimpleDB:
    | {
        getItem: (key: string) => Promise<string | null>;
        removeItem: (key: string) => Promise<void>;
      }
    | undefined;
  appStorage: {
    getItem: (key: string) => Promise<string | null>;
    removeItem: (key: string) => Promise<void>;
  };
} = {
  $webStorageSimpleDB: {
    getItem: (key: string) => mockWebSimpleDbGetItem(key),
    removeItem: (key: string) => mockWebSimpleDbRemoveItem(key),
  },
  appStorage: {
    getItem: (key: string) => mockAppStorageGetItem(key),
    removeItem: (key: string) => mockAppStorageRemoveItem(key),
  },
};

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  get storageHub() {
    return mockStorageHub;
  },
}));

describe('SimpleDbEntityBrowserHistory (tableStore)', () => {
  const legacyKey = getSimpleDbEntityKey('browserHistory');

  beforeEach(async () => {
    jest.clearAllMocks();
    mockWebSimpleDbStore.clear();
    mockAppStorageStore.clear();
    mockStorageHub.$webStorageSimpleDB = {
      getItem: (key: string) => mockWebSimpleDbGetItem(key),
      removeItem: (key: string) => mockWebSimpleDbRemoveItem(key),
    };
    const entity = new SimpleDbEntityBrowserHistory();
    await entity.clearRawData();
    jest.clearAllMocks();
  });

  it('migrates legacy records from $webStorageSimpleDB on web/desktop/ext and removes the legacy key', async () => {
    mockWebSimpleDbStore.set(
      legacyKey,
      JSON.stringify({
        data: {
          data: [
            {
              id: 'legacy-2',
              title: 'Two',
              url: 'https://two.example',
              createdAt: 200,
            },
            {
              id: 'legacy-1',
              title: 'One',
              url: 'https://one.example',
              createdAt: 100,
            },
          ],
        },
        updatedAt: 200,
      }),
    );

    const entity = new SimpleDbEntityBrowserHistory();
    const page = await entity.getPage({ limit: 1, offset: 0 });
    expect(page.total).toBe(2);
    expect(page.data).toEqual([
      {
        id: 'legacy-2',
        title: 'Two',
        url: 'https://two.example',
        createdAt: 200,
      },
    ]);
    expect(mockWebSimpleDbRemoveItem).toHaveBeenCalledWith(legacyKey);
    expect(mockAppStorageGetItem).not.toHaveBeenCalled();

    // Subsequent reads do not touch legacy storage again.
    mockWebSimpleDbGetItem.mockClear();
    const full = await entity.getRawData();
    expect(full?.data.map((i) => i.id)).toEqual(['legacy-2', 'legacy-1']);
    expect(mockWebSimpleDbGetItem).not.toHaveBeenCalled();
  });

  it('falls back to appStorage on native when $webStorageSimpleDB is undefined', async () => {
    mockStorageHub.$webStorageSimpleDB = undefined;
    mockAppStorageStore.set(
      legacyKey,
      JSON.stringify({
        data: {
          data: [
            {
              id: 'native-1',
              title: 'Native',
              url: 'https://native.example',
              createdAt: 100,
            },
          ],
        },
        updatedAt: 100,
      }),
    );

    const entity = new SimpleDbEntityBrowserHistory();
    const raw = await entity.getRawData();
    expect(raw?.data.map((i) => i.id)).toEqual(['native-1']);
    expect(mockAppStorageRemoveItem).toHaveBeenCalledWith(legacyKey);
  });

  it('adds deduplicated entries newest-first, removes by id, and serializes clearRawData after addEntries', async () => {
    const entity = new SimpleDbEntityBrowserHistory();

    await entity.addEntries([
      { id: '1', title: 'A', url: 'https://a.example', createdAt: 10 },
      { id: '2', title: 'B', url: 'https://b.example', createdAt: 20 },
    ]);
    await entity.addEntries([
      { id: '3', title: 'A2', url: 'https://a.example', createdAt: 30 },
    ]);

    const raw = await entity.getRawData();
    expect(raw?.data.map((i) => `${i.id}:${i.title}`)).toEqual(['3:A2', '2:B']);

    await entity.removeEntry('2');
    const afterRemove = await entity.getPage({ limit: 10, offset: 0 });
    expect(afterRemove.total).toBe(1);
    expect(afterRemove.data[0].id).toBe('3');

    // Overlapping addEntries followed by clearRawData must leave history empty.
    const addPromise = entity.addEntries([
      { id: '4', title: 'Race', url: 'https://race.example', createdAt: 40 },
    ]);
    const clearPromise = entity.clearRawData();
    await Promise.all([addPromise, clearPromise]);
    const afterClear = await entity.getPage({ limit: 10, offset: 0 });
    expect(afterClear.total).toBe(0);
    expect(afterClear.data).toEqual([]);
  });

  it('serializes initial read-triggered legacy migration with concurrent clearRawData', async () => {
    const legacyPayload = JSON.stringify({
      data: {
        data: [
          {
            id: 'legacy-race-1',
            title: 'Legacy Race',
            url: 'https://legacy-race.example',
            createdAt: 100,
          },
        ],
      },
      updatedAt: 100,
    });
    mockWebSimpleDbStore.set(legacyKey, legacyPayload);

    let releaseLegacyRead: (() => void) | undefined;
    const legacyReadStarted = new Promise<void>((resolve) => {
      mockWebSimpleDbGetItem.mockImplementationOnce(async (key: string) => {
        resolve();
        await new Promise<void>((unblock) => {
          releaseLegacyRead = unblock;
        });
        return mockWebSimpleDbStore.get(key) ?? null;
      });
    });

    const entity = new SimpleDbEntityBrowserHistory();
    const readPromise = entity.getRawData();
    await legacyReadStarted;

    // Trigger clearRawData while legacy migration is mid-flight.
    const clearPromise = entity.clearRawData();
    releaseLegacyRead?.();

    await Promise.all([readPromise, clearPromise]);

    const afterClear = await entity.getPage({ limit: 10, offset: 0 });
    expect(afterClear.total).toBe(0);
    expect(afterClear.data).toEqual([]);
  });

  it('searches history by case-insensitive title or url with limit and offset', async () => {
    const entity = new SimpleDbEntityBrowserHistory();
    await entity.addEntries([
      {
        id: '1',
        title: 'Alpha Swap',
        url: 'https://alpha.example',
        createdAt: 10,
      },
      {
        id: '2',
        title: 'Beta Docs',
        url: 'https://docs.uniswap.org',
        createdAt: 20,
      },
      {
        id: '3',
        title: 'Uniswap App',
        url: 'https://app.uniswap.org',
        createdAt: 30,
      },
    ]);

    const topMatch = await entity.search({ keyword: 'UNISWAP', limit: 1 });
    expect(topMatch.map((i) => i.id)).toEqual(['3']);

    const secondMatch = await entity.search({
      keyword: 'uniswap',
      limit: 1,
      offset: 1,
    });
    expect(secondMatch.map((i) => i.id)).toEqual(['2']);
  });
});
