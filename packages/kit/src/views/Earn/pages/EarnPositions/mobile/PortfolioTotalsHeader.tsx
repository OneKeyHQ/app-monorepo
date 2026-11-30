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

import { usePortfolioTableLayout } from './portfolioTableLayout';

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
  partialLabel,
  action,
  fill,
  isLoading,
}: {
  label: string;
  value?: string;
  tooltip?: IEarnTextTooltip;
  partialLabel?: string;
  action?: React.ReactNode;
  /** the phone splits the row in half; the wide layout keeps the pair together */
  fill: boolean;
  isLoading: boolean;
}) {
  const currencyInfo = useCurrency();
  let figure: React.ReactNode;
  if (value === undefined) {
    figure = <SizableText size="$heading2xl">—</SizableText>;
  } else if (isLoading) {
    figure = (
      // In the figure's own box ($heading2xl's line), so nothing moves
      // when the figure comes in
      <YStack h={32} jc="center">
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
        <XStack ai="center" gap="$1">
          {figure}
          {action}
        </XStack>
      ) : (
        figure
      )}
      {partialLabel ? (
        <SizableText size="$bodySm" color="$textSubdued">
          {partialLabel}
        </SizableText>
      ) : null}
    </YStack>
  );
}

/**
 * The two figures at the top of the page: what the user holds in OneKey DeFi
 * and what is owed to them (claimable + pending), plus the scope footnote.
 */
export function PortfolioTotalsHeader({
  defiAssetsFiatValue,
  rewardsFiatValue,
  partialRewardsLabel,
  isLoading = false,
  totalsUnavailable = false,
  partialValueLabel,
  refreshButton,
}: {
  defiAssetsFiatValue: string;
  rewardsFiatValue?: string;
  partialRewardsLabel?: string;
  /** a first load: both figures wait for every protocol */
  isLoading?: boolean;
  totalsUnavailable?: boolean;
  partialValueLabel?: string;
  refreshButton?: React.ReactNode;
}) {
  const intl = useIntl();
  const isTableLayout = usePortfolioTableLayout();
  // Product (OK-64463): Rewards alone explains what it counts; DeFi Assets
  // has the footnote below and no tooltip.
  const rewardsTooltip = useMemo<IEarnTextTooltip>(
    () => ({
      type: 'text',
      data: {
        description: {
          text: intl.formatMessage({
            id: ETranslations.earn_portfolio_rewards_tooltip__desc,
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
          value={
            totalsUnavailable && !partialValueLabel
              ? undefined
              : defiAssetsFiatValue
          }
          action={refreshButton}
          fill={!isTableLayout}
          isLoading={isLoading}
        />
        <TotalCell
          label={intl.formatMessage({ id: ETranslations.earn_rewards })}
          value={rewardsFiatValue}
          partialLabel={
            partialRewardsLabel === partialValueLabel
              ? undefined
              : partialRewardsLabel
          }
          tooltip={rewardsTooltip}
          fill={!isTableLayout}
          isLoading={isLoading && !platformEnv.isDesktop}
        />
      </XStack>
      {partialValueLabel ? (
        <SizableText
          testID="earn-my-portfolio-partial-value"
          size="$bodySm"
          color="$textSubdued"
        >
          {partialValueLabel}
        </SizableText>
      ) : null}
      <SizableText size="$bodySm" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.earn_defi_scope_note__desc })}
      </SizableText>
    </YStack>
  );
}
