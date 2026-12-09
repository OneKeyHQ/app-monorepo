import { memo, useCallback } from 'react';

import { XStack, YStack, useMedia } from '@onekeyhq/components';
import { useNavigateToInviteCodes } from '@onekeyhq/kit/src/views/ReferFriends/pages/InviteCodes/hooks/useNavigateToInviteCodes';
import { useNavigateToYourReferred } from '@onekeyhq/kit/src/views/ReferFriends/pages/YourReferred/hooks';
import type {
  IInviteLevelDetail,
  IInviteSummary,
} from '@onekeyhq/shared/src/referralCode/type';

import { useReferralTabCopy } from '../referralTabCopy';

import { InviteCompactHero } from './InviteCompactHero';
import { InviteEarningsCard } from './InviteEarningsCard';
import { InviteCompactCard, InviteLinkHero } from './InviteLinkHero';
import { InviteRewardRows } from './InviteRewardRows';
import { useInviteValueSummary } from './InviteValueLine';
import { ReferralTabCrossLink } from './ReferralTabCrossLink';
import { SuspensionAlert } from './SuspensionAlert';
import { useInviteHomeCardStyle } from './useInviteCardStyle';

export const InviteTabContent = memo(function InviteTabContent({
  summaryInfo,
  fetchSummaryInfo,
  levelDetail,
  onOpenPerks,
}: {
  summaryInfo: IInviteSummary;
  fetchSummaryInfo: () => unknown;
  levelDetail: IInviteLevelDetail | undefined;
  // Absent while the Perks tab is turned off.
  onOpenPerks?: () => void;
}) {
  const tabCopy = useReferralTabCopy();
  const { md } = useMedia();
  const cardStyle = useInviteHomeCardStyle();
  const valueSummary = useInviteValueSummary({
    rebateConfig: summaryInfo.rebateConfig,
    rebateLevels: summaryInfo.rebateLevels,
    configs: summaryInfo.configs,
    partnerPlan: summaryInfo.partnerPlan,
    levelDetail,
  });
  const navigateToInviteCodes = useNavigateToInviteCodes();
  const navigateToYourReferred = useNavigateToYourReferred();
  const { inviteUrl } = summaryInfo;
  const handleManageCodes = useCallback(() => {
    navigateToInviteCodes(inviteUrl);
  }, [inviteUrl, navigateToInviteCodes]);

  return (
    <YStack flex={1} pb="$6">
      <SuspensionAlert
        suspensionNotice={summaryInfo.suspensionNotice}
        suspensionContactLabel={summaryInfo.suspensionContactLabel}
      />

      {md ? (
        // Compact layouts open on inviting: the hero (illustration, what
        // each side gets, the level) over the code card. The pages about
        // your invites open from their titles: the headline opens the
        // referral list, the code label the invite codes. The money follows
        // a scroll away. Cards sit 20px apart inside a group, 32px between
        // groups, roomy enough for touch. Sharing itself sits in the page
        // footer.
        <YStack px="$pagePadding" gap="$8">
          <YStack gap="$5">
            <InviteCompactHero
              valueSummary={valueSummary}
              rebateConfig={summaryInfo.rebateConfig}
              rebateLevels={summaryInfo.rebateLevels}
              levelDetail={levelDetail}
              onOpenReferralList={navigateToYourReferred}
            />
            <InviteCompactCard
              inviteUrl={inviteUrl}
              inviteCode={summaryInfo.inviteCode}
              cardStyle={cardStyle}
              onManageCodes={handleManageCodes}
            />
          </YStack>
          <YStack gap="$5">
            <InviteEarningsCard
              summaryInfo={summaryInfo}
              fetchSummaryInfo={fetchSummaryInfo}
            />
            <InviteRewardRows summaryInfo={summaryInfo} />
          </YStack>
        </YStack>
      ) : (
        <>
          {/* Desktop leads with earnings; the invite card sits beside it. */}
          <XStack px="$pagePadding" gap="$5" ai="stretch">
            <XStack flex={1} flexBasis={0} minWidth={0}>
              <InviteEarningsCard
                summaryInfo={summaryInfo}
                fetchSummaryInfo={fetchSummaryInfo}
              />
            </XStack>
            {/* Padding stays inside the flex item; on web a zero basis splits
                only the space left after padding, so a padded item would end
                up wider than its sibling. */}
            <XStack flex={1} flexBasis={0} minWidth={0}>
              <YStack flex={1} p="$5" {...cardStyle}>
                <InviteLinkHero
                  inviteUrl={inviteUrl}
                  inviteCode={summaryInfo.inviteCode}
                  valueSummary={valueSummary}
                  onManageCodes={handleManageCodes}
                />
              </YStack>
            </XStack>
          </XStack>
          <InviteRewardRows summaryInfo={summaryInfo} />
        </>
      )}
      {onOpenPerks ? (
        <ReferralTabCrossLink
          testID="refer-friends-to-perks-link"
          prompt={tabCopy.toPerksPrompt}
          action={tabCopy.toPerksAction}
          onPress={onOpenPerks}
        />
      ) : null}
    </YStack>
  );
});
