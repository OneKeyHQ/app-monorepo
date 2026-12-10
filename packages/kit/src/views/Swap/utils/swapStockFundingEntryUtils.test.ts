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
  resolveSwapStockFundingPrefill,
} from './swapStockFundingEntryUtils';

describe('amount a stock buy is short of', () => {
  it.each([
    ['100', '0', '101'],
    ['100', '40', '60.6'],
    ['50', '5.1193', '45.33'],
    ['33.33', '0', '33.67'],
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
      fromAmount: '45.33',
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

describe('stock top-up swap route', () => {
  const fromToken: ISwapToken = {
    symbol: 'USDT',
    networkId: 'evm--1',
    contractAddress: '0xeth-usdt',
    decimals: 6,
    balanceParsed: '518.49',
  };
  const base = {
    stockFunding: account,
    stockFundingFromToken: fromToken,
    importAccountKey: account.accountKey,
    importToToken: payToken,
    swapTabSwitchType: ESwapTabSwitchType.SWAP,
    swapSource: ESwapSource.MARKET,
    clearInputAmounts: true,
    hideStockAndProTabs: true,
    closeModalAfterSwapBroadcast: true,
  };

  it('opens the funding swap on the found source, without the Stocks and Pro tabs', () => {
    expect(
      buildSwapStockTopUpRoute({
        request: { stockFunding: account, payToken },
        fromToken,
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
        request: { stockFunding: account, payToken, fromAmount: '45.33' },
        fromToken,
        onSwapBroadcast,
      }),
    ).toEqual([
      EModalRoutes.SwapModal,
      {
        screen: EModalSwapRoutes.SwapStockFunding,
        params: { ...base, fromAmount: '45.33', onSwapBroadcast },
      },
    ]);
  });
});
