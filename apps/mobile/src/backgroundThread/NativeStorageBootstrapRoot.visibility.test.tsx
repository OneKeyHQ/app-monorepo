/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import * as actualVisibilityContext from '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext';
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
const mockBeginInteractiveOperation = jest.fn<
  Promise<boolean>,
  [number, string, string, string, number]
>(async () => true);
const mockEndInteractiveOperation = jest.fn<Promise<boolean>, [number, string]>(
  async () => true,
);
let mockInteractiveOperationAvailable = false;
const mockGetRuntimeGeneration = jest.fn(async () => 42);
const mockMarkBackgroundRuntimeReady = jest.fn<void, unknown[]>(
  () => undefined,
);

jest.mock('@onekeyhq/shared/src/modules/BootRecovery', () => ({
  __esModule: true,
  default: {
    isIOSLifecycleCoordinatorAvailable: () => true,
    isIOSInteractiveOperationAvailable: () => mockInteractiveOperationAvailable,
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
    beginInteractiveOperation: (
      generation: number,
      source: string,
      sourceToken: string,
      operationToken: string,
      maxDurationMs: number,
    ) =>
      mockBeginInteractiveOperation(
        generation,
        source,
        sourceToken,
        operationToken,
        maxDurationMs,
      ),
    endInteractiveOperation: (generation: number, operationToken: string) =>
      mockEndInteractiveOperation(generation, operationToken),
  },
}));

jest.mock('@onekeyhq/shared/src/modules/BootRecovery/index.native', () => ({
  __esModule: true,
  default: {
    isIOSLifecycleCoordinatorAvailable: () => true,
    isIOSInteractiveOperationAvailable: () => mockInteractiveOperationAvailable,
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
    beginInteractiveOperation: (
      generation: number,
      source: string,
      sourceToken: string,
      operationToken: string,
      maxDurationMs: number,
    ) =>
      mockBeginInteractiveOperation(
        generation,
        source,
        sourceToken,
        operationToken,
        maxDurationMs,
      ),
    endInteractiveOperation: (generation: number, operationToken: string) =>
      mockEndInteractiveOperation(generation, operationToken),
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

const mockCallNativeStorage = jest.fn<Promise<unknown>, [unknown]>(
  async () => undefined,
);
const mockAppRestart = jest.fn<Promise<void>, [unknown]>(async () => undefined);
const mockClearPendingTravelModeLaunchEpochForRecovery = jest.fn<
  Promise<boolean>,
  []
>(async () => false);
const mockBootstrapNativeStorage = jest.fn<
  Promise<void>,
  [{ force?: boolean }]
>(async () => undefined);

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

let latestErrorScreenRetry: (() => Promise<void>) | undefined;
let latestErrorScreenRestart:
  | ((options: {
      failureStage: 'app' | 'jotai' | 'runtime-launch' | 'storage';
      reason: string;
    }) => Promise<void>)
  | undefined;
let latestErrorScreenStartRepair:
  | ((
      target: 'appStorage' | 'jotai',
      action?:
        | 'prepare'
        | 'complete'
        | 'reset'
        | 'close'
        | 'restart'
        | 'emergency',
    ) => Promise<void>)
  | undefined;

function MockErrorScreen({
  onBack,
  storageRepairInProgress,
  startStorageRepair,
  retryBootstrapAfterFailure,
  restartAfterBootstrapFailure,
}: {
  onBack?: () => void;
  storageRepairInProgress?: boolean;
  startStorageRepair?: (
    target: 'appStorage' | 'jotai',
    action?:
      | 'prepare'
      | 'complete'
      | 'reset'
      | 'close'
      | 'restart'
      | 'emergency',
  ) => Promise<void>;
  retryBootstrapAfterFailure?: () => Promise<void>;
  restartAfterBootstrapFailure?: (options: {
    failureStage: 'app' | 'jotai' | 'runtime-launch' | 'storage';
    reason: string;
  }) => Promise<void>;
}) {
  latestErrorScreenRetry = retryBootstrapAfterFailure;
  latestErrorScreenRestart = restartAfterBootstrapFailure;
  latestErrorScreenStartRepair = startStorageRepair;
  const visible = useIOSBootRecoveryMainUIVisibility();
  return (
    <div
      data-testid="recovery-error-screen"
      data-visible={String(visible)}
      data-repair-in-progress={String(Boolean(storageRepairInProgress))}
    >
      <button
        data-testid="recovery-error-screen-retry-bootstrap"
        onClick={() => void retryBootstrapAfterFailure?.()}
        type="button"
      >
        Retry Bootstrap
      </button>
      <button
        data-testid="recovery-error-screen-restart-app"
        onClick={() =>
          void restartAfterBootstrapFailure?.({
            failureStage: 'storage',
            reason: 'storage.bootstrap.restart',
          })
        }
        type="button"
      >
        Restart App
      </button>
      <button
        data-testid="recovery-error-screen-start-repair"
        onClick={() => void startStorageRepair?.('appStorage')}
        type="button"
      >
        Start Repair
      </button>
      <button
        data-testid="recovery-error-screen-start-restart"
        onClick={() => void startStorageRepair?.('appStorage', 'restart')}
        type="button"
      >
        Restart Repair
      </button>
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

const actualReact = jest.requireActual<typeof import('react')>('react');
const actualJsxRuntime =
  jest.requireActual<typeof import('react/jsx-runtime')>('react/jsx-runtime');

function loadFreshNativeStorageBootstrapRoot() {
  let RootComponent!: typeof NativeStorageBootstrapRoot;
  jest.isolateModules(() => {
    jest.doMock('react', () => actualReact);
    jest.doMock('react/jsx-runtime', () => actualJsxRuntime);
    jest.doMock(
      '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext',
      () => actualVisibilityContext,
    );
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    RootComponent = (
      require('./NativeStorageBootstrapRoot') as typeof import('./NativeStorageBootstrapRoot')
    ).NativeStorageBootstrapRoot;
  });
  return RootComponent;
}

describe('NativeStorageBootstrapRoot iOS boot recovery visibility', () => {
  beforeEach(() => {
    mockInteractiveOperationAvailable = false;
    latestErrorScreenRetry = undefined;
    latestErrorScreenRestart = undefined;
    latestErrorScreenStartRepair = undefined;
    mockGetRuntimeGeneration.mockReset();
    mockGetRuntimeGeneration.mockResolvedValue(42);
    mockReportMainUIReady.mockReset();
    mockReportMainUIReady.mockResolvedValue(undefined);
    mockRevokeMainUIReady.mockReset();
    mockRevokeMainUIReady.mockResolvedValue(undefined);
    mockBeginInteractiveOperation.mockReset();
    mockBeginInteractiveOperation.mockResolvedValue(true);
    mockEndInteractiveOperation.mockReset();
    mockEndInteractiveOperation.mockResolvedValue(true);
    mockCallNativeStorage.mockReset();
    mockAppRestart.mockReset();
    mockClearPendingTravelModeLaunchEpochForRecovery.mockReset();
    mockClearPendingTravelModeLaunchEpochForRecovery.mockResolvedValue(false);
    mockBootstrapNativeStorage.mockReset();
    mockBootstrapNativeStorage.mockResolvedValue(undefined);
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

  it('revokes error-screen readiness while storageRepairInProgress is true and resumes with a fresh token without a new layout when controls return', async () => {
    let rejectRepair!: (error: Error) => void;
    mockCallNativeStorage.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectRepair = reject;
        }),
    );

    render(<NativeStorageBootstrapRoot />);
    await flushMicrotasks();

    act(() => {
      requestNativeStorageRecovery('appStorage');
    });
    await flushMicrotasks();

    // 1. Error screen mounts and lays out -> reports token #1.
    const layoutTrigger = screen.getByTestId(
      'storage-recovery-interactive-trigger-layout',
    );
    act(() => {
      fireEvent.click(layoutTrigger);
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);
    const [source1, ready1, gen1, token1] = mockReportMainUIReady.mock.calls[0];
    expect(source1).toBe('NativeStorageBootstrapErrorScreen');
    expect(ready1).toBe(true);
    expect(gen1).toBe(42);
    expect(mockRevokeMainUIReady).not.toHaveBeenCalled();

    // 2. Starting repair replaces controls with a spinner (storageRepairInProgress=true):
    //    revokes token #1 synchronously while preserving layout tracking wrapper.
    act(() => {
      fireEvent.click(screen.getByTestId('recovery-error-screen-start-repair'));
    });
    expect(
      screen
        .getByTestId('recovery-error-screen')
        .getAttribute('data-repair-in-progress'),
    ).toBe('true');
    expect(
      screen.getByTestId('storage-recovery-interactive-trigger-layout'),
    ).toBeTruthy();
    expect(mockRevokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(mockRevokeMainUIReady).toHaveBeenCalledWith(42, token1);

    // Even a new layout event while repair is still running must not report readiness.
    act(() => {
      fireEvent.click(
        screen.getByTestId('storage-recovery-interactive-trigger-layout'),
      );
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);

    // 3. Repair fails -> controls return (storageRepairInProgress=false):
    //    resumes readiness WITHOUT another onLayout using a fresh non-stale token.
    await act(async () => {
      rejectRepair(new OneKeyLocalError('repair failed'));
      for (let i = 0; i < 8; i += 1) {
        await Promise.resolve();
      }
    });
    expect(
      screen
        .getByTestId('recovery-error-screen')
        .getAttribute('data-repair-in-progress'),
    ).toBe('false');
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
    const [source2, ready2, gen2, token2] = mockReportMainUIReady.mock.calls[1];
    expect(source2).toBe('NativeStorageBootstrapErrorScreen');
    expect(ready2).toBe(true);
    expect(gen2).toBe(42);
    expect(token2).not.toBe(token1);
  });

  it('hands off error-screen readiness into a bounded 90s storage repair lease on new iOS native, ends before restoring controls, and keeps readiness revoked when restart is scheduled', async () => {
    mockInteractiveOperationAvailable = true;
    const callOrder: string[] = [];
    mockEndInteractiveOperation.mockImplementation(async () => {
      callOrder.push('endInteractiveOperation');
      return true;
    });
    mockReportMainUIReady.mockImplementation(async () => {
      callOrder.push('reportMainUIReady');
    });

    let rejectRepair!: (error: Error) => void;
    mockCallNativeStorage.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectRepair = reject;
        }),
    );

    render(<NativeStorageBootstrapRoot />);
    await flushMicrotasks();

    act(() => {
      requestNativeStorageRecovery('appStorage');
    });
    await flushMicrotasks();

    act(() => {
      fireEvent.click(
        screen.getByTestId('storage-recovery-interactive-trigger-layout'),
      );
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);
    const token1 = mockReportMainUIReady.mock.calls[0][3];
    callOrder.length = 0;

    // Starting repair hands off token #1 to the bounded 90s lease (no racing revokeMainUIReady).
    act(() => {
      fireEvent.click(screen.getByTestId('recovery-error-screen-start-repair'));
    });
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockBeginInteractiveOperation).toHaveBeenCalledWith(
      42,
      'NativeStorageBootstrapErrorScreen',
      token1,
      expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
      90_000,
    );
    const opToken1 = mockBeginInteractiveOperation.mock.calls[0][3];
    expect(mockRevokeMainUIReady).not.toHaveBeenCalled();

    // Layout event while repair is running MUST NOT re-mint readiness.
    act(() => {
      fireEvent.click(
        screen.getByTestId('storage-recovery-interactive-trigger-layout'),
      );
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);

    // Repair fails -> ends lease strictly BEFORE restoring readiness with fresh token #2!
    await act(async () => {
      rejectRepair(new OneKeyLocalError('repair failed'));
      for (let i = 0; i < 8; i += 1) {
        await Promise.resolve();
      }
    });
    expect(mockEndInteractiveOperation).toHaveBeenCalledWith(42, opToken1);
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
    const token2 = mockReportMainUIReady.mock.calls[1][3];
    expect(token2).not.toBe(token1);
    expect(callOrder).toEqual(['endInteractiveOperation', 'reportMainUIReady']);

    // Restart action uses 15s bounded lease and keeps storageRepairInProgress=true
    // after restart is scheduled so readiness is not re-reported.
    mockAppRestart.mockResolvedValueOnce(undefined);
    await act(async () => {
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-start-restart'),
      );
      for (let i = 0; i < 8; i += 1) {
        await Promise.resolve();
      }
    });
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(2);
    expect(mockBeginInteractiveOperation).toHaveBeenLastCalledWith(
      42,
      'NativeStorageBootstrapErrorScreen',
      token2,
      expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
      15_000,
    );
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(2);
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
    expect(
      screen
        .getByTestId('recovery-error-screen')
        .getAttribute('data-repair-in-progress'),
    ).toBe('true');
  });

  it('leases in-process bootstrap retry while bootstrapError clears, blocks duplicates, restores token on failure, and ends lease on success', async () => {
    mockInteractiveOperationAvailable = true;
    const callOrder: string[] = [];
    mockEndInteractiveOperation.mockImplementation(async () => {
      callOrder.push('endInteractiveOperation');
      return true;
    });
    mockReportMainUIReady.mockImplementation(async (source) => {
      callOrder.push(`reportMainUIReady:${source}`);
    });

    let rejectRetry1!: (error: Error) => void;
    let resolveRetry2!: () => void;
    mockBootstrapNativeStorage
      .mockRejectedValueOnce(new Error('Initial storage bootstrap failed'))
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectRetry1 = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveRetry2 = resolve;
          }),
      );

    let resolveEpochCheck1!: (cleared: boolean) => void;
    mockClearPendingTravelModeLaunchEpochForRecovery
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveEpochCheck1 = resolve;
          }),
      )
      .mockResolvedValueOnce(false);

    const FreshRoot = loadFreshNativeStorageBootstrapRoot();
    render(<FreshRoot />);
    await flushMicrotasks();

    // Error screen mounts and lays out -> reports token #1 (before healthy).
    expect(screen.getByTestId('recovery-error-screen')).toBeTruthy();
    act(() => {
      fireEvent.click(
        screen.getByTestId('storage-recovery-interactive-trigger-layout'),
      );
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);
    const token1 = mockReportMainUIReady.mock.calls[0][3];
    callOrder.length = 0;

    // First Retry tap synchronously acquires the 75s lease before awaiting
    // pending-epoch cleanup; double-tapping while pending deduplicates.
    let retryPromise1: Promise<void> | undefined;
    let retryPromise2: Promise<void> | undefined;
    act(() => {
      retryPromise1 = latestErrorScreenRetry?.();
      retryPromise2 = latestErrorScreenRetry?.();
    });
    expect(retryPromise1).toBe(retryPromise2);
    expect(
      mockClearPendingTravelModeLaunchEpochForRecovery,
    ).toHaveBeenCalledTimes(1);
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockBeginInteractiveOperation).toHaveBeenCalledWith(
      42,
      'NativeStorageBootstrapErrorScreen',
      token1,
      expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
      75_000,
    );
    const opToken1 = mockBeginInteractiveOperation.mock.calls[0][3];
    expect(mockRevokeMainUIReady).not.toHaveBeenCalled();
    expect(mockEndInteractiveOperation).not.toHaveBeenCalled();

    // Epoch check resolves false -> keeps the same 75s lease while bootstrapError clears.
    await act(async () => {
      resolveEpochCheck1(false);
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.getByTestId('native-storage-bootstrap-waiting')).toBeTruthy();
    expect(screen.queryByTestId('recovery-error-screen')).toBeNull();
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(1);
    // Atomic handoff: no racing revokeMainUIReady, and hook stayed enabled so lease stays active!
    expect(mockRevokeMainUIReady).not.toHaveBeenCalled();
    expect(mockEndInteractiveOperation).not.toHaveBeenCalled();
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);

    // Stale/duplicate retry call while deferred bootstrap is loading is ignored.
    await act(async () => {
      void latestErrorScreenRetry?.();
      for (let i = 0; i < 4; i += 1) await Promise.resolve();
    });
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockBootstrapNativeStorage).toHaveBeenCalledTimes(2);

    // Retry #1 fails -> ends lease strictly BEFORE restoring fresh error-screen token #2.
    await act(async () => {
      rejectRetry1(new Error('Retry storage bootstrap failed'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.getByTestId('recovery-error-screen')).toBeTruthy();
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockEndInteractiveOperation).toHaveBeenCalledWith(42, opToken1);
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
    const token2 = mockReportMainUIReady.mock.calls[1][3];
    expect(token2).not.toBe(token1);
    expect(callOrder).toEqual([
      'endInteractiveOperation',
      'reportMainUIReady:NativeStorageBootstrapErrorScreen',
    ]);

    // Retry #2 hands off token #2 into bounded 75s lease and keeps it active while loading.
    callOrder.length = 0;
    await act(async () => {
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-retry-bootstrap'),
      );
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.getByTestId('native-storage-bootstrap-waiting')).toBeTruthy();
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(2);
    expect(mockBeginInteractiveOperation).toHaveBeenLastCalledWith(
      42,
      'NativeStorageBootstrapErrorScreen',
      token2,
      expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
      75_000,
    );
    const opToken2 = mockBeginInteractiveOperation.mock.calls[1][3];
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(1);

    // Retry #2 succeeds -> ends lease, mounts App, does NOT re-report error screen readiness.
    await act(async () => {
      resolveRetry2();
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
    });
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(2);
    expect(mockEndInteractiveOperation).toHaveBeenLastCalledWith(42, opToken2);
    expect(callOrder).toEqual(['endInteractiveOperation']);
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);

    const retainedSurface = screen.getByTestId('retained-app-surface');
    expect(retainedSurface.getAttribute('data-visible')).toBe('true');
    act(() => {
      fireEvent.click(retainedSurface);
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(3);
    expect(mockReportMainUIReady.mock.calls[2][0]).toBe('RetainedAppMainUI');
  });

  it('refuses retry lease before layout, and ends active retry lease on unmount or restart without double-ending', async () => {
    mockInteractiveOperationAvailable = true;

    let rejectRetryNoLayout!: (error: Error) => void;
    let resolveRetryUnmount!: () => void;
    mockBootstrapNativeStorage
      .mockRejectedValueOnce(new Error('Initial storage bootstrap failed'))
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectRetryNoLayout = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveRetryUnmount = resolve;
          }),
      );

    const FreshRoot1 = loadFreshNativeStorageBootstrapRoot();
    const { unmount } = render(<FreshRoot1 />);
    await flushMicrotasks();

    // 1. Before layout (no active readiness token): Retry must NOT grant a lease.
    await act(async () => {
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-retry-bootstrap'),
      );
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.getByTestId('native-storage-bootstrap-waiting')).toBeTruthy();
    expect(mockBeginInteractiveOperation).not.toHaveBeenCalled();

    await act(async () => {
      rejectRetryNoLayout(new Error('Still failing'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    // Still no layout -> still must not report readiness.
    expect(mockReportMainUIReady).not.toHaveBeenCalled();

    // 2. Layout fires -> token reported -> Retry acquires lease -> unmount ends lease immediately.
    act(() => {
      fireEvent.click(
        screen.getByTestId('storage-recovery-interactive-trigger-layout'),
      );
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-retry-bootstrap'),
      );
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(1);
    const unmountOpToken = mockBeginInteractiveOperation.mock.calls[0][3];
    expect(mockEndInteractiveOperation).not.toHaveBeenCalled();

    unmount();
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockEndInteractiveOperation).toHaveBeenCalledWith(
      42,
      unmountOpToken,
    );

    // Late settlement after unmount does not double-end or re-report.
    await act(async () => {
      resolveRetryUnmount();
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);

    // 3. Independent restart while an in-process retry is loading transfers the active
    //    lease to the restart, ends it once when restart settles, and supersedes the stale bootstrap promise.
    let resolveSupersededRetry!: () => void;
    let resolveSupersedingRestart!: () => void;
    mockBootstrapNativeStorage
      .mockRejectedValueOnce(new Error('Initial storage bootstrap failed 2'))
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveSupersededRetry = resolve;
          }),
      );
    mockAppRestart.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveSupersedingRestart = resolve;
        }),
    );

    const FreshRoot2 = loadFreshNativeStorageBootstrapRoot();
    render(<FreshRoot2 />);
    await flushMicrotasks();

    act(() => {
      fireEvent.click(
        screen.getByTestId('storage-recovery-interactive-trigger-layout'),
      );
    });
    await act(async () => {
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-retry-bootstrap'),
      );
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(2);
    const restartOpToken = mockBeginInteractiveOperation.mock.calls[1][3];
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(1);

    await act(async () => {
      void latestErrorScreenRestart?.({
        failureStage: 'storage',
        reason: 'storage.bootstrap.restart',
      });
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(2);
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockAppRestart).toHaveBeenCalledWith({
      mode: 'all',
      reason: 'storage.bootstrap.restart',
    });

    // Superseded bootstrap resolving while restart is still pending must not mount App
    // or prematurely end the transferred lease.
    await act(async () => {
      resolveSupersededRetry();
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.queryByTestId('retained-app-surface')).toBeNull();
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSupersedingRestart();
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(2);
    expect(mockEndInteractiveOperation).toHaveBeenLastCalledWith(
      42,
      restartOpToken,
    );
  });

  it('hands off Retry lease into Travel Mode pending-epoch restart without double-acquiring or early release, restores readiness on failure, and keeps revoked on success', async () => {
    mockInteractiveOperationAvailable = true;
    const callOrder: string[] = [];
    mockEndInteractiveOperation.mockImplementation(async () => {
      callOrder.push('endInteractiveOperation');
      return true;
    });
    mockReportMainUIReady.mockImplementation(async () => {
      callOrder.push('reportMainUIReady');
    });

    mockBootstrapNativeStorage.mockRejectedValueOnce(
      new Error('Initial storage bootstrap failed'),
    );
    let resolveEpochCheck1!: (cleared: boolean) => void;
    let rejectRestart1!: (error: Error) => void;
    let resolveRestart2!: () => void;
    mockClearPendingTravelModeLaunchEpochForRecovery
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveEpochCheck1 = resolve;
          }),
      )
      .mockResolvedValueOnce(true);
    mockAppRestart
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectRestart1 = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveRestart2 = resolve;
          }),
      );

    const FreshRoot = loadFreshNativeStorageBootstrapRoot();
    render(<FreshRoot />);
    await flushMicrotasks();

    act(() => {
      fireEvent.click(
        screen.getByTestId('storage-recovery-interactive-trigger-layout'),
      );
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);
    const token1 = mockReportMainUIReady.mock.calls[0][3];
    callOrder.length = 0;

    // 1. Retry acquires 75s lease synchronously before awaiting pending epoch;
    //    duplicate Retry clicks share the exact same promise.
    let retryPromise1: Promise<void> | undefined;
    let retryPromise2: Promise<void> | undefined;
    act(() => {
      retryPromise1 = latestErrorScreenRetry?.();
      retryPromise2 = latestErrorScreenRetry?.();
    });
    expect(retryPromise1).toBe(retryPromise2);
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockBeginInteractiveOperation).toHaveBeenCalledWith(
      42,
      'NativeStorageBootstrapErrorScreen',
      token1,
      expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
      75_000,
    );
    const opToken1 = mockBeginInteractiveOperation.mock.calls[0][3];
    expect(mockRevokeMainUIReady).not.toHaveBeenCalled();
    expect(mockEndInteractiveOperation).not.toHaveBeenCalled();

    // 2. Pending epoch resolves true -> hands off existing lease to restart without
    //    re-acquiring or ending early; clicks while restart is pending deduplicate.
    await act(async () => {
      resolveEpochCheck1(true);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(mockAppRestart).toHaveBeenCalledTimes(1);
    expect(mockAppRestart).toHaveBeenLastCalledWith({
      mode: 'all',
      reason: 'storage.bootstrap.retry.travel-mode-pending-epoch-cleared',
    });
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockEndInteractiveOperation).not.toHaveBeenCalled();

    let retryDuringRestart: Promise<void> | undefined;
    let restartDuringRestart: Promise<void> | undefined;
    act(() => {
      retryDuringRestart = latestErrorScreenRetry?.();
      restartDuringRestart = latestErrorScreenRestart?.({
        failureStage: 'storage',
        reason: 'storage.bootstrap.restart',
      });
    });
    expect(retryDuringRestart).toBeDefined();
    expect(retryDuringRestart).toBe(restartDuringRestart);
    expect(mockAppRestart).toHaveBeenCalledTimes(1);
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(
      mockClearPendingTravelModeLaunchEpochForRecovery,
    ).toHaveBeenCalledTimes(1);

    // 3. Handed-off restart fails -> ends lease once strictly BEFORE restoring fresh readiness.
    await act(async () => {
      rejectRestart1(new Error('Restart failed'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockEndInteractiveOperation).toHaveBeenCalledWith(42, opToken1);
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
    const token2 = mockReportMainUIReady.mock.calls[1][3];
    expect(token2).not.toBe(token1);
    expect(callOrder).toEqual(['endInteractiveOperation', 'reportMainUIReady']);

    // 4. Subsequent Retry -> pending epoch cleared -> restart succeeds:
    //    ends lease once and does NOT re-report readiness after restart is scheduled.
    callOrder.length = 0;
    await act(async () => {
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-retry-bootstrap'),
      );
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(2);
    const opToken2 = mockBeginInteractiveOperation.mock.calls[1][3];
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveRestart2();
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(2);
    expect(mockEndInteractiveOperation).toHaveBeenLastCalledWith(42, opToken2);
    expect(callOrder).toEqual(['endInteractiveOperation']);
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
    expect(mockBootstrapNativeStorage).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('recovery-error-screen')).toBeTruthy();
  });

  it('leases direct Restart App with 15s bounded lease on both ErrorScreen and fallback screen, deduplicates clicks, and restores readiness on failure', async () => {
    mockInteractiveOperationAvailable = true;
    const callOrder: string[] = [];
    mockEndInteractiveOperation.mockImplementation(async () => {
      callOrder.push('endInteractiveOperation');
      return true;
    });
    mockReportMainUIReady.mockImplementation(async () => {
      callOrder.push('reportMainUIReady');
    });

    // 1. Normal ErrorScreen direct Restart with deferred epoch clear + deferred restart.
    mockBootstrapNativeStorage.mockRejectedValueOnce(
      new Error('Initial storage bootstrap failed'),
    );
    let resolveEpochClear!: (cleared: boolean) => void;
    let rejectRestart!: (error: Error) => void;
    mockClearPendingTravelModeLaunchEpochForRecovery
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveEpochClear = resolve;
          }),
      )
      .mockResolvedValueOnce(false);
    mockAppRestart
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectRestart = reject;
          }),
      )
      .mockResolvedValueOnce(undefined);

    const FreshRoot1 = loadFreshNativeStorageBootstrapRoot();
    const { unmount } = render(<FreshRoot1 />);
    await flushMicrotasks();

    act(() => {
      fireEvent.click(
        screen.getByTestId('storage-recovery-interactive-trigger-layout'),
      );
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);
    const token1 = mockReportMainUIReady.mock.calls[0][3];
    callOrder.length = 0;

    let restartPromise1: Promise<void> | undefined;
    let restartPromise2: Promise<void> | undefined;
    let retryDuringRestart: Promise<void> | undefined;
    act(() => {
      restartPromise1 = latestErrorScreenRestart?.({
        failureStage: 'storage',
        reason: 'storage.bootstrap.restart',
      });
      restartPromise2 = latestErrorScreenRestart?.({
        failureStage: 'storage',
        reason: 'storage.bootstrap.restart',
      });
      retryDuringRestart = latestErrorScreenRetry?.();
    });
    expect(restartPromise1).toBe(restartPromise2);
    expect(retryDuringRestart).toBe(restartPromise1);
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockBeginInteractiveOperation).toHaveBeenCalledWith(
      42,
      'NativeStorageBootstrapErrorScreen',
      token1,
      expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
      15_000,
    );
    const opToken1 = mockBeginInteractiveOperation.mock.calls[0][3];
    expect(mockRevokeMainUIReady).not.toHaveBeenCalled();
    expect(mockEndInteractiveOperation).not.toHaveBeenCalled();

    await act(async () => {
      resolveEpochClear(false);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    });
    expect(mockAppRestart).toHaveBeenCalledTimes(1);
    expect(mockEndInteractiveOperation).not.toHaveBeenCalled();

    // Direct restart fails -> ends 15s lease strictly BEFORE restoring fresh readiness token #2.
    await act(async () => {
      rejectRestart(new Error('Direct restart failed'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockEndInteractiveOperation).toHaveBeenCalledWith(42, opToken1);
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
    const token2 = mockReportMainUIReady.mock.calls[1][3];
    expect(token2).not.toBe(token1);
    expect(callOrder).toEqual(['endInteractiveOperation', 'reportMainUIReady']);

    // Direct restart succeeds -> ends 15s lease and does NOT re-report readiness.
    callOrder.length = 0;
    await act(async () => {
      fireEvent.click(screen.getByTestId('recovery-error-screen-restart-app'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(2);
    expect(mockBeginInteractiveOperation).toHaveBeenLastCalledWith(
      42,
      'NativeStorageBootstrapErrorScreen',
      token2,
      expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
      15_000,
    );
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(2);
    expect(callOrder).toEqual(['endInteractiveOperation']);
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
    unmount();

    // 2. Fallback error screen restart also acquires 15s lease before await and recovers on failure.
    mockBootstrapNativeStorage.mockRejectedValueOnce(
      new Error('Initial storage bootstrap failed for fallback'),
    );
    mockErrorScreenModuleGetter = () => {
      throw new OneKeyLocalError('Deferred recovery screen load failed');
    };
    let rejectFallbackRestart!: (error: Error) => void;
    mockClearPendingTravelModeLaunchEpochForRecovery.mockResolvedValueOnce(
      false,
    );
    mockAppRestart.mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectFallbackRestart = reject;
        }),
    );

    const FreshRoot2 = loadFreshNativeStorageBootstrapRoot();
    render(<FreshRoot2 />);
    await flushMicrotasks();

    expect(
      screen.getByTestId('native-storage-error-screen-restart'),
    ).toBeTruthy();
    act(() => {
      fireEvent.click(screen.getByText('Trigger Layout'));
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(3);
    const fallbackToken1 = mockReportMainUIReady.mock.calls[2][3];
    callOrder.length = 0;

    act(() => {
      fireEvent.click(
        screen.getByTestId('native-storage-error-screen-restart'),
      );
      fireEvent.click(
        screen.getByTestId('native-storage-error-screen-restart'),
      );
    });
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(3);
    expect(mockBeginInteractiveOperation).toHaveBeenLastCalledWith(
      42,
      'NativeStorageBootstrapErrorScreen',
      fallbackToken1,
      expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
      15_000,
    );
    const fallbackOpToken = mockBeginInteractiveOperation.mock.calls[2][3];
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(2);

    await flushMicrotasks();
    await act(async () => {
      rejectFallbackRestart(new Error('Fallback restart failed'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockAppRestart).toHaveBeenLastCalledWith({
      mode: 'all',
      reason: 'storage.recovery-screen.restart',
    });
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(3);
    expect(mockEndInteractiveOperation).toHaveBeenLastCalledWith(
      42,
      fallbackOpToken,
    );
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(4);
    expect(mockReportMainUIReady.mock.calls[3][3]).not.toBe(fallbackToken1);
    expect(callOrder).toEqual(['endInteractiveOperation', 'reportMainUIReady']);
  });

  it('transfers Retry lease to Restart on supersession, serializes storage repair behind pending Retry or Restart across elapsed time, and grants a fresh 90s lease only after completion', async () => {
    mockInteractiveOperationAvailable = true;
    const callOrder: string[] = [];
    mockEndInteractiveOperation.mockImplementation(async () => {
      callOrder.push('endInteractiveOperation');
      return true;
    });
    mockReportMainUIReady.mockImplementation(async () => {
      callOrder.push('reportMainUIReady');
    });

    // 1. Retry pending-epoch superseded by direct Restart: lease transfers to Restart
    //    without a second begin, survives stale epoch resolution, and ends on Restart completion.
    mockBootstrapNativeStorage.mockRejectedValueOnce(
      new Error('Initial storage bootstrap failed'),
    );
    let resolveStaleEpochForRestart!: (cleared: boolean) => void;
    let resolveDirectRestart!: () => void;
    mockClearPendingTravelModeLaunchEpochForRecovery
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveStaleEpochForRestart = resolve;
          }),
      )
      .mockResolvedValueOnce(false);
    mockAppRestart.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveDirectRestart = resolve;
        }),
    );

    const FreshRoot1 = loadFreshNativeStorageBootstrapRoot();
    const { unmount: unmount1 } = render(<FreshRoot1 />);
    await flushMicrotasks();

    act(() => {
      fireEvent.click(
        screen.getByTestId('storage-recovery-interactive-trigger-layout'),
      );
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);

    act(() => {
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-retry-bootstrap'),
      );
    });
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(1);
    const retryOpToken1 = mockBeginInteractiveOperation.mock.calls[0][3];

    await act(async () => {
      fireEvent.click(screen.getByTestId('recovery-error-screen-restart-app'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockEndInteractiveOperation).not.toHaveBeenCalled();
    expect(mockAppRestart).toHaveBeenCalledTimes(1);
    expect(mockAppRestart).toHaveBeenLastCalledWith({
      mode: 'all',
      reason: 'storage.bootstrap.restart',
    });

    // Late stale epoch check resolving true must not trigger a second restart or end the transferred lease early.
    await act(async () => {
      resolveStaleEpochForRestart(true);
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockAppRestart).toHaveBeenCalledTimes(1);
    expect(mockBootstrapNativeStorage).toHaveBeenCalledTimes(1);
    expect(mockEndInteractiveOperation).not.toHaveBeenCalled();

    // Lease ends only when the superseding direct Restart finishes (no readiness re-report on success).
    await act(async () => {
      resolveDirectRestart();
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockEndInteractiveOperation).toHaveBeenCalledWith(42, retryOpToken1);
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);
    unmount1();

    jest.useFakeTimers();
    try {
      // 2. Retry pending across elapsed time serializes storage repair: clicking Try repair
      //    while Retry is pending reuses the Retry promise without starting repair, clearing
      //    busy state, or overlapping leases; after Retry fails and restores a fresh token,
      //    clicking Try repair starts with its full 90s lease.
      let rejectRetryBootstrap!: (error: Error) => void;
      mockBootstrapNativeStorage
        .mockRejectedValueOnce(new Error('Initial storage bootstrap failed 2'))
        .mockImplementationOnce(
          () =>
            new Promise<void>((_resolve, reject) => {
              rejectRetryBootstrap = reject;
            }),
        );
      let resolveRetryEpoch!: (cleared: boolean) => void;
      mockClearPendingTravelModeLaunchEpochForRecovery.mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveRetryEpoch = resolve;
          }),
      );
      let rejectRepairAfterRetry!: (error: Error) => void;
      mockCallNativeStorage.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectRepairAfterRetry = reject;
          }),
      );

      const FreshRoot2 = loadFreshNativeStorageBootstrapRoot();
      const { unmount: unmount2 } = render(<FreshRoot2 />);
      await flushMicrotasks();

      act(() => {
        fireEvent.click(
          screen.getByTestId('storage-recovery-interactive-trigger-layout'),
        );
      });
      expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
      const tokenBeforeRetry2 = mockReportMainUIReady.mock.calls[1][3];
      callOrder.length = 0;

      let retryPromise2: Promise<void> | undefined;
      act(() => {
        retryPromise2 = latestErrorScreenRetry?.();
      });
      expect(retryPromise2).toBeDefined();
      expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(2);
      expect(mockBeginInteractiveOperation).toHaveBeenLastCalledWith(
        42,
        'NativeStorageBootstrapErrorScreen',
        tokenBeforeRetry2,
        expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
        75_000,
      );
      const retryOpToken2 = mockBeginInteractiveOperation.mock.calls[1][3];

      // Even after 20s elapsed while Retry is pending in epoch check, Try repair must NOT start.
      act(() => {
        jest.advanceTimersByTime(20_000);
      });
      let repairDuringRetryEpoch: Promise<void> | undefined;
      act(() => {
        repairDuringRetryEpoch = latestErrorScreenStartRepair?.('appStorage');
        fireEvent.click(
          screen.getByTestId('recovery-error-screen-start-repair'),
        );
      });
      expect(repairDuringRetryEpoch).toBe(retryPromise2);
      expect(mockCallNativeStorage).not.toHaveBeenCalled();
      expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(2);
      expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(1);
      expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
      expect(
        screen
          .getByTestId('recovery-error-screen')
          .getAttribute('data-repair-in-progress'),
      ).toBe('false');

      // Epoch check finishes and enters in-process bootstrap retry; Try repair still reuses Retry.
      await act(async () => {
        resolveRetryEpoch(false);
        for (let i = 0; i < 8; i += 1) await Promise.resolve();
      });
      expect(
        screen.getByTestId('native-storage-bootstrap-waiting'),
      ).toBeTruthy();
      act(() => {
        jest.advanceTimersByTime(10_000);
      });
      let repairDuringRetryBootstrap: Promise<void> | undefined;
      act(() => {
        repairDuringRetryBootstrap =
          latestErrorScreenStartRepair?.('appStorage');
      });
      expect(repairDuringRetryBootstrap).toBe(retryPromise2);
      expect(mockCallNativeStorage).not.toHaveBeenCalled();
      expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(2);
      expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(1);
      expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);

      // Retry fails -> ends 75s lease strictly BEFORE restoring fresh readiness token.
      await act(async () => {
        rejectRetryBootstrap(new Error('Retry storage bootstrap failed'));
        for (let i = 0; i < 8; i += 1) await Promise.resolve();
      });
      expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(2);
      expect(mockEndInteractiveOperation).toHaveBeenLastCalledWith(
        42,
        retryOpToken2,
      );
      expect(mockReportMainUIReady).toHaveBeenCalledTimes(3);
      const tokenAfterRetryFailed = mockReportMainUIReady.mock.calls[2][3];
      expect(tokenAfterRetryFailed).not.toBe(tokenBeforeRetry2);
      expect(callOrder).toEqual([
        'endInteractiveOperation',
        'reportMainUIReady',
      ]);
      expect(mockCallNativeStorage).not.toHaveBeenCalled();

      // Now clicking Try repair starts Repair with a fresh, non-overlapping 90s lease.
      callOrder.length = 0;
      act(() => {
        fireEvent.click(
          screen.getByTestId('recovery-error-screen-start-repair'),
        );
      });
      expect(mockCallNativeStorage).toHaveBeenCalledTimes(1);
      expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(3);
      expect(mockBeginInteractiveOperation).toHaveBeenLastCalledWith(
        42,
        'NativeStorageBootstrapErrorScreen',
        tokenAfterRetryFailed,
        expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
        90_000,
      );
      const repairOpTokenAfterRetry =
        mockBeginInteractiveOperation.mock.calls[2][3];
      expect(repairOpTokenAfterRetry).not.toBe(retryOpToken2);
      expect(
        screen
          .getByTestId('recovery-error-screen')
          .getAttribute('data-repair-in-progress'),
      ).toBe('true');

      await act(async () => {
        rejectRepairAfterRetry(new OneKeyLocalError('repair failed'));
        for (let i = 0; i < 8; i += 1) await Promise.resolve();
      });
      expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(3);
      expect(mockEndInteractiveOperation).toHaveBeenLastCalledWith(
        42,
        repairOpTokenAfterRetry,
      );
      expect(mockReportMainUIReady).toHaveBeenCalledTimes(4);
      expect(mockReportMainUIReady.mock.calls[3][3]).not.toBe(
        tokenAfterRetryFailed,
      );
      expect(callOrder).toEqual([
        'endInteractiveOperation',
        'reportMainUIReady',
      ]);
      expect(
        screen
          .getByTestId('recovery-error-screen')
          .getAttribute('data-repair-in-progress'),
      ).toBe('false');
      unmount2();

      // 3. Direct Restart pending >15s serializes storage repair: clicking Try repair while
      //    Restart is pending does not start repair or inherit Restart's 15s lease; after
      //    Restart fails and restores a fresh token, clicking Try repair gets a full 90s lease.
      mockBootstrapNativeStorage.mockRejectedValueOnce(
        new Error('Initial storage bootstrap failed 3'),
      );
      let resolveRestartEpoch!: (cleared: boolean) => void;
      mockClearPendingTravelModeLaunchEpochForRecovery.mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveRestartEpoch = resolve;
          }),
      );
      let rejectDirectRestart!: (error: Error) => void;
      mockAppRestart.mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectDirectRestart = reject;
          }),
      );
      let rejectRepairAfterRestart!: (error: Error) => void;
      mockCallNativeStorage.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectRepairAfterRestart = reject;
          }),
      );

      const FreshRoot3 = loadFreshNativeStorageBootstrapRoot();
      render(<FreshRoot3 />);
      await flushMicrotasks();

      act(() => {
        fireEvent.click(
          screen.getByTestId('storage-recovery-interactive-trigger-layout'),
        );
      });
      expect(mockReportMainUIReady).toHaveBeenCalledTimes(5);
      const tokenBeforeRestart = mockReportMainUIReady.mock.calls[4][3];
      callOrder.length = 0;

      let restartPromise3: Promise<void> | undefined;
      act(() => {
        restartPromise3 = latestErrorScreenRestart?.({
          failureStage: 'storage',
          reason: 'storage.bootstrap.restart',
        });
      });
      expect(restartPromise3).toBeDefined();
      expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(4);
      expect(mockBeginInteractiveOperation).toHaveBeenLastCalledWith(
        42,
        'NativeStorageBootstrapErrorScreen',
        tokenBeforeRestart,
        expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
        15_000,
      );
      const restartOpToken3 = mockBeginInteractiveOperation.mock.calls[3][3];

      // After >15s elapsed while Restart is pending in epoch check, Try repair must NOT start.
      act(() => {
        jest.advanceTimersByTime(16_000);
      });
      let repairDuringRestartEpoch: Promise<void> | undefined;
      act(() => {
        repairDuringRestartEpoch = latestErrorScreenStartRepair?.('appStorage');
        fireEvent.click(
          screen.getByTestId('recovery-error-screen-start-repair'),
        );
      });
      expect(repairDuringRestartEpoch).toBe(restartPromise3);
      expect(mockCallNativeStorage).toHaveBeenCalledTimes(1);
      expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(4);
      expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(3);
      expect(mockReportMainUIReady).toHaveBeenCalledTimes(5);
      expect(
        screen
          .getByTestId('recovery-error-screen')
          .getAttribute('data-repair-in-progress'),
      ).toBe('false');

      // Epoch check completes and Restart proceeds to appRestart; Try repair still does NOT start.
      await act(async () => {
        resolveRestartEpoch(false);
        for (let i = 0; i < 8; i += 1) await Promise.resolve();
      });
      expect(mockAppRestart).toHaveBeenCalledTimes(2);
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      let repairDuringRestartCall: Promise<void> | undefined;
      act(() => {
        repairDuringRestartCall = latestErrorScreenStartRepair?.('appStorage');
        fireEvent.click(
          screen.getByTestId('recovery-error-screen-start-repair'),
        );
      });
      expect(repairDuringRestartCall).toBe(restartPromise3);
      expect(mockCallNativeStorage).toHaveBeenCalledTimes(1);
      expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(4);
      expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(3);
      expect(mockReportMainUIReady).toHaveBeenCalledTimes(5);
      expect(
        screen
          .getByTestId('recovery-error-screen')
          .getAttribute('data-repair-in-progress'),
      ).toBe('false');

      // Restart fails -> ends 15s lease strictly BEFORE restoring fresh readiness token.
      await act(async () => {
        rejectDirectRestart(new Error('Direct restart failed'));
        for (let i = 0; i < 8; i += 1) await Promise.resolve();
      });
      expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(4);
      expect(mockEndInteractiveOperation).toHaveBeenLastCalledWith(
        42,
        restartOpToken3,
      );
      expect(mockReportMainUIReady).toHaveBeenCalledTimes(6);
      const tokenAfterRestartFailed = mockReportMainUIReady.mock.calls[5][3];
      expect(tokenAfterRestartFailed).not.toBe(tokenBeforeRestart);
      expect(callOrder).toEqual([
        'endInteractiveOperation',
        'reportMainUIReady',
      ]);
      expect(mockCallNativeStorage).toHaveBeenCalledTimes(1);

      // Now clicking Try repair starts Repair with a fresh, non-overlapping 90s lease.
      callOrder.length = 0;
      act(() => {
        fireEvent.click(
          screen.getByTestId('recovery-error-screen-start-repair'),
        );
      });
      expect(mockCallNativeStorage).toHaveBeenCalledTimes(2);
      expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(5);
      expect(mockBeginInteractiveOperation).toHaveBeenLastCalledWith(
        42,
        'NativeStorageBootstrapErrorScreen',
        tokenAfterRestartFailed,
        expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
        90_000,
      );
      const repairOpTokenAfterRestart =
        mockBeginInteractiveOperation.mock.calls[4][3];
      expect(repairOpTokenAfterRestart).not.toBe(restartOpToken3);
      expect(
        screen
          .getByTestId('recovery-error-screen')
          .getAttribute('data-repair-in-progress'),
      ).toBe('true');

      await act(async () => {
        rejectRepairAfterRestart(new OneKeyLocalError('repair failed'));
        for (let i = 0; i < 8; i += 1) await Promise.resolve();
      });
      expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(5);
      expect(mockEndInteractiveOperation).toHaveBeenLastCalledWith(
        42,
        repairOpTokenAfterRestart,
      );
      expect(mockReportMainUIReady).toHaveBeenCalledTimes(7);
      expect(mockReportMainUIReady.mock.calls[6][3]).not.toBe(
        tokenAfterRestartFailed,
      );
      expect(callOrder).toEqual([
        'endInteractiveOperation',
        'reportMainUIReady',
      ]);
      expect(
        screen
          .getByTestId('recovery-error-screen')
          .getAttribute('data-repair-in-progress'),
      ).toBe('false');
    } finally {
      jest.useRealTimers();
    }
  });

  it('falls back cleanly on older iOS native without interactive operation bridge: revokes before pending-epoch/restart awaits and restores fresh token on failure or mounts App on success', async () => {
    mockInteractiveOperationAvailable = false;

    let rejectRetry1!: (error: Error) => void;
    let resolveRetry2!: () => void;
    let resolveEpochCheck1!: (cleared: boolean) => void;
    let rejectDirectRestart!: (error: Error) => void;
    mockBootstrapNativeStorage
      .mockRejectedValueOnce(new Error('Initial storage bootstrap failed'))
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectRetry1 = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveRetry2 = resolve;
          }),
      );
    mockClearPendingTravelModeLaunchEpochForRecovery
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolveEpochCheck1 = resolve;
          }),
      )
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false);
    mockAppRestart.mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectDirectRestart = reject;
        }),
    );

    const FreshRoot = loadFreshNativeStorageBootstrapRoot();
    render(<FreshRoot />);
    await flushMicrotasks();

    act(() => {
      fireEvent.click(
        screen.getByTestId('storage-recovery-interactive-trigger-layout'),
      );
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);
    const token1 = mockReportMainUIReady.mock.calls[0][3];

    // Retry #1 on older native: revokes token #1 synchronously BEFORE pending-epoch resolves.
    act(() => {
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-retry-bootstrap'),
      );
    });
    expect(mockBeginInteractiveOperation).not.toHaveBeenCalled();
    expect(mockRevokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(mockRevokeMainUIReady).toHaveBeenCalledWith(42, token1);

    await act(async () => {
      resolveEpochCheck1(false);
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.getByTestId('native-storage-bootstrap-waiting')).toBeTruthy();

    // Retry #1 fails -> restores fresh token #2 without needing a new onLayout.
    await act(async () => {
      rejectRetry1(new Error('Retry failed'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.getByTestId('recovery-error-screen')).toBeTruthy();
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
    const token2 = mockReportMainUIReady.mock.calls[1][3];
    expect(token2).not.toBe(token1);

    // Direct Restart on older native: revokes token #2 synchronously before await,
    // and restores fresh token #3 on failure.
    act(() => {
      fireEvent.click(screen.getByTestId('recovery-error-screen-restart-app'));
    });
    expect(mockRevokeMainUIReady).toHaveBeenCalledTimes(2);
    expect(mockRevokeMainUIReady).toHaveBeenLastCalledWith(42, token2);

    await flushMicrotasks();
    await act(async () => {
      rejectDirectRestart(new Error('Restart failed'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(3);
    const token3 = mockReportMainUIReady.mock.calls[2][3];
    expect(token3).not.toBe(token2);

    // Retry #2 revokes token #3 while loading, then succeeds -> mounts App without re-reporting error screen.
    await act(async () => {
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-retry-bootstrap'),
      );
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockRevokeMainUIReady).toHaveBeenCalledTimes(3);
    expect(mockRevokeMainUIReady).toHaveBeenLastCalledWith(42, token3);

    await act(async () => {
      resolveRetry2();
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
    });
    expect(mockBeginInteractiveOperation).not.toHaveBeenCalled();
    expect(mockEndInteractiveOperation).not.toHaveBeenCalled();
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(3);
    expect(
      screen.getByTestId('retained-app-surface').getAttribute('data-visible'),
    ).toBe('true');
  });

  it('hands off a Start Repair click made after positive layout while generation is pending once generation resolves, and skips dispatch if repair finishes before resolve', async () => {
    mockInteractiveOperationAvailable = true;
    jest.useFakeTimers();
    try {
      // 1. Repair clicked while generation is pending -> generation resolves while repair runs ->
      //    ordered reportMainUIReady + beginInteractiveOperation with remaining duration ->
      //    on failure, revokes synthetic token + ends op before restoring fresh readiness.
      const callOrder: string[] = [];
      let resolveRecoveryGeneration!: (gen: number) => void;
      const pendingGenerationPromise = new Promise<number>((resolve) => {
        resolveRecoveryGeneration = resolve;
      });
      mockGetRuntimeGeneration.mockImplementation(
        () => pendingGenerationPromise,
      );
      mockReportMainUIReady.mockImplementation(
        async (source, _ready, _gen, token) => {
          callOrder.push(`report:${source}:${token}`);
        },
      );
      mockRevokeMainUIReady.mockImplementation(async (_gen, token) => {
        callOrder.push(`revoke:${token}`);
      });
      mockBeginInteractiveOperation.mockImplementation(
        async (_gen, _source, sourceToken, opToken) => {
          callOrder.push(`begin:${sourceToken}->${opToken}`);
          return true;
        },
      );
      mockEndInteractiveOperation.mockImplementation(async (_gen, opToken) => {
        callOrder.push(`end:${opToken}`);
        return true;
      });

      mockBootstrapNativeStorage.mockRejectedValueOnce(
        new Error('Initial storage bootstrap failed'),
      );
      let rejectRepair!: (error: Error) => void;
      mockCallNativeStorage.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectRepair = reject;
          }),
      );

      const FreshRoot1 = loadFreshNativeStorageBootstrapRoot();
      const view1 = render(<FreshRoot1 />);
      await flushMicrotasks();

      // Positive layout while ErrorScreen generation lookup is still pending.
      act(() => {
        fireEvent.click(
          screen.getByTestId('storage-recovery-interactive-trigger-layout'),
        );
      });
      expect(mockReportMainUIReady).not.toHaveBeenCalled();

      // Click Start Repair immediately; storage repair starts without waiting for generation.
      act(() => {
        fireEvent.click(
          screen.getByTestId('recovery-error-screen-start-repair'),
        );
      });
      expect(mockCallNativeStorage).toHaveBeenCalledTimes(1);
      expect(
        screen
          .getByTestId('recovery-error-screen')
          .getAttribute('data-repair-in-progress'),
      ).toBe('true');
      expect(mockBeginInteractiveOperation).not.toHaveBeenCalled();

      act(() => {
        jest.advanceTimersByTime(3000);
      });

      await act(async () => {
        resolveRecoveryGeneration(42);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);
      expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(1);
      const syntheticToken = mockReportMainUIReady.mock.calls[0][3];
      const [opGen, opSource, opSourceToken, opToken, opDuration] =
        mockBeginInteractiveOperation.mock.calls[0];
      expect(opGen).toBe(42);
      expect(opSource).toBe('NativeStorageBootstrapErrorScreen');
      expect(opSourceToken).toBe(syntheticToken);
      expect(opToken).toMatch(/^NativeStorageBootstrapErrorScreen#op/);
      expect(opDuration).toBe(87_000);
      expect(callOrder).toEqual([
        `report:NativeStorageBootstrapErrorScreen:${syntheticToken}`,
        `begin:${syntheticToken}->${opToken}`,
      ]);

      // Repair failure synchronously revokes synthetic token + ends op BEFORE restoring fresh readiness.
      callOrder.length = 0;
      await act(async () => {
        rejectRepair(new OneKeyLocalError('repair failed'));
        for (let i = 0; i < 8; i += 1) {
          await Promise.resolve();
        }
      });
      expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
      const freshToken = mockReportMainUIReady.mock.calls[1][3];
      expect(freshToken).not.toBe(syntheticToken);
      expect(callOrder).toEqual([
        `revoke:${syntheticToken}`,
        `end:${opToken}`,
        `report:NativeStorageBootstrapErrorScreen:${freshToken}`,
      ]);
      view1.unmount();

      // 2. Fast repair failure before generation resolves does NOT dispatch a stale lease;
      //    once generation resolves after controls return, it reports normal readiness only.
      mockReportMainUIReady.mockClear();
      mockRevokeMainUIReady.mockClear();
      mockBeginInteractiveOperation.mockClear();
      mockEndInteractiveOperation.mockClear();
      mockGetRuntimeGeneration.mockReset();

      let resolveFastGen!: (gen: number) => void;
      const fastGenerationPromise = new Promise<number>((resolve) => {
        resolveFastGen = resolve;
      });
      mockGetRuntimeGeneration.mockImplementation(() => fastGenerationPromise);
      mockBootstrapNativeStorage.mockRejectedValueOnce(
        new Error('Initial storage bootstrap failed 2'),
      );
      mockCallNativeStorage.mockRejectedValueOnce(
        new OneKeyLocalError('fast repair failed'),
      );

      const FreshRoot2 = loadFreshNativeStorageBootstrapRoot();
      const view2 = render(<FreshRoot2 />);
      await flushMicrotasks();

      act(() => {
        fireEvent.click(
          screen.getByTestId('storage-recovery-interactive-trigger-layout'),
        );
      });

      await act(async () => {
        fireEvent.click(
          screen.getByTestId('recovery-error-screen-start-repair'),
        );
        for (let i = 0; i < 8; i += 1) {
          await Promise.resolve();
        }
      });
      expect(
        screen
          .getByTestId('recovery-error-screen')
          .getAttribute('data-repair-in-progress'),
      ).toBe('false');

      await act(async () => {
        resolveFastGen(42);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(mockBeginInteractiveOperation).not.toHaveBeenCalled();
      expect(mockEndInteractiveOperation).not.toHaveBeenCalled();
      expect(mockReportMainUIReady).toHaveBeenCalledTimes(1);
      expect(mockReportMainUIReady).toHaveBeenCalledWith(
        'NativeStorageBootstrapErrorScreen',
        true,
        42,
        expect.stringMatching(/^NativeStorageBootstrapErrorScreen#/),
      );
      view2.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});
