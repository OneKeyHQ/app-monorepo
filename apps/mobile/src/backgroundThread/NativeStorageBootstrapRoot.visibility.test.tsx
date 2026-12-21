/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { useIOSBootRecoveryMainUIVisibility } from '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext';
import { useIOSBootRecoveryMainUILayout } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import {
  dismissNativeStorageRecovery,
  requestNativeStorageRecovery,
} from '@onekeyhq/shared/src/storage/nativeStorageRecovery';

const mockReportMainUIReady = jest.fn<
  Promise<void>,
  [string, boolean, number, string]
>(async () => undefined);
const mockRevokeMainUIReady = jest.fn<Promise<void>, [number, string]>(
  async () => undefined,
);
const mockGetRuntimeGeneration = jest.fn(async () => 42);
const mockMarkBackgroundRuntimeReady = jest.fn<void, unknown[]>(
  () => undefined,
);

jest.mock('@onekeyhq/shared/src/modules/BootRecovery', () => ({
  __esModule: true,
  default: {
    isIOSLifecycleCoordinatorAvailable: () => true,
    getRuntimeGeneration: () => mockGetRuntimeGeneration(),
    markBackgroundRuntimeReady: (...args: unknown[]) =>
      mockMarkBackgroundRuntimeReady(...args),
    reportMainUIReady: (
      source: string,
      ready: boolean,
      generation: number,
      token: string,
    ) => mockReportMainUIReady(source, ready, generation, token),
    revokeMainUIReady: (generation: number, token: string) =>
      mockRevokeMainUIReady(generation, token),
  },
}));

jest.mock('@onekeyhq/shared/src/modules/BootRecovery/index.native', () => ({
  __esModule: true,
  default: {
    isIOSLifecycleCoordinatorAvailable: () => true,
    getRuntimeGeneration: () => mockGetRuntimeGeneration(),
    markBackgroundRuntimeReady: (...args: unknown[]) =>
      mockMarkBackgroundRuntimeReady(...args),
    reportMainUIReady: (
      source: string,
      ready: boolean,
      generation: number,
      token: string,
    ) => mockReportMainUIReady(source, ready, generation, token),
    revokeMainUIReady: (generation: number, token: string) =>
      mockRevokeMainUIReady(generation, token),
  },
}));

jest.mock(
  '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout',
  () =>
    jest.requireActual<
      typeof import('@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout.native')
    >(
      '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout.native',
    ),
);

jest.mock('@onekeyhq/shared/src/modules3rdParty/appRestart', () => ({
  appRestart: jest.fn(async () => undefined),
  EAppRestartMode: { All: 'all' },
}));

jest.mock('@onekeyhq/shared/src/storage/nativeStorageBridge', () => ({
  callNativeStorage: jest.fn(async () => undefined),
}));

jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {},
}));

jest.mock('@onekeyhq/shared/src/travelMode/nativeLaunchEpoch', () => ({
  clearPendingTravelModeLaunchEpochForRecovery: jest.fn(async () => false),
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
    initializeJotaiFromBackground: jest.fn(async () => undefined),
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
  bootstrapNativeStorage: jest.fn(async () => undefined),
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
  View: ({
    children,
    onLayout,
    testID,
  }: {
    children?: ReactNode;
    onLayout?: (event: {
      nativeEvent: { layout: { width: number; height: number } };
    }) => void;
    testID?: string;
  }) => (
    <div data-testid={testID}>
      {onLayout ? (
        <button
          data-testid={testID ? `${testID}-trigger-layout` : undefined}
          onClick={() =>
            onLayout({ nativeEvent: { layout: { width: 390, height: 844 } } })
          }
          type="button"
        >
          Trigger Layout
        </button>
      ) : null}
      {children}
    </div>
  ),
  useColorScheme: () => 'light',
}));

function MockRetainedApp() {
  const visible = useIOSBootRecoveryMainUIVisibility();
  const handleLayout = useIOSBootRecoveryMainUILayout({
    source: 'RetainedAppMainUI',
    enabled: true,
  });
  return (
    <button
      data-testid="retained-app-surface"
      data-visible={String(visible)}
      onClick={() =>
        handleLayout?.({
          nativeEvent: { layout: { width: 390, height: 844 } },
        })
      }
      type="button"
    >
      Retained App
    </button>
  );
}

jest.mock('../../App', () => ({
  __esModule: true,
  default: () => <MockRetainedApp />,
}));

function MockErrorScreen({ onBack }: { onBack?: () => void }) {
  const visible = useIOSBootRecoveryMainUIVisibility();
  return (
    <div data-testid="recovery-error-screen" data-visible={String(visible)}>
      <button
        data-testid="recovery-error-screen-back"
        onClick={onBack}
        type="button"
      >
        Back
      </button>
    </div>
  );
}

let mockErrorScreenModuleGetter: () => {
  NativeStorageBootstrapErrorScreen: typeof MockErrorScreen;
};

jest.mock('./NativeStorageBootstrapErrorScreen', () => ({
  get NativeStorageBootstrapErrorScreen() {
    return mockErrorScreenModuleGetter().NativeStorageBootstrapErrorScreen;
  },
}));

const { NativeStorageBootstrapRoot } =
  require('./NativeStorageBootstrapRoot') as typeof import('./NativeStorageBootstrapRoot');

async function flushMicrotasks(turns = 8) {
  await act(async () => {
    for (let i = 0; i < turns; i += 1) {
      await Promise.resolve();
    }
  });
}

describe('NativeStorageBootstrapRoot iOS boot recovery visibility', () => {
  beforeEach(() => {
    mockReportMainUIReady.mockClear();
    mockRevokeMainUIReady.mockClear();
    mockErrorScreenModuleGetter = () => ({
      NativeStorageBootstrapErrorScreen: MockErrorScreen,
    });
  });

  afterEach(() => {
    dismissNativeStorageRecovery();
  });

  it('revokes retained App readiness on hide/loading, keeps error content visible, and restores readiness on unhide', async () => {
    let failInitialLoad = true;
    mockErrorScreenModuleGetter = () => {
      if (failInitialLoad) {
        throw new OneKeyLocalError('Deferred recovery screen load failed');
      }
      return {
        NativeStorageBootstrapErrorScreen: MockErrorScreen,
      };
    };

    render(<NativeStorageBootstrapRoot />);
    await flushMicrotasks();

    // 1. Retained App is mounted and visible -> reports main UI readiness on layout.
    const retainedSurface = screen.getByTestId('retained-app-surface');
    expect(retainedSurface.getAttribute('data-visible')).toBe('true');

    act(() => {
      fireEvent.click(retainedSurface);
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);
    const [appSource, appReady, appGen, appToken1] =
      mockReportMainUIReady.mock.calls[0];
    expect(appSource).toBe('RetainedAppMainUI');
    expect(appReady).toBe(true);
    expect(appGen).toBe(42);
    expect(mockRevokeMainUIReady).not.toHaveBeenCalled();

    // 2. Request storage recovery while ErrorScreen load is in progress/failing:
    //    Retained App is hidden (visible=false) and synchronously revokes its readiness token.
    act(() => {
      requestNativeStorageRecovery('appStorage');
    });
    expect(
      screen.getByTestId('retained-app-surface').getAttribute('data-visible'),
    ).toBe('false');
    expect(mockRevokeMainUIReady).toHaveBeenCalledWith(42, appToken1);
    // While recovery screen is loading (before import settles), loading spinner must not report readiness.
    expect(
      screen.getByTestId('native-storage-error-screen-loading'),
    ).toBeTruthy();
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);

    // Let the initial failed load settle -> fallback error UI appears.
    await flushMicrotasks();
    expect(
      screen.getByTestId('native-storage-error-screen-retry'),
    ).toBeTruthy();
    expect(
      screen.getByTestId('retained-app-surface').getAttribute('data-visible'),
    ).toBe('false');

    // 3. Retry loading ErrorScreen successfully:
    //    ErrorScreen is rendered outside visible={!showError}, so it sees visible=true
    //    and reports interactive recovery readiness while retained App stays hidden.
    failInitialLoad = false;
    fireEvent.click(screen.getByTestId('native-storage-error-screen-retry'));
    await flushMicrotasks();

    const errorScreen = screen.getByTestId('recovery-error-screen');
    expect(errorScreen.getAttribute('data-visible')).toBe('true');
    expect(
      screen.getByTestId('retained-app-surface').getAttribute('data-visible'),
    ).toBe('false');

    act(() => {
      fireEvent.click(
        screen.getByTestId('storage-recovery-interactive-trigger-layout'),
      );
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
    const [recoverySource, recoveryReady, recoveryGen, recoveryToken] =
      mockReportMainUIReady.mock.calls[1];
    expect(recoverySource).toBe('NativeStorageBootstrapErrorScreen');
    expect(recoveryReady).toBe(true);
    expect(recoveryGen).toBe(42);

    // 4. Dismiss recovery (Back) -> recovery screen revokes its token and retained App
    //    becomes visible=true again and re-reports readiness.
    act(() => {
      fireEvent.click(screen.getByTestId('recovery-error-screen-back'));
    });
    expect(mockRevokeMainUIReady).toHaveBeenCalledWith(42, recoveryToken);
    expect(
      screen.getByTestId('retained-app-surface').getAttribute('data-visible'),
    ).toBe('true');
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(3);
    expect(mockReportMainUIReady.mock.calls[2][0]).toBe('RetainedAppMainUI');
    expect(mockReportMainUIReady.mock.calls[2][1]).toBe(true);
    expect(mockReportMainUIReady.mock.calls[2][2]).toBe(42);
  });

  it('retries failed initial main runtime generation at checkpoint and pins successful value', async () => {
    mockGetRuntimeGeneration.mockReset();
    mockMarkBackgroundRuntimeReady.mockReset();
    mockGetRuntimeGeneration
      .mockRejectedValueOnce(new Error('transient bridge error'))
      .mockResolvedValueOnce(99);

    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./NativeStorageBootstrapRoot');
    });
    await flushMicrotasks();

    expect(mockGetRuntimeGeneration).toHaveBeenCalledTimes(2);
    expect(mockMarkBackgroundRuntimeReady).toHaveBeenCalledWith(
      'main_storage_bootstrap',
      99,
    );
  });

  it('reuses pinned early main runtime generation without redundant lookup', async () => {
    mockGetRuntimeGeneration.mockReset();
    mockMarkBackgroundRuntimeReady.mockReset();
    mockGetRuntimeGeneration.mockResolvedValueOnce(42);

    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('./NativeStorageBootstrapRoot');
    });
    await flushMicrotasks();

    expect(mockGetRuntimeGeneration).toHaveBeenCalledTimes(1);
    expect(mockMarkBackgroundRuntimeReady).toHaveBeenCalledWith(
      'main_storage_bootstrap',
      42,
    );
  });
});
