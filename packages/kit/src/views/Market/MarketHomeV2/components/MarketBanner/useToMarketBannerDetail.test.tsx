/** @jest-environment jsdom */

import { createElement } from 'react';
import type { PropsWithChildren } from 'react';

import { act, renderHook } from '@testing-library/react';

import {
  EMarketBannerType,
  type IMarketBannerItem,
} from '@onekeyhq/shared/types/marketV2';

import { MarketSideListContext } from '../../../MarketTabLayout/MarketTwoColumnContext';

import { useToMarketBannerDetail } from './useToMarketBannerDetail';

const mockNavigationPush = jest.fn();
const mockDexBannerEnter = jest.fn();

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    push: mockNavigationPush,
  }),
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    dex: {
      banner: {
        dexBannerEnter: (...args: unknown[]) => {
          mockDexBannerEnter(...args);
        },
      },
    },
  },
}));

function makeBanner(): IMarketBannerItem {
  return {
    _id: 'banner',
    title: 'Robinhood Eco',
    rank: 1,
    mode: 4,
    payload: '',
    miniBundlerVersion: '',
    backgroundColor: 'bg/subdued',
    tokenListId: 'theme-list',
    type: EMarketBannerType.Ticker,
    tokens: [],
  };
}

describe('useToMarketBannerDetail', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('pushes the banner page', () => {
    const banner = makeBanner();
    const { result } = renderHook(() => useToMarketBannerDetail());

    act(() => {
      result.current(banner);
    });

    expect(mockDexBannerEnter).toHaveBeenCalledWith({
      bannerId: banner._id,
    });
    expect(mockNavigationPush).toHaveBeenCalledWith(
      'MarketBannerDetail',
      expect.objectContaining({
        tokenListId: banner.tokenListId,
        title: banner.title,
        type: banner.type,
      }),
    );
  });

  it('opens the banner page in the list column beside a detail', () => {
    const openListPage = jest.fn();
    const sideList = { openListPage };
    const banner = makeBanner();
    const { result } = renderHook(() => useToMarketBannerDetail(), {
      wrapper: ({ children }: PropsWithChildren) =>
        createElement(
          MarketSideListContext.Provider,
          { value: sideList },
          children,
        ),
    });

    act(() => {
      result.current(banner);
    });

    expect(openListPage).toHaveBeenCalledWith(
      expect.objectContaining({ tokenListId: banner.tokenListId }),
    );
    expect(mockNavigationPush).not.toHaveBeenCalled();
  });
});
