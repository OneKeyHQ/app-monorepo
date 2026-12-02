import { EUniversalSearchType } from '@onekeyhq/shared/types/search';

import {
  UNIVERSAL_SEARCH_ALL_TAB_INDEX,
  getUniversalSearchTabIndex,
  prioritizeMarketFocusedSections,
  resolveUniversalSearchInitialTabName,
  shouldPrioritizeMarketSearchSections,
} from './universalSearchTabs';

describe('getUniversalSearchTabIndex', () => {
  it('places Stocks before Market and Perp', () => {
    expect(
      getUniversalSearchTabIndex(EUniversalSearchType.MarketStock, {
        isWebDappMode: false,
      }),
    ).toBe(2);
    expect(
      getUniversalSearchTabIndex(EUniversalSearchType.V2MarketToken, {
        isWebDappMode: false,
      }),
    ).toBe(3);
    expect(
      getUniversalSearchTabIndex(EUniversalSearchType.Perp, {
        isWebDappMode: false,
      }),
    ).toBe(4);
  });
});

it.each([false, true])(
  'has no reserved watchlist gap in tab ordering (web dapp=%s)',
  (isWebDappMode) => {
    const types = [
      EUniversalSearchType.MarketStock,
      EUniversalSearchType.V2MarketToken,
      EUniversalSearchType.Perp,
      ...(!isWebDappMode ? [EUniversalSearchType.AccountAssets] : []),
      EUniversalSearchType.Dapp,
      EUniversalSearchType.Settings,
      EUniversalSearchType.HelpCenter,
    ];
    expect(
      types.map((type) => getUniversalSearchTabIndex(type, { isWebDappMode })),
    ).toEqual(isWebDappMode ? [2, 3, 4, 5, 6, 7] : [2, 3, 4, 5, 6, 7, 8]);
  },
);

it.each([false, true])(
  'puts customer support in All ahead of every tab (web dapp=%s)',
  (isWebDappMode) => {
    const supportTabIndex = getUniversalSearchTabIndex(
      EUniversalSearchType.CustomerSupport,
      { isWebDappMode },
    );
    expect(supportTabIndex).toBe(UNIVERSAL_SEARCH_ALL_TAB_INDEX);
    for (const type of [
      EUniversalSearchType.Address,
      EUniversalSearchType.MarketStock,
      EUniversalSearchType.V2MarketToken,
      EUniversalSearchType.Perp,
      EUniversalSearchType.Dapp,
      EUniversalSearchType.Settings,
      EUniversalSearchType.HelpCenter,
    ]) {
      expect(
        getUniversalSearchTabIndex(type, { isWebDappMode }),
      ).toBeGreaterThan(supportTabIndex);
    }
  },
);

describe('shouldPrioritizeMarketSearchSections', () => {
  it('is true on the Market route', () => {
    expect(
      shouldPrioritizeMarketSearchSections({
        isFocusInMarketRoute: true,
      }),
    ).toBe(true);
  });

  it('is true when opened from the market search preset', () => {
    expect(
      shouldPrioritizeMarketSearchSections({
        isFocusInMarketRoute: false,
        initialTab: 'market',
      }),
    ).toBe(true);
  });

  it('is false for Discovery-only search without the market preset', () => {
    expect(
      shouldPrioritizeMarketSearchSections({
        isFocusInMarketRoute: false,
      }),
    ).toBe(false);
  });
});

describe('resolveUniversalSearchInitialTabName', () => {
  it('opens All for the market preset so Stocks is not filtered out', () => {
    expect(
      resolveUniversalSearchInitialTabName({
        initialTab: 'market',
        allTabTitle: 'All',
        dappTabTitle: 'DApps',
      }),
    ).toBe('All');
  });

  it('still opens DApps for the dapp preset', () => {
    expect(
      resolveUniversalSearchInitialTabName({
        initialTab: 'dapp',
        allTabTitle: 'All',
        dappTabTitle: 'DApps',
      }),
    ).toBe('DApps');
  });
});

describe('prioritizeMarketFocusedSections', () => {
  it('lifts Stocks, Market, then Perp when Market is focused', () => {
    const sections = [
      { tabIndex: 1, title: 'Wallets' },
      { tabIndex: 2, title: 'Stocks' },
      { tabIndex: 3, title: 'Market' },
      { tabIndex: 4, title: 'Perp' },
    ];

    expect(
      prioritizeMarketFocusedSections(sections, {
        stocks: 2,
        market: 3,
        perp: 4,
      }).map((section) => section.title),
    ).toEqual(['Stocks', 'Market', 'Perp', 'Wallets']);
  });

  it('keeps customer support ahead of the lifted market sections', () => {
    const sections = [
      { tabIndex: 0, title: 'Support' },
      { tabIndex: 1, title: 'Wallets' },
      { tabIndex: 3, title: 'Market' },
      { tabIndex: 4, title: 'Perp' },
    ];

    expect(
      prioritizeMarketFocusedSections(sections, {
        stocks: 2,
        market: 3,
        perp: 4,
      }).map((section) => section.title),
    ).toEqual(['Support', 'Market', 'Perp', 'Wallets']);
  });

  it('keeps the original order when neither Stocks nor Market is present', () => {
    const sections = [
      { tabIndex: 1, title: 'Wallets' },
      { tabIndex: 4, title: 'Perp' },
    ];

    expect(
      prioritizeMarketFocusedSections(sections, {
        stocks: 2,
        market: 3,
        perp: 4,
      }),
    ).toEqual(sections);
  });
});
