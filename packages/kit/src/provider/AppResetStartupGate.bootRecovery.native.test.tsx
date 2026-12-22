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

function createIOSNativeModuleMock(generation = 3) {
  return {
    getRuntimeGeneration: jest.fn(async () => generation),
    getRuntimeGenerationForRuntime: jest.fn(async () => generation),
    markMainUIReady: jest.fn(async () => true),
    markMainUIReadyWithToken: jest.fn<
      Promise<boolean>,
      [number, string, boolean, string]
    >(async () => true),
    revokeMainUIReady: jest.fn(async () => true),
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

  it('revokes readiness while working (Continue/Cancel disabled) and restores with a fresh token on failure without a new layout', async () => {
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

    // Click Continue -> status becomes 'working': buttons disabled, readiness revoked, layout tracking preserved.
    await act(async () => {
      fireEvent.click(continueBtn);
      await Promise.resolve();
    });
    expect(continueBtn.disabled).toBe(true);
    expect(cancelBtn.disabled).toBe(true);
    expect(mockState.lastGateOnLayout).toBeDefined();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(4, firstToken);

    // Reject resume -> status becomes 'failed': buttons re-enabled, readiness restored WITHOUT a new onLayout, with a fresh (non-stale) token.
    await act(async () => {
      rejectResume(new Error('reset failed'));
      await Promise.resolve();
      await Promise.resolve();
    });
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
});
