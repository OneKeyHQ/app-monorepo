jest.mock('../platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true, isMas: true },
}));

jest.mock('./utils/expoDevice', () => ({
  getExpoDeviceResult: () => ({}),
}));

jest.mock('./utils/uaParser', () => ({
  getUAParserResult: async () => ({
    browser: {},
    cpu: {},
    device: { model: 'Macintosh' },
    engine: {},
    os: { name: 'macOS' },
  }),
}));

const originalDesktopApi = Object.getOwnPropertyDescriptor(
  globalThis,
  'desktopApi',
);
const originalDesktopApiProxy = Object.getOwnPropertyDescriptor(
  globalThis,
  'desktopApiProxy',
);

describe('MAS device info', () => {
  const getSystemInfo = jest.fn();

  beforeEach(() => {
    getSystemInfo.mockReset();
    Object.defineProperty(globalThis, 'desktopApiProxy', {
      configurable: true,
      value: { system: { getSystemInfo } },
    });
  });

  afterEach(() => {
    if (originalDesktopApi) {
      Object.defineProperty(globalThis, 'desktopApi', originalDesktopApi);
    } else {
      Reflect.deleteProperty(globalThis, 'desktopApi');
    }
    if (originalDesktopApiProxy) {
      Object.defineProperty(
        globalThis,
        'desktopApiProxy',
        originalDesktopApiProxy,
      );
    } else {
      Reflect.deleteProperty(globalThis, 'desktopApiProxy');
    }
  });

  it('uses user-agent device info in the tray without invoking main-window IPC', async () => {
    Object.defineProperty(globalThis, 'desktopApi', {
      configurable: true,
      value: { sendTrayReady: jest.fn() },
    });
    getSystemInfo.mockRejectedValue(new Error('Tray IPC denied'));

    await jest.isolateModulesAsync(async () => {
      const { default: appDeviceInfo } = await import('./appDeviceInfo');
      await expect(appDeviceInfo.getDeviceInfo()).resolves.toMatchObject({
        displayName: 'Macintosh',
        os: { name: 'macOS' },
      });
    });
    expect(getSystemInfo).not.toHaveBeenCalled();
  });

  it('still invokes main-window IPC and propagates a real failure', async () => {
    Object.defineProperty(globalThis, 'desktopApi', {
      configurable: true,
      value: {},
    });
    const error = new Error('Main-window IPC failed');
    getSystemInfo.mockRejectedValue(error);

    await jest.isolateModulesAsync(async () => {
      const { default: appDeviceInfo } = await import('./appDeviceInfo');
      await expect(appDeviceInfo.getDeviceInfo()).rejects.toBe(error);
    });
    expect(getSystemInfo).toHaveBeenCalledTimes(1);
  });
});
