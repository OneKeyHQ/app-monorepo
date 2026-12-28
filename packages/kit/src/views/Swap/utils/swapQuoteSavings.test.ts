import { createIntl } from 'react-intl';

import { buildSwapQuoteProviderKey } from '@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import en from '@onekeyhq/shared/src/locale/json/en_US.json';
import zh from '@onekeyhq/shared/src/locale/json/zh_CN.json';
import {
  EProtocolOfExchange,
  ESwapQuoteKind,
  ESwapTabSwitchType,
  type IFetchQuoteResult,
} from '@onekeyhq/shared/types/swap/types';

import { getSwapQuoteSavings } from './swapQuoteSavings';

const fromToken = {
  networkId: 'evm--1',
  contractAddress: '',
  symbol: 'ETH',
  decimals: 18,
};
const toToken = {
  networkId: 'evm--1',
  contractAddress: '0xabc',
  symbol: 'USDC',
  decimals: 6,
};
const quote = {
  info: { provider: 'a', providerName: 'A' },
  eventId: 'current',
  kind: ESwapQuoteKind.SELL,
  protocol: EProtocolOfExchange.SWAP,
  fromTokenInfo: fromToken,
  toTokenInfo: toToken,
  fromAmount: '2',
  toAmount: '4796',
  fee: { percentageFee: 0, costSavings: '4.70', protocolFees: 0.1 },
};
const input = {
  quote,
  fromToken,
  toToken,
  fromAmount: quote.fromAmount,
  toAmount: quote.toAmount,
  swapType: ESwapTabSwitchType.SWAP,
  event: { eventId: quote.eventId, count: 1 },
  providerKeys: [buildSwapQuoteProviderKey(quote)],
  settledForCurrentInput: true,
  shouldRefreshQuote: false,
};

describe('swap savings before submission', () => {
  it.each([
    [
      0,
      '0 OneKey fee · Estimated savings on this trade: $4.70',
      '0 OneKey 手续费 · 本笔预计节省 $4.70',
    ],
    [0.2, 'Estimated savings on this trade: $4.70', '本笔预计节省 $4.70'],
  ] as const)(
    'formats the selected quote with rate %s',
    (percentageFee, english, chinese) => {
      const savings = getSwapQuoteSavings({
        ...input,
        quote: {
          ...quote,
          fee: { ...quote.fee, percentageFee, percentOriginFee: 0.5 },
        },
      });
      const message = { id: savings?.messageId };
      const values = { fee: `$${savings?.costSavings}` };
      expect(
        createIntl({ locale: 'en', messages: en }).formatMessage(
          message,
          values,
        ),
      ).toBe(english);
      expect(
        createIntl({ locale: 'zh', messages: zh }).formatMessage(
          message,
          values,
        ),
      ).toBe(chinese);
    },
  );

  it.each([undefined, null, '0', '', Number.NaN, Infinity, -1])(
    'hides savings when the OneKey rate is unknown or invalid: %p',
    (percentageFee) => {
      const raw = {
        ...quote,
        fee: { ...quote.fee, percentageFee },
      } as IFetchQuoteResult;
      expect(getSwapQuoteSavings({ ...input, quote: raw })).toBeUndefined();
    },
  );

  it.each([{ oneKeyFeeAmount: '1' }, { oneKeyFeeUsd: '0.02' }])(
    'avoids a conflicting waiver for %p',
    (oneKeyFeeExtraInfo) => {
      expect(
        getSwapQuoteSavings({
          ...input,
          quote: { ...quote, oneKeyFeeExtraInfo },
        })?.messageId,
      ).toBe(ETranslations.swap_fee_save);
    },
  );

  it.each([undefined, '', '0', '-1', 'NaN', 'Infinity', 'bad', '0x10'])(
    'hides invalid savings %p',
    (costSavings) => {
      expect(
        getSwapQuoteSavings({
          ...input,
          quote: { ...quote, fee: { ...quote.fee, costSavings } },
        }),
      ).toBeUndefined();
    },
  );

  it('rejects a malformed array even if it coerces to a positive amount', () => {
    const fee = { ...quote.fee, costSavings: ['6.70'] as unknown as string };
    expect(
      getSwapQuoteSavings({ ...input, quote: { ...quote, fee } }),
    ).toBeUndefined();
  });

  it.each([ESwapQuoteKind.SELL, ESwapQuoteKind.BUY])(
    'checks the active limit input side even when the %s amount still matches',
    (kind) => {
      const limit = {
        ...input,
        swapType: ESwapTabSwitchType.LIMIT,
        event: { ...input.event, userMarketPriceRate: '2400' },
        quote: { ...quote, kind, protocol: EProtocolOfExchange.LIMIT },
        toAmountIsInput: kind === ESwapQuoteKind.BUY,
        limitPrice: { fromToken, toToken, rate: '2400' },
      };
      expect(getSwapQuoteSavings(limit)?.costSavings).toBe('4.70');
      expect(
        getSwapQuoteSavings({
          ...limit,
          toAmountIsInput: !limit.toAmountIsInput,
        }),
      ).toBeUndefined();
    },
  );

  it.each([ESwapQuoteKind.SELL, ESwapQuoteKind.BUY])(
    'drops the previous %s savings when the limit price is cleared',
    (kind) => {
      const limit = {
        ...input,
        swapType: ESwapTabSwitchType.LIMIT,
        event: { ...input.event, userMarketPriceRate: '2400' },
        quote: { ...quote, kind, protocol: EProtocolOfExchange.LIMIT },
        toAmountIsInput: kind === ESwapQuoteKind.BUY,
      };
      for (const rate of [undefined, '', '0', '0.', '-1', 'NaN', 'Infinity']) {
        expect(
          getSwapQuoteSavings({
            ...limit,
            limitPrice: { fromToken, toToken, rate },
          }),
        ).toBeUndefined();
      }
    },
  );

  it.each([ESwapQuoteKind.SELL, ESwapQuoteKind.BUY])(
    'matches the requested %s limit price even when approval is needed',
    (kind) => {
      const limit = {
        ...input,
        swapType: ESwapTabSwitchType.LIMIT,
        quote: {
          ...quote,
          kind,
          protocol: EProtocolOfExchange.LIMIT,
          allowanceResult: { allowanceTarget: '0xabc', amount: '2' },
        },
        toAmountIsInput: kind === ESwapQuoteKind.BUY,
        event: { ...input.event, userMarketPriceRate: '2400' },
        limitPrice: { fromToken, toToken, rate: '2400.00' },
      };
      expect(getSwapQuoteSavings(limit)?.costSavings).toBe('4.70');
      for (const rate of ['0', '2500']) {
        expect(
          getSwapQuoteSavings({
            ...limit,
            limitPrice: { ...limit.limitPrice, rate },
          }),
        ).toBeUndefined();
      }
      expect(
        getSwapQuoteSavings({ ...limit, event: input.event }),
      ).toBeUndefined();
    },
  );

  it('requires the current scaled limit price even before the next quote starts', () => {
    const scaled = { ...fromToken, balanceMultiplier: '2' };
    const limit = {
      ...input,
      fromToken: scaled,
      fromAmount: '4',
      swapType: ESwapTabSwitchType.LIMIT,
      quote: {
        ...quote,
        protocol: EProtocolOfExchange.LIMIT,
        fromTokenInfo: scaled,
      },
      limitPrice: { fromToken: scaled, toToken, rate: '2400' },
      scaledLimitPriceKey: '1:2400',
    };
    expect(getSwapQuoteSavings(limit)?.costSavings).toBe('4.70');
    expect(
      getSwapQuoteSavings({
        ...limit,
        limitPrice: {
          ...limit.limitPrice,
          priceRatio: { from: '1', to: '2401' },
        },
      }),
    ).toBeUndefined();
    expect(
      getSwapQuoteSavings({ ...limit, scaledLimitPriceKey: undefined }),
    ).toBeUndefined();
    expect(
      getSwapQuoteSavings({
        ...limit,
        scaledLimitPriceKey: undefined,
        limitPrice: { ...limit.limitPrice, priceRatio: { from: '0', to: '1' } },
      }),
    ).toBeUndefined();
  });

  it.each([
    { quote: undefined },
    { quote: { ...quote, fee: undefined } },
    { quote: { ...quote, errorMessage: 'Unavailable' } },
    { quote: { ...quote, toAmount: '0' } },
    { quote: { ...quote, toAmount: 'Infinity' } },
    { quote: { ...quote, limit: { min: '3' } } },
    { quote: { ...quote, limit: { max: '1' } } },
    {
      quote: {
        ...quote,
        allowanceResult: { allowanceTarget: '0xabc', amount: '1' },
      },
    },
    { fromAmount: '1' },
    { toToken: { ...toToken, networkId: 'evm--10' } },
    { fromToken: { ...fromToken, contractAddress: '0xdef' } },
    { settledForCurrentInput: false },
    { shouldRefreshQuote: true },
    { event: { ...input.event, eventId: 'next' } },
    { event: { ...input.event, paused: true } },
    { event: { ...input.event, interrupted: true } },
    { providerKeys: [] },
  ])('drops stale or unusable savings for %p', (change) => {
    expect(getSwapQuoteSavings({ ...input, ...change })).toBeUndefined();
  });

  it.each([
    ['', '2', '4.70'],
    ['0', '2', undefined],
    ['1.99', '2.5', undefined],
    ['3.01', '2.5', undefined],
    ['2', '2.5', '4.70'],
    ['3', '2.5', '4.70'],
    ['2.5', '1.99', undefined],
    ['2.5', '3.01', undefined],
    ['', '1.99', undefined],
    ['', '3.01', undefined],
    ['2', undefined, undefined],
    ['2', 'NaN', undefined],
    ['2', '0x2', undefined],
  ] as const)(
    'checks both pay amounts for buy limit savings (order %p, quote %p)',
    (fromAmount, quotedAmount, expected) => {
      const savings = getSwapQuoteSavings({
        ...input,
        swapType: ESwapTabSwitchType.LIMIT,
        fromAmount,
        toAmountIsInput: true,
        event: { ...input.event, userMarketPriceRate: '2400' },
        limitPrice: { fromToken, toToken, rate: '2400' },
        quote: {
          ...quote,
          kind: ESwapQuoteKind.BUY,
          protocol: EProtocolOfExchange.LIMIT,
          fromAmount: quotedAmount,
          limit: { min: '2', max: '3' },
        },
      });
      expect(savings?.costSavings).toBe(expected);
    },
  );

  it('keeps savings at an inclusive provider limit with matching allowance', () => {
    expect(
      getSwapQuoteSavings({
        ...input,
        quote: {
          ...quote,
          limit: { min: '2', max: '2' },
          allowanceResult: { allowanceTarget: '0xabc', amount: '2' },
        },
      })?.costSavings,
    ).toBe('4.70');
  });

  it('only shows the newly selected provider after its own refresh response', () => {
    const next = {
      ...quote,
      info: { provider: 'b', providerName: 'B' },
      fee: { costSavings: '2.15', percentageFee: 0.1 },
    };
    expect(getSwapQuoteSavings(input)?.costSavings).toBe('4.70');
    expect(getSwapQuoteSavings({ ...input, quote: next })).toBeUndefined();
    expect(
      getSwapQuoteSavings({
        ...input,
        quote: next,
        providerKeys: [buildSwapQuoteProviderKey(next)],
      }),
    ).toEqual({
      costSavings: '2.15',
      messageId: ETranslations.swap_fee_save,
    });
  });
});
