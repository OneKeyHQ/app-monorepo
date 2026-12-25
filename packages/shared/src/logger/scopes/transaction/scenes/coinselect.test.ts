import type { IEncodedTxAda } from '@onekeyhq/core/src/chains/ada/types';

import { CoinSelectScene } from './coinselect';

describe('CoinSelectScene', () => {
  const params = {
    utxos: [
      {
        txid: 'TX-ID',
        vout: 0,
        amount: '1000',
        confirmations: 1,
        own: true,
        coinbase: false,
        address: 'TX-ADDRESS',
      },
    ],
    outputs: [
      { type: 'payment' as const, address: 'TX-ADDRESS', amount: '900' },
      { type: 'opreturn' as const, dataHex: 'TX-DATA' },
    ],
    feeRate: 3,
    network: { bech32: 'bc' },
    changeAddress: { address: 'TX-ADDRESS', path: 'TX-PATH' },
    txType: 'p2wpkh' as const,
    dustThreshold: 546,
  };

  it.each([
    ['NOT-ENOUGH-FUNDS', new Error('NOT-ENOUGH-FUNDS')],
    ['TypeError', new TypeError('TX-ADDRESS1 has no matching Script')],
  ])('describes a failed selection by its numbers, %s', (reason, error) => {
    expect(new CoinSelectScene().coinSelectFailed(params, error)).toEqual([
      {
        utxos: 1,
        outputs: 2,
        feeRate: 3,
        network: { bech32: 'bc' },
        txType: 'p2wpkh',
        dustThreshold: 546,
        error: reason,
      },
    ]);
  });

  it('describes a Cardano transaction by its numbers', () => {
    const encodedTx = {
      inputs: [{ address: 'TX-ADDRESS' }],
      outputs: [{ address: 'TX-ADDRESS' }, { address: 'TX-ADDRESS' }],
      fee: '170000',
      transferInfo: { from: 'TX-ADDRESS', to: 'TX-ADDRESS', amount: '1' },
      tx: { body: 'TX-DATA', hash: 'TX-ID', size: 0, rawTxHex: '84a4' },
      changeAddress: { address: 'TX-ADDRESS' },
      signOnly: true,
    } as unknown as IEncodedTxAda;
    expect(new CoinSelectScene().adaEncodedTx(encodedTx)).toEqual([
      { inputs: 1, outputs: 2, size: 4, signOnly: true },
    ]);
  });
});
