import { cloneDeep, isEqual, isNil, isPlainObject } from 'lodash';

import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { DEFAULT_VERIFY_STRING } from '@onekeyhq/shared/src/consts/dbConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  clearDesktopIndexedDbStartupFault,
  reportDesktopIndexedDbStartupFault,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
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
  invalidateDesktopUnlockSession,
  onekeyJotaiStorage,
  validateDesktopPasswordRecords,
} from './jotaiStorage';
import {
  getCloudSyncStorageEnvironment,
  getEnvironmentScopedCloudSyncStorageKey,
  initializeCloudSyncStorageEnvironment,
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

  const { default: localDb } = await import('../../dbs/local/localDb');
  if (platformEnv.isDesktop) {
    try {
      // Reading the context starts and awaits the wallet DB open and recovery.
      // Prime the collections the first account selector will read as well.
      const [context] = await Promise.all([
        localDb.getContext(),
        localDb.getAllWallets(),
        localDb.getAllDevices(),
        localDb.getAllIndexedAccounts(),
        localDb.getAllAccounts(),
      ]);
      if (typeof context.verifyString !== 'string' || !context.verifyString) {
        throw new DOMException(
          'Invalid wallet password verification state',
          'InvalidWalletPasswordVerification',
        );
      }
      return context.verifyString !== DEFAULT_VERIFY_STRING;
    } catch (error) {
      reportDesktopIndexedDbStartupFault('OneKeyV5-account', 'read', error);
      throw error;
    }
  }
}

let desktopStartupState:
  | ReturnType<typeof prepareDesktopStartupState>
  | undefined;

async function prepareDesktopStartupState() {
  const walletHasPassword = await initLocalDbForJotaiIfNeeded();
  const storage = await preloadAtomStorageValues(false);
  const passwordKey = buildJotaiStorageKey(EAtomNames.passwordPersistAtom);
  const lockKey = buildJotaiStorageKey(
    EAtomNames.passwordPersistManualLockStateAtom,
  );
  const { password, lock } = validateDesktopPasswordRecords(
    storage.get(passwordKey),
    storage.get(lockKey),
  );
  if (!walletHasPassword && password?.isPasswordSet) {
    throw new DOMException(
      'Wallet and persisted password state do not agree',
      'WalletPasswordStateMismatch',
    );
  }
  const reconciled = Boolean(walletHasPassword && !password?.isPasswordSet);
  const allowSessionUnlock = !reconciled && !lock?.manualLocking;
  if (!allowSessionUnlock) {
    const { default: localDb } = await import('../../dbs/local/localDb');
    await invalidateDesktopUnlockSession(() =>
      localDb.clearHyperLiquidAgentSecretSession(),
    );
  }
  if (reconciled) {
    storage.set(passwordKey, { ...password, isPasswordSet: true });
  }
  return {
    storage,
    allowSessionUnlock,
    appLockDuration: password?.appLockDuration,
  };
}

// Bootstrap and Jotai share this storage snapshot without waiting on each
// other's remaining initialization.
export function getDesktopStartupPasswordState() {
  desktopStartupState ??= prepareDesktopStartupState().catch(
    (error: unknown) => {
      reportDesktopIndexedDbStartupFault('OneKeyGlobalStates', 'read', error);
      throw error;
    },
  );
  return desktopStartupState;
}

function checkAtomNameMatched(key: string, value: string) {
  if (key !== value) {
    throw new OneKeyLocalError(
      `Atom name not matched with key: key=${key} value=${value}`,
    );
  }
}

// Preload all atom storage values from IndexedDB
async function preloadAtomStorageValues(isTravelModeActive: boolean) {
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
    return new Map([
      [passwordKey, passwordState],
      [manualLockKey, manualLockState],
      [settingsKey, settingsState],
      [currencyKey, currencyState],
    ]);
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
      return storageMap;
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
  return storageMap;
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
    if (!platformEnv.isDesktop) await initLocalDbForJotaiIfNeeded();
    // Complete native storage migration before preloading any state.
    await migrateToMMKVIfNeeded();
  }

  // The existing interrupted-reset UI mounts inside GlobalJotaiReady.
  // Do not open the wallet while that decision is pending.
  const checkDesktopWallet =
    platformEnv.isDesktop &&
    !isTravelModeActive &&
    !(await (
      await import('../../services/appResetState')
    ).readAppResetMarker());
  const [allAtoms, preloadedStorage] = await Promise.all([
    import('./atoms'),
    checkDesktopWallet
      ? getDesktopStartupPasswordState().then(({ storage }) => storage)
      : preloadAtomStorageValues(isTravelModeActive),
  ]);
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
      if (
        isTravelModeActive &&
        storageKey !== buildJotaiStorageKey(EAtomNames.passwordPersistAtom) &&
        storageKey !==
          buildJotaiStorageKey(EAtomNames.passwordPersistManualLockStateAtom) &&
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

  clearDesktopIndexedDbStartupFault();
  globalJotaiStorageReadyHandler.resolveReady(true);

  if (process.env.NODE_ENV !== 'production') {
    appGlobals.$$allAtoms = allAtoms;
  }

  return atoms;
}

export async function jotaiInit() {
  jotaiInitPromise ??= jotaiInitImpl().catch((error: unknown) => {
    // Keep a failed snapshot shared with bootstrap until this attempt ends.
    desktopStartupState = undefined;
    jotaiInitPromise = undefined;
    if (platformEnv.isDesktop) {
      reportDesktopIndexedDbStartupFault('OneKeyGlobalStates', 'read', error);
    }
    throw error;
  });
  return jotaiInitPromise;
}
