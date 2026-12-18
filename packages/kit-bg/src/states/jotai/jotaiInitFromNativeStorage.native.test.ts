/**
 * The UI runtime's own read of the Jotai store.
 *
 * What matters here is when it refuses: hydrating from a file that is not yet
 * the truth would show the user stale or masked state for as long as the
 * background runtime takes to correct it.
 */
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  JOTAI_MIGRATION_REPORT_KEY,
  MMKV_MIGRATION_COMPLETE_KEY,
} from './jotaiStorageConsts';

const storedValues = new Map<string, string>();
const throwingKeys = new Set<string>();
let masking = false;
const jotaiInitFromUi = jest.fn(() => Promise.resolve());

jest.mock(
  '@onekeyhq/shared/src/storage/instance/jotaiMMKVStorageInstance',
  () => ({
    __esModule: true,
    default: {
      getString: (key: string) => {
        if (throwingKeys.has(key)) {
          throw new OneKeyLocalError(`read error for ${key}`);
        }
        return storedValues.get(key);
      },
      getNumber: () => undefined,
      getBoolean: () => undefined,
      set: (key: string, value: string) => storedValues.set(key, String(value)),
      remove: (key: string) => storedValues.delete(key),
      clearAll: () => storedValues.clear(),
      getAllKeys: () => [...storedValues.keys()],
    },
  }),
);
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    isMaskingDataSync: () => masking,
    // Importing the real `buildJotaiStorageKey` pulls app storage in behind
    // it, and that reads a setting while it loads.
    getRuntimeEnvironmentSync: () => ({
      persistence: {
        runSync: <T>({ operation }: { operation: () => T }) => operation(),
      },
    }),
  },
}));
jest.mock('./jotaiInitFromUi', () => ({
  jotaiInitFromUi: (...args: unknown[]) => jotaiInitFromUi(...(args as [])),
}));

async function loadSubject() {
  const platform = (await import('@onekeyhq/shared/src/platformEnv')).default;
  platform.isNativeMainThread = true;
  platform.isNativeBackgroundThread = false;
  const { hydrateJotaiFromNativeStorage } =
    await import('./jotaiInitFromNativeStorage.native');
  return hydrateJotaiFromNativeStorage;
}

describe('hydrateJotaiFromNativeStorage', () => {
  beforeEach(() => {
    jest.resetModules();
    storedValues.clear();
    throwingKeys.clear();
    masking = false;
    jotaiInitFromUi.mockClear();
  });

  it('injects the persisted atoms it finds', async () => {
    storedValues.set(MMKV_MIGRATION_COMPLETE_KEY, '1');
    storedValues.set(
      'g_states_v5:settingsPersistAtom',
      JSON.stringify({ theme: 'dark' }),
    );
    const hydrate = await loadSubject();

    const result = await hydrate();

    expect(result).toEqual({
      hydrated: true,
      atomCount: 1,
      lockStateHydrated: true,
    });
    expect(jotaiInitFromUi).toHaveBeenCalledWith({
      states: { settingsPersistAtom: { theme: 'dark' } },
      useSnapshotInjection: true,
      lockStateHydrated: true,
    });
  });

  it('refuses a store that has not finished migrating off AsyncStorage', async () => {
    storedValues.set(
      'g_states_v5:settingsPersistAtom',
      JSON.stringify({ theme: 'dark' }),
    );
    const hydrate = await loadSubject();

    // The values are there, but bg has not published them yet.
    expect(await hydrate()).toEqual({
      hydrated: false,
      atomCount: 0,
      reason: 'not-migrated',
    });
    expect(jotaiInitFromUi).not.toHaveBeenCalled();
  });

  it('refuses while Travel Mode is masking, where bg decides what may be read', async () => {
    storedValues.set(MMKV_MIGRATION_COMPLETE_KEY, '1');
    storedValues.set(
      'g_states_v5:settingsPersistAtom',
      JSON.stringify({ theme: 'dark' }),
    );
    masking = true;
    const hydrate = await loadSubject();

    expect(await hydrate()).toEqual({
      hydrated: false,
      atomCount: 0,
      reason: 'travel-mode',
    });
    expect(jotaiInitFromUi).not.toHaveBeenCalled();
  });

  it('reports an empty store rather than injecting nothing', async () => {
    storedValues.set(MMKV_MIGRATION_COMPLETE_KEY, '1');
    const hydrate = await loadSubject();

    expect(await hydrate()).toEqual({
      hydrated: false,
      atomCount: 0,
      reason: 'empty',
    });
    expect(jotaiInitFromUi).not.toHaveBeenCalled();
  });

  it('skips the atoms it cannot parse and keeps the rest', async () => {
    storedValues.set(MMKV_MIGRATION_COMPLETE_KEY, '1');
    storedValues.set('g_states_v5:settingsPersistAtom', '{not json');
    storedValues.set('g_states_v5:currencyPersistAtom', JSON.stringify('usd'));
    const hydrate = await loadSubject();

    expect(await hydrate()).toEqual({
      hydrated: true,
      atomCount: 1,
      lockStateHydrated: true,
    });
    expect(jotaiInitFromUi).toHaveBeenCalledWith({
      states: { currencyPersistAtom: 'usd' },
      useSnapshotInjection: true,
      lockStateHydrated: true,
    });
  });

  it.each([
    [
      'corrupt passwordPersistAtom JSON',
      () => storedValues.set('g_states_v5:passwordPersistAtom', '{broken'),
    ],
    [
      'corrupt passwordPersistManualLockStateAtom JSON',
      () =>
        storedValues.set(
          'g_states_v5:passwordPersistManualLockStateAtom',
          '{broken',
        ),
    ],
    [
      'null passwordPersistAtom payload',
      () => storedValues.set('g_states_v5:passwordPersistAtom', 'null'),
    ],
    [
      'passwordPersistAtom missing boolean isPasswordSet',
      () => storedValues.set('g_states_v5:passwordPersistAtom', '{}'),
    ],
    [
      'passwordPersistManualLockStateAtom missing boolean manualLocking',
      () =>
        storedValues.set(
          'g_states_v5:passwordPersistManualLockStateAtom',
          '{}',
        ),
    ],
    [
      'read error on passwordPersistAtom',
      () => throwingKeys.add('g_states_v5:passwordPersistAtom'),
    ],
    [
      'read error on passwordPersistManualLockStateAtom',
      () => throwingKeys.add('g_states_v5:passwordPersistManualLockStateAtom'),
    ],
    [
      'degraded migration report with missing lock records',
      () =>
        storedValues.set(
          JOTAI_MIGRATION_REPORT_KEY,
          JSON.stringify({ status: 'degraded', failures: [] }),
        ),
    ],
    [
      'unreadable migration report with missing lock records',
      () => storedValues.set(JOTAI_MIGRATION_REPORT_KEY, '{broken'),
    ],
  ])(
    'marks lockStateHydrated false on %s',
    async (_label, configureFailure) => {
      storedValues.set(MMKV_MIGRATION_COMPLETE_KEY, '1');
      storedValues.set(
        'g_states_v5:settingsPersistAtom',
        JSON.stringify({ theme: 'dark' }),
      );
      configureFailure();
      const hydrate = await loadSubject();

      expect(await hydrate()).toEqual({
        hydrated: true,
        atomCount: 1,
        lockStateHydrated: false,
      });
      expect(jotaiInitFromUi).toHaveBeenCalledWith({
        states: { settingsPersistAtom: { theme: 'dark' } },
        useSnapshotInjection: true,
        lockStateHydrated: false,
      });
    },
  );

  it('keeps lockStateHydrated true when migration is degraded but both lock records are present and valid', async () => {
    storedValues.set(MMKV_MIGRATION_COMPLETE_KEY, '1');
    storedValues.set(
      JOTAI_MIGRATION_REPORT_KEY,
      JSON.stringify({ status: 'degraded', failures: [] }),
    );
    storedValues.set(
      'g_states_v5:passwordPersistAtom',
      JSON.stringify({ isPasswordSet: false }),
    );
    storedValues.set(
      'g_states_v5:passwordPersistManualLockStateAtom',
      JSON.stringify({ manualLocking: false }),
    );
    const hydrate = await loadSubject();

    expect(await hydrate()).toEqual({
      hydrated: true,
      atomCount: 2,
      lockStateHydrated: true,
    });
  });
});
