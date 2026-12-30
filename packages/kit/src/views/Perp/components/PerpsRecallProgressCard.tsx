import { useEffect, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import Svg, { Circle } from 'react-native-svg';

import type { IIconProps } from '@onekeyhq/components';
import {
  Button,
  Divider,
  Icon,
  Image,
  SizableText,
  Stack,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import type { IImpressionHost } from '@onekeyhq/kit/src/hooks/useVisibleImpression';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IPerpsRecallProgress } from '@onekeyhq/shared/src/referralCode/recall';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { openGuideUrl } from './Guide/perpGuideData';

import type { IntlShape } from 'react-intl';

const HOUR_MS = timerUtils.getTimeDurationMs({ hour: 1 });

// Campaign B invitations show the time left to join, rounded up to whole hours
// so the last hour still reads "1h" instead of disappearing early.
export function formatPerpsRecallJoinCountdown(
  intl: IntlShape,
  remainingMs: number,
): string | null {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return null;
  const totalHours = Math.ceil(remainingMs / HOUR_MS);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const parts: string[] = [];
  if (days > 0) {
    parts.push(
      intl.formatMessage(
        { id: ETranslations.market_trading_hours_duration_days__title },
        { days },
      ),
    );
  }
  if (hours > 0) {
    parts.push(
      intl.formatMessage(
        { id: ETranslations.market_trading_hours_duration_hours__title },
        { hours },
      ),
    );
  }
  return intl.formatMessage(
    { id: ETranslations.perps_recall_join_countdown__desc },
    { time: parts.join(' ') },
  );
}

function usePerpsRecallJoinCountdown(
  joinDeadlineMs: number | undefined,
  enabled: boolean,
) {
  const [now, setNow] = useState(Date.now);
  const active =
    enabled && joinDeadlineMs !== undefined && joinDeadlineMs > now;
  useEffect(() => {
    if (!active) return;
    const interval = setInterval(
      () => setNow(Date.now()),
      timerUtils.getTimeDurationMs({ minute: 1 }),
    );
    return () => clearInterval(interval);
  }, [active]);
  useEffect(() => {
    if (enabled && joinDeadlineMs !== undefined) {
      setNow(Date.now());
    }
  }, [enabled, joinDeadlineMs]);
  return joinDeadlineMs === undefined ? undefined : joinDeadlineMs - now;
}

function formatJoinedAccountText(
  progress: Pick<IPerpsRecallProgress, 'copy' | 'onekeyIdDisplay'>,
): string | null {
  const accountLabel = progress.copy?.joinedAccountLabel?.trim();
  const accountDisplay = progress.onekeyIdDisplay?.trim();
  if (accountLabel && accountDisplay) {
    if (accountLabel.includes(accountDisplay)) {
      return accountLabel;
    }
    let separator = ': ';
    if (accountLabel.endsWith('：')) {
      separator = '';
    } else if (accountLabel.endsWith(':')) {
      separator = ' ';
    }
    return `${accountLabel}${separator}${accountDisplay}`;
  }
  return accountLabel || accountDisplay || null;
}

export function PerpsRecallProgressCard({
  progress,
  hasEnded,
  isLoggedIn = true,
  isConfirming = false,
  mergedNotice,
  onConfirm,
  onOpenHelp,
  impressionRef,
}: {
  progress: IPerpsRecallProgress;
  hasEnded: boolean;
  isLoggedIn?: boolean;
  isConfirming?: boolean;
  mergedNotice?: string | null;
  onConfirm?: () => void;
  impressionRef?: (node: IImpressionHost) => void;
  onOpenHelp?: () => void;
}) {
  const intl = useIntl();
  const isDarkTheme = useThemeVariant() === 'dark';
  const surfaceBg = isDarkTheme ? '$bgStrong' : '$bgSubdued';
  const deadline = `${formatDate(progress.deadline, {
    hideSeconds: true,
    timeZone: 'UTC',
  })} UTC`;
  const isInvited =
    progress.status === 'invited' || progress.joinStatus === 'invited';
  const achieved = progress.status === 'achieved';
  const paid = progress.payoutStatus === 'paid';
  const skipped = progress.payoutStatus === 'skipped';
  const awaitingPayout = achieved && progress.payoutStatus === 'pending';
  const canTrade = !hasEnded && !achieved && !paid && !skipped;
  const target = progress.topTarget;
  const percentage = BigNumber.minimum(
    100,
    new BigNumber(progress.volume).div(target).times(100),
  ).toNumber();
  let featuredReward = progress.totalReward;
  if (!isInvited && (achieved || hasEnded)) {
    featuredReward = progress.earnedReward;
  }
  if (paid) {
    featuredReward = progress.paidAmount ?? progress.earnedReward;
  }
  let statusIcon: IIconProps['name'] = 'InfoCircleOutline';
  if (paid) {
    statusIcon = 'CheckRadioOutline';
  } else if (canTrade) {
    statusIcon = 'LockOutline';
  } else if (achieved && !skipped) {
    statusIcon = 'ClockTimeHistoryOutline';
  }

  let statusTitle: ETranslations = ETranslations.rebate_awaiting_payout;
  if (paid) {
    statusTitle = ETranslations.perps_recall_reward_received__title;
  } else if (skipped) {
    statusTitle = ETranslations.perps_recall_payout_skipped__title;
  } else if (canTrade && progress.current) {
    statusTitle = ETranslations.perps_recall_reward_locked__title;
  } else if (!achieved && hasEnded) {
    statusTitle =
      progress.activityStatus === 'ended'
        ? ETranslations.perps_recall_target_not_reached__title
        : ETranslations.perps_recall_awaiting_results__title;
  }

  const helpLink = progress.blogUrl ? (
    <SizableText
      testID="perps-recall-help"
      size="$bodySm"
      color="$textInteractive"
      textDecorationLine="underline"
      cursor="pointer"
      accessibilityRole="link"
      onPress={
        onOpenHelp ??
        (() => {
          if (progress.blogUrl) openGuideUrl(progress.blogUrl);
        })
      }
    >
      {intl.formatMessage({ id: ETranslations.global_learn_more })}
    </SizableText>
  ) : null;

  const sheetDescription = progress.copy?.sheetDescription?.trim();
  const sheetFootnote = progress.copy?.sheetFootnote?.trim();
  // Campaign B: `deadline` is the sign-up cutoff while invited, so the generic
  // "campaign ends" line would be wrong; show the time left to join instead.
  const parsedJoinDeadline =
    isInvited &&
    progress.campaignType === 'new_user_b' &&
    progress.joinDeadlineAt
      ? Date.parse(progress.joinDeadlineAt)
      : NaN;
  const joinDeadlineMs = Number.isFinite(parsedJoinDeadline)
    ? parsedJoinDeadline
    : undefined;
  const joinRemainingMs = usePerpsRecallJoinCountdown(
    joinDeadlineMs,
    !hasEnded,
  );
  const joinCountdownText =
    joinRemainingMs !== undefined && !hasEnded
      ? formatPerpsRecallJoinCountdown(intl, joinRemainingMs)
      : null;
  let invitedDescription: string | null = sheetDescription || null;
  if (!invitedDescription && joinDeadlineMs === undefined) {
    invitedDescription = intl.formatMessage(
      {
        id: hasEnded
          ? ETranslations.perps_recall_campaign_ended__desc
          : ETranslations.perps_recall_campaign_ends__desc,
      },
      { date: deadline },
    );
  }
  const hasInvitedFooter = Boolean(
    invitedDescription || helpLink || joinCountdownText || sheetFootnote,
  );
  const confirmButtonText =
    progress.copy?.confirmButton?.trim() ||
    intl.formatMessage({ id: ETranslations.global_confirm });
  const loginGuideText = !isLoggedIn ? progress.copy?.loginGuide?.trim() : null;
  const joinedAccountText = !isInvited
    ? formatJoinedAccountText(progress)
    : null;
  const mergedHintText =
    !isInvited && (progress.isAddressMerged || mergedNotice)
      ? progress.copy?.addressMergedHint?.trim() || mergedNotice?.trim() || null
      : null;
  const otherDeviceHintText =
    !isInvited && !hasEnded && progress.status === 'running'
      ? progress.copy?.otherDeviceHint?.trim() || null
      : null;

  return (
    <YStack
      ref={impressionRef}
      collapsable={false}
      testID="perps-recall-progress"
      gap="$6"
      py="$2"
    >
      <XStack alignItems="center" gap="$3">
        <YStack flex={1} minWidth={0} gap="$2">
          <YStack gap="$1">
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.referral_total_reward })}
            </SizableText>
            <XStack gap="$2" alignItems="baseline" flexWrap="wrap">
              <SizableText
                size="$heading5xl"
                maxWidth="100%"
                testID="perps-recall-reward"
              >
                {formatLocalizedNumberString(featuredReward)}
              </SizableText>
              <SizableText size="$headingLg" color="$textSubdued">
                USDC
              </SizableText>
            </XStack>
          </YStack>
          <XStack
            testID="perps-recall-status"
            alignSelf="flex-start"
            maxWidth="100%"
            alignItems="center"
            gap="$1"
            px="$2"
            py="$1"
            borderRadius="$full"
            bg={paid ? '$brand3' : surfaceBg}
            {...(awaitingPayout && { bg: '$bgInfo' })}
          >
            <Icon
              name={statusIcon}
              size="$3.5"
              color={paid ? '$textInteractive' : '$icon'}
              {...(awaitingPayout && { color: '$iconInfo' })}
            />
            <SizableText
              size="$bodyXsMedium"
              color={paid ? '$textInteractive' : '$textSubdued'}
              {...(awaitingPayout && { color: '$textInfo' })}
              flexShrink={1}
            >
              {intl.formatMessage({ id: statusTitle })}
            </SizableText>
          </XStack>
        </YStack>
        <Stack
          width="32%"
          maxWidth={128}
          aspectRatio={1}
          flexShrink={0}
          transform={[{ translateX: -10 }, { scale: 1.1 }]}
          pointerEvents="none"
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Image
            width="100%"
            height="100%"
            resizeMode="contain"
            source={require('@onekeyhq/kit/assets/perps/recall-reward-gift.png')}
          />
        </Stack>
      </XStack>

      {isInvited ? (
        <YStack gap="$4">
          <YStack gap="$4" p="$3" borderRadius="$4" bg={surfaceBg}>
            <XStack alignItems="center" justifyContent="space-between" gap="$3">
              <SizableText size="$bodyMdMedium">
                {intl.formatMessage({
                  id: ETranslations.referral_perps_trading_volume,
                })}
              </SizableText>
              <SizableText size="$bodyMdMedium" testID="perps-recall-target">
                {`$${formatLocalizedNumberString(target)}`}
              </SizableText>
            </XStack>
            {hasInvitedFooter ? (
              <Divider
                borderColor={isDarkTheme ? '$borderStrong' : '$borderSubdued'}
              />
            ) : null}
            {invitedDescription || helpLink ? (
              <SizableText
                testID="perps-recall-details"
                size="$bodySm"
                color="$textSubdued"
              >
                {invitedDescription}
                {invitedDescription && helpLink ? ' ' : null}
                {helpLink}
              </SizableText>
            ) : null}
            {joinCountdownText ? (
              <SizableText
                testID="perps-recall-join-countdown"
                size="$bodySmMedium"
              >
                {joinCountdownText}
              </SizableText>
            ) : null}
            {sheetFootnote ? (
              <SizableText
                testID="perps-recall-footnote"
                size="$bodyXs"
                color="$textSubdued"
              >
                {sheetFootnote}
              </SizableText>
            ) : null}
          </YStack>
          <YStack gap="$2">
            <Button
              testID="perps-recall-confirm-btn"
              variant="primary"
              size="large"
              loading={isConfirming}
              disabled={hasEnded || isConfirming}
              onPress={onConfirm}
            >
              {confirmButtonText}
            </Button>
            {loginGuideText ? (
              <SizableText
                testID="perps-recall-login-guide"
                size="$bodyXs"
                color="$textSubdued"
                textAlign="center"
              >
                {loginGuideText}
              </SizableText>
            ) : null}
          </YStack>
        </YStack>
      ) : (
        <YStack gap="$3">
          <YStack gap="$4" p="$3" borderRadius="$4" bg={surfaceBg}>
            <XStack alignItems="center" gap="$3">
              <RecallProgressRing percentage={percentage} achieved={achieved} />
              <YStack flex={1} minWidth={0} gap="$1">
                <SizableText size="$bodyMdMedium">
                  {intl.formatMessage({
                    id: achieved
                      ? ETranslations.perps_recall_target_completed__title
                      : ETranslations.referral_perps_trading_volume,
                  })}
                </SizableText>
                <SizableText
                  size="$bodySm"
                  color="$textSubdued"
                  testID="perps-recall-traded"
                >
                  {achieved
                    ? `$${formatLocalizedNumberString(progress.volume)}`
                    : `$${formatLocalizedNumberString(progress.volume)} / $${formatLocalizedNumberString(target)}`}
                </SizableText>
              </YStack>
            </XStack>
            <Divider
              borderColor={isDarkTheme ? '$borderStrong' : '$borderSubdued'}
            />
            <SizableText
              testID="perps-recall-details"
              size="$bodySm"
              color="$textSubdued"
            >
              {intl.formatMessage(
                {
                  id: hasEnded
                    ? ETranslations.perps_recall_campaign_ended__desc
                    : ETranslations.perps_recall_campaign_ends__desc,
                },
                { date: deadline },
              )}
              {helpLink ? <> {helpLink}</> : null}
            </SizableText>
          </YStack>

          {mergedHintText ? (
            <XStack
              alignItems="flex-start"
              gap="$2"
              p="$3"
              borderRadius="$3"
              bg="$bgInfo"
            >
              <Icon name="InfoCircleOutline" size="$4" color="$iconInfo" />
              <SizableText
                testID="perps-recall-merged-hint"
                size="$bodyXs"
                color="$textInfo"
                flex={1}
              >
                {mergedHintText}
              </SizableText>
            </XStack>
          ) : null}

          {joinedAccountText || otherDeviceHintText ? (
            <YStack gap="$1" px="$1">
              {joinedAccountText ? (
                <SizableText
                  testID="perps-recall-joined-account"
                  size="$bodyXs"
                  color="$textSubdued"
                >
                  {joinedAccountText}
                </SizableText>
              ) : null}
              {otherDeviceHintText ? (
                <SizableText
                  testID="perps-recall-other-device-hint"
                  size="$bodyXs"
                  color="$textSubdued"
                >
                  {otherDeviceHintText}
                </SizableText>
              ) : null}
            </YStack>
          ) : null}
        </YStack>
      )}
    </YStack>
  );
}

function RecallProgressRing({
  percentage,
  achieved,
}: {
  percentage: number;
  achieved: boolean;
}) {
  const intl = useIntl();
  const theme = useTheme();
  const circumference = 2 * Math.PI * 20;
  return (
    <Stack
      width={48}
      height={48}
      flexShrink={0}
      alignItems="center"
      justifyContent="center"
      accessibilityRole="progressbar"
      accessibilityLabel={intl.formatMessage({
        id: ETranslations.referral_perps_trading_volume,
      })}
      accessibilityValue={{ min: 0, max: 100, now: percentage }}
    >
      <Svg width={48} height={48} viewBox="0 0 48 48">
        <Circle
          cx={24}
          cy={24}
          r={20}
          fill="none"
          stroke={theme.borderSubdued.val}
          strokeWidth={5}
        />
        {percentage > 0 ? (
          <Circle
            cx={24}
            cy={24}
            r={20}
            fill="none"
            stroke={theme.bgAccent.val}
            strokeWidth={5}
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - percentage / 100)}
            strokeLinecap="round"
            transform="rotate(-90 24 24)"
          />
        ) : null}
      </Svg>
      <Stack
        position="absolute"
        top={0}
        right={0}
        bottom={0}
        left={0}
        alignItems="center"
        justifyContent="center"
      >
        <SizableText
          size="$bodySmMedium"
          fontSize={10}
          lineHeight={14}
          textAlign="center"
          color={achieved ? '$textInteractive' : '$textSubdued'}
          testID="perps-recall-percentage"
        >
          {`${Math.floor(percentage)}%`}
        </SizableText>
      </Stack>
    </Stack>
  );
}
