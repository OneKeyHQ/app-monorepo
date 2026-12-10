/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { createStore } from 'jotai';

import {
  swapFromTokenAmountAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapStockSelectedFromTokenBalanceAtom,
  swapToAnotherAccountAddressAtom,
  swapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap/atoms';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import {
  useSwapStockTopUpRequest,
  useSwapStockTopUpSourcePrewarm,
  useSwapStockTopUpTargetCheck,
} from './useSwapStockTopUp';

let mockStore = createStore();
let mockFundingStore: ReturnType<typeof createStore> | undefined;
jest.mock('../../../states/jotai/utils/jotaiContextStore', () => ({
  jotaiContextStore: { getStore: () => mockFundingStore },
}));
let mockAccount: {
  accountKey: string;
  indexedAccountId?: string;
  otherWalletTypeAccountId?: string;
} = { accountKey: 'wallet|account', indexedAccountId: 'account' };
const mockFetch = jest.fn<Promise<ISwapToken | undefined>, [unknown]>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      getStockTopUpSourceToken: (params: unknown) => mockFetch(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/states/jotai/contexts/swap/atoms')
  >('@onekeyhq/kit/src/states/jotai/contexts/swap/atoms'),
  useSwapContextData: () => ({ store: mockStore }),
}));
jest.mock('./useSwapStockFundedNetworks', () => ({
  useSwapStockFundingAccount: () => mockAccount,
}));
jest.mock('./swapStockChannelUtils', () => ({
  getTokenIdentityKey: (token?: ISwapToken) =>
    token ? `${token.networkId}:${token.contractAddress}` : '',
}));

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

beforeEach(() => {
  mockStore = createStore();
  mockFundingStore = undefined;
  mockAccount = { accountKey: 'wallet|account', indexedAccountId: 'account' };
  mockFetch.mockReset();
  mockFetch.mockResolvedValue(undefined);
});

describe('useSwapStockTopUpRequest', () => {
  it('reads the stock buy from the store when asked, not before', () => {
    const { result } = renderHook(() => useSwapStockTopUpRequest());
    expect(result.current()).toBeUndefined();

    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
    mockStore.set(swapSelectFromTokenAtom(), payToken);
    mockStore.set(swapSelectToTokenAtom(), stock);
    mockStore.set(swapFromTokenAmountAtom(), { value: '50', isInput: true });
    mockStore.set(swapStockSelectedFromTokenBalanceAtom(), '5.1193');
    expect(result.current()).toEqual({
      stockFunding: mockAccount,
      payToken,
      fromAmount: '45.78',
    });
  });

  it('has nothing to offer from a buy made inside the funding swap', () => {
    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
    mockStore.set(swapSelectFromTokenAtom(), payToken);
    mockStore.set(swapSelectToTokenAtom(), stock);
    const { result } = renderHook(() => useSwapStockTopUpRequest());
    expect(result.current()).toBeDefined();
    // The same form the top-up swap would open on.
    mockFundingStore = mockStore;
    expect(result.current()).toBeUndefined();
  });

  it('has nothing to offer on the Swap tab', () => {
    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    mockStore.set(swapSelectFromTokenAtom(), payToken);
    mockStore.set(swapSelectToTokenAtom(), stock);
    const { result } = renderHook(() => useSwapStockTopUpRequest());
    expect(result.current()).toBeUndefined();
  });
});

describe('useSwapStockTopUpTargetCheck', () => {
  const params = { stockFundingTopUp: true, importToToken: payToken };

  it('holds while the swap still goes into the pay token', () => {
    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    mockStore.set(swapSelectToTokenAtom(), {
      ...payToken,
      contractAddress: '0xUSDT',
    });
    const { result } = renderHook(() => useSwapStockTopUpTargetCheck(params));
    expect(result.current()).toBe(true);
    // A source on another network: the same top-up, as a bridge.
    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.BRIDGE);
    expect(result.current()).toBe(true);
  });

  it('fails once the form swaps into something else', () => {
    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
    const { result } = renderHook(() => useSwapStockTopUpTargetCheck(params));
    // No To token at all.
    expect(result.current()).toBe(false);
    // Another token, the same token on another network, a stock order.
    mockStore.set(swapSelectToTokenAtom(), {
      ...payToken,
      contractAddress: '0xusdc',
    });
    expect(result.current()).toBe(false);
    mockStore.set(swapSelectToTokenAtom(), {
      ...payToken,
      networkId: 'evm--1',
    });
    expect(result.current()).toBe(false);
    mockStore.set(swapSelectToTokenAtom(), payToken);
    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
    expect(result.current()).toBe(false);
  });

  it('fails while the swap pays out to a custom recipient', () => {
    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.BRIDGE);
    mockStore.set(swapSelectToTokenAtom(), payToken);
    const recipient = {
      networkId: payToken.networkId,
      address: '0xother',
      accountInfo: undefined,
    };
    const { result } = renderHook(() => useSwapStockTopUpTargetCheck(params));
    mockStore.set(swapToAnotherAccountAddressAtom(), {
      ...recipient,
      enabled: true,
    });
    expect(result.current()).toBe(false);
    // Switched off again: the address is kept but not used.
    mockStore.set(swapToAnotherAccountAddressAtom(), {
      ...recipient,
      enabled: false,
    });
    expect(result.current()).toBe(true);
  });

  it('never stands in the way of a swap that is not a top-up', () => {
    const { result } = renderHook(() =>
      useSwapStockTopUpTargetCheck({ importToToken: payToken }),
    );
    expect(result.current()).toBe(true);
  });
});

describe('useSwapStockTopUpSourcePrewarm', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('asks once when the top-up comes on offer', () => {
    const { rerender } = renderHook(
      (props: { enabled: boolean }) =>
        useSwapStockTopUpSourcePrewarm({ ...props, payToken }),
      { initialProps: { enabled: false } },
    );
    expect(mockFetch).not.toHaveBeenCalled();

    rerender({ enabled: true });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith({
      stockFunding: mockAccount,
      toToken: payToken,
    });

    // No polling while the button stays as it is.
    jest.advanceTimersByTime(120 * 1000);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('does not ask again for the same pay token on re-render', () => {
    const { rerender } = renderHook(
      (props: { payToken: ISwapToken }) =>
        useSwapStockTopUpSourcePrewarm({ enabled: true, ...props }),
      { initialProps: { payToken } },
    );
    rerender({ payToken: { ...payToken, balanceParsed: '6' } });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('stays quiet for an account the lookup cannot scan', () => {
    mockAccount = { accountKey: 'wallet|account' };
    renderHook(() =>
      useSwapStockTopUpSourcePrewarm({ enabled: true, payToken }),
    );
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('survives a failed lookup', async () => {
    mockFetch.mockRejectedValue(new Error('offline'));
    renderHook(() =>
      useSwapStockTopUpSourcePrewarm({ enabled: true, payToken }),
    );
    await Promise.resolve();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
