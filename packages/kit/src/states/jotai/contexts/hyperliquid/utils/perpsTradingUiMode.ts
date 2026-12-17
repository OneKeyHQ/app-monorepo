import { perpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IPerpsTradingUiMode } from '@onekeyhq/shared/types/hyperliquid/types';

export function isPerpsSimpleModeAvailable(): boolean {
  return Boolean(platformEnv.isNative);
}

export function getPerpsTradingUiMode(
  savedMode?: IPerpsTradingUiMode,
): IPerpsTradingUiMode {
  return isPerpsSimpleModeAvailable() && savedMode === 'simple'
    ? 'simple'
    : 'pro';
}

export async function isPerpsSimpleModeEnabled(): Promise<boolean> {
  if (!isPerpsSimpleModeAvailable()) return false;
  await perpsCustomSettingsAtom.ready();
  return (
    getPerpsTradingUiMode(
      (await perpsCustomSettingsAtom.get()).mobileTradingMode,
    ) === 'simple'
  );
}
