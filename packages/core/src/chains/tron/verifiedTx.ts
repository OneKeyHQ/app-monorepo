import TronWeb from 'tronweb';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import type { IEncodedTxTron } from './types';

declare const verifiedTronTx: unique symbol;

// A tx whose `txID` and `raw_data_hex` were derived from the `raw_data` it
// shows. Only the functions below hand one out, and the TRON signers take
// nothing else: a tx that was not checked does not compile as one.
export type IVerifiedTronTx = IEncodedTxTron & {
  readonly [verifiedTronTx]: true;
};

// Re-encodes `raw_data` and holds the result against `raw_data_hex` and
// `txID`. The encoding covers one contract, which is also all a TRON tx may
// carry.
export function isVerifiedTronTx(
  transaction: IEncodedTxTron | null | undefined,
): transaction is IVerifiedTronTx {
  try {
    return (
      transaction?.raw_data.contract.length === 1 &&
      TronWeb.utils.transaction.txCheck(transaction)
    );
  } catch {
    // A tx that cannot be encoded has no digest to stand for it
    return false;
  }
}

// `raw_data_hex` only repeats `raw_data`, and some builders leave it out. It
// is then encoded here, on a copy, for the signers and the broadcast that read
// it. Any value that is there stays as it is and has to match.
function withRawDataHex(
  transaction: IEncodedTxTron | null | undefined,
): IEncodedTxTron | null | undefined {
  if (!transaction?.raw_data || (transaction.raw_data_hex ?? '') !== '') {
    return transaction;
  }
  try {
    const { txJsonToPb, txPbToRawDataHex } = TronWeb.utils.transaction;
    return {
      ...transaction,
      raw_data_hex: txPbToRawDataHex(txJsonToPb(transaction)).toLowerCase(),
    };
  } catch {
    return transaction;
  }
}

// The one way from an unsigned tx to a signature. The signers go on with the
// tx this returns: it is the one that is sure to have its `raw_data_hex`, and
// its `txID` the way a node writes it. The check takes the id with `0x` or in
// upper case as well, which not every signer can read.
export function verifyTronTx(transaction: unknown): IVerifiedTronTx {
  const encodedTx = withRawDataHex(
    transaction as IEncodedTxTron | null | undefined,
  );
  if (!isVerifiedTronTx(encodedTx)) {
    throw new OneKeyLocalError(
      'The transaction ID does not match the transaction content',
    );
  }
  return {
    ...encodedTx,
    txID: encodedTx.txID.replace(/^0x/, '').toLowerCase(),
  };
}
