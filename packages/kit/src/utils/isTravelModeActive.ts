import { travelModeManager } from '@onekeyhq/shared/src/travelMode';

export function isTravelModeActive() {
  return (
    travelModeManager.getRuntimeEnvironmentSync().profile.kind === 'travel-mode'
  );
}
