/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

const mockBootstrapNativeStorage = jest.fn<
  Promise<void>,
  [{ force?: boolean }]
>(() => Promise.reject(new Error('Initial storage RPC failed')));
const mockHideNativeStorageBootstrapSplash = jest.fn();
const mockCallNativeStorage = jest.fn<Promise<void>, [unknown]>(
  async () => undefined,
);
const mockAppRestart = jest.fn<Promise<void>, [unknown]>(async () => undefined);
const mockForceDisableTravelModeForRecovery = jest.fn<Promise<boolean>, []>(
  async () => false,
);
const mockInitializeJotaiFromBackground = jest.fn(async () => undefined);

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
  forceDisableTravelModeForRecovery: () =>
    mockForceDisableTravelModeForRecovery(),
}));

jest.mock(
  '@onekeyhq/shared/src/travelMode/runtimeLaunchAcknowledgement',
  () => ({
    completeTravelModeRuntimeLaunchAcknowledgement: jest.fn(async () => true),
  }),
);

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    initializeJotaiFromBackground: () => mockInitializeJotaiFromBackground(),
  },
}));

jest.mock('./jotaiMainHydrationGate', () => ({
  runJotaiMainHydration: (initializeFromBackground: () => Promise<void>) =>
    initializeFromBackground(),
}));

jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayView: ({ children }: { children?: ReactNode }) => children,
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  Modal: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  ScrollView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  ActivityIndicator: ({ testID }: { testID?: string }) => (
    <div data-testid={testID} />
  ),
  Pressable: ({
    children,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
  }) => (
    <button data-testid={testID} onClick={onPress} type="button">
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

jest.mock('./bootstrapNativeStorage', () => ({
  bootstrapNativeStorage: (options: { force?: boolean }) =>
    mockBootstrapNativeStorage(options),
  hydrateColdStartSnapshotAfterRuntimeLaunch: jest.fn(),
}));

jest.mock('./nativeStorageBootstrapSplash', () => ({
  hideNativeStorageBootstrapSplash: () => {
    mockHideNativeStorageBootstrapSplash();
  },
}));

jest.mock('../../App', () => ({
  __esModule: true,
  default: () => <div data-testid="business-app" />,
}));

const { NativeStorageBootstrapRoot } =
  require('./NativeStorageBootstrapRoot') as typeof import('./NativeStorageBootstrapRoot');

describe('NativeStorageBootstrapRoot iOS Travel Mode recovery', () => {
  beforeEach(() => {
    mockAppRestart.mockClear();
    mockForceDisableTravelModeForRecovery.mockClear();
  });

  it('uses iOS pending-epoch reason on retry restart and preserves retry/restart paths', async () => {
    render(<NativeStorageBootstrapRoot />);

    await act(async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    expect(screen.getByTestId('native-storage-migration-retry')).toBeTruthy();

    // No pending epoch on iOS: bridge resolves false, retries bootstrap without restart.
    mockForceDisableTravelModeForRecovery.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByTestId('native-storage-migration-retry'));
    await act(async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
    expect(mockForceDisableTravelModeForRecovery).toHaveBeenCalledTimes(1);
    expect(mockAppRestart).not.toHaveBeenCalled();
    expect(mockBootstrapNativeStorage.mock.calls).toEqual([
      [{ force: false }],
      [{ force: true }],
    ]);

    // Pending epoch cleared on iOS: bridge resolves true, restarts with iOS-accurate reason.
    mockForceDisableTravelModeForRecovery.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByTestId('native-storage-migration-retry'));
    await act(async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
    expect(mockForceDisableTravelModeForRecovery).toHaveBeenCalledTimes(2);
    expect(mockAppRestart).toHaveBeenCalledTimes(1);
    expect(mockAppRestart).toHaveBeenLastCalledWith({
      mode: 'all',
      reason: 'storage.bootstrap.retry.travel-mode-pending-epoch-cleared',
    });

    // Explicit Restart App still clears pending epoch best-effort before restarting.
    mockForceDisableTravelModeForRecovery.mockRejectedValueOnce(
      new Error('Travel Mode pending launch epoch clear failed'),
    );
    fireEvent.click(screen.getByTestId('native-storage-bootstrap-restart-app'));
    await act(async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
    expect(mockForceDisableTravelModeForRecovery).toHaveBeenCalledTimes(3);
    expect(mockAppRestart).toHaveBeenCalledTimes(2);
    expect(mockAppRestart).toHaveBeenLastCalledWith({
      mode: 'all',
      reason: 'storage.bootstrap.restart',
    });
  });
});
