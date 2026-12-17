import { EAppRestartMode, appRestart } from '.';

jest.mock('../../platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { setting: { page: { restartApp: jest.fn() } } },
}));
jest.mock('@onekeyhq/shared/src/modules/BootRecovery', () => ({
  __esModule: true,
  default: { markBootSuccess: jest.fn() },
}));

describe('desktop app restart', () => {
  const options = { mode: EAppRestartMode.All, reason: 'fixture' };
  let desktopApiProxy: typeof globalThis.desktopApiProxy;

  beforeEach(() => {
    desktopApiProxy = globalThis.desktopApiProxy;
  });

  afterEach(() => {
    globalThis.desktopApiProxy = desktopApiProxy;
  });

  it('rejects when the reload IPC is unavailable', async () => {
    globalThis.desktopApiProxy = {} as typeof globalThis.desktopApiProxy;
    await expect(appRestart(options)).rejects.toThrow(
      'Desktop reload is unavailable',
    );
  });

  it('preserves a rejected reload IPC result', async () => {
    const error = new DOMException('fixture', 'InvalidStateError');
    const reload = jest
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(undefined);
    globalThis.desktopApiProxy = {
      system: { reload },
    } as unknown as typeof globalThis.desktopApiProxy;
    await expect(appRestart(options)).rejects.toBe(error);
    await expect(appRestart(options)).resolves.toBeUndefined();
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
