import type { IModalFlowNavigatorConfig } from '@onekeyhq/components/src/layouts/Navigation/Navigator';
import { EarnPayWithTokenSelect } from '@onekeyhq/kit/src/routes/lazyEarnPayWithTokenSelect';
import LazyLoad from '@onekeyhq/shared/src/lazyLoad';
import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalStakingParamList } from '@onekeyhq/shared/src/routes';
import type {
  EModalAssetDetailRoutes,
  IModalAssetDetailsParamList,
} from '@onekeyhq/shared/src/routes/assetDetails';

import { ModalAssetDetailsStack } from '../../AssetDetails/router';
import { EARN_ASSET_SELECT_SIZE } from '../../Earn/pages/EarnAssetSelect/earnAssetSelectSize';
import {
  EARN_PAY_WITH_PICKER_SIZE,
  getEarnLoanModalSize,
  getEarnManagePositionModalSize,
  getEarnPayWithRiskModalSize,
} from '../../Earn/pages/EarnRouter/earnRouterModalSize';

const ManagePosition = LazyLoad(
  () =>
    import(
      /* webpackChunkName: "defi-position-actions" */ '@onekeyhq/kit/src/views/Staking/pages/ManagePosition'
    ),
);
// Loaded as a home row is pointed at (or the holdings show on a narrow
// screen), so the deposit modal's first open doesn't suspend
export const preloadManagePosition = () => ManagePosition.preload();

const ProtocolDetails = LazyLoad(
  () =>
    import(
      /* webpackChunkName: "defi-protocol-details" */ '@onekeyhq/kit/src/views/Staking/pages/ProtocolDetails'
    ),
);

const ProtocolDetailsV2 = LazyLoad(
  () =>
    import(
      /* webpackChunkName: "defi-protocol-details" */ '@onekeyhq/kit/src/views/Staking/pages/ProtocolDetailsV2'
    ),
);

const BorrowManagePosition = LazyLoad(
  () => import('@onekeyhq/kit/src/views/Borrow/pages/BorrowManagePosition'),
);

const EarnLoanRouter = LazyLoad(
  () => import('@onekeyhq/kit/src/views/Earn/pages/EarnLoanRouter'),
);

// The Earn panel's pages in the phone design (P412, P490)
const EarnOffersPage = LazyLoad(
  () =>
    import('@onekeyhq/kit/src/views/Earn/pages/EarnRouter/phone/EarnOffersPage'),
);

const EarnSheetVaultPage = LazyLoad(
  () =>
    import('@onekeyhq/kit/src/views/Earn/pages/EarnRouter/phone/EarnSheetVaultPage'),
);

// The Loans panel's markets in the phone design (P432)
const LoanMarketsPage = LazyLoad(
  () =>
    import('@onekeyhq/kit/src/views/Earn/pages/EarnLoanRouter/phone/LoanMarketsPage'),
);
// Loaded as a Loans row is pointed at, so the modal's first open doesn't
// suspend
export const preloadEarnLoanRouter = () => EarnLoanRouter.preload();

const EarnRouterAssetSelect = LazyLoad(
  () =>
    import(
      /* webpackChunkName: "defi-asset-pickers" */ '@onekeyhq/kit/src/views/Earn/pages/EarnAssetSelect'
    ),
);
// Loaded while a router's form shows, as Pay with's picker
export const preloadEarnRouterAssetSelect = () =>
  EarnRouterAssetSelect.preload();

const EarnPayWithTokenRisk = LazyLoad(
  () =>
    import('@onekeyhq/kit/src/views/Swap/pages/modal/TokenRiskReminderModal'),
);

const BorrowEModeSwitch = LazyLoad(
  () => import('@onekeyhq/kit/src/views/Borrow/pages/BorrowEModeSwitch'),
);

const BorrowEModeCategorySelectModal = LazyLoad(
  () =>
    import('@onekeyhq/kit/src/views/Borrow/pages/modal/BorrowEModeCategorySelectModal'),
);

const BorrowEModeNeedAction = LazyLoad(
  () => import('@onekeyhq/kit/src/views/Borrow/pages/BorrowEModeNeedAction'),
);

const BorrowTokenSelectModal = LazyLoad(
  () =>
    import(
      /* webpackChunkName: "defi-asset-pickers" */ '@onekeyhq/kit/src/views/Borrow/pages/modal/BorrowTokenSelectModal'
    ),
);

const Withdraw = LazyLoad(
  () =>
    import(
      /* webpackChunkName: "defi-position-actions" */ '@onekeyhq/kit/src/views/Staking/pages/Withdraw'
    ),
);

const Stake = LazyLoad(
  () =>
    import(
      /* webpackChunkName: "defi-position-actions" */ '@onekeyhq/kit/src/views/Staking/pages/Stake'
    ),
);

const Claim = LazyLoad(
  () =>
    import(
      /* webpackChunkName: "defi-position-actions" */ '@onekeyhq/kit/src/views/Staking/pages/Claim'
    ),
);

const ClaimOptions = LazyLoad(
  () =>
    import(
      /* webpackChunkName: "defi-position-actions" */ '@onekeyhq/kit/src/views/Staking/pages/ClaimOptions'
    ),
);

const WithdrawOptions = LazyLoad(
  () =>
    import(
      /* webpackChunkName: "defi-position-actions" */ '@onekeyhq/kit/src/views/Staking/pages/WithdrawOptions'
    ),
);

const PortfolioDetails = LazyLoad(
  () => import('@onekeyhq/kit/src/views/Staking/pages/PortfolioDetails'),
);

const HistoryList = LazyLoad(
  () => import('@onekeyhq/kit/src/views/Staking/pages/HistoryList'),
);

const BorrowHistoryList = LazyLoad(
  () => import('@onekeyhq/kit/src/views/Borrow/pages/BorrowHistoryList'),
);

const BorrowReserveDetails = LazyLoad(
  () => import('@onekeyhq/kit/src/views/Borrow/pages/ReserveDetails'),
);

const EarnTokenSelectModal = LazyLoad(
  () =>
    import(
      /* webpackChunkName: "defi-asset-pickers" */ '@onekeyhq/kit/src/views/Staking/pages/EarnTokenSelect'
    ),
);

const stakingModalRoutes: IModalFlowNavigatorConfig<
  EModalStakingRoutes | EModalAssetDetailRoutes,
  IModalStakingParamList & IModalAssetDetailsParamList
>[] = [
  {
    name: EModalStakingRoutes.ProtocolDetails,
    component: ProtocolDetails,
    exact: true,
    rewrite: '/defi/staking/:symbol/:provider',
  },
  {
    name: EModalStakingRoutes.ProtocolDetailsV2,
    component: ProtocolDetailsV2,
    exact: true,
    rewrite: '/defi/staking/v2/:symbol/:provider',
  },
  {
    name: EModalStakingRoutes.ProtocolDetailsV2Share,
    component: ProtocolDetailsV2,
    exact: true,
    rewrite: '/defi/:network/:symbol/:provider',
  },
  {
    name: EModalStakingRoutes.ManagePosition,
    component: ManagePosition,
    exact: true,
    // The full Earn router takes the routers' fixed size, wide for the
    // offers beside the form where the window holds them, as the route says
    options: ({ route }) =>
      getEarnManagePositionModalSize(
        route.params as
          | IModalStakingParamList[EModalStakingRoutes.ManagePosition]
          | undefined,
      ),
  },
  {
    name: EModalStakingRoutes.BorrowManagePosition,
    component: BorrowManagePosition,
    exact: true,
  },
  {
    name: EModalStakingRoutes.EarnLoanRouter,
    component: EarnLoanRouter,
    // The Earn window's frame: wide with the markets beside the form, the
    // usual width for one column and the done view, 700 high either way
    options: ({ route }) =>
      getEarnLoanModalSize(
        route.params as
          | IModalStakingParamList[EModalStakingRoutes.EarnLoanRouter]
          | undefined,
      ),
  },
  {
    name: EModalStakingRoutes.EarnPayWithTokenSelect,
    component: EarnPayWithTokenSelect,
    // It covers the deposit form it opens over: it opens as a modal over a
    // page does, the form under it still (no grow, no peek) and dimmed, as
    // under any window over it
    stackBackdrop: 'separate',
    // Declared on the route, as Swap's picker does: the navigator grows a
    // modal out of the one under it only when it knows the size as it
    // opens. The size goes here, as the navigator sets it over the options.
    // Narrow windows keep it full screen
    modalContentMaxWidth: EARN_PAY_WITH_PICKER_SIZE.width,
    options: () => ({
      modalContentMaxHeight: EARN_PAY_WITH_PICKER_SIZE.height,
    }),
  },
  {
    name: EModalStakingRoutes.EarnRouterAssetSelect,
    component: EarnRouterAssetSelect,
    // Opens as Pay with's picker does, over the router it picks for: at its
    // own size (Swap's token selector's, for the network column), the form
    // under it still. Narrow windows keep it full screen
    stackBackdrop: 'separate',
    modalContentMaxWidth: EARN_ASSET_SELECT_SIZE.width,
    options: () => ({
      modalContentMaxHeight: EARN_ASSET_SELECT_SIZE.height,
    }),
  },
  {
    name: EModalStakingRoutes.EarnPayWithTokenRisk,
    component: EarnPayWithTokenRisk,
    // Pushed in the picker's modal, it keeps the picker's size: the modal
    // stays one size
    modalContentMaxWidth: EARN_PAY_WITH_PICKER_SIZE.width,
    options: ({ route }) => {
      const params = route.params as
        | IModalStakingParamList[EModalStakingRoutes.EarnPayWithTokenRisk]
        | undefined;
      return getEarnPayWithRiskModalSize({
        wideDesktopPicker: params?.wideDesktopPicker,
      });
    },
  },
  {
    name: EModalStakingRoutes.BorrowEModeSwitch,
    component: BorrowEModeSwitch,
  },
  {
    name: EModalStakingRoutes.BorrowEModeCategorySelect,
    component: BorrowEModeCategorySelectModal,
    // Backdrop clicks return to the switch page and preserve its selection.
    shouldPopOnClickBackdrop: true,
  },
  {
    name: EModalStakingRoutes.BorrowEModeNeedAction,
    component: BorrowEModeNeedAction,
  },
  {
    name: EModalStakingRoutes.BorrowTokenSelect,
    component: BorrowTokenSelectModal,
  },
  {
    name: EModalStakingRoutes.BorrowReserveDetails,
    component: BorrowReserveDetails,
  },
  {
    name: EModalStakingRoutes.EarnOffers,
    component: EarnOffersPage,
  },
  {
    name: EModalStakingRoutes.EarnSheetVaultDetails,
    component: EarnSheetVaultPage,
  },
  {
    name: EModalStakingRoutes.EarnLoanMarkets,
    component: LoanMarketsPage,
  },
  {
    name: EModalStakingRoutes.Stake,
    component: Stake,
  },
  {
    name: EModalStakingRoutes.Withdraw,
    component: Withdraw,
  },
  {
    name: EModalStakingRoutes.Claim,
    component: Claim,
  },
  {
    name: EModalStakingRoutes.ClaimOptions,
    component: ClaimOptions,
  },
  {
    name: EModalStakingRoutes.WithdrawOptions,
    component: WithdrawOptions,
  },
  {
    name: EModalStakingRoutes.PortfolioDetails,
    component: PortfolioDetails,
  },
  {
    name: EModalStakingRoutes.HistoryList,
    component: HistoryList,
  },
  {
    name: EModalStakingRoutes.BorrowHistoryList,
    component: BorrowHistoryList,
  },
  {
    name: EModalStakingRoutes.EarnTokenSelect,
    component: EarnTokenSelectModal,
  },
  ...(ModalAssetDetailsStack as IModalFlowNavigatorConfig<
    EModalStakingRoutes | EModalAssetDetailRoutes,
    IModalStakingParamList & IModalAssetDetailsParamList
  >[]),
];

// Every DeFi window dims under whatever opens over it: its own pickers, the
// wallet's confirmation, Swap, Receive, the account selector. Said here once
// for the windows, rather than by each modal that may open over one, where
// the next one is always forgotten (QA 086: the confirmation over an Earn
// window had no backdrop of its own)
export const StakingModalRouter = stakingModalRoutes.map((route) => ({
  ...route,
  dimsWhenCovered: route.dimsWhenCovered ?? true,
}));
