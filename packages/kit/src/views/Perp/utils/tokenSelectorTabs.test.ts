import {
  buildPerpTokenSelectorCategoryTabs,
  buildPerpTokenSelectorTabs,
  buildPrimaryTabs,
  buildSimplePerpMarketTabs,
  capturePerpTokenSelectorFrozenSort,
  comparePerpTokenSelectorSortValues,
  filterPerpTokenSelectorSpotItemsBySearch,
  filterPerpTokenSelectorSpotItemsByVolume,
  getNextPerpTokenSelectorActiveTabConfig,
  getNextPerpTokenSelectorSortConfig,
  getPerpTokenSelectorDynamicTabItems,
  getPerpTokenSelectorFallbackTabId,
  getPerpTokenSelectorHotTab,
  getPerpTokenSelectorPrimaryTabId,
  getPerpTokenSelectorSortAssetCtxsByDex,
  getSpotTokenSelectorVolume24h,
  isPerpTokenSelectorAllTab,
  isPerpTokenSelectorDynamicTabUserSort,
  isPerpTokenSelectorFavoritesTab,
  isPerpTokenSelectorFavoritesTabUserSort,
  isPerpTokenSelectorHotTab,
  isPerpTokenSelectorPerpsTab,
  isPerpTokenSelectorPrimaryTab,
  isPerpTokenSelectorSortFieldActive,
  isPerpTokenSelectorSpotTab,
  shouldRefreshPerpTokenSelectorSortSnapshot,
  sortPerpTokenSelectorItemsByServerOrder,
  sortPerpTokenSelectorItemsBySortValue,
} from './tokenSelectorTabs';

const fixedTabNames = {
  favorites: 'Favorites',
  all: 'All',
  perps: 'PERPS',
  spot: 'Spot',
};

describe('tokenSelectorTabs', () => {
  it('hides empty simple categories and matches available markets by full coin identity', () => {
    const serverTabs = [
      { tabId: 'pre-launch', name: 'Pre-launch', tokens: [] },
      { tabId: 'hot', name: 'Hot', tokens: [' BTC '] },
      { tabId: 'stocks', name: 'Stocks', tokens: ['xyz:SKHX'] },
      { tabId: 'other-dex', name: 'Other dex', tokens: ['abc:SKHX'] },
      { tabId: 'blank', name: 'Blank', tokens: [' '] },
    ];
    const ids = (availableTokenNames?: string[]) =>
      buildSimplePerpMarketTabs({
        serverTabs,
        fixedTabNames,
        availableTokenNames,
      }).map((tab) => tab.tabId);
    expect(ids()).toEqual(['favorites', 'hot', 'perps', 'stocks', 'other-dex']);
    expect(ids(['BTC', 'xyz:SKHX'])).toEqual([
      'favorites',
      'hot',
      'perps',
      'stocks',
    ]);
    expect(ids([])).toEqual(['favorites', 'perps']);
    expect(ids(['abc:SKHX'])).toEqual(['favorites', 'perps', 'other-dex']);
  });

  it('keeps contract categories and falls back from a saved spot tab in simple mode', () => {
    const tabs = buildPerpTokenSelectorTabs({
      fixedTabNames,
      includeSpot: false,
      serverTabs: [
        { tabId: 'spot', name: 'Spot', tokens: ['@1'] },
        { tabId: 'stocks', name: 'Stocks', tokens: ['xyz:SKHX'] },
      ],
    });
    expect(tabs.map((tab) => tab.tabId)).toEqual([
      'favorites',
      'perps',
      'perps',
      'stocks',
    ]);
    expect(getPerpTokenSelectorFallbackTabId(tabs)).toBe('perps');
  });

  it('builds the fixed primary tabs without an all tab', () => {
    expect(buildPrimaryTabs(fixedTabNames)).toEqual([
      { tabId: 'favorites', name: 'Favorites', tokens: [] },
      { tabId: 'perps', name: 'PERPS', tokens: [] },
      { tabId: 'spot', name: 'Spot', tokens: [] },
    ]);
  });

  it('keeps the perps all category before server-configured category tabs', () => {
    const tabs = buildPerpTokenSelectorCategoryTabs({
      serverTabs: [
        { tabId: 'crypto', name: 'Crypto', tokens: ['BTC'] },
        { tabId: 'stocks', name: 'Stocks', tokens: ['AAPL'] },
      ],
      fixedTabNames,
    });

    expect(tabs).toEqual([
      { tabId: 'perps', name: 'All', tokens: [] },
      { tabId: 'crypto', name: 'Crypto', tokens: ['BTC'] },
      { tabId: 'stocks', name: 'Stocks', tokens: ['AAPL'] },
    ]);
  });

  it('keeps primary tabs before perps category tabs for validation', () => {
    const tabs = buildPerpTokenSelectorTabs({
      serverTabs: [
        { tabId: 'crypto', name: 'Crypto', tokens: ['BTC'] },
        { tabId: 'stocks', name: 'Stocks', tokens: ['AAPL'] },
      ],
      fixedTabNames,
    });

    expect(tabs).toEqual([
      { tabId: 'favorites', name: 'Favorites', tokens: [] },
      { tabId: 'perps', name: 'PERPS', tokens: [] },
      { tabId: 'spot', name: 'Spot', tokens: [] },
      { tabId: 'perps', name: 'All', tokens: [] },
      { tabId: 'crypto', name: 'Crypto', tokens: ['BTC'] },
      { tabId: 'stocks', name: 'Stocks', tokens: ['AAPL'] },
    ]);
  });

  it('uses primary and perps all tabs when server config is missing', () => {
    expect(
      buildPerpTokenSelectorTabs({
        serverTabs: [],
        fixedTabNames,
      }),
    ).toEqual([
      { tabId: 'favorites', name: 'Favorites', tokens: [] },
      { tabId: 'perps', name: 'PERPS', tokens: [] },
      { tabId: 'spot', name: 'Spot', tokens: [] },
      { tabId: 'perps', name: 'All', tokens: [] },
    ]);
  });

  it('sanitizes invalid and duplicate server tabs', () => {
    expect(
      buildPerpTokenSelectorTabs({
        serverTabs: [
          {
            tabId: ' perps ',
            name: ' Perps ',
            tokens: undefined as unknown as string[],
          },
          { tabId: 'PERPS', name: 'Duplicate', tokens: [] },
          { tabId: '', name: 'Missing id', tokens: [] },
          { tabId: 'empty-name', name: ' ', tokens: [] },
        ],
        fixedTabNames,
      }),
    ).toEqual([
      { tabId: 'favorites', name: 'Favorites', tokens: [] },
      { tabId: 'perps', name: 'PERPS', tokens: [] },
      { tabId: 'spot', name: 'Spot', tokens: [] },
      { tabId: 'perps', name: 'All', tokens: [] },
    ]);
  });

  it('deduplicates server tabs that collide with fixed semantic tab ids', () => {
    expect(
      buildPerpTokenSelectorTabs({
        serverTabs: [
          { tabId: ' Favorites ', name: 'Favs', tokens: [] },
          { tabId: ' ALL ', name: 'Contracts', tokens: ['BTC'] },
          { tabId: ' Spot ', name: 'Spot Pairs', tokens: [] },
          { tabId: ' Metals ', name: 'Metals', tokens: ['GOLD'] },
        ],
        fixedTabNames,
      }),
    ).toEqual([
      { tabId: 'favorites', name: 'Favorites', tokens: [] },
      { tabId: 'perps', name: 'PERPS', tokens: [] },
      { tabId: 'spot', name: 'Spot', tokens: [] },
      { tabId: 'perps', name: 'All', tokens: [] },
      { tabId: 'Metals', name: 'Metals', tokens: ['GOLD'] },
    ]);
  });

  it('recognizes semantic tab ids independent of server-provided labels', () => {
    expect(isPerpTokenSelectorAllTab(' ALL ')).toBe(true);
    expect(isPerpTokenSelectorPerpsTab('perps')).toBe(true);
    expect(isPerpTokenSelectorFavoritesTab('favorites')).toBe(true);
    expect(isPerpTokenSelectorSpotTab('spot')).toBe(true);
    expect(isPerpTokenSelectorPrimaryTab('favorites')).toBe(true);
    expect(isPerpTokenSelectorPrimaryTab('all')).toBe(false);
  });

  it('finds the server hot tab by id or label', () => {
    expect(
      isPerpTokenSelectorHotTab({
        tabId: ' hot ',
        name: 'Custom',
      }),
    ).toBe(true);
    expect(
      getPerpTokenSelectorHotTab([
        { tabId: 'stocks', name: 'Stocks', tokens: ['AAPL'] },
        { tabId: 'server-1', name: '热门', tokens: ['BTC', 'ETH'] },
      ]),
    ).toEqual({ tabId: 'server-1', name: '热门', tokens: ['BTC', 'ETH'] });
  });

  it('maps legacy and category tab ids back to a primary tab', () => {
    expect(getPerpTokenSelectorPrimaryTabId('favorites')).toBe('favorites');
    expect(getPerpTokenSelectorPrimaryTabId('spot')).toBe('spot');
    expect(getPerpTokenSelectorPrimaryTabId('all')).toBe('perps');
    expect(getPerpTokenSelectorPrimaryTabId('perps')).toBe('perps');
    expect(getPerpTokenSelectorPrimaryTabId('AI')).toBe('perps');
  });

  it('prefers the configured perps tab as invalid-tab fallback', () => {
    expect(
      getPerpTokenSelectorFallbackTabId([
        { tabId: 'favorites', name: 'Favs', tokens: [] },
        { tabId: 'perps', name: 'Perps', tokens: [] },
      ]),
    ).toBe('perps');
    expect(
      getPerpTokenSelectorFallbackTabId([
        { tabId: 'stocks', name: 'Stocks', tokens: ['AAPL'] },
      ]),
    ).toBe('stocks');
  });

  it('keeps missing mixed-column values at the bottom while sorting', () => {
    expect(
      comparePerpTokenSelectorSortValues({
        a: undefined,
        b: 10,
        direction: 'desc',
      }),
    ).toBe(1);
    expect(
      comparePerpTokenSelectorSortValues({
        a: undefined,
        b: 10,
        direction: 'asc',
      }),
    ).toBe(1);
    expect(
      comparePerpTokenSelectorSortValues({
        a: 10,
        b: undefined,
        direction: 'desc',
      }),
    ).toBe(-1);
    expect(
      comparePerpTokenSelectorSortValues({
        a: 5,
        b: 10,
        direction: 'desc',
      }),
    ).toBeGreaterThan(0);
    expect(
      comparePerpTokenSelectorSortValues({
        a: 'BTC',
        b: 'ETH',
        direction: 'asc',
      }),
    ).toBeLessThan(0);
  });

  it('precomputes mixed sort values once per item', () => {
    const items = [
      { id: 'perp-btc', value: undefined },
      { id: 'spot-btc', value: 20 },
      { id: 'spot-eth', value: 10 },
    ];
    const getValue = jest.fn((item: (typeof items)[number]) => item.value);

    expect(
      sortPerpTokenSelectorItemsBySortValue({
        items,
        getValue,
        direction: 'desc',
      }).map((item) => item.id),
    ).toEqual(['spot-btc', 'spot-eth', 'perp-btc']);
    expect(getValue).toHaveBeenCalledTimes(items.length);
  });

  it('keeps dynamic tab items in server token order with stable fallback', () => {
    const items = [
      { id: 'btc', name: 'BTC' },
      { id: 'eth', name: 'ETH' },
      { id: 'sol', name: 'SOL' },
      { id: 'unknown', name: undefined },
    ];

    expect(
      sortPerpTokenSelectorItemsByServerOrder({
        items,
        tokenOrder: ['SOL', 'BTC', 'ETH', 'BTC'],
        getTokenName: (item) => item.name,
      }).map((item) => item.id),
    ).toEqual(['sol', 'btc', 'eth', 'unknown']);
  });

  it('keeps dynamic tab items in server token order instead of sorted-list order', () => {
    const volumeSortedItems = [
      { tokenName: 'BTC', volume24h: 100 },
      { tokenName: 'ETH', volume24h: 80 },
      { tokenName: 'MU', volume24h: 60 },
      { tokenName: 'SOL', volume24h: 40 },
    ];

    expect(
      getPerpTokenSelectorDynamicTabItems({
        items: volumeSortedItems,
        tokens: ['SOL', 'BTC', 'MU'],
      }).map((item) => item.tokenName),
    ).toEqual(['SOL', 'BTC', 'MU']);
  });

  it('searches all perps instead of limiting results to the active category tab', () => {
    const searchFilteredItems = [{ tokenName: 'BTC' }, { tokenName: 'UBTC' }];

    expect(
      getPerpTokenSelectorDynamicTabItems({
        items: searchFilteredItems,
        tokens: ['ETH', 'SOL'],
        filteredQuery: 'btc',
      }).map((item) => item.tokenName),
    ).toEqual(['BTC', 'UBTC']);
  });

  it('keeps category filtering for a whitespace-only filtered query', () => {
    expect(
      getPerpTokenSelectorDynamicTabItems({
        items: [{ tokenName: 'BTC' }, { tokenName: 'ETH' }],
        tokens: ['ETH'],
        filteredQuery: '   ',
      }).map((item) => item.tokenName),
    ).toEqual(['ETH']);
  });

  it('uses sorted-list order for dynamic tab items after a header sort', () => {
    const volumeSortedItems = [
      { tokenName: 'BTC', volume24h: 100 },
      { tokenName: 'ETH', volume24h: 80 },
      { tokenName: 'MU', volume24h: 60 },
      { tokenName: 'SOL', volume24h: 40 },
    ];

    expect(
      getPerpTokenSelectorDynamicTabItems({
        items: volumeSortedItems,
        tokens: ['SOL', 'BTC', 'MU'],
        useSortedItemsOrder: true,
      }).map((item) => item.tokenName),
    ).toEqual(['BTC', 'MU', 'SOL']);
  });

  it('keeps dynamic tab user sort aligned with the sorted volume order', () => {
    const defaultHotTokens = ['ZRO', 'AAVE', 'JUP', 'BTC'];
    const volumeDescItems = [
      { tokenName: 'BTC', volume24h: 3_690_000_000 },
      { tokenName: 'AAVE', volume24h: 52_520_000 },
      { tokenName: 'JUP', volume24h: 11_850_000 },
      { tokenName: 'ZRO', volume24h: 5_950_000 },
    ];

    const result = getPerpTokenSelectorDynamicTabItems({
      items: volumeDescItems,
      tokens: defaultHotTokens,
      useSortedItemsOrder: true,
    });

    expect(result.map((item) => item.tokenName)).toEqual([
      'BTC',
      'AAVE',
      'JUP',
      'ZRO',
    ]);
    expect(result.map((item) => item.volume24h)).toEqual(
      result.map((item) => item.volume24h).toSorted((a, b) => b - a),
    );
  });

  it('does not treat the default dynamic tab order as an active header sort', () => {
    expect(
      isPerpTokenSelectorSortFieldActive({
        activeTab: 'hot',
        field: 'volume24h',
        sortField: 'volume24h',
        sortSource: 'default',
      }),
    ).toBe(false);
    expect(
      isPerpTokenSelectorSortFieldActive({
        activeTab: 'hot',
        field: 'volume24h',
        sortField: 'volume24h',
        sortSource: 'user',
      }),
    ).toBe(false);
    expect(
      isPerpTokenSelectorSortFieldActive({
        activeTab: 'hot',
        field: 'volume24h',
        sortField: 'volume24h',
        sortSource: 'user',
        sortSourceTab: 'hot',
      }),
    ).toBe(true);
    expect(
      isPerpTokenSelectorSortFieldActive({
        activeTab: 'perps',
        field: 'volume24h',
        sortField: 'volume24h',
        sortSource: 'default',
      }),
    ).toBe(true);
  });

  it('keeps the favorites drag order until a header sort is clicked on that tab', () => {
    expect(
      isPerpTokenSelectorFavoritesTabUserSort({
        activeTab: 'favorites',
        sortSource: 'default',
      }),
    ).toBe(false);
    expect(
      isPerpTokenSelectorFavoritesTabUserSort({
        activeTab: 'favorites',
        sortSource: 'user',
        sortSourceTab: 'hot',
      }),
    ).toBe(false);
    expect(
      isPerpTokenSelectorFavoritesTabUserSort({
        activeTab: 'favorites',
        sortSource: 'user',
        sortSourceTab: 'favorites',
      }),
    ).toBe(true);
    expect(
      isPerpTokenSelectorFavoritesTabUserSort({
        activeTab: 'perps',
        sortSource: 'user',
        sortSourceTab: 'perps',
      }),
    ).toBe(false);
    expect(
      isPerpTokenSelectorSortFieldActive({
        activeTab: 'favorites',
        field: 'volume24h',
        sortField: 'volume24h',
        sortSource: 'default',
      }),
    ).toBe(false);
    expect(
      getNextPerpTokenSelectorSortConfig({
        prev: {
          field: 'volume24h',
          direction: 'desc',
          activeTab: 'favorites',
          sortSource: 'default',
          sortSourceTab: undefined,
        },
        field: 'volume24h',
      }),
    ).toEqual({
      field: 'volume24h',
      direction: 'desc',
      activeTab: 'favorites',
      sortSource: 'user',
      sortSourceTab: 'favorites',
    });
  });

  it('scopes dynamic tab user sorting to the clicked tab', () => {
    expect(
      isPerpTokenSelectorDynamicTabUserSort({
        activeTab: 'hot',
        sortSource: 'user',
        sortSourceTab: 'perps',
      }),
    ).toBe(false);
    expect(
      isPerpTokenSelectorDynamicTabUserSort({
        activeTab: 'hot',
        sortSource: 'user',
      }),
    ).toBe(false);
    expect(
      isPerpTokenSelectorDynamicTabUserSort({
        activeTab: 'hot',
        sortSource: 'user',
        sortSourceTab: 'hot',
      }),
    ).toBe(true);
    expect(
      isPerpTokenSelectorDynamicTabUserSort({
        activeTab: 'perps',
        sortSource: 'user',
        sortSourceTab: 'perps',
      }),
    ).toBe(false);
  });

  it('resets user sort source when switching tabs', () => {
    expect(
      getNextPerpTokenSelectorActiveTabConfig({
        prev: {
          field: 'volume24h',
          direction: 'asc',
          activeTab: 'perps',
          sortSource: 'user',
          sortSourceTab: 'perps',
        },
        tab: 'hot',
      }),
    ).toEqual({
      field: 'volume24h',
      direction: 'asc',
      activeTab: 'hot',
      sortSource: 'default',
      sortSourceTab: undefined,
    });
  });

  it('starts user sorting from descending on a dynamic tab default order', () => {
    expect(
      getNextPerpTokenSelectorSortConfig({
        prev: {
          field: 'volume24h',
          direction: 'desc',
          activeTab: 'hot',
          sortSource: 'default',
        },
        field: 'volume24h',
      }),
    ).toEqual({
      field: 'volume24h',
      direction: 'desc',
      activeTab: 'hot',
      sortSource: 'user',
      sortSourceTab: 'hot',
    });
  });

  it('toggles and resets user sorting on dynamic tabs', () => {
    expect(
      getNextPerpTokenSelectorSortConfig({
        prev: {
          field: 'volume24h',
          direction: 'desc',
          activeTab: 'hot',
          sortSource: 'user',
          sortSourceTab: 'hot',
        },
        field: 'volume24h',
      }),
    ).toEqual({
      field: 'volume24h',
      direction: 'asc',
      activeTab: 'hot',
      sortSource: 'user',
      sortSourceTab: 'hot',
    });
    expect(
      getNextPerpTokenSelectorSortConfig({
        prev: {
          field: 'volume24h',
          direction: 'asc',
          activeTab: 'hot',
          sortSource: 'user',
          sortSourceTab: 'hot',
        },
        field: 'volume24h',
      }),
    ).toEqual({
      field: 'volume24h',
      direction: 'desc',
      activeTab: 'hot',
      sortSource: 'default',
      sortSourceTab: undefined,
    });
  });

  it('refreshes the sort snapshot when only sort source changes', () => {
    expect(
      shouldRefreshPerpTokenSelectorSortSnapshot({
        lastSort: {
          field: 'volume24h',
          direction: 'desc',
          sortSource: 'default',
        },
        field: 'volume24h',
        direction: 'desc',
        sortSource: 'user',
        sortSourceTab: 'hot',
        snapshotEmpty: false,
      }),
    ).toBe(true);
  });

  it('always uses snapshot asset ctxs for the full perp list sort', () => {
    const snapshotAssetCtxsByDex = [[{ volume: '8' }]];

    expect(
      getPerpTokenSelectorSortAssetCtxsByDex({
        snapshotAssetCtxsByDex,
      }),
    ).toBe(snapshotAssetCtxsByDex);
  });

  it('only refreshes sort snapshots on sort changes or first data arrival', () => {
    expect(
      shouldRefreshPerpTokenSelectorSortSnapshot({
        lastSort: { field: 'change24hPercent', direction: 'desc' },
        field: 'change24hPercent',
        direction: 'desc',
        snapshotEmpty: false,
      }),
    ).toBe(false);

    expect(
      shouldRefreshPerpTokenSelectorSortSnapshot({
        lastSort: { field: 'change24hPercent', direction: 'desc' },
        field: 'change24hPercent',
        direction: 'asc',
        snapshotEmpty: false,
      }),
    ).toBe(true);

    expect(
      shouldRefreshPerpTokenSelectorSortSnapshot({
        lastSort: { field: 'change24hPercent', direction: 'desc' },
        field: 'change24hPercent',
        direction: 'desc',
        snapshotEmpty: true,
      }),
    ).toBe(true);
  });

  it('keeps all-tab instruments visible when sorting unsupported mixed columns', () => {
    const items = [
      { id: 'perp-btc', type: 'perp', fundingRate: 0.01 },
      { id: 'spot-eth', type: 'spot', marketCap: 300 },
      { id: 'spot-sol', type: 'spot', marketCap: 100 },
      { id: 'perp-doge', type: 'perp', fundingRate: 0.02 },
    ];

    expect(
      sortPerpTokenSelectorItemsBySortValue({
        items,
        getValue: (item) =>
          item.type === 'spot' ? undefined : item.fundingRate,
        direction: 'desc',
      }).map((item) => item.id),
    ).toEqual(['perp-doge', 'perp-btc', 'spot-eth', 'spot-sol']);

    expect(
      sortPerpTokenSelectorItemsBySortValue({
        items,
        getValue: (item) => (item.type === 'perp' ? undefined : item.marketCap),
        direction: 'desc',
      }).map((item) => item.id),
    ).toEqual(['spot-eth', 'spot-sol', 'perp-btc', 'perp-doge']);
  });

  describe('filterPerpTokenSelectorSpotItemsBySearch', () => {
    const spotItems = [
      { id: 'purr', spotUniverse: { baseName: 'PURR', quoteName: 'USDC' } },
      { id: 'hype', spotUniverse: { baseName: 'HYPE', quoteName: 'USDC' } },
      { id: 'perp-btc', spotUniverse: undefined },
    ];

    it('returns items unchanged for an empty query', () => {
      expect(
        filterPerpTokenSelectorSpotItemsBySearch({
          items: spotItems,
          searchQuery: '',
        }),
      ).toBe(spotItems);
      expect(
        filterPerpTokenSelectorSpotItemsBySearch({
          items: spotItems,
          searchQuery: '   ',
        }),
      ).toBe(spotItems);
    });

    it('matches base name case-insensitively and drops non-spot items', () => {
      expect(
        filterPerpTokenSelectorSpotItemsBySearch({
          items: spotItems,
          searchQuery: 'purr',
        }).map((item) => item.id),
      ).toEqual(['purr']);
      expect(
        filterPerpTokenSelectorSpotItemsBySearch({
          items: spotItems,
          searchQuery: 'btc',
        }),
      ).toEqual([]);
    });

    it('matches the pair display name', () => {
      expect(
        filterPerpTokenSelectorSpotItemsBySearch({
          items: spotItems,
          searchQuery: 'hype/usdc',
        }).map((item) => item.id),
      ).toEqual(['hype']);
    });

    it('matches spot items through the same localized aliases as perps', () => {
      expect(
        filterPerpTokenSelectorSpotItemsBySearch({
          items: [
            {
              id: 'spot-btc',
              spotUniverse: { baseName: 'UBTC', quoteName: 'USDC' },
            },
            ...spotItems,
          ],
          searchQuery: '比特币',
          tokenSearchAliases: {
            BTC: { aliases: ['Bitcoin', '比特币'] },
          },
        }).map((item) => item.id),
      ).toEqual(['spot-btc']);
    });
  });

  it.each([
    [{ dayNtlVlm: '1234.5' }, 1234.5],
    [{ dayNtlVlm: 42 }, 42],
    // Mids fill a context with a price only.
    [{ dayNtlVlm: undefined }, 0],
    [{ dayNtlVlm: '' }, 0],
    [undefined, 0],
  ])('reads the 24h volume of the spot context %j', (ctx, expected) => {
    expect(getSpotTokenSelectorVolume24h(ctx)).toBe(expected);
  });

  describe('filterPerpTokenSelectorSpotItemsByVolume', () => {
    const getVolume24h = (item: { volume24h: number }) => item.volume24h;

    it('keeps the pairs trading at least the minimum a day', () => {
      expect(
        filterPerpTokenSelectorSpotItemsByVolume({
          items: [
            { id: 'busy', volume24h: 25_000 },
            { id: 'at-minimum', volume24h: 1000 },
            { id: 'quiet', volume24h: 999.99 },
            { id: 'idle', volume24h: 0 },
          ],
          getVolume24h,
        }).map((item) => item.id),
      ).toEqual(['busy', 'at-minimum']);
    });

    it('keeps every pair while no volume has arrived', () => {
      const items = [
        { id: 'purr', volume24h: 0 },
        { id: 'hype', volume24h: 0 },
      ];
      expect(
        filterPerpTokenSelectorSpotItemsByVolume({ items, getVolume24h }),
      ).toBe(items);
    });

    it('lists nothing once volumes arrive with every pair under the minimum', () => {
      expect(
        filterPerpTokenSelectorSpotItemsByVolume({
          items: [{ id: 'quiet', volume24h: 12 }],
          getVolume24h,
        }),
      ).toEqual([]);
    });
  });
});

describe('frozen sort for the mobile selector adapter', () => {
  it('commits the adapter key together with quotes for same-count reorders', () => {
    const initial = capturePerpTokenSelectorFrozenSort({
      sort: { field: 'markPrice', direction: 'asc' },
      perp: [[1, 2]],
      spot: { A: 1, B: 2 },
    });
    const next = capturePerpTokenSelectorFrozenSort({
      previous: initial,
      sort: { field: 'markPrice', direction: 'desc' },
      perp: [[3, 4]],
      spot: { A: 4, B: 3 },
    });
    expect(next.key).not.toBe(initial.key);
    expect(next.perp).toEqual([[3, 4]]);
    expect(next.spot).toEqual({ A: 4, B: 3 });

    const latest = capturePerpTokenSelectorFrozenSort({
      previous: next,
      sort: {
        field: 'markPrice',
        direction: 'asc',
        sortSource: 'user',
        sortSourceTab: 'favorites',
      },
      perp: [[5, 6]],
      spot: { A: 6, B: 5 },
    });
    expect(latest.key).not.toBe(next.key);
    expect(latest.key).not.toBe(initial.key);
    expect(latest.perp).toEqual([[5, 6]]);
    expect(latest.spot).toEqual({ A: 6, B: 5 });
    expect(
      capturePerpTokenSelectorFrozenSort({
        previous: latest,
        sort: {
          field: 'markPrice',
          direction: 'asc',
          sortSource: 'user',
          sortSourceTab: 'favorites',
        },
        perp: [[7, 8]],
        spot: { A: 8, B: 7 },
      }),
    ).toBe(latest);
  });

  it('refreshes both markets on the first Favorites volume sort even when the direction is unchanged', () => {
    const volume = { field: 'volume24h', direction: 'desc' };
    const manual = capturePerpTokenSelectorFrozenSort({
      sort: { ...volume, sortSource: 'default' },
      perp: [[1]],
      spot: { A: 2 },
    });
    const ranked = capturePerpTokenSelectorFrozenSort({
      previous: manual,
      sort: { ...volume, sortSource: 'user', sortSourceTab: 'favorites' },
      perp: [[3]],
      spot: { A: 4 },
    });
    expect(ranked.perp).toEqual([[3]]);
    expect(ranked.spot).toEqual({ A: 4 });
  });

  it('hydrates empty snapshots without changing the adapter key', () => {
    const sort = { field: 'volume24h', direction: 'desc' };
    const initial = capturePerpTokenSelectorFrozenSort({
      sort,
      perp: [[]],
      spot: {},
    });
    const hydrated = capturePerpTokenSelectorFrozenSort({
      previous: initial,
      sort,
      perp: [[1]],
      spot: { A: 1 },
    });
    expect(hydrated.key).toBe(initial.key);
    expect(hydrated.perp).toEqual([[1]]);
    expect(hydrated.spot).toEqual({ A: 1 });
  });
});
