/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { act, render, screen } from '@testing-library/react';

import TwapOrderDetailModal from './TwapOrderDetailModal';

const mockOrder = {
  id: 'order-1',
  networkId: 'evm--1',
  userAddress: '0x1234',
  accountId: 'account',
  twapSalt: 'salt',
  twapStaticInput: 'input',
  createdAt: 1_700_000_000_000,
  fromToken: { symbol: 'USDT', decimals: 6, contractAddress: '0x01' },
  toToken: { symbol: 'USDC', decimals: 6, contractAddress: '0x02' },
  fromTokenAmount: '3',
  numberOfParts: 6,
  timeBetweenParts: 3600,
};
let mockSnapshot: typeof mockOrder & {
  lastStateUpdatedAt?: number;
  cancelTxId?: string;
};
let mockCurrency: { symbol: string; id: string };
type IFee = { common: { fee: string } };
const mockEstimate = jest.fn<Promise<IFee>, []>();

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Page: Object.assign(Box, { Body: Box, Footer: Box, Header: () => null }),
    Button: Box,
    SizableText: Box,
    YStack: Box,
    XStack: Box,
    Badge: Box,
    Progress: () => null,
    Notice: () => null,
    Divider: () => null,
    useMedia: () => ({ gtMd: true }),
  };
});
jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({ params: { orderId: mockOrder.id, orderItem: mockOrder } }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: { fee?: string }) =>
      values?.fee ?? id,
  }),
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock('../../pages/SwapProviderMirror', () => ({
  SwapProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { swap: 'swap' },
  useSettingsPersistAtom: () => [{ currencyInfo: mockCurrency }],
}));
jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({}),
}));
jest.mock('../../hooks/useSwapDepositEntry', () => ({
  useSwapDepositEntryPress: () => undefined,
}));
jest.mock('../../utils/swapHistoryTradeAgain', () => ({}));
jest.mock('../dialogs/TwapCancelDialog', () => ({}));
jest.mock('../utils/twapDirectSendTx', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  getLocalNetworkInfo: () => undefined,
}));
jest.mock('@onekeyhq/shared/src/utils/feeUtils', () => ({
  calculateFeeForSend: ({ feeInfo }: { feeInfo: IFee }) => ({
    totalFiat: feeInfo.common.fee,
  }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceSwap: {
    getTwapOrders: async () => [mockSnapshot],
    refreshTwapOrders: async () => {
      mockSnapshot = { ...mockSnapshot, lastStateUpdatedAt: Date.now() };
      return [mockSnapshot];
    },
    fetchSwapTokenDetails: async () => [],
    fetchApproveAllowanceForDisplay: async () => undefined,
    buildTwapRemoveTx: async () => ({ to: '0x02', data: '0x01', value: '0' }),
  },
  serviceSend: { prepareSendConfirmUnsignedTx: async () => ({}) },
  serviceGas: {
    buildEstimateFeeParams: async () => ({}),
    estimateFee: () => mockEstimate(),
  },
}));

async function poll() {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(15_000);
  });
}

describe('TWAP detail cancellation fee', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockCurrency = { symbol: '$', id: 'usd' };
    mockSnapshot = mockOrder;
    mockEstimate.mockReset().mockResolvedValue({ common: { fee: '0.45' } });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('keeps the caption mounted through a poll and replaces the fee when ready', async () => {
    render(<TwapOrderDetailModal />);
    const caption = await screen.findByText('$0.45');
    const refresh = Promise.withResolvers<IFee>();
    mockEstimate.mockReturnValue(refresh.promise);
    await poll();
    expect(screen.queryByText('$0.45')).toBe(caption);
    await act(async () => {
      refresh.resolve({ common: { fee: '0.51' } });
    });
    expect(screen.getByText('$0.51')).toBe(caption);
    mockSnapshot = { ...mockSnapshot, cancelTxId: '0x123' };
    await poll();
    expect(screen.queryByText('$0.51')).toBeNull();
  });

  it('only retains a successful estimate for the same account', async () => {
    mockEstimate.mockRejectedValue(new Error('estimate unavailable'));
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(screen.queryByText(/^\$/)).toBeNull();
    mockEstimate.mockResolvedValue({ common: { fee: '0.45' } });
    await poll();
    const caption = screen.getByText('$0.45');
    mockEstimate.mockRejectedValue(new Error('refresh unavailable'));
    await poll();
    expect(screen.queryByText('$0.45')).toBe(caption);
    mockSnapshot = { ...mockSnapshot, accountId: 'other' };
    await poll();
    expect(screen.queryByText('$0.45')).toBeNull();
  });

  it('discards a late estimate when the fiat currency changes even with the same symbol', async () => {
    const { rerender } = render(<TwapOrderDetailModal />);
    await screen.findByText('$0.45');
    const old = Promise.withResolvers<IFee>();
    mockEstimate.mockReturnValue(old.promise);
    await poll();
    const current = Promise.withResolvers<IFee>();
    mockEstimate.mockReturnValue(current.promise);
    mockCurrency = { symbol: '$', id: 'cad' };
    rerender(<TwapOrderDetailModal />);
    expect(screen.queryByText('$0.45')).toBeNull();
    await act(async () => {
      current.resolve({ common: { fee: '0.62' } });
    });
    await act(async () => {
      old.resolve({ common: { fee: '0.49' } });
    });
    expect(screen.getByText('$0.62')).toBeTruthy();
    expect(screen.queryByText('$0.49')).toBeNull();
  });
});
