import { createElement, useEffect } from 'react';

import { useIsFocused } from '@react-navigation/native';

import type {
  IModalFlowNavigatorConfig,
  ITabSubNavigatorConfig,
} from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalPerpParamList } from '@onekeyhq/shared/src/routes/perp';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import {
  LazyLoadPage,
  LazyLoadRootTabPage,
} from '../../../components/LazyLoadPage';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { RootTabLoadingFallback } from '../../../routes/Tab/RootTabLoadingFallback';
import { MobilePerpMarketRoute } from '../pages/MobilePerpMarketRoute';
import {
  getLoadedPerpsDepositSelectTokenModal,
  loadPerpsDepositSelectTokenModal,
} from '../utils/preloadPerpsDepositSelectTokenModal';
import { loadPerpsDepositWithdrawModal } from '../utils/preloadPerpsDepositWithdrawModal';
import {
  getLoadedPerpsMobileTokenSelectorPage,
  loadPerpsMobileTokenSelectorPage,
} from '../utils/preloadPerpsTokenSelector';

const PerpTradersHistoryList = LazyLoadPage(
  () => import('../components/OrderInfoPanel/PerpTradersHistoryListModal'),
);

const PerpTradeHistoryDetails = LazyLoadPage(
  () => import('../components/OrderInfoPanel/PerpTradeHistoryDetails'),
);

const PagePerp = LazyLoadRootTabPage(
  () => import('../pages/Perp'),
  createElement(RootTabLoadingFallback, { tabRoute: ETabRoutes.Perp }),
);

function UnavailableSimplePerpPage() {
  const focused = useIsFocused();
  const navigation = useAppNavigation();
  useEffect(() => {
    if (focused) navigation.popStack();
  }, [focused, navigation]);
  return null;
}

const MobilePerpSimpleMarketPage =
  platformEnv.isNative || platformEnv.isWeb
    ? LazyLoadPage(() => import('../pages/PerpSimpleMarket'))
    : UnavailableSimplePerpPage;
const MobilePerpSimpleOrderPage =
  platformEnv.isNative || platformEnv.isWeb
    ? LazyLoadPage(() => import('../pages/PerpSimpleOrder'))
    : UnavailableSimplePerpPage;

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
    component: PagePerp,
  },
  {
    name: EModalPerpRoutes.MobilePerpSimpleMarket,
    component: MobilePerpSimpleMarketPage,
  },
  {
    name: EModalPerpRoutes.MobilePerpSimpleOrder,
    component: MobilePerpSimpleOrderPage,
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
