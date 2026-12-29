import type { ITabSubNavigatorConfig } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  ETabDiscoveryRoutes,
  ETabEarnRoutes,
  ETabMarketRoutes,
} from '@onekeyhq/shared/src/routes';

import { LazyLoadRootTabPage } from '../../../components/LazyLoadPage';
import { earnLazyPageFallback } from '../../../views/Earn/components/EarnLazyPageFallback';

import {
  DiscoveryMarketDetail,
  DiscoveryMarketRouteRedirect,
} from './DiscoveryMarketRouteRedirect';

const Browser = LazyLoadRootTabPage(
  () => import('../../../views/Discovery/pages/Browser/Browser'),
);
const DiscoveryDashboard = LazyLoadRootTabPage(
  () => import('../../../views/Discovery/pages/Dashboard/DashboardContainer'),
);
// The browse routes share list UI and stay lazy as one renderer chunk.
const EarnProtocols = LazyLoadRootTabPage(
  () =>
    import(
      /* webpackChunkName: "defi-earn-lists" */ '../../../views/Earn/pages/EarnProtocols'
    ),
  earnLazyPageFallback,
);
const EarnTokens = LazyLoadRootTabPage(
  () =>
    import(
      /* webpackChunkName: "defi-earn-lists" */ '../../../views/Earn/pages/EarnTokens'
    ),
  earnLazyPageFallback,
);
const EarnFixedRateTokens = LazyLoadRootTabPage(
  () =>
    import(
      /* webpackChunkName: "defi-earn-lists" */ '../../../views/Earn/pages/EarnFixedRateTokens'
    ),
  earnLazyPageFallback,
);
const EarnAllProtocols = LazyLoadRootTabPage(
  () =>
    import(
      /* webpackChunkName: "defi-earn-lists" */ '../../../views/Earn/pages/EarnAllProtocols'
    ),
  earnLazyPageFallback,
);
const EarnHoldings = LazyLoadRootTabPage(
  () =>
    import(
      /* webpackChunkName: "defi-earn-lists" */ '../../../views/Earn/pages/EarnHoldings'
    ),
  earnLazyPageFallback,
);
const EarnLoans = LazyLoadRootTabPage(
  () =>
    import(
      /* webpackChunkName: "defi-earn-lists" */ '../../../views/Earn/pages/EarnLoans'
    ),
  earnLazyPageFallback,
);
const EarnProtocolTokens = LazyLoadRootTabPage(
  () =>
    import(
      /* webpackChunkName: "defi-earn-lists" */ '../../../views/Earn/pages/EarnProtocolTokens'
    ),
  earnLazyPageFallback,
);
const EarnProtocolDetails = LazyLoadRootTabPage(
  () => import('../../../views/Earn/pages/EarnProtocolDetails'),
  earnLazyPageFallback,
);
const BorrowHome = LazyLoadRootTabPage(
  () => import('../../../views/Borrow/pages/BorrowHomePage'),
);
const EarnPositions = LazyLoadRootTabPage(
  () => import('../../../views/Earn/pages/EarnPositions'),
);
const BorrowReserveDetails = LazyLoadRootTabPage(
  () => import('../../../views/Borrow/pages/ReserveDetails'),
);

export const discoveryRouters: ITabSubNavigatorConfig<any, any>[] = [
  {
    name: ETabDiscoveryRoutes.TabDiscovery,
    rewrite: '/',
    headerShown: !platformEnv.isNative,
    component: platformEnv.isNative ? Browser : DiscoveryDashboard,
    // translationId: 'title__explore',
  },
  {
    // Reuse earn pages inside Discovery tab to keep tab selection when navigating from DeFi sub-tab.
    name: ETabEarnRoutes.EarnProtocols,
    component: EarnProtocols,
    headerShown: !platformEnv.isNative,
  },
  {
    name: ETabEarnRoutes.EarnTokens,
    component: EarnTokens,
    headerShown: !platformEnv.isNative,
  },
  {
    name: ETabEarnRoutes.EarnFixedRateTokens,
    component: EarnFixedRateTokens,
    headerShown: !platformEnv.isNative,
  },
  {
    name: ETabEarnRoutes.EarnAllProtocols,
    component: EarnAllProtocols,
    headerShown: !platformEnv.isNative,
  },
  // Their own Page.Header, as My portfolio
  {
    name: ETabEarnRoutes.EarnHoldings,
    component: EarnHoldings,
    headerShown: true,
  },
  {
    name: ETabEarnRoutes.EarnLoans,
    component: EarnLoans,
    headerShown: true,
  },
  {
    name: ETabEarnRoutes.EarnProtocolTokens,
    component: EarnProtocolTokens,
    headerShown: !platformEnv.isNative,
  },
  {
    // Earn detail share route (landing for the universal link
    // /earn/:network/:symbol/:provider). On native, earn pages live in the
    // Discovery stack; without registering it here, safePushToEarnRoute's push
    // is silently dropped by React Navigation (tap does nothing)
    name: ETabEarnRoutes.EarnProtocolDetailsShare,
    component: EarnProtocolDetails,
    headerShown: !platformEnv.isNative,
  },
  {
    name: ETabEarnRoutes.EarnProtocolDetails,
    component: EarnProtocolDetails,
    headerShown: !platformEnv.isNative,
  },
  // Borrow pages live in the Discovery stack on native; legacy Market sub-routes
  // redirect to the standalone Market tab stack, unless search opened them here.
  ...(platformEnv.isNative
    ? [
        {
          name: ETabEarnRoutes.BorrowHome,
          component: BorrowHome,
          headerShown: true,
        },
        {
          name: ETabEarnRoutes.EarnPositions,
          component: EarnPositions,
          headerShown: true,
        },
        {
          name: ETabEarnRoutes.BorrowReserveDetails,
          component: BorrowReserveDetails,
          headerShown: true,
        },
        {
          name: ETabMarketRoutes.MarketDetailV2,
          component: DiscoveryMarketDetail,
          headerShown: false,
        },
        {
          name: ETabMarketRoutes.MarketStockDetail,
          component: DiscoveryMarketDetail,
          headerShown: false,
        },
        {
          name: ETabMarketRoutes.MarketBannerDetail,
          component: DiscoveryMarketRouteRedirect,
          headerShown: false,
        },
      ]
    : []),
];
