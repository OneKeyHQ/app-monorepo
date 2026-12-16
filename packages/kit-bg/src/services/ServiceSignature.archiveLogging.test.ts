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
  },
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBaseMock {},
}));

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _name: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

it('reports archive write failures with just the operation and error category', async () => {
  jest.useFakeTimers();
  const address = '0x1111111111111111111111111111111111111111';
  const networkId = 'evm--1';
  const content = 'fixture signing content';
  const url = 'https://fixture.invalid/private/path';
  const failure = new DOMException(
    `fixture private error with ${address} and ${url}`,
    'ConstraintError',
  );
  const log = defaultLogger.signatureRecord.normal;
  const message = jest.spyOn(log, 'failToCreateSignedMessage');
  const transaction = jest.spyOn(log, 'failToCreateSignedTransaction');
  const connection = jest.spyOn(log, 'failToAddConnectedSite');
  const consoleError = jest.spyOn(console, 'error');
  jest.spyOn(localDb, 'addSignedMessage').mockRejectedValueOnce(failure);
  jest.spyOn(localDb, 'addSignedTransaction').mockRejectedValueOnce(failure);
  jest.spyOn(localDb, 'addConnectedSite').mockRejectedValueOnce(failure);
  const service = new ServiceSignature({ backgroundApi: {} });
  const base = { address, networkId, title: 'fixture' };

  try {
    await service.addSignedMessage({
      ...base,
      contentType: 'text',
      message: content,
    });
    await service.addSignedTransaction({
      ...base,
      data: { type: ETransactionType.CONTRACT_INTERACTION },
      hash: 'fixture-private-hash',
    });
    await service.addConnectedSite({ url, items: [{ networkId, address }] });
    await jest.advanceTimersByTimeAsync(500);
    expect(message.mock.calls).toEqual([[{ category: 'unknown' }]]);
    expect(transaction.mock.calls).toEqual([[{ category: 'unknown' }]]);
    expect(connection.mock.calls).toEqual([[{ category: 'unknown' }]]);
    expect(consoleError).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
    jest.restoreAllMocks();
  }
});
