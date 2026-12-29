/** @jest-environment jsdom */
// cspell:ignore macd

import { act, renderHook, waitFor } from '@testing-library/react';
import { Platform } from 'react-native';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';

import {
  getTradingViewNativeSubIndicatorPaneLayouts,
  getTradingViewNativeSubIndicatorPaneStackLayout,
} from '../utils/subIndicatorRender/layout';
import { createTradingViewNativeSubIndicatorRenderSnapshots } from '../utils/subIndicatorRender/pipeline';

import { parseIndicatorPanePreferences } from './model';
import { useIndicatorPanes } from './useIndicatorPanes';

import type { IIndicatorPanePreferencesCache } from './model';

const mockLogError = jest.fn<void, [string]>();

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (message: string) => mockLogError(message) } },
  },
}));

const panes = createTradingViewNativeSubIndicatorRenderSnapshots({
  configs: [
    { id: 'volume', indicator: 'VOL' },
    { id: 'rsi', indicator: 'RSI' },
    { id: 'macd', indicator: 'MACD' },
  ],
  points: [],
}).map(({ pane }) => pane);
const stored = new Map<string, string>();
beforeEach(() => {
  stored.clear();
  mockLogError.mockClear();
  jest
    .mocked(appStorage.getItem)
    .mockReset()
    .mockImplementation(async (key) => stored.get(key) ?? null);
  jest
    .mocked(appStorage.setItem)
    .mockReset()
    .mockImplementation(async (key, value) => {
      stored.set(key, value);
    });
});

it('persists resize only on release and restores order/heights independently for each chart panel', async () => {
  const first = renderHook(() => useIndicatorPanes(panes, 'first'));
  const second = renderHook(() => useIndicatorPanes(panes, 'second'));
  await waitFor(() =>
    expect(first.result.current.ready && second.result.current.ready).toBe(
      true,
    ),
  );
  act(() => first.result.current.resize({ rsi: 140 }, false));
  expect(stored.size).toBe(0);
  act(() => first.result.current.resize({ rsi: 150 }, true));
  act(() => first.result.current.move('macd', 'volume'));
  await waitFor(() => expect(stored.size).toBe(1));
  expect(second.result.current.panes.map((pane) => pane.instanceId)).toEqual([
    'volume',
    'rsi',
    'macd',
  ]);
  expect(
    second.result.current.panes.every(
      (pane) => pane.preferredHeight === undefined,
    ),
  ).toBe(true);
  first.unmount();
  const restored = renderHook(() => useIndicatorPanes(panes, 'first'));
  await waitFor(() => expect(restored.result.current.ready).toBe(true));
  expect(restored.result.current.panes.map((pane) => pane.instanceId)).toEqual([
    'macd',
    'volume',
    'rsi',
  ]);
  expect(restored.result.current.panes[2].preferredHeight).toBe(150);
  // Panes that are read and saved are nothing to log.
  expect(mockLogError).not.toHaveBeenCalled();
});

it('lays out a remounted chart with the pane heights its owner kept before storage answers', async () => {
  const cache: IIndicatorPanePreferencesCache = new Map();
  const first = renderHook(() =>
    useIndicatorPanes(panes, 'chart', undefined, cache),
  );
  await waitFor(() => expect(first.result.current.ready).toBe(true));
  act(() => first.result.current.resize({ rsi: 140 }, true));
  first.unmount();

  // Web remounts the chart on every interval change; storage answers frames
  // after the new chart's first one.
  jest
    .mocked(appStorage.getItem)
    .mockReturnValue(new Promise<string | null>(() => undefined));
  const rsiHeight = (hook: { result: { current: { panes: typeof panes } } }) =>
    hook.result.current.panes.find((pane) => pane.instanceId === 'rsi')
      ?.preferredHeight;
  const remounted = renderHook(() =>
    useIndicatorPanes(panes, 'chart', undefined, cache),
  );
  expect(rsiHeight(remounted)).toBe(140);
  // Without the owner's copy the first frame has the default heights.
  const withoutCache = renderHook(() => useIndicatorPanes(panes, 'chart'));
  expect(rsiHeight(withoutCache)).toBeUndefined();
});

it("takes the stored pane heights over the owner's copy once storage answers", async () => {
  const key = 'trading-view-indicator-panes:v1:chart';
  const cache: IIndicatorPanePreferencesCache = new Map([
    [key, { order: [], heights: { rsi: 140 } }],
  ]);
  // Another window of the app saved other heights meanwhile.
  stored.set(key, JSON.stringify({ order: [], heights: { rsi: 90 } }));
  const hook = renderHook(() =>
    useIndicatorPanes(panes, 'chart', undefined, cache),
  );
  const rsiHeight = () =>
    hook.result.current.panes.find((pane) => pane.instanceId === 'rsi')
      ?.preferredHeight;
  expect(rsiHeight()).toBe(140);
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  expect(rsiHeight()).toBe(90);
  expect(cache.get(key)?.heights).toEqual({ rsi: 90 });
});

it("logs a failed read of the stored panes and goes on with the owner's copy", async () => {
  const key = 'trading-view-indicator-panes:v1:chart';
  const cache: IIndicatorPanePreferencesCache = new Map([
    [key, { order: [], heights: { rsi: 140 } }],
  ]);
  jest
    .mocked(appStorage.getItem)
    .mockRejectedValue(new OneKeyLocalError(`cannot read ${key}`));
  const hook = renderHook(() =>
    useIndicatorPanes(panes, 'chart', undefined, cache),
  );
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  expect(
    hook.result.current.panes.find((pane) => pane.instanceId === 'rsi')
      ?.preferredHeight,
  ).toBe(140);
  // The step and the kind of error; its text and the key stay out.
  expect(mockLogError.mock.calls).toEqual([
    [
      '[TradingViewNativeIndicatorPanes] read failed: {"className":"OneKeyLocalError","code":-99999,"name":"OneKeyLocalError"}',
    ],
  ]);
});

it('logs a failed save of the panes and keeps them on the chart', async () => {
  const hook = renderHook(() => useIndicatorPanes(panes, 'chart'));
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  jest
    .mocked(appStorage.setItem)
    .mockRejectedValue(
      new DOMException(
        'no room for {"order":[],"heights":{"rsi":140}}',
        'QuotaExceededError',
      ),
    );
  act(() => hook.result.current.resize({ rsi: 140 }, true));
  await waitFor(() => expect(mockLogError).toHaveBeenCalled());
  expect(mockLogError.mock.calls).toEqual([
    [
      '[TradingViewNativeIndicatorPanes] write failed: {"code":22,"name":"QuotaExceededError"}',
    ],
  ]);
  expect(
    hook.result.current.panes.find((pane) => pane.instanceId === 'rsi')
      ?.preferredHeight,
  ).toBe(140);
  expect(stored.size).toBe(0);
});

it('retains preferences when an indicator is hidden and enabled again', async () => {
  const hook = renderHook((input) => useIndicatorPanes(input, 'chart'), {
    initialProps: panes,
  });
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  act(() => hook.result.current.resize({ rsi: 120 }, true));
  act(() => hook.result.current.move('rsi', 'volume'));
  hook.rerender(panes.filter((pane) => pane.instanceId !== 'rsi'));
  hook.rerender(panes);
  expect(hook.result.current.panes[0].instanceId).toBe('rsi');
  expect(hook.result.current.panes[0].preferredHeight).toBe(120);
});

it.each([
  { platform: 'web', expectedHeights: [104, 56, 56] },
  { platform: 'ios', expectedHeights: [56, 56, 56] },
  { platform: 'android', expectedHeights: [56, 56, 56] },
] as const)(
  '$platform restores saved pane order with supported pane heights',
  async ({ platform, expectedHeights }) => {
    const nativePlatform = jest
      .spyOn(Platform, 'select')
      .mockImplementation((options) => {
        if (platform in options) return options[platform];
        return 'default' in options ? options.default : undefined;
      });
    const storageKey = 'perps:hyperliquid:mainnet:BTC';
    const preferencesKey = `trading-view-indicator-panes:v1:${storageKey}`;
    const savedPreferences = JSON.stringify({
      order: ['macd', 'volume', 'rsi'],
      heights: { volume: 56, macd: 104, rsi: 56 },
    });
    stored.set(preferencesKey, savedPreferences);
    try {
      const hook = renderHook(() => useIndicatorPanes(panes, storageKey));
      await waitFor(() => expect(hook.result.current.ready).toBe(true));
      const restoredPanes = hook.result.current.panes;
      const stack = getTradingViewNativeSubIndicatorPaneStackLayout({
        height: 500,
        paneCount: restoredPanes.length,
        panes: restoredPanes,
      });
      const layouts = getTradingViewNativeSubIndicatorPaneLayouts({
        panes: restoredPanes,
        stackTop: stack.top,
        stackBottom: stack.bottom,
        startIndex: 0,
        endIndex: 0,
      });
      expect(layouts.map(({ pane }) => pane.instanceId)).toEqual([
        'macd',
        'volume',
        'rsi',
      ]);
      expect(layouts.map(({ height }) => height)).toEqual(expectedHeights);
      expect(stored.get(preferencesKey)).toBe(savedPreferences);
    } finally {
      nativePlatform.mockRestore();
    }
  },
);

it('ignores malformed and non-finite saved pane sizes', () => {
  expect(parseIndicatorPanePreferences('{bad')).toEqual({
    order: [],
    heights: {},
  });
  expect(
    parseIndicatorPanePreferences(
      JSON.stringify({
        order: ['rsi', 'rsi', 3],
        heights: { rsi: 110, macd: '200', volume: -10 },
      }),
    ),
  ).toEqual({ order: ['rsi'], heights: { rsi: 110 } });
});
