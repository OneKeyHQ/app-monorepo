import { isNil } from 'lodash';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EAtomNames } from './atomNames';
import { buildJotaiStorageKey } from './jotaiStorage';

import type { IPerpsCustomSettings } from './atoms/perps';

// Called before generic atom hydration, using the pre-initialization snapshot.
export function initializePreferences(
  storage: Map<string, unknown>,
  isRestoredClient = false,
) {
  const perpsKey = buildJotaiStorageKey(EAtomNames.perpsCustomSettingsAtom);
  const settingsKey = buildJotaiStorageKey(EAtomNames.settingsPersistAtom);
  // Only fresh/reset native clients start in Easy mode. Preserve upgrades and choices.
  // Populate the preloaded map only; jotaiInit persists the full merged value
  // once during the batch hydration pass, avoiding a partial-record write.
  if (
    platformEnv.isNative &&
    !isRestoredClient &&
    isNil(storage.get(settingsKey)) &&
    isNil(storage.get(perpsKey))
  ) {
    const preferences: Partial<IPerpsCustomSettings> = {
      mobileTradingMode: 'simple',
    };
    storage.set(perpsKey, preferences);
  }
}
