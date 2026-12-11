import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  ESwapStockChannelAsyncStatus,
  ESwapStockTradeSide,
  SWAP_STOCK_PAY_TOKEN_SCOPE_CACHE_MAX_ENTRIES,
  backfillSwapProTokenStockIdentity,
  buildStockPayTokenDisplaySeed,
  buildStockSwapTokenFromMarketListToken,
  buildStockSwapTokenFromMarketToken,
  filterStockPayTokenCandidates,
  hasValidStockBalanceForTrade,
  isStockBalanceActionReady,
  isStockBalanceInitializing,
  isStockPayTokenReadyForTradeInput,
  isStockTradeReadyForQuote,
  isSwapStockTokenKeySettled,
  resolveDisplayedStockToken,
  resolveFollowedStockToken,
  resolvePlatformDisplayedStockToken,
  resolveStockBalanceSeed,
  resolveStockBalanceSnapshot,
  resolveStockBalanceViewState,
  resolveStockChannelSwapPair,
  resolveStockExecutionTokenMetadata,
  resolveStockExecutionTokensForTradeSideSwitch,
  resolveStockExecutionTokensToSync,
  resolveStockKLineToken,
  resolveStockPayTokenDisplaySeed,
  resolveStockPayTokenState,
  resolveStockTradeInputTokenStatus,
  resolveSwapStockDefaultTokenStatus,
  settleSwapStockTokenKey,
  shouldCommitFollowedStockToken,
  shouldLoadDefaultStockToken,
  shouldRenderStockTradeInputSkeleton,
  shouldResetStockTradeReceiveAmount,
  shouldResetStockTradeSideForMarketEntry,
  shouldSyncControlledStockTokenMetadata,
  shouldSyncStockExecutionTokenMetadata,
  upsertSwapStockPayTokenScopeCache,
} from './swapStockChannelUtils';

const usdcToken: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0xusdc',
  symbol: 'USDC',
  decimals: 6,
};

const usdtToken: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0xusdt',
  symbol: 'USDT',
  decimals: 6,
};

const usdcPayToken = {
  ...usdcToken,
  speedSwapDefaultAmount: [],
};

const usdtPayToken = {
  ...usdtToken,
  speedSwapDefaultAmount: [],
};

const ethToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '',
  symbol: 'ETH',
  decimals: 18,
  isNative: true,
};

const appleStockToken: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0xaapl',
  symbol: 'AAPL',
  decimals: 18,
  isStock: true,
};

const micronStockToken: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0xmu',
  symbol: 'MU',
  decimals: 18,
  isStock: true,
};

describe('swapStockChannelUtils', () => {
  it('loads the default stock when no stock token has been selected', () => {
    expect(
      shouldLoadDefaultStockToken({
        selectedStockTokenKey: '',
      }),
    ).toBe(true);
  });

  it('does not replace stock-owned state with the default stock', () => {
    expect(
      shouldLoadDefaultStockToken({
        selectedStockTokenKey: appleStockToken.contractAddress ?? '',
      }),
    ).toBe(false);
  });

  it('syncs only resolved decimals for the same controlled Stock token', () => {
    expect(
      shouldSyncControlledStockTokenMetadata({
        currentStockToken: { ...appleStockToken, decimals: 0 },
        controlledStockToken: appleStockToken,
      }),
    ).toBe(true);
    expect(
      shouldSyncControlledStockTokenMetadata({
        currentStockToken: appleStockToken,
        controlledStockToken: { ...appleStockToken, decimals: 0 },
      }),
    ).toBe(false);
    expect(
      shouldSyncControlledStockTokenMetadata({
        currentStockToken: { ...appleStockToken, decimals: 0 },
        controlledStockToken: micronStockToken,
      }),
    ).toBe(false);
  });

  it('keeps default Stock selection pending while config or token scope is unsettled', () => {
    const baseParams = {
      hasSelectableToken: false,
      hasStockCategory: true,
      marketBasicConfigLoading: false,
      requestScope: '1:stocks',
      resultScope: '1:stocks',
      shouldLoad: true,
    };
    const coldStartStatuses = [
      resolveSwapStockDefaultTokenStatus({
        ...baseParams,
        marketBasicConfigLoading: undefined,
        requestScope: '1:',
        resultScope: '',
      }),
      resolveSwapStockDefaultTokenStatus({
        ...baseParams,
        marketBasicConfigLoading: true,
        requestScope: '1:',
        resultScope: '',
      }),
      resolveSwapStockDefaultTokenStatus({
        ...baseParams,
        isLoading: false,
        resultScope: '1:',
      }),
      resolveSwapStockDefaultTokenStatus({
        ...baseParams,
        isLoading: true,
      }),
      resolveSwapStockDefaultTokenStatus({
        ...baseParams,
        hasSelectableToken: true,
        isLoading: false,
      }),
    ];

    expect(coldStartStatuses).toEqual([
      ESwapStockChannelAsyncStatus.Initializing,
      ESwapStockChannelAsyncStatus.Initializing,
      ESwapStockChannelAsyncStatus.Initializing,
      ESwapStockChannelAsyncStatus.Initializing,
      ESwapStockChannelAsyncStatus.Initializing,
    ]);
    expect(coldStartStatuses).not.toContain(ESwapStockChannelAsyncStatus.Empty);
  });

  it('settles when Market config finishes without a Stock category', () => {
    expect(
      resolveSwapStockDefaultTokenStatus({
        hasSelectableToken: false,
        hasStockCategory: false,
        isLoading: false,
        marketBasicConfigLoading: false,
        requestScope: '1:',
        resultScope: '1:',
        shouldLoad: true,
      }),
    ).toBe(ESwapStockChannelAsyncStatus.Empty);
  });

  it('settles default Stock selection only for the current empty scope', () => {
    expect(
      resolveSwapStockDefaultTokenStatus({
        hasSelectableToken: false,
        hasStockCategory: true,
        isLoading: false,
        marketBasicConfigLoading: false,
        requestScope: '1:stocks',
        resultScope: '1:stocks',
        shouldLoad: true,
      }),
    ).toBe(ESwapStockChannelAsyncStatus.Empty);
    expect(
      resolveSwapStockDefaultTokenStatus({
        hasSelectableToken: false,
        hasStockCategory: true,
        isLoading: false,
        marketBasicConfigLoading: false,
        requestScope: '0:stocks',
        resultScope: '1:stocks',
        shouldLoad: false,
      }),
    ).toBe(ESwapStockChannelAsyncStatus.Idle);
  });

  it('filters stock pay token candidates to USDC and USDT only', () => {
    expect(
      filterStockPayTokenCandidates([ethToken, usdcToken, usdtToken]).map(
        (token) => token.symbol,
      ),
    ).toEqual(['USDC', 'USDT']);
  });

  it('fails closed when the speed config has no USDC or USDT pay token', () => {
    expect(filterStockPayTokenCandidates([ethToken])).toEqual([]);
  });

  it('restores the persisted pay token as a display seed before execution state is ready', () => {
    expect(
      resolveStockPayTokenDisplaySeed({
        candidates: [usdcPayToken, usdtPayToken],
        persistedTokenKey: 'evm--56:0xusdt:token',
      }),
    ).toBe(usdtPayToken);
  });

  it('restores a full persisted pay-token seed while live candidates are unavailable', () => {
    expect(
      resolveStockPayTokenDisplaySeed({
        allowPersistedTokenFallback: true,
        candidates: [],
        persistedToken: usdtToken,
      }),
    ).toBe(usdtToken);
  });

  it('reconciles a persisted display seed to the live pay-token candidate', () => {
    expect(
      resolveStockPayTokenDisplaySeed({
        candidates: [usdcPayToken, usdtPayToken],
        persistedToken: usdtToken,
      }),
    ).toBe(usdtPayToken);
  });

  it('ignores an unsupported persisted display seed', () => {
    expect(
      resolveStockPayTokenDisplaySeed({
        allowPersistedTokenFallback: true,
        candidates: [],
        persistedToken: ethToken,
      }),
    ).toBeUndefined();
  });

  it('drops the persisted display seed after live candidates settle empty', () => {
    expect(
      resolveStockPayTokenDisplaySeed({
        allowPersistedTokenFallback: false,
        candidates: [],
        persistedToken: usdtToken,
      }),
    ).toBeUndefined();
  });

  it('stores only presentation fields in the persisted pay-token seed', () => {
    expect(
      buildStockPayTokenDisplaySeed({
        ...usdtToken,
        accountAddress: '0xaccount',
        balanceParsed: '10',
        fiatValue: '10',
        logoURI: 'https://example.com/usdt.png',
        networkLogoURI: 'https://example.com/bsc.png',
        price: '1',
      }),
    ).toEqual({
      networkId: 'evm--56',
      contractAddress: '0xusdt',
      decimals: 6,
      isNative: undefined,
      symbol: 'USDT',
      name: undefined,
      logoURI: 'https://example.com/usdt.png',
      networkLogoURI: 'https://example.com/bsc.png',
    });
  });

  it('keeps the selected pay token ahead of the persisted display preference', () => {
    expect(
      resolveStockPayTokenDisplaySeed({
        candidates: [usdcPayToken, usdtPayToken],
        persistedTokenKey: 'evm--56:0xusdt:token',
        selectedToken: usdcToken,
      }),
    ).toBe(usdcPayToken);
  });

  it('resolves a buy-side stock execution pair from swap selected tokens', () => {
    expect(
      resolveStockChannelSwapPair({
        fromToken: usdcToken,
        toToken: appleStockToken,
      }),
    ).toEqual({
      stockToken: appleStockToken,
      payToken: usdcToken,
      tradeSide: ESwapStockTradeSide.Buy,
    });
  });

  it('resolves a sell-side stock execution pair from swap selected tokens', () => {
    expect(
      resolveStockChannelSwapPair({
        fromToken: appleStockToken,
        toToken: usdtToken,
      }),
    ).toEqual({
      stockToken: appleStockToken,
      payToken: usdtToken,
      tradeSide: ESwapStockTradeSide.Sell,
    });
  });

  it('does not resolve ordinary swap tokens as a stock execution pair', () => {
    expect(
      resolveStockChannelSwapPair({
        fromToken: ethToken,
        toToken: usdcToken,
      }),
    ).toEqual({});
  });

  it('keeps the stock K-line token from the stable selected owner', () => {
    expect(
      resolveStockKLineToken({
        stockSelectedToken: appleStockToken,
        executionFromToken: usdcToken,
        fromToken: usdcToken,
        toToken: usdcToken,
      }),
    ).toBe(appleStockToken);
  });

  it('falls back to the stock execution pair for the K-line token', () => {
    expect(
      resolveStockKLineToken({
        executionFromToken: usdcToken,
        executionToToken: appleStockToken,
        fromToken: ethToken,
        toToken: usdcToken,
      }),
    ).toBe(appleStockToken);
  });

  it('falls back to the visible stock pair when execution tokens have no stock', () => {
    expect(
      resolveStockKLineToken({
        executionFromToken: ethToken,
        executionToToken: usdcToken,
        fromToken: usdtToken,
        toToken: appleStockToken,
      }),
    ).toBe(appleStockToken);
  });

  it('resets only the derived receive amount when selecting another stock token', () => {
    expect(
      shouldResetStockTradeReceiveAmount({
        previousStockToken: appleStockToken,
        nextStockToken: micronStockToken,
        resetReceiveAmount: true,
      }),
    ).toBe(true);
  });

  it('keeps stock trade amounts when the selected stock token is unchanged', () => {
    expect(
      shouldResetStockTradeReceiveAmount({
        previousStockToken: appleStockToken,
        nextStockToken: appleStockToken,
        resetReceiveAmount: true,
      }),
    ).toBe(false);
  });

  it('keeps stock trade amounts for initial stock selection or non-reset paths', () => {
    expect(
      shouldResetStockTradeReceiveAmount({
        nextStockToken: appleStockToken,
        resetReceiveAmount: true,
      }),
    ).toBe(false);
    expect(
      shouldResetStockTradeReceiveAmount({
        previousStockToken: appleStockToken,
        nextStockToken: micronStockToken,
      }),
    ).toBe(false);
  });

  it('marks the buy-side pay token ready only after it belongs to the active stock pay-token candidates', () => {
    expect(
      isStockPayTokenReadyForTradeInput({
        payToken: usdcToken,
        payTokenStatus: ESwapStockChannelAsyncStatus.Ready,
        selectablePayTokens: [usdtPayToken],
        stockIdentityReady: true,
      }),
    ).toBe(false);

    expect(
      isStockPayTokenReadyForTradeInput({
        payToken: usdcToken,
        payTokenStatus: ESwapStockChannelAsyncStatus.Ready,
        selectablePayTokens: [usdcPayToken, usdtPayToken],
        stockIdentityReady: true,
      }),
    ).toBe(true);
  });

  it('marks the buy-side pay token not ready while stock or pay-token state is still initializing', () => {
    expect(
      isStockPayTokenReadyForTradeInput({
        payToken: usdcToken,
        payTokenStatus: ESwapStockChannelAsyncStatus.Ready,
        selectablePayTokens: [usdcPayToken],
        stockIdentityReady: false,
      }),
    ).toBe(false);

    expect(
      isStockPayTokenReadyForTradeInput({
        payToken: usdcToken,
        payTokenStatus: ESwapStockChannelAsyncStatus.Initializing,
        selectablePayTokens: [usdcPayToken],
        stockIdentityReady: true,
      }),
    ).toBe(false);
  });

  it('keeps Stock quote execution ready when only market detail is unavailable', () => {
    expect(
      isStockTradeReadyForQuote({
        currentStockToken: appleStockToken,
        marketStatusStatus: ESwapStockChannelAsyncStatus.Empty,
        payToken: usdcToken,
        payTokenStatus: ESwapStockChannelAsyncStatus.Ready,
        stockTokenStatus: ESwapStockChannelAsyncStatus.Ready,
      }),
    ).toBe(true);
  });

  it('keeps Stock quote execution ready while the market is closed (OK-58986)', () => {
    // Providers may still fill from on-chain liquidity outside US sessions —
    // the quote response, not the market status, decides whether it trades.
    expect(
      isStockTradeReadyForQuote({
        currentStockToken: appleStockToken,
        marketStatusStatus: ESwapStockChannelAsyncStatus.Ready,
        payToken: usdcToken,
        payTokenStatus: ESwapStockChannelAsyncStatus.Ready,
        stockTokenStatus: ESwapStockChannelAsyncStatus.Ready,
      }),
    ).toBe(true);
  });

  it('waits for the initial Stock market detail request to settle', () => {
    expect(
      isStockTradeReadyForQuote({
        currentStockToken: appleStockToken,
        marketStatusStatus: ESwapStockChannelAsyncStatus.Initializing,
        payToken: usdcToken,
        payTokenStatus: ESwapStockChannelAsyncStatus.Ready,
        stockTokenStatus: ESwapStockChannelAsyncStatus.Ready,
      }),
    ).toBe(false);
  });

  it('keeps a display-only cached pay token out of execution until live readiness', () => {
    expect(
      resolveStockExecutionTokensToSync({
        currentFromToken: usdtToken,
        currentToToken: appleStockToken,
        payToken: usdcToken,
        readyForQuote: false,
        stockToken: appleStockToken,
        tradeSide: ESwapStockTradeSide.Buy,
      }),
    ).toBeUndefined();

    expect(
      resolveStockExecutionTokensToSync({
        currentFromToken: usdcToken,
        currentToToken: appleStockToken,
        payToken: usdtToken,
        readyForQuote: true,
        stockToken: appleStockToken,
        tradeSide: ESwapStockTradeSide.Buy,
      }),
    ).toEqual({
      fromToken: usdtToken,
      toToken: appleStockToken,
    });
  });

  it('refreshes Stock execution metadata from an identity-matched token detail', () => {
    const cachedStockToken = {
      ...appleStockToken,
      decimals: 0,
    };
    const tokenDetail = {
      ...appleStockToken,
      balanceParsed: '0.168058487842240859',
    };

    expect(
      resolveStockExecutionTokenMetadata({
        token: cachedStockToken,
        tokenDetail,
      }),
    ).toEqual(appleStockToken);
    expect(
      resolveStockExecutionTokenMetadata({
        token: cachedStockToken,
        tokenDetail: {
          ...tokenDetail,
          contractAddress: micronStockToken.contractAddress,
        },
      }),
    ).toBeUndefined();
  });

  it.each([ESwapStockTradeSide.Buy, ESwapStockTradeSide.Sell])(
    'syncs both Stock multipliers for the same pair on %s',
    (tradeSide) => {
      const stockToken = { ...appleStockToken, balanceMultiplier: '2' };
      const payToken = { ...usdcToken, balanceMultiplier: '1.5' };
      const isBuy = tradeSide === ESwapStockTradeSide.Buy;
      const fromToken = isBuy ? payToken : stockToken;
      const toToken = isBuy ? stockToken : payToken;
      const params = { tradeSide, payToken, stockToken, readyForQuote: true };
      expect(
        resolveStockExecutionTokensToSync({
          ...params,
          currentFromToken: { ...fromToken, balanceMultiplier: '1' },
          currentToToken: toToken,
        }),
      ).toEqual({ fromToken, toToken });
      expect(
        resolveStockExecutionTokensToSync({
          ...params,
          currentFromToken: fromToken,
          currentToToken: { ...toToken, balanceMultiplier: '1' },
        }),
      ).toEqual({ fromToken, toToken });
      expect(
        resolveStockExecutionTokensToSync({
          ...params,
          currentFromToken: {
            ...fromToken,
            balanceMultiplier: isBuy ? '1.50' : '2.0',
          },
          currentToToken: { ...toToken, price: '99' },
        }),
      ).toBeUndefined();
    },
  );

  it('ignores market status polling changes without losing execution metadata updates', () => {
    const token = {
      ...appleStockToken,
      stock: { stockId: 'AAPL', subtitle: 'Apple', sourceLogoUri: '' },
    };
    const tokenDetail = {
      ...token,
      stock: {
        ...token.stock,
        isOpen: false,
        description: 'opens soon',
        nextOpenMinutes: 42,
        isPaused: true,
        pausedUpdatedAt: '2026-10-14T08:00:00Z',
        priceUpdatedAt: '2026-10-14T08:00:00Z',
      },
    };
    expect(shouldSyncStockExecutionTokenMetadata({ token, tokenDetail })).toBe(
      false,
    );
    expect(
      shouldSyncStockExecutionTokenMetadata({
        token,
        tokenDetail: { ...tokenDetail, decimals: 6 },
      }),
    ).toBe(true);
    expect(
      shouldSyncStockExecutionTokenMetadata({
        token,
        tokenDetail: {
          ...tokenDetail,
          contractAddress: micronStockToken.contractAddress,
        },
      }),
    ).toBe(false);
  });

  it.each([
    'stockId',
    'subtitle',
    'source',
    'underlyingAssetTicker',
    'underlyingAssetName',
    'tokenToAssetRatio',
  ] as const)('syncs new Stock execution metadata for %s', (field) => {
    const token = {
      ...appleStockToken,
      stock: { subtitle: 'Apple', sourceLogoUri: '' },
    };
    expect(
      shouldSyncStockExecutionTokenMetadata({
        token,
        tokenDetail: {
          ...token,
          stock: { ...token.stock, [field]: 'changed' },
        },
      }),
    ).toBe(true);
    expect(
      shouldSyncStockExecutionTokenMetadata({
        token,
        tokenDetail: { ...token, stock: { ...token.stock, [field]: ' ' } },
      }),
    ).toBe(false);
  });

  it('backfills incomplete Stock metadata from an identity-matched token detail', () => {
    const stock = {
      subtitle: '苹果',
      sourceLogoUri: '',
      underlyingAssetTicker: 'AAPL',
    };

    expect(
      resolveStockExecutionTokenMetadata({
        token: {
          ...appleStockToken,
          stock: {
            ...stock,
            subtitle: '',
          },
        },
        tokenDetail: {
          ...appleStockToken,
          stock,
        },
      }),
    ).toEqual({
      ...appleStockToken,
      stock,
    });
  });

  it('preserves cached Stock labels when token detail metadata is partial', () => {
    const cachedStock = {
      subtitle: '苹果',
      sourceLogoUri: 'https://example.com/source.png',
      underlyingAssetName: 'Apple Inc.',
      underlyingAssetTicker: 'AAPL',
      isOpen: true,
    };

    expect(
      resolveStockExecutionTokenMetadata({
        token: {
          ...appleStockToken,
          stock: cachedStock,
        },
        tokenDetail: {
          ...appleStockToken,
          stock: {
            subtitle: ' ',
            sourceLogoUri: '',
            isOpen: false,
          },
        },
      }),
    ).toEqual({
      ...appleStockToken,
      stock: {
        ...cachedStock,
        isOpen: false,
      },
    });
  });

  it('backfills the stock id even when the localized subtitle has not changed', () => {
    const cachedToken = {
      ...appleStockToken,
      stock: { subtitle: 'Apple', sourceLogoUri: '' },
    };
    expect(
      resolveStockExecutionTokenMetadata({
        token: cachedToken,
        tokenDetail: {
          ...cachedToken,
          stock: { ...cachedToken.stock, stockId: 'AAPL' },
        },
      }),
    ).toEqual({
      ...cachedToken,
      stock: { ...cachedToken.stock, stockId: 'AAPL' },
    });
  });

  it('keeps the current token reference when partial Stock detail adds no data', () => {
    const cachedToken = {
      ...appleStockToken,
      stock: {
        subtitle: '苹果',
        sourceLogoUri: 'https://example.com/source.png',
      },
    };

    expect(
      resolveStockExecutionTokenMetadata({
        token: cachedToken,
        tokenDetail: {
          ...appleStockToken,
          stock: {
            subtitle: '',
            sourceLogoUri: '',
          },
        },
      }),
    ).toBe(cachedToken);
  });

  it('resyncs Stock execution tokens when only authoritative metadata changes', () => {
    const cachedStockToken = {
      ...appleStockToken,
      decimals: 0,
    };

    expect(
      resolveStockExecutionTokensToSync({
        currentFromToken: cachedStockToken,
        currentToToken: usdcToken,
        payToken: usdcToken,
        readyForQuote: true,
        stockToken: appleStockToken,
        tradeSide: ESwapStockTradeSide.Sell,
      }),
    ).toEqual({
      fromToken: appleStockToken,
      toToken: usdcToken,
    });
  });

  it('does not build trade-side execution tokens without a live pay token', () => {
    expect(
      resolveStockExecutionTokensForTradeSideSwitch({
        stockToken: appleStockToken,
      }),
    ).toBeUndefined();
    expect(
      resolveStockExecutionTokensForTradeSideSwitch({
        payToken: usdcPayToken,
        stockToken: appleStockToken,
      }),
    ).toEqual({
      payToken: usdcPayToken,
      stockToken: appleStockToken,
    });
  });

  it('bounds account-scoped pay-token caches and retains recent writes', () => {
    let cache: Record<string, string> = {};
    for (
      let index = 0;
      index <= SWAP_STOCK_PAY_TOKEN_SCOPE_CACHE_MAX_ENTRIES;
      index += 1
    ) {
      cache = upsertSwapStockPayTokenScopeCache({
        cache,
        scope: `scope-${index}`,
        value: `token-${index}`,
      });
    }

    expect(Object.keys(cache)).toHaveLength(
      SWAP_STOCK_PAY_TOKEN_SCOPE_CACHE_MAX_ENTRIES,
    );
    expect(cache['scope-0']).toBeUndefined();
    expect(cache['scope-1']).toBe('token-1');
    expect(cache[`scope-${SWAP_STOCK_PAY_TOKEN_SCOPE_CACHE_MAX_ENTRIES}`]).toBe(
      `token-${SWAP_STOCK_PAY_TOKEN_SCOPE_CACHE_MAX_ENTRIES}`,
    );

    cache = upsertSwapStockPayTokenScopeCache({
      cache,
      scope: 'scope-1',
      value: 'token-1-updated',
    });
    expect(Object.keys(cache).at(-1)).toBe('scope-1');
    expect(cache['scope-1']).toBe('token-1-updated');
  });

  it('keeps the buy-side pay token visible during non-initial readiness refreshes', () => {
    expect(
      shouldRenderStockTradeInputSkeleton({
        inputTokenStatus: ESwapStockChannelAsyncStatus.Initializing,
        inputTokenReady: false,
        inputTokenVisible: false,
        isBuySide: true,
      }),
    ).toBe(true);

    expect(
      shouldRenderStockTradeInputSkeleton({
        inputTokenStatus: ESwapStockChannelAsyncStatus.Initializing,
        inputTokenReady: false,
        inputTokenVisible: true,
        isBuySide: true,
      }),
    ).toBe(false);
  });

  it('uses an ordinary Swap pay token only as a selection hint until Stock confirms it', () => {
    const initializingState = resolveStockPayTokenState({
      swapPairToken: usdcToken,
    });
    expect(initializingState).toEqual({
      displayToken: undefined,
      selectionToken: usdcToken,
    });

    expect(
      resolveStockPayTokenState({
        liveToken: usdcPayToken,
        swapPairToken: usdcToken,
      }),
    ).toEqual({
      displayToken: usdcPayToken,
      selectionToken: usdcToken,
    });

    expect(
      resolveStockPayTokenState({
        coldStartToken: usdtToken,
        swapPairToken: usdcToken,
      }),
    ).toEqual({
      displayToken: usdtToken,
      selectionToken: usdtToken,
    });
  });

  it('keeps the buy-side input initializing until the stock identity is ready', () => {
    expect(
      resolveStockTradeInputTokenStatus({
        isBuySide: true,
        payTokenStatus: ESwapStockChannelAsyncStatus.Idle,
        stockTokenStatus: ESwapStockChannelAsyncStatus.Initializing,
      }),
    ).toBe(ESwapStockChannelAsyncStatus.Initializing);
    expect(
      resolveStockTradeInputTokenStatus({
        isBuySide: true,
        payTokenStatus: ESwapStockChannelAsyncStatus.Idle,
        stockTokenStatus: ESwapStockChannelAsyncStatus.Ready,
      }),
    ).toBe(ESwapStockChannelAsyncStatus.Initializing);
  });

  it('settles the buy-side input only after its owning state settles', () => {
    expect(
      resolveStockTradeInputTokenStatus({
        isBuySide: true,
        payTokenStatus: ESwapStockChannelAsyncStatus.Idle,
        stockTokenStatus: ESwapStockChannelAsyncStatus.Empty,
      }),
    ).toBe(ESwapStockChannelAsyncStatus.Empty);
    expect(
      resolveStockTradeInputTokenStatus({
        isBuySide: true,
        payTokenStatus: ESwapStockChannelAsyncStatus.Empty,
        stockTokenStatus: ESwapStockChannelAsyncStatus.Ready,
      }),
    ).toBe(ESwapStockChannelAsyncStatus.Empty);
    expect(
      resolveStockTradeInputTokenStatus({
        isBuySide: true,
        payTokenStatus: ESwapStockChannelAsyncStatus.Ready,
        stockTokenStatus: ESwapStockChannelAsyncStatus.Ready,
      }),
    ).toBe(ESwapStockChannelAsyncStatus.Ready);
  });

  it('keeps the sell-side input owned by the stock-token status', () => {
    expect(
      resolveStockTradeInputTokenStatus({
        isBuySide: false,
        payTokenStatus: ESwapStockChannelAsyncStatus.Ready,
        stockTokenStatus: ESwapStockChannelAsyncStatus.Initializing,
      }),
    ).toBe(ESwapStockChannelAsyncStatus.Initializing);
  });

  it('shows Stock balance loading only before the first scoped balance lands', () => {
    expect(
      isStockBalanceInitializing({
        balance: undefined,
        requestPending: true,
      }),
    ).toBe(true);
    expect(
      isStockBalanceInitializing({
        balance: '12.34',
        requestPending: true,
      }),
    ).toBe(false);
    expect(
      isStockBalanceInitializing({
        balance: '0',
        requestPending: true,
      }),
    ).toBe(false);
  });

  it('accepts only finite non-negative live balances for Stock trading', () => {
    expect(hasValidStockBalanceForTrade('0')).toBe(true);
    expect(hasValidStockBalanceForTrade('1.25')).toBe(true);
    expect(hasValidStockBalanceForTrade(undefined)).toBe(false);
    expect(hasValidStockBalanceForTrade('')).toBe(false);
    expect(hasValidStockBalanceForTrade('invalid')).toBe(false);
    expect(hasValidStockBalanceForTrade('-1')).toBe(false);
  });

  it('uses a Stock balance seed only when it belongs to the active account', () => {
    const tokenWithBalanceOwner: ISwapToken = {
      ...usdcToken,
      accountAddress: '0xAccountA',
      balanceParsed: '0.24',
    };

    expect(
      resolveStockBalanceSeed({
        hasActiveAccount: true,
        networkAccountAddress: '0xaccounta',
        token: tokenWithBalanceOwner,
      }),
    ).toBe('0.24');
    expect(
      resolveStockBalanceSeed({
        hasActiveAccount: true,
        networkAccountAddress: '0xAccountB',
        token: tokenWithBalanceOwner,
      }),
    ).toBeUndefined();
    expect(
      resolveStockBalanceSeed({
        hasActiveAccount: true,
        token: tokenWithBalanceOwner,
      }),
    ).toBeUndefined();
    expect(
      resolveStockBalanceSeed({
        hasActiveAccount: true,
        networkAccountAddress: '0xAccountA',
        token: {
          ...usdcToken,
          balanceParsed: '0.24',
        },
      }),
    ).toBeUndefined();
  });

  it('keeps an unscoped Stock balance seed when no account is active', () => {
    expect(
      resolveStockBalanceSeed({
        hasActiveAccount: false,
        token: {
          ...usdcToken,
          balanceParsed: '0.24',
        },
      }),
    ).toBe('0.24');
  });

  it('keeps a scoped Stock balance visible from seed through authoritative refresh', () => {
    const seededSnapshot = resolveStockBalanceSnapshot({
      ownerScope: 'account-1:usdc',
      seededBalance: '0.24',
      seededTokenDetail: usdcToken,
    });
    expect(seededSnapshot).toEqual({
      ownerScope: 'account-1:usdc',
      balance: '0.24',
      tokenDetail: usdcToken,
      unverified: true,
    });

    expect(
      resolveStockBalanceSnapshot({
        ownerScope: 'account-1:usdc',
        previousSnapshot: seededSnapshot,
        seededBalance: '0.10',
      }),
    ).toBe(seededSnapshot);

    expect(
      resolveStockBalanceSnapshot({
        authoritativeBalance: '0.25',
        authoritativeTokenDetail: usdcToken,
        ownerScope: 'account-1:usdc',
        previousSnapshot: seededSnapshot,
      }),
    ).toEqual({
      ownerScope: 'account-1:usdc',
      balance: '0.25',
      tokenDetail: usdcToken,
      unverified: false,
    });
  });

  it('marks a retained Stock balance unverified after a settled refresh failure', () => {
    const previousSnapshot = {
      ownerScope: 'account-1:usdc',
      balance: '0.24',
      tokenDetail: usdcToken,
      unverified: false,
    };

    expect(
      resolveStockBalanceSnapshot({
        ownerScope: 'account-1:usdc',
        previousSnapshot,
        requestSettled: false,
      }),
    ).toBe(previousSnapshot);

    expect(
      resolveStockBalanceSnapshot({
        ownerScope: 'account-1:usdc',
        previousSnapshot,
        requestSettled: true,
      }),
    ).toEqual({ ...previousSnapshot, unverified: true });
  });

  it('does not reuse a Stock balance snapshot across owner scopes', () => {
    expect(
      resolveStockBalanceSnapshot({
        ownerScope: 'account-2:usdc',
        previousSnapshot: {
          ownerScope: 'account-1:usdc',
          balance: '0.24',
          tokenDetail: usdcToken,
          unverified: true,
        },
      }),
    ).toBeUndefined();
  });

  it('keeps cached and seeded balances display-only until live balance is ready', () => {
    expect(
      resolveStockBalanceViewState({
        balanceSnapshot: {
          ownerScope: 'account-1:usdc',
          balance: '0.24',
          tokenDetail: usdcToken,
          unverified: true,
        },
        cachedDisplayBalance: '0.24',
      }),
    ).toEqual({
      balance: undefined,
      displayBalance: '0.24',
      tokenDetail: usdcToken,
    });

    expect(
      resolveStockBalanceViewState({
        authoritativeBalance: '0.25',
        balanceSnapshot: {
          ownerScope: 'account-1:usdc',
          balance: '0.25',
          tokenDetail: usdcToken,
          unverified: false,
        },
        cachedDisplayBalance: '0.24',
      }),
    ).toEqual({
      balance: '0.25',
      displayBalance: '0.25',
      tokenDetail: usdcToken,
    });
  });

  it('keeps balance actions unavailable until authoritative execution state is ready', () => {
    expect(
      isStockBalanceActionReady({
        authoritativeBalance: undefined,
        authoritativeStockToken: appleStockToken,
        isBuySide: false,
      }),
    ).toBe(false);
    expect(
      isStockBalanceActionReady({
        authoritativeBalance: '0.24',
        isBuySide: false,
      }),
    ).toBe(false);
    expect(
      isStockBalanceActionReady({
        authoritativeBalance: '0.24',
        authoritativeStockToken: appleStockToken,
        isBuySide: false,
      }),
    ).toBe(true);
    expect(
      isStockBalanceActionReady({
        authoritativeBalance: '0.24',
        isBuySide: true,
      }),
    ).toBe(true);
  });

  it('keeps sell-side stock input skeleton tied to full readiness', () => {
    expect(
      shouldRenderStockTradeInputSkeleton({
        inputTokenStatus: ESwapStockChannelAsyncStatus.Initializing,
        inputTokenReady: false,
        inputTokenVisible: true,
        isBuySide: false,
      }),
    ).toBe(true);
  });

  it('stops showing the Stock input skeleton after an empty state lands', () => {
    expect(
      shouldRenderStockTradeInputSkeleton({
        inputTokenStatus: ESwapStockChannelAsyncStatus.Empty,
        inputTokenReady: false,
        inputTokenVisible: false,
        isBuySide: true,
      }),
    ).toBe(false);
    expect(
      shouldRenderStockTradeInputSkeleton({
        inputTokenStatus: ESwapStockChannelAsyncStatus.Empty,
        inputTokenReady: false,
        inputTokenVisible: true,
        isBuySide: false,
      }),
    ).toBe(false);
  });

  it.each([undefined, Number.NaN, -1, 1.5])(
    'does not build a stock swap token with unresolved precision %s',
    (decimals) => {
      expect(
        buildStockSwapTokenFromMarketToken({
          id: 'aapl',
          address: '0xaapl',
          networkId: 'evm--56',
          symbol: 'AAPL',
          name: 'Apple',
          decimals,
          price: 100,
          change24h: 0,
          marketCap: 0,
          liquidity: 0,
          transactions: 0,
          uniqueTraders: 0,
          holders: 0,
          turnover: 0,
          tokenImageUri: '',
          networkLogoUri: '',
        }),
      ).toBeUndefined();
    },
  );

  it('marks only stock market tokens as stock swap tokens', () => {
    const stock = {
      subtitle: 'Stock',
      sourceLogoUri: '',
      underlyingAssetTicker: 'AAPL',
    };
    const stockToken = buildStockSwapTokenFromMarketListToken({
      address: '0xaapl',
      networkId: 'evm--56',
      symbol: 'AAPL',
      name: 'Apple',
      decimals: 18,
      price: '100',
      stock,
    });

    expect(stockToken?.isStock).toBe(true);
    expect(stockToken).toMatchObject({
      price: '100',
      currency: 'usd',
      stock,
    });

    expect(
      buildStockSwapTokenFromMarketToken({
        id: 'aapl',
        address: '0xaapl',
        networkId: 'evm--56',
        symbol: 'AAPL',
        name: 'Apple',
        decimals: 18,
        price: 100,
        change24h: 0,
        marketCap: 0,
        liquidity: 0,
        transactions: 0,
        uniqueTraders: 0,
        holders: 0,
        turnover: 0,
        tokenImageUri: '',
        networkLogoUri: '',
        stock,
      }),
    ).toMatchObject({ isStock: true, stock });

    expect(
      buildStockSwapTokenFromMarketListToken({
        address: '0xaapl',
        networkId: 'evm--56',
        symbol: 'AAPL',
        name: 'Apple',
        decimals: 18,
        stock: {
          subtitle: 'Stock',
          sourceLogoUri: '',
          underlyingAssetTicker: 'AAPL',
        },
      })?.isStock,
    ).toBe(true);
  });
});

describe('backfillSwapProTokenStockIdentity', () => {
  const stockDetail = {
    networkId: 'evm--56',
    address: '0xstock',
    stock: {
      subtitle: 'Stock',
      sourceLogoUri: '',
      underlyingAssetTicker: 'AAPL',
    },
  } as unknown as Parameters<
    typeof backfillSwapProTokenStockIdentity
  >[0]['tokenDetail'];
  const legacyStockToken: ISwapToken = {
    // Persisted before the isStock field existed — no isStock key at all.
    networkId: 'evm--56',
    contractAddress: '0xstock',
    symbol: 'AAPLX',
    decimals: 18,
  };

  it('backfills a legacy record without isStock from the matching detail', () => {
    const result = backfillSwapProTokenStockIdentity({
      token: legacyStockToken,
      tokenDetail: stockDetail,
    });
    expect(result).not.toBe(legacyStockToken);
    expect(result?.isStock).toBe(true);
  });

  it('writes an explicit false once for legacy non-stock records', () => {
    const detailWithoutStock = {
      networkId: 'evm--56',
      address: '0xstock',
    } as unknown as Parameters<
      typeof backfillSwapProTokenStockIdentity
    >[0]['tokenDetail'];
    const result = backfillSwapProTokenStockIdentity({
      token: legacyStockToken,
      tokenDetail: detailWithoutStock,
    });
    expect(result).not.toBe(legacyStockToken);
    expect(result?.isStock).toBe(false);
  });

  it('ignores a stale detail describing another token', () => {
    const result = backfillSwapProTokenStockIdentity({
      token: { ...legacyStockToken, contractAddress: '0xother' },
      tokenDetail: stockDetail,
    });
    expect(result?.isStock).toBeUndefined();
  });

  it('returns the same reference when the flag is already explicit and correct', () => {
    const migratedToken: ISwapToken = {
      ...legacyStockToken,
      isStock: true,
    };
    expect(
      backfillSwapProTokenStockIdentity({
        token: migratedToken,
        tokenDetail: stockDetail,
      }),
    ).toBe(migratedToken);
  });

  it('passes tokens through untouched while the detail has not loaded', () => {
    expect(
      backfillSwapProTokenStockIdentity({
        token: legacyStockToken,
        tokenDetail: undefined,
      }),
    ).toBe(legacyStockToken);
  });
});

describe('resolveDisplayedStockToken', () => {
  it('follows a newly selected stock instead of the previous local stock', () => {
    expect(
      resolveDisplayedStockToken({
        persistedStockToken: micronStockToken,
        stockPairToken: appleStockToken,
        stockTokenState: appleStockToken,
      }),
    ).toBe(micronStockToken);
  });

  it('keeps the local stock when it is the same token as the persisted selection', () => {
    const localApple = { ...appleStockToken, name: 'Apple' };
    expect(
      resolveDisplayedStockToken({
        persistedStockToken: appleStockToken,
        stockPairToken: appleStockToken,
        stockTokenState: localApple,
      }),
    ).toBe(localApple);
  });

  it('uses the execution pair when no explicit stock is selected', () => {
    expect(
      resolveDisplayedStockToken({
        stockPairToken: appleStockToken,
      }),
    ).toBe(appleStockToken);
  });
});

describe('resolvePlatformDisplayedStockToken', () => {
  it('keeps the local stock on desktop and web when the persisted stock differs', () => {
    expect(
      resolvePlatformDisplayedStockToken({
        isNative: false,
        persistedStockToken: micronStockToken,
        stockPairToken: appleStockToken,
        stockTokenState: appleStockToken,
      }),
    ).toBe(appleStockToken);
  });

  it('follows the persisted stock on mobile when it differs from local state', () => {
    expect(
      resolvePlatformDisplayedStockToken({
        isNative: true,
        persistedStockToken: micronStockToken,
        stockPairToken: appleStockToken,
        stockTokenState: appleStockToken,
      }),
    ).toBe(micronStockToken);
  });
});

describe('resolveFollowedStockToken', () => {
  it('follows the execution pair on desktop and web', () => {
    expect(
      resolveFollowedStockToken({
        isNative: false,
        persistedStockToken: micronStockToken,
        stockPairToken: appleStockToken,
      }),
    ).toBe(appleStockToken);
  });

  it('follows the persisted stock on mobile when no controlled stock is set', () => {
    expect(
      resolveFollowedStockToken({
        isNative: true,
        persistedStockToken: micronStockToken,
        stockPairToken: appleStockToken,
      }),
    ).toBe(micronStockToken);
  });
});

describe('shouldResetStockTradeSideForMarketEntry', () => {
  it('follows a Sell entry without forcing it back to Buy', () => {
    expect(
      shouldResetStockTradeSideForMarketEntry({
        isStockMarketJump: true,
        direction: 'from',
        tradeSide: ESwapStockTradeSide.Buy,
      }),
    ).toBe(true);
    expect(
      shouldResetStockTradeSideForMarketEntry({
        isStockMarketJump: true,
        direction: 'from',
        tradeSide: ESwapStockTradeSide.Sell,
      }),
    ).toBe(false);
    expect(
      shouldResetStockTradeSideForMarketEntry({
        isStockMarketJump: false,
        direction: 'from',
        tradeSide: ESwapStockTradeSide.Buy,
      }),
    ).toBe(false);
  });

  it('opens a market stock entry on buy while the page is selling', () => {
    expect(
      shouldResetStockTradeSideForMarketEntry({
        isStockMarketJump: true,
        tradeSide: ESwapStockTradeSide.Sell,
      }),
    ).toBe(true);
  });

  it('leaves an in-progress sell alone when market did not send a stock', () => {
    expect(
      shouldResetStockTradeSideForMarketEntry({
        isStockMarketJump: false,
        tradeSide: ESwapStockTradeSide.Sell,
      }),
    ).toBe(false);
    expect(
      shouldResetStockTradeSideForMarketEntry({
        isStockMarketJump: true,
        tradeSide: ESwapStockTradeSide.Buy,
      }),
    ).toBe(false);
  });
});

describe('shouldCommitFollowedStockToken', () => {
  it('commits while local state is still the previous stock', () => {
    expect(
      shouldCommitFollowedStockToken({
        displayedStockToken: micronStockToken,
        executionStockToken: appleStockToken,
        followedStockToken: micronStockToken,
        stockTokenState: appleStockToken,
      }),
    ).toBe(true);
  });

  it('does not commit again after local state matches', () => {
    expect(
      shouldCommitFollowedStockToken({
        displayedStockToken: micronStockToken,
        executionStockToken: appleStockToken,
        followedStockToken: micronStockToken,
        stockTokenState: micronStockToken,
      }),
    ).toBe(false);
  });

  it('commits when local state is empty and the execution pair is stale', () => {
    expect(
      shouldCommitFollowedStockToken({
        displayedStockToken: micronStockToken,
        executionStockToken: appleStockToken,
        followedStockToken: micronStockToken,
      }),
    ).toBe(true);
  });

  it('leaves a pair that already matches the follow target', () => {
    expect(
      shouldCommitFollowedStockToken({
        displayedStockToken: appleStockToken,
        executionStockToken: appleStockToken,
        followedStockToken: appleStockToken,
      }),
    ).toBe(false);
  });
});

describe('settled stock token keys', () => {
  it('settles a default for the account it was decided with', () => {
    settleSwapStockTokenKey('evm--1:0xdefault', 'first');
    expect(isSwapStockTokenKeySettled('evm--1:0xdefault', 'first')).toBe(true);
    expect(isSwapStockTokenKeySettled('evm--1:0xdefault', 'second')).toBe(
      false,
    );
    // Without an account: did any account settle it.
    expect(isSwapStockTokenKeySettled('evm--1:0xdefault')).toBe(true);
    expect(isSwapStockTokenKeySettled('evm--1:0xunknown')).toBe(false);
  });

  it('keeps an explicit entry settled for every account', () => {
    settleSwapStockTokenKey('evm--1:0xexplicit');
    settleSwapStockTokenKey('evm--1:0xexplicit', 'first');
    expect(isSwapStockTokenKeySettled('evm--1:0xexplicit', 'second')).toBe(
      true,
    );
  });

  it('widens a per-account decision when the token is asked for explicitly', () => {
    settleSwapStockTokenKey('evm--1:0xwidened', 'first');
    settleSwapStockTokenKey('evm--1:0xwidened');
    expect(isSwapStockTokenKeySettled('evm--1:0xwidened', 'second')).toBe(true);
  });
});
