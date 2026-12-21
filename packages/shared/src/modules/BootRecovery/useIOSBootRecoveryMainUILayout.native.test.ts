/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { useIOSBootRecoveryMainUILayout as useNonNativeLayout } from './useIOSBootRecoveryMainUILayout';
import { useIOSBootRecoveryMainUILayout } from './useIOSBootRecoveryMainUILayout.native';

const mockState: {
  platformOS: 'ios' | 'android';
  nativeModules: { OneKeyBootRecovery?: Record<string, jest.Mock> };
  appStateListeners: Set<(state: string) => void>;
} = {
  platformOS: 'ios',
  nativeModules: {},
  appStateListeners: new Set(),
};

const mockAddEventListener = jest.fn(
  (_event: string, listener: (state: string) => void) => {
    mockState.appStateListeners.add(listener);
    return {
      remove: jest.fn(() => {
        mockState.appStateListeners.delete(listener);
      }),
    };
  },
);

jest.mock('@onekeyfe/react-native-device-utils', () => ({
  ReactNativeDeviceUtils: {
    markBootSuccess: jest.fn(),
    setConsecutiveBootFailCount: jest.fn(),
    getAndClearRecoveryAction: jest.fn(async () => ''),
  },
}));

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockState.platformOS;
    },
  },
  NativeModules: {
    get OneKeyBootRecovery() {
      return mockState.nativeModules.OneKeyBootRecovery;
    },
  },
  AppState: {
    addEventListener: (event: string, listener: (state: string) => void) =>
      mockAddEventListener(event, listener),
  },
}));

function emitAppState(state: string) {
  for (const listener of mockState.appStateListeners) {
    listener(state);
  }
}

describe('useIOSBootRecoveryMainUILayout', () => {
  beforeEach(() => {
    mockState.platformOS = 'ios';
    mockState.nativeModules = {};
    mockState.appStateListeners.clear();
    mockAddEventListener.mockClear();
  });

  it('reports main UI ready on new iOS native once layout and generation are both available, and re-reports on foreground active', async () => {
    let resolveGeneration!: (value: number) => void;
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      getRuntimeGeneration: jest.fn(
        () =>
          new Promise<number>((resolve) => {
            resolveGeneration = resolve;
          }),
      ),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const { result, rerender, unmount } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useIOSBootRecoveryMainUILayout({
          source: 'AppResetStartupGate',
          enabled,
        }),
      { initialProps: { enabled: true } },
    );

    expect(typeof result.current).toBe('function');
    expect(mockAddEventListener).toHaveBeenCalledWith(
      'change',
      expect.any(Function),
    );

    // Zero-size layout is ignored.
    act(() => {
      result.current?.({ nativeEvent: { layout: { width: 0, height: 100 } } });
    });
    expect(iosMod.markMainUIReady).not.toHaveBeenCalled();

    // Positive layout before generation resolves latches readiness and fires once generation arrives.
    act(() => {
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.markMainUIReady).not.toHaveBeenCalled();

    await act(async () => {
      resolveGeneration(3);
      await Promise.resolve();
    });
    expect(iosMod.markMainUIReady).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReady).toHaveBeenCalledWith(
      3,
      'AppResetStartupGate',
      true,
    );

    // Returning to active foreground re-reports readiness; background does not.
    act(() => {
      emitAppState('background');
    });
    expect(iosMod.markMainUIReady).toHaveBeenCalledTimes(1);

    act(() => {
      emitAppState('active');
    });
    expect(iosMod.markMainUIReady).toHaveBeenCalledTimes(2);

    // Disabling returns undefined and resets layout confirmation.
    rerender({ enabled: false });
    expect(result.current).toBeUndefined();

    act(() => {
      emitAppState('active');
    });
    expect(iosMod.markMainUIReady).toHaveBeenCalledTimes(2);

    unmount();
  });

  it('returns undefined and installs no listeners on old iOS native binaries without OneKeyBootRecovery', () => {
    mockState.platformOS = 'ios';
    mockState.nativeModules = {};

    const { result } = renderHook(() =>
      useIOSBootRecoveryMainUILayout({ source: 'NavigationContainer' }),
    );
    expect(result.current).toBeUndefined();
    expect(mockAddEventListener).not.toHaveBeenCalled();
  });

  it('returns undefined and installs no listeners on Android even if module exists', () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      getRuntimeGeneration: jest.fn(async () => 1),
    };
    mockState.platformOS = 'android';
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const { result } = renderHook(() =>
      useIOSBootRecoveryMainUILayout({ source: 'AppStateLock' }),
    );
    expect(result.current).toBeUndefined();
    expect(mockAddEventListener).not.toHaveBeenCalled();
    expect(iosMod.getRuntimeGeneration).not.toHaveBeenCalled();
  });

  it('returns undefined on non-native platforms', () => {
    const { result } = renderHook(() =>
      useNonNativeLayout({ source: 'NavigationContainer' }),
    );
    expect(result.current).toBeUndefined();
  });
});
