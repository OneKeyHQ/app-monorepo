/** @jest-environment jsdom */
import type { PropsWithChildren, ReactNode } from 'react';

import { act, isInaccessible, render } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { MarketHomeV2 } from './MarketHomeV2';

let mockBannerLoading = true;
let mockCategoryLoading = false;
let mockSplitViewType: 'main' | 'sub' | undefined;
let mockIsSplitView = false;
let mockIsNative = true;
let mockIsIOS = true;
let mockLiquidGlass = true;
let mockMd = false;
let mockIsWebDappMode = false;
let mockIsFocused = true;
let mockRootRoutersLength = 1;
const mockSetSelection = jest.fn();
const mockActions = { current: { refreshWatchListV2: jest.fn() } };
let mockWindowControlsOffset = 0;
let mockLayoutProps:
  | {
      externalTopOverlayTag?: number;
      externalTopOverlayHeight?: number;
      searchHeader?: ReactNode;
      searchButton?: ReactNode;
    }
  | undefined;
let mockSearchInputProps: Record<string, unknown> | undefined;
let mockSearchButtonProps: Record<string, unknown> | undefined;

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
    GlassButtonCapsule: ({ children }: PropsWithChildren) => (
      <div data-testid="glass-capsule">{children}</div>
    ),
    XStack: Wrapper,
    isLiquidGlassAvailable: () => mockLiquidGlass,
    isNativeTablet: () => false,
    useIsSplitView: () => mockIsSplitView,
    useSplitViewType: () => mockSplitViewType,
    useSafeAreaInsets: () => ({ top: 44 }),
    useMedia: () => ({ md: mockMd }),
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
    return mockIsNative && mockIsIOS;
  },
  get isNativeAndroid() {
    return mockIsNative && !mockIsIOS;
  },
  get isWebDappMode() {
    return mockIsWebDappMode;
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
      selectedSpotCategory: mockCategoryLoading ? 'missing' : undefined,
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
      if (props.size === 'small') {
        mockSearchButtonProps = props;
        return <span data-testid="market-search-button" />;
      }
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
    spotCategories: [],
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
jest.mock('../MarketHighlights/MarketHighlightStrip', () => ({
  MARKET_HIGHLIGHT_CAPSULE_HEIGHT: 44,
  MarketHighlightStrip: ({
    highlight,
    trailingAction,
  }: {
    highlight?: unknown;
    trailingAction?: ReactNode;
  }) => (
    <div
      data-testid="highlight-capsule-row"
      data-loading={String(highlight === undefined)}
    >
      {trailingAction}
    </div>
  ),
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
    return (
      <span data-testid="pager">
        {props?.searchHeader}
        {props?.searchButton}
      </span>
    );
  },
}));
jest.mock('./utils', () => ({
  ensureMarketTopCoinsCategory: () => [],
  getMarketHomeFallbackSpotCategories: () => [],
  isMarketStockCategory: () => false,
}));

beforeEach(() => {
  platformEnv.isDesktop = false;
  mockIsNative = true;
  mockIsIOS = true;
  mockLiquidGlass = true;
  mockMd = false;
  mockIsWebDappMode = false;
  mockIsFocused = true;
  mockRootRoutersLength = 1;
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

it.each([
  ['iOS', 'banner'],
  ['iOS', 'category'],
  ['Android', 'banner'],
  ['Android', 'category'],
])('keeps the %s highlight row above the %s loading fallback', (os, kind) => {
  mockIsIOS = os === 'iOS';
  mockLiquidGlass = mockIsIOS;
  mockBannerLoading = kind === 'banner';
  mockCategoryLoading = kind === 'category';
  const screen = render(<MarketHomeV2 />);
  const loading = screen.getByTestId('loading');
  // The row the loaded header opens with, in its loading state, so the
  // search entry does not change shape once the highlights arrive.
  const row = screen.getByTestId('highlight-capsule-row');
  expect(row.getAttribute('data-loading')).toBe('true');
  expect(row.contains(screen.getByTestId('market-search-button'))).toBe(true);
  expect(row.nextElementSibling).toBe(loading);
  expect(screen.queryByTestId('market-search-input')).toBeNull();
  expect(loading.parentElement?.getAttribute('data-padding-top')).toBeNull();

  mockBannerLoading = false;
  mockCategoryLoading = false;
  screen.rerender(<MarketHomeV2 />);
  expect(screen.queryByTestId('loading')).toBeNull();
  expect(screen.queryByTestId('highlight-capsule-row')).toBeNull();
  // The layout picks between the two by whether a highlight exists.
  const pager = screen.getByTestId('pager');
  expect(pager.contains(screen.getByTestId('market-search-button'))).toBe(true);
  expect(pager.contains(screen.getByTestId('market-search-input'))).toBe(true);
  expect(mockLayoutProps).not.toHaveProperty('externalTopOverlayTag');
  expect(mockLayoutProps).not.toHaveProperty('externalTopOverlayHeight');
});

it.each([
  ['iOS with Liquid Glass', true, true],
  ['iOS before Liquid Glass', true, false],
  ['Android', false, false],
])(
  'hands the collapsible header a round Market search button on %s',
  (_name, isIOS, liquidGlass) => {
    mockIsIOS = isIOS;
    mockLiquidGlass = liquidGlass;
    mockBannerLoading = false;
    mockCategoryLoading = false;
    mockLayoutProps = undefined;
    mockSearchButtonProps = undefined;

    const screen = render(<MarketHomeV2 />);
    const button = screen.getByTestId('market-search-button');
    expect(screen.getByTestId('pager').contains(button)).toBe(true);
    expect(mockSearchButtonProps).toMatchObject({
      size: 'small',
      initialTab: 'market',
      tabRoute: 'Market',
    });
    // Liquid Glass where the system has it, a plain pill elsewhere.
    expect(
      screen.queryByTestId('glass-capsule')?.contains(button) ?? false,
    ).toBe(liquidGlass);
  },
);

it('hands the small-screen web layout its search where the page header has none', () => {
  mockIsNative = false;
  mockMd = true;
  mockLiquidGlass = false;
  mockBannerLoading = false;
  mockCategoryLoading = false;
  mockLayoutProps = undefined;
  mockSearchButtonProps = undefined;

  const screen = render(<MarketHomeV2 />);
  const pager = screen.getByTestId('pager');
  const button = screen.getByTestId('market-search-button');
  expect(pager.contains(button)).toBe(true);
  expect(mockSearchButtonProps).toMatchObject({
    size: 'small',
    initialTab: 'market',
    tabRoute: 'Market',
  });
  expect(screen.queryByTestId('glass-capsule')).toBeNull();
  // The search row stands in when there is no highlight to share a row with.
  expect(pager.contains(screen.getByTestId('market-search-input'))).toBe(true);
});

it('leaves search to the dapp header on small-screen web', () => {
  mockIsNative = false;
  mockMd = true;
  mockIsWebDappMode = true;
  mockBannerLoading = false;
  mockCategoryLoading = false;

  const screen = render(<MarketHomeV2 />);
  // The pager rendering is what fills in the layout props read below.
  expect(screen.getByTestId('pager')).toBeTruthy();
  expect(mockLayoutProps?.searchButton).toBeUndefined();
  expect(mockLayoutProps?.searchHeader).toBeUndefined();
  expect(screen.queryByTestId('market-search-button')).toBeNull();
  expect(screen.queryByTestId('market-search-input')).toBeNull();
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
  // The pinned row keeps the search bar; no button joins the highlights.
  expect(mockLayoutProps?.searchButton).toBeUndefined();
  expect(screen.queryByTestId('market-search-button')).toBeNull();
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
