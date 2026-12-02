import { defaultAbiCoder } from '@ethersproject/abi';
import { EDeviceType } from '@onekeyfe/hd-shared';
import BigNumber from 'bignumber.js';
import TronWeb from 'tronweb';

import {
  TRON_DEFAULT_FEE_LIMIT,
  TRON_MAX_FEE_LIMIT,
} from '@onekeyhq/shared/src/consts/chainConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import type { IDeviceType } from '@onekeyfe/hd-core';
import type { Types } from 'tronweb';

// Headroom over the simulated energy. Energy moves between the simulation
// and the block: a recipient that spends its last token in between costs a
// new storage slot.
const FEE_LIMIT_ENERGY_MARGIN = 1.2;

// Energy assumed while the call cannot be simulated, which is the case until
// the approval it spends is on chain. Sized after USDT at its top dynamic
// energy factor sent to recipients holding none: 25,784 for the call plus
// 158,734 per recipient.
const FALLBACK_ENERGY_BASE = 30_000;
const FALLBACK_ENERGY_PER_TRANSFER = 160_000;

// Firmware of the Classic line takes at most this many bytes of contract
// call data (TronTriggerSmartContract.data max_size) and answers a longer
// call with "bytes overflow".
const CLASSIC_MAX_CALL_DATA_BYTES = 2048;
const CLASSIC_DEVICE_TYPES = new Set<IDeviceType>([
  EDeviceType.Classic,
  EDeviceType.Classic1s,
  EDeviceType.ClassicPure,
  EDeviceType.Mini,
]);

const ABI_SELECTOR_BYTES = 4;
const ABI_WORD_BYTES = 32;

// Fee limit (sun) of a bulk send contract call. The limit caps the energy of
// the whole tx, staked and rented energy included, so it has to follow the
// batch. A tx that succeeds is charged what it used, not the limit.
export function getTronBulkSendFeeLimit({
  requiredEnergy,
  transferCount,
  energyPrice,
}: {
  // Energy the simulated call used; undefined when it could not be simulated
  requiredEnergy: number | undefined;
  transferCount: number;
  // sun per energy
  energyPrice: number;
}): number {
  const energy =
    requiredEnergy && requiredEnergy > 0
      ? requiredEnergy
      : FALLBACK_ENERGY_BASE + FALLBACK_ENERGY_PER_TRANSFER * transferCount;
  const feeLimit = new BigNumber(energy)
    .times(FEE_LIMIT_ENERGY_MARGIN)
    .times(energyPrice)
    .integerValue(BigNumber.ROUND_CEIL);
  return BigNumber.min(
    BigNumber.max(feeLimit, TRON_DEFAULT_FEE_LIMIT),
    TRON_MAX_FEE_LIMIT,
  ).toNumber();
}

// Recipients that fit the call data a Classic device signs.
// sendTRC20(address,(address,uint256)[]): 100 + 64n bytes
// sendTRC20SameAmount(address,address[],uint256): 132 + 32n bytes
// sendTRX((address,uint256)[]): 68 + 64n bytes
// sendTRXSameAmount(address[],uint256): 100 + 32n bytes
// The ViaContract variants take the same arguments.
function getClassicMaxTransfersPerTx({
  isNativeToken,
  isSameAmount,
}: {
  isNativeToken: boolean;
  isSameAmount: boolean;
}): number {
  // Array offset and length, the token unless native, the shared amount
  const headWords = 2 + (isNativeToken ? 0 : 1) + (isSameAmount ? 1 : 0);
  const bytesPerTransfer = isSameAmount ? ABI_WORD_BYTES : ABI_WORD_BYTES * 2;
  return Math.floor(
    (CLASSIC_MAX_CALL_DATA_BYTES -
      ABI_SELECTOR_BYTES -
      headWords * ABI_WORD_BYTES) /
      bytesPerTransfer,
  );
}

// Max recipients of one bulk send tx: the chain-wide limit of the vault
// settings, lowered to what the signing device takes.
export function getTronBulkSendMaxTransfersPerTx({
  maxTransfersPerTx,
  deviceType,
  isNativeToken,
  isSameAmount,
}: {
  maxTransfersPerTx: number | undefined;
  deviceType: IDeviceType | undefined;
  isNativeToken: boolean;
  isSameAmount: boolean;
}): number | undefined {
  if (!deviceType || !CLASSIC_DEVICE_TYPES.has(deviceType)) {
    return maxTransfersPerTx;
  }
  const deviceMax = getClassicMaxTransfersPerTx({
    isNativeToken,
    isSameAmount,
  });
  return maxTransfersPerTx ? Math.min(maxTransfersPerTx, deviceMax) : deviceMax;
}

export type ITronContractCallParameter = { type: string; value: unknown };

const toEvmAddressHex = (address: unknown) =>
  TronWeb.utils.address.toHex(address as string).replace(/^41/, '0x');

// Call data of a contract call, encoded the way TronWeb's
// transactionBuilder.triggerSmartContract encodes it on the server: base58
// addresses become EVM hex, tuple members are passed as they are.
export function encodeTronContractCallData({
  methodSignature,
  parameters,
}: {
  methodSignature: string;
  parameters: ITronContractCallParameter[];
}): string {
  const values = parameters.map(({ type, value }) => {
    if (type === 'address') {
      return toEvmAddressHex(value);
    }
    if (type === 'address[]') {
      return (value as unknown[]).map(toEvmAddressHex);
    }
    return value;
  });
  const selector = TronWeb.utils.ethersUtils
    .keccak256(Buffer.from(methodSignature, 'utf-8'))
    .slice(2, 10);
  const encoded = defaultAbiCoder.encode(
    parameters.map(({ type }) => type),
    values,
  );
  return `${selector}${encoded.slice(2)}`;
}

const isSameTronAddress = (a: string | undefined, b: string) =>
  Boolean(a) &&
  TronWeb.utils.address.toHex(a as string).toLowerCase() ===
    TronWeb.utils.address.toHex(b).toLowerCase();

// The one contract of the tx, when it is of the type that was asked for.
function getTronTxContract(transaction: Types.Transaction, type: string) {
  const contracts = transaction?.raw_data?.contract;
  const contract =
    Array.isArray(contracts) && contracts.length === 1
      ? contracts[0]
      : undefined;
  return contract?.type === type ? contract : undefined;
}

// The txID is the digest that gets signed: it has to be the hash of the
// fields the tx shows.
function isTxIDOfTronTx(transaction: Types.Transaction): boolean {
  try {
    return TronWeb.utils.transaction.txCheck(transaction);
  } catch {
    // A tx that cannot be serialized has no digest to stand for
    return false;
  }
}

function throwTronTxMismatch(mismatch: string | undefined) {
  if (mismatch) {
    throw new OneKeyLocalError(
      `The transaction built by the server does not match the request: ${mismatch}`,
    );
  }
}

type ITronContractCallRequest = {
  from: string;
  contractAddress: string;
  methodSignature: string;
  parameters: ITronContractCallParameter[];
  // sun
  callValue?: string;
  // sun; the limit the request named. Never read from the tx it is checked
  // against.
  feeLimit: number;
};

// What sets the tx apart from the contract call that was asked for, if
// anything does.
function getTronContractCallTxMismatch({
  transaction,
  from,
  contractAddress,
  methodSignature,
  parameters,
  callValue,
  feeLimit,
}: ITronContractCallRequest & {
  transaction: Types.Transaction;
}): string | undefined {
  const contract = getTronTxContract(transaction, 'TriggerSmartContract');
  if (!contract) {
    return 'contract type';
  }
  const call = contract.parameter?.value as
    | Partial<Types.TriggerSmartContract>
    | undefined;
  if (!isSameTronAddress(call?.owner_address, from)) {
    return 'sender';
  }
  if (!isSameTronAddress(call?.contract_address, contractAddress)) {
    return 'contract address';
  }
  if (!new BigNumber(call?.call_value ?? 0).isEqualTo(callValue ?? 0)) {
    return 'amount';
  }
  if (call?.call_token_value || call?.token_id) {
    return 'token amount';
  }
  if (
    (call?.data ?? '').toLowerCase() !==
    encodeTronContractCallData({ methodSignature, parameters }).toLowerCase()
  ) {
    return 'call data';
  }
  // A tx that runs out of time burns its whole fee limit, so a higher one
  // is a higher loss.
  if (Number(transaction.raw_data.fee_limit) !== feeLimit) {
    return 'fee limit';
  }
  return isTxIDOfTronTx(transaction) ? undefined : 'transaction id';
}

// Throws unless the tx is the contract call that was asked for. The wallet
// proxy builds the tx and a software wallet signs its txID as it comes, so
// both what the tx does and what its txID stands for are checked against
// the request made here.
export function assertTronContractCallTx(
  params: ITronContractCallRequest & { transaction: Types.Transaction },
) {
  throwTronTxMismatch(getTronContractCallTxMismatch(params));
}

type ITronTransferRequest = {
  from: string;
  to: string;
  // sun
  amount: string;
};

function getTronTransferTxMismatch({
  transaction,
  from,
  to,
  amount,
}: ITronTransferRequest & {
  transaction: Types.Transaction;
}): string | undefined {
  const contract = getTronTxContract(transaction, 'TransferContract');
  if (!contract) {
    return 'contract type';
  }
  const transfer = contract.parameter?.value as
    | Partial<Types.TransferContract>
    | undefined;
  if (!isSameTronAddress(transfer?.owner_address, from)) {
    return 'sender';
  }
  if (!isSameTronAddress(transfer?.to_address, to)) {
    return 'recipient';
  }
  if (!new BigNumber(transfer?.amount ?? 0).isEqualTo(amount)) {
    return 'amount';
  }
  return isTxIDOfTronTx(transaction) ? undefined : 'transaction id';
}

// The same check for a TRX transfer.
export function assertTronTransferTx(
  params: ITronTransferRequest & { transaction: Types.Transaction },
) {
  throwTronTxMismatch(getTronTransferTxMismatch(params));
}
