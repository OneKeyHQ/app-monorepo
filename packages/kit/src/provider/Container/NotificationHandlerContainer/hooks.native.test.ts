/**
 * @jest-environment jsdom
 */

import { act, renderHook } from '@testing-library/react';

import { useInitialNotification } from './hooks.native';

const mockHandleColdStartByNotification = jest.fn<void, unknown[]>();
const mockWhenAppUnlocked = jest
  .fn<Promise<void>, []>()
  .mockResolvedValue(undefined);
const mockLocalNotification = {
  title: 'Wallet',
  content: 'Check recent activity',
  notificationId: 'wallet-notification',
};
const mockColdStartByNotification = {
  launchNotification: null,
  localLaunchNotification: { ...mockLocalNotification },
};

jest.mock('../ColdStartByNotification', () => ({
  get ColdStartByNotification() {
    return mockColdStartByNotification;
  },
}));
jest.mock('../../../utils/passwordUtils', () => ({
  whenAppUnlocked: () => mockWhenAppUnlocked(),
}));
jest.mock('../../../hooks/useVersionCompatible', () => ({
  useVersionCompatible: () => ({ isVersionCompatible: () => true }),
}));
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: { isMaskingDataSync: () => false },
}));
jest.mock('@onekeyhq/shared/src/modules/LaunchOptionsManager', () => ({
  __esModule: true,
  default: {
    getLaunchOptions: jest
      .fn()
      .mockResolvedValue({ launchType: 'localNotification' }),
  },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNotification: {
      handleColdStartByNotification: (...args: unknown[]) =>
        mockHandleColdStartByNotification(...args),
    },
  },
}));

it('dispatches the local scene notification through the background click handler once', async () => {
  jest.useFakeTimers();
  try {
    const { unmount } = renderHook(() => useInitialNotification());
    await act(async () => jest.advanceTimersByTimeAsync(350));
    expect(mockWhenAppUnlocked).toHaveBeenCalledTimes(1);
    expect(mockHandleColdStartByNotification).toHaveBeenCalledWith({
      notificationId: mockLocalNotification.notificationId,
      params: {
        notificationId: mockLocalNotification.notificationId,
        title: mockLocalNotification.title,
        description: mockLocalNotification.content,
        icon: undefined,
        remotePushMessageInfo: mockLocalNotification,
      },
    });
    unmount();
    renderHook(() => useInitialNotification());
    await act(async () => jest.advanceTimersByTimeAsync(350));
    expect(mockHandleColdStartByNotification).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});
