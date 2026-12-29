import {
  impactAsync,
  notificationAsync,
  performAndroidHapticsAsync,
  selectionAsync,
} from 'expo-haptics';

import {
  AndroidHaptics,
  Haptics,
  ImpactFeedbackStyle,
  NotificationFeedbackType,
} from './index.native';

let mockOS = 'android';
jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockOS;
    },
  },
}));
jest.mock('expo-haptics', () => ({
  AndroidHaptics: {
    Clock_Tick: 'clock-tick',
    Keyboard_Tap: 'keyboard-tap',
    Segment_Tick: 'segment-tick',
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

const impactAsyncMock = jest.mocked(impactAsync);
const notificationAsyncMock = jest.mocked(notificationAsync);
const performAndroidHapticsAsyncMock = jest.mocked(performAndroidHapticsAsync);
const selectionAsyncMock = jest.mocked(selectionAsync);

describe('Haptics', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Haptics.setEnabled(true);
    mockOS = 'android';
    performAndroidHapticsAsyncMock.mockResolvedValue(undefined);
    selectionAsyncMock.mockResolvedValue(undefined);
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

    Haptics.impact(ImpactFeedbackStyle.Medium);
    Haptics.selection();
    Haptics.keyboardTap();
    Haptics.notification(NotificationFeedbackType.Warning);
    Haptics.success();
    Haptics.warning();
    Haptics.error();
    Haptics.android(AndroidHaptics.Segment_Tick);

    expect(impactAsyncMock).not.toHaveBeenCalled();
    expect(selectionAsyncMock).not.toHaveBeenCalled();
    expect(notificationAsyncMock).not.toHaveBeenCalled();
    expect(performAndroidHapticsAsyncMock).not.toHaveBeenCalled();
  });

  it("plays Android's own constant, and the fallback on a phone too old for it", async () => {
    performAndroidHapticsAsyncMock
      .mockRejectedValueOnce(new Error('not supported'))
      .mockResolvedValueOnce(undefined);

    Haptics.android(AndroidHaptics.Segment_Tick, AndroidHaptics.Clock_Tick);
    await Promise.resolve();
    await Promise.resolve();

    expect(performAndroidHapticsAsyncMock).toHaveBeenNthCalledWith(
      1,
      AndroidHaptics.Segment_Tick,
    );
    expect(performAndroidHapticsAsyncMock).toHaveBeenNthCalledWith(
      2,
      AndroidHaptics.Clock_Tick,
    );
  });

  it('plays the system keyboard tap for a keypad key on Android', () => {
    Haptics.keyboardTap();

    expect(performAndroidHapticsAsyncMock).toHaveBeenCalledWith('keyboard-tap');
    expect(selectionAsyncMock).not.toHaveBeenCalled();
  });

  it('keeps the selection tick for a keypad key on iOS', () => {
    mockOS = 'ios';
    Haptics.keyboardTap();

    expect(selectionAsyncMock).toHaveBeenCalledTimes(1);
    expect(performAndroidHapticsAsyncMock).not.toHaveBeenCalled();
  });

  it('lets a keypad tick that fails to play go unreported', async () => {
    performAndroidHapticsAsyncMock.mockRejectedValueOnce(new Error('busy'));
    selectionAsyncMock.mockRejectedValueOnce(new Error('busy'));
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);

    Haptics.keyboardTap();
    mockOS = 'ios';
    Haptics.keyboardTap();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
