/**
 * The UI runtime's own read of the Jotai store.
 *
 * What matters here is when it refuses: hydrating from a file that is not yet
 * the truth would show the user stale or masked state for as long as the
 * background runtime takes to correct it.
 */
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { MMKV_MIGRATION_COMPLETE_KEY } from './jotaiStorageConsts';

const JOTAI_MIGRATION_REPORT_KEY = '__mmkv_migration_report_v1__';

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
  const { globalJotaiStorageReadyHandler } = await import('./jotaiStorage');
  return Object.assign(hydrateJotaiFromNativeStorage, {
    readyHandler: globalJotaiStorageReadyHandler,
  });
}

describe('hydrateJotaiFromNativeStorage', () => {
  beforeEach(() => {
    jest.resetModules();
    storedValues.clear();
    throwingKeys.clear();
    masking = false;
    jotaiInitFromUi.mockClear();
  });

  const seedValidLockControls = () => {
    storedValues.set(
      'g_states_v5:passwordPersistAtom',
      JSON.stringify({ isPasswordSet: false, appLockDuration: 0 }),
    );
    storedValues.set(
      'g_states_v5:passwordPersistManualLockStateAtom',
      JSON.stringify({ manualLocking: false }),
    );
  };

  it('injects the persisted atoms it finds', async () => {
    storedValues.set(MMKV_MIGRATION_COMPLETE_KEY, '1');
    seedValidLockControls();
    storedValues.set(
      'g_states_v5:settingsPersistAtom',
      JSON.stringify({ theme: 'dark' }),
    );
    const hydrate = await loadSubject();

    const result = await hydrate();

    expect(result).toEqual({
      hydrated: true,
      atomCount: 3,
    });
    expect(hydrate.readyHandler.hasVerifiedLockControls).toBe(true);
    expect(jotaiInitFromUi).toHaveBeenCalledWith({
      states: {
        passwordPersistAtom: { isPasswordSet: false, appLockDuration: 0 },
        passwordPersistManualLockStateAtom: { manualLocking: false },
        settingsPersistAtom: { theme: 'dark' },
      },
      useSnapshotInjection: true,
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
    seedValidLockControls();
    storedValues.set('g_states_v5:settingsPersistAtom', '{not json');
    storedValues.set('g_states_v5:currencyPersistAtom', JSON.stringify('usd'));
    const hydrate = await loadSubject();

    expect(await hydrate()).toEqual({
      hydrated: true,
      atomCount: 3,
    });
    expect(jotaiInitFromUi).toHaveBeenCalledWith({
      states: {
        passwordPersistAtom: { isPasswordSet: false, appLockDuration: 0 },
        passwordPersistManualLockStateAtom: { manualLocking: false },
        currencyPersistAtom: 'usd',
      },
      useSnapshotInjection: true,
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
      'passwordPersistAtom missing finite appLockDuration',
      () =>
        storedValues.set(
          'g_states_v5:passwordPersistAtom',
          JSON.stringify({ isPasswordSet: true }),
        ),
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
      'passwordPersistManualLockStateAtom with non-boolean truthy manualLocking',
      () =>
        storedValues.set(
          'g_states_v5:passwordPersistManualLockStateAtom',
          JSON.stringify({ manualLocking: 1 }),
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
      'degraded migration report with failed enumeration',
      () =>
        storedValues.set(
          JOTAI_MIGRATION_REPORT_KEY,
          JSON.stringify({
            status: 'degraded',
            enumerationStatus: 'failed',
            failures: [],
          }),
        ),
    ],
    [
      'degraded migration report with a failed lock-control key',
      () =>
        storedValues.set(
          JOTAI_MIGRATION_REPORT_KEY,
          JSON.stringify({
            status: 'degraded',
            enumerationStatus: 'complete',
            failures: [{ key: 'g_states_v5:passwordPersistAtom' }],
          }),
        ),
    ],
    [
      'unreadable migration report',
      () => storedValues.set(JOTAI_MIGRATION_REPORT_KEY, '{broken'),
    ],
  ])(
    'refuses fast hydration on %s so startup awaits background reconciliation',
    async (_label, configureFailure) => {
      storedValues.set(MMKV_MIGRATION_COMPLETE_KEY, '1');
      storedValues.set(
        'g_states_v5:settingsPersistAtom',
        JSON.stringify({ theme: 'dark' }),
      );
      configureFailure();
      const hydrate = await loadSubject();

      expect(await hydrate()).toEqual({
        hydrated: false,
        atomCount: 0,
        reason: 'store-unavailable',
      });
      expect(jotaiInitFromUi).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      'complete migration report',
      { status: 'complete', enumerationStatus: 'complete', failures: [] },
    ],
    [
      'degraded migration report affecting only unrelated keys',
      {
        status: 'degraded',
        enumerationStatus: 'complete',
        failures: [{ key: 'g_states_v5:settingsPersistAtom' }],
      },
    ],
  ])('hydrates on %s when lock records are valid', async (_label, report) => {
    storedValues.set(MMKV_MIGRATION_COMPLETE_KEY, '1');
    storedValues.set(JOTAI_MIGRATION_REPORT_KEY, JSON.stringify(report));
    storedValues.set(
      'g_states_v5:passwordPersistAtom',
      JSON.stringify({ isPasswordSet: false, appLockDuration: 0 }),
    );
    storedValues.set(
      'g_states_v5:passwordPersistManualLockStateAtom',
      JSON.stringify({ manualLocking: false }),
    );
    const hydrate = await loadSubject();

    expect(await hydrate()).toEqual({
      hydrated: true,
      atomCount: 2,
    });
    expect(hydrate.readyHandler.hasVerifiedLockControls).toBe(true);
  });

  it.each([
    ['both lock control keys are missing', () => undefined],
    [
      'only passwordPersistAtom is present',
      () =>
        storedValues.set(
          'g_states_v5:passwordPersistAtom',
          JSON.stringify({ isPasswordSet: false, appLockDuration: 0 }),
        ),
    ],
    [
      'only passwordPersistManualLockStateAtom is present',
      () =>
        storedValues.set(
          'g_states_v5:passwordPersistManualLockStateAtom',
          JSON.stringify({ manualLocking: false }),
        ),
    ],
  ])(
    'refuses fast hydration when %s so AppStateLockContainer waits for background',
    async (_label, configureLockKeys) => {
      storedValues.set(MMKV_MIGRATION_COMPLETE_KEY, '1');
      storedValues.set(
        'g_states_v5:settingsPersistAtom',
        JSON.stringify({ theme: 'dark' }),
      );
      configureLockKeys();
      const hydrate = await loadSubject();

      expect(await hydrate()).toEqual({
        hydrated: false,
        atomCount: 0,
        reason: 'store-unavailable',
      });
      expect(hydrate.readyHandler.hasVerifiedLockControls).toBe(false);
      expect(jotaiInitFromUi).not.toHaveBeenCalled();
    },
  );
});
