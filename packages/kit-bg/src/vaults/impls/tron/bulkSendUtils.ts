import { defaultAbiCoder } from '@ethersproject/abi';
import { EDeviceType } from '@onekeyfe/hd-shared';
import BigNumber from 'bignumber.js';
import TronWeb from 'tronweb';

import { isVerifiedTronTx } from '@onekeyhq/core/src/chains/tron/verifiedTx';
import type { IVerifiedTronTx } from '@onekeyhq/core/src/chains/tron/verifiedTx';
import {
  TRON_DEFAULT_FEE_LIMIT,
  TRON_MAX_FEE_LIMIT,
  tronRentalRecipientsMainnet,
  tronRentalRecipientsTestnet,
  tronTokenAddressMainnet,
  tronTokenAddressTestnet,
  tronTokenDecimals,
} from '@onekeyhq/shared/src/consts/chainConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { isProtocolV2ProductType } from '@onekeyhq/shared/src/utils/hardwareDeviceTypes';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import {
  ETronResourceRentalPayType,
  type ITronResourceRentalInfo,
} from '@onekeyhq/shared/types/fee';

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

// Firmware of Classic, Classic 1S and Classic Pure takes at most this many
// bytes of contract call data (TronTriggerSmartContract.data max_size) and
// answers a longer call with "bytes overflow".
const CLASSIC_MAX_CALL_DATA_BYTES = 2048;
const CLASSIC_DEVICE_TYPES = new Set<IDeviceType>([
  EDeviceType.Classic,
  EDeviceType.Classic1s,
  EDeviceType.ClassicPure,
]);

// Mini firmware accepts the same 2048 bytes but packs the contract call into
// a 1024-byte buffer without checking its end (pack_contract in
// legacy/firmware/tron.c). The buffer holds the owner and contract address
// fields (23 bytes each), the header of the data field (3), the call data
// and, when TRX goes along, the call value field. Longer call data is written
// past the buffer, so a few bytes at its end stay unused.
const MINI_CONTRACT_BUFFER_BYTES = 1024;
const MINI_CONTRACT_FIELDS_BYTES = 49;
const MINI_BUFFER_HEADROOM_BYTES = 8;

// The call value field of a call that sends TRX along: a tag and up to 10
// bytes of varint.
const CALL_VALUE_FIELD_BYTES = 11;

// Pro 2 and Neo firmware keeps 2048 bytes of contract call data as well, but
// drops the rest without an error (decode_bytes_field in
// protobuf_msg_decode.c), so the device would sign another tx than the one
// the app broadcasts.
const PROTOCOL_V2_MAX_CALL_DATA_BYTES = 2048;
// They also take a message as one frame. A frame holds at most 4200 bytes
// over USB and 2048 over Bluetooth (PROTOCOL_V2_FRAME_MAX_BYTES and
// PROTOCOL_V2_BLE_FRAME_MAX_BYTES of @onekeyfe/hd-transport), and the SDK
// refuses a larger one with "Protocol V2 frame too large for transport".
const PROTOCOL_V2_USB_FRAME_MAX_BYTES = 4200;
const PROTOCOL_V2_BLE_FRAME_MAX_BYTES = 2048;
// What a TronSignTx frame carries around the call data: frame header, path,
// block reference, expiration, timestamp, fee limit, contract address and
// call value. 111 to 116 bytes as the SDK encodes a bulk send, 130 with the
// longest path, fee limit and call value.
const PROTOCOL_V2_SIGN_TX_FRAME_OVERHEAD_BYTES = 144;

// Pro, Touch and Classic answer a signing call with the signature and the
// whole tx they signed (TronSignedTx.serialized_tx). Over Bluetooth the
// answer goes through the Bluetooth chip, which holds less than the device
// takes in: a larger tx is confirmed and signed on the device, the answer
// never arrives and the app keeps waiting. USB has no such step.
// The Bluetooth chip of a Pro drops an answer longer than its 3072-byte
// buffer less 3 (spi_read_data in bluetooth-firmware-pro). That is 43
// recipients of different amounts, which is also the most QA got signed.
const PRO_BLE_MAX_SIGNED_TX_RESPONSE_BYTES = 3069;
// For Touch and Classic the hardware team puts the chip's limit near 1024
// bytes. The largest answer QA got through on either is the one to a
// sendTRC20 call with 10 recipients.
const TOUCH_BLE_MAX_SIGNED_TX_RESPONSE_BYTES = 956;
const BLE_MAX_SIGNED_TX_RESPONSE_BYTES = new Map<IDeviceType, number>([
  [EDeviceType.Pro, PRO_BLE_MAX_SIGNED_TX_RESPONSE_BYTES],
  [EDeviceType.Touch, TOUCH_BLE_MAX_SIGNED_TX_RESPONSE_BYTES],
  [EDeviceType.Classic, TOUCH_BLE_MAX_SIGNED_TX_RESPONSE_BYTES],
]);
// What a TronSignedTx answer carries around the call data: the signature
// field (67), the header of the serialized tx field (3) and the tx fields
// other than the call data and the call value (146 with the highest fee
// limit).
const SIGNED_TX_RESPONSE_OVERHEAD_BYTES = 216;

// The largest call QA got signed on a Keystone 3 Pro over USB: sendTRC20 to 7
// recipients (100 + 64 * 7 bytes). What sets the limit is not known.
const KEYSTONE_MAX_CALL_DATA_BYTES = 548;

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

// Whether the device takes another tx size over Bluetooth than over USB.
export function isTronBulkSendLimitPerLink(
  deviceType: IDeviceType | undefined,
): boolean {
  return (
    isProtocolV2ProductType(deviceType) ||
    (deviceType !== undefined &&
      BLE_MAX_SIGNED_TX_RESPONSE_BYTES.has(deviceType))
  );
}

// Call data the signing device takes, undefined when it sets no limit below
// the chain limit.
function getDeviceMaxCallDataBytes({
  deviceType,
  vendor,
  isDeviceOnUsb,
  isNativeToken,
}: {
  deviceType: IDeviceType | undefined;
  vendor: EHardwareVendor | undefined;
  isDeviceOnUsb: boolean;
  isNativeToken: boolean;
}): number | undefined {
  const callValueBytes = isNativeToken ? CALL_VALUE_FIELD_BYTES : 0;
  if (vendor === EHardwareVendor.keystone) {
    return KEYSTONE_MAX_CALL_DATA_BYTES - callValueBytes;
  }
  if (!deviceType) {
    return undefined;
  }
  if (deviceType === EDeviceType.Mini) {
    return (
      MINI_CONTRACT_BUFFER_BYTES -
      MINI_CONTRACT_FIELDS_BYTES -
      callValueBytes -
      MINI_BUFFER_HEADROOM_BYTES
    );
  }
  if (isProtocolV2ProductType(deviceType)) {
    const frameMaxBytes = isDeviceOnUsb
      ? PROTOCOL_V2_USB_FRAME_MAX_BYTES
      : PROTOCOL_V2_BLE_FRAME_MAX_BYTES;
    return Math.min(
      PROTOCOL_V2_MAX_CALL_DATA_BYTES,
      frameMaxBytes - PROTOCOL_V2_SIGN_TX_FRAME_OVERHEAD_BYTES,
    );
  }
  const classicMaxBytes = CLASSIC_DEVICE_TYPES.has(deviceType)
    ? CLASSIC_MAX_CALL_DATA_BYTES
    : undefined;
  const bleMaxResponseBytes = isDeviceOnUsb
    ? undefined
    : BLE_MAX_SIGNED_TX_RESPONSE_BYTES.get(deviceType);
  if (bleMaxResponseBytes === undefined) {
    return classicMaxBytes;
  }
  const bleMaxBytes =
    bleMaxResponseBytes - SIGNED_TX_RESPONSE_OVERHEAD_BYTES - callValueBytes;
  return classicMaxBytes === undefined
    ? bleMaxBytes
    : Math.min(classicMaxBytes, bleMaxBytes);
}

// Recipients whose call data fits the given size.
// sendTRC20(address,(address,uint256)[]): 100 + 64n bytes
// sendTRC20SameAmount(address,address[],uint256): 132 + 32n bytes
// sendTRX((address,uint256)[]): 68 + 64n bytes
// sendTRXSameAmount(address[],uint256): 100 + 32n bytes
// The ViaContract variants take the same arguments.
function getMaxTransfersOfCallData({
  maxCallDataBytes,
  isNativeToken,
  isSameAmount,
}: {
  maxCallDataBytes: number;
  isNativeToken: boolean;
  isSameAmount: boolean;
}): number {
  // Array offset and length, the token unless native, the shared amount
  const headWords = 2 + (isNativeToken ? 0 : 1) + (isSameAmount ? 1 : 0);
  const bytesPerTransfer = isSameAmount ? ABI_WORD_BYTES : ABI_WORD_BYTES * 2;
  return Math.floor(
    (maxCallDataBytes - ABI_SELECTOR_BYTES - headWords * ABI_WORD_BYTES) /
      bytesPerTransfer,
  );
}

// Max recipients of one bulk send tx: the chain-wide limit of the vault
// settings, lowered to what the signing device takes.
export function getTronBulkSendMaxTransfersPerTx({
  maxTransfersPerTx,
  deviceType,
  vendor,
  isDeviceOnUsb = false,
  isNativeToken,
  isSameAmount,
}: {
  maxTransfersPerTx: number | undefined;
  deviceType: IDeviceType | undefined;
  // Maker of the signing device
  vendor?: EHardwareVendor;
  // Whether a device that also has Bluetooth signs over USB. Unknown counts
  // as Bluetooth, the link that takes less.
  isDeviceOnUsb?: boolean;
  isNativeToken: boolean;
  isSameAmount: boolean;
}): number | undefined {
  const maxCallDataBytes = getDeviceMaxCallDataBytes({
    deviceType,
    vendor,
    isDeviceOnUsb,
    isNativeToken,
  });
  if (maxCallDataBytes === undefined) {
    return maxTransfersPerTx;
  }
  const deviceMax = getMaxTransfersOfCallData({
    maxCallDataBytes,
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
    .keccak256(Buffer.from(methodSignature.replace(/\s/g, ''), 'utf-8'))
    .slice(2, 10);
  const encoded = defaultAbiCoder.encode(
    parameters.map(({ type }) => type),
    values,
  );
  return `${selector}${encoded.slice(2)}`;
}

// The same bytes can be written with or without 0x and in either case. This is
// the one form they are decoded in: 0x and lower case. TronWeb reads 0X as
// bytes of the call, not as a prefix, so it is not taken for one here either.
export function normalizeTronCallData(data: string | undefined): string {
  return `0x${(data ?? '').replace(/^0x/, '').toLowerCase()}`;
}

export const isSameTronAddress = (a: string | undefined, b: string) =>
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
  // sun
  callValue?: string;
  // sun; the limit the request named. Never read from the tx it is checked
  // against.
  feeLimit: number;
} & (
  | { methodSignature: string; parameters: ITronContractCallParameter[] }
  // A call that was asked for by its data: hex without 0x
  | { data: string }
);

// What sets the tx apart from the contract call that was asked for, if
// anything does.
function getTronContractCallTxMismatch({
  transaction,
  from,
  contractAddress,
  callValue,
  feeLimit,
  ...request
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
  const data =
    'data' in request ? request.data : encodeTronContractCallData(request);
  if ((call?.data ?? '').toLowerCase() !== data.toLowerCase()) {
    return 'call data';
  }
  // A tx that runs out of time burns its whole fee limit, so a higher one
  // is a higher loss.
  if (Number(transaction.raw_data.fee_limit) !== feeLimit) {
    return 'fee limit';
  }
  return isVerifiedTronTx(transaction) ? undefined : 'transaction id';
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
  return isVerifiedTronTx(transaction) ? undefined : 'transaction id';
}

// The same check for a TRX transfer.
export function assertTronTransferTx(
  params: ITronTransferRequest & { transaction: Types.Transaction },
) {
  throwTronTxMismatch(getTronTransferTxMismatch(params));
}

export type ITronRentalPayment = {
  from: string;
  // The TRC-20 contract that is paid with, undefined for TRX
  tokenAddress: string | undefined;
  // In the smallest unit of the currency
  maxAmount: string;
  // Who may be paid, anyone when empty
  recipients: string[];
};

// What a rental may cost and in which currency: what the confirm page showed
// for it.
export function getTronRentalPayment({
  rentalInfo,
  from,
  isTestnet,
}: {
  rentalInfo: ITronResourceRentalInfo;
  from: string;
  isTestnet: boolean;
}): ITronRentalPayment {
  const { payType, payTokenInfo, isSwapTrxEnabled } = rentalInfo;
  const symbol = payTokenInfo?.symbol ?? '';
  const tokenAddress = (
    isTestnet ? tronTokenAddressTestnet : tronTokenAddressMainnet
  )[symbol];
  const isPaidInTrx = tokenAddress === 'native';
  const quote =
    payType === ETronResourceRentalPayType.Token && !isSwapTrxEnabled
      ? payTokenInfo?.payTxFeeAmount
      : payTokenInfo?.totalAmount;
  const decimals = tronTokenDecimals[symbol];
  const maxAmount = new BigNumber(quote ?? NaN).shiftedBy(decimals ?? 0);
  if (
    !tokenAddress ||
    decimals === undefined ||
    isPaidInTrx !== (payType === ETronResourceRentalPayType.Native) ||
    !maxAmount.isFinite() ||
    !maxAmount.gt(0)
  ) {
    throw new OneKeyLocalError(
      'The energy rental has no quote its payment can be checked against',
    );
  }
  return {
    from,
    tokenAddress: isPaidInTrx ? undefined : tokenAddress,
    maxAmount: maxAmount.toFixed(),
    recipients: isTestnet
      ? tronRentalRecipientsTestnet
      : tronRentalRecipientsMainnet,
  };
}

// transfer(address,uint256): the address takes the last 20 bytes of its word,
// with or without the 41 that TRON puts in front.
const TRC20_TRANSFER_DATA_PATTERN =
  /^a9059cbb0{22}(?:00|41)([0-9a-f]{40})([0-9a-f]{64})$/i;

// What sets the tx apart from a payment within the quote, if anything does.
function getTronRentalPaymentTxMismatch(
  transaction: Types.Transaction,
  { from, tokenAddress, maxAmount, recipients }: ITronRentalPayment,
): string | undefined {
  const contract = getTronTxContract(
    transaction,
    tokenAddress ? 'TriggerSmartContract' : 'TransferContract',
  );
  if (!contract) {
    return 'contract type';
  }
  let owner: string | undefined;
  let recipient: string | undefined;
  let amount: BigNumber;
  if (tokenAddress) {
    const call = contract.parameter?.value as
      | Partial<Types.TriggerSmartContract>
      | undefined;
    if (!isSameTronAddress(call?.contract_address, tokenAddress)) {
      return 'contract address';
    }
    if (call?.call_value || call?.call_token_value || call?.token_id) {
      return 'token amount';
    }
    const [, to, value] =
      TRC20_TRANSFER_DATA_PATTERN.exec(call?.data ?? '') ?? [];
    if (!to) {
      return 'call data';
    }
    owner = call?.owner_address;
    recipient = `41${to}`;
    amount = new BigNumber(value, 16);
  } else {
    const transfer = contract.parameter?.value as
      | Partial<Types.TransferContract>
      | undefined;
    owner = transfer?.owner_address;
    recipient = transfer?.to_address;
    amount = new BigNumber(transfer?.amount ?? NaN);
  }
  if (!isSameTronAddress(owner, from)) {
    return 'sender';
  }
  if (
    recipients.length > 0 &&
    !recipients.some((address) => isSameTronAddress(recipient, address))
  ) {
    return 'recipient';
  }
  // An amount or a quote that is no number is never within the other
  if (!amount.lte(maxAmount)) {
    return 'amount';
  }
  return isVerifiedTronTx(transaction) ? undefined : 'transaction id';
}

declare const tronRentalPaymentTx: unique symbol;

// A payment that was held against its quote: the only tx a rental is signed
// with.
export type ITronRentalPaymentTx = IVerifiedTronTx & {
  readonly [tronRentalPaymentTx]: true;
};

// Returns the tx as one that may be signed, throws unless it pays for the
// rental within the quote.
export function checkTronRentalPaymentTx({
  transaction,
  payment,
}: {
  transaction: Types.Transaction;
  payment: ITronRentalPayment;
}): ITronRentalPaymentTx {
  throwTronTxMismatch(getTronRentalPaymentTxMismatch(transaction, payment));
  return transaction as ITronRentalPaymentTx;
}
