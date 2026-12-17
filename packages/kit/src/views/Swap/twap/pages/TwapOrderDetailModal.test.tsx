/** @jest-environment jsdom */
import type { PropsWithChildren, ReactElement } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  COMPOSABLE_COW_POLLER_ADDRESS,
  COW_VAULT_RELAYER_ADDRESS,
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
      action,
    }: {
      title: string;
      action?: { isPrimaryDisabled?: boolean };
    }) => (
      <button type="button" disabled={action?.isPrimaryDisabled}>
        {title}
      </button>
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
    getTwapOrders: async () => [mockSnapshot],
    refreshTwapOrders: async () => {
      mockSnapshot = { ...mockSnapshot, lastStateUpdatedAt: Date.now() };
      return [mockSnapshot];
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
    prepareTwapOrderApproval: async () => ({ amount: '0' }),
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
    jest.useFakeTimers();
    jest.resetAllMocks();
    mockFocused.mockReturnValue(true);
    mockCurrency = { symbol: '$', id: 'usd' };
    mockInitialOrder = mockOrder;
    mockInitialFunding = undefined;
    mockSnapshot = mockOrder;
    mockBuildRemoveTx.mockResolvedValue({
      to: '0x02',
      data: '0x01',
      value: '0',
    });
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

  it('shows the list warning and progress before the first refresh and keeps the fee line in place', async () => {
    mockInitialOrder = {
      ...mockOrder,
      lastState: {
        ...resolveTwapEffectiveOrderState(mockOrder),
        filledParts: 3,
      },
    };
    mockSnapshot = mockInitialOrder;
    mockInitialFunding = { balance: '0' };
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

  it('keeps a list allowance warning display-only until the detail check settles', async () => {
    mockInitialOrder = {
      ...mockOrder,
      lastState: resolveTwapEffectiveOrderState(mockOrder),
    };
    mockSnapshot = mockInitialOrder;
    mockInitialFunding = { allowance: '0' };
    const allowance = Promise.withResolvers<{
      approveAmounted: string;
      allowanceTarget: string;
    }>();
    mockAllowance.mockReturnValue(allowance.promise);
    render(<TwapOrderDetailModal />);
    const warning = screen.getByText(
      ETranslations.swap_twap_insufficient_allowance_for_part__title,
    );
    expect(warning.hasAttribute('disabled')).toBe(true);
    await act(async () =>
      allowance.resolve({
        approveAmounted: '0',
        allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
      }),
    );
    expect(warning.hasAttribute('disabled')).toBe(false);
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
