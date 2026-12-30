import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ETransactionType } from '@onekeyhq/shared/types/signatureRecord';

import localDb from '../dbs/local/localDb';

import ServiceSignature from './ServiceSignature';

jest.mock('../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    addSignedMessage: jest.fn(),
    addSignedTransaction: jest.fn(),
    addConnectedSite: jest.fn(),
    getAllRecords: jest.fn(),
    getRecordsByIds: jest.fn(),
    getRecordsCount: jest.fn(),
    removeAllSignedTransaction: jest.fn(),
    removeAllSignedMessage: jest.fn(),
    removeAllConnectedSite: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod: () => () => undefined,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: Object,
}));

describe('signature history pagination', () => {
  const networkId = 'evm--1';
  const address = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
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

  it('logs the name of the error when a record cannot be saved', async () => {
    const error = new TypeError('RECORD-TEXT');
    jest.spyOn(localDb, 'addSignedMessage').mockRejectedValue(error);
    jest.spyOn(localDb, 'addSignedTransaction').mockRejectedValue(error);
    jest.spyOn(localDb, 'addConnectedSite').mockRejectedValue(error);
    jest.spyOn(console, 'error').mockImplementation();
    const { normal } = defaultLogger.signatureRecord;
    const logs = [
      jest.spyOn(normal, 'failToCreateSignedMessage'),
      jest.spyOn(normal, 'failToCreateSignedTransaction'),
      jest.spyOn(normal, 'failToAddConnectedSite'),
    ];
    const record = { networkId, address, title: 'site.example' };
    const url = 'https://site.example';

    await service.addSignedMessage({
      ...record,
      contentType: 'text',
      message: 'RECORD-TEXT',
    });
    await service.addSignedTransaction({
      ...record,
      hash: 'RECORD-HASH',
      data: { type: ETransactionType.CONTRACT_INTERACTION },
    });
    await (
      service as unknown as {
        _addConnectedSiteToDb: (...args: unknown[]) => Promise<void>;
      }
    )._addConnectedSiteToDb(url, [networkId], [address]);

    const { title } = record;
    expect(logs.map((log) => log.mock.results[0].value as unknown)).toEqual([
      [{ title, networkId, error: 'TypeError' }],
      [{ title, networkId, error: 'TypeError' }],
      [{ url, networkIds: [networkId], error: 'TypeError' }],
    ]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.resetAllMocks();
  });
});
