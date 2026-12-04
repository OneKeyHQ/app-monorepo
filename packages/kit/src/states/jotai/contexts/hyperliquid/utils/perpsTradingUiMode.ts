import { perpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

export async function isPerpsSimpleModeEnabled(): Promise<boolean> {
  if (!platformEnv.isNative) return false;
  await perpsCustomSettingsAtom.ready();
  return (await perpsCustomSettingsAtom.get()).mobileTradingMode === 'simple';
}
