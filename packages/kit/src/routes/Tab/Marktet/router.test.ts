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
