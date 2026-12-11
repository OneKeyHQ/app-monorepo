import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import {
  EFeeType,
  type IFeeInfoUnit,
  type IFeeStarknet,
  type IGasEIP1559,
  type IGasLegacy,
} from '@onekeyhq/shared/types/fee';

type IPresetMultiTxFee = {
  gas?: IGasLegacy[];
  gasEIP1559?: IGasEIP1559[];
  feeStarknet?: IFeeStarknet[];
};

// The preset a pick stands for: the one picked, or the first where the estimate doesn't offer it. A network's default pick
// can be its second level while the estimate gives only one, and the custom fee then takes the second place.
export function getPickedPresetIndex(
  items: { type: EFeeType }[],
  presetIndex: number,
) {
  const item = items[presetIndex];
  return item && item.type !== EFeeType.Custom ? presetIndex : 0;
}

export function buildPresetMultiTxsFee(unsignedTxs: IUnsignedTxPro[]) {
  if (unsignedTxs.length <= 1) {
    return undefined;
  }

  const feeInfos = unsignedTxs.map((unsignedTx) => unsignedTx.feeInfo);

  if (feeInfos.some((feeInfo) => !feeInfo?.common)) {
    return undefined;
  }

  const common = (feeInfos[0] as IFeeInfoUnit).common;
  const txFees: IPresetMultiTxFee[] = feeInfos.map((feeInfo) => ({
    gas: feeInfo?.gas ? [feeInfo.gas] : undefined,
    gasEIP1559: feeInfo?.gasEIP1559 ? [feeInfo.gasEIP1559] : undefined,
    feeStarknet: feeInfo?.feeStarknet ? [feeInfo.feeStarknet] : undefined,
  }));

  if (txFees.some((fee) => !fee.gas && !fee.gasEIP1559 && !fee.feeStarknet)) {
    return undefined;
  }

  return {
    common,
    txFees,
  };
}
