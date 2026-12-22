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

    // Double-tapping Retry while Travel Mode epoch check is pending deduplicates.
    act(() => {
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-retry-bootstrap'),
      );
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-retry-bootstrap'),
      );
    });
    expect(
      mockClearPendingTravelModeLaunchEpochForRecovery,
    ).toHaveBeenCalledTimes(1);
    expect(mockBeginInteractiveOperation).not.toHaveBeenCalled();

    // Epoch check resolves false -> starts bounded 75s in-process retry lease and clears bootstrapError.
    await act(async () => {
      resolveEpochCheck1(false);
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.getByTestId('native-storage-bootstrap-waiting')).toBeTruthy();
    expect(screen.queryByTestId('recovery-error-screen')).toBeNull();
    expect(mockBeginInteractiveOperation).toHaveBeenCalledTimes(1);
    expect(mockBeginInteractiveOperation).toHaveBeenCalledWith(
      42,
      'NativeStorageBootstrapErrorScreen',
      token1,
      expect.stringMatching(/^NativeStorageBootstrapErrorScreen#op/),
      75_000,
    );
    const opToken1 = mockBeginInteractiveOperation.mock.calls[0][3];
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

    // 3. Independent restart while an in-process retry is loading ends the lease immediately
    //    and supersedes the stale bootstrap promise.
    let resolveSupersededRetry!: () => void;
    mockBootstrapNativeStorage
      .mockRejectedValueOnce(new Error('Initial storage bootstrap failed 2'))
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveSupersededRetry = resolve;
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
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(2);
    expect(mockEndInteractiveOperation).toHaveBeenLastCalledWith(
      42,
      restartOpToken,
    );
    expect(mockAppRestart).toHaveBeenCalledWith({
      mode: 'all',
      reason: 'storage.bootstrap.restart',
    });

    // Superseded bootstrap resolving later must not mount App or double-end lease.
    await act(async () => {
      resolveSupersededRetry();
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.queryByTestId('retained-app-surface')).toBeNull();
    expect(mockEndInteractiveOperation).toHaveBeenCalledTimes(2);
  });

  it('preserves Travel Mode pending-epoch restart on Retry without granting an in-process retry lease', async () => {
    mockInteractiveOperationAvailable = true;
    mockBootstrapNativeStorage.mockRejectedValueOnce(
      new Error('Initial storage bootstrap failed'),
    );
    mockClearPendingTravelModeLaunchEpochForRecovery.mockResolvedValueOnce(
      true,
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

    await act(async () => {
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-retry-bootstrap'),
      );
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });

    expect(
      mockClearPendingTravelModeLaunchEpochForRecovery,
    ).toHaveBeenCalledTimes(1);
    expect(mockAppRestart).toHaveBeenCalledWith({
      mode: 'all',
      reason: 'storage.bootstrap.retry.travel-mode-pending-epoch-cleared',
    });
    expect(mockBeginInteractiveOperation).not.toHaveBeenCalled();
    expect(mockEndInteractiveOperation).not.toHaveBeenCalled();
    expect(mockBootstrapNativeStorage).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('recovery-error-screen')).toBeTruthy();
  });

  it('falls back cleanly on older iOS native without interactive operation bridge: revokes during retry loading and restores fresh token on failure or mounts App on success', async () => {
    mockInteractiveOperationAvailable = false;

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

    // Retry #1 on older native: no interactive lease bridge -> revokes token #1 while loading.
    await act(async () => {
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-retry-bootstrap'),
      );
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.getByTestId('native-storage-bootstrap-waiting')).toBeTruthy();
    expect(mockBeginInteractiveOperation).not.toHaveBeenCalled();
    expect(mockRevokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(mockRevokeMainUIReady).toHaveBeenCalledWith(42, token1);

    // Retry #1 fails -> restores fresh token #2 without needing a new onLayout.
    await act(async () => {
      rejectRetry1(new Error('Retry failed'));
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.getByTestId('recovery-error-screen')).toBeTruthy();
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
    const token2 = mockReportMainUIReady.mock.calls[1][3];
    expect(token2).not.toBe(token1);

    // Retry #2 revokes token #2 while loading, then succeeds -> mounts App without re-reporting error screen.
    await act(async () => {
      fireEvent.click(
        screen.getByTestId('recovery-error-screen-retry-bootstrap'),
      );
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(mockRevokeMainUIReady).toHaveBeenCalledTimes(2);
    expect(mockRevokeMainUIReady).toHaveBeenLastCalledWith(42, token2);

    await act(async () => {
      resolveRetry2();
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
    });
    expect(mockBeginInteractiveOperation).not.toHaveBeenCalled();
    expect(mockEndInteractiveOperation).not.toHaveBeenCalled();
    expect(mockReportMainUIReady).toHaveBeenCalledTimes(2);
    expect(
      screen.getByTestId('retained-app-surface').getAttribute('data-visible'),
    ).toBe('true');
  });
});
