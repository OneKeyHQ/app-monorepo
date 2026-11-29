import { useMedia } from '@onekeyhq/components';
import {
  perpsCustomSettingsAtom,
  usePerpsCustomSettingsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IPerpsTradingUiMode } from '@onekeyhq/shared/types/hyperliquid/types';

export function isPerpsSimpleModeAvailable(gtMd: boolean): boolean {
  return Boolean(platformEnv.isNative || (platformEnv.isWeb && !gtMd));
}

export async function isPerpsSimpleModeEnabled(
  gtMd: boolean,
): Promise<boolean> {
  if (!isPerpsSimpleModeAvailable(gtMd)) return false;
  await perpsCustomSettingsAtom.ready();
  return (await perpsCustomSettingsAtom.get()).mobileTradingMode === 'simple';
}

export function usePerpsTradingUiMode(): IPerpsTradingUiMode {
  const { gtMd } = useMedia();
  const [settings] = usePerpsCustomSettingsAtom();
  return isPerpsSimpleModeAvailable(gtMd) &&
    settings.mobileTradingMode === 'simple'
    ? 'simple'
    : 'pro';
}
