import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

const mockSync = { get: jest.fn(), set: jest.fn() };
const mockStorage = {
  getCredential: jest.fn(),
  removeAllCredentials: jest.fn(async () => undefined),
};

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators');
jest.mock('../../states/jotai/atoms', () => ({
  primeCloudSyncPersistAtom: mockSync,
}));
jest.mock('../ServiceKeylessWallet/utils/keylessSyncCredentialStorage', () => ({
  __esModule: true,
  default: mockStorage,
}));

const ServiceKeylessCloudSync = require('./ServiceKeylessCloudSync')
  .default as typeof import('./ServiceKeylessCloudSync').default;

const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
const hardware = { type: 'hardware', credentialId: 'hw-cred-1' };

describe('ServiceKeylessCloudSync software-source shutdown', () => {
  beforeEach(() => jest.clearAllMocks());

  it('does not clear a hardware source published while the credential read was pending', async () => {
    const clearCachedSyncCredential = jest.fn(async () => undefined);
    const service = new ServiceKeylessCloudSync({
      backgroundApi: {
        serviceSetting: {
          getEffectiveKeylessSunsetConfig: async () => ({
            phase: RecoveryOnly,
          }),
        },
        servicePrimeCloudSync: { clearCachedSyncCredential },
      },
    });
    const clear = jest.spyOn(service.keylessCloudSyncCredentialCache, 'clear');
    const before = {
      isCloudSyncEnabledKeyless: true,
      currentCloudSyncKeylessWalletId: 'hd-keyless-1',
    };
    const committed = {
      ...before,
      currentCloudSyncKeylessWalletId: hardware.credentialId,
      hardwareCloudSyncKeySource: hardware,
    };
    let state = before;
    mockSync.get.mockImplementation(async () => state);
    mockSync.set.mockImplementation(
      async (update: (value: typeof before) => typeof before) => {
        state = update(state);
      },
    );
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    mockStorage.getCredential.mockImplementationOnce(async () => {
      entered.resolve();
      await release.promise;
      return { source: { type: 'keyless' } };
    });
    const cleanup = service.disableSoftwareKeylessCloudSyncIfSunset();
    await entered.promise;
    state = committed;
    service.currentCloudSyncKeylessWalletIdCache = hardware.credentialId;
    release.resolve();

    await expect(cleanup).resolves.toBe(false);
    expect(state).toEqual(committed);
    expect(service.currentCloudSyncKeylessWalletIdCache).toBe(
      hardware.credentialId,
    );
    expect(clear).not.toHaveBeenCalled();
    expect(clearCachedSyncCredential).not.toHaveBeenCalled();
    expect(mockStorage.removeAllCredentials).not.toHaveBeenCalled();
  });

  it.each([
    [RecoveryOnly, 'software', true],
    [Retired, 'software', true],
    [Active, 'software', false],
    [Retired, 'already disabled', false],
    [RecoveryOnly, 'credential read failed', false],
    [Retired, 'hardware', false],
    [RecoveryOnly, 'hardware credential only', false],
  ] as const)(
    '%s with %s sync disables=%s',
    async (phase, source, shouldDisable) => {
      const clearCachedSyncCredential = jest.fn(async () => undefined);
      const service = new ServiceKeylessCloudSync({
        backgroundApi: {
          serviceSetting: {
            getEffectiveKeylessSunsetConfig: async () => ({ phase }),
          },
          servicePrimeCloudSync: { clearCachedSyncCredential },
        },
      });
      const isHardware = source.startsWith('hardware');
      const walletId = isHardware ? hardware.credentialId : 'hd-keyless-1';
      const initial = {
        isCloudSyncEnabledKeyless: source !== 'already disabled',
        currentCloudSyncKeylessWalletId: walletId,
        hardwareCloudSyncKeySource:
          source === 'hardware' ? hardware : undefined,
      };
      let state = initial;
      mockSync.get.mockImplementation(async () => state);
      mockSync.set.mockImplementation(
        async (update: (prev: typeof state) => typeof state) => {
          state = update(state);
          return state;
        },
      );
      mockStorage.getCredential.mockResolvedValue({
        keylessWalletId: walletId,
        source: isHardware ? hardware : undefined,
      });
      if (source === 'credential read failed') {
        mockStorage.getCredential.mockRejectedValueOnce(
          new Error('read failed'),
        );
      }

      expect(await service.disableSoftwareKeylessCloudSyncIfSunset()).toBe(
        shouldDisable,
      );
      if (shouldDisable) {
        expect(state.isCloudSyncEnabledKeyless).toBe(false);
        expect(state.currentCloudSyncKeylessWalletId).toBeNull();
      } else {
        expect(mockSync.set).not.toHaveBeenCalled();
        expect(state).toEqual(initial);
      }
      expect(clearCachedSyncCredential).toHaveBeenCalledTimes(
        shouldDisable ? 1 : 0,
      );
      expect(mockStorage.removeAllCredentials).toHaveBeenCalledTimes(
        shouldDisable ? 1 : 0,
      );
    },
  );
});
