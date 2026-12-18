/** @jest-environment jsdom */

import type { PropsWithChildren, ReactNode, Ref } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IMarketAccountPortfolioResponse } from '@onekeyhq/shared/types/marketV2';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  SwapStockMobilePositions,
  SwapStockPositionsProvider,
  useSwapStockPositions,
} from './SwapStockPositions';

import type { WebCollapsiblePagerViewProps } from 'react-native-pager-view';

const mockPager = {
  swipe: jest.fn<void, [number]>(),
  start: jest.fn<void, []>(),
  idle: jest.fn<void, []>(),
};
let mockFocused = true;
let mockStockId = 'AAPL';
const mockLoad = jest.fn();
const mockSelectToken = jest.fn<void, [ISwapToken]>();
const mockFetch = jest.fn<
  Promise<IMarketAccountPortfolioResponse>,
  [unknown]
>();
const mockTokens: ISwapToken[] = [
  {
    networkId: 'evm--1',
    contractAddress: '0xAABB',
    accountAddress: 'account-a',
    symbol: 'AAPLon',
    decimals: 18,
    balanceParsed: '2',
    fiatValue: '200',
    price: '100',
    currency: 'usd',
    stock: { stockId: 'AAPL', subtitle: '', sourceLogoUri: '' },
  },
];
const otherStock: ISwapToken = {
  networkId: 'evm--1',
  contractAddress: '0xCCDD',
  symbol: 'MSFTon',
  decimals: 18,
  stock: { stockId: 'MSFT', subtitle: '', sourceLogoUri: '' },
};
const mockCurrentStockToken = {
  ...mockTokens[0],
  symbol: 'AAPLx',
  contractAddress: '0x1122',
};
let mockPositionTokens = mockTokens;

jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  useWindowDimensions: () => ({ width: 440, height: 900 }),
}));

jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useSharedValue: <T,>(value: T) => React.useRef({ value }).current,
    useAnimatedStyle: () => ({}),
    withTiming: (value: number) => value,
    __esModule: true,
    default: { Text: 'span' },
  };
});

jest.mock('react-native-pager-view', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    WebCollapsiblePagerView: ({
      ref,
      children,
      onPageSelected,
      onPageScrollStateChanged,
    }: WebCollapsiblePagerViewProps & { ref: Ref<unknown> }) => {
      const select = (position: number) =>
        onPageSelected?.({ nativeEvent: { position } } as Parameters<
          NonNullable<typeof onPageSelected>
        >[0]);
      React.useImperativeHandle(ref, () => ({
        setPage: select,
        setPageWithoutAnimation: select,
      }));
      mockPager.swipe.mockImplementation(select);
      mockPager.start.mockImplementation(() =>
        onPageScrollStateChanged?.({
          nativeEvent: { pageScrollState: 'dragging' },
        } as Parameters<NonNullable<typeof onPageScrollStateChanged>>[0]),
      );
      mockPager.idle.mockImplementation(() =>
        onPageScrollStateChanged?.({
          nativeEvent: { pageScrollState: 'idle' },
        } as Parameters<NonNullable<typeof onPageScrollStateChanged>>[0]),
      );
      return React.Children.map(children, (child, i) => (
        <div data-testid={`page-${i}`}>{child}</div>
      ));
    },
  };
});

jest.mock('@onekeyhq/components', () => {
  const { useMemo, forwardRef } =
    jest.requireActual<typeof import('react')>('react');
  const Stack = forwardRef<
    HTMLDivElement,
    PropsWithChildren<{ minHeight?: number }>
  >(({ children, minHeight }, ref) => (
    <div ref={ref} style={{ minHeight }}>
      {children}
    </div>
  ));
  Stack.displayName = 'MockStack';
  return {
    usePagerWheel: () => {},
    useScrollContentTabBarOffset: () => 80,
    useTheme: () => ({ text: { val: '#000' }, textSubdued: { val: '#555' } }),
    YStack: Stack,
    XStack: ({
      children,
      onPress,
      accessibilityState,
    }: PropsWithChildren<{
      onPress?: () => void;
      accessibilityState?: { selected: boolean };
    }>) =>
      onPress ? (
        <button
          type="button"
          aria-pressed={accessibilityState?.selected}
          onClick={onPress}
        >
          {children}
        </button>
      ) : (
        <div>{children}</div>
      ),
    SizableText: Stack,
    Checkbox: ({
      label,
      value,
      onChange,
    }: import('@onekeyhq/components').ICheckboxProps) => (
      <label>
        <input
          type="checkbox"
          checked={value === true}
          onChange={(event) => onChange?.(event.target.checked)}
        />
        {label}
      </label>
    ),
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useNetInfo: () => ({ isRawInternetReachable: true }),
    useDeferredPromise: () =>
      useMemo(
        () => ({
          resolve: () => {},
          reset: () => {},
          promise: Promise.resolve(),
        }),
        [],
      ),
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => ({
  swrCacheUtils: {},
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockFocused,
  useRouteIsFocusedWhenEnabled: () => mockFocused,
}));
jest.mock('../../hooks/useSwapPro', () => ({
  useSwapProSupportNetworksTokenList: () => ({
    hasAccount: true,
    positionTokenList: mockPositionTokens,
    positionLoading: false,
    positionLoadError: false,
    resolvedNetworkIds: ['evm--1'],
    swapProLoadSupportNetworksTokenListRun: mockLoad,
  }),
  useSwapProPositionsListFilter: () => ({ finallyTokenList: mockTokens }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapProEnableCurrentSymbolAtom: () =>
    jest.requireActual<typeof import('react')>('react').useState(false),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockDetailContext',
  () => ({
    useStockDetail: () => ({ stockId: mockStockId, tokenVariants: [] }),
  }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { swap: 'swap' },
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ id: 'usd' }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketAccountPortfolio: (params: unknown) => mockFetch(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/ScrollableFilterBar', () => ({
  useScrollableFilterBar: () => ({ handleItemLayout: jest.fn() }),
  ScrollableFilterBar: ({
    children,
    selectedItemId,
  }: PropsWithChildren<{ selectedItemId: string }>) => (
    <div role="tablist" data-selected={selectedItemId}>
      {children}
    </div>
  ),
}));
jest.mock('./SwapHistoryClearButton', () => ({
  __esModule: true,
  default: () => <button type="button">Clear stock history</button>,
}));
jest.mock('./SwapMarketHistoryList', () => ({
  __esModule: true,
  default: ({
    firstSectionRightAction,
  }: {
    firstSectionRightAction: ReactNode;
  }) => <div>Stock orders{firstSectionRightAction}</div>,
}));
jest.mock('./SwapPendingHistoryList', () => ({
  __esModule: true,
  default: () => <div>Recent orders</div>,
}));
jest.mock('./SwapProPositionsList', () => ({
  __esModule: true,
  default: ({
    filterToken,
    positionTokenList,
    onTokenPress,
  }: {
    filterToken?: ISwapToken[];
    positionTokenList: ISwapToken[];
    onTokenPress: (token: ISwapToken) => void;
  }) => (
    <div>
      Stock positions
      {(filterToken ?? positionTokenList).map((token) => (
        <button
          key={token.symbol}
          type="button"
          onClick={() => onTokenPress(token)}
        >
          {token.symbol}
        </button>
      ))}
    </div>
  ),
}));
jest.mock('./SwapStockMarketProvider', () => ({
  useSwapStockSelection: () => ({
    selectToken: mockSelectToken,
    displayStockId: mockStockId,
    displayTokenVariants: [],
  }),
}));
jest.mock('./SwapStockTradeProvider', () => ({
  useSwapStockTradeContext: () => ({
    currentStockToken: mockCurrentStockToken,
  }),
}));

const originalIdle = globalThis.requestIdleCallback;
const originalCancelIdle = globalThis.cancelIdleCallback;

const networks = [{ networkId: 'evm--1', name: 'Ethereum', symbol: 'ETH' }];
function Consumer({ name }: { name: string }) {
  const data = useSwapStockPositions();
  const pnl = data?.pnlMap.get('evm--1-0xAABB');
  return (
    <div data-testid={name}>
      {JSON.stringify({
        pnl: pnl?.totalPnlUsd,
        portfolio: data?.portfolio.positionListData.map((item) => ({
          amount: item.amount,
          pnl: item.pnl?.totalPnlUsd,
        })),
      })}
    </div>
  );
}
function App({ ready = true }: { ready?: boolean }) {
  return (
    <SwapStockPositionsProvider networks={networks} ready={ready}>
      <Consumer name="left" />
      <Consumer name="right" />
    </SwapStockPositionsProvider>
  );
}
beforeEach(() => {
  jest.useFakeTimers();
  globalThis.requestIdleCallback = (callback) =>
    Number(
      globalThis.setTimeout(
        () => callback({ didTimeout: false, timeRemaining: () => 50 }),
        0,
      ),
    );
  globalThis.cancelIdleCallback = (id) => globalThis.clearTimeout(id);
  mockFocused = true;
  mockStockId = 'AAPL';
  mockPositionTokens = mockTokens;
  mockSelectToken.mockClear();
  mockLoad.mockReset();
  mockFetch.mockReset().mockResolvedValue({
    list: [
      {
        accountAddress: 'account-a',
        tokenAddress: '0xAABB',
        amount: '2',
        symbol: 'AAPLon',
        tokenPrice: '100',
        totalPrice: '200',
        pnl: {
          isPnlSupported: true,
          totalPnlUsd: '12',
          totalPnlPercent: '6',
          unrealizedPnlUsd: '8',
          unrealizedPnlPercent: '4',
        },
      },
    ],
  });
});
afterEach(() => {
  globalThis.requestIdleCallback = originalIdle;
  globalThis.cancelIdleCallback = originalCancelIdle;
  jest.useRealTimers();
});

function renderMobilePositions(
  tokens: ISwapToken[],
  lockToCurrentStock = false,
) {
  mockPositionTokens = tokens;
  render(
    <SwapStockPositionsProvider networks={networks} ready={false}>
      <SwapStockMobilePositions
        networks={networks}
        storeName={EJotaiContextStoreNames.swap}
        lockToCurrentStock={lockToCurrentStock}
      />
    </SwapStockPositionsProvider>,
  );
}

it('switches mobile Stocks between positions and order history without duplicating the preview', () => {
  renderMobilePositions([...mockTokens, otherStock]);
  const positions = screen.getByRole('button', {
    name: ETranslations.perp_position_title,
  });
  const history = screen.getByRole('button', {
    name: ETranslations.Limit_order_history,
  });
  const tabList = screen.getByRole('tablist');
  expect(tabList.dataset.selected).toBe('Positions');
  expect(positions.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText(ETranslations.stocks_current_stock)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'MSFTon' })).toBeTruthy();
  expect(screen.getByText('Stock positions')).toBeTruthy();
  expect(screen.getByText('Recent orders')).toBeTruthy();
  expect(screen.queryByText('Stock orders')).toBeNull();

  fireEvent.click(history);
  expect(tabList.dataset.selected).toBe('SwapOrderHistory');
  expect(history.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText('Stock orders')).toBeTruthy();
  expect(
    screen.getByRole('button', { name: 'Clear stock history' }),
  ).toBeTruthy();
  expect(screen.queryByText(ETranslations.stocks_current_stock)).toBeNull();
  expect(screen.queryByText('Stock positions')).toBeNull();
  expect(screen.queryByText('Recent orders')).toBeNull();

  fireEvent.click(positions);
  expect(tabList.dataset.selected).toBe('Positions');
  expect(screen.getByText(ETranslations.stocks_current_stock)).toBeTruthy();
  expect(screen.queryByText('Stock orders')).toBeNull();
});

it('shows the neighboring page during a drag and clears it on cancellation', () => {
  renderMobilePositions(mockTokens);
  act(() => mockPager.start());
  expect(screen.getByText('Recent orders')).toBeTruthy();
  expect(screen.getByText('Stock orders')).toBeTruthy();
  act(() => mockPager.idle());
  expect(screen.queryByText('Stock orders')).toBeNull();
  expect(screen.getByText('Recent orders')).toBeTruthy();
});

it('keeps the selected Stocks tab and the list in sync when swiping in both directions', () => {
  renderMobilePositions(mockTokens);
  const tabs = screen.getByRole('tablist');
  act(() => mockPager.swipe(1));
  expect(tabs.dataset.selected).toBe('SwapOrderHistory');
  expect(screen.getByText('Stock orders')).toBeTruthy();
  expect(screen.queryByText('Recent orders')).toBeNull();
  act(() => mockPager.swipe(0));
  expect(tabs.dataset.selected).toBe('Positions');
  expect(screen.getByText('Stock positions')).toBeTruthy();
});

function getMobilePageLayout() {
  const positions = screen.getByTestId('page-0').firstElementChild
    ?.firstElementChild as HTMLElement;
  const history = screen.getByTestId('page-1').firstElementChild
    ?.firstElementChild as HTMLElement;
  const panel = screen.getByTestId('page-0').parentElement as HTMLElement;
  const rect = jest.spyOn(panel, 'getBoundingClientRect');
  return { positions, history, panel, rect };
}

it('centers the history preview at its final height before the swipe commits', () => {
  renderMobilePositions(mockTokens);
  const { positions, history, rect } = getMobilePageLayout();
  const initialHeight = positions.style.minHeight;
  rect.mockReturnValue({ top: 400, height: 1200 } as DOMRect);
  act(() => mockPager.start());
  expect(history.style.minHeight).toBe('420px');
  expect(positions.style.minHeight).toBe(initialHeight);
  // Cancel, scroll vertically, then drag again. Only the preview should move.
  rect.mockReturnValue({ top: 520, height: 1200 } as DOMRect);
  act(() => mockPager.start());
  expect(history.style.minHeight).toBe('300px');
  expect(positions.style.minHeight).toBe(initialHeight);
  act(() => mockPager.swipe(1));
  expect(history.style.minHeight).toBe('300px');
  rect.mockReturnValue({ top: 640, height: 300 } as DOMRect);
  act(() => mockPager.start());
  expect(positions.style.minHeight).toBe('180px');
  act(() => mockPager.swipe(0));
  expect(history.style.minHeight).toBe('300px');
  expect(positions.style.minHeight).toBe('180px');
});

it('keeps the current scroll offset reachable when a swipe replaces a tall list with a short one', () => {
  renderMobilePositions(mockTokens);
  const { positions, history, rect } = getMobilePageLayout();
  expect(positions.contains(screen.getByText('Recent orders'))).toBe(true);
  rect.mockReturnValue({ top: 500, height: 1200 } as DOMRect);
  act(() => mockPager.swipe(1));
  // 900px window minus the 80px bottom bar and 500px above the tabs.
  expect(history.style.minHeight).toBe('320px');
  rect.mockReturnValue({ top: 720, height: 320 } as DOMRect);
  fireEvent.click(
    screen.getByRole('button', { name: ETranslations.perp_position_title }),
  );
  expect(positions.style.minHeight).toBe('100px');
  rect.mockReturnValue({ top: 300, height: 210 } as DOMRect);
  act(() => mockPager.swipe(1));
  expect(history.style.minHeight).toBe('210px');
});

it('keeps the outgoing depth during the swipe but caps the selected page at one viewport', () => {
  renderMobilePositions(mockTokens);
  const { history, rect } = getMobilePageLayout();
  rect.mockReturnValue({ top: -1800, height: 3600 } as DOMRect);
  act(() => mockPager.start());
  expect(history.style.minHeight).toBe('2620px');
  act(() => mockPager.swipe(1));
  expect(history.style.minHeight).toBe('820px');
});

it('sizes the panel from the selected content only', () => {
  renderMobilePositions(mockTokens);
  const { positions, history, panel } = getMobilePageLayout();
  jest
    .spyOn(positions, 'getBoundingClientRect')
    .mockReturnValue({ height: 1250 } as DOMRect);
  jest
    .spyOn(history, 'getBoundingClientRect')
    .mockReturnValue({ height: 312.5 } as DOMRect);
  act(() => mockPager.swipe(1));
  expect(panel.style.height).toBe('313px');
  act(() => mockPager.swipe(0));
  expect(panel.style.height).toBe('1250px');
});

it('restores each list depth without scrolling the form to the top', () => {
  renderMobilePositions(mockTokens);
  const { rect, panel } = getMobilePageLayout();
  const host = panel.parentElement as HTMLElement;
  host.style.overflowY = 'auto';
  host.scrollTop = 800;
  rect.mockImplementation(
    () => ({ top: 600 - host.scrollTop, height: 1400 }) as DOMRect,
  );
  act(() => mockPager.swipe(1));
  expect(host.scrollTop).toBe(600);
  host.scrollTop = 680;
  act(() => mockPager.swipe(0));
  expect(host.scrollTop).toBe(800);
  act(() => mockPager.swipe(1));
  expect(host.scrollTop).toBe(680);
  host.scrollTop = 0;
  act(() => mockPager.swipe(0));
  expect(host.scrollTop).toBe(0);
});

it('toggles the current stock filter from the mobile checkbox label', () => {
  renderMobilePositions([...mockTokens, otherStock]);
  const label = screen.getByText(ETranslations.stocks_current_stock);
  fireEvent.click(label);
  expect(screen.getByRole('button', { name: 'AAPLon' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'MSFTon' })).toBeNull();
  fireEvent.click(label);
  expect(screen.getByRole('button', { name: 'MSFTon' })).toBeTruthy();
});

it('shows only variants of the current stock in the Market stock trade modal', () => {
  const otherVariant: ISwapToken = {
    ...mockCurrentStockToken,
    networkId: 'evm--56',
    contractAddress: '0xEEFF',
    symbol: 'AAPLB',
    stock: { underlyingAssetTicker: 'AAPL', subtitle: '', sourceLogoUri: '' },
  };
  const heldToken = { ...mockCurrentStockToken, stock: undefined };
  renderMobilePositions(
    [
      ...mockTokens,
      heldToken,
      otherStock,
      otherVariant,
      { ...heldToken, networkId: 'evm--56', symbol: 'OTHER' },
    ],
    true,
  );
  expect(screen.queryByRole('button', { name: 'MSFTon' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'OTHER' })).toBeNull();
  expect(screen.queryByText(ETranslations.stocks_current_stock)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'AAPLon' }));
  expect(mockSelectToken).toHaveBeenCalledWith(mockTokens[0]);
  fireEvent.click(screen.getByRole('button', { name: 'AAPLx' }));
  expect(mockSelectToken).toHaveBeenLastCalledWith({
    ...heldToken,
    stock: expect.objectContaining({ stockId: 'AAPL' }),
  });
  fireEvent.click(screen.getByRole('button', { name: 'AAPLB' }));
  expect(mockSelectToken).toHaveBeenLastCalledWith({
    ...otherVariant,
    stock: { ...otherVariant.stock, stockId: 'AAPL' },
  });
});

it('shares one PnL read and one portfolio projection between both consumers', async () => {
  const { rerender, unmount } = render(<App />);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('left').textContent).toBe(
    screen.getByTestId('right').textContent,
  );
  expect(JSON.parse(screen.getByTestId('left').textContent ?? '{}')).toEqual({
    pnl: '12',
    portfolio: [{ amount: '2', pnl: '12' }],
  });
  mockStockId = 'MSFT';
  rerender(<App />);
  expect(
    JSON.parse(screen.getByTestId('left').textContent ?? '{}').portfolio,
  ).toEqual([]);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  expect(mockFetch).toHaveBeenCalledTimes(1);
  unmount();
});

it('refreshes native holdings while focused and stops on blur, not-ready and unmount', async () => {
  const { rerender, unmount } = render(<App />);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(30_000);
  });
  expect(mockLoad).toHaveBeenCalledTimes(2);
  mockFocused = false;
  rerender(<App />);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(30_000);
  });
  expect(mockLoad).toHaveBeenCalledTimes(2);
  mockFocused = true;
  rerender(<App ready={false} />);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(30_000);
  });
  expect(mockLoad).toHaveBeenCalledTimes(2);
  rerender(<App />);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(15_000);
  });
  expect(mockLoad).toHaveBeenCalledTimes(3);
  unmount();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(30_000);
  });
  expect(mockLoad).toHaveBeenCalledTimes(3);
});
