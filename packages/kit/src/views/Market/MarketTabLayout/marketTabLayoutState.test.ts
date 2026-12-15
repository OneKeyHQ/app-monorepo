import { act, renderHook } from '@testing-library/react-native';

import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import {
  getMarketCoveringScreenOptions,
  getMarketDetailScreenOptions,
  getMarketSideListWidth,
  getMarketTwoColumnLayout,
  highlightRowOpenedByTab,
  isLeavingMarketColumns,
  isOpenOverMarketHome,
  keepTopDetailOnly,
  marketCoveredDetailStore,
  marketSelectedRowKeyStore,
} from './marketTabLayoutState';

const base = {
  isTwoColumn: true,
  routeNames: [ETabMarketRoutes.TabMarket, ETabMarketRoutes.MarketDetailV2],
  index: 1,
  isFullscreen: false,
  isChartFullscreen: false,
};

describe('getMarketTwoColumnLayout', () => {
  it('shows the list beside a token detail opened from the market home', () => {
    expect(getMarketTwoColumnLayout(base)).toEqual({
      detailIndex: 1,
      isTwoColumnDetail: true,
      showList: true,
    });
  });

  it.each([
    ETabMarketRoutes.MarketDetailV2,
    ETabMarketRoutes.MarketStockDetail,
    ETabMarketRoutes.MarketNativeDetail,
  ])(
    'shows the list beside %s opened from another tab before the market home',
    (detailRoute) => {
      expect(
        getMarketTwoColumnLayout({
          ...base,
          routeNames: [detailRoute],
          index: 0,
        }),
      ).toEqual({ detailIndex: 0, isTwoColumnDetail: true, showList: true });
    },
  );

  it('shows the list beside a detail opened over that first detail', () => {
    expect(
      getMarketTwoColumnLayout({
        ...base,
        routeNames: [
          ETabMarketRoutes.MarketDetailV2,
          ETabMarketRoutes.MarketDetailV2,
        ],
        index: 1,
      }).isTwoColumnDetail,
    ).toBe(true);
  });

  it('keeps the market home on its own', () => {
    expect(
      getMarketTwoColumnLayout({
        ...base,
        routeNames: [ETabMarketRoutes.TabMarket],
        index: 0,
      }),
    ).toEqual({ detailIndex: -1, isTwoColumnDetail: false, showList: false });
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

  it('shows the list beside a detail opened over another detail', () => {
    expect(
      getMarketTwoColumnLayout({
        ...base,
        routeNames: [
          ETabMarketRoutes.TabMarket,
          ETabMarketRoutes.MarketDetailV2,
          ETabMarketRoutes.MarketStockDetail,
        ],
        index: 2,
      }),
    ).toEqual({ detailIndex: 2, isTwoColumnDetail: true, showList: true });
  });

  it('keeps a detail full width once a banner page sits below it', () => {
    expect(
      getMarketTwoColumnLayout({
        ...base,
        routeNames: [
          ETabMarketRoutes.TabMarket,
          ETabMarketRoutes.MarketDetailV2,
          ETabMarketRoutes.MarketBannerDetail,
          ETabMarketRoutes.MarketDetailV2,
        ],
        index: 3,
      }).isTwoColumnDetail,
    ).toBe(false);
  });

  it.each([
    { above: 'a banner page', index: 2 },
    { above: 'a detail opened from that page', index: 3 },
  ])('keeps the columns ready below $above', ({ index }) => {
    expect(
      getMarketTwoColumnLayout({
        ...base,
        routeNames: [
          ETabMarketRoutes.TabMarket,
          ETabMarketRoutes.MarketDetailV2,
          ETabMarketRoutes.MarketBannerDetail,
          ETabMarketRoutes.MarketDetailV2,
        ],
        index,
      }),
    ).toEqual({ detailIndex: 1, isTwoColumnDetail: false, showList: false });
  });

  it('has no columns below a banner page opened from the market home', () => {
    expect(
      getMarketTwoColumnLayout({
        ...base,
        routeNames: [
          ETabMarketRoutes.TabMarket,
          ETabMarketRoutes.MarketBannerDetail,
        ],
      }).detailIndex,
    ).toBe(-1);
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
    ).toEqual({ detailIndex: 1, isTwoColumnDetail: true, showList: true });
  });

  it('hides the list while the detail is full screen', () => {
    expect(getMarketTwoColumnLayout({ ...base, isFullscreen: true })).toEqual({
      detailIndex: 1,
      isTwoColumnDetail: true,
      showList: false,
    });
  });

  it('hides the list while the chart is full screen', () => {
    expect(
      getMarketTwoColumnLayout({ ...base, isChartFullscreen: true }).showList,
    ).toBe(false);
  });

  it('uses one column outside the two-column window', () => {
    expect(getMarketTwoColumnLayout({ ...base, isTwoColumn: false })).toEqual({
      detailIndex: -1,
      isTwoColumnDetail: false,
      showList: false,
    });
  });
});

const home = { key: 'home', name: ETabMarketRoutes.TabMarket };
const detail = { key: 'detail', name: ETabMarketRoutes.MarketDetailV2 };
const other = { key: 'other', name: ETabMarketRoutes.MarketDetailV2 };
const banner = { key: 'banner', name: ETabMarketRoutes.MarketBannerDetail };

describe('getMarketDetailScreenOptions', () => {
  it.each([
    { from: 'the market home', routes: [home, detail] },
    { from: 'another tab', routes: [detail] },
    { from: 'another detail', routes: [home, other, detail] },
  ])('leaves the motion to the columns from $from', ({ routes }) => {
    expect(
      getMarketDetailScreenOptions({
        isTwoColumn: true,
        routes,
        routeKey: detail.key,
      }),
    ).toEqual({ animation: 'none' });
  });

  it.each([
    { from: 'the home in one column', isTwoColumn: false, routes: [home] },
    { from: 'a banner page', isTwoColumn: true, routes: [home, banner] },
    {
      from: 'a banner page above the two columns',
      isTwoColumn: true,
      routes: [home, other, banner],
    },
  ])('keeps the push slide from $from', ({ isTwoColumn, routes }) => {
    expect(
      getMarketDetailScreenOptions({
        isTwoColumn,
        routes: [...routes, detail],
        routeKey: detail.key,
      }),
    ).toEqual({});
  });

  it('keeps the page above on screen until the detail below it is laid out', () => {
    marketCoveredDetailStore.set(detail.key);
    const getOptions = (routeKey: string, isTwoColumn = true) =>
      getMarketDetailScreenOptions({
        isTwoColumn,
        routes: [home, { ...detail, key: routeKey }],
        routeKey,
      });
    expect(getOptions(detail.key)).toEqual({
      animation: 'none',
      contentReady: false,
    });
    expect(getOptions(other.key)).toEqual({ animation: 'none' });
    expect(getOptions(detail.key, false)).toEqual({});
    marketCoveredDetailStore.set(undefined);
    expect(getOptions(detail.key)).toEqual({ animation: 'none' });
  });
});

describe('getMarketCoveringScreenOptions', () => {
  it('holds the two columns on screen until the page above them shows', () => {
    expect(
      getMarketCoveringScreenOptions({
        isTwoColumn: true,
        routes: [home, detail, banner],
        routeKey: banner.key,
      }),
    ).toEqual({ animation: 'none', contentReady: false });
  });

  it.each([
    { from: 'the market home', isTwoColumn: true, routes: [home, banner] },
    {
      from: 'a one-column detail',
      isTwoColumn: false,
      routes: [home, detail, banner],
    },
  ])('keeps the push slide from $from', ({ isTwoColumn, routes }) => {
    expect(
      getMarketCoveringScreenOptions({
        isTwoColumn,
        routes,
        routeKey: banner.key,
      }),
    ).toEqual({});
  });
});

describe('isOpenOverMarketHome', () => {
  it.each([
    { page: 'a detail', routes: [home, detail] },
    { page: 'a topic page', routes: [home, banner] },
    { page: 'a detail opened from another tab', routes: [detail] },
  ])('goes back to the home from $page', ({ routes }) => {
    expect(
      isOpenOverMarketHome(
        routes.map(({ name }) => name),
        routes.length - 1,
      ),
    ).toBe(true);
  });

  it.each([
    { page: 'the home itself', routes: [home] },
    { page: 'a detail over a topic page', routes: [home, banner, detail] },
    { page: 'a topic page over a detail', routes: [home, detail, banner] },
  ])('does not go back to the home from $page', ({ routes }) => {
    expect(
      isOpenOverMarketHome(
        routes.map(({ name }) => name),
        routes.length - 1,
      ),
    ).toBe(false);
  });
});

describe('isLeavingMarketColumns', () => {
  const shownHome = { ...home, isTwoColumnDetail: false };
  const shownDetail = { ...detail, isTwoColumnDetail: true };

  it('hides the closed detail until the home has taken its place', () => {
    expect(isLeavingMarketColumns(shownDetail, shownHome)).toBe(true);
  });

  it('shows a detail that slides in beside the list', () => {
    expect(isLeavingMarketColumns(shownHome, shownDetail)).toBe(false);
  });

  it('keeps the slide of a one-column detail back to the home', () => {
    expect(
      isLeavingMarketColumns(
        { ...shownDetail, isTwoColumnDetail: false },
        shownHome,
      ),
    ).toBe(false);
  });

  it('keeps the detail below a banner page on screen', () => {
    expect(
      isLeavingMarketColumns(shownDetail, {
        ...banner,
        isTwoColumnDetail: false,
      }),
    ).toBe(false);
  });
});

describe('keepTopDetailOnly', () => {
  const apple = { key: 'apple', name: ETabMarketRoutes.MarketStockDetail };
  const btc = { key: 'btc', name: ETabMarketRoutes.MarketDetailV2 };

  it('drops the detail a newer one was opened over', () => {
    expect(keepTopDetailOnly([home, apple, btc], 2)).toEqual([home, btc]);
  });

  it('drops every older detail when the market home was never shown', () => {
    const eth = { key: 'eth', name: ETabMarketRoutes.MarketNativeDetail };
    expect(keepTopDetailOnly([eth, apple, btc], 2)).toEqual([btc]);
  });

  it('leaves a single detail alone', () => {
    expect(keepTopDetailOnly([home, apple], 1)).toBeUndefined();
    expect(keepTopDetailOnly([apple], 0)).toBeUndefined();
  });
});

describe('getMarketSideListWidth', () => {
  it('gives the list half the window', () => {
    expect(getMarketSideListWidth(1158)).toBe(579);
    expect(getMarketSideListWidth(1376)).toBe(688);
  });

  it('rounds an odd width down', () => {
    expect(getMarketSideListWidth(1025)).toBe(512);
  });
});

describe('highlightRowOpenedByTab', () => {
  afterEach(() => marketSelectedRowKeyStore.set(undefined));

  const openStock = {
    screen: ETabMarketRoutes.MarketStockDetail,
    params: { stockId: 'AAPL' },
  };

  it('highlights the stock a search or the wide table opened', () => {
    highlightRowOpenedByTab(openStock);
    expect(marketSelectedRowKeyStore.get()).toBe('AAPL');
  });

  it('keeps the highlight once the navigator has used up the params', () => {
    highlightRowOpenedByTab(openStock);
    highlightRowOpenedByTab(undefined);
    expect(marketSelectedRowKeyStore.get()).toBe('AAPL');
  });

  it('clears the old row when a token is opened from outside the list', () => {
    marketSelectedRowKeyStore.set('AAPL');
    highlightRowOpenedByTab({
      screen: ETabMarketRoutes.MarketDetailV2,
      params: { tokenAddress: '0xabc', network: 'eth' },
    });
    expect(marketSelectedRowKeyStore.get()).toBeUndefined();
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
