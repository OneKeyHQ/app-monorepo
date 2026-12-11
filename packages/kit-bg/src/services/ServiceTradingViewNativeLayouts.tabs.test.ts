import type { ITradingViewNativeLayouts } from '@onekeyhq/shared/types/tradingViewNative';

import type ServiceTradingViewNativeLayouts from './ServiceTradingViewNativeLayouts';

// Each test tab loads the service and its atoms in a module registry of its
// own, as each web tab runs a background of its own. They share storage and
// the broadcast channel.

type IMockStorage = {
  rows: Map<string, Record<string, unknown>>;
  entries: Map<string, unknown>;
  jotai: Map<string, unknown>;
  // How long a read of the layouts takes, to have one on its way.
  readDelayMs: number;
};

function mockSharedStorage(): IMockStorage {
  const holder = globalThis as unknown as { mockTabsStorage?: IMockStorage };
  holder.mockTabsStorage ??= {
    rows: new Map(),
    entries: new Map(),
    jotai: new Map(),
    readDelayMs: 0,
  };
  return holder.mockTabsStorage;
}

async function mockRead<T>(value: T): Promise<T> {
  const { readDelayMs } = mockSharedStorage();
  if (readDelayMs) {
    await new Promise((resolve) => {
      setTimeout(resolve, readDelayMs);
    });
  }
  return value;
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
    list: async () => mockRead([...mockSharedStorage().rows.values()]),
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
    get: async (key: string) => mockRead(mockSharedStorage().entries.get(key)),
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

// Every autosave value the tab's atom was given since it first showed it off.
const autoSaveShown = (tab: ITab) => {
  const values = tab.perps.perpsTradingViewLayoutsAtom.set.mock.calls.map(
    ([value]) => (value as ITradingViewNativeLayouts).autoSave,
  );
  return values.slice(values.indexOf(false));
};

function seedLayout(layout: Record<string, unknown>) {
  mockSharedStorage().rows.set(`perps:${String(layout.id)}`, {
    key: `perps:${String(layout.id)}`,
    namespace: 'perps',
    ...layout,
  });
}

// Opens a layout as the layouts manager does: its atom first, then storage.
async function openAsManager(tab: ITab, id: string, openedAt: number) {
  const shown = await readLayouts(tab);
  const layouts = shown.layouts.map((layout) =>
    layout.id === id ? { ...layout, openedAt } : layout,
  );
  await tab.perps.perpsTradingViewLayoutsAtom.set({
    ...shown,
    activeLayoutId: id,
    layouts,
    revision: shown.revision + 1,
  });
  await tab.service.saveLayoutChanges('perps', {
    layouts: layouts
      .filter((layout) => layout.id === id)
      .map((layout) => ({ layout, fields: ['openedAt'] })),
    ...(shown.activeLayoutId === id
      ? {}
      : { settings: { activeLayoutId: id } }),
  });
}

// Web Locks shared by the tabs of an origin: one request at a time.
function createFakeLocks() {
  let queue = Promise.resolve();
  return {
    request: <T>(_name: string, task: () => Promise<T>) => {
      const run = queue.then(task);
      queue = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
}

const originalBroadcastChannel = globalThis.BroadcastChannel;
const navigatorDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'navigator',
);

beforeEach(() => {
  const storage = mockSharedStorage();
  storage.rows.clear();
  storage.entries.clear();
  storage.jotai.clear();
  storage.readDelayMs = 0;
  FakeBroadcastChannel.open.clear();
  FakeBroadcastChannel.posted = 0;
  globalThis.BroadcastChannel =
    FakeBroadcastChannel as unknown as typeof BroadcastChannel;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { locks: createFakeLocks() },
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  globalThis.BroadcastChannel = originalBroadcastChannel;
  if (navigatorDescriptor) {
    Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'navigator');
  }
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
    seedLayout({ id: 'a', name: 'A', createdAt: 1, updatedAt: 1 });
    seedLayout({ id: 'b', name: 'B', createdAt: 2, updatedAt: 2 });
    mockSharedStorage().entries.set('perps', {
      activeLayoutId: 'a',
      autoSave: true,
    });
    const first = openTab();
    const second = openTab();
    await first.service.loadLayouts('perps');
    await second.service.loadLayouts('perps');

    // The second tab opened a layout before, as the first is about to: both
    // then count one layout opened.
    await second.perps.perpsTradingViewLayoutsAtom.set({
      ...(await readLayouts(second)),
      revision: 1,
    });
    await openAsManager(first, 'b', 9);
    await flush();

    // The charts of the other tab remount on it, whatever it counted
    // before; the opener's do so once.
    expect(await readLayouts(second)).toMatchObject({
      activeLayoutId: 'b',
      revision: 2,
    });
    expect(await readLayouts(first)).toMatchObject({
      activeLayoutId: 'b',
      revision: 1,
    });
    expect((await readLayouts(second)).layouts[1]).toMatchObject({
      id: 'b',
      openedAt: 9,
    });
  });

  it('keeps autosave one tab turned off while another renames a layout', async () => {
    const layout = { id: 'a', name: 'Old', createdAt: 1, updatedAt: 1 };
    seedLayout(layout);
    mockSharedStorage().entries.set('perps', {
      activeLayoutId: 'a',
      autoSave: true,
    });
    const first = openTab();
    const second = openTab();
    await first.service.loadLayouts('perps');
    await second.service.loadLayouts('perps');

    // Each tab changes its own atom before it hears of the other's step.
    await first.perps.perpsTradingViewLayoutsAtom.set({
      ...(await readLayouts(first)),
      autoSave: false,
    });
    await second.perps.perpsTradingViewLayoutsAtom.set({
      ...(await readLayouts(second)),
      layouts: [{ ...layout, name: 'Renamed' }],
    });
    await Promise.all([
      first.service.saveLayoutChanges('perps', {
        settings: { autoSave: false },
      }),
      second.service.saveLayoutChanges('perps', {
        layouts: [{ layout: { ...layout, name: 'Renamed' }, fields: ['name'] }],
      }),
    ]);
    await flush();

    for (const tab of [first, second]) {
      expect(await readLayouts(tab)).toMatchObject({
        activeLayoutId: 'a',
        autoSave: false,
        layouts: [{ id: 'a', name: 'Renamed' }],
        revision: 0,
      });
    }
  });

  it('keeps a step still on its way to storage when another tab saves', async () => {
    const layout = { id: 'a', name: 'Old', createdAt: 1, updatedAt: 1 };
    seedLayout(layout);
    const first = openTab();
    const second = openTab();
    await first.service.loadLayouts('perps');
    await second.service.loadLayouts('perps');

    await second.service.saveLayoutChanges('perps', {
      layouts: [{ layout: { ...layout, updatedAt: 5 }, fields: ['updatedAt'] }],
    });
    // The first tab is reading what the second saved when its page turns
    // autosave off.
    mockSharedStorage().readDelayMs = 20;
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
    await first.perps.perpsTradingViewLayoutsAtom.set({
      ...(await readLayouts(first)),
      autoSave: false,
    });
    await first.service.saveLayoutChanges('perps', {
      settings: { autoSave: false },
    });
    mockSharedStorage().readDelayMs = 0;
    await flush();

    // What it read never showed autosave on again.
    expect(autoSaveShown(first)).not.toContain(true);
    expect(await readLayouts(first)).toMatchObject({
      autoSave: false,
      layouts: [{ id: 'a', updatedAt: 5 }],
    });
    expect(await readLayouts(second)).toMatchObject({ autoSave: false });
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
