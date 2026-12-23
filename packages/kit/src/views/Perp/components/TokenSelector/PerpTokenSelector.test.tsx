/** @jest-environment jsdom */

import { createContext, useContext, useMemo, useRef, useState } from 'react';
import type {
  Dispatch,
  KeyboardEvent,
  ReactElement,
  ReactNode,
  Ref,
  SetStateAction,
} from 'react';

import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { ITokenSelectorFavoriteOrderEntry } from '@onekeyhq/shared/src/utils/perpsTokenSelectorFavorites';
import type { IPerpTokenSelectorConfig } from '@onekeyhq/shared/types/hyperliquid';

import MobileTokenSelector from './MoblieTokenSelector';
import {
  PerpTokenSelector,
  PerpTokenSelectorSidebar,
} from './PerpTokenSelector';

import type { ITokenSelectorListItem } from './PerpTokenSelector';

type IFavorites = { favorites: string[] };
type IOrder = { sequence: ITokenSelectorFavoriteOrderEntry[] };
type ITestState = {
  perpRanking: [
    typeof mockContexts.assetCtxsByDex,
    Dispatch<SetStateAction<typeof mockContexts.assetCtxsByDex>>,
  ];
  spotRanking: [typeof mockEmpty, Dispatch<SetStateAction<typeof mockEmpty>>];
  routeFocused: boolean;
  config: IPerpTokenSelectorConfig;
  setConfig: Dispatch<SetStateAction<IPerpTokenSelectorConfig>>;
  favorites: IFavorites;
  setFavorites: Dispatch<SetStateAction<IFavorites>>;
  order: IOrder;
  setOrder: Dispatch<SetStateAction<IOrder>>;
};
const mockState = createContext<ITestState | undefined>(undefined);
function useMockState() {
  const value = useContext(mockState);
  if (!value) throw new OneKeyLocalError('Missing selector test state');
  return value;
}
const mockAssets = ['BTC', 'ETH', 'SOL'].map((name, assetId) => ({
  name,
  assetId,
  maxLeverage: 20,
}));
const mockContexts = { assetCtxsByDex: [[{ markPx: '1', dayNtlVlm: '1' }]] };
const mockEmpty = {};
const mockGetSpotMeta = jest.fn(async () => ({
  universes: [] as {
    name: string;
    baseName: string;
    quoteName: string;
    assetId: number;
  }[],
}));
const mockSpotPrices = jest.fn<
  Promise<Record<string, { markPx: string; dayNtlVlm: string }>>,
  []
>(async () => ({}));
const mockMetaListeners = new Set<() => void>();
const mockPriceListeners = new Set<() => void>();
let mockUniverse = [mockAssets];
const mockSetUniverse = jest.fn();
const mockSetAliases = jest.fn();
const mockSpotFavorites = { favorites: [] };
const mockTabs = [{ tabId: 'stocks', name: 'Stocks', tokens: ['ETH'] }];
const mockSwitch = jest.fn().mockResolvedValue(undefined);
const mockScrollIntoView = jest.fn();
const mockClosePopover = jest.fn();
const mockFavorite = jest.fn().mockResolvedValue(undefined);
const mockActions = {
  current: {
    setTradeRouteViewState: jest.fn(),
    setTokenSelectorOpen: jest.fn(),
    markAllAssetCtxsRequired: jest.fn(),
    markAllAssetCtxsNotRequired: jest.fn(),
    switchTradeInstrument: mockSwitch,
  },
};
const mockIntl = { formatMessage: ({ id }: { id: string }) => id };
const mockLog = jest.fn();

const mockPageMounted = jest.fn<void, [() => void]>();
const mockSpotQuotes = {
  '@1': { markPx: '1', dayNtlVlm: '30000000' },
  '@2': { markPx: '2', dayNtlVlm: '50000000' },
};
jest.mock('../../PerpsAccountSelectorProviderMirror', () => ({
  PerpsAccountSelectorProviderMirror: ({ children }: { children: ReactNode }) =>
    children,
}));
jest.mock('../../PerpsProviderMirror', () => ({
  PerpsProviderMirror: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('../../hooks/usePerpTokenSelectorSelection', () => ({
  usePerpTokenSelectorSelection: () => mockSwitch,
  usePerpTokenSelectorOpenAnalytics: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/components/ScrollableFilterBar', () => ({
  ScrollableFilterBar: ({ children }: { children: ReactNode }) => children,
  useScrollableFilterBar: () => ({ handleItemLayout: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/components/TradingTabs', () => ({
  TradingTabs: ({
    tabs,
    activeTab,
    onTabChange,
    children,
  }: import('@onekeyhq/kit/src/components/MobileTradingTabBar').ITradingTabsProps<string>) => (
    <>
      {tabs.map((tab) => (
        <div key={tab} data-testid={tab} data-selected={tab === activeTab}>
          <button type="button" onClick={() => onTabChange(tab)}>
            {tab}
          </button>
          {children(tab, tab === activeTab)}
        </div>
      ))}
    </>
  ),
}));

jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
jest.mock('react-intl', () => ({ useIntl: () => mockIntl }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isExtensionUi: false, isWeb: true },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      error: {
        log: (...args: unknown[]) => {
          mockLog(...args);
        },
      },
    },
    perp: { tokenSelector: new Proxy({}, { get: () => mockLog }) },
  },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    simpleDb: { perp: { getExpectMaxBuilderFee: async () => 1 } },
    serviceHyperliquid: {
      getTradingUniverse: async () => ({ universesByDex: mockUniverse }),
      getTokenSearchAliases: async () => mockEmpty,
      refreshTradingMeta: async () => undefined,
      getSpotMeta: () => mockGetSpotMeta(),
      refreshSpotMeta: async () => undefined,
      updateTokenSelectorFavorite: async (...args: unknown[]) => {
        await mockFavorite(...args);
      },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => mockActions,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => ({
  useTradeRouteViewStateAtom: () => [
    { routeFocused: useMockState().routeFocused },
  ],
  usePerpsTokenSelectorUniverseAtom: () => [mockUniverse, mockSetUniverse],
  usePerpsAllAssetCtxsByDex: () => mockContexts.assetCtxsByDex,
  usePerpsAllAssetCtxsAtom: () => [mockContexts],
  usePerpSelectorRankingAtom: () => useMockState().perpRanking,
  useSpotSelectorRankingAtom: () => useMockState().spotRanking,
  usePerpsTokenSearchAliasesAtom: () => [mockEmpty, mockSetAliases],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [{ mobileTradingMode: 'pro' }],
  usePerpsActiveAccountAtom: () => [{ walletType: 'test' }],
  usePerpTokenSelectorConfigPersistAtom: () => {
    const state = useMockState();
    return [state.config, state.setConfig];
  },
  usePerpTokenSelectorTabsAtom: () => [mockTabs],
  useSpotAssetCtxsMapAtom: () => [mockSpotQuotes],
  useSpotExternalMarketCapsAtom: () => [mockEmpty],
  usePerpTokenFavoritesPersistAtom: () => {
    const state = useMockState();
    return [state.favorites, state.setFavorites];
  },
  useSpotTokenFavoritesPersistAtom: () => [mockSpotFavorites, jest.fn()],
  usePerpsFavoritesOrderPersistAtom: () => {
    const state = useMockState();
    return [state.order, state.setOrder];
  },
  spotAssetCtxsMapAtom: {
    get: () => mockSpotPrices(),
    sub: (listener: () => void) => {
      mockPriceListeners.add(listener);
      return () => mockPriceListeners.delete(listener);
    },
  },
  spotPairDisplayNameMapAtom: {
    sub: (listener: () => void) => {
      mockMetaListeners.add(listener);
      return () => mockMetaListeners.delete(listener);
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/spot', () => ({
  useSpotActiveAssetCtxAtom: () => [undefined],
}));
jest.mock('../../hooks', () => ({
  ...jest.requireActual<typeof import('../../hooks/usePerpTokenSelector')>(
    '../../hooks/usePerpTokenSelector',
  ),
  usePerpActiveTabValidation: jest.fn(),
  usePrewarmPerpsTokenSelectorImages: () => jest.fn(),
  usePerpsFavorites: ({ mode }: { mode: string }) => {
    const { favorites } = useMockState();
    return {
      isReady: true,
      favoriteItems:
        mode === 'spot'
          ? []
          : mockAssets
              .filter((asset) => favorites.favorites.includes(asset.name))
              .map((asset) => ({
                mode: 'perp',
                coinName: asset.name,
                assetId: asset.assetId,
                dexIndex: 0,
              })),
    };
  },
}));
let mockCurrentMarket = { mode: 'perp', coin: 'BTC' };
jest.mock('../../hooks/useActiveTradeDisplay', () => ({
  useActiveTradeDisplay: () => ({
    ...mockCurrentMarket,
    displayName: mockCurrentMarket.coin,
    baseName: mockCurrentMarket.coin,
  }),
}));
jest.mock('../../hooks/usePerpsActiveAssetCtxDisplay', () => ({
  usePerpsActiveAssetCtxDisplay: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => jest.fn());
jest.mock('@onekeyhq/kit/src/hooks/useListenTabFocusState', () => jest.fn());
jest.mock('@onekeyhq/kit/src/utils/coldStartImagePreload', () => ({
  prewarmPerpsTokenSelectorImages: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/views/Market/components/PerpsBadges', () => ({
  LeverageBadge: () => null,
  SubtitleText: () => null,
  PerpDexBadge: () => null,
}));
jest.mock('../../utils/preloadPerpsTokenSelector', () => ({
  preloadPerpsMobileTokenSelectorPage: jest.fn(),
}));
jest.mock('../../utils/mobileLayoutTrace', () => ({
  tracePerpsMobileLayout: jest.fn(),
}));
jest.mock('../../utils/tokenSelectorPerf', () => ({
  startTokenSelectorPerfMeasure: () => undefined,
}));
jest.mock('./FavoritesEmptyState', () => ({
  FavoritesEmptyState: () => <div>Empty favorites</div>,
}));
jest.mock('./PerpNativeTokenSelectorList', () => ({
  PerpNativeTokenSelectorList: ({
    items,
    visible,
  }: {
    items: ITokenSelectorListItem[];
    visible: boolean;
  }) => (
    <div data-testid="native-selector-list" data-visible={visible}>
      {items.map((item) => (
        <span key={item.tokenName ?? item.spotUniverse?.name}>
          {item.tokenName ?? item.spotUniverse?.name}
        </span>
      ))}
    </div>
  ),
}));
jest.mock('../../hooks/usePerpTokenSelector', () => ({
  ...jest.requireActual<typeof import('../../hooks/usePerpTokenSelector')>(
    '../../hooks/usePerpTokenSelector',
  ),
  useTokenSelectorSpotQuotes: () => mockSpotQuotes,
}));
jest.mock('./PerpTokenSelectorRow', () => ({
  SPOT_TOKEN_SELECTOR_DESKTOP_COLUMN_LAYOUT: {
    asset: { flex: 1 },
    price: { flex: 1 },
    change24h: { flex: 1 },
    volume: { flex: 1 },
    marketCap: { flex: 1 },
  },
  MIXED_TOKEN_SELECTOR_DESKTOP_COLUMN_LAYOUT: {
    volume: { flex: 1 },
    marketCap: { flex: 1 },
  },
  PerpTokenSelectorRow: ({
    active,
    mockedToken,
    isOnModal,
    desktopLayout,
    isCurrentMarket,
    isKeyboardSelected,
    registerKeyboardRow,
  }: {
    active?: boolean;
    mockedToken: ITokenSelectorListItem;
    isOnModal?: boolean;
    desktopLayout: string;
    isCurrentMarket?: boolean;
    isKeyboardSelected: boolean;
    registerKeyboardRow: (coin: string, node: unknown) => void;
  }) => (
    <div
      ref={(node) => registerKeyboardRow?.(mockedToken.tokenName ?? '', node)}
      data-testid={`row-${mockedToken.tokenName ?? mockedToken.spotUniverse?.baseName ?? ''}`}
      data-active={active}
      data-layout={isOnModal ? 'mobile' : desktopLayout}
      aria-current={isCurrentMarket}
      data-selected={isKeyboardSelected}
    >
      {mockedToken.tokenName}
    </div>
  ),
}));
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Primitive = ({
    children,
    onPress,
    role,
    testID,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    role?: string;
    testID?: string;
  }) =>
    onPress ? (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div role={role}>{children}</div>
    );
  return {
    Page: Object.assign(Primitive, { Header: () => null, Body: Primitive }),
    useIsOverlayPage: () => true,
    useScrollContentTabBarOffset: () => 0,
    usePageMounted: (callback: () => void) => mockPageMounted(callback),
    NumberSizeableText: Primitive,
    useSafeAreaInsets: () => ({ bottom: 0 }),
    Badge: Object.assign(Primitive, { Text: Primitive }),
    XStack: Primitive,
    YStack: Primitive,
    Stack: Primitive,
    IconButton: Primitive,
    ScrollView: ({
      children,
      testID,
      ref,
      onLayout,
      onContentSizeChange,
      onScroll,
    }: {
      children: ReactNode;
      testID?: string;
      ref?: Ref<HTMLDivElement>;
      onLayout?: (event: {
        nativeEvent: { layout: { width: number } };
      }) => void;
      onContentSizeChange?: (width: number) => void;
      onScroll?: (event: {
        nativeEvent: { contentOffset: { x: number } };
      }) => void;
    }) => (
      <div
        ref={ref}
        data-testid={testID}
        onScroll={({ currentTarget }) => {
          onLayout?.({
            nativeEvent: { layout: { width: currentTarget.clientWidth } },
          });
          onContentSizeChange?.(currentTarget.scrollWidth);
          onScroll?.({
            nativeEvent: { contentOffset: { x: currentTarget.scrollLeft } },
          });
        }}
      >
        {children}
      </div>
    ),
    SizableText: Primitive,
    DebugRenderTracker: Primitive,
    Icon: ({ name, color }: { name: string; color?: string }) => (
      <span aria-hidden="true" data-icon={name} data-color={color} />
    ),
    Skeleton: () => <span aria-hidden="true" />,
    Spinner: () => null,
    Popover: ({
      open,
      onOpenChange,
      renderTrigger,
      renderContent,
    }: {
      open: boolean;
      onOpenChange: (open: boolean) => void;
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => (
      <>
        <button type="button" onClick={() => onOpenChange(!open)}>
          {renderTrigger}
        </button>
        {open ? <div role="dialog">{renderContent}</div> : null}
      </>
    ),
    usePopoverContext: () => ({ closePopover: mockClosePopover }),
    useMedia: () => ({ gtMd: true }),
    ListView: function MockListView({
      data,
      ref,
      renderItem,
      ListEmptyComponent,
    }: {
      data: ITokenSelectorListItem[];
      ref?: Ref<{ scrollToOffset: (options: { offset: number }) => void }>;
      renderItem: (props: {
        item: ITokenSelectorListItem;
        index: number;
      }) => ReactElement;
      ListEmptyComponent: ReactNode;
    }) {
      const list = React.useRef<HTMLDivElement>(null);
      React.useImperativeHandle(
        ref,
        () => ({
          getScrollableNode: () => null,
          scrollToOffset: ({ offset }) => {
            if (list.current) list.current.scrollTop = offset;
          },
        }),
        [],
      );
      return (
        <div ref={list} data-testid="selector-list">
          {data.length
            ? data.map((item, index) => (
                <div key={item.tokenName ?? item.spotUniverse?.name}>
                  {renderItem({ item, index })}
                </div>
              ))
            : ListEmptyComponent}
        </div>
      );
    },
    SearchBar: ({
      autoFocus,
      id,
      onChange,
      onChangeText,
      onKeyPress,
      onSubmitEditing,
    }: {
      autoFocus?: boolean;
      id?: string;
      onChange: (event: { nativeEvent: { text: string } }) => void;
      onChangeText: (text: string) => void;
      onKeyPress: (event: KeyboardEvent<HTMLInputElement>) => void;
      onSubmitEditing: (event: {
        nativeEvent: { text: string; isComposing: boolean };
        preventDefault: () => void;
      }) => void;
    }) => {
      const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(
        undefined,
      );
      return (
        <input
          id={id}
          autoFocus={autoFocus}
          aria-label="Search asset"
          onChange={(event) => {
            const text = event.target.value;
            onChange({ nativeEvent: { text } });
            clearTimeout(timeout.current);
            timeout.current = setTimeout(() => onChangeText(text), 300);
          }}
          onKeyDown={(event) => {
            onKeyPress(event);
            if (event.key === 'Enter')
              onSubmitEditing({
                nativeEvent: {
                  text: event.currentTarget.value,
                  isComposing: event.nativeEvent.isComposing,
                },
                preventDefault: () => event.preventDefault(),
              });
          }}
        />
      );
    },
  };
});

function TestSelector({
  tab = 'perps',
  sidebar = false,
  mobile = false,
  ticker = !sidebar && !mobile,
  routeFocused = true,
  favorites = ['BTC', 'ETH', 'SOL'],
}: {
  tab?: string;
  favorites?: string[];
  sidebar?: boolean;
  mobile?: boolean;
  ticker?: boolean;
  routeFocused?: boolean;
}) {
  const [config, setConfig] = useState<IPerpTokenSelectorConfig>({
    activeTab: tab,
    field: 'volume24h',
    direction: 'desc',
  });
  const [favoriteState, setFavorites] = useState<IFavorites>({ favorites });
  const [order, setOrder] = useState<IOrder>({ sequence: [] });
  const [perpRanking, setPerpRanking] = useState<
    typeof mockContexts.assetCtxsByDex
  >([]);
  const [spotRanking, setSpotRanking] = useState(mockEmpty);
  const value = useMemo<ITestState>(
    () => ({
      perpRanking: [perpRanking, setPerpRanking],
      spotRanking: [spotRanking, setSpotRanking],
      routeFocused,
      config,
      setConfig,
      favorites: favoriteState,
      setFavorites,
      order,
      setOrder,
    }),
    [config, favoriteState, order, routeFocused, perpRanking, spotRanking],
  );
  return (
    <mockState.Provider value={value}>
      {mobile ? <MobileTokenSelector /> : null}
      {ticker ? <PerpTokenSelector /> : null}
      {sidebar ? <PerpTokenSelectorSidebar /> : null}
    </mockState.Provider>
  );
}
async function mount({
  query,
  ...props
}: Parameters<typeof TestSelector>[0] & { query?: string } = {}) {
  await act(async () => {
    render(<TestSelector {...props} />);
  });
  if (!props.sidebar) {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /BTCUSDC/ }));
    });
  }
  const input = screen.getByRole('textbox', { name: 'Search asset' });
  if (query) {
    fireEvent.change(input, { target: { value: query } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
  }
  return input;
}
function selected() {
  return screen.getByRole('status').textContent;
}
function key(input: HTMLElement, value: string, extra = {}) {
  fireEvent.keyDown(input, { key: value, ...extra });
}

it('keeps mobile favorites, perp category and spot lists at their own scroll positions', async () => {
  mockSpotPrices.mockResolvedValueOnce(mockSpotQuotes);
  mockGetSpotMeta.mockResolvedValueOnce({
    universes: [
      { name: '@1', baseName: 'HYPE', quoteName: 'USDC', assetId: 10_001 },
    ],
  });
  await act(async () => {
    render(<TestSelector mobile favorites={['SOL']} />);
  });
  const list = (tab: string) =>
    within(screen.getByTestId(tab)).getByTestId('selector-list');
  const select = (tab: string) =>
    fireEvent.click(screen.getByRole('button', { name: tab }));
  select('Stocks');
  const perps = list('perps');
  perps.scrollTop = 120;
  select('favorites');
  const favorites = list('favorites');
  favorites.scrollTop = 240;
  select('spot');
  const spot = list('spot');
  spot.scrollTop = 360;
  select('perps');
  expect(list('perps')).toBe(perps);
  expect(list('perps').scrollTop).toBe(120);
  expect(perps.textContent).toBe('ETH');
  expect(favorites.textContent).toBe('SOL');
  expect(within(spot).getByTestId('row-HYPE')).toBeTruthy();
  select('favorites');
  expect(list('favorites').scrollTop).toBe(240);
  select('spot');
  expect(list('spot').scrollTop).toBe(360);
  fireEvent.click(
    within(screen.getByTestId('spot')).getByRole('button', { name: /volume/i }),
  );
  expect(list('spot').scrollTop).toBe(0);
  expect(list('favorites').scrollTop).toBe(240);
  expect(list('perps').scrollTop).toBe(120);
});

it('keeps mobile page rankings and sort arrows when another page is sorted', async () => {
  const initial = mockContexts.assetCtxsByDex;
  mockSpotPrices.mockResolvedValueOnce(mockSpotQuotes);
  mockGetSpotMeta.mockResolvedValueOnce({
    universes: [
      { name: '@1', baseName: 'HYPE', quoteName: 'USDC', assetId: 10_001 },
      { name: '@2', baseName: 'PURR', quoteName: 'USDC', assetId: 10_002 },
    ],
  });
  try {
    await act(async () => {
      render(<TestSelector mobile />);
    });
    const page = (tab: string) => within(screen.getByTestId(tab));
    const list = (tab: string) => page(tab).getByTestId('selector-list');
    const select = (tab: string) =>
      fireEvent.click(screen.getByRole('button', { name: tab }));
    const spotRows = () =>
      page('spot')
        .getAllByTestId(/^row-/)
        .map((row) => row.dataset.testid);
    const volume = (tab: string) =>
      page(tab).getByRole('button', { name: /volume/i });
    const arrows = (tab: string) =>
      Array.from(volume(tab).querySelectorAll('[data-icon]'), (icon) =>
        icon.getAttribute('data-color'),
      );

    expect(list('perps').textContent).toBe('BTCETHSOL');
    list('perps').scrollTop = 120;
    select('spot');
    expect(spotRows()).toEqual(['row-PURR', 'row-HYPE']);
    fireEvent.click(volume('spot'));
    expect(arrows('spot')).toEqual(['$icon', '$iconSubdued']);
    expect(spotRows()).toEqual(['row-HYPE', 'row-PURR']);
    expect(list('perps').textContent).toBe('BTCETHSOL');

    // Only the page explicitly sorted after this quote update should see ETH first.
    mockContexts.assetCtxsByDex = [
      [...initial[0], { markPx: '1', dayNtlVlm: '2' }],
    ];
    select('favorites');
    expect(list('favorites').textContent).toBe('BTCETHSOL');
    fireEvent.click(volume('favorites'));
    expect(list('favorites').textContent).toBe('ETHBTCSOL');
    select('perps');
    expect(arrows('perps')).toEqual(['$iconSubdued', '$icon']);
    expect(list('perps').textContent).toBe('BTCETHSOL');
    expect(list('perps').scrollTop).toBe(120);
    fireEvent.click(page('perps').getByRole('button', { name: /24h_change/i }));
    select('spot');
    expect(arrows('spot')).toEqual(['$icon', '$iconSubdued']);
    expect(spotRows()).toEqual(['row-HYPE', 'row-PURR']);
    select('favorites');
    expect(arrows('favorites')).toEqual(['$iconSubdued', '$icon']);
    expect(list('favorites').textContent).toBe('ETHBTCSOL');
    fireEvent.click(volume('favorites'));
    expect(list('favorites').textContent).toBe('SOLBTCETH');
  } finally {
    mockContexts.assetCtxsByDex = initial;
  }
});

it('retries a failed mobile spot preload on entry without replacing the list', async () => {
  mockGetSpotMeta.mockRejectedValueOnce(new Error('offline'));
  await act(async () => {
    render(<TestSelector mobile />);
  });
  const spot = within(screen.getByTestId('spot'));
  const list = spot.getByTestId('selector-list');
  mockSpotPrices.mockResolvedValueOnce(mockSpotQuotes);
  mockGetSpotMeta.mockResolvedValueOnce({
    universes: [
      { name: '@1', baseName: 'HYPE', quoteName: 'USDC', assetId: 10_001 },
    ],
  });
  await act(async () => {
    fireEvent.click(spot.getByRole('button', { name: 'spot' }));
  });
  expect(spot.getByTestId('selector-list')).toBe(list);
  expect(spot.getByTestId('row-HYPE')).toBeTruthy();
});

it('resets only the sorted Android list and keeps the native spot list mounted', async () => {
  const { default: env } = jest.requireMock<{
    default: { isNativeAndroid?: boolean; isNative: boolean };
  }>('@onekeyhq/shared/src/platformEnv');
  env.isNative = true;
  env.isNativeAndroid = true;
  try {
    await act(async () => {
      render(<TestSelector mobile />);
    });
    const perps = within(screen.getByTestId('perps'));
    const spot = within(screen.getByTestId('spot'));
    const list = perps.getByTestId('selector-list');
    const favorites = within(screen.getByTestId('favorites'));
    const favoriteList = favorites.getByTestId('selector-list');
    const other = spot.getByTestId('native-selector-list');
    fireEvent.click(perps.getByRole('button', { name: /volume/i }));
    expect(perps.getByTestId('selector-list')).not.toBe(list);
    expect(favorites.getByTestId('selector-list')).toBe(favoriteList);
    expect(spot.getByTestId('native-selector-list')).toBe(other);
  } finally {
    delete env.isNativeAndroid;
    env.isNative = false;
  }
});

it('uses mobile rows for iOS perps and favorites and retains scroll across tab switches', async () => {
  const { default: env } = jest.requireMock<{
    default: { isNativeIOS?: boolean; isNative: boolean };
  }>('@onekeyhq/shared/src/platformEnv');
  env.isNativeIOS = true;
  env.isNative = true;
  mockAssets.push({ name: 'xyz:XYZ100', assetId: 3, maxLeverage: 30 });
  try {
    await act(async () => {
      render(<TestSelector mobile favorites={['xyz:XYZ100']} />);
    });
    const perps = within(screen.getByTestId('perps'));
    const list = perps.getByTestId('selector-list');
    const spot = within(screen.getByTestId('spot'));
    const spotList = spot.getByTestId('native-selector-list');
    expect(perps.getByTestId('row-xyz:XYZ100').dataset.layout).toBe('mobile');
    await act(async () => {
      mockPageMounted.mock.calls.at(-1)?.[0]();
    });
    expect(perps.getByTestId('selector-list')).toBe(list);
    list.scrollTop = 600;
    fireEvent.click(screen.getByRole('button', { name: 'favorites' }));
    const favorites = within(screen.getByTestId('favorites'));
    expect(favorites.getByTestId('row-xyz:XYZ100').dataset.layout).toBe(
      'mobile',
    );
    fireEvent.click(screen.getByRole('button', { name: 'spot' }));
    expect(spotList.dataset.visible).toBe('true');
    expect(perps.getByTestId('row-xyz:XYZ100').dataset.active).toBe('false');
    expect(favorites.getByTestId('row-xyz:XYZ100').dataset.active).toBe(
      'false',
    );
    fireEvent.click(screen.getByRole('button', { name: 'perps' }));
    expect(spotList.dataset.visible).toBe('false');
    expect(perps.getByTestId('row-xyz:XYZ100').dataset.active).toBe('true');
    expect(spot.getByTestId('native-selector-list')).toBe(spotList);
    expect(perps.getByTestId('selector-list')).toBe(list);
    expect(list.scrollTop).toBe(600);
    expect(perps.getAllByText('BTC')).toHaveLength(1);
  } finally {
    mockAssets.pop();
    delete env.isNativeIOS;
    env.isNative = false;
  }
});

describe('PerpTokenSelector keyboard and pointer interactions', () => {
  beforeEach(() => {
    mockCurrentMarket = { mode: 'perp', coin: 'BTC' };
    jest.useFakeTimers();
    jest.clearAllMocks();
    HTMLElement.prototype.scrollIntoView = mockScrollIntoView;
  });
  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it.each(['', 'BTC'])(
    'restores selection after reverting input before debounce (%s)',
    async (query) => {
      const input = await mount({ query });
      expect(selected()).toBe('BTC');
      fireEvent.change(input, { target: { value: `${query}a` } });
      expect(selected()).toBe('');
      fireEvent.change(input, { target: { value: query } });
      expect(selected()).toBe('BTC');
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect(selected()).toBe('BTC');
      await act(async () => {
        key(input, 'Enter');
      });
      expect(mockSwitch).toHaveBeenCalledWith({ mode: 'perp', coin: 'BTC' });
    },
  );

  it('replaces the sidebar loading rows with markets and keeps empty search results distinct', async () => {
    const loadedUniverse = mockUniverse;
    mockUniverse = [];
    try {
      const view = render(<TestSelector sidebar />);
      expect(screen.getByRole('progressbar')).toBeTruthy();
      mockUniverse = loadedUniverse;
      view.rerender(<TestSelector sidebar />);
      expect(screen.getByTestId('row-BTC')).toBeTruthy();
      expect(screen.queryByRole('progressbar')).toBeNull();
      fireEvent.change(screen.getByRole('textbox'), {
        target: { value: 'no-match' },
      });
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect(screen.getByText('perp.token_selector_empty')).toBeTruthy();
      expect(screen.queryByRole('progressbar')).toBeNull();
    } finally {
      mockUniverse = loadedUniverse;
    }
  });

  it('scrolls overflowing sidebar categories without changing the selected category', async () => {
    await mount({ sidebar: true });
    const id = 'perp-selector-category-tabs-scroll';
    const bar = screen.getByTestId(id);
    const scrollTo = jest.fn();
    Object.defineProperties(bar, {
      clientWidth: { value: 252 },
      scrollWidth: { value: 400, configurable: true },
      scrollTo: { value: scrollTo },
    });
    fireEvent.scroll(bar);
    expect(screen.queryByTestId(`${id}-left`)).toBeNull();
    fireEvent.click(screen.getByTestId(`${id}-right`));
    expect(scrollTo).toHaveBeenCalledWith({ x: 148, animated: true });
    fireEvent.scroll(bar, { target: { scrollLeft: 148 } });
    expect(screen.queryByTestId(`${id}-right`)).toBeNull();
    fireEvent.click(screen.getByTestId(`${id}-left`));
    expect(scrollTo).toHaveBeenLastCalledWith({ x: 0, animated: true });
    expect(screen.getByTestId('row-BTC')).toBeTruthy();
    Object.defineProperty(bar, 'scrollWidth', { value: 252 });
    fireEvent.scroll(bar, { target: { scrollLeft: 0 } });
    expect(screen.queryByTestId(`${id}-left`)).toBeNull();
    expect(screen.queryByTestId(`${id}-right`)).toBeNull();
  });

  it('opens the ticker popover alongside the sidebar and keeps each search independent', async () => {
    const sidebarInput = await mount({
      sidebar: true,
      ticker: true,
      query: 'ETH',
    });
    const trigger = screen.getByRole('button', { name: /BTCUSDC/ });
    await act(async () => {
      fireEvent.click(trigger);
    });
    const dialog = within(screen.getByRole('dialog'));
    const popoverInput = dialog.getByRole('textbox');
    expect(document.activeElement).toBe(popoverInput);
    expect(dialog.getByTestId('row-BTC')).toBeTruthy();
    fireEvent.change(popoverInput, { target: { value: 'SOL' } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(dialog.getByTestId('row-SOL')).toBeTruthy();
    expect(dialog.queryByTestId('row-ETH')).toBeNull();
    await act(async () => {
      key(popoverInput, 'Enter');
    });
    expect(mockSwitch).toHaveBeenCalledWith({ mode: 'perp', coin: 'SOL' });
    expect(mockClosePopover).toHaveBeenCalled();
    fireEvent.click(trigger);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('textbox')).toBe(sidebarInput);
    expect(screen.getByTestId('row-ETH').dataset.layout).toBe('sidebar');
    expect(screen.queryByTestId('row-SOL')).toBeNull();
  });

  it('refreshes both volume rankings when the ticker opens after a market changes rank', async () => {
    const initial = mockContexts.assetCtxsByDex;
    try {
      await mount({ sidebar: true, ticker: true });
      const rows = () => screen.getAllByTestId(/^row-/);
      expect(rows()[0].textContent).toBe('BTC');
      mockContexts.assetCtxsByDex = [
        [
          { markPx: '1', dayNtlVlm: '1' },
          { markPx: '1', dayNtlVlm: '2' },
        ],
      ];
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /BTCUSDC/ }));
      });
      for (const layout of ['sidebar', 'popover']) {
        const list = rows().filter((row) =>
          layout === 'sidebar'
            ? row.dataset.layout === 'sidebar'
            : !!row.closest('[role="dialog"]'),
        );
        expect(list.map((row) => row.textContent)).toEqual([
          'ETH',
          'BTC',
          'SOL',
        ]);
      }
    } finally {
      mockContexts.assetCtxsByDex = initial;
    }
  });

  it.each([true, false])(
    'updates mounted spot results when metadata refreshes (initial failure: %s)',
    async (failed) => {
      const oldPair = {
        name: '@1',
        baseName: 'OLD',
        quoteName: 'USDC',
        assetId: 10_001,
      };
      const newPair = {
        name: '@2',
        baseName: 'NEW',
        quoteName: 'USDC',
        assetId: 10_002,
      };
      const price = { markPx: '1', dayNtlVlm: '10000000' };
      mockGetSpotMeta.mockResolvedValue({ universes: [oldPair] });
      if (failed) mockGetSpotMeta.mockRejectedValueOnce(new Error('offline'));
      mockSpotPrices.mockResolvedValue({ '@1': price });
      try {
        const input = await mount({ sidebar: true, tab: 'spot' });
        if (!failed) expect(screen.getByTestId('row-OLD')).toBeTruthy();
        fireEvent.change(input, { target: { value: 'NEW' } });
        await act(async () => {
          jest.advanceTimersByTime(300);
        });
        mockGetSpotMeta.mockResolvedValue({ universes: [oldPair, newPair] });
        await act(async () => {
          for (const notify of mockMetaListeners) notify();
        });
        expect(screen.queryByTestId('row-NEW')).toBeNull();
        mockSpotPrices.mockResolvedValue({ '@1': price, '@2': price });
        await act(async () => {
          for (const notify of mockPriceListeners) notify();
        });
        expect(screen.getByTestId('row-NEW')).toBeTruthy();
        expect(screen.queryByTestId('row-OLD')).toBeNull();
      } finally {
        mockGetSpotMeta.mockResolvedValue({ universes: [] });
        mockSpotPrices.mockResolvedValue({});
      }
    },
  );

  it('highlights the active sort direction in the sidebar triangle pair', async () => {
    await mount({ sidebar: true });
    const changeHeader = screen.getByRole('button', {
      name: 'perp.token_selector_last_price / perp.token_selector_24h_change',
    });
    const colors = () =>
      Array.from(changeHeader.querySelectorAll('[data-icon]'), (icon) =>
        icon.getAttribute('data-color'),
      );
    expect(colors()).toEqual(['$iconSubdued', '$iconSubdued']);
    fireEvent.click(changeHeader);
    expect(colors()).toEqual(['$iconSubdued', '$icon']);
    fireEvent.click(changeHeader);
    expect(colors()).toEqual(['$icon', '$iconSubdued']);
  });

  it('marks the current sidebar market independently of keyboard focus and matches the full instrument', async () => {
    const view = render(<TestSelector sidebar />);
    const currentRows = () =>
      view
        .getAllByTestId(/^row-/)
        .filter((row) => row.getAttribute('aria-current') === 'true');
    await act(async () => {});
    expect(currentRows()).toEqual([view.getByTestId('row-BTC')]);
    key(view.getByRole('textbox'), 'ArrowDown');
    expect(currentRows()).toEqual([view.getByTestId('row-BTC')]);
    mockCurrentMarket = { mode: 'perp', coin: 'ETH' };
    view.rerender(<TestSelector sidebar />);
    expect(currentRows()).toEqual([view.getByTestId('row-ETH')]);
    for (const market of [
      { mode: 'spot', coin: 'ETH' },
      { mode: 'perp', coin: 'xyz:ETH' },
    ]) {
      mockCurrentMarket = market;
      view.rerender(<TestSelector sidebar />);
      expect(currentRows()).toHaveLength(0);
    }
  });

  it('only paints a keyboard target in the sidebar while using the keyboard', async () => {
    const input = await mount({ sidebar: true });
    const highlighted = () =>
      screen
        .getAllByTestId(/^row-/)
        .filter((row) => row.dataset.selected === 'true');
    expect(highlighted()).toHaveLength(0);
    key(input, 'ArrowDown');
    expect(highlighted()).toEqual([screen.getByTestId('row-ETH')]);
    const sol = screen.getByTestId('row-SOL');
    fireEvent.mouseMove(sol);
    expect(selected()).toBe('SOL');
    expect(sol.dataset.selected).toBeUndefined();
    fireEvent.mouseLeave(sol);
    expect(highlighted()).toHaveLength(0);
    key(input, 'ArrowUp');
    expect(highlighted()).toHaveLength(1);
    fireEvent.blur(input);
    expect(highlighted()).toHaveLength(0);
  });

  it('preserves the sidebar search and results while a modal covers the route', async () => {
    const view = render(<TestSelector sidebar />);
    const input = screen.getByRole('textbox', { name: 'Search asset' });
    fireEvent.change(input, { target: { value: 'ETH' } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });

    for (const routeFocused of [false, true]) {
      view.rerender(<TestSelector sidebar routeFocused={routeFocused} />);
      expect(screen.getByRole('textbox', { name: 'Search asset' })).toBe(input);
      expect((input as HTMLInputElement).value).toBe('ETH');
      expect(screen.getByTestId('row-ETH').dataset.layout).toBe('sidebar');
      expect(screen.queryByTestId('row-BTC')).toBeNull();
      expect(mockActions.current.setTokenSelectorOpen).toHaveBeenLastCalledWith(
        {
          owner: expect.any(String),
          open: routeFocused,
        },
      );
    }
  });

  it('keeps the sidebar search and results available after switching instruments', async () => {
    const input = await mount({ sidebar: true });
    expect(
      screen.getByRole('button', {
        name: 'perp.token_selector_asset / perp.token_selector_volume',
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: 'perp.token_selector_last_price / perp.token_selector_24h_change',
      }),
    ).toBeTruthy();
    expect(screen.getByTestId('row-BTC').dataset.layout).toBe('sidebar');
    expect(document.activeElement).not.toBe(input);
    expect(mockScrollIntoView).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'ETH' } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await act(async () => {
      key(input, 'Enter');
    });
    expect(mockSwitch).toHaveBeenCalledWith({ mode: 'perp', coin: 'ETH' });
    expect(selected()).toBe('ETH');
    expect(screen.getByRole('textbox', { name: 'Search asset' })).toBe(input);
    expect(mockClosePopover).not.toHaveBeenCalled();
    expect(mockActions.current.setTokenSelectorOpen).toHaveBeenCalledWith({
      owner: expect.any(String),
      open: true,
    });
  });

  it('defaults to the first category and completed search result', async () => {
    const input = await mount();
    fireEvent.click(screen.getByText('Stocks'));
    expect(selected()).toBe('ETH');
    fireEvent.change(input, { target: { value: 'SOL' } });
    expect(selected()).toBe('');
    await act(async () => {
      key(input, 'Enter');
      key(input, 's', { ctrlKey: true });
    });
    expect(mockSwitch).not.toHaveBeenCalled();
    expect(mockFavorite).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(selected()).toBe('SOL');
  });

  it('wraps primary tabs with a query and preserves modified arrows and IME', async () => {
    const input = await mount({ query: 'BTC' });
    fireEvent.change(input, { target: { value: 'BTC' } });
    mockActions.current.setTradeRouteViewState.mockClear();
    key(input, 'ArrowRight');
    expect(mockActions.current.setTradeRouteViewState).toHaveBeenLastCalledWith(
      { tokenSelectorTab: 'spot' },
    );
    key(input, 'ArrowRight');
    expect(mockActions.current.setTradeRouteViewState).toHaveBeenLastCalledWith(
      { tokenSelectorTab: 'favorites' },
    );
    expect(selected()).toBe('BTC');
    key(input, 'ArrowLeft');
    expect(mockActions.current.setTradeRouteViewState).toHaveBeenLastCalledWith(
      { tokenSelectorTab: 'spot' },
    );
    mockActions.current.setTradeRouteViewState.mockClear();
    key(input, 'ArrowLeft', { shiftKey: true });
    key(input, 'ArrowRight', { isComposing: true });
    expect(mockActions.current.setTradeRouteViewState).not.toHaveBeenCalled();
    expect((input as HTMLInputElement).value).toBe('BTC');
  });

  it('shares one target between pointer, arrow keys, Enter and favorites', async () => {
    const input = await mount();
    key(input, 'ArrowDown');
    expect(selected()).toBe('ETH');
    fireEvent.mouseMove(screen.getByTestId('row-SOL'));
    expect(selected()).toBe('SOL');
    expect(
      screen
        .getAllByTestId(/^row-/)
        .filter((row) => row.dataset.selected === 'true'),
    ).toHaveLength(1);
    await act(async () => {
      key(input, 's', { ctrlKey: true });
      key(input, 'Enter');
    });
    expect(mockFavorite).toHaveBeenCalledWith({
      mode: 'perp',
      coin: 'SOL',
      action: 'remove',
    });
    expect(mockSwitch).toHaveBeenCalledWith({ mode: 'perp', coin: 'SOL' });
  });

  it('selects next after deleting the first favorite, previous after last, and none when empty', async () => {
    const input = await mount({ tab: 'favorites' });
    await act(async () => {
      key(input, 's', { ctrlKey: true });
    });
    expect(selected()).toBe('ETH');
    key(input, 'ArrowDown');
    expect(selected()).toBe('SOL');
    await act(async () => {
      key(input, 's', { ctrlKey: true });
    });
    expect(selected()).toBe('ETH');
    await act(async () => {
      key(input, 's', { ctrlKey: true });
    });
    expect(selected()).toBe('');
    expect(screen.getByText('Empty favorites')).toBeTruthy();
    await act(async () => {
      key(input, 'Enter');
      key(input, 's', { ctrlKey: true });
    });
    expect(mockFavorite).toHaveBeenCalledTimes(3);
    expect(mockSwitch).not.toHaveBeenCalled();
  });
});
