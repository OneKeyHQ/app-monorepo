/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return */

import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

const mockPrimeCloudSyncPersistAtom = {
  get: jest.fn(),
  set: jest.fn(),
};

const mockKeylessSyncCredentialStorage = {
  getCredential: jest.fn(),
  removeAllCredentials: jest.fn(),
};

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
  backgroundMethodForDev:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('../../states/jotai/atoms', () => ({
  devSettingsPersistAtom: { get: jest.fn(), set: jest.fn() },
  primeCloudSyncPersistAtom: mockPrimeCloudSyncPersistAtom,
}));

jest.mock('../ServiceKeylessWallet/utils/keylessSyncCredentialStorage', () => ({
  __esModule: true,
  default: mockKeylessSyncCredentialStorage,
}));

const ServiceKeylessCloudSync = require('./ServiceKeylessCloudSync')
  .default as typeof import('./ServiceKeylessCloudSync').default;

function createCloudSyncService({
  phase,
  initialAtom,
  storedCredential = null,
}: {
  phase: EKeylessSunsetPhase;
  initialAtom: Record<string, any>;
  storedCredential?: Record<string, any> | null;
}) {
  let atomState = { ...initialAtom };
  const clearCachedSyncCredential = jest.fn(async () => undefined);
  const service = Object.create(
    ServiceKeylessCloudSync.prototype,
  ) as InstanceType<typeof ServiceKeylessCloudSync>;

  service.backgroundApi = {
    serviceSetting: {
      getEffectiveKeylessSunsetConfig: jest.fn(async () => ({ phase })),
    },
    servicePrimeCloudSync: {
      clearCachedSyncCredential,
    },
  } as any;
  service.keylessCloudSyncCredentialCache = new Map() as any;

  mockPrimeCloudSyncPersistAtom.get.mockImplementation(async () => atomState);
  mockPrimeCloudSyncPersistAtom.set.mockImplementation(
    async (updater: (prev: any) => any) => {
      atomState = updater(atomState);
      return atomState;
    },
  );
  mockKeylessSyncCredentialStorage.getCredential.mockResolvedValue(
    storedCredential,
  );
  mockKeylessSyncCredentialStorage.removeAllCredentials.mockResolvedValue(
    undefined,
  );

  return {
    service,
    clearCachedSyncCredential,
    getAtomState: () => atomState,
  };
}

describe('ServiceKeylessCloudSync sunset software-source shutdown', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('silently disables software keyless cloud sync during recovery_only and clears credentials', async () => {
    const { service, clearCachedSyncCredential, getAtomState } =
      createCloudSyncService({
        phase: EKeylessSunsetPhase.RecoveryOnly,
        initialAtom: {
          isCloudSyncEnabledKeyless: true,
          currentCloudSyncKeylessWalletId: 'hd-keyless-1',
        },
        storedCredential: {
          keylessWalletId: 'hd-keyless-1',
          source: { type: 'keyless' },
        },
      });

    const changed = await service.disableSoftwareKeylessCloudSyncIfSunset();
    expect(changed).toBe(true);
    expect(getAtomState().isCloudSyncEnabledKeyless).toBe(false);
    expect(getAtomState().currentCloudSyncKeylessWalletId).toBeNull();
    expect(clearCachedSyncCredential).toHaveBeenCalledTimes(1);
    expect(
      mockKeylessSyncCredentialStorage.removeAllCredentials,
    ).toHaveBeenCalledTimes(1);
  });

  it('strictly preserves hardware-key cloud sync during sunset', async () => {
    const { service, clearCachedSyncCredential, getAtomState } =
      createCloudSyncService({
        phase: EKeylessSunsetPhase.Retired,
        initialAtom: {
          isCloudSyncEnabledKeyless: true,
          currentCloudSyncKeylessWalletId: 'hw-cred-1',
          hardwareCloudSyncKeySource: {
            type: 'hardware',
            credentialId: 'hw-cred-1',
          },
        },
        storedCredential: {
          keylessWalletId: 'hw-cred-1',
          source: { type: 'hardware', credentialId: 'hw-cred-1' },
        },
      });

    const changed = await service.disableSoftwareKeylessCloudSyncIfSunset();
    expect(changed).toBe(false);
    expect(getAtomState().isCloudSyncEnabledKeyless).toBe(true);
    expect(clearCachedSyncCredential).not.toHaveBeenCalled();
    expect(
      mockKeylessSyncCredentialStorage.removeAllCredentials,
    ).not.toHaveBeenCalled();
  });

  it('does nothing while phase is active', async () => {
    const { service, getAtomState } = createCloudSyncService({
      phase: EKeylessSunsetPhase.Active,
      initialAtom: {
        isCloudSyncEnabledKeyless: true,
        currentCloudSyncKeylessWalletId: 'hd-keyless-1',
      },
    });

    const changed = await service.disableSoftwareKeylessCloudSyncIfSunset();
    expect(changed).toBe(false);
    expect(getAtomState().isCloudSyncEnabledKeyless).toBe(true);
  });
});
