import { getFundingTxKey } from '@onekeyhq/kit/src/views/Borrow/pages/BorrowEModeNeedAction/useEModeFundingTx';
import type { ICurrencyItem } from '@onekeyhq/shared/types';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';
import type { ISwapTxHistory } from '@onekeyhq/shared/types/swap/types';

import {
  buildEarnBalanceNeed,
  buildEarnResumedWays,
  buildEarnTopUpSwapWay,
  buildEarnTransferNeed,
  buildEarnTransferWays,
  buildEarnWays,
  ceilEarnWayAmount,
  computeEarnFeeShortfall,
  formatEarnWayAmount,
  getEarnWayEta,
  getEarnWayTokenAddress,
  isEarnWayNeedShort,
  isEarnWayShort,
  resolveEarnFeeRowState,
  shouldEstimateEarnFee,
  showsEarnFeeRow,
} from './earnWays.utils';

import type { IEarnWayNeed, IEarnWaySource } from './earnWays.types';
import type { IEarnWaysSupport } from './earnWays.utils';

const eth = {
  symbol: 'ETH',
  name: 'Ether',
  decimals: 18,
  address: '',
  isNative: true,
};
const usdc = {
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
  address: '0xUSDC',
  isNative: false,
};
const need: IEarnWayNeed = {
  token: eth,
  networkId: 'evm--42161',
  accountId: 'account-a',
  walletId: 'wallet-a',
  amount: '0.001',
  held: '0.0002',
  priceUsd: '3000',
};
const source = (
  key: string,
  networkId: string,
  token: IEarnWaySource['token'],
  amount: string,
  priceUsd: string,
): IEarnWaySource => ({ key, networkId, token, amount, priceUsd });
const everything: IEarnWaysSupport = {
  canSwapOn: () => true,
  canBridge: () => true,
  canBuy: true,
  canReceive: true,
};

describe('buildEarnWays', () => {
  it('offers nothing while nothing is short', () => {
    expect(
      buildEarnWays({
        need: { ...need, amount: '0' },
        purpose: 'fee',
        sources: [],
        support: everything,
      }),
    ).toEqual([]);
    expect(
      buildEarnWays({
        need: undefined,
        purpose: 'fee',
        sources: [],
        support: everything,
      }),
    ).toEqual([]);
  });

  const openNeed: IEarnWayNeed = {
    ...need,
    token: usdc,
    networkId: 'evm--8453',
    amount: '0',
    held: '0',
    priceUsd: '1',
    open: true,
  };

  it('offers only the ways in from outside for an open need where nothing held pays (D124)', () => {
    const ways = buildEarnWays({
      need: openNeed,
      purpose: 'balance',
      sources: undefined,
      support: everything,
    });
    expect(ways.map((way) => way.key)).toEqual(['card', 'receive']);
    expect(
      buildEarnWays({
        need: openNeed,
        purpose: 'balance',
        sources: [],
        support: { ...everything, canBuy: false },
      }).map((way) => way.key),
    ).toEqual(['receive']);
  });

  it('spends the largest balances for an open need, whatever their size, naming no amount (OK-70234)', () => {
    const ways = buildEarnWays({
      need: openNeed,
      purpose: 'balance',
      sources: [
        source('usdc-op', 'evm--10', usdc, '0.2', '1'),
        source('usdc-arb', 'evm--42161', usdc, '4', '1'),
        source('eth-arb', 'evm--42161', eth, '2', '3000'),
        source('eth-base', 'evm--8453', eth, '0.0001', '3000'),
        source('unpriced', 'evm--10', { ...usdc, symbol: 'X' }, '1000', '0'),
      ],
      support: everything,
    });
    // The network the coin is short on comes before a larger balance elsewhere
    expect(ways.map((way) => [way.key, way.fromAmount])).toEqual([
      ['bridge:usdc-arb', undefined],
      ['swap:eth-base', undefined],
      ['card', undefined],
      ['receive', undefined],
    ]);
    // With a price to go by, a coin merely named like it is no way in
    expect(
      buildEarnWays({
        need: openNeed,
        purpose: 'balance',
        sources: [
          source(
            'named-usdc-arb',
            'evm--42161',
            { ...usdc, address: '0xNAMED' },
            '500',
            '0.01',
          ),
        ],
        support: everything,
      }).map((way) => way.key),
    ).toEqual(['card', 'receive']);
  });

  it('lists own balances first: a bridge of the same coin, a swap of another, then Card and Another wallet', () => {
    const ways = buildEarnWays({
      need,
      purpose: 'balance',
      sources: [
        source('usdc-base', 'evm--8453', usdc, '184.77', '1'),
        source('eth-base', 'evm--8453', eth, '0.0123', '3000'),
      ],
      support: everything,
    });
    expect(ways.map((way) => way.key)).toEqual([
      'bridge:eth-base',
      'swap:usdc-base',
      'card',
      'receive',
    ]);
    // 0.001 ETH plus the 2% margin, and its worth in USDC
    expect(ways[0].fromAmount).toBe('0.00102');
    expect(ways[1].fromAmount).toBe('3.06');
  });

  it('keeps only balances that cover the need with the margin, and the largest of each kind', () => {
    const ways = buildEarnWays({
      need,
      purpose: 'balance',
      sources: [
        source('eth-op', 'evm--10', eth, '0.001', '3000'),
        source('eth-base', 'evm--8453', eth, '0.0031', '3000'),
        source('eth-bsc', 'evm--56', eth, '0.0123', '3000'),
        source('usdc-small', 'evm--8453', usdc, '3', '1'),
        source('usdc-base', 'evm--8453', usdc, '40', '1'),
        source('usdc-op', 'evm--10', usdc, '170.85', '1'),
        source('unpriced', 'evm--10', { ...usdc, symbol: 'X' }, '1000', '0'),
      ],
      support: everything,
    });
    expect(ways.map((way) => way.key)).toEqual([
      'bridge:eth-bsc',
      'swap:usdc-op',
      'card',
      'receive',
    ]);
  });

  it('prefers a swap on the short network, but not for a fee the payer cannot start with', () => {
    const sources = [
      source('usdc-arb', 'evm--42161', usdc, '20', '1'),
      source('usdc-base', 'evm--8453', usdc, '500', '1'),
    ];
    expect(
      buildEarnWays({
        need,
        purpose: 'balance',
        sources,
        support: everything,
      })[0].key,
    ).toBe('swap:usdc-arb');
    expect(
      buildEarnWays({ need, purpose: 'fee', sources, support: everything })[0]
        .key,
    ).toBe('swap:usdc-arb');
    expect(
      buildEarnWays({
        need: { ...need, held: '0' },
        purpose: 'fee',
        sources,
        support: everything,
      })[0].key,
    ).toBe('swap:usdc-base');
  });

  it('never bridges the short balance to itself and respects swap support', () => {
    const ways = buildEarnWays({
      need,
      purpose: 'balance',
      sources: [
        source('eth-arb', 'evm--42161', eth, '5', '3000'),
        source('eth-base', 'evm--8453', eth, '5', '3000'),
        source('usdc-base', 'evm--8453', usdc, '500', '1'),
      ],
      support: {
        canSwapOn: () => false,
        canBridge: (from) => from !== 'evm--8453',
        canBuy: false,
        canReceive: true,
      },
    });
    expect(ways.map((way) => way.key)).toEqual(['receive']);
  });

  it('bridges a coin by the same name only at about the price of the one short', () => {
    // A token merely named ETH, or one with no price, is no way in
    const ways = buildEarnWays({
      need,
      purpose: 'balance',
      sources: [
        source(
          'named-eth-base',
          'evm--8453',
          { ...eth, isNative: false, address: '0xnamed' },
          '5',
          '0.01',
        ),
        source('unpriced-eth-op', 'evm--10', eth, '5', '0'),
      ],
      support: everything,
    });
    expect(ways.map((way) => way.key)).toEqual(['card', 'receive']);
  });

  it("swaps another token by the short coin's name on its network, never the coin itself", () => {
    const ways = buildEarnWays({
      need: { ...need, token: usdc, amount: '10', held: '1', priceUsd: '1' },
      purpose: 'balance',
      sources: [
        // The short token itself, whatever the list says it holds
        source('usdc-arb', 'evm--42161', usdc, '500', '1'),
        source(
          'usdce-arb',
          'evm--42161',
          { ...usdc, address: '0xUSDCE' },
          '50',
          '1',
        ),
      ],
      support: everything,
    });
    expect(ways.map((way) => way.key)).toEqual([
      'swap:usdce-arb',
      'card',
      'receive',
    ]);
  });

  it('caps what an own way sends at the balance', () => {
    const [bridge] = buildEarnWays({
      need: { ...need, amount: '1' },
      purpose: 'balance',
      sources: [source('eth-base', 'evm--8453', eth, '1.01', '3000')],
      support: { ...everything, canBuy: false, canReceive: false },
      margin: 0,
    });
    expect(bridge.fromAmount).toBe('1');
  });
});

describe('buildEarnTopUpSwapWay', () => {
  const pick = (
    sources: IEarnWaySource[] | undefined,
    support: Partial<IEarnWaysSupport> = {},
  ) => {
    const { key, fromAmount } = buildEarnTopUpSwapWay({
      need,
      purpose: 'balance',
      sources,
      support: { ...everything, ...support },
    });
    return [key, fromAmount];
  };
  const small = [
    source('eth-base', 'evm--8453', eth, '0.0001', '3000'),
    source('usdc-op', 'evm--10', usdc, '1.5', '1'),
    source('usdc-arb', 'evm--42161', usdc, '2', '1'),
  ];

  it('spends a balance that covers what is short', () => {
    expect(
      pick([...small, source('usdc-base', 'evm--8453', usdc, '50', '1')]),
    ).toEqual(['swap:usdc-base', '3.06']);
  });

  it('spends the largest one Swap takes where none covers it, naming no amount', () => {
    expect(pick(small)).toEqual(['swap:usdc-arb', undefined]);
    expect(pick(small, { canSwapOn: () => false })).toEqual([
      'swap:usdc-op',
      undefined,
    ]);
  });

  it('leaves what pays to Swap where nothing held can', () => {
    expect(pick([])).toEqual(['swap', undefined]);
    expect(pick(undefined)).toEqual(['swap', undefined]);
    expect(
      pick(small, { canSwapOn: () => false, canBridge: () => false }),
    ).toEqual(['swap', undefined]);
  });
});

describe('computeEarnFeeShortfall', () => {
  const currencyMap: Record<string, ICurrencyItem> = {
    usd: {
      id: 'usd',
      unit: '$',
      name: 'US Dollar',
      type: ['fiat'],
      value: '1',
    },
    eur: { id: 'eur', unit: '€', name: 'Euro', type: ['fiat'], value: '0.5' },
  };
  const base = {
    feeFiatValue: '3',
    feeCurrency: 'usd',
    nativePrice: 3000,
    nativePriceCurrency: 'usd',
    currencyMap,
    decimals: 18,
  };

  it.each([
    ['zero', '0', '0.001'],
    ['partial', '0.0004', '0.0006'],
    ['enough', '0.002', '0'],
  ])('compares the fee with a %s balance', (_, held, shortfall) => {
    expect(computeEarnFeeShortfall({ ...base, held })).toEqual({
      fee: '0.001',
      shortfall,
      priceUsd: '3000',
    });
  });

  it('is never short when sponsored', () => {
    expect(
      computeEarnFeeShortfall({ ...base, held: '0', isSponsored: true })
        ?.shortfall,
    ).toBe('0');
  });

  it('adds the native amount the action itself spends', () => {
    expect(
      computeEarnFeeShortfall({
        ...base,
        held: '1',
        reservedNativeAmount: '1',
      })?.shortfall,
    ).toBe('0.001');
  });

  it('converts a USD price to the currency the fee is in', () => {
    // 3 EUR at 0.5 EUR per USD is 6 USD: 0.002 ETH
    expect(
      computeEarnFeeShortfall({ ...base, feeCurrency: 'eur', held: '0' }),
    ).toEqual({ fee: '0.002', shortfall: '0.002', priceUsd: '3000' });
  });

  it.each([
    ['no fee', { feeFiatValue: '0' }],
    ['an invalid fee', { feeFiatValue: 'NaN' }],
    ['no price', { nativePrice: 0 }],
    ['an unknown balance', { held: undefined }],
    ['a rate the map lacks', { feeCurrency: 'jpy' }],
  ])('cannot tell with %s', (_, patch) => {
    expect(
      computeEarnFeeShortfall({ ...base, held: '0', ...patch }),
    ).toBeUndefined();
  });

  it('rounds the shortfall up', () => {
    expect(
      computeEarnFeeShortfall({ ...base, feeFiatValue: '2.437035', held: '0' })
        ?.shortfall,
    ).toBe('0.0008124');
  });
});

describe('amounts', () => {
  it('rounds up to the shown precision', () => {
    expect(ceilEarnWayAmount('0.000812345')).toBe('0.0008124');
    expect(ceilEarnWayAmount('12.34561')).toBe('12.3457');
    expect(ceilEarnWayAmount('1.0000001', 6)).toBe('1.0001');
    expect(ceilEarnWayAmount('0')).toBe('0');
    expect(ceilEarnWayAmount('-1')).toBe('0');
  });

  it('formats a need with its symbol', () => {
    expect(formatEarnWayAmount('0.00081', eth)).toBe('0.00081 ETH');
  });

  it('tells short amounts', () => {
    expect(isEarnWayShort('0.1')).toBe(true);
    expect(isEarnWayShort('0')).toBe(false);
    expect(isEarnWayShort(undefined)).toBe(false);
    expect(isEarnWayShort('abc')).toBe(false);
  });

  it('tells an open need short until any of the coin is held', () => {
    expect(isEarnWayNeedShort({ amount: '0', held: '0', open: true })).toBe(
      true,
    );
    expect(isEarnWayNeedShort({ amount: '0', open: true })).toBe(true);
    expect(isEarnWayNeedShort({ amount: '0', held: '12.5', open: true })).toBe(
      false,
    );
    expect(isEarnWayNeedShort({ amount: '0.1', held: '0' })).toBe(true);
    expect(isEarnWayNeedShort({ amount: '0', held: '0' })).toBe(false);
  });

  it('reads the address Swap history reports, preserving case on Base58 chains', () => {
    expect(getEarnWayTokenAddress(eth)).toBe('');
    expect(getEarnWayTokenAddress(usdc)).toBe('0xusdc');
    expect(getEarnWayTokenAddress(usdc, 'evm--1')).toBe('0xusdc');
    expect(
      getEarnWayTokenAddress(
        {
          address: '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH',
          isNative: false,
        },
        'sol--101',
      ),
    ).toBe('2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH');
  });

  it('says a quoted wait in seconds under a minute, else in minutes', () => {
    expect(getEarnWayEta(undefined)).toBeUndefined();
    expect(getEarnWayEta(0)).toBeUndefined();
    expect(getEarnWayEta(Number.NaN)).toBeUndefined();
    expect(getEarnWayEta(14.2)).toEqual({ unit: 'sec', value: 15 });
    expect(getEarnWayEta(60)).toEqual({ unit: 'min', value: 1 });
    expect(getEarnWayEta(61)).toEqual({ unit: 'min', value: 2 });
  });
});

describe('buildEarnBalanceNeed', () => {
  const payer = {
    token: usdc,
    networkId: 'evm--8453',
    accountId: 'account-a',
    walletId: 'wallet-a',
    priceUsd: '1',
  };

  it('asks for what the typed amount lacks, rounded up', () => {
    expect(
      buildEarnBalanceNeed({ ...payer, amount: '200', balance: '15.2312345' }),
    ).toEqual({
      ...payer,
      amount: '184.7688',
      held: '15.2312345',
    });
  });

  it('asks for nothing while the balance covers the amount', () => {
    expect(
      buildEarnBalanceNeed({ ...payer, amount: '15', balance: '15' })?.amount,
    ).toBe('0');
  });

  it.each([undefined, '', '0'])(
    'is open with nothing held before an amount is typed (%s), where the form asks for it (OK-70234)',
    (amount) => {
      expect(
        buildEarnBalanceNeed({
          ...payer,
          amount,
          balance: '0',
          opensAtZero: true,
        }),
      ).toEqual({ ...payer, amount: '0', held: '0', open: true });
      expect(
        buildEarnBalanceNeed({ ...payer, amount, balance: '0' })?.open,
      ).toBeUndefined();
    },
  );

  it('names the amount once one is typed, and is not open while any is held (OK-70234)', () => {
    expect(
      buildEarnBalanceNeed({
        ...payer,
        amount: '20',
        balance: '0',
        opensAtZero: true,
      }),
    ).toEqual({ ...payer, amount: '20', held: '0' });
    expect(
      buildEarnBalanceNeed({
        ...payer,
        amount: '0',
        balance: '0.5',
        opensAtZero: true,
      }),
    ).toEqual({ ...payer, amount: '0', held: '0.5' });
    // A balance not read yet is not zero
    expect(
      buildEarnBalanceNeed({
        ...payer,
        amount: '',
        balance: undefined,
        opensAtZero: true,
      }),
    ).toBeUndefined();
  });

  // Without it a coin topped up is never seen to land while no amount is typed
  it.each([undefined, '', '0'])(
    'is met by any held before an amount is typed (%s), where the form asks for it (OK-70234)',
    (amount) => {
      expect(
        buildEarnBalanceNeed({
          ...payer,
          amount,
          balance: '5',
          opensAtZero: true,
        }),
      ).toEqual({ ...payer, amount: '0', held: '5' });
    },
  );

  it('cannot tell without an amount or a balance', () => {
    expect(
      buildEarnBalanceNeed({ ...payer, amount: '', balance: '1' }),
    ).toBeUndefined();
    expect(
      buildEarnBalanceNeed({ ...payer, amount: '1', balance: undefined }),
    ).toBeUndefined();
  });
});

describe('a whole payment (12-10)', () => {
  const arbitrumUsdc = source('usdc-arb', 'evm--42161', usdc, '210.9782', '1');
  const ethereumUsdc: IEarnWayNeed = {
    token: usdc,
    networkId: 'evm--1',
    accountId: 'account-a',
    walletId: 'wallet-a',
    amount: '20',
    held: '12.9856',
    priceUsd: '1',
  };

  it('asks for all of it, whatever the network holds already', () => {
    const target = {
      token: usdc,
      networkId: 'evm--1',
      accountId: 'account-a',
      walletId: 'wallet-a',
    };
    expect(
      buildEarnTransferNeed({ ...target, amount: '20', balance: '12.9856' }),
    ).toMatchObject({ amount: '20', held: '12.9856' });
    expect(
      buildEarnTransferNeed({ ...target, amount: '', balance: '0' }),
    ).toMatchObject({ amount: '0', held: '0' });
    expect(
      buildEarnTransferNeed({ ...target, amount: '20', balance: undefined }),
    ).toBeUndefined();
  });

  it("sends exactly the typed amount from Pay with's pick, with no margin", () => {
    expect(
      buildEarnTransferWays({
        need: ethereumUsdc,
        source: arbitrumUsdc,
        fromAmount: '20',
        support: everything,
      }),
    ).toEqual([
      {
        key: 'bridge:usdc-arb',
        kind: 'bridge',
        source: arbitrumUsdc,
        fromAmount: '20',
      },
    ]);
    // All the balance there is, as typed by Max
    expect(
      buildEarnTransferWays({
        need: ethereumUsdc,
        source: arbitrumUsdc,
        fromAmount: '210.9782',
        support: everything,
      })[0]?.fromAmount,
    ).toBe('210.9782');
  });

  it('swaps another coin across', () => {
    const arbitrumUsdt = source(
      'usdt-arb',
      'evm--42161',
      { ...usdc, symbol: 'USDT', address: '0xUSDT' },
      '50',
      '1',
    );
    expect(
      buildEarnTransferWays({
        need: ethereumUsdc,
        source: arbitrumUsdt,
        fromAmount: '20',
        support: everything,
      }).map((way) => way.key),
    ).toEqual(['swap:usdt-arb']);
  });

  // Unitas runs the deposit itself: a token on its own network is swapped
  // there first, a step of its own (12-10)
  it("swaps on the need's own network where Swap runs there", () => {
    const ethereumUsdt = source(
      'usdt-eth',
      'evm--1',
      { ...usdc, symbol: 'USDT', address: '0xUSDT' },
      '50',
      '1',
    );
    expect(
      buildEarnTransferWays({
        need: ethereumUsdc,
        source: ethereumUsdt,
        fromAmount: '20',
        support: { ...everything, canBridge: () => false },
      }),
    ).toEqual([
      {
        key: 'swap:usdt-eth',
        kind: 'swap',
        source: ethereumUsdt,
        fromAmount: '20',
      },
    ]);
    expect(
      buildEarnTransferWays({
        need: ethereumUsdc,
        source: ethereumUsdt,
        fromAmount: '20',
        support: { ...everything, canSwapOn: () => false },
      }),
    ).toEqual([]);
  });

  it('offers no way where the pick holds less or Swap cannot join the networks', () => {
    expect(
      buildEarnTransferWays({
        need: ethereumUsdc,
        source: arbitrumUsdc,
        fromAmount: '211',
        support: everything,
      }),
    ).toEqual([]);
    expect(
      buildEarnTransferWays({
        need: ethereumUsdc,
        source: arbitrumUsdc,
        fromAmount: '20',
        support: { ...everything, canBridge: () => false },
      }),
    ).toEqual([]);
    expect(
      buildEarnTransferWays({
        need: undefined,
        source: arbitrumUsdc,
        fromAmount: '20',
        support: everything,
      }),
    ).toEqual([]);
  });
});

describe('the fee row', () => {
  it('skips the estimate for an amount the form will not submit', () => {
    expect(shouldEstimateEarnFee({ amount: '1' })).toBe(true);
    expect(shouldEstimateEarnFee({ amount: '' })).toBe(false);
    expect(shouldEstimateEarnFee({ amount: '0' })).toBe(false);
    expect(
      shouldEstimateEarnFee({ amount: '1', isInsufficientBalance: true }),
    ).toBe(false);
    expect(shouldEstimateEarnFee({ amount: '1', isAmountInvalid: true })).toBe(
      false,
    );
  });

  it('shows a dash, the wait, the badge, the reason or the amount', () => {
    const state = (
      patch: Partial<Parameters<typeof resolveEarnFeeRowState>[0]>,
    ) =>
      resolveEarnFeeRowState({
        canEstimate: true,
        feeFiatValue: '0.12',
        ...patch,
      });
    expect(state({ canEstimate: false, isFeeShort: true })).toBe('dash');
    expect(state({ isSponsored: true, isFeeShort: true })).toBe('sponsored');
    expect(state({ isFunding: true, isFeeShort: true })).toBe('funding');
    expect(state({ isFeeShort: true })).toBe('short');
    expect(state({})).toBe('amount');
    expect(state({ feeFiatValue: undefined, isLoading: true })).toBe('loading');
    expect(state({ feeFiatValue: undefined })).toBe('dash');
    // OK-69218: an estimate that failed is not a dash; one asked again, or
    // answered since, is no longer failed
    expect(state({ feeFiatValue: undefined, isFailed: true })).toBe('failed');
    expect(
      state({ feeFiatValue: undefined, isFailed: true, isLoading: true }),
    ).toBe('loading');
    expect(state({ isFailed: true })).toBe('amount');
    expect(state({ canEstimate: false, isFailed: true })).toBe('dash');
  });

  // QA 048, 055: before an amount the window read its label over a dash
  it('leaves the fee row out of a window while it has nothing to show', () => {
    const shows = (state: Parameters<typeof showsEarnFeeRow>[0]['state']) =>
      showsEarnFeeRow({ state, feeFiatValue: '0.12' });
    expect(shows('dash')).toBe(false);
    expect(shows('amount')).toBe(true);
    expect(shows('loading')).toBe(true);
    expect(shows('sponsored')).toBe(true);
    expect(shows('funding')).toBe(true);
    expect(shows('short')).toBe(true);
    expect(shows('failed')).toBe(true);
    // A zero estimate counts as none, as the row draws it
    expect(showsEarnFeeRow({ state: 'amount', feeFiatValue: '0' })).toBe(false);
    expect(showsEarnFeeRow({ state: 'amount', feeFiatValue: undefined })).toBe(
      false,
    );
  });
});

describe('buildEarnResumedWays', () => {
  const ethBase = source('eth-base', 'evm--8453', eth, '0.0123', '3000');
  const usdcBase = source('usdc-base', 'evm--8453', usdc, '184.77', '1');
  // An order to the payer's ETH on Arbitrum, spending the given coin
  const order = (
    fromToken: Partial<ISwapTxHistory['baseInfo']['fromToken']>,
  ): ISwapTxHistory =>
    ({
      status: ESwapTxHistoryStatus.PENDING,
      baseInfo: {
        fromToken: {
          networkId: 'evm--8453',
          contractAddress: '',
          isNative: true,
          symbol: 'ETH',
          decimals: 18,
          ...fromToken,
        },
        toToken: {
          networkId: 'evm--42161',
          contractAddress: '',
          symbol: 'ETH',
          decimals: 18,
        },
        fromAmount: '0.5',
        toAmount: '0.001',
      },
      txInfo: { txId: '0xorder', sender: '0xa', receiver: '0xa' },
      date: { created: 1, updated: 1 },
    }) as unknown as ISwapTxHistory;
  const ways = buildEarnWays({
    need,
    purpose: 'fee',
    sources: [ethBase, usdcBase],
    support: everything,
  });

  it('holds the way the row lists for the balance the order spends', () => {
    expect(
      buildEarnResumedWays({
        order: order({}),
        need,
        ways,
        sources: [ethBase, usdcBase],
      }),
    ).toEqual({ way: ways[0], ways });
    const swap = buildEarnResumedWays({
      order: order({
        contractAddress: '0xusdc',
        isNative: false,
        symbol: 'USDC',
        decimals: 6,
      }),
      need,
      ways,
      sources: [ethBase, usdcBase],
    });
    expect(swap.way.key).toBe('swap:usdc-base');
  });

  it('puts a balance the bridge spent below the need back in front', () => {
    const spent = { ...ethBase, amount: '0.0001' };
    const left = buildEarnWays({
      need,
      purpose: 'fee',
      sources: [spent, usdcBase],
      support: everything,
    });
    const resumed = buildEarnResumedWays({
      order: order({}),
      need,
      ways: left,
      sources: [spent, usdcBase],
    });
    expect(resumed.way).toEqual({
      key: 'bridge:eth-base',
      kind: 'bridge',
      source: spent,
    });
    expect(resumed.ways.map((way) => way.key)).toEqual([
      'bridge:eth-base',
      'swap:usdc-base',
      'card',
      'receive',
    ]);
  });

  it('builds the way from the order when the wallet lists no such balance', () => {
    const resumed = buildEarnResumedWays({
      order: order({
        networkId: 'evm--10',
        contractAddress: '0xOpUsdc',
        isNative: false,
        symbol: 'USDC',
        name: 'USD Coin',
        decimals: 6,
      }),
      need,
      ways: [],
      sources: undefined,
    });
    expect(resumed.way).toEqual({
      key: 'swap:order:0xorder',
      kind: 'swap',
      source: {
        key: 'order:0xorder',
        networkId: 'evm--10',
        token: {
          address: '0xOpUsdc',
          isNative: false,
          symbol: 'USDC',
          name: 'USD Coin',
          decimals: 6,
          logoURI: undefined,
          networkId: 'evm--10',
        },
        amount: '0.5',
      },
    });
    expect(resumed.ways).toEqual([resumed.way]);
  });
});

// One key for a funding order (WAYS-FUNDING-KEY): the row keys a resumed
// order as useEModeFundingTx does, so a pending order is never missed and the
// same need is never funded twice
describe('the funding order key', () => {
  // An order to the payer's ETH on Arbitrum, from ETH on Base
  const history = (patch: object) =>
    ({
      status: ESwapTxHistoryStatus.PENDING,
      baseInfo: {
        fromToken: {
          networkId: 'evm--8453',
          contractAddress: '',
          isNative: true,
          symbol: 'ETH',
          decimals: 18,
        },
        toToken: {
          networkId: 'evm--42161',
          contractAddress: '',
          symbol: 'ETH',
          decimals: 18,
        },
        fromAmount: '0.5',
        toAmount: '0.001',
      },
      txInfo: { sender: '0xa', receiver: '0xa' },
      swapInfo: {},
      date: { created: 7, updated: 7 },
      ...patch,
    }) as unknown as ISwapTxHistory;

  it.each([
    {
      patch: { txInfo: { txId: '0xtx', sender: '', receiver: '' } },
      key: '0xtx',
    },
    {
      patch: { txInfo: { orderId: 'swft-1', sender: '', receiver: '' } },
      key: 'swft-1',
    },
    { patch: { swapInfo: { orderId: 'o-2' } }, key: 'o-2' },
    { patch: {}, key: 'created:7' },
  ])('keys the same history the same way: $key', ({ patch, key }) => {
    const order = history(patch);
    expect(getFundingTxKey(order)).toBe(key);
    const resumed = buildEarnResumedWays({
      order,
      need,
      ways: [],
      sources: undefined,
    });
    expect(resumed.way.source?.key).toBe(`order:${getFundingTxKey(order)}`);
  });
});
