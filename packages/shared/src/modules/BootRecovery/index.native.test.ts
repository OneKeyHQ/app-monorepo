describe('BootRecovery native compatibility bridge', () => {
  afterEach(() => {
    jest.resetModules();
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
    const deviceUtilsMock = {
      markBootSuccess: jest.fn(),
      setConsecutiveBootFailCount: jest.fn(),
      getAndClearRecoveryAction: jest.fn(async () => 'auto_repair'),
    };

    jest.doMock('../../platformEnv', () => ({
      __esModule: true,
      default: {
        isNativeBackgroundThread: runtimeKind === 'background',
      },
    }));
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

  it('runs one-shot stability probe and ACKs challenge on new iOS native, and skips ACK on null/rejected probe', async () => {
    let resolveProbe: ((challenge: string | null) => void) | undefined;
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn(async () => true),
      revokeMainUIReady: jest.fn(async () => true),
      waitForMainUIStabilityProbe: jest.fn(
        () =>
          new Promise<string | null>((resolve) => {
            resolveProbe = resolve;
          }),
      ),
      ackMainUIStabilityProbe: jest.fn(async () => true),
      getRuntimeGeneration: jest.fn(async () => 7),
    };
    const { BootRecovery } = loadModule({
      platformOS: 'ios',
      iosNativeModule: iosMod,
      runtimeKind: 'main',
    });

    expect(
      await BootRecovery.reportMainUIReady(
        'NavigationContainer',
        true,
        7,
        'NavigationContainer#1',
      ),
    ).toBe(true);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      7,
      'NavigationContainer',
      true,
      'NavigationContainer#1',
    );
    expect(iosMod.waitForMainUIStabilityProbe).toHaveBeenCalledWith(
      7,
      'NavigationContainer#1',
    );
    expect(iosMod.ackMainUIStabilityProbe).not.toHaveBeenCalled();

    // Resolving probe with challenge triggers ACK.
    resolveProbe?.('g7-e1-challenge');
    await Promise.resolve();
    await Promise.resolve();
    expect(iosMod.ackMainUIStabilityProbe).toHaveBeenCalledWith(
      7,
      'NavigationContainer#1',
      'g7-e1-challenge',
    );

    // Resolving probe with null (invalidated/revoked/reset) does NOT call ACK.
    iosMod.ackMainUIStabilityProbe.mockClear();
    iosMod.waitForMainUIStabilityProbe.mockResolvedValueOnce(null);
    expect(
      await BootRecovery.reportMainUIReady(
        'NavigationContainer',
        true,
        7,
        'NavigationContainer#2',
      ),
    ).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(iosMod.ackMainUIStabilityProbe).not.toHaveBeenCalled();

    // When markMainUIReadyWithToken returns false, probe is not requested.
    iosMod.waitForMainUIStabilityProbe.mockClear();
    iosMod.markMainUIReadyWithToken.mockResolvedValueOnce(false);
    expect(
      await BootRecovery.reportMainUIReady(
        'NavigationContainer',
        true,
        7,
        'NavigationContainer#3',
      ),
    ).toBe(false);
    expect(iosMod.waitForMainUIStabilityProbe).not.toHaveBeenCalled();

    // In-flight stale ACK returning false re-arms a fresh wait until a fresh challenge ACKs true.
    iosMod.waitForMainUIStabilityProbe.mockClear();
    iosMod.ackMainUIStabilityProbe.mockClear();
    iosMod.waitForMainUIStabilityProbe
      .mockResolvedValueOnce('g7-e1-stale')
      .mockResolvedValueOnce('g7-e2-fresh');
    iosMod.ackMainUIStabilityProbe
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    expect(
      await BootRecovery.reportMainUIReady(
        'NavigationContainer',
        true,
        7,
        'NavigationContainer#4',
      ),
    ).toBe(true);
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
    expect(iosMod.waitForMainUIStabilityProbe).toHaveBeenCalledTimes(2);
    expect(iosMod.ackMainUIStabilityProbe).toHaveBeenNthCalledWith(
      1,
      7,
      'NavigationContainer#4',
      'g7-e1-stale',
    );
    expect(iosMod.ackMainUIStabilityProbe).toHaveBeenNthCalledWith(
      2,
      7,
      'NavigationContainer#4',
      'g7-e2-fresh',
    );
  });

  it('invokes preparePlannedRestartWithMode when mode is provided and falls back to legacy preparePlannedRestart when unavailable', async () => {
    const modernCoordinatorMod = {
      markMainUIReady: jest.fn(async () => true),
      preparePlannedRestart: jest.fn(async () => ({
        generation: 2,
        confirmedFailureCount: 0,
        phase: 'foregroundBooting',
      })),
      preparePlannedRestartWithMode: jest.fn(async () => ({
        generation: 3,
        confirmedFailureCount: 1,
        phase: 'foregroundBooting',
      })),
    };
    const { BootRecovery: modernBootRecovery } = loadModule({
      platformOS: 'ios',
      iosNativeModule: modernCoordinatorMod,
      runtimeKind: 'main',
    });

    expect(
      await modernBootRecovery.preparePlannedRestart('setting.language', 'ui'),
    ).toEqual({
      usedCoordinator: true,
      generation: 3,
      confirmedFailureCount: 1,
      phase: 'foregroundBooting',
    });
    expect(
      modernCoordinatorMod.preparePlannedRestartWithMode,
    ).toHaveBeenCalledWith('setting.language', 'ui');
    expect(modernCoordinatorMod.preparePlannedRestart).not.toHaveBeenCalled();

    jest.resetModules();
    const legacyCoordinatorMod = {
      markMainUIReady: jest.fn(async () => true),
      preparePlannedRestart: jest.fn(async () => ({
        generation: 2,
        confirmedFailureCount: 0,
        phase: 'initializing',
      })),
    };
    const { BootRecovery: legacyBootRecovery } = loadModule({
      platformOS: 'ios',
      iosNativeModule: legacyCoordinatorMod,
      runtimeKind: 'main',
    });

    expect(
      await legacyBootRecovery.preparePlannedRestart('setting.language', 'ui'),
    ).toEqual({
      usedCoordinator: true,
      generation: 2,
      confirmedFailureCount: 0,
      phase: 'initializing',
    });
    expect(legacyCoordinatorMod.preparePlannedRestart).toHaveBeenCalledWith(
      'setting.language',
    );
  });

  it('uses getRuntimeGenerationForRuntime and markRuntimeReadyWithGeneration when available and preserves legacy fallback', async () => {
    const modernMod = {
      markBackgroundRuntimeReady: jest.fn(),
      markRuntimeReadyWithGeneration: jest.fn(),
      markMainUIReady: jest.fn(async () => true),
      getRuntimeGeneration: jest.fn(async () => 2),
      getRuntimeGenerationForRuntime: jest.fn(async (runtime: string) =>
        runtime === 'background' ? 5 : 3,
      ),
    };
    const { BootRecovery: modernBootRecovery } = loadModule({
      platformOS: 'ios',
      iosNativeModule: modernMod,
      runtimeKind: 'background',
    });

    expect(await modernBootRecovery.getRuntimeGeneration('background')).toBe(5);
    expect(await modernBootRecovery.getRuntimeGeneration('main')).toBe(3);
    expect(modernMod.getRuntimeGenerationForRuntime).toHaveBeenCalledWith(
      'background',
    );
    expect(modernMod.getRuntimeGenerationForRuntime).toHaveBeenCalledWith(
      'main',
    );

    modernBootRecovery.markBackgroundRuntimeReady('background_entry', 5);
    expect(modernMod.markRuntimeReadyWithGeneration).toHaveBeenCalledWith(
      5,
      'background_entry',
    );
    expect(modernMod.markBackgroundRuntimeReady).not.toHaveBeenCalled();

    // Explicit null or omitted generation fails closed on modern native (no untagged bypass).
    modernBootRecovery.markBackgroundRuntimeReady('background_entry', null);
    modernBootRecovery.markBackgroundRuntimeReady('legacy_source');
    expect(modernMod.markBackgroundRuntimeReady).not.toHaveBeenCalled();
    expect(modernMod.markRuntimeReadyWithGeneration).toHaveBeenCalledTimes(1);

    // Old native binary without getRuntimeGenerationForRuntime / markRuntimeReadyWithGeneration.
    jest.resetModules();
    const legacyMod = {
      markBackgroundRuntimeReady: jest.fn(),
      markMainUIReady: jest.fn(async () => true),
      getRuntimeGeneration: jest.fn(async () => 4),
    };
    const { BootRecovery: legacyBootRecovery } = loadModule({
      platformOS: 'ios',
      iosNativeModule: legacyMod,
      runtimeKind: 'background',
    });

    expect(
      await legacyBootRecovery.getRuntimeGeneration('background'),
    ).toBeNull();
    expect(await legacyBootRecovery.getRuntimeGeneration('main')).toBe(4);
    legacyBootRecovery.markBackgroundRuntimeReady('background_entry', null);
    expect(legacyMod.markBackgroundRuntimeReady).toHaveBeenCalledWith(
      'background_entry',
    );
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

  it('caches the first main runtime generation request and reuses it across getRuntimeGeneration and markBootSuccess after reload increments generation', async () => {
    let currentGeneration = 4;
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      getRuntimeGeneration: jest.fn(async () => currentGeneration),
      getRuntimeGenerationForRuntime: jest.fn(
        async (_runtime: string) => currentGeneration,
      ),
    };
    const { BootRecovery } = loadModule({
      platformOS: 'ios',
      iosNativeModule: iosMod,
      runtimeKind: 'main',
    });

    // Initial bootstrap request captures generation 4 before reload increments native generation to 5.
    expect(await BootRecovery.getRuntimeGeneration('main')).toBe(4);
    currentGeneration = 5;
    expect(await BootRecovery.getRuntimeGeneration('main')).toBe(4);
    expect(await BootRecovery.getRuntimeGeneration()).toBe(4);

    BootRecovery.markBootSuccess();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(iosMod.getRuntimeGenerationForRuntime).toHaveBeenCalledTimes(1);
    expect(iosMod.getRuntimeGenerationForRuntime).toHaveBeenCalledWith('main');
    expect(iosMod.getRuntimeGeneration).not.toHaveBeenCalled();
    expect(iosMod.markMainUIReady).toHaveBeenCalledTimes(1);
    expect(iosMod.markMainUIReady).toHaveBeenCalledWith(
      4,
      'legacy_markBootSuccess',
      true,
    );
  });

  it('evicts failed or non-positive main runtime generation promises so a subsequent call retries and pins the first valid generation', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      getRuntimeGenerationForRuntime: jest
        .fn<Promise<number | null>, [string]>()
        .mockRejectedValueOnce(new Error('bridge not ready'))
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(6)
        .mockResolvedValueOnce(7),
    };
    const { BootRecovery } = loadModule({
      platformOS: 'ios',
      iosNativeModule: iosMod,
      runtimeKind: 'main',
    });

    expect(await BootRecovery.getRuntimeGeneration('main')).toBeNull();
    expect(await BootRecovery.getRuntimeGeneration('main')).toBeNull();
    expect(await BootRecovery.getRuntimeGeneration('main')).toBeNull();
    expect(await BootRecovery.getRuntimeGeneration('main')).toBe(6);
    // Once a positive generation is cached, subsequent calls reuse it.
    expect(await BootRecovery.getRuntimeGeneration('main')).toBe(6);
    expect(iosMod.getRuntimeGenerationForRuntime).toHaveBeenCalledTimes(4);
  });

  it('forwards interactive startup operation lease calls on new iOS main runtime and fails closed on background, Android, or legacy native', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      beginInteractiveOperation: jest.fn(async () => true),
      endInteractiveOperation: jest.fn(async () => true),
    };
    const { BootRecovery } = loadModule({
      platformOS: 'ios',
      iosNativeModule: iosMod,
      runtimeKind: 'main',
    });

    expect(BootRecovery.isIOSInteractiveOperationAvailable()).toBe(true);
    expect(
      await BootRecovery.beginInteractiveOperation(
        4,
        ' AppResetStartupGate ',
        ' AppResetStartupGate#1 ',
        ' AppResetStartupGate#op1 ',
        60_000,
      ),
    ).toBe(true);
    expect(iosMod.beginInteractiveOperation).toHaveBeenCalledWith(
      4,
      'AppResetStartupGate',
      'AppResetStartupGate#1',
      'AppResetStartupGate#op1',
      60_000,
    );
    expect(
      await BootRecovery.endInteractiveOperation(
        4,
        ' AppResetStartupGate#op1 ',
      ),
    ).toBe(true);
    expect(iosMod.endInteractiveOperation).toHaveBeenCalledWith(
      4,
      'AppResetStartupGate#op1',
    );

    // Invalid inputs fail closed without invoking native.
    iosMod.beginInteractiveOperation.mockClear();
    iosMod.endInteractiveOperation.mockClear();
    expect(
      await BootRecovery.beginInteractiveOperation(
        0,
        'AppResetStartupGate',
        't1',
        'op1',
        60_000,
      ),
    ).toBe(false);
    expect(
      await BootRecovery.beginInteractiveOperation(
        4,
        'AppResetStartupGate',
        't1',
        'op1',
        0,
      ),
    ).toBe(false);
    expect(
      await BootRecovery.beginInteractiveOperation(
        4,
        'AppResetStartupGate',
        't1',
        'op1',
        Number.NaN,
      ),
    ).toBe(false);
    expect(await BootRecovery.endInteractiveOperation(4, '   ')).toBe(false);
    expect(iosMod.beginInteractiveOperation).not.toHaveBeenCalled();
    expect(iosMod.endInteractiveOperation).not.toHaveBeenCalled();

    // Background runtime is blocked.
    jest.resetModules();
    const bgLoaded = loadModule({
      platformOS: 'ios',
      iosNativeModule: iosMod,
      runtimeKind: 'background',
    });
    expect(bgLoaded.BootRecovery.isIOSInteractiveOperationAvailable()).toBe(
      false,
    );
    expect(
      await bgLoaded.BootRecovery.beginInteractiveOperation(
        4,
        'AppResetStartupGate',
        't1',
        'op1',
        60_000,
      ),
    ).toBe(false);
    expect(await bgLoaded.BootRecovery.endInteractiveOperation(4, 'op1')).toBe(
      false,
    );

    // Legacy iOS binary without operation methods fails closed cleanly.
    jest.resetModules();
    const legacyLoaded = loadModule({
      platformOS: 'ios',
      iosNativeModule: {
        markMainUIReady: jest.fn(async () => true),
      },
      runtimeKind: 'main',
    });
    expect(legacyLoaded.BootRecovery.isIOSInteractiveOperationAvailable()).toBe(
      false,
    );
    expect(
      await legacyLoaded.BootRecovery.beginInteractiveOperation(
        4,
        'AppResetStartupGate',
        't1',
        'op1',
        60_000,
      ),
    ).toBe(false);
    expect(
      await legacyLoaded.BootRecovery.endInteractiveOperation(4, 'op1'),
    ).toBe(false);

    // Android fails closed even if module exists.
    jest.resetModules();
    const androidLoaded = loadModule({
      platformOS: 'android',
      iosNativeModule: iosMod,
      runtimeKind: 'main',
    });
    expect(
      androidLoaded.BootRecovery.isIOSInteractiveOperationAvailable(),
    ).toBe(false);
    expect(
      await androidLoaded.BootRecovery.beginInteractiveOperation(
        4,
        'AppResetStartupGate',
        't1',
        'op1',
        60_000,
      ),
    ).toBe(false);
  });
});
