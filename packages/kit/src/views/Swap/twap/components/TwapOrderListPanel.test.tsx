/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
  type ISwapTwapLocalOrder,
} from '@onekeyhq/shared/types/swap/twapTypes';

import { resolveTwapEffectiveOrderState } from '../utils/twapDisplayUtils';

import { TwapOrderList, TwapOrderListDialogBody } from './TwapOrderListPanel';

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: (
      { id }: { id: string },
      values?: {
        sold?: string;
        total?: string;
        count?: number;
        amount?: string;
      },
    ) => {
      if (id === ETranslations.swap_twap_history_sold_none__desc) {
        return `Sold ${values?.sold} of ${values?.total}`;
      }
      if (id === ETranslations.swap_twap_planned_sell__desc) {
        return `Planned sale: ${values?.amount}`;
      }
      if (id === ETranslations.swap_twap_skipped_count__desc) {
        return `${values?.count} skipped`;
      }
      return id;
    },
  }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    onPress,
  }: PropsWithChildren<{ onPress?: () => void }>) =>
    onPress ? (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ) : (
      <div>{children}</div>
    );
  const Text = ({
    children,
    color,
    numberOfLines,
    adjustsFontSizeToFit,
    ellipsizeMode,
  }: PropsWithChildren<{
    color?: string;
    numberOfLines?: number;
    adjustsFontSizeToFit?: boolean;
    ellipsizeMode?: string;
  }>) => (
    <span
      data-color={color}
      data-lines={numberOfLines}
      data-auto-size={adjustsFontSizeToFit}
      data-ellipsis={ellipsizeMode}
    >
      {children}
    </span>
  );
  return {
    Badge: Object.assign(Box, { Text }),
    Heading: Box,
    ScrollView: Box,
    SegmentControl: ({ value }: { value: string }) => (
      <span data-testid="selected-tab">{value}</span>
    ),
    Notice: ({ title }: { title: string }) => <div>{title}</div>,
    Progress: ({ value }: { value: number }) => (
      <progress max={100} value={value} />
    ),
    SizableText: Text,
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ gtMd: false }),
  };
});
jest.mock('../../components/SwapOrdersEmpty', () => ({
  SwapOrdersEmpty: () => null,
}));
jest.mock('../../components/SwapOrderTabsPanel', () => ({}));
jest.mock('../../components/SwapTxHistoryAvatar', () => ({
  SwapTxHistoryAvatar: ({
    fromUri,
    toUri,
  }: {
    fromUri: string;
    toUri: string;
  }) => <span>{`${fromUri} / ${toUri}`}</span>,
}));

const LOCAL_WETH_LOGO = 'https://uni.onekey-asset.com/static/token/weth.png';
const LOCAL_USDC_LOGO = 'https://uni.onekey-asset.com/static/token/usdc.png';
const INDEXED_WETH_LOGO =
  'https://common.onekey-asset.com/token/evm-1/weth.png';

const order: ISwapTwapLocalOrder = {
  id: 'order-1',
  networkId: 'evm--1',
  userAddress: '0x1234',
  twapSalt: 'salt',
  twapStaticInput: 'input',
  createTxId: '0xcreate',
  createdAt: 1_700_000_000_000,
  fromToken: {
    networkId: 'evm--1',
    symbol: 'WETH',
    decimals: 18,
    contractAddress: '0x01',
    logoURI: LOCAL_WETH_LOGO,
  },
  toToken: {
    networkId: 'evm--1',
    symbol: 'USDC',
    decimals: 6,
    contractAddress: '0x02',
    logoURI: LOCAL_USDC_LOGO,
  },
  fromTokenAmount: '0.004',
  numberOfParts: 2,
  timeBetweenParts: 3600,
};

describe('TWAP open orders', () => {
  it('selects the original dialog history and renders a single cancelling row after Done', () => {
    const onOrderPress = jest.fn<void, [ISwapTwapLocalOrder, () => void]>();
    const { rerender } = render(
      <TwapOrderListDialogBody
        openOrders={[order]}
        historyOrders={[]}
        loading={false}
        onOrderPress={onOrderPress}
      />,
    );
    fireEvent.click(screen.getByRole('button'));
    const [selected, viewHistory] = onOrderPress.mock.calls[0];
    expect(selected).toBe(order);
    act(() => {
      viewHistory();
    });
    rerender(
      <TwapOrderListDialogBody
        openOrders={[]}
        historyOrders={[{ ...order, manualCancel: true }]}
        loading={false}
        onOrderPress={onOrderPress}
      />,
    );
    expect(screen.getByTestId('selected-tab').textContent).toBe('history');
    expect(screen.getByRole('button').textContent).toContain(
      ETranslations.swap_history_status_cancelling,
    );
  });

  it('shows actual amounts, counts skipped parts in progress and keeps the warning', () => {
    const base = { ...order, numberOfParts: 3 };
    const state = resolveTwapEffectiveOrderState(base);
    state.parts[0].status = ESwapTwapPartStatus.FILLED;
    state.parts[1].status = ESwapTwapPartStatus.SKIPPED;
    state.filledParts = 1;
    state.executedSellAmount = state.partSellAmount;
    state.executedBuyAmount = '2020000';
    const item = { ...base, lastState: state };
    const onPress = jest.fn();
    render(
      <TwapOrderList
        type="open"
        orders={[item]}
        loading={false}
        warningsByOrderId={{
          [item.id]: {
            kind: 'balance',
            partNumber: 3,
            deadline: 1_700_007_200,
            deficitDisplayAmount: '0.001',
            plannedDisplayAmount: '0.001333',
            deficit: '1000000000000000',
          },
        }}
        onOrderPress={onPress}
      />,
    );
    const card = screen.getByRole('button');
    expect(card.textContent).toBe(
      [
        `${LOCAL_WETH_LOGO} / ${LOCAL_USDC_LOGO}`,
        'WETH→USDC',
        'Ethereum · 1 skipped',
        '+2.02USDC',
        'Sold 0.001333 of 0.004 WETH',
        '67%',
        ETranslations.swap_page_toast_insufficient_balance_title,
      ].join(''),
    );
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('67');
    expect(screen.getByText('67%').getAttribute('data-color')).toBe(
      '$textSubdued',
    );
    expect(screen.getByText('+2.02').getAttribute('data-color')).toBe(
      '$textSuccess',
    );
    fireEvent.click(screen.getByText('Ethereum · 1 skipped'));
    expect(onPress).toHaveBeenCalledWith(item);
  });

  it('shows only the planned amount until the first sale, even after a skip', () => {
    const state = resolveTwapEffectiveOrderState(order);
    state.parts[0].status = ESwapTwapPartStatus.SKIPPED;
    render(
      <TwapOrderList
        type="open"
        orders={[{ ...order, lastState: state }]}
        loading={false}
        onOrderPress={jest.fn()}
      />,
    );
    const card = screen.getByRole('button');
    expect(card.textContent).toBe(
      [
        `${LOCAL_WETH_LOGO} / ${LOCAL_USDC_LOGO}`,
        'WETH→USDC',
        'Ethereum · 1 skipped',
        'Planned sale: 0.004 WETH',
        '50%',
      ].join(''),
    );
    expect(card.querySelector('[data-color="$textSuccess"]')).toBeNull();
  });

  it('drops untrusted external token logo URLs in order rows', () => {
    const item = {
      ...order,
      toToken: {
        ...order.toToken,
        logoURI: 'https://evil.example/track-to.png',
      },
      lastState: {
        ...resolveTwapEffectiveOrderState(order),
        fromTokenInfo: {
          networkId: order.networkId,
          logoURI: 'https://evil.example/track-from.png',
        },
        toTokenInfo: {
          networkId: order.networkId,
          logoURI: 'http://uni.onekey-asset.com/insecure.png',
        },
      },
    };
    render(
      <TwapOrderList
        type="open"
        orders={[item]}
        loading={false}
        onOrderPress={jest.fn()}
      />,
    );
    expect(
      screen.getByText(`${LOCAL_WETH_LOGO} / `, {
        normalizer: (text) => text,
      }),
    ).toBeTruthy();
  });
});

describe('TWAP order history', () => {
  it('keeps long pairs, badges and amounts on one line at their original font size', () => {
    const item = {
      ...order,
      fromToken: { ...order.fromToken, symbol: 'WrappedStETH' },
      toToken: { ...order.toToken, symbol: 'WrappedBitcoin' },
      lastState: {
        ...resolveTwapEffectiveOrderState(order),
        status: ESwapTwapOrderStatus.PARTIALLY_FILLED,
        executedSellAmount: '12345678000000000000000000',
        executedBuyAmount: '987654321000000',
      },
    };
    render(
      <TwapOrderList
        type="history"
        orders={[item]}
        loading={false}
        onOrderPress={jest.fn()}
      />,
    );
    for (const value of [
      'WrappedStETH',
      'WrappedBitcoin',
      ETranslations.Limit_order_history_status_partially_filled,
      '+987,654,321',
      '-12,345,678',
    ]) {
      for (const text of screen.getAllByText(value)) {
        expect(text.getAttribute('data-lines')).toBe('1');
        expect(text.getAttribute('data-auto-size')).not.toBe('true');
        expect(text.getAttribute('data-ellipsis') ?? 'tail').toBe('tail');
      }
    }
  });

  it.each([
    [
      ESwapTwapOrderStatus.PARTIALLY_FILLED,
      ETranslations.Limit_order_history_status_partially_filled,
      '2000000000000000',
      '3020014',
      '-0.002',
      '+3.02',
    ],
    [
      ESwapTwapOrderStatus.PARTIALLY_FILLED,
      ETranslations.Limit_order_history_status_partially_filled,
      '-1000000000000000000',
      '-1000000',
      '–',
      '–',
    ],
    [
      ESwapTwapOrderStatus.FILLED,
      undefined,
      '4000000000000000',
      '6040000',
      '-0.004',
      '+6.04',
    ],
    [
      ESwapTwapOrderStatus.EXPIRED,
      ETranslations.Limit_order_status_expired,
      '0',
      '0',
      '0',
      '0',
    ],
    [
      ESwapTwapOrderStatus.CANCELLED,
      ETranslations.Limit_order_status_cancelled,
      '0',
      '0',
      '0',
      '0',
    ],
  ] as const)(
    'shows the pair, network and executed amounts for a %s order',
    (status, label, executedSellAmount, executedBuyAmount, sold, received) => {
      const item = {
        ...order,
        lastState: {
          ...resolveTwapEffectiveOrderState(order),
          fromTokenInfo: {
            networkId: order.networkId,
            logoURI: INDEXED_WETH_LOGO,
          },
          status,
          executedSellAmount,
          executedBuyAmount,
        },
      };
      const onPress = jest.fn();
      render(
        <TwapOrderList
          type="history"
          orders={[item]}
          loading={false}
          onOrderPress={onPress}
        />,
      );
      expect(
        screen.getByText(`${INDEXED_WETH_LOGO} / ${LOCAL_USDC_LOGO}`),
      ).toBeTruthy();
      const arrow = screen.getByText('→');
      expect(arrow.previousElementSibling?.textContent).toBe('WETH');
      expect(arrow.nextElementSibling?.textContent).toBe('USDC');
      expect(arrow.parentElement?.nextElementSibling?.textContent).toBe(label);
      expect(screen.getByText('Ethereum')).toBeTruthy();
      const [incoming] = screen.getAllByText(received);
      expect(incoming.nextElementSibling?.textContent).toBe('USDC');
      expect(incoming.getAttribute('data-color')).toBe(
        received.startsWith('+') ? '$textSuccess' : '$textSubdued',
      );
      const outgoing = screen.getAllByText(sold).at(-1);
      expect(outgoing?.nextElementSibling?.textContent).toBe('WETH');
      fireEvent.click(incoming);
      expect(onPress).toHaveBeenCalledWith(item);
    },
  );
});
