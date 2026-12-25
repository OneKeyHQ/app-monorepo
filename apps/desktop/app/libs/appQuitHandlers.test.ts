import { createBeforeQuitHandler } from './appQuitHandlers';

describe('appQuitHandlers quit-install timeout (V9)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([true, false])(
    'releases before-quit after timeout when installOnQuit hangs (Mac=%s)',
    (isMac) => {
      const quit = jest.fn();
      const handler = createBeforeQuitHandler({
        app: { quit },
        isMac,
        markAppQuitStarted: jest.fn(),
        unregisterShortcuts: jest.fn(),
        getBleQuitReady: () => true,
        setBleQuitReady: jest.fn(),
        getBleQuitStarted: () => false,
        setBleQuitStarted: jest.fn(),
        getNobleBleInitialization: () => Promise.resolve(undefined),
        disposeNobleBleSupport: jest.fn(),
        getTrezorBleSupports: () => new Set(),
        getDesktopApiAppUpdate: () => ({
          hasPreparedQuitInstall: () => true,
          installOnQuit: () => new Promise<boolean>(() => {}),
        }),
        destroyTrayManager: jest.fn(),
        resetBootFailCountOnGracefulQuit: jest.fn(),
        clearSystemIdleInterval: jest.fn(),
        getSafelyMainWindow: () => undefined,
        disposeContextMenu: jest.fn(),
        logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
      });

      const preventDefault = jest.fn();
      handler({ preventDefault });
      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(quit).not.toHaveBeenCalled();

      jest.advanceTimersByTime(10_000);
      if (isMac) {
        expect(quit).not.toHaveBeenCalled();
        jest.advanceTimersByTime(125_000);
      }
      jest.runAllTimers();
      expect(quit).toHaveBeenCalledTimes(1);
    },
  );
});
