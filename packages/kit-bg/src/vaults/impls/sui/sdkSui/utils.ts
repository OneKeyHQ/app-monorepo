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
  | 'digest'
  | 'sender'
  | 'signatures'
  | 'epoch'
  | 'status'
  | 'effects'
  | 'timestampMs'
  | 'checkpoint'
> & {
  balanceChanges?: SuiClientTypes.BalanceChange[];
  events?: SuiClientTypes.Event[];
  bcs?: Uint8Array;
  transaction?: SuiClientTypes.TransactionData;
  objectTypes?: Record<string, string>;
};

function mapGrpcObjectOwner(
  owner: SuiClientTypes.ObjectOwner | null,
): Record<string, unknown> | 'Immutable' | null {
  if (!owner) {
    return null;
  }
  switch (owner.$kind) {
    case 'AddressOwner':
      return { AddressOwner: owner.AddressOwner };
    case 'ObjectOwner':
      return { ObjectOwner: owner.ObjectOwner };
    case 'Shared':
      return {
        Shared: { initial_shared_version: owner.Shared.initialSharedVersion },
      };
    case 'Immutable':
      return 'Immutable';
    case 'ConsensusAddressOwner':
      return {
        ConsensusAddressOwner: {
          start_version: owner.ConsensusAddressOwner.startVersion,
          owner: owner.ConsensusAddressOwner.owner,
        },
      };
    default:
      return null;
  }
}

function getOwnerAddressKey(
  owner: SuiClientTypes.ObjectOwner | null,
): string | null {
  if (!owner) {
    return null;
  }
  if (owner.$kind === 'AddressOwner') {
    return `addr:${normalizeSuiAddress(owner.AddressOwner)}`;
  }
  if (owner.$kind === 'ObjectOwner') {
    return `obj:${normalizeSuiAddress(owner.ObjectOwner)}`;
  }
  if (owner.$kind === 'ConsensusAddressOwner') {
    return `consensus:${normalizeSuiAddress(owner.ConsensusAddressOwner.owner)}`;
  }
  return owner.$kind;
}

function mapGrpcChangedObjectsToLegacy(
  tx: IWaitPendingGrpcTransaction,
): Record<string, unknown>[] {
  const changedObjects = tx.effects.changedObjects ?? [];
  const objectTypes = tx.objectTypes ?? {};
  const result: Record<string, unknown>[] = [];

  for (const obj of changedObjects) {
    const objectType = objectTypes[obj.objectId] ?? '';
    if (obj.outputState === 'PackageWrite') {
      result.push({
        type: 'published',
        packageId: obj.objectId,
        version: obj.outputVersion ?? '',
        digest: obj.outputDigest ?? '',
        modules: [],
      });
    } else if (
      obj.idOperation === 'Created' &&
      obj.outputState === 'ObjectWrite'
    ) {
      result.push({
        type: 'created',
        sender: tx.sender,
        owner: mapGrpcObjectOwner(obj.outputOwner),
        objectType,
        objectId: obj.objectId,
        version: obj.outputVersion ?? '',
        digest: obj.outputDigest ?? '',
      });
    } else if (obj.idOperation === 'Deleted') {
      result.push({
        type: 'deleted',
        sender: tx.sender,
        objectType,
        objectId: obj.objectId,
        version: obj.outputVersion ?? obj.inputVersion ?? '',
      });
    } else if (
      obj.inputState === 'Exists' &&
      obj.outputState === 'DoesNotExist' &&
      obj.idOperation === 'None'
    ) {
      result.push({
        type: 'wrapped',
        sender: tx.sender,
        objectType,
        objectId: obj.objectId,
        version: obj.outputVersion ?? obj.inputVersion ?? '',
      });
    } else if (
      obj.inputState === 'DoesNotExist' &&
      obj.outputState === 'ObjectWrite' &&
      obj.idOperation === 'None'
    ) {
      result.push({
        type: 'mutated',
        sender: tx.sender,
        owner: mapGrpcObjectOwner(obj.outputOwner),
        objectType,
        objectId: obj.objectId,
        version: obj.outputVersion ?? '',
        previousVersion: obj.inputVersion ?? '',
        digest: obj.outputDigest ?? '',
      });
    } else if (
      obj.inputState === 'Exists' &&
      obj.outputState === 'ObjectWrite'
    ) {
      const inKey = getOwnerAddressKey(obj.inputOwner);
      const outKey = getOwnerAddressKey(obj.outputOwner);
      if (inKey && outKey && inKey !== outKey) {
        result.push({
          type: 'transferred',
          sender: tx.sender,
          recipient: mapGrpcObjectOwner(obj.outputOwner),
          objectType,
          objectId: obj.objectId,
          version: obj.outputVersion ?? '',
          digest: obj.outputDigest ?? '',
        });
      } else {
        result.push({
          type: 'mutated',
          sender: tx.sender,
          owner: mapGrpcObjectOwner(obj.outputOwner),
          objectType,
          objectId: obj.objectId,
          version: obj.outputVersion ?? '',
          previousVersion: obj.inputVersion ?? '',
          digest: obj.outputDigest ?? '',
        });
      }
    }
  }

  return result;
}

function toLegacyObjectRef(obj: SuiClientTypes.ChangedObject) {
  return {
    objectId: obj.objectId,
    version: obj.outputVersion ?? obj.inputVersion ?? '',
    digest: obj.outputDigest ?? obj.inputDigest ?? '',
  };
}

function toLegacyOwnedObjectRef(obj: SuiClientTypes.ChangedObject) {
  return {
    owner: mapGrpcObjectOwner(obj.outputOwner),
    reference: toLegacyObjectRef(obj),
  };
}

function mapGrpcTransactionEffectsToLegacy(
  tx: IWaitPendingGrpcTransaction,
): NonNullable<ISuiTransactionBlockResponse['effects']> {
  const created: ReturnType<typeof toLegacyOwnedObjectRef>[] = [];
  const mutated: ReturnType<typeof toLegacyOwnedObjectRef>[] = [];
  const unwrapped: ReturnType<typeof toLegacyOwnedObjectRef>[] = [];
  const deleted: ReturnType<typeof toLegacyObjectRef>[] = [];
  const wrapped: ReturnType<typeof toLegacyObjectRef>[] = [];

  for (const obj of tx.effects.changedObjects ?? []) {
    if (
      obj.outputState === 'PackageWrite' ||
      (obj.idOperation === 'Created' && obj.outputState === 'ObjectWrite')
    ) {
      created.push(
        obj.outputState === 'PackageWrite'
          ? { owner: 'Immutable', reference: toLegacyObjectRef(obj) }
          : toLegacyOwnedObjectRef(obj),
      );
    } else if (obj.idOperation === 'Deleted') {
      deleted.push(toLegacyObjectRef(obj));
    } else if (
      obj.inputState === 'Exists' &&
      obj.outputState === 'DoesNotExist' &&
      obj.idOperation === 'None'
    ) {
      wrapped.push(toLegacyObjectRef(obj));
    } else if (
      obj.inputState === 'DoesNotExist' &&
      obj.outputState === 'ObjectWrite' &&
      obj.idOperation === 'None'
    ) {
      unwrapped.push(toLegacyOwnedObjectRef(obj));
    } else if (
      obj.inputState === 'Exists' &&
      obj.outputState === 'ObjectWrite'
    ) {
      mutated.push(toLegacyOwnedObjectRef(obj));
    }
  }

  return {
    messageVersion: 'v1',
    status: tx.status.success
      ? { status: 'success' }
      : {
          status: 'failure',
          error: tx.status.error?.message,
        },
    ...(tx.epoch !== null && tx.epoch !== undefined
      ? { executedEpoch: tx.epoch }
      : {}),
    gasUsed: tx.effects.gasUsed,
    transactionDigest: tx.digest,
    ...(tx.effects.gasObject
      ? { gasObject: toLegacyOwnedObjectRef(tx.effects.gasObject) }
      : {}),
    ...(created.length > 0 ? { created } : {}),
    ...(mutated.length > 0 ? { mutated } : {}),
    ...(unwrapped.length > 0 ? { unwrapped } : {}),
    ...(deleted.length > 0 ? { deleted } : {}),
    ...(wrapped.length > 0 ? { wrapped } : {}),
    ...(tx.effects.dependencies?.length
      ? { dependencies: tx.effects.dependencies }
      : {}),
    ...(tx.effects.eventsDigest
      ? { eventsDigest: tx.effects.eventsDigest }
      : {}),
  };
}

function mapGrpcTransactionToBlockResponse(
  tx: IWaitPendingGrpcTransaction,
  options?: ISuiTransactionBlockResponseOptions,
): ISuiTransactionBlockResponse {
  const response: ISuiTransactionBlockResponse = {
    digest: tx.digest,
    effects: mapGrpcTransactionEffectsToLegacy(tx),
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
    response.events = tx.events.map((event, index) => ({
      id: { txDigest: tx.digest, eventSeq: String(index) },
      packageId: event.packageId,
      transactionModule: event.module,
      sender: event.sender,
      type: event.eventType,
      parsedJson: event.json,
      bcs: toBase64(event.bcs),
      ...(response.timestampMs ? { timestampMs: response.timestampMs } : {}),
    }));
  }
  if (options?.showRawInput && tx.bcs) {
    response.rawTransaction = toBase64(tx.bcs);
  }
  if (options?.showInput && tx.transaction) {
    response.transaction = {
      data: {
        messageVersion: 'v1',
        sender: tx.transaction.sender,
        gasData: tx.transaction.gasData,
        transaction: {
          kind: tx.transaction.kind.$kind,
          inputs: tx.transaction.inputs,
          transactions: tx.transaction.commands,
        },
      },
      txSignatures: tx.signatures ?? [],
    };
  }
  if (options?.showObjectChanges) {
    response.objectChanges = mapGrpcChangedObjectsToLegacy(tx);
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
          ...(options?.showInput ? { transaction: true } : {}),
          ...(options?.showObjectChanges ? { objectTypes: true } : {}),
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

    const status = transaction?.effects?.status?.status;

    if (status === 'success' || status === 'failure') {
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
