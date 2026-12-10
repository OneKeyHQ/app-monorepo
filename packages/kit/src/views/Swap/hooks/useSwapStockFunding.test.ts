/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { createStore } from 'jotai';

import {
  swapFromTokenAmountAtom,
  swapSelectFromTokenAtom,
  swapSelectToTokenAtom,
  swapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap/atoms';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import {
  refreshStockFundingSource,
  resetStockFundingSourcesForTest,
} from '../utils/swapStockFundingSource';

import { useSwapStockFunding } from './useSwapStockFunding';

let mockStore = createStore();
let mockAccount = {
  walletId: 'wallet',
  indexedAccountId: 'account',
  deriveType: 'default',
};
const mockGetSelectedAccount = () => mockAccount;
const mockSelectFromToken = jest.fn(async (token: ISwapToken) => {
  mockStore.set(swapSelectFromTokenAtom(), token);
});
const mockFetch = jest.fn<Promise<ISwapToken | undefined>, [unknown]>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      getStockFundingFromToken: (params: unknown) => mockFetch(params),
    },
  },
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
  resetStockFundingSourcesForTest();
  mockStore = createStore();
  mockStore.set(swapTypeSwitchAtom(), ESwapTabSwitchType.SWAP);
  mockStore.set(swapSelectToTokenAtom(), toToken);
  mockAccount = {
    walletId: 'wallet',
    indexedAccountId: 'account',
    deriveType: 'default',
  };
  mockFetch.mockReset();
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

describe('source the entry already found', () => {
  const remembered = { ...fromToken, balanceParsed: '500' };
  const remember = async (token: ISwapToken | undefined) => {
    mockFetch.mockResolvedValueOnce(token);
    await refreshStockFundingSource({
      account: params.stockFunding,
      toToken,
    });
    mockFetch.mockClear();
  };

  it('starts on it at once, without another scan', async () => {
    await remember(remembered);
    renderHook(() => useSwapStockFunding({ ...params, fromAmount: '60.6' }));
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(remembered),
    );
    expect(mockStore.get(swapFromTokenAmountAtom()).value).toBe('60.6');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('asks again when the last answer was that nothing could fund it', async () => {
    await remember(undefined);
    renderHook(() => useSwapStockFunding(params));
    await act(async () => resolve(remembered));
    await waitFor(() =>
      expect(mockStore.get(swapSelectFromTokenAtom())).toEqual(remembered),
    );
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
