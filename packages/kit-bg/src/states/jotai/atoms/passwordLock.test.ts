import { ELockDuration } from '@onekeyhq/shared/src/consts/appAutoLockConsts';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  RuntimeEnvironment,
  getTravelModeRuntimeProfile,
  travelModeManager,
} from '@onekeyhq/shared/src/travelMode';

import { runtimePersistenceAdapter } from '../../../runtime/RuntimeEnvironmentAdapter';
import {
  onekeyJotaiStorage,
  publishDesktopRestoredPasswordState,
} from '../jotaiStorage';
import { jotaiDefaultStore } from '../utils/jotaiDefaultStore';

import {
  appIsLocked,
  desktopBackupRestorePendingAtom,
  passwordAtom,
  passwordAtomInitialValue,
  passwordPersistAtom,
  passwordPersistManualLockStateAtom,
} from './passwordLock';
import { v4migrationAtom } from './v4migration';

describe('app lock session semantics', () => {
  beforeEach(() => {
    jotaiDefaultStore.set(passwordPersistAtom.atom(), {
      ...passwordAtomInitialValue,
      appLockDuration: Number(ELockDuration.Never),
      isPasswordSet: true,
    });
    const passwordState = jotaiDefaultStore.get(passwordAtom.atom());
    jotaiDefaultStore.set(passwordAtom.atom(), {
      ...passwordState,
      unLock: false,
    });
    jotaiDefaultStore.set(passwordPersistManualLockStateAtom.atom(), {
      manualLocking: false,
    });
    const migrationState = jotaiDefaultStore.get(v4migrationAtom.atom());
    jotaiDefaultStore.set(v4migrationAtom.atom(), {
      ...migrationState,
      isMigrationModalOpen: false,
      isProcessing: false,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps desktop locked during a pending restore with stale password and unlock state', () => {
    jest.replaceProperty(platformEnv, 'isDesktop', true);
    jotaiDefaultStore.set(passwordPersistAtom.atom(), {
      ...passwordAtomInitialValue,
      isPasswordSet: false,
    });
    jotaiDefaultStore.set(passwordAtom.atom(), (state) => ({
      ...state,
      unLock: true,
    }));
    jotaiDefaultStore.set(desktopBackupRestorePendingAtom.atom(), true);
    try {
      expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(true);
    } finally {
      jotaiDefaultStore.set(desktopBackupRestorePendingAtom.atom(), false);
    }
    expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(false);
  });

  it('publishes the committed password flag without rewriting persisted lock controls', async () => {
    const current = {
      ...passwordAtomInitialValue,
      isPasswordSet: false,
      passwordErrorAttempts: 2,
    };
    jotaiDefaultStore.set(passwordPersistAtom.atom(), current);
    jotaiDefaultStore.set(passwordPersistManualLockStateAtom.atom(), {
      manualLocking: true,
    });
    const persist = jest.spyOn(onekeyJotaiStorage, 'setItem');
    await publishDesktopRestoredPasswordState(true);
    expect(jotaiDefaultStore.get(passwordPersistAtom.atom())).toEqual({
      ...current,
      isPasswordSet: true,
    });
    expect(
      jotaiDefaultStore.get(passwordPersistManualLockStateAtom.atom()),
    ).toEqual({
      manualLocking: true,
    });
    expect(persist).not.toHaveBeenCalled();
  });

  it('requires a fresh unlock on browser-class cold start', () => {
    expect(platformEnv.isNative).toBe(false);
    expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(true);

    jotaiDefaultStore.set(passwordAtom.atom(), (value) => ({
      ...value,
      unLock: true,
    }));
    expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(false);
  });

  it('keeps manual lock authoritative during an unlocked session', () => {
    jotaiDefaultStore.set(passwordAtom.atom(), (value) => ({
      ...value,
      unLock: true,
    }));
    jotaiDefaultStore.set(passwordPersistManualLockStateAtom.atom(), {
      manualLocking: true,
    });
    expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(true);
  });

  it('keeps manual lock authoritative while business persistence is masked', () => {
    jest
      .spyOn(runtimePersistenceAdapter, 'isUnavailable')
      .mockReturnValue(true);
    jotaiDefaultStore.set(passwordPersistManualLockStateAtom.atom(), {
      manualLocking: true,
    });

    expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(true);
  });

  it('keeps configured auto-lock state active while business persistence is masked', () => {
    jest
      .spyOn(runtimePersistenceAdapter, 'isUnavailable')
      .mockReturnValue(true);
    jotaiDefaultStore.set(passwordPersistAtom.atom(), (value) => ({
      ...value,
      appLockDuration: 15,
    }));

    expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(true);

    jotaiDefaultStore.set(passwordAtom.atom(), (value) => ({
      ...value,
      unLock: true,
    }));
    expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(false);
  });

  it.each(Object.values(ELockDuration))(
    'keeps Travel Mode accessible with lock duration %s and preserves lock controls',
    (duration) => {
      jest
        .spyOn(travelModeManager, 'getRuntimeEnvironmentSync')
        .mockReturnValue(
          RuntimeEnvironment.create(getTravelModeRuntimeProfile(true)),
        );
      const passwordSettings = {
        ...passwordAtomInitialValue,
        appLockDuration: Number(duration),
        isPasswordSet: true,
      };
      jotaiDefaultStore.set(passwordPersistAtom.atom(), passwordSettings);

      expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(false);

      jotaiDefaultStore.set(passwordPersistManualLockStateAtom.atom(), {
        manualLocking: true,
      });

      expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(false);
      expect(jotaiDefaultStore.get(passwordPersistAtom.atom())).toEqual(
        passwordSettings,
      );
      expect(
        jotaiDefaultStore.get(passwordPersistManualLockStateAtom.atom()),
      ).toEqual({ manualLocking: true });
      expect(jotaiDefaultStore.get(passwordAtom.atom()).unLock).toBe(false);
    },
  );
});
