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

// The home too: it replaces a detail opened before the home was ever shown.
const TWO_COLUMN_ROUTES = [
  ETabMarketRoutes.TabMarket,
  ETabMarketRoutes.MarketDetailV2,
  ETabMarketRoutes.MarketStockDetail,
  ETabMarketRoutes.MarketNativeDetail,
];

function resolveScreenOptions(isTwoColumn: boolean) {
  const resolved: Record<string, unknown> = {};
  jest.isolateModules(() => {
    jest.doMock('@onekeyhq/components', () => ({
      getIsInPageTwoColumn: () => isTwoColumn,
    }));
    const { marketRouters } = require('./router') as typeof import('./router');
    for (const routeName of TWO_COLUMN_ROUTES) {
      const options = marketRouters.find(
        (route) => route.name === routeName,
      )?.options;
      resolved[routeName] =
        typeof options === 'function'
          ? options({ route: {} as never, navigation: {} })
          : options;
    }
  });
  return resolved;
}

describe('marketRouters push animation', () => {
  it.each(TWO_COLUMN_ROUTES)(
    'opens %s without the push slide in the two-column window',
    (routeName) => {
      expect(resolveScreenOptions(true)[routeName]).toEqual({
        animation: 'none',
      });
    },
  );

  it.each(TWO_COLUMN_ROUTES)(
    'keeps the push slide for %s in one column',
    (routeName) => {
      expect(resolveScreenOptions(false)[routeName]).toEqual({});
    },
  );
});

it.each([
  { isTwoColumn: true, expected: { animation: 'none', contentReady: false } },
  { isTwoColumn: false, expected: {} },
])(
  'opens a banner page over a detail with $expected when isTwoColumn=$isTwoColumn',
  ({ isTwoColumn, expected }) => {
    let resolved: unknown;
    jest.isolateModules(() => {
      jest.doMock('@onekeyhq/components', () => ({
        getIsInPageTwoColumn: () => isTwoColumn,
      }));
      const { marketRouters } =
        require('./router') as typeof import('./router');
      const options = marketRouters.find(
        (route) => route.name === ETabMarketRoutes.MarketBannerDetail,
      )?.options;
      const routes = [
        { key: 'home', name: ETabMarketRoutes.TabMarket },
        { key: 'detail', name: ETabMarketRoutes.MarketDetailV2 },
        { key: 'banner', name: ETabMarketRoutes.MarketBannerDetail },
      ];
      resolved =
        typeof options === 'function'
          ? options({
              route: routes[2] as never,
              navigation: { getState: () => ({ routes }) },
            })
          : options;
    });
    expect(resolved).toEqual(expected);
  },
);
