import platformEnv from '@onekeyhq/shared/src/platformEnv';

// An iPad page in one column is as wide as the window, where `$gtMd` never
// matches. Its bottom actions stay at the Earn panel's width, centered.
export function getIPadActionBarWidthProps() {
  return platformEnv.isNativeIOSPad
    ? ({ w: '100%', maxWidth: 640, alignSelf: 'center' } as const)
    : undefined;
}
