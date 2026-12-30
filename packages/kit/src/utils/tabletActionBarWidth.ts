import { isNativeTablet } from '@onekeyhq/components';

export const TABLET_ACTION_BAR_MAX_WIDTH = 640;

// A tablet page in one column is as wide as the window, where `$gtMd` never
// matches. Its bottom actions stay at the Earn panel's width, centered.
export function getTabletActionBarWidthProps() {
  return isNativeTablet()
    ? ({
        w: '100%',
        maxWidth: TABLET_ACTION_BAR_MAX_WIDTH,
        alignSelf: 'center',
      } as const)
    : undefined;
}
