import { createElement } from 'react';

import { getIsInPageTwoColumn } from '@onekeyhq/components';
import type {
  IStackNavigationOptions,
  ITabSubNavigatorConfig,
} from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabMarketRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';

import {
  LazyLoadPage,
  LazyLoadRootTabPage,
} from '../../../components/LazyLoadPage';
import { createMarketDetailV2Route } from '../../../views/Market/MarketDetailV2/MarketDetailV2Route';
import { MarketHomeLoadingFallback } from '../../../views/Market/MarketHomeV2/components/MarketHomeLoadingFallback';
import {
  getMarketCoveringScreenOptions,
  getMarketScreenOptions,
} from '../../../views/Market/MarketTabLayout/marketTabLayoutState';
import { RootTabLoadingFallback } from '../RootTabLoadingFallback';

import { MarketDetailV2LoadingFallback } from './MarketDetailV2LoadingFallback';

const MarketHome = LazyLoadRootTabPage(
  () => import('../../../views/Market/MarketHome'),
  createElement(RootTabLoadingFallback, {
    tabRoute: ETabRoutes.Market,
    mobileContentFallback: createElement(MarketHomeLoadingFallback),
  }),
);

const MarketDetail = LazyLoadPage(
  () => import('../../../views/Market/LegacyMarketDetailRoute'),
);

const MarketDetailV2 = createMarketDetailV2Route(
  createElement(MarketDetailV2LoadingFallback),
);

// Read when the stack opens a screen, so it follows the window at that moment.
const marketScreenOptions = ({
  route,
}: {
  route: { key: string };
}): IStackNavigationOptions =>
  getMarketScreenOptions({
    isTwoColumn: getIsInPageTwoColumn(),
    routeKey: route.key,
  });
const marketCoveringScreenOptions = ({
  route,
  navigation,
}: {
  route: { key: string };
  navigation: {
    getState: () => { routes: { key: string; name: string }[] };
  };
}): IStackNavigationOptions =>
  getMarketCoveringScreenOptions({
    isTwoColumn: getIsInPageTwoColumn(),
    routes: navigation.getState().routes,
    routeKey: route.key,
  });

const MarketBannerDetail = LazyLoadPage(
  () => import('../../../views/Market/MarketBannerDetail'),
);

export const marketRouters: ITabSubNavigatorConfig<any, any>[] = [
  {
    rewrite: '/',
    name: ETabMarketRoutes.TabMarket,
    headerShown: !platformEnv.isNative,
    options: marketScreenOptions,
    component: MarketHome,
  },
  {
    name: ETabMarketRoutes.MarketDetail,
    component: MarketDetail,
    rewrite: '/tokens/:token',
  },
  {
    name: ETabMarketRoutes.MarketDetailV2,
    component: MarketDetailV2,
    headerShown: !platformEnv.isNative,
    options: marketScreenOptions,
    rewrite: '/token/:network/:tokenAddress',
  },
  {
    name: ETabMarketRoutes.MarketStockDetail,
    component: MarketDetailV2,
    headerShown: !platformEnv.isNative,
    options: marketScreenOptions,
    rewrite: '/stock/:stockId',
  },
  {
    name: ETabMarketRoutes.MarketNativeDetail,
    component: MarketDetailV2,
    headerShown: !platformEnv.isNative,
    options: marketScreenOptions,
    rewrite: '/token/:network',
  },
  {
    name: ETabMarketRoutes.MarketBannerDetail,
    component: MarketBannerDetail,
    // Keep the native UINavigationBar visible from the first frame on iOS 26+
    // so useHeaderHeight() does not start at 0 before Page.Header mounts.
    headerShown:
      !platformEnv.isNative || Boolean(platformEnv.isNativeIOS26Plus),
    options: marketCoveringScreenOptions,
    rewrite: '/banner/:tokenListId',
  },
];
