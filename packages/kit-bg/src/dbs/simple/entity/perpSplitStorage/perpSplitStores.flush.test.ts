import { flushPerpSplitStores } from './perpSplitStores';

const mockFlushUiSnapshotStoreNow = jest.fn<Promise<boolean>, []>();

jest.mock(
  '@onekeyhq/shared/src/storage/DisplaySnapshotStorage/webUiSnapshotStore',
  () => ({
    flushUiSnapshotStoreNow: () => mockFlushUiSnapshotStoreNow(),
    beginWebUiSnapshotHydration: jest.fn(),
    getWebUiSnapshotHydrationRevision: jest.fn(),
    readWebUiSnapshotEntriesFromIdb: jest.fn(async () => new Map()),
  }),
);

describe('flushPerpSplitStores', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('reports a stalled flush as not durable instead of waiting on it', async () => {
    jest.useFakeTimers();
    mockFlushUiSnapshotStoreNow.mockReturnValue(new Promise(() => undefined));

    const flushed = flushPerpSplitStores();
    jest.advanceTimersByTime(3000);

    await expect(flushed).resolves.toBe(false);
  });

  it('passes through the result of a flush that settles', async () => {
    mockFlushUiSnapshotStoreNow.mockResolvedValue(true);
    await expect(flushPerpSplitStores()).resolves.toBe(true);

    mockFlushUiSnapshotStoreNow.mockRejectedValue(new Error('aborted'));
    await expect(flushPerpSplitStores()).resolves.toBe(false);
  });
});
