import type { IDialogShowProps } from '@onekeyhq/components/src/composite/Dialog/type';
import type { IPbkdf2KdfParams } from '@onekeyhq/shared/src/appCrypto/modules/pbkdf2';
import { ELockDuration } from '@onekeyhq/shared/src/consts/appAutoLockConsts';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { isNeverLockDuration } from '@onekeyhq/shared/src/utils/passwordUtils';
import {
  EPasswordMode,
  EPasswordVerifyStatus,
} from '@onekeyhq/shared/types/password';
import type { EPasswordPromptType } from '@onekeyhq/shared/types/password';

import { runtimePersistenceAdapter } from '../../../runtime/RuntimeEnvironmentAdapter';
import { EAtomNames } from '../atomNames';
import { globalAtom, globalAtomComputed } from '../utils';

import { v4migrationAtom } from './v4migration';

export type IPasswordAtom = {
  unLock: boolean;
  // Is the application not locked manually by the user
  passwordVerifyStatus: {
    value: EPasswordVerifyStatus;
    message?: string;
  };
};
export const { target: passwordAtom, use: usePasswordAtom } =
  globalAtom<IPasswordAtom>({
    persist: false,
    name: EAtomNames.passwordAtom,
    initialValue: {
      unLock: false,
      passwordVerifyStatus: { value: EPasswordVerifyStatus.DEFAULT },
    },
  });

export type IHyperLiquidAgentPasswordStatusAtom = {
  isPasswordSet: boolean;
  requiresPasswordSetupOrVerify: boolean;
};
export const {
  target: hyperLiquidAgentPasswordStatusAtom,
  use: useHyperLiquidAgentPasswordStatusAtom,
} = globalAtom<IHyperLiquidAgentPasswordStatusAtom>({
  persist: false,
  name: EAtomNames.hyperLiquidAgentPasswordStatusAtom,
  initialValue: {
    isPasswordSet: false,
    requiresPasswordSetupOrVerify:
      !platformEnv.isNative && !platformEnv.isWebDappMode,
  },
});

// this atom is used to trigger password prompt not add other state
export type IPasswordPromptPromiseTriggerAtom = {
  passwordPromptPromiseTriggerData:
    | {
        idNumber: number;
        type: EPasswordPromptType;
        dialogProps?: IDialogShowProps;
        enforcePasswordErrorProtection?: boolean;
        manualPasswordOnly?: boolean;
        skipPostVerifyBackgroundTasks?: boolean;
        kdfParams?: IPbkdf2KdfParams;
      }
    | undefined;
};
export const {
  target: passwordPromptPromiseTriggerAtom,
  use: usePasswordPromptPromiseTriggerAtom,
} = globalAtom<IPasswordPromptPromiseTriggerAtom>({
  persist: false,
  name: EAtomNames.passwordPromptPromiseTriggerAtom,
  initialValue: {
    passwordPromptPromiseTriggerData: undefined,
  },
});

export type IPasswordPersistAtom = {
  isPasswordSet: boolean;
  webAuthCredentialId: string;
  appLockDuration: number; // ELockDuration
  isAppLockDurationConfigured?: boolean;
  enableSystemIdleLock: boolean;
  passwordMode: EPasswordMode;
  isPasscodeModeFixed?: boolean;
  enablePasswordErrorProtection: boolean;
  passwordErrorAttempts: number;
  passwordErrorProtectionTime: number;
};
export const passwordAtomInitialValue: IPasswordPersistAtom = {
  isPasswordSet: false,
  webAuthCredentialId: '',
  appLockDuration: Number(ELockDuration.Never),
  enableSystemIdleLock: true,
  passwordMode: EPasswordMode.PASSWORD,
  isPasscodeModeFixed: undefined,
  enablePasswordErrorProtection: false,
  passwordErrorAttempts: 0,
  passwordErrorProtectionTime: 0,
};
export const { target: passwordPersistAtom, use: usePasswordPersistAtom } =
  globalAtom<IPasswordPersistAtom>({
    persist: true,
    name: EAtomNames.passwordPersistAtom,
    initialValue: passwordAtomInitialValue,
  });

export type IPasswordPersistManualLockStateAtom = {
  manualLocking: boolean;
};
export const {
  target: passwordPersistManualLockStateAtom,
  use: usePasswordPersistManualLockStateAtom,
} = globalAtom<IPasswordPersistManualLockStateAtom>({
  persist: true,
  name: EAtomNames.passwordPersistManualLockStateAtom,
  initialValue: {
    manualLocking: false,
  },
});

export const { target: passwordModeAtom, use: usePasswordModeAtom } =
  globalAtomComputed<EPasswordMode>((get) => {
    const { passwordMode, isPasswordSet } = get(passwordPersistAtom.atom());
    if (platformEnv.isNative && !isPasswordSet) {
      return EPasswordMode.PASSCODE;
    }
    return passwordMode;
  });

// Nothing here is awaited, so declaring the read `async` only made the value a
// pending promise on every passwordPersistAtom write, suspending every reader
// for a tick. Keep it synchronous.
export const { target: systemIdleLockSupport, use: useSystemIdleLockSupport } =
  globalAtomComputed<boolean | undefined>((get) => {
    if (runtimePersistenceAdapter.isUnavailable()) {
      return false;
    }
    const platformSupport = platformEnv.isExtension || platformEnv.isDesktop;
    const { appLockDuration } = get(passwordPersistAtom.atom());
    return (
      platformSupport &&
      !isNeverLockDuration(appLockDuration) &&
      appLockDuration !== Number(ELockDuration.Always)
    );
  });

export const { target: desktopBackupRestorePendingAtom } = globalAtom<boolean>({
  persist: false,
  name: EAtomNames.desktopBackupRestorePendingAtom,
  initialValue: false,
});

export const { target: appIsLocked, use: useAppIsLockedAtom } =
  globalAtomComputed<boolean>((get) => {
    if (platformEnv.isDesktop && get(desktopBackupRestorePendingAtom.atom())) {
      return true;
    }
    const { isMigrationModalOpen, isProcessing } = get(v4migrationAtom.atom());
    if (
      travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
        'travel-mode' ||
      isMigrationModalOpen ||
      isProcessing
    ) {
      return false;
    }
    const { isPasswordSet, appLockDuration } = get(passwordPersistAtom.atom());
    const { manualLocking } = get(passwordPersistManualLockStateAtom.atom());
    if (isPasswordSet) {
      if (manualLocking) {
        return true;
      }

      const isNeverLock = isNeverLockDuration(appLockDuration);
      const { unLock } = get(passwordAtom.atom());

      if (isNeverLock) {
        // Native secure storage preserves the existing Never semantics across
        // cold starts. Browser-class targets treat Never as session-only.
        return platformEnv.isNative ? false : !unLock;
      }

      let usedUnlock = unLock;
      if (isMigrationModalOpen) {
        usedUnlock = true;
      }

      return !usedUnlock;
    }
    return false;
  });
