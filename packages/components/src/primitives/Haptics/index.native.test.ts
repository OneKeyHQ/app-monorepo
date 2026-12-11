import {
  impactAsync,
  notificationAsync,
  performAndroidHapticsAsync,
  selectionAsync,
} from 'expo-haptics';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  Haptics,
  ImpactFeedbackStyle,
  NotificationFeedbackType,
} from './index.native';

jest.mock('expo-haptics', () => ({
  AndroidHaptics: {
    Keyboard_Tap: 'keyboard-tap',
  },
  ImpactFeedbackStyle: {
    Medium: 'medium',
  },
  NotificationFeedbackType: {
    Error: 'error',
    Success: 'success',
    Warning: 'warning',
  },
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  performAndroidHapticsAsync: jest.fn(),
  selectionAsync: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeAndroid: false },
}));

const impactAsyncMock = jest.mocked(impactAsync);
const notificationAsyncMock = jest.mocked(notificationAsync);
const performAndroidHapticsAsyncMock = jest.mocked(performAndroidHapticsAsync);
const selectionAsyncMock = jest.mocked(selectionAsync);

describe('Haptics', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Haptics.setEnabled(true);
    platformEnv.isNativeAndroid = false;
  });

  it('forwards feedback to the native haptics module when enabled', () => {
    Haptics.impact(ImpactFeedbackStyle.Medium);
    Haptics.selection();
    Haptics.notification(NotificationFeedbackType.Warning);

    expect(impactAsyncMock).toHaveBeenCalledWith(ImpactFeedbackStyle.Medium);
    expect(selectionAsyncMock).toHaveBeenCalledTimes(1);
    expect(notificationAsyncMock).toHaveBeenCalledWith(
      NotificationFeedbackType.Warning,
    );
  });

  it('suppresses all custom feedback when disabled', () => {
    Haptics.setEnabled(false);
    platformEnv.isNativeAndroid = true;

    Haptics.impact(ImpactFeedbackStyle.Medium);
    Haptics.selection();
    Haptics.keyboardTap();
    Haptics.notification(NotificationFeedbackType.Warning);
    Haptics.success();
    Haptics.warning();
    Haptics.error();

    expect(impactAsyncMock).not.toHaveBeenCalled();
    expect(selectionAsyncMock).not.toHaveBeenCalled();
    expect(performAndroidHapticsAsyncMock).not.toHaveBeenCalled();
    expect(notificationAsyncMock).not.toHaveBeenCalled();
  });

  it('plays the system keyboard tap for a keypad key on Android', () => {
    platformEnv.isNativeAndroid = true;
    Haptics.keyboardTap();

    expect(performAndroidHapticsAsyncMock).toHaveBeenCalledWith('keyboard-tap');
    expect(selectionAsyncMock).not.toHaveBeenCalled();
  });

  it('keeps the selection tick for a keypad key on iOS', () => {
    Haptics.keyboardTap();

    expect(selectionAsyncMock).toHaveBeenCalledTimes(1);
    expect(performAndroidHapticsAsyncMock).not.toHaveBeenCalled();
  });
});
