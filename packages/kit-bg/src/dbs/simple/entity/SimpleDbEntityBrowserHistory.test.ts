import 'fake-indexeddb/auto';

import { getSimpleDbEntityKey } from '../base/simpleDbFacadeCompatibility';

import { SimpleDbEntityBrowserHistory } from './SimpleDbEntityBrowserHistory';

const mockAppStorageStore = new Map<string, string>();
const mockGetItem = jest.fn(
  async (key: string) => mockAppStorageStore.get(key) ?? null,
);
const mockRemoveItem = jest.fn(async (key: string) => {
  mockAppStorageStore.delete(key);
});

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    getItem: (key: string) => mockGetItem(key),
    removeItem: (key: string) => mockRemoveItem(key),
  },
}));

describe('SimpleDbEntityBrowserHistory (tableStore)', () => {
  const legacyKey = getSimpleDbEntityKey('browserHistory');

  beforeEach(async () => {
    jest.clearAllMocks();
    mockAppStorageStore.clear();
    const entity = new SimpleDbEntityBrowserHistory();
    await entity.clearRawData();
    jest.clearAllMocks();
  });

  it('migrates legacy appStorage entries once and removes the legacy key', async () => {
    mockAppStorageStore.set(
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
    expect(mockRemoveItem).toHaveBeenCalledWith(legacyKey);

    // Subsequent reads do not touch legacy appStorage again.
    mockGetItem.mockClear();
    const full = await entity.getRawData();
    expect(full?.data.map((i) => i.id)).toEqual(['legacy-2', 'legacy-1']);
    expect(mockGetItem).not.toHaveBeenCalled();
  });

  it('adds deduplicated entries newest-first, removes by id, and supports paged reads', async () => {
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
  });
});
