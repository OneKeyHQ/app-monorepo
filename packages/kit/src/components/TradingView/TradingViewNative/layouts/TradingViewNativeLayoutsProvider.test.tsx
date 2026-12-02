/**
 * @jest-environment jsdom
 */

import { useContext, useEffect } from 'react';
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

import { normalizeTradingViewNativeLayouts } from './layoutModel';
import {
  TRADING_VIEW_NATIVE_DRAWINGS_KEY_PREFIX,
  readTradingViewNativeLayoutSnapshot,
  setTradingViewNativeLayoutPolicy,
  writeTradingViewNativeLayoutSnapshot,
} from './layoutStorage';
import { TradingViewNativeLayoutsContext } from './TradingViewNativeLayoutsContext';
import { TradingViewNativeLayoutsProvider } from './TradingViewNativeLayoutsProvider';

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
  TradingViewChartLoadingMask: () => <span data-testid="loading-mask" />,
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
  useTradingViewNativeLayouts: () =>
    jest
      .requireMock<{
        stores: { layouts: { use: () => readonly [unknown, unknown] } };
      }>('../useTradingViewNativeSettings')
      .stores.layouts.use(),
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
  default: { store: Map<string, string>; syncStore: Map<string, unknown> };
}>('@onekeyhq/shared/src/storage/appStorage').default;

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

function getController() {
  if (!controller) throw new OneKeyLocalError('No layouts controller');
  return controller;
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

beforeEach(() => {
  controller = null;
  mounts = 0;
  mockStorage.store.clear();
  mockStorage.syncStore.clear();
  mockConfirm.mockReset();
  void mockStores.chartSettings.set(createTradingViewNativeChartSettings());
  void mockStores.indicatorSettings.set(
    createPerpsTradingViewNativeIndicatorSettings(),
  );
  void mockStores.layouts.set(createTradingViewNativeLayouts());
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
});
