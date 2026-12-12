import type { IModalFlowNavigatorConfig } from '@onekeyhq/components';
import LazyLoad from '@onekeyhq/shared/src/lazyLoad';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import type { IModalSwapParamList } from '@onekeyhq/shared/src/routes/swap';
import { ESwapSource } from '@onekeyhq/shared/types/swap/types';

import { LazyLoadPage } from '../../../components/LazyLoadPage';
import { createMarketDetailV2Route } from '../../Market/MarketDetailV2/MarketDetailV2Route';

const LimitOrderDetailModal = LazyLoadPage(
  () => import('../pages/modal/LimitOrderDetailModal'),
);
const TwapOrderDetailModal = LazyLoadPage(
  () => import('../twap/pages/TwapOrderDetailModal'),
);
const SwapHistoryListModal = LazyLoadPage(
  () => import('../pages/modal/SwapHistoryListModal'),
);

const SwapHistoryDetailModal = LazyLoadPage(
  () => import('../pages/modal/SwapHistoryDetailModal'),
);
const SwapProviderSelectModal = LazyLoadPage(
  () => import('../pages/modal/SwapProviderSelectModal'),
);
const SwapToAnotherAddressModal = LazyLoadPage(
  () => import('../pages/modal/SwapToAnotherAddressModal'),
);
const SwapTokenSelectModal = LazyLoadPage(
  () => import('../pages/modal/SwapTokenSelectModal'),
);
const TokenRiskReminderModal = LazyLoadPage(
  () => import('../pages/modal/TokenRiskReminderModal'),
);
const SwapMainLandModal = LazyLoadPage(
  () => import('../pages/modal/SwapMainLandModal'),
);
const SwapLazyMarketModal = LazyLoadPage(
  () => import('../pages/modal/SwapLazyMarketModal'),
);
const SwapKLineModal = LazyLoadPage(
  () => import('../pages/modal/SwapKLineModal'),
);
const SwapInviteeRewardModal = LazyLoadPage(
  () => import('../pages/modal/SwapInviteeRewardModal'),
);
const SwapProTokenSelectModal = LazyLoad(
  () => import('../pages/modal/SwapProSelectTokenModal'),
);

const SwapProMarketDetailModal = platformEnv.isNative
  ? createMarketDetailV2Route()
  : LazyLoadPage(() => import('../../Market/MarketDetailV2'));

const DustSweepPage = LazyLoadPage(
  () => import('../../DustSweep/DustSweepPage'),
);

export const ModalSwapStack: IModalFlowNavigatorConfig<
  EModalSwapRoutes,
  IModalSwapParamList
>[] = [
  {
    name: EModalSwapRoutes.SwapTokenSelect,
    component: SwapTokenSelectModal,
    options: ({ route }) => {
      const isSwapStockSelectTarget =
        route.params?.selectTarget === 'swapStock';
      const useDesktopTokenSelector =
        (platformEnv.isDesktop ||
          platformEnv.isWeb ||
          platformEnv.isExtension) &&
        !isSwapStockSelectTarget;
      return {
        modalContentMaxWidth: useDesktopTokenSelector ? 880 : undefined,
        modalContentMaxHeight: useDesktopTokenSelector ? 700 : undefined,
      };
    },
    translationId: ETranslations.token_selector_title,
  },
  {
    name: EModalSwapRoutes.SwapMainLand,
    component: SwapMainLandModal,
    options: ({ route }) => {
      if (route.params?.swapSource !== ESwapSource.EARN) {
        return {};
      }
      const useDesktopHeight =
        platformEnv.isDesktop || platformEnv.isWeb || platformEnv.isExtension;
      return {
        stackBackdrop: 'separate',
        modalContentMaxHeight: useDesktopHeight ? 700 : undefined,
      };
    },
    translationId: ETranslations.global_trade,
  },
  {
    name: EModalSwapRoutes.SwapStockFunding,
    component: SwapMainLandModal,
    translationId: ETranslations.global_trade,
  },
  {
    name: EModalSwapRoutes.SwapProviderSelect,
    component: SwapProviderSelectModal,
    translationId: ETranslations.provider_title,
  },
  {
    name: EModalSwapRoutes.SwapHistoryList,
    component: SwapHistoryListModal,
    translationId: ETranslations.swap_history_title,
  },
  {
    name: EModalSwapRoutes.SwapHistoryDetail,
    component: SwapHistoryDetailModal,
    translationId: ETranslations.swap_history_detail_title,
  },
  {
    name: EModalSwapRoutes.LimitOrderDetail,
    component: LimitOrderDetailModal,
    translationId: ETranslations.swap_history_detail_title,
  },
  {
    name: EModalSwapRoutes.TwapOrderDetail,
    component: TwapOrderDetailModal,
    translationId: ETranslations.swap_twap_order__title,
  },
  {
    name: EModalSwapRoutes.SwapToAnotherAddress,
    component: SwapToAnotherAddressModal,
    translationId: ETranslations.swap_page_account_to_address_title,
  },
  {
    name: EModalSwapRoutes.TokenRiskReminder,
    component: TokenRiskReminderModal,
    translationId: ETranslations.token_selector_risk_reminder_title,
  },
  {
    name: EModalSwapRoutes.SwapLazyMarketModal,
    component: SwapLazyMarketModal,
    translationId: ETranslations.swap_page_swap,
  },
  {
    name: EModalSwapRoutes.SwapKLine,
    component: SwapKLineModal,
    translationId: ETranslations.market_chart,
  },
  {
    name: EModalSwapRoutes.SwapInviteeReward,
    component: SwapInviteeRewardModal,
    translationId: ETranslations.referral_swap_reward,
  },
  {
    name: EModalSwapRoutes.SwapProSelectToken,
    component: SwapProTokenSelectModal,
    translationId: ETranslations.token_selector_title,
  },
  {
    name: EModalSwapRoutes.SwapProMarketDetail,
    component: SwapProMarketDetailModal,
    translationId: ETranslations.dexmarket_details_overview,
  },
  {
    name: EModalSwapRoutes.DustSweep,
    component: DustSweepPage,
    translationId: ETranslations.title_dust_sweep,
  },
];
