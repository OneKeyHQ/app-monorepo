/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { AppResetStartupGate } from '.';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IBootRecoveryLayoutEvent } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';

const mockState: {
  nativeModules: { OneKeyBootRecovery?: Record<string, jest.Mock> };
  lastGateOnLayout: ((event: IBootRecoveryLayoutEvent) => void) | undefined;
} = {
  nativeModules: {},
  lastGateOnLayout: undefined,
};

const mockGetRuntimeProfile = jest.fn<Promise<{ kind: string }>, []>();
const mockGetInterruptedAppResetId = jest.fn<Promise<string | undefined>, []>();
const mockResumeInterruptedAppReset = jest.fn<Promise<boolean>, [string]>();
const mockCancelInterruptedAppReset = jest.fn<Promise<boolean>, [string]>();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en-US',
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  AppState: {
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
  NativeModules: {
    get OneKeyBootRecovery() {
      return mockState.nativeModules.OneKeyBootRecovery;
    },
  },
}));

jest.mock('@onekeyfe/react-native-device-utils', () => ({
  deviceUtils: {
    getDeviceInfo: jest.fn(),
  },
}));

jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
}));

jest.mock('@onekeyhq/shared/src/modules/BootRecovery', () =>
  jest.requireActual<
    typeof import('@onekeyhq/shared/src/modules/BootRecovery/index.native')
  >('@onekeyhq/shared/src/modules/BootRecovery/index.native'),
);

jest.mock(
  '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout',
  () =>
    jest.requireActual<
      typeof import('@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout.native')
    >(
      '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout.native',
    ),
);

jest.mock('@onekeyhq/components', () => ({
  Button: ({
    children,
    disabled,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    disabled?: boolean;
    onPress?: () => void;
    testID?: string;
  }) => (
    <button
      type="button"
      data-testid={testID}
      disabled={disabled}
      onClick={onPress}
    >
      {children}
    </button>
  ),
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  Splash: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Toast: {},
  YStack: ({
    children,
    onLayout,
  }: {
    children?: ReactNode;
    onLayout?: (event: IBootRecoveryLayoutEvent) => void;
  }) => {
    mockState.lastGateOnLayout = onLayout;
    return <div data-testid="app-reset-gate-root">{children}</div>;
  },
}));

jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeProfile: () => mockGetRuntimeProfile(),
  },
}));

jest.mock('../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      getInterruptedAppResetId: () => mockGetInterruptedAppResetId(),
      resumeInterruptedAppReset: (id: string) =>
        mockResumeInterruptedAppReset(id),
      cancelInterruptedAppReset: (id: string) =>
        mockCancelInterruptedAppReset(id),
    },
  },
}));

jest.mock('../components/GlobalJotaiReady', () => ({
  GlobalJotaiReady: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
}));
jest.mock('../components/OneKeyAuth/supabase/SupabaseAuthProvider', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('../components/SystemLocaleTracker', () => ({
  SystemLocaleTracker: () => null,
}));
jest.mock('./Container', () => ({
  Container: () => null,
}));
jest.mock('./Container/ColdStartByNotification', () => ({
  ColdStartByNotification: {},
}));
jest.mock('./Container/NetworkReachabilityTracker', () => ({
  NetworkReachabilityTracker: () => null,
}));
jest.mock('./KeyboardProvider', () => ({
  KeyboardProvider: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
}));
jest.mock('./navigateModalFromBackground', () => ({
  navigateModalFromBackground: jest.fn(),
}));
jest.mock('./SplashProvider', () => ({
  SplashProvider: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
}));
jest.mock('./ThemeProvider', () => ({
  ThemeProvider: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
}));

function createIOSNativeModuleMock(
  generation = 3,
  { includeInteractiveOperations = true } = {},
) {
  return {
    getRuntimeGeneration: jest.fn(async () => generation),
    getRuntimeGenerationForRuntime: jest.fn(async () => generation),
    markMainUIReady: jest.fn(async () => true),
    markMainUIReadyWithToken: jest.fn<
      Promise<boolean>,
      [number, string, boolean, string]
    >(async () => true),
    revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
      async () => true,
    ),
    ...(includeInteractiveOperations
      ? {
          beginInteractiveOperation: jest.fn<
            Promise<boolean>,
            [number, string, string, string, number]
          >(async () => true),
          endInteractiveOperation: jest.fn<Promise<boolean>, [number, string]>(
            async () => true,
          ),
        }
      : {}),
    waitForMainUIStabilityProbe: jest.fn(() => new Promise(() => undefined)),
    ackMainUIStabilityProbe: jest.fn(async () => true),
    markBackgroundRuntimeReady: jest.fn(),
    markRuntimeReadyWithGeneration: jest.fn(),
    preparePlannedRestart: jest.fn(async () => ({})),
    preparePlannedRestartWithMode: jest.fn(async () => ({})),
    requestForcedRecovery: jest.fn(async () => true),
    getState: jest.fn(async () => ({})),
  };
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('AppResetStartupGate iOS boot recovery readiness', () => {
  beforeEach(() => {
    mockState.lastGateOnLayout = undefined;
    mockGetRuntimeProfile.mockReset();
    mockGetInterruptedAppResetId.mockReset();
    mockResumeInterruptedAppReset.mockReset();
    mockCancelInterruptedAppReset.mockReset();
    mockGetRuntimeProfile.mockResolvedValue({ kind: 'normal' });
  });

  it('transfers readiness into a bounded 350s interactive operation lease on Continue, ends it and restores a fresh token on failure without a new layout', async () => {
    const iosMod = createIOSNativeModuleMock(4);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    mockGetInterruptedAppResetId.mockResolvedValue('reset-op-1');

    let rejectResume!: (err: Error) => void;
    mockResumeInterruptedAppReset.mockImplementation(
      () =>
        new Promise<boolean>((_resolve, reject) => {
          rejectResume = reject;
        }),
    );

    render(
      <AppResetStartupGate>
        <div data-testid="app-children" />
      </AppResetStartupGate>,
    );
    await flushMicrotasks();

    const continueBtn = screen.getByTestId(
      'interrupted-reset-continue',
    ) as HTMLButtonElement;
    const cancelBtn = screen.getByTestId(
      'interrupted-reset-cancel',
    ) as HTMLButtonElement;
    expect(continueBtn.disabled).toBe(false);
    expect(cancelBtn.disabled).toBe(false);
    expect(mockState.lastGateOnLayout).toBeDefined();

    // Initial layout reports readiness with token #1.
    await act(async () => {
      mockState.lastGateOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
      await Promise.resolve();
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const firstToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      4,
      'AppResetStartupGate',
      true,
      firstToken,
    );

    // Click Continue -> status becomes 'working': buttons disabled, visible token handed off
    // to bounded native operation lease (which atomically revokes firstToken without racing
    // an out-of-order revokeMainUIReady ahead of beginInteractiveOperation).
    await act(async () => {
      fireEvent.click(continueBtn);
      await Promise.resolve();
    });
    expect(continueBtn.disabled).toBe(true);
    expect(cancelBtn.disabled).toBe(true);
    expect(mockState.lastGateOnLayout).toBeDefined();
    expect(iosMod.beginInteractiveOperation).toHaveBeenCalledTimes(1);
    const [opGen, opSource, opSourceToken, opToken, opMaxMs] =
      iosMod.beginInteractiveOperation!.mock.calls[0];
    expect(opGen).toBe(4);
    expect(opSource).toBe('AppResetStartupGate');
    expect(opSourceToken).toBe(firstToken);
    expect(opToken).toMatch(/^AppResetStartupGate#op/);
    expect(opMaxMs).toBe(350_000);
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();

    // Reject resume -> ends bounded lease, buttons re-enabled, readiness restored WITHOUT
    // a new onLayout using a fresh (non-stale) token.
    await act(async () => {
      rejectResume(new Error('reset failed'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledWith(4, opToken);
    expect(continueBtn.disabled).toBe(false);
    expect(cancelBtn.disabled).toBe(false);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const secondToken = iosMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(secondToken).not.toBe(firstToken);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      4,
      'AppResetStartupGate',
      true,
      secondToken,
    );
  });

  it('ends the bounded operation lease cleanly on success restart without re-reporting disabled UI, and on unmount while working', async () => {
    // 1. Success restart (restarting === true): ends lease in finally, keeps buttons disabled, never re-reports.
    const iosMod = createIOSNativeModuleMock(6);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    mockGetInterruptedAppResetId.mockResolvedValue('reset-op-restart');

    let resolveResume!: (restarting: boolean) => void;
    mockResumeInterruptedAppReset.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          resolveResume = resolve;
        }),
    );

    const view = render(
      <AppResetStartupGate>
        <div data-testid="app-children" />
      </AppResetStartupGate>,
    );
    await flushMicrotasks();

    await act(async () => {
      mockState.lastGateOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('interrupted-reset-continue'));
      await Promise.resolve();
    });
    const restartOpToken = iosMod.beginInteractiveOperation!.mock.calls[0][3];

    await act(async () => {
      resolveResume(true);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledWith(
      6,
      restartOpToken,
    );
    expect(
      (screen.getByTestId('interrupted-reset-continue') as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    view.unmount();

    // 2. Unmount while working: synchronously ends active lease.
    const iosMod2 = createIOSNativeModuleMock(7);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod2 };
    mockGetInterruptedAppResetId.mockResolvedValue('reset-op-unmount');
    mockResumeInterruptedAppReset.mockImplementation(
      () => new Promise<boolean>(() => undefined),
    );

    const view2 = render(
      <AppResetStartupGate>
        <div data-testid="app-children" />
      </AppResetStartupGate>,
    );
    await flushMicrotasks();

    await act(async () => {
      mockState.lastGateOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('interrupted-reset-continue'));
      await Promise.resolve();
    });
    const unmountOpToken = iosMod2.beginInteractiveOperation!.mock.calls[0][3];
    expect(iosMod2.endInteractiveOperation).not.toHaveBeenCalled();

    view2.unmount();
    expect(iosMod2.endInteractiveOperation).toHaveBeenCalledWith(
      7,
      unmountOpToken,
    );
  });

  it('uses a bounded 30s lease on Cancel, handles click-before-layout without blocking, and preserves legacy revoke fallback on older iOS binaries', async () => {
    // 1. Cancel uses 30s bounded lease.
    const iosMod = createIOSNativeModuleMock(8);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    mockGetInterruptedAppResetId.mockResolvedValue('reset-op-cancel');
    mockCancelInterruptedAppReset.mockResolvedValue(true);

    const view1 = render(
      <AppResetStartupGate>
        <div data-testid="app-children" />
      </AppResetStartupGate>,
    );
    await flushMicrotasks();

    await act(async () => {
      mockState.lastGateOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('interrupted-reset-cancel'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(iosMod.beginInteractiveOperation).toHaveBeenCalledWith(
      8,
      'AppResetStartupGate',
      expect.any(String),
      expect.stringMatching(/^AppResetStartupGate#op/),
      30_000,
    );
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledTimes(1);
    view1.unmount();

    // 2. Click Continue before onLayout / generation proof: does not block user action,
    //    does not call beginInteractiveOperation, disables buttons, and suppresses late layout while working.
    const iosModNoLayout = createIOSNativeModuleMock(10);
    mockState.nativeModules = { OneKeyBootRecovery: iosModNoLayout };
    mockGetInterruptedAppResetId.mockResolvedValue('reset-op-nolayout');
    let rejectNoLayout!: (err: Error) => void;
    mockResumeInterruptedAppReset.mockImplementation(
      () =>
        new Promise<boolean>((_resolve, reject) => {
          rejectNoLayout = reject;
        }),
    );

    const viewNoLayout = render(
      <AppResetStartupGate>
        <div data-testid="app-children" />
      </AppResetStartupGate>,
    );
    await flushMicrotasks();

    await act(async () => {
      fireEvent.click(screen.getByTestId('interrupted-reset-continue'));
      await Promise.resolve();
    });
    expect(mockResumeInterruptedAppReset).toHaveBeenCalledWith(
      'reset-op-nolayout',
    );
    expect(iosModNoLayout.beginInteractiveOperation).not.toHaveBeenCalled();
    // Late layout while working must NOT report healthy.
    await act(async () => {
      mockState.lastGateOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
      await Promise.resolve();
    });
    expect(iosModNoLayout.markMainUIReadyWithToken).not.toHaveBeenCalled();
    // On failure, controls return and cached layout reports readiness.
    await act(async () => {
      rejectNoLayout(new Error('failed'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(iosModNoLayout.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    viewNoLayout.unmount();

    // 3. Legacy native binary without beginInteractiveOperation / endInteractiveOperation
    //    still revokes via revokeMainUIReady and restores with a fresh token on failure.
    const legacyMod = createIOSNativeModuleMock(9, {
      includeInteractiveOperations: false,
    });
    mockState.nativeModules = { OneKeyBootRecovery: legacyMod };
    mockGetInterruptedAppResetId.mockResolvedValue('reset-op-legacy');
    let rejectLegacy!: (err: Error) => void;
    mockResumeInterruptedAppReset.mockImplementation(
      () =>
        new Promise<boolean>((_resolve, reject) => {
          rejectLegacy = reject;
        }),
    );

    render(
      <AppResetStartupGate>
        <div data-testid="app-children" />
      </AppResetStartupGate>,
    );
    await flushMicrotasks();

    await act(async () => {
      mockState.lastGateOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
      await Promise.resolve();
    });
    const firstToken = legacyMod.markMainUIReadyWithToken.mock.calls[0][3];

    await act(async () => {
      fireEvent.click(screen.getByTestId('interrupted-reset-continue'));
      await Promise.resolve();
    });
    expect(legacyMod.revokeMainUIReady).toHaveBeenCalledWith(9, firstToken);

    await act(async () => {
      rejectLegacy(new Error('legacy fail'));
      await Promise.resolve();
      await Promise.resolve();
    });
    const secondToken = legacyMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(secondToken).not.toBe(firstToken);
  });

  it('keeps Travel Mode fail-closed by bypassing interrupted reset query and rendering children', async () => {
    const iosMod = createIOSNativeModuleMock(5);
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };
    mockGetRuntimeProfile.mockResolvedValue({ kind: 'travel-mode' });

    render(
      <AppResetStartupGate>
        <div data-testid="app-children" />
      </AppResetStartupGate>,
    );
    await flushMicrotasks();

    expect(mockGetInterruptedAppResetId).not.toHaveBeenCalled();
    expect(screen.getByTestId('app-children')).toBeTruthy();
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
  });

  it('hands off a Continue click made after positive layout while generation is still pending once generation resolves, and skips dispatch if work completes before resolve', async () => {
    jest.useFakeTimers();
    try {
      // 1. Click Continue after positive layout while generation is pending ->
      //    generation resolves while working -> dispatches ordered report + begin with remaining duration ->
      //    on failure, revokes synthetic token + ends op before restoring fresh readiness.
      let resolveGeneration!: (gen: number) => void;
      const callOrder: string[] = [];
      const iosMod = createIOSNativeModuleMock(11);
      iosMod.getRuntimeGeneration = jest.fn(
        () =>
          new Promise<number>((resolve) => {
            resolveGeneration = resolve;
          }),
      );
      iosMod.getRuntimeGenerationForRuntime = jest.fn(
        () =>
          new Promise<number>((resolve) => {
            resolveGeneration = resolve;
          }),
      );
      iosMod.markMainUIReadyWithToken.mockImplementation(
        async (_gen, _source, _ready, token) => {
          callOrder.push(`report:${token}`);
          return true;
        },
      );
      iosMod.revokeMainUIReady.mockImplementation(async (_gen, token) => {
        callOrder.push(`revoke:${token}`);
        return true;
      });
      iosMod.beginInteractiveOperation!.mockImplementation(
        async (_gen, _source, sourceToken, opToken) => {
          callOrder.push(`begin:${sourceToken}->${opToken}`);
          return true;
        },
      );
      iosMod.endInteractiveOperation!.mockImplementation(
        async (_gen, opToken) => {
          callOrder.push(`end:${opToken}`);
          return true;
        },
      );
      mockState.nativeModules = { OneKeyBootRecovery: iosMod };
      mockGetInterruptedAppResetId.mockResolvedValue('reset-op-pending-gen');

      let rejectResume!: (err: Error) => void;
      mockResumeInterruptedAppReset.mockImplementation(
        () =>
          new Promise<boolean>((_resolve, reject) => {
            rejectResume = reject;
          }),
      );

      const view1 = render(
        <AppResetStartupGate>
          <div data-testid="app-children" />
        </AppResetStartupGate>,
      );
      await flushMicrotasks();

      const continueBtn = screen.getByTestId(
        'interrupted-reset-continue',
      ) as HTMLButtonElement;
      expect(continueBtn.disabled).toBe(false);

      // Positive layout while generation is still pending.
      act(() => {
        mockState.lastGateOnLayout?.({
          nativeEvent: { layout: { width: 390, height: 844 } },
        });
      });
      expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

      // Click Continue immediately without blocking on generation.
      act(() => {
        fireEvent.click(continueBtn);
      });
      expect(continueBtn.disabled).toBe(true);
      expect(mockResumeInterruptedAppReset).toHaveBeenCalledWith(
        'reset-op-pending-gen',
      );
      expect(iosMod.beginInteractiveOperation).not.toHaveBeenCalled();

      act(() => {
        jest.advanceTimersByTime(2000);
      });

      await act(async () => {
        resolveGeneration(11);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
      expect(iosMod.beginInteractiveOperation).toHaveBeenCalledTimes(1);
      const syntheticToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];
      const [opGen, opSource, opSourceToken, opToken, opMaxMs] =
        iosMod.beginInteractiveOperation!.mock.calls[0];
      expect(opGen).toBe(11);
      expect(opSource).toBe('AppResetStartupGate');
      expect(opSourceToken).toBe(syntheticToken);
      expect(opToken).toMatch(/^AppResetStartupGate#op/);
      expect(opMaxMs).toBe(348_000);
      expect(callOrder).toEqual([
        `report:${syntheticToken}`,
        `begin:${syntheticToken}->${opToken}`,
      ]);

      // Failure ends the lease, revokes the synthetic token, and restores fresh readiness.
      callOrder.length = 0;
      await act(async () => {
        rejectResume(new Error('reset failed'));
        await Promise.resolve();
        await Promise.resolve();
      });
      const freshToken = iosMod.markMainUIReadyWithToken.mock.calls[1][3];
      expect(freshToken).not.toBe(syntheticToken);
      expect(callOrder).toEqual([
        `revoke:${syntheticToken}`,
        `end:${opToken}`,
        `report:${freshToken}`,
      ]);
      view1.unmount();

      // 2. Fast completion (restarting === true) before generation resolves:
      //    never dispatches stale beginInteractiveOperation or reports disabled UI.
      let resolveFastGen!: (gen: number) => void;
      const iosMod2 = createIOSNativeModuleMock(12);
      iosMod2.getRuntimeGeneration = jest.fn(
        () =>
          new Promise<number>((resolve) => {
            resolveFastGen = resolve;
          }),
      );
      iosMod2.getRuntimeGenerationForRuntime = jest.fn(
        () =>
          new Promise<number>((resolve) => {
            resolveFastGen = resolve;
          }),
      );
      mockState.nativeModules = { OneKeyBootRecovery: iosMod2 };
      mockGetInterruptedAppResetId.mockResolvedValue('reset-op-fast-end');
      mockResumeInterruptedAppReset.mockResolvedValue(true);

      const view2 = render(
        <AppResetStartupGate>
          <div data-testid="app-children" />
        </AppResetStartupGate>,
      );
      await flushMicrotasks();

      act(() => {
        mockState.lastGateOnLayout?.({
          nativeEvent: { layout: { width: 390, height: 844 } },
        });
      });

      await act(async () => {
        fireEvent.click(screen.getByTestId('interrupted-reset-continue'));
        await Promise.resolve();
        await Promise.resolve();
      });

      await act(async () => {
        resolveFastGen(12);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(iosMod2.markMainUIReadyWithToken).not.toHaveBeenCalled();
      expect(iosMod2.beginInteractiveOperation).not.toHaveBeenCalled();
      expect(iosMod2.endInteractiveOperation).not.toHaveBeenCalled();
      view2.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});
