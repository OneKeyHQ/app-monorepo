import type {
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
};

export { ImpactFeedbackStyle, NotificationFeedbackType } from 'expo-haptics';
