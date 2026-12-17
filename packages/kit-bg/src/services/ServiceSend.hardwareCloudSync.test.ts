import CoreChainHd from '@onekeyhq/core/src/chains/evm/CoreChainHd';
import CoreChainImported from '@onekeyhq/core/src/chains/evm/CoreChainImported';
import { hashMessage } from '@onekeyhq/core/src/chains/evm/message';
import {
  HARDWARE_CLOUD_SYNC_PATH,
  buildHardwareCloudSyncMessage,
} from '@onekeyhq/shared/src/consts/hardwareCloudSyncConsts';
import {
  prepareEvmSoftwareMessageForConfirmation,
  validateTypedSignMessageDataV3V4,
} from '@onekeyhq/shared/src/utils/messageUtils';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import {
  EMessageTypesBtc,
  EMessageTypesEth,
} from '@onekeyhq/shared/types/message';

import { ExternalControllerEvm } from '../connectors/chains/evm/ExternalControllerEvm';
import { ExternalConnectorWalletConnect } from '../connectors/chains/walletconnect/ExternalConnectorWalletConnect';
import { EDBAccountType } from '../dbs/local/consts';
import { KeyringSoftwareBase } from '../vaults/base/KeyringSoftwareBase';
import { vaultFactory } from '../vaults/factory';
import { KeyringExternal } from '../vaults/impls/evm/KeyringExternal';
import { KeyringHardware } from '../vaults/impls/evm/KeyringHardware';
import { KeyringHardwareKeystone } from '../vaults/impls/evm/KeyringHardwareKeystone';
import { KeyringHardwareLedger } from '../vaults/impls/evm/KeyringHardwareLedger';
import { KeyringHardwareTrezor } from '../vaults/impls/evm/KeyringHardwareTrezor';
import { KeyringHd } from '../vaults/impls/evm/KeyringHd';
import { KeyringImported } from '../vaults/impls/evm/KeyringImported';
import { KeyringQr } from '../vaults/impls/evm/KeyringQr';

import ServiceSend from './ServiceSend';

import type { IDBExternalAccount } from '../dbs/local/types';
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
  const failToSerializeExternalSignedPayload = jest.fn();
  const logger: unknown = new Proxy(jest.fn(), {
    apply: () => undefined,
    get: (_target, key) =>
      key === 'failToSerializeExternalSignedPayload'
        ? failToSerializeExternalSignedPayload
        : logger,
  });
  return { defaultLogger: logger, failToSerializeExternalSignedPayload };
});
jest.mock('./ServiceBase', () => ({ __esModule: true, default: class {} }));
jest.mock('../dbs/local/localDb', () => ({}));
jest.mock('../connectors/chains/evm/EvmConnectorManager', () => ({}));
jest.mock('../connectors/chains/evm/ExternalConnectorEvmEIP6963', () => ({}));
jest.mock('../connectors/chains/evm/ExternalConnectorEvmInjected', () => ({}));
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
    'permits large EIP-712 %s messages after stable serialization',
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
        messages: [{ message: stableStringify(typedData) }],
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
  const address = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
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

  it.each(['hd-1--0', 'hw-1--0'])(
    'records Conflux cleanup and fallback without EVM scope for %s',
    async (signerId) => {
      const { service, signMessage } = createHarness();
      const source =
        '{"types":{"EIP712Domain":[{"name":"value","type":"uint256"},{"name":"proof","type":"Proof"}],"Proof":[]},"primaryType":"EIP712Domain","domain":{"value":9007199254740993},"message":{"value":9007199254740993,"proof":{}}}';
      for (const message of [
        source,
        source.replace('"proof":{}', '"proof":null'),
      ]) {
        const result = await service.signMessageWithHistory({
          networkId: 'cfx--1029',
          accountId: signerId,
          unsignedMessage: { type, message },
        });
        const input = signMessage.mock.calls.at(-1)?.[0].messages[0].message;
        expect(result.history.message).toBe(message);
        expect(result.history.signingContext).toEqual({
          method: type,
          signedPayload: input?.replaceAll(
            '9007199254740993',
            '9007199254740992',
          ),
        });
        expect(result.history.signingContext.signedPayload).toContain(
          '9007199254740992',
        );
      }
    },
  );

  it.each(['cfx--1029', 'evm--1'])(
    'matches the parsed review and blocks unrepresentable declared values before authorization on %s',
    async (chain) => {
      const { service, prompt, signMessage } = createHarness();
      const message =
        '{"types":{"EIP712Domain":[],"Transfer":[{"name":"amount","type":"uint256","metadata":1e400}]},"primaryType":"Transfer","domain":{},"message":{"amount":"5","amount":"7"}}';
      const params = {
        networkId: chain,
        accountId: chain.startsWith('cfx') ? 'hw-1--0' : accountId,
        unsignedMessage: { type, message: message.replace('"7"', '1e400') },
      };
      await expect(service.signMessageWithHistory(params)).rejects.toThrow(
        'Invalid typed data',
      );
      await expect(service.signMessage(params)).rejects.toThrow(
        'Invalid typed data',
      );
      expect(prompt).not.toHaveBeenCalled();
      expect(signMessage).not.toHaveBeenCalled();
      const result = await service.signMessageWithHistory({
        ...params,
        unsignedMessage: { type, message },
      });
      expect(signMessage.mock.calls[0][0].messages[0].message).toBe(message);
      const payload = result.history.signingContext.signedPayload ?? '';
      expect(payload).not.toContain('"5"');
      expect(payload).not.toContain('metadata');
      expect(JSON.parse(payload)).toMatchObject({ message: { amount: '7' } });
    },
  );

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
    EMessageTypesEth.TYPED_DATA_V3,
    EMessageTypesEth.TYPED_DATA_V4,
  ])('recorded domain scope for %s', (method) => {
    const keyringMap = {
      hd: KeyringHd,
      imported: KeyringImported,
      hwTrezor: KeyringHardwareTrezor,
      hw: KeyringHardware,
      hwLedger: KeyringHardwareLedger,
      hwKeystone: KeyringHardwareKeystone,
      qr: KeyringQr,
      external: KeyringExternal,
    };

    it('retains domain scope for an object when cleanup encounters a null struct', async () => {
      const { service, signMessage } = createHarness();
      const vault = await vaultFactory.getVault({ networkId, accountId });
      Object.assign(vault, {
        keyringMap,
        keyring: Object.assign(Object.create(KeyringHd.prototype) as object, {
          signMessage,
        }),
      });
      const message = {
        primaryType: 'EIP712Domain',
        types: { EIP712Domain: [{ name: 'proof', type: 'Proof' }], Proof: [] },
        domain: { proof: {} },
        message: { proof: null },
      };
      const result = await service.signMessageWithHistory({
        accountId,
        networkId,
        unsignedMessage: {
          type: method,
          message: message as unknown as string,
          payload: [address, message],
        },
      });
      expect(result.history.signingContext).toEqual({
        method,
        typedDataScope: 'domain_only',
      });
      expect(JSON.parse(result.history.message)).toEqual(message);
    });

    it.each([
      ['HD', KeyringHd, accountId, true],
      ['imported', KeyringImported, 'imported--0', true],
      ['Trezor', KeyringHardwareTrezor, 'hw-1--0', true],
      ['OneKey', KeyringHardware, 'hw-1--0', false],
      ['Ledger', KeyringHardwareLedger, 'hw-1--0', false],
      ['Keystone', KeyringHardwareKeystone, 'hw-1--0', true],
      ['QR', KeyringQr, 'qr-1--0', false],
      ['external', KeyringExternal, 'external--0', false],
      ['unknown', Object, 'hw-1--0', false],
      ['unknown with an HD account ID', Object, accountId, false],
    ] as const)(
      'uses the actual %s signing implementation',
      async (_name, Keyring, signerAccountId, domainOnly) => {
        const { service, signMessage } = createHarness();
        const vault = await vaultFactory.getVault({
          networkId,
          accountId: signerAccountId,
        });
        Object.assign(vault, {
          keyringMap,
          keyring: Object.assign(Object.create(Keyring.prototype) as object, {
            signMessage,
          }),
        });
        const message = JSON.stringify({
          primaryType: 'EIP712Domain',
          types: { EIP712Domain: [{ name: 'name', type: 'string' }] },
          domain: { name: 'Signed domain' },
          message: { name: 'Other message' },
        });
        const result = await service.signMessageWithHistory({
          accountId: signerAccountId,
          networkId,
          unsignedMessage: {
            type: method,
            message,
            payload: [address, message],
          },
        });
        expect(result.signature).toBe('synthetic-test-result');
        expect(result.history.message).toBe(message);
        expect(result.history.signingContext.typedDataScope).toBe(
          domainOnly ? 'domain_only' : undefined,
        );
        expect(signMessage).toHaveBeenCalledTimes(1);
      },
    );
  });

  describe.each([
    ['HD', CoreChainHd, accountId],
    ['imported', CoreChainImported, 'imported--0'],
  ] as const)('%s software signer', (_name, Core, signerAccountId) => {
    it.each(['string', 'object'])(
      'confirms and signs an alias retained by successful cleanup (%s)',
      async (encoding) => {
        const { service, signMessage } = createHarness();
        const signDigest = useSoftwareSigner(signMessage, new Core());
        const data = {
          types: {
            EIP712Domain: [],
            Claim: [
              { name: 'value1', type: 'uint256' },
              { name: 'value', type: 'uint256' },
            ],
          },
          primaryType: 'Claim',
          domain: {},
          message: { value1: '9', extra: 'drop' },
        };
        const message = encoding === 'object' ? data : JSON.stringify(data);
        const request = {
          accountId: signerAccountId,
          networkId,
          unsignedMessage: {
            type,
            message: message as string,
            payload: [address, message],
          },
        };
        const effective = prepareEvmSoftwareMessageForConfirmation(request);
        const expected = { ...data, message: { value1: '9', value: '9' } };
        expect(JSON.parse(effective.message)).toEqual(expected);
        expect(effective.payload).toEqual([address, effective.message]);
        const mismatch = {
          ...request.unsignedMessage,
          payload: [address, { ...data, message: { value1: '10' } }],
        };
        expect(
          prepareEvmSoftwareMessageForConfirmation({
            ...request,
            unsignedMessage: mismatch,
          }),
        ).toBe(mismatch);
        const bridged = JSON.parse(JSON.stringify(request)) as typeof request;
        const result = await service.signMessageWithHistory({
          ...bridged,
          confirmedMessage: effective.message,
        });
        expect(signDigest).toHaveBeenCalledWith(
          Buffer.from(
            hashMessage({ messageType: type, message: expected }).slice(2),
            'hex',
          ),
        );
        expect(result.history.signingContext.signedPayload).toBe(
          effective.message,
        );
      },
    );

    it('hashes the alias prepared and validated before confirmation', async () => {
      const { service, signMessage } = createHarness();
      const signDigest = useSoftwareSigner(signMessage, new Core());
      const message = typedSource('{"value1":"5","exact":"7","proof":null}');
      const unsignedMessage = { type, message, payload: [address, message] };
      const request = {
        accountId: signerAccountId,
        networkId,
        unsignedMessage,
      };
      const effective = prepareEvmSoftwareMessageForConfirmation(request);
      expect(effective).not.toBe(unsignedMessage);
      expect(effective.message).toContain('"value":"5"');
      await expect(
        validateTypedSignMessageDataV3V4(
          { type, message: effective.message, payload: effective.payload },
          '1',
        ),
      ).resolves.toBeUndefined();
      const confirmedRequest = {
        ...request,
        confirmedMessage: effective.message,
      };
      const result = await service.signMessageWithHistory(
        JSON.parse(JSON.stringify(confirmedRequest)) as typeof confirmedRequest,
      );
      expect(signDigest).toHaveBeenCalledWith(
        Buffer.from(
          hashMessage({
            messageType: type,
            message: typedSource(
              '{"value1":"5","value":"5","exact":"7","proof":null}',
            ),
          }).slice(2),
          'hex',
        ),
      );
      expect(signMessage.mock.calls[0][0].messages[0].message).toBe(
        effective.message,
      );
      expect(result.history).toEqual({
        message,
        signingContext: { method: type, signedPayload: effective.message },
      });
      expect(unsignedMessage.payload).toEqual([address, message]);
    });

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

  it.each([
    EMessageTypesEth.TYPED_DATA_V3,
    EMessageTypesEth.TYPED_DATA_V4,
  ] as const)(
    'records the normalized payload passed to the software signer for %s',
    async (method) => {
      const { service, signMessage } = createHarness();
      const signDigest = useSoftwareSigner(signMessage, new CoreChainHd());
      const message = typedSource(
        '{"value":1.00000000000000001,"exact":"9007199254740993","proof":{},"spoof":"ignored"}',
      );
      const expected = {
        ...typedMessage,
        message: { value: 1, exact: '9007199254740993', proof: {} },
      };
      const signedPayload = stableStringify(expected);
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
          hashMessage({ messageType: method, message: expected }).slice(2),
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

  it('rejects a different confirmed payload before prompting for credentials', async () => {
    const { service, prompt } = createHarness();
    const message = typedSource('{"value1":"5","exact":"7","proof":null}');
    await expect(
      service.signMessageWithHistory({
        accountId,
        networkId,
        unsignedMessage: { type, message, payload: [address, message] },
        confirmedMessage: message.replace('"5"', '"6"'),
      }),
    ).rejects.toThrow('Confirmed signing message does not match the request');
    expect(prompt).not.toHaveBeenCalled();
  });

  it.each([
    [
      'normal cleanup',
      type,
      accountId,
      typedSource('{"value1":"5","proof":{}}'),
    ],
    ['no alias', type, accountId, typedSource('{"proof":null}')],
    [
      'explicit value',
      type,
      accountId,
      typedSource('{"value":"7","value1":"5","proof":null}'),
    ],
    [
      'undeclared value',
      type,
      accountId,
      typedSource('{"value1":"5","proof":null}').replace(
        '"name":"value"',
        '"name":"other"',
      ),
    ],
    [
      'domain only',
      type,
      accountId,
      typedSource('{"value1":"5","proof":null}').replace(
        '"primaryType":"Claim"',
        '"primaryType":"EIP712Domain"',
      ),
    ],
    [
      'personal sign',
      EMessageTypesEth.PERSONAL_SIGN,
      accountId,
      typedSource('{"value1":"5","proof":null}'),
    ],
    [
      'external',
      type,
      'external--0',
      typedSource('{"value1":"5","proof":null}'),
    ],
    ['hardware', type, 'hw-1--0', typedSource('{"value1":"5","proof":null}')],
  ] as const)(
    'retains the original request for %s',
    (_label, method, signer, message) => {
      const unsignedMessage = {
        type: method,
        message,
        payload: [address, message],
      };
      expect(
        prepareEvmSoftwareMessageForConfirmation({
          unsignedMessage,
          accountId: signer,
          networkId,
        }),
      ).toBe(unsignedMessage);
    },
  );

  it('retains V3 rejection of a null custom struct even with a confirmed alias', async () => {
    const { service, signMessage } = createHarness();
    const signDigest = useSoftwareSigner(signMessage, new CoreChainHd());
    const message = typedSource('{"value1":"5","exact":"7","proof":null}');
    // V3 cannot encode a null struct with declared members.
    const source = message.replace(
      '"Proof":[]',
      '"Proof":[{"name":"id","type":"uint256"}]',
    );
    const unsignedMessage = {
      type: EMessageTypesEth.TYPED_DATA_V3,
      message: source,
      payload: [address, source],
    };
    const request = { accountId, networkId, unsignedMessage };
    const prepared = prepareEvmSoftwareMessageForConfirmation(request);
    expect(prepared.message).toContain('"value":"5"');
    await expect(
      service.signMessageWithHistory({
        ...request,
        confirmedMessage: prepared.message,
      }),
    ).rejects.toThrow();
    expect(signDigest).not.toHaveBeenCalled();
  });

  describe.each(['direct', 'WalletConnect'] as const)(
    '%s external signer',
    (transport) => {
      const { failToSerializeExternalSignedPayload: warn } = jest.requireMock<{
        failToSerializeExternalSignedPayload: jest.Mock;
      }>('@onekeyhq/shared/src/logger/logger');
      const wcChain = 'eip155:1';
      const account: IDBExternalAccount = {
        id: 'external--0',
        name: 'External test account',
        type: EDBAccountType.VARIANT,
        path: '',
        coinType: '60',
        impl: 'evm',
        pub: '',
        address,
        addresses: { [networkId]: address },
        connectionInfoRaw: undefined,
        connectedAddresses: { [networkId]: address },
        selectedAddress: {},
      };

      beforeEach(() => {
        warn.mockClear();
      });

      function connectExternal(
        signMessage: ReturnType<typeof createHarness>['signMessage'],
      ) {
        const controller = Object.create(
          ExternalControllerEvm.prototype,
        ) as ExternalControllerEvm;
        const request = jest.fn(async (_call: unknown) => 'external-signature');
        const connector = Object.create(
          ExternalConnectorWalletConnect.prototype,
          { getProvider: { value: async () => ({ request }) } },
        ) as ExternalConnectorWalletConnect;
        Object.assign(controller, { getWcChain: async () => wcChain });
        signMessage.mockImplementation((params) => {
          const signingRequest = { params, networkId, account, connector };
          return transport === 'direct'
            ? controller.signMessage(signingRequest)
            : controller.signMessageByWalletConnect(signingRequest);
        });
        return request;
      }

      it.each([
        [EMessageTypesEth.TYPED_DATA_V3, 'eth_signTypedData_v3', '{}', false],
        [EMessageTypesEth.TYPED_DATA_V4, 'eth_signTypedData_v4', 'null', true],
      ] as const)(
        'captures the exact forwarded %s string',
        async (method, rpcMethod, proof, reverse) => {
          const { service, signMessage } = createHarness();
          const request = connectExternal(signMessage);
          const signedPayload = typedSource(
            `{"value":9007199254740993,"exact":"7","proof":${proof},"extra":1}`,
          );
          const message = signedPayload.replace(
            '9007199254740993',
            '9007199254740992',
          );
          const payload = reverse
            ? [signedPayload, address, 'metadata']
            : [address, signedPayload, 'metadata'];
          const expectedCall = { method: rpcMethod, params: [...payload] };
          const signing = service.signMessageWithHistory({
            accountId: 'external--0',
            networkId,
            unsignedMessage: { type: method, message, payload },
          });
          payload[reverse ? 0 : 1] = 'changed while signing';
          const result = await signing;
          expect(request).toHaveBeenCalledWith(
            transport === 'direct'
              ? expectedCall
              : {
                  args: expectedCall,
                  wcChain,
                  account,
                },
          );
          expect(result.history).toEqual({
            message,
            signingContext: { method, signedPayload },
          });
          expect(warn).not.toHaveBeenCalled();
        },
      );

      it.each([
        [
          EMessageTypesEth.TYPED_DATA_V4,
          { ...typedMessage, message: { value: '9', proof: {} } },
        ],
        [
          EMessageTypesEth.TYPED_DATA_V1,
          [{ name: 'Message', type: 'string', value: 'hello' }],
        ],
        [EMessageTypesEth.PERSONAL_SIGN, '0x68656c6c6f'],
        [EMessageTypesEth.ETH_SIGN, '0xabcdef'],
      ] as const)(
        'uses only the %s data argument for history',
        async (method, data) => {
          const { service, signMessage } = createHarness();
          connectExternal(signMessage);
          const message = typedSource('{"value":"7","proof":{}}');
          const payload =
            method === EMessageTypesEth.TYPED_DATA_V1 ||
            method === EMessageTypesEth.PERSONAL_SIGN
              ? [data, address, 'metadata']
              : [address, data, 'metadata'];
          const before = JSON.stringify(payload);
          const result = await service.signMessageWithHistory({
            accountId: 'external--0',
            networkId,
            unsignedMessage: { type: method, message, payload },
          });
          expect(result.history).toEqual({
            message,
            signingContext: {
              method,
              signedPayload:
                typeof data === 'string' ? data : JSON.stringify(data),
            },
          });
          expect(JSON.stringify(payload)).toBe(before);
          expect(warn).not.toHaveBeenCalled();
        },
      );

      it.each(['BigInt', 'circular reference'] as const)(
        'warns once and keeps the original history when the forwarded data contains a %s',
        async (invalidValue) => {
          const { service, signMessage } = createHarness();
          const request = connectExternal(signMessage);
          const data: Record<string, unknown> = { ...typedMessage };
          data.message =
            invalidValue === 'BigInt' ? { value: BigInt(9) } : { proof: data };
          const message = typedSource('{"value":"7","proof":{}}');
          const result = await service.signMessageWithHistory({
            accountId: account.id,
            networkId,
            unsignedMessage: { type, message, payload: [address, data] },
          });

          expect(request).toHaveBeenCalledTimes(1);
          expect(result).toEqual({
            signature: 'external-signature',
            history: { message, signingContext: { method: type } },
          });
          expect(warn.mock.calls).toEqual([[]]);
        },
      );

      it('returns no history after the forwarded signature fails', async () => {
        const { service, signMessage } = createHarness();
        const request = connectExternal(signMessage);
        request.mockRejectedValueOnce(new Error('external signer rejected'));
        const message = typedSource('{"value":9007199254740993,"proof":{}}');
        await expect(
          service.signMessageWithHistory({
            accountId: 'external--0',
            networkId,
            unsignedMessage: { type, message, payload: [address, message] },
          }),
        ).rejects.toThrow('external signer rejected');
        expect(request).toHaveBeenCalledTimes(1);
        expect(warn).not.toHaveBeenCalled();
      });

      it('keeps identical raw and forwarded data without a second payload', async () => {
        const { service, signMessage } = createHarness();
        connectExternal(signMessage);
        const message = typedSource('{"value":9007199254740993,"proof":{}}');
        const result = await service.signMessageWithHistory({
          accountId: 'external--0',
          networkId,
          unsignedMessage: { type, message, payload: [address, message] },
        });
        expect(result.history).toEqual({
          message,
          signingContext: { method: type },
        });
        expect(warn).not.toHaveBeenCalled();
      });
    },
  );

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

  it.each([
    EMessageTypesEth.TYPED_DATA_V3,
    EMessageTypesEth.TYPED_DATA_V4,
  ] as const)(
    'snapshots the nested local %s request before waiting for the vault',
    async (method) => {
      const { service, signMessage } = createHarness();
      const data = {
        ...typedMessage,
        types: {
          ...typedMessage.types,
          Claim: [{ name: 'value', type: 'uint256' }],
        },
        domain: { name: 'Reviewed' },
        message: { value: '7' },
      };
      const original = JSON.stringify(data);
      const unsignedMessage = {
        type: method as EMessageTypesEth,
        message: data as unknown as string,
        payload: [address, data],
      };
      const pending = service.signMessageWithHistory({
        accountId,
        networkId,
        unsignedMessage,
      });
      data.message.value = '99';
      data.domain.name = 'Changed';
      data.types.Claim[0].type = 'string';
      unsignedMessage.type = EMessageTypesEth.PERSONAL_SIGN;
      const result = await pending;
      const signed = signMessage.mock.calls[0][0].messages[0];
      expect(signed.type).toBe(method);
      expect(JSON.parse(signed.message)).toEqual(JSON.parse(original));
      expect(signed.payload).toEqual([address, JSON.parse(original)]);
      expect(result.history).toEqual({
        message: original,
        signingContext: { method, signedPayload: signed.message },
      });
    },
  );

  it('snapshots nested typed data for the signing entry point without history', async () => {
    const { service, signMessage } = createHarness();
    const data = { ...typedMessage, message: { value: '7', proof: {} } };
    const pending = service.signMessage({
      accountId,
      networkId,
      unsignedMessage: {
        type,
        message: data as unknown as string,
        payload: [address, data],
      },
    });
    data.message.value = '99';
    await pending;
    const signed = signMessage.mock.calls[0][0].messages[0];
    expect(JSON.parse(signed.message)).toMatchObject({
      message: { value: '7' },
    });
    expect(signed.payload).toMatchObject([
      address,
      { message: { value: '7' } },
    ]);
  });

  it('captures the hardware payload without mutating the original object', async () => {
    const { service, signMessage } = createHarness();
    const original = {
      ...typedMessage,
      message: { value1: '5', value: '7', exact: '9007199254740993' },
    };
    const message = JSON.stringify(original);
    const signedPayload = stableStringify({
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
