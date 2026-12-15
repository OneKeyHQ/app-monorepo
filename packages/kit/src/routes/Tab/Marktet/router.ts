import { createElement } from 'react';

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
import { getMarketDetailScreenOptions } from '../../../views/Market/MarketTabLayout/marketTabLayoutState';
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

const MarketBannerDetail = LazyLoadPage(
  () => import('../../../views/Market/MarketBannerDetail'),
);

// On iPad the tab's layout shows the market home and the banner pages below
// these screens (see MarketTabNavigatorLayout), so their own screens stay empty.
const EmptyScreen = () => null;
const listScreenOptions: IStackNavigationOptions | undefined =
  platformEnv.isNativeIOSPad
    ? { animation: 'none', contentStyle: { backgroundColor: 'transparent' } }
    : undefined;

export const marketRouters: ITabSubNavigatorConfig<any, any>[] = [
  {
    rewrite: '/',
    name: ETabMarketRoutes.TabMarket,
    headerShown: !platformEnv.isNative,
    options: listScreenOptions,
    component: platformEnv.isNativeIOSPad ? EmptyScreen : MarketHome,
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
    options: getMarketDetailScreenOptions,
    rewrite: '/token/:network/:tokenAddress',
  },
  {
    name: ETabMarketRoutes.MarketStockDetail,
    component: MarketDetailV2,
    headerShown: !platformEnv.isNative,
    options: getMarketDetailScreenOptions,
    rewrite: '/stock/:stockId',
  },
  {
    name: ETabMarketRoutes.MarketNativeDetail,
    component: MarketDetailV2,
    headerShown: !platformEnv.isNative,
    options: getMarketDetailScreenOptions,
    rewrite: '/token/:network',
  },
  {
    name: ETabMarketRoutes.MarketBannerDetail,
    options: listScreenOptions,
    component: platformEnv.isNativeIOSPad ? EmptyScreen : MarketBannerDetail,
    // Keep the native UINavigationBar visible from the first frame on iOS 26+
    // so useHeaderHeight() does not start at 0 before Page.Header mounts.
    headerShown:
      !platformEnv.isNative ||
      Boolean(platformEnv.isNativeIOS26Plus && !platformEnv.isNativeIOSPad),
    rewrite: '/banner/:tokenListId',
  },
];
