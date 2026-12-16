import {
  buildMarketNativeRowPatches,
  buildMarketNativeSnapshot,
  buildPerpsMarketRow,
  buildStockMarketRow,
  buildTokenMarketRow,
  buildTopCoinMarketRow,
  buildWatchlistContextMenu,
} from './marketNativeListRows';

import type { IMarketNativeListPresentation } from './marketNativeListRows';
import type { IMarketPerpsToken } from '../MarketPerpsList/hooks/useMarketPerpsTokenList';
import type { IMarketToken } from '../MarketTokenList/MarketTokenData';

const presentation: IMarketNativeListPresentation = {
  theme: {
    background: '#000000',
    rowBackground: '#000000',
    rowSelectedBackground: '#111111',
    rowPressedBackground: '#111111',
    subduedBackground: '#222222',
    strongBackground: '#333333',
    primaryText: '#ffffff',
    secondaryText: '#aaaaaa',
    disabledText: '#777777',
    icon: '#ffffff',
    iconSubdued: '#aaaaaa',
    separator: '#444444',
    accent: '#00ff00',
    positive: '#00ff00',
    negative: '#ff0000',
    criticalBackground: '#ff0000',
    inverseBackground: '#ffffff',
    inverseText: '#000000',
    info: '#0000ff',
  },
  communityRecognizedAccessibilityLabel: 'Community recognized',
  leverageAccessibilityLabel: 'Leverage',
  providerAccessibilityLabel: 'Provider',
  positiveBackground: '#008000',
  negativeBackground: '#800000',
  neutralBackground: '#666666',
  infoBackground: '#001144',
  infoText: '#66aaff',
  tokenBackground: '#ffffff2c',
  tokenBorderColor: '#ffffff09',
};

const token: IMarketToken = {
  id: 'token-id',
  name: 'Tiny Token',
  symbol: 'TINY',
  address: '0x1234',
  decimals: 18,
  price: 1.2e-7,
  change24h: 12.5,
  marketCap: 10_000,
  liquidity: 100,
  transactions: 10,
  uniqueTraders: 5,
  holders: 50,
  turnover: 123_456,
  tokenImageUri: 'https://example.com/token.png',
  networkLogoUri: 'https://example.com/network.png',
  networkId: 'evm--1',
  communityRecognized: true,
  stock: {
    subtitle: 'Tiny Corp',
    source: 'ondo',
    sourceLogoUri: 'https://example.com/ondo.png',
    title: 'Ondo',
    isOpen: true,
  },
};

const perp: IMarketPerpsToken = {
  name: 'xyz:BTC',
  displayName: 'BTC',
  dexLabel: 'xyz',
  maxLeverage: 40,
  subtitle: 'Bitcoin',
  tokenImageUrl: 'https://example.com/btc.png',
  markPrice: '12345.67',
  prevDayPrice: '12000',
  change24hPercent: -3.5,
  volume24h: '123456789',
  openInterest: '1000',
  fundingRate: '0.001',
};

describe('market native list rows', () => {
  it('shows a placeholder for a missing watchlist price', () => {
    const row = buildTokenMarketRow({
      item: { ...token, assetId: 'aave', price: NaN },
      presentation,
      watchlist: true,
      responsive: true,
    });
    expect(row.price).toBe('--');
    expect(row.metrics?.find((metric) => metric.key === 'price')?.text).toBe(
      '--',
    );
  });

  it('keeps token identity independent of whitespace in display metadata', () => {
    const row = buildTokenMarketRow({
      item: { ...token, id: 'token-id ', symbol: 'TINY ' },
      presentation,
    });
    const original = buildTokenMarketRow({ item: token, presentation });
    const otherNetwork = buildTokenMarketRow({
      item: { ...token, networkId: 'evm--56' },
      presentation,
    });
    expect(row.key).toBe(original.key);
    expect(row.key.trim()).toBe(row.key);
    expect(row.key).not.toBe(otherNetwork.key);
  });

  it('keeps listing favorites distinct when their chain addresses are empty', () => {
    const items = [
      { assetId: 'bitcoin' },
      { assetId: 'ethereum' },
      { stockId: 'AAPL' },
      { stockId: 'MSFT' },
    ];
    const rows = items.map((identity) =>
      buildTokenMarketRow({
        item: { ...token, address: '', networkId: '', ...identity },
        presentation,
        watchlist: true,
      }),
    );
    expect(rows.map((row) => row.key)).toEqual([
      's:asset:bitcoin',
      's:asset:ethereum',
      's:stock:AAPL',
      's:stock:MSFT',
    ]);
  });

  it('builds interactive favorite actions for stock and top-coin rows', () => {
    const stock = buildStockMarketRow({
      item: {
        stockId: 'AAPL',
        symbol: 'AAPL',
        name: 'Apple',
        logoUrl: 'https://example.com/aapl.png',
        assetType: 'stock',
        currency: 'USD',
        price: '200',
        priceChange24hPercent: '1',
      },
      presentation,
      favorite: {
        checked: false,
        disabled: false,
        accessibilityLabel: 'Add to favorites',
        testID: 'stock-star-AAPL',
      },
    });
    const topCoin = buildTopCoinMarketRow({
      item: {
        assetId: 'bitcoin',
        symbol: 'btc',
        logoUrl: 'https://example.com/btc.png',
        price: '100',
        priceChange24hPercent: '1',
        priceChange7dPercent: '2',
        marketCap: '1000',
        volume24h: '100',
        sparkline24h: [],
      },
      presentation,
      favorite: {
        checked: true,
        disabled: true,
        accessibilityLabel: 'Remove from favorites',
        testID: 'top-coin-star-bitcoin',
      },
    });

    expect(stock.leadingAction).toEqual({
      kind: 'icon',
      name: 'StarOutline',
      tintColor: presentation.theme.iconSubdued,
      disabled: false,
      actionKey: 'toggle-favorite',
      accessibilityLabel: 'Add to favorites',
      testID: 'stock-star-AAPL',
    });
    expect(topCoin.leadingAction).toEqual({
      kind: 'icon',
      name: 'StarSolid',
      tintColor: presentation.theme.accent,
      disabled: true,
      actionKey: 'toggle-favorite',
      accessibilityLabel: 'Remove from favorites',
      testID: 'top-coin-star-bitcoin',
    });
  });

  it.each(['#000000', '#ffffff'])(
    'pairs only the positive badge with inverse text %s',
    (inverseText) => {
      const themedPresentation = {
        ...presentation,
        theme: { ...presentation.theme, inverseText },
      };
      for (const change of [3.54, -2.66, 0, undefined]) {
        const tokenItem = {
          ...token,
          change24h: change ?? 0,
          priceChangeRaw: change === undefined ? '-' : undefined,
        };
        const rows = [
          buildTokenMarketRow({
            item: tokenItem,
            presentation: themedPresentation,
          }),
          buildTokenMarketRow({
            item: tokenItem,
            presentation: themedPresentation,
            watchlist: true,
          }),
          buildStockMarketRow({
            item: {
              stockId: 'A',
              symbol: 'A',
              name: 'Agilent Technologies',
              logoUrl: 'https://example.com/stock.png',
              assetType: 'stock',
              currency: 'USD',
              price: '146.85',
              priceChange24hPercent: change?.toString(),
            },
            presentation: themedPresentation,
          }),
          buildTopCoinMarketRow({
            item: {
              assetId: 'bitcoin',
              symbol: 'btc',
              logoUrl: 'https://example.com/btc.png',
              price: '100',
              priceChange24hPercent: change?.toString() ?? '-',
              priceChange7dPercent: '0',
              marketCap: '1000',
              volume24h: '100',
              sparkline24h: [],
            },
            presentation: themedPresentation,
          }),
          buildPerpsMarketRow({
            item: { ...perp, change24hPercent: change ?? 0 },
            presentation: themedPresentation,
          }),
        ];
        for (const row of rows) {
          expect(row.change.textColor).toBe(
            change !== undefined && change > 0 ? inverseText : '#ffffff',
          );
        }
      }
    },
  );

  it('preserves formatted tiny prices, native images, tags, and watchlist actions', () => {
    const row = buildTokenMarketRow({
      item: token,
      presentation,
      watchlist: true,
    });

    expect(row.key).toBe('s:evm--1:0x1234:0');
    expect(row.leading.kind).toBe('token');
    expect(row.priceSegments?.some((part) => part.style === 'subscript')).toBe(
      true,
    );
    expect(row.change.tone).toBe('positive');
    expect(row.change.backgroundColor).toBe('#008000');
    expect(row.badges?.map((badge) => badge.actionKey)).toEqual([
      'token-tags',
      'token-tags',
    ]);
    expect(row.badges?.[1]?.accessibilityLabel).toBe(
      'TINY, Community recognized',
    );
    expect(row.longPressActionKey).toBe('watchlist-menu');
    expect(row.pressInActionKey).toBe('prewarm-detail');
  });

  it('builds the native menus from their entries in order', () => {
    const titles = { moveToTop: 'Move to top', add: 'Add', remove: 'Remove' };
    expect(buildWatchlistContextMenu(['moveToTop', 'remove'], titles)).toEqual({
      actions: [
        {
          actionKey: 'watchlist-move-to-top',
          title: 'Move to top',
          iosSystemImage: 'arrow.up.to.line',
          icon: 'AlignTopOutline',
        },
        {
          actionKey: 'watchlist-remove',
          title: 'Remove',
          iosSystemImage: 'star.slash',
          icon: 'DeleteOutline',
          destructive: true,
        },
      ],
    });
    expect(buildWatchlistContextMenu(['add'], titles)).toEqual({
      actions: [
        {
          actionKey: 'watchlist-add',
          title: 'Add',
          iosSystemImage: 'star',
          icon: 'StarOutline',
        },
      ],
    });
  });

  it('opens the favorite menu on long press outside the watchlist', () => {
    expect(
      buildTokenMarketRow({ item: token, presentation, favoriteMenu: true })
        .longPressActionKey,
    ).toBe('favorite-menu');
    expect(
      buildPerpsMarketRow({ item: perp, presentation, favoriteMenu: true })
        .longPressActionKey,
    ).toBe('favorite-menu');
    expect(
      buildTokenMarketRow({
        item: token,
        presentation,
        watchlist: true,
        favoriteMenu: true,
      }).longPressActionKey,
    ).toBe('watchlist-menu');
    expect(
      buildTokenMarketRow({ item: token, presentation }).longPressActionKey,
    ).toBeUndefined();
  });

  it('serializes leverage and interactive DEX badges for perps', () => {
    const row = buildPerpsMarketRow({ item: perp, presentation });

    expect(row.variant).toBe('perp');
    expect(row.change.tone).toBe('negative');
    expect(row.badges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: '40x' }),
        expect.objectContaining({
          text: 'xyz',
          actionKey: 'perps-dex-info',
        }),
      ]),
    );
    expect(row.badges?.map((badge) => badge.accessibilityLabel)).toEqual([
      '40x, Leverage',
      'xyz, Provider',
    ]);
    expect(row.style?.titleBadgeLayout).toBe('inline');
    expect(row.badges?.map((badge) => badge.style)).toEqual([
      {
        fontSize: 10,
        fontWeight: 'regular',
        lineHeight: 16,
        height: 16,
        horizontalPadding: 4,
      },
      {
        fontSize: 10,
        fontWeight: 'regular',
        lineHeight: 16,
        height: 16,
        horizontalPadding: 4,
      },
    ]);
  });

  it('preserves the identity and field readiness of a native Easy quote', () => {
    const makeRow = (item: Parameters<typeof buildPerpsMarketRow>[0]['item']) =>
      buildPerpsMarketRow({
        item,
        presentation,
        responsive: true,
        pendingQuoteText: 'Loading…',
      });
    const empty = makeRow({
      ...perp,
      markPrice: undefined,
      volume24h: undefined,
      change24hPercent: undefined,
    });
    expect(empty).toMatchObject({
      key: perp.name,
      title: perp.displayName,
      price: 'Loading…',
      subtitle: 'Loading…',
      change: { text: 'Loading…', tone: 'neutral' },
    });
    const partial = makeRow({
      ...perp,
      volume24h: undefined,
      change24hPercent: null,
    });
    expect(partial.price).toBe(
      buildPerpsMarketRow({ item: perp, presentation }).price,
    );
    expect(partial.metrics?.map((metric) => metric.key)).toEqual([
      'price',
      'volume',
      'change',
    ]);
    expect(partial.metrics?.map((metric) => metric.text)).toEqual([
      partial.price,
      'Loading…',
      '--',
    ]);
    const zero = makeRow({ ...perp, volume24h: '0', change24hPercent: 0 });
    expect(zero.subtitle).toBe('$0');
    expect(zero.change.text).toContain('0');
  });

  it('preserves zero perpetual volume and independently truncates the localized name', () => {
    const standalone = buildPerpsMarketRow({
      item: { ...perp, volume24h: '0' },
      presentation,
    });
    expect(standalone.subtitle).toBe('$0');
    expect(standalone.subtitlePrefix).toMatchObject({
      text: 'Bitcoin',
      gap: 4,
      style: { fontSize: 12, lineHeight: 16 },
    });
    const watchlist = buildTokenMarketRow({ item: token, presentation });
    expect(watchlist.subtitle).toBe('$123.46K');
    expect(watchlist.subtitlePrefix).toMatchObject({
      text: 'Tiny Corp',
      gap: 6,
      maxWidth: 66,
      style: { fontSize: 12, lineHeight: 16 },
    });
    const noVolume = buildTokenMarketRow({
      item: { ...token, turnover: 0 },
      presentation,
    });
    expect(noVolume.subtitle).toBeUndefined();
    expect(noVolume.subtitlePrefix?.text).toBe('Tiny Corp');
    const withoutName = buildTokenMarketRow({
      item: { ...token, stock: undefined },
      presentation,
    });
    expect(withoutName.subtitlePrefix).toBeUndefined();
  });

  it('labels a volume subtitle when the list asks for it', () => {
    const labeled: IMarketNativeListPresentation = {
      ...presentation,
      volumeSubtitleLabel: (volume) => `Vol ${volume}`,
    };
    expect(
      buildTokenMarketRow({ item: token, presentation: labeled }),
    ).toMatchObject({
      subtitle: 'Vol $123.46K',
      subtitlePrefix: { text: 'Tiny Corp' },
    });
    // The Perps tab leads with the asset name and leaves its volume bare.
    expect(
      buildPerpsMarketRow({ item: perp, presentation: labeled }).subtitle,
    ).toBe('$123.46M');
    const listing: IMarketToken = {
      ...token,
      id: 'stock:AAPL',
      stockId: 'AAPL',
      name: 'Apple',
      address: '',
      networkId: '',
      stock: undefined,
    };
    // A favorited stock listing shows its ticker under the company name, not
    // a volume.
    expect(
      buildTokenMarketRow({
        item: listing,
        presentation: labeled,
        watchlist: true,
      }),
    ).toMatchObject({ title: 'Apple', subtitle: listing.symbol });
    // No volume, no label.
    expect(
      buildTokenMarketRow({
        item: { ...token, turnover: 0 },
        presentation: labeled,
      }).subtitle,
    ).toBeUndefined();
  });

  it('leads a favorited stock listing with its company, the ticker under it and no volume', () => {
    const listing: IMarketToken = {
      ...token,
      id: 'stock:AAPL',
      stockId: 'AAPL',
      name: 'Apple',
      symbol: 'AAPL',
      address: '',
      networkId: '',
      networkLogoUri: '',
      stock: undefined,
    };
    const stockRow = buildTokenMarketRow({
      item: listing,
      presentation,
      watchlist: true,
    });
    expect(stockRow.title).toBe('Apple');
    expect(stockRow.subtitle).toBe('AAPL');
    expect(stockRow.subtitlePrefix).toBeUndefined();
    const namelessRow = buildTokenMarketRow({
      item: { ...listing, name: ' ' },
      presentation,
      watchlist: true,
    });
    expect(namelessRow.title).toBe('AAPL');
    expect(namelessRow.subtitle).toBeUndefined();
    const assetRow = buildTokenMarketRow({
      item: {
        ...listing,
        id: 'asset:bitcoin',
        stockId: undefined,
        assetId: 'bitcoin',
        name: 'Bitcoin',
      },
      presentation,
      watchlist: true,
    });
    expect(assetRow.subtitle).toBe('$123.46K');
    expect(assetRow.subtitlePrefix).toBeUndefined();
  });

  it('shows only the volume on every other favorited row', () => {
    const perpItem: IMarketToken = {
      ...token,
      stock: undefined,
      name: 'BTC',
      symbol: 'BTC',
      address: '',
      networkId: '',
      perpsCoin: 'BTC',
      perpsSubtitle: 'Bitcoin',
      maxLeverage: 40,
    };
    const rows = [
      // Spot token
      { ...token, stock: undefined },
      // Tokenized stock
      token,
      perpItem,
    ].map((item) =>
      buildTokenMarketRow({ item, presentation, watchlist: true }),
    );
    for (const row of rows) {
      expect(row.subtitle).toBe('$123.46K');
      expect(row.subtitlePrefix).toBeUndefined();
    }
    // Outside Favorites, a tokenized stock and a perp still lead with a name.
    expect(
      buildTokenMarketRow({ item: token, presentation }).subtitlePrefix?.text,
    ).toBe('Tiny Corp');
    expect(
      buildTokenMarketRow({ item: perpItem, presentation }).subtitlePrefix
        ?.text,
    ).toBe('Bitcoin');
  });

  it('gives standalone and watchlist perpetual rows the same row frame', () => {
    const standalone = buildPerpsMarketRow({ item: perp, presentation });
    const watchlist = buildTokenMarketRow({
      item: { ...token, perpsCoin: perp.name, maxLeverage: 40 },
      presentation,
      watchlist: true,
    });

    for (const row of [standalone, watchlist]) {
      expect(row.height).toBe(72);
      expect(row.style).toMatchObject({
        horizontalPadding: 20,
        verticalPadding: 12,
        leadingGap: 14,
        lineGap: 4,
        contentTrailingGap: 8,
        trailingGap: 8,
        subtitle: { fontSize: 12, lineHeight: 16 },
      });
      expect(row.style?.subtitleTrailingPadding).toBeUndefined();
    }
    // The Perps list keeps its compact badges.
    expect(
      standalone.badges?.map((badge) => badge.style?.horizontalPadding),
    ).toEqual([4, 4]);
    expect(
      watchlist.badges?.map((badge) => badge.style?.horizontalPadding),
    ).toEqual([6, 6]);
  });

  it('restores token image decoration and badge order from the legacy mobile row', () => {
    const dark = buildTokenMarketRow({
      item: token,
      presentation: {
        ...presentation,
        tokenBackground: '#ffffff2c',
        tokenBorderColor: '#ffffff09',
      },
    });
    const light = buildTokenMarketRow({
      item: token,
      presentation: {
        ...presentation,
        tokenBackground: '#ffffff',
        tokenBorderColor: undefined,
      },
    });

    expect(dark.leading).toMatchObject({
      backgroundColor: '#ffffff2c',
      borderColor: '#ffffff09',
    });
    expect(light.leading).toMatchObject({ backgroundColor: '#ffffff' });
    expect(light.leading).not.toHaveProperty('borderColor', expect.anything());
    expect(dark.badges?.map((badge) => badge.accessibilityLabel)).toEqual([
      'Ondo',
      'TINY, Community recognized',
    ]);
  });

  it('keeps the ticker as the title of a stock without a name', () => {
    const stock = buildStockMarketRow({
      item: {
        stockId: 'SPY',
        symbol: 'SPY',
        name: '  ',
        logoUrl: 'https://example.com/spy.png',
        assetType: 'etf',
        currency: 'USD',
        price: '762',
        priceChange24hPercent: '-0.24',
        volume24h: '45000000000',
      },
      presentation,
    });

    expect(stock.title).toBe('SPY');
    expect(stock.subtitlePrefix).toBeUndefined();
    expect(stock.subtitle).toBeUndefined();
  });

  it('gives stock rows the token row frame', () => {
    const stock = buildStockMarketRow({
      item: {
        stockId: 'SPY',
        symbol: 'SPY',
        name: 'SPDR S&P 500 ETF Trust',
        logoUrl: 'https://example.com/spy.png',
        assetType: 'etf',
        currency: 'USD',
        price: '762',
        priceChange24hPercent: '-0.24',
        volume24h: '45000000000',
      },
      presentation,
      responsive: true,
    });
    const tokenRow = buildTokenMarketRow({ item: token, presentation });

    // The company name leads and the ticker sits under it. Compact rows show
    // no volume: it is the shares' own trading, not the tokenized variants.
    expect(stock.title).toBe('SPDR S&P 500 ETF Trust');
    expect(stock.subtitle).toBe('SPY');
    expect(stock.subtitlePrefix).toBeUndefined();
    // Wide rows, under a Name / Volume header, keep the capped ticker and the
    // volume.
    expect(stock.wideSubtitle).toEqual({
      subtitle: '$45B',
      subtitlePrefix: {
        text: 'SPY',
        gap: 6,
        maxWidth: 66,
        style: { fontSize: 12, fontWeight: 'regular', lineHeight: 16 },
      },
    });

    expect(stock.leading).toMatchObject({
      kind: 'token',
      image: { width: 32, height: 32 },
    });
    expect(stock.style).toMatchObject({
      lineGap: tokenRow.style?.lineGap,
      leadingGap: tokenRow.style?.leadingGap,
      trailingGap: tokenRow.style?.trailingGap,
      image: tokenRow.style?.image,
      subtitle: tokenRow.style?.subtitle,
    });
  });

  it('fits a token row into 72dp on Android without fractional edges', () => {
    const row = buildTokenMarketRow({ item: token, presentation });
    const snapshot = buildMarketNativeSnapshot({
      rows: [row, row, row],
      generation: 1,
      presentation: { ...presentation, androidPixelRatio: 2.625 },
      loading: false,
      canLoadMore: true,
      noDataMessage: 'No data',
      retryMessage: 'Retry',
      contentPaddingBottom: 20,
    });

    expect(snapshot.rows.map((item) => item.height)).toEqual([72, 72, 72]);
  });

  it('preserves Android fractional token row edges across appended pages', () => {
    // The 12/16 subtitle fits a token row into 72dp exactly, so a taller 20px
    // subtitle line stands in for any row whose text rounds past its height.
    const rows = Array.from({ length: 20 }, (_, index) => {
      const row = buildTokenMarketRow({
        item: { ...token, address: `0x${index}` },
        presentation,
      });
      return {
        ...row,
        style: {
          ...row.style,
          subtitle: { ...row.style?.subtitle, lineHeight: 20 },
        },
      };
    });
    const androidPresentation = { ...presentation, androidPixelRatio: 2.625 };
    const snapshot = (
      count: number,
      themedPresentation = androidPresentation,
    ) =>
      buildMarketNativeSnapshot({
        rows: rows.slice(0, count),
        generation: 1,
        presentation: themedPresentation,
        loading: false,
        canLoadMore: true,
        noDataMessage: 'No data',
        retryMessage: 'Retry',
        contentPaddingBottom: 20,
      });
    const firstPage = snapshot(6);
    const appended = snapshot(20);
    expect(
      firstPage.rows.map((row) => Math.round((row.height ?? 0) * 2.625)),
    ).toEqual([189, 190, 189, 190, 189, 190]);
    expect(appended.rows.slice(0, 6)).toEqual(firstPage.rows);
    expect(buildMarketNativeRowPatches(appended, snapshot(20))).toEqual([]);
    expect(rows.every((row) => row.height === 72)).toBe(true);
    const integerDensity = snapshot(6, {
      ...presentation,
      androidPixelRatio: 3,
    });
    expect(integerDensity.rows.map((row) => row.height)).toEqual(
      Array(6).fill(72),
    );
  });

  it('resizes an empty viewport without stretching data or pagination rows', () => {
    const snapshot = (height: number, options = {}) =>
      buildMarketNativeSnapshot({
        rows: [],
        generation: 1,
        presentation,
        loading: false,
        noDataMessage: 'No data',
        retryMessage: 'Retry',
        contentPaddingBottom: 80,
        emptyContentHeight: height,
        ...options,
      });
    const empty = snapshot(500);
    const resized = snapshot(400);
    expect(empty.emptyState?.height).toBe(500);
    expect(resized.emptyState?.height).toBe(400);
    expect(buildMarketNativeRowPatches(empty, resized)).toBeUndefined();
    expect(snapshot(500, { errorMessage: 'No data' }).rows[0]?.height).toBe(
      500,
    );
    expect(snapshot(0, { errorMessage: 'No data' }).rows[0]?.height).toBe(120);
    expect(snapshot(0).emptyState?.height).toBe(88);
    const filteredEmpty = snapshot(0, { emptyContentTopSpacing: 40 });
    expect(filteredEmpty.rows).toEqual([
      {
        key: 'market-empty-spacing',
        height: 40,
        type: 'system',
        variant: 'spacer',
      },
      filteredEmpty.emptyState,
    ]);
    expect(
      snapshot(0, {
        rows: [buildTokenMarketRow({ item: token, presentation })],
        emptyContentTopSpacing: 40,
      }).rows.some((row) => row.key === 'market-empty-spacing'),
    ).toBe(false);
    expect(snapshot(500, { loading: true }).rows[0]?.height).toBe(56);
    const row = buildTokenMarketRow({ item: token, presentation });
    const populated = snapshot(500, { rows: [row], loadMoreError: true });
    expect(populated.rows[0]).toEqual(row);
    expect(populated.rows[1]?.height).toBe(52);
  });

  it('represents loading, retry, pagination, and end states in native rows', () => {
    const loading = buildMarketNativeSnapshot({
      rows: [],
      generation: 1,
      presentation,
      loading: true,
      noDataMessage: 'No data',
      retryMessage: 'Retry',
      contentPaddingBottom: 20,
    });
    const retry = buildMarketNativeSnapshot({
      rows: [],
      generation: 2,
      presentation,
      loading: false,
      errorMessage: '请求失败',
      noDataMessage: '暂无数据',
      retryMessage: '重试',
      contentPaddingBottom: 20,
    });
    const row = buildTokenMarketRow({ item: token, presentation });
    const loadMore = buildMarketNativeSnapshot({
      rows: [row],
      generation: 3,
      presentation,
      loading: false,
      loadMoreError: true,
      noDataMessage: '暂无数据',
      retryMessage: '重试',
      contentPaddingBottom: 20,
    });
    const end = buildMarketNativeSnapshot({
      rows: [row],
      generation: 4,
      presentation,
      loading: false,
      canLoadMore: false,
      noDataMessage: 'No data',
      retryMessage: 'Retry',
      contentPaddingBottom: 20,
    });
    const refreshing = buildMarketNativeSnapshot({
      rows: [row],
      generation: 5,
      presentation,
      loading: false,
      refreshing: true,
      canRefresh: true,
      noDataMessage: 'No data',
      retryMessage: 'Retry',
      contentPaddingBottom: 20,
    });

    expect(loading.rows).toHaveLength(10);
    expect(loading.rows[0]).toMatchObject({
      type: 'system',
      variant: 'loading',
    });
    expect(retry.rows[0]).toMatchObject({
      type: 'system',
      variant: 'retry',
      height: 120,
      message: '请求失败',
      actionKey: 'retry',
      actionText: '重试',
    });
    expect(loadMore.rows.at(-1)).toMatchObject({
      type: 'system',
      variant: 'retry',
      height: 52,
      message: '',
      actionKey: 'load-more-retry',
      actionText: '重试',
    });
    expect(end.rows.at(-1)).toMatchObject({
      type: 'system',
      variant: 'end',
    });
    expect(refreshing.capabilities?.refreshing).toBe(true);
  });

  it('uses quote-only patches and falls back to snapshots for structural changes', () => {
    const previousRow = buildTokenMarketRow({ item: token, presentation });
    const nextRow = buildTokenMarketRow({
      item: { ...token, price: 1.3e-7, change24h: 13.5 },
      presentation,
    });
    const previous = buildMarketNativeSnapshot({
      rows: [previousRow],
      generation: 1,
      presentation,
      loading: false,
      canLoadMore: true,
      noDataMessage: 'No data',
      retryMessage: 'Retry',
      contentPaddingBottom: 20,
    });
    const next = buildMarketNativeSnapshot({
      rows: [nextRow],
      generation: 1,
      presentation,
      loading: false,
      canLoadMore: true,
      noDataMessage: 'No data',
      retryMessage: 'Retry',
      contentPaddingBottom: 20,
    });
    const structural = buildMarketNativeSnapshot({
      rows: [
        buildTokenMarketRow({
          item: { ...token, symbol: 'RENAMED' },
          presentation,
        }),
      ],
      generation: 1,
      presentation,
      loading: false,
      canLoadMore: true,
      noDataMessage: 'No data',
      retryMessage: 'Retry',
      contentPaddingBottom: 20,
    });

    expect(buildMarketNativeRowPatches(previous, next)).toEqual([
      expect.objectContaining({
        type: 'market',
        key: previousRow.key,
        changes: expect.not.objectContaining({ leading: expect.anything() }),
      }),
    ]);
    expect(buildMarketNativeRowPatches(previous, structural)).toBeUndefined();
    const removedBadges = {
      ...previous,
      rows: [{ ...previousRow, badges: [] }],
    };
    const changedBadgeStyle = {
      ...previous,
      rows: [
        {
          ...previousRow,
          badges: previousRow.badges?.map((badge) => ({
            ...badge,
            style: { ...badge.style, height: 20 },
          })),
        },
      ],
    };
    const changedTitleLayout = {
      ...previous,
      rows: [
        {
          ...previousRow,
          style: { ...previousRow.style, titleBadgeGap: 8 },
        },
      ],
    };
    // Native quote updates do not rebind badge views or the title stack.
    expect(
      buildMarketNativeRowPatches(previous, removedBadges),
    ).toBeUndefined();
    expect(
      buildMarketNativeRowPatches(previous, changedBadgeStyle),
    ).toBeUndefined();
    expect(
      buildMarketNativeRowPatches(previous, changedTitleLayout),
    ).toBeUndefined();
    for (const subtitlePrefix of [
      undefined,
      { ...previousRow.subtitlePrefix, text: 'Updated name' },
    ]) {
      expect(
        buildMarketNativeRowPatches(previous, {
          ...previous,
          rows: [{ ...previousRow, subtitlePrefix }],
        }),
      ).toBeUndefined();
    }
  });

  it('includes visible table cells when only the unrounded quote changes', () => {
    const row = buildTokenMarketRow({ item: token, presentation });
    const webTable = {
      columns: [{ key: 'change24h', flex: 1 }],
      cells: [
        {
          key: 'change24h',
          kind: 'text' as const,
          primary: [{ text: '+1.23%' }],
        },
      ],
    };
    const previous = buildMarketNativeSnapshot({
      rows: [
        { ...row, change: { text: '1.2341', tone: 'positive' }, webTable },
      ],
      generation: 1,
      presentation,
      loading: false,
      canLoadMore: false,
      noDataMessage: 'No data',
      retryMessage: 'Retry',
      contentPaddingBottom: 20,
    });
    const next = {
      ...previous,
      rows: previous.rows.map((item) =>
        item.type === 'market'
          ? { ...item, change: { text: '1.2342', tone: 'positive' as const } }
          : item,
      ),
    };
    expect(buildMarketNativeRowPatches(previous, next)).toEqual([
      {
        type: 'market',
        key: row.key,
        changes: { change: { text: '1.2342', tone: 'positive' }, webTable },
      },
    ]);
  });

  it('patches a Perps volume tick on the existing snapshot', () => {
    const snapshot = (volume24h: string) =>
      buildMarketNativeSnapshot({
        rows: [
          buildPerpsMarketRow({
            presentation,
            responsive: true,
            item: {
              name: 'BTC',
              displayName: 'BTC',
              tokenImageUrl: '',
              maxLeverage: 40,
              volume24h,
            },
          }),
        ],
        generation: 1,
        presentation,
        loading: false,
        noDataMessage: 'No data',
        retryMessage: 'Retry',
        contentPaddingBottom: 20,
      });
    const next = snapshot('2300000');
    expect(buildMarketNativeRowPatches(snapshot('1200000'), next)).toEqual([
      {
        type: 'market',
        key: 'BTC',
        changes: { subtitle: expect.any(String), metrics: expect.any(Array) },
      },
    ]);
  });

  it('patches quote metrics but uses a full snapshot when visible columns change', () => {
    const row = buildTokenMarketRow({
      item: token,
      presentation,
      responsive: true,
    });
    const snapshot = (metrics?: typeof row.metrics) =>
      buildMarketNativeSnapshot({
        rows: [Object.assign({}, row, { metrics })],
        generation: 1,
        presentation,
        loading: false,
        noDataMessage: 'No data',
        retryMessage: 'Retry',
        contentPaddingBottom: 20,
      });
    const twoMetrics = row.metrics?.filter((metric) => metric.key !== 'volume');
    const two = snapshot(twoMetrics);
    const quoteTick = snapshot(
      twoMetrics?.map((metric) =>
        metric.key === 'price' ? { ...metric, text: '$2' } : metric,
      ),
    );
    expect(buildMarketNativeRowPatches(two, quoteTick)).toEqual([
      expect.objectContaining({
        type: 'market',
        key: row.key,
        changes: expect.objectContaining({
          metrics: (quoteTick.rows[0] as typeof row).metrics,
        }),
      }),
    ]);
    expect(
      buildMarketNativeRowPatches(two, snapshot(row.metrics)),
    ).toBeUndefined();
    expect(buildMarketNativeRowPatches(two, snapshot())).toBeUndefined();
    expect(row.pressActionKey).toBe('open-detail');
    expect(row.pressInActionKey).toBe('prewarm-detail');
    expect(row.volumeSubtitle).toBe(true);
    const webRow = buildTokenMarketRow({ item: token, presentation });
    expect(webRow.metrics).toBeUndefined();
    expect(webRow.volumeSubtitle).toBeUndefined();
    expect(
      buildTokenMarketRow({
        item: { ...token, stockId: 'AAPL', address: '', networkId: '' },
        presentation,
        watchlist: true,
        responsive: true,
      }).volumeSubtitle,
    ).toBe(false);
  });

  it('reconfigures quote-only patches with the unchanged title', () => {
    const row = buildPerpsMarketRow({ item: perp, presentation });
    const previous = buildMarketNativeSnapshot({
      rows: [row],
      generation: 1,
      presentation,
      loading: false,
      showEnd: false,
      noDataMessage: 'No data',
      retryMessage: 'Retry',
      contentPaddingBottom: 20,
    });
    const accessibilityLabel = 'Updated quote label';
    const next = { ...previous, rows: [{ ...row, accessibilityLabel }] };
    const changes = { accessibilityLabel, title: row.title };
    expect(
      buildMarketNativeRowPatches(previous, next, { reconfigureQuotes: true }),
    ).toStrictEqual([{ type: 'market', key: row.key, changes }]);

    const price = '$3.00';
    const subtitle = 'Updated subtitle';
    const nextWithSubtitle = {
      ...previous,
      rows: [{ ...row, price, subtitle }],
    };
    expect(
      buildMarketNativeRowPatches(previous, nextWithSubtitle, {
        reconfigureQuotes: true,
      }),
    ).toStrictEqual([
      { type: 'market', key: row.key, changes: { price, subtitle } },
    ]);
  });

  describe('24/7 badge', () => {
    const stockItem = {
      stockId: 'SOXL',
      symbol: 'SOXL',
      name: 'Direxion Daily Semiconductor Bull 3X Shares',
      logoUrl: 'https://example.com/soxl.png',
      assetType: 'etf' as const,
      currency: 'USD' as const,
      price: '32.63',
      priceChange24hPercent: '-6.5',
    };
    const alwaysOpenBadge = {
      key: 's:SOXL:always-open',
      iconName: 'Clock247Outline',
      iconSize: 14,
      tintColor: '#22aa22',
      style: { height: 14 },
      accessibilityLabel: '24/7',
    };

    it('follows the name of a stock with a 24/7 issuer token', () => {
      const row = buildStockMarketRow({
        item: {
          ...stockItem,
          variants: [
            { tokenId: 'ondo', issuer: 'ondo' },
            { tokenId: 'xstocks', issuer: 'xstocks' },
          ],
        },
        presentation: { ...presentation, successIconColor: '#22aa22' },
      });

      expect(row.title).toBe(stockItem.name);
      expect(row.badges).toEqual([alwaysOpenBadge]);
    });

    it('falls back to the positive tone without a success icon color', () => {
      const row = buildStockMarketRow({
        item: { ...stockItem, variants: [{ tokenId: 'x', issuer: 'xstocks' }] },
        presentation,
      });

      expect(row.badges?.[0]?.tintColor).toBe(presentation.theme.positive);
    });

    it('is absent for Ondo-only or token-less stocks', () => {
      for (const variants of [
        [{ tokenId: 'ondo', issuer: 'Ondo' }],
        [],
        undefined,
      ]) {
        expect(
          buildStockMarketRow({
            item: { ...stockItem, variants },
            presentation,
          }).badges,
        ).toBeUndefined();
      }
    });

    it('marks watchlist stock rows and leaves token rows alone', () => {
      const watchlistStock: IMarketToken = {
        ...token,
        networkId: '',
        communityRecognized: false,
        stock: undefined,
        stockId: 'SOXL',
        stockVariants: [{ tokenId: 'x', issuer: 'xstocks' }],
      };
      const stockRow = buildTokenMarketRow({
        item: watchlistStock,
        presentation: { ...presentation, successIconColor: '#22aa22' },
        watchlist: true,
      });
      const tokenRow = buildTokenMarketRow({
        item: { ...token, stockVariants: watchlistStock.stockVariants },
        presentation,
      });

      expect(stockRow.badges).toEqual([
        expect.objectContaining({
          iconName: 'Clock247Outline',
          tintColor: '#22aa22',
        }),
      ]);
      expect(
        tokenRow.badges?.map((badge) => badge.iconName ?? badge.key),
      ).not.toContainEqual('Clock247Outline');
    });
  });
});
