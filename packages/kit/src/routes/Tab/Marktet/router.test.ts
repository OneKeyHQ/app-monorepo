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

function resolveDetailOptions(routeName: string, isTwoColumn: boolean) {
  let resolved: unknown;
  jest.isolateModules(() => {
    jest.doMock('@onekeyhq/components', () => ({
      getIsInPageTwoColumn: () => isTwoColumn,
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
      expect(resolveDetailOptions(routeName, true)).toEqual({
        animation: 'none',
      });
    },
  );

  it.each(DETAIL_ROUTES)(
    'keeps the native push for %s in one column',
    (routeName) => {
      expect(resolveDetailOptions(routeName, false)).toEqual({});
    },
  );
});

it.each([
  {
    name: 'lets the list below show through on iPad',
    env: { isNative: true, isNativeIOSPad: true },
    expected: {
      animation: 'none',
      contentStyle: { backgroundColor: 'transparent' },
    },
  },
  {
    name: 'keeps the default options elsewhere',
    env: { isNative: true, isNativeIOSPad: false },
    expected: undefined,
  },
])('TabMarket $name', ({ env, expected }) => {
  let options: unknown;
  jest.isolateModules(() => {
    jest.doMock('@onekeyhq/shared/src/platformEnv', () => ({
      __esModule: true,
      default: env,
    }));
    const { marketRouters } = require('./router') as typeof import('./router');
    options = marketRouters.find(
      (route) => route.name === ETabMarketRoutes.TabMarket,
    )?.options;
  });
  expect(options).toEqual(expected);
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
