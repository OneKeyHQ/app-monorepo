/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import * as actualVisibilityContext from '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext';
import * as actualNativeStorageRecovery from '@onekeyhq/shared/src/storage/nativeStorageRecovery';
import {
  dismissNativeStorageRecovery,
  requestNativeStorageRecovery,
} from '@onekeyhq/shared/src/storage/nativeStorageRecovery';

const mockBootstrapNativeStorage = jest.fn<
  Promise<void>,
  [{ force?: boolean }]
>(async () => undefined);
const mockCallNativeStorage = jest.fn<Promise<unknown>, [unknown]>(
  async () => undefined,
);
const mockAppRestart = jest.fn<Promise<void>, [unknown]>(async () => undefined);
const mockClearPendingTravelModeLaunchEpochForRecovery = jest.fn<
  Promise<boolean>,
  []
>(async () => false);
const mockCompleteRuntimeLaunchAcknowledgement = jest.fn<Promise<boolean>, []>(
  async () => true,
);
const mockInitializeJotaiFromBackground = jest.fn<Promise<void>, []>(
  async () => undefined,
);

let mockErrorScreenLoadShouldFail = false;

jest.mock('@onekeyhq/shared/src/modules/BootRecovery', () => ({
  __esModule: true,
  default: {
    isIOSLifecycleCoordinatorAvailable: () => true,
    isIOSInteractiveOperationAvailable: () => true,
    getRuntimeGeneration: jest.fn(async () => 42),
    markBackgroundRuntimeReady: jest.fn(),
    reportMainUIReady: jest.fn(async () => true),
    revokeMainUIReady: jest.fn(async () => true),
    beginInteractiveOperation: jest.fn(async () => true),
    endInteractiveOperation: jest.fn(async () => true),
  },
}));

jest.mock(
  '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout',
  () => ({
    useIOSBootRecoveryMainUILayout: () => undefined,
  }),
);

jest.mock('@onekeyhq/shared/src/modules3rdParty/appRestart', () => ({
  appRestart: (options: unknown) => mockAppRestart(options),
  EAppRestartMode: { All: 'all' },
}));

jest.mock('@onekeyhq/shared/src/storage/nativeStorageBridge', () => ({
  callNativeStorage: (request: unknown) => mockCallNativeStorage(request),
}));

jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {},
}));

jest.mock('@onekeyhq/shared/src/travelMode/nativeLaunchEpoch', () => ({
  clearPendingTravelModeLaunchEpochForRecovery: () =>
    mockClearPendingTravelModeLaunchEpochForRecovery(),
}));

jest.mock(
  '@onekeyhq/shared/src/travelMode/runtimeLaunchAcknowledgement',
  () => ({
    completeTravelModeRuntimeLaunchAcknowledgement: () =>
      mockCompleteRuntimeLaunchAcknowledgement(),
  }),
);

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    initializeJotaiFromBackground: () => mockInitializeJotaiFromBackground(),
  },
}));

jest.mock('@onekeyhq/kit/src/utils/swrCacheMutationInvalidation', () => ({
  registerSwrCacheMutationInvalidation: jest.fn(),
}));

jest.mock('./jotaiMainHydrationGate', () => ({
  runJotaiMainHydration: (initializeFromBackground: () => Promise<void>) =>
    initializeFromBackground(),
}));

jest.mock('./bootstrapNativeStorage', () => ({
  bootstrapNativeStorage: (options: { force?: boolean }) =>
    mockBootstrapNativeStorage(options),
  hydrateColdStartSnapshotAfterRuntimeLaunch: jest.fn(),
}));

jest.mock('./nativeStorageBootstrapSplash', () => ({
  hideNativeStorageBootstrapSplash: jest.fn(),
}));

jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayView: ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>,
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  AppState: {
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
  ActivityIndicator: ({ testID }: { testID?: string }) => (
    <div data-testid={testID} />
  ),
  ScrollView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Pressable: ({
    accessibilityState,
    children,
    disabled,
    onPress,
    style,
    testID,
  }: {
    accessibilityState?: { disabled?: boolean };
    children?: ReactNode;
    disabled?: boolean;
    onPress?: () => void;
    style?: unknown;
    testID?: string;
  }) => (
    <button
      aria-disabled={accessibilityState?.disabled}
      data-style={style ? JSON.stringify(style) : undefined}
      data-testid={testID}
      disabled={Boolean(disabled)}
      onClick={onPress}
      type="button"
    >
      {children}
    </button>
  ),
  StyleSheet: {
    create: (styles: unknown) => styles,
  },
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  View: ({ children, testID }: { children?: ReactNode; testID?: string }) => (
    <div data-testid={testID}>{children}</div>
  ),
  useColorScheme: () => 'light',
}));

jest.mock('../../App', () => ({
  __esModule: true,
  default: () => <div data-testid="business-app" />,
}));

jest.mock('./NativeStorageBootstrapErrorScreen', () => ({
  get NativeStorageBootstrapErrorScreen() {
    if (mockErrorScreenLoadShouldFail) {
      throw new OneKeyLocalError('Deferred recovery screen load failed');
    }
    return jest.requireActual<
      typeof import('./NativeStorageBootstrapErrorScreen')
    >('./NativeStorageBootstrapErrorScreen').NativeStorageBootstrapErrorScreen;
  },
}));

const actualReact = jest.requireActual<typeof import('react')>('react');
const actualJsxRuntime =
  jest.requireActual<typeof import('react/jsx-runtime')>('react/jsx-runtime');

function loadFreshNativeStorageBootstrapRoot() {
  let RootComponent!: typeof import('./NativeStorageBootstrapRoot').NativeStorageBootstrapRoot;
  jest.isolateModules(() => {
    jest.doMock('react', () => actualReact);
    jest.doMock('react/jsx-runtime', () => actualJsxRuntime);
    jest.doMock(
      '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext',
      () => actualVisibilityContext,
    );
    jest.doMock(
      '@onekeyhq/shared/src/storage/nativeStorageRecovery',
      () => actualNativeStorageRecovery,
    );
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    RootComponent = (
      require('./NativeStorageBootstrapRoot') as typeof import('./NativeStorageBootstrapRoot')
    ).NativeStorageBootstrapRoot;
  });
  return RootComponent;
}

async function flushMicrotasks(turns = 10) {
  await act(async () => {
    for (let i = 0; i < turns; i += 1) {
      await Promise.resolve();
    }
  });
}

function expectControlDisabled(testID: string, disabled: boolean) {
  const button = screen.getByTestId(testID) as HTMLButtonElement;
  expect(button.disabled).toBe(disabled);
  expect(button.getAttribute('aria-disabled')).toBe(String(disabled));
  const styleAttr = button.getAttribute('data-style');
  if (disabled) {
    expect(styleAttr).toContain('"opacity":0.5');
  } else if (styleAttr) {
    expect(styleAttr).not.toContain('"opacity":0.5');
  }
}

describe('NativeStorageBootstrapRoot busy feedback on real ErrorScreen and fallback', () => {
  beforeEach(() => {
    mockErrorScreenLoadShouldFail = false;
    mockBootstrapNativeStorage.mockReset();
    mockBootstrapNativeStorage.mockResolvedValue(undefined);
    mockCallNativeStorage.mockReset();
    mockCallNativeStorage.mockResolvedValue(undefined);
    mockAppRestart.mockReset();
    mockAppRestart.mockResolvedValue(undefined);
    mockClearPendingTravelModeLaunchEpochForRecovery.mockReset();
    mockClearPendingTravelModeLaunchEpochForRecovery.mockResolvedValue(false);
    mockCompleteRuntimeLaunchAcknowledgement.mockReset();
    mockCompleteRuntimeLaunchAcknowledgement.mockResolvedValue(true);
    mockInitializeJotaiFromBackground.mockReset();
    mockInitializeJotaiFromBackground.mockResolvedValue(undefined);
  });

  afterEach(() => {
    act(() => {
      dismissNativeStorageRecovery();
    });
  });

  it('disables Retry while preserving Restart handoff during pending Retry, disables both during pending/scheduled Restart, and re-enables after failure', async () => {
    mockBootstrapNativeStorage.mockRejectedValueOnce(
      new Error('Initial storage bootstrap failed'),
    );
    let resolveRetryEpoch!: (cleared: boolean) => void;
    mockClearPendingTravelModeLaunchEpochForRecovery
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveRetryEpoch = resolve;
          }),
      )
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false);
    let rejectHandoffRestart!: (error: Error) => void;
    let resolveDirectRestart!: () => void;
    mockAppRestart
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectHandoffRestart = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveDirectRestart = resolve;
          }),
      );

    const FreshRoot = loadFreshNativeStorageBootstrapRoot();
    render(<FreshRoot />);
    await flushMicrotasks();

    expectControlDisabled('native-storage-migration-retry', false);
    expectControlDisabled('native-storage-bootstrap-restart-app', false);

    // Pending Retry disables Retry (with disabled accessibilityState) while keeping Restart clickable for handoff.
    act(() => {
      fireEvent.click(screen.getByTestId('native-storage-migration-retry'));
    });
    expectControlDisabled('native-storage-migration-retry', true);
    expectControlDisabled('native-storage-bootstrap-restart-app', false);

    // Clicking Restart hands off from pending Retry -> both Retry and Restart are disabled while Restart is pending.
    await act(async () => {
      fireEvent.click(
        screen.getByTestId('native-storage-bootstrap-restart-app'),
      );
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(mockAppRestart).toHaveBeenCalledTimes(1);
    expectControlDisabled('native-storage-migration-retry', true);
    expectControlDisabled('native-storage-bootstrap-restart-app', true);

    // Resolving stale retry epoch check does not unlock controls while Restart is still pending.
    await act(async () => {
      resolveRetryEpoch(false);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expectControlDisabled('native-storage-migration-retry', true);
    expectControlDisabled('native-storage-bootstrap-restart-app', true);

    // Restart failure re-enables both Retry and Restart.
    await act(async () => {
      rejectHandoffRestart(new Error('Restart failed'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expectControlDisabled('native-storage-migration-retry', false);
    expectControlDisabled('native-storage-bootstrap-restart-app', false);

    // Direct Restart pending -> both disabled; once scheduled (resolved) -> both stay disabled until reload.
    await act(async () => {
      fireEvent.click(
        screen.getByTestId('native-storage-bootstrap-restart-app'),
      );
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(mockAppRestart).toHaveBeenCalledTimes(2);
    expectControlDisabled('native-storage-migration-retry', true);
    expectControlDisabled('native-storage-bootstrap-restart-app', true);

    await act(async () => {
      resolveDirectRestart();
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expectControlDisabled('native-storage-migration-retry', true);
    expectControlDisabled('native-storage-bootstrap-restart-app', true);
  });

  it('disables Repair controls during pending Retry or Restart and preserves repair spinner once started', async () => {
    mockBootstrapNativeStorage
      .mockRejectedValueOnce(new Error('Initial storage bootstrap failed'))
      .mockRejectedValueOnce(new Error('Retry storage bootstrap failed'));
    let resolveRetryEpoch!: (cleared: boolean) => void;
    mockClearPendingTravelModeLaunchEpochForRecovery.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveRetryEpoch = resolve;
        }),
    );
    let rejectRepair!: (error: Error) => void;
    mockCallNativeStorage.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectRepair = reject;
        }),
    );

    const FreshRoot = loadFreshNativeStorageBootstrapRoot();
    render(<FreshRoot />);
    await flushMicrotasks();

    // Start Retry, then surface appStorage repair target while Retry is still pending.
    act(() => {
      fireEvent.click(screen.getByTestId('native-storage-migration-retry'));
    });
    act(() => {
      requestNativeStorageRecovery('appStorage');
    });
    expectControlDisabled('native-storage-migration-repair-attempt', true);
    expect(mockCallNativeStorage).not.toHaveBeenCalled();

    // Once Retry settles, Repair control becomes enabled and starting repair shows its own spinner.
    await act(async () => {
      resolveRetryEpoch(false);
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
    expectControlDisabled('native-storage-migration-repair-attempt', false);

    act(() => {
      fireEvent.click(
        screen.getByTestId('native-storage-migration-repair-attempt'),
      );
    });
    expect(screen.getByTestId('native-storage-repair-progress')).toBeTruthy();

    await act(async () => {
      rejectRepair(new OneKeyLocalError('Repair failed'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expectControlDisabled('native-storage-migration-repair-attempt', false);
  });

  it('disables runtime-launch Restart while pending or scheduled and re-enables on failure', async () => {
    mockCompleteRuntimeLaunchAcknowledgement.mockResolvedValueOnce(false);
    let rejectRestart!: (error: Error) => void;
    let resolveRestart!: () => void;
    mockAppRestart
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectRestart = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveRestart = resolve;
          }),
      );

    const FreshRoot = loadFreshNativeStorageBootstrapRoot();
    render(<FreshRoot />);
    await flushMicrotasks();

    expectControlDisabled('travel-mode-runtime-launch-retry', false);

    await act(async () => {
      fireEvent.click(screen.getByTestId('travel-mode-runtime-launch-retry'));
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expectControlDisabled('travel-mode-runtime-launch-retry', true);

    await act(async () => {
      rejectRestart(new Error('Restart failed'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expectControlDisabled('travel-mode-runtime-launch-retry', false);

    await act(async () => {
      fireEvent.click(screen.getByTestId('travel-mode-runtime-launch-retry'));
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expectControlDisabled('travel-mode-runtime-launch-retry', true);

    await act(async () => {
      resolveRestart();
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expectControlDisabled('travel-mode-runtime-launch-retry', true);
  });

  it('disables fallback screen Retry and Restart while Restart is pending or scheduled and re-enables on failure', async () => {
    mockErrorScreenLoadShouldFail = true;
    mockBootstrapNativeStorage.mockRejectedValueOnce(
      new Error('Initial storage bootstrap failed'),
    );
    let rejectRestart!: (error: Error) => void;
    let resolveRestart!: () => void;
    mockAppRestart
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectRestart = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveRestart = resolve;
          }),
      );

    const FreshRoot = loadFreshNativeStorageBootstrapRoot();
    render(<FreshRoot />);
    await flushMicrotasks();

    expectControlDisabled('native-storage-error-screen-retry', false);
    expectControlDisabled('native-storage-error-screen-restart', false);

    await act(async () => {
      fireEvent.click(
        screen.getByTestId('native-storage-error-screen-restart'),
      );
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expectControlDisabled('native-storage-error-screen-retry', true);
    expectControlDisabled('native-storage-error-screen-restart', true);

    await act(async () => {
      rejectRestart(new Error('Fallback restart failed'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expectControlDisabled('native-storage-error-screen-retry', false);
    expectControlDisabled('native-storage-error-screen-restart', false);

    await act(async () => {
      fireEvent.click(
        screen.getByTestId('native-storage-error-screen-restart'),
      );
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expectControlDisabled('native-storage-error-screen-retry', true);
    expectControlDisabled('native-storage-error-screen-restart', true);

    await act(async () => {
      resolveRestart();
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expectControlDisabled('native-storage-error-screen-retry', true);
    expectControlDisabled('native-storage-error-screen-restart', true);
  });
});
