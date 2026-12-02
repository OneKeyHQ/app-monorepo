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

// execTransaction(to, value, data, operation, …), as it is submitted (T5.13). A multisig that takes one signature has
// no signing step before it, so this is where what it does is accepted.
const SAFE_EXEC =
  /^0x6a7612020{24}([\da-f]{40})([\da-f]{64})[\da-f]{64}0{63}([01])/i;

export function parseSafeExecCall(
  callData: string | undefined,
): ISafeCall | undefined {
  const match = SAFE_EXEC.exec(callData ?? '');
  if (!match) {
    return undefined;
  }
  const [, to, value, operation] = match;
  const amount = new BigNumber(`0x${value}`);
  return {
    to: `0x${to}`,
    value: amount.gt(0) ? amount.toFixed() : undefined,
    operation: operation === '1' ? 'DELEGATECALL' : 'CALL',
  };
}

// A SafeTx to sign that runs another contract's code as the account (operation 1); T5.12 names it a risky operation.
export function isSafeTxDelegateCall(typedData: ITypedData) {
  if (
    typedData?.primaryType !== 'SafeTx' ||
    !typedData.message ||
    typeof typedData.message !== 'object'
  ) {
    return false;
  }
  return (
    String((typedData.message as Record<string, unknown>).operation) === '1'
  );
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

function isSameAddress(a: unknown, b: unknown) {
  return (
    typeof a === 'string' &&
    typeof b === 'string' &&
    a.length > 0 &&
    a.toLowerCase() === b.toLowerCase()
  );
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
  return isSameAddress(to, verifyingContract) && hasCallData(data);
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
