/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { render } from '@testing-library/react';

import { MarketDetailList } from './MarketDetailScroll.native';
import { MarketDetailScrollView } from './MarketDetailScrollView.native';

const mockNativeScroller = jest.fn();

jest.mock('@onekeyhq/components', () => ({
  Tabs: {
    FlatList: () => null,
  },
}));
jest.mock('@onekeyhq/kit/src/components/AppPager/useAppPagerPage', () => ({
  useAppPagerPage: () => ({
    key: 'overview',
    name: 'Overview',
    isFocused: true,
  }),
}));
jest.mock('react-native', () => ({
  FlatList: ({
    renderScrollComponent,
    scrollEventThrottle,
  }: {
    renderScrollComponent: (props: {
      scrollEventThrottle?: number;
      onScroll?: () => void;
    }) => React.ReactNode;
    scrollEventThrottle?: number;
  }) => renderScrollComponent({ scrollEventThrottle, onScroll: jest.fn() }),
}));
jest.mock('react-native-pager-view', () => ({
  NativeScroller: ({
    children,
    ...props
  }: PropsWithChildren<{
    pagerScrollKey?: string;
    scrollEventThrottle?: number;
  }>) => {
    mockNativeScroller(props);
    return <div data-testid={props.pagerScrollKey}>{children}</div>;
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
});

it('throttles NativeScroller events when MarketDetailScrollView has no onScroll listener', () => {
  render(
    <MarketDetailScrollView scrollEnabled>
      <span>Overview</span>
    </MarketDetailScrollView>,
  );

  expect(mockNativeScroller).toHaveBeenCalledWith(
    expect.objectContaining({
      pagerScrollKey: 'overview',
      scrollEventThrottle: 1000,
    }),
  );
});

it('preserves caller scrollEventThrottle and omits idle throttle when onScroll is provided', () => {
  render(
    <MarketDetailScrollView scrollEnabled onScroll={jest.fn()}>
      <span>Overview</span>
    </MarketDetailScrollView>,
  );
  expect(mockNativeScroller).toHaveBeenLastCalledWith(
    expect.objectContaining({
      scrollEventThrottle: undefined,
    }),
  );

  render(
    <MarketDetailScrollView scrollEnabled scrollEventThrottle={16}>
      <span>Overview</span>
    </MarketDetailScrollView>,
  );
  expect(mockNativeScroller).toHaveBeenLastCalledWith(
    expect.objectContaining({
      scrollEventThrottle: 16,
    }),
  );
});

it('applies a default scrollEventThrottle for MarketDetailList and respects caller overrides', () => {
  render(<MarketDetailList data={[]} renderItem={() => null} />);
  expect(mockNativeScroller).toHaveBeenLastCalledWith(
    expect.objectContaining({
      pagerScrollKey: 'overview',
      scrollEventThrottle: 32,
    }),
  );

  render(
    <MarketDetailList
      data={[]}
      renderItem={() => null}
      scrollEventThrottle={16}
    />,
  );
  expect(mockNativeScroller).toHaveBeenLastCalledWith(
    expect.objectContaining({
      scrollEventThrottle: 16,
    }),
  );
});
