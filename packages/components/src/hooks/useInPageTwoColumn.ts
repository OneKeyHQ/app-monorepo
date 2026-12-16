import { createContext, useContext } from 'react';

import { Dimensions } from 'react-native';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { isTransientWindowRotationActive } from '@onekeyhq/shared/src/utils/transientWindowRotation';

import { isNativeTablet } from './useIsTablet';
import { getOverlayWidthClass } from './useOverlayWidthClass';
import { useTabSceneWindowValue } from './useTabSceneWindow';

// A tablet's window with room for more than a phone's page. A narrow one, such
// as a folded foldable's, keeps the phone's layouts.
export function getIsTabletWindow(width: number) {
  return isNativeTablet() && getOverlayWidthClass(width) !== 'compact';
}

export function useIsTabletWindow() {
  return useTabSceneWindowValue(({ width }) => getIsTabletWindow(width));
}

// Narrowest landscape window that puts Trade, Perps and Market details
// beside a second column (iPad Pro 9.7" landscape is 1024pt).
const IN_PAGE_TWO_COLUMN_MIN_WIDTH = 1000;
// The narrowest windows that still give each half the width of a phone: an iPad
// mini held upright, and on Android an unfolded foldable (673dp).
const IPAD_PHONE_WIDE_COLUMNS_MIN_WIDTH = 744;
const ANDROID_PHONE_WIDE_COLUMNS_MIN_WIDTH = 672;

export type IInPageTwoColumnOptions = {
  // For pages whose halves both work at the width of a phone: they split in
  // portrait as well.
  allowPhoneWideColumns?: boolean;
};

// Only iPads, Android tablets and Android foldable phones split pages into two
// columns. Other pages read like a phone in a portrait window on all of them,
// including a 13" iPad Pro that is 1032pt wide upright.
function isInPageTwoColumnWindow(
  { width, height }: { width: number; height: number },
  { allowPhoneWideColumns }: IInPageTwoColumnOptions = {},
): boolean {
  if (!isNativeTablet()) return false;
  // Android's chart full screen turns the window; the page under it stays
  // upright.
  const isUpright = width <= height || isTransientWindowRotationActive();
  if (!allowPhoneWideColumns) {
    return !isUpright && width >= IN_PAGE_TWO_COLUMN_MIN_WIDTH;
  }
  return (
    (isUpright ? Math.min(width, height) : width) >=
    (platformEnv.isNativeAndroid
      ? ANDROID_PHONE_WIDE_COLUMNS_MIN_WIDTH
      : IPAD_PHONE_WIDE_COLUMNS_MIN_WIDTH)
  );
}

// Follows the window, not the device orientation: Split View, Slide Over and
// Stage Manager resize the window without rotating it.
export function useIsInPageTwoColumn(options?: IInPageTwoColumnOptions) {
  return useTabSceneWindowValue((window) =>
    isInPageTwoColumnWindow(window, options),
  );
}

// The same rule for navigation helpers that run outside React.
export function getIsInPageTwoColumn(options?: IInPageTwoColumnOptions) {
  return isInPageTwoColumnWindow(Dimensions.get('window'), options);
}

export type IInPagePane = 'primary' | 'secondary';

// Which column of an in-page two-column layout a screen renders in. It only
// shapes layout; unlike the legacy SplitViewContext it never reroutes
// navigation to another navigator.
export const InPagePaneContext = createContext<IInPagePane | undefined>(
  undefined,
);

export function useInPagePane(): IInPagePane | undefined {
  return useContext(InPagePaneContext);
}
