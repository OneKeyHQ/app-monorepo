import { useMemo } from 'react';

import {
  perpsCommonConfigPersistAtom,
  usePerpsCommonConfigPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IPerpsCommonConfigPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

// One snapshot per JS runtime: entry changes from a config refresh wait for
// the next launch so tabs and routes never shift under the user.
let sessionPerpTabConfig:
  | { disablePerp: boolean; usePerpWeb: boolean }
  | undefined;

function resolveSessionPerpTabConfig({
  perpConfigCommon,
  perpConfigLoaded,
}: IPerpsCommonConfigPersistAtom) {
  const usePerpWeb = perpConfigCommon?.usePerpWeb === true;
  if (!perpConfigLoaded) {
    // The persisted disablePerp default only counts once remote config loaded.
    return { disablePerp: false, usePerpWeb };
  }
  const disablePerp = perpConfigCommon?.disablePerp === true;
  if (!sessionPerpTabConfig) {
    sessionPerpTabConfig = { disablePerp, usePerpWeb };
  } else if (disablePerp && !sessionPerpTabConfig.disablePerp) {
    // Compliance: disabling applies at once; re-enabling waits for relaunch.
    sessionPerpTabConfig = { ...sessionPerpTabConfig, disablePerp: true };
  }
  return sessionPerpTabConfig;
}

export function __resetSessionPerpTabConfigForTests() {
  sessionPerpTabConfig = undefined;
}

export async function getSessionPerpTabConfig() {
  return resolveSessionPerpTabConfig(await perpsCommonConfigPersistAtom.get());
}

export function usePerpTabConfig() {
  const [perpsCommonConfig] = usePerpsCommonConfigPersistAtom();
  const { disablePerp, usePerpWeb } =
    resolveSessionPerpTabConfig(perpsCommonConfig);

  return useMemo(() => {
    if (disablePerp) {
      return { perpDisabled: true as const };
    }
    if (usePerpWeb) {
      return { perpDisabled: false as const, perpTabShowWeb: true as const };
    }
    return { perpDisabled: false as const };
  }, [disablePerp, usePerpWeb]);
}
