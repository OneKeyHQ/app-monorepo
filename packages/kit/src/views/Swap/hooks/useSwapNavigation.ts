import { rootNavigationRef } from '@onekeyhq/components';
import {
  EModalSwapRoutes,
  ETabHomeRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';

import { isMarketDetailRoute } from './swapNavigationUtils';

import type { ISwapNavigationContext } from './swapNavigationUtils';

export const handleSwapNavigation = (
  callback: (params: ISwapNavigationContext) => void,
) => {
  const state = rootNavigationRef.current?.getRootState();
  if (state) {
    const tabIndex = state?.routes?.[0]?.state?.index || 0;
    const tabRoute = state?.routes?.[0]?.state?.routes?.[tabIndex];
    const isInSwapTab = tabRoute?.name === ETabRoutes.Swap;
    const tabSubRouteIndex = tabRoute?.state?.index ?? 0;
    const tabSubRouteName = tabRoute?.state?.routes?.[tabSubRouteIndex]?.name;
    const isInMarketDetail = isMarketDetailRoute(tabSubRouteName);
    // The home itself, not a page pushed over it (a viewed address's page).
    const isInHomeTab =
      tabRoute?.name === ETabRoutes.Home &&
      (!tabSubRouteName || tabSubRouteName === ETabHomeRoutes.TabHome);
    const hasModal = (state?.routes?.length || 0) > 1;
    let isHasSwapModal = false;
    let isSwapModalOnTheTop = false;
    let isStockFundingModal = false;

    const routes = state?.routes || [];
    let i = routes.length - 1;
    while (i >= 1) {
      const route = routes[i];
      const subRoutes = route?.state?.routes || [];
      for (let j = 0; j < subRoutes.length; j += 1) {
        const subRoute = subRoutes[j];
        const childRoutes = subRoute?.state?.routes || [];
        for (let k = 0; k < childRoutes.length; k += 1) {
          const childRoute = childRoutes[k];
          if (
            childRoute?.name === EModalSwapRoutes.SwapMainLand ||
            childRoute?.name === EModalSwapRoutes.SwapStockFunding
          ) {
            isHasSwapModal = true;
            isStockFundingModal =
              childRoute.name === EModalSwapRoutes.SwapStockFunding;
            isSwapModalOnTheTop =
              i === routes.length - 1 &&
              j === subRoutes.length - 1 &&
              k === childRoutes.length - 1;
            break;
          }
        }
      }

      if (isHasSwapModal) {
        break;
      }
      i -= 1;
    }

    if (callback) {
      callback({
        isInSwapTab,
        isInMarketDetail,
        isInHomeTab,
        isHasSwapModal,
        isSwapModalOnTheTop,
        isStockFundingModal,
        hasModal,
      });
    }
  }
};
