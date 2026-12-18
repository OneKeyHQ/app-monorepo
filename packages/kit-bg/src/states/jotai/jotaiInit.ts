import { cloneDeep, isEqual, isNil, isPlainObject } from 'lodash';

import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { ELockDuration } from '@onekeyhq/shared/src/consts/appAutoLockConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { debugLandingLog } from '@onekeyhq/shared/src/performance/init';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { DUST_SWEEP_THRESHOLDS } from '@onekeyhq/shared/types/swap/dustSweep';
import type { IDustSweepThreshold } from '@onekeyhq/shared/types/swap/dustSweep';

import { EAtomNames } from './atomNames';
import { initializePreferences } from './initializePreferences';
import {
  buildJotaiStorageKey,
  getTravelModeCurrencyReferenceState,
  getTravelModeManualLockControlState,
  getTravelModePasswordControlState,
  getTravelModeSettingsControlState,
  globalJotaiStorageReadyHandler,
  onekeyJotaiStorage,
} from './jotaiStorage';
import {
  getCloudSyncStorageEnvironment,
  getEnvironmentScopedCloudSyncStorageKey,
  initializeCloudSyncStorageEnvironment,
  isValidPersistedManualLockState,
  isValidPersistedPasswordState,
} from './jotaiStorageConsts';
import { JotaiCrossAtom } from './utils/JotaiCrossAtom';
import { jotaiDefaultStore } from './utils/jotaiDefaultStore';

import type { ISettingsPersistAtom } from './atoms/settings';
import type { IJotaiWritableAtomPro } from './types';

// Read-only migration source from earlier builds of the V2 preference.
const dustSweepPreviewKey = 'g_states_v5:dustSweepPreferencesV2PersistAtom';

function getJotaiStorageKeys() {
  return [
    ...Object.values(EAtomNames).map(buildJotaiStorageKey),
    dustSweepPreviewKey,
  ];
}

async function initLocalDbForJotaiIfNeeded() {
  // Web main reads Jotai state from OneKeyGlobalStates IndexedDB. Importing
  // localDb here pulls background/core crypto chunks into the cold-start path.
  if (platformEnv.isWeb) {
    return;
  }

  await import('../../dbs/local/localDb');
}

function checkAtomNameMatched(key: string, value: string) {
  if (key !== value) {
    throw new OneKeyLocalError(
      `Atom name not matched with key: key=${key} value=${value}`,
    );
  }
}

type IPreloadedAtomStorage = {
  storageMap: Map<string, any>;
  corruptKeys: Set<string>;
};

async function resolveFallbackPasswordSetForCorruptState(): Promise<boolean> {
  try {
    const { default: localDbLazy } = await import('../../dbs/local/localDb');
    await localDbLazy.readyDb;
    return await localDbLazy.isPasswordSet();
  } catch {
    // Fail closed when neither MMKV nor localDb can confirm whether a password
    // is configured, instead of assuming the wallet is unlocked.
    return true;
  }
}

// Preload all atom storage values from IndexedDB / native MMKV
async function preloadAtomStorageValues(
  isTravelModeActive: boolean,
): Promise<IPreloadedAtomStorage> {
  const corruptKeys = new Set<string>();
  if (isTravelModeActive) {
    const passwordKey = buildJotaiStorageKey(EAtomNames.passwordPersistAtom);
    const manualLockKey = buildJotaiStorageKey(
      EAtomNames.passwordPersistManualLockStateAtom,
    );
    const settingsKey = buildJotaiStorageKey(EAtomNames.settingsPersistAtom);
    const currencyKey = buildJotaiStorageKey(EAtomNames.currencyPersistAtom);
    const [passwordState, manualLockState, settingsState, currencyState] =
      await Promise.all([
        getTravelModePasswordControlState(undefined),
        getTravelModeManualLockControlState(undefined),
        getTravelModeSettingsControlState(undefined),
        getTravelModeCurrencyReferenceState(undefined),
      ]);
    return {
      storageMap: new Map([
        [passwordKey, passwordState],
        [manualLockKey, manualLockState],
        [settingsKey, settingsState],
        [currencyKey, currencyState],
      ]),
      corruptKeys,
    };
  }
  if ('getAllEntriesWithCorruptKeys' in onekeyJotaiStorage) {
    const batchResult = await (
      onekeyJotaiStorage as {
        getAllEntriesWithCorruptKeys: () => Promise<{
          entries: Map<string, any>;
          corruptKeys: Set<string>;
        }>;
      }
    ).getAllEntriesWithCorruptKeys();
    const storageMap = new Map<string, any>();
    for (const key of getJotaiStorageKeys()) {
      storageMap.set(key, batchResult.entries.get(key));
    }
    return {
      storageMap,
      corruptKeys: batchResult.corruptKeys,
    };
  }
  // Batch read: single IndexedDB transaction instead of 104 individual ones
  if ('getAllEntries' in onekeyJotaiStorage) {
    const batchMap = await onekeyJotaiStorage.getAllEntries();
    // batchMap is null when underlying storage doesn't support batch read (e.g., mobile native)
    if (batchMap) {
      const storageMap = new Map<string, any>();
      for (const key of getJotaiStorageKeys()) {
        const value = batchMap.get(key);
        storageMap.set(key, value);
      }
      return { storageMap, corruptKeys };
    }
  }

  // Fallback: individual reads (extension UI mock storage, mobile native storage)
  const storageMap = new Map<string, any>();
  await Promise.all(
    getJotaiStorageKeys().map(async (key) => {
      const value = await onekeyJotaiStorage.getItem(key, undefined);
      storageMap.set(key, value);
    }),
  );
  return { storageMap, corruptKeys };
}

/**
 * Proactive one-time migration: AsyncStorage → MMKV per-key.
 * Native storage enumerates the complete legacy Jotai namespace and uses all
 * current EAtomNames as fallback candidates if enumeration is unavailable.
 */
async function migrateToMMKVIfNeeded() {
  if (!platformEnv.isNative) return;
  if (!('migrateFromAsyncStorage' in onekeyJotaiStorage)) return;

  const allKeys = getJotaiStorageKeys();
  const probeKey = buildJotaiStorageKey(EAtomNames.settingsPersistAtom);
  await (
    onekeyJotaiStorage as {
      migrateFromAsyncStorage: (keys: string[], probe: string) => Promise<void>;
    }
  ).migrateFromAsyncStorage(allKeys, probeKey);
}

async function loadDustSweepThreshold(storage: Map<string, unknown>) {
  const legacyKey = buildJotaiStorageKey(
    EAtomNames.dustSweepPreferencesPersistAtom,
  );
  const legacy = storage.get(legacyKey);
  const repairLegacy =
    legacy && typeof legacy === 'object' && 'threshold' in legacy
      ? legacy.threshold === 500
      : false;
  const preview = storage.get(dustSweepPreviewKey);
  const previewThreshold =
    preview && typeof preview === 'object' && 'threshold' in preview
      ? DUST_SWEEP_THRESHOLDS.find((value) => value === preview.threshold)
      : undefined;
  const { readDustSweepThreshold } =
    await import('../../services/ServiceSwap/dustSweepThresholdStorage');
  const threshold = await readDustSweepThreshold(
    previewThreshold ?? (repairLegacy ? 500 : undefined),
  );
  // Keep the migration source until the independent store confirms the write.
  try {
    if (repairLegacy) {
      const compatible = { threshold: 10 };
      await onekeyJotaiStorage.setItem(legacyKey, compatible);
      storage.set(legacyKey, compatible);
    }
    if (preview !== undefined) {
      await onekeyJotaiStorage.removeItem(dustSweepPreviewKey);
    }
  } catch (error) {
    console.error('Failed to clean up legacy Dust Sweep preferences', error);
  }
  return threshold;
}

let jotaiInitPromise: ReturnType<typeof jotaiInitImpl> | undefined;

async function jotaiInitImpl() {
  if (process.env.NODE_ENV !== 'production') {
    debugLandingLog('jotaiInit start');
  }

  const runtimeProfile = await travelModeManager.getRuntimeProfile();
  const isTravelModeActive = runtimeProfile.persistence === 'masked';

  if (!isTravelModeActive) {
    await initLocalDbForJotaiIfNeeded();
  }

  // Native: proactively migrate AsyncStorage → MMKV per-key before reading.
  // Must complete before preloadAtomStorageValues() so MMKV has all data.
  if (!isTravelModeActive) {
    await migrateToMMKVIfNeeded();
  }

  // Parallelize: import atoms + preload all storage values at the same time
  const [allAtoms, { storageMap: preloadedStorage, corruptKeys }] =
    await Promise.all([
      import('./atoms'),
      preloadAtomStorageValues(isTravelModeActive),
    ]);

  const passwordStorageKey = buildJotaiStorageKey(
    EAtomNames.passwordPersistAtom,
  );
  const manualLockStorageKey = buildJotaiStorageKey(
    EAtomNames.passwordPersistManualLockStateAtom,
  );
  const rawPasswordState = preloadedStorage.get(passwordStorageKey);
  const rawManualLockState = preloadedStorage.get(manualLockStorageKey);
  const isPasswordStateCorrupt =
    !isTravelModeActive &&
    (corruptKeys.has(passwordStorageKey) ||
      (rawPasswordState !== undefined &&
        !isValidPersistedPasswordState(rawPasswordState)));
  const isManualLockStateCorrupt =
    !isTravelModeActive &&
    (corruptKeys.has(manualLockStorageKey) ||
      (rawManualLockState !== undefined &&
        !isValidPersistedManualLockState(rawManualLockState)));
  const fallbackPasswordSet = isPasswordStateCorrupt
    ? await resolveFallbackPasswordSetForCorruptState()
    : Boolean(
        isValidPersistedPasswordState(rawPasswordState) &&
        (rawPasswordState as { isPasswordSet: boolean }).isPasswordSet,
      );
  let dustSweepThreshold: IDustSweepThreshold | undefined;
  if (!isTravelModeActive) {
    try {
      dustSweepThreshold = await loadDustSweepThreshold(preloadedStorage);
    } catch (error) {
      // The current bundle can use a compatible default and retry next launch.
      console.error('Failed to load Dust Sweep preferences', error);
    }
  }

  let cloudSyncEnvironment: 'prod' | 'test' = 'prod';
  if (!isTravelModeActive) {
    if (platformEnv.isWebEmbed) {
      if (globalThis.WEB_EMBED_ONEKEY_APP_SETTINGS?.enableTestEndpoint) {
        cloudSyncEnvironment = 'test';
      }
    } else {
      cloudSyncEnvironment = getCloudSyncStorageEnvironment(
        preloadedStorage.get(
          buildJotaiStorageKey(EAtomNames.devSettingsPersistAtom),
        ),
        !!platformEnv.isDev || !!platformEnv.isE2E,
      );
    }
  }
  initializeCloudSyncStorageEnvironment(cloudSyncEnvironment);
  const cloudSyncStateKey = buildJotaiStorageKey(
    EAtomNames.primeCloudSyncPersistAtom,
  );
  if (cloudSyncEnvironment === 'test') {
    // Do not seed Test from the production state even on a cache miss.
    preloadedStorage.set(
      cloudSyncStateKey,
      await onekeyJotaiStorage.getItem(
        getEnvironmentScopedCloudSyncStorageKey(cloudSyncStateKey),
        undefined,
      ),
    );
  }

  if (process.env.NODE_ENV !== 'production') {
    debugLandingLog('jotaiInit atoms imported & storage preloaded');
  }

  const backupedInstanceMeta =
    !isTravelModeActive &&
    !platformEnv.isWeb &&
    !platformEnv.isNative &&
    isNil(
      preloadedStorage.get(
        buildJotaiStorageKey(EAtomNames.settingsPersistAtom),
      ),
    )
      ? await (async () => {
          // Read restored identity before deciding defaults for a fresh client.
          const { default: localDbLazy } =
            await import('../../dbs/local/localDb');
          await localDbLazy.readyDb;
          const { default: dbBackupToolsLazy } =
            await import('../../services/ServiceDBBackup/dbBackupTools');
          return dbBackupToolsLazy.getBackupedInstanceMeta();
        })()
      : undefined;
  if (!isTravelModeActive) {
    initializePreferences(preloadedStorage, Boolean(backupedInstanceMeta));
  }

  const atoms: { [key: string]: JotaiCrossAtom<any> } = {};
  Object.entries(allAtoms).forEach(([key, value]) => {
    if (value instanceof JotaiCrossAtom && value.name) {
      atoms[key] = value;
    }
  });
  Object.entries(EAtomNames).forEach(([key, value]) => {
    checkAtomNameMatched(key, value);
    if (!value.endsWith('Atom')) {
      throw new OneKeyLocalError(`Atom name should be end with Atom: ${value}`);
    }
    if (!atoms[key]) {
      throw new OneKeyLocalError(`Atom not defined: ${key}`);
    }
  });

  // Pause per-atom broadcasts during batch init — flush once at the end.
  appGlobals.$jotaiBgSync?.pauseBroadcast?.();

  await Promise.all(
    Object.entries(atoms).map(async ([key, value]) => {
      if (!value.name) {
        return;
      }
      checkAtomNameMatched(key, value.name);
      const baseStorageKey = buildJotaiStorageKey(value.name as EAtomNames);
      const storageKey =
        value.name === EAtomNames.primeCloudSyncPersistAtom
          ? getEnvironmentScopedCloudSyncStorageKey(baseStorageKey)
          : baseStorageKey;
      // eslint-disable-next-line @typescript-eslint/no-unsafe-call
      const atomObj = value.atom() as unknown as IJotaiWritableAtomPro<
        any,
        any,
        any
      >;
      let initValue = atomObj.initialValue;

      if (value.name === EAtomNames.dustSweepPreferencesAtom) {
        await jotaiDefaultStore.set(atomObj, {
          ready: true,
          threshold: dustSweepThreshold,
        });
        return;
      }
      if (!atomObj.persist) {
        return;
      }

      // Use preloaded storage value instead of individual reads
      let storageValue = preloadedStorage.get(baseStorageKey);
      if (isPasswordStateCorrupt && baseStorageKey === passwordStorageKey) {
        storageValue =
          fallbackPasswordSet && isPlainObject(initValue)
            ? {
                ...initValue,
                isPasswordSet: true,
                appLockDuration: Number(ELockDuration.Always),
              }
            : initValue;
      } else if (
        isManualLockStateCorrupt &&
        baseStorageKey === manualLockStorageKey
      ) {
        storageValue = {
          manualLocking: fallbackPasswordSet,
        };
      }
      if (
        isTravelModeActive &&
        storageKey !== passwordStorageKey &&
        storageKey !== manualLockStorageKey &&
        storageKey !== buildJotaiStorageKey(EAtomNames.settingsPersistAtom) &&
        storageKey !== buildJotaiStorageKey(EAtomNames.currencyPersistAtom)
      ) {
        storageValue = initValue;
      }
      // save initValue to storage if storageValue is undefined
      if (isNil(storageValue)) {
        // initFrom backup (only for settingsPersistAtom on first launch)
        if (
          !isTravelModeActive &&
          !platformEnv.isWeb &&
          isNil(storageValue) &&
          storageKey === buildJotaiStorageKey(EAtomNames.settingsPersistAtom) &&
          isPlainObject(initValue)
        ) {
          if (backupedInstanceMeta) {
            const initValueToUpdate = cloneDeep(
              initValue || {},
            ) as ISettingsPersistAtom;

            if (backupedInstanceMeta.instanceId) {
              initValueToUpdate.instanceId = backupedInstanceMeta.instanceId;
            }

            if (backupedInstanceMeta.sensitiveEncodeKey) {
              initValueToUpdate.sensitiveEncodeKey =
                backupedInstanceMeta.sensitiveEncodeKey;
            }

            if (!initValueToUpdate.instanceIdBackup) {
              initValueToUpdate.instanceIdBackup = {
                v4MigratedInstanceId: undefined,
                v5InitializedInstanceId: undefined,
              };
            }

            if (backupedInstanceMeta.instanceIdBackup?.v4MigratedInstanceId) {
              initValueToUpdate.instanceIdBackup.v4MigratedInstanceId =
                backupedInstanceMeta.instanceIdBackup.v4MigratedInstanceId;
            }

            if (
              backupedInstanceMeta.instanceIdBackup?.v5InitializedInstanceId
            ) {
              initValueToUpdate.instanceIdBackup.v5InitializedInstanceId =
                backupedInstanceMeta.instanceIdBackup.v5InitializedInstanceId;
            }

            initValue = Object.freeze(initValueToUpdate);
          }
        }

        if (isTravelModeActive) {
          storageValue = initValue;
        } else {
          await onekeyJotaiStorage.setItem(storageKey, initValue);
          storageValue = await onekeyJotaiStorage.getItem(
            storageKey,
            initValue,
          );
        }
      }
      const currentValue = await jotaiDefaultStore.get(atomObj);
      const nextValue =
        isPlainObject(storageValue) && isPlainObject(initValue)
          ? {
              ...initValue,
              ...storageValue,
            }
          : storageValue;
      if (!isEqual(currentValue, nextValue)) {
        await jotaiDefaultStore.set(atomObj, nextValue);
      }
    }),
  );

  // Flush all batched broadcasts in one go.
  await appGlobals.$jotaiBgSync?.flushBroadcast?.();

  if (process.env.NODE_ENV !== 'production') {
    debugLandingLog('jotaiInit done');
  }

  globalJotaiStorageReadyHandler.resolveReady(true);

  if (process.env.NODE_ENV !== 'production') {
    appGlobals.$$allAtoms = allAtoms;
  }

  return atoms;
}

export async function jotaiInit() {
  jotaiInitPromise ??= jotaiInitImpl().catch((error: unknown) => {
    jotaiInitPromise = undefined;
    throw error;
  });
  return jotaiInitPromise;
}
