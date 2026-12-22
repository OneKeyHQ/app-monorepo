/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

const mockBootstrapResolvers: Array<() => void> = [];
const mockBootstrapRejectors: Array<(error: Error) => void> = [];
const mockBootstrapNativeStorage = jest.fn<
  Promise<void>,
  [{ force?: boolean }]
>(
  () =>
    new Promise((resolve, reject) => {
      mockBootstrapResolvers.push(resolve);
      mockBootstrapRejectors.push(reject);
    }),
);
const mockHideNativeStorageBootstrapSplash = jest.fn();
const mockCallNativeStorage = jest.fn<Promise<void>, [unknown]>(
  async () => undefined,
);
const mockAppRestart = jest.fn<Promise<void>, [unknown]>(async () => undefined);
const mockClearPendingTravelModeLaunchEpochForRecovery = jest.fn<
  Promise<boolean>,
  []
>(async () => false);
const mockLegacyForceDisableTravelModeForRecovery = jest.fn<
  Promise<boolean>,
  []
>(async () => {
  throw new OneKeyLocalError(
    'Legacy forceDisableTravelModeForRecovery must not be called',
  );
});
const mockJotaiInitResolvers: Array<() => void> = [];
const mockJotaiInitRejectors: Array<(error: Error) => void> = [];
const mockInitializeJotaiFromBackground = jest.fn(
  () =>
    new Promise<void>((resolve, reject) => {
      mockJotaiInitResolvers.push(resolve);
      mockJotaiInitRejectors.push(reject);
    }),
);
const mockRunJotaiMainHydration = jest.fn(
  async (initializeFromBackground: () => Promise<void>) =>
    initializeFromBackground(),
);
const mockHydrateColdStartSnapshotAfterRuntimeLaunch = jest.fn();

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
  forceDisableTravelModeForRecovery: () =>
    mockLegacyForceDisableTravelModeForRecovery(),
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
    mockRunJotaiMainHydration(initializeFromBackground),
}));

jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayView: ({ children }: { children?: import('react').ReactNode }) =>
    children,
}));

jest.mock('react-native', () => ({
  Modal: ({ children }: { children?: import('react').ReactNode }) => (
    <div>{children}</div>
  ),
  ScrollView: ({ children }: { children?: import('react').ReactNode }) => (
    <div>{children}</div>
  ),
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
  hydrateColdStartSnapshotAfterRuntimeLaunch: () => {
    mockHydrateColdStartSnapshotAfterRuntimeLaunch();
  },
}));

jest.mock('./nativeStorageBootstrapSplash', () => ({
  hideNativeStorageBootstrapSplash: () => {
    mockHideNativeStorageBootstrapSplash();
  },
}));

jest.mock(
  '../../App',
  (): {
    __esModule: boolean;
    default: (props: Record<string, unknown>) => ReactNode;
  } => ({
    __esModule: true,
    default: (props) => (
      <div
        data-testid="business-app"
        data-launch-props={JSON.stringify(props)}
      />
    ),
  }),
);

jest.useFakeTimers();

const { NativeStorageBootstrapRoot } =
  require('./NativeStorageBootstrapRoot') as typeof import('./NativeStorageBootstrapRoot');

describe('NativeStorageBootstrapRoot', () => {
  afterAll(() => {
    jest.useRealTimers();
  });

  it('renders a waiting surface and turns a hung bootstrap into a retryable error', async () => {
    const launchProps = {
      onekeyColdStartLocalNotification: {
        notificationId: 'scene-notification',
      },
    };
    render(<NativeStorageBootstrapRoot {...launchProps} />);

    expect(screen.getByTestId('native-storage-bootstrap-waiting')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(65_000);
      await Promise.resolve();
    });

    expect(screen.getByText('Storage initialization failed')).toBeTruthy();
    expect(
      screen.getByText('Native storage bootstrap timed out after 65 seconds'),
    ).toBeTruthy();
    expect(screen.getByTestId('native-storage-migration-retry')).toBeTruthy();
    expect(
      screen.getByTestId('native-storage-bootstrap-restart-app'),
    ).toBeTruthy();
    expect(mockHideNativeStorageBootstrapSplash).toHaveBeenCalledTimes(1);

    mockClearPendingTravelModeLaunchEpochForRecovery.mockRejectedValueOnce(
      new Error('Native recovery storage unavailable'),
    );
    fireEvent.click(screen.getByTestId('native-storage-bootstrap-restart-app'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      mockClearPendingTravelModeLaunchEpochForRecovery,
    ).toHaveBeenCalledTimes(1);
    expect(mockLegacyForceDisableTravelModeForRecovery).not.toHaveBeenCalled();
    expect(mockAppRestart).toHaveBeenCalledWith({
      mode: 'all',
      reason: 'storage.bootstrap.restart',
    });
    expect(
      mockClearPendingTravelModeLaunchEpochForRecovery.mock
        .invocationCallOrder[0],
    ).toBeLessThan(mockAppRestart.mock.invocationCallOrder[0]);

    mockClearPendingTravelModeLaunchEpochForRecovery.mockResolvedValueOnce(
      true,
    );
    fireEvent.click(screen.getByTestId('native-storage-migration-retry'));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      mockClearPendingTravelModeLaunchEpochForRecovery,
    ).toHaveBeenCalledTimes(2);
    expect(mockLegacyForceDisableTravelModeForRecovery).not.toHaveBeenCalled();
    expect(mockAppRestart).toHaveBeenLastCalledWith({
      mode: 'all',
      reason: 'storage.bootstrap.retry.travel-mode-pending-epoch-cleared',
    });
    expect(mockBootstrapNativeStorage.mock.calls).toEqual([[{ force: false }]]);

    mockClearPendingTravelModeLaunchEpochForRecovery.mockRejectedValueOnce(
      new Error('Native recovery storage unavailable'),
    );
    fireEvent.click(screen.getByTestId('native-storage-migration-retry'));
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByTestId('native-storage-bootstrap-waiting')).toBeTruthy();
    expect(
      mockClearPendingTravelModeLaunchEpochForRecovery,
    ).toHaveBeenCalledTimes(3);
    expect(mockLegacyForceDisableTravelModeForRecovery).not.toHaveBeenCalled();
    expect(mockBootstrapNativeStorage.mock.calls).toEqual([
      [{ force: false }],
      [{ force: true }],
    ]);

    await act(async () => {
      mockBootstrapResolvers[0]?.();
      await Promise.resolve();
    });
    expect(screen.getByTestId('native-storage-bootstrap-waiting')).toBeTruthy();

    await act(async () => {
      mockBootstrapRejectors[1]?.(new Error('Initial storage RPC failed'));
      await Promise.resolve();
    });
    expect(screen.getByText('Storage initialization failed')).toBeTruthy();
    expect(screen.getByText('Initial storage RPC failed')).toBeTruthy();
    fireEvent.click(screen.getByTestId('native-storage-migration-retry'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockBootstrapNativeStorage.mock.calls).toEqual([
      [{ force: false }],
      [{ force: true }],
      [{ force: true }],
    ]);

    await act(async () => {
      mockBootstrapResolvers[2]?.();
      await Promise.resolve();
    });

    expect(mockInitializeJotaiFromBackground).toHaveBeenCalledTimes(1);
    await act(async () => {
      mockJotaiInitRejectors[0]?.(new Error('Initial Jotai RPC failed'));
      await Promise.resolve();
    });
    expect(screen.getByText('State initialization failed')).toBeTruthy();
    expect(screen.getByText('Initial Jotai RPC failed')).toBeTruthy();
    expect(screen.getByTestId('native-storage-migration-retry')).toBeTruthy();
    expect(
      screen.getByTestId('native-storage-bootstrap-restart-app'),
    ).toBeTruthy();

    fireEvent.click(screen.getByTestId('native-storage-migration-retry'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockBootstrapNativeStorage.mock.calls).toEqual([
      [{ force: false }],
      [{ force: true }],
      [{ force: true }],
      [{ force: true }],
    ]);

    await act(async () => {
      mockBootstrapResolvers[3]?.();
      await Promise.resolve();
    });
    expect(mockInitializeJotaiFromBackground).toHaveBeenCalledTimes(2);
    expect(mockRunJotaiMainHydration).toHaveBeenCalledTimes(2);
    await act(async () => {
      mockJotaiInitResolvers[1]?.();
      for (let index = 0; index < 5; index += 1) {
        await Promise.resolve();
      }
    });
    // The snapshot is readable only after the runtime launch is acknowledged,
    // and it must be hydrated before the jotai init that precedes the mount.
    expect(mockHydrateColdStartSnapshotAfterRuntimeLaunch).toHaveBeenCalled();
    expect(
      mockClearPendingTravelModeLaunchEpochForRecovery.mock.invocationCallOrder.at(
        -1,
      ),
    ).toBeLessThan(
      mockHydrateColdStartSnapshotAfterRuntimeLaunch.mock.invocationCallOrder.at(
        -1,
      ) as number,
    );
    expect(
      mockHydrateColdStartSnapshotAfterRuntimeLaunch.mock.invocationCallOrder.at(
        -1,
      ),
    ).toBeLessThan(
      mockInitializeJotaiFromBackground.mock.invocationCallOrder[1],
    );
    expect(
      screen.getByTestId('business-app').getAttribute('data-launch-props'),
    ).toBe(JSON.stringify(launchProps));
  });
});
