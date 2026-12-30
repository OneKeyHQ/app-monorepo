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

  it.each([
    [RecoveryOnly, 'software', true],
    [Retired, 'software', true],
    [Active, 'software', false],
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
      const walletId =
        source === 'software' ? 'hd-keyless-1' : hardware.credentialId;
      const initial = {
        isCloudSyncEnabledKeyless: true,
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
        source: source === 'software' ? { type: 'keyless' } : hardware,
      });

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
