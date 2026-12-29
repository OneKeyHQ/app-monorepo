/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import SwapSwapMbContainer from './SwapSwapMbContainer';

let mockRowLayout: ((event: unknown) => void) | undefined;
let mockTab = 'swap';
let mockTablet = false;
let mockOpenProviderList: (() => void) | undefined;
let mockListsLimitOrders: boolean | undefined;
let mockRefreshesLimitOrders: boolean | undefined;
let mockIsFocused = true;

function mockView(testID?: string) {
  return ({
    children,
    onLayout,
  }: {
    children?: ReactNode;
    onLayout?: (event: unknown) => void;
  }) => {
    if (testID && onLayout) mockRowLayout = onLayout;
    return <div data-testid={testID}>{children}</div>;
  };
}

jest.mock('@onekeyhq/components', () => ({
  EPageType: { modal: 'modal' },
  isNativeTablet: () => mockTablet,
  Keyboard: { AwareScrollView: mockView() },
  XStack: mockView('row'),
  YStack: mockView(),
  useScrollContentTabBarOffset: () => 0,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapTypeSwitchAtom: () => [mockTab],
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockIsFocused,
}));
jest.mock('../../hooks/useSwapLimitOrdersVisibilityRefresh', () => ({
  useSwapLimitOrdersVisibilityRefresh: ({ enabled }: { enabled: boolean }) => {
    mockRefreshesLimitOrders = enabled;
  },
}));
jest.mock('./SwapQuoteResult', () => ({
  __esModule: true,
  default: ({ onOpenProviderList }: { onOpenProviderList?: () => void }) => {
    mockOpenProviderList = onOpenProviderList;
    return null;
  },
}));
jest.mock('./SwapAmountKeypadContext', () => ({
  useSwapAmountKeypadPane: () => ({ keypadStore: {} }),
}));
jest.mock('./SwapHistoryTradeAgainContext', () => ({
  useSwapHistoryScrollToTop: () => undefined,
}));
jest.mock('../../components/LimitDesktopOrderPanel', () => () => (
  <div data-testid="orders" />
));
jest.mock('../../components/SwapProviderListPanel', () => () => (
  <div data-testid="providers" />
));
jest.mock('../../components/SwapOrderTypeSelect', () => () => null);
jest.mock('../../components/SwapRecentTokenPairsGroup', () => () => null);
jest.mock('../../components/SwapThirdPartyNotice', () => ({
  SwapThirdPartyNotice: () => null,
}));
jest.mock('./LimitInfoContainer', () => () => null);
jest.mock('./SwapAmountKeypad', () => ({
  SwapKeypadForm: ({
    enabled = true,
    children,
  }: {
    enabled?: boolean;
    children: ReactNode;
  }) => <div data-testid={enabled ? 'keypad-form' : undefined}>{children}</div>,
}));
jest.mock('./SwapActionsState', () => () => null);
jest.mock('./SwapAlertContainer', () => () => null);
jest.mock('./SwapProTabListContainer', () => ({
  __esModule: true,
  default: ({ showLimitOrders }: { showLimitOrders?: boolean }) => {
    mockListsLimitOrders = showLimitOrders;
    return null;
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('./SwapQuoteInput', () => () => <input data-testid="pay" />);
jest.mock('./SwapQuoteStockMarketStatusAlert', () => ({
  SwapQuoteStockMarketStatusAlert: () => null,
}));
jest.mock('./SwapTipsContainer', () => () => null);

const openProviderList = jest.fn();

const TABLET_PANE = { isHidden: false, isEven: true, topInset: 64 };
const UPRIGHT_TABLET_PANE = { isHidden: true, isEven: true, topInset: 0 };

function renderContainer(
  tab: ESwapTabSwitchType,
  pane: Record<string, unknown> | null = TABLET_PANE,
) {
  mockTab = tab;
  const Container = SwapSwapMbContainer as unknown as (
    props: Record<string, unknown>,
  ) => ReactNode;
  const view = render(
    <Container
      alerts={{ states: [] }}
      onOpenProviderList={openProviderList}
      pane={pane ?? undefined}
    />,
  );
  act(() => mockRowLayout?.({ nativeEvent: { layout: { width: 1200 } } }));
  return view;
}

describe('the provider list beside the swap form', () => {
  it.each([ESwapTabSwitchType.SWAP, ESwapTabSwitchType.BRIDGE])(
    'lists the providers beside %s, so its quote row need not open them',
    (tab) => {
      expect(renderContainer(tab).queryByTestId('providers')).not.toBeNull();
      expect(mockOpenProviderList).toBeUndefined();
    },
  );

  it('shows Limit orders beside the form, so the Limit quote row still opens the providers', () => {
    const view = renderContainer(ESwapTabSwitchType.LIMIT);
    expect(view.queryByTestId('orders')).not.toBeNull();
    expect(mockOpenProviderList).toBe(openProviderList);
  });

  it('opens the providers from the quote row while the panel is hidden', () => {
    renderContainer(ESwapTabSwitchType.SWAP, UPRIGHT_TABLET_PANE);
    expect(mockOpenProviderList).toBe(openProviderList);
  });
});

describe('the lists below the swap form', () => {
  beforeEach(() => {
    mockIsFocused = true;
  });

  it.each([ESwapTabSwitchType.SWAP, ESwapTabSwitchType.BRIDGE])(
    'fetch the limit orders anew each time a tablet comes back to %s',
    (tab) => {
      renderContainer(tab, UPRIGHT_TABLET_PANE);
      expect(mockRefreshesLimitOrders).toBe(true);
      mockIsFocused = false;
      renderContainer(tab, UPRIGHT_TABLET_PANE);
      expect(mockRefreshesLimitOrders).toBe(false);
    },
  );

  it('leave that to the page on the Limit tab', () => {
    renderContainer(ESwapTabSwitchType.LIMIT);
    expect(mockRefreshesLimitOrders).toBe(false);
  });

  it.each([
    ESwapTabSwitchType.SWAP,
    ESwapTabSwitchType.BRIDGE,
    ESwapTabSwitchType.LIMIT,
  ])('hold the limit orders on a tablet in %s, turned either way', (tab) => {
    renderContainer(tab);
    expect(mockListsLimitOrders).toBe(true);
    renderContainer(tab, UPRIGHT_TABLET_PANE);
    expect(mockListsLimitOrders).toBe(true);
  });

  it.each([
    ['phones', null],
    ['foldables', { isHidden: false, isEven: false, topInset: 0 }],
  ])('stay as they are on %s', (_device, pane) => {
    renderContainer(ESwapTabSwitchType.SWAP, pane as never);
    expect(mockListsLimitOrders).toBeFalsy();
    expect(mockRefreshesLimitOrders).toBe(false);
  });
});

it('lifts only the single-column phone form, including a folded phone', () => {
  const view = renderContainer(ESwapTabSwitchType.SWAP, {
    isEven: false,
    isHidden: false,
    topInset: 0,
  });
  expect(view.queryByTestId('keypad-form')).toBeNull();
  const input = view.getByTestId('pay');
  input.focus();
  act(() => mockRowLayout?.({ nativeEvent: { layout: { width: 360 } } }));
  expect(view.getByTestId('pay')).toBe(input);
  expect(view.getByTestId('keypad-form')).toBeTruthy();
  act(() => mockRowLayout?.({ nativeEvent: { layout: { width: 1200 } } }));
  expect(view.queryByTestId('keypad-form')).toBeNull();
  expect(view.getByTestId('pay')).toBe(input);
  expect(document.activeElement).toBe(input);
});

it('keeps tablet modals without a pane on the tablet keypad', () => {
  mockTablet = true;
  try {
    const view = renderContainer(ESwapTabSwitchType.SWAP, null);
    expect(view.queryByTestId('keypad-form')).toBeNull();
  } finally {
    mockTablet = false;
  }
});

it.each([ESwapTabSwitchType.SWAP, ESwapTabSwitchType.LIMIT])(
  'leaves a tablet in %s alone even without a side panel',
  (tab) => {
    const view = renderContainer(tab, UPRIGHT_TABLET_PANE);
    expect(view.queryByTestId('keypad-form')).toBeNull();
  },
);
