import {
  MAIN_RENDERER_RELOAD_WINDOW_MS,
  createMainRendererRecoveryState,
  createRenderProcessGoneHandler,
} from './rendererRecoveryHandlers';

import type { BrowserWindow } from 'electron';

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
