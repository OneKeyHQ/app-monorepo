/* oxlint-disable @cspell/spellchecker */
import type { IPQDemoSettingsAtom } from '@onekeyhq/shared/src/config/pqDemo';
import { PQ_DEMO_SETTINGS_DEFAULT } from '@onekeyhq/shared/src/config/pqDemo';

import { createMapStore } from '../../dbs/simple/mapStore/createMapStore';
import { pqDemoSettingsPersistAtom } from '../../states/jotai/atoms';

const PQ_DEMO_SETTINGS_KEY = 'settings';

const pqDemoSettingsMapStore = createMapStore<IPQDemoSettingsAtom>({
  namespace: 'pq-demo-settings',
});

let hasHydratedFromMapStore = false;

export async function getPersistedPqDemoSettings(): Promise<IPQDemoSettingsAtom> {
  if (!hasHydratedFromMapStore) {
    try {
      const persisted = await pqDemoSettingsMapStore.get(PQ_DEMO_SETTINGS_KEY);
      if (persisted) {
        const merged: IPQDemoSettingsAtom = {
          ...PQ_DEMO_SETTINGS_DEFAULT,
          ...persisted,
        };
        await pqDemoSettingsPersistAtom?.set?.(merged);
        hasHydratedFromMapStore = true;
        return merged;
      }
    } catch {
      // Lightweight unit tests may run without IndexedDB/MMKV storage bootstrapped.
    }
  }
  const atomValue = await pqDemoSettingsPersistAtom?.get?.();
  return atomValue
    ? {
        ...PQ_DEMO_SETTINGS_DEFAULT,
        ...atomValue,
      }
    : { ...PQ_DEMO_SETTINGS_DEFAULT };
}

export async function setPersistedPqDemoSettings(
  patch: Partial<IPQDemoSettingsAtom>,
): Promise<IPQDemoSettingsAtom> {
  const current = await getPersistedPqDemoSettings();
  const next: IPQDemoSettingsAtom = {
    ...current,
    ...patch,
  };
  await pqDemoSettingsMapStore.set(PQ_DEMO_SETTINGS_KEY, next);
  await pqDemoSettingsPersistAtom?.set?.(next);
  hasHydratedFromMapStore = true;
  return next;
}
