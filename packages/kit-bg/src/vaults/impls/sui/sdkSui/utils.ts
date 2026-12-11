import { TypeTagSerializer, bcs } from '@mysten/sui/bcs';
import { TransactionError } from '@mysten/sui/client';
import { GrpcStatusCode, RpcError } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';
import {
  SUI_TYPE_ARG,
  fromBase64,
  normalizeSuiAddress,
  toBase58,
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
  ISuiBalanceChange,
  ISuiEvent,
  ISuiObjectChange,
  ISuiObjectOwner,
  ISuiObjectRef,
  ISuiOwnedObjectRef,
  ISuiTransactionBlockResponse,
  ISuiTransactionBlockResponseOptions,
  ISuiTransactionEffects,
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

const MOVE_MAGIC = [161, 28, 235, 11] as const;
const MOVE_VERSION_BYTES = 4;
const MODULE_HANDLES_TABLE = 1;
const IDENTIFIERS_TABLE = 7;

const digestFilledWith = (byte: number) =>
  toBase58(new Uint8Array(32).fill(byte));
const OBJECT_DIGEST_MIN = digestFilledWith(0);
const OBJECT_DIGEST_DELETED = digestFilledWith(99);
const OBJECT_DIGEST_WRAPPED = digestFilledWith(88);
const OBJECT_DIGEST_CANCELLED = digestFilledWith(77);

const SYSTEM_ADDRESSES = new Set(
  ['0x0', '0x1', '0x2', '0x3', '0x5', '0x6', '0xdee9'].map((address) =>
    normalizeSuiAddress(address),
  ),
);

const PURE_TYPE_TO_BCS = {
  address: bcs.Address,
  bool: bcs.Bool,
  u8: bcs.U8,
  u16: bcs.U16,
  u32: bcs.U32,
  u64: bcs.U64,
  u128: bcs.U128,
  u256: bcs.U256,
} as const;

type IPureInputType = keyof typeof PURE_TYPE_TO_BCS;

class MoveBytecodeReader {
  private offset = 0;

  constructor(private readonly bytes: Uint8Array) {}

  get position() {
    return this.offset;
  }

  seek(offset: number) {
    if (offset < 0 || offset > this.bytes.length) {
      throw new OneKeyLocalError('Unexpected end of Move module bytecode');
    }
    this.offset = offset;
  }

  skip(length: number, end = this.bytes.length) {
    const next = this.offset + length;
    if (next < 0 || next > end || next > this.bytes.length) {
      throw new OneKeyLocalError('Unexpected end of Move module bytecode');
    }
    this.offset = next;
  }

  readBytes(length: number, end = this.bytes.length): Uint8Array {
    const start = this.offset;
    this.skip(length, end);
    return this.bytes.subarray(start, start + length);
  }

  readU8(end = this.bytes.length): number {
    if (this.offset >= end || this.offset >= this.bytes.length) {
      throw new OneKeyLocalError('Unexpected end of Move module bytecode');
    }
    const byte = this.bytes[this.offset];
    this.offset += 1;
    return byte;
  }

  readUleb(end = this.bytes.length): number {
    let value = 0;
    let shift = 0;
    for (;;) {
      const byte = this.readU8(end);
      value += (byte & 127) * 2 ** shift;
      if ((byte & 128) === 0) return value;
      shift += 7;
      if (shift > 28) {
        throw new OneKeyLocalError(
          'Move module bytecode contains an oversized ULEB128',
        );
      }
    }
  }
}

function readMoveModuleName(bytes: Uint8Array): string {
  const reader = new MoveBytecodeReader(bytes);
  for (const byte of MOVE_MAGIC) {
    if (reader.readU8() !== byte) {
      throw new OneKeyLocalError('Invalid Move module bytecode');
    }
  }
  reader.skip(MOVE_VERSION_BYTES);
  const tableCount = reader.readUleb();
  const tables = new Map<number, { offset: number; byteLength: number }>();
  for (let i = 0; i < tableCount; i += 1) {
    const kind = reader.readU8();
    const offset = reader.readUleb();
    const byteLength = reader.readUleb();
    tables.set(kind, { offset, byteLength });
  }
  const dataOffset = reader.position;
  let tableByteLength = 0;
  for (const table of tables.values()) {
    tableByteLength = Math.max(
      tableByteLength,
      table.offset + table.byteLength,
    );
  }
  reader.seek(dataOffset + tableByteLength);
  const selfModuleHandleIndex = reader.readUleb();

  const moduleHandleTable = tables.get(MODULE_HANDLES_TABLE);
  const identifierTable = tables.get(IDENTIFIERS_TABLE);
  if (!moduleHandleTable || !identifierTable) {
    throw new OneKeyLocalError(
      'Move module bytecode is missing required tables',
    );
  }

  const handlesStart = dataOffset + moduleHandleTable.offset;
  const handlesEnd = handlesStart + moduleHandleTable.byteLength;
  reader.seek(handlesStart);
  let moduleNameIndex: number | undefined;
  for (let i = 0; reader.position < handlesEnd; i += 1) {
    reader.readUleb(handlesEnd);
    const nameIndex = reader.readUleb(handlesEnd);
    if (i === selfModuleHandleIndex) {
      moduleNameIndex = nameIndex;
      break;
    }
  }
  if (moduleNameIndex === undefined) {
    throw new OneKeyLocalError(
      'Move module bytecode has an invalid self module handle',
    );
  }

  const idsStart = dataOffset + identifierTable.offset;
  const idsEnd = idsStart + identifierTable.byteLength;
  reader.seek(idsStart);
  for (let i = 0; reader.position < idsEnd; i += 1) {
    const size = reader.readUleb(idsEnd);
    if (i === moduleNameIndex) {
      return Buffer.from(reader.readBytes(size, idsEnd)).toString('utf8');
    }
    reader.skip(size, idsEnd);
  }
  throw new OneKeyLocalError(
    'Move module bytecode has an invalid self module name',
  );
}

function requiredField<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) {
    throw new OneKeyLocalError(`Missing ${name}`);
  }
  return value;
}

function shortSuiAddress(address: string): string {
  return `0x${address.slice(2).replace(/^0+(?=.)/, '')}`;
}

function formatTypeTag(
  tag: ReturnType<typeof TypeTagSerializer.parseFromStr>,
  formatAddress: (address: string) => string,
): string {
  if (typeof tag === 'object' && tag !== null) {
    if ('vector' in tag) {
      return `vector<${formatTypeTag(tag.vector, formatAddress)}>`;
    }
    if ('struct' in tag) {
      const { address, module, name, typeParams } = tag.struct;
      const params = typeParams.map((param) =>
        formatTypeTag(param, formatAddress),
      );
      return `${formatAddress(address)}::${module}::${name}${
        params.length ? `<${params.join(', ')}>` : ''
      }`;
    }
  }
  return TypeTagSerializer.tagToString(tag);
}

function toSuiTypeTagString(type: string): string {
  return formatTypeTag(TypeTagSerializer.parseFromStr(type, true), (address) =>
    SYSTEM_ADDRESSES.has(address) ? shortSuiAddress(address) : address,
  );
}

function toTypeDisplayString(type: string): string {
  return formatTypeTag(
    TypeTagSerializer.parseFromStr(type, true),
    shortSuiAddress,
  );
}

function mapOwner(owner: SuiClientTypes.ObjectOwner | null): ISuiObjectOwner {
  switch (owner?.$kind) {
    case 'AddressOwner':
      return { AddressOwner: owner.AddressOwner };
    case 'ObjectOwner':
      return { ObjectOwner: owner.ObjectOwner };
    case 'Shared':
      return {
        Shared: {
          initial_shared_version: Number(owner.Shared.initialSharedVersion),
        },
      };
    case 'Immutable':
      return 'Immutable';
    case 'ConsensusAddressOwner':
      return {
        ConsensusAddressOwner: {
          owner: owner.ConsensusAddressOwner.owner,
          start_version: Number(owner.ConsensusAddressOwner.startVersion),
        },
      };
    default:
      throw new OneKeyLocalError(
        `Cannot map object owner ${owner?.$kind ?? 'null'} to JSON-RPC`,
      );
  }
}

function areOwnersEqual(
  a: SuiClientTypes.ObjectOwner | null,
  b: SuiClientTypes.ObjectOwner | null,
): boolean {
  if (!a || !b || a.$kind !== b.$kind) return false;
  switch (a.$kind) {
    case 'AddressOwner':
      return (
        b.$kind === 'AddressOwner' &&
        normalizeSuiAddress(a.AddressOwner) ===
          normalizeSuiAddress(b.AddressOwner)
      );
    case 'ObjectOwner':
      return (
        b.$kind === 'ObjectOwner' &&
        normalizeSuiAddress(a.ObjectOwner) ===
          normalizeSuiAddress(b.ObjectOwner)
      );
    case 'Shared':
      return (
        b.$kind === 'Shared' &&
        a.Shared.initialSharedVersion === b.Shared.initialSharedVersion
      );
    case 'Immutable':
      return b.$kind === 'Immutable';
    case 'ConsensusAddressOwner':
      return (
        b.$kind === 'ConsensusAddressOwner' &&
        normalizeSuiAddress(a.ConsensusAddressOwner.owner) ===
          normalizeSuiAddress(b.ConsensusAddressOwner.owner) &&
        a.ConsensusAddressOwner.startVersion ===
          b.ConsensusAddressOwner.startVersion
      );
    default:
      return false;
  }
}

function isConsensusOwner(owner: SuiClientTypes.ObjectOwner | null): boolean {
  return owner?.$kind === 'Shared' || owner?.$kind === 'ConsensusAddressOwner';
}

function outputObjectRef(change: SuiClientTypes.ChangedObject): ISuiObjectRef {
  return {
    objectId: change.objectId,
    version: Number(requiredField(change.outputVersion, 'output version')),
    digest: requiredField(change.outputDigest, 'output digest'),
  };
}

function mapGasObject(
  effects: SuiClientTypes.TransactionEffects,
  txData?: SuiClientTypes.TransactionData,
): ISuiOwnedObjectRef {
  const { gasObject } = effects;
  if (gasObject?.outputState === 'ObjectWrite') {
    return {
      reference: outputObjectRef(gasObject),
      owner: mapOwner(gasObject.outputOwner),
    };
  }
  return {
    reference: {
      objectId: normalizeSuiAddress('0x0'),
      version: 0,
      digest: OBJECT_DIGEST_MIN,
    },
    owner: {
      AddressOwner: txData?.gasData.owner ?? normalizeSuiAddress('0x0'),
    },
  };
}

function mapAbortError(
  status: SuiClientTypes.ExecutionStatus,
): ISuiTransactionEffects['abortError'] {
  if (status.success || status.error.$kind !== 'MoveAbort') return undefined;
  const { abortCode, location, cleverError } = status.error.MoveAbort;
  const errorCode = cleverError ? cleverError.errorCode : abortCode;
  const abortError: NonNullable<ISuiTransactionEffects['abortError']> = {};
  if (location?.package && location.module) {
    abortError.module_id = `${normalizeSuiAddress(location.package)}::${
      location.module
    }`;
  }
  if (location?.functionName) abortError.function = location.functionName;
  if (
    cleverError?.lineNumber !== null &&
    cleverError?.lineNumber !== undefined
  ) {
    abortError.line = cleverError.lineNumber;
  }
  if (errorCode !== null && errorCode !== undefined) {
    abortError.error_code = Number(errorCode);
  }
  return abortError;
}

function mapUnchangedConsensusObject(
  object: SuiClientTypes.UnchangedConsensusObject,
): ISuiObjectRef[] {
  const makeRef = (digest: string | null): ISuiObjectRef[] => [
    {
      objectId: object.objectId,
      version: Number(
        requiredField(object.version, 'consensus object version'),
      ),
      digest: requiredField(digest, 'consensus object digest'),
    },
  ];
  switch (object.kind) {
    case 'ReadOnlyRoot':
      return makeRef(object.digest);
    case 'MutateConsensusStreamEnded':
    case 'ReadConsensusStreamEnded':
      return makeRef(OBJECT_DIGEST_DELETED);
    case 'Cancelled':
      return makeRef(OBJECT_DIGEST_CANCELLED);
    default:
      return [];
  }
}

function mapTransactionEffects(
  transaction: SuiClientTypes.Transaction<{
    effects: true;
    transaction?: boolean;
  }>,
): ISuiTransactionEffects {
  const { effects, status } = transaction;
  const lamportVersion = Number(
    requiredField(effects.lamportVersion, 'lamport version'),
  );
  const modifiedAtVersions: Array<{
    objectId: string;
    sequenceNumber: string;
  }> = [];
  const created: ISuiOwnedObjectRef[] = [];
  const mutated: ISuiOwnedObjectRef[] = [];
  const unwrapped: ISuiOwnedObjectRef[] = [];
  const deleted: ISuiObjectRef[] = [];
  const unwrappedThenDeleted: ISuiObjectRef[] = [];
  const wrapped: ISuiObjectRef[] = [];
  const removedRef = (objectId: string, digest: string): ISuiObjectRef => ({
    objectId,
    version: lamportVersion,
    digest,
  });

  for (const change of effects.changedObjects) {
    const existed = change.inputState === 'Exists';
    if (existed) {
      modifiedAtVersions.push({
        objectId: change.objectId,
        sequenceNumber: requiredField(change.inputVersion, 'input version'),
      });
    }
    if (
      change.outputState === 'ObjectWrite' ||
      change.outputState === 'PackageWrite'
    ) {
      const ref: ISuiOwnedObjectRef = {
        reference: outputObjectRef(change),
        owner:
          change.outputState === 'PackageWrite'
            ? 'Immutable'
            : mapOwner(change.outputOwner),
      };
      if (existed) mutated.push(ref);
      else if (change.idOperation === 'Created') created.push(ref);
      else unwrapped.push(ref);
    } else if (change.outputState === 'DoesNotExist') {
      if (change.idOperation === 'Deleted') {
        (existed ? deleted : unwrappedThenDeleted).push(
          removedRef(change.objectId, OBJECT_DIGEST_DELETED),
        );
      } else if (existed) {
        wrapped.push(removedRef(change.objectId, OBJECT_DIGEST_WRAPPED));
      }
    }
  }

  const sharedObjects: ISuiObjectRef[] = [
    ...effects.changedObjects
      .filter(
        (change) =>
          change.inputState === 'Exists' && isConsensusOwner(change.inputOwner),
      )
      .map((change) => ({
        objectId: change.objectId,
        version: Number(requiredField(change.inputVersion, 'input version')),
        digest: requiredField(change.inputDigest, 'input digest'),
      })),
    ...(effects.unchangedConsensusObjects ?? []).flatMap(
      mapUnchangedConsensusObject,
    ),
  ];

  const abortError = mapAbortError(status);
  const result: ISuiTransactionEffects = {
    messageVersion: 'v1',
    status: status.success
      ? { status: 'success' }
      : { status: 'failure', error: status.error.message },
    executedEpoch: requiredField(transaction.epoch, 'epoch'),
    gasUsed: effects.gasUsed,
    transactionDigest: effects.transactionDigest,
    gasObject: mapGasObject(effects, transaction.transaction),
    ...(effects.eventsDigest ? { eventsDigest: effects.eventsDigest } : {}),
    ...(abortError ? { abortError } : {}),
    ...(modifiedAtVersions.length ? { modifiedAtVersions } : {}),
    ...(sharedObjects.length ? { sharedObjects } : {}),
    ...(created.length ? { created } : {}),
    ...(mutated.length ? { mutated } : {}),
    ...(unwrapped.length ? { unwrapped } : {}),
    ...(deleted.length ? { deleted } : {}),
    ...(unwrappedThenDeleted.length ? { unwrappedThenDeleted } : {}),
    ...(wrapped.length ? { wrapped } : {}),
    ...(effects.dependencies.length
      ? { dependencies: effects.dependencies }
      : {}),
  };
  return result;
}

function publishedModuleNames(
  txData: SuiClientTypes.TransactionData,
): string[] {
  return txData.commands
    .flatMap((command) => {
      switch (command.$kind) {
        case 'Publish':
          return command.Publish.modules;
        case 'Upgrade':
          return command.Upgrade.modules;
        default:
          return [];
      }
    })
    .map((module) => readMoveModuleName(fromBase64(module)))
    .toSorted();
}

type ISuiTxCommand = SuiClientTypes.TransactionData['commands'][number];
type ISuiTxCallArg = SuiClientTypes.TransactionData['inputs'][number];
type ISuiTxArgument = Extract<
  ISuiTxCommand,
  { $kind: 'TransferObjects' }
>['TransferObjects']['address'];

function mapObjectChanges(
  effects: SuiClientTypes.TransactionEffects,
  objectTypes: Record<string, string>,
  txData: SuiClientTypes.TransactionData,
): ISuiObjectChange[] {
  if (txData.kind.$kind === 'Unknown') {
    throw new OneKeyLocalError(
      'Transaction kind is not supported by this SDK version',
    );
  }
  const { sender } = txData;
  const transferred: ISuiObjectChange[] = [];
  const mutated: ISuiObjectChange[] = [];
  const created: ISuiObjectChange[] = [];
  const deleted: ISuiObjectChange[] = [];
  const wrapped: ISuiObjectChange[] = [];

  for (const change of effects.changedObjects) {
    const existed = change.inputState === 'Exists';
    if (change.outputState === 'PackageWrite') {
      if (!existed && change.idOperation === 'Created') {
        created.push({
          type: 'published',
          digest: requiredField(change.outputDigest, 'output digest'),
          modules: publishedModuleNames(txData),
          packageId: change.objectId,
          version: requiredField(change.outputVersion, 'object version'),
        });
      }
    } else {
      const type = objectTypes[change.objectId];
      if (type) {
        const objectType = toSuiTypeTagString(type);
        if (change.outputState === 'ObjectWrite') {
          const digest = requiredField(change.outputDigest, 'output digest');
          const version = requiredField(change.outputVersion, 'object version');
          const outputOwner = mapOwner(change.outputOwner);
          if (existed) {
            if (
              change.inputOwner &&
              !areOwnersEqual(change.inputOwner, change.outputOwner)
            ) {
              transferred.push({
                type: 'transferred',
                sender,
                recipient: outputOwner,
                objectType,
                objectId: change.objectId,
                version,
                digest,
              });
            } else {
              mutated.push({
                type: 'mutated',
                sender,
                owner: outputOwner,
                objectType,
                objectId: change.objectId,
                version,
                previousVersion: requiredField(
                  change.inputVersion,
                  'object version',
                ),
                digest,
              });
            }
          } else if (change.idOperation === 'Created') {
            created.push({
              type: 'created',
              sender,
              owner: outputOwner,
              objectType,
              objectId: change.objectId,
              version,
              digest,
            });
          }
        } else if (change.outputState === 'DoesNotExist' && existed) {
          const removed = {
            objectId: change.objectId,
            objectType,
            sender,
            version: requiredField(effects.lamportVersion, 'object version'),
          };
          if (change.idOperation === 'Deleted') {
            deleted.push({ type: 'deleted', ...removed });
          } else {
            wrapped.push({ type: 'wrapped', ...removed });
          }
        }
      }
    }
  }

  return [...transferred, ...mutated, ...created, ...deleted, ...wrapped];
}

function mapArgument(argument: ISuiTxArgument): unknown {
  switch (argument.$kind) {
    case 'GasCoin':
      return 'GasCoin';
    case 'Input':
      return { Input: argument.Input };
    case 'Result':
      return { Result: argument.Result };
    case 'NestedResult':
      return { NestedResult: argument.NestedResult };
    default:
      throw new OneKeyLocalError(
        `Unsupported transaction argument ${JSON.stringify(argument)}`,
      );
  }
}

function mapCommand(command: ISuiTxCommand): unknown {
  switch (command.$kind) {
    case 'MoveCall': {
      const {
        package: packageId,
        module,
        function: fn,
        typeArguments,
        arguments: args,
      } = command.MoveCall;
      return {
        MoveCall: {
          package: packageId,
          module,
          function: fn,
          ...(typeArguments.length > 0 && {
            type_arguments: typeArguments.map(toTypeDisplayString),
          }),
          ...(args.length > 0 && { arguments: args.map(mapArgument) }),
        },
      };
    }
    case 'TransferObjects': {
      const { objects, address } = command.TransferObjects;
      return {
        TransferObjects: [objects.map(mapArgument), mapArgument(address)],
      };
    }
    case 'SplitCoins': {
      const { coin, amounts } = command.SplitCoins;
      return {
        SplitCoins: [mapArgument(coin), amounts.map(mapArgument)],
      };
    }
    case 'MergeCoins': {
      const { destination, sources } = command.MergeCoins;
      return {
        MergeCoins: [mapArgument(destination), sources.map(mapArgument)],
      };
    }
    case 'Publish':
      return { Publish: command.Publish.dependencies };
    case 'MakeMoveVec': {
      const { type, elements } = command.MakeMoveVec;
      return {
        MakeMoveVec: [
          type === null ? null : toTypeDisplayString(type),
          elements.map(mapArgument),
        ],
      };
    }
    case 'Upgrade': {
      const { dependencies, package: packageId, ticket } = command.Upgrade;
      return { Upgrade: [dependencies, packageId, mapArgument(ticket)] };
    }
    default:
      throw new OneKeyLocalError(
        `Unsupported transaction command ${JSON.stringify(command)}`,
      );
  }
}

function isPureInputType(type: string | null): type is IPureInputType {
  return type !== null && type in PURE_TYPE_TO_BCS;
}

function pureInputTypeHints(
  txData: SuiClientTypes.TransactionData,
): Map<number, IPureInputType> {
  const hints = new Map<number, IPureInputType>();
  const hint = (argument: ISuiTxArgument, type: IPureInputType) => {
    if (
      argument.$kind === 'Input' &&
      txData.inputs[argument.Input]?.$kind === 'Pure'
    ) {
      hints.set(argument.Input, type);
    }
  };
  for (const command of txData.commands) {
    switch (command.$kind) {
      case 'TransferObjects':
        hint(command.TransferObjects.address, 'address');
        break;
      case 'SplitCoins':
        command.SplitCoins.amounts.forEach((amount) => hint(amount, 'u64'));
        break;
      case 'MakeMoveVec': {
        const { type, elements } = command.MakeMoveVec;
        if (isPureInputType(type)) {
          elements.forEach((element) => hint(element, type));
        }
        break;
      }
      default:
        break;
    }
  }
  return hints;
}

function mapCallArg(
  input: ISuiTxCallArg,
  pureInputType?: IPureInputType,
): unknown {
  switch (input.$kind) {
    case 'Pure': {
      const bytes = fromBase64(input.Pure.bytes);
      if (pureInputType) {
        try {
          return {
            type: 'pure',
            value: PURE_TYPE_TO_BCS[pureInputType].parse(bytes),
            valueType: pureInputType,
          };
        } catch {
          // Fall back to raw byte array when BCS parsing fails.
        }
      }
      return { type: 'pure', value: Array.from(bytes) };
    }
    case 'Object': {
      const obj = input.Object;
      switch (obj.$kind) {
        case 'ImmOrOwnedObject':
          return {
            type: 'object',
            objectType: 'immOrOwnedObject',
            objectId: obj.ImmOrOwnedObject.objectId,
            version: String(obj.ImmOrOwnedObject.version),
            digest: obj.ImmOrOwnedObject.digest,
          };
        case 'SharedObject':
          return {
            type: 'object',
            objectType: 'sharedObject',
            objectId: obj.SharedObject.objectId,
            initialSharedVersion: String(obj.SharedObject.initialSharedVersion),
            mutable: obj.SharedObject.mutable,
          };
        case 'Receiving':
          return {
            type: 'object',
            objectType: 'receiving',
            objectId: obj.Receiving.objectId,
            version: String(obj.Receiving.version),
            digest: obj.Receiving.digest,
          };
        default:
          throw new OneKeyLocalError(
            `Unsupported object input ${JSON.stringify(obj)}`,
          );
      }
    }
    case 'FundsWithdrawal': {
      const { reservation, typeArg, withdrawFrom } = input.FundsWithdrawal;
      let mappedSource: unknown;
      switch (withdrawFrom.$kind) {
        case 'Sender':
          mappedSource = 'sender';
          break;
        case 'Sponsor':
          mappedSource = 'sponsor';
          break;
        case 'SenderAllowance':
          mappedSource = { senderAllowance: withdrawFrom.SenderAllowance };
          break;
        default:
          throw new OneKeyLocalError(
            `Unsupported fundsWithdrawal source ${JSON.stringify(withdrawFrom)}`,
          );
      }
      return {
        type: 'fundsWithdrawal',
        reservation: { maxAmountU64: String(reservation.MaxAmountU64) },
        typeArg: { balance: toTypeDisplayString(typeArg.Balance) },
        withdrawFrom: mappedSource,
      };
    }
    default:
      throw new OneKeyLocalError(
        `Unsupported transaction input ${JSON.stringify(input)}`,
      );
  }
}

function mapTransactionDataToInput(
  txData: SuiClientTypes.TransactionData,
): NonNullable<ISuiTransactionBlockResponse['transaction']>['data'] {
  const kind = txData.kind.$kind;
  if (
    kind !== 'ProgrammableTransaction' &&
    kind !== 'ProgrammableSystemTransaction'
  ) {
    throw new OneKeyLocalError(`Unsupported transaction kind ${kind}`);
  }
  const pureTypes = pureInputTypeHints(txData);
  const { gasData } = txData;
  return {
    gasData: {
      budget: gasData.budget,
      owner: gasData.owner,
      payment: gasData.payment.map((payment) => ({
        objectId: payment.objectId,
        version: Number(payment.version),
        digest: payment.digest,
      })),
      price: gasData.price,
    },
    messageVersion: 'v1',
    sender: txData.sender,
    transaction: {
      inputs: txData.inputs.map((input, index) =>
        mapCallArg(input, pureTypes.get(index)),
      ),
      kind,
      transactions: txData.commands.map(mapCommand),
    },
  };
}

function serializeSenderSignedData(
  bytes: Uint8Array,
  signatures: string[],
): string {
  return toBase64(
    bcs.SenderSignedData.serialize([
      {
        intentMessage: {
          intent: {
            scope: { TransactionData: true },
            version: { V0: true },
            appId: { Sui: true },
          },
          value: bcs.TransactionData.parse(bytes),
        },
        txSignatures: signatures,
      },
    ]).toBytes(),
  );
}

function mapSection<T>(mapper: () => T): T | undefined {
  try {
    return mapper();
  } catch {
    return undefined;
  }
}

function buildReceiptInclude(
  options: ISuiTransactionBlockResponseOptions,
): SuiClientTypes.TransactionInclude {
  const include: SuiClientTypes.TransactionInclude = { effects: true };
  if (options.showEffects) include.transaction = true;
  if (options.showInput) include.transaction = true;
  if (options.showRawInput) include.bcs = true;
  if (options.showEvents) include.events = true;
  if (options.showBalanceChanges) include.balanceChanges = true;
  if (options.showObjectChanges) {
    include.objectTypes = true;
    include.transaction = true;
  }
  return include;
}

export async function waitPendingTransaction(
  client: IOneKeySuiClient,
  txId: string,
  options?: ISuiTransactionBlockResponseOptions,
  right = true,
  retryCount = 10,
): Promise<ISuiTransactionBlockResponse> {
  const receiptOptions: ISuiTransactionBlockResponseOptions = {
    showEffects: true,
    ...options,
  };
  const include = buildReceiptInclude(receiptOptions);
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
    effects?: SuiClientTypes.TransactionEffects;
    events?: SuiClientTypes.Event[];
    objectTypes?: Record<string, string>;
    balanceChanges?: SuiClientTypes.BalanceChange[];
  } = transaction;
  const missingSignedInput = Boolean(
    receiptOptions.showRawInput &&
    (!fields.bcs?.length || !transaction.signatures.length),
  );

  const receipt: ISuiTransactionBlockResponse = {
    digest: transaction.digest,
    confirmedLocalExecution: false,
    timestampMs:
      transaction.timestampMs === null ? null : String(transaction.timestampMs),
    checkpoint: transaction.checkpoint,
  };

  if (receiptOptions.showInput && fields.transaction) {
    const txData = fields.transaction;
    receipt.transaction = mapSection(() => ({
      data: mapTransactionDataToInput(txData),
      txSignatures: transaction.signatures,
    }));
  }
  if (receiptOptions.showRawInput && !missingSignedInput && fields.bcs) {
    const rawBytes = fields.bcs;
    receipt.rawTransaction = mapSection(() =>
      serializeSenderSignedData(rawBytes, transaction.signatures),
    );
  }
  if (missingSignedInput) {
    receipt.errors = ['Signed transaction input is unavailable'];
  }
  if (receiptOptions.showEffects && fields.effects) {
    receipt.effects = mapSection(() =>
      mapTransactionEffects(
        transaction as SuiClientTypes.Transaction<{
          effects: true;
          transaction?: boolean;
        }>,
      ),
    );
  }
  if (receiptOptions.showEvents && fields.events) {
    const events = fields.events;
    receipt.events = mapSection(() =>
      events.map(
        (event, index): ISuiEvent => ({
          bcs: toBase64(event.bcs),
          bcsEncoding: 'base64',
          id: { txDigest: transaction.digest, eventSeq: String(index) },
          packageId: event.packageId,
          parsedJson: event.json,
          sender: event.sender,
          transactionModule: event.module,
          type: toSuiTypeTagString(event.eventType),
          ...(receipt.timestampMs ? { timestampMs: receipt.timestampMs } : {}),
        }),
      ),
    );
  }
  if (
    receiptOptions.showObjectChanges &&
    fields.effects &&
    fields.objectTypes &&
    fields.transaction
  ) {
    const { effects, objectTypes, transaction: txData } = fields;
    receipt.objectChanges = mapSection(() =>
      mapObjectChanges(effects, objectTypes, txData),
    );
  }
  if (receiptOptions.showBalanceChanges && fields.balanceChanges) {
    const balanceChanges = fields.balanceChanges;
    receipt.balanceChanges = mapSection(() =>
      balanceChanges.map(
        (change): ISuiBalanceChange => ({
          amount: change.amount,
          coinType: toSuiTypeTagString(change.coinType),
          owner: { AddressOwner: change.address },
        }),
      ),
    );
  }
  if (receiptOptions.showRawEffects && fields.effects?.bcs?.length) {
    receipt.rawEffects = Array.from(fields.effects.bcs);
  }

  // Multi-publish transactions cannot reliably attribute pooled module names to individual packages.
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
