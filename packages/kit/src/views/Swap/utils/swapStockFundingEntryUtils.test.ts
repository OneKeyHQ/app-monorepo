import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import {
  ESwapSource,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import {
  buildSwapStockFundingAmount,
  buildSwapStockFundingRoute,
  resolveSwapStockFundingPrefill,
} from './swapStockFundingEntryUtils';

describe('amount a stock buy is short of', () => {
  it.each([
    ['100', '0', '101'],
    ['100', '40', '60.6'],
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

describe('funding route', () => {
  const account = { accountKey: 'wallet|account', indexedAccountId: 'account' };
  const token: ISwapToken = {
    symbol: 'USDC',
    networkId: 'evm--56',
    contractAddress: '0xusdc',
    decimals: 18,
  };
  const base = {
    stockFunding: account,
    importAccountKey: account.accountKey,
    importToToken: token,
    swapTabSwitchType: ESwapTabSwitchType.SWAP,
    swapSource: ESwapSource.MARKET,
    clearInputAmounts: true,
  };

  it('opens the funding swap towards the pay token', () => {
    expect(buildSwapStockFundingRoute({ account, token })).toEqual([
      EModalRoutes.SwapModal,
      { screen: EModalSwapRoutes.SwapStockFunding, params: base },
    ]);
  });

  it('carries the amount and the return-after-broadcast flag when asked', () => {
    expect(
      buildSwapStockFundingRoute({
        account,
        token,
        fromAmount: '60.6',
        closeModalAfterSwapBroadcast: true,
      }),
    ).toEqual([
      EModalRoutes.SwapModal,
      {
        screen: EModalSwapRoutes.SwapStockFunding,
        params: {
          ...base,
          fromAmount: '60.6',
          closeModalAfterSwapBroadcast: true,
        },
      },
    ]);
  });
});
