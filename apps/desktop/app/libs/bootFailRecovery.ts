import type { IDesktopStoreUpdateBundleData } from '@onekeyhq/shared/types/desktop';

export interface IBootFailStore {
  getUpdateBundleData: () => Partial<IDesktopStoreUpdateBundleData> | undefined;
  getConsecutiveBootFailCount: () => number;
  incrementConsecutiveBootFailCount: () => number;
  resetConsecutiveBootFailCount: () => void;
  recordFailedOtaBundle: (appVersion: string, bundleVersion: string) => void;
  revokePendingSwitchForFailedBundle: (
    appVersion: string,
    bundleVersion: string,
  ) => boolean;
  clearUpdateBundleData: () => void;
}

export interface IBootFailLogger {
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
}

export interface IBootFailRecoveryResult<TWindow> {
  bootFailCount: number;
  recoveryWindow?: TWindow;
}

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
  store: Pick<
    IBootFailStore,
    | 'getUpdateBundleData'
    | 'getConsecutiveBootFailCount'
    | 'resetConsecutiveBootFailCount'
  >,
  source: IRecoveryBootSource,
): void {
  if (source.reason === 'renderer-crash' && source.selectedOta) {
    const activeOta = store.getUpdateBundleData();
    // A positive count means this launch has yet to report a healthy boot.
    if (
      activeOta?.appVersion === source.selectedOta.appVersion &&
      activeOta.bundleVersion === source.selectedOta.bundleVersion &&
      store.getConsecutiveBootFailCount() > 0
    ) {
      return;
    }
  }
  // Retrying after a native renderer failure starts a fresh boot streak.
  store.resetConsecutiveBootFailCount();
}

export function getBootFailOtaPointer(
  state:
    | {
        active?: IDesktopStoreUpdateBundleData;
        compatible: boolean;
        hasActive: boolean;
      }
    | undefined,
  appVersion: string,
  isFailedOtaBundle: (bundle: IDesktopStoreUpdateBundleData) => boolean,
) {
  const active = state?.active;
  if (active && isFailedOtaBundle(active)) {
    return { active: undefined, hasOtaPointer: false };
  }
  return {
    active:
      state?.compatible && active?.appVersion === appVersion
        ? active
        : undefined,
    hasOtaPointer: state?.hasActive,
  };
}

// Roll an OTA bundle back once it has failed to boot three times in a row, then
// open the standalone recovery window if it still fails without a bundle.
export function applyBootFailThresholds<TWindow>(params: {
  store: IBootFailStore;
  logger: IBootFailLogger;
  appVersion: string;
  bootFailCount: number;
  createRecoveryWindow: () => TWindow;
  retainFailedOtaForFallback?: boolean;
  hasOtaPointer?: boolean;
}): IBootFailRecoveryResult<TWindow> {
  const { store, logger, appVersion, createRecoveryWindow } = params;
  let { bootFailCount } = params;
  const activeOtaBundleVersion = store.getUpdateBundleData()?.bundleVersion;
  if (bootFailCount >= 3 && (activeOtaBundleVersion || params.hasOtaPointer)) {
    logger.warn(
      'Consecutive boot failures detected with active OTA bundle, rolling back',
      {
        bootFailCount,
        bundleVersion: activeOtaBundleVersion,
        appVersion,
      },
    );
    if (activeOtaBundleVersion) {
      store.recordFailedOtaBundle(appVersion, activeOtaBundleVersion);
      store.revokePendingSwitchForFailedBundle(
        appVersion,
        activeOtaBundleVersion,
      );
    }
    if (!params.retainFailedOtaForFallback) store.clearUpdateBundleData();
    store.resetConsecutiveBootFailCount();
    bootFailCount = store.incrementConsecutiveBootFailCount();
  }
  if (bootFailCount >= 3) {
    logger.error('Recovery page triggered', {
      crashCount: bootFailCount,
      appVersion,
    });
    return { bootFailCount, recoveryWindow: createRecoveryWindow() };
  }
  return { bootFailCount };
}

// A graceful quit before the OTA reaches its health marker must not count as a
// failed boot, but a real renderer crash (or an already open recovery window)
// must be preserved.
export function resetBootFailCountOnGracefulQuit(params: {
  store: Pick<
    IBootFailStore,
    'getConsecutiveBootFailCount' | 'resetConsecutiveBootFailCount'
  >;
  mainRendererBootFailed: boolean;
}): void {
  if (
    !params.mainRendererBootFailed &&
    params.store.getConsecutiveBootFailCount() < 3
  ) {
    params.store.resetConsecutiveBootFailCount();
  }
}
