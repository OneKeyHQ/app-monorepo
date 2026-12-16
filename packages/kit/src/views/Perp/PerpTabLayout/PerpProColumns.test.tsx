/** @jest-environment jsdom */

import { useContext } from 'react';
import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import { InPagePaneContext } from '@onekeyhq/components';

import { PerpProColumns } from './PerpProColumns.native';
import { PerpTabInFrontContext } from './perpTabLayoutState';

let mockIsTwoColumn = true;
let mockIsInFront = true;

jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayPageOwnerScope: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@react-navigation/native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    NavigationContext: React.createContext(undefined),
    NavigationRouteContext: React.createContext(undefined),
    useNavigation: () => ({}),
    useRoute: () => ({ key: 'home', name: 'Perp' }),
  };
});
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    InPagePaneContext: React.createContext(undefined),
    XStack: Box,
    YStack: Box,
    useIsInPageTwoColumn: () => mockIsTwoColumn,
    useTabSceneWindow: () => ({ width: 1201, height: 800 }),
    useSafeAreaInsets: () => ({ bottom: 0 }),
    useScrollContentTabBarOffset: () => 0,
  };
});
jest.mock('./perpTabLayoutState', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    PerpTabInFrontContext: React.createContext(true),
    useIsPerpTabInFront: () => mockIsInFront,
  };
});
jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));
function MockPane() {
  return <>{useContext(InPagePaneContext) ?? 'alone'}</>;
}
function MockPrice() {
  return <>{useContext(PerpTabInFrontContext) ? 'live' : 'paused'}</>;
}
jest.mock('../pages/MobilePerpMarketRoute', () => ({
  MobilePerpMarketRoute: ({ columnWidth }: { columnWidth: number }) => (
    <div data-testid="chart">
      <MockPane /> {columnWidth} <MockPrice />
    </div>
  ),
}));

const columns = () => (
  <PerpProColumns>
    <div data-testid="form">
      <MockPane />
    </div>
  </PerpProColumns>
);
const getColumns = () => ({
  form: screen.getByTestId('form').textContent,
  chart: screen.queryByTestId('chart')?.textContent,
});

const waitForChart = () => act(() => jest.runAllTimers());

beforeEach(() => {
  jest.useFakeTimers();
  mockIsTwoColumn = true;
  mockIsInFront = true;
});
afterEach(() => {
  jest.useRealTimers();
});

describe('the professional mode of the iPad Perps tab', () => {
  it('lays out the trade form, then builds the chart beside it', () => {
    render(columns());
    expect(getColumns()).toEqual({ form: 'primary', chart: undefined });
    waitForChart();
    expect(getColumns()).toEqual({
      form: 'primary',
      chart: 'secondary 601 live',
    });
  });

  it('is the trade form alone in portrait', () => {
    mockIsTwoColumn = false;
    render(columns());
    expect(getColumns()).toEqual({ form: 'alone', chart: undefined });
  });

  it('builds the chart once the tab is opened', () => {
    mockIsInFront = false;
    const { rerender } = render(columns());
    waitForChart();
    expect(getColumns()).toEqual({ form: 'primary', chart: undefined });
    mockIsInFront = true;
    rerender(columns());
    waitForChart();
    expect(getColumns().chart).toBe('secondary 601 live');
  });

  it('keeps the chart behind another tab, without live prices', () => {
    const { rerender } = render(columns());
    waitForChart();
    mockIsInFront = false;
    rerender(columns());
    expect(getColumns().chart).toBe('secondary 601 paused');
    mockIsInFront = true;
    rerender(columns());
    expect(getColumns().chart).toBe('secondary 601 live');
  });

  it('does not build the chart behind another tab after a turn', () => {
    const { rerender } = render(columns());
    waitForChart();
    mockIsInFront = false;
    mockIsTwoColumn = false;
    rerender(columns());
    waitForChart();
    mockIsTwoColumn = true;
    rerender(columns());
    waitForChart();
    expect(getColumns()).toEqual({ form: 'primary', chart: undefined });
  });
});
