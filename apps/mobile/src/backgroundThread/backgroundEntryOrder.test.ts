import type { IBackgroundThreadRequest } from './rpcProtocol';

const mockLoadOrder: string[] = [];

let mockRequestExecutor:
  | ((request: IBackgroundThreadRequest) => Promise<unknown>)
  | undefined;
const mockCallBackgroundMethod = jest.fn(async () => 'service-result');
const mockRunTransportServiceCall = jest.fn(
  async ({ operation }: { operation: () => Promise<unknown> }) => operation(),
);

let mockResolveExecutorInstalled: (() => void) | undefined;
const mockExecutorInstalled = new Promise<void>((resolve) => {
  mockResolveExecutorInstalled = resolve;
});
let mockResolveTravelModeAcknowledgement: (() => void) | undefined;
const mockTravelModeAcknowledgement = new Promise<void>((resolve) => {
  mockResolveTravelModeAcknowledgement = resolve;
});
let mockResolveBusinessLoaded: (() => void) | undefined;
const mockBusinessLoaded = new Promise<void>((resolve) => {
  mockResolveBusinessLoaded = resolve;
});

jest.mock('@onekeyhq/shared/src/polyfills', () => {
  mockLoadOrder.push('polyfills');
  return {};
});

jest.mock('@onekeyhq/shared/src/errors/nativePromiseRejectionTracker', () => ({
  prepareNativePromiseRejectionTracker: jest.fn(() => {
    mockLoadOrder.push('promise-rejection-tracker-ready');
  }),
}));

jest.mock('../security/finishMobileLockdown', () => ({
  finishMobileLockdown: jest.fn((runtime: 'main' | 'background') => {
    mockLoadOrder.push(`lockdown-${runtime}`);
  }),
}));

jest.mock('@onekeyhq/shared/src/polyfills/runtimeCapabilities', () => ({
  markRuntimePolyfillsReady: jest.fn(() => {
    mockLoadOrder.push('polyfills-ready');
  }),
}));

jest.mock('@onekeyhq/shared/src/modules3rdParty/sentry', () => ({
  initSentry: jest.fn(() => {
    mockLoadOrder.push('sentry');
  }),
}));

const mockNativeLoggerWrite = jest.fn();
const mockMarkBackgroundRuntimeReady = jest.fn<
  void,
  [string, (number | null | undefined)?]
>();
const mockGetRuntimeGeneration = jest.fn<
  Promise<number | null>,
  [('main' | 'background')?]
>(async () => 7);

jest.mock(
  '@onekeyhq/shared/src/modules3rdParty/react-native-file-logger',
  () => ({
    LogLevel: { Info: 'info' },
    NativeLogger: { write: mockNativeLoggerWrite },
  }),
);

jest.mock('@onekeyhq/shared/src/modules/BootRecovery', () => ({
  __esModule: true,
  default: {
    getRuntimeGeneration: (runtime?: 'main' | 'background') =>
      mockGetRuntimeGeneration(runtime),
    markBackgroundRuntimeReady: (source: string, generation?: number | null) =>
      mockMarkBackgroundRuntimeReady(source, generation),
  },
}));

jest.mock('react-native', () => ({
  AppRegistry: { registerComponent: jest.fn() },
  Platform: { OS: 'ios' },
}));

jest.mock('./setupBackgroundThreadRPCHandler', () => {
  mockLoadOrder.push('handler');
  return {
    reportBackgroundThreadInitializationFailure: jest.fn(),
    setBackgroundThreadRequestExecutor: jest.fn(
      (executor: (request: IBackgroundThreadRequest) => Promise<unknown>) => {
        mockRequestExecutor = executor;
        mockLoadOrder.push('executor');
        mockResolveExecutorInstalled?.();
      },
    ),
  };
});

jest.mock('@onekeyhq/kit-bg/src/apis/TravelModeCommandDispatcher', () => ({
  travelModeCommandDispatcher: {
    runTransportServiceCall: mockRunTransportServiceCall,
  },
}));

jest.mock('@onekeyhq/shared/src/storage/nativeStorageExecutor', () => {
  mockLoadOrder.push('storage');
  return {
    executeNativeStorageRequest: jest.fn(async () => undefined),
    prepareNativeStorageForBackgroundStartup: jest.fn(async () => undefined),
  };
});

jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {},
}));

jest.mock(
  '@onekeyhq/shared/src/travelMode/runtimeLaunchAcknowledgement',
  () => ({
    completeTravelModeRuntimeLaunchAcknowledgement: jest.fn(async () => {
      mockLoadOrder.push('travel-mode-ack-start');
      await mockTravelModeAcknowledgement;
      mockLoadOrder.push('travel-mode-ack-complete');
      return true;
    }),
  }),
);

jest.mock('@onekeyhq/shared/src/travelMode/runtimeLaunchGate', () => ({
  installTravelModeRuntimeLaunchGate: jest.fn(() => {
    mockLoadOrder.push('gate-installed');
    return true;
  }),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => {
  mockLoadOrder.push('business');
  mockResolveBusinessLoaded?.();
  return {
    __esModule: true,
    default: {
      bridgeReceiveHandler: jest.fn(),
      callBackgroundMethod: mockCallBackgroundMethod,
    },
  };
});

describe('background entry initialization order', () => {
  it('installs the bootstrap-only RPC executor before acknowledgement completes or business modules load', async () => {
    jest.isolateModules(() => {
      require('../../background');
    });

    await mockExecutorInstalled;

    expect(mockLoadOrder).toEqual([
      'polyfills',
      'promise-rejection-tracker-ready',
      'lockdown-background',
      'polyfills-ready',
      'sentry',
      'handler',
      'storage',
      'travel-mode-ack-start',
      'gate-installed',
      'executor',
    ]);

    mockResolveTravelModeAcknowledgement?.();
    await mockBusinessLoaded;
    expect(mockLoadOrder).toEqual([
      'polyfills',
      'promise-rejection-tracker-ready',
      'lockdown-background',
      'polyfills-ready',
      'sentry',
      'handler',
      'storage',
      'travel-mode-ack-start',
      'gate-installed',
      'executor',
      'travel-mode-ack-complete',
      'business',
    ]);

    mockRunTransportServiceCall.mockRejectedValueOnce(
      new Error('Unknown error'),
    );
    await expect(
      mockRequestExecutor?.({
        type: 'service-call',
        method: 'serviceFutureFeature.runFutureCommand',
        params: [],
        sync: false,
      }),
    ).rejects.toThrow('Unknown error');
    expect(mockRunTransportServiceCall).toHaveBeenCalledWith({
      method: 'serviceFutureFeature.runFutureCommand',
      operation: expect.any(Function),
    });
    expect(mockCallBackgroundMethod).not.toHaveBeenCalled();
  });

  it('logs fixed non-sensitive text via bgEntryLog and stays best-effort if BootRecovery checkpoint throws', async () => {
    const { OneKeyLocalError } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@onekeyhq/shared/src/errors') as typeof import('@onekeyhq/shared/src/errors');
    mockNativeLoggerWrite.mockClear();
    mockMarkBackgroundRuntimeReady.mockImplementationOnce(() => {
      throw new OneKeyLocalError('sensitive-mnemonic-must-not-appear');
    });

    jest.isolateModules(() => {
      require('../../background');
    });
    for (let index = 0; index < 10; index += 1) {
      await Promise.resolve();
    }

    const logMessages = mockNativeLoggerWrite.mock.calls.map((call) =>
      String(call[1]),
    );
    expect(
      logMessages.some((msg) =>
        /^\[BackgroundEntry\] boot recovery background checkpoint failed in \d+ms \(\+\d+ms\)$/.test(
          msg,
        ),
      ),
    ).toBe(true);
    expect(logMessages.some((msg) => msg.includes('sensitive-mnemonic'))).toBe(
      false,
    );
    expect(
      logMessages.some((msg) =>
        msg.startsWith('[BackgroundEntry] entry JS initialized in '),
      ),
    ).toBe(true);
    expect(mockGetRuntimeGeneration).toHaveBeenCalledWith('background');
    expect(mockMarkBackgroundRuntimeReady).toHaveBeenCalledWith(
      'background_entry',
      7,
    );
  });

  it('retries transient initial background runtime generation failure once at checkpoint', async () => {
    mockGetRuntimeGeneration.mockReset();
    mockMarkBackgroundRuntimeReady.mockReset();
    mockGetRuntimeGeneration
      .mockRejectedValueOnce(new Error('transient bg bridge error'))
      .mockResolvedValueOnce(19);

    jest.isolateModules(() => {
      require('../../background');
    });
    for (let index = 0; index < 15; index += 1) {
      await Promise.resolve();
    }

    expect(mockGetRuntimeGeneration).toHaveBeenCalledTimes(2);
    expect(mockGetRuntimeGeneration).toHaveBeenNthCalledWith(1, 'background');
    expect(mockGetRuntimeGeneration).toHaveBeenNthCalledWith(2, 'background');
    expect(mockMarkBackgroundRuntimeReady).toHaveBeenCalledWith(
      'background_entry',
      19,
    );
  });
});
