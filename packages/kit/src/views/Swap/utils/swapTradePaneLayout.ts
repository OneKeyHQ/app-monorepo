import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

export type ISwapTradePaneLayout = {
  // The page keeps one wrapper in every posture, so turning or folding the
  // device never remounts the form.
  usesFoldableWrapper: boolean;
  // Provider list (Swap, Bridge) or limit orders (Limit) beside the form.
  providerPane: boolean;
  // Price chart beside the Stocks ticket.
  chartPane: boolean;
  // Schedule preview or orders beside the TWAP form.
  twapPane: boolean;
  // The pane above stays mounted but is hidden and the form fills the page,
  // as on an upright iPad, so turning it never swaps the form's parent.
  hideSecondPane: boolean;
  // With no pane beside it the form is capped and centered (foldable
  // iPhones only).
  capSinglePane: boolean;
  // The form and its pane share the row evenly (iPad). A foldable iPhone's
  // form keeps its folded-screen width instead, so unfolding never resizes it.
  evenPanes: boolean;
};

const NO_PANES: ISwapTradePaneLayout = {
  usesFoldableWrapper: false,
  providerPane: false,
  chartPane: false,
  twapPane: false,
  hideSecondPane: false,
  capSinglePane: false,
  evenPanes: false,
};

export function getSwapTradePaneLayout({
  isFoldableIPhone,
  isIPad,
  isTwoColumnWindow,
  isStandalonePage,
  swapTypeSwitch,
  foldablePhoneWidth,
}: {
  isFoldableIPhone: boolean;
  isIPad: boolean;
  isTwoColumnWindow: boolean;
  // Not a modal, not a panel embedded in a Market detail page.
  isStandalonePage: boolean;
  swapTypeSwitch: ESwapTabSwitchType;
  // A foldable turned upright: wider than the cap, too narrow for two panes.
  foldablePhoneWidth: boolean;
}): ISwapTradePaneLayout {
  if (!isStandalonePage) {
    return NO_PANES;
  }
  if (isIPad) {
    return {
      usesFoldableWrapper: true,
      providerPane:
        swapTypeSwitch === ESwapTabSwitchType.SWAP ||
        swapTypeSwitch === ESwapTabSwitchType.BRIDGE ||
        swapTypeSwitch === ESwapTabSwitchType.LIMIT,
      chartPane: swapTypeSwitch === ESwapTabSwitchType.STOCK,
      twapPane: swapTypeSwitch === ESwapTabSwitchType.TWAP,
      hideSecondPane: !isTwoColumnWindow,
      capSinglePane: false,
      evenPanes: true,
    };
  }
  if (isFoldableIPhone) {
    const providerPane =
      swapTypeSwitch === ESwapTabSwitchType.SWAP ||
      swapTypeSwitch === ESwapTabSwitchType.BRIDGE;
    const chartPane = swapTypeSwitch === ESwapTabSwitchType.STOCK;
    return {
      usesFoldableWrapper: true,
      providerPane,
      chartPane,
      twapPane: false,
      hideSecondPane: false,
      capSinglePane: !providerPane && !chartPane && !foldablePhoneWidth,
      evenPanes: false,
    };
  }
  return NO_PANES;
}

// Limit shows its orders in the panel beside the form, not the providers, so
// only Swap and Bridge can drop the quote row's own provider list.
export function isProviderListBesideForm({
  panelShown,
  swapTypeSwitch,
}: {
  panelShown: boolean;
  swapTypeSwitch: ESwapTabSwitchType;
}): boolean {
  return (
    panelShown &&
    (swapTypeSwitch === ESwapTabSwitchType.SWAP ||
      swapTypeSwitch === ESwapTabSwitchType.BRIDGE)
  );
}

// On an iPad in landscape the tab row keeps to the form's column, so the pane
// beside the form starts at the top of the page, level with the tabs. Pro mode
// has no pane, and a hidden pane leaves the form the whole page.
export function isSwapHeaderBesidePane({
  layout,
  focusSwapPro,
}: {
  layout: ISwapTradePaneLayout;
  focusSwapPro: boolean;
}): boolean {
  return (
    layout.evenPanes &&
    !layout.hideSecondPane &&
    !focusSwapPro &&
    (layout.providerPane || layout.chartPane || layout.twapPane)
  );
}
