/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { updateTradingViewNativeIndicatorActiveState } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/indicatorSettingsAdapter';
import { createTradingViewNativeIndicatorSettings } from '@onekeyhq/shared/types/tradingViewNative';

import { useMarketNativeChartLayout } from './useMarketNativeChartLayout';

let mockMobileAxes = true;
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/useMobileChartAxes',
  () => ({
    useMobileChartAxes: () => mockMobileAxes,
  }),
);

let mockIndicators = createTradingViewNativeIndicatorSettings();

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useMarketTradingViewIndicatorSettingsPersistAtom: () => [mockIndicators],
}));

beforeEach(() => {
  mockMobileAxes = true;
  mockIndicators = createTradingViewNativeIndicatorSettings();
});

it('updates chart height inputs in the same render as indicator settings', () => {
  const renderedCounts: number[] = [];
  const { rerender } = renderHook(() => {
    const layout = useMarketNativeChartLayout(false);
    renderedCounts.push(layout.subIndicatorCount);
    return layout;
  });
  expect(renderedCounts).toEqual([0]);
  renderedCounts.length = 0;
  mockIndicators = updateTradingViewNativeIndicatorActiveState({
    settings: mockIndicators,
    indicator: 'RSI',
    active: true,
  });
  rerender();
  expect(renderedCounts).toEqual([1]);
  renderedCounts.length = 0;
  mockIndicators = updateTradingViewNativeIndicatorActiveState({
    settings: mockIndicators,
    indicator: 'RSI',
    active: false,
  });
  rerender();
  expect(renderedCounts).toEqual([0]);
});

it('restores saved indicators before the first chart render', () => {
  mockIndicators = updateTradingViewNativeIndicatorActiveState({
    settings: mockIndicators,
    indicator: 'MACD',
    active: true,
  });
  mockIndicators = updateTradingViewNativeIndicatorActiveState({
    settings: mockIndicators,
    indicator: 'VOL',
    active: true,
  });
  const { result } = renderHook(() => useMarketNativeChartLayout(false));
  expect(result.current.subIndicatorCount).toBe(2);
});

it('applies the inline plot appearance only on mobile and preserves the pane count', () => {
  mockIndicators = updateTradingViewNativeIndicatorActiveState({
    settings: mockIndicators,
    indicator: 'MACD',
    active: true,
  });
  const { result, rerender } = renderHook(
    ({ fullscreen }) => useMarketNativeChartLayout(fullscreen),
    { initialProps: { fullscreen: false } },
  );
  expect(result.current).toEqual({
    subIndicatorCount: 1,
    plotProps: {
      compactPriceLabels: true,
      holdToInspect: true,
      extendTimeAxisBorderToCanvasEdge: true,
      timeAxisBorderWidth: 0.5,
      mobileControlsAppearance: { denseIndicators: true },
    },
  });
  rerender({ fullscreen: true });
  expect(result.current).toEqual({
    subIndicatorCount: 1,
    plotProps: undefined,
  });
  mockMobileAxes = false;
  rerender({ fullscreen: false });
  expect(result.current).toEqual({
    subIndicatorCount: 1,
    plotProps: undefined,
  });
});
