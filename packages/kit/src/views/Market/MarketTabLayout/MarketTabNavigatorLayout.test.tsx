/** @jest-environment jsdom */
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react/jsx-no-constructed-context-values */

import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import { MarketTabNavigatorLayout } from './MarketTabNavigatorLayout';

type IRoute = { key?: string; name: string; params?: object };
type IResetAction = { payload: { routes: IRoute[]; index: number } };

// Runs when the detail has slid out.
let mockFinishClose: (() => void) | undefined;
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
  StyleSheet: { hairlineWidth: 1, create: (styles: object) => styles },
  View: ({ children }: { children?: ReactNode }) => children,
  useWindowDimensions: () => ({ width: 1200, height: 800 }),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: ({ children }: { children?: ReactNode }) => children },
  useSharedValue: (value: unknown) => ({ value }),
}));
jest.mock('@onekeyhq/components', () => ({
  YStack: ({ children }: { children?: ReactNode }) => children,
  getIsInPageTwoColumn: () => true,
  useIsInPageTwoColumn: () => true,
}));
jest.mock('../../../components/InPageTwoColumn/useColumnPush', () => ({
  useColumnPush: () => ({ isRightWide: false }),
}));
jest.mock('../../../components/InPageTwoColumn/useScreensSlide', () => ({
  useScreensSlide: () => ({ isClosing: false, closePage: mockClosePage }),
}));
jest.mock('../../../components/LazyLoadPage', () => ({
  LazyLoadPage: () => () => null,
}));
jest.mock('../MarketHomeV2/components/MarketHomeLoadingFallback', () => ({
  MarketHomeLoadingFallback: () => null,
}));
jest.mock('./MarketListPageLayer', () => ({ MarketListPageLayer: () => null }));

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

  it('replaces the detail beside the list with one opened over it', () => {
    const { getRouteKeys } = setup([home, detail, other]);
    expect(getRouteKeys()).toEqual(['home', 'other']);
  });
});
