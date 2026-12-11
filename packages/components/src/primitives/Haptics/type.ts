import type {
  AndroidHaptics,
  ImpactFeedbackStyle,
  NotificationFeedbackType,
} from 'expo-haptics';

export type IHaptics = {
  setEnabled: (enabled: boolean) => void;
  impact: (style: ImpactFeedbackStyle) => void;
  selection: () => void;
  // A key typed on an in-app keypad
  keyboardTap: () => void;
  notification: (type: NotificationFeedbackType) => void;
  success: () => void;
  warning: () => void;
  error: () => void;
  // Android's own haptic constants, not a vibration length; a phone too old for one plays the fallback. Nothing elsewhere.
  android: (type: AndroidHaptics, fallback?: AndroidHaptics) => void;
};

export {
  AndroidHaptics,
  ImpactFeedbackStyle,
  NotificationFeedbackType,
} from 'expo-haptics';
