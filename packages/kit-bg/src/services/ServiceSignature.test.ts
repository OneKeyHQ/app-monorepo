import 'fake-indexeddb/auto';

import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import type { ISignedMessageContext } from '@onekeyhq/shared/types/signatureRecord';

import { LocalDbIndexed } from '../dbs/local/indexed/LocalDbIndexed';
import localDb from '../dbs/local/localDb';
import { ELocalDBStoreNames } from '../dbs/local/localDBStoreNames';
import { RealmSchemaSignMessage } from '../dbs/local/realm/schemas/RealmSchemaSignMessage';

import ServiceSignature from './ServiceSignature';

jest.mock('../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    addSignedMessage: jest.fn(),
    getAllRecords: jest.fn(),
    getRecordsByIds: jest.fn(),
    getRecordsCount: jest.fn(),
    removeAllSignedTransaction: jest.fn(),
    removeAllSignedMessage: jest.fn(),
    removeAllConnectedSite: jest.fn(),
  },
}));

jest.mock('../dbs/local/realm/base/RealmObjectBase', () => ({
  RealmObjectBase: class {},
}));

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod: () => () => undefined,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: Object,
}));

describe('signature history storage', () => {
  const networkId = 'evm--1';
  const address = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const db = new LocalDbIndexed();
  db.setBackgroundApi({
    servicePrimeCloudSync: { timeNow: async () => 1_700_000_000_000 },
  } as never);
  const service = Object.create(ServiceSignature.prototype) as ServiceSignature;
  const networkLookup = jest.fn();
  Object.defineProperty(service, 'backgroundApi', {
    value: {
      serviceNetwork: {
        getNetwork: async () => {
          networkLookup();
          return { id: networkId, impl: 'evm' };
        },
        getVaultSettings: async () => ({}),
      },
      serviceDiscovery: {
        buildWebsiteIconUrl: async (url: string) => url,
      },
      serviceAccount: { getAccountAddressForApi: async () => address },
    },
  });

  it.each([
    'getSignedMessages',
    'getSignedTransactions',
    'getConnectedSites',
  ] as const)(
    'filters and orders before paging and enriching %s',
    async (method) => {
      const records = Array.from({ length: 23 }, (_, index) => {
        const chain = index === 22 ? 'evm--2' : networkId;
        const owner = index === 21 ? '0xffff' : '0xabCd';
        return {
          id: String(index),
          createdAt: index,
          networkId: chain,
          address: owner,
          networkIds: [chain],
          addresses: [owner],
          contentType: 'text',
          message: 'test',
          url: 'https://example.test',
          dataStringify: '{}',
        };
      });
      const scan = jest
        .spyOn(localDb, 'getAllRecords')
        .mockResolvedValue({ records } as never);
      const lookup = jest
        .spyOn(localDb, 'getRecordsByIds')
        .mockImplementation(
          async ({ ids }) =>
            ({ records: ids.map((id) => records[Number(id)]) }) as never,
        );
      jest
        .spyOn(localDb, 'getRecordsCount')
        .mockResolvedValue({ count: records.length });
      const filter = { networkId, address: 'BC' };
      const pages = await Promise.all(
        [0, 10, 20, 21].map((offset) =>
          service[method]({ ...filter, limit: 10, offset }),
        ),
      );
      expect(pages.map((page) => page.length)).toEqual([10, 10, 1, 0]);
      expect(
        pages.flatMap((page) => page.map((item) => item.createdAt)),
      ).toEqual(Array.from({ length: 21 }, (_, i) => 20 - i));
      expect(networkLookup).toHaveBeenCalledTimes(21);
      expect(scan).toHaveBeenCalledTimes(1);
      expect(lookup.mock.calls.every(([{ ids }]) => ids.length <= 10)).toBe(
        true,
      );

      expect(await service[method](filter)).toHaveLength(21);
    },
  );

  it('invalidates cached match IDs after add, filter changes and clearing', async () => {
    const record = {
      id: '1',
      createdAt: 1,
      networkId,
      address,
      contentType: 'text' as const,
      message: 'test',
      title: 'app',
    };
    const scan = jest
      .spyOn(localDb, 'getAllRecords')
      .mockResolvedValue({ records: [record] } as never);
    jest
      .spyOn(localDb, 'getRecordsByIds')
      .mockResolvedValue({ records: [record] } as never);
    jest.spyOn(localDb, 'getRecordsCount').mockResolvedValue({ count: 1 });
    const query = { networkId, address, limit: 1 };
    await service.getSignedMessages(query);
    await service.getSignedMessages({ ...query, offset: 1 });
    expect(scan).toHaveBeenCalledTimes(1);
    await service.addSignedMessage(record);
    await service.getSignedMessages({ ...query, offset: 1 });
    expect(scan).toHaveBeenCalledTimes(2);
    await service.getSignedMessages({ ...query, address: '0xbb', offset: 1 });
    expect(scan).toHaveBeenCalledTimes(3);
    await service.deleteAllSignatureRecords();
    await service.getSignedMessages({ ...query, address: '0xbb', offset: 1 });
    expect(scan).toHaveBeenCalledTimes(4);
  });

  it('continues after the last matching ID when another write refreshes the index', async () => {
    const record = {
      networkId,
      address,
      contentType: 'text' as const,
      message: 'test',
      title: 'app',
    };
    const records = Array.from({ length: 12 }, (_, i) => ({
      ...record,
      id: String(i),
      createdAt: i,
    }));
    jest
      .spyOn(localDb, 'getAllRecords')
      .mockImplementation(async () => ({ records }) as never);
    jest
      .spyOn(localDb, 'getRecordsByIds')
      .mockImplementation(
        async ({ ids }) =>
          ({ records: ids.map((id) => records[Number(id)]) }) as never,
      );
    jest
      .spyOn(localDb, 'getRecordsCount')
      .mockImplementation(async () => ({ count: records.length }));
    const query = { networkId, address, limit: 10 };
    const first = await service.getSignedMessages(query);
    expect(first.at(-1)?.createdAt).toBe(2);
    records.push({ ...record, id: '12', createdAt: 12 });
    await service.addSignedMessage(record);
    const next = await service.getSignedMessages({
      ...query,
      afterId: '2',
      offset: 10,
    });
    expect(next.map((item) => item.createdAt)).toEqual([1, 0]);
    expect(
      await service.getSignedMessages({
        ...query,
        afterId: 'deleted',
        offset: 10,
      }),
    ).toEqual([]);
  });

  const decodeLogger = () =>
    jest
      .spyOn(
        defaultLogger.signatureRecord.normal,
        'failToDecodeSignedMessageContext',
      )
      .mockReturnValue([]);

  beforeEach(() => {
    jest.replaceProperty(appGlobals, '$backgroundApiProxy', {
      serviceKeylessCloudSync: {
        hydrateKeylessSyncCredentialFromStorageIfNeeded: async () => undefined,
      },
    } as unknown as typeof appGlobals.$backgroundApiProxy);
  });

  afterEach(async () => {
    await db.removeAllSignedMessage();
    jest.restoreAllMocks();
    jest.resetAllMocks();
  });

  it('keeps signed messages and write errors out of diagnostics', async () => {
    const log = jest
      .spyOn(defaultLogger.signatureRecord.normal, 'failToCreateSignedMessage')
      .mockReturnValue([]);
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    jest
      .spyOn(localDb, 'addSignedMessage')
      .mockRejectedValueOnce(new Error('Failed to store the private request'));

    await service.addSignedMessage({
      networkId,
      address,
      title: 'Test dApp',
      contentType: 'json',
      message: '{"primaryType":"EIP712Domain"}',
      signingContext: {
        method: EMessageTypesEth.TYPED_DATA_V4,
        typedDataScope: 'domain_only',
      },
    });

    expect(log.mock.calls).toEqual([[]]);
    expect(consoleError).not.toHaveBeenCalled();
  });

  const messageWithNullProof =
    ' { "message": { "value": 1.00000000000000001, "exact": "9007199254740993", "proof": null } }\n';

  it.each([
    ['legacy', undefined],
    ['personal', { method: EMessageTypesEth.PERSONAL_SIGN }],
    ['typed V3', { method: EMessageTypesEth.TYPED_DATA_V3 }],
    ['typed V4', { method: EMessageTypesEth.TYPED_DATA_V4 }],
    [
      'domain-only V3 without a separate effective payload',
      { method: EMessageTypesEth.TYPED_DATA_V3, typedDataScope: 'domain_only' },
      '{"primaryType":"EIP712Domain","domain":{"name":"Domain"},"message":{"name":"Other"}}',
    ],
    [
      'domain-only V4 with a separate effective payload',
      {
        method: EMessageTypesEth.TYPED_DATA_V4,
        typedDataScope: 'domain_only',
        signedPayload:
          '{"primaryType":"EIP712Domain","domain":{"name":"Domain"},"message":{"name":"Other"}}',
      },
      'original request',
    ],
    [
      'V4 forwarded by an external wallet',
      {
        method: EMessageTypesEth.TYPED_DATA_V4,
        signedPayload: ' { "message": { "value": 9007199254740993 } }\n',
      },
      'original request',
    ],
    [
      'normalized V4',
      {
        method: EMessageTypesEth.TYPED_DATA_V4,
        signedPayload: '{"message":{"value":"5"}}',
      },
    ],
    [
      'V4 with numeric normalization after cleanup fallback',
      {
        method: EMessageTypesEth.TYPED_DATA_V4,
        signedPayload: messageWithNullProof.replace('1.00000000000000001', '1'),
      },
      messageWithNullProof,
    ],
  ] as const)(
    'restores %s records from IndexedDB and the Realm record mapping',
    async (
      _kind,
      signingContext,
      message: string = ' { "message": { "value1": "5", "amount": 12 } }\n',
    ) => {
      const log = decodeLogger();
      const payload = {
        message,
        signingContext,
        networkId,
        accountId: 'hd-1--0',
      };
      jest
        .spyOn(localDb, 'addSignedMessage')
        .mockImplementation(db.addSignedMessage.bind(db));
      const getAllRecords = jest
        .spyOn(localDb, 'getAllRecords')
        .mockImplementation(db.getAllRecords.bind(db));
      // Serialize the DTO at the boundary as the bridge does between JS heaps.
      const request = JSON.parse(JSON.stringify(payload)) as typeof payload;
      await service.addItemFromSignMessage(request);
      const { records } = await db.getAllRecords({
        name: ELocalDBStoreNames.SignedMessage,
      });
      expect(records).toHaveLength(1);
      expect(records[0].message).toBe(message);
      if (!signingContext) {
        expect(records[0].contentType).toBe('json');
      } else {
        expect(JSON.parse(records[0].contentType)).toEqual([
          'typedDataScope' in signingContext ? 3 : 2,
          'json',
          signingContext.method,
          'signedPayload' in signingContext
            ? signingContext.signedPayload
            : null,
          ...('typedDataScope' in signingContext
            ? [signingContext.typedDataScope]
            : []),
        ]);
      }

      const indexedRecords = await service.getSignedMessages();
      expect(indexedRecords).toHaveLength(1);
      expect(indexedRecords[0]).toMatchObject({ contentType: 'json', message });
      expect(indexedRecords[0].signingContext).toEqual(signingContext);

      const realmRecord = Object.assign(
        Object.create(
          RealmSchemaSignMessage.prototype,
        ) as RealmSchemaSignMessage,
        records[0],
      );
      expect(RealmSchemaSignMessage.schema.properties.contentType).toBe(
        'string',
      );
      expect(realmRecord.record).toEqual(records[0]);
      getAllRecords.mockResolvedValue({ records: [realmRecord.record] });
      expect(await service.getSignedMessages()).toEqual(indexedRecords);
      const bridged = JSON.parse(JSON.stringify(indexedRecords[0])) as {
        message: string;
        signingContext?: ISignedMessageContext;
      };
      expect(bridged.message).toBe(message);
      expect(bridged.signingContext).toEqual(signingContext);
      expect(log).not.toHaveBeenCalled();
    },
  );

  it.each([
    [EMessageTypesEth.TYPED_DATA_V4, 'unknown_scope'],
    [EMessageTypesEth.PERSONAL_SIGN, 'domain_only'],
    [EMessageTypesEth.TYPED_DATA_V3, { scope: 'domain_only' }],
    [EMessageTypesEth.TYPED_DATA_V3, undefined],
  ])(
    'ignores an invalid scope for %s without dropping the effective payload',
    async (method, marker) => {
      const log = decodeLogger();
      const message = 'original request';
      const signedPayload =
        '{"primaryType":"EIP712Domain","domain":{},"message":{"name":"Effective"}}';
      await db.addSignedMessage({
        networkId,
        address,
        message,
        contentType: JSON.stringify([3, 'json', method, signedPayload, marker]),
        title: 'example.test',
      });
      jest
        .spyOn(localDb, 'getAllRecords')
        .mockImplementation(db.getAllRecords.bind(db));
      const [record] = await service.getSignedMessages();
      expect(record).toMatchObject({ message, contentType: 'json' });
      expect(record.signingContext).toEqual({ method, signedPayload });
      expect(log.mock.calls).toEqual([['invalid_field_type']]);
    },
  );

  it.each([
    ['text', { contentType: 'text' }],
    ['json', { contentType: 'json' }],
    [
      '[1,"text","PERSONAL_SIGN",null]',
      {
        contentType: 'text',
        signingContext: { method: EMessageTypesEth.PERSONAL_SIGN },
      },
    ],
    ...[EMessageTypesEth.PERSONAL_SIGN, EMessageTypesEth.TYPED_DATA_V4].map(
      (method) => {
        const signedPayload = '{"message":{"value1":"5","value":"5"}}';
        return [
          JSON.stringify([1, 'json', method, signedPayload]),
          { contentType: 'json', signingContext: { method, signedPayload } },
        ] as const;
      },
    ),
  ] as const)(
    'decodes legacy content types and V1 contexts %# without warnings',
    async (contentType, expected) => {
      const log = decodeLogger();
      const message = ' { "message":{"value1":"5"} }\n';
      await db.addSignedMessage({
        networkId,
        address,
        message,
        contentType,
        title: 'example.test',
      });
      jest
        .spyOn(localDb, 'getAllRecords')
        .mockImplementation(db.getAllRecords.bind(db));
      const [record] = await service.getSignedMessages();
      expect(record).toMatchObject({ message, ...expected });
      expect(log).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['[2,"json","unclosed', 'invalid_json'],
    ['[999,"json","TYPED_DATA_V4"]', 'unsupported_version'],
    ['{"method":"TYPED_DATA_V4"}', 'invalid_structure'],
    ['[2,"json"]', 'invalid_structure'],
    ['[2,"json",42]', 'invalid_field_type'],
    [
      '[1,"json","TYPED_DATA_V4",{"payload":"untrusted"}]',
      'invalid_field_type',
    ],
  ] as const)(
    'keeps the original and logs a single redacted decode reason %#',
    async (contentType, reason) => {
      const log = decodeLogger();
      const message =
        '   {"message":{"payee":"0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}}\n';
      await db.addSignedMessage({
        networkId,
        address,
        message,
        contentType,
        title: 'example.test',
      });
      jest
        .spyOn(localDb, 'getAllRecords')
        .mockImplementation(db.getAllRecords.bind(db));

      const [record] = await service.getSignedMessages();
      expect(record).toMatchObject({ message, contentType: 'text' });
      expect(record.signingContext).toBeUndefined();
      expect(log.mock.calls).toEqual([[reason]]);
    },
  );
});
