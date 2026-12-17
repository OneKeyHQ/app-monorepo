import type { IStakeTransactionConfirmation } from '@onekeyhq/shared/types/staking';

// A form opened with a protocol switcher (the trending entry) keeps only the
// highlighted reward rows
function getInfoRewards(
  transactionConfirmation?: IStakeTransactionConfirmation,
) {
  return (
    transactionConfirmation?.rewards?.filter(
      (reward) => !!reward.title.color,
    ) ?? []
  );
}

export function hasStakingRewardsSummary({
  transactionConfirmation,
  infoOnly,
}: {
  transactionConfirmation?: IStakeTransactionConfirmation;
  infoOnly?: boolean;
}) {
  if (infoOnly) {
    return getInfoRewards(transactionConfirmation).length > 0;
  }
  return Boolean(
    transactionConfirmation?.title ||
    transactionConfirmation?.tooltip ||
    transactionConfirmation?.rewards?.length,
  );
}
