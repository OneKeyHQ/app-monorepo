import {
  EKeylessSunsetPhase,
  type IKeylessSunsetConfig,
} from '@onekeyhq/shared/types/setting';

import type { IDevSettingsPersistAtom } from '../states/jotai/atoms/devSettings';

export function isKeylessSunset(phase: unknown): boolean {
  return (
    phase === EKeylessSunsetPhase.RecoveryOnly ||
    phase === EKeylessSunsetPhase.Retired
  );
}

// New inbound actions require an explicit active phase. A read failure
// must not enable an action or trigger destructive sunset cleanup.
export async function checkKeylessActive(serviceSetting: {
  getEffectiveKeylessSunsetConfig(): Promise<IKeylessSunsetConfig>;
}): Promise<boolean> {
  try {
    const { phase } = await serviceSetting.getEffectiveKeylessSunsetConfig();
    return phase === EKeylessSunsetPhase.Active;
  } catch {
    return false;
  }
}

export function isValidKeylessSunsetPhase(
  value: unknown,
): value is EKeylessSunsetPhase {
  return value === EKeylessSunsetPhase.Active || isKeylessSunset(value);
}

// Resolve from the same persisted inputs in both runtimes, even before the
// first server response. A forced phase has no server-provided deadline.
export function resolveKeylessSunsetConfig(
  remote: IKeylessSunsetConfig | undefined,
  devSettings: IDevSettingsPersistAtom | undefined,
): IKeylessSunsetConfig {
  const override = devSettings?.settings?.keylessSunsetPhaseOverride;
  if (devSettings?.enabled && isValidKeylessSunsetPhase(override)) {
    return { phase: override };
  }
  return remote ?? { phase: EKeylessSunsetPhase.Active };
}
