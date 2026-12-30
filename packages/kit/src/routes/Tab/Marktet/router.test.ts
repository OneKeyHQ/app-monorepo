import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

jest.mock('../../../components/LazyLoadPage', () => ({
  LazyLoadPage: () => () => null,
  LazyLoadRootTabPage: () => () => null,
}));

jest.mock('../../../views/Market/MarketDetailV2/MarketDetailV2Route', () => ({
  createMarketDetailV2Route: () => () => null,
}));

jest.mock(
  '../../../views/Market/MarketHomeV2/components/MarketHomeLoadingFallback',
  () => ({
    MarketHomeLoadingFallback: () => null,
  }),
);

jest.mock('../RootTabLoadingFallback', () => ({
  RootTabLoadingFallback: () => null,
}));

jest.mock('./MarketDetailV2LoadingFallback', () => ({
  MarketDetailV2LoadingFallback: () => null,
}));

function loadMarketBannerDetailRoute(env: {
  isNative: boolean;
  isNativeIOS26Plus?: boolean;
}) {
  let bannerRoute: { name: string; headerShown?: boolean } | undefined;
  jest.isolateModules(() => {
    jest.doMock('@onekeyhq/shared/src/platformEnv', () => ({
      __esModule: true,
      default: env,
    }));
    const { marketRouters } = require('./router') as typeof import('./router');
    bannerRoute = marketRouters.find(
      (route) => route.name === ETabMarketRoutes.MarketBannerDetail,
    );
  });
  return bannerRoute;
}

describe('marketRouters MarketBannerDetail headerShown', () => {
  it.each([
    {
      name: 'iOS 26+ native',
      env: { isNative: true, isNativeIOS26Plus: true },
      expected: true,
    },
    {
      name: 'iOS < 26 / Android native',
      env: { isNative: true, isNativeIOS26Plus: false },
      expected: false,
    },
    {
      name: 'web / desktop',
      env: { isNative: false, isNativeIOS26Plus: false },
      expected: true,
    },
  ])('sets headerShown=$expected on $name', ({ env, expected }) => {
    expect(loadMarketBannerDetailRoute(env)?.headerShown).toBe(expected);
  });
});

const DETAIL_ROUTES = [
  ETabMarketRoutes.MarketDetailV2,
  ETabMarketRoutes.MarketStockDetail,
  ETabMarketRoutes.MarketNativeDetail,
];

function resolveOptions(
  routeName: string,
  { isTablet = true, isTwoColumn = false },
) {
  let resolved: unknown;
  jest.isolateModules(() => {
    jest.doMock('@onekeyhq/components', () => ({
      getIsInPageTwoColumn: () => isTwoColumn,
      isNativeTablet: () => isTablet,
    }));
    const { marketRouters } = require('./router') as typeof import('./router');
    const options = marketRouters.find(
      (route) => route.name === routeName,
    )?.options;
    const routes = [
      { key: 'home', name: ETabMarketRoutes.TabMarket },
      { key: 'detail', name: routeName },
    ];
    resolved =
      typeof options === 'function'
        ? options({
            route: routes[1] as never,
            navigation: { getState: () => ({ routes }) },
          })
        : options;
  });
  return resolved;
}

describe('marketRouters detail push animation', () => {
  it.each(DETAIL_ROUTES)(
    'leaves sliding %s in beside the list to the tab layout',
    (routeName) => {
      expect(resolveOptions(routeName, { isTwoColumn: true })).toEqual({
        animation: 'none',
      });
    },
  );

  it.each(DETAIL_ROUTES)(
    'keeps the native push for %s in one column',
    (routeName) => {
      expect(resolveOptions(routeName, { isTwoColumn: false })).toEqual({});
    },
  );
});

describe.each([
  ETabMarketRoutes.TabMarket,
  ETabMarketRoutes.MarketBannerDetail,
])('marketRouters %s', (routeName) => {
  it('lets the list below show through on a tablet, with no header over it', () => {
    expect(resolveOptions(routeName, { isTablet: true })).toEqual({
      animation: 'none',
      headerShown: false,
      contentStyle: { backgroundColor: 'transparent' },
    });
  });

  it('keeps the default options elsewhere', () => {
    expect(resolveOptions(routeName, { isTablet: false })).toEqual({});
  });
});
