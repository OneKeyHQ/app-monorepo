import platformEnv from '@onekeyhq/shared/src/platformEnv';

export const IPAD_ACTION_BAR_MAX_WIDTH = 640;

// An iPad page in one column is as wide as the window, where `$gtMd` never
// matches. Its bottom actions stay at the Earn panel's width, centered.
export function getIPadActionBarWidthProps() {
  return platformEnv.isNativeIOSPad
    ? ({
        w: '100%',
        maxWidth: IPAD_ACTION_BAR_MAX_WIDTH,
        alignSelf: 'center',
      } as const)
    : undefined;
}
