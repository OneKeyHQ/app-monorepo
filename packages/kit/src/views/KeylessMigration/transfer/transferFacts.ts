import BigNumber from 'bignumber.js';

import {
  computeApprovedMaxFee,
  isMigrationSponsored,
  isMigrationSubmitted,
  migrationFeeRisk,
  migrationNetAsset,
  migrationSelfPay,
} from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import {
  type IMigrationStage,
  migrationBlock,
} from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import {
  type IKeylessMigrationAssetItem as IAsset,
  EKeylessMigrationItemStatus as Status,
} from '@onekeyhq/shared/types/keylessMigration';

import { formatPreviewValue } from '../migrationPreview';

import type { ITransferCopy } from './transferCopy';

export type ITransferAsset = IAsset & { previousFailure?: IAsset };

export function transferReceipt(item: IAsset, copy: ITransferCopy) {
  // A hash derived during signing is not evidence of a broadcast.
  if (item.status === Status.Signed) return { value: copy.simulated };
  if (item.status !== Status.Succeeded) return undefined;
  const txid = item.txid?.trim() || undefined;
  return { txid, value: txid ?? '--' };
}

export function transferReason(item: ITransferAsset, stage: IMigrationStage) {
  if (isMigrationSubmitted(item)) return 'submitted';
  if (item.status === Status.Failed || item.previousFailure) return 'failed';
  const block = migrationBlock(item);
  if (block) return block;
  if (stage === 'preview') return 'placeholder';
  if (stage === 'executing' || stage === 'paused') {
    switch (item.status) {
      case Status.Broadcasting:
        return 'broadcasting';
      case Status.Confirming:
        return 'confirming';
      case Status.Signing:
        return 'signing';
      case Status.Building:
        return 'building';
      default:
        return 'waiting';
    }
  }
  if (item.estimatedFeeNative === undefined) {
    if (item.status === Status.Building) return 'estimating';
    if (stage === 'estimating') return 'waiting';
    return 'placeholder';
  }
  const risk = migrationFeeRisk(item);
  if (risk === 'uneconomic') return risk;
  if (risk) return 'unpriced';
  if (isMigrationSponsored(item)) return 'sponsored';
  return 'fee';
}

export function transferExplanation(
  row: ITransferAsset,
  stage: IMigrationStage,
  copy: ITransferCopy,
) {
  const item = row.previousFailure ?? row;
  switch (transferReason(row, stage)) {
    case 'unpriced':
      return migrationFeeRisk(row) === 'assetUnpriced'
        ? copy.noPrice
        : copy.noFeePrice;
    case 'estimateFailed':
      return copy.estimateHelp;
    case 'low':
      return copy.lowHelp;
    case 'insufficient':
      return copy.insufficientHelp;
    case 'sponsored':
      return copy.subsidyHelp;
    case 'uneconomic':
      return copy.feeLoss;
    case 'failed':
      return item.failureReason
        ? copy.failure[item.failureReason]
        : item.errorMessage || copy.failed;
    case 'submitted':
      return undefined;
    default:
      return copy.feeHelp;
  }
}

export function shortTransferNumber(input: string) {
  const amount = new BigNumber(input);
  if (!amount.isFinite()) return '--';
  if (amount.gte('1e12')) return `${amount.shiftedBy(-12).toFixed(2)}T`;
  if (amount.gte('1e9')) return `${amount.shiftedBy(-9).toFixed(2)}B`;
  if (amount.gte('1e6')) return `${amount.shiftedBy(-6).toFixed(2)}M`;
  if (amount.gt(0) && amount.lt('0.00000001')) return '<0.00000001';
  return amount
    .precision(9, BigNumber.ROUND_DOWN)
    .decimalPlaces(9, BigNumber.ROUND_DOWN)
    .toFormat();
}

export function compactTransferFiat(value: string | BigNumber) {
  const amount = new BigNumber(value);
  if (amount.isZero()) return '$0.00';
  return amount.gte('1e6')
    ? `$${shortTransferNumber(amount.toFixed())}`
    : formatPreviewValue(amount);
}

// A missing price contributes zero to a sum, but is not a $0 valuation.
export function formatAssetEstimate(value: BigNumber | undefined) {
  return value?.gt(0) ? `≈ ${compactTransferFiat(value)}` : '≈ --';
}

export function amountForStage(item: IAsset, stage: IMigrationStage) {
  if (stage === 'ready' || stage === 'estimating')
    return migrationNetAsset(item);
  return item;
}

export function getApprovedFeeCapDisplay(item: IAsset) {
  if (isMigrationSponsored(item)) return undefined;
  const selfPay = migrationSelfPay(item);
  if (!selfPay || selfPay.isZero()) return undefined;
  const computed = computeApprovedMaxFee(item);
  const maxNative = item.approvedMaxFeeNative ?? computed?.approvedMaxFeeNative;
  const maxFiatRaw = item.approvedMaxFeeFiat ?? computed?.approvedMaxFeeFiat;
  const maxFiat =
    maxFiatRaw && new BigNumber(maxFiatRaw).gt(0) ? maxFiatRaw : undefined;
  return maxNative ? { maxNative, maxFiat } : undefined;
}
