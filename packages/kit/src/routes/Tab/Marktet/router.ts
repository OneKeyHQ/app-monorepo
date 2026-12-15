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
  MARKET_TWO_COLUMN_OPTIONS,
  getMarketDetailScreenOptions,
} from '../../../views/Market/MarketTabLayout/marketTabLayoutState';
import { RootTabLoadingFallback } from '../RootTabLoadingFallback';

import { MarketDetailV2LoadingFallback } from './MarketDetailV2LoadingFallback';

// On iPad the tab's layout shows the market home and the banner pages below
// these screens (see MarketTabNavigatorLayout), so their own screens stay empty.
const EmptyScreen = () => null;
const listScreenOptions: IStackNavigationOptions | undefined =
  platformEnv.isNativeIOSPad
    ? { animation: 'none', contentStyle: { backgroundColor: 'transparent' } }
    : undefined;

const MarketHome = platformEnv.isNativeIOSPad
  ? EmptyScreen
  : LazyLoadRootTabPage(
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

type IMarketScreenOptionsProps = {
  route: { key: string };
  navigation: {
    getState: () => { routes: { key: string; name: string }[] };
  };
};

// Read whenever the stack renders, so they follow the window and the screens
// below at that moment.
const marketDetailScreenOptions = ({
  route,
  navigation,
}: IMarketScreenOptionsProps): IStackNavigationOptions =>
  getMarketDetailScreenOptions({
    isTwoColumn: getIsInPageTwoColumn(MARKET_TWO_COLUMN_OPTIONS),
    routes: navigation.getState().routes,
    routeKey: route.key,
  });

const MarketBannerDetail = platformEnv.isNativeIOSPad
  ? EmptyScreen
  : LazyLoadPage(() => import('../../../views/Market/MarketBannerDetail'));

export const marketRouters: ITabSubNavigatorConfig<any, any>[] = [
  {
    rewrite: '/',
    name: ETabMarketRoutes.TabMarket,
    headerShown: !platformEnv.isNative,
    options: listScreenOptions,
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
    options: marketDetailScreenOptions,
    rewrite: '/token/:network/:tokenAddress',
  },
  {
    name: ETabMarketRoutes.MarketStockDetail,
    component: MarketDetailV2,
    headerShown: !platformEnv.isNative,
    options: marketDetailScreenOptions,
    rewrite: '/stock/:stockId',
  },
  {
    name: ETabMarketRoutes.MarketNativeDetail,
    component: MarketDetailV2,
    headerShown: !platformEnv.isNative,
    options: marketDetailScreenOptions,
    rewrite: '/token/:network',
  },
  {
    name: ETabMarketRoutes.MarketBannerDetail,
    component: MarketBannerDetail,
    // Keep the native UINavigationBar visible from the first frame on iOS 26+
    // so useHeaderHeight() does not start at 0 before Page.Header mounts.
    headerShown:
      !platformEnv.isNative ||
      Boolean(platformEnv.isNativeIOS26Plus && !platformEnv.isNativeIOSPad),
    options: listScreenOptions,
    rewrite: '/banner/:tokenListId',
  },
];
