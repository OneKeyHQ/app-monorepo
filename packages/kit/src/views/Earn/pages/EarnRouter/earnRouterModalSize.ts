import type {
  EModalStakingRoutes,
  IModalStakingParamList,
} from '@onekeyhq/shared/src/routes';

import {
  isEarnDesktopDesignPlatform,
  isEarnWideDesktopDesign,
} from '../../hooks/useEarnLayout';

// The wider deposit modal fits the form and the offers column side by side.
export const EARN_OFFERS_MODAL_WIDTH = 920;
export const EARN_DESKTOP_OFFERS_MODAL_WIDTH = 1040;
// Includes the offers column's right padding.
export const EARN_OFFER_ROUTES_COLUMN_WIDTH = 420;
// Its rows are flat with 12 px of their own at each side, so their content
// starts where the window's name does from its left edge
export const EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH = 412;
// Content scrolls inside this fixed-height modal as the selection changes.
// 700, as Pay with's picker and Swap's window are: the modal caps it at 90%
// of a shorter screen
export const EARN_ROUTER_MODAL_HEIGHT = 700;

// Pay with's picker, and the risk reminder pushed in its modal
export const EARN_PAY_WITH_PICKER_SIZE = { width: 640, height: 700 };
export const EARN_PAY_WITH_PICKER_ACROSS_WIDTH = 880;

// The navigator needs the final width before the lazy picker sets its header.
export function getEarnPayWithPickerModalSize(
  params:
    | Pick<
        IModalStakingParamList[EModalStakingRoutes.EarnPayWithTokenSelect],
        'acrossNetworks' | 'usdAiOnly'
      >
    | undefined,
) {
  return {
    modalContentMaxWidth:
      isEarnWideDesktopDesign() && params?.acrossNetworks && !params.usdAiOnly
        ? EARN_PAY_WITH_PICKER_ACROSS_WIDTH
        : EARN_PAY_WITH_PICKER_SIZE.width,
    modalContentMaxHeight: EARN_PAY_WITH_PICKER_SIZE.height,
  };
}

export function getEarnPayWithRiskModalSize({
  wideDesktopPicker,
}: {
  wideDesktopPicker?: boolean;
}) {
  return {
    modalContentMaxWidth:
      isEarnDesktopDesignPlatform() && wideDesktopPicker
        ? EARN_PAY_WITH_PICKER_ACROSS_WIDTH
        : EARN_PAY_WITH_PICKER_SIZE.width,
    modalContentMaxHeight: EARN_PAY_WITH_PICKER_SIZE.height,
  };
}

type IEarnManagePositionWindowParams = Pick<
  IModalStakingParamList[EModalStakingRoutes.ManagePosition],
  'earnOffers' | 'tab'
>;

// The Earn window's fixed frame (its offers, or a withdrawal) wherever the
// wide desktop design (>= 768 px) runs
export function isEarnFixedManageWindow(
  params: IEarnManagePositionWindowParams | undefined,
): boolean {
  return (
    isEarnWideDesktopDesign() &&
    Boolean(params?.earnOffers || params?.tab === 'withdraw')
  );
}

// The done view's frame: in the fixed window (non-native, 768 px and wider)
// it has no title bar and its block is centred (D206); on native and in
// narrower windows the page keeps its title bar and the content starts at
// the top (P416, P268)
export function isEarnDoneWindowFrame({
  isDone,
  isEarnDesktopDesign,
}: {
  isDone: boolean;
  isEarnDesktopDesign: boolean;
}): boolean {
  return isDone && isEarnDesktopDesign;
}

// ManagePosition stops fitting its height to the form exactly where this
// fixes one
export function getEarnManagePositionModalSize(
  params: IEarnManagePositionWindowParams | undefined,
) {
  const isFixedWindow = isEarnFixedManageWindow(params);
  const earnOffers = params?.earnOffers;
  let modalContentMaxWidth = isFixedWindow ? 640 : undefined;
  if (earnOffers?.wide && !earnOffers.narrow) {
    modalContentMaxWidth = isEarnDesktopDesignPlatform()
      ? EARN_DESKTOP_OFFERS_MODAL_WIDTH
      : EARN_OFFERS_MODAL_WIDTH;
  }
  return {
    modalContentMaxWidth,
    modalContentMaxHeight:
      earnOffers?.wide || isFixedWindow ? EARN_ROUTER_MODAL_HEIGHT : undefined,
  };
}

type IEarnLoanWindowParams = Pick<
  IModalStakingParamList[EModalStakingRoutes.EarnLoanRouter],
  'wide'
>;

// The Loans window takes the Earn window's frame: wide with the markets
// beside the form, the usual width for one column and the done view, and the
// routers' one fixed height either way
export function getEarnLoanModalSize(
  params: IEarnLoanWindowParams | undefined,
) {
  let modalContentMaxWidth: number | undefined;
  if (params?.wide !== false) {
    modalContentMaxWidth = isEarnDesktopDesignPlatform()
      ? EARN_DESKTOP_OFFERS_MODAL_WIDTH
      : EARN_OFFERS_MODAL_WIDTH;
  }
  return {
    modalContentMaxWidth,
    modalContentMaxHeight: EARN_ROUTER_MODAL_HEIGHT,
  };
}
