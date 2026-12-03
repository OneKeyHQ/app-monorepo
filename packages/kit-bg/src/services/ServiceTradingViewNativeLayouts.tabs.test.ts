import { createTradingViewNativeLayouts } from '@onekeyhq/shared/types/tradingViewNative';
import type { ITradingViewNativeLayouts } from '@onekeyhq/shared/types/tradingViewNative';

import type ServiceTradingViewNativeLayouts from './ServiceTradingViewNativeLayouts';

// Each test tab loads the service and its atoms in a module registry of its
// own, as each web tab runs a background of its own. They share storage and
// the broadcast channel.

type IMockStorage = {
  rows: Map<string, Record<string, unknown>>;
  entries: Map<string, unknown>;
  jotai: Map<string, unknown>;
};

function mockSharedStorage(): IMockStorage {
  const holder = globalThis as unknown as { mockTabsStorage?: IMockStorage };
  holder.mockTabsStorage ??= {
    rows: new Map(),
    entries: new Map(),
    jotai: new Map(),
  };
  return holder.mockTabsStorage;
}

function mockCreateAtomHolder(name: string, initialValue: unknown = null) {
  let value: unknown = initialValue;
  const listeners = new Set<() => void>();
  return {
    name,
    ready: async () => ({ initialValue }),
    get: async () => value,
    set: jest.fn(async (next: unknown) => {
      value = next;
      listeners.forEach((listener) => listener());
    }),
    sub: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
  backgroundMethodForDev:
    () => (_target: unknown, _key: string, descriptor: unknown) =>
      descriptor,
}));

jest.mock('../dbs/simple/tableStore/createTableStore', () => ({
  createTableStore: () => ({
    list: async () => [...mockSharedStorage().rows.values()],
    upsertMany: async (items: Array<Record<string, unknown>>) => {
      for (const item of items) {
        mockSharedStorage().rows.set(String(item.key), { ...item });
      }
    },
    deleteById: async (id: string) => {
      mockSharedStorage().rows.delete(id);
    },
  }),
}));

jest.mock('../dbs/simple/mapStore/createMapStore', () => ({
  createMapStore: () => ({
    get: async (key: string) => mockSharedStorage().entries.get(key),
    set: async (key: string, value: unknown) => {
      mockSharedStorage().entries.set(key, value);
    },
  }),
}));

jest.mock('../states/jotai/jotaiStorage', () => ({
  buildJotaiStorageKey: (name: string) => `g_states_v5:${name}`,
  onekeyJotaiStorage: {
    getItem: async (key: string, initialValue: unknown) =>
      mockSharedStorage().jotai.get(key) ?? initialValue,
  },
}));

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

// Delivers to the other open channels of the name after the current task,
// as BroadcastChannel does.
class FakeBroadcastChannel {
  static open = new Set<FakeBroadcastChannel>();

  static posted = 0;

  onmessage: ((event: { data: unknown }) => void) | null = null;

  constructor(readonly name: string) {
    FakeBroadcastChannel.open.add(this);
  }

  postMessage(data: unknown) {
    FakeBroadcastChannel.posted += 1;
    const cloned: unknown = structuredClone(data);
    for (const channel of FakeBroadcastChannel.open) {
      if (channel !== this && channel.name === this.name) {
        setTimeout(() => channel.onmessage?.({ data: cloned }), 0);
      }
    }
  }

  close() {
    FakeBroadcastChannel.open.delete(this);
  }
}

type IAtomHolder = ReturnType<typeof mockCreateAtomHolder>;

type ITab = {
  service: ServiceTradingViewNativeLayouts;
  perps: Record<string, IAtomHolder>;
};

function openTab(): ITab {
  let tab: ITab | undefined;
  jest.isolateModules(() => {
    const Service = jest.requireActual<{
      default: typeof ServiceTradingViewNativeLayouts;
    }>('./ServiceTradingViewNativeLayouts').default;
    tab = {
      service: new Service({ backgroundApi: {} }),
      perps: jest.requireMock<Record<string, IAtomHolder>>(
        '../states/jotai/atoms/perps',
      ),
    };
  });
  if (!tab) throw new TypeError('No tab');
  return tab;
}

// Lets the messages on their way and the work they start finish.
const flush = async () => {
  for (let i = 0; i < 3; i += 1) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};

const readLayouts = async (tab: ITab) =>
  (await tab.perps.perpsTradingViewLayoutsAtom.get()) as ITradingViewNativeLayouts;

const originalBroadcastChannel = globalThis.BroadcastChannel;

beforeEach(() => {
  const storage = mockSharedStorage();
  storage.rows.clear();
  storage.entries.clear();
  storage.jotai.clear();
  FakeBroadcastChannel.open.clear();
  FakeBroadcastChannel.posted = 0;
  globalThis.BroadcastChannel =
    FakeBroadcastChannel as unknown as typeof BroadcastChannel;
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  globalThis.BroadcastChannel = originalBroadcastChannel;
});

describe('ServiceTradingViewNativeLayouts across tabs', () => {
  it('gives every tab a chart setting one tab changed', async () => {
    const first = openTab();
    const second = openTab();
    await first.service.loadLayouts('perps');
    await second.service.loadLayouts('perps');

    await first.perps.perpsTradingViewIndicatorSettingsPersistAtom.set({
      mainIndicators: ['MA'],
    });
    await flush();

    expect(
      await second.perps.perpsTradingViewIndicatorSettingsPersistAtom.get(),
    ).toEqual({ mainIndicators: ['MA'] });
    // The second tab does not send the value back.
    expect(
      first.perps.perpsTradingViewIndicatorSettingsPersistAtom.set,
    ).toHaveBeenCalledTimes(1);
  });

  it('opens a layout in every tab', async () => {
    const first = openTab();
    const second = openTab();
    await first.service.loadLayouts('perps');
    await second.service.loadLayouts('perps');

    const opened: ITradingViewNativeLayouts = {
      ...createTradingViewNativeLayouts(),
      activeLayoutId: 'b',
      layouts: [{ id: 'b', name: 'B', createdAt: 1, updatedAt: 1 }],
      revision: 1,
    };
    await first.perps.perpsTradingViewLayoutsAtom.set(opened);
    await flush();

    expect(await readLayouts(second)).toEqual(opened);
  });

  it('keeps the later of two changes made at once in both tabs', async () => {
    const first = openTab();
    const second = openTab();
    await first.service.loadLayouts('perps');
    await second.service.loadLayouts('perps');
    const now = jest.spyOn(Date, 'now');

    now.mockReturnValue(100);
    await first.perps.perpsTradingViewChartSettingsPersistAtom.set({
      theme: 'first',
    });
    now.mockReturnValue(200);
    await second.perps.perpsTradingViewChartSettingsPersistAtom.set({
      theme: 'second',
    });
    await flush();

    for (const tab of [first, second]) {
      expect(
        await tab.perps.perpsTradingViewChartSettingsPersistAtom.get(),
      ).toEqual({ theme: 'second' });
    }
  });

  it('reads the chart state back as it starts and tells no tab what it read', async () => {
    const first = openTab();
    await first.service.loadLayouts('perps');
    await first.perps.perpsTradingViewLayoutsAtom.set({
      ...(await readLayouts(first)),
      revision: 3,
    });
    await flush();
    const postedBefore = FakeBroadcastChannel.posted;

    // Another tab saved these since the second tab started.
    mockSharedStorage().jotai.set(
      'g_states_v5:perpsTradingViewChartSettingsPersistAtom',
      { theme: 'stored' },
    );
    const second = openTab();
    await second.service.loadLayouts('perps');
    await flush();

    expect(
      await second.perps.perpsTradingViewChartSettingsPersistAtom.get(),
    ).toEqual({ theme: 'stored', volume: true });
    expect(FakeBroadcastChannel.posted).toBe(postedBefore);
    expect((await readLayouts(first)).revision).toBe(3);
  });
});
