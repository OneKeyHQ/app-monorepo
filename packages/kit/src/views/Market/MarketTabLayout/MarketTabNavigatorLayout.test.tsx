/** @jest-environment jsdom */
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react/jsx-no-constructed-context-values */

import { useContext } from 'react';
import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import { SelectedMarketRowContext } from '../../../components/NativePerpsMarketList/useSelectedMarketRow';

import { marketSelectedRowKeyStore } from './marketTabLayoutState';
import { MarketTabNavigatorLayout } from './MarketTabNavigatorLayout';

type IRoute = { key?: string; name: string; params?: object };
type IResetAction = { payload: { routes: IRoute[]; index: number } };

// Runs when the detail has slid out.
let mockFinishClose: (() => void) | undefined;
let mockIsClosing = false;
let mockSlide: { content?: unknown } | undefined;
const mockClosePage = jest.fn((leave: () => void) => {
  mockFinishClose = leave;
});

jest.mock('@react-navigation/native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    CommonActions: {
      reset: (payload: unknown) => ({ type: 'RESET', payload }),
    },
    NavigationContext: React.createContext(undefined),
    NavigationRouteContext: React.createContext(undefined),
    useRoute: () => ({ params: undefined }),
  };
});
jest.mock('react-native', () => ({
  I18nManager: { isRTL: false },
  StyleSheet: { hairlineWidth: 1, create: (styles: object) => styles },
  View: ({ children }: { children?: ReactNode }) => children,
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
jest.mock('@onekeyhq/components', () => ({
  YStack: ({ children }: { children?: ReactNode }) => children,
  getIsInPageTwoColumn: () => true,
  useIsInPageTwoColumn: () => true,
  useTabSceneWindow: () => ({ width: 1200, height: 800 }),
}));
jest.mock('../../../components/InPageTwoColumn/useColumnPush', () => ({
  useColumnPush: () => ({ isRightWide: false }),
}));
jest.mock('../../../components/InPageTwoColumn/useScreensSlide', () => ({
  useScreensSlide: (props: typeof mockSlide) => {
    mockSlide = props;
    return { isClosing: mockIsClosing, closePage: mockClosePage };
  },
}));
jest.mock('../../../components/LazyLoadPage', () => ({
  LazyLoadPage: () => () => null,
}));
jest.mock('../MarketHomeV2/components/MarketHomeLoadingFallback', () => ({
  MarketHomeLoadingFallback: () => null,
}));
function MockSelectedRow() {
  return <>{useContext(SelectedMarketRowContext)}</>;
}
jest.mock('./MarketListPageLayer', () => ({
  MarketListPageLayer: ({ isTopPage }: { isTopPage: boolean }) => (
    <div data-testid="topic-page" data-is-top={isTopPage}>
      <MockSelectedRow />
    </div>
  ),
}));

const home = { key: 'home', name: ETabMarketRoutes.TabMarket };
const banner = { key: 'banner', name: ETabMarketRoutes.MarketBannerDetail };
const detail = { key: 'detail', name: ETabMarketRoutes.MarketDetailV2 };
const other = { key: 'other', name: ETabMarketRoutes.MarketStockDetail };

function setup(initial: IRoute[]) {
  let routes = initial;
  const navigation = {
    setOptions: () => {},
    addListener: () => () => {},
    dispatch: (
      getAction: (state: { key: string; routes: IRoute[] }) => IResetAction,
    ) => {
      ({ routes } = getAction({ key: 'stack', routes }).payload);
    },
  };
  const tree = () => (
    <MarketTabNavigatorLayout
      state={{ index: routes.length - 1, routes } as never}
      descriptors={
        Object.fromEntries(
          routes.map((route) => [route.key, { navigation, route }]),
        ) as never
      }
    >
      {null}
    </MarketTabNavigatorLayout>
  );
  const view = render(tree());
  return {
    show: (next: IRoute[]) => {
      routes = next;
      view.rerender(tree());
    },
    getRouteKeys: () => routes.map(({ key }) => key),
  };
}

beforeEach(() => {
  mockClosePage.mockClear();
  mockFinishClose = undefined;
  mockIsClosing = false;
});

describe('MarketTabNavigatorLayout', () => {
  it('slides the detail out, then closes it, when a topic page opens beside it', () => {
    const { show, getRouteKeys } = setup([home, detail]);
    show([home, banner, detail]);
    expect(mockClosePage).toHaveBeenCalledTimes(1);
    expect(getRouteKeys()).toEqual(['home', 'banner', 'detail']);
    act(() => mockFinishClose?.());
    expect(getRouteKeys()).toEqual(['home', 'banner']);
  });

  it.each([
    { name: 'nothing changed', from: [home, detail], to: [home, detail] },
    {
      name: 'another detail opened beside the same list',
      from: [home, detail],
      to: [home, other],
    },
    {
      name: 'a topic page opened with no detail',
      from: [home],
      to: [home, banner],
    },
    {
      name: 'a detail opened from a topic page',
      from: [home, banner],
      to: [home, banner, detail],
    },
  ])('closes nothing when $name', ({ from, to }) => {
    const { show } = setup(from);
    show(to);
    show(to);
    expect(mockClosePage).not.toHaveBeenCalled();
  });

  it.each([
    [
      'takes taps while the detail beside it slides out',
      [home, detail],
      'auto',
    ],
    [
      'waits for a page that covered it to slide out',
      [home, { key: 'old', name: ETabMarketRoutes.MarketDetail }],
      'none',
    ],
  ])('the list %s', (_, routes, pointerEvents) => {
    mockIsClosing = true;
    setup(routes);
    expect(screen.getByTestId('market-tab-list').dataset.pointerEvents).toBe(
      pointerEvents,
    );
  });

  it("gives Android's back key to the detail beside a topic page first", () => {
    const { show } = setup([home, banner, detail]);
    expect(screen.getByTestId('topic-page').dataset.isTop).toBe('false');
    show([home, banner]);
    expect(screen.getByTestId('topic-page').dataset.isTop).toBe('true');
  });

  it('highlights the row of the detail in the list beside it', () => {
    const { show } = setup([home, banner, detail]);
    act(() => marketSelectedRowKeyStore.set('btc'));
    expect(screen.getByTestId('topic-page').textContent).toBe('btc');
    show([home, banner]);
    expect(screen.getByTestId('topic-page').textContent).toBe('');
  });

  it('brings the leaving detail back for a tap on its own row', () => {
    setup([home, detail]);
    act(() => marketSelectedRowKeyStore.set('btc'));
    const content = mockSlide?.content;
    act(() => marketSelectedRowKeyStore.set('btc'));
    expect(mockSlide?.content).not.toBe(content);
    expect(marketSelectedRowKeyStore.get()).toBe('btc');
  });

  it('replaces the detail beside the list with one opened over it', () => {
    const { getRouteKeys } = setup([home, detail, other]);
    expect(getRouteKeys()).toEqual(['home', 'other']);
  });
});
