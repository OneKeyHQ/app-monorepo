/** @jest-environment jsdom */

import type { ComponentProps, PropsWithChildren, ReactElement } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import type { IPerpsUniverse } from '@onekeyhq/shared/types/hyperliquid';

import { SimpleMarketList } from './SimpleMarketList';

import type {
  LayoutChangeEvent,
  RefreshControlProps,
  ScrollViewInstance,
  ScrollViewProps,
} from 'react-native';
import type { CollapsiblePagerViewProps } from 'react-native-pager-view';

type ITestPagerProps = CollapsiblePagerViewProps;
let mockPagerProps: ITestPagerProps;
let mockIsNative = false;
let mockIsNativeIOS = false;
const mockSetPage = jest.fn();
const mockSetPageWithoutAnimation = jest.fn();
const mockScrollViews = new Map<string, ScrollViewProps>();
const mockLayouts = new Map<string, (event: LayoutChangeEvent) => void>();

jest.unmock('react-native');

jest.mock('react-native-pager-view', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { ScrollView: TestScrollView, StyleSheet } =
    jest.requireActual<typeof import('react-native')>('react-native-web');
  return {
    ScrollEdgeEffect: { Hard: 'hard' },
    CollapsiblePagerView: React.forwardRef(function TestPager(
      props: ITestPagerProps,
      ref,
    ) {
      mockPagerProps = props;
      React.useImperativeHandle(ref, () => ({
        setPage: mockSetPage,
        setPageWithoutAnimation: mockSetPageWithoutAnimation,
      }));
      return (
        <div
          data-testid={props.testID}
          aria-hidden={props.accessibilityElementsHidden}
          style={{ opacity: StyleSheet.flatten(props.style)?.opacity }}
        >
          {props.header}
          {props.stickyHeader}
          {props.children}
        </div>
      );
    }),
    NativeScroller: React.forwardRef<
      ScrollViewInstance,
      ScrollViewProps & { pagerScrollKey: string }
    >(function TestScroller({ pagerScrollKey, ...props }, ref) {
      mockScrollViews.set(pagerScrollKey, props);
      return <TestScrollView {...props} ref={ref} />;
    }),
  };
});
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: { createAnimatedComponent: (component: unknown) => component },
    useSharedValue: (value: unknown) => React.useRef({ value }).current,
    useEvent:
      (handler: (event: unknown) => void) =>
      (event: { nativeEvent: unknown }) =>
        handler(event.nativeEvent),
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  get isNative() {
    return mockIsNative;
  },
  get isNativeIOS() {
    return mockIsNativeIOS;
  },
}));
jest.mock('@onekeyhq/components', () => {
  const { View } =
    jest.requireActual<typeof import('react-native')>('react-native-web');
  return {
    useScrollContentTabBarOffset: () => 64,
    YStack: ({
      children,
      testID,
      onLayout,
    }: PropsWithChildren<{
      testID?: string;
      onLayout?: (event: LayoutChangeEvent) => void;
    }>) => {
      if (testID && onLayout) mockLayouts.set(testID, onLayout);
      return <View testID={testID}>{children}</View>;
    },
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useThemeVariant', () => ({
  useThemeVariant: () => 'light',
}));

const markets: IPerpsUniverse[] = Array.from({ length: 40 }, (_, index) => ({
  name: `COIN${index}`,
  assetId: index,
  maxLeverage: 20,
  szDecimals: 2,
  marginTableId: 1,
}));
const props: ComponentProps<typeof SimpleMarketList> = {
  overview: <div>Overview</div>,
  categories: [
    { id: 'favorites', markets: [] },
    { id: 'perps', markets },
    { id: 'stocks', markets: [markets[3]] },
  ],
  selectedCategoryId: 'perps',
  renderMarket: (market) => <div>{market.name}</div>,
  renderCategories: (onSelect) => (
    <>
      <button type="button" onClick={() => onSelect('stocks')}>
        Stocks
      </button>
      <button type="button" onClick={() => onSelect('favorites')}>
        Watchlist
      </button>
    </>
  ),
  emptyState: <div>No markets</div>,
  onCategoryChange: jest.fn(),
  refreshing: false,
  onRefresh: jest.fn(),
};
const layout = (height: number) =>
  ({
    nativeEvent: { layout: { x: 0, y: 0, width: 390, height } },
  }) as LayoutChangeEvent;
const selected = (position: number) =>
  ({ nativeEvent: { position } }) as Parameters<
    NonNullable<ITestPagerProps['onPageSelected']>
  >[0];
function measurePager(stickyHeight: number) {
  act(() => {
    mockPagerProps.onLayout?.(layout(800));
    mockLayouts.get('perps-simple-overview')?.(layout(500));
    mockLayouts.get('perps-simple-sticky-categories')?.(layout(stickyHeight));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockLayouts.clear();
  mockScrollViews.clear();
  mockIsNative = false;
  mockIsNativeIOS = false;
});

it.each(['ios', 'android', 'web'])(
  'switches tapped tabs immediately and accepts consecutive presses (%s)',
  (platform) => {
    mockIsNative = platform !== 'web';
    mockIsNativeIOS = platform === 'ios';
    const { getByRole } = render(<SimpleMarketList {...props} />);
    measurePager(48);
    fireEvent.click(getByRole('button', { name: 'Stocks' }));
    expect(mockSetPageWithoutAnimation).toHaveBeenLastCalledWith(2);
    // A second command must not wait for the previous selection callback.
    fireEvent.click(getByRole('button', { name: 'Watchlist' }));
    expect(mockSetPageWithoutAnimation).toHaveBeenLastCalledWith(0);
    fireEvent.click(getByRole('button', { name: 'Stocks' }));
    expect(mockSetPageWithoutAnimation).toHaveBeenLastCalledWith(2);
    expect(mockSetPage).not.toHaveBeenCalled();
    expect(props.onCategoryChange).not.toHaveBeenCalled();
    act(() => {
      void mockPagerProps.onPageSelected?.(selected(2));
    });
    expect(props.onCategoryChange).toHaveBeenCalledWith('stocks');
  },
);

it('switches in both directions, including into and out of an empty Watchlist', () => {
  render(<SimpleMarketList {...props} />);
  act(() => {
    void mockPagerProps.onPageSelected?.(selected(0));
  });
  expect(props.onCategoryChange).toHaveBeenLastCalledWith('favorites');
  act(() => {
    void mockPagerProps.onPageSelected?.(selected(1));
  });
  expect(props.onCategoryChange).toHaveBeenLastCalledWith('perps');
  act(() => {
    void mockPagerProps.onPageSelected?.(selected(2));
  });
  expect(props.onCategoryChange).toHaveBeenLastCalledWith('stocks');
  act(() => {
    void mockPagerProps.onPageSelected?.(selected(-1));
    void mockPagerProps.onPageSelected?.(selected(3));
  });
  expect(props.onCategoryChange).toHaveBeenCalledTimes(3);
});

it.each(['ios', 'android', 'web'])(
  'waits for native initial geometry before revealing the pager (%s)',
  (platform) => {
    mockIsNative = platform !== 'web';
    mockIsNativeIOS = platform === 'ios';
    const { getByTestId } = render(<SimpleMarketList {...props} />);
    const pager = getByTestId('perps-simple-market-pager');
    const expectVisible = (visible: boolean) => {
      expect(pager.getAttribute('aria-hidden')).toBe(String(!visible));
      expect(Number(pager.style.opacity || 1)).toBe(visible ? 1 : 0);
    };
    expectVisible(!mockIsNative);
    measurePager(0);
    expectVisible(!mockIsNative);
    measurePager(48);
    expectVisible(true);
  },
);

it('refreshes markets from an empty Watchlist', () => {
  const { getByText } = render(<SimpleMarketList {...props} refreshing />);
  expect(getByText('No markets')).toBeTruthy();
  const refresh = mockScrollViews.get('perps-simple-favorites')
    ?.refreshControl as ReactElement<RefreshControlProps> | undefined;
  expect(refresh?.props.refreshing).toBe(true);
  void refresh?.props.onRefresh?.();
  expect(props.onRefresh).toHaveBeenCalledTimes(1);
});

it('keeps a short native list below the sticky category bar after resizing', () => {
  mockIsNative = true;
  const { getByTestId } = render(<SimpleMarketList {...props} />);
  const list = getByTestId('perps-simple-market-list-stocks');
  const measureList = (height: number) => {
    act(() => {
      mockScrollViews.get('perps-simple-stocks')?.onLayout?.(layout(height));
    });
  };
  measurePager(56);
  measureList(700);
  expect((list.firstElementChild as HTMLElement).style.minHeight).toBe('644px');
  measurePager(64);
  measureList(620);
  expect((list.firstElementChild as HTMLElement).style.minHeight).toBe('556px');
});

it('returns to All when the active server category is removed', () => {
  const { rerender } = render(
    <SimpleMarketList {...props} selectedCategoryId="stocks" />,
  );
  rerender(
    <SimpleMarketList {...props} categories={props.categories.slice(0, 2)} />,
  );
  expect(mockSetPageWithoutAnimation).toHaveBeenLastCalledWith(1);
  expect(props.onCategoryChange).toHaveBeenLastCalledWith('perps');
});

it('reconciles reordered server tabs by identity without an animated jump', () => {
  const { rerender } = render(<SimpleMarketList {...props} />);
  rerender(
    <SimpleMarketList
      {...props}
      categories={[
        props.categories[2],
        props.categories[0],
        props.categories[1],
      ]}
    />,
  );
  expect(mockSetPageWithoutAnimation).toHaveBeenCalledWith(2);
  expect(props.onCategoryChange).not.toHaveBeenCalled();
});
