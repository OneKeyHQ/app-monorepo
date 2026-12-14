import { createContext, useContext } from 'react';

import { Dimensions, useWindowDimensions } from 'react-native';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Narrowest landscape window that puts Trade, Perps and Market details
// beside a second column (iPad Pro 9.7" landscape is 1024pt).
export const IN_PAGE_TWO_COLUMN_MIN_WIDTH = 1000;

// Only iPads split pages into two columns. Portrait windows read like a phone
// on every iPad, including a 13" iPad Pro that is 1032pt wide upright.
export function isInPageTwoColumnWindow({
  isIPad,
  width,
  height,
}: {
  isIPad: boolean;
  width: number;
  height: number;
}): boolean {
  return isIPad && width > height && width >= IN_PAGE_TWO_COLUMN_MIN_WIDTH;
}

// Follows the window, not the device orientation: Split View, Slide Over and
// Stage Manager resize the window without rotating it.
export function useIsInPageTwoColumn(): boolean {
  const { width, height } = useWindowDimensions();
  return isInPageTwoColumnWindow({
    isIPad: !!platformEnv.isNativeIOSPad,
    width,
    height,
  });
}

// The same rule for navigation helpers that run outside React.
export function getIsInPageTwoColumn(): boolean {
  const { width, height } = Dimensions.get('window');
  return isInPageTwoColumnWindow({
    isIPad: !!platformEnv.isNativeIOSPad,
    width,
    height,
  });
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
