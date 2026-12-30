import {
  useDevSettingsPersistAtom,
  useSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { resolveKeylessSunsetConfig } from '@onekeyhq/kit-bg/src/utils/keylessSunset';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

export function useKeylessSunsetConfig() {
  const [settings] = useSettingsPersistAtom();
  const [devSettings] = useDevSettingsPersistAtom();
  return resolveKeylessSunsetConfig(settings?.keylessSunsetConfig, devSettings);
}

export function useKeylessWalletIsSunset(): boolean {
  const { phase } = useKeylessSunsetConfig();
  return (
    phase === EKeylessSunsetPhase.RecoveryOnly ||
    phase === EKeylessSunsetPhase.Retired
  );
}

export function useKeylessWalletCreationIsEnabled(): boolean {
  const { phase } = useKeylessSunsetConfig();
  return (
    !platformEnv.isNativeIOSMacCatalyst && phase === EKeylessSunsetPhase.Active
  );
}

export function useKeylessWalletRecoveryIsEnabled(): boolean {
  const { phase } = useKeylessSunsetConfig();
  return (
    !platformEnv.isNativeIOSMacCatalyst &&
    (phase === EKeylessSunsetPhase.Active ||
      phase === EKeylessSunsetPhase.RecoveryOnly)
  );
}
