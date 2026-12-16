import 'fake-indexeddb/auto';

import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import type { ISignedMessageContext } from '@onekeyhq/shared/types/signatureRecord';

import { LocalDbIndexed } from '../dbs/local/indexed/LocalDbIndexed';
import localDb from '../dbs/local/localDb';
import { ELocalDBStoreNames } from '../dbs/local/localDBStoreNames';
import { RealmSchemaSignMessage } from '../dbs/local/realm/schemas/RealmSchemaSignMessage';

import ServiceSignature from './ServiceSignature';

jest.mock('../dbs/local/localDb', () => ({
  __esModule: true,
  default: { addSignedMessage: jest.fn(), getAllRecords: jest.fn() },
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
  Object.defineProperty(service, 'backgroundApi', {
    value: {
      serviceNetwork: {
        getNetwork: async () => ({ id: networkId, impl: 'evm' }),
      },
      serviceAccount: { getAccountAddressForApi: async () => address },
    },
  });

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

  it.each([
    ['legacy', undefined],
    ['personal', { method: EMessageTypesEth.PERSONAL_SIGN }],
    ['typed V3', { method: EMessageTypesEth.TYPED_DATA_V3 }],
    ['typed V4', { method: EMessageTypesEth.TYPED_DATA_V4 }],
    [
      'corrected V4',
      {
        method: EMessageTypesEth.TYPED_DATA_V4,
        spaceSwapSignedMessage: '{"message":{"value":"5"}}',
      },
    ],
  ] as const)(
    'restores %s records from IndexedDB and the Realm record mapping',
    async (_kind, signingContext) => {
      const message = ' { "message": { "value1": "5", "amount": 12 } }\n';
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
    },
  );
});
