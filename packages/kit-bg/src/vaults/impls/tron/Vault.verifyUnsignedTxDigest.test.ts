/*
yarn jest packages/kit-bg/src/vaults/impls/tron/Vault.verifyUnsignedTxDigest.test.ts

A TRON signer signs `txID`, while the confirm page and every check built on
the decode read `raw_data`. The wallet RPC sends both, so one that answers
with a digest for another transfer has the user approve one transaction and
sign another.
*/
import TronWeb from 'tronweb';

import type { IEncodedTxTron } from '@onekeyhq/core/src/chains/tron/types';
import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';

import VaultTron from './Vault';

// Importing the vault pulls in the localDb singleton, whose constructor opens
// IndexedDB at module load and crashes under jest's node environment.
jest.mock('../../../dbs/local/localDbInstance', () => ({
  __esModule: true,
  default: {},
}));

const OWNER = TronWeb.utils.address.toHex('TJRabPrwbZy45sbavfcjinPJC18kjpRTv8');
const RECIPIENT = TronWeb.utils.address.toHex(
  'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE',
);
const USDT = TronWeb.utils.address.toHex('TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t');

const HEADER = {
  ref_block_bytes: '0a1b',
  ref_block_hash: 'c2d3e4f5a6b7c8d9',
  expiration: 1_795_000_060_000,
  timestamp: 1_795_000_000_000,
};

// As a node builds it: the digest is derived from the fields.
function seal(transaction: Record<string, unknown>): IEncodedTxTron {
  const txPb = TronWeb.utils.transaction.txJsonToPb(transaction);
  return {
    ...transaction,
    raw_data_hex: TronWeb.utils.transaction
      .txPbToRawDataHex(txPb)
      .replace(/^0x/, ''),
    txID: TronWeb.utils.transaction.txPbToTxID(txPb).replace(/^0x/, ''),
  } as unknown as IEncodedTxTron;
}

const nativeTransfer = (to = RECIPIENT) =>
  seal({
    visible: false,
    raw_data: {
      ...HEADER,
      contract: [
        {
          type: 'TransferContract',
          parameter: {
            type_url: 'type.googleapis.com/protocol.TransferContract',
            value: { owner_address: OWNER, to_address: to, amount: 1_500_000 },
          },
        },
      ],
    },
  });

const transferData = (to: string) =>
  `a9059cbb${'0'.repeat(24)}${to.slice(2)}${'0'.repeat(58)}0f4240`;

const tokenTransfer = (to = RECIPIENT) =>
  seal({
    visible: false,
    raw_data: {
      ...HEADER,
      fee_limit: 30_000_000,
      contract: [
        {
          type: 'TriggerSmartContract',
          parameter: {
            type_url: 'type.googleapis.com/protocol.TriggerSmartContract',
            value: {
              owner_address: OWNER,
              contract_address: USDT,
              data: transferData(to),
            },
          },
        },
      ],
    },
  });

const vault = Object.create(VaultTron.prototype) as VaultTron;
const verify = (encodedTx: IEncodedTxTron) =>
  vault.verifyUnsignedTxDigest({ encodedTx } as unknown as IUnsignedTxPro);

describe('VaultTron.verifyUnsignedTxDigest', () => {
  it('confirms a transaction whose digest was derived from its fields', async () => {
    await expect(verify(nativeTransfer())).resolves.toBe(true);
    await expect(verify(tokenTransfer())).resolves.toBe(true);
  });

  it('refuses fields that name one recipient under the digest of another', async () => {
    // The response shows the user's recipient and carries the digest of a
    // transfer to someone else.
    const shownNative = nativeTransfer();
    const signedNative = nativeTransfer(OWNER);
    await expect(
      verify({
        ...shownNative,
        txID: signedNative.txID,
        raw_data_hex: signedNative.raw_data_hex,
      }),
    ).resolves.toBe(false);

    const shownToken = tokenTransfer();
    const signedToken = tokenTransfer(OWNER);
    await expect(
      verify({
        ...shownToken,
        txID: signedToken.txID,
        raw_data_hex: signedToken.raw_data_hex,
      }),
    ).resolves.toBe(false);
  });

  it('refuses a digest that matches the fields next to raw bytes that do not', async () => {
    const shown = nativeTransfer();
    await expect(
      verify({ ...shown, raw_data_hex: nativeTransfer(OWNER).raw_data_hex }),
    ).resolves.toBe(false);
  });

  it('refuses a transaction it cannot re-encode', async () => {
    await expect(
      verify({
        txID: 'ab'.repeat(32),
        raw_data: { contract: [{ type: 'UnknownContract', parameter: {} }] },
      } as unknown as IEncodedTxTron),
    ).resolves.toBe(false);
    await expect(verify(null as unknown as IEncodedTxTron)).resolves.toBe(
      false,
    );
  });
});
