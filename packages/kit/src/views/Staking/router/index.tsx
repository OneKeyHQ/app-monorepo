import type { IModalFlowNavigatorConfig } from '@onekeyhq/components/src/layouts/Navigation/Navigator';
import LazyLoad from '@onekeyhq/shared/src/lazyLoad';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalStakingParamList } from '@onekeyhq/shared/src/routes';
import type {
  EModalAssetDetailRoutes,
  IModalAssetDetailsParamList,
} from '@onekeyhq/shared/src/routes/assetDetails';

import { ModalAssetDetailsStack } from '../../AssetDetails/router';
import { EARN_GUIDE_MODAL_SIZE } from '../../Earn/components/desktopHome/earnGuide.utils';
import { EARN_ASSET_SELECT_SIZE } from '../../Earn/pages/EarnAssetSelect/earnAssetSelectSize';
import { EARN_LOAN_MODAL_SIZE } from '../../Earn/pages/EarnLoanRouter/loanRouterModal';
import {
  EARN_DESKTOP_OFFERS_MODAL_WIDTH,
  EARN_OFFERS_MODAL_WIDTH,
  EARN_PAY_WITH_PICKER_SIZE,
  EARN_ROUTER_MODAL_HEIGHT,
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

const EarnGuide = LazyLoad(
  () => import('@onekeyhq/kit/src/views/Earn/pages/EarnGuide'),
);

// Loaded while the desktop Earn home shows the guide's card, through the lazy
// route itself: its first open then renders at once instead of suspending,
// which holds the modal back a few hundred ms more
export const preloadEarnGuide = () => EarnGuide.preload();

const EarnPayWithTokenSelect = LazyLoad(
  () =>
    import(
      /* webpackChunkName: "defi-asset-pickers" */ '@onekeyhq/kit/src/views/Earn/pages/EarnPayWithTokenSelect'
    ),
);
// Loaded while a deposit form with Pay with shows, the same way
export const preloadEarnPayWithTokenSelect = () =>
  EarnPayWithTokenSelect.preload();

const EarnLoanRouter = LazyLoad(
  () => import('@onekeyhq/kit/src/views/Earn/pages/EarnLoanRouter'),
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

export const StakingModalRouter: IModalFlowNavigatorConfig<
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
    options: ({ route }) => {
      const params = route.params as
        | IModalStakingParamList[EModalStakingRoutes.ManagePosition]
        | undefined;
      const { earnOffers, tab } = params ?? {};
      const isDesktopEarnWindow =
        platformEnv.isDesktop && Boolean(earnOffers || tab === 'withdraw');
      let modalContentMaxWidth = isDesktopEarnWindow ? 640 : undefined;
      if (earnOffers?.wide && !earnOffers.narrow) {
        modalContentMaxWidth = platformEnv.isDesktop
          ? EARN_DESKTOP_OFFERS_MODAL_WIDTH
          : EARN_OFFERS_MODAL_WIDTH;
      }
      return {
        modalContentMaxWidth,
        modalContentMaxHeight:
          earnOffers?.wide || isDesktopEarnWindow
            ? EARN_ROUTER_MODAL_HEIGHT
            : undefined,
      };
    },
  },
  {
    name: EModalStakingRoutes.BorrowManagePosition,
    component: BorrowManagePosition,
    exact: true,
  },
  {
    name: EModalStakingRoutes.EarnLoanRouter,
    component: EarnLoanRouter,
    // Taller than the usual 640: the page fits its height to what it holds
    // up to this. The size goes here, as the navigator sets it over the
    // options
    modalContentMaxHeight: EARN_LOAN_MODAL_SIZE.height,
    // Wide with the markets beside the form; the done view's one column at
    // the usual width
    options: ({ route }) => ({
      modalContentMaxWidth:
        (
          route.params as
            | IModalStakingParamList[EModalStakingRoutes.EarnLoanRouter]
            | undefined
        )?.wide === false
          ? undefined
          : EARN_LOAN_MODAL_SIZE.width,
    }),
  },
  {
    name: EModalStakingRoutes.EarnGuide,
    component: EarnGuide,
    // The guide draws its own green header
    options: {
      headerShown: false,
    },
    // Tall enough for step 1's receive card without scrolling. The size goes
    // here: the navigator sets it over the options
    modalContentMaxWidth: EARN_GUIDE_MODAL_SIZE.width,
    modalContentMaxHeight: EARN_GUIDE_MODAL_SIZE.height,
    // The guide grows out of its card on the home and goes back into it:
    // the card's ghost draws the way in and out, the modal and its backdrop
    // show and hide at once under it
    disableEnterScaleAnimation: true,
    disableEnterExitAnimation: true,
  },
  {
    name: EModalStakingRoutes.EarnPayWithTokenSelect,
    component: EarnPayWithTokenSelect,
    // It covers the deposit form it opens over: it opens as a modal over a
    // page does, and the form under it stays still (no grow, no peek)
    stackBackdrop: 'shared',
    // Declared on the route, as Swap's picker does: the navigator grows a
    // modal out of the one under it only when it knows the size as it
    // opens. The size goes here, as the navigator sets it over the options.
    // Narrow windows keep it full screen
    modalContentMaxWidth: EARN_PAY_WITH_PICKER_SIZE.width,
    // Over a taller modal (the guide) it takes that one's height: a stacked
    // modal of the same size shows only the edge of the one under it, a
    // shorter one would leave its title row showing above. The options'
    // own value, as it reads the route
    options: ({ route }) => ({
      modalContentMaxHeight:
        (
          route.params as
            | IModalStakingParamList[EModalStakingRoutes.EarnPayWithTokenSelect]
            | undefined
        )?.modalHeight ?? EARN_PAY_WITH_PICKER_SIZE.height,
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
    options: ({ route }) => ({
      modalContentMaxHeight:
        (
          route.params as
            | IModalStakingParamList[EModalStakingRoutes.EarnRouterAssetSelect]
            | undefined
        )?.modalHeight ?? EARN_ASSET_SELECT_SIZE.height,
    }),
  },
  {
    name: EModalStakingRoutes.EarnPayWithTokenRisk,
    component: EarnPayWithTokenRisk,
    // Pushed in the picker's modal, it keeps the picker's size: the modal
    // stays one size, and over the guide only the guide's edge shows
    modalContentMaxWidth: EARN_PAY_WITH_PICKER_SIZE.width,
    options: ({ route }) => {
      const params = route.params as
        | IModalStakingParamList[EModalStakingRoutes.EarnPayWithTokenRisk]
        | undefined;
      return getEarnPayWithRiskModalSize({
        isDesktop: Boolean(platformEnv.isDesktop),
        wideDesktopPicker: params?.wideDesktopPicker,
        modalHeight: params?.modalHeight,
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
