/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { render } from '@testing-library/react';

import { TRADING_VIEW_NATIVE_SUB_INDICATOR_PANE_HEIGHT } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/chartConstants';
import { updateTradingViewNativeIndicatorActiveState } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/indicatorSettingsAdapter';
import type { ITradingViewNativeProps } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { createPerpsTradingViewNativeIndicatorSettings } from '@onekeyhq/shared/types/tradingViewNative';

import { SimpleMarketChart } from './SimpleMarketChart';

let mockSettings = createPerpsTradingViewNativeIndicatorSettings();
const mockChart = jest.fn<null, [ITradingViewNativeProps]>(() => null);
jest.mock('../PerpsNativeChart', () => ({
  PerpsNativeChart: (props: ITradingViewNativeProps) => mockChart(props),
}));
jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<typeof import('@onekeyhq/components')>(
    '@onekeyhq/components',
  ),
  Stack: ({ children, height }: PropsWithChildren<{ height: number }>) => (
    <div style={{ height }}>{children}</div>
  ),
  XStack: () => null,
  useTheme: () => ({ bgSubdued: { val: '#eee' } }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useAppIsLockedAtom: () => [false],
  usePerpsCustomSettingsAtom: () => [{ simpleMarketChartMode: 'candles' }],
  usePerpsTradingViewIndicatorSettingsPersistAtom: () => [mockSettings],
}));
jest.mock('@onekeyhq/shared/src/utils/appVisibility', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => {},
}));
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/hyperliquid/tradingViewNativeHyperliquidGateway',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);

afterEach(() => {
  jest.restoreAllMocks();
});

it('keeps Easy candles synchronized with the space added and removed by the indicator bar', () => {
  jest.replaceProperty(platformEnv, 'isNative', true);
  const { container, rerender } = render(
    <SimpleMarketChart coin="BTC" active assetId={0} />,
  );
  const chartHeight = () =>
    Number.parseFloat(
      (container.firstElementChild as HTMLDivElement).style.height,
    );
  const startingHeight = chartHeight();
  expect(mockChart.mock.lastCall?.[0].defaultBackgroundColor).toBe('#eee');
  for (const [indicator, active, addedPanes] of [
    ['MACD', true, 1],
    ['KDJ', true, 2],
    ['KDJ', false, 1],
    ['MACD', false, 0],
  ] as const) {
    mockSettings = updateTradingViewNativeIndicatorActiveState({
      settings: mockSettings,
      indicator,
      active,
    });
    rerender(<SimpleMarketChart coin="BTC" active assetId={0} />);
    expect(chartHeight()).toBe(
      startingHeight +
        addedPanes * TRADING_VIEW_NATIVE_SUB_INDICATOR_PANE_HEIGHT,
    );
    expect(mockChart.mock.lastCall?.[0].nativeChartGrowsWithSubIndicators).toBe(
      true,
    );
  }
});
