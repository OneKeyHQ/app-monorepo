import {
  AndroidHaptics,
  NotificationFeedbackType,
  impactAsync,
  notificationAsync,
  performAndroidHapticsAsync,
  selectionAsync,
} from 'expo-haptics';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { IHaptics } from './type';
import type { ImpactFeedbackStyle } from 'expo-haptics';

let enabled = true;

export const Haptics: IHaptics = {
  setEnabled(value: boolean) {
    enabled = value;
  },

  impact(style: ImpactFeedbackStyle) {
    if (!enabled) {
      return;
    }
    void impactAsync(style);
  },

  selection() {
    if (!enabled) {
      return;
    }
    void selectionAsync();
  },

  // A key typed on an in-app keypad. Android plays the system keyboard's own
  // tap (following the system touch-feedback setting) instead of the
  // simulated vibration, which buzzes; iOS keeps the selection tick.
  keyboardTap() {
    if (!enabled) {
      return;
    }
    if (platformEnv.isNativeAndroid) {
      void performAndroidHapticsAsync(AndroidHaptics.Keyboard_Tap);
      return;
    }
    void selectionAsync();
  },

  notification(type: NotificationFeedbackType) {
    if (!enabled) {
      return;
    }
    void notificationAsync(type);
  },
  success() {
    if (!enabled) {
      return;
    }
    void notificationAsync(NotificationFeedbackType.Success);
  },

  warning() {
    if (!enabled) {
      return;
    }
    void notificationAsync(NotificationFeedbackType.Warning);
  },

  error() {
    if (!enabled) {
      return;
    }
    void notificationAsync(NotificationFeedbackType.Error);
  },
};

export * from './type';
