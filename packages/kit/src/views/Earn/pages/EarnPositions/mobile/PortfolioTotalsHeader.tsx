import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import NumberSizeableTextWrapper from '@onekeyhq/kit/src/components/NumberSizeableTextWrapper';
import { DottedUnderlineText } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/DottedUnderline';
import { EarnTooltip } from '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnTextTooltip } from '@onekeyhq/shared/types/staking';

import { EarnAccountTotalEarnedLine } from '../../../components/EarnTotalEarned/EarnAccountTotalEarned';

import { usePortfolioTableLayout } from './portfolioTableLayout';

import type { IEarnAccountTotalEarned } from '../../../hooks/usePortfolioEarnings';

/**
 * One figure with its label. A label that carries an explanation is marked
 * the way every explained figure in Earn is, a dotted rule, and opens it in
 * the tooltip sheet; the padding the negative margin takes back makes the
 * label a finger's height to tap without moving it.
 */
function TotalCell({
  label,
  value,
  tooltip,
  action,
  fill,
  isLoading,
  skeletonTestID,
  below,
}: {
  label: string;
  value?: string;
  tooltip?: IEarnTextTooltip;
  action?: React.ReactNode;
  /** the phone splits the row in half; the wide layout keeps the pair together */
  fill: boolean;
  isLoading: boolean;
  skeletonTestID?: string;
  /** a line under the figure */
  below?: React.ReactNode;
}) {
  const currencyInfo = useCurrency();
  let figure: React.ReactNode;
  if (value === undefined) {
    figure = <SizableText size="$heading2xl">—</SizableText>;
  } else if (isLoading) {
    figure = (
      // In the figure's own box ($heading2xl's line), so nothing moves
      // when the figure comes in
      <YStack h={32} jc="center" testID={skeletonTestID}>
        <Skeleton w={112} h={20} borderRadius="$2" />
      </YStack>
    );
  } else {
    figure = (
      <NumberSizeableTextWrapper
        hideValue
        size="$heading2xl"
        formatter="value"
        formatterOptions={{ currency: currencyInfo.symbol }}
        numberOfLines={1}
      >
        {value}
      </NumberSizeableTextWrapper>
    );
  }
  return (
    <YStack flex={fill ? 1 : undefined} gap="$1" minWidth={0}>
      {tooltip ? (
        <EarnTooltip
          title={label}
          tooltip={tooltip}
          renderTrigger={
            <Stack py="$3" my="$-3">
              <DottedUnderlineText
                size="$bodyMd"
                color="$textSubdued"
                numberOfLines={1}
              >
                {label}
              </DottedUnderlineText>
            </Stack>
          }
        />
      ) : (
        <SizableText size="$bodyMd" color="$textSubdued" numberOfLines={1}>
          {label}
        </SizableText>
      )}
      {action ? (
        <XStack ai="center" gap="$1" minWidth={0}>
          <YStack flexShrink={1} minWidth={0}>
            {figure}
          </YStack>
          <YStack flexShrink={0}>{action}</YStack>
        </XStack>
      ) : (
        figure
      )}
      {below}
    </YStack>
  );
}

/**
 * The two figures at the top of the page: what the user holds in OneKey DeFi
 * and the rewards available to claim, plus the scope footnote.
 * Once the server counts every position, Total earned sits under the first
 * figure (P150).
 */
export function PortfolioTotalsHeader({
  defiAssetsFiatValue,
  rewardsFiatValue,
  isLoading = false,
  isRewardsLoading = false,
  refreshButton,
  totalEarned,
  isTotalEarnedPaused,
}: {
  defiAssetsFiatValue?: string;
  rewardsFiatValue?: string;
  /** a first load: the DeFi Assets figure waits for every protocol */
  isLoading?: boolean;
  /** the Rewards figure waits for the ledger's first read and the positions */
  isRewardsLoading?: boolean;
  refreshButton?: React.ReactNode;
  /** the filtered networks' Total earned, once every position is counted (state C) */
  totalEarned?: IEarnAccountTotalEarned;
  /** Total earned stands still while the page is off screen */
  isTotalEarnedPaused?: boolean;
}) {
  const intl = useIntl();
  const currencyInfo = useCurrency();
  const isTableLayout = usePortfolioTableLayout();
  // Product (OK-64463): Rewards alone explains what it counts; DeFi Assets
  // has the footnote below and no tooltip.
  const rewardsTooltip = useMemo<IEarnTextTooltip>(
    () => ({
      type: 'text',
      data: {
        description: {
          text: intl.formatMessage({
            id: ETranslations.defi_claimable_rewards,
          }),
        },
      },
    }),
    [intl],
  );
  return (
    <YStack px="$5" pt="$2" pb="$4" gap="$3">
      <XStack gap={isTableLayout ? '$16' : '$4'}>
        <TotalCell
          // On web the home's name for the same figure (demo 10-29)
          label={intl.formatMessage({
            id: platformEnv.isNative
              ? ETranslations.earn_defi_assets__title
              : ETranslations.defi_net_worth,
          })}
          value={defiAssetsFiatValue}
          action={refreshButton}
          fill={!isTableLayout}
          isLoading={isLoading}
          below={
            totalEarned && !isLoading ? (
              <EarnAccountTotalEarnedLine
                totalEarned={totalEarned}
                currency={currencyInfo.symbol}
                paused={isTotalEarnedPaused}
              />
            ) : undefined
          }
        />
        <TotalCell
          label={intl.formatMessage({
            id: ETranslations.referral_earnings__title,
          })}
          value={rewardsFiatValue}
          tooltip={rewardsTooltip}
          fill={!isTableLayout}
          isLoading={isRewardsLoading}
          skeletonTestID="earn-my-portfolio-rewards-skeleton"
        />
      </XStack>
      <SizableText size="$bodySm" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.earn_defi_scope_note__desc })}
      </SizableText>
    </YStack>
  );
}
