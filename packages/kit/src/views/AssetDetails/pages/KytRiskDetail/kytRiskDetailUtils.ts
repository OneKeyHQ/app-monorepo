import BigNumber from 'bignumber.js';

import { getRiskSummaryVariant } from '@onekeyhq/kit/src/components/RiskCheck/riskCheckResultUtils';
import type { IRiskSummaryVariant } from '@onekeyhq/kit/src/components/RiskCheck/riskCheckResultUtils';
import type { EKytRiskLevel, IKytRiskFactor } from '@onekeyhq/shared/types/kyt';

// A transfer sent straight from a tagged address (a hacker, a mixer pool…)
// comes back as direct exposures that each cover the whole transfer. Unlike
// the address check, the transfer itself has volume, so the amount is not part
// of the rule.
export function isKytTaggedSender(factors: IKytRiskFactor[]) {
  return (
    factors.length > 0 &&
    factors.every(
      (factor) =>
        factor.exposureType === 'direct' &&
        factor.percent !== undefined &&
        factor.percent >= 100,
    )
  );
}

export function getKytRiskSummary({
  level,
  factors,
}: {
  level: EKytRiskLevel;
  factors: IKytRiskFactor[];
}): { variant: IRiskSummaryVariant; isTaggedSender: boolean } {
  const variant = getRiskSummaryVariant({
    level,
    factorCount: factors.length,
  });
  return {
    variant,
    isTaggedSender:
      variant !== 'clean' &&
      variant !== 'unknown' &&
      isKytTaggedSender(factors),
  };
}

// The sender shown for a checked asset. A transaction can receive the same
// token from several addresses while the result covers the asset as a whole,
// so a sender is named only when every matching receive comes from it.
export function getKytTransferSender(
  senders: (string | undefined)[],
): string | undefined {
  // Compared as is: the decoder formats one address the same way within a
  // transaction, and base58 addresses are case-sensitive.
  const unique = new Set(senders.map((sender) => sender?.trim() ?? ''));
  if (unique.size !== 1 || unique.has('')) {
    return undefined;
  }
  return senders[0]?.trim();
}

// The amount shown for a checked asset: every receive of that token in the
// transaction, since the result covers them together. Unknown when any of
// them has no readable amount, rather than showing part of it.
export function getKytTransferAmount(
  amounts: (string | undefined)[],
): string | undefined {
  if (amounts.length === 0) {
    return undefined;
  }
  let total = new BigNumber(0);
  for (const amount of amounts) {
    const value = new BigNumber(amount ?? NaN);
    if (!value.isFinite()) {
      return undefined;
    }
    total = total.plus(value);
  }
  return total.toFixed();
}
