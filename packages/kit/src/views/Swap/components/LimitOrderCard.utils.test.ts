import BigNumber from 'bignumber.js';

import { ESwapQuoteKind } from '@onekeyhq/shared/types/swap/types';

import {
  getLimitOrderDefaultPriceReverse,
  getLimitOrderDisplayAmounts,
  getLimitOrderDisplayPrice,
  getLimitOrderFillsAtPrice,
} from './LimitOrderCard.utils';

describe('LimitOrderCard utils', () => {
  it('displays each order side in its own multiplier units', () => {
    const amounts = getLimitOrderDisplayAmounts({
      fromAmount: '2000000',
      fromTokenInfo: { decimals: 6, balanceMultiplier: '2' },
      toAmount: '6000000',
      toTokenInfo: { decimals: 6, balanceMultiplier: '0.5' },
    });
    expect(amounts.displayFromAmount.toFixed()).toBe('4');
    expect(amounts.displayToAmount.toFixed()).toBe('3');
    expect(
      getLimitOrderDisplayPrice({
        fromAmount: new BigNumber('2'),
        toAmount: new BigNumber('6'),
        fromMultiplier: '2',
        toMultiplier: '0.5',
        toTokenDecimals: 6,
      }).toFixed(),
    ).toBe('0.75');
  });
  it('uses matching executed sell and buy amounts when the order has filled', () => {
    const result = getLimitOrderDisplayAmounts({
      executedSellAmount: '2000000',
      fromAmount: '10000000',
      fromTokenInfo: { decimals: 6 },
      executedBuyAmount: '4956200',
      toAmount: '4500000',
      toTokenInfo: { decimals: 6 },
    });

    expect(result.displayFromAmount.toFixed()).toBe('2');
    expect(result.displayToAmount.toFixed()).toBe('4.9562');
  });

  it('falls back to the target amounts before any fill', () => {
    const result = getLimitOrderDisplayAmounts({
      executedSellAmount: '0',
      fromAmount: '10000000',
      fromTokenInfo: { decimals: 6 },
      executedBuyAmount: '0',
      toAmount: '4500000',
      toTokenInfo: { decimals: 6 },
    });

    expect(result.displayFromAmount.toFixed()).toBe('10');
    expect(result.displayToAmount.toFixed()).toBe('4.5');
  });

  it('falls back to the target amounts when only one executed side is available', () => {
    const result = getLimitOrderDisplayAmounts({
      executedSellAmount: '0',
      fromAmount: '10000000',
      fromTokenInfo: { decimals: 6 },
      executedBuyAmount: '4956200',
      toAmount: '4500000',
      toTokenInfo: { decimals: 6 },
    });

    expect(result.displayFromAmount.toFixed()).toBe('10');
    expect(result.displayToAmount.toFixed()).toBe('4.5');
  });
});

describe('getLimitOrderDisplayPrice', () => {
  it('aligns a normal rate to the denominating token decimals', () => {
    const price = getLimitOrderDisplayPrice({
      fromAmount: new BigNumber('2'),
      toAmount: new BigNumber('4501.1234567'),
      fromTokenDecimals: 18,
      toTokenDecimals: 6,
    });
    expect(price.toFixed()).toBe('2250.561728');
  });

  it('keeps an ultra-small rate from collapsing to zero', () => {
    // 7,498,440 dmt-nat -> 0.7445 USDC; the raw rate is far below USDC's
    // smallest unit but must stay displayable.
    const price = getLimitOrderDisplayPrice({
      fromAmount: new BigNumber('7498440'),
      toAmount: new BigNumber('0.7445'),
      fromTokenDecimals: 18,
      toTokenDecimals: 6,
    });
    expect(price.isZero()).toBe(false);
    expect(price.toFixed()).toBe('0.0000000992873');
  });

  it('reverses the rate against the from-token decimals', () => {
    const price = getLimitOrderDisplayPrice({
      fromAmount: new BigNumber('7498440'),
      toAmount: new BigNumber('0.7445'),
      fromTokenDecimals: 18,
      toTokenDecimals: 6,
      reverse: true,
    });
    expect(price.toFixed()).toBe('10071779.717931497649429147');
  });

  it('keeps sub-1 rates at full significant precision instead of rounding to token decimals', () => {
    // 0.00123456 must not become 0.001235 (would misstate the order price).
    const price = getLimitOrderDisplayPrice({
      fromAmount: new BigNumber('100'),
      toAmount: new BigNumber('0.123456'),
      fromTokenDecimals: 18,
      toTokenDecimals: 6,
    });
    expect(price.toFixed()).toBe('0.00123456');
  });

  it('does not round a below-smallest-unit rate up to one whole unit', () => {
    // 0.00000065 with 6-decimal USDC used to round up to 0.000001 (+54%).
    const price = getLimitOrderDisplayPrice({
      fromAmount: new BigNumber('1000000'),
      toAmount: new BigNumber('0.65'),
      fromTokenDecimals: 18,
      toTokenDecimals: 6,
    });
    expect(price.toFixed()).toBe('0.00000065');
  });

  it('renders degenerate zero-amount orders as 0 instead of Infinity/NaN', () => {
    const infinite = getLimitOrderDisplayPrice({
      fromAmount: new BigNumber('0'),
      toAmount: new BigNumber('5'),
      fromTokenDecimals: 6,
      toTokenDecimals: 6,
    });
    expect(infinite.toFixed()).toBe('0');
    const nan = getLimitOrderDisplayPrice({
      fromAmount: new BigNumber('0'),
      toAmount: new BigNumber('0'),
      fromTokenDecimals: 6,
      toTokenDecimals: 6,
    });
    expect(nan.toFixed()).toBe('0');
  });
});

describe('getLimitOrderDefaultPriceReverse', () => {
  it.each([
    // Paying a stablecoin: quote the token you get in the stablecoin.
    ['USDC', 'ETH', true],
    ['usdt', 'WBTC', true],
    // Selling into a stablecoin already reads "1 ETH = N USDC".
    ['ETH', 'USDC', false],
    // No stablecoin, or both sides stable: keep "1 from = N to".
    ['ETH', 'WBTC', false],
    ['USDC', 'USDT', false],
    [undefined, 'ETH', false],
  ])('from %s to %s starts reversed: %s', (fromSymbol, toSymbol, expected) => {
    expect(getLimitOrderDefaultPriceReverse({ fromSymbol, toSymbol })).toBe(
      expected,
    );
  });

  it('quotes a USDC -> ETH order as ETH priced in USDC by default', () => {
    const reverse = getLimitOrderDefaultPriceReverse({
      fromSymbol: 'USDC',
      toSymbol: 'ETH',
    });
    expect(
      getLimitOrderDisplayPrice({
        fromAmount: new BigNumber('1000'),
        toAmount: new BigNumber('0.7'),
        fromTokenDecimals: 6,
        toTokenDecimals: 18,
        reverse,
      }).toFixed(),
    ).toBe('1428.571429');
  });
});

describe('getLimitOrderFillsAtPrice', () => {
  // 1,000 USDC for 0.7 ETH: the limit price is 0.0007 ETH per USDC.
  const order = {
    fromAmount: new BigNumber('1000'),
    toAmount: new BigNumber('0.7'),
    fromTokenDecimals: 6,
    toTokenDecimals: 18,
  };

  it('keeps the original from -> to estimate when not reversed', () => {
    // A sell adds the fee (x1.05) to what the order must receive.
    const fillsAt = getLimitOrderFillsAtPrice({
      ...order,
      kind: ESwapQuoteKind.SELL,
      fullFeeAmount: '0.001',
    });
    expect(fillsAt?.price.toFixed()).toBe('0.00070105');
    expect(fillsAt?.percentLabel).toBe('0.15%');
  });

  it('quotes the estimate in the from token when the limit price is reversed', () => {
    // Same order, read as "1 ETH = N USDC" like the limit price row above it.
    const fillsAt = getLimitOrderFillsAtPrice({
      ...order,
      kind: ESwapQuoteKind.SELL,
      fullFeeAmount: '0.001',
      reverse: true,
    });
    expect(fillsAt?.price.toFixed()).toBe('1426.431781');
    expect(fillsAt?.percentLabel).toBe('-0.15%');
  });

  it('takes the fee off the paid side for a buy order in both directions', () => {
    const base = {
      ...order,
      kind: ESwapQuoteKind.BUY,
      fullFeeAmount: '10',
    };
    const fromTo = getLimitOrderFillsAtPrice(base);
    expect(fromTo?.price.toFixed()).toBe('0.00070742799393633148');
    expect(fromTo?.percentLabel).toBe('1.06%');
    const reversed = getLimitOrderFillsAtPrice({ ...base, reverse: true });
    expect(reversed?.price.toFixed()).toBe('1413.571429');
    expect(reversed?.percentLabel).toBe('-1.05%');
  });

  it('shows a gap that rounds to zero without a minus sign', () => {
    // Buying 1 WBTC with 100,000 USDC, read as "1 WBTC = N USDC": a small fee
    // puts the estimate a hair under the limit price.
    const bigOrder = {
      fromAmount: new BigNumber('100000'),
      toAmount: new BigNumber('1'),
      fromTokenDecimals: 6,
      toTokenDecimals: 8,
      kind: ESwapQuoteKind.BUY,
      reverse: true,
    };
    // -0.0021% rounds to zero.
    expect(
      getLimitOrderFillsAtPrice({ ...bigOrder, fullFeeAmount: '2' })
        ?.percentLabel,
    ).toBe('0.00%');
    // -0.0050085% still rounds away from zero.
    expect(
      getLimitOrderFillsAtPrice({ ...bigOrder, fullFeeAmount: '4.77' })
        ?.percentLabel,
    ).toBe('-0.01%');
  });

  it('is hidden without a fee or with a degenerate estimate', () => {
    expect(
      getLimitOrderFillsAtPrice({ ...order, kind: ESwapQuoteKind.SELL }),
    ).toBeUndefined();
    // A fee at least the paid amount leaves nothing to fill a buy with.
    expect(
      getLimitOrderFillsAtPrice({
        ...order,
        kind: ESwapQuoteKind.BUY,
        fullFeeAmount: '1000',
        reverse: true,
      }),
    ).toBeUndefined();
    expect(
      getLimitOrderFillsAtPrice({
        ...order,
        fromAmount: new BigNumber('0'),
        kind: ESwapQuoteKind.SELL,
        fullFeeAmount: '0.001',
      }),
    ).toBeUndefined();
  });
});
