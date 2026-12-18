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

const systemInfo = {
  system: { manufacturer: 'Apple', model: 'MacBook Pro', version: 'Mac15,3' },
  os: { distro: 'macOS', release: '15.4.1', arch: 'arm64' },
};

describe('MAS device info', () => {
  it('uses user-agent device info when no system information probe is registered', async () => {
    await jest.isolateModulesAsync(async () => {
      const { default: appDeviceInfo } = await import('./appDeviceInfo');
      await expect(appDeviceInfo.getDeviceInfo()).resolves.toMatchObject({
        displayName: 'Macintosh',
        os: { name: 'macOS' },
      });
    });
  });

  it('prefers the macOS system version for the model and caches the result', async () => {
    const getSystemInfo = jest.fn().mockResolvedValue(systemInfo);

    await jest.isolateModulesAsync(async () => {
      const { registerDesktopSystemInfoProbe } =
        await import('./desktopSystemInfoProbe');
      const { default: appDeviceInfo } = await import('./appDeviceInfo');
      registerDesktopSystemInfoProbe(getSystemInfo);

      const deviceInfo = await appDeviceInfo.getDeviceInfo();
      expect(deviceInfo).toMatchObject({
        displayName: 'Mac15,3',
        device: { model: 'Mac15,3', vendor: 'Apple' },
        os: { name: 'macOS', version: '15.4.1' },
        cpu: { architecture: ['arm64'] },
      });
      await expect(appDeviceInfo.getDeviceInfo()).resolves.toBe(deviceInfo);
    });
    expect(getSystemInfo).toHaveBeenCalledTimes(1);
  });

  it('propagates a real probe failure and retries on the next read', async () => {
    const error = new Error('Main-window IPC failed');
    const getSystemInfo = jest
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(systemInfo);

    await jest.isolateModulesAsync(async () => {
      const { registerDesktopSystemInfoProbe } =
        await import('./desktopSystemInfoProbe');
      const { default: appDeviceInfo } = await import('./appDeviceInfo');
      registerDesktopSystemInfoProbe(getSystemInfo);

      await expect(appDeviceInfo.getDeviceInfo()).rejects.toBe(error);
      await expect(appDeviceInfo.getDeviceInfo()).resolves.toMatchObject({
        displayName: 'Mac15,3',
      });
    });
    expect(getSystemInfo).toHaveBeenCalledTimes(2);
  });
});
