import type {
  IDesktopBootAttempt,
  IDesktopStoreUpdateBundleData,
} from '@onekeyhq/shared/types/desktop';

export const DESKTOP_BOOT_FAIL_THRESHOLD = 3;

export type IRecoveryBootSource =
  | { reason: 'boot-threshold' }
  | { reason: 'native-renderer-failure' }
  | {
      reason: 'renderer-crash';
      selectedOta?: Pick<
        IDesktopStoreUpdateBundleData,
        'appVersion' | 'bundleVersion'
      >;
    };

export function prepareRecoveryRetry(
  store: {
    getBootAttempt: () => IDesktopBootAttempt | undefined;
    resetConsecutiveBootFailCount: () => void;
  },
  source: IRecoveryBootSource,
): void {
  if (source.reason === 'renderer-crash' && source.selectedOta) {
    const attempt = store.getBootAttempt();
    if (
      attempt &&
      attempt.appVersion === source.selectedOta.appVersion &&
      attempt.bundleVersion === source.selectedOta.bundleVersion &&
      attempt.count > 0
    ) {
      return;
    }
  }
  store.resetConsecutiveBootFailCount();
}

// A graceful quit before the OTA reaches its health marker must not count as a
// failed boot, but a real renderer crash (or an already open recovery window)
// must be preserved.
export function resetBootFailCountOnGracefulQuit(params: {
  store: {
    getWindowInitializationAttempts: () => number;
    resetWindowInitializationAttempts: () => void;
    getConsecutiveBootFailCount: () => number;
    resetConsecutiveBootFailCount: () => void;
  };
  mainRendererBootFailed: boolean;
}): void {
  const initializationAttempts = params.store.getWindowInitializationAttempts();
  if (initializationAttempts > 0) {
    if (initializationAttempts < DESKTOP_BOOT_FAIL_THRESHOLD) {
      params.store.resetWindowInitializationAttempts();
    }
    return;
  }
  if (
    !params.mainRendererBootFailed &&
    params.store.getConsecutiveBootFailCount() < DESKTOP_BOOT_FAIL_THRESHOLD
  ) {
    params.store.resetConsecutiveBootFailCount();
  }
}
