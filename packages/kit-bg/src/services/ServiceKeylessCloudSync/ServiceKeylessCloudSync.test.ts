import { decryptRevealableSeed } from '@onekeyhq/core/src/secret';
import { LocalSecretEnvelopeUnavailable } from '@onekeyhq/shared/src/errors';
import { EOneKeyErrorClassNames } from '@onekeyhq/shared/src/errors/types/errorTypes';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import systemTimeUtils, {
  ECloudSyncDataTimeSource,
  ELocalSystemTimeStatus,
} from '@onekeyhq/shared/src/utils/systemTimeUtils';

import localDb from '../../dbs/local/localDb';
import { primeCloudSyncPersistAtom } from '../../states/jotai/atoms';
import keylessSyncCredentialStorage from '../ServiceKeylessWallet/utils/keylessSyncCredentialStorage';
import keylessCloudSyncUtils from '../ServicePrimeCloudSync/keylessCloudSyncUtils';

import ServiceKeylessCloudSync from './ServiceKeylessCloudSync';

const mockNonDbKdfParams = {
  kdfBackend: 'webcrypto' as const,
  enablePbkdf2Cache: true,
};

jest.mock('@onekeyhq/shared/src/appCrypto/modules/pbkdf2', () => ({
  getPbkdf2KdfParamsForNonDbTx: jest.fn(() => mockNonDbKdfParams),
}));

jest.mock('@onekeyhq/core/src/secret', () => ({
  decryptRevealableSeed: jest.fn(),
}));

jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    getCredentialInner: jest.fn(),
  },
}));

jest.mock('../../states/jotai/atoms', () => ({
  primeCloudSyncPersistAtom: {
    get: jest.fn(),
    set: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => {
  const passthroughDecorator =
    () =>
    (...args: unknown[]) =>
      args.length === 1 ? args[0] : args[2];

  return {
    backgroundClass: passthroughDecorator,
    backgroundMethod: passthroughDecorator,
    backgroundMethodForDev: passthroughDecorator,
    toastIfError: passthroughDecorator,
  };
});

jest.mock('../ServiceKeylessWallet/utils/keylessSyncCredentialStorage', () => ({
  __esModule: true,
  default: {
    getCredential: jest.fn(),
    removeAllCredentials: jest.fn(),
    saveCredential: jest.fn(),
  },
}));

const serviceInstances = new Set<ServiceKeylessCloudSync>();
function createService(
  params: ConstructorParameters<typeof ServiceKeylessCloudSync>[0],
) {
  const service = new ServiceKeylessCloudSync({
    backgroundApi: {
      serviceSetting: {
        getEffectiveKeylessSunsetConfig: async () => ({ phase: 'active' }),
      },
      ...params.backgroundApi,
    },
  });
  serviceInstances.add(service);
  return service;
}

describe('ServiceKeylessCloudSync', () => {
  beforeEach(() => {
    jest.mocked(primeCloudSyncPersistAtom.get).mockResolvedValue({
      isCloudSyncEnabled: false,
      isCloudSyncEnabledKeyless: false,
    });
  });
  afterEach(() => {
    serviceInstances.forEach((service) =>
      service.clearKeylessCloudSyncCredentialCache(),
    );
    serviceInstances.clear();
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  test('does not report a transient unconfirmed time check as a clock error', async () => {
    const showToast = jest.fn();
    const service = createService({
      backgroundApi: {
        serviceApp: { showToast },
      },
    });
    const now = Date.now();

    systemTimeUtils.updateServerTime({
      serverTime: now,
      localTime: now,
    });
    systemTimeUtils.updateServerTime({
      serverTime: now,
      localTime: now + 20 * 60 * 1000,
    });

    expect(systemTimeUtils.systemTimeStatus).toBe(
      ELocalSystemTimeStatus.INVALID,
    );
    expect(systemTimeUtils.isTimeErrorConfirmed).toBe(false);

    jest.spyOn(service, 'getKeylessWallet').mockResolvedValue(null);

    try {
      await expect(
        service.prepareCloudSyncKeyless({ silentEnable: true }),
      ).resolves.toEqual({ success: false });
      expect(showToast).toHaveBeenCalled();
    } finally {
      systemTimeUtils.updateServerTime({
        serverTime: Date.now(),
        localTime: Date.now(),
      });
    }
  });

  test('toggle keyless sync surfaces local secret envelope recovery dialog', async () => {
    const service = createService({
      backgroundApi: {
        servicePrime: {
          apiFetchPrimeUserInfo: jest.fn(),
        },
      },
    });
    const error = new LocalSecretEnvelopeUnavailable();
    const showDialog = jest
      .spyOn(errorToastUtils, 'showLocalSecretEnvelopeRecoveryToastIfNeeded')
      .mockReturnValue(true);

    jest.spyOn(service, 'prepareCloudSyncKeyless').mockRejectedValue(error);
    const setCloudSyncEnabledKeyless = jest
      .spyOn(service, 'setCloudSyncEnabledKeyless')
      .mockResolvedValue(false);

    await expect(
      service.toggleCloudSyncKeyless({
        enabled: true,
      }),
    ).rejects.toBe(error);

    expect(showDialog).toHaveBeenCalledWith(error);
    expect(setCloudSyncEnabledKeyless).toHaveBeenCalledWith(
      false,
      expect.objectContaining({ isCurrentSelection: expect.any(Function) }),
    );
  });

  test('silent keyless sync enable does not surface local secret envelope recovery dialog', async () => {
    const service = createService({
      backgroundApi: {
        servicePrime: {
          apiFetchPrimeUserInfo: jest.fn(),
        },
      },
    });
    const error = new LocalSecretEnvelopeUnavailable();
    const showDialog = jest
      .spyOn(errorToastUtils, 'showLocalSecretEnvelopeRecoveryToastIfNeeded')
      .mockReturnValue(true);

    jest.spyOn(service, 'prepareCloudSyncKeyless').mockRejectedValue(error);
    const setCloudSyncEnabledKeyless = jest
      .spyOn(service, 'setCloudSyncEnabledKeyless')
      .mockResolvedValue(true);

    await expect(
      service.toggleCloudSyncKeyless({
        enabled: true,
        silentEnable: true,
        forceEnable: true,
      }),
    ).rejects.toBe(error);

    expect(showDialog).not.toHaveBeenCalled();
    expect(setCloudSyncEnabledKeyless).toHaveBeenCalledWith(
      true,
      expect.objectContaining({ isCurrentSelection: expect.any(Function) }),
    );
  });

  test('explicit keyless migration surfaces local secret envelope recovery without force-enabling', async () => {
    const service = createService({
      backgroundApi: {
        servicePrime: {
          apiFetchPrimeUserInfo: jest.fn(),
        },
      },
    });
    const error = new LocalSecretEnvelopeUnavailable();
    const showDialog = jest
      .spyOn(errorToastUtils, 'showLocalSecretEnvelopeRecoveryToastIfNeeded')
      .mockReturnValue(true);

    const prepareCloudSyncKeyless = jest
      .spyOn(service, 'prepareCloudSyncKeyless')
      .mockRejectedValue(error);
    const setCloudSyncEnabledKeyless = jest
      .spyOn(service, 'setCloudSyncEnabledKeyless')
      .mockResolvedValue(false);

    await expect(
      service.toggleCloudSyncKeyless({
        enabled: true,
        silentEnable: true,
        forceEnable: true,
        handleLocalSecretEnvelopeUnavailable: true,
      }),
    ).rejects.toBe(error);

    expect(prepareCloudSyncKeyless).toHaveBeenCalledWith({
      silentEnable: true,
      throwOnLocalSecretEnvelopeUnavailable: true,
    });
    expect(showDialog).toHaveBeenCalledWith(error);
    expect(setCloudSyncEnabledKeyless).toHaveBeenCalledWith(
      false,
      expect.objectContaining({ isCurrentSelection: expect.any(Function) }),
    );
  });

  test('prepare keyless sync does not swallow local secret envelope repair errors', async () => {
    const service = createService({
      backgroundApi: {
        servicePassword: {
          promptPasswordVerify: jest.fn(async () => ({ password: 'pwd' })),
        },
      },
    });
    const error = new LocalSecretEnvelopeUnavailable();
    const repair = jest
      .spyOn(service, 'repairKeylessSyncCredentialIfNeeded')
      .mockRejectedValue(error);

    jest.spyOn(service, 'getKeylessWallet').mockResolvedValue({
      id: 'hd-keyless-wallet-id',
    } as Awaited<ReturnType<ServiceKeylessCloudSync['getKeylessWallet']>>);

    await expect(service.prepareCloudSyncKeyless()).rejects.toBe(error);

    expect(repair).toHaveBeenCalledWith({
      password: 'pwd',
      throwOnLocalSecretEnvelopeUnavailable: true,
    });
  });

  test('keyless credential repair detects local secret envelope errors by className', async () => {
    const service = createService({
      backgroundApi: {},
    });
    const error = {
      className: EOneKeyErrorClassNames.LocalSecretEnvelopeUnavailable,
      message: 'Local secret envelope wrapping key unavailable',
    };

    jest
      .spyOn(service, 'getCurrentCloudSyncKeylessWalletId')
      .mockResolvedValue('hd-keyless-wallet-id');
    jest
      .mocked(keylessSyncCredentialStorage.getCredential)
      .mockResolvedValue(null);
    jest.spyOn(localDb, 'getCredentialInner').mockRejectedValue(error);

    await expect(
      service.repairKeylessSyncCredentialIfNeeded({
        password: 'pwd',
        throwOnLocalSecretEnvelopeUnavailable: true,
      }),
    ).rejects.toBe(error);
  });

  test('repairs a missing keyless credential with the non-transaction KDF backend', async () => {
    const service = createService({
      backgroundApi: {},
    });
    const credential = {
      keylessWalletId: 'hd-keyless-wallet-id',
      signingPrivateKey: 'signing-private-key',
      signingPublicKey: 'signing-public-key',
      encryptionKey: 'encryption-key',
      pwdHash: 'keyless-pwd-hash',
    };

    jest
      .spyOn(service, 'getCurrentCloudSyncKeylessWalletId')
      .mockResolvedValue(credential.keylessWalletId);
    jest
      .mocked(keylessSyncCredentialStorage.getCredential)
      .mockResolvedValue(null);
    jest.mocked(localDb).getCredentialInner.mockResolvedValue({
      id: credential.keylessWalletId,
      credential: 'encrypted-revealable-seed',
    });
    jest.mocked(decryptRevealableSeed).mockResolvedValue({
      seed: '00',
    } as never);
    jest
      .spyOn(keylessCloudSyncUtils, 'deriveKeylessCredential')
      .mockResolvedValue(credential);

    await service.repairKeylessSyncCredentialIfNeeded({
      password: 'encoded-password',
    });

    expect(decryptRevealableSeed).toHaveBeenCalledWith({
      ...mockNonDbKdfParams,
      rs: 'encrypted-revealable-seed',
      password: 'encoded-password',
    });
    expect(keylessSyncCredentialStorage.saveCredential).toHaveBeenCalledWith(
      credential,
    );
  });

  test('silent keyless sync enable replays scene sync items', async () => {
    const startServerSyncFlow = jest.fn(async () => undefined);
    const service = createService({
      backgroundApi: {
        servicePrimeCloudSync: {
          startServerSyncFlow,
        },
        servicePrime: {
          apiFetchPrimeUserInfo: jest.fn(),
        },
      },
    });

    jest
      .spyOn(service, 'prepareCloudSyncKeyless')
      .mockResolvedValue({ success: true });
    jest.spyOn(service, 'setCloudSyncEnabledKeyless').mockResolvedValue(true);

    await service.toggleCloudSyncKeyless({
      enabled: true,
      silentEnable: true,
    });

    expect(startServerSyncFlow).toHaveBeenCalledWith({
      setUndefinedTimeToNow: true,
      callerName: 'Enable Keyless Cloud Sync',
      forceSync: true,
    });
  });

  test('keyless signature header uses corrected estimated time', async () => {
    const correctedTimestamp = 1_800_000_000_000;
    jest.spyOn(systemTimeUtils, 'getCorrectedCloudSyncNow').mockReturnValue({
      time: correctedTimestamp,
      source: ECloudSyncDataTimeSource.Estimated,
    });
    jest
      .spyOn(systemTimeUtils, 'hasFreshServerTimeInCurrentProcess')
      .mockReturnValue(true);
    const ensureFreshServerTime = jest
      .spyOn(systemTimeUtils, 'ensureFreshServerTime')
      .mockResolvedValue(true);
    const buildKeylessSignatureHeader = jest
      .spyOn(keylessCloudSyncUtils, 'buildKeylessSignatureHeader')
      .mockReturnValue('signature-header');

    const service = createService({
      backgroundApi: {
        servicePrimeCloudSync: {
          getSyncCredentialSafe: jest.fn(async () => ({
            keylessCredential: {
              keylessWalletId: 'keyless-wallet-id',
              signingPrivateKey: 'signing-private-key',
              signingPublicKey: 'signing-public-key',
              encryptionKey: 'encryption-key',
              pwdHash: 'pwd-hash',
            },
          })),
        },
      },
    });

    const auth = await service.getKeylessSyncAuth({
      postData: {
        foo: 'bar',
      },
    });

    expect(ensureFreshServerTime).not.toHaveBeenCalled();
    expect(buildKeylessSignatureHeader).toHaveBeenCalledWith(
      expect.objectContaining({
        timestamp: correctedTimestamp,
      }),
    );
    expect(auth?.signatureHeader).toBe('signature-header');
  });

  test('a hardware Cloud key has no Keyless signature to build', async () => {
    const buildKeylessSignatureHeader = jest.spyOn(
      keylessCloudSyncUtils,
      'buildKeylessSignatureHeader',
    );
    const service = createService({
      backgroundApi: {
        servicePrimeCloudSync: {
          getSyncCredentialSafe: jest.fn(async () => ({
            keylessCredential: {
              keylessWalletId: 'hardware-cloud-v1-test',
              signingPrivateKey: '',
              signingPublicKey: '',
              encryptionKey: 'data-key',
              pwdHash: 'hw-dek-test',
            },
          })),
        },
      },
    });

    // Signing with the empty key threw and stopped push registration.
    await expect(
      service.getKeylessSyncAuth({ postData: { foo: 'bar' } }),
    ).resolves.toBeNull();
    expect(buildKeylessSignatureHeader).not.toHaveBeenCalled();
  });

  test('keyless signature header ensures fresh server time before signing', async () => {
    const refreshedTimestamp = 1_800_000_000_000;
    jest.spyOn(systemTimeUtils, 'getCorrectedCloudSyncNow').mockReturnValue({
      time: refreshedTimestamp,
      source: ECloudSyncDataTimeSource.Estimated,
    });
    jest
      .spyOn(systemTimeUtils, 'hasFreshServerTimeInCurrentProcess')
      .mockReturnValue(false);
    const ensureFreshServerTime = jest
      .spyOn(systemTimeUtils, 'ensureFreshServerTime')
      .mockResolvedValue(true);
    const buildKeylessSignatureHeader = jest
      .spyOn(keylessCloudSyncUtils, 'buildKeylessSignatureHeader')
      .mockReturnValue('signature-header');

    const service = createService({
      backgroundApi: {
        servicePrimeCloudSync: {
          getSyncCredentialSafe: jest.fn(async () => ({
            keylessCredential: {
              keylessWalletId: 'keyless-wallet-id',
              signingPrivateKey: 'signing-private-key',
              signingPublicKey: 'signing-public-key',
              encryptionKey: 'encryption-key',
              pwdHash: 'pwd-hash',
            },
          })),
        },
      },
    });

    await service.getKeylessSyncAuth({
      postData: {
        foo: 'bar',
      },
    });

    expect(ensureFreshServerTime).toHaveBeenCalledTimes(1);
    expect(buildKeylessSignatureHeader).toHaveBeenCalledWith(
      expect.objectContaining({
        timestamp: refreshedTimestamp,
      }),
    );
  });

  test('keyless signature header falls back to local now for stale corrected time', async () => {
    const appBuildTimestamp = 1_747_527_766_656;
    const localTimestamp = 1_800_000_000_000;
    jest.spyOn(Date, 'now').mockReturnValue(localTimestamp);
    jest.spyOn(systemTimeUtils, 'getCorrectedCloudSyncNow').mockReturnValue({
      time: appBuildTimestamp,
      source: ECloudSyncDataTimeSource.AppBuild,
    });
    jest
      .spyOn(systemTimeUtils, 'hasFreshServerTimeInCurrentProcess')
      .mockReturnValue(false);
    const ensureFreshServerTime = jest
      .spyOn(systemTimeUtils, 'ensureFreshServerTime')
      .mockResolvedValue(false);
    const buildKeylessSignatureHeader = jest
      .spyOn(keylessCloudSyncUtils, 'buildKeylessSignatureHeader')
      .mockReturnValue('signature-header');

    const service = createService({
      backgroundApi: {
        servicePrimeCloudSync: {
          getSyncCredentialSafe: jest.fn(async () => ({
            keylessCredential: {
              keylessWalletId: 'keyless-wallet-id',
              signingPrivateKey: 'signing-private-key',
              signingPublicKey: 'signing-public-key',
              encryptionKey: 'encryption-key',
              pwdHash: 'pwd-hash',
            },
          })),
        },
      },
    });

    await service.getKeylessSyncAuth({
      postData: {
        foo: 'bar',
      },
    });

    expect(ensureFreshServerTime).toHaveBeenCalledTimes(1);
    expect(buildKeylessSignatureHeader).toHaveBeenCalledWith(
      expect.objectContaining({
        timestamp: localTimestamp,
      }),
    );
  });
});
