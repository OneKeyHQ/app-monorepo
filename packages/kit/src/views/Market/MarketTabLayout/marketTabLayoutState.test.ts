import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import {
  arrangeMarketColumns,
  closeMarketDetail,
  closeMarketListPage,
  getMarketDetailScreenOptions,
  highlightRowOpenedByTab,
  isMarketDetailBesideList,
  isOpenOverMarketList,
  marketSelectedRowKeyStore,
  openMarketListPage,
} from './marketTabLayoutState';

import type { IMarketListPageParams } from './marketTabLayoutState';

let mockIsTwoColumn = true;
jest.mock('@onekeyhq/components', () => ({
  getIsInPageTwoColumn: () => mockIsTwoColumn,
}));

describe('isMarketDetailBesideList', () => {
  it.each([
    ETabMarketRoutes.MarketDetailV2,
    ETabMarketRoutes.MarketStockDetail,
    ETabMarketRoutes.MarketNativeDetail,
  ])('puts the list beside %s', (detailRoute) => {
    const { TabMarket, MarketBannerDetail } = ETabMarketRoutes;
    [
      [TabMarket, detailRoute],
      [TabMarket, MarketBannerDetail, detailRoute],
      [TabMarket, ETabMarketRoutes.MarketDetailV2, detailRoute],
      // Opened from another tab before the market home.
      [detailRoute],
      [ETabMarketRoutes.MarketDetailV2, detailRoute],
    ].forEach((routeNames) => {
      expect(isMarketDetailBesideList(routeNames, true)).toBe(true);
      expect(isMarketDetailBesideList(routeNames, false)).toBe(false);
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
    expect(isMarketDetailBesideList(routeNames, true)).toBe(false);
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
    mockIsTwoColumn = true;
    expect(
      getMarketDetailScreenOptions({
        route: detail,
        navigation: { getState: () => ({ routes }) },
      }),
    ).toEqual({ animation: 'none' });
  });

  it('keeps the push slide in one column', () => {
    mockIsTwoColumn = false;
    expect(
      getMarketDetailScreenOptions({
        route: detail,
        navigation: { getState: () => ({ routes: [home, detail] }) },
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
    expect(isOpenOverMarketList(routes.map(({ name }) => name))).toBe(expected);
  });
});

describe('arrangeMarketColumns', () => {
  const apple = { key: 'apple', name: ETabMarketRoutes.MarketStockDetail };
  const btc = { key: 'btc', name: ETabMarketRoutes.MarketDetailV2 };

  it('drops the detail a newer one was opened over', () => {
    expect(arrangeMarketColumns([home, apple, btc], true)).toEqual([home, btc]);
    expect(arrangeMarketColumns([apple, btc], true)).toEqual([btc]);
  });

  it('keeps a detail under another one when they are shown one at a time', () => {
    expect(arrangeMarketColumns([home, apple, btc], false)).toBeUndefined();
  });

  // Another tab that leads to the market home puts one on top of the stack.
  it.each([
    { stack: 'a detail', routes: [home, apple] },
    { stack: 'a topic page', routes: [home, banner] },
    { stack: 'the home itself', routes: [home] },
  ])('keeps only the market home opened over $stack', ({ routes }) => {
    const opened = { ...home, key: 'opened' };
    [true, false].forEach((isTwoColumn) => {
      expect(arrangeMarketColumns([...routes, opened], isTwoColumn)).toEqual([
        opened,
      ]);
      expect(
        arrangeMarketColumns([...routes, opened, btc], isTwoColumn),
      ).toEqual([opened, btc]);
    });
  });

  it('drops the detail when a link opens a topic page over it', () => {
    expect(arrangeMarketColumns([home, btc, banner], true)).toEqual([
      home,
      banner,
    ]);
    expect(arrangeMarketColumns([btc, banner], true)).toEqual([banner]);
  });

  it.each([
    { stack: 'one detail', routes: [home, apple] },
    { stack: 'only a detail', routes: [apple] },
    { stack: 'a detail over a topic page', routes: [home, banner, apple] },
    { stack: 'no detail', routes: [home, banner] },
  ])('leaves a stack with $stack alone', ({ routes }) => {
    expect(arrangeMarketColumns(routes, true)).toBeUndefined();
  });

  it('stays out of a stack with another kind of page', () => {
    const legacy = { key: 'legacy', name: ETabMarketRoutes.MarketDetail };
    expect(
      arrangeMarketColumns([home, apple, btc, legacy], true),
    ).toBeUndefined();
  });
});

describe('topic pages in the left column', () => {
  const params: IMarketListPageParams = {
    tokenListId: 'robinhood',
    title: 'Robinhood',
  };
  const topic = { name: ETabMarketRoutes.MarketBannerDetail, params };

  it('opens below the detail, which is on top until it has slid out', () => {
    const opened = openMarketListPage([home, detail], params);
    expect(opened).toEqual([home, topic, detail]);
    expect(closeMarketDetail(opened ?? [])).toEqual([home, topic]);
  });

  it('opens once for a second tap on the same card', () => {
    const opened = openMarketListPage([home, detail], params);
    expect(openMarketListPage(opened ?? [], params)).toBeUndefined();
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

  it('leaves the stack alone once the page is gone from it', () => {
    expect(closeMarketListPage([home, detail], banner.key)).toEqual([
      home,
      detail,
    ]);
  });

  it('leads to the market home when that was never shown', () => {
    expect(closeMarketListPage([banner], banner.key)).toEqual([
      { name: ETabMarketRoutes.TabMarket },
    ]);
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
