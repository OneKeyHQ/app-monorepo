import { useEffect, useState } from 'react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

type IRecoveryPhraseProtectedDialogType =
  | 'recoveryPhrase'
  | 'sensitiveInformation';

type IUseRecoveryPhraseProtectedOptions = {
  dialogType?: IRecoveryPhraseProtectedDialogType;
  enabled?: boolean;
};

export type ICaptureProtectionStatus =
  | 'idle'
  | 'pending'
  | 'active'
  | 'failed'
  | 'unsupported';

export type IUseRecoveryPhraseProtectedResult = {
  status: ICaptureProtectionStatus;
};

// Consumers nest (e.g. PhaseInputArea mounts inside pages that also call this
// hook), so a plain mount/unmount toggle would drop protection while a nested
// consumer is still on screen. Ref-count instead.
let activeConsumerCount = 0;
let protectionStatus: ICaptureProtectionStatus = 'idle';
let protectionGeneration = 0;
const statusListeners = new Set<(status: ICaptureProtectionStatus) => void>();

const setProtectionStatus = (next: ICaptureProtectionStatus) => {
  if (protectionStatus === next) {
    return;
  }
  protectionStatus = next;
  statusListeners.forEach((listener) => listener(next));
};

const activateContentProtection = () => {
  protectionGeneration += 1;
  const gen = protectionGeneration;
  // Electron's BrowserWindow.setContentProtection is a documented no-op on Linux.
  if (platformEnv.isDesktopLinux) {
    setProtectionStatus('unsupported');
    return;
  }
  const setContentProtection =
    globalThis.desktopApiProxy?.security?.setContentProtection;
  if (typeof setContentProtection !== 'function') {
    setProtectionStatus('failed');
    return;
  }
  setProtectionStatus('pending');
  void Promise.resolve(setContentProtection(true)).then(
    () => {
      if (protectionGeneration === gen && activeConsumerCount > 0) {
        setProtectionStatus('active');
      }
    },
    () => {
      if (protectionGeneration === gen && activeConsumerCount > 0) {
        setProtectionStatus('failed');
      }
    },
  );
};

const deactivateContentProtection = () => {
  protectionGeneration += 1;
  setProtectionStatus('idle');
  if (platformEnv.isDesktopLinux) {
    return;
  }
  const setContentProtection =
    globalThis.desktopApiProxy?.security?.setContentProtection;
  if (typeof setContentProtection === 'function') {
    void Promise.resolve(setContentProtection(false)).catch(() => undefined);
  }
};

export const useRecoveryPhraseProtected = (
  options?: IUseRecoveryPhraseProtectedOptions,
): IUseRecoveryPhraseProtectedResult => {
  const enabled = options?.enabled ?? true;
  const [status, setStatus] = useState<ICaptureProtectionStatus>(() => {
    if (!enabled) {
      return 'idle';
    }
    if (platformEnv.isDesktopLinux) {
      return 'unsupported';
    }
    return activeConsumerCount > 0 ? protectionStatus : 'pending';
  });

  useEffect(() => {
    if (!enabled) {
      setStatus('idle');
      return;
    }
    if (platformEnv.isDesktopLinux) {
      setStatus('unsupported');
      return;
    }
    statusListeners.add(setStatus);
    activeConsumerCount += 1;
    if (activeConsumerCount === 1) {
      activateContentProtection();
    }
    setStatus(protectionStatus);
    return () => {
      statusListeners.delete(setStatus);
      activeConsumerCount -= 1;
      if (activeConsumerCount === 0) {
        deactivateContentProtection();
      }
    };
  }, [enabled]);

  // Synchronously report 'pending' on the first render when `enabled` flips
  // false -> true (before useEffect fires) so sensitive views never mount
  // unprotected during the transition frame.
  let effectiveStatus: ICaptureProtectionStatus;
  if (!enabled) {
    effectiveStatus = 'idle';
  } else if (platformEnv.isDesktopLinux) {
    effectiveStatus = 'unsupported';
  } else if (status === 'idle') {
    effectiveStatus = 'pending';
  } else {
    effectiveStatus = status;
  }

  return { status: effectiveStatus };
};
