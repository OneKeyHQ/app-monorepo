/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type { IMarketTokenKLineResponse } from '@onekeyhq/shared/types/marketV2';

import type { ISimpleChartPerformance } from '../../utils/simpleChart';

const fetchCandles = jest.fn<
  Promise<IMarketTokenKLineResponse>,
  [{ coin: string; interval: string }]
>();
const settings = { simpleMarketChartMode: 'line' };
const Box = ({
  children,
  testID,
  height,
  onPress,
}: PropsWithChildren<{
  testID?: string;
  height?: number;
  onPress?: () => void;
}>) =>
  onPress ? (
    <button type="button" data-testid={testID} onClick={onPress}>
      {children}
    </button>
  ) : (
    <div data-testid={testID} style={{ height }}>
      {children}
    </div>
  );
const visible = () => true;
const subscribe = () => () => {};
const { useDeferredPromise } = jest.requireActual<
  typeof import('@onekeyhq/components/src/hooks/useDeferredPromise')
>('../../../../../../components/src/hooks/useDeferredPromise');

const mocks = {
  'react-intl': {
    useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
  },
  '@onekeyhq/components': {
    Stack: Box,
    YStack: Box,
    XStack: Box,
    ScrollView: Box,
    SizableText: Box,
    Button: Box,
    Icon: () => null,
    SegmentControl: ({
      options,
      onChange,
    }: {
      options: { value: string }[];
      onChange: (value: string) => void;
    }) =>
      options.map(({ value }) => (
        <button type="button" key={value} onClick={() => onChange(value)}>
          {value}
        </button>
      )),
    getCurrentVisibilityState: visible,
    onVisibilityStateChange: subscribe,
    useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
    useTheme: () => ({ bgSubdued: { val: 'white' } }),
  },
  '@onekeyhq/shared/src/utils/appVisibility': {
    getCurrentVisibilityState: visible,
    onVisibilityStateChange: subscribe,
  },
  '@onekeyhq/shared/src/platformEnv': {
    __esModule: true,
    default: { isNative: true, isNativeIOS: true },
  },
  '@onekeyhq/kit/src/hooks/useRouteIsFocused': {
    useRouteIsFocusedWhenEnabled: visible,
  },
  '@onekeyhq/kit/src/hooks/useThemeVariant': { useThemeVariant: () => 'light' },
  '@onekeyhq/kit-bg/src/states/jotai/atoms': {
    useAppIsLockedAtom: () => [false],
    usePerpsCustomSettingsAtom: () => [settings],
    usePerpsTradingViewIndicatorSettingsPersistAtom: () => [undefined],
  },
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy': {
    __esModule: true,
    default: {},
  },
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/hyperliquid/tradingViewNativeHyperliquidGateway':
    {
      tradingViewNativeHyperliquidGateway: { fetchCandles },
    },
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewNativeTokenHeader':
    {
      TradingViewNativeTokenHeader: () => null,
    },
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartLoadingMask': {
    TradingViewChartLoadingMask: Box,
  },
  '@onekeyhq/kit/src/components/TradingView/TradingViewV2/components/TradingViewV2ChartControls':
    {
      TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT: 40,
      TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT: 28,
    },
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart': {
    TOKEN_SIMPLE_CHART_RANGES: ['1D', '1W'],
  },
  '@onekeyhq/kit/src/components/StockPriceLineChart': {
    StockPriceLineChart: ({ data }: { data: IMarketTokenChart }) => (
      <div data-testid="drawn-history">{JSON.stringify(data)}</div>
    ),
  },
  '../../hooks/usePerpsMarketDataFreshness': {
    usePerpsMarketDataFreshness: () => ({ isReady: false }),
  },
  '../PerpsNativeChart': { PerpsNativeChart: Box },
};
Object.entries(mocks).forEach(([id, mock]) => jest.doMock(id, () => mock));
jest.doMock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/MobileSimpleChart',
  () => ({
    ...jest.requireActual<
      typeof import('../../../Market/MarketDetailV2/layouts/components/MobileSimpleChartFrame')
    >(
      '../../../Market/MarketDetailV2/layouts/components/MobileSimpleChartFrame',
    ),
    ChartModeButton: () => null,
  }),
);
const { SimpleMarketChart } =
  require('./SimpleMarketChart') as typeof import('./SimpleMarketChart');

const now = 1_800_000_000;
const response = (price: number) => ({
  points: [{ t: now, o: price, h: price, l: price, c: price, v: 1 }],
  total: 1,
});
const line = (price: number) => JSON.stringify([[now, price]]);
const chart = (coin: string, assetId?: number) => (
  <SimpleMarketChart coin={coin} active assetId={assetId} />
);
const tick = (ms = 0) => act(async () => jest.advanceTimersByTimeAsync(ms));

const originalIdle = globalThis.requestIdleCallback;
const originalCancelIdle = globalThis.cancelIdleCallback;
beforeAll(() => {
  globalThis.requestIdleCallback = (callback) =>
    Number(
      globalThis.setTimeout(
        () => callback({ didTimeout: false, timeRemaining: () => 16 }),
        16,
      ),
    );
  globalThis.cancelIdleCallback = (id) => globalThis.clearTimeout(id);
});
afterAll(() => {
  globalThis.requestIdleCallback = originalIdle;
  globalThis.cancelIdleCallback = originalCancelIdle;
});
beforeEach(() => {
  jest.useFakeTimers({ now: now * 1000 });
  fetchCandles.mockReset();
});
afterEach(() => {
  settings.simpleMarketChartMode = 'line';
  jest.useRealTimers();
});

it('draws only the selected coin and range and immediately replays them on return', async () => {
  fetchCandles.mockImplementation(async ({ coin, interval }) => {
    if (coin === 'ETH') return response(20);
    return response(interval === '5m' ? 100 : 101);
  });
  const first = render(chart('BTC', 0));
  await tick();
  expect(first.getByTestId('drawn-history').textContent).toBe(line(100));
  first.unmount();
  const second = render(chart('ETH', 1));
  expect(second.queryByTestId('drawn-history')).toBeNull();
  await tick();
  expect(second.getByTestId('drawn-history').textContent).toBe(line(20));
  second.unmount();

  const visit = render(chart('BTC', 0));
  expect(visit.queryByTestId('drawn-history')?.textContent).toBe(line(100));
  await tick();
  fireEvent.click(visit.getByRole('button', { name: '1W' }));
  expect(fetchCandles).toHaveBeenLastCalledWith(
    expect.objectContaining({ coin: 'BTC', interval: '1h' }),
  );
  expect(visit.queryByTestId('drawn-history')).toBeNull();
  await tick();
  expect(visit.getByTestId('drawn-history').textContent).toBe(line(101));
  fireEvent.click(visit.getByRole('button', { name: '1D' }));
  expect(visit.getByTestId('drawn-history').textContent).toBe(line(100));
  await tick();
  expect(
    fetchCandles.mock.calls.map(([{ coin, interval }]) => [coin, interval]),
  ).toEqual([
    ['BTC', '5m'],
    ['ETH', '5m'],
    ['BTC', '1h'],
  ]);
});

it('shares an outstanding candle request when the detail is reopened before it finishes', async () => {
  const pending = Promise.withResolvers<IMarketTokenKLineResponse>();
  fetchCandles.mockReturnValue(pending.promise);
  const old = render(chart('SOL', 2));
  await tick();
  old.unmount();
  const reopened = render(chart('SOL', 2));
  await tick();
  expect(fetchCandles).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve(response(75)));
  expect(reopened.getByTestId('drawn-history').textContent).toBe(line(75));
});

it('replays a late response only when its own market is reopened', async () => {
  const pending = Promise.withResolvers<IMarketTokenKLineResponse>();
  fetchCandles
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(response(50))
    .mockResolvedValue(response(7001));
  const first = render(chart('xyz:SP500', 100_001));
  await tick();
  first.unmount();
  const next = render(chart('MON', 4));
  await tick();
  await act(async () => pending.resolve(response(7000)));
  expect(next.getByTestId('drawn-history').textContent).toBe(line(50));
  next.unmount();
  const returnVisit = render(chart('xyz:SP500', 100_001));
  const firstFrame = returnVisit.queryByTestId('drawn-history')?.textContent;
  await tick(16);
  expect({ firstFrame, requests: fetchCandles.mock.calls.length }).toEqual({
    firstFrame: line(7000),
    requests: 2,
  });
});

it('keeps recent history visible on reopen and allows retry after a failed refresh', async () => {
  fetchCandles
    .mockResolvedValueOnce(response(10))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(response(11));
  const first = render(chart('DOGE', 3));
  await tick();
  expect(first.getByTestId('drawn-history').textContent).toBe(line(10));
  first.unmount();
  await tick(60_001);
  const reopened = render(chart('DOGE', 3));
  expect(reopened.getByTestId('drawn-history').textContent).toBe(line(10));
  expect(reopened.queryByTestId('perps-simple-chart-loading')).toBeNull();
  expect(fetchCandles).toHaveBeenCalledTimes(2);
  await tick();
  expect(reopened.getByTestId('drawn-history').textContent).toBe(line(10));
  fireEvent.click(reopened.getByTestId('perps-simple-chart-refresh-retry'));
  await tick();
  expect(reopened.getByTestId('drawn-history').textContent).toBe(line(11));
  expect(fetchCandles).toHaveBeenCalledTimes(3);
});

it('keeps the live day change while history older than a refresh is shown', async () => {
  const history = (first: number, last: number) => ({
    points: [first, last].map((price, index) => ({
      t: now - 300 + index * 300,
      o: price,
      h: price,
      l: price,
      c: price,
      v: 1,
    })),
    total: 2,
  });
  fetchCandles
    .mockResolvedValueOnce(history(100, 110))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(history(100, 105));
  const onPerformanceChange = jest.fn<
    void,
    [ISimpleChartPerformance | undefined]
  >();
  const view = (
    <SimpleMarketChart
      coin="LINK"
      active
      onPerformanceChange={onPerformanceChange}
    />
  );
  const first = render(view);
  await tick();
  expect(onPerformanceChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ change: '10', isLoading: false }),
  );
  first.unmount();
  await tick(60_001);
  onPerformanceChange.mockClear();
  const reopened = render(view);
  await tick();
  expect(reopened.getByTestId('drawn-history')).toBeTruthy();
  expect(
    onPerformanceChange.mock.calls.map(([performance]) => performance?.change),
  ).not.toContain('10');
  expect(onPerformanceChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ change: undefined, isLoading: false }),
  );
  fireEvent.click(reopened.getByTestId('perps-simple-chart-refresh-retry'));
  await tick();
  expect(onPerformanceChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ change: '5', isLoading: false }),
  );
});

it('shows the loading mask when 1D history is older than 72 minutes', async () => {
  fetchCandles
    .mockResolvedValueOnce(response(30))
    .mockResolvedValueOnce(response(31));
  const first = render(chart('AVAX'));
  await tick();
  expect(first.getByTestId('drawn-history').textContent).toBe(line(30));
  first.unmount();
  await tick(72 * 60_000 + 1);
  const reopened = render(chart('AVAX'));
  expect(reopened.getByTestId('perps-simple-chart-loading')).toBeTruthy();
  expect(reopened.queryByTestId('drawn-history')).toBeNull();
  await tick();
  expect(reopened.getByTestId('drawn-history').textContent).toBe(line(31));
});

it('reserves the saved candle layout before instrument metadata can own its overlays', () => {
  settings.simpleMarketChartMode = 'candles';
  const view = render(chart('BTC'));
  const container = view.container.firstElementChild as HTMLElement;
  const pendingHeight = container.style.height;
  expect(parseFloat(pendingHeight)).toBeGreaterThan(392);
  expect(view.queryByTestId('perps-simple-native-chart')).toBeNull();
  view.rerender(chart('BTC', 0));
  expect(view.getByTestId('perps-simple-native-chart')).toBeTruthy();
  expect(container.style.height).toBe(pendingHeight);
});
