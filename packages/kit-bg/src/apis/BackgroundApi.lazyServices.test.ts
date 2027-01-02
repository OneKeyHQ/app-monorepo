const mockBootstrapInit = jest.fn();
const mockDemoConstructor = jest.fn();
const mockDemoGetPlatformEnv = jest.fn(async () => ({ platform: 'test' }));
const mockDemoInternalGetPlatformEnv = jest.fn(async () => ({
  platform: 'internal',
}));
const mockUnifoldConstructor = jest.fn();
const mockUnifoldTrackingLoop = jest.fn(async () => undefined);
const mockUnifoldPrivateMethod = jest.fn(async () => undefined);
const mockStakingConstructor = jest.fn();
const mockStakingGetEarnFunding = jest.fn(async (_scope: string) => undefined);
const mockIdentityExitConstructor = jest.fn();
const mockKeylessWalletConstructor = jest.fn();
const mockKeylessMigrationConstructor = jest.fn();
const mockTravelModeConstructor = jest.fn();
const mockStarknetPrivacyConstructor = jest.fn();
const mockStarknetPrivacyClearViewingKeyCache = jest.fn(async () => undefined);
const mockStarknetPrivacyInvalidatePendingAuthorizations = jest.fn();
const mockStarknetPrivacyGetPrivacyConfig = jest.fn(async () => undefined);
const mockIdentityExitRecovery = jest.fn(async () => ({
  recoveredOperationCount: 0,
  abandonedOperationCount: 0,
}));
let mockDemoModuleLoadCount = 0;
let mockUnifoldModuleLoadCount = 0;
let mockStakingModuleLoadCount = 0;
let mockIdentityExitModuleLoadCount = 0;
let mockKeylessWalletModuleLoadCount = 0;
let mockKeylessMigrationModuleLoadCount = 0;
let mockTravelModeModuleLoadCount = 0;
let mockStarknetPrivacyModuleLoadCount = 0;

jest.mock('./BackgroundApiBase', () => ({
  __esModule: true,
  default: function BackgroundApiBase() {},
}));

jest.mock('../connectors/externalWalletFactory', () => ({
  __esModule: true,
  default: {
    setBackgroundApi: jest.fn(),
  },
}));

jest.mock('../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    setBackgroundApi: jest.fn(),
  },
}));

jest.mock('../dbs/simple/simpleDb', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('../vaults/factory', () => ({
  vaultFactory: {
    setBackgroundApi: jest.fn(),
  },
}));

jest.mock('../services/ServiceBootstrap', () => ({
  __esModule: true,
  default: function ServiceBootstrap() {
    return {
      init: mockBootstrapInit,
    };
  },
}));

jest.mock('../services/ServiceDemo', () => {
  mockDemoModuleLoadCount += 1;
  return {
    __esModule: true,
    default: function ServiceDemo(params: unknown) {
      mockDemoConstructor(params);
      return {
        demoGetPlatformEnv: async () => mockDemoGetPlatformEnv(),
        INTERNAL_demoGetPlatformEnv: async () =>
          mockDemoInternalGetPlatformEnv(),
      };
    },
  };
});

jest.mock('../services/ServiceTravelMode', () => {
  mockTravelModeModuleLoadCount += 1;
  return {
    __esModule: true,
    default: function ServiceTravelMode(params: unknown) {
      mockTravelModeConstructor(params);
    },
  };
});

jest.mock('../services/ServiceUnifoldDeposit', () => {
  mockUnifoldModuleLoadCount += 1;
  return {
    __esModule: true,
    default: function ServiceUnifoldDeposit(params: unknown) {
      mockUnifoldConstructor(params);
      return {
        unifoldDepositTrackingLoop: async () => mockUnifoldTrackingLoop(),
        INTERNAL_unifoldDepositTrackingLoop: async () =>
          mockUnifoldTrackingLoop(),
        mutateTrackingState: async () => mockUnifoldPrivateMethod(),
      };
    },
  };
});

jest.mock('../services/ServiceStaking', () => {
  mockStakingModuleLoadCount += 1;
  return {
    __esModule: true,
    default: function ServiceStaking(params: unknown) {
      mockStakingConstructor(params);
      return { getEarnFunding: mockStakingGetEarnFunding };
    },
  };
});

jest.mock('../services/ServiceIdentityExit/ServiceIdentityExit', () => {
  mockIdentityExitModuleLoadCount += 1;
  return {
    __esModule: true,
    default: function ServiceIdentityExit(params: unknown) {
      mockIdentityExitConstructor(params);
      return {
        recoverInterruptedIdentityExitOperations: async () =>
          mockIdentityExitRecovery(),
      };
    },
  };
});

jest.mock('../services/ServiceKeylessWallet/ServiceKeylessWallet', () => {
  mockKeylessWalletModuleLoadCount += 1;
  return {
    __esModule: true,
    default: function ServiceKeylessWallet(params: unknown) {
      mockKeylessWalletConstructor(params);
      return { cleanupLocalKeylessOAuthTokens: async () => undefined };
    },
  };
});

jest.mock('../services/ServiceKeylessMigration', () => {
  mockKeylessMigrationModuleLoadCount += 1;
  return {
    __esModule: true,
    default: function ServiceKeylessMigration(params: unknown) {
      mockKeylessMigrationConstructor(params);
      return { resetIdleProgressIfNotExecuting: async () => undefined };
    },
  };
});

jest.mock('../services/ServiceStarknetPrivacy', () => {
  mockStarknetPrivacyModuleLoadCount += 1;
  return {
    __esModule: true,
    default: function ServiceStarknetPrivacy(params: unknown) {
      mockStarknetPrivacyConstructor(params);
      return {
        clearViewingKeyCache: () => mockStarknetPrivacyClearViewingKeyCache(),
        invalidatePendingAuthorizations: () => {
          mockStarknetPrivacyInvalidatePendingAuthorizations();
        },
        getPrivacyConfig: () => mockStarknetPrivacyGetPrivacyConfig(),
      };
    },
  };
});

describe('BackgroundApi lazy services', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    mockDemoModuleLoadCount = 0;
    mockUnifoldModuleLoadCount = 0;
    mockStakingModuleLoadCount = 0;
    mockIdentityExitModuleLoadCount = 0;
    mockKeylessWalletModuleLoadCount = 0;
    mockKeylessMigrationModuleLoadCount = 0;
    mockTravelModeModuleLoadCount = 0;
    mockStarknetPrivacyModuleLoadCount = 0;
  });

  test('loads Keyless wallet and migration independently on first use', async () => {
    const { default: BackgroundApi } = await import('./BackgroundApi');
    const backgroundApi = new BackgroundApi();
    const { serviceKeylessWallet, serviceKeylessMigration } = backgroundApi;
    expect(mockKeylessWalletModuleLoadCount).toBe(0);
    expect(mockKeylessMigrationModuleLoadCount).toBe(0);

    await Promise.all([
      serviceKeylessWallet.cleanupLocalKeylessOAuthTokens(),
      backgroundApi.serviceKeylessWallet.cleanupLocalKeylessOAuthTokens(),
    ]);
    expect(mockKeylessWalletModuleLoadCount).toBe(1);
    expect(mockKeylessWalletConstructor).toHaveBeenCalledTimes(1);
    expect(mockKeylessWalletConstructor).toHaveBeenCalledWith({
      backgroundApi,
    });
    expect(mockKeylessMigrationModuleLoadCount).toBe(0);

    await serviceKeylessMigration.resetIdleProgressIfNotExecuting();
    expect(mockKeylessMigrationModuleLoadCount).toBe(1);
    expect(mockKeylessMigrationConstructor).toHaveBeenCalledTimes(1);
    expect(mockKeylessMigrationConstructor).toHaveBeenCalledWith({
      backgroundApi,
    });
  });

  test('loads Staking on the first call and shares it across concurrent calls', async () => {
    const { default: BackgroundApi } = await import('./BackgroundApi');
    const backgroundApi = new BackgroundApi();
    const staking = backgroundApi.serviceStaking;

    expect(backgroundApi.serviceStaking).toBe(staking);
    expect(mockStakingModuleLoadCount).toBe(0);
    await Promise.all([
      staking.getEarnFunding('first'),
      staking.getEarnFunding('second'),
    ]);

    expect(mockStakingModuleLoadCount).toBe(1);
    expect(mockStakingConstructor).toHaveBeenCalledTimes(1);
    expect(mockStakingConstructor).toHaveBeenCalledWith({ backgroundApi });
    expect(mockStakingGetEarnFunding.mock.calls).toEqual([
      ['first'],
      ['second'],
    ]);
  });

  test.each([false, true])(
    'loads Travel Mode only on mobile (native: %s)',
    async (isNative) => {
      const { default: platformEnv } =
        await import('@onekeyhq/shared/src/platformEnv');
      platformEnv.isNative = isNative;
      const { default: BackgroundApi } = await import('./BackgroundApi');
      const backgroundApi = new BackgroundApi();

      expect(mockTravelModeModuleLoadCount).toBe(0);
      if (isNative) {
        const service = backgroundApi.serviceTravelMode;
        expect(backgroundApi.serviceTravelMode).toBe(service);
        expect(mockTravelModeModuleLoadCount).toBe(1);
        expect(mockTravelModeConstructor).toHaveBeenCalledTimes(1);
        expect(mockTravelModeConstructor).toHaveBeenCalledWith({
          backgroundApi,
        });
      } else {
        expect(() => backgroundApi.serviceTravelMode).toThrow(
          'Travel Mode is only supported on mobile',
        );
        expect(mockTravelModeModuleLoadCount).toBe(0);
        expect(mockTravelModeConstructor).not.toHaveBeenCalled();
      }
    },
  );

  test('loads and constructs each service only when a method is called', async () => {
    const { default: BackgroundApi } = await import('./BackgroundApi');
    const backgroundApi = new BackgroundApi();

    expect(mockDemoModuleLoadCount).toBe(0);
    expect(mockUnifoldModuleLoadCount).toBe(0);
    expect(mockIdentityExitModuleLoadCount).toBe(0);
    expect(mockDemoConstructor).not.toHaveBeenCalled();
    expect(mockUnifoldConstructor).not.toHaveBeenCalled();
    expect(mockIdentityExitConstructor).not.toHaveBeenCalled();

    const demoService = backgroundApi.serviceDemo;
    const service = backgroundApi.serviceUnifoldDeposit;
    const identityExitService = backgroundApi.serviceIdentityExit;
    expect(backgroundApi.serviceDemo).toBe(demoService);
    expect(backgroundApi.serviceUnifoldDeposit).toBe(service);
    expect(backgroundApi.serviceIdentityExit).toBe(identityExitService);
    expect(mockDemoModuleLoadCount).toBe(0);
    expect(mockUnifoldModuleLoadCount).toBe(0);
    expect(mockIdentityExitModuleLoadCount).toBe(0);

    await demoService.demoGetPlatformEnv();
    await service.unifoldDepositTrackingLoop();
    await identityExitService.recoverInterruptedIdentityExitOperations();
    await (
      service as unknown as {
        INTERNAL_unifoldDepositTrackingLoop: () => Promise<void>;
      }
    ).INTERNAL_unifoldDepositTrackingLoop();

    expect(mockDemoModuleLoadCount).toBe(1);
    expect(mockUnifoldModuleLoadCount).toBe(1);
    expect(mockIdentityExitModuleLoadCount).toBe(1);
    expect(mockDemoConstructor).toHaveBeenCalledTimes(1);
    expect(mockDemoConstructor).toHaveBeenCalledWith({
      backgroundApi,
    });
    expect(mockUnifoldConstructor).toHaveBeenCalledTimes(1);
    expect(mockUnifoldConstructor).toHaveBeenCalledWith({
      backgroundApi,
    });
    expect(mockIdentityExitConstructor).toHaveBeenCalledTimes(1);
    expect(mockIdentityExitConstructor).toHaveBeenCalledWith({
      backgroundApi,
    });
    expect(mockDemoGetPlatformEnv).toHaveBeenCalledTimes(1);
    expect(mockDemoInternalGetPlatformEnv).not.toHaveBeenCalled();
    expect(mockUnifoldTrackingLoop).toHaveBeenCalledTimes(2);
    expect(mockIdentityExitRecovery).toHaveBeenCalledTimes(1);
  });

  test('does not load for inspection properties or behave like a promise', async () => {
    const { default: BackgroundApi } = await import('./BackgroundApi');
    const backgroundApi = new BackgroundApi();
    const service = backgroundApi.serviceUnifoldDeposit as unknown as Record<
      PropertyKey,
      unknown
    >;

    expect(service.then).toBeUndefined();
    expect(service.toJSON).toBeUndefined();
    expect(Reflect.get(service, 'hasOwnProperty')).toBeUndefined();
    expect(service[Symbol.toStringTag]).toBeUndefined();
    expect(await Promise.resolve(service)).toBe(service);
    expect(mockUnifoldModuleLoadCount).toBe(0);
    expect(mockUnifoldConstructor).not.toHaveBeenCalled();
  });

  test('gates lazy local calls with the decorated alias and rejects private methods', async () => {
    const { default: BackgroundApi } = await import('./BackgroundApi');
    const { getLocalBackgroundServiceMethod } =
      await import('./lazyServiceProxy');
    const backgroundApi = new BackgroundApi();
    const service = backgroundApi.serviceUnifoldDeposit;

    const allowedMethod = getLocalBackgroundServiceMethod({
      serviceApi: service,
      methodName: 'unifoldDepositTrackingLoop',
      backgroundMethodName: 'INTERNAL_unifoldDepositTrackingLoop',
    });
    await expect(
      Reflect.apply(
        allowedMethod as (...args: unknown[]) => unknown,
        service,
        [],
      ),
    ).resolves.toBeUndefined();

    const privateMethod = getLocalBackgroundServiceMethod({
      serviceApi: service,
      methodName: 'mutateTrackingState',
      backgroundMethodName: 'INTERNAL_mutateTrackingState',
    });
    await expect(
      Reflect.apply(
        privateMethod as (...args: unknown[]) => unknown,
        service,
        [],
      ),
    ).rejects.toThrow(
      'Background method not support (method=serviceUnifoldDeposit.INTERNAL_mutateTrackingState)',
    );
    expect(mockUnifoldPrivateMethod).not.toHaveBeenCalled();
  });

  test('calls the original dev method after the lazy local gate passes', async () => {
    const { default: BackgroundApi } = await import('./BackgroundApi');
    const { getLocalBackgroundServiceMethod } =
      await import('./lazyServiceProxy');
    const backgroundApi = new BackgroundApi();
    const service = backgroundApi.serviceDemo;

    const localMethod = getLocalBackgroundServiceMethod({
      serviceApi: service,
      methodName: 'demoGetPlatformEnv',
      backgroundMethodName: 'INTERNAL_demoGetPlatformEnv',
    });
    await expect(
      Reflect.apply(
        localMethod as (...args: unknown[]) => unknown,
        service,
        [],
      ),
    ).resolves.toEqual({ platform: 'test' });
    expect(mockDemoGetPlatformEnv).toHaveBeenCalledTimes(1);
    expect(mockDemoInternalGetPlatformEnv).not.toHaveBeenCalled();
  });

  test('keeps eager services gated by the decorated alias', async () => {
    const { getLocalBackgroundServiceMethod } =
      await import('./lazyServiceProxy');
    const originalMethod = jest.fn(async () => 'result');
    const service = {
      INTERNAL_method: jest.fn(async () => 'decorated result'),
      method: originalMethod,
    };

    const serviceMethod = getLocalBackgroundServiceMethod({
      serviceApi: service,
      methodName: 'method',
      backgroundMethodName: 'INTERNAL_method',
    });
    await expect(
      Reflect.apply(
        serviceMethod as (...args: unknown[]) => unknown,
        service,
        [],
      ),
    ).resolves.toBe('result');
    expect(originalMethod).toHaveBeenCalledTimes(1);

    expect(
      getLocalBackgroundServiceMethod({
        serviceApi: { method: originalMethod },
        methodName: 'method',
        backgroundMethodName: 'INTERNAL_method',
      }),
    ).toBeUndefined();
  });

  test('skips loading serviceStarknetPrivacy on lock cleanup until loaded, then clears synchronously', async () => {
    const { default: BackgroundApi } = await import('./BackgroundApi');
    const backgroundApi = new BackgroundApi();

    backgroundApi.serviceStarknetPrivacy.invalidatePendingAuthorizations();
    await backgroundApi.serviceStarknetPrivacy.clearViewingKeyCache();
    expect(mockStarknetPrivacyModuleLoadCount).toBe(0);
    expect(mockStarknetPrivacyConstructor).not.toHaveBeenCalled();
    expect(
      mockStarknetPrivacyInvalidatePendingAuthorizations,
    ).not.toHaveBeenCalled();
    expect(mockStarknetPrivacyClearViewingKeyCache).not.toHaveBeenCalled();

    // Loading via a real method initializes the service once.
    await backgroundApi.serviceStarknetPrivacy.getPrivacyConfig({
      networkId: 'starknet--mainnet',
    });
    expect(mockStarknetPrivacyModuleLoadCount).toBe(1);
    expect(mockStarknetPrivacyConstructor).toHaveBeenCalledTimes(1);

    // Once loaded, lock/timeout cleanup runs synchronously without awaiting a microtask.
    backgroundApi.serviceStarknetPrivacy.invalidatePendingAuthorizations();
    expect(
      mockStarknetPrivacyInvalidatePendingAuthorizations,
    ).toHaveBeenCalledTimes(1);

    const clearPromise =
      backgroundApi.serviceStarknetPrivacy.clearViewingKeyCache();
    expect(mockStarknetPrivacyClearViewingKeyCache).toHaveBeenCalledTimes(1);
    await clearPromise;
  });
});
