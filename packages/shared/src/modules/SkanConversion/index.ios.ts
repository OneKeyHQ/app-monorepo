import { ReactNativeDeviceUtils } from '@onekeyfe/react-native-device-utils';

import { ESkanMilestone, SKAN_COARSE_RULE } from './types';

import type { ISkanConversion } from './types';

export { ESkanMilestone, SKAN_COARSE_RULE } from './types';

let stopObservingAppState: (() => void) | undefined;

export const markSkanMilestones: ISkanConversion['markSkanMilestones'] = async (
  ...milestones
) => {
  // An OTA bundle can run on a native shell whose DeviceUtils predates SKAN.
  if (typeof ReactNativeDeviceUtils.markSkanMilestones !== 'function') {
    return;
  }
  const bits = milestones.reduce<number>(
    (merged, milestone) => merged | milestone,
    0,
  );
  try {
    await ReactNativeDeviceUtils.markSkanMilestones(bits, SKAN_COARSE_RULE);
  } catch (error) {
    // Rejects after the last conversion window closes or while a timed-out
    // submission is pending. The native store keeps the bits for the next
    // call, so attribution must never fail the caller.
    console.warn(
      '[SkanConversion] Conversion value update failed',
      error instanceof Error ? error.message : 'unknown_error',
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
