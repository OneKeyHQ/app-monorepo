/**
 * Web, desktop and extension back the Perps split with the shared UI
 * snapshot database. What has to hold is that a later session (a reload, or a
 * restarted extension service worker) reads back what this one wrote, even
 * though the in-memory map starts empty.
 */
import 'fake-indexeddb/auto';

import { __resetWebUiSnapshotStoreForTests } from '@onekeyhq/shared/src/storage/DisplaySnapshotStorage/webUiSnapshotStore';
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';

import type { SimpleDbEntityPerp as ISimpleDbEntityPerp } from '../SimpleDbEntityPerp';

type IMemoryStorage = ReturnType<typeof createMemoryStorage>;

// Each "session" gets fresh module state (stores, prepare promise, the store
// module's write queue), as a page reload or a new service worker would. The
// in-memory map lives on globalThis, so the test clears it between sessions.
function createSession(storage: IMemoryStorage) {
  let entity: ISimpleDbEntityPerp | undefined;
  let flush: (() => Promise<boolean>) | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { SimpleDbEntityPerp } = require('../SimpleDbEntityPerp') as {
      SimpleDbEntityPerp: new () => ISimpleDbEntityPerp;
    };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const store =
      require('@onekeyhq/shared/src/storage/DisplaySnapshotStorage/webUiSnapshotStore') as {
        flushUiSnapshotStoreNow: () => Promise<boolean>;
      };
    entity = new SimpleDbEntityPerp();
    flush = store.flushUiSnapshotStoreNow;
  });
  Reflect.set(entity as object, 'appStorage', storage);
  return {
    entity: entity as ISimpleDbEntityPerp,
    flush: flush as () => Promise<boolean>,
  };
}

function storedCore(storage: IMemoryStorage) {
  const raw = storage.value as string | null;
  return raw ? (JSON.parse(raw) as { data: Record<string, unknown> }).data : {};
}

describe('Perps split storage on web/desktop/extension', () => {
  beforeEach(() => {
    __resetWebUiSnapshotStoreForTests();
  });

  it('reads back what an earlier session wrote', async () => {
    const storage = createMemoryStorage(null);
    const { entity: first, flush } = createSession(storage);
    await first.setPerpData((prev) => ({
      ...prev,
      hyperliquidTermsAccepted: true,
    }));
    await first.setTradingUniverse({
      universes: [[{ name: 'BTC' } as never]],
      marginTablesMapList: [],
    });
    await first.setActiveAssetCtxSnapshotCache({
      coin: '@107',
      ctx: {},
    } as never);
    expect(await flush()).toBe(true);

    // The universe never entered the SimpleDB record.
    expect(storedCore(storage)).toEqual({ hyperliquidTermsAccepted: true });

    // A new session: the in-memory map is gone, IndexedDB is not.
    __resetWebUiSnapshotStoreForTests();
    const { entity: second } = createSession(storage);
    const data = await second.getPerpData();

    expect(data.hyperliquidTermsAccepted).toBe(true);
    expect(data.tradingUniverses).toEqual([[{ name: 'BTC' }]]);
    expect(
      (
        await second.getActiveAssetCtxSnapshotCache({
          coin: '@107',
          maxAgeMs: 60_000,
        })
      )?.data.coin,
    ).toBe('@107');
  });

  it('removes cleared records from IndexedDB before a restart', async () => {
    const storage = createMemoryStorage(null);
    const { entity: first, flush } = createSession(storage);
    await first.setTradingUniverse({
      universes: [[{ name: 'BTC' } as never]],
      marginTablesMapList: [],
    });
    expect(await flush()).toBe(true);

    await first.clearRawData();
    // Restart at once: nothing queued behind the store's debounce survives.
    __resetWebUiSnapshotStoreForTests();
    const { entity: second } = createSession(storage);

    expect((await second.getPerpData()).tradingUniverses).toBeUndefined();
  });
});
