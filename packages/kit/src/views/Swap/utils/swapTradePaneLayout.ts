import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

// The detail a trade tab shows beside its form: the providers (Swap, Bridge),
// the orders (Limit), the price chart (Stocks), or the schedule preview or
// orders (TWAP).
export type ISwapFormPane = {
  // Stays mounted but wraps under the form with no height, so the form fills
  // the row and turning an iPad upright never swaps the form's parent.
  isHidden: boolean;
  // Shares the row evenly with the form (iPad). A foldable iPhone's form keeps
  // its folded-screen width instead, so unfolding never resizes it.
  isEven: boolean;
  // The page's header sits above the form only, this tall, so the pane starts
  // at the top of the page, level with the tabs (an iPad in landscape).
  topInset: number;
  // Widest the page's one column grows, page padding included: on an upright
  // 13-inch iPad the amounts and the main button stay a comfortable reach apart.
  maxPageWidth?: number;
};

export const SWAP_HEADER_ROW_HEIGHT = 56;
// The page's $2 gap between the header and the content, in points.
const SWAP_HEADER_CONTENT_GAP = 8;

// Constants, so a container given one does not render again for it.
const FOLDABLE_PANE = { isHidden: false, isEven: false, topInset: 0 };
const IPAD_PANE = {
  isHidden: false,
  isEven: true,
  topInset: SWAP_HEADER_ROW_HEIGHT + SWAP_HEADER_CONTENT_GAP,
};
// Pro mode has no pane for the header to make room for.
const IPAD_PRO_PANE = { ...IPAD_PANE, topInset: 0 };
const HIDDEN_PRO_PANE = { ...IPAD_PRO_PANE, isHidden: true };
export const HIDDEN_PANE = { ...HIDDEN_PRO_PANE, maxPageWidth: 840 };

const FOLDABLE_PANE_TABS = new Set([
  ESwapTabSwitchType.SWAP,
  ESwapTabSwitchType.BRIDGE,
  ESwapTabSwitchType.STOCK,
]);

function getSwapFormPane({
  isTwoColumnWindow,
  swapTypeSwitch,
  focusSwapPro,
}: {
  isTwoColumnWindow: boolean;
  swapTypeSwitch: ESwapTabSwitchType;
  focusSwapPro: boolean;
}): ISwapFormPane | undefined {
  if (platformEnv.isNativeIOSPad) {
    if (focusSwapPro) {
      return isTwoColumnWindow ? IPAD_PRO_PANE : HIDDEN_PRO_PANE;
    }
    return isTwoColumnWindow ? IPAD_PANE : HIDDEN_PANE;
  }
  return FOLDABLE_PANE_TABS.has(swapTypeSwitch) ? FOLDABLE_PANE : undefined;
}

export function getSwapTradePaneLayout({
  isFoldableIPhone,
  isStandalonePage,
  foldablePhoneWidth,
  ...page
}: Parameters<typeof getSwapFormPane>[0] & {
  isFoldableIPhone: boolean;
  // Not a modal, not a panel embedded in a Market detail page.
  isStandalonePage: boolean;
  // A foldable turned upright: wider than the cap, too narrow for two panes.
  foldablePhoneWidth: boolean;
}) {
  // The page keeps one wrapper in every posture, so turning or folding the
  // device never remounts the form.
  const usesPaneWrapper =
    isStandalonePage && (!!platformEnv.isNativeIOSPad || isFoldableIPhone);
  const pane = usesPaneWrapper ? getSwapFormPane(page) : undefined;
  return {
    usesPaneWrapper,
    pane,
    // With no pane beside it the form is capped and centered.
    capSinglePane: usesPaneWrapper && !pane && !foldablePhoneWidth,
  };
}
