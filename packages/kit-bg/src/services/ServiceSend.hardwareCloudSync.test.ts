import CoreChainHd from '@onekeyhq/core/src/chains/evm/CoreChainHd';
import CoreChainImported from '@onekeyhq/core/src/chains/evm/CoreChainImported';
import { hashMessage } from '@onekeyhq/core/src/chains/evm/message';
import {
  HARDWARE_CLOUD_SYNC_PATH,
  buildHardwareCloudSyncMessage,
} from '@onekeyhq/shared/src/consts/hardwareCloudSyncConsts';
import {
  EMessageTypesBtc,
  EMessageTypesEth,
} from '@onekeyhq/shared/types/message';

import { KeyringSoftwareBase } from '../vaults/base/KeyringSoftwareBase';
import { vaultFactory } from '../vaults/factory';
import { KeyringHardwareKeystone } from '../vaults/impls/evm/KeyringHardwareKeystone';

import ServiceSend from './ServiceSend';

import type { ISignMessageParams } from '../vaults/types';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => {
  const logger: unknown = new Proxy(jest.fn(), {
    apply: () => undefined,
    get: () => logger,
  });
  return { defaultLogger: logger };
});
jest.mock('./ServiceBase', () => ({ __esModule: true, default: class {} }));
jest.mock('../vaults/factory', () => ({
  vaultFactory: { getVault: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: {
    intl: { formatMessage: ({ id }: { id: string }) => id },
    onLocaleChange: () => undefined,
  },
}));

function createHarness(path = "m/44'/0'/0'", keystone = false) {
  const service = Object.create(ServiceSend.prototype) as ServiceSend;
  const prompt = jest.fn(async () => ({ password: 'synthetic-test-password' }));
  const signMessage = jest.fn(async (_params: ISignMessageParams) => [
    'synthetic-test-result',
  ]);
  const withHardwareProcessing = jest.fn(
    async (operation: () => Promise<unknown>) => operation(),
  );
  Object.defineProperty(service, 'backgroundApi', {
    value: {
      servicePassword: { promptPasswordVerifyByAccount: prompt },
      serviceHardwareUI: { withHardwareProcessing },
    },
  });
  jest.mocked(vaultFactory.getVault).mockResolvedValue({
    getAccount: async () => ({ path }),
    keyringMap: { hwKeystone: KeyringHardwareKeystone },
    keyring: keystone
      ? Object.assign(
          Object.create(
            KeyringHardwareKeystone.prototype,
          ) as KeyringHardwareKeystone,
          { signMessage },
        )
      : { signMessage },
  } as unknown as Awaited<ReturnType<typeof vaultFactory.getVault>>);
  return { service, prompt, signMessage };
}

describe('final background Cloud key signing boundary', () => {
  beforeEach(() => jest.clearAllMocks());

  test('rejects root text even when a request declares itself internal', async () => {
    const h = createHarness();
    await expect(
      h.service.signMessage({
        accountId: "hd-1--m/44'/0'/0'/0/0",
        networkId: 'btc--0',
        unsignedMessage: {
          type: EMessageTypesBtc.ECDSA,
          message: buildHardwareCloudSyncMessage(
            '0123456789abcdef',
            '0123456789abcdef0123456789abcdef',
          ),
          payload: { isFromDApp: false },
        },
      }),
    ).rejects.toThrow('OneKey Cloud key operations');
    expect(vaultFactory.getVault).not.toHaveBeenCalled();
    expect(h.prompt).not.toHaveBeenCalled();
    expect(h.signMessage).not.toHaveBeenCalled();
  });

  test('allows an ordinary message at BTC Legacy account index 100', async () => {
    const h = createHarness(HARDWARE_CLOUD_SYNC_PATH);
    await expect(
      h.service.signMessage({
        accountId: "hd-1--m/44'/0'/100'/0/0",
        networkId: 'btc--0',
        unsignedMessage: {
          type: EMessageTypesBtc.ECDSA,
          message: 'ordinary message',
        },
      }),
    ).resolves.toBe('synthetic-test-result');
    expect(h.prompt).toHaveBeenCalledTimes(1);
    expect(h.signMessage).toHaveBeenCalledTimes(1);
  });

  test.each(['string', 'object'] as const)(
    'permits large EIP-712 %s messages after normal JSON serialization',
    async (representation) => {
      const h = createHarness();
      const typedData = {
        types: {
          EIP712Domain: [{ name: 'name', type: 'string' }],
          PublicMemo: [{ name: 'body', type: 'string' }],
        },
        primaryType: 'PublicMemo',
        domain: { name: 'Example Memo' },
        message: { body: 'a'.repeat(17 * 1024) },
      };
      // The provider accepts both representations despite the narrower RPC type.
      const message = (representation === 'string'
        ? JSON.stringify(typedData)
        : typedData) as unknown as string;
      await expect(
        h.service.signMessage({
          accountId: "hd-1--m/44'/60'/0'/0/0",
          networkId: 'evm--1',
          unsignedMessage: { type: EMessageTypesEth.TYPED_DATA_V4, message },
        }),
      ).resolves.toBe('synthetic-test-result');
      expect(h.signMessage).toHaveBeenCalledTimes(1);
      expect(h.signMessage.mock.calls[0][0]).toMatchObject({
        messages: [{ message: JSON.stringify(typedData) }],
      });
    },
  );

  test('does not inspect unsigned-message metadata as actual BTC bytes', async () => {
    const h = createHarness(HARDWARE_CLOUD_SYNC_PATH);
    const payload = {
      isFromDApp: true,
      message: buildHardwareCloudSyncMessage(
        '0123456789abcdef',
        '0123456789abcdef0123456789abcdef',
      ),
      path: HARDWARE_CLOUD_SYNC_PATH,
    };
    await expect(
      h.service.signMessage({
        accountId: "hd-1--m/44'/0'/100'/0/0",
        networkId: 'btc--0',
        unsignedMessage: {
          type: EMessageTypesBtc.ECDSA,
          message: 'ordinary message',
          payload,
        },
      }),
    ).resolves.toBe('synthetic-test-result');
    expect(h.signMessage).toHaveBeenCalledTimes(1);
  });
});

describe('signMessageWithHistory', () => {
  const networkId = 'evm--1';
  const accountId = "hd-1--m/44'/60'/0'/0/0";
  const type = EMessageTypesEth.TYPED_DATA_V4;
  function useSoftwareSigner(
    signMessage: ReturnType<typeof createHarness>['signMessage'],
    core: CoreChainHd | CoreChainImported,
  ) {
    const signDigest = jest.fn(
      async (_digest: Buffer) => [Buffer.alloc(64), 0] as [Buffer, number],
    );
    Object.assign(core, {
      baseGetSingleSigner: async () => ({ sign: signDigest }),
    });
    const keyring = Object.assign(
      Object.create(KeyringSoftwareBase.prototype) as KeyringSoftwareBase,
      {
        coreApi: core,
        vault: { getAccount: async () => ({}) },
        baseGetCredentialsInfo: async () => ({}),
        getCoreApiNetworkInfo: async () => ({}),
      },
    );
    signMessage.mockImplementation((params) => keyring.baseSignMessage(params));
    return signDigest;
  }

  const typedMessage = {
    types: {
      EIP712Domain: [],
      Claim: [
        { name: 'value', type: 'uint256' },
        { name: 'exact', type: 'uint256' },
        { name: 'proof', type: 'Proof' },
      ],
      Proof: [],
    },
    primaryType: 'Claim',
    domain: {},
  };
  const typedSource = (body: string) =>
    ` ${JSON.stringify(typedMessage).slice(0, -1)},"message":${body}}\n`;

  describe.each([
    ['HD', CoreChainHd, accountId],
    ['imported', CoreChainImported, 'imported-1--0'],
  ] as const)('%s software signer', (_name, Core, signerAccountId) => {
    it.each([
      ' { "message": { "value1": 9007199254740993 } }\n',
      ' { "message": { "value1": "5", "value": "7" } }\n',
      'ordinary message',
      '0x68656c6c6f',
    ])(
      'hashes the confirmed personal message %# unchanged',
      async (message) => {
        const { service, signMessage } = createHarness();
        const signDigest = useSoftwareSigner(signMessage, new Core());
        const method = EMessageTypesEth.PERSONAL_SIGN;
        const result = await service.signMessageWithHistory({
          accountId: signerAccountId,
          networkId,
          unsignedMessage: { type: method, message },
        });
        expect(signDigest).toHaveBeenCalledWith(
          Buffer.from(
            hashMessage({ messageType: method, message }).slice(2),
            'hex',
          ),
        );
        expect(result.history).toEqual({ message, signingContext: { method } });
      },
    );
  });

  it.each([EMessageTypesEth.TYPED_DATA_V3, EMessageTypesEth.TYPED_DATA_V4])(
    'records the normalized payload passed to the software signer for %s',
    async (method) => {
      const { service, signMessage } = createHarness();
      const signDigest = useSoftwareSigner(signMessage, new CoreChainHd());
      const message = typedSource(
        '{"value":1.00000000000000001,"exact":"9007199254740993","proof":{},"spoof":"ignored"}',
      );
      const signedPayload = JSON.stringify({
        ...typedMessage,
        message: { value: 1, exact: '9007199254740993', proof: {} },
      });
      const unsignedMessage = { type: method, message };
      const result = await service.signMessageWithHistory({
        accountId,
        networkId,
        unsignedMessage,
      });
      expect(unsignedMessage.message).toBe(message);
      expect(signMessage.mock.calls[0][0].messages[0].message).toBe(
        signedPayload,
      );
      expect(result.history).toEqual({
        message,
        signingContext: { method, signedPayload },
      });
      expect(signDigest).toHaveBeenCalledWith(
        Buffer.from(
          hashMessage({ messageType: method, message: signedPayload }).slice(2),
          'hex',
        ),
      );
    },
  );

  it('rejects a missing declared V4 value after null-struct cleanup fallback', async () => {
    const { service, signMessage } = createHarness();
    const signDigest = useSoftwareSigner(signMessage, new CoreChainHd());
    const message = typedSource('{"value1":"5","exact":"7","proof":null}');
    await expect(
      service.signMessageWithHistory({
        accountId,
        networkId,
        unsignedMessage: { type, message },
      }),
    ).rejects.toThrow(/missing value for field value/);
    expect(signMessage.mock.calls[0][0].messages[0].message).toBe(message);
    expect(signDigest).not.toHaveBeenCalled();
  });

  it('preserves a valid V4 null-struct fallback without rewriting the payload', async () => {
    const { service, signMessage } = createHarness();
    const signDigest = useSoftwareSigner(signMessage, new CoreChainHd());
    const message = typedSource(
      '{"value1":"5","value":"2","exact":"7","proof":null}',
    );
    const result = await service.signMessageWithHistory({
      accountId,
      networkId,
      unsignedMessage: { type, message },
    });
    expect(signMessage.mock.calls[0][0].messages[0].message).toBe(message);
    expect(result.history).toEqual({
      message,
      signingContext: { method: type },
    });
    expect(signDigest).toHaveBeenCalledWith(
      Buffer.from(hashMessage({ messageType: type, message }).slice(2), 'hex'),
    );
  });

  it('records the numeric value hashed after V4 null-struct cleanup falls back', async () => {
    const { service, signMessage } = createHarness();
    const signDigest = useSoftwareSigner(signMessage, new CoreChainHd());
    const message = typedSource(
      '{"value":1.00000000000000001,"exact":"9007199254740993","proof":null}',
    );
    const signedPayload = typedSource(
      '{"value":1,"exact":"9007199254740993","proof":null}',
    );
    const result = await service.signMessageWithHistory({
      accountId,
      networkId,
      unsignedMessage: { type, message },
    });
    expect(signMessage.mock.calls[0][0].messages[0].message).toBe(message);
    expect(signDigest).toHaveBeenCalledWith(
      Buffer.from(
        hashMessage({ messageType: type, message: signedPayload }).slice(2),
        'hex',
      ),
    );
    expect(result.history).toEqual({
      message,
      signingContext: { method: type, signedPayload },
    });
  });

  it.each([
    ['OneKey hardware', 'hw-1--0', false, true],
    ['Keystone', 'hw-1--0', true, false],
    ['QR', 'qr-1--0', false, false],
    ['external', 'external--0', false, false],
  ] as const)(
    'records V4 null-struct fallback using %s signing input semantics',
    async (_kind, signerAccountId, keystone, usesJsonNumbers) => {
      const { service, signMessage } = createHarness(undefined, keystone);
      const message = typedSource(
        '{"value":1.00000000000000001,"exact":"9007199254740993","proof":null}',
      );
      const result = await service.signMessageWithHistory({
        accountId: signerAccountId,
        networkId,
        unsignedMessage: { type, message },
      });
      expect(signMessage.mock.calls[0][0].messages[0].message).toBe(message);
      expect(result.history).toEqual({
        message,
        signingContext: usesJsonNumbers
          ? {
              method: type,
              signedPayload: typedSource(
                '{"value":1,"exact":"9007199254740993","proof":null}',
              ),
            }
          : { method: type },
      });
    },
  );

  it('captures the hardware payload without mutating the original object', async () => {
    const { service, signMessage } = createHarness();
    const original = {
      ...typedMessage,
      message: { value1: '5', value: '7', exact: '9007199254740993' },
    };
    const message = JSON.stringify(original);
    const signedPayload = JSON.stringify({
      ...typedMessage,
      message: { value: '7', exact: '9007199254740993' },
    });
    const result = await service.signMessageWithHistory({
      networkId,
      accountId: 'hw-1--0',
      unsignedMessage: { type, message: original as unknown as string },
    });
    expect(result.history).toEqual({
      message,
      signingContext: { method: type, signedPayload },
    });
    expect(JSON.stringify(original)).toBe(message);
    expect(signMessage.mock.calls[0][0].messages[0].message).toBe(
      signedPayload,
    );
  });
});
