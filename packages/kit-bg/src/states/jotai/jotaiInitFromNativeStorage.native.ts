/* cspell:ignore IMMKV */
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IMMKVInstance } from '@onekeyhq/shared/src/storage/instance/createMMKVSyncStorage';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';

import { EAtomNames } from './atomNames';
import { jotaiInitFromUi } from './jotaiInitFromUi';
import { buildJotaiStorageKey } from './jotaiStorage';
import {
  MANUAL_LOCK_CONTROL_STORAGE_KEY,
  MMKV_MIGRATION_COMPLETE_KEY,
  PASSWORD_CONTROL_STORAGE_KEY,
  getCloudSyncStorageEnvironment,
  getEnvironmentScopedCloudSyncStorageKey,
} from './jotaiStorageConsts';

import type { IJotaiNativeStorageHydration } from './jotaiInitFromNativeStorageTypes';

const JOTAI_MIGRATION_REPORT_KEY = '__mmkv_migration_report_v1__';

const LOCK_CONTROL_KEYS = new Set([
  PASSWORD_CONTROL_STORAGE_KEY,
  MANUAL_LOCK_CONTROL_STORAGE_KEY,
]);

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidLockControlValue(name: EAtomNames, value: unknown): boolean {
  if (!isJsonRecord(value)) return false;
  return name === EAtomNames.passwordPersistAtom
    ? typeof value.isPasswordSet === 'boolean' &&
        typeof value.appLockDuration === 'number' &&
        Number.isFinite(value.appLockDuration)
    : typeof value.manualLocking === 'boolean';
}

function hasInconclusiveLockMigration(report: unknown): boolean {
  if (!isJsonRecord(report)) return true;
  if (report.status === 'complete') return false;
  if (
    report.enumerationStatus !== 'complete' ||
    !Array.isArray(report.failures)
  )
    return true;
  return report.failures.some(
    (entry) => !isJsonRecord(entry) || LOCK_CONTROL_KEYS.has(String(entry.key)),
  );
}

/**
 * Hydrate the UI runtime's Jotai store from the persisted states directly.
 *
 * The background runtime owns these atoms and is still the only writer, but
 * what it would send back at startup is a copy of a file this runtime can
 * read itself. Reading it here takes the background runtime's boot — the
 * single largest item on the cold-start path — out from in front of the first
 * frame; the RPC hydration still runs afterwards and remains canonical.
 *
 * Values land through the same snapshot injection the RPC path uses, so an
 * atom picks its value up when it is first created and nothing is set twice.
 *
 * The fast path steps aside rather than guessing whenever it cannot be sure
 * the file is the truth: Travel Mode (where what may be read is bg's
 * decision), a store that has not finished migrating off AsyncStorage, or a
 * store that holds nothing yet.
 */
export async function hydrateJotaiFromNativeStorage(): Promise<IJotaiNativeStorageHydration> {
  if (!platformEnv.isNativeMainThread) {
    return { hydrated: false, atomCount: 0, reason: 'not-main-runtime' };
  }
  if (travelModeManager.isMaskingDataSync()) {
    return { hydrated: false, atomCount: 0, reason: 'travel-mode' };
  }

  let mmkv: IMMKVInstance | undefined;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mmkv =
      require('@onekeyhq/shared/src/storage/instance/jotaiMMKVStorageInstance')
        .default as IMMKVInstance;
  } catch {
    mmkv = undefined;
  }
  if (!mmkv) {
    return { hydrated: false, atomCount: 0, reason: 'store-unavailable' };
  }

  // The same marker bg's storage checks before it trusts the file. Without it
  // the values still live in AsyncStorage, which only bg can read.
  try {
    if (mmkv.getString(MMKV_MIGRATION_COMPLETE_KEY) !== '1') {
      return { hydrated: false, atomCount: 0, reason: 'not-migrated' };
    }
    const rawReport = mmkv.getString(JOTAI_MIGRATION_REPORT_KEY);
    if (
      rawReport !== undefined &&
      hasInconclusiveLockMigration(JSON.parse(rawReport))
    ) {
      return { hydrated: false, atomCount: 0, reason: 'store-unavailable' };
    }
  } catch {
    return { hydrated: false, atomCount: 0, reason: 'store-unavailable' };
  }

  let cloudSyncEnvironment: 'prod' | 'test' | undefined;
  try {
    const dev = mmkv.getString(
      buildJotaiStorageKey(EAtomNames.devSettingsPersistAtom),
    );
    cloudSyncEnvironment = getCloudSyncStorageEnvironment(
      dev
        ? (JSON.parse(dev) as Parameters<
            typeof getCloudSyncStorageEnvironment
          >[0])
        : undefined,
      !!platformEnv.isDev || !!platformEnv.isE2E,
    );
  } catch {
    // The background startup snapshot will provide the authoritative state.
  }
  const states: Partial<Record<EAtomNames, unknown>> = {};
  let atomCount = 0;
  for (const name of Object.values(EAtomNames)) {
    const isLockControlAtom =
      name === EAtomNames.passwordPersistAtom ||
      name === EAtomNames.passwordPersistManualLockStateAtom;
    try {
      const key = buildJotaiStorageKey(name);
      if (
        name !== EAtomNames.primeCloudSyncPersistAtom ||
        cloudSyncEnvironment
      ) {
        const raw = mmkv.getString(
          name === EAtomNames.primeCloudSyncPersistAtom
            ? getEnvironmentScopedCloudSyncStorageKey(key, cloudSyncEnvironment)
            : key,
        );
        if (raw !== undefined) {
          const parsed: unknown = JSON.parse(raw);
          if (isLockControlAtom && !isValidLockControlValue(name, parsed)) {
            return {
              hydrated: false,
              atomCount: 0,
              reason: 'store-unavailable',
            };
          }
          // An atom left with its hardcoded default is exactly what an absent key
          // means, so a null payload is skipped rather than injected.
          if (parsed !== null) {
            states[name] = parsed;
            atomCount += 1;
          }
        }
      }
    } catch {
      if (isLockControlAtom) {
        return { hydrated: false, atomCount: 0, reason: 'store-unavailable' };
      }
      // A single unreadable non-lock atom is a miss, not a failed startup.
    }
  }
  if (atomCount === 0) {
    return { hydrated: false, atomCount: 0, reason: 'empty' };
  }

  await jotaiInitFromUi({ states, useSnapshotInjection: true });
  return { hydrated: true, atomCount };
}
