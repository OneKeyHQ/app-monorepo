import BigNumber from 'bignumber.js';

import type { IUnsignedMessage } from '@onekeyhq/core/src/types';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EMessageTypesEth } from '@onekeyhq/shared/types/message';
import type { IDecodedTx } from '@onekeyhq/shared/types/tx';

// What a Safe multisig is asked to do. The server says which multisig and, for a signature, how it calls; it says
// nothing of the call itself, and nothing at all of the execTransaction that submits one, so the page reads them here.
export type ISafeCall = {
  to?: string;
  // In the network's smallest unit; only when it sends any.
  value?: string;
  operation?: 'CALL' | 'DELEGATECALL';
};

type ITypedData =
  | { primaryType?: unknown; message?: unknown; domain?: unknown }
  | undefined;

const ADDRESS_LIMIT = new BigNumber(2).pow(160);

// A number as EIP-712 hashes one: hex with 0x or decimal, however it is padded. Anything else can't be read.
export function readSafeUint(value: unknown): BigNumber | undefined {
  let amount: BigNumber | undefined;
  if (typeof value === 'number') {
    amount = new BigNumber(value);
  } else if (typeof value === 'string') {
    amount = /^0x[\da-f]+$/i.test(value)
      ? new BigNumber(value.slice(2), 16)
      : new BigNumber(/^\d+$/.test(value) ? value : Number.NaN);
  }
  return amount?.isInteger() && !amount.isNegative() ? amount : undefined;
}

// An address as EIP-712 hashes one (a number under 2^160, in hex or decimal, however padded), written as 20 bytes.
export function readSafeAddress(value: unknown): string | undefined {
  const address = readSafeUint(value);
  return address?.lt(ADDRESS_LIMIT)
    ? `0x${address.toString(16).padStart(40, '0')}`
    : undefined;
}

// execTransaction(to, value, data, operation, …), as it is submitted (T5.13). A multisig that takes one signature has
// no signing step before it, so this is where what it does is accepted.
const SAFE_EXEC_SELECTOR = '0x6a761202';
const WORD = 64;

export function parseSafeExecCall(
  callData: string | undefined,
): ISafeCall | undefined {
  if (!callData?.toLowerCase().startsWith(SAFE_EXEC_SELECTOR)) {
    return undefined;
  }
  const body = callData.slice(SAFE_EXEC_SELECTOR.length);
  if (body.length < WORD * 4 || !/^[\da-f]+$/i.test(body)) {
    return undefined;
  }
  const word = (index: number) => body.slice(index * WORD, (index + 1) * WORD);
  // The multisig reads an address as its low 20 bytes and the operation as its low byte, whatever stands above them, so
  // they are read the same way here. An operation Safe doesn't have can't run, and is left unread.
  const operation = Number.parseInt(word(3).slice(-2), 16);
  if (operation !== 0 && operation !== 1) {
    return undefined;
  }
  const amount = new BigNumber(`0x${word(1)}`);
  return {
    to: `0x${word(0).slice(-40)}`,
    value: amount.gt(0) ? amount.toFixed() : undefined,
    operation: operation === 1 ? 'DELEGATECALL' : 'CALL',
  };
}

// A SafeTx to sign that runs another contract's code as the account (operation 1); T5.12 names it a risky operation.
// The operation is read as EIP-712 hashes it, so '0x1' or '01' count as 1; one that can't be read counts as risky.
export function isSafeTxDelegateCall(typedData: ITypedData) {
  if (
    typedData?.primaryType !== 'SafeTx' ||
    !typedData.message ||
    typeof typedData.message !== 'object'
  ) {
    return false;
  }
  const { operation } = typedData.message as Record<string, unknown>;
  if (operation === undefined || operation === null) {
    return false;
  }
  const value = readSafeUint(operation);
  return !value?.isZero();
}

function readTypedData(unsignedMessage: IUnsignedMessage): ITypedData {
  if (
    unsignedMessage.type !== EMessageTypesEth.TYPED_DATA_V3 &&
    unsignedMessage.type !== EMessageTypesEth.TYPED_DATA_V4
  ) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(unsignedMessage.message);
    return parsed && typeof parsed === 'object'
      ? (parsed as ITypedData)
      : undefined;
  } catch {
    return undefined;
  }
}

// execTransaction's own data: the call the multisig makes, as submitted.
function readSafeExecData(callData: string) {
  const body = callData.slice(10);
  // Its third word says where the bytes start, counted from the first word.
  const start = Number.parseInt(body.slice(128, 192), 16) * 2;
  const length = Number.parseInt(body.slice(start, start + 64), 16) * 2;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(length) ||
    start + 64 + length > body.length
  ) {
    return undefined;
  }
  return `0x${body.slice(start + 64, start + 64 + length)}`;
}

// Two addresses the same however each is written (checksum case, padding, hex or decimal), as EIP-712 hashes them.
function isSameAddress(a: unknown, b: unknown) {
  const first = readSafeAddress(a);
  return Boolean(first) && first === readSafeAddress(b);
}

function hasCallData(data: unknown) {
  return typeof data === 'string' && /^0x[\da-f]{8}/i.test(data);
}

// A SafeTx to sign in which the multisig calls itself: the only calls it takes from itself change its settings.
function isSafeTxSettingsChange(typedData: ITypedData) {
  if (
    typedData?.primaryType !== 'SafeTx' ||
    !typedData.message ||
    typeof typedData.message !== 'object' ||
    !typedData.domain ||
    typeof typedData.domain !== 'object'
  ) {
    return false;
  }
  const { to, data } = typedData.message as Record<string, unknown>;
  const { verifyingContract } = typedData.domain as Record<string, unknown>;
  // An address the page can't read could be the multisig itself: it counts as one.
  const isToUnreadable =
    to !== undefined && to !== null && !readSafeAddress(to);
  return (
    (isToUnreadable || isSameAddress(to, verifyingContract)) &&
    hasCallData(data)
  );
}

function getEvmCalls(decodedTxs: IDecodedTx[] | undefined) {
  return (decodedTxs ?? []).flatMap((decodedTx) => {
    if (!networkUtils.isEvmNetwork({ networkId: decodedTx.networkId })) {
      return [];
    }
    const { to, data } = (decodedTx.encodedTx ?? {}) as {
      to?: unknown;
      data?: unknown;
    };
    return typeof data === 'string' ? [{ to, data }] : [];
  });
}

// A multisig request, signed or submitted, that changes the settings deciding who controls it: its owners, how many must
// sign, its modules, guard or fallback handler. The multisig makes these calls to itself.
export function isSafeSettingsChangeRequest({
  decodedTxs,
  unsignedMessage,
}: {
  decodedTxs?: IDecodedTx[];
  unsignedMessage?: IUnsignedMessage;
}) {
  if (unsignedMessage) {
    return isSafeTxSettingsChange(readTypedData(unsignedMessage));
  }
  return getEvmCalls(decodedTxs).some(({ to, data }) => {
    const call = parseSafeExecCall(data);
    return (
      call?.operation === 'CALL' &&
      isSameAddress(call.to, to) &&
      hasCallData(readSafeExecData(data))
    );
  });
}

// A multisig request, signed or submitted, that hands the account to another contract's code.
export function isSafeDelegateCallRequest({
  decodedTxs,
  unsignedMessage,
}: {
  decodedTxs?: IDecodedTx[];
  unsignedMessage?: IUnsignedMessage;
}) {
  if (unsignedMessage) {
    return isSafeTxDelegateCall(readTypedData(unsignedMessage));
  }
  return getEvmCalls(decodedTxs).some(
    ({ data }) => parseSafeExecCall(data)?.operation === 'DELEGATECALL',
  );
}
