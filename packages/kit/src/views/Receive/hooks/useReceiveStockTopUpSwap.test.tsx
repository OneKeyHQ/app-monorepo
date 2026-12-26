/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';
import {
  ETokenRiskLevel,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { useReceiveStockTopUpSwap } from './useReceiveStockTopUpSwap';

const mockPushModal = jest.fn<void, [string, { params: object }]>();
const mockPopStack = jest.fn();
const mockNavigation = { pushModal: mockPushModal, popStack: mockPopStack };
let mockIsFocused = true;
const mockFetch = jest.fn<Promise<ISwapToken | undefined>, [unknown]>();
const mockShowError = jest.fn();
const mockDetails = jest.fn<Promise<ISwapToken[] | undefined>, [unknown]>();
const mockConfirmed = jest.fn<Promise<boolean>, [string]>();
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { swapStockFunding: 'swapStockFunding' },
  useSettingsPersistAtom: () => [{ tokenRiskReminder: true }],
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      checkConfirmedRiskToken: (key: string) => mockConfirmed(key),
    },
    serviceSwap: {
      fetchSwapTokenDetails: (params: unknown) => mockDetails(params),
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
    swapBridgeOnly?: boolean;
    onSwapBroadcast?: () => void;
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockIsFocused = true;
  mockFetch.mockResolvedValue(source);
  mockDetails.mockReset();
  mockConfirmed.mockResolvedValue(false);
});

afterEach(() => {
  jest.useRealTimers();
});

it('asks for the source ahead, so the swap has it ready', async () => {
  renderHook(() => useReceiveStockTopUpSwap(request, mockShowError));
  await act(async () => {});
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(mockFetch).toHaveBeenCalledWith({
    stockFunding: request.stockFunding,
    toToken: request.payToken,
    neededUsd: '45.78',
  });
});

it('offers nothing without a request', async () => {
  const { result } = renderHook(() =>
    useReceiveStockTopUpSwap(undefined, mockShowError),
  );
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
  const { result } = renderHook(() =>
    useReceiveStockTopUpSwap(request, mockShowError),
  );
  await act(async () => {});
  act(() => result.current.onPress());
  expect(mockPushModal).toHaveBeenCalledTimes(1);
  expect(mockDetails).not.toHaveBeenCalled();
  expect(mockPushModal.mock.calls[0][0]).toBe(EModalRoutes.SwapModal);
  expect(mockPushModal.mock.calls[0][1]).toEqual(
    expect.objectContaining({ screen: EModalSwapRoutes.SwapStockFunding }),
  );
  expect(swapParams()).toEqual(
    expect.objectContaining({
      stockFundingTopUp: true,
      importToToken: request.payToken,
      fromAmount: '45.78',
      swapBridgeOnly: true,
    }),
  );
});

describe('TWAP funding destination', () => {
  const twap = {
    ...request,
    payToken: { ...request.payToken, isPopular: true },
    buyToken: {
      ...request.payToken,
      symbol: 'WETH',
      contractAddress: '0xweth',
    },
  };
  const destination = {
    ...request.payToken,
    price: '1',
    riskLevel: ETokenRiskLevel.MALICIOUS,
  };

  function renderSelector(params: IReceiveStockTopUpParams = twap) {
    const hook = renderHook(() =>
      useReceiveStockTopUpSwap(params, mockShowError),
    );
    return {
      ...hook,
      press: () =>
        act(async () => {
          hook.result.current.onPress();
        }),
    };
  }

  it('exposes loading while verifying the TWAP destination token', async () => {
    const pending = Promise.withResolvers<ISwapToken[]>();
    mockDetails.mockReturnValue(pending.promise);
    mockConfirmed.mockResolvedValue(true);
    const { result } = renderSelector();
    expect(result.current.isLoading).toBe(false);
    act(() => result.current.onPress());
    expect(result.current.isLoading).toBe(true);
    await act(async () => {
      pending.resolve([destination]);
    });
    expect(result.current.isLoading).toBe(false);
    expect(swapParams().importToToken).toEqual(destination);
  });

  it('requires confirmation of the resolved token and defers swap modal push until close settles', async () => {
    mockDetails.mockResolvedValue([source, destination]);
    const { press, rerender, result } = renderSelector();
    await press();
    expect(result.current.isLoading).toBe(false);
    expect(mockPushModal).toHaveBeenCalledTimes(1);
    expect(mockPushModal.mock.calls[0][1]).toMatchObject({
      screen: EModalSwapRoutes.TokenRiskReminder,
      params: { token: destination },
    });
    expect(mockDetails).toHaveBeenCalledWith({
      networkId: destination.networkId,
      contractAddress: destination.contractAddress,
    });
    expect(mockConfirmed).toHaveBeenCalledWith('evm--56_0xusdt');
    const { onConfirm } = mockPushModal.mock.calls[0][1].params as {
      onConfirm: (close: () => void) => void;
    };
    // The risk reminder covers the selector until the user confirms.
    mockIsFocused = false;
    rerender();
    const close = jest.fn();
    act(() => onConfirm(close));
    expect(close).toHaveBeenCalledTimes(1);
    // Avoids same-tick modal dismiss + push race on native stacks.
    expect(mockPushModal).toHaveBeenCalledTimes(1);
    mockIsFocused = true;
    rerender();
    act(() => jest.advanceTimersByTime(100));
    expect(mockPushModal).toHaveBeenCalledTimes(2);
    expect(mockPushModal.mock.calls[1][1]).toMatchObject({
      screen: EModalSwapRoutes.SwapStockFunding,
      params: {
        importToToken: destination,
        stockFundingBuyToken: twap.buyToken,
        fromAmount: twap.fromAmount,
      },
    });
  });

  it('cancels the deferred swap push if the selector loses focus after risk confirmation', async () => {
    mockDetails.mockResolvedValue([destination]);
    const { press, rerender } = renderSelector();
    await press();
    const { onConfirm } = mockPushModal.mock.calls[0][1].params as {
      onConfirm: (close: () => void) => void;
    };
    mockIsFocused = false;
    rerender();
    act(() => onConfirm(jest.fn()));
    mockIsFocused = true;
    rerender();
    mockIsFocused = false;
    rerender();
    act(() => jest.advanceTimersByTime(200));
    expect(mockPushModal).toHaveBeenCalledTimes(1);
  });

  it('allows a fresh check after cancelling the reminder', async () => {
    mockDetails.mockResolvedValue([destination]);
    const { press, rerender } = renderSelector();
    await press();
    mockIsFocused = false;
    rerender();
    mockIsFocused = true;
    rerender();
    await press();
    expect(mockPushModal.mock.calls.map(([, route]) => route)).toMatchObject([
      { screen: EModalSwapRoutes.TokenRiskReminder },
      { screen: EModalSwapRoutes.TokenRiskReminder },
    ]);
  });

  it('uses the resolved destination directly when already acknowledged', async () => {
    mockDetails.mockResolvedValue([destination]);
    mockConfirmed.mockResolvedValue(true);
    const { press } = renderSelector();
    await press();
    expect(swapParams().importToToken).toEqual(destination);
  });

  it('rejects other networks, contracts and decimals, and allows a retry', async () => {
    const safe = { ...request.payToken, price: '1' };
    mockDetails
      .mockResolvedValueOnce([
        { ...safe, networkId: 'evm--1' },
        { ...safe, contractAddress: '0xother' },
        { ...safe, decimals: 6 },
      ])
      .mockResolvedValueOnce([safe]);
    const { press } = renderSelector();
    await press();
    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockShowError).toHaveBeenCalledTimes(1);
    await press();
    expect(swapParams().importToToken).toEqual(safe);
  });

  it('stays on the selector if destination lookup or risk checking fails', async () => {
    mockDetails
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([destination]);
    mockConfirmed.mockRejectedValueOnce(new Error('unavailable'));
    const { press } = renderSelector();
    await press();
    await press();
    expect(mockPushModal).not.toHaveBeenCalled();
    expect(mockShowError).toHaveBeenCalledTimes(2);
  });

  it('ignores a pending lookup after leaving the selector', async () => {
    mockDetails.mockResolvedValue([destination]);
    const { result, unmount } = renderHook(() =>
      useReceiveStockTopUpSwap(twap, mockShowError),
    );
    await act(async () => {
      result.current.onPress();
      result.current.onPress();
      unmount();
    });
    expect(mockDetails).toHaveBeenCalledTimes(1);
    expect(mockPushModal).not.toHaveBeenCalled();
  });
});

it('closes itself once the swap is broadcast and it is back in front', async () => {
  const { result, rerender } = renderHook(() =>
    useReceiveStockTopUpSwap(request, mockShowError),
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
    useReceiveStockTopUpSwap(request, mockShowError),
  );
  act(() => result.current.onPress());
  mockIsFocused = false;
  rerender();
  mockIsFocused = true;
  rerender();
  expect(mockPopStack).not.toHaveBeenCalled();
});

// OK-70234: an Earn form opens Swap itself, and reports what it sent
it("closes once the opener's own swap is broadcast", () => {
  const { result, rerender } = renderHook(() =>
    useReceiveStockTopUpSwap(undefined, mockShowError),
  );
  mockIsFocused = false;
  rerender();
  act(() => result.current.onSwapBroadcast());
  expect(mockPopStack).not.toHaveBeenCalled();
  mockIsFocused = true;
  rerender();
  expect(mockPopStack).toHaveBeenCalledTimes(1);
});
