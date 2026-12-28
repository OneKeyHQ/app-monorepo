/** @jest-environment jsdom */
import { createRef, useImperativeHandle } from 'react';
import type { PropsWithChildren, ReactElement, Ref } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { useMobileTradingTabs } from './MobileTradingTabBar';
import { getTradingPagerHeight } from './tradingPagerHeight';
import { TradingTabs } from './TradingTabs.native';
import { useTradingTabPress } from './useTradingTabPress';

type ITouch = { nativeEvent: { pageX: number; pageY: number } };
type IPager = {
  onPageSelected: (e: { nativeEvent: { position: number } }) => void;
  onNativeTabPress: (e: { nativeEvent: { position: number } }) => void;
  onPageScrollStateChanged: (e: {
    nativeEvent: { pageScrollState: string };
  }) => void;
  nativeTabBar: { items: { key: string; title: string }[] };
  stickyHeader: ReactElement<{ bg: string; pointerEvents: string }>;
  onStartShouldSetResponderCapture: (event: ITouch) => boolean;
  onMoveShouldSetResponderCapture: (event: ITouch) => boolean;
  initialPage: number;
  stickyHeaderHeight: number;
  scrollEnabled: boolean;
};
let mockPager: IPager;
const mockSizes: Record<string, (width: number, height: number) => void> = {};
const mockJump = jest.fn();
jest.mock('react-native-pager-view', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    CollapsiblePagerView: React.forwardRef(
      (props: PropsWithChildren<IPager>, ref) => {
        mockPager = props;
        React.useImperativeHandle(ref, () => ({
          setPageWithoutAnimation: mockJump,
        }));
        return <div>{props.children}</div>;
      },
    ),
    NativeScroller: ({
      children,
      pagerScrollKey,
      onContentSizeChange,
    }: PropsWithChildren<{
      pagerScrollKey: string;
      onContentSizeChange: (w: number, h: number) => void;
    }>) => {
      mockSizes[pagerScrollKey] = onContentSizeChange;
      return <div>{children}</div>;
    },
  };
});
jest.mock('react-native', () => ({
  StyleSheet: { absoluteFill: {} },
  useWindowDimensions: () => ({ width: 400, height: 900 }),
}));
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return { useSharedValue: <T,>(value: T) => React.useRef({ value }).current };
});
jest.mock('@onekeyhq/components', () => ({
  YStack: ({
    children,
    ref,
    mt,
    height,
  }: PropsWithChildren<{
    ref?: Ref<HTMLDivElement>;
    mt?: number;
    height?: number;
  }>) => (
    <div
      ref={ref}
      data-testid={mt ? 'body-size' : undefined}
      style={{ height }}
    >
      {children}
    </div>
  ),
  useScrollContentTabBarOffset: () => 80,
  getTokenValue: () => 16,
}));
jest.mock('./ScrollableFilterBar', () => ({}));
jest.mock('./useTradingTabStyle', () => ({ useTradingTabStyle: () => ({}) }));
const tabs = ['positions', 'orders', 'balances'];
function Panel({
  hidden = false,
  selectRef,
}: {
  hidden?: boolean;
  selectRef?: Ref<(tab: string) => void>;
}) {
  const { activeTab, setActiveTab, pagerProps } = useMobileTradingTabs<string>(
    'orders',
    0,
    hidden,
  );
  useImperativeHandle(selectRef, () => setActiveTab, [setActiveTab]);
  if (hidden) return null;
  return (
    <TradingTabs
      tabs={tabs}
      activeTab={activeTab}
      getLabel={(key) => key}
      trailing={<span>history</span>}
      autoHeight={pagerProps}
      onTabChange={setActiveTab}
    >
      {(key, visible) => (visible ? <span>{key}</span> : null)}
    </TradingTabs>
  );
}
function scroll(pageScrollState: string) {
  act(() =>
    mockPager.onPageScrollStateChanged({ nativeEvent: { pageScrollState } }),
  );
}
function select(position: number) {
  act(() => mockPager.onPageSelected({ nativeEvent: { position } }));
}
it('leaves native labels visible under the foreground history control', () => {
  render(<Panel />);
  expect(mockPager.stickyHeader.props.bg).toBe('$transparent');
  expect(mockPager.stickyHeader.props.pointerEvents).toBe('box-none');
});

it('cancels the row press on a horizontal swipe but allows taps and vertical scrolling', () => {
  render(<Panel />);
  const touch = (pageX: number, pageY: number) => ({
    nativeEvent: { pageX, pageY },
  });
  expect(mockPager.onStartShouldSetResponderCapture(touch(240, 70))).toBe(
    false,
  );
  expect(mockPager.onMoveShouldSetResponderCapture(touch(238, 71))).toBe(false);
  expect(mockPager.onMoveShouldSetResponderCapture(touch(190, 75))).toBe(true);
  expect(mockPager.onStartShouldSetResponderCapture(touch(50, 65))).toBe(false);
  expect(mockPager.onMoveShouldSetResponderCapture(touch(65, 110))).toBe(false);
});

it('drops row releases during and after a swipe and accepts a fresh tap immediately', () => {
  const press = jest.fn();
  function Row() {
    const handlePress = useTradingTabPress(press);
    return (
      <button type="button" onClick={handlePress}>
        ETH
      </button>
    );
  }
  render(
    <TradingTabs
      tabs={tabs}
      activeTab="orders"
      getLabel={(key) => key}
      onTabChange={jest.fn()}
    >
      {(key) => (key === 'orders' ? <Row /> : null)}
    </TradingTabs>,
  );
  const row = screen.getByText('ETH');
  mockPager.onStartShouldSetResponderCapture({
    nativeEvent: { pageX: 240, pageY: 10 },
  });
  mockPager.onMoveShouldSetResponderCapture({
    nativeEvent: { pageX: 160, pageY: 11 },
  });
  // A very quick release can be dispatched before the native drag event.
  fireEvent.click(row);
  scroll('dragging');
  fireEvent.click(row);
  scroll('idle');
  fireEvent.click(row);
  expect(press).not.toHaveBeenCalled();
  mockPager.onStartShouldSetResponderCapture({
    nativeEvent: { pageX: 50, pageY: 10 },
  });
  fireEvent.click(row);
  expect(press).toHaveBeenCalledTimes(1);
});

it.each([
  ['cancel', [2], false, 2],
  ['already open', [0, 1], true, 1],
  ['switch while hidden', [0, 2], true, 1],
] as const)(
  'drops stale pager heights after hiding the form list (%s)',
  (_, path, submit, expected) => {
    const selectRef = createRef<(tab: string) => void>();
    const view = render(<Panel selectRef={selectRef} />);
    const body = screen.getByTestId('body-size');
    jest
      .spyOn(body, 'getBoundingClientRect')
      .mockReturnValue({ top: 320, height: 1100 } as DOMRect);
    for (const index of path) select(index);
    expect(body.style.height).toBe('500px');
    view.rerender(<Panel hidden selectRef={selectRef} />);
    expect(screen.queryByTestId('body-size')).toBeNull();
    if (submit) act(() => selectRef.current?.('orders'));
    view.rerender(<Panel selectRef={selectRef} />);
    expect(mockPager.initialPage).toBe(expected);
    act(() => mockSizes[tabs[expected]](400, 120));
    expect(screen.getByTestId('body-size').style.height).toBe('120px');
  },
);

it('retains the visible height if the body briefly measures zero at selection', () => {
  render(<Panel />);
  const body = screen.getByTestId('body-size');
  act(() => mockSizes.orders(400, 1100));
  const rect = jest.spyOn(body, 'getBoundingClientRect');
  rect.mockReturnValue({ top: 320, height: 1100 } as DOMRect);
  scroll('dragging');
  act(() => mockSizes.balances(400, 180));
  rect.mockReturnValue({ top: 0, height: 0 } as DOMRect);
  select(2);
  scroll('idle');
  expect(body.style.height).toBe('500px');
});

it('prepares a non-adjacent destination even if selection measures zero', () => {
  render(<Panel />);
  select(0);
  const body = screen.getByTestId('body-size');
  act(() => mockSizes.positions(400, 1100));
  const rect = jest.spyOn(body, 'getBoundingClientRect');
  rect.mockReturnValue({ top: 320, height: 1100 } as DOMRect);
  act(() => mockPager.onNativeTabPress({ nativeEvent: { position: 2 } }));
  expect(screen.getByText('balances')).toBeTruthy();
  act(() => mockSizes.balances(400, 180));
  rect.mockReturnValue({ top: 0, height: 0 } as DOMRect);
  select(2);
  expect(body.style.height).toBe('500px');
});

it('settles a short destination within one viewport after a deep scroll', () => {
  render(<Panel />);
  const body = screen.getByTestId('body-size');
  act(() => mockSizes.orders(400, 3600));
  jest
    .spyOn(body, 'getBoundingClientRect')
    .mockReturnValue({ top: -1800, height: 3600 } as DOMRect);
  scroll('dragging');
  act(() => mockSizes.balances(400, 180));
  select(2);
  expect(body.style.height).toBe('3600px');
  scroll('idle');
  expect(body.style.height).toBe('820px');
});

it('restores the parent scroll depth after visiting a short page', () => {
  const scrollTo = jest.fn();
  render(
    <div data-testid="host">
      <Panel />
    </div>,
  );
  const host = screen.getByTestId('host');
  Object.assign(host, {
    scrollTop: 2100,
    getNativeScrollRef: () => host,
    scrollTo,
  });
  const body = screen.getByTestId('body-size');
  const rect = jest.spyOn(body, 'getBoundingClientRect');
  act(() => mockSizes.orders(400, 3600));
  rect.mockReturnValue({ top: -1800, height: 3600 } as DOMRect);
  scroll('dragging');
  act(() => mockSizes.balances(400, 180));
  select(2);
  expect(scrollTo).not.toHaveBeenCalled();
  scroll('idle');
  expect(body.style.height).toBe('820px');
  host.scrollTop = 300;
  rect.mockReturnValue({ top: 0, height: 820 } as DOMRect);
  scrollTo.mockClear();
  act(() => mockPager.onNativeTabPress({ nativeEvent: { position: 1 } }));
  select(1);
  expect(body.style.height).toBe('3600px');
  expect(scrollTo).toHaveBeenCalledWith({ y: 2100, animated: false });
});

it('keeps the measured height stable through a drag, including cancellation and a shorter destination', () => {
  render(<Panel />);
  const body = screen.getByTestId('body-size');
  expect(mockPager.initialPage).toBe(1);
  expect(mockPager.nativeTabBar.items.map((item) => item.key)).toEqual(tabs);
  act(() => mockSizes.orders(400, 850));
  expect(body.style.height).toBe('850px');
  scroll('dragging');
  expect(screen.getByText('balances')).toBeTruthy();
  act(() => mockSizes.balances(400, 210));
  expect(body.style.height).toBe('850px');
  scroll('idle');
  expect(screen.queryByText('balances')).toBeNull();
  expect(body.style.height).toBe('850px');
  scroll('dragging');
  select(2);
  expect(body.style.height).toBe('850px');
  scroll('idle');
  expect(body.style.height).toBe('210px');
  expect(screen.queryByText('orders')).toBeNull();
  act(() => mockSizes.balances(400, 360));
  expect(body.style.height).toBe('360px');
});
it('finishes an iOS tab press on selection even without a drag or idle event', () => {
  render(<Panel />);
  const body = screen.getByTestId('body-size');
  act(() => mockSizes.orders(400, 260));
  act(() => mockPager.onNativeTabPress({ nativeEvent: { position: 0 } }));
  act(() => mockSizes.positions(400, 710));
  expect(body.style.height).toBe('260px');
  select(0);
  expect(body.style.height).toBe('710px');
  expect(screen.queryByText('orders')).toBeNull();
});
it('keeps fixed-height modal pages controlled and ignores duplicate native selections', () => {
  const change = jest.fn();
  const modal = (activeTab: string) => (
    <TradingTabs
      tabs={tabs}
      activeTab={activeTab}
      getLabel={(key) => key}
      onTabChange={change}
      swipeEnabled={false}
      barHeight={46}
    >
      {(key) => <span>{key}</span>}
    </TradingTabs>
  );
  const { rerender } = render(modal('orders'));
  expect(mockPager.scrollEnabled).toBe(false);
  mockPager.onStartShouldSetResponderCapture({
    nativeEvent: { pageX: 20, pageY: 10 },
  });
  expect(
    mockPager.onMoveShouldSetResponderCapture({
      nativeEvent: { pageX: 160, pageY: 11 },
    }),
  ).toBe(false);
  expect(mockPager.stickyHeaderHeight).toBe(46);
  expect(screen.queryByTestId('body-size')).toBeNull();
  select(1);
  expect(change).not.toHaveBeenCalled();
  rerender(modal('balances'));
  expect(mockJump).toHaveBeenLastCalledWith(2);
  select(2);
  expect(change).not.toHaveBeenCalled();
  select(0);
  expect(change).toHaveBeenCalledWith('positions');
});
describe('getTradingPagerHeight', () => {
  const pageHeights = {
    orderbook: 1200,
    info: 900,
    funding: 760,
  };

  it('uses the active page content height instead of the tallest page', () => {
    expect(
      getTradingPagerHeight({
        activeTab: 'funding',
        pageHeights,
        useIntrinsicHeight: true,
      }),
    ).toBe(760);
  });

  it('reserves the visible body while the incoming list is unmeasured or shorter', () => {
    for (const activeTab of ['funding', 'empty']) {
      expect(
        getTradingPagerHeight({
          activeTab,
          pageHeights,
          useIntrinsicHeight: true,
          minHeight: 800,
        }),
      ).toBe(800);
    }
  });

  it('lets fixed-height layouts keep control of the pager height', () => {
    expect(
      getTradingPagerHeight({
        activeTab: 'funding',
        pageHeights,
        useIntrinsicHeight: false,
      }),
    ).toBeUndefined();
  });
});
