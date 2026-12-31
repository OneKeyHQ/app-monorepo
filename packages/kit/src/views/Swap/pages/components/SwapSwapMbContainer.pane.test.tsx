/** @jest-environment jsdom */

import type { ReactNode, Ref } from 'react';

import { act, render } from '@testing-library/react';

import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import { createSwapAmountKeypadStore } from './SwapAmountKeypadContext';
import SwapSwapMbContainer from './SwapSwapMbContainer';

let mockRowLayout: ((event: unknown) => void) | undefined;
let mockFormSectionLayout: ((event: unknown) => void) | undefined;
let mockScrollHandler: ((event: unknown) => void) | undefined;
const mockScrollTo = jest.fn();
let mockKeypadStore = createSwapAmountKeypadStore();
let mockTab = 'swap';
let mockTablet = false;
let mockOpenProviderList: (() => void) | undefined;
let mockListsLimitOrders: boolean | undefined;
let mockRefreshesLimitOrders: boolean | undefined;
let mockIsFocused = true;
let mockBackPress: (() => boolean) | undefined;

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(value);
  } else {
    (ref as { current: T | null }).current = value;
  }
}

function mockView(testID?: string) {
  return ({
    children,
    onLayout,
    pt,
  }: {
    children?: ReactNode;
    onLayout?: (event: unknown) => void;
    pt?: string | number;
  }) => {
    if (testID && onLayout) mockRowLayout = onLayout;
    else if (pt === '$2.5' && onLayout) mockFormSectionLayout = onLayout;
    return <div data-testid={testID}>{children}</div>;
  };
}

jest.mock('@onekeyhq/components', () => {
  const { forwardRef } = jest.requireActual<typeof import('react')>('react');
  const AwareScrollView = forwardRef<
    { scrollTo: (...args: unknown[]) => void },
    { children?: ReactNode; onScroll?: (event: unknown) => void }
  >(function MockAwareScrollView({ children, onScroll }, ref) {
    mockScrollHandler = onScroll;
    return (
      <div
        ref={(node) =>
          assignRef(
            ref,
            node
              ? {
                  scrollTo: (...args: unknown[]) => {
                    mockScrollTo(...args);
                  },
                }
              : null,
          )
        }
      >
        {children}
      </div>
    );
  });
  return {
    EPageType: { modal: 'modal' },
    isNativeTablet: () => mockTablet,
    useBackHandler: (handler: () => boolean, enabled: boolean) => {
      mockBackPress = enabled ? handler : undefined;
    },
    Keyboard: { AwareScrollView },
    XStack: mockView('row'),
    YStack: mockView(),
    useScrollContentTabBarOffset: () => 0,
  };
});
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
  ...jest.requireActual<typeof import('./SwapAmountKeypadContext')>(
    './SwapAmountKeypadContext',
  ),
  useSwapAmountKeypadPane: () => ({ keypadStore: mockKeypadStore }),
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
  default: { isNative: true, isNativeAndroid: true },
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

it('uses Android Back to finish an active Limit edit before navigating away', () => {
  mockKeypadStore = createSwapAmountKeypadStore();
  const blur = jest.fn();
  mockIsFocused = true;
  renderContainer(ESwapTabSwitchType.LIMIT, null);
  expect(mockBackPress?.()).toBe(false);
  mockKeypadStore.setRaised(true, blur);
  expect(mockBackPress?.()).toBe(true);
  expect(blur).toHaveBeenCalledTimes(1);
  mockKeypadStore.setRaised(false);
  expect(mockBackPress?.()).toBe(false);
  mockIsFocused = false;
  renderContainer(ESwapTabSwitchType.LIMIT, null);
  expect(mockBackPress).toBeUndefined();
  mockIsFocused = true;
  renderContainer(ESwapTabSwitchType.SWAP, null);
  expect(mockBackPress).toBeUndefined();
});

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

describe('restoring a scrolled phone form when opening the keypad', () => {
  beforeEach(() => {
    mockScrollTo.mockClear();
    mockKeypadStore = createSwapAmountKeypadStore();
    mockFormSectionLayout = undefined;
    mockScrollHandler = undefined;
  });

  it.each([ESwapTabSwitchType.SWAP, ESwapTabSwitchType.BRIDGE])(
    'scrolls %s back to the form top and re-measures once scroll settles',
    (tab) => {
      const measure = jest.fn();
      mockKeypadStore.registerActionMeasurer(measure);
      const view = renderContainer(tab, null);
      act(() => {
        mockFormSectionLayout?.({ nativeEvent: { layout: { y: 0 } } });
        mockScrollHandler?.({ nativeEvent: { contentOffset: { y: 44 } } });
      });

      act(() => mockKeypadStore.revealForm());
      expect(mockScrollTo).toHaveBeenCalledTimes(1);
      expect(mockScrollTo).toHaveBeenCalledWith({ y: 0, animated: false });

      // Duplicate reveal on the same focus or quote refresh does not scroll again.
      act(() => mockKeypadStore.revealForm());
      view.rerender(
        <SwapSwapMbContainer
          {...({
            alerts: { states: [] },
            onOpenProviderList: openProviderList,
            quoteLoading: true,
          } as unknown as Parameters<typeof SwapSwapMbContainer>[0])}
        />,
      );
      act(() => mockKeypadStore.revealForm());
      expect(mockScrollTo).toHaveBeenCalledTimes(1);

      // Native settling scroll re-measures the form button position.
      act(() =>
        mockScrollHandler?.({ nativeEvent: { contentOffset: { y: 0 } } }),
      );
      expect(measure).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps an above-form tips banner untouched when un-scrolled and stops at the form top when scrolled past it', () => {
    renderContainer(ESwapTabSwitchType.SWAP, null);
    act(() => {
      mockFormSectionLayout?.({ nativeEvent: { layout: { y: 68 } } });
      mockScrollHandler?.({ nativeEvent: { contentOffset: { y: 24 } } });
    });

    // Still above the form top: collapsing the selector cannot push pay off screen.
    act(() => mockKeypadStore.revealForm());
    expect(mockScrollTo).not.toHaveBeenCalled();

    // Scrolled past the tips banner and into the selector: restores to form top (68), not 0.
    act(() =>
      mockScrollHandler?.({ nativeEvent: { contentOffset: { y: 112 } } }),
    );
    act(() => mockKeypadStore.revealForm());
    expect(mockScrollTo).toHaveBeenCalledTimes(1);
    expect(mockScrollTo).toHaveBeenCalledWith({ y: 68, animated: false });
  });

  it('does not scroll Limit, tablets, or unfolded dual-pane layouts', () => {
    // Limit on phone
    const view = renderContainer(ESwapTabSwitchType.LIMIT, null);
    act(() =>
      mockScrollHandler?.({ nativeEvent: { contentOffset: { y: 50 } } }),
    );
    act(() => mockKeypadStore.revealForm());
    expect(mockScrollTo).not.toHaveBeenCalled();
    view.unmount();

    // Tablet
    const tabletView = renderContainer(ESwapTabSwitchType.SWAP, TABLET_PANE);
    act(() =>
      mockScrollHandler?.({ nativeEvent: { contentOffset: { y: 50 } } }),
    );
    act(() => mockKeypadStore.revealForm());
    expect(mockScrollTo).not.toHaveBeenCalled();
    tabletView.unmount();

    // Foldable unfolded (showPane === true at width 1200)
    const foldable = renderContainer(ESwapTabSwitchType.SWAP, {
      isEven: false,
      isHidden: false,
      topInset: 0,
    });
    act(() =>
      mockScrollHandler?.({ nativeEvent: { contentOffset: { y: 50 } } }),
    );
    act(() => mockKeypadStore.revealForm());
    expect(mockScrollTo).not.toHaveBeenCalled();

    // Folding into single-column (width 360) enables scroll restoration.
    act(() => mockRowLayout?.({ nativeEvent: { layout: { width: 360 } } }));
    act(() => mockKeypadStore.revealForm());
    expect(mockScrollTo).toHaveBeenCalledTimes(1);
    expect(mockScrollTo).toHaveBeenCalledWith({ y: 0, animated: false });
    foldable.unmount();
  });
});
