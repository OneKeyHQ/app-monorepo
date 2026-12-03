import {
  TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
  createTradingViewNativeLayouts,
} from '@onekeyhq/shared/types/tradingViewNative';
import type { ITradingViewNativeLayouts } from '@onekeyhq/shared/types/tradingViewNative';

import ServiceTradingViewNativeLayouts from './ServiceTradingViewNativeLayouts';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
  backgroundMethodForDev:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
}));

jest.mock('../dbs/simple/tableStore/createTableStore', () => {
  const { OneKeyLocalError } = jest.requireActual<
    typeof import('@onekeyhq/shared/src/errors')
  >('@onekeyhq/shared/src/errors');
  const rows = new Map<string, Record<string, unknown>>();
  const failures = { list: 0 };
  // A read that completes before writes made meanwhile land, as two tabs'
  // IndexedDB transactions can.
  const reads = { delayMs: 0 };
  return {
    rows,
    failures,
    reads,
    createTableStore: () => ({
      list: async () => {
        if (failures.list > 0) {
          failures.list -= 1;
          throw new OneKeyLocalError('unreadable');
        }
        const snapshot = [...rows.values()].map((row) => ({ ...row }));
        if (reads.delayMs) {
          await new Promise((resolve) => {
            setTimeout(resolve, reads.delayMs);
          });
        }
        return snapshot;
      },
      upsertMany: async (items: Array<Record<string, unknown>>) => {
        for (const item of items) rows.set(String(item.key), { ...item });
      },
      deleteById: async (id: string) => {
        rows.delete(id);
      },
    }),
  };
});

jest.mock('../dbs/simple/mapStore/createMapStore', () => {
  const entries = new Map<string, unknown>();
  const reads = { delayMs: 0 };
  return {
    entries,
    reads,
    createMapStore: () => ({
      get: async (key: string) => {
        const value = entries.get(key);
        if (reads.delayMs) {
          await new Promise((resolve) => {
            setTimeout(resolve, reads.delayMs);
          });
        }
        return value;
      },
      set: async (key: string, value: unknown) => {
        entries.set(key, value);
      },
    }),
  };
});

function mockCreateAtomHolder(name: string, initialValue: unknown = null) {
  let value: unknown = initialValue;
  return {
    name,
    ready: async () => ({ initialValue }),
    get: async () => value,
    set: jest.fn(async (next: unknown) => {
      value = next;
    }),
    reset: () => {
      value = initialValue;
    },
  };
}

jest.mock('../states/jotai/atoms/perps', () => ({
  perpsTradingViewLayoutsAtom: mockCreateAtomHolder(
    'perpsTradingViewLayoutsAtom',
  ),
  perpsTradingViewChartSettingsPersistAtom: mockCreateAtomHolder(
    'perpsTradingViewChartSettingsPersistAtom',
    { theme: 'default', volume: true },
  ),
  perpsTradingViewIndicatorSettingsPersistAtom: mockCreateAtomHolder(
    'perpsTradingViewIndicatorSettingsPersistAtom',
    { mainIndicators: [] },
  ),
  perpsTradingViewMultiChartPersistAtom: mockCreateAtomHolder(
    'perpsTradingViewMultiChartPersistAtom',
    { preset: '1', panels: {} },
  ),
}));
jest.mock('../states/jotai/atoms/market', () => ({
  marketTradingViewLayoutsAtom: mockCreateAtomHolder(
    'marketTradingViewLayoutsAtom',
  ),
  marketTradingViewChartSettingsPersistAtom: mockCreateAtomHolder(
    'marketTradingViewChartSettingsPersistAtom',
  ),
  marketTradingViewIndicatorSettingsPersistAtom: mockCreateAtomHolder(
    'marketTradingViewIndicatorSettingsPersistAtom',
  ),
}));

// The persisted atoms another tab wrote, by storage key.
jest.mock('../states/jotai/jotaiStorage', () => {
  const stored = new Map<string, unknown>();
  return {
    stored,
    buildJotaiStorageKey: (name: string) => `g_states_v5:${name}`,
    onekeyJotaiStorage: {
      getItem: async (key: string, initialValue: unknown) =>
        stored.get(key) ?? initialValue,
    },
  };
});

const {
  failures,
  reads: tableReads,
  rows,
} = jest.requireMock<{
  rows: Map<string, Record<string, unknown>>;
  failures: { list: number };
  reads: { delayMs: number };
}>('../dbs/simple/tableStore/createTableStore');
const { entries, reads: mapReads } = jest.requireMock<{
  entries: Map<string, unknown>;
  reads: { delayMs: number };
}>('../dbs/simple/mapStore/createMapStore');
const perpsAtoms = jest.requireMock<
  Record<string, ReturnType<typeof mockCreateAtomHolder>>
>('../states/jotai/atoms/perps');
const perpsAtom = perpsAtoms.perpsTradingViewLayoutsAtom;
const { stored: jotaiStored } = jest.requireMock<{
  stored: Map<string, unknown>;
}>('../states/jotai/jotaiStorage');

// Another web tab's background, connected over one in-memory channel.
class FakeBroadcastChannel {
  static open = new Set<FakeBroadcastChannel>();

  onmessage: ((event: { data: unknown }) => void) | null = null;

  constructor(readonly name: string) {
    FakeBroadcastChannel.open.add(this);
  }

  postMessage(data: unknown) {
    for (const channel of FakeBroadcastChannel.open) {
      if (channel !== this && channel.name === this.name) {
        channel.onmessage?.({ data });
      }
    }
  }

  close() {
    FakeBroadcastChannel.open.delete(this);
  }
}

const createService = () =>
  new ServiceTradingViewNativeLayouts({ backgroundApi: {} });

const readPerps = async () =>
  (await perpsAtom.get()) as ITradingViewNativeLayouts | null;

// Lets the queued background work, e.g. a refresh, run.
const flush = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

function seedRow(row: Record<string, unknown>) {
  rows.set(`${String(row.namespace)}:${String(row.id)}`, {
    key: `${String(row.namespace)}:${String(row.id)}`,
    ...row,
  });
}

const originalBroadcastChannel = globalThis.BroadcastChannel;

beforeEach(() => {
  rows.clear();
  entries.clear();
  failures.list = 0;
  tableReads.delayMs = 0;
  mapReads.delayMs = 0;
  jotaiStored.clear();
  for (const holder of Object.values(perpsAtoms)) {
    holder.reset();
    holder.set.mockClear();
  }
  FakeBroadcastChannel.open.clear();
  globalThis.BroadcastChannel =
    FakeBroadcastChannel as unknown as typeof BroadcastChannel;
});

afterAll(() => {
  globalThis.BroadcastChannel = originalBroadcastChannel;
});

describe('ServiceTradingViewNativeLayouts', () => {
  it('reads its namespace into the atom once, in the order made', async () => {
    seedRow({
      namespace: 'perps',
      id: 'b',
      name: 'B',
      createdAt: 2,
      updatedAt: 2,
    });
    seedRow({
      namespace: 'perps',
      id: 'a',
      name: 'A',
      createdAt: 1,
      updatedAt: 3,
      symbols: JSON.stringify(['BTC', 'ETH']),
    });
    seedRow({
      namespace: 'market',
      id: 'c',
      name: 'C',
      createdAt: 1,
      updatedAt: 1,
    });
    entries.set('perps', { activeLayoutId: 'b', autoSave: false });
    const service = createService();

    await service.loadLayouts('perps');
    expect(await readPerps()).toEqual({
      activeLayoutId: 'b',
      autoSave: false,
      revision: 0,
      layouts: [
        {
          id: 'a',
          name: 'A',
          createdAt: 1,
          updatedAt: 3,
          symbols: ['BTC', 'ETH'],
        },
        { id: 'b', name: 'B', createdAt: 2, updatedAt: 2 },
      ],
    });

    rows.clear();
    await service.loadLayouts('perps');
    expect((await readPerps())?.layouts).toHaveLength(2);
  });

  it('opens the default layout when storage cannot be read', async () => {
    failures.list = 1;
    await createService().loadLayouts('perps');
    expect(await readPerps()).toEqual(createTradingViewNativeLayouts());
  });

  it('stores only the fields a page changed', async () => {
    seedRow({
      namespace: 'perps',
      id: 'a',
      name: 'Renamed elsewhere',
      createdAt: 1,
      updatedAt: 1,
      symbols: JSON.stringify(['BTC']),
    });
    seedRow({
      namespace: 'perps',
      id: 'gone',
      createdAt: 1,
      updatedAt: 1,
    });
    seedRow({
      namespace: 'market',
      id: 'a',
      name: 'Market',
      createdAt: 1,
      updatedAt: 1,
    });
    entries.set('perps', { activeLayoutId: 'a', autoSave: true });

    await createService().saveLayoutChanges('perps', {
      layouts: [
        {
          // An older copy: its name is not one of the changed fields.
          layout: {
            id: 'a',
            name: 'Old name',
            createdAt: 1,
            updatedAt: 5,
            interval: '1h',
          },
          fields: ['updatedAt', 'interval', 'symbols'],
        },
        {
          layout: {
            id: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
            createdAt: 0,
            updatedAt: 4,
            symbols: ['ETH'],
          },
        },
      ],
      deletedLayoutIds: ['gone'],
      settings: { autoSave: false },
    });

    expect(Object.fromEntries(rows)).toEqual({
      'perps:a': {
        key: 'perps:a',
        namespace: 'perps',
        id: 'a',
        name: 'Renamed elsewhere',
        createdAt: 1,
        updatedAt: 5,
        interval: '1h',
      },
      [`perps:${TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID}`]: {
        key: `perps:${TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID}`,
        namespace: 'perps',
        id: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
        createdAt: 0,
        updatedAt: 4,
        symbols: JSON.stringify(['ETH']),
      },
      'market:a': {
        key: 'market:a',
        namespace: 'market',
        id: 'a',
        name: 'Market',
        createdAt: 1,
        updatedAt: 1,
      },
    });
    expect(entries.get('perps')).toEqual({
      activeLayoutId: 'a',
      autoSave: false,
    });
  });

  it("takes another page's list and keeps this page's open layout", async () => {
    seedRow({
      namespace: 'perps',
      id: 'open',
      name: 'Open here',
      createdAt: 1,
      updatedAt: 1,
    });
    const thisPage = createService();
    await thisPage.loadLayouts('perps');
    await perpsAtom.set({
      ...(await readPerps()),
      activeLayoutId: 'open',
      revision: 2,
    });

    // The other page deletes the layout open here and adds one.
    const otherPage = createService();
    await otherPage.saveLayoutChanges('perps', {
      layouts: [
        { layout: { id: 'new', name: 'New', createdAt: 2, updatedAt: 2 } },
      ],
      deletedLayoutIds: ['open'],
    });
    await flush();

    expect(await readPerps()).toEqual({
      activeLayoutId: 'open',
      autoSave: true,
      revision: 2,
      layouts: [
        { id: 'new', name: 'New', createdAt: 2, updatedAt: 2 },
        { id: 'open', name: 'Open here', createdAt: 1, updatedAt: 1 },
      ],
    });
  });

  it('opens a layout another tab opened, with the chart state it wrote', async () => {
    seedRow({ namespace: 'perps', id: 'a', createdAt: 1, updatedAt: 1 });
    seedRow({ namespace: 'perps', id: 'b', createdAt: 2, updatedAt: 2 });
    entries.set('perps', { activeLayoutId: 'a', autoSave: true });
    const thisTab = createService();
    await thisTab.loadLayouts('perps');

    // The other tab writes layout b's chart state, then stores b as open.
    jotaiStored.set('g_states_v5:perpsTradingViewChartSettingsPersistAtom', {
      theme: 'b',
    });
    jotaiStored.set('g_states_v5:perpsTradingViewMultiChartPersistAtom', {
      preset: '2h',
      panels: {},
    });
    await createService().saveLayoutChanges('perps', {
      settings: { activeLayoutId: 'b' },
    });
    await flush();

    expect(await readPerps()).toMatchObject({
      activeLayoutId: 'b',
      revision: 1,
    });
    expect(
      await perpsAtoms.perpsTradingViewChartSettingsPersistAtom.get(),
    ).toEqual({ theme: 'b', volume: true });
    expect(
      await perpsAtoms.perpsTradingViewMultiChartPersistAtom.get(),
    ).toEqual({ preset: '2h', panels: {} });
    // Nothing stored for it: the indicators stay as they are.
    expect(
      perpsAtoms.perpsTradingViewIndicatorSettingsPersistAtom.set,
    ).not.toHaveBeenCalled();
  });

  it('keeps a layout it opened itself while another tab saves', async () => {
    seedRow({ namespace: 'perps', id: 'a', createdAt: 1, updatedAt: 1 });
    seedRow({ namespace: 'perps', id: 'b', createdAt: 2, updatedAt: 2 });
    entries.set('perps', { activeLayoutId: 'a', autoSave: true });
    const thisTab = createService();
    await thisTab.loadLayouts('perps');
    await perpsAtom.set({ ...(await readPerps()), activeLayoutId: 'b' });
    await thisTab.saveLayoutChanges('perps', {
      settings: { activeLayoutId: 'b' },
    });

    await createService().saveLayoutChanges('perps', {
      layouts: [
        {
          layout: { id: 'b', createdAt: 2, updatedAt: 9 },
          fields: ['updatedAt'],
        },
      ],
    });
    await flush();

    expect(await readPerps()).toMatchObject({
      activeLayoutId: 'b',
      revision: 0,
    });
    expect(
      perpsAtoms.perpsTradingViewChartSettingsPersistAtom.set,
    ).not.toHaveBeenCalled();
  });

  it('takes autosave another tab turned off', async () => {
    entries.set('perps', { activeLayoutId: 'default', autoSave: true });
    const thisTab = createService();
    await thisTab.loadLayouts('perps');

    await createService().saveLayoutChanges('perps', {
      settings: { autoSave: false },
    });
    await flush();

    expect(await readPerps()).toMatchObject({ autoSave: false, revision: 0 });
  });

  it('lets two tabs saving at once keep both of their changes', async () => {
    // Web Locks shared by the tabs of an origin: one request at a time.
    let queue = Promise.resolve();
    const locks = {
      request: (_name: string, task: () => Promise<void>) => {
        const run = queue.then(task);
        queue = run.catch(() => undefined);
        return run;
      },
    };
    const navigatorDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'navigator',
    );
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { locks },
    });
    try {
      seedRow({
        namespace: 'perps',
        id: 'a',
        name: 'Old',
        createdAt: 1,
        updatedAt: 1,
        interval: '1h',
      });
      entries.set('perps', { activeLayoutId: 'default', autoSave: true });
      tableReads.delayMs = 5;
      mapReads.delayMs = 5;
      const layout = { id: 'a', name: 'Old', createdAt: 1, updatedAt: 1 };

      await Promise.all([
        createService().saveLayoutChanges('perps', {
          layouts: [
            { layout: { ...layout, name: 'Renamed' }, fields: ['name'] },
          ],
          settings: { activeLayoutId: 'a' },
        }),
        createService().saveLayoutChanges('perps', {
          layouts: [
            {
              layout: { ...layout, updatedAt: 2, interval: '4h' },
              fields: ['updatedAt', 'interval'],
            },
          ],
          settings: { autoSave: false },
        }),
      ]);

      expect(rows.get('perps:a')).toMatchObject({
        name: 'Renamed',
        updatedAt: 2,
        interval: '4h',
      });
      expect(entries.get('perps')).toEqual({
        activeLayoutId: 'a',
        autoSave: false,
      });
    } finally {
      if (navigatorDescriptor) {
        Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'navigator');
      }
    }
  });
});
