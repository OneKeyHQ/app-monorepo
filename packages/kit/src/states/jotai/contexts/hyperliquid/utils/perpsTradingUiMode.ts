import { perpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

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
