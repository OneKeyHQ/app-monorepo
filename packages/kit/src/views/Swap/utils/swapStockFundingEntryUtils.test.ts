import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import {
  buildSwapStockFundingAmount,
  buildSwapStockTopUpRequest,
  buildSwapStockTopUpRoute,
  buildSwapTwapTopUpRequest,
  isSwapStockTopUpOnTarget,
  resolveSwapStockFundingPrefill,
} from './swapStockFundingEntryUtils';

describe('amount a stock buy is short of', () => {
  it.each([
    ['100', '0', '102'],
    ['100', '40', '61.2'],
    ['50', '5.1193', '45.78'],
    ['33.33', '0', '34'],
    ['10', '9.999', '0.01'],
  ])('typed %s with %s on hand asks for %s', (amount, balance, expected) => {
    expect(buildSwapStockFundingAmount({ amount, balance })).toBe(expected);
  });

  it.each([
    [undefined, '0'],
    ['', '0'],
    ['abc', '0'],
    ['100', undefined],
    ['100', ''],
    ['100', 'abc'],
    ['100', '100'],
    ['100', '250'],
    ['0', '0'],
  ])('typed %p with %p on hand starts empty', (amount, balance) => {
    expect(buildSwapStockFundingAmount({ amount, balance })).toBeUndefined();
  });
});

describe('prefill held to the funding source', () => {
  it('uses the requested amount when the source covers it', () => {
    expect(
      resolveSwapStockFundingPrefill({ amount: '60.6', sourceBalance: '500' }),
    ).toBe('60.6');
    expect(
      resolveSwapStockFundingPrefill({ amount: '60.6', sourceBalance: '60.6' }),
    ).toBe('60.6');
  });

  it('caps at what the source holds', () => {
    expect(
      resolveSwapStockFundingPrefill({ amount: '60.6', sourceBalance: '25.5' }),
    ).toBe('25.5');
  });

  it('keeps the requested amount when the source balance is unknown', () => {
    expect(resolveSwapStockFundingPrefill({ amount: '60.6' })).toBe('60.6');
  });

  it.each([undefined, '', '0', '-1', 'abc'])(
    'has nothing to fill for %p',
    (amount) => {
      expect(
        resolveSwapStockFundingPrefill({ amount, sourceBalance: '500' }),
      ).toBeUndefined();
    },
  );

  it.each(['0', '-1', 'NaN', '', 'Infinity'])(
    'falls back to $1 for an unpriced stable source (%s)',
    (price) => {
      expect(
        resolveSwapStockFundingPrefill({
          amount: '12.4',
          sourceBalance: '15',
          pricedSource: { symbol: 'USDC.e', decimals: 6, price },
        }),
      ).toBe('12.4');
    },
  );

  describe('from a native token', () => {
    const bnb = { symbol: 'BNB', isNative: true, price: '600', decimals: 18 };

    it('converts the dollars at the token price, rounded up', () => {
      expect(
        resolveSwapStockFundingPrefill({
          amount: '45.78',
          sourceBalance: '1',
          pricedSource: bnb,
        }),
      ).toBe('0.0763');
      expect(
        resolveSwapStockFundingPrefill({
          amount: '45.78',
          sourceBalance: '1',
          pricedSource: { ...bnb, price: '1470.41' },
        }),
      ).toBe('0.031135');
    });

    it('never reaches into what the network keeps for fees', () => {
      expect(
        resolveSwapStockFundingPrefill({
          amount: '45.78',
          sourceBalance: '0.05',
          pricedSource: bnb,
          reserveGas: 0.01,
        }),
      ).toBe('0.04');
      // No reserve known: the whole balance is the limit.
      expect(
        resolveSwapStockFundingPrefill({
          amount: '45.78',
          sourceBalance: '0.05',
          pricedSource: bnb,
        }),
      ).toBe('0.05');
    });

    it.each([
      ['an empty balance', { sourceBalance: '0', pricedSource: bnb }],
      ['an unknown balance', { pricedSource: bnb }],
      [
        'a balance the fee reserve uses up',
        { sourceBalance: '0.005', pricedSource: bnb, reserveGas: 0.01 },
      ],
      [
        'no price',
        { sourceBalance: '1', pricedSource: { ...bnb, price: undefined } },
      ],
    ])('fills nothing with %s', (_name, source) => {
      expect(
        resolveSwapStockFundingPrefill({ amount: '45.78', ...source }),
      ).toBeUndefined();
    });
  });
});

const account = { accountKey: 'wallet|account', indexedAccountId: 'account' };
const payToken: ISwapToken = {
  symbol: 'USDT',
  networkId: 'evm--56',
  contractAddress: '0xusdt',
  decimals: 18,
};
const stock: ISwapToken = {
  symbol: 'AAPLB',
  networkId: 'evm--56',
  contractAddress: '0xaaplb',
  decimals: 18,
  isStock: true,
};

describe('stock top-up request', () => {
  const stockBuy = {
    account,
    swapType: ESwapTabSwitchType.STOCK,
    payToken,
    buyToken: stock,
    amount: '50',
    balance: '5.1193',
  };

  it('names the pay token and what the buy is short of', () => {
    expect(buildSwapStockTopUpRequest(stockBuy)).toEqual({
      stockFunding: account,
      payToken,
      fromAmount: '45.78',
    });
  });

  it('carries no amount when the balance covers the buy or none is typed', () => {
    expect(buildSwapStockTopUpRequest({ ...stockBuy, amount: '5' })).toEqual({
      stockFunding: account,
      payToken,
    });
    expect(buildSwapStockTopUpRequest({ ...stockBuy, amount: '' })).toEqual({
      stockFunding: account,
      payToken,
    });
  });

  it.each([
    ['an ordinary swap', { swapType: ESwapTabSwitchType.SWAP }],
    ['a limit order', { swapType: ESwapTabSwitchType.LIMIT }],
    ['a stock sell', { payToken: stock, buyToken: payToken }],
    ['a buy without a stock', { buyToken: payToken }],
    ['a missing pay token', { payToken: undefined }],
    ['a native pay token', { payToken: { ...payToken, isNative: true } }],
    ['another pay token', { payToken: { ...payToken, symbol: 'DAI' } }],
    ['no account key', { account: { ...account, accountKey: '' } }],
    ['an account with no id', { account: { accountKey: 'wallet|account' } }],
  ])('is not made for %s', (_name, override) => {
    expect(
      buildSwapStockTopUpRequest({ ...stockBuy, ...override }),
    ).toBeUndefined();
  });

  it('accepts an account outside the HD tree', () => {
    const other = { accountKey: 'watching|a', otherWalletTypeAccountId: 'a' };
    expect(
      buildSwapStockTopUpRequest({ ...stockBuy, account: other })?.stockFunding,
    ).toEqual(other);
  });
});

describe('TWAP top-up request', () => {
  const weth: ISwapToken = {
    networkId: 'evm--1',
    contractAddress: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
    symbol: 'WETH',
    decimals: 18,
  };
  const order = {
    account,
    payToken,
    buyToken: weth,
    deficit: '0.9235',
    payTokenUsdPrice: '1',
  };

  it('names the sold token, what the order buys and the shortfall in dollars', () => {
    expect(buildSwapTwapTopUpRequest(order)).toEqual({
      stockFunding: account,
      payToken,
      buyToken: weth,
      fromAmount: '0.95',
    });
    // A token worth $2,000 short by 0.01 is $20 short.
    expect(
      buildSwapTwapTopUpRequest({
        ...order,
        payToken: weth,
        buyToken: payToken,
        deficit: '0.01',
        payTokenUsdPrice: '2000',
      })?.fromAmount,
    ).toBe('20.4');
  });

  it.each([
    ['0.0025', '15.3'],
    ['0.01', undefined],
    ['0.011', undefined],
    ['-1', undefined],
    ['NaN', undefined],
  ])(
    'deducts %s in transit before converting the WETH shortfall to dollars',
    (pendingAmount, expected) => {
      expect(
        buildSwapTwapTopUpRequest({
          ...order,
          payToken: weth,
          buyToken: payToken,
          deficit: '0.01',
          pendingAmount,
          payTokenUsdPrice: '2000',
        })?.fromAmount,
      ).toBe(expected);
    },
  );

  it('counts a stable coin as a dollar until its price loads', () => {
    expect(
      buildSwapTwapTopUpRequest({ ...order, payTokenUsdPrice: undefined })
        ?.fromAmount,
    ).toBe('0.95');
  });

  it.each(['USDC.e', 'USDbC', 'USDT0', 'USD₮0'])(
    'uses $1 only when %s has no valid price',
    (symbol) => {
      const args = {
        ...order,
        payToken: { ...payToken, symbol },
        deficit: '1',
      };
      for (const payTokenUsdPrice of [
        undefined,
        '0',
        'bad',
        '-1',
        'Infinity',
      ]) {
        expect(
          buildSwapTwapTopUpRequest({ ...args, payTokenUsdPrice })?.fromAmount,
        ).toBe('1.02');
      }
      expect(
        buildSwapTwapTopUpRequest({ ...args, payTokenUsdPrice: '0.5' })
          ?.fromAmount,
      ).toBe('0.51');
    },
  );

  it('carries no amount without a price or a shortfall', () => {
    expect(
      buildSwapTwapTopUpRequest({
        ...order,
        payToken: weth,
        buyToken: payToken,
        payTokenUsdPrice: undefined,
      }),
    ).toEqual({ stockFunding: account, payToken: weth, buyToken: payToken });
    expect(buildSwapTwapTopUpRequest({ ...order, deficit: undefined })).toEqual(
      { stockFunding: account, payToken, buyToken: weth },
    );
  });

  it.each([
    ['a native sold token', { payToken: { ...payToken, isNative: true } }],
    ['no account key', { account: { ...account, accountKey: '' } }],
    ['an account with no id', { account: { accountKey: 'wallet|account' } }],
  ])('is not made for %s', (_name, override) => {
    expect(
      buildSwapTwapTopUpRequest({ ...order, ...override }),
    ).toBeUndefined();
  });
});

describe('whether a swap is still the stock top-up it was opened for', () => {
  const onTarget = (
    form: Partial<Parameters<typeof isSwapStockTopUpOnTarget>[0]> = {},
  ) =>
    isSwapStockTopUpOnTarget({
      params: { stockFundingTopUp: true, importToToken: payToken },
      swapType: ESwapTabSwitchType.SWAP,
      toToken: payToken,
      recipient: { enabled: false },
      ...form,
    });

  it('holds while the swap goes into the pay token, as a swap or a bridge', () => {
    expect(onTarget()).toBe(true);
    expect(
      onTarget({
        toToken: {
          ...payToken,
          contractAddress: payToken.contractAddress.toUpperCase(),
        },
      }),
    ).toBe(true);
    // A source on another network.
    expect(onTarget({ swapType: ESwapTabSwitchType.BRIDGE })).toBe(true);
  });

  it('counts only a broadcast to the TWAP owner as a top-up', () => {
    const twapTarget = {
      accountId: 'pinned',
      networkId: payToken.networkId,
      address: '0xabcd',
    };
    const params = {
      stockFundingTopUp: true,
      stockFunding: { ...account, twapTarget },
      importToToken: payToken,
    };
    expect(onTarget({ params })).toBe(false);
    expect(onTarget({ params, toAddress: '0xdead' })).toBe(false);
    expect(onTarget({ params, toAddress: '0xABCD' })).toBe(true);
  });

  it('fails once the form swaps into something else', () => {
    expect(onTarget({ toToken: undefined })).toBe(false);
    expect(
      onTarget({ toToken: { ...payToken, contractAddress: '0xother' } }),
    ).toBe(false);
    expect(onTarget({ toToken: { ...payToken, networkId: 'evm--1' } })).toBe(
      false,
    );
    expect(onTarget({ swapType: ESwapTabSwitchType.STOCK })).toBe(false);
    expect(onTarget({ swapType: ESwapTabSwitchType.LIMIT })).toBe(false);
  });

  it('fails while the swap pays out to a custom recipient', () => {
    expect(onTarget({ recipient: { enabled: true, address: '0xother' } })).toBe(
      false,
    );
    // Switched off again: the address is kept but not used.
    expect(
      onTarget({ recipient: { enabled: false, address: '0xother' } }),
    ).toBe(true);
    expect(onTarget({ recipient: { enabled: true } })).toBe(true);
  });

  it('fails for a top-up that names no pay token', () => {
    expect(
      onTarget({ params: { stockFundingTopUp: true }, toToken: payToken }),
    ).toBe(false);
  });

  it('never stands in the way of a swap that is not a top-up', () => {
    expect(
      onTarget({
        params: { importToToken: payToken },
        toToken: undefined,
        recipient: { enabled: true, address: '0xother' },
      }),
    ).toBe(true);
    expect(onTarget({ params: undefined })).toBe(true);
  });
});

describe('stock top-up swap route', () => {
  const base = {
    stockFunding: account,
    stockFundingTopUp: true,
    importAccountKey: account.accountKey,
    importToToken: payToken,
    swapTabSwitchType: ESwapTabSwitchType.SWAP,
    swapSource: ESwapSource.MARKET,
    clearInputAmounts: true,
    swapBridgeOnly: true,
    closeModalAfterSwapBroadcast: true,
  };

  it('opens the funding swap as a top-up, without the Stocks and Pro tabs', () => {
    expect(
      buildSwapStockTopUpRoute({
        request: { stockFunding: account, payToken },
      }),
    ).toEqual([
      EModalRoutes.SwapModal,
      { screen: EModalSwapRoutes.SwapStockFunding, params: base },
    ]);
  });

  it('carries the amount and the broadcast callback when given', () => {
    const onSwapBroadcast = jest.fn();
    expect(
      buildSwapStockTopUpRoute({
        request: { stockFunding: account, payToken, fromAmount: '45.78' },
        onSwapBroadcast,
      }),
    ).toEqual([
      EModalRoutes.SwapModal,
      {
        screen: EModalSwapRoutes.SwapStockFunding,
        params: { ...base, fromAmount: '45.78', onSwapBroadcast },
      },
    ]);
  });
});
