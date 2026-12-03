/*
yarn jest packages/kit-bg/src/services/ServiceSend.devSignOnlyRequired.test.ts

Covers the background side of the developer setting that lets the tx confirm
page skip its insufficient balance check (OK-68314): a request sent under
that override is signed only while nothing would reach the network. Params
are JSON round-tripped like the split runtimes.
*/
import type { ISignedTxPro, IUnsignedTxPro } from '@onekeyhq/core/src/types';
import type { IDecodedTx, ISendTxBaseParams } from '@onekeyhq/shared/types/tx';

import { vaultFactory } from '../vaults/factory';

import ServiceSend from './ServiceSend';

import type { IBatchSignTransactionParamsBase } from '../vaults/types';

jest.mock('p-limit', () => ({
  __esModule: true,
  default: () => (fn: () => unknown) => fn(),
}));

jest.mock('p-retry', () => ({
  __esModule: true,
  default: (fn: () => Promise<unknown>) => fn(),
}));

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => () => undefined,
  backgroundMethod: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) =>
    d,
  toastIfError: () => (_t: unknown, _k: unknown, d: PropertyDescriptor) => d,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

jest.mock('../vaults/factory', () => ({
  vaultFactory: { getVault: jest.fn() },
}));

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: {
    intl: { formatMessage: ({ id }: { id: string }) => id },
    onLocaleChange: () => undefined,
  },
}));

type IBatchParams = ISendTxBaseParams & IBatchSignTransactionParamsBase;

const networkId = 'evm--1';
const signOnlyDevSetting = {
  enabled: true,
  settings: { alwaysSignOnlySendTx: true },
};

function makeUnsignedTx(uuid: string): IUnsignedTxPro {
  return {
    uuid,
    encodedTx: { to: `0x${uuid}` },
    transfersInfo: [{ from: '0xfrom', to: `0x${uuid}`, amount: '1' }],
  } as unknown as IUnsignedTxPro;
}

function makeSignedTx(unsignedTx: IUnsignedTxPro): ISignedTxPro {
  return {
    encodedTx: unsignedTx.encodedTx,
    rawTx: `raw-${unsignedTx.uuid ?? ''}`,
    txid: `txid-${unsignedTx.uuid ?? ''}`,
  };
}

function makeService(devSetting: {
  enabled: boolean;
  settings: { alwaysSignOnlySendTx?: boolean };
}) {
  (vaultFactory.getVault as unknown as jest.Mock).mockResolvedValue({
    refreshUnsignedTxBeforeBatchSign: jest.fn((tx: IUnsignedTxPro) =>
      Promise.resolve(tx),
    ),
  });
  const backgroundApi = {
    simpleDb: {
      broadcastRecords: {
        getRecord: jest.fn().mockResolvedValue(undefined),
        updateRecord: jest.fn().mockResolvedValue(undefined),
      },
    },
    serviceSignature: {
      addItemFromSendProcess: jest.fn().mockResolvedValue(undefined),
    },
    serviceHistory: {
      saveSendConfirmHistoryTxs: jest.fn().mockResolvedValue(undefined),
    },
    serviceDevSetting: {
      getDevSetting: jest.fn().mockResolvedValue(devSetting),
    },
  };
  const Ctor = ServiceSend as unknown as new (args: {
    backgroundApi: unknown;
  }) => ServiceSend;
  const service = new Ctor({ backgroundApi });
  const signAndSend = jest
    .spyOn(service, 'signAndSendTransaction')
    .mockImplementation(async ({ unsignedTx }) => makeSignedTx(unsignedTx));
  jest
    .spyOn(service, 'buildDecodedTx')
    .mockResolvedValue({ actions: [] } as unknown as IDecodedTx);
  return { service, signAndSend };
}

function sendFromUi(
  service: ServiceSend,
  params: Pick<IBatchParams, 'accountId' | 'devSignOnlyRequired'>,
) {
  const batchParams: IBatchParams = {
    networkId,
    unsignedTxs: [makeUnsignedTx('tx-1')],
    signOnly: false,
    transferPayload: undefined,
    ...params,
  };
  return service.batchSignAndSendTransaction(
    JSON.parse(JSON.stringify(batchParams)) as IBatchParams,
  );
}

describe('ServiceSend.batchSignAndSendTransaction devSignOnlyRequired', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('signs while developer sign-only holds in the background', async () => {
    const { service, signAndSend } = makeService(signOnlyDevSetting);

    await sendFromUi(service, {
      accountId: 'hd-1--0',
      devSignOnlyRequired: true,
    });

    expect(signAndSend).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['the sign-only setting is off', { enabled: true, settings: {} }],
    [
      'developer mode is off',
      { enabled: false, settings: { alwaysSignOnlySendTx: true } },
    ],
  ])('refuses before signing when %s', async (_name, devSetting) => {
    const { service, signAndSend } = makeService(devSetting);

    await expect(
      sendFromUi(service, { accountId: 'hd-1--0', devSignOnlyRequired: true }),
    ).rejects.toThrow('this transaction would be sent');

    expect(signAndSend).not.toHaveBeenCalled();
  });

  test('refuses an external account, whose wallet sends on signing', async () => {
    const { service, signAndSend } = makeService(signOnlyDevSetting);

    await expect(
      sendFromUi(service, {
        accountId: 'external--60--wallet-1',
        devSignOnlyRequired: true,
      }),
    ).rejects.toThrow('this transaction would be sent');

    expect(signAndSend).not.toHaveBeenCalled();
  });

  test('leaves a request without the override alone', async () => {
    const { service, signAndSend } = makeService({
      enabled: false,
      settings: {},
    });

    await sendFromUi(service, { accountId: 'external--60--wallet-1' });

    expect(signAndSend).toHaveBeenCalledTimes(1);
  });
});
