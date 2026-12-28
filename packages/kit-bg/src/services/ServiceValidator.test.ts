import {
  InvalidAddress,
  InvalidLightningPaymentRequest,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  INVOICE,
  TESTNET_INVOICE,
} from '@onekeyhq/shared/src/utils/lnUrlUtils.testFixtures';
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
});

// Public test vectors: the BIP39 reference phrase and secp256k1 private key 1.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_HEX_KEY = `0x${'0'.repeat(63)}1`;

describe('batch address validation of search text', () => {
  const setupBatch = () => ({
    serverBatchValidateAddress: jest.fn(async () => ({
      isValid: true,
      networkIds: ['evm--1'],
    })),
    localValidateAddress: jest.fn(async () => ({ isValid: false })),
  });
  const networkIdList = ['evm--1', 'zec--0'];

  it.each([
    ['recovery phrase', TEST_MNEMONIC],
    ['private key', TEST_HEX_KEY],
  ])('keeps a %s off the server', async (_, accountAddress) => {
    const context = setupBatch();
    await expect(
      ServiceValidator.prototype.validateAddressBatch.call(
        context as unknown as ServiceValidator,
        { networkIdList, accountAddress },
      ),
    ).resolves.toEqual({ isValid: false, networkIds: [] });
    expect(context.serverBatchValidateAddress).not.toHaveBeenCalled();
    // The device still runs its own check.
    expect(context.localValidateAddress).toHaveBeenCalledWith({
      networkId: 'zec--0',
      address: accountAddress,
    });
  });

  it('sends a 32-byte hex address that an account link supplies', async () => {
    const context = setupBatch();
    await expect(
      ServiceValidator.prototype.validateAddressBatch.call(
        context as unknown as ServiceValidator,
        {
          networkIdList,
          accountAddress: TEST_HEX_KEY,
          allowHex64Address: true,
        },
      ),
    ).resolves.toEqual({ isValid: true, networkIds: ['evm--1'] });
    expect(context.serverBatchValidateAddress).toHaveBeenCalledWith({
      networkIdList,
      accountAddress: TEST_HEX_KEY,
    });
  });

  it.each([
    ['labelled private key', `PRIVATE_KEY=${TEST_HEX_KEY}`],
    ['private key and other text', `${TEST_HEX_KEY} note`],
  ])(
    'keeps a %s off the server although an account link supplies it',
    async (_, accountAddress) => {
      const context = setupBatch();
      await ServiceValidator.prototype.validateAddressBatch.call(
        context as unknown as ServiceValidator,
        { networkIdList, accountAddress, allowHex64Address: true },
      );
      expect(context.serverBatchValidateAddress).not.toHaveBeenCalled();
    },
  );

  it('keeps a recovery phrase off the server whatever the caller allows', async () => {
    const context = setupBatch();
    await ServiceValidator.prototype.validateAddressBatch.call(
      context as unknown as ServiceValidator,
      { networkIdList, accountAddress: TEST_MNEMONIC, allowHex64Address: true },
    );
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

  // The local answers are given one after the other, the last one from then on.
  const runAddressCheck = async (
    localAnswers: IAnswer[],
    serverAnswer: IAnswer,
    {
      address = 'recipient',
      networkId = 'evm--1',
      isCustomNetwork = false,
    } = {},
  ) => {
    const answers = [...localAnswers];
    const context = {
      localValidateAddress: jest.fn(async () => ({
        isValid: toIsValid(
          (answers.length > 1 ? answers.shift() : answers[0]) as IAnswer,
        ),
      })),
      serverValidateAddress: jest.fn(async () => ({
        data: { data: { isValid: toIsValid(serverAnswer) } },
      })),
      backgroundApi: {
        serviceNetwork: { isCustomNetwork: async () => isCustomNetwork },
      },
    };
    const status = await ServiceValidator.prototype.validateAddress.call(
      context as unknown as ServiceValidator,
      { networkId, address },
    );
    return {
      status,
      requests: context.serverValidateAddress.mock.calls.length,
      localChecks: context.localValidateAddress.mock.calls.length,
    };
  };

  // Resolves to the status and the number of server requests.
  const checkAddress = async (...args: Parameters<typeof runAddressCheck>) => {
    const { status, requests } = await runAddressCheck(...args);
    return [status, requests];
  };

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // The results are for ordinary text, then for 32-byte hex: an address on some
  // chains, and text that the batch check answers locally.
  it.each<[IAnswer, IAnswer, [string, number], [string, number]]>([
    ['accepts', 'accepts', ['valid', 1], ['valid', 1]],
    ['accepts', 'rejects', ['invalid', 1], ['invalid', 1]],
    ['accepts', 'fails', ['valid', 1], ['valid', 1]],
    ['rejects', 'accepts', ['invalid', 0], ['invalid', 0]],
    ['rejects', 'rejects', ['invalid', 0], ['invalid', 0]],
    ['rejects', 'fails', ['invalid', 0], ['invalid', 0]],
    ['fails', 'accepts', ['unknown', 1], ['unknown', 0]],
    ['fails', 'rejects', ['invalid', 1], ['unknown', 0]],
    ['fails', 'fails', ['unknown', 1], ['unknown', 0]],
  ])('local check %s, server %s', async (local, server, ordinary, hex) => {
    await expect(checkAddress([local], server)).resolves.toEqual(ordinary);
    await expect(
      checkAddress([local], server, { address: TEST_HEX_KEY }),
    ).resolves.toEqual(hex);
  });

  it('repeats a failed local check once the server has accepted', async () => {
    await expect(
      checkAddress(['fails', 'accepts'], 'accepts'),
    ).resolves.toEqual(['valid', 1]);
  });

  it('does not accept 32-byte hex that the server was not asked about', async () => {
    await expect(
      checkAddress(['fails', 'accepts'], 'rejects', { address: TEST_HEX_KEY }),
    ).resolves.toEqual(['unknown', 0]);
  });

  const lightningNetworkIds = ['lightning--0', 'tlightning--0'];

  // The local check of an invoice asks the decoder server. A decoder that does
  // not answer must not hold up a "no" of the address server, so that one is
  // first.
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
    'Lightning invoice, local check %s, server %s: %s, local checks: %i',
    async (local, server, status, localChecks) => {
      for (const networkId of lightningNetworkIds) {
        for (const address of [INVOICE, `lightning:${TESTNET_INVOICE}`]) {
          await expect(
            runAddressCheck([local], server, { networkId, address }),
          ).resolves.toEqual({ status, requests: 1, localChecks });
        }
      }
    },
  );

  // The local check decides about any other text. It throws for most of what it
  // refuses, so a check that fails is final here, unlike on other networks.
  it.each<[IAnswer, IAnswer, string, number]>([
    ['accepts', 'accepts', 'valid', 1],
    ['accepts', 'rejects', 'invalid', 1],
    ['accepts', 'fails', 'valid', 1],
    ['rejects', 'accepts', 'invalid', 0],
    ['rejects', 'rejects', 'invalid', 0],
    ['rejects', 'fails', 'invalid', 0],
    ['fails', 'accepts', 'unknown', 0],
    ['fails', 'rejects', 'unknown', 0],
    ['fails', 'fails', 'unknown', 0],
  ])(
    'Lightning text that is not an invoice, local check %s, server %s: %s, requests: %i',
    async (local, server, status, requests) => {
      const brokenInvoice = INVOICE.slice(0, -1);
      for (const networkId of lightningNetworkIds) {
        for (const address of ['hello', brokenInvoice, TEST_HEX_KEY]) {
          await expect(
            runAddressCheck([local], server, { networkId, address }),
          ).resolves.toEqual({ status, requests, localChecks: 1 });
        }
      }
    },
  );

  it('decides locally on a custom network', async () => {
    const options = { isCustomNetwork: true };
    await expect(
      checkAddress(['accepts'], 'rejects', options),
    ).resolves.toEqual(['valid', 0]);
    await expect(
      checkAddress(['rejects'], 'accepts', options),
    ).resolves.toEqual(['invalid', 0]);
  });

  it.each([
    ['a privacy chain address', { networkId: 'zec--0' }],
    ['ordinary text', { networkId: 'evm--1' }],
    ['32-byte hex', { networkId: 'evm--1', address: TEST_HEX_KEY }],
    ['Lightning text that is not an invoice', { networkId: 'lightning--0' }],
  ])(
    'reports a failed check of %s with the network and the errors only',
    async (_, options) => {
      const report = jest
        .spyOn(defaultLogger.addressInput.validation, 'failWithUnknownError')
        .mockClear();
      await checkAddress(['fails'], 'fails', options);
      expect(report.mock.calls).toEqual([
        [
          {
            networkId: options.networkId,
            serverError: expect.any(String),
            localError: expect.any(String),
          },
        ],
      ]);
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
        service.validateAddress({
          networkId,
          address: networkId === 'lightning--0' ? INVOICE : 'recipient',
        }),
      ).resolves.toBe(status);
      expect(serverValidateAddress).toHaveBeenCalledTimes(requests);
    },
  );
});
