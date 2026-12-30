/** @jest-environment jsdom */
import { act, render } from '@testing-library/react';

import { isNativeTablet } from '@onekeyhq/components';
import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import {
  ERootRoutes,
  ETabDiscoveryRoutes,
  ETabHomeRoutes,
  ETabMarketRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import {
  EUniversalSearchSource,
  EUniversalSearchType,
} from '@onekeyhq/shared/types/search';

import { homeRouters } from '../../views/Home/router';
import { navigateToMarketTokenDetail } from '../../views/Market/MarketDetailV2/components/TokenSelector/navigateToMarketTokenDetail';
import { useMarketDetailBackNavigation } from '../../views/Market/MarketDetailV2/hooks/useMarketDetailBackNavigation';
import { useToMarketStockDetailPage } from '../../views/Market/MarketHomeV2/components/MarketStockList/hooks/useToMarketStockDetailPage';
import {
  type IUniversalSearchMarketItem,
  useUniversalSearchMarketPress,
} from '../../views/UniversalSearch/hooks/useUniversalSearchMarketPress';

import { discoveryRouters } from './Discovery/router';
import { marketRouters } from './Marktet/router';
import {
  createPhoneNavigation,
  getShownPages,
  openOverlay,
  phoneNavigationRef,
  tapBottomBar,
} from './phoneNavigation.test-utils';

let mockBackButton: (() => void) | undefined;
let pressSearchRow: ((item: IUniversalSearchMarketItem) => void) | undefined;
let pickStock: ReturnType<typeof useToMarketStockDetailPage> | undefined;

jest.mock('@react-navigation/native', () =>
  jest.requireActual<object>('@react-navigation/core'),
);
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeIOS: true },
}));
jest.mock('@onekeyhq/components', () =>
  jest
    .requireActual<typeof import('./phoneNavigation.test-utils')>(
      './phoneNavigation.test-utils',
    )
    .mockPhoneComponents(),
);
jest.mock(
  '../../../../components/src/hocs/Provider/hooks/useAppearanceTheme',
  () => ({}),
);
jest.mock(
  '../../../../components/src/hocs/Provider/hooks/useProviderValue',
  () => ({}),
);
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { router: { switchTab: jest.fn(), switchTabDone: jest.fn() } },
    market: { token: { searchToken: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeEnvironmentSync: () => ({ profile: { kind: 'standard' } }),
  },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/universalSearch', () => ({
  useUniversalSearchActions: () => ({
    current: { addIntoRecentSearchList: jest.fn() },
  }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2', () => ({
  useTokenDetailActions: () => ({
    current: {
      clearTokenDetail: jest.fn(),
      prepareStockTokenDetail: jest.fn(),
      prepareTokenDetailPreview: jest.fn(),
    },
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/useOpenMarketDetailChart',
  () => ({ useOpenMarketDetailChart: () => jest.fn() }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailPagePreload',
  () => ({ preloadMarketDetailV2Page: () => Promise.resolve() }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailImagePreload',
  () => ({
    prewarmMarketTokenImages: jest.fn(),
    prewarmMarketTokenDetailPreviewImages: jest.fn(),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketTabLayout/MarketTwoColumnContext',
  () => ({
    useMarketSideListOptions: (options: unknown) => options,
    useMarketTwoColumn: () => ({}),
  }),
);
jest.mock('../../views/Home/pages/HomePageContainer', () => ({
  __esModule: true,
  default: function HomePage() {
    return null;
  },
}));
jest.mock('./RootTabLoadingFallback', () => ({
  RootTabLoadingFallback: () => null,
}));
jest.mock('./Marktet/MarketDetailV2LoadingFallback', () => ({
  MarketDetailV2LoadingFallback: () => null,
}));
jest.mock(
  '../../views/Market/MarketHomeV2/components/MarketHomeLoadingFallback',
  () => ({ MarketHomeLoadingFallback: () => null }),
);
jest.mock('../../views/Earn/components/EarnLazyPageFallback', () => ({
  earnLazyPageFallback: null,
}));
jest.mock('../../components/LazyLoadPage', () => ({
  LazyLoadPage: () => () => null,
  LazyLoadRootTabPage: () => () => null,
}));
jest.mock('../../components/InPageTwoColumn/listScreen', () => ({
  createListScreen: () => () => null,
  getListScreenOptions: () => ({}),
}));
// Only the page's own back button is needed of the token page.
jest.mock('../../views/Market/MarketDetailV2/MarketDetailV2Route', () => ({
  createMarketDetailV2Route: () =>
    function DetailPage() {
      mockBackButton = useMarketDetailBackNavigation().handleBackPress;
      return null;
    },
}));

// Stands for both overlays: the search and the page's token selector.
function OverlayPage() {
  pressSearchRow = useUniversalSearchMarketPress({
    source: EUniversalSearchSource.Wallet,
  });
  pickStock = useToMarketStockDetailPage({
    replaceCurrentDetail: true,
    from: EEnterWay.DetailSwitch,
  });
  return null;
}

const PhoneNavigation = createPhoneNavigation({
  tabs: [
    { name: ETabRoutes.Home, routes: homeRouters },
    { name: ETabRoutes.Market, routes: marketRouters },
    { name: ETabRoutes.Discovery, routes: discoveryRouters },
  ],
  modal: OverlayPage,
});

const token = {
  type: EUniversalSearchType.V2MarketToken,
  payload: {
    address: '0xtoken',
    network: 'evm--1',
    name: 'Token',
    symbol: 'TKN',
    isNative: false,
  },
} as unknown as IUniversalSearchMarketItem;
const stock = {
  type: EUniversalSearchType.MarketStock,
  payload: { stockId: 'AAPL', symbol: 'AAPL', name: 'Apple' },
} as unknown as IUniversalSearchMarketItem;

const HOME_PAGES = [
  [ETabRoutes.Home, ETabHomeRoutes.TabHome],
  [ETabRoutes.Discovery, ETabDiscoveryRoutes.TabDiscovery],
  [ETabRoutes.Market, ETabMarketRoutes.TabMarket],
] as const;

async function openFromSearch(item: IUniversalSearchMarketItem) {
  openOverlay();
  await act(async () => {
    pressSearchRow?.(item);
    await jest.advanceTimersByTimeAsync(200);
  });
}

function openMarketDetail(tab: ETabRoutes, params: object) {
  act(() =>
    phoneNavigationRef.navigate(ERootRoutes.Main, {
      screen: tab,
      params: { screen: ETabMarketRoutes.MarketDetailV2, params },
    }),
  );
}

describe('a Market detail opened from search on a phone', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    render(<PhoneNavigation />);
    // The app preloads the tabs, so each has its home page.
    HOME_PAGES.forEach(([tab]) => tapBottomBar(tab));
  });
  afterEach(() => {
    jest.mocked(isNativeTablet).mockReturnValue(false);
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  describe.each(HOME_PAGES)('from the %s tab', (tab, homePage) => {
    beforeEach(() => tapBottomBar(tab));
    const home = { overlay: undefined, tab, pages: [homePage] };

    it.each([
      ['a token', token, ETabMarketRoutes.MarketDetailV2],
      ['a stock', stock, ETabMarketRoutes.MarketStockDetail],
    ])('opens %s on that tab and its back button returns', async (...args) => {
      const [, item, detailPage] = args;
      await openFromSearch(item);
      expect(getShownPages()).toEqual({
        ...home,
        pages: [homePage, detailPage],
      });

      act(() => mockBackButton?.());
      expect(getShownPages()).toEqual(home);
    });

    it('returns by the edge swipe and the Android back key', async () => {
      await openFromSearch(token);
      act(() => phoneNavigationRef.goBack());
      expect(getShownPages()).toEqual(home);
    });

    it('changes the page the user sees in its token selector', async () => {
      openMarketDetail(ETabRoutes.Market, { tokenAddress: '0xstillopen' });
      tapBottomBar(tab);
      await openFromSearch(token);
      const detail = {
        ...home,
        pages: [homePage, ETabMarketRoutes.MarketDetailV2],
      };

      openOverlay();
      await act(async () => {
        void navigateToMarketTokenDetail(
          { address: '0xnext', networkId: 'evm--1' },
          {
            tokenDetailActions: {
              current: { prepareTokenDetailPreview: jest.fn() } as any,
            },
            beforeNavigate: () => phoneNavigationRef.goBack(),
          },
        );
        await jest.advanceTimersByTimeAsync(200);
      });
      expect(getShownPages()).toEqual(detail);
      expect(phoneNavigationRef.getCurrentRoute()?.params).toMatchObject({
        tokenAddress: '0xnext',
      });

      openOverlay();
      await act(async () => {
        void pickStock?.('AAPL');
        await jest.advanceTimersByTimeAsync(200);
      });
      expect(getShownPages()).toEqual(detail);
      expect(phoneNavigationRef.getCurrentRoute()?.params).toMatchObject({
        stockId: 'AAPL',
      });

      act(() => mockBackButton?.());
      expect(getShownPages()).toEqual(home);
    });
  });

  it('stays on the tab the user taps while the detail is open', async () => {
    tapBottomBar(ETabRoutes.Home);
    await openFromSearch(token);
    tapBottomBar(ETabRoutes.Market);
    await act(() => jest.runAllTimersAsync());
    expect(getShownPages()).toEqual({
      overlay: undefined,
      tab: ETabRoutes.Market,
      pages: [ETabMarketRoutes.TabMarket],
    });
  });

  it('opens beside the Market list on a tablet', async () => {
    jest.mocked(isNativeTablet).mockReturnValue(true);
    tapBottomBar(ETabRoutes.Home);
    await openFromSearch(token);
    expect(getShownPages().tab).toBe(ETabRoutes.Market);
  });

  it('sends a link that names Discover on to the Market tab', async () => {
    tapBottomBar(ETabRoutes.Home);
    openMarketDetail(ETabRoutes.Discovery, { tokenAddress: '0xlinked' });
    expect(getShownPages()).toEqual({
      overlay: undefined,
      tab: ETabRoutes.Market,
      pages: [ETabMarketRoutes.TabMarket, ETabMarketRoutes.MarketDetailV2],
    });
  });
});
