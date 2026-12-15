import { useCallback, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import type { IBadgeType, IPopoverProps } from '@onekeyhq/components';
import {
  Badge,
  Button,
  Divider,
  Icon,
  IconButton,
  Notice,
  NumberSizeableText,
  Popover,
  SizableText,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { getEarnProtocol } from '@onekeyhq/kit/src/views/Earn/protocols';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IEarnRewardNum,
  IEarnTokenItem,
  IEarnUnbondingDelegationList,
  IStakeProtocolDetails,
} from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';

import { StakingTestIDs } from '../../testIDs';
import { formatApy, formatStakingDistanceToNowStrict } from '../utils';

import { ProtocolRewards } from './ProtocolRewards';

/**
 * How long new stake waits before it earns, for the pending activation
 * tooltip: the provider's staking time, else the server's period when it is
 * worded ('2 days'), as a bare number has no unit. Undefined without one,
 * since the tooltip's sentence needs it; no reason for the wait is ever
 * given, as the server reports none (B6).
 */
export function getPendingActivationDuration({
  pendingActive,
  stakingTime,
  pendingActivatePeriod,
}: {
  pendingActive?: string;
  stakingTime?: number;
  pendingActivatePeriod?: string | number;
}): string | undefined {
  if (!(Number(pendingActive) > 0)) {
    return undefined;
  }
  const duration = formatStakingDistanceToNowStrict(stakingTime);
  if (duration) {
    return duration;
  }
  const period =
    typeof pendingActivatePeriod === 'string'
      ? pendingActivatePeriod.trim()
      : '';
  return period && Number.isNaN(Number(period)) ? period : undefined;
}

type IPortfolioItemProps = {
  tokenImageUri?: string;
  tokenSymbol: string;
  amount: string;
  statusText: string;
  onPress?: () => Promise<void> | void;
  buttonText?: string;
  tooltip?: string;
  renderTooltipContent?: IPopoverProps['renderContent'];
  disabled?: boolean;
  useLoading?: boolean;
  badgeType?: IBadgeType;
  badgeText?: string;
  testID?: string;
};

function PortfolioItem({
  tokenImageUri,
  tokenSymbol,
  amount,
  statusText,
  onPress,
  buttonText,
  tooltip,
  renderTooltipContent,
  disabled,
  useLoading,
  badgeType,
  badgeText,
  testID,
}: IPortfolioItemProps) {
  const [loading, setLoading] = useState(false);
  const handlePress = useCallback(async () => {
    try {
      if (useLoading) {
        setLoading(true);
      }
      await onPress?.();
    } finally {
      if (useLoading) {
        setLoading(false);
      }
    }
  }, [onPress, useLoading]);
  return (
    <XStack minHeight={30} alignItems="center" justifyContent="space-between">
      <XStack alignItems="center" gap="$1.5">
        <Token size="sm" tokenImageUri={tokenImageUri} symbol={tokenSymbol} />
        <NumberSizeableText
          size="$bodyLgMedium"
          formatter="balance"
          formatterOptions={{ tokenSymbol }}
        >
          {amount}
        </NumberSizeableText>
        <XStack gap="$1" ai="center">
          <SizableText size="$bodyLg">{statusText}</SizableText>
        </XStack>
        {tooltip || renderTooltipContent ? (
          <Popover
            placement="top"
            title={statusText}
            renderTrigger={
              <IconButton
                testID="staking-icon-btn"
                iconColor="$iconSubdued"
                size="small"
                icon="InfoCircleOutline"
                variant="tertiary"
              />
            }
            renderContent={
              tooltip ? (
                <Stack p="$5">
                  <SizableText>{tooltip}</SizableText>
                </Stack>
              ) : (
                renderTooltipContent || null
              )
            }
          />
        ) : null}
        {badgeText ? (
          <Badge badgeType={badgeType}>
            <Badge.Text>{badgeText}</Badge.Text>
          </Badge>
        ) : null}
      </XStack>
      {buttonText && onPress ? (
        <Button
          size="small"
          disabled={disabled}
          variant="primary"
          onPress={handlePress}
          loading={loading}
          testID={testID}
        >
          {buttonText}
        </Button>
      ) : null}
    </XStack>
  );
}

export function TotalEarnedItem({
  tokenSymbol,
  totalEarned,
  price,
}: {
  tokenSymbol: string;
  totalEarned: string;
  price: string | undefined;
}) {
  const intl = useIntl();
  const tokenFiatValue = useMemo(() => {
    const priceBN = new BigNumber(price || 0);
    const totalEarnedBN = new BigNumber(totalEarned);
    if (priceBN.isNaN() || totalEarnedBN.isNaN()) {
      return '0';
    }
    return priceBN.multipliedBy(totalEarnedBN).toFixed();
  }, [price, totalEarned]);
  return (
    <YStack>
      <XStack>
        <Icon name="ChartColumnarOutline" color="$iconSubdued" size="$6" />
        <YStack pl="$2" pr="$1.5">
          <NumberSizeableText
            size="$bodyLgMedium"
            formatter="balance"
            formatterOptions={{ tokenSymbol }}
          >
            {totalEarned}
          </NumberSizeableText>
          <NumberSizeableText
            size="$bodyMd"
            color="$textSubdued"
            formatter="balance"
          >
            {tokenFiatValue}
          </NumberSizeableText>
        </YStack>
        <SizableText size="$bodyLg">
          {intl.formatMessage({
            id: ETranslations.earn_referral_total_earned,
          })}
        </SizableText>
      </XStack>
    </YStack>
  );
}

interface IUnbondingDelegationListItem {
  amount: string;
  timestampLeft: number | string;
}

type IPortfolioInfoProps = {
  details?: IStakeProtocolDetails;
  token: IToken;
  active?: string;
  pendingInactive?: string;
  pendingInactivePeriod?: string;
  pendingActive?: string;
  pendingActiveTooltip?: string;
  claimable?: string;
  rewards?: string;
  rewardNum?: IEarnRewardNum;
  rewardAssets?: Record<string, IEarnTokenItem>;

  // falcon
  preStakeActive?: string;
  formalActive?: string;

  tooltipForClaimable?: string;
  labelForClaimable?: string;

  minClaimableNum?: string;
  babylonOverflow?: string;

  showDetailWithdrawalRequested: boolean;
  unbondingDelegationList?: IUnbondingDelegationListItem[];
  updateFrequency: string;

  waitingRebateRewardAmount: number;
  totalRewardAmount: number;

  onClaim?: (params?: {
    amount: string;
    claimTokenAddress?: string;
    isReward?: boolean;
  }) => void;
  onWithdraw?: () => void;
  onPortfolioDetails?: () => void;
  onHistory?: (params?: { filterType: string }) => void;
};

function PendingInactiveItem({
  pendingInactive,
  pendingInactivePeriod,
  tokenSymbol,
}: {
  pendingInactive: string | number;
  tokenSymbol: string;
  pendingInactivePeriod: string | number;
}) {
  const intl = useIntl();
  return (
    <XStack jc="space-between">
      <NumberSizeableText
        size="$bodyLgMedium"
        formatter="balance"
        formatterOptions={{ tokenSymbol }}
      >
        {pendingInactive}
      </NumberSizeableText>
      <SizableText size="$bodyLgMedium">
        {intl.formatMessage(
          {
            id: ETranslations.earn_number_days_left,
          },
          { number: pendingInactivePeriod },
        )}
      </SizableText>
    </XStack>
  );
}

// function _RewardAmountPopoverContent({
//   totalRewardAmount,
//   waitingRebateRewardAmount: _waitingRebateRewardAmount,
//   tokenSymbol,
//   onHistory,
// }: {
//   totalRewardAmount: number;
//   waitingRebateRewardAmount: number;
//   tokenSymbol: string;
//   onHistory?: IPortfolioInfoProps['onHistory'];
// }) {
//   const { closePopover } = usePopoverContext();
//   const handlePress = useCallback(async () => {
//     await closePopover?.();
//     setTimeout(() => {
//       onHistory?.({ filterType: 'rebate' });
//     }, 50);
//   }, [closePopover, onHistory]);
//   const intl = useIntl();
//   return (
//     <YStack p="$5">
//       <XStack>
//         <SizableText size="$bodyLgMedium">
//           <NumberSizeableText
//             size="$bodyLgMedium"
//             formatter="balance"
//             formatterOptions={{ tokenSymbol }}
//           >
//             {_waitingRebateRewardAmount}
//           </NumberSizeableText>
//           <SizableText size="$bodyLgMedium">
//             {` ${intl.formatMessage({
//               id: ETranslations.earn_referral_undistributed,
//             })}`}
//           </SizableText>
//         </SizableText>
//       </XStack>
//       <XStack pt="$2">
//         <SizableText size="$bodySm" color="$textSubdued">
//           {intl.formatMessage({
//             id: ETranslations.referral_earn_reward_tips,
//           })}
//         </SizableText>
//       </XStack>
//       <XStack jc="space-between" pt="$4">
//         <SizableText size="$bodyMdMedium">
//           <SizableText size="$bodyMdMedium">
//             {`${intl.formatMessage({
//               id: ETranslations.earn_referral_total_earned,
//             })} `}
//           </SizableText>
//           <NumberSizeableText
//             size="$bodyMdMedium"
//             formatter="balance"
//             formatterOptions={{ tokenSymbol }}
//           >
//             {totalRewardAmount}
//           </NumberSizeableText>
//         </SizableText>
//         <XStack gap="$0.5" cursor="pointer" onPress={handlePress}>
//           <SizableText size="$bodyMd" color="$textSubdued">
//             {intl.formatMessage({
//               id: ETranslations.global_history,
//             })}
//           </SizableText>
//           <Icon
//             name="ChevronRightSmallOutline"
//             color="$iconSubdued"
//             size="$5"
//           />
//         </XStack>
//       </XStack>
//     </YStack>
//   );
// }

function PortfolioInfo({
  details,
  token,
  active,
  pendingInactive,
  pendingActive,
  pendingActiveTooltip,
  claimable,
  rewards,
  rewardNum,
  rewardAssets,
  updateFrequency,

  preStakeActive,
  formalActive,

  tooltipForClaimable,
  labelForClaimable,

  minClaimableNum,

  babylonOverflow,

  onClaim,
  onWithdraw,
  onPortfolioDetails,

  showDetailWithdrawalRequested,
  unbondingDelegationList,

  totalRewardAmount: _totalRewardAmount,
  onHistory: _onHistory,
}: IPortfolioInfoProps) {
  const intl = useIntl();

  const showPortfolio = useMemo(() => {
    const isPositive = (value?: string | number) =>
      new BigNumber(value || 0).isGreaterThan(0);

    const hasMultipleRewards =
      rewardNum &&
      Object.keys(rewardNum).length > 1 &&
      Object.values(rewardNum).some(
        (value) =>
          new BigNumber(value.claimableNow).isGreaterThan(0) ||
          new BigNumber(value.claimableNext).isGreaterThan(0),
      );

    return (
      [
        pendingInactive,
        claimable,
        pendingActive,
        babylonOverflow,
        active,
        preStakeActive,
        formalActive,
      ].some(isPositive) || hasMultipleRewards
    );
  }, [
    pendingInactive,
    claimable,
    pendingActive,
    babylonOverflow,
    active,
    rewardNum,
    preStakeActive,
    formalActive,
  ]);

  const isLessThanMinClaimable = Boolean(
    minClaimableNum && rewards && Number(rewards) < Number(minClaimableNum),
  );

  const { activePositions } = getEarnProtocol(
    details?.provider.name ?? '',
  ).getDetailsPortfolioPresentation({
    symbol: details?.token.info.symbol ?? '',
  });
  const renderFalconPortfolio = useCallback(() => {
    if (activePositions !== 'split-falcon') {
      return null;
    }

    return (
      <>
        {preStakeActive && Number(preStakeActive) ? (
          <PortfolioItem
            tokenImageUri={token.logoURI}
            tokenSymbol={token.symbol}
            amount={preStakeActive}
            statusText={intl.formatMessage({
              id: ETranslations.earn_active,
            })}
            badgeType="success"
            badgeText={`${formatApy(
              details?.provider?.apys?.fixed ?? 0,
            )}% Fixed APY`}
          />
        ) : null}
        {formalActive && Number(formalActive) ? (
          <PortfolioItem
            tokenImageUri={token.logoURI}
            tokenSymbol={token.symbol}
            amount={formalActive}
            statusText={intl.formatMessage({
              id: ETranslations.earn_active,
            })}
            badgeType="default"
            badgeText={`${formatApy(
              details?.provider?.apys?.weeklyNetApyWithoutFee ?? 0,
            )}% APY`}
          />
        ) : null}
        {/* {totalRewardAmount > 0 ? (
          <TotalEarnedItem
            tokenSymbol={token.symbol}
            totalEarned={new BigNumber(totalRewardAmount).toFixed()}
            price={details?.token.price}
          />
        ) : null} */}
      </>
    );
  }, [
    intl,
    preStakeActive,
    formalActive,
    token.logoURI,
    token.symbol,
    details,
    activePositions,
  ]);

  if (!showPortfolio) {
    return null;
  }

  return (
    <>
      <YStack gap="$6" testID={StakingTestIDs.portfolioSection}>
        <XStack justifyContent="space-between">
          <SizableText size="$headingLg">
            {intl.formatMessage({ id: ETranslations.earn_portfolio })}
          </SizableText>
          {onPortfolioDetails !== undefined ? (
            <Button
              variant="tertiary"
              iconAfter="ChevronRightOutline"
              onPress={onPortfolioDetails}
              testID={StakingTestIDs.portfolioDetailsBtn}
            >
              {intl.formatMessage({ id: ETranslations.global_details })}
            </Button>
          ) : null}
        </XStack>
        <YStack gap="$3">
          {pendingActive && Number(pendingActive) ? (
            <PortfolioItem
              tokenImageUri={token.logoURI}
              tokenSymbol={token.symbol}
              amount={pendingActive}
              tooltip={pendingActiveTooltip}
              statusText={intl.formatMessage({
                id: ETranslations.earn_pending_activation,
              })}
            />
          ) : null}
          {active && Number(active) && activePositions === 'standard' ? (
            <PortfolioItem
              tokenImageUri={token.logoURI}
              tokenSymbol={token.symbol}
              amount={active}
              statusText={intl.formatMessage({
                id: ETranslations.earn_active,
              })}
            />
          ) : null}
          {renderFalconPortfolio()}
          {unbondingDelegationList?.length && pendingInactive ? (
            <PortfolioItem
              tokenImageUri={token.logoURI}
              tokenSymbol={token.symbol}
              amount={pendingInactive}
              statusText={intl.formatMessage({
                id: ETranslations.earn_withdrawal_requested,
              })}
              renderTooltipContent={
                <YStack p="$5" gap="$4">
                  {showDetailWithdrawalRequested ? (
                    <>
                      {unbondingDelegationList.map(
                        ({ amount, timestampLeft }, index) => (
                          <PendingInactiveItem
                            key={index}
                            tokenSymbol={token.symbol}
                            pendingInactive={amount}
                            pendingInactivePeriod={timestampLeft}
                          />
                        ),
                      )}
                      <SizableText size="$bodySm" color="$textSubdued">
                        {intl.formatMessage({
                          id: ETranslations.earn_staked_assets_available_after_period,
                        })}
                      </SizableText>
                    </>
                  ) : (
                    <SizableText size="$bodyLg">
                      {intl.formatMessage(
                        {
                          id: ETranslations.earn_withdrawal_up_to_number_days,
                        },
                        {
                          number:
                            unbondingDelegationList[0]?.timestampLeft || 1,
                        },
                      )}
                    </SizableText>
                  )}
                </YStack>
              }
            />
          ) : null}
          {claimable && Number(claimable) > 0 ? (
            <PortfolioItem
              tokenImageUri={token.logoURI}
              tokenSymbol={token.symbol}
              amount={claimable}
              statusText={
                labelForClaimable ??
                intl.formatMessage({
                  id: ETranslations.earn_claimable,
                })
              }
              useLoading
              onPress={() => onClaim?.({ amount: claimable })}
              buttonText={intl.formatMessage({
                id: ETranslations.earn_claim,
              })}
              tooltip={tooltipForClaimable}
              testID={StakingTestIDs.portfolioClaimBtn}
            />
          ) : null}
          {rewards && Number(rewards) > 0 ? (
            <PortfolioItem
              tokenImageUri={token.logoURI}
              tokenSymbol={token.symbol}
              amount={rewards}
              statusText={intl.formatMessage({
                id: ETranslations.earn_rewards,
              })}
              onPress={() => onClaim?.({ amount: rewards, isReward: true })}
              useLoading
              buttonText={intl.formatMessage({
                id: ETranslations.earn_claim,
              })}
              testID={StakingTestIDs.portfolioRewardsClaimBtn}
              tooltip={
                isLessThanMinClaimable
                  ? intl.formatMessage(
                      {
                        id: ETranslations.earn_minimum_claim_tooltip,
                      },
                      { number: minClaimableNum, symbol: token.symbol },
                    )
                  : undefined
              }
              disabled={isLessThanMinClaimable}
            />
          ) : null}
          {/* {waitingRebateRewardAmount > 0 ? (
            <PortfolioItem
              tokenImageUri={token.logoURI}
              tokenSymbol={token.symbol}
              amount={String(waitingRebateRewardAmount)}
              statusText={intl.formatMessage({
                id: ETranslations.earn_referral_referral_reward,
              })}
              renderTooltipContent={
                <RewardAmountPopoverContent
                  onHistory={onHistory}
                  tokenSymbol={token.symbol}
                  totalRewardAmount={totalRewardAmount}
                  waitingRebateRewardAmount={waitingRebateRewardAmount}
                />
              }
            />
          ) : null} */}
          {/* {rewardNum && Object.keys(rewardNum).length > 0
            ? Object.entries(rewardNum).map(([rewardTokenAddress, amount]) => {
                const rewardToken = rewardAssets?.[rewardTokenAddress];

                // defensive check
                // if the reward token info is missing, log a warning and return null
                if (!rewardToken?.info?.symbol || !rewardToken?.info?.logoURI) {
                  console.warn(
                    `Missing token info for reward token: ${rewardTokenAddress}`,
                  );
                  return null;
                }

                // check if the reward amount is a valid value
                const rewardAmount = new BigNumber(amount || '0');
                if (rewardAmount.isNaN() || rewardAmount.lte(0)) {
                  return null;
                }

                return (
                  <PortfolioItem
                    key={rewardTokenAddress}
                    tokenImageUri={rewardToken.info?.logoURI}
                    tokenSymbol={rewardToken.info?.symbol}
                    amount={amount}
                    statusText={intl.formatMessage({
                      id: ETranslations.earn_rewards,
                    })}
                    onPress={() =>
                      onClaim?.({
                        amount,
                        claimTokenAddress: rewardTokenAddress,
                      })
                    }
                    useLoading
                    buttonText={intl.formatMessage({
                      id: ETranslations.earn_claim,
                    })}
                    disabled={false}
                  />
                );
              })
            : null} */}
          {rewardNum && Object.keys(rewardNum).length > 0 ? (
            <ProtocolRewards
              rewardNum={rewardNum}
              rewardAssets={rewardAssets}
              onClaim={onClaim}
              updateFrequency={updateFrequency}
            />
          ) : null}

          {Number(babylonOverflow) > 0 ? (
            <Notice
              type="critical"
              title={intl.formatMessage(
                {
                  id: ETranslations.earn_overflow_number_alert,
                },
                { number: babylonOverflow },
              )}
              action={
                onWithdraw
                  ? {
                      primary: intl.formatMessage({
                        id: ETranslations.global_withdraw,
                      }),
                      onPrimaryPress: onWithdraw,
                    }
                  : undefined
              }
            />
          ) : null}
        </YStack>
      </YStack>
      <Divider />
    </>
  );
}

export const PortfolioSection = ({
  details,
  onClaim,
  onWithdraw,
  onPortfolioDetails,
  unbondingDelegationList,
  onHistory,
}: {
  details?: IStakeProtocolDetails;
  onClaim?: (params?: {
    amount: string;
    claimTokenAddress?: string;
    isReward?: boolean;
  }) => void;
  onWithdraw?: () => void;
  onPortfolioDetails?: () => void;
  onHistory?: IPortfolioInfoProps['onHistory'];
  unbondingDelegationList: IEarnUnbondingDelegationList;
}) => {
  const intl = useIntl();

  if (!details) {
    return null;
  }

  let pendingActiveTooltip: string | undefined;
  let labelForClaimable: string | undefined;
  let tooltipForClaimable: string | undefined;
  const presentation = getEarnProtocol(
    details.provider.name,
  ).getDetailsPortfolioPresentation({ symbol: details.token.info.symbol });
  const pendingActivationDuration = getPendingActivationDuration({
    pendingActive: details.pendingActive,
    stakingTime: details.provider?.stakingTime,
    pendingActivatePeriod: details.pendingActivatePeriod,
  });
  if (pendingActivationDuration) {
    pendingActiveTooltip = intl.formatMessage(
      {
        id: ETranslations.earn_pending_activation_tooltip,
      },
      { number: pendingActivationDuration },
    );
  }
  if (presentation.claimableTooltip === 'claim-together') {
    tooltipForClaimable = intl.formatMessage({
      id: ETranslations.earn_claim_together_tooltip,
    });
  }
  if (presentation.claimableLabel === 'withdrawn') {
    labelForClaimable = intl.formatMessage({
      id: ETranslations.earn_withdrawn,
    });
  }

  const portfolio: IPortfolioInfoProps = {
    pendingInactive: details.pendingInactive,
    pendingInactivePeriod: details.unstakingPeriod
      ? String(details.unstakingPeriod)
      : undefined,
    pendingActive: details.pendingActive,
    pendingActiveTooltip,
    claimable: details.claimable,
    rewards: details.rewards,
    rewardNum: details.rewardNum,
    rewardAssets: details.rewardAssets,
    active: details.active,
    minClaimableNum: details.provider.minClaimableAmount,
    babylonOverflow:
      Number(details?.staked) > 0 && Number(details.overflow) > 0
        ? details.overflow
        : undefined,
    token: details.token.info,
    labelForClaimable,
    tooltipForClaimable,
    showDetailWithdrawalRequested: false,
    updateFrequency: details.updateFrequency,
    waitingRebateRewardAmount: Number(details.waitingRebateRewardAmount),
    totalRewardAmount: Number(details.totalRewardAmount),
    preStakeActive: details.preStakeActive,
    formalActive: details.formalActive,
  };

  let unbondingDelegationListResult: IUnbondingDelegationListItem[] = [];
  if (
    Array.isArray(unbondingDelegationList) &&
    unbondingDelegationList.length > 0
  ) {
    unbondingDelegationListResult = unbondingDelegationList
      .filter((i) => Number(i.timestampLeft) > 0)
      .map(({ amount, timestampLeft }) => {
        const timestampLeftNumber = Number(timestampLeft);
        return {
          amount,
          timestampLeft: Math.ceil(timestampLeftNumber / 3600 / 24),
        };
      });
    portfolio.showDetailWithdrawalRequested = true;
  } else if (
    portfolio.pendingInactive &&
    Number(portfolio.pendingInactive) &&
    portfolio.pendingInactivePeriod &&
    Number(portfolio.pendingInactivePeriod)
  ) {
    unbondingDelegationListResult.push({
      amount: portfolio.pendingInactive,
      timestampLeft: portfolio.pendingInactivePeriod,
    });
  }

  return (
    <PortfolioInfo
      {...portfolio}
      details={details}
      unbondingDelegationList={unbondingDelegationListResult}
      onClaim={onClaim}
      onPortfolioDetails={onPortfolioDetails}
      onWithdraw={onWithdraw}
      onHistory={onHistory}
    />
  );
};
