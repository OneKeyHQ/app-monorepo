import { createBeforeQuitHandler } from './appQuitHandlers';
import {
  prepareRecoveryRetry,
  resetBootFailCountOnGracefulQuit,
} from './bootFailRecovery';
import {
  createMainWindowFactory,
  replaceFailedOtaWindow,
} from './mainWindowFactory';
import { OTA_BOOT_TIMEOUT_MS, createOtaBootWatchdog } from './otaBootWatchdog';
import { createRecoveryRetryHandler } from './recoveryRestart';
import {
  MAIN_RENDERER_RELOAD_WINDOW_MS,
  createMainRendererRecoveryState,
  createRenderProcessGoneHandler,
  isNativeRendererFailure,
  isOtaShellLoadFailure,
  isOtaStartupRendererFailure,
} from './rendererRecoveryHandlers';

import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';

jest.mock('electron-log/main', () => ({
  error: jest.fn(),
  warn: jest.fn(),
}));

function setup(
  onBeforeReload?: (reason: string) => void,
  onRendererGone?: (details: { reason: string }) => boolean,
  shouldReloadAfterCleanExit?: () => boolean,
) {
  const loadURL = jest.fn().mockResolvedValue(undefined);
  const browserWindow = { loadURL } as unknown as BrowserWindow;
  const onReloadLimitReached = jest.fn();
  const getSafelyBrowserWindow = jest.fn(
    (): BrowserWindow | undefined => browserWindow,
  );
  const isAppQuitStarted = jest.fn(() => false);
  const state = createMainRendererRecoveryState();
  const handleGone = createRenderProcessGoneHandler({
    state,
    getSafelyBrowserWindow,
    getAppShellUrl: () => 'file:///index.html',
    isAppQuitStarted,
    isBleQuitStarted: () => false,
    isSoftRestarting: () => false,
    setAppReady: jest.fn(),
    onReloadLimitReached,
    onBeforeReload,
    onRendererGone,
    shouldReloadAfterCleanExit,
  });
  const crash = (reason = 'crashed') => handleGone({}, { reason, exitCode: 5 });
  const finishDispatch = () => jest.runOnlyPendingTimers();
  return {
    browserWindow,
    loadURL,
    onReloadLimitReached,
    isAppQuitStarted,
    state,
    crash,
    finishDispatch,
  };
}

describe('main renderer crash recovery', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('reloads three times and hands the fourth exit to recovery', () => {
    const {
      browserWindow,
      loadURL,
      onReloadLimitReached,
      crash,
      finishDispatch,
    } = setup();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      crash();
      finishDispatch();
      expect(loadURL).toHaveBeenCalledTimes(attempt);
      expect(loadURL).toHaveBeenLastCalledWith('file:///index.html');
      expect(onReloadLimitReached).not.toHaveBeenCalled();
    }

    crash();
    expect(onReloadLimitReached).not.toHaveBeenCalled();
    finishDispatch();
    expect(loadURL).toHaveBeenCalledTimes(3);
    expect(onReloadLimitReached).toHaveBeenCalledTimes(1);
    expect(onReloadLimitReached).toHaveBeenCalledWith(browserWindow, {
      reason: 'renderer-crash',
    });
  });

  it.each(['launch-failed', 'integrity-failure'])(
    'treats %s as a native renderer failure and bounds reloads without rejecting OTA',
    (reason) => {
      const onTimeout = jest.fn();
      const boot = createOtaBootWatchdog({ enabled: true, onTimeout });
      const rejectOta = jest.fn();
      const { browserWindow, loadURL, onReloadLimitReached, state, crash } =
        setup(
          (reloadReason) => {
            expect(isNativeRendererFailure(reloadReason)).toBe(true);
            boot.beginDocument();
          },
          ({ reason: goneReason }) => {
            boot.invalidateDocument();
            if (
              boot.hasSucceeded() ||
              !isOtaStartupRendererFailure(goneReason)
            ) {
              return false;
            }
            rejectOta();
            return true;
          },
        );
      onReloadLimitReached.mockImplementation(() => boot.stop());
      boot.beginDocument();
      for (let attempt = 0; attempt < 4; attempt += 1) {
        crash(reason);
        jest.advanceTimersByTime(1);
      }
      expect(rejectOta).not.toHaveBeenCalled();
      expect(loadURL).toHaveBeenCalledTimes(3);
      expect(onReloadLimitReached).toHaveBeenCalledTimes(1);
      expect(onReloadLimitReached).toHaveBeenCalledWith(browserWindow, {
        reason: 'native-renderer-failure',
      });
      expect(state.bootFailed).toBe(false);
      jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS);
      expect(onTimeout).not.toHaveBeenCalled();
    },
  );

  it.each([-2, -3, -6])(
    'classifies Chromium shell load error %i without attributing a generic failure to OTA',
    (errorCode) => {
      expect(isOtaShellLoadFailure(errorCode)).toBe(errorCode === -6);
    },
  );

  it('preserves a real crash when later native failures exhaust reloads', () => {
    const {
      browserWindow,
      onReloadLimitReached,
      state,
      crash,
      finishDispatch,
    } = setup();
    for (const reason of [
      'crashed',
      'launch-failed',
      'integrity-failure',
      'launch-failed',
    ]) {
      crash(reason);
      finishDispatch();
    }
    expect(onReloadLimitReached).toHaveBeenCalledWith(browserWindow, {
      reason: 'renderer-crash',
    });
    expect(state.bootFailed).toBe(true);
  });

  it('arms the replacement renderer after a successful boot crashes', () => {
    const onTimeout = jest.fn();
    const boot = createOtaBootWatchdog({ enabled: true, onTimeout });
    const { crash, loadURL } = setup(() => boot.beginDocument());
    boot.beginDocument();
    expect(boot.markSucceeded(boot.connectDocument())).toBe(true);
    crash();
    jest.advanceTimersByTime(1);
    expect(loadURL).toHaveBeenCalledTimes(1);
    expect(boot.hasSucceeded()).toBe(false);
    expect(isOtaStartupRendererFailure('crashed')).toBe(true);
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('ignores clean renderer exit and leaves killed renderers to bounded recovery', () => {
    const { loadURL, crash, finishDispatch } = setup();
    crash('clean-exit');
    finishDispatch();
    expect(loadURL).not.toHaveBeenCalled();
    expect(isOtaStartupRendererFailure('clean-exit')).toBe(false);
    expect(isOtaStartupRendererFailure('killed')).toBe(false);
    crash('killed');
    finishDispatch();
    expect(loadURL).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['starting', 1],
    ['paused', 1],
    ['healthy', 0],
    ['quitting', 0],
  ] as const)('handles a clean renderer exit while %s', (phase, timeouts) => {
    const onTimeout = jest.fn();
    const boot = createOtaBootWatchdog({ enabled: true, onTimeout });
    const { crash, isAppQuitStarted, loadURL, onReloadLimitReached, state } =
      setup(
        () => boot.beginDocument(),
        ({ reason }) => {
          boot.invalidateDocument();
          return isOtaStartupRendererFailure(reason);
        },
        () => !boot.hasSucceeded(),
      );
    boot.beginDocument();
    const id = boot.connectDocument();
    jest.advanceTimersByTime(20_000);
    if (phase === 'paused') {
      boot.setResetPromptWaiting(id, true);
      jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS);
    } else if (phase === 'healthy') {
      expect(boot.markSucceeded(id)).toBe(true);
    } else if (phase === 'quitting') {
      isAppQuitStarted.mockReturnValue(true);
      boot.stop();
    }
    crash('clean-exit');
    expect(boot.markSucceeded(id)).toBe(false);
    jest.advanceTimersByTime(99_999);
    expect(onTimeout).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    jest.advanceTimersByTime(OTA_BOOT_TIMEOUT_MS);
    expect(onTimeout).toHaveBeenCalledTimes(timeouts);
    expect(loadURL).toHaveBeenCalledTimes(timeouts);
    expect(state.bootFailed).toBe(false);
    expect(onReloadLimitReached).not.toHaveBeenCalled();
  });

  it('opens recovery after repeated clean exits during OTA startup', () => {
    const {
      browserWindow,
      crash,
      finishDispatch,
      loadURL,
      onReloadLimitReached,
      state,
    } = setup(undefined, undefined, () => true);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      crash('clean-exit');
      finishDispatch();
    }
    expect(loadURL).toHaveBeenCalledTimes(3);
    expect(onReloadLimitReached.mock.calls).toEqual([
      [browserWindow, { reason: 'native-renderer-failure' }],
    ]);
    expect(state.bootFailed).toBe(false);
  });

  it('lets old reload attempts expire', () => {
    const { loadURL, onReloadLimitReached, crash, finishDispatch } = setup();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      crash();
      finishDispatch();
    }
    jest.advanceTimersByTime(MAIN_RENDERER_RELOAD_WINDOW_MS);
    crash();
    finishDispatch();
    expect(loadURL).toHaveBeenCalledTimes(4);
    expect(onReloadLimitReached).not.toHaveBeenCalled();
  });

  it('skips pending recovery when the app starts quitting', () => {
    const {
      loadURL,
      onReloadLimitReached,
      isAppQuitStarted,
      crash,
      finishDispatch,
    } = setup();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      crash();
      finishDispatch();
    }
    crash();
    isAppQuitStarted.mockReturnValue(true);
    finishDispatch();
    expect(loadURL).toHaveBeenCalledTimes(3);
    expect(onReloadLimitReached).not.toHaveBeenCalled();
  });
});

describe('OTA window replacement', () => {
  it.each(['success', 'rejected', 'quitting', 'another window', 'empty'])(
    'cleans up the replacement flag and handles %s',
    async (outcome) => {
      const window = { isDestroyed: () => false } as BrowserWindow;
      const error = new Error('window creation failed');
      const create = jest.fn(async (): Promise<BrowserWindow | null> => {
        if (outcome === 'success') return window;
        if (outcome === 'empty') return null;
        throw error;
      });
      const createWindow = createMainWindowFactory(create);
      let replacing = false;
      const onAllClosed = jest.fn();
      const exit = jest.fn();
      const logFailure = jest.fn();
      await replaceFailedOtaWindow({
        setReplacing: (value) => {
          replacing = value;
        },
        destroyWindow: () => {
          if (!replacing) onAllClosed();
        },
        createReplacement: () => {
          const promise = createWindow({ isSoftRestart: true });
          expect(createWindow({ isSoftRestart: true })).toBe(promise);
          return promise;
        },
        canExit: () => outcome !== 'quitting' && outcome !== 'another window',
        exit,
        logFailure,
      });
      expect(create).toHaveBeenCalledTimes(1);
      expect(onAllClosed).not.toHaveBeenCalled();
      expect(replacing).toBe(false);
      expect(logFailure).toHaveBeenCalledTimes(outcome === 'success' ? 0 : 1);
      expect(exit).toHaveBeenCalledTimes(
        outcome === 'rejected' || outcome === 'empty' ? 1 : 0,
      );
    },
  );
});

it.each([
  ['darwin', 'quit'],
  ['linux', 'exit'],
  ['win32', 'exit'],
] as const)(
  'restarts %s once through %s after preparing the retry',
  (platform, quitMethod) => {
    const calls: string[] = [];
    const app = {
      relaunch: jest.fn(() => calls.push('relaunch')),
      quit: jest.fn(() => calls.push('quit')),
      exit: jest.fn<void, [code?: number]>(() => {
        calls.push('exit');
      }),
    };
    const requestRetry = createRecoveryRetryHandler({
      app,
      platform,
      isMas: false,
      isRecoverySender: () => true,
      prepareRetry: () => calls.push('prepare'),
    });

    const event = {} as IpcMainInvokeEvent;
    requestRetry(event);
    requestRetry(event);

    expect(calls).toEqual(['prepare', 'relaunch', quitMethod]);
    if (quitMethod === 'exit') expect(app.exit).toHaveBeenCalledWith(0);
  },
);

it.each(['active', 'unused', 'timed out'])(
  'finishes %s BLE shutdown before quitting from recovery',
  async (ble) => {
    jest.useFakeTimers();
    try {
      const events: string[] = [];
      const window = { removeAllListeners: jest.fn(), close: jest.fn() };
      const selectedOta = { appVersion: '6.7.0', bundleVersion: '2' };
      const store = {
        getBootAttempt: () => ({
          ...selectedOta,
          buildNumber: '100',
          count: 2,
        }),
        getWindowInitializationAttempts: () => 0,
        resetWindowInitializationAttempts: jest.fn(),
        getConsecutiveBootFailCount: () => 2,
        resetConsecutiveBootFailCount: jest.fn(),
      };
      let bleQuitStarted = false;
      let bleQuitReady = false;
      const app = {
        relaunch: jest.fn(() => events.push('relaunch')),
        exit: jest.fn(),
        quit: jest.fn<void, []>(),
      };
      const beforeQuit = createBeforeQuitHandler({
        app,
        isMac: true,
        logger: {
          info: jest.fn(),
          warn: () => events.push('dispose-timeout'),
          error: jest.fn(),
        },
        getDesktopApiAppUpdate: jest.fn(),
        markAppQuitStarted: jest.fn(),
        unregisterShortcuts: jest.fn(),
        getBleQuitStarted: () => bleQuitStarted,
        setBleQuitStarted: (started) => {
          bleQuitStarted = started;
        },
        getBleQuitReady: () => bleQuitReady,
        setBleQuitReady: (ready) => {
          bleQuitReady = ready;
        },
        getNobleBleInitialization: () =>
          ble === 'timed out' ? new Promise(() => {}) : Promise.resolve(),
        getTrezorBleSupports: () => new Set(),
        disposeNobleBleSupport: async (release) => {
          if (ble === 'unused') return;
          await new Promise((resolve) => setTimeout(resolve, 30));
          release({ stop: () => events.push('native-stop') });
        },
        getSafelyMainWindow: () => window,
        destroyTrayManager: jest.fn(),
        resetBootFailCountOnGracefulQuit: () =>
          resetBootFailCountOnGracefulQuit({
            store,
            mainRendererBootFailed: true,
          }),
        clearSystemIdleInterval: jest.fn(),
        disposeContextMenu: jest.fn(),
      });
      app.quit.mockImplementation(() => {
        const preventDefault = jest.fn();
        beforeQuit({ preventDefault });
        if (!preventDefault.mock.calls.length) events.push('will-quit');
      });
      const requestRetry = createRecoveryRetryHandler({
        app,
        platform: 'darwin',
        isMas: false,
        isRecoverySender: () => true,
        prepareRetry: () =>
          prepareRecoveryRetry(store, {
            reason: 'renderer-crash',
            selectedOta,
          }),
      });
      const event = {} as IpcMainInvokeEvent;
      requestRetry(event);
      requestRetry(event);
      expect(events).toEqual(['relaunch']);
      expect(window.close).not.toHaveBeenCalled();

      await jest.runAllTimersAsync();
      expect(events).toEqual([
        'relaunch',
        ...(ble === 'timed out' ? ['dispose-timeout'] : []),
        ...(ble === 'unused' ? [] : ['native-stop']),
        'will-quit',
      ]);
      expect(window.removeAllListeners).toHaveBeenCalledWith('close');
      expect(window.close).toHaveBeenCalledTimes(1);
      expect(store.resetConsecutiveBootFailCount).not.toHaveBeenCalled();
      expect(app.exit).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  },
);
