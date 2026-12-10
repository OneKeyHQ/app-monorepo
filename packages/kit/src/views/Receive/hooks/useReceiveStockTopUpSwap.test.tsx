/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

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
      getStockTopUpSourceToken: (params: unknown) => mockFetch(params),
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
    stockFundingTopUp?: boolean;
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

it('asks for the source ahead, so the swap has it ready', async () => {
  renderHook(() => useReceiveStockTopUpSwap(request));
  await act(async () => {});
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(mockFetch).toHaveBeenCalledWith({
    stockFunding: request.stockFunding,
    toToken: request.payToken,
    neededUsd: '45.78',
  });
});

it('offers nothing without a request', async () => {
  const { result } = renderHook(() => useReceiveStockTopUpSwap(undefined));
  await act(async () => {});
  act(() => result.current.onPress());
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockPushModal).not.toHaveBeenCalled();
});

it.each([
  ['is still running', () => new Promise<ISwapToken | undefined>(() => {})],
  ['found nothing', async () => undefined],
  ['failed', async () => Promise.reject(new Error('offline'))],
])('opens the swap even when the lookup %s', async (_name, lookup) => {
  mockFetch.mockImplementation(lookup);
  const { result } = renderHook(() => useReceiveStockTopUpSwap(request));
  await act(async () => {});
  act(() => result.current.onPress());
  expect(mockPushModal).toHaveBeenCalledTimes(1);
  expect(mockPushModal.mock.calls[0][0]).toBe(EModalRoutes.SwapModal);
  expect(mockPushModal.mock.calls[0][1]).toEqual(
    expect.objectContaining({ screen: EModalSwapRoutes.SwapStockFunding }),
  );
  expect(swapParams()).toEqual(
    expect.objectContaining({
      stockFundingTopUp: true,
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
  act(() => result.current.onPress());
  mockIsFocused = false;
  rerender();
  mockIsFocused = true;
  rerender();
  expect(mockPopStack).not.toHaveBeenCalled();
});
