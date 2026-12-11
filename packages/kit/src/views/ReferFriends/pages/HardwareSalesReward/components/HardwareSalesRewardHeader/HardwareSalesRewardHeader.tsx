import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { YStack, useMedia } from '@onekeyhq/components';
import {
  RewardHeaderLayout,
  RewardSummaryCard,
  StatCard,
} from '@onekeyhq/kit/src/views/ReferFriends/components';
import { useNextDistributionLabel } from '@onekeyhq/kit/src/views/ReferFriends/hooks/useNextDistributionLabel';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IHardwareCumulativeRewards } from '@onekeyhq/shared/src/referralCode/type';

interface IHardwareSalesRewardHeaderProps {
  cumulativeRewards: IHardwareCumulativeRewards;
  isLoading?: boolean;
  onRefresh?: () => void;
}

export function HardwareSalesRewardHeader({
  cumulativeRewards,
  isLoading,
  onRefresh,
}: IHardwareSalesRewardHeaderProps) {
  const intl = useIntl();
  const { md } = useMedia();

  // The server converts these to the request (wallet) currency, so they are
  // shown as is, not converted from USD again.
  const distributed = cumulativeRewards.distributed || '0';
  const undistributed = cumulativeRewards.undistributed || '0';
  const pending = cumulativeRewards.pending || '0';
  const isPendingZero = BigNumber(pending).isZero();

  const totalEarned = BigNumber(distributed).plus(undistributed).toFixed();

  const formattedNextDistributionDate =
    useNextDistributionLabel(cumulativeRewards.nextDistribution) ?? '';

  const unpaidHint = intl.formatMessage(
    { id: ETranslations.referral_expected_by_date },
    { date: formattedNextDistributionDate },
  );
  const pendingHint = intl.formatMessage({
    id: ETranslations.referral_days_to_confirm,
  });

  if (md) {
    return (
      <YStack px="$5" pb="$6">
        <RewardSummaryCard
          title={intl.formatMessage({
            id: ETranslations.referral_cumulative_rewards,
          })}
          value={totalEarned}
          isLoading={isLoading}
          onRefresh={onRefresh}
          rows={[
            {
              label: intl.formatMessage({
                id: ETranslations.referral_undistributed,
              }),
              value: undistributed,
              hint: unpaidHint,
            },
            {
              label: intl.formatMessage({ id: ETranslations.referral_pending }),
              value: pending,
              prefix: isPendingZero ? undefined : '~',
              hint: pendingHint,
            },
          ]}
        />
      </YStack>
    );
  }

  return (
    <RewardHeaderLayout
      primaryCard={
        <StatCard
          title={intl.formatMessage({
            id: ETranslations.referral_cumulative_rewards,
          })}
          value={totalEarned}
          showRefreshButton
          isLoading={isLoading}
          onRefresh={onRefresh}
        />
      }
      secondaryCards={
        <>
          <StatCard
            title={intl.formatMessage({
              id: ETranslations.referral_undistributed,
            })}
            value={undistributed}
            subtitle={unpaidHint}
          />
          <StatCard
            title={intl.formatMessage({
              id: ETranslations.referral_pending,
            })}
            value={pending}
            prefix={isPendingZero ? undefined : '~'}
            subtitle={pendingHint}
          />
        </>
      }
    />
  );
}
