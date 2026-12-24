/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { cleanup, render } from '@testing-library/react';

import {
  resolveStockSimpleChartDisplayPoints,
  resolveStockSimpleChartLivePrice,
} from '../../Market/MarketDetailV2/components/StockSimpleChart/stockSimpleChartData';

import { AssetMarketSimpleChart } from './AssetMarketSimpleChart';

type IChartProps = {
  priceMode: 'share' | 'token';
  tokenDetail?: { price?: string };
};
const mockChart = jest.fn<void, [IChartProps]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Button: Box,
    ScrollView: Box,
    SizableText: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewV2/components/TradingViewV2ChartControls',
  () => ({ TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT: 40 }),
);
jest.mock('../../Market/components/PriceChangePercentage', () => ({
  PriceChangePercentage: () => null,
}));
jest.mock('../../Market/MarketDetailV2/components/StockSimpleChart', () => ({
  TOKEN_SIMPLE_CHART_RANGES: ['1D'],
}));
jest.mock(
  '../../Market/MarketDetailV2/hooks/MarketSimpleChartRangeChangeContext',
  () => ({}),
);
jest.mock(
  '../../Market/MarketDetailV2/components/StockSimpleChart/StockSimpleChart',
  () => ({
    StockSimpleChartContent: (props: IChartProps) => {
      mockChart(props);
      return null;
    },
  }),
);

afterEach(() => {
  cleanup();
  mockChart.mockClear();
});

// The API can answer with a number where the type says string.
it.each(['1579.96', 1579.96])(
  'ends the line on the title price (%p)',
  (livePrice) => {
    render(
      <AssetMarketSimpleChart
        coinGeckoId="ethereum"
        livePrice={livePrice}
        onRangeChange={jest.fn()}
      />,
    );
    const { priceMode, tokenDetail } = mockChart.mock.calls[0][0];
    const points = resolveStockSimpleChartDisplayPoints({
      livePrice: resolveStockSimpleChartLivePrice({ priceMode, tokenDetail }),
      nowSeconds: 1000,
      points: [
        [400, 1570],
        [700, 1577.09],
      ],
    });
    expect(points.at(-1)).toEqual([1000, 1579.96]);
  },
);

it('passes no quote when the page has none', () => {
  render(<AssetMarketSimpleChart onRangeChange={jest.fn()} />);
  expect(mockChart.mock.calls[0][0].tokenDetail).toBeUndefined();
});
