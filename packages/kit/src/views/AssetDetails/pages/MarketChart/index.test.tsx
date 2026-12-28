/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import MarketChart from '.';

import { act, cleanup, render, screen } from '@testing-library/react';

const mockChart = jest.fn<
  void,
  [{ onPriceUpdate: (price: number | undefined) => void }]
>();

jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({
    params: { networkId: 'evm--1', symbol: 'ABC', tokenAddress: '0x1' },
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Badge: Object.assign(Box, { Text: Box }),
    NumberSizeableText: Box,
    Page: Object.assign(Box, { Header: () => null, Body: Box }),
    ScrollView: Box,
    SizableText: Box,
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ gtMd: true }),
  };
});
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({}),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { marketWatchListV2: 'marketWatchListV2' },
}));
jest.mock('../../../Market/MarketWatchListProviderMirrorV2', () => ({
  MarketWatchListProviderMirrorV2: ({ children }: PropsWithChildren) => (
    <>{children}</>
  ),
}));
jest.mock('../../components/ViewInMarketButton', () => ({
  ViewInMarketButton: () => null,
}));
jest.mock('../../components/AssetMarketSimpleChart', () => ({
  AssetMarketPriceChange: () => null,
  AssetMarketSimpleChart: (props: {
    onPriceUpdate: (price: number | undefined) => void;
  }) => {
    mockChart(props);
    return null;
  },
}));

afterEach(cleanup);

it('keeps the last price when a range has no trades', () => {
  render(<MarketChart />);
  const update = (price: number | undefined) =>
    act(() => mockChart.mock.calls.at(-1)?.[0].onPriceUpdate(price));
  update(undefined);
  expect(screen.getByText('--')).toBeTruthy();
  update(1.5);
  update(undefined);
  expect(screen.getByText('1.5')).toBeTruthy();
  update(1.6);
  expect(screen.getByText('1.6')).toBeTruthy();
});
