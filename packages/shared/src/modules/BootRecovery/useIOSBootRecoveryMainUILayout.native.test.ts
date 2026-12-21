/** @jest-environment jsdom */
import { createElement } from 'react';
import type { PropsWithChildren } from 'react';

import { act, renderHook } from '@testing-library/react';

import { IOSBootRecoveryMainUIVisibilityProvider } from './iosBootRecoveryVisibilityContext';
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
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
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
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();

    // Positive layout before generation resolves latches readiness and fires once generation arrives.
    act(() => {
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    await act(async () => {
      resolveGeneration(3);
      await Promise.resolve();
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const firstToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      3,
      'AppResetStartupGate',
      true,
      firstToken,
    );
    expect(firstToken.startsWith('AppResetStartupGate#')).toBe(true);

    // Returning to active foreground re-reports the same active token; background does not.
    act(() => {
      emitAppState('background');
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);

    act(() => {
      emitAppState('active');
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      3,
      'AppResetStartupGate',
      true,
      firstToken,
    );

    // Disabling (e.g. AppResetStartupGate Retry -> null) revokes the active token once
    // and returns undefined.
    rerender({ enabled: false });
    expect(result.current).toBeUndefined();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(3, firstToken);

    act(() => {
      emitAppState('active');
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);

    unmount();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(1);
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

  it('gates reporting on canReport, binds generation once per tracked mount, and keeps the captured generation across blur/refocus', async () => {
    let resolveInitialGeneration!: (value: number) => void;
    let nextGeneration = 5;
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest
        .fn<Promise<number>, []>()
        .mockImplementationOnce(
          () =>
            new Promise<number>((resolve) => {
              resolveInitialGeneration = resolve;
            }),
        )
        .mockImplementation(async () => nextGeneration),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const { result, rerender, unmount } = renderHook(
      ({ enabled, canReport }: { enabled: boolean; canReport: boolean }) =>
        useIOSBootRecoveryMainUILayout({
          source: 'BasicPage',
          enabled,
          canReport,
        }),
      { initialProps: { enabled: true, canReport: false } },
    );

    // Tracking starts once on mount without installing AppState listeners while unfocused.
    expect(typeof result.current).toBe('function');
    expect(mockAddEventListener).not.toHaveBeenCalled();
    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(1);

    // Layout occurs before focus and before initial generation resolves.
    act(() => {
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Focus arrives while initial generation capture is still pending.
    rerender({ enabled: true, canReport: true });
    expect(mockAddEventListener).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Once the single captured generation resolves, the already-laid-out focused view reports immediately.
    await act(async () => {
      resolveInitialGeneration(5);
      await Promise.resolve();
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const firstToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      5,
      'BasicPage',
      true,
      firstToken,
    );

    // Blur removes AppState listener and revokes the active token while preserving layout evidence and captured generation.
    rerender({ enabled: true, canReport: false });
    expect(mockState.appStateListeners.size).toBe(0);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(5, firstToken);

    // Re-focus (and AppState active) must NOT fetch a new generation for old layout evidence,
    // and MUST mint a brand-new token (never reusing the revoked token).
    nextGeneration = 6;
    act(() => {
      rerender({ enabled: true, canReport: true });
    });
    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const secondToken = iosMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(secondToken).not.toBe(firstToken);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      5,
      'BasicPage',
      true,
      secondToken,
    );

    act(() => {
      emitAppState('active');
    });
    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(3);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      5,
      'BasicPage',
      true,
      secondToken,
    );

    // Disabling revokes the active token and resets both layout and generation;
    // re-enabling binds fresh generation only with new layout.
    rerender({ enabled: false, canReport: true });
    expect(result.current).toBeUndefined();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(2);
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(5, secondToken);

    await act(async () => {
      rerender({ enabled: true, canReport: true });
      await Promise.resolve();
    });
    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(2);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(3);

    act(() => {
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(4);
    const thirdToken = iosMod.markMainUIReadyWithToken.mock.calls[3][3];
    expect(thirdToken).not.toBe(firstToken);
    expect(thirdToken).not.toBe(secondToken);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      6,
      'BasicPage',
      true,
      thirdToken,
    );

    // Shrinking to zero-size revokes the active token and clears latched layout.
    act(() => {
      result.current?.({ nativeEvent: { layout: { width: 0, height: 0 } } });
      emitAppState('active');
    });
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(3);
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(6, thirdToken);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(4);

    // Re-growing after zero-size mints a fresh token; unmount revokes it.
    act(() => {
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(5);
    const fourthToken = iosMod.markMainUIReadyWithToken.mock.calls[4][3];
    expect(fourthToken).not.toBe(thirdToken);

    unmount();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(4);
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(6, fourthToken);
  });

  it('handles pending generation resolution races cleanly on blur/disable/unmount without leaking ready or revoke', async () => {
    let resolveGeneration!: (value: number) => void;
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(
        () =>
          new Promise<number>((resolve) => {
            resolveGeneration = resolve;
          }),
      ),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const { result, unmount } = renderHook(() =>
      useIOSBootRecoveryMainUILayout({
        source: 'AppResetStartupGate',
        enabled: true,
        canReport: true,
      }),
    );

    act(() => {
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    // Unmount before generation resolves.
    unmount();

    await act(async () => {
      resolveGeneration(9);
      await Promise.resolve();
    });
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();
  });

  it('revokes an already-ready focused leaf synchronously when inherited visibility becomes false without unmounting, and restores with a fresh token on the captured generation', async () => {
    let nextGeneration = 8;
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => nextGeneration),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    let outerVisible = true;
    let innerVisible = true;
    const wrapper = ({ children }: PropsWithChildren) =>
      createElement(
        IOSBootRecoveryMainUIVisibilityProvider,
        { visible: outerVisible },
        createElement(
          IOSBootRecoveryMainUIVisibilityProvider,
          { visible: innerVisible },
          children,
        ),
      );

    const { result, rerender, unmount } = renderHook(
      () =>
        useIOSBootRecoveryMainUILayout({
          source: 'BasicPage',
          enabled: true,
          canReport: true,
        }),
      { wrapper },
    );

    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const firstToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      8,
      'BasicPage',
      true,
      firstToken,
    );

    // Covering the subtree (e.g. AppStateLockContainer locked) revokes synchronously without unmounting.
    // Even if a nested provider says visible=true, inherited false keeps the leaf hidden.
    outerVisible = false;
    innerVisible = true;
    rerender();
    expect(typeof result.current).toBe('function');
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(8, firstToken);
    expect(mockState.appStateListeners.size).toBe(0);

    // Foreground active while hidden must not re-report.
    act(() => {
      emitAppState('active');
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);

    // Restoring visibility re-reports immediately using the originally captured generation (not nextGeneration)
    // and mints a fresh token without re-fetching generation.
    nextGeneration = 99;
    outerVisible = true;
    rerender();
    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const secondToken = iosMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(secondToken).not.toBe(firstToken);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      8,
      'BasicPage',
      true,
      secondToken,
    );

    unmount();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(2);
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(8, secondToken);
  });

  it('does not report when generation resolves while inherited visibility is false, then reports once visible', async () => {
    let resolveGeneration!: (value: number) => void;
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(
        () =>
          new Promise<number>((resolve) => {
            resolveGeneration = resolve;
          }),
      ),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    let visible = false;
    const wrapper = ({ children }: PropsWithChildren) =>
      createElement(
        IOSBootRecoveryMainUIVisibilityProvider,
        { visible },
        children,
      );

    const { result, rerender } = renderHook(
      () =>
        useIOSBootRecoveryMainUILayout({
          source: 'AppStateLock',
          enabled: true,
          canReport: true,
        }),
      { wrapper },
    );

    act(() => {
      result.current?.({
        nativeEvent: { layout: { width: 320, height: 96 } },
      });
    });

    await act(async () => {
      resolveGeneration(11);
      await Promise.resolve();
    });
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();

    visible = true;
    rerender();
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      11,
      'AppStateLock',
      true,
      expect.stringMatching(/^AppStateLock#/),
    );
  });

  it('returns undefined on non-native platforms', () => {
    const { result } = renderHook(() =>
      useNonNativeLayout({ source: 'NavigationContainer' }),
    );
    expect(result.current).toBeUndefined();
  });
});
