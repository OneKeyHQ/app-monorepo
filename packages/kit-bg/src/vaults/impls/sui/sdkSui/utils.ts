import { type SuiClientTypes, TransactionError } from '@mysten/sui/client';
import { GrpcStatusCode, RpcError } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';
import {
  SUI_TYPE_ARG,
  fromBase64,
  normalizeSuiAddress,
  toBase64,
} from '@mysten/sui/utils';

import type { IEncodedTxSui } from '@onekeyhq/core/src/chains/sui/types';
import {
  OneKeyError,
  OneKeyInternalError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  ISuiTransactionBlockResponse,
  ISuiTransactionBlockResponseOptions,
} from '@onekeyhq/shared/types/ProviderApis/ProviderApiSui.type';

import type { IOneKeySuiClient } from './ClientSui';

export function normalizeSuiCoinType(coinType: string): string {
  if (coinType !== SUI_TYPE_ARG) {
    const [normalAddress, module, name] = coinType.split('::');
    if (module && name) {
      try {
        return `${normalizeSuiAddress(
          normalAddress,
        ).toLowerCase()}::${module}::${name}`;
      } catch {
        // pass
      }
    }
  }
  return coinType;
}

function isJsonTransaction(rawTx: string): boolean {
  return rawTx.trim().startsWith('{');
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Resolves canonical transaction bytes for a fully-built Sui proposal
 * (either v2 JSON or base64 BCS) without touching the network.
 */
export async function getProposalBytes(rawTx: string): Promise<Uint8Array> {
  const tx = Transaction.from(rawTx);
  const built = await tx.build();
  if (!isJsonTransaction(rawTx)) {
    const rawBytes = fromBase64(rawTx);
    if (!bytesEqual(rawBytes, built)) {
      throw new OneKeyLocalError('Invalid Sui transaction bytes');
    }
    return rawBytes;
  }
  return built;
}

// A co-signer or a sender with a gas sponsor must sign the agreed transaction bytes.
export async function prepareSuiSignOnly(
  rawTx: string,
  signerAddress: string,
): Promise<IEncodedTxSui> {
  let tx: Transaction;
  try {
    tx = Transaction.from(rawTx);
  } catch {
    return { rawTx, sender: signerAddress };
  }

  const { sender, gasData } = tx.getData();
  if (!sender || !signerAddress || !gasData.owner || !tx.isFullyResolved()) {
    return { rawTx, sender: signerAddress };
  }
  const signer = normalizeSuiAddress(signerAddress);
  if (
    normalizeSuiAddress(sender) === signer &&
    normalizeSuiAddress(gasData.owner) === signer
  ) {
    return { rawTx, sender: signerAddress };
  }

  // Validate canonical bytes (rejects trailing BCS bytes) and offline build.
  try {
    await getProposalBytes(rawTx);
  } catch (error) {
    if (
      error instanceof OneKeyLocalError &&
      error.message === 'Invalid Sui transaction bytes'
    ) {
      throw error;
    }
    return { rawTx, sender: signerAddress };
  }

  return {
    rawTx,
    sender: signerAddress,
    fixedProposal: true,
  };
}

export async function toTransaction(
  client: IOneKeySuiClient,
  sender: string,
  tx: IEncodedTxSui | Uint8Array,
) {
  let transactionBytes;
  if (tx instanceof Uint8Array) {
    transactionBytes = tx;
  } else if (tx.fixedProposal) {
    transactionBytes = await getProposalBytes(tx.rawTx);
  } else {
    const transaction = Transaction.from(tx.rawTx);
    // If the sender has not yet been set on the transaction, then set it.
    // NOTE: This allows for signing transactions with mismatched senders, which is important for sponsored transactions.
    transaction.setSenderIfNotSet(sender);
    try {
      transactionBytes = await transaction.build({
        client,
      });
    } catch (error) {
      // SDK throws "No valid gas coins found for the transaction." when there is
      // no spendable SUI to pay gas; surface a localized message instead.
      if (
        error instanceof Error &&
        error.message?.includes('No valid gas coins')
      ) {
        throw new OneKeyInternalError({
          key: ETranslations.insufficient_native_for_network_fees__msg,
          info: { symbol: 'SUI' },
        });
      }
      throw error;
    }
  }

  return transactionBytes;
}

const POLL_INTERVAL = 2000;
type IPollFn<T> = (time?: number, index?: number) => T;

function isTransactionNotFoundError(error: unknown): boolean {
  if (error instanceof TransactionError && error.reason === 'notFound') {
    return true;
  }
  if (
    error instanceof RpcError &&
    error.code === GrpcStatusCode[GrpcStatusCode.NOT_FOUND]
  ) {
    return true;
  }
  if (!error || typeof error !== 'object') {
    return false;
  }
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (code === -32_000 || code === -32_602 || code === 'NOT_FOUND') {
    return true;
  }
  if (typeof message === 'string') {
    return /could not find|not found/i.test(message);
  }
  return false;
}

type IWaitPendingGrpcTransaction = Pick<
  SuiClientTypes.Transaction<{ effects: true }>,
  'digest' | 'status' | 'effects' | 'timestampMs' | 'checkpoint'
> & {
  balanceChanges?: SuiClientTypes.BalanceChange[];
  events?: SuiClientTypes.Event[];
  bcs?: Uint8Array;
};

function mapGrpcTransactionToBlockResponse(
  tx: IWaitPendingGrpcTransaction,
  options?: ISuiTransactionBlockResponseOptions,
): ISuiTransactionBlockResponse {
  const response: ISuiTransactionBlockResponse = {
    digest: tx.digest,
    effects: {
      status: tx.status.success
        ? { status: 'success' }
        : {
            status: 'failure',
            error: tx.status.error?.message,
          },
      gasUsed: tx.effects.gasUsed,
      transactionDigest: tx.digest,
    },
    timestampMs:
      tx.timestampMs !== null && tx.timestampMs !== undefined
        ? String(tx.timestampMs)
        : null,
    checkpoint: tx.checkpoint,
  };

  if (options?.showRawEffects && tx.effects.bcs) {
    response.rawEffects = Array.from(tx.effects.bcs);
  }
  if (options?.showBalanceChanges && tx.balanceChanges) {
    response.balanceChanges = tx.balanceChanges.map((change) => ({
      owner: { AddressOwner: change.address },
      coinType: change.coinType,
      amount: change.amount,
    }));
  }
  if (options?.showEvents && tx.events) {
    response.events = tx.events;
  }
  if (options?.showRawInput && tx.bcs) {
    response.rawTransaction = toBase64(tx.bcs);
  }

  return response;
}

export function waitPendingTransaction(
  client: IOneKeySuiClient,
  txId: string,
  options?: ISuiTransactionBlockResponseOptions,
  right = true,
  retryCount = 10,
): Promise<ISuiTransactionBlockResponse | undefined> {
  let retry = 0;

  const poll: IPollFn<
    Promise<ISuiTransactionBlockResponse | undefined>
  > = async (time = POLL_INTERVAL) => {
    retry += 1;

    let transaction: ISuiTransactionBlockResponse | undefined;
    try {
      const result = await client.getTransaction({
        digest: txId,
        include: {
          effects: true,
          ...(options?.showBalanceChanges ? { balanceChanges: true } : {}),
          ...(options?.showEvents ? { events: true } : {}),
          ...(options?.showRawInput ? { bcs: true } : {}),
        },
      });
      const tx: IWaitPendingGrpcTransaction =
        result.$kind === 'Transaction'
          ? result.Transaction
          : result.FailedTransaction;
      transaction = mapGrpcTransactionToBlockResponse(tx, options);
    } catch (error: unknown) {
      if (right && !isTransactionNotFoundError(error)) {
        return Promise.reject(new OneKeyError(error as Error));
      }
    }

    const success = transaction?.effects?.status?.status === 'success';

    if (success === true) {
      return Promise.resolve(transaction);
    }

    if (retry > retryCount) {
      return Promise.reject(new OneKeyError('transaction timeout'));
    }

    return new Promise(
      (
        resolve: (p: Promise<ISuiTransactionBlockResponse | undefined>) => void,
      ) => setTimeout(() => resolve(poll(time)), time),
    );
  };

  return poll();
}
