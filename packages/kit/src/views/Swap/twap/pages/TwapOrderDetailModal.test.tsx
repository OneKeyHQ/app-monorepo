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
let mockGtMd = true;
let mockOffline = false;
let mockSnapshot: ISwapTwapLocalOrder;
let mockInitialOrder: ISwapTwapLocalOrder;
let mockInitialFunding: ISwapTwapOrderFunding | undefined;
let mockCurrency: { symbol: string; id: string };
type IFee = { common: { fee: string } };
const mockEstimate = jest.fn<Promise<IFee>, []>();
const mockBuildRemoveTx = jest.fn<Promise<ISwapTwapEvmTx>, []>();
const mockPop = jest.fn();
const mockFocused = jest.fn<boolean, []>();
const mockSend = jest.fn<Promise<{ txid: string }>, [unknown]>();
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
    SizableText: ({
      children,
      numberOfLines,
    }: PropsWithChildren<{ numberOfLines?: number }>) => (
      <div data-lines={numberOfLines}>{children}</div>
    ),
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
    useMedia: () => ({ gtMd: mockGtMd }),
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
      values?: {
        fee?: string;
        amount?: string;
        time?: string;
        current?: number;
        count?: number;
        filled?: number;
        total?: number;
      },
    ) => {
      if (id === ETranslations.swap_twap_parts_filled__desc) {
        return `${values?.filled}/${values?.total} filled`;
      }
      if (id === ETranslations.swap_twap_parts_left_stay__desc) {
        return `${values?.count} left`;
      }
      if (id === ETranslations.swap_twap_part_progress__desc) {
        return `Part ${values?.current}`;
      }
      return (
        values?.fee ??
        (values?.time ? `${values.amount} before ${values.time}` : id)
      );
    },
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
  useRouteIsFocused: () => mockFocused(),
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
    prepareTwapOrderApproval: (params: unknown) => mockPrepareApproval(params),
    buildTwapRemoveTx: () => mockBuildRemoveTx(),
  },
  serviceSend: { prepareSendConfirmUnsignedTx: async () => ({}) },
  serviceGas: {
    buildEstimateFeeParams: async () => ({}),
    estimateFee: () => mockEstimate(),
  },
}));

function confirmedSchedule(
  order: ISwapTwapLocalOrder,
  startMs = order.createdAt,
) {
  const state = resolveTwapEffectiveOrderState(order);
  const t0 = Math.floor(startMs / 1000);
  return {
    ...state,
    t0,
    endTime: t0 + order.numberOfParts * order.timeBetweenParts,
    parts: state.parts.map((part, i) => ({
      ...part,
      status: ESwapTwapPartStatus.PENDING,
      validFrom: t0 + i * order.timeBetweenParts,
      validTo: t0 + (i + 1) * order.timeBetweenParts,
    })),
  };
}

async function poll() {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(15_000);
  });
}

describe('TWAP order details', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    // While the order runs: a part past its window is no longer warned about.
    jest.setSystemTime(mockOrder.createdAt + 60_000);
    jest.resetAllMocks();
    mockFocused.mockReturnValue(true);
    mockCurrency = { symbol: '$', id: 'usd' };
    mockInitialOrder = mockOrder;
    mockInitialFunding = undefined;
    mockSnapshot = mockOrder;
    mockGtMd = true;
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

  async function openCancel() {
    mockAllowance.mockResolvedValue({
      approveAmounted: '2.5',
      allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
    });
    mockSend.mockResolvedValue({ txid: '0xcancel' });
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

  it('sends only the cancellation and leaves the remaining allowance alone', async () => {
    const { cancel, confirm } = await openCancel();
    const submission = Promise.withResolvers<{ txid: string }>();
    mockSend.mockReturnValueOnce(submission.promise);
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(cancel.getAttribute('aria-busy')).toBe('false');
    expect(mockPop).not.toHaveBeenCalled();
    await act(async () => {
      submission.resolve({ txid: '0xcancel' });
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledWith({
      networkId: mockOrder.networkId,
      accountId: mockOrder.accountId,
      userAddress: mockOrder.userAddress,
      encodedTx: {
        from: mockOrder.userAddress,
        to: '0x02',
        data: '0x01',
        value: '0',
      },
    });
    expect(screen.queryByTestId('swap-twap-cancel-confirm-btn')).toBeNull();
    expect(mockSnapshot.cancelTxId).toBe('0xcancel');
    expect(mockPop).toHaveBeenCalledTimes(1);
  });

  it('keeps a failed cancellation open for another try', async () => {
    const { confirm } = await openCancel();
    mockSend.mockRejectedValueOnce(new Error('failed'));
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(mockSnapshot.cancelTxId).toBeUndefined();
    expect(mockClose).not.toHaveBeenCalled();
    expect(mockPop).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(mockSnapshot.cancelTxId).toBe('0xcancel');
    expect(mockPop).toHaveBeenCalledTimes(1);
  });

  it('does not pop another route after a late submission', async () => {
    const { confirm } = await openCancel();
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

  it('shows no network fee under the cancel button', async () => {
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    await poll();
    expect(screen.getByTestId('swap-twap-detail-cancel-btn')).toBeTruthy();
    expect(screen.queryByText('$0.45')).toBeNull();
    expect(mockEstimate).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'does not overstate the PEPE floor or change the average fill (gtMd: %s)',
    async (wide) => {
      mockGtMd = wide;
      const order = {
        ...mockOrder,
        fromToken: { ...mockOrder.fromToken, symbol: 'PEPE', decimals: 18 },
        fromTokenAmount: '60000000',
        priceProtectionPercent: 5,
      };
      const state = resolveTwapEffectiveOrderState(order);
      mockSnapshot = {
        ...order,
        lastState: {
          ...state,
          minPartLimit: '100080000',
          executedSellAmount: state.partSellAmount,
          executedBuyAmount: '120000000',
        },
      };
      mockInitialOrder = mockSnapshot;
      await act(async () => {
        render(<TwapOrderDetailModal />);
      });
      expect(screen.getByText(wide ? '5% · ≥ 0.00001' : '5%')).toBeTruthy();
      const fill = screen.getByText('1 PEPE = 0.000012 USDC');
      expect(fill.hasAttribute('data-lines')).toBe(false);
    },
  );

  it.each([true, false])(
    'shows an executed 1e-21 USDC price in either direction (sell: %s)',
    async (sell) => {
      const token = { ...mockOrder.fromToken, symbol: 'XYZ', decimals: 18 };
      const usdc = mockOrder.toToken;
      const atoms = `1${'0'.repeat(41)}`;
      mockSnapshot = {
        ...mockOrder,
        fromToken: sell ? token : usdc,
        toToken: sell ? usdc : token,
        lastState: {
          ...confirmedSchedule(mockOrder),
          executedSellAmount: sell ? atoms : '100000000',
          executedBuyAmount: sell ? '100000000' : atoms,
          minPartLimit: '1',
        },
      };
      await act(async () => {
        render(<TwapOrderDetailModal />);
      });
      expect(
        screen.getByText('1 XYZ = 0.000000000000000000001 USDC'),
      ).toBeTruthy();
    },
  );

  it('shows tiny received amounts from actual fills, not the buy limit', async () => {
    const state = confirmedSchedule(mockOrder);
    const received = '10000000000';
    mockSnapshot = {
      ...mockOrder,
      toToken: { ...mockOrder.toToken, decimals: 18, symbol: 'XYZ' },
      lastState: {
        ...state,
        executedSellAmount: '1000000',
        executedBuyAmount: received,
        filledParts: 2,
        parts: state.parts.map((part, i) =>
          i < 2
            ? {
                ...part,
                status: ESwapTwapPartStatus.FILLED,
                buyAmount: '1000000000000000000',
                executedSellAmount: state.partSellAmount,
                executedBuyAmount: i === 0 ? received : '',
              }
            : part,
        ),
      },
    };
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(screen.getByText('0.00000001 XYZ')).toBeTruthy();
    expect(screen.getByText('0.5 USDT → 0.00000001 XYZ')).toBeTruthy();
    expect(screen.queryByText('0.5 USDT → 1 XYZ')).toBeNull();
  });

  it('waits for the actual schedule after a long approval', async () => {
    jest.setSystemTime(mockOrder.createdAt + 3 * 3_600_000);
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(screen.getByText('Part 1')).toBeTruthy();
    expect(
      screen.getByText(ETranslations.swap_twap_avg_price__title)
        .nextElementSibling?.textContent,
    ).toBe('–');
    expect(screen.getByText('--')).toBeTruthy();
    expect(screen.getAllByText(/ · --$/)).toHaveLength(6);
    expect(
      screen.queryByText(ETranslations.swap_twap_part_waiting_for_match__desc),
    ).toBeNull();
    mockSnapshot = {
      ...mockOrder,
      lastState: confirmedSchedule(mockOrder, Date.now() - 3_600_000),
    };
    await poll();
    expect(screen.getByText('Part 2')).toBeTruthy();
    expect(screen.queryByText('--')).toBeNull();
    expect(screen.queryAllByText(/ · --$/)).toHaveLength(0);
    expect(
      screen.getByText(ETranslations.swap_twap_part_waiting_for_match__desc),
    ).toBeTruthy();
  });

  async function showEndedOrder(
    status: ESwapTwapOrderStatus,
    filledParts: number,
  ) {
    const state = confirmedSchedule(mockOrder);
    mockInitialOrder = {
      ...mockOrder,
      lastState: {
        ...state,
        status,
        active: false,
        filledParts,
        parts: state.parts.map((part, index) => ({
          ...part,
          status:
            index < filledParts
              ? ESwapTwapPartStatus.FILLED
              : ESwapTwapPartStatus.SKIPPED,
        })),
      },
    };
    mockSnapshot = mockInitialOrder;
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
  }

  it.each<[ESwapTwapOrderStatus, string]>([
    [
      ESwapTwapOrderStatus.CANCELLED,
      ETranslations.Limit_order_status_cancelled,
    ],
    [ESwapTwapOrderStatus.FILLED, ETranslations.Limit_order_status_filled],
  ])(
    'keeps the %s badge without a notice when every part filled',
    async (status, badge) => {
      await showEndedOrder(status, 6);
      expect(screen.getAllByText(badge).length).toBeGreaterThan(0);
      expect(screen.getByText('6/6 filled')).toBeTruthy();
      expect(screen.getByRole('progressbar').getAttribute('value')).toBe('100');
      expect(screen.queryByText(/left$/)).toBeNull();
      expect(
        screen.queryByText(ETranslations.swap_twap_parts_skipped__title),
      ).toBeNull();
      expect(
        screen.queryByText(ETranslations.limit_toast_order_cancelled),
      ).toBeNull();
    },
  );

  it.each<[ESwapTwapOrderStatus, number, string]>([
    [
      ESwapTwapOrderStatus.CANCELLED,
      2,
      ETranslations.limit_toast_order_cancelled,
    ],
    [
      ESwapTwapOrderStatus.CANCELLED,
      0,
      ETranslations.limit_toast_order_cancelled,
    ],
    [
      ESwapTwapOrderStatus.EXPIRED,
      0,
      ETranslations.swap_twap_no_parts_filled__title,
    ],
    [
      ESwapTwapOrderStatus.PARTIALLY_FILLED,
      5,
      ETranslations.swap_twap_parts_skipped__title,
    ],
  ])(
    'shows the actual remaining count for %s with %i filled',
    async (status, filledParts, title) => {
      await showEndedOrder(status, filledParts);
      expect(screen.getByText(title)).toBeTruthy();
      expect(screen.getByText(`${filledParts}/6 filled`)).toBeTruthy();
      expect(screen.getByText(`${6 - filledParts} left`)).toBeTruthy();
    },
  );

  it('shows the list warning and progress before the first refresh', async () => {
    mockInitialOrder = {
      ...mockOrder,
      lastState: {
        ...confirmedSchedule(mockOrder),
        filledParts: 3,
      },
    };
    mockSnapshot = mockInitialOrder;
    mockInitialFunding = { balance: '0', retainedAllowance: '0' };
    const refresh = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    jest
      .spyOn(backgroundApiProxy.serviceSwap, 'refreshTwapOrders')
      .mockReturnValueOnce(refresh.promise);
    render(<TwapOrderDetailModal />);
    expect(
      screen.getByText(
        ETranslations.swap_twap_insufficient_balance_for_part__title,
      ),
    ).toBeTruthy();
    const progress = screen.getByRole('progressbar');
    expect(progress.getAttribute('value')).toBe('50');
    expect(progress.getAttribute('data-animated')).toBe('false');
    await act(async () => refresh.resolve([mockOrder]));
    expect(
      screen.queryByText(
        ETranslations.swap_twap_insufficient_balance_for_part__title,
      ),
    ).toBeNull();
  });

  it('keeps the list total through an empty cache until the wallet refresh confirms no other orders', async () => {
    mockInitialOrder = {
      ...mockOrder,
      lastState: confirmedSchedule(mockOrder),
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
      lastState: confirmedSchedule(mockOrder),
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
    mockSnapshot = { ...order, lastState: confirmedSchedule(order) };
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
  }

  async function advance(ms: number) {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  }

  async function openOfflineBefore(
    hour: number,
    funding: ISwapTwapOrderFunding,
  ) {
    // Six hourly windows starting at noon. Mount two seconds before a boundary.
    const start = new Date(2026, 11, 17, 12).getTime();
    jest.setSystemTime(new Date(2026, 11, 17, hour).getTime() - 2000);
    mockOffline = true;
    mockSnapshot = {
      ...mockOrder,
      lastState: confirmedSchedule(mockOrder, start),
    };
    mockInitialOrder = mockSnapshot;
    mockInitialFunding = funding;
    const refresh = jest.spyOn(
      backgroundApiProxy.serviceSwap,
      'refreshTwapOrders',
    );
    const { rerender, unmount } = render(<TwapOrderDetailModal />);
    await advance(0);
    return { refresh, rerender, unmount };
  }

  it('starts a part on time without shifting the offline retry schedule', async () => {
    const { refresh, unmount } = await openOfflineBefore(12, {
      allowance: '0',
      retainedAllowance: '0',
    });
    await advance(1999);
    expect(screen.getByText('3 USDT before 12:00')).toBeTruthy();
    expect(
      screen.getByText(ETranslations.swap_twap_next_part_in__desc),
    ).toBeTruthy();
    await advance(1);
    expect(screen.getByText('3 USDT before 13:00')).toBeTruthy();
    expect(
      screen.getAllByText(ETranslations.device_auth_verifying_component_label),
    ).toHaveLength(2);
    await advance(12_999);
    expect(refresh).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(refresh).toHaveBeenCalledTimes(2);
    await advance(29_999);
    expect(refresh).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(refresh).toHaveBeenCalledTimes(3);
    unmount();
    // Flush zero-delay callbacks queued by the failed refresh.
    jest.advanceTimersByTime(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each([false, true])(
    'moves the balance warning and active row at the close (covered: %s)',
    async (covered) => {
      const { refresh, rerender } = await openOfflineBefore(13, {
        balance: '0',
        retainedAllowance: '0',
      });
      expect(screen.getByText('Part 1')).toBeTruthy();
      expect(screen.getByText('0.5 USDT before 13:00')).toBeTruthy();
      if (covered) {
        mockFocused.mockReturnValue(false);
        rerender(<TwapOrderDetailModal />);
      }
      await advance(2000);
      if (covered) {
        expect(screen.getByText('Part 1')).toBeTruthy();
        mockFocused.mockReturnValue(true);
        rerender(<TwapOrderDetailModal />);
      }
      expect(screen.getByText('Part 2')).toBeTruthy();
      expect(screen.getByText('0.5 USDT before 14:00')).toBeTruthy();
      expect(
        screen.getByText(/ · 13:00$/).parentElement?.nextElementSibling
          ?.textContent,
      ).toBe(ETranslations.device_auth_verifying_component_label);
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(mockSend).not.toHaveBeenCalled();
    },
  );

  it('clears the warning and countdown exactly at the last close without settling', async () => {
    const { refresh } = await openOfflineBefore(18, {
      allowance: '0',
      retainedAllowance: '0',
    });
    expect(screen.getByText('3 USDT before 18:00')).toBeTruthy();
    await advance(2000);
    expect(screen.queryByText(/ USDT before /)).toBeNull();
    expect(screen.queryByText(ETranslations.global_approve)).toBeNull();
    expect(
      screen.queryByText(ETranslations.device_auth_verifying_component_label),
    ).toBeNull();
    expect(screen.getByText('--')).toBeTruthy();
    expect(
      screen.getByText(ETranslations.Limit_order_status_open),
    ).toBeTruthy();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('gives a started part until its window closes, even offline', async () => {
    await openUnapproved();
    expect(screen.getByText('3 USDT before 23:58')).toBeTruthy();

    mockOffline = true;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(6 * 60_000);
    });
    // Part 1 runs from 23:58 to 00:58 the next day.
    expect(screen.getByText('3 USDT before 00:58')).toBeTruthy();
  });

  // The endpoint keeps a started part pending until it fills.
  it('shows the next part and its row as in progress once its window opens', async () => {
    await openUnapproved();
    const inProgress = ETranslations.device_auth_verifying_component_label;
    expect(screen.queryByText(inProgress)).toBeNull();
    expect(
      screen.getByText(ETranslations.swap_twap_next_part_in__desc),
    ).toBeTruthy();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(4 * 60_000);
    });
    expect(
      screen.queryByText(ETranslations.swap_twap_next_part_in__desc),
    ).toBeNull();
    expect(screen.getAllByText(inProgress)).toHaveLength(2);
    expect(
      screen.getByText(ETranslations.Limit_order_status_open),
    ).toBeTruthy();
  });

  it('does not call a part short of allowance one waiting for a match', async () => {
    await openUnapproved();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4 * 60_000);
    });
    expect(screen.getByText(/^3 USDT before .*00:58$/)).toBeTruthy();
    expect(
      screen.queryByText(ETranslations.swap_twap_part_waiting_for_match__desc),
    ).toBeNull();
  });

  it('moves on from a part whose window closed before its outcome arrived', async () => {
    await openUnapproved();

    mockOffline = true;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(64 * 60_000);
    });
    // 00:59: part 1 (23:58-00:58) is over, part 2 runs until 01:58. Only part
    // 2 and the next-part cell read as in progress.
    expect(
      screen.getAllByText(ETranslations.device_auth_verifying_component_label),
    ).toHaveLength(2);
    expect(screen.getByText('Part 2')).toBeTruthy();
    expect(screen.getByText(/ before 01:58$/)).toBeTruthy();
  });

  it('shows only the live window after an incomplete cached OPEN part', async () => {
    await openUnapproved();
    const state = resolveTwapEffectiveOrderState(mockSnapshot);
    mockSnapshot = {
      ...mockSnapshot,
      lastState: {
        ...state,
        parts: state.parts.map((part, i) =>
          i === 0
            ? { ...part, status: ESwapTwapPartStatus.OPEN, validTo: 0 }
            : part,
        ),
      },
    };
    jest.setSystemTime(new Date(2026, 11, 18, 0, 59));
    await poll();
    expect(screen.getByText('Part 2')).toBeTruthy();
    expect(
      screen.getAllByText(ETranslations.device_auth_verifying_component_label),
    ).toHaveLength(2);
    expect(screen.getByText('3 USDT before 01:58')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('0');
  });

  it('clears the countdown after the last window without settling the order', async () => {
    await openUnapproved();
    mockOffline = true;
    jest.setSystemTime(new Date(2026, 11, 18, 5, 58));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(screen.getByText('--')).toBeTruthy();
    expect(screen.getByText('Part 6')).toBeTruthy();
    expect(
      screen.queryByText(ETranslations.device_auth_verifying_component_label),
    ).toBeNull();
    expect(
      screen.getByText(ETranslations.Limit_order_status_open),
    ).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('0');
    expect(screen.getByTestId('swap-twap-detail-cancel-btn')).toBeTruthy();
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
        retainedAmount: '12',
        additionalSellAmount: '3',
      }),
    );
    expect(mockSend).not.toHaveBeenCalled();
    expect(screen.getByText('13 USDT before 23:58')).toBeTruthy();
  });
});
