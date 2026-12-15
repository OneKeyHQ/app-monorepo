/** @jest-environment jsdom */
import type { PropsWithChildren, ReactNode } from 'react';

import { act, isInaccessible, render } from '@testing-library/react';

import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';
import type { IMarketSpotCategory } from '@onekeyhq/shared/types/marketV2';

import { useMarketHomeViewAnalytics } from '../hooks/useMarketEnterAnalytics';

import { MarketHomeV2, MarketTabLayoutHome } from './MarketHomeV2';

let mockBannerLoading = true;
let mockCategoryLoading = false;
let mockSelectedSpotCategory: string | undefined;
let mockSpotCategories: IMarketSpotCategory[];
let mockSplitViewType: 'main' | 'sub' | undefined;
let mockIsSplitView = false;
let mockIsNative = true;
let mockIsFocused = true;
let mockRootRoutersLength = 1;
let mockRouteName: string = ETabMarketRoutes.TabMarket;
const mockSetSelection = jest.fn();
const mockActions = { current: { refreshWatchListV2: jest.fn() } };
let mockWindowControlsOffset = 0;
let mockLayoutProps:
  | {
      externalTopOverlayTag?: number;
      externalTopOverlayHeight?: number;
      filterBarProps?: { selectedCategory: string };
      searchHeader?: ReactNode;
    }
  | undefined;
let mockSearchInputProps: Record<string, unknown> | undefined;

jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ name: mockRouteName }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({
  StyleSheet: { create: (styles: object) => styles },
  findNodeHandle: () => 123,
}));
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { Freeze } =
    jest.requireActual<typeof import('react-freeze')>('react-freeze');
  const Wrapper = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    ESplitViewType: {
      MAIN: 'main',
      SUB: 'sub',
    },
    Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
    Page: Object.assign(Wrapper, {
      Header: () => null,
      Body: Wrapper,
    }),
    DelayedFreeze: Freeze,
    XStack: Wrapper,
    isLiquidGlassAvailable: () => true,
    isNativeTablet: () => false,
    useIsSplitView: () => mockIsSplitView,
    useSplitViewType: () => mockSplitViewType,
    useSafeAreaInsets: () => ({ top: 44 }),
    useMedia: () => ({ md: false }),
    YStack: React.forwardRef<
      HTMLDivElement,
      PropsWithChildren<{
        pt?: number;
        bg?: string;
        height?: number;
        position?: string;
        onLayout?: (event: {
          nativeEvent: { target: number; layout: { height: number } };
        }) => void;
      }>
    >(({ children, pt, bg, height, position, onLayout }, ref) => {
      React.useLayoutEffect(() => {
        onLayout?.({
          nativeEvent: { target: 123, layout: { height: 108 } },
        });
      }, [onLayout]);
      return (
        <div
          ref={ref}
          data-padding-top={pt}
          data-background={bg}
          data-height={height}
          data-position={position}
        >
          {children}
        </div>
      );
    }),
    s: (size: number) => size,
  };
});
jest.mock('@onekeyhq/shared/src/modules/WindowControlsInsets', () => ({
  useWindowControlsLeadingOffset: () => mockWindowControlsOffset,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  isDesktop: false,
  get isNative() {
    return mockIsNative;
  },
  get isNativeIOS() {
    return mockIsNative;
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockIsFocused,
  getRootRoutersLength: () => mockRootRoutersLength,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: {},
  useMarketSelectedTabAtom: () => [
    {
      tab: 'trending',
      selectedSpotCategory: mockSelectedSpotCategory,
    },
    mockSetSelection,
  ],
}));
jest.mock('@onekeyhq/shared/src/config/networkIds', () => ({
  getNetworkIdsMap: () => ({ onekeyall: 'all' }),
}));
jest.mock('@onekeyhq/shared/src/performance/init', () => ({
  debugLandingLog: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { market: { navigation: {} } },
}));
jest.mock('../../../components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock('../../../components/LazyPageContainer', () => ({
  LazyPageContainer: ({ children }: PropsWithChildren) => children,
}));
jest.mock('../../../components/TabPageHeader', () => ({
  TabPageHeader: () => null,
}));
jest.mock(
  '../../../components/TabPageHeader/LegacyUniversalSearchInput',
  () => ({
    LegacyUniversalSearchInput: (props: Record<string, unknown>) => {
      mockSearchInputProps = props;
      return <span data-testid="market-search-input" />;
    },
  }),
);
jest.mock('../../../states/jotai/contexts/marketV2', () => ({
  useWatchListV2Actions: () => mockActions,
}));
jest.mock('../hooks', () => ({
  useMarketBasicConfig: () => ({
    spotCategories: mockSpotCategories,
    stockCategories: [],
    assetCategories: [],
    networkList: [],
    isLoading: mockCategoryLoading,
  }),
}));
jest.mock('../hooks/marketNetworkUtils', () => ({
  resolveMarketHomeNetworkSelection: () => 'all',
}));
jest.mock('../hooks/useMarketEnterAnalytics', () => ({
  useMarketHomePageEnterAnalytics: jest.fn(),
  useMarketHomeViewAnalytics: jest.fn(),
}));
jest.mock('../MarketWatchListProviderMirrorV2', () => ({
  MarketWatchListProviderMirrorV2: ({ children }: PropsWithChildren) =>
    children,
}));
jest.mock('../utils/marketHomeTokenListSeed', () => ({
  preloadMarketHomeTokenListSeed: jest.fn(),
}));
jest.mock('../utils/marketPerf', () => ({ markMarketPerf: jest.fn() }));
jest.mock('../utils/marketReactPerf', () => ({
  useMarketRenderCommitProbe: jest.fn(),
}));
jest.mock('./components/MarketBanner/MarketBannerList', () => ({
  MarketBannerProvider: ({ children }: PropsWithChildren) => children,
  useMarketBannerState: () => ({ isLoading: mockBannerLoading }),
}));
jest.mock('./components/MarketHomeLoadingFallback', () => ({
  MarketHomeLoadingFallback: () => <span data-testid="loading" />,
}));
jest.mock('./hooks', () => ({
  useNetworkAnalytics: () => ({}),
  useTabAnalytics: () => ({}),
}));
jest.mock('./hooks/useMarketHomeSelection', () => ({
  useMarketHomeSelection: (_key: string, fallback: string) => [
    fallback,
    mockSetSelection,
  ],
}));
jest.mock('./layouts/DesktopLayout', () => ({
  DesktopLayout: ({ isLayoutActive }: { isLayoutActive: boolean }) => (
    <span data-testid="desktop-layout" data-active={String(isLayoutActive)} />
  ),
}));
jest.mock('./layouts/MobileLayout', () => ({
  MobileLayout: (props: typeof mockLayoutProps) => {
    mockLayoutProps = props;
    return <span data-testid="pager">{props?.searchHeader}</span>;
  },
}));
beforeEach(() => {
  platformEnv.isDesktop = false;
  mockSelectedSpotCategory = undefined;
  mockSpotCategories = [];
  mockIsNative = true;
  mockIsFocused = true;
  mockRootRoutersLength = 1;
  mockRouteName = ETabMarketRoutes.TabMarket;
  mockIsSplitView = false;
  mockSplitViewType = undefined;
  mockWindowControlsOffset = 0;
});

it.each([false, true])(
  'keeps desktop Market visible under search (mounted under a modal: %s)',
  async (mountedUnderModal) => {
    mockIsNative = false;
    platformEnv.isDesktop = true;
    mockBannerLoading = false;
    mockCategoryLoading = false;
    mockIsFocused = !mountedUnderModal;
    mockRootRoutersLength = mountedUnderModal ? 2 : 1;
    const screen = render(<MarketHomeV2 />);

    mockIsFocused = true;
    mockRootRoutersLength = 1;
    await act(async () => screen.rerender(<MarketHomeV2 />));
    const layout = screen.getByTestId('desktop-layout');
    expect(isInaccessible(layout)).toBe(false);
    expect(layout.getAttribute('data-active')).toBe('true');

    mockIsFocused = false;
    mockRootRoutersLength = 2;
    await act(async () => screen.rerender(<MarketHomeV2 />));
    expect(isInaccessible(layout)).toBe(false);
    expect(layout.getAttribute('data-active')).toBe('true');

    mockIsFocused = true;
    mockRootRoutersLength = 1;
    await act(async () => screen.rerender(<MarketHomeV2 />));
    expect(screen.getByTestId('desktop-layout')).toBe(layout);
    expect(isInaccessible(layout)).toBe(false);
  },
);

it('counts a home view on iPad only while the list is the page itself', () => {
  mockBannerLoading = false;
  const { rerender } = render(<MarketTabLayoutHome />);
  expect(useMarketHomeViewAnalytics).toHaveBeenLastCalledWith(true);
  mockRouteName = ETabMarketRoutes.MarketDetailV2;
  rerender(<MarketTabLayoutHome />);
  expect(useMarketHomeViewAnalytics).toHaveBeenLastCalledWith(false);
});

it('still freezes desktop Market when navigating away and restores it on return', async () => {
  mockIsNative = false;
  platformEnv.isDesktop = true;
  mockBannerLoading = false;
  mockCategoryLoading = false;
  const screen = render(<MarketHomeV2 />);
  const layout = screen.getByTestId('desktop-layout');

  mockIsFocused = false;
  await act(async () => screen.rerender(<MarketHomeV2 />));
  expect(isInaccessible(layout)).toBe(true);

  mockRootRoutersLength = 2;
  await act(async () => screen.rerender(<MarketHomeV2 />));
  expect(isInaccessible(layout)).toBe(true);

  mockRootRoutersLength = 1;
  mockIsFocused = true;
  await act(async () => screen.rerender(<MarketHomeV2 />));
  expect(screen.getByTestId('desktop-layout')).toBe(layout);
  expect(isInaccessible(layout)).toBe(false);
});

it.each(['banner', 'category'])(
  'keeps the native search row above the %s loading fallback',
  (kind) => {
    mockBannerLoading = kind === 'banner';
    mockCategoryLoading = kind === 'category';
    mockSelectedSpotCategory = kind === 'category' ? 'missing' : undefined;
    const screen = render(<MarketHomeV2 />);
    const loading = screen.getByTestId('loading');
    const header = screen.getByTestId('market-search-input').parentElement;
    expect(header?.getAttribute('data-background')).toBe('$bgApp');
    expect(header?.getAttribute('data-height')).toBe('48');
    expect(header?.getAttribute('data-position')).toBeNull();
    expect(header?.nextElementSibling).toBe(loading);
    expect(loading.parentElement?.getAttribute('data-padding-top')).toBeNull();

    mockBannerLoading = false;
    mockCategoryLoading = false;
    mockSelectedSpotCategory = undefined;
    screen.rerender(<MarketHomeV2 />);
    expect(screen.queryByTestId('loading')).toBeNull();
    expect(
      screen
        .getByTestId('pager')
        .contains(screen.getByTestId('market-search-input')),
    ).toBe(true);
    expect(mockLayoutProps).not.toHaveProperty('externalTopOverlayTag');
    expect(mockLayoutProps).not.toHaveProperty('externalTopOverlayHeight');
  },
);

it('keeps the native Top Coins pager mounted during config revalidation on focus', () => {
  mockBannerLoading = false;
  mockCategoryLoading = false;
  mockSelectedSpotCategory = MARKET_TOP_COINS_CATEGORY_ID;
  mockSpotCategories = [{ type: 'trending', name: 'Trending' }];
  const screen = render(<MarketHomeV2 />);
  const pager = screen.getByTestId('pager');

  mockIsFocused = false;
  screen.rerender(<MarketHomeV2 />);

  mockIsFocused = true;
  mockCategoryLoading = true;
  screen.rerender(<MarketHomeV2 />);
  expect(screen.queryByTestId('loading')).toBeNull();
  expect(screen.getByTestId('pager')).toBe(pager);
  expect(mockLayoutProps?.filterBarProps?.selectedCategory).toBe(
    MARKET_TOP_COINS_CATEGORY_ID,
  );

  mockCategoryLoading = false;
  screen.rerender(<MarketHomeV2 />);
  expect(screen.getByTestId('pager')).toBe(pager);
});

it('hands the opaque native search row to the collapsible Market header', () => {
  mockBannerLoading = false;
  mockCategoryLoading = false;
  mockLayoutProps = undefined;
  mockSearchInputProps = undefined;

  const screen = render(<MarketHomeV2 />);
  expect(mockSearchInputProps).toMatchObject({
    initialTab: 'market',
    tabRoute: 'Market',
  });
  expect(mockSearchInputProps).not.toHaveProperty('glass');
  const pager = screen.getByTestId('pager');
  const header = screen.getByTestId('market-search-input').parentElement;
  expect(pager.contains(header)).toBe(true);
  expect(header?.getAttribute('data-background')).toBe('$bgApp');
  expect(header?.getAttribute('data-height')).toBe('48');
  expect(header?.getAttribute('data-position')).toBeNull();
  // Only the status bar gap stays fixed above the pager.
  const fixedGap = screen.container.querySelector(
    '[data-background="$bgApp"][data-height="44"]',
  );
  expect(fixedGap).toBeTruthy();
  expect(fixedGap?.childElementCount).toBe(0);
  expect(pager.contains(fixedGap)).toBe(false);
  expect(mockLayoutProps).not.toHaveProperty('externalTopOverlayTag');
  expect(mockLayoutProps).not.toHaveProperty('externalTopOverlayHeight');
});

it('keeps the native search row pinned beside the window controls', () => {
  mockBannerLoading = false;
  mockCategoryLoading = false;
  mockWindowControlsOffset = 58;

  const screen = render(<MarketHomeV2 />);
  const pager = screen.getByTestId('pager');
  const header = screen.getByTestId('market-search-input').parentElement
    ?.parentElement;
  expect(pager.contains(header ?? null)).toBe(false);
  expect(header?.getAttribute('data-background')).toBe('$bgApp');
  expect(header?.getAttribute('data-padding-top')).toBe('44');
  expect(header?.getAttribute('data-position')).toBeNull();
  expect(mockLayoutProps?.searchHeader).toBeUndefined();
});

it('controls tablet split-view panes across landscape entry, detail back return, and portrait/landscape rotation', () => {
  mockBannerLoading = false;
  mockCategoryLoading = false;

  // 1. Landscape entry on MAIN pane: renders interactive search bar and market list
  mockIsSplitView = true;
  mockSplitViewType = 'main';
  const mainScreen = render(<MarketHomeV2 />);
  expect(mainScreen.getByTestId('market-search-input')).toBeTruthy();
  expect(mainScreen.getByTestId('pager')).toBeTruthy();
  expect(mainScreen.queryByTestId('icon-OnekeyLogoMonoIllus')).toBeNull();
  mainScreen.unmount();

  // 2. Landscape entry or detail back-return on SUB pane: renders placeholder instead of duplicate list
  mockIsSplitView = true;
  mockSplitViewType = 'sub';
  const subScreen = render(<MarketHomeV2 />);
  expect(subScreen.getByTestId('icon-OnekeyLogoMonoIllus')).toBeTruthy();
  expect(subScreen.queryByTestId('market-search-input')).toBeNull();
  expect(subScreen.queryByTestId('pager')).toBeNull();

  // 3. Rotate to portrait on SUB pane: placeholder is replaced by full Market home
  mockIsSplitView = false;
  subScreen.rerender(<MarketHomeV2 />);
  expect(subScreen.queryByTestId('icon-OnekeyLogoMonoIllus')).toBeNull();
  expect(subScreen.getByTestId('market-search-input')).toBeTruthy();
  expect(subScreen.getByTestId('pager')).toBeTruthy();

  // 4. Rotate back to landscape on SUB pane: returns to placeholder
  mockIsSplitView = true;
  subScreen.rerender(<MarketHomeV2 />);
  expect(subScreen.getByTestId('icon-OnekeyLogoMonoIllus')).toBeTruthy();
  expect(subScreen.queryByTestId('market-search-input')).toBeNull();
  expect(subScreen.queryByTestId('pager')).toBeNull();
  subScreen.unmount();

  // 5. Portrait on MAIN pane: returns null so only SUB renders Market home
  mockIsSplitView = false;
  mockSplitViewType = 'main';
  const portraitMainScreen = render(<MarketHomeV2 />);
  expect(portraitMainScreen.queryByTestId('market-search-input')).toBeNull();
  expect(portraitMainScreen.queryByTestId('pager')).toBeNull();
  expect(
    portraitMainScreen.queryByTestId('icon-OnekeyLogoMonoIllus'),
  ).toBeNull();
});
