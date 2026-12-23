/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import type {
  ITwapHistoryRecord,
  ITwapSliceFill,
} from '@onekeyhq/shared/types/hyperliquid/sdk';

import { MobileTwapOpenOrdersRow } from '../Components/MobileTwapOpenOrdersRow';

import { PerpTwapList } from './PerpTwapList';

const mockSwitchInstrument = jest.fn();
const mockActions = {
  current: {
    loadTwapData: jest.fn(),
    switchTradeInstrument: mockSwitchInstrument,
  },
};
const mockHistory: ITwapHistoryRecord = {
  twapId: 1,
  time: 1_718_000_180_000,
  status: { status: 'finished' },
  state: {
    user: '0xabc',
    coin: 'ETH',
    side: 'B',
    sz: '1',
    executedSz: '1',
    executedNtl: '2000',
    minutes: 5,
    randomize: false,
    reduceOnly: false,
    timestamp: 1_718_000_000_000,
    trigger: null,
    stopPx: null,
  },
};
let mockHistoryRows = [mockHistory];
let mockTwapOrders: { twapId: number; state: ITwapHistoryRecord['state'] }[] =
  [];
let mockFrontTab = ETabRoutes.Perp;
const mockNavigationListeners = new Set<() => void>();
const mockFill: ITwapSliceFill = {
  twapId: 1,
  fill: {
    coin: 'ETH',
    px: '2000',
    sz: '1',
    side: 'B',
    time: 1_718_000_180_000,
    startPosition: '0',
    dir: 'Open Long',
    closedPnl: '0',
    hash: '0x1234',
    oid: 1,
    tid: 1,
    crossed: false,
    fee: '0.01',
    feeToken: 'USDC',
    twapId: 1,
  },
};
const mockFills = { accountAddress: '0xabc', fills: [mockFill] };

jest.mock('@onekeyhq/components', () => {
  const Stack = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    XStack: Stack,
    YStack: Stack,
    Illustration: ({ name, size }: { name: string; size: number }) => (
      <span data-testid={name} data-size={size} />
    ),
    Button: Stack,
    SizableText: ({
      children,
      size,
      onPress,
    }: {
      children?: ReactNode;
      size?: string;
      onPress?: () => void;
    }) =>
      onPress ? (
        <button type="button" onClick={onPress}>
          {children}
        </button>
      ) : (
        <span data-size={size}>{children}</span>
      ),
    DashText: Stack,
    Divider: () => null,
    Tooltip: Stack,
    Popover: Stack,
    useMedia: () => ({ gtMd: false }),
    rootNavigationRef: {
      current: {
        getRootState: () => ({
          routes: [
            {
              name: ERootRoutes.Main,
              state: { index: 0, routes: [{ name: mockFrontTab }] },
            },
          ],
        }),
        addListener: (_event: string, listener: () => void) => {
          mockNavigationListeners.add(listener);
          return () => mockNavigationListeners.delete(listener);
        },
      },
    },
  };
});
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('react-intl', () => ({
  ...jest.requireActual<typeof import('react-intl')>('react-intl'),
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    simpleDb: {
      perp: { getExpectMaxBuilderFee: () => Promise.resolve(undefined) },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => mockActions,
  usePerpsTwapSliceFillsAtom: () => [mockFills],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [{ accountAddress: '0xabc' }],
  useSpotPairDisplayMapAtom: () => [{}],
  useSpotPairDisplayNameMapAtom: () => [{}],
}));
jest.mock('../../../hooks/useEnableTradingWithDepositFallback', () => ({
  useEnsureTradingEnabled: () => jest.fn(),
}));
jest.mock('../../../hooks/usePerpOrderInfoPanel', () => ({
  usePerpTwapHistoryViewAllUrl: () => ({ onViewAllUrl: jest.fn() }),
}));
jest.mock('../../../hooks/usePerpsAccountScopedActiveTwapOrders', () => ({
  usePerpsAccountScopedActiveTwapOrders: () => ({
    twapOrders: mockTwapOrders,
    historyRows: mockHistoryRows,
    activeRuntimeInfoById: new Map(),
  }),
}));
jest.mock('../Components/PerpDesktopEmptyState', () => ({
  PerpDesktopEmptyState: () => null,
}));
jest.mock('../Components/OrderInfoSubTabs', () => ({
  OrderInfoSubTabs: () => null,
}));
jest.mock('./CommonTableListView', () => ({
  CommonTableListView: <T,>({
    data,
    ListEmptyComponent,
    renderRow,
  }: {
    data: T[];
    ListEmptyComponent?: ReactNode;
    renderRow: (item: T, index: number) => ReactNode;
  }) => (
    <>
      {data.length === 0 ? ListEmptyComponent : null}
      {data.map((item, index) => (
        <div key={index}>{renderRow(item, index)}</div>
      ))}
    </>
  ),
}));

beforeEach(() => {
  mockSwitchInstrument.mockClear();
  mockHistoryRows = [mockHistory];
  mockTwapOrders = [];
  mockFrontTab = ETabRoutes.Perp;
});

it('stops the TWAP clocks behind another tab and catches up on return', async () => {
  jest.useFakeTimers({ now: mockHistory.state.timestamp + 10_000 });
  const order = { twapId: 1, state: mockHistory.state };
  mockTwapOrders = [order];
  const showTab = (tab: ETabRoutes) =>
    act(() => {
      mockFrontTab = tab;
      mockNavigationListeners.forEach((listener) => listener());
    });
  const screen = render(
    <>
      <MobileTwapOpenOrdersRow
        order={order}
        status="activated"
        onCancelOrder={jest.fn()}
      />
      <PerpTwapList />
    </>,
  );
  await act(async () => {
    await Promise.resolve();
  });
  const getRunningTimes = () =>
    screen
      .getAllByText(/^\d\d:\d\d:\d\d \//)
      .map((node) => node.textContent?.split(' / ')[0]);
  expect(getRunningTimes()).toEqual(['00:00:10', '00:00:10']);

  showTab(ETabRoutes.Home);
  act(() => jest.advanceTimersByTime(5000));
  expect(getRunningTimes()).toEqual(['00:00:10', '00:00:10']);
  showTab(ETabRoutes.Perp);
  expect(getRunningTimes()).toEqual(['00:00:15', '00:00:15']);
  act(() => jest.advanceTimersByTime(1000));
  expect(getRunningTimes()).toEqual(['00:00:16', '00:00:16']);
  screen.unmount();
  jest.useRealTimers();
});

it.each([
  ['@107', 'B', ETranslations.global_buy, ETranslations.perp_long],
  ['@107', 'A', ETranslations.global_sell, ETranslations.perp_short],
  ['PURR/USDC', 'B', ETranslations.global_buy, ETranslations.perp_long],
  ['PURR/USDC', 'A', ETranslations.global_sell, ETranslations.perp_short],
] as const)(
  'shows spot %s side=%s correctly in active orders and mixed history',
  async (coin, side, spotLabel, perpLabel) => {
    const state = { ...mockHistory.state, coin, side };
    mockHistoryRows = [
      { ...mockHistory, state },
      {
        ...mockHistory,
        twapId: 2,
        state: { ...mockHistory.state, side },
      },
    ];
    const screen = render(
      <>
        <MobileTwapOpenOrdersRow
          order={{ twapId: 1, state }}
          status="activated"
          onCancelOrder={jest.fn()}
        />
        <PerpTwapList isMobile initialTab="history" enabledTabs={['history']} />
      </>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      screen.getByText(
        `${ETranslations.perp_twap_order__title} / ${spotLabel}`,
      ),
    ).toBeTruthy();
    expect(screen.getByText(spotLabel)).toBeTruthy();
    expect(screen.getByText(perpLabel)).toBeTruthy();
  },
);

it('uses the mobile trading tab illustration and heading for empty TWAP history', async () => {
  mockHistoryRows = [];
  const screen = render(
    <PerpTwapList isMobile initialTab="history" enabledTabs={['history']} />,
  );
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByTestId('Orders').dataset.size).toBe('120');
  expect(
    screen.getByText(ETranslations.perp_no_twap_history__title).dataset.size,
  ).toBe('$headingMd');
});

it.each(['history', 'fills'] as const)(
  'delegates a %s symbol to the configured trading destination',
  async (tab) => {
    const switchDestination = jest.fn();
    const screen = render(
      <PerpTwapList
        isMobile
        initialTab={tab}
        enabledTabs={[tab]}
        onSwitchInstrument={switchDestination}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByText('ETH'));
    expect(switchDestination).toHaveBeenCalledWith('ETH');
    expect(mockSwitchInstrument).not.toHaveBeenCalled();
  },
);

it.each(['history', 'fills'] as const)(
  'switches from an embedded %s list without a modal callback',
  async (tab) => {
    const screen = render(
      <PerpTwapList isMobile initialTab={tab} enabledTabs={[tab]} />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByText('ETH'));
    expect(mockSwitchInstrument).toHaveBeenCalledWith({
      mode: 'perp',
      coin: 'ETH',
    });
  },
);
