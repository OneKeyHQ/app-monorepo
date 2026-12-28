import { createElement } from 'react';

import type { ITabSubNavigatorConfig } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabMarketRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';

import {
  createListScreen,
  getListScreenOptions,
} from '../../../components/InPageTwoColumn/listScreen';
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

// On a phone the stacks of Wallet and Discover show this page as well.
export const MarketDetailV2 = createMarketDetailV2Route(
  createElement(MarketDetailV2LoadingFallback),
);

const MarketBannerDetail = LazyLoadPage(
  () => import('../../../views/Market/MarketBannerDetail'),
);

export const marketRouters: ITabSubNavigatorConfig<any, any>[] = [
  {
    rewrite: '/',
    name: ETabMarketRoutes.TabMarket,
    headerShown: !platformEnv.isNative,
    options: getListScreenOptions,
    component: createListScreen(MarketHome),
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
    options: getListScreenOptions,
    component: createListScreen(MarketBannerDetail),
    // Keep the native UINavigationBar visible from the first frame on iOS 26+
    // so useHeaderHeight() does not start at 0 before Page.Header mounts.
    headerShown:
      !platformEnv.isNative || Boolean(platformEnv.isNativeIOS26Plus),
    rewrite: '/banner/:tokenListId',
  },
];
