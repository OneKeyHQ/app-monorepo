import { act, renderHook } from '@testing-library/react-native';

import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import {
  arrangeMarketColumns,
  closeMarketDetail,
  closeMarketListPage,
  getMarketDetailScreenOptions,
  getMarketSideListWidth,
  getMarketTwoColumnLayout,
  highlightRowOpenedByTab,
  isLeavingMarketColumns,
  isMarketListReplaced,
  isOpenOverMarketList,
  marketSelectedRowKeyStore,
  openMarketListPage,
} from './marketTabLayoutState';

import type { IMarketListPage } from './marketTabLayoutState';

const base = {
  isTwoColumn: true,
  routeNames: [ETabMarketRoutes.TabMarket, ETabMarketRoutes.MarketDetailV2],
  index: 1,
  isFullscreen: false,
  isChartFullscreen: false,
};

describe('getMarketTwoColumnLayout', () => {
  it.each([
    ETabMarketRoutes.MarketDetailV2,
    ETabMarketRoutes.MarketStockDetail,
    ETabMarketRoutes.MarketNativeDetail,
  ])('shows the list beside %s', (detailRoute) => {
    const shown = { isTwoColumnDetail: true, showList: true };
    const { TabMarket, MarketBannerDetail } = ETabMarketRoutes;
    [
      [TabMarket, detailRoute],
      [TabMarket, MarketBannerDetail, detailRoute],
      [TabMarket, ETabMarketRoutes.MarketDetailV2, detailRoute],
      // Opened from another tab before the market home.
      [detailRoute],
      [ETabMarketRoutes.MarketDetailV2, detailRoute],
    ].forEach((routeNames) => {
      expect(
        getMarketTwoColumnLayout({
          ...base,
          routeNames,
          index: routeNames.length - 1,
        }),
      ).toEqual(shown);
    });
  });

  it.each([
    { page: 'the market home', routeNames: [ETabMarketRoutes.TabMarket] },
    {
      page: 'a topic page',
      routeNames: [
        ETabMarketRoutes.TabMarket,
        ETabMarketRoutes.MarketBannerDetail,
      ],
    },
    {
      page: 'a page that is neither a list nor a detail',
      routeNames: [ETabMarketRoutes.TabMarket, ETabMarketRoutes.MarketDetail],
    },
  ])('keeps $page on its own', ({ routeNames }) => {
    expect(
      getMarketTwoColumnLayout({
        ...base,
        routeNames,
        index: routeNames.length - 1,
      }),
    ).toEqual({ isTwoColumnDetail: false, showList: false });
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

  it('uses one column outside the two-column window', () => {
    expect(getMarketTwoColumnLayout({ ...base, isTwoColumn: false })).toEqual({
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
    { from: 'a topic page', routes: [home, banner, detail] },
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

  it('keeps the push slide in one column', () => {
    expect(
      getMarketDetailScreenOptions({
        isTwoColumn: false,
        routes: [home, detail],
        routeKey: detail.key,
      }),
    ).toEqual({});
  });
});

describe('isOpenOverMarketList', () => {
  it.each([
    { page: 'a detail', routes: [home, detail], expected: true },
    {
      page: 'a detail over a topic page',
      routes: [home, banner, detail],
      expected: true,
    },
    {
      page: 'a detail opened from another tab',
      routes: [detail],
      expected: true,
    },
    {
      page: 'a detail over another detail',
      routes: [home, other, detail],
      expected: false,
    },
    { page: 'the home itself', routes: [home], expected: false },
    { page: 'a topic page', routes: [home, banner], expected: false },
  ])('is $expected for $page', ({ routes, expected }) => {
    expect(
      isOpenOverMarketList(
        routes.map(({ name }) => name),
        routes.length - 1,
      ),
    ).toBe(expected);
  });
});

describe('isLeavingMarketColumns', () => {
  const shownHome = { ...home, isTwoColumnDetail: false };
  const shownDetail = { ...detail, isTwoColumnDetail: true };

  it.each([
    { list: 'the home', next: shownHome },
    { list: 'a topic page', next: { ...banner, isTwoColumnDetail: false } },
  ])('hides the closed detail until $list has taken its place', ({ next }) => {
    expect(isLeavingMarketColumns(shownDetail, next)).toBe(true);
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
});

describe('arrangeMarketColumns', () => {
  const apple = { key: 'apple', name: ETabMarketRoutes.MarketStockDetail };
  const btc = { key: 'btc', name: ETabMarketRoutes.MarketDetailV2 };

  it('drops the detail a newer one was opened over', () => {
    expect(arrangeMarketColumns([home, apple, btc])).toEqual([home, btc]);
    expect(arrangeMarketColumns([apple, btc])).toEqual([btc]);
  });

  it('drops the detail when a link opens a topic page over it', () => {
    expect(arrangeMarketColumns([home, btc, banner])).toEqual([home, banner]);
    expect(arrangeMarketColumns([btc, banner])).toEqual([banner]);
  });

  it.each([
    { stack: 'one detail', routes: [home, apple] },
    { stack: 'only a detail', routes: [apple] },
    { stack: 'a detail over a topic page', routes: [home, banner, apple] },
    { stack: 'no detail', routes: [home, banner] },
  ])('leaves a stack with $stack alone', ({ routes }) => {
    expect(arrangeMarketColumns(routes)).toBeUndefined();
  });

  it('stays out of a stack with another kind of page', () => {
    const legacy = { key: 'legacy', name: ETabMarketRoutes.MarketDetail };
    expect(arrangeMarketColumns([home, apple, btc, legacy])).toBeUndefined();
  });
});

describe('topic pages in the left column', () => {
  const topic: IMarketListPage = {
    name: ETabMarketRoutes.MarketBannerDetail,
    params: { tokenListId: 'robinhood', title: 'Robinhood' },
  };

  it('opens below the detail, which is on top until it has slid out', () => {
    const opened = openMarketListPage([home, detail], topic);
    expect(opened).toEqual([home, topic, detail]);
    expect(closeMarketDetail(opened ?? [])).toEqual([home, topic]);
  });

  it('opens once for a second tap on the same card', () => {
    const opened = openMarketListPage([home, detail], topic);
    expect(openMarketListPage(opened ?? [], topic)).toBeUndefined();
  });

  it('takes the detail beside it along when it closes', () => {
    expect(closeMarketListPage([home, banner, detail], banner.key)).toEqual([
      home,
    ]);
    expect(closeMarketListPage([home, banner], banner.key)).toEqual([home]);
  });

  it('leads to the topic page below it', () => {
    const front = { ...banner, key: 'front' };
    expect(
      closeMarketListPage([home, banner, front, detail], front.key),
    ).toEqual([home, banner]);
  });

  it('leads to the market home when that was never shown', () => {
    expect(closeMarketListPage([banner], banner.key)).toEqual([
      { name: ETabMarketRoutes.TabMarket },
    ]);
  });
});

describe('isMarketListReplaced', () => {
  const beside = { detailKey: detail.key, listPageKey: undefined };

  it('is true when a topic page opens beside the detail', () => {
    expect(
      isMarketListReplaced(beside, { ...beside, listPageKey: banner.key }),
    ).toBe(true);
  });

  it.each([
    { name: 'nothing changed', next: beside },
    {
      name: 'another detail opened beside the same list',
      next: { ...beside, detailKey: other.key },
    },
    {
      name: 'no detail is open',
      next: { detailKey: undefined, listPageKey: banner.key },
    },
  ])('is false when $name', ({ next }) => {
    expect(isMarketListReplaced(beside, next)).toBe(false);
  });

  it('is false for a detail opened from a topic page', () => {
    const topicOnly = { detailKey: undefined, listPageKey: banner.key };
    expect(
      isMarketListReplaced(topicOnly, { ...topicOnly, detailKey: detail.key }),
    ).toBe(false);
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
