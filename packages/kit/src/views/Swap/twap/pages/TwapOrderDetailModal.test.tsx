/** @jest-environment jsdom */
import type { PropsWithChildren, ReactElement } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';
import axios from 'axios';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import { openUrlExternal } from '@onekeyhq/shared/src/utils/openUrlUtils';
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

const mockUserRejection = { code: 4001 };
const mockCancelTxId = `0x${'a'.repeat(64)}`;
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
let mockAddress = mockOrder.userAddress;
let mockAccountNetwork = mockOrder.networkId;
let mockSelectedAccountId = 'account';
let mockOffline = false;
let mockSmallScreen = false;
let mockSnapshot: ISwapTwapLocalOrder;
let mockInitialOrder: ISwapTwapLocalOrder;
let mockInitialFunding: ISwapTwapOrderFunding | undefined;
let mockCurrency: { symbol: string; id: string };
const estimate = (gasPrice: string) => ({
  common: {
    feeDecimals: 9,
    feeSymbol: 'Gwei',
    nativeDecimals: 18,
    nativeSymbol: 'ETH',
    nativeTokenPrice: 2000,
  },
  gas: [{ gasPrice, gasLimit: '100000' }],
});
const mockEstimate = jest.fn<Promise<ReturnType<typeof estimate>>, []>();
const mockBuildRemoveTx = jest.fn<Promise<ISwapTwapEvmTx>, []>();
const mockPop = jest.fn();
const mockViewHistory = jest.fn();
const mockSetListOrders = jest.fn<
  void,
  [(rows: ISwapTwapLocalOrder[]) => ISwapTwapLocalOrder[]]
>();
const mockTradeAgain = jest.fn();
const mockFocused = jest.fn();
const mockSend = jest.fn<Promise<{ txid: string }>, [unknown]>();
const mockAllowance = jest.fn<
  Promise<{ approveAmounted: string; allowanceTarget: string }>,
  []
>();
const mockClose = jest.fn<Promise<void>, []>();
const mockPrepareApproval = jest.fn<Promise<{ amount: string }>, [unknown]>();
let mockOtherOrders: ISwapTwapLocalOrder[] = [];
let mockIncomingFunds:
  | {
      phase: 'pending' | 'arrived' | 'failed';
      totalAmount: string;
      arrivedKeys: string[];
    }
  | undefined;

let mockWindowHeight = 800;
jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  useWindowDimensions: () => ({ width: 1200, height: mockWindowHeight }),
}));

jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  showIntercom: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    useMedia: () => ({ sm: mockSmallScreen }),
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    Dialog: {
      ScrollView: ({
        children,
        testID,
        maxHeight,
      }: PropsWithChildren<{ testID?: string; maxHeight?: number }>) => (
        <div
          data-testid={testID}
          data-max-height={maxHeight !== undefined ? String(maxHeight) : ''}
        >
          {children}
        </div>
      ),
    },
    Page: Object.assign(Box, {
      Body: Box,
      Footer: ({
        children,
        onCancel,
        onCancelText,
        onConfirm,
        onConfirmText,
      }: PropsWithChildren<{
        onCancel?: () => void;
        onCancelText?: string;
        onConfirm?: () => void;
        onConfirmText?: string;
      }>) => (
        <div>
          {children}
          {onCancel ? (
            <button type="button" onClick={onCancel}>
              {onCancelText}
            </button>
          ) : null}
          {onConfirm ? (
            <button type="button" onClick={onConfirm}>
              {onConfirmText}
            </button>
          ) : null}
        </div>
      ),
      Header: () => null,
    }),
    DialogContainer: ({
      open,
      renderContent,
      onClose,
    }: {
      open: boolean;
      renderContent: ReactElement;
      onClose: () => Promise<void>;
    }) => {
      mockClose.mockImplementation(onClose);
      return open ? renderContent : null;
    },
    Spinner: () => null,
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
    LottieView: () => null,
    Icon: () => null,
    IconButton: ({
      'aria-label': label,
      onPress,
      hotKey,
    }: {
      'aria-label': string;
      onPress: () => void;
      hotKey?: boolean;
    }) => (
      <button
        type="button"
        aria-label={label}
        data-hot-key={hotKey}
        onClick={onPress}
      />
    ),
    ButtonFrame: ({
      children,
      onPress,
    }: PropsWithChildren<{ onPress: () => void }>) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
    Popover: {
      Tooltip: function MockTooltip({
        title,
        renderContent,
        triggerProps,
      }: {
        title: string;
        renderContent: ReactElement;
        triggerProps?: { hotKey?: boolean };
      }) {
        const { useState } =
          jest.requireActual<typeof import('react')>('react');
        const [open, setOpen] = useState(false);
        return (
          <>
            <button
              type="button"
              aria-label={title}
              data-hot-key={triggerProps?.hotKey}
              onClick={() => setOpen(!open)}
            />
            {open ? renderContent : null}
          </>
        );
      },
    },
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
  };
});
jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({
    params: {
      orderId: mockInitialOrder.id,
      orderItem: mockInitialOrder,
      initialFunding: mockInitialFunding,
      onTradeAgain: mockTradeAgain,
      onViewHistory: mockViewHistory,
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
        count?: number;
        sold?: string;
        total?: string;
      },
    ) => {
      if (id === ETranslations.swap_twap_parts_left__desc) {
        return `${values?.count} parts left`;
      }
      if (id === ETranslations.swap_twap_parts_left_stay__desc) {
        return `${values?.count} unsold parts`;
      }
      if (id === ETranslations.swap_twap_history_sold_none__desc) {
        return `Sold ${values?.sold} of ${values?.total}`;
      }
      if (id === ETranslations.swap_twap_planned_sell__desc) {
        return `Planned sale: ${values?.amount}`;
      }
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
jest.mock('../../components/SwapTxHistoryAvatar', () => ({
  SwapTxHistoryAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pop: mockPop,
  popStack: jest.fn(),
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
  useSwapTwapOrdersAtom: () => [[], mockSetListOrders],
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
jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  isHwAccount: () => false,
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  getLocalNetworkInfo: () => undefined,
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
    prepareTwapOrderApproval: (params: unknown) => mockPrepareApproval(params),
    buildTwapRemoveTx: () => mockBuildRemoveTx(),
  },
  serviceSend: {
    prepareSendConfirmUnsignedTx: async ({
      encodedTx,
    }: {
      encodedTx: unknown;
    }) => ({ encodedTx }),
    updateUnsignedTx: async ({ unsignedTx }: { unsignedTx: unknown }) =>
      unsignedTx,
    precheckUnsignedTxs: async () => {},
    signAndSendTransaction: async (params: { twapCancelOrderId?: string }) => {
      const signed = await mockSend(params);
      if (params.twapCancelOrderId === mockSnapshot.id) {
        mockSnapshot = {
          ...mockSnapshot,
          cancelTxId: signed.txid || 'unverified',
        };
      }
      return signed;
    },
    buildDecodedTx: async () => ({}),
  },
  serviceHistory: { saveSendConfirmHistoryTxs: async () => {} },
  serviceTransaction: { verifyTransaction: async () => {} },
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
    mockAddress = mockOrder.userAddress;
    mockAccountNetwork = mockOrder.networkId;
    mockSelectedAccountId = 'account';
    mockOffline = false;
    mockSmallScreen = false;
    mockOtherOrders = [];
    mockNetworks = [];
    mockIncomingFunds = undefined;
    mockPrepareApproval.mockResolvedValue({ amount: '0' });
    mockBuildRemoveTx.mockResolvedValue({
      to: '0x02',
      data: '0x01',
      value: '0',
    });
    mockEstimate.mockResolvedValue(estimate('2.25'));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('keeps querying the opened order owner when the remote row disappears', async () => {
    mockAddress = `4${'a'.repeat(94)}`;
    jest
      .spyOn(backgroundApiProxy.serviceSwap, 'getTwapOrders')
      .mockResolvedValue([]);
    const refresh = jest
      .spyOn(backgroundApiProxy.serviceSwap, 'refreshTwapOrders')
      .mockResolvedValue([]);
    render(<TwapOrderDetailModal />);
    await act(async () => {});
    await poll();
    // A failed create is removed by the service. Do not synthesize an open order.
    expect(screen.queryByText(ETranslations.swap_twap_parts__title)).toBeNull();
    expect(screen.getByTestId('swap-twap-detail-retry-btn')).toBeTruthy();
    expect(refresh.mock.calls).toEqual([
      [{ userAddress: mockOrder.userAddress }],
      [{ userAddress: mockOrder.userAddress }],
    ]);
  });

  async function openCancel() {
    mockAllowance.mockResolvedValue({
      approveAmounted: '2.5',
      allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
    });
    mockSend.mockResolvedValue({ txid: mockCancelTxId });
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

  const cowEvent = {
    eventId: '1'.repeat(75),
    chainId: 1,
    hash: `0x${'b'.repeat(64)}`,
    txHash: `0x${'a'.repeat(64)}`,
  };
  const orderUid = `0x${'ab'.repeat(56)}`;
  const childLink = {
    orderUid,
    orderSupportUrl: `https://explorer.cow.fi/orders/${orderUid}`,
  };
  const explorerButton = () =>
    screen.getByRole('button', {
      name: ETranslations.global_view_in_blockchain_explorer,
    });

  it.each([ESwapTwapOrderStatus.OPEN, ESwapTwapOrderStatus.PARTIALLY_FILLED])(
    'shows executed amounts in the header and a reversible average below progress for %s orders',
    async (status) => {
      const lookup = jest.spyOn(axios, 'post');
      const isOpen = status === ESwapTwapOrderStatus.OPEN;
      const order = {
        ...mockOrder,
        createTxId: cowEvent.txHash,
        cowTwapHash: cowEvent.hash,
        twapSupportUrl: `https://explorer.cow.fi/twap/${cowEvent.eventId}`,
        fromToken: { ...mockOrder.fromToken, symbol: 'WETH', decimals: 18 },
        fromTokenAmount: '0.004',
        numberOfParts: 2,
        priceProtectionPercent: 5,
      };
      const state = confirmedSchedule(order);
      mockSnapshot = {
        ...order,
        lastState: {
          ...state,
          status,
          filledParts: 1,
          minPartLimit: '3000000',
          executedSellAmount: state.partSellAmount,
          executedBuyAmount: '3020014',
          parts: [
            {
              ...state.parts[0],
              ...childLink,
              status: ESwapTwapPartStatus.FILLED,
              executedSellAmount: state.partSellAmount,
              executedBuyAmount: '3020014',
            },
            isOpen
              ? state.parts[1]
              : { ...state.parts[1], status: ESwapTwapPartStatus.CANCELLED },
          ],
        },
      };
      mockInitialOrder = mockSnapshot;
      await act(async () => {
        render(<TwapOrderDetailModal />);
      });

      const network = screen.getByText(mockOrder.networkId);
      expect(network.nextElementSibling).toBe(explorerButton());
      expect(explorerButton().dataset.hotKey).toBe('true');
      const received = screen.getByText('+3.02');
      const sold = screen.getByText(
        isOpen ? 'Sold 0.002 of 0.004 WETH' : '-0.002',
      );
      expect(received.nextElementSibling?.textContent).toBe('USDC');
      if (!isOpen) {
        expect(sold.nextElementSibling?.textContent).toBe('WETH');
      }
      expect(received.parentElement?.nextElementSibling).toBe(
        isOpen ? sold : sold.parentElement,
      );
      const count = screen.getByText(
        isOpen ? /^Part \d+$/ : ETranslations.swap_twap_parts_filled__desc,
      );
      expect(count.nextElementSibling?.textContent).toBe(
        isOpen
          ? ETranslations.Limit_order_status_open
          : ETranslations.Limit_order_history_status_partially_filled,
      );
      const progress = screen.getByRole('progressbar');
      expect(sold.compareDocumentPosition(progress)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(
        screen.queryByText(ETranslations.swap_twap_sold__title),
      ).toBeNull();
      expect(
        screen.queryByText(ETranslations.swap_twap_received__title),
      ).toBeNull();
      if (isOpen) {
        expect(progress.nextElementSibling).toBe(screen.getByText('50%'));
      } else {
        expect(screen.queryByText('50%')).toBeNull();
      }
      const stats = (isOpen ? progress.parentElement : progress)
        ?.nextElementSibling;
      expect(stats?.textContent).toContain(
        `${ETranslations.swap_twap_avg_price__title}1 WETH = 1,510.0070 USDC`,
      );
      expect(stats?.textContent).toContain(
        `${ETranslations.swap_twap_price_protection__title}1 WETH ≥ 1,500.0000 USDC`,
      );
      const surplus = screen.getByText(ETranslations.swap_twap_surplus__title);
      expect(stats?.contains(surplus)).toBe(true);
      const info = screen.getByRole('button', {
        name: ETranslations.swap_twap_surplus__title,
      });
      expect(info.parentElement).toBe(surplus.parentElement);
      expect(info.dataset.hotKey).toBe('true');
      expect(
        screen.queryByText(ETranslations.swap_twap_surplus__desc),
      ).toBeNull();
      fireEvent.click(info);
      expect(
        screen.getByText(ETranslations.swap_twap_surplus__desc),
      ).toBeTruthy();
      fireEvent.click(info);
      expect(stats?.contains(screen.getByText('+0.66%'))).toBe(true);
      const expiry = screen.getByText(
        ETranslations.tx_confirm_order_valid_until__title,
      );
      expect(stats?.contains(expiry)).toBe(true);
      expect(expiry.nextElementSibling?.textContent).toBe(
        formatDate(new Date(state.endTime * 1000), { hideSeconds: true }),
      );
      expect(stats?.textContent).not.toContain(
        formatDate(new Date(order.createdAt)),
      );
      expect(
        screen.queryByText(ETranslations.Limit_order_history_created_expiry),
      ).toBeNull();
      expect(
        screen.queryByText(ETranslations.swap_twap_ended__title),
      ).toBeNull();
      expect(
        screen.queryByText(ETranslations.swap_twap_parts_skipped__title),
      ).toBeNull();
      expect(screen.queryByText(/unsold parts/)).toBeNull();
      expect(
        screen.queryByText(ETranslations.swap_twap_next_part__title),
      ).toBeNull();
      if (isOpen) {
        expect(screen.queryByText(ETranslations.global_support)).toBeNull();
        expect(screen.queryByText('-0.002')).toBeNull();
        expect(screen.getByTestId('swap-twap-detail-cancel-btn')).toBeTruthy();
      } else {
        expect(screen.getByText(ETranslations.global_support)).toBeTruthy();
        expect(
          screen.getByText(ETranslations.Limit_order_status_cancelled),
        ).toBeTruthy();
      }
      fireEvent.click(screen.getByText('1 WETH = 1,510.0070 USDC'));
      expect(stats?.contains(screen.getByText('+0.66%'))).toBe(true);
      fireEvent.click(screen.getByText('1 USDC = 0.0006622 WETH'));
      expect(screen.getByText('1 WETH = 1,510.0070 USDC')).toBeTruthy();

      expect(openUrlExternal).not.toHaveBeenCalled();
      fireEvent.click(explorerButton());
      expect(lookup).not.toHaveBeenCalled();
      expect(openUrlExternal).toHaveBeenCalledWith(
        `https://explorer.cow.fi/twap/${cowEvent.eventId}`,
      );
    },
  );

  async function renderExplorerOrder(cowEventId?: string) {
    mockSnapshot = {
      ...mockOrder,
      createTxId: cowEvent.txHash,
      twapSupportUrl: cowEventId
        ? `https://explorer.cow.fi/twap/${cowEventId}`
        : undefined,
      lastState: {
        ...confirmedSchedule(mockOrder),
        singleOrderHash: cowEvent.hash,
      },
    };
    mockInitialOrder = mockSnapshot;
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
  }

  it('hides child links without a TWAP link, preserves fills and prevents a second cancellation', async () => {
    const state = confirmedSchedule(mockOrder);
    state.parts[0] = {
      ...state.parts[0],
      ...childLink,
      status: ESwapTwapPartStatus.FILLED,
    };
    mockSnapshot = {
      ...mockOrder,
      manualCancel: true,
      lastState: { ...state, filledParts: 1 },
    };
    mockInitialOrder = mockSnapshot;
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(screen.queryByTestId('swap-twap-detail-cancel-btn')).toBeNull();
    expect(
      screen.getAllByText(ETranslations.swap_history_status_cancelling),
    ).toHaveLength(6);
    expect(screen.queryByText(/^(Sold |Planned sale: )/)).toBeNull();
    expect(screen.queryByText(/^\d+%$/)).toBeNull();
    expect(
      screen.getByText(ETranslations.Limit_order_status_filled),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', {
        name: ETranslations.global_view_in_blockchain_explorer,
      }),
    ).toBeNull();
  });

  it('keeps the explorer link hidden without querying CoW until the order service supplies a TWAP link', async () => {
    const lookup = jest.spyOn(axios, 'post');
    await renderExplorerOrder();
    expect(lookup).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', {
        name: ETranslations.global_view_in_blockchain_explorer,
      }),
    ).toBeNull();

    mockSnapshot = {
      ...mockSnapshot,
      twapSupportUrl: `https://explorer.cow.fi/twap/${cowEvent.eventId}`,
      everActiveOnChain: true,
      lastStateUpdatedAt: Date.now(),
    };
    await poll();
    expect(lookup).not.toHaveBeenCalled();
    expect(Toast.error).not.toHaveBeenCalled();
    expect(explorerButton()).toBeTruthy();
    expect(openUrlExternal).not.toHaveBeenCalled();
  });

  it('updates the explorer destination when the refreshed order supplies a new URL', async () => {
    const lookup = jest.spyOn(axios, 'post');
    const event = jest.spyOn(
      defaultLogger.swap.swapTwap,
      'swapTwapOrderAction',
    );
    await renderExplorerOrder(cowEvent.eventId);
    expect(explorerButton()).toBeTruthy();

    const updatedEventId = '2'.repeat(75);
    mockSnapshot = {
      ...mockSnapshot,
      twapSupportUrl: `https://explorer.cow.fi/twap/${updatedEventId}`,
    };
    await poll();
    expect(lookup).not.toHaveBeenCalled();
    expect(openUrlExternal).not.toHaveBeenCalled();
    fireEvent.click(explorerButton());
    expect(
      event.mock.calls.filter(([item]) => item.action === 'detail'),
    ).toHaveLength(1);
    expect(event).toHaveBeenLastCalledWith({
      action: 'explorer',
      networkId: mockOrder.networkId,
    });
    expect(openUrlExternal).toHaveBeenCalledWith(
      `https://explorer.cow.fi/twap/${updatedEventId}`,
    );
  });

  it.each([ESwapTwapOrderStatus.EXPIRED, ESwapTwapOrderStatus.CANCELLED])(
    'shows the wallet notice only for cancelled orders when the status is %s',
    async (status) => {
      mockSnapshot = {
        ...mockOrder,
        createTxId: '',
        lastState: { ...confirmedSchedule(mockOrder), status },
      };
      mockInitialOrder = mockSnapshot;
      await act(async () => {
        render(<TwapOrderDetailModal />);
      });
      expect(
        screen.queryByText(ETranslations.swap_twap_no_parts_filled__title),
      ).toBeNull();
      expect(screen.getByText(ETranslations.global_support)).toBeTruthy();
      const [received, sold] = screen.getAllByText('0');
      expect(received.nextElementSibling?.textContent).toBe('USDC');
      expect(sold.nextElementSibling?.textContent).toBe('USDT');
      const cancelledTitle = screen.queryByText(
        ETranslations.limit_toast_order_cancelled,
      );
      const walletNotice = screen.queryByText('6 unsold parts');
      const count = screen.getByText(
        ETranslations.swap_twap_parts_filled__desc,
      );
      expect(count.nextElementSibling?.textContent).toBe(
        status === ESwapTwapOrderStatus.EXPIRED
          ? ETranslations.Limit_order_status_expired
          : ETranslations.Limit_order_status_cancelled,
      );
      if (status === ESwapTwapOrderStatus.EXPIRED) {
        expect(cancelledTitle).toBeNull();
        expect(walletNotice).toBeNull();
      } else {
        expect(cancelledTitle).toBeTruthy();
        expect(walletNotice).toBeTruthy();
      }
      expect(
        screen.queryByRole('button', {
          name: ETranslations.global_view_in_blockchain_explorer,
        }),
      ).toBeNull();
      expect(
        screen.getByText(ETranslations.swap_twap_avg_price__title)
          .nextElementSibling?.textContent,
      ).toBe('–');
    },
  );

  it('shows the executed sell amount in the cancellation summary', async () => {
    const order = {
      ...mockOrder,
      fromToken: { ...mockOrder.fromToken, symbol: 'USDC' },
      toToken: { ...mockOrder.toToken, symbol: 'WETH', decimals: 18 },
      fromTokenAmount: '5',
      numberOfParts: 3,
    };
    const state = confirmedSchedule(order);
    mockSnapshot = {
      ...order,
      lastState: {
        ...state,
        filledParts: 2,
        executedSellAmount: '3333332',
        executedBuyAmount: '2160000000000000',
        parts: [],
      },
    };
    mockInitialOrder = mockSnapshot;
    await openCancel();
    expect(
      screen.getByText(
        `${ETranslations.swap_twap_filled_parts__desc} · 3.3333 USDC`,
      ),
    ).toBeTruthy();
  });

  it.each([
    {
      name: 'filled parts arrived without sold amount',
      filledParts: 2,
      executedSellAmount: '0',
      executedBuyAmount: '0',
      firstPart: undefined,
    },
    {
      name: 'received amount arrived before filled parts and sold amount',
      filledParts: 0,
      executedSellAmount: '0',
      executedBuyAmount: '2160000000000000',
      firstPart: undefined,
    },
    {
      name: 'sold amount is invalid after a fill',
      filledParts: 1,
      executedSellAmount: '2e15',
      executedBuyAmount: '2160000000000000',
      firstPart: undefined,
    },
    {
      name: 'a part is marked filled while aggregate fill fields are omitted',
      filledParts: 0,
      executedSellAmount: '0',
      executedBuyAmount: '0',
      firstPart: { status: ESwapTwapPartStatus.FILLED },
    },
    {
      name: 'a part reports an executed amount while aggregate fill fields are omitted',
      filledParts: 0,
      executedSellAmount: '0',
      executedBuyAmount: '0',
      firstPart: {
        status: ESwapTwapPartStatus.OPEN,
        executedBuyAmount: '2160000000000000',
      },
    },
  ])(
    'keeps the unsold amount unknown in the cancellation preview when $name, then updates once the sell amount arrives',
    async ({
      filledParts,
      executedSellAmount,
      executedBuyAmount,
      firstPart,
    }) => {
      const order = {
        ...mockOrder,
        fromToken: { ...mockOrder.fromToken, symbol: 'USDC' },
        toToken: { ...mockOrder.toToken, symbol: 'WETH', decimals: 18 },
        fromTokenAmount: '5',
        numberOfParts: 3,
      };
      const state = confirmedSchedule(order);
      mockSnapshot = {
        ...order,
        lastState: {
          ...state,
          filledParts,
          executedSellAmount,
          executedBuyAmount,
          parts: firstPart
            ? state.parts.map((part, index) =>
                index === 0 ? { ...part, ...firstPart } : part,
              )
            : [],
        },
      };
      mockInitialOrder = mockSnapshot;
      await openCancel();
      const notSoldTitle = screen.getByText(
        ETranslations.swap_twap_not_sold_yet__title,
      );
      expect(notSoldTitle.nextElementSibling?.textContent).toBe('– USDC');
      expect(
        screen.getByText(ETranslations.swap_twap_filled_parts__desc),
      ).toBeTruthy();

      mockSnapshot = {
        ...order,
        lastState: {
          ...state,
          filledParts: 2,
          executedSellAmount: '3333332',
          executedBuyAmount: '2160000000000000',
          parts: [],
        },
      };
      await poll();
      expect(notSoldTitle.nextElementSibling?.textContent).toBe('1.666668');
      expect(
        screen.getByText(
          `${ETranslations.swap_twap_filled_parts__desc} · 3.3333 USDC`,
        ),
      ).toBeTruthy();
    },
  );

  it('omits the single cancellation step from the preview but keeps the network fee', async () => {
    await openCancel();
    expect(
      screen.getByText(ETranslations.swap_twap_filled_parts__desc),
    ).toBeTruthy();
    expect(screen.getByText('~$0.45')).toBeTruthy();
    expect(screen.getByText('6 parts left')).toBeTruthy();
    expect(screen.queryByText(/unsold parts/)).toBeNull();
    expect(
      screen.queryByText(ETranslations.limit_cancel_order_title),
    ).toBeNull();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it.each([
    ['0.012', '< $0.01'],
    ['0.045', '< $0.01'],
    ['0.05', '~$0.01'],
    ['0', '--'],
  ])(
    'displays the cancellation estimate at %s Gwei as %s',
    async (price, expected) => {
      mockEstimate.mockResolvedValueOnce(estimate(price));
      await openCancel();
      expect(screen.getByText(expected)).toBeTruthy();
    },
  );

  it('sends only the cancellation and leaves the remaining allowance alone', async () => {
    const { cancel, confirm } = await openCancel();
    const submission = Promise.withResolvers<{ txid: string }>();
    mockSend.mockReturnValueOnce(submission.promise);
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(
      screen.getByText(ETranslations.swap_process_sign_and_sent_tx),
    ).toBeTruthy();
    expect(cancel.getAttribute('aria-busy')).toBe('false');
    expect(mockPop).not.toHaveBeenCalled();
    await act(async () => {
      submission.resolve({ txid: mockCancelTxId });
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledWith(
      expect.objectContaining({
        twapCancelOrderId: mockOrder.id,
        networkId: mockOrder.networkId,
        accountId: mockOrder.accountId,
        signOnly: false,
        unsignedTx: {
          encodedTx: {
            from: mockOrder.userAddress,
            to: '0x02',
            data: '0x01',
            value: '0',
          },
        },
      }),
    );
    expect(screen.queryByTestId('swap-twap-cancel-confirm-btn')).toBeNull();
    expect(mockSnapshot.cancelTxId).toBe(mockCancelTxId);
    expect(mockPop).not.toHaveBeenCalled();
    expect(screen.queryByTestId('swap-twap-cancel-done')).toBeNull();
    mockSnapshot = {
      ...mockSnapshot,
      manualCancel: true,
      twapSupportUrl: 'https://explorer.cow.fi/twap/123',
    };
    await poll();
    expect(screen.getByText(/Cancellation request confirmed/)).toBeTruthy();
    expect(screen.getByTestId('swap-twap-view-status')).toBeTruthy();
    expect(mockPop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('swap-twap-cancel-done'));
    expect(mockViewHistory).toHaveBeenCalledTimes(1);
    const sibling = { ...mockOrder, id: 'other-order' };
    const list = mockSetListOrders.mock.calls.at(-1)?.[0]([mockOrder, sibling]);
    expect(list).toEqual([mockSnapshot, sibling]);
    expect(mockPop).toHaveBeenCalledTimes(1);
  });

  it.each([mockCancelTxId, ''])(
    'shows submission during the local order read with a returned hash of "%s"',
    async (txid) => {
      const { confirm, cancel } = await openCancel();
      mockSend.mockResolvedValueOnce({ txid });
      const local = Promise.withResolvers<ISwapTwapLocalOrder[]>();
      const read = jest
        .spyOn(backgroundApiProxy.serviceSwap, 'getTwapOrders')
        .mockReturnValueOnce(local.promise);
      await act(async () => {
        fireEvent.click(confirm);
      });
      expect(mockSnapshot.cancelTxId).toBe(txid || 'unverified');
      expect(read).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Submitting cancellation/)).toBeTruthy();
      expect(screen.queryByTestId('swap-twap-cancel-confirm-btn')).toBeNull();
      expect(screen.queryByTestId('swap-twap-cancel-done')).toBeNull();
      expect(cancel.hasAttribute('disabled')).toBe(true);
      await act(async () => {
        local.resolve([mockSnapshot]);
      });
      expect(screen.getByText(/Submitting cancellation/)).toBeTruthy();
      expect(mockSend).toHaveBeenCalledTimes(1);
    },
  );

  it('ignores an older open snapshot when a poll already confirmed cancellation', async () => {
    const { confirm } = await openCancel();
    const stale = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    jest
      .spyOn(backgroundApiProxy.serviceSwap, 'getTwapOrders')
      .mockReturnValueOnce(stale.promise);
    await act(async () => {
      fireEvent.click(confirm);
    });
    mockSnapshot = { ...mockSnapshot, manualCancel: true };
    await poll();
    expect(screen.getByTestId('swap-twap-cancel-done')).toBeTruthy();
    await act(async () => {
      stale.resolve([mockOrder]);
    });
    expect(screen.getByTestId('swap-twap-cancel-done')).toBeTruthy();
    expect(screen.queryByTestId('swap-twap-cancel-confirm-btn')).toBeNull();
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('allows retry after a newer poll clears the cancellation while the first read is stuck', async () => {
    const { confirm } = await openCancel();
    const stale = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    jest
      .spyOn(backgroundApiProxy.serviceSwap, 'getTwapOrders')
      .mockReturnValueOnce(stale.promise);
    await act(async () => {
      fireEvent.click(confirm);
    });
    const firstAttempt = mockSnapshot;
    mockSnapshot = mockOrder;
    await poll();
    const retry = screen.getByTestId('swap-twap-cancel-confirm-btn');
    expect(retry.hasAttribute('disabled')).toBe(false);
    expect(mockBuildRemoveTx).toHaveBeenCalledTimes(2);
    const signing = Promise.withResolvers<{ txid: string }>();
    mockSend.mockReturnValueOnce(signing.promise);
    await act(async () => {
      fireEvent.click(retry);
    });
    await act(async () => {
      stale.resolve([firstAttempt]);
    });
    expect(retry.hasAttribute('disabled')).toBe(true);
    expect(
      screen.getByText(ETranslations.swap_process_sign_and_sent_tx),
    ).toBeTruthy();
    await act(async () => {
      signing.resolve({ txid: `0x${'b'.repeat(64)}` });
    });
    expect(screen.getByText(/Submitting cancellation/)).toBeTruthy();
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  it('keeps a submitted cancellation busy across a failed read and dismissal until the next snapshot', async () => {
    const { confirm, cancel } = await openCancel();
    jest
      .spyOn(backgroundApiProxy.serviceSwap, 'getTwapOrders')
      .mockRejectedValueOnce(new Error('read unavailable'));
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(screen.getByText(/Submitting cancellation/)).toBeTruthy();
    await act(async () => {
      await mockClose();
    });
    expect(cancel.hasAttribute('disabled')).toBe(true);
    // A definitive failure can restore the same open order we started with.
    mockSnapshot = mockOrder;
    await poll();
    expect(cancel.hasAttribute('disabled')).toBe(false);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('keeps unsold parts visible when the order settles while the dialog is still open', async () => {
    const { confirm } = await openCancel();
    await act(async () => {
      fireEvent.click(confirm);
    });
    const state = confirmedSchedule(mockOrder);
    mockSnapshot = {
      ...mockSnapshot,
      lastState: {
        ...state,
        status: ESwapTwapOrderStatus.PARTIALLY_FILLED,
        filledParts: 2,
        parts: state.parts.map((part, i) => ({
          ...part,
          status:
            i < 2 ? ESwapTwapPartStatus.FILLED : ESwapTwapPartStatus.CANCELLED,
        })),
      },
    };
    await poll();
    expect(screen.getByText('4 parts left')).toBeTruthy();
    expect(screen.getByTestId('swap-twap-cancel-done')).toBeTruthy();
    expect(screen.queryByText(/Cancellation request confirmed/)).toBeNull();
    expect(screen.queryByTestId('swap-twap-view-status')).toBeNull();
  });

  it('keeps progress after dismissal without reopening the confirmation', async () => {
    const { confirm } = await openCancel();
    await act(async () => {
      fireEvent.click(confirm);
    });
    await act(async () => {
      await mockClose();
    });
    expect(
      screen
        .getByTestId('swap-twap-detail-cancel-btn')
        .hasAttribute('disabled'),
    ).toBe(true);
    mockSnapshot = { ...mockSnapshot, manualCancel: true };
    await poll();
    expect(screen.queryByTestId('swap-twap-cancel-done')).toBeNull();
    expect(screen.queryByTestId('swap-twap-detail-cancel-btn')).toBeNull();
    expect(mockPop).not.toHaveBeenCalled();
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('prepares a new fee when a submitted cancellation fails and the order remains open', async () => {
    const { confirm } = await openCancel();
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(screen.queryByTestId('swap-twap-cancel-confirm-btn')).toBeNull();
    mockSnapshot = { ...mockSnapshot, cancelTxId: undefined };
    await poll();
    expect(mockBuildRemoveTx).toHaveBeenCalledTimes(2);
    expect(mockSend).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.click(screen.getByTestId('swap-twap-cancel-confirm-btn'));
    });
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/Submitting cancellation/)).toBeTruthy();
  });

  it('returns to the step-free preview when the user rejects signing', async () => {
    const { confirm } = await openCancel();
    mockSend.mockRejectedValueOnce(mockUserRejection);
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByText(ETranslations.limit_cancel_order_title),
    ).toBeNull();
    expect(screen.queryByText(ETranslations.global_retry)).toBeNull();
    expect(screen.getByTestId('swap-twap-cancel-confirm-btn')).toBeTruthy();
    expect(mockSnapshot.cancelTxId).toBeUndefined();
    expect(mockClose).not.toHaveBeenCalled();
  });

  it('keeps a failed cancellation open for another try', async () => {
    const event = jest.spyOn(
      defaultLogger.swap.swapTwap,
      'swapTwapOrderAction',
    );
    const { confirm } = await openCancel();
    mockSend.mockRejectedValueOnce(new Error('failed'));
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(screen.getByText(ETranslations.global_retry)).toBeTruthy();
    expect(mockSnapshot.cancelTxId).toBeUndefined();
    expect(mockClose).not.toHaveBeenCalled();
    expect(mockPop).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(mockSnapshot.cancelTxId).toBe(mockCancelTxId);
    expect(mockPop).not.toHaveBeenCalled();
    expect(
      event.mock.calls
        .map(([item]) => item)
        .filter((item) => item.action.startsWith('cancel')),
    ).toEqual([
      { action: 'cancelOpen', networkId: mockOrder.networkId },
      { action: 'cancelConfirm', networkId: mockOrder.networkId },
      {
        action: 'cancelResult',
        networkId: mockOrder.networkId,
        status: 'failed',
      },
      { action: 'cancelConfirm', networkId: mockOrder.networkId },
      {
        action: 'cancelResult',
        networkId: mockOrder.networkId,
        status: 'submitted',
      },
    ]);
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
      submission.resolve({ txid: mockCancelTxId });
    });
    expect(mockClose).not.toHaveBeenCalled();
    expect(mockPop).not.toHaveBeenCalled();
  });

  it('keeps details open when the dialog is dismissed', async () => {
    await openCancel();
    await act(async () => {
      await mockClose();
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

  it('withholds the average and surplus when the actual receipt is invalid', async () => {
    mockSnapshot = {
      ...mockOrder,
      lastState: {
        ...confirmedSchedule(mockOrder),
        filledParts: 1,
        executedSellAmount: '500000',
        executedBuyAmount: '6e5',
        minPartLimit: '450000',
      },
    };
    mockInitialOrder = mockSnapshot;
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    const sold = screen.getByText('Sold 0.5 of 3 USDT');
    expect(sold.previousElementSibling?.textContent).toBe('–USDC');
    const average = screen.getByText(ETranslations.swap_twap_avg_price__title);
    expect(average.nextElementSibling?.textContent).toBe('–');
    const surplus = screen.getByText(ETranslations.swap_twap_surplus__title);
    expect(surplus.parentElement?.nextElementSibling?.textContent).toBe('–');
  });

  it('shows placeholders for an unknown bound and expiry even with a saved percent', async () => {
    mockSnapshot = { ...mockOrder, priceProtectionPercent: 0.01 };
    mockInitialOrder = mockSnapshot;
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    const protection = screen.getByText(
      ETranslations.swap_twap_price_protection__title,
    );
    expect(protection.nextElementSibling?.textContent).toBe('–');
    const expiry = screen.getByText(
      ETranslations.tx_confirm_order_valid_until__title,
    );
    expect(expiry.nextElementSibling?.textContent).toBe('–');
    const surplus = screen.getByText(ETranslations.swap_twap_surplus__title);
    expect(surplus.parentElement?.nextElementSibling?.textContent).toBe('–');
  });

  it('shows the average and the protection cap to the same precision without rounding the cap down', async () => {
    const order = {
      ...mockOrder,
      fromToken: { ...mockOrder.fromToken, symbol: 'USDC' },
      toToken: { ...mockOrder.toToken, symbol: 'WETH', decimals: 18 },
      fromTokenAmount: '3236.95854',
      numberOfParts: 2,
    };
    mockSnapshot = {
      ...order,
      lastState: {
        ...confirmedSchedule(order),
        minPartLimit: '1000000000000000000',
        executedSellAmount: '1543144342',
        executedBuyAmount: '1000000000000000000',
      },
    };
    mockInitialOrder = mockSnapshot;
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(screen.getByText('1 WETH = 1,543.1443 USDC')).toBeTruthy();
    expect(screen.getByText('1 WETH ≤ 1,618.4793 USDC')).toBeTruthy();
  });

  it('shows the upper bound without inventing a percent for a synced order', async () => {
    mockSnapshot = {
      ...mockOrder,
      lastState: {
        ...confirmedSchedule(mockOrder),
        minPartLimit: '400000',
        executedSellAmount: '500000',
        executedBuyAmount: '500000',
      },
    };
    mockInitialOrder = mockSnapshot;
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(screen.getByText('1 USDC ≤ 1.2500 USDT')).toBeTruthy();
    fireEvent.click(screen.getByText('1 USDC = 1.0000 USDT'));
    expect(screen.getByText('1 USDT = 1.0000 USDC')).toBeTruthy();
    expect(screen.getByText('1 USDC ≤ 1.2500 USDT')).toBeTruthy();
    expect(screen.getByText('+20%')).toBeTruthy();
  });

  it('shows the PEPE protection floor separately from the actual average', async () => {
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
    expect(screen.getByText('1 PEPE ≥ 0.00001000 USDC')).toBeTruthy();
    expect(screen.getByText('1 PEPE = 0.00001200 USDC')).toBeTruthy();
    expect(screen.getByText('+16.6%')).toBeTruthy();
  });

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
        screen.getByText('1 XYZ = 0.000000000000000000001000 USDC'),
      ).toBeTruthy();
    },
  );

  it('switches from the compact plan to sold progress and then final amounts on refresh', async () => {
    mockSmallScreen = true;
    const order = { ...mockOrder, fromTokenAmount: '5000', numberOfParts: 2 };
    const state = confirmedSchedule(order);
    mockSnapshot = { ...order, lastState: state };
    mockInitialOrder = mockSnapshot;
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(screen.getByText('Planned sale: 5K USDT')).toBeTruthy();
    expect(screen.queryByText(/^\+/)).toBeNull();

    const partial = {
      ...state,
      filledParts: 1,
      executedSellAmount: state.partSellAmount,
      executedBuyAmount: '2499000000',
    };
    mockSnapshot = {
      ...order,
      lastState: { ...partial, executedSellAmount: '0' },
    };
    await poll();
    expect(screen.getByText('Sold – of 5K USDT')).toBeTruthy();
    expect(screen.getByText('+2.5K')).toBeTruthy();

    mockSnapshot = { ...order, lastState: partial };
    await poll();
    expect(screen.queryByText(/Planned sale/)).toBeNull();
    expect(screen.getByText('Sold 2.5K of 5K USDT')).toBeTruthy();
    expect(screen.getByText('+2.5K')).toBeTruthy();

    mockSnapshot = {
      ...order,
      lastState: { ...partial, status: ESwapTwapOrderStatus.PARTIALLY_FILLED },
    };
    await poll();
    expect(screen.queryByText(/^Sold /)).toBeNull();
    expect(screen.getByText('-2,500')).toBeTruthy();
    expect(screen.getByText('+2,499')).toBeTruthy();
  });

  it('keeps a completed summary through a detail failure and retries only that order', async () => {
    const state = confirmedSchedule(mockOrder);
    const cowTwapHash = `0x${'c'.repeat(64)}`;
    const completed = {
      ...state,
      status: ESwapTwapOrderStatus.FILLED,
      filledParts: state.numberOfParts,
      parts: state.parts.map((part) => ({
        ...part,
        status: ESwapTwapPartStatus.FILLED,
      })),
    };
    mockInitialOrder = {
      ...mockOrder,
      cowTwapHash,
      lastState: { ...completed, parts: [] },
    };
    mockSnapshot = mockInitialOrder;
    const refresh = jest
      .spyOn(backgroundApiProxy.serviceSwap, 'refreshTwapOrders')
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce([{ ...mockInitialOrder, lastState: completed }]);
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(
      screen.getByText(ETranslations.swap_twap_parts_filled__desc),
    ).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByTestId('swap-twap-detail-retry-btn'));
    });
    expect(
      screen.getAllByText(ETranslations.Limit_order_status_filled),
    ).toHaveLength(7);
    await poll();
    const params = {
      userAddress: mockOrder.userAddress,
      networkId: mockOrder.networkId,
      cowTwapHash,
    };
    expect(refresh.mock.calls).toEqual([[params], [params]]);
    expect(screen.queryByTestId('swap-twap-detail-retry-btn')).toBeNull();
  });

  it('recovers a failed cancellation from the list when detail is offline', async () => {
    const active = {
      ...mockOrder,
      cowTwapHash: `0x${'e'.repeat(64)}`,
      lastState: confirmedSchedule(mockOrder),
    };
    mockInitialOrder = { ...active, cancelTxId: mockCancelTxId };
    mockSnapshot = mockInitialOrder;
    const refresh = jest
      .spyOn(backgroundApiProxy.serviceSwap, 'refreshTwapOrders')
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce([active]);
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(refresh).toHaveBeenLastCalledWith({
      userAddress: active.userAddress,
      networkId: active.networkId,
    });
    expect(screen.getByTestId('swap-twap-detail-retry-btn')).toBeTruthy();
    expect(screen.getByTestId('swap-twap-detail-cancel-btn')).toBeTruthy();
    expect(mockAllowance).toHaveBeenCalledTimes(1);
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('discovers the hash for a legacy row and loads its details in the same visit', async () => {
    const state = confirmedSchedule(mockOrder);
    const cowTwapHash = `0x${'d'.repeat(64)}`;
    const indexed = {
      ...mockOrder,
      cowTwapHash,
      lastState: { ...state, parts: [] },
    };
    const refresh = jest
      .spyOn(backgroundApiProxy.serviceSwap, 'refreshTwapOrders')
      .mockResolvedValueOnce([indexed])
      .mockResolvedValueOnce([{ ...indexed, lastState: state }]);
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(refresh.mock.calls).toEqual([
      [{ userAddress: mockOrder.userAddress }],
      [
        {
          userAddress: mockOrder.userAddress,
          networkId: mockOrder.networkId,
          cowTwapHash,
        },
      ],
    ]);
    expect(screen.queryByTestId('swap-twap-detail-retry-btn')).toBeNull();
  });

  it('shows a filled badge beside the order count and on each filled part', async () => {
    const state = confirmedSchedule(mockOrder);
    mockSnapshot = {
      ...mockOrder,
      lastState: {
        ...state,
        status: ESwapTwapOrderStatus.FILLED,
        filledParts: state.numberOfParts,
        executedSellAmount: state.totalSellAmount,
        executedBuyAmount: '3000000',
        parts: state.parts.map((part) => ({
          ...part,
          status: ESwapTwapPartStatus.FILLED,
          executedSellAmount: state.partSellAmount,
          executedBuyAmount: '500000',
        })),
      },
    };
    mockInitialOrder = mockSnapshot;
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('100');
    expect(screen.getByText('-3').nextElementSibling?.textContent).toBe('USDT');
    const count = screen.getByText(ETranslations.swap_twap_parts_filled__desc);
    expect(count.nextElementSibling?.textContent).toBe(
      ETranslations.Limit_order_status_filled,
    );
    expect(
      screen.getAllByText(ETranslations.Limit_order_status_filled),
    ).toHaveLength(state.numberOfParts + 1);
  });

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
    expect(
      screen.getByText('+0.00000001').nextElementSibling?.textContent,
    ).toBe('XYZ');
    expect(screen.getByText('0.5 USDT → 0.00000001 XYZ')).toBeTruthy();
    expect(screen.queryByText('0.5 USDT → 1 XYZ')).toBeNull();
  });

  it('waits for the actual schedule after a long approval', async () => {
    jest.setSystemTime(mockOrder.createdAt + 3 * 3_600_000);
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(screen.getByText('Part 1')).toBeTruthy();
    expect(screen.queryByText('--')).toBeNull();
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

  it('opens support for a filled order whether or not the network allows trading again', async () => {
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
    fireEvent.click(screen.getByText(ETranslations.global_support));
    expect(showIntercom).toHaveBeenCalledTimes(1);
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
    fireEvent.click(screen.getByText(ETranslations.global_support));
    expect(showIntercom).toHaveBeenCalledTimes(2);
    const again = jest.spyOn(
      defaultLogger.swap.swapHistoryTradeAgain,
      'swapHistoryTradeAgainClick',
    );
    fireEvent.click(screen.getByText(ETranslations.swap_button_trade_again));
    expect(mockTradeAgain).toHaveBeenCalledTimes(1);
    expect(again).toHaveBeenCalledTimes(1);
    expect(again).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'twapOrderDetail',
        swapType: 'twap',
        status: ESwapTwapOrderStatus.FILLED,
      }),
    );
    expect(mockPop).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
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
      twapEntry: 'orderDetail',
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

  it('reports insufficient balance only once across detail refreshes', async () => {
    const event = jest.spyOn(
      defaultLogger.swap.swapTwap,
      'swapTwapOrderAction',
    );
    openShortOrder();
    await poll();

    expect(
      event.mock.calls.filter(([item]) => item.action === 'warning'),
    ).toHaveLength(1);
    expect(event).toHaveBeenCalledWith({
      action: 'warning',
      networkId: mockOrder.networkId,
      reason: 'insufficient balance',
    });
  });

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

  it('holds prefill across arrival until a valid balance refresh completes and removes the warning once funded', async () => {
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
    // Dismissing the arrival banner while the refresh is still pending keeps the hold.
    mockIncomingFunds = undefined;
    rerender(<TwapOrderDetailModal />);
    expect(topUpRequest()?.fromAmount).toBeUndefined();

    // A failed balance lookup keeps the last confirmed balance and the hold.
    await act(async () => {
      fresh.resolve([]);
    });
    expect(screen.getByText('3 USDT planned, 2.5 USDT short')).toBeTruthy();
    expect(topUpRequest()).toBeDefined();
    expect(topUpRequest()?.fromAmount).toBeUndefined();

    // Once a valid partial balance returns, warning and prefill both reflect it.
    balance.mockResolvedValueOnce([
      { ...mockOrder.fromToken, balanceParsed: '2' },
    ]);
    await poll();
    expect(screen.getByText('3 USDT planned, 1 USDT short')).toBeTruthy();
    expect(topUpRequest()?.fromAmount).toBe('1.02');

    // Once fully funded, the warning and Top Up button disappear.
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

  it('refreshes once per arrival, suspends prefill until balance reloads, and preserves the hold on failed refreshes', async () => {
    mockIncomingFunds = { phase: 'pending', totalAmount: '2', arrivedKeys: [] };
    const refresh = jest.spyOn(
      backgroundApiProxy.serviceSwap,
      'refreshTwapOrders',
    );
    const { rerender, balance } = openShortOrder();
    await act(async () => {});
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(topUpRequest()?.fromAmount).toBe('0.51');

    // A failed balance lookup during arrival keeps the prefill blank.
    balance.mockResolvedValueOnce([]);
    mockIncomingFunds = {
      phase: 'pending',
      totalAmount: '1',
      arrivedKeys: ['one'],
    };
    rerender(<TwapOrderDetailModal />);
    await act(async () => {});
    expect(topUpRequest()).toBeDefined();
    expect(topUpRequest()?.fromAmount).toBeUndefined();
    // Same arrival key on a later render must not re-trigger refresh.
    mockIncomingFunds = { ...mockIncomingFunds, arrivedKeys: ['one'] };
    rerender(<TwapOrderDetailModal />);
    await act(async () => {});
    expect(refresh).toHaveBeenCalledTimes(2);

    // Once a valid balance arrives, the warning and prefill match the new shortfall.
    balance.mockResolvedValue([
      { ...mockOrder.fromToken, balanceParsed: '1.5' },
    ]);
    mockIncomingFunds = {
      phase: 'arrived',
      totalAmount: '2',
      arrivedKeys: ['one', 'two'],
    };
    rerender(<TwapOrderDetailModal />);
    expect(topUpRequest()?.fromAmount).toBeUndefined();
    await act(async () => {});
    expect(refresh).toHaveBeenCalledTimes(3);
    mockIncomingFunds = undefined;
    rerender(<TwapOrderDetailModal />);
    expect(screen.getByText('3 USDT planned, 1.5 USDT short')).toBeTruthy();
    expect(topUpRequest()?.fromAmount).toBe('1.53');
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
    const event = jest.spyOn(
      defaultLogger.swap.swapTwap,
      'swapTwapOrderAction',
    );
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
    expect(event).toHaveBeenCalledWith({
      action: 'warning',
      networkId: mockOrder.networkId,
      reason: 'allowance',
    });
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

  async function submitCancellationAndDismiss(txid = mockCancelTxId) {
    mockSend.mockResolvedValueOnce({ txid });
    await act(async () => {
      fireEvent.click(screen.getByTestId('swap-twap-detail-cancel-btn'));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('swap-twap-cancel-confirm-btn'));
    });
    expect(screen.getByText(/Submitting cancellation/)).toBeTruthy();
    await act(async () => {
      await mockClose();
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
  }

  it('keeps approval hidden after a read error until polling clears the cancellation', async () => {
    await openUnapproved();
    expect(screen.getByText(ETranslations.global_approve)).toBeTruthy();
    jest
      .spyOn(backgroundApiProxy.serviceSwap, 'getTwapOrders')
      .mockRejectedValueOnce(new Error('read unavailable'));
    await submitCancellationAndDismiss();
    expect(screen.queryByText(ETranslations.global_approve)).toBeNull();
    expect(
      screen.queryByText(ETranslations.Limit_order_status_open),
    ).toBeNull();
    expect(
      screen.getAllByText(ETranslations.swap_history_status_cancelling),
    ).toHaveLength(mockOrder.numberOfParts + 2);

    mockSnapshot = { ...mockSnapshot, cancelTxId: undefined };
    await poll();
    expect(
      screen.getByText(ETranslations.global_approve).hasAttribute('disabled'),
    ).toBe(false);
    expect(mockPrepareApproval).not.toHaveBeenCalled();
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('blocks top-up and its prefill during cancellation sync and restores both on failure', async () => {
    openShortOrder();
    await act(async () => {});
    const prefill = topUpRequest();
    expect(prefill).toBeDefined();
    const read = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    jest
      .spyOn(backgroundApiProxy.serviceSwap, 'getTwapOrders')
      .mockReturnValueOnce(read.promise);
    await submitCancellationAndDismiss();
    expect(screen.queryByTestId('swap-twap-detail-top-up-btn')).toBeNull();
    expect(mockDepositEntry.mock.lastCall?.[0]).toMatchObject({
      enabled: false,
    });
    expect(topUpRequest()).toBeUndefined();
    await act(async () => {
      read.resolve([mockSnapshot]);
    });
    expect(topUpRequest()).toBeUndefined();
    mockSnapshot = { ...mockSnapshot, cancelTxId: undefined };
    await poll();
    expect(
      screen
        .getByTestId('swap-twap-detail-top-up-btn')
        .hasAttribute('disabled'),
    ).toBe(false);
    expect(topUpRequest()).toEqual(prefill);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('reflects cancellation before history is saved and keeps unverified orders locked', async () => {
    openShortOrder();
    await act(async () => {});
    const history = Promise.withResolvers<void>();
    const save = jest
      .spyOn(backgroundApiProxy.serviceHistory, 'saveSendConfirmHistoryTxs')
      .mockReturnValueOnce(history.promise);
    await submitCancellationAndDismiss('');
    expect(save).toHaveBeenCalledTimes(1);
    expect(mockSnapshot.cancelTxId).toBe('unverified');
    expect(topUpRequest()).toBeUndefined();
    await act(async () => {
      history.resolve();
    });
    await poll();
    expect(screen.queryByTestId('swap-twap-detail-top-up-btn')).toBeNull();
    expect(
      screen
        .getByTestId('swap-twap-detail-cancel-btn')
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('restarts polling on submission even when an older funding check and the first read stall', async () => {
    await openUnapproved();
    const funding =
      Promise.withResolvers<Awaited<ReturnType<typeof mockAllowance>>>();
    mockAllowance.mockReturnValueOnce(funding.promise);
    await poll();
    const read = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    jest
      .spyOn(backgroundApiProxy.serviceSwap, 'getTwapOrders')
      .mockReturnValueOnce(read.promise);
    await submitCancellationAndDismiss();
    const submitted = mockSnapshot;
    mockSnapshot = { ...submitted, cancelTxId: undefined };
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByText(ETranslations.global_approve)).toBeTruthy();
    await act(async () => {
      read.resolve([submitted]);
      funding.resolve({
        approveAmounted: '10',
        allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
      });
    });
    expect(screen.getByText(ETranslations.global_approve)).toBeTruthy();
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('keeps completed parts intact and suspends matching during cancellation sync', async () => {
    const state = confirmedSchedule(mockOrder, Date.now() - 2 * 3_600_000);
    state.parts[0].status = ESwapTwapPartStatus.FILLED;
    state.parts[1].status = ESwapTwapPartStatus.SKIPPED;
    mockSnapshot = {
      ...mockOrder,
      lastState: { ...state, filledParts: 1, executedSellAmount: '500000' },
    };
    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(
      screen.getByText(ETranslations.swap_twap_part_waiting_for_match__desc),
    ).toBeTruthy();
    const read = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    jest
      .spyOn(backgroundApiProxy.serviceSwap, 'getTwapOrders')
      .mockReturnValueOnce(read.promise);
    await submitCancellationAndDismiss();
    expect(
      screen.queryByText(ETranslations.swap_twap_part_waiting_for_match__desc),
    ).toBeNull();
    expect(
      screen.getByText(ETranslations.Limit_order_status_filled),
    ).toBeTruthy();
    expect(screen.getByText(ETranslations.label_skipped)).toBeTruthy();
    // Four unfinished parts, the order badge and the footer.
    expect(
      screen.getAllByText(ETranslations.swap_history_status_cancelling),
    ).toHaveLength(6);
    const older = mockSnapshot;
    mockSnapshot = {
      ...mockSnapshot,
      lastState: { ...state, status: ESwapTwapOrderStatus.CANCELLED },
    };
    await poll();
    await act(async () => {
      read.resolve([older]);
    });
    expect(
      screen.queryAllByText(ETranslations.swap_history_status_cancelling),
    ).toHaveLength(0);
    expect(screen.queryByTestId('swap-twap-detail-cancel-btn')).toBeNull();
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
  it('shows the running status only in the part row and omits the countdown', async () => {
    await openUnapproved();
    const inProgress = ETranslations.device_auth_verifying_component_label;
    expect(screen.queryByText(inProgress)).toBeNull();
    expect(
      screen.queryByText(ETranslations.swap_twap_next_part_in__desc),
    ).toBeNull();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(4 * 60_000);
    });
    expect(
      screen.queryByText(ETranslations.swap_twap_next_part_in__desc),
    ).toBeNull();
    expect(screen.getByText(inProgress)).toBeTruthy();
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
    // At 00:59 only part 2 is running, until 01:58.
    expect(
      screen.getByText(ETranslations.device_auth_verifying_component_label),
    ).toBeTruthy();
    expect(screen.getByText('Part 2')).toBeTruthy();
    expect(screen.getByText(/ before 01:58$/)).toBeTruthy();
  });

  it('keeps the order open after the last window until the endpoint settles it', async () => {
    await openUnapproved();
    mockOffline = true;
    jest.setSystemTime(new Date(2026, 11, 18, 5, 58));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(screen.queryByText('--')).toBeNull();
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

  it('does not prepare or sign a top-up if sibling reservations cannot be refreshed', async () => {
    await openUnapproved();
    const refresh = jest
      .spyOn(backgroundApiProxy.serviceSwap, 'refreshTwapOrders')
      .mockRejectedValueOnce(new Error('wallet offline'));
    await act(async () => {
      fireEvent.click(screen.getByText('global.approve'));
    });
    expect(refresh).toHaveBeenNthCalledWith(1, {
      networkId: mockOrder.networkId,
      userAddress: mockOrder.userAddress,
    });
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
        retainedAmount: '12',
        additionalSellAmount: '3',
      }),
    );
    expect(mockSend).not.toHaveBeenCalled();
    expect(screen.getByText('13 USDT before 23:58')).toBeTruthy();
  });

  // OK-69994: short desktop/web windows must cap TwapCancelDialog inside
  // Dialog.ScrollView, pin confirm/done buttons outside it, and reclaim footer
  // height while cancellation is pending without an action button
  it('caps the cancel dialog body in a Dialog.ScrollView, pins confirm/done buttons outside it, and reclaims footer height while pending (OK-69994)', async () => {
    mockWindowHeight = 450;
    try {
      const { confirm } = await openCancel();
      const scrollRegion = screen.getByTestId('swap-twap-cancel-scroll');
      // 450 * 0.9 - 120 - 60 = 225
      expect(scrollRegion.getAttribute('data-max-height')).toBe('225');
      expect(scrollRegion.contains(confirm)).toBe(false);

      await act(async () => {
        fireEvent.click(confirm);
      });
      // Pending state hides the footer button -> reclaims +60px (285)
      expect(
        screen
          .getByTestId('swap-twap-cancel-scroll')
          .getAttribute('data-max-height'),
      ).toBe('285');

      mockSnapshot = { ...mockSnapshot, manualCancel: true };
      await poll();
      const doneBtn = screen.getByTestId('swap-twap-cancel-done');
      const doneScroll = screen.getByTestId('swap-twap-cancel-scroll');
      expect(doneScroll.getAttribute('data-max-height')).toBe('225');
      expect(doneScroll.contains(doneBtn)).toBe(false);
    } finally {
      mockWindowHeight = 800;
    }
  });

  it('blocks deposit on unverified recovered orders and unlocks top-up & cancel precision only after on-chain verification (OK-69926)', async () => {
    const lowDecimalToken = '0x056fd409e1d7a124bd7017459dfea2f387b6d5cd';
    const recoveredHash = `0x${'b'.repeat(64)}`;
    const recoveredTxId = `0x${'c'.repeat(64)}`;
    const recoveredOrder: ISwapTwapLocalOrder = {
      ...mockOrder,
      accountId: undefined,
      cowTwapHash: recoveredHash,
      createTxId: recoveredTxId,
      allowanceTarget: COMPOSABLE_COW_POLLER_ADDRESS,
      fromToken: {
        networkId: 'evm--1',
        symbol: 'USDT',
        decimals: 18,
        contractAddress: lowDecimalToken,
      },
      fromTokenAmount: '0.00000000000001',
      numberOfParts: 2,
      lastState: {
        ...confirmedSchedule({
          ...mockOrder,
          numberOfParts: 2,
          fromTokenAmount: '100',
          fromToken: {
            networkId: 'evm--1',
            symbol: 'USDT',
            decimals: 2,
            contractAddress: lowDecimalToken,
          },
        }),
        sellToken: lowDecimalToken,
        totalSellAmount: '10000',
        partSellAmount: '5000',
        executedSellAmount: '0',
      },
    };
    mockInitialOrder = recoveredOrder;
    mockSnapshot = recoveredOrder;
    jest
      .spyOn(backgroundApiProxy.serviceSwap, 'fetchSwapTokenDetails')
      .mockResolvedValue([
        {
          ...recoveredOrder.fromToken,
          decimals: 2,
          balanceParsed: '10',
        },
      ]);
    mockAllowance.mockResolvedValue({
      approveAmounted: '1000',
      allowanceTarget: COW_VAULT_RELAYER_ADDRESS,
    });

    // 1) When on-chain sell token verification fails, deposit & cancel confirm are blocked and cancel dialog withholds unverified decimals
    (
      backgroundApiProxy.serviceSwap as unknown as {
        verifyTwapOrderSellToken?: jest.Mock;
      }
    ).verifyTwapOrderSellToken = jest
      .fn()
      .mockRejectedValueOnce(new OneKeyLocalError('unverified order identity'))
      .mockRejectedValueOnce(new OneKeyLocalError('unverified order identity'))
      .mockResolvedValue({
        contractAddress: lowDecimalToken,
        decimals: 2,
        allowanceTarget: COW_VAULT_RELAYER_ADDRESS,
      });
    mockBuildRemoveTx.mockRejectedValueOnce(
      new OneKeyLocalError('unverified order identity'),
    );

    await act(async () => {
      render(<TwapOrderDetailModal />);
    });
    expect(topUpRequest()).toBeUndefined();
    await act(async () => {
      fireEvent.click(screen.getByTestId('swap-twap-detail-cancel-btn'));
    });
    expect(screen.getByText('– USDT')).toBeTruthy();
    expect(screen.queryByText('0.00000000000001')).toBeNull();
    expect(
      screen
        .getByTestId('swap-twap-cancel-confirm-btn')
        .hasAttribute('disabled'),
    ).toBe(true);
    await act(async () => {
      await mockClose();
    });

    // 2) Once on-chain verification succeeds with decimals=2 & proven VaultRelayer spender, top-up and cancel confirm unlock with 100 USDT
    mockBuildRemoveTx.mockResolvedValueOnce({
      to: '0x02',
      data: '0x01',
      value: '0',
    });
    await poll();
    expect(
      screen
        .getByTestId('swap-twap-detail-top-up-btn')
        .hasAttribute('disabled'),
    ).toBe(false);
    expect(topUpRequest()).toMatchObject({
      payToken: expect.objectContaining({
        contractAddress: lowDecimalToken,
        decimals: 2,
      }),
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('swap-twap-detail-cancel-btn'));
    });
    expect(screen.getByText('100')).toBeTruthy();
    expect(
      screen
        .getByTestId('swap-twap-cancel-confirm-btn')
        .hasAttribute('disabled'),
    ).toBe(false);
    delete (
      backgroundApiProxy.serviceSwap as unknown as {
        verifyTwapOrderSellToken?: jest.Mock;
      }
    ).verifyTwapOrderSellToken;
  });
});
