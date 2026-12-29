/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { MarketDetailContent } from '.';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IMarketTokenDetail } from '@onekeyhq/shared/types/market';

const mockChartMount = jest.fn<void, []>();
const mockChartUnmount = jest.fn<void, []>();
const mockChartProps = jest.fn<
  void,
  [{ coinGeckoId?: string; livePrice?: string }]
>();
const mockMarketTarget = jest.fn<void, [unknown]>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const { useDeferredPromise } = jest.requireActual<
    typeof import('../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise');
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Page: Object.assign(Box, { Header: () => null, Body: Box }),
    ScrollView: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: Box,
    Spinner: () => <div data-testid="loading" />,
    Button: ({
      children,
      testID,
      onPress,
    }: PropsWithChildren<{ testID?: string; onPress: () => void }>) => (
      <button data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => ({
  swrCacheUtils: {},
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { marketWatchListV2: 'marketWatchListV2' },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceMarket: { fetchMarketTokenDetail: jest.fn() } },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { account: { id: 'test-account' } },
  }),
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: PropsWithChildren) => (
    <>{children}</>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: ({ children }: PropsWithChildren) => <span>${children}</span>,
}));
jest.mock('../../../Market/MarketWatchListProviderMirrorV2', () => ({
  MarketWatchListProviderMirrorV2: ({ children }: PropsWithChildren) => (
    <>{children}</>
  ),
}));
jest.mock('../../../Market/components/MarketTokenIcon', () => ({
  MarketTokenIcon: () => null,
}));
jest.mock('../../../Market/components/MarketTradeButton', () => ({
  MarketTradeButton: () => <button>Trade</button>,
}));
jest.mock('../../components/AssetMarketSimpleChart', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    AssetMarketPriceChange: () => null,
    AssetMarketSimpleChart: (props: {
      coinGeckoId?: string;
      livePrice?: string;
    }) => {
      mockChartProps(props);
      React.useEffect(() => {
        mockChartMount();
        return mockChartUnmount;
      }, []);
      return <div data-testid="simple-chart" />;
    },
  };
});
jest.mock('../../components/ViewInMarketButton', () => ({
  buildCoinMarketDetailTarget: (params: unknown) => params,
  ViewInMarketButton: ({ target }: { target: unknown }) => {
    mockMarketTarget(target);
    return <div data-testid="view-in-market" />;
  },
}));

const token: IMarketTokenDetail = {
  name: 'Ethereum',
  symbol: 'ETH',
  image: '',
  about: '',
  explorers: [],
  links: {
    homePageUrl: '',
    discordUrl: '',
    twitterUrl: '',
    whitepaper: '',
    telegramUrl: '',
  },
  stats: {
    currentPrice: '1000',
    lastUpdated: '2026-11-16T00:00:00Z',
    performance: {
      priceChangePercentage1h: 0,
      priceChangePercentage24h: 1,
      priceChangePercentage7d: 0,
      priceChangePercentage14d: 0,
      priceChangePercentage30d: 0,
      priceChangePercentage1y: 0,
    },
    marketCap: 0,
    marketCapRank: 0,
    volume24h: 0,
    low24h: 0,
    high24h: 0,
    atl: { time: new Date(0), value: 0 },
    ath: { time: new Date(0), value: 0 },
    fdv: 0,
    circulatingSupply: 0,
    totalSupply: 0,
    maxSupply: 0,
  },
  fallbackToChart: true,
  detailPlatforms: {},
  platforms: {},
  tickers: [],
};
const mockFetch = jest.spyOn(
  backgroundApiProxy.serviceMarket,
  'fetchMarketTokenDetail',
);
const flush = async () => {
  await act(() => jest.advanceTimersByTimeAsync(0));
};
const poll = async () => {
  await act(() => jest.advanceTimersByTimeAsync(45_000));
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockFetch.mockReset();
  mockFetch.mockResolvedValue(token);
});
afterEach(() => {
  cleanup();
  jest.clearAllTimers();
  jest.useRealTimers();
});

it('shows the simple chart and the Market link for the wallet asset', async () => {
  const preferredToken = {
    networkId: 'evm--1',
    tokenAddress: '',
    isNative: true,
  };
  render(
    <MarketDetailContent
      coinGeckoId="ethereum"
      preferredToken={preferredToken}
    />,
  );
  await flush();
  expect(mockFetch).toHaveBeenCalledWith('ethereum', true, 'usd');
  expect(screen.getByText('$1000')).toBeTruthy();
  expect(screen.getByText('Trade')).toBeTruthy();
  expect(mockChartProps).toHaveBeenLastCalledWith(
    expect.objectContaining({ coinGeckoId: 'ethereum', livePrice: '1000' }),
  );
  expect(mockMarketTarget).toHaveBeenLastCalledWith({
    coinGeckoId: 'ethereum',
    token,
    preferredToken,
  });
});

it('keeps the chart mounted while polling, also when a poll fails', async () => {
  render(<MarketDetailContent coinGeckoId="ethereum" />);
  await flush();
  mockFetch.mockResolvedValueOnce({
    ...token,
    stats: { ...token.stats, currentPrice: '1001' },
  });
  await poll();
  expect(screen.getByText('$1001')).toBeTruthy();
  expect(mockChartProps).toHaveBeenLastCalledWith(
    expect.objectContaining({ livePrice: '1001' }),
  );
  mockFetch.mockRejectedValueOnce(new Error('transient public API failure'));
  await poll();
  expect(screen.getByTestId('simple-chart')).toBeTruthy();
  expect(mockChartMount).toHaveBeenCalledTimes(1);
  expect(mockChartUnmount).not.toHaveBeenCalled();
});

it('offers a retry when the first load fails', async () => {
  mockFetch.mockRejectedValueOnce(new Error('initial public API failure'));
  render(<MarketDetailContent coinGeckoId="ethereum" />);
  expect(screen.getByTestId('loading')).toBeTruthy();
  await flush();
  expect(screen.queryByTestId('view-in-market')).toBeNull();
  fireEvent.click(screen.getByTestId('asset-market-detail-retry'));
  await flush();
  expect(screen.getByTestId('simple-chart')).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledTimes(2);
});
