import { createIntl } from 'react-intl';

import enMessages from '@onekeyhq/shared/src/locale/json/en_US.json';
import frMessages from '@onekeyhq/shared/src/locale/json/fr_FR.json';
import zhMessages from '@onekeyhq/shared/src/locale/json/zh_CN.json';
import { getSwapTwapOrderProgress } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import {
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
  SWAP_TWAP_PROVIDER,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderPart,
  ISwapTwapQuoteResult,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  buildTwapSchedulePreviewRows,
  evaluateTwapNextPartWarning,
  formatTwapCurrentRate,
  formatTwapDuration,
  formatTwapNextPartCountdown,
  formatTwapPartTimes,
  formatTwapScheduleSummary,
  getTwapDurationLabelParts,
  getTwapOrderDisplay,
  getTwapOrderStatusBadgeConfig,
  getTwapPartStatusBadgeConfig,
  resolveTwapEffectiveOrderState,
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
    ).toBe('1 USDC = 0.000009 WBTC');
  });

  it('prefers server cowTwap schedule and cowSwapQuoteToAmount over frontend division when quote is present', () => {
    const serverQuote: ISwapTwapQuoteResult = {
      provider: SWAP_TWAP_PROVIDER,
      fromTokenInfo: usdcToken,
      toTokenInfo: wbtcToken,
      fromAmount: '10',
      toAmount: '0.00009000',
      quoteResultCtx: {
        cowSwapQuoteToAmount: '9000',
        cowTwap: {
          numberOfParts: 3,
          timeBetweenParts: 3600,
          // Server floors 10_000_000 / 3 = 3_333_333 atoms (3.333333 USDC).
          partSellAmount: '3333333',
          minPartLimit: '2850',
          totalSellAmount: '9999999',
          appDataHash: '0xhash',
          fullAppData: '{}',
        },
      },
      raw: {},
    };

    const rows = buildTwapSchedulePreviewRows({
      fromToken: usdcToken,
      toToken: wbtcToken,
      // Deliberately pass mismatched local amount/price so test proves server fields win.
      fromAmount: '999',
      toAmount: '9.99',
      quote: serverQuote,
      numberOfParts: 3,
      intervalSeconds: 3600,
    });

    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({
      partNumber: 1,
      offsetSeconds: undefined,
      sellAmountText: '3.3333 USDC',
      buyEstimateText: '0.00003 WBTC',
    });
    expect(rows[2]?.offsetSeconds).toBe(2 * 3600);
  });

  it('falls back to frontend division and token price only when server quote has no cowTwap', () => {
    const rows = buildTwapSchedulePreviewRows({
      fromToken: usdcToken,
      toToken: wbtcToken,
      fromAmount: '120000',
      toAmount: '1.0812',
      numberOfParts: 6,
      intervalSeconds: 3600,
    });
    expect(rows).toHaveLength(6);
    expect(rows[0]).toEqual({
      partNumber: 1,
      offsetSeconds: undefined,
      sellAmountText: '20,000 USDC',
      buyEstimateText: '0.1802 WBTC',
    });
    expect(rows[5]?.offsetSeconds).toBe(5 * 3600);
  });

  it('evaluates C3 balance and allowance warnings for the next pending part', () => {
    const baseOrder: ISwapTwapLocalOrder = {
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
    };

    const balanceWarning = evaluateTwapNextPartWarning({
      order: baseOrder,
      nowMs: 1_700_011_000_000,
      walletBalance: '8240',
      allowance: '80000',
      retainedAllowance: '12000',
    });
    expect(balanceWarning?.kind).toBe('balance');
    expect(balanceWarning?.partNumber).toBe(5);
    expect(balanceWarning?.deficitDisplayAmount).toBe('11,760 USDC');

    const allowanceWarning = evaluateTwapNextPartWarning({
      order: baseOrder,
      nowMs: 1_700_011_000_000,
      walletBalance: '50000',
      allowance: '10000',
      retainedAllowance: '1200000.00004',
    });
    expect(allowanceWarning?.kind).toBe('allowance');
    expect(allowanceWarning?.partNumber).toBe(5);
    expect(allowanceWarning?.unsoldAmount).toBe('80000');
    // The approval replaces the allowance that other open orders rely on. Its
    // amount is neither rounded nor abbreviated.
    expect(allowanceWarning?.deficitDisplayAmount).toBe('1,280,000.00004 USDC');

    expect(
      evaluateTwapNextPartWarning({
        order: baseOrder,
        nowMs: 1_700_011_000_000,
        walletBalance: '25000',
        allowance: '20000',
        retainedAllowance: '12000',
      }),
    ).toBeUndefined();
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

    it('uses the display clock to decide whether a date is needed across midnight', () => {
      jest.setSystemTime(at(22, 0, 0) * 1000);
      expect(
        formatTwapPartTimes([at(22, 1, 0)], at(22, 0, 0) * 1000 - 1),
      ).toEqual(['12/22 01:00']);
      expect(formatTwapPartTimes([at(22, 1, 0)], at(22, 0, 0) * 1000)).toEqual([
        '01:00',
      ]);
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

    it.each([
      ['later today', at(21, 10, 0), '10:00'],
      ['on another day', at(24, 4, 59), '12/24 04:59'],
    ])('says when to act on a part due %s', (_, validFrom, timeText) => {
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
        timeBetweenParts: 604_800,
        priceProtectionPercent: 5,
      };
      const state = resolveTwapEffectiveOrderState(order);
      const lastState = {
        ...state,
        parts: state.parts.map((part) => ({
          ...part,
          status: ESwapTwapPartStatus.PENDING,
        })),
      };
      const warning = (funds: { walletBalance: string; allowance: string }) => {
        const result = evaluateTwapNextPartWarning({
          order: { ...order, lastState },
          retainedAllowance: '0',
          ...funds,
        });
        return result?.validFrom
          ? [result.kind, ...formatTwapPartTimes([result.validFrom])]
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
    expect(
      getTwapOrderStatusBadgeConfig(ESwapTwapOrderStatus.CANCELLED).badgeType,
    ).toBe('critical');
    expect(
      getTwapPartStatusBadgeConfig(ESwapTwapPartStatus.CANCELLED).badgeType,
    ).toBe('default');
    expect(
      getTwapPartStatusBadgeConfig(ESwapTwapPartStatus.PENDING, true).badgeType,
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

  describe('cached and refreshed TWAP parts', () => {
    const order: ISwapTwapLocalOrder = {
      id: 'display',
      networkId: 'evm--1',
      userAddress: '0x01',
      twapSalt: '0x02',
      twapStaticInput: '0x03',
      createTxId: '0x04',
      createdAt: 1_700_000_000_000,
      fromToken: usdcToken,
      toToken: wbtcToken,
      fromTokenAmount: '6',
      numberOfParts: 6,
      timeBetweenParts: 60,
      priceProtectionPercent: 5,
    };
    const state = resolveTwapEffectiveOrderState(order);

    it('renders current and SDK statuses alike without rewriting the cached order', () => {
      const statuses: ISwapTwapOrderPart['status'][] = [
        'success',
        'expired',
        'canceled',
        ESwapTwapPartStatus.FILLED,
        ESwapTwapPartStatus.SKIPPED,
        ESwapTwapPartStatus.CANCELLED,
      ];
      const lastState = {
        ...state,
        status: ESwapTwapOrderStatus.PARTIALLY_FILLED,
        filledParts: 2,
        parts: state.parts.map((part, index) => ({
          ...part,
          status: statuses[index],
        })),
      };
      const display = resolveTwapEffectiveOrderState({ ...order, lastState });
      expect(display.parts.map((part) => part.status)).toEqual([
        'filled',
        'skipped',
        'cancelled',
        'filled',
        'skipped',
        'cancelled',
      ]);
      expect(getSwapTwapOrderProgress(display)).toMatchObject({
        skippedParts: 2,
        remainingParts: 0,
      });
      expect(lastState.parts.map((part) => part.status)).toEqual(statuses);
    });

    it.each([
      ['balance', '0', '0', '1 USDC'],
      ['allowance', '6', '0', '8 USDC'],
    ])(
      'moves the %s reminder to the next scheduled part without rewriting stale parts',
      (kind, walletBalance, allowance, amount) => {
        const parts = state.parts.map((part, index) => ({
          ...part,
          validTo: part.validFrom + 59,
          status:
            index === 0 ? ('success' as const) : ESwapTwapPartStatus.PENDING,
        }));
        const cached = {
          ...order,
          lastState: {
            ...state,
            active: true,
            filledParts: 1,
            executedSellAmount: '1000000',
            parts,
          },
        };
        const warningAt = (elapsedMs: number) =>
          evaluateTwapNextPartWarning({
            order: cached,
            walletBalance,
            allowance,
            retainedAllowance: '3',
            nowMs: order.createdAt + elapsedMs,
          });
        expect(warningAt(59_999)).toMatchObject({ kind, partNumber: 2 });
        expect(warningAt(60_000)).toMatchObject({
          kind,
          partNumber: 3,
          validFrom: parts[2].validFrom,
          deficitDisplayAmount: amount,
          unsoldAmount: '5',
        });
        expect(warningAt(120_000)?.partNumber).toBe(4);
        expect(warningAt(359_999)).toMatchObject({
          kind,
          partNumber: 6,
          deficitDisplayAmount: amount,
          validFrom: undefined,
        });
        expect(warningAt(360_000)).toBeUndefined();
        expect(parts[1].status).toBe('pending');
      },
    );

    it('does not tell the user to top up zero for a one-atom shortfall on the last part', () => {
      const sellBtc = {
        ...order,
        fromToken: wbtcToken,
        toToken: usdcToken,
        fromTokenAmount: '0.06',
      };
      const lastState = resolveTwapEffectiveOrderState(sellBtc);
      expect(
        evaluateTwapNextPartWarning({
          order: { ...sellBtc, lastState },
          nowMs: order.createdAt + 359_999,
          walletBalance: '0.00999999',
          retainedAllowance: '0',
        }),
      ).toMatchObject({
        kind: 'balance',
        partNumber: 6,
        deficitDisplayAmount: '0.00000001 WBTC',
        unsoldAmount: '0.06',
      });
    });

    it('does not advance an unindexed order using the estimated local schedule', () => {
      const nowMs = order.createdAt + 65_000;
      const display = resolveTwapEffectiveOrderState(order, nowMs);
      expect(getTwapOrderDisplay(order, nowMs).progress).toEqual(
        getSwapTwapOrderProgress(display),
      );
    });

    it('does not roll the caption back to part 1 when the last window expires offline', () => {
      const parts = state.parts.map((part) => ({
        ...part,
        status: ESwapTwapPartStatus.PENDING,
      }));
      const cached = { ...order, lastState: { ...state, parts } };
      const nowMs = (parts[5].validTo + 1) * 1000;
      const { state: display, progress } = getTwapOrderDisplay(cached, nowMs);
      expect(progress).toMatchObject({
        currentPartIndex: 6,
        remainingParts: 6,
        unsoldSellAmount: '6000000',
        nextPartTime: undefined,
      });
      expect(
        display.parts.every(
          (part) => part.status === ESwapTwapPartStatus.PENDING,
        ),
      ).toBe(true);
    });

    it('chooses the closest upcoming part even when the cache is out of order', () => {
      const parts = state.parts
        .map((part) => ({
          ...part,
          status: ESwapTwapPartStatus.PENDING,
        }))
        .toReversed();
      expect(
        evaluateTwapNextPartWarning({
          order: { ...order, lastState: { ...state, parts } },
          nowMs: order.createdAt + 61_000,
          walletBalance: '0',
          retainedAllowance: '0',
        }),
      ).toMatchObject({ partNumber: 3 });
      expect(parts[0].index).toBe(6);
    });

    it.each([ESwapTwapPartStatus.PENDING, ESwapTwapPartStatus.OPEN])(
      'keeps the active part and the upcoming notice aligned after a cached %s part',
      (status) => {
        const parts = state.parts.map((part, i) => ({
          ...part,
          status: i === 0 ? status : ESwapTwapPartStatus.PENDING,
        }));
        const cached = { ...order, lastState: { ...state, parts } };
        for (const elapsed of [60_000, 65_000]) {
          const nowMs = order.createdAt + elapsed;
          const display = resolveTwapEffectiveOrderState(cached, nowMs);
          expect(getSwapTwapOrderProgress(display)).toMatchObject({
            currentPartIndex: 2,
            remainingParts: 6,
            unsoldSellAmount: '6000000',
          });
          expect(display.parts[0].status).toBe(ESwapTwapPartStatus.PENDING);
          expect(display.parts[1].status).toBe(ESwapTwapPartStatus.OPEN);
          expect(
            evaluateTwapNextPartWarning({
              order: cached,
              nowMs,
              allowance: '0',
              retainedAllowance: '0',
            })?.partNumber,
          ).toBe(3);
        }
        expect(parts[0].status).toBe(status);
      },
    );

    it('keeps the last reminder on the newly started part when cached windows share a boundary', () => {
      const parts = state.parts.map((part) => ({
        ...part,
        status: ESwapTwapPartStatus.PENDING,
      }));
      expect(
        evaluateTwapNextPartWarning({
          order: { ...order, lastState: { ...state, parts } },
          nowMs: parts[5].validFrom * 1000,
          walletBalance: '0',
          retainedAllowance: '0',
        }),
      ).toMatchObject({ partNumber: 6, validFrom: undefined });
    });

    it('uses the inclusive execution window without predicting fills or changing funding', () => {
      const lastState = {
        ...state,
        active: true,
        parts: state.parts.map((part) => ({
          ...part,
          validTo: part.validFrom + 59,
          status: ESwapTwapPartStatus.PENDING,
        })),
      };
      const cached = { ...order, lastState };
      const at = (ms: number) =>
        resolveTwapEffectiveOrderState(cached, order.createdAt + ms);
      expect(at(-1).parts[0].status).toBe(ESwapTwapPartStatus.PENDING);
      expect(at(0).parts[0].status).toBe(ESwapTwapPartStatus.OPEN);
      expect(at(59_999).parts[0].status).toBe(ESwapTwapPartStatus.OPEN);
      expect(at(60_000).parts[0].status).toBe(ESwapTwapPartStatus.PENDING);
      expect(at(60_000).parts[1].status).toBe(ESwapTwapPartStatus.OPEN);
      expect(getSwapTwapOrderProgress(at(0))).toMatchObject({
        nextPartTime: state.parts[1].validFrom,
        remainingParts: 6,
        unsoldSellAmount: '6000000',
      });
      expect(
        evaluateTwapNextPartWarning({
          order: cached,
          nowMs: order.createdAt - 1,
          allowance: '0',
          retainedAllowance: '3',
        }),
      ).toMatchObject({
        kind: 'allowance',
        partNumber: 1,
        unsoldAmount: '6',
        deficitDisplayAmount: '9 USDC',
      });
    });
  });

  it('localizes the next part countdown', () => {
    const en = createIntl({ locale: 'en', messages: enMessages });
    const zh = createIntl({ locale: 'zh-CN', messages: zhMessages });
    const fr = createIntl({ locale: 'fr-FR', messages: frMessages });
    const nowMs = 1_700_000_000_000;
    const countdown = (intl: typeof en, secondsLeft: number) =>
      formatTwapNextPartCountdown({
        intl,
        validFromSeconds: nowMs / 1000 + secondsLeft,
        nowMs,
      }).split(' · ')[1];
    const minute = 60;
    const hour = 60 * minute;

    expect(countdown(en, 30)).toBe('in <1m');
    expect(countdown(en, 38 * minute)).toBe('in 38m');
    expect(countdown(en, 59 * minute + 30)).toBe('in 1h');
    expect(countdown(en, 89 * minute + 1)).toBe('in 1h');
    expect(countdown(en, 2 * hour + 5 * minute)).toBe('in 2h');

    expect(countdown(zh, 30)).toBe('<1 分钟后');
    expect(countdown(zh, 3 * minute)).toBe('3 分钟后');
    expect(countdown(zh, 2 * hour + 5 * minute)).toBe('2 小时后');

    expect(countdown(fr, 3 * minute)).toBe('dans 3 min');
  });

  // The clock time is shown without a date, so the days have to lead to it.
  it.each([
    ['tomorrow at the same time', [21, 9, 0], [22, 9, 0], '09:00 · in 1d'],
    ['late tomorrow', [21, 0, 0], [22, 23, 0], '23:00 · in 1d'],
    ['early in two days', [21, 23, 0], [23, 5, 0], '05:00 · in 2d'],
    ['in a week', [21, 9, 0], [28, 9, 0], '09:00 · in 7d'],
    ['late today', [21, 0, 10], [21, 23, 50], '23:50 · in 24h'],
    // The clock it is compared with has milliseconds.
    ['at midnight', [21, 23, 0, 0, 500], [23, 0, 0], '00:00 · in 2d'],
  ])('counts calendar days: %s', (_, from, to, expected) => {
    const at = ([date, hours, minutes, seconds = 0, ms = 0]: number[]) =>
      new Date(2026, 11, date, hours, minutes, seconds, ms).getTime();
    expect(
      formatTwapNextPartCountdown({
        intl: createIntl({ locale: 'en', messages: enMessages }),
        validFromSeconds: at(to) / 1000,
        nowMs: at(from),
      }),
    ).toBe(expected);
  });

  it('shows a placeholder when the next part has no time', () => {
    const en = createIntl({ locale: 'en', messages: enMessages });
    expect(formatTwapNextPartCountdown({ intl: en })).toBe('--');
  });
});
