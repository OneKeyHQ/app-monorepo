/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import {
  EUniversalSearchSource,
  EUniversalSearchType,
} from '@onekeyhq/shared/types/search';

import {
  type IUniversalSearchMarketItem,
  useUniversalSearchMarketPress,
} from './useUniversalSearchMarketPress';

const mockToDetailPage = jest.fn();
const mockGoBack = jest.fn();

jest.mock('@onekeyhq/components', () => ({
  rootNavigationRef: { current: { goBack: () => mockGoBack() as unknown } },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ push: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/universalSearch', () => ({
  useUniversalSearchActions: () => ({
    current: { addIntoRecentSearchList: jest.fn() },
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketTokenList/hooks/useToMarketDetailPage',
  () => ({ useToDetailPage: () => mockToDetailPage }),
);
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    market: { token: { searchToken: jest.fn() } },
    universalSearch: { search: { universalSearchClick: jest.fn() } },
  },
}));

beforeEach(() => {
  jest.useFakeTimers({ now: 1_797_000_000_000 });
});
afterEach(() => {
  jest.useRealTimers();
});

it('passes the time of the tap, not of the delayed navigation', () => {
  const { result } = renderHook(() =>
    useUniversalSearchMarketPress({
      source: EUniversalSearchSource.Market,
    }),
  );
  const tappedAt = Date.now();
  result.current({
    type: EUniversalSearchType.V2MarketToken,
    payload: {
      address: '0xtoken',
      network: 'evm--1',
      name: 'Token',
      symbol: 'TOKEN',
      isNative: false,
    },
  } as IUniversalSearchMarketItem);
  expect(mockGoBack).toHaveBeenCalledTimes(1);
  expect(mockToDetailPage).not.toHaveBeenCalled();
  jest.runAllTimers();
  expect(Date.now()).toBeGreaterThan(tappedAt);
  expect(mockToDetailPage).toHaveBeenCalledWith(
    expect.objectContaining({ networkId: 'evm--1', tokenAddress: '0xtoken' }),
    { tappedAt },
  );
});
