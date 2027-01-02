import TronWeb from 'tronweb';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import type { IEncodedTxTron } from './types';

declare const verifiedTronTx: unique symbol;

// A tx whose `txID` and `raw_data_hex` were derived from the `raw_data` it
// shows. Only the two functions below hand one out, and the TRON signers take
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

// The one way from an unsigned tx to a signature.
export function verifyTronTx(transaction: unknown): IVerifiedTronTx {
  const encodedTx = transaction as IEncodedTxTron | null | undefined;
  if (!isVerifiedTronTx(encodedTx)) {
    throw new OneKeyLocalError(
      'The transaction ID does not match the transaction content',
    );
  }
  return encodedTx;
}
