/** @jest-environment jsdom */
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react/jsx-no-constructed-context-values */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import { isTabBarHiddenByRequest } from '@onekeyhq/shared/src/tabBar/hideTabBarRequests';

import { PerpTabNavigatorLayout } from './PerpTabNavigatorLayout';

let mockIsTwoColumn = true;
let mockIsTabFocused = true;
let mockIsChartWide = false;

jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayPageOwnerScope: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@react-navigation/native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    NavigationContext: React.createContext(undefined),
    NavigationRouteContext: React.createContext(undefined),
    useIsFocused: () => mockIsTabFocused,
  };
});
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    InPagePaneContext: React.createContext(undefined),
    YStack: ({
      children,
      display,
    }: {
      children?: ReactNode;
      display?: string;
    }) => <div data-display={display}>{children}</div>,
    useIsInPageTwoColumn: () => mockIsTwoColumn,
    useSafeAreaInsets: () => ({ bottom: 0 }),
    useScrollContentTabBarOffset: () => 0,
  };
});
jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1, create: (styles: object) => styles },
  useWindowDimensions: () => ({ width: 1200, height: 800 }),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: ({ children }: { children?: ReactNode }) => children },
}));
jest.mock('../../../components/InPageTwoColumn/useColumnPush', () => ({
  useColumnPush: () => ({ isRightWide: mockIsChartWide }),
}));
jest.mock('../pages/MobilePerpMarketRoute', () => ({
  MobilePerpMarketRoute: () => <div data-testid="chart" />,
}));

function renderLayout(name: string = ETabRoutes.Perp) {
  const route = { key: 'top', name };
  render(
    <PerpTabNavigatorLayout
      state={{ index: 0, routes: [route] } as never}
      descriptors={{ top: { navigation: {}, route } } as never}
    >
      <div>trade form</div>
    </PerpTabNavigatorLayout>,
  );
  const chart = screen.queryByTestId('chart');
  return {
    isMounted: Boolean(chart),
    isShown: chart?.closest('[data-display="flex"]') !== null && Boolean(chart),
  };
}

beforeEach(() => {
  mockIsTwoColumn = true;
  mockIsTabFocused = true;
  mockIsChartWide = false;
});

describe('the chart column', () => {
  it('does not mount the chart before the tab is first opened', () => {
    mockIsTabFocused = false;
    expect(renderLayout()).toEqual({ isMounted: false, isShown: false });
  });

  it.each([
    ETabRoutes.Perp,
    EModalPerpRoutes.MobilePerpSimpleMarket,
    EModalPerpRoutes.MobilePerpSimpleOrder,
  ])('shows the chart beside %s', (name) => {
    expect(renderLayout(name)).toEqual({ isMounted: true, isShown: true });
  });

  it('keeps the chart mounted but hidden over other pages', () => {
    expect(renderLayout(EModalPerpRoutes.MobilePortfolioPage)).toEqual({
      isMounted: true,
      isShown: false,
    });
  });

  it('is a single column outside the two-column window', () => {
    mockIsTwoColumn = false;
    expect(renderLayout()).toEqual({ isMounted: false, isShown: false });
  });
});

describe('the tab bar', () => {
  it('stays under the Perps home and its chart', () => {
    renderLayout();
    expect(isTabBarHiddenByRequest()).toBe(false);
  });

  it('is hidden while the chart has the window', () => {
    mockIsChartWide = true;
    renderLayout();
    expect(isTabBarHiddenByRequest()).toBe(true);
  });

  it('is left alone when a wide chart waits behind another page', () => {
    mockIsChartWide = true;
    renderLayout(EModalPerpRoutes.MobilePortfolioPage);
    expect(isTabBarHiddenByRequest()).toBe(false);
  });

  it.each([
    EModalPerpRoutes.MobilePerpSimpleMarket,
    EModalPerpRoutes.MobilePerpSimpleOrder,
  ])('is cleared off the buttons of %s', (name) => {
    renderLayout(name);
    expect(isTabBarHiddenByRequest()).toBe(true);
  });

  it('is left alone while another tab is focused', () => {
    mockIsTabFocused = false;
    mockIsChartWide = true;
    renderLayout(EModalPerpRoutes.MobilePerpSimpleOrder);
    expect(isTabBarHiddenByRequest()).toBe(false);
  });
});
