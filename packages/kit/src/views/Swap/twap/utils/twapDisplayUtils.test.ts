import BigNumber from 'bignumber.js';
import { createIntl } from 'react-intl';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';
import frMessages from '@onekeyhq/shared/src/locale/json/fr_FR.json';
import zhMessages from '@onekeyhq/shared/src/locale/json/zh_CN.json';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import { applySwapTwapTerms } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import {
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
  SWAP_TWAP_PROVIDER,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderState,
  ISwapTwapQuoteResult,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  evaluateTwapNextPartWarning,
  formatTwapAtomAmount,
  formatTwapCurrentRate,
  formatTwapDuration,
  formatTwapNextPartWarning,
  formatTwapNumber,
  formatTwapOrderAmount,
  formatTwapOrderPrices,
  formatTwapPartTimes,
  formatTwapPriceBound,
  formatTwapScheduleSummary,
  formatTwapSurplusPercent,
  getNextTwapWindowTime,
  getTwapDisplayProgress,
  getTwapDurationLabelParts,
  getTwapMinSellPerPart,
  getTwapOrderStatusBadgeConfig,
  getTwapPartDisplayStatus,
  getTwapPartStatusBadgeConfig,
  groupTwapOrdersByDay,
  resolveTwapChartProtection,
  resolveTwapEffectiveOrderState,
  resolveTwapRateTarget,
} from './twapDisplayUtils';

const usdcToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
  price: '1',
};

const wbtcToken: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599',
  symbol: 'WBTC',
  name: 'Wrapped BTC',
  decimals: 8,
  price: '110500',
};

describe('twapDisplayUtils', () => {
  it.each([
    'Min amount requires 0.0000123456 WBTC',
    '最低金額要求 0.0000123456 WBTC',
    '最小金額は0.0000123456 WBTCが必要です',
    '최소 금액은 0.0000123456 WBTC이 필요합니다',
  ])('preserves the quoted per-part precision for %s', (errorMessage) => {
    const intl = createIntl({ locale: 'zh-CN', messages: zhMessages });
    const minimum = getTwapMinSellPerPart(intl, {
      provider: SWAP_TWAP_PROVIDER,
      fromTokenInfo: wbtcToken,
      toTokenInfo: usdcToken,
      errorMessage,
      raw: {},
    });
    expect(minimum).toEqual({ amount: '0.0000123456', symbol: 'WBTC' });
    expect(
      intl.formatMessage(
        { id: ETranslations.swap_twap_min_sell_per_part__desc },
        minimum,
      ),
    ).toBe('每份卖出金额需至少为 0.0000123456 WBTC');
  });

  it.each([
    [2, 300, '2 份 · 每隔 5 分钟 · 约 5 分钟'],
    [6, 300, '6 份 · 每隔 5 分钟 · 约 25 分钟'],
    [2, 86_400, '2 份 · 每隔 1 天 · 约 1 天'],
  ])(
    'summarizes time to the last of %i parts spaced %i seconds apart',
    (numberOfParts, intervalSeconds, expected) => {
      const intl = createIntl({ locale: 'zh-CN', messages: zhMessages });
      expect(
        formatTwapScheduleSummary(intl, { numberOfParts, intervalSeconds }),
      ).toBe(expected);
    },
  );

  it('localizes durations with each language spacing', () => {
    const en = createIntl({ locale: 'en', messages: enMessages });
    const zh = createIntl({ locale: 'zh-CN', messages: zhMessages });

    expect(formatTwapDuration(en, 3600)).toBe('1h');
    expect(formatTwapDuration(en, 90 * 60)).toBe('1.5h');
    expect(formatTwapDuration(zh, 3600)).toBe('1 小时');
    expect(formatTwapDuration(zh, 7 * 24 * 3600)).toBe('1 周');
    const fr = createIntl({ locale: 'fr-FR', messages: frMessages });
    expect(formatTwapDuration(fr, 100 * 3600)).toBe('4,2 j');
    expect(getTwapDurationLabelParts(en, 300)).toEqual({
      prefix: '',
      count: '5',
      suffix: 'm',
    });
    expect(getTwapDurationLabelParts(zh, 300)).toEqual({
      prefix: '',
      count: '5',
      suffix: ' 分钟',
    });
  });

  it('formats current rate with stablecoin as quote asset by default and supports inversion', () => {
    expect(
      formatTwapCurrentRate({
        fromToken: usdcToken,
        toToken: wbtcToken,
      }),
    ).toBe('1 WBTC = 110,500 USDC');

    expect(
      formatTwapCurrentRate({
        fromToken: usdcToken,
        toToken: wbtcToken,
        inverted: true,
      }),
    ).toBe('1 USDC = 0.00000905 WBTC');
  });

  it('keeps full units, small fills and genuine zero distinct', () => {
    expect(formatTwapAtomAmount('1000000000000000', 6)).toBe('1,000,000,000');
    expect(formatTwapAtomAmount('10000000000', 18)).toBe('0.00000001');
    expect(formatTwapAtomAmount('1', 18)).toBe('0.000000000000000001');
    expect(formatTwapAtomAmount('0', 18)).toBe('0');
    expect(formatTwapNumber('1234.567891')).toBe('1,234.5679');
    expect(formatTwapNumber('1.2344499')).toBe('1.2344');
    expect(formatTwapNumber('invalid')).toBe('0');
  });

  it('compacts only large amounts and keeps tiny fills and missing amounts distinct', () => {
    expect(formatTwapOrderAmount('1000000000', 6, true)).toBe('1K');
    expect(formatTwapOrderAmount('1234567890123400', 6, true)).toBe('1.23B');
    expect(formatTwapOrderAmount('999999999999', 6, true)).toBe('1M');
    expect(formatTwapOrderAmount('2160', 6, true)).toBe('0.00216');
    expect(formatTwapOrderAmount('1', 18, true)).toBe('0.000000000000000001');
    expect(formatTwapOrderAmount('0', 6, true)).toBe('0');
    expect(formatTwapOrderAmount('2e15', 6, true)).toBeUndefined();
    expect(formatTwapOrderAmount('1000000000', 6)).toBe('1,000');
  });

  it('keeps the full rate in either direction beyond division precision', () => {
    const pair = { fromToken: wbtcToken, toToken: usdcToken };
    const tiny = '1 WBTC = 0.000000000000000000001 USDC';
    expect(formatTwapCurrentRate({ ...pair, instantRate: '1e9' })).toBe(
      '1 WBTC = 1,000,000,000 USDC',
    );
    expect(
      formatTwapCurrentRate({ ...pair, fromAmount: '1e23', toAmount: '100' }),
    ).toBe(tiny);
    expect(
      formatTwapCurrentRate({
        fromToken: usdcToken,
        toToken: wbtcToken,
        instantRate: '1e21',
      }),
    ).toBe(tiny);
    expect(
      formatTwapCurrentRate({
        ...pair,
        instantRate: '1e-21',
        inverted: true,
      }),
    ).toBe('1 USDC = 1,000,000,000,000,000,000,000 WBTC');
    const { locale, messages } = appLocale.intl;
    try {
      appLocale.setLocale('de', messages);
      expect(formatTwapNumber('1000000000.125')).toBe('1.000.000.000,125');
      expect(formatTwapOrderAmount('1234567890123400', 6, true)).toBe('1,23B');
      expect(formatTwapAtomAmount('10000000000', 18)).toBe('0,00000001');
      expect(formatTwapCurrentRate({ ...pair, instantRate: '1e-21' })).toBe(
        tiny.replace('.', ','),
      );
    } finally {
      appLocale.setLocale(locale, messages);
    }
  });

  describe('formatTwapOrderPrices', () => {
    const average = (
      from: string,
      to: string,
      executedSellAmount: string,
      executedBuyAmount: string,
    ) =>
      formatTwapOrderPrices({
        fromToken: { symbol: from, decimals: 0 },
        toToken: { symbol: to, decimals: 0 },
        state: {
          partSellAmount: '0',
          minPartLimit: '0',
          executedSellAmount,
          executedBuyAmount,
        },
      }).average;

    it('uses the stablecoin as quote when only the bought token is one', () => {
      expect(average('WETH', 'USDC', '1', '2000')).toBe(
        '1 WETH = 2,000.0000 USDC',
      );
      expect(average('USDC', 'WBTC', '110500', '1')).toBe(
        '1 WBTC = 110,500.0000 USDC',
      );
      expect(average('WETH', 'WBTC', '20', '1')).toBe('1 WBTC = 20.0000 WETH');
      expect(average('USDT', 'USDC', '1', '1')).toBe('1 USDC = 1.0000 USDT');
      expect(average('WETH', 'USDC', '0', '1')).toBeUndefined();
      expect(average('WETH', 'USDC', '1', '0')).toBeUndefined();
      expect(average('WETH', 'USDC', '1', 'invalid')).toBeUndefined();
    });

    it('shares the finer precision across a decimal boundary and rounds the floor down', () => {
      const order = {
        fromToken: { symbol: 'XYZ', decimals: 6 },
        toToken: usdcToken,
        state: {
          partSellAmount: '1000000',
          minPartLimit: '99999',
          executedSellAmount: '1000000',
          executedBuyAmount: '100025',
        },
      };
      const prices = formatTwapOrderPrices(order);
      expect(prices).toEqual({
        average: '1 XYZ = 0.10003 USDC',
        bound: '1 XYZ ≥ 0.09999 USDC',
      });
      expect(formatTwapOrderPrices({ ...order, inverted: true }).bound).toBe(
        prices.bound,
      );
    });

    it('rounds an unfilled cap up in details without reducing Review precision', () => {
      const pair = {
        fromToken: usdcToken,
        toToken: { symbol: 'XYZ', decimals: 6 },
      };
      const part = { partSellAmount: '1234510', minPartLimit: '1000000' };
      expect(
        formatTwapOrderPrices({
          ...pair,
          state: { ...part, executedSellAmount: '0', executedBuyAmount: '0' },
        }),
      ).toEqual({ average: undefined, bound: '1 XYZ ≤ 1.2346 USDC' });
      expect(formatTwapPriceBound({ ...pair, part })).toBe(
        '1 XYZ ≤ 1.23451 USDC',
      );
    });

    it('uses token decimals for the executed price and omits unfilled orders', () => {
      const pair = {
        fromToken: { symbol: 'USDC', decimals: 6 },
        toToken: { symbol: 'WBTC', decimals: 8 },
      };
      expect(
        formatTwapOrderPrices({
          ...pair,
          state: {
            partSellAmount: '0',
            minPartLimit: '0',
            executedSellAmount: '20000000000',
            executedBuyAmount: '18080000',
          },
        }).average,
      ).toBe('1 WBTC = 110,619.4690 USDC');
      expect(
        formatTwapOrderPrices({
          ...pair,
          state: {
            partSellAmount: '0',
            minPartLimit: '0',
            executedSellAmount: '0',
            executedBuyAmount: '0',
          },
        }).average,
      ).toBeUndefined();
    });

    it('rounds actual fills once, keeping small prices and full units', () => {
      const priceOf = (sell: string, buy = '1') =>
        average('XYZ', 'USDC', sell, buy);
      expect(priceOf('100000')).toBe('1 XYZ = 0.00001000 USDC');
      expect(priceOf('2500000')).toBe('1 XYZ = 0.0000004000 USDC');
      expect(priceOf('3')).toBe('1 XYZ = 0.3333 USDC');
      expect(priceOf('1000000000', '123456789')).toBe('1 XYZ = 0.1235 USDC');
      expect(priceOf('1000000', '1234567891')).toBe('1 XYZ = 1,234.5679 USDC');
      expect(priceOf('100000', '123445')).toBe('1 XYZ = 1.2345 USDC');
      expect(priceOf('1', '1000000000')).toBe(
        '1 XYZ = 1,000,000,000.0000 USDC',
      );
    });
  });

  describe('formatTwapPriceBound', () => {
    it('never promises more than 100.08 USDC for 10,000,000 PEPE', () => {
      const pepe = { symbol: 'PEPE', decimals: 18 };
      const pepeAtoms = '10000000000000000000000000';
      expect(
        formatTwapPriceBound({
          fromToken: pepe,
          toToken: usdcToken,
          part: { partSellAmount: pepeAtoms, minPartLimit: '100080000' },
        }),
      ).toBe('1 PEPE ≥ 0.00001 USDC');
      expect(
        formatTwapPriceBound({
          fromToken: usdcToken,
          toToken: pepe,
          part: { partSellAmount: '100010000', minPartLimit: pepeAtoms },
        }),
      ).toBe('1 PEPE ≤ 0.00001001 USDC');
    });

    // Same decimals on both sides so the atomic ratio is the price.
    const token = { symbol: 'XYZ', decimals: 6 };
    const large = new BigNumber('1e30');
    const tiny = `0.${'0'.repeat(30)}`;
    it.each([
      ['1', '8', '0.125', '0.125'],
      ['2', '3', '0.666666', '0.666667'],
      ['1', '10001', '0.00009999', '0.0001'],
      // A preliminary division at 20 decimal places would lose the remainder.
      [large.minus(1).toFixed(), large.toFixed(), '0.999999', '1'],
      [large.plus(1).toFixed(), large.toFixed(), '1', '1.000001'],
      ['1', large.times(3).toFixed(), `${tiny}3333`, `${tiny}3334`],
    ])('rounds %s / %s outward only once', (num, den, floor, cap) => {
      expect(
        formatTwapPriceBound({
          fromToken: token,
          toToken: usdcToken,
          part: { partSellAmount: den, minPartLimit: num },
        }),
      ).toBe(`1 XYZ ≥ ${floor} USDC`);
      expect(
        formatTwapPriceBound({
          fromToken: usdcToken,
          toToken: token,
          part: { partSellAmount: num, minPartLimit: den },
        }),
      ).toBe(`1 XYZ ≤ ${cap} USDC`);
    });

    it('localizes separators without rounding the review price again', () => {
      const { locale, messages } = appLocale.intl;
      const params = {
        fromToken: wbtcToken,
        toToken: usdcToken,
        part: { partSellAmount: '100000000', minPartLimit: '1234567891' },
      };
      try {
        appLocale.setLocale('de', messages);
        expect(formatTwapPriceBound(params)).toBe('1 WBTC ≥ 1.234,567891 USDC');
      } finally {
        appLocale.setLocale(locale, messages);
      }
    });

    it('omits missing or invalid atomic amounts', () => {
      const pair = { fromToken: usdcToken, toToken: wbtcToken };
      expect(formatTwapPriceBound(pair)).toBeUndefined();
      for (const invalid of ['', '0', '-1', '0.5', 'NaN', 'Infinity']) {
        expect(
          formatTwapPriceBound({
            ...pair,
            part: { partSellAmount: invalid, minPartLimit: '1' },
          }),
        ).toBeUndefined();
        expect(
          formatTwapPriceBound({
            ...pair,
            part: { partSellAmount: '1', minPartLimit: invalid },
          }),
        ).toBeUndefined();
      }
    });
  });

  describe('formatTwapSurplusPercent', () => {
    const fill = {
      partSellAmount: '1000000000000000000',
      minPartLimit: '100000000',
      executedSellAmount: '1000000000000000000',
      executedBuyAmount: '105000000',
    };

    it('uses actual proceeds as the denominator even with different token decimals', () => {
      expect(formatTwapSurplusPercent(fill)).toBe('+4.76%');
    });

    it('scales the minimum to total sold volume without rounding each part', () => {
      expect(
        formatTwapSurplusPercent({
          partSellAmount: '3',
          minPartLimit: '1',
          executedSellAmount: '8',
          executedBuyAmount: '4',
        }),
      ).toBe('+33.33%');
    });

    it('rounds only once at the half basis point boundary', () => {
      const surplus = (minPartLimit: string) =>
        formatTwapSurplusPercent({
          ...fill,
          executedBuyAmount: '100000000000000000000000',
          minPartLimit,
        });
      expect(surplus('99985000000000000000001')).toBe('+0.01%');
      expect(surplus('99985000000000000000000')).toBe('+0.02%');
    });

    it('distinguishes a tiny improvement from a fill at or below the limit', () => {
      const surplus = (executedBuyAmount: string) =>
        formatTwapSurplusPercent({ ...fill, executedBuyAmount });
      expect(surplus('100000001')).toBe('<0.01%');
      expect(surplus('100000000')).toBe('0%');
      expect(surplus('99999999')).toBe('0%');
    });

    it('requires positive integer amounts on both sides of both rates', () => {
      for (const key of Object.keys(fill)) {
        for (const value of [
          '0',
          '-1',
          '0.5',
          'NaN',
          'Infinity',
          '',
          '1e6',
          '0x10',
          '1.0',
          '+1',
        ]) {
          expect(
            formatTwapSurplusPercent({ ...fill, [key]: value }),
          ).toBeUndefined();
        }
      }
    });
  });

  describe('TWAP order funding warnings', () => {
    const baseOrder = {
      id: 'order-1',
      networkId: 'evm--1',
      userAddress: '0x1111111111111111111111111111111111111111',
      twapSalt: '0x01',
      twapStaticInput: '0x02',
      createTxId: '0x03',
      createdAt: 1_700_000_000_000,
      fromToken: usdcToken,
      toToken: wbtcToken,
      fromTokenAmount: '120000',
      numberOfParts: 6,
      timeBetweenParts: 3600,
      priceProtectionPercent: 5,
      lastState: {
        singleOrderHash: '0xhash',
        active: true,
        status: ESwapTwapOrderStatus.OPEN,
        numberOfParts: 6,
        timeBetweenParts: 3600,
        filledParts: 2,
        totalSellAmount: '120000000000',
        executedSellAmount: '40000000000',
        executedBuyAmount: '36180000',
        partSellAmount: '20000000000',
        minPartLimit: '17237600',
        t0: 1_700_000_000,
        endTime: 1_700_021_600,
        sellToken: usdcToken.contractAddress,
        buyToken: wbtcToken.contractAddress,
        receiver: '0x1111111111111111111111111111111111111111',
        parts: [
          {
            index: 4,
            validFrom: 1_700_010_800,
            validTo: 1_700_014_400,
            orderUid: '0xuid4',
            status: ESwapTwapPartStatus.OPEN,
            sellAmount: '20000000000',
            buyAmount: '17237600',
            executedSellAmount: '0',
            executedBuyAmount: '0',
          },
          {
            index: 5,
            validFrom: 1_700_014_400,
            validTo: 1_700_018_000,
            orderUid: '0xuid5',
            status: ESwapTwapPartStatus.PENDING,
            sellAmount: '20000000000',
            buyAmount: '17237600',
            executedSellAmount: '0',
            executedBuyAmount: '0',
          },
        ],
      },
    } satisfies ISwapTwapLocalOrder;

    const { lastState } = baseOrder;
    const [openPart] = lastState.parts;
    const warningAt = (nowMs: number, parts = lastState.parts) =>
      evaluateTwapNextPartWarning({
        order: { ...baseOrder, lastState: { ...lastState, parts } },
        nowMs,
        walletBalance: '8240',
        allowance: '80000',
        retainedAllowance: '12000',
      });

    const state: ISwapTwapOrderState = {
      ...lastState,
      numberOfParts: 3,
      filledParts: 1,
      totalSellAmount: '15000000',
      executedSellAmount: '5000000',
      partSellAmount: '5000000',
      endTime: lastState.t0 + 3 * lastState.timeBetweenParts,
      parts: [1, 2, 3].map((index) => ({
        ...openPart,
        index,
        validFrom: lastState.t0 + (index - 1) * lastState.timeBetweenParts,
        validTo: lastState.t0 + index * lastState.timeBetweenParts,
        status:
          index === 1
            ? ESwapTwapPartStatus.FILLED
            : ESwapTwapPartStatus.PENDING,
        sellAmount: '5000000',
        executedSellAmount: index === 1 ? '5000000' : '0',
      })),
    };
    const [filled, current, future] = state.parts;
    const funding = (
      walletBalance?: string,
      allowance = '10',
      snapshot = state,
    ) =>
      evaluateTwapNextPartWarning({
        order: {
          ...baseOrder,
          numberOfParts: 3,
          // The indexed plan takes precedence over the cached input.
          fromTokenAmount: '16',
          lastState: snapshot,
        },
        nowMs: current.validFrom * 1000,
        walletBalance,
        allowance,
        retainedAllowance: '0',
      });

    it('uses all pending windows for progress, deadlines and funding without fetching parts', () => {
      const summary = {
        ...state,
        parts: [],
        numberOfParts: 4,
        skippedParts: 1,
        hasPartActivity: true,
        fundingWindows: [current, future].map(
          ({ index, validFrom, validTo, sellAmount, executedSellAmount }) => ({
            index: index + 1,
            validFrom,
            validTo,
            sellAmount,
            executedSellAmount,
          }),
        ),
      };
      const now = current.validFrom * 1000;
      expect(getTwapDisplayProgress(summary, now)).toMatchObject({
        progressPercent: 50,
        remainingParts: 2,
        currentPartIndex: 3,
        nextPartTime: current.validFrom,
      });
      expect(
        getNextTwapWindowTime([{ ...baseOrder, lastState: summary }], now),
      ).toBe(current.validTo * 1000);
      expect(funding('5', '10', summary)).toMatchObject({
        kind: 'balance',
        partNumber: 4,
        deficit: '5',
        deadline: future.validFrom,
      });
      expect(funding('10', '0', summary)).toMatchObject({
        kind: 'allowance',
        partNumber: 3,
      });
      const exhausted = {
        ...summary,
        fundingWindows: [],
        parts: state.parts,
        hasPartActivity: false,
      };
      expect(funding('0', '0', exhausted)).toBeUndefined();
      expect(getTwapDisplayProgress(exhausted, now).remainingParts).toBe(0);
    });

    it('shows the original plan and the full shortfall at the first uncovered part', () => {
      const warning = funding('5');
      expect(
        warning &&
          formatTwapNextPartWarning({
            intl: createIntl({ locale: 'zh-CN', messages: zhMessages }),
            warning,
            tokenSymbol: 'USDC',
          }),
      ).toEqual({
        title: 'USDC 余额不足',
        description: '原计划卖出 15 USDC，需再补充 5 USDC，确保订单顺利执行。',
      });
      expect(warning).toMatchObject({
        kind: 'balance',
        partNumber: 3,
        deadline: future.validFrom,
        plannedDisplayAmount: '15 USDC',
        deficit: '5',
        deficitDisplayAmount: '5 USDC',
      });
      expect(funding('0')).toMatchObject({
        kind: 'balance',
        partNumber: 2,
        deadline: current.validTo,
        plannedDisplayAmount: '15 USDC',
        deficit: '10',
        deficitDisplayAmount: '10 USDC',
      });
      expect(funding('10')).toBeUndefined();
    });

    it('prioritizes the current balance, then current approval, before later funding', () => {
      expect(funding('0', '0')).toMatchObject({
        kind: 'balance',
        partNumber: 2,
      });
      expect(funding('5', '0')).toMatchObject({
        kind: 'allowance',
        partNumber: 2,
        deadline: current.validTo,
        unsoldAmount: '10',
        deficitDisplayAmount: '10 USDC',
      });
    });

    it.each([
      ESwapTwapPartStatus.SKIPPED,
      ESwapTwapPartStatus.CANCELLED,
      ESwapTwapPartStatus.FILLED,
    ])('excludes a %s part even if its window has not closed', (status) => {
      expect(
        funding('0', '10', {
          ...state,
          parts: [filled, { ...current, status }, future],
        }),
      ).toMatchObject({
        partNumber: 3,
        deficit: '5',
        plannedDisplayAmount: '15 USDC',
      });
    });

    it('excludes a pending part as soon as its window closes', () => {
      expect(
        funding('0', '15', {
          ...state,
          filledParts: 0,
          executedSellAmount: '0',
          parts: [
            {
              ...filled,
              status: ESwapTwapPartStatus.PENDING,
              executedSellAmount: '0',
            },
            current,
            future,
          ],
        }),
      ).toMatchObject({ partNumber: 2, deficit: '10' });
    });

    it('subtracts partial fills and preserves every decimal in the displayed and prefilled deficit', () => {
      expect(
        funding('4', '10', {
          ...state,
          executedSellAmount: '6000001',
          parts: [
            filled,
            { ...current, executedSellAmount: '1000001' },
            future,
          ],
        }),
      ).toMatchObject({
        partNumber: 3,
        deficit: '4.999999',
        deficitDisplayAmount: '4.999999 USDC',
      });
    });

    it('checks approval only for the unfilled amount of the first executable part', () => {
      const partial = {
        ...state,
        executedSellAmount: '9000000',
        parts: [filled, { ...current, executedSellAmount: '4000000' }, future],
      };
      expect(funding('1', '1', partial)).toMatchObject({
        kind: 'balance',
        partNumber: 3,
        deficit: '5',
      });
      expect(funding('1', '0.999999', partial)).toMatchObject({
        kind: 'allowance',
        partNumber: 2,
        unsoldAmount: '6',
      });
    });

    it('never rounds the displayed plan below the full shortfall', () => {
      const warning = funding('0', '12', {
        ...state,
        totalSellAmount: '10000002',
        executedSellAmount: '0',
        partSellAmount: '5000001',
        parts: [current, future].map((part) => ({
          ...part,
          sellAmount: '5000001',
        })),
      });
      expect(warning).toMatchObject({
        plannedDisplayAmount: '10.000002 USDC',
        deficitDisplayAmount: '10.000002 USDC',
      });
    });

    it('caps the shortfall at the unsold order amount even when less than one part remains', () => {
      const lastAtom = { ...state, executedSellAmount: '14999999' };
      expect(funding('0.000001', '0.000001', lastAtom)).toBeUndefined();
      expect(funding('0', '10', lastAtom)).toMatchObject({
        deficit: '0.000001',
        deficitDisplayAmount: '0.000001 USDC',
      });
    });

    it.each([undefined, '', 'NaN', '-1', 'Infinity'])(
      'does not assume a wallet balance of %s is zero',
      (balance) => {
        expect(funding(balance)).toBeUndefined();
      },
    );

    it('avoids a speculative amount when funding data is unavailable or invalid', () => {
      expect(funding('0', '10', { ...state, parts: [] })).toBeUndefined();
      expect(
        evaluateTwapNextPartWarning({
          order: { ...baseOrder, fromToken: { ...usdcToken, decimals: 1.5 } },
          walletBalance: '0',
          retainedAllowance: '0',
          nowMs: openPart.validFrom * 1000,
        }),
      ).toBeUndefined();
      expect(
        funding('0', '10', { ...state, totalSellAmount: 'NaN' }),
      ).toBeUndefined();
      expect(
        funding('0', '10', {
          ...state,
          parts: [filled, current, { ...future, executedSellAmount: '-1' }],
        }),
      ).toBeUndefined();
    });

    it('keeps the running OPEN part deadline when multiple parts need funding', () => {
      const nowMs = 1_700_012_000_000;
      expect(warningAt(nowMs)).toMatchObject({
        kind: 'balance',
        partNumber: 4,
        deadline: 1_700_014_400,
        plannedDisplayAmount: '120,000 USDC',
        deficit: '31760',
        deficitDisplayAmount: '31,760 USDC',
      });
      expect(
        evaluateTwapNextPartWarning({
          order: baseOrder,
          nowMs,
          walletBalance: '50000',
          allowance: '10000',
          retainedAllowance: '1200000.00004',
        }),
      ).toMatchObject({
        kind: 'allowance',
        partNumber: 4,
        deadline: 1_700_014_400,
        unsoldAmount: '80000',
        // The replacement approval still covers every order, without rounding.
        deficitDisplayAmount: '1,280,000.00004 USDC',
      });
      expect(
        evaluateTwapNextPartWarning({
          order: baseOrder,
          nowMs,
          walletBalance: '40000',
          allowance: '20000',
          retainedAllowance: '12000',
        }),
      ).toBeUndefined();
    });

    it('uses the start before a window and switches parts exactly at its end', () => {
      expect(warningAt(openPart.validFrom * 1000 - 1)).toMatchObject({
        partNumber: 4,
        deadline: openPart.validFrom,
      });
      expect(warningAt(openPart.validTo * 1000)).toMatchObject({
        partNumber: 5,
        deadline: 1_700_018_000,
      });
    });

    it('warns for the final OPEN part up to its exclusive deadline', () => {
      const lastPart = {
        ...openPart,
        index: 6,
        validFrom: lastState.endTime - lastState.timeBetweenParts,
        validTo: lastState.endTime,
      };
      const end = lastPart.validTo * 1000;
      expect(warningAt(end - 1, [lastPart])).toMatchObject({
        partNumber: 6,
        deadline: lastPart.validTo,
      });
      expect(warningAt(end, [lastPart])).toBeUndefined();
    });

    it.each([
      [0, 0],
      [0, 1_700_014_400],
      [Number.NaN, 1_700_014_400],
      [1_700_010_800, 0],
      [1_700_010_800, Infinity],
      [1_700_018_000, 1_700_014_400],
    ])('ignores invalid funding windows [%s, %s)', (validFrom, validTo) => {
      expect(
        warningAt(1_700_012_000_000, [{ ...openPart, validFrom, validTo }]),
      ).toBeUndefined();
    });
  });

  it('labels each part from the status the orders endpoint sends', () => {
    const labelOf = (status: string) =>
      getTwapPartStatusBadgeConfig(status as ESwapTwapPartStatus).labelKey;
    expect(labelOf('success')).toBe(ETranslations.Limit_order_status_filled);
    expect(labelOf('expired')).toBe(ETranslations.label_skipped);
    expect(labelOf('canceled')).toBe(
      ETranslations.Limit_order_status_cancelled,
    );
    expect(labelOf('pending')).toBe(ETranslations.global_pending);
  });

  describe('part times', () => {
    const at = (date: number, hours: number, minutes: number) =>
      new Date(2026, 11, date, hours, minutes).getTime() / 1000;

    beforeEach(() => {
      jest.useFakeTimers({ now: at(21, 9, 0) * 1000 });
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('shows only the clock time when every part is today', () => {
      expect(formatTwapPartTimes([at(21, 8, 0), at(21, 23, 59)])).toEqual([
        '08:00',
        '23:59',
      ]);
    });

    it('dates every part once one of them is on another day', () => {
      expect(formatTwapPartTimes([at(21, 23, 0), at(22, 0, 0)])).toEqual([
        '12/21 23:00',
        '12/22 00:00',
      ]);
      expect(formatTwapPartTimes([at(14, 4, 59), at(21, 4, 59)])).toEqual([
        '12/14 04:59',
        '12/21 04:59',
      ]);
    });

    // The clock reads 09:00 on the 21st.
    it.each([
      ['due later today', at(21, 10, 0), 604_800, '10:00'],
      ['due on another day', at(24, 4, 59), 604_800, '12/24 04:59'],
      ['that has started, by its end', at(21, 8, 30), 3600, '09:30'],
      ['after one whose window closed', at(21, 7, 30), 3600, '09:30'],
    ])('says when to act on a part %s', (_, validFrom, interval, timeText) => {
      const order: ISwapTwapLocalOrder = {
        id: 'order-3',
        networkId: 'evm--1',
        userAddress: '0x1111111111111111111111111111111111111111',
        twapSalt: '0x01',
        twapStaticInput: '0x02',
        createTxId: '0x03',
        createdAt: validFrom * 1000,
        fromToken: usdcToken,
        toToken: wbtcToken,
        fromTokenAmount: '4',
        numberOfParts: 4,
        timeBetweenParts: interval,
        priceProtectionPercent: 5,
      };
      const state = resolveTwapEffectiveOrderState(order);
      const lastState = {
        ...state,
        t0: validFrom,
        parts: state.parts.map((part, i) => ({
          ...part,
          validFrom: validFrom + i * interval,
          validTo: validFrom + (i + 1) * interval,
          status: ESwapTwapPartStatus.PENDING,
        })),
      };
      const warning = (funds: { walletBalance: string; allowance: string }) => {
        const result = evaluateTwapNextPartWarning({
          order: { ...order, lastState },
          retainedAllowance: '0',
          ...funds,
        });
        return result
          ? [result.kind, ...formatTwapPartTimes([result.deadline])]
          : undefined;
      };
      expect(warning({ walletBalance: '0', allowance: '4' })).toEqual([
        'balance',
        timeText,
      ]);
      expect(warning({ walletBalance: '4', allowance: '0' })).toEqual([
        'allowance',
        timeText,
      ]);
    });
  });

  it('maps status badges and fallback order state accurately', () => {
    expect(getTwapOrderStatusBadgeConfig(ESwapTwapOrderStatus.FILLED)).toEqual({
      badgeType: 'success',
      labelKey: ETranslations.Limit_order_status_filled,
    });
    expect(
      getTwapOrderStatusBadgeConfig(ESwapTwapOrderStatus.EXPIRED).badgeType,
    ).toBe('default');
    expect(
      getTwapOrderStatusBadgeConfig(ESwapTwapOrderStatus.PARTIALLY_FILLED)
        .badgeType,
    ).toBe('warning');
    expect(
      getTwapOrderStatusBadgeConfig(ESwapTwapOrderStatus.CANCELLED).badgeType,
    ).toBe('default');
    expect(
      getTwapPartStatusBadgeConfig(ESwapTwapPartStatus.CANCELLED).badgeType,
    ).toBe('default');
    expect(
      getTwapPartStatusBadgeConfig(ESwapTwapPartStatus.PENDING, true).badgeType,
    ).toBe('warning');
    expect(
      getTwapPartStatusBadgeConfig(ESwapTwapPartStatus.OPEN, true).badgeType,
    ).toBe('warning');

    const order: ISwapTwapLocalOrder = {
      id: 'order-2',
      networkId: 'evm--1',
      userAddress: '0x1111111111111111111111111111111111111111',
      twapSalt: '0x01',
      twapStaticInput: '0x02',
      createTxId: '0x03',
      createdAt: 1_700_000_000_000,
      fromToken: usdcToken,
      toToken: wbtcToken,
      fromTokenAmount: '120000',
      numberOfParts: 6,
      timeBetweenParts: 3600,
      priceProtectionPercent: 5,
    };
    const fallbackState = resolveTwapEffectiveOrderState(order);
    expect(fallbackState.parts).toHaveLength(6);
    expect(fallbackState.partSellAmount).toBe('20000000000');
    const afterApproval = order.createdAt + 3 * 3_600_000;
    expect(getNextTwapWindowTime([order], afterApproval)).toBe(Infinity);
    expect(
      evaluateTwapNextPartWarning({
        order: { ...order, lastState: fallbackState },
        nowMs: afterApproval,
        walletBalance: '0',
        retainedAllowance: '0',
      }),
    ).toBeUndefined();
    expect(getTwapDisplayProgress(fallbackState, afterApproval)).toMatchObject({
      currentPartIndex: 1,
      nextPartTime: undefined,
      remainingParts: 6,
    });
    for (const part of fallbackState.parts) {
      expect(getTwapPartDisplayStatus(part, afterApproval)).toBe(
        ESwapTwapPartStatus.PENDING,
      );
    }
    expect(
      getTwapDisplayProgress({
        ...fallbackState,
        parts: [],
        filledParts: 2,
      }),
    ).toMatchObject({
      currentPartIndex: 3,
      nextPartTime: undefined,
      remainingParts: 4,
      progressPercent: 33,
    });
    const skipped = {
      ...fallbackState,
      filledParts: 2,
      parts: [
        { ...fallbackState.parts[0], status: ESwapTwapPartStatus.SKIPPED },
      ],
    };
    expect(getTwapDisplayProgress(skipped).progressPercent).toBe(50);
    expect(
      getTwapDisplayProgress({
        ...skipped,
        status: ESwapTwapOrderStatus.PARTIALLY_FILLED,
      }).progressPercent,
    ).toBe(33);

    const cancelling = { ...order, cancelTxId: '0x04' };
    expect(resolveTwapEffectiveOrderState(cancelling).status).toBe(
      ESwapTwapOrderStatus.OPEN,
    );
    const cancelled = {
      ...fallbackState,
      active: false,
      status: ESwapTwapOrderStatus.CANCELLED,
    };
    expect(
      resolveTwapEffectiveOrderState({ ...cancelling, lastState: cancelled }),
    ).toEqual(cancelled);
  });

  it('groups orders under the day they were placed, newest first', () => {
    const at = (day: number, hour: number) =>
      new Date(2026, 11, day, hour, 0).getTime();
    const groups = groupTwapOrdersByDay([
      { id: 'a', createdAt: at(18, 12) },
      { id: 'b', createdAt: at(18, 1) },
      { id: 'c', createdAt: at(17, 23) },
      { id: 'd', createdAt: at(17, 9) },
    ]);
    expect(groups).toEqual([
      {
        title: formatDate(new Date(at(18, 12)), { hideTimeForever: true }),
        orders: [
          { id: 'a', createdAt: at(18, 12) },
          { id: 'b', createdAt: at(18, 1) },
        ],
      },
      {
        title: formatDate(new Date(at(17, 23)), { hideTimeForever: true }),
        orders: [
          { id: 'c', createdAt: at(17, 23) },
          { id: 'd', createdAt: at(17, 9) },
        ],
      },
    ]);
    expect(groups[0]?.title).not.toMatch(/:/);
    expect(groupTwapOrdersByDay([])).toEqual([]);
    // The list sorts an order without a placed time last.
    expect(
      groupTwapOrdersByDay([
        { id: 'a', createdAt: at(18, 12) },
        { id: 'z', createdAt: 0 },
      ]).map((group) => group.title),
    ).toEqual([
      formatDate(new Date(at(18, 12)), { hideTimeForever: true }),
      '--',
    ]);
  });

  it.each([
    {
      locale: 'en',
      messages: enMessages,
      running: 'In progress',
      open: 'Open',
    },
    {
      locale: 'fr-FR',
      messages: frMessages,
      running: 'En cours',
      open: 'Ouvert',
    },
    {
      locale: 'zh-CN',
      messages: zhMessages,
      running: '进行中',
      open: '进行中',
    },
  ])(
    'distinguishes a running part from its open order in $locale',
    ({ locale, messages, running, open }) => {
      const intl = createIntl({ locale, messages });
      const part = getTwapPartStatusBadgeConfig(ESwapTwapPartStatus.OPEN);
      const order = getTwapOrderStatusBadgeConfig(ESwapTwapOrderStatus.OPEN);
      expect(intl.formatMessage({ id: part.labelKey })).toBe(running);
      expect(order.labelKey).toBe(ETranslations.Limit_order_status_open);
      expect(intl.formatMessage({ id: order.labelKey })).toBe(open);
    },
  );

  it('only shows unsettled parts in progress within their windows', () => {
    const nowMs = 1_700_000_000_000;
    const nowSeconds = nowMs / 1000;

    const part = (status: ESwapTwapPartStatus, validFrom: number) =>
      getTwapPartDisplayStatus(
        { status, validFrom, validTo: validFrom + 3600 },
        nowMs,
      );
    expect(part(ESwapTwapPartStatus.PENDING, nowSeconds - 60)).toBe(
      ESwapTwapPartStatus.OPEN,
    );
    expect(part(ESwapTwapPartStatus.PENDING, nowSeconds + 60)).toBe(
      ESwapTwapPartStatus.PENDING,
    );
    expect(part(ESwapTwapPartStatus.FILLED, nowSeconds - 60)).toBe(
      ESwapTwapPartStatus.FILLED,
    );
    expect(part(ESwapTwapPartStatus.SKIPPED, nowSeconds - 60)).toBe(
      ESwapTwapPartStatus.SKIPPED,
    );
    // Past its window, until the endpoint reports how it ended.
    expect(part(ESwapTwapPartStatus.PENDING, nowSeconds - 3600)).toBe(
      ESwapTwapPartStatus.PENDING,
    );
    // A cached OPEN status still respects its original window.
    expect(part(ESwapTwapPartStatus.OPEN, nowSeconds - 60)).toBe(
      ESwapTwapPartStatus.OPEN,
    );
    expect(part(ESwapTwapPartStatus.OPEN, nowSeconds - 3600)).toBe(
      ESwapTwapPartStatus.PENDING,
    );
  });
});

describe('resolveTwapRateTarget', () => {
  const pair = {
    fromToken: { ...wbtcToken, price: '100000' },
    toToken: usdcToken,
    toIsBase: false,
  };

  it('maps a floor and its reciprocal cap to the same protection', () => {
    expect(resolveTwapRateTarget({ ...pair, rate: '80000' })).toEqual({
      priceProtectionPercent: 20,
    });
    expect(
      resolveTwapRateTarget({
        ...pair,
        fromAmount: '0.00',
        toIsBase: true,
        rate: '0.0000125',
      }),
    ).toEqual({ priceProtectionPercent: 20 });
  });

  it('uses the entered rate for both Review and build instead of converting the rounded percent back to a price', () => {
    const weth = {
      ...wbtcToken,
      symbol: 'WETH',
      decimals: 18,
      price: '1561.5985',
    };
    const input = { ...pair, fromToken: weth, rate: '1500' };
    expect(resolveTwapRateTarget(input)).toEqual({
      priceProtectionPercent: 3.95,
    });
    const cowTwap = {
      numberOfParts: 2,
      timeBetweenParts: 3600,
      partSellAmount: '1000000000000000000',
      minPartLimit: '1483518575',
      totalSellAmount: '2000000000000000000',
      appDataHash: '0xhash',
      fullAppData: '{}',
    };
    const quote: ISwapTwapQuoteResult = {
      provider: SWAP_TWAP_PROVIDER,
      fromTokenInfo: weth,
      toTokenInfo: usdcToken,
      toAmount: '3123.197',
      quoteResultCtx: { cowTwap },
      raw: { quoteResultCtx: { cowTwap } },
    };
    const order = { ...input, fromAmount: '2', quote };
    const target = resolveTwapRateTarget(order);
    expect(target).toEqual({
      priceProtectionPercent: 3.95,
      minPartLimit: '1500000000',
    });
    const adjusted =
      target &&
      applySwapTwapTerms({
        quote,
        quotedPercent: 5,
        intervalSeconds: 3600,
        ...target,
      });
    expect(adjusted?.raw).toMatchObject({
      quoteResultCtx: { cowTwap: { minPartLimit: '1500000000' } },
    });
    expect(
      resolveTwapChartProtection({
        ...order,
        quote: adjusted,
        priceProtectionPercent: 3.95,
      })?.price,
    ).toBe(1500);
    expect(
      formatTwapPriceBound({
        ...order,
        part: adjusted?.quoteResultCtx?.cowTwap,
      }),
    ).toBe('1 WETH ≥ 1,500 USDC');
  });

  it.each([
    ['99990', 0.01],
    ['99900', 0.1],
    ['50000', 50],
    ['95000.0000000000000000001', 5],
    ['94999.9999999999999999999', 5.01],
    ['49999.9999999999999999999', 50.01],
    ['10', 99.99],
    ['9.9999999999999999999', undefined],
    ['99900.0000000000000000001', 0.1],
    ['99990.0000000000000000001', undefined],
    ['105000', undefined],
    ['0', undefined],
    ['', undefined],
    ['.', undefined],
    ['0xffff', undefined],
  ] as const)(
    'checks the exact threshold %s before rounding',
    (rate, percent) => {
      expect(
        resolveTwapRateTarget({ ...pair, rate })?.priceProtectionPercent,
      ).toBe(percent);
    },
  );

  it('requires a price before entry and a valid quote after entry', () => {
    const input = { ...pair, rate: '95000' };
    expect(
      resolveTwapRateTarget({
        ...input,
        fromToken: { ...wbtcToken, price: undefined },
      }),
    ).toBeUndefined();
    expect(
      resolveTwapRateTarget({ ...input, fromAmount: '1' }),
    ).toBeUndefined();
  });
});

describe('resolveTwapChartProtection', () => {
  const pair = {
    fromToken: usdcToken,
    toToken: wbtcToken,
    priceProtectionPercent: 5,
    toIsBase: true,
  };

  it('estimates the same minimum buy rate in either direction before entry', () => {
    const cap = resolveTwapChartProtection({ ...pair, fromAmount: '' });
    expect(cap?.estimated).toBe(true);
    expect(cap?.price).toBeCloseTo(110_500 / 0.95, 8);
    const floor = resolveTwapChartProtection({
      ...pair,
      fromAmount: '0.00',
      toIsBase: false,
    });
    expect(floor?.estimated).toBe(true);
    expect(floor?.price).toBeCloseTo(0.95 / 110_500, 14);
  });

  it('uses a sell floor and buy cap for the same stablecoin quote currency', () => {
    expect(
      resolveTwapChartProtection({
        ...pair,
        fromToken: wbtcToken,
        toToken: usdcToken,
        toIsBase: false,
      }),
    ).toEqual({ price: 104_975, estimated: true });
  });

  const cowTwap = {
    numberOfParts: 2,
    timeBetweenParts: 3600,
    partSellAmount: '10000000000',
    minPartLimit: '8000000',
    totalSellAmount: '20000000000',
    appDataHash: '0xhash',
    fullAppData: '{}',
  };
  const quote: ISwapTwapQuoteResult = {
    provider: SWAP_TWAP_PROVIDER,
    fromTokenInfo: usdcToken,
    toTokenInfo: wbtcToken,
    toAmount: '0.16842105',
    quoteResultCtx: { cowTwap },
    raw: {},
  };
  const order = { ...pair, fromAmount: '20000', quote };

  it('rounds a wrapped sell amount up to the nearest buy atom for both directions', () => {
    const current = {
      ...quote,
      toAmount: '0.2',
      instantRate: '0.000005',
      shouldWrappedToken: usdcToken,
      raw: { quoteResultCtx: { cowTwap } },
    };
    const input = {
      ...order,
      fromToken: { ...usdcToken, isNative: true, decimals: 18 },
      fromAmount: '20000.000001',
      quote: current,
    };
    expect(resolveTwapRateTarget({ ...input, rate: '125000' })).toEqual({
      priceProtectionPercent: 20,
      minPartLimit: '8000000',
    });
    const cap = resolveTwapRateTarget({ ...input, rate: '124999.99' });
    const floor = resolveTwapRateTarget({
      ...input,
      toIsBase: false,
      rate: '0.00000800000001',
    });
    expect(cap).toEqual({
      priceProtectionPercent: 20,
      minPartLimit: '8000001',
    });
    expect(floor).toEqual(cap);
    const updated =
      cap &&
      applySwapTwapTerms({
        quote: current,
        quotedPercent: 20,
        intervalSeconds: 3600,
        ...cap,
      });
    const result = { ...input, quote: updated };
    expect(resolveTwapChartProtection(result)?.price).toBeLessThanOrEqual(
      124_999.99,
    );
    expect(
      resolveTwapChartProtection({ ...result, toIsBase: false })?.price,
    ).toBeGreaterThanOrEqual(0.000_008_000_000_01);
    expect(
      resolveTwapRateTarget({
        ...input,
        rate: '124999.999999999999999999999999999999999',
      }),
    ).toEqual({ priceProtectionPercent: 20, minPartLimit: '8000001' });
  });

  it('plots the Review cap of 10000 USDC per 0.08 WBTC and its reciprocal', () => {
    expect(resolveTwapChartProtection(order)).toMatchObject({
      price: 125_000,
      estimated: false,
    });
    expect(
      resolveTwapChartProtection({ ...order, toIsBase: false }),
    ).toMatchObject({
      price: 0.000_008,
      estimated: false,
    });
  });

  it('matches Review rounding for the buy cap and rounds the inverse floor down', () => {
    const part = {
      ...cowTwap,
      partSellAmount: '7000000',
      minPartLimit: '300000000',
    };
    const input = {
      ...order,
      quote: { ...quote, quoteResultCtx: { cowTwap: part } },
    };
    const cap = resolveTwapChartProtection(input);
    expect(cap?.priceText).toBe('2.333334');
    expect(formatTwapPriceBound({ ...pair, part })).toBe(
      '1 WBTC ≤ 2.333334 USDC',
    );
    const floor = resolveTwapChartProtection({ ...input, toIsBase: false });
    expect(floor?.priceText).toBe('0.428571');
  });

  it('uses the wrapped sell decimals when the native token is wrapped', () => {
    expect(
      resolveTwapChartProtection({
        ...order,
        fromToken: { ...usdcToken, isNative: true, decimals: 18 },
        quote: { ...quote, shouldWrappedToken: usdcToken },
      }),
    ).toMatchObject({ price: 125_000, estimated: false });
  });

  it.each([
    undefined,
    { ...quote, toAmount: undefined },
    { ...quote, errorMessage: 'part_amount_too_small' },
    { ...quote, quoteResultCtx: undefined },
    {
      ...quote,
      quoteResultCtx: { cowTwap: { ...cowTwap, minPartLimit: '0' } },
    },
    {
      ...quote,
      quoteResultCtx: { cowTwap: { ...cowTwap, partSellAmount: '0' } },
    },
  ])(
    'hides the line instead of estimating for an unquoted amount (%#)',
    (invalid) => {
      expect(
        resolveTwapChartProtection({ ...order, quote: invalid }),
      ).toBeUndefined();
      expect(
        resolveTwapRateTarget({
          ...order,
          quote: invalid,
          rate: '125000',
        }),
      ).toBeUndefined();
    },
  );

  it.each([
    { fromToken: { ...usdcToken, price: undefined } },
    { toToken: { ...wbtcToken, price: '0' } },
    { priceProtectionPercent: Number.NaN },
    { priceProtectionPercent: 0.009 },
    { priceProtectionPercent: 100 },
    { fromAmount: '-1' },
  ])('hides invalid estimates (%#)', (invalid) => {
    expect(resolveTwapChartProtection({ ...pair, ...invalid })).toBeUndefined();
  });
});
