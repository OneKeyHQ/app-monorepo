import { createContext } from 'react';

import { getIsInPageTwoColumn, rootNavigationRef } from '@onekeyhq/components';
import type { IStackNavigationOptions } from '@onekeyhq/components';
import { createInPageFullscreenStore } from '@onekeyhq/kit/src/components/InPageTwoColumn/createInPageStore';
import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalPerpParamList } from '@onekeyhq/shared/src/routes/perp';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

type ISimpleMarketParams =
  IModalPerpParamList[EModalPerpRoutes.MobilePerpSimpleMarket];

// Kept apart from the layout component so the form's chart button can toggle
// it without importing the layout (which imports the chart page).
export const perpChartFullscreenStore = createInPageFullscreenStore();

// The coin of the pair beside the simple mode's list, highlighted there.
export const PerpSelectedPairContext = createContext<string | undefined>(
  undefined,
);

// For the simple mode's pair page in the Perps tab. In a modal there is none.
export const PerpSimplePairContext = createContext<
  { isBesideList: boolean; close: () => void } | undefined
>(undefined);

// Beside the list a pair comes in and goes out with its column, and its close
// button is the only way out (see useScreensSlide).
// Read whenever the stack renders, so it follows the window at that moment.
export function getPerpPairScreenOptions(): IStackNavigationOptions {
  return getIsInPageTwoColumn()
    ? { animation: 'none', gestureEnabled: false, headerBackVisible: false }
    : {};
}

// Shows a pair beside the simple mode's list, in place of the one there and of
// any page opened over it. The Perps tab has to be in front: a modal closes
// itself first.
export function openPerpPairBesideList(params: ISimpleMarketParams) {
  rootNavigationRef.current?.navigate(ERootRoutes.Main, {
    screen: ETabRoutes.Perp,
    params: {
      screen: EModalPerpRoutes.MobilePerpSimpleMarket,
      params,
      initial: false,
      pop: true,
    },
  });
}

// For a modal that ends with a pair, such as the token selector.
export function openPerpPairFromModal(
  modal: {
    popStack: () => void;
    replace: (
      route: EModalPerpRoutes.MobilePerpSimpleMarket,
      params: ISimpleMarketParams,
    ) => void;
  },
  params: ISimpleMarketParams,
) {
  if (getIsInPageTwoColumn()) {
    modal.popStack();
    openPerpPairBesideList(params);
  } else {
    modal.replace(EModalPerpRoutes.MobilePerpSimpleMarket, params);
  }
}
