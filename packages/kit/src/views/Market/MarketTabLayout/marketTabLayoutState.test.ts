import { act, renderHook } from '@testing-library/react-native';

import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import {
  getMarketTwoColumnLayout,
  marketSelectedRowKeyStore,
} from './marketTabLayoutState';

const base = {
  isTwoColumn: true,
  routeNames: [ETabMarketRoutes.TabMarket, ETabMarketRoutes.MarketDetailV2],
  index: 1,
  isFullscreen: false,
  isChartFullscreen: false,
  isPushSettled: true,
};

describe('getMarketTwoColumnLayout', () => {
  it('shows the list beside a token detail opened from the market home', () => {
    expect(getMarketTwoColumnLayout(base)).toEqual({
      isTwoColumnDetail: true,
      showList: true,
    });
  });

  it('keeps the market home on its own', () => {
    expect(
      getMarketTwoColumnLayout({
        ...base,
        routeNames: [ETabMarketRoutes.TabMarket],
        index: 0,
      }),
    ).toEqual({ isTwoColumnDetail: false, showList: false });
  });

  it('keeps a detail opened from a banner page full width', () => {
    expect(
      getMarketTwoColumnLayout({
        ...base,
        routeNames: [
          ETabMarketRoutes.TabMarket,
          ETabMarketRoutes.MarketBannerDetail,
          ETabMarketRoutes.MarketDetailV2,
        ],
        index: 2,
      }).isTwoColumnDetail,
    ).toBe(false);
  });

  it('keeps a second stacked detail full width', () => {
    expect(
      getMarketTwoColumnLayout({
        ...base,
        routeNames: [
          ETabMarketRoutes.TabMarket,
          ETabMarketRoutes.MarketDetailV2,
          ETabMarketRoutes.MarketDetailV2,
        ],
        index: 2,
      }).isTwoColumnDetail,
    ).toBe(false);
  });

  it.each([
    ETabMarketRoutes.MarketStockDetail,
    ETabMarketRoutes.MarketNativeDetail,
  ])('shows the list beside %s', (detailRoute) => {
    expect(
      getMarketTwoColumnLayout({
        ...base,
        routeNames: [ETabMarketRoutes.TabMarket, detailRoute],
      }),
    ).toEqual({ isTwoColumnDetail: true, showList: true });
  });

  it('hides the list while the detail is full screen', () => {
    expect(getMarketTwoColumnLayout({ ...base, isFullscreen: true })).toEqual({
      isTwoColumnDetail: true,
      showList: false,
    });
  });

  it('hides the list while the chart is full screen', () => {
    expect(
      getMarketTwoColumnLayout({ ...base, isChartFullscreen: true }).showList,
    ).toBe(false);
  });

  it('waits for the push from the wide table to finish', () => {
    expect(getMarketTwoColumnLayout({ ...base, isPushSettled: false })).toEqual(
      { isTwoColumnDetail: true, showList: false },
    );
  });

  it('uses one column outside the two-column window', () => {
    expect(getMarketTwoColumnLayout({ ...base, isTwoColumn: false })).toEqual({
      isTwoColumnDetail: false,
      showList: false,
    });
  });
});

describe('marketSelectedRowKeyStore', () => {
  afterEach(() => {
    act(() => marketSelectedRowKeyStore.set(undefined));
  });

  it('re-renders readers when the selected row changes', () => {
    const { result } = renderHook(() => marketSelectedRowKeyStore.useKey());
    expect(result.current).toBeUndefined();
    act(() => marketSelectedRowKeyStore.set('evm--1_0xabc'));
    expect(result.current).toBe('evm--1_0xabc');
    act(() => marketSelectedRowKeyStore.set(undefined));
    expect(result.current).toBeUndefined();
  });
});
