/** @jest-environment jsdom */

import { useContext } from 'react';
import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import { InPagePaneContext } from '@onekeyhq/components';

import { PerpProColumns } from './PerpProColumns.ios';

let mockIsTwoColumn = true;
let mockIsFocused = true;

jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayPageOwnerScope: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@react-navigation/native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    NavigationContext: React.createContext(undefined),
    NavigationRouteContext: React.createContext(undefined),
    useIsFocused: () => mockIsFocused,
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
    useSafeAreaInsets: () => ({ bottom: 0 }),
    useScrollContentTabBarOffset: () => 0,
  };
});
jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
  useWindowDimensions: () => ({ width: 1201, height: 800 }),
}));
function MockPane() {
  return <>{useContext(InPagePaneContext) ?? 'alone'}</>;
}
jest.mock('../pages/MobilePerpMarketRoute', () => ({
  MobilePerpMarketRoute: ({ columnWidth }: { columnWidth: number }) => (
    <div data-testid="chart">
      <MockPane /> {columnWidth}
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

beforeEach(() => {
  mockIsTwoColumn = true;
  mockIsFocused = true;
});

describe('the professional mode of the iPad Perps tab', () => {
  it('shows the chart beside the trade form', () => {
    render(columns());
    expect(getColumns()).toEqual({ form: 'primary', chart: 'secondary 601' });
  });

  it('is the trade form alone in portrait', () => {
    mockIsTwoColumn = false;
    render(columns());
    expect(getColumns()).toEqual({ form: 'alone', chart: undefined });
  });

  it('loads the chart once the tab is opened and keeps it under other pages', () => {
    mockIsFocused = false;
    const { rerender } = render(columns());
    expect(getColumns().chart).toBeUndefined();
    mockIsFocused = true;
    rerender(columns());
    mockIsFocused = false;
    rerender(columns());
    expect(getColumns().chart).toBeDefined();
  });
});
