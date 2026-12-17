/** @jest-environment jsdom */
import type { PropsWithChildren, ReactElement } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  COMPOSABLE_COW_POLLER_ADDRESS,
  ESwapTwapPartStatus,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderState,
} from '@onekeyhq/shared/types/swap/twapTypes';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';

import { resolveTwapEffectiveOrderState } from '../utils/twapDisplayUtils';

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
  lastState?: ISwapTwapOrderState;
};
let mockOffline = false;
let mockCurrency: { symbol: string; id: string };
type IFee = { common: { fee: string } };
const mockEstimate = jest.fn<Promise<IFee>, []>();
const mockPop = jest.fn();
const mockFocused = jest.fn();
const mockSend = jest.fn<Promise<{ txid: string }>, [unknown]>();
const mockReceipt = jest.fn<Promise<{ state: ESwapTxHistoryStatus }>, []>();
const mockAllowance = jest.fn<
  Promise<{ approveAmounted: string; allowanceTarget: string }>,
  []
>();
type ICloseInfo = { flag?: string };
const mockClose = jest.fn<void, [ICloseInfo?]>();
const mockPrepareApproval = jest.fn<Promise<{ amount: string }>, [unknown]>();
let mockOtherOrders: (typeof mockOrder)[] = [];

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Page: Object.assign(Box, { Body: Box, Footer: Box, Header: () => null }),
    Dialog: {
      show: ({
        renderContent,
        onClose,
      }: {
        renderContent: ReactElement;
        onClose?: (extra?: ICloseInfo) => void;
      }) => {
        const { unmount } = render(renderContent);
        mockClose.mockImplementation((extra?: ICloseInfo) => {
          unmount();
          onClose?.(extra);
        });
        return { close: mockClose };
      },
    },
    Button: ({
      children,
      testID,
      loading,
      disabled,
      onPress,
    }: PropsWithChildren<{
      testID: string;
      loading: boolean;
      disabled: boolean;
      onPress: () => void;
    }>) => (
      <button
        type="button"
        data-testid={testID}
        aria-busy={loading}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    Toast: { success: jest.fn(), error: jest.fn() },
    Image: Object.assign(() => null, { Fallback: Box }),
    Skeleton: () => null,
    NumberSizeableText: Box,
    SizableText: Box,
    YStack: Box,
    XStack: Box,
    Badge: Box,
    Progress: () => null,
    Notice: ({
      description,
      action,
    }: {
      description: string;
      action?: { primary: string; onPrimaryPress?: () => void };
    }) => (
      <div>
        <div>{description}</div>
        <button type="button" onClick={action?.onPrimaryPress}>
          {action?.primary}
        </button>
      </div>
    ),
    Divider: () => null,
    useMedia: () => ({ gtMd: true }),
  };
});
jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({ params: { orderId: mockOrder.id, orderItem: mockOrder } }),
  useNavigation: () => ({ isFocused: mockFocused }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: (
      { id }: { id: string },
      values?: { fee?: string; amount?: string; time?: string },
    ) =>
      values?.fee ??
      (values?.time ? `${values.amount} before ${values.time}` : id),
    formatNumber: (value: number) => String(value),
  }),
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock('../../pages/SwapProviderMirror', () => ({
  SwapProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pop: mockPop,
}));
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
jest.mock('../../components/PreSwapInfoItem', () => () => null);
jest.mock('../../components/PreSwapStep', () => () => null);
jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  isHwAccount: () => false,
}));
jest.mock('../utils/twapDirectSendTx', () => ({
  sendTwapDirectTransaction: (params: unknown) => mockSend(params),
  isTwapUserCancelledError: () => false,
  getSafeTwapErrorToastTitle: () => 'Failed',
}));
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
    getTwapOrders: async () => [mockSnapshot, ...mockOtherOrders],
    refreshTwapOrders: async () => {
      if (mockOffline) throw new OneKeyLocalError('offline');
      mockSnapshot = { ...mockSnapshot, lastStateUpdatedAt: Date.now() };
      return [mockSnapshot, ...mockOtherOrders];
    },
    fetchSwapTokenDetails: async () => [],
    fetchApproveAllowanceForDisplay: () => mockAllowance(),
    computeTwapRequiredAllowance: async () => ({
      retainedAmount: '0',
      spender: COMPOSABLE_COW_POLLER_ADDRESS,
    }),
    markTwapOrderCancelSent: async ({ cancelTxId }: { cancelTxId: string }) => {
      mockSnapshot = { ...mockSnapshot, cancelTxId };
      return mockSnapshot;
    },
    fetchTxState: () => mockReceipt(),
    prepareTwapOrderApproval: (params: unknown) => mockPrepareApproval(params),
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

describe('TWAP order details', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetAllMocks();
    mockFocused.mockReturnValue(true);
    mockCurrency = { symbol: '$', id: 'usd' };
    mockSnapshot = mockOrder;
    mockOffline = false;
    mockOtherOrders = [];
    mockPrepareApproval.mockResolvedValue({ amount: '0' });
    mockEstimate.mockResolvedValue({ common: { fee: '0.45' } });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  async function openCancel(allowance = '2.5') {
    mockAllowance.mockResolvedValue({
      approveAmounted: allowance,
      allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
    });
    mockSend.mockResolvedValue({ txid: '0xcancel' });
    mockReceipt.mockResolvedValue({ state: ESwapTxHistoryStatus.SUCCESS });
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    const cancel = screen.getByTestId('swap-twap-detail-cancel-btn');
    await act(async () => {
      fireEvent.click(cancel);
    });
    return {
      cancel,
      confirm: screen.getByTestId('swap-twap-cancel-confirm-btn'),
    };
  }

  it('returns from details after revoke submission even while the order is still pending', async () => {
    const { cancel, confirm } = await openCancel();
    const revoke = Promise.withResolvers<{ txid: string }>();
    mockSend
      .mockResolvedValueOnce({ txid: '0xcancel' })
      .mockReturnValueOnce(revoke.promise);
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(mockSend).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ approveInfo: { amount: '0' } }),
    );
    expect(cancel.getAttribute('aria-busy')).toBe('true');
    expect(mockPop).not.toHaveBeenCalled();
    expect(mockClose).not.toHaveBeenCalled();
    await act(async () => {
      revoke.resolve({ txid: '0xrevoke' });
    });
    expect(screen.queryByTestId('swap-twap-cancel-confirm-btn')).toBeNull();
    expect(mockSnapshot.cancelTxId).toBe('0xcancel');
    expect(mockPop).toHaveBeenCalledTimes(1);
  });

  it('returns after sending a cancellation that needs no revoke', async () => {
    const { confirm } = await openCancel('0');
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockReceipt).not.toHaveBeenCalled();
    expect(mockPop).toHaveBeenCalledTimes(1);
  });

  it('keeps details open on receipt timeout without sending a revoke', async () => {
    const { confirm } = await openCancel();
    mockReceipt.mockResolvedValue({ state: ESwapTxHistoryStatus.PENDING });
    await act(async () => {
      fireEvent.click(confirm);
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(mockPop).not.toHaveBeenCalled();
  });

  it('keeps a failed revoke retryable without broadcasting the cancellation twice', async () => {
    const { confirm } = await openCancel();
    mockSend
      .mockResolvedValueOnce({ txid: '0xcancel' })
      .mockRejectedValueOnce(new Error('failed'));
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(mockClose).not.toHaveBeenCalled();
    expect(mockPop).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(mockSend).toHaveBeenCalledTimes(3);
    expect(mockSend).toHaveBeenLastCalledWith(
      expect.objectContaining({ approveInfo: { amount: '0' } }),
    );
    expect(mockPop).toHaveBeenCalledTimes(1);
  });

  it('does not pop another route after a late submission', async () => {
    const { confirm } = await openCancel('0');
    const submission = Promise.withResolvers<{ txid: string }>();
    mockSend.mockReturnValueOnce(submission.promise);
    await act(async () => {
      fireEvent.click(confirm);
    });
    mockFocused.mockReturnValue(false);
    await act(async () => {
      submission.resolve({ txid: '0xcancel' });
    });
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(mockPop).not.toHaveBeenCalled();
  });

  it('keeps details open when the dialog is dismissed', async () => {
    await openCancel();
    act(() => {
      mockClose();
    });
    expect(mockPop).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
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

  async function openUnapproved() {
    jest.setSystemTime(new Date(2026, 11, 17, 23, 55));
    mockAllowance.mockResolvedValue({
      approveAmounted: '0',
      allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
    });
    const order = {
      ...mockOrder,
      createdAt: new Date(2026, 11, 17, 23, 58).getTime(),
    };
    const state = resolveTwapEffectiveOrderState(
      order as unknown as ISwapTwapLocalOrder,
    );
    mockSnapshot = {
      ...order,
      lastState: {
        ...state,
        parts: state.parts.map((part) => ({
          ...part,
          status: ESwapTwapPartStatus.PENDING,
        })),
      },
    };
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
  }

  it('dates the funding warning once its part is no longer today, even offline', async () => {
    await openUnapproved();
    expect(screen.getByText('3 USDT before 23:58')).toBeTruthy();

    mockOffline = true;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(6 * 60_000);
    });
    expect(screen.getByText('3 USDT before 12/17 23:58')).toBeTruthy();
  });

  it('approves the total it shows when another open order shares the allowance', async () => {
    mockOtherOrders = [{ ...mockOrder, id: 'order-2', fromTokenAmount: '12' }];
    await openUnapproved();
    expect(screen.getByText('15 USDT before 23:58')).toBeTruthy();

    // The other order sold a part in the meantime: ask for the new total first.
    mockPrepareApproval.mockRejectedValue(new Error('changed'));
    mockOtherOrders = [{ ...mockOrder, id: 'order-2', fromTokenAmount: '10' }];
    await act(async () => {
      fireEvent.click(screen.getByText('global.approve'));
    });
    expect(mockPrepareApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedToken: mockOrder.fromToken.contractAddress,
        action: {
          type: 'approve',
          retainedAmount: '12',
          additionalSellAmount: '3',
        },
      }),
    );
    expect(mockSend).not.toHaveBeenCalled();
    expect(screen.getByText('13 USDT before 23:58')).toBeTruthy();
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
