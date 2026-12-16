import type { AppStateStatus } from 'react-native';

let mockDeviceUtils: Record<string, unknown> = {};
let mockCurrentState: AppStateStatus | null;
const mockListeners = new Set<(state: AppStateStatus) => void>();
const mockRemoveListener = jest.fn(
  (listener: (state: AppStateStatus) => void) => {
    mockListeners.delete(listener);
  },
);
const mockAddEventListener = jest.fn(
  (_type: string, listener: (state: AppStateStatus) => void) => {
    mockListeners.add(listener);
    return { remove: () => mockRemoveListener(listener) };
  },
);

const appState = {
  get currentState() {
    return mockCurrentState;
  },
  addEventListener: mockAddEventListener,
};

const mockNativeLoggerWrite = jest.fn();

jest.mock('@onekeyfe/react-native-device-utils', () => ({
  get ReactNativeDeviceUtils() {
    return mockDeviceUtils;
  },
}));

jest.mock('../../modules3rdParty/react-native-file-logger', () => ({
  LogLevel: {
    Debug: 0,
    Info: 1,
    Warning: 2,
    Error: 3,
  },
  NativeLogger: {
    write: (...args: unknown[]) => {
      mockNativeLoggerWrite(...args);
    },
  },
}));

type IModule = typeof import('./index.ios');

function loadModule(): IModule {
  let loaded: IModule | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual<IModule>('./index.ios');
  });
  return loaded as IModule;
}

function notifyAppState(state: AppStateStatus) {
  mockCurrentState = state;
  mockListeners.forEach((notify) => notify(state));
}

describe('SkanConversion (iOS)', () => {
  let markNative: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockCurrentState = null;
    mockListeners.clear();
    markNative = jest.fn(() => Promise.resolve(undefined));
    mockDeviceUtils = { markSkanMilestones: markNative };
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('ORs milestones, passes the coarse rule, and logs the update result', async () => {
    markNative.mockResolvedValueOnce({
      fineValue: 35,
      coarseValue: 'medium',
      updated: true,
    });
    const { ESkanMilestone, SKAN_COARSE_RULE, markSkanMilestones } =
      loadModule();
    await markSkanMilestones(
      ESkanMilestone.WalletActivated,
      ESkanMilestone.HardwareWalletConnected,
    );
    expect(markNative).toHaveBeenCalledWith(34, SKAN_COARSE_RULE);
    expect(SKAN_COARSE_RULE).toEqual({ highMask: 24, mediumMask: 6 });
    expect(mockNativeLoggerWrite).toHaveBeenCalledWith(
      1,
      '[SkanConversion] Updated: milestones=WalletActivated,HardwareWalletConnected bits=34 fineValue=35 coarseValue=medium updated=true',
    );
  });

  it('logs when native reports unsupported iOS version', async () => {
    markNative.mockResolvedValueOnce(undefined);
    const { ESkanMilestone, markSkanMilestones } = loadModule();
    await markSkanMilestones(ESkanMilestone.AppOpened);
    expect(mockNativeLoggerWrite).toHaveBeenCalledWith(
      1,
      '[SkanConversion] Skipped: unsupported iOS version (milestones=AppOpened bits=1)',
    );
  });

  it('never rejects when the native update fails', async () => {
    markNative.mockRejectedValueOnce(new Error('window closed'));
    const { ESkanMilestone, markSkanMilestones } = loadModule();
    await expect(
      markSkanMilestones(ESkanMilestone.BackupCompleted),
    ).resolves.toBeUndefined();
    expect(mockNativeLoggerWrite).toHaveBeenCalledWith(
      2,
      '[SkanConversion] Update failed: milestones=BackupCompleted bits=4 error=window closed',
    );
    expect(console.warn).toHaveBeenCalledWith(
      '[SkanConversion] Conversion value update failed',
      'window closed',
    );
  });

  it('never rejects when NativeLogger.write throws', async () => {
    mockNativeLoggerWrite.mockImplementationOnce(() => {
      throw new TypeError('logger unavailable');
    });
    markNative.mockResolvedValueOnce({
      fineValue: 1,
      coarseValue: 'low',
      updated: true,
    });
    const { ESkanMilestone, markSkanMilestones } = loadModule();
    await expect(
      markSkanMilestones(ESkanMilestone.AppOpened),
    ).resolves.toBeUndefined();
  });

  it('skips a native shell without the SKAN API', async () => {
    mockDeviceUtils = {};
    const { ESkanMilestone, markSkanMilestones } = loadModule();
    await expect(
      markSkanMilestones(ESkanMilestone.AppOpened),
    ).resolves.toBeUndefined();
    expect(mockNativeLoggerWrite).toHaveBeenCalledWith(
      2,
      '[SkanConversion] Skipped: native API unavailable (milestones=AppOpened bits=1)',
    );
  });

  it('reports an active launch even when the first foreground lasts under 2.5 seconds', () => {
    jest.useFakeTimers({ now: 1_000_000 });
    mockCurrentState = 'active';
    const { installSkanAppStateListener, SKAN_COARSE_RULE } = loadModule();
    installSkanAppStateListener(appState);
    jest.advanceTimersByTime(500);
    notifyAppState('background');

    expect(markNative).toHaveBeenCalledTimes(1);
    expect(markNative).toHaveBeenCalledWith(1, SKAN_COARSE_RULE);
  });

  it.each([null, 'unknown', 'inactive', 'background'] as const)(
    'waits for the first active event when launched in state %s',
    (initialState) => {
      mockCurrentState = initialState;
      loadModule().installSkanAppStateListener(appState);
      expect(markNative).not.toHaveBeenCalled();

      notifyAppState('inactive');
      notifyAppState('active');
      expect(markNative).toHaveBeenCalledTimes(1);
    },
  );

  it('ignores duplicate active and interruptions within a foreground session', () => {
    mockCurrentState = 'active';
    loadModule().installSkanAppStateListener(appState);
    notifyAppState('active');
    notifyAppState('inactive');
    notifyAppState('active');
    expect(markNative).toHaveBeenCalledTimes(1);
  });

  it('reports a new foreground even seconds after the previous app open', () => {
    jest.useFakeTimers({ now: 1_000_000 });
    mockCurrentState = 'active';
    loadModule().installSkanAppStateListener(appState);

    jest.advanceTimersByTime(1000);
    notifyAppState('background');
    notifyAppState('background');
    notifyAppState('inactive');
    expect(markNative).toHaveBeenCalledTimes(1);
    notifyAppState('active');
    notifyAppState('active');
    expect(markNative).toHaveBeenCalledTimes(2);
  });

  it('tries again on the next foreground after a native rejection', async () => {
    mockCurrentState = 'active';
    markNative.mockRejectedValueOnce(new Error('submission pending'));
    loadModule().installSkanAppStateListener(appState);
    await Promise.resolve();
    expect(console.warn).toHaveBeenCalledWith(
      '[SkanConversion] Conversion value update failed',
      'submission pending',
    );
    notifyAppState('background');
    notifyAppState('active');
    expect(markNative).toHaveBeenCalledTimes(2);
  });

  it('installs once and can be reinstalled after cleanup', () => {
    mockCurrentState = 'active';
    const { installSkanAppStateListener } = loadModule();
    const stop = installSkanAppStateListener(appState);
    expect(installSkanAppStateListener(appState)).toBe(stop);
    expect(mockAddEventListener).toHaveBeenCalledTimes(1);
    expect(markNative).toHaveBeenCalledTimes(1);

    stop();
    stop();
    expect(mockRemoveListener).toHaveBeenCalledTimes(1);
    notifyAppState('background');
    notifyAppState('active');
    expect(markNative).toHaveBeenCalledTimes(1);

    const stopAgain = installSkanAppStateListener(appState);
    stop();
    expect(mockAddEventListener).toHaveBeenCalledTimes(2);
    expect(mockRemoveListener).toHaveBeenCalledTimes(1);
    expect(markNative).toHaveBeenCalledTimes(2);
    stopAgain();
  });

  it('does not observe app state in the non-iOS implementation', () => {
    mockCurrentState = 'active';
    const { installSkanAppStateListener } =
      jest.requireActual<typeof import('./index')>('./index');
    const stop = installSkanAppStateListener(appState);
    notifyAppState('background');
    notifyAppState('active');
    stop();
    expect(mockAddEventListener).not.toHaveBeenCalled();
    expect(markNative).not.toHaveBeenCalled();
  });
});
