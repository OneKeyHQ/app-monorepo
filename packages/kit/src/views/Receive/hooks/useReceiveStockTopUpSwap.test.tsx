/** @jest-environment jsdom */

import { useEffect, useState } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';

import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { useReceiveStockTopUpSwap } from './useReceiveStockTopUpSwap';

const mockPushModal = jest.fn<void, [string, { params: object }]>();
const mockPopStack = jest.fn();
const mockNavigation = { pushModal: mockPushModal, popStack: mockPopStack };
let mockIsFocused = true;
const mockFetch = jest.fn<Promise<ISwapToken | undefined>, [unknown]>();
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      getStockFundingFromToken: (params: unknown) => mockFetch(params),
    },
  },
}));
jest.mock('../../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('../../../hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockIsFocused,
}));
// The real hook waits on navigation focus, which this test has no tree for.
jest.mock('../../../hooks/usePromiseResult', () => ({
  usePromiseResult: <T,>(method: () => Promise<T>, deps: unknown[]) => {
    const [result, setResult] = useState<T>();
    useEffect(() => {
      let cancelled = false;
      void method().then((value) => {
        if (!cancelled) setResult(value);
      });
      return () => {
        cancelled = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);
    return { result };
  },
}));

const request: IReceiveStockTopUpParams = {
  stockFunding: { accountKey: 'wallet|account', indexedAccountId: 'account' },
  payToken: {
    symbol: 'USDT',
    networkId: 'evm--56',
    contractAddress: '0xusdt',
    decimals: 18,
  },
  fromAmount: '45.78',
};
const source: ISwapToken = {
  symbol: 'USDT',
  networkId: 'evm--1',
  contractAddress: '0xeth-usdt',
  decimals: 6,
  balanceParsed: '518.49',
};

function swapParams() {
  return mockPushModal.mock.calls[0][1].params as {
    stockFundingFromToken?: ISwapToken;
    importToToken?: ISwapToken;
    fromAmount?: string;
    hideStockAndProTabs?: boolean;
    onSwapBroadcast?: () => void;
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockIsFocused = true;
  mockFetch.mockResolvedValue(source);
});

it('looks for the largest stable coin on another network', async () => {
  const { result } = renderHook(() => useReceiveStockTopUpSwap(request));
  expect(result.current.source).toBeUndefined();
  await waitFor(() => expect(result.current.source).toEqual(source));
  expect(mockFetch).toHaveBeenCalledWith({
    stockFunding: request.stockFunding,
    toToken: request.payToken,
    largestFirst: true,
  });
});

it('offers nothing without a request, a source, or a working lookup', async () => {
  const none = renderHook(() => useReceiveStockTopUpSwap(undefined));
  await act(async () => {});
  expect(mockFetch).not.toHaveBeenCalled();
  act(() => none.result.current.onPress());

  mockFetch.mockResolvedValue(undefined);
  const empty = renderHook(() => useReceiveStockTopUpSwap(request));
  await act(async () => {});
  act(() => empty.result.current.onPress());

  mockFetch.mockRejectedValue(new Error('offline'));
  const failed = renderHook(() => useReceiveStockTopUpSwap(request));
  await act(async () => {});
  act(() => failed.result.current.onPress());

  expect(failed.result.current.source).toBeUndefined();
  expect(mockPushModal).not.toHaveBeenCalled();
});

it('opens the swap on the found source with what the buy is short of', async () => {
  const { result } = renderHook(() => useReceiveStockTopUpSwap(request));
  await waitFor(() => expect(result.current.source).toEqual(source));
  act(() => result.current.onPress());
  expect(mockPushModal).toHaveBeenCalledTimes(1);
  expect(mockPushModal.mock.calls[0][0]).toBe(EModalRoutes.SwapModal);
  expect(mockPushModal.mock.calls[0][1]).toEqual(
    expect.objectContaining({ screen: EModalSwapRoutes.SwapStockFunding }),
  );
  expect(swapParams()).toEqual(
    expect.objectContaining({
      stockFundingFromToken: source,
      importToToken: request.payToken,
      fromAmount: '45.78',
      hideStockAndProTabs: true,
    }),
  );
});

it('closes itself once the swap is broadcast and it is back in front', async () => {
  const { result, rerender } = renderHook(() =>
    useReceiveStockTopUpSwap(request),
  );
  await waitFor(() => expect(result.current.source).toEqual(source));
  act(() => result.current.onPress());

  // The swap modal covers this page while it broadcasts.
  mockIsFocused = false;
  rerender();
  act(() => swapParams().onSwapBroadcast?.());
  expect(mockPopStack).not.toHaveBeenCalled();

  mockIsFocused = true;
  rerender();
  expect(mockPopStack).toHaveBeenCalledTimes(1);

  // Coming back into focus again must not close anything else.
  mockIsFocused = false;
  rerender();
  mockIsFocused = true;
  rerender();
  expect(mockPopStack).toHaveBeenCalledTimes(1);
});

it('stays open when the swap is closed without a broadcast', async () => {
  const { result, rerender } = renderHook(() =>
    useReceiveStockTopUpSwap(request),
  );
  await waitFor(() => expect(result.current.source).toEqual(source));
  act(() => result.current.onPress());
  mockIsFocused = false;
  rerender();
  mockIsFocused = true;
  rerender();
  expect(mockPopStack).not.toHaveBeenCalled();
});
