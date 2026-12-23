/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { createStore } from 'jotai';

import {
  swapFromTokenAmountAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapStockFundingSourceLoadingAtom,
  swapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap/atoms';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import { useSwapStockFunding } from './useSwapStockFunding';

let mockStore = createStore();
let mockAccount: {
  walletId?: string;
  indexedAccountId?: string;
  deriveType?: string;
} = {
  walletId: 'wallet',
  indexedAccountId: 'account',
  deriveType: 'default',
};
const mockGetSelectedAccount = () => mockAccount;
const mockSelectFromToken = jest.fn(async (token: ISwapToken) => {
  mockStore.set(swapSelectFromTokenAtom(), token);
});
const mockFetch = jest.fn<Promise<ISwapToken | undefined>, [unknown]>();
const mockFetchTopUp = jest.fn<Promise<ISwapToken | undefined>, [unknown]>();
const mockReserveGas = jest.fn(
  async ({ networkId }: { networkId: string }) => ({
    networkId,
    reserveGas: 0.01,
  }),
);
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      getStockFundingFromToken: (params: unknown) => mockFetch(params),
      getStockTopUpSourceToken: (params: unknown) => mockFetchTopUp(params),
      fetchSwapNativeTokenConfig: (params: { networkId: string }) =>
        mockReserveGas(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useSelectedAccount: () => ({ selectedAccount: mockAccount }),
}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions',
  () => ({
    useAccountSelectorActions: () => ({
      current: { getSelectedAccount: mockGetSelectedAccount },
    }),
  }),
);
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/states/jotai/contexts/swap/atoms')
  >('@onekeyhq/kit/src/states/jotai/contexts/swap/atoms'),
  useSwapContextData: () => ({ store: mockStore }),
  useSwapActions: () => ({ current: { selectFromToken: mockSelectFromToken } }),
}));
let mockRiskCheck = jest.fn(async () => false);
jest.mock('./useSwapTokenRiskCheck', () => ({
  useSwapTokenRiskCheck: () => mockRiskCheck,
}));

const toToken: ISwapToken = {
  symbol: 'USDC',
  networkId: 'evm--56',
  contractAddress: '0xto',
  decimals: 6,
};
const fromToken: ISwapToken = {
  ...toToken,
  networkId: 'evm--1',
  contractAddress: '0xfrom',
};
const params = {
  stockFunding: {
    accountKey: 'wallet|account|default',
    indexedAccountId: 'account',
  },
  importToToken: toToken,
};
let resolve: (token: ISwapToken | undefined) => void;
beforeEach(() => {
  mockStore = createStore();
  mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
  mockStore.set(swapSelectToTokenAtom(), toToken);
  mockAccount = {
    walletId: 'wallet',
    indexedAccountId: 'account',
    deriveType: 'default',
  };
  mockFetch.mockReset();
  mockFetchTopUp.mockReset();
  mockReserveGas.mockClear();
  mockSelectFromToken.mockClear();
  mockRiskCheck.mockClear();
  mockFetch.mockReturnValue(
    new Promise((r) => {
      resolve = r;
    }),
  );
});

it('keeps From empty while querying, then fills it without changing To', async () => {
  renderHook(() => useSwapStockFunding(params));
  expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
  await act(async () => resolve(fromToken));
  await waitFor(() =>
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken),
  );
  expect(mockStore.get(swapSelectToTokenAtom())).toEqual(toToken);
});

it.each([
  'manual pick',
  'pick then clear',
  'account switch',
  'destination change',
  'tab switch',
])('discards late results after a %s', async (change) => {
  renderHook(() => useSwapStockFunding(params));
  if (change === 'manual pick' || change === 'pick then clear') {
    mockStore.set(swapSelectFromTokenAtom(), toToken);
    if (change === 'pick then clear') {
      mockStore.set(swapSelectFromTokenAtom(), undefined);
    }
  } else if (change === 'account switch') {
    mockAccount = { ...mockAccount, indexedAccountId: 'other' };
  } else if (change === 'destination change') {
    mockStore.set(swapSelectToTokenAtom(), fromToken);
  } else {
    mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.STOCK);
  }
  await act(async () => resolve(fromToken));
  expect(mockSelectFromToken).not.toHaveBeenCalled();
});

it('does not apply a result after the funding modal closes', async () => {
  const { unmount } = renderHook(() => useSwapStockFunding(params));
  unmount();
  await act(async () => resolve(fromToken));
  expect(mockSelectFromToken).not.toHaveBeenCalled();
});

it('retains manual edit ownership if risk settings change during discovery', async () => {
  const { rerender } = renderHook(() => useSwapStockFunding(params));
  mockStore.set(swapSelectFromTokenAtom(), toToken);
  mockStore.set(swapSelectFromTokenAtom(), undefined);
  mockRiskCheck = jest.fn(async () => false);
  rerender();
  await act(async () => resolve(fromToken));
  expect(mockSelectFromToken).not.toHaveBeenCalled();
});

it('leaves From to the user after a pick then clear on another account', async () => {
  const { rerender } = renderHook(() => useSwapStockFunding(params));
  const opener = mockAccount;
  mockAccount = { ...opener, indexedAccountId: 'other' };
  rerender();
  act(() => {
    mockStore.set(swapSelectFromTokenAtom(), toToken);
    mockStore.set(swapSelectFromTokenAtom(), undefined);
  });
  mockAccount = opener;
  rerender();
  expect(mockStore.get(swapStockFundingSourceLoadingAtom())).toBe(false);
  await act(async () => resolve(fromToken));
  expect(mockSelectFromToken).not.toHaveBeenCalled();
});

it('fills From while preserving an amount typed during discovery', async () => {
  renderHook(() => useSwapStockFunding(params));
  mockStore.set(swapFromTokenAmountAtom(), { value: '10', isInput: true });
  await act(async () => resolve(fromToken));
  expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken);
  expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('10');
});

it('leaves From empty when no candidate exists', async () => {
  renderHook(() => useSwapStockFunding(params));
  await act(async () => resolve(undefined));
  expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
});

it('leaves other Swap entries untouched', () => {
  renderHook(() => useSwapStockFunding({ importToToken: toToken }));
  expect(mockFetch).not.toHaveBeenCalled();
});

describe('amount asked for by the entry', () => {
  const funded = { ...fromToken, balanceParsed: '500' };

  it('fills the requested amount once the source is selected', async () => {
    renderHook(() => useSwapStockFunding({ ...params, fromAmount: '60.6' }));
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
    await act(async () => resolve(funded));
    await waitFor(() =>
      expect(mockStore.get(swapFromTokenAmountAtom())).toEqual({
        value: '60.6',
        isInput: true,
      }),
    );
  });

  it('holds the amount to what the source has', async () => {
    renderHook(() => useSwapStockFunding({ ...params, fromAmount: '60.6' }));
    await act(async () => resolve({ ...funded, balanceParsed: '25.5' }));
    await waitFor(() =>
      expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('25.5'),
    );
  });

  it('keeps an amount typed while the source loaded', async () => {
    renderHook(() => useSwapStockFunding({ ...params, fromAmount: '60.6' }));
    mockStore.set(swapFromTokenAmountAtom(), { value: '10', isInput: true });
    await act(async () => resolve(funded));
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(funded),
    );
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('10');
  });

  it('fills nothing when no source is found or none was asked for', async () => {
    const first = renderHook(() =>
      useSwapStockFunding({ ...params, fromAmount: '60.6' }),
    );
    await act(async () => resolve(undefined));
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
    first.unmount();

    mockFetch.mockResolvedValue(funded);
    renderHook(() => useSwapStockFunding(params));
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(funded),
    );
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
  });
});

describe('opened from the deposit page of a stock buy', () => {
  const topUp = { ...params, stockFundingTopUp: true, fromAmount: '45.78' };
  const bnb: ISwapToken = {
    symbol: 'BNB',
    networkId: 'evm--56',
    contractAddress: '',
    isNative: true,
    decimals: 18,
    price: '600',
    balanceParsed: '0.05',
  };

  it('asks for the top-up source with what the buy is short of', async () => {
    const found = { ...fromToken, symbol: 'USDT', balanceParsed: '500' };
    mockFetchTopUp.mockResolvedValue(found);
    renderHook(() => useSwapStockFunding(topUp));
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(found),
    );
    expect(mockFetchTopUp).toHaveBeenCalledWith({
      stockFunding: params.stockFunding,
      toToken,
      neededUsd: '45.78',
    });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockReserveGas).not.toHaveBeenCalled();
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('45.78');
  });

  it('fills a native source at its price, short of its fee reserve', async () => {
    mockFetchTopUp.mockResolvedValue(bnb);
    renderHook(() => useSwapStockFunding(topUp));
    await waitFor(() =>
      expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('0.04'),
    );
    expect(mockReserveGas).toHaveBeenCalledWith({ networkId: 'evm--56' });
    expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(bnb);
  });

  it('selects an empty native source without an amount', async () => {
    const empty = { ...bnb, balanceParsed: '0' };
    mockFetchTopUp.mockResolvedValue(empty);
    renderHook(() => useSwapStockFunding(topUp));
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(empty),
    );
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('');
  });
});

describe('TWAP top-up in source units', () => {
  it.each([
    ['EURC', '1.20', '1000', 6, '85'],
    ['EURC', '1.20', '52', 6, '52'],
    ['EURC', '1.21', '1000', 2, '84.3'],
    ['DAI', '0.99561', '1000', 18, '102.449754421912194535'],
    ['EURC', undefined, '1000', 6, ''],
    ['USDC.e', undefined, '1000', 6, '102'],
  ] as const)(
    'fills %s at USD price %s with balance %s and %i decimals',
    async (symbol, price, balanceParsed, decimals, expected) => {
      const source = { ...fromToken, symbol, price, balanceParsed, decimals };
      const topUp = {
        ...params,
        stockFundingTopUp: true,
        stockFundingBuyToken: { ...toToken, symbol: 'WETH' },
        fromAmount: '102',
      };
      mockFetchTopUp.mockResolvedValue(source);
      renderHook(() => useSwapStockFunding(topUp));
      await waitFor(() =>
        expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(source),
      );
      expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe(expected);
      expect(mockReserveGas).not.toHaveBeenCalled();
    },
  );
});

describe('pay side while the source is looked up', () => {
  const loading = () => mockStore.get(swapStockFundingSourceLoadingAtom());

  it('is loading on the first frame the pay side renders', () => {
    const rendered: boolean[] = [];
    renderHook(() => {
      useSwapStockFunding(params);
      rendered.push(loading());
    });
    expect(rendered[0]).toBe(true);
  });

  it('stays loading until the source is selected', async () => {
    renderHook(() => useSwapStockFunding(params));
    expect(loading()).toBe(true);
    await act(async () => resolve(fromToken));
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken),
    );
    expect(loading()).toBe(false);
  });

  it('stops loading when no source is found', async () => {
    renderHook(() => useSwapStockFunding(params));
    await act(async () => resolve(undefined));
    expect(loading()).toBe(false);
    expect(mockStore.get(swapSelectFromTokenAtom())).toBeUndefined();
  });

  it('stops loading when the lookup fails', async () => {
    mockFetch.mockReset();
    mockFetch.mockImplementation(() => Promise.reject(new Error('offline')));
    renderHook(() => useSwapStockFunding(params));
    await waitFor(() => expect(loading()).toBe(false));
    expect(mockSelectFromToken).not.toHaveBeenCalled();
  });

  it('stops loading when the result is discarded', async () => {
    renderHook(() => useSwapStockFunding(params));
    mockAccount = { ...mockAccount, indexedAccountId: 'other' };
    await act(async () => resolve(fromToken));
    expect(loading()).toBe(false);
  });

  it('stops loading as soon as the user picks a source', () => {
    renderHook(() => useSwapStockFunding(params));
    expect(loading()).toBe(true);
    act(() => mockStore.set(swapSelectFromTokenAtom(), toToken));
    expect(loading()).toBe(false);
  });

  it('stops loading when the modal closes mid-lookup', async () => {
    const { unmount } = renderHook(() => useSwapStockFunding(params));
    unmount();
    expect(loading()).toBe(false);
    await act(async () => resolve(fromToken));
    expect(loading()).toBe(false);
  });

  it('stops loading after 10 seconds and drops an answer that comes later', async () => {
    jest.useFakeTimers();
    try {
      renderHook(() => useSwapStockFunding(params));
      act(() => {
        jest.advanceTimersByTime(9999);
      });
      expect(loading()).toBe(true);
      act(() => {
        jest.advanceTimersByTime(1);
      });
      expect(loading()).toBe(false);
      await act(async () => resolve(fromToken));
      expect(mockSelectFromToken).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('stops loading as soon as another account is selected', () => {
    const { rerender } = renderHook(() => useSwapStockFunding(params));
    expect(loading()).toBe(true);
    mockAccount = { ...mockAccount, indexedAccountId: 'other' };
    rerender();
    expect(loading()).toBe(false);
  });

  it('looks the source up again when the account is selected again', async () => {
    const { rerender } = renderHook(() => useSwapStockFunding(params));
    const opener = mockAccount;
    mockAccount = { ...opener, indexedAccountId: 'other' };
    rerender();
    expect(loading()).toBe(false);
    mockAccount = opener;
    rerender();
    expect(loading()).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    await act(async () => resolve(fromToken));
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(fromToken),
    );
    expect(mockSelectFromToken).toHaveBeenCalledTimes(1);
    expect(loading()).toBe(false);
  });

  it('looks nothing up while another account is selected', () => {
    mockAccount = { ...mockAccount, indexedAccountId: 'other' };
    renderHook(() => useSwapStockFunding(params));
    expect(loading()).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('keeps loading while the selected account is being read again', () => {
    const { rerender } = renderHook(() => useSwapStockFunding(params));
    mockAccount = {};
    rerender();
    expect(loading()).toBe(true);
  });

  it('does not load for other Swap entries', () => {
    renderHook(() => useSwapStockFunding({ importToToken: toToken }));
    expect(loading()).toBe(false);
  });

  it('keeps loading for a re-run lookup after the previous one settles', async () => {
    let resolveFirst: (token: ISwapToken | undefined) => void = () => {};
    mockFetch.mockReset();
    mockFetch
      .mockReturnValueOnce(
        new Promise((r) => {
          resolveFirst = r;
        }),
      )
      .mockReturnValueOnce(new Promise(() => {}));
    const initialProps: Parameters<typeof useSwapStockFunding>[0] = params;
    const { rerender } = renderHook(useSwapStockFunding, { initialProps });
    rerender({ ...params, fromAmount: '5' });
    await act(async () => resolveFirst(undefined));
    expect(loading()).toBe(true);
  });
});
