/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { resetStockFundingSourcesForTest } from '../utils/swapStockFundingSource';

import { useSwapStockFundingEntryPress } from './useSwapStockFundingEntry';

const mockPushModal = jest.fn();
const mockDiscover = jest.fn<Promise<ISwapToken | undefined>, [unknown]>();
let mockAccount: { accountKey: string; indexedAccountId?: string } = {
  accountKey: 'wallet|account',
  indexedAccountId: 'account',
};

jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      getStockFundingFromToken: (params: unknown) => mockDiscover(params),
    },
  },
}));
jest.mock('./useSwapStockFundedNetworks', () => ({
  useSwapStockFundingAccount: () => mockAccount,
}));

const payToken: ISwapToken = {
  symbol: 'USDC',
  networkId: 'evm--56',
  contractAddress: '0xusdc',
  decimals: 18,
};
const source: ISwapToken = {
  ...payToken,
  networkId: 'evm--1',
  contractAddress: '0xsource',
  balanceParsed: '500',
};
const onDeposit = jest.fn();
type IProps = Parameters<typeof useSwapStockFundingEntryPress>[0];
const baseProps: IProps = {
  enabled: true,
  active: true,
  payToken,
  amount: '100',
  balance: '40',
  onDeposit,
};
const renderEntry = (props: Partial<IProps> = {}) =>
  renderHook((next: IProps) => useSwapStockFundingEntryPress(next), {
    initialProps: { ...baseProps, ...props },
  });

beforeEach(() => {
  jest.clearAllMocks();
  resetStockFundingSourcesForTest();
  mockAccount = { accountKey: 'wallet|account', indexedAccountId: 'account' };
  mockDiscover.mockResolvedValue(source);
});

it('opens the funding swap prefilled with what the buy is short of', async () => {
  const { result } = renderEntry();
  await act(async () => result.current.onPress());
  expect(mockDiscover).toHaveBeenCalledWith({
    stockFunding: mockAccount,
    toToken: payToken,
  });
  expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.SwapModal, {
    screen: EModalSwapRoutes.SwapStockFunding,
    params: expect.objectContaining({
      stockFunding: mockAccount,
      importToToken: payToken,
      fromAmount: '60.6',
      closeModalAfterSwapBroadcast: true,
    }),
  });
  expect(onDeposit).not.toHaveBeenCalled();
});

it('opens the funding swap empty when no amount is typed', async () => {
  const { result } = renderEntry({ amount: '', balance: '0' });
  await act(async () => result.current.onPress());
  expect(mockPushModal.mock.calls[0][1].params).not.toHaveProperty(
    'fromAmount',
  );
});

it('uses the amount and balance as they are when pressed', async () => {
  const { result, rerender } = renderEntry({ amount: '', balance: '0' });
  rerender({ ...baseProps, amount: '50', balance: '0' });
  await act(async () => result.current.onPress());
  expect(mockPushModal.mock.calls[0][1].params.fromAmount).toBe('50.5');
});

it('falls back to the deposit entry without a cross-chain source', async () => {
  mockDiscover.mockResolvedValue(undefined);
  const { result } = renderEntry();
  await act(async () => result.current.onPress());
  expect(onDeposit).toHaveBeenCalledTimes(1);
  expect(mockPushModal).not.toHaveBeenCalled();
});

it('falls back to the deposit entry when the lookup fails', async () => {
  const { result } = renderEntry({ active: false });
  mockDiscover.mockRejectedValue(new Error('offline'));
  await act(async () => result.current.onPress());
  expect(onDeposit).toHaveBeenCalledTimes(1);
  expect(mockPushModal).not.toHaveBeenCalled();
});

it('shows the button loading while a first press waits, then gives up after ten seconds', async () => {
  jest.useFakeTimers();
  try {
    mockDiscover.mockReturnValue(new Promise(() => undefined));
    const { result } = renderEntry();
    expect(result.current.isResolving).toBe(false);
    act(() => result.current.onPress());
    expect(result.current.isResolving).toBe(true);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(9999);
    });
    expect(onDeposit).not.toHaveBeenCalled();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(result.current.isResolving).toBe(false);
    expect(onDeposit).toHaveBeenCalledTimes(1);
    expect(mockPushModal).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

it('opens the funding swap when a slow first lookup answers within the wait', async () => {
  jest.useFakeTimers();
  try {
    let finish: (token: ISwapToken | undefined) => void = () => undefined;
    mockDiscover.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { result } = renderEntry();
    act(() => result.current.onPress());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(6000);
    });
    expect(result.current.isResolving).toBe(true);
    await act(async () => finish(source));
    expect(result.current.isResolving).toBe(false);
    expect(mockPushModal).toHaveBeenCalledTimes(1);
    expect(onDeposit).not.toHaveBeenCalled();
    // The press shared the lookup the button had already started.
    expect(mockDiscover).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

it('answers a press at once from what it already knows, however long the page stayed open', async () => {
  jest.useFakeTimers();
  try {
    const { result } = renderEntry();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockDiscover).toHaveBeenCalledTimes(1);
    // The scan is asked for again while the button stays the top-up action.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(50_000);
    });
    expect(mockDiscover).toHaveBeenCalledTimes(2);

    // A cold, slow scan must not send the press to the deposit entry.
    mockDiscover.mockReturnValue(new Promise(() => undefined));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(75_000);
    });
    act(() => result.current.onPress());
    expect(result.current.isResolving).toBe(false);
    expect(mockPushModal).toHaveBeenCalledTimes(1);
    expect(onDeposit).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

it('keeps the last answer when a refresh fails, and follows a new one', async () => {
  jest.useFakeTimers();
  try {
    const { result } = renderEntry();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    mockDiscover.mockRejectedValue(new Error('offline'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(50_000);
    });
    act(() => result.current.onPress());
    expect(mockPushModal).toHaveBeenCalledTimes(1);

    // The funds on the other chain are gone.
    mockDiscover.mockResolvedValue(undefined);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(50_000);
    });
    act(() => result.current.onPress());
    expect(mockPushModal).toHaveBeenCalledTimes(1);
    expect(onDeposit).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

it('stops asking once the button is no longer the top-up action', async () => {
  jest.useFakeTimers();
  try {
    const { rerender } = renderEntry();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    rerender({ ...baseProps, active: false });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(200_000);
    });
    expect(mockDiscover).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

it.each([
  ['outside a stock buy', { enabled: false }],
  ['without a pay token', { payToken: undefined }],
])('is the plain deposit entry %s', async (_name, props) => {
  const { result } = renderEntry(props);
  await act(async () => result.current.onPress());
  expect(onDeposit).toHaveBeenCalledTimes(1);
  expect(mockDiscover).not.toHaveBeenCalled();
});

it('is the plain deposit entry without an account', async () => {
  mockAccount = { accountKey: '' };
  const { result } = renderEntry();
  await act(async () => result.current.onPress());
  expect(onDeposit).toHaveBeenCalledTimes(1);
  expect(mockDiscover).not.toHaveBeenCalled();
});

it('looks for a source ahead of the press only while the button is the top-up action', async () => {
  const { rerender } = renderEntry({ active: false });
  expect(mockDiscover).not.toHaveBeenCalled();
  await act(async () => rerender({ ...baseProps, active: true }));
  expect(mockDiscover).toHaveBeenCalledTimes(1);
});

it('drops a press whose pay token changed while the lookup ran', async () => {
  let finish: (token: ISwapToken | undefined) => void = () => undefined;
  mockDiscover.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { result, rerender } = renderEntry({ active: false });
  act(() => result.current.onPress());
  rerender({
    ...baseProps,
    active: false,
    payToken: { ...payToken, symbol: 'USDT', contractAddress: '0xusdt' },
  });
  await act(async () => finish(source));
  expect(mockPushModal).not.toHaveBeenCalled();
  expect(onDeposit).not.toHaveBeenCalled();
});

it('does nothing after the page is gone', async () => {
  let finish: (token: ISwapToken | undefined) => void = () => undefined;
  mockDiscover.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { result, unmount } = renderEntry({ active: false });
  act(() => result.current.onPress());
  unmount();
  await act(async () => finish(source));
  expect(mockPushModal).not.toHaveBeenCalled();
  expect(onDeposit).not.toHaveBeenCalled();
});
