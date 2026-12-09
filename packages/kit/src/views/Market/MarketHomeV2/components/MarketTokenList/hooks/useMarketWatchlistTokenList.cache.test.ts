import { act, renderHook } from '@testing-library/react-native';

import {
  getWatchlistTokenCache,
  publishWatchlistTokenCache,
  releaseWatchlistTokenCache,
  useWatchlistShowsEmptyState,
} from './useMarketWatchlistTokenList';

import type { IMarketToken } from '../MarketTokenData';

jest.mock('@onekeyhq/components', () => ({
  useCarouselIndex: () => 0,
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceMarketV2: {}, serviceHyperliquid: {} },
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));

jest.mock('@onekeyhq/kit/src/views/Market/hooks', () => ({
  useMarketBasicConfig: () => ({ networkList: [] }),
}));

jest.mock('./marketTokenBatchPlatformApi', () => ({
  fetchMarketTokenListBatchForPlatform: jest.fn(),
}));

const tokens = (id: string) => [{ id } as IMarketToken];

describe('watchlist token cache', () => {
  it('hands the cache to a list still mounted when the last writer leaves', () => {
    const home = Symbol('home');
    const sidebar = Symbol('sidebar');
    const homeTokens = tokens('home');
    publishWatchlistTokenCache(home, homeTokens);
    publishWatchlistTokenCache(sidebar, tokens('sidebar'));

    releaseWatchlistTokenCache(sidebar);

    expect(getWatchlistTokenCache()).toBe(homeTokens);

    releaseWatchlistTokenCache(home);
    expect(getWatchlistTokenCache()).toEqual([]);
  });

  it('keeps the cache when a list that no longer owns it unmounts', () => {
    const home = Symbol('home');
    const sidebar = Symbol('sidebar');
    publishWatchlistTokenCache(sidebar, tokens('sidebar'));
    const homeTokens = tokens('home');
    publishWatchlistTokenCache(home, homeTokens);

    releaseWatchlistTokenCache(sidebar);

    expect(getWatchlistTokenCache()).toBe(homeTokens);
    releaseWatchlistTokenCache(home);
  });

  it('follows the owning list empty state and clears when it unmounts', () => {
    const home = Symbol('home');
    const sidebar = Symbol('sidebar');
    const { result } = renderHook(() => useWatchlistShowsEmptyState());
    expect(result.current).toBe(false);

    // Favorites that resolve to no rows still show the empty state.
    act(() => publishWatchlistTokenCache(home, [], true));
    expect(result.current).toBe(true);

    act(() => publishWatchlistTokenCache(sidebar, tokens('sidebar'), false));
    expect(result.current).toBe(false);

    act(() => releaseWatchlistTokenCache(sidebar));
    expect(result.current).toBe(true);

    act(() => releaseWatchlistTokenCache(home));
    expect(result.current).toBe(false);
  });
});
