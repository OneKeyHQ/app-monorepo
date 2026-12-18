/** @jest-environment jsdom */
import type { PropsWithChildren, ReactElement } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  COMPOSABLE_COW_POLLER_ADDRESS,
  COW_VAULT_RELAYER_ADDRESS,
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
  type ISwapTwapEvmTx,
  type ISwapTwapLocalOrder,
  type ISwapTwapOrderFunding,
} from '@onekeyhq/shared/types/swap/twapTypes';
import { ESwapTxHistoryStatus } from '@onekeyhq/shared/types/swap/types';

import { resolveTwapEffectiveOrderState } from '../utils/twapDisplayUtils';

import TwapOrderDetailModal from './TwapOrderDetailModal';

const mockOrder: ISwapTwapLocalOrder = {
  id: 'order-1',
  networkId: 'evm--1',
  userAddress: '0x1234',
  accountId: 'account',
  twapSalt: 'salt',
  twapStaticInput: 'input',
  createdAt: 1_700_000_000_000,
  createTxId: '0xcreate',
  fromToken: {
    networkId: 'evm--1',
    symbol: 'USDT',
    decimals: 6,
    contractAddress: '0x01',
  },
  toToken: {
    networkId: 'evm--1',
    symbol: 'USDC',
    decimals: 6,
    contractAddress: '0x02',
  },
  fromTokenAmount: '3',
  numberOfParts: 6,
  timeBetweenParts: 3600,
};
let mockOffline = false;
let mockSnapshot: ISwapTwapLocalOrder;
let mockInitialOrder: ISwapTwapLocalOrder;
let mockInitialFunding: ISwapTwapOrderFunding | undefined;
let mockCurrency: { symbol: string; id: string };
type IFee = { common: { fee: string } };
const mockEstimate = jest.fn<Promise<IFee>, []>();
const mockBuildRemoveTx = jest.fn<Promise<ISwapTwapEvmTx>, []>();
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
let mockOtherOrders: ISwapTwapLocalOrder[] = [];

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
    Progress: ({ value, animated }: { value: number; animated?: boolean }) => (
      <progress max={100} value={value} data-animated={String(animated)} />
    ),
    Notice: ({
      title,
      description,
      action,
    }: {
      title: string;
      description: string;
      action?: {
        primary: string;
        onPrimaryPress?: () => void;
        isPrimaryDisabled?: boolean;
      };
    }) => (
      <div>
        <div>{title}</div>
        <div>{description}</div>
        <button
          type="button"
          disabled={action?.isPrimaryDisabled}
          onClick={action?.onPrimaryPress}
        >
          {action?.primary}
        </button>
      </div>
    ),
    Divider: () => null,
    useMedia: () => ({ gtMd: true }),
  };
});
jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({
    params: {
      orderId: mockInitialOrder.id,
      orderItem: mockInitialOrder,
      initialFunding: mockInitialFunding,
    },
  }),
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
jest.mock('@onekeyhq/kit/src/hooks/useHandleAppStateActive', () => ({
  useHandleAppStateActive: jest.fn(),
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
    fetchSwapTokenDetails: async () => [
      { ...mockOrder.fromToken, balanceParsed: '5' },
    ],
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
    buildTwapRemoveTx: () => mockBuildRemoveTx(),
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
    jest.useFakeTimers({ now: mockOrder.createdAt });
    jest.resetAllMocks();
    mockFocused.mockReturnValue(true);
    mockCurrency = { symbol: '$', id: 'usd' };
    mockInitialOrder = mockOrder;
    mockInitialFunding = undefined;
    mockSnapshot = mockOrder;
    mockOffline = false;
    mockOtherOrders = [];
    mockPrepareApproval.mockResolvedValue({ amount: '0' });
    mockBuildRemoveTx.mockResolvedValue({
      to: '0x02',
      data: '0x01',
      value: '0',
    });
    mockEstimate.mockResolvedValue({ common: { fee: '0.45' } });
  });

  afterEach(() => {
    jest.restoreAllMocks();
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
    // The confirmation dialog must build its own transaction before sending.
    expect(mockBuildRemoveTx).toHaveBeenCalledTimes(2);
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

  it('keeps the first part in progress and the next time stable on the first indexed response', async () => {
    const createdAt = new Date(2026, 11, 17, 17, 47).getTime();
    jest.setSystemTime(createdAt + 10_000);
    mockInitialOrder = { ...mockOrder, createdAt, numberOfParts: 2 };
    mockSnapshot = mockInitialOrder;
    const refresh = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    jest
      .spyOn(backgroundApiProxy.serviceSwap, 'refreshTwapOrders')
      .mockReturnValueOnce(refresh.promise);
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    const assertCurrentPart = () => {
      expect(
        screen.getAllByText(ETranslations.Limit_order_status_open),
      ).toHaveLength(2);
      expect(screen.getAllByText(ETranslations.global_pending)).toHaveLength(1);
      expect(screen.getByText(/^18:47 · /)).toBeTruthy();
    };
    assertCurrentPart();
    // The indexed schedule starts a few seconds later than the local draft.
    jest.setSystemTime(createdAt + 17_000);
    const state = resolveTwapEffectiveOrderState({
      ...mockInitialOrder,
      createdAt: createdAt + 12_000,
    });
    const parts = state.parts.map((part) => ({
      ...part,
      status: ESwapTwapPartStatus.PENDING,
    }));
    await act(async () => {
      refresh.resolve([
        { ...mockInitialOrder, lastState: { ...state, active: true, parts } },
      ]);
    });
    assertCurrentPart();
    expect(parts[0].status).toBe(ESwapTwapPartStatus.PENDING);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('shows a completed part while cancellation is pending', async () => {
    const state = resolveTwapEffectiveOrderState(mockOrder);
    mockSnapshot = {
      ...mockOrder,
      cancelTxId: '0xcancel',
      lastState: {
        ...state,
        filledParts: 1,
        parts: [
          { ...state.parts[0], status: 'success', executedBuyAmount: '420000' },
          ...state.parts.slice(1),
        ],
      },
    };
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(
      screen.getByText(ETranslations.Limit_order_status_filled),
    ).toBeTruthy();
    expect(screen.getByText('0.5 USDT → 0.42 USDC')).toBeTruthy();
    expect(screen.getAllByText(ETranslations.global_pending)).toHaveLength(5);
    expect(
      screen
        .getByTestId('swap-twap-detail-cancel-btn')
        .getAttribute('aria-busy'),
    ).toBe('true');
  });

  it('dates the rows at midnight even when an ended order no longer polls', async () => {
    jest.setSystemTime(new Date(2026, 11, 17, 23, 59, 59));
    const closed = {
      ...mockOrder,
      createdAt: new Date(2026, 11, 17, 10).getTime(),
    };
    const state = resolveTwapEffectiveOrderState(closed);
    mockInitialOrder = {
      ...closed,
      lastState: {
        ...state,
        status: ESwapTwapOrderStatus.EXPIRED,
        parts: state.parts.map((part) => ({ ...part, status: 'expired' })),
      },
    };
    mockSnapshot = mockInitialOrder;
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(screen.getByText(/ · 10:00$/)).toBeTruthy();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByText(/ · 12\/17 10:00$/)).toBeTruthy();
  });

  it('shows expired parts as skipped without changing the expired parent', async () => {
    const state = resolveTwapEffectiveOrderState(mockOrder);
    mockSnapshot = {
      ...mockOrder,
      lastState: {
        ...state,
        status: ESwapTwapOrderStatus.EXPIRED,
        parts: state.parts.map((part) => ({ ...part, status: 'expired' })),
      },
    };
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(
      screen.getByText(ETranslations.Limit_order_status_expired),
    ).toBeTruthy();
    expect(screen.getAllByText(ETranslations.label_skipped)).toHaveLength(6);
    expect(
      screen.getAllByText(ETranslations.swap_twap_skip_reason_not_filled__desc),
    ).toHaveLength(6);
    expect(screen.queryByText(ETranslations.global_pending)).toBeNull();
  });

  it('shows the list warning and progress before the first refresh and keeps the fee line in place', async () => {
    mockInitialOrder = {
      ...mockOrder,
      lastState: {
        ...resolveTwapEffectiveOrderState(mockOrder),
        filledParts: 3,
      },
    };
    mockSnapshot = mockInitialOrder;
    mockInitialFunding = { balance: '0', retainedAllowance: '0' };
    const fee = Promise.withResolvers<IFee>();
    mockEstimate.mockReturnValue(fee.promise);
    render(<TwapOrderDetailModal />);
    expect(
      screen.getByText(
        ETranslations.swap_twap_insufficient_balance_for_part__title,
      ),
    ).toBeTruthy();
    const progress = screen.getByRole('progressbar');
    expect(progress.getAttribute('value')).toBe('50');
    expect(progress.getAttribute('data-animated')).toBe('false');
    const caption = screen.getByText('—');
    await act(async () => fee.resolve({ common: { fee: '0.51' } }));
    expect(mockEstimate).toHaveBeenCalledTimes(1);
    expect(screen.getByText('$0.51')).toBe(caption);
    expect(
      screen.queryByText(
        ETranslations.swap_twap_insufficient_balance_for_part__title,
      ),
    ).toBeNull();
    expect(mockBuildRemoveTx).toHaveBeenCalledTimes(1);
  });

  it('keeps the list total through an empty cache until the wallet refresh confirms no other orders', async () => {
    mockInitialOrder = {
      ...mockOrder,
      lastState: resolveTwapEffectiveOrderState(mockOrder),
    };
    mockInitialFunding = { allowance: '0', retainedAllowance: '12' };
    const refresh = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    jest
      .spyOn(backgroundApiProxy.serviceSwap, 'getTwapOrders')
      .mockResolvedValueOnce([]);
    const refreshOrders = jest
      .spyOn(backgroundApiProxy.serviceSwap, 'refreshTwapOrders')
      .mockReturnValueOnce(refresh.promise);
    mockAllowance.mockResolvedValue({
      approveAmounted: '0',
      allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
    });

    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(refreshOrders).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/^15 USDT before /)).toBeTruthy();
    expect(
      screen.getByText(ETranslations.global_approve).hasAttribute('disabled'),
    ).toBe(true);

    await act(async () => refresh.resolve([mockInitialOrder]));
    expect(screen.getByText(/^3 USDT before /)).toBeTruthy();
    expect(
      screen.getByText(ETranslations.global_approve).hasAttribute('disabled'),
    ).toBe(false);
  });

  it('keeps a list allowance warning display-only until the detail check settles', async () => {
    mockInitialOrder = {
      ...mockOrder,
      lastState: resolveTwapEffectiveOrderState(mockOrder),
    };
    mockSnapshot = mockInitialOrder;
    mockInitialFunding = { allowance: '0', retainedAllowance: '12' };
    mockOtherOrders = [{ ...mockOrder, id: 'order-2', fromTokenAmount: '12' }];
    const allowance = Promise.withResolvers<{
      approveAmounted: string;
      allowanceTarget: string;
    }>();
    mockAllowance.mockReturnValue(allowance.promise);
    render(<TwapOrderDetailModal />);
    expect(
      screen.getByText(
        ETranslations.swap_twap_insufficient_allowance_for_part__title,
      ),
    ).toBeTruthy();
    expect(screen.getByText(/^15 USDT before /)).toBeTruthy();
    const approve = screen.getByText(ETranslations.global_approve);
    expect(approve.hasAttribute('disabled')).toBe(true);
    await act(async () =>
      allowance.resolve({
        approveAmounted: '0',
        allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
      }),
    );
    expect(approve.hasAttribute('disabled')).toBe(false);
    expect(screen.getByText(/^15 USDT before /)).toBeTruthy();
    mockSnapshot = {
      ...mockSnapshot,
      allowanceTarget: COW_VAULT_RELAYER_ADDRESS,
    };
    mockAllowance.mockRejectedValue(new Error('allowance unavailable'));
    await poll();
    expect(
      screen.queryByText(
        ETranslations.swap_twap_insufficient_allowance_for_part__title,
      ),
    ).toBeNull();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('shares the in-flight cancel preview across the initial refresh and polls', async () => {
    const build = Promise.withResolvers<ISwapTwapEvmTx>();
    mockBuildRemoveTx.mockReturnValue(build.promise);
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    await poll();
    expect(mockBuildRemoveTx).toHaveBeenCalledTimes(1);
    await act(async () => {
      build.resolve({ to: '0x02', data: '0x01', value: '0' });
    });
    expect(screen.getByText('$0.45')).toBeTruthy();
    expect(mockEstimate).toHaveBeenCalledTimes(1);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('does not retry a failed preview on every poll and starts fresh on reopen', async () => {
    mockBuildRemoveTx.mockRejectedValueOnce(new Error('unavailable'));
    const view = render(<TwapOrderDetailModal />);
    await poll();
    expect(mockBuildRemoveTx).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/^\$/)).toBeNull();
    expect(screen.getByText('—')).toBeTruthy();
    view.unmount();
    render(<TwapOrderDetailModal />);
    expect(await screen.findByText('$0.45')).toBeTruthy();
    expect(mockBuildRemoveTx).toHaveBeenCalledTimes(2);
  });

  it('keeps the caption mounted through a poll and replaces the fee when ready', async () => {
    render(<TwapOrderDetailModal />);
    const caption = await screen.findByText('$0.45');
    const refresh = Promise.withResolvers<IFee>();
    mockEstimate.mockReturnValue(refresh.promise);
    await poll();
    expect(mockEstimate).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('$0.45')).toBe(caption);
    await act(async () => {
      refresh.resolve({ common: { fee: '0.51' } });
    });
    expect(screen.getByText('$0.51')).toBe(caption);
    expect(mockBuildRemoveTx).toHaveBeenCalledTimes(1);
    mockSnapshot = { ...mockSnapshot, cancelTxId: '0x123' };
    await poll();
    expect(screen.queryByText('$0.51')).toBeNull();
    expect(
      screen
        .getByTestId('swap-twap-detail-cancel-btn')
        .getAttribute('aria-busy'),
    ).toBe('true');
    expect(mockBuildRemoveTx).toHaveBeenCalledTimes(1);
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
    const state = resolveTwapEffectiveOrderState(order);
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

  it('advances the allowance warning and countdown at the boundary even offline', async () => {
    await openUnapproved();
    expect(screen.getByText('3 USDT before 23:58')).toBeTruthy();

    mockOffline = true;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3 * 60_000);
    });
    expect(screen.getByText('3 USDT before 12/18 00:58')).toBeTruthy();
    expect(screen.getByText(/^00:58 · /)).toBeTruthy();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3 * 60_000);
    });
    expect(screen.getByText('3 USDT before 00:58')).toBeTruthy();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('distinguishes unconfirmed previous parts from future parts during an offline transition', async () => {
    await openUnapproved();
    mockOffline = true;
    jest.setSystemTime(mockSnapshot.createdAt + 3_600_000);
    await poll();
    expect(screen.getAllByText(ETranslations.global_confirming)).toHaveLength(
      1,
    );
    expect(
      screen.getAllByText(ETranslations.Limit_order_status_open),
    ).toHaveLength(2);
    expect(screen.getAllByText(ETranslations.global_pending)).toHaveLength(4);
    expect(screen.queryByText(ETranslations.label_skipped)).toBeNull();
    expect(
      screen.queryByText(ETranslations.Limit_order_status_filled),
    ).toBeNull();
    expect(mockSnapshot.lastState?.parts[0].status).toBe(
      ESwapTwapPartStatus.PENDING,
    );
  });

  it('labels the last top-up and keeps the part active without suggesting it is matching', async () => {
    jest
      .spyOn(backgroundApiProxy.serviceSwap, 'fetchSwapTokenDetails')
      .mockResolvedValue([{ ...mockOrder.fromToken, balanceParsed: '0.2' }]);
    await openUnapproved();
    jest.setSystemTime(mockSnapshot.createdAt + 5 * 3_600_000);
    await poll();
    expect(
      screen.getByText(`${ETranslations.global_top_up} · 0.3 USDT`),
    ).toBeTruthy();
    expect(
      screen.getByText(ETranslations.swap_twap_part_balance_too_low__desc),
    ).toBeTruthy();
    expect(
      screen.queryByText(ETranslations.swap_twap_part_waiting_for_match__desc),
    ).toBeNull();
    expect(
      screen.getAllByText(ETranslations.Limit_order_status_open),
    ).toHaveLength(2);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('keeps the exact allowance and approval action during the last window without a past deadline', async () => {
    mockOtherOrders = [{ ...mockOrder, id: 'order-2', fromTokenAmount: '12' }];
    await openUnapproved();
    const lastStart = mockSnapshot.createdAt + 5 * 3_600_000;
    jest.setSystemTime(lastStart + 1000);
    await poll();
    expect(
      screen.getByText(
        `${ETranslations.swap_twap_allowance_requested__title} · 15 USDT`,
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        `0.5 USDT · ${ETranslations.swap_page_provider_approve_usdt_dialog_title}`,
      ),
    ).toBeTruthy();
    expect(
      screen.getAllByText(ETranslations.Limit_order_status_open),
    ).toHaveLength(2);
    expect(screen.queryByText(ETranslations.global_pending)).toBeNull();
    expect(
      screen.queryByText(ETranslations.swap_twap_part_waiting_for_match__desc),
    ).toBeNull();
    expect(screen.queryByText(/USDT before/)).toBeNull();
    expect(
      screen.getByText(ETranslations.global_approve).hasAttribute('disabled'),
    ).toBe(false);
    expect(mockPrepareApproval).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('approves the total it shows when another open order shares the allowance', async () => {
    mockOtherOrders = [{ ...mockOrder, id: 'order-2', fromTokenAmount: '12' }];
    await openUnapproved();
    expect(screen.getByText('15 USDT before 23:58')).toBeTruthy();

    // The bounded local cache no longer contains the sibling order.
    mockOtherOrders = [];
    mockOffline = true;
    await poll();
    expect(screen.getByText('15 USDT before 23:58')).toBeTruthy();
    mockOffline = false;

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
    const placeholder = screen.getByText('—');
    mockEstimate.mockResolvedValue({ common: { fee: '0.45' } });
    await poll();
    const caption = screen.getByText('$0.45');
    expect(caption).toBe(placeholder);
    mockEstimate.mockRejectedValue(new Error('refresh unavailable'));
    await poll();
    expect(screen.queryByText('$0.45')).toBe(caption);
    mockSnapshot = { ...mockSnapshot, accountId: 'other' };
    await poll();
    expect(screen.queryByText('$0.45')).toBeNull();
    expect(mockBuildRemoveTx).toHaveBeenCalledTimes(2);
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
    expect(mockBuildRemoveTx).toHaveBeenCalledTimes(1);
  });
});
