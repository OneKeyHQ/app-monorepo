// The wider deposit modal fits the form and the offers column side by side.
export const EARN_OFFERS_MODAL_WIDTH = 920;
export const EARN_DESKTOP_OFFERS_MODAL_WIDTH = 1040;
// Includes the offers column's right padding.
export const EARN_OFFER_ROUTES_COLUMN_WIDTH = 420;
export const EARN_DESKTOP_OFFER_ROUTES_COLUMN_WIDTH = 400;
// Content scrolls inside this fixed-height modal as the selection changes.
export const EARN_ROUTER_MODAL_HEIGHT = 640;

// The picker can inherit a taller parent modal's height.
export const EARN_PAY_WITH_PICKER_SIZE = { width: 640, height: 700 };
export const EARN_PAY_WITH_PICKER_ACROSS_WIDTH = 880;

export function getEarnPayWithRiskModalSize({
  isDesktop,
  wideDesktopPicker,
  modalHeight,
}: {
  isDesktop: boolean;
  wideDesktopPicker?: boolean;
  modalHeight?: number;
}) {
  return {
    modalContentMaxWidth:
      isDesktop && wideDesktopPicker
        ? EARN_PAY_WITH_PICKER_ACROSS_WIDTH
        : EARN_PAY_WITH_PICKER_SIZE.width,
    modalContentMaxHeight: modalHeight ?? EARN_PAY_WITH_PICKER_SIZE.height,
  };
}
