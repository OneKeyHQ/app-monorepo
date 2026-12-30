import {
  EKeylessSunsetPhase,
  type IKeylessSunsetConfig,
} from '@onekeyhq/shared/types/setting';

import type { IDevSettingsPersistAtom } from '../states/jotai/atoms/devSettings';

export function isKeylessSunsetPhase(
  value: unknown,
): value is EKeylessSunsetPhase {
  return (
    value === EKeylessSunsetPhase.Active ||
    value === EKeylessSunsetPhase.RecoveryOnly ||
    value === EKeylessSunsetPhase.Retired
  );
}

// Resolve from the same persisted inputs in both runtimes, even before the
// first server response. A forced phase has no server-provided deadline.
export function resolveKeylessSunsetConfig(
  remote: IKeylessSunsetConfig | undefined,
  devSettings: IDevSettingsPersistAtom | undefined,
): IKeylessSunsetConfig {
  const override = devSettings?.settings?.keylessSunsetPhaseOverride;
  if (devSettings?.enabled && isKeylessSunsetPhase(override)) {
    return { phase: override };
  }
  return remote ?? { phase: EKeylessSunsetPhase.Active };
}
