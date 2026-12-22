/** @jest-environment jsdom */
import { createElement } from 'react';
import type { MutableRefObject, PropsWithChildren } from 'react';

import { act, renderHook } from '@testing-library/react';

import { IOSBootRecoveryMainUIVisibilityProvider } from './iosBootRecoveryVisibilityContext';
import { useIOSBootRecoveryMainUILayout as useNonNativeLayout } from './useIOSBootRecoveryMainUILayout';
import { useIOSBootRecoveryMainUILayout } from './useIOSBootRecoveryMainUILayout.native';

import type { IBootRecoveryInteractiveOperationController } from './useIOSBootRecoveryMainUILayout';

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

jest.mock('../../platformEnv', () => ({
  __esModule: true,
  default: {
    isNativeBackgroundThread: false,
  },
}));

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

    // Disabling revokes the active token and resets layout evidence, while
    // re-enabling reuses the immutable owning runtime generation (5, not 6)
    // and requires a fresh positive layout before reporting.
    rerender({ enabled: false, canReport: true });
    expect(result.current).toBeUndefined();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(2);
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(5, secondToken);

    await act(async () => {
      rerender({ enabled: true, canReport: true });
      await Promise.resolve();
    });
    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(1);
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
      5,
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
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(5, thirdToken);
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
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(5, fourthToken);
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

  it('reuses the owning runtime generation on subsequent mounts after native increments generation during reload', async () => {
    let currentGeneration = 12;
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => currentGeneration),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const firstMount = renderHook(() =>
      useIOSBootRecoveryMainUILayout({
        source: 'BasicPage',
        enabled: true,
        canReport: true,
      }),
    );
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      firstMount.result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      12,
      'BasicPage',
      true,
      expect.stringMatching(/^BasicPage#/),
    );

    // Native starts a replacement host at generation 13 while old JS host is still alive.
    currentGeneration = 13;

    const secondMount = renderHook(() =>
      useIOSBootRecoveryMainUILayout({
        source: 'AppStateLock',
        enabled: true,
        canReport: true,
      }),
    );
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      secondMount.result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });

    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      12,
      'AppStateLock',
      true,
      expect.stringMatching(/^AppStateLock#/),
    );

    firstMount.unmount();
    secondMount.unmount();
  });

  it('synchronously revokes on direct navigation blur without React commit, blocks late callbacks while blurred, and re-reports with a fresh token on real focus', async () => {
    let focused = true;
    const listeners = new Map<'focus' | 'blur', Set<() => void>>();
    const navigation = {
      isFocused: jest.fn(() => focused),
      addListener: jest.fn((event: 'focus' | 'blur', cb: () => void) => {
        let set = listeners.get(event);
        if (!set) {
          set = new Set();
          listeners.set(event, set);
        }
        set.add(cb);
        return () => {
          set?.delete(cb);
        };
      }),
    };
    const emit = (event: 'focus' | 'blur') => {
      listeners.get(event)?.forEach((cb) => cb());
    };

    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 15),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const { result, unmount } = renderHook(() =>
      useIOSBootRecoveryMainUILayout({
        source: 'BasicPage',
        enabled: true,
        navigation,
      }),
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

    // Simulate freezeOnBlur: direct navigation blur fires with NO React commit.
    focused = false;
    emit('blur');
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(15, firstToken);
    expect(mockState.appStateListeners.size).toBe(0);

    // Late layout, AppState active, and false focus while blurred must not report.
    result.current?.({
      nativeEvent: { layout: { width: 390, height: 844 } },
    });
    emitAppState('active');
    emit('focus');
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);

    // Real focus re-reports synchronously with a fresh token.
    focused = true;
    emit('focus');
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const secondToken = iosMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(secondToken).not.toBe(firstToken);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      15,
      'BasicPage',
      true,
      secondToken,
    );

    unmount();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(2);
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(15, secondToken);
  });

  it('retries once on the same mount when initial generation fails after positive layout while visible, and pins the successful generation', async () => {
    let rejectFirstGeneration!: (err: Error) => void;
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
        .fn<Promise<number | null>, []>()
        .mockImplementationOnce(
          () =>
            new Promise<number | null>((_resolve, reject) => {
              rejectFirstGeneration = reject;
            }),
        )
        .mockResolvedValueOnce(17)
        .mockResolvedValueOnce(18),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const { result, unmount } = renderHook(() =>
      useIOSBootRecoveryMainUILayout({
        source: 'BasicPage',
        enabled: true,
        canReport: true,
      }),
    );

    // Positive layout arrives while initial generation request is still in flight.
    act(() => {
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // First request rejects; hook immediately performs its bounded retry and reports.
    await act(async () => {
      rejectFirstGeneration(new Error('transient bridge failure'));
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(2);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const token = iosMod.markMainUIReadyWithToken.mock.calls[0][3];
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      17,
      'BasicPage',
      true,
      token,
    );

    // Foreground active reuses pinned generation 17 without re-fetching.
    act(() => {
      emitAppState('active');
    });
    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(2);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      17,
      'BasicPage',
      true,
      token,
    );

    unmount();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(17, token);
  });

  it('bounds automatic retry to a single attempt when generation keeps returning null/0 to prevent infinite loops', async () => {
    let resolveFirst!: (value: number | null) => void;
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
        .fn<Promise<number | null>, []>()
        .mockImplementationOnce(
          () =>
            new Promise<number | null>((resolve) => {
              resolveFirst = resolve;
            }),
        )
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(21),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const { result, unmount } = renderHook(() =>
      useIOSBootRecoveryMainUILayout({
        source: 'AppStateLock',
        enabled: true,
        canReport: true,
      }),
    );

    act(() => {
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });

    await act(async () => {
      resolveFirst(null);
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    // Initial request (null) + 1 bounded retry (0) = 2 calls total, no infinite loop.
    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(2);
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // A later explicit signal (e.g. AppState active) can still recover.
    await act(async () => {
      emitAppState('active');
      for (let i = 0; i < 4; i += 1) {
        await Promise.resolve();
      }
    });
    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(3);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      21,
      'AppStateLock',
      true,
      expect.stringMatching(/^AppStateLock#/),
    );

    unmount();
  });

  it('does not retry or report when initial generation fails after blur or unmount', async () => {
    let resolveFirst!: (value: number | null) => void;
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
        .fn<Promise<number | null>, []>()
        .mockImplementationOnce(
          () =>
            new Promise<number | null>((resolve) => {
              resolveFirst = resolve;
            }),
        )
        .mockResolvedValueOnce(25),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const { result, rerender, unmount } = renderHook(
      ({ canReport }: { canReport: boolean }) =>
        useIOSBootRecoveryMainUILayout({
          source: 'BasicPage',
          enabled: true,
          canReport,
        }),
      { initialProps: { canReport: true } },
    );

    act(() => {
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });

    // Blur before initial generation settles.
    rerender({ canReport: false });

    await act(async () => {
      resolveFirst(null);
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    expect(iosMod.getRuntimeGeneration).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();

    // Unmount race: reject after unmount must not retry or report.
    unmount();
    let rejectAfterUnmount!: (err: Error) => void;
    const iosMod2 = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest
        .fn<Promise<number | null>, []>()
        .mockImplementationOnce(
          () =>
            new Promise<number | null>((_resolve, reject) => {
              rejectAfterUnmount = reject;
            }),
        )
        .mockResolvedValueOnce(26),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod2 };

    const second = renderHook(() =>
      useIOSBootRecoveryMainUILayout({
        source: 'BasicPage',
        enabled: true,
        canReport: true,
      }),
    );
    act(() => {
      second.result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    second.unmount();

    await act(async () => {
      rejectAfterUnmount(new Error('late failure'));
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    expect(iosMod2.getRuntimeGeneration).toHaveBeenCalledTimes(1);
    expect(iosMod2.markMainUIReadyWithToken).not.toHaveBeenCalled();
    expect(iosMod2.revokeMainUIReady).not.toHaveBeenCalled();
  });

  it('returns undefined on non-native platforms', () => {
    const { result } = renderHook(() =>
      useNonNativeLayout({ source: 'NavigationContainer' }),
    );
    expect(result.current).toBeUndefined();
  });

  it('hands off active laid-out token to a bounded interactive operation lease, ends on unmount/hide/collapse, and falls back to revoke on legacy native', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      beginInteractiveOperation: jest.fn<
        Promise<boolean>,
        [number, string, string, string, number]
      >(async () => true),
      endInteractiveOperation: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 31),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const controllerRef: MutableRefObject<IBootRecoveryInteractiveOperationController | null> =
      { current: null };
    let inheritedVisible = true;

    const { result, rerender, unmount } = renderHook(
      ({ canReport }: { canReport: boolean }) =>
        useIOSBootRecoveryMainUILayout({
          source: 'AppResetStartupGate',
          enabled: true,
          canReport,
          operationControllerRef: controllerRef,
        }),
      {
        initialProps: { canReport: true },
        wrapper: ({ children }: PropsWithChildren) =>
          createElement(
            IOSBootRecoveryMainUIVisibilityProvider,
            { visible: inheritedVisible },
            children,
          ),
      },
    );

    // Before layout, beginInteractiveOperation is a no-op (proves layout required).
    await act(async () => {
      await Promise.resolve();
      const endNoOp = controllerRef.current?.beginInteractiveOperation({
        maxDurationMs: 60_000,
      });
      endNoOp?.();
    });
    expect(iosMod.beginInteractiveOperation).not.toHaveBeenCalled();

    // Positive layout reports token #1.
    await act(async () => {
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
      await Promise.resolve();
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const token1 = iosMod.markMainUIReadyWithToken.mock.calls[0][3];

    // Begin operation + transition canReport -> false: transfers token without racing revokeMainUIReady.
    let endOp: (() => void) | undefined;
    await act(async () => {
      endOp = controllerRef.current?.beginInteractiveOperation({
        maxDurationMs: 60_000,
      });
      rerender({ canReport: false });
      await Promise.resolve();
    });
    expect(iosMod.beginInteractiveOperation).toHaveBeenCalledTimes(1);
    const [opGen, opSource, opSourceToken, opToken1, opDuration] =
      iosMod.beginInteractiveOperation.mock.calls[0];
    expect(opGen).toBe(31);
    expect(opSource).toBe('AppResetStartupGate');
    expect(opSourceToken).toBe(token1);
    expect(opToken1).toMatch(/^AppResetStartupGate#op/);
    expect(opDuration).toBe(60_000);
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();

    // Ending operation + restoring canReport -> true calls endInteractiveOperation and mints fresh token #2.
    await act(async () => {
      endOp?.();
      rerender({ canReport: true });
      await Promise.resolve();
    });
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledWith(31, opToken1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const token2 = iosMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(token2).not.toBe(token1);

    // Inherited visibility becoming false during an active operation ends the lease synchronously.
    await act(async () => {
      controllerRef.current?.beginInteractiveOperation({
        maxDurationMs: 60_000,
      });
      rerender({ canReport: false });
      await Promise.resolve();
    });
    const opTokenHidden = iosMod.beginInteractiveOperation.mock.calls[1][3];
    inheritedVisible = false;
    rerender({ canReport: false });
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledWith(
      31,
      opTokenHidden,
    );

    // Restore visibility, start another lease, then unmount -> ends synchronously.
    inheritedVisible = true;
    await act(async () => {
      rerender({ canReport: true });
      await Promise.resolve();
    });
    await act(async () => {
      controllerRef.current?.beginInteractiveOperation({
        maxDurationMs: 60_000,
      });
      rerender({ canReport: false });
      await Promise.resolve();
    });
    const opTokenUnmount = iosMod.beginInteractiveOperation.mock.calls[2][3];
    unmount();
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledWith(
      31,
      opTokenUnmount,
    );
    expect(controllerRef.current).toBeNull();

    // Legacy native binary without beginInteractiveOperation falls back to revokeMainUIReady.
    const legacyMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 32),
    };
    mockState.nativeModules = { OneKeyBootRecovery: legacyMod };
    const legacyControllerRef: MutableRefObject<IBootRecoveryInteractiveOperationController | null> =
      { current: null };
    const legacyHook = renderHook(
      ({ canReport }: { canReport: boolean }) =>
        useIOSBootRecoveryMainUILayout({
          source: 'AppResetStartupGate',
          enabled: true,
          canReport,
          operationControllerRef: legacyControllerRef,
        }),
      { initialProps: { canReport: true } },
    );
    await act(async () => {
      await Promise.resolve();
      legacyHook.result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
      await Promise.resolve();
    });
    const legacyToken = legacyMod.markMainUIReadyWithToken.mock.calls[0][3];
    await act(async () => {
      legacyControllerRef.current?.beginInteractiveOperation({
        maxDurationMs: 60_000,
      });
      legacyHook.rerender({ canReport: false });
      await Promise.resolve();
    });
    expect(legacyMod.revokeMainUIReady).toHaveBeenCalledWith(32, legacyToken);
    legacyHook.unmount();
  });

  it('revokes original token on rejected/false native begin, blocks onLayout/AppState re-mint before commit, and handles completion-before-ACK', async () => {
    let resolveBegin!: (accepted: boolean) => void;
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      beginInteractiveOperation: jest.fn<
        Promise<boolean>,
        [number, string, string, string, number]
      >(
        () =>
          new Promise<boolean>((resolve) => {
            resolveBegin = resolve;
          }),
      ),
      endInteractiveOperation: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 41),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const controllerRef: MutableRefObject<IBootRecoveryInteractiveOperationController | null> =
      { current: null };

    const { result, rerender, unmount } = renderHook(
      ({ canReport }: { canReport: boolean }) =>
        useIOSBootRecoveryMainUILayout({
          source: 'AppResetStartupGate',
          enabled: true,
          canReport,
          operationControllerRef: controllerRef,
        }),
      { initialProps: { canReport: true } },
    );

    await act(async () => {
      await Promise.resolve();
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
      await Promise.resolve();
    });
    const token1 = iosMod.markMainUIReadyWithToken.mock.calls[0][3];

    // 1. Start operation, BEFORE React commits canReport=false:
    //    both onLayout and AppState 'active' callbacks MUST NOT re-mint a new token!
    let endOp!: () => void;
    act(() => {
      endOp =
        controllerRef.current?.beginInteractiveOperation({
          maxDurationMs: 350_000,
        }) ?? (() => undefined);
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
      mockState.appStateListeners.forEach((listener) => listener('active'));
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();

    // 2. Native returns accepted=false (early guard rejection):
    //    MUST safely revoke original token1 and retain activeOperationToken until endOp() runs.
    const opToken1 = iosMod.beginInteractiveOperation.mock.calls[0][3];
    await act(async () => {
      rerender({ canReport: false });
      resolveBegin(false);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(41, token1);

    // Restoring canReport=true before endOp() stays gated until cleanup runs and republishes fresh token2.
    await act(async () => {
      rerender({ canReport: true });
      await Promise.resolve();
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);

    act(() => {
      endOp();
    });
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledWith(41, opToken1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const token2 = iosMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(token2).not.toBe(token1);

    // 3. Completion before ACK: endOp() runs before beginInteractiveOperation resolves false.
    //    Calls endInteractiveOperation, restores fresh token3 when canReport flips true
    //    (even if canReport flips true BEFORE endOp!), and late false ACK only revokes old token2.
    let resolveBegin2!: (accepted: boolean) => void;
    iosMod.beginInteractiveOperation.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveBegin2 = resolve;
        }),
    );
    let endOp2!: () => void;
    act(() => {
      endOp2 =
        controllerRef.current?.beginInteractiveOperation({
          maxDurationMs: 350_000,
        }) ?? (() => undefined);
    });
    const opToken2 = iosMod.beginInteractiveOperation.mock.calls[1][3];

    // Out-of-order: canReport stays/becomes true before endOp2 runs, then endOp2 runs.
    act(() => {
      rerender({ canReport: true });
    });
    // Still blocked while activeOperation is set.
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    act(() => {
      endOp2();
    });
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledWith(41, opToken2);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(3);
    const token3 = iosMod.markMainUIReadyWithToken.mock.calls[2][3];
    expect(token3).not.toBe(token2);

    // Late false ACK revokes only the old token2, NOT the new token3!
    await act(async () => {
      resolveBegin2(false);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(41, token2);
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalledWith(41, token3);
    endOp();
    unmount();
  });

  it('republishes readiness on cleanup after denied/rejected begin with batched canReport=true and isolates late rejections from replacement operations', async () => {
    let resolveBegin1!: (accepted: boolean) => void;
    let rejectBegin2!: (error: Error) => void;
    let rejectBegin3!: (error: Error) => void;
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      beginInteractiveOperation: jest.fn<
        Promise<boolean>,
        [number, string, string, string, number]
      >(),
      endInteractiveOperation: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 42),
    };
    iosMod.beginInteractiveOperation
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveBegin1 = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((_resolve, reject) => {
            rejectBegin2 = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((_resolve, reject) => {
            rejectBegin3 = reject;
          }),
      )
      .mockImplementationOnce(async () => true);

    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const controllerRef: MutableRefObject<IBootRecoveryInteractiveOperationController | null> =
      { current: null };

    const { result, rerender, unmount } = renderHook(
      ({ canReport }: { canReport: boolean }) =>
        useIOSBootRecoveryMainUILayout({
          source: 'NativeStorageBootstrapErrorScreen',
          enabled: true,
          canReport,
          operationControllerRef: controllerRef,
        }),
      { initialProps: { canReport: true } },
    );

    await act(async () => {
      await Promise.resolve();
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
      await Promise.resolve();
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const token1 = iosMod.markMainUIReadyWithToken.mock.calls[0][3];

    // 1. Fast synchronous batched false->true render (canReport never commits false)
    //    when native beginInteractiveOperation returns false (denied):
    //    revokes token1, keeps opToken1 active while in flight, and republishes token2 on endOp1.
    let endOp1!: () => void;
    act(() => {
      endOp1 =
        controllerRef.current?.beginInteractiveOperation({
          maxDurationMs: 65_000,
        }) ?? (() => undefined);
    });
    const opToken1 = iosMod.beginInteractiveOperation.mock.calls[0][3];

    await act(async () => {
      resolveBegin1(false);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(42, token1);

    // Still in-flight with canReport=true: onLayout, AppState 'active', and rerender stay gated.
    act(() => {
      rerender({ canReport: true });
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
      mockState.appStateListeners.forEach((listener) => listener('active'));
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);

    // Cleanup of op1 ends opToken1 and immediately republishes fresh token2.
    act(() => {
      endOp1();
    });
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledWith(42, opToken1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const token2 = iosMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(token2).not.toBe(token1);

    // Duplicate cleanup is a no-op.
    act(() => {
      endOp1();
    });
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);

    // 2. Rejected native beginInteractiveOperation promise (exception) under batched canReport=true:
    //    still revokes token2, retains opToken2 until endOp2, and republishes token3 on endOp2.
    let endOp2!: () => void;
    act(() => {
      endOp2 =
        controllerRef.current?.beginInteractiveOperation({
          maxDurationMs: 65_000,
        }) ?? (() => undefined);
    });
    const opToken2 = iosMod.beginInteractiveOperation.mock.calls[1][3];

    await act(async () => {
      rejectBegin2(new Error('native bridge rejected'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(42, token2);

    act(() => {
      result.current?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
      mockState.appStateListeners.forEach((listener) => listener('active'));
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);

    act(() => {
      endOp2();
    });
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledWith(42, opToken2);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(3);
    const token3 = iosMod.markMainUIReadyWithToken.mock.calls[2][3];
    expect(token3).not.toBe(token2);

    // 3. Late rejection after op3 already ended and replacement op4 is active:
    //    revokes only op3's token3, leaves replacement op4 active, and does not affect token4/token5.
    let endOp3!: () => void;
    act(() => {
      endOp3 =
        controllerRef.current?.beginInteractiveOperation({
          maxDurationMs: 65_000,
        }) ?? (() => undefined);
    });
    const opToken3 = iosMod.beginInteractiveOperation.mock.calls[2][3];

    act(() => {
      endOp3();
    });
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledWith(42, opToken3);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(4);
    const token4 = iosMod.markMainUIReadyWithToken.mock.calls[3][3];
    expect(token4).not.toBe(token3);

    let endOp4!: () => void;
    await act(async () => {
      endOp4 =
        controllerRef.current?.beginInteractiveOperation({
          maxDurationMs: 65_000,
        }) ?? (() => undefined);
      await Promise.resolve();
    });
    const opToken4 = iosMod.beginInteractiveOperation.mock.calls[3][3];

    // Late reject of op3 revokes only token3 and never clears opToken4 or revokes token4.
    await act(async () => {
      rejectBegin3(new Error('late bridge rejection'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(42, token3);
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalledWith(42, token4);

    // Calling stale endOp3() does not affect active op4 or republish early.
    act(() => {
      endOp3();
    });
    expect(iosMod.endInteractiveOperation).not.toHaveBeenCalledWith(
      42,
      opToken4,
    );
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(4);

    // Cleanup of replacement op4 still ends opToken4 and republishes fresh token5.
    act(() => {
      endOp4();
    });
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledWith(42, opToken4);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(5);
    const token5 = iosMod.markMainUIReadyWithToken.mock.calls[4][3];
    expect(token5).not.toBe(token4);

    unmount();
  });

  describe('pending generation interactive operations', () => {
    const POSITIVE_LAYOUT = {
      nativeEvent: { layout: { width: 390, height: 844 } },
    };
    const ZERO_LAYOUT = {
      nativeEvent: { layout: { width: 0, height: 0 } },
    };

    function createDeferredIOSModule(
      options: {
        includeInteractiveOperations?: boolean;
        reportAccepted?: boolean;
        beginAccepted?: boolean;
      } = {},
    ) {
      const {
        includeInteractiveOperations = true,
        reportAccepted = true,
        beginAccepted = true,
      } = options;
      const callOrder: string[] = [];
      let resolveGeneration!: (value: number | null) => void;
      let rejectGeneration!: (err: Error) => void;

      const mod = {
        markMainUIReady: jest.fn(async () => reportAccepted),
        markMainUIReadyWithToken: jest.fn<
          Promise<boolean>,
          [number, string, boolean, string]
        >(async (_gen, _source, _ready, token) => {
          callOrder.push(`report:${token}`);
          return reportAccepted;
        }),
        revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
          async (_gen, token) => {
            callOrder.push(`revoke:${token}`);
            return true;
          },
        ),
        ...(includeInteractiveOperations
          ? {
              beginInteractiveOperation: jest.fn<
                Promise<boolean>,
                [number, string, string, string, number]
              >(async (_gen, _source, sourceToken, opToken) => {
                callOrder.push(`begin:${sourceToken}->${opToken}`);
                return beginAccepted;
              }),
              endInteractiveOperation: jest.fn<
                Promise<boolean>,
                [number, string]
              >(async (_gen, opToken) => {
                callOrder.push(`end:${opToken}`);
                return true;
              }),
            }
          : {}),
        getRuntimeGeneration: jest.fn<Promise<number | null>, []>(
          () =>
            new Promise<number | null>((resolve, reject) => {
              resolveGeneration = resolve;
              rejectGeneration = reject;
            }),
        ),
      };

      return {
        mod,
        callOrder,
        resolveGeneration: (value: number | null) => resolveGeneration(value),
        rejectGeneration: (err: Error) => rejectGeneration(err),
      };
    }

    function renderPendingOpHook(
      mod: Record<string, jest.Mock>,
      source = 'AppResetStartupGate',
    ) {
      mockState.nativeModules = { OneKeyBootRecovery: mod };
      const controllerRef: MutableRefObject<IBootRecoveryInteractiveOperationController | null> =
        { current: null };
      let inheritedVisible = true;

      const hook = renderHook(
        ({ canReport }: { canReport: boolean }) =>
          useIOSBootRecoveryMainUILayout({
            source,
            enabled: true,
            canReport,
            operationControllerRef: controllerRef,
          }),
        {
          initialProps: { canReport: true },
          wrapper: ({ children }: PropsWithChildren) =>
            createElement(
              IOSBootRecoveryMainUIVisibilityProvider,
              { visible: inheritedVisible },
              children,
            ),
        },
      );

      return {
        ...hook,
        controllerRef,
        firePositiveLayout: () => hook.result.current?.(POSITIVE_LAYOUT),
        fireZeroLayout: () => hook.result.current?.(ZERO_LAYOUT),
        setVisible: (visible: boolean, canReport = false) => {
          inheritedVisible = visible;
          hook.rerender({ canReport });
        },
      };
    }

    async function flushMicrotasks(turns = 4) {
      await act(async () => {
        for (let i = 0; i < turns; i += 1) {
          await Promise.resolve();
        }
      });
    }

    it('buffers a single pending click, deducts monotonic performance.now() elapsed time even if Date.now moves backward, dispatches FIFO report+begin, and handles cached-Promise microtask mounts', async () => {
      jest.useFakeTimers();
      try {
        const { mod, callOrder, resolveGeneration } = createDeferredIOSModule();
        const hook = renderPendingOpHook(mod);

        act(() => {
          hook.firePositiveLayout();
        });
        expect(mod.markMainUIReadyWithToken).not.toHaveBeenCalled();

        // Duplicate click before commit is ignored (single pending intent).
        let endOp1!: () => void;
        let endOpDuplicate!: () => void;
        act(() => {
          endOp1 =
            hook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 60_000,
            }) ?? (() => undefined);
          endOpDuplicate =
            hook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 10_000,
            }) ?? (() => undefined);
          hook.rerender({ canReport: false });
        });
        expect(mod.markMainUIReadyWithToken).not.toHaveBeenCalled();
        expect(mod.beginInteractiveOperation).not.toHaveBeenCalled();

        // Advance monotonic clock by 4s while shifting wall-clock Date.now() backwards by 10s;
        // remaining duration must reflect monotonic elapsed time (56_000), not extended wall time.
        const wallClockNow = Date.now();
        act(() => {
          jest.advanceTimersByTime(4000);
          jest.setSystemTime(wallClockNow - 10_000);
        });

        resolveGeneration(51);
        await flushMicrotasks(2);

        expect(mod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
        expect(mod.beginInteractiveOperation).toHaveBeenCalledTimes(1);
        const syntheticToken = mod.markMainUIReadyWithToken.mock.calls[0][3];
        const opToken = mod.beginInteractiveOperation!.mock.calls[0][3];
        expect(mod.markMainUIReadyWithToken).toHaveBeenCalledWith(
          51,
          'AppResetStartupGate',
          true,
          syntheticToken,
        );
        expect(mod.beginInteractiveOperation).toHaveBeenCalledWith(
          51,
          'AppResetStartupGate',
          syntheticToken,
          opToken,
          56_000,
        );
        expect(callOrder).toEqual([
          `report:${syntheticToken}`,
          `begin:${syntheticToken}->${opToken}`,
        ]);
        expect(mod.revokeMainUIReady).not.toHaveBeenCalled();

        // Stale duplicate cleanup is a no-op; real cleanup revokes synthetic token + ends op before fresh report.
        act(() => {
          endOpDuplicate();
          hook.rerender({ canReport: true });
        });
        expect(mod.endInteractiveOperation).not.toHaveBeenCalled();
        expect(mod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);

        callOrder.length = 0;
        act(() => {
          endOp1();
        });
        const freshToken = mod.markMainUIReadyWithToken.mock.calls[1][3];
        expect(freshToken).not.toBe(syntheticToken);
        expect(callOrder).toEqual([
          `revoke:${syntheticToken}`,
          `end:${opToken}`,
          `report:${freshToken}`,
        ]);
        hook.unmount();

        // Second mount reusing the same module hits cached resolved Promise microtask race:
        // synchronous layout + click before microtasks flush still hands off via pending path.
        callOrder.length = 0;
        const cachedHook = renderPendingOpHook(mod);
        let endCachedOp!: () => void;
        act(() => {
          cachedHook.firePositiveLayout();
          endCachedOp =
            cachedHook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 30_000,
            }) ?? (() => undefined);
          cachedHook.rerender({ canReport: false });
        });
        await flushMicrotasks(2);

        expect(mod.getRuntimeGeneration).toHaveBeenCalledTimes(1);
        const cachedSyntheticToken =
          mod.markMainUIReadyWithToken.mock.calls[2][3];
        const cachedOpToken = mod.beginInteractiveOperation!.mock.calls[1][3];
        expect(mod.beginInteractiveOperation).toHaveBeenLastCalledWith(
          51,
          'AppResetStartupGate',
          cachedSyntheticToken,
          cachedOpToken,
          30_000,
        );
        expect(callOrder).toEqual([
          `report:${cachedSyntheticToken}`,
          `begin:${cachedSyntheticToken}->${cachedOpToken}`,
        ]);

        callOrder.length = 0;
        cachedHook.unmount();
        expect(callOrder).toEqual([
          `revoke:${cachedSyntheticToken}`,
          `end:${cachedOpToken}`,
        ]);
        endCachedOp();
      } finally {
        jest.useRealTimers();
      }
    });

    it.each(['hide', 'zero-layout', 'unmount'] as const)(
      'synchronously revokes synthetic token and ends op on post-dispatch %s',
      async (trigger) => {
        const { mod, callOrder, resolveGeneration } = createDeferredIOSModule();
        const hook = renderPendingOpHook(
          mod,
          'NativeStorageBootstrapErrorScreen',
        );

        act(() => {
          hook.firePositiveLayout();
          hook.controllerRef.current?.beginInteractiveOperation({
            maxDurationMs: 90_000,
          });
          hook.rerender({ canReport: false });
        });
        resolveGeneration(52);
        await flushMicrotasks(2);

        const syntheticToken = mod.markMainUIReadyWithToken.mock.calls[0][3];
        const opToken = mod.beginInteractiveOperation!.mock.calls[0][3];
        callOrder.length = 0;

        act(() => {
          if (trigger === 'hide') hook.setVisible(false, false);
          else if (trigger === 'zero-layout') hook.fireZeroLayout();
          else hook.unmount();
        });

        expect(callOrder).toEqual([
          `revoke:${syntheticToken}`,
          `end:${opToken}`,
        ]);
        if (trigger !== 'unmount') hook.unmount();
      },
    );

    it.each([
      'fast-end-disabled',
      'fast-end-restored',
      'hide',
      'unmount',
      'zero-layout',
    ] as const)(
      'does not dispatch a pending lease when %s happens before generation resolves',
      async (trigger) => {
        const { mod, resolveGeneration } = createDeferredIOSModule();
        const hook = renderPendingOpHook(
          mod,
          'NativeStorageBootstrapErrorScreen',
        );

        let endOp!: () => void;
        act(() => {
          hook.firePositiveLayout();
          endOp =
            hook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 90_000,
            }) ?? (() => undefined);
          hook.rerender({ canReport: false });
        });

        act(() => {
          if (trigger === 'fast-end-disabled') {
            endOp();
          } else if (trigger === 'fast-end-restored') {
            endOp();
            hook.rerender({ canReport: true });
          } else if (trigger === 'hide') {
            hook.setVisible(false, false);
          } else if (trigger === 'unmount') {
            hook.unmount();
          } else {
            hook.fireZeroLayout();
            // Regrowing while still working must not resurrect the cancelled pending intent.
            hook.firePositiveLayout();
          }
        });

        resolveGeneration(60);
        await flushMicrotasks(2);

        expect(mod.beginInteractiveOperation).not.toHaveBeenCalled();
        expect(mod.revokeMainUIReady).not.toHaveBeenCalled();
        expect(mod.endInteractiveOperation).not.toHaveBeenCalled();
        expect(mod.markMainUIReadyWithToken).toHaveBeenCalledTimes(
          trigger === 'fast-end-restored' ? 1 : 0,
        );
        if (trigger !== 'unmount') hook.unmount();
      },
    );

    it('tombstones synthetic token + op on out-of-order end before native settlement, revokes once on report/begin refusal, and skips expired pending leases without minting readiness', async () => {
      jest.useFakeTimers();
      try {
        // 1. Out-of-order end right after dispatch while report/begin promises are still unsettled.
        {
          let resolveReport!: (accepted: boolean) => void;
          let resolveBegin!: (accepted: boolean) => void;
          const { mod, callOrder, resolveGeneration } =
            createDeferredIOSModule();
          mod.markMainUIReadyWithToken.mockImplementationOnce(
            () =>
              new Promise<boolean>((resolve) => {
                resolveReport = resolve;
              }),
          );
          mod.beginInteractiveOperation!.mockImplementationOnce(
            () =>
              new Promise<boolean>((resolve) => {
                resolveBegin = resolve;
              }),
          );

          const hook = renderPendingOpHook(mod);
          let endOp!: () => void;
          act(() => {
            hook.firePositiveLayout();
            endOp =
              hook.controllerRef.current?.beginInteractiveOperation({
                maxDurationMs: 60_000,
              }) ?? (() => undefined);
            hook.rerender({ canReport: false });
          });

          resolveGeneration(70);
          await flushMicrotasks(2);
          const synToken = mod.markMainUIReadyWithToken.mock.calls[0][3];
          const opToken = mod.beginInteractiveOperation!.mock.calls[0][3];

          act(() => {
            endOp();
          });
          expect(callOrder).toEqual([`revoke:${synToken}`, `end:${opToken}`]);

          resolveReport(false);
          resolveBegin(false);
          await flushMicrotasks(2);
          expect(mod.revokeMainUIReady).toHaveBeenCalledTimes(1);
          expect(mod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
          hook.unmount();
        }

        // 2. Refused report + begin revokes synthetic token once and keeps readiness gated until endOp.
        {
          const { mod, resolveGeneration } = createDeferredIOSModule({
            reportAccepted: false,
            beginAccepted: false,
          });
          const hook = renderPendingOpHook(
            mod,
            'NativeStorageBootstrapErrorScreen',
          );
          let endOp!: () => void;
          act(() => {
            hook.firePositiveLayout();
            endOp =
              hook.controllerRef.current?.beginInteractiveOperation({
                maxDurationMs: 60_000,
              }) ?? (() => undefined);
          });

          resolveGeneration(71);
          await flushMicrotasks();
          const synToken = mod.markMainUIReadyWithToken.mock.calls[0][3];
          expect(mod.revokeMainUIReady).toHaveBeenCalledTimes(1);
          expect(mod.revokeMainUIReady).toHaveBeenCalledWith(71, synToken);

          act(() => {
            hook.firePositiveLayout();
            emitAppState('active');
          });
          expect(mod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);

          act(() => {
            endOp();
          });
          expect(mod.endInteractiveOperation).toHaveBeenCalledTimes(1);
          expect(mod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
          expect(mod.markMainUIReadyWithToken.mock.calls[1][3]).not.toBe(
            synToken,
          );
          hook.unmount();
        }

        // 3. Expired pending lease before generation resolves dispatches nothing and does not mint readiness.
        {
          const { mod, resolveGeneration } = createDeferredIOSModule();
          const hook = renderPendingOpHook(
            mod,
            'NativeStorageBootstrapErrorScreen',
          );
          let endOp!: () => void;
          act(() => {
            hook.firePositiveLayout();
            endOp =
              hook.controllerRef.current?.beginInteractiveOperation({
                maxDurationMs: 15_000,
              }) ?? (() => undefined);
          });

          act(() => {
            jest.advanceTimersByTime(15_000);
          });
          resolveGeneration(72);
          await flushMicrotasks(2);

          expect(mod.markMainUIReadyWithToken).not.toHaveBeenCalled();
          expect(mod.beginInteractiveOperation).not.toHaveBeenCalled();

          act(() => {
            hook.firePositiveLayout();
            emitAppState('active');
          });
          expect(mod.markMainUIReadyWithToken).not.toHaveBeenCalled();

          act(() => {
            endOp();
          });
          expect(mod.endInteractiveOperation).not.toHaveBeenCalled();
          expect(mod.revokeMainUIReady).not.toHaveBeenCalled();
          expect(mod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
          hook.unmount();
        }
      } finally {
        jest.useRealTimers();
      }
    });

    it('retries a failed pending generation once even while canReport=false, bounds total failure, and preserves legacy / no-layout non-blocking behavior', async () => {
      jest.useFakeTimers();
      try {
        // 1. Transient failure retries once while canReport=false and deducts full elapsed monotonic time.
        {
          let resolveRetry!: (value: number | null) => void;
          const { mod, rejectGeneration } = createDeferredIOSModule();
          const hook = renderPendingOpHook(mod);
          mod.getRuntimeGeneration.mockImplementationOnce(
            () =>
              new Promise<number | null>((resolve) => {
                resolveRetry = resolve;
              }),
          );
          act(() => {
            hook.firePositiveLayout();
            hook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 350_000,
            });
            hook.rerender({ canReport: false });
            jest.advanceTimersByTime(1000);
          });

          rejectGeneration(new Error('transient generation error'));
          await flushMicrotasks();
          expect(mod.getRuntimeGeneration).toHaveBeenCalledTimes(2);
          expect(mod.beginInteractiveOperation).not.toHaveBeenCalled();

          act(() => {
            jest.advanceTimersByTime(2000);
          });
          resolveRetry(81);
          await flushMicrotasks();
          expect(mod.beginInteractiveOperation).toHaveBeenCalledWith(
            81,
            'AppResetStartupGate',
            mod.markMainUIReadyWithToken.mock.calls[0][3],
            expect.stringMatching(/^AppResetStartupGate#op/),
            347_000,
          );
          hook.unmount();
        }

        // 2. Total failure (null + 0) bounds to 2 calls and still allows later normal recovery.
        {
          const { mod, resolveGeneration } = createDeferredIOSModule();
          const hook = renderPendingOpHook(mod);
          mod.getRuntimeGeneration
            .mockResolvedValueOnce(0)
            .mockResolvedValueOnce(82);
          let endOp!: () => void;
          act(() => {
            hook.firePositiveLayout();
            endOp =
              hook.controllerRef.current?.beginInteractiveOperation({
                maxDurationMs: 60_000,
              }) ?? (() => undefined);
            hook.rerender({ canReport: false });
          });

          resolveGeneration(null);
          await flushMicrotasks(6);
          expect(mod.getRuntimeGeneration).toHaveBeenCalledTimes(2);
          expect(mod.markMainUIReadyWithToken).not.toHaveBeenCalled();
          expect(mod.beginInteractiveOperation).not.toHaveBeenCalled();

          act(() => {
            endOp();
            hook.rerender({ canReport: true });
          });
          await flushMicrotasks(6);
          expect(mod.endInteractiveOperation).not.toHaveBeenCalled();
          expect(mod.getRuntimeGeneration).toHaveBeenCalledTimes(3);
          expect(mod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
            82,
            'AppResetStartupGate',
            true,
            expect.stringMatching(/^AppResetStartupGate#/),
          );
          hook.unmount();
        }

        // 3. Old native (missing beginInteractiveOperation) and click-before-layout never buffer a lease.
        {
          const { mod: legacyMod, resolveGeneration } = createDeferredIOSModule(
            { includeInteractiveOperations: false },
          );
          const legacyHook = renderPendingOpHook(legacyMod);
          act(() => {
            legacyHook.firePositiveLayout();
            legacyHook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 60_000,
            });
            legacyHook.rerender({ canReport: false });
          });
          resolveGeneration(83);
          await flushMicrotasks(2);
          expect(legacyMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
          legacyHook.rerender({ canReport: true });
          expect(legacyMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
          legacyHook.unmount();
        }

        {
          const { mod: noLayoutMod, resolveGeneration } =
            createDeferredIOSModule();
          const noLayoutHook = renderPendingOpHook(noLayoutMod);
          act(() => {
            noLayoutHook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 60_000,
            });
            noLayoutHook.rerender({ canReport: false });
            noLayoutHook.firePositiveLayout();
          });
          resolveGeneration(84);
          await flushMicrotasks(2);
          expect(noLayoutMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
          expect(noLayoutMod.beginInteractiveOperation).not.toHaveBeenCalled();
          noLayoutHook.unmount();
        }
      } finally {
        jest.useRealTimers();
      }
    });

    it('tracks active-only monotonic elapsed time across background, defers inactive generation resolution, and revokes existing token on inactive click', async () => {
      jest.useFakeTimers();
      try {
        // 1. 75s background deducts only 3s active (2s before + 1s after), keeps single AppState listener until granted.
        {
          const { mod, callOrder, resolveGeneration } =
            createDeferredIOSModule();
          const hook = renderPendingOpHook(
            mod,
            'NativeStorageBootstrapErrorScreen',
          );
          act(() => {
            hook.firePositiveLayout();
            hook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 65_000,
            });
            hook.rerender({ canReport: false });
          });
          expect(mockState.appStateListeners.size).toBe(1);

          act(() => {
            jest.advanceTimersByTime(2000);
            emitAppState('inactive');
            emitAppState('background');
            jest.advanceTimersByTime(75_000);
            emitAppState('active');
            jest.advanceTimersByTime(1000);
          });

          resolveGeneration(91);
          await flushMicrotasks(4);

          expect(mod.beginInteractiveOperation).toHaveBeenCalledTimes(1);
          const synToken = mod.markMainUIReadyWithToken.mock.calls[0][3];
          const opToken = mod.beginInteractiveOperation!.mock.calls[0][3];
          expect(mod.beginInteractiveOperation).toHaveBeenCalledWith(
            91,
            'NativeStorageBootstrapErrorScreen',
            synToken,
            opToken,
            62_000,
          );
          expect(callOrder).toEqual([
            `report:${synToken}`,
            `begin:${synToken}->${opToken}`,
          ]);
          expect(mockState.appStateListeners.size).toBe(0);
          hook.unmount();
        }

        // 2. Generation resolves while backgrounded -> waits for active without dispatching while inactive.
        {
          const { mod, resolveGeneration } = createDeferredIOSModule();
          const hook = renderPendingOpHook(
            mod,
            'NativeStorageBootstrapErrorScreen',
          );
          act(() => {
            hook.firePositiveLayout();
            hook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 65_000,
            });
            hook.rerender({ canReport: false });
            jest.advanceTimersByTime(2000);
            emitAppState('background');
          });

          resolveGeneration(92);
          await flushMicrotasks(4);
          expect(mod.markMainUIReadyWithToken).not.toHaveBeenCalled();
          expect(mod.beginInteractiveOperation).not.toHaveBeenCalled();

          act(() => {
            jest.advanceTimersByTime(75_000);
            emitAppState('active');
          });
          await flushMicrotasks(4);
          expect(mod.beginInteractiveOperation).toHaveBeenCalledWith(
            92,
            'NativeStorageBootstrapErrorScreen',
            mod.markMainUIReadyWithToken.mock.calls[0][3],
            expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
            63_000,
          );
          expect(mockState.appStateListeners.size).toBe(0);
          hook.unmount();
        }

        // 3. Known generation + click while AppState is already inactive revokes existing token and waits for active.
        {
          const { mod, resolveGeneration } = createDeferredIOSModule();
          const hook = renderPendingOpHook(mod);
          resolveGeneration(93);
          await flushMicrotasks(2);
          act(() => {
            hook.firePositiveLayout();
          });
          const initialToken = mod.markMainUIReadyWithToken.mock.calls[0][3];

          act(() => {
            emitAppState('inactive');
            hook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 60_000,
            });
            hook.rerender({ canReport: false });
          });
          expect(mod.revokeMainUIReady).toHaveBeenCalledWith(93, initialToken);
          expect(mod.beginInteractiveOperation).not.toHaveBeenCalled();

          act(() => {
            jest.advanceTimersByTime(40_000);
            emitAppState('active');
          });
          await flushMicrotasks(4);
          const freshToken = mod.markMainUIReadyWithToken.mock.calls[1][3];
          expect(freshToken).not.toBe(initialToken);
          expect(mod.beginInteractiveOperation).toHaveBeenCalledWith(
            93,
            'AppResetStartupGate',
            freshToken,
            expect.stringMatching(/^AppResetStartupGate#op/),
            60_000,
          );
          hook.unmount();
        }
      } finally {
        jest.useRealTimers();
      }
    });

    it('retries in-flight resign-active denial on reactivation or rapid flicker with fresh source token and same op token, and never retries once accepted', async () => {
      jest.useFakeTimers();
      try {
        // 1. Direct handoff denied after observed inactive -> retries on active with remaining active time; accepted lease does not re-dispatch on later resume.
        {
          let resolveBegin1!: (accepted: boolean) => void;
          let resolveBegin2!: (accepted: boolean) => void;
          const { mod, callOrder, resolveGeneration } =
            createDeferredIOSModule();
          mod
            .beginInteractiveOperation!.mockImplementationOnce(
              (_gen, _source, sourceToken, opToken) => {
                callOrder.push(`begin:${sourceToken}->${opToken}`);
                return new Promise<boolean>((resolve) => {
                  resolveBegin1 = resolve;
                });
              },
            )
            .mockImplementationOnce((_gen, _source, sourceToken, opToken) => {
              callOrder.push(`begin:${sourceToken}->${opToken}`);
              return new Promise<boolean>((resolve) => {
                resolveBegin2 = resolve;
              });
            });

          const hook = renderPendingOpHook(mod);
          resolveGeneration(94);
          await flushMicrotasks(2);
          act(() => {
            hook.firePositiveLayout();
          });
          const token1 = mod.markMainUIReadyWithToken.mock.calls[0][3];

          act(() => {
            hook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 350_000,
            });
            hook.rerender({ canReport: false });
            jest.advanceTimersByTime(1000);
            emitAppState('inactive');
          });
          const opToken = mod.beginInteractiveOperation!.mock.calls[0][3];
          expect(mockState.appStateListeners.size).toBe(1);

          resolveBegin1(false);
          await flushMicrotasks(4);
          expect(mod.revokeMainUIReady).toHaveBeenCalledWith(94, token1);
          expect(mod.endInteractiveOperation).not.toHaveBeenCalled();
          expect(mod.beginInteractiveOperation).toHaveBeenCalledTimes(1);

          callOrder.length = 0;
          act(() => {
            jest.advanceTimersByTime(60_000);
            emitAppState('active');
          });
          expect(mod.beginInteractiveOperation).toHaveBeenCalledTimes(2);
          const token2 = mod.markMainUIReadyWithToken.mock.calls[1][3];
          expect(token2).not.toBe(token1);
          expect(mod.beginInteractiveOperation).toHaveBeenLastCalledWith(
            94,
            'AppResetStartupGate',
            token2,
            opToken,
            349_000,
          );
          expect(callOrder).toEqual([
            `report:${token2}`,
            `begin:${token2}->${opToken}`,
          ]);

          resolveBegin2(true);
          await flushMicrotasks(4);
          expect(mockState.appStateListeners.size).toBe(0);

          // Native now owns suspend/resume for the accepted lease: subsequent background/resume must not re-dispatch.
          act(() => {
            emitAppState('inactive');
            emitAppState('background');
            emitAppState('active');
          });
          await flushMicrotasks(2);
          expect(mod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
          expect(mod.beginInteractiveOperation).toHaveBeenCalledTimes(2);
          hook.unmount();
        }

        // 2. Rapid inactive -> active flicker before begin1 resolves false retries immediately once, then stops on active-state false.
        {
          let resolveBegin1!: (accepted: boolean) => void;
          let resolveBegin2!: (accepted: boolean) => void;
          const { mod, resolveGeneration } = createDeferredIOSModule();
          mod
            .beginInteractiveOperation!.mockImplementationOnce(
              () =>
                new Promise<boolean>((resolve) => {
                  resolveBegin1 = resolve;
                }),
            )
            .mockImplementationOnce(
              () =>
                new Promise<boolean>((resolve) => {
                  resolveBegin2 = resolve;
                }),
            );

          const hook = renderPendingOpHook(mod);
          resolveGeneration(95);
          await flushMicrotasks(2);
          act(() => {
            hook.firePositiveLayout();
            hook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 60_000,
            });
            hook.rerender({ canReport: false });
            jest.advanceTimersByTime(1000);
            emitAppState('inactive');
            jest.advanceTimersByTime(5000);
            emitAppState('active');
            jest.advanceTimersByTime(500);
          });
          const opToken = mod.beginInteractiveOperation!.mock.calls[0][3];

          resolveBegin1(false);
          await flushMicrotasks(4);
          expect(mod.beginInteractiveOperation).toHaveBeenCalledTimes(2);
          expect(mod.beginInteractiveOperation).toHaveBeenLastCalledWith(
            95,
            'AppResetStartupGate',
            mod.markMainUIReadyWithToken.mock.calls[1][3],
            opToken,
            58_500,
          );

          // Active-state false on retry stops immediately (no infinite loop).
          resolveBegin2(false);
          await flushMicrotasks(4);
          expect(mod.beginInteractiveOperation).toHaveBeenCalledTimes(2);
          expect(mockState.appStateListeners.size).toBe(0);
          hook.unmount();
        }
      } finally {
        jest.useRealTimers();
      }
    });

    it.each(['active-false', 'report-declined-late', 'bridge-error'] as const)(
      'does not retry on terminal %s decline even after subsequent background/active',
      async (mode) => {
        let resolveReport!: (accepted: boolean) => void;
        let resolveBegin!: (accepted: boolean) => void;
        let rejectBegin!: (err: Error) => void;
        const { mod, resolveGeneration } = createDeferredIOSModule();

        if (mode === 'report-declined-late') {
          mod.markMainUIReadyWithToken.mockImplementationOnce(
            () =>
              new Promise<boolean>((resolve) => {
                resolveReport = resolve;
              }),
          );
        }
        mod.beginInteractiveOperation!.mockImplementationOnce(
          () =>
            new Promise<boolean>((resolve, reject) => {
              resolveBegin = resolve;
              rejectBegin = reject;
            }),
        );

        const hook = renderPendingOpHook(
          mod,
          'NativeStorageBootstrapErrorScreen',
        );
        if (mode !== 'report-declined-late') {
          resolveGeneration(96);
          await flushMicrotasks(2);
        }
        act(() => {
          hook.firePositiveLayout();
          hook.controllerRef.current?.beginInteractiveOperation({
            maxDurationMs: 60_000,
          });
          hook.rerender({ canReport: false });
        });
        if (mode === 'report-declined-late') {
          resolveGeneration(96);
          await flushMicrotasks(2);
        }

        if (mode === 'active-false') {
          resolveBegin(false);
          await flushMicrotasks(4);
          expect(mockState.appStateListeners.size).toBe(0);
          act(() => {
            emitAppState('inactive');
            emitAppState('active');
          });
        } else if (mode === 'report-declined-late') {
          // Even when inactive is observed and begin resolves false BEFORE report settles false,
          // waiting for reportMainUIReady blocks retry.
          act(() => {
            emitAppState('inactive');
          });
          resolveBegin(false);
          await flushMicrotasks(2);
          resolveReport(false);
          await flushMicrotasks(4);
          expect(mockState.appStateListeners.size).toBe(0);
          act(() => {
            emitAppState('active');
          });
        } else {
          act(() => {
            emitAppState('inactive');
          });
          rejectBegin(new Error('bridge failed'));
          await flushMicrotasks(4);
          expect(mockState.appStateListeners.size).toBe(0);
          act(() => {
            emitAppState('active');
          });
        }

        await flushMicrotasks(2);
        expect(mod.beginInteractiveOperation).toHaveBeenCalledTimes(1);
        hook.unmount();
      },
    );

    it.each(['end', 'hide', 'zero-layout', 'unmount'] as const)(
      'cancels pending retry cleanly on %s while waiting for reactivation',
      async (trigger) => {
        let resolveBegin!: (accepted: boolean) => void;
        const { mod, resolveGeneration } = createDeferredIOSModule();
        mod.beginInteractiveOperation!.mockImplementationOnce(
          () =>
            new Promise<boolean>((resolve) => {
              resolveBegin = resolve;
            }),
        );

        const hook = renderPendingOpHook(mod);
        resolveGeneration(97);
        await flushMicrotasks(2);
        let endOp!: () => void;
        act(() => {
          hook.firePositiveLayout();
          endOp =
            hook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 60_000,
            }) ?? (() => undefined);
          hook.rerender({ canReport: false });
          emitAppState('inactive');
        });
        const token1 = mod.markMainUIReadyWithToken.mock.calls[0][3];
        const opToken = mod.beginInteractiveOperation!.mock.calls[0][3];

        resolveBegin(false);
        await flushMicrotasks(4);
        expect(mod.revokeMainUIReady).toHaveBeenCalledTimes(1);
        expect(mod.revokeMainUIReady).toHaveBeenCalledWith(97, token1);

        act(() => {
          if (trigger === 'end') endOp();
          else if (trigger === 'hide') hook.setVisible(false, false);
          else if (trigger === 'zero-layout') hook.fireZeroLayout();
          else hook.unmount();
        });
        expect(mod.endInteractiveOperation).toHaveBeenCalledWith(97, opToken);
        expect(mod.revokeMainUIReady).toHaveBeenCalledTimes(1);
        expect(mockState.appStateListeners.size).toBe(0);

        act(() => {
          emitAppState('active');
        });
        await flushMicrotasks(2);
        expect(mod.beginInteractiveOperation).toHaveBeenCalledTimes(1);
        if (trigger !== 'unmount') hook.unmount();
      },
    );

    it('stops retrying once cumulative active-only allowance is exhausted while keeping readiness gated until endOp', async () => {
      jest.useFakeTimers();
      try {
        let resolveBegin!: (accepted: boolean) => void;
        const { mod, resolveGeneration } = createDeferredIOSModule();
        mod.beginInteractiveOperation!.mockImplementationOnce(
          () =>
            new Promise<boolean>((resolve) => {
              resolveBegin = resolve;
            }),
        );

        const hook = renderPendingOpHook(
          mod,
          'NativeStorageBootstrapErrorScreen',
        );
        let endOp!: () => void;
        act(() => {
          hook.firePositiveLayout();
          endOp =
            hook.controllerRef.current?.beginInteractiveOperation({
              maxDurationMs: 15_000,
            }) ?? (() => undefined);
          hook.rerender({ canReport: false });
          jest.advanceTimersByTime(10_000);
          emitAppState('background');
          jest.advanceTimersByTime(60_000);
          emitAppState('active');
        });

        resolveGeneration(98);
        await flushMicrotasks(2);
        expect(mod.beginInteractiveOperation).toHaveBeenCalledWith(
          98,
          'NativeStorageBootstrapErrorScreen',
          mod.markMainUIReadyWithToken.mock.calls[0][3],
          expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
          5000,
        );

        act(() => {
          jest.advanceTimersByTime(5000);
          emitAppState('inactive');
        });
        resolveBegin(false);
        await flushMicrotasks(4);

        act(() => {
          jest.advanceTimersByTime(30_000);
          emitAppState('active');
        });
        await flushMicrotasks(2);
        expect(mod.beginInteractiveOperation).toHaveBeenCalledTimes(1);
        expect(mockState.appStateListeners.size).toBe(0);

        // Readiness remains blocked until explicit endOp().
        act(() => {
          hook.rerender({ canReport: true });
        });
        expect(mod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
        act(() => {
          endOp();
        });
        expect(mod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
        hook.unmount();
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
