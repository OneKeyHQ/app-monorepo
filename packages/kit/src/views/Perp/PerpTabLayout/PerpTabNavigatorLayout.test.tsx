/** @jest-environment jsdom */
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react/jsx-no-constructed-context-values */

import { useContext } from 'react';
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import {
  EModalRoutes,
  ERootRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import { isTabBarHiddenByRequest } from '@onekeyhq/shared/src/tabBar/hideTabBarRequests';

import { PerpSimplePairContext } from './perpTabLayoutState';
import { PerpTabNavigatorLayout } from './PerpTabNavigatorLayout';

let mockIsTwoColumn = true;
let mockIsTabFocused = true;
let mockMode: 'simple' | 'pro' | undefined = 'pro';
let mockSlide:
  | { pageKey?: string; columnWidth: number; content?: unknown }
  | undefined;
let mockIsClosing = false;
let mockRootState: object | undefined;

jest.mock('@react-navigation/native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    NavigationContext: React.createContext(undefined),
    NavigationRouteContext: React.createContext(undefined),
    StackActions: {
      popToTop: () => ({ type: 'POP_TO_TOP' }),
      push: (name: string, params: object) => ({ type: 'PUSH', name, params }),
    },
    useIsFocused: () => mockIsTabFocused,
    useNavigation: () => ({}),
    useRoute: () => ({ key: 'tab', name: 'Perp' }),
  };
});
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    InPagePaneContext: React.createContext(undefined),
    YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    useIsInPageTwoColumn: () => mockIsTwoColumn,
    useTabSceneWindow: () => ({ width: 1200, height: 800 }),
    rootNavigationRef: {
      current: {
        getRootState: () => mockRootState,
        addListener: () => () => undefined,
      },
    },
  };
});
jest.mock('react-native', () => ({
  I18nManager: { isRTL: false },
  StyleSheet: { hairlineWidth: 1, create: (styles: object) => styles },
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: ({
      children,
      pointerEvents,
      testID,
    }: {
      children?: ReactNode;
      pointerEvents?: string;
      testID?: string;
    }) => (
      <div data-testid={testID} data-pointer-events={pointerEvents}>
        {children}
      </div>
    ),
  },
  useSharedValue: (value: unknown) => ({ value }),
}));
jest.mock('../../../components/InPageTwoColumn/useScreensSlide', () => ({
  useScreensSlide: (props: typeof mockSlide) => {
    mockSlide = props;
    return {
      isClosing: mockIsClosing,
      closePage: (leave: () => void) => leave(),
    };
  },
}));
jest.mock('../hooks/usePerpsTradingUiMode', () => ({
  usePerpsSavedTradingUiMode: () => mockMode,
}));
jest.mock('../router', () => {
  const { useContext: useMockContext } =
    jest.requireActual<typeof import('react')>('react');
  const { SelectedMarketRowContext: mockPairContext } = jest.requireActual<
    typeof import('../../../components/NativePerpsMarketList/useSelectedMarketRow')
  >('../../../components/NativePerpsMarketList/useSelectedMarketRow');
  const {
    useIOSBootRecoveryMainUIVisibility: useMockIOSBootRecoveryVisibility,
  } = jest.requireActual<
    typeof import('@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext')
  >(
    '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext',
  );
  return {
    PagePerp: () => (
      <div
        data-testid="simple-home"
        data-boot-recovery-visible={String(useMockIOSBootRecoveryVisibility())}
      >
        {useMockContext(mockPairContext)}
      </div>
    ),
  };
});

const mockNavigation = {
  dispatch: jest.fn(),
  setOptions: jest.fn(),
  setParams: jest.fn(),
};

beforeEach(() => {
  mockIsTwoColumn = true;
  mockIsTabFocused = true;
  mockMode = 'pro';
  mockSlide = undefined;
  mockIsClosing = false;
  mockRootState = undefined;
  mockNavigation.dispatch.mockClear();
  mockNavigation.setParams.mockClear();
});

const HOME = { key: 'home', name: ETabRoutes.Perp };
const pair = (coin: string, initialPortfolioTab?: 'orders') => ({
  key: 'pair',
  name: EModalPerpRoutes.MobilePerpSimpleMarket,
  params: { coin, initialPortfolioTab },
});
const ORDER = {
  key: 'order',
  name: EModalPerpRoutes.MobilePerpSimpleOrder,
  params: { coin: 'ETH', side: 'long' },
};
type ITestRoute = { key: string; name: string; params?: object };

// The stack's own state is not simulated: each case renders the state it needs.
describe('the simple mode', () => {
  function PairPage() {
    const context = useContext(PerpSimplePairContext);
    return (
      <button type="button" onClick={context?.close}>
        {context?.isBesideList ? 'close' : 'back'}
      </button>
    );
  }

  function renderSimple(...routes: ITestRoute[]) {
    const tree = (current: ITestRoute[]) => (
      <PerpTabNavigatorLayout
        state={{ index: current.length - 1, routes: current } as never}
        descriptors={
          Object.fromEntries(
            current.map((route) => [
              route.key,
              { navigation: mockNavigation, route },
            ]),
          ) as never
        }
      >
        <PairPage />
      </PerpTabNavigatorLayout>
    );
    const view = render(tree(routes));
    return {
      setRoutes: (...next: ITestRoute[]) => view.rerender(tree(next)),
    };
  }

  const getSlide = () => ({
    isShown: mockSlide?.pageKey !== undefined,
    columnWidth: mockSlide?.columnWidth,
  });
  const getScreensPointerEvents = () =>
    screen.getByTestId('perp-tab-screens').dataset.pointerEvents;

  beforeEach(() => {
    mockMode = 'simple';
  });

  it('gives the list the window until the user opens a pair', () => {
    const { setRoutes } = renderSimple(HOME);
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();
    expect(getSlide()).toEqual({ isShown: false, columnWidth: 0 });
    expect(getScreensPointerEvents()).toBe('none');
    setRoutes(HOME, pair('ETH'));
    expect(getSlide()).toEqual({ isShown: true, columnWidth: 600 });
  });

  describe('with a pair in a modal over it', () => {
    const openModal = (tab: ETabRoutes, ...pages: ITestRoute[]) => {
      mockIsTabFocused = false;
      mockRootState = {
        routes: [
          { name: ERootRoutes.Main, state: { routes: [{ name: tab }] } },
          {
            name: ERootRoutes.Modal,
            state: {
              routes: [
                { name: EModalRoutes.PerpModal, state: { routes: pages } },
              ],
            },
          },
        ],
      };
    };

    it.each([
      ['the pair', [pair('SOL')], { coin: 'SOL' }],
      [
        'the pair on the tab it was opened on',
        [pair('SOL', 'orders')],
        { coin: 'SOL', initialPortfolioTab: 'orders' },
      ],
      ['the pair of an order', [pair('SOL', 'orders'), ORDER], { coin: 'ETH' }],
      [
        'the pair an order was started from',
        [pair('ETH', 'orders'), ORDER],
        { coin: 'ETH', initialPortfolioTab: 'orders' },
      ],
    ])(
      'opens %s beside the list once turned on its side',
      (_, pages, params) => {
        mockIsTwoColumn = false;
        const { setRoutes } = renderSimple(HOME);
        openModal(ETabRoutes.Perp, ...pages);
        mockIsTwoColumn = true;
        setRoutes(HOME);
        // Its half is there from the start, so nothing slides in.
        expect(getSlide()).toEqual({ isShown: true, columnWidth: 600 });
        expect(mockNavigation.dispatch.mock.calls).toEqual([
          [
            {
              type: 'PUSH',
              name: EModalPerpRoutes.MobilePerpSimpleMarket,
              params,
            },
          ],
        ]);
      },
    );

    it.each([
      ['another tab', () => openModal(ETabRoutes.Market, pair('SOL'))],
      ['an upright window', () => (mockIsTwoColumn = false)],
      ['the pro mode', () => (mockMode = 'pro')],
    ])('opens nothing in %s', (_, arrange) => {
      openModal(ETabRoutes.Perp, pair('SOL'));
      arrange();
      renderSimple(HOME);
      expect(mockNavigation.dispatch).not.toHaveBeenCalled();
    });

    it('closes the pair under it when turned upright again', () => {
      openModal(ETabRoutes.Perp, pair('SOL'));
      const { setRoutes } = renderSimple(HOME, pair('SOL'));
      mockIsTwoColumn = false;
      setRoutes(HOME, pair('SOL'));
      expect(getSlide().isShown).toBe(false);
      expect(mockNavigation.dispatch.mock.calls).toEqual([
        [{ type: 'POP_TO_TOP' }],
      ]);
    });

    it('follows another pair picked in the modal', () => {
      openModal(ETabRoutes.Perp, pair('ETH'));
      const { setRoutes } = renderSimple(HOME, pair('SOL', 'orders'));
      // Params are merged: a tab left out would stay the other pair's.
      expect(mockNavigation.setParams.mock.calls).toStrictEqual([
        [{ coin: 'ETH', initialPortfolioTab: undefined }],
      ]);
      setRoutes(HOME, pair('ETH'));
      expect(mockNavigation.setParams).toHaveBeenCalledTimes(1);
    });

    it('leaves an order beside the list alone', () => {
      openModal(ETabRoutes.Perp, pair('SOL'));
      renderSimple(HOME, pair('ETH'), ORDER);
      expect(mockNavigation.setParams).not.toHaveBeenCalled();
    });
  });

  it('marks the pair on the right in the list', () => {
    renderSimple(HOME, pair('SOL'));
    expect(screen.getByTestId('simple-home').textContent).toBe('SOL');
    expect(getSlide()).toEqual({ isShown: true, columnWidth: 600 });
    expect(getScreensPointerEvents()).toBe('auto');
  });

  it('keeps the list full width once the pair was closed', () => {
    const { setRoutes } = renderSimple(HOME, pair('BTC'));
    fireEvent.click(screen.getByText('close'));
    expect(mockNavigation.dispatch).toHaveBeenCalledWith({
      type: 'POP_TO_TOP',
    });
    setRoutes(HOME);
    expect(getSlide()).toEqual({ isShown: false, columnWidth: 0 });
    expect(mockNavigation.dispatch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['takes taps while the pair beside it slides out', true, 'auto'],
    ['waits for a pair that covered it to slide out', false, 'none'],
  ])('the list %s', (_, isTwoColumn, pointerEvents) => {
    mockIsTwoColumn = isTwoColumn;
    mockIsClosing = true;
    renderSimple(HOME, pair('ETH'));
    expect(screen.getByTestId('perp-tab-list').dataset.pointerEvents).toBe(
      pointerEvents,
    );
  });

  it('brings the leaving pair back for a tap on its own row', () => {
    const { setRoutes } = renderSimple(HOME, pair('ETH'));
    const content = mockSlide?.content;
    setRoutes(HOME, pair('ETH'));
    expect(content).toBeTruthy();
    expect(mockSlide?.content).not.toBe(content);
  });

  it.each([
    ['a pair', [HOME, pair('ETH')]],
    ['an order', [HOME, pair('ETH'), ORDER]],
  ])('keeps %s when turned upright', (_, routes) => {
    mockIsTwoColumn = false;
    renderSimple(...routes);
    expect(getSlide()).toEqual({ isShown: true, columnWidth: 0 });
    expect(screen.getByText('back')).toBeTruthy();
    expect(mockNavigation.dispatch).not.toHaveBeenCalled();
  });

  it('closes the pair when the pro mode takes over', () => {
    mockMode = 'pro';
    renderSimple(HOME, pair('ETH'));
    expect(mockNavigation.dispatch).toHaveBeenCalledWith({
      type: 'POP_TO_TOP',
    });
  });

  it.each([
    ['stays under a pair beside the list', true, [HOME, pair('ETH')], false],
    ['stays under the list alone', true, [HOME], false],
    ['makes room for the order page', true, [HOME, pair('ETH'), ORDER], true],
    ['makes room for a pair in portrait', false, [HOME, pair('ETH')], true],
  ])('the tab bar %s', (_, isTwoColumn, routes, isHidden) => {
    mockIsTwoColumn = isTwoColumn;
    renderSimple(...routes);
    expect(isTabBarHiddenByRequest()).toBe(isHidden);
  });

  it('gates retained PagePerp boot-recovery visibility when covered by a detail page and restores it when uncovered', () => {
    mockIsTwoColumn = false;
    const { setRoutes } = renderSimple(HOME);
    expect(screen.getByTestId('simple-home').dataset.bootRecoveryVisible).toBe(
      'true',
    );

    // Covering detail page in portrait hides retained PagePerp from boot recovery.
    setRoutes(HOME, pair('ETH'));
    expect(screen.getByTestId('simple-home').dataset.bootRecoveryVisible).toBe(
      'false',
    );

    // Returning to root restores retained PagePerp visibility.
    setRoutes(HOME);
    expect(screen.getByTestId('simple-home').dataset.bootRecoveryVisible).toBe(
      'true',
    );

    // In two-column landscape, the list stays visible beside the pair.
    mockIsTwoColumn = true;
    setRoutes(HOME, pair('ETH'));
    expect(screen.getByTestId('simple-home').dataset.bootRecoveryVisible).toBe(
      'true',
    );
  });
});
