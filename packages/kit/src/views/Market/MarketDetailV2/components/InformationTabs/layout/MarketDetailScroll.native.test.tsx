/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { render } from '@testing-library/react';

import { MarketDetailList } from './MarketDetailScroll.native';
import { MarketDetailScrollView } from './MarketDetailScrollView.native';

const mockNativeScroller = jest.fn();
let mockPageKey = 'overview';

jest.mock('@onekeyhq/kit/src/components/AppPager/useAppPagerPage', () => ({
  useAppPagerPage: () => ({
    key: mockPageKey,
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
  mockPageKey = 'overview';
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

it.each(['transactions', 'portfolio'])(
  'binds %s to its native scroller and respects throttle overrides',
  (pageKey) => {
    mockPageKey = pageKey;
    render(<MarketDetailList data={[]} renderItem={() => null} />);
    expect(mockNativeScroller).toHaveBeenLastCalledWith(
      expect.objectContaining({
        pagerScrollKey: pageKey,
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
  },
);
