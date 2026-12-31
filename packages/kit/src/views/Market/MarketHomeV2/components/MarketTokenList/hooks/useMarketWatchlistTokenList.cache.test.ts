/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import {
  getWatchlistTokenCache,
  publishWatchlistTokenCache,
  releaseWatchlistTokenCache,
  useIsWatchlistTokenCacheReady,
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
  it('tracks edit availability only while the Favorites bar is visible', () => {
    const owner = Symbol('home');
    const renderBar = jest.fn();
    const { result, rerender, unmount } = renderHook(
      (visible: boolean) => {
        renderBar();
        return useIsWatchlistTokenCacheReady(visible);
      },
      { initialProps: false },
    );
    expect(result.current).toBe(false);
    renderBar.mockClear();
    act(() => publishWatchlistTokenCache(owner, tokens('home')));
    expect(renderBar).not.toHaveBeenCalled();
    expect(result.current).toBe(false);
    rerender(true);
    expect(result.current).toBe(true);

    rerender(false);
    expect(result.current).toBe(false);
    renderBar.mockClear();
    act(() => releaseWatchlistTokenCache(owner));
    expect(renderBar).not.toHaveBeenCalled();

    rerender(true);
    expect(result.current).toBe(false);
    act(() => publishWatchlistTokenCache(owner, tokens('home')));
    expect(result.current).toBe(true);
    unmount();
    releaseWatchlistTokenCache(owner);
  });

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
});
