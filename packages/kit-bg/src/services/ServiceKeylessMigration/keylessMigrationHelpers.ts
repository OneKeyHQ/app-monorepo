import BigNumber from 'bignumber.js';

import { calculateFeeForSend } from '@onekeyhq/shared/src/utils/feeUtils';
import type { IFeeInfoUnit } from '@onekeyhq/shared/types/fee';
import {
  EKeylessMigrationItemStatus,
  type IKeylessMigrationAssetItem,
  type IKeylessMigrationChainPlan,
  type IKeylessMigrationProgress,
  type IKeylessNonDirectHoldingsSummary,
} from '@onekeyhq/shared/types/keylessMigration';

// 15% safety buffer for emergency native gas top-up so volatile gas fees do not
// leave the user short again right after topping up.
export const EMERGENCY_NATIVE_GAS_SAFETY_MULTIPLIER = new BigNumber('1.15');

export function buildKeylessMigrationGroupKey(params: {
  networkId: string;
  sourceAccountId: string;
}): string {
  return `${params.networkId}::${params.sourceAccountId}`;
}

/**
 * Anti-deadlock ordering within the same `(networkId, sourceAccountId)` group:
 * 1. All non-native tokens come first (sorted deterministically by fiat value desc, then symbol asc).
 * 2. The native gas token is ALWAYS placed last and flagged `isNativeMaxSweep: true`.
 */
export function sortChainMigrationItems(
  items: IKeylessMigrationAssetItem[],
): IKeylessMigrationAssetItem[] {
  return items
    .toSorted((a, b) => {
      if (a.isNative !== b.isNative) {
        return a.isNative ? 1 : -1;
      }
      const fiatDiff = new BigNumber(b.fiatValue || '0').comparedTo(
        new BigNumber(a.fiatValue || '0'),
      );
      if (fiatDiff && fiatDiff !== 0) {
        return fiatDiff;
      }
      return a.symbol.localeCompare(b.symbol);
    })
    .map((item) => ({
      ...item,
      isNativeMaxSweep: item.isNative,
    }));
}

/**
 * Extracts a single fee preset unit from a `serviceGas.estimateFee` result
 * (prefers medium preset index 1 when multiple presets are returned, else 0).
 */
export function extractDefaultFeeInfoUnit(
  feeResult:
    | {
        common: IFeeInfoUnit['common'];
        gas?: IFeeInfoUnit['gas'][];
        gasEIP1559?: IFeeInfoUnit['gasEIP1559'][];
        feeUTXO?: IFeeInfoUnit['feeUTXO'][];
        feeTron?: IFeeInfoUnit['feeTron'][];
        feeSol?: IFeeInfoUnit['feeSol'][];
        feeCkb?: IFeeInfoUnit['feeCkb'][];
        feeAlgo?: IFeeInfoUnit['feeAlgo'][];
        feeDot?: IFeeInfoUnit['feeDot'][];
        feeBudget?: IFeeInfoUnit['feeBudget'][];
        feeNeoN3?: IFeeInfoUnit['feeNeoN3'][];
        feeStarknet?: IFeeInfoUnit['feeStarknet'][];
      }
    | undefined,
): IFeeInfoUnit | undefined {
  if (!feeResult?.common) {
    return undefined;
  }
  const pick = <T>(arr?: T[]): T | undefined => {
    if (!arr?.length) return undefined;
    return arr[1] ?? arr[0];
  };
  return {
    common: feeResult.common,
    gas: pick(feeResult.gas),
    gasEIP1559: pick(feeResult.gasEIP1559),
    feeUTXO: pick(feeResult.feeUTXO),
    feeTron: pick(feeResult.feeTron),
    feeSol: pick(feeResult.feeSol),
    feeCkb: pick(feeResult.feeCkb),
    feeAlgo: pick(feeResult.feeAlgo),
    feeDot: pick(feeResult.feeDot),
    feeBudget: pick(feeResult.feeBudget),
    feeNeoN3: pick(feeResult.feeNeoN3),
    feeStarknet: pick(feeResult.feeStarknet),
  };
}

export function estimateNativeFeeFromUnit(
  feeInfoUnit: IFeeInfoUnit | undefined,
): string {
  if (!feeInfoUnit) {
    return '0';
  }
  try {
    const { totalNative } = calculateFeeForSend({
      feeInfo: feeInfoUnit,
      nativeTokenPrice: feeInfoUnit.common?.nativeTokenPrice ?? 0,
    });
    const bn = new BigNumber(totalNative);
    return bn.isFinite() && bn.gt(0) ? bn.toFixed() : '0';
  } catch {
    return '0';
  }
}

/**
 * Computes the exact minimal emergency native gas amount needed to unblock
 * non-native token transfers when native balance < estimatedTotalGasNative and
 * neither Gas Account nor TRON energy subsidy is available.
 */
export function computeRequiredEmergencyNativeGasAmount(params: {
  estimatedTotalGasNative: string;
  currentNativeBalance: string;
  decimals?: number;
}): string {
  const estimated = new BigNumber(params.estimatedTotalGasNative || '0');
  const current = new BigNumber(params.currentNativeBalance || '0');
  const deficit = estimated.minus(current);
  if (!deficit.isFinite() || deficit.lte(0)) {
    return '0';
  }
  const precision = Math.min(Math.max(params.decimals ?? 6, 2), 8);
  return deficit
    .multipliedBy(EMERGENCY_NATIVE_GAS_SAFETY_MULTIPLIER)
    .decimalPlaces(precision, BigNumber.ROUND_CEIL)
    .toFixed();
}

/**
 * Recomputes max transferable native balance after deducting the estimated
 * native sweep transaction fee. Returns '0' if remaining balance is <= fee.
 */
export function computeNativeMaxSweepAmount(params: {
  latestNativeBalance: string;
  estimatedFeeNative: string;
  decimals: number;
}): string {
  const balance = new BigNumber(params.latestNativeBalance || '0');
  const fee = new BigNumber(params.estimatedFeeNative || '0');
  const transferable = balance.minus(fee);
  if (!transferable.isFinite() || transferable.lte(0)) {
    return '0';
  }
  return transferable
    .decimalPlaces(Math.max(params.decimals, 0), BigNumber.ROUND_DOWN)
    .toFixed();
}

export function createEmptyNonDirectHoldingsSummary(): IKeylessNonDirectHoldingsSummary {
  return {
    defiFiatValue: '0',
    defiPositionCount: 0,
    perpsEquityUsd: '0',
    nftCount: 0,
    hasAny: false,
  };
}

export function summarizeProgressCounts(
  items: IKeylessMigrationAssetItem[],
): Pick<
  IKeylessMigrationProgress,
  | 'totalCount'
  | 'completedCount'
  | 'succeededCount'
  | 'failedCount'
  | 'skippedCount'
> {
  let succeededCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  for (const item of items) {
    if (item.status === EKeylessMigrationItemStatus.Succeeded) {
      succeededCount += 1;
    } else if (item.status === EKeylessMigrationItemStatus.Failed) {
      failedCount += 1;
    } else if (item.status === EKeylessMigrationItemStatus.Skipped) {
      skippedCount += 1;
    }
  }
  return {
    totalCount: items.length,
    completedCount: succeededCount + failedCount + skippedCount,
    succeededCount,
    failedCount,
    skippedCount,
  };
}

export function sumTotalFiatValue(
  items: Array<Pick<IKeylessMigrationAssetItem, 'fiatValue'>>,
): string {
  return items
    .reduce(
      (acc, item) => acc.plus(new BigNumber(item.fiatValue || '0')),
      new BigNumber(0),
    )
    .toFixed(2);
}

export function flattenChainPlans(
  chains: IKeylessMigrationChainPlan[],
): IKeylessMigrationAssetItem[] {
  return chains.flatMap((chain) => chain.items);
}
