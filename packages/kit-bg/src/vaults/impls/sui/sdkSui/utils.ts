import { TransactionError } from '@mysten/sui/client';
import { GrpcStatusCode, RpcError } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';
import {
  SUI_TYPE_ARG,
  fromBase64,
  normalizeSuiAddress,
} from '@mysten/sui/utils';
import {
  mappableIncludeFor,
  transactionBlockResponseFromExecution,
} from '@mysten/wallet-sdk/json-rpc-compat';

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
import type { SuiClientTypes } from '@mysten/sui/client';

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
  const effectiveGasOwner = gasData.owner ?? sender;
  if (
    !sender ||
    !signerAddress ||
    !effectiveGasOwner ||
    !tx.isFullyResolved()
  ) {
    return { rawTx, sender: signerAddress };
  }
  const signer = normalizeSuiAddress(signerAddress);
  if (
    normalizeSuiAddress(sender) === signer &&
    normalizeSuiAddress(effectiveGasOwner) === signer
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

export async function waitPendingTransaction(
  client: IOneKeySuiClient,
  txId: string,
  options?: ISuiTransactionBlockResponseOptions,
  right = true,
  retryCount = 10,
): Promise<ISuiTransactionBlockResponse> {
  const receiptOptions = { showEffects: true, ...options };
  const include = {
    ...mappableIncludeFor(receiptOptions),
    ...(receiptOptions.showRawInput && { bcs: true }),
  };
  let transaction: SuiClientTypes.Transaction<typeof include>;
  for (let attempt = 0; ; attempt += 1) {
    try {
      const result = await client.getTransaction({ digest: txId, include });
      transaction = result.Transaction ?? result.FailedTransaction;
      break;
    } catch (error) {
      if (right && !isTransactionNotFoundError(error)) {
        throw new OneKeyError(error as Error);
      }
      if (attempt >= retryCount) {
        throw new OneKeyError('transaction timeout');
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL));
    }
  }

  // A successful lookup is final even when execution failed or an optional section is absent.
  const fields: {
    bcs?: Uint8Array;
    transaction?: SuiClientTypes.TransactionData;
  } = transaction;
  const missingSignedInput =
    receiptOptions.showRawInput &&
    (!fields.bcs?.length || !transaction.signatures.length);
  const receipt = transactionBlockResponseFromExecution(transaction, {
    bytes: fields.bcs ?? '',
    signatures: transaction.signatures,
    options: missingSignedInput
      ? { ...receiptOptions, showRawInput: false }
      : receiptOptions,
  });
  if (missingSignedInput) {
    receipt.errors = ['Signed transaction input is unavailable'];
  }
  receipt.timestampMs =
    transaction.timestampMs === null ? null : String(transaction.timestampMs);
  receipt.checkpoint = transaction.checkpoint;
  if (receipt.timestampMs && receipt.events) {
    for (const event of receipt.events) event.timestampMs = receipt.timestampMs;
  }
  // The upstream mapper pools the module names from all Publish/Upgrade commands.
  if (
    receipt.objectChanges?.some((change) => change.type === 'published') &&
    (fields.transaction?.commands.filter(
      (command) => command.$kind === 'Publish' || command.$kind === 'Upgrade',
    ).length ?? 0) > 1
  ) {
    receipt.objectChanges = receipt.objectChanges.filter(
      (change) => change.type !== 'published',
    );
    receipt.errors = [
      ...(receipt.errors ?? []),
      'Published module names cannot be attributed to individual packages',
    ];
  }
  if (
    receiptOptions.showEffects &&
    !receipt.effects &&
    !transaction.status.success
  ) {
    receipt.errors = [
      ...(receipt.errors ?? []),
      transaction.status.error.message,
    ];
  }
  return receipt;
}
