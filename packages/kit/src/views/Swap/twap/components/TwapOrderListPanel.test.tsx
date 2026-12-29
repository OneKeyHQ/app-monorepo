/** @jest-environment jsdom */
import type { JSX, PropsWithChildren } from 'react';

import {
  act,
  fireEvent,
  render as renderComponent,
  screen,
} from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import enUS from '@onekeyhq/shared/src/locale/json/en_US.json';
import {
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
  type ISwapTwapLocalOrder,
} from '@onekeyhq/shared/types/swap/twapTypes';

import { resolveTwapEffectiveOrderState } from '../utils/twapDisplayUtils';

import { TwapOrderList, TwapOrderListDialogBody } from './TwapOrderListPanel';

let mockSmallScreen = false;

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
    flexShrink,
    numberOfLines,
    adjustsFontSizeToFit,
    ellipsizeMode,
  }: PropsWithChildren<{
    color?: string;
    flexShrink?: number;
    numberOfLines?: number;
    adjustsFontSizeToFit?: boolean;
    ellipsizeMode?: string;
  }>) => (
    <span
      data-color={color}
      data-shrink={flexShrink}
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
    Button: Box,
    Spinner: () => <span>loading</span>,
    ScrollView: Box,
    SegmentControl: ({ value }: { value: string }) => (
      <span data-testid="selected-tab">{value}</span>
    ),
    Notice: ({ title }: { title: string }) => <div>{title}</div>,
    Progress: ({ value, minWidth }: { value: number; minWidth?: number }) => (
      <progress max={100} value={value} data-min-width={minWidth} />
    ),
    SizableText: Text,
    XStack: Box,
    YStack: Box,
    useMedia: () => ({ gtMd: false, sm: mockSmallScreen }),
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

function render(ui: JSX.Element) {
  return renderComponent(ui, {
    wrapper: ({ children }) => (
      <IntlProvider locale="en" messages={enUS}>
        <>{children}</>
      </IntlProvider>
    ),
  });
}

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
  afterEach(() => {
    mockSmallScreen = false;
  });

  it('offers retry in the empty history dialog and replaces it while resolving', () => {
    const onRetry = jest.fn();
    const props = {
      openOrders: [],
      historyOrders: [],
      onOrderPress: jest.fn(),
      onRetry,
    };
    const { rerender } = render(
      <TwapOrderListDialogBody {...props} loading={false} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    rerender(<TwapOrderListDialogBody {...props} loading />);
    expect(screen.queryByText('Retry')).toBeNull();
    expect(screen.getByText('loading')).toBeTruthy();
  });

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
    expect(screen.getByRole('button').textContent).toContain('Cancelling');
  });

  it.each([
    [true, '+987.65M', 'Sold 3.33K of 5K USDC'],
    [false, '+987,654,321.1234', 'Sold 3,333.3333 of 5,000 USDC'],
  ] as const)(
    'keeps the original order when compact display is %s',
    (smallScreen, receipt, sold) => {
      mockSmallScreen = smallScreen;
      const base = {
        ...order,
        fromToken: order.toToken,
        toToken: { ...order.fromToken, symbol: 'WrappedBitcoin', decimals: 6 },
        fromTokenAmount: '5000',
        numberOfParts: 3,
      };
      const state = resolveTwapEffectiveOrderState(base);
      state.filledParts = 2;
      state.executedSellAmount = '3333333300';
      state.executedBuyAmount = '987654321123400';
      const item = { ...base, lastState: state };
      const onPress = jest.fn();
      render(
        <TwapOrderList
          type="open"
          orders={[item]}
          loading={false}
          onOrderPress={onPress}
        />,
      );
      for (const symbol of screen.getAllByText('WrappedBitcoin')) {
        expect(symbol.getAttribute('data-lines')).toBe('1');
        expect(symbol.getAttribute('data-ellipsis')).toBe(
          smallScreen ? 'middle' : 'tail',
        );
        expect(symbol.getAttribute('data-auto-size')).not.toBe('true');
      }
      expect(screen.getByText(receipt).getAttribute('data-lines')).toBe('1');
      expect(screen.getByText(sold).getAttribute('data-lines')).toBe(
        smallScreen ? '1' : '2',
      );
      expect(screen.getByText('67%')).toBeTruthy();
      fireEvent.click(screen.getByText(receipt));
      expect(onPress).toHaveBeenCalledWith(item);
    },
  );

  it('keeps only the compact plan for an unfilled mobile order', () => {
    mockSmallScreen = true;
    render(
      <TwapOrderList
        type="open"
        orders={[{ ...order, fromTokenAmount: '1234567' }]}
        loading={false}
        onOrderPress={jest.fn()}
      />,
    );
    expect(screen.getByText('Planned sale: 1.23M WETH')).toBeTruthy();
    expect(screen.queryByText(/^\+/)).toBeNull();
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
        'Ethereum',
        '+2.02USDC',
        'Sold 0.001333 of 0.004 WETH',
        '67%',
        'Insufficient WETH balance',
      ].join(''),
    );
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('67');
    expect(screen.getByText('67%').getAttribute('data-color')).toBe(
      '$textSubdued',
    );
    expect(screen.getByText('+2.02').getAttribute('data-color')).toBe(
      '$textSuccess',
    );
    fireEvent.click(screen.getByText('Ethereum'));
    expect(onPress).toHaveBeenCalledWith(item);
  });

  it('counts skipped parts in mobile progress without adding a label to the planned sale', () => {
    mockSmallScreen = true;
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
        'Ethereum',
        'Planned sale: 0.004 WETH',
        '50%',
      ].join(''),
    );
    expect(card.querySelector('[data-color="$textSuccess"]')).toBeNull();
    expect(screen.getByRole('progressbar').getAttribute('data-min-width')).toBe(
      '0',
    );
    const percentage = screen.getByText('50%');
    expect(percentage.getAttribute('data-shrink')).toBe('0');
    expect(percentage.getAttribute('data-lines')).toBe('1');
  });

  it.each([
    [1, '2e15', '3020014', '+3.02'],
    [1, '0', '0', '–'],
    [0, '0', '3020014', '+3.02'],
  ] as const)(
    'keeps known fills when amounts arrive separately (fills %s, sold %s, received %s)',
    (filledParts, executedSellAmount, executedBuyAmount, receipt) => {
      const state = {
        ...resolveTwapEffectiveOrderState(order),
        filledParts,
        executedSellAmount,
        executedBuyAmount,
        parts: [],
      };
      render(
        <TwapOrderList
          type="open"
          orders={[{ ...order, lastState: state }]}
          loading={false}
          onOrderPress={jest.fn()}
        />,
      );
      expect(screen.getByText('Sold – of 0.004 WETH')).toBeTruthy();
      expect(screen.getByText(receipt)).toBeTruthy();
      expect(screen.getByText(filledParts ? '50%' : '0%')).toBeTruthy();
    },
  );

  it('treats a filled part as fill evidence before aggregate fill fields arrive', () => {
    const state = resolveTwapEffectiveOrderState(order);
    state.parts[0].status = ESwapTwapPartStatus.FILLED;
    render(
      <TwapOrderList
        type="open"
        orders={[{ ...order, lastState: state }]}
        loading={false}
        onOrderPress={jest.fn()}
      />,
    );
    expect(screen.getByText('Sold – of 0.004 WETH')).toBeTruthy();
    expect(screen.getByText('–')).toBeTruthy();
    expect(screen.getByText('0%')).toBeTruthy();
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
      'Partially filled',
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
      'Partially filled',
      '2000000000000000',
      '3020014',
      '-0.002',
      '+3.02',
    ],
    [
      ESwapTwapOrderStatus.PARTIALLY_FILLED,
      'Partially filled',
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
    [ESwapTwapOrderStatus.EXPIRED, 'Expired', '0', '0', '0', '0'],
    [ESwapTwapOrderStatus.CANCELLED, 'Cancelled', '0', '0', '0', '0'],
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
