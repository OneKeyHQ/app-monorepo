import {
  AndroidHaptics,
  NotificationFeedbackType,
  impactAsync,
  notificationAsync,
  performAndroidHapticsAsync,
  selectionAsync,
} from 'expo-haptics';
import { Platform } from 'react-native';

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
  // simulated vibration, which buzzes; iOS keeps the selection tick. A tick
  // that fails to play is only a missed tick, so it isn't reported as an
  // unhandled rejection on every key.
  keyboardTap() {
    if (!enabled) {
      return;
    }
    if (Platform.OS === 'android') {
      // A constant every Android has, so there's no fallback to play
      performAndroidHapticsAsync(AndroidHaptics.Keyboard_Tap).catch(() => {});
      return;
    }
    selectionAsync().catch(() => {});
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

  android(type, fallback) {
    if (!enabled || Platform.OS !== 'android') {
      return;
    }
    // The module rejects a constant the phone's Android doesn't have yet.
    performAndroidHapticsAsync(type).catch(() => {
      if (fallback) {
        performAndroidHapticsAsync(fallback).catch(() => {});
      }
    });
  },
};

export * from './type';
