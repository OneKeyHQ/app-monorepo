/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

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
  mockAccount = { accountKey: 'wallet|account', indexedAccountId: 'account' };
  mockDiscover.mockResolvedValue(source);
});

it('opens the funding swap prefilled with what the buy is short of', async () => {
  const { result } = renderEntry();
  await act(async () => result.current());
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
  await act(async () => result.current());
  expect(mockPushModal.mock.calls[0][1].params).not.toHaveProperty(
    'fromAmount',
  );
});

it('uses the amount and balance as they are when pressed', async () => {
  const { result, rerender } = renderEntry({ amount: '', balance: '0' });
  rerender({ ...baseProps, amount: '50', balance: '0' });
  await act(async () => result.current());
  expect(mockPushModal.mock.calls[0][1].params.fromAmount).toBe('50.5');
});

it('falls back to the deposit entry without a cross-chain source', async () => {
  mockDiscover.mockResolvedValue(undefined);
  const { result } = renderEntry();
  await act(async () => result.current());
  expect(onDeposit).toHaveBeenCalledTimes(1);
  expect(mockPushModal).not.toHaveBeenCalled();
});

it('falls back to the deposit entry when the lookup fails', async () => {
  const { result } = renderEntry({ active: false });
  mockDiscover.mockRejectedValue(new Error('offline'));
  await act(async () => result.current());
  expect(onDeposit).toHaveBeenCalledTimes(1);
  expect(mockPushModal).not.toHaveBeenCalled();
});

it('falls back to the deposit entry when the lookup takes over three seconds', async () => {
  jest.useFakeTimers();
  try {
    mockDiscover.mockReturnValue(new Promise(() => undefined));
    const { result } = renderEntry();
    act(() => result.current());
    // A second press while the first is still resolving does nothing.
    act(() => result.current());
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(onDeposit).toHaveBeenCalledTimes(1);
    expect(mockPushModal).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

it.each([
  ['outside a stock buy', { enabled: false }],
  ['without a pay token', { payToken: undefined }],
])('is the plain deposit entry %s', async (_name, props) => {
  const { result } = renderEntry(props);
  await act(async () => result.current());
  expect(onDeposit).toHaveBeenCalledTimes(1);
  expect(mockDiscover).not.toHaveBeenCalled();
});

it('is the plain deposit entry without an account', async () => {
  mockAccount = { accountKey: '' };
  const { result } = renderEntry();
  await act(async () => result.current());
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
  act(() => result.current());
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
  act(() => result.current());
  unmount();
  await act(async () => finish(source));
  expect(mockPushModal).not.toHaveBeenCalled();
  expect(onDeposit).not.toHaveBeenCalled();
});
