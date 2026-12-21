/** @jest-environment jsdom */
import type { PropsWithChildren, ReactElement } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';
import axios from 'axios';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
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

jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({
  showIntercom: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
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
      }: {
        title: string;
        renderContent: ReactElement;
      }) {
        const { useState } =
          jest.requireActual<typeof import('react')>('react');
        const [open, setOpen] = useState(false);
        return (
          <>
            <button
              type="button"
              aria-label={title}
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
jest.mock('../../components/SwapTxHistoryAvatar', () => ({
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

  const cowEvent = {
    eventId: '1'.repeat(75),
    chainId: 1,
    hash: `0x${'b'.repeat(64)}`,
    txHash: `0x${'a'.repeat(64)}`,
  };
  const cowResponse = (items: (typeof cowEvent)[]) => ({
    data: { data: { programmaticOrders: { items } } },
  });
  const explorerButton = () =>
    screen.getByRole('button', {
      name: ETranslations.global_view_in_blockchain_explorer,
    });

  it.each([ESwapTwapOrderStatus.OPEN, ESwapTwapOrderStatus.PARTIALLY_FILLED])(
    'shows executed amounts in the header and a reversible average below progress for %s orders',
    async (status) => {
      const lookup = jest
        .spyOn(axios, 'post')
        .mockResolvedValueOnce(cowResponse([cowEvent]));
      const isOpen = status === ESwapTwapOrderStatus.OPEN;
      const order = {
        ...mockOrder,
        createTxId: cowEvent.txHash,
        cowTwapHash: cowEvent.hash,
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
      const sold = screen.getByText('-0.002');
      expect(received.nextElementSibling?.textContent).toBe('USDC');
      expect(sold.nextElementSibling?.textContent).toBe('WETH');
      expect(received.parentElement?.nextElementSibling).toBe(
        sold.parentElement,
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
      const stats = progress.nextElementSibling;
      expect(stats?.textContent).toContain(
        `${ETranslations.swap_twap_avg_price__title}1 WETH = 1,510.007 USDC`,
      );
      expect(stats?.textContent).toContain(
        `${ETranslations.swap_twap_price_protection__title}1 WETH ≥ 1,500 USDC`,
      );
      const surplus = screen.getByText(ETranslations.swap_twap_surplus__title);
      expect(stats?.contains(surplus)).toBe(true);
      const info = screen.getByRole('button', {
        name: ETranslations.swap_twap_surplus__title,
      });
      expect(info.parentElement).toBe(surplus.parentElement);
      expect(
        screen.queryByText(ETranslations.swap_twap_surplus__desc),
      ).toBeNull();
      fireEvent.click(info);
      expect(
        screen.getByText(ETranslations.swap_twap_surplus__desc),
      ).toBeTruthy();
      fireEvent.click(info);
      expect(stats?.contains(screen.getByText('+0.66%'))).toBe(true);
      expect(stats?.textContent).toContain(
        `${ETranslations.tx_confirm_order_valid_until__title}${formatDate(new Date(state.endTime * 1000))}`,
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
      expect(
        screen.queryByText(ETranslations.swap_twap_parts_left_stay__desc),
      ).toBeNull();
      expect(
        screen.queryByText(ETranslations.swap_twap_next_part__title),
      ).toBeNull();
      if (isOpen) {
        expect(screen.queryByText(ETranslations.global_support)).toBeNull();
        expect(
          screen.queryByText('0.002 / 0.004', { exact: false }),
        ).toBeNull();
        expect(screen.getByTestId('swap-twap-detail-cancel-btn')).toBeTruthy();
      } else {
        expect(screen.getByText(ETranslations.global_support)).toBeTruthy();
        expect(
          screen.getByText(ETranslations.Limit_order_status_cancelled),
        ).toBeTruthy();
      }
      fireEvent.click(screen.getByText('1 WETH = 1,510.007 USDC'));
      expect(stats?.contains(screen.getByText('+0.66%'))).toBe(true);
      fireEvent.click(screen.getByText('1 USDC = 0.0006622 WETH'));
      expect(screen.getByText('1 WETH = 1,510.007 USDC')).toBeTruthy();

      expect(openUrlExternal).not.toHaveBeenCalled();
      fireEvent.click(explorerButton());
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(lookup).toHaveBeenCalledWith(
        'https://programmatic-orders.cow.fi/',
        expect.objectContaining({
          variables: {
            chainId: 1,
            hash: cowEvent.hash,
            txHash: cowEvent.txHash,
          },
        }),
        expect.anything(),
      );
      expect(openUrlExternal).toHaveBeenCalledWith(
        `https://explorer.cow.fi/twap/${cowEvent.eventId}`,
      );
    },
  );

  async function renderExplorerOrder(chainId = 1) {
    mockSnapshot = {
      ...mockOrder,
      networkId: `evm--${chainId}`,
      createTxId: cowEvent.txHash,
      lastState: {
        ...confirmedSchedule(mockOrder),
        singleOrderHash: cowEvent.hash,
      },
    };
    mockInitialOrder = mockSnapshot;
    const view = render(<TwapOrderDetailModal />);
    await act(async () => {});
    return view;
  }

  it.each([
    [8453, 'base'],
    [42_161, 'arb1'],
  ] as const)(
    'opens the TWAP on the correct CoW network for %i',
    async (chainId, prefix) => {
      const lookup = jest
        .spyOn(axios, 'post')
        .mockResolvedValueOnce(cowResponse([{ ...cowEvent, chainId }]));
      await renderExplorerOrder(chainId);
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(openUrlExternal).not.toHaveBeenCalled();
      fireEvent.click(explorerButton());
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(openUrlExternal).toHaveBeenCalledWith(
        `https://explorer.cow.fi/${prefix}/twap/${cowEvent.eventId}`,
      );
    },
  );

  it.each([{ createTxId: 123 }, { cowTwapHash: [cowEvent.hash] }])(
    'keeps invalid remote hashes out of the CoW lookup (%j)',
    async (invalid) => {
      const lookup = jest
        .spyOn(axios, 'post')
        .mockResolvedValue(cowResponse([]));
      mockSnapshot = {
        ...mockOrder,
        createTxId: cowEvent.txHash,
        cowTwapHash: cowEvent.hash,
      };
      Object.assign(mockSnapshot, invalid);
      mockInitialOrder = mockSnapshot;
      await act(async () => {
        render(<TwapOrderDetailModal />);
      });
      expect(
        screen.getByText(mockOrder.networkId).nextElementSibling,
      ).toBeNull();
      expect(lookup).not.toHaveBeenCalled();
    },
  );

  it.each<[string, (typeof cowEvent)[]]>([
    ['not indexed', []],
    ['ambiguous', [cowEvent, cowEvent]],
    ['wrong chain', [{ ...cowEvent, chainId: 8453 }]],
    ['wrong schedule', [{ ...cowEvent, hash: cowEvent.txHash }]],
    ['wrong transaction', [{ ...cowEvent, txHash: cowEvent.hash }]],
    ['invalid event ID', [{ ...cowEvent, eventId: '../orders/invalid' }]],
  ])('omits the link when the CoW result is %s', async (_reason, items) => {
    jest.spyOn(axios, 'post').mockResolvedValueOnce(cowResponse(items));
    await renderExplorerOrder();
    expect(
      screen.queryByRole('button', {
        name: ETranslations.global_view_in_blockchain_explorer,
      }),
    ).toBeNull();
    expect(openUrlExternal).not.toHaveBeenCalled();
    expect(Toast.error).not.toHaveBeenCalled();
  });

  it('reuses the link across polls and hides it while a changed transaction is resolved', async () => {
    const next = Promise.withResolvers<ReturnType<typeof cowResponse>>();
    const lookup = jest
      .spyOn(axios, 'post')
      .mockResolvedValueOnce(cowResponse([cowEvent]))
      .mockReturnValueOnce(next.promise);
    await renderExplorerOrder();
    await poll();
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(explorerButton()).toBeTruthy();

    const updated = {
      ...cowEvent,
      txHash: `0x${'c'.repeat(64)}`,
      eventId: '2'.repeat(75),
    };
    mockSnapshot = { ...mockSnapshot, createTxId: updated.txHash };
    await poll();
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByRole('button', {
        name: ETranslations.global_view_in_blockchain_explorer,
      }),
    ).toBeNull();
    await act(async () => {
      next.resolve(cowResponse([updated]));
    });
    expect(openUrlExternal).not.toHaveBeenCalled();
    fireEvent.click(explorerButton());
    expect(openUrlExternal).toHaveBeenCalledWith(
      `https://explorer.cow.fi/twap/${updated.eventId}`,
    );
  });

  it('silently retries a failed lookup on reopening the same order', async () => {
    const lookup = jest
      .spyOn(axios, 'post')
      .mockRejectedValueOnce(new OneKeyLocalError('offline'))
      .mockResolvedValueOnce(cowResponse([cowEvent]));
    const first = await renderExplorerOrder();
    expect(
      screen.queryByRole('button', {
        name: ETranslations.global_view_in_blockchain_explorer,
      }),
    ).toBeNull();
    expect(Toast.error).not.toHaveBeenCalled();
    first.unmount();
    await renderExplorerOrder();
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(openUrlExternal).not.toHaveBeenCalled();
    fireEvent.click(explorerButton());
    expect(openUrlExternal).toHaveBeenCalledWith(
      `https://explorer.cow.fi/twap/${cowEvent.eventId}`,
    );
  });

  it('cancels a pending lookup when leaving the order and never opens on its own', async () => {
    const lookup = Promise.withResolvers<ReturnType<typeof cowResponse>>();
    const request = jest
      .spyOn(axios, 'post')
      .mockReturnValueOnce(lookup.promise);
    const view = await renderExplorerOrder();
    expect(
      screen.queryByRole('button', {
        name: ETranslations.global_view_in_blockchain_explorer,
      }),
    ).toBeNull();
    view.unmount();
    expect(request.mock.calls[0][2]?.signal?.aborted).toBe(true);
    await act(async () => {
      lookup.resolve(cowResponse([cowEvent]));
    });
    expect(openUrlExternal).not.toHaveBeenCalled();
    expect(Toast.error).not.toHaveBeenCalled();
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
      const walletNotice = screen.queryByText(
        ETranslations.swap_twap_parts_left_stay__desc,
      );
      if (status === ESwapTwapOrderStatus.EXPIRED) {
        expect(cancelledTitle).toBeNull();
        expect(walletNotice).toBeNull();
        expect(
          screen.getByText(ETranslations.Limit_order_status_expired),
        ).toBeTruthy();
        expect(
          screen.getByText(ETranslations.swap_twap_parts_filled__desc),
        ).toBeTruthy();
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
    const sold = screen.getByText('-0.5');
    expect(sold.parentElement?.previousElementSibling?.textContent).toBe(
      '–USDC',
    );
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
    expect(screen.getByText('1 USDC ≤ 1.25 USDT')).toBeTruthy();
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
    expect(screen.getByText('1 PEPE ≥ 0.00001 USDC')).toBeTruthy();
    expect(screen.getByText('1 PEPE = 0.000012 USDC')).toBeTruthy();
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
        screen.getByText('1 XYZ = 0.000000000000000000001 USDC'),
      ).toBeTruthy();
    },
  );

  it('keeps fill badges on each part and shows only progress for the filled order', async () => {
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
    expect(
      screen.getByText(ETranslations.swap_twap_parts_filled__desc),
    ).toBeTruthy();
    expect(
      screen.getAllByText(ETranslations.Limit_order_status_filled),
    ).toHaveLength(state.numberOfParts);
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
