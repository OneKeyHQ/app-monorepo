import { createElement } from 'react';

import type {
  IModalFlowNavigatorConfig,
  IStackNavigationOptions,
  ITabSubNavigatorConfig,
} from '@onekeyhq/components';
import { isPerpsSimpleModeEnabled } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/perpsTradingUiMode';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalPerpParamList } from '@onekeyhq/shared/src/routes/perp';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import {
  createListScreen,
  getListScreenOptions,
} from '../../../components/InPageTwoColumn/listScreen';
import {
  LazyLoadPage,
  LazyLoadRootTabPage,
} from '../../../components/LazyLoadPage';
import { RootTabLoadingFallback } from '../../../routes/Tab/RootTabLoadingFallback';
import { usePerpsSavedTradingUiMode } from '../hooks/usePerpsTradingUiMode';
import { MobilePerpMarketRoute } from '../pages/MobilePerpMarketRoute';
import { PerpProColumns } from '../PerpTabLayout/PerpProColumns';
import { getPerpPairScreenOptions } from '../PerpTabLayout/perpTabLayoutState';
import {
  getLoadedPerpsDepositSelectTokenModal,
  loadPerpsDepositSelectTokenModal,
} from '../utils/preloadPerpsDepositSelectTokenModal';
import { loadPerpsDepositWithdrawModal } from '../utils/preloadPerpsDepositWithdrawModal';
import {
  getLoadedPerpsMobileTokenSelectorPage,
  loadPerpsMobileTokenSelectorPage,
} from '../utils/preloadPerpsTokenSelector';

import {
  MobilePerpSimpleMarketPage,
  MobilePerpSimpleOrderPage,
  PerpSimpleLayout,
} from './simplePerpPages';

const PerpTradersHistoryList = LazyLoadPage(
  () => import('../components/OrderInfoPanel/PerpTradersHistoryListModal'),
);

const PerpTradeHistoryDetails = LazyLoadPage(
  () => import('../components/OrderInfoPanel/PerpTradeHistoryDetails'),
);

export const PagePerp = LazyLoadRootTabPage(
  () => {
    // Warm the saved native layout in parallel with the tab, before its body mounts.
    void isPerpsSimpleModeEnabled()
      .then((simple) => (simple ? PerpSimpleLayout.preload() : undefined))
      .catch(() => undefined);
    return import('../pages/Perp');
  },
  createElement(RootTabLoadingFallback, { tabRoute: ETabRoutes.Perp }),
);

// The tab's layout draws the home of the simple mode only.
function TabletPerpScreen() {
  return usePerpsSavedTradingUiMode() === 'simple'
    ? null
    : createElement(PerpProColumns, null, createElement(PagePerp));
}
// As in the modal stack below.
const orderScreenOptions: IStackNavigationOptions = { gestureEnabled: false };

const MobileTokenSelectorLazyPage = LazyLoadPage(
  loadPerpsMobileTokenSelectorPage,
);

function MobileTokenSelectorPage() {
  const LoadedMobileTokenSelectorPage =
    getLoadedPerpsMobileTokenSelectorPage()?.default;
  return createElement(
    LoadedMobileTokenSelectorPage ?? MobileTokenSelectorLazyPage,
  );
}

const MobileSetTpslModal = LazyLoadPage(
  () => import('../components/OrderInfoPanel/SetTpslModal'),
);

const MobileDepositWithdrawModal = LazyLoadPage(loadPerpsDepositWithdrawModal);

const MobileDepositSelectTokenLazyModal = LazyLoadPage(
  loadPerpsDepositSelectTokenModal,
);

function MobileDepositSelectTokenModal() {
  const LoadedMobileDepositSelectTokenModal =
    getLoadedPerpsDepositSelectTokenModal()?.default;
  return createElement(
    LoadedMobileDepositSelectTokenModal ?? MobileDepositSelectTokenLazyModal,
  );
}

const PerpsInviteeRewardModal = LazyLoadPage(
  () => import('../components/InviteeReward/InviteeRewardModal'),
);

const MobileUnifoldDepositTransferModal = LazyLoadPage(
  () =>
    import('../components/TradingPanel/modals/UnifoldDeposit/MobileUnifoldDepositTransferModal'),
);

const MobileUnifoldDepositTrackerModal = LazyLoadPage(
  () =>
    import('../components/TradingPanel/modals/UnifoldDeposit/MobileUnifoldDepositTrackerModal'),
);

const MobilePortfolioPage = LazyLoadPage(
  () => import('../components/Portfolio/PerpPortfolioModal'),
);

const PerpGuidePage = LazyLoadPage(
  () => import('../components/Guide/PerpGuidePage'),
);

export const perpRouters: ITabSubNavigatorConfig<any, any>[] = [
  {
    rewrite: '/',
    name: ETabRoutes.Perp,
    component: createListScreen(PagePerp, TabletPerpScreen),
    options: getListScreenOptions,
  },
  {
    name: EModalPerpRoutes.MobilePerpSimpleMarket,
    component: MobilePerpSimpleMarketPage,
    options: getPerpPairScreenOptions,
  },
  {
    name: EModalPerpRoutes.MobilePerpSimpleOrder,
    component: MobilePerpSimpleOrderPage,
    options: orderScreenOptions,
  },
  {
    name: EModalPerpRoutes.MobilePerpMarket,
    component: MobilePerpMarketRoute,
  },
  {
    name: EModalPerpRoutes.MobileTokenSelector,
    component: MobileTokenSelectorPage,
  },
  {
    name: EModalPerpRoutes.MobileSetTpsl,
    component: MobileSetTpslModal,
  },
  {
    name: EModalPerpRoutes.MobileDepositWithdrawModal,
    component: MobileDepositWithdrawModal,
  },
  {
    name: EModalPerpRoutes.MobileDepositSelectToken,
    component: MobileDepositSelectTokenModal,
  },
  {
    name: EModalPerpRoutes.MobileUnifoldDepositTransfer,
    component: MobileUnifoldDepositTransferModal,
  },
  {
    name: EModalPerpRoutes.MobileUnifoldDepositTracker,
    component: MobileUnifoldDepositTrackerModal,
  },
  {
    name: EModalPerpRoutes.PerpsInviteeRewardModal,
    component: PerpsInviteeRewardModal,
  },
  {
    name: EModalPerpRoutes.MobilePortfolioPage,
    component: MobilePortfolioPage,
  },
  {
    name: EModalPerpRoutes.PerpGuidePage,
    component: PerpGuidePage,
  },
];

export const ModalPerpStack: IModalFlowNavigatorConfig<
  EModalPerpRoutes,
  IModalPerpParamList
>[] = [
  {
    name: EModalPerpRoutes.MobilePerpSimpleMarket,
    component: MobilePerpSimpleMarketPage,
  },
  {
    name: EModalPerpRoutes.MobilePerpSimpleOrder,
    component: MobilePerpSimpleOrderPage,
    options: { gestureEnabled: false },
  },
  {
    name: EModalPerpRoutes.PerpTradersHistoryList,
    component: PerpTradersHistoryList,
  },
  {
    name: EModalPerpRoutes.PerpTradeHistoryDetails,
    component: PerpTradeHistoryDetails,
  },
  {
    name: EModalPerpRoutes.MobilePerpMarket,
    component: MobilePerpMarketRoute,
  },
  {
    name: EModalPerpRoutes.MobileTokenSelector,
    component: MobileTokenSelectorPage,
    options: {},
  },
  {
    name: EModalPerpRoutes.MobileSetTpsl,
    component: MobileSetTpslModal,
  },
  {
    name: EModalPerpRoutes.MobileDepositWithdrawModal,
    component: MobileDepositWithdrawModal,
  },
  {
    name: EModalPerpRoutes.MobileDepositSelectToken,
    component: MobileDepositSelectTokenModal,
  },
  {
    name: EModalPerpRoutes.MobileUnifoldDepositTransfer,
    component: MobileUnifoldDepositTransferModal,
  },
  {
    name: EModalPerpRoutes.MobileUnifoldDepositTracker,
    component: MobileUnifoldDepositTrackerModal,
  },
  {
    name: EModalPerpRoutes.PerpsInviteeRewardModal,
    component: PerpsInviteeRewardModal,
  },
  {
    name: EModalPerpRoutes.MobilePortfolioPage,
    component: MobilePortfolioPage,
  },
  {
    name: EModalPerpRoutes.PerpGuidePage,
    component: PerpGuidePage,
  },
];
