import {
  ESwapTwapOrderStatus,
  ESwapTwapPartSkipReason,
  ESwapTwapPartStatus,
} from '../../types/swap/twapTypes';
import { OneKeyLocalError } from '../errors';

import {
  ESwapTwapFormError,
  SWAP_TWAP_INTERVAL_PRESETS_SECONDS,
  applySwapTwapTerms,
  getSwapTwapDuration,
  getSwapTwapMinPartLimit,
  getSwapTwapOrderProgress,
  getSwapTwapPriceCap,
  getSwapTwapProgressPercent,
  getSwapTwapProtectionTier,
  getSwapTwapRetainedAllowance,
  getSwapTwapTradeAgainPrefill,
  isSwapTwapOrderEnded,
  normalizeSwapTwapCowEventId,
  parseSwapTwapQuote,
  parseTwapOrderToken,
  sanitizeSwapTwapLogoUri,
  shouldListSwapTwapOrder,
  validateSwapTwapForm,
} from './swapTwapUtils';

import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderState,
} from '../../types/swap/twapTypes';

const HOUR = 3600;
const DAY = 24 * HOUR;

describe('swapTwapUtils', () => {
  test('protection tier boundaries', () => {
    expect(getSwapTwapProtectionTier(6 * HOUR)).toEqual({
      defaultPercent: 5,
      confirmAbovePercent: 15,
    });
    expect(getSwapTwapProtectionTier(DAY)).toEqual({
      defaultPercent: 5,
      confirmAbovePercent: 15,
    });
    expect(getSwapTwapProtectionTier(DAY + 1)).toEqual({
      defaultPercent: 10,
      confirmAbovePercent: 25,
    });
    expect(getSwapTwapProtectionTier(30 * DAY)).toEqual({
      defaultPercent: 15,
      confirmAbovePercent: 40,
    });
  });

  test('picks the largest unit with at most one decimal', () => {
    expect(getSwapTwapDuration(300)).toEqual({ count: '5', unit: 'minute' });
    expect(getSwapTwapDuration(HOUR)).toEqual({ count: '1', unit: 'hour' });
    expect(getSwapTwapDuration(90 * 60)).toEqual({
      count: '1.5',
      unit: 'hour',
    });
    expect(getSwapTwapDuration(48 * HOUR)).toEqual({ count: '2', unit: 'day' });
    expect(getSwapTwapDuration(7 * DAY)).toEqual({ count: '1', unit: 'week' });
    expect(getSwapTwapDuration(30)).toEqual({ count: '0.5', unit: 'minute' });
  });

  describe('validateSwapTwapForm', () => {
    const base = {
      fromAmount: '120000',
      balance: '250000',
      numberOfParts: 6,
      intervalSeconds: HOUR,
      priceProtectionPercent: 5,
      priceProtectionConfirmed: false,
    };

    test('valid form without frontend hardcoded per-part USD block', () => {
      expect(validateSwapTwapForm(base)).toBe(ESwapTwapFormError.NONE);
      expect(validateSwapTwapForm({ ...base, fromAmount: '3' })).toBe(
        ESwapTwapFormError.NONE,
      );
    });

    test('empty amount', () => {
      expect(validateSwapTwapForm({ ...base, fromAmount: '' })).toBe(
        ESwapTwapFormError.ENTER_AMOUNT,
      );
    });

    test('insufficient balance', () => {
      expect(
        validateSwapTwapForm({ ...base, fromAmount: '5000', balance: '100' }),
      ).toBe(ESwapTwapFormError.INSUFFICIENT_BALANCE);
    });

    test('parts and interval range', () => {
      expect(validateSwapTwapForm({ ...base, numberOfParts: 1 })).toBe(
        ESwapTwapFormError.PARTS_INVALID,
      );
      expect(validateSwapTwapForm({ ...base, numberOfParts: 101 })).toBe(
        ESwapTwapFormError.PARTS_INVALID,
      );
      expect(validateSwapTwapForm({ ...base, intervalSeconds: 30 })).toBe(
        ESwapTwapFormError.INTERVAL_INVALID,
      );
    });

    test.each([
      [24, HOUR, 15],
      [7, DAY, 25],
      [8, DAY, 40],
    ])(
      'requires confirmation only above the threshold for %s parts at %s seconds',
      (numberOfParts, intervalSeconds, threshold) => {
        const schedule = { ...base, numberOfParts, intervalSeconds };
        expect(
          validateSwapTwapForm({
            ...schedule,
            priceProtectionPercent: threshold,
          }),
        ).toBe(ESwapTwapFormError.NONE);
        const above = { ...schedule, priceProtectionPercent: threshold + 0.01 };
        expect(validateSwapTwapForm(above)).toBe(
          ESwapTwapFormError.PROTECTION_NOT_CONFIRMED,
        );
        expect(
          validateSwapTwapForm({ ...above, priceProtectionConfirmed: true }),
        ).toBe(ESwapTwapFormError.NONE);
      },
    );

    test.each([0, 0.009, 99.991, Number.NaN])(
      'rejects out-of-range protection %s',
      (priceProtectionPercent) => {
        expect(validateSwapTwapForm({ ...base, priceProtectionPercent })).toBe(
          ESwapTwapFormError.PROTECTION_INVALID,
        );
      },
    );

    test('accepts the minimum protection', () => {
      expect(
        validateSwapTwapForm({ ...base, priceProtectionPercent: 0.01 }),
      ).toBe(ESwapTwapFormError.NONE);
    });
  });

  test('price cap uses the per-part minimum buy amount', () => {
    // 20,000 USDC per part, min 0.17237 WBTC -> 1 WBTC <= ~116,029 USDC.
    expect(
      getSwapTwapPriceCap({
        cowTwap: { partSellAmount: '20000000000', minPartLimit: '17237000' },
        fromDecimals: 6,
        toDecimals: 8,
      })?.slice(0, 9),
    ).toBe('116029.47');
    expect(
      getSwapTwapPriceCap({
        cowTwap: { partSellAmount: '1', minPartLimit: '0' },
        fromDecimals: 6,
        toDecimals: 8,
      }),
    ).toBeUndefined();
  });

  test('order progress', () => {
    const part = (
      index: number,
      status: ESwapTwapPartStatus,
      reason?: ESwapTwapPartSkipReason,
    ) => ({
      index,
      validFrom: 1000 + index * HOUR,
      validTo: 1000 + (index + 1) * HOUR - 1,
      orderUid: `0x${index}`,
      status,
      reason,
      sellAmount: '10',
      buyAmount: '1',
      executedSellAmount: status === ESwapTwapPartStatus.FILLED ? '10' : '0',
      executedBuyAmount: status === ESwapTwapPartStatus.FILLED ? '1' : '0',
    });
    const state: ISwapTwapOrderState = {
      singleOrderHash: '0x',
      active: true,
      status: ESwapTwapOrderStatus.OPEN,
      numberOfParts: 4,
      timeBetweenParts: HOUR,
      filledParts: 1,
      totalSellAmount: '40',
      executedSellAmount: '10',
      executedBuyAmount: '1',
      partSellAmount: '10',
      minPartLimit: '1',
      t0: 1000,
      endTime: 1000 + 4 * HOUR,
      sellToken: '0xa',
      buyToken: '0xb',
      receiver: '0xc',
      parts: [
        part(1, ESwapTwapPartStatus.FILLED),
        part(
          2,
          ESwapTwapPartStatus.SKIPPED,
          ESwapTwapPartSkipReason.NOT_POSTED,
        ),
        part(3, ESwapTwapPartStatus.OPEN),
        part(4, ESwapTwapPartStatus.PENDING),
      ],
    };
    expect(getSwapTwapOrderProgress({ ...state, parts: [] })).toMatchObject({
      remainingParts: 3,
      currentPartIndex: 2,
    });
    expect(
      getSwapTwapOrderProgress({
        ...state,
        status: ESwapTwapOrderStatus.CANCELLED,
        parts: [],
      }),
    ).toMatchObject({ remainingParts: 0 });
    expect(getSwapTwapProgressPercent(state)).toBe(50);
    // 22 fills plus one skipped part out of 40 is exactly 57.5%.
    expect(
      getSwapTwapProgressPercent({
        ...state,
        numberOfParts: 40,
        filledParts: 22,
      }),
    ).toBe(58);
    expect(
      getSwapTwapProgressPercent({
        ...state,
        status: ESwapTwapOrderStatus.PARTIALLY_FILLED,
      }),
    ).toBe(25);
    expect(getSwapTwapProgressPercent({ ...state, parts: [] })).toBe(25);
    expect(getSwapTwapOrderProgress(state)).toEqual({
      skippedParts: 1,
      remainingParts: 2,
      currentPartIndex: 3,
      nextPartTime: 1000 + 4 * HOUR,
      unsoldSellAmount: '30',
    });

    // The orders endpoint sends these values for parts.
    const endpointParts = ['success', 'expired', 'success', 'pending'].map(
      (status, idx) => part(idx + 1, status as ESwapTwapPartStatus),
    );
    expect(
      getSwapTwapOrderProgress({ ...state, parts: endpointParts }),
    ).toMatchObject({
      skippedParts: 1,
      remainingParts: 1,
      currentPartIndex: 4,
      nextPartTime: 1000 + 4 * HOUR,
    });
  });

  test('ended statuses', () => {
    expect(isSwapTwapOrderEnded(undefined)).toBe(false);
    expect(isSwapTwapOrderEnded(ESwapTwapOrderStatus.OPEN)).toBe(false);
    expect(isSwapTwapOrderEnded(ESwapTwapOrderStatus.EXPIRED)).toBe(true);
  });

  test('parses quote and rejects incomplete tokens', () => {
    const token = {
      networkId: 'evm--1',
      contractAddress: '0xa',
      symbol: 'USDC',
      decimals: 6,
    };
    const parsed = parseSwapTwapQuote({
      info: { provider: 'TwapCow', providerName: 'Cow Swap' },
      fromTokenInfo: token,
      toTokenInfo: { ...token, contractAddress: '0xb', symbol: 'WBTC' },
      toAmount: '1.08',
      allowanceResult: { allowanceTarget: '0xrelayer', amount: '120000' },
      approvedInfo: {
        isApproved: true,
        allowanceTarget: '0xrelayer',
        amount: '200000',
      },
      quoteResultCtx: {
        cowSwapQuoteId: 1,
        cowSwapQuoteToAmount: '108000000',
        cowSwapQuoteFromAmount: '120000000000',
        cowSwapFeeAmount: '150000',
        cowTwap: {
          numberOfParts: 6,
          timeBetweenParts: 3600,
          partSellAmount: '1',
          minPartLimit: '1',
          totalSellAmount: '6',
          appDataHash: '0xhash',
          fullAppData: '{}',
        },
      },
    });
    expect(parsed?.provider).toBe('TwapCow');
    expect(parsed?.allowanceResult?.allowanceTarget).toBe('0xrelayer');
    expect(parsed?.approvedInfo).toEqual({
      isApproved: true,
      allowanceTarget: '0xrelayer',
      amount: '200000',
    });
    expect(parsed?.quoteResultCtx?.cowSwapQuoteToAmount).toBe('108000000');
    expect(parsed?.quoteResultCtx?.cowTwap?.numberOfParts).toBe(6);
    expect(
      parseSwapTwapQuote({
        fromTokenInfo: { symbol: 'X' },
        toTokenInfo: token,
      }),
    ).toBeUndefined();
    [6.5, -1, Number.NaN, 256, 100_000_000, '6'].forEach((decimals) => {
      expect(
        parseSwapTwapQuote({
          fromTokenInfo: token,
          toTokenInfo: { ...token, contractAddress: '0xb', decimals },
        }),
      ).toBeUndefined();
    });
  });

  // `/swap/v1/quote` answers for 1 WETH -> USDC, recorded 2026-12-17.
  test.each([
    ['1392.917562', 5, 6, '220545281'],
    ['1392.665568', 5, 6, '220505382'],
    ['1392.275226', 10, 6, '208841284'],
    ['1392.379506', 1, 6, '229742619'],
    ['1393.048068', 5, 12, '110282973'],
    ['1401.950700', 5, 60, '22197553'],
  ])(
    'computes the same minimum per part as the server: %s at %s%% in %s parts',
    (toAmount, priceProtectionPercent, numberOfParts, expected) => {
      expect(
        getSwapTwapMinPartLimit({
          toAmount,
          toDecimals: 6,
          priceProtectionPercent,
          numberOfParts,
        }),
      ).toBe(expected);
    },
  );

  describe('applySwapTwapTerms', () => {
    const buildQuote = (minPartLimit = '220545281') => {
      const usdc = {
        networkId: 'evm--1',
        contractAddress: '0xa',
        symbol: 'USDC',
        decimals: 6,
      };
      const parsed = parseSwapTwapQuote({
        info: { provider: 'TwapCow' },
        fromTokenInfo: {
          ...usdc,
          contractAddress: '0xb',
          symbol: 'WETH',
          decimals: 18,
        },
        toTokenInfo: usdc,
        toAmount: '1392.917562',
        quoteId: 'quote-1',
        quoteResultCtx: {
          cowSwapQuoteId: 1,
          cowSwapQuoteToAmount: '1392917562',
          cowTwap: {
            numberOfParts: 6,
            timeBetweenParts: HOUR,
            partSellAmount: '166666666666666666',
            minPartLimit,
            totalSellAmount: '999999999999999996',
            appDataHash: '0xhash',
            fullAppData: '{}',
            serverOnly: 'kept',
          },
        },
      });
      if (!parsed) throw new OneKeyLocalError('fixture must parse');
      return parsed;
    };

    test('writes the interval and minimum into both the parsed and the raw quote', () => {
      const quote = buildQuote();
      const before = JSON.stringify(quote);
      const adjusted = applySwapTwapTerms({
        quote,
        quotedPercent: 5,
        intervalSeconds: DAY,
        priceProtectionPercent: 10,
      });
      const terms = { timeBetweenParts: DAY, minPartLimit: '208937635' };
      expect(adjusted?.quoteResultCtx?.cowTwap).toMatchObject(terms);
      expect(adjusted?.raw).toEqual({
        ...quote.raw,
        quoteResultCtx: {
          cowSwapQuoteId: 1,
          cowSwapQuoteToAmount: '1392917562',
          cowTwap: {
            numberOfParts: 6,
            partSellAmount: '166666666666666666',
            totalSellAmount: '999999999999999996',
            appDataHash: '0xhash',
            fullAppData: '{}',
            serverOnly: 'kept',
            ...terms,
          },
        },
      });
      expect(JSON.stringify(quote)).toBe(before);
    });

    test.each([
      [0.01, '232129712'],
      [99.99, '23216'],
    ] as const)(
      'rounds up the per-part minimum at %s%% protection',
      (priceProtectionPercent, minPartLimit) => {
        const adjusted = applySwapTwapTerms({
          quote: buildQuote(),
          quotedPercent: 5,
          intervalSeconds: HOUR,
          priceProtectionPercent,
        });
        expect(adjusted?.quoteResultCtx?.cowTwap?.minPartLimit).toBe(
          minPartLimit,
        );
        expect(adjusted?.raw).toMatchObject({
          quoteResultCtx: { cowTwap: { minPartLimit } },
        });
      },
    );

    test.each([0.009, 100])(
      'rejects a percentage-only edit outside the range (%s)',
      (priceProtectionPercent) => {
        expect(
          applySwapTwapTerms({
            quote: buildQuote(),
            quotedPercent: 5,
            intervalSeconds: HOUR,
            priceProtectionPercent,
          }),
        ).toBeUndefined();
      },
    );

    test('writes a stricter exact limit even when the percent is unchanged', () => {
      const quote = buildQuote();
      const adjusted = applySwapTwapTerms({
        quote,
        quotedPercent: 5,
        intervalSeconds: DAY,
        priceProtectionPercent: 5,
        minPartLimit: '220545282',
      });
      expect(adjusted?.quoteResultCtx?.cowTwap?.minPartLimit).toBe('220545282');
      expect(adjusted?.raw).toMatchObject({
        quoteResultCtx: {
          cowTwap: {
            minPartLimit: '220545282',
            timeBetweenParts: DAY,
            serverOnly: 'kept',
          },
        },
      });
      expect(quote.quoteResultCtx?.cowTwap?.minPartLimit).toBe('220545281');
    });

    test.each([
      ['220545280', 5],
      ['232152928', 5],
      ['220545281.1', 5],
      ['0', 5],
      ['2.20545282e8', 5],
      ['220545282', 100],
      ['220545282', Number.NaN],
    ] as const)(
      'rejects unsafe exact minimum %s at %s%%',
      (minPartLimit, priceProtectionPercent) => {
        expect(
          applySwapTwapTerms({
            quote: buildQuote(),
            quotedPercent: 5,
            intervalSeconds: DAY,
            priceProtectionPercent,
            minPartLimit,
          }),
        ).toBeUndefined();
      },
    );

    test('rejects an exact limit if the old minimum cannot be reproduced', () => {
      expect(
        applySwapTwapTerms({
          quote: buildQuote('219000000'),
          quotedPercent: 5,
          intervalSeconds: DAY,
          priceProtectionPercent: 5,
          minPartLimit: '220545282',
        }),
      ).toBeUndefined();
    });

    test('keeps the server minimum when only the interval changes', () => {
      const adjusted = applySwapTwapTerms({
        quote: buildQuote('219000000'),
        quotedPercent: 5,
        intervalSeconds: DAY,
        priceProtectionPercent: 5,
      });
      expect(adjusted?.quoteResultCtx?.cowTwap).toMatchObject({
        timeBetweenParts: DAY,
        minPartLimit: '219000000',
      });
    });

    test('gives up when the server minimum no longer follows the formula', () => {
      expect(
        applySwapTwapTerms({
          quote: buildQuote('219000000'),
          quotedPercent: 5,
          intervalSeconds: HOUR,
          priceProtectionPercent: 10,
        }),
      ).toBeUndefined();
    });

    test('gives up when the minimum follows a total other than the reviewed one', () => {
      expect(
        applySwapTwapTerms({
          quote: { ...buildQuote(), toAmount: '1400' },
          quotedPercent: 5,
          intervalSeconds: HOUR,
          priceProtectionPercent: 10,
        }),
      ).toBeUndefined();
    });

    test('gives up on an answer without a schedule', () => {
      const { quoteResultCtx: _, ...quote } = buildQuote();
      expect(
        applySwapTwapTerms({
          quote,
          quotedPercent: 5,
          intervalSeconds: DAY,
          priceProtectionPercent: 5,
        }),
      ).toBeUndefined();
    });
  });

  test('retains allowance needed by other open TWAP orders on the same token', () => {
    const usdc = {
      networkId: 'evm--1',
      contractAddress: '0xa',
      symbol: 'USDC',
      decimals: 6,
    };
    const wbtc = {
      ...usdc,
      contractAddress: '0xb',
      symbol: 'WBTC',
      decimals: 8,
    };
    const makeOrder = (
      id: string,
      status: ESwapTwapOrderStatus,
      total: string,
      sold: string,
    ) => ({
      id,
      networkId: 'evm--1',
      userAddress: '0xuser',
      twapSalt: '0x1',
      twapStaticInput: '0x2',
      createTxId: '0x3',
      createdAt: 1,
      fromToken: usdc,
      toToken: wbtc,
      fromTokenAmount: '120000',
      numberOfParts: 6,
      timeBetweenParts: HOUR,
      priceProtectionPercent: 5,
      lastState: {
        singleOrderHash: '0x',
        active: true,
        status,
        numberOfParts: 6,
        timeBetweenParts: HOUR,
        filledParts: 3,
        totalSellAmount: total,
        executedSellAmount: sold,
        executedBuyAmount: '0',
        partSellAmount: '20000000000',
        minPartLimit: '1',
        t0: 1000,
        endTime: 2000,
        sellToken: '0xa',
        buyToken: '0xb',
        receiver: '0xuser',
        parts: [],
      },
    });
    const orders = [
      makeOrder('1', ESwapTwapOrderStatus.OPEN, '120000000000', '60000000000'),
      makeOrder('2', ESwapTwapOrderStatus.OPEN, '100000000000', '40000000000'),
      makeOrder(
        '3',
        ESwapTwapOrderStatus.FILLED,
        '120000000000',
        '120000000000',
      ),
    ];
    expect(
      getSwapTwapRetainedAllowance({
        orders,
        excludeOrderId: '1',
        userAddress: '0xuser',
        networkId: 'evm--1',
        tokenAddress: '0xA',
      }),
    ).toBe('60000');
    expect(
      getSwapTwapRetainedAllowance({
        orders: [orders[0], orders[2]],
        excludeOrderId: '1',
        userAddress: '0xuser',
        networkId: 'evm--1',
        tokenAddress: '0xa',
      }),
    ).toBe('0');
  });

  test('Trade Again keeps a legacy 5-minute schedule without offering it as a new preset', () => {
    const token = {
      networkId: 'evm--1',
      contractAddress: '0xa',
      symbol: 'USDC',
      decimals: 6,
    };
    const prefill = getSwapTwapTradeAgainPrefill({
      id: 'legacy',
      networkId: token.networkId,
      userAddress: '0xuser',
      twapSalt: '0x1',
      twapStaticInput: '0x2',
      createTxId: '0x3',
      createdAt: 1,
      fromToken: token,
      toToken: { ...token, contractAddress: '0xb', symbol: 'USDT' },
      fromTokenAmount: '1000',
      numberOfParts: 99,
      timeBetweenParts: 300,
    });
    expect(SWAP_TWAP_INTERVAL_PRESETS_SECONDS).not.toContain(300);
    expect(prefill).toMatchObject({
      timeBetweenParts: 300,
      numberOfParts: 99,
      priceProtectionPercent: 5,
    });
    expect(
      validateSwapTwapForm({
        ...prefill,
        fromAmount: prefill.fromTokenAmount,
        intervalSeconds: prefill.timeBetweenParts,
        priceProtectionConfirmed: false,
      }),
    ).toBe(ESwapTwapFormError.NONE);
  });

  test('Trade Again prefills unsold amount and unfilled parts with min 2', () => {
    const token = {
      networkId: 'evm--1',
      contractAddress: '0xa',
      symbol: 'USDC',
      decimals: 6,
    };
    const partial = {
      id: '1',
      networkId: 'evm--1',
      userAddress: '0xuser',
      twapSalt: '0x1',
      twapStaticInput: '0x2',
      createTxId: '0x3',
      createdAt: 1,
      fromToken: token,
      toToken: { ...token, contractAddress: '0xb', symbol: 'WBTC' },
      fromTokenAmount: '120000',
      numberOfParts: 6,
      timeBetweenParts: HOUR,
      priceProtectionPercent: 5,
      lastState: {
        singleOrderHash: '0x',
        active: false,
        status: ESwapTwapOrderStatus.PARTIALLY_FILLED,
        numberOfParts: 6,
        timeBetweenParts: HOUR,
        filledParts: 3,
        totalSellAmount: '120000000000',
        executedSellAmount: '60000000000',
        executedBuyAmount: '0',
        partSellAmount: '20000000000',
        minPartLimit: '1',
        t0: 1000,
        endTime: 2000,
        sellToken: '0xa',
        buyToken: '0xb',
        receiver: '0xuser',
        parts: [],
      },
    };
    expect(
      getSwapTwapTradeAgainPrefill({
        ...partial,
        priceProtectionPercent: 0,
        timeBetweenParts: DAY,
      }),
    ).toMatchObject({ priceProtectionPercent: 10, numberOfParts: 3 });
    expect(
      getSwapTwapTradeAgainPrefill({ ...partial, priceProtectionPercent: 90 }),
    ).toMatchObject({
      priceProtectionEdited: true,
      priceProtectionPercent: 90,
    });
    expect(
      getSwapTwapTradeAgainPrefill({ ...partial, priceProtectionPercent: 100 }),
    ).toMatchObject({ priceProtectionPercent: 99.99 });
    expect(getSwapTwapTradeAgainPrefill(partial)).toMatchObject({
      fromTokenAmount: '60000',
      numberOfParts: 3,
      timeBetweenParts: HOUR,
      priceProtectionPercent: 5,
    });
    expect(
      getSwapTwapTradeAgainPrefill({
        ...partial,
        fromTokenAmount: '120000000000',
        lastState: {
          ...partial.lastState,
          status: ESwapTwapOrderStatus.FILLED,
          filledParts: 6,
          executedSellAmount: '120000000000',
        },
      }),
    ).toMatchObject({
      fromTokenAmount: '120000',
      numberOfParts: 6,
    });
  });

  test('only hides stale open orders when no part was posted', () => {
    const now = Math.floor(Date.now() / 1000);
    const makeOrder = (status: ESwapTwapOrderStatus) =>
      ({
        everActiveOnChain: false,
        lastState: {
          active: status === ESwapTwapOrderStatus.OPEN ? null : false,
          status,
          filledParts: 0,
          endTime: now - 60,
          parts: [
            {
              orderUid: '',
              status: ESwapTwapPartStatus.SKIPPED,
              reason: ESwapTwapPartSkipReason.NOT_POSTED,
            },
          ],
        },
      }) as ISwapTwapLocalOrder;
    const order = makeOrder(ESwapTwapOrderStatus.OPEN);
    expect(shouldListSwapTwapOrder(order)).toBe(false);
    const state = order.lastState;
    if (!state) throw new OneKeyLocalError('Missing order state');
    expect(
      shouldListSwapTwapOrder({
        ...order,
        lastState: { ...state, hasPartActivity: true, parts: [] },
      }),
    ).toBe(true);
    expect(
      shouldListSwapTwapOrder({
        ...order,
        lastState: {
          ...state,
          hasPartActivity: false,
          parts: state.parts.map((part) => ({
            ...part,
            status: ESwapTwapPartStatus.PENDING,
          })),
        },
      }),
    ).toBe(false);
    expect(
      shouldListSwapTwapOrder(makeOrder(ESwapTwapOrderStatus.CANCELLED)),
    ).toBe(true);
    expect(
      shouldListSwapTwapOrder(makeOrder(ESwapTwapOrderStatus.EXPIRED)),
    ).toBe(true);
    expect(
      shouldListSwapTwapOrder({
        ...order,
        lastState: {
          ...order.lastState,
          endTime: now + 3600,
          parts: [{ orderUid: '', status: ESwapTwapPartStatus.PENDING }],
        },
      } as ISwapTwapLocalOrder),
    ).toBe(true);
    expect(
      shouldListSwapTwapOrder({
        ...order,
        everActiveOnChain: true,
      }),
    ).toBe(true);
  });

  test('normalizes CoW TWAP event IDs strictly', () => {
    const valid = '1'.repeat(75);
    expect(normalizeSwapTwapCowEventId(valid)).toBe(valid);
    expect(normalizeSwapTwapCowEventId('1'.repeat(60))).toBe('1'.repeat(60));
    expect(normalizeSwapTwapCowEventId('1'.repeat(78))).toBe('1'.repeat(78));
    for (const invalid of [
      undefined,
      null,
      123,
      '',
      '1'.repeat(59),
      '1'.repeat(79),
      '../orders/1',
      `1${'0'.repeat(65)}a`,
      ` ${'1'.repeat(70)}`,
    ]) {
      expect(normalizeSwapTwapCowEventId(invalid)).toBeUndefined();
    }
  });

  test('allows only explicit OneKey HTTPS asset hosts for TWAP token logos', () => {
    for (const valid of [
      'https://uni.onekey-asset.com/static/logo/eth.png',
      'https://uni-test.onekey-asset.com/static/logo/eth.png',
      'https://common.onekey-asset.com/token/evm-1/0x0.png',
      'https://asset.onekey-asset.com/token/usdc.png',
      'https://onekey-asset.com/icon.png',
      'https://app-assets.onekey.so/token/usdc.png',
    ]) {
      expect(sanitizeSwapTwapLogoUri(valid)).toBe(valid);
    }

    for (const invalid of [
      undefined,
      null,
      123,
      '',
      'local-weth',
      'http://uni.onekey-asset.com/eth.png',
      'data:image/png;base64,AAAA',
      ['javascript', 'alert(1)'].join(':'),
      'file:///etc/passwd',
      'https://auth.onekey.so/auth/v1/authorize?provider=google',
      'https://onekey.so/logo.png',
      'https://app.onekey.so/logo.png',
      'https://onekey.243096.com/logo.png',
      'https://devs.243096.com/logo.png',
      'https://unknown.onekey-asset.com/icon.png',
      'https://evil.example/track.png',
      'https://evilonekey-asset.com/icon.png',
      'https://uni.onekey-asset.com.evil.com/icon.png',
      'https://uni.onekey-asset.com:8443/icon.png',
      'https://user:pass@uni.onekey-asset.com/icon.png',
      'https://uni.onekey-asset.com@evil.example/icon.png',
      'https://evil.com\\uni.onekey-asset.com/icon.png',
      'https://uni.onekey-asset.com%2fevil.com/icon.png',
      'https://uni.onekey-asset.com/icon.png\n',
      `https://uni.onekey-asset.com/${'a'.repeat(2100)}.png`,
    ]) {
      expect(sanitizeSwapTwapLogoUri(invalid)).toBeUndefined();
    }

    const parsed = parseTwapOrderToken({
      networkId: 'evm--1',
      contractAddress: '0x01',
      symbol: 'WETH',
      decimals: 18,
      logoURI: 'https://evil.example/track.png',
      networkLogoURI: 'https://evil.example/net.png',
    });
    expect(parsed?.logoURI).toBeUndefined();
    expect(parsed?.networkLogoURI).toBeUndefined();
  });
});
