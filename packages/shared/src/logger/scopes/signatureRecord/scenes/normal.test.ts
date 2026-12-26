import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETransactionType } from '@onekeyhq/shared/types/signatureRecord';

import { NormalScene } from './normal';

describe('signature record entries', () => {
  const record = {
    title: 'site.example',
    networkId: 'evm--1',
    address: 'RECORD-ADDRESS',
  };
  const error = new OneKeyLocalError('RECORD-TEXT cannot be saved');
  const label = 'OneKeyLocalError:-99999:onekey_error';

  it('names the site, the network and the error of a message', () => {
    expect(
      new NormalScene().failToCreateSignedMessage({
        params: { ...record, contentType: 'text', message: 'RECORD-TEXT' },
        error,
      }),
    ).toEqual([{ title: 'site.example', networkId: 'evm--1', error: label }]);
  });

  it('names the site, the network and the error of a transaction', () => {
    expect(
      new NormalScene().failToCreateSignedTransaction({
        params: {
          ...record,
          hash: 'RECORD-HASH',
          data: { type: ETransactionType.CONTRACT_INTERACTION },
        },
        error,
      }),
    ).toEqual([{ title: 'site.example', networkId: 'evm--1', error: label }]);
  });

  it('names the networks and the error of a connected site', () => {
    expect(
      new NormalScene().failToAddConnectedSite({
        params: {
          url: 'https://site.example',
          networkIds: ['evm--1'],
          addresses: ['RECORD-ADDRESS'],
        },
        error,
      }),
    ).toEqual([
      { url: 'https://site.example', networkIds: ['evm--1'], error: label },
    ]);
  });
});
