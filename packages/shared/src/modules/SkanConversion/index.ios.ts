import { ReactNativeDeviceUtils } from '@onekeyfe/react-native-device-utils';

import {
  LogLevel,
  NativeLogger,
} from '../../modules3rdParty/react-native-file-logger';

import { ESkanMilestone, SKAN_COARSE_RULE } from './types';

import type { ISkanConversion } from './types';

export { ESkanMilestone, SKAN_COARSE_RULE } from './types';

const MILESTONE_NAMES: Record<ESkanMilestone, string> = {
  [ESkanMilestone.AppOpened]: 'AppOpened',
  [ESkanMilestone.WalletActivated]: 'WalletActivated',
  [ESkanMilestone.BackupCompleted]: 'BackupCompleted',
  [ESkanMilestone.HasAssets]: 'HasAssets',
  [ESkanMilestone.FirstTransaction]: 'FirstTransaction',
  [ESkanMilestone.HardwareWalletConnected]: 'HardwareWalletConnected',
};

function formatMilestones(milestones: ESkanMilestone[]): string {
  return milestones
    .map((milestone) => MILESTONE_NAMES[milestone] ?? String(milestone))
    .join(',');
}

function writeSkanLog(level: number, message: string): void {
  try {
    NativeLogger.write(level, message);
  } catch {
    // Logging must never break attribution or callers.
  }
}

let stopObservingAppState: (() => void) | undefined;

export const markSkanMilestones: ISkanConversion['markSkanMilestones'] = async (
  ...milestones
) => {
  const milestoneNames = formatMilestones(milestones);
  const bits = milestones.reduce<number>(
    (merged, milestone) => merged | milestone,
    0,
  );
  // An OTA bundle can run on a native shell whose DeviceUtils predates SKAN.
  if (typeof ReactNativeDeviceUtils.markSkanMilestones !== 'function') {
    writeSkanLog(
      LogLevel.Warning,
      `[SkanConversion] Skipped: native API unavailable (milestones=${milestoneNames} bits=${bits})`,
    );
    return;
  }
  try {
    const result = await ReactNativeDeviceUtils.markSkanMilestones(
      bits,
      SKAN_COARSE_RULE,
    );
    if (result) {
      writeSkanLog(
        LogLevel.Info,
        `[SkanConversion] Updated: milestones=${milestoneNames} bits=${bits} fineValue=${result.fineValue} coarseValue=${result.coarseValue} updated=${String(result.updated)}`,
      );
    } else {
      writeSkanLog(
        LogLevel.Info,
        `[SkanConversion] Skipped: unsupported iOS version (milestones=${milestoneNames} bits=${bits})`,
      );
    }
  } catch (error) {
    // Rejects after the last conversion window closes or while a timed-out
    // submission is pending. The native store keeps the bits for the next
    // call, so attribution must never fail the caller.
    const errorMessage =
      error instanceof Error ? error.message : 'unknown_error';
    writeSkanLog(
      LogLevel.Warning,
      `[SkanConversion] Update failed: milestones=${milestoneNames} bits=${bits} error=${errorMessage}`,
    );
    console.warn(
      '[SkanConversion] Conversion value update failed',
      errorMessage,
    );
  }
};

export const installSkanAppStateListener: ISkanConversion['installSkanAppStateListener'] =
  (appState) => {
    if (stopObservingAppState) {
      return stopObservingAppState;
    }

    let reportedThisForeground = false;
    const onChange = (state: typeof appState.currentState) => {
      // iOS also reports inactive for interruptions within a foreground session.
      if (state === 'background') {
        reportedThisForeground = false;
      } else if (state === 'active' && !reportedThisForeground) {
        reportedThisForeground = true;
        void markSkanMilestones(ESkanMilestone.AppOpened);
      }
    };

    const subscription = appState.addEventListener('change', onChange);
    const stop = () => {
      if (stopObservingAppState === stop) {
        stopObservingAppState = undefined;
        subscription.remove();
      }
    };
    stopObservingAppState = stop;
    onChange(appState.currentState);
    return stop;
  };
