import {
  InvalidAddress,
  InvalidLightningPaymentRequest,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IAddressValidation } from '@onekeyhq/shared/types/address';

import { vaultFactory } from '../vaults/factory';

import ServiceValidator from './ServiceValidator';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
}));
jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class {},
}));
jest.mock('../vaults/factory', () => ({
  vaultFactory: { getChainOnlyVault: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    addressInput: { validation: { failWithUnknownError: jest.fn() } },
  },
}));
jest.mock('../vaults/localWallet/isLocalWalletNetwork', () => ({
  isLocalWalletNetwork: async ({ networkId }: { networkId: string }) =>
    networkId === 'zec--0',
  mayBeLocalWalletAddress: async ({ address }: { address: string }) =>
    address !== 'not-an-address-shape',
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup() {
  const local = deferred<IAddressValidation>();
  const server = deferred<{ data: { data: { isValid: boolean } } }>();
  const context = {
    localValidateAddress: jest.fn(() => local.promise),
    serverValidateAddress: jest.fn(() => server.promise),
    backgroundApi: {
      serviceNetwork: { isCustomNetwork: jest.fn(async () => false) },
    },
  };
  const run = (networkId = 'zec--0') =>
    ServiceValidator.prototype.validateAddress.call(
      context as unknown as ServiceValidator,
      { networkId, address: 'recipient' },
    );
  const resolveLocal = (isValid: boolean) =>
    local.resolve({
      isValid,
      normalizedAddress: isValid ? 'recipient' : '',
      displayAddress: isValid ? 'recipient' : '',
    });
  return { local, server, context, run, resolveLocal };
}

describe('address validation authority', () => {
  it('lets the local SDK decide a privacy chain recipient without the server', async () => {
    const { run, context, resolveLocal } = setup();
    const result = run();
    resolveLocal(true);
    await expect(result).resolves.toBe('valid');
    expect(context.serverValidateAddress).not.toHaveBeenCalled();
  });

  it('does not let server acceptance override an unsupported local recipient', async () => {
    const { run, resolveLocal, server } = setup();
    const result = run();
    resolveLocal(false);
    server.resolve({ data: { data: { isValid: true } } });
    await expect(result).resolves.toBe('invalid');
  });

  it('cannot approve a Zcash recipient when the local SDK fails', async () => {
    const { run, local, server } = setup();
    const result = run();
    local.reject(new Error('keys runtime unavailable'));
    server.resolve({ data: { data: { isValid: true } } });
    await expect(result).resolves.toBe('unknown');
  });

  it('falls back to local validation for other chains when the server is unavailable', async () => {
    const { run, resolveLocal, server } = setup();
    const result = run('evm--1');
    server.reject(new Error('offline'));
    resolveLocal(true);
    await expect(result).resolves.toBe('valid');
  });

  it('retains server rejection for other chains', async () => {
    const { run, resolveLocal, server } = setup();
    const result = run('evm--1');
    resolveLocal(true);
    server.resolve({ data: { data: { isValid: false } } });
    await expect(result).resolves.toBe('invalid');
  });
});

describe('batch address validation', () => {
  it('uses local Zcash support when the batch server is unavailable', async () => {
    const context = {
      serverBatchValidateAddress: jest.fn(async () => {
        throw new OneKeyLocalError('offline');
      }),
      localValidateAddress: jest.fn(async () => ({ isValid: true })),
    };
    await expect(
      ServiceValidator.prototype.validateAddressBatch.call(
        context as unknown as ServiceValidator,
        { networkIdList: ['zec--0'], accountAddress: 'recipient' },
      ),
    ).resolves.toEqual({ isValid: true, networkIds: ['zec--0'] });
  });

  it('does not trust server Zcash acceptance when the local SDK fails', async () => {
    const context = {
      serverBatchValidateAddress: jest.fn(async () => ({
        isValid: true,
        networkIds: ['zec--0'],
      })),
      localValidateAddress: jest.fn(async () => {
        throw new OneKeyLocalError('keys runtime unavailable');
      }),
    };
    await expect(
      ServiceValidator.prototype.validateAddressBatch.call(
        context as unknown as ServiceValidator,
        { networkIdList: ['zec--0'], accountAddress: 'recipient' },
      ),
    ).resolves.toEqual({ isValid: false, networkIds: [] });
  });

  it.each([true, false])(
    'uses the local Zcash verdict %s when discovering networks',
    async (isValid) => {
      const local = deferred<IAddressValidation>();
      const context = {
        serverBatchValidateAddress: jest.fn(async () => ({
          isValid: true,
          networkIds: ['evm--1', 'zec--0'],
        })),
        localValidateAddress: jest.fn(() => local.promise),
      };
      const pending = ServiceValidator.prototype.validateAddressBatch.call(
        context as unknown as ServiceValidator,
        { networkIdList: ['evm--1', 'zec--0'], accountAddress: 'recipient' },
      );
      expect(context.serverBatchValidateAddress).toHaveBeenCalledTimes(1);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(context.localValidateAddress).toHaveBeenCalledTimes(1);
      local.resolve({ isValid, normalizedAddress: '', displayAddress: '' });
      await expect(pending).resolves.toEqual({
        isValid: true,
        networkIds: isValid ? ['evm--1', 'zec--0'] : ['evm--1'],
      });
    },
  );

  it('skips the local validator for input that cannot be the chain address', async () => {
    const context = {
      serverBatchValidateAddress: jest.fn(async () => ({
        isValid: true,
        networkIds: ['evm--1'],
      })),
      localValidateAddress: jest.fn(async () => ({ isValid: true })),
    };
    await expect(
      ServiceValidator.prototype.validateAddressBatch.call(
        context as unknown as ServiceValidator,
        {
          networkIdList: ['evm--1', 'zec--0'],
          accountAddress: 'not-an-address-shape',
        },
      ),
    ).resolves.toEqual({ isValid: true, networkIds: ['evm--1'] });
    expect(context.localValidateAddress).not.toHaveBeenCalled();
  });

  it('discovers a supported Zcash address despite server rejection', async () => {
    const context = {
      serverBatchValidateAddress: jest.fn(async () => ({
        isValid: false,
        networkIds: [],
      })),
      localValidateAddress: jest.fn(async () => ({ isValid: true })),
    };
    await expect(
      ServiceValidator.prototype.validateAddressBatch.call(
        context as unknown as ServiceValidator,
        { networkIdList: ['zec--0'], accountAddress: 'recipient' },
      ),
    ).resolves.toEqual({ isValid: true, networkIds: ['zec--0'] });
  });

  it('validates checksum-valid l-free Filecoin f3/t3 BLS addresses while blocking invalid 86-char lookalikes', async () => {
    const validF3 =
      'f37aerukz4jvpg7aerukz4jvpg64ebskr3jrow474qugzmhvhf6ydrqkj2jnog27upucy4fu7e6udbo6jxzhfq';
    const invalidF3 = `${validF3.slice(0, 20)}b${validF3.slice(21)}`;
    const context = {
      serverBatchValidateAddress: jest.fn(async () => ({
        isValid: true,
        networkIds: ['fil--314'],
      })),
      localValidateAddress: jest.fn(async () => ({ isValid: false })),
    };
    await expect(
      ServiceValidator.prototype.validateAddressBatch.call(
        context as unknown as ServiceValidator,
        { networkIdList: ['fil--314'], accountAddress: validF3 },
      ),
    ).resolves.toEqual({ isValid: true, networkIds: ['fil--314'] });
    expect(context.serverBatchValidateAddress).toHaveBeenCalledTimes(1);

    context.serverBatchValidateAddress.mockClear();
    await expect(
      ServiceValidator.prototype.validateAddressBatch.call(
        context as unknown as ServiceValidator,
        { networkIdList: ['fil--314'], accountAddress: invalidF3 },
      ),
    ).resolves.toEqual({ isValid: false, networkIds: [] });
    expect(context.serverBatchValidateAddress).not.toHaveBeenCalled();
  });
});

describe('order of the local and the server address check', () => {
  type IAnswer = 'accepts' | 'rejects' | 'fails';
  const toIsValid = (answer: IAnswer) => {
    if (answer === 'fails') {
      throw new OneKeyLocalError('no answer');
    }
    return answer === 'accepts';
  };

  const checkAddress = async (
    local: IAnswer,
    server: IAnswer,
    {
      // What the local check answers once the server has been asked.
      localAfterServer = local,
      networkId = 'evm--1',
      isCustomNetwork = false,
    } = {},
  ) => {
    const serverValidateAddress = jest.fn(async () => ({
      data: { data: { isValid: toIsValid(server) } },
    }));
    const localValidateAddress = jest.fn(async () => ({
      isValid: toIsValid(
        serverValidateAddress.mock.calls.length ? localAfterServer : local,
      ),
    }));
    const context = {
      serverValidateAddress,
      localValidateAddress,
      backgroundApi: {
        serviceNetwork: { isCustomNetwork: async () => isCustomNetwork },
      },
    };
    const status = await ServiceValidator.prototype.validateAddress.call(
      context as unknown as ServiceValidator,
      { networkId, address: 'recipient' },
    );
    return {
      status,
      requests: serverValidateAddress.mock.calls.length,
      localChecks: localValidateAddress.mock.calls.length,
    };
  };

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each<[IAnswer, IAnswer, string]>([
    ['accepts', 'accepts', 'valid'],
    ['accepts', 'rejects', 'invalid'],
    ['accepts', 'fails', 'valid'],
    ['rejects', 'accepts', 'invalid'],
    ['rejects', 'rejects', 'invalid'],
    ['rejects', 'fails', 'invalid'],
    ['fails', 'accepts', 'unknown'],
    ['fails', 'rejects', 'invalid'],
    ['fails', 'fails', 'unknown'],
  ])('local check %s, server %s: %s', async (local, server, status) => {
    await expect(checkAddress(local, server)).resolves.toMatchObject({
      status,
    });
  });

  it.each<[IAnswer, number]>([
    ['accepts', 1],
    ['rejects', 0],
    ['fails', 1],
  ])('local check %s: %i server requests', async (local, requests) => {
    for (const server of ['accepts', 'rejects', 'fails'] as const) {
      await expect(checkAddress(local, server)).resolves.toMatchObject({
        requests,
      });
    }
  });

  it.each<[IAnswer, IAnswer, string]>([
    ['accepts', 'accepts', 'valid'],
    ['accepts', 'rejects', 'invalid'],
    ['fails', 'accepts', 'valid'],
    ['fails', 'rejects', 'invalid'],
  ])(
    'local check fails, server %s, repeated local check %s: %s',
    async (server, localAfterServer, status) => {
      await expect(
        checkAddress('fails', server, { localAfterServer }),
      ).resolves.toMatchObject({ status });
    },
  );

  it('decides locally on a custom network', async () => {
    const options = { isCustomNetwork: true };
    await expect(checkAddress('accepts', 'rejects', options)).resolves.toEqual({
      status: 'valid',
      requests: 0,
      localChecks: 1,
    });
    await expect(checkAddress('rejects', 'accepts', options)).resolves.toEqual({
      status: 'invalid',
      requests: 0,
      localChecks: 1,
    });
  });

  // The local Lightning check asks the decoder server. A decoder that does not
  // answer must not hold up a "no" of the address server, so the order stays.
  it.each<[IAnswer, IAnswer, string, number]>([
    ['accepts', 'accepts', 'valid', 1],
    ['accepts', 'rejects', 'invalid', 0],
    ['accepts', 'fails', 'valid', 1],
    ['rejects', 'accepts', 'invalid', 1],
    ['rejects', 'rejects', 'invalid', 0],
    ['rejects', 'fails', 'invalid', 1],
    ['fails', 'accepts', 'unknown', 2],
    ['fails', 'rejects', 'invalid', 0],
    ['fails', 'fails', 'unknown', 1],
  ])(
    'Lightning, local check %s, server %s: %s, local checks: %i',
    async (local, server, status, localChecks) => {
      for (const networkId of ['lightning--0', 'tlightning--0']) {
        await expect(
          checkAddress(local, server, { networkId }),
        ).resolves.toEqual({ status, requests: 1, localChecks });
      }
    },
  );

  // Some vaults throw InvalidAddress instead of answering "not valid": that is
  // a "no". Any other error means that the check failed. The Lightning vault
  // throws one for an invoice it cannot confirm.
  it.each([
    ['InvalidAddress', 'evm--1', 'invalid', new InvalidAddress(), 0],
    [
      'another error',
      'evm--1',
      'unknown',
      new OneKeyLocalError('no answer'),
      1,
    ],
    [
      'a Lightning error',
      'lightning--0',
      'unknown',
      new InvalidLightningPaymentRequest(),
      1,
    ],
  ])(
    'vault throws %s on %s, server accepts: %s',
    async (_, networkId, status, vaultError, requests) => {
      jest.mocked(vaultFactory.getChainOnlyVault).mockResolvedValue({
        validateAddress: async () => {
          throw vaultError;
        },
      } as unknown as Awaited<
        ReturnType<typeof vaultFactory.getChainOnlyVault>
      >);
      const serverValidateAddress = jest.fn(async () => ({
        data: { data: { isValid: true } },
      }));
      const service = Object.assign(
        new ServiceValidator({ backgroundApi: undefined }),
        {
          serverValidateAddress,
          backgroundApi: {
            serviceNetwork: { isCustomNetwork: async () => false },
          },
        },
      );
      await expect(
        service.validateAddress({ networkId, address: 'recipient' }),
      ).resolves.toBe(status);
      expect(serverValidateAddress).toHaveBeenCalledTimes(requests);
    },
  );

  it.each(['zec--0', 'evm--1'])(
    'reports a failed check on %s with the network and the errors only',
    async (networkId) => {
      const report = jest
        .spyOn(defaultLogger.addressInput.validation, 'failWithUnknownError')
        .mockClear();
      await checkAddress('fails', 'fails', { networkId });
      expect(report.mock.calls).toEqual([
        [
          {
            networkId,
            serverError: expect.any(String),
            localError: expect.any(String),
          },
        ],
      ]);
    },
  );

  it.each([
    ['evm--1', `${'abandon '.repeat(11)}about`],
    ['evm--1', 'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn'],
    ['evm--1', '4'.repeat(87)],
    ['lightning--0', `${'abandon '.repeat(11)}about`],
    ['lightning--0', 'KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn'],
  ])(
    'does not forward unsearchable input to server on %s fallback (%s)',
    async (networkId, address) => {
      const serverValidateAddress = jest.fn(async () => ({
        data: { data: { isValid: true } },
      }));
      const localValidateAddress = jest.fn(async () => {
        throw new OneKeyLocalError('local runtime unavailable');
      });
      const context = {
        serverValidateAddress,
        localValidateAddress,
        backgroundApi: {
          serviceNetwork: { isCustomNetwork: async () => false },
        },
      };
      await expect(
        ServiceValidator.prototype.validateAddress.call(
          context as unknown as ServiceValidator,
          { networkId, address },
        ),
      ).resolves.toBe('invalid');
      expect(serverValidateAddress).not.toHaveBeenCalled();
    },
  );
});
