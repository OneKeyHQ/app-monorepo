/**
 * @jest-environment jsdom
 */

import { useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { act, render, screen, waitFor } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
  createPerpsTradingViewNativeIndicatorSettings,
  createTradingViewNativeChartSettings,
  createTradingViewNativeIndicatorSettings,
  createTradingViewNativeLayouts,
} from '@onekeyhq/shared/types/tradingViewNative';
import type {
  ITradingViewNativeChartSettings,
  ITradingViewNativeIndicatorSettings,
  ITradingViewNativeLayouts,
  ITradingViewNativeMultiChartLayout,
  ITradingViewNativeSource,
} from '@onekeyhq/shared/types/tradingViewNative';

import { writeChartLocalStorage } from '../chartLocalStorage';
import { saveTradingViewNativeActiveInterval } from '../data/tradingViewNativeIntervalStorage';

import {
  deleteTradingViewNativeLayout,
  normalizeTradingViewNativeLayouts,
  openTradingViewNativeLayout,
  updateTradingViewNativeLayout,
} from './layoutModel';
import {
  TRADING_VIEW_NATIVE_DRAWINGS_KEY_PREFIX,
  markTradingViewNativeLayoutLegacyDefaultNamesMigrated,
  readTradingViewNativeLayoutSnapshot,
  setTradingViewNativeLayoutPolicy,
  writeTradingViewNativeLayoutSnapshot,
} from './layoutStorage';
import { TradingViewNativeLayoutsContext } from './TradingViewNativeLayoutsContext';
import { TradingViewNativeLayoutsProvider } from './TradingViewNativeLayoutsProvider';
import { useTradingViewNativeChartSettled } from './useTradingViewNativeChartSettled';

import type { ITradingViewNativeLayoutSnapshot } from './layoutSnapshot';
import type { ITradingViewNativeLayoutsController } from './TradingViewNativeLayoutsContext';
import type { ITradingViewNativeLayoutsMultiChart } from './TradingViewNativeLayoutsProvider';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => String(id),
  }),
}));

jest.mock('@onekeyhq/components', () => ({
  Stack: ({ children, testID }: { children?: ReactNode; testID?: string }) => (
    <div data-testid={testID}>{children}</div>
  ),
  Toast: { success: jest.fn(), error: jest.fn() },
}));

jest.mock('../../TradingViewChartLoadingMask', () => ({
  TradingViewChartLoadingMask: ({ testID }: { testID?: string }) => (
    <span data-testid={testID ?? 'loading-mask'} />
  ),
}));

jest.mock('./tradingViewNativeLayoutDialogs', () => ({
  confirmTradingViewNativeLayoutUnsavedChanges: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => {
  const store = new Map<string, string>();
  const syncStore = new Map<string, unknown>();
  return {
    __esModule: true,
    default: {
      store,
      syncStore,
      getItem: jest.fn(async (key: string) => store.get(key) ?? null),
      setItem: jest.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
      removeItem: jest.fn(async (key: string) => {
        store.delete(key);
      }),
      getAllKeys: jest.fn(async () => [...store.keys()]),
      syncStorage: {
        getObject: jest.fn((key: string) => syncStore.get(key)),
        setObject: jest.fn(async (key: string, value: unknown) => {
          syncStore.set(key, value);
        }),
      },
    },
  };
});

// Persisted atoms as plain stores, so a test can read and change them.
jest.mock('../useTradingViewNativeSettings', () => {
  const { useSyncExternalStore } =
    jest.requireActual<typeof import('react')>('react');
  function createStore<T>(initial: T) {
    let value = initial;
    const listeners = new Set<() => void>();
    const set = (update: T | ((current: T) => T)) => {
      value =
        typeof update === 'function'
          ? (update as (current: T) => T)(value)
          : update;
      listeners.forEach((listener) => listener());
      return Promise.resolve();
    };
    const subscribe = (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    };
    return {
      get: () => value,
      set,
      use: () => [useSyncExternalStore(subscribe, () => value), set] as const,
    };
  }
  const stores = {
    chartSettings: createStore<unknown>(undefined),
    indicatorSettings: createStore<unknown>(undefined),
    layouts: createStore<unknown>(undefined),
  };
  return {
    stores,
    useTradingViewNativeChartSettings: () => stores.chartSettings.use(),
    useTradingViewNativeIndicatorSettings: () => stores.indicatorSettings.use(),
  };
});

jest.mock('./useTradingViewNativeLayouts', () => ({
  useTradingViewNativeLayouts: () => {
    const [storedLayouts, setStoredLayouts] = jest
      .requireMock<{
        stores: { layouts: { use: () => readonly [unknown, unknown] } };
      }>('../useTradingViewNativeSettings')
      .stores.layouts.use();
    return { loaded: true, storedLayouts, setStoredLayouts };
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { app: { error: { log: jest.fn() } } },
}));

// The chart module itself is not under test; only its loader of the flows.
jest.mock('../loadTradingViewNativeContainer', () => ({
  loadTradingViewNativeContainer: () =>
    Promise.resolve({
      loadTradingViewNativeLayoutsManager: () =>
        import('./TradingViewNativeLayoutsManager'),
    }),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceTradingViewNativeLayouts: {
      // Storage holds what the atom shows, unless a test says otherwise.
      loadLayouts: jest.fn(async () =>
        jest
          .requireMock<{ stores: { layouts: { get: () => unknown } } }>(
            '../useTradingViewNativeSettings',
          )
          .stores.layouts.get(),
      ),
      saveLayoutChanges: jest.fn(() => Promise.resolve()),
    },
  },
}));

type IStore<T> = {
  get: () => T;
  set: (update: T | ((current: T) => T)) => Promise<void>;
};

const mockStores = jest.requireMock<{
  stores: {
    chartSettings: IStore<ITradingViewNativeChartSettings>;
    indicatorSettings: IStore<ITradingViewNativeIndicatorSettings>;
    layouts: IStore<ITradingViewNativeLayouts>;
  };
}>('../useTradingViewNativeSettings').stores;

const mockStorage = jest.requireMock<{
  default: {
    store: Map<string, string>;
    syncStore: Map<string, unknown>;
    getItem: jest.Mock;
    setItem: jest.Mock;
  };
}>('@onekeyhq/shared/src/storage/appStorage').default;

const mockLogError = jest.requireMock<{
  defaultLogger: { app: { error: { log: jest.Mock } } };
}>('@onekeyhq/shared/src/logger/logger').defaultLogger.app.error.log;

const {
  loadLayouts: mockLoadLayouts,
  saveLayoutChanges: mockSaveLayoutChanges,
} = jest.requireMock<{
  default: {
    serviceTradingViewNativeLayouts: {
      loadLayouts: jest.Mock;
      saveLayoutChanges: jest.Mock;
    };
  };
}>('@onekeyhq/kit/src/background/instance/backgroundApiProxy').default
  .serviceTradingViewNativeLayouts;

const mockConfirm = jest.requireMock<{
  confirmTradingViewNativeLayoutUnsavedChanges: jest.Mock;
}>(
  './tradingViewNativeLayoutDialogs',
).confirmTradingViewNativeLayoutUnsavedChanges;

const coin = (name: string): ITradingViewNativeSource => ({
  kind: 'hyperliquid',
  coin: name,
  environment: 'mainnet',
});

const withMa = (): ITradingViewNativeIndicatorSettings => ({
  ...createTradingViewNativeIndicatorSettings(),
  mainIndicators: [
    { active: true, id: 'MA', lines: {}, parameters: {}, transparency: 0 },
  ],
});

const withMaAndEma = (): ITradingViewNativeIndicatorSettings => ({
  ...createTradingViewNativeIndicatorSettings(),
  mainIndicators: [
    { active: true, id: 'MA', lines: {}, parameters: {}, transparency: 0 },
    { active: true, id: 'EMA', lines: {}, parameters: {}, transparency: 0 },
  ],
});

let controller: ITradingViewNativeLayoutsController | null = null;
let mounts = 0;

function Probe() {
  controller = useContext(TradingViewNativeLayoutsContext);
  useEffect(() => {
    mounts += 1;
  }, []);
  return <span data-testid="chart" />;
}

function renderProvider({
  multiChart,
  onSourceChange,
  source = coin('BTC'),
}: {
  multiChart?: ITradingViewNativeLayoutsMultiChart;
  onSourceChange?: (source: ITradingViewNativeSource) => Promise<boolean>;
  source?: ITradingViewNativeSource;
} = {}) {
  return render(
    <TradingViewNativeLayoutsProvider
      namespace="perps"
      source={source}
      onSourceChange={onSourceChange}
      multiChart={multiChart}
    >
      <Probe />
    </TradingViewNativeLayoutsProvider>,
  );
}

const layoutsState = () =>
  normalizeTradingViewNativeLayouts(mockStores.layouts.get());

// A layout saved with the chart a fresh Perps page shows, on `source`.
const savedSnapshot = (
  source: ITradingViewNativeSource,
): ITradingViewNativeLayoutSnapshot => ({
  version: 1,
  chartSettings: createTradingViewNativeChartSettings(),
  indicatorSettings: createPerpsTradingViewNativeIndicatorSettings(),
  intervals: {},
  indicatorPanes: {},
  source,
});

async function addSavedLayout(source: ITradingViewNativeSource) {
  await writeTradingViewNativeLayoutSnapshot(
    'perps',
    'saved',
    savedSnapshot(source),
  );
  await mockStores.layouts.set({
    ...createTradingViewNativeLayouts(),
    layouts: [
      {
        id: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
        createdAt: 0,
        updatedAt: 0,
      },
      { id: 'saved', name: 'Saved', createdAt: 1, updatedAt: 1 },
    ],
  });
}

// Layouts as an older build stored them, its default name being `name`.
const withDefaultNamed = (name: string): ITradingViewNativeLayouts => ({
  ...createTradingViewNativeLayouts(),
  layouts: [
    {
      id: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      name,
      createdAt: 0,
      updatedAt: 0,
    },
    { id: 'copy', name: `${name} (2)`, createdAt: 1, updatedAt: 1 },
    { id: 'swing', name: 'Swing', createdAt: 2, updatedAt: 2 },
  ],
});

// Changes the chart on this page and waits for autosave to save it.
async function changeAndWaitForSave(layoutId: string) {
  await act(async () => {
    await mockStores.indicatorSettings.set(withMa());
  });
  await waitFor(
    async () => {
      const saved = await readTradingViewNativeLayoutSnapshot(
        'perps',
        layoutId,
      );
      expect(saved?.indicatorSettings.mainIndicators[0]?.id).toBe('MA');
    },
    { timeout: 3000 },
  );
}

const readSavedSource = async (layoutId: string) =>
  (await readTradingViewNativeLayoutSnapshot('perps', layoutId))?.source;

// Another page, e.g. another extension tab, saves the layout on `source`.
async function saveFromOtherPage(
  layoutId: string,
  source: ITradingViewNativeSource,
) {
  const saved = await readTradingViewNativeLayoutSnapshot('perps', layoutId);
  if (!saved) throw new OneKeyLocalError('No saved layout');
  await writeTradingViewNativeLayoutSnapshot('perps', layoutId, {
    ...saved,
    source,
  });
  await act(async () => {
    await mockStores.layouts.set((current) =>
      updateTradingViewNativeLayout(
        normalizeTradingViewNativeLayouts(current),
        layoutId,
        { updatedAt: Date.now() + 1 },
      ),
    );
  });
}

function getController() {
  if (!controller) throw new OneKeyLocalError('No layouts controller');
  return controller;
}

// Turns autosave off and edits the chart: the open layout has unsaved changes.
async function editWithoutAutosave() {
  await act(async () => {
    await getController().setAutoSave(false);
  });
  await act(async () => {
    await mockStores.indicatorSettings.set(withMa());
  });
  await waitFor(() => expect(getController().isDirty).toBe(true), {
    timeout: 3000,
  });
}

// Starts opening a layout and stops at the unsaved-changes prompt.
async function openUntilAsked(id: string) {
  let answer: (choice: 'save' | 'discard' | 'cancel') => void = () => undefined;
  mockConfirm.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  let opening: Promise<void> = Promise.resolve();
  act(() => {
    opening = getController().openLayout(id);
  });
  await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
  return async (choice: 'save' | 'discard' | 'cancel') => {
    await act(async () => {
      answer(choice);
      await opening;
    });
  };
}

// The provider saves after a quiet moment; wait for that save to land.
async function waitForSave(layoutId: string) {
  await waitFor(
    async () => {
      expect(
        await readTradingViewNativeLayoutSnapshot('perps', layoutId),
      ).toBeDefined();
    },
    { timeout: 3000 },
  );
}

// What the default layout and the saved one hold, to see neither was saved.
const readBothSnapshots = async () => [
  await readTradingViewNativeLayoutSnapshot(
    'perps',
    TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
  ),
  await readTradingViewNativeLayoutSnapshot('perps', 'saved'),
];

// Another tab opened `id`, and its word of it has not reached this page: only
// storage has it.
function openInStorageOnly(id: string) {
  const stored = openTradingViewNativeLayout(layoutsState(), id, Date.now());
  mockLoadLayouts.mockImplementation(async () => stored);
}

// Web Locks as the pages of an origin share them: one request per name at a
// time. Returns a request for the turn at the Perps chart state, as another
// page makes it.
function installLocks() {
  const queues = new Map<string, Promise<unknown>>();
  const request = <T,>(name: string, task: () => Promise<T>) => {
    const run = (queues.get(name) ?? Promise.resolve()).then(task);
    queues.set(
      name,
      run.catch(() => undefined),
    );
    return run;
  };
  Object.defineProperty(globalThis.navigator, 'locks', {
    configurable: true,
    value: { request },
  });
  return <T,>(task: () => Promise<T>) =>
    request('onekey-trading-view-native-layout-turn:perps', task);
}

beforeEach(() => {
  controller = null;
  mounts = 0;
  mockStorage.store.clear();
  mockStorage.syncStore.clear();
  mockConfirm.mockReset();
  mockLogError.mockClear();
  mockSaveLayoutChanges.mockClear();
  mockLoadLayouts.mockImplementation(async () => mockStores.layouts.get());
  void mockStores.chartSettings.set(createTradingViewNativeChartSettings());
  void mockStores.indicatorSettings.set(
    createPerpsTradingViewNativeIndicatorSettings(),
  );
  void mockStores.layouts.set(createTradingViewNativeLayouts());
});

afterEach(() => {
  Reflect.deleteProperty(globalThis.navigator, 'locks');
});

describe('TradingViewNativeLayoutsProvider', () => {
  it('saves the chart as the default layout the first time', async () => {
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    const saved = await readTradingViewNativeLayoutSnapshot(
      'perps',
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    );
    expect(saved?.source).toEqual(coin('BTC'));
    await waitFor(() =>
      expect(layoutsState().layouts[0]).toMatchObject({
        id: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
        symbols: ['BTC'],
      }),
    );
  });

  it('autosaves a change to the open layout', async () => {
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await act(async () => {
      await mockStores.indicatorSettings.set(withMa());
    });
    await waitFor(
      async () => {
        const saved = await readTradingViewNativeLayoutSnapshot(
          'perps',
          TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
        );
        expect(saved?.indicatorSettings.mainIndicators[0]?.id).toBe('MA');
      },
      { timeout: 3000 },
    );
    expect(getController().isDirty).toBe(false);
  });

  it('creates a layout from the default chart and comes back to the first one', async () => {
    await mockStores.indicatorSettings.set(withMa());
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    const mountsBefore = mounts;
    await act(async () => {
      await getController().createLayout('Scalping');
    });
    const created = layoutsState();
    const newLayout = created.layouts.find((item) => item.name === 'Scalping');
    expect(newLayout).toBeDefined();
    expect(created.activeLayoutId).toBe(newLayout?.id);
    expect(created.revision).toBe(1);
    expect(mockStores.indicatorSettings.get()).toEqual(
      createPerpsTradingViewNativeIndicatorSettings(),
    );
    // The charts remount on the opened layout.
    expect(mounts).toBeGreaterThan(mountsBefore);

    await act(async () => {
      await getController().openLayout(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    });
    expect(layoutsState().activeLayoutId).toBe(
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    );
    expect(mockStores.indicatorSettings.get().mainIndicators[0]?.id).toBe('MA');
  });

  it('asks before leaving unsaved changes and stays on cancel', async () => {
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await act(async () => {
      await getController().createLayout('Swing');
    });
    const swingId = layoutsState().activeLayoutId;
    await act(async () => {
      await getController().setAutoSave(false);
    });
    await act(async () => {
      await mockStores.indicatorSettings.set(withMa());
    });
    await waitFor(() => expect(getController().isDirty).toBe(true), {
      timeout: 3000,
    });

    mockConfirm.mockResolvedValueOnce('cancel');
    await act(async () => {
      await getController().openLayout(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    });
    expect(mockConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Swing' }),
    );
    expect(layoutsState().activeLayoutId).toBe(swingId);

    mockConfirm.mockResolvedValueOnce('save');
    await act(async () => {
      await getController().openLayout(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    });
    expect(layoutsState().activeLayoutId).toBe(
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    );
    const saved = await readTradingViewNativeLayoutSnapshot('perps', swingId);
    expect(saved?.indicatorSettings.mainIndicators[0]?.id).toBe('MA');
  });

  it('puts back drawings a layout did not save', async () => {
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await act(async () => {
      await getController().createLayout('Swing');
    });
    const swingId = layoutsState().activeLayoutId;
    const drawingsKey = `${TRADING_VIEW_NATIVE_DRAWINGS_KEY_PREFIX}layout:perps:${swingId}:hyperliquid:mainnet:BTC`;
    await act(async () => {
      await getController().setAutoSave(false);
    });
    // The charts tell the drawing writes which layout is open.
    setTradingViewNativeLayoutPolicy('perps', {
      activeLayoutId: swingId,
      autoSave: false,
    });
    await act(async () => {
      await writeChartLocalStorage(drawingsKey, '["line"]');
    });
    await waitFor(() => expect(getController().isDirty).toBe(true), {
      timeout: 3000,
    });

    mockConfirm.mockResolvedValueOnce('discard');
    await act(async () => {
      await getController().openLayout(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    });
    expect(mockStorage.store.has(drawingsKey)).toBe(false);
  });

  it('copies the chart as it is, drawings included, and opens the copy', async () => {
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    mockStorage.store.set(
      `${TRADING_VIEW_NATIVE_DRAWINGS_KEY_PREFIX}perps:hyperliquid:mainnet:BTC`,
      '["line"]',
    );
    await act(async () => {
      await mockStores.indicatorSettings.set(withMa());
    });
    await act(async () => {
      await getController().copyLayout('Copy');
    });
    const copy = layoutsState().layouts.find((item) => item.name === 'Copy');
    expect(layoutsState().activeLayoutId).toBe(copy?.id);
    expect(
      mockStorage.store.get(
        `${TRADING_VIEW_NATIVE_DRAWINGS_KEY_PREFIX}layout:perps:${
          copy?.id ?? ''
        }:hyperliquid:mainnet:BTC`,
      ),
    ).toBe('["line"]');
    // The chart stays as it was.
    expect(mockStores.indicatorSettings.get().mainIndicators[0]?.id).toBe('MA');
    const saved = await readTradingViewNativeLayoutSnapshot(
      'perps',
      copy?.id ?? '',
    );
    expect(saved?.indicatorSettings.mainIndicators[0]?.id).toBe('MA');
  });

  it('opens a layout with its split view, selected panel and token', async () => {
    const replaceLayout = jest.fn();
    const onSelectedPanelIdChange = jest.fn();
    const onSourceChange = jest.fn(async () => true);
    const splitView: ITradingViewNativeMultiChartLayout = {
      preset: '2h',
      activePanelId: 'panel-2',
      panels: { main: { source: coin('ETH') } },
    };
    const snapshot: ITradingViewNativeLayoutSnapshot = {
      version: 1,
      chartSettings: createTradingViewNativeChartSettings(),
      indicatorSettings: createTradingViewNativeIndicatorSettings(),
      intervals: { perps: '240' },
      indicatorPanes: {},
      source: coin('SOL'),
      multiChart: splitView,
    };
    await writeTradingViewNativeLayoutSnapshot('perps', 'saved', snapshot);
    await mockStores.layouts.set({
      ...createTradingViewNativeLayouts(),
      layouts: [
        {
          id: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
          createdAt: 0,
          updatedAt: 0,
        },
        { id: 'saved', name: 'Saved', createdAt: 1, updatedAt: 1 },
      ],
    });
    renderProvider({
      onSourceChange,
      multiChart: {
        layout: { preset: '1', panels: {} },
        replaceLayout,
        onSelectedPanelIdChange,
      },
    });
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await act(async () => {
      await getController().openLayout('saved');
    });
    expect(replaceLayout).toHaveBeenCalledWith(splitView);
    expect(onSelectedPanelIdChange).toHaveBeenCalledWith('panel-2');
    expect(onSourceChange).toHaveBeenCalledWith(coin('SOL'));
    expect(
      mockStorage.syncStore.get(
        'onekey_perps_trading_view_native_active_intervals_v1',
      ),
    ).toMatchObject({ perps: { interval: '240' } });
    expect(screen.getByTestId('chart')).toBeTruthy();
  });

  it('leaves the interval of the Perps floating window out of the layouts', async () => {
    await addSavedLayout(coin('SOL'));
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await act(async () => {
      await getController().setAutoSave(false);
    });
    // The chart in the floating window keeps an interval of its own.
    await act(async () => {
      await saveTradingViewNativeActiveInterval({
        interval: '5',
        namespace: 'perps:panel:floating',
      });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    });
    expect(getController().isDirty).toBe(false);

    // Opening a layout leaves it as it is.
    await act(async () => {
      await getController().openLayout('saved');
    });
    expect(
      mockStorage.syncStore.get(
        'onekey_perps_trading_view_native_active_intervals_v1',
      ),
    ).toEqual({
      'perps:panel:floating': expect.objectContaining({ interval: '5' }),
    });

    // A page chart's interval is a change of the open layout.
    await act(async () => {
      await saveTradingViewNativeActiveInterval({
        interval: '5',
        namespace: 'perps',
      });
    });
    await waitFor(() => expect(getController().isDirty).toBe(true), {
      timeout: 3000,
    });
  });

  it('opens a layout before the page has switched to its symbol', async () => {
    await addSavedLayout(coin('SOL'));
    let finishSwitch: (switched: boolean) => void = () => undefined;
    const openWhenAsked: string[] = [];
    // The switch takes a request. Pages sharing the chart state autosave it
    // meanwhile, under the layout that is open then.
    const onSourceChange = jest.fn(
      () =>
        new Promise<boolean>((resolve) => {
          openWhenAsked.push(layoutsState().activeLayoutId);
          finishSwitch = resolve;
        }),
    );
    renderProvider({ onSourceChange });
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    let opening: Promise<void> = Promise.resolve();
    act(() => {
      opening = getController().openLayout('saved');
    });
    await waitFor(() => expect(onSourceChange).toHaveBeenCalled());
    expect(openWhenAsked).toEqual(['saved']);
    await act(async () => {
      finishSwitch(true);
      await opening;
    });
    expect(getController().activeLayout.id).toBe('saved');
  });

  it('keeps the picture of the chart on screen until the opened layout has drawn', async () => {
    // The spy takes the method's last overload, which is not the 2D one.
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: jest.fn(),
    } as unknown as ReturnType<HTMLCanvasElement['getContext']>);
    await addSavedLayout(coin('SOL'));
    let finishSwitch: (switched: boolean) => void = () => undefined;
    const onSourceChange = jest.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finishSwitch = resolve;
        }),
    );
    // A chart as the page draws it: settled once it says so.
    let settleChart: () => void = () => undefined;
    function DrawnChart() {
      const [isSettled, setIsSettled] = useState(false);
      settleChart = () => setIsSettled(true);
      useTradingViewNativeChartSettled(isSettled);
      const layouts = useContext(TradingViewNativeLayoutsContext);
      return (
        <div data-testid="drawn-chart">
          <span>
            {layouts ? layouts.getLayoutName(layouts.activeLayout) : ''}
          </span>
          <canvas width={20} height={10} />
        </div>
      );
    }
    render(
      <TradingViewNativeLayoutsProvider
        namespace="perps"
        source={coin('BTC')}
        onSourceChange={onSourceChange}
      >
        <Probe />
        <DrawnChart />
      </TradingViewNativeLayoutsProvider>,
    );
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    const cover = () =>
      screen.queryByTestId('trading-view-native-layout-switch');
    let opening: Promise<void> = Promise.resolve();
    act(() => {
      opening = getController().openLayout('saved');
    });
    // While the page switches symbols the chart is away, and its picture
    // stands in for it instead of a loading state.
    await waitFor(() => expect(onSourceChange).toHaveBeenCalled());
    expect(screen.queryByTestId('drawn-chart')).toBeNull();
    expect(cover()?.textContent).toBe('global.default');
    expect(
      screen.queryByTestId('trading-view-native-layout-loading'),
    ).toBeNull();
    await act(async () => {
      finishSwitch(true);
      await opening;
    });
    // The chart is back on the opened layout, under the picture.
    expect(screen.getByTestId('drawn-chart').textContent).toBe('Saved');
    expect(cover()?.textContent).toBe('global.default');
    act(() => settleChart());
    await waitFor(() => expect(cover()).toBeNull());
    expect(screen.getByTestId('drawn-chart').textContent).toBe('Saved');
    jest.restoreAllMocks();
  });

  it('shows no picture of the symbol the page left once it is on the layout’s', async () => {
    // The spy takes the method's last overload, which is not the 2D one.
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: jest.fn(),
    } as unknown as ReturnType<HTMLCanvasElement['getContext']>);
    await addSavedLayout(coin('SOL'));
    let finishSwitch: (switched: boolean) => void = () => undefined;
    const onSourceChange = jest.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finishSwitch = resolve;
        }),
    );
    const page = (source: ITradingViewNativeSource) => (
      <TradingViewNativeLayoutsProvider
        namespace="perps"
        source={source}
        onSourceChange={onSourceChange}
      >
        <Probe />
        <div data-testid="drawn-chart">
          <span>{source.kind === 'hyperliquid' ? source.coin : ''}</span>
          <canvas width={20} height={10} />
        </div>
      </TradingViewNativeLayoutsProvider>
    );
    const view = render(page(coin('BTC')));
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    const cover = () =>
      screen.queryByTestId('trading-view-native-layout-switch');
    let opening: Promise<void> = Promise.resolve();
    act(() => {
      opening = getController().openLayout('saved');
    });
    await waitFor(() => expect(onSourceChange).toHaveBeenCalled());
    // Still on BTC: its chart's picture stands in.
    expect(cover()?.textContent).toBe('BTC');
    // The trade instrument is SOL before the switch has finished.
    view.rerender(page(coin('SOL')));
    expect(cover()?.textContent).toBe('');
    expect(
      screen.queryByTestId('trading-view-native-layout-loading'),
    ).not.toBeNull();
    await act(async () => {
      finishSwitch(true);
      await opening;
    });
    expect(screen.getByTestId('drawn-chart').textContent).toBe('SOL');
    jest.restoreAllMocks();
  });

  it('saves nothing once its charts left, e.g. for the Pro chart', async () => {
    const requestTurn = installLocks();
    await addSavedLayout(coin('SOL'));
    let finishSwitch: (switched: boolean) => void = () => undefined;
    const onSourceChange = jest.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finishSwitch = resolve;
        }),
    );
    const view = renderProvider({ onSourceChange });
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    let opening: Promise<void> = Promise.resolve();
    act(() => {
      opening = getController().openLayout('saved');
    });
    await waitFor(() => expect(onSourceChange).toHaveBeenCalled());
    // The opened layout's autosave waits behind the symbol switch.
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 800);
      });
    });
    view.unmount();
    // The chart shows again, here or on another page, and saves a change.
    await writeTradingViewNativeLayoutSnapshot('perps', 'saved', {
      ...savedSnapshot(coin('SOL')),
      indicatorSettings: withMa(),
    });
    await mockStores.layouts.set((current) =>
      updateTradingViewNativeLayout(
        normalizeTradingViewNativeLayouts(current),
        'saved',
        { updatedAt: Date.now() + 1 },
      ),
    );
    const asked = mockLoadLayouts.mock.calls.length;
    finishSwitch(true);
    await opening;
    // The waiting autosave gets to its turn, and the turn after it is ours.
    await waitFor(() =>
      expect(mockLoadLayouts.mock.calls.length).toBeGreaterThan(asked),
    );
    await requestTurn(async () => undefined);

    const saved = await readTradingViewNativeLayoutSnapshot('perps', 'saved');
    expect(saved?.indicatorSettings.mainIndicators[0]?.id).toBe('MA');
  });

  it('saves the chart as it is when the prompt is answered', async () => {
    await addSavedLayout(coin('BTC'));
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await editWithoutAutosave();
    const answer = await openUntilAsked('saved');
    // A page sharing the chart state adds an indicator meanwhile.
    await act(async () => {
      await mockStores.indicatorSettings.set(withMaAndEma());
    });
    await answer('save');

    const saved = await readTradingViewNativeLayoutSnapshot(
      'perps',
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    );
    expect(
      saved?.indicatorSettings.mainIndicators.map((item) => item.id),
    ).toEqual(['MA', 'EMA']);
    expect(layoutsState().activeLayoutId).toBe('saved');
  });

  it('opens no layout another page deleted while the prompt was open', async () => {
    await addSavedLayout(coin('BTC'));
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await editWithoutAutosave();
    const answer = await openUntilAsked('saved');
    await act(async () => {
      await mockStores.layouts.set((current) =>
        deleteTradingViewNativeLayout(
          normalizeTradingViewNativeLayouts(current),
          'saved',
        ),
      );
    });
    mockStorage.store.delete('trading-view-native-layout:v1:perps:saved');
    await answer('discard');

    expect(layoutsState().activeLayoutId).toBe(
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    );
    // Nothing was written in the deleted layout's place.
    expect(mockStores.indicatorSettings.get()).toEqual(withMa());
  });

  it('keeps unsaved drawings when the layout to open was deleted meanwhile', async () => {
    await addSavedLayout(coin('BTC'));
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    const drawingsKey = `${TRADING_VIEW_NATIVE_DRAWINGS_KEY_PREFIX}perps:hyperliquid:mainnet:BTC`;
    await act(async () => {
      await getController().setAutoSave(false);
    });
    setTradingViewNativeLayoutPolicy('perps', {
      activeLayoutId: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      autoSave: false,
    });
    await act(async () => {
      await writeChartLocalStorage(drawingsKey, '["line"]');
    });
    await waitFor(() => expect(getController().isDirty).toBe(true), {
      timeout: 3000,
    });
    const answer = await openUntilAsked('saved');
    await act(async () => {
      await mockStores.layouts.set((current) =>
        deleteTradingViewNativeLayout(
          normalizeTradingViewNativeLayouts(current),
          'saved',
        ),
      );
    });
    await answer('discard');

    // The page stays on its layout, with what the user drew on it.
    expect(layoutsState().activeLayoutId).toBe(
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    );
    expect(mockStorage.store.get(drawingsKey)).toBe('["line"]');
    expect(getController().isDirty).toBe(true);
  });

  it('saves nothing while storage has another layout open than the page shows', async () => {
    await addSavedLayout(coin('BTC'));
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    const before = await readBothSnapshots();
    await editWithoutAutosave();
    const answer = await openUntilAsked('saved');
    // The chart state on this page can be the other layout's by now.
    openInStorageOnly('saved');
    await answer('save');
    await act(async () => {
      await getController().save();
      await getController().copyLayout('Copy');
    });

    expect(await readBothSnapshots()).toEqual(before);
    expect(layoutsState().layouts.map((item) => item.name)).toEqual([
      undefined,
      'Saved',
    ]);
  });

  it('autosaves nothing while storage has another layout open than the page shows', async () => {
    await addSavedLayout(coin('BTC'));
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    const before = await readBothSnapshots();
    openInStorageOnly('saved');
    const asked = mockLoadLayouts.mock.calls.length;
    // The other tab's chart state gets here before its open does.
    await act(async () => {
      await mockStores.indicatorSettings.set(withMa());
    });
    await waitFor(
      () => expect(mockLoadLayouts.mock.calls.length).toBeGreaterThan(asked),
      { timeout: 3000 },
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(await readBothSnapshots()).toEqual(before);
  });

  it('waits for another page’s turn at the chart state, then starts from storage', async () => {
    const requestTurn = installLocks();
    await addSavedLayout(coin('BTC'));
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    const before = await readBothSnapshots();
    await editWithoutAutosave();

    // Another tab opens a layout in its turn: it writes the layout's chart
    // state, which this page shares, and then stores the open.
    let endOtherTurn: () => void = () => undefined;
    const otherTurn = requestTurn(
      () =>
        new Promise<void>((resolve) => {
          endOtherTurn = resolve;
        }),
    );
    let saving: Promise<unknown> = Promise.resolve();
    act(() => {
      saving = getController().save();
    });
    await act(async () => {
      await mockStores.indicatorSettings.set(withMaAndEma());
    });
    expect(await readBothSnapshots()).toEqual(before);
    await act(async () => {
      await mockStores.layouts.set((current) =>
        openTradingViewNativeLayout(
          normalizeTradingViewNativeLayouts(current),
          'saved',
          Date.now(),
        ),
      );
      endOtherTurn();
      await otherTurn;
      await saving;
    });

    // The save was for the layout the other tab left.
    expect(await readBothSnapshots()).toEqual(before);
  });

  it('leaves no layout another page has opened another one over', async () => {
    await addSavedLayout(coin('BTC'));
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    const before = await readTradingViewNativeLayoutSnapshot(
      'perps',
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    );
    await editWithoutAutosave();
    const answer = await openUntilAsked('saved');
    await act(async () => {
      await mockStores.layouts.set((current) =>
        openTradingViewNativeLayout(
          normalizeTradingViewNativeLayouts(current),
          'saved',
          Date.now(),
        ),
      );
    });
    await answer('save');

    // The prompt was about a layout that is not the open one any more.
    expect(
      await readTradingViewNativeLayoutSnapshot(
        'perps',
        TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      ),
    ).toEqual(before);
  });

  it('keeps the snapshot of a layout storage did not delete', async () => {
    await addSavedLayout(coin('BTC'));
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await waitFor(() => expect(mockSaveLayoutChanges).toHaveBeenCalled());
    // Another tab opened it before the delete reached storage.
    mockSaveLayoutChanges.mockResolvedValueOnce({
      ...layoutsState(),
      activeLayoutId: 'saved',
    });
    await act(async () => {
      await getController().deleteLayout('saved');
    });

    expect(
      await readTradingViewNativeLayoutSnapshot('perps', 'saved'),
    ).toBeDefined();
  });

  it('deletes a closed layout, never the open one', async () => {
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await act(async () => {
      await getController().createLayout('Other');
    });
    const otherId = layoutsState().activeLayoutId;
    await act(async () => {
      await getController().deleteLayout(otherId);
    });
    expect(layoutsState().layouts.some((item) => item.id === otherId)).toBe(
      true,
    );
    await act(async () => {
      await getController().deleteLayout(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    });
    expect(layoutsState().layouts.map((item) => item.id)).toEqual([otherId]);
    expect(
      await readTradingViewNativeLayoutSnapshot(
        'perps',
        TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      ),
    ).toBeUndefined();
  });

  it('keeps the token a layout saved on a page showing another, until the page switches', async () => {
    const onSourceChange = jest.fn(async () => true);
    await writeTradingViewNativeLayoutSnapshot(
      'perps',
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      savedSnapshot(coin('BTC')),
    );
    // E.g. a second tab, opened on ETH.
    const view = renderProvider({ source: coin('ETH'), onSourceChange });
    await changeAndWaitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    expect(
      await readSavedSource(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID),
    ).toEqual(coin('BTC'));

    // A token picked on the page is the layout's from then on.
    view.rerender(
      <TradingViewNativeLayoutsProvider
        namespace="perps"
        source={coin('SOL')}
        onSourceChange={onSourceChange}
      >
        <Probe />
      </TradingViewNativeLayoutsProvider>,
    );
    await waitFor(
      async () =>
        expect(
          await readSavedSource(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID),
        ).toEqual(coin('SOL')),
      { timeout: 3000 },
    );
  });

  it('keeps the token of a layout another page opened', async () => {
    await addSavedLayout(coin('SOL'));
    renderProvider({
      source: coin('ETH'),
      onSourceChange: jest.fn(async () => true),
    });
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    // Another tab opens the layout on its token; this one stays on ETH.
    await act(async () => {
      await mockStores.layouts.set((current) =>
        openTradingViewNativeLayout(
          normalizeTradingViewNativeLayouts(current),
          'saved',
          Date.now(),
        ),
      );
    });
    await changeAndWaitForSave('saved');
    expect(await readSavedSource('saved')).toEqual(coin('SOL'));
  });

  it('keeps the token of a layout the page could not switch to', async () => {
    await addSavedLayout(coin('SOL'));
    // The switch fails and the page stays on BTC.
    const onSourceChange = jest.fn(async () => false);
    renderProvider({ onSourceChange });
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await act(async () => {
      await getController().openLayout('saved');
    });
    expect(onSourceChange).toHaveBeenCalledWith(coin('SOL'));
    expect(layoutsState().activeLayoutId).toBe('saved');
    await changeAndWaitForSave('saved');
    expect(await readSavedSource('saved')).toEqual(coin('SOL'));
  });

  it('asks the page for the token of a layout it opens, also the one it shows', async () => {
    await addSavedLayout(coin('BTC'));
    const onSourceChange = jest.fn(async () => true);
    renderProvider({ onSourceChange });
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await act(async () => {
      await getController().openLayout('saved');
    });
    // So that a switch still on its way to another token gives way.
    expect(onSourceChange).toHaveBeenCalledWith(coin('BTC'));
  });

  it('compares the chart with a save another page made of the open layout', async () => {
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await act(async () => {
      await getController().setAutoSave(false);
    });
    expect(getController().isDirty).toBe(false);
    // Another page saves the layout with MA; this one still shows none.
    const saved = await readTradingViewNativeLayoutSnapshot(
      'perps',
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
    );
    if (!saved) throw new OneKeyLocalError('No saved default layout');
    await writeTradingViewNativeLayoutSnapshot(
      'perps',
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      { ...saved, indicatorSettings: withMa() },
    );
    await act(async () => {
      await mockStores.layouts.set((current) =>
        updateTradingViewNativeLayout(
          normalizeTradingViewNativeLayouts(current),
          TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
          { updatedAt: Date.now() + 1 },
        ),
      );
    });
    await waitFor(() => expect(getController().isDirty).toBe(true), {
      timeout: 3000,
    });
  });

  it('keeps the symbol another page saved to a layout this page keeps its symbol for', async () => {
    await writeTradingViewNativeLayoutSnapshot(
      'perps',
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      savedSnapshot(coin('BTC')),
    );
    renderProvider({
      source: coin('ETH'),
      onSourceChange: jest.fn(async () => true),
    });
    await changeAndWaitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await saveFromOtherPage(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, coin('SOL'));
    // A change of the chart state saves here too, with that symbol.
    await act(async () => {
      await mockStores.indicatorSettings.set(
        createPerpsTradingViewNativeIndicatorSettings(),
      );
    });
    await waitFor(
      async () => {
        const saved = await readTradingViewNativeLayoutSnapshot(
          'perps',
          TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
        );
        expect(saved?.indicatorSettings.mainIndicators).toHaveLength(0);
      },
      { timeout: 3000 },
    );
    expect(
      await readSavedSource(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID),
    ).toEqual(coin('SOL'));
  });

  it('saves nothing over another page’s save of the open layout while autosave is on', async () => {
    const onSourceChange = jest.fn(async () => true);
    const view = renderProvider({ onSourceChange });
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    // ETH is picked here, and the layout saves it.
    view.rerender(
      <TradingViewNativeLayoutsProvider
        namespace="perps"
        source={coin('ETH')}
        onSourceChange={onSourceChange}
      >
        <Probe />
      </TradingViewNativeLayoutsProvider>,
    );
    await waitFor(
      async () =>
        expect(
          await readSavedSource(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID),
        ).toEqual(coin('ETH')),
      { timeout: 3000 },
    );
    await saveFromOtherPage(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, coin('SOL'));
    // With nothing changed here since, the pages do not take turns saving.
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 1500);
      });
    });
    expect(
      await readSavedSource(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID),
    ).toEqual(coin('SOL'));
  });

  it('copies the chart with the symbol on screen, the original keeping its own', async () => {
    await writeTradingViewNativeLayoutSnapshot(
      'perps',
      TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      savedSnapshot(coin('BTC')),
    );
    renderProvider({
      source: coin('ETH'),
      onSourceChange: jest.fn(async () => true),
    });
    await changeAndWaitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await act(async () => {
      await getController().copyLayout('Copy');
    });
    const copyId = layoutsState().activeLayoutId;
    expect(copyId).not.toBe(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    expect(await readSavedSource(copyId)).toEqual(coin('ETH'));
    expect(
      await readSavedSource(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID),
    ).toEqual(coin('BTC'));
  });

  it('renames a layout', async () => {
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await act(async () => {
      await getController().renameLayout(
        TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
        '  Main  chart ',
      );
    });
    expect(getController().getLayoutName(getController().activeLayout)).toBe(
      'Main chart',
    );
  });

  it('keeps the default layout unnamed when a rename keeps its default name', async () => {
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    // The mocked app language names the default layout by its message id.
    const defaultName = getController().defaultLayoutName;
    mockSaveLayoutChanges.mockClear();
    await act(async () => {
      await getController().renameLayout(
        TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
        ` ${defaultName} `,
      );
    });
    expect(layoutsState().layouts[0].name).toBeUndefined();
    expect(mockSaveLayoutChanges).not.toHaveBeenCalled();

    // A typed name is stored, and the default name takes it back out.
    await act(async () => {
      await getController().renameLayout(
        TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
        'Main',
      );
      await getController().renameLayout(
        TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
        defaultName,
      );
    });
    expect(layoutsState().layouts[0].name).toBeUndefined();
    expect(getController().getLayoutName(getController().activeLayout)).toBe(
      defaultName,
    );
    expect(mockSaveLayoutChanges.mock.calls.at(-1)).toEqual([
      'perps',
      {
        layouts: [
          {
            layout: expect.not.objectContaining({ name: expect.anything() }),
            fields: ['name'],
          },
        ],
      },
    ]);

    // Another layout keeps the name as typed.
    await addSavedLayout(coin('ETH'));
    await act(async () => {
      await getController().renameLayout('saved', defaultName);
    });
    expect(layoutsState().layouts[1].name).toBe(defaultName);
  });

  it('stores the suggested name of a copy without the default word', async () => {
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    // The mocked app language names the default layout by its message id.
    const defaultName = getController().defaultLayoutName;
    await act(async () => {
      await getController().copyLayout(`${defaultName} (2)`);
    });
    expect(getController().activeLayout.name).toBe('{default} (2)');
    expect(getController().getLayoutName(getController().activeLayout)).toBe(
      `${defaultName} (2)`,
    );
    await act(async () => {
      await getController().createLayout(`${defaultName} (3)`);
    });
    expect(getController().activeLayout.name).toBe('{default} (3)');

    // A name the user changed is stored as typed.
    await act(async () => {
      await getController().copyLayout(`${defaultName} (3) b`);
    });
    expect(getController().activeLayout.name).toBe(`${defaultName} (3) b`);
    await act(async () => {
      await getController().renameLayout(
        getController().activeLayout.id,
        `${defaultName} (4)`,
      );
    });
    expect(getController().activeLayout.name).toBe('{default} (4)');
  });

  it('migrates default names an older build stored, once', async () => {
    await mockStores.layouts.set(withDefaultNamed('默认'));
    const first = renderProvider();
    await waitFor(() =>
      expect(mockSaveLayoutChanges).toHaveBeenCalledWith('perps', {
        layouts: [TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID, 'copy'].map((id) => ({
          layout: expect.objectContaining({ id }),
          fields: ['name'],
        })),
      }),
    );
    expect(layoutsState().layouts.map(({ name }) => name)).toEqual([
      undefined,
      '{default} (2)',
      'Swing',
    ]);
    const { defaultLayoutName } = getController();
    expect(layoutsState().layouts.map(getController().getLayoutName)).toEqual([
      defaultLayoutName,
      `${defaultLayoutName} (2)`,
      'Swing',
    ]);
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    first.unmount();

    // Default names of another language typed since are the user's.
    await act(async () => {
      await mockStores.layouts.set(withDefaultNamed('Standard'));
    });
    renderProvider();
    await changeAndWaitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    expect(layoutsState().layouts.map(({ name }) => name)).toEqual([
      'Standard',
      'Standard (2)',
      'Swing',
    ]);
  });

  it('migrates no name once another page migrated them in its turn', async () => {
    const requestTurn = installLocks();
    // Another tab migrates in its turn, while this page waits for one.
    let endOtherTurn: () => void = () => undefined;
    const otherTurn = requestTurn(
      () =>
        new Promise<void>((resolve) => {
          endOtherTurn = resolve;
        }),
    );
    renderProvider();
    await waitFor(() => expect(controller).not.toBeNull());
    // Since then the user named the default layout, with a word that reads
    // like a default name an older build stored.
    await act(async () => {
      await markTradingViewNativeLayoutLegacyDefaultNamesMigrated('perps');
      await mockStores.layouts.set({
        ...createTradingViewNativeLayouts(),
        layouts: [
          {
            id: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
            name: 'Standard',
            createdAt: 0,
            updatedAt: 0,
          },
        ],
      });
      endOtherTurn();
      await otherTurn;
    });
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    expect(layoutsState().layouts[0].name).toBe('Standard');
  });

  it('migrates default names also when another tab opened a layout meanwhile', async () => {
    await mockStores.layouts.set(withDefaultNamed('默认'));
    // Word of it gets here as the page reads the list in its turn.
    mockLoadLayouts.mockImplementationOnce(async () => {
      await mockStores.layouts.set((current) =>
        openTradingViewNativeLayout(current, 'copy', Date.now()),
      );
      return mockStores.layouts.get();
    });
    const first = renderProvider();
    await waitFor(() =>
      expect(layoutsState().layouts.map(({ name }) => name)).toEqual([
        undefined,
        '{default} (2)',
        'Swing',
      ]),
    );
    // So the next mount has no name to take for an older build's.
    await act(async () => {
      await getController().renameLayout('swing', 'Standard (7)');
    });
    first.unmount();
    renderProvider();
    await changeAndWaitForSave('copy');
    expect(layoutsState().layouts[2].name).toBe('Standard (7)');
  });

  it.each([
    ['readMarker', mockStorage.getItem],
    ['readList', mockLoadLayouts],
    ['saveList', mockSaveLayoutChanges],
    ['writeMarker', mockStorage.setItem],
  ])(
    'logs a migration that fails at %s, and the layouts still work',
    async (stage, operation) => {
      await mockStores.layouts.set(withDefaultNamed('默认'));
      operation.mockRejectedValueOnce(new OneKeyLocalError('默认 (2)'));
      renderProvider();
      await waitFor(() => expect(mockLogError).toHaveBeenCalled());
      // Neither a layout's name nor the error's message, which can hold one.
      expect(mockLogError.mock.calls).toEqual([
        [
          `[TradingViewNativeLayouts] default names migration failed: ${JSON.stringify(
            {
              error: {
                className: 'OneKeyLocalError',
                code: -99_999,
                name: 'OneKeyLocalError',
              },
              namespace: 'perps',
              stage,
              version: 1,
            },
          )}`,
        ],
      ]);
      // The next mount tries again.
      expect(
        mockStorage.store.has(
          'trading-view-native-layout-default-names:v1:perps',
        ),
      ).toBe(false);

      await act(async () => {
        await getController().renameLayout('swing', 'Breakout');
        await getController().openLayout('swing');
      });
      expect(getController().activeLayout.name).toBe('Breakout');
      expect(mockSaveLayoutChanges).toHaveBeenLastCalledWith(
        'perps',
        expect.objectContaining({ settings: { activeLayoutId: 'swing' } }),
      );
    },
  );

  it('stores each step with only the fields it changed', async () => {
    renderProvider();
    await waitForSave(TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID);
    await waitFor(() =>
      expect(mockSaveLayoutChanges).toHaveBeenCalledWith('perps', {
        layouts: [
          {
            layout: expect.objectContaining({
              id: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
              symbols: ['BTC'],
            }),
          },
        ],
      }),
    );
    await act(async () => {
      await getController().renameLayout(
        TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
        'Main',
      );
      await getController().setAutoSave(false);
    });
    expect(mockSaveLayoutChanges.mock.calls.slice(-2)).toEqual([
      [
        'perps',
        {
          layouts: [
            {
              layout: expect.objectContaining({ name: 'Main' }),
              fields: ['name'],
            },
          ],
        },
      ],
      ['perps', { settings: { autoSave: false } }],
    ]);
  });
});
