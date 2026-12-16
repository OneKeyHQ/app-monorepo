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
    rootNavigationRef: {
      current: {
        getRootState: () => mockRootState,
        addListener: () => () => undefined,
      },
    },
  };
});
jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1, create: (styles: object) => styles },
  useWindowDimensions: () => ({ width: 1200, height: 800 }),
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
  const { PerpSelectedPairContext: mockPairContext } = jest.requireActual<
    typeof import('./perpTabLayoutState')
  >('./perpTabLayoutState');
  return {
    PagePerp: () => (
      <div data-testid="simple-home">{useMockContext(mockPairContext)}</div>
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
const pair = (coin: string, params?: object) => ({
  key: 'pair',
  name: EModalPerpRoutes.MobilePerpSimpleMarket,
  params: { coin, ...params },
});
const ORDER = {
  key: 'order',
  name: EModalPerpRoutes.MobilePerpSimpleOrder,
  params: { coin: 'ETH', side: 'long' },
};
const OPEN_BTC = {
  type: 'PUSH',
  name: EModalPerpRoutes.MobilePerpSimpleMarket,
  params: { coin: 'BTC', isDefault: true },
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

  it('opens BTC beside the list when the tab is entered in landscape', () => {
    renderSimple(HOME);
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(OPEN_BTC);
    // Its half is there from the start, so nothing slides in.
    expect(getSlide()).toEqual({ isShown: true, columnWidth: 600 });
    expect(screen.getByTestId('simple-home')).toBeTruthy();
  });

  it.each([
    ['another tab is focused', () => (mockIsTabFocused = false)],
    ['the window is upright', () => (mockIsTwoColumn = false)],
    ['the pro mode is on', () => (mockMode = 'pro')],
    ['the saved mode is not read yet', () => (mockMode = undefined)],
  ])('opens nothing while %s', (_, arrange) => {
    arrange();
    renderSimple(HOME);
    expect(mockNavigation.dispatch).not.toHaveBeenCalledWith(OPEN_BTC);
  });

  it('fills the second column under a modal, in a window turned on its side', () => {
    mockIsTwoColumn = false;
    const { setRoutes } = renderSimple(HOME);
    mockIsTabFocused = false;
    mockIsTwoColumn = true;
    setRoutes(HOME);
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(OPEN_BTC);
  });

  describe('with a pair in a modal over it', () => {
    const openModal = (tab: ETabRoutes, ...pages: ITestRoute[]) => {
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
    const open = (coin: string) => ({
      ...OPEN_BTC,
      params: { coin, isDefault: true },
    });

    it.each([
      ['the pair', ETabRoutes.Perp, [pair('SOL')], 'SOL'],
      ['the pair of an order', ETabRoutes.Perp, [pair('SOL'), ORDER], 'ETH'],
      ['BTC for another tab', ETabRoutes.Market, [pair('SOL')], 'BTC'],
    ])('opens %s once turned on its side', (_, tab, pages, coin) => {
      mockIsTwoColumn = false;
      const { setRoutes } = renderSimple(HOME);
      openModal(tab, ...pages);
      mockIsTwoColumn = true;
      setRoutes(HOME);
      expect(mockNavigation.dispatch.mock.calls).toEqual([[open(coin)]]);
    });

    it('follows another pair picked in the modal', () => {
      openModal(ETabRoutes.Perp, pair('ETH'));
      const { setRoutes } = renderSimple(HOME, pair('SOL'));
      expect(mockNavigation.setParams.mock.calls).toEqual([[{ coin: 'ETH' }]]);
      setRoutes(HOME, pair('ETH'));
      expect(mockNavigation.setParams).toHaveBeenCalledTimes(1);
    });

    it('leaves an order beside the list alone', () => {
      openModal(ETabRoutes.Perp, pair('SOL'));
      renderSimple(HOME, pair('ETH'), ORDER);
      expect(mockNavigation.setParams).not.toHaveBeenCalled();
    });

    it('opens the pair although the one before it was closed', () => {
      const { setRoutes } = renderSimple(HOME, pair('BTC'));
      fireEvent.click(screen.getByText('close'));
      mockIsTwoColumn = false;
      setRoutes(HOME);
      openModal(ETabRoutes.Perp, pair('SOL'));
      mockIsTwoColumn = true;
      setRoutes(HOME);
      expect(mockNavigation.dispatch).toHaveBeenCalledWith(open('SOL'));
    });
  });

  it('gives the list the window in portrait', () => {
    mockIsTwoColumn = false;
    renderSimple(HOME);
    expect(getSlide()).toEqual({ isShown: false, columnWidth: 0 });
    expect(getScreensPointerEvents()).toBe('none');
  });

  it('marks the pair on the right in the list', () => {
    renderSimple(HOME, pair('SOL'));
    expect(screen.getByTestId('simple-home').textContent).toBe('SOL');
    expect(getSlide()).toEqual({ isShown: true, columnWidth: 600 });
    expect(getScreensPointerEvents()).toBe('auto');
  });

  it('keeps the list full width once the pair was closed', () => {
    const { setRoutes } = renderSimple(HOME, pair('BTC', { isDefault: true }));
    fireEvent.click(screen.getByText('close'));
    expect(mockNavigation.dispatch).toHaveBeenCalledWith({
      type: 'POP_TO_TOP',
    });
    setRoutes(HOME);
    expect(getSlide()).toEqual({ isShown: false, columnWidth: 0 });
    expect(mockNavigation.dispatch).not.toHaveBeenCalledWith(OPEN_BTC);
  });

  it('opens BTC after a pair left with back in portrait, once on its side', () => {
    mockIsTwoColumn = false;
    const { setRoutes } = renderSimple(HOME, pair('ETH'));
    fireEvent.click(screen.getByText('back'));
    setRoutes(HOME);
    mockIsTwoColumn = true;
    setRoutes(HOME);
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(OPEN_BTC);
  });

  it('opens BTC again after a pair that went away by itself', () => {
    const { setRoutes } = renderSimple(HOME, pair('SOL'));
    fireEvent.click(screen.getByText('close'));
    setRoutes(HOME);
    setRoutes(HOME, pair('ETH'));
    setRoutes(HOME);
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(OPEN_BTC);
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

  it('goes back to the list when turned upright with only the default pair', () => {
    mockIsTwoColumn = false;
    renderSimple(HOME, pair('BTC', { isDefault: true }));
    expect(getSlide().isShown).toBe(false);
    expect(mockNavigation.dispatch).toHaveBeenCalledWith({
      type: 'POP_TO_TOP',
    });
  });

  it.each([
    ['a pair the user opened', [HOME, pair('ETH')]],
    [
      'an order from the default pair',
      [HOME, pair('BTC', { isDefault: true }), ORDER],
    ],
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
    ['stays under the default half', true, [HOME], false],
    ['makes room for the order page', true, [HOME, pair('ETH'), ORDER], true],
    ['makes room for a pair in portrait', false, [HOME, pair('ETH')], true],
  ])('the tab bar %s', (_, isTwoColumn, routes, isHidden) => {
    mockIsTwoColumn = isTwoColumn;
    renderSimple(...routes);
    expect(isTabBarHiddenByRequest()).toBe(isHidden);
  });
});
