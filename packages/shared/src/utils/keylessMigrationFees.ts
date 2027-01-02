import BigNumber from 'bignumber.js';

import {
  type IKeylessMigrationAssetItem as IAsset,
  type IMigrationApprovedFeeCap,
  type IMigrationFailure,
  type IMigrationFeeRisk,
  EKeylessMigrationItemStatus as Status,
} from '../../types/keylessMigration';

import networkUtils from './networkUtils';

// The scanner also uses "0" when a quote is missing.
export function positiveValue(value?: string) {
  const amount = new BigNumber(value ?? '0');
  return amount.isFinite() && amount.gt(0) ? amount : undefined;
}

const MIN_FEE_BUFFER_FIAT = new BigNumber('0.10');
const MAX_FEE_BUFFER_FIAT = new BigNumber('2');
const FEE_BUFFER_RATIO = new BigNumber('0.25');
const UNPRICED_FEE_CAP_MULTIPLIER = new BigNumber('1.25');

export type IApprovedMaxFeeOptions = {
  fixedFeeNative?: string;
  feeDecimals?: number;
  nativeTokenPrice?: number | string;
};

export type IApprovedMaxFeeResult = {
  approvedMaxFeeNative: string;
  approvedMaxFeeFiat?: string;
};

export function isMigrationSubmitted(row: IAsset) {
  return row.status === Status.Succeeded || row.status === Status.Signed;
}

export function migrationFundingKey(row: IAsset) {
  const address = networkUtils.isEvmNetwork(row)
    ? row.sourceAddress?.toLowerCase()
    : row.sourceAddress;
  return [row.networkId, address || row.sourceAccountId].join('|');
}

export function isMigrationSponsored(row: IAsset) {
  return row.payer === 'gasAccount' || !!row.usesTronEnergySubsidy;
}

export function migrationSelfPay(row: IAsset) {
  if (isMigrationSponsored(row)) return new BigNumber(0);
  const fee = new BigNumber(row.estimatedFeeNative ?? '');
  return fee.isFinite() && !fee.isNegative() ? fee : undefined;
}

// Zero and missing prices are different. A free quote requires no conversion.
export function migrationFeeRisk(row: IAsset): IMigrationFeeRisk | undefined {
  if (row.isNative) return undefined;
  const value = positiveValue(row.fiatValue);
  if (!value) return 'assetUnpriced';
  const cost = migrationSelfPay(row);
  if (cost?.isZero()) return undefined;
  const fee = positiveValue(row.estimatedFeeFiat);
  if (!cost || !fee) return 'feeUnpriced';
  return fee.gte(value) ? 'uneconomic' : undefined;
}

export function computeApprovedMaxFee(
  row: IAsset,
  options?: IApprovedMaxFeeOptions,
): IApprovedMaxFeeResult | undefined {
  const selfPay = migrationSelfPay(row);
  if (!selfPay) return undefined;
  if (isMigrationSponsored(row) || selfPay.isZero()) {
    return {
      approvedMaxFeeNative: '0',
      approvedMaxFeeFiat: '0',
    };
  }

  const precision = Math.max(
    0,
    options?.feeDecimals ?? (row.isNative ? row.decimals : 18),
    selfPay.decimalPlaces() ?? 0,
  );
  const rawFixed = new BigNumber(
    options?.fixedFeeNative ?? row.fixedFeeNative ?? '0',
  );
  const fixedNative =
    rawFixed.isFinite() && rawFixed.gt(0)
      ? BigNumber.min(rawFixed, selfPay)
      : new BigNumber(0);
  const variableNative = BigNumber.max(0, selfPay.minus(fixedNative));

  const quotedFeeFiat = positiveValue(row.estimatedFeeFiat);
  const fallbackUnitPrice = positiveValue(
    options?.nativeTokenPrice !== undefined
      ? String(options.nativeTokenPrice)
      : undefined,
  );
  const feeFiat =
    quotedFeeFiat ??
    (fallbackUnitPrice ? selfPay.times(fallbackUnitPrice) : undefined);

  if (!feeFiat || !feeFiat.gt(0)) {
    const unpricedMaxNative = BigNumber.max(
      selfPay,
      fixedNative
        .plus(variableNative.times(UNPRICED_FEE_CAP_MULTIPLIER))
        .decimalPlaces(precision, BigNumber.ROUND_DOWN),
    );
    return {
      approvedMaxFeeNative: unpricedMaxNative.toFixed(),
      approvedMaxFeeFiat: undefined,
    };
  }

  const variableFiat = variableNative.times(feeFiat).div(selfPay);
  const deltaFiat = variableNative.gt(0)
    ? BigNumber.min(
        BigNumber.max(
          MIN_FEE_BUFFER_FIAT,
          variableFiat.times(FEE_BUFFER_RATIO),
        ),
        MAX_FEE_BUFFER_FIAT,
      )
    : new BigNumber(0);
  const deltaNative = deltaFiat.times(selfPay).div(feeFiat);

  let maxNative = BigNumber.max(
    selfPay,
    selfPay.plus(deltaNative).decimalPlaces(precision, BigNumber.ROUND_DOWN),
  );
  let maxFiat = feeFiat.plus(deltaFiat);

  const assetValue = !row.isNative ? positiveValue(row.fiatValue) : undefined;
  if (assetValue && !migrationFeeRisk(row) && maxFiat.gte(assetValue)) {
    let limitNative = assetValue
      .times(selfPay)
      .div(feeFiat)
      .decimalPlaces(precision, BigNumber.ROUND_DOWN);
    if (limitNative.times(feeFiat).div(selfPay).gte(assetValue)) {
      limitNative = limitNative.minus(new BigNumber(1).shiftedBy(-precision));
    }
    maxNative = BigNumber.max(selfPay, limitNative);
    maxFiat = maxNative.eq(selfPay)
      ? feeFiat
      : maxNative.times(feeFiat).div(selfPay);
  }

  return {
    approvedMaxFeeNative: maxNative.toFixed(),
    approvedMaxFeeFiat: maxFiat.toFixed(),
  };
}

export function buildApprovedFeeCapEntry(
  row: IAsset,
): IMigrationApprovedFeeCap | undefined {
  if (isMigrationSponsored(row)) {
    return { maxFeeNative: '0', sponsored: true };
  }
  const maxFeeNative =
    row.approvedMaxFeeNative ??
    computeApprovedMaxFee(row)?.approvedMaxFeeNative;
  if (maxFeeNative === undefined) return undefined;
  return { maxFeeNative, sponsored: false };
}

export function buildApprovedFeeCaps(
  items: IAsset[],
): Record<string, IMigrationApprovedFeeCap> {
  const caps: Record<string, IMigrationApprovedFeeCap> = {};
  for (const item of items) {
    const entry = buildApprovedFeeCapEntry(item);
    if (entry) caps[item.id] = entry;
  }
  return caps;
}

export function migrationQuoteChange(
  before: IAsset,
  latest: IAsset,
): IMigrationFailure | undefined {
  // Gate 1: Quote validity & fee denomination consistency.
  const beforePay = migrationSelfPay(before);
  const pay = migrationSelfPay(latest);
  if (
    !beforePay ||
    !pay ||
    latest.estimatedFeeSymbol !== before.estimatedFeeSymbol
  )
    return 'quote';
  const rawCap =
    before.approvedMaxFeeNative !== undefined
      ? new BigNumber(before.approvedMaxFeeNative)
      : beforePay;
  if (!rawCap.isFinite() || rawCap.isNegative()) return 'quote';

  // Gate 2: Sponsorship or zero-self-pay degradation (strictly prior to fee cap buffer).
  if (
    (isMigrationSponsored(before) && !isMigrationSponsored(latest)) ||
    (beforePay.isZero() && pay.gt(0))
  )
    return 'subsidy';

  // Gate 3: Missing fiat conversion on a higher network fee (exempt unchanged/lower native fees).
  if (
    !latest.isNative &&
    pay.gt(beforePay) &&
    positiveValue(before.estimatedFeeFiat) &&
    !positiveValue(latest.estimatedFeeFiat)
  )
    return 'feeUnpriced';

  // Gate 4: Economic degradation (evaluated prior to 'higher' so newly uneconomic transfers report 'uneconomic').
  const beforeRisk = migrationFeeRisk(before);
  const latestRisk = migrationFeeRisk(latest);
  if (latestRisk === 'uneconomic' && beforeRisk !== 'uneconomic')
    return 'uneconomic';
  if (latestRisk === 'assetUnpriced' && beforeRisk !== 'assetUnpriced')
    return 'assetUnpriced';
  if (
    latestRisk === 'feeUnpriced' &&
    beforeRisk !== 'feeUnpriced' &&
    pay.gt(beforePay)
  )
    return 'feeUnpriced';

  // Gate 5: Approved native fee cap.
  const approvedCap =
    isMigrationSponsored(before) || beforePay.isZero()
      ? new BigNumber(0)
      : rawCap;
  if (pay.gt(approvedCap)) return 'higher';

  return undefined;
}

export function migrationSpendable(row: IAsset) {
  const fee = migrationSelfPay(row);
  if (!fee) return undefined;
  const amount = new BigNumber(row.balanceParsed).minus(
    row.isNetAmount ? 0 : fee,
  );
  if (!amount.isFinite() || !amount.gt(0)) return undefined;
  return amount;
}

export function migrationNetAsset(row: IAsset): IAsset {
  if (!row.isNative || row.isNetAmount || isMigrationSubmitted(row)) return row;
  const amount = migrationSpendable(row);
  if (!amount) return row;
  const unit = positiveValue(row.fiatValue)?.div(row.balanceParsed);
  return {
    ...row,
    isNetAmount: true,
    balanceParsed: amount.toFixed(),
    fiatValue: unit?.times(amount).toFixed() ?? '0',
  };
}
