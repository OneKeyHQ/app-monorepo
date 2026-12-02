import { EDeviceType } from '@onekeyfe/hd-shared';
import BigNumber from 'bignumber.js';

import {
  TRON_DEFAULT_FEE_LIMIT,
  TRON_MAX_FEE_LIMIT,
} from '@onekeyhq/shared/src/consts/chainConsts';

import type { IDeviceType } from '@onekeyfe/hd-core';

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
