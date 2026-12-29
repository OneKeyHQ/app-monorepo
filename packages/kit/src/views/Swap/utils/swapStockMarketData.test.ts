import {
  swrCacheUtils,
  swrKeys,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import type {
  IMarketStockPublicItem,
  IMarketStockPublicListResponse,
  IMarketStockTokenVariant,
  IMarketStockTokenVariantsResponse,
  IMarketTokenDetail,
  IMarketTokenDetailResponse,
} from '@onekeyhq/shared/types/marketV2';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { getTokenIdentityKey } from '../hooks/swapStockChannelUtils';

import {
  fetchSwapStockSelection,
  fetchSwapStockVariantToken,
  getCachedSwapStockAssetPreview,
  getCachedSwapStockDisplayVariants,
  getCachedSwapStockId,
  getCachedSwapStockSelection,
  resolveSwapStockAutoVariant,
  resolveSwapStockAvailability,
  resolveSwapStockLoadingScopes,
  resolveSwapStockSelectionToken,
  resolveSwapStockTokenSelectionKind,
  selectSwapStockVariant,
} from './swapStockMarketData';

jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/shared/src/utils/swrCacheUtils')
  >('@onekeyhq/shared/src/utils/swrCacheUtils');
  const entries = new Map<string, { data: unknown; updatedAt: number }>();
  return {
    ...actual,
    swrCacheUtils: {
      get: <T>(key: string) => entries.get(key)?.data as T | undefined,
      keysByPrefix: (prefix: string) =>
        [...entries.keys()].filter((key) => key.startsWith(prefix)),
      getWithTimestamp: <T>(key: string) =>
        entries.get(key) as { data: T; updatedAt: number } | undefined,
      set: (key: string, data: unknown) => {
        entries.set(key, { data, updatedAt: Date.now() });
      },
      clearAll: () => entries.clear(),
      flushNow: jest.fn(),
    },
  };
});

beforeEach(() => swrCacheUtils.clearAll());
afterAll(() => swrCacheUtils.flushNow());

const fetchVariantsMock = jest.fn<
  Promise<IMarketStockTokenVariantsResponse>,
  [{ stockId: string }]
>();
const fetchDetailMock = jest.fn<
  Promise<IMarketTokenDetailResponse>,
  [string, string, { autoHandleError: boolean; skipConvertCurrency: boolean }]
>();
const searchStocksMock = jest.fn<
  Promise<IMarketStockPublicListResponse>,
  [{ query: string }]
>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      searchMarketStocks: (...args: Parameters<typeof searchStocksMock>) =>
        searchStocksMock(...args),
      fetchMarketStockTokenVariants: (
        ...args: Parameters<typeof fetchVariantsMock>
      ) => fetchVariantsMock(...args),
      fetchMarketTokenDetailByTokenAddress: (
        ...args: Parameters<typeof fetchDetailMock>
      ) => fetchDetailMock(...args),
    },
  },
}));

const EVM_ADDRESS = '0xabcdef1234567890abcdef1234567890abcdef12';
const SOLANA_ADDRESS = 'AbCdEfGhJkMnPqRsTuVwXyZ23456789AB';

function buildVariant(
  overrides: Partial<IMarketStockTokenVariant> = {},
): IMarketStockTokenVariant {
  return {
    tokenId: 'apple-ondo-ethereum',
    issuer: 'ondo',
    symbol: 'AAPLon',
    networkId: 'evm--1',
    networkLogoUrl: 'https://example.com/ethereum.png',
    contractAddress: EVM_ADDRESS,
    currency: 'USD',
    status: 'active',
    tradingEnabled: true,
    ...overrides,
  };
}

describe('resolveSwapStockLoadingScopes', () => {
  const allLoading = { stock: true, tradeTarget: true, amountInput: true };
  const tradeLoading = { stock: false, tradeTarget: true, amountInput: true };
  const noLoading = { stock: false, tradeTarget: false, amountInput: false };

  it('loads stock and trade surfaces while a ticker resolves', () => {
    expect(
      resolveSwapStockLoadingScopes({
        operation: { phase: 'resolving', kind: 'ticker' },
        currentTokenKey: 'old-token',
        isTokenVariantPending: false,
      }),
    ).toEqual(allLoading);
    expect(
      resolveSwapStockLoadingScopes({
        operation: {
          phase: 'applying',
          kind: 'ticker',
          tokenKey: 'new-token',
        },
        currentTokenKey: 'old-token',
        isTokenVariantPending: true,
      }),
    ).toEqual(allLoading);
  });

  it('holds the trade target while a restored token awaits the issuer rule', () => {
    expect(
      resolveSwapStockLoadingScopes({
        operation: { phase: 'idle' },
        currentTokenKey: 'restored-token',
        isTokenVariantPending: false,
        isAutoVariantPending: true,
      }),
    ).toEqual(tradeLoading);
  });

  it('keeps the committed asset visible while its variants are still confirming', () => {
    expect(
      resolveSwapStockLoadingScopes({
        operation: { phase: 'applying', kind: 'ticker', tokenKey: 'new-token' },
        currentTokenKey: 'new-token',
        isTokenVariantPending: true,
      }),
    ).toEqual(tradeLoading);
  });

  it('loads only the trade target and input while a variant changes', () => {
    expect(
      resolveSwapStockLoadingScopes({
        operation: { phase: 'resolving', kind: 'variant' },
        currentTokenKey: 'old-token',
        isTokenVariantPending: false,
      }),
    ).toEqual(tradeLoading);
    expect(
      resolveSwapStockLoadingScopes({
        operation: {
          phase: 'applying',
          kind: 'variant',
          tokenKey: 'new-token',
        },
        currentTokenKey: 'new-token',
        isTokenVariantPending: true,
      }),
    ).toEqual(tradeLoading);
    expect(
      resolveSwapStockLoadingScopes({
        operation: { phase: 'resolving', kind: 'token' },
        currentTokenKey: 'old-token',
        isTokenVariantPending: false,
      }),
    ).toEqual(tradeLoading);
  });

  it('stops selection loading when the matching variant settles or fails', () => {
    expect(
      resolveSwapStockLoadingScopes({
        operation: {
          phase: 'applying',
          kind: 'ticker',
          tokenKey: 'new-token',
        },
        currentTokenKey: 'new-token',
        isTokenVariantPending: false,
      }),
    ).toEqual(noLoading);
    expect(
      resolveSwapStockLoadingScopes({
        operation: { phase: 'failed', kind: 'variant' },
        currentTokenKey: 'old-token',
        isTokenVariantPending: false,
      }),
    ).toEqual(noLoading);
    expect(
      resolveSwapStockAvailability({ pending: false, failed: false }),
    ).toBe('unavailable');
  });

  it('keeps cached displays intact while a selection waits for its risk check', () => {
    expect(
      resolveSwapStockLoadingScopes({
        operation: { phase: 'checkingRisk', kind: 'ticker' },
        currentTokenKey: 'old-token',
        isTokenVariantPending: false,
      }),
    ).toEqual(noLoading);
  });

  it('does not let a background variant refresh reload stock surfaces', () => {
    expect(
      resolveSwapStockLoadingScopes({
        operation: { phase: 'idle' },
        currentTokenKey: 'current-token',
        isTokenVariantPending: true,
      }),
    ).toEqual(noLoading);
  });
});

describe('resolveSwapStockTokenSelectionKind', () => {
  it('keeps all stock surfaces loading while a position identity is unresolved', () => {
    expect(
      resolveSwapStockTokenSelectionKind({ stock: {} } as ISwapToken, 'AAPL'),
    ).toBe('ticker');
  });
  it('treats another stock selected from positions as a ticker transition', () => {
    expect(
      resolveSwapStockTokenSelectionKind(
        { stock: { stockId: 'MSFT' } } as ISwapToken,
        'AAPL',
      ),
    ).toBe('ticker');
  });

  it('keeps a position on the current stock scoped to the trade ticket', () => {
    expect(
      resolveSwapStockTokenSelectionKind(
        { stock: { underlyingAssetTicker: 'aapl' } } as ISwapToken,
        'AAPL',
      ),
    ).toBe('token');
  });
});

describe('resolveSwapStockAvailability', () => {
  it('keeps unresolved selections pending instead of declaring them unsupported', () => {
    expect(resolveSwapStockAvailability({ pending: true, failed: false })).toBe(
      'pending',
    );
  });

  it('distinguishes a failed lookup from an authoritative missing variant', () => {
    expect(resolveSwapStockAvailability({ pending: false, failed: true })).toBe(
      'error',
    );
    expect(
      resolveSwapStockAvailability({ pending: false, failed: false }),
    ).toBe('unavailable');
  });

  it.each([false, true])(
    'retains an established active variant when refresh failed=%s',
    (failed) => {
      expect(
        resolveSwapStockAvailability({
          pending: false,
          failed,
          selectedVariant: buildVariant(),
        }),
      ).toBe('ready');
    },
  );

  it.each([false, true])(
    'keeps an established paused variant unavailable when refresh failed=%s',
    (failed) => {
      expect(
        resolveSwapStockAvailability({
          pending: false,
          failed,
          selectedVariant: buildVariant({ isPaused: true }),
        }),
      ).toBe('unavailable');
    },
  );
});

const defaultVariant = buildVariant({
  tokenId: 'apple-xstocks-solana',
  symbol: 'AAPLx',
  issuer: 'xstocks',
  networkId: 'sol--101',
  contractAddress: SOLANA_ADDRESS,
});

const stock: IMarketStockPublicItem = {
  stockId: 'apple',
  symbol: 'AAPL',
  name: 'Apple',
  logoUrl: 'https://example.com/apple.png',
  assetType: 'stock',
  currency: 'USD',
};

describe('resolveSwapStockSelectionToken', () => {
  const positionToken: ISwapToken = {
    networkId: 'evm--1',
    contractAddress: EVM_ADDRESS,
    symbol: 'AAPLon',
    decimals: 18,
    price: '311.25',
    balanceParsed: '0.5',
    stock: {
      subtitle: 'Apple',
      source: 'ondo',
      sourceLogoUri: 'https://example.com/ondo.png',
    },
  };

  beforeEach(() => {
    searchStocksMock.mockReset();
    fetchVariantsMock.mockReset();
  });

  it('resolves legacy position identity before committing without changing its balance or token', async () => {
    searchStocksMock.mockResolvedValueOnce({ items: [stock], total: 1 });
    fetchVariantsMock.mockResolvedValueOnce({
      stockId: stock.stockId,
      items: [buildVariant()],
    });

    await expect(
      resolveSwapStockSelectionToken(positionToken),
    ).resolves.toEqual({
      ...positionToken,
      isStock: true,
      stock: { ...positionToken.stock, stockId: stock.stockId.toUpperCase() },
    });
    expect(searchStocksMock).toHaveBeenCalledWith({
      query: EVM_ADDRESS,
      allowHex64Query: true,
    });
  });

  it('keeps the fast path for positions with an established stock identity', async () => {
    const token = {
      ...positionToken,
      stock: { ...positionToken.stock!, stockId: stock.stockId },
    };
    await expect(resolveSwapStockSelectionToken(token)).resolves.toBe(token);
    expect(searchStocksMock).not.toHaveBeenCalled();
    expect(fetchVariantsMock).not.toHaveBeenCalled();
  });

  it.each([
    { items: [] },
    { items: [stock, { ...stock, stockId: 'tesla' }] },
    { items: [{ ...stock, stockId: ' ' }] },
  ])('rejects a missing or ambiguous stock identity %p', async ({ items }) => {
    searchStocksMock.mockResolvedValueOnce({ items, total: items.length });
    await expect(resolveSwapStockSelectionToken(positionToken)).rejects.toThrow(
      'Stock token identity is unavailable',
    );
    expect(fetchVariantsMock).not.toHaveBeenCalled();
  });

  it.each<Partial<IMarketStockTokenVariant>>([
    { networkId: 'evm--56' },
    { contractAddress: '0x1111111111111111111111111111111111111111' },
  ])(
    'rejects identity matches on a different chain or contract %p',
    async (overrides) => {
      searchStocksMock.mockResolvedValueOnce({ items: [stock], total: 1 });
      fetchVariantsMock.mockResolvedValueOnce({
        stockId: stock.stockId,
        items: [buildVariant(overrides)],
      });
      await expect(
        resolveSwapStockSelectionToken(positionToken),
      ).rejects.toThrow('Stock token does not match the resolved stock');
    },
  );

  it('does not commit an identity-less token after a lookup failure', async () => {
    searchStocksMock.mockRejectedValueOnce(new Error('network error'));
    await expect(resolveSwapStockSelectionToken(positionToken)).rejects.toThrow(
      'network error',
    );
  });
});

function buildDetail(
  overrides: Partial<IMarketTokenDetail> = {},
): IMarketTokenDetail {
  return {
    networkId: 'evm--1',
    address: EVM_ADDRESS,
    logoUrl: 'https://example.com/apple-ondo.png',
    name: 'Apple Ondo',
    symbol: 'AAPLon',
    decimals: 18,
    price: '311.25',
    priceConverted: '2210.15',
    stock: {
      stockId: 'apple',
      subtitle: 'Apple',
      source: 'ondo',
      sourceLogoUri: 'https://example.com/ondo.png',
      isOpen: false,
    },
    ...overrides,
  };
}

function buildDetailResponse(
  token = buildDetail(),
): IMarketTokenDetailResponse {
  return {
    code: 0,
    message: '',
    data: { token, websocket: { txs: false, kline: false } },
  };
}

describe('Swap stock selection caches', () => {
  const locale = 'en-us';
  const positionToken: ISwapToken = {
    networkId: 'evm--1',
    contractAddress: EVM_ADDRESS,
    decimals: 18,
    symbol: 'AAPLon',
    balanceParsed: '0.5',
    stock: { subtitle: 'Apple', sourceLogoUri: 'https://example.com/ondo.png' },
  };
  const scope = `${getTokenIdentityKey(positionToken)}:${locale}`;
  const variantsKey = swrKeys.marketStockTokenVariants({
    stockId: 'APPLE',
    locale,
  });

  function seedDetail(
    token = buildDetail(),
    fetchedAt = Date.now(),
    tokenScope = scope,
  ) {
    swrCacheUtils.set(swrKeys.swapStockTokenDetail({ tokenScope }), {
      scope: tokenScope,
      token,
      fetchedAt,
    });
  }

  beforeEach(() => {
    searchStocksMock.mockReset();
    fetchVariantsMock.mockReset();
    fetchDetailMock.mockReset();
  });

  it('uses only a matching company variants cache for display', () => {
    const variants = [buildVariant()];
    swrCacheUtils.set(variantsKey, {
      stockId: 'APPLE',
      items: variants,
      failed: false,
    });
    expect(getCachedSwapStockDisplayVariants('apple', locale)).toBe(variants);
    expect(getCachedSwapStockDisplayVariants('GOOGL', locale)).toBeUndefined();
    swrCacheUtils.set(variantsKey, {
      stockId: 'GOOGL',
      items: variants,
      failed: false,
    });
    expect(getCachedSwapStockDisplayVariants('APPLE', locale)).toBeUndefined();
    swrCacheUtils.set(variantsKey, {
      stockId: 'APPLE',
      items: variants,
      failed: true,
    });
    expect(getCachedSwapStockDisplayVariants('APPLE', locale)).toBeUndefined();
  });

  it('publishes cold variant identity before the selected trade token detail resolves', async () => {
    const variants = [buildVariant()];
    fetchVariantsMock.mockResolvedValue({
      stockId: stock.stockId,
      items: variants,
    });
    let finishDetail: (response: IMarketTokenDetailResponse) => void = () =>
      undefined;
    fetchDetailMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finishDetail = resolve;
      }),
    );
    let publish: (variants: IMarketStockTokenVariant[]) => void = () =>
      undefined;
    const published = new Promise<IMarketStockTokenVariant[]>((resolve) => {
      publish = resolve;
    });
    const selection = fetchSwapStockSelection(
      stock,
      undefined,
      locale,
      undefined,
      publish,
    );
    expect(await published).toBe(variants);
    finishDetail(buildDetailResponse());
    await expect(selection).resolves.toMatchObject({ symbol: 'AAPLon' });
  });

  it('reuses verified contract identity without replacing account-owned token fields', async () => {
    swrCacheUtils.set(
      swrKeys.swapStockTokenIdentity({
        tokenScope: getTokenIdentityKey(positionToken),
      }),
      {
        tokenIdentity: getTokenIdentityKey(positionToken),
        stock,
        failed: false,
      },
    );
    const revisited = await resolveSwapStockSelectionToken(positionToken);
    expect(revisited).toMatchObject({
      ...positionToken,
      stock: { ...positionToken.stock, stockId: stock.stockId.toUpperCase() },
    });
    expect(searchStocksMock).not.toHaveBeenCalled();
    expect(fetchVariantsMock).not.toHaveBeenCalled();
  });

  it('uses scoped cached company data for position preview and identity even when display data is old', async () => {
    seedDetail(buildDetail(), Date.now() - 120_000);
    swrCacheUtils.set(swrKeys.marketStockDetail({ stockId: 'APPLE', locale }), {
      stockId: 'APPLE',
      data: { ...stock, stockId: 'APPLE' },
    });
    expect(getCachedSwapStockAssetPreview(positionToken, locale)).toMatchObject(
      {
        stockId: 'APPLE',
        symbol: 'AAPL',
        name: 'Apple',
        logoUrl: stock.logoUrl,
      },
    );
    await expect(
      resolveSwapStockSelectionToken(positionToken, locale),
    ).resolves.toMatchObject({
      balanceParsed: '0.5',
      stock: { stockId: 'APPLE' },
    });
    expect(searchStocksMock).not.toHaveBeenCalled();
  });

  it('never substitutes token or issuer metadata for missing asset display data', () => {
    seedDetail(buildDetail());
    expect(
      getCachedSwapStockAssetPreview(
        {
          ...positionToken,
          stock: {
            ...positionToken.stock!,
            stockId: 'APPLE',
            underlyingAssetTicker: 'AAPL',
          },
        },
        locale,
      ),
    ).toBeUndefined();
  });

  it('reuses the parent of an uncached sibling without borrowing token metadata', async () => {
    const sibling = {
      ...positionToken,
      contractAddress: '0x1111111111111111111111111111111111111111',
      symbol: 'SPCXx',
      stock: { subtitle: '', sourceLogoUri: 'https://example.com/xstocks.png' },
    };
    const asset = { ...stock, stockId: 'SPCX', symbol: 'SPCX', name: 'SpaceX' };
    seedDetail(
      buildDetail({ stock: { ...buildDetail().stock!, stockId: 'SPCX' } }),
    );
    swrCacheUtils.set(swrKeys.marketStockDetail({ stockId: 'SPCX', locale }), {
      stockId: 'SPCX',
      data: asset,
    });
    swrCacheUtils.set(
      swrKeys.marketStockTokenVariants({ stockId: 'SPCX', locale }),
      {
        stockId: 'SPCX',
        items: [
          buildVariant({ symbol: 'bSPCX' }),
          buildVariant({
            networkId: sibling.networkId,
            contractAddress: sibling.contractAddress,
            symbol: sibling.symbol,
            tokenId: 'spcx-xstocks',
          }),
        ],
        fetchedAt: Date.now() - 120_000,
      },
    );

    expect(getCachedSwapStockId(sibling, locale)).toBe('SPCX');
    expect(getCachedSwapStockAssetPreview(sibling, locale)).toEqual(asset);
    const resolved = await resolveSwapStockSelectionToken(sibling, locale);
    expect(resolved).toEqual({
      ...sibling,
      isStock: true,
      stock: { ...sibling.stock, stockId: 'SPCX', subtitle: '' },
    });
    expect(
      swrCacheUtils.get(
        swrKeys.swapStockTokenDetail({
          tokenScope: `${getTokenIdentityKey(sibling)}:${locale}`,
        }),
      ),
    ).toBeUndefined();
    expect(searchStocksMock).not.toHaveBeenCalled();
    expect(fetchDetailMock).not.toHaveBeenCalled();
  });

  it('can identify a parent from its variants without any child detail cache', () => {
    swrCacheUtils.set(variantsKey, {
      stockId: 'APPLE',
      items: [buildVariant()],
    });
    expect(getCachedSwapStockId(positionToken, locale)).toBe('APPLE');
    expect(
      getCachedSwapStockAssetPreview(positionToken, locale),
    ).toBeUndefined();
  });

  it.each([
    { locale: 'zh-cn', items: [buildVariant()] },
    { locale, items: [buildVariant({ networkId: 'evm--56' })] },
    { locale, items: [buildVariant({ contractAddress: '0xother' })] },
    { locale, items: [buildVariant()], failed: true },
    { locale, items: undefined },
    { locale, items: [buildVariant()], stockId: 'WRONG' },
  ])(
    'rejects a parent relationship with a mismatched scope or payload %p',
    (entry) => {
      swrCacheUtils.set(
        swrKeys.marketStockTokenVariants({
          stockId: 'APPLE',
          locale: entry.locale,
        }),
        { stockId: 'APPLE', ...entry },
      );
      expect(getCachedSwapStockId(positionToken, locale)).toBeUndefined();
    },
  );

  it('does not pick a parent when cached variants disagree about its identity', () => {
    for (const stockId of ['APPLE', 'OTHER']) {
      swrCacheUtils.set(swrKeys.marketStockTokenVariants({ stockId, locale }), {
        stockId,
        items: [buildVariant()],
      });
    }
    expect(getCachedSwapStockId(positionToken, locale)).toBeUndefined();
  });

  it('does not reuse identity stored under another contract scope', async () => {
    swrCacheUtils.set(
      swrKeys.swapStockTokenIdentity({
        tokenScope: getTokenIdentityKey(positionToken),
      }),
      {
        tokenIdentity: 'evm--56:another-contract:token',
        stock,
        failed: false,
      },
    );
    searchStocksMock.mockResolvedValue({ items: [stock], total: 1 });
    fetchVariantsMock.mockResolvedValue({
      stockId: stock.stockId,
      items: [buildVariant()],
    });
    await resolveSwapStockSelectionToken(positionToken, locale);
    expect(searchStocksMock).toHaveBeenCalledTimes(1);
  });

  it('opens a warm ticker using the cached default or exact issuer without serial network requests', async () => {
    swrCacheUtils.set(variantsKey, {
      stockId: 'APPLE',
      items: [buildVariant(), defaultVariant],
      defaultTokenId: defaultVariant.tokenId,
    });
    seedDetail();
    seedDetail(
      buildDetail({
        address: SOLANA_ADDRESS,
        networkId: defaultVariant.networkId,
        symbol: 'AAPLx',
        logoUrl: 'https://example.com/aapl-xstocks.png',
        stock: {
          stockId: 'APPLE',
          source: 'xstocks',
          subtitle: 'Apple',
          sourceLogoUri: 'https://example.com/xstocks.png',
        },
      }),
      Date.now(),
      `${getTokenIdentityKey({ ...defaultVariant, isNative: false })}:${locale}`,
    );
    await expect(
      fetchSwapStockSelection(stock, undefined, locale),
    ).resolves.toMatchObject({
      networkId: 'sol--101',
      symbol: 'AAPLx',
      logoURI: 'https://example.com/aapl-xstocks.png',
      stock: {
        source: 'xstocks',
        sourceLogoUri: 'https://example.com/xstocks.png',
      },
    });
    await expect(
      fetchSwapStockSelection(stock, 'AAPLon', locale),
    ).resolves.toMatchObject({
      networkId: 'evm--1',
      // The USD `price`, never the display-currency `priceConverted`.
      currency: 'usd',
      price: '311.25',
    });
    expect(fetchVariantsMock).not.toHaveBeenCalled();
    expect(fetchDetailMock).not.toHaveBeenCalled();
  });

  describe('with pay balances', () => {
    // The backend default is the Solana xStocks token; the account can only
    // pay on Ethereum, where the Ondo token lives.
    const funded = new Set(['evm--1']);
    function seedWarmTicker({ variants = true } = {}) {
      if (variants) {
        swrCacheUtils.set(variantsKey, {
          stockId: 'APPLE',
          items: [buildVariant(), defaultVariant],
          defaultTokenId: defaultVariant.tokenId,
        });
      }
      seedDetail();
      seedDetail(
        buildDetail({
          address: SOLANA_ADDRESS,
          networkId: defaultVariant.networkId,
          symbol: 'AAPLx',
        }),
        Date.now(),
        `${getTokenIdentityKey({ ...defaultVariant, isNative: false })}:${locale}`,
      );
    }

    it('offers a cached pick only once the balances for its list are known', () => {
      seedWarmTicker();
      const peek = jest.fn<ReadonlySet<string> | undefined, [string[]]>();
      const lookup = { peek, resolve: jest.fn() };
      expect(
        getCachedSwapStockSelection(
          stock,
          undefined,
          locale,
          undefined,
          lookup,
        ),
      ).toBeUndefined();
      expect(peek).toHaveBeenCalledWith(['evm--1', 'sol--101']);

      peek.mockReturnValue(funded);
      expect(
        getCachedSwapStockSelection(
          stock,
          undefined,
          locale,
          undefined,
          lookup,
        ),
      ).toMatchObject({ networkId: 'evm--1', symbol: 'AAPLon' });
      peek.mockReturnValue(new Set());
      expect(
        getCachedSwapStockSelection(
          stock,
          undefined,
          locale,
          undefined,
          lookup,
        ),
      ).toMatchObject({ networkId: 'sol--101', symbol: 'AAPLx' });
      expect(lookup.resolve).not.toHaveBeenCalled();
      // Without a lookup the pick does not depend on the account.
      expect(
        getCachedSwapStockSelection(stock, undefined, locale),
      ).toMatchObject({ networkId: 'sol--101' });
    });

    it('waits for the balances before picking from a warm list', async () => {
      seedWarmTicker();
      const resolve = jest
        .fn<Promise<ReadonlySet<string> | undefined>, [string[]]>()
        .mockResolvedValue(funded);
      await expect(
        fetchSwapStockSelection(
          stock,
          undefined,
          locale,
          undefined,
          undefined,
          { peek: jest.fn(), resolve },
        ),
      ).resolves.toMatchObject({ networkId: 'evm--1', symbol: 'AAPLon' });
      expect(resolve).toHaveBeenCalledWith(['evm--1', 'sol--101']);
      expect(fetchVariantsMock).not.toHaveBeenCalled();
    });

    it('waits for the balances of a freshly fetched list, and decides without them when they stay unknown', async () => {
      seedWarmTicker({ variants: false });
      fetchVariantsMock.mockResolvedValue({
        stockId: 'APPLE',
        items: [buildVariant(), defaultVariant],
        defaultTokenId: defaultVariant.tokenId,
      });
      const resolve = jest
        .fn<Promise<ReadonlySet<string> | undefined>, [string[]]>()
        .mockResolvedValueOnce(funded)
        .mockResolvedValueOnce(undefined);
      const lookup = { peek: jest.fn(), resolve };
      await expect(
        fetchSwapStockSelection(
          stock,
          undefined,
          locale,
          undefined,
          undefined,
          lookup,
        ),
      ).resolves.toMatchObject({ networkId: 'evm--1' });
      expect(fetchVariantsMock).toHaveBeenCalledTimes(1);
      // The wait ran out: decide without balances.
      await expect(
        fetchSwapStockSelection(
          stock,
          undefined,
          locale,
          undefined,
          undefined,
          lookup,
        ),
      ).resolves.toMatchObject({ networkId: 'sol--101' });
      expect(resolve).toHaveBeenCalledTimes(2);
    });

    it('keeps a token the user named, whatever the balances', async () => {
      seedWarmTicker();
      await expect(
        fetchSwapStockSelection(stock, 'AAPLx', locale, undefined, undefined, {
          peek: jest.fn(),
          resolve: jest.fn().mockResolvedValue(funded),
        }),
      ).resolves.toMatchObject({ networkId: 'sol--101', symbol: 'AAPLx' });
    });
  });

  it.each([
    { networkId: 'evm--56' },
    { address: '0x1111111111111111111111111111111111111111' },
    { decimals: 0, decimalsResolved: false },
    { stock: { ...buildDetail().stock!, stockId: 'TSLA' } },
  ])(
    'revalidates malformed or mismatched cached token details %p',
    async (overrides) => {
      seedDetail(buildDetail(overrides));
      fetchDetailMock.mockResolvedValue(buildDetailResponse());
      await expect(
        fetchSwapStockVariantToken(buildVariant(), stock.stockId, locale),
      ).resolves.toMatchObject({ symbol: 'AAPLon' });
      expect(fetchDetailMock).toHaveBeenCalledTimes(1);
    },
  );

  it('uses payload freshness rather than the newly written cache entry timestamp', async () => {
    seedDetail(buildDetail(), Date.now() - 61_000);
    fetchDetailMock.mockResolvedValue(buildDetailResponse());
    await fetchSwapStockVariantToken(buildVariant(), stock.stockId, locale);
    expect(fetchDetailMock).toHaveBeenCalledTimes(1);
  });

  it('revalidates variants after their existing polling window while retaining fresh token metadata', async () => {
    seedDetail();
    swrCacheUtils.set(variantsKey, {
      stockId: 'APPLE',
      items: [buildVariant()],
    });
    const now = Date.now();
    const dateNow = jest.spyOn(Date, 'now').mockReturnValue(now + 6001);
    fetchVariantsMock.mockResolvedValue({
      stockId: stock.stockId,
      items: [buildVariant()],
    });
    try {
      await fetchSwapStockSelection(stock, undefined, locale);
      expect(fetchVariantsMock).toHaveBeenCalledTimes(1);
      expect(fetchDetailMock).not.toHaveBeenCalled();
    } finally {
      dateNow.mockRestore();
    }
  });

  it('does not use a cached active default to bypass an explicit paused issuer', async () => {
    const paused = buildVariant({ isPaused: true });
    swrCacheUtils.set(variantsKey, {
      stockId: 'APPLE',
      items: [defaultVariant, paused],
      defaultTokenId: defaultVariant.tokenId,
    });
    fetchVariantsMock.mockResolvedValue({
      stockId: stock.stockId,
      items: [defaultVariant, paused],
      defaultTokenId: defaultVariant.tokenId,
    });
    await expect(
      fetchSwapStockSelection(stock, 'AAPLon', locale),
    ).rejects.toThrow('No tradable stock token');
    expect(fetchVariantsMock).toHaveBeenCalledTimes(1);
    expect(fetchDetailMock).not.toHaveBeenCalled();
  });
});

describe('selectSwapStockVariant', () => {
  it.each([undefined, '', '  ', 'Apple', 'AAPL'])(
    'honors the backend default for a stock-level query %p',
    (query) => {
      expect(
        selectSwapStockVariant({
          items: [buildVariant(), defaultVariant],
          defaultTokenId: defaultVariant.tokenId,
          query,
        }),
      ).toBe(defaultVariant);
    },
  );

  it('limits an explicit token symbol to matching variants across networks', () => {
    const ethereum = buildVariant();
    const bsc = buildVariant({
      tokenId: 'apple-ondo-bsc',
      networkId: 'evm--56',
    });
    const items = [defaultVariant, ethereum, bsc];

    expect(
      selectSwapStockVariant({
        items,
        defaultTokenId: defaultVariant.tokenId,
        query: '  aaplon  ',
      }),
    ).toBe(ethereum);
    expect(
      selectSwapStockVariant({
        items,
        defaultTokenId: bsc.tokenId,
        query: 'AAPLon',
      }),
    ).toBe(bsc);
  });

  it.each(['AAPLon', EVM_ADDRESS])(
    'does not select an unrelated default when the explicit match %s is paused',
    (query) => {
      expect(
        selectSwapStockVariant({
          items: [defaultVariant, buildVariant({ isPaused: true })],
          defaultTokenId: defaultVariant.tokenId,
          query,
        }),
      ).toBeUndefined();
    },
  );

  it('matches EVM contracts without changing case-sensitive chain behavior', () => {
    const ethereum = buildVariant();
    expect(
      selectSwapStockVariant({
        items: [defaultVariant, ethereum],
        defaultTokenId: defaultVariant.tokenId,
        query: EVM_ADDRESS.toUpperCase(),
      }),
    ).toBe(ethereum);
    expect(
      selectSwapStockVariant({
        items: [ethereum, defaultVariant],
        defaultTokenId: ethereum.tokenId,
        query: SOLANA_ADDRESS,
      }),
    ).toBe(defaultVariant);
    expect(
      selectSwapStockVariant({
        items: [ethereum, defaultVariant],
        defaultTokenId: ethereum.tokenId,
        query: SOLANA_ADDRESS.toLowerCase(),
      }),
    ).toBeUndefined();
  });

  it.each(['0x1111111111111111111111111111111111111111', 'B'.repeat(32)])(
    'does not fall back from an unmatched contract %s',
    (query) => {
      expect(
        selectSwapStockVariant({
          items: [defaultVariant],
          defaultTokenId: defaultVariant.tokenId,
          query,
        }),
      ).toBeUndefined();
    },
  );

  it.each<Partial<IMarketStockTokenVariant>>([
    { tradingEnabled: false },
    { status: 'inactive' },
    { isPaused: true },
    { tradingHours: { isPaused: true } },
  ])('skips an unavailable backend default %p', (unavailable) => {
    const fallback = buildVariant();
    const blocked = buildVariant({ ...defaultVariant, ...unavailable });

    expect(
      selectSwapStockVariant({
        items: [blocked, fallback],
        defaultTokenId: blocked.tokenId,
      }),
    ).toBe(fallback);
    expect(
      selectSwapStockVariant({
        items: [blocked],
        defaultTokenId: blocked.tokenId,
      }),
    ).toBeUndefined();
  });

  it('allows active tokens outside market hours and normalizes backend status', () => {
    const variant = buildVariant({
      status: ' ACTIVE ',
      tradingHours: { isMarketOpen: false },
    });
    expect(selectSwapStockVariant({ items: [variant] })).toBe(variant);
    expect(selectSwapStockVariant({ items: [] })).toBeUndefined();
  });
});

describe('Swap stock selection response mapping', () => {
  beforeEach(() => {
    fetchVariantsMock.mockReset();
    fetchDetailMock.mockReset();
  });

  it('maps verified token details into an executable USD stock token', async () => {
    const variant = buildVariant();
    const detail = buildDetail({ address: EVM_ADDRESS.toUpperCase() });
    fetchDetailMock.mockResolvedValueOnce(buildDetailResponse(detail));

    await expect(
      fetchSwapStockVariantToken(variant, stock.stockId),
    ).resolves.toEqual({
      networkId: variant.networkId,
      contractAddress: detail.address,
      decimals: detail.decimals,
      symbol: detail.symbol,
      name: detail.name,
      logoURI: detail.logoUrl,
      networkLogoURI: variant.networkLogoUrl,
      isNative: false,
      price: '311.25',
      currency: 'usd',
      isStock: true,
      stock: detail.stock,
    });
    expect(fetchDetailMock).toHaveBeenCalledWith(
      variant.contractAddress,
      variant.networkId,
      { autoHandleError: false, skipConvertCurrency: true },
    );
  });

  it('uses the selected variant network when legacy details omit it', async () => {
    fetchDetailMock.mockResolvedValueOnce(
      buildDetailResponse(buildDetail({ networkId: undefined })),
    );
    await expect(
      fetchSwapStockVariantToken(buildVariant(), stock.stockId),
    ).resolves.toMatchObject({
      networkId: 'evm--1',
      stock: { stockId: 'apple' },
    });
  });

  it.each<Partial<IMarketTokenDetail>>([
    { decimals: undefined },
    { decimals: -1 },
    { decimals: 1.5 },
    { decimals: Number.NaN },
    { decimals: Number.POSITIVE_INFINITY },
    { decimals: 0, decimalsResolved: false },
  ])(
    'rejects a Stock selection with unresolved decimals %p',
    async (overrides) => {
      fetchDetailMock.mockResolvedValueOnce(
        buildDetailResponse(buildDetail(overrides)),
      );
      await expect(
        fetchSwapStockVariantToken(buildVariant(), stock.stockId),
      ).rejects.toThrow('Stock token decimals are unavailable');
    },
  );

  it('accepts an authoritative zero-decimal Stock token', async () => {
    fetchDetailMock.mockResolvedValueOnce(
      buildDetailResponse(buildDetail({ decimals: 0, decimalsResolved: true })),
    );
    await expect(
      fetchSwapStockVariantToken(buildVariant(), stock.stockId),
    ).resolves.toMatchObject({ decimals: 0 });
  });

  it('matches stock identities without depending on backend casing', async () => {
    fetchDetailMock.mockResolvedValueOnce(
      buildDetailResponse(
        buildDetail({ stock: { ...buildDetail().stock!, stockId: 'APPLE' } }),
      ),
    );
    await expect(
      fetchSwapStockVariantToken(buildVariant(), 'apple'),
    ).resolves.toMatchObject({ stock: { stockId: 'APPLE' } });
  });

  it.each<Partial<IMarketTokenDetail>>([
    { networkId: 'evm--56' },
    { address: '0x1111111111111111111111111111111111111111' },
    { stock: undefined },
  ])('rejects mismatched or non-stock details %p', async (overrides) => {
    fetchDetailMock.mockResolvedValueOnce(
      buildDetailResponse(buildDetail(overrides)),
    );
    await expect(
      fetchSwapStockVariantToken(buildVariant(), stock.stockId),
    ).rejects.toThrow('Stock token detail does not match the selected variant');
  });

  it('rejects token details that belong to a different stock', async () => {
    const detail = buildDetail();
    fetchDetailMock.mockResolvedValueOnce(
      buildDetailResponse({
        ...detail,
        stock: { ...detail.stock!, stockId: 'tesla' },
      }),
    );
    await expect(
      fetchSwapStockVariantToken(buildVariant(), stock.stockId),
    ).rejects.toThrow('Stock token detail does not match the selected variant');
  });

  it('rejects Solana details with a different address case', async () => {
    fetchDetailMock.mockResolvedValueOnce(
      buildDetailResponse(
        buildDetail({
          networkId: defaultVariant.networkId,
          address: SOLANA_ADDRESS.toLowerCase(),
        }),
      ),
    );
    await expect(
      fetchSwapStockVariantToken(defaultVariant, stock.stockId),
    ).rejects.toThrow('Stock token detail does not match the selected variant');
  });

  it('rejects a non-success response even when it contains matching cached details', async () => {
    fetchDetailMock.mockResolvedValueOnce({
      ...buildDetailResponse(),
      code: 40_111,
    });
    await expect(
      fetchSwapStockVariantToken(buildVariant(), stock.stockId),
    ).rejects.toThrow('Stock token detail does not match the selected variant');
  });

  it('rejects unavailable variants before fetching their token details', async () => {
    await expect(
      fetchSwapStockVariantToken(
        buildVariant({ tradingEnabled: false }),
        stock.stockId,
      ),
    ).rejects.toThrow('Stock token is unavailable');
    expect(fetchDetailMock).not.toHaveBeenCalled();
  });

  it('carries an explicit issuer symbol through stock selection to the detail request', async () => {
    const variant = buildVariant();
    fetchVariantsMock.mockResolvedValueOnce({
      stockId: stock.stockId,
      items: [defaultVariant, variant],
      defaultTokenId: defaultVariant.tokenId,
    });
    fetchDetailMock.mockResolvedValueOnce(buildDetailResponse());

    await expect(
      fetchSwapStockSelection(stock, 'AAPLon'),
    ).resolves.toMatchObject({
      networkId: variant.networkId,
      contractAddress: variant.contractAddress,
      symbol: variant.symbol,
      isStock: true,
      stock: { stockId: stock.stockId },
    });
    expect(fetchVariantsMock).toHaveBeenCalledWith({ stockId: stock.stockId });
    expect(fetchDetailMock).toHaveBeenCalledWith(
      variant.contractAddress,
      variant.networkId,
      { autoHandleError: false, skipConvertCurrency: true },
    );
  });

  it('does not fetch an unrelated token when the explicit issuer match cannot trade', async () => {
    fetchVariantsMock.mockResolvedValueOnce({
      stockId: stock.stockId,
      items: [defaultVariant, buildVariant({ isPaused: true })],
      defaultTokenId: defaultVariant.tokenId,
    });
    await expect(fetchSwapStockSelection(stock, 'AAPLon')).rejects.toThrow(
      'No tradable stock token',
    );
    expect(fetchDetailMock).not.toHaveBeenCalled();
  });
});

describe('issuer preference in Swap stock defaults', () => {
  const ondo = buildVariant();
  const ondoBsc = buildVariant({
    tokenId: 'apple-ondo-bsc',
    networkId: 'evm--56',
    contractAddress: '0x0000000000000000000000000000000000000056',
  });
  const bStocks = buildVariant({
    tokenId: 'apple-bstocks-bsc',
    issuer: 'bStocks',
    symbol: 'AAPLB',
    networkId: 'evm--56',
    contractAddress: '0x00000000000000000000000000000000000000b5',
  });

  it('switches stocks to the remembered issuer ahead of bStocks', () => {
    expect(
      selectSwapStockVariant({
        items: [bStocks, ondo],
        preferredIssuer: 'ondo',
      }),
    ).toBe(ondo);
    expect(selectSwapStockVariant({ items: [ondo, bStocks] })).toBe(bStocks);
  });

  it('moves a restored non-bStocks token to bStocks without a preference', () => {
    expect(
      resolveSwapStockAutoVariant({
        variants: [ondo, bStocks],
        current: ondo,
      }),
    ).toBe(bStocks);
  });

  it('moves a restored token to the remembered issuer', () => {
    expect(
      resolveSwapStockAutoVariant({
        variants: [bStocks, ondo],
        current: bStocks,
        preferredIssuer: 'ondo',
      }),
    ).toBe(ondo);
  });

  it('keeps a token whose issuer already matches the rule, on any network', () => {
    expect(
      resolveSwapStockAutoVariant({
        variants: [bStocks, ondo, ondoBsc],
        current: ondoBsc,
        defaultTokenId: ondo.tokenId,
        preferredIssuer: 'ondo',
      }),
    ).toBeUndefined();
    expect(
      resolveSwapStockAutoVariant({
        variants: [ondo, bStocks],
        current: bStocks,
      }),
    ).toBeUndefined();
  });

  it('moves a paused token to a tradable token of the same issuer', () => {
    const pausedOndoBsc = { ...ondoBsc, isPaused: true };
    expect(
      resolveSwapStockAutoVariant({
        variants: [bStocks, ondo, pausedOndoBsc],
        current: pausedOndoBsc,
        preferredIssuer: 'ondo',
      }),
    ).toBe(ondo);
    // With no tradable replacement the paused token stays.
    expect(
      resolveSwapStockAutoVariant({
        variants: [pausedOndoBsc],
        current: pausedOndoBsc,
      }),
    ).toBeUndefined();
  });

  it('keeps the token when no tradable variant can replace it', () => {
    expect(
      resolveSwapStockAutoVariant({
        variants: [ondo, { ...bStocks, tradingEnabled: false }],
        current: ondo,
      }),
    ).toBeUndefined();
  });
});

describe('pay balances in Swap stock defaults', () => {
  const ondo = buildVariant();
  const ondoBsc = buildVariant({
    tokenId: 'apple-ondo-bsc',
    networkId: 'evm--56',
    contractAddress: '0x0000000000000000000000000000000000000056',
  });
  const bStocks = buildVariant({
    tokenId: 'apple-bstocks-bsc',
    issuer: 'bStocks',
    symbol: 'AAPLB',
    networkId: 'evm--56',
    contractAddress: '0x00000000000000000000000000000000000000b5',
  });
  const ethereum = new Set(['evm--1']);
  const bsc = new Set(['evm--56']);

  it('switches stocks to the variant the account can pay for', () => {
    expect(
      selectSwapStockVariant({
        items: [ondo, bStocks],
        fundedNetworkIds: ethereum,
      }),
    ).toBe(ondo);
    expect(
      selectSwapStockVariant({
        items: [ondo, bStocks],
        fundedNetworkIds: new Set(),
      }),
    ).toBe(bStocks);
  });

  it('moves a restored bStocks token to a funded network', () => {
    expect(
      resolveSwapStockAutoVariant({
        variants: [bStocks, ondo],
        current: bStocks,
        fundedNetworkIds: ethereum,
      }),
    ).toBe(ondo);
  });

  it('moves within the same issuer when only its other network is funded', () => {
    expect(
      resolveSwapStockAutoVariant({
        variants: [ondo, ondoBsc],
        current: ondo,
        preferredIssuer: 'ondo',
        fundedNetworkIds: bsc,
      }),
    ).toBe(ondoBsc);
  });

  it('keeps a token that is already on a funded network of the chosen issuer', () => {
    expect(
      resolveSwapStockAutoVariant({
        variants: [ondo, ondoBsc, bStocks],
        current: ondoBsc,
        defaultTokenId: ondo.tokenId,
        preferredIssuer: 'ondo',
        fundedNetworkIds: new Set(['evm--1', 'evm--56']),
      }),
    ).toBeUndefined();
    expect(
      resolveSwapStockAutoVariant({
        variants: [ondo, bStocks],
        current: ondo,
        fundedNetworkIds: ethereum,
      }),
    ).toBeUndefined();
  });

  it('follows the issuer rule alone when nothing is funded', () => {
    expect(
      resolveSwapStockAutoVariant({
        variants: [ondo, bStocks],
        current: ondo,
        fundedNetworkIds: new Set(),
      }),
    ).toBe(bStocks);
  });
});
