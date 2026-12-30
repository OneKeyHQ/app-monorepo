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
  if (!platformEnv.isNative) return;
  const existing = storage.get(perpsKey) as
    | Partial<IPerpsCustomSettings>
    | undefined;
  // A saved mode predating analytics has unknown provenance. Never infer it from the mode.
  if (!isNil(existing?.mobileTradingMode)) return;
  const fresh =
    !isRestoredClient && isNil(storage.get(settingsKey)) && isNil(existing);
  // jotaiInit merges and persists the full settings record during hydration.
  const preferences: Partial<IPerpsCustomSettings> = fresh
    ? { mobileTradingMode: 'simple', mobileTradingModeOrigin: 'freshDefault' }
    : { ...existing, mobileTradingModeOrigin: 'upgradeDefault' };
  storage.set(perpsKey, preferences);
}
