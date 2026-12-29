/** @jest-environment jsdom */
// cspell:ignore Financials
import { useContext, useEffect, useState } from 'react';
import type { PropsWithChildren } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import { AppPager } from '@onekeyhq/kit/src/components/AppPager';
import { AppPagerPageContext } from '@onekeyhq/kit/src/components/AppPager/context';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { MarketDetailPager } from './MarketDetailPager';

import type { IMarketDetailPagerProps } from './MarketDetailPager';

jest.mock('@onekeyhq/kit/src/components/AppPager', () =>
  jest.requireActual<
    typeof import('@onekeyhq/kit/src/components/AppPager/index.native')
  >('@onekeyhq/kit/src/components/AppPager/index.native'),
);

const mockLayouts: Record<
  string,
  (event: {
    nativeEvent: { layout: { width: number; height: number } };
  }) => void
> = {};
const mockSetPage = jest.fn((_position: number) => true);
type IMockNativePager = PropsWithChildren<{
  style: { opacity: number };
  headerHeight: number;
  stickyHeaderHeight: number;
  stickyHeaderHeights?: readonly number[];
  nativeSmoothHeaderScrollEnabled: boolean;
  header: React.ReactNode;
  stickyHeader: React.ReactNode;
  nativeTabBar?: IMarketDetailPagerProps['nativeTabBar'];
  onNativeTabPress?: (event: {
    nativeEvent: { key: string; position: number };
  }) => void;
  onPageScroll?: unknown;
  onPageSelected: (event: { nativeEvent: { position: number } }) => void;
}>;
let mockPager: IMockNativePager;
jest.mock('@onekeyhq/components', () => ({
  useTheme: () => ({ bgApp: { val: '#000' } }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeAndroid: true, isNativeIOS: false },
}));
jest.mock('react-native', () => ({
  View: ({
    children,
    testID,
    onLayout,
  }: PropsWithChildren<{
    testID?: string;
    onLayout?: (event: {
      nativeEvent: { layout: { width: number; height: number } };
    }) => void;
  }>) => {
    if (testID && onLayout) mockLayouts[testID] = onLayout;
    return <div data-testid={testID}>{children}</div>;
  },
}));
jest.mock('react-native-reanimated', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return {
    useSharedValue: (value: unknown) => react.useRef({ value }).current,
  };
});
jest.mock('react-native-pager-view', () => {
  const react = jest.requireActual<typeof import('react')>('react');
  return {
    CollapsiblePagerView: react.forwardRef((props: IMockNativePager, ref) => {
      mockPager = props;
      const {
        children,
        header,
        stickyHeader,
        onPageSelected,
        style,
        headerHeight,
        stickyHeaderHeight,
        stickyHeaderHeights,
        nativeSmoothHeaderScrollEnabled,
      } = props;
      const select = (position: number) => {
        if (mockSetPage(position))
          onPageSelected({ nativeEvent: { position } });
      };
      react.useImperativeHandle(ref, () => ({
        setPage: select,
        setPageWithoutAnimation: select,
      }));
      return (
        <div
          data-testid="native-pager"
          style={style}
          data-header-height={headerHeight}
          data-sticky-header-height={stickyHeaderHeight}
          data-sticky-header-heights={stickyHeaderHeights?.join(',')}
          data-smooth={nativeSmoothHeaderScrollEnabled}
        >
          {header}
          {stickyHeader}
          {children}
        </div>
      );
    }),
    NativeScroller: ({
      children,
      pagerScrollKey,
    }: PropsWithChildren<{ pagerScrollKey: string }>) => (
      <div data-testid={`scroller-${pagerScrollKey}`}>{children}</div>
    ),
  };
});

it.each(['ios', 'android'])(
  'enables smooth headers before measuring native tabs only on iOS (%s)',
  (platform) => {
    const isIOS = platform === 'ios';
    const ios = jest.replaceProperty(platformEnv, 'isNativeIOS', isIOS);
    const android = jest.replaceProperty(
      platformEnv,
      'isNativeAndroid',
      !isIOS,
    );
    const items = [
      { key: 'positions', title: 'Positions' },
      { key: 'orders', title: 'Orders' },
    ];
    try {
      const { getByTestId } = render(
        <AppPager
          testID="pro-pager"
          pages={items.map(({ key, title }) => ({
            key,
            name: title,
            children: title,
          }))}
          renderHeader={() => <span>Order book</span>}
          nativeTabBar={{ items }}
        />,
      );
      const pager = getByTestId('native-pager');
      expect(pager.dataset.smooth).toBe(String(isIOS));
      expect(pager.style.opacity).toBe('0');
      const measure = (id: string, height: number) =>
        act(() =>
          mockLayouts[id]({ nativeEvent: { layout: { width: 402, height } } }),
        );
      measure('pro-pager-container', 704);
      measure('pro-header', 573);
      expect(pager.dataset.smooth).toBe('true');
      expect(pager.style.opacity).toBe('1');
    } finally {
      ios.restore();
      android.restore();
    }
  },
);

it.each([
  [undefined, 44],
  [52, 52],
])(
  'shows a native-only tab bar with height %s after viewport layout',
  (height, expectedHeight) => {
    const { getByTestId } = render(
      <AppPager
        testID="native-only"
        pages={[
          { key: 'overview', name: 'Overview', children: <span>Content</span> },
        ]}
        nativeTabBar={{
          items: [{ key: 'overview', title: 'Overview' }],
          style: { height },
        }}
      />,
    );

    act(() =>
      mockLayouts['native-only-container']({
        nativeEvent: { layout: { width: 402, height: 630 } },
      }),
    );
    const pager = getByTestId('native-pager');
    expect(pager.style.opacity).toBe('1');
    expect(pager.dataset.stickyHeaderHeight).toBe(String(expectedHeight));
  },
);

it('places the subheader inside the focused page scroller', () => {
  const { getByTestId, getByText } = render(
    <AppPager
      testID="subheader-pager"
      pages={[
        {
          key: 'overview',
          name: 'Overview',
          children: <span>Overview content</span>,
        },
        {
          key: 'position',
          name: 'Position',
          children: <span>Position content</span>,
        },
      ]}
      renderTabBar={({ onTabPress }) => (
        <button type="button" onClick={() => onTabPress('Position')}>
          Position
        </button>
      )}
      renderSubHeader={() => <span>Subheader</span>}
    />,
  );

  expect(
    getByTestId('scroller-overview').contains(getByText('Subheader')),
  ).toBe(true);
  fireEvent.click(getByText('Position'));
  expect(
    getByTestId('scroller-position').contains(getByText('Subheader')),
  ).toBe(true);
});

function Page({ name }: { name: string }) {
  const page = useContext(AppPagerPageContext);
  const [value, setValue] = useState(0);
  return (
    <button
      type="button"
      data-testid={name}
      data-focused={page?.isFocused}
      onClick={() => setValue((current) => current + 1)}
    >
      {value}
    </button>
  );
}

it('controls native selection by key across title changes, stale presses and swipes', () => {
  const changed = jest.fn();
  function Tab({ children }: PropsWithChildren<{ name: string }>) {
    return children;
  }
  const pager = (title: string) => (
    <MarketDetailPager
      renderHeader={() => null}
      initialTabName="Position"
      nativeTabBar={{
        controlled: true,
        items: [
          { key: 'overview', title: 'Overview' },
          { key: 'portfolio', title: 'Position' },
          { key: 'holders', title },
        ],
      }}
      renderTabBar={() => <div>Column header</div>}
      getStickyHeaderHeight={(key) => (key === 'overview' ? 45 : 89)}
      onTabChange={changed}
    >
      {[
        <Tab key="overview" name="Overview">
          <Page name="overview" />
        </Tab>,
        <Tab key="portfolio" name="Position">
          <Page name="portfolio" />
        </Tab>,
        <Tab key="holders" name="Holders">
          <Page name="holders" />
        </Tab>,
      ]}
    </MarketDetailPager>
  );
  const { rerender, getByTestId } = render(pager('Holders'));
  const press = (key: string, position: number) =>
    act(() => mockPager.onNativeTabPress?.({ nativeEvent: { position, key } }));
  mockSetPage.mockClear();
  expect(mockPager.nativeTabBar?.selectedKey).toBe('portfolio');
  expect(mockPager.onPageScroll).toBeUndefined();
  press('portfolio', 1);
  press('financials', 2);
  expect(mockSetPage).not.toHaveBeenCalled();
  press('holders', 2);
  const holders = getByTestId('holders');
  fireEvent.click(holders);
  rerender(pager('Holders (1.2K)'));
  expect(mockPager.nativeTabBar?.selectedKey).toBe('holders');
  expect(holders.dataset.focused).toBe('true');
  expect(getByTestId('holders')).toBe(holders);
  expect(holders.textContent).toBe('1');
  expect(mockSetPage).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenCalledTimes(1);
  act(() => mockPager.onPageSelected({ nativeEvent: { position: 0 } }));
  expect(mockPager.nativeTabBar?.selectedKey).toBe('overview');
  expect(mockPager.stickyHeaderHeight).toBe(45);
  expect(changed).toHaveBeenCalledTimes(2);

  // A tap back to Overview must win while the first tap is in flight.
  mockSetPage.mockClear().mockReturnValueOnce(false);
  press('portfolio', 1);
  press('overview', 0);
  expect(mockSetPage.mock.calls).toEqual([[1], [0]]);
  expect(mockPager.nativeTabBar?.selectedKey).toBe('overview');
  expect(changed).toHaveBeenCalledTimes(2);
});

it('keeps the chart and each page state while selecting and renaming tabs', () => {
  const unmounted = jest.fn();
  const changed = jest.fn();
  function Chart() {
    useEffect(() => unmounted, []);
    return <canvas data-testid="chart" />;
  }
  function Tab({ children }: PropsWithChildren<{ name: string }>) {
    return children;
  }
  const renderTabBar: IMarketDetailPagerProps['renderTabBar'] = ({
    tabNames,
    onTabPress,
  }) => (
    <div>
      {tabNames.map((name) => (
        <button type="button" key={name} onClick={() => onTabPress(name)}>
          {name}
        </button>
      ))}
    </div>
  );
  const pager = (positionName: string) => (
    <MarketDetailPager
      initialTabName="Position"
      getStickyHeaderHeight={(tabKey) => (tabKey === 'portfolio' ? 89 : 45)}
      renderHeader={() => <Chart />}
      renderTabBar={renderTabBar}
      onTabChange={changed}
    >
      {[
        <Tab key="overview" name="Overview">
          <Page name="overview" />
        </Tab>,
        <Tab key="portfolio" name={positionName}>
          <Page name="portfolio" />
        </Tab>,
      ]}
    </MarketDetailPager>
  );
  const { getByTestId, getByText, rerender } = render(pager('Position'));
  const chart = getByTestId('chart');
  expect(getByTestId('native-pager').dataset.stickyHeaderHeights).toBe('45,89');
  expect(getByTestId('portfolio').dataset.focused).toBe('true');
  fireEvent.click(getByTestId('portfolio'));
  fireEvent.click(getByText('Overview'));
  expect(getByTestId('portfolio').dataset.focused).toBe('false');
  fireEvent.click(getByText('Position'));
  rerender(pager('My position'));
  expect(getByTestId('portfolio').dataset.focused).toBe('true');
  expect(getByTestId('portfolio').textContent).toBe('1');
  expect(getByTestId('chart')).toBe(chart);
  expect(unmounted).not.toHaveBeenCalled();
  expect(changed).toHaveBeenCalledTimes(2);
});

it('reveals the same header only after all initial native layout measurements are ready', () => {
  function Tab({ children }: PropsWithChildren<{ name: string }>) {
    return children;
  }
  function Header() {
    return <div data-testid="price-header">Quote</div>;
  }
  const { getByTestId } = render(
    <MarketDetailPager
      renderHeader={() => <Header />}
      renderTabBar={() => <div>Overview</div>}
      onTabChange={jest.fn()}
    >
      {[
        <Tab key="overview" name="Overview">
          <span>Content</span>
        </Tab>,
      ]}
    </MarketDetailPager>,
  );
  const header = getByTestId('price-header');
  const pager = getByTestId('native-pager');
  const measure = (id: string, width: number, height: number) =>
    act(() => mockLayouts[id]({ nativeEvent: { layout: { width, height } } }));
  expect(pager.style.opacity).toBe('0');
  measure('market-detail-native-header', 402, 0);
  expect(pager.dataset.headerHeight).toBe('1');
  measure('market-detail-native-header', 402, 454);
  measure('market-detail-native-sticky-header', 402, 45);
  expect(pager.style.opacity).toBe('0');
  measure('market-detail-native-pager-container', 402, 630);
  expect(pager.style.opacity).toBe('1');
  expect(pager.dataset.headerHeight).toBe('454');
  measure('market-detail-native-header', 402, 460);
  expect(pager.style.opacity).toBe('1');
  expect(getByTestId('price-header')).toBe(header);
});

it.each(['Overview', 'Financials', 'Position'])(
  'preserves the chart and surviving page state when Financials is removed from %s',
  (selectedTab) => {
    const unmounted = jest.fn();
    function Chart() {
      useEffect(() => unmounted, []);
      return <input aria-label="chart viewport" defaultValue="latest" />;
    }
    function Tab({ children }: PropsWithChildren<{ name: string }>) {
      return children;
    }
    const pager = (hasFinancials: boolean) => (
      <MarketDetailPager
        initialTabName={selectedTab}
        nativeTabBar={{
          controlled: true,
          items: [
            { key: 'overview', title: 'Overview' },
            ...(hasFinancials
              ? [{ key: 'financials', title: 'Financials' }]
              : []),
            { key: 'portfolio', title: 'Position' },
          ],
        }}
        renderHeader={() => <Chart />}
        renderTabBar={() => <div>Tabs</div>}
        onTabChange={jest.fn()}
      >
        {[
          <Tab key="overview" name="Overview">
            <Page name="overview" />
          </Tab>,
          ...(hasFinancials
            ? [
                <Tab key="financials" name="Financials">
                  <Page name="financials" />
                </Tab>,
              ]
            : []),
          <Tab key="portfolio" name="Position">
            <Page name="portfolio" />
          </Tab>,
        ]}
      </MarketDetailPager>
    );
    const { getByTestId, getByRole, rerender } = render(pager(true));
    const chart = getByRole('textbox', { name: 'chart viewport' });
    fireEvent.change(chart, { target: { value: 'historical candles' } });
    const position = getByTestId('portfolio');
    fireEvent.click(position);
    rerender(pager(false));
    expect(getByRole('textbox', { name: 'chart viewport' })).toBe(chart);
    expect((chart as HTMLInputElement).value).toBe('historical candles');
    expect(getByTestId('portfolio')).toBe(position);
    expect(mockPager.nativeTabBar?.selectedKey).toBe(
      selectedTab === 'Position' ? 'portfolio' : 'overview',
    );
    expect(position.textContent).toBe('1');
    expect(
      getByTestId(selectedTab === 'Position' ? 'portfolio' : 'overview').dataset
        .focused,
    ).toBe('true');
    expect(unmounted).not.toHaveBeenCalled();
  },
);

it('shows known header geometry and only forwards Android header gestures when laid out and unlocked', () => {
  function Tab({ children }: PropsWithChildren<{ name: string }>) {
    return children;
  }
  const renderPager = (scrollEnabled: boolean) => (
    <MarketDetailPager
      initialHeaderHeight={454}
      initialStickyHeaderHeight={45}
      renderHeader={() => <div data-testid="early-header">Price</div>}
      renderTabBar={() => <div>Overview</div>}
      onTabChange={jest.fn()}
      scrollEnabled={scrollEnabled}
    >
      {[
        <Tab key="overview" name="Overview">
          Body
        </Tab>,
      ]}
    </MarketDetailPager>
  );
  const { getByTestId, rerender } = render(renderPager(true));
  const header = getByTestId('early-header');
  const pager = getByTestId('native-pager');
  expect(pager.style.opacity).toBe('1');
  expect(pager.dataset.headerHeight).toBe('454');
  expect(pager.dataset.smooth).toBe('false');
  act(() => {
    for (const [id, height] of [
      ['market-detail-native-header', 454],
      ['market-detail-native-sticky-header', 45],
      ['market-detail-native-pager-container', 630],
    ] as const) {
      mockLayouts[id]({ nativeEvent: { layout: { width: 402, height } } });
    }
  });
  expect(pager.dataset.smooth).toBe('true');
  expect(getByTestId('early-header')).toBe(header);

  rerender(renderPager(false));
  expect(pager.dataset.smooth).toBe('false');
  expect(pager.style.opacity).toBe('1');
  expect(getByTestId('early-header')).toBe(header);

  rerender(renderPager(true));
  expect(pager.dataset.smooth).toBe('true');
  expect(getByTestId('early-header')).toBe(header);
});
