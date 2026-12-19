/** @jest-environment jsdom */
import type { PropsWithChildren, ReactElement } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';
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
let mockAddress = mockOrder.userAddress;
let mockAccountNetwork = mockOrder.networkId;
let mockSelectedAccountId = 'account';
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
const mockAllowance = jest.fn<
  Promise<{ approveAmounted: string; allowanceTarget: string }>,
  []
>();
type ICloseInfo = { flag?: string };
const mockClose = jest.fn<void, [ICloseInfo?]>();
const mockPrepareApproval = jest.fn<Promise<{ amount: string }>, [unknown]>();
let mockOtherOrders: ISwapTwapLocalOrder[] = [];
let mockIncomingFunds:
  | {
      phase: 'pending' | 'arrived' | 'failed';
      totalAmount: string;
      arrivedKeys: string[];
    }
  | undefined;

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Page: Object.assign(Box, {
      Body: Box,
      Footer: ({
        children,
        onConfirmText,
      }: PropsWithChildren<{ onConfirmText?: string }>) => (
        <div>{children ?? onConfirmText}</div>
      ),
      Header: () => null,
    }),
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
    Icon: () => null,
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
        plannedAmount?: string;
        time?: string;
        current?: number;
      },
    ) => {
      if (id === ETranslations.swap_twap_insufficient_balance__desc) {
        return `${values?.plannedAmount} planned, ${values?.amount} short`;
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
jest.mock('../../components/SwapTxHistoryListCell', () => ({
  SwapTxHistoryAvatar: () => null,
}));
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
let mockNetworks: { networkId: string; supportTwap?: boolean }[] = [];
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapNetworksAtom: () => [mockNetworks],
}));
jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({
    address: mockAddress,
    accountInfo: {
      wallet: { id: 'wallet' },
      indexedAccount: { id: 'account' },
      account: {
        id: 'account',
        addressDetail: { address: mockAddress, networkId: mockAccountNetwork },
      },
    },
  }),
}));
const mockDepositEntry = jest.fn<() => void, [unknown]>();
jest.mock('../../hooks/useSwapDepositEntry', () => ({
  useSwapDepositEntryPress: (params: unknown) => mockDepositEntry(params),
}));
jest.mock('../../hooks/useSwapStockFundedNetworks', () => ({
  useSwapStockFundingAccount: () => ({
    accountKey: `wallet|${mockSelectedAccountId}|`,
    indexedAccountId: mockSelectedAccountId,
  }),
}));
jest.mock('../../hooks/useSwapStockTopUp', () => ({
  useSwapStockTopUpSourcePrewarm: () => undefined,
}));
jest.mock('../../components/SwapStockIncomingFunds', () => ({
  useSwapStockIncomingFunds: () => ({
    funds: mockIncomingFunds,
    onOpen: () => {},
  }),
  SwapStockIncomingFunds: ({ funds }: { funds: { totalAmount: string } }) => (
    <div>{`incoming ${funds.totalAmount}`}</div>
  ),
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
    mockAddress = mockOrder.userAddress;
    mockAccountNetwork = mockOrder.networkId;
    mockSelectedAccountId = 'account';
    mockOffline = false;
    mockOtherOrders = [];
    mockNetworks = [];
    mockIncomingFunds = undefined;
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
      expect(screen.getByText('0.000012 USDC')).toBeTruthy();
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
      expect(screen.getByText('0.000000000000000000001 USDC')).toBeTruthy();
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
        ETranslations.swap_page_toast_insufficient_balance_title,
      ),
    ).toBeTruthy();
    const progress = screen.getByRole('progressbar');
    expect(progress.getAttribute('value')).toBe('50');
    expect(progress.getAttribute('data-animated')).toBe('false');
    await act(async () => refresh.resolve([mockOrder]));
    expect(
      screen.queryByText(
        ETranslations.swap_page_toast_insufficient_balance_title,
      ),
    ).toBeNull();
  });

  it('does not offer a partial trade-again prefill on a disabled TWAP network', async () => {
    mockInitialOrder = {
      ...mockOrder,
      lastState: {
        ...confirmedSchedule(mockOrder),
        status: ESwapTwapOrderStatus.FILLED,
      },
    };
    mockSnapshot = mockInitialOrder;
    const view = render(<TwapOrderDetailModal />);
    await act(async () => {});
    expect(
      screen.queryByText(ETranslations.swap_button_trade_again),
    ).toBeNull();
    mockNetworks = [{ networkId: mockOrder.networkId }];
    view.rerender(<TwapOrderDetailModal />);
    expect(
      screen.queryByText(ETranslations.swap_button_trade_again),
    ).toBeNull();
    mockNetworks = [{ networkId: mockOrder.networkId, supportTwap: true }];
    view.rerender(<TwapOrderDetailModal />);
    expect(
      screen.getByText(ETranslations.swap_button_trade_again),
    ).toBeTruthy();
    mockNetworks = [{ networkId: mockOrder.networkId, supportTwap: false }];
    view.rerender(<TwapOrderDetailModal />);
    expect(
      screen.queryByText(ETranslations.swap_button_trade_again),
    ).toBeNull();
  });

  it('does not prefill a recovered order using unconfirmed or conflicting token decimals', async () => {
    mockInitialOrder = {
      ...mockOrder,
      accountId: undefined,
      fromToken: { ...mockOrder.fromToken, decimals: 3 },
      lastState: confirmedSchedule(mockOrder),
    };
    mockSnapshot = mockInitialOrder;
    mockInitialFunding = { balance: '0', retainedAllowance: '0' };
    render(<TwapOrderDetailModal />);
    expect(topUpRequest()?.fromAmount).toBeUndefined();
    await act(async () => {});
    expect(topUpRequest()?.fromAmount).toBeUndefined();
  });

  it('uses the list USD price before the detail request settles', async () => {
    mockInitialOrder = {
      ...mockOrder,
      fromToken: { ...mockOrder.fromToken, symbol: 'WETH' },
      lastState: confirmedSchedule(mockOrder),
    };
    mockSnapshot = mockInitialOrder;
    mockInitialFunding = {
      balance: '0.5',
      price: '2000',
      retainedAllowance: '0',
    };
    render(<TwapOrderDetailModal />);
    expect(topUpRequest()?.fromAmount).toBe('5100');
    await act(async () => {});
  });

  it('offers a swap into the sold token that never starts from what the order buys', async () => {
    openShortOrder();
    await act(async () => {});
    expect(mockDepositEntry.mock.lastCall?.[0]).toMatchObject({
      preserveAccountForNetwork: true,
    });
    expect(topUpRequest()).toEqual(
      expect.objectContaining({
        stockFunding: {
          twapTarget: {
            accountId: 'account',
            networkId: mockOrder.networkId,
            address: mockOrder.userAddress,
          },
          accountKey: 'wallet|account|',
          indexedAccountId: 'account',
        },
        payToken: mockOrder.fromToken,
        buyToken: mockOrder.toToken,
      }),
    );
  });

  it.each([
    ['pending', '1', '1.53'],
    ['pending', '2.5', undefined],
    ['failed', '2.5', '2.55'],
  ] as const)(
    'accounts for a %s transfer of %s only in the prefill',
    async (phase, totalAmount, expected) => {
      mockInitialOrder = {
        ...mockOrder,
        lastState: confirmedSchedule(mockOrder),
      };
      mockSnapshot = mockInitialOrder;
      mockInitialFunding = { balance: '0.5', retainedAllowance: '0' };
      mockIncomingFunds = { phase, totalAmount, arrivedKeys: [] };
      render(<TwapOrderDetailModal />);
      expect(screen.getByText('3 USDT planned, 2.5 USDT short')).toBeTruthy();
      expect(topUpRequest()).toBeDefined();
      expect(topUpRequest()?.fromAmount).toBe(expected);
      await act(async () => {});
    },
  );

  function topUpRequest() {
    const { getStockTopUp } = mockDepositEntry.mock.lastCall?.[0] as {
      getStockTopUp: () => IReceiveStockTopUpParams | undefined;
    };
    return getStockTopUp();
  }

  function openShortOrder() {
    mockInitialOrder = {
      ...mockOrder,
      lastState: confirmedSchedule(mockOrder),
    };
    mockSnapshot = mockInitialOrder;
    mockInitialFunding = { balance: '0.5', retainedAllowance: '0' };
    const balance = jest
      .spyOn(backgroundApiProxy.serviceSwap, 'fetchSwapTokenDetails')
      .mockResolvedValue([{ ...mockOrder.fromToken, balanceParsed: '0.5' }]);
    return { ...render(<TwapOrderDetailModal />), balance };
  }

  it('allows a top-up only when both the active address and the funding selection belong to the owner', async () => {
    const { rerender } = openShortOrder();
    await act(async () => {});
    const button = () => screen.getByTestId('swap-twap-detail-top-up-btn');
    expect(button().hasAttribute('disabled')).toBe(false);
    expect(topUpRequest()?.fromAmount).toBe('2.55');

    mockSelectedAccountId = 'other';
    rerender(<TwapOrderDetailModal />);
    expect(button().hasAttribute('disabled')).toBe(true);
    expect(topUpRequest()).toBeUndefined();

    mockSelectedAccountId = 'account';
    mockAccountNetwork = 'evm--10';
    rerender(<TwapOrderDetailModal />);
    expect(button().hasAttribute('disabled')).toBe(true);
    expect(topUpRequest()).toBeUndefined();

    mockAccountNetwork = mockOrder.networkId;
    mockAddress = '0x5678';
    rerender(<TwapOrderDetailModal />);
    await act(async () => {});
    expect(button().hasAttribute('disabled')).toBe(true);
    expect(topUpRequest()).toBeUndefined();

    mockAddress = mockOrder.userAddress;
    rerender(<TwapOrderDetailModal />);
    await act(async () => {});
    expect(button().hasAttribute('disabled')).toBe(false);
    expect(topUpRequest()?.fromAmount).toBe('2.55');
  });

  function fillFirstPart() {
    const state = confirmedSchedule(mockOrder);
    mockSnapshot = {
      ...mockSnapshot,
      lastState: {
        ...state,
        filledParts: 1,
        executedSellAmount: '500000',
        parts: state.parts.map((part, i) =>
          i === 0
            ? {
                ...part,
                status: ESwapTwapPartStatus.FILLED,
                executedSellAmount: '500000',
              }
            : part,
        ),
      },
    };
  }

  it.each([
    ['credit', 'fill', 'arrival'],
    ['credit', 'arrival', 'fill'],
    ['fill', 'credit', 'arrival'],
    ['fill', 'arrival', 'credit'],
    ['arrival', 'credit', 'fill'],
    ['arrival', 'fill', 'credit'],
  ])(
    'refreshes the shortfall but keeps unmatched arrivals blank after %s, %s, %s',
    async (first, second, third) => {
      mockIncomingFunds = {
        phase: 'pending',
        totalAmount: '0.25',
        arrivedKeys: [],
      };
      const { rerender, balance } = openShortOrder();
      await act(async () => {});
      expect(topUpRequest()?.fromAmount).toBe('2.3');
      let credited = false;
      let sold = false;
      let arrived = false;
      for (const event of [first, second, third]) {
        if (event === 'arrival') {
          arrived = true;
          mockIncomingFunds = {
            phase: 'arrived',
            totalAmount: '0.25',
            arrivedKeys: ['one'],
          };
          rerender(<TwapOrderDetailModal />);
          await act(async () => {});
          mockIncomingFunds = undefined;
          rerender(<TwapOrderDetailModal />);
        } else {
          if (event === 'fill') {
            sold = true;
            fillFirstPart();
          } else {
            credited = true;
          }
          const remaining = (sold ? 0 : 0.5) + (credited ? 0.25 : 0);
          balance.mockResolvedValue([
            { ...mockOrder.fromToken, balanceParsed: String(remaining) },
          ]);
          await poll();
        }
        if (arrived) {
          expect(
            screen.getByText(
              `3 USDT planned, ${credited ? '2.25' : '2.5'} USDT short`,
            ),
          ).toBeTruthy();
          expect(topUpRequest()).toBeDefined();
          expect(topUpRequest()?.fromAmount).toBeUndefined();
        }
      }
    },
  );

  it('does not count a fill as a bridge credit when the balance index lags', async () => {
    mockIncomingFunds = {
      phase: 'pending',
      totalAmount: '0.25',
      arrivedKeys: [],
    };
    const { rerender } = openShortOrder();
    await act(async () => {});
    fillFirstPart();
    mockIncomingFunds = {
      phase: 'arrived',
      totalAmount: '0.25',
      arrivedKeys: ['one'],
    };
    rerender(<TwapOrderDetailModal />);
    await act(async () => {});
    expect(topUpRequest()).toBeDefined();
    expect(topUpRequest()?.fromAmount).toBeUndefined();
  });

  it('keeps an unmatched arrival blank after dismissal and removes the warning once fully funded', async () => {
    mockIncomingFunds = {
      phase: 'pending',
      totalAmount: '2.5',
      arrivedKeys: [],
    };
    const { rerender, balance } = openShortOrder();
    await act(async () => {});
    expect(topUpRequest()?.fromAmount).toBeUndefined();

    const fresh = Promise.withResolvers<(typeof mockOrder.fromToken)[]>();
    balance.mockReturnValueOnce(fresh.promise);
    mockIncomingFunds = {
      phase: 'arrived',
      totalAmount: '2.5',
      arrivedKeys: ['one'],
    };
    rerender(<TwapOrderDetailModal />);
    await act(async () => {});
    expect(topUpRequest()?.fromAmount).toBeUndefined();
    mockIncomingFunds = undefined;
    rerender(<TwapOrderDetailModal />);
    expect(topUpRequest()?.fromAmount).toBeUndefined();

    await act(async () => {
      fresh.resolve([]);
    });
    expect(screen.getByText('3 USDT planned, 2.5 USDT short')).toBeTruthy();
    expect(topUpRequest()).toBeDefined();
    expect(topUpRequest()?.fromAmount).toBeUndefined();

    balance.mockResolvedValueOnce([
      { ...mockOrder.fromToken, balanceParsed: '0.500000' },
    ]);
    await poll();
    expect(topUpRequest()?.fromAmount).toBeUndefined();

    balance.mockResolvedValueOnce([
      { ...mockOrder.fromToken, balanceParsed: '2' },
    ]);
    await poll();
    expect(screen.getByText('3 USDT planned, 1 USDT short')).toBeTruthy();
    expect(topUpRequest()).toBeDefined();
    expect(topUpRequest()?.fromAmount).toBeUndefined();

    balance.mockResolvedValueOnce([
      { ...mockOrder.fromToken, balanceParsed: '3' },
    ]);
    await poll();
    expect(screen.queryByTestId('swap-twap-detail-top-up-btn')).toBeNull();
  });

  it.each([undefined, '', 'NaN', '-1', '0.0000001'])(
    'keeps the last balance through an invalid %s refresh and accepts zero',
    async (balanceParsed) => {
      const { balance } = openShortOrder();
      await act(async () => {});
      balance.mockResolvedValueOnce([
        { ...mockOrder.fromToken, balanceParsed },
      ]);
      await poll();
      expect(topUpRequest()?.fromAmount).toBe('2.55');

      balance.mockResolvedValueOnce([
        { ...mockOrder.fromToken, balanceParsed: '0' },
      ]);
      await poll();
      expect(topUpRequest()?.fromAmount).toBe('3.06');
    },
  );

  it('updates the warning and prefill at the exact end of the current part', async () => {
    jest.setSystemTime(mockOrder.createdAt + 3_600_000 - 2000);
    openShortOrder();
    await act(async () => {});
    expect(topUpRequest()?.fromAmount).toBe('2.55');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2000);
    });
    expect(topUpRequest()?.fromAmount).toBe('2.04');
    expect(screen.getByText('3 USDT planned, 2 USDT short')).toBeTruthy();
  });

  it('refreshes once per arrival and never releases two arrivals on a single credit', async () => {
    mockIncomingFunds = { phase: 'pending', totalAmount: '2', arrivedKeys: [] };
    const refresh = jest.spyOn(
      backgroundApiProxy.serviceSwap,
      'refreshTwapOrders',
    );
    const { rerender, balance } = openShortOrder();
    await act(async () => {});
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(topUpRequest()?.fromAmount).toBe('0.51');

    mockIncomingFunds = {
      phase: 'pending',
      totalAmount: '1',
      arrivedKeys: ['one'],
    };
    rerender(<TwapOrderDetailModal />);
    await act(async () => {});
    expect(topUpRequest()).toBeDefined();
    expect(topUpRequest()?.fromAmount).toBeUndefined();
    mockIncomingFunds = { ...mockIncomingFunds, arrivedKeys: ['one'] };
    rerender(<TwapOrderDetailModal />);
    await act(async () => {});
    expect(refresh).toHaveBeenCalledTimes(2);

    balance.mockResolvedValue([
      { ...mockOrder.fromToken, balanceParsed: '1.5' },
    ]);
    mockIncomingFunds = {
      phase: 'arrived',
      totalAmount: '2',
      arrivedKeys: ['one', 'two'],
    };
    rerender(<TwapOrderDetailModal />);
    await act(async () => {});
    expect(refresh).toHaveBeenCalledTimes(3);
    mockIncomingFunds = undefined;
    rerender(<TwapOrderDetailModal />);
    expect(screen.getByText('3 USDT planned, 1.5 USDT short')).toBeTruthy();
    const check = topUpRequest()?.twapArrivalCheck;
    expect(check).toMatchObject({
      orderId: mockOrder.id,
      arrivalKeys: ['one', 'two'],
    });
    expect(topUpRequest()?.fromAmount).toBeUndefined();
    act(() => check?.onVerified(8));
    expect(topUpRequest()?.twapArrivalCheck).toMatchObject({
      arrivalKeys: [],
      minBlock: 8,
    });
    mockIncomingFunds = {
      phase: 'arrived',
      totalAmount: '1',
      arrivedKeys: ['three'],
    };
    rerender(<TwapOrderDetailModal />);
    await act(async () => {});
    act(() => check?.onVerified(7));
    expect(topUpRequest()?.twapArrivalCheck).toMatchObject({
      arrivalKeys: ['three'],
      minBlock: 8,
    });
    act(() => topUpRequest()?.twapArrivalCheck?.onVerified(9));
    expect(topUpRequest()?.twapArrivalCheck).toMatchObject({
      arrivalKeys: [],
      minBlock: 9,
    });
  });

  it('keeps the full shortfall and top-up action visible until the balance refresh confirms it is covered', async () => {
    mockInitialOrder = {
      ...mockOrder,
      lastState: confirmedSchedule(mockOrder),
    };
    mockSnapshot = mockInitialOrder;
    mockInitialFunding = { balance: '0', retainedAllowance: '0' };
    const topUp = jest.fn();
    mockDepositEntry.mockReturnValue(topUp);
    const { rerender } = render(<TwapOrderDetailModal />);
    const button = screen.getByRole('button', {
      name: ETranslations.global_top_up,
    });
    expect(screen.queryByText('incoming 0.3')).toBeNull();

    mockIncomingFunds = {
      phase: 'pending',
      totalAmount: '0.3',
      arrivedKeys: [],
    };
    rerender(<TwapOrderDetailModal />);
    expect(screen.getByText('3 USDT planned, 3 USDT short')).toBeTruthy();
    expect(screen.getByText('incoming 0.3')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: ETranslations.global_top_up }),
    ).toBe(button);
    fireEvent.click(button);
    expect(topUp).toHaveBeenCalledTimes(1);

    await act(async () => {});
    expect(screen.queryByText('incoming 0.3')).toBeNull();
    expect(screen.queryByText(ETranslations.global_top_up)).toBeNull();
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
    mockIncomingFunds = {
      phase: 'pending',
      totalAmount: '0.3',
      arrivedKeys: [],
    };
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
    expect(screen.queryByText('incoming 0.3')).toBeNull();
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
