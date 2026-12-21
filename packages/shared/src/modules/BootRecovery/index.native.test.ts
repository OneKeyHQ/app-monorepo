describe('BootRecovery native compatibility bridge', () => {
  const originalRuntimeKind = (
    globalThis as typeof globalThis & {
      __ONEKEY_RUNTIME_KIND__?: 'main' | 'background';
    }
  ).__ONEKEY_RUNTIME_KIND__;

  afterEach(() => {
    jest.resetModules();
    (
      globalThis as typeof globalThis & {
        __ONEKEY_RUNTIME_KIND__?: 'main' | 'background';
      }
    ).__ONEKEY_RUNTIME_KIND__ = originalRuntimeKind;
  });

  function loadModule({
    platformOS,
    iosNativeModule,
    runtimeKind = 'main',
  }: {
    platformOS: 'ios' | 'android';
    iosNativeModule?: Record<string, jest.Mock>;
    runtimeKind?: 'main' | 'background';
  }) {
    (
      globalThis as typeof globalThis & {
        __ONEKEY_RUNTIME_KIND__?: 'main' | 'background';
      }
    ).__ONEKEY_RUNTIME_KIND__ = runtimeKind;

    const deviceUtilsMock = {
      markBootSuccess: jest.fn(),
      setConsecutiveBootFailCount: jest.fn(),
      getAndClearRecoveryAction: jest.fn(async () => 'auto_repair'),
    };

    jest.doMock('@onekeyfe/react-native-device-utils', () => ({
      ReactNativeDeviceUtils: deviceUtilsMock,
    }));
    jest.doMock('react-native', () => ({
      Platform: { OS: platformOS },
      NativeModules: iosNativeModule
        ? { OneKeyBootRecovery: iosNativeModule }
        : {},
    }));

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const BootRecovery = (
      require('./index.native') as typeof import('./index.native')
    ).default;

    return { BootRecovery, deviceUtilsMock };
  }

  it('uses OneKeyBootRecovery coordinator on new iOS native, requires positive generation and layout, and blocks background runtime', async () => {
    const iosMod = {
      markBackgroundRuntimeReady: jest.fn(),
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn(async () => true),
      revokeMainUIReady: jest.fn(async () => true),
      getRuntimeGeneration: jest.fn(async () => 4),
      preparePlannedRestart: jest.fn(async () => ({
        generation: 5,
        confirmedFailureCount: 1,
        phase: 'interrupted',
      })),
      requestForcedRecovery: jest.fn(async () => true),
    };

    const { BootRecovery, deviceUtilsMock } = loadModule({
      platformOS: 'ios',
      iosNativeModule: iosMod,
      runtimeKind: 'main',
    });

    expect(BootRecovery.isIOSLifecycleCoordinatorAvailable()).toBe(true);
    BootRecovery.markBackgroundRuntimeReady('main_storage_bootstrap');
    expect(iosMod.markBackgroundRuntimeReady).toHaveBeenCalledWith(
      'main_storage_bootstrap',
    );
    expect(await BootRecovery.getRuntimeGeneration()).toBe(4);

    // Must reject null/zero generation and false hasLayout without calling native!
    expect(
      await BootRecovery.reportMainUIReady('NavigationContainer', true, null),
    ).toBe(false);
    expect(
      await BootRecovery.reportMainUIReady('NavigationContainer', true, 0),
    ).toBe(false);
    expect(
      await BootRecovery.reportMainUIReady('NavigationContainer', false, 4),
    ).toBe(false);
    expect(iosMod.markMainUIReady).not.toHaveBeenCalled();
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Valid generation + real layout without token uses legacy 3-arg markMainUIReady.
    expect(
      await BootRecovery.reportMainUIReady('NavigationContainer', true, 4),
    ).toBe(true);
    expect(iosMod.markMainUIReady).toHaveBeenCalledWith(
      4,
      'NavigationContainer',
      true,
    );

    // Valid generation + real layout + token uses markMainUIReadyWithToken preserving source label.
    expect(
      await BootRecovery.reportMainUIReady(
        'AppResetStartupGate',
        true,
        4,
        'AppResetStartupGate#1',
      ),
    ).toBe(true);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      4,
      'AppResetStartupGate',
      true,
      'AppResetStartupGate#1',
    );

    // revokeMainUIReady rejects invalid generation or blank token without calling native.
    expect(
      await BootRecovery.revokeMainUIReady(null, 'AppResetStartupGate#1'),
    ).toBe(false);
    expect(
      await BootRecovery.revokeMainUIReady(0, 'AppResetStartupGate#1'),
    ).toBe(false);
    expect(await BootRecovery.revokeMainUIReady(4, '   ')).toBe(false);
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();

    // Valid generation + token calls native revokeMainUIReady.
    expect(
      await BootRecovery.revokeMainUIReady(4, 'AppResetStartupGate#1'),
    ).toBe(true);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(
      4,
      'AppResetStartupGate#1',
    );

    const planned = await BootRecovery.preparePlannedRestart('language_switch');
    expect(planned).toEqual({
      usedCoordinator: true,
      confirmedFailureCount: 1,
      phase: 'interrupted',
      generation: 5,
    });

    BootRecovery.setConsecutiveBootFailCount(3);
    expect(iosMod.requestForcedRecovery).toHaveBeenCalledWith('dev_settings');
    expect(deviceUtilsMock.setConsecutiveBootFailCount).not.toHaveBeenCalled();

    // Background runtime must never report main UI ready or mark boot success.
    jest.resetModules();
    const bgIosMod = {
      markBackgroundRuntimeReady: jest.fn(),
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn(async () => true),
      revokeMainUIReady: jest.fn(async () => true),
      getRuntimeGeneration: jest.fn(async () => 4),
      preparePlannedRestart: jest.fn(async () => ({
        generation: 5,
        confirmedFailureCount: 1,
        phase: 'interrupted',
      })),
      requestForcedRecovery: jest.fn(async () => true),
    };
    const { BootRecovery: bgBootRecovery, deviceUtilsMock: bgDeviceUtils } =
      loadModule({
        platformOS: 'ios',
        iosNativeModule: bgIosMod,
        runtimeKind: 'background',
      });

    expect(
      await bgBootRecovery.reportMainUIReady(
        'NavigationContainer',
        true,
        4,
        'NavigationContainer#1',
      ),
    ).toBe(false);
    expect(
      await bgBootRecovery.revokeMainUIReady(4, 'NavigationContainer#1'),
    ).toBe(false);
    bgBootRecovery.markBootSuccess();
    expect(bgIosMod.markMainUIReady).not.toHaveBeenCalled();
    expect(bgIosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
    expect(bgIosMod.revokeMainUIReady).not.toHaveBeenCalled();
    expect(bgDeviceUtils.markBootSuccess).not.toHaveBeenCalled();
  });

  it('catches rejected native promises safely on void calls', async () => {
    const iosMod = {
      markMainUIReady: jest.fn().mockRejectedValue('bridge error'),
      getRuntimeGeneration: jest.fn().mockRejectedValue('gen error'),
      requestForcedRecovery: jest.fn().mockRejectedValue('forced error'),
    };
    const { BootRecovery, deviceUtilsMock } = loadModule({
      platformOS: 'ios',
      iosNativeModule: iosMod,
      runtimeKind: 'main',
    });

    BootRecovery.markBootSuccess();
    BootRecovery.setConsecutiveBootFailCount(3);
    await new Promise((resolve) => setImmediate(resolve));
    expect(deviceUtilsMock.setConsecutiveBootFailCount).toHaveBeenCalledWith(3);
  });

  it('falls back to legacy ReactNativeDeviceUtils on old iOS native binaries without OneKeyBootRecovery', async () => {
    const { BootRecovery, deviceUtilsMock } = loadModule({
      platformOS: 'ios',
      iosNativeModule: undefined,
    });

    expect(BootRecovery.isIOSLifecycleCoordinatorAvailable()).toBe(false);
    expect(await BootRecovery.getRuntimeGeneration()).toBeNull();
    expect(
      await BootRecovery.reportMainUIReady('NavigationContainer', true, 1),
    ).toBe(false);
    expect(
      await BootRecovery.revokeMainUIReady(1, 'NavigationContainer#1'),
    ).toBe(false);
    expect(await BootRecovery.preparePlannedRestart('ota')).toEqual({
      usedCoordinator: false,
    });

    BootRecovery.markBootSuccess();
    expect(deviceUtilsMock.markBootSuccess).toHaveBeenCalledTimes(1);

    BootRecovery.setConsecutiveBootFailCount(3);
    expect(deviceUtilsMock.setConsecutiveBootFailCount).toHaveBeenCalledWith(3);

    expect(await BootRecovery.getAndClearRecoveryAction()).toBe('auto_repair');
  });

  it('falls back to legacy 3-arg markMainUIReady and no-ops revokeMainUIReady on older iOS native binaries without tokenized methods', async () => {
    const legacyCoordinatorMod = {
      markMainUIReady: jest.fn(async () => true),
      getRuntimeGeneration: jest.fn(async () => 2),
    };
    const { BootRecovery } = loadModule({
      platformOS: 'ios',
      iosNativeModule: legacyCoordinatorMod,
      runtimeKind: 'main',
    });

    expect(
      await BootRecovery.reportMainUIReady(
        'AppResetStartupGate',
        true,
        2,
        'AppResetStartupGate#1',
      ),
    ).toBe(true);
    expect(legacyCoordinatorMod.markMainUIReady).toHaveBeenCalledWith(
      2,
      'AppResetStartupGate',
      true,
    );
    expect(
      await BootRecovery.revokeMainUIReady(2, 'AppResetStartupGate#1'),
    ).toBe(false);
  });

  it('preserves existing Android behavior untouched even if module exists', async () => {
    const iosMod = {
      markBackgroundRuntimeReady: jest.fn(),
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn(async () => true),
      revokeMainUIReady: jest.fn(async () => true),
      preparePlannedRestart: jest.fn(async () => ({})),
      requestForcedRecovery: jest.fn(async () => true),
    };
    const { BootRecovery, deviceUtilsMock } = loadModule({
      platformOS: 'android',
      iosNativeModule: iosMod,
    });

    expect(BootRecovery.isIOSLifecycleCoordinatorAvailable()).toBe(false);
    expect(await BootRecovery.revokeMainUIReady(1, 'BasicPage#1')).toBe(false);
    expect(await BootRecovery.preparePlannedRestart('ota')).toEqual({
      usedCoordinator: false,
    });
    BootRecovery.markBootSuccess();
    BootRecovery.setConsecutiveBootFailCount(3);
    expect(iosMod.markMainUIReady).not.toHaveBeenCalled();
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
    expect(iosMod.revokeMainUIReady).not.toHaveBeenCalled();
    expect(iosMod.requestForcedRecovery).not.toHaveBeenCalled();
    expect(deviceUtilsMock.markBootSuccess).toHaveBeenCalledTimes(1);
    expect(deviceUtilsMock.setConsecutiveBootFailCount).toHaveBeenCalledWith(3);
  });
});
