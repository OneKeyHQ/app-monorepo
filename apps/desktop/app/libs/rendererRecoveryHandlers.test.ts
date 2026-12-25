import { createBeforeQuitHandler } from './appQuitHandlers';
import {
  prepareRecoveryRetry,
  resetBootFailCountOnGracefulQuit,
} from './bootFailRecovery';
import { createRecoveryRetryHandler } from './recoveryRestart';
import {
  MAIN_RENDERER_RELOAD_WINDOW_MS,
  createMainRendererRecoveryState,
  createRenderProcessGoneHandler,
} from './rendererRecoveryHandlers';

import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';

jest.mock('electron-log/main', () => ({
  error: jest.fn(),
  warn: jest.fn(),
}));

function setup() {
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
  });
  const crash = () => handleGone({}, { reason: 'crashed', exitCode: 5 });
  const finishDispatch = () => jest.runOnlyPendingTimers();
  return {
    browserWindow,
    loadURL,
    onReloadLimitReached,
    isAppQuitStarted,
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
    expect(onReloadLimitReached).toHaveBeenCalledWith(browserWindow);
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
        getUpdateBundleData: () => selectedOta,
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
        getDesktopApiAppUpdate: () => ({
          hasPreparedQuitInstall: () => false,
          installOnQuit: jest.fn(),
        }),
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
