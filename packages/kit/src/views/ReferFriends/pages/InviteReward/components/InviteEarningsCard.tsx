import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Divider,
  Icon,
  Illustration,
  SizableText,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import { Currency } from '@onekeyhq/kit/src/components/Currency';
import { ListItem } from '@onekeyhq/kit/src/components/ListItem';
import { useNextDistributionLabel } from '@onekeyhq/kit/src/views/ReferFriends/hooks/useNextDistributionLabel';
import { useNavigateToEditAddress } from '@onekeyhq/kit/src/views/ReferFriends/pages/EditAddress/hooks/useNavigateToEditAddress';
import { useNavigateToRewardHistory } from '@onekeyhq/kit/src/views/ReferFriends/pages/RewardDistributionHistory/hooks/useNavigateToRewardHistory';
import { openInviteWithdrawAddressEditor } from '@onekeyhq/kit/src/views/ReferFriends/pages/RewardDistributionHistory/openInviteWithdrawAddressEditor';
import { toAmount } from '@onekeyhq/kit/src/views/ReferFriends/utils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IInviteSummary } from '@onekeyhq/shared/src/referralCode/type';

import { CompactFieldRow } from '../../../components/CompactFieldRow';
import { ReferFriendsTestIDs } from '../../../testIDs';

import {
  CardTitleLink,
  TitleWithChevron,
  getTitleLinkPressProps,
} from './CardTitleLink';
import { getInviteEarningsState } from './getInviteEarningsState';
import { InviteStatCell as StatCell } from './InviteStatCell';
import { PartDot } from './PartDot';
import {
  COMPACT_ENTRY_TITLE_PROPS,
  COMPACT_ROW_BLEED_PROPS,
  INVITE_CARD_BORDER_COLOR,
  PRESSABLE_SURFACE_PROPS,
  useInviteHomeCardStyle,
} from './useInviteCardStyle';

type IInviteEarnings = ReturnType<typeof getInviteEarningsState>;

interface IEarningsLabels {
  undistributed: string;
  distributed: string;
  cumulative: string;
  history: string;
  payoutAddress: string;
  payoutAddressNotSet: string;
  // "Next payout {date}", or null before a payout is scheduled.
  nextPayout: string | null;
}

// Desktop's lead figure. `cumulativeRewards` arrives already converted to the
// wallet currency, so it is shown as is (no `sourceCurrency`).
function LeadAmount({ amount }: { amount: string }) {
  return (
    <Currency size="$heading4xl" numberOfLines={1} flexShrink={1}>
      {amount}
    </Currency>
  );
}

// The card asks for a missing payout address until one is set; a set address
// lives on the payout history page the card title opens. It only turns to
// the caution color while unpaid rewards are waiting on it: most visitors
// have earned nothing yet, and for them it is a quiet empty field.
function PayoutAddressNotSet({
  label,
  size,
  isBlocking,
}: {
  label: string;
  size: '$bodyLgMedium' | '$bodyMd';
  isBlocking: boolean;
}) {
  return (
    <XStack ai="center" gap="$2" flexShrink={1} minWidth={0}>
      <SizableText
        size={size}
        color={isBlocking ? '$textCaution' : '$textSubdued'}
        numberOfLines={1}
        flexShrink={1}
      >
        {label}
      </SizableText>
      <Icon
        name="PencilOutline"
        size="$5"
        color={isBlocking ? '$iconCaution' : '$iconSubdued'}
        flexShrink={0}
      />
    </XStack>
  );
}

// The next payout date is the card's one time-bound fact, so desktop lifts
// it into the lead group as a brand-green pill instead of a footnote.
function NextPayoutPill({ label }: { label: string }) {
  return (
    <XStack
      ai="center"
      gap="$1.5"
      px="$2.5"
      py="$1"
      borderRadius="$full"
      bg="$bgSuccess"
    >
      <Icon name="CalendarOutline" size="$4" color="$iconSuccess" />
      <SizableText size="$bodyMdMedium" color="$textSuccess" numberOfLines={1}>
        {label}
      </SizableText>
    </XStack>
  );
}

// Desktop reads the money the way compact layouts do: the total earned
// leads with the next payout date, and its two parts follow with the same
// legend dots (paid, unpaid). The title opens the payout history.
function DesktopEarnings({
  earnings,
  labels,
  isAddressSet,
  isPayoutBlocked,
  onOpenHistory,
  onEditAddress,
}: {
  earnings: IInviteEarnings;
  labels: IEarningsLabels;
  isAddressSet: boolean;
  isPayoutBlocked: boolean;
  onOpenHistory: () => void;
  onEditAddress: () => void;
}) {
  return (
    <YStack flex={1} gap="$4">
      {/* The title sits right on its amount; the card's spare height (it
          stretches to the invite card) becomes the gap above the parts,
          which rest on a hairline. */}
      <YStack gap="$1">
        <CardTitleLink
          testID={ReferFriendsTestIDs.inviteRewardHistory}
          label={labels.cumulative}
          hint={labels.history}
          size="$bodyLgMedium"
          color="$textSubdued"
          touch="top"
          onPress={onOpenHistory}
        />
        {/* Top-aligned, so the taller art hangs beside the amount instead
            of pushing it away from its label. */}
        <XStack ai="flex-start" gap="$4">
          <YStack flex={1} minWidth={0} ai="flex-start" gap="$2">
            <LeadAmount amount={earnings.cumulative} />
            {labels.nextPayout ? (
              <NextPayoutPill label={labels.nextPayout} />
            ) : null}
          </YStack>
          {/* A touch of the brand's line art in the room the amount leaves;
              it has a dark variant of its own. */}
          <Illustration name="BlockCoins" size={80} flexShrink={0} />
        </XStack>
      </YStack>
      <Divider mt="auto" borderColor={INVITE_CARD_BORDER_COLOR} />
      {/* Amounts are never cut: on a narrow card the address prompt wraps
          to its own line instead. */}
      <XStack ai="flex-start" flexWrap="wrap" columnGap="$6" rowGap="$3">
        <StatCell
          leading={<PartDot color="$iconSuccess" />}
          label={labels.distributed}
          share="fill"
        >
          <Currency size="$headingMd" numberOfLines={1}>
            {earnings.distributed}
          </Currency>
        </StatCell>
        <StatCell
          leading={<PartDot color="$iconCaution" />}
          label={labels.undistributed}
          share="fill"
        >
          <Currency size="$headingMd" numberOfLines={1}>
            {earnings.undistributed}
          </Currency>
        </StatCell>
        {isAddressSet ? null : (
          <StatCell
            testID={ReferFriendsTestIDs.invitePayoutAddress}
            // The prompt keeps its width; the amounts give up space first.
            shrink={false}
            label={labels.payoutAddress}
            onPress={onEditAddress}
          >
            <PayoutAddressNotSet
              label={labels.payoutAddressNotSet}
              size="$bodyLgMedium"
              isBlocking={isPayoutBlocked}
            />
          </StatCell>
        )}
      </XStack>
    </YStack>
  );
}

// Compact layouts read the money as one sum: the total earned leads, then
// its two parts (paid, and unpaid with its payout date under the amount
// it applies to). The total and its title open the payout history as one
// block, a comfortable touch target. A missing payout address follows as a
// row.
function CompactEarnings({
  earnings,
  labels,
  isAddressSet,
  isPayoutBlocked,
  onEditAddress,
  onOpenHistory,
}: {
  earnings: IInviteEarnings;
  labels: IEarningsLabels;
  isAddressSet: boolean;
  isPayoutBlocked: boolean;
  onEditAddress: () => void;
  onOpenHistory: () => void;
}) {
  return (
    <YStack>
      {/* The press surface bleeds 8px above and below the text, so the
          layout keeps the text's own spacing. */}
      <YStack
        alignSelf="stretch"
        py="$2"
        mt="$-2"
        mb="$1"
        {...COMPACT_ROW_BLEED_PROPS}
        {...PRESSABLE_SURFACE_PROPS}
        // Named by its text, so the amount is read out with the title.
        {...getTitleLinkPressProps({
          hint: labels.history,
          testID: ReferFriendsTestIDs.inviteRewardHistory,
          onPress: onOpenHistory,
        })}
      >
        <TitleWithChevron
          label={labels.cumulative}
          size="$bodyMd"
          color="$textSubdued"
        />
        <Currency size="$heading3xl" numberOfLines={1} pt="$1">
          {earnings.cumulative}
        </Currency>
      </YStack>
      <YStack pb="$3">
        <CompactFieldRow
          leading={<PartDot color="$iconSuccess" />}
          label={labels.distributed}
        >
          <Currency size="$bodyMdMedium" numberOfLines={1}>
            {earnings.distributed}
          </Currency>
        </CompactFieldRow>
        {/* The payout date sits under the amount it applies to. */}
        <CompactFieldRow
          leading={<PartDot color="$iconCaution" />}
          label={labels.undistributed}
          hint={labels.nextPayout}
        >
          <Currency size="$bodyMdMedium" numberOfLines={1}>
            {earnings.undistributed}
          </Currency>
        </CompactFieldRow>
      </YStack>
      {isAddressSet ? null : (
        <>
          <Divider mb="$1" borderColor={INVITE_CARD_BORDER_COLOR} />
          <ListItem
            testID={ReferFriendsTestIDs.invitePayoutAddress}
            {...COMPACT_ROW_BLEED_PROPS}
            titleProps={COMPACT_ENTRY_TITLE_PROPS}
            title={labels.payoutAddress}
            onPress={onEditAddress}
          >
            <PayoutAddressNotSet
              label={labels.payoutAddressNotSet}
              size="$bodyMd"
              isBlocking={isPayoutBlocked}
            />
          </ListItem>
        </>
      )}
    </YStack>
  );
}

export function InviteEarningsCard({
  summaryInfo,
  fetchSummaryInfo,
}: {
  summaryInfo: IInviteSummary;
  fetchSummaryInfo: () => unknown;
}) {
  const intl = useIntl();
  const { md } = useMedia();
  const navigateToRewardHistory = useNavigateToRewardHistory();
  const navigateToEditAddress = useNavigateToEditAddress();
  // The payout history page shows the address from this summary at once,
  // and keeps it if its own summary request fails.
  const openRewardHistory = useCallback(() => {
    navigateToRewardHistory({ summaryInfo });
  }, [navigateToRewardHistory, summaryInfo]);
  // The address prompt edits the address in place instead of routing
  // through the payout history page.
  const editPayoutAddress = useCallback(() => {
    openInviteWithdrawAddressEditor({
      summaryInfo,
      navigateToEditAddress,
      fetchSummaryInfo,
      formatMessage: (descriptor) => intl.formatMessage(descriptor),
    });
  }, [fetchSummaryInfo, intl, navigateToEditAddress, summaryInfo]);
  const nextDistribution = useNextDistributionLabel(
    summaryInfo.cumulativeRewards.nextDistribution,
  );
  const earnings = useMemo(
    () => getInviteEarningsState(summaryInfo.cumulativeRewards),
    [summaryInfo.cumulativeRewards],
  );
  const labels: IEarningsLabels = {
    undistributed: intl.formatMessage({
      id: ETranslations.referral_undistributed,
    }),
    distributed: intl.formatMessage({ id: ETranslations.referral_distributed }),
    cumulative: intl.formatMessage({
      id: ETranslations.referral_cumulative_rewards,
    }),
    history: intl.formatMessage({
      id: ETranslations.referral_payout_history__title,
    }),
    payoutAddress: intl.formatMessage({
      id: ETranslations.referral_reward_received_address,
    }),
    payoutAddressNotSet: intl.formatMessage({
      id: ETranslations.referral_reward_received_address_notset,
    }),
    nextPayout: nextDistribution
      ? intl.formatMessage(
          { id: ETranslations.referral_next_payout__desc },
          { date: nextDistribution },
        )
      : null,
  };
  const isAddressSet = Boolean(summaryInfo.withdrawAddresses[0]?.address);
  // Unpaid rewards cannot go out until an address is set.
  const isPayoutBlocked =
    !isAddressSet &&
    toAmount(summaryInfo.cumulativeRewards.undistributed).gt(0);
  const cardStyle = useInviteHomeCardStyle();

  if (md) {
    return (
      <YStack
        testID={ReferFriendsTestIDs.inviteEarningsCard}
        px="$4"
        pt="$4"
        pb="$1"
        {...cardStyle}
      >
        <CompactEarnings
          earnings={earnings}
          labels={labels}
          isAddressSet={isAddressSet}
          isPayoutBlocked={isPayoutBlocked}
          onEditAddress={editPayoutAddress}
          onOpenHistory={openRewardHistory}
        />
      </YStack>
    );
  }

  return (
    <YStack
      testID={ReferFriendsTestIDs.inviteEarningsCard}
      flex={1}
      p="$5"
      {...cardStyle}
    >
      <DesktopEarnings
        earnings={earnings}
        labels={labels}
        isAddressSet={isAddressSet}
        isPayoutBlocked={isPayoutBlocked}
        onOpenHistory={openRewardHistory}
        onEditAddress={editPayoutAddress}
      />
    </YStack>
  );
}
