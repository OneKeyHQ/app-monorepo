/*
yarn jest packages/kit-bg/src/vaults/impls/stellar/Vault.networkPassphrase.test.ts

A Stellar signature is bound to a network only through the passphrase it is
hashed with, and every keyring reads that passphrase from the encoded tx. The
vault lets none through that names another network than its own.
*/
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from '@stellar/stellar-base';

import type { IEncodedTxStellar } from '@onekeyhq/core/src/chains/stellar/types';

import VaultStellar from './Vault';

// Importing the vault pulls in the localDb singleton, whose constructor opens
// IndexedDB at module load and crashes under jest's node environment.
jest.mock('../../../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

const xdr = new TransactionBuilder(
  new Account(Keypair.random().publicKey(), '1000'),
  { fee: '100', networkPassphrase: Networks.PUBLIC },
)
  .addOperation(
    Operation.payment({
      destination: Keypair.random().publicKey(),
      asset: Asset.native(),
      amount: '1',
    }),
  )
  .setTimeout(300)
  .build()
  .toXDR();

function vaultOn(networkId: string) {
  const vault = Object.create(VaultStellar.prototype) as VaultStellar;
  vault.networkId = networkId;
  return vault;
}
const build = (networkId: string, networkPassphrase: string) =>
  vaultOn(networkId).buildUnsignedTx({
    encodedTx: {
      xdr,
      networkPassphrase,
      isFromDapp: true,
    } as IEncodedTxStellar,
  });

describe('VaultStellar.buildUnsignedTx', () => {
  it.each([
    ['stellar--testnet', Networks.PUBLIC],
    ['stellar--mainnet', Networks.TESTNET],
    ['stellar--testnet', ''],
  ])(
    'refuses on %s a transaction hashed for %p',
    async (networkId, passphrase) => {
      await expect(build(networkId, passphrase)).rejects.toThrow(
        'network passphrase',
      );
    },
  );

  it.each([
    ['stellar--testnet', Networks.TESTNET],
    ['stellar--mainnet', Networks.PUBLIC],
  ])(
    'keeps on %s a transaction hashed for it',
    async (networkId, passphrase) => {
      const unsignedTx = await build(networkId, passphrase);
      expect(unsignedTx.encodedTx).toMatchObject({
        xdr,
        networkPassphrase: passphrase,
      });
    },
  );
});
